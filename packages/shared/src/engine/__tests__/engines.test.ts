import { describe, expect, it } from 'vitest';
import {
  applyEuchreAction,
  applySpadesAction,
  canClaimSpadesTricks,
  canGoUnder,
  DEFAULT_EUCHRE_RULES,
  DEFAULT_SPADES_RULES,
  getEuchreCardStrength,
  getLegalEuchreCards,
  getLegalSpadesCards,
  getRelativePosition,
  startEuchreGame,
  startSpadesGame,
} from '../../index.js';

describe('Seat rotation', () => {
  it('anchors viewer at south and rotates clockwise', () => {
    expect(getRelativePosition(0, 0)).toBe('south');
    expect(getRelativePosition(0, 1)).toBe('west');
    expect(getRelativePosition(0, 2)).toBe('north');
    expect(getRelativePosition(0, 3)).toBe('east');

    expect(getRelativePosition(2, 2)).toBe('south');
    expect(getRelativePosition(2, 3)).toBe('west');
    expect(getRelativePosition(2, 0)).toBe('north');
    expect(getRelativePosition(2, 1)).toBe('east');
  });
});

describe('Spades engine', () => {
  it('deals 13 cards to each seat and completes a full hand', () => {
    let state = startSpadesGame(DEFAULT_SPADES_RULES, 0, () => 0.42);
    expect(state.hands.every((h) => h.length === 13)).toBe(true);
    expect(state.phase).toBe('BIDDING');

    // 4 players bid 3 each
    for (let i = 0; i < 4; i++) {
      state = applySpadesAction(state, {
        type: 'PLACE_BID',
        seat: state.currentTurn,
        bid: 3,
      });
    }
    expect(state.phase).toBe('PLAYING');

    // Play all 13 tricks (52 cards) using legal moves
    for (let t = 0; t < 52; t++) {
      const seat = state.currentTurn;
      const legal = getLegalSpadesCards(state, seat);
      expect(legal.length).toBeGreaterThan(0);
      state = applySpadesAction(state, {
        type: 'PLAY_CARD',
        seat,
        card: legal[0],
      });
    }

    expect(state.phase).toBe('HAND_COMPLETE');
    const totalTricks = state.tricksTaken.reduce((a, b) => a + b, 0);
    expect(totalTricks).toBe(13);
    expect(state.lastHandSummary).not.toBeNull();
  });

  it('scores 200 points for a successful 10-for-200 team bid', () => {
    let state = startSpadesGame(DEFAULT_SPADES_RULES, 0, () => 0.42);
    // Bids: NS = 6 + 4 = 10, EW = 1 + 1 = 2
    state = applySpadesAction(state, { type: 'PLACE_BID', seat: 1, bid: 1 });
    state = applySpadesAction(state, { type: 'PLACE_BID', seat: 2, bid: 6 });
    state = applySpadesAction(state, { type: 'PLACE_BID', seat: 3, bid: 1 });
    state = applySpadesAction(state, { type: 'PLACE_BID', seat: 0, bid: 4 });

    // Force end of hand with NS taking exactly 10 tricks
    state.hands = [[], [], [], []];
    state.tricksTaken = [5, 1, 5, 2];
    state.currentTrick = [];
    // Trigger scoring via a dummy 1-card last trick
    state.hands[0] = [{ suit: 'spades', rank: 'A' }];
    state.hands[1] = [{ suit: 'spades', rank: '2' }];
    state.hands[2] = [{ suit: 'spades', rank: '3' }];
    state.hands[3] = [{ suit: 'spades', rank: '4' }];
    state.tricksTaken = [4, 1, 5, 2];
    state.currentTurn = 0;

    for (let i = 0; i < 4; i++) {
      const s = state.currentTurn;
      state = applySpadesAction(state, {
        type: 'PLAY_CARD',
        seat: s,
        card: state.hands[s][0],
      });
    }

    expect(state.scores.NS).toBe(200);
    expect(state.lastHandSummary?.pointsDelta.NS).toBe(200);
  });

  it('allows claiming remaining tricks only when all cards are guaranteed winners', () => {
    const state = startSpadesGame(DEFAULT_SPADES_RULES, 0);
    state.phase = 'PLAYING';
    state.currentTurn = 0;
    state.bids = [3, 3, 3, 3];
    state.tricksTaken = [5, 2, 2, 2];
    state.currentTrick = [];
    // Seat 0 holds A♠, K♠; others hold Q♠, 2♥, 3♣, 4♦
    state.hands = [
      [
        { suit: 'spades', rank: 'A' },
        { suit: 'spades', rank: 'K' },
      ],
      [
        { suit: 'spades', rank: 'Q' },
        { suit: 'hearts', rank: '2' },
      ],
      [
        { suit: 'clubs', rank: '3' },
        { suit: 'diamonds', rank: '4' },
      ],
      [
        { suit: 'hearts', rank: '5' },
        { suit: 'clubs', rank: '6' },
      ],
    ];

    expect(canClaimSpadesTricks(state, 0)).toBe(true);
    const finished = applySpadesAction(state, {
      type: 'CLAIM_REMAINING',
      seat: 0,
    });
    expect(finished.phase).toBe('HAND_COMPLETE');
    expect(finished.tricksTaken[0]).toBe(7);

    // If opponent holds A♠ while seat 0 holds K♠, claim must be rejected
    state.hands[1][0] = { suit: 'spades', rank: 'A' };
    state.hands[0][0] = { suit: 'spades', rank: 'Q' };
    expect(canClaimSpadesTricks(state, 0)).toBe(false);
  });
});

describe('Euchre engine', () => {
  it('ranks Right Bower > Left Bower > Ace of trump', () => {
    const rightBower = { suit: 'spades' as const, rank: 'J' as const };
    const leftBower = { suit: 'clubs' as const, rank: 'J' as const };
    const aceTrump = { suit: 'spades' as const, rank: 'A' as const };

    const rScore = getEuchreCardStrength(rightBower, 'spades', 'hearts');
    const lScore = getEuchreCardStrength(leftBower, 'spades', 'hearts');
    const aScore = getEuchreCardStrength(aceTrump, 'spades', 'hearts');

    expect(rScore).toBeGreaterThan(lScore);
    expect(lScore).toBeGreaterThan(aScore);
  });

  it('plays a full Euchre hand with order up, dealer discard, and 5 tricks', () => {
    let state = startEuchreGame(DEFAULT_EUCHRE_RULES, 0, () => 0.25);
    expect(state.hands.every((h) => h.length === 5)).toBe(true);
    expect(state.phase).toBe('CALL_TRUMP_R1');

    // Seat 1 orders up
    state = applyEuchreAction(state, {
      type: 'ORDER_UP',
      seat: state.currentTurn,
      alone: false,
    });
    expect(state.phase).toBe('DEALER_DISCARD');
    expect(state.hands[state.dealer].length).toBe(6);

    // Dealer discards
    state = applyEuchreAction(state, {
      type: 'DEALER_DISCARD',
      seat: state.dealer,
      card: state.hands[state.dealer][0],
    });
    expect(state.phase).toBe('PLAYING');
    expect(state.hands[state.dealer].length).toBe(5);

    // Play 5 tricks (20 cards)
    for (let i = 0; i < 20; i++) {
      const seat = state.currentTurn;
      const legal = getLegalEuchreCards(state, seat);
      expect(legal.length).toBeGreaterThan(0);
      state = applyEuchreAction(state, {
        type: 'PLAY_CARD',
        seat,
        card: legal[0],
      });
    }

    expect(state.phase).toBe('HAND_COMPLETE');
    expect(state.tricksTaken.NS + state.tricksTaken.EW).toBe(5);
  });

  it('allows Going Under with 3+ 9s/10s and swaps 3 cards with the kitty', () => {
    let state = startEuchreGame(DEFAULT_EUCHRE_RULES, 0);
    state.currentTurn = 1;
    state.hands[1] = [
      { suit: 'spades', rank: '9' },
      { suit: 'hearts', rank: '9' },
      { suit: 'clubs', rank: '10' },
      { suit: 'diamonds', rank: 'K' },
      { suit: 'spades', rank: 'Q' },
    ];
    state.kitty = [
      { suit: 'hearts', rank: 'Q' },
      { suit: 'spades', rank: 'A' },
      { suit: 'spades', rank: 'J' },
      { suit: 'clubs', rank: 'A' },
    ];

    expect(canGoUnder(state.hands[1])).toBe(true);
    state = applyEuchreAction(state, { type: 'GO_UNDER', seat: 1 });
    expect(state.phase).toBe('GO_UNDER_DISCARD');
    expect(state.wentUnderUsed).toBe(true);
    expect(state.hands[1]).toHaveLength(8);
    expect(state.hands[1].some((c) => c.rank === 'A')).toBe(true);

    // Select 3 cards to discard back to the kitty
    const discards = state.hands[1].slice(0, 3);
    state = applyEuchreAction(state, {
      type: 'GO_UNDER_DISCARD',
      seat: 1,
      cards: discards,
    });
    expect(state.phase).toBe('CALL_TRUMP_R1');
    expect(state.hands[1]).toHaveLength(5);
  });
});
