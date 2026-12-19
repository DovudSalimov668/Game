/**
 * Runtime validation of everything a client sends.
 *
 * TypeScript types disappear at runtime. A player who opens the browser console can send
 * `socket.emit('hello', { protocolVersion: 'lol', deviceLabel: 'x'.repeat(1e6) })`, and
 * TypeScript can't stop that. So every payload goes through a schema before the server
 * touches it. We use zod: it describes the expected shape once and returns either a typed
 * value or a list of what was wrong.
 */
import { z } from 'zod';

/**
 * `strictObject` rejects unknown extra keys too. The raw label may be longer than what we
 * display, because it's sanitized and cut to MAX_DEVICE_LABEL_LENGTH afterwards, but it's
 * capped so nobody makes the server process a huge string.
 */
export const helloSchema = z.strictObject({
  protocolVersion: z.number().int().nonnegative(),
  deviceLabel: z.string().max(200),
});

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * Socket.IO acknowledgement callbacks arrive as the last argument. A hand-crafted packet can
 * omit it or put something else there, so check before calling it.
 */
export function isAckCallback(value: unknown): value is (...args: never[]) => void {
  return typeof value === 'function';
}

/** Reads the PORT environment variable. Throws with a clear message on nonsense values. */
export function parsePort(raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw.trim() === '') return fallback;
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new RangeError(`PORT must be a whole number between 1 and 65535, got "${raw}"`);
  }
  return port;
}
