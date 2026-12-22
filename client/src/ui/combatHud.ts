import {
  FISTS_ID,
  getItemDef,
  itemDisplayName,
  rarityOf,
  weaponBehavior,
  type CombatView,
  type DeathPayload,
  type Equipment,
  type FeedbackPayload,
  type KillfeedPayload,
  type StatusView,
} from '@overclock/shared';
import { Vector3, type PerspectiveCamera } from 'three';
import type { ItemIcons } from '../render/itemIcons';
import { byId, el } from './dom';
import { keyCap } from './keyLabels';
import { itemColor } from './itemTooltip';

interface FloatingNumber {
  node: HTMLElement;
  pos: Vector3;
  age: number;
}

interface HurtArrow {
  node: HTMLElement;
  /** World direction the hit came from (x, z). */
  fromX: number;
  fromZ: number;
  age: number;
}

const NUMBER_LIFE = 0.9;
const ARROW_LIFE = 1.2;
const KILLFEED_LIFE_MS = 6000;

/**
 * Phase 5 HUD (spec 13): weapon and heat, gadget cooldowns, armor, hit
 * markers, damage numbers, the red "you got hurt" flash with an arrow toward
 * the attacker, the killfeed, the death screen, spawn protection, and the EMP
 * and blue-screen effects.
 *
 * Every number shown here came from the server; this class only draws.
 * Text from other players (names in the killfeed) goes in with textContent,
 * never innerHTML.
 */
export class CombatHud {
  private readonly weapons = byId('hud-weapons');
  private readonly gadgets = byId('hud-gadgets');
  private readonly armor = byId('hud-armor');
  private readonly hitmarker = byId('hud-hitmarker');
  private readonly numbers = byId('hud-numbers');
  private readonly hurt = byId('hud-hurt');
  private readonly arrows = byId('hud-arrows');
  private readonly killfeed = byId('hud-killfeed');
  private readonly death = byId('hud-death');
  private readonly deathBy = byId('hud-death-by');
  private readonly deathWeapon = byId('hud-death-weapon');
  private readonly deathTimer = byId('hud-death-timer');
  private readonly deathDropped = byId('hud-death-dropped');
  private readonly protect = byId('hud-protect');
  private readonly emp = byId('hud-emp');
  private readonly bluescreen = byId('hud-bluescreen');
  private readonly charge = byId('hud-charge');
  private readonly chargeFill = byId('hud-charge-fill');
  private readonly scan = byId('hud-scan');
  private readonly boss = byId('hud-boss');
  private readonly bossName = byId('hud-boss-name');
  private readonly bossFill = byId('hud-boss-fill');
  private bossKey = '';
  private readonly floating: FloatingNumber[] = [];
  private readonly hurtArrows: HurtArrow[] = [];
  private hitTimer = 0;
  private hurtLevel = 0;
  private weaponKey = '';
  private gadgetKey = '';
  private readonly projected = new Vector3();

  constructor(private readonly icons: ItemIcons) {}

  /** Phase 6: the boss bar (the Mall Cop Mech), or null to hide it. */
  setBoss(info: { name: string; hp: number; maxHp: number; hunting: boolean } | null): void {
    const key = info ? `${info.name}|${info.hp}|${info.maxHp}|${info.hunting}` : '';
    if (key === this.bossKey) return;
    this.bossKey = key;
    this.boss.hidden = !info;
    if (!info) return;
    this.bossName.textContent = `${info.name} · ${Math.ceil(info.hp)} / ${info.maxHp}`;
    this.bossFill.style.width = `${Math.max(0, Math.min(100, (info.hp / info.maxHp) * 100))}%`;
    this.boss.classList.toggle('hunting', info.hunting);
  }

  /** Your weapons, heat, gadgets and the timers; called every frame with the latest snapshot. */
  update(view: CombatView, status: StatusView, equipment: Equipment, serverNow: number): void {
    this.renderWeapons(view, equipment, serverNow);
    this.renderGadgets(view, equipment, serverNow);
    this.armor.textContent =
      view.armor > 0 ? `🛡 ${view.armor} · −${Math.round(view.reduction * 100)}%` : '';
    this.armor.hidden = view.armor <= 0 && view.solar === 0;
    if (view.solar > 0) {
      this.armor.textContent += `${view.armor > 0 ? '  ' : ''}☀ ${Math.round(view.light * 100)}%`;
    }

    const protectedLeft = view.protectedUntil - serverNow;
    this.protect.hidden = !(protectedLeft > 0) || view.dead !== null;
    if (!this.protect.hidden) {
      this.protect.textContent = `Spawn protection ${Math.ceil(protectedLeft / 1000)} s · attacking ends it`;
    }

    if (view.dead) {
      this.death.hidden = false;
      this.deathBy.textContent = view.dead.killer;
      this.deathWeapon.textContent = view.dead.weapon;
      const left = Math.max(0, Math.ceil((view.dead.until - serverNow) / 1000));
      this.deathTimer.textContent = left > 0 ? `Back in ${left}…` : 'Respawning…';
    } else {
      this.death.hidden = true;
    }

    const effects = new Set(status.effects.map((e) => e.label));
    this.emp.hidden = ![...effects].some((l) => l.startsWith('EMP'));
    this.bluescreen.hidden = !effects.has('Blue screen!');

    if (view.chargeStartedAt !== null) {
      const weapon = view.weapons[view.weapon];
      const seconds = weaponBehavior(weapon.defId)?.chargeSeconds ?? 1;
      const done = Math.min(1, Math.max(0, (serverNow - view.chargeStartedAt) / (seconds * 1000)));
      this.charge.hidden = false;
      this.chargeFill.style.width = `${done * 100}%`;
    } else {
      this.charge.hidden = true;
    }
  }

  private renderWeapons(view: CombatView, equipment: Equipment, serverNow: number): void {
    const items = [equipment.weapon1, equipment.weapon2];
    // The server's rule: an empty selected slot falls back to the other weapon.
    const active = items[view.weapon]
      ? view.weapon
      : items[1 - view.weapon]
        ? 1 - view.weapon
        : view.weapon;
    const key = JSON.stringify([
      view.weapons.map((w) => [
        w.defId,
        Math.round(w.heat),
        w.overheatedUntil > serverNow,
        w.ventingUntil > serverNow,
      ]),
      items.map((i) => i?.uid),
      active,
    ]);
    if (key === this.weaponKey) return;
    this.weaponKey = key;
    const rows: HTMLElement[] = [];
    for (const slot of [0, 1] as const) {
      const item = items[slot];
      const w = view.weapons[slot];
      const row = el('div', `weapon-row${slot === active ? ' active' : ''}`);
      row.append(el('span', 'weapon-slot', slot === 0 ? 'I' : 'II'));
      const img = el('img', 'weapon-icon');
      img.alt = '';
      if (item) img.src = this.icons.get(item.defId);
      row.append(img);
      const info = el('div', 'weapon-info');
      const name = el('div', 'weapon-name', item ? itemDisplayName(item) : 'Fists');
      if (item) name.style.color = itemColor(item);
      info.append(name);
      if (item && w.defId !== FISTS_ID && (item.fused?.stats.heat ?? 0) > 0) {
        const bar = el('div', 'heat-bar');
        const fill = el('div', 'heat-fill');
        fill.style.width = `${Math.min(100, w.heat)}%`;
        const overheated = w.overheatedUntil > serverNow;
        const venting = w.ventingUntil > serverNow;
        bar.classList.toggle('hot', w.heat > 70);
        bar.classList.toggle('locked', overheated);
        bar.append(fill);
        info.append(bar);
        if (overheated) info.append(el('div', 'weapon-state bad', 'OVERHEATED'));
        else if (venting) info.append(el('div', 'weapon-state', 'Venting…'));
      } else if (item && (item.fused?.stats.energy ?? 0) > 0) {
        info.append(el('div', 'weapon-state', `${item.fused?.stats.energy} energy per use`));
      }
      row.append(info);
      rows.push(row);
    }
    this.weapons.replaceChildren(...rows);
  }

  private renderGadgets(view: CombatView, equipment: Equipment, serverNow: number): void {
    const items = [equipment.gadget1, equipment.gadget2];
    const key = JSON.stringify([
      items.map((i) => i?.uid),
      view.gadgets.map((t) => (t > serverNow ? Math.ceil((t - serverNow) / 1000) : t)),
    ]);
    if (key === this.gadgetKey) return;
    this.gadgetKey = key;
    const cells: HTMLElement[] = [];
    for (const slot of [0, 1] as const) {
      const item = items[slot];
      const cell = el('div', 'gadget-slot');
      cell.append(keyCap(slot === 0 ? 'gadget1' : 'gadget2'));
      if (item) {
        const img = el('img', 'slot-icon');
        img.src = this.icons.get(item.defId);
        img.alt = getItemDef(item.defId)?.name ?? '';
        cell.append(img);
        cell.style.setProperty('--rarity', itemColor(item));
        const ready = view.gadgets[slot];
        if (ready === -1) {
          cell.classList.add('cooling');
          cell.append(el('span', 'gadget-cd', 'used'));
        } else if (ready > serverNow) {
          cell.classList.add('cooling');
          cell.append(el('span', 'gadget-cd', `${Math.ceil((ready - serverNow) / 1000)}`));
        }
        cell.title = itemDisplayName(item);
      } else {
        cell.classList.add('empty');
      }
      cells.push(cell);
    }
    this.gadgets.replaceChildren(...cells);
  }

  /** Hits you landed (hit marker + numbers) and damage you took (red flash + arrow). */
  feedback(payload: FeedbackPayload, myX: number, myZ: number): void {
    for (const hit of payload.hits) {
      this.hitTimer = 0.18;
      this.hitmarker.classList.toggle('kill', hit.kill);
      this.hitmarker.hidden = false;
      const node = el(
        'div',
        `dmg-number${hit.kill ? ' kill' : ''}${hit.dmg === 0 ? ' blocked' : ''}`,
      );
      node.textContent = hit.dmg === 0 ? 'blocked' : String(Math.round(hit.dmg));
      this.numbers.append(node);
      this.floating.push({
        node,
        pos: new Vector3(hit.x + (Math.random() - 0.5) * 0.3, hit.y, hit.z),
        age: 0,
      });
    }
    for (const hurt of payload.hurts) {
      this.hurtLevel = Math.min(1, this.hurtLevel + 0.25 + hurt.amount / 60);
      if (hurt.from) {
        const node = el('div', 'hurt-arrow');
        this.arrows.append(node);
        this.hurtArrows.push({
          node,
          fromX: hurt.from[0] - myX,
          fromZ: hurt.from[1] - myZ,
          age: 0,
        });
      }
    }
  }

  /** A line at the top: "Dovud [Overvolted Beam Rifle] Akbar". */
  addKill(entry: KillfeedPayload, myId: string | null): void {
    const line = el('div', 'kill-line');
    if (entry.killerId === myId || entry.victimId === myId) line.classList.add('mine');
    const killer = el('span', 'kill-name', entry.killer);
    killer.style.color = entry.killerColor;
    const weapon = el('span', 'kill-weapon', entry.weapon);
    weapon.style.color = rarityOf(entry.tier).color;
    const victim = el('span', 'kill-name', entry.victim);
    victim.style.color = entry.victimColor;
    line.append(
      killer,
      el('span', 'kill-bracket', ' ['),
      weapon,
      el('span', 'kill-bracket', '] '),
      victim,
    );
    this.killfeed.prepend(line);
    while (this.killfeed.children.length > 5) this.killfeed.lastElementChild?.remove();
    setTimeout(() => line.classList.add('fade'), KILLFEED_LIFE_MS - 600);
    setTimeout(() => line.remove(), KILLFEED_LIFE_MS);
  }

  showDeath(payload: DeathPayload): void {
    this.deathDropped.textContent =
      payload.dropped > 0
        ? `You dropped ${payload.dropped} ${payload.dropped === 1 ? 'part' : 'parts'} in a loot bag. Your gear and food are safe.`
        : 'You had no parts to drop. Your gear and food are safe.';
    this.death.hidden = false;
  }

  /**
   * Per frame: moves floating numbers and arrows, fades the red flash, and
   * draws Wi-Fi Scanner marks over enemies near you (even through walls).
   */
  frame(
    dt: number,
    camera: PerspectiveCamera,
    yaw: number,
    scanTargets: readonly { x: number; y: number; z: number; color?: string }[],
  ): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (this.hitTimer > 0) {
      this.hitTimer -= dt;
      if (this.hitTimer <= 0) this.hitmarker.hidden = true;
    }
    for (let i = this.floating.length - 1; i >= 0; i--) {
      const f = this.floating[i]!;
      f.age += dt;
      if (f.age > NUMBER_LIFE) {
        f.node.remove();
        this.floating.splice(i, 1);
        continue;
      }
      this.projected
        .copy(f.pos)
        .setY(f.pos.y + f.age * 0.8)
        .project(camera);
      const behind = this.projected.z > 1;
      f.node.style.display = behind ? 'none' : '';
      f.node.style.transform = `translate(${((this.projected.x + 1) / 2) * w}px, ${((1 - this.projected.y) / 2) * h}px) translate(-50%, -50%)`;
      f.node.style.opacity = String(1 - f.age / NUMBER_LIFE);
    }
    this.hurtLevel = Math.max(0, this.hurtLevel - dt * 1.2);
    this.hurt.style.opacity = String(this.hurtLevel);
    for (let i = this.hurtArrows.length - 1; i >= 0; i--) {
      const a = this.hurtArrows[i]!;
      a.age += dt;
      if (a.age > ARROW_LIFE) {
        a.node.remove();
        this.hurtArrows.splice(i, 1);
        continue;
      }
      // Angle of the attacker relative to where you look (0 = straight ahead).
      const worldAngle = Math.atan2(-a.fromX, -a.fromZ);
      const relative = worldAngle - yaw;
      a.node.style.transform = `translate(-50%, -50%) rotate(${-relative}rad) translateY(-120px)`;
      a.node.style.opacity = String(1 - a.age / ARROW_LIFE);
    }
    const marks: HTMLElement[] = [];
    for (const t of scanTargets) {
      this.projected.set(t.x, t.y + (t.color ? 0.2 : 1.1), t.z).project(camera);
      if (this.projected.z > 1) continue;
      const mark = el('div', t.color ? 'scan-mark loot' : 'scan-mark');
      if (t.color) mark.style.setProperty('--mark', t.color);
      mark.style.transform = `translate(${((this.projected.x + 1) / 2) * w}px, ${((1 - this.projected.y) / 2) * h}px) translate(-50%, -50%)`;
      marks.push(mark);
    }
    this.scan.replaceChildren(...marks);
  }

  /** Back to the lobby: clear everything. */
  reset(): void {
    this.weaponKey = '';
    this.gadgetKey = '';
    this.death.hidden = true;
    this.protect.hidden = true;
    this.emp.hidden = true;
    this.bluescreen.hidden = true;
    this.charge.hidden = true;
    this.hitmarker.hidden = true;
    this.killfeed.replaceChildren();
    this.numbers.replaceChildren();
    this.arrows.replaceChildren();
    this.scan.replaceChildren();
    this.setBoss(null);
    this.floating.length = 0;
    this.hurtArrows.length = 0;
    this.hurtLevel = 0;
    this.hurt.style.opacity = '0';
  }
}
