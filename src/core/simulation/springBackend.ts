export interface SpringSettings {
  dt: number;
  spacingX: number;
  spacingZ: number;
  kStruct: number;
  kShear: number;
  kBend: number;
  damping: number;
  globalDamping: number;
  maxSpeed: number;
  waterY: number;
}

export interface SpringBackend {
  readonly kind: 'webgl2-gpu' | 'cpu-reference';
  readonly cols: number;
  readonly rows: number;
  readonly pos: Float32Array;
  readonly vel: Float32Array;
  step(settings: SpringSettings): void;
  writeState(): void;
  dispose(): void;
}

const OFFSETS: Array<[number, number, number]> = [
  [-1, 0, 0],
  [1, 0, 0],
  [0, -1, 0],
  [0, 1, 0],
  [-1, -1, 1],
  [1, -1, 1],
  [-1, 1, 1],
  [1, 1, 1],
  [-2, 0, 2],
  [2, 0, 2],
  [0, -2, 2],
  [0, 2, 2]
];

function springK(kind: number, s: SpringSettings): number {
  if (kind === 0) return s.kStruct;
  if (kind === 1) return s.kShear;
  return s.kBend;
}

/** Deterministic CPU reference. It uses the same Hookean spring formulation as the GPU shader. */
export function stepCpu(pos: Float32Array, vel: Float32Array, cols: number, rows: number, s: SpringSettings) {
  const nextPos = new Float32Array(pos.length);
  const nextVel = new Float32Array(vel.length);

  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const i = (y * cols + x) * 4;
      let fx = 0;
      let fy = -980;
      let fz = 0;
      const vx = vel[i];
      const vy = vel[i + 1];
      const vz = vel[i + 2];
      const px = pos[i];
      const py = pos[i + 1];
      const pz = pos[i + 2];

      for (const [ox, oy, kind] of OFFSETS) {
        const nx = x + ox;
        const ny = y + oy;
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
        const j = (ny * cols + nx) * 4;
        const dx = pos[j] - px;
        const dy = pos[j + 1] - py;
        const dz = pos[j + 2] - pz;
        const len = Math.hypot(dx, dy, dz);
        if (len < 1e-7) continue;
        const ux = dx / len;
        const uy = dy / len;
        const uz = dz / len;
        const rest = Math.hypot(ox * s.spacingX, oy * s.spacingZ);
        const k = springK(kind, s);
        const extensionForce = k * (len - rest);
        fx += extensionForce * ux;
        fy += extensionForce * uy;
        fz += extensionForce * uz;

        const rvx = vx - vel[j];
        const rvy = vy - vel[j + 1];
        const rvz = vz - vel[j + 2];
        const relAlong = rvx * ux + rvy * uy + rvz * uz;
        const dampingForce = -s.damping * relAlong;
        fx += dampingForce * ux;
        fy += dampingForce * uy;
        fz += dampingForce * uz;
      }

      let nvx = (vx + fx * s.dt) * Math.exp(-s.globalDamping * s.dt);
      let nvy = (vy + fy * s.dt) * Math.exp(-s.globalDamping * s.dt);
      let nvz = (vz + fz * s.dt) * Math.exp(-s.globalDamping * s.dt);
      const speed = Math.hypot(nvx, nvy, nvz);
      if (speed > s.maxSpeed) {
        const q = s.maxSpeed / speed;
        nvx *= q;
        nvy *= q;
        nvz *= q;
      }
      nextVel[i] = nvx;
      nextVel[i + 1] = nvy;
      nextVel[i + 2] = nvz;
      nextVel[i + 3] = vel[i + 3];

      nextPos[i] = px + nvx * s.dt;
      nextPos[i + 1] = py + nvy * s.dt;
      nextPos[i + 2] = pz + nvz * s.dt;
      nextPos[i + 3] = pos[i + 3];
    }
  }
  pos.set(nextPos);
  vel.set(nextVel);
}

export class CpuSpringBackend implements SpringBackend {
  readonly kind = 'cpu-reference' as const;
  readonly pos: Float32Array;
  readonly vel: Float32Array;

  constructor(readonly cols: number, readonly rows: number) {
    this.pos = new Float32Array(cols * rows * 4);
    this.vel = new Float32Array(cols * rows * 4);
  }

  step(settings: SpringSettings) {
    stepCpu(this.pos, this.vel, this.cols, this.rows, settings);
  }

  writeState() {
    /* CPU arrays are already authoritative. */
  }

  dispose() {
    /* nothing */
  }
}
