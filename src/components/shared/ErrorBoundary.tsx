import { Component, type ErrorInfo, type ReactNode } from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  public state: State = { hasError: false, message: '' };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'An unexpected error occurred.' };
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('UI ErrorBoundary caught:', error, info);
  }

  public render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#0A0A0C] text-[#F0EDE6] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[#18181D] border border-white/10 rounded-2xl p-8 text-center">
            <h1 className="font-display text-3xl text-[#C9A45C] mb-3">A Quiet Interruption</h1>
            <p className="text-sm text-[#9B968B] mb-6 leading-relaxed">
              The interface encountered an unexpected issue. Your room session remains safe on the server.
            </p>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="px-6 py-3 rounded-lg bg-[#C9A45C] text-[#0A0A0C] font-semibold text-sm hover:bg-[#DFD0AE] transition-colors whitespace-nowrap"
            >
              Return to Game
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
