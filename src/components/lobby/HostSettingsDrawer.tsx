import type { RoleId, RoomSettings } from '../../../shared/types.ts';
import {
  getBalancedRoleCounts,
  ROLE_REGISTRY,
  summarizeRoleComposition,
  SUPPORTED_MAX_PLAYERS,
  SUPPORTED_MIN_PLAYERS,
} from '../../../game/roles/roleRegistry.ts';
import { PixelDivider, PixelPanel, StatusTag } from '../ui/PixelUI.tsx';

export function HostSettingsPanel({
  settings,
  playerCount,
  isHost,
  onUpdate,
  saving,
}: {
  settings: RoomSettings;
  playerCount: number;
  isHost: boolean;
  onUpdate: (patch: Partial<RoomSettings>) => Promise<void>;
  saving: boolean;
}) {
  const playerOptions = Array.from(
    { length: SUPPORTED_MAX_PLAYERS - SUPPORTED_MIN_PLAYERS + 1 },
    (_, i) => SUPPORTED_MIN_PLAYERS + i
  );
  const effectiveCount = Math.max(
    settings.minPlayers,
    Math.min(settings.maxPlayers, playerCount)
  );
  const previewCounts = getBalancedRoleCounts(effectiveCount);
  const summary = summarizeRoleComposition(previewCounts);
  const isAtActualCount =
    playerCount >= settings.minPlayers && playerCount <= settings.maxPlayers;

  const handleMinChange = (value: number) => {
    if (value > settings.maxPlayers) {
      void onUpdate({ minPlayers: value, maxPlayers: value });
    } else {
      void onUpdate({ minPlayers: value });
    }
  };

  const handleMaxChange = (value: number) => {
    if (value < settings.minPlayers) {
      void onUpdate({ minPlayers: value, maxPlayers: value });
    } else {
      void onUpdate({ maxPlayers: value });
    }
  };

  return (
    <PixelPanel tone="slate" className="p-4 sm:p-5 space-y-5">
      <div className="space-y-1">
        <p className="font-pixel text-[11px] uppercase tracking-wider text-[#D7B273]">
          Room Rules
        </p>
        <h3 className="font-display text-2xl text-[#F4ECDA]">Match Configuration</h3>
        <p className="text-xs text-[#A9A9B1] leading-relaxed">
          {isHost
            ? 'Set player bounds and adjust phase pacing. Roles auto-balance on match start.'
            : 'Configured by the host. Roles auto-balance for everyone seated at match start.'}
        </p>
      </div>

      {/* Min/Max Player Range */}
      <div className="space-y-3">
        <p className="font-pixel text-[11px] uppercase tracking-wider text-[#E8D9B7]">
          Player Range
        </p>
        <div className="grid grid-cols-2 gap-3">
          <label className="space-y-1.5 block">
            <span className="font-mono text-xs text-[#A9A9B1] block">Minimum Players</span>
            <select
              disabled={!isHost || saving}
              value={settings.minPlayers}
              onChange={(e) => handleMinChange(Number(e.target.value))}
              className="w-full min-h-[44px] rounded-[2px] bg-[#17191F] border-2 border-[#464652] px-3 text-base sm:text-xs text-[#F4ECDA] tabular-nums focus:border-[#D7B273] disabled:opacity-60"
            >
              {playerOptions.map((n) => (
                <option key={n} value={n}>
                  {n} Players
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1.5 block">
            <span className="font-mono text-xs text-[#A9A9B1] block">Maximum Players</span>
            <select
              disabled={!isHost || saving}
              value={settings.maxPlayers}
              onChange={(e) => handleMaxChange(Number(e.target.value))}
              className="w-full min-h-[44px] rounded-[2px] bg-[#17191F] border-2 border-[#464652] px-3 text-base sm:text-xs text-[#F4ECDA] tabular-nums focus:border-[#D7B273] disabled:opacity-60"
            >
              {playerOptions
                .filter((n) => n >= Math.max(settings.minPlayers, playerCount))
                .map((n) => (
                  <option key={n} value={n}>
                    {n} Players
                  </option>
                ))}
            </select>
          </label>
        </div>

        {/* Auto-balanced role composition preview */}
        <div className="p-3 bg-[#17191F] border border-[#464652] rounded-[2px] space-y-1.5 text-xs text-[#A9A9B1] leading-relaxed">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[#E8D9B7]">
            <span className="font-mono tabular-nums">
              {isAtActualCount
                ? `Auto-balanced for ${effectiveCount} seated players`
                : `Preview at ${effectiveCount} players (minimum to start)`}
            </span>
            <span className="font-mono text-[11px] text-[#D7B273] tabular-nums">
              {summary.crew} Crew · {summary.imposter} Imposter{summary.imposter === 1 ? '' : 's'}
              {summary.independent > 0 ? ` · ${summary.independent} Independent` : ''}
            </span>
          </div>
          <p className="text-[#A9A9B1]">
            {Object.entries(previewCounts)
              .filter(([, count]) => (count ?? 0) > 0)
              .map(([roleId, count]) => `${count}× ${ROLE_REGISTRY[roleId as RoleId]?.name ?? roleId}`)
              .join(' · ')}
          </p>
        </div>
      </div>

      <PixelDivider />

      {/* Timers */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <label className="space-y-2 block">
          <span className="text-xs text-[#E8D9B7] flex justify-between gap-2">
            <span>Discussion</span>
            <span className="font-mono tabular-nums text-[#D7B273] font-semibold">
              {settings.discussionDurationSec}s
            </span>
          </span>
          <input
            type="range"
            min={30}
            max={300}
            step={15}
            disabled={!isHost || saving}
            value={settings.discussionDurationSec}
            onChange={(e) => onUpdate({ discussionDurationSec: Number(e.target.value) })}
            className="w-full min-h-[28px]"
          />
        </label>

        <div className="space-y-1.5">
          <span className="text-xs text-[#E8D9B7] flex items-center justify-between gap-2">
            <span>Voting</span>
            <StatusTag tone="info">Untimed</StatusTag>
          </span>
          <p className="text-xs text-[#A9A9B1] leading-snug pt-0.5">
            One sealed, final vote per eligible guest.
          </p>
        </div>

        <label className="space-y-2 block">
          <span className="text-xs text-[#E8D9B7] flex justify-between gap-2">
            <span>Shared Night</span>
            <span className="font-mono tabular-nums text-[#D7B273] font-semibold">
              {settings.nightActionDurationSec}s
            </span>
          </span>
          <input
            type="range"
            min={15}
            max={90}
            step={5}
            disabled={!isHost || saving}
            value={settings.nightActionDurationSec}
            onChange={(e) => onUpdate({ nightActionDurationSec: Number(e.target.value) })}
            className="w-full min-h-[28px]"
          />
        </label>
      </div>

      <PixelDivider />

      {/* Rule toggles */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {[
          {
            key: 'revealRoleOnElimination' as const,
            label: 'Reveal exact role on elimination',
            val: settings.revealRoleOnElimination,
          },
          {
            key: 'tieEliminatesNobody' as const,
            label: 'Tie vote results in no elimination',
            val: settings.tieEliminatesNobody,
          },
          {
            key: 'imposterChatEnabled' as const,
            label: 'Private Imposter faction chat',
            val: settings.imposterChatEnabled,
          },
          {
            key: 'allowInstinctCards' as const,
            label: 'Deal Instinct Cards to Crew',
            val: settings.allowInstinctCards,
          },
        ].map((item) => (
          <button
            key={item.key}
            type="button"
            disabled={!isHost || saving}
            aria-pressed={item.val}
            onClick={() => onUpdate({ [item.key]: !item.val })}
            className={`min-h-[48px] flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-[2px] border-2 text-left transition-colors disabled:opacity-60 ${
              item.val
                ? 'bg-[#222B27] border-[#5F9E78] hover:border-[#8ED0A6]'
                : 'bg-[#17191F] border-[#464652] hover:border-[#636373]'
            }`}
          >
            <span className="text-xs text-[#E8D9B7] leading-snug">{item.label}</span>
            <StatusTag tone={item.val ? 'success' : 'muted'} className="shrink-0">
              {item.val ? 'On' : 'Off'}
            </StatusTag>
          </button>
        ))}
      </div>
    </PixelPanel>
  );
}
