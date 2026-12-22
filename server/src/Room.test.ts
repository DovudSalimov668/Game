import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  DEFAULT_APPEARANCE,
  generateMall,
  PROTOCOL_VERSION,
  type AnnouncePayload,
  type Appearance,
  type ChatMessage,
  type ClientToServerEvents,
  type HelloResult,
  type InventoryPayload,
  type ItemEventPayload,
  type LobbyState,
  type MallStatePayload,
  type MarkPayload,
  type MatchEndPayload,
  type MatchStartPayload,
  type ScoresPayload,
  type ServerNoticePayload,
  type ServerToClientEvents,
  type PackedSnapshot,
  unpackPlayer,
  type WorldItemsChangedPayload,
  type WorldItemsPayload,
} from '@overclock/shared';
import { io as connect, type Socket } from 'socket.io-client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Room } from './Room';

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;

/**
 * Integration tests: a real server on a random port and real socket.io
 * clients, exercising the same messages the browser and the bots send.
 */
describe('Room', () => {
  let httpServer: HttpServer;
  let room: Room;
  let url: string;
  const clients: Client[] = [];

  beforeEach(async () => {
    httpServer = createServer();
    room = new Room(httpServer, { log: () => {}, defaultSeed: 'overclock', cheats: true });
    await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
    url = `http://127.0.0.1:${(httpServer.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    for (const client of clients.splice(0)) client.disconnect();
    await room.close();
  });

  async function open(): Promise<Client> {
    const client: Client = connect(url, {
      transports: ['websocket'],
      forceNew: true,
      reconnection: false,
    });
    clients.push(client);
    await new Promise<void>((resolve, reject) => {
      client.once('connect', resolve);
      client.once('connect_error', reject);
    });
    return client;
  }

  async function join(
    name: string,
    bot = false,
  ): Promise<{ client: Client; id: string; result: HelloResult }> {
    const client = await open();
    const result = await client
      .timeout(2000)
      .emitWithAck('hello', { protocolVersion: PROTOCOL_VERSION, name, bot });
    return { client, id: result.ok ? result.welcome.yourId : '', result };
  }

  function next<E extends keyof ServerToClientEvents>(
    client: Client,
    event: E,
    match: (...args: Parameters<ServerToClientEvents[E]>) => boolean = () => true,
    timeoutMs = 2000,
  ): Promise<Parameters<ServerToClientEvents[E]>[0]> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timeout waiting for ${event}`)), timeoutMs);
      const handler = (...args: Parameters<ServerToClientEvents[E]>) => {
        if (!match(...args)) return;
        clearTimeout(timer);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Socket.IO's generic listener types can't express "this event's handler"
        client.off(event, handler as any);
        resolve(args[0]);
      };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- same as above
      client.on(event, handler as any);
    });
  }

  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  it('makes the first human the host; bots never host', async () => {
    const bot = await join('Bot-1', true);
    const human = await join('Dovud');
    expect(human.result.ok && human.result.welcome.lobby.hostId).toBe(human.id);
    expect(bot.result.ok && bot.result.welcome.lobby.hostId).toBeNull();
  });

  it('passes host to the next human when the host leaves', async () => {
    const host = await join('Host');
    const other = await join('Other');
    const update = next(other.client, 'lobbyState', (s: LobbyState) => s.players.length === 1);
    host.client.disconnect();
    expect((await update).hostId).toBe(other.id);
  });

  it('makes duplicate names unique', async () => {
    await join('Dovud');
    const second = await join('dovud');
    expect(second.result.ok && second.result.welcome.name).toBe('dovud 2');
  });

  it('only lets the host start, and only when everyone is ready', async () => {
    const host = await join('Host');
    const guest = await join('Guest');

    const refused = next(guest.client, 'serverNotice');
    guest.client.emit('startMatch');
    expect((await refused).message).toMatch(/only the host/i);

    const waiting = next(host.client, 'serverNotice');
    host.client.emit('startMatch');
    expect((await waiting).message).toMatch(/Guest/);

    guest.client.emit('setReady', true);
    await next(
      host.client,
      'lobbyState',
      (s: LobbyState) => s.players.find((p) => p.id === guest.id)?.ready === true,
    );
    const started = next(guest.client, 'matchStart');
    host.client.emit('startMatch');
    const start = await started;
    expect(start.seed).toBe('overclock');
    expect(room.phase).toBe('playing');
  });

  it('only the host can change settings, and they are validated', async () => {
    const host = await join('Host');
    const guest = await join('Guest');
    guest.client.emit('updateSettings', {
      seed: 'guest-seed',
      matchMinutes: 15,
      difficulty: 'hard',
    });
    const bad = next(host.client, 'serverNotice');
    host.client.emit('updateSettings', { seed: 'bad seed!', matchMinutes: 15, difficulty: 'hard' });
    await bad;
    const changed = next(
      guest.client,
      'lobbyState',
      (s: LobbyState) => s.settings.seed === 'dushanbe',
    );
    host.client.emit('updateSettings', { seed: 'dushanbe', matchMinutes: 15, difficulty: 'hard' });
    const state = await changed;
    expect(state.settings).toEqual({ seed: 'dushanbe', matchMinutes: 15, difficulty: 'hard' });
  });

  // ------------------------------------------------- characters (Phase 7) --

  const LOOK: Appearance = {
    ...DEFAULT_APPEARANCE,
    body: 'bulky',
    height: 1.08,
    hair: 'mohawk',
    hairColor: '#f783ac',
    hat: 'doppi',
    neck: 'scarf',
  };

  async function joinWith(name: string, appearance: Appearance) {
    const client = await open();
    const result = await client
      .timeout(2000)
      .emitWithAck('hello', { protocolVersion: PROTOCOL_VERSION, name, appearance });
    return { client, id: result.ok ? result.welcome.yourId : '', result };
  }

  const lookOf = (state: LobbyState, id: string) => state.players.find((p) => p.id === id);

  it('shows your saved character to everyone; no saved character = the default one', async () => {
    const styled = await joinWith('Styled', LOOK);
    const plain = await join('Plain');
    expect(plain.result.ok).toBe(true);
    if (!plain.result.ok) return;
    const lobby = plain.result.welcome.lobby;
    expect(lookOf(lobby, styled.id)?.appearance).toEqual(LOOK);
    // The default character wears your name color as its shirt.
    const me = lookOf(lobby, plain.id)!;
    expect(me.appearance).toEqual({ ...DEFAULT_APPEARANCE, shirtColor: me.color });
  });

  it('refuses a hello with a broken character', async () => {
    const result = await (await open()).timeout(2000).emitWithAck('hello', {
      protocolVersion: PROTOCOL_VERSION,
      name: 'Hacker',
      appearance: { ...LOOK, shirtColor: 'red;background:url(//x)' },
    });
    expect(result.ok).toBe(false);
  });

  it('customizeUpdate changes your character for everyone; a broken one is refused', async () => {
    const a = await join('A');
    const b = await join('B');

    const changed = next(
      b.client,
      'lobbyState',
      (s: LobbyState) => lookOf(s, a.id)?.appearance.hair === 'mohawk',
    );
    a.client.emit('customizeUpdate', LOOK);
    expect(lookOf((await changed) as LobbyState, a.id)?.appearance).toEqual(LOOK);

    let updates = 0;
    b.client.on('lobbyState', () => updates++);
    const warning = next(a.client, 'serverNotice');
    a.client.emit('customizeUpdate', { ...LOOK, hair: 'flames' } as never);
    expect(((await warning) as ServerNoticePayload).message).toMatch(/not valid/i);
    a.client.emit('customizeUpdate', null as never);
    a.client.emit('customizeUpdate', 'bulky' as never);
    await sleep(150);
    expect(updates).toBe(0); // nothing was broadcast, so nobody's view changed
  });

  it('no changing clothes during your own match; players still in the lobby can', async () => {
    const host = await join('Host');
    const started = next(host.client, 'matchStart');
    host.client.emit('startMatch');
    await started;
    const before = room.phase;
    host.client.emit('customizeUpdate', LOOK);
    await host.client.timeout(1000).emitWithAck('ping', 0); // the update was handled by now

    // Someone who arrives later still sees the old look...
    const late = await join('Late');
    expect(late.result.ok).toBe(true);
    if (!late.result.ok) return;
    expect(lookOf(late.result.welcome.lobby, host.id)?.appearance.hair).toBe(
      DEFAULT_APPEARANCE.hair,
    );
    expect(before).toBe('playing');

    // ...and can change their own while they're not in the match yet.
    const changed = next(
      host.client,
      'lobbyState',
      (s: LobbyState) => lookOf(s, late.id)?.appearance.body === 'bulky',
    );
    late.client.emit('customizeUpdate', LOOK);
    expect(lookOf((await changed) as LobbyState, late.id)?.appearance).toEqual(LOOK);
  });

  it('moves players from their inputs and acknowledges them in snapshots', async () => {
    const host = await join('Host');
    const start = next(host.client, 'matchStart');
    host.client.emit('startMatch');
    const { spawn } = (await start) as MatchStartPayload;

    for (let seq = 1; seq <= 30; seq += 2) {
      host.client.emit('input', {
        inputs: [seq, seq + 1].map((s) => ({
          seq: s,
          moveX: 0,
          moveZ: 1,
          yaw: spawn.yaw,
          pitch: 0,
          buttons: 0,
        })),
      });
    }
    const snap = (await next(
      host.client,
      'snapshot',
      (s: PackedSnapshot) => (s.you?.ack ?? -1) >= 30,
      3000,
    )) as PackedSnapshot;
    const moved = Math.hypot(snap.you!.state.x - spawn.x, snap.you!.state.z - spawn.z);
    expect(moved).toBeGreaterThan(1);
  });

  it('shows other players in snapshots, and late joiners can join the match', async () => {
    const host = await join('Host');
    host.client.emit('startMatch');
    await next(host.client, 'matchStart');

    const late = await join('Late');
    const lateStart = next(late.client, 'matchStart');
    late.client.emit('joinMatch');
    const { spawn } = (await lateStart) as MatchStartPayload;
    // The mall has five floors: the host goes to where the newcomer is.
    const command = { command: 'tp', x: spawn.x + 1, y: spawn.y, z: spawn.z } as const;
    host.client.emit('adminCommand', command);
    const snap = (await next(
      host.client,
      'snapshot',
      (s: PackedSnapshot) => s.players?.length === 1,
    )) as PackedSnapshot;
    const seen = unpackPlayer(snap.players![0]!);
    expect(seen.id).toBe(late.id);
    expect(seen.hp).toBe(100);
  });

  it('broadcasts sanitized chat and rate limits spam', async () => {
    const a = await join('A');
    const b = await join('B');
    const received = next(b.client, 'chat', (m: ChatMessage) => !m.system);
    a.client.emit('chat', { text: 'salom\u0000  everyone <3' });
    expect((await received).text).toBe('salom everyone <3');

    const notices: ServerNoticePayload[] = [];
    a.client.on('serverNotice', (n) => notices.push(n));
    for (let i = 0; i < 10; i++) a.client.emit('chat', { text: `spam ${i}` });
    await sleep(200);
    expect(notices.some((n) => /rate limited/.test(n.message))).toBe(true);
  });

  it('refuses admin commands from non-hosts and lets the host kick', async () => {
    const host = await join('Host');
    const guest = await join('Guest');
    const refused = next(guest.client, 'serverNotice');
    guest.client.emit('adminCommand', { command: 'kick', targetId: host.id });
    expect((await refused).message).toMatch(/only the host/i);

    const kicked = new Promise<void>((resolve) => guest.client.once('disconnect', () => resolve()));
    host.client.emit('adminCommand', { command: 'kick', targetId: guest.id });
    await kicked;
    await sleep(50);
    expect(room.lobbyState().players.map((p) => p.name)).toEqual(['Host']);
  });

  it('host can end the match; it also ends when everyone leaves', async () => {
    const host = await join('Host');
    host.client.emit('startMatch');
    await next(host.client, 'matchStart');
    const ended = next(host.client, 'matchEnd');
    host.client.emit('adminCommand', { command: 'endMatch' });
    expect((await ended).reason).toBe('host');
    expect(room.phase).toBe('lobby');

    host.client.emit('startMatch');
    await next(host.client, 'matchStart');
    host.client.disconnect();
    await sleep(100);
    expect(room.phase).toBe('lobby');
  });

  it('survives garbage payloads', async () => {
    const { client } = await join('Fuzzer');
    const raw = client as unknown as { emit: (event: string, ...args: unknown[]) => void };
    raw.emit('input', null);
    raw.emit('input', { inputs: 'lol' });
    raw.emit('setReady', 'yes');
    raw.emit('setProfile', { name: 42, color: '#000' });
    raw.emit('updateSettings', [1, 2, 3]);
    raw.emit('adminCommand', { command: 'rm -rf' });
    raw.emit('chat', { text: { nested: true } });
    raw.emit('hello', null, 'not a function');
    raw.emit('ping', {});
    await sleep(100);
    const serverTime = await client.timeout(1000).emitWithAck('ping', 0);
    expect(serverTime).toBeGreaterThan(0);
  });

  // ------------------------------------------------------------ items ---

  async function startSolo(): Promise<{
    client: Client;
    world: WorldItemsPayload;
    spawn: MatchStartPayload['spawn'];
  }> {
    const host = await join('Host');
    const start = next(host.client, 'matchStart');
    const world = next(host.client, 'worldItems');
    const inventory = next(host.client, 'inventory');
    host.client.emit('startMatch');
    const [st, w, inv] = await Promise.all([start, world, inventory]);
    expect((inv as InventoryPayload).items).toEqual([]);
    return {
      client: host.client,
      world: w as WorldItemsPayload,
      spawn: (st as MatchStartPayload).spawn,
    };
  }

  it('sends every world item and an empty backpack when the match starts', async () => {
    const { world } = await startSolo();
    expect(world.items.length).toBeGreaterThan(100);
    const ids = new Set(world.items.map((w) => w.id));
    expect(ids.size).toBe(world.items.length);
  });

  it('host cheats give items; eating uses them up; dropping puts them in the world', async () => {
    const { client } = await startSolo();
    const gotToast = next(client, 'itemEvent');
    const gotInventory = next(client, 'inventory', (i: InventoryPayload) => i.items.length > 0);
    client.emit('adminCommand', { command: 'give', defId: 'non', count: 3 });
    expect(((await gotToast) as ItemEventPayload).item.defId).toBe('non');
    const inventory = (await gotInventory) as InventoryPayload;
    expect(inventory.items[0]).toMatchObject({ defId: 'non', count: 3 });
    const uid = inventory.items[0]!.uid;

    const eaten = next(client, 'inventory', (i: InventoryPayload) => i.items[0]?.count === 2, 3000);
    client.emit('useItem', { uid });
    await eaten;

    const dropped = next(client, 'worldItemsChanged', (c: WorldItemsChangedPayload) =>
      c.added.some((w) => w.item.defId === 'non'),
    );
    client.emit('drop', { uid, count: 2 });
    const change = (await dropped) as WorldItemsChangedPayload;
    expect(change.added.find((w) => w.item.defId === 'non')?.item.count).toBe(2);
  });

  it('refuses pickups of far-away items without changing anything', async () => {
    const { client, world, spawn } = await startSolo();
    let inventoryUpdates = 0;
    client.on('inventory', () => inventoryUpdates++);
    const far = world.items.filter((w) => Math.hypot(w.x - spawn.x, w.z - spawn.z) > 6);
    for (const item of far.slice(0, 8)) client.emit('pickup', { worldId: item.id });
    await sleep(300);
    expect(inventoryUpdates).toBe(0);
  });

  it('survives garbage item payloads', async () => {
    const { client } = await startSolo();
    client.emit('pickup', { worldId: -1 });
    client.emit('pickup', { worldId: 'all' } as never);
    client.emit('drop', { uid: '../../etc/passwd', count: 1 });
    client.emit('drop', { uid: 'i1', count: -5 });
    client.emit('drop', { uid: 'i1', count: 1e9 });
    client.emit('useItem', { uid: 123 } as never);
    client.emit('useItem', null as never);
    client.emit('adminCommand', { command: 'give', defId: '<script>', count: 99 } as never);
    client.emit('adminCommand', { command: 'hurt', amount: Number.NaN });
    const pong = await client.timeout(2000).emitWithAck('ping', 0);
    expect(typeof pong).toBe('number');
  });

  it('turns test cheats off unless the server allows them', async () => {
    await room.close();
    httpServer = createServer();
    room = new Room(httpServer, { log: () => {}, defaultSeed: 'overclock' });
    await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
    url = `http://127.0.0.1:${(httpServer.address() as AddressInfo).port}`;
    const { client } = await startSolo();
    const notice = next(client, 'serverNotice');
    client.emit('adminCommand', { command: 'give', defId: 'gpu' });
    expect(((await notice) as ServerNoticePayload).message).toContain('cheats are off');
  });

  // ------------------------------------------------- Mall Mayhem (Phase 8) --

  it('a match sends the scoreboard and the PA, and ends with all results', async () => {
    const host = await joinWith('Host', LOOK);
    const guest = await join('Guest');
    guest.client.emit('setReady', true);
    await next(
      host.client,
      'lobbyState',
      (s: LobbyState) => s.players.find((p) => p.id === guest.id)?.ready === true,
    );
    const hello = next(guest.client, 'announce');
    const board = next(guest.client, 'scores', (s: ScoresPayload) => s.rows.length === 2);
    const state = next(guest.client, 'mallState');
    host.client.emit('startMatch');
    expect(((await hello) as AnnouncePayload).text).toMatch(/10 minutes/);
    expect(((await board) as ScoresPayload).rows.every((r) => r.score === 0)).toBe(true);
    expect(await state).toEqual({ openedBoxes: [], serverRoomOpen: false });

    const over = next(guest.client, 'matchEnd');
    host.client.emit('adminCommand', { command: 'endMatch' });
    const end = (await over) as MatchEndPayload;
    expect(end.reason).toBe('host');
    expect(end.results).toHaveLength(2);
    // Enough to draw the podium: names, colors and characters.
    expect(end.results.find((r) => r.name === 'Host')).toMatchObject({
      appearance: LOOK,
      score: 0,
      isBot: false,
    });
  });

  it('/time moves the end of the match for everyone', async () => {
    const { client } = await startSolo();
    const update = next(client, 'lobbyState', (s: LobbyState) => s.matchEndsAt !== null);
    client.emit('adminCommand', { command: 'time', seconds: 30 });
    const now = await client.timeout(1000).emitWithAck('ping', 0);
    const left = (((await update) as LobbyState).matchEndsAt ?? 0) - now;
    expect(left).toBeGreaterThan(28_000);
    expect(left).toBeLessThanOrEqual(30_100);
  });

  it('opening the Server Room over the network: refused without a card, then opens for all', async () => {
    const { client } = await startSolo();
    const door = generateMall('overclock').secretDoor;
    client.emit('adminCommand', { command: 'robots', mode: 'off' });
    client.emit('adminCommand', {
      command: 'tp',
      x: door.minX - 0.8,
      y: door.minY,
      z: (door.minZ + door.maxZ) / 2,
    });
    await sleep(60);
    const refused = next(client, 'serverNotice', (n: ServerNoticePayload) =>
      /keycard/i.test(n.message),
    );
    client.emit('interact', { kind: 'door', id: 0 });
    await refused;
    client.emit('adminCommand', { command: 'give', defId: 'server_keycard' });
    await next(client, 'inventory', (i: InventoryPayload) => i.items.length > 0);
    const opened = next(client, 'mallState', (s: MallStatePayload) => s.serverRoomOpen, 4000);
    client.emit('interact', { kind: 'door', id: 0 });
    await opened;
    // Garbage and spam don't hurt anything.
    client.emit('interact', { kind: 'box', id: -1 });
    client.emit('interact', null as never);
    for (let k = 0; k < 40; k++) client.emit('interact', { kind: 'box', id: k });
    client.emit('stopInteract');
    expect(await client.timeout(1000).emitWithAck('ping', 0)).toBeGreaterThan(0);
  });

  it('pings reach the others, garbage and spam do not (Phase 9)', async () => {
    const { client } = await startSolo();
    client.emit('adminCommand', { command: 'tp', x: 30, y: 0, z: 0 });
    await sleep(60);
    const marks: MarkPayload[] = [];
    client.on('mark', (m) => marks.push(m));
    client.emit('mark', { kind: 'spot', x: 1e9, y: 0, z: 0 });
    client.emit('mark', { kind: 'text', text: '<b>free chips</b>' } as never);
    await sleep(80);
    expect(marks).toEqual([]);
    // Those two cost two of the three pings you can do at once, so one is left.
    for (let i = 0; i < 20; i++) client.emit('mark', { kind: 'spot', x: 32, y: 0.5, z: 0 });
    await sleep(120);
    expect(marks.length).toBeGreaterThan(0);
    expect(marks.length).toBeLessThanOrEqual(2);
    expect(marks[0]).toMatchObject({ kind: 'spot', x: 32, by: expect.any(String) });
  });
});
