// Live control surface: buttons, tally, status bar, keyboard shortcuts, vMix Call video, Stream Deck.

import { api } from '../api.js';
import { h, toast, cls, icon } from '../ui.js';
import { buttonClass, STATUS_TYPES } from '../theme.js';
import { indexState, isLive, overlayChannels, statusValue } from '../tally.js';
import { renderSurface, groupCard, groupBody, buttonEl, videoFrame, callUrl, normalizeKey, isEmbed, embedCard, isFaders, faderStrip, faderState, faderSyncs } from '../surface.js';
import * as deck from '../streamdeck.js';

const POLL_MS = 500;
const POLL_HIDDEN_MS = 2000;

export default async function control(root, { id }, ctx) {
  root.append(h('p', { class: 'p-6 text-zinc-500' }, 'Loading…'));
  let sport;
  try {
    ({ sport } = await api.get(`api/sports.php?id=${id}`));
  } catch (e) {
    if (!ctx.alive()) return;
    root.replaceChildren(h('p', { class: 'p-6 text-red-300' }, e.message));
    return;
  }
  if (!ctx.alive()) return;
  try { localStorage.setItem('vmixremote.lastSport', String(id)); } catch { /* storage unavailable */ }

  // ---- Header: sport name + status pills + edit link ----------------------
  const pills = new Map();
  const pillBox = h('div', { class: 'flex items-center gap-1.5 flex-wrap' });
  for (const st of STATUS_TYPES.filter((s) => sport.config.status.includes(s.id))) {
    const dot = h('span', { class: 'size-1.5 rounded-full bg-current' });
    const el = h('span', {
      title: st.desc,
      class: 'inline-flex items-center gap-1.5 rounded px-2 h-6 text-[10px] font-bold uppercase tracking-wider ring-1 ring-inset bg-zinc-800/60 text-zinc-500 ring-zinc-700',
    }, dot, st.id === 'api' ? 'vMix' : st.label);
    pills.set(st.id, el);
    pillBox.append(el);
  }
  // Stream Deck: only offered when this sport config has keys assigned and the browser has WebHID.
  const deckKeys = deck.deckKeys(sport.config);
  const deckSlots = new Map(); // button id -> [slots]
  deckKeys.forEach((bid, slot) => { if (bid) deckSlots.set(bid, [...(deckSlots.get(bid) || []), slot]); });
  const deckBtn = deckSlots.size && 'hid' in navigator ? deck.deckButton(`${cls.btn} ${cls.ghost} h-7 px-2`) : null;
  if (deckBtn) ctx.onCleanup(deckBtn.cleanup);

  // Video lock: a transparent cover over the vMix Call iframe so mouse movement never reaches it
  // (otherwise its call controls pop up on hover). Starts unlocked on every visit.
  const src = callUrl(sport, ctx.user.username);
  let videoLocked = false;
  let videoCover = null;
  const lockBtn = src ? h('button', {
    type: 'button', 'aria-pressed': 'false', class: `video-lock ${cls.btn} ${cls.ghost} h-7 px-2`,
    onclick: () => setVideoLock(!videoLocked),
  }) : null;
  function setVideoLock(on) {
    videoLocked = on;
    if (videoCover) videoCover.classList.toggle('hidden', !on);
    if (on && document.activeElement && document.activeElement.tagName === 'IFRAME') document.activeElement.blur(); // give keyboard shortcuts back
    lockBtn.setAttribute('aria-pressed', String(on));
    lockBtn.title = on ? 'The video ignores the mouse. Click to unlock it (e.g. to use the vMix Call controls).' : 'Lock the video so the mouse can’t bring up the vMix Call controls';
    lockBtn.replaceChildren(icon(on ? 'lock' : 'unlock', 'size-4'), on ? 'Video locked' : 'Lock video');
  }
  if (lockBtn) setVideoLock(false);
  const headerExtras = [lockBtn, deckBtn].filter(Boolean);
  if (headerExtras.length) headerExtras[0].classList.add('ml-auto');

  ctx.setHeader(
    h('span', { class: 'font-semibold truncate' }, sport.name),
    pillBox,
    ...headerExtras,
    ctx.user.role === 'admin' ? h('a', { href: `#/sport/${id}/edit`, class: `${cls.btn} ${cls.ghost} ${headerExtras.length ? '' : 'ml-auto'} h-7 px-2` }, 'Edit layout') : null,
  );

  // ---- Surface ------------------------------------------------------------
  const entries = new Map(); // button id -> { btn, el, size, live, badge }
  const keyMap = new Map();

  // ---- Faders ------------------------------------------------------------------
  const faders = []; // { f, strip, holding, touchedAt, send }
  const FADER_SEND_MS = 100;
  const FADER_QUIET_MS = 1500; // after the operator lets go, ignore vMix's (older) value this long
  let faderToastAt = 0;

  function faderSender(entry) {
    let pending = null;
    let inflight = false;
    let last = 0;
    let timer = null;
    const flush = async () => {
      if (inflight || pending === null) return;
      const value = pending;
      pending = null;
      inflight = true;
      last = Date.now();
      try {
        await api.post('api/vmix.php', { sport: Number(id), fader: entry.f.id, value }, { timeout: 5000 });
        entry.strip.el.classList.remove('is-error');
      } catch (e) {
        entry.strip.el.classList.add('is-error');
        if (Date.now() - faderToastAt > 3000) { faderToastAt = Date.now(); toast(`${entry.f.label || 'Fader'}: ${e.message}`, 'error'); }
      } finally {
        inflight = false;
        if (pending !== null) schedule();
      }
    };
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(flush, Math.max(0, FADER_SEND_MS - (Date.now() - last)));
    };
    ctx.onCleanup(() => clearTimeout(timer));
    return (value) => { pending = value; schedule(); };
  }

  // Levels vMix doesn't report (an input's bus sends): show the last value sent from this browser.
  const lastKey = (f) => `vmixremote.fader.${id}.${f.id}`;
  const loadLast = (f) => { try { return localStorage.getItem(lastKey(f)); } catch { return null; } };
  const saveLast = (f, v) => { try { localStorage.setItem(lastKey(f), String(v)); } catch { /* storage unavailable */ } };

  // Duck: entry.ducked holds the level to return to (null = not ducked). Kept in localStorage
  // so a reload while ducked can still restore the level.
  const duckKey = (f) => `vmixremote.duck.${id}.${f.id}`;
  const loadDuck = (f) => {
    try { const v = localStorage.getItem(duckKey(f)); return v === null ? null : Number(v); } catch { return null; }
  };
  function showDuck(entry) {
    const on = entry.ducked !== null;
    entry.strip.duck.setAttribute('aria-pressed', String(on));
    entry.strip.duck.title = on ? `Ducked — press to return to ${entry.ducked}` : `Duck to ${entry.f.duck_level ?? 60}`;
  }
  function setDuck(entry, level) {
    entry.ducked = level;
    try {
      if (level === null) localStorage.removeItem(duckKey(entry.f)); else localStorage.setItem(duckKey(entry.f), String(level));
    } catch { /* storage unavailable */ }
    if (entry.strip.duck) showDuck(entry);
  }
  function setLevel(entry, v) {
    entry.touchedAt = Date.now();
    entry.strip.range.value = String(v);
    entry.strip.value.textContent = String(v);
    entry.send(v);
  }

  function faderBank(g) {
    const strips = g.faders.map((f) => {
      const strip = faderStrip(f, g.size);
      const entry = { f, strip, holding: false, touchedAt: 0, ducked: null };
      const send = faderSender(entry);
      if (faderSyncs(f)) {
        entry.send = send;
      } else {
        entry.send = (v) => { saveLast(f, v); send(v); };
        const last = loadLast(f);
        strip.range.value = last !== null ? last : '100';
        strip.value.textContent = last !== null ? last : '–';
        strip.el.title = 'vMix doesn’t report this level, so the fader shows the last value sent from this browser.';
      }
      const touched = () => { entry.touchedAt = Date.now(); };
      strip.range.addEventListener('pointerdown', () => { entry.holding = true; touched(); });
      const letGo = () => { if (entry.holding) { entry.holding = false; touched(); } };
      strip.range.addEventListener('pointerup', letGo);
      strip.range.addEventListener('pointercancel', letGo);
      strip.range.addEventListener('blur', letGo);
      strip.range.addEventListener('input', () => {
        touched();
        strip.value.textContent = strip.range.value;
        if (entry.ducked !== null) setDuck(entry, null); // moving the fader cancels Duck
        entry.send(Number(strip.range.value));
      });
      if (strip.duck) {
        const saved = loadDuck(f);
        entry.ducked = saved;
        showDuck(entry);
        strip.duck.addEventListener('click', () => {
          if (entry.ducked === null) {
            const current = Number(strip.range.value);
            setDuck(entry, current);
            setLevel(entry, Math.min(current, f.duck_level ?? 60)); // ducking never raises the level
          } else {
            const back = entry.ducked;
            setDuck(entry, null);
            setLevel(entry, back);
          }
        });
      }
      strip.range.addEventListener('change', () => { touched(); entry.send(Number(strip.range.value)); });
      faders.push(entry);
      return strip.el;
    });
    return groupCard(g, { body: h('div', { class: 'fader-bank' }, strips), attrs: { dataset: { gid: g.id, faders: '1' } } });
  }

  const groupNode = (g) => (isFaders(g) ? faderBank(g) : isEmbed(g) ? embedCard(g) : groupCard(g, {
    body: groupBody(g, (btn) => {
      const el = buttonEl(btn, g.size);
      const entry = { btn, el, size: g.size, live: false, badge: '' };
      entries.set(btn.id, entry);
      if (btn.key) keyMap.set(btn.key.toLowerCase(), entry);
      el.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault(); // fire on press, not release, and don't steal keyboard focus
        press(entry);
      });
      el.addEventListener('click', (e) => { if (e.detail === 0) press(entry); }); // keyboard-activated
      return el;
    }),
  }));

  const video = src ? videoFrame(src) : null;
  if (video) {
    videoCover = h('div', {
      class: 'hidden absolute inset-0 z-10 cursor-default',
      title: 'Video locked — unlock it in the header to use the vMix Call controls',
    }, h('span', { class: 'absolute top-2 left-2 inline-flex items-center justify-center size-6 rounded-md bg-zinc-950/80 text-amber-300 pointer-events-none', 'aria-label': 'Video locked' }, icon('lock', 'size-3.5')));
    video.append(videoCover);
    setVideoLock(videoLocked);
  }
  const surface = renderSurface(sport, video, groupNode);

  const banner = h('div', { class: 'hidden mx-3 mt-3 rounded-lg bg-red-950 ring-1 ring-red-700 text-red-100 px-3 py-2 text-sm', role: 'alert' });
  const focusHint = h('div', {
    class: 'hidden fixed bottom-4 left-1/2 -translate-x-1/2 z-40 rounded-full bg-amber-400 text-zinc-950 text-sm font-medium px-4 py-1.5 shadow-lg',
  }, 'Keyboard shortcuts paused while the video or an embedded page has focus — click anywhere outside it');

  if (!sport.config.groups.length) {
    surface.append(h('p', { class: 'text-zinc-500 text-sm p-2' },
      'This sport config has no buttons yet.', ctx.user.role === 'admin' ? ' Use “Edit layout” to add some.' : ''));
  }
  root.replaceChildren(banner, surface, focusHint);

  const refreshDeck = (entry) => { const s = deckSlots.get(entry.btn.id); if (s) deck.refresh(s); };
  if (deckSlots.size) {
    ctx.onCleanup(deck.use({
      keySpec: (slot) => {
        const entry = entries.get(deckKeys[slot]);
        return entry ? { btn: entry.btn, live: entry.live, badge: entry.badge, press: entry.press } : null;
      },
      onPress: (slot) => { const entry = entries.get(deckKeys[slot]); if (entry) press(entry); },
    }));
  }

  // ---- Pressing buttons -----------------------------------------------------
  async function press(entry) {
    const { el, btn } = entry;
    const token = (entry.token = (entry.token || 0) + 1);
    const setPress = (p) => {
      if (entry.token !== token) return;
      entry.press = p;
      if (p) el.dataset.press = p; else delete el.dataset.press;
      refreshDeck(entry);
    };
    setPress('pending');
    let ok = true;
    try {
      await api.post('api/vmix.php', { sport: Number(id), button: btn.id }, { timeout: 5000 });
      setPress('ok');
    } catch (e) {
      ok = false;
      setPress('error');
      toast(`${btn.label}: ${e.message}`, 'error');
    }
    setTimeout(() => setPress(null), ok ? 350 : 1500);
    pollSoon();
  }

  // ---- Keyboard -------------------------------------------------------------
  const onKey = (e) => {
    if (e.defaultPrevented || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target;
    if (t && t.closest && t.closest('input, textarea, select, [contenteditable]')) return;
    const entry = keyMap.get(normalizeKey(e).toLowerCase());
    if (!entry) return;
    e.preventDefault();
    press(entry);
  };
  document.addEventListener('keydown', onKey);
  const onBlur = () => setTimeout(() => {
    if (document.activeElement && document.activeElement.tagName === 'IFRAME') focusHint.classList.remove('hidden');
  }, 0);
  const onFocus = () => focusHint.classList.add('hidden');
  window.addEventListener('blur', onBlur);
  window.addEventListener('focus', onFocus);
  ctx.onCleanup(() => {
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('blur', onBlur);
    window.removeEventListener('focus', onFocus);
  });

  // ---- Tally polling ----------------------------------------------------------
  let timer = null;
  let inflight = false;
  let again = false;

  function apply(state) {
    const idx = indexState(state);
    const online = !!state.online;
    surface.classList.toggle('offline', !online);
    banner.classList.toggle('hidden', online);
    if (!online) banner.textContent = `${state.error || 'vMix is not responding'} — retrying…`;

    for (const entry of entries.values()) {
      const live = isLive(entry.btn, idx);
      if (live !== entry.live) {
        entry.live = live;
        entry.el.className = buttonClass(entry.btn, entry.size, live);
        entry.el.setAttribute('aria-pressed', String(live));
        refreshDeck(entry);
      }
      const badge = overlayChannels(entry.btn, idx).join(',');
      if (badge !== entry.badge) {
        entry.badge = badge;
        refreshDeck(entry);
        const b = entry.el.querySelector('.ov-badge');
        b.textContent = badge;
        b.classList.toggle('hidden', !badge);
      }
    }

    const now = Date.now();
    for (const entry of faders) {
      if (!faderSyncs(entry.f)) continue;
      const st = faderState(entry.f, idx);
      const { el, range, value, muted } = entry.strip;
      el.classList.toggle('is-unknown', !st);
      el.classList.toggle('is-muted', !!(st && st.muted));
      muted.classList.toggle('invisible', !(st && st.muted));
      el.title = st ? '' : (online ? 'vMix doesn’t report this level — check the input name' : 'vMix offline');
      if (!st || entry.holding || now - entry.touchedAt < FADER_QUIET_MS) continue;
      const v = Math.round(st.volume);
      if (String(v) !== range.value) range.value = String(v);
      value.textContent = String(v);
    }

    for (const [sid, el] of pills) {
      const on = statusValue(sid, idx.state);
      let c;
      if (sid === 'api') c = on ? 'bg-green-500/15 text-green-300 ring-green-500/40' : 'bg-red-600 text-white ring-red-400 animate-pulse';
      else c = on ? 'bg-red-600 text-white ring-red-400' : 'bg-zinc-800/60 text-zinc-500 ring-zinc-700';
      el.className = `inline-flex items-center gap-1.5 rounded px-2 h-6 text-[10px] font-bold uppercase tracking-wider ring-1 ring-inset ${c}`;
      if (sid === 'api') el.lastChild.textContent = on ? 'vMix' : 'vMix offline';
      if (sid === 'api' && on && state.version) el.title = `vMix ${state.version} ${state.edition || ''}`;
    }
  }

  async function poll() {
    if (!ctx.alive()) return;
    inflight = true;
    try {
      apply(await api.get(`api/state.php?sport=${id}`, { timeout: 5000 }));
    } catch (e) {
      if (e.status === 401) return;
      apply({ online: false, error: e.status === 0 ? `Web server unreachable (${e.message})` : e.message });
    } finally {
      inflight = false;
      if (ctx.alive()) {
        clearTimeout(timer);
        timer = setTimeout(poll, again ? 0 : (document.hidden ? POLL_HIDDEN_MS : POLL_MS));
        again = false;
      }
    }
  }
  function pollSoon() {
    if (inflight) { again = true; return; }
    clearTimeout(timer);
    poll();
  }
  ctx.onCleanup(() => clearTimeout(timer));
  poll();
}
