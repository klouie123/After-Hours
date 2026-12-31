import { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCw } from 'lucide-react';

function isPortraitHandheldViewport(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window.innerWidth;
  const h = window.innerHeight;
  const coarse =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(pointer: coarse)').matches
      : false;
  // Show rotate prompt strictly on portrait phones/small handhelds; never block desktop users
  return h > w && (coarse || w < 768);
}

/**
 * 3D-mode-only landscape-first orientation helper.
 * - Best-effort requests `screen.orientation.lock('landscape')` when supported.
 * - Shows a clean rotate-device overlay if lock is unsupported or rejected on portrait handhelds.
 * - Never blocks desktop browsers or 2D mode. Zero blur filters over WebGL.
 */
export function LandscapeOrientationGate() {
  const [needsRotate, setNeedsRotate] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [lockMessage, setLockMessage] = useState<string | null>(null);
  const autoAttemptedRef = useRef(false);

  const attemptLandscapeLock = useCallback(async (isAuto = false) => {
    if (typeof window === 'undefined') return;
    try {
      const orientation = screen.orientation as ScreenOrientation & {
        lock?: (mode: 'landscape') => Promise<void>;
      };
      if (orientation && typeof orientation.lock === 'function') {
        await orientation.lock('landscape');
        setLockMessage(null);
      } else if (!isAuto) {
        setLockMessage('Rotate your device sideways for the best manor view.');
      }
    } catch {
      if (!isAuto) {
        setLockMessage('Rotate your device sideways for the best manor view.');
      }
    }
  }, []);

  useEffect(() => {
    const sync = () => {
      const portrait = isPortraitHandheldViewport();
      setNeedsRotate(portrait);
      if (!portrait) {
        setDismissed(false);
        autoAttemptedRef.current = false;
      } else if (!autoAttemptedRef.current) {
        autoAttemptedRef.current = true;
        void attemptLandscapeLock(true);
      }
    };
    sync();
    window.addEventListener('resize', sync);
    window.addEventListener('orientationchange', sync);
    return () => {
      window.removeEventListener('resize', sync);
      window.removeEventListener('orientationchange', sync);
    };
  }, [attemptLandscapeLock]);

  if (!needsRotate || dismissed) return null;

  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-label="Rotate device to landscape"
      data-landscape-gate="true"
      className="fixed inset-0 z-50 bg-[#0D0F15]/96 text-[#F4ECDA] flex flex-col items-center justify-center px-6 pt-safe pb-safe text-center gap-4"
    >
      <div className="w-14 h-14 rounded-full border-2 border-[#D7B273] bg-[#242630] flex items-center justify-center text-[#D7B273]">
        <RotateCw className="w-7 h-7" />
      </div>
      <div className="space-y-1.5 max-w-xs">
        <p className="font-pixel text-xs uppercase tracking-wider text-[#D7B273]">
          3D Manor Mode
        </p>
        <h2 className="font-display text-2xl text-[#F4ECDA]">Rotate for Landscape</h2>
        <p className="text-xs text-[#C7C2B6] leading-relaxed">
          {lockMessage ?? 'Turn your device sideways to explore the Grand Foyer and Council Chamber cleanly.'}
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
        <button
          type="button"
          onClick={() => void attemptLandscapeLock()}
          className="min-h-[42px] px-4 py-2 rounded-[2px] border-2 border-[#D7B273] bg-[#B58A4A] text-[#17191F] font-pixel text-[11px] uppercase tracking-wider"
        >
          Lock Landscape
        </button>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          className="min-h-[42px] px-4 py-2 rounded-[2px] border-2 border-[#555666] bg-[#2A2C36] text-[#E8D9B7] font-pixel text-[11px] uppercase tracking-wider"
        >
          Continue Anyway
        </button>
      </div>
    </div>
  );
}
