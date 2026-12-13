// Layout shared by the live control surface and the editor:
// [video | side groups] on top, bottom groups below.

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
