// User management (admin).

import { api } from '../api.js';
import { h, cls, button, field, toast, confirmDialog, promptDialog, formatDate } from '../ui.js';

export default async function users(root, _params, ctx) {
  ctx.setHeader(h('span', { class: 'font-semibold' }, 'Users'));
  const wrap = h('div', { class: 'max-w-3xl w-full mx-auto p-4 sm:p-6 space-y-6' });
  root.append(wrap);

  async function load() {
    let data;
    try { data = await api.get('api/users.php'); } catch (e) { wrap.replaceChildren(h('p', { class: 'text-red-300' }, e.message)); return; }
    if (!ctx.alive()) return;
    render(data.users, data.me);
  }

  async function act(body, okMsg) {
    try {
      await api.post('api/users.php', body);
      if (okMsg) toast(okMsg, 'success');
      return true;
    } catch (e) {
      toast(e.message, 'error');
      return false;
    } finally {
      load();
    }
  }

  function render(list, me) {
    const username = h('input', { class: cls.input, autocomplete: 'off', placeholder: 'username' });
    const password = h('input', { class: cls.input, type: 'password', autocomplete: 'new-password', placeholder: '8+ characters' });
    const role = h('select', { class: cls.input },
      h('option', { value: 'operator' }, 'Operator — runs shows'),
      h('option', { value: 'admin' }, 'Admin — edits configs & users'));
    const form = h('form', {
      class: `${cls.card} p-4 grid gap-3 sm:grid-cols-[1fr_1fr_1fr_auto] items-end`,
      onsubmit: async (e) => {
        e.preventDefault();
        if (await act({ action: 'create', username: username.value.trim(), password: password.value, role: role.value }, `Created ${username.value.trim()}`)) {
          username.value = '';
          password.value = '';
        }
      },
    }, field('Username', username), field('Password', password), field('Role', role),
    h('button', { type: 'submit', class: `${cls.btn} ${cls.primary} h-9` }, 'Add user'));

    const rows = list.map((u) => h('tr', { class: 'border-t border-zinc-800' },
      h('td', { class: 'py-2 pr-3 font-medium' }, u.username, u.id === me ? h('span', { class: 'ml-2 text-xs text-zinc-500' }, '(you)') : null),
      h('td', { class: 'py-2 pr-3' }, h('select', {
        class: `${cls.input} h-8 w-32`,
        onchange: (e) => act({ action: 'update', id: u.id, role: e.target.value }, `${u.username} is now ${e.target.value}`),
      }, ['operator', 'admin'].map((r) => h('option', { value: r, selected: u.role === r }, r)))),
      h('td', { class: 'py-2 pr-3 text-xs text-zinc-500' }, formatDate(u.last_login_at)),
      h('td', { class: 'py-2 text-right whitespace-nowrap' },
        button('Reset password', 'ghost', {
          class: 'h-7 px-2 text-xs',
          onclick: async () => {
            const pw = await promptDialog(`New password for ${u.username}`, { type: 'password', label: '8+ characters', okLabel: 'Set password' });
            if (pw) act({ action: 'update', id: u.id, password: pw }, 'Password updated');
          },
        }),
        u.id !== me ? button('Delete', 'ghost', {
          class: 'h-7 px-2 text-xs hover:text-red-300',
          onclick: async () => {
            if (await confirmDialog(`Delete user ${u.username}?`, { okLabel: 'Delete', danger: true })) act({ action: 'delete', id: u.id }, `Deleted ${u.username}`);
          },
        }) : null)));

    wrap.replaceChildren(
      h('h1', { class: 'text-xl font-semibold' }, 'Users'),
      form,
      h('div', { class: `${cls.card} px-4 py-2 overflow-x-auto` },
        h('table', { class: 'w-full text-sm' },
          h('thead', null, h('tr', { class: 'text-left text-xs text-zinc-500' },
            h('th', { class: 'py-2 font-medium' }, 'User'), h('th', { class: 'py-2 font-medium' }, 'Role'),
            h('th', { class: 'py-2 font-medium' }, 'Last login'), h('th'))),
          h('tbody', null, rows))));
  }

  load();
}
