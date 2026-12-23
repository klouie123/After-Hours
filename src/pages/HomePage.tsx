import { useState, type FormEvent } from 'react';
import { motion } from 'framer-motion';
import { EyeOff, Pause, ShieldCheck, Monitor, LogIn, LogOut, History, Trash2 } from 'lucide-react';
import type { User } from '@supabase/supabase-js';
import type { ArchiveMatchSummary, PlayerStatsDTO, RoleId } from '../../shared/types.ts';
import { ROLE_REGISTRY } from '../../game/roles/roleRegistry.ts';
import { SceneBackdrop } from '../components/shared/SceneBackdrop.tsx';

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
  onGoCreate: () => void;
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
  const [roleFilter, setRoleFilter] = useState<'all' | 'crew' | 'imposter' | 'independent'>('all');
  const [showArchive, setShowArchive] = useState(false);
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [authMessage, setAuthMessage] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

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

  const featuredRoles: RoleId[] = [
    'assassin',
    'manipulator',
    'silencer',
    'accomplice',
    'detective',
    'doctor',
    'sheriff',
    'bodyguard',
    'tracker',
    'psychic',
    'mayor',
    'crew_member',
    'joker',
    'survivor',
    'executioner',
  ];

  const visibleRoles = featuredRoles
    .map((id) => ROLE_REGISTRY[id])
    .filter((r) => roleFilter === 'all' || r.faction === roleFilter);

  return (
    <div className="min-h-[100dvh] bg-[#0A0A0C] text-[#F0EDE6] flex flex-col">
      {/* Three-zone Top Bar Contract */}
      <header className="sticky top-0 z-30 pt-safe px-safe md:px-10 bg-[#0A0A0C]/88 backdrop-blur-md border-b border-white/8">
        <div className="h-14 md:h-16 flex items-center justify-between gap-4 md:gap-8">
        <a
          href="#top"
          className="font-display text-xl md:text-2xl font-semibold tracking-wider text-[#F0EDE6] whitespace-nowrap shrink-0"
        >
          AFTER HOURS
        </a>

        <nav className="hidden md:flex items-center gap-7 text-sm text-[#9B968B]">
          <a href="#how-it-works" className="hover:text-[#F0EDE6] transition-colors whitespace-nowrap shrink-0">
            How to Play
          </a>
          <a href="#roles" className="hover:text-[#F0EDE6] transition-colors whitespace-nowrap shrink-0">
            Roles
          </a>
          <a href="#privacy" className="hover:text-[#F0EDE6] transition-colors whitespace-nowrap shrink-0">
            Privacy
          </a>
          <button
            type="button"
            onClick={() => {
              setShowArchive(true);
              if (authUser) void onLoadArchive();
            }}
            className="hover:text-[#F0EDE6] transition-colors whitespace-nowrap shrink-0"
          >
            Archive
          </button>
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onGoCreate}
            className="px-4 py-2 min-h-[40px] rounded-lg bg-[#C9A45C] text-[#0A0A0C] text-xs font-semibold hover:bg-[#DFD0AE] transition-colors whitespace-nowrap shrink-0"
          >
            Create Room
          </button>
        </div>
        </div>
      </header>

      {/* Cinematic Hero */}
      <section id="top" className="relative min-h-[82vh] flex items-center overflow-hidden">
        <SceneBackdrop scene="manor_night" overlayStrength="soft" />

        <div className="relative z-10 w-full max-w-6xl mx-auto px-5 md:px-10 py-16 md:py-24">
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
            className="max-w-2xl space-y-6"
          >
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#DFD0AE] tracking-wide">
              <span>6 to 20 Players</span>
              <span aria-hidden="true">·</span>
              <span>Private Room</span>
              <span aria-hidden="true">·</span>
              <span>Automated Narrator</span>
            </div>

            <h1 className="font-display font-semibold text-[#F0EDE6] leading-[1.03] tracking-tight text-[clamp(2.85rem,6vw,5.25rem)]">
              Trust no one. Survive the night.
            </h1>

            <p className="text-base md:text-lg text-[#CFCAC0] leading-relaxed max-w-xl">
              A cinematic social deduction gathering played on every guest’s own phone. Secret identities, silent night actions, neutral narration, and a synchronized pause whenever the room needs to speak.
            </p>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-2">
              <button
                type="button"
                onClick={onGoCreate}
                className="min-h-[50px] px-7 py-3 rounded-lg bg-[#C9A45C] text-[#0A0A0C] font-semibold text-sm hover:bg-[#DFD0AE] transition-colors whitespace-nowrap"
              >
                Create Private Room
              </button>
              <button
                type="button"
                onClick={onGoJoin}
                className="min-h-[50px] px-7 py-3 rounded-lg bg-[#18181D]/90 border border-white/15 text-[#F0EDE6] font-medium text-sm hover:border-[#C9A45C]/50 transition-colors whitespace-nowrap"
              >
                Join with Code
              </button>
              <button
                type="button"
                onClick={onGoDisplay}
                className="min-h-[50px] px-5 py-3 rounded-lg text-[#DFD0AE] hover:text-[#F0EDE6] text-sm font-medium flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
              >
                <Monitor className="w-4 h-4" />
                <span>Shared Display</span>
              </button>
            </div>
          </motion.div>
        </div>
      </section>

      {/* Core Pillars */}
      <section id="how-it-works" className="max-w-6xl mx-auto w-full px-5 md:px-10 py-20 border-t border-white/8">
        <div className="max-w-xl space-y-3 mb-12">
          <p className="text-xs text-[#C9A45C] tracking-wide">How the Night Unfolds</p>
          <h2 className="font-display text-3xl md:text-5xl text-[#F0EDE6] leading-tight">
            Designed for friends in the same room.
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-10 md:gap-12">
          <div className="space-y-3 pt-4 border-t border-white/10">
            <EyeOff className="w-5 h-5 text-[#C9A45C]" strokeWidth={1.6} />
            <h3 className="font-display text-2xl text-[#F0EDE6]">Hidden by Default</h3>
            <p className="text-sm text-[#9B968B] leading-relaxed">
              Every role card stays sealed face-down until you tap reveal, then hides automatically the moment you switch tabs. Even the host receives a random secret role and cannot see others.
            </p>
          </div>

          <div className="space-y-3 pt-4 border-t border-white/10">
            <ShieldCheck className="w-5 h-5 text-[#C9A45C]" strokeWidth={1.6} />
            <h3 className="font-display text-2xl text-[#F0EDE6]">Silent Night Turns</h3>
            <p className="text-sm text-[#9B968B] leading-relaxed">
              The narrator never announces which role is acting. Only the active player sees their private prompt on their own screen, and all actions resolve together at dawn.
            </p>
          </div>

          <div className="space-y-3 pt-4 border-t border-white/10">
            <Pause className="w-5 h-5 text-[#C9A45C]" strokeWidth={1.6} />
            <h3 className="font-display text-2xl text-[#F0EDE6]">Universal Pause</h3>
            <p className="text-sm text-[#9B968B] leading-relaxed">
              Any player can freeze the match timers at any moment without freezing chat. Only the host or the player who paused can resume, with exact time remaining preserved.
            </p>
          </div>
        </div>
      </section>

      {/* Role Dossier */}
      <section id="roles" className="max-w-6xl mx-auto w-full px-5 md:px-10 py-20 border-t border-white/8">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-10">
          <div className="space-y-2 max-w-xl">
            <p className="text-xs text-[#C9A45C] tracking-wide">Role Registry</p>
            <h2 className="font-display text-3xl md:text-5xl text-[#F0EDE6] leading-tight">
              Fifteen identities across three agendas.
            </h2>
          </div>

          <div className="flex items-center gap-1 p-1 bg-[#18181D] rounded-lg w-full sm:w-fit overflow-x-auto">
            {(['all', 'crew', 'imposter', 'independent'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setRoleFilter(tab)}
                className={`px-3.5 py-2 min-h-[38px] text-xs font-medium rounded-md transition-colors whitespace-nowrap capitalize ${
                  roleFilter === tab
                    ? 'bg-[#C9A45C]/20 text-[#DFD0AE]'
                    : 'text-[#9B968B] hover:text-[#F0EDE6]'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-8">
          {visibleRoles.map((role) => (
            <div key={role.id} className="pt-4 border-t border-white/10 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-2xl text-[#F0EDE6]">{role.name}</h3>
                <span
                  className={`text-xs capitalize ${
                    role.faction === 'imposter'
                      ? 'text-[#E06C7C]'
                      : role.faction === 'independent'
                      ? 'text-[#C9A45C]'
                      : 'text-[#9B968B]'
                  }`}
                >
                  {role.faction}
                </span>
              </div>
              <p className="text-sm text-[#9B968B] leading-relaxed">{role.summary}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Privacy Promise */}
      <section id="privacy" className="max-w-6xl mx-auto w-full px-5 md:px-10 py-16 border-t border-white/8">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-10 items-start">
          <div className="space-y-2">
            <p className="text-xs text-[#C9A45C] tracking-wide">Privacy Architecture</p>
            <h2 className="font-display text-3xl md:text-4xl text-[#F0EDE6] leading-tight">
              No leaks, even on a shared TV.
            </h2>
          </div>
          <p className="text-sm text-[#9B968B] leading-relaxed">
            Every player receives a tailored state snapshot filtered strictly on the server. Secret roles, night targets, investigation clues, individual ballots, Imposter faction chat, and Ghost chat are never sent to unauthorized devices or the public narrator display.
          </p>
        </div>
      </section>

      {/* Optional Match History Archive Drawer */}
      {showArchive && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-[#18181D] border border-white/15 rounded-2xl p-6 space-y-5 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <History className="w-4 h-4 text-[#C9A45C]" />
                <h3 className="font-display text-2xl text-[#F0EDE6]">Personal Match Archive</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowArchive(false)}
                className="min-h-[40px] min-w-[44px] text-xs text-[#9B968B] hover:text-[#F0EDE6] px-2.5 py-1.5 rounded-lg"
              >
                Close
              </button>
            </div>

            {!authUser ? (
              <div className="space-y-4 py-2">
                <p className="text-sm text-[#9B968B] leading-relaxed">
                  Guests can play immediately without an account. Sign in optionally to save completed match summaries and lifetime stats to your private Supabase archive.
                </p>

                {!authConfigured ? (
                  <div className="p-3.5 rounded-xl bg-[#121216] border border-[#C9A45C]/30 text-xs text-[#DFD0AE] leading-relaxed">
                    Cloud archive sign-in is not configured in this environment yet. Set <code className="text-[#F0EDE6]">VITE_SUPABASE_URL</code> and <code className="text-[#F0EDE6]">VITE_SUPABASE_PUBLISHABLE_KEY</code> (or <code className="text-[#F0EDE6]">VITE_SUPABASE_ANON_KEY</code>) to enable personal archives.
                  </div>
                ) : (
                  <div className="space-y-4">
                    <button
                      type="button"
                      disabled={authBusy}
                      onClick={() => void handleGoogleAuth()}
                      className="w-full min-h-[46px] px-5 py-2.5 rounded-lg bg-[#C9A45C] text-[#0A0A0C] text-sm font-semibold flex items-center justify-center gap-2 hover:bg-[#DFD0AE] transition-colors disabled:opacity-60"
                    >
                      <LogIn className="w-4 h-4" />
                      <span>Continue with Google</span>
                    </button>

                    <div className="border-t border-white/10 pt-4 space-y-3">
                      <div className="flex items-center justify-between text-xs text-[#9B968B]">
                        <span>{authMode === 'signin' ? 'Sign in with email' : 'Create archive account'}</span>
                        <button
                          type="button"
                          onClick={() => {
                            setAuthMode((m) => (m === 'signin' ? 'signup' : 'signin'));
                            setAuthError('');
                            setAuthMessage('');
                          }}
                          className="text-[#C9A45C] hover:text-[#DFD0AE]"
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
                          className="w-full min-h-[44px] px-3.5 rounded-lg bg-[#121216] border border-white/12 text-base sm:text-sm text-[#F0EDE6] placeholder:text-[#6F6B63] focus:outline-none focus:border-[#C9A45C]/60"
                        />
                        <input
                          type="password"
                          required
                          minLength={6}
                          autoComplete={authMode === 'signin' ? 'current-password' : 'new-password'}
                          placeholder="Password (min. 6 characters)"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          className="w-full min-h-[44px] px-3.5 rounded-lg bg-[#121216] border border-white/12 text-base sm:text-sm text-[#F0EDE6] placeholder:text-[#6F6B63] focus:outline-none focus:border-[#C9A45C]/60"
                        />
                        <button
                          type="submit"
                          disabled={authBusy}
                          className="w-full min-h-[42px] px-4 rounded-lg bg-[#22222A] border border-white/12 text-sm font-medium text-[#F0EDE6] hover:border-[#C9A45C]/50 transition-colors disabled:opacity-60"
                        >
                          {authMode === 'signin' ? 'Sign In' : 'Create Account'}
                        </button>
                      </form>
                    </div>

                    {authError && <p className="text-xs text-[#E06C7C]">{authError}</p>}
                    {authMessage && <p className="text-xs text-[#DFD0AE]">{authMessage}</p>}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center justify-between text-xs text-[#9B968B] pb-3 border-b border-white/10">
                  <span>Signed in as {userLabel}</span>
                  <button
                    type="button"
                    onClick={onSignOut}
                    className="flex items-center gap-1 hover:text-[#F0EDE6]"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sign out</span>
                  </button>
                </div>

                {stats && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pb-1">
                    <div className="p-3 rounded-xl bg-[#121216] border border-white/8">
                      <p className="text-[11px] text-[#6F6B63]">Matches</p>
                      <p className="font-display text-2xl text-[#F0EDE6] tabular-nums">{stats.matchesPlayed}</p>
                    </div>
                    <div className="p-3 rounded-xl bg-[#121216] border border-white/8">
                      <p className="text-[11px] text-[#6F6B63]">Wins</p>
                      <p className="font-display text-2xl text-[#C9A45C] tabular-nums">{stats.wins}</p>
                    </div>
                    <div className="p-3 rounded-xl bg-[#121216] border border-white/8">
                      <p className="text-[11px] text-[#6F6B63]">Win Rate</p>
                      <p className="font-display text-2xl text-[#F0EDE6] tabular-nums">{winRate}</p>
                    </div>
                    <div className="p-3 rounded-xl bg-[#121216] border border-white/8">
                      <p className="text-[11px] text-[#6F6B63]">Top Role</p>
                      <p className="text-xs font-medium text-[#DFD0AE] leading-snug mt-1 truncate" title={favoriteRoleName}>
                        {favoriteRoleName}
                      </p>
                    </div>
                  </div>
                )}

                {stats && stats.wins > 0 && (
                  <p className="text-xs text-[#6F6B63] tabular-nums">
                    Wins by faction — Crew {stats.crewWins} · Imposter {stats.imposterWins} · Independent {stats.independentWins}
                  </p>
                )}

                {archiveLoading ? (
                  <p className="text-sm text-[#9B968B] py-6 text-center">Loading archive...</p>
                ) : archive.length === 0 ? (
                  <p className="text-sm text-[#9B968B] py-6 text-center">
                    No archived matches yet. Finish a game and save your summary from the ending screen.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {archive.map((m) => (
                      <div key={m.id} className="p-3.5 rounded-xl bg-[#121216] border border-white/8 space-y-1">
                        <div className="flex items-center justify-between text-sm gap-2">
                          <span className="font-medium text-[#F0EDE6]">{m.myRoleName}</span>
                          <div className="flex items-center gap-3">
                            <span className={m.didWin ? 'text-[#C9A45C]' : 'text-[#9B968B]'}>
                              {m.didWin ? 'Victory' : 'Defeat'}
                            </span>
                            <button
                              type="button"
                              aria-label={`Remove archived match ${m.roomCode}`}
                              onClick={() => void onDeleteArchive(m.id)}
                              className="text-[#6F6B63] hover:text-[#E06C7C] transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        <p className="text-xs text-[#9B968B] tabular-nums">
                          Room {m.roomCode} · {m.playerCount} players · {m.totalDays} days
                        </p>
                        <p className="text-xs text-[#6F6B63]">{m.reason}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Clean Footer */}
      <footer className="mt-auto border-t border-white/8 px-5 md:px-10 py-8">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#6F6B63]">
          <span>AFTER HOURS · Trust no one. Survive the night.</span>
          <div className="flex items-center gap-5">
            {authUser ? (
              <button type="button" onClick={onSignOut} className="hover:text-[#F0EDE6] transition-colors">
                Sign out
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setShowArchive(true)}
                className="hover:text-[#F0EDE6] transition-colors"
              >
                Sign in for archive
              </button>
            )}
            <button
              type="button"
              onClick={onGoDisplay}
              className="hover:text-[#F0EDE6] transition-colors"
            >
              Shared Display
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
