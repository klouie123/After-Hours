import { useEffect, useRef } from 'react';
import { Bot, Crown, Flame, Heart, Skull, Wifi, WifiOff, X } from 'lucide-react';
import type { PrivateRolePayload, PublicPlayer } from '../../../shared/types.ts';
import { ROLE_REGISTRY } from '../../../game/roles/roleRegistry.ts';
import { AvatarGlyph } from '../shared/AvatarGlyph.tsx';
import { PixelButton, PixelDivider, PixelPanel, StatusTag } from '../ui/PixelUI.tsx';

export function PlayerDetailOverlay({
  player,
  self,
  roomCode,
  isDisplayMode = false,
  canTransferHost,
  transferring,
  onTransferHost,
  selfRoleName,
  allyInfo,
  onClose,
}: {
  player: PublicPlayer | null;
  self: PublicPlayer | null;
  roomCode: string;
  isDisplayMode?: boolean;
  canTransferHost: boolean;
  transferring: boolean;
  onTransferHost: (playerId: string) => Promise<void>;
  selfRoleName?: string;
  allyInfo?: NonNullable<PrivateRolePayload['fellowImposters']>[number];
  onClose: () => void;
}) {
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!player) return;
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      previousFocusRef.current?.focus?.();
    };
  }, [player, onClose]);

  if (!player) return null;

  const isMe = self?.id === player.id;
  const isBot = Boolean(player.isBot);
  const revealedRoleName = !player.isAlive && player.revealedRole ? ROLE_REGISTRY[player.revealedRole]?.name : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Guest dossier: ${player.name}`}
      className="fixed inset-0 z-50 bg-[#101217]/82 flex items-end sm:items-center justify-center p-3 sm:p-4 pt-safe pb-safe"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <PixelPanel
        tone={allyInfo ? 'crimson' : 'slate'}
        className="w-full max-w-sm p-4 sm:p-5 space-y-4 shadow-[0_10px_0_rgba(10,11,15,0.75)]"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-11 h-11 rounded-[2px] bg-[#17191F] border-2 border-[#B58A4A] flex items-center justify-center shrink-0 text-[#D7B273]">
              <AvatarGlyph avatar={player.avatar} className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <p className="font-pixel text-[10px] uppercase tracking-wider text-[#D7B273]">
                Guest Dossier · Room {roomCode}
              </p>
              <h3 className="font-display text-2xl text-[#F4ECDA] leading-tight truncate">
                {player.name}
              </h3>
            </div>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close guest details"
            className="min-w-[44px] min-h-[44px] rounded-[2px] border-2 border-[#464652] bg-[#17191F] text-[#E8D9B7] flex items-center justify-center hover:border-[#B58A4A] shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {isMe && <StatusTag tone="brass">You</StatusTag>}
          {player.isAlive ? (
            <StatusTag tone="success" icon={<Heart className="w-3 h-3" aria-hidden="true" />}>
              ALIVE
            </StatusTag>
          ) : (
            <StatusTag tone={player.eliminationReason === 'day_vote' ? 'brass' : 'crimson'} icon={<Skull className="w-3 h-3" aria-hidden="true" />}>
              {player.eliminationReason === 'day_vote' ? 'VOTED OUT' : 'KILLED'}{player.eliminatedDay ? ` (Day ${player.eliminatedDay})` : ''}
            </StatusTag>
          )}
          {player.isHost && (
            <StatusTag tone="info" icon={<Crown className="w-3 h-3" aria-hidden="true" />}>
              Host
            </StatusTag>
          )}
          {isBot && (
            <StatusTag tone="neutral" icon={<Bot className="w-3 h-3" aria-hidden="true" />}>
              Bot ({player.botProfile ?? 'random'})
            </StatusTag>
          )}
          {!isBot && (
            <StatusTag
              tone={player.isConnected ? 'neutral' : 'crimson'}
              icon={
                player.isConnected ? (
                  <Wifi className="w-3 h-3" aria-hidden="true" />
                ) : (
                  <WifiOff className="w-3 h-3" aria-hidden="true" />
                )
              }
            >
              {player.isConnected ? 'Connected' : 'Reconnecting'}
            </StatusTag>
          )}
        </div>

        {revealedRoleName && (
          <div className="p-3 rounded-[2px] bg-[#17191F] border border-[#464652] space-y-1">
            <p className="font-pixel text-[10px] uppercase tracking-wider text-[#A9A9B1]">
              Revealed Identity
            </p>
            <p className="font-mono text-xs text-[#F4ECDA] font-semibold">{revealedRoleName}</p>
          </div>
        )}

        {!isDisplayMode && self?.isAlive && allyInfo && (
          <div className="p-3 rounded-[2px] bg-[#3B2226] border border-[#8F353B] space-y-1">
            <p className="font-pixel text-[10px] uppercase tracking-wider text-[#EE8C93] flex items-center gap-1.5">
              <Flame className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>Imposter Ally</span>
            </p>
            <p className="font-mono text-xs text-[#F4ECDA]">{allyInfo.roleName}</p>
          </div>
        )}

        {!isDisplayMode && self?.isAlive && isMe && selfRoleName && (
          <div className="p-3 rounded-[2px] bg-[#3B2226] border border-[#8F353B] space-y-1">
            <p className="font-pixel text-[10px] uppercase tracking-wider text-[#EE8C93] flex items-center gap-1.5">
              <Flame className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>Your Imposter Identity</span>
            </p>
            <p className="font-mono text-xs text-[#F4ECDA]">{selfRoleName}</p>
          </div>
        )}

        {canTransferHost && !player.isHost && !isBot && (
          <>
            <PixelDivider tone="subtle" />
            <PixelButton
              variant="secondary"
              size="md"
              fullWidth
              disabled={transferring}
              onClick={async () => {
                await onTransferHost(player.id);
                onClose();
              }}
            >
              <Crown className="w-4 h-4 text-[#D7B273]" aria-hidden="true" />
              <span>{transferring ? 'Transferring...' : `Make ${player.name} Host`}</span>
            </PixelButton>
          </>
        )}
      </PixelPanel>
    </div>
  );
}
