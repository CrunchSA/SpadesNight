import crypto from 'node:crypto';
import type { WebSocket } from 'ws';
import {
  ALL_SEATS,
  applyEuchreAction,
  applySpadesAction,
  ClientMessage,
  createEmptyCardDistribution,
  DEFAULT_EUCHRE_RULES,
  DEFAULT_SPADES_RULES,
  EuchreAction,
  EuchreState,
  GamePlayerRecord,
  GameRecord,
  GameRulesConfig,
  GameRulesSchema,
  projectGameStateForSeat,
  ProjectedRoomState,
  SEAT_NAMES,
  SeatIndex,
  SeatOccupant,
  ServerMessage,
  SpadesAction,
  SpadesState,
  startEuchreGame,
  startNextEuchreHand,
  startNextSpadesHand,
  startSpadesGame,
} from '@spades-night/shared';
import { chooseEuchreBotAction, chooseSpadesBotAction } from '../bots/botAI.js';
import { addCardsToDistribution, ProfileStore } from '../storage/profileStore.js';

interface ConnectedClient {
  ws: WebSocket;
  userId: string;
  displayName: string;
  roomCode: string;
  seat: SeatIndex | null;
}

interface RoomRecord {
  roomCode: string;
  hostUserId: string;
  status: 'LOBBY' | 'IN_GAME';
  rules: GameRulesConfig;
  seats: [SeatOccupant, SeatOccupant, SeatOccupant, SeatOccupant];
  readyForNextHand: [boolean, boolean, boolean, boolean];
  gameState: SpadesState | EuchreState | null;
  botTimer: NodeJS.Timeout | null;
  emptyCloseTimer: NodeJS.Timeout | null;
  replacedPlayers: Partial<Record<SeatIndex, { userId: string; displayName: string }>>;
  mediaStates: Map<string, { camEnabled: boolean; micEnabled: boolean }>;
  recordedHandsCount: number;
  recordedGameOver: boolean;
  lastCompletedGameId: string | null;
  currentGamePlayers: GamePlayerRecord[];
  lastActivityAt: number;
}

interface ReconnectEntry {
  roomCode: string;
  seat: SeatIndex | null;
  userId: string;
  displayName: string;
}

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[crypto.randomInt(chars.length)];
  }
  return code;
}

function emptySeat(seat: SeatIndex): SeatOccupant {
  return {
    seat,
    userId: null,
    displayName: `Open (${SEAT_NAMES[seat]})`,
    isBot: false,
    connected: false,
  };
}

export class RoomManager {
  private rooms = new Map<string, RoomRecord>();
  private clients = new Map<WebSocket, ConnectedClient>();
  private reconnectTokens = new Map<string, ReconnectEntry>();
  private sweepTimer: NodeJS.Timeout;

  constructor(private readonly profileStore?: ProfileStore) {
    this.sweepTimer = setInterval(() => this.sweepStaleRooms(), 60_000);
    this.sweepTimer.unref();
  }

  private sweepStaleRooms(): void {
    const now = Date.now();
    for (const [roomCode, room] of this.rooms.entries()) {
      const idleMs = now - room.lastActivityAt;
      const hasHuman = this.hasConnectedHuman(roomCode);
      if (!hasHuman && idleMs > 30_000) {
        this.closeRoom(roomCode);
      } else if (room.gameState?.phase === 'GAME_OVER' && idleMs > 15 * 60_000) {
        this.closeRoom(roomCode);
      } else if (idleMs > 2 * 60 * 60_000) {
        this.closeRoom(roomCode);
      }
    }
  }

  createRoom(
    hostUserId: string,
    gameType: 'spades' | 'euchre' = 'spades',
    customRules?: GameRulesConfig
  ): RoomRecord {
    let roomCode = generateRoomCode();
    while (this.rooms.has(roomCode)) {
      roomCode = generateRoomCode();
    }

    const rules: GameRulesConfig = customRules
      ? GameRulesSchema.parse(customRules)
      : gameType === 'euchre'
        ? DEFAULT_EUCHRE_RULES
        : DEFAULT_SPADES_RULES;

    const room: RoomRecord = {
      roomCode,
      hostUserId,
      status: 'LOBBY',
      rules,
      seats: [emptySeat(0), emptySeat(1), emptySeat(2), emptySeat(3)],
      readyForNextHand: [false, false, false, false],
      gameState: null,
      botTimer: null,
      emptyCloseTimer: null,
      replacedPlayers: {},
      mediaStates: new Map(),
      recordedHandsCount: 0,
      recordedGameOver: false,
      lastCompletedGameId: null,
      currentGamePlayers: [],
      lastActivityAt: Date.now(),
    };

    // Close unjoined rooms automatically if nobody connects over WebSocket
    room.emptyCloseTimer = setTimeout(() => {
      if (!this.hasConnectedHuman(room.roomCode)) {
        this.closeRoom(room.roomCode);
      }
    }, 60_000);

    this.rooms.set(roomCode, room);
    return room;
  }

  getRoom(roomCode: string): RoomRecord | undefined {
    return this.rooms.get(roomCode.toUpperCase());
  }

  listRooms() {
    return Array.from(this.rooms.values())
      .map((room) => {
        const occupied = room.seats.filter((s) => s.userId !== null || s.isBot);
        return {
          roomCode: room.roomCode,
          gameType: room.rules.gameType,
          status: room.status,
          seatedCount: occupied.length,
          openSeats: 4 - occupied.length,
          players: occupied.map((s) => s.displayName),
        };
      })
      .sort((a, b) => {
        if (a.status !== b.status) return a.status === 'LOBBY' ? -1 : 1;
        return b.openSeats - a.openSeats;
      });
  }

  private hasConnectedHuman(roomCode: string): boolean {
    for (const [ws, client] of this.clients.entries()) {
      if (client.roomCode === roomCode && ws.readyState === 1) {
        return true;
      }
    }
    return false;
  }

  private closeRoom(roomCode: string): void {
    const room = this.rooms.get(roomCode);
    if (!room) return;
    if (room.botTimer) {
      clearTimeout(room.botTimer);
      room.botTimer = null;
    }
    if (room.emptyCloseTimer) {
      clearTimeout(room.emptyCloseTimer);
      room.emptyCloseTimer = null;
    }
    for (const [token, entry] of this.reconnectTokens.entries()) {
      if (entry.roomCode === roomCode) {
        this.reconnectTokens.delete(token);
      }
    }
    this.rooms.delete(roomCode);
  }

  handleDisconnect(ws: WebSocket): void {
    const client = this.clients.get(ws);
    if (!client) return;
    this.clients.delete(ws);

    const room = this.rooms.get(client.roomCode);
    if (!room) return;

    if (client.seat !== null) {
      const seatObj = room.seats[client.seat];
      if (seatObj.userId === client.userId && !seatObj.isBot) {
        seatObj.connected = false;
      }
    }
    room.mediaStates.delete(client.userId);

    if (!this.hasConnectedHuman(room.roomCode)) {
      if (room.emptyCloseTimer) clearTimeout(room.emptyCloseTimer);
      room.emptyCloseTimer = setTimeout(() => {
        if (!this.hasConnectedHuman(room.roomCode)) {
          this.closeRoom(room.roomCode);
        }
      }, 30_000);
    }

    this.broadcastRoomState(room);
  }

  handleMessage(ws: WebSocket, raw: string): void {
    let msg: ClientMessage;
    try {
      msg = JSON.parse(raw) as ClientMessage;
    } catch {
      this.send(ws, { type: 'ERROR', code: 'BAD_JSON', message: 'Invalid JSON' });
      return;
    }

    if (msg.type === 'PING') {
      const client = this.clients.get(ws);
      if (client) {
        const room = this.rooms.get(client.roomCode);
        if (room) room.lastActivityAt = Date.now();
      }
      this.send(ws, { type: 'PONG' });
      return;
    }

    if (msg.type === 'JOIN_ROOM') {
      const target = this.rooms.get(msg.roomCode.toUpperCase());
      if (target) target.lastActivityAt = Date.now();
      this.onJoinRoom(ws, msg);
      return;
    }

    const client = this.clients.get(ws);
    if (!client) {
      this.send(ws, {
        type: 'ERROR',
        code: 'NOT_IN_ROOM',
        message: 'Join a room first',
      });
      return;
    }

    const room = this.rooms.get(client.roomCode);
    if (!room) {
      this.send(ws, {
        type: 'ERROR',
        code: 'ROOM_NOT_FOUND',
        message: 'Room no longer exists',
      });
      return;
    }
    room.lastActivityAt = Date.now();

    switch (msg.type) {
      case 'CLAIM_SEAT':
        this.onClaimSeat(room, client, msg.seat);
        break;
      case 'TOGGLE_BOT':
        this.onToggleBot(room, client, msg.seat, msg.enabled);
        break;
      case 'KICK_TO_BOT':
        this.onKickToBot(room, client, msg.seat);
        break;
      case 'UPDATE_RULES':
        this.onUpdateRules(room, client, msg.rules);
        break;
      case 'START_GAME':
        this.onStartGame(room, client);
        break;
      case 'NEXT_HAND':
        this.onNextHand(room, client);
        break;
      case 'GAME_ACTION':
        this.onGameAction(room, client, msg.action);
        break;
      case 'RTC_SIGNAL':
        for (const [peerWs, peer] of this.clients.entries()) {
          if (
            peer.roomCode === room.roomCode &&
            peer.userId === msg.targetUserId
          ) {
            this.send(peerWs, {
              type: 'RTC_SIGNAL',
              fromUserId: client.userId,
              signal: msg.signal,
            });
          }
        }
        break;
      case 'MEDIA_STATE':
        room.mediaStates.set(client.userId, {
          camEnabled: msg.camEnabled,
          micEnabled: msg.micEnabled,
        });
        for (const [peerWs, peer] of this.clients.entries()) {
          if (peer.roomCode === room.roomCode) {
            this.send(peerWs, {
              type: 'MEDIA_STATE',
              userId: client.userId,
              camEnabled: msg.camEnabled,
              micEnabled: msg.micEnabled,
            });
          }
        }
        break;
      case 'SOUNDBOARD_PLAY':
        // Unthrottled: broadcast immediately with no cooldown
        for (const [peerWs, peer] of this.clients.entries()) {
          if (peer.roomCode === room.roomCode) {
            this.send(peerWs, {
              type: 'SOUNDBOARD_PLAY',
              clipId: msg.clipId,
              fromUserId: client.userId,
              displayName: client.displayName,
            });
          }
        }
        break;
      case 'NUDGE_PLAYER':
        for (const [peerWs, peer] of this.clients.entries()) {
          if (peer.roomCode === room.roomCode) {
            this.send(peerWs, {
              type: 'NUDGE_PLAYER',
              targetSeat: msg.targetSeat,
              fromUserId: client.userId,
              displayName: client.displayName,
            });
          }
        }
        break;
      case 'BREAK_TIME':
        for (const [peerWs, peer] of this.clients.entries()) {
          if (peer.roomCode === room.roomCode) {
            this.send(peerWs, {
              type: 'BREAK_TIME',
              active: msg.active,
              byDisplayName: client.displayName,
            });
          }
        }
        break;
    }
  }

  private onJoinRoom(
    ws: WebSocket,
    msg: Extract<ClientMessage, { type: 'JOIN_ROOM' }>
  ): void {
    const code = msg.roomCode.toUpperCase();
    const room = this.rooms.get(code);
    if (!room) {
      this.send(ws, {
        type: 'ERROR',
        code: 'ROOM_NOT_FOUND',
        message: `Room ${code} not found`,
      });
      return;
    }

    if (room.emptyCloseTimer) {
      clearTimeout(room.emptyCloseTimer);
      room.emptyCloseTimer = null;
    }

    let assignedSeat: SeatIndex | null = null;
    let userId = msg.userId;
    let displayName = msg.displayName;

    if (msg.reconnectToken) {
      const saved = this.reconnectTokens.get(msg.reconnectToken);
      if (saved && saved.roomCode === code) {
        userId = saved.userId;
        displayName = saved.displayName;
        if (saved.seat !== null) {
          const seatObj = room.seats[saved.seat];
          if (seatObj.userId === userId || seatObj.isBot || !seatObj.userId) {
            assignedSeat = saved.seat;
            delete room.replacedPlayers[assignedSeat];
            room.seats[assignedSeat] = {
              seat: assignedSeat,
              userId,
              displayName,
              isBot: false,
              connected: true,
            };
          }
        }
      }
    }

    if (assignedSeat === null) {
      // Check if user already occupies a seat (by userId, or disconnected seat with same displayName)
      const normalizedName = displayName.trim().toLowerCase();
      const existing =
        room.seats.find((s) => s.userId === userId && !s.isBot) ??
        room.seats.find(
          (s) =>
            !s.isBot &&
            !s.connected &&
            s.userId !== null &&
            s.displayName.trim().toLowerCase() === normalizedName
        );
      if (existing) {
        if (existing.userId && room.hostUserId === existing.userId) {
          room.hostUserId = userId;
        }
        assignedSeat = existing.seat;
        delete room.replacedPlayers[assignedSeat];
        existing.userId = userId;
        existing.connected = true;
        existing.displayName = displayName;
      } else {
        // Check if this player was previously disconnected and temporarily replaced by a bot
        const replacedEntry = Object.entries(room.replacedPlayers).find(
          ([seatKey, info]) => {
            if (!info) return false;
            const seatObj = room.seats[Number(seatKey) as SeatIndex];
            if (!seatObj.isBot) return false;
            return (
              info.userId === userId ||
              info.displayName.trim().toLowerCase() === normalizedName
            );
          }
        );

        if (replacedEntry) {
          const reclaimedSeat = Number(replacedEntry[0]) as SeatIndex;
          const oldInfo = replacedEntry[1]!;
          if (room.hostUserId === oldInfo.userId) {
            room.hostUserId = userId;
          }
          delete room.replacedPlayers[reclaimedSeat];
          assignedSeat = reclaimedSeat;
          room.seats[assignedSeat] = {
            seat: assignedSeat,
            userId,
            displayName,
            isBot: false,
            connected: true,
          };
        } else {
          // Auto-claim first open seat if available
          const open = room.seats.find((s) => !s.userId && !s.isBot);
          if (open) {
            assignedSeat = open.seat;
            room.seats[assignedSeat] = {
              seat: assignedSeat,
              userId,
              displayName,
              isBot: false,
              connected: true,
            };
          }
        }
      }
    }

    const client: ConnectedClient = {
      ws,
      userId,
      displayName,
      roomCode: code,
      seat: assignedSeat,
    };
    this.clients.set(ws, client);

    const token = crypto.randomBytes(24).toString('hex');
    this.reconnectTokens.set(token, {
      roomCode: code,
      seat: assignedSeat,
      userId,
      displayName,
    });
    this.send(ws, { type: 'RECONNECT_TOKEN', token, seat: assignedSeat });

    for (const [peerUserId, state] of room.mediaStates.entries()) {
      this.send(ws, {
        type: 'MEDIA_STATE',
        userId: peerUserId,
        camEnabled: state.camEnabled,
        micEnabled: state.micEnabled,
      });
    }

    this.broadcastRoomState(room);
  }

  private onClaimSeat(
    room: RoomRecord,
    client: ConnectedClient,
    targetSeat: SeatIndex
  ): void {
    const target = room.seats[targetSeat];
    if (target.userId && target.userId !== client.userId && target.connected) {
      this.send(client.ws, {
        type: 'ERROR',
        code: 'SEAT_TAKEN',
        message: 'Seat is occupied by another connected player',
      });
      return;
    }

    if (client.seat !== null && client.seat !== targetSeat) {
      room.seats[client.seat] = emptySeat(client.seat);
    }

    delete room.replacedPlayers[targetSeat];
    room.seats[targetSeat] = {
      seat: targetSeat,
      userId: client.userId,
      displayName: client.displayName,
      isBot: false,
      connected: true,
    };
    client.seat = targetSeat;

    for (const entry of this.reconnectTokens.values()) {
      if (entry.roomCode === room.roomCode && entry.userId === client.userId) {
        entry.seat = targetSeat;
      }
    }

    this.broadcastRoomState(room);
  }

  private onToggleBot(
    room: RoomRecord,
    client: ConnectedClient,
    seat: SeatIndex,
    enabled: boolean
  ): void {
    if (room.hostUserId !== client.userId) {
      this.send(client.ws, {
        type: 'ERROR',
        code: 'NOT_HOST',
        message: 'Only the room host can manage bots',
      });
      return;
    }

    const target = room.seats[seat];
    if (enabled) {
      if (target.userId && !target.isBot && target.connected) {
        this.send(client.ws, {
          type: 'ERROR',
          code: 'SEAT_OCCUPIED',
          message: 'Cannot replace a connected human with a bot',
        });
        return;
      }
      if (target.userId && !target.isBot && !target.connected) {
        room.replacedPlayers[seat] = {
          userId: target.userId,
          displayName: target.displayName,
        };
      }
      room.seats[seat] = {
        seat,
        userId: `bot-${seat}`,
        displayName: `Bot (${SEAT_NAMES[seat]})`,
        isBot: true,
        connected: true,
      };
    } else if (target.isBot) {
      delete room.replacedPlayers[seat];
      room.seats[seat] = emptySeat(seat);
    }

    this.broadcastRoomState(room);
    if (room.status === 'IN_GAME') {
      this.scheduleBotTurnIfNeeded(room);
    }
  }

  private onKickToBot(
    room: RoomRecord,
    client: ConnectedClient,
    seat: SeatIndex
  ): void {
    if (room.hostUserId !== client.userId) {
      this.send(client.ws, {
        type: 'ERROR',
        code: 'NOT_HOST',
        message: 'Only the room host can kick players',
      });
      return;
    }

    if (seat === client.seat) {
      this.send(client.ws, {
        type: 'ERROR',
        code: 'CANNOT_KICK_SELF',
        message: 'You cannot kick yourself',
      });
      return;
    }

    const target = room.seats[seat];
    if (target.userId && !target.isBot) {
      for (const [peerWs, peer] of this.clients.entries()) {
        if (peer.roomCode === room.roomCode && peer.userId === target.userId) {
          this.send(peerWs, {
            type: 'ERROR',
            code: 'KICKED',
            message: 'You were removed from the table by the host',
          });
          this.clients.delete(peerWs);
          peerWs.close();
        }
      }
      for (const [token, entry] of this.reconnectTokens.entries()) {
        if (
          entry.roomCode === room.roomCode &&
          entry.userId === target.userId
        ) {
          this.reconnectTokens.delete(token);
        }
      }
    }

    delete room.replacedPlayers[seat];
    room.seats[seat] = {
      seat,
      userId: `bot-${seat}`,
      displayName: `Bot (${SEAT_NAMES[seat]})`,
      isBot: true,
      connected: true,
    };

    this.broadcastRoomState(room);
    if (room.status === 'IN_GAME') {
      this.scheduleBotTurnIfNeeded(room);
    }
  }

  private onUpdateRules(
    room: RoomRecord,
    client: ConnectedClient,
    rawRules: GameRulesConfig
  ): void {
    if (room.hostUserId !== client.userId || room.status !== 'LOBBY') {
      this.send(client.ws, {
        type: 'ERROR',
        code: 'CANNOT_UPDATE_RULES',
        message: 'Only host can update rules in lobby',
      });
      return;
    }
    const parsed = GameRulesSchema.safeParse(rawRules);
    if (!parsed.success) {
      this.send(client.ws, {
        type: 'ERROR',
        code: 'INVALID_RULES',
        message: parsed.error.message,
      });
      return;
    }
    room.rules = parsed.data;
    this.broadcastRoomState(room);
  }

  private onStartGame(room: RoomRecord, client: ConnectedClient): void {
    if (room.hostUserId !== client.userId) {
      this.send(client.ws, {
        type: 'ERROR',
        code: 'NOT_HOST',
        message: 'Only the host can start the game',
      });
      return;
    }
    // Auto-fill any empty seats with bots so 1-4 players can start immediately
    for (const s of ALL_SEATS) {
      if (!room.seats[s].userId && !room.seats[s].isBot) {
        room.seats[s] = {
          seat: s,
          userId: `bot-${s}`,
          displayName: `Bot (${SEAT_NAMES[s]})`,
          isBot: true,
          connected: true,
        };
      }
    }

    room.status = 'IN_GAME';
    room.readyForNextHand = [false, false, false, false];
    room.recordedHandsCount = 0;
    room.recordedGameOver = false;
    room.lastCompletedGameId = null;
    room.currentGamePlayers = ALL_SEATS.map((s) => ({
      seat: s,
      profileId: room.seats[s].isBot ? null : room.seats[s].userId,
      displayName: room.seats[s].displayName,
      isBot: room.seats[s].isBot,
      team: s === 0 || s === 2 ? 'NS' : 'EW',
      tricksWon: 0,
      totalBid: 0,
      nilAttempted: 0,
      nilMade: 0,
      blindNilAttempted: 0,
      blindNilMade: 0,
      makersAttempted: 0,
      makersMade: 0,
      lonersAttempted: 0,
      lonersMade: 0,
      cardDistribution: createEmptyCardDistribution(),
    }));
    const initialDealer = crypto.randomInt(4) as SeatIndex;
    room.gameState =
      room.rules.gameType === 'euchre'
        ? startEuchreGame(room.rules, initialDealer)
        : startSpadesGame(room.rules, initialDealer);

    this.broadcastRoomState(room);
    this.scheduleBotTurnIfNeeded(room);
  }

  private onNextHand(room: RoomRecord, client: ConnectedClient): void {
    if (!room.gameState || client.seat === null) {
      return;
    }
    if (room.gameState.phase !== 'HAND_COMPLETE') {
      return;
    }

    room.readyForNextHand[client.seat] = true;

    const allHumansReady = ALL_SEATS.every((s) => {
      const occ = room.seats[s];
      if (occ.isBot || !occ.userId || !occ.connected) return true;
      return room.readyForNextHand[s];
    });

    if (allHumansReady) {
      room.readyForNextHand = [false, false, false, false];
      room.gameState =
        room.gameState.gameType === 'euchre'
          ? startNextEuchreHand(room.gameState)
          : startNextSpadesHand(room.gameState);
    }

    this.broadcastRoomState(room);
    if (allHumansReady) {
      this.scheduleBotTurnIfNeeded(room);
    }
  }

  private onGameAction(
    room: RoomRecord,
    client: ConnectedClient,
    action: SpadesAction | EuchreAction
  ): void {
    if (!room.gameState || client.seat === null) {
      this.send(client.ws, {
        type: 'ERROR',
        code: 'NO_ACTIVE_GAME',
        message: 'No active game or seat',
      });
      return;
    }
    if (action.seat !== client.seat) {
      this.send(client.ws, {
        type: 'ERROR',
        code: 'WRONG_SEAT',
        message: 'Cannot act for another seat',
      });
      return;
    }

    try {
      room.gameState =
        room.gameState.gameType === 'euchre'
          ? applyEuchreAction(room.gameState, action as EuchreAction)
          : applySpadesAction(room.gameState, action as SpadesAction);
      this.broadcastRoomState(room);
      this.scheduleBotTurnIfNeeded(room);
    } catch (err) {
      this.send(client.ws, {
        type: 'ERROR',
        code: 'ILLEGAL_ACTION',
        message: err instanceof Error ? err.message : 'Illegal action',
      });
    }
  }

  private scheduleBotTurnIfNeeded(room: RoomRecord): void {
    if (room.botTimer) {
      clearTimeout(room.botTimer);
      room.botTimer = null;
    }
    const state = room.gameState;
    if (!state) return;
    if (state.phase === 'HAND_COMPLETE' || state.phase === 'GAME_OVER') return;

    const turnSeat = state.currentTurn;
    const occupant = room.seats[turnSeat];
    if (!occupant.isBot) return;

    const justFinishedTrick =
      state.phase === 'PLAYING' &&
      state.currentTrick.length === 0 &&
      state.lastCompletedTrick !== null;
    const justFinishedBidding =
      state.phase === 'PLAYING' &&
      state.currentTrick.length === 0 &&
      state.lastCompletedTrick === null;
    const isDealerDiscard =
      state.gameType === 'euchre' && state.phase === 'DEALER_DISCARD';
    const delayMs = justFinishedTrick
      ? 1650
      : isDealerDiscard
        ? 1500
        : justFinishedBidding
          ? 1050
          : 650;

    room.botTimer = setTimeout(() => {
      if (!room.gameState) return;
      try {
        room.gameState =
          room.gameState.gameType === 'euchre'
            ? applyEuchreAction(
                room.gameState,
                chooseEuchreBotAction(room.gameState, turnSeat)
              )
            : applySpadesAction(
                room.gameState,
                chooseSpadesBotAction(room.gameState, turnSeat)
              );
        this.broadcastRoomState(room);
        this.scheduleBotTurnIfNeeded(room);
      } catch (err) {
        console.error('Bot action error:', err);
      }
    }, delayMs);
  }

  private recordProgressIfNeeded(room: RoomRecord): void {
    const gs = room.gameState;
    if (!gs) return;

    if (
      (gs.phase === 'HAND_COMPLETE' || gs.phase === 'GAME_OVER') &&
      gs.handHistory.length > room.recordedHandsCount
    ) {
      room.recordedHandsCount = gs.handHistory.length;

      // Sync latest seat identities in case a disconnected player rejoined or was replaced by a bot
      for (const s of ALL_SEATS) {
        const gp = room.currentGamePlayers[s];
        const occ = room.seats[s];
        if (gp) {
          gp.displayName = occ.displayName;
          gp.isBot = occ.isBot;
          gp.profileId = occ.isBot ? null : occ.userId;
        }
      }

      if (gs.gameType === 'spades') {
        const summary = gs.handHistory[gs.handHistory.length - 1];
        for (const s of ALL_SEATS) {
          const gp = room.currentGamePlayers[s];
          if (!gp) continue;
          const bid = summary.bids[s];
          const tricks = summary.tricksTaken[s];
          gp.tricksWon += tricks;
          gp.totalBid += bid;
          if (summary.blindNil[s]) {
            gp.blindNilAttempted += 1;
            if (tricks === 0) gp.blindNilMade += 1;
          } else if (bid === 0) {
            gp.nilAttempted += 1;
            if (tricks === 0) gp.nilMade += 1;
          }
          addCardsToDistribution(gp.cardDistribution, gs.startingHands[s]);
        }

        this.profileStore?.recordSpadesHand({
          seats: ALL_SEATS.map((s) => ({
            seat: s,
            profileId: room.seats[s].isBot ? null : room.seats[s].userId,
            displayName: room.seats[s].displayName,
            isBot: room.seats[s].isBot,
            startingHand: gs.startingHands[s],
          })),
          summary,
          claimedBySeat: gs.lastClaim?.seat ?? null,
        });
      } else {
        const summary = gs.handHistory[gs.handHistory.length - 1];
        for (const s of ALL_SEATS) {
          const gp = room.currentGamePlayers[s];
          if (!gp) continue;
          const teamSide = s === 0 || s === 2 ? 'NS' : 'EW';
          gp.tricksWon += summary.tricksTaken[teamSide];
          if (summary.makerTeam === teamSide) {
            gp.makersAttempted += 1;
            if (!summary.wasEuchred) gp.makersMade += 1;
            if (summary.goingAlone) {
              gp.lonersAttempted += 1;
              if (summary.wasMarch) gp.lonersMade += 1;
            }
          }
          addCardsToDistribution(gp.cardDistribution, gs.startingHands[s]);
        }

        this.profileStore?.recordEuchreHand({
          seats: ALL_SEATS.map((s) => ({
            seat: s,
            profileId: room.seats[s].isBot ? null : room.seats[s].userId,
            displayName: room.seats[s].displayName,
            isBot: room.seats[s].isBot,
            startingHand: gs.startingHands[s],
          })),
          summary,
          wentUnderSeats: gs.wentUnderSeats,
        });
      }
    }

    if (gs.phase === 'GAME_OVER' && !room.recordedGameOver) {
      room.recordedGameOver = true;
      const record: GameRecord = {
        id: crypto.randomUUID(),
        roomCode: room.roomCode,
        gameType: gs.gameType,
        completedAt: new Date().toISOString(),
        winnerTeam: gs.winner ?? (gs.scores.NS >= gs.scores.EW ? 'NS' : 'EW'),
        finalScores: { ...gs.scores },
        finalBags: gs.gameType === 'spades' ? { ...gs.bags } : undefined,
        handCount: gs.handHistory.length,
        players: room.currentGamePlayers.map((p) => ({
          ...p,
          cardDistribution: {
            cardsDealt: p.cardDistribution.cardsDealt,
            suitCounts: { ...p.cardDistribution.suitCounts },
            rankCounts: { ...p.cardDistribution.rankCounts },
          },
        })),
        handHistory: [...gs.handHistory],
      };
      this.profileStore?.recordCompletedGame(record);
      room.lastCompletedGameId = record.id;
    }
  }

  private broadcastRoomState(room: RoomRecord): void {
    this.recordProgressIfNeeded(room);
    const hasBots = room.seats.some((s) => s.isBot);
    for (const [ws, client] of this.clients.entries()) {
      if (client.roomCode !== room.roomCode) continue;
      const projected: ProjectedRoomState = {
        roomCode: room.roomCode,
        hostUserId: room.hostUserId,
        status: room.status,
        rules: room.rules,
        seats: room.seats,
        mySeat: client.seat,
        hasBots,
        readyForNextHand: [...room.readyForNextHand] as [
          boolean,
          boolean,
          boolean,
          boolean,
        ],
        lastCompletedGameId: room.lastCompletedGameId,
        gameState: room.gameState
          ? projectGameStateForSeat(room.gameState, client.seat)
          : null,
      };
      this.send(ws, { type: 'ROOM_STATE', state: projected });
    }
  }

  private send(ws: WebSocket, msg: ServerMessage): void {
    if (ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }
}
