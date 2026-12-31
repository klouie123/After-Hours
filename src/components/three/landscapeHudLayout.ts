import { useEffect, useState } from 'react';

export type LandscapeHudLayoutOverride = 'landscape' | 'desktop' | 'portrait';

export interface LandscapeHudViewportInput {
  width: number;
  height: number;
  coarsePointer: boolean;
  layoutOverride?: LandscapeHudLayoutOverride;
}

/**
 * Determines whether 3D mode should render the dedicated touch-friendly Landscape Game HUD.
 * - `layoutOverride` allows deterministic SSR & test verification.
 * - SSR (`width <= 0 || height <= 0`) defaults to `false` so desktop/legacy SSR flows stay unchanged.
 * - Activates on landscape handhelds (e.g., 20:9/16:9 phones `844x390`, `667x375`) and touch tablets
 *   (including 4:3 `1024x768`, `1180x820` when `coarsePointer === true`).
 * - Wide non-touch desktops (`pointer: fine` & height > 560) retain the desktop HUD layout.
 */
export function detectLandscapeHudMode({
  width,
  height,
  coarsePointer,
  layoutOverride,
}: LandscapeHudViewportInput): boolean {
  if (layoutOverride === 'landscape') return true;
  if (layoutOverride === 'desktop' || layoutOverride === 'portrait') return false;
  if (width <= 0 || height <= 0) return false;
  if (width <= height) return false;

  if (coarsePointer && width >= 480) {
    return true;
  }

  return width >= 480 && height <= 560;
}

function readViewportSnapshot(layoutOverride?: LandscapeHudLayoutOverride): boolean {
  if (layoutOverride) {
    return detectLandscapeHudMode({
      width: 0,
      height: 0,
      coarsePointer: false,
      layoutOverride,
    });
  }
  if (typeof window === 'undefined') return false;
  const coarsePointer =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(pointer: coarse)').matches ||
        window.matchMedia('(any-pointer: coarse)').matches
      : false;
  return detectLandscapeHudMode({
    width: window.innerWidth,
    height: window.innerHeight,
    coarsePointer,
  });
}

export function useLandscapeHudMode(layoutOverride?: LandscapeHudLayoutOverride): boolean {
  const [isLandscapeHud, setIsLandscapeHud] = useState<boolean>(() =>
    readViewportSnapshot(layoutOverride)
  );

  useEffect(() => {
    const sync = () => {
      setIsLandscapeHud(readViewportSnapshot(layoutOverride));
    };
    sync();
    if (layoutOverride || typeof window === 'undefined') return;

    window.addEventListener('resize', sync, { passive: true });
    window.addEventListener('orientationchange', sync);
    const mq =
      typeof window.matchMedia === 'function' ? window.matchMedia('(pointer: coarse)') : null;
    mq?.addEventListener?.('change', sync);
    return () => {
      window.removeEventListener('resize', sync);
      window.removeEventListener('orientationchange', sync);
      mq?.removeEventListener?.('change', sync);
    };
  }, [layoutOverride]);

  return isLandscapeHud;
}
