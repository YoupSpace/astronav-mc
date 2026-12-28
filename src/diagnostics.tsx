import { Component, type ErrorInfo, type ReactNode } from 'react';
import { invoke } from '@tauri-apps/api/core';

type Level = 'info' | 'warn' | 'error';
export function reportFrontend(level: Level, message: string, details?: string) {
  const method = level === 'error' ? console.error : level === 'warn' ? console.warn : console.info;
  method(`[frontend] ${message}`, details ?? '');
  void invoke('frontend_log', { level, message, details: details ?? null }).catch(error => {
    console.error('[frontend] failed to forward diagnostic to Rust', error);
  });
}

export function installFrontendDiagnostics() {
  reportFrontend('info', 'frontend bootstrap started', `url=${window.location.href}; userAgent=${navigator.userAgent}`);
  window.addEventListener('error', event => {
    reportFrontend(
      'error',
      event.message || 'uncaught window error',
      event.error?.stack ?? `${event.filename}:${event.lineno}:${event.colno}`,
    );
  });
  window.addEventListener('unhandledrejection', event => {
    const reason = event.reason;
    reportFrontend('error', 'unhandled promise rejection', reason instanceof Error ? reason.stack : String(reason));
  });
}

export class FrontendErrorBoundary extends Component<{ children: ReactNode }, { error?: Error }> {
  state: { error?: Error } = {};
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    reportFrontend(
      'error',
      `React render failure: ${error.message}`,
      `${error.stack ?? ''}\n${info.componentStack ?? ''}`,
    );
  }
  render() {
    if (this.state.error)
      return (
        <main className="empty-state diagnostics-failure" role="alert">
          <h2>The interface encountered an error</h2>
          <p>{this.state.error.message}</p>
          <p>Details were written to the terminal and discovery diagnostics log.</p>
          <button className="button button--primary button--medium" onClick={() => window.location.reload()}>
            Reload application
          </button>
        </main>
      );
    return this.props.children;
  }
}
