import {
  DEFAULT_EUCHRE_RULES,
  DEFAULT_SPADES_RULES,
  startEuchreGame,
  startSpadesGame,
} from '@spades-night/shared';
import { describe, expect, it } from 'vitest';
import { chooseEuchreBotAction, chooseSpadesBotAction } from '../botAI.js';

describe('Spades Bot AI strategy', () => {
  it('bids Nil with a very weak hand and no high spades', () => {
    const state = startSpadesGame(DEFAULT_SPADES_RULES, 0);
    state.currentTurn = 1;
    state.hands[1] = [
      { suit: 'spades', rank: '2' },
      { suit: 'hearts', rank: '3' },
      { suit: 'hearts', rank: '5' },
      { suit: 'hearts', rank: '7' },
      { suit: 'clubs', rank: '2' },
      { suit: 'clubs', rank: '4' },
      { suit: 'clubs', rank: '6' },
      { suit: 'diamonds', rank: '3' },
      { suit: 'diamonds', rank: '5' },
      { suit: 'diamonds', rank: '8' },
      { suit: 'diamonds', rank: '9' },
      { suit: 'clubs', rank: '8' },
      { suit: 'hearts', rank: '9' },
    ];

    const action = chooseSpadesBotAction(state, 1);
    expect(action).toEqual({ type: 'PLACE_BID', seat: 1, bid: 0 });
  });

  it('ducks with lowest card when partner is already winning the trick', () => {
    const state = startSpadesGame(DEFAULT_SPADES_RULES, 0);
    state.phase = 'PLAYING';
    state.currentTurn = 2; // Partner of seat 0
    state.bids = [3, 3, 3, 3];
    state.currentTrick = [
      { seat: 0, card: { suit: 'hearts', rank: 'A' } },
      { seat: 1, card: { suit: 'hearts', rank: '4' } },
    ];
    state.hands[2] = [
      { suit: 'hearts', rank: 'K' },
      { suit: 'hearts', rank: '2' },
    ];

    const action = chooseSpadesBotAction(state, 2);
    expect(action).toEqual({
      type: 'PLAY_CARD',
      seat: 2,
      card: { suit: 'hearts', rank: '2' },
    });
  });

  it('claims remaining tricks when all cards are guaranteed winners', () => {
    const state = startSpadesGame(DEFAULT_SPADES_RULES, 0);
    state.phase = 'PLAYING';
    state.currentTurn = 1;
    state.bids = [3, 4, 3, 2];
    state.currentTrick = [];
    state.hands = [
      [{ suit: 'hearts', rank: '2' }],
      [{ suit: 'spades', rank: 'A' }],
      [{ suit: 'clubs', rank: '3' }],
      [{ suit: 'diamonds', rank: '4' }],
    ];

    const action = chooseSpadesBotAction(state, 1);
    expect(action).toEqual({ type: 'CLAIM_REMAINING', seat: 1 });
  });
});

describe('Euchre Bot AI strategy', () => {
  it('leads Right Bower when makers hold it', () => {
    const state = startEuchreGame(DEFAULT_EUCHRE_RULES, 0);
    state.phase = 'PLAYING';
    state.trumpSuit = 'spades';
    state.makerTeam = 'NS';
    state.currentTurn = 2;
    state.currentTrick = [];
    state.hands[2] = [
      { suit: 'spades', rank: 'J' },
      { suit: 'hearts', rank: '9' },
      { suit: 'clubs', rank: 'A' },
    ];

    const action = chooseEuchreBotAction(state, 2);
    expect(action).toEqual({
      type: 'PLAY_CARD',
      seat: 2,
      card: { suit: 'spades', rank: 'J' },
    });
  });

  it('orders up and goes alone with both Bowers and strong support', () => {
    const state = startEuchreGame(DEFAULT_EUCHRE_RULES, 0);
    state.phase = 'CALL_TRUMP_R1';
    state.currentTurn = 1;
    state.turnedUpCard = { suit: 'spades', rank: 'Q' };
    state.hands[1] = [
      { suit: 'spades', rank: 'J' }, // Right Bower
      { suit: 'clubs', rank: 'J' },  // Left Bower
      { suit: 'spades', rank: 'A' },
      { suit: 'hearts', rank: 'A' },
      { suit: 'diamonds', rank: '9' },
    ];

    const action = chooseEuchreBotAction(state, 1);
    expect(action).toEqual({ type: 'ORDER_UP', seat: 1, alone: true });
  });
});
