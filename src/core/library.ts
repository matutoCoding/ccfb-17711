import type { FilmSpec, ProcessParams, Workpiece, WorkpieceStats } from './types';
import { BVH, detectAppearance, detectConcaveEdges, isClosedMesh, triangleArea } from './geometry';
import { createConsolePanelMesh, createDoorHandleMesh } from './sampleParts';
import { defaultKeyframes } from './pose';

export function createWorkpiece(
  id: string,
  name: string,
  mesh: Workpiece['mesh'],
  source: Workpiece['source'],
  format: Workpiece['format'],
  createdAt = Date.now(),
  importNotes?: string[]
): Workpiece {
  const bvh = new BVH(mesh);
  const appearanceResult = detectAppearance(mesh, bvh);
  const concaveEdges = detectConcaveEdges(mesh);
  const closed = isClosedMesh(mesh);
  const triCount = mesh.indices.length / 3;
  let totalArea = 0;
  let appearanceArea = 0;
  for (let tri = 0; tri < triCount; tri++) {
    const a = triangleArea(mesh, tri);
    totalArea += a;
    if (appearanceResult.appearance[tri]) appearanceArea += a;
  }

  const stats: WorkpieceStats = {
    vertexCount: mesh.positions.length / 3,
    triangleCount: triCount,
    appearanceTriangles: appearanceResult.appearance.reduce((s, v) => s + v, 0),
    appearanceAreaMm2: appearanceArea,
    totalAreaMm2: totalArea,
    appearanceAreaRatio: totalArea > 0 ? appearanceArea / totalArea : 0,
    concaveEdgeCount: concaveEdges.length,
    closed
  };

  return {
    id,
    name,
    source,
    format,
    createdAt,
    mesh,
    appearance: appearanceResult.appearance,
    concaveEdges,
    stats,
    importNotes
  };
}

export function createBuiltinWorkpieces(): Workpiece[] {
  const now = Date.now();
  const handleMesh = createDoorHandleMesh();
  const panelMesh = createConsolePanelMesh();
  return [
    createWorkpiece('wp-door-handle', '弧面车门把手', handleMesh, 'builtin', 'parametric', now),
    createWorkpiece('wp-console-panel', '带凹槽中控面板', panelMesh, 'builtin', 'parametric', now + 1)
  ];
}

export const DEFAULT_FILMS: FilmSpec[] = [
  {
    id: 'film-carbon-3k',
    name: '3K 斜纹碳纤维膜',
    pattern: 'carbon',
    createdAt: 1,
    thicknessUm: 35,
    elongationPercent: 170,
    patternScale: 1,
    baseColor: '#111418',
    accentColor: '#5b6470',
    roughness: 0.28,
    clearcoat: 0.55,
    anisotropy: 0.92
  },
  {
    id: 'film-walnut',
    name: '胡桃木木纹膜 · 清漆',
    pattern: 'wood',
    createdAt: 2,
    thicknessUm: 42,
    elongationPercent: 220,
    patternScale: 1.15,
    baseColor: '#7a4524',
    accentColor: '#d29a5b',
    roughness: 0.34,
    clearcoat: 1,
    anisotropy: 0.18
  },
  {
    id: 'film-camo',
    name: '丛林迷彩膜',
    pattern: 'camo',
    createdAt: 3,
    thicknessUm: 38,
    elongationPercent: 245,
    patternScale: 1.25,
    baseColor: '#4b5a34',
    accentColor: '#8a7a4e',
    roughness: 0.48,
    clearcoat: 0.35,
    anisotropy: 0
  },
  {
    id: 'film-marble',
    name: '爵士白大理石膜',
    pattern: 'marble',
    createdAt: 4,
    thicknessUm: 40,
    elongationPercent: 205,
    patternScale: 0.9,
    baseColor: '#e7e4dc',
    accentColor: '#7f8588',
    roughness: 0.24,
    clearcoat: 0.85,
    anisotropy: 0.05
  }
];

export function createDefaultParams(workpiece: Workpiece, filmId: string): ProcessParams {
  const angleDeg = 28;
  const azimuthDeg = 0;
  return {
    workpieceId: workpiece.id,
    filmId,
    angleDeg,
    azimuthDeg,
    speedMmS: 52,
    activatorMlMin: 42,
    waterTempC: 27,
    membraneMarginMm: 150,
    resolution: 'standard',
    keyframes: defaultKeyframes(workpiece.mesh, angleDeg, azimuthDeg),
    notes: ''
  };
}

export function resolutionGrid(resolution: ProcessParams['resolution']): { cols: number; rows: number } {
  if (resolution === 'draft') return { cols: 36, rows: 24 };
  if (resolution === 'high') return { cols: 72, rows: 46 };
  return { cols: 48, rows: 32 };
}
