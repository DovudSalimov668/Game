import {
  PING_INTERVAL_MS,
  PROTOCOL_VERSION,
  SnapshotUnpacker,
  type AdminCommand,
  type AnnouncePayload,
  type Appearance,
  type ChatMessage,
  type ClientToServerEvents,
  type DeathPayload,
  type EquipSlot,
  type FeedbackPayload,
  type FxPayload,
  type GearPayload,
  type KillfeedPayload,
  type InputCommand,
  type InteractTarget,
  type InventoryPayload,
  type FusionEventPayload,
  type ItemEventPayload,
  type JackpotPayload,
  type LobbyState,
  type MallStatePayload,
  type MarkPayload,
  type MarkTarget,
  type MatchEndPayload,
  type MatchSettings,
  type MatchStartPayload,
  type ScoresPayload,
  type ServerNoticePayload,
  type ServerToClientEvents,
  type SnapshotPayload,
  type WelcomePayload,
  type WorldItemsChangedPayload,
  type WorldItemsPayload,
} from '@overclock/shared';
import { io, type Socket } from 'socket.io-client';
import type { Profile } from '../profile';
import { ServerClock } from './clock';

type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export type ConnectionStatus = 'connecting' | 'online' | 'offline';

export interface NetEvents {
  onStatus(status: ConnectionStatus, detail: string): void;
  onWelcome(welcome: WelcomePayload): void;
  onLobby(state: LobbyState): void;
  onMatchStart(start: MatchStartPayload): void;
  onSnapshot(snapshot: SnapshotPayload): void;
  onMatchEnd(end: MatchEndPayload): void;
  onChat(message: ChatMessage): void;
  onNotice(notice: ServerNoticePayload): void;
  onWorldItems(payload: WorldItemsPayload): void;
  onWorldItemsChanged(payload: WorldItemsChangedPayload): void;
  onInventory(payload: InventoryPayload): void;
  onItemEvent(payload: ItemEventPayload): void;
  onFusion(payload: FusionEventPayload): void;
  onJackpot(payload: JackpotPayload): void;
  onGear(payload: GearPayload): void;
  onFx(payload: FxPayload): void;
  onFeedback(payload: FeedbackPayload): void;
  onKillfeed(payload: KillfeedPayload): void;
  onDeath(payload: DeathPayload): void;
  onMallState(payload: MallStatePayload): void;
  onScores(payload: ScoresPayload): void;
  onAnnounce(payload: AnnouncePayload): void;
  onMark(payload: MarkPayload): void;
}

/** Network statistics for the F3 overlay. */
export interface NetStats {
  pingMs: number | null;
  transport: string;
  snapshotsPerSecond: number;
  kilobytesPerSecond: number;
}

/**
 * The browser side of the connection: one place that knows about Socket.IO.
 * The rest of the client calls methods like `sendInputs()` and gets callbacks.
 */
export class NetClient {
  readonly clock = new ServerClock();
  readonly stats: NetStats = {
    pingMs: null,
    transport: '-',
    snapshotsPerSecond: 0,
    kilobytesPerSecond: 0,
  };
  private readonly socket: GameSocket;
  private welcomed = false;
  /** Phase 9: puts packed snapshots back together (see shared/src/logic/wire.ts). */
  private unpacker = new SnapshotUnpacker();
  private snapshotCount = 0;
  private snapshotBytes = 0;

  /**
   * `profile` is read again on every (re)connect: if the server restarts, you
   * come back with the name and character you have now, not the ones you had
   * when the page loaded.
   */
  constructor(profile: Readonly<Profile>, events: NetEvents) {
    // `io()` with no URL = same origin as the page (server in production,
    // Vite's proxy in dev).
    this.socket = io({ reconnectionDelay: 500, reconnectionDelayMax: 2000 });
    const socket = this.socket;
    const reportTransport = () => {
      this.stats.transport = socket.io.engine.transport.name;
    };

    socket.on('connect', () => {
      reportTransport();
      socket.io.engine.once('upgrade', reportTransport);
      events.onStatus('connecting', 'joining…');
      const sentAt = performance.now();
      socket
        .timeout(5000)
        .emit('hello', { protocolVersion: PROTOCOL_VERSION, ...profile }, (err, result) => {
          if (err) return events.onStatus('offline', 'server did not answer');
          if (!result.ok) {
            events.onStatus('offline', result.error);
            socket.io.reconnection(false);
            socket.disconnect();
            return;
          }
          this.clock.addSample(result.welcome.serverTime, sentAt, performance.now());
          this.welcomed = true;
          events.onStatus('online', 'connected');
          events.onWelcome(result.welcome);
        });
    });
    socket.on('disconnect', () => {
      this.welcomed = false;
      events.onStatus('offline', 'server offline, reconnecting…');
    });
    socket.on('connect_error', () => events.onStatus('offline', 'server offline, reconnecting…'));

    socket.on('lobbyState', (state) => events.onLobby(state));
    socket.on('matchStart', (start) => {
      this.unpacker = new SnapshotUnpacker();
      events.onMatchStart(start);
    });
    socket.on('matchEnd', (end) => events.onMatchEnd(end));
    socket.on('chat', (message) => events.onChat(message));
    socket.on('serverNotice', (notice) => events.onNotice(notice));
    socket.on('worldItems', (payload) => events.onWorldItems(payload));
    socket.on('worldItemsChanged', (payload) => events.onWorldItemsChanged(payload));
    socket.on('inventory', (payload) => events.onInventory(payload));
    socket.on('itemEvent', (payload) => events.onItemEvent(payload));
    socket.on('fusion', (payload) => events.onFusion(payload));
    socket.on('jackpot', (payload) => events.onJackpot(payload));
    socket.on('gear', (payload) => events.onGear(payload));
    socket.on('fx', (payload) => events.onFx(payload));
    socket.on('feedback', (payload) => events.onFeedback(payload));
    socket.on('killfeed', (payload) => events.onKillfeed(payload));
    socket.on('death', (payload) => events.onDeath(payload));
    socket.on('mallState', (payload) => events.onMallState(payload));
    socket.on('scores', (payload) => events.onScores(payload));
    socket.on('announce', (payload) => events.onAnnounce(payload));
    socket.on('mark', (payload) => events.onMark(payload));
    socket.on('snapshot', (packed) => {
      this.snapshotCount++;
      // Approximate size on the wire (Socket.IO sends JSON text).
      this.snapshotBytes += JSON.stringify(packed).length;
      const snapshot = this.unpacker.unpack(packed);
      if (snapshot) events.onSnapshot(snapshot);
    });

    // Ping every 2 s: measures latency AND keeps the server-clock estimate fresh.
    setInterval(() => {
      if (!socket.connected) return;
      const sentAt = performance.now();
      socket.timeout(PING_INTERVAL_MS).emit('ping', Date.now(), (err, serverTime) => {
        if (err) return;
        const receivedAt = performance.now();
        this.stats.pingMs = receivedAt - sentAt;
        this.clock.addSample(serverTime, sentAt, receivedAt);
      });
    }, PING_INTERVAL_MS);

    setInterval(() => {
      this.stats.snapshotsPerSecond = this.snapshotCount;
      this.stats.kilobytesPerSecond = this.snapshotBytes / 1024;
      this.snapshotCount = 0;
      this.snapshotBytes = 0;
    }, 1000);
  }

  get isWelcomed(): boolean {
    return this.welcomed;
  }

  setProfile(name: string, color: string): void {
    this.socket.emit('setProfile', { name, color });
  }
  customize(appearance: Appearance): void {
    this.socket.emit('customizeUpdate', appearance);
  }
  setReady(ready: boolean): void {
    this.socket.emit('setReady', ready);
  }
  updateSettings(settings: MatchSettings): void {
    this.socket.emit('updateSettings', settings);
  }
  startMatch(): void {
    this.socket.emit('startMatch');
  }
  joinMatch(): void {
    this.socket.emit('joinMatch');
  }
  sendInputs(inputs: InputCommand[]): void {
    if (this.welcomed && inputs.length > 0) this.socket.emit('input', { inputs });
  }
  chat(text: string): void {
    this.socket.emit('chat', { text });
  }
  admin(command: AdminCommand): void {
    this.socket.emit('adminCommand', command);
  }
  pickup(worldId: number): void {
    this.socket.emit('pickup', { worldId });
  }
  drop(uid: string, count: number): void {
    this.socket.emit('drop', { uid, count });
  }
  useItem(uid: string): void {
    this.socket.emit('useItem', { uid });
  }
  cancelUse(): void {
    this.socket.emit('cancelUse');
  }

  fuse(benchId: number, uids: string[]): void {
    this.socket.emit('fuse', { benchId, uids });
  }

  cancelFusion(): void {
    this.socket.emit('cancelFusion');
  }

  disassemble(benchId: number, uid: string): void {
    this.socket.emit('disassemble', { benchId, uid });
  }

  reroll(benchId: number, uid: string, partUid: string): void {
    this.socket.emit('rerollAffixes', { benchId, uid, partUid });
  }

  equip(uid: string, slot: EquipSlot): void {
    this.socket.emit('equip', { uid, slot });
  }

  unequip(slot: EquipSlot): void {
    this.socket.emit('unequip', { slot });
  }

  selectWeapon(slot: 0 | 1): void {
    this.socket.emit('selectWeapon', { slot });
  }

  useGadget(slot: 0 | 1): void {
    this.socket.emit('useGadget', { slot });
  }

  vent(): void {
    this.socket.emit('vent');
  }

  /** Phase 8: holding E on a sealed box or the secret door. */
  interact(target: InteractTarget): void {
    this.socket.emit('interact', target);
  }

  stopInteract(): void {
    this.socket.emit('stopInteract');
  }

  /** Phase 9: ping something. */
  mark(target: MarkTarget): void {
    this.socket.emit('mark', target);
  }
}
