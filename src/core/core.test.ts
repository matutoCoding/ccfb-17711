import { describe, expect, it } from 'vitest';
import { createBuiltinWorkpieces, createDefaultParams, DEFAULT_FILMS } from './library';
import { runSimulation } from './simulation/simulator';
import { BVH } from './geometry';

describe('示例工件与几何检测', () => {
  it('两个测试工件均为非空网格，外观面识别率合理', () => {
    const parts = createBuiltinWorkpieces();
    expect(parts).toHaveLength(2);
    for (const wp of parts) {
      expect(wp.stats.triangleCount).toBeGreaterThan(500);
      expect(wp.stats.vertexCount).toBeGreaterThan(100);
      expect(wp.stats.appearanceAreaRatio).toBeGreaterThan(0.55);
      expect(Number.isFinite(wp.mesh.bounds.radius)).toBe(true);
      expect(new BVH(wp.mesh)).toBeTruthy();
    }
    const panel = parts.find((p) => p.id === 'wp-console-panel')!;
    expect(panel.concaveEdges.length).toBeGreaterThan(5);
  });
});

describe('水转印推演', () => {
  it('同一参数两次 CPU 推演哈希一致且无穿透', async () => {
    const panel = createBuiltinWorkpieces().find((p) => p.id === 'wp-console-panel')!;
    const film = DEFAULT_FILMS[0];
    const params = createDefaultParams(panel, film.id);
    params.speedMmS = 120;

    const r1 = await runSimulation({
      workpiece: panel,
      film,
      params,
      cols: 24,
      rows: 16,
      backend: 'cpu-reference'
    });
    const r2 = await runSimulation({
      workpiece: panel,
      film,
      params,
      cols: 24,
      rows: 16,
      backend: 'cpu-reference'
    });

    expect(r1.metrics.steps).toBeGreaterThan(20);
    expect(r1.metrics.determinismHash).toBe(r2.metrics.determinismHash);
    expect(r1.metrics.maxPenetrationMm).toBe(0);
    expect(r1.positions.every(Number.isFinite)).toBe(true);
    expect(r1.metrics.appearanceCoverage).toBeGreaterThan(0.25);
  }, 60000);
});
