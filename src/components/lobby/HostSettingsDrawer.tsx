import type { PresetKey, RoleId, RoomSettings } from '../../../shared/types.ts';
import { ROLE_PRESETS, ROLE_REGISTRY } from '../../../game/roles/roleRegistry.ts';

export function HostSettingsPanel({
  settings,
  isHost,
  onUpdate,
  saving,
}: {
  settings: RoomSettings;
  isHost: boolean;
  onUpdate: (patch: Partial<RoomSettings>) => Promise<void>;
  saving: boolean;
}) {
  const presets: PresetKey[] = [6, 8, 10, 12, 15, 20];
  const configuredTotal = Object.values(settings.roleCounts).reduce((s, n) => s + (n ?? 0), 0);

  return (
    <div className="bg-[#18181D] border border-white/10 rounded-2xl p-5 space-y-6">
      <div className="space-y-1">
        <h3 className="font-display text-2xl text-[#F0EDE6]">Match Configuration</h3>
        <p className="text-xs text-[#9B968B]">
          {isHost
            ? 'Select a role preset and adjust phase pacing before starting.'
            : 'Configured by the host. Everyone receives a random secret identity.'}
        </p>
      </div>

      {/* Role presets */}
      <div className="space-y-2.5">
        <p className="text-xs font-medium text-[#DFD0AE]">Role Preset</p>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {presets.map((key) => {
            const preset = ROLE_PRESETS[key];
            const active = settings.preset === key;
            return (
              <button
                key={key}
                type="button"
                disabled={!isHost || saving}
                onClick={() => onUpdate({ preset: key })}
                className={`min-h-[46px] px-3 py-2 rounded-xl border text-left transition-colors ${
                  active
                    ? 'bg-[#C9A45C]/15 border-[#C9A45C] text-[#F0EDE6]'
                    : 'bg-[#121216] border-white/10 text-[#9B968B] hover:border-white/25'
                } disabled:opacity-60`}
              >
                <div className="text-xs font-semibold tabular-nums">{key} Players</div>
                <div className="text-[11px] text-[#9B968B] truncate">{preset.description}</div>
              </button>
            );
          })}
        </div>

        {/* Clean inline role composition summary */}
        <div className="pt-2 text-xs text-[#9B968B] leading-relaxed">
          <span className="text-[#CFCAC0] tabular-nums">{configuredTotal} slots: </span>
          {Object.entries(settings.roleCounts)
            .filter(([, count]) => (count ?? 0) > 0)
            .map(([roleId, count]) => `${count}× ${ROLE_REGISTRY[roleId as RoleId]?.name ?? roleId}`)
            .join(' · ')}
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

        <label className="space-y-1.5 block">
          <span className="text-xs text-[#CFCAC0] flex justify-between">
            <span>Voting</span>
            <span className="font-mono tabular-nums text-[#DFD0AE]">{settings.votingDurationSec}s</span>
          </span>
          <input
            type="range"
            min={20}
            max={180}
            step={10}
            disabled={!isHost || saving}
            value={settings.votingDurationSec}
            onChange={(e) => onUpdate({ votingDurationSec: Number(e.target.value) })}
            className="w-full accent-[#C9A45C]"
          />
        </label>

        <label className="space-y-1.5 block">
          <span className="text-xs text-[#CFCAC0] flex justify-between">
            <span>Night Action</span>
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
