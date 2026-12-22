import type { Ramp } from '../physics/collisionWorld';
import type { Rect } from '../physics/geometry';
import type { Rng } from '../rng';
import type {
  Area,
  Decor,
  Elevator,
  LootSpot,
  LootZoneId,
  MaterialId,
  SealedBox,
  Sign,
  Solid,
  SolidKind,
  StairLink,
} from './types';

/**
 * Collects the parts of a mall while it's being generated. The generator is
 * split into files (stores and concourse, stairs and escalators, basement,
 * food court); they all add to the same builder.
 */
export class MallBuilder {
  readonly solids: Solid[] = [];
  readonly decor: Decor[] = [];
  readonly ramps: Ramp[] = [];
  readonly signs: Sign[] = [];
  readonly wayfinding: Sign[] = [];
  readonly lootSpots: LootSpot[] = [];
  readonly areas: Area[] = [];
  readonly elevators: Elevator[] = [];
  readonly stairs: StairLink[] = [];
  readonly sealedBoxes: SealedBox[] = [];
  /** Places on a floor's concourse that benches and kiosks must leave free. */
  private readonly clear = new Map<number, Rect[]>();

  constructor(
    /** Loot spots have their own random stream, see generateMall.ts. */
    private readonly lootRng: Rng,
  ) {}

  solid(
    kind: SolidKind,
    material: MaterialId,
    color: string,
    minX: number,
    minY: number,
    minZ: number,
    maxX: number,
    maxY: number,
    maxZ: number,
    hidden = false,
  ): void {
    this.solids.push({
      kind,
      material,
      color,
      minX,
      minY,
      minZ,
      maxX,
      maxY,
      maxZ,
      ...(hidden ? { hidden } : {}),
    });
  }

  deco(
    material: MaterialId,
    color: string,
    minX: number,
    minY: number,
    minZ: number,
    maxX: number,
    maxY: number,
    maxZ: number,
  ): void {
    this.decor.push({ material, color, minX, minY, minZ, maxX, maxY, maxZ });
  }

  /** Keeps a random `keep` of the candidate spots. */
  addLootSpots(candidates: readonly Omit<LootSpot, 'id'>[], keep: number): void {
    for (const spot of shuffled(this.lootRng, candidates).slice(0, keep)) {
      this.lootSpots.push({ ...spot, id: this.lootSpots.length });
    }
  }

  /** A sealed box standing on the floor, centered at (x, z). */
  addSealedBox(floor: number, y0: number, x: number, z: number, zone: LootZoneId): void {
    const { WIDTH: w, DEPTH: d, HEIGHT: h } = SEALED_BOX;
    const box = {
      minX: x - w / 2,
      minY: y0,
      minZ: z - d / 2,
      maxX: x + w / 2,
      maxY: y0 + h,
      maxZ: z + d / 2,
    };
    this.solids.push({ ...box, kind: 'sealedbox', material: 'wood', color: '#b98352' });
    this.sealedBoxes.push({ ...box, id: this.sealedBoxes.length, floor, zone });
  }

  keepClear(floor: number, rect: Rect): void {
    const list = this.clear.get(floor);
    if (list) list.push(rect);
    else this.clear.set(floor, [rect]);
  }

  clearOn(floor: number): readonly Rect[] {
    return this.clear.get(floor) ?? [];
  }
}

export const SEALED_BOX = { WIDTH: 1, DEPTH: 0.8, HEIGHT: 0.75 } as const;

/** Fisher-Yates shuffle into a new array, using our seeded RNG. */
export function shuffled<T>(rng: Rng, items: readonly T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [copy[i], copy[j]] = [copy[j]!, copy[i]!];
  }
  return copy;
}
