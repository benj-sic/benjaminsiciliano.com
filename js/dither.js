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

// Pixel-crisp ordered-dither portrait: 112x112 (4-level) base with small persistent 224x224 hover brush.
export function initPortrait() {
  const img = document.getElementById('portrait-img');
  const canvas = document.getElementById('portrait-canvas');
  if (!img || !canvas) return;

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const COARSE = 112;
  const FINE = 224;
  canvas.width = FINE;
  canvas.height = FINE;

  let coarseLuma = null;
  let fineLuma = null;
  const revealMask = new Uint8Array(FINE * FINE);

  function sampleLuma(grid) {
    const off = document.createElement('canvas');
    off.width = grid;
    off.height = grid;
    const octx = off.getContext('2d');
    const s = Math.min(img.naturalWidth, img.naturalHeight);
    const sx = (img.naturalWidth - s) / 2;
    const sy = (img.naturalHeight - s) / 2;
    octx.drawImage(img, sx, sy, s, s, 0, 0, grid, grid);
    const src = octx.getImageData(0, 0, grid, grid).data;
    const map = new Float32Array(grid * grid);
    for (let i = 0; i < grid * grid; i++) {
      const r = src[i * 4];
      const g = src[i * 4 + 1];
      const b = src[i * 4 + 2];
      let v = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      v = Math.max(0, Math.min(1, (v - 0.5) * 1.14 + 0.52));
      map[i] = v;
    }
    return map;
  }

  function paintReveal(px, py) {
    const R_INNER = 11;
    const R_OUTER = 19;
    const minX = Math.max(0, Math.floor(px - R_OUTER));
    const maxX = Math.min(FINE - 1, Math.ceil(px + R_OUTER));
    const minY = Math.max(0, Math.floor(py - R_OUTER));
    const maxY = Math.min(FINE - 1, Math.ceil(py + R_OUTER));
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const dist = Math.hypot(x - px, y - py);
        if (dist <= R_INNER) {
          revealMask[y * FINE + x] = 1;
        } else if (dist < R_OUTER) {
          const blend = 1 - (dist - R_INNER) / (R_OUTER - R_INNER);
          if (blend > bayer(x, y)) {
            revealMask[y * FINE + x] = 1;
          }
        }
      }
    }
  }

  function render() {
    if (!coarseLuma || !fineLuma) return;
    const pal = readPalette();
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    const out = ctx.createImageData(FINE, FINE);
    const d = out.data;

    const ramp4 = [0, 1 / 3, 2 / 3, 1].map((t) => lerpRgb(pal.bg, pal.ink, t));
    const ramp8 = [0, 1 / 7, 2 / 7, 3 / 7, 4 / 7, 5 / 7, 6 / 7, 1].map((t) =>
      lerpRgb(pal.bg, pal.ink, t)
    );

    for (let y = 0; y < FINE; y++) {
      const cy = y >> 1;
      for (let x = 0; x < FINE; x++) {
        const flat = y * FINE + x;
        const idx = flat * 4;
        if (revealMask[flat]) {
          const luma = fineLuma[flat];
          const density = isDark ? luma : 1 - luma;
          const scaled = density * 7;
          const lo = Math.min(7, Math.floor(scaled));
          const picked = scaled - lo > bayer4(x, y) && lo < 7 ? lo + 1 : lo;
          setPixel(d, idx, ramp8[picked]);
        } else {
          const cx = x >> 1;
          const luma = coarseLuma[cy * COARSE + cx];
          const density = isDark ? luma : 1 - luma;
          const scaled = density * 3;
          const lo = Math.min(3, Math.floor(scaled));
          const picked = scaled - lo > bayer4(cx, cy) && lo < 3 ? lo + 1 : lo;
          setPixel(d, idx, ramp4[picked]);
        }
      }
    }
    ctx.putImageData(out, 0, 0);
  }

  function onReady() {
    coarseLuma = sampleLuma(COARSE);
    fineLuma = sampleLuma(FINE);
    render();
    img.style.opacity = '0';
  }

  if (img.complete && img.naturalWidth > 0) {
    onReady();
  } else {
    img.addEventListener('load', onReady, { once: true });
  }

  canvas.addEventListener('pointermove', (e) => {
    if (prefersReducedMotion()) return;
    const rect = canvas.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * FINE;
    const py = ((e.clientY - rect.top) / rect.height) * FINE;
    paintReveal(px, py);
    render();
  });

  window.addEventListener('themechange', render);
}

// Band 1 (Bio): Biological pyramidal neuron with breathing room and synaptic neurotransmitter release.
function drawBioNeuron(ctx, w, h, scrollT, pointer, pal) {
  const out = ctx.createImageData(w, h);
  const d = out.data;

  for (let y = 0; y < h; y++) {
    const fade = Math.sin((y / Math.max(1, h - 1)) * Math.PI);
    const bgDensity = 0.025 * fade;
    for (let x = 0; x < w; x++) {
      setPixel(d, (y * w + x) * 4, bgDensity > bayer(x, y) ? pal.ink : pal.bg);
    }
  }

  const pulseX = (0.14 + scrollT * 0.72) * w;
  const boostAt = (x, y) => {
    let b = Math.exp(-Math.pow((x - pulseX) / (w * 0.065), 2)) * 0.4;
    if (pointer) {
      const pd = Math.hypot(x - pointer.x, y - pointer.y);
      if (pd < 22) b += (1 - pd / 22) * 0.35;
    }
    return b;
  };

  const somaX = w * 0.28;
  const somaY = h * 0.50;

  // Compact dendritic arbor comfortably inside vertical and horizontal margins
  const primaries = [
    [0.20, 0.34], [0.19, 0.46], [0.19, 0.54], [0.20, 0.66], [0.25, 0.27], [0.25, 0.73],
  ];
  const tips = [
    [0.12, 0.24], [0.10, 0.38], [0.09, 0.50], [0.10, 0.62], [0.12, 0.76],
    [0.18, 0.21], [0.18, 0.79], [0.23, 0.20], [0.23, 0.80],
  ];
  const dendriteEdges = [
    [0, 0], [0, 1], [0, 5],
    [1, 1], [1, 2],
    [2, 2], [2, 3],
    [3, 3], [3, 4], [3, 6],
    [4, 5], [4, 7],
    [5, 6], [5, 8],
  ];

  for (const [px, py] of primaries) {
    const x1 = px * w;
    const y1 = py * h;
    drawDitheredSegment(d, w, h, somaX, somaY, x1, y1, 1.6, 0.8 + boostAt(x1, y1), pal);
  }
  for (const [pi, ti] of dendriteEdges) {
    const x0 = primaries[pi][0] * w;
    const y0 = primaries[pi][1] * h;
    const x1 = tips[ti][0] * w;
    const y1 = tips[ti][1] * h;
    drawDitheredSegment(d, w, h, x0, y0, x1, y1, 1.0, 0.68 + boostAt(x1, y1), pal);
    drawDisk(d, w, h, x1, y1, 1.3, 0.85, pal);
  }

  // Myelinated axon with four sheaths separated by Nodes of Ranvier
  const axonStartX = somaX + 5;
  const axonEndX = w * 0.68;
  drawDitheredSegment(d, w, h, axonStartX, somaY, axonEndX, somaY, 1.0, 0.85, pal);

  for (let i = 0; i < 4; i++) {
    const frac = 0.36 + i * 0.085;
    const mx = w * frac;
    const halfLen = w * 0.03;
    drawDitheredSegment(
      d,
      w,
      h,
      mx - halfLen,
      somaY,
      mx + halfLen,
      somaY,
      2.6,
      0.52 + boostAt(mx, somaY),
      pal
    );
  }

  // Presynaptic terminal boutons
  const boutons = [
    [0.77, 0.30],
    [0.79, 0.50],
    [0.77, 0.70],
  ];
  for (const [bx, by] of boutons) {
    const x1 = bx * w;
    const y1 = by * h;
    drawDitheredSegment(d, w, h, axonEndX, somaY, x1, y1, 1.2, 0.78 + boostAt(x1, y1), pal);
    drawDisk(d, w, h, x1, y1, 2.4, 0.94, pal, true);
  }

  // Neurotransmitter release: vesicles diffusing across the synaptic cleft toward receptors
  for (let b = 0; b < boutons.length; b++) {
    const bx = boutons[b][0] * w;
    const by = boutons[b][1] * h;
    for (let p = 0; p < 7; p++) {
      const seed = hash2(b * 19 + p, 41);
      const drift = (scrollT * 0.9 + seed) % 1;
      const spreadY = (hash2(b * 7 + p, 83) - 0.5) * h * 0.22;
      const px = bx + 4 + drift * (w * 0.095);
      const py = by + spreadY * (0.4 + drift * 0.8);
      const radius = drift < 0.7 ? 1.15 : 0.95;
      drawDisk(d, w, h, px, py, radius, 0.92, pal);
    }
  }

  // Subtle postsynaptic membrane arc with receptor notches on the right
  const postX = w * 0.89;
  const arcSteps = 22;
  let prevX = null;
  let prevY = null;
  for (let s = 0; s <= arcSteps; s++) {
    const u = s / arcSteps;
    const y = (0.24 + u * 0.52) * h;
    const curve = Math.sin(u * Math.PI) * (w * 0.018);
    const x = postX - curve;
    if (prevX !== null) {
      drawDitheredSegment(d, w, h, prevX, prevY, x, y, 1.0, 0.65, pal);
    }
    if (s % 5 === 3) {
      // Postsynaptic receptor site
      drawDisk(d, w, h, x - 1.5, y, 1.6, 0.88, pal);
    }
    prevX = x;
    prevY = y;
  }

  // Pyramidal soma and nucleus
  drawDisk(d, w, h, somaX, somaY, 7.6, 0.3 + boostAt(somaX, somaY), pal);
  drawDisk(d, w, h, somaX, somaY, 5.2, 0.94, pal, true);
  drawDisk(d, w, h, somaX, somaY, 2.1, 1.0, pal);

  ctx.putImageData(out, 0, 0);
}

// Band 2 (ML): Pure symmetric multi-layer artificial neural network.
function drawMLNetwork(ctx, w, h, scrollT, pointer, pal) {
  const out = ctx.createImageData(w, h);
  const d = out.data;

  for (let y = 0; y < h; y++) {
    const fade = Math.sin((y / Math.max(1, h - 1)) * Math.PI);
    const bgDensity = 0.03 * fade;
    for (let x = 0; x < w; x++) {
      setPixel(d, (y * w + x) * 4, bgDensity > bayer(x, y) ? pal.ink : pal.bg);
    }
  }

  const layers = [
    { x: 0.12, ys: [0.24, 0.50, 0.76] },
    { x: 0.31, ys: [0.16, 0.33, 0.50, 0.67, 0.84] },
    { x: 0.50, ys: [0.16, 0.33, 0.50, 0.67, 0.84] },
    { x: 0.69, ys: [0.16, 0.33, 0.50, 0.67, 0.84] },
    { x: 0.88, ys: [0.24, 0.50, 0.76] },
  ];

  const waveX = (0.08 + scrollT * 0.84) * w;

  // Locate closest node to pointer for subtle neighborhood highlight.
  let hotLayer = -1;
  let hotIdx = -1;
  if (pointer) {
    let best = 20;
    for (let l = 0; l < layers.length; l++) {
      for (let i = 0; i < layers[l].ys.length; i++) {
        const dist = Math.hypot(layers[l].x * w - pointer.x, layers[l].ys[i] * h - pointer.y);
        if (dist < best) {
          best = dist;
          hotLayer = l;
          hotIdx = i;
        }
      }
    }
  }

  // Weighted edges between consecutive layers
  for (let l = 0; l < layers.length - 1; l++) {
    const A = layers[l];
    const B = layers[l + 1];
    for (let i = 0; i < A.ys.length; i++) {
      for (let j = 0; j < B.ys.length; j++) {
        const x0 = A.x * w;
        const y0 = A.ys[i] * h;
        const x1 = B.x * w;
        const y1 = B.ys[j] * h;
        const midX = (x0 + x1) * 0.5;
        const pulse = Math.exp(-Math.pow((midX - waveX) / (w * 0.10), 2)) * 0.34;
        const isHot = (l === hotLayer && i === hotIdx) || (l + 1 === hotLayer && j === hotIdx);
        const weight = 0.24 + hash2(i + l * 17, j + 11) * 0.38;
        const density = Math.min(0.98, weight + pulse + (isHot ? 0.45 : 0));
        drawDitheredSegment(d, w, h, x0, y0, x1, y1, isHot ? 1.2 : 0.85, density, pal);
      }
    }
  }

  // Ringed perceptron nodes
  for (let l = 0; l < layers.length; l++) {
    for (let i = 0; i < layers[l].ys.length; i++) {
      const nx = layers[l].x * w;
      const ny = layers[l].ys[i] * h;
      const pulse = Math.exp(-Math.pow((nx - waveX) / (w * 0.08), 2)) * 0.35;
      const isHot = l === hotLayer && i === hotIdx;
      drawDisk(d, w, h, nx, ny, isHot ? 4.8 : 4.0, 0.96, pal, true);
      drawDisk(d, w, h, nx, ny, 1.5, Math.min(1, 0.72 + pulse + (isHot ? 0.3 : 0)), pal);
    }
  }

  ctx.putImageData(out, 0, 0);
}

// 3x5 pixel bitmaps for Watson-Crick nucleotides revealed on DNA hover.
const BASE_GLYPHS = {
  A: [0b010, 0b101, 0b111, 0b101, 0b101],
  T: [0b111, 0b010, 0b010, 0b010, 0b010],
  C: [0b011, 0b100, 0b100, 0b100, 0b011],
  G: [0b011, 0b100, 0b101, 0b101, 0b011],
};
const BASE_PAIRS = [
  ['A', 'T'],
  ['T', 'A'],
  ['C', 'G'],
  ['G', 'C'],
];

function drawBaseGlyph(d, w, h, ch, cx, cy, pal) {
  const rows = BASE_GLYPHS[ch];
  if (!rows) return;
  const x0 = Math.round(cx) - 1;
  const y0 = Math.round(cy) - 2;
  // Clear 1px background halo for crisp readability over the strands.
  for (let dy = -1; dy <= 5; dy++) {
    for (let dx = -1; dx <= 3; dx++) {
      const px = x0 + dx;
      const py = y0 + dy;
      if (px >= 0 && px < w && py >= 0 && py < h) {
        setPixel(d, (py * w + px) * 4, pal.bg);
      }
    }
  }
  for (let r = 0; r < 5; r++) {
    const bits = rows[r];
    for (let c = 0; c < 3; c++) {
      if ((bits >> (2 - c)) & 1) {
        const px = x0 + c;
        const py = y0 + r;
        if (px >= 0 && px < w && py >= 0 && py < h) {
          setPixel(d, (py * w + px) * 4, pal.ink);
        }
      }
    }
  }
}

// Band 3 (Bio): DNA double helix in ordered Bayer pixels; hover reveals complementary A/T/C/G base pairs.
function drawDNA(ctx, w, h, scrollT, pointer, pal) {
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

      const idx = (y * w + x) * 4;
      setPixel(d, idx, density > bayer(x, y) ? pal.ink : pal.bg);
    }
  }

  // Reveal complementary base pairs (A-T, C-G) around the pointer.
  if (pointer && !prefersReducedMotion()) {
    const startX = Math.max(6, Math.floor((pointer.x - 28) / 12) * 12);
    const endX = Math.min(w - 6, Math.ceil((pointer.x + 28) / 12) * 12);
    for (let x = startX; x <= endX; x += 12) {
      if (Math.abs(x - pointer.x) > 28) continue;
      const theta = (x / w) * Math.PI * 6.5 + shift;
      const y1 = cy + Math.sin(theta) * amp;
      const y2 = cy - Math.sin(theta) * amp;
      if (Math.abs(y1 - y2) < 15) continue;

      const pairIdx = Math.floor(hash2(Math.floor(x / 6), 23) * 4);
      const [b1, b2] = BASE_PAIRS[pairIdx];
      const topY = Math.min(y1, y2);
      const botY = Math.max(y1, y2);
      const topBase = y1 <= y2 ? b1 : b2;
      const botBase = y1 <= y2 ? b2 : b1;

      drawBaseGlyph(d, w, h, topBase, x, Math.max(4, topY - 4), pal);
      drawBaseGlyph(d, w, h, botBase, x, Math.min(h - 5, botY + 4), pal);
    }
  }

  ctx.putImageData(out, 0, 0);
}

// Band 4 (ML / Mech Interp): Superposition polytope projecting into sparse SAE features.
function drawSAE(ctx, w, h, scrollT, pointer, pal) {
  const out = ctx.createImageData(w, h);
  const d = out.data;

  for (let y = 0; y < h; y++) {
    const fade = Math.sin((y / Math.max(1, h - 1)) * Math.PI);
    const bgDensity = 0.025 * fade;
    for (let x = 0; x < w; x++) {
      setPixel(d, (y * w + x) * 4, bgDensity > bayer(x, y) ? pal.ink : pal.bg);
    }
  }

  const cx = w * 0.21;
  const cy = h * 0.50;
  const polyR = h * 0.32;
  const numFeatures = 14;

  // Determine active sparse feature indices (scroll-driven + pointer override)
  const activeSet = new Set();
  const baseIdx = Math.floor(scrollT * numFeatures) % numFeatures;
  activeSet.add(baseIdx);
  activeSet.add((baseIdx + 5) % numFeatures);
  activeSet.add((baseIdx + 10) % numFeatures);

  const dictStartX = w * 0.52;
  const dictEndX = w * 0.90;
  const dictStep = (dictEndX - dictStartX) / (numFeatures - 1);

  if (pointer && pointer.x >= dictStartX - 10 && pointer.x <= dictEndX + 10) {
    const nearest = Math.max(
      0,
      Math.min(numFeatures - 1, Math.round((pointer.x - dictStartX) / dictStep))
    );
    activeSet.add(nearest);
  }

  // Left: Superposition bottleneck (overlapping non-orthogonal feature rays inside a unit circle)
  const ringSteps = 36;
  for (let s = 0; s < ringSteps; s++) {
    const a0 = (s / ringSteps) * Math.PI * 2;
    const a1 = ((s + 1) / ringSteps) * Math.PI * 2;
    drawDitheredSegment(
      d,
      w,
      h,
      cx + Math.cos(a0) * polyR,
      cy + Math.sin(a0) * polyR,
      cx + Math.cos(a1) * polyR,
      cy + Math.sin(a1) * polyR,
      0.8,
      0.34,
      pal
    );
  }

  // Draw 7 pairs of crowded non-orthogonal feature vectors in the superposition space
  for (let i = 0; i < numFeatures; i++) {
    const angle = (i / numFeatures) * Math.PI * 2 + scrollT * 0.55;
    const isActive = activeSet.has(i);
    const len = polyR * (isActive ? 0.96 : 0.72);
    const tx = cx + Math.cos(angle) * len;
    const ty = cy + Math.sin(angle) * len;
    drawDitheredSegment(d, w, h, cx, cy, tx, ty, isActive ? 1.4 : 0.85, isActive ? 0.95 : 0.36, pal);
    drawDisk(d, w, h, tx, ty, isActive ? 2.1 : 1.1, isActive ? 0.96 : 0.45, pal);
  }
  drawDisk(d, w, h, cx, cy, 3.2, 0.94, pal, true);

  // Center: SAE encoder projection lines expanding from compressed bottleneck to sparse dictionary
  const funnelLeftX = cx + polyR + w * 0.045;
  const funnelRightX = dictStartX - w * 0.035;
  const baselineY = h * 0.76;

  // Compact bottleneck bar on left of funnel
  drawDitheredSegment(d, w, h, funnelLeftX, h * 0.38, funnelLeftX, h * 0.62, 1.5, 0.78, pal);
  drawDitheredSegment(d, w, h, cx + polyR + 2, cy, funnelLeftX - 2, cy, 1.0, 0.52, pal);

  // Expansion rays into sparse dictionary
  for (let i = 0; i < 6; i++) {
    const y0 = h * (0.40 + (i / 5) * 0.20);
    const y1 = h * (0.22 + (i / 5) * 0.54);
    const active = i % 2 === 0;
    drawDitheredSegment(d, w, h, funnelLeftX + 2, y0, funnelRightX, y1, 0.9, active ? 0.58 : 0.30, pal);
  }

  // Right: Sparse monosemantic feature dictionary (orthogonal slots, few active)
  drawDitheredSegment(d, w, h, dictStartX - 4, baselineY, dictEndX + 4, baselineY, 1.0, 0.55, pal);

  for (let i = 0; i < numFeatures; i++) {
    const fx = dictStartX + i * dictStep;
    const isActive = activeSet.has(i);
    if (isActive) {
      const mag = 0.34 + hash2(i, 19) * 0.22;
      const topY = baselineY - h * mag;
      drawDitheredSegment(d, w, h, fx, baselineY, fx, topY, 2.0, 0.95, pal);
      drawDisk(d, w, h, fx, topY, 2.4, 1.0, pal);
    } else {
      // Latent / near-zero feature tick
      drawDitheredSegment(d, w, h, fx, baselineY, fx, baselineY - 3, 1.0, 0.38, pal);
      drawDisk(d, w, h, fx, h * 0.24, 1.1, 0.22, pal);
    }
  }

  ctx.putImageData(out, 0, 0);
}

// Band 5 (Bio / Basal): Hexagonal molecular lattice dissolving downward into isolated vertices.
function drawLattice(ctx, w, h, scrollT, pointer, pal) {
  const out = ctx.createImageData(w, h);
  const d = out.data;

  // Subtle top-to-bottom ordered Bayer background gradient fading to clean whitespace.
  for (let y = 0; y < h; y++) {
    const yn = y / Math.max(1, h - 1);
    const bgDensity = Math.pow(1 - yn, 2.2) * 0.05;
    for (let x = 0; x < w; x++) {
      setPixel(d, (y * w + x) * 4, bgDensity > bayer(x, y) ? pal.ink : pal.bg);
    }
  }

  const R = 10.5; // hex bond length in logical pixels
  const dx = R * 1.5;
  const dy = R * Math.sqrt(3);
  const cols = Math.ceil(w / dx) + 2;
  const rows = Math.ceil(h / dy) + 2;

  function hexVertices(cx, cy) {
    const verts = [];
    for (let k = 0; k < 6; k++) {
      const a = (k * Math.PI) / 3;
      verts.push([cx + Math.cos(a) * R, cy + Math.sin(a) * R]);
    }
    return verts;
  }

  const marginX = w * 0.06;

  for (let col = 0; col < cols; col++) {
    for (let row = 0; row < rows; row++) {
      const cx = marginX + col * dx;
      const cy = 12 + row * dy + (col % 2 ? dy * 0.5 : 0);
      if (cx < marginX - R || cx > w - marginX + R || cy > h - 4) continue;

      const yn = cy / h;
      const wave = Math.sin(col * 0.55 + scrollT * Math.PI * 2) * 0.08;
      let integrity = Math.max(0, Math.min(1, 1.08 - yn * 1.18 + wave));

      if (pointer) {
        const pd = Math.hypot(cx - pointer.x, cy - pointer.y);
        if (pd < 28) {
          integrity = Math.min(1, integrity + (1 - pd / 28) * 0.65);
        }
      }

      const verts = hexVertices(cx, cy);
      // Draw only edges 0, 1, 2 to avoid duplicating shared hex bonds.
      for (let e = 0; e < 3; e++) {
        const [x0, y0] = verts[e];
        const [x1, y1] = verts[e + 1];
        const edgeHash = hash2(col * 13 + e, row * 29 + 7);
        if (integrity > edgeHash * 0.85) {
          const density = Math.min(0.92, 0.28 + integrity * 0.65);
          drawDitheredSegment(d, w, h, x0, y0, x1, y1, 0.85, density, pal);
        }
      }

      // Draw atomic vertices (persisting slightly deeper than bonds as basal points)
      for (let k = 0; k < 2; k++) {
        const [vx, vy] = verts[k];
        if (vx < marginX - 2 || vx > w - marginX + 2 || vy < 4 || vy > h - 4) continue;
        const vHash = hash2(col * 17 + k, row * 31 + 3);
        if (integrity + 0.16 > vHash) {
          drawDisk(d, w, h, vx, vy, integrity > 0.45 ? 1.65 : 1.15, Math.min(0.96, 0.4 + integrity * 0.6), pal);
        }
      }
    }
  }

  ctx.putImageData(out, 0, 0);
}

const RENDERERS = {
  'bio-neuron': drawBioNeuron,
  'ml-network': drawMLNetwork,
  dna: drawDNA,
  sae: drawSAE,
  lattice: drawLattice,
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
