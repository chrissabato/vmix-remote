// Entry point: auth, header, hash router.

import { api, setCsrf } from './api.js';
import { h, cls, clear, toast } from './ui.js';
import picker from './views/picker.js';
import control from './views/control.js';
import editor from './views/editor.js';
import users from './views/users.js';
import account from './views/account.js';

const ROUTES = [
  { re: /^#?\/?$/, view: picker },
  { re: /^#\/sport\/(\d+)$/, view: control, keys: ['id'] },
  { re: /^#\/sport\/(\d+)\/edit$/, view: editor, keys: ['id'], admin: true },
  { re: /^#\/users$/, view: users, admin: true },
  { re: /^#\/account$/, view: account },
];

const appEl = document.getElementById('app');
let user = null;
let navToken = 0;
let current = null; // { cleanups, canLeave }
let currentHash = location.hash;
let ignoreNextHash = false;

// ---- Login -----------------------------------------------------------------

function showLogin(message) {
  teardown();
  const username = h('input', { class: cls.input, autocomplete: 'username', required: true, autofocus: true });
  const password = h('input', { class: cls.input, type: 'password', autocomplete: 'current-password', required: true });
  const err = h('p', { class: 'text-sm text-red-300 min-h-5' }, message || '');
  const submit = h('button', { type: 'submit', class: `${cls.btn} ${cls.primary} w-full h-10` }, 'Log in');
  clear(appEl).append(h('div', { class: 'flex-1 flex items-center justify-center p-4' },
    h('form', {
      class: `${cls.card} w-full max-w-sm p-6 space-y-4`,
      onsubmit: async (e) => {
        e.preventDefault();
        submit.disabled = true;
        err.textContent = '';
        try {
          const res = await api.post('api/auth.php', { action: 'login', username: username.value.trim(), password: password.value });
          user = res.user;
          setCsrf(res.csrf);
          renderShell();
        } catch (ex) {
          err.textContent = ex.message;
          submit.disabled = false;
          password.select();
        }
      },
    },
    h('div', { class: 'flex items-center gap-2' },
      h('span', { class: 'size-3 rounded-full bg-red-500 shadow-[0_0_10px] shadow-red-500' }),
      h('h1', { class: 'text-lg font-semibold' }, 'vMix Remote')),
    h('label', { class: 'block' }, h('span', { class: cls.label }, 'Username'), username),
    h('label', { class: 'block' }, h('span', { class: cls.label }, 'Password'), password),
    err, submit)));
  username.focus();
}

async function logout() {
  if (current && current.canLeave && !current.canLeave() && !confirm('You have unsaved changes. Log out anyway?')) return;
  try { await api.post('api/auth.php', { action: 'logout' }); } catch { /* ignore */ }
  user = null;
  setCsrf(null);
  showLogin();
}

window.addEventListener('auth-lost', () => {
  if (user) { user = null; showLogin('Your session ended. Please log in again.'); }
});

// ---- Shell + router ----------------------------------------------------------

let headerSlot;
let viewEl;

function renderShell() {
  const link = (href, label) => h('a', { href, class: `${cls.btn} ${cls.ghost} h-7 px-2` }, label);
  headerSlot = h('div', { class: 'flex-1 min-w-0 flex items-center gap-3' });
  viewEl = h('main', { class: 'flex-1 min-h-0 overflow-auto flex flex-col' });
  clear(appEl).append(
    h('header', { class: 'shrink-0 h-11 flex items-center gap-3 px-3 bg-zinc-900 border-b border-zinc-800' },
      h('a', { href: '#/', class: 'flex items-center gap-2 font-semibold text-sm shrink-0', title: 'All sport configs' },
        h('span', { class: 'size-2.5 rounded-full bg-red-500' }),
        h('span', { class: 'hidden sm:inline' }, 'vMix Remote')),
      h('span', { class: 'w-px h-5 bg-zinc-800' }),
      headerSlot,
      h('nav', { class: 'flex items-center gap-1 shrink-0' },
        link('#/', 'Sports'),
        user.role === 'admin' ? link('#/users', 'Users') : null,
        link('#/account', user.username),
        h('button', { type: 'button', class: `${cls.btn} ${cls.ghost} h-7 px-2`, onclick: logout }, 'Log out'))));
  appEl.append(viewEl);
  route();
}

function teardown() {
  navToken++;
  if (current) {
    for (const fn of current.cleanups.splice(0)) {
      try { fn(); } catch (e) { console.error(e); }
    }
  }
  current = null;
}

function route() {
  teardown();
  const token = navToken;
  currentHash = location.hash;
  const hash = location.hash || '#/';
  let match = null;
  let params = {};
  for (const r of ROUTES) {
    const m = hash.match(r.re);
    if (m) {
      match = r;
      (r.keys || []).forEach((k, i) => { params[k] = m[i + 1]; });
      break;
    }
  }
  clear(headerSlot);
  clear(viewEl);
  if (!match) { location.replace('#/'); return; }
  if (match.admin && user.role !== 'admin') {
    viewEl.append(h('p', { class: 'p-6 text-zinc-400' }, 'Only admins can open this page.'));
    return;
  }
  current = { cleanups: [], canLeave: null };
  const state = current;
  const ctx = {
    user,
    alive: () => token === navToken,
    onCleanup: (fn) => state.cleanups.push(fn),
    setCanLeave: (fn) => { state.canLeave = fn; },
    setHeader: (...nodes) => { if (token === navToken) headerSlot.replaceChildren(...nodes.filter(Boolean)); },
    reload: () => { if (token === navToken) route(); },
  };
  Promise.resolve(match.view(viewEl, params, ctx)).catch((e) => {
    console.error(e);
    if (ctx.alive()) toast(e.message || 'Something went wrong', 'error');
  });
}

window.addEventListener('hashchange', () => {
  if (ignoreNextHash) { ignoreNextHash = false; return; }
  if (!user) return;
  if (current && current.canLeave && !current.canLeave()) {
    if (!confirm('You have unsaved changes. Leave and discard them?')) {
      ignoreNextHash = true;
      location.hash = currentHash;
      return;
    }
  }
  route();
});

// ---- Boot --------------------------------------------------------------------

(async function boot() {
  try {
    const res = await api.get('api/auth.php');
    if (res.needsSetup) { location.href = 'setup.php'; return; }
    if (res.user) {
      user = res.user;
      setCsrf(res.csrf);
      renderShell();
    } else {
      showLogin();
    }
  } catch (e) {
    clear(appEl).append(h('p', { class: 'p-6 text-red-300' }, `Can't reach the server: ${e.message}`));
  }
})();
