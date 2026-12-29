import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  public override state: ErrorBoundaryState = { hasError: false };

  public static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  public override componentDidCatch(error: Error, info: ErrorInfo): void {
    // Log diagnostics for developers while omitting internals from the UI.
    console.error('ErrorBoundary caught render error:', error, info);
  }

  public override render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas p-6 text-ink">
        <div
          role="alert"
          className="w-full max-w-md rounded-[10px] border border-danger-border bg-surface p-6 text-center shadow-[var(--shadow-panel)]"
        >
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-lg border border-danger-border bg-danger-soft text-danger">
            <AlertTriangle aria-hidden="true" className="h-5 w-5" />
          </div>
          <h1 className="mt-4 text-lg font-semibold tracking-tight text-ink">
            Something went wrong
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">
            The interface encountered an unexpected error. Reload the page to restore your workspace.
          </p>
          <div className="mt-5 flex justify-center gap-2">
            <button
              type="button"
              onClick={() => this.setState({ hasError: false })}
              className="min-h-[40px] rounded-md border border-line-strong bg-surface px-4 text-xs font-semibold text-ink-secondary hover:bg-surface-hover"
            >
              Try again
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md bg-accent px-4 text-xs font-semibold text-white hover:bg-accent-hover"
            >
              <RotateCcw aria-hidden="true" className="h-3.5 w-3.5" />
              Reload console
            </button>
          </div>
        </div>
      </div>
    );
  }
}
