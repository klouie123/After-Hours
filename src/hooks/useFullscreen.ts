import { useCallback, useEffect, useRef, useState } from 'react';

export interface FullscreenDocumentLike {
  fullscreenElement?: Element | null;
  fullscreenEnabled?: boolean;
  documentElement?: {
    requestFullscreen?: () => Promise<void> | void;
  } | null;
  exitFullscreen?: () => Promise<void> | void;
  addEventListener?: (type: string, listener: EventListenerOrEventListenerObject) => void;
  removeEventListener?: (type: string, listener: EventListenerOrEventListenerObject) => void;
}

export interface FullscreenToggleResult {
  ok: boolean;
  isFullscreen: boolean;
  reason?: 'unsupported' | 'busy' | 'rejected';
  message?: string;
}

export function getDefaultDocument(): FullscreenDocumentLike | null {
  if (typeof document === 'undefined') return null;
  return document as unknown as FullscreenDocumentLike;
}

export function isFullscreenSupported(doc: FullscreenDocumentLike | null = getDefaultDocument()): boolean {
  if (!doc) return false;
  if (doc.fullscreenEnabled === false) return false;
  if (!doc.documentElement || typeof doc.documentElement.requestFullscreen !== 'function') {
    return false;
  }
  if (typeof doc.exitFullscreen !== 'function') {
    return false;
  }
  return true;
}

export function getFullscreenElement(doc: FullscreenDocumentLike | null = getDefaultDocument()): Element | null {
  if (!doc) return null;
  return doc.fullscreenElement ?? null;
}

export function isDocumentFullscreen(doc: FullscreenDocumentLike | null = getDefaultDocument()): boolean {
  return Boolean(getFullscreenElement(doc));
}

export function attachFullscreenListeners(
  doc: FullscreenDocumentLike | null,
  onSync: () => void,
  onError?: () => void
): () => void {
  if (!doc || typeof doc.addEventListener !== 'function' || typeof doc.removeEventListener !== 'function') {
    return () => {};
  }

  const handleChange: EventListenerOrEventListenerObject = () => {
    onSync();
  };
  const handleError: EventListenerOrEventListenerObject = () => {
    if (onError) {
      onError();
    } else {
      onSync();
    }
  };

  doc.addEventListener('fullscreenchange', handleChange);
  doc.addEventListener('fullscreenerror', handleError);

  return () => {
    doc.removeEventListener?.('fullscreenchange', handleChange);
    doc.removeEventListener?.('fullscreenerror', handleError);
  };
}

export function createFullscreenController(getDoc: () => FullscreenDocumentLike | null = getDefaultDocument) {
  let busy = false;

  const isSupported = (): boolean => isFullscreenSupported(getDoc());
  const isFullscreen = (): boolean => isDocumentFullscreen(getDoc());

  const toggle = async (): Promise<FullscreenToggleResult> => {
    const doc = getDoc();
    if (!isFullscreenSupported(doc) || !doc) {
      return {
        ok: false,
        isFullscreen: false,
        reason: 'unsupported',
        message: 'Fullscreen is not supported in this browser.',
      };
    }

    if (busy) {
      return {
        ok: false,
        isFullscreen: isDocumentFullscreen(doc),
        reason: 'busy',
      };
    }

    busy = true;
    try {
      if (isDocumentFullscreen(doc)) {
        await doc.exitFullscreen?.();
      } else {
        await doc.documentElement?.requestFullscreen?.();
      }
      const actualFullscreen = isDocumentFullscreen(doc);
      return {
        ok: true,
        isFullscreen: actualFullscreen,
      };
    } catch {
      const actualFullscreen = isDocumentFullscreen(doc);
      return {
        ok: false,
        isFullscreen: actualFullscreen,
        reason: 'rejected',
        message: actualFullscreen
          ? 'Unable to exit fullscreen right now.'
          : 'Fullscreen was blocked by the browser.',
      };
    } finally {
      busy = false;
    }
  };

  return {
    isSupported,
    isFullscreen,
    toggle,
  };
}

export interface UseFullscreenState {
  isSupported: boolean;
  isFullscreen: boolean;
  isPending: boolean;
  errorMessage: string | null;
  toggleFullscreen: () => Promise<FullscreenToggleResult>;
}

export function useFullscreen(): UseFullscreenState {
  const controllerRef = useRef<ReturnType<typeof createFullscreenController> | null>(null);
  if (!controllerRef.current) {
    controllerRef.current = createFullscreenController(getDefaultDocument);
  }

  const [isSupported, setIsSupported] = useState<boolean>(() => isFullscreenSupported(getDefaultDocument()));
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() => isDocumentFullscreen(getDefaultDocument()));
  const [isPending, setIsPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    const doc = getDefaultDocument();
    const syncState = () => {
      setIsSupported(isFullscreenSupported(doc));
      setIsFullscreen(isDocumentFullscreen(doc));
      setErrorMessage(null);
    };
    const handleFullscreenError = () => {
      setIsFullscreen(isDocumentFullscreen(doc));
      setErrorMessage('Fullscreen was blocked by the browser.');
    };

    syncState();
    return attachFullscreenListeners(doc, syncState, handleFullscreenError);
  }, []);

  const toggleFullscreen = useCallback(async (): Promise<FullscreenToggleResult> => {
    const controller = controllerRef.current;
    if (!controller) {
      return {
        ok: false,
        isFullscreen: false,
        reason: 'unsupported',
        message: 'Fullscreen is not supported in this browser.',
      };
    }

    setIsPending(true);
    setErrorMessage(null);
    try {
      const result = await controller.toggle();
      setIsSupported(controller.isSupported());
      // Always align with the actual browser fullscreenElement state.
      setIsFullscreen(result.isFullscreen);
      if (!result.ok && result.message) {
        setErrorMessage(result.message);
      }
      return result;
    } finally {
      setIsPending(false);
    }
  }, []);

  return {
    isSupported,
    isFullscreen,
    isPending,
    errorMessage,
    toggleFullscreen,
  };
}
