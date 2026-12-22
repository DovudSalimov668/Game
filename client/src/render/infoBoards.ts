import { floorLabel, INFO_BOARD, type InfoBoard, type MallLayout } from '@overclock/shared';
import {
  CanvasTexture,
  DoubleSide,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  SRGBColorSpace,
} from 'three';
import { drawIcon, drawLabel, MapPainter } from '../map/mapPainter';

/** Picture size in pixels: names are readable from two steps away. */
const WIDTH = 896;
const HEIGHT = 512;
const HEAD = 64;

/**
 * Phase 10: the faces of the "you are here" boards. Each one shows the same
 * floor plan as the map on M, painted once when the mall is built. (The
 * Server Room isn't on it: the mall doesn't advertise it.)
 */
export function buildInfoBoards(
  layout: MallLayout,
): { floor: number; mesh: Mesh<PlaneGeometry, MeshBasicMaterial> }[] {
  const painter = new MapPainter(layout);
  return layout.infoBoards.flatMap((board) => {
    const texture = new CanvasTexture(paint(painter, board));
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 4;
    const material = new MeshBasicMaterial({ map: texture, side: DoubleSide, toneMapped: false });
    const { WIDTH: w, DEPTH: d, BOTTOM, TOP } = INFO_BOARD;
    // One face on each side, so the text is never mirrored.
    return [1, -1].map((side) => {
      const mesh = new Mesh(new PlaneGeometry(w - 0.12, TOP - BOTTOM - 0.12), material);
      mesh.position.set(board.x, board.y + (BOTTOM + TOP) / 2, board.z + side * (d / 2 + 0.004));
      if (side < 0) mesh.rotation.y = Math.PI;
      mesh.name = 'info-board';
      return { floor: board.floor, mesh };
    });
  });
}

function paint(painter: MapPainter, board: InfoBoard): HTMLCanvasElement {
  const { layout } = painter;
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0b1020';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.fillStyle = '#4fd1ff';
  ctx.font = '800 34px "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(floorLabel(board.floor).toUpperCase(), 18, HEAD / 2 + 2);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#ff5a6e';
  ctx.font = '700 24px "Segoe UI", system-ui, sans-serif';
  ctx.fillText('● YOU ARE HERE', WIDTH - 18, HEAD / 2 + 2);

  const zoom = Math.min(WIDTH / layout.width, (HEIGHT - HEAD) / layout.depth);
  const w = layout.width * zoom;
  const h = layout.depth * zoom;
  const left = (WIDTH - w) / 2;
  const top = HEAD + (HEIGHT - HEAD - h) / 2;
  const at = (x: number, z: number): [number, number] => [
    left + (x + layout.width / 2) * zoom,
    top + (z + layout.depth / 2) * zoom,
  ];
  ctx.drawImage(painter.picture(board.floor, false), left, top, w, h);
  const map = painter.floor(board.floor);
  for (const p of map.places) {
    if (p.secret) continue;
    const [x, y] = at((p.minX + p.maxX) / 2, (p.minZ + p.maxZ) / 2);
    drawLabel(ctx, p.name, x, y, 15, p.color, (p.maxX - p.minX) * zoom * 0.94);
  }
  for (const icon of map.icons) {
    const [x, y] = at(icon.x, icon.z);
    drawIcon(ctx, icon, x, y, 16);
  }
  const [x, y] = at(board.x, board.z);
  ctx.beginPath();
  ctx.arc(x, y, 9, 0, Math.PI * 2);
  ctx.fillStyle = '#ff5a6e';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
  return canvas;
}
