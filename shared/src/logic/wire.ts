import type { OwnSnapshot, PlayerSnapshot, SnapshotPayload } from '../types/messages';

/**
 * Phase 9: snapshots in a smaller suit.
 *
 * The server sends 20 snapshots per second to every player. As plain JSON
 * objects, most of the bytes were field names ("crouching":false) and facts
 * that hadn't changed since the last one. On the wire we therefore send:
 *
 *  - other players as arrays, with all yes/no facts packed into one number,
 *  - your status, weapons and hold only when they changed,
 *  - empty lists not at all.
 *
 * Leaving out what didn't change is only safe because Socket.IO delivers every
 * message, in order. (With UDP a lost packet would leave you with old values.)
 *
 * The rest of the game never sees this: the server packs right before sending,
 * and NetClient unpacks right after receiving.
 */

/** [id, x, y, z, yaw, pitch, speed, hp, maxHp, flags] */
export type PlayerTuple = [
  string,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

/** Bit positions of the yes/no facts. Append only: the order is the format. */
const FLAGS = [
  'crouching',
  'grounded',
  'using',
  'fus',
  'dead',
  'prot',
  'hov',
  'emp',
] as const satisfies readonly (keyof PlayerSnapshot)[];
/** The weapon slot (0 or 1) uses the bit after them. */
const WEAPON_BIT = 1 << FLAGS.length;

export function packPlayer(p: PlayerSnapshot): PlayerTuple {
  let flags = p.w === 1 ? WEAPON_BIT : 0;
  FLAGS.forEach((name, i) => {
    if (p[name]) flags |= 1 << i;
  });
  return [p.id, p.x, p.y, p.z, p.yaw, p.pitch, p.speed, p.hp, p.maxHp, flags];
}

export function unpackPlayer(t: PlayerTuple): PlayerSnapshot {
  const [id, x, y, z, yaw, pitch, speed, hp, maxHp, flags] = t;
  const on = (name: (typeof FLAGS)[number]) => (flags & (1 << FLAGS.indexOf(name))) !== 0;
  return {
    id,
    x,
    y,
    z,
    yaw,
    pitch,
    speed,
    hp,
    maxHp,
    crouching: on('crouching'),
    grounded: on('grounded'),
    using: on('using'),
    fus: on('fus'),
    dead: on('dead'),
    prot: on('prot'),
    hov: on('hov'),
    emp: on('emp'),
    w: flags & WEAPON_BIT ? 1 : 0,
  };
}

/** Lists that are usually empty. */
const LISTS = ['benches', 'projectiles', 'zones', 'deployables', 'robots'] as const;
/** Parts of your own snapshot that rarely change. */
const PARTS = ['status', 'combat', 'hold'] as const;

export interface PackedSnapshot
  extends
    Pick<SnapshotPayload, 't' | 'tickMs'>,
    Partial<Pick<SnapshotPayload, (typeof LISTS)[number]>> {
  you:
    | (Pick<OwnSnapshot, 'ack' | 'state'> & Partial<Pick<OwnSnapshot, (typeof PARTS)[number]>>)
    | null;
  players?: PlayerTuple[];
}

/** Server side: one per player and match, because it remembers what that player already has. */
export class SnapshotPacker {
  private readonly sent = new Map<string, string>();

  pack(s: SnapshotPayload): PackedSnapshot {
    const out: PackedSnapshot = { t: s.t, tickMs: s.tickMs, you: null };
    if (s.you) {
      const you: NonNullable<PackedSnapshot['you']> = { ack: s.you.ack, state: s.you.state };
      for (const part of PARTS) {
        const text = JSON.stringify(s.you[part]);
        if (this.sent.get(part) === text) continue;
        this.sent.set(part, text);
        Object.assign(you, { [part]: s.you[part] });
      }
      out.you = you;
    }
    if (s.players.length > 0) out.players = s.players.map(packPlayer);
    for (const list of LISTS) if (s[list].length > 0) Object.assign(out, { [list]: s[list] });
    return out;
  }
}

/** Client side: puts the full snapshot back together. Start a new one for every match. */
export class SnapshotUnpacker {
  private known: Partial<Pick<OwnSnapshot, (typeof PARTS)[number]>> = {};

  /** Returns null for a snapshot that builds on one we never got (it can't be used). */
  unpack(p: PackedSnapshot): SnapshotPayload | null {
    let you: OwnSnapshot | null = null;
    if (p.you) {
      const { ack, state, ...changed } = p.you;
      this.known = { ...this.known, ...changed };
      const { status, combat, hold } = this.known;
      if (!status || !combat || hold === undefined) return null;
      you = { ack, state, status, combat, hold };
    }
    return {
      t: p.t,
      tickMs: p.tickMs,
      you,
      players: (p.players ?? []).map(unpackPlayer),
      benches: p.benches ?? [],
      projectiles: p.projectiles ?? [],
      zones: p.zones ?? [],
      deployables: p.deployables ?? [],
      robots: p.robots ?? [],
    };
  }
}
