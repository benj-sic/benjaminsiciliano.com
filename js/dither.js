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

function drawArrowChevron(d, w, h, cx, cy, dir, pal) {
  // 3x5 crisp pixel chevron pointing right (dir=+1) or left (dir=-1).
  const x = Math.round(cx);
  const y = Math.round(cy);
  const pts = [
    [-dir, -2],
    [0, -1],
    [dir, 0],
    [0, 1],
    [-dir, 2],
  ];
  for (const [dx, dy] of pts) {
    const px = x + dx;
    const py = y + dy;
    if (px >= 0 && px < w && py >= 0 && py < h) {
      setPixel(d, (py * w + px) * 4, pal.ink);
    }
  }
}

// Band 1: Small molecules (dopamine, serotonin/indole, purine scaffold) in crisp skeletal pixels.
function drawMolecules(ctx, w, h, scrollT, pointer, pal) {
  const out = ctx.createImageData(w, h);
  const d = out.data;

  for (let y = 0; y < h; y++) {
    const fade = Math.sin((y / Math.max(1, h - 1)) * Math.PI);
    const bgDensity = 0.025 * fade;
    for (let x = 0; x < w; x++) {
      setPixel(d, (y * w + x) * 4, bgDensity > bayer(x, y) ? pal.ink : pal.bg);
    }
  }

  function drawScaffold(cx, cy, scale, angle, atoms, bonds) {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const pts = atoms.map(([ax, ay, hetero]) => ({
      x: cx + (ax * cos - ay * sin) * scale,
      y: cy + (ax * sin + ay * cos) * scale,
      hetero: Boolean(hetero),
    }));

    for (const [i, j, order] of bonds) {
      const p0 = pts[i];
      const p1 = pts[j];
      const midX = (p0.x + p1.x) * 0.5;
      const midY = (p0.y + p1.y) * 0.5;
      let boost = 0;
      if (pointer) {
        const pd = Math.hypot(midX - pointer.x, midY - pointer.y);
        if (pd < 24) boost = (1 - pd / 24) * 0.35;
      }
      if (order === 2) {
        const dx = p1.x - p0.x;
        const dy = p1.y - p0.y;
        const len = Math.max(1, Math.hypot(dx, dy));
        const nx = (-dy / len) * 1.3;
        const ny = (dx / len) * 1.3;
        drawDitheredSegment(d, w, h, p0.x + nx, p0.y + ny, p1.x + nx, p1.y + ny, 0.9, 0.84 + boost, pal);
        drawDitheredSegment(d, w, h, p0.x - nx, p0.y - ny, p1.x - nx, p1.y - ny, 0.9, 0.68 + boost, pal);
      } else {
        drawDitheredSegment(d, w, h, p0.x, p0.y, p1.x, p1.y, 1.05, 0.82 + boost, pal);
      }
    }

    for (const p of pts) {
      let r = p.hetero ? 2.4 : 1.45;
      if (pointer && Math.hypot(p.x - pointer.x, p.y - pointer.y) < 18) {
        r += 0.7;
      }
      drawDisk(d, w, h, p.x, p.y, r, 0.95, pal, p.hetero);
    }
  }

  const s = h * 0.145;
  const rot = (scrollT - 0.5) * 0.26;
  const bob = Math.sin(scrollT * Math.PI * 2) * 2.2;

  // 1. Dopamine (catechol ring + ethylamine tail)
  const dopaAtoms = [
    [-1.0, -0.58], [0.0, -1.15], [1.0, -0.58], [1.0, 0.58], [0.0, 1.15], [-1.0, 0.58],
    [-1.95, -1.12, true], [-1.95, 1.12, true], // two -OH groups
    [2.0, -0.05], [2.95, -0.62], [3.85, -0.08, true], // ethylamine -NH2
  ];
  const dopaBonds = [
    [0, 1, 2], [1, 2, 1], [2, 3, 2], [3, 4, 1], [4, 5, 2], [5, 0, 1],
    [0, 6, 1], [5, 7, 1], [2, 8, 1], [8, 9, 1], [9, 10, 1],
  ];
  drawScaffold(w * 0.18, h * 0.50 + bob, s, rot, dopaAtoms, dopaBonds);

  // 2. Serotonin (indole 6+5 fused bicyclic ring + 5-OH + ethylamine tail)
  const seroAtoms = [
    [-1.4, -0.58], [-0.4, -1.15], [0.6, -0.58], [0.6, 0.58], [-0.4, 1.15], [-1.4, 0.58],
    [1.68, -0.92], [2.32, 0.0], [1.68, 0.92, true], // pyrrole ring with NH
    [-2.35, -1.10, true], // 5-OH
    [2.15, -1.85], [3.15, -1.65], [3.85, -0.90, true], // ethylamine side chain
  ];
  const seroBonds = [
    [0, 1, 2], [1, 2, 1], [2, 3, 2], [3, 4, 1], [4, 5, 2], [5, 0, 1],
    [2, 6, 1], [6, 7, 2], [7, 8, 1], [8, 3, 1],
    [0, 9, 1], [6, 10, 1], [10, 11, 1], [11, 12, 1],
  ];
  drawScaffold(w * 0.50, h * 0.52 - bob, s * 0.96, -rot * 0.85, seroAtoms, seroBonds);

  // 3. Purine / xanthine-like fused heterocycle with carbonyls
  const purAtoms = [
    [-1.1, -0.62, true], [0.0, -1.18], [1.05, -0.58], [1.05, 0.58], [0.0, 1.18, true], [-1.1, 0.62],
    [2.12, -0.90, true], [2.75, 0.0], [2.12, 0.90, true],
    [0.0, -2.18, true], [-2.05, 1.15, true], // two =O carbonyls
  ];
  const purBonds = [
    [0, 1, 1], [1, 2, 1], [2, 3, 2], [3, 4, 1], [4, 5, 1], [5, 0, 1],
    [2, 6, 1], [6, 7, 2], [7, 8, 1], [8, 3, 1],
    [1, 9, 2], [5, 10, 2],
  ];
  drawScaffold(w * 0.81, h * 0.52 + bob * 0.8, s * 0.95, rot * 0.7, purAtoms, purBonds);

  ctx.putImageData(out, 0, 0);
}

// Band 2: Transmembrane receptors embedded in a phospholipid bilayer with ligand docking.
function drawBilayer(ctx, w, h, scrollT, pointer, pal) {
  const out = ctx.createImageData(w, h);
  const d = out.data;

  for (let y = 0; y < h; y++) {
    const fade = Math.sin((y / Math.max(1, h - 1)) * Math.PI);
    const bgDensity = 0.02 * fade;
    for (let x = 0; x < w; x++) {
      setPixel(d, (y * w + x) * 4, bgDensity > bayer(x, y) ? pal.ink : pal.bg);
    }
  }

  const topHeadY = h * 0.34;
  const botHeadY = h * 0.66;
  const midY = h * 0.50;
  const receptors = [
    { x: w * 0.30, halfW: 15, kind: 'gpcr' },
    { x: w * 0.70, halfW: 13, kind: 'channel' },
  ];

  function inReceptor(x) {
    return receptors.some((r) => Math.abs(x - r.x) < r.halfW);
  }

  // Phospholipid bilayer: hydrophilic headgroups + wavy dual hydrophobic tails
  const lipidStep = 6.5;
  for (let x = 8; x < w - 8; x += lipidStep) {
    if (inReceptor(x)) continue;
    const ripple = Math.sin(x * 0.06 + scrollT * Math.PI * 2) * 1.1;
    const yTop = topHeadY + ripple;
    const yBot = botHeadY + ripple;

    // Outer leaflet head + two tails pointing down
    drawDisk(d, w, h, x, yTop, 2.2, 0.92, pal, true);
    drawDitheredSegment(d, w, h, x - 0.9, yTop + 2.2, x - 1.3, midY - 1.5, 0.8, 0.52, pal);
    drawDitheredSegment(d, w, h, x + 0.9, yTop + 2.2, x + 1.3, midY - 1.5, 0.8, 0.52, pal);

    // Inner leaflet head + two tails pointing up
    drawDisk(d, w, h, x, yBot, 2.2, 0.92, pal, true);
    drawDitheredSegment(d, w, h, x - 0.9, yBot - 2.2, x - 1.3, midY + 1.5, 0.8, 0.52, pal);
    drawDitheredSegment(d, w, h, x + 0.9, yBot - 2.2, x + 1.3, midY + 1.5, 0.8, 0.52, pal);
  }

  // Embedded transmembrane receptors + docking ligands
  for (let idx = 0; idx < receptors.length; idx++) {
    const rec = receptors[idx];
    const active =
      pointer && Math.hypot(pointer.x - rec.x, pointer.y - midY) < 28 ? 0.3 : 0;

    if (rec.kind === 'gpcr') {
      // 7-transmembrane helical bundle with extracellular & intracellular loops
      const helices = [-11, -7.2, -3.6, 0, 3.6, 7.2, 11];
      for (let i = 0; i < helices.length; i++) {
        const hx = rec.x + helices[i];
        drawDitheredSegment(
          d,
          w,
          h,
          hx,
          topHeadY - 4,
          hx,
          botHeadY + 4,
          1.45,
          0.78 + active,
          pal
        );
        if (i < helices.length - 1) {
          const nx = rec.x + helices[i + 1];
          const ly = i % 2 === 0 ? topHeadY - 7 : botHeadY + 7;
          drawDitheredSegment(d, w, h, hx, i % 2 === 0 ? topHeadY - 4 : botHeadY + 4, (hx + nx) * 0.5, ly, 0.9, 0.65, pal);
          drawDitheredSegment(d, w, h, (hx + nx) * 0.5, ly, nx, i % 2 === 0 ? topHeadY - 4 : botHeadY + 4, 0.9, 0.65, pal);
        }
      }
      // Extracellular ligand docking into pocket
      const dockY = h * (0.11 + Math.sin(scrollT * Math.PI) * 0.13);
      drawDisk(d, w, h, rec.x, dockY, 2.5, 0.98, pal);
      // Intracellular G-protein signaling ripples
      const sigY = botHeadY + 11 + (scrollT * 6);
      drawDisk(d, w, h, rec.x - 5, Math.min(h - 4, sigY), 1.4, 0.72, pal);
      drawDisk(d, w, h, rec.x + 5, Math.min(h - 4, sigY + 1), 1.4, 0.72, pal);
    } else {
      // Gated ion channel (two transmembrane barrels flanking a central pore)
      const gap = 4.2 + Math.sin(scrollT * Math.PI) * 1.8;
      for (const side of [-1, 1]) {
        const bx = rec.x + side * (gap + 3.2);
        drawDitheredSegment(d, w, h, bx, topHeadY - 5, bx, botHeadY + 5, 2.8, 0.84 + active, pal);
      }
      // Ions passing through the central pore
      for (let p = 0; p < 4; p++) {
        const u = (scrollT * 1.1 + p * 0.25) % 1;
        const iy = h * (0.12 + u * 0.76);
        drawDisk(d, w, h, rec.x, iy, 1.45, 0.95, pal);
      }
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

// Band 4: Neural network forward pass (left -> right) and backpropagation (right -> left).
function drawNNBackprop(ctx, w, h, scrollT, pointer, pal) {
  const out = ctx.createImageData(w, h);
  const d = out.data;

  for (let y = 0; y < h; y++) {
    const fade = Math.sin((y / Math.max(1, h - 1)) * Math.PI);
    const bgDensity = 0.025 * fade;
    for (let x = 0; x < w; x++) {
      setPixel(d, (y * w + x) * 4, bgDensity > bayer(x, y) ? pal.ink : pal.bg);
    }
  }

  const layers = [
    { x: 0.12, ys: [0.26, 0.50, 0.74] },
    { x: 0.31, ys: [0.18, 0.39, 0.61, 0.82] },
    { x: 0.50, ys: [0.18, 0.39, 0.61, 0.82] },
    { x: 0.69, ys: [0.18, 0.39, 0.61, 0.82] },
    { x: 0.88, ys: [0.26, 0.50, 0.74] },
  ];

  // Forward pass sweeps left -> right; backprop gradient sweeps right -> left.
  const fwdX = (0.10 + scrollT * 0.80) * w;
  const bwdX = (0.90 - scrollT * 0.80) * w;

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
        const fwdPulse = Math.exp(-Math.pow((midX - fwdX) / (w * 0.09), 2)) * 0.42;
        const bwdPulse = Math.exp(-Math.pow((midX - bwdX) / (w * 0.09), 2)) * 0.38;
        const isHot = (l === hotLayer && i === hotIdx) || (l + 1 === hotLayer && j === hotIdx);
        const weight = 0.22 + hash2(i + l * 17, j + 11) * 0.32;
        const density = Math.min(0.98, weight + Math.max(fwdPulse, bwdPulse) + (isHot ? 0.45 : 0));
        drawDitheredSegment(d, w, h, x0, y0, x1, y1, isHot ? 1.2 : 0.85, density, pal);
      }
    }
  }

  // Directional forward (top track, ->) and backprop (bottom track, <-) flow rails with chevrons
  const topTrackY = h * 0.08;
  const botTrackY = h * 0.92;
  drawDitheredSegment(d, w, h, w * 0.14, topTrackY, w * 0.86, topTrackY, 0.8, 0.42, pal);
  drawDitheredSegment(d, w, h, w * 0.14, botTrackY, w * 0.86, botTrackY, 0.8, 0.42, pal);
  for (let k = 0; k < 4; k++) {
    const fx = w * (0.16 + ((scrollT + k * 0.25) % 1) * 0.68);
    const bx = w * (0.84 - ((scrollT + k * 0.25) % 1) * 0.68);
    drawArrowChevron(d, w, h, fx, topTrackY, 1, pal);
    drawArrowChevron(d, w, h, bx, botTrackY, -1, pal);
  }

  // Nodes with pulsing forward/gradient rings
  for (let l = 0; l < layers.length; l++) {
    for (let i = 0; i < layers[l].ys.length; i++) {
      const nx = layers[l].x * w;
      const ny = layers[l].ys[i] * h;
      const fwd = Math.exp(-Math.pow((nx - fwdX) / (w * 0.08), 2));
      const bwd = Math.exp(-Math.pow((nx - bwdX) / (w * 0.08), 2));
      const isHot = l === hotLayer && i === hotIdx;
      if (bwd > 0.45 || isHot) {
        drawDisk(d, w, h, nx, ny, 5.8, 0.35 + bwd * 0.35, pal, true);
      }
      drawDisk(d, w, h, nx, ny, isHot ? 4.4 : 3.8, 0.96, pal, true);
      drawDisk(d, w, h, nx, ny, 1.5, Math.min(1, 0.65 + fwd * 0.35), pal);
    }
  }

  ctx.putImageData(out, 0, 0);
}

// Band 5: GPU die package and 45-degree mitred PCB circuit traces.
function drawPCB(ctx, w, h, scrollT, pointer, pal) {
  const out = ctx.createImageData(w, h);
  const d = out.data;

  for (let y = 0; y < h; y++) {
    const fade = Math.sin((y / Math.max(1, h - 1)) * Math.PI);
    const bgDensity = 0.025 * fade;
    for (let x = 0; x < w; x++) {
      setPixel(d, (y * w + x) * 4, bgDensity > bayer(x, y) ? pal.ink : pal.bg);
    }
  }

  const cx = w * 0.50;
  const cy = h * 0.50;
  const dieHalf = Math.min(h * 0.30, 22);

  // Outer silicon package outline + inner compute-core grid
  const xL = Math.round(cx - dieHalf);
  const xR = Math.round(cx + dieHalf);
  const yT = Math.round(cy - dieHalf);
  const yB = Math.round(cy + dieHalf);

  drawDitheredSegment(d, w, h, xL, yT, xR, yT, 1.1, 0.95, pal);
  drawDitheredSegment(d, w, h, xL, yB, xR, yB, 1.1, 0.95, pal);
  drawDitheredSegment(d, w, h, xL, yT, xL, yB, 1.1, 0.95, pal);
  drawDitheredSegment(d, w, h, xR, yT, xR, yB, 1.1, 0.95, pal);

  // 4x4 streaming-multiprocessor tile grid inside the GPU die
  const innerPad = 4;
  const gridSpan = (dieHalf - innerPad) * 2;
  const cell = gridSpan / 4;
  for (let gy = 0; gy < 4; gy++) {
    for (let gx = 0; gx < 4; gx++) {
      const tx0 = Math.round(xL + innerPad + gx * cell + 1);
      const ty0 = Math.round(yT + innerPad + gy * cell + 1);
      const tx1 = Math.round(xL + innerPad + (gx + 1) * cell - 1);
      const ty1 = Math.round(yT + innerPad + (gy + 1) * cell - 1);
      const act = 0.32 + 0.45 * Math.abs(Math.sin(scrollT * Math.PI * 2 + gx * 0.9 + gy * 1.3));
      for (let py = ty0; py <= ty1; py++) {
        for (let px = tx0; px <= tx1; px++) {
          if (px >= 0 && px < w && py >= 0 && py < h) {
            if (act > bayer(px, py)) {
              setPixel(d, (py * w + px) * 4, pal.ink);
            }
          }
        }
      }
    }
  }

  // Orthogonal + 45-degree mitred PCB traces radiating left and right from die pins
  const pinCount = 7;
  for (const side of [-1, 1]) {
    for (let p = 0; p < pinCount; p++) {
      const u = p / (pinCount - 1) - 0.5; // -0.5 .. +0.5
      const pinX = side < 0 ? xL - 1 : xR + 1;
      const pinY = cy + u * (dieHalf * 1.65);

      // Lead out horizontally, bend 45 degrees, then run to edge via pad
      const leg1 = 14 + Math.abs(p - 3) * 7;
      const bendX = pinX + side * leg1;
      const spreadY = u * (h * 0.78);
      const targetY = Math.max(6, Math.min(h - 6, cy + spreadY));
      const diagDx = Math.abs(targetY - pinY);
      const diagX = bendX + side * diagDx;
      const endX = side < 0 ? Math.max(10, w * 0.08 + (p % 2) * 14) : Math.min(w - 10, w * 0.92 - (p % 2) * 14);

      const segs = [
        [pinX, pinY, bendX, pinY],
        [bendX, pinY, diagX, targetY],
        [diagX, targetY, endX, targetY],
      ];

      let boost = 0;
      if (pointer) {
        const pd = Math.hypot(pointer.x - (bendX + endX) * 0.5, pointer.y - targetY);
        if (pd < 24) boost = 0.35;
      }

      for (const [sx0, sy0, sx1, sy1] of segs) {
        drawDitheredSegment(d, w, h, sx0, sy0, sx1, sy1, 0.9, 0.64 + boost, pal);
      }

      // Pin stub on die edge + crisp via ring at trace terminus
      drawDisk(d, w, h, pinX, pinY, 1.3, 0.95, pal);
      drawDisk(d, w, h, endX, targetY, 2.6, 0.94, pal, true);

      // Scroll-driven clock/data pulse traveling along the horizontal trace
      const tPulse = (scrollT * 1.4 + p * 0.17) % 1;
      const px = diagX + (endX - diagX) * tPulse;
      if ((side < 0 && px <= diagX && px >= endX) || (side > 0 && px >= diagX && px <= endX)) {
        drawDisk(d, w, h, px, targetY, 1.6, 1.0, pal);
      }
    }
  }

  // Top & bottom short memory bus traces + vias
  for (const vSide of [-1, 1]) {
    for (let i = -2; i <= 2; i++) {
      const px = cx + i * 7;
      const py0 = vSide < 0 ? yT - 1 : yB + 1;
      const py1 = vSide < 0 ? 5 : h - 5;
      drawDitheredSegment(d, w, h, px, py0, px, py1, 0.85, 0.58, pal);
      drawDisk(d, w, h, px, py1, 1.8, 0.9, pal, true);
    }
  }

  ctx.putImageData(out, 0, 0);
}

const RENDERERS = {
  molecules: drawMolecules,
  bilayer: drawBilayer,
  dna: drawDNA,
  'nn-backprop': drawNNBackprop,
  pcb: drawPCB,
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
