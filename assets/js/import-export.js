// Export/import of sport configs, including the old baseball/buttons.json format.

import { COLORS } from './theme.js';

export const EXPORT_FORMAT = 'vmix-remote-sport';

export const newId = () => Math.random().toString(36).slice(2, 12);

export function exportSport(sport) {
  return {
    format: EXPORT_FORMAT,
    formatVersion: 1,
    exportedAt: new Date().toISOString(),
    sport: {
      name: sport.name,
      vmix_host: sport.vmix_host,
      vmix_port: sport.vmix_port,
      call_key: sport.call_key,
      call_name: sport.call_name,
      config: sport.config,
    },
  };
}

export function isExport(data) {
  return !!(data && data.format === EXPORT_FORMAT && data.sport && data.sport.config);
}

/** Old format: { sectionName: [ {name, input, function, value, duration, color, feedback, keyboard} ] } */
export function isLegacy(data) {
  return !!data && typeof data === 'object' && !Array.isArray(data) && !data.format &&
    Object.values(data).some((v) => Array.isArray(v) && v.some((b) => b && typeof b === 'object' && 'function' in b));
}

const LEGACY_LAYOUT = {
  overlays: { zone: 'side', size: 'md' },
  transition: { zone: 'bottom', size: 'lg', title: 'Transitions' },
  comms: { zone: 'bottom', size: 'sm' },
};

function legacyTally(feedback, value) {
  const f = String(feedback || '');
  let m;
  if (f === 'preview') return { type: 'preview', arg: '' };
  if (f === 'program') return { type: 'program', arg: '' };
  if ((m = f.match(/^overlay([1-8])$/))) return { type: 'overlay', arg: m[1] };
  if (f === 'fadeToBlack') return { type: 'ftb', arg: '' };
  if (f === 'audiobusses') return { type: 'audiobus', arg: String(value || 'M').trim().toUpperCase() };
  return { type: 'none', arg: '' };
}

function legacyColor(c) {
  c = String(c || '').toLowerCase();
  if (COLORS.includes(c)) return c;
  return 'zinc';
}

export function convertLegacy(data) {
  const groups = [];
  for (const [section, items] of Object.entries(data)) {
    if (!Array.isArray(items)) continue;
    const layout = LEGACY_LAYOUT[section] || { zone: 'bottom', size: 'md' };
    groups.push({
      id: newId(),
      title: layout.title || section.charAt(0).toUpperCase() + section.slice(1),
      zone: layout.zone,
      size: layout.size,
      buttons: items.filter((b) => b && b.function).map((b) => ({
        id: newId(),
        label: String(b.name ?? '').trim().slice(0, 40) || String(b.function),
        function: String(b.function).trim(),
        input: String(b.input ?? '').trim(),
        selected_name: '',
        value: String(b.value ?? '').trim(),
        duration: String(b.duration ?? '').trim(),
        mix: '',
        color: legacyColor(b.color),
        key: String(b.keyboard ?? '').trim(),
        tally: legacyTally(b.feedback, b.value),
      })),
    });
  }
  return groups;
}

export function downloadJson(filename, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function pickJsonFile() {
  return new Promise((resolve, reject) => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.json,application/json' });
    input.addEventListener('change', async () => {
      const file = input.files && input.files[0];
      if (!file) return resolve(null);
      try {
        resolve(JSON.parse(await file.text()));
      } catch {
        reject(new Error('That file is not valid JSON'));
      }
    });
    input.click();
  });
}
