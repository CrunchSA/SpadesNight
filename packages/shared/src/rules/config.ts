import { z } from 'zod';

export const SpadesRulesSchema = z.object({
  gameType: z.literal('spades'),
  targetScore: z.number().int().min(100).max(1000).default(500),
  nilPoints: z.number().int().min(50).max(200).default(100),
  allowBlindNil: z.enum(['never', 'anytime', 'behind200']).default('anytime'),
  blindNilPoints: z.number().int().min(100).max(400).default(200),
  bagLimit: z.number().int().min(5).max(20).default(10),
  bagPenalty: z.number().int().min(50).max(200).default(100),
  canLeadSpadesAnytime: z.boolean().default(false),
  variant: z.enum(['standard', 'suicide', 'mirror', 'whiz']).default('standard'),
});

export type SpadesRulesConfig = z.infer<typeof SpadesRulesSchema>;

export const EuchreRulesSchema = z.object({
  gameType: z.literal('euchre'),
  targetScore: z.number().int().min(5).max(21).default(10),
  stickTheDealer: z.boolean().default(true),
  allowGoingAlone: z.boolean().default(true),
  allowGoingUnder: z.boolean().default(true),
  allowNoTrump: z.boolean().default(true),
  canadianLoner: z.boolean().default(false),
  deckSize: z.enum(['24']).default('24'),
});

export type EuchreRulesConfig = z.infer<typeof EuchreRulesSchema>;

export const GameRulesSchema = z.discriminatedUnion('gameType', [
  SpadesRulesSchema,
  EuchreRulesSchema,
]);

export type GameRulesConfig = z.infer<typeof GameRulesSchema>;

export const DEFAULT_SPADES_RULES: SpadesRulesConfig = SpadesRulesSchema.parse({
  gameType: 'spades',
});

export const DEFAULT_EUCHRE_RULES: EuchreRulesConfig = EuchreRulesSchema.parse({
  gameType: 'euchre',
});
