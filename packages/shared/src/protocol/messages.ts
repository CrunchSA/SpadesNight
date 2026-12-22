import { Card } from '../engine/deck.js';
import {
  canClaimEuchreTricks,
  EuchreAction,
  EuchreState,
} from '../engine/euchre.js';
import {
  canClaimSpadesTricks,
  SpadesAction,
  SpadesState,
} from '../engine/spades.js';
import { GameRulesConfig } from '../rules/config.js';
import { SeatIndex } from '../seats.js';

export interface SeatOccupant {
  seat: SeatIndex;
  userId: string | null;
  displayName: string;
  isBot: boolean;
  connected: boolean;
}

export type ProjectedSpadesState = Omit<SpadesState, 'hands' | 'startingHands'> & {
  myHand: Card[];
  handCounts: [number, number, number, number];
  revealedStartingHands: [Card[], Card[], Card[], Card[]] | null;
  canClaim: boolean;
};

export type ProjectedEuchreState = Omit<
  EuchreState,
  'hands' | 'startingHands' | 'kitty'
> & {
  myHand: Card[];
  handCounts: [number, number, number, number];
  revealedStartingHands: [Card[], Card[], Card[], Card[]] | null;
  canClaim: boolean;
};

export type ProjectedGameState = ProjectedSpadesState | ProjectedEuchreState;

export interface ProjectedRoomState {
  roomCode: string;
  hostUserId: string;
  status: 'LOBBY' | 'IN_GAME';
  rules: GameRulesConfig;
  seats: [SeatOccupant, SeatOccupant, SeatOccupant, SeatOccupant];
  mySeat: SeatIndex | null;
  hasBots: boolean;
  readyForNextHand: [boolean, boolean, boolean, boolean];
  lastCompletedGameId?: string | null;
  gameState: ProjectedGameState | null;
}

export type ClientMessage =
  | {
      type: 'JOIN_ROOM';
      roomCode: string;
      userId: string;
      displayName: string;
      reconnectToken?: string;
    }
  | { type: 'CLAIM_SEAT'; seat: SeatIndex }
  | { type: 'TOGGLE_BOT'; seat: SeatIndex; enabled: boolean }
  | { type: 'KICK_TO_BOT'; seat: SeatIndex }
  | { type: 'UPDATE_RULES'; rules: GameRulesConfig }
  | { type: 'START_GAME' }
  | { type: 'NEXT_HAND' }
  | { type: 'GAME_ACTION'; action: SpadesAction | EuchreAction }
  | {
      type: 'RTC_SIGNAL';
      targetUserId: string;
      signal: { type: 'offer' | 'answer' | 'ice'; sdp?: string; candidate?: unknown };
    }
  | { type: 'MEDIA_STATE'; camEnabled: boolean; micEnabled: boolean }
  | { type: 'SOUNDBOARD_PLAY'; clipId: string }
  | { type: 'NUDGE_PLAYER'; targetSeat: SeatIndex }
  | { type: 'BREAK_TIME'; active: boolean }
  | { type: 'PING' };

export type ServerMessage =
  | { type: 'ROOM_STATE'; state: ProjectedRoomState }
  | { type: 'RECONNECT_TOKEN'; token: string; seat: SeatIndex | null }
  | {
      type: 'RTC_SIGNAL';
      fromUserId: string;
      signal: { type: 'offer' | 'answer' | 'ice'; sdp?: string; candidate?: unknown };
    }
  | { type: 'MEDIA_STATE'; userId: string; camEnabled: boolean; micEnabled: boolean }
  | { type: 'SOUNDBOARD_PLAY'; clipId: string; fromUserId: string; displayName: string }
  | { type: 'NUDGE_PLAYER'; targetSeat: SeatIndex; fromUserId: string; displayName: string }
  | { type: 'BREAK_TIME'; active: boolean; byDisplayName: string }
  | { type: 'ERROR'; code: string; message: string }
  | { type: 'PONG' };

export function projectGameStateForSeat(
  state: SpadesState | EuchreState,
  viewerSeat: SeatIndex | null
): ProjectedGameState {
  const handCounts: [number, number, number, number] = [
    state.hands[0].length,
    state.hands[1].length,
    state.hands[2].length,
    state.hands[3].length,
  ];
  const hideBlindHand =
    state.gameType === 'spades' &&
    state.phase === 'BIDDING' &&
    viewerSeat !== null &&
    !state.handRevealed[viewerSeat];
  const myHand =
    viewerSeat !== null && !hideBlindHand ? [...state.hands[viewerSeat]] : [];
  const revealedStartingHands =
    state.phase === 'HAND_COMPLETE' || state.phase === 'GAME_OVER'
      ? state.startingHands
      : null;

  if (state.gameType === 'spades') {
    const canClaim =
      viewerSeat !== null ? canClaimSpadesTricks(state, viewerSeat) : false;
    const { hands: _hands, startingHands: _startingHands, ...rest } = state;
    return { ...rest, myHand, handCounts, revealedStartingHands, canClaim };
  }
  const canClaim =
    viewerSeat !== null ? canClaimEuchreTricks(state, viewerSeat) : false;
  const {
    hands: _hands,
    startingHands: _startingHands,
    kitty: _kitty,
    ...rest
  } = state;
  return { ...rest, myHand, handCounts, revealedStartingHands, canClaim };
}
