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

// Pixel-crisp ordered-dither portrait: uniform 112x112 resolution with a small pixelated dither-density hover patch.
export function initPortrait() {
  const img = document.getElementById('portrait-img');
  const canvas = document.getElementById('portrait-canvas');
  if (!img || !canvas) return;

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const GRID = 112;
  canvas.width = GRID;
  canvas.height = GRID;

  let lumaMap = null;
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
    if (!lumaMap) return;
    const pal = readPalette();
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    const out = ctx.createImageData(GRID, GRID);
    const d = out.data;

    const ramp4 = [0, 1 / 3, 2 / 3, 1].map((t) => lerpRgb(pal.bg, pal.ink, t));

    const activePointer = pointer && !prefersReducedMotion() ? pointer : null;
    const PATCH_R = 8;
    const CENTER = (GRID - 1) * 0.5;
    const HALF_BOX = 51.5;
    const CORNER_R = 14;

    for (let y = 0; y < GRID; y++) {
      for (let x = 0; x < GRID; x++) {
        const flat = y * GRID + x;
        const idx = flat * 4;

        // Mostly-square rounded frame with lightly Bayer-dithered corners and edges
        const qx = Math.abs(x - CENTER) - (HALF_BOX - CORNER_R);
        const qy = Math.abs(y - CENTER) - (HALF_BOX - CORNER_R);
        const sdf = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - CORNER_R;
        if (sdf > -4.5) {
          const edgeKeep = Math.max(0, Math.min(1, (3.0 - sdf) / 7.5));
          if (edgeKeep <= bayer4(x, y)) {
            setPixel(d, idx, pal.bg);
            continue;
          }
        }

        let inHover = false;
        if (activePointer) {
          // Blocky, Bayer-dithered pixel patch (not a smooth circle)
          const dx = Math.abs(x - activePointer.x);
          const dy = Math.abs(y - activePointer.y);
          const metric = Math.max(dx, dy, (dx + dy) * 0.65);
          if (metric < PATCH_R) {
            const falloff = 1 - metric / PATCH_R;
            inHover = falloff * 1.35 > bayer4(x, y);
          }
        }

        const luma = lumaMap[flat];
        const density = isDark ? luma : 1 - luma;

        if (inHover) {
          // Shift dither density to crisp high-contrast 1-bit Bayer8 at the same 112x112 pixel size
          const dense = Math.max(0, Math.min(1, (density - 0.5) * 1.22 + 0.5));
          setPixel(d, idx, dense > bayer(x, y) ? pal.ink : pal.bg);
        } else {
          const scaled = density * 3;
          const lo = Math.min(3, Math.floor(scaled));
          const picked = scaled - lo > bayer4(x, y) && lo < 3 ? lo + 1 : lo;
          setPixel(d, idx, ramp4[picked]);
        }
      }
    }
    ctx.putImageData(out, 0, 0);
  }

  function onReady() {
    lumaMap = sampleLuma(GRID);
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

// Band 1: Biological neural circuit spanning the band with dendritic arbors, curved axons, and action potentials.
function drawSynapses(ctx, w, h, scrollT, pointer, pal) {
  const out = ctx.createImageData(w, h);
  const d = out.data;

  for (let y = 0; y < h; y++) {
    const fade = Math.sin((y / Math.max(1, h - 1)) * Math.PI);
    const bgDensity = 0.02 * fade;
    for (let x = 0; x < w; x++) {
      setPixel(d, (y * w + x) * 4, bgDensity > bayer(x, y) ? pal.ink : pal.bg);
    }
  }

  const nodes = [
    { x: w * 0.09, y: h * 0.30 },
    { x: w * 0.11, y: h * 0.72 },
    { x: w * 0.29, y: h * 0.22 },
    { x: w * 0.27, y: h * 0.56 },
    { x: w * 0.47, y: h * 0.78 },
    { x: w * 0.50, y: h * 0.36 },
    { x: w * 0.69, y: h * 0.22 },
    { x: w * 0.71, y: h * 0.68 },
    { x: w * 0.90, y: h * 0.48 },
  ];

  // [fromIdx, toIdx, curveBow]
  const edges = [
    [0, 2, -0.10], [0, 3, 0.08],
    [1, 3, -0.08], [1, 4, 0.10],
    [2, 5, 0.08],  [2, 6, -0.10],
    [3, 5, -0.06], [3, 4, 0.08],
    [4, 5, -0.09], [4, 7, 0.08],
    [5, 6, -0.08], [5, 7, 0.08], [5, 8, -0.04],
    [6, 8, 0.10],
    [7, 8, -0.10],
  ];

  const pulseX = (0.04 + scrollT * 0.92) * w;

  let hotNode = -1;
  if (pointer) {
    let best = 22;
    for (let i = 0; i < nodes.length; i++) {
      const dist = Math.hypot(nodes[i].x - pointer.x, nodes[i].y - pointer.y);
      if (dist < best) {
        best = dist;
        hotNode = i;
      }
    }
  }

  function quadPt(x0, y0, cx, cy, x1, y1, t) {
    const u = 1 - t;
    return [
      u * u * x0 + 2 * u * t * cx + t * t * x1,
      u * u * y0 + 2 * u * t * cy + t * t * y1,
    ];
  }

  // Draw organic curved axons with synaptic boutons and travelling action-potential sparks
  for (let e = 0; e < edges.length; e++) {
    const [aIdx, bIdx, bow] = edges[e];
    const A = nodes[aIdx];
    const B = nodes[bIdx];
    const dx = B.x - A.x;
    const dy = B.y - A.y;
    const cx = (A.x + B.x) * 0.5 - dy * bow;
    const cy = (A.y + B.y) * 0.5 + dx * bow;

    const isHot = aIdx === hotNode || bIdx === hotNode;
    const midPulse = Math.exp(-Math.pow((cx - pulseX) / (w * 0.09), 2));
    const baseDensity = Math.min(0.96, 0.44 + midPulse * 0.32 + (isHot ? 0.36 : 0));
    const segs = 10;

    let [px, py] = quadPt(A.x, A.y, cx, cy, B.x, B.y, 0.08);
    for (let s = 1; s <= segs; s++) {
      const t = 0.08 + (0.82 * s) / segs;
      const [nx, ny] = quadPt(A.x, A.y, cx, cy, B.x, B.y, t);
      drawDitheredSegment(d, w, h, px, py, nx, ny, isHot ? 1.15 : 0.85, baseDensity, pal);
      px = nx;
      py = ny;
    }

    // Small presynaptic bouton near target soma
    drawDisk(d, w, h, px, py, 1.35, 0.88, pal);

    // Travelling action-potential spark along the axon when pulseX crosses this edge
    if (pulseX >= A.x && pulseX <= B.x && dx > 1) {
      const t = Math.max(0.12, Math.min(0.86, (pulseX - A.x) / dx));
      const [sx, sy] = quadPt(A.x, A.y, cx, cy, B.x, B.y, t);
      drawDisk(d, w, h, sx, sy, 1.8, 1.0, pal);
    }
  }

  // Draw each biological neuron: dendritic branches + pyramidal soma + nucleus
  for (let i = 0; i < nodes.length; i++) {
    const { x, y } = nodes[i];
    const pulse = Math.exp(-Math.pow((x - pulseX) / (w * 0.08), 2));
    const isHot = i === hotNode;
    const dDensity = Math.min(0.96, 0.56 + pulse * 0.28 + (isHot ? 0.32 : 0));

    // Organic dendritic arbor radiating from each soma
    const branchCount = 5;
    for (let b = 0; b < branchCount; b++) {
      const angle = (b / branchCount) * Math.PI * 2 + (hash2(i * 13 + b, 31) - 0.5) * 0.55;
      const len = 7.5 + hash2(i * 7 + b, 59) * 5.0;
      const tx = x + Math.cos(angle) * len;
      const ty = y + Math.sin(angle) * len;
      drawDitheredSegment(d, w, h, x, y, tx, ty, 0.78, dDensity, pal);

      // Fine secondary dendrite fork
      const forkAngle = angle + (b % 2 === 0 ? 0.45 : -0.45);
      const fx = tx + Math.cos(forkAngle) * 3.8;
      const fy = ty + Math.sin(forkAngle) * 3.8;
      drawDitheredSegment(d, w, h, tx, ty, fx, fy, 0.65, dDensity * 0.85, pal);
    }

    // Soma halo, membrane ring, and dense nucleus
    const somaR = 3.8 + pulse * 0.65 + (isHot ? 0.7 : 0);
    if (pulse > 0.25 || isHot) {
      drawDisk(d, w, h, x, y, somaR + 2.0, 0.28 + pulse * 0.22, pal);
    }
    drawDisk(d, w, h, x, y, somaR, 0.96, pal, true);
    drawDisk(d, w, h, x, y, 1.55, 1.0, pal);
  }

  ctx.putImageData(out, 0, 0);
}

// Band 2: Phospholipid bilayer with ion channels and scroll-driven ion flow through pores.
function drawChannels(ctx, w, h, scrollT, pointer, pal) {
  const out = ctx.createImageData(w, h);
  const d = out.data;

  // Static subtle background matching the other bands (no scroll-driven background dither).
  for (let y = 0; y < h; y++) {
    const fade = Math.sin((y / Math.max(1, h - 1)) * Math.PI);
    const bgDensity = 0.015 * fade;
    for (let x = 0; x < w; x++) {
      setPixel(d, (y * w + x) * 4, bgDensity > bayer(x, y) ? pal.ink : pal.bg);
    }
  }

  const topHeadY = h * 0.36;
  const botHeadY = h * 0.64;
  const midY = h * 0.50;
  const channels = [w * 0.25, w * 0.50, w * 0.75];
  const channelClearance = 10.2;

  function membraneOffset(x) {
    const ripple = Math.sin(x * 0.055) * 1.4;
    let flexY = 0;
    let tiltX = 0;
    let boost = 0;
    if (pointer) {
      const dx = x - pointer.x;
      const dist = Math.hypot(dx, midY - pointer.y);
      if (dist < 36) {
        const k = 1 - dist / 36;
        const dir = pointer.y < midY ? 1 : -1;
        flexY = dir * k * 3.6;
        tiltX = (dx / Math.max(8, Math.abs(dx))) * k * 1.4;
        boost = k * 0.42;
      }
    }
    return { offsetY: ripple + flexY, ripple, tiltX, boost };
  }

  // Partition bilayer into exact segments between channels so lipids sit snug on both sides.
  const segments = [
    [8, channels[0] - channelClearance],
    [channels[0] + channelClearance, channels[1] - channelClearance],
    [channels[1] + channelClearance, channels[2] - channelClearance],
    [channels[2] + channelClearance, w - 8],
  ];

  // Phospholipid bilayer: hydrophilic headgroups + dual hydrophobic tails with pointer fluidity
  for (const [segStart, segEnd] of segments) {
    const span = segEnd - segStart;
    if (span <= 0) continue;
    const count = Math.max(1, Math.round(span / 6.5));
    for (let i = 0; i <= count; i++) {
      const x = segStart + (span * i) / count;
      const { offsetY, ripple, tiltX, boost } = membraneOffset(x);
      const yTop = topHeadY + offsetY;
      const yBot = botHeadY + offsetY;
      const yMid = midY + offsetY - ripple * 0.35;
      const headR = 2.1 + boost * 0.6;
      const tailD = Math.min(0.95, 0.48 + boost);

      drawDisk(d, w, h, x, yTop, headR, Math.min(1, 0.9 + boost * 0.25), pal, true);
      drawDitheredSegment(d, w, h, x - 0.9, yTop + headR, x - 1.2 + tiltX, yMid - 1.2, 0.75, tailD, pal);
      drawDitheredSegment(d, w, h, x + 0.9, yTop + headR, x + 1.2 + tiltX, yMid - 1.2, 0.75, tailD, pal);

      drawDisk(d, w, h, x, yBot, headR, Math.min(1, 0.9 + boost * 0.25), pal, true);
      drawDitheredSegment(d, w, h, x - 0.9, yBot - headR, x - 1.2 + tiltX, yMid + 1.2, 0.75, tailD, pal);
      drawDitheredSegment(d, w, h, x + 0.9, yBot - headR, x + 1.2 + tiltX, yMid + 1.2, 0.75, tailD, pal);
    }
  }

  // Three transmembrane ion channels waving and flexing in lockstep with the bilayer
  for (let c = 0; c < channels.length; c++) {
    const cx = channels[c];
    const centerOff = membraneOffset(cx);
    const near = pointer && Math.hypot(pointer.x - cx, pointer.y - (midY + centerOff.offsetY)) < 28;
    const gap = near ? 4.4 : 3.4;
    const wallDensity = Math.min(0.98, 0.82 + centerOff.boost * 0.4 + (near ? 0.14 : 0));

    for (const side of [-1, 1]) {
      const bx = cx + side * (gap + 2.2);
      const wallOff = membraneOffset(bx);
      drawDitheredSegment(
        d,
        w,
        h,
        bx,
        topHeadY - 4 + wallOff.offsetY,
        bx,
        botHeadY + 4 + wallOff.offsetY,
        2.4,
        wallDensity,
        pal
      );
    }

    // Stream of ions flowing through each waving pore along scrollT
    const poreMidY = midY + centerOff.offsetY;
    for (let k = 0; k < 5; k++) {
      const phase = (scrollT * 1.6 + k * 0.2 + c * 0.13) % 1;
      const iy = h * (0.08 + phase * 0.84);
      const jitterX = Math.abs(iy - poreMidY) < h * 0.2
        ? 0
        : (hash2(c * 13 + k, 7) - 0.5) * 14 * (Math.abs(iy - poreMidY) / (h * 0.5));
      drawDisk(d, w, h, cx + jitterX, iy, 1.45, 0.95, pal);
    }
  }

  // Static ambient extracellular & intracellular ions
  for (let i = 0; i < 22; i++) {
    const ix = w * (0.06 + hash2(i, 19) * 0.88);
    if (channels.some((cx) => Math.abs(ix - cx) < 12)) continue;
    const inTop = hash2(i, 37) > 0.5;
    const iy = inTop
      ? h * (0.08 + hash2(i, 53) * 0.20)
      : h * (0.72 + hash2(i, 71) * 0.20);
    drawDisk(d, w, h, ix, iy, 1.25, 0.78, pal);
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
      let onDNA = false;
      if (d1 < 3.2) {
        density = Math.max(density, (1 - d1 / 3.2) * 0.92);
        onDNA = true;
      }
      if (d2 < 3.2) {
        density = Math.max(density, (1 - d2 / 3.2) * 0.72);
        onDNA = true;
      }

      if (x % 6 === 0) {
        const yMin = Math.min(y1, y2);
        const yMax = Math.max(y1, y2);
        if (y > yMin + 1 && y < yMax - 1) {
          const baseWeight = 0.35 + hash2(Math.floor(x / 6), 11) * 0.45;
          density = Math.max(density, baseWeight);
          onDNA = true;
        }
      }

      const distCenter = Math.abs(y - cy) / cy;
      density = Math.max(density, (1 - distCenter) * 0.08);

      if (pointer && onDNA) {
        const dx = Math.abs(x - pointer.x);
        if (dx < 16) {
          density = Math.min(1, density + (1 - dx / 16) * 0.52);
        }
      }

      const idx = (y * w + x) * 4;
      setPixel(d, idx, density > bayer(x, y) ? pal.ink : pal.bg);
    }
  }
  ctx.putImageData(out, 0, 0);
}

// Band 4: Clean symmetric 4-layer artificial neural network with forward/backprop node sweep on scroll.
function drawMLNetwork(ctx, w, h, scrollT, pointer, pal) {
  const out = ctx.createImageData(w, h);
  const d = out.data;

  for (let y = 0; y < h; y++) {
    const fade = Math.sin((y / Math.max(1, h - 1)) * Math.PI);
    const bgDensity = 0.015 * fade;
    for (let x = 0; x < w; x++) {
      setPixel(d, (y * w + x) * 4, bgDensity > bayer(x, y) ? pal.ink : pal.bg);
    }
  }

  const layers = [
    { x: 0.16, ys: [0.34, 0.66] },
    { x: 0.39, ys: [0.18, 0.39, 0.61, 0.82] },
    { x: 0.61, ys: [0.18, 0.39, 0.61, 0.82] },
    { x: 0.84, ys: [0.34, 0.66] },
  ];

  // First half of scroll sweeps forward (left -> right); second half backpropagates (right -> left).
  const isBackprop = scrollT > 0.5;
  const passT = isBackprop ? 1 - (scrollT - 0.5) * 2 : scrollT * 2;
  const waveX = (0.12 + passT * 0.76) * w;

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
    const midX = (A.x + B.x) * 0.5 * w;
    const edgePulse = Math.exp(-Math.pow((midX - waveX) / (w * 0.10), 2));
    for (let i = 0; i < A.ys.length; i++) {
      for (let j = 0; j < B.ys.length; j++) {
        const x0 = A.x * w;
        const y0 = A.ys[i] * h;
        const x1 = B.x * w;
        const y1 = B.ys[j] * h;
        const isHot = (l === hotLayer && i === hotIdx) || (l + 1 === hotLayer && j === hotIdx);
        const wRand = hash2(i + l * 17, j + 11);
        const strong = wRand > 0.58;
        const weight = strong ? 0.72 + (wRand - 0.58) * 0.5 : 0.36 + wRand * 0.42;
        const baseWidth = strong ? 1.05 : 0.85;
        const width = isHot ? 1.25 : baseWidth + edgePulse * 0.3;
        const density = Math.min(0.98, weight + edgePulse * 0.36 + (isHot ? 0.35 : 0));
        drawDitheredSegment(d, w, h, x0, y0, x1, y1, width, density, pal);
      }
    }
  }

  for (let l = 0; l < layers.length; l++) {
    for (let i = 0; i < layers[l].ys.length; i++) {
      const nx = layers[l].x * w;
      const ny = layers[l].ys[i] * h;
      const pulse = Math.exp(-Math.pow((nx - waveX) / (w * 0.09), 2));
      const isHot = l === hotLayer && i === hotIdx;
      if (isBackprop && pulse > 0.2) {
        drawDisk(d, w, h, nx, ny, 5.5, 0.42 * pulse, pal);
      }
      const outerR = 4.0 + pulse * 0.85 + (isHot ? 0.7 : 0);
      const coreR = 1.4 + pulse * (isBackprop ? 1.3 : 1.6);
      drawDisk(d, w, h, nx, ny, outerR, 0.96, pal, true);
      drawDisk(d, w, h, nx, ny, coreR, Math.min(1, 0.65 + pulse * 0.35 + (isHot ? 0.3 : 0)), pal);
    }
  }

  ctx.putImageData(out, 0, 0);
}

// Band 5: Volumetric 3D d and f electron probability clouds (3dz^2, 3dxz, 4fz^3, 4fxyz)
// rotating on scroll with localized quantum uncertainty on hover.
function drawOrbitals(ctx, w, h, scrollT, pointer, pal) {
  const out = ctx.createImageData(w, h);
  const d = out.data;

  const cy = h * 0.50;
  const baseScale = h * 0.43;
  const orbitals = [
    { x: w * 0.15, kind: 'dz2', baseYaw: 0.24, basePitch: 0.34 },
    { x: w * 0.38, kind: 'dxz', baseYaw: 0.30, basePitch: 0.26 },
    { x: w * 0.62, kind: 'fz3', baseYaw: -0.22, basePitch: 0.32 },
    { x: w * 0.85, kind: 'fxyz', baseYaw: 0.40, basePitch: 0.36 },
  ];

  // Evaluate 3D hydrogenic probability density |psi(r, theta, phi)|^2 at local point (x, y, z).
  function evalProb(kind, nx, ny, nz, r) {
    // Radial envelope r^2 * exp(-a*r): nodal zero at nucleus, soft cloud tail outward.
    const rad = r * r * Math.exp(-4.2 * r);
    let ang = 0;
    if (kind === 'dz2') {
      const v = Math.abs(0.5 * (3 * ny * ny - 1));
      ang = Math.pow(v, 2.3) * 2.8;
    } else if (kind === 'dxz') {
      const v = Math.abs(2 * nx * ny);
      ang = Math.pow(v, 2.4) * 2.6;
    } else if (kind === 'fz3') {
      const v = Math.abs(0.5 * (5 * ny * ny * ny - 3 * ny));
      ang = Math.pow(v, 2.2) * 3.4;
    } else {
      // 4f_xyz: 8-lobe cubic octant orbital
      const v = Math.abs(5.1961524 * nx * ny * nz);
      ang = Math.pow(v, 2.3) * 2.6;
    }
    return rad * ang;
  }

  const scrollSpin = (scrollT - 0.5) * Math.PI * 1.25;
  const scrollSeed = Math.floor(scrollT * 48);
  const ptrSeed = pointer ? Math.floor(pointer.x * 0.5) * 31 + Math.floor(pointer.y * 0.5) * 17 : 0;

  // Precompute 3D rotation and hover state per orbital (only hovered orbital responds to pointer).
  const states = orbitals.map((orb, k) => {
    const dxp = pointer ? (pointer.x - orb.x) / baseScale : 99;
    const dyp = pointer ? (pointer.y - cy) / baseScale : 99;
    const isHot = Math.hypot(dxp, dyp) < 1.05;
    const dir = k % 2 === 0 ? 1 : -1;
    const yaw = orb.baseYaw + scrollSpin * dir + (isHot ? dxp * 0.85 : 0);
    const pitch = orb.basePitch + Math.sin(scrollT * Math.PI) * 0.24 * dir + (isHot ? dyp * 0.7 : 0);
    return {
      x: orb.x,
      kind: orb.kind,
      isHot,
      scale: isHot ? baseScale * 1.06 : baseScale,
      cyaw: Math.cos(yaw),
      syaw: Math.sin(yaw),
      cpitch: Math.cos(pitch),
      spitch: Math.sin(pitch),
    };
  });

  // Subtle vertical-fade background matching the other bands.
  for (let y = 0; y < h; y++) {
    const fade = Math.sin((y / Math.max(1, h - 1)) * Math.PI);
    const bgDensity = 0.015 * fade;
    for (let x = 0; x < w; x++) {
      setPixel(d, (y * w + x) * 4, bgDensity > bayer(x, y) ? pal.ink : pal.bg);
    }
  }

  const STEPS = 12;
  const DZ = 2 / STEPS;

  for (let k = 0; k < states.length; k++) {
    const st = states[k];
    const pad = Math.ceil(st.scale * 1.15);
    const minX = Math.max(0, Math.floor(st.x - pad));
    const maxX = Math.min(w - 1, Math.ceil(st.x + pad));
    const minY = Math.max(0, Math.floor(cy - pad));
    const maxY = Math.min(h - 1, Math.ceil(cy + pad));

    for (let y = minY; y <= maxY; y++) {
      const sy = (y - cy) / st.scale;
      for (let x = minX; x <= maxX; x++) {
        const sx = (x - st.x) / st.scale;
        const r2 = sx * sx + sy * sy;
        if (r2 > 1.25) continue;

        // Line-of-sight volume integral of |psi|^2 with subtle front-weighted depth cue.
        let accum = 0;
        for (let s = 0; s <= STEPS; s++) {
          const sz = 1.0 - s * DZ;
          const r = Math.sqrt(r2 + sz * sz);
          if (r < 0.04 || r > 1.25) continue;

          const x1 = sx * st.cyaw + sz * st.syaw;
          const z1 = -sx * st.syaw + sz * st.cyaw;
          const y2 = sy * st.cpitch - z1 * st.spitch;
          const z2 = sy * st.spitch + z1 * st.cpitch;

          const invR = 1 / r;
          const depthWeight = 0.75 + (sz + 1) * 0.25;
          accum += evalProb(st.kind, x1 * invR, y2 * invR, z2 * invR, r) * depthWeight;
        }

        // Map integrated probability to an airy cloud density matching the other bands (~10% ink).
        let cloud = 1 - Math.exp(-accum * 2.2);
        if (cloud < 0.035) continue;
        cloud = Math.min(0.76, cloud * 0.82);

        // Quantum uncertainty: subtle probabilistic grain on scroll; stochastic cloud on hover.
        let threshold;
        if (st.isHot) {
          const qRand = hash2(x * 7 + ptrSeed + k * 19, y * 11 + scrollSeed);
          const pd = Math.hypot(x - pointer.x, y - pointer.y);
          const collapse = pd < 10 ? (1 - pd / 10) * 0.22 : 0;
          cloud = Math.min(0.86, cloud * 1.08 + collapse);
          threshold = bayer(x, y) * 0.42 + qRand * 0.58;
        } else {
          const qJitter = hash2(x * 5 + scrollSeed + k * 23, y * 9 + scrollSeed);
          threshold = bayer(x, y) * 0.78 + qJitter * 0.22;
        }

        const idx = (y * w + x) * 4;
        if (cloud > threshold) {
          setPixel(d, idx, pal.ink);
        }
      }
    }

    drawDisk(d, w, h, st.x, cy, 1.2, 0.95, pal);
  }

  ctx.putImageData(out, 0, 0);
}

const RENDERERS = {
  synapses: drawSynapses,
  channels: drawChannels,
  dna: drawDNA,
  'ml-network': drawMLNetwork,
  orbitals: drawOrbitals,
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
      if (id && a.getAttribute('href') === `#${id}`) {
        a.setAttribute('aria-current', 'true');
      } else {
        a.removeAttribute('aria-current');
      }
    }
  }

  function syncActive() {
    const doc = document.documentElement;
    if (window.scrollY + window.innerHeight >= doc.scrollHeight - 32) {
      setActive(sections[sections.length - 1].id);
      return;
    }

    const cutoff = window.innerHeight * 0.35;
    let current = null;
    for (const sec of sections) {
      if (sec.getBoundingClientRect().top <= cutoff) {
        current = sec.id;
      }
    }
    setActive(current);
  }

  syncActive();
  window.addEventListener('scroll', syncActive, { passive: true });
  window.addEventListener('resize', syncActive, { passive: true });
  window.addEventListener('hashchange', () => {
    const targetId = window.location.hash.slice(1);
    if (sections.some((s) => s.id === targetId)) {
      setActive(targetId);
    }
  });
}
