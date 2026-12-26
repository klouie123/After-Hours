import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { GoogleGenAI } from '@google/genai';

const execFileAsync = promisify(execFile);

if (!process.env.GEMINI_API_KEY) {
  console.error('Error: GEMINI_API_KEY environment variable is required.');
  process.exit(1);
}

// Offline build/asset generation tool ONLY — never imported by the browser or live game runtime.
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const VOICE_ANCHOR = 'Charon';

const CORE_PERSONA =
  'Original mature male narrator, naturally deep rich baritone voice, warm slightly textured resonance, exceptionally clear close-mic diction. ' +
  'Cinematic psychological thriller narration: calm authority, controlled intensity, subtle suspense, deliberate natural pacing, organic breathing, realistic pauses, and restrained emotional expression. ' +
  'Never sound like a loud movie-trailer announcer, a radio advertisement, a news presenter, or a robotic AI assistant.';

const EN_DIRECTION =
  'Neutral international English pronunciation. Maintain this exact deep baritone narrator identity.';
const FIL_DIRECTION =
  'Natural Filipino/Tagalog pronunciation and authentic conversational phrasing — never mechanical translation. Keep natural, crisp, unhurried thriller pacing without dragging. Maintain the exact same recognizable deep baritone narrator identity as the English version.';

interface NarrationScriptEntry {
  audioKey: string;
  cue: string;
  en: string;
  fil: string;
}

export const NARRATOR_SCRIPTS: NarrationScriptEntry[] = [
  {
    audioKey: 'lobby_welcome',
    cue: 'Calm, welcoming, softly intriguing close-mic opening.',
    en: 'The room is open for invited guests. Take your seat, choose an emblem, and mark yourself ready.',
    fil: 'Bukas na ang silid para sa mga inimbitahang panauhin. Pumuwesto na, pumili ng sagisag, at maghanda bago dumilim.',
  },
  {
    audioKey: 'role_assignment',
    cue: 'Hushed, deliberate, intimate secrecy.',
    en: 'Every guest has received a private identity. Shield your screen before revealing your card. Hide it again when finished.',
    fil: 'Bawat isa ay may sariling lihim na katauhan. Takpan ang iyong screen bago silipin ang baraha. Itago ito agad pagkatapos.',
  },
  {
    audioKey: 'role_briefing',
    cue: 'Low, measured, calm reassurance with quiet gravity.',
    en: 'Review your secret identity, ability, and objective in private. When every guest confirms they are ready, the first night begins.',
    fil: 'Basahin nang tahimik ang iyong papel, kakayahan, at layunin. Kapag handa na ang lahat, sisimulan natin ang unang gabi.',
  },
  {
    audioKey: 'night_intro_0',
    cue: 'Calm, controlled dread; unhurried, haunting pauses.',
    en: 'The town falls silent. Night has arrived. The streets are empty. Behind closed doors... decisions are being made.',
    fil: 'Natahimik na ang buong bayan. Bumaba na ang gabi. Walang katao-tao sa labas. Sa likod ng mga saradong pinto... may mga desisyong hindi na mababawi.',
  },
  {
    audioKey: 'night_intro_1',
    cue: 'Measured cadence, dim corridor atmosphere.',
    en: 'Lanterns dim along the cobblestone square. The heavy oak doors are drawn shut. Keep your eyes lowered. Listen only to your own breath.',
    fil: 'Humina na ang mga ilaw sa plaza. Isinara na ang mabibigat na pinto. Ibaba ang iyong tingin... at pakinggan lamang ang sarili mong hininga.',
  },
  {
    audioKey: 'night_intro_2',
    cue: 'Cold, still, quietly unsettling.',
    en: 'A cold hush settles over the manor. Everyone claims to sleep beneath the same roof. Only the walls know what stirs after hours.',
    fil: 'Isang malamig na katahimikan ang bumalot sa bahay. Lahat ay nagsasabing natutulog sa ilalim ng iisang bubong. Ngunit alam ng mga dingding kung ano ang gumigising... pagsapit ng gabi.',
  },
  {
    audioKey: 'night_whisper_0',
    cue: 'Soft, intimate, restrained suspense.',
    en: 'A moment passes. Somewhere in the darkness, a decision is being made. Do not look around the room.',
    fil: 'Isang sandali ang lumipas. Sa hindi mo nakikita, may kumikilos. Huwag lumingon sa katabi mo.',
  },
  {
    audioKey: 'night_whisper_1',
    cue: 'Patient, watchful, low voice.',
    en: 'The night continues. No one knows what is happening beyond their own walls. Patience reveals what haste conceals.',
    fil: 'Nagpapatuloy ang gabi. Walang nakakaalam sa nangyayari sa kabilang pinto. Ang pasensya ang naglalantad sa pilit itinatago.',
  },
  {
    audioKey: 'night_whisper_2',
    cue: 'Subtle tension, lingering silence.',
    en: 'Footsteps linger in the corridor... then vanish into silence. Wait quietly until dawn reaches the glass.',
    fil: 'May mga yabag na tumigil sa pasilyo... saka nawala. Maghintay nang tahimik hanggang sumikat ang araw.',
  },
  {
    audioKey: 'night_whisper_3',
    cue: 'Restrained warning, close and steady.',
    en: 'A candle flickers against an unseen draft. Trust no glance. Trust no whisper.',
    fil: 'Kumukurap ang kandila kahit walang hangin. Huwag magtiwala sa sulyap. Huwag magtiwala sa bulong.',
  },
  {
    audioKey: 'night_whisper_4',
    cue: 'Echoing stillness, poised unease.',
    en: 'Minutes stretch like shadows across the hall. Someone is awake. Someone is waiting.',
    fil: 'Tila humahaba ang bawat minuto sa anino ng bahay. May gising pa. May naghihintay pa.',
  },
  {
    audioKey: 'morning_peaceful',
    cue: 'Controlled relief with lingering unease.',
    en: 'The first light reaches the town. Remarkably, every guest answers the morning bell. Yet the danger has not passed.',
    fil: 'Sumapit na ang unang liwanag. Laking gulat ng lahat — buo pa rin ang grupo sa umagang ito. Pero hindi pa tapos ang panganib.',
  },
  {
    audioKey: 'morning_deaths',
    cue: 'Somber, composed, understated.',
    en: 'The first light reaches the town. But not everyone survived the night.',
    fil: 'Dumating na ang umaga... pero hindi lahat ay nagising.',
  },
  {
    audioKey: 'morning_key_crew_loss',
    cue: 'Heavy, understated gravity; sober and ominous.',
    en: 'The first light reaches the town. But not everyone survived the night. A key member of the crew has been assassinated. Their absence may change everything.',
    fil: 'Dumating na ang umaga... pero hindi lahat ay nagising. Isang mahalagang kasapi ng crew ang pinaslang kagabi. Malaki ang mawawala sa inyo.',
  },
  {
    audioKey: 'discussion_start',
    cue: 'Cool, observant invitation to speak carefully.',
    en: 'Share what you dare. Question every silence. When the bell sounds, every living guest will cast one secret ballot.',
    fil: 'Sabihin ang kaya mong ibahagi. Pagdudahan ang bawat pananahimik. Kapag tumunog ang kampana, isang lihim at pinal na boto ang ihahain ng bawat isa.',
  },
  {
    audioKey: 'voting_start',
    cue: 'Focused, taut, unmistakable finality.',
    en: 'The candles burn low across the council table. Your ballot is final and sealed in private. Only the verdict will be announced.',
    fil: 'Umiigting ang katahimikan sa hapag ng konseho. Lihim at hindi na mababago ang iyong boto. Ang pasya lamang ang ihahayag.',
  },
  {
    audioKey: 'execution_tie',
    cue: 'Dry, lingering ambiguity.',
    en: 'The ballots are counted. The council stands evenly divided. No one leaves the hall tonight.',
    fil: 'Pantay ang naging bilangan ng mga boto. Walang aalis sa bulwagan ngayong gabi.',
  },
  {
    audioKey: 'execution_none',
    cue: 'Quiet, restrained neutrality.',
    en: 'The ballots fall silent without a decisive condemnation. No one is eliminated today.',
    fil: 'Walang malinaw na hatol mula sa konseho. Walang mapapaalis ngayong araw.',
  },
  {
    audioKey: 'execution_eliminated',
    cue: 'Final, calm, sober.',
    en: 'The council has spoken. The verdict is sealed.',
    fil: 'Nagpasya na ang konseho. Selyado na ang hatol.',
  },
  {
    audioKey: 'pause_cue',
    cue: 'Warm, calm, neutral suspension.',
    en: 'The story can wait. The night is temporarily suspended. Gather your thoughts. The story will continue when everyone is ready.',
    fil: 'Itinigil muna ang kuwento. Magpahinga sandali bago tayo magpatuloy.',
  },
  {
    audioKey: 'game_over_crew',
    cue: 'Measured closure with faint warmth.',
    en: 'Dawn belongs to the living. The truth of every sealed envelope is now revealed.',
    fil: 'Sa mga buhay ang umaga. Tapos na ang laro. Nabuksan na ang lahat ng lihim na sobre.',
  },
  {
    audioKey: 'game_over_imposter',
    cue: 'Cold, dark satisfaction, tightly restrained.',
    en: 'The shadows claim the manor. The truth of every sealed envelope is now revealed.',
    fil: 'Inangkin ng dilim ang bahay. Tapos na ang laro. Nabuksan na ang lahat ng lihim na sobre.',
  },
  {
    audioKey: 'game_over_none',
    cue: 'Neutral, solemn closure.',
    en: 'The iron gates open. The truth of every sealed envelope is now revealed.',
    fil: 'Bumukas na ang bakal na tarangkahan. Tapos na ang laro. Nabuksan na ang lahat ng lihim na sobre.',
  },
];

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function generateClipWav(
  lang: 'en' | 'fil',
  entry: NarrationScriptEntry,
  wavPath: string
): Promise<void> {
  const languageCode = lang === 'en' ? 'en-US' : 'fil-PH';
  const langDirection = lang === 'en' ? EN_DIRECTION : FIL_DIRECTION;
  const text = lang === 'en' ? entry.en : entry.fil;
  const style = `${CORE_PERSONA} ${langDirection} Scene mood: ${entry.cue}`;

  let lastErr: unknown = null;
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const interaction = await audioAi.interactions.create({
        model: 'gemini-3.8-flash-tts',
        input: [
          {
            type: 'text',
            text,
            annotations: [
              {
                type: 'speech_metadata',
                style,
              },
            ],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [{ language: languageCode, voice: VOICE_ANCHOR }],
        },
        store: false,
      });

      const base64 = interaction.output_audio?.data;
      if (!base64) {
        throw new Error(`No audio data returned for ${lang}/${entry.audioKey}`);
      }
      const buf = Buffer.from(base64, 'base64');
      fs.writeFileSync(wavPath, buf);
      return;
    } catch (err) {
      lastErr = err;
      const delay = 1500 * Math.pow(2, attempt - 1);
      console.warn(
        `Retry ${attempt}/4 for ${lang}/${entry.audioKey} after error: ${
          err instanceof Error ? err.message : String(err)
        }`
      );
      await sleep(delay);
    }
  }
  throw lastErr;
}

async function masterToMp3(wavPath: string, mp3Path: string): Promise<number> {
  // Trim dead air cleanly, high-pass sub-rumble, add subtle +1.5dB baritone warmth, and normalize to -16 LUFS
  const filter = [
    'silenceremove=start_periods=1:start_silence=0.05:start_threshold=-45dB',
    'areverse',
    'silenceremove=start_periods=1:start_silence=0.14:start_threshold=-45dB',
    'areverse',
    'highpass=f=65',
    'equalizer=f=145:t=q:w=1.2:g=1.5',
    'loudnorm=I=-16:TP=-1.5:LRA=11',
  ].join(',');

  await execFileAsync('ffmpeg', [
    '-v',
    'error',
    '-i',
    wavPath,
    '-af',
    filter,
    '-ac',
    '1',
    '-ar',
    '44100',
    '-c:a',
    'libmp3lame',
    '-b:a',
    '80k',
    '-y',
    mp3Path,
  ]);

  const { stdout } = await execFileAsync('ffprobe', [
    '-v',
    'error',
    '-show_entries',
    'format=duration',
    '-of',
    'default=noprint_wrappers=1:nokey=1',
    mp3Path,
  ]);
  return Number.parseFloat(stdout.trim()) || 0;
}

async function validateMp3(
  mp3Path: string,
  minDurationSec = 1.0,
  maxDurationSec = 35.0
): Promise<{ valid: boolean; duration: number; error?: string }> {
  try {
    const stat = fs.statSync(mp3Path);
    if (stat.size < 2048) {
      return { valid: false, duration: 0, error: `File too small: ${stat.size} bytes` };
    }

    // Verify MP3 stream decoding
    await execFileAsync('ffmpeg', ['-v', 'error', '-i', mp3Path, '-f', 'null', '-']);

    const { stdout } = await execFileAsync('ffprobe', [
      '-v',
      'error',
      '-show_entries',
      'stream=sample_rate,channels:format=duration,bit_rate',
      '-of',
      'json',
      mp3Path,
    ]);
    const info = JSON.parse(stdout);
    const duration = parseFloat(info.format?.duration || '0');
    const sampleRate = parseInt(info.streams?.[0]?.sample_rate || '0', 10);
    const channels = parseInt(info.streams?.[0]?.channels || '0', 10);

    if (duration < minDurationSec || duration > maxDurationSec) {
      return { valid: false, duration, error: `Duration out of bounds: ${duration.toFixed(2)}s` };
    }
    if (sampleRate !== 44100) {
      return { valid: false, duration, error: `Unexpected sample rate: ${sampleRate} Hz (expected 44100)` };
    }
    if (channels !== 1) {
      return { valid: false, duration, error: `Unexpected channels: ${channels} (expected 1 mono)` };
    }

    return { valid: true, duration };
  } catch (err) {
    return { valid: false, duration: 0, error: err instanceof Error ? err.message : String(err) };
  }
}

async function run(): Promise<void> {
  const args = process.argv.slice(2);
  const force = args.includes('--force');
  const onlyIdx = args.indexOf('--only');
  const onlyKey = onlyIdx >= 0 ? args[onlyIdx + 1] : null;

  const targets = onlyKey
    ? NARRATOR_SCRIPTS.filter((s) => s.audioKey === onlyKey)
    : NARRATOR_SCRIPTS;

  if (targets.length === 0) {
    console.error(`Unknown audioKey: ${onlyKey}`);
    process.exit(1);
  }

  // Archive is the immutable source of truth for AI Charon narration
  const archiveBase = path.resolve(process.cwd(), 'archive', 'narrator', 'ai-charon');
  // Runtime directory deployed for in-game player-selected playback
  const runtimeBase = path.resolve(process.cwd(), 'public', 'audio-ai');

  fs.mkdirSync(path.join(archiveBase, 'en'), { recursive: true });
  fs.mkdirSync(path.join(archiveBase, 'fil'), { recursive: true });
  fs.mkdirSync(path.join(runtimeBase, 'en'), { recursive: true });
  fs.mkdirSync(path.join(runtimeBase, 'fil'), { recursive: true });

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ah-narrator-'));

  const jobs: Array<{ lang: 'en' | 'fil'; entry: NarrationScriptEntry }> = [];
  for (const entry of targets) {
    jobs.push({ lang: 'en', entry });
    jobs.push({ lang: 'fil', entry });
  }

  let completed = 0;
  let totalBytes = 0;
  let newlyGenerated = 0;
  const results: Array<{ key: string; lang: string; sec: number; kb: number; newlyGenerated: boolean }> = [];

  try {
    for (let i = 0; i < jobs.length; i++) {
      const { lang, entry } = jobs[i];
      const archiveMp3Path = path.join(archiveBase, lang, `${entry.audioKey}.mp3`);
      const runtimeMp3Path = path.join(runtimeBase, lang, `${entry.audioKey}.mp3`);

      // If approved file already exists in archive, preserve byte-for-byte
      if (!force && fs.existsSync(archiveMp3Path) && fs.statSync(archiveMp3Path).size > 2048) {
        completed += 1;
        // Ensure runtime mirror exists
        if (!fs.existsSync(runtimeMp3Path) || fs.statSync(runtimeMp3Path).size !== fs.statSync(archiveMp3Path).size) {
          fs.copyFileSync(archiveMp3Path, runtimeMp3Path);
        }
        const stat = fs.statSync(archiveMp3Path);
        totalBytes += stat.size;
        results.push({ key: entry.audioKey, lang, sec: -1, kb: Math.round(stat.size / 1024), newlyGenerated: false });
        console.log(`[skip existing] ${lang}/${entry.audioKey}.mp3 (${Math.round(stat.size / 1024)} KB)`);
        continue;
      }

      console.log(`\n[generating ${i + 1}/${jobs.length}] ${lang}/${entry.audioKey}...`);
      const wavPath = path.join(tmpDir, `${lang}_${entry.audioKey}.wav`);
      try {
        await generateClipWav(lang, entry, wavPath);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        const isQuota = msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') || msg.toLowerCase().includes('quota');
        if (isQuota) {
          console.warn(`\n[QUOTA_STOP] Free-tier quota or rate limit reached on ${lang}/${entry.audioKey}.`);
          console.warn(`Stopping generation safely to preserve existing progress.`);
          break;
        }
        console.error(`Generation error for ${lang}/${entry.audioKey}:`, msg);
        break;
      }

      if (!fs.existsSync(wavPath)) {
        console.warn(`No wav produced for ${lang}/${entry.audioKey}, stopping.`);
        break;
      }

      const sec = await masterToMp3(wavPath, archiveMp3Path);
      try {
        fs.unlinkSync(wavPath);
      } catch {
        // ignore
      }

      // Validate mastered MP3
      const val = await validateMp3(archiveMp3Path);
      if (!val.valid) {
        console.error(`Validation failed for ${lang}/${entry.audioKey}: ${val.error}`);
        try { fs.unlinkSync(archiveMp3Path); } catch {}
        continue;
      }

      // Mirror bit-for-bit to runtime copy
      fs.copyFileSync(archiveMp3Path, runtimeMp3Path);

      const stat = fs.statSync(archiveMp3Path);
      totalBytes += stat.size;
      completed += 1;
      newlyGenerated += 1;
      results.push({
        key: entry.audioKey,
        lang,
        sec: Number(sec.toFixed(2)),
        kb: Math.round(stat.size / 1024),
        newlyGenerated: true,
      });

      console.log(
        `[${completed}/${jobs.length}] READY: ${lang}/${entry.audioKey}.mp3 (${sec.toFixed(2)}s, ${Math.round(stat.size / 1024)} KB)`
      );

      // Sleep 15s to respect Gemini free-tier rate limits
      if (i < jobs.length - 1) {
        console.log('Sleeping 15s for rate limit pacing...');
        await sleep(15_000);
      }
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  console.log(
    `\nSummary: ${completed}/${jobs.length} clips ready (${newlyGenerated} newly generated, ${(totalBytes / (1024 * 1024)).toFixed(2)} MB total).`
  );
}

run().catch((err) => {
  console.error('Generation script terminated:', err);
  process.exit(1);
});
