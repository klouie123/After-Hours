import { useState } from 'react';
import { ArrowLeft, AlertCircle, SlidersHorizontal, User } from 'lucide-react';
import {
  AVATAR_OPTIONS,
  normalizeGameMode,
  type AvatarId,
  type GameMode,
} from '../../shared/types.ts';
import {
  getBalancedRoleCounts,
  summarizeRoleComposition,
  SUPPORTED_MAX_PLAYERS,
  SUPPORTED_MIN_PLAYERS,
} from '../../game/roles/roleRegistry.ts';
import { AvatarGlyph } from '../components/shared/AvatarGlyph.tsx';
import { SceneBackdrop } from '../components/shared/SceneBackdrop.tsx';
import { PixelButton, PixelNotice, PixelPanel, StatusTag } from '../components/ui/PixelUI.tsx';

export function CreateRoomPage({
  initialMode = '2d',
  onBack,
  onCreate,
}: {
  initialMode?: GameMode;
  onBack: () => void;
  onCreate: (params: {
    hostName: string;
    hostAvatar: AvatarId;
    minPlayers: number;
    maxPlayers: number;
    gameMode: GameMode;
  }) => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [avatar, setAvatar] = useState<AvatarId>('lantern');
  const [gameMode, setGameMode] = useState<GameMode>(() => normalizeGameMode(initialMode));
  const [minPlayers, setMinPlayers] = useState<number>(SUPPORTED_MIN_PLAYERS);
  const [maxPlayers, setMaxPlayers] = useState<number>(SUPPORTED_MAX_PLAYERS);
  const [mobileSection, setMobileSection] = useState<'identity' | 'range'>('identity');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const playerOptions = Array.from(
    { length: SUPPORTED_MAX_PLAYERS - SUPPORTED_MIN_PLAYERS + 1 },
    (_, i) => SUPPORTED_MIN_PLAYERS + i
  );
  const minPreview = summarizeRoleComposition(getBalancedRoleCounts(minPlayers));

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
      setMobileSection('identity');
      setError('Enter your display name to host the room.');
      return;
    }
    if (
      minPlayers < SUPPORTED_MIN_PLAYERS ||
      maxPlayers > SUPPORTED_MAX_PLAYERS ||
      minPlayers > maxPlayers
    ) {
      setMobileSection('range');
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
        gameMode,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create room.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="h-[100dvh] md:h-auto md:min-h-[100dvh] overflow-hidden md:overflow-visible relative bg-[#17191F] text-[#E8D9B7] flex flex-col md:flex-row md:items-center md:justify-center px-safe py-2.5 md:p-10 pt-safe pb-safe">
      <SceneBackdrop scene="manor_night" overlayStrength="heavy" />

      <PixelPanel
        tone="brass"
        className="relative z-10 w-full max-w-2xl flex-1 md:flex-initial min-h-0 flex flex-col p-3.5 sm:p-6 md:p-9 my-0 md:my-auto overflow-hidden md:overflow-visible"
      >
        {/* Top compact bar */}
        <div className="shrink-0 flex items-center justify-between gap-2 pb-2.5 md:pb-4">
          <button
            type="button"
            onClick={onBack}
            className="min-h-[44px] inline-flex items-center gap-1.5 font-mono text-xs text-[#A9A9B1] hover:text-[#F4ECDA] transition-colors pr-2"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Back</span>
          </button>

          <div className="flex items-center gap-2">
            <StatusTag tone={gameMode === '3d' ? 'info' : 'brass'}>
              {gameMode === '3d' ? '3D Preview' : '2D Classic'}
            </StatusTag>
            <span className="md:hidden font-mono text-[11px] text-[#D7B273] tabular-nums">
              {minPlayers}–{maxPlayers} Guests
            </span>
          </div>
        </div>

        <div className="shrink-0 space-y-1 pb-2.5 md:pb-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-pixel text-[10px] md:text-[11px] uppercase tracking-wider text-[#D7B273]">
              Host Setup
            </p>
            <div
              className="inline-flex items-center gap-1 p-0.5 bg-[#101217] border border-[#464652] rounded-[2px]"
              role="group"
              aria-label="Room display mode"
            >
              {(['2d', '3d'] as const).map((modeOption) => {
                const active = gameMode === modeOption;
                return (
                  <button
                    key={modeOption}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setGameMode(modeOption)}
                    className={`min-h-[30px] px-2.5 font-mono text-[11px] rounded-[2px] whitespace-nowrap transition-colors ${
                      active
                        ? 'bg-[#B58A4A] text-[#101217] font-semibold'
                        : 'text-[#A9A9B1] hover:text-[#F4ECDA]'
                    }`}
                  >
                    {modeOption === '2d' ? '2D Lobby' : '3D Lobby'}
                  </button>
                );
              })}
            </div>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl md:text-4xl text-[#F4ECDA] leading-tight">
            Create Private Room
          </h1>
          <p className="text-xs sm:text-sm text-[#A9A9B1] leading-snug">
            As host, you still play the match with your own random secret identity. Room mode locks on creation.
          </p>
        </div>

        {/* Mobile section tabs to keep fixed-height setup zero-scroll on 320px-412px */}
        <div
          className="md:hidden shrink-0 grid grid-cols-2 gap-1 p-1 mb-3 bg-[#101217] border-2 border-[#464652] rounded-[2px]"
          role="tablist"
          aria-label="Room creation steps"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mobileSection === 'identity'}
            onClick={() => setMobileSection('identity')}
            className={`min-h-[42px] px-2 flex items-center justify-center gap-1.5 font-pixel text-[10px] uppercase rounded-[2px] border-2 transition-colors whitespace-nowrap ${
              mobileSection === 'identity'
                ? 'bg-[#3A3022] border-[#B58A4A] text-[#F4ECDA]'
                : 'border-transparent text-[#A9A9B1] hover:text-[#F4ECDA]'
            }`}
          >
            <User className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Host &amp; Emblem</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mobileSection === 'range'}
            onClick={() => setMobileSection('range')}
            className={`min-h-[42px] px-2 flex items-center justify-center gap-1.5 font-pixel text-[10px] uppercase rounded-[2px] border-2 transition-colors whitespace-nowrap ${
              mobileSection === 'range'
                ? 'bg-[#3A3022] border-[#B58A4A] text-[#F4ECDA]'
                : 'border-transparent text-[#A9A9B1] hover:text-[#F4ECDA]'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Room Rules</span>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 min-h-0 flex flex-col justify-between gap-3 md:gap-6">
          <div className="flex-1 min-h-0 overflow-y-auto md:overflow-visible overscroll-contain space-y-4 md:space-y-6 pr-0.5 md:pr-0">
            {/* Section 1: Host Identity & Emblem */}
            <div className={mobileSection === 'identity' ? 'space-y-4' : 'hidden md:block space-y-5'}>
              <div className="space-y-1.5">
                <label htmlFor="host-name" className="font-pixel text-[10px] md:text-[11px] uppercase tracking-wider text-[#E8D9B7] block">
                  Your Display Name
                </label>
                <input
                  id="host-name"
                  type="text"
                  maxLength={24}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Elena"
                  className="w-full min-h-[46px] rounded-[2px] bg-[#17191F] border-2 border-[#464652] px-3.5 text-base sm:text-sm text-[#F4ECDA] placeholder:text-[#94949F] focus:border-[#D7B273]"
                  autoFocus
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-pixel text-[10px] md:text-[11px] uppercase tracking-wider text-[#E8D9B7]">
                    Choose Your Emblem
                  </p>
                  <span className="font-mono text-[11px] text-[#D7B273] capitalize">
                    {AVATAR_OPTIONS.find((a) => a.id === avatar)?.label ?? avatar}
                  </span>
                </div>
                <div className="grid grid-cols-5 sm:grid-cols-10 gap-2">
                  {AVATAR_OPTIONS.map((opt) => {
                    const active = avatar === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        title={opt.label}
                        aria-label={opt.label}
                        aria-pressed={active}
                        onClick={() => setAvatar(opt.id)}
                        className={`min-h-[44px] rounded-[2px] border-2 flex items-center justify-center transition-colors ${
                          active
                            ? 'bg-[#3A3022] border-[#D7B273] text-[#F4ECDA]'
                            : 'bg-[#17191F] border-[#464652] text-[#A9A9B1] hover:border-[#636373] hover:text-[#E8D9B7]'
                        }`}
                      >
                        <AvatarGlyph avatar={opt.id} className="w-4 h-4" />
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Section 2: Room Player Range & Host Info */}
            <div className={mobileSection === 'range' ? 'space-y-3' : 'hidden md:block space-y-3'}>
              <p className="font-pixel text-[10px] md:text-[11px] uppercase tracking-wider text-[#E8D9B7]">
                Room Player Range
              </p>
              <div className="grid grid-cols-2 gap-3">
                <label htmlFor="min-players" className="space-y-1 block">
                  <span className="font-mono text-xs text-[#A9A9B1] block">Minimum Players</span>
                  <select
                    id="min-players"
                    value={minPlayers}
                    onChange={(e) => handleMinChange(Number(e.target.value))}
                    className="w-full min-h-[46px] rounded-[2px] bg-[#17191F] border-2 border-[#464652] px-3 text-base sm:text-sm text-[#F4ECDA] tabular-nums focus:border-[#D7B273]"
                  >
                    {playerOptions.map((n) => (
                      <option key={n} value={n}>
                        {n} Players
                      </option>
                    ))}
                  </select>
                </label>

                <label htmlFor="max-players" className="space-y-1 block">
                  <span className="font-mono text-xs text-[#A9A9B1] block">Maximum Players</span>
                  <select
                    id="max-players"
                    value={maxPlayers}
                    onChange={(e) => handleMaxChange(Number(e.target.value))}
                    className="w-full min-h-[46px] rounded-[2px] bg-[#17191F] border-2 border-[#464652] px-3 text-base sm:text-sm text-[#F4ECDA] tabular-nums focus:border-[#D7B273]"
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

              <div className="p-2.5 rounded-[2px] bg-[#17191F] border border-[#464652] space-y-1">
                <p className="font-mono text-[11px] text-[#D7B273] tabular-nums">
                  At {minPlayers} seated: {minPreview.crew} Crew · {minPreview.imposter} Imposter
                  {minPreview.imposter === 1 ? '' : 's'}
                  {minPreview.independent > 0 ? ` · ${minPreview.independent} Indep` : ''}
                </p>
                <p className="text-xs text-[#A9A9B1] leading-relaxed">
                  You can start anytime once {minPlayers} guests are seated (up to {maxPlayers}). Full host settings, timers, and bot controls open directly inside the room lobby.
                </p>
              </div>
            </div>
          </div>

          {/* Persistent Bottom Action Footer */}
          <div className="shrink-0 space-y-2 pt-1">
            {error && (
              <PixelNotice tone="error" icon={<AlertCircle className="w-4 h-4 text-[#EE8C93]" aria-hidden="true" />}>
                {error}
              </PixelNotice>
            )}

            <PixelButton type="submit" variant="primary" size="lg" fullWidth disabled={submitting}>
              {submitting ? 'Opening Room...' : 'Open Private Room'}
            </PixelButton>
          </div>
        </form>
      </PixelPanel>
    </div>
  );
}
