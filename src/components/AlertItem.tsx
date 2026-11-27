import type { SimAlert } from '../core/types';
import { Badge } from './ui';

const labels: Record<SimAlert['type'], string> = {
  tear: '撕裂',
  distortion: '扭曲',
  wrinkle: '起褶',
  bubble: '气泡',
  concave: '凹角',
  penetration: '穿透'
};

export function AlertItem({ alert }: { alert: SimAlert }) {
  const icon = alert.type === 'tear' ? '⚡' : alert.type === 'bubble' ? '◌' : alert.type === 'concave' ? '⌐' : alert.type === 'wrinkle' ? '≋' : '∿';
  return (
    <div className={`alert-item alert-${alert.severity}`}>
      <div className="alert-icon">{icon}</div>
      <div>
        <h4>{labels[alert.type]}风险 · 第 {alert.frame} 帧</h4>
        <p>{alert.message}</p>
        <p><code>XYZ {alert.position.map((v) => v.toFixed(1)).join(', ')}</code></p>
      </div>
      <Badge tone={alert.severity === 'high' ? 'red' : alert.severity === 'medium' ? 'amber' : 'blue'}>
        {alert.severity === 'high' ? '高' : alert.severity === 'medium' ? '中' : '低'}
      </Badge>
    </div>
  );
}
