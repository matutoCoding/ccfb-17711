import type { Bounds, Vec3 } from './types';

export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smoothstep = (edge0: number, edge1: number, x: number) => {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};

export function vec3(...v: Vec3): Vec3 {
  return [v[0], v[1], v[2]];
}

export function add(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}
export function sub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
export function scale(a: Vec3, s: number): Vec3 {
  return [a[0] * s, a[1] * s, a[2] * s];
}
export function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
export function cross(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0]
  ];
}
export function length(a: Vec3): number {
  return Math.hypot(a[0], a[1], a[2]);
}
export function normalize(a: Vec3): Vec3 {
  const l = Math.hypot(a[0], a[1], a[2]);
  return l > 1e-12 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 1, 0];
}

export function sum3(a: Float32Array, i: number, b: Vec3): void {
  a[i] += b[0];
  a[i + 1] += b[1];
  a[i + 2] += b[2];
}

export function computeBounds(positions: Float32Array): Bounds {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) {
    min[0] = Math.min(min[0], positions[i]);
    min[1] = Math.min(min[1], positions[i + 1]);
    min[2] = Math.min(min[2], positions[i + 2]);
    max[0] = Math.max(max[0], positions[i]);
    max[1] = Math.max(max[1], positions[i + 1]);
    max[2] = Math.max(max[2], positions[i + 2]);
  }
  if (!Number.isFinite(min[0])) {
    min[0] = min[1] = min[2] = -1;
    max[0] = max[1] = max[2] = 1;
  }
  const center: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  const size: Vec3 = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  const radius = Math.hypot(size[0], size[1], size[2]) / 2;
  return { min, max, center, size, radius };
}

/** Stable FNV-1a hash over raw bytes. Deterministic in all browsers and Node. */
export function hashArrays(...arrays: ArrayLike<number>[]): string {
  let h = 0x811c9dc5;
  const writeByte = (b: number) => {
    h ^= b;
    h = Math.imul(h, 0x01000193) >>> 0;
  };
  for (const arr of arrays) {
    if (arr instanceof Float32Array) {
      const bytes = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
      for (let i = 0; i < bytes.length; i++) writeByte(bytes[i]);
    } else if (arr instanceof Uint8Array) {
      for (let i = 0; i < arr.length; i++) writeByte(arr[i]);
    } else {
      for (let i = 0; i < arr.length; i++) {
        const v = Math.round(arr[i] * 1e6);
        writeByte(v & 255);
        writeByte((v >>> 8) & 255);
        writeByte((v >>> 16) & 255);
        writeByte((v >>> 24) & 255);
      }
    }
  }
  return h.toString(16).padStart(8, '0');
}

export function hashString(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/** Eigenvalues/eigenvectors of a symmetric 2x2 matrix. */
export function eigen2(a: number, b: number, c: number) {
  const tr = a + c;
  const delta = Math.hypot(a - c, 2 * b);
  const l1 = (tr + delta) / 2;
  const l2 = (tr - delta) / 2;
  let v1x = 1;
  let v1y = 0;
  if (Math.abs(b) > 1e-10 || Math.abs(a - l1) > 1e-10) {
    v1x = b;
    v1y = l1 - a;
    const n = Math.hypot(v1x, v1y) || 1;
    v1x /= n;
    v1y /= n;
  }
  return { l1: Math.max(0, l1), l2: Math.max(0, l2), v1x, v1y };
}

export function formatMm(v: number): string {
  return `${v.toFixed(Math.abs(v) >= 100 ? 0 : 1)} mm`;
}

export function formatPercent(v: number, digits = 1): string {
  return `${(v * 100).toFixed(digits)}%`;
}
