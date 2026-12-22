import { SpadesRulesConfig } from '../rules/config.js';
import { getSeatTeam, nextSeat, SeatIndex, Team } from '../seats.js';
import {
  Card,
  cardsEqual,
  createDeck,
  RANK_VALUE,
  shuffleDeck,
  STANDARD_RANKS,
  Suit,
} from './deck.js';

export type SpadesPhase = 'BIDDING' | 'PLAYING' | 'HAND_COMPLETE' | 'GAME_OVER';

export interface PlayedCard {
  seat: SeatIndex;
  card: Card;
}

export interface CompletedTrick {
  cards: PlayedCard[];
  winner: SeatIndex;
  trickNumber: number;
}

export interface SpadesHandSummary {
  handNumber: number;
  bids: [number, number, number, number];
  blindNil: [boolean, boolean, boolean, boolean];
  tricksTaken: [number, number, number, number];
  pointsDelta: Record<Team, number>;
  bagsDelta: Record<Team, number>;
  bagPenaltyTriggered: Record<Team, boolean>;
}

export interface SpadesState {
  gameType: 'spades';
  rules: SpadesRulesConfig;
  phase: SpadesPhase;
  handNumber: number;
  dealer: SeatIndex;
  currentTurn: SeatIndex;
  hands: [Card[], Card[], Card[], Card[]];
  startingHands: [Card[], Card[], Card[], Card[]];
  bids: [number | null, number | null, number | null, number | null];
  blindNil: [boolean, boolean, boolean, boolean];
  handRevealed: [boolean, boolean, boolean, boolean];
  tricksTaken: [number, number, number, number];
  currentTrick: PlayedCard[];
  lastCompletedTrick: CompletedTrick | null;
  leadSeat: SeatIndex;
  spadesBroken: boolean;
  scores: Record<Team, number>;
  bags: Record<Team, number>;
  winner: Team | null;
  lastClaim: { seat: SeatIndex; count: number } | null;
  lastHandSummary: SpadesHandSummary | null;
  handHistory: SpadesHandSummary[];
}

export type SpadesAction =
  | { type: 'LOOK_AT_HAND'; seat: SeatIndex }
  | { type: 'PLACE_BID'; seat: SeatIndex; bid: number; blind?: boolean }
  | { type: 'PLAY_CARD'; seat: SeatIndex; card: Card }
  | { type: 'CLAIM_REMAINING'; seat: SeatIndex };

function dealSpadesHands(rng: () => number): [Card[], Card[], Card[], Card[]] {
  const deck = shuffleDeck(createDeck(STANDARD_RANKS), rng);
  const hands: [Card[], Card[], Card[], Card[]] = [[], [], [], []];
  for (let i = 0; i < 52; i++) {
    hands[i % 4].push(deck[i]);
  }
  return hands;
}

export function startSpadesGame(
  rules: SpadesRulesConfig,
  dealer: SeatIndex = 0,
  rng: () => number = Math.random
): SpadesState {
  const dealt = dealSpadesHands(rng);
  const initialRevealed: [boolean, boolean, boolean, boolean] = [
    rules.allowBlindNil !== 'anytime',
    rules.allowBlindNil !== 'anytime',
    rules.allowBlindNil !== 'anytime',
    rules.allowBlindNil !== 'anytime',
  ];
  return {
    gameType: 'spades',
    rules,
    phase: 'BIDDING',
    handNumber: 1,
    dealer,
    currentTurn: nextSeat(dealer),
    hands: dealt,
    startingHands: dealt.map((h) => [...h]) as [Card[], Card[], Card[], Card[]],
    bids: [null, null, null, null],
    blindNil: [false, false, false, false],
    handRevealed: initialRevealed,
    tricksTaken: [0, 0, 0, 0],
    currentTrick: [],
    lastCompletedTrick: null,
    leadSeat: nextSeat(dealer),
    spadesBroken: false,
    scores: { NS: 0, EW: 0 },
    bags: { NS: 0, EW: 0 },
    winner: null,
    lastClaim: null,
    lastHandSummary: null,
    handHistory: [],
  };
}

export function startNextSpadesHand(
  state: SpadesState,
  rng: () => number = Math.random
): SpadesState {
  if (state.phase === 'GAME_OVER') {
    throw new Error('Cannot start next hand after game over');
  }
  const nextDealer = nextSeat(state.dealer);
  const firstTurn = nextSeat(nextDealer);
  const dealt = dealSpadesHands(rng);
  const nextState: SpadesState = {
    ...state,
    phase: 'BIDDING',
    handNumber: state.handNumber + 1,
    dealer: nextDealer,
    currentTurn: firstTurn,
    hands: dealt,
    startingHands: dealt.map((h) => [...h]) as [Card[], Card[], Card[], Card[]],
    bids: [null, null, null, null],
    blindNil: [false, false, false, false],
    handRevealed: [true, true, true, true],
    tricksTaken: [0, 0, 0, 0],
    currentTrick: [],
    lastCompletedTrick: null,
    leadSeat: firstTurn,
    spadesBroken: false,
    lastClaim: null,
  };
  nextState.handRevealed = [
    !canBidBlindNil(nextState, 0),
    !canBidBlindNil(nextState, 1),
    !canBidBlindNil(nextState, 2),
    !canBidBlindNil(nextState, 3),
  ];
  return nextState;
}

export function getLegalSpadesCards(state: SpadesState, seat: SeatIndex): Card[] {
  if (state.phase !== 'PLAYING' || state.currentTurn !== seat) {
    return [];
  }
  const hand = state.hands[seat];
  if (state.currentTrick.length === 0) {
    if (state.rules.canLeadSpadesAnytime || state.spadesBroken) {
      return [...hand];
    }
    const nonSpades = hand.filter((c) => c.suit !== 'spades');
    return nonSpades.length > 0 ? nonSpades : [...hand];
  }

  const leadSuit: Suit = state.currentTrick[0].card.suit;
  const matchingSuit = hand.filter((c) => c.suit === leadSuit);
  return matchingSuit.length > 0 ? matchingSuit : [...hand];
}

export function getLegalSpadesBids(state: SpadesState, seat: SeatIndex): number[] {
  if (state.phase !== 'BIDDING' || state.currentTurn !== seat) {
    return [];
  }
  const hand = state.hands[seat];
  if (state.rules.variant === 'mirror') {
    const spadesCount = hand.filter((c) => c.suit === 'spades').length;
    return [spadesCount];
  }
  if (state.rules.variant === 'whiz') {
    const spadesCount = hand.filter((c) => c.suit === 'spades').length;
    return spadesCount === 0 ? [0] : [0, spadesCount];
  }
  // Standard & Suicide allow 0..13 (Suicide partner Nil enforcement handled on bid validation if needed)
  return Array.from({ length: 14 }, (_, i) => i);
}

function determineSpadesTrickWinner(trick: PlayedCard[]): SeatIndex {
  const leadSuit = trick[0].card.suit;
  let winningPlay = trick[0];

  for (let i = 1; i < trick.length; i++) {
    const play = trick[i];
    const winIsSpade = winningPlay.card.suit === 'spades';
    const playIsSpade = play.card.suit === 'spades';

    if (playIsSpade && !winIsSpade) {
      winningPlay = play;
    } else if (play.card.suit === winningPlay.card.suit) {
      if (RANK_VALUE[play.card.rank] > RANK_VALUE[winningPlay.card.rank]) {
        winningPlay = play;
      }
    } else if (!winIsSpade && play.card.suit === leadSuit) {
      // Already handled if winningPlay.suit === leadSuit, kept for clarity
      if (RANK_VALUE[play.card.rank] > RANK_VALUE[winningPlay.card.rank]) {
        winningPlay = play;
      }
    }
  }

  return winningPlay.seat;
}

function scoreSpadesHand(state: SpadesState): SpadesState {
  const bids = state.bids as [number, number, number, number];
  const tricks = state.tricksTaken;
  const rules = state.rules;

  const pointsDelta: Record<Team, number> = { NS: 0, EW: 0 };
  const bagsDelta: Record<Team, number> = { NS: 0, EW: 0 };
  const bagPenaltyTriggered: Record<Team, boolean> = { NS: false, EW: false };

  const teams: { team: Team; seats: [SeatIndex, SeatIndex] }[] = [
    { team: 'NS', seats: [0, 2] },
    { team: 'EW', seats: [1, 3] },
  ];

  const nextScores = { ...state.scores };
  const nextBags = { ...state.bags };

  for (const { team, seats } of teams) {
    let teamBid = 0;
    let teamTricks = 0;

    for (const s of seats) {
      const b = bids[s];
      const t = tricks[s];
      if (b === 0) {
        const nilValue = state.blindNil[s]
          ? rules.blindNilPoints
          : rules.nilPoints;
        pointsDelta[team] += t === 0 ? nilValue : -nilValue;
      } else {
        teamBid += b;
        teamTricks += t;
      }
    }

    if (teamBid > 0) {
      const contractPoints = teamBid === 10 ? 200 : teamBid * 10;
      if (teamTricks >= teamBid) {
        const overtricks = teamTricks - teamBid;
        pointsDelta[team] += contractPoints + overtricks;
        bagsDelta[team] += overtricks;
      } else {
        pointsDelta[team] -= contractPoints;
      }
    } else {
      // Both players bid Nil: any tricks taken by them count as bags if not already penalized?
      // Standard Trickster rule: Nil tricks don't count toward team bid, no bags if both nil.
    }

    nextScores[team] += pointsDelta[team];
    nextBags[team] += bagsDelta[team];

    while (nextBags[team] >= rules.bagLimit) {
      nextBags[team] -= rules.bagLimit;
      nextScores[team] -= rules.bagPenalty;
      pointsDelta[team] -= rules.bagPenalty;
      bagPenaltyTriggered[team] = true;
    }
  }

  let winner: Team | null = null;
  const nsReached = nextScores.NS >= rules.targetScore;
  const ewReached = nextScores.EW >= rules.targetScore;
  if (nsReached || ewReached) {
    if (nextScores.NS > nextScores.EW) {
      winner = 'NS';
    } else if (nextScores.EW > nextScores.NS) {
      winner = 'EW';
    }
    // If tied at or above targetScore, play another hand to break tie
  }

  const summary: SpadesHandSummary = {
    handNumber: state.handNumber,
    bids,
    blindNil: [...state.blindNil] as [boolean, boolean, boolean, boolean],
    tricksTaken: [...tricks] as [number, number, number, number],
    pointsDelta,
    bagsDelta,
    bagPenaltyTriggered,
  };

  return {
    ...state,
    phase: winner ? 'GAME_OVER' : 'HAND_COMPLETE',
    scores: nextScores,
    bags: nextBags,
    winner,
    lastHandSummary: summary,
    handHistory: [...state.handHistory, summary],
  };
}

export function canBidBlindNil(state: SpadesState, seat: SeatIndex): boolean {
  if (state.rules.allowBlindNil === 'never') return false;
  if (state.rules.allowBlindNil === 'anytime') return true;
  const myTeam = getSeatTeam(seat);
  const oppTeam: Team = myTeam === 'NS' ? 'EW' : 'NS';
  return state.scores[oppTeam] - state.scores[myTeam] >= 200;
}

export function canClaimSpadesTricks(
  state: SpadesState,
  seat: SeatIndex
): boolean {
  if (
    state.phase !== 'PLAYING' ||
    state.currentTurn !== seat ||
    state.currentTrick.length !== 0 ||
    state.hands[seat].length === 0
  ) {
    return false;
  }

  const otherCards = state.hands.flatMap((h, idx) => (idx === seat ? [] : h));
  const otherSpades = otherCards.filter((c) => c.suit === 'spades');
  const maxOtherSpade = otherSpades.reduce(
    (max, c) => Math.max(max, RANK_VALUE[c.rank]),
    0
  );

  for (const card of state.hands[seat]) {
    if (card.suit === 'spades') {
      if (RANK_VALUE[card.rank] <= maxOtherSpade) return false;
    } else {
      if (otherSpades.length > 0) return false;
      const maxSameSuit = otherCards
        .filter((c) => c.suit === card.suit)
        .reduce((max, c) => Math.max(max, RANK_VALUE[c.rank]), 0);
      if (RANK_VALUE[card.rank] <= maxSameSuit) return false;
    }
  }
  return true;
}

export function applySpadesAction(
  state: SpadesState,
  action: SpadesAction
): SpadesState {
  if (action.type === 'LOOK_AT_HAND') {
    if (state.phase !== 'BIDDING') {
      return state;
    }
    if (state.handRevealed[action.seat]) {
      return state;
    }
    const nextRevealed = [...state.handRevealed] as SpadesState['handRevealed'];
    nextRevealed[action.seat] = true;
    return {
      ...state,
      handRevealed: nextRevealed,
    };
  }

  if (action.type === 'PLACE_BID') {
    if (state.phase !== 'BIDDING') {
      throw new Error(`Cannot bid during phase ${state.phase}`);
    }
    if (action.seat !== state.currentTurn) {
      throw new Error(`Not seat ${action.seat}'s turn to bid`);
    }
    const legalBids = getLegalSpadesBids(state, action.seat);
    if (!legalBids.includes(action.bid)) {
      throw new Error(`Illegal bid ${action.bid} for seat ${action.seat}`);
    }
    if (action.blind && !canBidBlindNil(state, action.seat)) {
      throw new Error('Not eligible to bid Blind Nil');
    }
    if (action.blind && state.handRevealed[action.seat]) {
      throw new Error('Cannot bid Blind Nil after looking at cards');
    }
    const isBlind = Boolean(action.blind && action.bid === 0);

    const nextBids = [...state.bids] as SpadesState['bids'];
    nextBids[action.seat] = action.bid;
    const nextBlind = [...state.blindNil] as SpadesState['blindNil'];
    nextBlind[action.seat] = isBlind;
    const nextRevealed = [...state.handRevealed] as SpadesState['handRevealed'];
    nextRevealed[action.seat] = true;

    const allBid = nextBids.every((b) => b !== null);
    const firstLeader = nextSeat(state.dealer);

    return {
      ...state,
      bids: nextBids,
      blindNil: nextBlind,
      handRevealed: allBid ? [true, true, true, true] : nextRevealed,
      phase: allBid ? 'PLAYING' : 'BIDDING',
      currentTurn: allBid ? firstLeader : nextSeat(action.seat),
      leadSeat: firstLeader,
    };
  }

  if (action.type === 'PLAY_CARD') {
    if (state.phase !== 'PLAYING') {
      throw new Error(`Cannot play card during phase ${state.phase}`);
    }
    if (action.seat !== state.currentTurn) {
      throw new Error(`Not seat ${action.seat}'s turn to play`);
    }

    const legalCards = getLegalSpadesCards(state, action.seat);
    if (!legalCards.some((c) => cardsEqual(c, action.card))) {
      throw new Error(
        `Illegal card ${action.card.rank}-${action.card.suit} for seat ${action.seat}`
      );
    }

    const nextHands = state.hands.map((h, idx) =>
      idx === action.seat ? h.filter((c) => !cardsEqual(c, action.card)) : h
    ) as [Card[], Card[], Card[], Card[]];

    const nextTrick = [...state.currentTrick, { seat: action.seat, card: action.card }];
    const spadesBroken = state.spadesBroken || action.card.suit === 'spades';

    if (nextTrick.length < 4) {
      return {
        ...state,
        hands: nextHands,
        currentTrick: nextTrick,
        spadesBroken,
        currentTurn: nextSeat(action.seat),
      };
    }

    const trickWinner = determineSpadesTrickWinner(nextTrick);
    const nextTricks = [...state.tricksTaken] as [number, number, number, number];
    nextTricks[trickWinner] += 1;
    const trickNumber = nextTricks.reduce((a, b) => a + b, 0);

    const handFinished = nextHands.every((h) => h.length === 0);
    const updatedState: SpadesState = {
      ...state,
      hands: nextHands,
      currentTrick: [],
      lastCompletedTrick: {
        cards: nextTrick,
        winner: trickWinner,
        trickNumber,
      },
      tricksTaken: nextTricks,
      spadesBroken,
      leadSeat: trickWinner,
      currentTurn: trickWinner,
    };

    return handFinished ? scoreSpadesHand(updatedState) : updatedState;
  }

  if (action.type === 'CLAIM_REMAINING') {
    if (!canClaimSpadesTricks(state, action.seat)) {
      throw new Error('Cannot claim remaining tricks: not all cards are guaranteed winners');
    }
    const remaining = state.hands[action.seat].length;
    const nextTricks = [...state.tricksTaken] as [number, number, number, number];
    nextTricks[action.seat] += remaining;
    return scoreSpadesHand({
      ...state,
      hands: [[], [], [], []],
      currentTrick: [],
      tricksTaken: nextTricks,
      lastClaim: { seat: action.seat, count: remaining },
    });
  }

  throw new Error('Unknown SpadesAction');
}
