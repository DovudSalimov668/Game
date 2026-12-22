import './style.css';
import {
  buildCollisionWorld,
  DEFAULT_APPEARANCE,
  elevatorState,
  equipSlotsFor,
  eyeHeight,
  FISTS_ID,
  floorLabel,
  floorOf,
  INTERACT,
  nearestInteractable,
  placeAt,
  ROBOT_DEFS,
  rarityOf,
  raycastBoxes,
  robotCenterY,
  ROBOT_KINDS,
  type GearView,
  generateMall,
  INTERPOLATION_DELAY_MS,
  MARK,
  MOVEMENT,
  getItemDef,
  nearestWorkbench,
  WORKBENCH_LEAVE_RANGE,
  distanceToWorkbench,
  type Workbench,
  type EquipSlot,
  type InputCommand,
  type InteractTarget,
  type InventoryPayload,
  type LobbyState,
  type MallLayout,
  type MallWorld,
  type MatchStartPayload,
  type MoveInput,
  type OwnSnapshot,
  type SnapshotPayload,
  type StatusView,
  type CombatView,
  type WorldItem,
} from '@overclock/shared';
import { Vector3 } from 'three';
import { Soundscape } from './audio/soundscape';
import { DebugOverlay } from './debug/overlay';
import { Maps } from './map/maps';
import { pickMarkTarget, type Pingable } from './map/marks';
import { SnapshotBuffer, type RemoteSample } from './net/interpolation';
import { NetClient, type ConnectionStatus } from './net/NetClient';
import { Predictor } from './net/prediction';
import { CameraRig } from './player/cameraRig';
import type { ActionId } from './player/bindings';
import { PlayerInput } from './player/input';
import { loadProfile, saveProfile } from './profile';
import { countTriangles } from './debug/sceneStats';
import { SlowHint } from './debug/slowHint';
import { AmbientFx } from './render/ambientFx';
import { BlobShadows } from './render/blobShadows';
import { CharacterModel } from './render/characterModel';
import { CharacterPreview } from './render/characterPreview';
import { CombatFx } from './render/combatFx';
import { RobotsView } from './render/robots';
import { ViewModel } from './render/viewModel';
import { ItemIcons } from './render/itemIcons';
import { buildMallView, seesStock, type MallView } from './render/mallBuilder';
import { MovingParts } from './render/movingParts';
import { NameTag } from './render/nameTag';
import { Particles } from './render/particles';
import { PodiumView } from './render/podiumView';
import { createSceneSetup } from './render/sceneSetup';
import { WorkbenchFx } from './render/workbenchFx';
import { WorldItemsView } from './render/worldItems';
import { browserStorage, SettingsStore } from './settings';
import { TELEPORT_HELP, teleportTarget } from './teleportTargets';
import { ChatBox } from './ui/chat';
import { CollectionLog } from './ui/collectionLog';
import { CombatHud } from './ui/combatHud';
import { CustomizerScreen } from './ui/customizer';
import { byId, isTyping } from './ui/dom';
import { Hotbar } from './ui/hotbar';
import { createHud } from './ui/hud';
import { FusionPanel } from './ui/fusionPanel';
import { buildControlsList, keyLabel, setKeyLabels } from './ui/keyLabels';
import { InventoryPanel } from './ui/inventory';
import { LobbyScreen } from './ui/lobby';
import { MayhemHud, ResultsScreen } from './ui/mayhem';
import { SettingsScreen } from './ui/settingsScreen';
import { StatusHud } from './ui/statusHud';
import { TipBox, TipGuide } from './ui/tips';

// Entry point. Two modes:
//  - lobby: the lobby panel over a slowly orbiting preview of the chosen mall,
//  - match: you play; your movement is predicted locally and confirmed by the
//    server; other players are interpolated from snapshots. Phase 3 adds items
//    on the shelves, the backpack (Tab), the hotbar (1-5) and food buffs.
//    Phase 4 adds the Fusion Workbenches (F) and the collection log (J).
//    Phase 7 adds your own character, designed in the lobby.
//    Phase 8 adds the full mall (elevators, basement, sealed boxes) and the
//    Mall Mayhem rules: scores, the PA and the results screen.
//    Phase 9 adds settings, sound (Soundscape), maps and pings (Maps) and
//    particles.

const STEP = 1 / MOVEMENT.STEP_HZ;
const STEPS_PER_SEND = 2; // 60 Hz steps, sent in pairs = 30 messages/s (spec 5.2)
const MAX_STEPS_PER_FRAME = 8;
/** Corrections bigger than this are applied instantly instead of smoothed. */
const SNAP_DISTANCE = 2;
/** Remote players not seen in a snapshot for this long are removed (left your area). */
const REMOTE_TIMEOUT_MS = 1500;

const container = document.getElementById('app');
if (!container) throw new Error('#app is missing from index.html');

/** The mall on screen (built in ensureMall). */
let mall: LoadedMall | null = null;
let fps = 60;
/** The running match, or null in the lobby. */
let match: Match | null = null;

const hud = createHud();
const settings = new SettingsStore(browserStorage());
const startQuality = settings.quality;
const view = createSceneSetup(container, startQuality);
const debug = new DebugOverlay(document.body);
const input = new PlayerInput(view.renderer.domElement);
const rig = new CameraRig();
const profile = loadProfile();
const icons = new ItemIcons(view.renderer);
const statusHud = new StatusHud(icons);
const sound = new Soundscape();
const { sfx } = sound;
const benchPrompt = byId('hud-bench');
const combatHud = new CombatHud(icons);
const viewModel = new ViewModel(view.scene, view.camera);
viewModel.setAppearance(profile.appearance);
const blobs = new BlobShadows();
const particles = new Particles();
view.scene.add(blobs.mesh, particles.root);
const maps = new Maps(
  (id) => nameOf(id)?.name ?? 'someone',
  (id) => nameOf(id)?.color ?? '#ffffff',
);
maps.full.onCloseRequest = () => closePanels(true);

// -------------------------------------------------- settings (Phase 9) --

buildControlsList();
settings.watch((s) => {
  const { quality } = settings;
  view.setQuality(quality);
  mall?.view.setQuality(quality);
  blobs.enabled = quality.shadows === 'blob';
  particles.quality = quality.particles;
  maps.rotate = s.rotateMap;
  sound.apply(s);
  viewModel.fov = s.fov;
  input.sensitivity = s.sensitivity;
  input.invertY = s.invertY;
  input.setBindings(s.bindings);
  setKeyLabels(s.bindings);
});
const settingsScreen = new SettingsScreen(
  settings,
  (channel) => {
    if (channel === 'announcer') sound.announcer.say('Attention, shoppers!', false);
    else if (channel !== 'music') sfx.pickup(3);
  },
  startQuality.antialias,
);

/** Settings from the lobby or from the "Click to play" screen. */
function openSettings(): void {
  const playing = match !== null;
  hud.showPlayPrompt(false);
  settingsScreen.open(() => {
    if (playing && match) hud.showPlayPrompt(true);
  });
}
byId('lobby-settings').addEventListener('click', openSettings);
byId('play-settings').addEventListener('click', openSettings);

// ------------------------------------------------------------------ mall --

interface LoadedMall {
  layout: MallLayout;
  world: MallWorld;
  view: MallView;
  /** Phase 8: elevators, doors and box lids. */
  moving: MovingParts;
  /** Sealed boxes that are open right now (from the server). */
  opened: Set<number>;
  /** Phase 9: steam, embers, dust in the moonlight. */
  ambient: AmbientFx;
}

/** Builds (or keeps) the mall for `seed`. Same seed = same mall on every laptop. */
function ensureMall(seed: string): LoadedMall {
  if (mall?.layout.seed === seed) return mall;
  if (mall) {
    view.scene.remove(mall.view.root, mall.moving.root);
    mall.view.dispose();
    mall.moving.dispose();
  }
  const layout = generateMall(seed);
  mall = {
    layout,
    world: buildCollisionWorld(layout),
    view: buildMallView(layout),
    moving: new MovingParts(layout),
    opened: new Set(),
    ambient: new AmbientFx(layout, particles),
  };
  view.scene.add(mall.view.root, mall.moving.root);
  view.placeLights(layout);
  mall.view.setQuality(settings.quality);
  return mall;
}

// --------------------------------------------------------------- players --

interface Remote {
  buffer: SnapshotBuffer;
  model: CharacterModel;
  tag: NameTag;
  lastSeen: number;
  hp: number;
  maxHp: number;
  using: boolean;
  /** Phase 7: at a workbench (shown on the name tag, like eating). */
  fusing: boolean;
  dead: boolean;
  /** Where they were drawn last, for shadows and footsteps. */
  moving: { x: number; y: number; z: number; speed: number; grounded: boolean; crouching: boolean };
}

interface Match {
  endsAt: number;
  predictor: Predictor;
  outgoing: InputCommand[];
  remotes: Map<string, Remote>;
  /** Visual offset left over from server corrections; decays to zero. */
  correction: Vector3;
  lastCorrectionCm: number;
  localModel: CharacterModel;
  eye: number;
  serverTickMs: number;
  items: WorldItemsView;
  /** Your health/energy/buffs from the latest snapshot. */
  status: StatusView | null;
  /** Phase 5: your weapons, heat, gadgets and death state from the latest snapshot. */
  combat: CombatView | null;
  /** The item under the crosshair that E would pick up. */
  aimTarget: WorldItem | null;
  /** Phase 4: sparks over busy workbenches, jackpot beams. */
  fx: WorkbenchFx;
  /** The workbench you're standing at (F opens it), if any. */
  bench: Workbench | null;
  /** The workbench the fusion screen is open for. */
  openBench: Workbench | null;
  busyBenches: number[];
  /** Phase 5: projectiles, puddles, gadgets, tracers and explosions. */
  combatFx: CombatFx;
  /** What every player wears (kept even for players out of view). */
  gear: Map<string, GearView>;
  /** Weapon slot you asked for (the server confirms it in the snapshot). */
  weapon: 0 | 1;
  wasDead: boolean;
  /** Phase 6: the robots near you. */
  robots: RobotsView;
  /** Phase 8: the box or door you're standing at, and what you're opening now. */
  near: InteractTarget | null;
  hold: OwnSnapshot['hold'];
  /** E is down on `near`. */
  holding: boolean;
}
let inventory: InventoryPayload = { items: [], weight: 0, maxWeight: 30, equipment: {} };
let myId: string | null = null;
let lobby: LobbyState | null = null;
let connection: { status: ConnectionStatus; detail: string } = {
  status: 'connecting',
  detail: 'connecting…',
};

const nameOf = (id: string) => lobby?.players.find((p) => p.id === id);

/** Redraws a name tag from the latest facts (the tag itself skips identical redraws). */
function refreshTag(id: string, remote: Remote): void {
  const info = nameOf(id);
  const status = remote.fusing ? 'fusing…' : remote.using ? 'eating…' : '';
  remote.tag.set(info?.name ?? id, info?.color ?? '#ffffff', remote.hp, remote.maxHp, status);
}

// ------------------------------------------------------------------- UI --

const chat = new ChatBox((text) => handleChatInput(text));
chat.setLobbyMode(true);
chat.onClose = () => {
  // Back to the game: re-capture the mouse if we were playing.
  if (match && !input.isLocked) hud.showPlayPrompt(true);
};

const lobbyScreen = new LobbyScreen(profile.name, profile.color, {
  onProfile(name, color) {
    profile.name = name;
    profile.color = color;
    saveProfile(profile);
    preview.setColor(color);
    net.setProfile(name, color);
  },
  onReady: (ready) => net.setReady(ready),
  onSettings: (settings) => net.updateSettings(settings),
  onStart: () => net.startMatch(),
  onJoin: () => net.joinMatch(),
});
lobbyScreen.show(true);

// ------------------------------------------- Mall Mayhem (Phase 8) --

const mayhem = new MayhemHud((id) => nameOf(id));
const podium = new PodiumView(view.renderer);
const results = new ResultsScreen(() => podium.clear());
const holdPrompt = byId('hud-hold');

/** E pressed or released on a sealed box or the secret door. */
function setHolding(holding: boolean): void {
  if (!match || match.holding === holding) return;
  match.holding = holding;
  if (holding && match.near) net.interact(match.near);
  else net.stopInteract();
}

// ------------------------------------------------ tips (Phase 9.1) --

const tipBox = new TipBox();
let tipGuide = new TipGuide();
let fusedThisMatch = 0;

/** One step at a time, until the player has seen them all. */
function updateTips(m: Match, dt: number): void {
  if (!settings.value.tips) {
    tipBox.show(null, 0);
    return;
  }
  const { items } = inventory;
  const tip = tipGuide.update(dt, {
    parts: items.filter((i) => getItemDef(i.defId)?.kind === 'part').length,
    atBench: m.bench !== null,
    fused: fusedThisMatch,
    wearing: Object.keys(inventory.equipment ?? {}).length > 0,
    canWear: items.some((i) => i.fused !== undefined && equipSlotsFor(i).length > 0),
  });
  tipBox.show(tip, tipGuide.position);
  if (!tip) settings.update({ tips: false });
}

const hasKeycard = () => inventory.items.some((i) => i.defId === INTERACT.KEYCARD);

// ----------------------------------------------- character (Phase 7) --

const lobbyCanvas = byId<HTMLCanvasElement>('lobby-preview');
const customizerCanvas = byId<HTMLCanvasElement>('customizer-canvas');
const preview = new CharacterPreview(view.renderer, profile.appearance, profile.color);
preview.enableDrag(lobbyCanvas);
preview.enableDrag(customizerCanvas);
preview.showOn(lobbyCanvas);

const customizer = new CustomizerScreen(profile.appearance, {
  onChange: (appearance) => preview.setAppearance(appearance),
  onCommit(appearance) {
    profile.appearance = appearance;
    saveProfile(profile);
    viewModel.setAppearance(appearance);
    net.customize(appearance);
  },
  onMove: (move) => preview.setMove(move),
  onClose() {
    preview.setMove('stand');
    preview.showOn(lobbyCanvas);
  },
});
byId('lobby-customize').addEventListener('click', () => {
  customizer.open();
  preview.showOn(customizerCanvas, true);
});

const hotbar = new Hotbar(icons, [byId('hud-hotbar'), byId('inv-hotbar')], (slot, uid) => {
  const item = inventory.items.find((i) => i.uid === uid);
  if (item && !hotbar.assign(slot, item.defId)) {
    hud.toast(
      item.fused
        ? `Gear goes in the equipment slots on the left (double-click it). Gadgets are used with ${keyLabel('gadget1')} and ${keyLabel('gadget2')}.`
        : `Only food and drinks go on the hotbar. Parts go into a Fusion Workbench (${keyLabel('fusion')}).`,
    );
  }
});

const collection = new CollectionLog(icons);
collection.onCloseRequest = () => closePanels(true);

const fusionPanel = new FusionPanel(icons, sfx, {
  fuse: (benchId, uids) => net.fuse(benchId, uids),
  cancel: () => net.cancelFusion(),
  disassemble: (benchId, uid) => net.disassemble(benchId, uid),
  reroll: (benchId, uid, partUid) => net.reroll(benchId, uid, partUid),
  serverNow: () => net.clock.serverNow(performance.now()),
  discovered(item) {
    if (collection.record(item)) {
      hud.toast(
        `New in your collection log (${keyLabel('collection')}): ${getItemDef(item.defId)?.name ?? item.defId}!`,
      );
    }
  },
});
fusionPanel.onCloseRequest = () => closePanels(true);

/** Any screen that frees the mouse: backpack, fusion screen, collection log. */
function anyPanelOpen(): boolean {
  return inventoryPanel.isOpen || fusionPanel.isOpen || collection.isOpen || maps.full.isOpen;
}

function freeMouse(): void {
  input.releaseKeys();
  hud.showPlayPrompt(false);
  if (document.pointerLockElement) document.exitPointerLock();
}

function openFusion(bench: Workbench): void {
  if (!match) return;
  if (match.busyBenches.includes(bench.id) && !fusionPanel.isSpinning) {
    hud.toast('Someone else is using this workbench.');
    return;
  }
  closePanels(false);
  match.openBench = bench;
  fusionPanel.setInventory(inventory.items);
  fusionPanel.open(bench.id, bench.place);
  freeMouse();
}

function openCollection(): void {
  closePanels(false);
  collection.open();
  if (match) freeMouse();
}

/** Closes every panel. `relock`: grab the mouse again right away (from a key press). */
function closePanels(relock: boolean): void {
  const wasOpen = anyPanelOpen();
  if (inventoryPanel.isOpen) inventoryPanel.close();
  if (fusionPanel.isOpen) fusionPanel.close();
  if (collection.isOpen) collection.close();
  if (maps.full.isOpen) maps.full.close();
  if (match) match.openBench = null;
  if (!match || !wasOpen) return;
  if (relock) input.requestLock();
  else hud.showPlayPrompt(true);
}

const inventoryPanel = new InventoryPanel(icons, {
  drop: (uid, count) => net.drop(uid, count),
  use: (uid) => net.useItem(uid),
  equip: (uid, slot) => net.equip(uid, slot),
  unequip: (slot) => net.unequip(slot),
});

function openMap(): void {
  if (!match) return;
  closePanels(false);
  maps.open(match.predictor.state.y);
  freeMouse();
}

/** Middle mouse: point at something for everyone. The server checks it and tells the others. */
function pingLookedAt(): void {
  if (!match || !mall) return;
  const eye = view.camera.position;
  view.camera.getWorldDirection(lookDir);
  const reach = MARK.RANGE;
  const wall = raycastBoxes(
    mall.world,
    eye.x,
    eye.y,
    eye.z,
    lookDir.x,
    lookDir.y,
    lookDir.z,
    reach,
    (box) => (box as { material?: string }).material === 'glass',
  );
  const things: Pingable[] = match.items.all().map((w) => ({
    x: w.x,
    y: w.y + 0.15,
    z: w.z,
    radius: 0.22,
    target: { kind: 'item', id: w.id },
  }));
  for (const r of match.robots.list()) {
    const { radius } = ROBOT_DEFS[r.kind];
    things.push({
      x: r.x,
      y: robotCenterY(r.kind, r.y),
      z: r.z,
      radius: Math.max(0.35, radius),
      target: { kind: 'robot', id: r.id },
    });
  }
  for (const [id, remote] of match.remotes) {
    if (remote.dead) continue;
    const { x, y, z } = remote.model.root.position;
    things.push({ x, y: y + 1, z, radius: 0.55, target: { kind: 'player', id } });
  }
  const target = pickMarkTarget(eye, lookDir, wall, things);
  if (target) net.mark(target);
}

/** Mouse wheel or X: the other weapon slot. */
function switchWeapon(): void {
  if (!match) return;
  match.weapon = match.weapon === 0 ? 1 : 0;
  net.selectWeapon(match.weapon);
}

function openInventory(): void {
  if (!match) return;
  closePanels(false);
  inventoryPanel.open();
  freeMouse();
}

/** Hotbar key 1-5: eat/drink that slot's food, or stop if you're already eating it. */
function useHotbarSlot(slot: number): void {
  hotbar.select(slot);
  const defId = hotbar.slots[slot];
  if (!defId) return;
  if (match?.status?.using?.defId === defId) {
    net.cancelUse();
    return;
  }
  const stack = hotbar.stackFor(slot);
  if (stack) net.useItem(stack.uid);
  else hud.toast(`You have no ${getItemDef(defId)?.name ?? defId} left.`);
}

/** Q: drop one of the item under the mouse (backpack open) or of the selected hotbar slot. */
function dropOne(): void {
  const uid = inventoryPanel.hoveredUid ?? hotbar.stackFor(hotbar.selected)?.uid;
  if (uid) net.drop(uid, 1);
  else if (!inventoryPanel.isOpen)
    hud.toast('Nothing to drop: select a hotbar slot with 1-5 first.');
}

/** Slash commands for the host (spec 5.5: admin commands only work for the host). */
function handleChatInput(text: string): void {
  if (!text.startsWith('/')) {
    net.chat(text);
    return;
  }
  const [command, ...rest] = text.slice(1).split(' ');
  const argument = rest.join(' ').trim().toLowerCase();
  const numbers = rest.slice(1).map(Number);
  switch (command?.toLowerCase()) {
    case 'give': {
      // /give samsa 3   or   /give gpu 5 1   (item, tier for parts, count)
      const defId = rest[0]?.toLowerCase() ?? '';
      const def = getItemDef(defId);
      if (!def) {
        chat.info(`Unknown item "${defId}". Try: /give chocolate_milk, /give gpu 5`);
        break;
      }
      // Parts and fused gear take a tier: /give gpu 5, /give beam_rifle 4 (test cheat).
      const tiered = def.kind === 'part' || def.kind === 'fused';
      const tier = tiered && Number.isInteger(numbers[0]) ? numbers[0] : undefined;
      const countArg = tiered ? numbers[1] : numbers[0];
      const count = Number.isInteger(countArg) ? Math.min(20, Math.max(1, countArg!)) : 1;
      net.admin({ command: 'give', defId, ...(tier ? { tier } : {}), count });
      break;
    }
    case 'tp': {
      // /tp solar  -> jump into the nearest store whose name or type matches.
      // /tp 10 0 20 -> jump to exact coordinates (x y z, as shown in F3).
      const coords = rest.map(Number);
      if (coords.length === 3 && coords.every(Number.isFinite)) {
        net.admin({ command: 'tp', x: coords[0]!, y: coords[1]!, z: coords[2]! });
        break;
      }
      const from = match?.predictor.state;
      const target = mall && from ? teleportTarget(mall.layout, argument, from) : null;
      if (!target) {
        chat.info(`Usage: /tp ${TELEPORT_HELP}.`);
        break;
      }
      net.admin({ command: 'tp', x: target.x, y: target.y, z: target.z });
      input.setLook(target.yaw, target.pitch);
      chat.info(`Teleporting to ${target.label}…`);
      break;
    }
    case 'time': {
      // /time 65 -> the mall closes in 65 seconds (test cheat).
      const seconds = Number(rest[0]);
      if (seconds >= 5) net.admin({ command: 'time', seconds: Math.min(3600, seconds) });
      else chat.info('Usage: /time 65 (seconds until the mall closes)');
      break;
    }
    case 'hurt': {
      const amount = Number(rest[0] ?? 30);
      net.admin({ command: 'hurt', amount: Number.isFinite(amount) && amount > 0 ? amount : 30 });
      break;
    }
    case 'luck':
      net.admin({ command: 'luck' });
      break;
    case 'spawn':
    case 'robot': {
      // /spawn mech  -> a Mall Cop Mech 4 m in front of you (test cheat).
      const kind = ROBOT_KINDS.find((k) => k === argument);
      if (kind) net.admin({ command: 'spawnRobot', kind });
      else chat.info(`Usage: /spawn ${ROBOT_KINDS.join(' | ')}`);
      break;
    }
    case 'robots': {
      if (argument === 'on' || argument === 'off' || argument === 'clear') {
        net.admin({ command: 'robots', mode: argument });
      } else chat.info('Usage: /robots off | on | clear');
      break;
    }
    case 'end':
      net.admin({ command: 'endMatch' });
      break;
    case 'kick': {
      const target = lobby?.players.find((p) => p.name.toLowerCase() === argument);
      if (target) net.admin({ command: 'kick', targetId: target.id });
      else chat.info(`No player called "${argument}".`);
      break;
    }
    default:
      chat.info(
        'Host commands: /end = end the match, /kick Name = remove a player. ' +
          'Test cheats (dev mode only): /give item [tier] [count] (also fused gear: /give beam_rifle 4), /hurt 30, /tp storeType | foodcourt | warehouse | janitor | server | box | elevator | workbench | x y z, /luck = next fusion is a jackpot, /spawn vacuum|drone|mannequin|mech|janitor, /robots off|on|clear, /time 65.',
      );
  }
}

// ------------------------------------------------------------------ net --

const net = new NetClient(profile, {
  onStatus(status, detail) {
    connection = { status, detail };
    refreshPill();
    if (status !== 'online') lobbyScreen.setStatus(detail);
  },
  onWelcome(welcome) {
    myId = welcome.yourId;
    applyLobby(welcome.lobby);
  },
  onLobby: (state) => applyLobby(state),
  onMatchStart: (start) => enterMatch(start),
  onSnapshot: (snapshot) => applySnapshot(snapshot),
  onMatchEnd(end) {
    const played = match !== null;
    leaveMatch();
    // Only for people who played, and not for an empty match.
    if (!played || end.results.length === 0) return;
    results.show(end.results, myId);
    podium.show(end.results);
    sfx.fanfare();
  },
  onChat: (message) => chat.add(message),
  onNotice: (notice) => hud.toast(notice.message),
  onWorldItems(payload) {
    match?.items.setAll(payload.items);
  },
  onWorldItemsChanged(payload) {
    if (!match) return;
    match.items.remove(payload.removed);
    match.items.add(payload.added);
  },
  onInventory(payload) {
    inventory = payload;
    inventoryPanel.setInventory(payload);
    fusionPanel.setInventory(payload.items);
    hotbar.setItems(payload.items);
  },
  onItemEvent(event) {
    if (event.kind === 'pickup' || event.kind === 'made') {
      statusHud.pickupNotice(event.item);
      sfx.pickup(event.item.tier);
    }
  },
  onFusion(event) {
    fusionPanel.onEvent(event);
    if (event.state === 'done') fusedThisMatch++;
    if (!fusionPanel.isOpen && event.state === 'done') {
      // You closed the screen but the fusion finished anyway.
      hud.toast(`You fused: ${event.item.fused?.name ?? event.item.defId}`);
      if (collection.record(event.item))
        hud.toast(`New in your collection log (${keyLabel('collection')})!`);
    }
    if (!fusionPanel.isOpen && event.state === 'cancelled') hud.toast(event.reason);
  },
  onJackpot(payload) {
    match?.fx.jackpot(payload);
    hud.toast(`JACKPOT! ${payload.playerName} fused ${payload.itemName}!`);
    if (!fusionPanel.isOpen) sfx.jackpot();
  },
  onGear(payload) {
    if (!match) return;
    match.gear.set(payload.id, payload.gear);
    if (payload.id === myId) match.localModel.setGear(payload.gear);
    match.remotes.get(payload.id)?.model.setGear(payload.gear);
  },
  onFx(payload) {
    if (!match) return;
    match.combatFx.play(payload.events);
    for (const e of payload.events) {
      sound.effect(e, myId, (id) => match?.robots.positionOf(id) ?? null);
      if (e.k === 'rhit') match.robots.attack(e.id);
      else if (e.k === 'soap') match.robots.threwSoap(e.id);
      else if (e.k === 'phase') {
        const phase = ROBOT_DEFS.janitor.phases?.[e.n - 1];
        if (match.robots.positionOf(e.id) && phase)
          mayhem.announce({ text: `The Janitor: "${phase.name}!"`, tone: 'danger' });
      } else if (e.k === 'windup') match.robots.windup(e.id);
      else if (e.k === 'rdie') match.robots.destroyedNear(e.p[0], e.p[1], e.p[2]);
      if (e.k === 'shot' || e.k === 'swing') {
        if (e.id === myId) {
          if (e.w !== 'mini_turret') viewModel.kick();
          match.localModel.attack();
        } else {
          match.remotes.get(e.id)?.model.attack();
        }
      }
    }
  },
  onFeedback(payload) {
    if (!match) return;
    const s = match.predictor.state;
    combatHud.feedback(payload, s.x, s.z);
    for (const hit of payload.hits) if (hit.dmg > 0) sfx.hit(hit.kill);
    if (payload.hurts.some((h) => h.amount > 0)) {
      sfx.hurt();
      match.localModel.hit();
    }
  },
  onKillfeed(payload) {
    combatHud.addKill(payload, myId);
  },
  onDeath(payload) {
    combatHud.showDeath(payload);
    sfx.death();
    closePanels(false);
  },
  onMallState(payload) {
    if (!mall) return;
    if (payload.serverRoomOpen && !mall.world.serverRoomOpen && match) sfx.secretDoor();
    mall.world.serverRoomOpen = payload.serverRoomOpen;
    mall.opened = new Set(payload.openedBoxes);
  },
  onScores: (payload) => mayhem.setScores(payload.rows, myId),
  onAnnounce(payload) {
    mayhem.announce(payload);
    sound.announcer.say(payload.text, payload.tone !== 'info');
  },
  onMark(payload) {
    if (!match) return;
    sfx.ping();
    // Someone pointed at you: say so, instead of a marker in front of your nose.
    if (payload.kind === 'player' && payload.what === myId)
      hud.toast(`${nameOf(payload.by)?.name ?? 'Someone'} pinged you!`);
    else maps.addMark(payload, net.clock.serverNow(performance.now()));
  },
});

function refreshPill(): void {
  hud.setConnection(
    connection.status,
    connection.detail,
    lobby?.players.length ?? 0,
    net.stats.pingMs,
    settings.value.showFps ? fps : null,
  );
}
setInterval(refreshPill, 1000);

function applyLobby(state: LobbyState): void {
  lobby = state;
  lobbyScreen.render(state, myId);
  refreshPill();
  // Lobby preview: show the mall the host picked.
  if (!match) ensureMall(state.settings.seed);
  // Names and colors can change in the lobby; keep tags in sync.
  if (match) {
    match.endsAt = state.matchEndsAt ?? match.endsAt; // the /time cheat moves it
    for (const [id, remote] of match.remotes) {
      const info = nameOf(id);
      if (info) {
        remote.model.setAppearance(info.appearance);
        refreshTag(id, remote);
      }
    }
  }
}

function enterMatch(start: MatchStartPayload): void {
  if (match) leaveMatch();
  customizer.close();
  results.hide();
  podium.clear();
  ensureMall(start.seed);
  mall!.opened = new Set();
  mall!.world.serverRoomOpen = false;
  const localModel = new CharacterModel(profile.appearance);
  localModel.root.visible = false;
  view.scene.add(localModel.root);
  const predictor = new Predictor(start.spawn);
  const items = new WorldItemsView();
  view.scene.add(items.root);
  const fx = new WorkbenchFx(mall!.layout.workbenches);
  view.scene.add(fx.root);
  const combatFx = new CombatFx(particles);
  combatFx.colorOf = (id) => nameOf(id)?.color ?? '#ffffff';
  combatFx.appearanceOf = (id) => nameOf(id)?.appearance ?? DEFAULT_APPEARANCE;
  view.scene.add(combatFx.root);
  const robots = new RobotsView();
  view.scene.add(robots.root);
  match = {
    endsAt: start.endsAt,
    predictor,
    outgoing: [],
    remotes: new Map(),
    correction: new Vector3(),
    lastCorrectionCm: 0,
    localModel,
    eye: eyeHeight(predictor.state),
    serverTickMs: 0,
    items,
    status: null,
    combat: null,
    aimTarget: null,
    fx,
    bench: null,
    openBench: null,
    busyBenches: [],
    combatFx,
    gear: new Map(),
    weapon: 0,
    wasDead: false,
    robots,
    near: null,
    hold: null,
    holding: false,
  };
  mayhem.reset();
  tipGuide = new TipGuide();
  fusedThisMatch = 0;
  maps.enter(mall!.layout);
  combatHud.reset();
  input.setLook(start.spawn.yaw, 0);
  lobbyScreen.show(false);
  chat.setLobbyMode(false);
  hud.setInGame(true);
  hud.showPlayPrompt(true);
}

function leaveMatch(): void {
  if (!match) return;
  for (const remote of match.remotes.values()) removeRemote(remote);
  view.scene.remove(match.localModel.root);
  match.localModel.dispose();
  view.scene.remove(match.items.root);
  match.items.dispose();
  view.scene.remove(match.fx.root);
  match.fx.dispose();
  view.scene.remove(match.combatFx.root);
  match.combatFx.dispose();
  view.scene.remove(match.robots.root);
  match.robots.dispose();
  combatHud.reset();
  viewModel.update(0, 0, false, false);
  closePanels(false);
  match = null;
  benchPrompt.hidden = true;
  holdPrompt.hidden = true;
  mayhem.reset();
  maps.reset();
  particles.clear();
  sound.leave();
  if (mall) {
    mall.opened = new Set();
    mall.world.serverRoomOpen = false;
  }
  statusHud.setAim(null);
  if (document.pointerLockElement) document.exitPointerLock();
  hud.showPlayPrompt(false);
  hud.setTimer(null);
  hud.setInGame(false);
  chat.setLobbyMode(true);
  lobbyScreen.show(true);
  if (lobby) ensureMall(lobby.settings.seed);
  // A change made in the last moment before the match started was refused (no
  // changing clothes during a match), so the others still see your old look.
  const known = myId ? nameOf(myId)?.appearance : undefined;
  if (known && JSON.stringify(known) !== JSON.stringify(profile.appearance)) {
    net.customize(profile.appearance);
  }
}

function removeRemote(remote: Remote): void {
  view.scene.remove(remote.model.root, remote.tag.sprite);
  remote.model.dispose();
  remote.tag.dispose();
}

function applySnapshot(snapshot: SnapshotPayload): void {
  if (!match || !mall) return;
  match.serverTickMs = snapshot.tickMs;
  match.busyBenches = snapshot.benches ?? [];
  match.fx.setBusy(match.busyBenches);
  maps.setBusyBenches(match.busyBenches, mall.layout.workbenches, match.predictor.state);
  if (snapshot.you) {
    match.status = snapshot.you.status;
    match.combat = snapshot.you.combat;
    match.hold = snapshot.you.hold;
    hotbar.setUsing(snapshot.you.status.using?.defId ?? null);
    const dead = snapshot.you.combat.dead !== null;
    if (match.wasDead && !dead) {
      sfx.revive();
      hud.toast('You are back! Spawn protection for 3 s.');
    }
    match.wasDead = dead;
    match.localModel.dead = dead;
    match.localModel.held = snapshot.you.combat.weapon;
    match.localModel.using = snapshot.you.status.using !== null;
    match.localModel.fusing = fusionPanel.isSpinning;
    match.localModel.protectedNow = snapshot.you.combat.protectedUntil > snapshot.t;
    match.localModel.hovering = snapshot.you.state.hovering;
  }
  match.combatFx.setEntities(
    snapshot.projectiles ?? [],
    snapshot.zones ?? [],
    snapshot.deployables ?? [],
  );
  match.robots.push(snapshot.t, snapshot.robots ?? []);

  // 1) Reconcile our own predicted state with the server's.
  if (snapshot.you) {
    const delta = match.predictor.reconcile(snapshot.you, mall.world, STEP);
    const size = Math.hypot(delta.dx, delta.dy, delta.dz);
    if (size > 1e-4) match.lastCorrectionCm = size * 100;
    // Small error: hide it by keeping the camera where it was and letting the
    // offset melt away over a few frames. Big error (teleport/respawn): snap.
    match.correction.x -= delta.dx;
    match.correction.y -= delta.dy;
    match.correction.z -= delta.dz;
    if (match.correction.length() > SNAP_DISTANCE) match.correction.set(0, 0, 0);
  }

  // 2) Feed other players' snapshots into their interpolation buffers.
  const now = performance.now();
  for (const p of snapshot.players) {
    let remote = match.remotes.get(p.id);
    if (!remote) {
      const info = nameOf(p.id);
      remote = {
        buffer: new SnapshotBuffer(),
        model: new CharacterModel(info?.appearance ?? DEFAULT_APPEARANCE),
        tag: new NameTag(),
        lastSeen: now,
        hp: p.hp,
        maxHp: p.maxHp,
        using: p.using,
        fusing: p.fus,
        dead: p.dead,
        moving: { x: p.x, y: p.y, z: p.z, speed: 0, grounded: true, crouching: false },
      };
      const gear = match.gear.get(p.id);
      if (gear) remote.model.setGear(gear);
      view.scene.add(remote.model.root, remote.tag.sprite);
      match.remotes.set(p.id, remote);
    }
    // Back from the dead somewhere else: don't glide there across the mall.
    if (remote.dead && !p.dead) remote.buffer.clear();
    remote.dead = p.dead;
    remote.buffer.push(snapshot.t, p);
    remote.lastSeen = now;
    remote.model.using = p.using;
    remote.model.fusing = p.fus;
    remote.model.dead = p.dead;
    remote.model.held = p.w;
    remote.model.protectedNow = p.prot;
    remote.model.hovering = p.hov;
    remote.model.emp = p.emp;
    // Less health than a moment ago = they got hit: flinch. No extra message needed.
    if (p.hp < remote.hp - 0.5 && !p.dead) remote.model.hit();
    remote.hp = p.hp;
    remote.maxHp = p.maxHp;
    remote.using = p.using;
    remote.fusing = p.fus;
    refreshTag(p.id, remote);
  }
}

// A window into the game for automated browser tests and curious players
// (?debug in the URL). It can't do more than the normal keys: the server
// re-checks every action anyway.
if (new URLSearchParams(location.search).has('debug')) {
  Object.assign(window, {
    overclockDebug: {
      player: () => (match ? { ...match.predictor.state } : null),
      items: () => (match ? match.items.all() : []),
      inventory: () => inventory,
      status: () => match?.status ?? null,
      aim: () => match?.aimTarget ?? null,
      look: (yaw: number, pitch: number) => input.setLook(yaw, pitch),
      bench: () => match?.bench ?? null,
      beams: () => match?.fx.beamCount ?? 0,
      combat: () => match?.combat ?? null,
      equipment: () => inventory.equipment,
      fx: () => match?.combatFx.counts ?? null,
      robots: () => match?.robots.list() ?? [],
      hold: () => match?.hold ?? null,
      marks: () => maps.list,
      particles: () => particles.count,
      script: () => scriptMs,
      sound: () => sound.active,
      act: (action: ActionId) => pressAction(action),
      equip: (uid: string, slot: EquipSlot) => net.equip(uid, slot),
      near: () => match?.near ?? null,
      mall: () =>
        mall
          ? {
              opened: [...mall.opened],
              serverRoomOpen: mall.world.serverRoomOpen,
              floors: drawnFloors,
            }
          : null,
      serverNow: () => net.clock.serverNow(performance.now()),
      render: () => ({ ...view.renderer.info.render }),
      scene: () => countTriangles(view.scene),
      remotes: () =>
        match
          ? [...match.remotes.entries()].map(([id, r]) => ({
              id,
              hp: r.hp,
              dead: r.dead,
              x: r.model.root.position.x,
              y: r.model.root.position.y,
              z: r.model.root.position.z,
            }))
          : [],
      panels: () => ({
        inventory: inventoryPanel.isOpen,
        fusion: fusionPanel.isOpen,
        collection: collection.isOpen,
        spinning: fusionPanel.isSpinning,
      }),
    },
  });
}

// ------------------------------------------------------------- controls --

hud.playButton.addEventListener('click', () => input.requestLock());
view.renderer.domElement.addEventListener('click', () => {
  if (match && !input.isLocked) input.requestLock();
});
input.onLockChange = (locked) => {
  if (match)
    hud.showPlayPrompt(!locked && !chat.isOpen && !anyPanelOpen() && !settingsScreen.isOpen);
  if (!locked) {
    setHolding(false);
    mayhem.showBoard(false, myId);
  }
  if (locked) {
    hud.setPromptMessage('');
    // "Click to play" must not keep the focus, or Enter would press it again later.
    (document.activeElement as HTMLElement | null)?.blur();
  }
};
input.onLockError = () =>
  hud.setPromptMessage('The browser needs a second after Esc. Click again.');
input.onWheel = () => switchWeapon();

input.onMouseAction = (action, down) => {
  // Attack and aim are read as "held" in every input step; the rest are presses.
  if (action === 'fire' || action === 'aim') return;
  if (down) pressAction(action);
  else releaseAction(action);
};

/** Something the player did by key or mouse button. Returns false if it means nothing right now. */
function pressAction(action: ActionId): boolean {
  if (action === 'collection') {
    if (chat.isOpen || fusionPanel.isSpinning) return false;
    if (collection.isOpen) closePanels(true);
    else openCollection();
    return true;
  }
  if (!match) return false;
  switch (action) {
    case 'scoreboard':
      mayhem.showBoard(true, myId);
      return true;
    case 'inventory':
      if (fusionPanel.isSpinning || chat.isOpen) return true;
      if (inventoryPanel.isOpen) closePanels(true);
      else openInventory();
      return true;
    case 'fusion':
      if (fusionPanel.isOpen) closePanels(true);
      else if (input.isLocked && match.bench) openFusion(match.bench);
      return true;
    case 'drop':
      if (inventoryPanel.isOpen || input.isLocked) dropOne();
      return true;
    case 'map':
      if (!maps.full.isOpen) break; // opening needs the mouse in the game (below)
      closePanels(true);
      return true;
    case 'chat':
      if (anyPanelOpen()) return false;
      input.releaseKeys(); // so you don't keep walking while typing
      hud.showPlayPrompt(false);
      chat.openInput();
      return true;
    default:
      break;
  }
  if (!input.isLocked) return false;
  switch (action) {
    case 'slot1':
    case 'slot2':
    case 'slot3':
    case 'slot4':
    case 'slot5':
      useHotbarSlot(Number(action.slice(4)) - 1);
      return true;
    case 'interact':
      // An item you look at wins; otherwise the box or door in front of you.
      if (match.aimTarget) net.pickup(match.aimTarget.id);
      else if (match.near) setHolding(true);
      return true;
    case 'switch':
      switchWeapon();
      return true;
    case 'vent':
      net.vent();
      return true;
    case 'gadget1':
    case 'gadget2':
      net.useGadget(action === 'gadget1' ? 0 : 1);
      return true;
    case 'map':
      openMap();
      return true;
    case 'ping':
      pingLookedAt();
      return true;
    case 'camera':
      rig.thirdPerson = !rig.thirdPerson;
      return true;
    default:
      return false;
  }
}

function releaseAction(action: ActionId): void {
  if (action === 'interact') setHolding(false);
  if (action === 'scoreboard') mayhem.showBoard(false, myId);
}

window.addEventListener('keydown', (event) => {
  if (settingsScreen.isOpen) return; // it listens for itself
  if (customizer.isOpen) {
    // Before the typing check: Esc must also work while a slider has the focus.
    if (event.code === 'Escape') customizer.close();
    return;
  }
  if (isTyping()) return;
  if (event.code === 'Escape') {
    if (anyPanelOpen()) closePanels(false);
    return;
  }
  // A focused button gets its Enter and Space, like on any web page.
  const onButton = document.activeElement instanceof HTMLButtonElement && !input.isLocked;
  if (onButton && (event.code === 'Enter' || event.code === 'Space')) return;
  let action = input.actionOf(event.code);
  // Spec 9.2: Shift+Tab is the scoreboard too.
  if (action === 'inventory' && event.shiftKey) action = 'scoreboard';
  if (!action) return;
  // Held keys repeat: once is enough. (Tab would also move the focus around the page.)
  if (match) event.preventDefault();
  if (!event.repeat) pressAction(action);
});

window.addEventListener('keyup', (event) => {
  const action = input.actionOf(event.code);
  if (action) releaseAction(action);
  // Shift+Tab: letting go of either key closes the scoreboard.
  if (action === 'inventory' || event.code.startsWith('Shift')) releaseAction('scoreboard');
});

// ------------------------------------------------------------ main loop --

const IDLE: MoveInput = { moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: 0 };
const remoteSample: RemoteSample = {
  t: 0,
  x: 0,
  y: 0,
  z: 0,
  yaw: 0,
  pitch: 0,
  crouching: false,
  grounded: true,
  speed: 0,
};
const camPos = new Vector3();
const lookDir = new Vector3();
let accumulator = 0;
/** Phase 9: our own code per frame, averaged (F3). */
let scriptMs = 0;
const slowHint = new SlowHint();
let lastMs = performance.now();
let lastFloor = NaN;
let drawnFloors = 0;
let lastStore: string | null = null;
let orbit = 0;

view.renderer.setAnimationLoop(() => {
  const nowMs = performance.now();
  const frameDt = Math.min((nowMs - lastMs) / 1000, 0.25);
  lastMs = nowMs;
  fps += (1 / Math.max(frameDt, 1e-4) - fps) * 0.05;

  if (match && mall) {
    runMatchFrame(match, mall, frameDt, nowMs);
  } else if (mall) {
    icons.warmUp();
    // Lobby: orbit slowly around the atrium so the seed preview looks alive.
    orbit += frameDt * 0.08;
    const a = mall.layout.atrium;
    const cx = (a.minX + a.maxX) / 2;
    view.camera.position.set(cx + Math.cos(orbit) * 26, 8, Math.sin(orbit) * 12);
    view.camera.lookAt(cx, 3, 0);
    sound.lobby();
    if (results.isOpen) podium.render(results.canvas, frameDt);
    else preview.render(frameDt);
    mall.world.time = net.clock.serverNow(nowMs);
  }

  const camera = view.camera.position;
  view.update(frameDt, camera);
  if (mall) {
    mall.view.update(nowMs / 1000);
    mall.moving.update(mall.world.time, frameDt, mall.opened, mall.world.serverRoomOpen);
    drawnFloors = mall.view.cull(camera.x, camera.y, camera.z);
    mall.ambient.update(frameDt, camera);
  }
  particles.update(frameDt, view.camera, view.scene, view.renderer);
  view.renderer.render(view.scene, view.camera);
  scriptMs += (performance.now() - nowMs - scriptMs) * 0.05;
  if (match && slowHint.update(frameDt, fps) && settings.value.preset !== 'low')
    hud.toast('Running slowly? Press Esc, then Settings, and pick the Low graphics.');
  updateDebug(frameDt, nowMs);
});

function runMatchFrame(m: Match, loaded: LoadedMall, frameDt: number, nowMs: number): void {
  // --- Fixed-step prediction, inputs sent in pairs. ---
  accumulator += frameDt;
  let steps = 0;
  // The server time at which it will handle what we do now: elevators are
  // predicted for exactly that moment.
  const arrival = net.clock.serverNow(nowMs) + (net.stats.pingMs ?? 0) / 2;
  while (accumulator >= STEP && steps < MAX_STEPS_PER_FRAME) {
    // We keep sending (idle) inputs even when the mouse isn't captured: the
    // server only simulates you when inputs arrive, so gravity etc. keep working.
    const playing = input.isLocked && !chat.isOpen;
    const sample = playing ? input.sample() : { ...IDLE, yaw: input.yaw, pitch: input.pitch };
    accumulator -= STEP;
    m.outgoing.push(m.predictor.step(sample, loaded.world, STEP, arrival - accumulator * 1000));
    if (m.outgoing.length >= STEPS_PER_SEND) net.sendInputs(m.outgoing.splice(0));
    steps++;
  }
  if (steps === MAX_STEPS_PER_FRAME) accumulator = 0;
  // What's on screen is one step behind (we blend between the last two), so
  // the elevators are drawn for that moment too: your feet stay on the floor.
  loaded.world.time = arrival - STEP * 1000;

  // --- Local player: interpolate between steps, add the melting correction. ---
  m.correction.multiplyScalar(Math.exp(-frameDt * 12));
  const s = m.predictor.state;
  const alpha = accumulator / STEP;
  const fx = m.predictor.prev.x + (s.x - m.predictor.prev.x) * alpha + m.correction.x;
  const fy = m.predictor.prev.y + (s.y - m.predictor.prev.y) * alpha + m.correction.y;
  const fz = m.predictor.prev.z + (s.z - m.predictor.prev.z) * alpha + m.correction.z;
  m.eye += (eyeHeight(s) - m.eye) * Math.min(1, frameDt * 14);
  rig.apply(view.camera, loaded.world, fx, fy + m.eye, fz, input.yaw, input.pitch);
  const dead = (m.combat?.dead ?? null) !== null;
  m.localModel.root.visible = rig.thirdPerson || dead;
  if (rig.thirdPerson || dead) {
    m.localModel.grounded = s.grounded;
    m.localModel.update(
      fx,
      fy,
      fz,
      input.yaw,
      input.pitch,
      s.crouching,
      Math.hypot(s.vx, s.vz),
      frameDt,
    );
  }

  // --- Other players: drawn 100 ms in the past, blended between snapshots. ---
  const renderTime = net.clock.serverNow(nowMs) - INTERPOLATION_DELAY_MS;
  camPos.copy(view.camera.position);
  for (const [id, remote] of m.remotes) {
    if (nowMs - remote.lastSeen > REMOTE_TIMEOUT_MS) {
      removeRemote(remote);
      m.remotes.delete(id);
      continue;
    }
    const r = remote.buffer.sample(renderTime, remoteSample);
    if (!r) continue;
    // Others are drawn 100 ms in the past, elevators aren't: put passengers on
    // the floor of the cabin you see.
    const cabin = loaded.world.elevatorAt(r.x, r.z);
    if (cabin) {
      const then = elevatorState(cabin.elevator, renderTime, loaded.layout.floorHeight).y;
      if (Math.abs(r.y - then) < 1.2) r.y += cabin.state.y - then;
    }
    remote.model.grounded = r.grounded;
    const { x, y, z, speed, grounded, crouching } = r;
    Object.assign(remote.moving, { x, y, z, speed, grounded, crouching });
    remote.model.update(r.x, r.y, r.z, r.yaw, r.pitch, r.crouching, r.speed, frameDt);
    const bodyTop = r.crouching ? MOVEMENT.CROUCH_HEIGHT : MOVEMENT.STAND_HEIGHT;
    // + room for hats and hair.
    const headTop = r.y + bodyTop * remote.model.height + 0.3;
    const distance = camPos.distanceTo(remote.model.root.position);
    remote.tag.place(r.x, headTop, r.z, distance);
    if (remote.dead) remote.tag.sprite.visible = false;
  }

  // --- Items: animate, find what's under the crosshair, update the HUD. ---
  m.items.update(nowMs / 1000, itemFilter(loaded.layout));
  if (input.isLocked && !inventoryPanel.isOpen && !chat.isOpen) {
    view.camera.getWorldDirection(lookDir);
    m.aimTarget = m.items.findTarget(
      view.camera.position,
      lookDir,
      { x: s.x, y: s.y + eyeHeight(s), z: s.z },
      loaded.world,
    );
  } else {
    m.aimTarget = null;
  }
  m.items.setTarget(m.aimTarget?.id ?? null);
  statusHud.setAim(m.aimTarget);

  // --- Workbenches: prompt, sparks, the fusion screen. ---
  m.bench = nearestWorkbench(loaded.layout, s.x, s.y, s.z) ?? null;
  const busy = m.bench !== null && m.busyBenches.includes(m.bench.id) && !fusionPanel.isSpinning;
  benchPrompt.hidden = !m.bench || dead || anyPanelOpen() || !input.isLocked;
  benchPrompt.classList.toggle('busy', busy);
  benchPrompt.lastElementChild!.textContent = busy ? 'Workbench busy' : 'Fusion Workbench';
  if (m.openBench && distanceToWorkbench(m.openBench, s.x, s.z) > WORKBENCH_LEAVE_RANGE) {
    closePanels(false); // walked away (e.g. pushed): the server cancels too
  }
  // --- Phase 8: sealed boxes and the secret door. ---
  const alive = (m.combat?.dead ?? null) === null;
  m.near = alive
    ? nearestInteractable(loaded.layout, loaded.opened, loaded.world.serverRoomOpen, s.x, s.y, s.z)
    : null;
  if (m.holding && !m.near) setHolding(false);
  holdPrompt.hidden =
    !m.near || m.hold !== null || m.aimTarget !== null || anyPanelOpen() || !input.isLocked;
  if (m.near) {
    const locked = m.near.kind === 'door' && !hasKeycard();
    holdPrompt.classList.toggle('locked', locked);
    holdPrompt.lastElementChild!.textContent =
      m.near.kind === 'box'
        ? 'Hold to open the sealed box (loud!)'
        : locked
          ? 'A hidden panel. A red light blinks: it wants a keycard.'
          : 'Hold to use the keycard';
  }
  updateTips(m, frameDt);
  fusionPanel.update(nowMs);
  m.fx.update(frameDt, net.clock.serverNow(nowMs), nowMs / 1000);
  if (m.status) statusHud.update(m.status, net.clock.serverNow(nowMs), m.hold);

  // --- Phase 5: combat visuals and HUD. ---
  const serverNow = net.clock.serverNow(nowMs);
  m.combatFx.update(frameDt);
  m.robots.update(renderTime, frameDt, view.camera);
  combatHud.setBoss(m.robots.boss(s.x, s.y, s.z));
  const eq = inventory.equipment ?? {};
  const held = m.combat
    ? m.combat.weapon === 0
      ? (eq.weapon1 ?? eq.weapon2)
      : (eq.weapon2 ?? eq.weapon1)
    : undefined;
  viewModel.setWeapon(held?.defId ?? FISTS_ID);
  viewModel.update(
    frameDt,
    Math.hypot(s.vx, s.vz),
    input.aiming && !dead,
    !rig.thirdPerson && !dead && !anyPanelOpen(),
  );
  if (m.combat && m.status) {
    combatHud.update(m.combat, m.status, eq, serverNow);
    const scan = m.combat.scan && m.combat.scan.until > serverNow ? m.combat.scan : null;
    const marks: { x: number; y: number; z: number; color?: string }[] = [];
    if (scan) {
      for (const remote of m.remotes.values()) {
        const p = remote.model.root.position;
        if (!remote.dead && Math.hypot(p.x - s.x, p.y - s.y, p.z - s.z) <= scan.radius)
          marks.push(p);
      }
      // Spec 8.2: the scanner shows loot through walls too, from Overclocked up.
      for (const { x, y, z, item } of m.items.all()) {
        if (item.tier < 3 || Math.hypot(x - s.x, y - s.y, z - s.z) > scan.radius) continue;
        marks.push({ x, y, z, color: rarityOf(item.tier).color });
      }
    }
    combatHud.frame(frameDt, view.camera, input.yaw, marks);
  }

  // --- Phase 9: shadows under everyone, solar motes, maps, sound. ---
  drawGroundEffects(m, loaded, fx, fy, fz, frameDt, dead);
  maps.update(
    frameDt,
    nowMs,
    serverNow,
    { x: fx, y: fy, z: fz, yaw: input.yaw },
    nameOf(myId ?? '')?.color ?? '#ffffff',
    m.fx.beamPlaces,
    loaded.world.serverRoomOpen,
    view.camera,
  );
  const using = m.status?.using ? getItemDef(m.status.using.defId) : undefined;
  sound.update(frameDt, {
    layout: loaded.layout,
    me: {
      id: myId ?? 'me',
      x: fx,
      y: fy,
      z: fz,
      yaw: input.yaw,
      speed: Math.hypot(s.vx, s.vz),
      grounded: s.grounded,
      crouching: s.crouching,
      dead,
    },
    others: [...m.remotes].filter(([, r]) => !r.dead).map(([id, r]) => ({ id, ...r.moving })),
    robots: m.robots.list(),
    serverNow,
    busyBenches: m.busyBenches.flatMap((id) => loaded.layout.workbenches[id] ?? []),
    using:
      using?.kind === 'consumable'
        ? { drink: /carton|bottle|jar|teacup/.test(using.model.shape) }
        : null,
    hp: m.status?.hp ?? 100,
    msLeft: net.clock.isSynced ? m.endsAt - serverNow : null,
  });

  // --- HUD ---
  const floor = floorOf(loaded.layout, s.y);
  const store = placeAt(loaded.layout, s.x, s.y, s.z)?.name ?? null;
  if (floor !== lastFloor || store !== lastStore) {
    hud.setLocation(floorLabel(floor), store);
    lastFloor = floor;
    lastStore = store;
  }
  hud.setStamina(s.stamina / MOVEMENT.STAMINA_MAX);
  hud.setTimer(net.clock.isSynced ? m.endsAt - net.clock.serverNow(nowMs) : null);
}

/**
 * Which items to draw: the ones in front of the camera, on a floor you can
 * look into, within the preset's distance. Prototype and Quantum items are
 * always drawn on your floor: a graphics setting must not decide who finds them.
 */
function itemFilter(layout: MallLayout): (item: WorldItem) => boolean {
  const eye = view.camera.position;
  view.camera.getWorldDirection(lookDir);
  const { x: lx, z: lz } = lookDir;
  const mine = floorOf(layout, eye.y - 1);
  const reach = settings.quality.stockDistance;
  const open = layout.minFloor;
  const seen = Array.from({ length: layout.floors - open }, (_, i) =>
    seesStock(i + open, layout, eye.x, eye.y, eye.z),
  );
  return ({ x, y, z, item }) => {
    const floor = floorOf(layout, y);
    if (!seen[floor - open]) return false;
    const dx = x - eye.x;
    const dz = z - eye.z;
    // Two metres of room behind you, for items at your feet and third person.
    if (dx * lx + dz * lz < -2) return false;
    return (item.tier >= 4 && floor === mine) || dx * dx + dz * dz < reach * reach;
  };
}

/** Item ids of gear that lives on light: it glitters in it. */
const SOLAR_GEAR = /solar|helios/;

/** Soft shadows (Medium preset) and the glitter of solar gear. */
function drawGroundEffects(
  m: Match,
  loaded: LoadedMall,
  x: number,
  y: number,
  z: number,
  dt: number,
  dead: boolean,
): void {
  const h = loaded.layout.floorHeight;
  blobs.begin();
  const ground = (feet: number) => Math.floor((feet + 0.3) / h) * h;
  // On the ground the spot is right under the feet, also on stairs and tables.
  const spot = (px: number, py: number, pz: number, radius: number, onGround: boolean) =>
    blobs.add(px, onGround ? py : ground(py), pz, radius, py);
  if (rig.thirdPerson || dead) spot(x, y, z, 0.42, m.localModel.grounded);
  for (const [id, remote] of m.remotes) {
    const r = remote.moving;
    spot(r.x, r.y, r.z, 0.42, r.grounded);
    const gear = m.gear.get(id) ?? {};
    if (!remote.dead && Object.values(gear).some((g) => g && SOLAR_GEAR.test(g.defId)))
      if (Math.random() < dt * 9) particles.solar(r.x, r.y + 1.1, r.z);
  }
  for (const r of m.robots.list()) {
    // Drones hover: their spot lies on the floor below them.
    spot(r.x, r.y, r.z, Math.min(1.5, ROBOT_DEFS[r.kind].radius * 1.15), r.kind !== 'drone');
  }
  blobs.end();
  const { combat } = m;
  if (combat && combat.solar > 0 && combat.light > 0.4 && !dead) {
    // In first person they rise in front of you instead of inside your head.
    const ahead = rig.thirdPerson ? 0 : 0.9;
    if (Math.random() < dt * 8 * combat.light)
      particles.solar(x - Math.sin(input.yaw) * ahead, y + 1.05, z - Math.cos(input.yaw) * ahead);
  }
}

function updateDebug(frameDt: number, nowMs: number): void {
  const s = match?.predictor.state;
  debug.update(
    {
      fps,
      frameMs: frameDt * 1000,
      scriptMs,
      particles: particles.count,
      x: s?.x ?? view.camera.position.x,
      y: s?.y ?? view.camera.position.y,
      z: s?.z ?? view.camera.position.z,
      floor: mall ? floorOf(mall.layout, s?.y ?? 0) : 0,
      speed: s ? Math.hypot(s.vx, s.vz) : 0,
      grounded: s?.grounded ?? false,
      crouching: s?.crouching ?? false,
      sprinting: s?.sprinting ?? false,
      stamina: s?.stamina ?? 0,
      yawDeg: ((((input.yaw * 180) / Math.PI) % 360) + 360) % 360,
      pitchDeg: (input.pitch * 180) / Math.PI,
      seed: mall?.layout.seed ?? '-',
      solids: mall?.layout.solids.length ?? 0,
      ramps: mall?.layout.ramps.length ?? 0,
      stores: mall?.layout.stores.length ?? 0,
      ping: net.stats.pingMs,
      players: lobby?.players.length ?? 0,
      transport: net.stats.transport,
      camera: rig.thirdPerson ? 'third person' : 'first person',
      net: match
        ? {
            snapshotsPerSecond: net.stats.snapshotsPerSecond,
            kilobytesPerSecond: net.stats.kilobytesPerSecond,
            pendingInputs: match.predictor.pendingCount,
            lastCorrectionCm: match.lastCorrectionCm,
            remotePlayers: match.remotes.size,
            serverTickMs: match.serverTickMs,
            worldItems: match.items.count,
            itemDrawCalls: match.items.drawGroups,
            backpackKg: inventory.weight,
            robots: match.robots.count,
          }
        : null,
    },
    view.renderer,
    nowMs,
  );
}
