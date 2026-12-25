// 8x8 Bayer ordered dithering matrix (normalized 0..63 / 64).
const BAYER8 = [
  0, 32, 8, 40, 2, 34, 10, 42,
  48, 16, 56, 24, 50, 18, 58, 26,
  12, 44, 4, 36, 14, 46, 6, 38,
  60, 28, 52, 20, 62, 30, 54, 22,
  3, 35, 11, 43, 1, 33, 9, 41,
  51, 19, 59, 27, 49, 17, 57, 25,
  15, 47, 7, 39, 13, 45, 5, 37,
  63, 31, 55, 23, 61, 29, 53, 21,
].map((v) => (v + 0.5) / 64);

function bayer(x, y) {
  return BAYER8[((y & 7) << 3) | (x & 7)];
}

function parseHex(hex) {
  const clean = hex.trim().replace('#', '');
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function readPalette() {
  const styles = getComputedStyle(document.documentElement);
  return {
    bg: parseHex(styles.getPropertyValue('--dither-bg') || '#f6f6f3'),
    ink: parseHex(styles.getPropertyValue('--dither-ink') || '#111114'),
    mid: parseHex(styles.getPropertyValue('--dither-mid') || '#7a7a84'),
  };
}

function prefersReducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function setPixel(data, idx, rgb) {
  data[idx] = rgb[0];
  data[idx + 1] = rgb[1];
  data[idx + 2] = rgb[2];
  data[idx + 3] = 255;
}

// Deterministic hash in [0, 1) for crisp pixel-level sampling.
function hash2(x, y) {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

export function initPortrait() {
  const img = document.getElementById('portrait-img');
  const canvas = document.getElementById('portrait-canvas');
  if (!img || !canvas) return;

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const GRID = 74;
  canvas.width = GRID;
  canvas.height = GRID;

  let lumaMap = null;
  let pointer = null;

  function buildLuma() {
    const off = document.createElement('canvas');
    off.width = GRID;
    off.height = GRID;
    const octx = off.getContext('2d');
    const s = Math.min(img.naturalWidth, img.naturalHeight);
    const sx = (img.naturalWidth - s) / 2;
    const sy = (img.naturalHeight - s) / 2;
    octx.drawImage(img, sx, sy, s, s, 0, 0, GRID, GRID);
    const src = octx.getImageData(0, 0, GRID, GRID).data;
    lumaMap = new Float32Array(GRID * GRID);
    for (let i = 0; i < GRID * GRID; i++) {
      const r = src[i * 4];
      const g = src[i * 4 + 1];
      const b = src[i * 4 + 2];
      // Standard luminance with mild S-curve contrast for crisp 1-bit readability.
      let v = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      v = Math.max(0, Math.min(1, (v - 0.5) * 1.18 + 0.52));
      lumaMap[i] = v;
    }
  }

  function render() {
    if (!lumaMap) return;
    const pal = readPalette();
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    const out = ctx.createImageData(GRID, GRID);
    const d = out.data;

    for (let y = 0; y < GRID; y++) {
      for (let x = 0; x < GRID; x++) {
        const i = y * GRID + x;
        const luma = lumaMap[i];
        // In light mode, darker portrait pixels receive ink; in dark mode, brighter pixels receive ink.
        const density = isDark ? luma : 1 - luma;
        const t = bayer(x, y);

        let useMid = false;
        if (pointer && !prefersReducedMotion()) {
          const dx = x - pointer.x;
          const dy = y - pointer.y;
          if (dx * dx + dy * dy < 320) {
            useMid = true;
          }
        }

        const idx = i * 4;
        if (useMid) {
          const scaled = density * 2;
          if (scaled > 1 + t) {
            setPixel(d, idx, pal.ink);
          } else if (scaled > t) {
            setPixel(d, idx, pal.mid);
          } else {
            setPixel(d, idx, pal.bg);
          }
        } else {
          setPixel(d, idx, density > t ? pal.ink : pal.bg);
        }
      }
    }
    ctx.putImageData(out, 0, 0);
  }

  function onReady() {
    buildLuma();
    render();
    img.style.opacity = '0';
  }

  if (img.complete && img.naturalWidth > 0) {
    onReady();
  } else {
    img.addEventListener('load', onReady, { once: true });
  }

  canvas.addEventListener('pointermove', (e) => {
    const rect = canvas.getBoundingClientRect();
    pointer = {
      x: ((e.clientX - rect.left) / rect.width) * GRID,
      y: ((e.clientY - rect.top) / rect.height) * GRID,
    };
    render();
  });

  canvas.addEventListener('pointerleave', () => {
    pointer = null;
    render();
  });

  window.addEventListener('themechange', render);
}

// Band 01: Cellular membranes and coupled system nodes dissolving via Bayer gradient.
function drawSystems(ctx, w, h, scrollT, pointer, pal) {
  const out = ctx.createImageData(w, h);
  const d = out.data;

  const nodes = [
    { x: 0.14, y: 0.44, r: 0.22 },
    { x: 0.34, y: 0.56, r: 0.18 },
    { x: 0.54, y: 0.40, r: 0.24 },
    { x: 0.74, y: 0.58, r: 0.19 },
    { x: 0.89, y: 0.43, r: 0.17 },
  ];
  const edges = [
    [0, 1], [1, 2], [2, 3], [3, 4], [0, 2], [2, 4],
  ];

  const phase = (scrollT - 0.5) * 0.18;
  const pxNodes = nodes.map((n, i) => ({
    x: (n.x + Math.sin(phase * 4 + i * 1.4) * 0.015) * w,
    y: (n.y + Math.cos(phase * 3 + i * 1.9) * 0.06) * h,
    r: n.r * h,
  }));

  for (let y = 0; y < h; y++) {
    const yn = y / h;
    // Gentle vertical dither fade toward top and bottom edges.
    const edgeFade = Math.sin(yn * Math.PI);

    for (let x = 0; x < w; x++) {
      let density = 0.04 * edgeFade;

      for (let k = 0; k < pxNodes.length; k++) {
        const n = pxNodes[k];
        const dx = x - n.x;
        const dy = y - n.y;
        const dist = Math.hypot(dx, dy);
        // Membrane ring + nucleus core
        const ring = Math.exp(-Math.pow((dist - n.r) / 2.2, 2)) * 0.72;
        const core = Math.exp(-Math.pow(dist / (n.r * 0.34), 2)) * 0.55;
        density = Math.max(density, ring + core);
      }

      if (pointer) {
        const pd = Math.hypot(x - pointer.x, y - pointer.y);
        if (pd < 24) {
          density += (1 - pd / 24) * 0.32;
        }
      }

      const idx = (y * w + x) * 4;
      setPixel(d, idx, density > bayer(x, y) ? pal.ink : pal.bg);
    }
  }

  // Crisp 1px Bresenham-stepped links between nodes.
  for (const [a, b] of edges) {
    const n1 = pxNodes[a];
    const n2 = pxNodes[b];
    const steps = Math.ceil(Math.hypot(n2.x - n1.x, n2.y - n1.y));
    for (let s = 0; s <= steps; s += 2) {
      const t = s / Math.max(1, steps);
      const x = Math.round(n1.x + (n2.x - n1.x) * t);
      const y = Math.round(n1.y + (n2.y - n1.y) * t);
      if (x >= 0 && x < w && y >= 0 && y < h) {
        setPixel(d, (y * w + x) * 4, pal.ink);
      }
    }
  }

  ctx.putImageData(out, 0, 0);
}

// Band 02: Paired nucleotide / token sequence helix in ordered Bayer pixels.
function drawSequences(ctx, w, h, scrollT, pointer, pal) {
  const out = ctx.createImageData(w, h);
  const d = out.data;
  const shift = scrollT * Math.PI * 2.4;
  const cy = h * 0.5;
  const amp = h * 0.31;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const theta = (x / w) * Math.PI * 6.5 + shift;
      const y1 = cy + Math.sin(theta) * amp;
      const y2 = cy - Math.sin(theta) * amp;
      const d1 = Math.abs(y - y1);
      const d2 = Math.abs(y - y2);

      let density = 0;
      // Two complementary strands
      if (d1 < 3.2) density = Math.max(density, (1 - d1 / 3.2) * 0.92);
      if (d2 < 3.2) density = Math.max(density, (1 - d2 / 3.2) * 0.72);

      // Base-pair rungs every 6 pixels
      if (x % 6 === 0) {
        const yMin = Math.min(y1, y2);
        const yMax = Math.max(y1, y2);
        if (y > yMin + 1 && y < yMax - 1) {
          const baseWeight = 0.35 + (hash2(Math.floor(x / 6), 11) * 0.45);
          density = Math.max(density, baseWeight);
        }
      }

      // Subtle background dither horizon
      const distCenter = Math.abs(y - cy) / cy;
      density = Math.max(density, (1 - distCenter) * 0.08);

      if (pointer) {
        const dx = Math.abs(x - pointer.x);
        if (dx < 5) {
          density = Math.min(1, density + (1 - dx / 5) * 0.35);
        }
      }

      const idx = (y * w + x) * 4;
      setPixel(d, idx, density > bayer(x, y) ? pal.ink : pal.bg);
    }
  }
  ctx.putImageData(out, 0, 0);
}

// Band 03: Quantized neural weight matrix tiles + atomic orbital probability rings.
function drawWeights(ctx, w, h, scrollT, pointer, pal, readoutEl) {
  const out = ctx.createImageData(w, h);
  const d = out.data;
  const TILE = 8;
  const cols = Math.floor(w / TILE);
  const rows = Math.floor(h / TILE);

  const cx = w * 0.76;
  const cy = h * 0.5;
  const orbitalR = h * 0.42;

  let activeReadout = null;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tx = Math.floor(x / TILE);
      const ty = Math.floor(y / TILE);
      const lx = x % TILE;
      const ly = y % TILE;

      // Weight value in [-1, 1] per tile, gently modulated by scroll depth
      const raw = hash2(tx + 7, ty + 31);
      const wave = Math.sin(tx * 0.45 + ty * 0.7 + scrollT * Math.PI * 2);
      const weight = Math.max(-1, Math.min(1, (raw * 2 - 1) * 0.65 + wave * 0.35));

      // Leave 1px hairline gap between quantized tiles on the left 62%
      let density = 0;
      const tileFade = Math.max(0, Math.min(1, 1 - (x / w - 0.52) / 0.16));
      if (lx > 0 && ly > 0 && tileFade > 0) {
        density = Math.abs(weight) * 0.78 * tileFade;
      }

      // Atomic orbital probability field on the right side
      const dx = x - cx;
      const dy = y - cy;
      const r = Math.hypot(dx, dy) / orbitalR;
      if (r < 1.35) {
        const angle = Math.atan2(dy, dx) + scrollT * 1.2;
        const lobe = Math.pow(Math.cos(angle * 2), 2);
        const shell = Math.exp(-Math.pow((r - 0.62) / 0.24, 2)) * (0.28 + 0.58 * lobe);
        const nucleus = Math.exp(-Math.pow(r / 0.18, 2)) * 0.9;
        density = Math.max(density, shell + nucleus);
      }

      if (pointer) {
        const ptx = Math.floor(pointer.x / TILE);
        const pty = Math.floor(pointer.y / TILE);
        if (tx === ptx && ty === pty && lx > 0 && ly > 0) {
          density = Math.min(1, density + 0.35);
          if (!activeReadout && ptx < cols && pty < rows) {
            const sign = weight >= 0 ? '+' : '';
            activeReadout = `w[${String(pty).padStart(2, '0')},${String(ptx).padStart(2, '0')}] = ${sign}${weight.toFixed(2)}`;
          }
        }
      }

      const idx = (y * w + x) * 4;
      setPixel(d, idx, density > bayer(x, y) ? pal.ink : pal.bg);
    }
  }

  ctx.putImageData(out, 0, 0);
  if (readoutEl) {
    readoutEl.textContent = activeReadout || 'QUANTIZED MATRIX · 2P ORBITAL';
  }
}

// Band 04: Calm ordered Bayer gradient dissolving into sparse 1-bit pixel noise.
function drawBasal(ctx, w, h, scrollT, pointer, pal) {
  const out = ctx.createImageData(w, h);
  const d = out.data;

  for (let y = 0; y < h; y++) {
    const yn = y / Math.max(1, h - 1);
    // Tapering top-to-bottom density into quiet ground
    const base = Math.pow(1 - yn, 1.85) * 0.55;

    for (let x = 0; x < w; x++) {
      const ripple = Math.sin((x / w) * Math.PI * 3 + scrollT * 2.5) * 0.04;
      let density = Math.max(0, base + ripple);

      if (pointer) {
        const pd = Math.hypot(x - pointer.x, y - pointer.y);
        if (pd < 18) {
          density += (1 - pd / 18) * 0.25;
        }
      }

      const idx = (y * w + x) * 4;
      setPixel(d, idx, density > bayer(x, y) ? pal.ink : pal.bg);
    }
  }
  ctx.putImageData(out, 0, 0);
}

const RENDERERS = {
  systems: drawSystems,
  sequences: drawSequences,
  weights: drawWeights,
  basal: drawBasal,
};

export function initLayerBands() {
  const canvases = Array.from(document.querySelectorAll('canvas[data-band]'));
  if (!canvases.length) return;

  const CELL = 2; // 2 CSS px per logical dither pixel for crisp retro grain
  const state = canvases.map((canvas) => ({
    canvas,
    ctx: canvas.getContext('2d'),
    type: canvas.dataset.band,
    readoutEl: document.querySelector(`[data-readout="${canvas.dataset.band}"]`),
    visible: true,
    pointer: null,
  }));

  function sizeCanvas(item) {
    const rect = item.canvas.getBoundingClientRect();
    const w = Math.max(64, Math.floor(rect.width / CELL));
    const h = Math.max(24, Math.floor(rect.height / CELL));
    if (item.canvas.width !== w || item.canvas.height !== h) {
      item.canvas.width = w;
      item.canvas.height = h;
    }
  }

  function scrollProgress(el) {
    const rect = el.getBoundingClientRect();
    const vh = window.innerHeight || 800;
    const raw = (vh - rect.top) / (vh + rect.height);
    return Math.max(0, Math.min(1, raw));
  }

  function renderOne(item) {
    const fn = RENDERERS[item.type];
    if (!fn) return;
    sizeCanvas(item);
    const pal = readPalette();
    const t = prefersReducedMotion() ? 0.5 : scrollProgress(item.canvas);
    fn(item.ctx, item.canvas.width, item.canvas.height, t, item.pointer, pal, item.readoutEl);
  }

  function renderVisible() {
    for (const item of state) {
      if (item.visible) renderOne(item);
    }
  }

  let rafPending = false;
  function scheduleRender() {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(() => {
      rafPending = false;
      renderVisible();
    });
  }

  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const item = state.find((s) => s.canvas === entry.target);
        if (item) {
          item.visible = entry.isIntersecting;
          if (item.visible) renderOne(item);
        }
      }
    },
    { rootMargin: '120px 0px' }
  );

  for (const item of state) {
    io.observe(item.canvas);
    renderOne(item);

    item.canvas.addEventListener('pointermove', (e) => {
      if (prefersReducedMotion()) return;
      const rect = item.canvas.getBoundingClientRect();
      item.pointer = {
        x: ((e.clientX - rect.left) / rect.width) * item.canvas.width,
        y: ((e.clientY - rect.top) / rect.height) * item.canvas.height,
      };
      renderOne(item);
    });

    item.canvas.addEventListener('pointerleave', () => {
      item.pointer = null;
      renderOne(item);
    });
  }

  window.addEventListener('scroll', scheduleRender, { passive: true });
  window.addEventListener('resize', scheduleRender, { passive: true });
  window.addEventListener('themechange', () => {
    for (const item of state) renderOne(item);
  });
}

export function initDepthRail() {
  const links = Array.from(document.querySelectorAll('.depth-rail a[href^="#"]'));
  const depthOut = document.getElementById('depth-value');
  const sections = links
    .map((a) => document.querySelector(a.getAttribute('href')))
    .filter(Boolean);

  if (!links.length || !sections.length) return;

  function setActive(id) {
    for (const a of links) {
      if (a.getAttribute('href') === `#${id}`) {
        a.setAttribute('aria-current', 'true');
      } else {
        a.removeAttribute('aria-current');
      }
    }
  }

  const io = new IntersectionObserver(
    (entries) => {
      const visible = entries
        .filter((e) => e.isIntersecting)
        .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
      if (visible[0]) {
        setActive(visible[0].target.id);
      }
    },
    { rootMargin: '-25% 0px -55% 0px', threshold: [0, 0.25, 0.5, 0.75] }
  );

  for (const sec of sections) io.observe(sec);

  function updateDepth() {
    if (!depthOut) return;
    const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const pct = Math.max(0, Math.min(1, window.scrollY / max));
    depthOut.textContent = pct.toFixed(2);
  }

  updateDepth();
  window.addEventListener('scroll', updateDepth, { passive: true });
}
