import {
  backBehavior,
  damageReduction,
  describeEffect,
  equipSlotsFor,
  gadgetBehavior,
  isSolarItem,
  LOOT_BAG_ID,
  SLOT_LABELS,
  weaponBehavior,
  getAffix,
  getItemDef,
  itemDisplayName,
  itemWeight,
  powerStars,
  rarityOf,
  STAT_IDS,
  statInfo,
  type FusedDef,
  type ItemInstance,
  type StatId,
} from '@overclock/shared';
import { el } from './dom';
import { keyLabel } from './keyLabels';

/** Gold for legendary jackpots, the same on every screen. */
export const JACKPOT_COLOR = '#ffd700';

const CATEGORY_NAMES: Record<string, string> = {
  ranged: 'Ranged weapon',
  melee: 'Melee weapon',
  armor: 'Armor',
  back: 'Back equipment',
  gadget: 'Gadget',
  maker: 'Food maker',
  junk: 'Junk',
};

/** "★★★☆☆" for a power score 0..1. */
export function starText(power: number): string {
  const stars = powerStars(power);
  return '★'.repeat(stars) + '☆'.repeat(5 - stars);
}

/** "Overclocked GPU" for a part entry of a fused item. */
function partName(defId: string, tier: number): string {
  return itemDisplayName({ defId, tier: tier as ItemInstance['tier'] });
}

/** Color of an item's name: its rarity, or gold for a jackpot. */
export function itemColor(item: ItemInstance): string {
  return item.fused?.jackpot ? JACKPOT_COLOR : rarityOf(item.tier).color;
}

/** Phase 5: one line on how a piece of gear works in a fight. */
export function behaviorText(item: ItemInstance): string {
  const f = item.fused;
  if (!f) return '';
  const weapon = weaponBehavior(item.defId);
  if ((f.category === 'ranged' || f.category === 'melee') && weapon) {
    const mode: Record<string, string> = {
      hitscan: weapon.pierce ? 'Instant beam that goes through everyone in a line' : 'Instant shot',
      pellets: `Shotgun: ${weapon.pellets ?? 6} pellets`,
      projectile: weapon.projectile?.homing
        ? 'Fires a drone that chases the nearest enemy'
        : weapon.projectile?.explode
          ? 'Fires a shell that explodes'
          : weapon.projectile?.gravity
            ? 'Fires arrows that drop with distance'
            : 'Fires a flying disk',
      melee: 'Melee: hits up to 2 enemies in front of you',
      charge: 'Hold to charge, release to fire a piercing shot',
    };
    const extra =
      weapon.onHit?.type === 'slow'
        ? ` · hits slow by ${Math.round(weapon.onHit.amount * 100)}%`
        : weapon.onHit?.type === 'emp'
          ? ' · hits EMP the target (no gadgets)'
          : weapon.onHit?.type === 'burn'
            ? ' · hits set the target on fire'
            : '';
    return `${mode[weapon.mode] ?? weapon.mode}${extra}.`;
  }
  if (f.category === 'armor') {
    const armor = f.stats.armor ?? 0;
    return `Armor alone: ${Math.round(damageReduction(armor) * 100)}% less damage. Armor adds up across Head, Chest and Legs.`;
  }
  if (f.category === 'back') {
    const back = backBehavior(item.defId);
    if (back?.hover) {
      return (f.stats.thrust ?? 0) > 4
        ? 'Hold Space in the air to fly (uses energy).'
        : 'Hold Space in the air to glide.';
    }
    if (back?.autoAttack) return 'Punches the nearest enemy by itself.';
    if (f.stats.carry) return `Your backpack holds ${f.stats.carry} kg more.`;
    if (f.stats.capacity) return `+${f.stats.capacity} max energy.`;
    return 'Worn on your back.';
  }
  if (f.category === 'gadget') {
    const g = gadgetBehavior(item.defId);
    const text: Record<string, string> = {
      throw: 'Thrown grenade',
      scan: 'Marks enemies and rare loot near you through walls',
      decoy: 'Puts a fake you in front of you',
      turret: 'Places a turret that shoots enemies',
      blink: 'Teleports you forward',
      vacuum: 'Releases robot vacuums that chase enemies',
      heal: 'Heals you; also saves you once from a knock-out when charged',
      speed: 'Short speed boost',
      portal: 'Places portals: walk into one, come out of the other',
      lob: 'Throws hot samsa: hurts who it hits and heals you',
      rewind: 'Rewinds your position and HP by 5 seconds, once per life',
    };
    return `${g ? (text[g.action] ?? g.action) : 'Gadget'}. Use with ${keyLabel('gadget1')} or ${keyLabel('gadget2')}.`;
  }
  return '';
}

function fusedTooltip(
  box: HTMLElement,
  item: ItemInstance,
  def: FusedDef,
  equipped?: ItemInstance,
): void {
  const f = item.fused!;
  const rarity = rarityOf(item.tier);
  const slot = f.slot ? ` (${f.slot})` : '';
  const sub = f.jackpot
    ? `JACKPOT · Legendary ${CATEGORY_NAMES[f.category]?.toLowerCase() ?? f.category}`
    : `${rarity.name} · ${CATEGORY_NAMES[f.category] ?? f.category}${slot} · ${f.brand}`;
  box.append(el('div', 'tt-sub', sub));
  if (def.special) box.append(el('div', 'tt-special', def.special));

  const stats = el('ul', 'tt-stats');
  for (const [id, value] of Object.entries(f.stats)) {
    const info = statInfo(id);
    const li = el('li');
    li.append(el('span', '', info.label));
    const base = f.baseStats[id];
    const better =
      base === undefined || value === base
        ? ''
        : value > base === (info.better === 'higher')
          ? 'good'
          : 'bad';
    const sign = id === 'speed' && value > 0 ? '+' : '';
    li.append(el('span', better, `${sign}${value.toFixed(info.decimals)}${info.unit}`));
    // Compare with what you have equipped in that slot (spec 9.1).
    const theirs = equipped?.fused?.stats[id];
    if (equipped && theirs !== undefined && theirs !== value) {
      const up = value > theirs === (info.better === 'higher');
      li.append(
        el(
          'span',
          `tt-compare ${up ? 'good' : 'bad'}`,
          `${up ? '▲' : '▼'} ${theirs.toFixed(info.decimals)}`,
        ),
      );
    }
    stats.append(li);
  }
  if (equipped)
    box.append(el('div', 'tt-sub', `▲▼ compared with your ${itemDisplayName(equipped)}`));
  if (stats.childElementCount > 0) box.append(stats);

  if (f.affixes.length > 0) {
    const list = el('ul', 'tt-affixes');
    for (const id of f.affixes) {
      const affix = getAffix(id);
      if (!affix) continue;
      const li = el('li', `affix-${affix.kind}`);
      li.append(el('b', '', affix.name), el('span', '', ` ${affix.text}`));
      list.append(li);
    }
    box.append(list);
  }
  if (f.produces) {
    const food = getItemDef(f.produces);
    const every = f.stats.produceEvery ?? 60;
    box.append(
      el(
        'div',
        'tt-sub',
        `Makes a ${food?.name ?? f.produces} every ${Math.round(every)} s while you carry it.`,
      ),
    );
  } else if (f.category === 'junk') {
    box.append(el('div', 'tt-sub', 'Fuse it again as a booster part: it adds power.'));
  } else {
    const how = behaviorText(item);
    if (how) box.append(el('div', 'tt-how', how));
    const slots = equipSlotsFor(item);
    if (slots.length > 0) {
      box.append(
        el(
          'div',
          'tt-later',
          `Double-click or drag to ${slots.map((s) => SLOT_LABELS[s]).join(' / ')}.`,
        ),
      );
    }
    if (isSolarItem(item))
      box.append(el('div', 'tt-solar', '☀ Solar: recharges faster in bright light.'));
  }
  box.append(el('div', 'tt-power', `Power ${starText(f.power)}`));
  const madeFrom = f.parts.map((p) => partName(p.defId, p.tier)).join(', ');
  if (madeFrom) box.append(el('div', 'tt-parts', `Made from: ${madeFrom}`));
  box.append(el('div', 'tt-serial', `Serial ${f.serial}`));
}

const STAT_NAMES: Record<StatId, string> = {
  power: 'Power',
  heat: 'Heat',
  efficiency: 'Efficiency',
  capacity: 'Capacity',
  conductivity: 'Conductivity',
};

/**
 * Fills `box` with the full description of an item: name in its rarity
 * color, brand and quality, stats, weight and the flavor text. Built with
 * DOM nodes and textContent only (no innerHTML), like all UI in this game.
 */
export function fillItemTooltip(
  box: HTMLElement,
  item: ItemInstance,
  equipped?: ItemInstance,
): void {
  box.replaceChildren();
  const def = getItemDef(item.defId);
  const rarity = rarityOf(item.tier);
  box.style.setProperty('--rarity', rarity.color);

  const title = el('div', 'tt-title', itemDisplayName(item));
  title.style.color = itemColor(item);
  box.append(title);
  box.style.setProperty('--rarity', itemColor(item));

  if (item.defId === LOOT_BAG_ID) {
    box.append(el('div', 'tt-sub', `${item.count} items someone dropped when knocked out.`));
    return;
  }
  if (!def) return;
  if (def.kind === 'fused') {
    if (item.fused) fusedTooltip(box, item, def, equipped);
    const weight = itemWeight(item);
    box.append(el('div', 'tt-weight', `${weight < 1 ? weight.toFixed(2) : weight.toFixed(1)} kg`));
    box.append(el('div', 'tt-flavor', def.flavor));
    return;
  }
  const sub =
    def.kind === 'part'
      ? `${rarity.name} · ${capitalize(def.category)}${item.brand ? ` · ${item.brand}` : ''}`
      : `${rarity.name} · Food & drink`;
  box.append(el('div', 'tt-sub', sub));

  if (def.kind === 'part') {
    if (item.quality !== undefined) {
      const row = el('div', 'tt-quality');
      row.append(el('span', '', `Quality ${item.quality}`));
      const bar = el('span', 'tt-bar');
      const fill = el('span', 'tt-bar-fill');
      fill.style.width = `${item.quality}%`;
      bar.append(fill);
      row.append(bar);
      box.append(row);
    }
    const stats = el('ul', 'tt-stats');
    for (const id of STAT_IDS) {
      const value = item.stats?.[id];
      if (value === undefined) continue;
      const li = el('li');
      li.append(el('span', '', STAT_NAMES[id]));
      // Negative heat means the part COOLS things down: shown as good (green).
      const good = id === 'heat' ? value <= 0 : value >= 0;
      li.append(el('span', good ? 'good' : 'bad', `${value > 0 ? '+' : ''}${value}`));
      stats.append(li);
    }
    box.append(stats);
    if (def.tags.length > 0) box.append(el('div', 'tt-tags', def.tags.join(' · ')));
  } else {
    const effects = el('ul', 'tt-effects');
    for (const effect of def.effects) effects.append(el('li', '', describeEffect(effect)));
    box.append(effects);
    box.append(
      el(
        'div',
        'tt-sub',
        `Takes ${def.useTime} s${def.useSlow < 1 ? `, you move at ${Math.round(def.useSlow * 100)}% speed` : ''} · stacks to ${def.maxStack}`,
      ),
    );
  }

  const weight = def.weight * item.count;
  box.append(
    el(
      'div',
      'tt-weight',
      `${weight < 1 ? weight.toFixed(2) : weight.toFixed(1)} kg${item.count > 1 ? ` (${item.count} × ${def.weight} kg)` : ''}`,
    ),
  );
  box.append(el('div', 'tt-flavor', def.flavor));
}

/** Short one-line summary for the "[E] Pick up" prompt. */
export function itemSummary(item: ItemInstance): string {
  if (item.defId === LOOT_BAG_ID) return `${item.count} items · grab what fits`;
  const def = getItemDef(item.defId);
  if (!def) return '';
  if (def.kind === 'consumable') {
    return def.effects.map(describeEffect).join(' · ');
  }
  if (def.kind === 'fused') {
    const f = item.fused;
    return [
      f?.jackpot ? 'JACKPOT' : rarityOf(item.tier).name,
      CATEGORY_NAMES[def.category],
      `${itemWeight(item).toFixed(1)} kg`,
    ]
      .filter(Boolean)
      .join(' · ');
  }
  const parts = [item.brand, item.quality !== undefined ? `Quality ${item.quality}` : null];
  parts.push(`${def.weight} kg`);
  return parts.filter(Boolean).join(' · ');
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
