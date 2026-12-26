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

function lerpRgb(a, b, t) {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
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

function hash2(x, y) {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function drawLine(d, w, h, x0, y0, x1, y1, rgb, step = 1) {
  const dist = Math.hypot(x1 - x0, y1 - y0);
  const count = Math.max(1, Math.ceil(dist));
  for (let s = 0; s <= count; s += step) {
    const t = s / count;
    const x = Math.round(x0 + (x1 - x0) * t);
    const y = Math.round(y0 + (y1 - y0) * t);
    if (x >= 0 && x < w && y >= 0 && y < h) {
      setPixel(d, (y * w + x) * 4, rgb);
    }
  }
}

// High-resolution ordered-dither portrait (4-level default, 8-level under pointer).
export function initPortrait() {
  const img = document.getElementById('portrait-img');
  const canvas = document.getElementById('portrait-canvas');
  if (!img || !canvas) return;

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const GRID = 224;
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
      let v = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      v = Math.max(0, Math.min(1, (v - 0.5) * 1.12 + 0.52));
      lumaMap[i] = v;
    }
  }

  function render() {
    if (!lumaMap) return;
    const pal = readPalette();
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    const out = ctx.createImageData(GRID, GRID);
    const d = out.data;

    // Precompute quantized palette ramps for crisp ordered dithering.
    const ramp4 = [0, 1 / 3, 2 / 3, 1].map((t) => lerpRgb(pal.bg, pal.ink, t));
    const ramp8 = [0, 1 / 7, 2 / 7, 3 / 7, 4 / 7, 5 / 7, 6 / 7, 1].map((t) =>
      lerpRgb(pal.bg, pal.ink, t)
    );

    for (let y = 0; y < GRID; y++) {
      for (let x = 0; x < GRID; x++) {
        const i = y * GRID + x;
        const luma = lumaMap[i];
        const density = isDark ? luma : 1 - luma;
        const threshold = bayer(x, y);

        let fine = false;
        if (pointer && !prefersReducedMotion()) {
          const dx = x - pointer.x;
          const dy = y - pointer.y;
          if (dx * dx + dy * dy < 2600) {
            fine = true;
          }
        }

        const ramp = fine ? ramp8 : ramp4;
        const levels = ramp.length - 1;
        const scaled = density * levels;
        const lo = Math.min(levels, Math.floor(scaled));
        const frac = scaled - lo;
        const picked = frac > threshold && lo < levels ? lo + 1 : lo;
        setPixel(d, i * 4, ramp[picked]);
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

// Band 01: Protein-protein interaction (PPI) network with hubs, clusters, and pixel edges.
const PPI_NODES = [
  // Three hub proteins (indices 0, 1, 2)
  { x: 0.22, y: 0.48, r: 5.5, hub: true },
  { x: 0.51, y: 0.46, r: 6.2, hub: true },
  { x: 0.79, y: 0.52, r: 5.4, hub: true },
  // Left complex interactors (3..8)
  { x: 0.08, y: 0.30, r: 2.6 },
  { x: 0.12, y: 0.68, r: 2.8 },
  { x: 0.19, y: 0.21, r: 3.1 },
  { x: 0.28, y: 0.76, r: 2.7 },
  { x: 0.33, y: 0.30, r: 3.4 },
  { x: 0.05, y: 0.53, r: 2.2 },
  // Center hub interactors & bridges (9..15)
  { x: 0.39, y: 0.58, r: 3.3 },
  { x: 0.44, y: 0.22, r: 2.8 },
  { x: 0.54, y: 0.79, r: 3.2 },
  { x: 0.61, y: 0.25, r: 3.0 },
  { x: 0.65, y: 0.56, r: 3.5 },
  { x: 0.46, y: 0.72, r: 2.4 },
  { x: 0.58, y: 0.69, r: 2.5 },
  // Right complex interactors (16..22)
  { x: 0.72, y: 0.24, r: 2.7 },
  { x: 0.74, y: 0.78, r: 2.9 },
  { x: 0.85, y: 0.26, r: 3.1 },
  { x: 0.90, y: 0.44, r: 2.6 },
  { x: 0.88, y: 0.74, r: 3.0 },
  { x: 0.95, y: 0.61, r: 2.2 },
  { x: 0.94, y: 0.28, r: 2.1 },
];

const PPI_EDGES = [
  // Left hub cluster
  [0, 3], [0, 4], [0, 5], [0, 6], [0, 7], [0, 8], [0, 9],
  [3, 5], [3, 8], [4, 6], [5, 7], [6, 9],
  // Bridges into central hub
  [7, 1], [9, 1], [7, 10], [9, 14],
  // Central hub cluster
  [1, 10], [1, 11], [1, 12], [1, 13], [1, 14], [1, 15],
  [10, 12], [11, 14], [11, 15], [12, 13], [13, 15],
  // Bridges into right hub
  [12, 16], [13, 2], [15, 17],
  // Right hub cluster
  [2, 16], [2, 17], [2, 18], [2, 19], [2, 20],
  [16, 18], [17, 20], [18, 19], [18, 22], [19, 21], [20, 21],
];

function drawPPI(ctx, w, h, scrollT, pointer, pal) {
  const out = ctx.createImageData(w, h);
  const d = out.data;

  // Fill quiet background with subtle ordered dither horizon.
  for (let y = 0; y < h; y++) {
    const edgeFade = Math.sin((y / Math.max(1, h - 1)) * Math.PI);
    const bgDensity = 0.035 * edgeFade;
    for (let x = 0; x < w; x++) {
      setPixel(d, (y * w + x) * 4, bgDensity > bayer(x, y) ? pal.ink : pal.bg);
    }
  }

  const phase = (scrollT - 0.5) * Math.PI * 1.4;
  const pts = PPI_NODES.map((n, i) => ({
    x: n.x * w + Math.sin(phase + i * 1.37) * 1.6,
    y: n.y * h + Math.cos(phase + i * 1.71) * 1.4,
    r: n.r,
    hub: Boolean(n.hub),
  }));

  // Find closest node to pointer to highlight its 1-hop interaction neighborhood.
  let activeNode = -1;
  const neighborSet = new Set();
  if (pointer) {
    let best = 24;
    for (let i = 0; i < pts.length; i++) {
      const dist = Math.hypot(pts[i].x - pointer.x, pts[i].y - pointer.y);
      if (dist < best) {
        best = dist;
        activeNode = i;
      }
    }
    if (activeNode >= 0) {
      neighborSet.add(activeNode);
      for (const [a, b] of PPI_EDGES) {
        if (a === activeNode) neighborSet.add(b);
        if (b === activeNode) neighborSet.add(a);
      }
    }
  }

  // Draw crisp pixel interaction edges first.
  const faintEdge = lerpRgb(pal.bg, pal.ink, 0.38);
  for (const [a, b] of PPI_EDGES) {
    const highlighted = activeNode >= 0 && (a === activeNode || b === activeNode);
    drawLine(
      d,
      w,
      h,
      pts[a].x,
      pts[a].y,
      pts[b].x,
      pts[b].y,
      highlighted ? pal.ink : faintEdge,
      highlighted ? 1 : 2
    );
  }

  // Draw protein nodes with dithered haloes, crisp outlines, and hub cores.
  for (let i = 0; i < pts.length; i++) {
    const n = pts[i];
    const active = neighborSet.has(i);
    const r = active ? n.r + 1 : n.r;
    const pad = Math.ceil(r + 5);
    const minX = Math.max(0, Math.floor(n.x - pad));
    const maxX = Math.min(w - 1, Math.ceil(n.x + pad));
    const minY = Math.max(0, Math.floor(n.y - pad));
    const maxY = Math.min(h - 1, Math.ceil(n.y + pad));

    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const dist = Math.hypot(x - n.x, y - n.y);
        const idx = (y * w + x) * 4;
        if (dist <= r) {
          // Crisp ring + dithered interior for hubs; solid pixel dot for interactors
          if (n.hub && dist < r - 1.4 && dist > r * 0.42) {
            const shade = active ? 0.72 : 0.42;
            setPixel(d, idx, shade > bayer(x, y) ? pal.ink : pal.bg);
          } else {
            setPixel(d, idx, pal.ink);
          }
        } else if (dist <= r + 4.5) {
          const halo = (1 - (dist - r) / 4.5) * (active ? 0.48 : 0.22);
          if (halo > bayer(x, y)) {
            setPixel(d, idx, pal.ink);
          }
        }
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
      if (d1 < 3.2) density = Math.max(density, (1 - d1 / 3.2) * 0.92);
      if (d2 < 3.2) density = Math.max(density, (1 - d2 / 3.2) * 0.72);

      if (x % 6 === 0) {
        const yMin = Math.min(y1, y2);
        const yMax = Math.max(y1, y2);
        if (y > yMin + 1 && y < yMax - 1) {
          const baseWeight = 0.35 + hash2(Math.floor(x / 6), 11) * 0.45;
          density = Math.max(density, baseWeight);
        }
      }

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
function drawWeights(ctx, w, h, scrollT, pointer, pal) {
  const out = ctx.createImageData(w, h);
  const d = out.data;
  const TILE = 8;

  const cx = w * 0.76;
  const cy = h * 0.5;
  const orbitalR = h * 0.42;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tx = Math.floor(x / TILE);
      const ty = Math.floor(y / TILE);
      const lx = x % TILE;
      const ly = y % TILE;

      const raw = hash2(tx + 7, ty + 31);
      const wave = Math.sin(tx * 0.45 + ty * 0.7 + scrollT * Math.PI * 2);
      const weight = Math.max(-1, Math.min(1, (raw * 2 - 1) * 0.65 + wave * 0.35));

      let density = 0;
      const tileFade = Math.max(0, Math.min(1, 1 - (x / w - 0.52) / 0.16));
      if (lx > 0 && ly > 0 && tileFade > 0) {
        density = Math.abs(weight) * 0.78 * tileFade;
      }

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
        }
      }

      const idx = (y * w + x) * 4;
      setPixel(d, idx, density > bayer(x, y) ? pal.ink : pal.bg);
    }
  }

  ctx.putImageData(out, 0, 0);
}

// Band 04: Calm ordered Bayer gradient dissolving into sparse 1-bit pixel noise.
function drawBasal(ctx, w, h, scrollT, pointer, pal) {
  const out = ctx.createImageData(w, h);
  const d = out.data;

  for (let y = 0; y < h; y++) {
    const yn = y / Math.max(1, h - 1);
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
  ppi: drawPPI,
  sequences: drawSequences,
  weights: drawWeights,
  basal: drawBasal,
};

export function initLayerBands() {
  const canvases = Array.from(document.querySelectorAll('canvas[data-band]'));
  if (!canvases.length) return;

  const CELL = 2;
  const state = canvases.map((canvas) => ({
    canvas,
    ctx: canvas.getContext('2d'),
    type: canvas.dataset.band,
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
    fn(item.ctx, item.canvas.width, item.canvas.height, t, item.pointer, pal);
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
}
