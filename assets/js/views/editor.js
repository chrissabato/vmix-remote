// Layout editor (admin): edit in place, drag to rearrange, side panel for settings.

import { api } from '../api.js';
import { h, cls, button, field, toast, confirmDialog, openModal } from '../ui.js';
import { COLORS, swatchClass, TALLY_TYPES, AUDIO_BUSES, STATUS_TYPES, VIDEO_MIN, VIDEO_MAX, videoPct } from '../theme.js';
import { renderSurface, groupCard, buttonRow, buttonRows, rowsOf, usesRows, buttonEl, keyLabel, normalizeKey, isEmbed, embedBox, EMBED_ASPECTS, isFaders, faderStrip, faderName, FADER_BUSES, BUSMIX_BUSES } from '../surface.js';
import { VMIX_FUNCTIONS, findFunction, suggestTally } from '../vmix-functions.js';
import { exportSport, isExport, isLegacy, convertLegacy, downloadJson, pickJsonFile, newId } from '../import-export.js';
import * as deck from '../streamdeck.js';

const KEY_RE = /^([!-~]|F([1-9]|1[0-2])|Space|Enter|Backspace|Delete|Insert|Home|End|PageUp|PageDown|Arrow(Up|Down|Left|Right))$/;
const FN_RE = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
const URL_RE = /^https?:\/\/[^/\s?#]+/i;
const isHttp = (b) => b.action === 'http';
/** What's wrong with a button, or '' if it's fine. */
const buttonProblem = (b) => {
  if (!b.label || !b.label.trim()) return 'needs a label';
  if (isHttp(b)) return URL_RE.test((b.url || '').trim()) ? '' : 'needs a URL starting with https:// or http://';
  return FN_RE.test(b.function || '') ? '' : 'needs a valid vMix function';
};

function makeButton(p = {}) {
  return {
    id: newId(), label: 'Button', action: 'vmix', url: '', function: '', input: '', selected_name: '', value: '', duration: '', mix: '',
    color: 'zinc', key: '', row: 0, ...p, tally: { type: 'none', arg: '', ...(p.tally || {}) },
  };
}

const GROUP_TEMPLATES = [
  { id: 'empty', label: 'Empty group', make: () => ({ title: 'New group', size: 'md', buttons: [] }) },
  {
    id: 'faders', label: 'Audio faders (input, master and bus volume)', make: () => ({
      type: 'faders', title: 'Audio', size: 'md', buttons: [],
      faders: [{ id: newId(), label: '', target: 'master', input: '', bus: '', duck: false, duck_level: 60 }],
    }),
  },
  {
    id: 'embed', label: 'Web page (iframe) — stats, scoreboard, a second call…', make: () => ({
      type: 'embed', title: '', size: 'md', url: '', aspect: '16:9', allow_media: false, buttons: [],
    }),
  },
  {
    id: 'transitions', label: 'Transitions (Cut, Fade, FTB)', make: () => ({
      title: 'Transitions', size: 'lg', buttons: [
        makeButton({ label: 'CUT', function: 'Cut', color: 'stone' }),
        makeButton({ label: 'FADE', function: 'Fade', duration: '500', color: 'stone' }),
        makeButton({ label: 'FTB', function: 'FadeToBlack', color: 'stone', tally: { type: 'ftb' } }),
      ],
    }),
  },
  {
    id: 'replay', label: 'Replay (mark, play, stop, record)', make: () => ({
      title: 'Replay', size: 'md', buttons: [
        makeButton({ label: 'IN', function: 'ReplayMarkInLive', color: 'yellow' }),
        makeButton({ label: 'OUT', function: 'ReplayMarkOut', color: 'yellow' }),
        makeButton({ label: 'LAST 8s', function: 'ReplayMarkInOutLive', value: '8', color: 'yellow' }),
        makeButton({ label: '▶ PLAY', function: 'ReplayPlaySelectedEventToOutput', color: 'yellow' }),
        makeButton({ label: '■ STOP', function: 'ReplayStopEvents', color: 'yellow' }),
        makeButton({ label: 'REC', function: 'ReplayStartStopRecording', color: 'red', tally: { type: 'replay_recording' } }),
      ],
    }),
  },
];

const BULK_PRESETS = [
  { fn: 'PreviewInput', label: 'Preview (PreviewInput)', color: 'green', tally: { type: 'preview' } },
  { fn: 'CutDirect', label: 'Cut to Program (CutDirect)', color: 'red', tally: { type: 'program' } },
  ...[1, 2, 3, 4].map((n) => ({ fn: `OverlayInput${n}`, label: `Overlay ${n} (OverlayInput${n})`, color: 'blue', tally: { type: 'overlay', arg: String(n) } })),
  { fn: 'AudioBus', label: 'Audio bus toggle (AudioBus)', color: 'amber', tally: { type: 'audiobus', arg: 'A' }, value: 'A' },
];

const clone = (o) => JSON.parse(JSON.stringify(o));
const snap = (d) => JSON.stringify([d.name, d.vmix_host, String(d.vmix_port), d.call_key, d.call_name, d.config]);

export default async function editor(root, { id }, ctx) {
  root.append(h('p', { class: 'p-6 text-zinc-500' }, 'Loading…'));
  let saved;
  try {
    ({ sport: saved } = await api.get(`api/sports.php?id=${id}`));
  } catch (e) {
    if (ctx.alive()) root.replaceChildren(h('p', { class: 'p-6 text-red-300' }, e.message));
    return;
  }
  if (!ctx.alive()) return;

  let draft = clone(saved);
  let savedSnap = snap(draft);
  let selection = null; // {kind:'sport'} | {kind:'group', gid} | {kind:'button', bid} | {kind:'fader', fid} | {kind:'deck', slot, assign}
  let drawerCleanup = null;
  let saving = false;
  let inputs = [];
  let inputsStatus = 'Not loaded';
  let onInputsChanged = null;

  const isDirty = () => snap(draft) !== savedSnap;
  const groups = () => draft.config.groups;
  const findGroup = (gid) => groups().find((g) => g.id === gid) || null;
  const lastRow = (g) => g.buttons.reduce((m, b) => Math.max(m, b.row || 0), 0);

  /** Keeps each group's buttons ordered by row, with rows numbered 0..n-1 (empty rows disappear). */
  function normalizeRows() {
    for (const g of groups()) {
      g.buttons.sort((a, b) => (a.row || 0) - (b.row || 0));
      let prev = null;
      let n = -1;
      for (const b of g.buttons) {
        if ((b.row || 0) !== prev) { prev = b.row || 0; n++; }
        b.row = n;
      }
    }
  }

  function locateFader(fid) {
    for (const g of groups()) {
      const i = (g.faders || []).findIndex((f) => f.id === fid);
      if (i >= 0) return { g, i, f: g.faders[i] };
    }
    return null;
  }

  function locateButton(bid) {
    for (const g of groups()) {
      const i = g.buttons.findIndex((b) => b.id === bid);
      if (i >= 0) return { g, i, b: g.buttons[i] };
    }
    return null;
  }

  // ---- Shell ----------------------------------------------------------------
  const fnList = h('datalist', { id: 'vmix-fn-list' },
    VMIX_FUNCTIONS.map((f) => h('option', { value: f.name, label: `${f.category} — ${f.hint}` })));
  const inputList = h('datalist', { id: 'vmix-input-list' });

  const dirtyLabel = h('span', { class: 'text-xs text-amber-400 hidden' }, 'Unsaved changes');
  const saveBtn = button('Save', 'primary', { onclick: () => save(), title: 'Save (Ctrl+S)' });
  const discardBtn = button('Discard', 'ghost', { onclick: discard });

  const toolbar = h('div', { class: 'shrink-0 flex flex-wrap items-center gap-2 px-3 py-2 border-b border-zinc-800 bg-zinc-900/60' },
    button('Sport settings', 'secondary', { onclick: () => select({ kind: 'sport' }) }),
    button('Stream Deck', 'secondary', { onclick: () => select({ kind: 'deck', slot: null }), title: 'Assign buttons to Stream Deck keys' }),
    button('Import…', 'ghost', { onclick: importFile, title: 'Load a layout exported from here, or the old buttons.json' }),
    button('Export', 'ghost', { onclick: exportFile }),
    h('span', { class: 'flex-1' }),
    dirtyLabel, discardBtn, saveBtn,
    h('a', { href: `#/sport/${id}`, class: `${cls.btn} ${cls.secondary}` }, 'Done → Control'),
  );
  const canvas = h('div', { class: 'flex-1 min-w-0 overflow-auto' });
  const drawer = h('aside', { class: 'w-[23rem] shrink-0 border-l border-zinc-800 bg-zinc-900/60 overflow-y-auto' });
  root.replaceChildren(h('div', { class: 'h-full flex flex-col' },
    fnList, inputList, toolbar, h('div', { class: 'flex-1 min-h-0 flex' }, canvas, drawer)));

  const headerTitle = h('span', { class: 'font-semibold truncate' });
  ctx.setHeader(h('span', { class: 'text-zinc-400 text-sm' }, 'Editing'), headerTitle);

  // ---- Change tracking --------------------------------------------------------
  function updateChrome() {
    const dirty = isDirty();
    headerTitle.textContent = draft.name + (dirty ? ' •' : '');
    dirtyLabel.classList.toggle('hidden', !dirty);
    saveBtn.disabled = !dirty || saving;
    saveBtn.textContent = saving ? 'Saving…' : 'Save';
    discardBtn.disabled = !dirty || saving;
  }
  /** Keeps 32 Stream Deck slots and drops keys whose button was deleted. */
  function normalizeDeck() {
    const ids = new Set(groups().flatMap((g) => g.buttons.map((b) => b.id)));
    draft.config.streamdeck = { ...(draft.config.streamdeck || {}), keys: deck.deckKeys(draft.config).map((k) => (k && ids.has(k) ? k : null)) };
  }

  function changed() {
    normalizeRows();
    normalizeDeck();
    renderCanvas();
    updateChrome();
  }
  ctx.setCanLeave(() => !isDirty());
  const onBeforeUnload = (e) => { if (isDirty()) { e.preventDefault(); e.returnValue = ''; } };
  window.addEventListener('beforeunload', onBeforeUnload);
  const onKey = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); }
    else if (e.key === 'Escape' && !e.target.closest('input, textarea, select')) select(null);
  };
  document.addEventListener('keydown', onKey);
  ctx.onCleanup(() => {
    window.removeEventListener('beforeunload', onBeforeUnload);
    document.removeEventListener('keydown', onKey);
  });

  // ---- Canvas -----------------------------------------------------------------
  function renderCanvas() {
    const sel = selection;
    const groupNode = (g) => {
      const header = h('div', {
        class: 'flex items-center gap-1.5 mb-2 -mt-0.5 cursor-pointer rounded hover:bg-zinc-800/60 px-0.5',
        draggable: 'true', dataset: { dragGroup: g.id }, title: 'Click to edit group · drag to move',
        onclick: () => select({ kind: 'group', gid: g.id }),
      },
      h('span', { class: 'text-zinc-500 cursor-grab select-none leading-none' }, '⠿'),
      h('span', { class: `text-[11px] font-semibold uppercase tracking-wider ${g.title ? 'text-zinc-300' : 'text-zinc-600 italic'}` }, g.title || (isEmbed(g) ? 'Web page' : 'Untitled group')),
      h('span', { class: 'ml-auto text-[10px] text-zinc-600 uppercase' }, isFaders(g) ? `faders · ${g.size}` : isEmbed(g) ? `web page · ${g.aspect} · ${g.size}` : usesRows(g) ? `${g.size} · rows` : g.size));

      if (isFaders(g)) {
        const strips = g.faders.map((f) => {
          const st = faderStrip(f, g.size, { disabled: true, tabindex: -1, style: 'pointer-events: none' });
          st.range.value = 70;
          if (st.duck) { st.duck.tabIndex = -1; st.duck.style.pointerEvents = 'none'; }
          const noInput = (f.target === 'input' || f.target === 'busmix') && !f.input;
          st.value.textContent = noInput ? 'no input' : '';
          if (noInput) st.el.classList.add('is-error');
          st.el.classList.add('cursor-pointer');
          if (sel && sel.kind === 'fader' && sel.fid === f.id) st.el.classList.add('is-selected');
          st.el.title = 'Click to edit fader';
          st.el.addEventListener('click', () => select({ kind: 'fader', fid: f.id }));
          return st.el;
        });
        strips.push(h('button', {
          type: 'button', title: 'Add fader',
          class: 'self-stretch w-12 rounded-lg border border-dashed border-zinc-700 text-zinc-500 hover:text-zinc-200 hover:border-zinc-400 cursor-pointer text-lg',
          onclick: () => addFader(g),
        }, '+'));
        const card = groupCard(g, { header, body: h('div', { class: 'fader-bank' }, strips), attrs: { dataset: { gid: g.id, faders: '1' } } });
        if (sel && sel.kind === 'group' && sel.gid === g.id) card.classList.add('is-selected');
        return card;
      }

      if (isEmbed(g)) {
        // Placeholder instead of the live page, so it doesn't reload on every edit.
        let host = '';
        try { host = g.url ? new URL(g.url).host : ''; } catch { host = ''; }
        const ph = h('div', {
          class: 'absolute inset-0 flex flex-col items-center justify-center gap-1 text-sm text-center p-3 cursor-pointer bg-zinc-900 border border-dashed border-zinc-700 rounded-lg hover:border-zinc-500',
          onclick: () => select({ kind: 'group', gid: g.id }),
        },
        h('span', { class: 'font-medium text-zinc-400' }, 'Embedded web page'),
        h('span', { class: g.url && host ? 'text-zinc-500 break-all' : 'text-red-300' }, host || (g.url ? 'Invalid URL' : 'No URL set')));
        const card = groupCard(g, { header, body: embedBox(g, ph), attrs: { dataset: { gid: g.id, embed: g.size || 'md' } } });
        if (sel && sel.kind === 'group' && sel.gid === g.id) card.classList.add('is-selected');
        return card;
      }

      const btnEl = (b) => {
        const el = buttonEl(b, g.size, { draggable: 'true', title: isHttp(b) ? `GET ${b.url || '(no URL)'}` : (b.function || 'No function set') });
        if (buttonProblem(b)) el.classList.add('needs-fix');
        if (sel && sel.kind === 'button' && sel.bid === b.id) el.classList.add('is-selected');
        el.addEventListener('click', () => select({ kind: 'button', bid: b.id }));
        return el;
      };
      const plus = (row) => h('button', {
        type: 'button', title: row === undefined ? 'Add button' : `Add button to row ${row + 1}`,
        class: 'min-h-9 min-w-10 rounded-lg border border-dashed border-zinc-700 text-zinc-500 hover:text-zinc-200 hover:border-zinc-400 cursor-pointer text-lg',
        onclick: () => addButton(g, row),
      }, '+');

      let body;
      if (usesRows(g)) {
        const rows = rowsOf(g).map((row, i) => [...row.map(btnEl), plus(i)]);
        const next = rows.length;
        if (!next) rows.push([plus(0)]);
        body = buttonRows(g, rows, next ? h('button', {
          type: 'button', title: 'Start a new row (or drop a button here)',
          class: 'add-row self-start rounded-lg border border-dashed border-zinc-700 text-zinc-500 hover:text-zinc-200 hover:border-zinc-400 cursor-pointer text-xs px-3 py-1',
          onclick: () => addButton(g, next),
        }, '+ Row') : null);
      } else {
        body = buttonRow(g, [...g.buttons.map(btnEl), plus()]);
      }

      const card = groupCard(g, { header, body });
      if (sel && sel.kind === 'group' && sel.gid === g.id) card.classList.add('is-selected');
      return card;
    };
    const addTile = (zone) => h('button', {
      type: 'button',
      class: 'rounded-xl border border-dashed border-zinc-700 text-zinc-500 hover:text-zinc-200 hover:border-zinc-400 cursor-pointer text-sm px-4 py-3',
      onclick: () => addGroupMenu(zone),
    }, zone === 'side' ? '+ Add group beside video' : '+ Add group below');

    const video = h('div', {
      class: 'relative aspect-video rounded-lg bg-zinc-900 border border-dashed border-zinc-700 flex flex-col items-center justify-center gap-1 text-sm text-zinc-500 text-center p-4 cursor-pointer hover:border-zinc-500',
      onclick: () => select({ kind: 'sport' }),
    },
    h('span', { class: 'font-medium text-zinc-400' }, 'vMix Call video'),
    h('span', null, draft.call_key ? `Key ${draft.call_key}` : 'No call key set — operators will see no video and side groups move into the main flow.'));

    const surface = renderSurface(draft, video, groupNode, { side: [addTile('side')], bottom: [addTile('bottom')] });
    attachVideoResize(surface);
    const scrollTop = canvas.scrollTop;
    canvas.replaceChildren(surface);
    canvas.scrollTop = scrollTop;
    deck.refresh();
  }

  /** Drag handle on the video's right edge; also responds to arrow keys. */
  function attachVideoResize(surface) {
    const cell = surface.querySelector('.zone-video');
    if (!cell) return;
    const label = h('span', { class: 'video-resize-label' }, `${videoPct(draft.config.video)}%`);
    const handle = h('div', {
      class: 'video-resize', role: 'separator', tabindex: '0', 'aria-orientation': 'vertical',
      'aria-label': 'Video width', 'aria-valuemin': VIDEO_MIN, 'aria-valuemax': VIDEO_MAX,
      'aria-valuenow': videoPct(draft.config.video), title: 'Drag to resize the video',
    });
    cell.append(handle, label);

    const apply = (pct) => {
      pct = videoPct(pct);
      draft.config.video = pct;
      surface.style.setProperty('--video-w', `${pct}%`);
      label.textContent = `${pct}%`;
      handle.setAttribute('aria-valuenow', pct);
    };
    const pctAt = (clientX) => {
      const cs = getComputedStyle(surface);
      const r = surface.getBoundingClientRect();
      const left = r.left + parseFloat(cs.paddingLeft);
      const width = r.width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      return ((clientX - left) / width) * 100;
    };

    handle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      handle.setPointerCapture(e.pointerId);
      handle.classList.add('is-dragging');
      surface.classList.add('is-resizing');
      const start = draft.config.video;
      const move = (ev) => apply(pctAt(ev.clientX));
      const end = () => {
        handle.removeEventListener('pointermove', move);
        handle.removeEventListener('pointerup', end);
        handle.removeEventListener('pointercancel', end);
        handle.classList.remove('is-dragging');
        surface.classList.remove('is-resizing');
        if (draft.config.video !== start) { changed(); if (selection && selection.kind === 'sport') renderDrawer(); }
      };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', end);
      handle.addEventListener('pointercancel', end);
    });
    handle.addEventListener('click', (e) => e.stopPropagation()); // don't select the video cell
    handle.addEventListener('keydown', (e) => {
      const step = e.shiftKey ? 5 : 1;
      const cur = videoPct(draft.config.video);
      let next = null;
      if (e.key === 'ArrowLeft') next = cur - step;
      else if (e.key === 'ArrowRight') next = cur + step;
      else if (e.key === 'Home') next = VIDEO_MIN;
      else if (e.key === 'End') next = VIDEO_MAX;
      if (next === null) return;
      e.preventDefault();
      apply(next);
      updateChrome();
      if (selection && selection.kind === 'sport') renderDrawer();
    });
  }

  // ---- Selection / drawer -------------------------------------------------------
  function select(sel) {
    selection = sel;
    renderCanvas();
    renderDrawer();
  }

  function renderDrawer() {
    onInputsChanged = null;
    if (drawerCleanup) { drawerCleanup(); drawerCleanup = null; }
    const s = selection;
    let body;
    if (s && s.kind === 'sport') body = sportForm();
    else if (s && s.kind === 'deck') body = deckForm(s);
    else if (s && s.kind === 'fader' && locateFader(s.fid)) { const { g, f } = locateFader(s.fid); body = faderForm(g, f); }
    else if (s && s.kind === 'group' && findGroup(s.gid)) body = groupForm(findGroup(s.gid));
    else if (s && s.kind === 'button' && locateButton(s.bid)) { const { g, b } = locateButton(s.bid); body = buttonForm(g, b); }
    else {
      body = h('div', { class: 'p-5 space-y-3 text-sm text-zinc-400' },
        h('h2', { class: 'text-zinc-100 font-semibold' }, 'Editing layout'),
        h('p', null, 'Click a button or a group title to edit it. Drag buttons and group titles to rearrange them.'),
        h('p', null, 'Nothing changes for operators until you Save.'),
        h('p', null, 'Shortcuts: Ctrl+S saves, Esc closes this panel.'));
    }
    drawer.replaceChildren(body);
  }

  const panel = (title, ...children) => h('div', { class: 'p-4 space-y-4' },
    h('div', { class: 'flex items-center gap-2' },
      h('h2', { class: 'font-semibold flex-1' }, title),
      h('button', { type: 'button', class: `${cls.btn} ${cls.ghost} h-7 px-2`, onclick: () => select(null), title: 'Close (Esc)' }, '✕')),
    ...children);

  const section = (title, ...children) => h('div', { class: 'space-y-3 pt-3 border-t border-zinc-800' },
    h('h3', { class: 'text-xs font-semibold uppercase tracking-wider text-zinc-500' }, title), ...children);

  function textInput(obj, key, props = {}, after) {
    return h('input', {
      class: cls.input, value: obj[key] ?? '', spellcheck: 'false', autocomplete: 'off', ...props,
      oninput: (e) => { obj[key] = e.target.value; if (after) after(e); changed(); },
    });
  }

  function segmented(options, current, onPick) {
    return h('div', { class: 'inline-flex rounded-md ring-1 ring-inset ring-zinc-700 overflow-hidden' },
      options.map((o) => h('button', {
        type: 'button',
        class: `h-8 px-3 text-sm cursor-pointer ${o.id === current ? 'bg-blue-600 text-white' : 'text-zinc-300 hover:bg-zinc-800'}`,
        onclick: () => onPick(o.id),
      }, o.label)));
  }

  // ---- Sport settings -----------------------------------------------------------
  function sportForm() {
    const result = h('p', { class: 'text-xs text-zinc-500' });
    const hostInput = textInput(draft, 'vmix_host', { placeholder: '192.168.1.50' });
    const portInput = textInput(draft, 'vmix_port', { type: 'number', min: 1, max: 65535, placeholder: '8088' });
    hostInput.addEventListener('change', () => {
      // Accept a pasted URL like http://10.0.0.5:8088/api
      const m = hostInput.value.trim().match(/^(?:https?:\/\/)?([^/:\s]+)(?::(\d+))?/i);
      if (m && (m[1] !== hostInput.value || m[2])) {
        draft.vmix_host = m[1];
        hostInput.value = m[1];
        if (m[2]) { draft.vmix_port = Number(m[2]); portInput.value = m[2]; }
        changed();
      }
    });
    const test = async () => {
      result.className = 'text-xs text-zinc-400';
      result.textContent = 'Connecting…';
      await loadInputs();
      result.className = `text-xs ${inputs.length ? 'text-green-400' : 'text-red-300'}`;
      result.textContent = inputsStatus;
    };

    const statusBoxes = STATUS_TYPES.map((st) => h('label', { class: 'flex items-center gap-2 text-sm' },
      h('input', {
        type: 'checkbox', class: 'accent-blue-500 size-4', checked: draft.config.status.includes(st.id),
        onchange: (e) => {
          const set = new Set(draft.config.status);
          if (e.target.checked) set.add(st.id); else set.delete(st.id);
          draft.config.status = STATUS_TYPES.map((x) => x.id).filter((x) => set.has(x));
          changed();
        },
      }),
      h('span', { class: 'font-mono text-[11px] w-16 text-zinc-400' }, st.label), st.desc));

    return panel('Sport settings',
      field('Name', textInput(draft, 'name', { maxlength: 60 })),
      section('vMix connection',
        h('div', { class: 'grid grid-cols-[1fr_6rem] gap-2' },
          field('Address', hostInput), field('Port', portInput)),
        h('p', { class: 'text-xs text-zinc-500' }, 'The web server connects to this address, so it must be reachable from the server — not just from your laptop. vMix’s default port is 8088.'),
        h('div', { class: 'flex items-center gap-3' }, button('Test connection', 'secondary', { onclick: test }), result)),
      section('Video',
        field('vMix Call key', textInput(draft, 'call_key', { placeholder: 'e.g. 1234567890' }), 'Leave blank for no video.'),
        field('Call name', textInput(draft, 'call_name', { placeholder: 'TD' }), 'Name shown in vMix for this caller.'),
        h('div', null, h('span', { class: cls.label }, `Video width · ${videoPct(draft.config.video)}%`),
          h('p', { class: 'text-xs text-zinc-500' }, `Drag the handle on the right edge of the video to resize it (${VIDEO_MIN}–${VIDEO_MAX}% of the screen). On phones and narrow windows the video is always full width.`))),
      section('Status bar', ...statusBoxes));
  }

  // ---- Stream Deck ---------------------------------------------------------------------
  const deckSlotsOf = (bid) => deck.deckKeys(draft.config).flatMap((k, i) => (k === bid ? [i] : []));
  const onMk2 = (slot) => slot % deck.DECK_COLS < deck.MK2_COLS && Math.floor(slot / deck.DECK_COLS) < deck.MK2_ROWS;

  function setDeckKey(slot, bid) {
    const keys = deck.deckKeys(draft.config);
    keys[slot] = bid;
    draft.config.streamdeck = { ...(draft.config.streamdeck || {}), keys };
    changed();
  }

  function deckLine(b) {
    const slots = deckSlotsOf(b.id);
    return h('div', null, h('span', { class: cls.label }, 'Stream Deck'),
      h('div', { class: 'flex items-center gap-2 text-sm' },
        h('span', { class: slots.length ? 'text-zinc-200' : 'text-zinc-500' },
          slots.length ? slots.map(deck.slotLabel).join(' · ') : 'Not on a key'),
        button(slots.length ? 'Change' : 'Put on a key…', 'ghost', {
          class: 'h-7 px-2 ml-auto',
          onclick: () => select({ kind: 'deck', slot: slots.length ? slots[0] : null, assign: b.id }),
        })));
  }

  function deckForm(s) {
    const keys = deck.deckKeys(draft.config);
    const assignBtn = s.assign ? locateButton(s.assign) : null;
    const cellPx = 72;

    const cells = keys.map((bid, slot) => {
      const loc = bid ? locateButton(bid) : null;
      const cell = h('button', {
        type: 'button',
        class: `deck-cell relative aspect-square rounded-md cursor-pointer ${loc ? '' : 'border border-dashed border-zinc-700 hover:border-zinc-400'} ${s.slot === slot ? 'is-selected' : ''}`,
        style: `grid-column: ${(slot % deck.DECK_COLS) + 1}; grid-row: ${Math.floor(slot / deck.DECK_COLS) + 1}`,
        title: `${deck.slotLabel(slot)}${loc ? ` — ${loc.b.label}` : ' — empty'}${onMk2(slot) ? '' : ' (XL only)'}`,
        draggable: loc ? 'true' : 'false',
        dataset: { slot },
        onclick: () => {
          if (assignBtn) { setDeckKey(slot, assignBtn.b.id); select({ kind: 'deck', slot }); return; }
          select({ kind: 'deck', slot });
        },
      });
      if (loc) {
        const c = h('canvas', { width: cellPx, height: cellPx, class: 'absolute inset-0 w-full h-full rounded-md' });
        deck.drawKey(c, { btn: loc.b, live: false });
        cell.append(c);
      }
      return cell;
    });
    const mk2 = h('div', {
      class: 'pointer-events-none rounded-lg ring-2 ring-sky-500/60 -m-1',
      style: `grid-column: 1 / span ${deck.MK2_COLS}; grid-row: 1 / span ${deck.MK2_ROWS}`,
    });
    const grid = h('div', {
      class: 'grid gap-1',
      style: `grid-template-columns: repeat(${deck.DECK_COLS}, minmax(0, 1fr))`,
    }, mk2, cells);

    // Drop on-canvas buttons onto keys; drag keys onto other keys to swap.
    let fromSlot = null;
    grid.addEventListener('dragstart', (e) => {
      const c = e.target.closest('[data-slot]');
      if (!c) return;
      fromSlot = Number(c.dataset.slot);
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', String(fromSlot));
    });
    grid.addEventListener('dragend', () => { fromSlot = null; });
    grid.addEventListener('dragover', (e) => {
      const c = e.target.closest('[data-slot]');
      if (!c || (fromSlot === null && !(drag && drag.kind === 'button'))) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
    });
    grid.addEventListener('drop', (e) => {
      const c = e.target.closest('[data-slot]');
      if (!c) return;
      e.preventDefault();
      const to = Number(c.dataset.slot);
      if (fromSlot !== null) {
        const ks = deck.deckKeys(draft.config);
        [ks[to], ks[fromSlot]] = [ks[fromSlot], ks[to]];
        draft.config.streamdeck = { ...(draft.config.streamdeck || {}), keys: ks };
        fromSlot = null;
        changed();
        select({ kind: 'deck', slot: to });
      } else if (drag && drag.kind === 'button') {
        const bid = drag.bid;
        drag = null;
        setDeckKey(to, bid);
        select({ kind: 'deck', slot: to });
      }
    });

    // Selected key: choose its button.
    let detail = null;
    if (s.slot !== null && s.slot !== undefined) {
      const current = keys[s.slot];
      const sel = h('select', {
        class: cls.input,
        onchange: (e) => { setDeckKey(s.slot, e.target.value || null); renderDrawer(); },
      },
      h('option', { value: '', selected: !current }, '— Empty —'),
      groups().filter((g) => !isEmbed(g)).map((g) => h('optgroup', { label: g.title || 'Untitled group' },
        g.buttons.map((b) => h('option', { value: b.id, selected: b.id === current }, b.label.replace(/\n/g, ' '))))));
      detail = section(`${deck.slotLabel(s.slot)}${onMk2(s.slot) ? '' : ' · XL only'}`,
        field('Button', sel),
        h('div', { class: 'flex gap-2' },
          current ? button('Edit button', 'secondary', { onclick: () => select({ kind: 'button', bid: current }) }) : null,
          current ? button('Clear key', 'ghost', { onclick: () => { setDeckKey(s.slot, null); renderDrawer(); } }) : null));
    }

    const why = deck.deckSupport();
    const connectBtn = why ? null : deck.deckButton(`${cls.btn} ${cls.secondary}`);
    if (connectBtn) drawerCleanup = connectBtn.cleanup;

    return panel('Stream Deck',
      assignBtn ? h('p', { class: 'rounded-md bg-blue-950 ring-1 ring-blue-800 text-blue-100 text-sm px-3 py-2' },
        `Click a key to put “${assignBtn.b.label}” on it.`) : null,
      h('p', { class: 'text-xs text-zinc-500' },
        'Click a key to choose its button, or drag a button from the layout onto a key. Drag keys to swap them. ',
        'The outlined corner is what a 15-key Stream Deck MK.2 shows; the full grid is the 32-key XL.'),
      grid,
      detail,
      section('Preview on a device',
        why ? h('p', { class: 'text-xs text-amber-300' }, why) : connectBtn,
        h('p', { class: 'text-xs text-zinc-500' },
          'A connected deck shows this layout live while you edit; press a key to select it here. Quit the Elgato Stream Deck app first.')));
  }

  // ---- Group ------------------------------------------------------------------------
  function embedForm(g) {
    const insecure = /^http:\/\//i.test(g.url || '') && location.protocol === 'https:';
    return panel('Web page',
      field('Title', textInput(g, 'title', { maxlength: 40, placeholder: 'e.g. Stats' }), 'Leave blank to hide the title. Operators always get reload and open-in-new-tab buttons.'),
      field('URL', textInput(g, 'url', { type: 'url', maxlength: 2000, placeholder: 'https://…' }, () => { renderDrawerSoon(); }),
        insecure
          ? h('span', { class: 'text-amber-300' }, 'This site is on HTTPS, so browsers will block an http:// page. Use an https:// address.')
          : 'Some sites refuse to be embedded (they send X-Frame-Options or a frame-ancestors policy) and will show blank or an error — try it on the control page.'),
      h('div', null, h('span', { class: cls.label }, 'Placement'),
        segmented([{ id: 'side', label: 'Beside video' }, { id: 'bottom', label: 'Below video' }], g.zone,
          (z) => { g.zone = z; changed(); renderDrawer(); })),
      h('div', null, h('span', { class: cls.label }, 'Shape'),
        segmented(EMBED_ASPECTS, g.aspect || '16:9', (a) => { g.aspect = a; changed(); renderDrawer(); })),
      h('div', null, h('span', { class: cls.label }, 'Width below the video'),
        segmented([{ id: 'sm', label: 'Small' }, { id: 'md', label: 'Medium' }, { id: 'lg', label: 'Large' }], g.size,
          (z) => { g.size = z; changed(); renderDrawer(); }),
        h('span', { class: 'block mt-1 text-xs text-zinc-500' }, 'Beside the video it always fills the column.')),
      h('label', { class: 'flex items-start gap-2 text-sm cursor-pointer' },
        h('input', {
          type: 'checkbox', class: 'accent-blue-500 size-4 mt-0.5', checked: !!g.allow_media,
          onchange: (e) => { g.allow_media = e.target.checked; changed(); },
        }),
        h('span', null, 'Allow camera, microphone and screen sharing',
          h('span', { class: 'block text-xs text-zinc-500' }, 'Only for pages that need it, such as a second vMix Call.'))),
      section('Danger zone',
        button('Delete web page', 'danger', {
          onclick: async () => {
            if (!await confirmDialog(`Delete “${g.title || 'Web page'}”?`, { okLabel: 'Delete', danger: true })) return;
            draft.config.groups = groups().filter((x) => x !== g);
            changed();
            select(null);
          },
        })));
  }

  // ---- Audio faders -----------------------------------------------------------------
  function addFader(g, props = {}) {
    const f = { id: newId(), label: '', target: 'input', input: '', bus: '', duck: false, duck_level: 60, ...props };
    g.faders.push(f);
    changed();
    if (!props.input) select({ kind: 'fader', fid: f.id });
    return f;
  }

  function faderGroupForm(g) {
    const bulk = h('div', { class: 'space-y-2' });
    const renderBulk = () => {
      if (!inputs.length) {
        bulk.replaceChildren(
          h('p', { class: 'text-xs text-zinc-500' }, `Inputs: ${inputsStatus}`),
          button('Load inputs from vMix', 'secondary', { onclick: loadInputs }));
        return;
      }
      const have = new Set(g.faders.filter((f) => f.target === 'input').map((f) => f.input.toLowerCase()));
      const checks = inputs.map((inp) => h('label', { class: 'flex items-center gap-2 py-1 text-sm cursor-pointer' },
        h('input', { type: 'checkbox', class: 'accent-blue-500 size-4', value: inp.number, disabled: have.has(inp.title.toLowerCase()) }),
        h('span', { class: 'truncate' }, `${inp.number}. ${inp.title}`),
        h('span', { class: 'ml-auto text-xs text-zinc-500' }, have.has(inp.title.toLowerCase()) ? 'has fader' : inp.type)));
      bulk.replaceChildren(
        h('div', { class: 'max-h-56 overflow-y-auto rounded-md ring-1 ring-inset ring-zinc-800 px-2 py-1' }, checks),
        button('Add faders for selected inputs', 'secondary', {
          onclick: () => {
            const chosen = checks.map((c) => c.querySelector('input')).filter((c) => c.checked).map((c) => inputs.find((i) => String(i.number) === c.value));
            if (!chosen.length) { toast('Tick at least one input'); return; }
            for (const inp of chosen) {
              g.faders.push({ id: newId(), label: (inp.shortTitle || inp.title).slice(0, 40), target: 'input', input: inp.title, bus: '', duck: false, duck_level: 60 });
            }
            changed();
            toast(`Added ${chosen.length} fader${chosen.length > 1 ? 's' : ''}`, 'success');
            renderDrawer();
          },
        }));
    };
    renderBulk();
    onInputsChanged = renderBulk;

    return panel('Audio faders',
      field('Title', textInput(g, 'title', { maxlength: 40, placeholder: 'e.g. Audio' }), 'Leave blank to hide the title.'),
      h('div', null, h('span', { class: cls.label }, 'Placement'),
        segmented([{ id: 'side', label: 'Beside video' }, { id: 'bottom', label: 'Below video' }], g.zone,
          (z) => { g.zone = z; changed(); renderDrawer(); })),
      h('div', null, h('span', { class: cls.label }, 'Fader height'),
        segmented([{ id: 'sm', label: 'Short' }, { id: 'md', label: 'Medium' }, { id: 'lg', label: 'Tall' }], g.size,
          (z) => { g.size = z; changed(); renderDrawer(); })),
      h('div', { class: 'flex gap-2' },
        button('Add fader', 'secondary', { onclick: () => addFader(g) }),
        button('Add master', 'ghost', { onclick: () => addFader(g, { target: 'master' }) })),
      section('Add faders from vMix inputs', bulk),
      section('Danger zone',
        button('Delete group', 'danger', {
          onclick: async () => {
            if (g.faders.length && !await confirmDialog(`Delete “${g.title || 'Audio faders'}” and its ${g.faders.length} fader(s)?`, { okLabel: 'Delete', danger: true })) return;
            draft.config.groups = groups().filter((x) => x !== g);
            changed();
            select(null);
          },
        })));
  }

  function faderForm(g, f) {
    const i = g.faders.indexOf(f);
    const move = (d) => {
      const j = i + d;
      if (j < 0 || j >= g.faders.length) return;
      [g.faders[i], g.faders[j]] = [g.faders[j], g.faders[i]];
      changed();
      renderDrawer();
    };
    const inputHint = h('span', { class: 'block mt-1 text-xs text-zinc-500' },
      inputs.length ? 'Pick from the list or type a title or number.' : `Inputs: ${inputsStatus}`);
    const inputField = field('Input', textInput(f, 'input', { list: 'vmix-input-list', maxlength: 200, placeholder: 'e.g. Cam 1' }), inputHint);
    const target = f.target === 'master'
      ? h('p', { class: 'text-xs text-zinc-500' }, 'Sends SetMasterVolume.')
      : f.target === 'busmix'
        ? h('div', { class: 'space-y-3' }, inputField,
          h('div', null, h('span', { class: cls.label }, 'Send to'),
            segmented(BUSMIX_BUSES.map((b) => ({ id: b, label: b === 'M' ? 'Master' : b })), f.bus || 'M', (b) => { f.bus = b; changed(); renderDrawer(); }),
            h('span', { class: 'block mt-1 text-xs text-zinc-500' },
              `Sends SetVolumeBusMixer${f.bus || 'M'}: how much of this input goes to that bus. vMix doesn’t report this level, so the fader can’t follow changes made in vMix; it shows the last value sent from the operator’s browser.`)))
      : f.target === 'bus'
        ? h('div', null, h('span', { class: cls.label }, 'Bus'),
          segmented(FADER_BUSES.map((b) => ({ id: b, label: b })), f.bus || 'A', (b) => { f.bus = b; changed(); renderDrawer(); }),
          h('span', { class: 'block mt-1 text-xs text-zinc-500' }, `Sends SetBus${f.bus || 'A'}Volume.`))
        : inputField;

    return panel(`Fader · ${g.title || 'Audio faders'}`,
      field('Label', textInput(f, 'label', { maxlength: 40, placeholder: faderName({ ...f, label: '' }) }), 'Leave blank to use the input or bus name.'),
      h('div', null, h('span', { class: cls.label }, 'Controls'),
        segmented([{ id: 'input', label: 'Input' }, { id: 'busmix', label: 'Input → bus' }, { id: 'master', label: 'Master' }, { id: 'bus', label: 'Bus' }], f.target,
          (t) => {
            f.target = t;
            if (t === 'bus' && !FADER_BUSES.includes(f.bus)) f.bus = 'A';
            if (t === 'busmix' && !BUSMIX_BUSES.includes(f.bus)) f.bus = 'M';
            changed();
            renderDrawer();
          })),
      target,
      f.target === 'busmix' ? null : h('p', { class: 'text-xs text-zinc-500' }, 'Operators drag it to set the level (0–100); it follows vMix when the level changes there.'),
      section('Duck',
        h('label', { class: 'flex items-start gap-2 text-sm cursor-pointer' },
          h('input', {
            type: 'checkbox', class: 'accent-blue-500 size-4 mt-0.5', checked: !!f.duck,
            onchange: (e) => {
              f.duck = e.target.checked;
              if (f.duck_level === undefined || f.duck_level === null || f.duck_level === '') f.duck_level = 60;
              changed();
              renderDrawer();
            },
          }),
          h('span', null, 'Duck button',
            h('span', { class: 'block text-xs text-zinc-500' },
              'Drops the level to the duck level while on, and returns it to where it was when turned off. Moving the fader cancels it. It never raises a level that is already lower.'))),
        f.duck ? field('Duck level (0–100)', h('input', {
          type: 'number', min: 0, max: 100, step: 1, class: `${cls.input} w-28`, value: f.duck_level ?? 60,
          oninput: (e) => {
            const n = Math.round(Number(e.target.value));
            f.duck_level = Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 60;
            changed();
          },
        })) : null),
      section('',
        h('div', { class: 'flex flex-wrap gap-2' },
          button('← Move left', 'ghost', { disabled: i === 0, onclick: () => move(-1) }),
          button('Move right →', 'ghost', { disabled: i === g.faders.length - 1, onclick: () => move(1) }),
          button('Delete fader', 'danger', {
            class: 'ml-auto',
            onclick: () => {
              g.faders.splice(i, 1);
              changed();
              select({ kind: 'group', gid: g.id });
            },
          }))));
  }

  // Re-render the drawer after typing stops (keeps the URL warning current without losing focus).
  let drawerTimer = null;
  function renderDrawerSoon() {
    clearTimeout(drawerTimer);
    drawerTimer = setTimeout(() => {
      const active = document.activeElement;
      const pos = active && active.selectionStart;
      const wasUrl = active && active.type === 'url';
      renderDrawer();
      if (wasUrl) { const el = drawer.querySelector('input[type=url]'); if (el) { el.focus(); try { el.setSelectionRange(pos, pos); } catch { /* ignore */ } } }
    }, 600);
  }

  function groupForm(g) {
    if (isEmbed(g)) return embedForm(g);
    if (isFaders(g)) return faderGroupForm(g);
    const bulk = h('div', { class: 'space-y-2' });
    const renderBulk = () => {
      if (!inputs.length) {
        bulk.replaceChildren(
          h('p', { class: 'text-xs text-zinc-500' }, `Inputs: ${inputsStatus}`),
          button('Load inputs from vMix', 'secondary', { onclick: loadInputs }));
        return;
      }
      const presetSel = h('select', { class: cls.input }, BULK_PRESETS.map((p, i) => h('option', { value: i }, p.label)));
      const checks = inputs.map((inp) => h('label', { class: 'flex items-center gap-2 text-sm py-0.5' },
        h('input', { type: 'checkbox', class: 'accent-blue-500 size-4', value: inp.number }),
        h('span', { class: 'text-zinc-500 tabular-nums w-7 text-right' }, inp.number),
        h('span', { class: 'truncate' }, inp.title),
        h('span', { class: 'ml-auto text-[11px] text-zinc-600' }, inp.type)));
      const list = h('div', { class: 'max-h-56 overflow-y-auto rounded-md ring-1 ring-inset ring-zinc-800 px-2 py-1' }, checks);
      bulk.replaceChildren(field('Button action', presetSel), list,
        button('Add selected inputs', 'secondary', {
          onclick: () => {
            const preset = BULK_PRESETS[presetSel.value];
            const chosen = checks.map((c) => c.querySelector('input')).filter((c) => c.checked).map((c) => inputs.find((i) => String(i.number) === c.value));
            if (!chosen.length) { toast('Tick at least one input'); return; }
            const row = usesRows(g) && g.buttons.length ? lastRow(g) + 1 : 0; // inputs get a row of their own
            for (const inp of chosen) {
              g.buttons.push(makeButton({
                row,
                label: (inp.shortTitle || inp.title).slice(0, 40), function: preset.fn, input: inp.title,
                value: preset.value || '', color: preset.color, tally: preset.tally,
              }));
            }
            changed();
            toast(`Added ${chosen.length} button${chosen.length > 1 ? 's' : ''}`, 'success');
            renderDrawer();
          },
        }));
    };
    renderBulk();
    onInputsChanged = renderBulk;

    return panel('Group',
      field('Title', textInput(g, 'title', { maxlength: 40, placeholder: 'e.g. Program' }), 'Leave blank to hide the title.'),
      h('div', null, h('span', { class: cls.label }, 'Placement'),
        segmented([{ id: 'side', label: 'Beside video' }, { id: 'bottom', label: 'Below video' }], g.zone,
          (z) => { g.zone = z; changed(); renderDrawer(); })),
      h('div', null, h('span', { class: cls.label }, 'Button size'),
        segmented([{ id: 'sm', label: 'Small' }, { id: 'md', label: 'Medium' }, { id: 'lg', label: 'Large' }], g.size,
          (z) => { g.size = z; changed(); renderDrawer(); })),
      h('div', null, h('span', { class: cls.label }, 'Button layout'),
        segmented([{ id: 'wrap', label: 'Wrap to fit' }, { id: 'rows', label: 'Defined rows' }], g.layout || 'wrap',
          (z) => { g.layout = z; changed(); renderDrawer(); }),
        h('span', { class: 'block mt-1 text-xs text-zinc-500' }, usesRows(g)
          ? 'Each row stays on one line; buttons shrink on narrow screens. Use “+ Row” or drag buttons between rows.'
          : 'Buttons flow left to right and wrap where space runs out.')),
      section('Add buttons from vMix inputs', bulk),
      section('Danger zone',
        button('Delete group', 'danger', {
          onclick: async () => {
            if (g.buttons.length && !await confirmDialog(`Delete “${g.title || 'Untitled group'}” and its ${g.buttons.length} button(s)?`, { okLabel: 'Delete', danger: true })) return;
            draft.config.groups = groups().filter((x) => x !== g);
            changed();
            select(null);
          },
        })));
  }

  function addGroupMenu(zone) {
    let modal = null;
    const choose = (tpl) => {
      const g = { id: newId(), zone, ...tpl.make() };
      groups().push(g);
      modal.close();
      changed();
      select({ kind: 'group', gid: g.id });
    };
    modal = openModal({
      title: zone === 'side' ? 'Add group beside video' : 'Add group below video',
      body: h('div', { class: 'grid gap-2' }, GROUP_TEMPLATES.map((tpl) => h('button', {
        type: 'button',
        class: 'text-left rounded-lg ring-1 ring-inset ring-zinc-700 hover:ring-blue-500 hover:bg-zinc-800 px-3 py-2.5 text-sm cursor-pointer',
        onclick: () => choose(tpl),
      }, tpl.label))),
      actions: [{ label: 'Cancel', onClick: (close) => close() }],
    });
  }

  function addButton(g, row = lastRow(g)) {
    const inRow = g.buttons.filter((x) => (x.row || 0) === row);
    const like = inRow[inRow.length - 1] || g.buttons[g.buttons.length - 1];
    const b = makeButton({ label: 'New', color: like ? like.color : 'zinc', row });
    g.buttons.push(b); // normalizeRows() moves it to the end of its row
    changed();
    select({ kind: 'button', bid: b.id });
    const label = drawer.querySelector('input');
    if (label) { label.focus(); label.select(); }
  }

  // ---- Button -------------------------------------------------------------------------
  function httpSection(b) {
    const urlHint = h('span', { class: 'block mt-1 text-xs' });
    const updateUrlHint = () => {
      const u = (b.url || '').trim();
      if (!u) { urlHint.className = 'block mt-1 text-xs text-red-300'; urlHint.textContent = 'Required.'; }
      else if (!URL_RE.test(u)) { urlHint.className = 'block mt-1 text-xs text-red-300'; urlHint.textContent = 'Must start with https:// or http://'; }
      else { urlHint.className = 'block mt-1 text-xs text-zinc-500'; urlHint.textContent = 'Sent as a GET from the web server, so it must be reachable from the server. Put any parameters in the URL.'; }
    };
    updateUrlHint();
    const result = h('span', { class: 'text-xs text-zinc-500 min-w-0 break-words' });
    return section('Web request',
      field('URL', textInput(b, 'url', { type: 'url', maxlength: 2000, placeholder: 'https://example.com/api?go=1', class: `${cls.input} font-mono` }, updateUrlHint), urlHint),
      h('div', { class: 'flex items-center gap-2' },
        button('Test request', 'secondary', {
          class: 'shrink-0',
          onclick: async () => {
            if (!URL_RE.test((b.url || '').trim())) { toast('Enter a URL first', 'error'); return; }
            result.className = 'text-xs text-zinc-500 min-w-0 break-words';
            result.textContent = 'Sending…';
            try {
              const r = await api.post('api/vmix.php', { sport: Number(id), action: 'http', url: b.url.trim() }, { timeout: 15000 });
              result.className = 'text-xs text-green-400 min-w-0 break-words';
              result.textContent = r.message || 'OK';
            } catch (e) {
              result.className = 'text-xs text-red-300 min-w-0 break-words';
              result.textContent = e.message;
            }
          },
        }),
        result));
  }

  function buttonForm(g, b) {
    // Function
    const fnHint = h('span', { class: 'block mt-1 text-xs' });
    const updateFnHint = () => {
      const f = findFunction(b.function);
      if (!b.function) { fnHint.className = 'block mt-1 text-xs text-red-300'; fnHint.textContent = 'Required. Start typing to search.'; }
      else if (!FN_RE.test(b.function)) { fnHint.className = 'block mt-1 text-xs text-red-300'; fnHint.textContent = 'Function names are letters and numbers only.'; }
      else if (f) { fnHint.className = 'block mt-1 text-xs text-zinc-500'; fnHint.textContent = f.hint; }
      else { fnHint.className = 'block mt-1 text-xs text-amber-300'; fnHint.textContent = 'Not in the common list — make sure the name matches vMix exactly.'; }
    };
    updateFnHint();
    const fnInput = h('input', {
      class: `${cls.input} font-mono`, list: 'vmix-fn-list', value: b.function, spellcheck: 'false', autocomplete: 'off', placeholder: 'e.g. CutDirect',
      oninput: (e) => {
        const before = suggestTally(b.function, b.value);
        b.function = e.target.value.trim();
        if (b.tally.type === 'none' || (b.tally.type === before.type && b.tally.arg === before.arg)) {
          b.tally = suggestTally(b.function, b.value);
          tallySel.value = b.tally.type;
          renderTallyArg();
        }
        updateFnHint();
        changed();
      },
      onchange: (e) => {
        const f = findFunction(e.target.value);
        if (f && f.name !== b.function) { b.function = f.name; e.target.value = f.name; changed(); }
      },
    });

    // Input
    const inputHint = h('span', { class: 'block mt-1 text-xs' });
    const updateInputHint = () => {
      if (!b.input) { inputHint.className = 'block mt-1 text-xs text-zinc-500'; inputHint.textContent = inputs.length ? 'Pick from the list or type a title or number.' : `Inputs: ${inputsStatus}`; return; }
      if (!inputs.length) { inputHint.className = 'block mt-1 text-xs text-zinc-500'; inputHint.textContent = `Can't check — ${inputsStatus}`; return; }
      const s = b.input.trim().toLowerCase();
      const m = inputs.find((i) => String(i.number) === s || i.title.toLowerCase() === s || (i.shortTitle || '').toLowerCase() === s || i.key.toLowerCase() === s);
      inputHint.className = `block mt-1 text-xs ${m ? 'text-green-400' : 'text-amber-300'}`;
      inputHint.textContent = m ? `✓ Input ${m.number} · ${m.type}` : 'Not found in vMix right now.';
    };
    updateInputHint();
    onInputsChanged = updateInputHint;
    const inputField = textInput(b, 'input', { list: 'vmix-input-list', placeholder: 'Title or number' }, updateInputHint);

    // Colors
    const swatches = h('div', { class: 'flex flex-wrap gap-1.5' }, COLORS.map((c) => h('button', {
      type: 'button', title: c,
      class: `size-6 rounded-full cursor-pointer ${swatchClass(c)} ${b.color === c ? 'ring-2 ring-white ring-offset-2 ring-offset-zinc-900' : 'opacity-70 hover:opacity-100'}`,
      onclick: () => { b.color = c; changed(); renderDrawer(); },
    })));

    // Shortcut
    const keyMsg = h('span', { class: 'block mt-1 text-xs text-zinc-500' }, 'Click the box, then press a key.');
    const keyText = () => (b.key ? `${keyLabel(b.key)}${keyLabel(b.key) !== b.key ? `  (${b.key})` : ''}` : '');
    const keyInput = h('input', {
      class: `${cls.input} font-mono cursor-pointer`, readOnly: true, value: keyText(), placeholder: 'None',
      onkeydown: (e) => {
        if (e.key === 'Tab') return;
        e.preventDefault();
        e.stopPropagation();
        if (e.key === 'Escape') { e.target.blur(); return; }
        if (e.ctrlKey || e.metaKey || e.altKey) { keyMsg.textContent = 'Shortcuts can’t use Ctrl, Alt or Cmd.'; return; }
        if (['Shift', 'Control', 'Alt', 'Meta', 'CapsLock'].includes(e.key)) return;
        const k = normalizeKey(e);
        if (!KEY_RE.test(k)) { keyMsg.className = 'block mt-1 text-xs text-red-300'; keyMsg.textContent = `“${e.key}” can’t be used as a shortcut.`; return; }
        for (const gg of groups()) {
          const other = gg.buttons.find((x) => x !== b && x.key && x.key.toLowerCase() === k.toLowerCase());
          if (other) { keyMsg.className = 'block mt-1 text-xs text-red-300'; keyMsg.textContent = `Already used by “${other.label}”.`; return; }
        }
        b.key = k;
        keyInput.value = keyText();
        keyMsg.className = 'block mt-1 text-xs text-green-400';
        keyMsg.textContent = 'Shortcut set.';
        changed();
      },
    });

    // Tally
    const tallyArgWrap = h('div');
    const tallyHint = h('span', { class: 'block mt-1 text-xs text-zinc-500' });
    const tallySel = h('select', {
      class: cls.input,
      onchange: (e) => {
        b.tally = { type: e.target.value, arg: e.target.value === 'audiobus' ? (AUDIO_BUSES.includes(b.value.toUpperCase()) ? b.value.toUpperCase() : 'M') : '' };
        renderTallyArg();
        changed();
      },
    }, TALLY_TYPES.map((t) => h('option', { value: t.id, selected: t.id === b.tally.type }, t.label)));
    function renderTallyArg() {
      const t = TALLY_TYPES.find((x) => x.id === b.tally.type) || TALLY_TYPES[0];
      tallyHint.textContent = t.input && !b.input ? 'This tally needs an Input to watch.' : 'Lights the button when this is true in vMix.';
      if (t.arg === 'overlay') {
        tallyArgWrap.replaceChildren(field('Overlay channel', h('select', {
          class: cls.input, onchange: (e) => { b.tally.arg = e.target.value; changed(); },
        }, h('option', { value: '', selected: !b.tally.arg }, 'Any overlay'),
        [1, 2, 3, 4, 5, 6, 7, 8].map((n) => h('option', { value: n, selected: b.tally.arg === String(n) }, `Overlay ${n}`)))));
      } else if (t.arg === 'bus') {
        tallyArgWrap.replaceChildren(field('Audio bus', h('select', {
          class: cls.input, onchange: (e) => { b.tally.arg = e.target.value; changed(); },
        }, AUDIO_BUSES.map((x) => h('option', { value: x, selected: (b.tally.arg || 'M') === x }, x === 'M' ? 'Master' : `Bus ${x}`)))));
      } else {
        tallyArgWrap.replaceChildren();
      }
    }
    renderTallyArg();

    const mixSel = h('select', { class: cls.input, onchange: (e) => { b.mix = e.target.value; changed(); } },
      h('option', { value: '', selected: !b.mix }, '—'),
      Array.from({ length: 16 }, (_, i) => h('option', { value: i + 1, selected: b.mix === String(i + 1) }, i + 1)));

    const hostChanged = draft.vmix_host !== saved.vmix_host || String(draft.vmix_port) !== String(saved.vmix_port);

    return panel(`Button · ${g.title || 'Untitled group'}`,
      field('Label', textInput(b, 'label', { maxlength: 40 }), 'Keep it short — long labels wrap.'),
      h('div', null, h('span', { class: cls.label }, 'When pressed'),
        segmented([{ id: 'vmix', label: 'vMix function' }, { id: 'http', label: 'Web request (GET)' }], b.action || 'vmix',
          (a) => { b.action = a; changed(); renderDrawer(); })),
      isHttp(b) ? httpSection(b) : section('vMix action',
        field('Function', fnInput, fnHint),
        field('Input', inputField, inputHint),
        h('div', { class: 'grid grid-cols-3 gap-2' },
          field('Value', textInput(b, 'value')),
          field('Duration ms', textInput(b, 'duration', { inputmode: 'numeric', placeholder: '—' })),
          field('Mix', mixSel)),
        field('Selected name', textInput(b, 'selected_name', { placeholder: 'e.g. Headline.Text' }), 'Only for title functions like SetText.'),
        h('div', { class: 'flex items-center gap-2' },
          button('Test in vMix', 'secondary', {
            onclick: async () => {
              try {
                await api.post('api/vmix.php', { sport: Number(id), function: b.function, input: b.input, selected_name: b.selected_name, value: b.value, duration: b.duration, mix: b.mix });
                toast(`${b.function}: OK`, 'success');
              } catch (e) { toast(e.message, 'error'); }
            },
          }),
          hostChanged ? h('span', { class: 'text-xs text-amber-300' }, 'Uses the saved vMix address') : null)),
      section('Look & feel',
        h('div', null, h('span', { class: cls.label }, 'Color'), swatches),
        h('div', null, h('span', { class: cls.label }, 'Keyboard shortcut'),
          h('div', { class: 'flex gap-2' }, keyInput,
            button('Clear', 'ghost', { onclick: () => { b.key = ''; keyInput.value = ''; keyMsg.textContent = 'Shortcut cleared.'; changed(); } })),
          keyMsg),
        deckLine(b)),
      section('Tally',
        field('Light up when', tallySel, tallyHint), tallyArgWrap),
      section('',
        h('div', { class: 'flex gap-2' },
          button('Duplicate', 'secondary', {
            onclick: () => {
              const copy = { ...clone(b), id: newId(), key: '' };
              const { g: gg, i } = locateButton(b.id);
              gg.buttons.splice(i + 1, 0, copy);
              changed();
              select({ kind: 'button', bid: copy.id });
            },
          }),
          button('Delete', 'danger', {
            onclick: () => {
              const { g: gg, i } = locateButton(b.id);
              gg.buttons.splice(i, 1);
              changed();
              select(null);
            },
          }))));
  }

  // ---- vMix inputs (for dropdowns) ------------------------------------------------------
  async function loadInputs() {
    if (!draft.vmix_host) {
      inputs = [];
      inputsStatus = 'Set the vMix address in Sport settings first';
    } else {
      inputsStatus = 'Loading…';
      try {
        const s = await api.get(`api/state.php?host=${encodeURIComponent(draft.vmix_host)}&port=${encodeURIComponent(draft.vmix_port || 8088)}`);
        if (s.online) {
          inputs = s.inputs;
          inputsStatus = `Connected to vMix ${s.version} — ${inputs.length} inputs`;
        } else {
          inputs = [];
          inputsStatus = s.error || 'vMix offline';
        }
      } catch (e) {
        inputs = [];
        inputsStatus = e.message;
      }
    }
    if (!ctx.alive()) return;
    inputList.replaceChildren(...inputs.map((i) => h('option', { value: i.title, label: `#${i.number} · ${i.type}` })));
    if (onInputsChanged) onInputsChanged();
  }

  // ---- Drag and drop --------------------------------------------------------------------
  let drag = null;
  const clearDrop = () => canvas.querySelectorAll('[data-drop]').forEach((el) => delete el.dataset.drop);

  function dropTarget(e) {
    const t = e.target instanceof Element ? e.target : e.target.parentElement;
    if (!t) return null;
    if (drag.kind === 'button') {
      const be = t.closest('[data-bid]');
      if (be && be.dataset.bid !== drag.bid) {
        const r = be.getBoundingClientRect();
        return { el: be, pos: e.clientX < r.left + r.width / 2 ? 'before' : 'after', bid: be.dataset.bid };
      }
      if (be) return null;
      const addRow = t.closest('.add-row');
      if (addRow) return { el: addRow, pos: 'into', gid: addRow.closest('[data-gid]').dataset.gid, row: 'new' };
      const rowEl = t.closest('[data-row]');
      if (rowEl) return { el: rowEl, pos: 'into', gid: rowEl.closest('[data-gid]').dataset.gid, row: Number(rowEl.dataset.row) };
      const card = t.closest('[data-gid]');
      if (card && (card.dataset.embed || card.dataset.faders)) return null; // web pages and fader groups hold no buttons
      return card ? { el: card, pos: 'into', gid: card.dataset.gid } : null;
    }
    const card = t.closest('[data-gid]');
    if (card && card.dataset.gid !== drag.gid) {
      const zone = card.closest('[data-zone]');
      const vertical = zone && zone.dataset.zone === 'side';
      const r = card.getBoundingClientRect();
      const first = vertical ? e.clientY < r.top + r.height / 2 : e.clientX < r.left + r.width / 2;
      return { el: card, pos: vertical ? (first ? 'above' : 'below') : (first ? 'before' : 'after'), gid: card.dataset.gid };
    }
    if (card) return null;
    const zone = t.closest('[data-zone]');
    return zone ? { el: zone, pos: 'into', zone: zone.dataset.zone } : null;
  }

  canvas.addEventListener('dragstart', (e) => {
    const t = e.target;
    if (t.dataset && t.dataset.bid) drag = { kind: 'button', bid: t.dataset.bid };
    else if (t.dataset && t.dataset.dragGroup) drag = { kind: 'group', gid: t.dataset.dragGroup };
    else return;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', drag.bid || drag.gid);
    const ghost = drag.kind === 'button' ? t : t.closest('[data-gid]');
    requestAnimationFrame(() => ghost.classList.add('opacity-40'));
  });
  canvas.addEventListener('dragover', (e) => {
    if (!drag) return;
    const target = dropTarget(e);
    clearDrop();
    if (!target) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    target.el.dataset.drop = target.pos;
  });
  canvas.addEventListener('drop', (e) => {
    if (!drag) return;
    const target = dropTarget(e);
    clearDrop();
    if (!target) return;
    e.preventDefault();
    if (drag.kind === 'button') {
      const src = locateButton(drag.bid);
      const [moved] = src.g.buttons.splice(src.i, 1);
      if (target.bid) {
        const dst = locateButton(target.bid);
        moved.row = dst.b.row || 0;
        dst.g.buttons.splice(target.pos === 'before' ? dst.i : dst.i + 1, 0, moved);
      } else {
        const g = findGroup(target.gid);
        moved.row = target.row === 'new' ? lastRow(g) + 1 : (target.row ?? lastRow(g));
        g.buttons.push(moved); // normalizeRows() places it at the end of that row
      }
    } else {
      const list = groups();
      const [moved] = list.splice(list.findIndex((g) => g.id === drag.gid), 1);
      if (target.gid) {
        const j = list.findIndex((g) => g.id === target.gid);
        moved.zone = list[j].zone;
        list.splice(target.pos === 'before' || target.pos === 'above' ? j : j + 1, 0, moved);
      } else {
        moved.zone = target.zone;
        list.push(moved);
      }
    }
    drag = null;
    changed();
  });
  canvas.addEventListener('dragend', () => {
    drag = null;
    clearDrop();
    renderCanvas();
  });

  // ---- Save / discard / import / export ------------------------------------------------------
  function findProblem() {
    if (!draft.name.trim()) return { sel: { kind: 'sport' }, msg: 'The sport config needs a name' };
    for (const g of groups()) {
      if (isFaders(g)) {
        const bad = g.faders.find((f) => (f.target === 'input' || f.target === 'busmix') && !(f.input || '').trim());
        if (bad) return { sel: { kind: 'fader', fid: bad.id }, msg: `${bad.label ? `Fader “${bad.label}”` : 'A fader'} needs an input` };
        continue;
      }
      if (isEmbed(g)) {
        const name = g.title ? `“${g.title}”` : 'An embedded web page';
        if (!g.url || !g.url.trim()) return { sel: { kind: 'group', gid: g.id }, msg: `${name} needs a URL` };
        if (!/^https?:\/\/[^/\s]+/i.test(g.url.trim())) return { sel: { kind: 'group', gid: g.id }, msg: `${name}: URL must start with https:// or http://` };
        continue;
      }
      for (const b of g.buttons) {
        if (!b.label.trim()) return { sel: { kind: 'button', bid: b.id }, msg: 'A button needs a label' };
        const problem = buttonProblem(b);
        if (problem) return { sel: { kind: 'button', bid: b.id }, msg: `“${b.label}” ${problem}` };
        if (isHttp(b)) continue;
        if (b.duration && !/^\d{1,6}$/.test(b.duration)) return { sel: { kind: 'button', bid: b.id }, msg: `“${b.label}”: duration must be a whole number of ms` };
      }
    }
    return null;
  }

  async function save(force = false) {
    if (saving || (!isDirty() && !force)) return;
    const problem = findProblem();
    if (problem) { select(problem.sel); toast(problem.msg, 'error'); return; }
    saving = true;
    updateChrome();
    let conflict = null;
    try {
      const res = await api.post('api/sports.php', {
        action: 'update', id: draft.id, version: draft.version, force,
        name: draft.name, vmix_host: draft.vmix_host, vmix_port: draft.vmix_port,
        call_key: draft.call_key, call_name: draft.call_name, config: draft.config,
      });
      saved = res.sport;
      draft = clone(saved);
      savedSnap = snap(draft);
      toast('Saved — operators get the new layout when they reload or reopen it', 'success', 3500);
    } catch (e) {
      if (e.status === 409 && !force) conflict = e.message;
      else toast(e.message, 'error', 7000);
    } finally {
      saving = false;
      updateChrome();
    }
    if (!ctx.alive()) return;
    renderCanvas();
    renderDrawer();
    if (conflict && await confirmDialog(`${conflict}\n\nOverwrite their changes with yours?`, { title: 'Someone else saved first', okLabel: 'Overwrite', danger: true })) {
      save(true);
    }
  }

  async function discard() {
    if (!await confirmDialog('Throw away all unsaved changes?', { okLabel: 'Discard', danger: true })) return;
    draft = clone(saved);
    changed();
    renderDrawer();
  }

  async function importFile() {
    let data;
    try { data = await pickJsonFile(); } catch (e) { toast(e.message, 'error'); return; }
    if (!data) return;
    let groupsIn;
    let extra = {};
    if (isExport(data)) {
      groupsIn = data.sport.config.groups || [];
      extra = { video: data.sport.config.video, status: data.sport.config.status, streamdeck: data.sport.config.streamdeck };
    } else if (isLegacy(data)) {
      groupsIn = convertLegacy(data);
    } else {
      toast('That file isn’t a vMix Remote export or an old buttons.json', 'error');
      return;
    }
    const count = groupsIn.reduce((n, g) => n + (g.buttons || []).length, 0);
    if (!await confirmDialog(`Replace the current layout with ${groupsIn.length} groups and ${count} buttons from the file?\n\nThe vMix address and video settings stay as they are. Nothing is saved until you click Save.`, { okLabel: 'Replace layout' })) return;
    draft.config.groups = clone(groupsIn);
    if (extra.video) draft.config.video = videoPct(extra.video);
    if (Array.isArray(extra.status)) draft.config.status = extra.status;
    draft.config.streamdeck = extra.streamdeck ? clone(extra.streamdeck) : { keys: [] }; // old keys point at replaced buttons
    changed();
    select(null);
  }

  function exportFile() {
    const slug = draft.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'sport';
    downloadJson(`${slug}.vmix-remote.json`, exportSport(draft));
  }

  // ---- Go -----------------------------------------------------------------------------------
  // Stream Deck preview: draft layout (no tally); pressing a key selects it in the panel.
  ctx.onCleanup(deck.use({
    keySpec: (slot) => {
      const loc = locateButton(deck.deckKeys(draft.config)[slot]);
      if (!loc) return null;
      const editing = selection && selection.kind === 'deck' && selection.slot === slot;
      return { btn: loc.b, live: false, press: editing ? 'pending' : null };
    },
    onPress: (slot) => select({ kind: 'deck', slot }),
  }));
  ctx.onCleanup(() => { if (drawerCleanup) drawerCleanup(); clearTimeout(drawerTimer); });
  changed();
  renderDrawer();
  loadInputs();
}
