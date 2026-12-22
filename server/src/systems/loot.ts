import {
  LOOT_BAG_ID,
  LOOT_CONFIG,
  MAX_DROPPED_ITEMS,
  MAX_WORLD_ITEMS,
  respawnSecondsFor,
  rollLoot,
  type ItemInstance,
  type LootSpot,
  type Rng,
  type WorldItem,
  type WorldItemsChangedPayload,
} from '@overclock/shared';

interface Entry {
  readonly world: WorldItem;
  /** Shelf spot it sits on, or undefined for items players dropped. */
  readonly spotId?: number;
  /** Dropped items vanish after a while (server time, ms). */
  readonly expiresAt?: number;
}

/**
 * Every item lying in the mall, and the respawn timers of the loot spots
 * (Section 6.5). The server is the only one that ever creates items.
 *
 * Changes are collected and sent as ONE `worldItemsChanged` message per tick,
 * instead of one message per item, which keeps the network quiet when lots of
 * things happen at once (a match start, someone dropping a full backpack).
 */
export class LootSystem {
  private readonly entries = new Map<number, Entry>();
  /** spotId → server time (ms) when it gets a new item. */
  private readonly respawnAt = new Map<number, number>();
  private readonly spots: readonly LootSpot[];
  private readonly rng: Rng;
  private readonly newUid: () => string;
  /** Phase 8: extra luck for a shelf that restocks (0 = none). */
  private readonly luckAt: (spot: LootSpot) => number;
  private nextId = 1;
  private added: WorldItem[] = [];
  private removed: number[] = [];

  constructor(
    spots: readonly LootSpot[],
    rng: Rng,
    newUid: () => string,
    luckAt: (spot: LootSpot) => number = () => 0,
  ) {
    this.luckAt = luckAt;
    this.spots = spots;
    this.rng = rng;
    this.newUid = newUid;
    // At the start of a match, a share of the spots (fillRatio) gets an item.
    // The others stay empty, so every match has a different mix on the shelves.
    for (const spot of spots) {
      if (rng.chance(LOOT_CONFIG.fillRatio)) this.spawnAt(spot);
    }
    this.added = [];
  }

  get count(): number {
    return this.entries.size;
  }

  all(): WorldItem[] {
    return [...this.entries.values()].map((e) => e.world);
  }

  get(id: number): WorldItem | undefined {
    return this.entries.get(id)?.world;
  }

  /** Removes an item from the world (someone picked it up) and starts its spot's respawn timer. */
  take(id: number, now: number): WorldItem | undefined {
    const entry = this.entries.get(id);
    if (!entry) return undefined;
    this.remove(id);
    if (entry.spotId !== undefined) {
      this.respawnAt.set(entry.spotId, now + respawnSecondsFor(entry.world.item) * 1000);
    }
    return entry.world;
  }

  /** Puts a dropped item into the world. The oldest dropped items disappear past the limit. */
  drop(item: ItemInstance, x: number, y: number, z: number, now: number): WorldItem {
    const dropped = [...this.entries.entries()].filter(([, e]) => e.spotId === undefined);
    for (let i = 0; i <= dropped.length - MAX_DROPPED_ITEMS; i++) this.remove(dropped[i]![0]);
    if (this.entries.size >= MAX_WORLD_ITEMS) {
      const oldest = [...this.entries.keys()][0];
      if (oldest !== undefined) this.remove(oldest);
    }
    const world: WorldItem = { id: this.nextId++, item, x: r3(x), y: r3(y), z: r3(z) };
    this.entries.set(world.id, {
      world,
      expiresAt: now + LOOT_CONFIG.droppedItemLifetimeSeconds * 1000,
    });
    this.added.push(world);
    return world;
  }

  /**
   * Phase 5: a glowing loot bag where someone died. Its `item` is a stand-in
   * (id "loot_bag", tier of the best thing inside) so every client can draw
   * it; the real contents travel in `bag`.
   */
  dropBag(
    items: ItemInstance[],
    x: number,
    y: number,
    z: number,
    now: number,
    lifetimeSeconds: number,
  ): WorldItem {
    const world: WorldItem = {
      id: this.nextId++,
      item: bagStandIn(items, this.newUid()),
      x: r3(x),
      y: r3(y),
      z: r3(z),
      bag: items,
    };
    if (this.entries.size >= MAX_WORLD_ITEMS) {
      const oldest = [...this.entries.keys()][0];
      if (oldest !== undefined) this.remove(oldest);
    }
    this.entries.set(world.id, { world, expiresAt: now + lifetimeSeconds * 1000 });
    this.added.push(world);
    return world;
  }

  /**
   * Someone took part of a bag (their backpack was too full for the rest):
   * the bag is replaced by a new one with what's left, same place, same timer.
   */
  refillBag(id: number, left: ItemInstance[]): void {
    const entry = this.entries.get(id);
    if (!entry?.world.bag) return;
    this.remove(id);
    if (left.length === 0) return;
    const world: WorldItem = {
      ...entry.world,
      id: this.nextId++,
      item: bagStandIn(left, entry.world.item.uid),
      bag: left,
    };
    this.entries.set(world.id, {
      world,
      ...(entry.expiresAt ? { expiresAt: entry.expiresAt } : {}),
    });
    this.added.push(world);
  }

  /** Respawns loot whose timer ran out and removes dropped items that are too old. */
  tick(now: number): void {
    for (const [spotId, at] of this.respawnAt) {
      if (at > now) continue;
      this.respawnAt.delete(spotId);
      const spot = this.spots[spotId];
      if (spot && this.entries.size < MAX_WORLD_ITEMS) this.spawnAt(spot);
    }
    for (const [id, entry] of this.entries) {
      if (entry.expiresAt !== undefined && entry.expiresAt <= now) this.remove(id);
    }
  }

  /** Changes since the last call, or null if nothing changed. */
  flushChanges(): WorldItemsChangedPayload | null {
    if (this.added.length === 0 && this.removed.length === 0) return null;
    const changes = { added: this.added, removed: this.removed };
    this.added = [];
    this.removed = [];
    return changes;
  }

  private spawnAt(spot: LootSpot): void {
    const item = rollLoot(spot.zone, this.rng, this.newUid(), this.luckAt(spot));
    const world: WorldItem = { id: this.nextId++, item, x: spot.x, y: spot.y, z: spot.z };
    this.entries.set(world.id, { world, spotId: spot.id });
    this.added.push(world);
  }

  private remove(id: number): void {
    if (!this.entries.delete(id)) return;
    // If it was added and removed within the same tick, clients never need to hear about it.
    const index = this.added.findIndex((w) => w.id === id);
    if (index >= 0) this.added.splice(index, 1);
    else this.removed.push(id);
  }
}

function bagStandIn(items: readonly ItemInstance[], uid: string): ItemInstance {
  let tier = 1;
  let count = 0;
  for (const item of items) {
    tier = Math.max(tier, item.tier);
    count += item.count;
  }
  return { uid, defId: LOOT_BAG_ID, tier: tier as ItemInstance['tier'], count };
}

function r3(value: number): number {
  return Math.round(value * 1000) / 1000;
}
