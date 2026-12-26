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
      ? 'bg-gradient-to-t from-[#17191F] via-[#17191F]/62 to-[#17191F]/42'
      : overlayStrength === 'heavy'
      ? 'bg-gradient-to-t from-[#17191F] via-[#17191F]/88 to-[#17191F]/76'
      : 'bg-gradient-to-t from-[#17191F] via-[#17191F]/74 to-[#17191F]/54';

  return (
    <div className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`} aria-hidden="true">
      {!failed ? (
        <img
          src={SCENE_IMAGES[scene]}
          alt=""
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="w-full h-full object-cover object-center pixel-art transition-opacity duration-500"
        />
      ) : (
        <div className="w-full h-full bg-[#17191F] bg-[radial-gradient(ellipse_at_top,#2d2b35_0%,#17191f_72%)]" />
      )}
      <div className={`absolute inset-0 ${scrimClass}`} />
      <div className="absolute inset-0 film-grain opacity-35" />
    </div>
  );
}
