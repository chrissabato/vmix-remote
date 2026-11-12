// Small DOM + UI helpers: element builder, shared classes, toasts, dialogs.

/** h('div', {class: 'x', onclick: fn}, child, 'text', [more]) */
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  let deferredValue;
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'value') deferredValue = v;
    else if (k === 'checked' || k === 'disabled' || k === 'selected' || k === 'readOnly') el[k] = !!v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  appendChildren(el, children);
  if (deferredValue !== undefined) el.value = deferredValue;
  return el;
}

function appendChildren(el, children) {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) appendChildren(el, c);
    else el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export const cls = {
  btn: 'inline-flex items-center justify-center gap-1.5 rounded-md h-8 px-3 text-sm font-medium transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400',
  primary: 'bg-blue-600 hover:bg-blue-500 text-white',
  secondary: 'bg-zinc-800 hover:bg-zinc-700 text-zinc-100 ring-1 ring-inset ring-zinc-700',
  danger: 'bg-red-700 hover:bg-red-600 text-white',
  ghost: 'hover:bg-zinc-800 text-zinc-300 hover:text-white',
  input: 'w-full rounded-md bg-zinc-950 ring-1 ring-inset ring-zinc-700 px-2.5 h-9 text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-blue-500',
  label: 'block text-xs font-medium text-zinc-400 mb-1',
  card: 'rounded-xl bg-zinc-900 ring-1 ring-zinc-800',
};

export const button = (label, variant, props = {}) =>
  h('button', { type: 'button', ...props, class: `${cls.btn} ${cls[variant] || cls.secondary} ${props.class || ''}` }, label);

export function field(labelText, control, hint) {
  return h('label', { class: 'block' },
    h('span', { class: cls.label }, labelText),
    control,
    hint ? h('span', { class: 'block mt-1 text-xs text-zinc-500' }, hint) : null);
}

export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
  return el;
}

// ---- Toasts ---------------------------------------------------------------

export function toast(message, kind = 'info', ms) {
  const host = document.getElementById('toasts');
  const colors = {
    info: 'bg-zinc-800 ring-zinc-600 text-zinc-100',
    success: 'bg-green-900 ring-green-600 text-green-50',
    error: 'bg-red-900 ring-red-500 text-red-50',
  };
  const el = h('div', {
    class: `pointer-events-auto max-w-sm rounded-lg ring-1 px-3.5 py-2.5 text-sm shadow-xl transition-opacity duration-300 ${colors[kind] || colors.info}`,
    role: kind === 'error' ? 'alert' : 'status',
  }, message);
  host.append(el);
  setTimeout(() => {
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 300);
  }, ms ?? (kind === 'error' ? 5000 : 2500));
}

// ---- Dialogs --------------------------------------------------------------

export function openModal({ title, body, actions = [], onClose, width = 'max-w-md' }) {
  const prevFocus = document.activeElement;
  const close = () => {
    backdrop.remove();
    document.removeEventListener('keydown', onKey, true);
    if (prevFocus && prevFocus.focus) prevFocus.focus();
    if (onClose) onClose();
  };
  const onKey = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
    else e.stopPropagation(); // keep control-surface shortcuts from firing
  };
  const footer = h('div', { class: 'flex justify-end gap-2 pt-2' },
    actions.map((a) => button(a.label, a.variant || 'secondary', { onclick: () => a.onClick(close) })));
  const dialog = h('div', {
    class: `w-full ${width} ${cls.card} p-5 space-y-4 shadow-2xl`, role: 'dialog', 'aria-modal': 'true',
  }, h('h2', { class: 'text-base font-semibold' }, title), body, footer);
  const backdrop = h('div', {
    class: 'fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4',
    onmousedown: (e) => { if (e.target === backdrop) close(); },
  }, dialog);
  document.body.append(backdrop);
  document.addEventListener('keydown', onKey, true);
  const first = dialog.querySelector('input, select, textarea') || footer.lastElementChild;
  if (first) first.focus();
  return { close, dialog };
}

export function confirmDialog(message, { title = 'Are you sure?', okLabel = 'OK', danger = false } = {}) {
  return new Promise((resolve) => {
    let result = false;
    openModal({
      title,
      body: h('p', { class: 'text-sm text-zinc-300 whitespace-pre-line' }, message),
      onClose: () => resolve(result),
      actions: [
        { label: 'Cancel', onClick: (close) => close() },
        { label: okLabel, variant: danger ? 'danger' : 'primary', onClick: (close) => { result = true; close(); } },
      ],
    });
  });
}

export function promptDialog(title, { label = '', value = '', okLabel = 'OK', type = 'text', placeholder = '' } = {}) {
  return new Promise((resolve) => {
    let result = null;
    const input = h('input', { class: cls.input, type, value, placeholder });
    let modal;
    const submit = () => { result = input.value; modal.close(); };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
    modal = openModal({
      title,
      body: label ? field(label, input) : input,
      onClose: () => resolve(result),
      actions: [
        { label: 'Cancel', onClick: (close) => close() },
        { label: okLabel, variant: 'primary', onClick: submit },
      ],
    });
  });
}

export function formatDate(sqlUtc) {
  if (!sqlUtc) return '—';
  const d = new Date(sqlUtc.replace(' ', 'T') + 'Z');
  return isNaN(d) ? sqlUtc : d.toLocaleString();
}
