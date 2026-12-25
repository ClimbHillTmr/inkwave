import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  children: ReactNode;
  onReset?: () => void;
}

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("InkWave UI boundary caught error:", error, info);
  }

  handleReset = () => {
    this.setState({ error: null });
    this.props.onReset?.();
  };

  render(): ReactNode {
    if (!this.state.error) {
      return this.props.children;
    }
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-[var(--bg)] text-[var(--ink)]">
        <div className="iw-card max-w-lg w-full p-5 space-y-3">
          <h2 className="m-0 iw-text-heading font-bold text-[var(--danger)]">
            Waveform Workbench Error / 工作台渲染异常
          </h2>
          <p className="m-0 iw-text-body text-[var(--ink-secondary)]">
            An unexpected rendering error occurred. Your waveform editor can recover without reloading.
          </p>
          <pre className="m-0 p-3 rounded bg-[var(--surface-subtle)] border border-[var(--line)] font-mono-code iw-text-sm overflow-x-auto text-[var(--danger)]">
            {this.state.error.message}
          </pre>
          <button className="iw-btn iw-btn-primary" onClick={this.handleReset}>
            Recover / 恢复默认预设
          </button>
        </div>
      </div>
    );
  }
}
