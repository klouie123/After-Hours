import { useState } from 'react';
import { ArrowLeft, Monitor, User, AlertCircle } from 'lucide-react';
import { AVATAR_OPTIONS, type AvatarId } from '../../shared/types.ts';
import { AvatarGlyph } from '../components/shared/AvatarGlyph.tsx';
import { SceneBackdrop } from '../components/shared/SceneBackdrop.tsx';
import { PixelButton, PixelNotice, PixelPanel } from '../components/ui/PixelUI.tsx';

export function JoinRoomPage({
  initialCode = '',
  initialMode = 'player',
  onBack,
  onJoin,
  onJoinDisplay,
}: {
  initialCode?: string;
  initialMode?: 'player' | 'display';
  onBack: () => void;
  onJoin: (params: { roomCode: string; name: string; avatar: AvatarId }) => Promise<void>;
  onJoinDisplay: (roomCode: string) => Promise<void>;
}) {
  const [mode, setMode] = useState<'player' | 'display'>(initialMode);
  const [roomCode, setRoomCode] = useState(initialCode.toUpperCase());
  const [name, setName] = useState('');
  const [avatar, setAvatar] = useState<AvatarId>('mask');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = roomCode.trim().toUpperCase();
    if (cleanCode.length < 4) {
      setError('Enter the room code shared by your host.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      if (mode === 'display') {
        await onJoinDisplay(cleanCode);
      } else {
        if (!name.trim()) {
          setError('Enter your display name.');
          setSubmitting(false);
          return;
        }
        await onJoin({ roomCode: cleanCode, name: name.trim(), avatar });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to join room.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-[100dvh] relative bg-[#17191F] text-[#E8D9B7] flex items-center justify-center px-safe py-6 md:p-10 pt-safe pb-safe">
      <SceneBackdrop scene="voting_hall" overlayStrength="heavy" />

      <PixelPanel tone="brass" className="relative z-10 w-full max-w-xl p-5 sm:p-7 md:p-9 space-y-5 sm:space-y-6 my-auto">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[44px] inline-flex items-center gap-1.5 font-mono text-xs text-[#A9A9B1] hover:text-[#F4ECDA] transition-colors pr-2"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>Back</span>
        </button>

        <div className="space-y-1.5">
          <p className="font-pixel text-[11px] uppercase tracking-wider text-[#D7B273]">
            {mode === 'display' ? 'Public Screen' : 'Guest Entry'}
          </p>
          <h1 className="font-display text-3xl md:text-4xl text-[#F4ECDA]">
            {mode === 'display' ? 'Connect Shared Display' : 'Enter the Gathering'}
          </h1>
          <p className="text-sm text-[#A9A9B1]">
            {mode === 'display'
              ? 'Public narrator screen for a TV or laptop. Never displays secret roles or votes.'
              : 'Use your room code to join privately on your phone.'}
          </p>
        </div>

        <div
          className="flex items-center gap-1 p-1 bg-[#17191F] border-2 border-[#464652] rounded-[2px] w-full sm:w-fit"
          role="tablist"
          aria-label="Join mode"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'player'}
            onClick={() => setMode('player')}
            className={`flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[44px] sm:min-h-[38px] font-pixel text-[11px] uppercase rounded-[2px] transition-colors whitespace-nowrap border-2 ${
              mode === 'player'
                ? 'bg-[#3A3022] border-[#B58A4A] text-[#F4ECDA]'
                : 'border-transparent text-[#A9A9B1] hover:text-[#F4ECDA]'
            }`}
          >
            <User className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Player</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'display'}
            onClick={() => setMode('display')}
            className={`flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[44px] sm:min-h-[38px] font-pixel text-[11px] uppercase rounded-[2px] transition-colors whitespace-nowrap border-2 ${
              mode === 'display'
                ? 'bg-[#3A3022] border-[#B58A4A] text-[#F4ECDA]'
                : 'border-transparent text-[#A9A9B1] hover:text-[#F4ECDA]'
            }`}
          >
            <Monitor className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Shared Display</span>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="space-y-2">
            <label htmlFor="room-code" className="font-pixel text-[11px] uppercase tracking-wider text-[#E8D9B7] block">
              Room Code
            </label>
            <input
              id="room-code"
              type="text"
              maxLength={8}
              value={roomCode}
              onChange={(e) => setRoomCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
              placeholder="XXXXXX"
              className="w-full min-h-[54px] rounded-[2px] bg-[#17191F] border-2 border-[#464652] px-4 font-mono text-2xl font-semibold tracking-[0.22em] text-center text-[#F4ECDA] placeholder:text-[#94949F] focus:border-[#D7B273]"
              autoFocus={!roomCode}
            />
          </div>

          {mode === 'player' && (
            <>
              <div className="space-y-2">
                <label htmlFor="player-name" className="font-pixel text-[11px] uppercase tracking-wider text-[#E8D9B7] block">
                  Your Display Name
                </label>
                <input
                  id="player-name"
                  type="text"
                  maxLength={24}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Julian"
                  className="w-full min-h-[48px] rounded-[2px] bg-[#17191F] border-2 border-[#464652] px-4 text-base sm:text-sm text-[#F4ECDA] placeholder:text-[#94949F] focus:border-[#D7B273]"
                />
              </div>

              <div className="space-y-2">
                <p className="font-pixel text-[11px] uppercase tracking-wider text-[#E8D9B7]">
                  Choose Your Emblem
                </p>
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
            </>
          )}

          {error && (
            <PixelNotice tone="error" icon={<AlertCircle className="w-4 h-4 text-[#EE8C93]" aria-hidden="true" />}>
              {error}
            </PixelNotice>
          )}

          <PixelButton type="submit" variant="primary" size="lg" fullWidth disabled={submitting}>
            {submitting
              ? 'Connecting...'
              : mode === 'display'
              ? 'Open Narrator Display'
              : 'Join Room'}
          </PixelButton>
        </form>
      </PixelPanel>
    </div>
  );
}
