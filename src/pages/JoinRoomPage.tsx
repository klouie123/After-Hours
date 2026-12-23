import { useState } from 'react';
import { ArrowLeft, Monitor, User } from 'lucide-react';
import { AVATAR_OPTIONS, type AvatarId } from '../../shared/types.ts';
import { AvatarGlyph } from '../components/shared/AvatarGlyph.tsx';
import { SceneBackdrop } from '../components/shared/SceneBackdrop.tsx';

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
    <div className="min-h-[100dvh] relative bg-[#0A0A0C] text-[#F0EDE6] flex items-center justify-center px-safe py-6 md:p-10 pt-safe pb-safe">
      <SceneBackdrop scene="voting_hall" overlayStrength="heavy" />

      <div className="relative z-10 w-full max-w-xl bg-[#121216]/95 border border-white/10 rounded-2xl p-5 sm:p-7 md:p-9 space-y-5 sm:space-y-6 my-auto">
        <button
          type="button"
          onClick={onBack}
          className="flex items-center gap-1.5 text-xs text-[#9B968B] hover:text-[#F0EDE6] transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back</span>
        </button>

        <div className="space-y-1.5">
          <h1 className="font-display text-3xl md:text-4xl text-[#F0EDE6]">
            {mode === 'display' ? 'Connect Shared Display' : 'Enter the Gathering'}
          </h1>
          <p className="text-sm text-[#9B968B]">
            {mode === 'display'
              ? 'Public narrator screen for a TV or laptop. Never displays secret roles or votes.'
              : 'Use your room code to join privately on your phone.'}
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#18181D] rounded-lg w-full sm:w-fit">
          <button
            type="button"
            onClick={() => setMode('player')}
            className={`flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              mode === 'player' ? 'bg-[#C9A45C]/20 text-[#DFD0AE]' : 'text-[#9B968B] hover:text-[#F0EDE6]'
            }`}
          >
            <User className="w-3.5 h-3.5" />
            <span>Player</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('display')}
            className={`flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              mode === 'display' ? 'bg-[#C9A45C]/20 text-[#DFD0AE]' : 'text-[#9B968B] hover:text-[#F0EDE6]'
            }`}
          >
            <Monitor className="w-3.5 h-3.5" />
            <span>Shared Display</span>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="space-y-2">
            <label htmlFor="room-code" className="text-xs font-medium text-[#DFD0AE]">
              Room Code
            </label>
            <input
              id="room-code"
              type="text"
              maxLength={8}
              value={roomCode}
              onChange={(e) => setRoomCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
              placeholder="XXXXXX"
              className="w-full min-h-[52px] rounded-xl bg-[#18181D] border border-white/10 px-4 font-mono text-xl tracking-[0.22em] text-center text-[#F0EDE6] placeholder:text-[#6F6B63] focus:outline-none focus:border-[#C9A45C]"
              autoFocus={!roomCode}
            />
          </div>

          {mode === 'player' && (
            <>
              <div className="space-y-2">
                <label htmlFor="player-name" className="text-xs font-medium text-[#DFD0AE]">
                  Your Display Name
                </label>
                <input
                  id="player-name"
                  type="text"
                  maxLength={24}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Julian"
                  className="w-full min-h-[48px] rounded-xl bg-[#18181D] border border-white/10 px-4 text-base sm:text-sm text-[#F0EDE6] placeholder:text-[#6F6B63] focus:outline-none focus:border-[#C9A45C]"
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
            </>
          )}

          {error && <p className="text-xs text-[#E06C7C]">{error}</p>}

          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[50px] px-6 py-3 rounded-lg bg-[#C9A45C] text-[#0A0A0C] font-semibold text-sm hover:bg-[#DFD0AE] disabled:opacity-50 transition-colors"
          >
            {submitting
              ? 'Connecting...'
              : mode === 'display'
              ? 'Open Narrator Display'
              : 'Join Room'}
          </button>
        </form>
      </div>
    </div>
  );
}
