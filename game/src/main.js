// Lantern Cove — a dawn fishing game. One canvas, no network, no library.
// Hold SPACE / mouse to charge a cast, release to throw the line. When the
// bobber dips and "!" appears, press to hook, then hold and release to reel
// while keeping the tension needle inside the green. A/D walks the pier,
// 1/2/3 picks bait, L opens the catch log, B the tackle shop, M mutes.

const W = 1280, H = 720, WATER_Y = 430;
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const params = new URLSearchParams(location.search);
const shot = params.get('shot');

const SPECIES = [
  { name: 'Ember Perch',    color: '#f08a3c', belly: '#ffd9a0', min: 0.3, max: 1.4, value: 6,  rarity: 30, fight: 0.30 },
  { name: 'Silver Dace',    color: '#b9c9d6', belly: '#eef6fb', min: 0.2, max: 0.9, value: 5,  rarity: 26, fight: 0.24 },
  { name: 'Moss Carp',      color: '#7d9b4e', belly: '#d8e6b0', min: 0.8, max: 3.6, value: 14, rarity: 18, fight: 0.48 },
  { name: 'Lantern Koi',    color: '#e8573a', belly: '#fff1d6', min: 0.6, max: 2.8, value: 26, rarity: 10, fight: 0.55 },
  { name: 'Dusk Eel',       color: '#4c5f8a', belly: '#a9bde0', min: 0.7, max: 3.2, value: 30, rarity: 7,  fight: 0.66 },
  { name: 'Moon Trout',     color: '#8fb8c9', belly: '#f4fbff', min: 0.9, max: 4.2, value: 44, rarity: 5,  fight: 0.72 },
  { name: 'Old Lanternfish',color: '#d9a441', belly: '#ffe9b0', min: 2.0, max: 7.5, value: 90, rarity: 3,  fight: 0.88 },
  { name: 'Boot',           color: '#6b4a2f', belly: '#8a6544', min: 0.5, max: 0.5, value: 1,  rarity: 4,  fight: 0.12 },
];
const BAITS = [
  { name: 'Worm', cost: 0, luck: 0 },
  { name: 'Glow grub', cost: 15, luck: 8 },
  { name: 'Moon shrimp', cost: 40, luck: 18 },
];
const UPGRADES = [
  { id: 'rod',  name: 'Willow rod',   desc: 'Wider green tension zone', cost: 60 },
  { id: 'reel', name: 'Brass reel',   desc: 'Reel 35% faster',          cost: 80 },
  { id: 'lamp', name: 'Bright lantern', desc: 'Rare fish bite sooner',  cost: 50 },
];

const state = {
  mode: 'title', t: 0, dayLeft: 180, coins: 24, catches: 0, earned: 0,
  log: new Map(), bait: 0, owned: new Set(), muted: false,
  anglerX: 300, aimX: 820, power: 0, charging: false,
  bobber: null, biteIn: 0, biteWindow: 0, fish: null,
  tension: 0.45, progress: 0, holding: false, message: '', messageT: 0,
  card: null, panel: null, splashes: [], ripples: [], shadows: [],
};
for (let i = 0; i < 9; i++) state.shadows.push({
  x: 480 + Math.random() * 740, y: WATER_Y + 50 + Math.random() * 190,
  v: (Math.random() < 0.5 ? -1 : 1) * (12 + Math.random() * 26), s: 0.6 + Math.random() * 0.9,
});

let audio = null;
function beep(freq, dur = 0.12, type = 'sine', gain = 0.05) {
  if (state.muted) return;
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    const o = audio.createOscillator(), g = audio.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(gain, audio.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + dur);
    o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + dur);
  } catch { /* sound is optional */ }
}
function say(text) { state.message = text; state.messageT = 3.2; statusEl.textContent = text; }
function rodTip() { return { x: state.anglerX + 118, y: 318 }; }

function pickSpecies() {
  const luck = BAITS[state.bait].luck + (state.owned.has('lamp') ? 6 : 0);
  let total = 0;
  const weights = SPECIES.map((s, i) => {
    const w = s.rarity + (i >= 3 ? luck * (i - 2) * 0.35 : 0);
    total += w; return w;
  });
  let roll = Math.random() * total;
  for (let i = 0; i < SPECIES.length; i++) { roll -= weights[i]; if (roll <= 0) return SPECIES[i]; }
  return SPECIES[0];
}

function cast() {
  const reach = 260 + state.power * 560;
  const x = Math.min(1220, rodTip().x + reach * 0.72 + (state.aimX - 820) * 0.18);
  state.bobber = { x, y: WATER_Y + 26 + state.power * 60, fly: 0, fromX: rodTip().x, fromY: rodTip().y };
  state.mode = 'flying'; state.power = 0;
  beep(520, 0.15, 'sine', 0.03);
}
function landBobber() {
  state.mode = 'waiting';
  state.biteIn = Math.max(1.2, 4.5 - Math.random() * 3 - (state.owned.has('lamp') ? 0.8 : 0));
  splash(state.bobber.x, state.bobber.y, 10);
  say('The bobber settles. Watch for the dip…');
}
function hook() {
  const sp = pickSpecies();
  const weight = +(sp.min + Math.random() * (sp.max - sp.min)).toFixed(1);
  state.fish = { sp, weight, value: Math.round(sp.value * (0.7 + weight / Math.max(sp.max, 0.1))), x: state.bobber.x, y: state.bobber.y + 26, jump: 0 };
  state.mode = 'reeling'; state.progress = 0.12; state.tension = 0.45;
  splash(state.fish.x, WATER_Y + 18, 22); beep(880, 0.18, 'triangle', 0.06);
  say(`Hooked something ${weight >= 2 ? 'heavy' : 'lively'}! Hold to reel, ease off in the red.`);
}
function landFish() {
  const f = state.fish;
  state.catches++; state.coins += f.value; state.earned += f.value;
  const row = state.log.get(f.sp.name) || { count: 0, best: 0, coins: 0, color: f.sp.color };
  row.count++; row.best = Math.max(row.best, f.weight); row.coins += f.value;
  state.log.set(f.sp.name, row);
  state.card = { ...f, t: 0 }; state.mode = 'caught'; state.fish = null; state.bobber = null;
  beep(660, 0.14, 'triangle', 0.06); setTimeout(() => beep(990, 0.2, 'triangle', 0.06), 130);
  say(`Caught a ${f.sp.name}, ${f.weight} kg — sold for ${f.value} coins. Catch #${state.catches}.`);
}
function loseFish(why) {
  state.mode = 'idle'; state.fish = null; state.bobber = null;
  beep(220, 0.25, 'sawtooth', 0.04); say(why);
}
function splash(x, y, n) {
  for (let i = 0; i < n; i++) state.splashes.push({
    x, y, vx: (Math.random() - 0.5) * 150, vy: -40 - Math.random() * 130, life: 0.7,
  });
  state.ripples.push({ x, y: y + 4, r: 6, life: 1.4 });
}

function press() {
  if (state.panel) { state.panel = null; return; }
  if (state.mode === 'title' || state.mode === 'dayover') { resetDay(); return; }
  if (state.mode === 'caught') { state.mode = 'idle'; state.card = null; return; }
  if (state.mode === 'idle') { state.charging = true; state.power = 0; }
  else if (state.mode === 'waiting' && state.biteWindow > 0) hook();
  else if (state.mode === 'waiting') { loseFish('Too soon — you yanked the bait away. Cast again.'); }
  else if (state.mode === 'reeling') state.holding = true;
}
function release() {
  if (state.charging && state.mode === 'idle') { state.charging = false; cast(); }
  state.holding = false;
}
function resetDay() {
  state.mode = 'idle'; state.dayLeft = 180; state.catches = 0; state.earned = 0;
  state.log.clear(); state.card = null; state.bobber = null; state.fish = null;
  say('Dawn at Lantern Cove. Hold to charge your cast.');
}

const keys = new Set();
addEventListener('keydown', (e) => {
  if (e.repeat) return;
  const k = e.key.toLowerCase(); keys.add(k);
  if (k === ' ' || k === 'enter') { e.preventDefault(); press(); }
  if (k === 'l') state.panel = state.panel === 'log' ? null : 'log';
  if (k === 'b') state.panel = state.panel === 'shop' ? null : 'shop';
  if (k === 'm') { state.muted = !state.muted; say(state.muted ? 'Sound off.' : 'Sound on.'); }
  if (['1', '2', '3'].includes(k)) {
    const i = Number(k) - 1;
    if (state.coins >= BAITS[i].cost) { state.coins -= BAITS[i].cost; state.bait = i; say(`Bait: ${BAITS[i].name}.`); }
    else say(`Not enough coins for ${BAITS[i].name} (${BAITS[i].cost}).`);
  }
  if (state.panel === 'shop' && ['4', '5', '6'].includes(k)) {
    const up = UPGRADES[Number(k) - 4];
    if (up && !state.owned.has(up.id) && state.coins >= up.cost) {
      state.coins -= up.cost; state.owned.add(up.id); say(`Bought: ${up.name}.`); beep(740, 0.15, 'triangle');
    }
  }
});
addEventListener('keyup', (e) => {
  const k = e.key.toLowerCase(); keys.delete(k);
  if (k === ' ' || k === 'enter') release();
});
canvas.addEventListener('pointermove', (e) => {
  const r = canvas.getBoundingClientRect();
  state.aimX = (e.clientX - r.left) / r.width * W;
});
canvas.addEventListener('pointerdown', () => press());
addEventListener('pointerup', () => release());

function update(dt) {
  state.t += dt;
  if (state.messageT > 0) state.messageT -= dt;
  for (const s of state.shadows) {
    s.x += s.v * dt;
    if (s.x < 450 || s.x > 1240) s.v *= -1;
    s.y += Math.sin(state.t * 1.3 + s.x * 0.01) * 4 * dt;
  }
  state.splashes = state.splashes.filter((p) => (p.life -= dt) > 0);
  for (const p of state.splashes) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 420 * dt; }
  state.ripples = state.ripples.filter((r) => (r.life -= dt) > 0);
  for (const r of state.ripples) r.r += 42 * dt;
  if (keys.has('a') || keys.has('arrowleft')) state.anglerX = Math.max(190, state.anglerX - 150 * dt);
  if (keys.has('d') || keys.has('arrowright')) state.anglerX = Math.min(430, state.anglerX + 150 * dt);
  if (!['title', 'dayover'].includes(state.mode) && !state.panel) {
    state.dayLeft -= dt;
    if (state.dayLeft <= 0) { state.dayLeft = 0; state.mode = 'dayover'; state.panel = 'log'; say('Dusk. The lanterns come on — here is what the day was worth.'); }
  }
  if (state.charging) state.power = Math.min(1, state.power + dt * 0.85);
  if (state.mode === 'flying' && state.bobber) {
    state.bobber.fly += dt * 1.7;
    if (state.bobber.fly >= 1) landBobber();
  }
  if (state.mode === 'waiting') {
    if (state.biteWindow > 0) {
      state.biteWindow -= dt;
      if (state.biteWindow <= 0) loseFish('It nibbled and left. Cast again.');
    } else {
      state.biteIn -= dt;
      if (state.biteIn <= 0) { state.biteWindow = 0.85; splash(state.bobber.x, state.bobber.y, 14); beep(1180, 0.12, 'square', 0.04); say('!  Bite — press now!'); }
    }
  }
  if (state.mode === 'reeling' && state.fish) {
    const fight = state.fish.sp.fight;
    const surge = Math.max(0, Math.sin(state.t * 2.4)) * fight;
    state.tension += ((state.holding ? 0.55 : -0.5) + surge * 0.55) * dt;
    state.tension = Math.max(0, Math.min(1.15, state.tension));
    const zone = state.owned.has('rod') ? [0.3, 0.78] : [0.38, 0.72];
    if (state.holding && state.tension >= zone[0] && state.tension <= zone[1])
      state.progress += dt * 0.16 * (state.owned.has('reel') ? 1.35 : 1);
    else if (!state.holding) state.progress -= dt * 0.045;
    state.fish.x += (state.anglerX + 210 - state.fish.x) * state.progress * dt * 1.4;
    state.fish.jump = Math.max(0, Math.sin(state.t * 5)) * (state.tension > 0.6 ? 46 : 14);
    if (Math.random() < dt * 6) splash(state.fish.x, WATER_Y + 16, 5);
    if (state.tension >= 1.12) loseFish('Snap! The line broke in the red.');
    else if (state.progress >= 1) landFish();
    else if (state.progress <= -0.05) loseFish('It shook the hook and slipped away.');
  }
  if (state.card) state.card.t += dt;
}

function rr(x, y, w, h, r, fill) {
  ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fillStyle = fill; ctx.fill();
}
function text(str, x, y, size, color = '#fff8ea', align = 'left', weight = 700) {
  ctx.font = `${weight} ${size}px system-ui, sans-serif`;
  ctx.textAlign = align; ctx.fillStyle = color; ctx.fillText(str, x, y);
}
function drawFish(x, y, s, sp, flip = 1, angle = 0) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(angle); ctx.scale(flip * s, s);
  ctx.fillStyle = sp.color;
  ctx.beginPath(); ctx.ellipse(0, 0, 46, 19, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.moveTo(-40, 0); ctx.lineTo(-68, -24); ctx.lineTo(-68, 24); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(-6, -16); ctx.lineTo(10, -34); ctx.lineTo(22, -14); ctx.closePath(); ctx.fill();
  ctx.fillStyle = sp.belly;
  ctx.beginPath(); ctx.ellipse(6, 8, 34, 10, 0, 0, Math.PI); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.55)';
  for (const dx of [-18, 2, 20]) { ctx.beginPath(); ctx.ellipse(dx, -2, 5, 13, 0.3, 0, Math.PI * 2); ctx.fill(); }
  ctx.fillStyle = '#17242e'; ctx.beginPath(); ctx.arc(32, -5, 4.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(33.5, -6.5, 1.6, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}
function drawScene() {
  const sky = ctx.createLinearGradient(0, 0, 0, WATER_Y);
  sky.addColorStop(0, '#2c4a72'); sky.addColorStop(0.55, '#c96f4a'); sky.addColorStop(1, '#f7c873');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, W, WATER_Y);
  // sun and clouds
  const sun = ctx.createRadialGradient(1010, 330, 8, 1010, 330, 150);
  sun.addColorStop(0, 'rgba(255,236,170,.95)'); sun.addColorStop(1, 'rgba(255,190,90,0)');
  ctx.fillStyle = sun; ctx.fillRect(830, 160, 380, 280);
  ctx.fillStyle = '#ffe9ad'; ctx.beginPath(); ctx.arc(1010, 332, 42, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,214,170,.75)';
  for (const [x, y, s] of [[180, 92, 1], [520, 66, 0.8], [830, 120, 1.15], [1130, 76, 0.7]]) {
    ctx.beginPath();
    ctx.ellipse(x, y, 74 * s, 20 * s, 0, 0, Math.PI * 2);
    ctx.ellipse(x + 48 * s, y + 6 * s, 56 * s, 16 * s, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // mountains and far shore
  ctx.fillStyle = '#43597a';
  ctx.beginPath(); ctx.moveTo(0, WATER_Y);
  for (const [x, y] of [[0, 350], [150, 250], [300, 340], [470, 225], [650, 345], [820, 265], [990, 350], [1140, 280], [1280, 355], [1280, WATER_Y]]) ctx.lineTo(x, y);
  ctx.fill();
  ctx.fillStyle = '#2e4a52'; ctx.fillRect(0, WATER_Y - 16, W, 18);
  // water
  const water = ctx.createLinearGradient(0, WATER_Y, 0, H);
  water.addColorStop(0, '#e9a45c'); water.addColorStop(0.18, '#3d7d8c'); water.addColorStop(1, '#123a4d');
  ctx.fillStyle = water; ctx.fillRect(0, WATER_Y, W, H - WATER_Y);
  ctx.strokeStyle = 'rgba(255,225,160,.5)'; ctx.lineWidth = 3;
  for (let i = 0; i < 26; i++) {
    const y = WATER_Y + 14 + i * 11, x = 900 + Math.sin(state.t * 1.6 + i) * 34 - i * 3;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 130 - i * 2, y); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(210,240,245,.28)'; ctx.lineWidth = 2;
  for (let i = 0; i < 34; i++) {
    const x = (i * 173 + Math.sin(state.t + i) * 14) % W, y = WATER_Y + 24 + (i * 37) % 240;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + 22, y - 5, x + 46, y); ctx.stroke();
  }
  // fish shadows under the surface
  for (const s of state.shadows) {
    ctx.save(); ctx.globalAlpha = 0.34;
    drawFish(s.x, s.y, s.s, { color: '#0d2f42', belly: '#0d2f42' }, s.v > 0 ? 1 : -1);
    ctx.restore();
  }
  // reeds
  ctx.strokeStyle = '#2f6b4f'; ctx.lineWidth = 5; ctx.lineCap = 'round';
  for (let i = 0; i < 22; i++) {
    const x = 1160 + i * 6, sway = Math.sin(state.t * 1.4 + i) * 7;
    ctx.beginPath(); ctx.moveTo(x, H); ctx.quadraticCurveTo(x + sway, 600, x + sway * 1.6, 520 + (i % 5) * 16); ctx.stroke();
  }
  drawPierAndAngler();
  for (const r of state.ripples) {
    ctx.strokeStyle = `rgba(230,250,255,${Math.max(0, r.life * 0.5)})`; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(r.x, r.y, r.r, r.r * 0.28, 0, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.fillStyle = '#eafcff';
  for (const p of state.splashes) { ctx.beginPath(); ctx.arc(p.x, p.y, 3, 0, Math.PI * 2); ctx.fill(); }
}
function drawPierAndAngler() {
  // pier planks and posts
  ctx.fillStyle = '#6d4a2e'; ctx.fillRect(0, 452, 560, 22);
  ctx.fillStyle = '#7d5736';
  for (let x = 8; x < 550; x += 54) ctx.fillRect(x, 452, 46, 22);
  ctx.fillStyle = '#4e3420';
  for (const x of [60, 230, 400, 525]) ctx.fillRect(x, 470, 20, 150);
  // lantern post + glowing lantern
  ctx.fillStyle = '#3c2a1c'; ctx.fillRect(112, 300, 10, 154); ctx.fillRect(112, 300, 64, 9);
  const glow = ctx.createRadialGradient(168, 338, 4, 168, 338, 78);
  glow.addColorStop(0, 'rgba(255,205,110,.9)'); glow.addColorStop(1, 'rgba(255,180,80,0)');
  ctx.fillStyle = glow; ctx.fillRect(84, 254, 170, 170);
  rr(152, 316, 32, 44, 8, '#f7b955'); ctx.strokeStyle = '#5a3a20'; ctx.lineWidth = 3; ctx.strokeRect(152, 316, 32, 44);
  // bucket with caught fish tails
  ctx.fillStyle = '#31566b'; ctx.beginPath();
  ctx.moveTo(468, 414); ctx.lineTo(528, 414); ctx.lineTo(518, 454); ctx.lineTo(478, 454); ctx.closePath(); ctx.fill();
  if (state.catches > 0) drawFish(498, 408, 0.42, SPECIES[state.catches % SPECIES.length], 1, -0.7);
  // angler: legs, coat, head, straw hat, arms to the rod
  const x = state.anglerX, bob = Math.sin(state.t * 2) * 2;
  ctx.strokeStyle = '#26313d'; ctx.lineWidth = 15; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x, 402); ctx.lineTo(x - 18, 452); ctx.moveTo(x, 402); ctx.lineTo(x + 26, 452); ctx.stroke();
  ctx.fillStyle = '#b94f36'; ctx.beginPath();
  ctx.moveTo(x - 27, 452); ctx.lineTo(x - 20, 338 + bob); ctx.lineTo(x + 24, 338 + bob); ctx.lineTo(x + 32, 452); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#f2c49b'; ctx.beginPath(); ctx.arc(x + 2, 316 + bob, 21, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#e8c268'; ctx.beginPath(); ctx.ellipse(x + 2, 302 + bob, 40, 10, -0.08, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(x + 2, 294 + bob, 22, 13, 0, Math.PI, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#a8432f'; ctx.lineWidth = 13;
  ctx.beginPath(); ctx.moveTo(x + 14, 356 + bob); ctx.lineTo(x + 66, 372 + bob); ctx.stroke();
  // rod, bent by tension / charge
  const bend = state.mode === 'reeling' ? state.tension * 54 : state.charging ? state.power * 34 : 8;
  const tip = rodTip();
  ctx.strokeStyle = '#4a3220'; ctx.lineWidth = 6;
  ctx.beginPath(); ctx.moveTo(x + 52, 382 + bob);
  ctx.quadraticCurveTo(x + 128, 330 - bend * 0.4, tip.x, tip.y + bend * 0.35); ctx.stroke();
  drawLine(tip.x, tip.y + bend * 0.35);
}
function drawLine(tipX, tipY) {
  ctx.strokeStyle = 'rgba(255,250,235,.92)'; ctx.lineWidth = 2;
  let end = null;
  if (state.mode === 'flying' && state.bobber) {
    const f = state.bobber.fly;
    end = { x: state.bobber.fromX + (state.bobber.x - state.bobber.fromX) * f,
            y: state.bobber.fromY + (state.bobber.y - state.bobber.fromY) * f - Math.sin(f * Math.PI) * 150 };
  } else if (state.bobber && ['waiting'].includes(state.mode)) {
    const dip = state.biteWindow > 0 ? 14 : Math.sin(state.t * 3) * 3;
    end = { x: state.bobber.x, y: state.bobber.y + dip };
  } else if (state.mode === 'reeling' && state.fish) {
    end = { x: state.fish.x + 34, y: WATER_Y + 8 - state.fish.jump };
  } else if (state.mode === 'caught' && state.card) {
    end = { x: state.anglerX + 190, y: 300 };
  }
  if (!end) return;
  ctx.beginPath(); ctx.moveTo(tipX, tipY);
  ctx.quadraticCurveTo((tipX + end.x) / 2, Math.min(tipY, end.y) + 46, end.x, end.y); ctx.stroke();
  if (state.mode === 'waiting' || state.mode === 'flying') {
    ctx.fillStyle = '#e8573a'; ctx.beginPath(); ctx.arc(end.x, end.y, 9, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff8ea'; ctx.beginPath(); ctx.arc(end.x, end.y - 4, 5, 0, Math.PI * 2); ctx.fill();
    if (state.biteWindow > 0) text('!', end.x, end.y - 34, 54, '#ffe066', 'center', 900);
  }
  if (state.mode === 'reeling' && state.fish)
    drawFish(state.fish.x, WATER_Y + 16 - state.fish.jump, 0.85 + state.fish.weight * 0.08,
      state.fish.sp, -1, -0.45 - state.fish.jump * 0.004);
  if (state.mode === 'caught' && state.card)
    drawFish(end.x + 24, end.y + 22, 1.05, state.card.sp, 1, 0.25);
}
function drawHud() {
  rr(22, 18, 1236, 58, 16, 'rgba(13,36,54,.82)');
  text('LANTERN COVE', 44, 56, 27, '#ffd98a');
  const mins = Math.floor(state.dayLeft / 60), secs = String(Math.floor(state.dayLeft % 60)).padStart(2, '0');
  text(`Day left ${mins}:${secs}`, 330, 56, 24);
  text(`Coins ${state.coins}`, 545, 56, 24, '#ffe9a8');
  text(`Catches ${state.catches}`, 720, 56, 24);
  text(`Earned ${state.earned}`, 905, 56, 24, '#bfe8c9');
  text(`Bait: ${BAITS[state.bait].name}`, 1246, 56, 20, '#cfe8f5', 'right');
  if (state.charging) {
    rr(440, 640, 400, 26, 13, 'rgba(13,36,54,.8)');
    rr(446, 646, 388 * state.power, 14, 7, state.power > 0.85 ? '#e8573a' : '#f7b955');
    text('CAST POWER', 640, 632, 19, '#fff8ea', 'center');
  }
  if (state.mode === 'reeling') {
    const zone = state.owned.has('rod') ? [0.3, 0.78] : [0.38, 0.72];
    rr(340, 628, 600, 34, 17, 'rgba(13,36,54,.86)');
    rr(340 + 600 * zone[0], 634, 600 * (zone[1] - zone[0]), 22, 11, '#58b368');
    rr(340 + 600 * 0.88, 634, 600 * 0.12, 22, 11, '#d94f3d');
    const nx = 340 + 600 * Math.min(1, state.tension);
    ctx.fillStyle = '#fff8ea'; ctx.fillRect(nx - 4, 622, 8, 46);
    text('TENSION — hold to reel, keep the needle in the green', 640, 616, 21, '#fff8ea', 'center');
    rr(340, 676, 600, 16, 8, 'rgba(13,36,54,.8)');
    rr(344, 680, 592 * Math.max(0, Math.min(1, state.progress)), 8, 4, '#7fd4e8');
  }
  if (state.messageT > 0 && state.message) {
    ctx.font = '700 24px system-ui, sans-serif';
    const w = ctx.measureText(state.message).width + 44;
    rr((W - w) / 2, 92, w, 44, 14, 'rgba(13,36,54,.85)');
    text(state.message, W / 2, 122, 24, '#fff8ea', 'center');
  }
  text('Hold SPACE/click: cast & reel   A/D: walk pier   1-3: bait   L: log   B: shop   M: mute',
    W / 2, 706, 18, 'rgba(255,248,234,.88)', 'center', 600);
}
function drawCard() {
  if (state.mode !== 'caught' || !state.card) return;
  const c = state.card;
  rr(742, 150, 430, 300, 22, 'rgba(255,248,234,.96)');
  text('CAUGHT!', 957, 202, 34, '#b94f36', 'center', 900);
  drawFish(957, 272, 1.35, c.sp, 1, 0);
  text(c.sp.name, 957, 352, 34, '#21313d', 'center', 900);
  text(`${c.weight} kg   •   sold for ${c.value} coins`, 957, 392, 25, '#47606e', 'center');
  text(`Catch #${state.catches} of the day — press SPACE to cast again`, 957, 428, 19, '#7a8b94', 'center', 600);
}
function drawPanel() {
  if (!state.panel) return;
  rr(300, 118, 680, 500, 24, 'rgba(16,42,60,.96)');
  ctx.strokeStyle = '#f7b955'; ctx.lineWidth = 3; ctx.strokeRect(300, 118, 680, 500);
  if (state.panel === 'log') {
    text(state.mode === 'dayover' ? 'THE DAY AT LANTERN COVE' : 'CATCH LOG', 640, 172, 34, '#ffd98a', 'center', 900);
    text(`${state.catches} catches   •   ${state.earned} coins earned   •   ${state.coins} coins in pocket`,
      640, 212, 23, '#eaf6fb', 'center');
    let y = 262;
    if (state.log.size === 0) text('Nothing yet — the cove is waiting.', 640, y, 24, '#cfe8f5', 'center');
    for (const [name, row] of [...state.log.entries()].sort((a, b) => b[1].coins - a[1].coins)) {
      ctx.fillStyle = row.color; ctx.beginPath(); ctx.arc(372, y - 8, 11, 0, Math.PI * 2); ctx.fill();
      text(name, 400, y, 25);
      text(`×${row.count}`, 700, y, 25, '#cfe8f5');
      text(`best ${row.best} kg`, 790, y, 23, '#cfe8f5');
      text(`${row.coins} coins`, 940, y, 25, '#ffe9a8', 'right');
      y += 46;
    }
    text(state.mode === 'dayover' ? 'Press SPACE for a new dawn' : 'Press L or SPACE to close', 640, 588, 20, '#9fc3d4', 'center', 600);
  } else {
    text('TACKLE SHOP', 640, 172, 34, '#ffd98a', 'center', 900);
    text(`Coins in pocket: ${state.coins}   •   earned today: ${state.earned}`, 640, 212, 23, '#eaf6fb', 'center');
    let y = 272;
    BAITS.forEach((b, i) => {
      text(`${i + 1}. ${b.name}${state.bait === i ? '  (on the hook)' : ''}`, 370, y, 26, state.bait === i ? '#ffe9a8' : '#fff8ea');
      text(b.cost ? `${b.cost} coins` : 'free', 920, y, 24, '#bfe8c9', 'right'); y += 48;
    });
    y += 14;
    UPGRADES.forEach((u, i) => {
      const has = state.owned.has(u.id);
      text(`${i + 4}. ${u.name}${has ? '  (owned)' : ''}`, 370, y, 26, has ? '#9fc3d4' : '#fff8ea');
      text(u.desc, 370, y + 28, 19, '#9fc3d4', 'left', 600);
      text(has ? '—' : `${u.cost} coins`, 920, y, 24, '#bfe8c9', 'right'); y += 68;
    });
    text('Press a number to buy   •   B or SPACE to close', 640, 588, 20, '#9fc3d4', 'center', 600);
  }
}
function drawTitle() {
  if (state.mode !== 'title' && state.mode !== 'dayover') return;
  if (state.mode === 'dayover') return;
  rr(330, 128, 620, 330, 26, 'rgba(13,36,54,.88)');
  text('LANTERN COVE', 640, 208, 58, '#ffd98a', 'center', 900);
  text('One dawn. One pier. Every fish has a price.', 640, 252, 25, '#eaf6fb', 'center', 600);
  text('Hold SPACE to charge your cast, release to throw.', 640, 308, 23, '#fff8ea', 'center');
  text('Press the instant the bobber dips, then reel', 640, 344, 23, '#fff8ea', 'center');
  text('keeping the tension needle in the green.', 640, 380, 23, '#fff8ea', 'center');
  text('Press SPACE to start the day', 640, 428, 27, '#7fd4e8', 'center', 900);
}
function draw() {
  ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
  drawScene(); drawHud(); drawCard(); drawPanel(); drawTitle();
}
function resize() {
  const scale = Math.min(innerWidth / W, innerHeight / H);
  canvas.width = Math.round(W * scale); canvas.height = Math.round(H * scale);
  canvas.style.width = canvas.width + 'px'; canvas.style.height = canvas.height + 'px';
  canvas.style.left = ((innerWidth - canvas.width) / 2) + 'px';
  canvas.style.top = ((innerHeight - canvas.height) / 2) + 'px';
  canvas.style.position = 'fixed';
}
addEventListener('resize', resize); resize();

// Deterministic scenes for screenshots (?shot=cover|reel|caught|shop).
function setupShot(name) {
  state.coins = 137; state.catches = 6; state.earned = 118; state.dayLeft = 96; state.bait = 1;
  state.log.set('Ember Perch', { count: 3, best: 1.2, coins: 24, color: '#f08a3c' });
  state.log.set('Moss Carp', { count: 2, best: 2.9, coins: 38, color: '#7d9b4e' });
  state.log.set('Lantern Koi', { count: 1, best: 2.1, coins: 56, color: '#e8573a' });
  if (name === 'cover') {
    state.mode = 'waiting'; state.bobber = { x: 880, y: WATER_Y + 62 }; state.biteWindow = 0.5;
    say('!  Bite — press now!');
  } else if (name === 'reel') {
    state.mode = 'reeling'; state.tension = 0.58; state.progress = 0.55; state.holding = true;
    state.fish = { sp: SPECIES[3], weight: 2.1, value: 56, x: 760, y: WATER_Y + 20, jump: 42 };
    state.bobber = { x: 760, y: WATER_Y + 40 };
    say('Lantern Koi on the line — keep the needle in the green!');
  } else if (name === 'caught') {
    state.mode = 'caught'; state.catches = 7; state.earned = 174; state.coins = 193;
    state.log.set('Lantern Koi', { count: 2, best: 2.1, coins: 112, color: '#e8573a' });
    state.card = { sp: SPECIES[3], weight: 2.1, value: 56, t: 0 };
    say('Caught a Lantern Koi, 2.1 kg — sold for 56 coins. Catch #7.');
  } else if (name === 'shop') {
    state.mode = 'idle'; state.panel = 'shop'; state.owned.add('rod');
    state.bobber = null; say('The day so far: 6 catches, 118 coins earned.');
  }
}
if (shot) setupShot(shot);

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (!shot) update(dt); else state.t += dt;
  draw();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
