import { Crown, Check, Bot, Trash2 } from 'lucide-react';
import type { BotProfile, PublicPlayer } from '../../../shared/types.ts';
import { ROLE_REGISTRY } from '../../../game/roles/roleRegistry.ts';
import { AvatarGlyph } from '../shared/AvatarGlyph.tsx';

const BOT_PROFILE_LABELS: Record<BotProfile, string> = {
  random: 'Random',
  defensive: 'Defensive',
  aggressive: 'Aggressive',
};

export function PlayerListPanel({
  players,
  self,
  isLobby,
  canTransferHost,
  onTransferHost,
  canManageBots,
  onUpdateBotProfile,
  onRemoveBot,
  busy,
}: {
  players: PublicPlayer[];
  self: PublicPlayer | null;
  isLobby: boolean;
  canTransferHost: boolean;
  onTransferHost?: (playerId: string) => Promise<void>;
  canManageBots?: boolean;
  onUpdateBotProfile?: (playerId: string, profile: BotProfile) => Promise<void>;
  onRemoveBot?: (playerId: string) => Promise<void>;
  busy?: boolean;
}) {
  return (
    <div className="space-y-2.5">
      {players.map((p) => {
        const isMe = self?.id === p.id;
        const isBot = Boolean(p.isBot);
        return (
          <div
            key={p.id}
            className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border transition-colors ${
              !p.isAlive
                ? 'bg-[#121216]/70 border-white/5 opacity-70'
                : isMe
                ? 'bg-[#18181D] border-[#C9A45C]/30'
                : 'bg-[#18181D] border-white/8'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-10 h-10 rounded-full bg-white/5 border border-white/10 flex items-center justify-center shrink-0 text-[#DFD0AE]">
                <AvatarGlyph avatar={p.avatar} className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-sm text-[#F0EDE6]">
                  <span className={`font-medium truncate ${!p.isAlive ? 'line-through text-[#9B968B]' : ''}`}>
                    {p.name}
                  </span>
                  {isMe && <span className="text-xs text-[#C9A45C]">You</span>}
                  {isBot && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#C9A45C]">
                      <Bot className="w-3 h-3" aria-hidden="true" />
                      <span>{BOT_PROFILE_LABELS[p.botProfile ?? 'random']}</span>
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#6F6B63]">
                  {p.isHost && (
                    <>
                      <span className="text-[#DFD0AE]">Host</span>
                      <span aria-hidden="true">·</span>
                    </>
                  )}
                  {isBot && (
                    <>
                      <span className="text-[#9B968B]">QA Bot</span>
                      <span aria-hidden="true">·</span>
                    </>
                  )}
                  {isLobby ? (
                    <span className={p.isReady ? 'text-[#C9A45C]' : 'text-[#6F6B63]'}>
                      {p.isReady ? 'Ready' : 'Not ready'}
                    </span>
                  ) : (
                    <span>
                      {p.isAlive ? 'Alive' : `Eliminated${p.revealedRole ? ` · ${ROLE_REGISTRY[p.revealedRole]?.name}` : ''}`}
                    </span>
                  )}
                  {!isBot && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className={p.isConnected ? 'text-[#9B968B]' : 'text-[#E06C7C]'}>
                        {p.isConnected ? 'Connected' : 'Reconnecting'}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {isLobby && canManageBots && isBot && onUpdateBotProfile && (
                <select
                  aria-label={`${p.name} profile`}
                  disabled={busy}
                  value={p.botProfile ?? 'random'}
                  onChange={(e) => onUpdateBotProfile(p.id, e.target.value as BotProfile)}
                  className="min-h-[36px] px-2 py-1 rounded-md bg-[#121216] border border-white/10 text-xs text-[#F0EDE6] focus:border-[#C9A45C]/50 focus:outline-none disabled:opacity-50"
                >
                  <option value="random">Random</option>
                  <option value="defensive">Defensive</option>
                  <option value="aggressive">Aggressive</option>
                </select>
              )}
              {isLobby && canManageBots && isBot && onRemoveBot && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onRemoveBot(p.id)}
                  className="px-2.5 py-1.5 min-h-[36px] rounded-md text-xs text-[#9B968B] hover:text-[#E06C7C] border border-white/10 hover:border-[#E06C7C]/40 flex items-center gap-1 transition-colors disabled:opacity-50"
                  title={`Remove ${p.name}`}
                  aria-label={`Remove ${p.name}`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
              {isLobby && p.isReady && !isBot && (
                <Check className="w-4 h-4 text-[#C9A45C]" aria-label="Ready" />
              )}
              {canTransferHost && !p.isHost && !isBot && onTransferHost && (
                <button
                  type="button"
                  onClick={() => onTransferHost(p.id)}
                  className="px-2.5 py-1.5 min-h-[36px] rounded-md text-xs text-[#9B968B] hover:text-[#DFD0AE] border border-white/10 hover:border-[#C9A45C]/40 flex items-center gap-1 transition-colors whitespace-nowrap"
                  title={`Make ${p.name} host`}
                >
                  <Crown className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Make Host</span>
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
