/**
 * Load-test bots: fake players that join the game and wander around.
 *
 *   npm run bots -- 4                 4 bots against http://localhost:3000
 *   npm run bots -- 7 --url http://192.168.1.42:3000
 *   npm run bots -- 3 --fight         Phase 5: they chase the nearest player and punch
 *                                     (Phase 6: robots too)
 *
 * They speak exactly the same protocol as the browser (hello, input batches,
 * snapshots), so the server can't tell them apart except for the `bot` flag
 * (which only stops them becoming host). Every 5 seconds they print how many
 * snapshots per second they receive and how many bytes that costs: the
 * numbers we need for the Phase 9 performance pass.
 */
import {
  BUTTON,
  INPUT_SEND_HZ,
  MAX_PLAYERS,
  MOVEMENT,
  PROTOCOL_VERSION,
  randomAppearance,
  SnapshotUnpacker,
  type ClientToServerEvents,
  type InputCommand,
  type ServerToClientEvents,
} from '@overclock/shared';
import { io, type Socket } from 'socket.io-client';

type BotSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

const args = process.argv.slice(2);
const count = Math.max(
  1,
  Math.min(MAX_PLAYERS, Number.parseInt(args.find((a) => /^\d+$/.test(a)) ?? '4', 10)),
);
const urlIndex = args.indexOf('--url');
const url =
  urlIndex >= 0 ? (args[urlIndex + 1] ?? 'http://localhost:3000') : 'http://localhost:3000';

const STEPS_PER_MESSAGE = Math.round(MOVEMENT.STEP_HZ / INPUT_SEND_HZ); // 2
/** Phase 5: chase and punch the nearest player (to test combat, deaths and loot bags). */
const fight = args.includes('--fight');
let kills = 0;
let deaths = 0;

class Bot {
  readonly name: string;
  private readonly socket: BotSocket;
  private id = '';
  private inMatch = false;
  private seq = 0;
  private yaw = 0;
  private sprint = false;
  private nextTurnAt = 0;
  private slowSince: number | null = null;
  private loop: ReturnType<typeof setInterval> | null = null;
  // Stats since the last report.
  snapshots = 0;
  bytes = 0;
  /** Phase 6: robots in our snapshots, and the bytes they take. */
  robotsSeen = 0;
  robotBytes = 0;
  lastSpeed = 0;
  /** Phase 5 --fight: where we are and the nearest other player. */
  private me: { x: number; y: number; z: number } | null = null;
  private target: { x: number; y: number; z: number } | null = null;
  private dead = false;
  private unpacker = new SnapshotUnpacker();

  constructor(index: number) {
    this.name = `Bot-${index}`;
    this.socket = io(url, { transports: ['websocket'], reconnection: false });

    this.socket.on('connect', async () => {
      const result = await this.socket.timeout(5000).emitWithAck('hello', {
        protocolVersion: PROTOCOL_VERSION,
        name: this.name,
        appearance: randomAppearance(Math.random),
        bot: true,
      });
      if (!result.ok) {
        console.error(`${this.name}: refused: ${result.error}`);
        this.socket.disconnect();
        return;
      }
      this.id = result.welcome.yourId;
      if (result.welcome.lobby.phase === 'playing') this.socket.emit('joinMatch');
    });

    // If a match is running and we're not in it (e.g. we joined late), join.
    this.socket.on('lobbyState', (state) => {
      const me = state.players.find((p) => p.id === this.id);
      if (state.phase === 'playing' && me && !me.inMatch) this.socket.emit('joinMatch');
    });

    this.socket.on('matchStart', (start) => {
      this.unpacker = new SnapshotUnpacker();
      this.inMatch = true;
      this.yaw = start.spawn.yaw;
      this.startLoop();
    });

    this.socket.on('matchEnd', () => {
      this.inMatch = false;
      this.stopLoop();
    });

    this.socket.on('snapshot', (packed) => {
      this.snapshots++;
      // Rough size on the wire: Socket.IO sends JSON text.
      this.bytes += JSON.stringify(packed).length;
      const snap = this.unpacker.unpack(packed);
      if (!snap) return;
      this.robotsSeen += snap.robots.length;
      this.robotBytes += JSON.stringify(snap.robots).length;
      if (snap.you) {
        this.lastSpeed = Math.hypot(snap.you.state.vx, snap.you.state.vz);
        this.me = { x: snap.you.state.x, y: snap.you.state.y, z: snap.you.state.z };
        this.dead = snap.you.combat.dead !== null;
      }
      // Nearest living player on about the same floor (other bots count too).
      this.target = null;
      let best = 25;
      for (const p of snap.players) {
        if (!this.me || p.dead || Math.abs(p.y - this.me.y) > 2) continue;
        const d = Math.hypot(p.x - this.me.x, p.z - this.me.z);
        if (d < best) {
          best = d;
          this.target = { x: p.x, y: p.y, z: p.z };
        }
      }
      // Phase 6: ground robots are fair game too (drones fly out of punching reach).
      for (const [, , x, y, z] of snap.robots) {
        if (!this.me || Math.abs(y - this.me.y) > 1.5) continue;
        const d = Math.hypot(x - this.me.x, z - this.me.z);
        if (d < best) {
          best = d;
          this.target = { x, y, z };
        }
      }
    });
    this.socket.on('killfeed', (kill) => {
      if (kill.killerId === this.id) kills++;
      if (kill.victimId === this.id) deaths++;
    });

    this.socket.on('disconnect', (reason) => {
      this.stopLoop();
      console.log(`${this.name}: disconnected (${reason})`);
    });
    this.socket.on('connect_error', (error) =>
      console.error(`${this.name}: cannot connect to ${url}: ${error.message}`),
    );
  }

  private startLoop(): void {
    this.stopLoop();
    this.loop = setInterval(() => this.sendInputs(), 1000 / INPUT_SEND_HZ);
  }

  private stopLoop(): void {
    if (this.loop) clearInterval(this.loop);
    this.loop = null;
  }

  /** Random walk: wander, turn every few seconds, turn harder when stuck on a wall. */
  private sendInputs(): void {
    if (!this.inMatch) return;
    const now = Date.now();
    if (now >= this.nextTurnAt) {
      this.yaw += (Math.random() - 0.5) * Math.PI;
      this.sprint = Math.random() < 0.3;
      this.nextTurnAt = now + 1500 + Math.random() * 3000;
    }
    if (this.lastSpeed < 0.5) {
      this.slowSince ??= now;
      if (now - this.slowSince > 400) {
        this.yaw += Math.PI / 2 + Math.random() * Math.PI;
        this.slowSince = null;
      }
    } else {
      this.slowSince = null;
    }
    let moveZ = 1;
    let attack = false;
    if (fight && this.me && this.target && !this.dead) {
      // Face the target; walk up to it; punch when close enough.
      const dx = this.target.x - this.me.x;
      const dz = this.target.z - this.me.z;
      this.yaw = Math.atan2(-dx, -dz);
      const distance = Math.hypot(dx, dz);
      moveZ = distance > 1.2 ? 1 : 0;
      attack = distance < 2;
      this.sprint = distance > 6;
    }
    const inputs: InputCommand[] = [];
    for (let i = 0; i < STEPS_PER_MESSAGE; i++) {
      let buttons = this.sprint ? BUTTON.SPRINT : 0;
      if (Math.random() < 0.01) buttons |= BUTTON.JUMP;
      if (attack) buttons |= BUTTON.FIRE;
      inputs.push({ seq: ++this.seq, moveX: 0, moveZ, yaw: this.yaw, pitch: 0, buttons });
    }
    this.socket.emit('input', { inputs });
  }

  close(): void {
    this.stopLoop();
    this.socket.disconnect();
  }
}

console.log(`Starting ${count} bot(s) against ${url}. Press Ctrl+C to stop.`);
console.log('Bots are always "ready". Start the match from the lobby in your browser.\n');
const bots = Array.from({ length: count }, (_, i) => new Bot(i + 1));

const REPORT_SECONDS = 5;
setInterval(() => {
  const active = bots.filter((b) => b.snapshots > 0);
  if (active.length === 0) {
    console.log('waiting for a match to start...');
    return;
  }
  const hz = active.reduce((sum, b) => sum + b.snapshots, 0) / active.length / REPORT_SECONDS;
  const kbps = active.reduce((sum, b) => sum + b.bytes, 0) / active.length / REPORT_SECONDS / 1024;
  const snaps = active.reduce((sum, b) => sum + b.snapshots, 0);
  const robots = active.reduce((sum, b) => sum + b.robotsSeen, 0) / Math.max(1, snaps);
  const robotShare =
    active.reduce((sum, b) => sum + b.robotBytes, 0) /
    Math.max(
      1,
      active.reduce((sum, b) => sum + b.bytes, 0),
    );
  console.log(
    `${active.length} bot(s) in match | snapshots ${hz.toFixed(1)}/s per bot | ` +
      `${kbps.toFixed(1)} KB/s per bot (${(kbps * active.length).toFixed(1)} KB/s total)` +
      ` | ${robots.toFixed(1)} robots in view (${Math.round(robotShare * 100)}% of the bytes)` +
      (fight ? ` | bot kills ${kills}, bot deaths ${deaths}` : ''),
  );
  for (const bot of bots) {
    bot.snapshots = 0;
    bot.bytes = 0;
    bot.robotsSeen = 0;
    bot.robotBytes = 0;
  }
}, REPORT_SECONDS * 1000);

process.on('SIGINT', () => {
  for (const bot of bots) bot.close();
  setTimeout(() => process.exit(0), 200);
});
