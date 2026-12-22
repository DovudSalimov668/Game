import { allItemDefs } from '@overclock/shared';
import { describe, expect, it } from 'vitest';
import { buildItemGeometry, ITEM_SHAPES } from './itemModels';

describe('item models', () => {
  const defs = [...allItemDefs()];

  it('has a procedural model for every shape used in the JSON data', () => {
    for (const def of defs) expect(ITEM_SHAPES, def.id).toContain(def.model.shape);
  });

  it.each(defs.map((d) => [d.id, d] as const))(
    '%s builds a small model standing on the shelf',
    (_, def) => {
      const geometry = buildItemGeometry(def.model);
      expect(geometry.getAttribute('position').count).toBeGreaterThan(0);
      expect(geometry.getAttribute('color').count).toBe(geometry.getAttribute('position').count);
      geometry.computeBoundingBox();
      const box = geometry.boundingBox!;
      // Stands on y = 0 (a tiny bit of rounding allowed) and fits on a shelf.
      expect(box.min.y).toBeGreaterThan(-0.02);
      expect(box.max.y).toBeLessThan(0.7);
      expect(box.max.x - box.min.x).toBeLessThan(0.8);
      expect(box.max.z - box.min.z).toBeLessThan(0.8);
    },
  );
});
