import {
  getItemDef,
  itemDisplayName,
  rarityOf,
  ROBOT_DEFS,
  type ItemInstance,
  type OwnSnapshot,
  type RobotKind,
  type StatusView,
  type WorldItem,
} from '@overclock/shared';
import type { ItemIcons } from '../render/itemIcons';
import { byId, el } from './dom';
import { itemSummary } from './itemTooltip';

/**
 * Health and energy bars, active buffs with timers, the eating progress bar,
 * the "[E] Pick up …" prompt and the rarity-colored pickup feed (Section 13).
 *
 * Timers count down using the synced server clock: the server sends WHEN a
 * buff ends, and we compare that with our estimate of the server's "now".
 */
export class StatusHud {
  private readonly hpFill = byId('hud-hp-fill');
  private readonly hpBonus = byId('hud-hp-bonus');
  private readonly lowHp = byId('hud-lowhp');
  private readonly hpText = byId('hud-hp-text');
  private readonly energyFill = byId('hud-energy-fill');
  private readonly energyText = byId('hud-energy-text');
  private readonly buffs = byId('hud-buffs');
  private readonly use = byId('hud-use');
  private readonly useLabel = byId('hud-use-label');
  private readonly useFill = byId('hud-use-fill');
  private readonly aim = byId('hud-aim');
  private readonly aimName = byId('hud-aim-name');
  private readonly aimInfo = byId('hud-aim-info');
  private readonly feed = byId('hud-pickups');
  private readonly crosshair = byId('crosshair');
  private lastBuffKey = '';
  private aimId: number | null = null;

  constructor(private readonly icons: ItemIcons) {}

  update(status: StatusView, serverNow: number, hold: OwnSnapshot['hold'] = null): void {
    const base = 100;
    const hpFraction = Math.max(0, status.hp) / status.maxHp;
    this.hpFill.style.width = `${hpFraction * 100}%`;
    this.hpFill.classList.toggle('low', status.hp <= 30);
    this.lowHp.classList.toggle('on', status.hp > 0 && status.hp <= 25);
    // A Protein Bar makes the bar longer: show the bonus part in a different shade.
    this.hpBonus.style.width = `${Math.max(0, (status.maxHp - base) / status.maxHp) * 100}%`;
    this.hpText.textContent = `${Math.ceil(status.hp)} / ${status.maxHp}`;
    this.energyFill.style.width = `${(status.energy / status.maxEnergy) * 100}%`;
    this.energyText.textContent = `${Math.floor(status.energy)}`;

    this.updateBuffs(status, serverNow);

    if (status.using) {
      const def = getItemDef(status.using.defId);
      const total = status.using.endsAt - status.using.startedAt;
      const done = Math.min(1, Math.max(0, (serverNow - status.using.startedAt) / total));
      this.use.hidden = false;
      const verb =
        def?.kind === 'consumable' && def.model.shape.match(/carton|bottle|jar|teacup/)
          ? 'Drinking'
          : 'Eating';
      this.useLabel.textContent = `${verb} ${def?.name ?? ''}…`;
      this.useFill.style.width = `${done * 100}%`;
    } else if (hold) {
      // Phase 8: the same bar while you hold E on a box or door.
      const done = (serverNow - hold.startedAt) / (hold.endsAt - hold.startedAt);
      this.use.hidden = false;
      this.useLabel.textContent = hold.kind === 'box' ? 'Ripping it open…' : 'Reading the keycard…';
      this.useFill.style.width = `${Math.min(1, Math.max(0, done)) * 100}%`;
    } else {
      this.use.hidden = true;
    }
  }

  private updateBuffs(status: StatusView, serverNow: number): void {
    // Group lines by the item that caused them: one icon per item.
    const bySource = new Map<string, { labels: string[]; endsAt: number }>();
    for (const effect of status.effects) {
      const entry = bySource.get(effect.source) ?? { labels: [], endsAt: 0 };
      entry.labels.push(effect.label);
      entry.endsAt = Math.max(entry.endsAt, effect.endsAt);
      bySource.set(effect.source, entry);
    }
    if (status.reviveCharges > 0) {
      bySource.set('revive', { labels: ['Self-revive ready'], endsAt: Infinity });
    }
    const key = [...bySource.entries()]
      .map(
        ([source, e]) => `${source}:${Math.ceil((e.endsAt - serverNow) / 1000)}:${e.labels.join()}`,
      )
      .join('|');
    if (key === this.lastBuffKey) return; // nothing visible changed: skip DOM work
    this.lastBuffKey = key;
    const badges: HTMLElement[] = [];
    for (const [source, entry] of bySource) {
      const badge = el('div', 'buff');
      // Phase 6: a robot's taser shows the Taser Whip icon.
      const robot = source.startsWith('robot_')
        ? ROBOT_DEFS[source.slice(6) as RobotKind]
        : undefined;
      const iconId = source === 'revive' ? 'golden_chocolate_milk' : robot ? 'taser_whip' : source;
      const img = el('img', 'buff-icon');
      img.src = this.icons.get(iconId);
      img.alt = '';
      badge.append(img);
      const seconds = Math.max(0, Math.ceil((entry.endsAt - serverNow) / 1000));
      badge.append(el('span', 'buff-time', Number.isFinite(entry.endsAt) ? `${seconds}s` : '★'));
      badge.title = `${robot?.name ?? getItemDef(iconId)?.name ?? source}: ${entry.labels.join(', ')}`;
      badge.append(el('span', 'buff-label', entry.labels.join(' · ')));
      badges.push(badge);
    }
    this.buffs.replaceChildren(...badges);
  }

  /** The item under the crosshair, or null. */
  setAim(target: WorldItem | null): void {
    const id = target?.id ?? null;
    this.crosshair.classList.toggle('target', id !== null);
    if (id === this.aimId) return;
    this.aimId = id;
    if (!target) {
      this.aim.hidden = true;
      return;
    }
    const rarity = rarityOf(target.item.tier);
    this.aimName.textContent =
      itemDisplayName(target.item) + (target.item.count > 1 ? ` ×${target.item.count}` : '');
    this.aimName.style.color = rarity.color;
    this.aimInfo.textContent = itemSummary(target.item);
    this.aim.hidden = false;
  }

  /** "+ Prototype Supercapacitor" in the item's rarity color. */
  pickupNotice(item: ItemInstance, verb = '+'): void {
    const line = el('div', 'pickup');
    line.style.setProperty('--rarity', rarityOf(item.tier).color);
    const img = el('img', 'pickup-icon');
    img.src = this.icons.get(item.defId);
    img.alt = '';
    line.append(img);
    line.append(
      el('span', '', `${verb} ${itemDisplayName(item)}${item.count > 1 ? ` ×${item.count}` : ''}`),
    );
    this.feed.prepend(line);
    while (this.feed.children.length > 6) this.feed.lastElementChild?.remove();
    setTimeout(() => line.classList.add('fade'), 3500);
    setTimeout(() => line.remove(), 4200);
  }
}
