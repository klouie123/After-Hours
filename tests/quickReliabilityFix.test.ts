import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { AfterHoursAudioEngine, DEFAULT_AUDIO_PREFS } from '../src/services/audio.ts';
import { AI_READY_AUDIO_KEYS } from '../src/services/audioRegistry.ts';
import { buildVoiceLibraryStatus } from '../src/components/narrator/CinematicNarrator.tsx';
import { AfterHoursGameManager } from '../server/gameManager.ts';
import { InMemoryPersistenceStore } from '../server/persistence/inMemoryStore.ts';
import { createDefaultSettings } from '../game/roles/roleRegistry.ts';
import { computeVisualViewportBounds } from '../src/components/game/ChatBottomSheet.tsx';

type TestFn = (name: string, fn: () => void | Promise<void>) => void;

function createDawnRoom(baseTime: number, withStore = false) {
  const store = withStore ? new InMemoryPersistenceStore() : undefined;
  const gm = new AfterHoursGameManager(store);
  const created = gm.createRoom({
    hostName: 'Host',
    hostAvatar: 'lantern',
    minPlayers: 6,
    maxPlayers: 6,
    now: baseTime,
  });

  const tokens: string[] = [created.sessionToken];
  for (let i = 2; i <= 6; i++) {
    const joined = gm.joinRoom({
      roomCode: created.room.code,
      name: `Guest${i}`,
      avatar: 'mask',
      now: baseTime + i,
    });
    assert.equal(joined.ok, true);
    if (joined.ok) tokens.push(joined.sessionToken);
  }

  const hostSession = gm.authenticateToken(created.room.code, created.sessionToken)!;
  assert.equal(gm.startMatch(hostSession, baseTime + 50).ok, true);
  gm.tick(created.room.phaseDeadlineAt!); // ROLE_BRIEFING
  for (const token of tokens) {
    const s = gm.authenticateToken(created.room.code, token)!;
    if (s.player && s.player.isAlive && !s.player.isReady) {
      gm.setReady(s, true, baseTime + 20_000);
    }
  }
  gm.tick(created.room.phaseDeadlineAt!); // NIGHT_ACTIONS
  const dawnAt = created.room.phaseDeadlineAt!;
  gm.tick(dawnAt); // MORNING_ANNOUNCEMENT
  assert.equal(created.room.phase, 'MORNING_ANNOUNCEMENT');
  return { gm, store, room: created.room, hostSession, tokens, dawnAt };
}

export function registerQuickReliabilityFixTests(test: TestFn): void {
  test('Quick Fix A1: vercel.json excludes /audio-ai/ and /audio/ from SPA index.html rewrite', () => {
    const raw = fs.readFileSync(path.resolve(process.cwd(), 'vercel.json'), 'utf8');
    const config = JSON.parse(raw) as { rewrites?: Array<{ source: string; destination: string }> };
    const spaRewrite = config.rewrites?.find((r) => r.destination === '/index.html');
    assert.ok(spaRewrite, 'Expected SPA rewrite to /index.html');
    assert.equal(spaRewrite.source.includes('audio/|'), true);
    assert.equal(spaRewrite.source.includes('audio-ai/|'), true);

    const regex = new RegExp(`^${spaRewrite.source}$`);
    assert.equal(regex.test('/audio/en/lobby_welcome.mp3'), false, 'Human MP3 must bypass SPA rewrite');
    assert.equal(regex.test('/audio-ai/en/lobby_welcome.mp3'), false, 'AI MP3 must bypass SPA rewrite');
    assert.equal(regex.test('/audio-ai/fil/night_whisper_3.mp3'), false, 'FIL AI MP3 must bypass SPA rewrite');
    assert.equal(regex.test('/room/ABC123'), true, 'App routes should still rewrite to index.html');
  });

  test('Quick Fix A2: AI readiness, sample key, and library status respect voiceSource without human fallback', () => {
    const engine = new AfterHoursAudioEngine();
    assert.equal(DEFAULT_AUDIO_PREFS.voiceSource, 'human');

    engine.updatePreferences({ voiceSource: 'ai', language: 'en' });
    assert.equal(engine.isVoiceAssetReady('lobby_welcome', 'en'), true);
    assert.equal(engine.isVoiceAssetReady('night_intro_0', 'en'), true);
    // execution_eliminated is ready in Human but NOT in AI Charon yet
    assert.equal(AI_READY_AUDIO_KEYS.en.has('execution_eliminated'), false);
    assert.equal(engine.isVoiceAssetReady('execution_eliminated', 'en'), false);
    assert.equal(engine.getSampleVoiceKey('en'), 'lobby_welcome');

    const aiSummary = engine.getAiManifestSummary();
    assert.equal(aiSummary.readyFilesCount, 33);
    assert.equal(aiSummary.enReadyCount, 17);
    assert.equal(aiSummary.filReadyCount, 16);
    assert.equal(aiSummary.pendingFilesCount, 13);

    const aiStatus = buildVoiceLibraryStatus(aiSummary, 'en', false, 'ai');
    assert.equal(aiStatus.headline.includes('AI Charon library: 33 / 46'), true);
    assert.equal(aiStatus.currentNote.includes('never substituted with Human voice'), true);

    // Switching back to Human immediately sees Human readiness
    engine.updatePreferences({ voiceSource: 'human', language: 'en' });
    assert.equal(engine.isVoiceAssetReady('execution_eliminated', 'en'), true);
  });

  test('Quick Fix A3: stopVoice detaches handlers, AbortError never poisons missingAssetPaths, and volume reaches 0 with AudioContext active', async () => {
    const origAudio = (globalThis as { Audio?: unknown }).Audio;
    const origWindow = (globalThis as { window?: unknown }).window;

    interface CreatedAudio {
      src: string;
      volume: number;
      crossOrigin: string | null;
      onerror: (() => void) | null;
      onended: (() => void) | null;
      paused: boolean;
      play: () => Promise<void>;
      pause: () => void;
    }

    const created: CreatedAudio[] = [];
    let nextPlay: () => Promise<void> = async () => {};

    class MockGain {
      gain = { value: 1, setTargetAtTime: () => {} };
      connect() {}
      disconnect() {}
    }
    class MockCompressor {
      threshold = { value: 0 };
      knee = { value: 0 };
      ratio = { value: 1 };
      attack = { value: 0 };
      release = { value: 0 };
      connect() {}
      disconnect() {}
    }
    class MockAudioContext {
      state = 'running';
      currentTime = 0;
      sampleRate = 48000;
      destination = {};
      createGain() { return new MockGain(); }
      createDynamicsCompressor() { return new MockCompressor(); }
      resume() { return Promise.resolve(); }
    }
    class MockAudio implements CreatedAudio {
      src: string;
      preload = '';
      volume = 1;
      crossOrigin: string | null = null;
      onerror: (() => void) | null = null;
      onended: (() => void) | null = null;
      paused = false;
      constructor(src: string) {
        this.src = src;
        created.push(this);
      }
      play() { return nextPlay(); }
      pause() { this.paused = true; }
    }

    (globalThis as { window?: unknown }).window = { AudioContext: MockAudioContext };
    (globalThis as { Audio?: unknown }).Audio = MockAudio;

    try {
      const engine = new AfterHoursAudioEngine();
      engine.updatePreferences({ voiceSource: 'ai', language: 'en', voiceEnabled: true, voiceVolume: 0.7 });

      // Start clip 1
      assert.equal(engine.playNarratorEvent({
        id: 'qf-a-1',
        type: 'system',
        title: 'Title',
        lines: ['Line'],
        scene: 'manor_night',
        timestamp: 1,
        dayNumber: 1,
        phase: 'NIGHT_INTRO',
        audioKey: 'night_intro_0',
      }), true);
      const firstEl = created[0];
      assert.equal(firstEl.src, '/audio-ai/en/night_intro_0.mp3');
      assert.equal(firstEl.crossOrigin, null, 'Same-origin narrator audio must not force crossOrigin=anonymous');

      // Muting / setting volume to 0 must update activeVoiceEl.volume even though voiceBus exists
      engine.setMuted(true);
      assert.equal(firstEl.volume, 0);
      engine.setMuted(false);
      engine.updatePreferences({ voiceVolume: 0 });
      assert.equal(firstEl.volume, 0);
      engine.updatePreferences({ voiceVolume: 0.8 });
      assert.equal(firstEl.volume, 0.8);

      // Stopping must detach onerror before clearing src
      engine.stopVoice();
      assert.equal(firstEl.onerror, null);
      assert.equal(firstEl.onended, null);
      assert.equal(firstEl.src, '');
      assert.equal(engine.isVoiceAssetReady('night_intro_0', 'en'), true);

      // AbortError rejection must never poison missingAssetPaths
      nextPlay = async () => {
        const err = new Error('Interrupted');
        err.name = 'AbortError';
        throw err;
      };
      assert.equal(engine.playNarratorEvent({
        id: 'qf-a-2',
        type: 'system',
        title: 'Title',
        lines: ['Line'],
        scene: 'manor_night',
        timestamp: 2,
        dayNumber: 1,
        phase: 'NIGHT_INTRO',
        audioKey: 'night_intro_0',
      }), true);
      await Promise.resolve();
      await Promise.resolve();
      assert.equal(engine.isVoiceAssetReady('night_intro_0', 'en'), true);

      // NotAllowedError schedules a single retry on unlock()
      nextPlay = async () => {
        const err = new Error('Autoplay blocked');
        err.name = 'NotAllowedError';
        throw err;
      };
      assert.equal(engine.playNarratorEvent({
        id: 'qf-a-3',
        type: 'system',
        title: 'Title',
        lines: ['Line'],
        scene: 'manor_night',
        timestamp: 3,
        dayNumber: 1,
        phase: 'NIGHT_INTRO',
        audioKey: 'lobby_welcome',
      }), true);
      await Promise.resolve();
      await Promise.resolve();
      const beforeRetry = created.length;
      nextPlay = async () => {};
      engine.unlock();
      assert.equal(created.length, beforeRetry + 1);
      assert.equal(created.at(-1)?.src, '/audio-ai/en/lobby_welcome.mp3');
    } finally {
      (globalThis as { Audio?: unknown }).Audio = origAudio;
      (globalThis as { window?: unknown }).window = origWindow;
    }
  });

  test('Quick Fix B: single ambience instance persists across phase transitions and disconnects cleanly on stop', () => {
    const origWindow = (globalThis as { window?: unknown }).window;

    let oscCreated = 0;
    let bufferSrcCreated = 0;
    let stoppedCount = 0;
    let disconnectedCount = 0;

    class MockNode {
      connect() {}
      disconnect() { disconnectedCount += 1; }
    }
    class MockGain extends MockNode {
      gain = { value: 0, setTargetAtTime: () => {} };
    }
    class MockFilter extends MockNode {
      type = 'lowpass';
      frequency = { value: 260, setTargetAtTime: () => {} };
      Q = { value: 1 };
    }
    class MockOsc extends MockNode {
      type = 'sine';
      frequency = { value: 80, setTargetAtTime: () => {} };
      constructor() { super(); oscCreated += 1; }
      start() {}
      stop() { stoppedCount += 1; }
    }
    class MockBufferSource extends MockNode {
      buffer: unknown = null;
      loop = false;
      constructor() { super(); bufferSrcCreated += 1; }
      start() {}
      stop() { stoppedCount += 1; }
    }
    class MockCompressor extends MockNode {
      threshold = { value: 0 };
      knee = { value: 0 };
      ratio = { value: 1 };
      attack = { value: 0 };
      release = { value: 0 };
    }
    class MockAudioContext {
      state = 'running';
      currentTime = 0;
      sampleRate = 8000;
      destination = {};
      createGain() { return new MockGain(); }
      createBiquadFilter() { return new MockFilter(); }
      createOscillator() { return new MockOsc(); }
      createBufferSource() { return new MockBufferSource(); }
      createDynamicsCompressor() { return new MockCompressor(); }
      createBuffer(_ch: number, len: number) {
        const data = new Float32Array(len);
        return { getChannelData: () => data };
      }
      resume() { return Promise.resolve(); }
    }

    (globalThis as { window?: unknown }).window = { AudioContext: MockAudioContext };

    try {
      const engine = new AfterHoursAudioEngine();
      engine.updatePreferences({ ambienceEnabled: true, ambienceVolume: 0.4 });
      engine.startAmbience();
      assert.equal(oscCreated, 2, 'Expected fundamental + harmonic oscillator');
      assert.equal(bufferSrcCreated, 1, 'Expected single noise buffer source');

      // Repeated starts and phase transitions must reuse the single instance
      engine.startAmbience();
      engine.applyPhaseAtmosphere('NIGHT_INTRO', false);
      engine.applyPhaseAtmosphere('NIGHT_ACTIONS', false);
      engine.applyPhaseAtmosphere('MORNING_ANNOUNCEMENT', false);
      engine.startAmbience();
      assert.equal(oscCreated, 2, 'Must not create duplicate oscillators');
      assert.equal(bufferSrcCreated, 1, 'Must not create duplicate noise sources');

      // Stop must stop and disconnect nodes cleanly
      engine.stopAmbience();
      assert.equal(stoppedCount, 3);
      assert.ok(disconnectedCount >= 6, 'Expected ambient nodes to disconnect on stop');

      // Can restart cleanly after stop
      engine.startAmbience();
      assert.equal(oscCreated, 4);
      assert.equal(bufferSrcCreated, 2);
      engine.stopAmbience();
    } finally {
      (globalThis as { window?: unknown }).window = origWindow;
    }
  });

  test('Quick Fix C: ChatBottomSheet keeps focus stable across rerenders and ChatPanel avoids viewport scrollIntoView', () => {
    const sheetSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/game/ChatBottomSheet.tsx'), 'utf8');
    assert.equal(sheetSrc.includes('onCloseRef'), true, 'ChatBottomSheet must store onClose in a ref');
    assert.equal(sheetSrc.includes('}, [open]);'), true, 'Focus effect must depend strictly on [open]');
    assert.equal(sheetSrc.includes('}, [open, onClose]);'), false, 'Must not re-run focus cleanup when onClose identity changes');

    const chatSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/chat/ChatPanel.tsx'), 'utf8');
    assert.equal(chatSrc.includes('scrollIntoView'), false, 'ChatPanel must not call scrollIntoView on mobile viewport');
    assert.equal(chatSrc.includes('container.scrollTop = container.scrollHeight;'), true);

    const gameSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/pages/GamePage.tsx'), 'utf8');
    assert.equal(gameSrc.includes('const closeChatOverlay = useCallback('), true);
    assert.equal(gameSrc.includes('onClose={closeChatOverlay}'), true);

    // Tall sheet mode & soft keyboard repositioning
    assert.equal(sheetSrc.includes('visualViewport'), true);
    assert.equal(sheetSrc.includes('z-[60]'), true);
    assert.equal(sheetSrc.includes('sheet\n'), true);
    assert.equal(chatSrc.includes("sheet\n          ? 'flex-1 h-full min-h-0'"), true);

    const indexHtml = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
    assert.equal(indexHtml.includes('interactive-widget=resizes-content'), true);

    const closedMetrics = computeVisualViewportBounds({
      innerHeight: 844,
      viewportHeight: 844,
      viewportOffsetTop: 0,
    });
    assert.deepEqual(closedMetrics, { height: 844, offsetTop: 0, keyboardOpen: false });

    const openMetrics = computeVisualViewportBounds({
      innerHeight: 844,
      viewportHeight: 508,
      viewportOffsetTop: 20,
    });
    assert.deepEqual(openMetrics, { height: 508, offsetTop: 20, keyboardOpen: true });

    const fallbackMetrics = computeVisualViewportBounds({ innerHeight: 800 });
    assert.deepEqual(fallbackMetrics, { height: 800, offsetTop: 0, keyboardOpen: false });
  });

  test('Quick Fix D: Dawn (MORNING_ANNOUNCEMENT) defaults to 20s, preserves server authority across pause/reconnect, and leaves other timers untouched', async () => {
    const defaults = createDefaultSettings(6);
    assert.equal(defaults.morningDurationSec, 20);
    assert.equal(defaults.nightActionDurationSec, 30);
    assert.equal(defaults.discussionDurationSec, 120);
    assert.equal(defaults.votingDurationSec, 60);
    assert.equal(defaults.nightIntroDurationSec, 15);
    assert.equal(defaults.executionDurationSec, 12);

    const baseTime = 1_950_000_000_000;
    const { gm, store, room, hostSession, tokens, dawnAt } = createDawnRoom(baseTime, true);
    assert.equal(room.phaseDeadlineAt, dawnAt + 20_000);

    // Must NOT advance at the old 12s mark or 1ms before 20s
    gm.tick(dawnAt + 12_000);
    assert.equal(room.phase, 'MORNING_ANNOUNCEMENT');
    gm.tick(dawnAt + 19_999);
    assert.equal(room.phase, 'MORNING_ANNOUNCEMENT');

    // Pause at 5s elapsed -> 15s remaining
    const pauseAt = dawnAt + 5_000;
    assert.equal(gm.pauseGame(hostSession, { now: pauseAt }).ok, true);
    assert.equal(room.pause.pausedRemainingMs, 15_000);
    const resumeAt = pauseAt + 10_000;
    assert.equal(gm.resumeGame(hostSession, { now: resumeAt }).ok, true);
    assert.equal(room.phaseDeadlineAt, resumeAt + 15_000);

    // Reconnect mid-Dawn restores exact remaining time
    await gm.flushPendingWrites();
    const reconnectAt = resumeAt + 4_000;
    const recoveredGm = new AfterHoursGameManager(store);
    await recoveredGm.recoverFromPersistence(reconnectAt);
    const session = recoveredGm.authenticateToken(room.code, tokens[1])!;
    const restored = recoveredGm.buildClientState(session.room, session.player, false, reconnectAt);
    assert.equal(restored.phase, 'MORNING_ANNOUNCEMENT');
    assert.equal(restored.phaseDeadlineAt! - restored.serverTime, 11_000);

    // Advances cleanly only at authoritative deadline
    gm.tick(resumeAt + 14_999);
    assert.equal(room.phase, 'MORNING_ANNOUNCEMENT');
    gm.tick(resumeAt + 15_000);
    assert.notEqual(room.phase, 'MORNING_ANNOUNCEMENT');
  });
}
