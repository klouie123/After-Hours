import assert from 'node:assert/strict';
import fs from 'node:fs';
import { AfterHoursGameManager } from '../server/gameManager.ts';
import { InMemoryPersistenceStore } from '../server/persistence/inMemoryStore.ts';
import {
  buildBalancedRolePool,
  getBalancedRoleCounts,
  ROLE_REGISTRY,
  summarizeRoleComposition,
  SUPPORTED_MAX_PLAYERS,
  SUPPORTED_MIN_PLAYERS,
  validateRoleSetup,
} from '../game/roles/roleRegistry.ts';
import {
  AfterHoursAudioEngine,
  computeMixedLevels,
  DEFAULT_AUDIO_PREFS,
  seedNarratorHistorySafely,
  VOICE_DUCKING_MULTIPLIER,
} from '../src/services/audio.ts';
import {
  AUDIO_ASSET_MANIFEST,
  getAudioManifestCounts,
  isAudioEntryReady,
  MIN_VALID_AUDIO_BYTES,
  PHASE_ATMOSPHERE,
} from '../src/services/audioRegistry.ts';
import { buildVoiceLibraryStatus } from '../src/components/narrator/CinematicNarrator.tsx';
import {
  buildLobbyNarration,
  buildNightIntroNarration,
  getNightIntroVariantIndex,
} from '../game/narration/narratorTemplates.ts';
import { localizeNarratorEvent } from '../src/services/narrationLocalization.ts';
import type { PublicNarratorEvent, RoleId } from '../shared/types.ts';

type TestFn = (name: string, fn: () => void | Promise<void>) => void;

export function registerAutoBalanceAudioTests(test: TestFn): void {
  test('Auto-balancing: every supported player count (6..20) is valid, unique, and balanced', () => {
    assert.equal(SUPPORTED_MIN_PLAYERS, 6);
    assert.equal(SUPPORTED_MAX_PLAYERS, 20);

    for (let n = SUPPORTED_MIN_PLAYERS; n <= SUPPORTED_MAX_PLAYERS; n++) {
      const counts = getBalancedRoleCounts(n);
      const check = validateRoleSetup(n, counts);
      assert.equal(check.valid, true, `Count ${n} failed validation: ${check.errors.join(', ')}`);

      const summary = summarizeRoleComposition(counts);
      assert.equal(summary.total, n, `Total mismatch for count ${n}`);
      assert.equal(counts.assassin, 1, `Count ${n} must include exactly 1 Assassin`);
      assert.equal(summary.imposter >= 1, true, `Count ${n} needs at least 1 Imposter`);
      assert.equal(
        summary.imposter < summary.crew,
        true,
        `Count ${n}: Imposters (${summary.imposter}) must be fewer than Crew (${summary.crew})`
      );

      for (const [roleId, rawCount] of Object.entries(counts)) {
        const c = rawCount ?? 0;
        if (roleId !== 'crew_member') {
          assert.equal(c <= 1, true, `Count ${n}: unique role ${roleId} duplicated (${c})`);
        }
        assert.ok(roleId in ROLE_REGISTRY, `Count ${n}: unknown role ${roleId}`);
      }

      const pool = buildBalancedRolePool(n);
      assert.equal(pool.length, n, `Pool length mismatch for count ${n}`);
    }

    // Duplicate unique role rejected explicitly
    const dupCheck = validateRoleSetup(6, {
      assassin: 1,
      detective: 2,
      doctor: 1,
      joker: 1,
      crew_member: 1,
    });
    assert.equal(dupCheck.valid, false);
    assert.match(dupCheck.errors.join(' '), /Unique role/i);
  });

  test('Room min/max player validation rejects invalid bounds and enforces lobby capacity', () => {
    const gm = new AfterHoursGameManager(new InMemoryPersistenceStore());
    const t0 = 1_700_000_000_000;
    const created = gm.createRoom({
      hostName: 'Elena',
      hostAvatar: 'lantern',
      minPlayers: 6,
      maxPlayers: 12,
      now: t0,
    });
    assert.equal(created.room.settings.minPlayers, 6);
    assert.equal(created.room.settings.maxPlayers, 12);

    const hostSession = gm.authenticateToken(created.room.code, created.sessionToken)!;

    // Out-of-range bounds rejected
    assert.equal(gm.updateSettings(hostSession, { minPlayers: 5 }).ok, false);
    assert.equal(gm.updateSettings(hostSession, { maxPlayers: 21 }).ok, false);
    assert.equal(gm.updateSettings(hostSession, { minPlayers: 13 }).ok, false);
    assert.equal(gm.updateSettings(hostSession, { minPlayers: 10, maxPlayers: 8 }).ok, false);

    // Valid update succeeds
    assert.equal(gm.updateSettings(hostSession, { minPlayers: 7, maxPlayers: 10 }).ok, true);
    assert.equal(created.room.settings.minPlayers, 7);
    assert.equal(created.room.settings.maxPlayers, 10);

    // Join 7 more players (8 total including host)
    for (let i = 1; i <= 7; i++) {
      assert.equal(
        gm.joinRoom({ roomCode: created.room.code, name: `Guest${i}`, avatar: 'mask', now: t0 + i })
          .ok,
        true
      );
    }

    // Reducing maxPlayers below seated count (8) rejected
    const shrinkErr = gm.updateSettings(hostSession, { maxPlayers: 7 });
    assert.equal(shrinkErr.ok, false);
    if (!shrinkErr.ok) assert.equal(shrinkErr.status, 400);

    // Start blocked when below minimum (raise min to 9 with 8 seated)
    assert.equal(gm.updateSettings(hostSession, { minPlayers: 9 }).ok, true);
    const belowMin = gm.startMatch(hostSession, t0 + 100);
    assert.equal(belowMin.ok, false);
    if (!belowMin.ok) assert.equal(belowMin.status, 400);

    // Lowering min back to 6 allows starting with 8 seated (does NOT require reaching max 10)
    assert.equal(gm.updateSettings(hostSession, { minPlayers: 6 }).ok, true);
    assert.equal(gm.startMatch(hostSession, t0 + 110).ok, true);
    assert.equal(created.room.phase, 'ROLE_ASSIGNMENT');
    assert.equal(created.room.roles.size, 8);
  });

  test('Auto-balanced start uses actual eligible roster (host + humans + bots), recalculates on roster change, and ignores client roleCounts', async () => {
    const gm = new AfterHoursGameManager(new InMemoryPersistenceStore());
    const t0 = 1_700_000_010_000;
    const { room, sessionToken } = gm.createRoom({
      hostName: 'Host',
      hostAvatar: 'crown',
      minPlayers: 6,
      maxPlayers: 12,
      now: t0,
    });
    const hostSession = gm.authenticateToken(room.code, sessionToken)!;

    // Attempt to tamper with roleCounts via updateSettings — must be ignored server-side
    assert.equal(
      gm.updateSettings(hostSession, {
        roleCounts: { assassin: 5, crew_member: 2 } as Partial<Record<RoleId, number>>,
      }).ok,
      true
    );

    // Add 4 humans (5 total) + 3 bots (8 total)
    const guestTokens: string[] = [];
    for (let i = 1; i <= 4; i++) {
      const joined = gm.joinRoom({
        roomCode: room.code,
        name: `Human${i}`,
        avatar: 'raven',
        now: t0 + i,
      });
      assert.equal(joined.ok, true);
      if (joined.ok) guestTokens.push(joined.sessionToken);
    }
    const addBotsRes = await gm.addBots(hostSession, { profile: 'random', count: 3, now: t0 + 10 });
    assert.equal(addBotsRes.ok, true);
    assert.equal(room.players.size, 8);

    // Remove one bot before start -> roster is now 7 (1 host + 4 humans + 2 bots)
    assert.equal(addBotsRes.ok, true);
    if (!addBotsRes.ok) return;
    const removeRes = await gm.removeBot(hostSession, addBotsRes.addedBotIds[0]);
    assert.equal(removeRes.ok, true);
    assert.equal(room.players.size, 7);

    // Start match with 7 players inside [6, 12]
    assert.equal(gm.startMatch(hostSession, t0 + 200).ok, true);
    assert.equal(room.roles.size, 7);

    const assignedCounts: Partial<Record<RoleId, number>> = {};
    for (const rec of room.roles.values()) {
      const roleId = rec.roleId as RoleId;
      assignedCounts[roleId] = (assignedCounts[roleId] ?? 0) + 1;
    }
    assert.deepEqual(assignedCounts, getBalancedRoleCounts(7));
    assert.equal(assignedCounts.assassin, 1);

    // Roster composition is frozen once ROLE_ASSIGNMENT begins
    const lateJoin = gm.joinRoom({
      roomCode: room.code,
      name: 'LateGuest',
      avatar: 'owl',
      now: t0 + 300,
    });
    assert.equal(lateJoin.ok, false);
    assert.equal(room.roles.size, 7);

    // Verify client-side state never exposes other players' roles during active play
    const view = gm.buildClientState(room, room.players.values().next().value ?? null, false);
    for (const p of view.players) {
      assert.equal(p.revealedRole, undefined);
      assert.equal(p.revealedFaction, undefined);
    }
  });

  test('Audio engine mixing balance, ducking, manifest honesty, deduplication, and missing-file fallback', () => {
    // 1. Default mixing hierarchy: Narrator > SFX > Ambience
    assert.ok(DEFAULT_AUDIO_PREFS.voiceVolume > DEFAULT_AUDIO_PREFS.sfxVolume);
    assert.ok(DEFAULT_AUDIO_PREFS.sfxVolume > DEFAULT_AUDIO_PREFS.ambienceVolume);

    // 2. Manifest honesty check: every ready locale MUST match a real non-empty MP3 on disk (32 ready, 14 pending)
    const engine = new AfterHoursAudioEngine();
    const summary = engine.getManifestSummary();
    assert.equal(summary.total, 23);
    assert.equal(summary.totalFiles, 46);
    assert.equal(summary.readyFilesCount, 32);
    assert.equal(summary.readyCount, 16);
    for (const [key, entry] of Object.entries(AUDIO_ASSET_MANIFEST)) {
      for (const lang of ['en', 'fil'] as const) {
        const claimedReady = entry.readyLanguages
          ? Boolean(entry.readyLanguages[lang])
          : entry.status === 'ready';
        const diskPath = `public${entry.paths[lang]}`;
        const exists = fs.existsSync(diskPath) && fs.statSync(diskPath).size > 2048;
        assert.equal(claimedReady, exists, `Mismatch for ${key} (${lang})`);
      }
    }

    // 3. Atmosphere levels are calibrated audible (no longer sub-bass double-attenuated 0.0044)
    const nightLevels = computeMixedLevels({
      phase: 'NIGHT_ACTIONS',
      isPaused: false,
      isVoiceActive: false,
      muted: false,
      prefs: { ...DEFAULT_AUDIO_PREFS, ambienceVolume: 1 },
    });
    assert.ok(nightLevels.droneGain >= 0.15, `Expected audible night drone gain, got ${nightLevels.droneGain}`);
    assert.ok(nightLevels.windGain >= 0.08, `Expected audible night wind gain, got ${nightLevels.windGain}`);
    assert.ok(PHASE_ATMOSPHERE.NIGHT_ACTIONS.droneFreqHz >= 65);

    // 4. Narrator ducking lowers ambience smoothly during active speech
    const duckedNightLevels = computeMixedLevels({
      phase: 'NIGHT_ACTIONS',
      isPaused: false,
      isVoiceActive: true,
      muted: false,
      prefs: { ...DEFAULT_AUDIO_PREFS, ambienceVolume: 1 },
    });
    assert.ok(
      Math.abs(duckedNightLevels.droneGain - nightLevels.droneGain * VOICE_DUCKING_MULTIPLIER) < 0.0001
    );

    // 5. Muted zeros every bus
    const mutedLevels = computeMixedLevels({
      phase: 'NIGHT_ACTIONS',
      isPaused: false,
      isVoiceActive: true,
      muted: true,
      prefs: DEFAULT_AUDIO_PREFS,
    });
    assert.equal(mutedLevels.voiceGain, 0);
    assert.equal(mutedLevels.droneGain, 0);
    assert.equal(mutedLevels.windGain, 0);
    assert.equal(mutedLevels.sfxBusGain, 0);

    // 6. Seeded deduplication & graceful missing-file fallback (returns false cleanly, never throws)
    engine.seedPlayedEvents([{ id: 'ev-past' }]);
    assert.equal(engine.hasPlayedEvent('ev-past'), true);
    assert.equal(
      engine.playNarratorEvent({
        id: 'ev-past',
        type: 'phase_change',
        title: 'Past',
        lines: ['Old'],
        scene: 'manor_night',
        timestamp: 1,
        dayNumber: 1,
        phase: 'NIGHT_INTRO',
        audioKey: 'night_intro_0',
      }),
      false
    );
    assert.equal(
      engine.playNarratorEvent({
        id: 'ev-new-pending',
        type: 'phase_change',
        title: 'New',
        lines: ['Pending'],
        scene: 'manor_night',
        timestamp: 2,
        dayNumber: 1,
        phase: 'NIGHT_INTRO',
        audioKey: 'night_intro_0',
      }),
      false
    );
    assert.equal(engine.hasPlayedEvent('ev-new-pending'), true);
    assert.equal(engine.isVoiceDucking(), false);
  });

  test('Partial narrator release (32/46): exact manifest table, valid MP3 disk files, and missing-file guard', () => {
    const counts = getAudioManifestCounts(AUDIO_ASSET_MANIFEST);
    assert.equal(counts.total, 23);
    assert.equal(counts.totalFiles, 46);
    assert.equal(counts.readyFilesCount, 32);
    assert.equal(counts.pendingFilesCount, 14);
    assert.equal(counts.enReadyCount, 16);
    assert.equal(counts.enTotalCount, 23);
    assert.equal(counts.filReadyCount, 16);
    assert.equal(counts.filTotalCount, 23);
    assert.equal(counts.readyCount, 16);
    assert.equal(counts.pendingCount, 7);

    const expectedReady: Record<string, { en: boolean; fil: boolean }> = {
      lobby_welcome: { en: true, fil: true },
      role_assignment: { en: true, fil: true },
      role_briefing: { en: true, fil: true },
      night_intro_0: { en: true, fil: true },
      night_intro_1: { en: true, fil: true },
      night_intro_2: { en: true, fil: true },
      night_whisper_0: { en: true, fil: true },
      night_whisper_1: { en: true, fil: true },
      night_whisper_2: { en: true, fil: true },
      morning_peaceful: { en: true, fil: true },
      morning_deaths: { en: true, fil: true },
      morning_key_crew_loss: { en: true, fil: true },
      voting_start: { en: true, fil: true },
      execution_eliminated: { en: true, fil: true },
      game_over_crew: { en: true, fil: true },
      game_over_imposter: { en: true, fil: true },
    };

    for (const [key, entry] of Object.entries(AUDIO_ASSET_MANIFEST)) {
      const exp = expectedReady[key] ?? { en: false, fil: false };
      for (const lang of ['en', 'fil'] as const) {
        assert.equal(entry.paths[lang], `/audio/${lang}/${key}.mp3`);
        assert.equal(isAudioEntryReady(entry, lang), exp[lang], `Expected ${key}/${lang} ready=${exp[lang]}`);

        const diskPath = `public${entry.paths[lang]}`;
        if (exp[lang]) {
          assert.equal(fs.existsSync(diskPath), true, `Missing verified MP3: ${diskPath}`);
          const stat = fs.statSync(diskPath);
          assert.ok(stat.size > MIN_VALID_AUDIO_BYTES, `File too small: ${diskPath} (${stat.size})`);
          const buf = fs.readFileSync(diskPath);
          const hasId3 = buf.subarray(0, 3).toString('ascii') === 'ID3';
          const hasMpegSync = buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0;
          assert.equal(hasId3 || hasMpegSync, true, `Invalid MP3 header: ${diskPath}`);
        } else {
          assert.equal(fs.existsSync(diskPath), false, `Unexpected file for pending entry: ${diskPath}`);
        }
      }
    }

    // Missing or empty path can never be reported ready
    assert.equal(isAudioEntryReady(undefined, 'en'), false);
    assert.equal(
      isAudioEntryReady(
        {
          ...AUDIO_ASSET_MANIFEST.lobby_welcome,
          paths: { en: '', fil: '/audio/fil/lobby_welcome.mp3' },
        },
        'en'
      ),
      false
    );
  });

  test('Partial narrator playback: locale isolation, graceful fallbacks, no retry loops, autoplay retry, and reconnect suppression', async () => {
    const prevWindow = (globalThis as { window?: unknown }).window;
    const prevAudio = (globalThis as { Audio?: unknown }).Audio;

    interface MockAudioRecord {
      src: string;
      volume: number;
      preload: string;
      crossOrigin: string | null;
      onerror: (() => void) | null;
      onended: (() => void) | null;
      playCalls: number;
      pauseCalls: number;
    }

    const created: MockAudioRecord[] = [];
    let playBehavior: () => Promise<void> = async () => {};

    class MockAudio implements MockAudioRecord {
      src: string;
      volume = 1;
      preload = '';
      crossOrigin: string | null = null;
      onerror: (() => void) | null = null;
      onended: (() => void) | null = null;
      playCalls = 0;
      pauseCalls = 0;
      constructor(src: string) {
        this.src = src;
        created.push(this);
      }
      play(): Promise<void> {
        this.playCalls += 1;
        return playBehavior();
      }
      pause(): void {
        this.pauseCalls += 1;
      }
    }

    const makeEv = (id: string, audioKey: string): PublicNarratorEvent => ({
      id,
      type: 'phase_change',
      title: 'Test',
      lines: ['Line'],
      scene: 'manor_night',
      timestamp: 1000,
      dayNumber: 1,
      phase: 'NIGHT_INTRO',
      audioKey,
    });

    (globalThis as { window?: unknown }).window = {};
    (globalThis as { Audio?: unknown }).Audio = MockAudio;

    try {
      const engine = new AfterHoursAudioEngine();

      // 1. Ready English asset plays exact EN path
      engine.updatePreferences({ language: 'en', voiceEnabled: true, ambienceEnabled: true, sfxEnabled: true });
      assert.equal(engine.playNarratorEvent(makeEv('en-brief', 'role_briefing')), true);
      assert.equal(created.at(-1)?.src, '/audio/en/role_briefing.mp3');
      // Duplicate event ID suppressed
      assert.equal(engine.playNarratorEvent(makeEv('en-brief', 'role_briefing')), false);
      assert.equal(created.length, 1);

      // 2. Switching to Filipino plays exact FIL path (never reuses EN)
      engine.updatePreferences({ language: 'fil' });
      assert.equal(engine.playNarratorEvent(makeEv('fil-brief', 'role_briefing')), true);
      assert.equal(created.at(-1)?.src, '/audio/fil/role_briefing.mp3');
      assert.equal(created.length, 2);

      // 3. Ready Filipino night_intro_1 plays exact FIL path
      assert.equal(engine.playNarratorEvent(makeEv('fil-ni1', 'night_intro_1')), true);
      assert.equal(created.at(-1)?.src, '/audio/fil/night_intro_1.mp3');
      assert.equal(created.length, 3);

      // 4. Switching back to English plays exact EN night_intro_1 path
      engine.updatePreferences({ language: 'en' });
      assert.equal(engine.playNarratorEvent(makeEv('en-ni1', 'night_intro_1')), true);
      assert.equal(created.at(-1)?.src, '/audio/en/night_intro_1.mp3');
      assert.equal(created.length, 4);

      // 5. Pending key (both locales unrecorded) returns false cleanly without substituting another clip
      assert.equal(engine.playNarratorEvent(makeEv('en-pend', 'discussion_start')), false);
      engine.updatePreferences({ language: 'fil' });
      assert.equal(engine.playNarratorEvent(makeEv('fil-pend', 'night_whisper_3')), false);
      engine.updatePreferences({ language: 'en' });
      assert.equal(created.length, 4);

      // 6. Missing file (onerror) caches failure and stops retrying even with forceReplay
      assert.equal(engine.playNarratorEvent(makeEv('en-ra-1', 'role_assignment')), true);
      assert.equal(created.length, 5);
      created.at(-1)!.onerror?.();
      assert.equal(engine.isVoiceDucking(), false);
      assert.equal(engine.isVoiceAssetReady('role_assignment', 'en'), false);
      assert.equal(engine.playNarratorEvent(makeEv('en-ra-2', 'role_assignment'), { forceReplay: true }), false);
      assert.equal(created.length, 5, 'Failed asset must not retry in a loop');

      // 7. Invalid media (play rejects with NotSupportedError) caches failure and clears ducking
      playBehavior = async () => {
        const err = new Error('Unsupported format');
        err.name = 'NotSupportedError';
        throw err;
      };
      assert.equal(engine.playNarratorEvent(makeEv('en-ni0-1', 'night_intro_0')), true);
      await Promise.resolve();
      await Promise.resolve();
      assert.equal(engine.isVoiceDucking(), false);
      assert.equal(engine.isVoiceAssetReady('night_intro_0', 'en'), false);
      assert.equal(engine.playNarratorEvent(makeEv('en-ni0-2', 'night_intro_0'), { forceReplay: true }), false);
      assert.equal(created.length, 6, 'Invalid media must not retry in a loop');

      // 8. Browser autoplay restriction (NotAllowedError) retries once on unlock without marking missing
      playBehavior = async () => {
        const err = new Error('Autoplay blocked');
        err.name = 'NotAllowedError';
        throw err;
      };
      assert.equal(engine.playNarratorEvent(makeEv('en-lw-blocked', 'lobby_welcome')), true);
      await Promise.resolve();
      await Promise.resolve();
      assert.equal(engine.isVoiceAssetReady('lobby_welcome', 'en'), true);
      playBehavior = async () => {};
      const beforeUnlock = created.length;
      engine.unlock();
      assert.equal(created.length, beforeUnlock + 1);
      assert.equal(created.at(-1)?.src, '/audio/en/lobby_welcome.mp3');

      // 9. Voice disabled / muted suppress voice playback while preserving ambience/SFX prefs
      engine.updatePreferences({ voiceEnabled: false });
      assert.equal(engine.playNarratorEvent(makeEv('en-lw-muted', 'lobby_welcome')), false);
      assert.equal(engine.getSampleVoiceKey('en'), 'lobby_welcome');
      assert.equal(engine.getSampleVoiceKey('fil'), 'lobby_welcome');

      const offLevels = computeMixedLevels({
        phase: 'NIGHT_ACTIONS',
        isPaused: false,
        isVoiceActive: false,
        muted: false,
        prefs: { ...DEFAULT_AUDIO_PREFS, voiceEnabled: false, ambienceEnabled: false, sfxEnabled: true },
      });
      assert.equal(offLevels.voiceGain, 0);
      assert.equal(offLevels.droneGain, 0);
      assert.equal(offLevels.windGain, 0);
      assert.ok(offLevels.sfxBusGain > 0);

      // 10. Reconnection seeds history + current event so historical lines never replay
      engine.updatePreferences({ voiceEnabled: true, language: 'fil' });
      const beforeSeed = created.length;
      engine.seedPlayedEvents([makeEv('hist-1', 'lobby_welcome'), makeEv('hist-curr', 'night_intro_0')]);
      assert.equal(engine.playNarratorEvent(makeEv('hist-1', 'lobby_welcome')), false);
      assert.equal(engine.playNarratorEvent(makeEv('hist-curr', 'night_intro_0')), false);
      assert.equal(created.length, beforeSeed);
      // Fresh post-reconnect event still plays
      assert.equal(engine.playNarratorEvent(makeEv('fresh-post-reconnect', 'night_intro_0')), true);
      assert.equal(created.at(-1)?.src, '/audio/fil/night_intro_0.mp3');
    } finally {
      (globalThis as { window?: unknown }).window = prevWindow;
      (globalThis as { Audio?: unknown }).Audio = prevAudio;
    }

    // Reconnect & cold-start wake retry handlers in App.tsx both seed narrator history before applying state
    const appSrc = fs.readFileSync('src/App.tsx', 'utf8');
    assert.equal(
      appSrc.split('seedNarratorHistorySafely(res.state);').length - 1 >= 2,
      true,
      'Both startWakeRetryLoop and attemptReconnect must call seedNarratorHistorySafely(res.state)'
    );
  });

  test('Partial narrator UI & mobile contracts: accurate progress counts, locale-aware Test Voice, and no speechSynthesis/secrets', () => {
    const summary = getAudioManifestCounts(AUDIO_ASSET_MANIFEST);
    const statusEnReady = buildVoiceLibraryStatus(summary, 'en', true);
    assert.equal(statusEnReady.headline, 'Voice library: 32 / 46 recordings ready');
    assert.equal(statusEnReady.enLine, 'English recordings available: 16 / 23');
    assert.equal(statusEnReady.filLine, 'Filipino recordings available: 16 / 23');
    assert.equal(statusEnReady.remainingLine, 'Remaining recordings: 14 pending');
    assert.match(statusEnReady.currentNote, /English narrator audio is active/);

    const statusFilPendingClip = buildVoiceLibraryStatus(summary, 'fil', false);
    assert.equal(statusFilPendingClip.headline, 'Voice library: 32 / 46 recordings ready');
    assert.match(statusFilPendingClip.currentNote, /awaiting a Filipino recording/);

    // Locale with zero recordings gets a clear explanation
    const statusEmptyLocale = buildVoiceLibraryStatus(
      { ...summary, filReadyCount: 0, readyFilesCount: 4, pendingFilesCount: 42 },
      'fil',
      false
    );
    assert.match(statusEmptyLocale.currentNote, /Filipino voice recordings are still being prepared/);

    // UI source uses dynamic summary + mobile-safe controls + unlock hook
    const narratorSrc = fs.readFileSync('src/components/narrator/CinematicNarrator.tsx', 'utf8');
    assert.equal(narratorSrc.includes('buildVoiceLibraryStatus'), true);
    assert.equal(narratorSrc.includes('getSampleVoiceKey'), true);
    assert.equal(narratorSrc.includes('landscape-compact-card'), true);
    assert.equal(narratorSrc.includes('sm:grid-cols-4'), true);
    assert.equal(narratorSrc.includes('GEMINI_API_KEY'), false);

    const gamePageSrc = fs.readFileSync('src/pages/GamePage.tsx', 'utf8');
    assert.equal(gamePageSrc.includes("window.addEventListener('pointerdown', unlockOnce"), true);
    assert.equal(gamePageSrc.includes('audioEngine.unlock()'), true);

    const audioSrc = fs.readFileSync('src/services/audio.ts', 'utf8');
    assert.equal(audioSrc.includes('speechSynthesis'), false);
    assert.equal(audioSrc.includes('?? entry.paths.en'), false);
  });

  test('Night intro zero-based mapping: Night 1 uses night_intro_0, repeats cleanly, handles invalid days, and matches captions', () => {
    const cases: Array<{ day: number; expectedVariant: number; expectedKey: string; enReady: boolean; filReady: boolean }> = [
      { day: 1, expectedVariant: 0, expectedKey: 'night_intro_0', enReady: true, filReady: true },
      { day: 2, expectedVariant: 1, expectedKey: 'night_intro_1', enReady: true, filReady: true },
      { day: 3, expectedVariant: 2, expectedKey: 'night_intro_2', enReady: true, filReady: true },
      { day: 4, expectedVariant: 0, expectedKey: 'night_intro_0', enReady: true, filReady: true },
      { day: 5, expectedVariant: 1, expectedKey: 'night_intro_1', enReady: true, filReady: true },
      { day: 6, expectedVariant: 2, expectedKey: 'night_intro_2', enReady: true, filReady: true },
    ];

    for (const c of cases) {
      assert.equal(getNightIntroVariantIndex(c.day), c.expectedVariant);
      const ev = buildNightIntroNarration(`nar-night-${c.day}`, c.day);
      assert.equal(ev.audioKey, c.expectedKey);
      assert.equal(ev.templateParams?.variant, c.expectedVariant);
      assert.equal(isAudioEntryReady(AUDIO_ASSET_MANIFEST[ev.audioKey!], 'en'), c.enReady);
      assert.equal(isAudioEntryReady(AUDIO_ASSET_MANIFEST[ev.audioKey!], 'fil'), c.filReady);
    }

    // Night 1 caption & audio key align in both EN and FIL
    const night1 = buildNightIntroNarration('nar-n1', 1);
    assert.equal(night1.title, 'The Town Falls Silent');
    assert.equal(night1.templateKey, 'night_intro_first');
    assert.equal(night1.lines[0], 'The town falls silent.');
    const night1Fil = localizeNarratorEvent(night1, 'fil');
    assert.equal(night1Fil.title, 'Natahimik ang Buong Bayan');
    assert.equal(night1Fil.lines[0], 'Bumaba na ang gabi. Walang katao-tao sa labas.');

    // Night 2+ keep repeat template key
    assert.equal(buildNightIntroNarration('nar-n2', 2).templateKey, 'night_intro_repeat');
    assert.equal(buildNightIntroNarration('nar-n3', 3).templateKey, 'night_intro_repeat');

    // Unexpected day values fall back safely to variant 0 (night_intro_0)
    for (const bad of [0, -1, -7, Number.NaN, Number.POSITIVE_INFINITY]) {
      assert.equal(getNightIntroVariantIndex(bad), 0);
      assert.equal(buildNightIntroNarration('nar-bad', bad).audioKey, 'night_intro_0');
    }
  });

  test('Cold-start wake retry & reconnect history seeding suppress replay and allow new post-recovery events', () => {
    const engine = new AfterHoursAudioEngine();
    const prevWindow = (globalThis as { window?: unknown }).window;
    const prevAudio = (globalThis as { Audio?: unknown }).Audio;
    const playedPaths: string[] = [];

    class MockAudio {
      src: string;
      volume = 1;
      preload = '';
      crossOrigin: string | null = null;
      onerror: (() => void) | null = null;
      onended: (() => void) | null = null;
      constructor(src: string) {
        this.src = src;
        playedPaths.push(src);
      }
      play(): Promise<void> {
        return Promise.resolve();
      }
      pause(): void {}
    }

    (globalThis as { window?: unknown }).window = {};
    (globalThis as { Audio?: unknown }).Audio = MockAudio;

    try {
      const oldEv = buildNightIntroNarration('nar-hist-old', 1);
      const latestPreReconnect = buildNightIntroNarration('nar-hist-latest', 1);
      const freshAfterReconnect = buildNightIntroNarration('nar-fresh-after', 1);

      // Handles null/undefined/empty narratorHistory safely without throwing or corrupting state
      seedNarratorHistorySafely(undefined, engine);
      seedNarratorHistorySafely(null, engine);
      seedNarratorHistorySafely({ narratorHistory: [] }, engine);

      // Simulate cold-start wake recovery payload seeding before applyAuthoritativeState
      seedNarratorHistorySafely(
        { narratorHistory: [oldEv], narrator: latestPreReconnect },
        engine
      );
      assert.equal(engine.hasPlayedEvent('nar-hist-old'), true);
      assert.equal(engine.hasPlayedEvent('nar-hist-latest'), true);
      assert.equal(engine.playNarratorEvent(oldEv), false);
      assert.equal(engine.playNarratorEvent(latestPreReconnect), false);
      assert.equal(playedPaths.length, 0);

      // Genuinely new event received after wake recovery still plays once
      assert.equal(engine.playNarratorEvent(freshAfterReconnect), true);
      assert.deepEqual(playedPaths, ['/audio/en/night_intro_0.mp3']);
      // Duplicate WS copy of the same post-recovery event stays suppressed
      assert.equal(engine.playNarratorEvent(freshAfterReconnect), false);
      assert.equal(playedPaths.length, 1);

      // Verify both startWakeRetryLoop and attemptReconnect invoke seedNarratorHistorySafely BEFORE applyAuthoritativeState
      const appSrc = fs.readFileSync('src/App.tsx', 'utf8');
      const wakeSeedIdx = appSrc.indexOf('seedNarratorHistorySafely(res.state);');
      const wakeApplyIdx = appSrc.indexOf('applyAuthoritativeState(res.state);', wakeSeedIdx);
      assert.ok(wakeSeedIdx > 0 && wakeApplyIdx > wakeSeedIdx);

      const reconnectSeedIdx = appSrc.indexOf('seedNarratorHistorySafely(res.state);', wakeApplyIdx);
      const reconnectApplyIdx = appSrc.indexOf('applyAuthoritativeState(res.state);', reconnectSeedIdx);
      assert.ok(reconnectSeedIdx > wakeApplyIdx && reconnectApplyIdx > reconnectSeedIdx);
    } finally {
      (globalThis as { window?: unknown }).window = prevWindow;
      (globalThis as { Audio?: unknown }).Audio = prevAudio;
    }
  });

  test('Lobby welcome audio: EN/FIL playback, muted/pending fallback, dedupe, refresh suppression, and new-room eligibility', () => {
    const prevWindow = (globalThis as { window?: unknown }).window;
    const prevAudio = (globalThis as { Audio?: unknown }).Audio;
    const playedPaths: string[] = [];

    class MockAudio {
      src: string;
      volume = 1;
      preload = '';
      crossOrigin: string | null = null;
      onerror: (() => void) | null = null;
      onended: (() => void) | null = null;
      constructor(src: string) {
        this.src = src;
        playedPaths.push(src);
      }
      play(): Promise<void> {
        return Promise.resolve();
      }
      pause(): void {}
    }

    (globalThis as { window?: unknown }).window = {};
    (globalThis as { Audio?: unknown }).Audio = MockAudio;

    try {
      const engine = new AfterHoursAudioEngine();
      const welcomeRoomA = buildLobbyNarration('nar-lobby-a', 'ROOMA1');

      // EN automatic lobby welcome
      engine.updatePreferences({ language: 'en', voiceEnabled: true });
      assert.equal(engine.playNarratorEvent(welcomeRoomA), true);
      assert.deepEqual(playedPaths, ['/audio/en/lobby_welcome.mp3']);

      // React rerender / polling / duplicate WS update with same event ID stays suppressed
      assert.equal(engine.playNarratorEvent(welcomeRoomA), false);
      assert.equal(playedPaths.length, 1);

      // FIL automatic lobby welcome for a new lobby event ID
      const welcomeRoomB = buildLobbyNarration('nar-lobby-b', 'ROOMB2');
      engine.updatePreferences({ language: 'fil', voiceEnabled: true });
      assert.equal(engine.playNarratorEvent(welcomeRoomB), true);
      assert.deepEqual(playedPaths, [
        '/audio/en/lobby_welcome.mp3',
        '/audio/fil/lobby_welcome.mp3',
      ]);

      // Refresh/reconnect to existing lobby seeds welcome ID and does not replay
      const welcomeReconnect = buildLobbyNarration('nar-lobby-recon', 'ROOMC3');
      seedNarratorHistorySafely({ narratorHistory: [], narrator: welcomeReconnect }, engine);
      assert.equal(engine.playNarratorEvent(welcomeReconnect), false);
      assert.equal(playedPaths.length, 2);

      // Muted voice falls back silently without creating an Audio element
      const welcomeMuted = buildLobbyNarration('nar-lobby-muted', 'ROOMD4');
      engine.setMuted(true);
      assert.equal(engine.playNarratorEvent(welcomeMuted), false);
      assert.equal(playedPaths.length, 2);
      engine.setMuted(false);

      // Pending clip creates zero Audio requests
      const pendingEv: PublicNarratorEvent = {
        ...buildLobbyNarration('nar-lobby-pending', 'ROOME5'),
        audioKey: 'discussion_start',
      };
      assert.equal(engine.playNarratorEvent(pendingEv), false);
      assert.equal(playedPaths.length, 2);

      // LobbyPage wires audioEngine cleanly with no second narrator system or speechSynthesis
      const lobbySrc = fs.readFileSync('src/pages/LobbyPage.tsx', 'utf8');
      assert.equal(lobbySrc.includes('audioEngine.playNarratorEvent(state.narrator)'), true);
      assert.equal(lobbySrc.includes('[state.narrator.id]'), true);
      assert.equal(lobbySrc.includes('audioEngine.setMuted(!state.settings.audioEnabled)'), true);
      assert.equal(lobbySrc.includes("window.addEventListener('pointerdown', unlockOnce"), true);
      assert.equal(lobbySrc.includes('CinematicNarrator'), false);
      assert.equal(lobbySrc.includes('speechSynthesis'), false);
    } finally {
      (globalThis as { window?: unknown }).window = prevWindow;
      (globalThis as { Audio?: unknown }).Audio = prevAudio;
    }
  });

  test('Vercel static audio routing: /audio/ excluded from SPA rewrite while SPA routes continue working', () => {
    const vercel = JSON.parse(fs.readFileSync('vercel.json', 'utf8')) as {
      outputDirectory?: string;
      rewrites?: Array<{ source: string; destination: string }>;
    };
    assert.equal(vercel.outputDirectory, 'dist');
    assert.ok(Array.isArray(vercel.rewrites) && vercel.rewrites.length >= 1);
    const spaRewrite = vercel.rewrites[0];
    assert.equal(spaRewrite.destination, '/index.html');
    assert.equal(spaRewrite.source.includes('audio/'), true);

    const rewriteRegex = new RegExp(`^${spaRewrite.source}$`);
    // Static audio paths (existing & missing) must NOT rewrite to index.html
    assert.equal(rewriteRegex.test('/audio/en/lobby_welcome.mp3'), false);
    assert.equal(rewriteRegex.test('/audio/fil/night_intro_0.mp3'), false);
    assert.equal(rewriteRegex.test('/audio/en/missing_clip.mp3'), false);
    assert.equal(rewriteRegex.test('/audio/fil/role_briefing.mp3'), false);

    // Other static exclusions remain intact
    assert.equal(rewriteRegex.test('/assets/index.js'), false);
    assert.equal(rewriteRegex.test('/src/assets/bg.webp'), false);
    assert.equal(rewriteRegex.test('/favicon.ico'), false);
    assert.equal(rewriteRegex.test('/robots.txt'), false);
    assert.equal(rewriteRegex.test('/sitemap.xml'), false);

    // Normal SPA routes still rewrite to index.html
    assert.equal(rewriteRegex.test('/'), true);
    assert.equal(rewriteRegex.test('/create'), true);
    assert.equal(rewriteRegex.test('/join'), true);
    assert.equal(rewriteRegex.test('/lobby'), true);
  });
}
