// Turns normalized vMix state (from api/state.php) into per-button tally.

/** Builds lookups so buttons can reference inputs by number, key, title or short title. */
export function indexState(state) {
  const byNumber = new Map();
  const byName = new Map();
  for (const inp of state?.inputs || []) {
    byNumber.set(String(inp.number), inp);
    if (inp.key) byName.set(inp.key.toLowerCase(), inp);
    if (inp.shortTitle) byName.set(inp.shortTitle.toLowerCase(), inp);
    if (inp.title) byName.set(inp.title.toLowerCase(), inp);
  }
  return {
    state: state || { online: false },
    find(ident) {
      if (ident === undefined || ident === null) return null;
      const s = String(ident).trim();
      if (s === '') return null;
      return byNumber.get(s) || byName.get(s.toLowerCase()) || null;
    },
  };
}

export function statusValue(id, s) {
  switch (id) {
    case 'api': return !!s.online;
    case 'replay_recording': return !!(s.replay && s.replay.recording);
    default: return !!s[id];
  }
}

export function isLive(btn, idx) {
  const s = idx.state;
  if (!s.online) return false;
  const type = btn.tally?.type || 'none';
  const arg = btn.tally?.arg || '';
  const inp = () => idx.find(btn.input);

  switch (type) {
    case 'none': return false;
    case 'program': { const i = inp(); return !!i && i.number === s.active; }
    case 'preview': { const i = inp(); return !!i && i.number === s.preview; }
    case 'overlay': {
      const i = inp();
      if (!i) return false;
      const ov = s.overlays || {};
      return arg ? ov[arg] === i.number : Object.values(ov).includes(i.number);
    }
    case 'audiobus': { const i = inp(); return !!i && i.audiobusses.includes(arg || 'M'); }
    case 'audio': { const i = inp(); return !!i && i.muted === false; }
    case 'running': { const i = inp(); return !!i && i.state === 'Running'; }
    default: return statusValue(type, s);
  }
}

/** Overlay channel numbers currently showing this button's input (for the corner badge). */
export function overlayChannels(btn, idx) {
  if (!idx.state.online || !btn.input) return [];
  const i = idx.find(btn.input);
  if (!i) return [];
  return Object.entries(idx.state.overlays || {})
    .filter(([, n]) => n === i.number)
    .map(([ch]) => ch);
}
