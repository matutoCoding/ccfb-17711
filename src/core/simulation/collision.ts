import * as THREE from 'three';
import type { BVH } from '../geometry';
import type { Vec3 } from '../types';

export interface CollisionPose {
  matrix: THREE.Matrix4;
  prevMatrix: THREE.Matrix4;
  invMatrix: THREE.Matrix4;
  dt: number;
}

export interface CollisionStats {
  maxPenetration: number;
  collisionCount: number;
}

const _p = new THREE.Vector3();
const _local = new THREE.Vector3();
const _qLocal = new THREE.Vector3();
const _qWorld = new THREE.Vector3();
const _qPrev = new THREE.Vector3();
const _nLocal = new THREE.Vector3();
const _nWorld = new THREE.Vector3();
const _normal = new THREE.Vector3();
const _relative = new THREE.Vector3();
const _surfaceV = new THREE.Vector3();
const _delta = new THREE.Vector3();
const _target = new THREE.Vector3();

export function collideParticles(
  pos: Float32Array,
  vel: Float32Array,
  contact: Uint8Array,
  count: number,
  bvh: BVH,
  pose: CollisionPose,
  marginMm: number,
  activator01: number
): CollisionStats {
  let maxPenetration = 0;
  let collisionCount = 0;
  const friction = 3.2 + activator01 * 2.4;

  for (let i = 0; i < count; i++) {
    const k = i * 4;
    const wasContact = contact[i] === 1;
    _p.set(pos[k], pos[k + 1], pos[k + 2]);
    _local.copy(_p).applyMatrix4(pose.invMatrix);
    const hit = bvh.closestPoint([_local.x, _local.y, _local.z] as Vec3);
    if (!hit) continue;

    const penetration = Math.max(0, -hit.signedDistance);
    if (penetration > maxPenetration) maxPenetration = penetration;
    const needsCorrection = hit.signedDistance < marginMm;
    const nearContact = hit.distance < marginMm + 3.4;
    // Captured PVA/ink film stays captured. A finite adhesion range recovers small spring overshoots
    // without teleporting a genuinely torn fragment back across the whole fixture.
    const adhering = wasContact && hit.distance < 28;
    if (!needsCorrection && !nearContact && !adhering) continue;

    _qLocal.set(hit.point[0], hit.point[1], hit.point[2]);
    _qWorld.copy(_qLocal).applyMatrix4(pose.matrix);
    _nLocal.set(hit.normal[0], hit.normal[1], hit.normal[2]);
    _nWorld.copy(_nLocal).transformDirection(pose.matrix).normalize();
    _target.copy(_qWorld).addScaledVector(_nWorld, marginMm);

    if (needsCorrection) {
      if (hit.signedDistance < 0) {
        _p.copy(_target);
      } else {
        _delta.copy(_p).sub(_qWorld);
        const d = _delta.length();
        if (d < 1e-6) _delta.copy(_nWorld);
        else _delta.multiplyScalar(1 / d);
        _p.copy(_qWorld).addScaledVector(_delta, marginMm);
      }
      pos[k] = _p.x;
      pos[k + 1] = _p.y;
      pos[k + 2] = _p.z;
      collisionCount++;
    } else if (adhering || nearContact) {
      const blend = needsCorrection ? 1 : adhering ? 0.42 : 0.22;
      _p.lerp(_target, blend);
      pos[k] = _p.x;
      pos[k + 1] = _p.y;
      pos[k + 2] = _p.z;
    }

    if (nearContact || needsCorrection || adhering) {
      contact[i] = 1;
      pos[k + 3] = 1;

      _qPrev.copy(_qLocal).applyMatrix4(pose.prevMatrix);
      _surfaceV.copy(_qWorld).sub(_qPrev).multiplyScalar(1 / Math.max(1e-5, pose.dt));
      _relative.set(vel[k], vel[k + 1], vel[k + 2]).sub(_surfaceV);
      const vn = _relative.dot(_nWorld);
      if (vn < 0) _relative.addScaledVector(_nWorld, -vn);
      const retention = Math.exp(-(friction + (wasContact ? 2.2 : 0)) * pose.dt);
      _relative.multiplyScalar(retention);
      if (needsCorrection && hit.signedDistance < marginMm * 0.4) _relative.multiplyScalar(0.68);
      if (wasContact) _relative.multiplyScalar(0.72);
      const out = _surfaceV.add(_relative);
      vel[k] = out.x;
      vel[k + 1] = out.y;
      vel[k + 2] = out.z;
    }
  }

  return { maxPenetration, collisionCount };
}

export interface GridPairs {
  edges: Uint32Array;
  quads: Uint32Array;
}

export function buildGridPairs(cols: number, rows: number): GridPairs {
  const edges: number[] = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const i = y * cols + x;
      if (x + 1 < cols) edges.push(i, i + 1);
      if (y + 1 < rows) edges.push(i, i + cols);
      if (x + 1 < cols && y + 1 < rows) {
        edges.push(i + 1, i + cols);       // rendered anti-diagonal b-c
        edges.push(i, i + cols + 1);       // other diagonal, conservative chord check
      }
    }
  }
  const quads: number[] = [];
  for (let y = 0; y < rows - 1; y++) {
    for (let x = 0; x < cols - 1; x++) {
      const a = y * cols + x;
      quads.push(a, a + 1, a + cols, a + cols + 1);
    }
  }
  return { edges: Uint32Array.from(edges), quads: Uint32Array.from(quads) };
}

function sampleCollision(
  pos: Float32Array,
  bvh: BVH,
  matrix: THREE.Matrix4,
  invMatrix: THREE.Matrix4,
  a: number,
  b: number,
  t: number,
  skinMm: number
): number {
  const ka = a * 4;
  const kb = b * 4;
  const x = pos[ka] + (pos[kb] - pos[ka]) * t;
  const y = pos[ka + 1] + (pos[kb + 1] - pos[ka + 1]) * t;
  const z = pos[ka + 2] + (pos[kb + 2] - pos[ka + 2]) * t;
  _local.set(x, y, z).applyMatrix4(invMatrix);
  const hit = bvh.closestPoint([_local.x, _local.y, _local.z] as Vec3);
  if (!hit || hit.signedDistance >= skinMm) return 0;

  _qLocal.set(hit.point[0], hit.point[1], hit.point[2]);
  _nLocal.set(hit.normal[0], hit.normal[1], hit.normal[2]);
  _nWorld.copy(_nLocal).transformDirection(matrix).normalize();
  const correction = skinMm - hit.signedDistance;
  _normal.copy(_nWorld).multiplyScalar(correction);
  return correction;
}

/** Continuous edge collision: samples chords and lifts both endpoints if a chord enters the part. */
export function collideEdges(
  pos: Float32Array,
  contact: Uint8Array,
  edges: Uint32Array,
  bvh: BVH,
  pose: CollisionPose,
  skinMm: number,
  samples = 1
): number {
  let deepest = 0;
  for (let e = 0; e < edges.length; e += 2) {
    const a = edges[e];
    const b = edges[e + 1];
    for (let s = 0; s < samples; s++) {
      const t = samples === 1 ? 0.5 : (s + 1) / (samples + 1);
      const correction = sampleCollision(pos, bvh, pose.matrix, pose.invMatrix, a, b, t, skinMm);
      if (correction <= 0) continue;
      deepest = Math.max(deepest, correction);
      const ca = a * 4;
      const cb = b * 4;
      // Equal endpoint lift moves the sampled chord by the full correction vector.
      pos[ca] += _normal.x;
      pos[ca + 1] += _normal.y;
      pos[ca + 2] += _normal.z;
      pos[cb] += _normal.x;
      pos[cb + 1] += _normal.y;
      pos[cb + 2] += _normal.z;
      contact[a] = contact[b] = 1;
      pos[ca + 3] = pos[cb + 3] = 1;
    }
  }
  return deepest;
}

export function collideQuads(
  pos: Float32Array,
  contact: Uint8Array,
  quads: Uint32Array,
  bvh: BVH,
  pose: CollisionPose,
  skinMm: number
): number {
  let deepest = 0;
  const barySamples = [
    [1 / 3, 1 / 3, 1 / 3],
    [0.5, 0.25, 0.25],
    [0.25, 0.5, 0.25],
    [0.25, 0.25, 0.5]
  ] as const;

  const processTriangle = (ka: number, kb: number, kc: number) => {
    for (const [wa, wb, wc] of barySamples) {
      const x = pos[ka] * wa + pos[kb] * wb + pos[kc] * wc;
      const y = pos[ka + 1] * wa + pos[kb + 1] * wb + pos[kc + 1] * wc;
      const z = pos[ka + 2] * wa + pos[kb + 2] * wb + pos[kc + 2] * wc;
      _local.set(x, y, z).applyMatrix4(pose.invMatrix);
      const hit = bvh.closestPoint([_local.x, _local.y, _local.z] as Vec3);
      if (!hit || hit.signedDistance >= skinMm) continue;

      const correction = skinMm - hit.signedDistance;
      deepest = Math.max(deepest, correction);
      _nLocal.set(hit.normal[0], hit.normal[1], hit.normal[2]);
      _nWorld.copy(_nLocal).transformDirection(pose.matrix).normalize().multiplyScalar(correction);

      // Equal translation moves a barycentric sample by exactly the correction because weights sum to one.
      for (const kk of [ka, kb, kc]) {
        pos[kk] += _nWorld.x;
        pos[kk + 1] += _nWorld.y;
        pos[kk + 2] += _nWorld.z;
        const particle = kk / 4;
        contact[particle] = 1;
        pos[kk + 3] = 1;
      }
    }
  };

  for (let q = 0; q < quads.length; q += 4) {
    const a = quads[q] * 4;
    const b = quads[q + 1] * 4;
    const c = quads[q + 2] * 4;
    const d = quads[q + 3] * 4;
    // Must match HydroViewport index order: (a,c,b), (b,c,d).
    processTriangle(a, c, b);
    processTriangle(b, c, d);
  }
  return deepest;
}

export function measureParticlePenetration(
  pos: Float32Array,
  count: number,
  bvh: BVH,
  invMatrix: THREE.Matrix4
): number {
  let worst = 0;
  for (let i = 0; i < count; i++) {
    const k = i * 4;
    _local.set(pos[k], pos[k + 1], pos[k + 2]).applyMatrix4(invMatrix);
    const hit = bvh.closestPoint([_local.x, _local.y, _local.z] as Vec3);
    if (hit && hit.signedDistance < 0) worst = Math.max(worst, -hit.signedDistance);
  }
  return worst;
}

export function measurePenetration(
  pos: Float32Array,
  cols: number,
  rows: number,
  bvh: BVH,
  invMatrix: THREE.Matrix4
): number {
  let worst = 0;
  const check = (x: number, y: number, z: number) => {
    _local.set(x, y, z).applyMatrix4(invMatrix);
    const hit = bvh.closestPoint([_local.x, _local.y, _local.z] as Vec3);
    if (hit && hit.signedDistance < 0) worst = Math.max(worst, -hit.signedDistance);
  };

  for (let i = 0; i < cols * rows; i++) {
    const k = i * 4;
    check(pos[k], pos[k + 1], pos[k + 2]);
  }
  const barySamples = [
    [1 / 3, 1 / 3, 1 / 3],
    [0.5, 0.25, 0.25],
    [0.25, 0.5, 0.25],
    [0.25, 0.25, 0.5]
  ] as const;

  const checkTriangle = (a: number, b: number, c: number) => {
    for (const [wa, wb, wc] of barySamples) {
      check(
        pos[a] * wa + pos[b] * wb + pos[c] * wc,
        pos[a + 1] * wa + pos[b + 1] * wb + pos[c + 1] * wc,
        pos[a + 2] * wa + pos[b + 2] * wb + pos[c + 2] * wc
      );
    }
  };

  for (let y = 0; y < rows - 1; y++) {
    for (let x = 0; x < cols - 1; x++) {
      const a = (y * cols + x) * 4;
      const b = a + 4;
      const c = a + cols * 4;
      const d = c + 4;
      checkTriangle(a, c, b);
      checkTriangle(b, c, d);
    }
  }
  return worst;
}
