import { useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { AVATAR_OPTIONS, type AvatarId } from '../../shared/types.ts';
import {
  SUPPORTED_MAX_PLAYERS,
  SUPPORTED_MIN_PLAYERS,
} from '../../game/roles/roleRegistry.ts';
import { AvatarGlyph } from '../components/shared/AvatarGlyph.tsx';
import { SceneBackdrop } from '../components/shared/SceneBackdrop.tsx';

export function CreateRoomPage({
  onBack,
  onCreate,
}: {
  onBack: () => void;
  onCreate: (params: {
    hostName: string;
    hostAvatar: AvatarId;
    minPlayers: number;
    maxPlayers: number;
  }) => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [avatar, setAvatar] = useState<AvatarId>('lantern');
  const [minPlayers, setMinPlayers] = useState<number>(SUPPORTED_MIN_PLAYERS);
  const [maxPlayers, setMaxPlayers] = useState<number>(SUPPORTED_MAX_PLAYERS);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const playerOptions = Array.from(
    { length: SUPPORTED_MAX_PLAYERS - SUPPORTED_MIN_PLAYERS + 1 },
    (_, i) => SUPPORTED_MIN_PLAYERS + i
  );

  const handleMinChange = (value: number) => {
    setMinPlayers(value);
    if (maxPlayers < value) {
      setMaxPlayers(value);
    }
  };

  const handleMaxChange = (value: number) => {
    setMaxPlayers(value);
    if (minPlayers > value) {
      setMinPlayers(value);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Enter your display name to host the room.');
      return;
    }
    if (
      minPlayers < SUPPORTED_MIN_PLAYERS ||
      maxPlayers > SUPPORTED_MAX_PLAYERS ||
      minPlayers > maxPlayers
    ) {
      setError(
        `Choose a valid player range between ${SUPPORTED_MIN_PLAYERS} and ${SUPPORTED_MAX_PLAYERS}.`
      );
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onCreate({
        hostName: name.trim(),
        hostAvatar: avatar,
        minPlayers,
        maxPlayers,
      });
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

          <div className="space-y-3">
            <p className="text-xs font-medium text-[#DFD0AE]">Room Player Range</p>
            <div className="grid grid-cols-2 gap-3">
              <label htmlFor="min-players" className="space-y-1.5 block">
                <span className="text-[11px] text-[#9B968B] block">Minimum Players</span>
                <select
                  id="min-players"
                  value={minPlayers}
                  onChange={(e) => handleMinChange(Number(e.target.value))}
                  className="w-full min-h-[48px] rounded-xl bg-[#18181D] border border-white/10 px-3.5 text-base sm:text-sm text-[#F0EDE6] tabular-nums focus:outline-none focus:border-[#C9A45C]"
                >
                  {playerOptions.map((n) => (
                    <option key={n} value={n}>
                      {n} Players
                    </option>
                  ))}
                </select>
              </label>

              <label htmlFor="max-players" className="space-y-1.5 block">
                <span className="text-[11px] text-[#9B968B] block">Maximum Players</span>
                <select
                  id="max-players"
                  value={maxPlayers}
                  onChange={(e) => handleMaxChange(Number(e.target.value))}
                  className="w-full min-h-[48px] rounded-xl bg-[#18181D] border border-white/10 px-3.5 text-base sm:text-sm text-[#F0EDE6] tabular-nums focus:outline-none focus:border-[#C9A45C]"
                >
                  {playerOptions
                    .filter((n) => n >= minPlayers)
                    .map((n) => (
                      <option key={n} value={n}>
                        {n} Players
                      </option>
                    ))}
                </select>
              </label>
            </div>
            <p className="text-xs text-[#9B968B] leading-relaxed">
              You can start anytime once at least{' '}
              <span className="text-[#CFCAC0] tabular-nums">{minPlayers}</span> guests are seated
              (up to <span className="text-[#CFCAC0] tabular-nums">{maxPlayers}</span>). Roles
              auto-balance for the actual joined count when the match starts, including the host
              and any bots.
            </p>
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
