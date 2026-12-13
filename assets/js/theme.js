// Visual vocabulary shared by the control surface and the editor.
// Tailwind's browser build generates classes for whatever lands in the DOM,
// so building class names from color names here is fine.

export const COLORS = ['zinc', 'stone', 'red', 'rose', 'orange', 'amber', 'yellow', 'lime', 'green', 'teal', 'sky', 'blue', 'indigo', 'purple', 'pink'];

const NEUTRAL = new Set(['zinc', 'stone']);
const LIGHT = new Set(['amber', 'yellow', 'lime']);

// Broadcast convention: program = red, preview = green, overlays = amber.
// Every other tally lights up in the button's own color.
export const TALLY_LIVE_COLOR = { program: 'red', preview: 'green', overlay: 'amber' };

export const SIZES = {
  sm: 'min-h-9 min-w-14 px-3 text-sm',
  md: 'min-h-12 min-w-20 px-4 text-[15px]',
  lg: 'min-h-20 min-w-28 px-6 text-lg',
};

const BASE = 'vbtn relative select-none rounded-lg font-semibold leading-tight cursor-pointer transition-[background-color,box-shadow,transform] duration-100 active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';

function idleClasses(c) {
  if (NEUTRAL.has(c)) return `bg-${c}-800 text-${c}-100 ring-1 ring-inset ring-${c}-700 hover:bg-${c}-700`;
  return `bg-${c}-950 text-${c}-100 ring-1 ring-inset ring-${c}-800 hover:bg-${c}-900`;
}

function liveClasses(c) {
  if (NEUTRAL.has(c)) return `bg-${c}-200 text-${c}-950 ring-2 ring-inset ring-white shadow-lg shadow-white/20`;
  if (LIGHT.has(c)) return `bg-${c}-400 text-zinc-950 ring-2 ring-inset ring-${c}-100 shadow-lg shadow-${c}-400/40`;
  return `bg-${c}-600 text-white ring-2 ring-inset ring-${c}-300 shadow-lg shadow-${c}-500/50`;
}

export function buttonClass(btn, size, live) {
  const color = live ? (TALLY_LIVE_COLOR[btn.tally?.type] || btn.color) : btn.color;
  return `${BASE} ${SIZES[size] || SIZES.md} ${live ? liveClasses(color) : idleClasses(color)}`;
}

export const swatchClass = (c) => `bg-${c}-500`;

export const TALLY_TYPES = [
  { id: 'none', label: 'None (momentary button)' },
  { id: 'program', label: 'Input is on Program (red)', input: true },
  { id: 'preview', label: 'Input is on Preview (green)', input: true },
  { id: 'overlay', label: 'Input is on an overlay (amber)', input: true, arg: 'overlay' },
  { id: 'audiobus', label: 'Input is routed to an audio bus', input: true, arg: 'bus' },
  { id: 'audio', label: 'Input audio is on (not muted)', input: true },
  { id: 'running', label: 'Input is playing', input: true },
  { id: 'ftb', label: 'Fade to black is on' },
  { id: 'recording', label: 'Recording' },
  { id: 'streaming', label: 'Streaming' },
  { id: 'external', label: 'External output' },
  { id: 'multicorder', label: 'MultiCorder' },
  { id: 'replay_recording', label: 'Replay is recording' },
  { id: 'playlist', label: 'Playlist running' },
];

export const AUDIO_BUSES = ['M', 'A', 'B', 'C', 'D', 'E', 'F', 'G'];

export const STATUS_TYPES = [
  { id: 'api', label: 'vMix', desc: 'Connection to vMix' },
  { id: 'recording', label: 'REC', desc: 'Recording' },
  { id: 'streaming', label: 'STREAM', desc: 'Streaming' },
  { id: 'external', label: 'EXT', desc: 'External output' },
  { id: 'multicorder', label: 'MULTI', desc: 'MultiCorder' },
  { id: 'replay_recording', label: 'REPLAY', desc: 'Replay recording' },
  { id: 'playlist', label: 'PLAYLIST', desc: 'Playlist running' },
  { id: 'ftb', label: 'FTB', desc: 'Fade to black' },
];

// Video width as a percentage of the screen; must match lib/sports.php.
export const VIDEO_MIN = 25;
export const VIDEO_MAX = 80;
export const VIDEO_DEFAULT = 52;
const VIDEO_LEGACY = { sm: 38, md: 52, lg: 66 }; // old Small/Medium/Large presets

export function videoPct(v) {
  if (VIDEO_LEGACY[v]) return VIDEO_LEGACY[v];
  const n = Number(v);
  if (v === '' || v === null || !Number.isFinite(n)) return VIDEO_DEFAULT;
  return Math.max(VIDEO_MIN, Math.min(VIDEO_MAX, Math.round(n)));
}
