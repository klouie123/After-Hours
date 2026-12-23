import { motion } from 'framer-motion';
import { Eye, EyeOff, Shield, Flame, Compass } from 'lucide-react';
import type { PrivateRolePayload } from '../../../shared/types.ts';
import { SCENE_IMAGES } from '../../services/assets.ts';
import { audioEngine } from '../../services/audio.ts';

export function PrivateRoleCard({
  role,
  revealed,
  onToggleReveal,
}: {
  role: PrivateRolePayload;
  revealed: boolean;
  onToggleReveal: (next: boolean) => void;
}) {
  const factionLabel =
    role.faction === 'imposter'
      ? 'Imposter Faction'
      : role.faction === 'independent'
      ? 'Independent'
      : 'Crew Faction';

  const factionAccent =
    role.faction === 'imposter'
      ? 'text-[#E06C7C]'
      : role.faction === 'independent'
      ? 'text-[#C9A45C]'
      : 'text-[#DFD0AE]';

  const handleToggle = () => {
    audioEngine.playCardFlip();
    onToggleReveal(!revealed);
  };

  return (
    <div className="flex flex-col items-center gap-4 sm:gap-6 py-1 sm:py-2 w-full">
      <div className="w-full max-w-[340px] perspective-card">
        <motion.div
          animate={{ rotateY: revealed ? 180 : 0 }}
          transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
          className="relative w-full min-h-[390px] sm:min-h-[450px] landscape-compact-role preserve-3d"
        >
          {/* FACE DOWN — STRICTLY CONCEALED BY DEFAULT */}
          <div className="backface-hidden absolute inset-0 rounded-2xl overflow-hidden border border-[#C9A45C]/30 bg-[#121216] flex flex-col justify-end p-6 shadow-2xl">
            <img
              src={SCENE_IMAGES.card_back}
              alt="Concealed identity card"
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0A0A0C]/95 via-[#0A0A0C]/40 to-transparent" />
            <div className="relative z-10 text-center space-y-2 pb-2">
              <p className="font-display text-2xl text-[#F0EDE6]">Sealed Identity</p>
              <p className="text-xs text-[#9B968B] leading-relaxed">
                Shield your screen before turning this card over.
              </p>
            </div>
          </div>

          {/* FACE UP — ONLY VISIBLE WHEN PLAYER EXPLICITLY REVEALS */}
          <div
            style={{ transform: 'rotateY(180deg)' }}
            className={`backface-hidden absolute inset-0 rounded-2xl overflow-hidden border ${
              role.faction === 'imposter'
                ? 'border-[#8B2635]/60 bg-gradient-to-b from-[#1E1316] to-[#111115]'
                : role.faction === 'independent'
                ? 'border-[#C9A45C]/50 bg-gradient-to-b from-[#1C1912] to-[#111115]'
                : 'border-white/15 bg-gradient-to-b from-[#18181D] to-[#111115]'
            } p-5 sm:p-6 flex flex-col justify-between shadow-2xl overflow-y-auto`}
          >
            {revealed ? (
              <>
                <div className="space-y-4">
                  <div className="flex items-center justify-between text-xs">
                    <span className={`font-medium tracking-wide ${factionAccent}`}>
                      {factionLabel}
                    </span>
                    {role.faction === 'imposter' ? (
                      <Flame className="w-4 h-4 text-[#E06C7C]" />
                    ) : role.faction === 'independent' ? (
                      <Compass className="w-4 h-4 text-[#C9A45C]" />
                    ) : (
                      <Shield className="w-4 h-4 text-[#DFD0AE]" />
                    )}
                  </div>

                  <div className="border-b border-white/10 pb-4">
                    <h3 className="font-display text-3xl text-[#F0EDE6] leading-tight">
                      {role.roleName}
                    </h3>
                    {role.promotedToAssassin && (
                      <p className="mt-1 text-xs text-[#E06C7C]">
                        Promoted to lead the Imposter faction.
                      </p>
                    )}
                    <p className="mt-2 text-sm text-[#CFCAC0] leading-relaxed">
                      {role.description}
                    </p>
                  </div>

                  <div className="space-y-1">
                    <p className="text-xs font-medium text-[#DFD0AE]">
                      Ability · {role.abilityName}
                    </p>
                    <p className="text-xs text-[#9B968B] leading-relaxed">
                      {role.abilityDescription}
                    </p>
                    {role.usesRemaining !== undefined && (
                      <p className="text-xs text-[#C9A45C] tabular-nums pt-0.5">
                        Uses remaining: {role.usesRemaining}
                      </p>
                    )}
                  </div>

                  {role.instinctCard && (
                    <div className="pt-3 border-t border-white/10 space-y-1">
                      <p className="text-xs font-medium text-[#C9A45C]">
                        Instinct Card · {role.instinctCard.name}{' '}
                        {role.instinctCard.used ? '(Used)' : '(Available)'}
                      </p>
                      <p className="text-xs text-[#9B968B] leading-relaxed">
                        {role.instinctCard.description}
                      </p>
                    </div>
                  )}

                  {role.executionerTargetName && (
                    <div className="pt-3 border-t border-white/10 space-y-1">
                      <p className="text-xs font-medium text-[#C9A45C]">Assigned Mark</p>
                      <p className="text-sm text-[#F0EDE6]">{role.executionerTargetName}</p>
                    </div>
                  )}

                  {role.fellowImposters && role.fellowImposters.length > 0 && (
                    <div className="pt-3 border-t border-white/10 space-y-1.5">
                      <p className="text-xs font-medium text-[#E06C7C]">Fellow Imposters</p>
                      <div className="space-y-1">
                        {role.fellowImposters.map((ally) => (
                          <p key={ally.id} className="text-xs text-[#CFCAC0]">
                            {ally.name} · {ally.roleName}
                            {!ally.isAlive ? ' (Eliminated)' : ''}
                          </p>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="pt-4 mt-4 border-t border-white/10 space-y-1">
                  <p className="text-xs font-medium text-[#DFD0AE]">Objective</p>
                  <p className="text-xs text-[#9B968B] leading-relaxed">{role.winCondition}</p>
                </div>
              </>
            ) : (
              /* Never render secret strings in the DOM while concealed */
              <div className="h-full w-full" aria-hidden="true" />
            )}
          </div>
        </motion.div>
      </div>

      <button
        type="button"
        onClick={handleToggle}
        className={`w-full max-w-[340px] min-h-[48px] px-6 py-3 rounded-lg font-semibold text-sm flex items-center justify-center gap-2 transition-colors whitespace-nowrap ${
          revealed
            ? 'bg-[#202027] text-[#F0EDE6] border border-white/15 hover:bg-[#2A2A33]'
            : 'bg-[#C9A45C] text-[#0A0A0C] hover:bg-[#DFD0AE]'
        }`}
      >
        {revealed ? (
          <>
            <EyeOff className="w-4 h-4" />
            <span>Hide My Role</span>
          </>
        ) : (
          <>
            <Eye className="w-4 h-4" />
            <span>Reveal My Role</span>
          </>
        )}
      </button>

      <p className="text-xs text-[#6F6B63] text-center max-w-[320px] leading-relaxed">
        Navigating away from this screen automatically conceals your card again.
      </p>
    </div>
  );
}
