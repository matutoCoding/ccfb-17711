import { forwardRef, useEffect, useRef, useState } from 'react';
import { HydroViewport } from '../render/HydroViewport';

interface ViewportProps {
  label?: string;
  compact?: boolean;
}

export const Viewport = forwardRef<HydroViewport | null, ViewportProps>(function Viewport({ compact }, ref) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (!canvasRef.current) return;
    let vp: HydroViewport | null = null;
    try {
      vp = new HydroViewport(canvasRef.current);
      if (typeof ref === 'function') ref(vp);
      else if (ref) (ref as React.MutableRefObject<HydroViewport | null>).current = vp;
    } catch (e) {
      console.error(e);
      setError(e instanceof Error ? e.message : String(e));
    }
    return () => {
      vp?.dispose();
      if (typeof ref === 'function') ref(null);
      else if (ref) (ref as React.MutableRefObject<HydroViewport | null>).current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className={`viewport-shell ${compact ? 'viewport-sm' : ''}`}>
      <canvas ref={canvasRef} />
      {error ? (
        <div className="empty-state" style={{ position: 'absolute', inset: 12, margin: 0, overflow: 'auto' }}>
          <h3>WebGL2 视口不可用</h3>
          <p>{error}</p>
          <p>推演仍可使用 CPU 参考后端；请使用最新版 Chrome/Edge 并启用硬件加速。</p>
        </div>
      ) : (
        <div className="viewport-hint">左键旋转 · 右键平移 · 滚轮缩放</div>
      )}
    </div>
  );
});
