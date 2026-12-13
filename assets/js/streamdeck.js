// Elgato Stream Deck over WebHID (Chrome/Edge, HTTPS only).
//
// Key layouts are stored on the XL's 8×4 grid: slot = row * 8 + column.
// Any model's keys map onto that grid by position, so an MK.2 (5×3) shows
// the top-left corner of the layout.
//
// One device connection is shared by the whole page. The current view
// attaches with deck.use({ keySpec, onPress }) and gets detached on cleanup.

import { requestStreamDecks, getStreamDecks } from '../vendor/elgato-stream-deck-webhid-7.9.0.js';
import { TALLY_LIVE_COLOR } from './theme.js';
import { h, toast } from './ui.js';

export const DECK_COLS = 8;
export const DECK_ROWS = 4;
export const DECK_SLOTS = DECK_COLS * DECK_ROWS;
export const MK2_COLS = 5;
export const MK2_ROWS = 3;

export const slotLabel = (slot) => `Row ${Math.floor(slot / DECK_COLS) + 1}, key ${(slot % DECK_COLS) + 1}`;
export const deckKeys = (cfg) => {
  const keys = (cfg.streamdeck && Array.isArray(cfg.streamdeck.keys)) ? cfg.streamdeck.keys.slice(0, DECK_SLOTS) : [];
  while (keys.length < DECK_SLOTS) keys.push(null);
  return keys;
};

export function deckSupport() {
  if (!('hid' in navigator)) return 'Stream Deck needs Chrome or Edge on a computer (WebHID).';
  if (!window.isSecureContext) return 'Stream Deck needs this site to be opened over HTTPS.';
  return null;
}

// ---- Key drawing -------------------------------------------------------------------
// Tailwind palette (hex) for the shades the buttons use, so keys match the screen.
const PALETTE = {
  zinc: ['#f4f4f5', '#e4e4e7', '#a1a1aa', '#52525b', '#3f3f46', '#27272a', '#09090b'],
  stone: ['#f5f5f4', '#e7e5e4', '#a8a29e', '#57534e', '#44403c', '#292524', '#0c0a09'],
  red: ['#fee2e2', '#fecaca', '#f87171', '#dc2626', '#b91c1c', '#991b1b', '#450a0a'],
  rose: ['#ffe4e6', '#fecdd3', '#fb7185', '#e11d48', '#be123c', '#9f1239', '#4c0519'],
  orange: ['#ffedd5', '#fed7aa', '#fb923c', '#ea580c', '#c2410c', '#9a3412', '#431407'],
  amber: ['#fef3c7', '#fde68a', '#fbbf24', '#d97706', '#b45309', '#92400e', '#451a03'],
  yellow: ['#fef9c3', '#fef08a', '#facc15', '#ca8a04', '#a16207', '#854d0e', '#422006'],
  lime: ['#ecfccb', '#d9f99d', '#a3e635', '#65a30d', '#4d7c0f', '#3f6212', '#1a2e05'],
  green: ['#dcfce7', '#bbf7d0', '#4ade80', '#16a34a', '#15803d', '#166534', '#052e16'],
  teal: ['#ccfbf1', '#99f6e4', '#2dd4bf', '#0d9488', '#0f766e', '#115e59', '#042f2e'],
  sky: ['#e0f2fe', '#bae6fd', '#38bdf8', '#0284c7', '#0369a1', '#075985', '#082f49'],
  blue: ['#dbeafe', '#bfdbfe', '#60a5fa', '#2563eb', '#1d4ed8', '#1e40af', '#172554'],
  indigo: ['#e0e7ff', '#c7d2fe', '#818cf8', '#4f46e5', '#4338ca', '#3730a3', '#1e1b4b'],
  purple: ['#f3e8ff', '#e9d5ff', '#c084fc', '#9333ea', '#7e22ce', '#6b21a8', '#3b0764'],
  pink: ['#fce7f3', '#fbcfe8', '#f472b6', '#db2777', '#be185d', '#9d174d', '#500724'],
};
const SHADE = { 100: 0, 200: 1, 400: 2, 600: 3, 700: 4, 800: 5, 950: 6 };
const shade = (c, n) => (PALETTE[c] || PALETTE.zinc)[SHADE[n]];
const NEUTRAL = new Set(['zinc', 'stone']);
const LIGHT = new Set(['amber', 'yellow', 'lime']);
const PRESS_RING = { pending: '#ffffff', ok: '#4ade80', error: '#f87171' };

/** Colors for a key, mirroring theme.js idle/live button styles. */
export function keyColors(btn, live) {
  const c = live ? (TALLY_LIVE_COLOR[btn.tally && btn.tally.type] || btn.color) : btn.color;
  if (!live) {
    return NEUTRAL.has(c)
      ? { bg: shade(c, 800), fg: shade(c, 100), ring: shade(c, 700) }
      : { bg: shade(c, 950), fg: shade(c, 100), ring: shade(c, 700) };
  }
  if (NEUTRAL.has(c)) return { bg: shade(c, 200), fg: shade(c, 950), ring: '#ffffff' };
  if (LIGHT.has(c)) return { bg: shade(c, 400), fg: '#09090b', ring: shade(c, 100) };
  return { bg: shade(c, 600), fg: '#ffffff', ring: shade(c, 200) };
}

function wrapLines(ctx, text, maxW) {
  const lines = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const test = line ? `${line} ${word}` : word;
      if (!line || ctx.measureText(test).width <= maxW) line = test;
      else { lines.push(line); line = word; }
    }
    lines.push(line);
  }
  return lines;
}

/**
 * Draws one key. spec: null (blank) or { btn, live, badge, press }.
 */
export function drawKey(canvas, spec) {
  const size = canvas.width;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, size, size);
  if (!spec || !spec.btn) return;

  const { btn, live } = spec;
  const col = keyColors(btn, live);
  const pad = Math.round(size * 0.06);
  const r = Math.round(size * 0.14);
  const ringW = Math.max(2, Math.round(size * (live ? 0.06 : 0.03)));

  ctx.beginPath();
  ctx.roundRect(pad / 2, pad / 2, size - pad, size - pad, r);
  ctx.fillStyle = col.bg;
  ctx.fill();
  ctx.lineWidth = ringW;
  ctx.strokeStyle = spec.press ? PRESS_RING[spec.press] : col.ring;
  ctx.stroke();

  // Label: largest font (bold) that fits the key, wrapping on spaces and line breaks.
  const badgeR = Math.round(size * 0.13);
  const maxW = size - pad * 3 - (spec.badge ? badgeR * 2 : 0); // keep clear of the overlay badge
  const maxH = size - pad * 3;
  let fontPx = Math.round(size * 0.3);
  let lines;
  for (; fontPx >= 9; fontPx--) {
    ctx.font = `700 ${fontPx}px ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
    lines = wrapLines(ctx, btn.label, maxW);
    const widest = Math.max(...lines.map((l) => ctx.measureText(l).width));
    if (widest <= maxW && lines.length * fontPx * 1.1 <= maxH) break;
  }
  ctx.fillStyle = col.fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const lh = fontPx * 1.1;
  const top = size / 2 - ((lines.length - 1) * lh) / 2;
  lines.forEach((l, i) => ctx.fillText(l, size / 2, top + i * lh, maxW));

  // Overlay channel badge, as on screen.
  if (spec.badge) {
    const br = badgeR;
    const cx = size - br - 1;
    const cy = br + 1;
    ctx.beginPath();
    ctx.arc(cx, cy, br, 0, Math.PI * 2);
    ctx.fillStyle = '#fbbf24';
    ctx.fill();
    ctx.fillStyle = '#09090b';
    ctx.font = `700 ${Math.round(br * 1.2)}px ui-sans-serif, system-ui, sans-serif`;
    ctx.fillText(spec.badge.split(',')[0], cx, cy + 1);
  }
}

// ---- Device connection (one per page) ----------------------------------------------------
const state = {
  device: null,
  keys: [], // { control, slot, canvas }
  view: null, // { keySpec(slot) -> spec|null, onPress(slot) }
  listeners: new Set(),
  opening: false,
};

function notify() { for (const fn of state.listeners) fn(); }

function keysFor(device) {
  const out = [];
  for (const c of device.CONTROLS) {
    if (c.type !== 'button' || c.feedbackType !== 'lcd') continue;
    if (c.row >= DECK_ROWS || c.column >= DECK_COLS) continue;
    const canvas = document.createElement('canvas');
    canvas.width = c.pixelSize.width;
    canvas.height = c.pixelSize.height;
    out.push({ control: c, slot: c.row * DECK_COLS + c.column, canvas });
  }
  return out;
}

async function adopt(device) {
  if (state.device) await release();
  state.device = device;
  state.keys = keysFor(device);
  device.on('down', (control) => {
    const k = state.keys.find((x) => x.control === control || x.control.index === control.index);
    if (k && state.view && state.view.onPress) state.view.onPress(k.slot);
  });
  device.on('error', (err) => {
    console.warn('Stream Deck error', err);
    release(true);
  });
  try { await device.clearPanel(); } catch { /* ignore */ }
  notify();
  refresh();
}

async function release(lost = false) {
  const d = state.device;
  state.device = null;
  state.keys = [];
  notify();
  if (!d) return;
  if (lost) { toast('Stream Deck disconnected', 'error'); return; }
  try { await d.clearPanel(); } catch { /* ignore */ }
  try { await d.close(); } catch { /* ignore */ }
}

const specSig = (spec) => (spec && spec.btn
  ? JSON.stringify([spec.btn.label, spec.btn.color, spec.btn.tally && spec.btn.tally.type, !!spec.live, spec.badge || '', spec.press || ''])
  : '');

let drawing = Promise.resolve();
/** Redraws all keys, or only the given slots, from the attached view. */
export function refresh(slots) {
  const d = state.device;
  if (!d) return;
  const want = slots ? new Set(slots) : null;
  const jobs = state.keys.filter((k) => !want || want.has(k.slot));
  drawing = drawing.then(async () => {
    for (const k of jobs) {
      if (state.device !== d) return;
      const spec = state.view ? state.view.keySpec(k.slot) : null;
      const sig = specSig(spec);
      if (sig === k.sig) continue; // already showing this
      drawKey(k.canvas, spec);
      try { await d.fillKeyCanvas(k.control.index, k.canvas); } catch (e) { console.warn('Stream Deck draw failed', e); return; }
      k.sig = sig;
    }
  });
}

export async function connect() {
  const why = deckSupport();
  if (why) { toast(why, 'error'); return; }
  if (state.opening) return;
  state.opening = true;
  try {
    const decks = await requestStreamDecks();
    if (decks.length) await adopt(decks[0]);
  } catch (e) {
    toast(`Couldn’t open the Stream Deck: ${e.message}. Quit the Elgato Stream Deck app and close other tabs using it.`, 'error');
  } finally {
    state.opening = false;
  }
}

export const disconnect = () => release();

/** Reopens a deck this site was given access to before, without asking. */
async function reconnect() {
  if (deckSupport() || state.device || state.opening) return;
  state.opening = true;
  try {
    const decks = await getStreamDecks();
    if (decks.length && !state.device) await adopt(decks[0]);
    for (const extra of decks.slice(1)) extra.close().catch(() => {});
  } catch (e) {
    console.warn('Stream Deck reconnect failed', e);
  } finally {
    state.opening = false;
  }
}

// The library's wrapper keeps the browser HIDDevice internally (StreamDeckWeb.hid.device).
const hidOf = (d) => (d && d.hid && d.hid.device) || null;

if (!deckSupport()) {
  navigator.hid.addEventListener('connect', () => reconnect());
  navigator.hid.addEventListener('disconnect', (e) => {
    if (state.device && hidOf(state.device) === e.device) release(true);
  });
}

/**
 * Attach a view. Returns a detach function (call it on cleanup).
 * view: { keySpec(slot) -> spec|null, onPress(slot) }
 */
export function use(view) {
  state.view = view;
  reconnect();
  refresh();
  return () => {
    if (state.view !== view) return;
    state.view = null;
    refresh();
  };
}

export const deckModel = () => (state.device ? state.device.PRODUCT_NAME : null);

/** Header control: "Connect Stream Deck" / connected model (click to disconnect). */
export function deckButton(btnClass) {
  const why = deckSupport();
  const el = h('button', { type: 'button', class: btnClass });
  const render = () => {
    const name = deckModel();
    el.replaceChildren(
      h('span', { class: `size-2 rounded-full ${name ? 'bg-green-400' : 'bg-zinc-600'}` }),
      name ? name : 'Connect Stream Deck');
    el.title = why || (name ? `${name} connected — click to disconnect` : 'Connect an Elgato Stream Deck (Chrome/Edge)');
    el.disabled = !!why;
    if (why) el.classList.add('opacity-50');
  };
  el.addEventListener('click', () => (deckModel() ? disconnect() : connect()));
  state.listeners.add(render);
  render();
  el.cleanup = () => state.listeners.delete(render);
  return el;
}
