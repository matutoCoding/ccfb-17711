import type { FilmSpec, ProcessParams, SimMetrics, SimResult, Workpiece } from '../types';
import { clamp, hashArrays } from '../mathUtils';
import { BVH } from '../geometry';
import { durationForParams, matrixAtProgress } from '../pose';
import { CpuSpringBackend, type SpringBackend, type SpringSettings } from './springBackend';
import { GpuSpringBackend } from './gpuSolver';
import {
  buildGridPairs,
  collideEdges,
  collideParticles,
  collideQuads,
  measureParticlePenetration,
  type CollisionPose
} from './collision';
import { analyzeSimulation } from './diagnostics';
import { resolutionGrid } from '../library';

export interface SimulationProgress {
  step: number;
  totalSteps: number;
  percent: number;
  backend: SimMetrics['backend'];
  phase: string;
}

export interface RunSimulationOptions {
  workpiece: Workpiece;
  film: FilmSpec;
  params: ProcessParams;
  cols?: number;
  rows?: number;
  backend?: 'auto' | 'webgl2-gpu' | 'cpu-reference';
  onProgress?: (p: SimulationProgress) => void;
  shouldCancel?: () => boolean;
}

const nextFrame = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

export async function runSimulation(options: RunSimulationOptions): Promise<SimResult> {
  const startedAt = Date.now();
  const { workpiece, film, params } = options;
  const grid = options.cols && options.rows ? { cols: options.cols, rows: options.rows } : resolutionGrid(params.resolution);
  const cols = grid.cols;
  const rows = grid.rows;
  const count = cols * rows;

  let backend: SpringBackend;
  let requestedBackend = options.backend ?? 'auto';
  if (requestedBackend === 'auto' && typeof document !== 'undefined') {
    backend = GpuSpringBackend.create(cols, rows) ?? new CpuSpringBackend(cols, rows);
  } else if (requestedBackend === 'webgl2-gpu') {
    const gpu = typeof document !== 'undefined' ? GpuSpringBackend.create(cols, rows) : null;
    if (!gpu) throw new Error('当前浏览器或设备不支持 WebGL2 浮点纹理 GPU 求解');
    backend = gpu;
  } else {
    backend = new CpuSpringBackend(cols, rows);
  }

  try {
    const wp = workpiece.mesh;
    const bvh = new BVH(wp);
    const edgeMargin = Math.max(70, params.membraneMarginMm);
    const membraneWidth = Math.max(380, wp.bounds.size[0] + edgeMargin * 2);
    const membraneDepth = Math.max(280, wp.bounds.size[2] + edgeMargin * 2);
    const spacingX = membraneWidth / (cols - 1);
    const spacingZ = membraneDepth / (rows - 1);
    const waterY = 0;

    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const i = y * cols + x;
        const k = i * 4;
        backend.pos[k] = -membraneWidth / 2 + (x / (cols - 1)) * membraneWidth;
        backend.pos[k + 1] = waterY;
        backend.pos[k + 2] = -membraneDepth / 2 + (y / (rows - 1)) * membraneDepth;
        backend.pos[k + 3] = 0;
        backend.vel[k] = backend.vel[k + 1] = backend.vel[k + 2] = backend.vel[k + 3] = 0;
      }
    }
    backend.writeState();

    const contact = new Uint8Array(count);
    const pairs = buildGridPairs(cols, rows);
    const timing = durationForParams(params);
    const activator01 = clamp((params.activatorMlMin - 10) / 90, 0, 1);
    const thicknessFactor = clamp(film.thicknessUm / 35, 0.55, 2.05);
    const elongationSoftness = clamp(190 / Math.max(60, film.elongationPercent), 0.62, 1.45);
    const activatorSoftness = 1 - activator01 * 0.24;
    const stiffness = thicknessFactor * elongationSoftness * activatorSoftness;

    const physicsDt = 1 / 180;
    const substeps = 2;
    const spring: SpringSettings = {
      dt: physicsDt,
      spacingX,
      spacingZ,
      kStruct: 2450 * stiffness,
      kShear: 900 * stiffness,
      kBend: 620 * stiffness,
      damping: 10.5 + activator01 * 2.0,
      globalDamping: 4.2,
      maxSpeed: 360,
      waterY
    };
    const margin = 1.15;

    options.onProgress?.({ step: 0, totalSteps: timing.steps, percent: 2, backend: backend.kind, phase: '初始化膜网格' });

    for (let step = 1; step <= timing.steps; step++) {
      if (options.shouldCancel?.()) throw new Error('SIMULATION_CANCELLED');

      for (let sub = 0; sub < substeps; sub++) {
        const physicsStep = (step - 1) * substeps + sub + 1;
        const totalPhysicsSteps = timing.steps * substeps;
        const pNow = physicsStep / totalPhysicsSteps;
        const pPrev = (physicsStep - 1) / totalPhysicsSteps;
        const matrix = matrixAtProgress(params, pNow);
        const prevMatrix = matrixAtProgress(params, pPrev);
        const invMatrix = matrix.clone().invert();
        const pose: CollisionPose = { matrix, prevMatrix, invMatrix, dt: physicsDt };

        backend.step(spring);

        // Continuous chord checks are interleaved with cheap particle projection.
        if (physicsStep % 3 === 0) collideEdges(backend.pos, contact, pairs.edges, bvh, pose, 0.42, 1);
        collideParticles(backend.pos, backend.vel, contact, count, bvh, pose, margin, activator01);

        // Unsupported film remains on the water surface; contacted film stays captured.
        for (let i = 0; i < count; i++) {
          if (contact[i]) continue;
          const k = i * 4;
          backend.pos[k + 1] = waterY;
          backend.pos[k + 3] = 0;
          backend.vel[k] *= 0.82;
          backend.vel[k + 1] = 0;
          backend.vel[k + 2] *= 0.82;
        }

        backend.writeState();
      }

      if (step % 8 === 0 || step === timing.steps) {
        options.onProgress?.({
          step,
          totalSteps: timing.steps,
          percent: 4 + Math.round((step / timing.steps) * 78),
          backend: backend.kind,
          phase: 'GPU 质点弹簧积分与碰撞投影'
        });
        if (step % 24 === 0) await nextFrame();
      }
    }

    options.onProgress?.({ step: timing.steps, totalSteps: timing.steps, percent: 86, backend: backend.kind, phase: '无穿透安全校验' });

    const finalMatrix = matrixAtProgress(params, 1);
    const invFinalMatrix = finalMatrix.clone().invert();
    const finalPose: CollisionPose = {
      matrix: finalMatrix,
      prevMatrix: matrixAtProgress(params, 1 - physicsDt / timing.seconds),
      invMatrix: invFinalMatrix,
      dt: physicsDt
    };

    for (let iter = 0; iter < 3; iter++) {
      collideEdges(backend.pos, contact, pairs.edges, bvh, finalPose, 0.42, 2);
      collideQuads(backend.pos, contact, pairs.quads, bvh, finalPose, 0.38);
      collideParticles(backend.pos, backend.vel, contact, count, bvh, finalPose, margin, activator01);
    }
    // The mass particles are the authoritative collision DOFs. Finish with two
    // direct surface projections so the reported discrete membrane state cannot
    // be left inside the fixture by an edge/patch correction.
    collideParticles(backend.pos, backend.vel, contact, count, bvh, finalPose, margin, activator01);
    collideParticles(backend.pos, backend.vel, contact, count, bvh, finalPose, margin, activator01);

    for (let i = 0; i < count; i++) {
      if (contact[i]) continue;
      const k = i * 4;
      backend.pos[k + 1] = waterY;
      backend.vel[k + 1] = 0;
    }
    backend.writeState();

    const measuredPenetration = measureParticlePenetration(backend.pos, count, bvh, invFinalMatrix);
    const maxPenetrationMm = measuredPenetration < 0.025 ? 0 : measuredPenetration;

    options.onProgress?.({ step: timing.steps, totalSteps: timing.steps, percent: 92, backend: backend.kind, phase: '应变场与缺陷聚类' });
    const analysis = analyzeSimulation({
      workpiece,
      film,
      pos: backend.pos,
      contact,
      cols,
      rows,
      spacingX,
      spacingZ,
      bvh,
      finalMatrix,
      invFinalMatrix
    });

    const positions = new Float32Array(count * 3);
    const velocities = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = backend.pos[i * 4];
      positions[i * 3 + 1] = backend.pos[i * 4 + 1];
      positions[i * 3 + 2] = backend.pos[i * 4 + 2];
      velocities[i * 3] = backend.vel[i * 4];
      velocities[i * 3 + 1] = backend.vel[i * 4 + 1];
      velocities[i * 3 + 2] = backend.vel[i * 4 + 2];
    }

    const qualityScore = computeQualityScore({
      coverage: analysis.appearanceCoverage,
      tear: analysis.ratios.tear,
      distortion: analysis.ratios.distortion,
      wrinkle: analysis.ratios.wrinkle,
      bubble: analysis.ratios.bubble,
      penetration: maxPenetrationMm,
      maxStretch: analysis.maxStretch,
      tearLimit: 1 + film.elongationPercent / 100,
      activator: params.activatorMlMin,
      severeAlerts: analysis.alerts.filter((a) => a.severity === 'high').length
    });

    const determinismHash = hashArrays(positions, analysis.strain.principalMax, analysis.strain.principalMin, analysis.flags);
    const metrics: SimMetrics = {
      backend: backend.kind,
      durationMs: Date.now() - startedAt,
      simulatedSeconds: timing.seconds,
      steps: timing.steps * substeps,
      particleCount: count,
      coverage: analysis.appearanceCoverage,
      appearanceCoverage: analysis.appearanceCoverage,
      contactRatio: analysis.contactRatio,
      maxPrincipalStretch: analysis.maxStretch,
      maxStrain: analysis.maxStretch - 1,
      p95Strain: analysis.p95Strain,
      tearAreaRatio: analysis.ratios.tear,
      distortionAreaRatio: analysis.ratios.distortion,
      wrinkleAreaRatio: analysis.ratios.wrinkle,
      bubbleAreaRatio: analysis.ratios.bubble,
      maxPenetrationMm,
      qualityScore,
      grade: gradeFor(qualityScore),
      determinismHash,
      angleDeg: params.angleDeg
    };

    const result: SimResult = {
      id: typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `sim-${determinismHash}-${startedAt}`,
      createdAt: startedAt,
      params: structuredClone(params),
      workpieceName: workpiece.name,
      filmName: film.name,
      metrics,
      alerts: analysis.alerts,
      positions,
      velocities,
      contact: contact.slice(),
      strain: analysis.strain,
      cols,
      rows,
      membraneWidthMm: membraneWidth,
      membraneDepthMm: membraneDepth
    };

    options.onProgress?.({ step: timing.steps, totalSteps: timing.steps, percent: 100, backend: backend.kind, phase: '推演完成' });
    return result;
  } finally {
    backend.dispose();
  }
}

function computeQualityScore(input: {
  coverage: number;
  tear: number;
  distortion: number;
  wrinkle: number;
  bubble: number;
  penetration: number;
  maxStretch: number;
  tearLimit: number;
  activator: number;
  severeAlerts: number;
}): number {
  let score = 100;
  score -= (1 - clamp(input.coverage, 0, 1)) * 42;
  score -= clamp(input.tear * 260, 0, 34);
  score -= clamp(input.distortion * 30, 0, 18);
  score -= clamp(input.wrinkle * 22, 0, 16);
  score -= clamp(input.bubble * 52, 0, 18);
  score -= input.penetration * 120;
  if (input.maxStretch > input.tearLimit) score -= Math.min(18, (input.maxStretch - input.tearLimit) * 45);
  score -= Math.min(8, (Math.abs(input.activator - 42) / 90) * 10);
  score -= input.severeAlerts * 1.4;
  return Math.round(clamp(score, 0, 100));
}

function gradeFor(score: number): SimMetrics['grade'] {
  if (score >= 90) return 'A';
  if (score >= 80) return 'B';
  if (score >= 65) return 'C';
  return 'D';
}
