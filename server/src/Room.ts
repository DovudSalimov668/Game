import type { Server as HttpServer } from 'node:http';
import {
  CHAT_RATE_LIMIT,
  DEFAULT_APPEARANCE,
  DEFAULT_MALL_SEED,
  FUSION_RATE_LIMIT,
  GADGET_RATE_LIMIT,
  GEAR_RATE_LIMIT,
  INPUT_RATE_LIMIT,
  INTERACT_RATE_LIMIT,
  ITEM_RATE_LIMIT,
  LOBBY_RATE_LIMIT,
  MARK_RATE_LIMIT,
  MAX_MESSAGE_BYTES,
  MAX_PLAYERS,
  PING_RATE_LIMIT,
  PLAYER_COLORS,
  SCORE_INTERVAL_MS,
  SERVER_TICK_HZ,
  SNAPSHOT_HZ,
  SnapshotPacker,
  type Appearance,
  type ChatMessage,
  type ClientToServerEvents,
  type InterServerEvents,
  type LobbyState,
  type MatchEndPayload,
  type MatchSettings,
  type ServerToClientEvents,
  type SocketData,
} from '@overclock/shared';
import { Server, type Socket } from 'socket.io';
import { runAdminCommand } from './admin';
import { Game, type ItemResult } from './Game';
import { TokenBucket } from './rateLimit';
import type { PlayerProfile } from './systems/score';
import {
  parseAdmin,
  parseAppearance,
  parseChat,
  parseDisassemble,
  parseDrop,
  parseEquip,
  parseSlot,
  parseUnequip,
  parseFuse,
  parseHello,
  parseInput,
  parseInteract,
  parseMark,
  parsePickup,
  parseProfile,
  parseReady,
  parseReroll,
  parseSettings,
  parseUseItem,
} from './validation';

export type GameServer = Server<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  SocketData
>;
type GameSocket = Socket<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>;

interface RoomPlayer {
  readonly id: string;
  readonly socket: GameSocket;
  name: string;
  color: string;
  appearance: Appearance;
  ready: boolean;
  readonly isBot: boolean;
  /** Connected from this same computer (127.0.0.1): always allowed to be host. */
  readonly isLocal: boolean;
  /** Phase 9: remembers what this player's browser already knows. New for every match. */
  packer: SnapshotPacker;
  /** Join order, used to pick the next host. */
  readonly order: number;
  readonly limits: {
    lobby: TokenBucket;
    input: TokenBucket;
    chat: TokenBucket;
    ping: TokenBucket;
    item: TokenBucket;
    fusion: TokenBucket;
    gear: TokenBucket;
    gadget: TokenBucket;
    interact: TokenBucket;
    mark: TokenBucket;
  };
}

export interface RoomOptions {
  /** Seed shown in the lobby until the host changes it. */
  defaultSeed?: string;
  log?: (line: string) => void;
  /** Monotonic clock in ms. Tests can replace it. */
  now?: () => number;
  /** Allow the host's test cheats (/give, /hurt). On in dev mode or with OVERCLOCK_CHEATS=1. */
  cheats?: boolean;
  /** Random source for the match (tests pass a seeded one). */
  random?: () => number;
  /** Seed source for each fusion (tests pass a fixed one; default is crypto-random). */
  fusionSeed?: () => number;
}

const CHEATS_OFF =
  'Test cheats are off. Use npm run dev, or start the server with OVERCLOCK_CHEATS=1.';
const LOCAL_ADDRESSES = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const TICK_MS = 1000 / SERVER_TICK_HZ;
const SNAPSHOT_INTERVAL_S = 1 / SNAPSHOT_HZ;

/**
 * The one game room on this server: the lobby, the running match (if any),
 * and every socket event handler.
 *
 * Rule for every handler: (1) rate limit, (2) validate the payload with zod,
 * (3) check the sender is allowed (in the match, is the host...), (4) only then
 * change state. Never trust the client.
 */
export class Room {
  readonly io: GameServer;
  private readonly players = new Map<string, RoomPlayer>();
  private readonly log: (line: string) => void;
  private readonly now: () => number;
  private readonly cheats: boolean;
  private readonly random: (() => number) | undefined;
  private readonly fusionSeed: (() => number) | undefined;
  private settings: MatchSettings;
  private game: Game | null = null;
  private loop: ReturnType<typeof setInterval> | null = null;
  private lastTickMs = 0;
  private snapshotAccumulator = 0;
  private tickMsAverage = 0;
  private nextNumber = 1;
  /** Phase 8: names and looks of everyone who played this match, also after they left. */
  private readonly profiles = new Map<string, PlayerProfile>();
  private scoresSentAt = 0;
  private nextOrder = 0;

  constructor(httpServer: HttpServer, options: RoomOptions = {}) {
    this.log = options.log ?? ((line) => console.log(line));
    this.now = options.now ?? (() => performance.now());
    this.cheats = options.cheats ?? false;
    this.random = options.random;
    this.fusionSeed = options.fusionSeed;
    this.settings = {
      seed: options.defaultSeed ?? DEFAULT_MALL_SEED,
      matchMinutes: 10,
      difficulty: 'normal',
    };
    // No `cors` option: Socket.IO v4 then refuses browser connections from
    // other websites. maxHttpBufferSize refuses huge messages before parsing.
    this.io = new Server(httpServer, { maxHttpBufferSize: MAX_MESSAGE_BYTES });
    this.io.on('connection', (socket) => this.onConnection(socket));
  }

  get phase(): 'lobby' | 'playing' {
    return this.game ? 'playing' : 'lobby';
  }

  get hostId(): string | null {
    const humans = [...this.players.values()]
      .filter((p) => !p.isBot)
      .sort((a, b) => a.order - b.order);
    return (humans.find((p) => p.isLocal) ?? humans[0])?.id ?? null;
  }

  async close(): Promise<void> {
    this.stopLoop();
    await this.io.close();
  }

  // ------------------------------------------------------------ handlers --

  private onConnection(socket: GameSocket): void {
    const address = socket.handshake.address;
    const limits = {
      lobby: new TokenBucket(LOBBY_RATE_LIMIT, this.now),
      input: new TokenBucket(INPUT_RATE_LIMIT, this.now),
      chat: new TokenBucket(CHAT_RATE_LIMIT, this.now),
      ping: new TokenBucket(PING_RATE_LIMIT, this.now),
      item: new TokenBucket(ITEM_RATE_LIMIT, this.now),
      fusion: new TokenBucket(FUSION_RATE_LIMIT, this.now),
      gear: new TokenBucket(GEAR_RATE_LIMIT, this.now),
      gadget: new TokenBucket(GADGET_RATE_LIMIT, this.now),
      interact: new TokenBucket(INTERACT_RATE_LIMIT, this.now),
      mark: new TokenBucket(MARK_RATE_LIMIT, this.now),
    };
    const me = (): RoomPlayer | undefined =>
      socket.data.playerId ? this.players.get(socket.data.playerId) : undefined;

    socket.on('hello', (payload, ack) => {
      // A hand-crafted message might not include an ack callback.
      if (typeof ack !== 'function') return;
      if (me()) return ack({ ok: false, error: 'You already said hello.' });
      if (this.players.size >= MAX_PLAYERS) {
        return ack({ ok: false, error: `The mall is full (${MAX_PLAYERS} players).` });
      }
      const parsed = parseHello(payload as unknown);
      if (!parsed.ok) return ack({ ok: false, error: parsed.error });

      const color = this.pickColor(parsed.value.color);
      const player: RoomPlayer = {
        id: `p${this.nextNumber++}`,
        socket,
        name: this.uniqueName(parsed.value.name),
        color,
        // No saved character: the default one, in a shirt of your name color.
        appearance: parsed.value.appearance ?? { ...DEFAULT_APPEARANCE, shirtColor: color },
        ready: parsed.value.bot === true,
        isBot: parsed.value.bot === true,
        isLocal: LOCAL_ADDRESSES.has(address),
        packer: new SnapshotPacker(),
        order: this.nextOrder++,
        limits,
      };
      this.players.set(player.id, player);
      socket.data.playerId = player.id;

      ack({
        ok: true,
        welcome: {
          yourId: player.id,
          name: player.name,
          color: player.color,
          serverTime: this.now(),
          maxPlayers: MAX_PLAYERS,
          lobby: this.lobbyState(),
        },
      });
      this.broadcastLobby();
      this.systemChat(`${player.name} joined${player.isBot ? ' (bot)' : ''}.`);
      this.log(
        `[join]  ${player.id} ${JSON.stringify(player.name)} from ${address}${player.isBot ? ' (bot)' : ''} (${this.players.size} online)`,
      );
    });

    socket.on('setProfile', (payload) => {
      const player = me();
      if (!player || !limits.lobby.tryTake() || this.game) return;
      const parsed = parseProfile(payload as unknown);
      if (!parsed.ok) return this.notice(player, 'warning', parsed.error);
      player.name = this.uniqueName(parsed.value.name, player.id);
      player.color = parsed.value.color;
      this.broadcastLobby();
    });

    // Phase 7. Allowed whenever you're in the lobby screen: also while others
    // play a match you haven't joined yet. Not during your own match, so nobody
    // can change clothes in the middle of a fight to confuse people.
    socket.on('customizeUpdate', (payload) => {
      const player = me();
      if (!player || !limits.lobby.tryTake() || this.game?.has(player.id)) return;
      const parsed = parseAppearance(payload as unknown);
      if (!parsed.ok) return this.notice(player, 'warning', 'That character is not valid.');
      player.appearance = parsed.value;
      this.broadcastLobby();
    });

    socket.on('setReady', (ready) => {
      const player = me();
      if (!player || !limits.lobby.tryTake() || this.game) return;
      const parsed = parseReady(ready as unknown);
      if (!parsed.ok) return;
      player.ready = parsed.value;
      this.broadcastLobby();
    });

    socket.on('updateSettings', (payload) => {
      const player = me();
      if (!player || !limits.lobby.tryTake() || this.game) return;
      if (player.id !== this.hostId)
        return this.notice(player, 'warning', 'Only the host can change settings.');
      const parsed = parseSettings(payload as unknown);
      if (!parsed.ok) return this.notice(player, 'warning', parsed.error);
      this.settings = parsed.value;
      this.broadcastLobby();
    });

    socket.on('startMatch', () => {
      const player = me();
      if (!player || !limits.lobby.tryTake() || this.game) return;
      if (player.id !== this.hostId)
        return this.notice(player, 'warning', 'Only the host can start the match.');
      const notReady = [...this.players.values()].filter((p) => p.id !== player.id && !p.ready);
      if (notReady.length > 0) {
        return this.notice(
          player,
          'warning',
          `Waiting for ${notReady.map((p) => p.name).join(', ')} to be ready.`,
        );
      }
      this.startMatch();
    });

    socket.on('joinMatch', () => {
      const player = me();
      if (!player || !limits.lobby.tryTake() || !this.game || this.game.has(player.id)) return;
      this.enterMatch(player, this.game);
      this.broadcastLobby();
      this.systemChat(`${player.name} joined the match.`);
    });

    socket.on('input', (payload) => {
      const player = me();
      if (!player || !this.game || !limits.input.tryTake()) return;
      const parsed = parseInput(payload as unknown);
      if (!parsed.ok) return; // silently drop: a normal client never sends invalid input
      this.game.queueInputs(player.id, parsed.value.inputs);
    });

    // --- Items (Phase 3). Same four steps: rate limit, validate, check, act. ---

    socket.on('pickup', (payload) => {
      const player = me();
      if (!player || !this.game || !limits.item.tryTake()) return;
      const parsed = parsePickup(payload as unknown);
      if (!parsed.ok) return;
      this.afterItemAction(player, this.game.pickup(player.id, parsed.value.worldId));
    });

    socket.on('drop', (payload) => {
      const player = me();
      if (!player || !this.game || !limits.item.tryTake()) return;
      const parsed = parseDrop(payload as unknown);
      if (!parsed.ok) return;
      this.afterItemAction(player, this.game.drop(player.id, parsed.value.uid, parsed.value.count));
    });

    socket.on('useItem', (payload) => {
      const player = me();
      if (!player || !this.game || !limits.item.tryTake()) return;
      const parsed = parseUseItem(payload as unknown);
      if (!parsed.ok) return;
      this.afterItemAction(player, this.game.use(player.id, parsed.value.uid));
    });

    socket.on('cancelUse', () => {
      const player = me();
      if (!player || !this.game || !limits.item.tryTake()) return;
      this.game.cancelUse(player.id);
    });

    // --- Fusion (Phase 4). Same four steps. ---

    socket.on('fuse', (payload) => {
      const player = me();
      if (!player || !this.game || !limits.fusion.tryTake()) return;
      const parsed = parseFuse(payload as unknown);
      if (!parsed.ok) return;
      const { benchId, uids } = parsed.value;
      this.afterItemAction(player, this.game.startFusion(player.id, benchId, uids));
    });

    socket.on('cancelFusion', () => {
      const player = me();
      if (!player || !this.game || !limits.fusion.tryTake()) return;
      this.game.cancelFusion(player.id);
      this.flushGameEvents(this.game);
    });

    socket.on('disassemble', (payload) => {
      const player = me();
      if (!player || !this.game || !limits.fusion.tryTake()) return;
      const parsed = parseDisassemble(payload as unknown);
      if (!parsed.ok) return;
      const { benchId, uid } = parsed.value;
      this.afterItemAction(player, this.game.disassembleItem(player.id, benchId, uid));
    });

    socket.on('rerollAffixes', (payload) => {
      const player = me();
      if (!player || !this.game || !limits.fusion.tryTake()) return;
      const parsed = parseReroll(payload as unknown);
      if (!parsed.ok) return;
      const { benchId, uid, partUid } = parsed.value;
      this.afterItemAction(player, this.game.reroll(player.id, benchId, uid, partUid));
    });

    // ------------------------------------------------------- combat --

    socket.on('equip', (payload) => {
      const player = me();
      if (!player || !this.game || !limits.gear.tryTake()) return;
      const parsed = parseEquip(payload as unknown);
      if (!parsed.ok) return;
      this.afterItemAction(player, this.game.equip(player.id, parsed.value.uid, parsed.value.slot));
    });

    socket.on('unequip', (payload) => {
      const player = me();
      if (!player || !this.game || !limits.gear.tryTake()) return;
      const parsed = parseUnequip(payload as unknown);
      if (!parsed.ok) return;
      this.afterItemAction(player, this.game.unequip(player.id, parsed.value.slot));
    });

    socket.on('selectWeapon', (payload) => {
      const player = me();
      if (!player || !this.game || !limits.gear.tryTake()) return;
      const parsed = parseSlot(payload as unknown);
      if (!parsed.ok) return;
      this.game.selectWeapon(player.id, parsed.value.slot);
    });

    socket.on('useGadget', (payload) => {
      const player = me();
      if (!player || !this.game || !limits.gadget.tryTake()) return;
      const parsed = parseSlot(payload as unknown);
      if (!parsed.ok) return;
      this.afterItemAction(player, this.game.useGadget(player.id, parsed.value.slot));
    });

    socket.on('vent', () => {
      const player = me();
      if (!player || !this.game || !limits.gear.tryTake()) return;
      this.afterItemAction(player, this.game.vent(player.id));
    });

    // --- Phase 8: holding E on a sealed box or the Server Room door. ---

    socket.on('interact', (payload) => {
      const player = me();
      if (!player || !this.game || !limits.interact.tryTake()) return;
      const parsed = parseInteract(payload as unknown);
      if (!parsed.ok) return;
      this.afterItemAction(player, this.game.startHold(player.id, parsed.value));
    });

    // Letting go is never rate-limited: it can only stop something.
    socket.on('stopInteract', () => {
      const player = me();
      if (player) this.game?.stopHold(player.id);
    });

    // --- Phase 9: pings. ---

    socket.on('mark', (payload) => {
      const player = me();
      if (!player || !this.game || !limits.mark.tryTake()) return;
      const parsed = parseMark(payload as unknown);
      if (!parsed.ok) return;
      this.afterItemAction(player, this.game.mark(player.id, parsed.value));
    });

    socket.on('chat', (payload) => {
      const player = me();
      if (!player) return;
      if (!limits.chat.tryTake())
        return this.notice(player, 'warning', 'Slow down! Chat is rate limited.');
      const parsed = parseChat(payload as unknown);
      if (!parsed.ok) return;
      this.broadcastChat({
        fromId: player.id,
        name: player.name,
        color: player.color,
        text: parsed.value.text,
        system: false,
      });
    });

    socket.on('adminCommand', (payload) => {
      const player = me();
      if (!player || !limits.lobby.tryTake()) return;
      // The permission check: only the host's socket may run admin commands.
      if (player.id !== this.hostId)
        return this.notice(player, 'error', 'Only the host can use admin commands.');
      const parsed = parseAdmin(payload as unknown);
      if (!parsed.ok) return this.notice(player, 'warning', 'Unknown admin command.');
      const result = runAdminCommand(parsed.value, {
        endMatch: () => {
          if (!this.game) return false;
          this.endMatch('host');
          return true;
        },
        kick: (targetId) => {
          const target = this.players.get(targetId);
          if (!target || target.id === player.id) return null;
          this.notice(target, 'error', 'You were removed from the game by the host.');
          target.socket.disconnect(true);
          return target.name;
        },
        give: (defId, tier, count) => {
          if (!this.cheats) return CHEATS_OFF;
          if (!this.game) return 'Start a match first.';
          const result = this.game.give(player.id, defId, tier, count);
          this.flushGameEvents(this.game);
          return result.ok ? `Gave you ${count} × ${defId}.` : result.reason;
        },
        hurt: (amount) => {
          if (!this.cheats) return CHEATS_OFF;
          if (!this.game) return 'Start a match first.';
          const result = this.game.hurt(player.id, amount);
          return result.ok ? `Ouch: ${amount} damage.` : result.reason;
        },
        teleport: (x, y, z) => {
          if (!this.cheats) return CHEATS_OFF;
          if (!this.game) return 'Start a match first.';
          const result = this.game.teleport(player.id, x, y, z);
          return result.ok ? 'Teleported.' : result.reason;
        },
        luck: () => {
          if (!this.cheats) return CHEATS_OFF;
          if (!this.game) return 'Start a match first.';
          const result = this.game.luck(player.id);
          return result.ok ? 'Feeling lucky: your next fusion is a jackpot.' : result.reason;
        },
        spawnRobot: (kind) => {
          if (!this.cheats) return CHEATS_OFF;
          if (!this.game) return 'Start a match first.';
          const result = this.game.spawnRobot(player.id, kind);
          return result.ok ? `A ${kind} appears in front of you. Good luck.` : result.reason;
        },
        robots: (mode) => {
          if (!this.cheats) return CHEATS_OFF;
          if (!this.game) return 'Start a match first.';
          const removed = this.game.robotsMode(mode);
          if (mode === 'on') return 'Robots are on. They come back within 5 seconds.';
          if (mode === 'off') return `Robots are off (${removed} removed).`;
          return `Removed ${removed} robots. New ones arrive in 5 seconds.`;
        },
        time: (seconds) => {
          if (!this.cheats) return CHEATS_OFF;
          if (!this.game) return 'Start a match first.';
          this.game.setTimeLeft(seconds);
          this.broadcastLobby(); // carries the new end time
          return `The mall closes in ${Math.round(seconds)} seconds.`;
        },
      });
      this.notice(player, 'info', result);
    });

    socket.on('ping', (_clientTime, ack) => {
      if (typeof ack !== 'function' || !limits.ping.tryTake()) return;
      ack(this.now());
    });

    socket.on('disconnect', (reason) => {
      const player = me();
      if (!player) return;
      this.players.delete(player.id);
      this.game?.removePlayer(player.id);
      this.log(
        `[leave] ${player.id} ${JSON.stringify(player.name)} (${reason}, ${this.players.size} online)`,
      );
      if (this.game && this.game.playerCount === 0) this.endMatch('empty');
      this.broadcastLobby();
      this.systemChat(`${player.name} left.`);
    });
  }

  // --------------------------------------------------------------- match --

  private startMatch(): void {
    const game = new Game(this.settings, this.now(), this.random, {
      ...(this.fusionSeed ? { fusionSeed: this.fusionSeed } : {}),
      nameOf: (id) => this.players.get(id)?.name ?? 'Someone',
      colorOf: (id) => this.players.get(id)?.color ?? '#ffffff',
    });
    this.game = game;
    this.profiles.clear();
    this.scoresSentAt = 0;
    for (const player of this.players.values()) this.enterMatch(player, game);
    game.announce(`The mall is closed. You have ${this.settings.matchMinutes} minutes. Good luck!`);
    this.broadcastLobby();
    this.systemChat(
      `Match started: mall "${this.settings.seed}", ${this.settings.matchMinutes} minutes.`,
    );
    this.log(`[match] started, seed "${this.settings.seed}", ${this.players.size} players`);
    this.startLoop();
  }

  private enterMatch(player: RoomPlayer, game: Game): void {
    const spawn = game.addPlayer(player.id);
    player.packer = new SnapshotPacker();
    const { name, color, appearance, isBot } = player;
    this.profiles.set(player.id, { name, color, appearance, isBot });
    player.socket.emit('matchStart', { seed: game.settings.seed, endsAt: game.endsAt, spawn });
    player.socket.emit('worldItems', { items: game.loot.all() });
    const inventory = game.inventoryPayload(player.id);
    if (inventory) player.socket.emit('inventory', inventory);
    // Phase 5: what everyone is wearing, and tell everyone about the newcomer.
    for (const gear of game.allGear()) player.socket.emit('gear', gear);
    const mine = game.gearOf(player.id);
    if (mine) this.emitToMatch(game, 'gear', mine);
    // Phase 8: which boxes are open, and the scoreboard.
    player.socket.emit('mallState', game.mallState());
    this.emitToMatch(game, 'scores', { rows: game.scoreRows() });
  }

  private emitToMatch<
    E extends 'gear' | 'fx' | 'killfeed' | 'scores' | 'announce' | 'mallState' | 'mark',
  >(game: Game, event: E, ...args: Parameters<ServerToClientEvents[E]>): void {
    for (const player of this.players.values()) {
      if (game.has(player.id)) player.socket.emit(event, ...args);
    }
  }

  /** Sends what an item action changed right away, so pickups feel instant. */
  private afterItemAction(player: RoomPlayer, result: ItemResult): void {
    if (!this.game) return;
    if (!result.ok && !result.quiet) this.notice(player, 'warning', result.reason);
    this.flushGameEvents(this.game);
  }

  /** Sends world item changes, backpacks and pickup toasts collected by the game. */
  private flushGameEvents(game: Game): void {
    const events = game.drainEvents();
    if (events.world) {
      for (const player of this.players.values()) {
        if (game.has(player.id)) player.socket.emit('worldItemsChanged', events.world);
      }
    }
    for (const id of events.inventories) {
      const inventory = game.inventoryPayload(id);
      if (inventory) this.players.get(id)?.socket.emit('inventory', inventory);
    }
    for (const event of events.itemEvents) {
      this.players.get(event.playerId)?.socket.emit('itemEvent', event.payload);
    }
    for (const event of events.fusionEvents) {
      this.players.get(event.playerId)?.socket.emit('fusion', event.payload);
    }
    // A jackpot is announced to the whole mall, with a golden beam over the
    // workbench. Fun, and risky: now everyone knows where you are.
    for (const jackpot of events.jackpots) {
      for (const player of this.players.values()) {
        if (game.has(player.id)) player.socket.emit('jackpot', jackpot);
      }
      this.systemChat(`${jackpot.playerName} fused ${jackpot.itemName.toUpperCase()}!`);
      this.log(`[fuse]  jackpot ${jackpot.defId} by ${JSON.stringify(jackpot.playerName)}`);
    }

    // Phase 5: combat. Tracers and explosions go to everyone in the match
    // (one message per tick); hit markers and damage only to who they concern.
    const combat = events.combat;
    if (combat.fx.length > 0) this.emitToMatch(game, 'fx', { events: combat.fx });
    for (const [id, feedback] of combat.feedback) {
      this.players.get(id)?.socket.emit('feedback', feedback);
    }
    for (const kill of combat.killfeed) {
      this.emitToMatch(game, 'killfeed', kill);
      this.log(`[kill]  ${kill.killer} -> ${kill.victim} (${kill.weapon})`);
    }
    for (const death of combat.deaths) {
      this.players.get(death.playerId)?.socket.emit('death', death.payload);
    }
    for (const id of combat.gearChanged) {
      const gear = game.gearOf(id);
      if (gear) this.emitToMatch(game, 'gear', gear);
    }
    for (const notice of [...combat.notices, ...events.notices]) {
      const player = this.players.get(notice.playerId);
      if (player) this.notice(player, 'info', notice.message);
    }

    // Phase 8: the PA, opened boxes and doors, and the live scoreboard.
    for (const announcement of events.announcements) {
      this.emitToMatch(game, 'announce', announcement);
      this.log(`[pa]    ${announcement.text}`);
    }
    if (events.mallState) this.emitToMatch(game, 'mallState', events.mallState);
    for (const mark of events.marks) this.emitToMatch(game, 'mark', mark);
    const now = this.now();
    if (game.scores.dirty && now - this.scoresSentAt >= SCORE_INTERVAL_MS) {
      game.scores.dirty = false;
      this.scoresSentAt = now;
      this.emitToMatch(game, 'scores', { rows: game.scoreRows() });
    }
  }

  private endMatch(reason: MatchEndPayload['reason']): void {
    if (!this.game) return;
    this.stopLoop();
    const results = this.game.results((id) => this.profiles.get(id));
    this.game = null;
    for (const player of this.players.values()) if (!player.isBot) player.ready = false;
    this.io.emit('matchEnd', { reason, results });
    this.broadcastLobby();
    const winner = results[0];
    this.systemChat(
      `${reason === 'time' ? 'The mall is closing! Match over.' : 'Match over.'}${
        winner && winner.score > 0 ? ` ${winner.name} wins with ${winner.score} points!` : ''
      }`,
    );
    this.log(`[match] ended (${reason})`);
  }

  private startLoop(): void {
    this.stopLoop();
    this.lastTickMs = this.now();
    this.snapshotAccumulator = 0;
    // setInterval isn't precise (it can fire late), so each tick measures the
    // real elapsed time instead of assuming exactly 33.3 ms.
    this.loop = setInterval(() => this.tick(), TICK_MS);
  }

  private stopLoop(): void {
    if (this.loop) clearInterval(this.loop);
    this.loop = null;
  }

  /** One server tick: simulate, maybe send snapshots, check the timer. */
  tick(): void {
    const game = this.game;
    if (!game) return;
    const started = this.now();
    const dt = Math.min((started - this.lastTickMs) / 1000, 0.25);
    this.lastTickMs = started;

    game.tick(dt, started);
    this.flushGameEvents(game);

    // Simulation runs at 30 Hz, snapshots go out at 20 Hz: send whenever
    // 50 ms of game time have accumulated.
    this.snapshotAccumulator += dt;
    if (this.snapshotAccumulator >= SNAPSHOT_INTERVAL_S) {
      this.snapshotAccumulator = Math.min(
        this.snapshotAccumulator - SNAPSHOT_INTERVAL_S,
        SNAPSHOT_INTERVAL_S,
      );
      for (const player of this.players.values()) {
        if (!game.has(player.id)) continue;
        const snapshot = game.snapshotFor(player.id, this.now(), this.tickMsAverage);
        player.socket.emit('snapshot', player.packer.pack(snapshot));
      }
    }

    // Exponential moving average: a smooth number for the F3 overlay.
    this.tickMsAverage += (this.now() - started - this.tickMsAverage) * 0.05;

    if (game.isOver(this.now())) this.endMatch('time');
  }

  // ------------------------------------------------------------- helpers --

  lobbyState(): LobbyState {
    const hostId = this.hostId;
    return {
      phase: this.phase,
      hostId,
      players: [...this.players.values()]
        .sort((a, b) => a.order - b.order)
        .map((p) => ({
          id: p.id,
          name: p.name,
          color: p.color,
          appearance: p.appearance,
          ready: p.ready,
          inMatch: this.game?.has(p.id) ?? false,
          isHost: p.id === hostId,
          isBot: p.isBot,
        })),
      settings: { ...this.settings },
      matchEndsAt: this.game?.endsAt ?? null,
    };
  }

  private broadcastLobby(): void {
    this.io.emit('lobbyState', this.lobbyState());
  }

  private broadcastChat(message: ChatMessage): void {
    this.io.emit('chat', message);
  }

  private systemChat(text: string): void {
    this.broadcastChat({ fromId: null, name: 'Mall PA', color: '#ffd43b', text, system: true });
  }

  private notice(player: RoomPlayer, level: 'info' | 'warning' | 'error', message: string): void {
    player.socket.emit('serverNotice', { level, message });
  }

  /** "Dovud" twice becomes "Dovud 2", so name tags and chat stay unambiguous. */
  private uniqueName(wanted: string, selfId?: string): string {
    const taken = new Set(
      [...this.players.values()].filter((p) => p.id !== selfId).map((p) => p.name.toLowerCase()),
    );
    if (!taken.has(wanted.toLowerCase())) return wanted;
    for (let n = 2; ; n++) {
      const suffix = ` ${n}`;
      const candidate =
        Array.from(wanted)
          .slice(0, 16 - suffix.length)
          .join('') + suffix;
      if (!taken.has(candidate.toLowerCase())) return candidate;
    }
  }

  private pickColor(wanted: string | undefined): string {
    const used = new Set([...this.players.values()].map((p) => p.color));
    if (wanted && !used.has(wanted)) return wanted;
    return PLAYER_COLORS.find((c) => !used.has(c)) ?? wanted ?? PLAYER_COLORS[0];
  }
}
