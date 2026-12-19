import {
  ClientMessage,
  ProjectedRoomState,
  ServerMessage,
} from '@spades-night/shared';
import { create } from 'zustand';

interface UserSession {
  userId: string;
  displayName: string;
}

type RtcSignalHandler = (
  fromUserId: string,
  signal: { type: 'offer' | 'answer' | 'ice'; sdp?: string; candidate?: unknown }
) => void;

type SoundboardHandler = (
  clipId: string,
  fromUserId: string,
  displayName: string
) => void;

type NudgeHandler = (
  targetSeat: number,
  fromUserId: string,
  displayName: string
) => void;

interface MediaStatus {
  camEnabled: boolean;
  micEnabled: boolean;
}

interface RoomStore {
  session: UserSession | null;
  roomState: ProjectedRoomState | null;
  ws: WebSocket | null;
  connected: boolean;
  error: string | null;
  mediaStates: Record<string, MediaStatus>;
  rtcSignalHandler: RtcSignalHandler | null;
  setRtcSignalHandler: (handler: RtcSignalHandler | null) => void;
  soundboardHandler: SoundboardHandler | null;
  setSoundboardHandler: (handler: SoundboardHandler | null) => void;
  nudgeHandler: NudgeHandler | null;
  setNudgeHandler: (handler: NudgeHandler | null) => void;
  breakTimeHandler: ((active: boolean, byDisplayName: string) => void) | null;
  setBreakTimeHandler: (
    handler: ((active: boolean, byDisplayName: string) => void) | null
  ) => void;
  initSession: (displayName: string) => Promise<UserSession>;
  connectToRoom: (roomCode: string, session: UserSession) => void;
  sendMessage: (msg: ClientMessage) => void;
  clearError: () => void;
}

const SESSION_KEY = 'spadesnight_session';

function loadSavedSession(): UserSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as UserSession) : null;
  } catch {
    return null;
  }
}

export const useRoomStore = create<RoomStore>((set, get) => ({
  session: loadSavedSession(),
  roomState: null,
  ws: null,
  connected: false,
  error: null,
  mediaStates: {},
  rtcSignalHandler: null,

  setRtcSignalHandler: (handler) => set({ rtcSignalHandler: handler }),
  soundboardHandler: null,
  setSoundboardHandler: (handler) => set({ soundboardHandler: handler }),
  nudgeHandler: null,
  setNudgeHandler: (handler) => set({ nudgeHandler: handler }),
  breakTimeHandler: null,
  setBreakTimeHandler: (handler) => set({ breakTimeHandler: handler }),

  initSession: async (displayName: string) => {
    const res = await fetch('/api/auth/guest', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ displayName }),
    });
    if (!res.ok) {
      throw new Error('Failed to create guest session');
    }
    const data = (await res.json()) as UserSession;
    localStorage.setItem(SESSION_KEY, JSON.stringify(data));
    set({ session: data });
    return data;
  },

  connectToRoom: (roomCode: string, session: UserSession) => {
    const prev = get().ws;
    if (prev) prev.close();

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
    const upperCode = roomCode.toUpperCase();
    const tokenKey = `spadesnight_reconnect_${upperCode}`;
    const reconnectToken = localStorage.getItem(tokenKey) ?? undefined;

    let heartbeatTimer: number | null = null;
    let lastServerActivity = Date.now();

    const stopHeartbeat = () => {
      if (heartbeatTimer !== null) {
        window.clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }
    };

    ws.onopen = () => {
      lastServerActivity = Date.now();
      set({ connected: true, error: null });
      const joinMsg: ClientMessage = {
        type: 'JOIN_ROOM',
        roomCode: upperCode,
        userId: session.userId,
        displayName: session.displayName,
        reconnectToken,
      };
      ws.send(JSON.stringify(joinMsg));

      stopHeartbeat();
      heartbeatTimer = window.setInterval(() => {
        if (ws.readyState !== WebSocket.OPEN) {
          stopHeartbeat();
          return;
        }
        // If no server message/PONG arrived in 45s, treat socket as dead
        if (Date.now() - lastServerActivity > 45_000) {
          stopHeartbeat();
          ws.close();
          return;
        }
        ws.send(JSON.stringify({ type: 'PING' } satisfies ClientMessage));
      }, 20_000);
    };

    ws.onmessage = (event) => {
      lastServerActivity = Date.now();
      const msg = JSON.parse(event.data as string) as ServerMessage;
      if (msg.type === 'PONG') {
        return;
      }
      if (msg.type === 'ROOM_STATE') {
        set({ roomState: msg.state });
      } else if (msg.type === 'RECONNECT_TOKEN') {
        localStorage.setItem(tokenKey, msg.token);
      } else if (msg.type === 'RTC_SIGNAL') {
        get().rtcSignalHandler?.(msg.fromUserId, msg.signal);
      } else if (msg.type === 'MEDIA_STATE') {
        set((s) => ({
          mediaStates: {
            ...s.mediaStates,
            [msg.userId]: {
              camEnabled: msg.camEnabled,
              micEnabled: msg.micEnabled,
            },
          },
        }));
      } else if (msg.type === 'SOUNDBOARD_PLAY') {
        get().soundboardHandler?.(msg.clipId, msg.fromUserId, msg.displayName);
      } else if (msg.type === 'NUDGE_PLAYER') {
        get().nudgeHandler?.(msg.targetSeat, msg.fromUserId, msg.displayName);
      } else if (msg.type === 'BREAK_TIME') {
        get().breakTimeHandler?.(msg.active, msg.byDisplayName);
      } else if (msg.type === 'ERROR') {
        set({ error: msg.message });
      }
    };

    ws.onclose = () => {
      stopHeartbeat();
      if (get().ws === ws) {
        set({ connected: false });
      }
    };

    set({ ws });
  },

  sendMessage: (msg: ClientMessage) => {
    const ws = get().ws;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  },

  clearError: () => set({ error: null }),
}));
