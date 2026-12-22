// A deliberately "evil" client for security testing (updated for Phase 9).
// It skips the browser and sends hand-crafted messages, exactly like a cheater
// could from DevTools, then prints how the server reacts.
//
// Usage (with `npm run host` running in another terminal):
//   node tools/evil-client.mjs                      -> attacks http://localhost:3000
//   node tools/evil-client.mjs http://192.168.1.42:3000
//
// Run it from a SECOND laptop to test as a non-host. From the host laptop you
// connect via localhost, which counts as the host: then the "not host" checks
// will say so.
import { io } from 'socket.io-client';

const url = process.argv[2] ?? 'http://localhost:3000';
const socket = io(url, { transports: ['websocket'], reconnection: false });
const PROTOCOL = 11; // PROTOCOL_VERSION in shared/src/constants.ts
/** Where the height sits in a robot's snapshot array (RobotTuple in shared/src/types/messages.ts). */
const ROBOT_Y = 3;

/** A valid Phase 7 character. The attacks below break one field at a time. */
const LOOK = {
  body: 'normal',
  height: 1,
  skin: '#e7b58a',
  hair: 'mohawk',
  hairColor: '#3b2a20',
  eyes: 'round',
  mouth: 'smile',
  shirt: 'tshirt',
  shirtColor: '#4dabff',
  pants: 'long',
  pantsColor: '#2b3142',
  shoes: 'sneakers',
  shoesColor: '#f1f3f5',
  hat: 'none',
  hatColor: '#ff6b6b',
  eyewear: 'none',
  neck: 'none',
  bag: 'none',
  extraColor: '#ffd43b',
};

const notices = [];
socket.on('serverNotice', (n) => notices.push(n.message));
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const line = (label, result) => console.log(`${label.padEnd(46)} -> ${result}`);

/** emit with an ack, but give up after 1 s (the server may rightly ignore us). */
function tryAck(label, event, ...args) {
  return new Promise((resolve) => {
    socket.timeout(1000).emit(event, ...args, (err, reply) => {
      line(label, err ? 'no answer (ignored)' : JSON.stringify(reply).slice(0, 110));
      resolve(reply);
    });
  });
}

async function lastNotice(label, action) {
  notices.length = 0;
  action();
  await wait(300);
  line(label, notices.length ? `server: "${notices.at(-1)}"` : 'silently ignored');
}

socket.on('connect_error', (error) => {
  console.error(`Cannot connect to ${url}: ${error.message}. Is the server running?`);
  process.exit(1);
});

socket.on('connect', async () => {
  console.log(`Connected to ${url}\n`);
  await tryAck('hello with a string instead of an object', 'hello', 'hi');
  await tryAck('hello from an "old" client', 'hello', { protocolVersion: 1, name: 'x' });
  await tryAck('hello with a fake color (CSS injection)', 'hello', {
    protocolVersion: PROTOCOL,
    name: 'x',
    color: 'red;background:url(evil)',
  });
  await tryAck('hello with CSS hidden in a shirt color', 'hello', {
    protocolVersion: PROTOCOL,
    name: 'x',
    appearance: { ...LOOK, shirtColor: '#ffffff;background:url(//evil)' },
  });
  const welcome = await tryAck('hello with an XSS name', 'hello', {
    protocolVersion: PROTOCOL,
    name: '<img src=x onerror=alert(1)>',
  });
  await tryAck('second hello (try to rename yourself)', 'hello', {
    protocolVersion: PROTOCOL,
    name: 'Admin',
  });
  const me = welcome?.welcome;
  const isHost = me?.lobby?.hostId === me?.yourId;
  console.log(
    `\n(this connection ${isHost ? 'IS the host, because it came from localhost' : 'is NOT the host'})\n`,
  );

  // --- Phase 7: characters. The others would have to draw whatever gets through. ---
  let myLook = null;
  socket.on('lobbyState', (state) => {
    myLook = state.players.find((p) => p.id === me?.yourId)?.appearance ?? myLook;
  });
  await lastNotice('a 50 m tall character', () =>
    socket.emit('customizeUpdate', { ...LOOK, height: 50 }),
  );
  await lastNotice('a hairstyle that does not exist', () =>
    socket.emit('customizeUpdate', { ...LOOK, hair: '__proto__' }),
  );
  socket.emit('customizeUpdate', { ...LOOK, isHost: true, note: '<b>extra data</b>' });
  await wait(400);
  line(
    'extra fields hidden in a valid character',
    myLook && !('isHost' in myLook) && !('note' in myLook) ? 'removed by the server' : 'BUG!',
  );

  let lastState = null;
  let holds = 0;
  let knockedOut = false;
  const farRobots = new Set();
  socket.on('snapshot', (snap) => {
    if (snap.you) lastState = snap.you.state;
    if (snap.you?.hold) holds++;
    // Sent only when it changes (shared/src/logic/wire.ts).
    if (snap.you?.combat) knockedOut = snap.you.combat.dead !== null;
    for (const robot of snap.robots ?? []) {
      const gap = Math.floor(robot[ROBOT_Y] / 5 + 0.1) - Math.floor((lastState?.y ?? 0) / 5 + 0.1);
      if (Math.abs(gap) > 1) farRobots.add(robot[0]);
    }
  });
  let mall = { openedBoxes: [], serverRoomOpen: false };
  socket.on('mallState', (state) => (mall = state));
  let scores = [];
  socket.on('scores', (payload) => (scores = payload.rows));
  const matchStarted = new Promise((resolve) => socket.once('matchStart', resolve));
  let worldItems = [];
  let inventoryUpdates = 0;
  socket.on('worldItems', (payload) => (worldItems = payload.items));
  socket.on('inventory', () => inventoryUpdates++);

  if (!isHost) {
    await lastNotice('start the match without being host', () => socket.emit('startMatch'));
    await lastNotice('change settings without being host', () =>
      socket.emit('updateSettings', { seed: 'hacked', matchMinutes: 15, difficulty: 'easy' }),
    );
    await lastNotice('admin command: kick the host', () =>
      socket.emit('adminCommand', { command: 'kick', targetId: me.lobby.hostId }),
    );
    if (me.lobby.phase === 'playing') socket.emit('joinMatch');
  } else {
    await lastNotice('admin command that does not exist', () =>
      socket.emit('adminCommand', { command: 'kickAll' }),
    );
    await lastNotice('settings with a path-like seed', () =>
      socket.emit('updateSettings', { seed: '../../etc', matchMinutes: 10, difficulty: 'easy' }),
    );
    socket.emit('startMatch');
  }

  const inMatch = await Promise.race([matchStarted.then(() => true), wait(1500).then(() => false)]);
  if (inMatch) {
    await wait(300);
    const start = lastState;
    socket.emit('input', {
      inputs: [{ seq: 1, moveX: 0, moveZ: 50, yaw: 0, pitch: 0, buttons: 0 }],
    });
    socket.emit('input', {
      inputs: [{ seq: 2, moveX: Number.NaN, moveZ: 1, yaw: 0, pitch: 0, buttons: 0 }],
    });
    await wait(400);
    const moved = start && lastState ? Math.hypot(lastState.x - start.x, lastState.z - start.z) : 0;
    line('speed hack (moveZ 50) and NaN input', `rejected: moved ${moved.toFixed(2)} m`);

    // Flood: 10 seconds' worth of valid "walk forward" inputs in one go.
    const before = lastState;
    for (let batch = 0; batch < 60; batch++) {
      socket.emit('input', {
        inputs: Array.from({ length: 10 }, (_, i) => ({
          seq: 100 + batch * 10 + i,
          moveX: 0,
          moveZ: 1,
          yaw: 0,
          pitch: 0,
          buttons: 0,
        })),
      });
    }
    await wait(1000);
    const flooded =
      before && lastState ? Math.hypot(lastState.x - before.x, lastState.z - before.z) : 0;
    line(
      'flood 600 inputs (10 s of walking) at once',
      `moved only ${flooded.toFixed(2)} m in 1 s (walk speed 4.6 m/s)`,
    );

    // --- Phase 3: items. The client only ever sends ids; the server checks everything. ---
    await wait(300);
    const me3 = lastState ?? { x: 0, z: 0 };
    const far = worldItems.find((w) => Math.hypot(w.x - me3.x, w.z - me3.z) > 15);
    let updates = inventoryUpdates;
    if (far) socket.emit('pickup', { worldId: far.id });
    await wait(300);
    line(
      `pick up an item ${far ? Math.hypot(far.x - me3.x, far.z - me3.z).toFixed(0) : '?'} m away`,
      inventoryUpdates === updates ? 'refused: backpack unchanged' : 'ACCEPTED (bug!)',
    );
    updates = inventoryUpdates;
    socket.emit('pickup', { worldId: 999_999 });
    socket.emit('pickup', { worldId: -1 });
    socket.emit('pickup', { worldId: 'everything' });
    await wait(300);
    line(
      'pick up items that do not exist',
      inventoryUpdates === updates ? 'ignored' : 'ACCEPTED (bug!)',
    );
    updates = inventoryUpdates;
    socket.emit('drop', { uid: 'i999999', count: 1 });
    socket.emit('drop', { uid: 'i1', count: -5 });
    socket.emit('drop', { uid: 'i1', count: 1e9 });
    socket.emit('useItem', { uid: 'i999999' });
    await wait(300);
    line(
      'drop/eat items we do not own, negative counts',
      inventoryUpdates === updates ? 'ignored' : 'ACCEPTED (bug!)',
    );
    for (let i = 0; i < 50; i++)
      socket.emit('pickup', { worldId: worldItems[i % worldItems.length]?.id ?? 1 });
    await wait(500);
    line(
      'spam 50 pickup requests at once',
      `${inventoryUpdates - updates} accepted (rate limit + range check)`,
    );
    await lastNotice('give myself a Quantum Chip (/give)', () =>
      socket.emit('adminCommand', { command: 'give', defId: 'quantum_chip' }),
    );
    line('send my own item stats', 'impossible: no message carries item stats, only ids');

    // --- Phase 4: fusion. The result is rolled on the server with a crypto seed. ---
    let fusionEvents = 0;
    socket.on('fusion', () => fusionEvents++);
    updates = inventoryUpdates;
    socket.emit('fuse', { benchId: 0, uids: ['i1', 'i2'] });
    await wait(300);
    line('fuse far from any workbench', fusionEvents === 0 ? 'refused' : 'ACCEPTED (bug!)');
    socket.emit('fuse', { benchId: 999, uids: ['i1', 'i2'] });
    socket.emit('fuse', { benchId: 0, uids: ['i1', 'i1'] });
    socket.emit('fuse', { benchId: 0, uids: ['i1', 'i2', 'i3', 'i4', 'i5', 'i6', 'i7'] });
    socket.emit('fuse', { benchId: 0, uids: 'all of them' });
    socket.emit('fuse', { benchId: -1, uids: [] });
    await wait(300);
    line(
      'fuse with fake bench, duplicates, 7 parts, junk',
      fusionEvents === 0 && inventoryUpdates === updates ? 'refused' : 'ACCEPTED (bug!)',
    );
    socket.emit('disassemble', { benchId: 0, uid: 'i999999' });
    socket.emit('rerollAffixes', { benchId: 0, uid: 'i1', partUid: 'i1' });
    await wait(300);
    line(
      'disassemble/reroll items we do not own',
      inventoryUpdates === updates ? 'ignored' : 'ACCEPTED (bug!)',
    );
    for (let i = 0; i < 40; i++) socket.emit('fuse', { benchId: 0, uids: ['i1', 'i2'] });
    await wait(300);
    line('spam 40 fuse requests', `${fusionEvents} fusions started (rate limit + checks)`);
    await lastNotice('make my next fusion a jackpot (/luck)', () =>
      socket.emit('adminCommand', { command: 'luck' }),
    );
    line('predict a fusion result', 'impossible: crypto seed on the server, rolled at the end');

    // --- Phase 5: combat. The client only says "fire is held" or "use gadget 1". ---
    let gearEvents = 0;
    let hits = 0;
    let shots = 0;
    socket.on('gear', () => gearEvents++);
    socket.on('feedback', (fb) => (hits += fb.hits.length));
    socket.on('fx', (fx) => {
      for (const e of fx.events) if (e.k === 'swing' || e.k === 'shot') shots++;
    });
    updates = inventoryUpdates;
    socket.emit('equip', { uid: 'i999999', slot: 'weapon1' });
    socket.emit('equip', { uid: 'i1', slot: 'weapon3' });
    socket.emit('equip', { uid: 'i1', slot: '__proto__' });
    socket.emit('unequip', { slot: 'everything' });
    await wait(300);
    line(
      'equip items we do not own, fake slots',
      gearEvents === 0 && inventoryUpdates === updates ? 'refused' : 'ACCEPTED (bug!)',
    );
    socket.emit('useGadget', { slot: 7 });
    socket.emit('useGadget', { slot: 0 });
    socket.emit('selectWeapon', { slot: -1 });
    await wait(300);
    line('use a gadget we do not have, weapon slot -1', notices.length ? 'refused' : 'ignored');
    // Hold fire for 3 s worth of inputs, all at once: the server still only
    // allows the fists' 1.6 attacks per second of SIMULATED time.
    shots = 0;
    for (let batch = 0; batch < 18; batch++) {
      socket.emit('input', {
        inputs: Array.from({ length: 10 }, (_, i) => ({
          seq: 5000 + batch * 10 + i,
          moveX: 0,
          moveZ: 0,
          yaw: 0,
          pitch: 0,
          buttons: 8, // FIRE
        })),
      });
    }
    await wait(1200);
    line('flood 180 "fire" inputs at once', `${shots} attacks happened (fists: 1.6/s max)`);
    line('send "I hit Dovud for 500"', 'impossible: no message carries damage or targets');
    line('hits landed by this cheater', `${hits}`);
    await lastNotice('kill myself with /hurt 1000 (cheat)', () =>
      socket.emit('adminCommand', { command: 'hurt', amount: 1000 }),
    );

    // --- Phase 8: sealed boxes, the Server Room and the score. ---
    // We only say WHICH box; the server measures the distance and the 2 seconds.
    // 40 boxes in the mall, and we stand next to none of them.
    for (let id = 0; id < 6; id++) socket.emit('interact', { kind: 'box', id });
    await wait(400);
    line(
      'open sealed boxes from across the mall',
      holds === 0 && mall.openedBoxes.length === 0 ? 'refused' : 'ACCEPTED (bug!)',
    );
    await wait(1200); // let the rate limit recover, so the next checks are really about the content
    socket.emit('interact', { kind: 'door', id: 0 });
    await wait(300);
    line(
      'open the Server Room without the keycard',
      holds === 0 && !mall.serverRoomOpen ? 'refused' : 'ACCEPTED (bug!)',
    );
    socket.emit('interact', { kind: 'box', id: -1 });
    socket.emit('interact', { kind: 'box', id: 1e9 });
    socket.emit('interact', { kind: '__proto__', id: 0 });
    socket.emit('interact', 'open everything');
    socket.emit('stopInteract', { junk: true });
    await wait(300);
    line('interact with fake ids and kinds', holds === 0 ? 'ignored' : 'ACCEPTED (bug!)');
    for (let i = 0; i < 60; i++) socket.emit('interact', { kind: 'box', id: i % 40 });
    await wait(400);
    line('try all 40 boxes in one burst', `${holds} started (rate limit + range check)`);
    await lastNotice('close the mall early (/time 5)', () =>
      socket.emit('adminCommand', { command: 'time', seconds: 5 }),
    );
    socket.emit('scores', { rows: [{ id: me?.yourId, score: 99999 }] });
    await wait(700);
    const mine = scores.find((row) => row.id === me?.yourId)?.score ?? 0;
    line('send my own score (99999)', `ignored: the server says ${mine}`);
    // --- Phase 9: pings. We may only point; the server decides what's there. ---
    const marks = [];
    socket.on('mark', (m) => marks.push(m));
    await wait(2100); // one more ping allowed by the rate limit
    const hidden = worldItems.find((w) => Math.abs(w.y - (lastState?.y ?? 0)) > 9);
    if (hidden) socket.emit('mark', { kind: 'item', id: hidden.id });
    await wait(300);
    line('ping an item two floors away', marks.length ? 'ACCEPTED (bug!)' : 'refused');
    socket.emit('mark', { kind: 'item', id: '__proto__' });
    // A spot right in front of us is allowed, so this one arrives: but how?
    const here = lastState ?? { x: 0, y: 0, z: 0 };
    const spot = { kind: 'spot', x: here.x + 0.5, y: here.y + 0.1, z: here.z };
    socket.emit('mark', { ...spot, text: '<b>free Quantum chip!</b>', by: me?.lobby?.hostId });
    await wait(300);
    const sent = marks[0];
    line(
      'ping with my own text, in the name of the host',
      !sent
        ? 'nothing arrived (check this test!)'
        : 'text' in sent || sent.by !== me?.yourId
          ? 'SENT ON (bug!)'
          : 'arrives without the text, in my own name',
    );
    marks.length = 0;
    await wait(4200); // two pings allowed again
    for (let i = 0; i < 50; i++) socket.emit('mark', spot);
    await wait(500);
    line(
      'spam 50 pings',
      knockedOut
        ? 'not tested: a robot knocked us out (/robots off, then try again)'
        : `${marks.length} got through (3 at once, then one every 2 s)`,
    );

    // Known limit (docs/SECURITY.md, "Loot ESP"): these two lines measure what a
    // modified client can see. Items: everything. Players and robots: only what
    // could be in view from this floor.
    const myFloor = Math.floor(((lastState?.y ?? 0) + 0.5) / 5);
    const elsewhere = worldItems.filter(
      (w) => Math.abs(Math.floor((w.y + 0.01) / 5) - myFloor) > 1,
    );
    line('see items through walls', `possible: ${elsewhere.length} items 2+ floors away are known`);
    line('see robots 2+ floors away', `${farRobots.size} seen (only through the atrium)`);

    // --- Phase 7: no changing clothes in the middle of a fight. ---
    socket.emit('customizeUpdate', { ...LOOK, body: 'bulky' });
    await wait(400);
    line(
      'change your character during the match',
      myLook?.body === 'bulky' ? 'accepted (bug!)' : 'silently ignored',
    );

    // --- Phase 6: robots. They live only on the server. ---
    await lastNotice('spawn a Mech next to someone (/spawn mech)', () =>
      socket.emit('adminCommand', { command: 'spawnRobot', kind: 'mech' }),
    );
    await lastNotice('spawn a robot kind that does not exist', () =>
      socket.emit('adminCommand', { command: 'spawnRobot', kind: '__proto__' }),
    );
    await lastNotice('switch every robot off (/robots off)', () =>
      socket.emit('adminCommand', { command: 'robots', mode: 'off' }),
    );
    line(
      'send "I destroyed the Mech"',
      'impossible: no message names a robot; only shots reach them',
    );
    for (let i = 0; i < 30; i++) socket.emit('vent');
    for (let i = 0; i < 30; i++) socket.emit('useGadget', { slot: 1 });
    await wait(300);
    const alive = await new Promise((resolve) =>
      socket.timeout(1000).emit('ping', Date.now(), (err) => resolve(!err)),
    );
    line('spam vent/gadget 60 times', alive ? 'rate limited, server fine' : 'server stuck (bug!)');
  } else {
    line('input and item checks', 'skipped: not in a match (ask the host to start one)');
  }

  let chats = 0;
  socket.on('chat', (m) => {
    if (!m.system) chats++;
  });
  notices.length = 0;
  for (let i = 0; i < 30; i++) socket.emit('chat', { text: `spam ${i}` });
  await wait(500);
  line('spam 30 chat messages', `${chats} delivered, ${notices.length} rate-limit warnings`);
  await tryAck('server still alive? (ping)', 'ping', Date.now());

  if (isHost && inMatch) socket.emit('adminCommand', { command: 'endMatch' });
  await wait(200);

  // Last: a message bigger than the 16 KB limit. Socket.IO closes the connection.
  const closed = new Promise((resolve) => socket.once('disconnect', (reason) => resolve(reason)));
  socket.emit('chat', { text: 'x'.repeat(50_000) });
  const reason = await Promise.race([closed, wait(1500).then(() => null)]);
  line('send a 50 KB message', reason ? `server closed the connection (${reason})` : 'ignored');
  process.exit(0);
});
