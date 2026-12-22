import { ProjectedRoomState } from '@spades-night/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRoomStore } from '../stores/useRoomStore';

const DEFAULT_ICE_SERVERS: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
  iceCandidatePoolSize: 4,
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
  const rtcConfigRef = useRef<RTCConfiguration>(DEFAULT_ICE_SERVERS);
  const [rtcConfigReady, setRtcConfigReady] = useState(false);
  const makingOfferRef = useRef<Map<string, boolean>>(new Map());
  const pendingIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const localStreamRef = useRef<MediaStream | null>(null);
  const myUserIdRef = useRef<string | null>(myUserId);
  myUserIdRef.current = myUserId;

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
    let cancelled = false;
    fetch('/api/rtc-config')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { iceServers?: RTCIceServer[] } | null) => {
        if (!cancelled && data?.iceServers?.length) {
          rtcConfigRef.current = {
            iceServers: data.iceServers,
            iceCandidatePoolSize: 4,
          };
        }
      })
      .catch(() => {
        // Fall back to default STUN config
      })
      .finally(() => {
        if (!cancelled) setRtcConfigReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    void refreshDevices();
    navigator.mediaDevices?.addEventListener('devicechange', refreshDevices);
    return () => {
      navigator.mediaDevices?.removeEventListener('devicechange', refreshDevices);
    };
  }, [refreshDevices]);

  const sendOffer = useCallback(
    async (peerId: string, pc: RTCPeerConnection) => {
      try {
        makingOfferRef.current.set(peerId, true);
        const offer = await pc.createOffer();
        if (pc.signalingState !== 'stable') return;
        await pc.setLocalDescription(offer);
        sendMessage({
          type: 'RTC_SIGNAL',
          targetUserId: peerId,
          signal: { type: 'offer', sdp: pc.localDescription?.sdp ?? offer.sdp },
        });
      } catch (err) {
        console.error('Offer error:', err);
      } finally {
        makingOfferRef.current.set(peerId, false);
      }
    },
    [sendMessage]
  );

  const createPeer = useCallback(
    (peerUserId: string): RTCPeerConnection => {
      const existing = peersRef.current.get(peerUserId);
      if (existing && existing.connectionState !== 'closed' && existing.connectionState !== 'failed') {
        return existing;
      }
      if (existing) {
        existing.close();
        peersRef.current.delete(peerUserId);
      }

      const pc = new RTCPeerConnection(rtcConfigRef.current);
      peersRef.current.set(peerUserId, pc);

      if (localStreamRef.current) {
        for (const track of localStreamRef.current.getTracks()) {
          pc.addTrack(track, localStreamRef.current);
        }
      }

      pc.onnegotiationneeded = () => {
        void sendOffer(peerUserId, pc);
      };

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
        setRemoteStreams((prev) => {
          const existing = prev[peerUserId];
          const tracks = existing ? [...existing.getTracks()] : [];
          const incoming = event.streams[0]
            ? event.streams[0].getTracks()
            : [event.track];
          for (const t of incoming) {
            if (!tracks.some((ex) => ex.id === t.id)) {
              tracks.push(t);
            }
          }
          return { ...prev, [peerUserId]: new MediaStream(tracks) };
        });
      };

      return pc;
    },
    [sendMessage, sendOffer]
  );

  useEffect(() => {
    setRtcSignalHandler(async (fromUserId, signal) => {
      const pc = createPeer(fromUserId);
      const polite = (myUserIdRef.current ?? '') > fromUserId;
      try {
        if (signal.type === 'offer' && signal.sdp) {
          const offerCollision =
            makingOfferRef.current.get(fromUserId) ||
            pc.signalingState !== 'stable';
          if (offerCollision && !polite) {
            return;
          }
          await pc.setRemoteDescription({ type: 'offer', sdp: signal.sdp });
          const queued = pendingIceRef.current.get(fromUserId) ?? [];
          pendingIceRef.current.delete(fromUserId);
          for (const cand of queued) {
            await pc.addIceCandidate(cand);
          }
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          sendMessage({
            type: 'RTC_SIGNAL',
            targetUserId: fromUserId,
            signal: { type: 'answer', sdp: answer.sdp },
          });
        } else if (signal.type === 'answer' && signal.sdp) {
          if (pc.signalingState === 'have-local-offer') {
            await pc.setRemoteDescription({ type: 'answer', sdp: signal.sdp });
            const queued = pendingIceRef.current.get(fromUserId) ?? [];
            pendingIceRef.current.delete(fromUserId);
            for (const cand of queued) {
              await pc.addIceCandidate(cand);
            }
          }
        } else if (signal.type === 'ice' && signal.candidate) {
          const cand = signal.candidate as RTCIceCandidateInit;
          if (!pc.remoteDescription) {
            const list = pendingIceRef.current.get(fromUserId) ?? [];
            list.push(cand);
            pendingIceRef.current.set(fromUserId, list);
          } else {
            await pc.addIceCandidate(cand);
          }
        }
      } catch (err) {
        console.error('RTC signal error:', err);
      }
    });

    return () => setRtcSignalHandler(null);
  }, [createPeer, sendMessage, setRtcSignalHandler]);

  useEffect(() => {
    if (!roomState || !myUserId || !rtcConfigReady) return;
    const humanPeers = roomState.seats.filter(
      (s) => !s.isBot && s.userId && s.connected && s.userId !== myUserId
    );
    const activeIds = new Set(humanPeers.map((p) => p.userId!));

    // Close and clean up peers that disconnected or left
    for (const [peerId, pc] of peersRef.current.entries()) {
      if (!activeIds.has(peerId)) {
        pc.close();
        peersRef.current.delete(peerId);
        makingOfferRef.current.delete(peerId);
        pendingIceRef.current.delete(peerId);
        setRemoteStreams((prev) => {
          if (!(peerId in prev)) return prev;
          const next = { ...prev };
          delete next[peerId];
          return next;
        });
      }
    }

    for (const peer of humanPeers) {
      const peerId = peer.userId!;
      const existing = peersRef.current.get(peerId);
      if (!existing && myUserId < peerId) {
        const pc = createPeer(peerId);
        // Ensure initial SDP exchange even if neither peer has enabled media yet
        if (pc.getTransceivers().length === 0) {
          pc.addTransceiver('video', { direction: 'sendrecv' });
          pc.addTransceiver('audio', { direction: 'sendrecv' });
        } else {
          void sendOffer(peerId, pc);
        }
      }
    }
  }, [roomState, myUserId, rtcConfigReady, createPeer, sendOffer]);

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
            .getTransceivers()
            .find((t) => t.receiver.track.kind === 'video')?.sender;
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
      setMediaError('Camera not supported in this browser (HTTPS required over LAN).');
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

      for (const [peerId, pc] of peersRef.current.entries()) {
        const transceiver = pc
          .getTransceivers()
          .find((t) => t.receiver.track.kind === 'video');
        if (transceiver) {
          await transceiver.sender.replaceTrack(newTrack);
          if (
            transceiver.direction !== 'sendrecv' &&
            transceiver.direction !== 'sendonly'
          ) {
            transceiver.direction = 'sendrecv';
            void sendOffer(peerId, pc);
          }
        } else {
          pc.addTrack(newTrack, stream);
          void sendOffer(peerId, pc);
        }
      }

      setCamEnabled(true);
      sendMessage({ type: 'MEDIA_STATE', camEnabled: true, micEnabled });
    } catch {
      setMediaError('Camera permission denied or unavailable.');
    }
  }, [camEnabled, micEnabled, selectedVideoDeviceId, refreshDevices, sendMessage, sendOffer]);

  const toggleMic = useCallback(async () => {
    const next = !micEnabled;
    if (!localStreamRef.current || localStreamRef.current.getAudioTracks().length === 0) {
      if (!navigator.mediaDevices?.getUserMedia) {
        setMediaError('Microphone not supported in this browser (HTTPS required over LAN).');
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

        for (const [peerId, pc] of peersRef.current.entries()) {
          const transceiver = pc
            .getTransceivers()
            .find((t) => t.receiver.track.kind === 'audio');
          if (transceiver) {
            await transceiver.sender.replaceTrack(newTrack);
            if (
              transceiver.direction !== 'sendrecv' &&
              transceiver.direction !== 'sendonly'
            ) {
              transceiver.direction = 'sendrecv';
              void sendOffer(peerId, pc);
            }
          } else {
            pc.addTrack(newTrack, stream);
            void sendOffer(peerId, pc);
          }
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
  }, [camEnabled, micEnabled, selectedAudioDeviceId, refreshDevices, sendMessage, sendOffer]);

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

        for (const [peerId, pc] of peersRef.current.entries()) {
          const transceiver = pc
            .getTransceivers()
            .find((t) => t.receiver.track.kind === 'video');
          if (transceiver) {
            await transceiver.sender.replaceTrack(newTrack);
            if (
              transceiver.direction !== 'sendrecv' &&
              transceiver.direction !== 'sendonly'
            ) {
              transceiver.direction = 'sendrecv';
              void sendOffer(peerId, pc);
            }
          } else {
            pc.addTrack(newTrack, current);
            void sendOffer(peerId, pc);
          }
        }
      } catch {
        setMediaError('Failed to switch camera device.');
      }
    },
    [camEnabled, sendOffer]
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

        for (const [peerId, pc] of peersRef.current.entries()) {
          const transceiver = pc
            .getTransceivers()
            .find((t) => t.receiver.track.kind === 'audio');
          if (transceiver) {
            await transceiver.sender.replaceTrack(newTrack);
            if (
              transceiver.direction !== 'sendrecv' &&
              transceiver.direction !== 'sendonly'
            ) {
              transceiver.direction = 'sendrecv';
              void sendOffer(peerId, pc);
            }
          } else {
            pc.addTrack(newTrack, current);
            void sendOffer(peerId, pc);
          }
        }
      } catch {
        setMediaError('Failed to switch microphone device.');
      }
    },
    [micEnabled, sendOffer]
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
