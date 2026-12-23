import { useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { AVATAR_OPTIONS, type AvatarId, type PresetKey } from '../../shared/types.ts';
import { ROLE_PRESETS } from '../../game/roles/roleRegistry.ts';
import { AvatarGlyph } from '../components/shared/AvatarGlyph.tsx';
import { SceneBackdrop } from '../components/shared/SceneBackdrop.tsx';

export function CreateRoomPage({
  onBack,
  onCreate,
}: {
  onBack: () => void;
  onCreate: (params: { hostName: string; hostAvatar: AvatarId; preset: PresetKey }) => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [avatar, setAvatar] = useState<AvatarId>('lantern');
  const [preset, setPreset] = useState<PresetKey>(6);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const presets: PresetKey[] = [6, 8, 10, 12, 15, 20];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Enter your display name to host the room.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onCreate({ hostName: name.trim(), hostAvatar: avatar, preset });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create room.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-[100dvh] relative bg-[#0A0A0C] text-[#F0EDE6] flex items-center justify-center px-safe py-6 md:p-10 pt-safe pb-safe">
      <SceneBackdrop scene="manor_night" overlayStrength="heavy" />

      <div className="relative z-10 w-full max-w-2xl bg-[#121216]/95 border border-white/10 rounded-2xl p-5 sm:p-7 md:p-9 space-y-5 sm:space-y-6 my-auto">
        <button
          type="button"
          onClick={onBack}
          className="flex items-center gap-1.5 text-xs text-[#9B968B] hover:text-[#F0EDE6] transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back</span>
        </button>

        <div className="space-y-1.5">
          <h1 className="font-display text-3xl md:text-4xl text-[#F0EDE6]">Create Private Room</h1>
          <p className="text-sm text-[#9B968B]">
            As host, you still play the match with your own random secret identity.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="space-y-2">
            <label htmlFor="host-name" className="text-xs font-medium text-[#DFD0AE]">
              Your Display Name
            </label>
            <input
              id="host-name"
              type="text"
              maxLength={24}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Elena"
              className="w-full min-h-[48px] rounded-xl bg-[#18181D] border border-white/10 px-4 text-base sm:text-sm text-[#F0EDE6] placeholder:text-[#6F6B63] focus:outline-none focus:border-[#C9A45C]"
              autoFocus
            />
          </div>

          <div className="space-y-2">
            <p className="text-xs font-medium text-[#DFD0AE]">Choose Your Emblem</p>
            <div className="grid grid-cols-5 sm:grid-cols-10 gap-2">
              {AVATAR_OPTIONS.map((opt) => {
                const active = avatar === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    title={opt.label}
                    aria-label={opt.label}
                    onClick={() => setAvatar(opt.id)}
                    className={`min-h-[44px] rounded-xl border flex items-center justify-center transition-colors ${
                      active
                        ? 'bg-[#C9A45C]/20 border-[#C9A45C] text-[#DFD0AE]'
                        : 'bg-[#18181D] border-white/8 text-[#9B968B] hover:border-white/25'
                    }`}
                  >
                    <AvatarGlyph avatar={opt.id} className="w-4 h-4" />
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-medium text-[#DFD0AE]">Starting Role Preset</p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {presets.map((p) => {
                const active = preset === p;
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPreset(p)}
                    className={`min-h-[54px] px-3.5 py-2.5 rounded-xl border text-left transition-colors ${
                      active
                        ? 'bg-[#C9A45C]/15 border-[#C9A45C] text-[#F0EDE6]'
                        : 'bg-[#18181D] border-white/10 text-[#9B968B] hover:border-white/25'
                    }`}
                  >
                    <div className="text-xs font-semibold tabular-nums">{p} Players</div>
                    <div className="text-[11px] text-[#9B968B] truncate">
                      {ROLE_PRESETS[p].description}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {error && <p className="text-xs text-[#E06C7C]">{error}</p>}

          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[50px] px-6 py-3 rounded-lg bg-[#C9A45C] text-[#0A0A0C] font-semibold text-sm hover:bg-[#DFD0AE] disabled:opacity-50 transition-colors"
          >
            {submitting ? 'Opening Room...' : 'Open Private Room'}
          </button>
        </form>
      </div>
    </div>
  );
}
