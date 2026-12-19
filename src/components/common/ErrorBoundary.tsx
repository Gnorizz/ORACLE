import { Component, type ErrorInfo, type ReactNode } from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'An unexpected interface error occurred.' };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('ORACLE UI ErrorBoundary:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-full w-full items-center justify-center bg-[var(--bg-primary)] p-8 text-[var(--text-primary)]">
          <div className="w-full max-w-lg rounded-md border border-[var(--border-default)] bg-[var(--bg-elevated)] p-6">
            <h1 className="text-lg font-semibold">Interface Recovery</h1>
            <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">
              A view encountered an unexpected error. Your local data remains untouched.
            </p>
            <p className="mt-3 rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-3 py-2 font-mono-tabular text-xs text-[var(--status-error)]">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="mt-5 rounded bg-[var(--accent)] px-4 py-2 text-xs font-medium text-[var(--accent-contrast)] hover:bg-[var(--accent-secondary)]"
            >
              Reload View
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
