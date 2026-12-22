import { CapsuleGeometry, CylinderGeometry, SphereGeometry, type BufferGeometry } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Your own hands in first person: a loosely closed fist and a forearm that
 * runs out of the picture. `side` 1 = right hand. The knuckles point to -Z
 * (away from you), the arm comes from +Z.
 */
export function handGeometry(side: 1 | -1): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const palm = new SphereGeometry(0.05, 14, 10);
  palm.scale(0.95, 0.78, 1.05);
  parts.push(palm);
  for (let i = 0; i < 4; i++) {
    // Fingers curl over the front: a short capsule across, one for each finger.
    const x = (i - 1.5) * 0.0225 * side;
    const knuckle = new CapsuleGeometry(0.0125, 0.028, 3, 8).rotateX(0.35);
    knuckle.translate(x, -0.004, -0.05);
    const tip = new CapsuleGeometry(0.0115, 0.022, 3, 8).rotateX(1.35);
    tip.translate(x, -0.03, -0.036);
    parts.push(knuckle, tip);
  }
  // The thumb lies across the side that faces the middle of the screen.
  const thumb = new CapsuleGeometry(0.0145, 0.034, 3, 8).rotateX(1.2).rotateY(0.5 * side);
  thumb.translate(-0.045 * side, 0.004, -0.022);
  parts.push(thumb);
  return merge(parts);
}

/** From the wrist back to the elbow, getting thicker. A sleeve has a cuff, a bare arm doesn't. */
export function armGeometry(cuffed: boolean): BufferGeometry {
  const arm = new CylinderGeometry(0.036, 0.058, 0.44, 16).rotateX(-Math.PI / 2);
  arm.translate(0, -0.004, 0.25);
  if (!cuffed) return arm;
  const cuff = new CylinderGeometry(0.043, 0.045, 0.03, 16).rotateX(-Math.PI / 2);
  cuff.translate(0, -0.004, 0.05);
  return merge([arm, cuff]);
}

function merge(parts: BufferGeometry[]): BufferGeometry {
  const merged = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return merged;
}
