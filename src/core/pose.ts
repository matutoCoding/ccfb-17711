import * as THREE from 'three';
import type { MeshData, Pose, PoseKeyframe, ProcessParams } from './types';
import { clamp, lerp } from './mathUtils';

export const degToRad = (d: number) => (d * Math.PI) / 180;

export function poseMatrix(pose: Pose): THREE.Matrix4 {
  const q = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(degToRad(pose.rx), degToRad(pose.ry), degToRad(pose.rz), 'YXZ')
  );
  return new THREE.Matrix4().compose(new THREE.Vector3(pose.x, pose.y, pose.z), q, new THREE.Vector3(1, 1, 1));
}

export function sampleKeyframes(keyframes: PoseKeyframe[], frame: number): Pose {
  if (!keyframes.length) return { x: 0, y: 120, z: 0, rx: 0, ry: 0, rz: 0 };
  const sorted = [...keyframes].sort((a, b) => a.frame - b.frame);
  const f = clamp(frame, sorted[0].frame, sorted[sorted.length - 1].frame);
  if (f <= sorted[0].frame) return { ...sorted[0] };
  if (f >= sorted[sorted.length - 1].frame) return { ...sorted[sorted.length - 1] };

  let i = 0;
  while (i < sorted.length - 1 && sorted[i + 1].frame < f) i++;
  const a = sorted[i];
  const b = sorted[Math.min(i + 1, sorted.length - 1)];
  const t = clamp((f - a.frame) / Math.max(0.0001, b.frame - a.frame), 0, 1);
  // Smoothstep gives a deterministic ease without overshoot.
  const e = t * t * (3 - 2 * t);
  return {
    x: lerp(a.x, b.x, e),
    y: lerp(a.y, b.y, e),
    z: lerp(a.z, b.z, e),
    rx: lerp(a.rx, b.rx, e),
    ry: lerp(a.ry, b.ry, e),
    rz: lerp(a.rz, b.rz, e)
  };
}

export function matrixAtProgress(params: ProcessParams, progress01: number): THREE.Matrix4 {
  const frame = clamp(progress01, 0, 1) * 100;
  return poseMatrix(sampleKeyframes(params.keyframes, frame));
}

export function defaultKeyframes(mesh: MeshData, angleDeg: number, azimuthDeg = 0): PoseKeyframe[] {
  const probe = poseMatrix({ x: 0, y: 0, z: 0, rx: angleDeg, ry: azimuthDeg, rz: 0 });
  const min = new THREE.Vector3(Infinity, Infinity, Infinity);
  const max = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
  const v = new THREE.Vector3();
  for (let i = 0; i < mesh.positions.length; i += 3) {
    v.set(mesh.positions[i], mesh.positions[i + 1], mesh.positions[i + 2]).applyMatrix4(probe);
    min.min(v);
    max.max(v);
  }
  // First contact is 28 mm above the water. Stop once the trailing edge is
  // just below the film: a hydro dip wraps the A-surface without forcing the
  // sheet to collapse across the underside and create non-physical folds.
  const y0 = 28 - min.y;
  const y1 = -10 - max.y;
  return [
    { frame: 0, x: 0, y: y0, z: 0, rx: angleDeg, ry: azimuthDeg, rz: 0 },
    { frame: 55, x: 0, y: lerp(y0, y1, 0.58), z: 0, rx: angleDeg + 2, ry: azimuthDeg, rz: 0 },
    { frame: 100, x: 0, y: y1, z: 0, rx: angleDeg, ry: azimuthDeg, rz: 0 }
  ];
}

export function immersionTravelMm(keyframes: PoseKeyframe[]): number {
  if (keyframes.length < 2) return 220;
  const sorted = [...keyframes].sort((a, b) => a.frame - b.frame);
  return Math.abs(sorted[0].y - sorted[sorted.length - 1].y);
}

export function durationForParams(params: ProcessParams): { seconds: number; steps: number; dt: number } {
  const travel = immersionTravelMm(params.keyframes);
  const rawSeconds = travel / Math.max(5, params.speedMmS);
  // Keep the interactive solver in its stable/performance envelope while retaining speed ordering.
  const seconds = clamp(rawSeconds, 2.0, 5.6);
  const dt = 1 / 90;
  const steps = Math.round(seconds / dt);
  return { seconds, steps, dt };
}
