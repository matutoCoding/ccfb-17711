import { Component, type ErrorInfo, type ReactNode } from 'react';

export class ErrorBoundary extends Component<{ children: ReactNode }, { error?: Error }> {
  state: { error?: Error } = {};

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Hydro app render error', error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <div style={{ padding: 40, color: '#e5eefc', background: '#070d18', minHeight: '100vh' }}>
          <div className="panel" style={{ maxWidth: 760, margin: '40px auto' }}>
            <div className="panel-body">
              <h1 style={{ marginTop: 0 }}>页面渲染遇到错误</h1>
              <p style={{ color: '#8ea3c0', lineHeight: 1.8 }}>
                请刷新页面；已保存到 IndexedDB 的工艺记录不会丢失。若问题持续，请尝试最新版 Chrome/Edge 并确认 WebGL2 可用。
              </p>
              <pre className="mono" style={{ whiteSpace: 'pre-wrap', color: '#fca5a5' }}>{this.state.error.message}</pre>
              <button className="btn btn-primary" onClick={() => location.reload()}>刷新应用</button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
