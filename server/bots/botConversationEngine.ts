import { nextRng } from './botEngine.ts';
import type {
  BotSocialChatMessage,
  BotSocialObservation,
  BotSocialPlayer,
} from './botSocialObservation.ts';
import type { BotLanguage, BotPersonality, ChatChannel } from '../../shared/types.ts';

export type BotSpeechCategory =
  | 'greeting'
  | 'lobby_reply'
  | 'lobby_chatter'
  | 'discussion_open'
  | 'discussion_question'
  | 'discussion_accuse'
  | 'discussion_defend'
  | 'discussion_agree'
  | 'discussion_disagree'
  | 'discussion_evidence'
  | 'discussion_elimination'
  | 'discussion_reply'
  | 'voting_note'
  | 'imposter_plan'
  | 'imposter_reply'
  | 'ghost_comment'
  | 'ghost_reply'
  | 'gameover_win'
  | 'gameover_loss'
  | 'gameover_tie';

export interface BotSocialMemorySnapshot {
  readonly recentOwnBodies: readonly string[];
  readonly messagesThisPhase: number;
  readonly phaseMessagesTotal: number;
  readonly lastSpokeAt: number | null;
  readonly lastRepliedMessageId: string | null;
  readonly botChainLength: number;
  readonly lastBotSenderId: string | null;
}

export type BotConversationDecision =
  | {
      readonly kind: 'speak';
      readonly channel: ChatChannel;
      readonly body: string;
      readonly category: BotSpeechCategory;
      readonly targetPlayerId?: string;
      readonly replyToMessageId?: string;
      readonly delayMs: number;
      readonly nextRngState: number;
    }
  | {
      readonly kind: 'wait';
      readonly waitMs: number;
      readonly reason: string;
      readonly nextRngState: number;
    }
  | {
      readonly kind: 'remain_silent';
      readonly reason: string;
      readonly nextRngState: number;
    };

export interface PersonalityBehaviorParams {
  readonly speakChance: number;
  readonly initiateChance: number;
  readonly replyToHumanChance: number;
  readonly replyToBotChance: number;
  readonly maxMessagesPerPhase: number;
  readonly minCooldownMs: number;
  readonly minDelayMs: number;
  readonly maxDelayMs: number;
  readonly accuseBias: number;
  readonly defendBias: number;
  readonly questionBias: number;
  readonly agreeBias: number;
  readonly votingSpeakChance: number;
  readonly lobbyGreetChance: number;
  readonly imposterSpeakChance: number;
  readonly ghostSpeakChance: number;
  readonly concise: boolean;
}

export const PERSONALITY_BEHAVIOR_TABLE: Readonly<
  Record<BotPersonality, PersonalityBehaviorParams>
> = Object.freeze({
  QUIET: Object.freeze({
    speakChance: 0.34,
    initiateChance: 0.16,
    replyToHumanChance: 0.55,
    replyToBotChance: 0.18,
    maxMessagesPerPhase: 1,
    minCooldownMs: 14_000,
    minDelayMs: 4_500,
    maxDelayMs: 9_000,
    accuseBias: 0.18,
    defendBias: 0.55,
    questionBias: 0.35,
    agreeBias: 0.35,
    votingSpeakChance: 0.12,
    lobbyGreetChance: 0.45,
    imposterSpeakChance: 0.35,
    ghostSpeakChance: 0.25,
    concise: true,
  }),
  TALKATIVE: Object.freeze({
    speakChance: 0.88,
    initiateChance: 0.78,
    replyToHumanChance: 0.9,
    replyToBotChance: 0.58,
    maxMessagesPerPhase: 3,
    minCooldownMs: 6_500,
    minDelayMs: 1_800,
    maxDelayMs: 4_800,
    accuseBias: 0.42,
    defendBias: 0.65,
    questionBias: 0.55,
    agreeBias: 0.6,
    votingSpeakChance: 0.52,
    lobbyGreetChance: 0.92,
    imposterSpeakChance: 0.78,
    ghostSpeakChance: 0.72,
    concise: false,
  }),
  SUSPICIOUS: Object.freeze({
    speakChance: 0.74,
    initiateChance: 0.64,
    replyToHumanChance: 0.82,
    replyToBotChance: 0.45,
    maxMessagesPerPhase: 2,
    minCooldownMs: 8_500,
    minDelayMs: 2_400,
    maxDelayMs: 6_000,
    accuseBias: 0.78,
    defendBias: 0.6,
    questionBias: 0.86,
    agreeBias: 0.2,
    votingSpeakChance: 0.4,
    lobbyGreetChance: 0.62,
    imposterSpeakChance: 0.64,
    ghostSpeakChance: 0.5,
    concise: false,
  }),
  DEFENSIVE: Object.freeze({
    speakChance: 0.64,
    initiateChance: 0.35,
    replyToHumanChance: 0.85,
    replyToBotChance: 0.42,
    maxMessagesPerPhase: 2,
    minCooldownMs: 9_000,
    minDelayMs: 2_500,
    maxDelayMs: 6_200,
    accuseBias: 0.32,
    defendBias: 0.95,
    questionBias: 0.45,
    agreeBias: 0.38,
    votingSpeakChance: 0.34,
    lobbyGreetChance: 0.65,
    imposterSpeakChance: 0.55,
    ghostSpeakChance: 0.45,
    concise: false,
  }),
  ANALYTICAL: Object.freeze({
    speakChance: 0.72,
    initiateChance: 0.58,
    replyToHumanChance: 0.8,
    replyToBotChance: 0.4,
    maxMessagesPerPhase: 2,
    minCooldownMs: 9_000,
    minDelayMs: 3_000,
    maxDelayMs: 6_800,
    accuseBias: 0.52,
    defendBias: 0.62,
    questionBias: 0.74,
    agreeBias: 0.44,
    votingSpeakChance: 0.32,
    lobbyGreetChance: 0.6,
    imposterSpeakChance: 0.72,
    ghostSpeakChance: 0.48,
    concise: false,
  }),
  MANIPULATIVE: Object.freeze({
    speakChance: 0.78,
    initiateChance: 0.62,
    replyToHumanChance: 0.86,
    replyToBotChance: 0.5,
    maxMessagesPerPhase: 2,
    minCooldownMs: 8_000,
    minDelayMs: 2_200,
    maxDelayMs: 5_600,
    accuseBias: 0.68,
    defendBias: 0.82,
    questionBias: 0.58,
    agreeBias: 0.56,
    votingSpeakChance: 0.42,
    lobbyGreetChance: 0.78,
    imposterSpeakChance: 0.82,
    ghostSpeakChance: 0.52,
    concise: false,
  }),
  FRIENDLY: Object.freeze({
    speakChance: 0.7,
    initiateChance: 0.52,
    replyToHumanChance: 0.88,
    replyToBotChance: 0.48,
    maxMessagesPerPhase: 2,
    minCooldownMs: 8_500,
    minDelayMs: 2_200,
    maxDelayMs: 5_800,
    accuseBias: 0.25,
    defendBias: 0.55,
    questionBias: 0.48,
    agreeBias: 0.82,
    votingSpeakChance: 0.28,
    lobbyGreetChance: 0.9,
    imposterSpeakChance: 0.58,
    ghostSpeakChance: 0.62,
    concise: false,
  }),
  UNPREDICTABLE: Object.freeze({
    speakChance: 0.62,
    initiateChance: 0.48,
    replyToHumanChance: 0.74,
    replyToBotChance: 0.44,
    maxMessagesPerPhase: 2,
    minCooldownMs: 8_000,
    minDelayMs: 2_000,
    maxDelayMs: 7_500,
    accuseBias: 0.5,
    defendBias: 0.5,
    questionBias: 0.55,
    agreeBias: 0.45,
    votingSpeakChance: 0.36,
    lobbyGreetChance: 0.7,
    imposterSpeakChance: 0.62,
    ghostSpeakChance: 0.56,
    concise: false,
  }),
});

export interface LegitimateEvidenceSummary {
  readonly suspicionByPlayerId: Readonly<Record<string, number>>;
  readonly ownSuspectIds: readonly string[];
  readonly ownClearedIds: readonly string[];
  readonly accusedSelfByMessageId: string | null;
  readonly lastMentionedPlayerId: string | null;
}

const ACCUSE_KEYWORDS = [
  'sus',
  'suspect',
  'suspicious',
  'imposter',
  'vote',
  'accuse',
  'lying',
  'lie',
  'shady',
  'weird',
  'quiet',
  'blame',
  'duda',
  'kaduda',
  'impostor',
  'boto',
  'iboto',
  'sinungaling',
  'bintang',
  'kakaiba',
  'tahimik',
  'sino ba',
  'ikaw',
  'siya',
];

const DEFEND_KEYWORDS = [
  'trust',
  'innocent',
  'clean',
  'safe',
  'clear',
  'not me',
  'defend',
  'tiwala',
  'inosente',
  'malinis',
  'ligtas',
  'hindi ako',
];

const GREETING_KEYWORDS = [
  'hi',
  'hello',
  'hey',
  'good evening',
  'good night',
  'welcome',
  'ready',
  'yo',
  'sup',
  'kumusta',
  'kamusta',
  'magandang gabi',
  'uy',
  'handa',
];

function containsAnyKeyword(lower: string, keywords: readonly string[]): boolean {
  for (const kw of keywords) {
    if (kw.length <= 3) {
      const re = new RegExp(`\\b${kw}\\b`, 'i');
      if (re.test(lower)) return true;
    } else if (lower.includes(kw)) {
      return true;
    }
  }
  return false;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function mentionsPlayerName(text: string, playerName: string): boolean {
  const trimmed = playerName.trim();
  if (!trimmed) return false;
  const re = new RegExp(`\\b${escapeRegExp(trimmed)}\\b`, 'i');
  return re.test(text);
}

/**
 * Extracts strictly legitimate social & personal evidence from ONE bot's deeply frozen
 * BotSocialObservation (public chat + own privateEvents + public eliminations + vote tallies).
 * Never accesses hidden roles, other players' private events, or unauthorized channels.
 */
export function extractLegitimateEvidence(obs: BotSocialObservation): LegitimateEvidenceSummary {
  const scores: Record<string, number> = {};
  const ownSuspects = new Set<string>();
  const ownCleared = new Set<string>();

  const otherPlayers = obs.players.filter((p) => p.id !== obs.selfId);
  const bump = (id: string, delta: number) => {
    scores[id] = (scores[id] ?? 0) + delta;
  };

  // 1. Bot's OWN legitimate privateEvents (e.g. Detective, Sheriff, Tracker results)
  for (const ev of obs.privateEvents) {
    const msg = ev.message;
    for (const p of otherPlayers) {
      if (!mentionsPlayerName(msg, p.name)) continue;
      if (ev.type === 'investigation') {
        if (
          msg.includes('belongs to the Imposter faction') ||
          msg.includes('appears suspicious')
        ) {
          ownSuspects.add(p.id);
          bump(p.id, 4.0);
        } else if (
          msg.includes('does not belong to the Imposter faction') ||
          msg.includes('appears clean')
        ) {
          ownCleared.add(p.id);
          bump(p.id, -3.5);
        }
      } else if (ev.type === 'tracking') {
        if (msg.includes('left their room')) {
          bump(p.id, 0.9);
        } else if (msg.includes('remained inside')) {
          bump(p.id, -0.4);
        }
      }
    }
  }

  // 2. Public vote tally summary (strictly post-voting aggregate candidate counts, never ballots)
  if (obs.lastVoteSummary) {
    for (const c of obs.lastVoteSummary.candidateResults) {
      if (c.playerId === obs.selfId) continue;
      const target = obs.players.find((p) => p.id === c.playerId);
      if (target?.isAlive && c.votes > 0) {
        bump(c.playerId, Math.min(1.5, c.votes * 0.45));
      }
    }
  }

  // 3. Public chat mentions (accuse vs defend keywords)
  let accusedSelfByMessageId: string | null = null;
  let lastMentionedPlayerId: string | null = null;
  for (const msg of obs.publicMessages) {
    if (msg.senderId === obs.selfId) continue;
    const lower = msg.body.toLowerCase();
    const isAccuse = containsAnyKeyword(lower, ACCUSE_KEYWORDS);
    const isDefend = containsAnyKeyword(lower, DEFEND_KEYWORDS);

    if (mentionsPlayerName(msg.body, obs.selfName) && isAccuse) {
      accusedSelfByMessageId = msg.id;
    }

    for (const p of otherPlayers) {
      if (!p.isAlive) continue;
      if (mentionsPlayerName(msg.body, p.name)) {
        lastMentionedPlayerId = p.id;
        if (isAccuse) bump(p.id, msg.isSenderBot ? 0.35 : 0.75);
        else if (isDefend) bump(p.id, msg.isSenderBot ? -0.25 : -0.5);
      }
    }
  }

  // Clean out eliminated players from suspicion map so callers only rank living players
  for (const p of obs.players) {
    if (!p.isAlive || p.id === obs.selfId) {
      delete scores[p.id];
    }
  }

  return Object.freeze({
    suspicionByPlayerId: Object.freeze(scores),
    ownSuspectIds: Object.freeze(Array.from(ownSuspects)),
    ownClearedIds: Object.freeze(Array.from(ownCleared)),
    accusedSelfByMessageId,
    lastMentionedPlayerId,
  });
}

// ============================================================================
// Natural Conversational Template Banks (EN & FIL, Personality-Aware)
// ============================================================================

type TemplateMap = Record<BotLanguage, readonly string[]>;

const TEMPLATES: Record<BotSpeechCategory, TemplateMap> = {
  greeting: {
    ENGLISH: [
      'Good evening, everyone.',
      'Evening, guests. Ready whenever the host is.',
      'Glad to be here tonight. Should be an interesting gathering.',
      'Hello everyone — who else is excited to start?',
      'Hey all. Let us see how long we can trust each other tonight.',
    ],
    FILIPINO: [
      'Magandang gabi sa lahat.',
      'Uy, kumusta kayong lahat? Handa na ba tayo?',
      'Nandito na ako. Exciting itong gabi natin.',
      'Hello sa lahat! Ready na ako pag nag-start si host.',
      'Magandang gabi, sana maganda ang laban natin mamaya.',
    ],
  },
  lobby_reply: {
    ENGLISH: [
      'Hey {sender}! Ready when you are.',
      'Good evening, {sender}. Looking forward to this match.',
      'Hi {sender}, hope you are ready for some chaos.',
      'Hey {sender}! Let us get a few more guests in.',
      'Hello {sender}. Always nice to see a familiar face.',
    ],
    FILIPINO: [
      'Uy {sender}! Handa na rin ako.',
      'Magandang gabi, {sender}. Ready na ba?',
      'Hi {sender}! Exciting ito mamaya.',
      'Kumusta, {sender}! Simulan na natin pag kumpleto na.',
      'Hello {sender}, sana masaya ang round na ito.',
    ],
  },
  lobby_chatter: {
    ENGLISH: [
      'The manor feels unusually quiet before we begin.',
      'Anyone else hoping for an easy first night?',
      'Once the doors close, nobody is really safe.',
      'Remember to pay attention to who gets defensive early.',
    ],
    FILIPINO: [
      'Parang ang tahimik ng mansyon bago tayo magsimula.',
      'Sana naman maayos ang unang gabi natin.',
      'Pag nagsimula na, maging mapanuri tayo sa usapan.',
      'Tandaan niyo kung sino ang masyadong mabilis magbintang.',
    ],
  },
  discussion_open: {
    ENGLISH: [
      'Alright, what stood out to everyone from last night?',
      'Let us compare notes calmly before jumping to conclusions.',
      'Anyone notice something unusual before we vote?',
      'Quiet room so far. Somebody has to start talking.',
      'So where should we begin looking today?',
    ],
    FILIPINO: [
      'Sige, ano ang napansin ninyo mula kagabi?',
      'Pag-usapan muna natin nang maayos bago tayo magboto.',
      'May nakapansin ba ng kakaiba bago ang botohan?',
      'Ang tahimik natin ngayon. Sino ang gustong mauna?',
      'Saan tayo magsisimulang mag-usisa ngayon?',
    ],
  },
  discussion_question: {
    ENGLISH: [
      '{target}, what are your thoughts so far?',
      'Has anyone noticed {target} being a bit cautious today?',
      '{target}, who feels most trustworthy to you right now?',
      'I am curious — {target}, who are you leaning toward?',
      'What is everyone reading from {target} right now?',
    ],
    FILIPINO: [
      '{target}, ano ang masasabi mo sa nangyari?',
      'Napansin niyo rin ba na parang tahimik si {target}?',
      '{target}, sino ang pinagkakatiwalaan mo sa ngayon?',
      'Tanong lang, {target} — sino ang binabantayan mo?',
      'Ano ang pakiramdam ninyo tungkol kay {target}?',
    ],
  },
  discussion_accuse: {
    ENGLISH: [
      'Something feels off about {target} to me.',
      'I cannot fully trust {target} right now. Anyone else seeing it?',
      'If I had to pick a suspect today, {target} is near the top.',
      '{target} is standing out for the wrong reasons.',
      'I am keeping a close eye on {target} this round.',
    ],
    FILIPINO: [
      'Parang may mali sa kilos ni {target}, hindi ko maipaliwanag.',
      'Hindi pa ako kampante kay {target} ngayon. Kayo ba?',
      'Kung pipili ako ng babantayan ngayon, si {target} muna.',
      'May kakaiba kay {target} sa usapang ito.',
      'Binabantayan ko nang maigi si {target} sa round na ito.',
    ],
  },
  discussion_defend: {
    ENGLISH: [
      'Hold on — why point at me already? I am trying to solve this too.',
      'Wait, I have nothing to hide. Let us check the actual facts first.',
      'Easy now, blaming me without proof helps nobody.',
      'If you vote me out on a hunch, you will regret it tomorrow.',
      'I am not the threat here. Look closer at who is pushing fast votes.',
    ],
    FILIPINO: [
      'Teka lang, bakit ako agad? Sinusubukan ko lang din alamin ang totoo.',
      'Wala akong tinatago. Tignan muna natin ang tunay na nangyari.',
      'Dahan-dahan lang — hindi nakakatulong ang bintang na walang basehan.',
      'Kung ako ang tatanggalin ninyo ngayon, sayang ang boto natin.',
      'Hindi ako ang kalaban dito. Pansinin niyo kung sino ang nagmamadali.',
    ],
  },
  discussion_agree: {
    ENGLISH: [
      'I actually agree with {sender} on that.',
      'Fair point, {sender}. That is worth checking.',
      'Yeah, {sender} makes a solid point here.',
      'I was thinking the same thing as {sender}.',
      'That lines up with what I noticed too, {sender}.',
    ],
    FILIPINO: [
      'Sang-ayon ako sa sinabi ni {sender}.',
      'May punto si {sender} doon. Dapat nating tignan iyan.',
      'Oo, tama ang obserbasyon ni {sender}.',
      'Ganoon din ang iniisip ko katulad ni {sender}.',
      'Tumutugma iyan sa napansin ko rin, {sender}.',
    ],
  },
  discussion_disagree: {
    ENGLISH: [
      'Not sure I buy that yet, {sender}.',
      'Let us slow down, {sender} — we do not have enough proof yet.',
      'I read that differently than you do, {sender}.',
      'Wait, {sender}, why are you so sure about that?',
      'I am hesitant to jump on that theory yet, {sender}.',
    ],
    FILIPINO: [
      'Hindi pa ako kumbinsido diyan, {sender}.',
      'Sandali lang, {sender} — kulang pa tayo sa ebidensya.',
      'Iba ang pagkakabasa ko sa nangyari, {sender}.',
      'Teka, {sender}, bakit ganoon ka kasigurado?',
      'Medyo alangan pa ako sa hinalang iyan, {sender}.',
    ],
  },
  discussion_evidence: {
    ENGLISH: [
      'My gut says we should watch {target} closely after last night.',
      'Looking at what happened so far, {target} deserves a closer look.',
      'I cannot prove it completely yet, but {target} worries me.',
      'Before we rush, think carefully about the clues around {target}.',
      'We still lack full certainty, though {target} looks risky to ignore.',
    ],
    FILIPINO: [
      'May kutob ako na dapat nating bantayan si {target} pagkatapos kagabi.',
      'Sa mga nangyari ngayon, karapat-dapat tignan nang maigi si {target}.',
      'Hindi pa ako 100% sigurado, pero nakakabahala si {target}.',
      'Bago tayo magmadali, pag-isipan natin ang mga pahiwatig kay {target}.',
      'Wala pang buong katiyakan, pero delikadong balewalain si {target}.',
    ],
  },
  discussion_elimination: {
    ENGLISH: [
      'Losing {eliminated} hurts. We need to be sharper today.',
      'So {eliminated} is gone. Who pushed hardest before that happened?',
      'I did not expect {eliminated} to fall so soon.',
      'Think about how {eliminated} was acting before they were eliminated.',
      'That loss changes the math. Let us not waste this day.',
    ],
    FILIPINO: [
      'Sayang si {eliminated}. Kailangan nating maging mas maingat ngayon.',
      'Wala na si {eliminated}. Sino ang pinakamaingay bago mangyari iyon?',
      'Hindi ko inasahan na agad mawawala si {eliminated}.',
      'Balikan natin kung sino ang nakapaligid kay {eliminated} dati.',
      'Malaking kawalan ito. Huwag natin sayangin ang araw na ito.',
    ],
  },
  discussion_reply: {
    ENGLISH: [
      'I hear you, {sender}. We should keep our options open.',
      'Good question, {sender}. I am still weighing everyone carefully.',
      'Maybe, {sender}, though we should hear from the quiet guests too.',
      'That is worth thinking about, {sender}. Let us see who else speaks up.',
      'Hard to say for certain yet, {sender}.',
    ],
    FILIPINO: [
      'Naiintindihan kita, {sender}. Bukas pa ang lahat ng posibilidad.',
      'Magandang tanong, {sender}. Pinag-aaralan ko pa ang lahat.',
      'Siguro, {sender}, pero pakinggan din natin ang mga tahimik.',
      'Dapat nating pag-isipan iyan, {sender}. Hintayin natin ang iba.',
      'Mahirap pang siguraduhin sa ngayon, {sender}.',
    ],
  },
  voting_note: {
    ENGLISH: [
      'Time to decide. Go with your best judgment.',
      'I have mixed feelings, let us hope we get this right.',
      'Think carefully before locking your choice.',
      'Not an easy round at all.',
      'Good luck, everyone. Let us see how this plays out.',
    ],
    FILIPINO: [
      'Oras na para magdesisyon. Piliin niyo ang pinakamabuti.',
      'Medyo alanganin ang round na ito, sana tama tayo.',
      'Pag-isipan nang mabuti bago magpasa ng boto.',
      'Hindi madali ang desisyong ito.',
      'Good luck sa lahat. Tignan natin ang kalalabasan.',
    ],
  },
  imposter_plan: {
    ENGLISH: [
      'Stay calm in public. {target} could be a solid pressure pick.',
      'Do not push the same person too hard together — keep it natural.',
      'Maybe we watch {target} for tonight and keep our votes spread.',
      'We should avoid defending each other openly next day.',
      'Let the guests argue among themselves. {target} is an easy target.',
    ],
    FILIPINO: [
      'Kalma lang sa public. Puwedeng si {target} ang bantayan natin.',
      'Huwag tayong sabay-sabay magbintang para hindi halata.',
      'Tignan natin si {target} mamayang gabi at hatiin ang usapan.',
      'Iwasan nating halatang magkampihan sa harap nila bukas.',
      'Hayaan natin silang magtalo. Maayos na target si {target}.',
    ],
  },
  imposter_reply: {
    ENGLISH: [
      'Got it, {sender}. I will play along carefully.',
      'Agreed, {sender}. Keep blending in with the discussion.',
      'Makes sense, {sender}. Let us keep suspicion elsewhere.',
      'Sounds good, {sender}. I will stay subtle.',
    ],
    FILIPINO: [
      'Sige, {sender}. Sasabay lang ako nang maingat.',
      'Tama iyan, {sender}. Huwag tayong magpahalatang magkasama.',
      'Magandang plano, {sender}. Ililihis natin ang hinala.',
      'Copy, {sender}. Low profile lang muna tayo.',
    ],
  },
  ghost_comment: {
    ENGLISH: [
      'Well, that ended quickly for me. Good luck to the living.',
      'Watching from the shadows now. Wonder who actually called that.',
      'I really thought I was safe for another night.',
      'This seat is a lot quieter on the other side.',
    ],
    FILIPINO: [
      'Ayun, natanggal na rin ako. Good luck na lang sa mga buhay.',
      'Manonood na lang ako mula dito. Sino kaya talaga ang gumawa noon?',
      'Akala ko tatagal pa ako ng isa pang gabi.',
      'Ang tahimik pala dito sa kabila.',
    ],
  },
  ghost_reply: {
    ENGLISH: [
      'Same here, {sender}. Watching closely now.',
      'Haha, right {sender}? Things look very different from out here.',
      'Tough break, {sender}. Let us see if the guests figure it out.',
    ],
    FILIPINO: [
      'Ako rin, {sender}. Manood na lang tayo.',
      'Totoo iyan, {sender}! Iba pala ang tingin pag wala na sa laro.',
      'Sayang, {sender}. Sana mahuli nila ang totoo.',
    ],
  },
  gameover_win: {
    ENGLISH: [
      'Good game, everyone! That worked out cleanly.',
      'What a finish! Well played by everyone.',
      'Glad we pulled that off. Great match!',
    ],
    FILIPINO: [
      'Magandang laban, everyone! Nanalo rin sa wakas.',
      'Ang ganda ng ending! Galing ng laro ng lahat.',
      'GG sa lahat! Masayang laban ito.',
    ],
  },
  gameover_loss: {
    ENGLISH: [
      'Good game! You all got us fair and square.',
      'Well played, everyone. I did not see that ending coming.',
      'GG! Next round will be different.',
    ],
    FILIPINO: [
      'GG sa lahat! Nahuli ninyo kami doon.',
      'Magaling ang laro ninyo! Hindi ko inasahan iyon.',
      'Magandang laban! Bawi ako sa susunod.',
    ],
  },
  gameover_tie: {
    ENGLISH: [
      'Good game, everyone — wild ending!',
      'What a strange finish. Well played all.',
    ],
    FILIPINO: [
      'GG sa lahat — kakaiba ang ending na iyon!',
      'Magandang laban pa rin, everyone.',
    ],
  },
};

// Short/concise overrides for QUIET personality so brevity is clearly measurable
const QUIET_SHORT_OVERRIDES: Partial<Record<BotSpeechCategory, TemplateMap>> = {
  greeting: {
    ENGLISH: ['Evening.', 'Hello.', 'Ready.'],
    FILIPINO: ['Magandang gabi.', 'Hello.', 'Ready na.'],
  },
  lobby_reply: {
    ENGLISH: ['Hey {sender}.', 'Hi {sender}.', 'Ready, {sender}.'],
    FILIPINO: ['Uy {sender}.', 'Hi {sender}.', 'Handa na, {sender}.'],
  },
  discussion_open: {
    ENGLISH: ['Any leads?', 'Listening.', 'Who seems off?'],
    FILIPINO: ['May clue ba?', 'Nakikinig lang.', 'Sino kaduda-duda?'],
  },
  discussion_question: {
    ENGLISH: ['{target}?', 'Thoughts, {target}?'],
    FILIPINO: ['{target}?', 'Ikaw, {target}?'],
  },
  discussion_accuse: {
    ENGLISH: ['{target} feels off.', 'Watching {target}.'],
    FILIPINO: ['Si {target} muna.', 'Bantay kay {target}.'],
  },
  discussion_defend: {
    ENGLISH: ['Not me.', 'Check facts first.'],
    FILIPINO: ['Hindi ako.', 'Check muna facts.'],
  },
  discussion_agree: {
    ENGLISH: ['Agreed, {sender}.', 'Fair point.'],
    FILIPINO: ['Tama, {sender}.', 'Sang-ayon.'],
  },
  discussion_disagree: {
    ENGLISH: ['Not sure, {sender}.', 'Too early.'],
    FILIPINO: ['Hindi sure, {sender}.', 'Maaga pa.'],
  },
  discussion_evidence: {
    ENGLISH: ['Watch {target}.', 'Not sold on {target}.'],
    FILIPINO: ['Bantayan si {target}.', 'Alangan kay {target}.'],
  },
  voting_note: {
    ENGLISH: ['Tough vote.', 'Choose wisely.'],
    FILIPINO: ['Mahirap ito.', 'Mag-ingat sa boto.'],
  },
  ghost_comment: {
    ENGLISH: ['Good luck.', 'Watching now.'],
    FILIPINO: ['Good luck.', 'Nood na lang.'],
  },
};

// Personality-flavored overrides for clearly distinct voice
const PERSONALITY_FLAVOR: Partial<
  Record<BotPersonality, Partial<Record<BotSpeechCategory, TemplateMap>>>
> = {
  SUSPICIOUS: {
    discussion_open: {
      ENGLISH: [
        'Who changed their story already? Speak up.',
        'Something about how quiet this group is feels wrong.',
      ],
      FILIPINO: [
        'Sino ang biglang nagbago ng kuwento? Magsalita kayo.',
        'Nakakapagtaka kung bakit ang tahimik ng iba ngayon.',
      ],
    },
    discussion_accuse: {
      ENGLISH: [
        'I do not trust {target} at all right now. Too convenient.',
        'Stop ignoring {target} — check how they reacted earlier.',
      ],
      FILIPINO: [
        'Hindi talaga ako nagtitiwala kay {target} ngayon.',
        'Huwag ninyong palampasin si {target} — ang bilis umiwas.',
      ],
    },
  },
  ANALYTICAL: {
    discussion_open: {
      ENGLISH: [
        'Let us line up the timeline and see who actually stayed consistent.',
        'Before accusing anyone, let us review the public facts we have.',
      ],
      FILIPINO: [
        'Ihanay muna natin ang mga pangyayari at tignan kung sino ang consistent.',
        'Bago magbintang, balikan natin ang mga publikong detalye.',
      ],
    },
    discussion_evidence: {
      ENGLISH: [
        'The public pattern puts {target} high on my list, though I want confirmation.',
        'Logically, {target} deserves scrutiny based on what we have seen so far.',
      ],
      FILIPINO: [
        'Base sa pattern ng mga nangyari, dapat usisain si {target}, kahit wala pang katiyakan.',
        'Kung susuriin natin nang lohikal, kailangang bantayan si {target}.',
      ],
    },
  },
  MANIPULATIVE: {
    discussion_accuse: {
      ENGLISH: [
        'Do not take this personally, {target}, but everyone else is thinking it too.',
        'I would rather be wrong now than let {target} steer us off course.',
      ],
      FILIPINO: [
        'Walang personalan, {target}, pero halatang marami ang nagtataka sa iyo.',
        'Mas mabuting usisain na si {target} kaysa huli na ang lahat.',
      ],
    },
    discussion_defend: {
      ENGLISH: [
        'Think carefully — pointing at me only helps whoever actually struck last night.',
        'Funny how quickly focus lands on me instead of the quiet ones.',
      ],
      FILIPINO: [
        'Mag-isip kayo — kung ako ang pag-iinitan ninyo, sino ang nakikinabang?',
        'Nakakatawa na ako agad ang pinupuntirya imbes na ang mga tahimik.',
      ],
    },
  },
  FRIENDLY: {
    discussion_open: {
      ENGLISH: [
        'Hey everyone, no stress — let us share what we noticed and work together.',
        'Hope we can figure this out as a team today!',
      ],
      FILIPINO: [
        'Kalma lang tayo lahat — magtulungan tayong alamin ang totoo.',
        'Sana magkaintindihan tayo ngayon bilang grupo!',
      ],
    },
    discussion_agree: {
      ENGLISH: [
        'Totally agree with you, {sender}! Appreciate you speaking up.',
        'Good catch, {sender} — thanks for pointing that out.',
      ],
      FILIPINO: [
        'Oo nga, {sender}! Salamat sa pagsabi niyan.',
        'Ganda ng punto mo, {sender}. Magtulungan tayo.',
      ],
    },
  },
  DEFENSIVE: {
    discussion_defend: {
      ENGLISH: [
        'I have been completely upfront with everyone. Please double-check before blaming me.',
        'That accusation feels unfair — I am doing my best to help the group.',
      ],
      FILIPINO: [
        'Naging tapat naman ako sa usapan. Suriin muna ninyo bago ako pagbintangan.',
        'Hindi makatarungan ang bintang na iyan — tumutulong lang ako dito.',
      ],
    },
  },
};

function drawIndex(rngState: number, length: number): { index: number; nextRngState: number } {
  if (length <= 1) {
    const step = nextRng(rngState);
    return { index: 0, nextRngState: step.nextState };
  }
  const step = nextRng(rngState);
  return {
    index: Math.floor(step.value * length) % length,
    nextRngState: step.nextState,
  };
}

function drawDelayMs(
  rngState: number,
  minMs: number,
  maxMs: number
): { delayMs: number; nextRngState: number } {
  const step = nextRng(rngState);
  const span = Math.max(0, maxMs - minMs);
  return {
    delayMs: minMs + Math.floor(step.value * (span + 1)),
    nextRngState: step.nextState,
  };
}

function formatTemplate(
  template: string,
  vars: { sender?: string; target?: string; eliminated?: string }
): string {
  return template
    .replaceAll('{sender}', vars.sender ?? '')
    .replaceAll('{target}', vars.target ?? '')
    .replaceAll('{eliminated}', vars.eliminated ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

function pickTemplate(
  category: BotSpeechCategory,
  personality: BotPersonality,
  language: BotLanguage,
  vars: { sender?: string; target?: string; eliminated?: string },
  recentOwnBodies: readonly string[],
  rngState: number
): { body: string | null; nextRngState: number } {
  const quietList = personality === 'QUIET' ? QUIET_SHORT_OVERRIDES[category]?.[language] : undefined;
  const flavorList = PERSONALITY_FLAVOR[personality]?.[category]?.[language];
  const baseList = TEMPLATES[category][language];

  const pool =
    quietList && quietList.length > 0
      ? quietList
      : flavorList && flavorList.length > 0
      ? [...flavorList, ...baseList]
      : [...baseList];

  if (pool.length === 0) {
    return { body: null, nextRngState: rngState };
  }

  const recentSet = new Set(recentOwnBodies.map((s) => s.trim().toLowerCase()));
  const rendered = pool
    .map((t) => formatTemplate(t, vars))
    .filter((s) => s.length > 0 && s.length <= 360);
  const fresh = rendered.filter((s) => !recentSet.has(s.toLowerCase()));
  if (fresh.length === 0) {
    return { body: null, nextRngState: rngState };
  }

  const pick = drawIndex(rngState, fresh.length);
  return { body: fresh[pick.index] ?? null, nextRngState: pick.nextRngState };
}

function pickTargetPlayer(
  obs: BotSocialObservation,
  evidence: LegitimateEvidenceSummary,
  options: { avoidIds?: ReadonlySet<string>; preferHighSuspicion?: boolean },
  rngState: number
): { player: BotSocialPlayer | null; nextRngState: number } {
  const livingOthers = obs.players.filter((p) => p.isAlive && p.id !== obs.selfId);
  if (livingOthers.length === 0) {
    return { player: null, nextRngState: rngState };
  }

  const filtered = options.avoidIds
    ? livingOthers.filter((p) => !options.avoidIds!.has(p.id))
    : livingOthers;
  const pool = filtered.length > 0 ? filtered : livingOthers;

  if (options.preferHighSuspicion) {
    const scored = [...pool].sort(
      (a, b) =>
        (evidence.suspicionByPlayerId[b.id] ?? 0) -
        (evidence.suspicionByPlayerId[a.id] ?? 0)
    );
    if ((evidence.suspicionByPlayerId[scored[0].id] ?? 0) > 0) {
      const topScore = evidence.suspicionByPlayerId[scored[0].id] ?? 0;
      const ties = scored.filter(
        (p) => (evidence.suspicionByPlayerId[p.id] ?? 0) >= topScore - 0.1
      );
      const pick = drawIndex(rngState, ties.length);
      return { player: ties[pick.index] ?? ties[0], nextRngState: pick.nextRngState };
    }
  }

  const pick = drawIndex(rngState, pool.length);
  return { player: pool[pick.index] ?? null, nextRngState: pick.nextRngState };
}

function getLatestOtherMessage(
  messages: readonly BotSocialChatMessage[],
  selfId: string,
  lastRepliedMessageId: string | null
): BotSocialChatMessage | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (msg.isSystem || msg.senderId === selfId) continue;
    if (lastRepliedMessageId && msg.id === lastRepliedMessageId) return null;
    return msg;
  }
  return null;
}

function sanitizeOutgoingMessage(
  body: string,
  channel: ChatChannel,
  obs: BotSocialObservation
): string | null {
  const trimmed = body.trim().slice(0, 400);
  if (!trimmed) return null;

  // Hard guard: never leak secret faction/imposter identity wording into non-imposter channels
  if (channel !== 'imposter' && obs.phase !== 'GAME_OVER') {
    const lower = trimmed.toLowerCase();
    if (
      lower.includes('fellow imposter') ||
      lower.includes('i am the assassin') ||
      lower.includes('i am an imposter') ||
      lower.includes('ako ang assassin') ||
      lower.includes('ako ang impostor')
    ) {
      return null;
    }
  }
  return trimmed;
}

/**
 * Pure, deterministic, local conversational engine driven strictly by a deeply frozen
 * BotSocialObservation, bounded social memory snapshot, and advancing RNG state.
 * Never imports GameManager, ServerRoom, external AI APIs, or Three.js.
 */
export function decideBotConversation(
  obs: BotSocialObservation,
  memory: BotSocialMemorySnapshot,
  rngState: number,
  now: number,
  maxBotChainLength = 2
): BotConversationDecision {
  let state = rngState;

  if (!obs || !obs.selfIsBot || obs.isPaused || obs.allowedWriteChannels.length === 0) {
    return { kind: 'remain_silent', reason: 'not_eligible_or_paused', nextRngState: state };
  }

  const params = PERSONALITY_BEHAVIOR_TABLE[obs.personality];
  if (memory.messagesThisPhase >= params.maxMessagesPerPhase) {
    return { kind: 'remain_silent', reason: 'phase_bot_cap_reached', nextRngState: state };
  }

  if (memory.lastSpokeAt !== null && now - memory.lastSpokeAt < params.minCooldownMs) {
    const waitMs = Math.max(500, params.minCooldownMs - (now - memory.lastSpokeAt));
    return { kind: 'wait', waitMs, reason: 'cooldown_active', nextRngState: state };
  }

  // Respect phase deadline margin so bots don't post after phase transitions
  if (obs.phaseDeadlineAt !== null && now >= obs.phaseDeadlineAt - 1500) {
    return { kind: 'remain_silent', reason: 'deadline_near', nextRngState: state };
  }

  const canWrite = (ch: ChatChannel): boolean => obs.allowedWriteChannels.includes(ch);
  const evidence = extractLegitimateEvidence(obs);

  const finalize = (
    channel: ChatChannel,
    category: BotSpeechCategory,
    vars: { sender?: string; target?: string; eliminated?: string },
    extra?: { targetPlayerId?: string; replyToMessageId?: string }
  ): BotConversationDecision => {
    if (!canWrite(channel)) {
      return { kind: 'remain_silent', reason: 'channel_unauthorized', nextRngState: state };
    }
    const picked = pickTemplate(
      category,
      obs.personality,
      obs.language,
      vars,
      memory.recentOwnBodies,
      state
    );
    state = picked.nextRngState;
    if (!picked.body) {
      return { kind: 'remain_silent', reason: 'no_non_repeating_template', nextRngState: state };
    }
    const safeBody = sanitizeOutgoingMessage(picked.body, channel, obs);
    if (!safeBody) {
      return { kind: 'remain_silent', reason: 'safety_guard_blocked', nextRngState: state };
    }
    const delay = drawDelayMs(state, params.minDelayMs, params.maxDelayMs);
    state = delay.nextRngState;
    return {
      kind: 'speak',
      channel,
      body: safeBody,
      category,
      ...(extra?.targetPlayerId ? { targetPlayerId: extra.targetPlayerId } : {}),
      ...(extra?.replyToMessageId ? { replyToMessageId: extra.replyToMessageId } : {}),
      delayMs: delay.delayMs,
      nextRngState: state,
    };
  };

  // ---- LOBBY ----
  if (obs.phase === 'LOBBY' && canWrite('lobby')) {
    const latest = getLatestOtherMessage(obs.lobbyMessages, obs.selfId, memory.lastRepliedMessageId);
    if (latest) {
      if (latest.isSenderBot && memory.botChainLength >= maxBotChainLength) {
        return { kind: 'remain_silent', reason: 'bot_chain_capped', nextRngState: state };
      }
      const lower = latest.body.toLowerCase();
      const isGreeting = containsAnyKeyword(lower, GREETING_KEYWORDS);
      const replyProb = latest.isSenderBot
        ? params.replyToBotChance * 0.45
        : isGreeting
        ? params.replyToHumanChance
        : params.replyToHumanChance * 0.5;
      const roll = nextRng(state);
      state = roll.nextState;
      if (roll.value < replyProb) {
        return finalize(
          'lobby',
          'lobby_reply',
          { sender: latest.senderName },
          { replyToMessageId: latest.id }
        );
      }
    }

    if (memory.messagesThisPhase === 0) {
      const greetRoll = nextRng(state);
      state = greetRoll.nextState;
      if (greetRoll.value < params.lobbyGreetChance) {
        const useChatter = memory.phaseMessagesTotal >= 2;
        if (useChatter) {
          const chatterRoll = nextRng(state);
          state = chatterRoll.nextState;
          if (chatterRoll.value < 0.35) {
            return finalize('lobby', 'lobby_chatter', {});
          }
        }
        return finalize('lobby', 'greeting', {});
      }
    }
    return { kind: 'remain_silent', reason: 'lobby_quiet_roll', nextRngState: state };
  }

  // ---- GAME_OVER ----
  if (obs.phase === 'GAME_OVER' && canWrite('public')) {
    if (memory.messagesThisPhase >= 1) {
      return { kind: 'remain_silent', reason: 'gameover_already_spoke', nextRngState: state };
    }
    const roll = nextRng(state);
    state = roll.nextState;
    if (roll.value > Math.max(0.35, params.speakChance)) {
      return { kind: 'remain_silent', reason: 'gameover_silent_roll', nextRngState: state };
    }
    const ownFaction = obs.privateRole?.faction;
    if (!obs.winningFaction || obs.winningFaction === 'none') {
      return finalize('public', 'gameover_tie', {});
    }
    if (ownFaction && obs.winningFaction === ownFaction) {
      return finalize('public', 'gameover_win', {});
    }
    return finalize('public', 'gameover_loss', {});
  }

  // ---- GHOST CHAT (Eliminated bots only) ----
  if (!obs.selfIsAlive && canWrite('ghost')) {
    const latestGhost = getLatestOtherMessage(
      obs.ghostMessages,
      obs.selfId,
      memory.lastRepliedMessageId
    );
    if (latestGhost) {
      if (latestGhost.isSenderBot && memory.botChainLength >= maxBotChainLength) {
        return { kind: 'remain_silent', reason: 'bot_chain_capped', nextRngState: state };
      }
      const replyRoll = nextRng(state);
      state = replyRoll.nextState;
      if (replyRoll.value < params.ghostSpeakChance * 0.8) {
        return finalize(
          'ghost',
          'ghost_reply',
          { sender: latestGhost.senderName },
          { replyToMessageId: latestGhost.id }
        );
      }
    }
    const speakRoll = nextRng(state);
    state = speakRoll.nextState;
    if (memory.messagesThisPhase === 0 && speakRoll.value < params.ghostSpeakChance) {
      return finalize('ghost', 'ghost_comment', {});
    }
    return { kind: 'remain_silent', reason: 'ghost_quiet_roll', nextRngState: state };
  }

  // ---- IMPOSTER CHAT (Authorized living Imposter bots only) ----
  if (
    obs.selfIsAlive &&
    obs.privateRole?.faction === 'imposter' &&
    canWrite('imposter') &&
    (obs.phase === 'NIGHT_INTRO' || obs.phase === 'NIGHT_ACTIONS' || obs.phase === 'MORNING_ANNOUNCEMENT')
  ) {
    const avoid = new Set<string>([obs.selfId]);
    for (const f of obs.privateRole.fellowImposters ?? []) {
      avoid.add(f.id);
    }
    const latestImp = getLatestOtherMessage(
      obs.imposterMessages,
      obs.selfId,
      memory.lastRepliedMessageId
    );
    if (latestImp) {
      if (latestImp.isSenderBot && memory.botChainLength >= maxBotChainLength) {
        return { kind: 'remain_silent', reason: 'bot_chain_capped', nextRngState: state };
      }
      const roll = nextRng(state);
      state = roll.nextState;
      if (roll.value < params.imposterSpeakChance * 0.85) {
        return finalize(
          'imposter',
          'imposter_reply',
          { sender: latestImp.senderName },
          { replyToMessageId: latestImp.id }
        );
      }
    }
    const impRoll = nextRng(state);
    state = impRoll.nextState;
    if (memory.messagesThisPhase === 0 && impRoll.value < params.imposterSpeakChance) {
      const targetPick = pickTargetPlayer(obs, evidence, { avoidIds: avoid }, state);
      state = targetPick.nextRngState;
      if (targetPick.player) {
        return finalize(
          'imposter',
          'imposter_plan',
          { target: targetPick.player.name },
          { targetPlayerId: targetPick.player.id }
        );
      }
    }
    return { kind: 'remain_silent', reason: 'imposter_quiet_roll', nextRngState: state };
  }

  // ---- VOTING (Brief neutral contextual note only; never reveal ballots!) ----
  if (obs.phase === 'VOTING' && canWrite('public')) {
    if (memory.messagesThisPhase >= 1) {
      return { kind: 'remain_silent', reason: 'voting_already_spoke', nextRngState: state };
    }
    const roll = nextRng(state);
    state = roll.nextState;
    if (roll.value < params.votingSpeakChance) {
      return finalize('public', 'voting_note', {});
    }
    return { kind: 'remain_silent', reason: 'voting_silent_roll', nextRngState: state };
  }

  // ---- DISCUSSION (Primary social-deduction loop) ----
  if (obs.phase === 'DISCUSSION' && canWrite('public')) {
    const knownFellows = new Set<string>();
    if (obs.privateRole?.faction === 'imposter') {
      for (const f of obs.privateRole.fellowImposters ?? []) {
        knownFellows.add(f.id);
      }
    }

    // 1. Direct accusation against self -> high-priority defense!
    if (
      evidence.accusedSelfByMessageId &&
      evidence.accusedSelfByMessageId !== memory.lastRepliedMessageId
    ) {
      const accuserMsg = obs.publicMessages.find((m) => m.id === evidence.accusedSelfByMessageId);
      if (accuserMsg && (!accuserMsg.isSenderBot || memory.botChainLength < maxBotChainLength)) {
        const defRoll = nextRng(state);
        state = defRoll.nextState;
        if (defRoll.value < params.defendBias) {
          return finalize(
            'public',
            'discussion_defend',
            { sender: accuserMsg.senderName },
            { replyToMessageId: accuserMsg.id }
          );
        }
      }
    }

    // 2. React to latest human or bot public message
    const latestPub = getLatestOtherMessage(
      obs.publicMessages,
      obs.selfId,
      memory.lastRepliedMessageId
    );
    if (latestPub) {
      if (latestPub.isSenderBot && memory.botChainLength >= maxBotChainLength) {
        return { kind: 'remain_silent', reason: 'bot_chain_capped', nextRngState: state };
      }
      const replyProb = latestPub.isSenderBot ? params.replyToBotChance : params.replyToHumanChance;
      const replyRoll = nextRng(state);
      state = replyRoll.nextState;
      if (replyRoll.value < replyProb) {
        const lower = latestPub.body.toLowerCase();
        const styleRoll = nextRng(state);
        state = styleRoll.nextState;
        if (containsAnyKeyword(lower, ACCUSE_KEYWORDS)) {
          if (styleRoll.value < params.agreeBias) {
            return finalize(
              'public',
              'discussion_agree',
              { sender: latestPub.senderName },
              { replyToMessageId: latestPub.id }
            );
          }
          return finalize(
            'public',
            'discussion_disagree',
            { sender: latestPub.senderName },
            { replyToMessageId: latestPub.id }
          );
        }
        return finalize(
          'public',
          'discussion_reply',
          { sender: latestPub.senderName },
          { replyToMessageId: latestPub.id }
        );
      }
    }

    // 3. Decide whether to initiate
    const speakRoll = nextRng(state);
    state = speakRoll.nextState;
    const threshold = memory.messagesThisPhase === 0 ? params.speakChance : params.initiateChance * 0.6;
    if (speakRoll.value >= threshold) {
      return { kind: 'remain_silent', reason: 'discussion_silent_roll', nextRngState: state };
    }

    // 4. Own legitimate investigation/evidence clue (never names role!)
    const livingOwnSuspects = evidence.ownSuspectIds.filter((id) =>
      obs.players.some((p) => p.id === id && p.isAlive && p.id !== obs.selfId)
    );
    if (livingOwnSuspects.length > 0 && obs.difficulty !== 'EASY') {
      const target = obs.players.find((p) => p.id === livingOwnSuspects[0]);
      if (target) {
        return finalize(
          'public',
          'discussion_evidence',
          { target: target.name },
          { targetPlayerId: target.id }
        );
      }
    }

    // 5. React to a recent publicly revealed elimination
    const recentElim = obs.players.find(
      (p) => !p.isAlive && p.eliminatedDay !== undefined && p.eliminatedDay >= obs.dayNumber - 1
    );
    if (recentElim && memory.messagesThisPhase === 0) {
      const elimRoll = nextRng(state);
      state = elimRoll.nextState;
      if (elimRoll.value < 0.35) {
        return finalize('public', 'discussion_elimination', { eliminated: recentElim.name });
      }
    }

    // 6. Personality-driven accusation, question, or opening line
    const actionRoll = nextRng(state);
    state = actionRoll.nextState;
    const totalBias = params.accuseBias + params.questionBias + 0.55;
    const accuseCut = params.accuseBias / totalBias;
    const questionCut = (params.accuseBias + params.questionBias) / totalBias;

    const targetPick = pickTargetPlayer(
      obs,
      evidence,
      {
        avoidIds: knownFellows,
        preferHighSuspicion: obs.difficulty !== 'EASY',
      },
      state
    );
    state = targetPick.nextRngState;

    if (targetPick.player && actionRoll.value < accuseCut) {
      return finalize(
        'public',
        'discussion_accuse',
        { target: targetPick.player.name },
        { targetPlayerId: targetPick.player.id }
      );
    }
    if (targetPick.player && actionRoll.value < questionCut) {
      return finalize(
        'public',
        'discussion_question',
        { target: targetPick.player.name },
        { targetPlayerId: targetPick.player.id }
      );
    }

    return finalize('public', 'discussion_open', {});
  }

  return { kind: 'remain_silent', reason: 'no_social_action_for_phase', nextRngState: state };
}
