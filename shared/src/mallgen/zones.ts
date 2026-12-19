/**
 * Store zones (Section 6.2). Phase 1 has the eight electronics zones; the food court,
 * supermarket, warehouse and server room arrive in Phase 8. Loot tables per zone come in
 * Phase 3.
 *
 * All brand names are invented (no real brands, per the spec).
 */
export type ZoneId =
  'pc' | 'mobile' | 'solar' | 'appliances' | 'repair' | 'arcade' | 'audio' | 'drones';

/** How the store's fixtures look. Each zone gets its own silhouette so stores are easy to tell apart. */
export type FixtureStyle = 'shelf' | 'display' | 'appliance' | 'workbench' | 'cabinet';

export interface ZoneDef {
  id: ZoneId;
  label: string;
  /** Neon sign and accent color. */
  neon: number;
  /** Interior floor color. */
  floor: number;
  /** Fixture (shelf/table) color. */
  fixture: number;
  fixtureStyle: FixtureStyle;
  fixtureHeight: number;
  brands: readonly string[];
  /** Relative chance of a store being this zone. */
  weight: number;
}

export const ZONES: readonly ZoneDef[] = [
  {
    id: 'pc',
    label: 'PC Components',
    neon: 0x3aa0ff,
    floor: 0x1d2b45,
    fixture: 0xdde6f5,
    fixtureStyle: 'shelf',
    fixtureHeight: 2.0,
    brands: ['ByteForge PC', 'Corecraft Components', 'Siliqon Systems'],
    weight: 1.4,
  },
  {
    id: 'mobile',
    label: 'Mobile & Gadgets',
    neon: 0xf2f6ff,
    floor: 0xe9edf3,
    fixture: 0xffffff,
    fixtureStyle: 'display',
    fixtureHeight: 0.9,
    brands: ['Nimbus Mobile', 'Pocketron', 'Signalia'],
    weight: 1.2,
  },
  {
    id: 'solar',
    label: 'Solar & Energy',
    neon: 0xc6ff3a,
    floor: 0x2f3b1f,
    fixture: 0xf3d34a,
    fixtureStyle: 'display',
    fixtureHeight: 1.0,
    brands: ['Heliox Solar Center', 'Sunvolt Energy', 'PhotonPeak Solar'],
    weight: 1,
  },
  {
    id: 'appliances',
    label: 'Home Appliances',
    neon: 0x5ff2e0,
    floor: 0xb9c3c9,
    fixture: 0xf4f6f8,
    fixtureStyle: 'appliance',
    fixtureHeight: 1.9,
    brands: ['Frostbyte Appliances', 'Kelvin & Co. Home', 'MotorMama Appliances'],
    weight: 1,
  },
  {
    id: 'repair',
    label: 'Electronics Repair',
    neon: 0xff9a3a,
    floor: 0x3b2f27,
    fixture: 0x8a6a4a,
    fixtureStyle: 'workbench',
    fixtureHeight: 0.95,
    brands: ['Solder & Sons', 'The Capacitor Clinic', 'Fix-It Lab'],
    weight: 1,
  },
  {
    id: 'arcade',
    label: 'Gaming Arcade',
    neon: 0xff3ad0,
    floor: 0x2a1d48,
    fixture: 0x2a1f4a,
    fixtureStyle: 'cabinet',
    fixtureHeight: 1.85,
    brands: ['Pixel Palace', 'Neon Joystick', 'Insert Coin Arcade'],
    weight: 1,
  },
  {
    id: 'audio',
    label: 'Audio & Hi-Fi',
    neon: 0xa070ff,
    floor: 0x241c33,
    fixture: 0x3a3a44,
    fixtureStyle: 'shelf',
    fixtureHeight: 1.6,
    brands: ['Bassment Audio', 'Decibel Den', 'Voltrix Hi-Fi'],
    weight: 1,
  },
  {
    id: 'drones',
    label: 'Drones & Robotics',
    neon: 0xff4a4a,
    floor: 0x4a5058,
    fixture: 0x6b737c,
    fixtureStyle: 'display',
    fixtureHeight: 1.05,
    brands: ['Rotorworks Robotics', 'Servo Society', 'SkyBuzz Drones'],
    weight: 1,
  },
];

export function getZone(id: ZoneId): ZoneDef {
  const zone = ZONES.find((z) => z.id === id);
  if (!zone) throw new RangeError(`Unknown zone ${id}`);
  return zone;
}

/** Corridor kiosk names (small carts in the walkways). */
export const KIOSK_NAMES: readonly string[] = [
  'Cable Corner',
  'Case Cart',
  'Charger Hut',
  'Screen Fix Express',
  'Sticker Bytes',
  'Battery Bar',
];
