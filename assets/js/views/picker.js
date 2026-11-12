// Sport config picker (home screen).

import { api } from '../api.js';
import { h, cls, button, toast, confirmDialog, promptDialog } from '../ui.js';

export default async function picker(root, _params, ctx) {
  ctx.setHeader(h('span', { class: 'font-semibold' }, 'Sport configs'));
  const isAdmin = ctx.user.role === 'admin';
  const wrap = h('div', { class: 'max-w-5xl w-full mx-auto p-4 sm:p-6' }, h('p', { class: 'text-zinc-500' }, 'Loading…'));
  root.append(wrap);

  let sports;
  try {
    ({ sports } = await api.get('api/sports.php'));
  } catch (e) {
    if (ctx.alive()) wrap.replaceChildren(h('p', { class: 'text-red-300' }, e.message));
    return;
  }
  if (!ctx.alive()) return;

  let last = null;
  try { last = localStorage.getItem('vmixremote.lastSport'); } catch { /* storage unavailable */ }

  async function create() {
    const name = await promptDialog('New sport config', { label: 'Sport', placeholder: 'e.g. Softball', okLabel: 'Create' });
    if (!name || !name.trim()) return;
    try {
      const { sport } = await api.post('api/sports.php', { action: 'create', name: name.trim(), vmix_host: '', vmix_port: 8088, call_key: '', call_name: '' });
      location.hash = `#/sport/${sport.id}/edit`;
    } catch (e) { toast(e.message, 'error'); }
  }

  async function duplicate(s) {
    const name = await promptDialog(`Duplicate ${s.name}`, { label: 'Name for the copy', value: `${s.name} copy`, okLabel: 'Duplicate' });
    if (!name || !name.trim()) return;
    try {
      const { sport } = await api.post('api/sports.php', { action: 'duplicate', id: s.id, name: name.trim() });
      location.hash = `#/sport/${sport.id}/edit`;
    } catch (e) { toast(e.message, 'error'); }
  }

  async function remove(s) {
    if (!await confirmDialog(`Delete the “${s.name}” sport config and all its buttons? This can’t be undone.\n\nTip: Export it from the editor first if you might want it back.`, { okLabel: 'Delete', danger: true })) return;
    try {
      await api.post('api/sports.php', { action: 'delete', id: s.id });
      toast(`Deleted ${s.name}`, 'success');
      ctx.reload();
    } catch (e) { toast(e.message, 'error'); }
  }

  const cards = sports.map((s) => h('div', {
    class: `${cls.card} group relative flex flex-col hover:ring-zinc-600 transition ${String(s.id) === last ? 'ring-blue-700' : ''}`,
  },
  h('a', { href: `#/sport/${s.id}`, class: 'flex-1 block p-4 rounded-t-xl focus-visible:outline-2 focus-visible:outline-blue-400' },
    h('div', { class: 'text-lg font-semibold' }, s.name),
    h('div', { class: 'text-xs text-zinc-500 mt-1 font-mono' }, s.vmix_host ? `${s.vmix_host}:${s.vmix_port}` : 'No vMix address yet'),
    String(s.id) === last ? h('div', { class: 'text-[11px] text-blue-400 mt-2' }, 'Last opened') : null),
  isAdmin ? h('div', { class: 'flex gap-1 border-t border-zinc-800 px-2 py-1.5' },
    h('a', { href: `#/sport/${s.id}/edit`, class: `${cls.btn} ${cls.ghost} h-7 px-2 text-xs` }, 'Edit'),
    button('Duplicate', 'ghost', { class: 'h-7 px-2 text-xs', onclick: () => duplicate(s) }),
    button('Delete', 'ghost', { class: 'h-7 px-2 text-xs ml-auto hover:text-red-300', onclick: () => remove(s) })) : null));

  if (isAdmin) {
    cards.push(h('button', {
      type: 'button', onclick: create,
      class: 'min-h-28 rounded-xl border border-dashed border-zinc-700 text-zinc-400 hover:text-white hover:border-zinc-400 cursor-pointer',
    }, '+ New sport config'));
  }

  wrap.replaceChildren(
    h('h1', { class: 'text-xl font-semibold mb-4' }, 'Choose a sport'),
    sports.length || isAdmin
      ? h('div', { class: 'grid gap-3 grid-cols-[repeat(auto-fill,minmax(14rem,1fr))]' }, cards)
      : h('p', { class: 'text-zinc-400' }, 'No sport configs yet. Ask an admin to create one.'));
}
