import { Vector3, type PerspectiveCamera } from 'three';
import { placeOnScreen } from '../map/marks';
import { byId, el } from './dom';

export interface Marker {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly color: string;
  /** "Akbar" or empty for your own private marker. */
  readonly by: string;
  readonly text: string;
}

interface Node {
  readonly root: HTMLElement;
  readonly by: HTMLElement;
  readonly text: HTMLElement;
  readonly distance: HTMLElement;
}

/**
 * Phase 9: pings in the world, drawn as HTML over the 3D picture: a colored
 * pin with who, what and how far. Off screen they stick to the edge.
 */
export class MarkerLayer {
  private readonly root = byId('hud-marks');
  private readonly nodes = new Map<string, Node>();
  private readonly point = new Vector3();

  update(
    markers: readonly Marker[],
    camera: PerspectiveCamera,
    me: { readonly x: number; readonly y: number; readonly z: number },
  ): void {
    const seen = new Set<string>();
    const { innerWidth: w, innerHeight: h } = window;
    for (const m of markers) {
      seen.add(m.id);
      const node = this.nodes.get(m.id) ?? this.create(m);
      this.point.set(m.x, m.y + 0.35, m.z).applyMatrix4(camera.matrixWorldInverse);
      const behind = this.point.z > 0;
      this.point.applyMatrix4(camera.projectionMatrix);
      const at = placeOnScreen(this.point.x, this.point.y, behind, w, h);
      node.root.style.transform = `translate(${at.left.toFixed(1)}px, ${at.top.toFixed(1)}px)`;
      node.root.classList.toggle('edge', at.edge);
      const meters = `${Math.round(Math.hypot(m.x - me.x, m.y - me.y, m.z - me.z))} m`;
      if (node.distance.textContent !== meters) node.distance.textContent = meters;
    }
    for (const [id, node] of this.nodes) {
      if (seen.has(id)) continue;
      node.root.remove();
      this.nodes.delete(id);
    }
  }

  clear(): void {
    this.root.replaceChildren();
    this.nodes.clear();
  }

  private create(m: Marker): Node {
    const root = el('div', 'mark');
    root.style.setProperty('--mark', m.color);
    const label = el('div', 'mark-label');
    const text = el('span', 'mark-text', m.text);
    const by = el('span', 'mark-by', m.by);
    const distance = el('span', 'mark-distance');
    label.append(text, by, distance);
    root.append(el('div', 'mark-pin'), label);
    this.root.append(root);
    const node = { root, by, text, distance };
    this.nodes.set(m.id, node);
    return node;
  }
}
