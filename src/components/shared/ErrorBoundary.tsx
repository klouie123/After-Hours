import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
import { PixelButton, PixelPanel } from '../ui/PixelUI.tsx';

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
        <div className="min-h-[100dvh] bg-[#17191F] text-[#E8D9B7] flex items-center justify-center p-6 pt-safe pb-safe">
          <PixelPanel tone="crimson" className="max-w-md w-full p-6 sm:p-8 text-center space-y-5">
            <div className="inline-flex items-center justify-center w-12 h-12 bg-[#3B2226] border-2 border-[#8F353B] rounded-[2px] text-[#EE8C93] mx-auto">
              <AlertTriangle className="w-6 h-6" aria-hidden="true" />
            </div>
            <div className="space-y-2">
              <p className="font-pixel text-[11px] uppercase tracking-wider text-[#EE8C93]">
                Display Fault
              </p>
              <h1 className="font-display text-3xl text-[#F4ECDA]">A Quiet Interruption</h1>
              <p className="text-sm text-[#A9A9B1] leading-relaxed">
                The interface encountered an unexpected issue. Your room session remains safe on the server.
              </p>
            </div>
            <PixelButton
              variant="primary"
              size="lg"
              fullWidth
              onClick={() => this.setState({ hasError: false, message: '' })}
            >
              Return to Game
            </PixelButton>
          </PixelPanel>
        </div>
      );
    }
    return this.props.children;
  }
}
