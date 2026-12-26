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

// Pixel-crisp ordered-dither portrait: 112x112 (4-level) base with small live 224x224 hover lens.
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
  let pointer = null;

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

    const activePointer = pointer && !prefersReducedMotion() ? pointer : null;
    const R_INNER = 11;
    const R_OUTER = 19;

    for (let y = 0; y < FINE; y++) {
      const cy = y >> 1;
      for (let x = 0; x < FINE; x++) {
        let useFine = false;
        if (activePointer) {
          const dist = Math.hypot(x - activePointer.x, y - activePointer.y);
          if (dist <= R_INNER) {
            useFine = true;
          } else if (dist < R_OUTER) {
            const blend = 1 - (dist - R_INNER) / (R_OUTER - R_INNER);
            useFine = blend > bayer(x, y);
          }
        }

        const flat = y * FINE + x;
        const idx = flat * 4;
        if (useFine) {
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
    const rect = canvas.getBoundingClientRect();
    pointer = {
      x: ((e.clientX - rect.left) / rect.width) * FINE,
      y: ((e.clientY - rect.top) / rect.height) * FINE,
    };
    render();
  });

  canvas.addEventListener('pointerleave', () => {
    pointer = null;
    render();
  });

  window.addEventListener('themechange', render);
}

// Band 1: Human biological neural network (interconnected neurons, dendrites, axons, and synapses).
function drawBioNet(ctx, w, h, scrollT, pointer, pal) {
  const out = ctx.createImageData(w, h);
  const d = out.data;

  for (let y = 0; y < h; y++) {
    const fade = Math.sin((y / Math.max(1, h - 1)) * Math.PI);
    const bgDensity = 0.025 * fade;
    for (let x = 0; x < w; x++) {
      setPixel(d, (y * w + x) * 4, bgDensity > bayer(x, y) ? pal.ink : pal.bg);
    }
  }

  const neurons = [
    { x: 0.14, y: 0.32, r: 4.2 },
    { x: 0.17, y: 0.70, r: 4.0 },
    { x: 0.36, y: 0.50, r: 4.8 },
    { x: 0.53, y: 0.25, r: 4.1 },
    { x: 0.56, y: 0.74, r: 4.3 },
    { x: 0.74, y: 0.46, r: 4.7 },
    { x: 0.87, y: 0.66, r: 3.9 },
  ];

  // Directed axonal projections [fromIdx, toIdx]
  const synapses = [
    [0, 2], [0, 3],
    [1, 2], [1, 4],
    [2, 3], [2, 4], [2, 5],
    [3, 5],
    [4, 5], [4, 6],
    [5, 6],
  ];

  const waveX = (0.10 + scrollT * 0.80) * w;

  let hotIdx = -1;
  if (pointer) {
    let best = 24;
    for (let i = 0; i < neurons.length; i++) {
      const dist = Math.hypot(neurons[i].x * w - pointer.x, neurons[i].y * h - pointer.y);
      if (dist < best) {
        best = dist;
        hotIdx = i;
      }
    }
  }

  // Draw branching dendrites around each soma
  for (let i = 0; i < neurons.length; i++) {
    const nx = neurons[i].x * w;
    const ny = neurons[i].y * h;
    const hot = i === hotIdx ? 0.3 : 0;
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2 + hash2(i, k * 7) * 0.9;
      const len = 8 + hash2(i * 11, k) * 6;
      const mx = nx + Math.cos(a) * len;
      const my = ny + Math.sin(a) * len;
      drawDitheredSegment(d, w, h, nx, ny, mx, my, 0.9, 0.54 + hot, pal);
      // Secondary fine dendritic fork
      for (const fork of [-0.45, 0.45]) {
        const fx = mx + Math.cos(a + fork) * (len * 0.55);
        const fy = my + Math.sin(a + fork) * (len * 0.55);
        drawDitheredSegment(d, w, h, mx, my, fx, fy, 0.7, 0.36 + hot, pal);
      }
    }
  }

  // Draw slightly curved axonal pathways and synaptic boutons
  for (let s = 0; s < synapses.length; s++) {
    const [a, b] = synapses[s];
    const x0 = neurons[a].x * w;
    const y0 = neurons[a].y * h;
    const x1 = neurons[b].x * w;
    const y1 = neurons[b].y * h;
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dist = Math.max(1, Math.hypot(dx, dy));
    const bow = ((s % 2 === 0 ? 1 : -1) * 5.5) / dist;
    const cx = (x0 + x1) * 0.5 - dy * bow;
    const cy = (y0 + y1) * 0.5 + dx * bow;

    const midX = (x0 + x1) * 0.5;
    const pulse = Math.exp(-Math.pow((midX - waveX) / (w * 0.09), 2)) * 0.42;
    const isHot = a === hotIdx || b === hotIdx;
    const density = Math.min(0.98, 0.46 + pulse + (isHot ? 0.38 : 0));

    // Quadratic bezier polyline for organic axonal curvature
    const segs = 10;
    let px = x0;
    let py = y0;
    for (let tStep = 1; tStep <= segs; tStep++) {
      const t = tStep / segs;
      const inv = 1 - t;
      const qx = inv * inv * x0 + 2 * inv * t * cx + t * t * x1;
      const qy = inv * inv * y0 + 2 * inv * t * cy + t * t * y1;
      drawDitheredSegment(d, w, h, px, py, qx, qy, isHot ? 1.15 : 0.9, density, pal);
      px = qx;
      py = qy;
    }

    // Synaptic bouton right before target soma
    const bt = 0.84;
    const binv = 1 - bt;
    const bx = binv * binv * x0 + 2 * binv * bt * cx + bt * bt * x1;
    const by = binv * binv * y0 + 2 * binv * bt * cy + bt * bt * y1;
    drawDisk(d, w, h, bx, by, 1.8, 0.9, pal);

    // Traveling action-potential spark along active axon
    const pt = (scrollT * 1.3 + s * 0.19) % 1;
    const pinv = 1 - pt;
    const sx = pinv * pinv * x0 + 2 * pinv * pt * cx + pt * pt * x1;
    const sy = pinv * pinv * y0 + 2 * pinv * pt * cy + pt * pt * y1;
    drawDisk(d, w, h, sx, sy, 1.5, 0.98, pal);
  }

  // Draw somas and nuclei on top
  for (let i = 0; i < neurons.length; i++) {
    const nx = neurons[i].x * w;
    const ny = neurons[i].y * h;
    const pulse = Math.exp(-Math.pow((nx - waveX) / (w * 0.08), 2)) * 0.35;
    const isHot = i === hotIdx;
    drawDisk(d, w, h, nx, ny, neurons[i].r + 2.2, 0.24 + pulse + (isHot ? 0.3 : 0), pal);
    drawDisk(d, w, h, nx, ny, neurons[i].r, 0.96, pal, true);
    drawDisk(d, w, h, nx, ny, 1.7, 1.0, pal);
  }

  ctx.putImageData(out, 0, 0);
}

// Band 2: Small molecules binding to transmembrane receptors in a phospholipid bilayer.
function drawReceptorBinding(ctx, w, h, scrollT, pointer, pal) {
  const out = ctx.createImageData(w, h);
  const d = out.data;

  for (let y = 0; y < h; y++) {
    const fade = Math.sin((y / Math.max(1, h - 1)) * Math.PI);
    const bgDensity = 0.02 * fade;
    for (let x = 0; x < w; x++) {
      setPixel(d, (y * w + x) * 4, bgDensity > bayer(x, y) ? pal.ink : pal.bg);
    }
  }

  const topHeadY = h * 0.45;
  const botHeadY = h * 0.77;
  const midY = (topHeadY + botHeadY) * 0.5;
  const receptors = [
    { x: w * 0.30, halfW: 15, kind: 'gpcr' },
    { x: w * 0.70, halfW: 13, kind: 'channel' },
  ];

  function inReceptor(x) {
    return receptors.some((r) => Math.abs(x - r.x) < r.halfW);
  }

  // Helper to draw a crisp small-molecule ligand (aromatic ring + side chain)
  function drawLigand(cx, cy, scale, angle, atoms, bonds) {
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
      if (order === 2) {
        const dx = p1.x - p0.x;
        const dy = p1.y - p0.y;
        const len = Math.max(1, Math.hypot(dx, dy));
        const nx = (-dy / len) * 1.0;
        const ny = (dx / len) * 1.0;
        drawDitheredSegment(d, w, h, p0.x + nx, p0.y + ny, p1.x + nx, p1.y + ny, 0.8, 0.9, pal);
        drawDitheredSegment(d, w, h, p0.x - nx, p0.y - ny, p1.x - nx, p1.y - ny, 0.8, 0.72, pal);
      } else {
        drawDitheredSegment(d, w, h, p0.x, p0.y, p1.x, p1.y, 0.9, 0.88, pal);
      }
    }
    for (const p of pts) {
      drawDisk(d, w, h, p.x, p.y, p.hetero ? 1.8 : 1.15, 0.96, pal, p.hetero);
    }
  }

  // Phospholipid bilayer: hydrophilic headgroups + wavy dual hydrophobic tails
  const lipidStep = 6.5;
  for (let x = 8; x < w - 8; x += lipidStep) {
    if (inReceptor(x)) continue;
    const ripple = Math.sin(x * 0.06 + scrollT * Math.PI * 2) * 1.0;
    const yTop = topHeadY + ripple;
    const yBot = botHeadY + ripple;

    drawDisk(d, w, h, x, yTop, 2.1, 0.9, pal, true);
    drawDitheredSegment(d, w, h, x - 0.9, yTop + 2.1, x - 1.3, midY - 1.4, 0.75, 0.5, pal);
    drawDitheredSegment(d, w, h, x + 0.9, yTop + 2.1, x + 1.3, midY - 1.4, 0.75, 0.5, pal);

    drawDisk(d, w, h, x, yBot, 2.1, 0.9, pal, true);
    drawDitheredSegment(d, w, h, x - 0.9, yBot - 2.1, x - 1.3, midY + 1.4, 0.75, 0.5, pal);
    drawDitheredSegment(d, w, h, x + 0.9, yBot - 2.1, x + 1.3, midY + 1.4, 0.75, 0.5, pal);
  }

  // Small-molecule ligands in the extracellular space, docking into receptors on scroll
  const s = h * 0.082;
  const dockPhase = Math.sin(scrollT * Math.PI);
  const rot = (scrollT - 0.5) * 0.28;

  // Dopamine-like catecholamine docking into left 7-TM GPCR binding pocket
  const dopaAtoms = [
    [-1.0, -0.58], [0.0, -1.15], [1.0, -0.58], [1.0, 0.58], [0.0, 1.15], [-1.0, 0.58],
    [-1.85, -1.05, true], [-1.85, 1.05, true],
    [1.95, 0.0], [2.75, -0.5, true],
  ];
  const dopaBonds = [
    [0, 1, 2], [1, 2, 1], [2, 3, 2], [3, 4, 1], [4, 5, 2], [5, 0, 1],
    [0, 6, 1], [5, 7, 1], [2, 8, 1], [8, 9, 1],
  ];
  drawLigand(w * 0.30, h * (0.17 + dockPhase * 0.14), s, rot, dopaAtoms, dopaBonds);

  // Free indole/serotonin-like molecule diffusing in extracellular space at center
  const indAtoms = [
    [-1.2, -0.55], [-0.25, -1.1], [0.7, -0.55], [0.7, 0.55], [-0.25, 1.1], [-1.2, 0.55],
    [1.7, -0.85], [2.3, 0.0], [1.7, 0.85, true],
    [-2.05, -1.0, true],
  ];
  const indBonds = [
    [0, 1, 2], [1, 2, 1], [2, 3, 2], [3, 4, 1], [4, 5, 2], [5, 0, 1],
    [2, 6, 1], [6, 7, 2], [7, 8, 1], [8, 3, 1], [0, 9, 1],
  ];
  drawLigand(w * 0.50, h * (0.19 - dockPhase * 0.04), s * 0.95, -rot * 0.9, indAtoms, indBonds);

  // Small ring ligand binding to right gated ion channel
  const ringAtoms = [
    [-0.95, -0.55], [0.0, -1.1], [0.95, -0.55], [0.95, 0.55], [0.0, 1.1, true], [-0.95, 0.55],
    [0.0, -2.0, true], [1.85, 0.95, true],
  ];
  const ringBonds = [
    [0, 1, 2], [1, 2, 1], [2, 3, 2], [3, 4, 1], [4, 5, 1], [5, 0, 1],
    [1, 6, 2], [3, 7, 1],
  ];
  drawLigand(w * 0.70, h * (0.18 + dockPhase * 0.13), s * 0.92, rot * 0.6, ringAtoms, ringBonds);

  // Embedded transmembrane receptors + intracellular signaling
  for (let idx = 0; idx < receptors.length; idx++) {
    const rec = receptors[idx];
    const active =
      pointer && Math.hypot(pointer.x - rec.x, pointer.y - midY) < 28 ? 0.3 : 0;

    if (rec.kind === 'gpcr') {
      const helices = [-11, -7.2, -3.6, 0, 3.6, 7.2, 11];
      for (let i = 0; i < helices.length; i++) {
        const hx = rec.x + helices[i];
        drawDitheredSegment(d, w, h, hx, topHeadY - 3, hx, botHeadY + 3, 1.4, 0.78 + active, pal);
        if (i < helices.length - 1) {
          const nx = rec.x + helices[i + 1];
          const ly = i % 2 === 0 ? topHeadY - 6 : botHeadY + 6;
          drawDitheredSegment(d, w, h, hx, i % 2 === 0 ? topHeadY - 3 : botHeadY + 3, (hx + nx) * 0.5, ly, 0.85, 0.65, pal);
          drawDitheredSegment(d, w, h, (hx + nx) * 0.5, ly, nx, i % 2 === 0 ? topHeadY - 3 : botHeadY + 3, 0.85, 0.65, pal);
        }
      }
      // Intracellular G-protein signaling dots
      const sigY = Math.min(h - 4, botHeadY + 10 + dockPhase * 5);
      drawDisk(d, w, h, rec.x - 5, sigY, 1.4, 0.78, pal);
      drawDisk(d, w, h, rec.x + 5, sigY, 1.4, 0.78, pal);
    } else {
      const gap = 3.8 + dockPhase * 2.0;
      for (const side of [-1, 1]) {
        const bx = rec.x + side * (gap + 3.0);
        drawDitheredSegment(d, w, h, bx, topHeadY - 4, bx, botHeadY + 4, 2.7, 0.84 + active, pal);
      }
      for (let p = 0; p < 3; p++) {
        const u = (scrollT * 1.1 + p * 0.33) % 1;
        const iy = topHeadY + u * (h - topHeadY - 3);
        drawDisk(d, w, h, rec.x, iy, 1.35, 0.94, pal);
      }
    }
  }

  ctx.putImageData(out, 0, 0);
}

// Band 3 (Bio): DNA double helix in ordered Bayer pixels.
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

// Band 4: Clean symmetric 5-layer artificial neural network.
function drawMLNetwork(ctx, w, h, scrollT, pointer, pal) {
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
    { x: 0.12, ys: [0.24, 0.50, 0.76] },
    { x: 0.31, ys: [0.16, 0.33, 0.50, 0.67, 0.84] },
    { x: 0.50, ys: [0.16, 0.33, 0.50, 0.67, 0.84] },
    { x: 0.69, ys: [0.16, 0.33, 0.50, 0.67, 0.84] },
    { x: 0.88, ys: [0.24, 0.50, 0.76] },
  ];

  const waveX = (0.08 + scrollT * 0.84) * w;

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
        const pulse = Math.exp(-Math.pow((midX - waveX) / (w * 0.10), 2)) * 0.34;
        const isHot = (l === hotLayer && i === hotIdx) || (l + 1 === hotLayer && j === hotIdx);
        const weight = 0.24 + hash2(i + l * 17, j + 11) * 0.38;
        const density = Math.min(0.98, weight + pulse + (isHot ? 0.45 : 0));
        drawDitheredSegment(d, w, h, x0, y0, x1, y1, isHot ? 1.2 : 0.85, density, pal);
      }
    }
  }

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
  'bio-net': drawBioNet,
  'receptor-binding': drawReceptorBinding,
  dna: drawDNA,
  'ml-network': drawMLNetwork,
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
