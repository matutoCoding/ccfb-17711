export type Vec3 = [number, number, number];
export type PatternKind = 'carbon' | 'wood' | 'camo' | 'marble';
export type AlertType = 'tear' | 'distortion' | 'wrinkle' | 'bubble' | 'concave' | 'penetration';
export type Severity = 'high' | 'medium' | 'low';
export type BackendKind = 'webgl2-gpu' | 'cpu-reference';

export interface Bounds {
  min: Vec3;
  max: Vec3;
  center: Vec3;
  size: Vec3;
  radius: number;
}

export interface MeshData {
  id?: string;
  name: string;
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
  uvs?: Float32Array;
  bounds: Bounds;
  sourceFormat?: 'obj' | 'stl' | 'builtin';
  units?: string;
  notes?: string[];
}

export interface ConcaveEdge {
  a: number;
  b: number;
  midpoint: Vec3;
  severity: number;
}

export interface WorkpieceStats {
  vertexCount: number;
  triangleCount: number;
  appearanceTriangles: number;
  appearanceAreaMm2: number;
  totalAreaMm2: number;
  appearanceAreaRatio: number;
  concaveEdgeCount: number;
  closed: boolean;
}

export interface Workpiece {
  id: string;
  name: string;
  source: 'builtin' | 'import';
  format: 'obj' | 'stl' | 'parametric';
  createdAt: number;
  mesh: MeshData;
  appearance: Uint8Array;
  concaveEdges: ConcaveEdge[];
  stats: WorkpieceStats;
  importNotes?: string[];
}

export interface FilmSpec {
  id: string;
  name: string;
  pattern: PatternKind;
  createdAt: number;
  thicknessUm: number;
  elongationPercent: number;
  patternScale: number;
  baseColor: string;
  accentColor: string;
  roughness: number;
  clearcoat: number;
  anisotropy: number;
  custom?: boolean;
}

export interface Pose {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
}

export interface PoseKeyframe extends Pose {
  frame: number;
}

export interface ProcessParams {
  workpieceId: string;
  filmId: string;
  angleDeg: number;
  azimuthDeg: number;
  speedMmS: number;
  activatorMlMin: number;
  waterTempC: number;
  membraneMarginMm: number;
  resolution: 'draft' | 'standard' | 'high';
  keyframes: PoseKeyframe[];
  notes?: string;
}

export interface SimAlert {
  id: string;
  type: AlertType;
  severity: Severity;
  frame: number;
  position: Vec3;
  message: string;
  value: number;
}

export interface StrainField {
  cols: number;
  rows: number;
  principalMax: Float32Array;
  principalMin: Float32Array;
  shear: Float32Array;
  curvature: Float32Array;
  flags: Uint8Array;
}

export interface SimMetrics {
  backend: BackendKind;
  durationMs: number;
  simulatedSeconds: number;
  steps: number;
  particleCount: number;
  coverage: number;
  appearanceCoverage: number;
  contactRatio: number;
  maxPrincipalStretch: number;
  maxStrain: number;
  p95Strain: number;
  tearAreaRatio: number;
  distortionAreaRatio: number;
  wrinkleAreaRatio: number;
  bubbleAreaRatio: number;
  maxPenetrationMm: number;
  qualityScore: number;
  grade: 'A' | 'B' | 'C' | 'D';
  determinismHash: string;
  angleDeg: number;
}

export interface SimResult {
  id: string;
  createdAt: number;
  params: ProcessParams;
  workpieceName: string;
  filmName: string;
  metrics: SimMetrics;
  alerts: SimAlert[];
  positions: Float32Array;
  velocities: Float32Array;
  contact: Uint8Array;
  strain: StrainField;
  cols: number;
  rows: number;
  membraneWidthMm: number;
  membraneDepthMm: number;
  thumbnail?: string;
}

export interface ProcessRecord {
  id: string;
  name: string;
  createdAt: number;
  workpieceId: string;
  workpieceName: string;
  filmId: string;
  filmName: string;
  params: ProcessParams;
  result: SimResult;
  notes: string;
  tags: string[];
}

export interface CompareCandidate {
  angleDeg: number;
  result?: SimResult;
  error?: string;
}

export type PageKey =
  | 'workpieces'
  | 'films'
  | 'process'
  | 'simulation'
  | 'inspection'
  | 'records';
