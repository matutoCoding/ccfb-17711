import * as THREE from 'three';
import type { BVH } from '../geometry';
import type { AlertType, FilmSpec, SimAlert, StrainField, Workpiece } from '../types';
import { clamp } from '../mathUtils';

export const FLAG = {
  STRETCH: 1,
  DISTORTION: 2,
  TEAR: 4,
  WRINKLE: 8,
  BUBBLE: 16,
  CONCAVE: 32
} as const;

export interface AnalysisResult {
  strain: StrainField;
  flags: Uint8Array;
  alerts: SimAlert[];
  coveredTriangles: Uint8Array;
  appearanceCoverage: number;
  totalCoverage: number;
  contactRatio: number;
  maxStretch: number;
  p95Strain: number;
  ratios: {
    tear: number;
    distortion: number;
    wrinkle: number;
    bubble: number;
  };
}

interface CellMetric {
  smax: number;
  smin: number;
  shear: number;
  flags: number;
}

export function analyzeSimulation(input: {
  workpiece: Workpiece;
  film: FilmSpec;
  pos: Float32Array;
  contact: Uint8Array;
  cols: number;
  rows: number;
  spacingX: number;
  spacingZ: number;
  bvh: BVH;
  finalMatrix: THREE.Matrix4;
  invFinalMatrix: THREE.Matrix4;
  frame?: number;
}): AnalysisResult {
  const { workpiece, film, pos, contact, cols, rows, spacingX, spacingZ, bvh, finalMatrix, invFinalMatrix } = input;
  const n = cols * rows;
  const cellCount = (cols - 1) * (rows - 1);
  const principalMax = new Float32Array(n);
  const principalMin = new Float32Array(n);
  const shearArr = new Float32Array(n);
  const curvature = new Float32Array(n);
  const flags = new Uint8Array(n);
  const accumCount = new Float32Array(n);
  const cellFlags = new Uint8Array(cellCount);
  const cellMetrics: CellMetric[] = new Array(cellCount);

  const tearLimit = 1 + film.elongationPercent / 100;
  let maxStretch = 1;
  const strainSamples: number[] = [];
  const ratioCounts = { tear: 0, distortion: 0, wrinkle: 0, bubble: 0 };

  for (let y = 0; y < rows - 1; y++) {
    for (let x = 0; x < cols - 1; x++) {
      const cell = y * (cols - 1) + x;
      const a = y * cols + x;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      const ka = a * 4;
      const kb = b * 4;
      const kc = c * 4;
      const kd = d * 4;

      const exx = ((pos[kb] - pos[ka]) + (pos[kd] - pos[kc])) * 0.5;
      const exy = ((pos[kb + 1] - pos[ka + 1]) + (pos[kd + 1] - pos[kc + 1])) * 0.5;
      const exz = ((pos[kb + 2] - pos[ka + 2]) + (pos[kd + 2] - pos[kc + 2])) * 0.5;
      const ezx = ((pos[kc] - pos[ka]) + (pos[kd] - pos[kb])) * 0.5;
      const ezy = ((pos[kc + 1] - pos[ka + 1]) + (pos[kd + 1] - pos[kb + 1])) * 0.5;
      const ezz = ((pos[kc + 2] - pos[ka + 2]) + (pos[kd + 2] - pos[kb + 2])) * 0.5;

      const A = (exx * exx + exy * exy + exz * exz) / (spacingX * spacingX);
      const B = (exx * ezx + exy * ezy + exz * ezz) / (spacingX * spacingZ);
      const C = (ezx * ezx + ezy * ezy + ezz * ezz) / (spacingZ * spacingZ);
      const tr = A + C;
      const delta = Math.hypot(A - C, 2 * B);
      const l1 = Math.max(0, (tr + delta) / 2);
      const l2 = Math.max(0, (tr - delta) / 2);
      const smax = Math.sqrt(l1);
      const smin = Math.sqrt(l2);
      const metricCos = clamp(B / Math.sqrt(Math.max(1e-8, A * C)), -1, 1);
      const shear = Math.abs(Math.acos(metricCos) - Math.PI / 2);

      let f = 0;
      const maxStrain = smax - 1;
      if (maxStrain > 0.22) f |= FLAG.STRETCH;
      if (shear > 0.24 || (smax - smin > 0.55 && maxStrain > 0.18)) f |= FLAG.DISTORTION;
      if (smax >= tearLimit) f |= FLAG.TEAR | FLAG.DISTORTION;
      if (smin < 0.93) f |= FLAG.WRINKLE;

      cellFlags[cell] = f;
      cellMetrics[cell] = { smax, smin, shear, flags: f };
      if (f & FLAG.TEAR) ratioCounts.tear++;
      if (f & FLAG.DISTORTION) ratioCounts.distortion++;
      if (f & FLAG.WRINKLE) ratioCounts.wrinkle++;

      for (const vi of [a, b, c, d]) {
        principalMax[vi] += smax;
        principalMin[vi] += smin;
        shearArr[vi] += shear;
        accumCount[vi]++;
      }
      maxStretch = Math.max(maxStretch, smax);
      strainSamples.push(maxStrain);
    }
  }

  for (let i = 0; i < n; i++) {
    const cnt = Math.max(1, accumCount[i]);
    principalMax[i] /= cnt;
    principalMin[i] /= cnt;
    shearArr[i] /= cnt;
    if (principalMax[i] - 1 > 0.22) flags[i] |= FLAG.STRETCH;
    if (shearArr[i] > 0.24 || (principalMax[i] - principalMin[i] > 0.55 && principalMax[i] - 1 > 0.18)) flags[i] |= FLAG.DISTORTION;
    if (principalMax[i] >= tearLimit) flags[i] |= FLAG.TEAR;
    if (principalMin[i] < 0.93) flags[i] |= FLAG.WRINKLE;
  }

  // Discrete Laplacian curvature.
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const i = y * cols + x;
      const k = i * 4;
      let cx = 0;
      let cy = 0;
      let cz = 0;
      let count = 0;
      for (const [ox, oy] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
        const nx = x + ox;
        const ny = y + oy;
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
        const j = (ny * cols + nx) * 4;
        cx += pos[j];
        cy += pos[j + 1];
        cz += pos[j + 2];
        count++;
      }
      if (!count) continue;
      cx = cx / count - pos[k];
      cy = cy / count - pos[k + 1];
      cz = cz / count - pos[k + 2];
      curvature[i] = Math.hypot(cx, cy, cz) / ((spacingX + spacingZ) * 0.5);
      if (principalMin[i] < 0.965 && curvature[i] > 0.055) flags[i] |= FLAG.WRINKLE;
    }
  }

  // Final surface queries: coverage, air gaps and concave-corner proximity.
  const covered = new Uint8Array(workpiece.mesh.indices.length / 3);
  const gaps = new Float32Array(n);
  const localPoint = new THREE.Vector3();
  let contactCount = 0;

  for (let i = 0; i < n; i++) {
    if (contact[i]) contactCount++;
    const k = i * 4;
    localPoint.set(pos[k], pos[k + 1], pos[k + 2]).applyMatrix4(input.invFinalMatrix);
    const hit = bvh.closestPoint([localPoint.x, localPoint.y, localPoint.z]);
    if (!hit) continue;
    gaps[i] = Math.max(0, hit.signedDistance - 1.15);
    if (contact[i] && hit.distance < 5.5) covered[hit.triangleIndex] = 1;

    if (gaps[i] > 3.2) {
      let nearbyContact = 0;
      let nearbyTotal = 0;
      const x = i % cols;
      const y = Math.floor(i / cols);
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const nx = x + ox;
          const ny = y + oy;
          if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
          nearbyTotal++;
          if (contact[ny * cols + nx]) nearbyContact++;
        }
      }
      if (nearbyTotal >= 8 && nearbyContact >= 5) flags[i] |= FLAG.BUBBLE;
    }

    if (workpiece.concaveEdges.length) {
      let nearestConcave = Infinity;
      for (const edge of workpiece.concaveEdges) {
        const d = pointSegmentDistance(
          [localPoint.x, localPoint.y, localPoint.z],
          vertexAt(workpiece, edge.a),
          vertexAt(workpiece, edge.b)
        );
        if (d < nearestConcave) nearestConcave = d;
      }
      if (nearestConcave < 13 && ((flags[i] & FLAG.WRINKLE) || shearArr[i] > 0.22 || principalMax[i] > 1.22)) {
        flags[i] |= FLAG.CONCAVE | FLAG.WRINKLE;
      }
    }
  }

  dilateTriangleCoverage(workpiece, covered, 2);
  let coveredArea = 0;
  let appearanceArea = 0;
  let totalArea = 0;
  const triCount = covered.length;
  for (let t = 0; t < triCount; t++) {
    const area = triangleAreaFast(workpiece.mesh.positions, workpiece.mesh.indices, t);
    totalArea += area;
    if (covered[t]) coveredArea += area;
    if (workpiece.appearance[t]) {
      appearanceArea += area;
      if (!covered[t]) {
        // appearance denominator includes all appearance area
      }
    }
  }
  let appearanceCoveredArea = 0;
  for (let t = 0; t < triCount; t++) {
    if (workpiece.appearance[t] && covered[t]) {
      appearanceCoveredArea += triangleAreaFast(workpiece.mesh.positions, workpiece.mesh.indices, t);
    }
  }

  // Bubble ratio from vertices/cells approximate.
  for (let i = 0; i < n; i++) if (flags[i] & FLAG.BUBBLE) ratioCounts.bubble++;

  strainSamples.sort((a, b) => a - b);
  const p95Index = Math.min(strainSamples.length - 1, Math.floor(strainSamples.length * 0.95));
  const alerts = clusterAlerts({
    flags,
    pos,
    cols,
    rows,
    curvature,
    shear: shearArr,
    principalMax,
    principalMin,
    gaps,
    frame: input.frame ?? 100
  });

  const strain: StrainField = {
    cols,
    rows,
    principalMax,
    principalMin,
    shear: shearArr,
    curvature,
    flags
  };

  return {
    strain,
    flags,
    alerts,
    coveredTriangles: covered,
    appearanceCoverage: appearanceArea > 0 ? appearanceCoveredArea / appearanceArea : 0,
    totalCoverage: totalArea > 0 ? coveredArea / totalArea : 0,
    contactRatio: contactCount / n,
    maxStretch,
    p95Strain: Math.max(0, strainSamples[p95Index] ?? 0),
    ratios: {
      tear: ratioCounts.tear / cellCount,
      distortion: ratioCounts.distortion / cellCount,
      wrinkle: ratioCounts.wrinkle / cellCount,
      bubble: ratioCounts.bubble / n
    }
  };
}

function vertexAt(workpiece: Workpiece, index: number): [number, number, number] {
  const i = index * 3;
  return [workpiece.mesh.positions[i], workpiece.mesh.positions[i + 1], workpiece.mesh.positions[i + 2]];
}

function pointSegmentDistance(p: [number, number, number], a: [number, number, number], b: [number, number, number]) {
  const abx = b[0] - a[0];
  const aby = b[1] - a[1];
  const abz = b[2] - a[2];
  const apx = p[0] - a[0];
  const apy = p[1] - a[1];
  const apz = p[2] - a[2];
  const lenSq = abx * abx + aby * aby + abz * abz;
  let t = lenSq > 1e-9 ? (apx * abx + apy * aby + apz * abz) / lenSq : 0;
  t = clamp(t, 0, 1);
  const x = a[0] + abx * t;
  const y = a[1] + aby * t;
  const z = a[2] + abz * t;
  return Math.hypot(p[0] - x, p[1] - y, p[2] - z);
}

function triangleAreaFast(positions: Float32Array, indices: Uint32Array, tri: number) {
  const ia = indices[tri * 3] * 3;
  const ib = indices[tri * 3 + 1] * 3;
  const ic = indices[tri * 3 + 2] * 3;
  const abx = positions[ib] - positions[ia];
  const aby = positions[ib + 1] - positions[ia + 1];
  const abz = positions[ib + 2] - positions[ia + 2];
  const acx = positions[ic] - positions[ia];
  const acy = positions[ic + 1] - positions[ia + 1];
  const acz = positions[ic + 2] - positions[ia + 2];
  const cx = aby * acz - abz * acy;
  const cy = abz * acx - abx * acz;
  const cz = abx * acy - aby * acx;
  return Math.hypot(cx, cy, cz) * 0.5;
}

function dilateTriangleCoverage(workpiece: Workpiece, covered: Uint8Array, iterations: number) {
  const edgeMap = new Map<string, number[]>();
  const triCount = workpiece.mesh.indices.length / 3;
  const key = (a: number, b: number) => (a < b ? `${a}_${b}` : `${b}_${a}`);
  for (let t = 0; t < triCount; t++) {
    const ids = [workpiece.mesh.indices[t * 3], workpiece.mesh.indices[t * 3 + 1], workpiece.mesh.indices[t * 3 + 2]];
    for (let e = 0; e < 3; e++) {
      const k = key(ids[e], ids[(e + 1) % 3]);
      const arr = edgeMap.get(k);
      if (arr) arr.push(t);
      else edgeMap.set(k, [t]);
    }
  }
  for (let iter = 0; iter < iterations; iter++) {
    const additions: number[] = [];
    for (const tris of edgeMap.values()) {
      if (tris.length === 2 && (covered[tris[0]] || covered[tris[1]])) {
        additions.push(tris[0], tris[1]);
      }
    }
    for (const t of additions) covered[t] = 1;
  }
}

interface ClusterOptions {
  flags: Uint8Array;
  pos: Float32Array;
  cols: number;
  rows: number;
  curvature: Float32Array;
  shear: Float32Array;
  principalMax: Float32Array;
  principalMin: Float32Array;
  gaps: Float32Array;
  frame: number;
}

function clusterAlerts(o: ClusterOptions): SimAlert[] {
  const alertDefs: Array<{ bit: number; type: AlertType; minSize: number }> = [
    { bit: FLAG.TEAR, type: 'tear', minSize: 2 },
    { bit: FLAG.DISTORTION, type: 'distortion', minSize: 6 },
    { bit: FLAG.WRINKLE, type: 'wrinkle', minSize: 5 },
    { bit: FLAG.BUBBLE, type: 'bubble', minSize: 4 },
    { bit: FLAG.CONCAVE, type: 'concave', minSize: 3 }
  ];
  const alerts: SimAlert[] = [];

  for (const def of alertDefs) {
    const visited = new Uint8Array(o.flags.length);
    for (let start = 0; start < o.flags.length; start++) {
      if (visited[start] || !(o.flags[start] & def.bit)) continue;
      const queue = [start];
      const members: number[] = [];
      visited[start] = 1;
      while (queue.length) {
        const i = queue.pop()!;
        members.push(i);
        const x = i % o.cols;
        const y = Math.floor(i / o.cols);
        const neighbors = [
          x > 0 ? i - 1 : -1,
          x + 1 < o.cols ? i + 1 : -1,
          y > 0 ? i - o.cols : -1,
          y + 1 < o.rows ? i + o.cols : -1
        ];
        for (const j of neighbors) {
          if (j >= 0 && !visited[j] && o.flags[j] & def.bit) {
            visited[j] = 1;
            queue.push(j);
          }
        }
      }
      if (members.length < def.minSize) continue;

      let worst = members[0];
      let worstValue = -Infinity;
      for (const i of members) {
        let value = 0;
        if (def.type === 'tear') value = o.principalMax[i];
        if (def.type === 'distortion') value = Math.max(o.shear[i], o.principalMax[i] - 1);
        if (def.type === 'wrinkle') value = 1 - o.principalMin[i] + o.curvature[i];
        if (def.type === 'bubble') value = o.gaps[i];
        if (def.type === 'concave') value = (1 - o.principalMin[i]) + o.shear[i] + o.curvature[i];
        if (value > worstValue) {
          worstValue = value;
          worst = i;
        }
      }

      const k = worst * 4;
      const severity = severityFor(def.type, members.length, worstValue);
      alerts.push({
        id: `alert-${def.type}-${alerts.length + 1}`,
        type: def.type,
        severity,
        frame: o.frame,
        position: [o.pos[k], o.pos[k + 1], o.pos[k + 2]],
        value: worstValue,
        message: alertMessage(def.type, members.length, worstValue)
      });
    }
  }

  const rank = { high: 0, medium: 1, low: 2 } as const;
  return alerts.sort((a, b) => rank[a.severity] - rank[b.severity]).slice(0, 24);
}

function severityFor(type: AlertType, size: number, value: number): SimAlert['severity'] {
  if (type === 'tear') return 'high';
  if (type === 'bubble') return value > 8 || size > 22 ? 'high' : value > 4.5 || size > 9 ? 'medium' : 'low';
  if (type === 'wrinkle' || type === 'concave') return value > 0.42 || size > 24 ? 'high' : value > 0.2 || size > 8 ? 'medium' : 'low';
  return value > 0.62 || size > 30 ? 'high' : 'medium';
}

function alertMessage(type: AlertType, size: number, value: number): string {
  switch (type) {
    case 'tear':
      return `延展超过断裂极限 ${value.toFixed(2)}×，约 ${size} 个膜格存在撕裂风险`;
    case 'distortion':
      return `纤维/纹路剪切扭曲，异常簇 ${size} 格，剪切量 ${value.toFixed(2)}`;
    case 'wrinkle':
      return `压缩起褶，簇大小 ${size}，屈曲指标 ${value.toFixed(2)}`;
    case 'bubble':
      return `膜面架空 ${value.toFixed(1)} mm，${size} 格区域有气泡风险`;
    case 'concave':
      return `凹角附近压缩/剪切集中，${size} 格，需优化倾角或喷量`;
    case 'penetration':
      return '检测到膜面穿入工件，已被安全投影修正';
  }
}
