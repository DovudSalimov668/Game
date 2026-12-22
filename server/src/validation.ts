import {
  BAG_STYLES,
  BODY_TYPES,
  DEFAULT_MALL_SEED,
  DIFFICULTIES,
  EQUIP_SLOTS,
  EYE_STYLES,
  EYEWEAR_STYLES,
  HAIR_STYLES,
  HAT_STYLES,
  HEIGHT_MAX,
  HEIGHT_MIN,
  HEX_COLOR,
  isValidSeed,
  MALL_SEED_MAX_LENGTH,
  MATCH_MINUTES_OPTIONS,
  MAX_INPUTS_PER_MESSAGE,
  MOUTH_STYLES,
  NECK_STYLES,
  PANTS_STYLES,
  PLAYER_COLORS,
  PROTOCOL_VERSION,
  sanitizeChat,
  sanitizeName,
  SHIRT_STYLES,
  SHOE_STYLES,
  SKIN_TONES,
  type AdminCommand,
  type Appearance,
  type ChatPayload,
  type DisassemblePayload,
  type DropPayload,
  type EquipPayload,
  type SlotPayload,
  type UnequipPayload,
  type FusePayload,
  type HelloPayload,
  type InputPayload,
  type InteractPayload,
  type MarkTarget,
  type MatchSettings,
  type PickupPayload,
  type ProfilePayload,
  type RerollPayload,
  type UseItemPayload,
  ROBOT_KINDS,
} from '@overclock/shared';
import { z } from 'zod';

/**
 * Runtime validation of everything a client sends, with zod.
 *
 * TypeScript types vanish at runtime; a player can open DevTools and send
 * `{ moveX: 9999 }`. A zod schema describes what a valid message looks like
 * and `safeParse` checks a value against it. Anything that doesn't match is
 * rejected before game code ever sees it.
 *
 * Phase 0 had one message and hand-written checks. Phase 2 has ten, so a
 * schema library saves a lot of repetitive code (and repetitive code is where
 * validation bugs hide).
 */

const colorSchema = z.enum(PLAYER_COLORS);
const nameSchema = z
  .string()
  .max(256)
  .transform((raw, ctx) => {
    const clean = sanitizeName(raw);
    if (clean === null) {
      ctx.addIssue({
        code: 'custom',
        message: 'Please use a name with at least one normal letter or digit.',
      });
      return z.NEVER;
    }
    return clean;
  });

/**
 * Phase 7: a character. Styles must be on the shared lists; colors come from a
 * free color picker, so they must match "#rrggbb" exactly. Every field is
 * required and a bad one refuses the whole message. z.object() drops unknown
 * keys, so nobody can smuggle extra data to the other players this way.
 */
const hexColorSchema = z.string().max(7).regex(HEX_COLOR, 'Colors must look like #4dabff.');
export const appearanceSchema = z.object({
  body: z.enum(BODY_TYPES),
  height: z.number().min(HEIGHT_MIN).max(HEIGHT_MAX),
  skin: z.enum(SKIN_TONES),
  hair: z.enum(HAIR_STYLES),
  hairColor: hexColorSchema,
  eyes: z.enum(EYE_STYLES),
  mouth: z.enum(MOUTH_STYLES),
  shirt: z.enum(SHIRT_STYLES),
  shirtColor: hexColorSchema,
  pants: z.enum(PANTS_STYLES),
  pantsColor: hexColorSchema,
  shoes: z.enum(SHOE_STYLES),
  shoesColor: hexColorSchema,
  hat: z.enum(HAT_STYLES),
  hatColor: hexColorSchema,
  eyewear: z.enum(EYEWEAR_STYLES),
  neck: z.enum(NECK_STYLES),
  bag: z.enum(BAG_STYLES),
  extraColor: hexColorSchema,
});

export const helloSchema = z.object({
  protocolVersion: z.number().int(),
  name: nameSchema,
  color: colorSchema.optional(),
  appearance: appearanceSchema.optional(),
  bot: z.boolean().optional(),
});

export const profileSchema = z.object({ name: nameSchema, color: colorSchema });

export const settingsSchema = z.object({
  seed: z
    .string()
    .max(MALL_SEED_MAX_LENGTH)
    .refine(isValidSeed, 'Seed: 1-32 letters, digits, - or _'),
  matchMinutes: z.union(MATCH_MINUTES_OPTIONS.map((m) => z.literal(m))),
  difficulty: z.enum(DIFFICULTIES),
});

/**
 * One input step. z.number() in zod 4 already rejects NaN and Infinity.
 * Ranges are strict: a hacked client sending moveX: 50 to run 50x faster is
 * simply refused.
 */
const inputCommandSchema = z.object({
  seq: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  moveX: z.number().min(-1).max(1),
  moveZ: z.number().min(-1).max(1),
  yaw: z.number().min(-1e6).max(1e6),
  pitch: z.number().min(-Math.PI).max(Math.PI),
  buttons: z.number().int().min(0).max(255),
});

export const inputSchema = z.object({
  inputs: z.array(inputCommandSchema).min(1).max(MAX_INPUTS_PER_MESSAGE),
});

export const chatSchema = z.object({
  text: z
    .string()
    .max(2000)
    .transform((raw, ctx) => {
      const clean = sanitizeChat(raw);
      if (clean === null) {
        ctx.addIssue({ code: 'custom', message: 'empty' });
        return z.NEVER;
      }
      return clean;
    }),
});

/** Item ids look like "i1a" and the server makes them; anything else can't be ours. */
const itemUidSchema = z.string().regex(/^i[0-9a-z]{1,10}$/);

export const pickupSchema = z.object({
  worldId: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
});

/** Drop count: a whole number, at least 1. "Drop -5 GPUs" is refused here already. */
export const dropSchema = z.object({
  uid: itemUidSchema,
  count: z.number().int().min(1).max(99),
});

export const useItemSchema = z.object({ uid: itemUidSchema });

export const adminSchema = z.discriminatedUnion('command', [
  z.object({ command: z.literal('endMatch') }),
  z.object({ command: z.literal('kick'), targetId: z.string().max(16) }),
  z.object({
    command: z.literal('give'),
    defId: z.string().regex(/^[a-z0-9_]{1,40}$/),
    tier: z.number().int().min(1).max(5).optional(),
    count: z.number().int().min(1).max(20).optional(),
  }),
  z.object({ command: z.literal('hurt'), amount: z.number().min(1).max(1000) }),
  z.object({
    command: z.literal('tp'),
    x: z.number().min(-500).max(500),
    y: z.number().min(-5).max(50),
    z: z.number().min(-500).max(500),
  }),
  z.object({ command: z.literal('luck') }),
  z.object({ command: z.literal('spawnRobot'), kind: z.enum(ROBOT_KINDS) }),
  z.object({ command: z.literal('robots'), mode: z.enum(['on', 'off', 'clear']) }),
  z.object({ command: z.literal('time'), seconds: z.number().min(5).max(3600) }),
]);

/** Phase 4. Bench ids are small numbers; the Game checks they exist and are close. */
const benchIdSchema = z.number().int().min(0).max(255);

/** Up to 6 uids here so a 1-part or 5-part request gets a friendly message from the Game. */
export const fuseSchema = z.object({
  benchId: benchIdSchema,
  uids: z.array(itemUidSchema).min(1).max(6),
});

export const disassembleSchema = z.object({ benchId: benchIdSchema, uid: itemUidSchema });

export const rerollSchema = z.object({
  benchId: benchIdSchema,
  uid: itemUidSchema,
  partUid: itemUidSchema,
});

/** Phase 5: slots are a fixed list; "weapon3" or "__proto__" is refused here. */
const equipSlotSchema = z.enum(EQUIP_SLOTS);

export const equipSchema = z.object({ uid: itemUidSchema, slot: equipSlotSchema });
export const unequipSchema = z.object({ slot: equipSlotSchema });
/** Phase 8: which box (or the one secret door) you're holding E on. */
export const interactSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('box'), id: z.number().int().min(0).max(999) }),
  z.object({ kind: z.literal('door'), id: z.literal(0) }),
]);

/** Phase 9: what a ping points at. The Game checks that you could really see it. */
const coordinate = z.number().min(-500).max(500);
export const markSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('item'), id: z.number().int().positive().max(1e9) }),
  z.object({ kind: z.literal('robot'), id: z.number().int().positive().max(1e9) }),
  z.object({ kind: z.literal('player'), id: z.string().max(16) }),
  z.object({ kind: z.literal('spot'), x: coordinate, y: coordinate, z: coordinate }),
]);

export const slotSchema = z.object({ slot: z.union([z.literal(0), z.literal(1)]) });

export const readySchema = z.boolean();

export type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string };

function parseWith<T>(schema: z.ZodType<T>, raw: unknown): ParseResult<T> {
  const result = schema.safeParse(raw);
  if (result.success) return { ok: true, value: result.data };
  return { ok: false, error: result.error.issues[0]?.message ?? 'Invalid message.' };
}

export function parseHello(raw: unknown): ParseResult<HelloPayload> {
  const result = parseWith(helloSchema, raw);
  if (!result.ok) return result;
  if (result.value.protocolVersion !== PROTOCOL_VERSION) {
    return {
      ok: false,
      error:
        `Version mismatch (server ${PROTOCOL_VERSION}, your page ${result.value.protocolVersion}). ` +
        'Refresh the page with Ctrl+F5.',
    };
  }
  return result;
}

export const parseProfile = (raw: unknown): ParseResult<ProfilePayload> =>
  parseWith(profileSchema, raw);
export const parseAppearance = (raw: unknown): ParseResult<Appearance> =>
  parseWith(appearanceSchema, raw);
export const parseInteract = (raw: unknown): ParseResult<InteractPayload> =>
  parseWith(interactSchema, raw);
export const parseMark = (raw: unknown): ParseResult<MarkTarget> => parseWith(markSchema, raw);
export const parseSettings = (raw: unknown): ParseResult<MatchSettings> =>
  parseWith(settingsSchema, raw);
export const parseInput = (raw: unknown): ParseResult<InputPayload> => parseWith(inputSchema, raw);
export const parseChat = (raw: unknown): ParseResult<ChatPayload> => parseWith(chatSchema, raw);
export const parseAdmin = (raw: unknown): ParseResult<AdminCommand> => parseWith(adminSchema, raw);
export const parseReady = (raw: unknown): ParseResult<boolean> => parseWith(readySchema, raw);
export const parsePickup = (raw: unknown): ParseResult<PickupPayload> =>
  parseWith(pickupSchema, raw);
export const parseDrop = (raw: unknown): ParseResult<DropPayload> => parseWith(dropSchema, raw);
export const parseUseItem = (raw: unknown): ParseResult<UseItemPayload> =>
  parseWith(useItemSchema, raw);
export const parseFuse = (raw: unknown): ParseResult<FusePayload> => parseWith(fuseSchema, raw);
export const parseDisassemble = (raw: unknown): ParseResult<DisassemblePayload> =>
  parseWith(disassembleSchema, raw);
export const parseReroll = (raw: unknown): ParseResult<RerollPayload> =>
  parseWith(rerollSchema, raw);

export const parseEquip = (raw: unknown): ParseResult<EquipPayload> => parseWith(equipSchema, raw);
export const parseUnequip = (raw: unknown): ParseResult<UnequipPayload> =>
  parseWith(unequipSchema, raw);
export const parseSlot = (raw: unknown): ParseResult<SlotPayload> => parseWith(slotSchema, raw);

/** Parses the PORT environment variable. Falls back to `fallback` if it is missing. */
export function parsePort(raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw.trim() === '') return fallback;
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new RangeError(`PORT must be a whole number from 1 to 65535, got "${raw}".`);
  }
  return port;
}

/** Parses the MALL_SEED environment variable (the default seed shown in the lobby). */
export function parseMallSeed(raw: string | undefined): string {
  if (raw === undefined || raw.trim() === '') return DEFAULT_MALL_SEED;
  const seed = raw.trim();
  if (!isValidSeed(seed)) {
    throw new RangeError(
      `MALL_SEED must be 1-${MALL_SEED_MAX_LENGTH} letters, digits, "-" or "_", got "${raw}".`,
    );
  }
  return seed;
}
