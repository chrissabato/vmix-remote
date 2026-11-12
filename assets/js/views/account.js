// Change own password.

import { api } from '../api.js';
import { h, cls, field, toast } from '../ui.js';

export default function account(root, _params, ctx) {
  ctx.setHeader(h('span', { class: 'font-semibold' }, 'Account'));
  const current = h('input', { class: cls.input, type: 'password', autocomplete: 'current-password', required: true });
  const next = h('input', { class: cls.input, type: 'password', autocomplete: 'new-password', required: true, minlength: 8 });
  const again = h('input', { class: cls.input, type: 'password', autocomplete: 'new-password', required: true, minlength: 8 });

  root.append(h('div', { class: 'max-w-sm w-full mx-auto p-4 sm:p-6' },
    h('h1', { class: 'text-xl font-semibold mb-1' }, ctx.user.username),
    h('p', { class: 'text-sm text-zinc-500 mb-4' }, ctx.user.role === 'admin' ? 'Admin' : 'Operator'),
    h('form', {
      class: `${cls.card} p-4 space-y-3`,
      onsubmit: async (e) => {
        e.preventDefault();
        if (next.value !== again.value) { toast('New passwords don’t match', 'error'); return; }
        try {
          await api.post('api/auth.php', { action: 'password', current: current.value, new: next.value });
          toast('Password changed', 'success');
          e.target.reset();
        } catch (err) { toast(err.message, 'error'); }
      },
    },
    h('h2', { class: 'font-medium' }, 'Change password'),
    field('Current password', current), field('New password', next), field('Confirm new password', again),
    h('button', { type: 'submit', class: `${cls.btn} ${cls.primary} w-full h-9` }, 'Change password'))));
}
