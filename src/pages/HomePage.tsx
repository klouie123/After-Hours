import { useEffect, useState, type FormEvent } from 'react';
import { motion } from 'framer-motion';
import { EyeOff, Pause, ShieldCheck, Monitor, LogIn, LogOut, History, Trash2, X, Layers, Box } from 'lucide-react';
import type { User } from '@supabase/supabase-js';
import type { ArchiveMatchSummary, GameMode, PlayerStatsDTO, RoleId } from '../../shared/types.ts';
import { ROLE_REGISTRY } from '../../game/roles/roleRegistry.ts';
import { SceneBackdrop } from '../components/shared/SceneBackdrop.tsx';
import { FullscreenToggleButton } from '../components/game/FullscreenToggleButton.tsx';
import { RoleEncyclopedia } from '../components/roles/RoleEncyclopedia.tsx';
import {
  PixelButton,
  PixelDivider,
  PixelNotice,
  PixelPanel,
  StatusTag,
} from '../components/ui/PixelUI.tsx';

export function HomePage({
  onGoCreate,
  onGoJoin,
  onGoDisplay,
  authUser,
  authConfigured,
  onSignInGoogle,
  onSignInEmail,
  onSignUpEmail,
  onSignOut,
  archive,
  stats,
  archiveLoading,
  onLoadArchive,
  onDeleteArchive,
}: {
  onGoCreate: (mode?: GameMode) => void;
  onGoJoin: () => void;
  onGoDisplay: () => void;
  authUser: User | null;
  authConfigured: boolean;
  onSignInGoogle: () => Promise<void>;
  onSignInEmail: (email: string, password: string) => Promise<void>;
  onSignUpEmail: (email: string, password: string) => Promise<void>;
  onSignOut: () => Promise<void>;
  archive: ArchiveMatchSummary[];
  stats: PlayerStatsDTO | null;
  archiveLoading: boolean;
  onLoadArchive: () => Promise<void>;
  onDeleteArchive: (matchId: string) => Promise<void>;
}) {
  const [showArchive, setShowArchive] = useState(false);
  const [showCreateModeChooser, setShowCreateModeChooser] = useState(false);
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [authMessage, setAuthMessage] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  useEffect(() => {
    if (!showArchive && !showCreateModeChooser) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowArchive(false);
        setShowCreateModeChooser(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showArchive, showCreateModeChooser]);

  const userLabel =
    (typeof authUser?.user_metadata?.full_name === 'string' && authUser.user_metadata.full_name) ||
    authUser?.email ||
    'Signed-in player';

  const favoriteRoleName =
    stats?.favoriteRole && stats.favoriteRole in ROLE_REGISTRY
      ? ROLE_REGISTRY[stats.favoriteRole as RoleId].name
      : stats?.favoriteRole?.replace(/_/g, ' ') || '—';

  const winRate =
    stats && stats.matchesPlayed > 0
      ? `${Math.round((stats.wins / stats.matchesPlayed) * 100)}%`
      : '—';

  const handleEmailAuth = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthMessage('');
    setAuthBusy(true);
    try {
      if (authMode === 'signin') {
        await onSignInEmail(email.trim(), password);
      } else {
        await onSignUpEmail(email.trim(), password);
        setAuthMessage('Account created. Check your inbox if email confirmation is enabled.');
      }
      setPassword('');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to authenticate.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleGoogleAuth = async () => {
    setAuthError('');
    setAuthMessage('');
    setAuthBusy(true);
    try {
      await onSignInGoogle();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to start Google sign-in.');
      setAuthBusy(false);
    }
  };

  const [mobileTab, setMobileTab] = useState<'play' | 'guide' | 'roles'>('play');

  const openArchiveModal = () => {
    setShowArchive(true);
    if (authUser) void onLoadArchive();
  };

  return (
    <div className="h-[100dvh] md:h-auto md:min-h-[100dvh] overflow-hidden md:overflow-visible bg-[#17191F] text-[#E8D9B7] flex flex-col">
      {/* Three-zone Top Bar Contract */}
      <header className="shrink-0 md:sticky top-0 z-30 pt-safe px-safe md:px-10 bg-[#101217]/95 border-b-2 border-[#3C3D48]">
        <div className="h-12 md:h-16 max-w-6xl mx-auto flex items-center justify-between gap-3 md:gap-8">
          <a
            href="#top"
            onClick={() => setMobileTab('play')}
            className="font-pixel text-sm sm:text-base md:text-lg font-bold tracking-wider text-[#E8D9B7] hover:text-[#D7B273] transition-colors whitespace-nowrap shrink-0"
          >
            AFTER HOURS
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm text-[#A9A9B1]" aria-label="Primary navigation">
            <a href="#how-it-works" className="hover:text-[#F4ECDA] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0">
              How to Play
            </a>
            <a href="#roles" className="hover:text-[#F4ECDA] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0">
              Roles
            </a>
            <a href="#privacy" className="hover:text-[#F4ECDA] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0">
              Privacy
            </a>
            <button
              type="button"
              onClick={openArchiveModal}
              className="hover:text-[#F4ECDA] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Archive
            </button>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <div className="md:hidden flex items-center gap-2">
              <FullscreenToggleButton />
              <button
                type="button"
                onClick={openArchiveModal}
                aria-label={authUser ? 'Account & Archive' : 'Sign In'}
                title={authUser ? 'Account & Archive' : 'Sign In'}
                className="min-h-[40px] min-w-[40px] p-1.5 rounded-[2px] border-2 border-[#464652] bg-[#17191F] text-[#E8D9B7] hover:border-[#D7B273] flex items-center justify-center shrink-0 transition-colors"
              >
                <History className="w-4 h-4 text-[#D7B273] shrink-0" aria-hidden="true" />
              </button>
            </div>
            <div className="hidden md:flex items-center gap-3">
              <PixelButton
                variant="primary"
                size="sm"
                onClick={() => setShowCreateModeChooser(true)}
                className="whitespace-nowrap"
              >
                Create Room
              </PixelButton>
            </div>
          </div>
        </div>
      </header>

      {/* MOBILE (< md): Compact fixed-viewport landing hub (zero document scroll) */}
      <main className="md:hidden flex-1 min-h-0 flex flex-col overflow-hidden">
        {mobileTab === 'play' && (
          <section
            aria-label="Manor game entry"
            className="relative flex-1 min-h-0 flex flex-col justify-between overflow-hidden px-safe py-3"
          >
            <SceneBackdrop scene="manor_night" overlayStrength="heavy" />

            <div className="relative z-10 flex-1 min-h-0 flex flex-col justify-between gap-2.5 max-w-md w-full mx-auto">
              {/* Atmospheric pitch + concise feature proof */}
              <div className="my-auto space-y-2.5">
                <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-[#D7B273] tracking-wide">
                  <span>6 to 20 Players</span>
                  <span aria-hidden="true">·</span>
                  <span>Private Room</span>
                  <span aria-hidden="true">·</span>
                  <span>Automated Narrator</span>
                </div>

                <h1 className="font-display font-semibold text-[#F4ECDA] leading-[1.04] tracking-tight text-[clamp(1.65rem,7vw,2.4rem)] drop-shadow-[0_2px_0_rgba(16,18,23,0.9)]">
                  Trust no one. Survive the night.
                </h1>

                <p className="text-xs sm:text-sm text-[#E8D9B7]/92 leading-snug">
                  A gothic social deduction mystery played on every guest’s own phone. Secret identities, silent night actions, and neutral narration.
                </p>

                <div className="grid grid-cols-3 gap-1.5 pt-0.5">
                  <button
                    type="button"
                    onClick={() => setMobileTab('guide')}
                    className="p-2 rounded-[2px] border border-[#464652] bg-[#101217]/88 text-left space-y-0.5 hover:border-[#B58A4A]"
                  >
                    <div className="flex items-center gap-1 text-[#D7B273]">
                      <EyeOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span className="font-pixel text-[9px] uppercase truncate">Sealed</span>
                    </div>
                    <p className="text-[10px] text-[#A9A9B1] leading-tight line-clamp-2">Hidden roles</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMobileTab('guide')}
                    className="p-2 rounded-[2px] border border-[#464652] bg-[#101217]/88 text-left space-y-0.5 hover:border-[#5E86B0]"
                  >
                    <div className="flex items-center gap-1 text-[#95BCE5]">
                      <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span className="font-pixel text-[9px] uppercase truncate">Silent</span>
                    </div>
                    <p className="text-[10px] text-[#A9A9B1] leading-tight line-clamp-2">Dawn resolve</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMobileTab('guide')}
                    className="p-2 rounded-[2px] border border-[#464652] bg-[#101217]/88 text-left space-y-0.5 hover:border-[#8F353B]"
                  >
                    <div className="flex items-center gap-1 text-[#EE8C93]">
                      <Pause className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span className="font-pixel text-[9px] uppercase truncate">Pause</span>
                    </div>
                    <p className="text-[10px] text-[#A9A9B1] leading-tight line-clamp-2">Live freeze</p>
                  </button>
                </div>
              </div>

              {/* Immediately reachable primary actions */}
              <div className="shrink-0 space-y-2 pt-1">
                <div className="grid grid-cols-2 gap-2">
                  <PixelButton
                    variant="primary"
                    size="md"
                    fullWidth
                    onClick={() => onGoCreate('2d')}
                    className="whitespace-nowrap"
                  >
                    Create 2D Lobby
                  </PixelButton>
                  <PixelButton
                    variant="secondary"
                    size="md"
                    fullWidth
                    onClick={() => onGoCreate('3d')}
                    className="whitespace-nowrap border-[#B58A4A] bg-[#3A3022] text-[#F4ECDA] hover:border-[#D7B273]"
                  >
                    Create 3D Lobby
                  </PixelButton>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <PixelButton
                    variant="secondary"
                    size="md"
                    fullWidth
                    onClick={onGoJoin}
                    className="whitespace-nowrap"
                  >
                    Join with Code
                  </PixelButton>
                  <PixelButton
                    variant="secondary"
                    size="md"
                    fullWidth
                    onClick={onGoDisplay}
                    className="whitespace-nowrap"
                  >
                    <Monitor className="w-4 h-4 text-[#D7B273] shrink-0" aria-hidden="true" />
                    <span>Display</span>
                  </PixelButton>
                </div>
              </div>
            </div>
          </section>
        )}

        {mobileTab === 'guide' && (
          <section
            aria-label="How to play and privacy architecture"
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-safe py-3 space-y-3"
          >
            <div className="space-y-1">
              <p className="font-pixel text-[10px] uppercase tracking-wider text-[#D7B273]">
                How the Night Unfolds
              </p>
              <h2 className="font-display text-2xl text-[#F4ECDA] leading-tight">
                Designed for friends in the same room.
              </h2>
            </div>

            <div className="space-y-2.5">
              <PixelPanel tone="slate" className="p-3.5 space-y-1.5">
                <div className="flex items-center gap-2">
                  <EyeOff className="w-4 h-4 text-[#D7B273] shrink-0" aria-hidden="true" />
                  <h3 className="font-display text-lg text-[#F4ECDA]">Hidden by Default</h3>
                </div>
                <p className="text-xs text-[#A9A9B1] leading-relaxed">
                  Every role card stays sealed face-down until you tap reveal, then hides automatically the moment you switch tabs. Even the host receives a random secret role and cannot see others.
                </p>
              </PixelPanel>

              <PixelPanel tone="slate" className="p-3.5 space-y-1.5">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-[#95BCE5] shrink-0" aria-hidden="true" />
                  <h3 className="font-display text-lg text-[#F4ECDA]">Silent Night Turns</h3>
                </div>
                <p className="text-xs text-[#A9A9B1] leading-relaxed">
                  The narrator never announces which role is acting. Only the active player sees their private prompt on their own screen, and all actions resolve together at dawn.
                </p>
              </PixelPanel>

              <PixelPanel tone="slate" className="p-3.5 space-y-1.5">
                <div className="flex items-center gap-2">
                  <Pause className="w-4 h-4 text-[#EE8C93] shrink-0" aria-hidden="true" />
                  <h3 className="font-display text-lg text-[#F4ECDA]">Universal Pause</h3>
                </div>
                <p className="text-xs text-[#A9A9B1] leading-relaxed">
                  Any player can freeze the match timers at any moment without freezing chat. Only the host or the player who paused can resume, with exact time remaining preserved.
                </p>
              </PixelPanel>

              <PixelPanel tone="brass" className="p-3.5 space-y-1.5">
                <p className="font-pixel text-[10px] uppercase tracking-wider text-[#D7B273]">
                  Privacy Architecture · No leaks on a shared TV
                </p>
                <p className="text-xs text-[#E8D9B7]/90 leading-relaxed">
                  Every player receives a tailored state snapshot filtered strictly on the server. Secret roles, night targets, investigation clues, individual ballots, Imposter faction chat, and Ghost chat are never sent to unauthorized devices or the public narrator display.
                </p>
              </PixelPanel>
            </div>
          </section>
        )}

        {mobileTab === 'roles' && <RoleEncyclopedia variant="mobile" />}
      </main>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        className="md:hidden shrink-0 z-30 min-h-[56px] pb-safe bg-[#101217] border-t-2 border-[#464652] grid grid-cols-4 px-safe"
        aria-label="Mobile landing navigation"
      >
        {[
          { id: 'play' as const, label: 'Play', active: mobileTab === 'play', onClick: () => setMobileTab('play') },
          { id: 'guide' as const, label: 'How to Play', active: mobileTab === 'guide', onClick: () => setMobileTab('guide') },
          { id: 'roles' as const, label: 'Roles', active: mobileTab === 'roles', onClick: () => setMobileTab('roles') },
          { id: 'archive' as const, label: 'Archive', active: showArchive, onClick: openArchiveModal },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            aria-current={item.active ? 'page' : undefined}
            onClick={item.onClick}
            className={`min-h-[46px] px-1 flex items-center justify-center border-t-2 -mt-[2px] font-pixel text-[9px] uppercase tracking-tight whitespace-nowrap transition-colors ${
              item.active
                ? 'border-[#D7B273] bg-[#1C1E25] text-[#F4ECDA]'
                : 'border-transparent text-[#A9A9B1] hover:text-[#E8D9B7]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </nav>

      {/* DESKTOP (md+): Preserved full-scroll editorial landing experience */}
      <div className="hidden md:flex md:flex-col md:flex-1">
        {/* Pixel-Art Gothic Manor Hero */}
        <section id="top" className="relative min-h-[82vh] flex items-center overflow-hidden border-b-2 border-[#464652]">
          <SceneBackdrop scene="manor_night" overlayStrength="soft" />

          <div className="relative z-10 w-full max-w-6xl mx-auto px-10 py-24">
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
              className="max-w-2xl space-y-6"
            >
              <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-[#D7B273] tracking-wide">
                <span>6 to 20 Players</span>
                <span aria-hidden="true">·</span>
                <span>Private Room</span>
                <span aria-hidden="true">·</span>
                <span>Automated Narrator</span>
              </div>

              <h2 className="font-display font-semibold text-[#F4ECDA] leading-[1.03] tracking-tight text-[clamp(2.5rem,6vw,4.9rem)] drop-shadow-[0_3px_0_rgba(16,18,23,0.9)]">
                Trust no one. Survive the night.
              </h2>

              <p className="text-lg text-[#E8D9B7]/92 leading-relaxed max-w-xl">
                A gothic social deduction mystery played on every guest’s own phone. Secret identities, silent night actions, neutral narration, and a synchronized pause whenever the room needs to speak.
              </p>

              <div className="flex flex-row items-center gap-3 pt-2">
                <PixelButton
                  variant="primary"
                  size="lg"
                  onClick={() => setShowCreateModeChooser(true)}
                  className="whitespace-nowrap"
                >
                  Create Private Room
                </PixelButton>
                <PixelButton
                  variant="secondary"
                  size="lg"
                  onClick={onGoJoin}
                  className="whitespace-nowrap"
                >
                  Join with Code
                </PixelButton>
                <PixelButton
                  variant="ghost"
                  size="lg"
                  onClick={onGoDisplay}
                  className="whitespace-nowrap text-[#E8D9B7]"
                >
                  <Monitor className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Shared Display</span>
                </PixelButton>
              </div>
            </motion.div>
          </div>
        </section>

        {/* Core Pillars */}
        <section id="how-it-works" className="max-w-6xl mx-auto w-full px-10 py-20">
          <div className="max-w-xl space-y-2 mb-10">
            <p className="font-pixel text-[11px] uppercase tracking-wider text-[#D7B273]">
              How the Night Unfolds
            </p>
            <h2 className="font-display text-5xl text-[#F4ECDA] leading-tight">
              Designed for friends in the same room.
            </h2>
          </div>

          <div className="grid grid-cols-3 gap-6">
            <PixelPanel tone="slate" className="p-6 space-y-3">
              <div className="w-10 h-10 bg-[#17191F] border-2 border-[#B58A4A] rounded-[2px] flex items-center justify-center text-[#D7B273]">
                <EyeOff className="w-5 h-5" strokeWidth={1.8} aria-hidden="true" />
              </div>
              <h3 className="font-display text-2xl text-[#F4ECDA]">Hidden by Default</h3>
              <p className="text-sm text-[#A9A9B1] leading-relaxed">
                Every role card stays sealed face-down until you tap reveal, then hides automatically the moment you switch tabs. Even the host receives a random secret role and cannot see others.
              </p>
            </PixelPanel>

            <PixelPanel tone="slate" className="p-6 space-y-3">
              <div className="w-10 h-10 bg-[#17191F] border-2 border-[#5E86B0] rounded-[2px] flex items-center justify-center text-[#95BCE5]">
                <ShieldCheck className="w-5 h-5" strokeWidth={1.8} aria-hidden="true" />
              </div>
              <h3 className="font-display text-2xl text-[#F4ECDA]">Silent Night Turns</h3>
              <p className="text-sm text-[#A9A9B1] leading-relaxed">
                The narrator never announces which role is acting. Only the active player sees their private prompt on their own screen, and all actions resolve together at dawn.
              </p>
            </PixelPanel>

            <PixelPanel tone="slate" className="p-6 space-y-3">
              <div className="w-10 h-10 bg-[#17191F] border-2 border-[#8F353B] rounded-[2px] flex items-center justify-center text-[#EE8C93]">
                <Pause className="w-5 h-5" strokeWidth={1.8} aria-hidden="true" />
              </div>
              <h3 className="font-display text-2xl text-[#F4ECDA]">Universal Pause</h3>
              <p className="text-sm text-[#A9A9B1] leading-relaxed">
                Any player can freeze the match timers at any moment without freezing chat. Only the host or the player who paused can resume, with exact time remaining preserved.
              </p>
            </PixelPanel>
          </div>
        </section>

        {/* Role Encyclopedia */}
        <RoleEncyclopedia variant="desktop" />

        {/* Privacy Promise */}
        <section id="privacy" className="max-w-6xl mx-auto w-full px-10 py-16 border-t-2 border-dashed border-[#464652]">
          <PixelPanel tone="slate" className="p-8 grid grid-cols-2 gap-10 items-start">
            <div className="space-y-2">
              <p className="font-pixel text-[11px] uppercase tracking-wider text-[#D7B273]">
                Privacy Architecture
              </p>
              <h2 className="font-display text-4xl text-[#F4ECDA] leading-tight">
                No leaks, even on a shared TV.
              </h2>
            </div>
            <p className="text-sm text-[#A9A9B1] leading-relaxed">
              Every player receives a tailored state snapshot filtered strictly on the server. Secret roles, night targets, investigation clues, individual ballots, Imposter faction chat, and Ghost chat are never sent to unauthorized devices or the public narrator display.
            </p>
          </PixelPanel>
        </section>

        {/* Clean Footer */}
        <footer className="mt-auto bg-[#101217] border-t-2 border-[#3C3D48] px-10 py-8 pb-safe">
          <div className="max-w-6xl mx-auto flex flex-row items-center justify-between gap-4 text-xs text-[#A9A9B1]">
            <span className="font-mono">AFTER HOURS · Trust no one. Survive the night.</span>
            <div className="flex flex-wrap items-center justify-center gap-5">
              {authUser ? (
                <button
                  type="button"
                  onClick={onSignOut}
                  className="min-h-[38px] hover:text-[#F4ECDA] underline-offset-4 hover:underline transition-colors"
                >
                  Sign out
                </button>
              ) : (
                <button
                  type="button"
                  onClick={openArchiveModal}
                  className="min-h-[38px] hover:text-[#F4ECDA] underline-offset-4 hover:underline transition-colors"
                >
                  Sign in for archive
                </button>
              )}
              <button
                type="button"
                onClick={onGoDisplay}
                className="min-h-[38px] hover:text-[#F4ECDA] underline-offset-4 hover:underline transition-colors"
              >
                Shared Display
              </button>
            </div>
          </div>
        </footer>
      </div>

      {/* Optional Match History Archive Modal (Shared Mobile + Desktop) */}
      {showArchive && (
        <div
          className="fixed inset-0 z-50 bg-[#101217]/85 flex items-center justify-center p-4 pt-safe pb-safe"
          role="dialog"
          aria-modal="true"
          aria-labelledby="archive-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowArchive(false);
          }}
        >
          <PixelPanel tone="brass" className="w-full max-w-lg p-5 sm:p-6 space-y-5 max-h-[85dvh] overflow-y-auto">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <History className="w-4 h-4 text-[#D7B273] shrink-0" aria-hidden="true" />
                <h3 id="archive-modal-title" className="font-display text-2xl text-[#F4ECDA] truncate">
                  Personal Match Archive
                </h3>
              </div>
              <PixelButton
                variant="ghost"
                size="sm"
                onClick={() => setShowArchive(false)}
                aria-label="Close match archive"
                className="shrink-0"
              >
                <X className="w-4 h-4" aria-hidden="true" />
                <span>Close</span>
              </PixelButton>
            </div>

            {!authUser ? (
              <div className="space-y-4">
                <p className="text-sm text-[#A9A9B1] leading-relaxed">
                  Guests can play immediately without an account. Sign in optionally to save completed match summaries and lifetime stats to your private Supabase archive.
                </p>

                {!authConfigured ? (
                  <PixelNotice tone="brass">
                    Cloud archive sign-in is not configured in this environment yet. Set{' '}
                    <code className="font-mono text-[#F4ECDA]">VITE_SUPABASE_URL</code> and{' '}
                    <code className="font-mono text-[#F4ECDA]">VITE_SUPABASE_PUBLISHABLE_KEY</code> (or{' '}
                    <code className="font-mono text-[#F4ECDA]">VITE_SUPABASE_ANON_KEY</code>) to enable personal archives.
                  </PixelNotice>
                ) : (
                  <div className="space-y-4">
                    <PixelButton
                      variant="primary"
                      size="lg"
                      fullWidth
                      disabled={authBusy}
                      onClick={() => void handleGoogleAuth()}
                    >
                      <LogIn className="w-4 h-4" aria-hidden="true" />
                      <span>Continue with Google</span>
                    </PixelButton>

                    <PixelDivider />

                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2 text-xs text-[#A9A9B1]">
                        <span>{authMode === 'signin' ? 'Sign in with email' : 'Create archive account'}</span>
                        <button
                          type="button"
                          onClick={() => {
                            setAuthMode((m) => (m === 'signin' ? 'signup' : 'signin'));
                            setAuthError('');
                            setAuthMessage('');
                          }}
                          className="min-h-[36px] text-[#D7B273] hover:text-[#F4ECDA] underline underline-offset-2"
                        >
                          {authMode === 'signin' ? 'Need an account?' : 'Have an account?'}
                        </button>
                      </div>

                      <form onSubmit={(e) => void handleEmailAuth(e)} className="space-y-2.5">
                        <input
                          type="email"
                          required
                          autoComplete="email"
                          placeholder="Email address"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          className="w-full min-h-[44px] px-3.5 rounded-[2px] bg-[#17191F] border-2 border-[#464652] text-base sm:text-sm text-[#F4ECDA] placeholder:text-[#94949F] focus:border-[#D7B273]"
                        />
                        <input
                          type="password"
                          required
                          minLength={6}
                          autoComplete={authMode === 'signin' ? 'current-password' : 'new-password'}
                          placeholder="Password (min. 6 characters)"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          className="w-full min-h-[44px] px-3.5 rounded-[2px] bg-[#17191F] border-2 border-[#464652] text-base sm:text-sm text-[#F4ECDA] placeholder:text-[#94949F] focus:border-[#D7B273]"
                        />
                        <PixelButton
                          type="submit"
                          variant="secondary"
                          size="md"
                          fullWidth
                          disabled={authBusy}
                        >
                          {authMode === 'signin' ? 'Sign In' : 'Create Account'}
                        </PixelButton>
                      </form>
                    </div>

                    {authError && <PixelNotice tone="error">{authError}</PixelNotice>}
                    {authMessage && <PixelNotice tone="brass">{authMessage}</PixelNotice>}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#A9A9B1] pb-3 border-b-2 border-dashed border-[#464652]">
                  <span className="truncate">Signed in as {userLabel}</span>
                  <button
                    type="button"
                    onClick={onSignOut}
                    className="min-h-[38px] px-2 flex items-center gap-1.5 text-[#E8D9B7] hover:text-[#D7B273]"
                  >
                    <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Sign out</span>
                  </button>
                </div>

                {stats && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="p-3 rounded-[2px] bg-[#17191F] border border-[#464652]">
                      <p className="font-pixel text-[10px] uppercase text-[#A9A9B1]">Matches</p>
                      <p className="font-mono text-xl text-[#F4ECDA] tabular-nums mt-1">{stats.matchesPlayed}</p>
                    </div>
                    <div className="p-3 rounded-[2px] bg-[#17191F] border border-[#464652]">
                      <p className="font-pixel text-[10px] uppercase text-[#A9A9B1]">Wins</p>
                      <p className="font-mono text-xl text-[#D7B273] tabular-nums mt-1">{stats.wins}</p>
                    </div>
                    <div className="p-3 rounded-[2px] bg-[#17191F] border border-[#464652]">
                      <p className="font-pixel text-[10px] uppercase text-[#A9A9B1]">Win Rate</p>
                      <p className="font-mono text-xl text-[#F4ECDA] tabular-nums mt-1">{winRate}</p>
                    </div>
                    <div className="p-3 rounded-[2px] bg-[#17191F] border border-[#464652]">
                      <p className="font-pixel text-[10px] uppercase text-[#A9A9B1]">Top Role</p>
                      <p className="text-xs font-medium text-[#E8D9B7] leading-snug mt-1.5 truncate" title={favoriteRoleName}>
                        {favoriteRoleName}
                      </p>
                    </div>
                  </div>
                )}

                {stats && stats.wins > 0 && (
                  <p className="font-mono text-xs text-[#A9A9B1] tabular-nums">
                    Crew {stats.crewWins} · Imposter {stats.imposterWins} · Independent {stats.independentWins}
                  </p>
                )}

                {archiveLoading ? (
                  <p className="text-sm text-[#A9A9B1] py-6 text-center">Loading archive...</p>
                ) : archive.length === 0 ? (
                  <p className="text-sm text-[#A9A9B1] py-6 text-center">
                    No archived matches yet. Finish a game and save your summary from the ending screen.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {archive.map((m) => (
                      <div key={m.id} className="p-3.5 rounded-[2px] bg-[#17191F] border border-[#464652] space-y-1.5">
                        <div className="flex items-center justify-between text-sm gap-2">
                          <span className="font-medium text-[#F4ECDA] truncate">{m.myRoleName}</span>
                          <div className="flex items-center gap-2 shrink-0">
                            <StatusTag tone={m.didWin ? 'success' : 'muted'}>
                              {m.didWin ? 'Victory' : 'Defeat'}
                            </StatusTag>
                            <button
                              type="button"
                              aria-label={`Remove archived match ${m.roomCode}`}
                              onClick={() => void onDeleteArchive(m.id)}
                              className="min-w-[36px] min-h-[36px] flex items-center justify-center text-[#A9A9B1] hover:text-[#EE8C93] transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                        <p className="font-mono text-xs text-[#A9A9B1] tabular-nums">
                          Room {m.roomCode} · {m.playerCount} players · {m.totalDays} days
                        </p>
                        <p className="text-xs text-[#94949F]">{m.reason}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </PixelPanel>
        </div>
      )}
      {/* Desktop 2D / 3D Lobby Mode Chooser Modal */}
      {showCreateModeChooser && (
        <div
          className="fixed inset-0 z-50 bg-[#101217]/85 flex items-center justify-center p-4 pt-safe pb-safe"
          role="dialog"
          aria-modal="true"
          aria-labelledby="mode-chooser-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowCreateModeChooser(false);
          }}
        >
          <PixelPanel tone="brass" className="w-full max-w-lg p-5 sm:p-6 space-y-5">
            <div className="flex items-center justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <p className="font-pixel text-[10px] uppercase tracking-wider text-[#D7B273]">
                  Select Lobby Experience
                </p>
                <h3 id="mode-chooser-title" className="font-display text-2xl sm:text-3xl text-[#F4ECDA]">
                  Choose Room Mode
                </h3>
              </div>
              <PixelButton
                variant="ghost"
                size="sm"
                onClick={() => setShowCreateModeChooser(false)}
                aria-label="Close room mode chooser"
                className="shrink-0"
              >
                <X className="w-4 h-4" aria-hidden="true" />
                <span>Close</span>
              </PixelButton>
            </div>

            <p className="text-sm text-[#A9A9B1] leading-relaxed">
              Room mode is locked when the lobby opens. Joining guests and Shared Displays automatically enter the room’s chosen mode.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-4 rounded-[2px] bg-[#17191F] border-2 border-[#B58A4A] flex flex-col justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 text-[#D7B273]">
                    <Layers className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span className="font-display text-xl text-[#F4ECDA]">2D Classic</span>
                  </div>
                  <p className="text-xs text-[#A9A9B1] leading-relaxed">
                    Full Midnight Pixel deduction interface, interactive Skill Deck, and instant mobile play.
                  </p>
                </div>
                <PixelButton
                  variant="primary"
                  size="md"
                  fullWidth
                  onClick={() => {
                    setShowCreateModeChooser(false);
                    onGoCreate('2d');
                  }}
                  className="whitespace-nowrap"
                >
                  Create 2D Lobby
                </PixelButton>
              </div>

              <div className="p-4 rounded-[2px] bg-[#17191F] border-2 border-[#464652] flex flex-col justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 text-[#95BCE5]">
                    <Box className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span className="font-display text-xl text-[#F4ECDA]">3D Mode</span>
                  </div>
                  <p className="text-xs text-[#A9A9B1] leading-relaxed">
                    Locks the room for the upcoming 3D council diorama (currently Stage 2 preview shell).
                  </p>
                </div>
                <PixelButton
                  variant="secondary"
                  size="md"
                  fullWidth
                  onClick={() => {
                    setShowCreateModeChooser(false);
                    onGoCreate('3d');
                  }}
                  className="whitespace-nowrap"
                >
                  Create 3D Lobby
                </PixelButton>
              </div>
            </div>
          </PixelPanel>
        </div>
      )}
    </div>
  );
}
