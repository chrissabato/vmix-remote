// Layout shared by the live control surface and the editor:
// [video | side groups], bottom groups under the video; side groups run the full height.

import { h } from './ui.js';
import { buttonClass, videoPct } from './theme.js';

const KEY_LABELS = {
  Space: '␣', Enter: '↵', Tab: '⇥', Backspace: '⌫', Delete: 'Del', Insert: 'Ins',
  Home: 'Home', End: 'End', PageUp: 'PgUp', PageDown: 'PgDn',
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
};

export const keyLabel = (k) => KEY_LABELS[k] || (k.length === 1 ? k.toUpperCase() : k);

/** Normalizes a KeyboardEvent into the form stored on buttons ("a", "1", "F2", "Space"). */
export function normalizeKey(e) {
  if (e.key === ' ' || e.key === 'Spacebar') return 'Space';
  if (e.key.length === 1) return e.key.toLowerCase();
  return e.key;
}

export function callUrl(sport, fallbackName) {
  if (!sport.call_key) return null;
  const name = sport.call_name || fallbackName || 'TD';
  return `https://advanced.vmixcall.com/call.htm?Key=${encodeURIComponent(sport.call_key)}&Name=${encodeURIComponent(name)}`;
}

/**
 * @param sport      sport config
 * @param videoNode  element for the video cell, or null for no video
 * @param groupNode  (group) => element
 * @param extra      { side: [nodes], bottom: [nodes] } appended to zones (editor "add group")
 */
export function renderSurface(sport, videoNode, groupNode, extra = {}) {
  const cfg = sport.config;
  const surface = h('div', {
    class: `surface ${videoNode ? 'has-video' : ''}`,
    style: `--video-w: ${videoPct(cfg.video)}%`, // custom properties need the string form
  });
  const side = h('div', { class: 'zone zone-side', dataset: { zone: 'side' } });
  const bottom = h('div', { class: 'zone zone-bottom', dataset: { zone: 'bottom' } });
  for (const g of cfg.groups) (g.zone === 'side' ? side : bottom).append(groupNode(g));
  if (extra.side) side.append(...extra.side);
  if (extra.bottom) bottom.append(...extra.bottom);
  if (videoNode) surface.append(h('div', { class: 'zone-video' }, videoNode));
  surface.append(side, bottom);
  return surface;
}

export function groupCard(group, { header, body, attrs = {} } = {}) {
  return h('section', {
    class: 'group-card relative rounded-xl bg-zinc-900/80 ring-1 ring-zinc-800 p-2.5',
    dataset: { gid: group.id },
    ...attrs,
  },
  header !== undefined ? header : (group.title
    ? h('h2', { class: 'text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-2 px-0.5' }, group.title)
    : null),
  body);
}

export function buttonRow(group, buttons) {
  return h('div', { class: 'flex flex-wrap gap-2', dataset: { gidButtons: group.id } }, buttons);
}

export const usesRows = (group) => group.layout === 'rows';

/** Splits a group's buttons into its defined rows, in row order. */
export function rowsOf(group) {
  const rows = new Map();
  for (const b of group.buttons) {
    const r = b.row || 0;
    if (!rows.has(r)) rows.set(r, []);
    rows.get(r).push(b);
  }
  return [...rows.keys()].sort((a, b) => a - b).map((r) => rows.get(r));
}

/** Rows layout: each row stays on one line and its buttons shrink to fit. `rows` is an array of element arrays. */
export function buttonRows(group, rows, extra = []) {
  return h('div', { class: 'btn-rows', dataset: { gidButtons: group.id } },
    rows.map((els, i) => h('div', { class: 'btn-row', dataset: { row: i } }, els)),
    extra);
}

/** Group body for either layout; `makeEl(btn)` builds each button element. */
export function groupBody(group, makeEl) {
  if (!usesRows(group)) return buttonRow(group, group.buttons.map(makeEl));
  return buttonRows(group, rowsOf(group).map((row) => row.map(makeEl)));
}

export function buttonEl(btn, size, props = {}) {
  return h('button', { type: 'button', class: buttonClass(btn, size, false), dataset: { bid: btn.id }, ...props },
    h('span', { class: `block whitespace-pre-line ${btn.key && size === 'sm' ? 'pr-2.5' : ''}` }, btn.label),
    btn.key ? h('span', { class: 'absolute bottom-0.5 right-1.5 text-[10px] font-medium opacity-55 pointer-events-none' }, keyLabel(btn.key)) : null,
    h('span', {
      class: 'ov-badge hidden absolute -top-2 -right-2 min-w-5 h-5 px-1 rounded-full bg-amber-400 text-zinc-950 text-[11px] font-bold leading-5 text-center ring-2 ring-zinc-950 pointer-events-none',
      title: 'On overlay channel',
    }));
}

export const isEmbed = (group) => group.type === 'embed';
export const EMBED_ASPECTS = [{ id: '16:9', label: '16:9' }, { id: '4:3', label: '4:3' }, { id: '1:1', label: '1:1' }];
const ASPECT_CSS = { '16:9': '16 / 9', '4:3': '4 / 3', '1:1': '1 / 1' };

/** Box with the embed's aspect ratio; `inner` fills it. */
export function embedBox(group, inner) {
  return h('div', {
    class: 'relative w-full bg-black rounded-lg overflow-hidden ring-1 ring-zinc-800',
    style: `aspect-ratio: ${ASPECT_CSS[group.aspect] || ASPECT_CSS['16:9']}`,
  }, inner);
}

/** Live embedded page for the control surface: title bar with reload / open in new tab. */
export function embedCard(group) {
  const frame = h('iframe', {
    src: group.url,
    allow: group.allow_media ? 'camera; microphone; autoplay; fullscreen; display-capture' : 'autoplay; fullscreen',
    allowfullscreen: true,
    referrerpolicy: 'no-referrer',
    loading: 'lazy',
    class: 'absolute inset-0 w-full h-full border-0',
    title: group.title || 'Embedded page',
  });
  const tool = 'inline-flex items-center justify-center size-6 rounded text-zinc-500 hover:text-zinc-100 hover:bg-zinc-800 cursor-pointer text-sm';
  const bar = h('div', { class: 'flex items-center gap-1 mb-2 -mt-0.5 px-0.5 min-h-6' },
    group.title ? h('h2', { class: 'text-[11px] font-semibold uppercase tracking-wider text-zinc-400 truncate' }, group.title) : null,
    h('span', { class: 'flex-1' }),
    h('button', {
      type: 'button', class: tool, title: 'Reload', 'aria-label': 'Reload',
      onclick: () => { frame.src = group.url; },
    }, '↻'),
    h('a', { href: group.url, target: '_blank', rel: 'noopener noreferrer', class: tool, title: 'Open in new tab', 'aria-label': 'Open in new tab' }, '↗'));
  return groupCard(group, { header: bar, body: embedBox(group, frame), attrs: { dataset: { gid: group.id, embed: group.size || 'md' } } });
}

// ---- Audio faders ----------------------------------------------------------------------
export const isFaders = (group) => group.type === 'faders';
export const FADER_BUSES = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
export const BUSMIX_BUSES = ['M', 'A', 'B', 'C', 'D', 'E', 'F', 'G'];
const busName = (b) => (b === 'M' ? 'Master' : `Bus ${b}`);

/** Default label: the input name, "Master", "Bus A" or "Cam 1 → Bus E". */
export function faderName(f) {
  if (f.label) return f.label;
  if (f.target === 'master') return 'Master';
  if (f.target === 'bus') return busName(f.bus);
  if (f.target === 'busmix') return `${f.input || 'Input'} → ${busName(f.bus || 'M')}`;
  return f.input || 'Input';
}

/** vMix reports these levels in its state; an input's bus sends (busmix) it doesn't. */
export const faderSyncs = (f) => f.target !== 'busmix';

/** vMix's current {volume, muted} for a fader, or null if vMix doesn't report it. */
export function faderState(f, idx) {
  const s = idx.state;
  if (!s || !s.online) return null;
  if (f.target === 'master') return (s.audio && s.audio.M) || null;
  if (f.target === 'bus') return (s.audio && s.audio[f.bus]) || null;
  const inp = idx.find(f.input);
  return inp && inp.volume !== null && inp.volume !== undefined ? { volume: inp.volume, muted: !!inp.muted } : null;
}

/** One upright fader: name on top, slider, value underneath. */
export function faderStrip(f, size, props = {}) {
  const range = h('input', {
    type: 'range', min: 0, max: 100, step: 1, value: 0,
    class: 'fader-range', 'aria-label': `${faderName(f)} volume`,
    ...props,
  });
  const value = h('span', { class: 'fader-value' }, '–');
  const muted = h('span', { class: 'fader-muted invisible' }, 'MUTED'); // keeps its space so strips line up
  const duck = f.duck
    ? h('button', { type: 'button', class: 'fader-duck', 'aria-pressed': 'false', title: `Duck to ${f.duck_level ?? 60}` }, 'Duck')
    : null;
  const el = h('div', { class: 'fader-strip', dataset: { fid: f.id, size: size || 'md' } },
    h('span', { class: 'fader-label', title: faderName(f) }, faderName(f)),
    h('div', { class: 'fader-track' }, range),
    value, muted, duck);
  return { el, range, value, muted, duck };
}

export function videoFrame(src) {
  return h('div', { class: 'relative aspect-video bg-black rounded-lg overflow-hidden ring-1 ring-zinc-800' },
    h('iframe', {
      src,
      allow: 'camera; microphone; autoplay; fullscreen; display-capture',
      allowfullscreen: true,
      class: 'absolute inset-0 w-full h-full border-0',
      title: 'vMix Call',
    }));
}
