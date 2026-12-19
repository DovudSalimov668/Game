import { describe, expect, it } from 'vitest';
import { helloSchema, isAckCallback, isFiniteNumber, parsePort } from './validation';

describe('helloSchema', () => {
  it('accepts a well-formed hello', () => {
    const result = helloSchema.safeParse({ protocolVersion: 1, deviceLabel: 'Edge on Windows' });
    expect(result.success).toBe(true);
  });

  it.each([
    ['missing fields', {}],
    ['wrong types', { protocolVersion: '1', deviceLabel: 'x' }],
    ['negative version', { protocolVersion: -1, deviceLabel: 'x' }],
    ['fractional version', { protocolVersion: 1.5, deviceLabel: 'x' }],
    ['huge label', { protocolVersion: 1, deviceLabel: 'x'.repeat(201) }],
    ['extra keys', { protocolVersion: 1, deviceLabel: 'x', isAdmin: true }],
    ['not an object', 'hello'],
    ['null', null],
    ['array', [1, 'x']],
  ])('rejects %s', (_name, payload) => {
    expect(helloSchema.safeParse(payload).success).toBe(false);
  });
});

describe('small validators', () => {
  it('isFiniteNumber', () => {
    expect(isFiniteNumber(3.5)).toBe(true);
    expect(isFiniteNumber(0)).toBe(true);
    expect(isFiniteNumber(Number.NaN)).toBe(false);
    expect(isFiniteNumber(Infinity)).toBe(false);
    expect(isFiniteNumber('3')).toBe(false);
  });

  it('isAckCallback', () => {
    expect(isAckCallback(() => undefined)).toBe(true);
    expect(isAckCallback('() => {}')).toBe(false);
    expect(isAckCallback(undefined)).toBe(false);
  });
});

describe('parsePort', () => {
  it('falls back when PORT is unset or blank', () => {
    expect(parsePort(undefined, 3000)).toBe(3000);
    expect(parsePort('  ', 3000)).toBe(3000);
  });

  it('accepts valid ports', () => {
    expect(parsePort('3001', 3000)).toBe(3001);
    expect(parsePort('65535', 3000)).toBe(65535);
  });

  it.each(['0', '65536', 'abc', '30.5', '-1'])('rejects "%s"', (raw) => {
    expect(() => parsePort(raw, 3000)).toThrow(RangeError);
  });
});
