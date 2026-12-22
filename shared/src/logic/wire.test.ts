import { describe, expect, it } from 'vitest';
import type { PlayerSnapshot, SnapshotPayload } from '../types/messages';
import { packPlayer, SnapshotPacker, SnapshotUnpacker, unpackPlayer } from './wire';

const player = (over: Partial<PlayerSnapshot> = {}): PlayerSnapshot => ({
  id: 'p2',
  x: -8.123,
  y: 0,
  z: 8.5,
  yaw: 1.235,
  pitch: -0.2,
  crouching: false,
  grounded: true,
  speed: 4.6,
  hp: 87.5,
  maxHp: 100,
  using: false,
  fus: false,
  dead: false,
  prot: false,
  w: 0,
  hov: false,
  emp: false,
  ...over,
});

const snapshot = (over: Partial<SnapshotPayload> = {}): SnapshotPayload => ({
  t: 1000,
  tickMs: 0.3,
  you: {
    ack: 5,
    state: { x: 1, y: 0, z: 2 } as never,
    status: { hp: 100, energy: 50 } as never,
    combat: { weapon: 0, light: 0.5 } as never,
    hold: null,
  },
  players: [player()],
  benches: [],
  projectiles: [],
  zones: [],
  deployables: [],
  robots: [[1, 0, 1, 2, 3, 0, 30, 30, 1, 0]],
  ...over,
});

/** What really happens on the network: JSON text in between. */
const wire = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

describe('packed snapshots (Phase 9)', () => {
  it('every yes/no fact survives on its own', () => {
    const facts = ['crouching', 'grounded', 'using', 'fus', 'dead', 'prot', 'hov', 'emp'] as const;
    for (const fact of facts) {
      for (const value of [true, false]) {
        const p = player({ grounded: false, [fact]: value });
        expect(unpackPlayer(wire(packPlayer(p)))).toEqual(p);
      }
    }
    expect(unpackPlayer(packPlayer(player({ w: 1, emp: true })))).toEqual(
      player({ w: 1, emp: true }),
    );
  });

  it('come out exactly as they went in, also when parts are left out', () => {
    const packer = new SnapshotPacker();
    const unpacker = new SnapshotUnpacker();
    const steps: SnapshotPayload[] = [
      snapshot(),
      snapshot({ t: 1050 }),
      snapshot({ you: { ...snapshot().you!, status: { hp: 60, energy: 50 } as never } }),
      snapshot({ you: { ...snapshot().you!, hold: { kind: 'box', startedAt: 1, endsAt: 2 } } }),
      snapshot({ players: [], robots: [], benches: [3] }),
      snapshot(), // the hold is over: null has to arrive too
      snapshot({ you: null }),
      snapshot(),
    ];
    for (const s of steps) expect(unpacker.unpack(wire(packer.pack(s)))).toEqual(s);
  });

  it('are much smaller once nothing changes', () => {
    const packer = new SnapshotPacker();
    const s = snapshot({ players: Array.from({ length: 7 }, () => player()), robots: [] });
    packer.pack(s);
    const again = JSON.stringify(packer.pack(s)).length;
    expect(again).toBeLessThan(JSON.stringify(s).length * 0.4);
  });

  it('a client that missed the first one says so instead of inventing values', () => {
    const packer = new SnapshotPacker();
    packer.pack(snapshot());
    expect(new SnapshotUnpacker().unpack(wire(packer.pack(snapshot())))).toBeNull();
  });
});
