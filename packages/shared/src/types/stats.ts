import { Rank, Suit } from '../engine/deck.js';
import { EuchreHandSummary } from '../engine/euchre.js';
import { SpadesHandSummary } from '../engine/spades.js';
import { SeatIndex } from '../seats.js';

export type FeltColor = 'green' | 'blue' | 'burgundy' | 'black' | 'brown';

export type CardBackId =
  | 'royal'
  | 'crimson'
  | 'emerald'
  | 'obsidian'
  | 'artdeco'
  | 'custom';

export interface PlayerPreferences {
  feltColor: FeltColor;
  cardBack: CardBackId;
  customCardBackUrl: string | null;
}

export const DEFAULT_PLAYER_PREFERENCES: PlayerPreferences = {
  feltColor: 'green',
  cardBack: 'royal',
  customCardBackUrl: null,
};

export interface CardDistributionStats {
  cardsDealt: number;
  suitCounts: Record<Suit, number>;
  rankCounts: Record<Rank, number>;
}

export function createEmptyCardDistribution(): CardDistributionStats {
  return {
    cardsDealt: 0,
    suitCounts: { spades: 0, hearts: 0, diamonds: 0, clubs: 0 },
    rankCounts: {
      '2': 0,
      '3': 0,
      '4': 0,
      '5': 0,
      '6': 0,
      '7': 0,
      '8': 0,
      '9': 0,
      '10': 0,
      J: 0,
      Q: 0,
      K: 0,
      A: 0,
    },
  };
}

export interface PlayerGameStats {
  gamesPlayed: number;
  gamesWon: number;
  handsPlayed: number;
  tricksWon: number;
  totalPoints: number;
  // Spades specifics
  totalBid: number;
  bidsMade: number;
  bidsSet: number;
  nilAttempted: number;
  nilMade: number;
  blindNilAttempted: number;
  blindNilMade: number;
  tenForTwoHundredMade: number;
  totalBags: number;
  bagPenalties: number;
  claimsMade: number;
  // Euchre specifics
  makersAttempted: number;
  makersMade: number;
  euchresInflicted: number;
  euchresSuffered: number;
  lonersAttempted: number;
  lonersMade: number;
  marches: number;
  wentUnderCount: number;
  bowersDealt: number;
  // Dealt card distribution
  cardDistribution: CardDistributionStats;
}

export function createEmptyPlayerGameStats(): PlayerGameStats {
  return {
    gamesPlayed: 0,
    gamesWon: 0,
    handsPlayed: 0,
    tricksWon: 0,
    totalPoints: 0,
    totalBid: 0,
    bidsMade: 0,
    bidsSet: 0,
    nilAttempted: 0,
    nilMade: 0,
    blindNilAttempted: 0,
    blindNilMade: 0,
    tenForTwoHundredMade: 0,
    totalBags: 0,
    bagPenalties: 0,
    claimsMade: 0,
    makersAttempted: 0,
    makersMade: 0,
    euchresInflicted: 0,
    euchresSuffered: 0,
    lonersAttempted: 0,
    lonersMade: 0,
    marches: 0,
    wentUnderCount: 0,
    bowersDealt: 0,
    cardDistribution: createEmptyCardDistribution(),
  };
}

export interface PlayerProfileSummary {
  profileId: string;
  displayName: string;
  profileCode: string;
  preferences: PlayerPreferences;
  spades: PlayerGameStats;
  euchre: PlayerGameStats;
}

export interface TeamGameStats {
  key: string;
  playerIds: [string, string];
  players: [string, string];
  gameType: 'spades' | 'euchre';
  gamesPlayed: number;
  gamesWon: number;
  handsPlayed: number;
  tricksWon: number;
  totalPoints: number;
  totalBags: number;
}

export interface GamePlayerRecord {
  seat: SeatIndex;
  profileId: string | null;
  displayName: string;
  isBot: boolean;
  team: 'NS' | 'EW';
  tricksWon: number;
  totalBid: number;
  nilAttempted: number;
  nilMade: number;
  blindNilAttempted: number;
  blindNilMade: number;
  makersAttempted: number;
  makersMade: number;
  lonersAttempted: number;
  lonersMade: number;
  cardDistribution: CardDistributionStats;
}

export interface GameRecord {
  id: string;
  roomCode: string;
  gameType: 'spades' | 'euchre';
  completedAt: string;
  winnerTeam: 'NS' | 'EW';
  finalScores: { NS: number; EW: number };
  finalBags?: { NS: number; EW: number };
  handCount: number;
  players: GamePlayerRecord[];
  handHistory: Array<SpadesHandSummary | EuchreHandSummary>;
}
