import {
  addMark,
  canShareView,
  type MallLayout,
  type MarkPayload,
  type Workbench,
} from '@overclock/shared';
import type { PerspectiveCamera } from 'three';
import { MarkerLayer, type Marker } from '../ui/markers';
import { FullMap } from './fullMap';
import { markColor, markText } from './marks';
import { MapPainter } from './mapPainter';
import { Minimap, type MapView } from './minimap';

/** You hear (and see on the map) someone fusing within this distance, metres. */
const FUSION_NOISE = 45;
const PULSE_SECONDS = 3;

interface Point {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/**
 * Phase 9: keeps the pings, the private marker and the "someone is fusing"
 * pulses, and feeds them to the minimap, the full map and the world markers.
 */
export class Maps {
  readonly full = new FullMap();
  private readonly minimap = new Minimap();
  private readonly layer = new MarkerLayer();
  private painter: MapPainter | null = null;
  private marks: MarkPayload[] = [];
  private waypoint: Point | null = null;
  private pulses: (Point & { age: number })[] = [];
  private busy = new Set<number>();

  constructor(
    private readonly nameOf: (id: string) => string,
    private readonly colorOf: (id: string) => string,
  ) {
    this.full.onWaypoint = (point) => (this.waypoint = point);
  }

  set rotate(value: boolean) {
    this.minimap.rotate = value;
  }

  /** A new match: a new mall, no marks. */
  enter(layout: MallLayout): void {
    if (this.painter?.layout !== layout) this.painter = new MapPainter(layout);
    this.reset();
  }

  reset(): void {
    this.marks = [];
    this.pulses = [];
    this.busy.clear();
    this.waypoint = null;
    this.layer.clear();
    this.full.close();
  }

  open(y: number): void {
    if (this.painter) this.full.open(this.painter, y);
  }

  addMark(mark: MarkPayload, serverNow: number): void {
    this.marks = addMark(this.marks, mark, serverNow);
  }

  /** Which benches are in use (from the snapshot): a new one near you makes a pulse. */
  setBusyBenches(ids: readonly number[], benches: readonly Workbench[], me: Point): void {
    if (!this.painter) return;
    for (const id of ids) {
      const bench = benches[id];
      if (!bench || this.busy.has(id)) continue;
      const near = Math.hypot(bench.x - me.x, bench.y - me.y, bench.z - me.z) < FUSION_NOISE;
      if (near && canShareView(this.painter.layout, me, { ...bench, y: bench.minY }))
        this.pulses.push({ x: bench.x, y: bench.minY, z: bench.z, age: 0 });
    }
    this.busy = new Set(ids);
  }

  get list(): readonly MarkPayload[] {
    return this.marks;
  }

  update(
    dt: number,
    nowMs: number,
    serverNow: number,
    me: Point & { readonly yaw: number },
    myColor: string,
    beams: MapView['beams'],
    secretKnown: boolean,
    camera: PerspectiveCamera,
  ): void {
    if (!this.painter) return;
    for (const p of this.pulses) p.age += dt;
    this.pulses = this.pulses.filter((p) => p.age < PULSE_SECONDS);
    if (this.marks.some((m) => m.until <= serverNow))
      this.marks = this.marks.filter((m) => m.until > serverNow);

    const colored = this.marks.map((m) => ({ ...m, color: markColor(m, this.colorOf) }));
    const view: MapView = {
      ...me,
      color: myColor,
      secretKnown,
      marks: colored,
      waypoint: this.waypoint,
      pulses: this.pulses,
      beams,
    };
    this.minimap.draw(this.painter, view, nowMs);
    if (this.full.isOpen) this.full.draw(view);

    const markers: Marker[] = colored.map((m) => ({
      id: `m${m.id}`,
      x: m.x,
      y: m.y,
      z: m.z,
      color: m.color,
      by: this.nameOf(m.by),
      text: markText(m, this.nameOf),
    }));
    if (this.waypoint) {
      const w = this.waypoint;
      // Placed on a map, so it stands at chest height above that floor.
      markers.push({
        id: `w${w.x}:${w.y}:${w.z}`,
        ...w,
        y: w.y + 1,
        color: '#ffffff',
        by: '',
        text: 'Your marker',
      });
    }
    this.layer.update(markers, camera, me);
  }
}
