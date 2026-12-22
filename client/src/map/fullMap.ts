import { floorLabel, floorOf } from '@overclock/shared';
import { byId, el } from '../ui/dom';
import { drawIcon, drawLabel, drawPlayerArrow, type MapPainter } from './mapPainter';
import { placeOnMap } from './floorMap';
import { ring, type MapView } from './minimap';

/**
 * Phase 9: the full map (M): one floor at a time, with a button per floor.
 * A click puts a marker that only you see; clicking it again removes it.
 */
export class FullMap {
  private readonly root = byId('map');
  private readonly canvas = byId<HTMLCanvasElement>('map-canvas');
  private readonly ctx = this.canvas.getContext('2d')!;
  private readonly tabs = byId('map-floors');
  private readonly title = byId('map-title');
  private readonly hover = byId('map-hover');
  private painter: MapPainter | null = null;
  private view: MapView | null = null;
  private shown = 0;
  onCloseRequest: () => void = () => {};
  onWaypoint: (point: { x: number; y: number; z: number } | null) => void = () => {};

  constructor() {
    byId('map-close').addEventListener('click', () => this.onCloseRequest());
    this.root.addEventListener(
      'wheel',
      (event) => {
        if (event.deltaY !== 0) this.show(this.shown + (event.deltaY < 0 ? 1 : -1));
      },
      { passive: true },
    );
    this.canvas.addEventListener('click', (event) => {
      const point = this.pointAt(event);
      const old = this.view?.waypoint;
      if (!point) return;
      const same = old && old.y === point.y && Math.hypot(old.x - point.x, old.z - point.z) < 3;
      this.onWaypoint(same ? null : point);
    });
    this.canvas.addEventListener('mousemove', (event) => {
      const point = this.pointAt(event);
      const map = this.painter?.floor(this.shown);
      this.hover.textContent =
        (point && map && placeOnMap(map, point.x, point.z, this.view?.secretKnown ?? false)) ?? '';
    });
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  open(painter: MapPainter, y: number): void {
    this.painter = painter;
    this.root.hidden = false;
    this.show(floorOf(painter.layout, y));
  }

  close(): void {
    this.root.hidden = true;
  }

  private show(floor: number): void {
    const { painter } = this;
    if (!painter) return;
    const { minFloor, floors } = painter.layout;
    this.shown = Math.max(minFloor, Math.min(floors - 1, floor));
    this.title.textContent = floorLabel(this.shown);
    const buttons: HTMLElement[] = [];
    for (let f = floors - 1; f >= minFloor; f--) {
      const button = el('button', `map-floor${f === this.shown ? ' selected' : ''}`);
      button.type = 'button';
      button.textContent = f < 0 ? 'B' : f === 0 ? 'G' : String(f);
      button.title = floorLabel(f);
      button.dataset.floor = String(f);
      button.addEventListener('click', () => this.show(f));
      buttons.push(button);
    }
    this.tabs.replaceChildren(...buttons);
  }

  /** Mouse position → metres on the shown floor. */
  private pointAt(event: MouseEvent): { x: number; y: number; z: number } | null {
    if (!this.painter) return null;
    const { width, depth, floorHeight } = this.painter.layout;
    const box = this.canvas.getBoundingClientRect();
    if (box.width === 0) return null;
    return {
      x: ((event.clientX - box.left) / box.width - 0.5) * width,
      y: this.shown * floorHeight,
      z: ((event.clientY - box.top) / box.height - 0.5) * depth,
    };
  }

  draw(view: MapView): void {
    this.view = view;
    const { painter, ctx, canvas } = this;
    if (!painter || !this.isOpen || canvas.clientWidth === 0) return;
    const { layout } = painter;
    const ratio = Math.min(window.devicePixelRatio, 2);
    const width = Math.round(canvas.clientWidth * ratio);
    const height = Math.round((width * layout.depth) / layout.width);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const zoom = width / layout.width;
    const at = (x: number, z: number): [number, number] => [
      (x + layout.width / 2) * zoom,
      (z + layout.depth / 2) * zoom,
    ];
    ctx.drawImage(painter.picture(this.shown, view.secretKnown), 0, 0, width, height);
    const map = painter.floor(this.shown);
    for (const p of map.places) {
      if (p.secret && !view.secretKnown) continue;
      const [x, y] = at((p.minX + p.maxX) / 2, (p.minZ + p.maxZ) / 2);
      const px = Math.max(9, Math.min(13, (width / ratio) * 0.0115)) * ratio;
      drawLabel(ctx, p.name, x, y, px, p.color, (p.maxX - p.minX) * zoom * 0.94);
    }
    for (const icon of map.icons) {
      const [x, y] = at(icon.x, icon.z);
      drawIcon(ctx, icon, x, y, 11 * ratio);
    }
    const here = (y: number) => floorOf(layout, y) === this.shown;
    for (const pulse of view.pulses) {
      if (!here(pulse.y)) continue;
      const [x, y] = at(pulse.x, pulse.z);
      ring(
        ctx,
        x,
        y,
        (5 + pulse.age * 9) * ratio,
        '#ff3ad0',
        Math.max(0, 1 - pulse.age / 3),
        ratio,
      );
    }
    const spot = (p: { x: number; y: number; z: number }, color: string, r = 6) => {
      if (!here(p.y)) return;
      const [x, y] = at(p.x, p.z);
      ctx.beginPath();
      ctx.arc(x, y, r * ratio, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.lineWidth = 2 * ratio;
      ctx.strokeStyle = '#0b1020';
      ctx.stroke();
    };
    for (const beam of view.beams) spot(beam, '#ffd700', 8);
    for (const mark of view.marks) spot(mark, mark.color);
    if (view.waypoint) spot(view.waypoint, '#ffffff');
    if (here(view.y)) {
      const [x, y] = at(view.x, view.z);
      drawPlayerArrow(ctx, x, y, -view.yaw, 10 * ratio, view.color);
    }
    // Dots on the floor buttons: something to see on another floor.
    const busy = new Set(
      [...view.marks, ...view.beams, ...(view.waypoint ? [view.waypoint] : [])].map((m) =>
        String(floorOf(layout, m.y)),
      ),
    );
    const mine = String(floorOf(layout, view.y));
    for (const button of this.tabs.querySelectorAll<HTMLElement>('button')) {
      button.classList.toggle('has-mark', busy.has(button.dataset.floor!));
      button.classList.toggle('mine', button.dataset.floor === mine);
    }
  }
}
