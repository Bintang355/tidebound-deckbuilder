'use strict';
/* Tidebound — The Drowned Atlas
   A roguelike deckbuilder: chart a flooded trench-cathedral, one breath at a time.
   Original game written for the make.fun roguelike deckbuilder bounty.
   Static files only, no network, keyboard + mouse. */

const $ = (s, r) => (r || document).querySelector(s);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const params = new URLSearchParams(location.search);

/* ---------------- seeded RNG ---------------- */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
let rng = mulberry32(1);
const ri = (a, b) => a + Math.floor(rng() * (b - a + 1));      // inclusive int
const pick = (arr) => arr[Math.floor(rng() * arr.length)];
function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
const sample = (arr, n) => shuffle(arr.slice()).slice(0, n);

/* ---------------- sound (WebAudio, no assets) ---------------- */
let audioCtx = null, soundOn = true;
function tone(freq, dur, type, vol, slideTo) {
  if (!soundOn) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = type || 'sine'; o.frequency.value = freq;
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, audioCtx.currentTime + dur);
    g.gain.setValueAtTime(vol || 0.08, audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + dur);
    o.connect(g).connect(audioCtx.destination);
    o.start(); o.stop(audioCtx.currentTime + dur);
  } catch (e) { /* audio is decoration only */ }
}
const sfx = {
  card: () => tone(620, 0.12, 'triangle', 0.07, 880),
  hit: () => tone(190, 0.16, 'sawtooth', 0.09, 90),
  block: () => tone(340, 0.14, 'square', 0.05, 300),
  hurt: () => tone(140, 0.22, 'sawtooth', 0.1, 70),
  gold: () => { tone(1180, 0.1, 'sine', 0.07); setTimeout(() => tone(1560, 0.14, 'sine', 0.07), 70); },
  win: () => [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, 0.3, 'triangle', 0.09), i * 130)),
  lose: () => [392, 330, 262, 196].forEach((f, i) => setTimeout(() => tone(f, 0.34, 'triangle', 0.09), i * 160)),
};

/* ---------------- card library ----------------
   fx fields: dmg, hits, block, draw, energy, heal, gold,
   venom/weak/exposed (to target), surge/regen/plating (to self),
   allDmg (every enemy), allVenom, exhaustSelf, ethereal handled by flags. */
const CARDS = {
  harpoon:    { name: 'Harpoon Jab',   type: 'atk', cost: 1, icon: '🪝', rarity: 'starter',
                text: 'Deal <b>6</b> damage.', fx: { dmg: 6 }, up: { dmg: 9 } },
  brace:      { name: 'Brace Hull',    type: 'skl', cost: 1, icon: '🛡️', rarity: 'starter',
                text: 'Gain <b>5</b> Block.', fx: { block: 5 }, up: { block: 8 } },
  chart:      { name: 'Chart Course',  type: 'skl', cost: 1, icon: '🧭', rarity: 'common',
                text: 'Draw <b>2</b> cards.', fx: { draw: 2 }, up: { draw: 3 } },
  rip:        { name: 'Rip Current',   type: 'atk', cost: 1, icon: '🌊', rarity: 'common',
                text: 'Deal <b>4</b> damage to ALL enemies.', fx: { allDmg: 4 }, up: { allDmg: 6 } },
  venomtip:   { name: 'Venom Tip',     type: 'atk', cost: 1, icon: '🦑', rarity: 'common',
                text: 'Deal <b>3</b> damage. Apply <b>3</b> Venom.', fx: { dmg: 3, venom: 3 }, up: { dmg: 4, venom: 5 } },
  silt:       { name: 'Silt Cloud',    type: 'skl', cost: 1, icon: '🌫️', rarity: 'common',
                text: 'Apply <b>2</b> Weak. Gain <b>4</b> Block.', fx: { weak: 2, block: 4 }, up: { weak: 3, block: 6 } },
  flare:      { name: 'Signal Flare',  type: 'skl', cost: 0, icon: '✨', rarity: 'common',
                text: 'Gain <b>1</b> Breath. Exhaust.', fx: { energy: 1, exhaustSelf: true }, up: { energy: 2, exhaustSelf: true } },
  deepbreath: { name: 'Deep Breath',   type: 'skl', cost: 1, icon: '🫧', rarity: 'common',
                text: 'Gain <b>7</b> Block. Draw <b>1</b>.', fx: { block: 7, draw: 1 }, up: { block: 10, draw: 1 } },
  twin:       { name: 'Twin Hooks',    type: 'atk', cost: 1, icon: '⚓', rarity: 'common',
                text: 'Deal <b>4</b> damage twice.', fx: { dmg: 4, hits: 2 }, up: { dmg: 5, hits: 2 } },
  salvage:    { name: 'Salvage Run',   type: 'skl', cost: 1, icon: '🪙', rarity: 'common',
                text: 'Gain <b>14</b> salvage. Gain <b>4</b> Block.', fx: { gold: 14, block: 4 }, up: { gold: 22, block: 6 } },
  lantern:    { name: 'Lantern Lure',  type: 'skl', cost: 1, icon: '🏮', rarity: 'uncommon',
                text: 'Apply <b>2</b> Exposed to ALL enemies.', fx: { allExposed: 2 }, up: { allExposed: 3 } },
  pressure:   { name: 'Pressure Spike',type: 'atk', cost: 2, icon: '💥', rarity: 'uncommon',
                text: 'Deal <b>14</b> damage.', fx: { dmg: 14 }, up: { dmg: 19 } },
  barnacle:   { name: 'Barnacle Plate',type: 'pow', cost: 1, icon: '🐚', rarity: 'uncommon',
                text: 'Gain <b>3</b> Plating (Block each turn).', fx: { plating: 3 }, up: { plating: 5 } },
  inkveil:    { name: 'Ink Veil',      type: 'skl', cost: 2, icon: '🖤', rarity: 'uncommon',
                text: 'Gain <b>12</b> Block. Apply <b>1</b> Weak to ALL.', fx: { block: 12, allWeak: 1 }, up: { block: 16, allWeak: 2 } },
  riptide:    { name: 'Riptide Surge', type: 'pow', cost: 1, icon: '🌀', rarity: 'uncommon',
                text: 'Gain <b>2</b> Surge (attacks hit harder).', fx: { surge: 2 }, up: { surge: 3 } },
  mend:       { name: 'Patch & Mend',  type: 'skl', cost: 1, icon: '🩹', rarity: 'uncommon',
                text: 'Heal <b>6</b>. Exhaust.', fx: { heal: 6, exhaustSelf: true }, up: { heal: 10, exhaustSelf: true } },
  maelstrom:  { name: 'Maelstrom',     type: 'atk', cost: 2, icon: '🌪️', rarity: 'rare',
                text: 'Deal <b>9</b> damage to ALL enemies. Draw <b>1</b>.', fx: { allDmg: 9, draw: 1 }, up: { allDmg: 12, draw: 2 } },
  leviathan:  { name: 'Leviathan Call',type: 'atk', cost: 3, icon: '🐋', rarity: 'rare',
                text: 'Deal <b>26</b> damage.', fx: { dmg: 26 }, up: { dmg: 34 } },
  stillwater: { name: 'Stillwater',    type: 'pow', cost: 2, icon: '🪷', rarity: 'rare',
                text: 'Gain <b>3</b> Regen (heal each turn).', fx: { regen: 3 }, up: { regen: 5 } },
  undertow:   { name: 'Undertow',      type: 'atk', cost: 1, icon: '🪢', rarity: 'uncommon',
                text: 'Deal <b>7</b> damage. If it kills, gain <b>1</b> Breath.', fx: { dmg: 7, killEnergy: 1 }, up: { dmg: 10, killEnergy: 1 } },
  echo:       { name: 'Echo Sounder',  type: 'skl', cost: 0, icon: '📡', rarity: 'uncommon',
                text: 'Draw <b>1</b>. Apply <b>1</b> Exposed.', fx: { draw: 1, exposed: 1 }, up: { draw: 2, exposed: 1 } },
  glassjaw:   { name: 'Glass Eel Strike', type: 'atk', cost: 0, icon: '⚡', rarity: 'common',
                text: 'Deal <b>4</b> damage.', fx: { dmg: 4 }, up: { dmg: 6 } },
  anchorfall: { name: 'Anchorfall',    type: 'atk', cost: 2, icon: '⚓', rarity: 'rare',
                text: 'Deal <b>11</b> damage. Apply <b>2</b> Weak.', fx: { dmg: 11, weak: 2 }, up: { dmg: 15, weak: 3 } },
  tidepool:   { name: 'Tidepool Charm',type: 'skl', cost: 1, icon: '🐠', rarity: 'common',
                text: 'Gain <b>3</b> Block per enemy.', fx: { blockPerEnemy: 3 }, up: { blockPerEnemy: 5 } },
};
const REWARD_POOL = Object.keys(CARDS).filter((id) => CARDS[id].rarity !== 'starter');
function cardText(id, upgraded) {
  const c = CARDS[id];
  if (!upgraded || !c.up) return c.text;
  // rebuild text with upgraded numbers where the template names them
  const f = Object.assign({}, c.fx, c.up);
  const parts = [];
  if (f.dmg) parts.push(`Deal <b>${f.dmg}</b> damage${f.hits > 1 ? ' ' + f.hits + ' times' : ''}.`);
  if (f.allDmg) parts.push(`Deal <b>${f.allDmg}</b> damage to ALL enemies.`);
  if (f.block) parts.push(`Gain <b>${f.block}</b> Block.`);
  if (f.blockPerEnemy) parts.push(`Gain <b>${f.blockPerEnemy}</b> Block per enemy.`);
  if (f.draw) parts.push(`Draw <b>${f.draw}</b> card${f.draw > 1 ? 's' : ''}.`);
  if (f.energy) parts.push(`Gain <b>${f.energy}</b> Breath.`);
  if (f.heal) parts.push(`Heal <b>${f.heal}</b>.`);
  if (f.gold) parts.push(`Gain <b>${f.gold}</b> salvage.`);
  if (f.venom) parts.push(`Apply <b>${f.venom}</b> Venom.`);
  if (f.weak) parts.push(`Apply <b>${f.weak}</b> Weak.`);
  if (f.allWeak) parts.push(`Apply <b>${f.allWeak}</b> Weak to ALL.`);
  if (f.exposed) parts.push(`Apply <b>${f.exposed}</b> Exposed.`);
  if (f.allExposed) parts.push(`Apply <b>${f.allExposed}</b> Exposed to ALL enemies.`);
  if (f.surge) parts.push(`Gain <b>${f.surge}</b> Surge.`);
  if (f.plating) parts.push(`Gain <b>${f.plating}</b> Plating.`);
  if (f.regen) parts.push(`Gain <b>${f.regen}</b> Regen.`);
  if (f.killEnergy) parts.push(`If it kills, gain <b>${f.killEnergy}</b> Breath.`);
  if (f.exhaustSelf) parts.push('Exhaust.');
  return parts.join(' ');
}
const needsTarget = (id) => {
  const f = CARDS[id].fx;
  return !!(f.dmg || f.venom || f.weak || f.exposed);
};

/* ---------------- enemies ----------------
   moves: atk n / atk n x hits / block n / buff surge / debuff weak|exposed / venom n */
const ENEMIES = {
  crab:    { name: 'Brine Crab',      hp: [24, 30], art: 'crab',    scale: 1.0,
             moves: [{ k: 'atk', n: 6 }, { k: 'block', n: 7 }, { k: 'atk', n: 8 }] },
  jelly:   { name: 'Glass Jelly',     hp: [18, 24], art: 'jelly',   scale: 0.95,
             moves: [{ k: 'venom', n: 3 }, { k: 'atk', n: 5 }, { k: 'atk', n: 4, hits: 2 }] },
  eel:     { name: 'Lantern Eel',     hp: [26, 33], art: 'eel',     scale: 1.05,
             moves: [{ k: 'atk', n: 7 }, { k: 'debuff', s: 'weak', n: 1 }, { k: 'atk', n: 5, hits: 2 }] },
  urchin:  { name: 'Thorn Urchin',    hp: [30, 38], art: 'urchin',  scale: 0.9,
             moves: [{ k: 'block', n: 10 }, { k: 'atk', n: 9 }, { k: 'buff', n: 2 }] },
  squid:   { name: 'Ink Squid',       hp: [32, 40], art: 'squid',   scale: 1.1,
             moves: [{ k: 'debuff', s: 'exposed', n: 1 }, { k: 'atk', n: 9 }, { k: 'atk', n: 6, hits: 2 }] },
  angler:  { name: 'Gloom Angler',    hp: [38, 47], art: 'angler',  scale: 1.15,
             moves: [{ k: 'atk', n: 11 }, { k: 'venom', n: 4 }, { k: 'atk', n: 7, hits: 2 }] },
  turtle:  { name: 'Reefback Turtle', hp: [52, 62], art: 'turtle',  scale: 1.2,
             moves: [{ k: 'block', n: 14 }, { k: 'atk', n: 10 }, { k: 'buff', n: 3 }] },
  siren:   { name: 'Drowned Siren',   hp: [44, 54], art: 'siren',   scale: 1.15,
             moves: [{ k: 'debuff', s: 'weak', n: 2 }, { k: 'atk', n: 12 }, { k: 'atk', n: 6, hits: 3 }] },
  // elites
  kraken:  { name: 'Young Kraken',    hp: [86, 98], art: 'kraken',  scale: 1.45, elite: true,
             moves: [{ k: 'atk', n: 8, hits: 2 }, { k: 'debuff', s: 'exposed', n: 2 }, { k: 'atk', n: 16 }, { k: 'block', n: 12 }] },
  warden:  { name: 'Tide Warden',     hp: [96, 110], art: 'warden', scale: 1.4, elite: true,
             moves: [{ k: 'buff', n: 3 }, { k: 'atk', n: 14 }, { k: 'block', n: 16 }, { k: 'atk', n: 7, hits: 3 }] },
  // boss
  cartog:  { name: 'The First Cartographer', hp: [168, 168], art: 'boss', scale: 1.7, boss: true,
             moves: [{ k: 'atk', n: 13 }, { k: 'debuff', s: 'weak', n: 2 }, { k: 'atk', n: 8, hits: 2 },
                     { k: 'buff', n: 3 }, { k: 'atk', n: 19 }, { k: 'block', n: 18 }] },
};
const ACT_POOLS = [
  ['crab', 'jelly', 'eel'],
  ['urchin', 'squid', 'angler', 'crab', 'jelly'],
  ['turtle', 'siren', 'angler', 'squid', 'eel'],
];

/* ---------------- relics & events ---------------- */
const RELICS = {
  brasslung: { name: 'Brass Lung',     icon: '🫁', text: '+1 Breath every turn.' },
  pearl:     { name: 'Moon Pearl',     icon: '🦪', text: 'Heal 4 after each combat.' },
  sextant:   { name: 'Gilded Sextant', icon: '🧭', text: '+40% salvage from combats.' },
  barnacle2: { name: 'Living Barnacle',icon: '🐚', text: 'Start each combat with 8 Block.' },
  eelheart:  { name: 'Eel Heart',      icon: '💛', text: 'Draw +1 card on turn 1.' },
  vial:      { name: 'Venom Vial',     icon: '🧪', text: 'Enemies start with 3 Venom.' },
  anchor:    { name: 'Pocket Anchor',  icon: '⚓', text: '+12 Max HP, heal 12.' },
  compass:   { name: 'True Compass',   icon: '🌐', text: 'Card rewards offer 4 choices.' },
};
const EVENTS = [
  { id: 'shrine', icon: '🛕', title: 'The Sunken Shrine',
    body: 'A shrine to a god of tides, its offering bowl still dry inside a bubble of air. Something glints within.',
    choices: [
      { label: 'Offer 30 salvage', hint: 'Gain a random relic', can: (g) => g.gold >= 30,
        run: (g) => { g.gold -= 30; return gainRelic(g); } },
      { label: 'Pray quietly', hint: 'Heal 14 HP', run: (g) => { healPlayer(g, 14); return 'The water warms around you. +14 HP.'; } },
      { label: 'Leave it be', hint: 'Nothing happens', run: () => 'You swim on. The god keeps its counsel.' },
    ] },
  { id: 'wreck', icon: '🚢', title: 'The Chart-Room Wreck',
    body: 'A drowned survey ship. Its chart room is intact, maps curling in the current like slow flags.',
    choices: [
      { label: 'Study the charts', hint: 'Upgrade a random card', run: (g) => upgradeRandom(g) },
      { label: 'Strip the brass', hint: 'Gain 55 salvage, lose 6 HP', run: (g) => { g.gold += 55; hurtPlayer(g, 6); return 'Sharp edges everywhere. +55 salvage, −6 HP.'; } },
      { label: 'Take a sealed chart', hint: 'Add a rare card to your deck', run: (g) => addCard(g, pick(['maelstrom', 'leviathan', 'stillwater', 'anchorfall'])) },
    ] },
  { id: 'whale', icon: '🐋', title: 'The Old Whale',
    body: 'An ancient whale regards you with one enormous, patient eye. Barnacles spell almost-words on her flank.',
    choices: [
      { label: 'Sing back', hint: 'Heal to full', run: (g) => { g.hp = g.maxHp; return 'Her song steadies your heart. HP fully restored.'; } },
      { label: 'Ask for strength', hint: 'Gain 8 Max HP', run: (g) => { g.maxHp += 8; g.hp += 8; return 'Something vast approves of you. +8 Max HP.'; } },
      { label: 'Trade a story', hint: 'Remove a card from your deck', run: (g) => { g.pendingRemove = true; return 'She listens, and a page of your atlas fades.'; } },
    ] },
  { id: 'vent', icon: '🌋', title: 'Black Smoker Vent',
    body: 'Superheated water boils from a crack in the trench floor, rich with minerals — and teeth marks.',
    choices: [
      { label: 'Dive through', hint: 'Lose 9 HP, gain a relic', run: (g) => { hurtPlayer(g, 9); return 'Scalding! But worth it. ' + gainRelic(g); } },
      { label: 'Harvest minerals', hint: 'Gain 70 salvage', run: (g) => { g.gold += 70; return 'Your pockets clink. +70 salvage.'; } },
      { label: 'Chart and go', hint: 'Upgrade 2 random cards', run: (g) => upgradeRandom(g) + ' ' + upgradeRandom(g) },
    ] },
];

/* ---------------- creature art (inline SVG) ---------------- */
function artSVG(kind, size) {
  const s = size || 150;
  const glow = '<circle cx="75" cy="72" r="58" fill="rgba(127,231,210,.10)"/>';
  const eyes = (x1, x2, y, c) =>
    `<circle cx="${x1}" cy="${y}" r="6" fill="#0a1420"/><circle cx="${x2}" cy="${y}" r="6" fill="#0a1420"/>` +
    `<circle cx="${x1 + 2}" cy="${y - 2}" r="2.2" fill="${c || '#bff5e6'}"/><circle cx="${x2 + 2}" cy="${y - 2}" r="2.2" fill="${c || '#bff5e6'}"/>`;
  const bodies = {
    diver: `<circle cx="75" cy="46" r="27" fill="#c98f4e"/><circle cx="75" cy="46" r="27" fill="none" stroke="#8a5a28" stroke-width="4"/>
      <circle cx="75" cy="48" r="17" fill="#17384a"/><circle cx="68" cy="44" r="5" fill="rgba(190,245,235,.75)"/>
      <path d="M52 74 Q75 62 98 74 L104 122 Q75 134 46 122 Z" fill="#2e6b7a"/>
      <rect x="63" y="86" width="24" height="18" rx="4" fill="#ffd98a"/>
      <path d="M48 84 Q28 96 24 116 M102 84 Q122 96 126 116" stroke="#2e6b7a" stroke-width="11" fill="none" stroke-linecap="round"/>
      <path d="M60 126 L54 146 M90 126 L96 146" stroke="#1d4a57" stroke-width="11" stroke-linecap="round"/>`,
    crab: `<ellipse cx="75" cy="88" rx="42" ry="28" fill="#c4533a"/><path d="M38 78 Q75 58 112 78" stroke="#8f3520" stroke-width="5" fill="none"/>
      <circle cx="30" cy="56" r="17" fill="#d96a4a"/><circle cx="120" cy="56" r="17" fill="#d96a4a"/>
      <path d="M30 42 L18 26 M120 42 L132 26" stroke="#d96a4a" stroke-width="9" stroke-linecap="round"/>
      <path d="M44 112 L30 132 M62 116 L56 136 M88 116 L94 136 M106 112 L120 132" stroke="#a83e28" stroke-width="7" stroke-linecap="round"/>
      ${eyes(62, 88, 80, '#ffe3a3')}`,
    jelly: `<path d="M32 78 Q32 30 75 28 Q118 30 118 78 Q96 66 75 78 Q54 66 32 78Z" fill="rgba(201,167,255,.75)"/>
      <path d="M45 80 Q40 112 48 138 M65 82 Q62 116 68 140 M85 82 Q88 116 82 140 M105 80 Q110 112 102 138" stroke="rgba(201,167,255,.8)" stroke-width="6" fill="none" stroke-linecap="round"/>
      <circle cx="58" cy="52" r="7" fill="rgba(255,255,255,.5)"/>${eyes(63, 87, 60, '#e6d9ff')}`,
    eel: `<path d="M16 104 Q50 58 86 76 Q118 92 132 52" stroke="#2e9d7a" stroke-width="24" fill="none" stroke-linecap="round"/>
      <path d="M16 104 Q50 58 86 76" stroke="#57c79b" stroke-width="10" fill="none" stroke-linecap="round"/>
      <circle cx="130" cy="50" r="10" fill="#ffd98a"/><circle cx="130" cy="50" r="18" fill="rgba(255,217,138,.28)"/>
      ${eyes(112, 112, 66, '#ffe3a3')}<path d="M124 84 Q132 90 140 84" stroke="#0a2c1e" stroke-width="4" fill="none"/>`,
    urchin: `<circle cx="75" cy="84" r="34" fill="#3a2b52"/>${Array.from({ length: 14 }, (_, i) => {
        const a = (i / 14) * Math.PI * 2;
        return `<line x1="${75 + Math.cos(a) * 30}" y1="${84 + Math.sin(a) * 30}" x2="${75 + Math.cos(a) * 56}" y2="${84 + Math.sin(a) * 56}" stroke="#5b4785" stroke-width="5" stroke-linecap="round"/>`;
      }).join('')}${eyes(63, 87, 80, '#c9a7ff')}`,
    squid: `<path d="M48 84 Q44 34 75 26 Q106 34 102 84 Q88 96 75 88 Q62 96 48 84Z" fill="#b8547a"/>
      <path d="M52 92 Q46 122 54 140 M68 96 Q66 124 72 142 M84 96 Q86 124 80 142 M98 92 Q104 122 96 140" stroke="#9c4066" stroke-width="8" fill="none" stroke-linecap="round"/>
      ${eyes(62, 88, 66, '#ffd9e8')}`,
    angler: `<ellipse cx="72" cy="90" rx="46" ry="34" fill="#274b63"/>
      <path d="M60 58 Q84 26 112 40" stroke="#274b63" stroke-width="6" fill="none"/>
      <circle cx="114" cy="42" r="9" fill="#ffe9a3"/><circle cx="114" cy="42" r="17" fill="rgba(255,233,163,.3)"/>
      <path d="M96 100 Q112 108 96 118 L84 108Z" fill="#dceef5"/>
      <path d="M30 84 L12 66 M30 102 L12 118" stroke="#1b3649" stroke-width="10" stroke-linecap="round"/>
      ${eyes(88, 88, 78, '#ffe9a3')}`,
    turtle: `<ellipse cx="75" cy="88" rx="50" ry="36" fill="#3f7a4d"/>
      <path d="M40 78 Q75 56 110 78 M48 104 Q75 92 102 104 M75 58 L75 118" stroke="#2c5a37" stroke-width="5" fill="none"/>
      <circle cx="128" cy="82" r="15" fill="#57a06b"/><path d="M36 116 L22 134 M108 116 L122 134" stroke="#3f7a4d" stroke-width="12" stroke-linecap="round"/>
      ${eyes(124, 124, 78, '#d8ffd8')}`,
    siren: `<path d="M52 130 Q46 84 62 62 Q75 48 88 62 Q104 84 98 130 Q86 118 75 132 Q64 118 52 130Z" fill="#3a7ca5"/>
      <circle cx="75" cy="46" r="19" fill="#bfe3ea"/>
      <path d="M56 44 Q50 96 58 118 M94 44 Q100 96 92 118" stroke="#1d5a7a" stroke-width="9" fill="none" stroke-linecap="round"/>
      ${eyes(67, 83, 46, '#7fe7d2')}<path d="M68 58 Q75 62 82 58" stroke="#1d4a57" stroke-width="3.5" fill="none"/>`,
    kraken: `<path d="M40 78 Q36 26 75 22 Q114 26 110 78 Q92 92 75 82 Q58 92 40 78Z" fill="#7a4a9e"/>
      <path d="M44 88 Q30 118 40 140 M62 94 Q56 126 64 144 M88 94 Q94 126 86 144 M106 88 Q120 118 110 140" stroke="#653d87" stroke-width="11" fill="none" stroke-linecap="round"/>
      ${eyes(60, 90, 58, '#e6d9ff')}<path d="M62 74 Q75 82 88 74" stroke="#3a2052" stroke-width="4" fill="none"/>`,
    warden: `<path d="M46 138 L52 66 Q75 50 98 66 L104 138Z" fill="#5a6b7a"/>
      <circle cx="75" cy="46" r="22" fill="#8fa3b3"/><rect x="58" y="40" width="34" height="9" rx="4" fill="#12242e"/>
      <circle cx="66" cy="44" r="3" fill="#7fe7d2"/><circle cx="84" cy="44" r="3" fill="#7fe7d2"/>
      <path d="M50 84 L26 112 M100 84 L126 60" stroke="#5a6b7a" stroke-width="12" stroke-linecap="round"/>
      <path d="M126 60 L126 30 M116 40 L126 28 L136 40" stroke="#ffd98a" stroke-width="6" fill="none" stroke-linecap="round"/>
      <circle cx="75" cy="96" r="12" fill="#ffd98a"/>`,
    boss: `<path d="M38 140 L46 70 Q75 48 104 70 L112 140Z" fill="#17384a"/>
      <circle cx="75" cy="44" r="26" fill="#c98f4e"/><circle cx="75" cy="46" r="17" fill="#0d2735"/>
      <circle cx="67" cy="42" r="4.5" fill="#ffd98a"/><circle cx="83" cy="42" r="4.5" fill="#ffd98a"/>
      <path d="M44 88 Q20 100 16 126 M106 88 Q130 100 134 126" stroke="#17384a" stroke-width="13" fill="none" stroke-linecap="round"/>
      <rect x="56" y="86" width="38" height="30" rx="4" fill="#e8dcc0" transform="rotate(-6 75 101)"/>
      <path d="M62 96 Q75 88 88 96 M62 106 Q75 98 88 106" stroke="#8a7a52" stroke-width="3" fill="none"/>
      <circle cx="75" cy="44" r="34" fill="none" stroke="rgba(255,217,138,.55)" stroke-width="3" stroke-dasharray="6 7"/>`,
  };
  return `<svg width="${s}" height="${s}" viewBox="0 0 150 150">${glow}${bodies[kind] || bodies.crab}</svg>`;
}

/* ---------------- run state ---------------- */
const SAVE_KEY = 'tidebound-save-v1';
let G = null;          // run state
let C = null;          // combat state
let screen = 'title';  // title|map|combat|reward|shop|rest|event|over
let selectedCard = -1; // hand index awaiting target
let busy = false;      // animation lock

function newRun(seed) {
  rng = mulberry32(seed);
  G = {
    seed, hp: 72, maxHp: 72, gold: 99, depth: 0,
    deck: ['harpoon', 'harpoon', 'harpoon', 'harpoon', 'harpoon',
           'brace', 'brace', 'brace', 'brace', 'chart']
      .map((id) => ({ id, up: false })),
    relics: [], map: genMap(), node: null, visited: [],
    stats: { combats: 0, elites: 0, cardsPlayed: 0, goldEarned: 0, deepest: 0 },
    pendingRemove: false, over: false,
  };
  return G;
}
const hasRelic = (id) => G.relics.includes(id);

function genMap() {
  // 12 rows; row 11 (index) is the boss. Types by row band, edges to next row.
  const rows = [];
  for (let r = 0; r < 12; r++) {
    if (r === 11) { rows.push([{ type: 'boss', col: 1.5, next: [] }]); continue; }
    const n = r === 0 ? 3 : ri(3, 4);
    const row = [];
    for (let i = 0; i < n; i++) {
      let type = 'combat';
      const roll = rng();
      if (r === 0) type = 'combat';
      else if (r === 5 || r === 10) type = roll < 0.55 ? 'rest' : (roll < 0.8 ? 'shop' : 'event');
      else if (roll < 0.52) type = 'combat';
      else if (roll < 0.66) type = r >= 3 ? 'elite' : 'combat';
      else if (roll < 0.78) type = 'event';
      else if (roll < 0.89) type = 'shop';
      else type = 'rest';
      row.push({ type, col: n === 3 ? i : i * 0.94 + 0.1, next: [] });
    }
    rows.push(row);
  }
  for (let r = 0; r < 11; r++) {
    const cur = rows[r], nxt = rows[r + 1];
    cur.forEach((node, i) => {
      const targets = new Set();
      // nearest column in next row, plus sometimes a neighbour
      let best = 0, bd = 1e9;
      nxt.forEach((m, j) => { const d = Math.abs(m.col - node.col); if (d < bd) { bd = d; best = j; } });
      targets.add(best);
      if (rng() < 0.85) targets.add(clamp(best + (rng() < 0.5 ? -1 : 1), 0, nxt.length - 1));
      if (r === 10) targets.clear(), targets.add(0);
      node.next = [...targets];
    });
    // guarantee every next-row node is reachable
    nxt.forEach((m, j) => {
      if (!cur.some((node) => node.next.includes(j))) {
        let best = 0, bd = 1e9;
        cur.forEach((node, i) => { const d = Math.abs(node.col - m.col); if (d < bd) { bd = d; best = i; } });
        cur[best].next.push(j);
      }
    });
  }
  return rows;
}

/* ---------------- small run helpers ---------------- */
function healPlayer(g, n) { g.hp = clamp(g.hp + n, 0, g.maxHp); }
function hurtPlayer(g, n) { g.hp = clamp(g.hp - n, 0, g.maxHp); }
function gainRelic(g) {
  const left = Object.keys(RELICS).filter((id) => !g.relics.includes(id));
  if (!left.length) { g.gold += 60; return 'Your satchel is full of wonders. +60 salvage instead.'; }
  const id = pick(left);
  g.relics.push(id);
  if (id === 'anchor') { g.maxHp += 12; g.hp += 12; }
  return `Relic gained: ${RELICS[id].icon} ${RELICS[id].name} — ${RELICS[id].text}`;
}
function addCard(g, id) {
  g.deck.push({ id, up: false });
  return `Added ${CARDS[id].icon} ${CARDS[id].name} to your deck.`;
}
function upgradeRandom(g) {
  const cands = g.deck.filter((c) => !c.up);
  if (!cands.length) return 'Every chart is already inked in gold.';
  const c = pick(cands); c.up = true;
  return `Upgraded ${CARDS[c.id].icon} ${CARDS[c.id].name}+.`;
}
function saveRun() {
  try { if (G && !G.over) localStorage.setItem(SAVE_KEY, JSON.stringify(G)); } catch (e) {}
}
function clearSave() { try { localStorage.removeItem(SAVE_KEY); } catch (e) {} }
function loadSave() {
  try { const s = localStorage.getItem(SAVE_KEY); return s ? JSON.parse(s) : null; } catch (e) { return null; }
}
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toast._h); toast._h = setTimeout(() => t.classList.add('hidden'), 3400);
}

/* ---------------- HUD & screens ---------------- */
function renderHUD() {
  const hud = $('#hud');
  if (!G || screen === 'title') { hud.classList.add('hidden'); return; }
  hud.classList.remove('hidden');
  $('#hud-hp').innerHTML = `❤️ <b>${G.hp}</b>/${G.maxHp}`;
  $('#hud-gold').innerHTML = `🪙 <b>${G.gold}</b>`;
  $('#hud-depth').innerHTML = `🌊 Depth <b>${G.depth}</b>/12`;
  $('#hud-deckn').textContent = G.deck.length;
  $('#hud-relics').innerHTML = G.relics.map((id) =>
    `<span class="relic-chip" title="${RELICS[id].name}: ${RELICS[id].text}">${RELICS[id].icon}</span>`).join('');
}
function setStage(html) { $('#stage').innerHTML = html; renderHUD(); }

function showTitle() {
  screen = 'title'; G = G && G.over ? G : G;
  const saved = loadSave();
  const seedParam = params.get('seed');
  setStage(`
  <div>
    <h1 class="title">TIDEBOUND</h1>
    <div class="subtitle">THE DROWNED ATLAS</div>
    <p class="flavor">You are <b>Maren Voss</b>, cartographer-diver, descending a flooded
      trench-cathedral to chart the last blank page of the atlas. Build your deck of harpoons,
      lanterns and old sea-magic. Mind your <b>Breath</b> — and the things that watch your light.</p>
    <div class="panel" style="width:420px;margin:0 auto">
      <button class="big-btn" id="btn-new">🤿 &nbsp;Begin the descent</button>
      ${saved ? '<button class="big-btn ghost" id="btn-continue">Continue the dive</button>' : ''}
      <button class="big-btn ghost" id="btn-how">How to play</button>
      <div class="seedline">Seed <input id="seed-in" value="${seedParam || ''}" placeholder="random">
        · 12 depths · one boss · permadeath</div>
    </div>
    <p class="seedline">Keyboard: <b>1–9</b> play card · <b>A/B/C</b> pick target · <b>E</b> end turn · <b>D</b> deck</p>
  </div>`);
  $('#btn-new').onclick = () => {
    const v = $('#seed-in').value.trim();
    const seed = v ? (parseInt(v, 10) >>> 0) || hashSeed(v) : (Math.random() * 1e9) >>> 0;
    newRun(seed); clearSave(); saveRun(); sfx.card(); showMap();
  };
  const cont = $('#btn-continue');
  if (cont) cont.onclick = () => {
    G = loadSave(); rng = mulberry32((G.seed ^ (G.depth * 7919 + G.deck.length)) >>> 0);
    // a node entered but not finished (reload mid-combat/shop/...) restarts
    // its content instead of being skipped; the boss node included.
    if (G.node && G.nodeDone === false) enterNode(G.node); else showMap();
  };
  $('#btn-how').onclick = showHelp;
}
function hashSeed(s) { let h = 2166136261; for (const ch of s) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }

const NODE_ICON = { combat: '⚔️', elite: '💀', rest: '🛟', shop: '🐚', event: '❓', boss: '👑' };
const NODE_NAME = { combat: 'Combat', elite: 'Elite', rest: 'Air Pocket (rest)', shop: 'Shell Market', event: 'Unknown', boss: 'The First Cartographer' };

function showMap() {
  screen = 'map'; C = null; selectedCard = -1; busy = false;
  if (G) G.nodeDone = true;
  if (G.hp <= 0) return gameOver(false);
  const W = 560, H = Math.min(640, innerHeight - 90);
  const x = (col) => 70 + col * 140;
  const y = (r) => H - 34 - r * ((H - 68) / 11);
  let lines = '';
  G.map.forEach((row, r) => row.forEach((node) => node.next.forEach((j) => {
    const m = G.map[r + 1][j];
    const lit = G.visited.includes(r + ':' + row.indexOf(node));
    lines += `<line x1="${x(node.col)}" y1="${y(r)}" x2="${x(m.col)}" y2="${y(r + 1)}"
      stroke="${lit ? 'rgba(255,217,138,.75)' : 'rgba(127,231,210,.28)'}" stroke-width="${lit ? 3 : 2}" stroke-dasharray="1 6" stroke-linecap="round"/>`;
  })));
  const open = openNodes();
  let nodes = '';
  G.map.forEach((row, r) => {
    nodes += `<span class="depth-tag" style="top:${y(r) - 8}px">${(r + 1) * 40}m</span>`;
    row.forEach((node, i) => {
      const id = r + ':' + i;
      const cls = ['node', node.type === 'boss' ? 'boss' : '',
        G.visited.includes(id) ? 'done' : '',
        G.node === id ? 'now' : '',
        open.includes(id) ? 'open' : ''].join(' ');
      nodes += `<button class="${cls}" style="left:${x(node.col)}px;top:${y(r)}px"
        data-node="${id}" title="${NODE_NAME[node.type]} — depth ${r + 1}">${NODE_ICON[node.type]}</button>`;
    });
  });
  setStage(`
  <div class="map-wrap">
    <div class="map-side">
      <h2>The Trench Chart</h2>
      <p>${G.node === null
        ? 'Choose your first descent. Every route ends at the same drowned throne.'
        : 'The current pulls you deeper. Pick the next chamber.'}</p>
      <div class="legend">
        ⚔️ <b>Combat</b> — salvage &amp; a card<br>
        💀 <b>Elite</b> — hard fight, a relic<br>
        🛟 <b>Air Pocket</b> — heal or upgrade<br>
        🐚 <b>Shell Market</b> — spend salvage<br>
        ❓ <b>Unknown</b> — fortune or teeth<br>
        👑 <b>Boss</b> — depth 12
      </div>
      <p style="margin-top:14px">Seed <b>${G.seed}</b> · Deck <b>${G.deck.length}</b> cards</p>
    </div>
    <div id="map"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${lines}</svg>${nodes}</div>
  </div>`);
  document.querySelectorAll('.node.open').forEach((el) => {
    el.onclick = () => enterNode(el.dataset.node);
  });
  saveRun();
}
function openNodes() {
  if (G.node === null) return G.map[0].map((_, i) => '0:' + i);
  const [r, i] = G.node.split(':').map(Number);
  if (r >= 11) return [];
  return G.map[r][i].next.map((j) => (r + 1) + ':' + j);
}
function enterNode(id) {
  const [r, i] = id.split(':').map(Number);
  G.node = id; G.depth = r + 1; G.nodeDone = false;
  G.stats.deepest = Math.max(G.stats.deepest, G.depth);
  if (!G.visited.includes(id)) G.visited.push(id);
  const type = G.map[r][i].type;
  saveRun();
  if (type === 'combat' || type === 'elite' || type === 'boss') startCombat(type);
  else if (type === 'rest') showRest();
  else if (type === 'shop') showShop();
  else showEvent();
}

/* ---------------- rest / shop / event ---------------- */
function showRest() {
  screen = 'rest';
  const healAmt = Math.round(G.maxHp * 0.3);
  setStage(`
  <div class="center-col">
    <div style="font-size:64px">🛟</div>
    <h2>Air Pocket</h2>
    <p class="sub">A dome of trapped air in the cathedral vault. You can breathe here — properly breathe —
      for the first time in hours.</p>
    <div class="choice-row">
      <div class="panel choice"><div class="big-ico">❤️</div><h3>Rest</h3>
        <p>Heal <b>${healAmt} HP</b> (30% of max). Currently ${G.hp}/${G.maxHp}.</p>
        <button class="big-btn" id="rest-heal">Rest &amp; heal</button></div>
      <div class="panel choice"><div class="big-ico">🖋️</div><h3>Ink the Charts</h3>
        <p>Upgrade a card of your choice. Upgraded cards are stronger forever.</p>
        <button class="big-btn" id="rest-up">Upgrade a card</button></div>
    </div>
  </div>`);
  $('#rest-heal').onclick = () => { healPlayer(G, healAmt); sfx.gold(); toast(`+${healAmt} HP`); showMap(); };
  $('#rest-up').onclick = () => pickCardFromDeck('Choose a card to upgrade', (c) => !c.up, (c) => {
    c.up = true; toast(`Upgraded ${CARDS[c.id].name}+`); sfx.gold(); showMap();
  }, showRest);
}

function shopStock() {
  const cards = sample(REWARD_POOL, 4).map((id) => ({
    id, price: CARDS[id].rarity === 'rare' ? ri(110, 140) : CARDS[id].rarity === 'uncommon' ? ri(60, 85) : ri(35, 55),
    sold: false,
  }));
  const relicLeft = Object.keys(RELICS).filter((id) => !hasRelic(id));
  return { cards, relic: relicLeft.length ? { id: pick(relicLeft), price: ri(150, 190), sold: false } : null,
           removePrice: 75, removed: false };
}
function showShop(stock) {
  screen = 'shop';
  stock = stock || shopStock();
  const item = (c, i) => `
    <div class="shop-item ${c.sold ? 'sold' : ''}">
      ${cardHTML({ id: c.id, up: false })}
      <div class="price">🪙 ${c.price}</div>
      <button class="hud-btn" data-buy="${i}" ${c.sold || G.gold < c.price ? 'disabled' : ''}>${c.sold ? 'Sold' : 'Buy'}</button>
    </div>`;
  setStage(`
  <div class="center-col">
    <h2>🐚 The Shell Market</h2>
    <p class="sub">A hermit crab the size of a rowboat tends a stall of salvaged wonders.
      “No refunds,” she clicks. “The tide keeps what it takes.” &nbsp; You have <b>🪙 ${G.gold}</b>.</p>
    <div class="shop-grid">${stock.cards.map(item).join('')}</div>
    <div class="choice-row">
      ${stock.relic ? `<div class="panel choice" style="width:280px">
        <div class="big-ico">${RELICS[stock.relic.id].icon}</div>
        <h3>${RELICS[stock.relic.id].name}</h3><p>${RELICS[stock.relic.id].text}</p>
        <button class="big-btn" id="buy-relic" ${stock.relic.sold || G.gold < stock.relic.price ? 'disabled' : ''}>
          ${stock.relic.sold ? 'Sold' : 'Buy relic · 🪙 ' + stock.relic.price}</button></div>` : ''}
      <div class="panel choice" style="width:280px">
        <div class="big-ico">✂️</div><h3>Burn a Page</h3>
        <p>Remove one card from your deck, forever. A lean deck is a fast deck.</p>
        <button class="big-btn" id="buy-remove" ${stock.removed || G.gold < stock.removePrice ? 'disabled' : ''}>
          ${stock.removed ? 'Done' : 'Remove a card · 🪙 ' + stock.removePrice}</button></div>
    </div>
    <button class="big-btn ghost" id="shop-leave" style="width:280px;margin-top:18px">Swim on →</button>
  </div>`);
  document.querySelectorAll('[data-buy]').forEach((b) => b.onclick = () => {
    const c = stock.cards[+b.dataset.buy];
    if (G.gold < c.price || c.sold) return;
    G.gold -= c.price; c.sold = true; G.deck.push({ id: c.id, up: false });
    sfx.gold(); toast(`Bought ${CARDS[c.id].name}`); showShop(stock);
  });
  const br = $('#buy-relic');
  if (br) br.onclick = () => {
    if (G.gold < stock.relic.price || stock.relic.sold) return;
    G.gold -= stock.relic.price; stock.relic.sold = true;
    G.relics.push(stock.relic.id);
    if (stock.relic.id === 'anchor') { G.maxHp += 12; G.hp += 12; }
    sfx.gold(); toast(`Relic: ${RELICS[stock.relic.id].name}`); showShop(stock);
  };
  $('#buy-remove').onclick = () => {
    if (G.gold < stock.removePrice || stock.removed) return;
    pickCardFromDeck('Choose a card to remove forever', () => true, (c, idx) => {
      G.gold -= stock.removePrice; stock.removed = true;
      G.deck.splice(idx, 1); toast(`Removed ${CARDS[c.id].name}`); showShop(stock);
    }, () => showShop(stock));
  };
  $('#shop-leave').onclick = showMap;
  saveRun();
}

function showEvent() {
  screen = 'event';
  const ev = pick(EVENTS);
  setStage(`
  <div class="center-col">
    <div style="font-size:64px">${ev.icon}</div>
    <h2>${ev.title}</h2>
    <p class="sub">${ev.body}</p>
    <div class="choice-row">
      ${ev.choices.map((ch, i) => `
        <div class="panel choice"><h3>${ch.label}</h3><p>${ch.hint}</p>
          <button class="big-btn" data-choice="${i}" ${ch.can && !ch.can(G) ? 'disabled' : ''}>Choose</button></div>`).join('')}
    </div>
  </div>`);
  document.querySelectorAll('[data-choice]').forEach((b) => b.onclick = () => {
    const msg = ev.choices[+b.dataset.choice].run(G);
    sfx.gold(); saveRun();
    if (G.hp <= 0) return gameOver(false);
    if (G.pendingRemove) {
      G.pendingRemove = false;
      toast(msg);
      return pickCardFromDeck('Choose a card to forget', () => true, (c, idx) => {
        G.deck.splice(idx, 1); toast(`Forgot ${CARDS[c.id].name}`); showMap();
      }, showMap);
    }
    setStage(`
    <div class="center-col"><div style="font-size:64px">${ev.icon}</div>
      <h2>${ev.title}</h2><p class="sub" style="font-size:17px;color:var(--ink)">${msg}</p>
      <button class="big-btn" id="ev-go" style="width:300px">Swim on →</button></div>`);
    $('#ev-go').onclick = showMap;
  });
}

/* deck picker overlay (upgrade / remove) */
let pickerCancel = null;
function pickCardFromDeck(title, filter, onPick, onCancel) {
  pickerCancel = () => { pickerCancel = null; if (onCancel) onCancel(); else showMap(); };
  const list = G.deck.map((c, i) => ({ c, i })).filter(({ c }) => filter(c));
  showOverlay(`<h2>${title}</h2>
    ${list.length ? `<div class="deck-grid">${list.map(({ c, i }) =>
      `<div data-pick="${i}">${cardHTML(c)}</div>`).join('')}</div>`
      : '<p style="color:var(--dim)">No eligible cards.</p>'}
    <button class="big-btn ghost" id="pick-cancel" style="width:240px;margin:20px auto 0">Cancel</button>`);
  document.querySelectorAll('[data-pick]').forEach((el) => {
    el.style.cursor = 'pointer';
    el.onclick = () => { pickerCancel = null; hideOverlay(); onPick(G.deck[+el.dataset.pick], +el.dataset.pick); };
  });
  $('#pick-cancel').onclick = () => { hideOverlay(); if (pickerCancel) pickerCancel(); };
}
function showOverlay(html) { $('#overlay-card').innerHTML = `<div class="panel">${html}</div>`; $('#overlay').classList.remove('hidden'); }
function hideOverlay() { $('#overlay').classList.add('hidden'); }

/* ---------------- cards in the DOM ---------------- */
function cardHTML(card, opts) {
  opts = opts || {};
  const c = CARDS[card.id];
  const rot = opts.rot ? `transform:rotate(${opts.rot}deg)` : '';
  return `<div class="card ${c.type} ${c.rarity === 'rare' ? 'rare' : ''} ${opts.cls || ''}"
      style="${rot}" ${opts.attrs || ''} title="${c.name}${card.up ? '+' : ''}">
    <div class="cost">${c.cost}</div>
    <div class="cname">${c.name}${card.up ? '+' : ''}</div>
    <div class="cart">${c.icon}</div>
    <div class="ctype">${c.type === 'atk' ? 'ATTACK' : c.type === 'skl' ? 'SKILL' : 'POWER'} · ${c.rarity.toUpperCase()}</div>
    <div class="ctext">${cardText(card.id, card.up)}</div>
    ${opts.key ? `<div class="key">${opts.key}</div>` : ''}
  </div>`;
}

/* ---------------- combat ---------------- */
function spawnEnemy(id) {
  const base = ENEMIES[id];
  const hp = ri(base.hp[0], base.hp[1]) + (G.depth > 8 && !base.boss ? 4 : 0);
  return { id, name: base.name, art: base.art, scale: base.scale, elite: !!base.elite, boss: !!base.boss,
           hp, maxHp: hp, block: 0, venom: hasRelic('vial') ? 3 : 0, weak: 0, exposed: 0, surge: 0,
           moveIdx: ri(0, base.moves.length - 1), moves: base.moves, dead: false };
}
function encounterFor(type) {
  if (type === 'boss') return ['cartog'];
  if (type === 'elite') return [pick(['kraken', 'warden'])];
  const act = G.depth <= 4 ? 0 : G.depth <= 8 ? 1 : 2;
  const pool = ACT_POOLS[act];
  const n = G.depth === 1 ? 1 : G.depth < 5 ? (rng() < 0.4 ? 2 : 1)
    : (rng() < 0.45 ? 2 : rng() < 0.3 ? 3 : 1);
  return Array.from({ length: n }, () => pick(pool));
}
function startCombat(type) {
  screen = 'combat';
  C = {
    type, turn: 0, energy: 0, maxEnergy: 3 + (hasRelic('brasslung') ? 1 : 0),
    drawPile: shuffle(G.deck.map((c) => ({ id: c.id, up: c.up }))),
    hand: [], discard: [], exhaust: [],
    block: hasRelic('barnacle2') ? 8 : 0,
    surge: 0, plating: 0, regen: 0, weak: 0, exposed: 0, venom: 0,
    enemies: encounterFor(type).map(spawnEnemy),
    over: false,
  };
  selectedCard = -1;
  renderCombat(`Depth ${G.depth} — ${type === 'boss' ? 'THE FIRST CARTOGRAPHER' : type === 'elite' ? 'ELITE' : 'COMBAT'}`);
  C._t = setTimeout(() => startTurn(), 650);
}
function drawCards(n) {
  for (let i = 0; i < n; i++) {
    if (C.hand.length >= 10) return;
    if (!C.drawPile.length) {
      if (!C.discard.length) return;
      C.drawPile = shuffle(C.discard); C.discard = [];
    }
    C.hand.push(C.drawPile.pop());
  }
}
function startTurn() {
  if (!C || C.over) return;
  C.turn++;
  // venom ticks on the player, regen heals, block resets then plating applies
  if (C.venom > 0) { hurtPlayer(G, C.venom); floater('player', `☠ ${C.venom}`, ''); C.venom--; }
  if (G.hp <= 0) return endCombat(false);
  if (C.regen > 0) healPlayer(G, C.regen);
  C.block = C.plating;
  C.energy = C.maxEnergy;
  drawCards(5 + (C.turn === 1 && hasRelic('eelheart') ? 1 : 0));
  busy = false;
  renderCombat(`— Turn ${C.turn} · your move —`);
}
function intentOf(e) {
  const m = e.moves[e.moveIdx % e.moves.length];
  if (m.k === 'atk') {
    let n = m.n + e.surge;
    if (e.weak > 0) n = Math.floor(n * 0.75);
    return { label: `⚔️ ${n}${m.hits > 1 ? '×' + m.hits : ''}`, calm: false, move: m };
  }
  if (m.k === 'block') return { label: `🛡️ ${m.n}`, calm: true, move: m };
  if (m.k === 'buff') return { label: `💪 +${m.n} Surge`, calm: true, move: m };
  if (m.k === 'venom') return { label: `☠ Venom ${m.n}`, calm: false, move: m };
  return { label: m.s === 'weak' ? `🌫️ Weak ${m.n}` : `🏮 Exposed ${m.n}`, calm: false, move: m };
}
function statusChips(o, isPlayer) {
  const chips = [];
  if (o.block > 0) chips.push(`<span class="chip block">🛡️ ${o.block}</span>`);
  if (o.surge > 0) chips.push(`<span class="chip buff">💪 Surge ${o.surge}</span>`);
  if (isPlayer && C.plating > 0) chips.push(`<span class="chip buff">🐚 Plating ${C.plating}</span>`);
  if (isPlayer && C.regen > 0) chips.push(`<span class="chip buff">🪷 Regen ${C.regen}</span>`);
  if (o.venom > 0) chips.push(`<span class="chip debuff">☠ Venom ${o.venom}</span>`);
  if (o.weak > 0) chips.push(`<span class="chip debuff">🌫️ Weak ${o.weak}</span>`);
  if (o.exposed > 0) chips.push(`<span class="chip debuff">🏮 Exposed ${o.exposed}</span>`);
  return chips.join('');
}
function renderCombat(banner) {
  if (!C) return;
  const targeting = selectedCard >= 0;
  const enemiesHTML = C.enemies.map((e, i) => {
    const intent = e.dead ? '' : intentOf(e);
    return `<div class="fighter enemy ${e.dead ? 'dead' : ''} ${targeting && !e.dead ? 'targetable' : ''}"
        id="enemy-${i}" data-enemy="${i}">
      ${targeting && !e.dead ? `<span class="keybadge">${'ABC'[i]}</span>` : ''}
      <div class="intent ${intent && intent.calm ? 'calm' : ''}" title="Intent: what it will do next">${e.dead ? '💀' : intent.label}</div>
      <div class="art">${artSVG(e.art, Math.round(150 * e.scale))}</div>
      <div class="nameplate">${e.name}</div>
      <div class="hpbar foe"><div class="fill" style="width:${clamp(e.hp / e.maxHp * 100, 0, 100)}%"></div>
        <span>${Math.max(0, e.hp)} / ${e.maxHp}</span></div>
      <div class="plate-row">${statusChips(e, false)}</div>
    </div>`;
  }).join('');
  const handHTML = C.hand.map((card, i) => {
    const c = CARDS[card.id];
    const rot = (i - (C.hand.length - 1) / 2) * 2.4;
    return cardHTML(card, {
      rot, key: i + 1,
      cls: (c.cost > C.energy ? 'unplayable ' : '') + (i === selectedCard ? 'selected' : ''),
      attrs: `data-hand="${i}"`,
    });
  }).join('');
  setStage(`
  <div id="combat">
    <div id="turnbanner">${banner || ''}</div>
    <div id="arena">
      <div class="fighter" id="player">
        <div class="intent calm" title="You">🤿 Maren Voss</div>
        <div class="art">${artSVG('diver', 168)}</div>
        <div class="nameplate">Cartographer-Diver</div>
        <div class="hpbar"><div class="fill" style="width:${clamp(G.hp / G.maxHp * 100, 0, 100)}%"></div>
          <span>${Math.max(0, G.hp)} / ${G.maxHp}</span></div>
        <div class="plate-row">${statusChips(C, true)}</div>
      </div>
      <div id="enemies">${enemiesHTML}</div>
    </div>
    <div id="handbar">
      <div style="display:flex;gap:12px;align-items:flex-end">
        <div class="pile"><div class="stack">${C.drawPile.length}</div>DRAW</div>
        <div id="energy"><div class="orb"><b>${C.energy}</b><small>BREATH</small></div>
          <span style="color:var(--dim);font-size:11px;font-weight:700">of ${C.maxEnergy}</span></div>
      </div>
      <div id="hand" class="${C.hand.length > 6 ? 'crowded' : ''}">${handHTML || '<p style="color:var(--dim);padding-bottom:60px">No cards in hand — end your turn (E).</p>'}</div>
      <div style="display:flex;gap:12px;align-items:flex-end">
        <button id="endturn" ${busy || C.over ? 'disabled' : ''}>End Turn ⏎</button>
        <div class="pile"><div class="stack">${C.discard.length}</div>DISCARD</div>
      </div>
    </div>
  </div>`);
  document.querySelectorAll('[data-hand]').forEach((el) => {
    el.onclick = () => clickCard(+el.dataset.hand);
  });
  document.querySelectorAll('[data-enemy]').forEach((el) => {
    el.onclick = () => {
      const idx = +el.dataset.enemy;
      if (selectedCard >= 0 && C.enemies[idx] && !C.enemies[idx].dead) playCard(selectedCard, idx);
    };
  });
  $('#endturn').onclick = endTurn;
}
function floater(who, text, cls) {
  const host = who === 'player' ? $('#player') : $('#enemy-' + who);
  if (!host) return;
  const f = document.createElement('div');
  f.className = 'floater ' + (cls || ''); f.textContent = text;
  f.style.left = (38 + Math.random() * 24) + '%';
  host.appendChild(f);
  setTimeout(() => f.remove(), 1100);
}
function clickCard(i) {
  if (busy || !C || C.over) return;
  const card = C.hand[i];
  if (!card) return;
  if (CARDS[card.id].cost > C.energy) { toast('Not enough Breath 🫧'); return; }
  if (needsTarget(card.id)) {
    const alive = C.enemies.map((e, j) => (e.dead ? -1 : j)).filter((j) => j >= 0);
    if (alive.length === 1) return playCard(i, alive[0]);
    selectedCard = selectedCard === i ? -1 : i;
    sfx.card(); renderCombat(selectedCard >= 0 ? 'Choose a target (click, or press A / B / C)' : '');
  } else {
    playCard(i, -1);
  }
}
function damageEnemy(e, idx, raw) {
  let n = raw + C.surge;
  if (C.weak > 0) n = Math.floor(n * 0.75);
  if (e.exposed > 0) n = Math.floor(n * 1.5);
  const blocked = Math.min(e.block, n);
  e.block -= blocked;
  const dealt = n - blocked;
  e.hp -= dealt;
  floater(idx, blocked && !dealt ? `🛡️ blocked` : `-${dealt}`, '');
  const el = $('#enemy-' + idx);
  if (el) { el.classList.remove('hit'); void el.offsetWidth; el.classList.add('hit'); }
  if (e.hp <= 0 && !e.dead) { e.dead = true; e.hp = 0; floater(idx, '💀 SLAIN', 'info'); }
  return e.dead;
}
function playCard(i, targetIdx) {
  if (busy || !C || C.over) return;
  const card = C.hand[i];
  if (!card) return;
  const def = CARDS[card.id];
  if (def.cost > C.energy) { toast('Not enough Breath 🫧'); return; }
  if (needsTarget(card.id) && (targetIdx < 0 || !C.enemies[targetIdx] || C.enemies[targetIdx].dead)) return;
  const f = Object.assign({}, def.fx, card.up ? def.up : {});
  C.energy -= def.cost;
  C.hand.splice(i, 1);
  selectedCard = -1;
  G.stats.cardsPlayed++;
  sfx.card();
  const target = targetIdx >= 0 ? C.enemies[targetIdx] : null;
  let killedTarget = false;
  if (f.dmg && target && !target.dead) {
    sfx.hit();
    for (let h = 0; h < (f.hits || 1) && !target.dead; h++) killedTarget = damageEnemy(target, targetIdx, f.dmg);
  }
  if (f.allDmg) { sfx.hit(); C.enemies.forEach((e, j) => { if (!e.dead) damageEnemy(e, j, f.allDmg); }); }
  if (target && !target.dead) {
    if (f.venom) { target.venom += f.venom; floater(targetIdx, `☠ +${f.venom}`, 'info'); }
    if (f.weak) { target.weak += f.weak; floater(targetIdx, `🌫️ Weak`, 'info'); }
    if (f.exposed) { target.exposed += f.exposed; floater(targetIdx, `🏮 Exposed`, 'info'); }
  }
  if (f.allWeak) C.enemies.forEach((e) => { if (!e.dead) e.weak += f.allWeak; });
  if (f.allExposed) C.enemies.forEach((e) => { if (!e.dead) e.exposed += f.allExposed; });
  if (f.block) { C.block += f.block; sfx.block(); floater('player', `🛡️ +${f.block}`, 'good'); }
  if (f.blockPerEnemy) {
    const n = f.blockPerEnemy * C.enemies.filter((e) => !e.dead).length;
    C.block += n; sfx.block(); floater('player', `🛡️ +${n}`, 'good');
  }
  if (f.energy) { C.energy += f.energy; floater('player', `🫧 +${f.energy}`, 'good'); }
  if (f.killEnergy && killedTarget) { C.energy += f.killEnergy; floater('player', `🫧 +${f.killEnergy}`, 'good'); }
  if (f.heal) { healPlayer(G, f.heal); floater('player', `❤️ +${f.heal}`, 'good'); }
  if (f.gold) { G.gold += f.gold; G.stats.goldEarned += f.gold; sfx.gold(); floater('player', `🪙 +${f.gold}`, 'info'); }
  if (f.surge) { C.surge += f.surge; floater('player', `💪 Surge ${C.surge}`, 'good'); }
  if (f.plating) { C.plating += f.plating; floater('player', `🐚 Plating ${C.plating}`, 'good'); }
  if (f.regen) { C.regen += f.regen; floater('player', `🪷 Regen ${C.regen}`, 'good'); }
  if (f.draw) drawCards(f.draw);
  if (def.type === 'pow' || f.exhaustSelf) C.exhaust.push(card); else C.discard.push(card);
  renderCombat('');
  checkCombatEnd();
}
function checkCombatEnd() {
  if (!C || C.over) return true;
  if (G.hp <= 0) { endCombat(false); return true; }
  if (C.enemies.every((e) => e.dead)) { endCombat(true); return true; }
  return false;
}
function damagePlayer(raw) {
  let n = raw;
  if (C.exposed > 0) n = Math.floor(n * 1.5);
  const blocked = Math.min(C.block, n);
  C.block -= blocked;
  const dealt = n - blocked;
  if (dealt > 0) { hurtPlayer(G, dealt); sfx.hurt(); floater('player', `-${dealt}`, ''); }
  else { sfx.block(); floater('player', '🛡️ blocked', 'good'); }
  const el = $('#player');
  if (el && dealt > 0) { el.classList.remove('hit'); void el.offsetWidth; el.classList.add('hit'); }
}
async function endTurn() {
  if (busy || !C || C.over) return;
  busy = true; selectedCard = -1;
  C.discard.push(...C.hand); C.hand = [];
  renderCombat('— the deep moves —');
  await wait(480);
  if (!C || C.over) return;   // abandoned mid-phase
  for (let i = 0; i < C.enemies.length; i++) {
    if (!C) return;
    const e = C.enemies[i];
    if (e.dead) continue;
    // venom ticks at the start of the enemy's act
    if (e.venom > 0) {
      e.hp -= e.venom; floater(i, `☠ -${e.venom}`, '');
      e.venom--;
      if (e.hp <= 0) { e.dead = true; e.hp = 0; floater(i, '💀 SLAIN', 'info'); }
      renderCombat('— the deep moves —');
      await wait(420);
      if (checkCombatEnd()) return;   // venom can end the fight mid-phase
      if (e.dead) continue;
    }
    e.block = 0;
    const m = e.moves[e.moveIdx % e.moves.length];
    e.moveIdx++;
    if (m.k === 'atk') {
      let n = m.n + e.surge;
      if (e.weak > 0) n = Math.floor(n * 0.75);
      for (let h = 0; h < (m.hits || 1); h++) { damagePlayer(n); renderCombat('— the deep moves —'); await wait(340); }
    } else if (m.k === 'block') { e.block += m.n; floater(i, `🛡️ +${m.n}`, 'info'); }
    else if (m.k === 'buff') { e.surge += m.n; floater(i, `💪 Surge ${e.surge}`, 'info'); }
    else if (m.k === 'venom') { C.venom += m.n; floater('player', `☠ Venom ${C.venom}`, ''); }
    else if (m.k === 'debuff' && m.s === 'weak') { C.weak += m.n; floater('player', '🌫️ Weak', ''); }
    else if (m.k === 'debuff') { C.exposed += m.n; floater('player', '🏮 Exposed', ''); }
    renderCombat('— the deep moves —');
    if (G.hp <= 0) { endCombat(false); return; }
    await wait(420);
  }
  // statuses decay
  C.enemies.forEach((e) => { if (e.weak > 0) e.weak--; if (e.exposed > 0) e.exposed--; });
  if (C.weak > 0) C.weak--;
  if (C.exposed > 0) C.exposed--;
  if (checkCombatEnd()) return;
  startTurn();
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function endCombat(won) {
  if (!C || C.over) return;
  C.over = true; busy = false;
  const type = C.type;
  renderCombat(won ? '— the water stills —' : '— darkness —');
  setTimeout(() => {
    if (!C) return;   // abandoned during the outro
    if (!won) return gameOver(false);
    G.stats.combats++;
    if (type === 'elite') G.stats.elites++;
    let gold = type === 'boss' ? 0 : type === 'elite' ? ri(38, 55) : ri(16, 30);
    if (hasRelic('sextant')) gold = Math.round(gold * 1.4);
    G.gold += gold; G.stats.goldEarned += gold;
    if (hasRelic('pearl')) healPlayer(G, 4);
    sfx.win();
    if (type === 'boss') return gameOver(true);
    showReward(type, gold);
  }, 900);
}
function showReward(type, gold) {
  screen = 'reward';
  const n = hasRelic('compass') ? 4 : 3;
  const choices = sample(REWARD_POOL, n).map((id) => ({ id, up: rng() < 0.12 }));
  const relicMsg = type === 'elite' ? gainRelic(G) : null;
  setStage(`
  <div class="center-col">
    <h2>${type === 'elite' ? '💀 Elite Slain!' : '⚔️ Victory'}</h2>
    <p class="sub">Salvage recovered: <b>🪙 +${gold}</b>${hasRelic('pearl') ? ' · Moon Pearl heals 4' : ''}
      ${relicMsg ? '<br>' + relicMsg : ''}<br>Choose a card for your deck, or skip.</p>
    <div class="card-row">
      ${choices.map((c, i) => `<div data-reward="${i}">${cardHTML(c)}</div>`).join('')}
    </div>
    <button class="big-btn ghost" id="reward-skip" style="width:300px">Skip — keep the deck lean</button>
  </div>`);
  document.querySelectorAll('[data-reward]').forEach((el) => {
    el.style.cursor = 'pointer';
    el.onclick = () => {
      const c = choices[+el.dataset.reward];
      G.deck.push(c); sfx.gold(); toast(`Added ${CARDS[c.id].name}${c.up ? '+' : ''}`);
      saveRun(); showMap();
    };
  });
  $('#reward-skip').onclick = () => { saveRun(); showMap(); };
  saveRun();
}
function gameOver(won) {
  screen = 'over'; G.over = true; clearSave();
  if (won) sfx.win(); else sfx.lose();
  setStage(`
  <div class="center-col">
    <div style="font-size:72px">${won ? '👑' : '🌊'}</div>
    <h2>${won ? 'The Atlas Is Complete' : 'The Deep Keeps You'}</h2>
    <p class="sub">${won
      ? 'The First Cartographer bows and hands you the final page. Every trench, charted. Every light, accounted for. You rise toward a sun you had almost forgotten.'
      : 'Your lantern dims at depth ' + G.depth + '. Somewhere above, the atlas gains a new blank page — and your name in the margin.'}</p>
    <div class="stats-row">
      <div class="stat"><b>${G.stats.deepest}/12</b><span>DEPTH</span></div>
      <div class="stat"><b>${G.stats.combats}</b><span>COMBATS WON</span></div>
      <div class="stat"><b>${G.stats.elites}</b><span>ELITES SLAIN</span></div>
      <div class="stat"><b>${G.deck.length}</b><span>DECK SIZE</span></div>
      <div class="stat"><b>${G.relics.length}</b><span>RELICS</span></div>
      <div class="stat"><b>${G.stats.cardsPlayed}</b><span>CARDS PLAYED</span></div>
    </div>
    <p class="seedline">Seed ${G.seed}</p>
    <button class="big-btn" id="again" style="width:340px">🤿 &nbsp;Dive again</button>
    <button class="big-btn ghost" id="to-title" style="width:340px">Title screen</button>
  </div>`);
  $('#again').onclick = () => { newRun((Math.random() * 1e9) >>> 0); saveRun(); showMap(); };
  $('#to-title').onclick = showTitle;
}

/* ---------------- overlays, keys, backdrop ---------------- */
function showDeck() {
  if (!G) return;
  const sorted = G.deck.slice().sort((a, b) => CARDS[a.id].name.localeCompare(CARDS[b.id].name));
  showOverlay(`<h2>Your Deck (${G.deck.length} cards)</h2>
    <div class="deck-grid">${sorted.map((c) => cardHTML(c)).join('')}</div>
    ${G.relics.length ? `<h2 style="margin-top:22px">Relics</h2><p style="color:var(--dim);line-height:1.8">
      ${G.relics.map((id) => `${RELICS[id].icon} <b style="color:var(--ink)">${RELICS[id].name}</b> — ${RELICS[id].text}`).join('<br>')}</p>` : ''}
    <button class="big-btn" id="deck-close" style="width:240px;margin:22px auto 0">Close (Esc)</button>`);
  $('#deck-close').onclick = hideOverlay;
}
function showHelp() {
  showOverlay(`<h2>How to play Tidebound</h2>
  <div class="help-cols">
    <div><b>Goal.</b> Descend 12 depths and defeat <b>The First Cartographer</b>. Death is permanent; the map, deck and relics change every run (seeded).</div>
    <div><b>Breath 🫧</b> is your energy: 3 per turn. Cards cost Breath; unspent Breath is lost. You draw 5 cards a turn; the rest are discarded.</div>
    <div><b>Intents.</b> The badge above each enemy shows its next move — ⚔️ attack (with damage), 🛡️ block, 💪 buff, ☠ venom, 🌫️/🏮 debuff. Plan around it.</div>
    <div><b>Block 🛡️</b> absorbs damage, then resets at the start of your turn (Plating re-applies itself).</div>
    <div><b>Venom ☠</b> deals its value in damage each turn, then fades by 1. It ignores Block.</div>
    <div><b>Weak 🌫️</b> makes attacks deal 25% less. <b>Exposed 🏮</b> makes the victim take 50% more. <b>Surge 💪</b> adds damage to every hit.</div>
    <div><b>Deckbuilding.</b> Win combats to draft 1 of 3 cards (or skip — lean decks cycle faster). Elites drop relics. Air pockets heal or upgrade; markets sell cards, relics and card removal.</div>
    <div><b>Controls.</b> Click a card, then click a target. Keys <b>1–9</b> play cards, <b>A/B/C</b> choose targets, <b>E</b> ends the turn, <b>D</b> shows your deck, <b>Esc</b> closes panels.</div>
  </div>
  <button class="big-btn" id="help-close" style="width:240px;margin:22px auto 0">Back to the deep</button>`);
  $('#help-close').onclick = hideOverlay;
}
document.addEventListener('keydown', (ev) => {
  const k = ev.key.toLowerCase();
  if (k === 'escape') {
    hideOverlay();
    if (pickerCancel) pickerCancel();
    else if (selectedCard >= 0) { selectedCard = -1; renderCombat(''); }
    return;
  }
  if (!$('#overlay').classList.contains('hidden')) return;
  if (k === 'd' && G && screen !== 'title') return showDeck();
  if (k === '?' || k === 'h') return showHelp();
  if (screen !== 'combat' || !C || busy || C.over) return;
  if (k >= '1' && k <= '9') clickCard(+k - 1);
  else if (k === 'e' || k === ' ') { ev.preventDefault(); endTurn(); }
  else if (selectedCard >= 0 && 'abc'.includes(k)) {
    const idx = 'abc'.indexOf(k);
    if (C.enemies[idx] && !C.enemies[idx].dead) playCard(selectedCard, idx);
  }
});
$('#btn-deck').onclick = showDeck;
$('#btn-help').onclick = showHelp;
$('#btn-sound').onclick = (e) => { soundOn = !soundOn; e.target.textContent = soundOn ? '♪' : '✕'; };
$('#btn-abandon').onclick = () => {
  if (!G || screen === 'title') return;
  showOverlay(`<h2>Abandon this dive?</h2>
    <p style="color:var(--dim);line-height:1.6">Maren surfaces empty-handed. The run and its save are lost.</p>
    <button class="big-btn" id="ab-yes" style="margin-top:18px">Abandon run</button>
    <button class="big-btn ghost" id="ab-no">Keep diving</button>`);
  $('#ab-yes').onclick = () => {
    hideOverlay(); G.over = true; clearSave();
    C = null; busy = false; selectedCard = -1;   // kill any pending combat timers' effect
    showTitle();
  };
  $('#ab-no').onclick = hideOverlay;
};
$('#overlay').addEventListener('click', (ev) => {
  if (ev.target.id === 'overlay') { hideOverlay(); if (pickerCancel) pickerCancel(); }
});

function makeBackdrop() {
  const b = $('#bubbles'), p = $('#plankton');
  let bh = '', ph = '';
  for (let i = 0; i < 26; i++) {
    const s = 4 + Math.random() * 14;
    bh += `<span style="left:${Math.random() * 100}%;width:${s}px;height:${s}px;
      animation-duration:${9 + Math.random() * 14}s;animation-delay:${-Math.random() * 16}s"></span>`;
  }
  for (let i = 0; i < 40; i++) {
    const s = 2 + Math.random() * 3;
    ph += `<span style="left:${Math.random() * 100}%;top:${Math.random() * 100}%;width:${s}px;height:${s}px;
      animation-duration:${3 + Math.random() * 5}s"></span>`;
  }
  b.innerHTML = bh; p.innerHTML = ph;
}

/* ---------------- deterministic screenshot scenes ----------------
   ?shot=start|map|combat|boss&seed=N renders a fixed scene and sets
   window.__shotReady so the kit's screenshot tooling can capture it. */
function shotScene(kind, seed) {
  newRun(seed);
  if (kind === 'start') { showTitle(); }
  else if (kind === 'map') {
    G.visited = ['0:1', '1:1', '2:2']; G.node = '2:2'; G.depth = 3;
    G.gold = 164; G.hp = 58;
    G.relics = ['brasslung', 'pearl'];
    showMap();
  } else if (kind === 'combat' || kind === 'boss') {
    G.depth = kind === 'boss' ? 12 : 6;
    G.hp = kind === 'boss' ? 49 : 61; G.gold = 212;
    G.relics = ['brasslung', 'vial', 'pearl'];
    G.deck.push({ id: 'maelstrom', up: true }, { id: 'venomtip', up: false },
                { id: 'barnacle', up: false }, { id: 'pressure', up: false });
    startCombat(kind === 'boss' ? 'boss' : 'elite');
    // freeze a lively mid-fight tableau instead of the opening draw
    clearTimeout(C._t);
    C.turn = 3; C.energy = 3; C.block = 9; C.surge = 2; C.plating = 3;
    C.enemies.forEach((e, i) => { e.hp = Math.round(e.maxHp * (kind === 'boss' ? 0.62 : 0.55)); e.venom = 4; e.exposed = 1; });
    if (kind === 'combat') {
      C.enemies.push(spawnEnemy('jelly'));
      C.enemies[1].hp = 14; C.enemies[1].weak = 1;
    }
    C.hand = [{ id: 'maelstrom', up: true }, { id: 'harpoon', up: false }, { id: 'brace', up: true },
              { id: 'venomtip', up: false }, { id: 'flare', up: false }];
    C.discard = [{ id: 'chart', up: false }, { id: 'brace', up: false }];
    renderCombat(kind === 'boss' ? '— Turn 3 · the atlas trembles —' : '— Turn 3 · your move —');
  }
  window.__shotReady = true;
}

/* ---------------- boot ---------------- */
makeBackdrop();
const shot = params.get('shot');
if (shot) shotScene(shot, parseInt(params.get('seed') || '1', 10) || 1);
else showTitle();
