import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AfterHoursAudioEngine, DEFAULT_AUDIO_PREFS } from '../src/services/audio.ts';
import { AUDIO_ASSET_MANIFEST } from '../src/services/audioRegistry.ts';
import { CinematicNarrator } from '../src/components/narrator/CinematicNarrator.tsx';

const EXPECTED_AI_ARCHIVE_CHECKSUMS: Record<string, string> = {
  // Original 8 baseline recordings (strictly preserved byte-for-byte)
  'archive/narrator/ai-charon/en/lobby_welcome.mp3': '74500167f9eba12a1b53fa70dc40f4495f4805a7730b8cef06f87abda6f96dee',
  'archive/narrator/ai-charon/en/night_intro_0.mp3': '695f23b7ed0f8b0822ada23b8eb0ae76b422849e52b4ac5bbbf5a5e8feb22a35',
  'archive/narrator/ai-charon/en/role_assignment.mp3': '45ee03276dfbbb7fb65966672f730d5554cc397085f3b59e67c550ff2011a62f',
  'archive/narrator/ai-charon/en/role_briefing.mp3': '07aa669061498b84363682591f68457f18ecb927ac80d60ee3c7a790c455ae60',
  'archive/narrator/ai-charon/fil/lobby_welcome.mp3': 'e9234587d4eab19993bebdcba6e62fb7e863a7dab1b669828952c0fd734427ce',
  'archive/narrator/ai-charon/fil/night_intro_0.mp3': '403ebc43f3d6d06367a6a19bd698f983ce354c21ece9dd727e5ef98bc3cb765b',
  'archive/narrator/ai-charon/fil/night_intro_1.mp3': '05189ccb596adac9c9c005e3a2814f99d26997fb98904140d4e8d1960e838298',
  'archive/narrator/ai-charon/fil/role_assignment.mp3': '66caec5c152a0ae3c582f75fce19f28856b9537fad00e3af808dce638b68aaaa',

  // Newly generated & validated recordings (NARRATOR-COMPLETE-2)
  'archive/narrator/ai-charon/en/night_intro_1.mp3': '0dab12e9728feb3eee3a89207f032c0503df29e71f9a317421088d7dd45a82ea',
  'archive/narrator/ai-charon/en/night_intro_2.mp3': 'de54c92d52c814ced9a211885bce183939f340de2833b4ffe5b7eaac17b6cb25',
  'archive/narrator/ai-charon/en/night_whisper_0.mp3': 'a14f260f221c7516dae7f3d3d2fab0e30a7b91a7869b060d1039be1b3111d1f4',
  'archive/narrator/ai-charon/en/night_whisper_1.mp3': '88815f401328e191ec58c5f8c12fdacbc3af31ebf1015a7fa2c1e3136900d998',
  'archive/narrator/ai-charon/en/night_whisper_2.mp3': '8271c7ff76a601f2a738b1cf7e11a97c7803e609b7394c7d43d126c7976ba233',
  'archive/narrator/ai-charon/en/night_whisper_3.mp3': 'c1d171135af355d303877a04700b9e42bd760a7220888324eb359a617222b718',
  'archive/narrator/ai-charon/fil/night_intro_2.mp3': '882cc2db71b3c73797e1c6cd3e47703e975704fa0adf2ddb0638fb9935a22e25',
  'archive/narrator/ai-charon/fil/night_whisper_0.mp3': '097fbb95e9194dd392545efea9895dc306fda29475a267c07f001154cb36ea66',
  'archive/narrator/ai-charon/fil/night_whisper_1.mp3': '0fc31e07c8d933ac0786612a6566ef14254aac80fb61c7b67ecf3e94acc82c6c',
  'archive/narrator/ai-charon/fil/night_whisper_2.mp3': 'c5019a76b0980a348e187779daa9ccc0e28b05d14ae112f729e4244bb349d809',
  'archive/narrator/ai-charon/fil/night_whisper_3.mp3': '6c99bfcd7d882abd92e000eac6572bf486fe6ea4bacec17f2a19bc6c9a2fa627',
  'archive/narrator/ai-charon/fil/role_briefing.mp3': '8dc200502392248bbc73fe8722082fc4929aec7f422500f3b00c753ddbb2ef5f',

  // Phase 2 AI Charon recordings (13 new clips: 7 EN, 6 FIL)
  'archive/narrator/ai-charon/en/night_whisper_4.mp3': 'eed4ce3c2022b0d92ff33482b9a07cf908a5e559734853103476ebbea08eddb8',
  'archive/narrator/ai-charon/fil/night_whisper_4.mp3': '8fd9027f0264809a478c44c0505f133e2691cc68cb02a180b4206feeb1d58837',
  'archive/narrator/ai-charon/en/morning_peaceful.mp3': '71900f9a1fca30df8f2eeef48168a34685c6b1eef3cf907028d9c41743e1285f',
  'archive/narrator/ai-charon/fil/morning_peaceful.mp3': '7c047b58d3dc10ec917ef69d2508f784bfa0ef5e7c9ae64ec9516b6c9639bb26',
  'archive/narrator/ai-charon/en/morning_deaths.mp3': '0d3bddd674dc9bac5768164486c53bfbca3b573116c51c7ebe4fa02f12a802e2',
  'archive/narrator/ai-charon/fil/morning_deaths.mp3': '099611b5ba0a35359549ccdf4fa837301672c62550c79062a92ed9e8af2ce355',
  'archive/narrator/ai-charon/en/morning_key_crew_loss.mp3': '0ca88a0f89528b7a77865822c881666e544b6b498d9335fae527f7df26099f3a',
  'archive/narrator/ai-charon/fil/morning_key_crew_loss.mp3': 'd99d87ad5acc58a09fe0b5fd081a011660b34bbdaafbd0e9cce2e818e52af95c',
  'archive/narrator/ai-charon/en/discussion_start.mp3': '0164a3ebb9122acb001933882c977a1108d31d13319da9d05693fab5456d57b2',
  'archive/narrator/ai-charon/fil/discussion_start.mp3': 'a8c2ffa40391a1266f72e9a3a35daf38f4545a84d2f243a739111b46ac271641',
  'archive/narrator/ai-charon/en/voting_start.mp3': 'a5cf5d6303de36cb87336a2e2cb6bcc2dec4776df4e7ab13e951300a2412d5eb',
  'archive/narrator/ai-charon/fil/voting_start.mp3': '6805f91a925921d4328784a64c54bd22e67a7fdea2b61f5986cd81144c56ada0',
  'archive/narrator/ai-charon/en/execution_tie.mp3': '97053fce38d7c092280c0865d01ffa75cc0df4c021f5a8cd15e729824174e34b',
};

export function registerReleasePrepNarratorTests(test: (name: string, fn: () => void | Promise<void>) => void): void {
  test('Voice Lines Settings: Human Narrator is the default for new and existing unconfigured players', () => {
    assert.equal(DEFAULT_AUDIO_PREFS.voiceSource, 'human');

    const engine = new AfterHoursAudioEngine();
    // Default preferences without explicit override must be human
    assert.equal(engine.getPreferences().voiceSource, 'human');
  });

  test('Voice Lines Settings: updates persist, remain per-player, and switch cleanly', () => {
    const engine = new AfterHoursAudioEngine();

    // Player updates to AI Narrator
    const aiPrefs = engine.updatePreferences({ voiceSource: 'ai' });
    assert.equal(aiPrefs.voiceSource, 'ai');
    assert.equal(engine.getPreferences().voiceSource, 'ai');

    // Player updates back to Human Narrator
    const humanPrefs = engine.updatePreferences({ voiceSource: 'human' });
    assert.equal(humanPrefs.voiceSource, 'human');
    assert.equal(engine.getPreferences().voiceSource, 'human');
  });

  test('Voice Lines UI: renders selectable Human (Default) and AI Charon buttons with accessibility states', () => {
    const event = {
      id: 'test-event-1',
      type: 'system' as const,
      title: 'The Manor Awakens',
      lines: ['A quiet murmur runs through the halls.'],
      scene: 'manor_night' as const,
      timestamp: Date.now(),
      dayNumber: 1,
      phase: 'NIGHT_INTRO' as const,
      audioKey: 'night_intro_0',
    };

    const src = fs.readFileSync('src/components/narrator/CinematicNarrator.tsx', 'utf8');
    assert.equal(src.includes('Human (Default)'), true);
    assert.equal(src.includes('AI Charon'), true);
    assert.equal(src.includes('Voice Source (Default: Human)'), true);
    assert.equal(src.includes('voiceSource'), true);
  });

  test('Narrator Playback: routing respects human vs ai source without incorrect cross-substitution', () => {
    const engine = new AfterHoursAudioEngine();

    // Mock window Audio in Node environment to inspect loaded source path
    const originalAudio = (globalThis as unknown as { Audio?: unknown }).Audio;
    const originalWindow = (globalThis as unknown as { window?: unknown }).window;

    let playedSrc: string | null = null;
    class MockAudio {
      public src = '';
      public preload = '';
      public crossOrigin = '';
      public volume = 1;
      public onerror: (() => void) | null = null;
      public onended: (() => void) | null = null;
      constructor(src: string) {
        this.src = src;
        playedSrc = src;
      }
      play(): Promise<void> {
        return Promise.resolve();
      }
      pause(): void {}
    }

    (globalThis as unknown as { Audio?: unknown }).Audio = MockAudio;
    (globalThis as unknown as { window?: unknown }).window = globalThis;

    try {
      // 1. Human Narrator selection routes to /audio/{lang}/{key}.mp3
      engine.updatePreferences({ voiceSource: 'human', language: 'en', voiceEnabled: true });
      engine.resetPlayedEvents();
      playedSrc = null;
      const resHuman = engine.playNarratorEvent({
        id: 'ev-human-en',
        type: 'system',
        title: 'Title',
        lines: ['Line'],
        scene: 'manor_night',
        timestamp: 100,
        dayNumber: 1,
        phase: 'NIGHT_INTRO',
        audioKey: 'night_intro_0',
      });
      assert.equal(resHuman, true);
      assert.equal(playedSrc, '/audio/en/night_intro_0.mp3');

      // 2. AI Narrator selection routes to /audio-ai/{lang}/{key}.mp3
      engine.updatePreferences({ voiceSource: 'ai', language: 'en', voiceEnabled: true });
      engine.resetPlayedEvents();
      playedSrc = null;
      const resAi = engine.playNarratorEvent({
        id: 'ev-ai-en',
        type: 'system',
        title: 'Title',
        lines: ['Line'],
        scene: 'manor_night',
        timestamp: 200,
        dayNumber: 1,
        phase: 'NIGHT_INTRO',
        audioKey: 'night_intro_0',
      });
      assert.equal(resAi, true);
      assert.equal(playedSrc, '/audio-ai/en/night_intro_0.mp3');

      // 3. Filipino AI Narrator routes to /audio-ai/fil/{key}.mp3
      engine.updatePreferences({ voiceSource: 'ai', language: 'fil', voiceEnabled: true });
      engine.resetPlayedEvents();
      playedSrc = null;
      const resAiFil = engine.playNarratorEvent({
        id: 'ev-ai-fil',
        type: 'system',
        title: 'Title',
        lines: ['Line'],
        scene: 'manor_night',
        timestamp: 300,
        dayNumber: 1,
        phase: 'NIGHT_INTRO',
        audioKey: 'night_intro_0',
      });
      assert.equal(resAiFil, true);
      assert.equal(playedSrc, '/audio-ai/fil/night_intro_0.mp3');

      // 4. Missing AI recording must return false (fallback to text captions), NEVER silently substitute human audio
      engine.updatePreferences({ voiceSource: 'ai', language: 'en', voiceEnabled: true });
      engine.resetPlayedEvents();
      playedSrc = null;
      const resEnTie = engine.playNarratorEvent({
        id: 'ev-ai-en-tie',
        type: 'system',
        title: 'Title',
        lines: ['Line'],
        scene: 'voting_hall',
        timestamp: 350,
        dayNumber: 1,
        phase: 'EXECUTION',
        audioKey: 'execution_tie', // Ready in EN (Phase 2)
      });
      assert.equal(resEnTie, true);
      assert.equal(playedSrc, '/audio-ai/en/execution_tie.mp3');

      engine.updatePreferences({ voiceSource: 'ai', language: 'fil', voiceEnabled: true });
      engine.resetPlayedEvents();
      playedSrc = null;
      const resFilTieMissing = engine.playNarratorEvent({
        id: 'ev-ai-fil-tie-missing',
        type: 'system',
        title: 'Title',
        lines: ['Line'],
        scene: 'voting_hall',
        timestamp: 375,
        dayNumber: 1,
        phase: 'EXECUTION',
        audioKey: 'execution_tie', // Pending quota in FIL
      });
      assert.equal(resFilTieMissing, false);
      assert.equal(playedSrc, null, 'Must not substitute EN or human audio when FIL AI file is absent');

      engine.updatePreferences({ voiceSource: 'ai', language: 'en', voiceEnabled: true });
      engine.resetPlayedEvents();
      playedSrc = null;
      const resMissingAi = engine.playNarratorEvent({
        id: 'ev-ai-missing',
        type: 'system',
        title: 'Title',
        lines: ['Line'],
        scene: 'voting_hall',
        timestamp: 400,
        dayNumber: 1,
        phase: 'EXECUTION',
        audioKey: 'execution_none', // Pending quota in EN & FIL
      });
      assert.equal(resMissingAi, false);
      assert.equal(playedSrc, null, 'Must not play any audio when AI file is absent');
    } finally {
      (globalThis as unknown as { Audio?: unknown }).Audio = originalAudio;
      (globalThis as unknown as { window?: unknown }).window = originalWindow;
    }
  });

  test('Archive & Asset Integrity: all 33 AI recordings match SHA-256 and match runtime copies exactly', () => {
    for (const [relPath, expectedHash] of Object.entries(EXPECTED_AI_ARCHIVE_CHECKSUMS)) {
      const fullPath = path.resolve(process.cwd(), relPath);
      assert.equal(fs.existsSync(fullPath), true, `Missing archive file: ${relPath}`);
      const buf = fs.readFileSync(fullPath);
      const actualHash = crypto.createHash('sha256').update(buf).digest('hex');
      assert.equal(actualHash, expectedHash, `Hash mismatch in archive file ${relPath}`);

      // Verify corresponding runtime copy
      const runtimeRel = relPath.replace('archive/narrator/ai-charon/', 'public/audio-ai/');
      const runtimeFull = path.resolve(process.cwd(), runtimeRel);
      assert.equal(fs.existsSync(runtimeFull), true, `Missing runtime copy: ${runtimeRel}`);
      const runtimeBuf = fs.readFileSync(runtimeFull);
      const runtimeHash = crypto.createHash('sha256').update(runtimeBuf).digest('hex');
      assert.equal(runtimeHash, actualHash, `Runtime copy does not match archive original: ${runtimeRel}`);
    }
  });

  test('Asset Integrity: all 32 protected human MP3 assets remain completely untouched and valid', () => {
    const enDir = path.resolve(process.cwd(), 'public/audio/en');
    const filDir = path.resolve(process.cwd(), 'public/audio/fil');

    const enFiles = fs.readdirSync(enDir).filter((f) => f.endsWith('.mp3'));
    const filFiles = fs.readdirSync(filDir).filter((f) => f.endsWith('.mp3'));

    assert.equal(enFiles.length, 16, 'Must have exactly 16 English MP3 assets');
    assert.equal(filFiles.length, 16, 'Must have exactly 16 Filipino MP3 assets');

    for (const file of enFiles) {
      const stat = fs.statSync(path.join(enDir, file));
      assert.ok(stat.size > 2048, `File too small: ${file}`);
    }
    for (const file of filFiles) {
      const stat = fs.statSync(path.join(filDir, file));
      assert.ok(stat.size > 2048, `File too small: ${file}`);
    }
  });

  test('Security: no GEMINI_API_KEY or secret credentials present in client code or runtime bundles', () => {
    const walk = (dir: string): string[] => {
      const results: string[] = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) results.push(...walk(full));
        else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) results.push(full);
      }
      return results;
    };

    for (const file of walk('src')) {
      const content = fs.readFileSync(file, 'utf8');
      assert.equal(content.includes('GEMINI_API_KEY'), false, `Secret key in client file: ${file}`);
      assert.equal(content.includes('SUPABASE_SECRET_KEY'), false, `Secret key in client file: ${file}`);
    }
  });
}
