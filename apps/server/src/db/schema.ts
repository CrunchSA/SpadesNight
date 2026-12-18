import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

export const gameTypeEnum = pgEnum('game_type', ['spades', 'euchre']);
export const authTypeEnum = pgEnum('auth_type', ['guest', 'account']);
export const micModeEnum = pgEnum('mic_mode', ['open', 'ptt']);
export const assetKindEnum = pgEnum('asset_kind', ['card_back', 'table_graphic']);
export const teamEnum = pgEnum('team_side', ['NS', 'EW']);

export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  displayName: text('display_name').notNull(),
  authType: authTypeEnum('auth_type').notNull().default('guest'),
  email: text('email').unique(),
  passwordHash: text('password_hash'),
  avatarUrl: text('avatar_url'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const assets = pgTable('assets', {
  id: uuid('id').defaultRandom().primaryKey(),
  ownerUserId: uuid('owner_user_id').references(() => users.id, { onDelete: 'set null' }),
  kind: assetKindEnum('kind').notNull(),
  storageKey: text('storage_key').notNull(),
  mimeType: text('mime_type').notNull(),
  width: integer('width').notNull(),
  height: integer('height').notNull(),
  isBuiltin: boolean('is_builtin').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const userPreferences = pgTable('user_preferences', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  cardBackAssetId: uuid('card_back_asset_id').references(() => assets.id, {
    onDelete: 'set null',
  }),
  tableGraphicAssetId: uuid('table_graphic_asset_id').references(() => assets.id, {
    onDelete: 'set null',
  }),
  soundboardVolume: real('soundboard_volume').notNull().default(0.8),
  soundboardMuted: boolean('soundboard_muted').notNull().default(false),
  sfxVolume: real('sfx_volume').notNull().default(0.8),
  sfxMuted: boolean('sfx_muted').notNull().default(false),
  micMode: micModeEnum('mic_mode').notNull().default('open'),
  pttKey: text('ptt_key').notNull().default('Space'),
  reducedMotion: boolean('reduced_motion').notNull().default(false),
  fastPlay: boolean('fast_play').notNull().default(false),
  savedRulePresets: jsonb('saved_rule_presets').$type<unknown[]>().notNull().default([]),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const playerStats = pgTable(
  'player_stats',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    gameType: gameTypeEnum('game_type').notNull(),
    includeBots: boolean('include_bots').notNull().default(false),
    gamesPlayed: integer('games_played').notNull().default(0),
    gamesWon: integer('games_won').notNull().default(0),
    handsPlayed: integer('hands_played').notNull().default(0),
    tricksWon: integer('tricks_won').notNull().default(0),
    bidsMade: integer('bids_made').notNull().default(0),
    bidsSet: integer('bids_set').notNull().default(0),
    nilAttempted: integer('nil_attempted').notNull().default(0),
    nilMade: integer('nil_made').notNull().default(0),
    blindNilAttempted: integer('blind_nil_attempted').notNull().default(0),
    blindNilMade: integer('blind_nil_made').notNull().default(0),
    euchresInflicted: integer('euchres_inflicted').notNull().default(0),
    euchresSuffered: integer('euchres_suffered').notNull().default(0),
    lonersAttempted: integer('loners_attempted').notNull().default(0),
    lonersMade: integer('loners_made').notNull().default(0),
    totalPoints: integer('total_points').notNull().default(0),
    totalBags: integer('total_bags').notNull().default(0),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.gameType, table.includeBots] }),
  ]
);

export const teamStats = pgTable(
  'team_stats',
  {
    playerAId: uuid('player_a_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    playerBId: uuid('player_b_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    gameType: gameTypeEnum('game_type').notNull(),
    includeBots: boolean('include_bots').notNull().default(false),
    gamesPlayed: integer('games_played').notNull().default(0),
    gamesWon: integer('games_won').notNull().default(0),
    handsPlayed: integer('hands_played').notNull().default(0),
    tricksWon: integer('tricks_won').notNull().default(0),
    totalPoints: integer('total_points').notNull().default(0),
    totalBags: integer('total_bags').notNull().default(0),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.playerAId, table.playerBId, table.gameType, table.includeBots],
    }),
    check('canonical_partner_order', sql`${table.playerAId} < ${table.playerBId}`),
  ]
);

export const matchHistory = pgTable('match_history', {
  id: uuid('id').defaultRandom().primaryKey(),
  roomCode: text('room_code').notNull(),
  gameType: gameTypeEnum('game_type').notNull(),
  hasBots: boolean('has_bots').notNull().default(false),
  rulesConfig: jsonb('rules_config').notNull(),
  nsPlayer1Id: uuid('ns_player_1_id').references(() => users.id, { onDelete: 'set null' }),
  nsPlayer2Id: uuid('ns_player_2_id').references(() => users.id, { onDelete: 'set null' }),
  ewPlayer1Id: uuid('ew_player_1_id').references(() => users.id, { onDelete: 'set null' }),
  ewPlayer2Id: uuid('ew_player_2_id').references(() => users.id, { onDelete: 'set null' }),
  winnerTeam: teamEnum('winner_team').notNull(),
  nsScore: integer('ns_score').notNull(),
  ewScore: integer('ew_score').notNull(),
  completedAt: timestamp('completed_at', { withTimezone: true }).defaultNow().notNull(),
});

export function canonicalPartnerIds(
  id1: string,
  id2: string
): [string, string] {
  return id1 < id2 ? [id1, id2] : [id2, id1];
}
