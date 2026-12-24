import type { RoleId, RoomSettings } from '../../../shared/types.ts';
import {
  getBalancedRoleCounts,
  ROLE_REGISTRY,
  summarizeRoleComposition,
  SUPPORTED_MAX_PLAYERS,
  SUPPORTED_MIN_PLAYERS,
} from '../../../game/roles/roleRegistry.ts';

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
    <div className="bg-[#18181D] border border-white/10 rounded-2xl p-5 space-y-6">
      <div className="space-y-1">
        <h3 className="font-display text-2xl text-[#F0EDE6]">Match Configuration</h3>
        <p className="text-xs text-[#9B968B]">
          {isHost
            ? 'Set player bounds and adjust phase pacing. Roles auto-balance on match start.'
            : 'Configured by the host. Roles auto-balance for everyone seated at match start.'}
        </p>
      </div>

      {/* Min/Max Player Range */}
      <div className="space-y-3">
        <p className="text-xs font-medium text-[#DFD0AE]">Player Range</p>
        <div className="grid grid-cols-2 gap-3">
          <label className="space-y-1.5 block">
            <span className="text-[11px] text-[#9B968B] block">Minimum Players</span>
            <select
              disabled={!isHost || saving}
              value={settings.minPlayers}
              onChange={(e) => handleMinChange(Number(e.target.value))}
              className="w-full min-h-[44px] rounded-xl bg-[#121216] border border-white/10 px-3 text-base sm:text-xs text-[#F0EDE6] tabular-nums focus:outline-none focus:border-[#C9A45C] disabled:opacity-60"
            >
              {playerOptions.map((n) => (
                <option key={n} value={n}>
                  {n} Players
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1.5 block">
            <span className="text-[11px] text-[#9B968B] block">Maximum Players</span>
            <select
              disabled={!isHost || saving}
              value={settings.maxPlayers}
              onChange={(e) => handleMaxChange(Number(e.target.value))}
              className="w-full min-h-[44px] rounded-xl bg-[#121216] border border-white/10 px-3 text-base sm:text-xs text-[#F0EDE6] tabular-nums focus:outline-none focus:border-[#C9A45C] disabled:opacity-60"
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

        {/* Clean inline auto-balanced role composition preview */}
        <div className="pt-2 space-y-1 text-xs text-[#9B968B] leading-relaxed">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[#CFCAC0]">
            <span className="tabular-nums">
              {isAtActualCount
                ? `Auto-balanced for ${effectiveCount} seated players`
                : `Preview at ${effectiveCount} players (minimum to start)`}
            </span>
            <span className="text-[11px] text-[#DFD0AE] tabular-nums">
              {summary.crew} Crew · {summary.imposter} Imposter{summary.imposter === 1 ? '' : 's'}
              {summary.independent > 0 ? ` · ${summary.independent} Independent` : ''}
            </span>
          </div>
          <p>
            {Object.entries(previewCounts)
              .filter(([, count]) => (count ?? 0) > 0)
              .map(([roleId, count]) => `${count}× ${ROLE_REGISTRY[roleId as RoleId]?.name ?? roleId}`)
              .join(' · ')}
          </p>
        </div>
      </div>

      {/* Timers */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-white/10">
        <label className="space-y-1.5 block">
          <span className="text-xs text-[#CFCAC0] flex justify-between">
            <span>Discussion</span>
            <span className="font-mono tabular-nums text-[#DFD0AE]">{settings.discussionDurationSec}s</span>
          </span>
          <input
            type="range"
            min={30}
            max={300}
            step={15}
            disabled={!isHost || saving}
            value={settings.discussionDurationSec}
            onChange={(e) => onUpdate({ discussionDurationSec: Number(e.target.value) })}
            className="w-full accent-[#C9A45C]"
          />
        </label>

        <div className="space-y-1.5">
          <span className="text-xs text-[#CFCAC0] flex justify-between">
            <span>Voting</span>
            <span className="text-[11px] uppercase tracking-wider text-[#DFD0AE]">Untimed</span>
          </span>
          <p className="text-[11px] text-[#9B968B] leading-snug pt-0.5">
            One sealed, final vote per eligible guest.
          </p>
        </div>

        <label className="space-y-1.5 block">
          <span className="text-xs text-[#CFCAC0] flex justify-between">
            <span>Shared Night</span>
            <span className="font-mono tabular-nums text-[#DFD0AE]">{settings.nightActionDurationSec}s</span>
          </span>
          <input
            type="range"
            min={15}
            max={90}
            step={5}
            disabled={!isHost || saving}
            value={settings.nightActionDurationSec}
            onChange={(e) => onUpdate({ nightActionDurationSec: Number(e.target.value) })}
            className="w-full accent-[#C9A45C]"
          />
        </label>
      </div>

      {/* Rule toggles */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-4 border-t border-white/10">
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
            onClick={() => onUpdate({ [item.key]: !item.val })}
            className="min-h-[44px] flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-[#121216] border border-white/8 text-left disabled:opacity-60"
          >
            <span className="text-xs text-[#CFCAC0]">{item.label}</span>
            <span className={`text-xs font-medium ${item.val ? 'text-[#C9A45C]' : 'text-[#6F6B63]'}`}>
              {item.val ? 'On' : 'Off'}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
