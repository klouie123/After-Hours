import { Crown, Check, Bot, Trash2, Flame, Clock, Skull, WifiOff, Heart } from 'lucide-react';
import type {
  BotDifficulty,
  BotPersonality,
  BotProfile,
  Faction,
  HostBotConfigView,
  PrivateRolePayload,
  PublicPlayer,
} from '../../../shared/types.ts';
import {
  BOT_DIFFICULTIES,
  BOT_DIFFICULTY_LABELS,
  BOT_PERSONALITIES,
  BOT_PERSONALITY_LABELS,
} from '../../../shared/botConfig.ts';
import { ROLE_REGISTRY } from '../../../game/roles/roleRegistry.ts';
import { AvatarGlyph } from '../shared/AvatarGlyph.tsx';
import { PixelPanel, StatusTag } from '../ui/PixelUI.tsx';

export function PlayerListPanel({
  players,
  self,
  isLobby,
  canTransferHost,
  onTransferHost,
  canManageBots,
  hostBotConfig,
  onUpdateBotConfig,
  onUpdateBotProfile,
  onRemoveBot,
  busy,
  selfRoleName,
  selfFaction,
  fellowImposters,
}: {
  players: PublicPlayer[];
  self: PublicPlayer | null;
  isLobby: boolean;
  canTransferHost: boolean;
  onTransferHost?: (playerId: string) => Promise<void>;
  canManageBots?: boolean;
  hostBotConfig?: HostBotConfigView;
  onUpdateBotConfig?: (
    playerId: string,
    patch: { profile?: BotProfile; difficulty?: BotDifficulty; personality?: BotPersonality }
  ) => Promise<void>;
  onUpdateBotProfile?: (playerId: string, profile: BotProfile) => Promise<void>;
  onRemoveBot?: (playerId: string) => Promise<void>;
  busy?: boolean;
  selfRoleName?: string;
  selfFaction?: Faction;
  fellowImposters?: PrivateRolePayload['fellowImposters'];
}) {
  const showImposterRoster = Boolean(
    !isLobby &&
      self?.isAlive &&
      selfFaction === 'imposter' &&
      Array.isArray(fellowImposters)
  );
  const allyById = new Map(
    showImposterRoster && fellowImposters
      ? fellowImposters.map((ally) => [ally.id, ally])
      : []
  );

  return (
    <div className="space-y-3">
      {showImposterRoster && self && (
        <PixelPanel tone="crimson" className="p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-pixel text-[11px] uppercase tracking-wider text-[#EE8C93]">
              <Flame className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Private Imposter Roster</span>
            </div>
            <span className="font-mono text-[11px] text-[#A9A9B1]">
              Visible only to living Imposters
            </span>
          </div>
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs px-3 py-2 rounded-[2px] bg-[#17191F] border border-[#8F353B]/70">
              <span className="font-medium text-[#F4ECDA] truncate">
                {self.name} (You)
              </span>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <span className="font-mono text-[#EE8C93]">Imposter · {selfRoleName ?? 'Imposter'}</span>
                <span aria-hidden="true" className="text-[#94949F]">·</span>
                <span className="font-mono text-[#8ED0A6]">Alive</span>
              </div>
            </div>
            {(fellowImposters ?? []).map((ally) => (
              <div
                key={ally.id}
                className="flex flex-wrap items-center justify-between gap-2 text-xs px-3 py-2 rounded-[2px] bg-[#17191F] border border-[#8F353B]/55"
              >
                <span
                  className={`font-medium truncate ${
                    ally.isAlive ? 'text-[#F4ECDA]' : 'line-through text-[#A9A9B1]'
                  }`}
                >
                  {ally.name}
                </span>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <span className="font-mono text-[#EE8C93]">Imposter · {ally.roleName}</span>
                  <span aria-hidden="true" className="text-[#94949F]">·</span>
                  <span className={`font-mono ${ally.isAlive ? 'text-[#8ED0A6]' : 'text-[#A9A9B1]'}`}>
                    {ally.isAlive ? 'Alive' : 'Eliminated'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </PixelPanel>
      )}

      <div className="space-y-2">
        {players.map((p) => {
          const isMe = self?.id === p.id;
          const isBot = Boolean(p.isBot);
          const ally = allyById.get(p.id);
          const isSelfImposter = showImposterRoster && isMe;

          const cardToneClass = !p.isAlive
            ? `bg-[#1C1E25] ${ally ? 'border-[#8F353B]/60 opacity-85' : 'border-[#3C3D48] opacity-75'}`
            : isSelfImposter || ally
            ? 'bg-[#2B2126] border-[#8F353B]'
            : isMe
            ? 'bg-[#292A31] border-[#B58A4A]'
            : 'bg-[#292A31] border-[#464652]';

          return (
            <div
              key={p.id}
              className={`flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 px-3.5 py-3 rounded-[2px] border-2 transition-colors ${cardToneClass}`}
            >
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <span className="w-10 h-10 rounded-[2px] bg-[#17191F] border-2 border-[#464652] flex items-center justify-center shrink-0 text-[#D7B273]">
                  <AvatarGlyph avatar={p.avatar} className="w-5 h-5" />
                </span>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5 text-sm text-[#F4ECDA]">
                    <span className={`font-semibold truncate ${!p.isAlive ? 'line-through text-[#A9A9B1]' : ''}`}>
                      {p.name}
                    </span>
                    {isMe && <StatusTag tone="brass">You</StatusTag>}
                    {p.isHost && (
                      <StatusTag tone="info" icon={<Crown className="w-3 h-3 shrink-0" aria-hidden="true" />}>
                        Host
                      </StatusTag>
                    )}
                    {isBot && (
                      <StatusTag tone="neutral" icon={<Bot className="w-3 h-3 shrink-0" aria-hidden="true" />}>
                        BOT
                      </StatusTag>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#A9A9B1]">
                    {isLobby ? (
                      p.isReady ? (
                        <StatusTag tone="success" icon={<Check className="w-3 h-3 shrink-0" aria-hidden="true" />}>
                          Ready
                        </StatusTag>
                      ) : (
                        <StatusTag tone="muted" icon={<Clock className="w-3 h-3 shrink-0" aria-hidden="true" />}>
                          Not ready
                        </StatusTag>
                      )
                    ) : p.isAlive ? (
                      <StatusTag tone="success" icon={<Heart className="w-3 h-3 shrink-0" aria-hidden="true" />}>
                        ALIVE
                      </StatusTag>
                    ) : (
                      <StatusTag tone={p.eliminationReason === 'day_vote' ? 'brass' : 'crimson'} icon={<Skull className="w-3 h-3 shrink-0" aria-hidden="true" />}>
                        {p.eliminationReason === 'day_vote' ? 'VOTED OUT' : 'KILLED'}{p.eliminatedDay ? ` (Day ${p.eliminatedDay})` : ''}{p.revealedRole ? ` · ${ROLE_REGISTRY[p.revealedRole]?.name}` : ''}
                      </StatusTag>
                    )}

                    {isSelfImposter && (
                      <StatusTag tone="crimson" icon={<Flame className="w-3 h-3 shrink-0" aria-hidden="true" />}>
                        Imposter · {selfRoleName ?? 'Imposter'}
                      </StatusTag>
                    )}

                    {ally && (
                      <StatusTag tone="crimson" icon={<Flame className="w-3 h-3 shrink-0" aria-hidden="true" />}>
                        Imposter Ally · {ally.roleName}
                      </StatusTag>
                    )}

                    {!isBot && !p.isConnected && (
                      <StatusTag tone="crimson" icon={<WifiOff className="w-3 h-3 shrink-0" aria-hidden="true" />}>
                        Reconnecting
                      </StatusTag>
                    )}

                    {!isBot && p.isConnected && (
                      <span className="font-mono text-[11px] text-[#94949F]">Connected</span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0 ml-auto">
                {isLobby && canManageBots && isBot && onUpdateBotConfig && hostBotConfig?.bots[p.id] && (
                  <>
                    <select
                      aria-label={`${p.name} difficulty`}
                      disabled={busy}
                      value={hostBotConfig.bots[p.id].difficulty}
                      onChange={(e) =>
                        onUpdateBotConfig(p.id, { difficulty: e.target.value as BotDifficulty })
                      }
                      className="min-h-[44px] sm:min-h-[38px] px-2 py-1 rounded-[2px] bg-[#17191F] border-2 border-[#464652] text-xs text-[#F4ECDA] focus:border-[#D7B273] disabled:opacity-50"
                    >
                      {BOT_DIFFICULTIES.map((level) => (
                        <option key={level} value={level}>
                          {BOT_DIFFICULTY_LABELS[level]}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label={`${p.name} personality`}
                      disabled={busy}
                      value={hostBotConfig.bots[p.id].personality}
                      onChange={(e) =>
                        onUpdateBotConfig(p.id, { personality: e.target.value as BotPersonality })
                      }
                      className="min-h-[44px] sm:min-h-[38px] px-2 py-1 rounded-[2px] bg-[#17191F] border-2 border-[#464652] text-xs text-[#F4ECDA] focus:border-[#D7B273] disabled:opacity-50"
                    >
                      {BOT_PERSONALITIES.map((trait) => (
                        <option key={trait} value={trait}>
                          {BOT_PERSONALITY_LABELS[trait]}
                        </option>
                      ))}
                    </select>
                  </>
                )}
                {isLobby && canManageBots && isBot && !onUpdateBotConfig && onUpdateBotProfile && (
                  <select
                    aria-label={`${p.name} profile`}
                    disabled={busy}
                    value={hostBotConfig?.bots[p.id]?.profile ?? 'random'}
                    onChange={(e) => onUpdateBotProfile(p.id, e.target.value as BotProfile)}
                    className="min-h-[44px] sm:min-h-[38px] px-2.5 py-1 rounded-[2px] bg-[#17191F] border-2 border-[#464652] text-xs text-[#F4ECDA] focus:border-[#D7B273] disabled:opacity-50"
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
                    className="min-w-[44px] min-h-[44px] sm:min-w-[38px] sm:min-h-[38px] px-2.5 py-1.5 rounded-[2px] text-xs text-[#A9A9B1] hover:text-[#EE8C93] bg-[#17191F] border-2 border-[#464652] hover:border-[#8F353B] flex items-center justify-center transition-colors disabled:opacity-50"
                    title={`Remove ${p.name}`}
                    aria-label={`Remove ${p.name}`}
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                )}
                {canTransferHost && !p.isHost && !isBot && onTransferHost && (
                  <button
                    type="button"
                    onClick={() => onTransferHost(p.id)}
                    className="min-h-[44px] sm:min-h-[38px] px-3 py-1.5 rounded-[2px] text-xs font-medium text-[#E8D9B7] hover:text-[#F4ECDA] bg-[#34343D] border-2 border-[#555666] hover:border-[#B58A4A] flex items-center gap-1.5 transition-colors whitespace-nowrap"
                    title={`Make ${p.name} host`}
                  >
                    <Crown className="w-3.5 h-3.5 text-[#D7B273]" aria-hidden="true" />
                    <span>Make Host</span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
