import type { FilmSpec, PatternKind } from '../core/types';

export function seededRandom(seed: number) {
  let a = seed >>> 0;
  return () => {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function patternSeed(kind: PatternKind): number {
  return { carbon: 1337, wood: 20261127, camo: 424242, marble: 98765 }[kind];
}

export function createPatternCanvas(film: FilmSpec, size = 768): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = seededRandom(patternSeed(film.pattern) + Math.round(film.patternScale * 100));

  if (film.pattern === 'carbon') drawCarbon(ctx, size, film, rand);
  if (film.pattern === 'wood') drawWood(ctx, size, film, rand);
  if (film.pattern === 'camo') drawCamo(ctx, size, film, rand);
  if (film.pattern === 'marble') drawMarble(ctx, size, film, rand);

  // Thin-film micro noise is deterministic and avoids perfectly synthetic flat fills.
  const image = ctx.getImageData(0, 0, size, size);
  for (let i = 0; i < image.data.length; i += 4) {
    const n = (rand() - 0.5) * 7;
    image.data[i] = clamp255(image.data[i] + n);
    image.data[i + 1] = clamp255(image.data[i + 1] + n);
    image.data[i + 2] = clamp255(image.data[i + 2] + n);
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

function clamp255(v: number) {
  return Math.max(0, Math.min(255, v));
}

function drawCarbon(ctx: CanvasRenderingContext2D, s: number, film: FilmSpec, rand: () => number) {
  ctx.fillStyle = film.baseColor;
  ctx.fillRect(0, 0, s, s);
  const cell = Math.round(54 * film.patternScale);
  for (let y = -cell; y < s + cell; y += cell) {
    for (let x = -cell; x < s + cell; x += cell) {
      const flip = ((Math.floor(x / cell) + Math.floor(y / cell)) & 1) === 0;
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, cell, cell);
      ctx.clip();
      ctx.translate(x + cell / 2, y + cell / 2);
      ctx.rotate((flip ? 1 : -1) * Math.PI / 4);
      const grad = ctx.createLinearGradient(-cell, 0, cell, 0);
      grad.addColorStop(0, '#080a0d');
      grad.addColorStop(0.42, flip ? '#3f4854' : '#20262e');
      grad.addColorStop(0.5, '#7d8794');
      grad.addColorStop(0.58, flip ? '#242b34' : '#3d4651');
      grad.addColorStop(1, '#090b0f');
      ctx.fillStyle = grad;
      for (let k = -cell * 2; k < cell * 2; k += 7) {
        ctx.fillRect(-cell * 2, k, cell * 4, 4.2);
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        ctx.fillRect(-cell * 2, k + 0.8, cell * 4, 0.8);
        ctx.fillStyle = grad;
      }
      ctx.restore();
    }
  }
  ctx.globalAlpha = 0.22;
  ctx.strokeStyle = film.accentColor;
  ctx.lineWidth = 1;
  for (let i = 0; i < 900; i++) {
    const x = rand() * s;
    const y = rand() * s;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 18 * film.patternScale, y + 18 * film.patternScale);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function drawWood(ctx: CanvasRenderingContext2D, s: number, film: FilmSpec, rand: () => number) {
  const g = ctx.createLinearGradient(0, 0, 0, s);
  g.addColorStop(0, '#9b6132');
  g.addColorStop(0.45, film.baseColor);
  g.addColorStop(1, '#4e2a16');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);

  for (let line = 0; line < 190; line++) {
    const y0 = rand() * s;
    const amp = 8 + rand() * 26;
    const freq = 0.006 + rand() * 0.018;
    ctx.beginPath();
    for (let x = -20; x <= s + 20; x += 8) {
      const y = y0 + Math.sin(x * freq + line) * amp + Math.sin(x * freq * 2.7) * amp * 0.22;
      if (x === -20) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = line % 4 === 0 ? 'rgba(45,20,8,0.42)' : 'rgba(230,170,95,0.18)';
    ctx.lineWidth = 0.7 + rand() * 3.2;
    ctx.stroke();
  }

  for (let k = 0; k < 7; k++) {
    const x = rand() * s;
    const y = rand() * s;
    const r = 18 + rand() * 42;
    for (let ring = r; ring > 3; ring -= 4 + rand() * 4) {
      ctx.beginPath();
      ctx.ellipse(x, y, ring * 1.8, ring * 0.55, rand() * 0.2 - 0.1, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(48,22,9,${0.12 + rand() * 0.22})`;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }
  ctx.fillStyle = 'rgba(255,235,190,0.08)';
  ctx.fillRect(0, 0, s, s);
}

function drawCamo(ctx: CanvasRenderingContext2D, s: number, film: FilmSpec, rand: () => number) {
  ctx.fillStyle = film.baseColor;
  ctx.fillRect(0, 0, s, s);
  const colors = ['#2f3d24', '#667044', '#8a7a4d', '#3b2f22', '#a29363'];
  for (let b = 0; b < 58; b++) {
    const cx = rand() * s;
    const cy = rand() * s;
    const radius = 34 + rand() * 110 * film.patternScale;
    const points = 10 + Math.floor(rand() * 8);
    ctx.beginPath();
    for (let i = 0; i <= points; i++) {
      const a = (i / points) * Math.PI * 2;
      const rr = radius * (0.55 + rand() * 0.65);
      const x = cx + Math.cos(a) * rr;
      const y = cy + Math.sin(a) * rr * 0.72;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = colors[b % colors.length];
    ctx.globalAlpha = 0.88;
    ctx.fill();
  }
  ctx.globalAlpha = 0.16;
  for (let i = 0; i < 5000; i++) {
    ctx.fillStyle = rand() > 0.5 ? '#000' : '#fff';
    ctx.fillRect(rand() * s, rand() * s, 1.4, 1.4);
  }
  ctx.globalAlpha = 1;
}

function drawMarble(ctx: CanvasRenderingContext2D, s: number, film: FilmSpec, rand: () => number) {
  const bg = ctx.createLinearGradient(0, 0, s, s);
  bg.addColorStop(0, '#f4f1e9');
  bg.addColorStop(0.5, film.baseColor);
  bg.addColorStop(1, '#cfd2d1');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, s, s);

  for (let v = 0; v < 34; v++) {
    let x = -50;
    let y = rand() * s;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let seg = 0; seg < 18; seg++) {
      x += s / 14;
      y += (rand() - 0.5) * 95;
      ctx.lineTo(x, y + Math.sin(seg * 1.7 + v) * 28);
    }
    ctx.strokeStyle = v % 5 === 0 ? 'rgba(55,61,66,0.42)' : 'rgba(110,116,120,0.18)';
    ctx.lineWidth = v % 5 === 0 ? 2.2 + rand() * 3 : 0.8 + rand();
    ctx.stroke();

    if (v % 4 === 0) {
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.lineWidth = 1;
      ctx.translate(2, -2);
      ctx.stroke();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    }
  }

  for (let i = 0; i < 24; i++) {
    const x = rand() * s;
    const y = rand() * s;
    const r = 40 + rand() * 150;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(150,155,155,0.12)');
    g.addColorStop(1, 'rgba(150,155,155,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
}

export function strainColor(value01: number, alpha = 1): [number, number, number, number] {
  const t = Math.max(0, Math.min(1, value01));
  // blue/cyan safe -> green/yellow watch -> orange/red danger
  const stops = [
    [37, 99, 235],
    [16, 185, 129],
    [250, 204, 21],
    [249, 115, 22],
    [220, 38, 38]
  ];
  const scaled = t * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(scaled));
  const f = scaled - i;
  const a = stops[i];
  const b = stops[i + 1];
  return [
    Math.round(a[0] + (b[0] - a[0]) * f),
    Math.round(a[1] + (b[1] - a[1]) * f),
    Math.round(a[2] + (b[2] - a[2]) * f),
    alpha
  ];
}
