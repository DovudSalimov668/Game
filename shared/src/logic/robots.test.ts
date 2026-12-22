import { describe, expect, it } from 'vitest';
import {
  inRobotFov,
  inViewCone,
  isBoss,
  ROBOT_DEFS,
  ROBOT_KINDS,
  robotCounts,
  robotHitBox,
  robotMaxHp,
  taserHitChance,
  turnToward,
  validateRobotData,
  yawToward,
} from './robots';

describe('robot data', () => {
  it('robots.json has no mistakes', () => {
    expect(validateRobotData()).toEqual([]);
  });

  it('has the four Phase 6 robots and the Janitor (Phase 8), the bosses the toughest', () => {
    expect(ROBOT_KINDS).toEqual(['vacuum', 'drone', 'mannequin', 'mech', 'janitor']);
    const hp = ROBOT_KINDS.map((k) => ROBOT_DEFS[k].hp);
    expect([...hp].sort((a, b) => a - b)).toEqual(hp);
    expect(ROBOT_KINDS.filter(isBoss)).toEqual(['mech', 'janitor']);
    // More players = a tougher Janitor, but the same Mech.
    expect(robotMaxHp('janitor', 'normal', 4)).toBeGreaterThan(robotMaxHp('janitor', 'normal'));
    expect(robotMaxHp('mech', 'normal', 4)).toBe(robotMaxHp('mech', 'normal'));
  });

  it('never makes fewer than one of each kind', () => {
    for (const d of ['easy', 'normal', 'hard'] as const) {
      const c = robotCounts(1, d);
      expect(Math.min(c.vacuumGroups, c.drones, c.mannequins, c.mechs)).toBeGreaterThanOrEqual(1);
    }
  });
});

describe('looking and facing', () => {
  it('yaw 0 faces -Z (the same as players)', () => {
    expect(yawToward(0, 0, 0, -5)).toBeCloseTo(0);
    expect(inRobotFov(0, 70, 0, 0, 0, -5)).toBe(true);
    expect(inRobotFov(0, 70, 0, 0, 0, 5)).toBe(false);
    expect(inRobotFov(0, 360, 0, 0, 0, 5)).toBe(true);
  });

  it('a player sees what is inside their view cone, not behind them', () => {
    // Eye at 1.6 m looking toward -Z.
    expect(inViewCone(0, 1.6, 0, 0, 0, 0, 1.4, -10, 50, 60)).toBe(true);
    expect(inViewCone(0, 1.6, 0, Math.PI, 0, 0, 1.4, -10, 50, 60)).toBe(false);
    // Out of range.
    expect(inViewCone(0, 1.6, 0, 0, 0, 0, 1.4, -80, 50, 60)).toBe(false);
    // Just past the cone's edge (60° off to the side).
    expect(
      inViewCone(0, 1.6, 0, 0, 0, 10 * Math.sin(1.05), 1.6, -10 * Math.cos(1.05), 50, 60),
    ).toBe(false);
  });

  it('turns the short way round, a limited amount per step', () => {
    expect(turnToward(3, -3, 0.1)).toBeCloseTo(3.1);
    expect(turnToward(0, 0.05, 0.1)).toBeCloseTo(0.05);
  });
});

describe('hit boxes and tasers', () => {
  it('drones are hit around their flying body, others from the feet up', () => {
    const drone = robotHitBox('drone', 0, 3.3, 0);
    expect(drone.minY).toBeLessThan(3.3);
    expect(drone.maxY).toBeGreaterThan(3.3);
    const mech = robotHitBox('mech', 0, 0, 0);
    expect(mech.minY).toBe(0);
    expect(mech.maxY).toBe(ROBOT_DEFS.mech.height);
  });

  it('a taser hits less often from far away and against a moving target', () => {
    const close = taserHitChance(0.8, 2, 15, 0);
    const far = taserHitChance(0.8, 14, 15, 0);
    const moving = taserHitChance(0.8, 2, 15, 7);
    expect(close).toBeGreaterThan(far);
    expect(close).toBeGreaterThan(moving);
    expect(far).toBeGreaterThanOrEqual(0.15);
  });
});
