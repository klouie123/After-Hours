import {
  normalizeBotDifficulty,
  normalizeBotLanguage,
  normalizeBotPersonality,
} from '../../shared/botConfig.ts';
import type {
  BotDifficulty,
  BotLanguage,
  BotPersonality,
  ChatChannel,
  ChatMessageDTO,
  ClientGameState,
  Faction,
  GamePhase,
  InstinctCardId,
  PrivateEvent,
  RoleId,
} from '../../shared/types.ts';

const MAX_MESSAGES_PER_CHANNEL = 24;
const MAX_NARRATOR_HISTORY = 6;
const MAX_PRIVATE_EVENTS = 24;
const MAX_MESSAGE_BODY_LEN = 400;

export interface BotSocialPlayer {
  readonly id: string;
  readonly name: string;
  readonly seatIndex: number;
  readonly isAlive: boolean;
  readonly isBot: boolean;
  readonly eliminationReason?: 'night_attack' | 'day_vote' | 'bodyguard_sacrifice';
  readonly eliminatedDay?: number;
  readonly revealedRole?: RoleId;
  readonly revealedFaction?: Faction;
}

export interface BotSocialFellowImposter {
  readonly id: string;
  readonly name: string;
  readonly isAlive: boolean;
}

export interface BotSocialPrivateRole {
  readonly roleId: RoleId;
  readonly faction: Faction;
  readonly usesRemaining?: number;
  readonly cooldownRemainingNights?: number;
  readonly lastProtectedTargetId?: string;
  readonly silencedThisNight: boolean;
  readonly promotedToAssassin?: boolean;
  readonly executionerTargetId?: string;
  readonly executionerTargetName?: string;
  readonly executionerTargetIds?: readonly string[];
  readonly executionerCompletedTargetIds?: readonly string[];
  readonly executionerQuota?: number;
  readonly instinctCardId?: InstinctCardId;
  readonly instinctCardUsed?: boolean;
  readonly fellowImposters?: readonly BotSocialFellowImposter[];
}

export interface BotSocialPrivateEvent {
  readonly id: string;
  readonly type: PrivateEvent['type'];
  readonly message: string;
  readonly nightNumber: number;
}

export interface BotSocialChatMessage {
  readonly id: string;
  readonly channel: ChatChannel;
  readonly senderId: string;
  readonly senderName: string;
  readonly isSenderBot: boolean;
  readonly isSystem: boolean;
  readonly body: string;
  readonly timestamp: number;
}

export interface BotSocialNarratorEvent {
  readonly id: string;
  readonly type: string;
  readonly title: string;
  readonly text: string;
  readonly dayNumber: number;
  readonly phase: GamePhase;
  readonly timestamp: number;
}

export interface BotSocialVoteTallyCandidate {
  readonly playerId: string;
  readonly playerName: string;
  readonly votes: number;
  readonly isEliminated: boolean;
}

export interface BotSocialVoteSummary {
  readonly dayNumber?: number;
  readonly eliminatedPlayerId: string | null;
  readonly eliminatedPlayerName: string | null;
  readonly revealedFaction?: Faction;
  readonly wasTie: boolean;
  readonly totalVotes: number;
  readonly abstainCount: number;
  readonly candidateResults: readonly BotSocialVoteTallyCandidate[];
}

export interface BotSocialObservation {
  readonly phase: GamePhase;
  readonly dayNumber: number;
  readonly serverTime: number;
  readonly phaseDeadlineAt: number | null;
  readonly isPaused: boolean;
  readonly imposterChatEnabled: boolean;
  readonly selfId: string;
  readonly selfName: string;
  readonly selfIsAlive: boolean;
  readonly selfIsBot: boolean;
  readonly difficulty: BotDifficulty;
  readonly personality: BotPersonality;
  readonly language: BotLanguage;
  readonly players: readonly BotSocialPlayer[];
  readonly privateRole: BotSocialPrivateRole | null;
  readonly privateEvents: readonly BotSocialPrivateEvent[];
  readonly allowedReadChannels: readonly ChatChannel[];
  readonly allowedWriteChannels: readonly ChatChannel[];
  readonly lobbyMessages: readonly BotSocialChatMessage[];
  readonly publicMessages: readonly BotSocialChatMessage[];
  readonly imposterMessages: readonly BotSocialChatMessage[];
  readonly ghostMessages: readonly BotSocialChatMessage[];
  readonly narratorRecent: readonly BotSocialNarratorEvent[];
  readonly lastVoteSummary: BotSocialVoteSummary | null;
  readonly winningFaction: Faction | 'none' | null;
}

export interface BotSocialObservationConfig {
  readonly difficulty: BotDifficulty;
  readonly personality: BotPersonality;
  readonly language: BotLanguage;
}

export interface BotSocialObservationInput {
  readonly state: ClientGameState;
  readonly allowedWriteChannels: readonly ChatChannel[];
  readonly botConfig: BotSocialObservationConfig;
}

function isValidChannel(value: unknown): value is ChatChannel {
  return value === 'lobby' || value === 'public' || value === 'imposter' || value === 'ghost';
}

function sanitizeChannelMessages(
  rawList: unknown,
  expectedChannel: ChatChannel,
  botIds: ReadonlySet<string>
): readonly BotSocialChatMessage[] {
  if (!Array.isArray(rawList) || rawList.length === 0) {
    return Object.freeze([]);
  }
  const sliced = rawList.slice(-MAX_MESSAGES_PER_CHANNEL);
  const out: BotSocialChatMessage[] = [];
  for (const item of sliced) {
    if (!item || typeof item !== 'object') continue;
    const msg = item as Partial<ChatMessageDTO>;
    if (typeof msg.id !== 'string' || typeof msg.senderId !== 'string' || typeof msg.body !== 'string') {
      continue;
    }
    if (msg.channel !== expectedChannel) continue;
    const trimmed = msg.body.trim().slice(0, MAX_MESSAGE_BODY_LEN);
    if (!trimmed) continue;
    out.push(
      Object.freeze({
        id: String(msg.id),
        channel: expectedChannel,
        senderId: String(msg.senderId),
        senderName: typeof msg.senderName === 'string' ? msg.senderName.slice(0, 48) : 'Guest',
        isSenderBot: botIds.has(String(msg.senderId)),
        isSystem: Boolean(msg.isSystem),
        body: trimmed,
        timestamp: typeof msg.timestamp === 'number' && Number.isFinite(msg.timestamp) ? msg.timestamp : 0,
      })
    );
  }
  return Object.freeze(out);
}

/**
 * Constructs a deeply frozen BotSocialObservation strictly for ONE individual bot
 * using a field-by-field allowlist.
 *
 * Security & privacy guarantees:
 * - Never accepts ServerRoom or spreads ClientGameState / nested objects.
 * - Never copies hostBotConfig, session tokens, persistence metadata, raw votes,
 *   other players' private roles, or unrecognized canary properties.
 * - Explicitly filters every chat channel by authorization:
 *   - imposterMessages populated ONLY for living/dead members of the imposter faction
 *     when 'imposter' is in allowedReadChannels.
 *   - ghostMessages populated ONLY when !selfIsAlive and 'ghost' is in allowedReadChannels.
 * - Returns null for Display Mode or missing self identity.
 */
export function buildBotSocialObservation(
  input: BotSocialObservationInput
): BotSocialObservation | null {
  const state = input?.state;
  if (!state || state.isDisplayMode || !state.self || typeof state.self.id !== 'string') {
    return null;
  }

  const players: BotSocialPlayer[] = [];
  const botIds = new Set<string>();
  if (Array.isArray(state.players)) {
    for (const p of state.players) {
      if (!p || typeof p.id !== 'string') continue;
      const isBot = Boolean(p.isBot);
      if (isBot) botIds.add(String(p.id));
      const entry: {
        id: string;
        name: string;
        seatIndex: number;
        isAlive: boolean;
        isBot: boolean;
        eliminationReason?: 'night_attack' | 'day_vote' | 'bodyguard_sacrifice';
        eliminatedDay?: number;
        revealedRole?: RoleId;
        revealedFaction?: Faction;
      } = {
        id: String(p.id),
        name: typeof p.name === 'string' ? p.name.slice(0, 48) : 'Guest',
        seatIndex: Number(p.seatIndex),
        isAlive: Boolean(p.isAlive),
        isBot,
      };
      if (p.eliminationReason !== undefined) {
        entry.eliminationReason = p.eliminationReason;
      }
      if (typeof p.eliminatedDay === 'number') {
        entry.eliminatedDay = p.eliminatedDay;
      }
      if (p.revealedRole !== undefined) {
        entry.revealedRole = p.revealedRole;
      }
      if (p.revealedFaction !== undefined) {
        entry.revealedFaction = p.revealedFaction;
      }
      players.push(Object.freeze(entry));
    }
  }

  const selfId = String(state.self.id);
  const selfName = typeof state.self.name === 'string' ? state.self.name.slice(0, 48) : 'Guest';
  const selfIsAlive = Boolean(state.self.isAlive);
  const selfIsBot = Boolean(state.self.isBot) || botIds.has(selfId);

  let privateRole: BotSocialPrivateRole | null = null;
  if (state.privateRole && typeof state.privateRole === 'object') {
    const srcRole = state.privateRole;
    const builtRole: {
      roleId: RoleId;
      faction: Faction;
      usesRemaining?: number;
      cooldownRemainingNights?: number;
      lastProtectedTargetId?: string;
      silencedThisNight: boolean;
      promotedToAssassin?: boolean;
      executionerTargetId?: string;
      executionerTargetName?: string;
      executionerTargetIds?: readonly string[];
      executionerCompletedTargetIds?: readonly string[];
      executionerQuota?: number;
      instinctCardId?: InstinctCardId;
      instinctCardUsed?: boolean;
      fellowImposters?: readonly BotSocialFellowImposter[];
    } = {
      roleId: srcRole.roleId,
      faction: srcRole.faction,
      silencedThisNight: Boolean(srcRole.silencedThisNight),
    };

    if (typeof srcRole.usesRemaining === 'number') {
      builtRole.usesRemaining = srcRole.usesRemaining;
    }
    if (typeof srcRole.cooldownRemainingNights === 'number') {
      builtRole.cooldownRemainingNights = srcRole.cooldownRemainingNights;
    }
    if (typeof srcRole.lastProtectedTargetId === 'string') {
      builtRole.lastProtectedTargetId = srcRole.lastProtectedTargetId;
    }
    if (typeof srcRole.promotedToAssassin === 'boolean') {
      builtRole.promotedToAssassin = srcRole.promotedToAssassin;
    }
    if (typeof srcRole.executionerTargetId === 'string') {
      builtRole.executionerTargetId = srcRole.executionerTargetId;
    }
    if (typeof srcRole.executionerTargetName === 'string') {
      builtRole.executionerTargetName = srcRole.executionerTargetName.slice(0, 48);
    }
    if (Array.isArray(srcRole.executionerTargets)) {
      builtRole.executionerTargetIds = Object.freeze(
        srcRole.executionerTargets
          .filter((t) => t && typeof t.playerId === 'string')
          .map((t) => String(t.playerId))
      );
    }
    if (Array.isArray(srcRole.executionerCompletedTargetIds)) {
      builtRole.executionerCompletedTargetIds = Object.freeze(
        srcRole.executionerCompletedTargetIds.map(String)
      );
    }
    if (typeof srcRole.executionerQuota === 'number') {
      builtRole.executionerQuota = srcRole.executionerQuota;
    }
    if (srcRole.instinctCard && typeof srcRole.instinctCard === 'object') {
      builtRole.instinctCardId = srcRole.instinctCard.id;
      builtRole.instinctCardUsed = Boolean(srcRole.instinctCard.used);
    }
    // Strict authorization: ONLY Imposter faction members ever see fellowImposters
    if (srcRole.faction === 'imposter' && Array.isArray(srcRole.fellowImposters)) {
      const fellows: BotSocialFellowImposter[] = [];
      for (const f of srcRole.fellowImposters) {
        if (!f || typeof f.id !== 'string') continue;
        fellows.push(
          Object.freeze({
            id: String(f.id),
            name: typeof f.name === 'string' ? f.name.slice(0, 48) : 'Ally',
            isAlive: Boolean(f.isAlive),
          })
        );
      }
      builtRole.fellowImposters = Object.freeze(fellows);
    }

    privateRole = Object.freeze(builtRole);
  }

  const isImposterFaction = privateRole?.faction === 'imposter';

  // Enforce strict per-channel read & write allowlists independently of upstream callers
  const rawRead = Array.isArray(state.allowedChatChannels) ? state.allowedChatChannels : [];
  const allowedReadSet = new Set<ChatChannel>();
  for (const ch of rawRead) {
    if (!isValidChannel(ch)) continue;
    if (ch === 'imposter' && !isImposterFaction) continue;
    if (ch === 'ghost' && selfIsAlive) continue;
    allowedReadSet.add(ch);
  }
  const allowedReadChannels = Object.freeze(Array.from(allowedReadSet));

  const rawWrite = Array.isArray(input.allowedWriteChannels) ? input.allowedWriteChannels : [];
  const allowedWriteSet = new Set<ChatChannel>();
  for (const ch of rawWrite) {
    if (!isValidChannel(ch)) continue;
    if (ch === 'imposter' && (!isImposterFaction || !selfIsAlive || !state.settings?.imposterChatEnabled)) {
      continue;
    }
    if (ch === 'ghost' && selfIsAlive) continue;
    if (state.pause?.isPaused) continue;
    allowedWriteSet.add(ch);
  }
  const allowedWriteChannels = Object.freeze(Array.from(allowedWriteSet));

  const chatSrc = state.chat && typeof state.chat === 'object' ? state.chat : undefined;
  const lobbyMessages = allowedReadSet.has('lobby')
    ? sanitizeChannelMessages(chatSrc?.lobby, 'lobby', botIds)
    : Object.freeze([]);
  const publicMessages = allowedReadSet.has('public')
    ? sanitizeChannelMessages(chatSrc?.public, 'public', botIds)
    : Object.freeze([]);
  const imposterMessages =
    allowedReadSet.has('imposter') && isImposterFaction
      ? sanitizeChannelMessages(chatSrc?.imposter, 'imposter', botIds)
      : Object.freeze([]);
  const ghostMessages =
    allowedReadSet.has('ghost') && !selfIsAlive
      ? sanitizeChannelMessages(chatSrc?.ghost, 'ghost', botIds)
      : Object.freeze([]);

  const privateEvents: BotSocialPrivateEvent[] = [];
  if (Array.isArray(state.privateEvents)) {
    for (const ev of state.privateEvents.slice(-MAX_PRIVATE_EVENTS)) {
      if (!ev || typeof ev.id !== 'string') continue;
      privateEvents.push(
        Object.freeze({
          id: String(ev.id),
          type: ev.type,
          message: String(ev.message ?? '').slice(0, 300),
          nightNumber: Number(ev.nightNumber ?? 0),
        })
      );
    }
  }

  const narratorRecent: BotSocialNarratorEvent[] = [];
  if (Array.isArray(state.narratorHistory)) {
    for (const nar of state.narratorHistory.slice(-MAX_NARRATOR_HISTORY)) {
      if (!nar || typeof nar.id !== 'string') continue;
      const lines = Array.isArray(nar.lines)
        ? nar.lines.filter((l): l is string => typeof l === 'string').join(' ')
        : '';
      narratorRecent.push(
        Object.freeze({
          id: String(nar.id),
          type: typeof nar.type === 'string' ? nar.type : 'system',
          title: typeof nar.title === 'string' ? nar.title.slice(0, 80) : '',
          text: lines.slice(0, 320),
          dayNumber: Number(nar.dayNumber ?? 0),
          phase: nar.phase,
          timestamp: typeof nar.timestamp === 'number' && Number.isFinite(nar.timestamp) ? nar.timestamp : 0,
        })
      );
    }
  }

  let lastVoteSummary: BotSocialVoteSummary | null = null;
  if (state.phase !== 'VOTING' && state.voteStatus?.tallySummary) {
    const src = state.voteStatus.tallySummary;
    const candidateResults: BotSocialVoteTallyCandidate[] = [];
    if (Array.isArray(src.candidateResults)) {
      for (const c of src.candidateResults) {
        if (!c || typeof c.playerId !== 'string') continue;
        candidateResults.push(
          Object.freeze({
            playerId: String(c.playerId),
            playerName: typeof c.playerName === 'string' ? c.playerName.slice(0, 48) : 'Guest',
            votes: Number(c.votes ?? 0),
            isEliminated: Boolean(c.isEliminated),
          })
        );
      }
    }
    const builtSummary: {
      dayNumber?: number;
      eliminatedPlayerId: string | null;
      eliminatedPlayerName: string | null;
      revealedFaction?: Faction;
      wasTie: boolean;
      totalVotes: number;
      abstainCount: number;
      candidateResults: readonly BotSocialVoteTallyCandidate[];
    } = {
      eliminatedPlayerId: typeof src.eliminatedPlayerId === 'string' ? src.eliminatedPlayerId : null,
      eliminatedPlayerName:
        typeof src.eliminatedPlayerName === 'string' ? src.eliminatedPlayerName.slice(0, 48) : null,
      wasTie: Boolean(src.wasTie),
      totalVotes: Number(src.totalVotes ?? 0),
      abstainCount: Number(src.abstainCount ?? 0),
      candidateResults: Object.freeze(candidateResults),
    };
    if (typeof src.dayNumber === 'number') {
      builtSummary.dayNumber = src.dayNumber;
    }
    if (src.revealedFaction !== undefined) {
      builtSummary.revealedFaction = src.revealedFaction;
    }
    lastVoteSummary = Object.freeze(builtSummary);
  }

  const winningFaction: Faction | 'none' | null =
    state.phase === 'GAME_OVER' && state.victory ? state.victory.winningFaction : null;

  return Object.freeze({
    phase: state.phase,
    dayNumber: Number(state.dayNumber),
    serverTime: Number(state.serverTime),
    phaseDeadlineAt: typeof state.phaseDeadlineAt === 'number' ? state.phaseDeadlineAt : null,
    isPaused: Boolean(state.pause?.isPaused),
    imposterChatEnabled: Boolean(state.settings?.imposterChatEnabled),
    selfId,
    selfName,
    selfIsAlive,
    selfIsBot,
    difficulty: normalizeBotDifficulty(input.botConfig?.difficulty),
    personality: normalizeBotPersonality(input.botConfig?.personality),
    language: normalizeBotLanguage(input.botConfig?.language),
    players: Object.freeze(players),
    privateRole,
    privateEvents: Object.freeze(privateEvents),
    allowedReadChannels,
    allowedWriteChannels,
    lobbyMessages,
    publicMessages,
    imposterMessages,
    ghostMessages,
    narratorRecent,
    lastVoteSummary,
    winningFaction,
  });
}
