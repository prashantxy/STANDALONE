import * as THREE from 'three';
import { G, RES_KEYS, RES_NAMES, canAfford, spend, costText, isNight, Res } from '../state';
import { Input } from '../core/input';
import { BUILD_ORDER, DEFS } from '../fortress/structures';
import { icon } from './icons';
import { SOLDIERS, SoldierKind, recruit, soldierCap, orderAll, Order } from '../actors/soldier';
import { WEAPONS } from '../actors/player';
import { REGIONS, HALF, heightAt, slopeAt, roadDist } from '../world/terrain';
import { CLANS, type Clan } from '../game/forts';
import { angleDiff } from '../core/util';
import { save, clearSave } from '../game/save';

type MenuName = 'build' | 'troops' | 'smith' | 'map' | 'pause' | 'lore' | 'help';

const h = (tag: string, cls = '', html = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; return e; };
const RES_COLORS: Record<string, string> = { wood: '#9a7650', stone: '#9a9a96', iron: '#7d8794', food: '#b39a5a', gold: '#d6b25e', aether: '#6fc6f0' };
const ROMAN = ['', 'I', 'II', 'III', 'IV'];

export const SMITH_COSTS: Partial<Res>[] = [{ iron: 15, gold: 25 }, { iron: 30, gold: 45, aether: 1 }, { iron: 50, gold: 80, aether: 2 }];

export class UI {
  root = document.getElementById('ui')!;
  menu: MenuName | null = null;
  private els: Record<string, HTMLElement> = {};
  private alerts: { el: HTMLElement; t: number }[] = [];
  private floats: { el: HTMLElement; pos: THREE.Vector3; t: number }[] = [];
  private cineT = 0;
  private mapBase: HTMLCanvasElement | null = null;
  private mapT = 0;
  private confirmNew = false;
  private savedT = 0;
  private fadeCb: (() => void) | null = null;
  private fadeT = -1;
  private v = new THREE.Vector3();

  build() {
    const r = this.root;
    r.innerHTML = '';
    const mk = (name: string, cls: string, parent: HTMLElement = r, html = '') => { const e = h('div', cls, html); parent.appendChild(e); this.els[name] = e; return e; };
    mk('vignette', 'vignette');
    mk('danger', 'danger');
    const vit = mk('vitals', 'panel vitals');
    vit.innerHTML = `<div class="who"><span class="seal" lang="ja">高</span>Takamine</div>
      <div class="bar hp"><i></i><span></span></div>
      <div class="bar st"><i></i></div>
      <div class="weapons"></div>`;
    mk('res', 'panel res');
    mk('compass', 'compass', r, '<div class="strip"></div><div class="notch"></div>');
    mk('alerts', 'alerts');
    mk('obj', 'panel objective');
    mk('fort', 'panel fort', r, `<div class="ft-row"><span class="ft-title">The Stronghold</span><span class="ft-status"></span></div>
      <div class="bar wall"><i></i></div><div class="cap"><div class="bar heart"><i></i></div></div><div class="ft-time"></div>`);
    mk('army', 'panel army');
    mk('prompt', 'prompt', r, '<div class="p1"></div><div class="p2"></div>');
    mk('cross', 'cross');
    mk('floats', 'floats');
    mk('letter', 'letterbox', r, '<div class="lb top"></div><div class="lb bot"></div><div class="cine"><h1></h1><p></p></div>');
    mk('fade', 'fade');
    mk('lock', 'lockhint', r, 'Click to take control');
    mk('menu', 'menu hidden');
    mk('saved', 'savedtag', r, 'Saved');
    mk('build', 'buildhint hidden');
  }

  blocking() { return !!G.titleMode || (this.menu !== null && this.menu !== 'map'); }
  paused() { return this.menu === 'pause' || this.menu === 'lore' || this.menu === 'help' || this.menu === 'map'; }

  // ---------- notifications ----------
  alert(text: string, urgent = false) {
    const el = h('div', `alert${urgent ? ' urgent' : ''}`, text);
    if (urgent) el.insertAdjacentHTML('afterbegin', icon('alert'));
    this.els.alerts.prepend(el);
    this.alerts.unshift({ el, t: urgent ? 6 : 4 });
    while (this.alerts.length > 5) { const a = this.alerts.pop()!; a.el.remove(); }
  }
  cinematic(title: string, sub: string, dur = 3) {
    const l = this.els.letter;
    l.querySelector('h1')!.textContent = title;
    l.querySelector('p')!.textContent = sub;
    l.classList.add('on');
    this.cineT = dur;
  }
  floatText(text: string, pos: THREE.Vector3, color = '#e8d6b0') {
    const el = h('div', 'float', text);
    el.style.color = color;
    this.els.floats.appendChild(el);
    this.floats.push({ el, pos: pos.clone(), t: 1.2 });
    if (this.floats.length > 30) { const f = this.floats.shift()!; f.el.remove(); }
  }
  damageFlash(v: number) {
    const e = this.els.vignette;
    e.style.transition = 'none';
    e.style.opacity = String(Math.min(0.9, 0.35 + v));
    requestAnimationFrame(() => { e.style.transition = 'opacity 0.8s'; e.style.opacity = '0'; });
  }
  fade(cb: () => void) { this.fadeCb = cb; this.fadeT = 0; }
  saved() { this.savedT = 1.6; }
  showLore(title: string, text: string) {
    this.open('lore');
    this.els.menu.innerHTML = `<div class="m-head"><h2>${title}</h2></div><div class="lore">${text}</div><div class="m-foot"><button data-a="close">Close [E]</button></div>`;
    this.wire();
  }

  // ---------- menus ----------
  open(m: MenuName) {
    if (m === 'build' && G.flags.owner !== 'player') { this.alert('You cannot build while the Stronghold is occupied'); return; }
    this.menu = m;
    G.build.end();
    Input.unlock();
    this.els.menu.classList.remove('hidden');
    this.els.menu.className = `menu m-${m}`;
    this.renderMenu();
  }
  close() {
    this.menu = null;
    this.els.menu.classList.add('hidden');
    this.confirmNew = false;
  }
  toggle(m: MenuName) { if (this.menu === m) this.close(); else this.open(m); }

  private wire() {
    this.els.menu.querySelectorAll<HTMLElement>('[data-a]').forEach((b) => {
      b.onclick = (ev) => { ev.stopPropagation(); G.audio.ui(); this.action(b.dataset.a!, b.dataset.v); };
    });
  }

  private action(a: string, v?: string) {
    switch (a) {
      case 'close': this.close(); if (!G.titleMode) Input.lock(); break;
      case 'build': G.build.begin(v as never); Input.lock(); break;
      case 'recruit': {
        const k = v as SoldierKind;
        const alive = G.soldiers.filter((s) => !s.dead).length;
        if (alive >= soldierCap()) { this.alert('No room: build or upgrade barracks, or rescue survivors'); G.audio.deny(); break; }
        if (!spend(SOLDIERS[k].cost)) { this.alert(`Needs ${costText(SOLDIERS[k].cost)}`); G.audio.deny(); break; }
        const at: [number, number] = G.flags.owner === 'player' ? [-17, 10] : [G.world.campX, G.world.campZ + 3];
        recruit(k, at[0], at[1]);
        this.alert(`${SOLDIERS[k].name} joins your ranks`);
        this.renderMenu();
        break;
      }
      case 'order': orderAll(v as Order, v === 'walls' ? ['archer'] : undefined); this.alert(ORDER_TEXT[v as Order]); this.renderMenu(); break;
      case 'smith': {
        const kind = v as 'weaponTier' | 'armorTier';
        const tier = G.flags[kind];
        const cost = SMITH_COSTS[tier];
        if (!cost) break;
        if (G.structures.best('blacksmith') < tier + 1) { this.alert(`Requires a level ${tier + 1} blacksmith`); G.audio.deny(); break; }
        if (!spend(cost)) { this.alert(`Needs ${costText(cost)}`); G.audio.deny(); break; }
        G.flags[kind]++;
        G.audio.clang(); G.audio.chime();
        this.alert(kind === 'weaponTier' ? `Weapons reforged: tier ${ROMAN[G.flags.weaponTier + 1]}` : `Armour reforged: tier ${ROMAN[G.flags.armorTier + 1]}`);
        this.renderMenu();
        break;
      }
      case 'resume': this.close(); Input.lock(); break;
      case 'save': save(); this.alert('Game saved'); break;
      case 'help': this.open('help'); break;
      case 'back': if (G.titleMode) this.close(); else this.open('pause'); break;
      case 'new':
        if (!this.confirmNew) { this.confirmNew = true; this.renderMenu(); break; }
        clearSave(); G.running = false; location.reload(); break;
      case 'sens': break;
      case 'quality': G.quality.cycle(); this.renderMenu(); break;
    }
  }

  renderMenu() {
    const m = this.menu;
    const el = this.els.menu;
    if (!m) return;
    if (m === 'build') {
      el.innerHTML = `<div class="m-head"><h2>Fortify</h2><span class="m-sub">Aim with the camera, place with LMB. Builds faster when you stand near.</span><button class="x" data-a="close" aria-label="Close">${icon('close')}</button></div>
        <div class="cards">${BUILD_ORDER.map((k) => { const d = DEFS[k]; const ok = canAfford(d.cost);
          return `<button class="card ${ok ? '' : 'poor'}" data-a="build" data-v="${k}"><b>${d.name}</b><span>${d.desc}</span><em>${costText(d.cost)}</em><small>HP ${d.hp[0]}${d.up.length ? ` · up to Lv ${d.up.length + 1}` : ''}</small></button>`; }).join('')}</div>
        <div class="m-foot">Damaged or ruined sections: walk up and press <kbd>E</kbd> to repair or rebuild. <kbd>U</kbd> upgrades.</div>`;
    } else if (m === 'troops') {
      const alive = G.soldiers.filter((s) => !s.dead);
      const cap = soldierCap();
      const counts = Object.keys(SOLDIERS).map((k) => [k, alive.filter((s) => s.kind === k)] as const);
      const orders: Order[] = G.flags.owner === 'player' ? ['gate', 'keep', 'walls', 'follow'] : ['camp', 'follow'];
      el.innerHTML = `<div class="m-head"><h2>${G.flags.owner === 'player' ? 'Muster' : 'Rally the Survivors'}</h2><span class="m-sub">${alive.length} / ${cap} soldiers · capacity grows with barracks and rescued survivors</span><button class="x" data-a="close" aria-label="Close">${icon('close')}</button></div>
        <div class="cards">${(Object.keys(SOLDIERS) as SoldierKind[]).map((k) => { const d = SOLDIERS[k]; const ok = canAfford(d.cost) && alive.length < cap;
          return `<button class="card ${ok ? '' : 'poor'}" data-a="recruit" data-v="${k}"><b>${d.name}</b><span>${d.desc}</span><em>${costText(d.cost)}</em><small>HP ${d.hp} · DMG ${d.dmg}</small></button>`; }).join('')}</div>
        <h3>Orders</h3><div class="orders">${orders.map((o) => `<button data-a="order" data-v="${o}">${ORDER_LABEL[o]}</button>`).join('')}</div>
        <h3>Roster</h3><div class="roster">${counts.filter(([, l]) => l.length).map(([k, l]) => `<div><b>${l.length}× ${SOLDIERS[k as SoldierKind].name}</b><span>${l.map((s) => s.station ? 'tower' : s.order).join(', ')}</span><i style="width:${Math.round(l.reduce((a, s) => a + s.hp / s.maxHp, 0) / l.length * 100)}%"></i></div>`).join('') || '<div class="empty">No soldiers. The walls are empty.</div>'}</div>`;
    } else if (m === 'smith') {
      const lvl = G.structures.best('blacksmith');
      const row = (kind: 'weaponTier' | 'armorTier', label: string, effect: string) => {
        const t = G.flags[kind];
        const cost = SMITH_COSTS[t];
        return `<div class="smith-row"><div><b>${label} · Tier ${ROMAN[t + 1]}</b><span>${effect}</span></div>${cost ? `<button data-a="smith" data-v="${kind}" class="${canAfford(cost) && lvl >= t + 1 ? '' : 'poor'}">Forge tier ${ROMAN[t + 2]} · ${costText(cost)}${lvl < t + 1 ? ` (needs forge Lv ${t + 1})` : ''}</button>` : '<button class="poor">Mastered</button>'}</div>`;
      };
      el.innerHTML = `<div class="m-head"><h2>The Forge</h2><span class="m-sub">Forge level ${lvl}</span><button class="x" data-a="close" aria-label="Close">${icon('close')}</button></div>
        ${row('weaponTier', 'Weapons', `+${G.flags.weaponTier * 25}% damage with every weapon`)}
        ${row('armorTier', 'Armour', `-${G.flags.armorTier * 12}% damage taken`)}`;
    } else if (m === 'pause') {
      el.innerHTML = `<div class="m-head"><h2>Paused</h2><span class="m-sub">Day ${G.time.day} · ${G.flags.siegesWon} sieges broken · ${G.flags.falls} falls</span></div>
        <div class="col"><button data-a="resume">${icon('resume')}Resume</button><button data-a="save">${icon('save')}Save game</button><button data-a="help">${icon('controls')}Controls</button><button data-a="quality">${icon('graphics')}Graphics<span class="btn-meta">${G.quality.label}</span></button>
        <label class="sens">Mouse sensitivity <input type="range" min="0.3" max="2.5" step="0.1" value="${G.cam.sens}"></label>
        <button data-a="new" class="danger-btn">${icon('restart')}${this.confirmNew ? 'Click again: erase save and start over' : 'New game'}</button></div>`;
      const inp = el.querySelector('input')!;
      inp.oninput = () => { G.cam.sens = Number(inp.value); };
    } else if (m === 'help') {
      el.innerHTML = `<div class="m-head"><h2>Controls</h2><button class="x" data-a="back">×</button></div>${HELP}<div class="m-foot"><button data-a="back">Back</button></div>`;
    } else if (m === 'map') {
      el.innerHTML = `<div class="m-head"><h2>The Marches</h2><span class="m-sub">Only what you have seen is drawn</span><button class="x" data-a="close" aria-label="Close">${icon('close')}</button></div><canvas width="660" height="660"></canvas><div class="legend"><span class="lg you"></span>You <span class="lg obj"></span>Objective <span class="lg res"></span>Resource <span class="lg foe"></span>Enemy <span class="lg ally"></span>Soldier</div>`;
      this.drawMap();
    }
    this.wire();
  }

  // ---------- map ----------
  private makeMapBase() {
    const S = 442;
    const c = document.createElement('canvas'); c.width = c.height = S;
    const g = c.getContext('2d')!;
    const img = g.createImageData(S, S);
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const x = i - HALF, z = j - HALF;
      const hh = heightAt(x, z), sl = slopeAt(x, z);
      let r = 52 + hh * 1.4, gg = 58 + hh * 1.3, b = 44 + hh * 1.2;
      if (sl > 0.6) { r += 25; gg += 22; b += 24; }
      if (roadDist(x, z) < 2.2) { r = 112; gg = 96; b = 74; }
      const k = (j * S + i) * 4;
      img.data[k] = Math.min(255, r); img.data[k + 1] = Math.min(255, gg); img.data[k + 2] = Math.min(255, b); img.data[k + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    this.mapBase = c;
  }
  private drawMap() {
    const cv = this.els.menu.querySelector('canvas');
    if (!cv) return;
    if (!this.mapBase) this.makeMapBase();
    const g = cv.getContext('2d')!;
    const S = cv.width, k = S / (HALF * 2);
    const tx = (x: number) => (x + HALF) * k, tz = (z: number) => (z + HALF) * k;
    g.drawImage(this.mapBase!, 0, 0, S, S);
    // fog of war
    const E = 64, cs = S / E;
    g.fillStyle = 'rgba(8,9,12,0.86)';
    for (let j = 0; j < E; j++) for (let i = 0; i < E; i++) if (!G.explored[j * E + i]) g.fillRect(i * cs, j * cs, cs + 0.5, cs + 0.5);
    const seen = (x: number, z: number) => G.explored[Math.floor((z + HALF) / (HALF * 2) * E) * E + Math.floor((x + HALF) / (HALF * 2) * E)] === 1;
    // structures
    for (const s of G.structures.list) {
      if (!seen(s.x, s.z)) continue;
      g.fillStyle = s.destroyed ? '#5a4a40' : s.enemyHeld ? '#a33' : s.hp / s.maxHp < 0.4 ? '#b08a50' : '#d8d2c4';
      g.fillRect(tx(s.x - s.wc), tz(s.z - s.dc), s.wc * 2 * k, s.dc * 2 * k);
    }
    g.fillStyle = G.flags.owner === 'player' ? '#6fc6f0' : '#e0442a';
    g.fillRect(tx(-11), tz(-23), 22 * k, 14 * k);
    // clan castles (always known: every lord knows where his rivals sit)
    for (const f of G.forts.list) {
      g.fillStyle = f.owner === 'player' ? '#efe9df' : CLANS[f.owner as Clan].color;
      g.save(); g.translate(tx(f.x), tz(f.z)); g.rotate(-f.rot); g.fillRect(-16 * k, -16 * k, 32 * k, 32 * k); g.restore();
      g.fillStyle = 'rgba(0,0,0,0.6)'; g.font = '500 11px "Inter Tight", system-ui, sans-serif'; g.textAlign = 'center';
      g.fillText(f.name, tx(f.x) + 1, tz(f.z) + 22 * k + 9);
      g.fillStyle = f.owner === 'player' ? '#efe9df' : CLANS[f.owner as Clan].color; g.fillText(f.name, tx(f.x), tz(f.z) + 22 * k + 8);
      if (f.raidBy) { g.strokeStyle = '#ff3b2f'; g.lineWidth = 2; g.strokeRect(tx(f.x) - 20 * k, tz(f.z) - 20 * k, 40 * k, 40 * k); }
    }
    // resources
    for (const n of G.world.nodes) if (seen(n.x, n.z) && n.obj.visible) { g.fillStyle = RES_COLORS[n.res]; g.beginPath(); g.arc(tx(n.x), tz(n.z), 3, 0, 7); g.fill(); }
    // labels
    g.font = '500 12px "Inter Tight", system-ui, sans-serif'; g.textAlign = 'center';
    for (const r of REGIONS) {
      if (!G.flags.discovered.includes(r.id)) continue;
      g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillText(r.name, tx(r.x) + 1, tz(r.z) - r.r * k * 0.5 + 1);
      g.fillStyle = r.id === 'camp' ? '#e0846a' : '#e9dfc8'; g.fillText(r.name, tx(r.x), tz(r.z) - r.r * k * 0.5);
    }
    if (G.flags.owner === 'enemy') { g.fillStyle = '#e9dfc8'; g.fillText('Your camp', tx(G.world.campX), tz(G.world.campZ) - 10); }
    // units
    const p = G.player.pos;
    for (const e of G.enemies) if (e.alive && (Math.hypot(e.pos.x - p.x, e.pos.z - p.z) < 50 || (G.siege.active && e.siegeId === G.siege.id))) { g.fillStyle = '#e0442a'; g.fillRect(tx(e.pos.x) - 2, tz(e.pos.z) - 2, 4, 4); }
    for (const s of G.soldiers) if (!s.dead) { g.fillStyle = '#7fb0ff'; g.fillRect(tx(s.pos.x) - 1.5, tz(s.pos.z) - 1.5, 3, 3); }
    const ob = G.quests.current.target();
    if (ob) { g.save(); g.translate(tx(ob[0]), tz(ob[1])); g.rotate(Math.PI / 4); g.strokeStyle = '#ff3b2f'; g.lineWidth = 2.5; g.strokeRect(-6, -6, 12, 12); g.restore(); }
    g.save(); g.translate(tx(p.x), tz(p.z)); g.rotate(-G.player.yaw + Math.PI);
    g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0, -9); g.lineTo(6, 7); g.lineTo(0, 3); g.lineTo(-6, 7); g.closePath(); g.fill(); g.restore();
  }

  // ---------- per-frame ----------
  update(dt: number) {
    const els = this.els;
    const p = G.player;
    // hotkeys
    if (G.running) {
      if (Input.hit('KeyB') && !G.build.active) this.toggle('build');
      if (Input.hit('KeyT')) this.toggle('troops');
      if (Input.hit('KeyM') || Input.hit('Tab')) this.toggle('map');
      if (Input.hit('KeyH')) this.toggle('help');
      if (Input.hit('KeyF') && !this.blocking()) {
        const follow = G.soldiers.some((s) => !s.dead && s.order !== 'follow' && s.kind !== 'archer');
        const back: Order = G.flags.owner === 'player' ? 'gate' : 'camp';
        orderAll(follow ? 'follow' : back, ['infantry', 'shield', 'spear', 'heavy']);
        this.alert(follow ? 'Your soldiers fall in behind you' : ORDER_TEXT[back]);
      }
      if (this.menu === 'lore' && Input.hit('KeyE')) { this.close(); Input.lock(); }
      if (Input.hit('Escape') && this.menu) { this.close(); }
    }
    // vitals
    (els.vitals.querySelector('.hp i') as HTMLElement).style.width = `${Math.max(0, p.hp / p.maxHp) * 100}%`;
    (els.vitals.querySelector('.hp span') as HTMLElement).textContent = `${Math.ceil(Math.max(0, p.hp))}`;
    (els.vitals.querySelector('.st i') as HTMLElement).style.width = `${(p.st / p.maxSt) * 100}%`;
    els.vitals.querySelector('.st')!.classList.toggle('low', p.st < 20);
    const wHtml = WEAPONS.map((w, i) => `<span class="${i === p.weapon ? 'on' : ''}"><kbd>${i + 1}</kbd>${w.name}</span>`).join('') + `<span class="tier">Arms ${ROMAN[G.flags.weaponTier + 1]} · Armour ${ROMAN[G.flags.armorTier + 1]}</span>`;
    const wEl = els.vitals.querySelector('.weapons') as HTMLElement;
    if (wEl.dataset.k !== wHtml) { wEl.innerHTML = wHtml; wEl.dataset.k = wHtml; }
    // resources
    const rHtml = RES_KEYS.map((k) => `<div><b>${Math.floor(G.res[k])}</b><span>${RES_NAMES[k]}</span>${icon(k)}</div>`).join('');
    if (els.res.dataset.k !== rHtml) { els.res.innerHTML = rHtml; els.res.dataset.k = rHtml; }
    // objective
    const q = G.quests.current;
    const tgt = q.target();
    const dist = tgt ? Math.round(Math.hypot(tgt[0] - p.pos.x, tgt[1] - p.pos.z)) : 0;
    const qi = G.flags.owner === 'enemy' ? 'Lost' : String(G.quests.step + 1).padStart(2, '0');
    const oHtml = `<div class="o-count">${qi} / ${String(G.quests.steps.length).padStart(2, '0')}</div><div class="o-title">${q.title}</div><div class="o-desc">${q.desc()}</div>${tgt && dist > 6 ? `<div class="o-dist">${dist} m</div>` : ''}`;
    if (els.obj.dataset.k !== oHtml) { els.obj.innerHTML = oHtml; els.obj.dataset.k = oHtml; }
    // compass
    this.compass(tgt);
    // fortress
    const integ = G.structures.integrity();
    (els.fort.querySelector('.wall i') as HTMLElement).style.width = `${integ * 100}%`;
    const heart = G.capture.heart;
    const showHeart = heart.progress < 0.999 || G.flags.owner === 'enemy';
    (els.fort.querySelector('.cap') as HTMLElement).style.display = showHeart ? 'block' : 'none';
    (els.fort.querySelector('.heart i') as HTMLElement).style.width = `${((heart.progress + 1) / 2) * 100}%`;
    els.fort.querySelector('.heart')!.classList.toggle('contested', heart.contested);
    const status = G.flags.owner === 'enemy' ? 'Occupied' : G.siege.active ? 'Under siege' : integ < 0.5 ? 'Breached' : 'Held';
    const st = els.fort.querySelector('.ft-status') as HTMLElement;
    st.textContent = status; st.className = `ft-status s-${status.split(' ')[0].toLowerCase()}`;
    const hours = Math.floor(((G.time.t + 0.25) % 1) * 24);
    const tod = isNight() ? 'Night' : G.time.t < 0.1 ? 'Dawn' : G.time.t > 0.46 ? 'Dusk' : 'Day';
    let line = G.siege.active ? G.siege.phaseText() : G.flags.owner === 'enemy' ? 'The enemy holds the keep. Retake the Heartstone.' : (G.time.day >= 2 || G.flags.siegeTonight) ? (isNight() ? 'Quiet, for now' : 'The enemy will attack at nightfall') : 'No attack expected tonight';
    if (showHeart && G.flags.owner === 'player') line = heart.enemies > 0 ? `The Heartstone is being taken: ${heart.enemies} enemies at the dais` : line;
    if (showHeart && G.flags.owner === 'enemy' && heart.friends > 0) line = heart.enemies > 0 ? 'Clear the dais to retake the Heartstone' : 'Retaking the Heartstone...';
    const cf = G.forts.at(p.pos.x, p.pos.z, 14);
    if (cf) {
      const ttl = els.fort.querySelector('.ft-title') as HTMLElement;
      ttl.textContent = cf.name;
      const own = cf.owner === 'player' ? 'Yours' : CLANS[cf.owner as Clan].name;
      st.textContent = cf.contested ? 'Contested' : own; st.className = `ft-status ${cf.owner === 'player' ? '' : 's-occupied'}`;
      (els.fort.querySelector('.cap') as HTMLElement).style.display = 'block';
      (els.fort.querySelector('.heart i') as HTMLElement).style.width = `${(cf.owner === 'player' ? cf.hold : 1 - cf.hold) * 100}%`;
      line = cf.owner === 'player' ? (cf.enemies > 0 ? `${cf.enemies} raiders inside. Drive them out` : 'Held by your retainers') : cf.enemies > 0 ? `${cf.enemies} defenders left. Cut them down` : cf.friends > 0 ? 'Taking the castle. Hold the courtyard' : 'Enter the courtyard to take it';
    } else (els.fort.querySelector('.ft-title') as HTMLElement).textContent = 'Takamine';
    (els.fort.querySelector('.ft-time') as HTMLElement).textContent = `Day ${G.time.day} · ${tod} ${String(hours).padStart(2, '0')}:00 · ${G.sky.weather} · ${line}`;
    // army
    const alive = G.soldiers.filter((s) => !s.dead);
    const aHtml = `<b>${alive.length}/${soldierCap()}</b> soldiers · <b>${G.workers.length}</b> survivors<div class="keys"><span>${icon('build')}Build<kbd>B</kbd></span><span>${icon('troops')}Troops<kbd>T</kbd></span><span>${icon('squad')}Follow<kbd>F</kbd></span><span>${icon('map')}Map<kbd>M</kbd></span><span>${icon('help')}Help<kbd>H</kbd></span></div>`;
    if (els.army.dataset.k !== aHtml) { els.army.innerHTML = aHtml; els.army.dataset.k = aHtml; }
    // prompt
    const it = G.interact;
    const p1 = els.prompt.querySelector('.p1') as HTMLElement, p2 = els.prompt.querySelector('.p2') as HTMLElement;
    if (it.prompt) { p1.innerHTML = it.focus ? `<kbd>E</kbd> ${it.prompt}` : it.prompt; p2.textContent = it.sub; els.prompt.style.opacity = '1'; }
    else els.prompt.style.opacity = '0';
    // build hint
    els.build.classList.toggle('hidden', !G.build.active);
    if (G.build.active) els.build.innerHTML = `<b>${DEFS[G.build.key].name}</b> · ${costText(DEFS[G.build.key].cost)} · <span class="${G.build.ok ? 'ok' : 'bad'}">${G.build.ok ? 'Valid placement' : G.build.reason}</span><br><kbd>LMB</kbd> place <kbd>Shift</kbd>+<kbd>LMB</kbd> place more <kbd>R</kbd> rotate <kbd>RMB</kbd> cancel`;
    // crosshair
    els.cross.style.opacity = p.wdef.ranged || G.build.active ? '1' : '0.25';
    els.cross.classList.toggle('drawn', p.act === 'draw' && p.actT > 0.3);
    // danger edge when the heart is contested
    els.danger.style.opacity = G.capture.heart.enemies > 0 && G.flags.owner === 'player' ? String(0.4 + Math.sin(performance.now() * 0.006) * 0.2) : '0';
    // alerts
    for (let i = this.alerts.length - 1; i >= 0; i--) {
      const a = this.alerts[i];
      a.t -= dt;
      a.el.style.opacity = String(Math.min(1, a.t));
      if (a.t <= 0) { a.el.remove(); this.alerts.splice(i, 1); }
    }
    // floats
    const W = innerWidth, H = innerHeight;
    for (let i = this.floats.length - 1; i >= 0; i--) {
      const f = this.floats[i];
      f.t -= dt; f.pos.y += dt * 0.9;
      this.v.copy(f.pos).project(G.camera);
      if (f.t <= 0 || this.v.z > 1) { f.el.remove(); this.floats.splice(i, 1); continue; }
      f.el.style.transform = `translate(${(this.v.x * 0.5 + 0.5) * W}px, ${(-this.v.y * 0.5 + 0.5) * H}px) translate(-50%,-50%)`;
      f.el.style.opacity = String(Math.min(1, f.t * 2));
    }
    // cinematic
    if (this.cineT > 0) { this.cineT -= dt; if (this.cineT <= 0) els.letter.classList.remove('on'); }
    // fade
    if (this.fadeT >= 0) {
      this.fadeT += dt;
      const a = this.fadeT < 0.8 ? this.fadeT / 0.8 : this.fadeT < 1.4 ? 1 : Math.max(0, 1 - (this.fadeT - 1.4) / 0.8);
      els.fade.style.opacity = String(a);
      if (this.fadeT >= 0.8 && this.fadeCb) { const cb = this.fadeCb; this.fadeCb = null; cb(); }
      if (this.fadeT > 2.2) { this.fadeT = -1; els.fade.style.opacity = '0'; }
    }
    this.savedT -= dt;
    els.saved.style.opacity = this.savedT > 0 ? String(Math.min(1, this.savedT)) : '0';
    els.lock.style.display = G.running && !Input.locked && !this.menu ? 'block' : 'none';
    // map refresh
    if (this.menu === 'map') { this.mapT -= dt; if (this.mapT <= 0) { this.mapT = 0.4; this.drawMap(); } }
    if (this.menu === 'troops' || this.menu === 'build') { this.mapT -= dt; if (this.mapT <= 0) { this.mapT = 1; this.renderMenu(); } }
  }

  private compass(tgt: [number, number] | null) {
    const strip = this.els.compass.querySelector('.strip') as HTMLElement;
    const W = 440;
    const camB = Math.atan2(-Math.sin(G.cam.yaw), Math.cos(G.cam.yaw)); // bearing the camera faces (0 = north)
    const items: string[] = [];
    const add = (b: number, html: string, cls: string) => {
      const rel = angleDiff(camB, b);
      if (Math.abs(rel) > Math.PI / 2) return;
      items.push(`<span class="${cls}" style="left:${W / 2 + (rel / (Math.PI / 2)) * (W / 2)}px">${html}</span>`);
    };
    const names = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    names.forEach((n, i) => add((i * Math.PI) / 4, n, n.length === 1 ? 'cd' : 'cd minor'));
    const p = G.player.pos;
    const bear = (x: number, z: number) => Math.atan2(x - p.x, -(z - p.z));
    if (Math.hypot(p.x, p.z) > 30) add(bear(0, 0), '<i class="fortico"></i>', 'cm');
    for (const f of G.forts.list) { const d = Math.hypot(f.x - p.x, f.z - p.z); if (d > 18 && d < 190) add(bear(f.x, f.z), `<i class="castico" style="background:${f.owner === 'player' ? '#efe9df' : CLANS[f.owner as Clan].color}"></i>`, 'cm'); }
    if (tgt) add(bear(tgt[0], tgt[1]), '<i class="objico"></i>', 'cm');
    if (G.siege.active) for (const e of G.enemies) if (e.alive && e.siegeId === G.siege.id && Math.hypot(e.pos.x - p.x, e.pos.z - p.z) < 70) { add(bear(e.pos.x, e.pos.z), '<i class="foeico"></i>', 'cm'); }
    strip.innerHTML = items.join('');
  }
}

const ORDER_LABEL: Record<Order, string> = { gate: 'Hold the gate', keep: 'Guard the Heartstone', walls: 'Archers to the towers', follow: 'Follow me', camp: 'Hold the camp', post: 'Hold a castle' };
const ORDER_TEXT: Record<Order, string> = { gate: 'Soldiers hold the gate', keep: 'Soldiers fall back to the Heartstone', walls: 'Archers man the towers', follow: 'Soldiers follow you', camp: 'Soldiers hold the camp', post: 'Soldiers hold the castle' };

const HELP = `<div class="help">
<div><kbd>W A S D</kbd> or <kbd>↑ ← ↓ →</kbd> move <kbd>Shift</kbd> sprint <kbd>V</kbd> walk toggle <kbd>Space</kbd> jump <kbd>C</kbd> dodge roll</div>
<div><kbd>LMB</kbd> light attack (click again to chain) · hold <kbd>LMB</kbd> heavy attack · <kbd>RMB</kbd> block (costs stamina)</div>
<div><kbd>1</kbd> sword <kbd>2</kbd> axe <kbd>3</kbd> spear <kbd>4</kbd> bow (hold LMB to draw, release to loose)</div>
<div><kbd>E</kbd> interact / gather / repair / rebuild · <kbd>U</kbd> upgrade the structure you stand by</div>
<div><kbd>B</kbd> build menu · <kbd>T</kbd> troops · <kbd>F</kbd> soldiers follow / return · <kbd>M</kbd> map · <kbd>Esc</kbd> pause</div>
<p>Enemy weapons glow red before they strike: block, roll or step out of reach. Brutes break gates; crawlers climb walls; archers shoot defenders on the walls. Enemies attack the weakest point of your walls and try to stand on the Heartstone's dais. If they hold it, the Stronghold falls — you escape to the ruins camp and must take it back.</p>
<p>Climb the stone stairs inside the walls to walk the ramparts and reach the watchtowers.</p></div>`;
export { HELP };
