import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createEmptyCardDistribution } from '@spades-night/shared';
import { addCardsToDistribution, ProfileStore } from '../profileStore.js';

const tempDirs: string[] = [];

function makeTempStore(): ProfileStore {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spades-store-'));
  tempDirs.push(dir);
  return new ProfileStore(dir);
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('ProfileStore', () => {
  it('preserves profileId, preferences, and stats when displayName changes', () => {
    const store = makeTempStore();
    const p1 = store.getOrCreateProfile('Chris');
    store.updatePreferences(p1.profileId, { feltColor: 'blue', cardBack: 'crimson' });

    const renamed = store.getOrCreateProfile('SpadeKing', p1.profileId);
    expect(renamed.profileId).toBe(p1.profileId);
    expect(renamed.profileCode).toBe(p1.profileCode);
    expect(renamed.displayName).toBe('SpadeKing');
    expect(renamed.preferences.feltColor).toBe('blue');
    expect(renamed.preferences.cardBack).toBe('crimson');

    const linked = store.linkByProfileCode(p1.profileCode, 'TableBoss');
    expect(linked?.profileId).toBe(p1.profileId);
    expect(linked?.displayName).toBe('TableBoss');
  });

  it('records personal stats with bots but only records human-only team stats', () => {
    const store = makeTempStore();
    const alice = store.getOrCreateProfile('Alice');
    const bob = store.getOrCreateProfile('Bob');

    // NS: Alice + Bob (human-only), EW: Charlie(bot) + Dave(bot)
    store.recordSpadesHand({
      seats: [
        {
          seat: 0,
          profileId: alice.profileId,
          displayName: 'Alice',
          isBot: false,
          startingHand: [{ suit: 'spades', rank: 'A' }],
        },
        {
          seat: 1,
          profileId: 'bot-1',
          displayName: 'Bot (East)',
          isBot: true,
          startingHand: [{ suit: 'hearts', rank: 'K' }],
        },
        {
          seat: 2,
          profileId: bob.profileId,
          displayName: 'Bob',
          isBot: false,
          startingHand: [{ suit: 'diamonds', rank: 'Q' }],
        },
        {
          seat: 3,
          profileId: 'bot-3',
          displayName: 'Bot (West)',
          isBot: true,
          startingHand: [{ suit: 'clubs', rank: '2' }],
        },
      ],
      summary: {
        handNumber: 1,
        bids: [3, 2, 2, 2],
        blindNil: [false, false, false, false],
        tricksTaken: [4, 2, 2, 1],
        pointsDelta: { NS: 51, EW: -40 },
        bagsDelta: { NS: 1, EW: 0 },
        bagPenaltyTriggered: { NS: false, EW: false },
      },
    });

    const dist = createEmptyCardDistribution();
    addCardsToDistribution(dist, [{ suit: 'spades', rank: 'A' }]);

    store.recordCompletedGame({
      id: 'game-1',
      roomCode: 'ABCD12',
      gameType: 'spades',
      completedAt: new Date().toISOString(),
      winnerTeam: 'NS',
      finalScores: { NS: 500, EW: 200 },
      finalBags: { NS: 1, EW: 0 },
      handCount: 1,
      players: [
        {
          seat: 0,
          profileId: alice.profileId,
          displayName: 'Alice',
          isBot: false,
          team: 'NS',
          tricksWon: 4,
          totalBid: 3,
          nilAttempted: 0,
          nilMade: 0,
          blindNilAttempted: 0,
          blindNilMade: 0,
          makersAttempted: 0,
          makersMade: 0,
          lonersAttempted: 0,
          lonersMade: 0,
          cardDistribution: dist,
        },
        {
          seat: 1,
          profileId: null,
          displayName: 'Bot (East)',
          isBot: true,
          team: 'EW',
          tricksWon: 2,
          totalBid: 2,
          nilAttempted: 0,
          nilMade: 0,
          blindNilAttempted: 0,
          blindNilMade: 0,
          makersAttempted: 0,
          makersMade: 0,
          lonersAttempted: 0,
          lonersMade: 0,
          cardDistribution: createEmptyCardDistribution(),
        },
        {
          seat: 2,
          profileId: bob.profileId,
          displayName: 'Bob',
          isBot: false,
          team: 'NS',
          tricksWon: 2,
          totalBid: 2,
          nilAttempted: 0,
          nilMade: 0,
          blindNilAttempted: 0,
          blindNilMade: 0,
          makersAttempted: 0,
          makersMade: 0,
          lonersAttempted: 0,
          lonersMade: 0,
          cardDistribution: createEmptyCardDistribution(),
        },
        {
          seat: 3,
          profileId: null,
          displayName: 'Bot (West)',
          isBot: true,
          team: 'EW',
          tricksWon: 1,
          totalBid: 2,
          nilAttempted: 0,
          nilMade: 0,
          blindNilAttempted: 0,
          blindNilMade: 0,
          makersAttempted: 0,
          makersMade: 0,
          lonersAttempted: 0,
          lonersMade: 0,
          cardDistribution: createEmptyCardDistribution(),
        },
      ],
      handHistory: [],
    });

    const snap = store.getStatsSnapshot();
    const aliceStats = snap.players.find((p) => p.profileId === alice.profileId)!;
    expect(aliceStats.spades.gamesPlayed).toBe(1);
    expect(aliceStats.spades.gamesWon).toBe(1);
    expect(aliceStats.spades.cardDistribution.suitCounts.spades).toBe(1);

    // Only Alice+Bob human team should exist
    expect(snap.teams).toHaveLength(1);
    expect(snap.teams[0].gamesWon).toBe(1);
    expect(store.listGames()).toHaveLength(1);
  });

  it('validates and stores custom card back images', () => {
    const store = makeTempStore();
    const p = store.getOrCreateProfile('Chris');
    expect(() =>
      store.saveCustomCardBack(p.profileId, 'image/gif', Buffer.from('abc'))
    ).toThrow();
    expect(() =>
      store.saveCustomCardBack(
        p.profileId,
        'image/png',
        Buffer.alloc(600 * 1024)
      )
    ).toThrow();

    const updated = store.saveCustomCardBack(
      p.profileId,
      'image/png',
      Buffer.from([137, 80, 78, 71])
    );
    expect(updated.preferences.cardBack).toBe('custom');
    expect(updated.preferences.customCardBackUrl).toContain(
      `/api/card-backs/${p.profileId}.png`
    );

    const file = store.readCardBackFile(`${p.profileId}.png`);
    expect(file?.mimeType).toBe('image/png');
    expect(file?.bytes).toEqual(Buffer.from([137, 80, 78, 71]));
  });
});
