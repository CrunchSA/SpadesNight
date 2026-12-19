import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  Card,
  CardDistributionStats,
  createEmptyPlayerGameStats,
  DEFAULT_PLAYER_PREFERENCES,
  EuchreHandSummary,
  GameRecord,
  getSameColorSuit,
  PlayerGameStats,
  PlayerPreferences,
  PlayerProfileSummary,
  SpadesHandSummary,
  TeamGameStats,
} from '@spades-night/shared';

interface StoreData {
  profiles: Record<string, PlayerProfileSummary>;
  teams: Record<string, TeamGameStats>;
  games: GameRecord[];
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_CARD_BACK_BYTES = 512 * 1024;
const MIME_TO_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};
const EXT_TO_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
};

function generateProfileCode(): string {
  let code = '';
  for (let i = 0; i < 8; i++) {
    code += CODE_CHARS[crypto.randomInt(CODE_CHARS.length)];
  }
  return code;
}

export function addCardsToDistribution(
  dist: CardDistributionStats,
  cards: Card[]
): void {
  for (const c of cards) {
    dist.cardsDealt += 1;
    dist.suitCounts[c.suit] = (dist.suitCounts[c.suit] ?? 0) + 1;
    dist.rankCounts[c.rank] = (dist.rankCounts[c.rank] ?? 0) + 1;
  }
}

export function canonicalTeamKey(
  idA: string,
  idB: string,
  gameType: 'spades' | 'euchre'
): { key: string; playerIds: [string, string] } {
  const sorted: [string, string] = idA < idB ? [idA, idB] : [idB, idA];
  return {
    key: `${gameType}:${sorted[0]}:${sorted[1]}`,
    playerIds: sorted,
  };
}

export class ProfileStore {
  private readonly dataDir: string;
  private readonly dataFile: string;
  private readonly cardBacksDir: string;
  private data: StoreData;

  constructor(dataDir?: string) {
    this.dataDir =
      dataDir ?? process.env.DATA_DIR ?? path.resolve(process.cwd(), 'data');
    this.dataFile = path.join(this.dataDir, 'spadesnight.json');
    this.cardBacksDir = path.join(this.dataDir, 'card-backs');
    fs.mkdirSync(this.cardBacksDir, { recursive: true });
    this.data = this.load();
  }

  private load(): StoreData {
    try {
      if (!fs.existsSync(this.dataFile)) {
        return { profiles: {}, teams: {}, games: [] };
      }
      const raw = fs.readFileSync(this.dataFile, 'utf8');
      const parsed = JSON.parse(raw) as Partial<StoreData>;
      return {
        profiles: parsed.profiles ?? {},
        teams: parsed.teams ?? {},
        games: Array.isArray(parsed.games) ? parsed.games : [],
      };
    } catch {
      return { profiles: {}, teams: {}, games: [] };
    }
  }

  private save(): void {
    fs.mkdirSync(this.dataDir, { recursive: true });
    const tmp = `${this.dataFile}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8');
    fs.renameSync(tmp, this.dataFile);
  }

  getOrCreateProfile(
    displayName: string,
    requestedProfileId?: string
  ): PlayerProfileSummary {
    const cleanName = displayName.trim().slice(0, 24) || 'Player';
    if (requestedProfileId && this.data.profiles[requestedProfileId]) {
      const existing = this.data.profiles[requestedProfileId];
      if (existing.displayName !== cleanName) {
        existing.displayName = cleanName;
        this.save();
      }
      return existing;
    }

    const profileId =
      requestedProfileId && /^[a-zA-Z0-9_-]{8,64}$/.test(requestedProfileId)
        ? requestedProfileId
        : crypto.randomUUID();

    let profileCode = generateProfileCode();
    const existingCodes = new Set(
      Object.values(this.data.profiles).map((p) => p.profileCode)
    );
    while (existingCodes.has(profileCode)) {
      profileCode = generateProfileCode();
    }

    const profile: PlayerProfileSummary = {
      profileId,
      displayName: cleanName,
      profileCode,
      preferences: { ...DEFAULT_PLAYER_PREFERENCES },
      spades: createEmptyPlayerGameStats(),
      euchre: createEmptyPlayerGameStats(),
    };
    this.data.profiles[profileId] = profile;
    this.save();
    return profile;
  }

  getProfile(profileId: string): PlayerProfileSummary | null {
    return this.data.profiles[profileId] ?? null;
  }

  linkByProfileCode(
    profileCode: string,
    newDisplayName?: string
  ): PlayerProfileSummary | null {
    const normalized = profileCode.trim().toUpperCase();
    const found = Object.values(this.data.profiles).find(
      (p) => p.profileCode === normalized
    );
    if (!found) return null;
    if (newDisplayName && newDisplayName.trim()) {
      found.displayName = newDisplayName.trim().slice(0, 24);
      this.save();
    }
    return found;
  }

  updateDisplayName(
    profileId: string,
    displayName: string
  ): PlayerProfileSummary | null {
    const profile = this.data.profiles[profileId];
    if (!profile) return null;
    const clean = displayName.trim().slice(0, 24) || 'Player';
    profile.displayName = clean;
    this.save();
    return profile;
  }

  exportData(): StoreData {
    return this.data;
  }

  updatePreferences(
    profileId: string,
    patch: Partial<PlayerPreferences>
  ): PlayerProfileSummary | null {
    const profile = this.data.profiles[profileId];
    if (!profile) return null;
    profile.preferences = {
      ...profile.preferences,
      ...patch,
    };
    this.save();
    return profile;
  }

  saveCustomCardBack(
    profileId: string,
    mimeType: string,
    bytes: Buffer
  ): PlayerProfileSummary {
    const profile = this.data.profiles[profileId];
    if (!profile) {
      throw new Error('Profile not found');
    }
    const ext = MIME_TO_EXT[mimeType];
    if (!ext) {
      throw new Error('Unsupported image format (use PNG, JPEG, or WebP)');
    }
    if (bytes.length === 0 || bytes.length > MAX_CARD_BACK_BYTES) {
      throw new Error('Card back image must be 512 KB or smaller');
    }

    // Remove any previous custom card back files for this profileId
    for (const oldExt of Object.values(MIME_TO_EXT)) {
      const oldPath = path.join(this.cardBacksDir, `${profileId}.${oldExt}`);
      if (fs.existsSync(oldPath)) {
        fs.unlinkSync(oldPath);
      }
    }

    const filename = `${profileId}.${ext}`;
    fs.writeFileSync(path.join(this.cardBacksDir, filename), bytes);
    profile.preferences = {
      ...profile.preferences,
      cardBack: 'custom',
      customCardBackUrl: `/api/card-backs/${filename}?v=${Date.now()}`,
    };
    this.save();
    return profile;
  }

  readCardBackFile(
    filename: string
  ): { mimeType: string; bytes: Buffer } | null {
    if (!/^[a-zA-Z0-9_-]+\.(png|jpg|webp)$/.test(filename)) {
      return null;
    }
    const fullPath = path.join(this.cardBacksDir, filename);
    if (!fs.existsSync(fullPath)) return null;
    const ext = path.extname(filename).slice(1);
    const mimeType = EXT_TO_MIME[ext];
    if (!mimeType) return null;
    return { mimeType, bytes: fs.readFileSync(fullPath) };
  }

  private getOrCreateTeam(
    idA: string,
    idB: string,
    gameType: 'spades' | 'euchre'
  ): TeamGameStats {
    const { key, playerIds } = canonicalTeamKey(idA, idB, gameType);
    let team = this.data.teams[key];
    if (!team) {
      team = {
        key,
        playerIds,
        players: [
          this.data.profiles[playerIds[0]]?.displayName ?? 'Player',
          this.data.profiles[playerIds[1]]?.displayName ?? 'Player',
        ],
        gameType,
        gamesPlayed: 0,
        gamesWon: 0,
        handsPlayed: 0,
        tricksWon: 0,
        totalPoints: 0,
        totalBags: 0,
      };
      this.data.teams[key] = team;
    } else {
      team.players = [
        this.data.profiles[playerIds[0]]?.displayName ?? team.players[0],
        this.data.profiles[playerIds[1]]?.displayName ?? team.players[1],
      ];
    }
    return team;
  }

  recordSpadesHand(params: {
    seats: Array<{
      seat: 0 | 1 | 2 | 3;
      profileId: string | null;
      displayName: string;
      isBot: boolean;
      startingHand: Card[];
    }>;
    summary: SpadesHandSummary;
    claimedBySeat?: number | null;
  }): void {
    const { seats, summary, claimedBySeat } = params;
    for (const s of seats) {
      if (s.isBot || !s.profileId) continue;
      const profile = this.getOrCreateProfile(s.displayName, s.profileId);
      const st: PlayerGameStats = profile.spades;
      const teamSide = s.seat === 0 || s.seat === 2 ? 'NS' : 'EW';
      const bid = summary.bids[s.seat];
      const tricks = summary.tricksTaken[s.seat];
      const isBlindNil = summary.blindNil[s.seat];
      const isNil = !isBlindNil && bid === 0;
      const partnerSeat = ((s.seat + 2) % 4) as 0 | 1 | 2 | 3;
      const teamBid = bid + summary.bids[partnerSeat];
      const teamTricks = tricks + summary.tricksTaken[partnerSeat];

      st.handsPlayed += 1;
      st.tricksWon += tricks;
      st.totalPoints += summary.pointsDelta[teamSide];
      st.totalBid += bid;
      st.totalBags += summary.bagsDelta[teamSide];
      if (summary.bagPenaltyTriggered[teamSide]) {
        st.bagPenalties += 1;
      }
      if (isBlindNil) {
        st.blindNilAttempted += 1;
        if (tricks === 0) st.blindNilMade += 1;
      } else if (isNil) {
        st.nilAttempted += 1;
        if (tricks === 0) st.nilMade += 1;
      } else {
        if (teamTricks >= teamBid) st.bidsMade += 1;
        else st.bidsSet += 1;
        if (teamBid >= 10 && teamTricks >= teamBid) {
          st.tenForTwoHundredMade += 1;
        }
      }
      if (claimedBySeat === s.seat) {
        st.claimsMade += 1;
      }
      addCardsToDistribution(st.cardDistribution, s.startingHand);
    }

    // Team stats: human-only partnerships
    const pairs: Array<[0 | 1, 2 | 3, 'NS' | 'EW']> = [
      [0, 2, 'NS'],
      [1, 3, 'EW'],
    ];
    for (const [a, b, side] of pairs) {
      const seatA = seats[a];
      const seatB = seats[b];
      if (
        !seatA.isBot &&
        !seatB.isBot &&
        seatA.profileId &&
        seatB.profileId
      ) {
        const team = this.getOrCreateTeam(
          seatA.profileId,
          seatB.profileId,
          'spades'
        );
        team.handsPlayed += 1;
        team.tricksWon +=
          summary.tricksTaken[a] + summary.tricksTaken[b];
        team.totalPoints += summary.pointsDelta[side];
        team.totalBags += summary.bagsDelta[side];
      }
    }

    this.save();
  }

  recordEuchreHand(params: {
    seats: Array<{
      seat: 0 | 1 | 2 | 3;
      profileId: string | null;
      displayName: string;
      isBot: boolean;
      startingHand: Card[];
    }>;
    summary: EuchreHandSummary;
    wentUnderSeats?: [boolean, boolean, boolean, boolean];
  }): void {
    const { seats, summary, wentUnderSeats } = params;
    for (const s of seats) {
      if (s.isBot || !s.profileId) continue;
      const profile = this.getOrCreateProfile(s.displayName, s.profileId);
      const st: PlayerGameStats = profile.euchre;
      const teamSide = s.seat === 0 || s.seat === 2 ? 'NS' : 'EW';
      const isMakerTeam = summary.makerTeam === teamSide;

      st.handsPlayed += 1;
      st.tricksWon += summary.tricksTaken[teamSide];
      st.totalPoints += summary.pointsDelta[teamSide];

      if (isMakerTeam) {
        st.makersAttempted += 1;
        if (!summary.wasEuchred) st.makersMade += 1;
        else st.euchresSuffered += 1;
        if (summary.wasMarch) st.marches += 1;
        if (summary.goingAlone) {
          st.lonersAttempted += 1;
          if (summary.wasMarch) st.lonersMade += 1;
        }
      } else if (summary.wasEuchred) {
        st.euchresInflicted += 1;
      }

      if (wentUnderSeats?.[s.seat]) {
        st.wentUnderCount += 1;
      }

      if (summary.trumpSuit && !summary.isNoTrump) {
        const leftBowerSuit = getSameColorSuit(summary.trumpSuit);
        for (const c of s.startingHand) {
          if (
            c.rank === 'J' &&
            (c.suit === summary.trumpSuit || c.suit === leftBowerSuit)
          ) {
            st.bowersDealt += 1;
          }
        }
      }
      addCardsToDistribution(st.cardDistribution, s.startingHand);
    }

    // Team stats: human-only partnerships
    const pairs: Array<[0 | 1, 2 | 3, 'NS' | 'EW']> = [
      [0, 2, 'NS'],
      [1, 3, 'EW'],
    ];
    for (const [a, b, side] of pairs) {
      const seatA = seats[a];
      const seatB = seats[b];
      if (
        !seatA.isBot &&
        !seatB.isBot &&
        seatA.profileId &&
        seatB.profileId
      ) {
        const team = this.getOrCreateTeam(
          seatA.profileId,
          seatB.profileId,
          'euchre'
        );
        team.handsPlayed += 1;
        team.tricksWon += summary.tricksTaken[side];
        team.totalPoints += summary.pointsDelta[side];
      }
    }

    this.save();
  }

  recordCompletedGame(game: GameRecord): GameRecord {
    // Personal gamesPlayed / gamesWon (includes games with bots)
    for (const p of game.players) {
      if (p.isBot || !p.profileId) continue;
      const profile = this.getOrCreateProfile(p.displayName, p.profileId);
      const st = game.gameType === 'spades' ? profile.spades : profile.euchre;
      st.gamesPlayed += 1;
      if (p.team === game.winnerTeam) {
        st.gamesWon += 1;
      }
    }

    // Team gamesPlayed / gamesWon (human-only partnerships)
    const nsPlayers = game.players.filter((p) => p.team === 'NS');
    const ewPlayers = game.players.filter((p) => p.team === 'EW');
    for (const [pair, side] of [
      [nsPlayers, 'NS'],
      [ewPlayers, 'EW'],
    ] as const) {
      if (
        pair.length === 2 &&
        !pair[0].isBot &&
        !pair[1].isBot &&
        pair[0].profileId &&
        pair[1].profileId
      ) {
        const team = this.getOrCreateTeam(
          pair[0].profileId,
          pair[1].profileId,
          game.gameType
        );
        team.gamesPlayed += 1;
        if (game.winnerTeam === side) {
          team.gamesWon += 1;
        }
      }
    }

    this.data.games.unshift(game);
    if (this.data.games.length > 200) {
      this.data.games.length = 200;
    }
    this.save();
    return game;
  }

  getStatsSnapshot(): {
    players: PlayerProfileSummary[];
    teams: TeamGameStats[];
  } {
    const players = Object.values(this.data.profiles).sort((a, b) => {
      const aWins = a.spades.gamesWon + a.euchre.gamesWon;
      const bWins = b.spades.gamesWon + b.euchre.gamesWon;
      if (bWins !== aWins) return bWins - aWins;
      const aGames = a.spades.gamesPlayed + a.euchre.gamesPlayed;
      const bGames = b.spades.gamesPlayed + b.euchre.gamesPlayed;
      return bGames - aGames;
    });

    const teams = Object.values(this.data.teams)
      .map((t) => ({
        ...t,
        players: [
          this.data.profiles[t.playerIds[0]]?.displayName ?? t.players[0],
          this.data.profiles[t.playerIds[1]]?.displayName ?? t.players[1],
        ] as [string, string],
      }))
      .sort((a, b) => {
        if (b.gamesWon !== a.gamesWon) return b.gamesWon - a.gamesWon;
        return b.gamesPlayed - a.gamesPlayed;
      });

    return { players, teams };
  }

  listGames(limit = 50): GameRecord[] {
    return this.data.games.slice(0, limit);
  }

  getGameById(id: string): GameRecord | null {
    return this.data.games.find((g) => g.id === id) ?? null;
  }
}
