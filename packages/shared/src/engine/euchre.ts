import { EuchreRulesConfig } from '../rules/config.js';
import {
  getPartnerSeat,
  getSeatTeam,
  nextSeat,
  SeatIndex,
  Team,
} from '../seats.js';
import {
  ALL_SUITS,
  Card,
  cardsEqual,
  createDeck,
  EUCHRE_24_RANKS,
  getSameColorSuit,
  RANK_VALUE,
  shuffleDeck,
  Suit,
} from './deck.js';
import { CompletedTrick, PlayedCard } from './spades.js';

export type EuchrePhase =
  | 'CALL_TRUMP_R1'
  | 'GO_UNDER_DISCARD'
  | 'DEALER_DISCARD'
  | 'CALL_TRUMP_R2'
  | 'PLAYING'
  | 'HAND_COMPLETE'
  | 'GAME_OVER';

export interface EuchreHandSummary {
  handNumber: number;
  trumpSuit: Suit | null;
  isNoTrump: boolean;
  makerTeam: Team;
  callingSeat: SeatIndex;
  goingAlone: boolean;
  tricksTaken: Record<Team, number>;
  pointsDelta: Record<Team, number>;
  wasEuchred: boolean;
  wasMarch: boolean;
}

export interface EuchreState {
  gameType: 'euchre';
  rules: EuchreRulesConfig;
  phase: EuchrePhase;
  handNumber: number;
  dealer: SeatIndex;
  currentTurn: SeatIndex;
  hands: [Card[], Card[], Card[], Card[]];
  startingHands: [Card[], Card[], Card[], Card[]];
  kitty: Card[];
  turnedUpCard: Card;
  turnedDownSuit: Suit;
  trumpSuit: Suit | null;
  isNoTrump: boolean;
  makerTeam: Team | null;
  callingSeat: SeatIndex | null;
  goingAlone: boolean;
  sittingOutSeat: SeatIndex | null;
  wentUnderUsed: boolean;
  wentUnderSeats: [boolean, boolean, boolean, boolean];
  passedSeats: [boolean, boolean, boolean, boolean];
  passCount: number;
  tricksTaken: Record<Team, number>;
  tricksTakenBySeat: [number, number, number, number];
  currentTrick: PlayedCard[];
  lastCompletedTrick: CompletedTrick | null;
  leadSeat: SeatIndex;
  scores: Record<Team, number>;
  winner: Team | null;
  lastClaim: { seat: SeatIndex; count: number } | null;
  lastHandSummary: EuchreHandSummary | null;
  handHistory: EuchreHandSummary[];
}

export type EuchreAction =
  | { type: 'ORDER_UP'; seat: SeatIndex; alone?: boolean }
  | { type: 'PASS_TRUMP'; seat: SeatIndex }
  | {
      type: 'CALL_TRUMP';
      seat: SeatIndex;
      suit?: Suit;
      noTrump?: boolean;
      alone?: boolean;
    }
  | { type: 'GO_UNDER'; seat: SeatIndex }
  | { type: 'GO_UNDER_DISCARD'; seat: SeatIndex; cards: Card[] }
  | { type: 'DEALER_DISCARD'; seat: SeatIndex; card: Card }
  | { type: 'PLAY_CARD'; seat: SeatIndex; card: Card }
  | { type: 'CLAIM_REMAINING'; seat: SeatIndex };

export function canGoUnder(hand: Card[]): boolean {
  return hand.filter((c) => c.rank === '9' || c.rank === '10').length >= 3;
}

function dealEuchreHand(rng: () => number): {
  hands: [Card[], Card[], Card[], Card[]];
  kitty: Card[];
  turnedUpCard: Card;
} {
  const deck = shuffleDeck(createDeck(EUCHRE_24_RANKS), rng);
  const hands: [Card[], Card[], Card[], Card[]] = [
    deck.slice(0, 5),
    deck.slice(5, 10),
    deck.slice(10, 15),
    deck.slice(15, 20),
  ];
  const kitty = deck.slice(20, 24);
  return { hands, kitty, turnedUpCard: kitty[0] };
}

export function getEffectiveSuit(card: Card, trumpSuit: Suit): Suit {
  if (card.rank === 'J' && card.suit === getSameColorSuit(trumpSuit)) {
    return trumpSuit;
  }
  return card.suit;
}

export function getEuchreCardStrength(
  card: Card,
  trumpSuit: Suit,
  leadSuit: Suit
): number {
  const effectiveSuit = getEffectiveSuit(card, trumpSuit);

  if (effectiveSuit === trumpSuit) {
    if (card.rank === 'J' && card.suit === trumpSuit) {
      return 1000; // Right Bower
    }
    if (card.rank === 'J' && card.suit === getSameColorSuit(trumpSuit)) {
      return 900; // Left Bower
    }
    return 800 + RANK_VALUE[card.rank];
  }

  if (effectiveSuit === leadSuit) {
    return 400 + RANK_VALUE[card.rank];
  }

  return RANK_VALUE[card.rank];
}

export function startEuchreGame(
  rules: EuchreRulesConfig,
  dealer: SeatIndex = 0,
  rng: () => number = Math.random
): EuchreState {
  const { hands, kitty, turnedUpCard } = dealEuchreHand(rng);
  const firstTurn = nextSeat(dealer);
  return {
    gameType: 'euchre',
    rules,
    phase: 'CALL_TRUMP_R1',
    handNumber: 1,
    dealer,
    currentTurn: firstTurn,
    hands,
    startingHands: hands.map((h) => [...h]) as [Card[], Card[], Card[], Card[]],
    kitty,
    turnedUpCard,
    turnedDownSuit: turnedUpCard.suit,
    trumpSuit: null,
    isNoTrump: false,
    makerTeam: null,
    callingSeat: null,
    goingAlone: false,
    sittingOutSeat: null,
    wentUnderUsed: false,
    wentUnderSeats: [false, false, false, false],
    passedSeats: [false, false, false, false],
    passCount: 0,
    tricksTaken: { NS: 0, EW: 0 },
    tricksTakenBySeat: [0, 0, 0, 0],
    currentTrick: [],
    lastCompletedTrick: null,
    lastClaim: null,
    leadSeat: firstTurn,
    scores: { NS: 0, EW: 0 },
    winner: null,
    lastHandSummary: null,
    handHistory: [],
  };
}

export function startNextEuchreHand(
  state: EuchreState,
  rng: () => number = Math.random
): EuchreState {
  if (state.phase === 'GAME_OVER') {
    throw new Error('Cannot start next hand after game over');
  }
  const nextDealer = nextSeat(state.dealer);
  const firstTurn = nextSeat(nextDealer);
  const { hands, kitty, turnedUpCard } = dealEuchreHand(rng);
  return {
    ...state,
    phase: 'CALL_TRUMP_R1',
    handNumber: state.handNumber + 1,
    dealer: nextDealer,
    currentTurn: firstTurn,
    hands,
    startingHands: hands.map((h) => [...h]) as [Card[], Card[], Card[], Card[]],
    kitty,
    turnedUpCard,
    turnedDownSuit: turnedUpCard.suit,
    trumpSuit: null,
    isNoTrump: false,
    makerTeam: null,
    callingSeat: null,
    goingAlone: false,
    sittingOutSeat: null,
    wentUnderUsed: false,
    wentUnderSeats: [false, false, false, false],
    passedSeats: [false, false, false, false],
    passCount: 0,
    tricksTaken: { NS: 0, EW: 0 },
    tricksTakenBySeat: [0, 0, 0, 0],
    currentTrick: [],
    lastCompletedTrick: null,
    lastClaim: null,
    leadSeat: firstTurn,
  };
}

function nextActiveSeat(seat: SeatIndex, sittingOut: SeatIndex | null): SeatIndex {
  let candidate = nextSeat(seat);
  if (sittingOut !== null && candidate === sittingOut) {
    candidate = nextSeat(candidate);
  }
  return candidate;
}

export function getLegalEuchreCards(state: EuchreState, seat: SeatIndex): Card[] {
  if (
    state.phase !== 'PLAYING' ||
    state.currentTurn !== seat ||
    (state.trumpSuit === null && !state.isNoTrump) ||
    state.sittingOutSeat === seat
  ) {
    return [];
  }
  const hand = state.hands[seat];
  if (state.currentTrick.length === 0) {
    return [...hand];
  }
  const leadSuit = state.isNoTrump
    ? state.currentTrick[0].card.suit
    : getEffectiveSuit(state.currentTrick[0].card, state.trumpSuit!);
  const matching = hand.filter((c) =>
    state.isNoTrump
      ? c.suit === leadSuit
      : getEffectiveSuit(c, state.trumpSuit!) === leadSuit
  );
  return matching.length > 0 ? matching : [...hand];
}

function determineEuchreTrickWinner(
  trick: PlayedCard[],
  trumpSuit: Suit | null,
  isNoTrump = false
): SeatIndex {
  if (isNoTrump || !trumpSuit) {
    const leadSuit = trick[0].card.suit;
    let bestPlay = trick[0];
    for (let i = 1; i < trick.length; i++) {
      if (
        trick[i].card.suit === leadSuit &&
        RANK_VALUE[trick[i].card.rank] > RANK_VALUE[bestPlay.card.rank]
      ) {
        bestPlay = trick[i];
      }
    }
    return bestPlay.seat;
  }

  const leadSuit = getEffectiveSuit(trick[0].card, trumpSuit);
  let bestPlay = trick[0];
  let bestScore = getEuchreCardStrength(bestPlay.card, trumpSuit, leadSuit);

  for (let i = 1; i < trick.length; i++) {
    const score = getEuchreCardStrength(trick[i].card, trumpSuit, leadSuit);
    if (score > bestScore) {
      bestScore = score;
      bestPlay = trick[i];
    }
  }
  return bestPlay.seat;
}

function scoreEuchreHand(state: EuchreState): EuchreState {
  const makerTeam = state.makerTeam!;
  const defenderTeam: Team = makerTeam === 'NS' ? 'EW' : 'NS';
  const makerTricks = state.tricksTaken[makerTeam];

  const pointsDelta: Record<Team, number> = { NS: 0, EW: 0 };
  let wasEuchred = false;
  let wasMarch = false;

  if (makerTricks >= 3) {
    if (makerTricks === 5) {
      wasMarch = true;
      pointsDelta[makerTeam] = state.goingAlone ? 4 : 2;
    } else {
      pointsDelta[makerTeam] = 1;
    }
  } else {
    wasEuchred = true;
    pointsDelta[defenderTeam] = 2;
  }

  const nextScores = {
    NS: state.scores.NS + pointsDelta.NS,
    EW: state.scores.EW + pointsDelta.EW,
  };

  let winner: Team | null = null;
  if (nextScores.NS >= state.rules.targetScore) {
    winner = 'NS';
  } else if (nextScores.EW >= state.rules.targetScore) {
    winner = 'EW';
  }

  const summary: EuchreHandSummary = {
    handNumber: state.handNumber,
    trumpSuit: state.trumpSuit,
    isNoTrump: state.isNoTrump,
    makerTeam,
    callingSeat: state.callingSeat!,
    goingAlone: state.goingAlone,
    tricksTaken: { ...state.tricksTaken },
    pointsDelta,
    wasEuchred,
    wasMarch,
  };

  return {
    ...state,
    phase: winner ? 'GAME_OVER' : 'HAND_COMPLETE',
    scores: nextScores,
    winner,
    lastHandSummary: summary,
    handHistory: [...state.handHistory, summary],
  };
}

export function canClaimEuchreTricks(
  state: EuchreState,
  seat: SeatIndex
): boolean {
  if (
    state.phase !== 'PLAYING' ||
    state.currentTurn !== seat ||
    state.currentTrick.length !== 0 ||
    (state.trumpSuit === null && !state.isNoTrump) ||
    state.sittingOutSeat === seat ||
    state.hands[seat].length === 0
  ) {
    return false;
  }

  const otherCards = state.hands.flatMap((h, idx) =>
    idx === seat || idx === state.sittingOutSeat ? [] : h
  );

  if (state.isNoTrump || state.trumpSuit === null) {
    for (const card of state.hands[seat]) {
      const maxSameSuit = otherCards
        .filter((c) => c.suit === card.suit)
        .reduce((max, c) => Math.max(max, RANK_VALUE[c.rank]), 0);
      if (RANK_VALUE[card.rank] <= maxSameSuit) return false;
    }
    return true;
  }

  const trump = state.trumpSuit;
  const otherTrumps = otherCards.filter(
    (c) => getEffectiveSuit(c, trump) === trump
  );
  const maxOtherTrump = otherTrumps.reduce(
    (max, c) => Math.max(max, getEuchreCardStrength(c, trump, trump)),
    0
  );

  for (const card of state.hands[seat]) {
    const eff = getEffectiveSuit(card, trump);
    if (eff === trump) {
      if (getEuchreCardStrength(card, trump, trump) <= maxOtherTrump) {
        return false;
      }
    } else {
      if (otherTrumps.length > 0) return false;
      const maxSameSuit = otherCards
        .filter((c) => getEffectiveSuit(c, trump) === eff)
        .reduce(
          (max, c) => Math.max(max, getEuchreCardStrength(c, trump, eff)),
          0
        );
      if (getEuchreCardStrength(card, trump, eff) <= maxSameSuit) {
        return false;
      }
    }
  }
  return true;
}

export function applyEuchreAction(
  state: EuchreState,
  action: EuchreAction
): EuchreState {
  if (action.type === 'GO_UNDER') {
    if (
      !state.rules.allowGoingUnder ||
      state.phase !== 'CALL_TRUMP_R1' ||
      action.seat !== state.currentTurn ||
      state.wentUnderUsed ||
      !canGoUnder(state.hands[action.seat])
    ) {
      throw new Error('Cannot go under right now');
    }
    const fromKitty = state.kitty.slice(1, 4);
    const nextHand = [...state.hands[action.seat], ...fromKitty];
    const nextHands = state.hands.map((h, i) =>
      i === action.seat ? nextHand : h
    ) as [Card[], Card[], Card[], Card[]];

    const nextWentUnderSeats = [...state.wentUnderSeats] as [
      boolean,
      boolean,
      boolean,
      boolean,
    ];
    nextWentUnderSeats[action.seat] = true;

    return {
      ...state,
      phase: 'GO_UNDER_DISCARD',
      hands: nextHands,
      kitty: [state.kitty[0]],
      wentUnderUsed: true,
      wentUnderSeats: nextWentUnderSeats,
    };
  }

  if (action.type === 'GO_UNDER_DISCARD') {
    if (
      state.phase !== 'GO_UNDER_DISCARD' ||
      action.seat !== state.currentTurn
    ) {
      throw new Error('Not go-under discard phase');
    }
    const hand = state.hands[action.seat];
    if (action.cards.length !== 3) {
      throw new Error('Must select exactly 3 cards to discard');
    }
    for (const c of action.cards) {
      if (!hand.some((h) => cardsEqual(h, c))) {
        throw new Error('Selected card not in hand');
      }
    }
    const kept = hand.filter(
      (h) => !action.cards.some((discard) => cardsEqual(discard, h))
    );
    if (kept.length !== hand.length - 3) {
      throw new Error('Must select 3 distinct cards to discard');
    }
    const nextHands = state.hands.map((h, i) =>
      i === action.seat ? kept : h
    ) as [Card[], Card[], Card[], Card[]];

    return {
      ...state,
      phase: 'CALL_TRUMP_R1',
      hands: nextHands,
      kitty: [state.kitty[0], ...action.cards],
    };
  }

  if (action.type === 'ORDER_UP') {
    if (state.phase !== 'CALL_TRUMP_R1' || action.seat !== state.currentTurn) {
      throw new Error('Cannot order up right now');
    }
    const goingAlone = Boolean(action.alone && state.rules.allowGoingAlone);
    const sittingOutSeat = goingAlone ? getPartnerSeat(action.seat) : null;
    const dealerHand = [...state.hands[state.dealer], state.turnedUpCard];
    const nextHands = state.hands.map((h, i) =>
      i === state.dealer ? dealerHand : h
    ) as [Card[], Card[], Card[], Card[]];

    return {
      ...state,
      phase: 'DEALER_DISCARD',
      trumpSuit: state.turnedUpCard.suit,
      makerTeam: getSeatTeam(action.seat),
      callingSeat: action.seat,
      goingAlone,
      sittingOutSeat,
      hands: nextHands,
      currentTurn: state.dealer,
    };
  }

  if (action.type === 'DEALER_DISCARD') {
    if (state.phase !== 'DEALER_DISCARD' || action.seat !== state.dealer) {
      throw new Error('Not dealer discard phase');
    }
    const dealerHand = state.hands[state.dealer];
    if (!dealerHand.some((c) => cardsEqual(c, action.card))) {
      throw new Error('Card not in dealer hand');
    }
    const nextHands = state.hands.map((h, i) =>
      i === state.dealer ? h.filter((c) => !cardsEqual(c, action.card)) : h
    ) as [Card[], Card[], Card[], Card[]];

    const firstPlayer = nextActiveSeat(state.dealer, state.sittingOutSeat);
    return {
      ...state,
      phase: 'PLAYING',
      hands: nextHands,
      leadSeat: firstPlayer,
      currentTurn: firstPlayer,
    };
  }

  if (action.type === 'PASS_TRUMP') {
    if (
      (state.phase !== 'CALL_TRUMP_R1' && state.phase !== 'CALL_TRUMP_R2') ||
      action.seat !== state.currentTurn
    ) {
      throw new Error('Cannot pass trump right now');
    }

    const nextPassedSeats = [...state.passedSeats] as [
      boolean,
      boolean,
      boolean,
      boolean,
    ];
    nextPassedSeats[action.seat] = true;

    if (state.phase === 'CALL_TRUMP_R1') {
      const nextPass = state.passCount + 1;
      if (nextPass < 4) {
        return {
          ...state,
          passCount: nextPass,
          passedSeats: nextPassedSeats,
          currentTurn: nextSeat(action.seat),
        };
      }
      return {
        ...state,
        phase: 'CALL_TRUMP_R2',
        passCount: 0,
        passedSeats: [false, false, false, false],
        currentTurn: nextSeat(state.dealer),
      };
    }

    // CALL_TRUMP_R2
    if (state.rules.stickTheDealer && action.seat === state.dealer) {
      throw new Error('Stick the Dealer is enabled: dealer must call a suit');
    }
    const nextPass = state.passCount + 1;
    if (nextPass < 4) {
      return {
        ...state,
        passCount: nextPass,
        passedSeats: nextPassedSeats,
        currentTurn: nextSeat(action.seat),
      };
    }
    // All 4 passed in R2 (only when stickTheDealer is false) -> redeal
    return startNextEuchreHand(state);
  }

  if (action.type === 'CALL_TRUMP') {
    if (state.phase !== 'CALL_TRUMP_R2' || action.seat !== state.currentTurn) {
      throw new Error('Cannot call trump right now');
    }
    const isNoTrump = Boolean(action.noTrump);
    if (isNoTrump) {
      if (!state.rules.allowNoTrump) {
        throw new Error('No Trump is disabled in room rules');
      }
    } else if (
      !action.suit ||
      action.suit === state.turnedDownSuit ||
      !ALL_SUITS.includes(action.suit)
    ) {
      throw new Error(`Invalid trump suit ${action.suit}`);
    }
    const goingAlone = Boolean(action.alone && state.rules.allowGoingAlone);
    const sittingOutSeat = goingAlone ? getPartnerSeat(action.seat) : null;
    const firstPlayer = nextActiveSeat(state.dealer, sittingOutSeat);

    return {
      ...state,
      phase: 'PLAYING',
      trumpSuit: isNoTrump ? null : action.suit!,
      isNoTrump,
      makerTeam: getSeatTeam(action.seat),
      callingSeat: action.seat,
      goingAlone,
      sittingOutSeat,
      leadSeat: firstPlayer,
      currentTurn: firstPlayer,
    };
  }

  if (action.type === 'PLAY_CARD') {
    if (state.phase !== 'PLAYING' || action.seat !== state.currentTurn) {
      throw new Error('Cannot play card right now');
    }
    const legal = getLegalEuchreCards(state, action.seat);
    if (!legal.some((c) => cardsEqual(c, action.card))) {
      throw new Error('Illegal card play in Euchre');
    }

    const nextHands = state.hands.map((h, i) =>
      i === action.seat ? h.filter((c) => !cardsEqual(c, action.card)) : h
    ) as [Card[], Card[], Card[], Card[]];

    const nextTrick = [...state.currentTrick, { seat: action.seat, card: action.card }];
    const expectedTrickSize = state.goingAlone ? 3 : 4;

    if (nextTrick.length < expectedTrickSize) {
      return {
        ...state,
        hands: nextHands,
        currentTrick: nextTrick,
        currentTurn: nextActiveSeat(action.seat, state.sittingOutSeat),
      };
    }

    const trickWinner = determineEuchreTrickWinner(
      nextTrick,
      state.trumpSuit,
      state.isNoTrump
    );
    const winningTeam = getSeatTeam(trickWinner);
    const nextTricks = {
      ...state.tricksTaken,
      [winningTeam]: state.tricksTaken[winningTeam] + 1,
    };
    const nextTricksBySeat = [...state.tricksTakenBySeat] as [
      number,
      number,
      number,
      number,
    ];
    nextTricksBySeat[trickWinner] += 1;

    const totalTricks = nextTricks.NS + nextTricks.EW;
    const updatedState: EuchreState = {
      ...state,
      hands: nextHands,
      currentTrick: [],
      lastCompletedTrick: {
        cards: nextTrick,
        winner: trickWinner,
        trickNumber: totalTricks,
      },
      tricksTaken: nextTricks,
      tricksTakenBySeat: nextTricksBySeat,
      leadSeat: trickWinner,
      currentTurn: trickWinner,
    };

    return totalTricks === 5 ? scoreEuchreHand(updatedState) : updatedState;
  }

  if (action.type === 'CLAIM_REMAINING') {
    if (!canClaimEuchreTricks(state, action.seat)) {
      throw new Error('Cannot claim remaining tricks: not all cards are guaranteed winners');
    }
    const remaining = 5 - (state.tricksTaken.NS + state.tricksTaken.EW);
    const winningTeam = getSeatTeam(action.seat);
    const nextTricks = {
      ...state.tricksTaken,
      [winningTeam]: state.tricksTaken[winningTeam] + remaining,
    };
    const nextTricksBySeat = [...state.tricksTakenBySeat] as [
      number,
      number,
      number,
      number,
    ];
    nextTricksBySeat[action.seat] += remaining;
    return scoreEuchreHand({
      ...state,
      hands: [[], [], [], []],
      currentTrick: [],
      tricksTaken: nextTricks,
      tricksTakenBySeat: nextTricksBySeat,
      lastClaim: { seat: action.seat, count: remaining },
    });
  }

  throw new Error('Unknown EuchreAction');
}
