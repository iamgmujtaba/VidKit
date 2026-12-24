'use strict';

/* ======================================================================
   VidKit front end - tool forms, preview player, crop selector, jobs
   ====================================================================== */

const $ = (s, r = document) => r.querySelector(s);

function h(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'html') n.innerHTML = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) n.append(k.nodeType ? k : String(k));
  return n;
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const even = n => Math.max(2, Math.floor(n / 2) * 2);

function fmtTime(t) {
  if (!isFinite(t) || t < 0) t = 0;
  t = Math.round(t * 100) / 100;
  const hh = Math.floor(t / 3600), mm = Math.floor((t % 3600) / 60);
  const ss = (t % 60).toFixed(2).padStart(5, '0');
  return hh ? `${hh}:${String(mm).padStart(2, '0')}:${ss}` : `${mm}:${ss}`;
}

function parseTime(s) {
  s = String(s ?? '').trim();
  if (!s) return NaN;
  let total = 0;
  for (const part of s.split(':')) {
    if (part.trim() === '' || isNaN(part)) return NaN;
    total = total * 60 + Number(part);
  }
  return total;
}

function fmtSize(b) {
  if (b < 1024) return b + ' B';
  const u = ['KiB', 'MiB', 'GiB'];
  let i = -1;
  do { b /= 1024; i++; } while (b >= 1024 && i < u.length - 1);
  return b.toFixed(b < 10 ? 2 : 1) + ' ' + u[i];
}

/* ---------------------------------------------------------------- icons */
const ICONS = {
  trim: 'M9.64 7.64c.23-.5.36-1.05.36-1.64 0-2.21-1.79-4-4-4S2 3.79 2 6s1.79 4 4 4c.59 0 1.14-.13 1.64-.36L10 12l-2.36 2.36C7.14 14.13 6.59 14 6 14c-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4c0-.59-.13-1.14-.36-1.64L12 14l7 7h3v-1L9.64 7.64zM6 8c-1.1 0-2-.89-2-2s.9-2 2-2 2 .89 2 2-.9 2-2 2zm0 12c-1.1 0-2-.89-2-2s.9-2 2-2 2 .89 2 2-.9 2-2 2zM19 3l-6 6 2 2 7-7V3z',
  crop: 'M17 15h2V7c0-1.1-.9-2-2-2H9v2h8v8zM7 17V1H5v4H1v2h4v10c0 1.1.9 2 2 2h10v4h2v-4h4v-2H7z',
  resize: 'M21 15h2v2h-2zm0-4h2v2h-2zm2 8h-2v2c1 0 2-1 2-2zM13 3h2v2h-2zm8 4h2v2h-2zm0-4v2h2c0-1-1-2-2-2zM1 7h2v2H1zm16-4h2v2h-2zm0 16h2v2h-2zM3 3C2 3 1 4 1 5h2zm6 0h2v2H9zM5 3h2v2H5zm-4 8v8c0 1.1.9 2 2 2h12V11zm2 8 2.5-3.2 1.8 2.1 2.5-3.2L13 19z',
  gif: 'M11.5 9H13v6h-1.5zM9 9H6c-.6 0-1 .5-1 1v4c0 .5.4 1 1 1h3c.6 0 1-.5 1-1v-2H8.5v1.5h-2v-3H10V10c0-.5-.4-1-1-1zm10 1.5V9h-4.5v6H16v-2h2v-1.5h-2v-1z',
  mute: 'M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51A8.8 8.8 0 0 0 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3 3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06a8.99 8.99 0 0 0 3.69-1.81L19.73 21 21 19.73l-9-9zM12 4 9.91 6.09 12 8.18z',
  audio: 'M12 3v10.55A3.96 3.96 0 0 0 10 13c-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3z',
  speed: 'm20.38 8.57-1.23 1.85a8 8 0 0 1-.22 7.58H5.07A8 8 0 0 1 15.58 6.85l1.85-1.23A10 10 0 0 0 3.35 19a2 2 0 0 0 1.72 1h13.85a2 2 0 0 0 1.74-1 10 10 0 0 0-.27-10.44zm-9.79 6.84a2 2 0 0 0 2.83 0l5.66-8.49-8.49 5.66a2 2 0 0 0 0 2.83z',
  rotate: 'M15.55 5.55 11 1v3.07C7.06 4.56 4 7.92 4 12s3.05 7.44 7 7.93v-2.02c-2.84-.48-5-2.94-5-5.91s2.16-5.43 5-5.91V10zM19.93 11a7.9 7.9 0 0 0-1.62-3.89l-1.42 1.42c.54.75.88 1.6 1.02 2.47zM13 17.9v2.02a7.9 7.9 0 0 0 3.9-1.61l-1.44-1.44c-.75.54-1.59.89-2.46 1.03zm3.89-2.42 1.42 1.41A7.9 7.9 0 0 0 19.93 13h-2.02a5.9 5.9 0 0 1-1.02 2.48z',
  reverse: 'M11 18V6l-8.5 6zm.5-6 8.5 6V6z',
  convert: 'M6.99 11 3 15l3.99 4v-3H14v-2H6.99zM21 9l-3.99-4v3H10v2h7.01v3z',
  compress: 'M8 19h3v3h2v-3h3l-4-4zm8-15h-3V1h-2v3H8l4 4zM4 9v2h16V9zm0 3h16v2H4z',
  frame: 'M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4zM9 2 7.17 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2h-3.17L15 2zm3 15c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5z',
  play: 'M8 5v14l11-7z',
  pause: 'M6 19h4V5H6zm8-14v14h4V5z',
  vol: 'M3 9v6h4l5 5V4L7 9zm13.5 3A4.5 4.5 0 0 0 14 7.97v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z',
};
const icon = name => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;

/* ---------------------------------------------------------------- tools */
const ASPECTS = [['0', 'Free'], ['orig', 'Original'], ['1:1', '1:1 square'], ['16:9', '16:9'], ['9:16', '9:16 vertical'],
  ['4:3', '4:3'], ['3:4', '3:4'], ['4:5', '4:5 (Instagram)'], ['21:9', '21:9']];
const DITHER = [['sierra2_4a', 'Sierra (smooth, default)'], ['floyd_steinberg', 'Floyd–Steinberg'],
  ['bayer', 'Bayer pattern (smaller file)'], ['none', 'None (smallest, may band)']];
const timeRange = i => [
  { id: 'start', label: 'Start', type: 'time', value: 0 },
  { id: 'end', label: 'End', type: 'time', value: i.duration },
];

const TOOLS = {
  trim: {
    label: 'Trim', title: 'Trim video', button: 'Trim it!', kinds: ['video', 'gif'], range: true,
    desc: 'Keep only the part between Start and End. Scrub to a spot and press “Set” to use the current position.',
    fields: i => [...timeRange(i),
      i.kind === 'video' && { id: 'mode', label: 'Method', type: 'select', value: 'accurate', options: [
        ['accurate', 'Frame-accurate (re-encode)'], ['copy', 'Fast & lossless (cuts at nearest keyframe)']] }],
  },
  crop: {
    label: 'Crop', title: 'Crop video', button: 'Crop it!', kinds: ['video', 'gif'], crop: true,
    desc: 'Drag on the preview to draw the area to keep. Drag inside the box to move it, use the handles to resize, or type exact values.',
    fields: i => [
      { id: 'aspect', label: 'Aspect ratio', type: 'select', value: '0', options: ASPECTS },
      { type: 'group', label: 'Position', items: [
        { id: 'x', label: 'x', type: 'number', value: 0, min: 0, max: i.width },
        { id: 'y', label: 'y', type: 'number', value: 0, min: 0, max: i.height }] },
      { type: 'group', label: 'Size', items: [
        { id: 'w', label: 'width', type: 'number', value: i.width, min: 2, max: i.width },
        { id: 'h', label: 'height', type: 'number', value: i.height, min: 2, max: i.height }] },
    ],
    sync: id => cropSync(id),
  },
  resize: {
    label: 'Resize', title: 'Resize video', button: 'Resize!', kinds: ['video', 'gif'],
    desc: 'Change the dimensions. Leave one side empty (or keep “lock aspect ratio” on) to keep proportions.',
    fields: i => [
      { id: 'preset', label: 'Preset', type: 'select', value: '', options: [['', 'Custom'], ['75', '75 %'], ['50', '50 %'],
        ['33.333', '33 %'], ['25', '25 %'], ['w1920', 'Width 1920'], ['w1280', 'Width 1280'], ['w854', 'Width 854'],
        ['w640', 'Width 640'], ['w480', 'Width 480'], ['w320', 'Width 320']] },
      { type: 'group', label: 'New size', items: [
        { id: 'width', label: 'width', type: 'number', value: i.width, min: 0, max: 8192 },
        { id: 'height', label: 'height', type: 'number', value: i.height, min: 0, max: 8192 }] },
      { id: 'lock', label: 'Lock aspect ratio', type: 'checkbox', value: true },
    ],
    sync: id => resizeSync(id),
  },
  gif: {
    label: 'Video to GIF', title: 'Video to GIF', button: 'Make GIF!', kinds: ['video', 'gif'], range: true,
    desc: 'Make an animated GIF from part of the video. Lower fps, width or colors give a smaller file.',
    fields: i => [...timeRange(i),
      { id: 'fps', label: 'Frame rate', type: 'select', value: '12', options: [5, 8, 10, 12, 15, 20, 25, 30].map(v => [v, v + ' fps']) },
      { id: 'width', label: 'Width', type: 'number', value: Math.min(480, i.width || 480), min: 0, max: 4096,
        suffix: 'px', hint: '0 = original size; height follows' },
      { id: 'colors', label: 'Colors', type: 'select', value: '256', options: [256, 128, 64, 32, 16].map(v => [v, v]) },
      { id: 'dither', label: 'Dithering', type: 'select', value: 'sierra2_4a', options: DITHER },
      { id: 'loop', label: 'Loop', type: 'select', value: '0', options: [['0', 'Forever'], ['-1', 'Play once'],
        ['1', 'Play 2 times'], ['2', 'Play 3 times']] }],
    warnLong: i => {
      const d = (parseTime(val('end')) || i.duration) - (parseTime(val('start')) || 0);
      return d > 30 ? `That's a ${Math.round(d)} s GIF — it will be large. Consider a shorter clip.` : '';
    },
  },
  mute: {
    label: 'Remove audio', title: 'Remove audio', button: 'Remove audio!', kinds: ['video'],
    need: i => !i.has_audio && 'This video has no audio track already.',
    desc: 'Strip the sound track. The video stream is copied as is, so this is instant and lossless.',
    fields: () => [],
  },
  audio: {
    label: 'Extract audio', title: 'Extract audio', button: 'Extract audio!', kinds: ['video'],
    need: i => !i.has_audio && 'This video has no audio track.',
    desc: 'Save the sound track as an audio file.',
    fields: () => [
      { id: 'format', label: 'Format', type: 'select', value: 'mp3', options: [['mp3', 'MP3'], ['m4a', 'M4A (AAC)'],
        ['wav', 'WAV (uncompressed)'], ['flac', 'FLAC (lossless)']] },
      { id: 'bitrate', label: 'Bitrate', type: 'select', value: '192k', hint: 'MP3 / M4A only',
        options: ['320k', '256k', '192k', '128k', '96k'].map(v => [v, v.replace('k', ' kbps')]) }],
  },
  speed: {
    label: 'Speed', title: 'Change speed', button: 'Change speed!', kinds: ['video', 'gif'],
    desc: 'Speed up or slow down. Audio keeps its pitch.',
    fields: i => [
      { id: 'factor', label: 'Speed', type: 'range', value: 2, min: 0.25, max: 4, step: 0.05, fmt: v => (+v).toFixed(2) + '×' },
      i.has_audio && { id: 'mute', label: 'Remove audio', type: 'checkbox', value: false }],
  },
  rotate: {
    label: 'Rotate / Flip', title: 'Rotate or flip', button: 'Apply!', kinds: ['video', 'gif'],
    desc: 'Rotate in 90° steps or mirror the picture.',
    fields: () => [{ id: 'op', label: 'Transform', type: 'select', value: 'cw', options: [
      ['cw', 'Rotate 90° clockwise'], ['ccw', 'Rotate 90° counter-clockwise'], ['180', 'Rotate 180°'],
      ['hflip', 'Flip horizontal (mirror)'], ['vflip', 'Flip vertical']] }],
  },
  reverse: {
    label: 'Reverse', title: 'Reverse', button: 'Reverse!', kinds: ['video', 'gif'],
    desc: 'Play the clip backwards. ffmpeg holds the whole clip in memory, so trim long videos first.',
    fields: i => [i.has_audio && { id: 'mute', label: 'Remove audio', type: 'checkbox', value: false }],
    warnLong: i => i.duration > 60 ? 'This clip is over a minute long; reversing it can use a lot of memory.' : '',
  },
  convert: {
    label: 'Convert', title: 'Convert format', button: 'Convert!', kinds: ['video', 'gif'],
    desc: 'Re-encode to another format (H.264 for MP4/MOV/MKV, VP9 for WebM). Use this if your browser cannot preview the file.',
    fields: i => [
      { id: 'format', label: 'Format', type: 'select', value: i.ext === 'mp4' ? 'webm' : 'mp4',
        options: [['mp4', 'MP4 (H.264)'], ['webm', 'WebM (VP9)'], ['mov', 'MOV (H.264)'], ['mkv', 'MKV (H.264)']] },
      { id: 'crf', label: 'Quality', type: 'range', value: 22, min: 14, max: 40, step: 1,
        fmt: v => 'CRF ' + v, hint: 'lower = better quality, bigger file' }],
  },
  compress: {
    label: 'Compress', title: 'Compress video', button: 'Compress!', kinds: ['video'],
    desc: 'Make the file smaller by lowering quality and/or resolution.',
    fields: i => [
      { id: 'crf', label: 'Compression', type: 'range', value: 28, min: 18, max: 40, step: 1,
        fmt: v => 'CRF ' + v, hint: '23 ≈ visually good, 28 = smaller, 35+ = tiny' },
      { id: 'maxw', label: 'Max width', type: 'select', value: '0', options: [['0', 'Keep original'],
        ...[1920, 1280, 854, 640, 480].filter(w => w < (i.width || 1e9)).map(w => [w, w + ' px'])] },
      { id: 'preset', label: 'Encoder speed', type: 'select', value: 'medium', options: [['ultrafast', 'Ultrafast (bigger file)'],
        ['veryfast', 'Very fast'], ['medium', 'Medium (default)'], ['slow', 'Slow (smallest file)']] },
      i.has_audio && { id: 'audio', label: 'Audio', type: 'select', value: '128k', options: [['160k', '160 kbps'],
        ['128k', '128 kbps'], ['96k', '96 kbps'], ['64k', '64 kbps'], ['none', 'Remove audio']] }],
  },
  frame: {
    label: 'Snapshot', title: 'Save a frame', button: 'Save frame!', kinds: ['video', 'gif'],
    desc: 'Save a single frame as an image. Scrub to the frame and press “Set”.',
    fields: () => [
      { id: 'time', label: 'Time', type: 'time', value: state.media?.currentTime || 0 },
      { id: 'format', label: 'Format', type: 'select', value: 'png', options: [['png', 'PNG (lossless)'], ['jpg', 'JPG']] }],
  },
};
const KIND_NAME = { video: 'a video', gif: 'a GIF', audio: 'an audio file', still: 'an image' };

/* ---------------------------------------------------------------- state */
const state = {
  tool: 'trim',
  current: null,     // {name, url, info, label}
  history: [],
  output: null,
  job: null,
  media: null,       // preview element
  fields: {},        // id -> {f, input}
  crop: { x: 0, y: 0, w: 0, h: 0 },
  cropFor: null,
  aspect: 0,
};

const getF = id => state.fields[id]?.input;
const val = id => getF(id)?.value;
const setF = (id, v) => { const i = getF(id); if (i) i.value = v; };

/* ---------------------------------------------------------------- nav */
function buildNav() {
  const nav = $('#toolnav');
  for (const [k, t] of Object.entries(TOOLS)) {
    nav.append(h('a', { href: '#' + k, 'data-tool': k, html: icon(k) + `<span>${t.label}</span>` }));
  }
}

function setTool(k) {
  if (!TOOLS[k]) k = 'trim';
  state.tool = k;
  const t = TOOLS[k];
  for (const a of $('#toolnav').children) a.classList.toggle('active', a.dataset.tool === k);
  $('#uploadTitle').textContent = t.title + ' — upload a file';
  $('#uploadDesc').textContent = t.desc;
  document.title = `${t.title} · VidKit`;
  if (state.current) renderTool();
}

/* ---------------------------------------------------------------- form */
function renderTool() {
  const t = TOOLS[state.tool], cur = state.current, i = cur.info;
  $('#toolTitle').textContent = t.title;
  $('#toolDesc').textContent = t.desc;
  const form = $('#toolForm');
  form.innerHTML = '';
  state.fields = {};
  const run = $('#runBtn');
  run.textContent = t.button;

  const msg = !t.kinds.includes(i.kind)
    ? `${t.label} works on ${t.kinds.map(k => KIND_NAME[k].replace(/^an? /, '') + 's').join(' and ')}. The current file is ${KIND_NAME[i.kind]}.`
    : (t.need && t.need(i));
  if (msg) {
    form.append(h('p', { class: 'warn' }, msg));
    run.disabled = true;
    $('#cropOverlay').classList.add('hidden');
    updateRange();
    return;
  }
  run.disabled = false;
  const fields = t.fields(i).filter(Boolean);
  if (!fields.length) form.append(h('p', { class: 'note' }, 'No settings needed — just press the button.'));
  for (const f of fields) form.append(renderField(f));
  form.append(h('p', { class: 'warn hidden', id: 'formWarn' }));

  if (t.crop) initCrop(); else $('#cropOverlay').classList.add('hidden');
  updateRange();
  updateWarn();
}

function renderField(f) {
  if (f.type === 'group') {
    return h('div', { class: 'row' }, h('span', { class: 'lbl' }, f.label),
      h('div', { class: 'ctl' }, f.items.map(it => h('span', { class: 'sub' }, h('small', {}, it.label), control(it)))));
  }
  return h('div', { class: 'row' },
    h('label', { class: 'lbl', for: 'f_' + f.id }, f.label),
    h('div', { class: 'ctl' }, control(f), f.suffix && h('span', { class: 'muted' }, f.suffix),
      f.hint && h('small', { class: 'hint' }, f.hint)));
}

function control(f) {
  const id = 'f_' + f.id;
  let input, out = null;
  switch (f.type) {
    case 'time': {
      input = h('input', { type: 'text', id, class: 'time', value: fmtTime(f.value), spellcheck: 'false' });
      const canSeek = state.media?.tagName === 'VIDEO';
      out = h('span', { class: 'sub' }, input,
        canSeek && h('button', { type: 'button', class: 'btn small', title: 'Use the current playback position',
          onclick: () => { input.value = fmtTime(state.media.currentTime); input.dispatchEvent(new Event('input', { bubbles: true })); } }, 'Set'),
        canSeek && h('button', { type: 'button', class: 'btn small ghost', title: 'Jump the preview to this time',
          onclick: () => { const t = parseTime(input.value); if (isFinite(t)) { state.media.pause(); state.media.currentTime = t; } } }, 'Go to'));
      break;
    }
    case 'number':
      input = h('input', { type: 'number', id, value: f.value, min: f.min, max: f.max, step: f.step || 1 });
      break;
    case 'select':
      input = h('select', { id }, f.options.map(([v, l]) => h('option', { value: v, selected: String(v) === String(f.value) }, l)));
      break;
    case 'range': {
      input = h('input', { type: 'range', id, value: f.value, min: f.min, max: f.max, step: f.step });
      const show = h('span', { class: 'range-val' }, f.fmt ? f.fmt(f.value) : f.value);
      input.addEventListener('input', () => { show.textContent = f.fmt ? f.fmt(input.value) : input.value; });
      out = h('span', { class: 'sub' }, input, show);
      break;
    }
    case 'checkbox':
      input = h('input', { type: 'checkbox', id, checked: !!f.value });
      break;
  }
  state.fields[f.id] = { f, input };
  return out || input;
}

function collectParams() {
  const p = {};
  for (const [id, { f, input }] of Object.entries(state.fields)) {
    if (f.type === 'time') p[id] = parseTime(input.value);
    else if (f.type === 'checkbox') p[id] = input.checked;
    else if (f.type === 'number' || f.type === 'range') p[id] = input.value === '' ? 0 : Number(input.value);
    else p[id] = input.value;
  }
  return p;
}

function validate(p) {
  let ok = true;
  for (const [id, { f, input }] of Object.entries(state.fields)) {
    const bad = f.type === 'time' && !isFinite(p[id]);
    input.classList.toggle('invalid', bad);
    if (bad) ok = false;
  }
  if (!ok) return 'Please enter times like 1:23.5 or 83.5';
  if ('start' in p && 'end' in p && p.end - p.start < 0.05) {
    getF('end').classList.add('invalid');
    return 'End must be after Start.';
  }
  return '';
}

function onFieldChange(e) {
  const id = e.target.id?.replace(/^f_/, '');
  if (!id || !state.fields[id]) return;
  const f = state.fields[id].f;
  if (f.type === 'time') getF(id).classList.toggle('invalid', !isFinite(parseTime(getF(id).value)));
  TOOLS[state.tool].sync?.(id);
  updateRange();
  updateWarn();
}

function updateWarn() {
  const w = $('#formWarn'), fn = TOOLS[state.tool].warnLong;
  if (!w) return;
  const msg = fn ? fn(state.current.info) : '';
  w.textContent = msg;
  w.classList.toggle('hidden', !msg);
}

/* ---------------------------------------------------------------- resize sync */
function resizeSync(id) {
  const i = state.current.info;
  if (id === 'preset') {
    const v = val('preset');
    if (!v) return;
    const w = v.startsWith('w') ? +v.slice(1) : i.width * parseFloat(v) / 100;
    setF('width', even(w));
    setF('height', even(w * i.height / i.width));
    return;
  }
  if (id === 'width' || id === 'height') setF('preset', '');
  if (!getF('lock').checked) return;
  if (id === 'width' && +val('width') > 0) setF('height', Math.round(+val('width') * i.height / i.width));
  if (id === 'height' && +val('height') > 0) setF('width', Math.round(+val('height') * i.width / i.height));
  if (id === 'lock' && +val('width') > 0) setF('height', Math.round(+val('width') * i.height / i.width));
}

/* ---------------------------------------------------------------- crop selector */
const overlay = $('#cropOverlay'), cropBox = $('#cropBox');
let drag = null;

function natural() { const i = state.current.info; return { W: i.width, H: i.height }; }

function contentRect() {
  // where the picture actually sits inside the media element (handles letter-boxing)
  const m = state.media, { W, H } = natural();
  const ew = m.clientWidth, eh = m.clientHeight;
  const s = Math.min(ew / W, eh / H) || 1;
  return { left: (ew - W * s) / 2, top: (eh - H * s) / 2, s };
}

function clampCrop(c) {
  const { W, H } = natural();
  const w = clamp(c.w, 2, W), hh = clamp(c.h, 2, H);
  return { x: clamp(c.x, 0, W - w), y: clamp(c.y, 0, H - hh), w, h: hh };
}

function aspectValue(v) {
  if (v === 'orig') { const { W, H } = natural(); return W / H; }
  if (v.includes(':')) { const [a, b] = v.split(':').map(Number); return a / b; }
  return 0;
}

function fitAspect(a) {
  const { W, H } = natural();
  let w = W, hh = W / a;
  if (hh > H) { hh = H; w = H * a; }
  return { x: (W - w) / 2, y: (H - hh) / 2, w, h: hh };
}

function initCrop() {
  overlay.classList.remove('hidden');
  if (state.cropFor !== state.current.name) {
    const { W, H } = natural();
    state.crop = { x: W * 0.1, y: H * 0.1, w: W * 0.8, h: H * 0.8 };
    state.cropFor = state.current.name;
    state.aspect = 0;
  } else {
    // keep previous selection & aspect when coming back to the crop tool
    const a = ASPECTS.find(([v]) => v !== '0' && Math.abs(aspectValue(v) - state.aspect) < 1e-6);
    if (state.aspect && a) setF('aspect', a[0]);
    else state.aspect = 0;
  }
  writeCropFields();
  renderCrop();
}

function renderCrop() {
  if (!state.media || overlay.classList.contains('hidden')) return;
  const r = contentRect(), c = state.crop;
  Object.assign(cropBox.style, {
    left: r.left + c.x * r.s + 'px', top: r.top + c.y * r.s + 'px',
    width: c.w * r.s + 'px', height: c.h * r.s + 'px',
  });
  $('#cropSize').textContent = `${Math.round(c.w)} × ${Math.round(c.h)}`;
}

function writeCropFields(except) {
  for (const k of ['x', 'y', 'w', 'h']) if (k !== except) setF(k, Math.round(state.crop[k]));
}

function cropSync(id) {
  if (id === 'aspect') {
    state.aspect = aspectValue(val('aspect'));
    if (state.aspect) state.crop = fitAspect(state.aspect);
    writeCropFields();
  } else if ('xywh'.includes(id)) {
    const c = { x: +val('x') || 0, y: +val('y') || 0, w: +val('w') || 2, h: +val('h') || 2 };
    if (state.aspect && id === 'w') c.h = c.w / state.aspect;
    if (state.aspect && id === 'h') c.w = c.h * state.aspect;
    state.crop = clampCrop(c);
    if (state.aspect) writeCropFields(id);
  }
  renderCrop();
}

function toNatural(e) {
  const b = overlay.getBoundingClientRect(), r = contentRect(), { W, H } = natural();
  return { x: clamp((e.clientX - b.left - r.left) / r.s, 0, W), y: clamp((e.clientY - b.top - r.top) / r.s, 0, H) };
}

function resizeRect(s, hd, px, py) {
  const { W, H } = natural(), MIN = 4;
  let x1 = s.x, y1 = s.y, x2 = s.x + s.w, y2 = s.y + s.h;
  if (hd.includes('w')) x1 = Math.min(px, x2 - MIN);
  if (hd.includes('e')) x2 = Math.max(px, x1 + MIN);
  if (hd.includes('n')) y1 = Math.min(py, y2 - MIN);
  if (hd.includes('s')) y2 = Math.max(py, y1 + MIN);
  x1 = Math.max(0, x1); y1 = Math.max(0, y1); x2 = Math.min(W, x2); y2 = Math.min(H, y2);
  const a = state.aspect;
  if (a) {
    const horiz = /[ew]/.test(hd), vert = /[ns]/.test(hd);
    let w = x2 - x1, hh = y2 - y1;
    if (horiz && !vert) hh = w / a;
    else if (vert && !horiz) w = hh * a;
    else if (w / hh > a) hh = w / a; else w = hh * a;
    const maxW = hd.includes('w') ? x2 : W - x1;
    const maxH = hd.includes('n') ? y2 : H - y1;
    if (w > maxW) { w = maxW; hh = w / a; }
    if (hh > maxH) { hh = maxH; w = hh * a; }
    if (hd.includes('w')) x1 = x2 - w; else x2 = x1 + w;
    if (hd.includes('n')) y1 = y2 - hh; else y2 = y1 + hh;
  }
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

overlay.addEventListener('pointerdown', e => {
  if (e.button !== 0) return;
  e.preventDefault();
  const p = toNatural(e), hd = e.target.dataset?.h;
  if (hd) drag = { mode: 'resize', hd, start: { ...state.crop } };
  else if (cropBox.contains(e.target)) drag = { mode: 'move', start: { ...state.crop }, p0: p };
  else drag = { mode: 'new', ax: p.x, ay: p.y };
  overlay.setPointerCapture(e.pointerId);
});

overlay.addEventListener('pointermove', e => {
  if (!drag) return;
  const p = toNatural(e), { W, H } = natural();
  if (drag.mode === 'move') {
    const s = drag.start;
    state.crop = { ...s, x: clamp(s.x + p.x - drag.p0.x, 0, W - s.w), y: clamp(s.y + p.y - drag.p0.y, 0, H - s.h) };
  } else if (drag.mode === 'resize') {
    state.crop = resizeRect(drag.start, drag.hd, p.x, p.y);
  } else {
    if (Math.abs(p.x - drag.ax) < 2 && Math.abs(p.y - drag.ay) < 2) return;
    const hd = (p.y < drag.ay ? 'n' : 's') + (p.x < drag.ax ? 'w' : 'e');
    state.crop = resizeRect({ x: drag.ax, y: drag.ay, w: 0, h: 0 }, hd, p.x, p.y);
  }
  renderCrop();
  writeCropFields();
});

const endDrag = () => { drag = null; };
overlay.addEventListener('pointerup', endDrag);
overlay.addEventListener('pointercancel', endDrag);
window.addEventListener('resize', renderCrop);

/* ---------------------------------------------------------------- preview / player */
function mediaElement(file, withControls) {
  const k = file.info.kind;
  if (k === 'video') return h('video', { src: file.url, preload: 'auto', playsinline: true, controls: withControls });
  if (k === 'audio') return h('audio', { src: file.url, controls: true, preload: 'metadata' });
  return h('img', { src: file.url, alt: 'preview', draggable: 'false' });
}

function loadStage() {
  const box = $('#mediaBox');
  if (state.media) { state.media.pause?.(); state.media.removeAttribute('src'); state.media.remove(); }
  const cur = state.current, m = mediaElement(cur, false);
  box.prepend(m);
  state.media = m;
  const msg = $('#stageMsg');
  msg.classList.add('hidden');
  if (m.tagName === 'VIDEO') {
    m.muted = playerMuted;
    m.addEventListener('loadedmetadata', renderCrop);
    m.addEventListener('error', () => {
      msg.innerHTML = '';
      msg.append(`Your browser can't preview this video (codec: ${cur.info.vcodec || 'unknown'}). The tools still work, ` +
        'but for cropping you need a preview — ', h('a', { href: '#convert' }, 'convert it to MP4'), ' first.');
      msg.classList.remove('hidden');
    });
    $('#player').classList.remove('hidden');
  } else {
    m.addEventListener('load', renderCrop);
    $('#player').classList.add('hidden');
  }
  $('#fileInfo').innerHTML = infoHTML(cur.info);
}

function infoHTML(i, compareSize) {
  const parts = [`File size: <b>${fmtSize(i.size)}</b>`];
  if (compareSize) {
    const pct = (i.size / compareSize - 1) * 100;
    parts[0] += ` <span class="${pct <= 0 ? 'good' : 'bad'}">(${pct > 0 ? '+' : ''}${pct.toFixed(1)}%)</span>`;
  }
  if (i.width) parts.push(`width: <b>${i.width}px</b>`, `height: <b>${i.height}px</b>`);
  if (i.duration) parts.push(`length: <b>${fmtTime(i.duration)}</b>`);
  if (i.fps && i.kind === 'video') parts.push(`frame rate: <b>${+i.fps.toFixed(2)} fps</b>`);
  parts.push(`type: <b>${i.ext}${i.vcodec && i.vcodec !== i.ext ? ' / ' + i.vcodec : ''}</b>`);
  if (i.kind === 'video') parts.push(i.has_audio ? `audio: <b>${i.acodec}</b>` : 'audio: <b>none</b>');
  return parts.join(', ');
}

let playerMuted = false;
const media = () => (state.media?.tagName === 'VIDEO' ? state.media : null);
const mediaDur = m => (isFinite(m.duration) && m.duration > 0 ? m.duration : state.current.info.duration || 1);

function stepFrame(dir, seconds) {
  const m = media();
  if (!m) return;
  m.pause();
  const d = seconds ? 1 : 1 / (state.current.info.fps || 30);
  m.currentTime = clamp(m.currentTime + dir * d, 0, mediaDur(m));
}

function togglePlay() {
  const m = media();
  if (m) m.paused ? m.play() : m.pause();
}

function setupPlayer() {
  $('#playBtn').onclick = togglePlay;
  $('#backBtn').onclick = () => stepFrame(-1);
  $('#fwdBtn').onclick = () => stepFrame(1);
  const mute = $('#muteBtn');
  const drawMute = () => { mute.innerHTML = icon(playerMuted ? 'mute' : 'vol'); };
  mute.onclick = () => { playerMuted = !playerMuted; if (media()) media().muted = playerMuted; drawMute(); };
  drawMute();

  const seek = $('#seek');
  let seeking = false;
  const seekTo = e => {
    const m = media(); if (!m) return;
    const r = seek.getBoundingClientRect();
    m.currentTime = clamp((e.clientX - r.left) / r.width, 0, 1) * mediaDur(m);
  };
  seek.addEventListener('pointerdown', e => { seeking = true; seek.setPointerCapture(e.pointerId); media()?.pause(); seekTo(e); });
  seek.addEventListener('pointermove', e => { if (seeking) seekTo(e); });
  seek.addEventListener('pointerup', () => { seeking = false; });

  let last = '';
  (function tick() {
    const m = media();
    if (m) {
      const d = mediaDur(m), t = m.currentTime;
      const key = `${t}|${d}|${m.paused}`;
      if (key !== last) {
        last = key;
        $('#seekHead').style.left = (t / d * 100) + '%';
        $('#timeLabel').textContent = `${fmtTime(t)} / ${fmtTime(d)}`;
        $('#playBtn').innerHTML = icon(m.paused ? 'play' : 'pause');
      }
    }
    requestAnimationFrame(tick);
  })();

  document.addEventListener('keydown', e => {
    if (e.target.closest('input, select, textarea, button') && e.key !== 'Escape') return;
    if (!media() || $('#editor').classList.contains('hidden')) return;
    if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); stepFrame(-1, e.shiftKey); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); stepFrame(1, e.shiftKey); }
  });
}

function updateRange() {
  const r = $('#seekRange'), t = TOOLS[state.tool];
  const s = parseTime(val('start')), e = parseTime(val('end'));
  if (!t.range || !media() || !isFinite(s) || !isFinite(e) || e <= s) { r.classList.add('hidden'); return; }
  const d = mediaDur(media());
  r.style.left = clamp(s / d, 0, 1) * 100 + '%';
  r.style.width = (clamp(e / d, 0, 1) - clamp(s / d, 0, 1)) * 100 + '%';
  r.classList.remove('hidden');
}

/* ---------------------------------------------------------------- upload */
function showEditor(on) {
  $('#editor').classList.toggle('hidden', !on);
  $('#upload').classList.toggle('hidden', on);
}

function setProgress(sel, pct) {
  const p = $(sel);
  p.classList.toggle('indeterminate', pct == null);
  p.querySelector('.bar').style.width = (pct ?? 0) + '%';
  p.querySelector('.pct').textContent = pct == null ? 'Working…' : Math.round(pct) + '%';
}

function upload(file) {
  const err = $('#uploadError'), prog = $('#uploadProgress');
  err.classList.add('hidden');
  prog.classList.remove('hidden');
  setProgress('#uploadProgress', 0);
  const fd = new FormData();
  fd.append('file', file);
  const xhr = new XMLHttpRequest();
  xhr.upload.onprogress = e => {
    if (!e.lengthComputable) return;
    const pct = e.loaded / e.total * 100;
    if (pct >= 100) { setProgress('#uploadProgress', null); prog.querySelector('.pct').textContent = 'Reading file…'; }
    else setProgress('#uploadProgress', pct);
  };
  const fail = msg => { prog.classList.add('hidden'); err.textContent = msg; err.classList.remove('hidden'); };
  xhr.onload = () => {
    let d;
    try { d = JSON.parse(xhr.responseText); } catch { d = { error: `Upload failed (${xhr.status}).` }; }
    if (xhr.status !== 200) return fail(d.error || 'Upload failed.');
    prog.classList.add('hidden');
    state.history = [];
    state.cropFor = null;
    setCurrent({ ...d, label: 'Original' });
    showEditor(true);
  };
  xhr.onerror = () => fail('Upload failed — is the VidKit server still running?');
  xhr.open('POST', '/api/upload');
  xhr.send(fd);
}

/* ---------------------------------------------------------------- current file & history */
function setCurrent(file) {
  if (!state.history.some(f => f.name === file.name)) state.history.push(file);
  state.current = file;
  $('#output').classList.add('hidden');
  loadStage();
  renderTool();
  renderHistory();
}

function renderHistory() {
  const ol = $('#history');
  ol.innerHTML = '';
  state.history.forEach((f, n) => {
    ol.append(h('li', { class: f.name === state.current?.name ? 'current' : '' },
      h('button', { type: 'button', title: 'Use this version as input', onclick: () => setCurrent(f) },
        `${n + 1}. ${f.label}`, h('small', {}, `${f.info.ext.toUpperCase()} · ${fmtSize(f.info.size)}`))));
  });
}

/* ---------------------------------------------------------------- run jobs */
async function postJSON(url, body) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({ error: r.statusText }));
  if (!r.ok) throw new Error(d.error || 'Request failed');
  return d;
}

async function run() {
  const t = TOOLS[state.tool], params = collectParams(), problem = validate(params);
  const out = $('#output');
  if (problem) { showJobError(problem); return; }
  out.classList.remove('hidden');
  $('#jobError').classList.add('hidden');
  $('#outResult').classList.add('hidden');
  $('#jobBox').classList.remove('hidden');
  setProgress('#jobProgress', state.tool === 'frame' || state.tool === 'reverse' ? null : 0);
  $('#runBtn').disabled = true;
  out.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  try {
    const { job_id } = await postJSON('/api/process', { tool: state.tool, file: state.current.name, params });
    state.job = { id: job_id, tool: state.tool, src: state.current };
    poll();
  } catch (e) {
    showJobError(e.message);
  }
}

async function poll() {
  const job = state.job;
  if (!job) return;
  let d;
  try { d = await (await fetch(`/api/job/${job.id}`)).json(); }
  catch { return showJobError('Lost connection to the VidKit server.'); }
  if (state.job !== job) return;
  if (d.status === 'running') {
    if (state.tool !== 'frame' && state.tool !== 'reverse') setProgress('#jobProgress', d.progress);
    setTimeout(poll, 400);
    return;
  }
  state.job = null;
  $('#runBtn').disabled = false;
  if (d.status === 'done') showOutput({ ...d.output, label: TOOLS[job.tool].label }, job.src);
  else if (d.status === 'cancelled') { $('#output').classList.add('hidden'); }
  else showJobError(d.error || 'Processing failed.');
}

function showJobError(msg) {
  $('#output').classList.remove('hidden');
  $('#jobBox').classList.add('hidden');
  $('#outResult').classList.add('hidden');
  const e = $('#jobError');
  e.textContent = msg;
  e.classList.remove('hidden');
  $('#runBtn').disabled = false;
  state.job = null;
}

function showOutput(o, src) {
  state.output = o;
  $('#jobBox').classList.add('hidden');
  const box = $('#outMedia');
  box.innerHTML = '';
  box.append(mediaElement(o, true));
  $('#outInfo').innerHTML = infoHTML(o.info, src.info.size);
  const dl = $('#downloadBtn');
  dl.href = o.url + '?dl=1';
  dl.setAttribute('download', o.filename || '');
  $('#saveMsg').classList.add('hidden');
  $('#saveBtn').disabled = false;
  const canEdit = ['video', 'gif'].includes(o.info.kind);
  $('#useOutput').classList.toggle('hidden', !canEdit);
  const chain = $('#chainTools');
  chain.innerHTML = '';
  $('.chain').classList.toggle('hidden', !canEdit);
  if (canEdit) {
    for (const [k, t] of Object.entries(TOOLS)) {
      if (!t.kinds.includes(o.info.kind) || (t.need && t.need(o.info))) continue;
      chain.append(h('button', { type: 'button', class: 'btn small', onclick: () => { setCurrent(o); location.hash = k; } }, t.label));
    }
  }
  $('#outResult').classList.remove('hidden');
}

/* ---------------------------------------------------------------- wiring */
function init() {
  buildNav();
  setupPlayer();

  const input = $('#fileInput'), drop = $('#drop');
  input.addEventListener('change', () => { if (input.files[0]) upload(input.files[0]); input.value = ''; });
  ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', e => { const f = e.dataTransfer.files[0]; if (f) upload(f); });
  // allow dropping a file anywhere on the page, even while editing
  window.addEventListener('dragover', e => e.preventDefault());
  window.addEventListener('drop', e => {
    e.preventDefault();
    const f = e.dataTransfer?.files[0];
    if (f && !drop.contains(e.target)) upload(f);
  });

  $('#toolForm').addEventListener('input', onFieldChange);
  $('#toolForm').addEventListener('change', onFieldChange);
  $('#runBtn').addEventListener('click', run);
  $('#cancelBtn').addEventListener('click', () => {
    if (state.job) fetch(`/api/job/${state.job.id}/cancel`, { method: 'POST' });
  });
  $('#saveBtn').addEventListener('click', async () => {
    if (!state.output) return;
    const btn = $('#saveBtn'), msg = $('#saveMsg');
    btn.disabled = true;
    try {
      const { path } = await postJSON(`/api/save/${state.output.name}`, {});
      msg.innerHTML = '';
      msg.append('Saved to ', h('code', {}, path), ' ',
        h('button', { type: 'button', class: 'btn small', onclick: () => postJSON('/api/reveal', { path }).catch(() => {}) }, 'Show in folder'));
      msg.classList.remove('hidden');
    } catch (e) {
      msg.textContent = 'Could not save: ' + e.message;
      msg.classList.remove('hidden');
    } finally {
      btn.disabled = false;
    }
  });
  $('#useOutput').addEventListener('click', () => { if (state.output) setCurrent(state.output); window.scrollTo({ top: 0, behavior: 'smooth' }); });
  $('#newFile').addEventListener('click', () => {
    state.media?.pause?.();
    showEditor(false);
    $('#uploadError').classList.add('hidden');
  });

  window.addEventListener('hashchange', () => setTool(location.hash.slice(1)));
  setTool(location.hash.slice(1) || 'trim');
}

init();
