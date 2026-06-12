/* ── State ── */
bridge.log('info','renderer','app.js loaded');
let state = {
  playing: false,
  title: '',
  artist: '',
  position: 0,
  duration: 0,
  lyrics: [],
  lyricIdx: -1,
  expanded: false,
  lyricOffset: 0,
};

// Persistent settings
const SETTINGS_KEY = 'lyrics_island_settings';
let settings = { islandWidth: 380, headerMode: 'lyric', offsetGlobal: false, showCover: true, visualizerStyle: 'bars', islandAlpha: 0.82, themeMode: 'cover', customHue: 234 };
try {
  const saved = localStorage.getItem(SETTINGS_KEY);
  if (saved) settings = { ...settings, ...JSON.parse(saved) };
} catch {}
function saveSettings() {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch {}
}

// Client-side time tracking – NetEase SMTC doesn't expose timeline data
let _trackStartTime = 0;    // Date.now() when current track started/resumed
let _trackBasePos = 0;      // position at last pause (for resume continuity)
let _currentCover = null;   // current album cover data URL

function getPosition() {
  const raw = state.playing
    ? _trackBasePos + (Date.now() - _trackStartTime) / 1000
    : _trackBasePos;
  return raw + state.lyricOffset;
}

// Raw position without offset — used for internal clock tracking
function getRawPosition() {
  return state.playing
    ? _trackBasePos + (Date.now() - _trackStartTime) / 1000
    : _trackBasePos;
}

function getDuration() {
  if (state.duration > 0) return state.duration;
  if (state.lyrics.length) return state.lyrics[state.lyrics.length - 1].time + 2;
  return 0;
}

/* ── DOM refs ── */
const $ = (id) => document.getElementById(id);
const island    = $('island');
const titleText = $('titleText');
const artistText= $('artistText');
const metaInfo  = $('metaInfo');
const expandBtn = $('expandBtn');
const closeBtn  = $('closeBtn');
const body      = $('body');
const visCanvas = $('visCanvas');
const miniCanvas= $('miniCanvas');
const curLyric  = $('curLyric');
const nxtLyric  = $('nxtLyric');
const posTime   = $('posTime');
const durTime   = $('durTime');
const fill      = $('fill');
const dot       = $('dot');
const headerLyric    = $('headerLyric');
const headerLyricText = $('headerLyricText');
const headerLyricSub  = $('headerLyricSub');
const headerWave     = $('headerWave');
const waveCanvas    = $('waveCanvas');
const offsetMinus = $('offsetMinus');
const offsetPlus  = $('offsetPlus');
const offsetVal   = $('offsetVal');
const offsetScope = $('offsetScope');
const widthSlider = $('widthSlider');
const widthVal    = $('widthVal');
const lyricToggle = $('lyricToggle');
const coverToggle = $('coverToggle');
const visStyleToggle = $('visStyleToggle');
const alphaSlider  = $('alphaSlider');
const alphaVal     = $('alphaVal');
const themeToggle  = $('themeToggle');
const hueRow       = $('hueRow');
const hueSlider    = $('hueSlider');
const hueVal       = $('hueVal');
const albumCover = $('albumCover');
const coverImg   = $('coverImg');
const miniCoverImg = $('miniCoverImg');
const mediaCtrls = $('mediaCtrls');
const btnPlay    = $('btnPlay');
const btnPrev    = $('btnPrev');
const btnNext    = $('btnNext');
const volumeFill = $('volumeFill');
const volumeVal  = $('volumeVal');
const lyricsModalOverlay = $('lyricsModalOverlay');
const lyricsModalBody    = $('lyricsModalBody');
const lyricsModalClose   = $('lyricsModalClose');

/* ── Click-through hover detection (mousemove-based for reliability) ── */
let _overIsland = false;
document.addEventListener('mousemove', (e) => {
  const r = island.getBoundingClientRect();
  const inside = e.clientX >= r.left && e.clientX <= r.right &&
                 e.clientY >= r.top  && e.clientY <= r.bottom;
  if (inside !== _overIsland) {
    _overIsland = inside;
    bridge.setIgnoreMouse(!inside);
  }
});

/* ── Expand / Collapse ── */
expandBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  state.expanded = !state.expanded;
  island.classList.toggle('expanded', state.expanded);
  if (state.expanded) bridge.expand();
  else bridge.collapse();
  // Main visualizer only runs when expanded + playing
  vis.setActive(state.playing && state.expanded);
  // Header wave stops when expanded
  waveVis.setActive(state.playing && settings.headerMode === 'wave' && !state.expanded);
});
closeBtn.addEventListener('click', (e) => { e.stopPropagation(); bridge.close(); });

/* ── Media controls ── */
btnPlay.addEventListener('click', (e) => { e.stopPropagation(); bridge.mediaPlayPause(); });
btnPrev.addEventListener('click', (e) => { e.stopPropagation(); bridge.mediaPrevious(); });
btnNext.addEventListener('click', (e) => { e.stopPropagation(); bridge.mediaNext(); });

/* ── Lyric offset ── */
offsetMinus.addEventListener('click', (e) => {
  e.stopPropagation();
  state.lyricOffset = Math.round((state.lyricOffset - 0.1) * 100) / 100;
  offsetVal.textContent = (state.lyricOffset >= 0 ? '+' : '') + state.lyricOffset.toFixed(1) + 's';
  state.lyricIdx = -1; // force re-eval
  updateLyric();
});
offsetPlus.addEventListener('click', (e) => {
  e.stopPropagation();
  state.lyricOffset = Math.round((state.lyricOffset + 0.1) * 100) / 100;
  offsetVal.textContent = (state.lyricOffset >= 0 ? '+' : '') + state.lyricOffset.toFixed(1) + 's';
  state.lyricIdx = -1;
  updateLyric();
});
offsetScope.addEventListener('click', (e) => {
  e.stopPropagation();
  settings.offsetGlobal = !settings.offsetGlobal;
  offsetScope.textContent = settings.offsetGlobal ? '全局' : '本首';
  offsetScope.classList.toggle('global', settings.offsetGlobal);
  saveSettings();
});

/* ── Settings controls ── */
function applyWidth(w) {
  island.style.setProperty('--island-w', w + 'px');
  widthVal.textContent = w;
  widthSlider.value = w;
}
widthSlider.addEventListener('input', () => {
  settings.islandWidth = +widthSlider.value;
  applyWidth(settings.islandWidth);
  saveSettings();
});

const MODE_LABELS = { lyric: '歌词', lyric2: '双行', wave: '音波', none: '关闭' };
const MODE_NEXT = { lyric: 'lyric2', lyric2: 'wave', wave: 'none', none: 'lyric' };

const VIS_LABELS = { bars: '竖条', wave: '波浪', particles: '粒子', ring: '频谱环' };
const VIS_NEXT = { bars: 'wave', wave: 'particles', particles: 'ring', ring: 'bars' };

lyricToggle.addEventListener('click', (e) => {
  e.stopPropagation();
  settings.headerMode = MODE_NEXT[settings.headerMode];
  lyricToggle.textContent = MODE_LABELS[settings.headerMode];
  lyricToggle.classList.toggle('on', settings.headerMode !== 'none');
  updateHeaderVisibility();
  saveSettings();
});

function applyCoverMode() {
  // Visualizer always visible in expanded body
  visCanvas.style.display = '';
  // Cover shown/hidden based on setting
  albumCover.classList.toggle('show', settings.showCover && !!_currentCover);
  coverImg.src = _currentCover || '';
  // Mini cover in header
  miniCoverImg.src = _currentCover || '';
  miniCoverImg.classList.toggle('show', !!_currentCover);
  miniCanvas.style.display = _currentCover ? 'none' : '';
}
coverToggle.addEventListener('click', (e) => {
  e.stopPropagation();
  settings.showCover = !settings.showCover;
  coverToggle.textContent = settings.showCover ? 'ON' : 'OFF';
  coverToggle.classList.toggle('on', settings.showCover);
  applyCoverMode();
  saveSettings();
});

visStyleToggle.addEventListener('click', (e) => {
  e.stopPropagation();
  settings.visualizerStyle = VIS_NEXT[settings.visualizerStyle];
  visStyleToggle.textContent = VIS_LABELS[settings.visualizerStyle];
  vis.setStyle(settings.visualizerStyle);
  miniVis.setStyle(settings.visualizerStyle);
  waveVis.setStyle(settings.visualizerStyle);
  saveSettings();
});

/* ── Transparency & Theme ── */

function hslToHex(h, s, l) {
  h /= 360; s /= 100; l /= 100;
  const a = s * Math.min(l, 1 - l);
  const f = n => {
    const k = (n + h * 12) % 12;
    return Math.round((l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1)) * 255);
  };
  return '#' + [f(0), f(8), f(4)].map(v => v.toString(16).padStart(2, '0')).join('');
}

function applyTransparency(alpha) {
  island.style.setProperty('--island-alpha', alpha);
  alphaVal.textContent = Math.round(alpha * 100) + '%';
  const modal = document.querySelector('.lyrics-modal');
  if (modal) {
    const modalAlpha = Math.min(alpha + 0.14, 1);
    modal.style.background = `rgba(var(--island-bg-r),var(--island-bg-g),var(--island-bg-b),${modalAlpha})`;
  }
}

function applyTheme(mode, hue) {
  let a, b, rgb;
  if (mode === 'system') {
    // Applied asynchronously via IPC — see below
    return;
  }
  const h = Number(hue) || 234;
  a = hslToHex(h, 70, 55);
  b = hslToHex((h + 30) % 360, 60, 45);
  const ir = parseInt(a.slice(1, 3), 16);
  const ig = parseInt(a.slice(3, 5), 16);
  const ib = parseInt(a.slice(5, 7), 16);
  rgb = ir + ',' + ig + ',' + ib;
  island.style.setProperty('--accent-a', a);
  island.style.setProperty('--accent-b', b);
  island.style.setProperty('--accent-rgb', rgb);
  // Update visualizer defaults when not following cover
  if (mode === 'cover') return;
  const colorA = `rgba(${ir},${ig},${ib},0.85)`;
  const colorB = `rgba(${Math.round((ir+30)%255)},${Math.round((ig+20)%255)},${Math.round((ib+60)%255)},0.4)`;
  vis.setColors(colorA, colorB);
  miniVis.setColors(colorA, colorB);
  waveVis.setColors(colorA, colorB);
}

async function applySystemAccent() {
  try {
    const hex = await bridge.getSystemAccent();
    if (!hex || settings.themeMode !== 'system') return;
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    const rf = r / 255, gf = g / 255, bf = b / 255;
    const max = Math.max(rf, gf, bf), min = Math.min(rf, gf, bf);
    let h = 0;
    if (max !== min) {
      const d = max - min;
      if (max === rf) h = ((gf - bf) / d + (gf < bf ? 6 : 0)) * 60;
      else if (max === gf) h = ((bf - rf) / d + 2) * 60;
      else h = ((rf - gf) / d + 4) * 60;
    }
    h = Math.round(h);
    const a = hslToHex(h, 70, 55);
    const bHex = hslToHex((h + 30) % 360, 60, 45);
    island.style.setProperty('--accent-a', a);
    island.style.setProperty('--accent-b', bHex);
    island.style.setProperty('--accent-rgb', r + ',' + g + ',' + b);
    vis.setColors(`rgba(${r},${g},${b},0.85)`, `rgba(${(r+30)%255},${(g+20)%255},${(b+60)%255},0.4)`);
    miniVis.setColors(`rgba(${r},${g},${b},0.85)`, `rgba(${(r+30)%255},${(g+20)%255},${(b+60)%255},0.4)`);
    waveVis.setColors(`rgba(${r},${g},${b},0.85)`, `rgba(${(r+30)%255},${(g+20)%255},${(b+60)%255},0.4)`);
  } catch {}
}

alphaSlider.addEventListener('input', () => {
  settings.islandAlpha = alphaSlider.value / 100;
  applyTransparency(settings.islandAlpha);
  saveSettings();
});

const THEME_LABELS = { cover: '跟随封面', custom: '自定义', system: '跟随系统' };
const THEME_NEXT = { cover: 'custom', custom: 'system', system: 'cover' };

let _sysAccentTimer = null;

themeToggle.addEventListener('click', (e) => {
  e.stopPropagation();
  settings.themeMode = THEME_NEXT[settings.themeMode];
  themeToggle.textContent = THEME_LABELS[settings.themeMode];
  hueRow.style.display = settings.themeMode === 'custom' ? '' : 'none';
  if (settings.themeMode === 'system') {
    applySystemAccent();
    if (!_sysAccentTimer) {
      _sysAccentTimer = setInterval(applySystemAccent, 30000);
    }
  } else {
    if (_sysAccentTimer) { clearInterval(_sysAccentTimer); _sysAccentTimer = null; }
    applyTheme(settings.themeMode, settings.customHue);
    if (settings.themeMode === 'cover' && _currentCover) {
      extractColors(_currentCover).then(colors => {
        if (colors) { vis.setColors(colors.colorA, colors.colorB); miniVis.setColors(colors.colorA, colors.colorB); waveVis.setColors(colors.colorA, colors.colorB); }
      }).catch(() => {});
    }
  }
  saveSettings();
});

hueSlider.addEventListener('input', () => {
  settings.customHue = +hueSlider.value;
  hueVal.textContent = hueSlider.value + '°';
  applyTheme('custom', settings.customHue);
  saveSettings();
});

function updateHeaderVisibility() {
  // Hide all header overlays first
  metaInfo.classList.remove('hide');
  headerLyric.classList.remove('show', 'dual');
  headerWave.classList.remove('show');
  headerLyricText.textContent = '';
  headerLyricSub.textContent = '';

  if (!state.lyrics.length) {
    curLyric.textContent = '—';
    nxtLyric.textContent = '';
    return;
  }

  if (settings.headerMode === 'lyric') {
    metaInfo.classList.add('hide');
    headerLyric.classList.add('show');
  } else if (settings.headerMode === 'lyric2') {
    metaInfo.classList.add('hide');
    headerLyric.classList.add('show', 'dual');
  } else if (settings.headerMode === 'wave') {
    metaInfo.classList.add('hide');
    headerWave.classList.add('show');
  }
  // 'none': meta stays visible (already default)
  syncVisualizers();
}

/* ── IPC listeners ── */
bridge.onUpdate((data) => {
  state.title    = data.title || '';
  state.artist   = data.artist || '';
  state.lyrics   = data.lyrics || [];
  state.position = data.position || 0;
  state.duration = data.duration || 0;
  state.playing  = data.status === 'Playing';
  state.lyricIdx = -1;

  // Reset client-side clock on track change
  _trackBasePos = state.position;
  _trackStartTime = Date.now();

  titleText.textContent  = state.title || '未知曲目';
  artistText.textContent = state.artist;
  island.classList.remove('idle');

  mediaCtrls.classList.add('show');
  btnPlay.classList.toggle('playing', state.playing);

  syncVisualizers();

  // Reset offset when per-song mode
  if (!settings.offsetGlobal) {
    state.lyricOffset = 0;
    offsetVal.textContent = '+0.0s';
  }

  updateProgress();

  // Extract album colors
  if (data.picDataUrl) {
    _currentCover = data.picDataUrl;
    applyCoverMode();
    if (settings.themeMode === 'cover') {
      extractColors(data.picDataUrl).then((colors) => {
        if (colors) {
          vis.setColors(colors.colorA, colors.colorB);
          miniVis.setColors(colors.colorA, colors.colorB);
          waveVis.setColors(colors.colorA, colors.colorB);
          island.style.setProperty('--accent-a', colors.colorA);
          island.style.setProperty('--accent-b', colors.colorB);
        }
      }).catch(() => {});
    }
  }
});

bridge.onTick((data) => {
  const wasPlaying = state.playing;
  state.position = data.position || state.position;
  state.duration = data.duration || state.duration;
  state.playing  = data.status === 'Playing';

  // Handle play/pause transitions for client-side clock
  if (state.playing && !wasPlaying) {
    // Resumed
    btnPlay.classList.add('playing');
    syncVisualizers();
    _trackBasePos = state.position > 0 ? state.position : _trackBasePos;
    _trackStartTime = Date.now();
  } else if (!state.playing && wasPlaying) {
    // Paused – freeze position (use raw to avoid baking offset)
    btnPlay.classList.remove('playing');
    syncVisualizers();
    _trackBasePos = getRawPosition();
  }
  // If SMTC gives us a real position, sync to it
  if (data.position > 0) {
    _trackBasePos = data.position;
    _trackStartTime = Date.now();
  }

  updateProgress();
  updateLyric();
});

bridge.onStopped(() => {
  state.playing = false;
  syncVisualizers();
  mediaCtrls.classList.remove('show');
  btnPlay.classList.remove('playing');
  state.lyricIdx = -1;
  state.position = 0;
  state.duration = 0;
  _trackBasePos = 0;
  _trackStartTime = 0;
  titleText.textContent  = '等待播放…';
  artistText.textContent = '';
  curLyric.textContent   = '—';
  nxtLyric.textContent   = '';
  headerLyricText.textContent = '';
  headerLyricSub.textContent = '';
  state.lyrics = [];
  updateHeaderVisibility();
  island.classList.add('idle');
  fill.style.width = '0%';
  dot.style.left   = '0%';
});

bridge.onVolume((data) => {
  volumeFill.style.width = data.volume + '%';
  volumeFill.style.opacity = data.muted ? '0.3' : '1';
  volumeVal.textContent = data.muted ? '静音' : data.volume + '%';
});

/* ── Color extraction from album art ── */

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0, l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
    else if (max === g) h = ((b - r) / d + 2) / 6;
    else h = ((r - g) / d + 4) / 6;
  }
  return { h: h * 360, s, l };
}

function hslToRgba(h, s, l, a) {
  h /= 360;
  const hue2rgb = (p, q, t) => {
    if (t < 0) t += 1; if (t > 1) t -= 1;
    if (t < 1/6) return p + (q - p) * 6 * t;
    if (t < 1/2) return q;
    if (t < 2/3) return p + (q - p) * (2/3 - t) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const r = Math.round(hue2rgb(p, q, h + 1/3) * 255);
  const g = Math.round(hue2rgb(p, q, h) * 255);
  const b = Math.round(hue2rgb(p, q, h - 1/3) * 255);
  return `rgba(${r},${g},${b},${a})`;
}

async function extractColors(picDataUrl) {
  const img = new Image();
  try {
    await new Promise((resolve, reject) => {
      img.onload = resolve; img.onerror = reject;
      img.src = picDataUrl;
    });
  } catch { return null; }

  const size = 20;
  const canvas = document.createElement('canvas');
  canvas.width = size; canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, size, size);

  const data = ctx.getImageData(0, 0, size, size).data;
  let hueSum = 0, hueWeight = 0;
  let satSum = 0, satCount = 0;

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i+1], b = data[i+2];
    const { h, s, l } = rgbToHsl(r, g, b);
    if (l < 0.08 || l > 0.92 || s < 0.08) continue;
    const weight = s * (1 - Math.abs(l - 0.45) * 1.8);
    hueSum += h * weight;
    hueWeight += weight;
    satSum += s;
    satCount++;
  }

  const dominantHue = hueWeight > 0 ? hueSum / hueWeight : 260;
  const avgSat = satCount > 0 ? satSum / satCount : 0.65;

  return {
    colorA: hslToRgba(dominantHue, Math.min(avgSat + 0.1, 0.85), 0.55, 0.85),
    colorB: hslToRgba((dominantHue + 25) % 360, Math.min(avgSat, 0.75), 0.38, 0.4),
  };
}

/* ── Helpers ── */
function fmt(sec) {
  if (!sec || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return m + ':' + String(s).padStart(2, '0');
}

function updateProgress() {
  const dur = getDuration();
  const pos = getPosition();
  const pct = dur > 0 ? Math.min(pos / dur * 100, 100) : 0;
  fill.style.width = pct + '%';
  dot.style.left   = pct + '%';
  posTime.textContent = fmt(pos);
  durTime.textContent = fmt(dur);
}

function updateLyric() {
  if (!state.lyrics.length || !state.playing) return;
  const pos = getPosition();
  let idx = -1;
  for (let i = state.lyrics.length - 1; i >= 0; i--) {
    if (pos >= state.lyrics[i].time) { idx = i; break; }
  }
  if (idx !== state.lyricIdx) {
    state.lyricIdx = idx;
    updateFullLyricsHighlight();
    // Animate out then update
    curLyric.classList.add('fade-out');
    setTimeout(() => {
      curLyric.textContent = idx >= 0 ? state.lyrics[idx].text : '…';
      nxtLyric.textContent = idx >= 0 && idx + 1 < state.lyrics.length ? state.lyrics[idx + 1].text : '';
      curLyric.classList.remove('fade-out');
    }, 120);
    // Update header lyric display
    if (settings.headerMode === 'lyric2') {
      setHeaderLyric(
        idx >= 0 ? state.lyrics[idx].text : '',
        idx >= 0 && idx + 1 < state.lyrics.length ? state.lyrics[idx + 1].text : ''
      );
    } else {
      setHeaderLyric(idx >= 0 ? state.lyrics[idx].text : '');
    }
  }
}

/* ── Header lyric marquee ── */
function setHeaderLyric(text, nextText) {
  if (!text) return;
  headerLyricText.textContent = text;

  if (nextText !== undefined) {
    // Dual-line mode: set sub-line, skip marquee
    headerLyricSub.textContent = nextText || '';
    return;
  }

  // Single-line mode: marquee if text overflows
  headerLyricText.classList.remove('scroll');
  requestAnimationFrame(() => {
    const cw = headerLyric.offsetWidth;
    const tw = headerLyricText.scrollWidth;
    if (tw > cw) {
      headerLyricText.style.setProperty('--marquee-w', cw + 'px');
      headerLyricText.classList.add('scroll');
    }
  });
}

/* ══════════════════════════════════════════
   Full lyrics modal
   ══════════════════════════════════════════ */

function openFullLyrics() {
  if (!state.lyrics.length) return;
  lyricsModalBody.innerHTML = '';
  state.lyrics.forEach((l, i) => {
    const p = document.createElement('p');
    p.className = 'lyrics-modal-line';
    p.textContent = l.text;
    if (i === state.lyricIdx) p.classList.add('current');
    lyricsModalBody.appendChild(p);
  });
  lyricsModalOverlay.classList.add('show');
  setTimeout(() => {
    if (state.lyricIdx >= 0) {
      const el = lyricsModalBody.children[state.lyricIdx];
      if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }, 50);
}

function closeFullLyrics() {
  lyricsModalOverlay.classList.remove('show');
}

function updateFullLyricsHighlight() {
  if (!lyricsModalOverlay.classList.contains('show')) return;
  const lines = lyricsModalBody.children;
  for (let i = 0; i < lines.length; i++) {
    const isCurrent = i === state.lyricIdx;
    if (lines[i].classList.contains('current') !== isCurrent) {
      lines[i].classList.toggle('current', isCurrent);
      if (isCurrent) {
        requestAnimationFrame(() => {
          lines[i].scrollIntoView({ block: 'center', behavior: 'smooth' });
        });
      }
    }
  }
}

lyricsBox.addEventListener('click', (e) => { e.stopPropagation(); openFullLyrics(); });
lyricsModalClose.addEventListener('click', closeFullLyrics);
lyricsModalOverlay.addEventListener('click', (e) => {
  if (e.target === lyricsModalOverlay) closeFullLyrics();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && lyricsModalOverlay.classList.contains('show')) {
    closeFullLyrics();
  }
});

/* ══════════════════════════════════════════
   Visualizer
   ══════════════════════════════════════════ */

class Visualizer {
  constructor(canvas, barCount, opts = {}) {
    this.canvas = canvas;
    this.ctx    = canvas.getContext('2d');
    this.bars   = barCount;
    this.h      = new Float32Array(barCount);
    this.t      = new Float32Array(barCount);
    this.time   = 0;
    this.playing= false;
    this._active = true;
    this.lerp   = opts.lerp || 0.14;
    this.colorA = opts.colorA || 'rgba(118,139,255,0.85)';
    this.colorB = opts.colorB || 'rgba(160,100,220,0.4)';
    this.radius = opts.radius ?? 2.5;
    this.minH   = opts.minH ?? 0.04;
    this.style  = opts.style || 'bars';
    this._particles = [];
    this._styleMap = { bars: '_drawBars', wave: '_drawWave', particles: '_drawParticles', ring: '_drawRing' };
    this._raf();
  }

  setPlaying(v) { this.playing = v; }

  setColors(colorA, colorB) {
    this.colorA = colorA;
    this.colorB = colorB;
  }

  setStyle(v) {
    if (v === this.style) return;
    this.style = v;
    this._particles = [];
  }

  setActive(v) {
    if (v === this._active) return;
    this._active = v;
    if (v) this._raf();
  }

  _raf() {
    if (!this._active) return;
    requestAnimationFrame(() => this._raf());
    if (this.playing) this.time += 0.018;
    this._calcTargets();
    for (let i = 0; i < this.bars; i++) {
      this.h[i] += (this.t[i] - this.h[i]) * this.lerp;
    }
    this._draw();
  }

  _calcTargets() {
    for (let i = 0; i < this.bars; i++) {
      if (!this.playing) { this.t[i] = this.minH; continue; }
      const x = i / this.bars;
      this.t[i] =
        0.32 * Math.sin(this.time * 2.3 + x * Math.PI * 2.0) +
        0.22 * Math.sin(this.time * 3.7 + x * Math.PI * 3.2) +
        0.14 * Math.sin(this.time * 5.1 + x * Math.PI * 5.0) +
        0.10 * Math.sin(this.time * 7.4 + x * Math.PI * 6.8) +
        0.48;
      if (this.t[i] < 0) this.t[i] = 0;
    }
  }

  _draw() { this[this._styleMap[this.style] || '_drawBars'](); }

  /* ── Bars (original) ── */

  _drawBars() {
    const { ctx, canvas } = this;
    const W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    const bw = W / this.bars, gap = 1.5;
    for (let i = 0; i < this.bars; i++) {
      const hh = Math.max(this.h[i] * H * 0.88, 1);
      const x = i * bw + gap * 0.5, y = H - hh, w = bw - gap;
      const g = ctx.createLinearGradient(x, H, x, y);
      g.addColorStop(0, this.colorA); g.addColorStop(1, this.colorB);
      ctx.fillStyle = g;
      ctx.beginPath();
      const r = Math.min(w * 0.5, this.radius);
      ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y);
      ctx.quadraticCurveTo(x + w, y, x + w, y + r);
      ctx.lineTo(x + w, H); ctx.lineTo(x, H); ctx.lineTo(x, y + r);
      ctx.quadraticCurveTo(x, y, x + r, y);
      ctx.fill();
    }
  }

  /* ── Wave ── */

  _drawWave() {
    const { ctx, canvas } = this;
    const W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    const bw = W / this.bars;
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (let i = 0; i < this.bars; i++) {
      const hh = Math.max(this.h[i] * H * 0.82, 1);
      const x = i * bw + bw * 0.5, y = H - hh;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(W, H); ctx.closePath();
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, this.colorB); g.addColorStop(1, this.colorA);
    ctx.fillStyle = g;
    ctx.fill();
  }

  /* ── Particles ── */

  _drawParticles() {
    const { ctx, canvas } = this;
    const W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    if (this.playing) {
      const bw = W / this.bars;
      for (let i = 0; i < this.bars; i++) {
        if (this.h[i] < 0.08) continue;
        const count = Math.floor(this.h[i] * 3);
        for (let j = 0; j < count; j++) {
          this._particles.push({
            x: i * bw + bw * 0.5 + (Math.random() - 0.5) * bw * 0.6,
            y: H - 2,
            vy: -(1.5 + Math.random() * 3) * this.h[i],
            size: 1.5 + Math.random() * 2.5,
            alpha: 0.6 + Math.random() * 0.4,
            life: 1,
          });
        }
      }
    }
    for (let i = this._particles.length - 1; i >= 0; i--) {
      const p = this._particles[i];
      p.y += p.vy;
      p.life -= 0.008;
      p.vy *= 0.995;
      if (p.life <= 0 || p.y < -10) { this._particles.splice(i, 1); continue; }
      ctx.globalAlpha = p.alpha * p.life;
      ctx.fillStyle = p.alpha > 0.7 ? this.colorB : this.colorA;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    if (this._particles.length > 200) this._particles.splice(0, this._particles.length - 200);
    ctx.globalAlpha = 1;
  }

  /* ── Ring (circular spectrum) ── */

  _drawRing() {
    const { ctx, canvas } = this;
    const W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    const cx = W / 2, cy = H / 2;
    const baseR = Math.min(W, H) * 0.15;
    const maxExt = Math.min(W, H) * 0.35;
    const anglePerBar = (Math.PI * 2) / this.bars;
    const barWidth = anglePerBar * 0.85;
    for (let i = 0; i < this.bars; i++) {
      const ext = this.h[i] * maxExt;
      const a0 = i * anglePerBar - Math.PI / 2;
      ctx.beginPath();
      ctx.arc(cx, cy, baseR + ext, a0, a0 + barWidth);
      ctx.arc(cx, cy, baseR, a0 + barWidth, a0, true);
      ctx.closePath();
      const t = this.h[i];
      ctx.fillStyle = t > 0.5 ? this.colorB : this.colorA;
      ctx.globalAlpha = 0.5 + t * 0.5;
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
}

// Main visualizer (expanded)
const vis = new Visualizer(visCanvas, 28, { lerp: 0.13, radius: 3 });
// Mini visualizer (compact, circular)
const miniVis = new Visualizer(miniCanvas, 6, {
  lerp: 0.18,
  colorA: 'rgba(130,150,255,0.7)',
  colorB: 'rgba(180,120,240,0.3)',
  radius: 1.5,
  minH: 0.08,
});
// Header wave visualizer (collapsed bar)
const waveVis = new Visualizer(waveCanvas, 18, {
  lerp: 0.14,
  colorA: 'rgba(140,155,255,0.75)',
  colorB: 'rgba(170,120,235,0.35)',
  radius: 1.5,
  minH: 0.06,
});

// Smart visualizer activity — active when playing, idle when stopped
function syncVisualizers() {
  const active = state.playing;
  vis.setPlaying(active);
  miniVis.setPlaying(active);
  waveVis.setPlaying(active);
  vis.setActive(active && state.expanded);
  miniVis.setActive(active);
  waveVis.setActive(active && settings.headerMode === 'wave' && !state.expanded);
  island.classList.toggle('paused', !active);
}
// Init settings
applyWidth(settings.islandWidth);
lyricToggle.textContent = MODE_LABELS[settings.headerMode];
lyricToggle.classList.toggle('on', settings.headerMode !== 'none');
coverToggle.textContent = settings.showCover ? 'ON' : 'OFF';
coverToggle.classList.toggle('on', settings.showCover);
applyCoverMode();
visStyleToggle.textContent = VIS_LABELS[settings.visualizerStyle];
vis.setStyle(settings.visualizerStyle);
miniVis.setStyle(settings.visualizerStyle);
waveVis.setStyle(settings.visualizerStyle);
applyTransparency(settings.islandAlpha);
alphaSlider.value = Math.round(settings.islandAlpha * 100);
themeToggle.textContent = THEME_LABELS[settings.themeMode];
hueRow.style.display = settings.themeMode === 'custom' ? '' : 'none';
hueSlider.value = settings.customHue;
hueVal.textContent = settings.customHue + '°';
if (settings.themeMode === 'system') applySystemAccent();
else applyTheme(settings.themeMode, settings.customHue);
offsetScope.textContent = settings.offsetGlobal ? '全局' : '本首';
offsetScope.classList.toggle('global', settings.offsetGlobal);
island.classList.add('idle');
syncVisualizers();

/* ── Error logging ── */
window.addEventListener('error', (e) => {
  bridge.log('error', 'renderer:window', `${e.message} @ ${e.filename}:${e.lineno}:${e.colno}`);
});
window.addEventListener('unhandledrejection', (e) => {
  bridge.log('error', 'renderer:unhandledRejection', e.reason?.stack || e.reason?.message || String(e.reason));
});

/* ── Memory monitoring (every 5 min) ── */
setInterval(() => {
  if (performance.memory) {
    const m = performance.memory;
    bridge.log('info', 'renderer:memory',
      `heap=${(m.usedJSHeapSize/1024/1024).toFixed(1)}/${(m.totalJSHeapSize/1024/1024).toFixed(1)}MB limit=${(m.jsHeapSizeLimit/1024/1024).toFixed(1)}MB`);
  }
}, 5 * 60 * 1000);
