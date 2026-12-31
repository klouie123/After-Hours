import { useCallback, useEffect, useRef, useState } from 'react';

const JOYSTICK_RADIUS_PX = 42;
const DEADZONE_RATIO = 0.14;

/**
 * Touch-friendly landscape virtual joystick pinned cleanly to the bottom-left
 * safe area for 3D Grand Foyer roaming.
 * - Uses pointer capture so dragging outside the ring stays smooth.
 * - Immediately emits `(0, 0)` on pointerup, pointercancel, lostpointercapture, or blur.
 * - Zero blur filters over the WebGL canvas.
 */
export function VirtualJoystick({
  active,
  onMove,
  bottomOffsetPx,
  allowWide = false,
}: {
  active: boolean;
  onMove: (dx: number, dz: number) => void;
  bottomOffsetPx?: number;
  allowWide?: boolean;
}) {
  const baseRef = useRef<HTMLDivElement | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const [knobOffset, setKnobOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isPressed, setIsPressed] = useState(false);

  const resetStick = useCallback(() => {
    pointerIdRef.current = null;
    setIsPressed(false);
    setKnobOffset({ x: 0, y: 0 });
    onMove(0, 0);
  }, [onMove]);

  useEffect(() => {
    if (!active) resetStick();
  }, [active, resetStick]);

  useEffect(() => {
    const onBlur = () => resetStick();
    const onVisibility = () => {
      if (document.hidden) resetStick();
    };
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [resetStick]);

  const updateFromClientPoint = useCallback(
    (clientX: number, clientY: number) => {
      const el = baseRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const rawDx = clientX - cx;
      const rawDy = clientY - cy;
      const dist = Math.hypot(rawDx, rawDy);
      const clampedDist = Math.min(JOYSTICK_RADIUS_PX, dist);
      const angle = dist > 0 ? Math.atan2(rawDy, rawDx) : 0;
      const ox = Math.cos(angle) * clampedDist;
      const oy = Math.sin(angle) * clampedDist;

      setKnobOffset({ x: ox, y: oy });

      const ratio = clampedDist / JOYSTICK_RADIUS_PX;
      if (ratio < DEADZONE_RATIO) {
        onMove(0, 0);
      } else {
        onMove(ox / JOYSTICK_RADIUS_PX, oy / JOYSTICK_RADIUS_PX);
      }
    },
    [onMove]
  );

  if (!active) return null;

  const bottomValue =
    typeof bottomOffsetPx === 'number' && bottomOffsetPx > 0
      ? `calc(${Math.round(bottomOffsetPx)}px + env(safe-area-inset-bottom, 0px))`
      : 'max(16px, env(safe-area-inset-bottom, 16px))';

  return (
    <div
      className={`fixed z-20 select-none pointer-events-auto ${allowWide ? '' : 'lg:hidden'}`}
      style={{
        left: 'max(16px, env(safe-area-inset-left, 16px))',
        bottom: bottomValue,
      }}
      data-virtual-joystick="true"
      data-joystick-bottom={typeof bottomOffsetPx === 'number' ? String(Math.round(bottomOffsetPx)) : 'default'}
    >
      <div
        ref={baseRef}
        role="application"
        aria-label="Movement joystick"
        onPointerDown={(e) => {
          if (pointerIdRef.current !== null) return;
          e.preventDefault();
          pointerIdRef.current = e.pointerId;
          setIsPressed(true);
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // Ignore browsers lacking pointer capture
          }
          updateFromClientPoint(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          if (pointerIdRef.current !== e.pointerId) return;
          e.preventDefault();
          updateFromClientPoint(e.clientX, e.clientY);
        }}
        onPointerUp={(e) => {
          if (pointerIdRef.current !== e.pointerId) return;
          e.preventDefault();
          resetStick();
        }}
        onPointerCancel={(e) => {
          if (pointerIdRef.current !== e.pointerId) return;
          resetStick();
        }}
        onLostPointerCapture={() => {
          if (pointerIdRef.current !== null) resetStick();
        }}
        className={`relative w-28 h-28 rounded-full border-2 touch-none flex items-center justify-center transition-colors ${
          isPressed
            ? 'bg-[#17191F]/80 border-[#D7B273]'
            : 'bg-[#17191F]/62 border-[#8A7452]/75'
        }`}
      >
        <div
          className="w-11 h-11 rounded-full border-2 border-[#E8D9B7] bg-[#B58A4A]/85 shadow-md pointer-events-none"
          style={{
            transform: `translate3d(${knobOffset.x}px, ${knobOffset.y}px, 0)`,
          }}
        />
      </div>
    </div>
  );
}
