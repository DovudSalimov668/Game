import { describe, expect, it } from 'vitest';
import { RIG } from './characterGeometry';
import { computePose, createPose, type Pose, type PoseInput } from './characterPose';

/** Standing still, doing nothing. Tests change only what they need. */
const REST: PoseInput = {
  time: 0,
  walkPhase: 0,
  moving: 0,
  crouch: 0,
  air: 0,
  eat: 0,
  fuse: 0,
  aim: 0,
  twoHanded: 0,
  attack: 0,
  hit: 0,
  down: 0,
  pitch: 0,
  cheer: 0,
};

const pose = (input: Partial<PoseInput>): Pose => computePose({ ...REST, ...input }, createPose());

/** How far below the hip joint a sole reaches (the same formula as the model). */
const reach = (thigh: number, knee: number) =>
  RIG.THIGH * Math.cos(thigh) + RIG.SHIN * Math.cos(thigh + knee);

/** Every input between "off" and "fully on", in small steps, for the sweeping tests. */
function* sweep(): Generator<PoseInput> {
  const amounts = [0, 0.35, 1];
  for (const moving of [0, 1, 1.6])
    for (const crouch of amounts)
      for (const air of amounts)
        for (const busy of ['none', 'eat', 'fuse', 'aim'] as const)
          for (const down of [0, 1])
            for (let step = 0; step < 8; step++) {
              yield {
                ...REST,
                time: step * 0.37,
                walkPhase: (step / 8) * Math.PI * 2,
                moving,
                crouch,
                air,
                eat: busy === 'eat' ? 1 : 0,
                fuse: busy === 'fuse' ? 1 : 0,
                aim: busy === 'aim' ? 1 : 0,
                twoHanded: busy === 'aim' ? 1 : 0,
                attack: step % 2,
                hit: step === 3 ? 1 : 0,
                down,
                pitch: -0.9 + step * 0.25,
              };
            }
}

describe('computePose', () => {
  it('fills and returns the object it was given (no garbage every frame)', () => {
    const out = createPose();
    expect(computePose(REST, out)).toBe(out);
  });

  it('stands nearly straight at rest, with the feet on the floor', () => {
    const p = pose({});
    expect(p.hipY).toBeGreaterThan(RIG.HIP * 0.97);
    expect(p.hipY).toBeLessThanOrEqual(RIG.HIP);
    expect(Math.abs(p.thighL)).toBeLessThan(0.01);
    expect(Math.abs(p.torsoX)).toBeLessThan(0.05);
  });

  it('always keeps one foot exactly on the floor while not in the air', () => {
    for (const input of sweep()) {
      if (input.air !== 0 || input.down !== 0) continue;
      const p = computePose(input, createPose());
      const lowest = Math.max(reach(p.thighL, p.kneeL), reach(p.thighR, p.kneeR));
      expect(p.hipY).toBeCloseTo(lowest, 6);
    }
  });

  it('swings the legs against each other, and each arm against its own leg', () => {
    const p = pose({ moving: 1, walkPhase: Math.PI / 2 });
    expect(p.thighL).toBeGreaterThan(0.3);
    expect(p.thighR).toBeCloseTo(-p.thighL, 6);
    expect(Math.sign(p.armLX)).toBe(-Math.sign(p.thighL));
    expect(Math.sign(p.armRX)).toBe(-Math.sign(p.thighR));
  });

  it('bobs up and down while walking (the hips are lowest mid-stride)', () => {
    const heights = Array.from(
      { length: 16 },
      (_, i) => pose({ moving: 1, walkPhase: (i / 16) * Math.PI * 2 }).hipY,
    );
    expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(0.02);
  });

  it('running leans forward more than walking, and swings the legs wider', () => {
    const walk = pose({ moving: 1, walkPhase: Math.PI / 2 });
    const run = pose({ moving: 1.6, walkPhase: Math.PI / 2 });
    expect(run.torsoX).toBeLessThan(walk.torsoX);
    expect(run.thighL).toBeGreaterThan(walk.thighL);
  });

  it('crouching lowers the hips a lot and bends the knees', () => {
    const stand = pose({});
    const crouch = pose({ crouch: 1 });
    expect(crouch.hipY).toBeLessThan(stand.hipY - 0.2);
    expect(crouch.kneeL).toBeLessThan(-2);
  });

  it('in the air the hips stay at full height and one knee is tucked', () => {
    const p = pose({ air: 1 });
    expect(p.hipY).toBeCloseTo(RIG.HIP, 6);
    expect(p.kneeL).toBeLessThan(p.kneeR);
  });

  it('aiming points the right arm where you look, whatever the torso does', () => {
    for (const pitch of [-0.6, 0, 0.6]) {
      for (const moving of [0, 1.6]) {
        const p = pose({ aim: 1, pitch, moving });
        // Arm angle + torso lean = horizontal (π/2) + where you look.
        expect(p.armRX + p.torsoX).toBeCloseTo(Math.PI / 2 + pitch, 6);
        expect(p.elbowR).toBeCloseTo(0, 6);
      }
    }
  });

  it('a two-handed weapon brings the left hand forward too; a hammer does not', () => {
    const gun = pose({ aim: 1, twoHanded: 1 });
    const hammer = pose({ aim: 1, twoHanded: 0 });
    expect(gun.armLX).toBeGreaterThan(1);
    expect(Math.abs(hammer.armLX)).toBeLessThan(0.1);
  });

  it('eating lifts the right hand to the mouth and chews', () => {
    const p = pose({ eat: 1, aim: 1 }); // eating wins over the weapon
    expect(p.armRX).toBeGreaterThan(1.1);
    expect(p.elbowR).toBeGreaterThan(1.4);
    const nods = [0, 0.1, 0.2, 0.3].map((time) => pose({ eat: 1, time }).headX);
    expect(Math.max(...nods) - Math.min(...nods)).toBeGreaterThan(0.02);
  });

  it('fusing moves both hands in turns and looks down at the bench', () => {
    const a = pose({ fuse: 1, time: 0.05 });
    const b = pose({ fuse: 1, time: 0.35 });
    expect(a.armLX).toBeGreaterThan(0.4);
    expect(a.armRX).toBeGreaterThan(0.4);
    expect(Math.sign(a.armLX - b.armLX)).toBe(-Math.sign(a.armRX - b.armRX));
    expect(a.headX).toBeLessThan(0);
  });

  it('a hit throws the arms out and the torso back for a moment', () => {
    const calm = pose({});
    const hit = pose({ hit: 1 });
    expect(hit.armLZ).toBeLessThan(calm.armLZ - 0.3);
    expect(hit.armRZ).toBeGreaterThan(calm.armRZ + 0.3);
    expect(hit.torsoX).toBeGreaterThan(calm.torsoX + 0.2);
  });

  it('cheering puts both hands above the head (Phase 8)', () => {
    for (const time of [0, 0.3, 0.6]) {
      const p = pose({ cheer: 1, time });
      expect(p.armLX).toBeGreaterThan(2.4);
      expect(p.armRX).toBeGreaterThan(2.4);
      expect(p.armLZ).toBeLessThan(0); // spread apart, not crossed
      expect(p.armRZ).toBeGreaterThan(0);
    }
  });

  it('knocked out: limp and straight, whatever was going on before', () => {
    const p = pose({ down: 1, moving: 1.6, crouch: 1, aim: 1, fuse: 1 });
    expect(p.hipY).toBeCloseTo(RIG.HIP, 6);
    expect(p.torsoX).toBeCloseTo(0, 6);
    expect(p.armRZ).toBeCloseTo(1.5, 6);
  });

  it('every joint stays a real number, and knees and elbows only bend the natural way', () => {
    for (const input of sweep()) {
      const p = computePose(input, createPose());
      for (const [joint, value] of Object.entries(p)) {
        expect(Number.isFinite(value), joint).toBe(true);
      }
      // Knees bend with negative angles, elbows with positive (see characterPose.ts).
      expect(p.kneeL).toBeLessThanOrEqual(0);
      expect(p.kneeR).toBeLessThanOrEqual(0);
      expect(p.elbowL).toBeGreaterThanOrEqual(0);
      expect(p.elbowR).toBeGreaterThanOrEqual(0);
      expect(p.hipY).toBeGreaterThan(0.2);
      expect(p.hipY).toBeLessThanOrEqual(RIG.HIP + 1e-9);
    }
  });
});
