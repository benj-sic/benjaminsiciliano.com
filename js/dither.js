// 4x4 and 8x8 Bayer ordered dithering matrices.
const BAYER4 = [
  0, 8, 2, 10,
  12, 4, 14, 6,
  3, 11, 1, 9,
  15, 7, 13, 5,
].map((v) => (v + 0.5) / 16);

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

function bayer4(x, y) {
  return BAYER4[((y & 3) << 2) | (x & 3)];
}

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

function drawDitheredSegment(d, w, h, x0, y0, x1, y1, width, density, pal) {
  const dist = Math.hypot(x1 - x0, y1 - y0);
  const steps = Math.max(1, Math.ceil(dist * 1.5));
  const half = Math.ceil(width);
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const cx = x0 + (x1 - x0) * t;
    const cy = y0 + (y1 - y0) * t;
    for (let dy = -half; dy <= half; dy++) {
      for (let dx = -half; dx <= half; dx++) {
        const px = Math.round(cx + dx);
        const py = Math.round(cy + dy);
        if (px < 0 || px >= w || py < 0 || py >= h) continue;
        const r = Math.hypot(px - cx, py - cy);
        if (r <= width) {
          const falloff = 1 - r / (width + 0.5);
          if (density * falloff > bayer(px, py)) {
            setPixel(d, (py * w + px) * 4, pal.ink);
          }
        }
      }
    }
  }
}

function drawDisk(d, w, h, cx, cy, radius, density, pal, hollow = false) {
  const pad = Math.ceil(radius + 2);
  const minX = Math.max(0, Math.floor(cx - pad));
  const maxX = Math.min(w - 1, Math.ceil(cx + pad));
  const minY = Math.max(0, Math.floor(cy - pad));
  const maxY = Math.min(h - 1, Math.ceil(cy + pad));
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const r = Math.hypot(x - cx, y - cy);
      if (r <= radius) {
        const idx = (y * w + x) * 4;
        if (hollow && r < radius - 1.3) {
          const inner = density * 0.35;
          setPixel(d, idx, inner > bayer(x, y) ? pal.ink : pal.bg);
        } else if (density > bayer(x, y)) {
          setPixel(d, idx, pal.ink);
        }
      }
    }
  }
}

// High-resolution Retina portrait with fine 4x4 ordered Bayer dithering (16 tonal levels).
export function initPortrait() {
  const img = document.getElementById('portrait-img');
  const canvas = document.getElementById('portrait-canvas');
  if (!img || !canvas) return;

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const GRID = 336;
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
      v = Math.max(0, Math.min(1, (v - 0.5) * 1.08 + 0.51));
      lumaMap[i] = v;
    }
  }

  function render() {
    if (!lumaMap) return;
    const pal = readPalette();
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    const out = ctx.createImageData(GRID, GRID);
    const d = out.data;

    const LEVELS = 15;
    const ramp = [];
    for (let k = 0; k <= LEVELS; k++) {
      ramp.push(lerpRgb(pal.bg, pal.ink, k / LEVELS));
    }

    for (let y = 0; y < GRID; y++) {
      for (let x = 0; x < GRID; x++) {
        const i = y * GRID + x;
        const luma = lumaMap[i];
        const density = isDark ? luma : 1 - luma;

        let smooth = false;
        if (pointer && !prefersReducedMotion()) {
          const dx = x - pointer.x;
          const dy = y - pointer.y;
          if (dx * dx + dy * dy < 5400) {
            smooth = true;
          }
        }

        if (smooth) {
          setPixel(d, i * 4, lerpRgb(pal.bg, pal.ink, density));
        } else {
          const scaled = density * LEVELS;
          const lo = Math.min(LEVELS, Math.floor(scaled));
          const frac = scaled - lo;
          const picked = frac > bayer4(x, y) && lo < LEVELS ? lo + 1 : lo;
          setPixel(d, i * 4, ramp[picked]);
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

// Band 01 (Bio <-> ML): Biological pyramidal neuron mirroring an artificial neural layer.
function drawNeurons(ctx, w, h, scrollT, pointer, pal) {
  const out = ctx.createImageData(w, h);
  const d = out.data;

  // Quiet background with faint ordered grain.
  for (let y = 0; y < h; y++) {
    const fade = Math.sin((y / Math.max(1, h - 1)) * Math.PI);
    const bgDensity = 0.03 * fade;
    for (let x = 0; x < w; x++) {
      setPixel(d, (y * w + x) * 4, bgDensity > bayer(x, y) ? pal.ink : pal.bg);
    }
  }

  const pulseX = (0.08 + scrollT * 0.84) * w;
  const boostAt = (x, y) => {
    let b = Math.exp(-Math.pow((x - pulseX) / (w * 0.08), 2)) * 0.35;
    if (pointer) {
      const pd = Math.hypot(x - pointer.x, y - pointer.y);
      if (pd < 28) b += (1 - pd / 28) * 0.4;
    }
    return b;
  };

  // --- Left half: Biological neuron (dendritic arbor -> soma -> axon -> synapse) ---
  const somaX = w * 0.25;
  const somaY = h * 0.50;

  const dendriteTips = [
    [0.05, 0.16], [0.07, 0.34], [0.04, 0.50], [0.07, 0.67], [0.05, 0.84],
    [0.14, 0.12], [0.14, 0.88],
  ];
  const dendriteMids = [
    [0.14, 0.28], [0.15, 0.44], [0.15, 0.56], [0.14, 0.72],
  ];

  // Primary dendritic branches from soma to midpoints
  for (const [mx, my] of dendriteMids) {
    const x1 = mx * w;
    const y1 = my * h;
    drawDitheredSegment(d, w, h, somaX, somaY, x1, y1, 1.8, 0.78 + boostAt(x1, y1), pal);
  }
  // Secondary dendritic branches to tips + synaptic spines
  const tipLinks = [
    [0, 0], [0, 1], [0, 5],
    [1, 1], [1, 2],
    [2, 2], [2, 3],
    [3, 3], [3, 4], [3, 6],
  ];
  for (const [mi, ti] of tipLinks) {
    const x0 = dendriteMids[mi][0] * w;
    const y0 = dendriteMids[mi][1] * h;
    const x1 = dendriteTips[ti][0] * w;
    const y1 = dendriteTips[ti][1] * h;
    drawDitheredSegment(d, w, h, x0, y0, x1, y1, 1.15, 0.68 + boostAt(x1, y1), pal);
    drawDisk(d, w, h, x1, y1, 1.8, 0.9, pal);
  }

  // Axon running right from soma toward central synaptic junction with myelin segments
  const axonEndX = w * 0.47;
  drawDitheredSegment(d, w, h, somaX + 4, somaY, axonEndX, somaY, 1.3, 0.82 + boostAt(w * 0.36, somaY), pal);
  for (const frac of [0.32, 0.38, 0.44]) {
    const mx = w * frac;
    drawDitheredSegment(d, w, h, mx - 4, somaY, mx + 4, somaY, 2.5, 0.45 + boostAt(mx, somaY), pal);
  }

  // Axon terminal boutons fanning across the synaptic cleft
  const cleftY = [0.28, 0.42, 0.58, 0.72];
  for (const cy of cleftY) {
    const tx = w * 0.51;
    const ty = h * cy;
    drawDitheredSegment(d, w, h, axonEndX, somaY, tx, ty, 1.1, 0.72 + boostAt(tx, ty), pal);
    drawDisk(d, w, h, tx, ty, 2.0, 0.9, pal);
  }

  // Soma with dithered halo and nucleus
  drawDisk(d, w, h, somaX, somaY, 8.5, 0.32 + boostAt(somaX, somaY), pal);
  drawDisk(d, w, h, somaX, somaY, 5.8, 0.92, pal, true);
  drawDisk(d, w, h, somaX, somaY, 2.3, 1.0, pal);

  // --- Right half: Artificial neuron / MLP mirroring the exact same topology ---
  const layers = [
    { x: 0.56, ys: [0.24, 0.41, 0.59, 0.76] },
    { x: 0.73, ys: [0.20, 0.40, 0.60, 0.80] },
    { x: 0.88, ys: [0.33, 0.50, 0.67] },
  ];

  // Synaptic bridge from biological boutons into artificial input layer
  for (let i = 0; i < cleftY.length; i++) {
    const x0 = w * 0.51;
    const y0 = h * cleftY[i];
    const x1 = w * layers[0].x;
    const y1 = h * layers[0].ys[i];
    drawDitheredSegment(d, w, h, x0 + 2, y0, x1 - 3, y1, 0.9, 0.45 + boostAt(x1, y1), pal);
  }

  // Weighted connections between artificial layers
  for (let l = 0; l < layers.length - 1; l++) {
    const A = layers[l];
    const B = layers[l + 1];
    for (let i = 0; i < A.ys.length; i++) {
      for (let j = 0; j < B.ys.length; j++) {
        const x0 = A.x * w;
        const y0 = A.ys[i] * h;
        const x1 = B.x * w;
        const y1 = B.ys[j] * h;
        const weight = 0.26 + hash2(i + l * 13, j + 7) * 0.42;
        drawDitheredSegment(d, w, h, x0, y0, x1, y1, 0.95, weight + boostAt((x0 + x1) * 0.5, (y0 + y1) * 0.5), pal);
      }
    }
  }

  // Output projections to right edge
  const outLayer = layers[layers.length - 1];
  for (const oy of outLayer.ys) {
    const x0 = outLayer.x * w;
    const y0 = oy * h;
    drawDitheredSegment(d, w, h, x0, y0, w * 0.96, y0, 1.1, 0.72 + boostAt(w * 0.92, y0), pal);
  }

  // Artificial neuron nodes (crisp ringed perceptrons matching the soma motif)
  for (const layer of layers) {
    for (const ny of layer.ys) {
      const nx = layer.x * w;
      const py = ny * h;
      drawDisk(d, w, h, nx, py, 3.8, 0.95, pal, true);
      drawDisk(d, w, h, nx, py, 1.4, 0.9 + boostAt(nx, py), pal);
    }
  }

  ctx.putImageData(out, 0, 0);
}

// Band 02 (Bio): DNA double helix in ordered Bayer pixels.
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

// Band 03 (ML): Full-width quantized weight and attention matrix.
function drawWeights(ctx, w, h, scrollT, pointer, pal) {
  const out = ctx.createImageData(w, h);
  const d = out.data;
  const TILE = 8;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tx = Math.floor(x / TILE);
      const ty = Math.floor(y / TILE);
      const lx = x % TILE;
      const ly = y % TILE;

      let density = 0;
      if (lx > 0 && ly > 0) {
        const raw = hash2(tx + 7, ty + 31);
        const wave = Math.sin(tx * 0.35 + ty * 0.65 + scrollT * Math.PI * 2);
        // Subtle diagonal attention band across the matrix
        const diag = Math.exp(-Math.pow((x / w - y / h) * 3.2, 2)) * 0.28;
        const weight = Math.abs((raw * 2 - 1) * 0.55 + wave * 0.32) + diag;
        density = Math.min(0.92, weight * 0.8);
      }

      if (pointer) {
        const ptx = Math.floor(pointer.x / TILE);
        const pty = Math.floor(pointer.y / TILE);
        if (tx === ptx && ty === pty && lx > 0 && ly > 0) {
          density = Math.min(1, density + 0.38);
        }
      }

      const idx = (y * w + x) * 4;
      setPixel(d, idx, density > bayer(x, y) ? pal.ink : pal.bg);
    }
  }
  ctx.putImageData(out, 0, 0);
}

// Band 04 (Bio / Basal): Atomic orbital field tapering into quiet ground.
function drawBasal(ctx, w, h, scrollT, pointer, pal) {
  const out = ctx.createImageData(w, h);
  const d = out.data;
  const centers = [
    { x: w * 0.25, y: h * 0.42, r: h * 0.42 },
    { x: w * 0.50, y: h * 0.38, r: h * 0.48 },
    { x: w * 0.75, y: h * 0.42, r: h * 0.42 },
  ];

  for (let y = 0; y < h; y++) {
    const yn = y / Math.max(1, h - 1);
    const verticalFade = Math.pow(1 - yn, 1.55);

    for (let x = 0; x < w; x++) {
      let density = 0.24 * verticalFade;

      for (let k = 0; k < centers.length; k++) {
        const c = centers[k];
        const dx = x - c.x;
        const dy = y - c.y;
        const r = Math.hypot(dx, dy) / c.r;
        if (r < 1.35) {
          const angle = Math.atan2(dy, dx) + scrollT * 1.1 + k;
          const lobe = Math.pow(Math.cos(angle * 2), 2);
          const shell = Math.exp(-Math.pow((r - 0.62) / 0.25, 2)) * (0.22 + 0.52 * lobe);
          const nucleus = Math.exp(-Math.pow(r / 0.16, 2)) * 0.85;
          density = Math.max(density, (shell + nucleus) * verticalFade);
        }
      }

      if (pointer) {
        const pd = Math.hypot(x - pointer.x, y - pointer.y);
        if (pd < 20) {
          density += (1 - pd / 20) * 0.28;
        }
      }

      const idx = (y * w + x) * 4;
      setPixel(d, idx, density > bayer(x, y) ? pal.ink : pal.bg);
    }
  }
  ctx.putImageData(out, 0, 0);
}

const RENDERERS = {
  neurons: drawNeurons,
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
