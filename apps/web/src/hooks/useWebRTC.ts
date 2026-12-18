import { ProjectedRoomState } from '@spades-night/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRoomStore } from '../stores/useRoomStore';

const ICE_SERVERS: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

export function useWebRTC(
  roomState: ProjectedRoomState | null,
  myUserId: string | null
) {
  const { sendMessage, setRtcSignalHandler } = useRoomStore();

  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStreams, setRemoteStreams] = useState<Record<string, MediaStream>>({});
  const [camEnabled, setCamEnabled] = useState(false);
  const [micEnabled, setMicEnabled] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);

  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedVideoDeviceId, setSelectedVideoDeviceId] = useState<string>('');
  const [selectedAudioDeviceId, setSelectedAudioDeviceId] = useState<string>('');

  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const localStreamRef = useRef<MediaStream | null>(null);

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const vids = devices.filter((d) => d.kind === 'videoinput');
      const auds = devices.filter((d) => d.kind === 'audioinput');
      setVideoDevices(vids);
      setAudioDevices(auds);
      setSelectedVideoDeviceId((prev) =>
        prev && vids.some((v) => v.deviceId === prev)
          ? prev
          : (vids[0]?.deviceId ?? '')
      );
      setSelectedAudioDeviceId((prev) =>
        prev && auds.some((a) => a.deviceId === prev)
          ? prev
          : (auds[0]?.deviceId ?? '')
      );
    } catch {
      // Ignore enumerate errors before permission
    }
  }, []);

  useEffect(() => {
    void refreshDevices();
    navigator.mediaDevices?.addEventListener('devicechange', refreshDevices);
    return () => {
      navigator.mediaDevices?.removeEventListener('devicechange', refreshDevices);
    };
  }, [refreshDevices]);

  const createPeer = useCallback(
    (peerUserId: string): RTCPeerConnection => {
      const existing = peersRef.current.get(peerUserId);
      if (existing) return existing;

      const pc = new RTCPeerConnection(ICE_SERVERS);
      peersRef.current.set(peerUserId, pc);

      if (localStreamRef.current) {
        for (const track of localStreamRef.current.getTracks()) {
          pc.addTrack(track, localStreamRef.current);
        }
      }

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          sendMessage({
            type: 'RTC_SIGNAL',
            targetUserId: peerUserId,
            signal: { type: 'ice', candidate: event.candidate.toJSON() },
          });
        }
      };

      pc.ontrack = (event) => {
        const [stream] = event.streams;
        if (stream) {
          setRemoteStreams((prev) => ({ ...prev, [peerUserId]: stream }));
        }
      };

      return pc;
    },
    [sendMessage]
  );

  useEffect(() => {
    setRtcSignalHandler(async (fromUserId, signal) => {
      const pc = createPeer(fromUserId);
      try {
        if (signal.type === 'offer' && signal.sdp) {
          await pc.setRemoteDescription({ type: 'offer', sdp: signal.sdp });
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          sendMessage({
            type: 'RTC_SIGNAL',
            targetUserId: fromUserId,
            signal: { type: 'answer', sdp: answer.sdp },
          });
        } else if (signal.type === 'answer' && signal.sdp) {
          await pc.setRemoteDescription({ type: 'answer', sdp: signal.sdp });
        } else if (signal.type === 'ice' && signal.candidate) {
          await pc.addIceCandidate(signal.candidate as RTCIceCandidateInit);
        }
      } catch (err) {
        console.error('RTC signal error:', err);
      }
    });

    return () => setRtcSignalHandler(null);
  }, [createPeer, sendMessage, setRtcSignalHandler]);

  useEffect(() => {
    if (!roomState || !myUserId) return;
    const humanPeers = roomState.seats.filter(
      (s) => !s.isBot && s.userId && s.connected && s.userId !== myUserId
    );

    for (const peer of humanPeers) {
      const peerId = peer.userId!;
      if (!peersRef.current.has(peerId) && myUserId < peerId) {
        const pc = createPeer(peerId);
        void pc
          .createOffer()
          .then((offer) => pc.setLocalDescription(offer).then(() => offer))
          .then((offer) => {
            sendMessage({
              type: 'RTC_SIGNAL',
              targetUserId: peerId,
              signal: { type: 'offer', sdp: offer.sdp },
            });
          })
          .catch((err) => console.error('Offer error:', err));
      }
    }
  }, [roomState, myUserId, createPeer, sendMessage]);

  const toggleCam = useCallback(async () => {
    const next = !camEnabled;
    if (!next) {
      // Stop and remove video tracks to release the physical camera hardware
      const current = localStreamRef.current;
      if (current) {
        for (const t of current.getVideoTracks()) {
          current.removeTrack(t);
          t.stop();
        }
        for (const pc of peersRef.current.values()) {
          const sender = pc
            .getSenders()
            .find((s) => s.track?.kind === 'video');
          if (sender) {
            await sender.replaceTrack(null);
          }
        }
        if (current.getTracks().length === 0) {
          localStreamRef.current = null;
          setLocalStream(null);
        } else {
          setLocalStream(new MediaStream(current.getTracks()));
        }
      }
      setCamEnabled(false);
      sendMessage({ type: 'MEDIA_STATE', camEnabled: false, micEnabled });
      return;
    }

    // Turning camera ON: acquire a fresh video track
    if (!navigator.mediaDevices?.getUserMedia) {
      setMediaError('Camera not supported in this browser.');
      return;
    }
    const videoConstraint: boolean | MediaTrackConstraints =
      selectedVideoDeviceId
        ? { deviceId: { exact: selectedVideoDeviceId } }
        : true;
    try {
      const vidStream = await navigator.mediaDevices.getUserMedia({
        video: videoConstraint,
        audio: false,
      });
      const newTrack = vidStream.getVideoTracks()[0];
      if (!newTrack) {
        setMediaError('No camera device found.');
        return;
      }

      if (!localStreamRef.current) {
        localStreamRef.current = new MediaStream([newTrack]);
      } else {
        for (const old of localStreamRef.current.getVideoTracks()) {
          localStreamRef.current.removeTrack(old);
          old.stop();
        }
        localStreamRef.current.addTrack(newTrack);
      }

      const stream = localStreamRef.current;
      setLocalStream(new MediaStream(stream.getTracks()));
      setMediaError(null);
      void refreshDevices();

      for (const pc of peersRef.current.values()) {
        const sender = pc
          .getSenders()
          .find((s) => s.track === null || s.track?.kind === 'video');
        if (sender) {
          await sender.replaceTrack(newTrack);
        } else {
          pc.addTrack(newTrack, stream);
        }
      }

      setCamEnabled(true);
      sendMessage({ type: 'MEDIA_STATE', camEnabled: true, micEnabled });
    } catch {
      setMediaError('Camera permission denied or unavailable.');
    }
  }, [camEnabled, micEnabled, selectedVideoDeviceId, refreshDevices, sendMessage]);

  const toggleMic = useCallback(async () => {
    const next = !micEnabled;
    if (!localStreamRef.current || localStreamRef.current.getAudioTracks().length === 0) {
      if (!navigator.mediaDevices?.getUserMedia) {
        setMediaError('Microphone not supported in this browser.');
        return;
      }
      const audioConstraint: boolean | MediaTrackConstraints =
        selectedAudioDeviceId
          ? { deviceId: { exact: selectedAudioDeviceId } }
          : true;
      try {
        const audStream = await navigator.mediaDevices.getUserMedia({
          video: false,
          audio: audioConstraint,
        });
        const newTrack = audStream.getAudioTracks()[0];
        if (!newTrack) return;
        newTrack.enabled = next;

        if (!localStreamRef.current) {
          localStreamRef.current = new MediaStream([newTrack]);
        } else {
          localStreamRef.current.addTrack(newTrack);
        }
        const stream = localStreamRef.current;
        setLocalStream(new MediaStream(stream.getTracks()));
        setMediaError(null);
        void refreshDevices();

        for (const pc of peersRef.current.values()) {
          pc.addTrack(newTrack, stream);
        }
      } catch {
        setMediaError('Microphone permission denied or unavailable.');
        return;
      }
    } else {
      for (const t of localStreamRef.current.getAudioTracks()) {
        t.enabled = next;
      }
    }
    setMicEnabled(next);
    sendMessage({ type: 'MEDIA_STATE', camEnabled, micEnabled: next });
  }, [camEnabled, micEnabled, selectedAudioDeviceId, refreshDevices, sendMessage]);

  const selectVideoDevice = useCallback(
    async (deviceId: string) => {
      setSelectedVideoDeviceId(deviceId);
      if (!localStreamRef.current) return;

      try {
        const newStream = await navigator.mediaDevices.getUserMedia({
          video: { deviceId: { exact: deviceId } },
          audio: false,
        });
        const newTrack = newStream.getVideoTracks()[0];
        if (!newTrack) return;
        newTrack.enabled = camEnabled;

        const current = localStreamRef.current;
        for (const old of current.getVideoTracks()) {
          current.removeTrack(old);
          old.stop();
        }
        current.addTrack(newTrack);
        setLocalStream(new MediaStream(current.getTracks()));

        for (const pc of peersRef.current.values()) {
          const sender = pc
            .getSenders()
            .find((s) => s.track?.kind === 'video');
          if (sender) {
            await sender.replaceTrack(newTrack);
          } else {
            pc.addTrack(newTrack, current);
          }
        }
      } catch {
        setMediaError('Failed to switch camera device.');
      }
    },
    [camEnabled]
  );

  const selectAudioDevice = useCallback(
    async (deviceId: string) => {
      setSelectedAudioDeviceId(deviceId);
      if (!localStreamRef.current) return;

      try {
        const newStream = await navigator.mediaDevices.getUserMedia({
          video: false,
          audio: { deviceId: { exact: deviceId } },
        });
        const newTrack = newStream.getAudioTracks()[0];
        if (!newTrack) return;
        newTrack.enabled = micEnabled;

        const current = localStreamRef.current;
        for (const old of current.getAudioTracks()) {
          current.removeTrack(old);
          old.stop();
        }
        current.addTrack(newTrack);
        setLocalStream(new MediaStream(current.getTracks()));

        for (const pc of peersRef.current.values()) {
          const sender = pc
            .getSenders()
            .find((s) => s.track?.kind === 'audio');
          if (sender) {
            await sender.replaceTrack(newTrack);
          } else {
            pc.addTrack(newTrack, current);
          }
        }
      } catch {
        setMediaError('Failed to switch microphone device.');
      }
    },
    [micEnabled]
  );

  return {
    localStream,
    remoteStreams,
    camEnabled,
    micEnabled,
    mediaError,
    videoDevices,
    audioDevices,
    selectedVideoDeviceId,
    selectedAudioDeviceId,
    toggleCam,
    toggleMic,
    selectVideoDevice,
    selectAudioDevice,
    refreshDevices,
  };
}
