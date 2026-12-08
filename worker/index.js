const ASSETS = __ASSETS__;
const vercelOrigin = 'https://catch-number-game.vercel.app';
const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'access-control-allow-origin': vercelOrigin } });
const error = (message, status = 400) => json({ error: message }, status);
const now = () => Date.now();
const codeChars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const randomCode = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), n => codeChars[n % codeChars.length]).join('');
const randomNumber = () => 100 + Math.floor(Math.random() * 900);
const uniqueNumber = players => {
  const used = new Set(players.map(player => player.number));
  let number = randomNumber();
  while (used.has(number)) number = 100 + (number - 99) % 900;
  return number;
};
const cleanName = value => String(value || 'Người chơi').trim().slice(0, 18).replace(/[<>]/g, '') || 'Người chơi';
const clamp = (n, min, max) => Math.max(min, Math.min(max, Number(n) || 0));
const matchDuration = 300000;
const scoreToWin = 20;
const capturesToWin = 3;
const flagBases = { blue: { x: -10, z: 39 }, red: { x: 10, z: -39 } };
const roomQuery = 'SELECT code, mode, host_id, blue_score, red_score, started_at, created_at, blue_flag_carrier, red_flag_carrier, blue_flag_x, blue_flag_z, red_flag_x, red_flag_z, blue_flag_dropped_at, red_flag_dropped_at FROM rooms WHERE code = ?';
const playerQuery = 'SELECT id, room_code, name, team, ready, x, z, rot, number, alive, hidden, dead_at, wrong_attempts, killer_id, killer_name, last_seen FROM players WHERE id = ? AND room_code = ? AND token = ?';
const respawnDuration = 5000;
const houses = [{x:-16,z:16},{x:16,z:16},{x:-16,z:-16},{x:16,z:-16},{x:-30,z:31},{x:30,z:31},{x:-30,z:-31},{x:30,z:-31}];
const spawnPads = {
  blue: [{x:0,z:37},{x:-36,z:35},{x:36,z:35},{x:-20,z:15},{x:20,z:15},{x:0,z:10}],
  red: [{x:-36,z:-37},{x:36,z:-37},{x:0,z:-18},{x:-23,z:-18},{x:23,z:-18},{x:-39,z:-8}],
};
const pickupSpawns = [
  {id:'boots-1',type:'boots',x:-4,z:36},{id:'radar-1',type:'radar',x:25,z:28},
  {id:'boots-2',type:'boots',x:-35,z:22},{id:'radar-2',type:'radar',x:3,z:7},
  {id:'boots-3',type:'boots',x:29,z:-12},{id:'radar-3',type:'radar',x:-27,z:-27},
  {id:'binocular-1',type:'binocular',x:5,z:40},{id:'binocular-2',type:'binocular',x:-25,z:8},
  {id:'binocular-3',type:'binocular',x:36,z:14},{id:'binocular-4',type:'binocular',x:-4,z:-6},
  {id:'binocular-5',type:'binocular',x:21,z:-37},{id:'binocular-6',type:'binocular',x:-34,z:-20},
];
const insideHouse = (x,z) => houses.some(h => Math.abs(x-h.x)<2.15 && Math.abs(z-h.z)<1.9);
function chooseSpawn(team, players) {
  return spawnPads[team].map((pad,index) => {
    const mateDistances=players.filter(p=>p.team===team).map(p=>Math.hypot(pad.x-p.x,pad.z-p.z));
    const enemyDistances=players.filter(p=>p.team!==team).map(p=>Math.hypot(pad.x-p.x,pad.z-p.z));
    const closestMate=mateDistances.length?Math.min(...mateDistances):30;
    const closestEnemy=enemyDistances.length?Math.min(...enemyDistances):30;
    return {pad,score:Math.min(closestMate,24)*2+Math.min(closestEnemy,24)*.4-index*.01};
  }).sort((a,b)=>b.score-a.score)[0].pad;
}

async function createRoom(db, body) {
  let code;
  for (let attempt = 0; attempt < 6; attempt++) {
    code = randomCode();
    const exists = await db.prepare('SELECT code FROM rooms WHERE code = ?').bind(code).first();
    if (!exists) break;
  }
  const t = now();
  const mode = body.mode === 'ctf' ? 'ctf' : 'numbers';
  await db.prepare('INSERT INTO rooms (code, created_at, mode) VALUES (?, ?, ?)').bind(code, t, mode).run();
  for (const item of pickupSpawns) {
    await db.prepare('INSERT INTO room_pickups (room_code, item_id, type, x, z) VALUES (?, ?, ?, ?, ?)').bind(code,item.id,item.type,item.x,item.z).run();
  }
  return joinRoom(db, { ...body, code });
}

async function joinRoom(db, body) {
  const code = String(body.code || '').trim().toUpperCase();
  if (!/^[A-Z2-9]{6}$/.test(code)) return error('Mã phòng không hợp lệ.');
  const room = await db.prepare(roomQuery).bind(code).first();
  if (!room) return error('Không tìm thấy phòng.');
  if (room.started_at) return error('Trận đấu đã bắt đầu. Hãy tạo hoặc vào phòng khác.');
  const active = await db.prepare('SELECT team, x, z, number FROM players WHERE room_code = ? AND last_seen > ?').bind(code, now() - 15000).all();
  const currentPlayers = active.results || [];
  const teams = {blue:currentPlayers.filter(p=>p.team==='blue').length,red:currentPlayers.filter(p=>p.team==='red').length};
  if ((teams.blue || 0) + (teams.red || 0) >= 12) return error('Phòng đã đủ 12 người.');
  const team = (teams.blue || 0) <= (teams.red || 0) ? 'blue' : 'red';
  const id = crypto.randomUUID(), token = crypto.randomUUID();
  const {x,z} = chooseSpawn(team,currentPlayers);
  const number = uniqueNumber(currentPlayers);
  const t = now();
  await db.prepare('INSERT INTO players (id, room_code, token, name, team, x, z, rot, number, alive, dead_at, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?)').bind(id, code, token, cleanName(body.name), team, x, z, team === 'blue' ? Math.PI : 0, number, t).run();
  await db.prepare('UPDATE rooms SET host_id = ? WHERE code = ? AND host_id IS NULL').bind(id, code).run();
  return json({ code, id, token, team, x, z, number, mode: room.mode, hostId: room.host_id || id, ready: false, wrongAttempts: 0 });
}

async function setReady(db, body) {
  const me = await authenticated(db, body);
  if (!me || !me.last_seen) return error('Phiên chơi không hợp lệ.', 401);
  const room = await db.prepare(roomQuery).bind(me.room_code).first();
  if (room.started_at) return error('Trận đấu đã bắt đầu.');
  const ready = body.ready ? 1 : 0;
  await db.prepare('UPDATE players SET ready = ?, last_seen = ? WHERE id = ?').bind(ready, now(), me.id).run();
  return json({ ready: Boolean(ready) });
}

async function startRoom(db, body) {
  const me = await authenticated(db, body);
  if (!me || !me.last_seen) return error('Phiên chơi không hợp lệ.', 401);
  const room = await db.prepare(roomQuery).bind(me.room_code).first();
  if (!room || room.host_id !== me.id) return error('Chỉ chủ phòng được bắt đầu trận.');
  if (room.started_at) return error('Trận đấu đã bắt đầu.');
  const t = now(), cutoff = t - 12000;
  const players = await db.prepare('SELECT team, ready FROM players WHERE room_code = ? AND last_seen > ?').bind(room.code, cutoff).all();
  const active = players.results || [];
  if (active.length < 2) return error('Cần ít nhất 2 người để bắt đầu.');
  if (active.some(player => !player.ready)) return error('Hãy chờ tất cả người chơi bấm Sẵn sàng.');
  const result = await db.prepare('UPDATE rooms SET started_at = ? WHERE code = ? AND host_id = ? AND started_at IS NULL AND (SELECT COUNT(*) FROM players WHERE room_code = ? AND last_seen > ?) >= 2 AND NOT EXISTS (SELECT 1 FROM players WHERE room_code = ? AND last_seen > ? AND ready = 0)').bind(t, room.code, me.id, room.code, cutoff, room.code, cutoff).run();
  if (!result.meta?.changes) return error('Danh sách sẵn sàng đã thay đổi. Hãy thử lại.');
  return json({ startedAt: t });
}

async function leaveRoom(db, body) {
  const me = await authenticated(db, body);
  if (!me) return json({ left: true });
  const t = now();
  await db.prepare('UPDATE players SET last_seen = 0, ready = 0 WHERE id = ?').bind(me.id).run();
  await db.prepare('UPDATE rooms SET host_id = (SELECT id FROM players WHERE room_code = ? AND id != ? AND last_seen > ? ORDER BY rowid LIMIT 1) WHERE code = ? AND host_id = ? AND started_at IS NULL').bind(me.room_code, me.id, t - 12000, me.room_code, me.id).run();
  return json({ left: true });
}

const flagAt = (room, team) => ({
  x: room[`${team}_flag_x`] ?? flagBases[team].x,
  z: room[`${team}_flag_z`] ?? flagBases[team].z,
  carrierId: room[`${team}_flag_carrier`] || null,
  home: !room[`${team}_flag_carrier`] && room[`${team}_flag_x`] == null,
});
const flagsForClient = room => ({ blue: flagAt(room, 'blue'), red: flagAt(room, 'red') });
async function dropCarriedFlag(db, roomCode, playerId, x, z, time) {
  for (const team of ['blue', 'red']) {
    await db.prepare(`UPDATE rooms SET ${team}_flag_carrier = NULL, ${team}_flag_x = ?, ${team}_flag_z = ?, ${team}_flag_dropped_at = ? WHERE code = ? AND ${team}_flag_carrier = ?`).bind(x, z, time, roomCode, playerId).run();
  }
}
async function processFlags(db, me, room, time) {
  if (room.mode !== 'ctf') return room;
  let flagsChanged = false;
  for (const team of ['blue', 'red']) {
    const carrierId = room[`${team}_flag_carrier`];
    if (carrierId) {
      const carrier = carrierId === me.id ? me : await db.prepare('SELECT x, z, alive, last_seen FROM players WHERE id = ? AND room_code = ?').bind(carrierId, room.code).first();
      if (!carrier || !carrier.alive || carrier.last_seen < time - 12000) {
        await dropCarriedFlag(db, room.code, carrierId, carrier?.x ?? flagBases[team].x, carrier?.z ?? flagBases[team].z, time);
        flagsChanged = true;
      }
    } else if (room[`${team}_flag_dropped_at`] && time - room[`${team}_flag_dropped_at`] >= 15000) {
      await db.prepare(`UPDATE rooms SET ${team}_flag_x = NULL, ${team}_flag_z = NULL, ${team}_flag_dropped_at = 0 WHERE code = ? AND ${team}_flag_carrier IS NULL AND ${team}_flag_dropped_at = ?`).bind(room.code, room[`${team}_flag_dropped_at`]).run();
      flagsChanged = true;
    }
  }
  if (flagsChanged) room = await db.prepare(roomQuery).bind(room.code).first();
  if (!me.alive || !room.started_at || time - room.started_at >= matchDuration || room.blue_score >= capturesToWin || room.red_score >= capturesToWin) return room;
  const own = me.team, enemy = own === 'blue' ? 'red' : 'blue';
  const ownFlag = flagAt(room, own), enemyFlag = flagAt(room, enemy);
  let touchedFlag = false;
  if (enemyFlag.carrierId === me.id && Math.hypot(me.x - flagBases[own].x, me.z - flagBases[own].z) < 3.3 && ownFlag.home) {
    await db.prepare(`UPDATE rooms SET ${own}_score = ${own}_score + 1, ${enemy}_flag_carrier = NULL, ${enemy}_flag_x = NULL, ${enemy}_flag_z = NULL, ${enemy}_flag_dropped_at = 0 WHERE code = ? AND ${enemy}_flag_carrier = ? AND ${own}_flag_carrier IS NULL AND ${own}_flag_x IS NULL`).bind(room.code, me.id).run();
    touchedFlag = true;
  } else if (!ownFlag.home && !ownFlag.carrierId && Math.hypot(me.x - ownFlag.x, me.z - ownFlag.z) < 2.5) {
    await db.prepare(`UPDATE rooms SET ${own}_flag_x = NULL, ${own}_flag_z = NULL, ${own}_flag_dropped_at = 0 WHERE code = ? AND ${own}_flag_carrier IS NULL AND ${own}_flag_x = ? AND ${own}_flag_z = ?`).bind(room.code, ownFlag.x, ownFlag.z).run();
    touchedFlag = true;
  } else if (!enemyFlag.carrierId && Math.hypot(me.x - enemyFlag.x, me.z - enemyFlag.z) < 2.5) {
    await db.prepare(`UPDATE rooms SET ${enemy}_flag_carrier = ?, ${enemy}_flag_x = NULL, ${enemy}_flag_z = NULL, ${enemy}_flag_dropped_at = 0 WHERE code = ? AND ${enemy}_flag_carrier IS NULL AND ${enemy}_flag_x IS ? AND ${enemy}_flag_z IS ?`).bind(me.id, room.code, room[`${enemy}_flag_x`], room[`${enemy}_flag_z`]).run();
    touchedFlag = true;
  }
  return touchedFlag ? db.prepare(roomQuery).bind(room.code).first() : room;
}

async function authenticated(db, body) {
  if (!body || !body.id || !body.token || !body.code) return null;
  return db.prepare(playerQuery).bind(body.id, String(body.code).toUpperCase(), body.token).first();
}

async function sync(db, body) {
  const me = await authenticated(db, body);
  if (!me || !me.last_seen) return error('Phiên chơi không hợp lệ.', 401);
  const t = now();
  let x = me.x, z = me.z, rot = me.rot, alive = me.alive, deadAt = me.dead_at, number = me.number, hidden = 0, respawned = false;
  if (!alive && t - deadAt >= respawnDuration) {
    alive = 1; deadAt = 0; respawned = true;
    const active = await db.prepare('SELECT team, x, z, number FROM players WHERE room_code = ? AND id != ? AND alive = 1 AND last_seen > ?').bind(me.room_code, me.id, t - 12000).all();
    number = uniqueNumber(active.results || []);
    ({x,z} = chooseSpawn(me.team, active.results || []));
  } else if (alive) {
    const nx = clamp(body.x, -46.5, 46.5), nz = clamp(body.z, -46.5, 46.5);
    const maxStep = Math.max(2.5, (t - me.last_seen) * .0115 + 1.5);
    if (Math.hypot(nx - me.x, nz - me.z) <= maxStep) { x = nx; z = nz; }
    rot = clamp(body.rot, -6.29, 6.29);
    hidden = body.hide && insideHouse(x,z) ? 1 : 0;
  }
  const update = await db.prepare('UPDATE players SET x = ?, z = ?, rot = ?, alive = ?, hidden = ?, dead_at = ?, number = ?, wrong_attempts = CASE WHEN ? THEN 0 ELSE wrong_attempts END, killer_id = CASE WHEN ? THEN NULL ELSE killer_id END, killer_name = CASE WHEN ? THEN NULL ELSE killer_name END, last_seen = ? WHERE id = ? AND alive = ? AND dead_at = ?').bind(x, z, rot, alive, hidden, deadAt, number, respawned ? 1 : 0, respawned ? 1 : 0, respawned ? 1 : 0, t, me.id, me.alive, me.dead_at).run();
  let room = await db.prepare(roomQuery).bind(me.room_code).first();
  const current = update.meta?.changes ? { ...me, x, z, rot, alive, hidden, dead_at: deadAt, number, last_seen: t } : await authenticated(db, body);
  room = await processFlags(db, current, room, t);
  const list = await db.prepare('SELECT id, name, team, ready, x, z, rot, number, alive, hidden, dead_at, wrong_attempts, killer_id, killer_name FROM players WHERE room_code = ? AND last_seen > ?').bind(me.room_code, t - 12000).all();
  if (!room.started_at && !(list.results || []).some(player => player.id === room.host_id)) {
    const nextHost = list.results?.[0]?.id || null;
    await db.prepare('UPDATE rooms SET host_id = ? WHERE code = ? AND host_id IS ? AND started_at IS NULL').bind(nextHost, room.code, room.host_id).run();
    room.host_id = nextHost;
  }
  const pickups = await db.prepare("SELECT item_id AS id, type, x, z, available_at AS availableAt FROM room_pickups WHERE room_code = ? AND type != 'camera'").bind(me.room_code).all();
  return json({ room: { code: room.code, mode: room.mode, hostId: room.host_id, blue: room.blue_score, red: room.red_score, flags: room.mode === 'ctf' ? flagsForClient(room) : null, startedAt: room.started_at, remaining: room.started_at ? Math.max(0, matchDuration - (t - room.started_at)) : matchDuration }, players: list.results || [], pickups: pickups.results || [], serverTime: t });
}

async function pickup(db, body) {
  const me = await authenticated(db, body);
  if (!me || !me.alive) return error('Bạn chưa thể nhặt vật phẩm.', 401);
  const room = await db.prepare(roomQuery).bind(me.room_code).first();
  if (!room.started_at) return error('Hãy chờ trận đấu bắt đầu.');
  const item = await db.prepare('SELECT item_id, type, x, z, available_at FROM room_pickups WHERE room_code = ? AND item_id = ?').bind(me.room_code, String(body.itemId || '')).first();
  if (item?.type === 'camera') return error('Máy ảnh không còn trong trò chơi.');
  if (!item || item.available_at > now()) return error('Vật phẩm chưa xuất hiện.');
  const t = now();
  const x = Number.isFinite(Number(body.x)) ? clamp(body.x, -46.5, 46.5) : me.x;
  const z = Number.isFinite(Number(body.z)) ? clamp(body.z, -46.5, 46.5) : me.z;
  const plausible = Math.hypot(x - me.x, z - me.z) <= Math.max(3.5, (t - me.last_seen) * .0115 + 2.5);
  if (!plausible || Math.hypot(x - item.x, z - item.z) > 2.8) return error('Hãy đi lại gần vật phẩm.');
  const result = await db.prepare('UPDATE room_pickups SET available_at = ? WHERE room_code = ? AND item_id = ? AND available_at <= ?').bind(t + 30000, me.room_code, item.item_id, t).run();
  if (!result.meta?.changes) return error('Vật phẩm vừa được người khác nhặt.');
  return json({ itemId: item.item_id, type: item.type, availableAt: t + 30000 });
}

async function attack(db, body) {
  const me = await authenticated(db, body);
  if (!me || !me.alive) return error('Bạn chưa thể tấn công.', 401);
  const number = Number(body.number);
  if (!Number.isInteger(number) || number < 100 || number > 999) return error('Nhập đúng ba chữ số trên trán.');
  const room = await db.prepare(roomQuery).bind(me.room_code).first();
  const goal = room.mode === 'ctf' ? capturesToWin : scoreToWin;
  if (!room.started_at || now() - room.started_at > matchDuration || room.blue_score >= goal || room.red_score >= goal) return error('Trận đấu chưa bắt đầu hoặc đã kết thúc.');
  const target = await db.prepare('SELECT id, team, number, x, z FROM players WHERE room_code = ? AND number = ? AND team != ? AND alive = 1 AND hidden = 0 AND last_seen > ? LIMIT 1').bind(me.room_code, number, me.team, now() - 12000).first();
  if (!target) {
    const hiddenTarget = await db.prepare('SELECT id FROM players WHERE room_code = ? AND number = ? AND team != ? AND alive = 1 AND hidden = 1 AND last_seen > ? LIMIT 1').bind(me.room_code, number, me.team, now() - 12000).first();
    if (hiddenTarget) return error('Đối thủ đang ẩn nấp. Hãy chờ họ lộ diện.');
    const enemy = await db.prepare('SELECT id FROM players WHERE room_code = ? AND team != ? AND alive = 1 AND last_seen > ? LIMIT 1').bind(me.room_code, me.team, now() - 12000).first();
    if (!enemy) return error('Chưa có đối thủ để đoán số.');
    const wrongAttempts = Math.min(3, me.wrong_attempts + 1);
    const selfEliminated = wrongAttempts >= 3;
    const result = await db.prepare('UPDATE players SET wrong_attempts = ?, alive = ?, dead_at = ?, killer_id = NULL, killer_name = ? WHERE id = ? AND alive = 1 AND wrong_attempts = ?').bind(wrongAttempts, selfEliminated ? 0 : 1, selfEliminated ? now() : me.dead_at, selfEliminated ? 'Tự nhập sai 3 lần' : null, me.id, me.wrong_attempts).run();
    if (!result.meta?.changes) return error('Trạng thái người chơi đã thay đổi. Hãy thử lại.');
    if (selfEliminated && room.mode === 'ctf') await dropCarriedFlag(db, me.room_code, me.id, me.x, me.z, now());
    return json({ error: selfEliminated ? 'Sai 3 lần! Bạn đã bị hạ và sẽ hồi sinh.' : `Sai số! Còn ${3 - wrongAttempts} lần thử.`, wrongAttempts, selfEliminated }, 400);
  }
  const result = await db.prepare('UPDATE players SET alive = 0, dead_at = ?, killer_id = ?, killer_name = ? WHERE id = ? AND alive = 1 AND number = ?').bind(now(), me.id, me.name, target.id, target.number).run();
  if (!result.meta?.changes) return error('Đối thủ đã bị hạ.');
  if (room.mode === 'ctf') await dropCarriedFlag(db, me.room_code, target.id, target.x, target.z, now());
  else {
    const scoreColumn = me.team === 'blue' ? 'blue_score' : 'red_score';
    await db.prepare(`UPDATE rooms SET ${scoreColumn} = ${scoreColumn} + 1 WHERE code = ?`).bind(me.room_code).run();
  }
  return json({ success: true, targetId: target.id, wrongAttempts: me.wrong_attempts, scoreAdded: room.mode !== 'ctf' });
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (path.startsWith('/api/')) {
      if (request.method === 'OPTIONS' && request.headers.get('origin') === vercelOrigin) return new Response(null, { status: 204, headers: { 'access-control-allow-origin': vercelOrigin, 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' } });
      if (request.method !== 'POST') return error('Chỉ hỗ trợ POST.', 405);
      if (!env.DB) return error('Máy chủ chưa sẵn sàng.', 503);
      let body;
      try { body = await request.json(); } catch { return error('Dữ liệu không hợp lệ.'); }
      try {
        if (path === '/api/create') return await createRoom(env.DB, body);
        if (path === '/api/join') return await joinRoom(env.DB, body);
        if (path === '/api/sync') return await sync(env.DB, body);
        if (path === '/api/ready') return await setReady(env.DB, body);
        if (path === '/api/start') return await startRoom(env.DB, body);
        if (path === '/api/leave') return await leaveRoom(env.DB, body);
        if (path === '/api/attack') return await attack(env.DB, body);
        if (path === '/api/pickup') return await pickup(env.DB, body);
        return error('Không tìm thấy API.', 404);
      } catch (cause) {
        console.error('game API', cause);
        return error('Máy chủ gặp lỗi. Vui lòng thử lại.', 500);
      }
    }
    const asset = ASSETS[path === '/' ? '/index.html' : path];
    if (!asset) return new Response('Not found', { status: 404 });
    asset.blob ||= new Blob(asset.body.map(part => Uint8Array.from(atob(part), c => c.charCodeAt(0))));
    return new Response(asset.blob, { headers: { 'content-type': asset.type, 'cache-control': ['/', '/index.html', '/game.js', '/style.css'].includes(path) ? 'no-cache' : 'public, max-age=3600' } });
  },
};
