import { useState } from 'react';
import { SCENE_IMAGES, type SceneImageKey } from '../../services/assets.ts';

export function SceneBackdrop({
  scene,
  overlayStrength = 'medium',
  className = '',
}: {
  scene: SceneImageKey;
  overlayStrength?: 'soft' | 'medium' | 'heavy';
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  const scrimClass =
    overlayStrength === 'soft'
      ? 'bg-gradient-to-t from-[#0A0A0C] via-[#0A0A0C]/55 to-[#0A0A0C]/45'
      : overlayStrength === 'heavy'
      ? 'bg-gradient-to-t from-[#0A0A0C] via-[#0A0A0C]/85 to-[#0A0A0C]/75'
      : 'bg-gradient-to-t from-[#0A0A0C] via-[#0A0A0C]/70 to-[#0A0A0C]/55';

  return (
    <div className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`} aria-hidden="true">
      {!failed ? (
        <img
          src={SCENE_IMAGES[scene]}
          alt=""
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="w-full h-full object-cover object-center transition-opacity duration-700"
        />
      ) : (
        <div className="w-full h-full bg-[radial-gradient(ellipse_at_top,#1f1c18_0%,#0a0a0c_70%)]" />
      )}
      <div className={`absolute inset-0 ${scrimClass}`} />
      <div className="absolute inset-0 film-grain opacity-60" />
    </div>
  );
}
