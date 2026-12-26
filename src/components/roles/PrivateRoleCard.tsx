import { useState } from 'react';
import { motion } from 'framer-motion';
import { Eye, EyeOff, Shield, Flame, Compass, Info, Sparkles } from 'lucide-react';
import type { PrivateRolePayload } from '../../../shared/types.ts';
import { SCENE_IMAGES } from '../../services/assets.ts';
import { audioEngine } from '../../services/audio.ts';
import { FactionBadge, PixelButton, PixelDivider } from '../ui/PixelUI.tsx';

function RoleDetailsContent({
  role,
  onSelectInfo,
  activeInfo,
}: {
  role: PrivateRolePayload;
  onSelectInfo: (panel: 'role' | 'ability' | null) => void;
  activeInfo: 'role' | 'ability' | null;
}) {
  const factionAccent =
    role.faction === 'imposter'
      ? 'text-[#EE8C93]'
      : role.faction === 'independent'
      ? 'text-[#D7B273]'
      : 'text-[#95BCE5]';

  const RoleIcon =
    role.faction === 'imposter' ? Flame : role.faction === 'independent' ? Compass : Shield;

  return (
    <>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <FactionBadge faction={role.faction} fullLabel />
          <button
            type="button"
            onClick={() => onSelectInfo(activeInfo === 'role' ? null : 'role')}
            aria-label="Toggle role details"
            className="min-h-[38px] inline-flex items-center gap-1.5 rounded-[2px] px-2.5 py-1 bg-[#17191F] border-2 border-[#464652] hover:border-[#B58A4A] transition-colors"
            title="Role information"
          >
            <RoleIcon className={`w-4 h-4 ${factionAccent}`} aria-hidden="true" />
            <Info className="w-3.5 h-3.5 text-[#A9A9B1]" aria-hidden="true" />
          </button>
        </div>

        <div className="pb-3.5 border-b-2 border-dashed border-[#464652]">
          <h3 className="font-display text-3xl text-[#F4ECDA] leading-tight">{role.roleName}</h3>
          {role.promotedToAssassin && (
            <p className="mt-1.5 font-mono text-xs text-[#EE8C93]">
              Promoted to lead the Imposter faction.
            </p>
          )}
          <p className="mt-2 text-sm text-[#E8D9B7] leading-relaxed">{role.description}</p>
          {activeInfo === 'role' && (
            <div className="mt-3 p-3 rounded-[2px] bg-[#17191F] border-2 border-[#B58A4A]/70 text-xs text-[#E8D9B7] leading-relaxed">
              <span className="font-semibold text-[#D7B273]">Role Guide:</span> {role.winCondition}
              {role.specialInstructions ? ` ${role.specialInstructions}` : ''}
            </div>
          )}
        </div>

        <div className="space-y-1.5">
          <button
            type="button"
            onClick={() => onSelectInfo(activeInfo === 'ability' ? null : 'ability')}
            className="w-full min-h-[40px] text-left flex items-center justify-between gap-2 rounded-[2px] px-2.5 py-1.5 bg-[#17191F]/80 border border-[#464652] hover:border-[#B58A4A] transition-colors"
            aria-label="Toggle ability instructions"
          >
            <span className="font-pixel text-[10px] uppercase tracking-wider text-[#D7B273] flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Ability · {role.abilityName}</span>
            </span>
            <Info className="w-3.5 h-3.5 text-[#A9A9B1] shrink-0" aria-hidden="true" />
          </button>
          <p className="text-xs text-[#A9A9B1] leading-relaxed pt-0.5">{role.abilityDescription}</p>
          {activeInfo === 'ability' && (
            <div className="p-2.5 rounded-[2px] bg-[#17191F] border border-[#555666] text-xs text-[#E8D9B7] leading-relaxed">
              {role.abilityDescription}
              {role.usesRemaining !== undefined
                ? ` Remaining uses: ${role.usesRemaining}.`
                : ' Usable during eligible night phases.'}
            </div>
          )}
          {role.usesRemaining !== undefined && (
            <p className="font-mono text-xs text-[#D7B273] tabular-nums pt-0.5">
              Uses remaining: {role.usesRemaining}
            </p>
          )}
          {role.roleId === 'assassin' && (
            <p className="font-mono text-[11px] text-[#EE8C93] pt-0.5">
              Rule: Night 1 Truce blocks attacks on the first night.
            </p>
          )}
          {role.roleId === 'doctor' && (
            <p className="font-mono text-[11px] text-[#8ED0A6] pt-0.5">
              Rule: Cannot protect the same guest two consecutive nights.
            </p>
          )}
          {role.roleId === 'sheriff' && (
            <p className="font-mono text-[11px] text-[#95BCE5] pt-0.5">
              Cooldown: Recharges for 1 night after every Suspicion Check.
            </p>
          )}
          {role.roleId === 'psychic' && (
            <p className="font-mono text-[11px] text-[#95BCE5] pt-0.5">
              Condition: Requires at least one eliminated guest.
            </p>
          )}
        </div>

        {role.specialInstructions && (
          <div className="pt-3 border-t-2 border-dashed border-[#464652] space-y-1">
            <p className="font-pixel text-[10px] uppercase tracking-wider text-[#D7B273]">
              Special Instructions
            </p>
            <p className="text-xs text-[#E8D9B7] leading-relaxed">{role.specialInstructions}</p>
          </div>
        )}

        {role.instinctCard && (
          <div className="pt-3 border-t-2 border-dashed border-[#464652] space-y-1">
            <p className="font-pixel text-[10px] uppercase tracking-wider text-[#D7B273]">
              Instinct Card · {role.instinctCard.name}{' '}
              {role.instinctCard.used ? '(Used)' : '(Available)'}
            </p>
            <p className="text-xs text-[#A9A9B1] leading-relaxed">
              {role.instinctCard.description}
            </p>
          </div>
        )}

        {role.executionerTargetName && (
          <div className="pt-3 border-t-2 border-dashed border-[#464652] space-y-1">
            <p className="font-pixel text-[10px] uppercase tracking-wider text-[#D7B273]">
              Assigned Mark
            </p>
            <p className="text-sm font-semibold text-[#F4ECDA]">{role.executionerTargetName}</p>
          </div>
        )}

        {role.fellowImposters && role.fellowImposters.length > 0 && (
          <div className="pt-3 border-t-2 border-dashed border-[#8F353B]/70 space-y-1.5">
            <p className="font-pixel text-[10px] uppercase tracking-wider text-[#EE8C93]">
              Fellow Imposters
            </p>
            <div className="space-y-1">
              {role.fellowImposters.map((ally) => (
                <p key={ally.id} className="font-mono text-xs text-[#E8D9B7]">
                  {ally.name} · {ally.roleName}
                  {!ally.isAlive ? ' (Eliminated)' : ''}
                </p>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="pt-3.5 mt-4 space-y-1">
        <PixelDivider tone={role.faction === 'imposter' ? 'crimson' : 'brass'} className="mb-3" />
        <p className="font-pixel text-[10px] uppercase tracking-wider text-[#D7B273]">Objective</p>
        <p className="text-xs text-[#E8D9B7] leading-relaxed">{role.winCondition}</p>
      </div>
    </>
  );
}

export function PrivateRoleCard({
  role,
  revealed,
  onToggleReveal,
  inlineMode = false,
}: {
  role: PrivateRolePayload;
  revealed: boolean;
  onToggleReveal: (next: boolean) => void;
  inlineMode?: boolean;
}) {
  const [activeInfo, setActiveInfo] = useState<'role' | 'ability' | null>(null);

  const surfaceClass =
    role.faction === 'imposter'
      ? 'border-[#8F353B] bg-[#2B2126]'
      : role.faction === 'independent'
      ? 'border-[#B58A4A] bg-[#2D2820]'
      : 'border-[#5E86B0] bg-[#242933]';

  // Accessible non-flipping layout used on desktop Role Briefing
  if (inlineMode) {
    return (
      <div className={`w-full rounded-[2px] border-2 ${surfaceClass} p-6 shadow-[0_4px_0_rgba(10,11,15,0.5)] flex flex-col justify-between`}>
        <RoleDetailsContent
          role={role}
          activeInfo={activeInfo}
          onSelectInfo={setActiveInfo}
        />
      </div>
    );
  }

  const handleToggle = () => {
    setActiveInfo(null);
    audioEngine.playCardFlip();
    onToggleReveal(!revealed);
  };

  return (
    <div className="flex flex-col items-center gap-4 sm:gap-5 py-1 sm:py-2 w-full">
      <div className="w-full max-w-[340px] perspective-card">
        <motion.div
          animate={{ rotateY: revealed ? 180 : 0 }}
          transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
          className="relative w-full min-h-[395px] sm:min-h-[455px] landscape-compact-role preserve-3d"
        >
          {/* FACE DOWN — NO overflow on the backface-hidden plane itself (fixes WebKit/mobile bleed) */}
          <div
            onClick={() => {
              if (!revealed) handleToggle();
            }}
            role="button"
            tabIndex={revealed ? -1 : 0}
            aria-label="Tap to reveal your sealed role card"
            aria-hidden={revealed}
            onKeyDown={(e) => {
              if (!revealed && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault();
                handleToggle();
              }
            }}
            style={{
              visibility: revealed ? 'hidden' : 'visible',
              pointerEvents: revealed ? 'none' : 'auto',
            }}
            className="backface-hidden card-face-front absolute inset-0 rounded-[2px] border-2 border-[#B58A4A] bg-[#17191F] shadow-[0_6px_0_rgba(10,11,15,0.65)] cursor-pointer"
          >
            <div className="relative w-full h-full rounded-[1px] overflow-hidden flex flex-col justify-end p-5">
              <img
                src={SCENE_IMAGES.card_back}
                alt="Concealed identity card"
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-cover scale-[1.1] pixel-art"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#101217]/95 via-[#101217]/30 to-transparent" />
              <div className="relative z-10 text-center space-y-1.5 bg-[#17191F]/90 border-2 border-[#B58A4A]/70 rounded-[2px] p-3">
                <p className="font-pixel text-[11px] uppercase tracking-wider text-[#D7B273]">
                  Sealed Identity
                </p>
                <p className="text-xs text-[#E8D9B7] leading-relaxed">
                  Shield your screen, then tap to turn this card over.
                </p>
              </div>
            </div>
          </div>

          {/* FACE UP — overflow-y-auto strictly lives on an inner child div */}
          <div
            aria-hidden={!revealed}
            style={{
              visibility: revealed ? 'visible' : 'hidden',
              pointerEvents: revealed ? 'auto' : 'none',
            }}
            className={`backface-hidden card-face-back absolute inset-0 rounded-[2px] border-2 ${surfaceClass} shadow-[0_6px_0_rgba(10,11,15,0.65)]`}
          >
            <div className="w-full h-full rounded-[1px] overflow-y-auto p-5 flex flex-col justify-between">
              {revealed ? (
                <RoleDetailsContent
                  role={role}
                  activeInfo={activeInfo}
                  onSelectInfo={setActiveInfo}
                />
              ) : (
                /* Never render secret strings in the DOM while concealed */
                <div className="h-full w-full" aria-hidden="true" />
              )}
            </div>
          </div>
        </motion.div>
      </div>

      <PixelButton
        variant={revealed ? 'secondary' : 'primary'}
        size="lg"
        fullWidth
        onClick={handleToggle}
        className="max-w-[340px] whitespace-nowrap"
      >
        {revealed ? (
          <>
            <EyeOff className="w-4 h-4" aria-hidden="true" />
            <span>Hide My Role</span>
          </>
        ) : (
          <>
            <Eye className="w-4 h-4" aria-hidden="true" />
            <span>Reveal My Role</span>
          </>
        )}
      </PixelButton>

      <p className="text-xs text-[#A9A9B1] text-center max-w-[320px] leading-relaxed">
        Navigating away from this screen automatically conceals your card again.
      </p>
    </div>
  );
}
