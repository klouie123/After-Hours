import crypto from 'node:crypto';
import {
  normalizeGameMode,
  type AvatarId,
  type BotDifficulty,
  type BotLanguage,
  type BotPersonality,
  type BotProfile,
  type CandidateVoteResultDTO,
  type ChatChannel,
  type ChatMessageDTO,
  type ClientGameState,
  type Faction,
  type GameMode,
  type GamePhase,
  type HostBotConfigView,
  type HostBotGuestConfig,
  type JudgmentStateDTO,
  type PrivateActionPrompt,
  type PrivateEvent,
  type PrivateRolePayload,
  type PublicNarratorEvent,
  type PublicPlayer,
  type RoleId,
  type RoomSettings,
  type VictorySummaryDTO,
  type VoteStatusDTO,
} from '../shared/types.ts';
import {
  DEFAULT_BOT_DIFFICULTY,
  DEFAULT_BOT_LANGUAGE,
  defaultPersonalityForProfile,
  deriveProfileFromPersonality,
  isValidBotDifficulty,
  isValidBotLanguage,
  isValidBotPersonality,
  normalizeBotDifficulty,
  normalizeBotLanguage,
  normalizeBotPersonality,
  pickNextBotName,
} from '../shared/botConfig.ts';
import {
  EXILE_CINEMATIC_MS,
  MOVEMENT_BROADCAST_INTERVAL_MS,
  MOVEMENT_SIM_INTERVAL_MS,
  NIGHT_ACTION_CUTOFF_MS,
  VOTING_RESULTS_REVEAL_MS,
  type MovementInputMessage,
  type MovementServerMessage,
  type MovementSnapshotMessage,
} from '../shared/manorMovement.ts';
import { MovementManager } from './movementManager.ts';
import {
  buildForgottenEvidenceClientDTO,
  ensureGhostTasksAssigned,
  getNextBotGhostTask,
  hydrateGhostEvidenceState,
  recordNightLedgerFacts,
  serializeGhostEvidenceState,
  shiftGhostEvidenceTimersOnResume,
  submitGhostTaskAction,
  type GhostEvidenceState,
} from './ghostEvidenceManager.ts';
import { buildBotObservation } from './bots/botObservation.ts';
import {
  decideBotAction,
  drawBotThinkDelayMs,
  type BotReasoningContext,
} from './bots/botEngine.ts';
import { buildBotSocialObservation } from './bots/botSocialObservation.ts';
import {
  decideBotConversation,
  extractLegitimateEvidence,
  type BotSocialMemorySnapshot,
} from './bots/botConversationEngine.ts';
import {
  resolveNight,
  tallyVotes,
  type SubmittedNightAction,
  type VoteRecord,
} from '../game/engine/actionResolver.ts';
import {
  applyPause,
  applyResume,
  canPlayerResume,
  createInitialPauseRecord,
  type PauseRecord,
} from '../game/engine/pauseManager.ts';
import {
  distributeRoles,
  replaceFallenExecutionerTargets,
  type AssignedRoleRecord,
} from '../game/engine/roleDistributor.ts';
import {
  assertTransition,
  canPauseInPhase,
  isMatchActive,
} from '../game/engine/stateMachine.ts';
import {
  buildVictorySummary,
  evaluateVictory,
} from '../game/engine/victoryChecker.ts';
import {
  buildDiscussionNarration,
  buildExecutionNarration,
  buildGameOverNarration,
  buildLobbyNarration,
  buildMorningAnnouncementNarration,
  buildNeutralNightActionNarration,
  buildNightIntroNarration,
  buildPauseNarration,
  buildRoleAssignmentNarration,
  buildRoleBriefingNarration,
  buildVotingNarration,
  isSignificantCrewRole,
} from '../game/narration/narratorTemplates.ts';
import {
  createDefaultSettings,
  getBalancedRoleCounts,
  INSTINCT_CARD_REGISTRY,
  ROLE_PRESETS,
  ROLE_REGISTRY,
  SUPPORTED_MAX_PLAYERS,
  SUPPORTED_MIN_PLAYERS,
  validateRoleSetup,
} from '../game/roles/roleRegistry.ts';
import type {
  PersistedRoomSnapshot,
  PersistenceRepository,
} from './persistence/repository.ts';

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateRoomCode(): string {
  const bytes = crypto.randomBytes(6);
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
  }
  return code;
}

function generateToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function safeTokenEqual(aHash: string, bHash: string): boolean {
  const aBuf = Buffer.from(aHash, 'hex');
  const bBuf = Buffer.from(bHash, 'hex');
  if (aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

function secureRandomFloat(): number {
  return crypto.randomBytes(4).readUInt32BE(0) / 0x100000000;
}

export interface ServerPlayer {
  id: string;
  name: string;
  avatar: AvatarId;
  tokenHash: string;
  isHost: boolean;
  isReady: boolean;
  isAlive: boolean;
  isConnected: boolean;
  seatIndex: number;
  joinedAt: number;
  lastSeenAt: number;
  revealedRole?: RoleId;
  revealedFaction?: Faction;
  eliminationReason?: 'night_attack' | 'day_vote' | 'bodyguard_sacrifice';
  eliminatedDay?: number;
  isBot?: boolean;
  botProfile?: BotProfile;
  botDifficulty?: BotDifficulty;
  botPersonality?: BotPersonality;
  botSeed?: number;
  botRngState?: number;
  disconnectedAt?: number | null;
}

interface NightQueueItem {
  actorId: string;
  actionType: 'role_ability' | 'instinct_card';
  priority: number;
  promptId: string;
  skipped?: boolean;
}

export interface ServerRoom {
  id: string;
  sessionId: string;
  matchId?: string;
  code: string;
  createdAt: number;
  phase: GamePhase;
  dayNumber: number;
  revision: number;
  recoveryLockVersion: number;
  phaseStartedAt: number;
  phaseDeadlineAt: number | null;
  cameFromMorning: boolean;
  settings: RoomSettings;
  players: Map<string, ServerPlayer>;
  displayTokenHashes: Set<string>;
  roles: Map<string, AssignedRoleRecord>;
  pause: PauseRecord;
  narrator: PublicNarratorEvent;
  narratorHistory: PublicNarratorEvent[];
  privateEvents: Map<string, PrivateEvent[]>;
  nightQueue: NightQueueItem[];
  nightQueueIndex: number;
  nightStepDeadlineAt: number | null;
  nightActions: SubmittedNightAction[];
  nightPulseCounter: number;
  nightSilenceIds: Set<string>;
  lastNightSummaryClue: string;
  votes: Map<string, VoteRecord>;
  lastVoteSummary?: VoteStatusDTO['tallySummary'];
  independentWinners: VictorySummaryDTO['independentWinners'];
  victory: VictorySummaryDTO | null;
  chat: Record<ChatChannel, ChatMessageDTO[]>;
  idempotencyKeys: Set<string>;
  hostDisconnectedAt: number | null;
  pendingAdvanceAfterSubmitTimer?: number | null;
  hasBotParticipants?: boolean;
  botLanguage?: BotLanguage;
  abandonedVoterIds?: Set<string>;
  nightSkippedPromptIds?: Set<string>;
  judgment?: JudgmentStateDTO | null;
  ghostEnteredMatchId?: string;
  ghostEnteredPlayerIds?: Set<string>;
  ghostEvidence?: GhostEvidenceState | null;
}

type BotStepStatus = 'pending' | 'completed' | 'permanent_failed' | 'retry_exhausted';

interface BotActionSchedule {
  actionKey: string;
  scheduledAt: number;
  status: BotStepStatus;
  transientAttempts: number;
  nextRetryAt: number;
  lastErrorKind?: 'permanent' | 'transient';
}

interface BotPendingSpeech {
  channel: ChatChannel;
  body: string;
  sendAt: number;
  phaseKey: string;
  replyToMessageId?: string;
}

interface BotSocialEntry {
  recentOwnBodies: string[];
  messagesThisPhase: number;
  lastSpokeAt: number | null;
  lastRepliedMessageId: string | null;
  nextEvalAt: number;
  pendingSpeak: BotPendingSpeech | null;
}

interface RoomBotSocialState {
  phaseKey: string;
  phaseMessagesTotal: number;
  botChainLengthByChannel: Record<ChatChannel, number>;
  lastBotMessageAt: number;
  lastBotSenderId: string | null;
  lastObservedHumanMessageIdByChannel: Record<ChatChannel, string | null>;
  bots: Map<string, BotSocialEntry>;
}

const SOCIAL_CHANNELS: readonly ChatChannel[] = ['lobby', 'public', 'imposter', 'ghost'];

function createEmptyBotChainLengths(): Record<ChatChannel, number> {
  return { lobby: 0, public: 0, imposter: 0, ghost: 0 };
}

function createEmptyObservedHumanMessageIds(): Record<ChatChannel, string | null> {
  return { lobby: null, public: null, imposter: null, ghost: null };
}

const ROOM_BOT_MIN_GAP_MS = 1_800;
const MAX_BOT_CHAIN_LENGTH = 2;
const MAX_RECENT_OWN_BODIES = 12;

export interface AuthSession {
  room: ServerRoom;
  player: ServerPlayer | null; // null if display mode
  isDisplayMode: boolean;
}

export type BroadcastListener = (room: ServerRoom) => void;
export type MovementListener = (roomId: string, message: MovementServerMessage) => void;

export const DEFAULT_HOST_DISCONNECT_GRACE_MS = 60_000;
export const DEFAULT_PLAYER_DISCONNECT_GRACE_MS = 60_000;

export interface GameManagerOptions {
  hostDisconnectGraceMs?: number;
  playerDisconnectGraceMs?: number;
}

export class AfterHoursGameManager {
  private roomsById = new Map<string, ServerRoom>();
  private roomIdByCode = new Map<string, string>();
  private listeners = new Set<BroadcastListener>();
  private movementListeners = new Set<MovementListener>();
  private readonly movementManager = new MovementManager();
  private lastMovementPhaseByRoom = new Map<string, GamePhase>();
  private nextMovementBroadcastAtByRoom = new Map<string, number>();
  private schedulerHandle: NodeJS.Timeout | null = null;
  private movementSchedulerHandle: NodeJS.Timeout | null = null;
  private eventCounter = 0;
  private persistence: PersistenceRepository | null;
  private writeChains = new Map<string, Promise<void>>();
  private botSchedules = new Map<string, BotActionSchedule>();
  private botSocialStates = new Map<string, RoomBotSocialState>();
  private inFlightNightActionKeys = new Set<string>();
  private lastPersistError: string | null = null;
  private readonly hostDisconnectGraceMs: number;
  private readonly playerDisconnectGraceMs: number;

  constructor(persistence?: PersistenceRepository | null, options?: GameManagerOptions) {
    this.persistence = persistence ?? null;
    const envGrace = Number(process.env.HOST_DISCONNECT_GRACE_MS);
    const configured =
      options?.hostDisconnectGraceMs ??
      (Number.isFinite(envGrace) && envGrace > 0 ? envGrace : DEFAULT_HOST_DISCONNECT_GRACE_MS);
    this.hostDisconnectGraceMs = Math.max(0, configured);

    const envPlayerGrace = Number(process.env.PLAYER_DISCONNECT_GRACE_MS);
    const configuredPlayerGrace =
      options?.playerDisconnectGraceMs ??
      (Number.isFinite(envPlayerGrace) && envPlayerGrace > 0
        ? envPlayerGrace
        : DEFAULT_PLAYER_DISCONNECT_GRACE_MS);
    this.playerDisconnectGraceMs = Math.max(0, configuredPlayerGrace);
  }

  public getHostDisconnectGraceMs(): number {
    return this.hostDisconnectGraceMs;
  }

  public getPlayerDisconnectGraceMs(): number {
    return this.playerDisconnectGraceMs;
  }

  private getAbandonedVoterIds(room: ServerRoom): Set<string> {
    if (!room.abandonedVoterIds) {
      room.abandonedVoterIds = new Set();
    }
    return room.abandonedVoterIds;
  }

  private getNightSkippedPromptIds(room: ServerRoom): Set<string> {
    if (!room.nightSkippedPromptIds) {
      room.nightSkippedPromptIds = new Set();
    }
    return room.nightSkippedPromptIds;
  }

  private getSkippedNightActionKeys(
    nightQueue: ReadonlyArray<Pick<NightQueueItem, 'actorId' | 'actionType' | 'promptId' | 'skipped'>>,
    skippedPrompts?: ReadonlySet<string>
  ): Set<string> {
    const keys = new Set<string>();
    for (const item of nightQueue) {
      if (item.skipped || skippedPrompts?.has(item.promptId)) {
        keys.add(`${item.actorId}:${item.actionType}`);
      }
    }
    return keys;
  }

  public getPersistenceMode(): 'supabase' | 'memory' | 'none' {
    return this.persistence ? this.persistence.mode : 'none';
  }

  public getLastPersistError(): string | null {
    return this.lastPersistError;
  }

  public getActiveRoomCount(): number {
    return this.roomsById.size;
  }

  private nextId(prefix: string): string {
    this.eventCounter += 1;
    return `${prefix}-${Date.now()}-${this.eventCounter}`;
  }

  public onRoomUpdate(listener: BroadcastListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  public onMovementUpdate(listener: MovementListener): () => void {
    this.movementListeners.add(listener);
    return () => this.movementListeners.delete(listener);
  }

  public getMovementManager(): MovementManager {
    return this.movementManager;
  }

  public getMovementSnapshot(
    room: ServerRoom,
    now = Date.now(),
    viewer?: { playerId: string | null; isDisplayMode: boolean }
  ): MovementSnapshotMessage | null {
    if (room.settings.gameMode !== '3d' || !this.roomsById.has(room.id)) return null;
    this.lastMovementPhaseByRoom.set(room.id, room.phase);
    return this.movementManager.buildSnapshot(room, now, viewer);
  }

  public filterMovementMessageForViewer(
    room: ServerRoom,
    message: MovementServerMessage,
    viewerPlayerId: string | null,
    isDisplayMode: boolean
  ): MovementServerMessage | null {
    if (room.settings.gameMode !== '3d' || !this.roomsById.has(room.id)) return null;
    return this.movementManager.filterMessageForViewer(room, message, viewerPlayerId, isDisplayMode);
  }

  public submitMovementInput(
    session: AuthSession,
    input: Partial<MovementInputMessage> & Record<string, unknown>,
    now = Date.now()
  ): { ok: true } | { ok: false; reason: string } {
    if (session.isDisplayMode || !session.player) {
      return { ok: false, reason: 'Display sockets cannot submit movement input.' };
    }
    if (session.room.settings.gameMode !== '3d' || !this.roomsById.has(session.room.id)) {
      return { ok: false, reason: 'Movement is disabled for this room.' };
    }
    return this.movementManager.applyHumanInput(session.room, session.player.id, input, now);
  }

  private emitMovement(roomId: string, message: MovementServerMessage | null): void {
    if (!message || this.movementListeners.size === 0) return;
    for (const listener of this.movementListeners) {
      listener(roomId, message);
    }
  }

  private syncMovementPhase(room: ServerRoom, now = Date.now()): void {
    if (room.settings.gameMode !== '3d' || !this.roomsById.has(room.id)) return;
    const prev = this.lastMovementPhaseByRoom.get(room.id);
    if (prev === room.phase) return;
    this.lastMovementPhaseByRoom.set(room.id, room.phase);
    const delta = this.movementManager.onPhaseTransition(room, now);
    this.emitMovement(room.id, delta);
  }

  public submitGhostTask(
    session: AuthSession,
    payload: { taskId: string; answer: unknown; idempotencyKey?: string },
    now = Date.now()
  ):
    | { ok: true; alreadyProcessed: boolean; completedUnits: number; maxUnits: number; clueUnlocked: boolean }
    | { ok: false; status: number; error: string } {
    const room = session.room;
    if (session.isDisplayMode || !session.player) {
      return { ok: false, status: 403, error: 'Only eliminated participants can complete ghost tasks.' };
    }
    const actor = this.movementManager.getActorState(room.id, session.player.id);
    const res = submitGhostTaskAction(room, session.player, {
      taskId: payload.taskId,
      answer: payload.answer,
      idempotencyKey: payload.idempotencyKey,
      actorPosition: actor ? { x: actor.x, z: actor.z, zone: actor.zone } : null,
      isDisplayMode: session.isDisplayMode,
      now,
    });
    if (!res.ok) return res;

    if (res.newlyUnlockedClue) {
      this.pushNarrator(room, {
        id: this.nextId('nar'),
        type: 'system',
        title: `The Forgotten Evidence · ${res.newlyUnlockedClue.title}`,
        lines: [res.newlyUnlockedClue.text],
        scene: room.phase === 'MORNING_ANNOUNCEMENT' ? 'morning_fog' : 'voting_hall',
        timestamp: now,
        dayNumber: room.dayNumber,
        phase: room.phase,
      });
    }
    if (!res.alreadyProcessed) {
      this.emit(room);
    }
    return {
      ok: true,
      alreadyProcessed: res.alreadyProcessed,
      completedUnits: res.completedUnits,
      maxUnits: res.maxUnits,
      clueUnlocked: Boolean(res.newlyUnlockedClue),
    };
  }

  public processGhostBots(room: ServerRoom, now = Date.now()): void {
    if (room.settings.gameMode !== '3d' || room.pause.isPaused) return;
    if (room.phase === 'LOBBY' || room.phase === 'GAME_OVER') return;
    for (const p of room.players.values()) {
      if (!p.isBot || p.isAlive) continue;
      if (room.phase === 'EXECUTION' && room.judgment?.exilePlayerId === p.id) continue;
      const actor = this.movementManager.getActorState(room.id, p.id);
      if (!actor || actor.zone !== 'ghost_realm') continue;

      const next = getNextBotGhostTask(room, p.id, now);
      if (!next) continue;

      // Steer smoothly along Ghost Realm BFS waypoints to the assigned shrine
      this.movementManager.setGhostBotTargetWaypoint(room, p.id, next.waypointId, now);

      // Submit through the EXACT same server validator once arrived & dwell/cooldown elapsed
      if (now < next.task.minReadyAt || (next.cooldownReadyAt > 0 && now < next.cooldownReadyAt)) {
        continue;
      }
      if (actor.nodeId === next.waypointId || actor.speed === 0) {
        this.submitGhostTask(
          { room, player: p, isDisplayMode: false },
          {
            taskId: next.task.taskId,
            answer: next.task.solution,
            idempotencyKey: `bot-gt-${next.task.taskId}`,
          },
          now
        );
      }
    }
  }

  public processMovement(room: ServerRoom, now = Date.now()): void {
    if (room.settings.gameMode !== '3d' || !this.roomsById.has(room.id)) return;
    if (room.pause.isPaused) {
      this.movementManager.onPauseChanged(room, now);
      return;
    }
    this.lastMovementPhaseByRoom.set(room.id, room.phase);
    const delta = this.movementManager.tickRoom(room, now, { collectDelta: true });
    if (delta && delta.updates.length > 0) {
      this.emitMovement(room.id, delta);
      this.nextMovementBroadcastAtByRoom.set(room.id, now + MOVEMENT_BROADCAST_INTERVAL_MS);
    }
    this.processGhostBots(room, now);
  }

  private processScheduledMovementRoom(room: ServerRoom, now: number): void {
    if (room.settings.gameMode !== '3d' || !this.roomsById.has(room.id)) return;
    if (room.pause.isPaused) {
      this.movementManager.onPauseChanged(room, now);
      return;
    }
    const prevPhase = this.lastMovementPhaseByRoom.get(room.id);
    const phaseChanged = prevPhase !== room.phase;
    const nextDue = this.nextMovementBroadcastAtByRoom.get(room.id) ?? 0;
    const collectDelta = phaseChanged || now >= nextDue;

    this.lastMovementPhaseByRoom.set(room.id, room.phase);
    const delta = this.movementManager.tickRoom(room, now, { collectDelta });
    if (collectDelta) {
      if (delta && delta.updates.length > 0) {
        this.emitMovement(room.id, delta);
        // Step accumulator to stay close to 80ms (12.5Hz) average cadence under 50ms physics ticks,
        // without accumulating debt across long idle windows.
        const advancedNext =
          nextDue > 0 && now - nextDue < MOVEMENT_BROADCAST_INTERVAL_MS
            ? nextDue + MOVEMENT_BROADCAST_INTERVAL_MS
            : now + MOVEMENT_BROADCAST_INTERVAL_MS;
        this.nextMovementBroadcastAtByRoom.set(room.id, advancedNext);
      } else {
        // Room is currently idle: allow immediate first-frame broadcast as soon as someone starts moving
        this.nextMovementBroadcastAtByRoom.delete(room.id);
      }
    }

    this.processGhostBots(room, now);
  }

  public cleanupRoom(roomId: string): void {
    const room = this.roomsById.get(roomId);
    if (room) {
      this.roomIdByCode.delete(room.code);
      this.roomsById.delete(roomId);
    }
    this.clearBotSchedulesForRoom(roomId);
    this.movementManager.cleanupRoom(roomId);
    this.lastMovementPhaseByRoom.delete(roomId);
    this.nextMovementBroadcastAtByRoom.delete(roomId);
    this.writeChains.delete(roomId);
  }

  private serializeRoom(room: ServerRoom): PersistedRoomSnapshot {
    const privateEvents: PersistedRoomSnapshot['privateEvents'] = [];
    for (const [playerId, list] of room.privateEvents.entries()) {
      for (const ev of list) {
        privateEvents.push({ playerId, event: ev });
      }
    }

    return {
      id: room.id,
      sessionId: room.sessionId,
      code: room.code,
      createdAt: room.createdAt,
      phase: room.phase,
      dayNumber: room.dayNumber,
      revision: room.revision,
      recoveryLockVersion: room.recoveryLockVersion,
      phaseStartedAt: room.phaseStartedAt,
      phaseDeadlineAt: room.phaseDeadlineAt,
      cameFromMorning: room.cameFromMorning,
      settings: room.settings,
      players: Array.from(room.players.values()).map((p) => ({ ...p })),
      displayTokenHashes: Array.from(room.displayTokenHashes),
      roles: Array.from(room.roles.values()).map((r) => ({
        ...r,
        ...(r.executionerTargetIds ? { executionerTargetIds: [...r.executionerTargetIds] } : {}),
        ...(r.executionerCompletedTargetIds
          ? { executionerCompletedTargetIds: [...r.executionerCompletedTargetIds] }
          : {}),
      })),
      pause: { ...room.pause },
      narrator: room.narrator,
      narratorHistory: [...room.narratorHistory],
      privateEvents,
      nightQueue: room.nightQueue.map((q) => ({ ...q })),
      nightQueueIndex: room.nightQueueIndex,
      nightStepDeadlineAt: room.nightStepDeadlineAt,
      nightActions: room.nightActions.map((a) => ({ ...a })),
      nightPulseCounter: room.nightPulseCounter,
      nightSilenceIds: Array.from(room.nightSilenceIds),
      lastNightSummaryClue: room.lastNightSummaryClue,
      votes: Array.from(room.votes.values()).map((v) => ({ ...v })),
      lastVoteSummary: room.lastVoteSummary
        ? {
            ...room.lastVoteSummary,
            ...(room.lastVoteSummary.candidateResults
              ? {
                  candidateResults: room.lastVoteSummary.candidateResults.map((c) => ({ ...c })),
                }
              : {}),
          }
        : undefined,
      independentWinners: room.independentWinners.map((w) => ({ ...w })),
      victory: room.victory ? { ...room.victory } : null,
      chat: {
        lobby: [...room.chat.lobby],
        public: [...room.chat.public],
        imposter: [...room.chat.imposter],
        ghost: [...room.chat.ghost],
      },
      idempotencyKeys: Array.from(room.idempotencyKeys).slice(-250),
      hostDisconnectedAt: room.hostDisconnectedAt,
      pendingAdvanceAfterSubmitTimer: room.pendingAdvanceAfterSubmitTimer ?? null,
      judgment: room.judgment ? { ...room.judgment } : null,
      ...(room.phase !== 'LOBBY' &&
      room.ghostEnteredPlayerIds &&
      room.ghostEnteredPlayerIds.size > 0
        ? {
            ghostRealmState: {
              matchId: room.ghostEnteredMatchId ?? room.matchId ?? 'm1',
              ghostPlayerIds: Array.from(room.ghostEnteredPlayerIds),
            },
          }
        : {}),
      ...(serializeGhostEvidenceState(room)
        ? { ghostEvidenceState: serializeGhostEvidenceState(room) }
        : {}),
      isQaBotMatch: Boolean(room.hasBotParticipants),
      botLanguage: normalizeBotLanguage(room.botLanguage),
    };
  }

  private hydrateRoom(snapshot: PersistedRoomSnapshot): ServerRoom {
    const players = new Map<string, ServerPlayer>();
    const usedNames = new Set<string>();
    // Hydrate humans first so a human's display name always takes precedence on any legacy collision
    for (const p of snapshot.players) {
      if (p.isBot) continue;
      if (players.has(p.id)) continue;
      usedNames.add(p.name.trim().toLowerCase());
      players.set(p.id, { ...p });
    }
    for (const p of snapshot.players) {
      if (!p.isBot) continue;
      if (players.has(p.id)) continue;
      const profile: BotProfile =
        p.botProfile === 'defensive' || p.botProfile === 'aggressive' || p.botProfile === 'random'
          ? p.botProfile
          : 'random';
      const difficulty: BotDifficulty = normalizeBotDifficulty(p.botDifficulty);
      const personality: BotPersonality = isValidBotPersonality(p.botPersonality)
        ? p.botPersonality
        : defaultPersonalityForProfile(profile);
      let safeName = p.name;
      if (!safeName.trim() || usedNames.has(safeName.trim().toLowerCase())) {
        safeName = pickNextBotName(usedNames);
      }
      usedNames.add(safeName.trim().toLowerCase());
      players.set(p.id, {
        ...p,
        name: safeName,
        isBot: true,
        isHost: false,
        isReady: true,
        isConnected: true,
        botProfile: profile,
        botDifficulty: difficulty,
        botPersonality: personality,
      });
    }
    const roles = new Map<string, AssignedRoleRecord>();
    for (const r of snapshot.roles) {
      roles.set(r.playerId, {
        ...r,
        ...(r.executionerTargetIds ? { executionerTargetIds: [...r.executionerTargetIds] } : {}),
        ...(r.executionerCompletedTargetIds
          ? { executionerCompletedTargetIds: [...r.executionerCompletedTargetIds] }
          : {}),
      });
    }
    const privateEvents = new Map<string, PrivateEvent[]>();
    for (const item of snapshot.privateEvents) {
      const list = privateEvents.get(item.playerId) ?? [];
      list.push(item.event);
      privateEvents.set(item.playerId, list);
    }
    const votes = new Map<string, VoteRecord>();
    for (const v of snapshot.votes) {
      votes.set(v.voterId, { ...v });
    }

    const nightQueue = snapshot.nightQueue.map((q) => ({ ...q }));
    const nightSkippedPromptIds = new Set(
      nightQueue.filter((q) => q.skipped).map((q) => q.promptId)
    );
    const skippedActionKeys = this.getSkippedNightActionKeys(nightQueue, nightSkippedPromptIds);
    const shouldNormalizeNightActions =
      snapshot.phase === 'NIGHT_ACTIONS' || snapshot.phase === 'NIGHT_RESOLUTION';
    const nightActions = snapshot.nightActions
      .filter((a) => {
        if (!shouldNormalizeNightActions || a.nightNumber !== snapshot.dayNumber) {
          return true;
        }
        return !a.skipped && !skippedActionKeys.has(`${a.actorId}:${a.actionType}`);
      })
      .map((a) => ({ ...a }));

    const defaultSettings = createDefaultSettings();
    const rawSettings = { ...((snapshot.settings ?? {}) as unknown as Record<string, unknown>) };
    delete rawSettings._ghost_realm_state;
    delete rawSettings._ghost_evidence_state;
    delete rawSettings.qa_bots;
    delete rawSettings.qa_bot_match;
    delete rawSettings.qa_bot_language;
    const hydratedSettings: RoomSettings = {
      ...defaultSettings,
      ...(rawSettings as Partial<RoomSettings>),
      gameMode: normalizeGameMode((rawSettings as Partial<RoomSettings>).gameMode),
    };

    let hydratedJudgment: JudgmentStateDTO | null = snapshot.judgment
      ? { ...snapshot.judgment }
      : null;
    if (!hydratedJudgment && snapshot.phase === 'EXECUTION' && hydratedSettings.gameMode === '3d') {
      const elimId = snapshot.lastVoteSummary?.eliminatedPlayerId ?? null;
      const totalMs = elimId ? VOTING_RESULTS_REVEAL_MS + EXILE_CINEMATIC_MS : VOTING_RESULTS_REVEAL_MS;
      const refNow =
        snapshot.pause.isPaused && snapshot.pause.pausedAt !== null
          ? snapshot.pause.pausedAt
          : null;
      const endAt =
        refNow !== null && snapshot.pause.pausedRemainingMs !== null
          ? refNow + Math.max(0, snapshot.pause.pausedRemainingMs)
          : (snapshot.phaseDeadlineAt ?? snapshot.phaseStartedAt + totalMs);
      const startAt = endAt - totalMs;
      const resultsEndedAt = startAt + VOTING_RESULTS_REVEAL_MS;
      const evalAt = refNow ?? Date.now();
      hydratedJudgment = {
        eventId: `judgment-${snapshot.sessionId}-d${snapshot.dayNumber}-${elimId ?? 'none'}`,
        stage: elimId && evalAt >= resultsEndedAt ? 'exile' : 'results',
        resultsStartedAt: startAt,
        resultsEndsAt: resultsEndedAt,
        exileStartsAt: elimId ? resultsEndedAt : null,
        exileEndsAt: elimId ? endAt : null,
        exileDurationMs: elimId ? EXILE_CINEMATIC_MS : 0,
        exilePlayerId: elimId,
      };
    }

    return {
      id: snapshot.id,
      sessionId: snapshot.sessionId,
      code: snapshot.code,
      createdAt: snapshot.createdAt,
      phase: snapshot.phase,
      dayNumber: snapshot.dayNumber,
      revision: snapshot.revision,
      recoveryLockVersion: snapshot.recoveryLockVersion,
      phaseStartedAt: snapshot.phaseStartedAt,
      phaseDeadlineAt: snapshot.phaseDeadlineAt,
      cameFromMorning: snapshot.cameFromMorning,
      settings: hydratedSettings,
      players,
      displayTokenHashes: new Set(snapshot.displayTokenHashes),
      roles,
      pause: { ...snapshot.pause },
      narrator: snapshot.narrator,
      narratorHistory: [...snapshot.narratorHistory],
      privateEvents,
      nightQueue,
      nightQueueIndex: snapshot.nightQueueIndex,
      nightStepDeadlineAt: snapshot.nightStepDeadlineAt,
      nightActions,
      nightPulseCounter: snapshot.nightPulseCounter,
      nightSilenceIds: new Set(snapshot.nightSilenceIds),
      lastNightSummaryClue: snapshot.lastNightSummaryClue,
      votes,
      lastVoteSummary: snapshot.lastVoteSummary
        ? {
            ...snapshot.lastVoteSummary,
            ...(snapshot.lastVoteSummary.candidateResults
              ? {
                  candidateResults: snapshot.lastVoteSummary.candidateResults.map((c) => ({ ...c })),
                }
              : {}),
          }
        : undefined,
      independentWinners: snapshot.independentWinners.map((w) => ({ ...w })),
      victory: snapshot.victory ? { ...snapshot.victory } : null,
      chat: {
        lobby: [...snapshot.chat.lobby],
        public: [...snapshot.chat.public],
        imposter: [...snapshot.chat.imposter],
        ghost: [...snapshot.chat.ghost],
      },
      idempotencyKeys: new Set(snapshot.idempotencyKeys),
      hostDisconnectedAt: snapshot.hostDisconnectedAt,
      pendingAdvanceAfterSubmitTimer: snapshot.pendingAdvanceAfterSubmitTimer,
      judgment: hydratedJudgment,
      ghostEnteredMatchId: snapshot.ghostRealmState?.matchId ?? 'm1',
      ghostEnteredPlayerIds: (() => {
        const set = new Set<string>(snapshot.ghostRealmState?.ghostPlayerIds ?? []);
        if (snapshot.phase !== 'LOBBY' && snapshot.phase !== 'GAME_OVER') {
          for (const p of players.values()) {
            if (!p.isAlive && !(snapshot.phase === 'EXECUTION' && hydratedJudgment?.exilePlayerId === p.id)) {
              set.add(p.id);
            }
          }
        }
        if (snapshot.phase === 'LOBBY') set.clear();
        return set;
      })(),
      hasBotParticipants: Boolean(snapshot.isQaBotMatch),
      botLanguage: normalizeBotLanguage(snapshot.botLanguage),
      nightSkippedPromptIds,
      ghostEvidence:
        snapshot.phase === 'LOBBY'
          ? null
          : hydrateGhostEvidenceState(snapshot.ghostEvidenceState),
    };
  }

  /**
   * Serializes writes per room so concurrent updates never overwrite newer state out-of-order.
   */
  public persistRoom(room: ServerRoom): void {
    if (!this.persistence) return;
    const repo = this.persistence;
    const snapshot = this.serializeRoom(room);
    const prev = this.writeChains.get(room.id) ?? Promise.resolve();
    const next = prev
      .then(async () => {
        await repo.saveRoomSnapshot(snapshot);
        this.lastPersistError = null;
      })
      .catch((err) => {
        const message = err instanceof Error ? err.message : String(err);
        this.lastPersistError = message;
        console.error(`[Persistence] Failed saving room ${room.code}:`, message);
      });
    this.writeChains.set(room.id, next);
  }

  /**
   * Persists a room snapshot synchronously inside the room's write chain and rejects
   * if persistence fails so callers can roll back in-memory state cleanly.
   */
  private async persistRoomStrict(room: ServerRoom): Promise<void> {
    if (!this.persistence) return;
    const repo = this.persistence;
    const snapshot = this.serializeRoom(room);
    const prev = this.writeChains.get(room.id) ?? Promise.resolve();
    let capturedError: unknown = null;
    const next = prev
      .catch(() => undefined)
      .then(async () => {
        try {
          await repo.saveRoomSnapshot(snapshot);
          this.lastPersistError = null;
        } catch (err) {
          capturedError = err;
          const message = err instanceof Error ? err.message : String(err);
          this.lastPersistError = message;
          console.error(`[Persistence] Strict save failed for room ${room.code}:`, message);
        }
      });
    this.writeChains.set(room.id, next);
    await next;
    if (capturedError) {
      throw capturedError;
    }
  }

  private async deleteLobbyPlayerStrict(room: ServerRoom, playerId: string): Promise<void> {
    if (!this.persistence) return;
    const repo = this.persistence;
    const prev = this.writeChains.get(room.id) ?? Promise.resolve();
    let capturedError: unknown = null;
    const next = prev
      .catch(() => undefined)
      .then(async () => {
        try {
          await repo.deleteLobbyPlayer(room.id, playerId);
          this.lastPersistError = null;
        } catch (err) {
          capturedError = err;
          const message = err instanceof Error ? err.message : String(err);
          this.lastPersistError = message;
          console.error(`[Persistence] Lobby player delete failed for room ${room.code}:`, message);
        }
      });
    this.writeChains.set(room.id, next);
    await next;
    if (capturedError) {
      throw capturedError;
    }
  }

  private broadcastRoom(room: ServerRoom): void {
    for (const listener of this.listeners) {
      listener(room);
    }
  }

  private clearBotSchedulesForRoom(roomId: string): void {
    const prefix = `${roomId}:`;
    for (const key of this.botSchedules.keys()) {
      if (key.startsWith(prefix)) {
        this.botSchedules.delete(key);
      }
    }
    this.botSocialStates.delete(roomId);
  }

  private cancelPendingBotSpeechForRoom(roomId: string): void {
    const social = this.botSocialStates.get(roomId);
    if (!social) return;
    for (const entry of social.bots.values()) {
      entry.pendingSpeak = null;
    }
  }

  public async flushPendingWrites(): Promise<void> {
    await Promise.allSettled(Array.from(this.writeChains.values()));
  }

  /**
   * Safely recovers all active (non-GAME_OVER) rooms on server startup.
   * - Preserves paused matches strictly frozen (never auto-advances!).
   * - Increments recoveryLockVersion to guard against duplicate recovery transitions.
   * - Resets stale sockets (`isConnected = false`) while keeping host ownership intact.
   */
  public async recoverFromPersistence(now = Date.now()): Promise<{
    recoveredRooms: number;
    pausedRooms: number;
    advancedRooms: number;
  }> {
    if (!this.persistence) {
      return { recoveredRooms: 0, pausedRooms: 0, advancedRooms: 0 };
    }

    const snapshots = await this.persistence.loadActiveRoomSnapshots();
    let recoveredRooms = 0;
    let pausedRooms = 0;
    let advancedRooms = 0;

    for (const snap of snapshots) {
      // Never duplicate an already-loaded room on repeated recovery calls
      if (this.roomsById.has(snap.id)) continue;

      const room = this.hydrateRoom(snap);
      room.recoveryLockVersion += 1;

      // Ensure human players wait for WebSocket reconnect while bots remain marked connected
      for (const p of room.players.values()) {
        if (p.isBot) {
          p.isHost = false;
          p.isConnected = true;
          p.disconnectedAt = null;
        } else {
          p.isConnected = false;
          p.disconnectedAt = p.disconnectedAt ?? now;
        }
      }

      this.roomsById.set(room.id, room);
      this.roomIdByCode.set(room.code, room.id);
      recoveredRooms += 1;

      if (room.pause.isPaused) {
        // HARD GUARANTEE: Paused matches never advance on recovery
        pausedRooms += 1;
        this.persistRoom(room);
        continue;
      }

      // If a non-paused room missed its deadline during downtime, perform at most ONE
      // clean idempotent transition (with a brief grace window on night actions to avoid
      // prematurely skipping an active player whose phone was reconnecting).
      const beforePhase = room.phase;
      const beforeNightIdx = room.nightQueueIndex;
      if (room.phase === 'NIGHT_ACTIONS' && room.nightStepDeadlineAt && room.nightStepDeadlineAt < now) {
        if (room.pendingAdvanceAfterSubmitTimer && room.pendingAdvanceAfterSubmitTimer <= now) {
          this.tickRoom(room, now, true);
        } else {
          // Legacy snapshot fallback: convert to shared grace window
          room.nightStepDeadlineAt = null;
          room.phaseDeadlineAt = now + 10_000;
        }
      } else if (room.phase === 'NIGHT_ACTIONS' && room.phaseDeadlineAt !== null && room.phaseDeadlineAt <= now) {
        // Give reconnecting players a fresh minimum shared grace window (10s) after a server restart
        room.nightStepDeadlineAt = null;
        room.phaseDeadlineAt = now + 10_000;
      } else if (room.phaseDeadlineAt && room.phaseDeadlineAt <= now) {
        this.tickRoom(room, now, true);
      } else if (
        room.phase === 'EXECUTION' &&
        room.settings.gameMode === '3d' &&
        room.judgment &&
        room.judgment.stage === 'results' &&
        room.judgment.exilePlayerId &&
        room.judgment.exileStartsAt !== null &&
        now >= room.judgment.exileStartsAt
      ) {
        room.judgment.stage = 'exile';
        advancedRooms += 1;
      }

      if (room.phase !== beforePhase || room.nightQueueIndex !== beforeNightIdx) {
        advancedRooms += 1;
      }
      this.persistRoom(room);
    }

    return { recoveredRooms, pausedRooms, advancedRooms };
  }

  private emit(room: ServerRoom): void {
    room.revision += 1;
    this.persistRoom(room);
    for (const listener of this.listeners) {
      listener(room);
    }
    // Ephemeral 3D-only phase transition check (never mutates ClientGameState or persistence)
    this.syncMovementPhase(room);
  }

  public getSchedulerState(): {
    gameplayActive: boolean;
    movementActive: boolean;
    trackedBroadcastRooms: number;
  } {
    return {
      gameplayActive: this.schedulerHandle !== null,
      movementActive: this.movementSchedulerHandle !== null,
      trackedBroadcastRooms: this.nextMovementBroadcastAtByRoom.size,
    };
  }

  public startScheduler(): void {
    if (!this.schedulerHandle) {
      this.schedulerHandle = setInterval(() => {
        this.tickGameplay(Date.now());
      }, 500);
    }
    if (!this.movementSchedulerHandle) {
      this.movementSchedulerHandle = setInterval(() => {
        this.tickMovement(Date.now());
      }, MOVEMENT_SIM_INTERVAL_MS);
    }
  }

  public stopScheduler(): void {
    if (this.schedulerHandle) {
      clearInterval(this.schedulerHandle);
      this.schedulerHandle = null;
    }
    if (this.movementSchedulerHandle) {
      clearInterval(this.movementSchedulerHandle);
      this.movementSchedulerHandle = null;
    }
  }

  private pushNarrator(room: ServerRoom, event: PublicNarratorEvent): void {
    room.narrator = event;
    room.narratorHistory.push(event);
    if (room.narratorHistory.length > 40) {
      room.narratorHistory.shift();
    }
  }

  private recordIdempotency(room: ServerRoom, key?: string): boolean {
    if (!key) return true;
    if (room.idempotencyKeys.has(key)) return false;
    room.idempotencyKeys.add(key);
    if (room.idempotencyKeys.size > 500) {
      const first = room.idempotencyKeys.values().next().value;
      if (first) room.idempotencyKeys.delete(first);
    }
    return true;
  }

  public getRoomByCode(codeRaw: string): ServerRoom | null {
    const code = codeRaw.trim().toUpperCase();
    const id = this.roomIdByCode.get(code);
    if (!id) return null;
    return this.roomsById.get(id) ?? null;
  }

  public getRoomById(id: string): ServerRoom | null {
    return this.roomsById.get(id) ?? null;
  }

  public authenticateToken(roomCodeOrId: string | undefined, rawToken: string | undefined): AuthSession | null {
    if (!rawToken || rawToken.length < 32) return null;
    const tokenHash = hashToken(rawToken);

    const searchRooms = roomCodeOrId
      ? [this.getRoomByCode(roomCodeOrId) ?? this.getRoomById(roomCodeOrId)].filter(
          (r): r is ServerRoom => r !== null
        )
      : Array.from(this.roomsById.values());

    for (const room of searchRooms) {
      for (const player of room.players.values()) {
        if (player.isBot) continue; // Bots have no usable client login/session tokens
        if (safeTokenEqual(player.tokenHash, tokenHash)) {
          return { room, player, isDisplayMode: false };
        }
      }
      for (const dispHash of room.displayTokenHashes) {
        if (safeTokenEqual(dispHash, tokenHash)) {
          return { room, player: null, isDisplayMode: true };
        }
      }
    }
    return null;
  }

  public createRoom(params: {
    hostName: string;
    hostAvatar: AvatarId;
    preset?: 6 | 8 | 10 | 12 | 15 | 20;
    minPlayers?: number;
    maxPlayers?: number;
    gameMode?: GameMode;
    now?: number;
  }): { room: ServerRoom; host: ServerPlayer; sessionToken: string } {
    const now = params.now ?? Date.now();
    let code = generateRoomCode().toUpperCase();
    let guard = 0;
    while (this.roomIdByCode.has(code) && guard < 20) {
      code = generateRoomCode().toUpperCase();
      guard += 1;
    }

    const roomId = crypto.randomUUID();
    const sessionId = crypto.randomUUID();
    const hostId = crypto.randomUUID();
    const sessionToken = generateToken();

    const host: ServerPlayer = {
      id: hostId,
      name: params.hostName.trim().slice(0, 24),
      avatar: params.hostAvatar,
      tokenHash: hashToken(sessionToken),
      isHost: true,
      isReady: true,
      isAlive: true,
      isConnected: true,
      seatIndex: 0,
      joinedAt: now,
      lastSeenAt: now,
    };

    const settings = createDefaultSettings(params.preset ?? 6, {
      minPlayers: params.minPlayers,
      maxPlayers: params.maxPlayers,
      gameMode: normalizeGameMode(params.gameMode),
    });
    const room: ServerRoom = {
      id: roomId,
      sessionId,
      matchId: this.nextId('match'),
      code,
      createdAt: now,
      phase: 'LOBBY',
      dayNumber: 0,
      revision: 1,
      recoveryLockVersion: 0,
      phaseStartedAt: now,
      phaseDeadlineAt: null,
      cameFromMorning: false,
      settings,
      players: new Map([[hostId, host]]),
      displayTokenHashes: new Set(),
      roles: new Map(),
      pause: createInitialPauseRecord(),
      narrator: buildLobbyNarration(this.nextId('nar'), code),
      narratorHistory: [],
      privateEvents: new Map(),
      nightQueue: [],
      nightQueueIndex: 0,
      nightStepDeadlineAt: null,
      nightActions: [],
      nightPulseCounter: 0,
      nightSilenceIds: new Set(),
      lastNightSummaryClue: 'The gathering has only just begun.',
      votes: new Map(),
      independentWinners: [],
      victory: null,
      chat: { lobby: [], public: [], imposter: [], ghost: [] },
      idempotencyKeys: new Set(),
      hostDisconnectedAt: null,
      pendingAdvanceAfterSubmitTimer: null,
      judgment: null,
      ghostEnteredMatchId: 'm1',
      ghostEnteredPlayerIds: new Set(),
      botLanguage: DEFAULT_BOT_LANGUAGE,
    };
    room.narratorHistory.push(room.narrator);

    this.roomsById.set(roomId, room);
    this.roomIdByCode.set(code, roomId);
    this.persistRoom(room);
    return { room, host, sessionToken };
  }

  public joinDisplay(roomCode: string): { ok: true; room: ServerRoom; displayToken: string } | { ok: false; status: number; error: string } {
    const room = this.getRoomByCode(roomCode);
    if (!room) return { ok: false, status: 404, error: 'Room not found.' };
    const displayToken = generateToken();
    room.displayTokenHashes.add(hashToken(displayToken));
    this.persistRoom(room);
    return { ok: true, room, displayToken };
  }

  public joinRoom(params: {
    roomCode: string;
    name: string;
    avatar: AvatarId;
    now?: number;
  }): { ok: true; room: ServerRoom; player: ServerPlayer; sessionToken: string } | { ok: false; status: number; error: string } {
    const now = params.now ?? Date.now();
    const room = this.getRoomByCode(params.roomCode);
    if (!room) {
      return { ok: false, status: 404, error: 'Room not found. Check the 6-character code.' };
    }

    if (room.phase !== 'LOBBY' && !room.settings.allowLateJoin) {
      return { ok: false, status: 403, error: 'This match is already in progress.' };
    }

    if (room.players.size >= room.settings.maxPlayers) {
      return { ok: false, status: 409, error: `This room is full (${room.settings.maxPlayers} players max).` };
    }

    const cleanName = params.name.trim().slice(0, 24);
    if (!cleanName) {
      return { ok: false, status: 400, error: 'Please enter a display name.' };
    }

    // Prevent duplicate display names inside the same room (case-insensitive)
    for (const p of room.players.values()) {
      if (p.name.toLowerCase() === cleanName.toLowerCase()) {
        return { ok: false, status: 409, error: 'That name is already taken in this room.' };
      }
    }

    // Assign lowest free seat index atomically
    const usedSeats = new Set(Array.from(room.players.values()).map((p) => p.seatIndex));
    let seatIndex = 0;
    while (usedSeats.has(seatIndex)) seatIndex += 1;

    const playerId = crypto.randomUUID();
    const sessionToken = generateToken();
    const player: ServerPlayer = {
      id: playerId,
      name: cleanName,
      avatar: params.avatar,
      tokenHash: hashToken(sessionToken),
      isHost: false,
      isReady: false,
      isAlive: true,
      isConnected: true,
      seatIndex,
      joinedAt: now,
      lastSeenAt: now,
    };

    room.players.set(playerId, player);
    room.chat.lobby.push({
      id: this.nextId('msg'),
      channel: 'lobby',
      senderId: 'system',
      senderName: 'Room',
      senderAvatar: 'seal',
      body: `${player.name} joined the gathering.`,
      timestamp: now,
      isSystem: true,
    });

    this.emit(room);
    return { ok: true, room, player, sessionToken };
  }

  public setReady(
    session: AuthSession,
    ready: boolean,
    now = Date.now()
  ): { ok: true } | { ok: false; status: number; error: string } {
    if (!session.player) return { ok: false, status: 403, error: 'Display mode cannot mark ready.' };
    const room = session.room;
    if (room.phase === 'LOBBY') {
      session.player.isReady = Boolean(ready);
      this.emit(room);
      return { ok: true };
    }
    if (room.phase === 'ROLE_BRIEFING') {
      if (room.pause.isPaused) {
        return { ok: false, status: 409, error: 'The match is paused.' };
      }
      if (!session.player.isAlive) {
        return { ok: false, status: 403, error: 'Only eligible living players can confirm briefing readiness.' };
      }
      // Strictly self-only readiness; hosts cannot mark other humans ready.
      session.player.isReady = true;
      if (this.areAllBriefingPlayersReady(room)) {
        this.enterNightIntro(room, now);
      } else {
        this.emit(room);
      }
      return { ok: true };
    }
    return { ok: false, status: 400, error: 'Ready status can only change in the lobby or role briefing.' };
  }

  private areAllBriefingPlayersReady(room: ServerRoom): boolean {
    for (const p of room.players.values()) {
      if (!p.isAlive) continue;
      if (p.isBot) continue; // Bots are automatically ready
      if (!p.isReady) return false;
    }
    return true;
  }

  public updateSettings(
    session: AuthSession,
    patch: Partial<RoomSettings>
  ): { ok: true } | { ok: false; status: number; error: string } {
    if (!session.player?.isHost) {
      return { ok: false, status: 403, error: 'Only the host can change room settings.' };
    }
    const room = session.room;
    if (room.phase !== 'LOBBY') {
      return { ok: false, status: 400, error: 'Settings can only be updated in the lobby.' };
    }

    const lockedGameMode = normalizeGameMode(room.settings?.gameMode);
    const next: RoomSettings = { ...room.settings, gameMode: lockedGameMode };
    if (patch.preset && ROLE_PRESETS[patch.preset]) {
      next.preset = patch.preset;
    }

    if (patch.minPlayers !== undefined) {
      if (
        typeof patch.minPlayers !== 'number' ||
        !Number.isInteger(patch.minPlayers) ||
        patch.minPlayers < SUPPORTED_MIN_PLAYERS ||
        patch.minPlayers > SUPPORTED_MAX_PLAYERS
      ) {
        return {
          ok: false,
          status: 400,
          error: `Minimum players must be between ${SUPPORTED_MIN_PLAYERS} and ${SUPPORTED_MAX_PLAYERS}.`,
        };
      }
      next.minPlayers = patch.minPlayers;
    }

    if (patch.maxPlayers !== undefined) {
      if (
        typeof patch.maxPlayers !== 'number' ||
        !Number.isInteger(patch.maxPlayers) ||
        patch.maxPlayers < SUPPORTED_MIN_PLAYERS ||
        patch.maxPlayers > SUPPORTED_MAX_PLAYERS
      ) {
        return {
          ok: false,
          status: 400,
          error: `Maximum players must be between ${SUPPORTED_MIN_PLAYERS} and ${SUPPORTED_MAX_PLAYERS}.`,
        };
      }
      next.maxPlayers = patch.maxPlayers;
    }

    if (next.minPlayers > next.maxPlayers) {
      return {
        ok: false,
        status: 400,
        error: 'Minimum players cannot exceed maximum players.',
      };
    }

    if (next.maxPlayers < room.players.size) {
      return {
        ok: false,
        status: 400,
        error: `Maximum players cannot be lower than the ${room.players.size} players currently in the lobby.`,
      };
    }

    // Keep server-side role composition synchronized with the auto-balancing rules (ignore client-authored secret role counts)
    const previewCount = Math.max(next.minPlayers, Math.min(next.maxPlayers, room.players.size));
    const balancedPreview = getBalancedRoleCounts(previewCount);
    next.roleCounts = balancedPreview;
    next.enabledRoles = Object.keys(balancedPreview) as RoleId[];

    const clamp = (val: number | undefined, min: number, max: number, fallback: number) =>
      typeof val === 'number' && Number.isFinite(val)
        ? Math.max(min, Math.min(max, Math.round(val)))
        : fallback;

    next.discussionDurationSec = clamp(patch.discussionDurationSec, 30, 600, next.discussionDurationSec);
    next.votingDurationSec = clamp(patch.votingDurationSec, 20, 300, next.votingDurationSec);
    next.nightActionDurationSec = clamp(patch.nightActionDurationSec, 15, 120, next.nightActionDurationSec);
    next.morningDurationSec = clamp(patch.morningDurationSec, 6, 45, next.morningDurationSec);
    next.executionDurationSec = clamp(patch.executionDurationSec, 6, 45, next.executionDurationSec);
    next.roleRevealDurationSec = clamp(patch.roleRevealDurationSec, 10, 60, next.roleRevealDurationSec);
    next.nightIntroDurationSec = clamp(patch.nightIntroDurationSec, 5, 30, next.nightIntroDurationSec);

    if (patch.narratorTextSpeed && ['slow', 'normal', 'instant'].includes(patch.narratorTextSpeed)) {
      next.narratorTextSpeed = patch.narratorTextSpeed;
    }
    if (typeof patch.revealRoleOnElimination === 'boolean') {
      next.revealRoleOnElimination = patch.revealRoleOnElimination;
    }
    if (typeof patch.tieEliminatesNobody === 'boolean') {
      // Approved tie rule: ties never eliminate a random or arbitrary player.
      next.tieEliminatesNobody = true;
    }
    if (typeof patch.imposterChatEnabled === 'boolean') {
      next.imposterChatEnabled = patch.imposterChatEnabled;
    }
    if (typeof patch.allowInstinctCards === 'boolean') {
      next.allowInstinctCards = patch.allowInstinctCards;
    }
    if (typeof patch.audioEnabled === 'boolean') next.audioEnabled = patch.audioEnabled;
    if (typeof patch.soundEffectsEnabled === 'boolean') {
      next.soundEffectsEnabled = patch.soundEffectsEnabled;
    }
    if (typeof patch.captionsEnabled === 'boolean') next.captionsEnabled = patch.captionsEnabled;

    // Room mode is immutable post-creation (never overwritten by settings patches)
    next.gameMode = lockedGameMode;
    room.settings = next;
    this.emit(room);
    return { ok: true };
  }

  public transferHost(
    session: AuthSession,
    targetPlayerId: string
  ): { ok: true } | { ok: false; status: number; error: string } {
    if (!session.player?.isHost) {
      return { ok: false, status: 403, error: 'Only the host can transfer ownership.' };
    }
    const target = session.room.players.get(targetPlayerId);
    if (!target) return { ok: false, status: 404, error: 'Player not found.' };
    if (target.isBot) {
      return { ok: false, status: 400, error: 'Host ownership cannot be transferred to a bot player.' };
    }
    if (target.id === session.player.id) return { ok: true };

    for (const p of session.room.players.values()) {
      p.isHost = p.id === target.id;
    }
    session.room.hostDisconnectedAt = target.isConnected ? null : Date.now();
    this.emit(session.room);
    return { ok: true };
  }

  /** Safe read-only server configuration interface for Stage 6C conversational engine */
  public getRoomBotConfig(room: ServerRoom): HostBotConfigView {
    const bots: Record<string, HostBotGuestConfig> = {};
    for (const p of room.players.values()) {
      if (!p.isBot) continue;
      const profile: BotProfile =
        p.botProfile === 'defensive' || p.botProfile === 'aggressive' || p.botProfile === 'random'
          ? p.botProfile
          : 'random';
      const difficulty: BotDifficulty = normalizeBotDifficulty(p.botDifficulty);
      const personality: BotPersonality = isValidBotPersonality(p.botPersonality)
        ? p.botPersonality
        : defaultPersonalityForProfile(profile);
      bots[p.id] = {
        playerId: p.id,
        difficulty,
        personality,
        profile,
      };
    }
    return {
      language: normalizeBotLanguage(room.botLanguage),
      bots,
    };
  }

  private getNextBotName(room: ServerRoom): string {
    const existingNames = Array.from(room.players.values()).map((p) => p.name);
    return pickNextBotName(existingNames);
  }

  private isValidBotProfile(value: unknown): value is BotProfile {
    return value === 'random' || value === 'defensive' || value === 'aggressive';
  }

  private resolveRequestedBotConfig(params: {
    profile?: BotProfile;
    difficulty?: BotDifficulty;
    personality?: BotPersonality;
  }): { ok: true; profile: BotProfile; difficulty: BotDifficulty; personality: BotPersonality } | { ok: false; status: number; error: string } {
    if (params.profile !== undefined && !this.isValidBotProfile(params.profile)) {
      return { ok: false, status: 400, error: 'Invalid bot profile.' };
    }
    if (params.difficulty !== undefined && !isValidBotDifficulty(params.difficulty)) {
      return { ok: false, status: 400, error: 'Invalid bot difficulty.' };
    }
    if (params.personality !== undefined && !isValidBotPersonality(params.personality)) {
      return { ok: false, status: 400, error: 'Invalid bot personality.' };
    }
    const difficulty = params.difficulty ?? DEFAULT_BOT_DIFFICULTY;
    const personality = params.personality ?? defaultPersonalityForProfile(params.profile ?? 'random');
    const profile = params.profile ?? deriveProfileFromPersonality(personality);
    return { ok: true, profile, difficulty, personality };
  }

  private createBotPlayer(
    room: ServerRoom,
    config: { profile: BotProfile; difficulty: BotDifficulty; personality: BotPersonality },
    now: number,
    seedOverride?: number
  ): ServerPlayer {
    const usedSeats = new Set(Array.from(room.players.values()).map((p) => p.seatIndex));
    let seatIndex = 0;
    while (usedSeats.has(seatIndex)) seatIndex += 1;

    const avatars: AvatarId[] = ['pocketwatch', 'spectacles', 'compass', 'owl', 'key', 'chess', 'lantern', 'seal'];
    const seed =
      typeof seedOverride === 'number' && Number.isFinite(seedOverride)
        ? seedOverride | 0
        : crypto.randomInt(1, 0x7fffffff);

    let botId = crypto.randomUUID();
    while (room.players.has(botId)) {
      botId = crypto.randomUUID();
    }

    return {
      id: botId,
      name: this.getNextBotName(room),
      avatar: avatars[seatIndex % avatars.length],
      // Unrecoverable random hash — never issued to any client and rejected by authenticateToken
      tokenHash: hashToken(crypto.randomBytes(48).toString('hex')),
      isHost: false,
      isReady: true,
      isAlive: true,
      isConnected: true,
      seatIndex,
      joinedAt: now,
      lastSeenAt: now,
      isBot: true,
      botProfile: config.profile,
      botDifficulty: config.difficulty,
      botPersonality: config.personality,
      botSeed: seed,
      botRngState: seed,
    };
  }

  public async addBots(
    session: AuthSession,
    params: {
      profile?: BotProfile;
      difficulty?: BotDifficulty;
      personality?: BotPersonality;
      count?: number;
      seeds?: number[];
      now?: number;
    }
  ): Promise<{ ok: true; addedBotIds: string[] } | { ok: false; status: number; error: string }> {
    if (!session.player || session.isDisplayMode || session.player.isBot || !session.player.isHost) {
      return { ok: false, status: 403, error: 'Only the human room host can manage bot players.' };
    }
    const room = session.room;
    if (room.phase !== 'LOBBY') {
      return { ok: false, status: 400, error: 'Bot players can only be added in the lobby.' };
    }
    const resolved = this.resolveRequestedBotConfig(params);
    if (!resolved.ok) return resolved;

    const count = Math.max(1, Math.min(20, Math.floor(params.count ?? 1)));
    if (room.players.size + count > room.settings.maxPlayers) {
      return {
        ok: false,
        status: 409,
        error: `Cannot add ${count} bot(s): room capacity is ${room.settings.maxPlayers}.`,
      };
    }

    const now = params.now ?? Date.now();
    const prevRevision = room.revision;
    const added: ServerPlayer[] = [];
    for (let i = 0; i < count; i++) {
      const bot = this.createBotPlayer(room, resolved, now + i, params.seeds?.[i]);
      if (room.players.has(bot.id)) continue;
      room.players.set(bot.id, bot);
      added.push(bot);
    }
    room.revision += 1;

    try {
      await this.persistRoomStrict(room);
    } catch {
      for (const bot of added) {
        room.players.delete(bot.id);
        this.botSchedules.delete(`${room.id}:${bot.id}`);
        this.botSocialStates.get(room.id)?.bots.delete(bot.id);
      }
      room.revision = prevRevision;
      return { ok: false, status: 500, error: 'Unable to save bot players right now. Please try again.' };
    }

    this.broadcastRoom(room);
    return { ok: true, addedBotIds: added.map((b) => b.id) };
  }

  public async fillBotsToMin(
    session: AuthSession,
    params: {
      profile?: BotProfile;
      difficulty?: BotDifficulty;
      personality?: BotPersonality;
      now?: number;
    } = {}
  ): Promise<{ ok: true; addedBotIds: string[] } | { ok: false; status: number; error: string }> {
    if (!session.player || session.isDisplayMode || session.player.isBot || !session.player.isHost) {
      return { ok: false, status: 403, error: 'Only the human room host can manage bot players.' };
    }
    const room = session.room;
    if (room.phase !== 'LOBBY') {
      return { ok: false, status: 400, error: 'Bot players can only be added in the lobby.' };
    }
    const targetCount = Math.min(room.settings.minPlayers, room.settings.maxPlayers);
    const needed = targetCount - room.players.size;
    if (needed <= 0) {
      return { ok: true, addedBotIds: [] };
    }
    return this.addBots(session, {
      profile: params.profile,
      difficulty: params.difficulty,
      personality: params.personality,
      count: needed,
      now: params.now,
    });
  }

  public async updateBotConfig(
    session: AuthSession,
    targetPlayerId: string,
    patch: { profile?: BotProfile; difficulty?: BotDifficulty; personality?: BotPersonality }
  ): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
    if (!session.player || session.isDisplayMode || session.player.isBot || !session.player.isHost) {
      return { ok: false, status: 403, error: 'Only the human room host can manage bot players.' };
    }
    const room = session.room;
    if (room.phase !== 'LOBBY') {
      return { ok: false, status: 400, error: 'Bot settings can only be changed in the lobby.' };
    }
    const target = room.players.get(targetPlayerId);
    if (!target) return { ok: false, status: 404, error: 'Bot player not found.' };
    if (!target.isBot) return { ok: false, status: 400, error: 'Selected player is not a bot.' };

    if (patch.profile !== undefined && !this.isValidBotProfile(patch.profile)) {
      return { ok: false, status: 400, error: 'Invalid bot profile.' };
    }
    if (patch.difficulty !== undefined && !isValidBotDifficulty(patch.difficulty)) {
      return { ok: false, status: 400, error: 'Invalid bot difficulty.' };
    }
    if (patch.personality !== undefined && !isValidBotPersonality(patch.personality)) {
      return { ok: false, status: 400, error: 'Invalid bot personality.' };
    }
    if (patch.profile === undefined && patch.difficulty === undefined && patch.personality === undefined) {
      return { ok: false, status: 400, error: 'No bot configuration changes provided.' };
    }

    const prevProfile = target.botProfile;
    const prevDifficulty = target.botDifficulty;
    const prevPersonality = target.botPersonality;
    const prevRevision = room.revision;

    if (patch.difficulty !== undefined) {
      target.botDifficulty = patch.difficulty;
    } else if (!isValidBotDifficulty(target.botDifficulty)) {
      target.botDifficulty = DEFAULT_BOT_DIFFICULTY;
    }

    if (patch.personality !== undefined) {
      target.botPersonality = patch.personality;
      target.botProfile = patch.profile ?? deriveProfileFromPersonality(patch.personality);
    } else if (patch.profile !== undefined) {
      target.botProfile = patch.profile;
      target.botPersonality = defaultPersonalityForProfile(patch.profile);
    } else if (!isValidBotPersonality(target.botPersonality)) {
      target.botPersonality = defaultPersonalityForProfile(target.botProfile ?? 'random');
    }

    room.revision += 1;

    try {
      await this.persistRoomStrict(room);
    } catch {
      target.botProfile = prevProfile;
      target.botDifficulty = prevDifficulty;
      target.botPersonality = prevPersonality;
      room.revision = prevRevision;
      return { ok: false, status: 500, error: 'Unable to update bot settings right now. Please try again.' };
    }

    this.broadcastRoom(room);
    return { ok: true };
  }

  public async updateBotProfile(
    session: AuthSession,
    targetPlayerId: string,
    profile: BotProfile
  ): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
    return this.updateBotConfig(session, targetPlayerId, { profile });
  }

  public async updateBotLanguage(
    session: AuthSession,
    language: BotLanguage
  ): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
    if (!session.player || session.isDisplayMode || session.player.isBot || !session.player.isHost) {
      return { ok: false, status: 403, error: 'Only the human room host can manage bot players.' };
    }
    const room = session.room;
    if (room.phase !== 'LOBBY') {
      return { ok: false, status: 400, error: 'Bot language can only be changed in the lobby.' };
    }
    if (!isValidBotLanguage(language)) {
      return { ok: false, status: 400, error: 'Invalid bot language preference.' };
    }

    const prevLanguage = room.botLanguage;
    const prevRevision = room.revision;
    room.botLanguage = language;
    room.revision += 1;

    try {
      await this.persistRoomStrict(room);
    } catch {
      room.botLanguage = prevLanguage;
      room.revision = prevRevision;
      return { ok: false, status: 500, error: 'Unable to update bot language right now. Please try again.' };
    }

    this.broadcastRoom(room);
    return { ok: true };
  }

  public async removeBot(
    session: AuthSession,
    targetPlayerId: string
  ): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
    if (!session.player || session.isDisplayMode || session.player.isBot || !session.player.isHost) {
      return { ok: false, status: 403, error: 'Only the human room host can manage bot players.' };
    }
    const room = session.room;
    if (room.phase !== 'LOBBY') {
      return { ok: false, status: 400, error: 'Bot players can only be removed in the lobby.' };
    }
    const target = room.players.get(targetPlayerId);
    if (!target) return { ok: false, status: 404, error: 'Bot player not found.' };
    if (!target.isBot) return { ok: false, status: 400, error: 'Only bot players can be removed.' };

    const prevRevision = room.revision;
    const targetSnapshot: ServerPlayer = { ...target };
    room.players.delete(targetPlayerId);
    room.revision += 1;

    // Step 1: Delete the operational seat row in room_players first.
    // If deletion fails, nothing in the DB changed; restore memory cleanly.
    // Ordering delete-before-metadata ensures that even if both Step 2 and
    // compensating recovery fail, recovery ignores orphaned qa_bots metadata
    // and can NEVER resurrect a deleted bot as a human player.
    try {
      await this.deleteLobbyPlayerStrict(room, targetPlayerId);
    } catch {
      room.players.set(targetSnapshot.id, targetSnapshot);
      room.revision = prevRevision;
      return {
        ok: false,
        status: 500,
        error: 'Unable to remove bot player right now. Please try again.',
      };
    }

    // Step 2: Persist updated rooms.settings.qa_bots without the removed bot.
    try {
      await this.persistRoomStrict(room);
    } catch {
      // Step 2 failed after room_players deletion committed.
      // Execute compensating recovery to restore BOTH room_players (upserted on id)
      // AND rooms.settings.qa_bots with exact bot metadata (profile, seed, rngState).
      room.players.set(targetSnapshot.id, targetSnapshot);
      room.revision = prevRevision;
      try {
        await this.persistRoomStrict(room);
        return {
          ok: false,
          status: 500,
          error: 'Unable to remove bot player right now. The bot was restored.',
        };
      } catch (compErr) {
        // Compensating recovery ALSO failed: room_players delete already committed in DB.
        // Align memory/UI with the committed deletion (never leave a phantom bot claiming
        // to exist in DB), retain lastPersistError, log critically, and return 500.
        // On server recovery, orphaned qa_bots entries without a room_players row are
        // ignored and scrubbed during recovery persistence.
        const msg = compErr instanceof Error ? compErr.message : String(compErr);
        this.lastPersistError = msg;
        console.error(
          `[Persistence] CRITICAL: compensating restore failed for bot ${targetSnapshot.id} in room ${room.code}:`,
          msg
        );
        room.players.delete(targetPlayerId);
        room.revision = prevRevision + 1;
        this.botSchedules.delete(`${room.id}:${targetPlayerId}`);
        this.botSocialStates.get(room.id)?.bots.delete(targetPlayerId);
        this.movementManager.removeBot(room.id, targetPlayerId);
        this.broadcastRoom(room);
        return {
          ok: false,
          status: 500,
          error: 'Bot removal could not be fully confirmed. Please refresh the lobby to verify the roster.',
        };
      }
    }

    this.botSchedules.delete(`${room.id}:${targetPlayerId}`);
    this.botSocialStates.get(room.id)?.bots.delete(targetPlayerId);
    this.movementManager.removeBot(room.id, targetPlayerId);
    this.broadcastRoom(room);
    return { ok: true };
  }

  /**
   * Updates live socket connectivity without prematurely transferring host ownership.
   * Backgrounding a browser tab or suffering a transient network drop starts a grace timer
   * instead of immediately migrating host away from the returning owner.
   */
  public markConnection(session: AuthSession, connected: boolean, now = Date.now()): void {
    if (!session.player) return;
    const room = session.room;
    const prevConnected = session.player.isConnected;
    const prevHostDisconnectedAt = room.hostDisconnectedAt;

    session.player.isConnected = connected;
    session.player.lastSeenAt = now;

    if (!connected) {
      // Preserve earliest disconnect timestamp so repeated close events never extend grace indefinitely
      session.player.disconnectedAt = session.player.disconnectedAt ?? now;
      if (session.player.isHost) {
        room.hostDisconnectedAt = room.hostDisconnectedAt ?? now;
      }
    } else {
      session.player.disconnectedAt = null;
      if (session.player.isHost) {
        // Host returned before grace expiry — clear timer and retain ownership
        room.hostDisconnectedAt = null;
      }
    }

    const changed =
      prevConnected !== connected || prevHostDisconnectedAt !== room.hostDisconnectedAt;
    if (changed) {
      this.emit(room);
    }
  }

  /**
   * Explicit user-initiated room departure (button press).
   * Unlike tab backgrounding or transient WS drops, an explicit host departure
   * immediately elects a new connected host deterministically.
   */
  public leaveRoom(
    session: AuthSession,
    now = Date.now()
  ): { ok: true; migratedToHostId: string | null } {
    if (!session.player) return { ok: true, migratedToHostId: null };
    const room = session.room;
    session.player.isConnected = false;
    session.player.lastSeenAt = now;
    session.player.disconnectedAt = session.player.disconnectedAt ?? now;

    let migratedToHostId: string | null = null;
    if (session.player.isHost) {
      const nextHost = this.migrateHostDeterministically(room, session.player.id);
      if (nextHost) {
        migratedToHostId = nextHost.id;
      } else {
        room.hostDisconnectedAt = room.hostDisconnectedAt ?? now;
      }
    }

    this.emit(room);
    return { ok: true, migratedToHostId };
  }

  private checkHostGraceExpiry(room: ServerRoom, now: number): boolean {
    // Defense-in-depth: strip host flag from any bot unconditionally
    let strippedBotHost = false;
    for (const p of room.players.values()) {
      if (p.isBot && p.isHost) {
        p.isHost = false;
        strippedBotHost = true;
      }
    }

    const hosts = Array.from(room.players.values()).filter((p) => p.isHost && !p.isBot);

    // Defensive invariant repair: strictly one human host whenever human players exist
    if (hosts.length > 1) {
      const keep =
        hosts
          .slice()
          .sort((a, b) => {
            if (a.isConnected !== b.isConnected) return a.isConnected ? -1 : 1;
            if (a.isAlive !== b.isAlive) return a.isAlive ? -1 : 1;
            return a.joinedAt - b.joinedAt;
          })[0] ?? hosts[0];
      for (const p of room.players.values()) {
        p.isHost = p.id === keep.id;
      }
      room.hostDisconnectedAt = keep.isConnected ? null : room.hostDisconnectedAt ?? now;
      this.emit(room);
      return true;
    }

    if (strippedBotHost) {
      const elected = hosts[0] ?? this.migrateHostDeterministically(room, '');
      if (elected) {
        this.emit(room);
        return true;
      }
      this.emit(room);
      return true;
    }

    const host = hosts[0] ?? null;
    if (!host) {
      const elected = this.migrateHostDeterministically(room, '');
      if (elected) {
        this.emit(room);
        return true;
      }
      return false;
    }

    if (host.isConnected) {
      if (room.hostDisconnectedAt !== null) {
        room.hostDisconnectedAt = null;
        this.emit(room);
        return true;
      }
      return false;
    }

    if (room.hostDisconnectedAt === null) {
      return false;
    }

    if (now - room.hostDisconnectedAt < this.hostDisconnectGraceMs) {
      return false;
    }

    const migrated = this.migrateHostDeterministically(room, host.id);
    if (migrated) {
      this.emit(room);
      return true;
    }
    return false;
  }

  private migrateHostDeterministically(room: ServerRoom, departingHostId: string): ServerPlayer | null {
    const candidates = Array.from(room.players.values())
      .filter((p) => !p.isBot && p.id !== departingHostId && p.isConnected)
      .sort((a, b) => {
        if (a.isAlive !== b.isAlive) return a.isAlive ? -1 : 1;
        return a.joinedAt - b.joinedAt;
      });
    if (candidates.length === 0) return null;

    const nextHost = candidates[0];
    for (const p of room.players.values()) {
      p.isHost = p.id === nextHost.id;
    }
    room.hostDisconnectedAt = null;
    return nextHost;
  }

  public startMatch(
    session: AuthSession,
    now = Date.now()
  ): { ok: true } | { ok: false; status: number; error: string } {
    if (!session.player?.isHost) {
      return { ok: false, status: 403, error: 'Only the host can start the match.' };
    }
    const room = session.room;
    if (room.phase !== 'LOBBY') {
      return { ok: false, status: 400, error: 'A match is already active.' };
    }

    const playerCount = room.players.size;
    if (playerCount < SUPPORTED_MIN_PLAYERS || playerCount > SUPPORTED_MAX_PLAYERS) {
      return {
        ok: false,
        status: 400,
        error: `Supported match size is ${SUPPORTED_MIN_PLAYERS} to ${SUPPORTED_MAX_PLAYERS} players (currently ${playerCount}).`,
      };
    }
    if (playerCount < room.settings.minPlayers) {
      return {
        ok: false,
        status: 400,
        error: `At least ${room.settings.minPlayers} players are required to begin (currently ${playerCount}).`,
      };
    }
    if (playerCount > room.settings.maxPlayers) {
      return {
        ok: false,
        status: 400,
        error: `This room allows at most ${room.settings.maxPlayers} players (currently ${playerCount}).`,
      };
    }

    // Server-authoritative auto-balancing strictly from the actual eligible roster present right now (host + humans + bots)
    const balancedCounts = getBalancedRoleCounts(playerCount);
    const check = validateRoleSetup(playerCount, balancedCounts);
    if (!check.valid) {
      return { ok: false, status: 400, error: check.errors[0] };
    }
    room.settings = {
      ...room.settings,
      roleCounts: balancedCounts,
      enabledRoles: Object.keys(balancedCounts) as RoleId[],
    };

    // Permanently latch QA bot match status for this room/session once any match starts with bots
    if (Array.from(room.players.values()).some((p) => p.isBot)) {
      room.hasBotParticipants = true;
    }
    this.clearBotSchedulesForRoom(room.id);

    // Reset match state cleanly (humans start unready for ROLE_BRIEFING; bots auto-ready)
    for (const p of room.players.values()) {
      p.isAlive = true;
      p.isReady = Boolean(p.isBot);
      p.revealedRole = undefined;
      p.revealedFaction = undefined;
      p.eliminationReason = undefined;
      p.eliminatedDay = undefined;
      p.disconnectedAt = p.isConnected || p.isBot ? null : p.disconnectedAt ?? now;
    }

    const playerIds = Array.from(room.players.keys());
    room.roles = distributeRoles({
      playerIds,
      preferredCounts: balancedCounts,
      allowInstinctCards: room.settings.allowInstinctCards,
      rng: secureRandomFloat,
    });
    room.privateEvents = new Map();
    room.nightActions = [];
    room.nightQueue = [];
    room.nightQueueIndex = 0;
    room.nightStepDeadlineAt = null;
    room.nightSkippedPromptIds = new Set();
    room.nightSilenceIds = new Set();
    room.lastNightSummaryClue = 'The previous night passed without incident.';
    room.votes = new Map();
    room.abandonedVoterIds = new Set();
    room.lastVoteSummary = undefined;
    room.judgment = null;
    room.independentWinners = [];
    room.victory = null;
    room.pause = createInitialPauseRecord();
    room.chat.public = [];
    room.chat.imposter = [];
    room.chat.ghost = [];
    room.dayNumber = 1;
    room.cameFromMorning = false;
    room.matchId = this.nextId('match');
    room.ghostEnteredMatchId = room.matchId;
    room.ghostEnteredPlayerIds = new Set();
    room.ghostEvidence = null;
    this.movementManager.resetMatchBedrooms(room.id, room.matchId);

    assertTransition(room.phase, 'ROLE_ASSIGNMENT');
    room.phase = 'ROLE_ASSIGNMENT';
    room.phaseStartedAt = now;
    room.phaseDeadlineAt = now + room.settings.roleRevealDurationSec * 1000;
    this.pushNarrator(room, buildRoleAssignmentNarration(this.nextId('nar')));
    this.emit(room);
    return { ok: true };
  }

  public restartToLobby(
    session: AuthSession,
    now = Date.now()
  ): { ok: true } | { ok: false; status: number; error: string } {
    if (!session.player?.isHost) {
      return { ok: false, status: 403, error: 'Only the host can return to the lobby.' };
    }
    const room = session.room;
    room.phase = 'LOBBY';
    room.dayNumber = 0;
    room.phaseStartedAt = now;
    room.phaseDeadlineAt = null;
    room.pause = createInitialPauseRecord();
    room.roles = new Map();
    room.privateEvents = new Map();
    room.nightActions = [];
    room.nightQueue = [];
    room.nightQueueIndex = 0;
    room.nightStepDeadlineAt = null;
    room.nightSkippedPromptIds = new Set();
    room.nightSilenceIds = new Set();
    room.cameFromMorning = false;
    room.votes = new Map();
    room.abandonedVoterIds = new Set();
    room.lastVoteSummary = undefined;
    room.judgment = null;
    room.independentWinners = [];
    room.victory = null;
    room.pendingAdvanceAfterSubmitTimer = null;
    // NOTE: Do NOT clear room.hasBotParticipants because room.sessionId is reused across restarts.
    room.matchId = this.nextId('match');
    room.ghostEnteredMatchId = room.matchId;
    room.ghostEnteredPlayerIds = new Set();
    room.ghostEvidence = null;
    this.movementManager.resetMatchBedrooms(room.id, room.matchId);
    this.clearBotSchedulesForRoom(room.id);

    for (const p of room.players.values()) {
      p.isAlive = true;
      p.isReady = p.isBot ? true : p.isHost;
      p.revealedRole = undefined;
      p.revealedFaction = undefined;
      p.eliminationReason = undefined;
      p.eliminatedDay = undefined;
      p.disconnectedAt = p.isConnected || p.isBot ? null : p.disconnectedAt;
    }

    this.pushNarrator(room, buildLobbyNarration(this.nextId('nar'), room.code));
    this.emit(room);
    return { ok: true };
  }

  public endMatchByHost(
    session: AuthSession,
    now = Date.now()
  ): { ok: true } | { ok: false; status: number; error: string } {
    if (!session.player?.isHost) {
      return { ok: false, status: 403, error: 'Only the host can end the match.' };
    }
    const room = session.room;
    if (room.phase === 'LOBBY' || room.phase === 'GAME_OVER') {
      return { ok: false, status: 400, error: 'No active match to end.' };
    }
    room.pause = createInitialPauseRecord();
    room.phase = 'GAME_OVER';
    room.phaseStartedAt = now;
    room.phaseDeadlineAt = null;
    room.nightStepDeadlineAt = null;
    room.pendingAdvanceAfterSubmitTimer = null;
    room.judgment = null;

    const result = {
      isGameOver: true,
      winningFaction: 'none' as const,
      reason: 'The host concluded the gathering early.',
      independentWinners: room.independentWinners,
    };
    room.victory = buildVictorySummary({
      players: Array.from(room.players.values()),
      roles: room.roles,
      result,
      totalDays: room.dayNumber,
      endedAt: now,
    });
    for (const p of room.players.values()) {
      const rec = room.roles.get(p.id);
      if (rec) {
        p.revealedRole = rec.roleId;
        p.revealedFaction = ROLE_REGISTRY[rec.roleId].faction;
      }
    }
    this.pushNarrator(
      room,
      buildGameOverNarration(this.nextId('nar'), 'none', result.reason, room.dayNumber)
    );
    this.emit(room);
    return { ok: true };
  }

  public pauseGame(
    session: AuthSession,
    options?: { expectedPauseVersion?: number; idempotencyKey?: string; now?: number }
  ): { ok: true } | { ok: false; status: number; error: string } {
    if (!session.player) {
      return { ok: false, status: 403, error: 'Shared display cannot pause the match.' };
    }
    const room = session.room;
    if (!this.recordIdempotency(room, options?.idempotencyKey)) {
      return { ok: true };
    }
    const now = options?.now ?? Date.now();
    const res = applyPause({
      current: room.pause,
      phase: room.phase,
      phaseDeadlineAt: room.phaseDeadlineAt,
      nightStepDeadlineAt: room.nightStepDeadlineAt,
      actorPlayerId: session.player.id,
      actorName: session.player.name,
      expectedPauseVersion: options?.expectedPauseVersion,
      now,
    });
    if (!res.ok) return res;

    room.pause = res.next;
    room.phaseDeadlineAt = null;
    room.nightStepDeadlineAt = null;
    room.pendingAdvanceAfterSubmitTimer = null;
    this.cancelPendingBotSpeechForRoom(room.id);
    this.movementManager.onPauseChanged(room, now);
    this.pushNarrator(
      room,
      buildPauseNarration(this.nextId('nar'), session.player.name, room.dayNumber, room.phase)
    );
    this.emit(room);
    return { ok: true };
  }

  public resumeGame(
    session: AuthSession,
    options?: { expectedPauseVersion?: number; idempotencyKey?: string; now?: number }
  ): { ok: true } | { ok: false; status: number; error: string } {
    if (!session.player) {
      return { ok: false, status: 403, error: 'Shared display cannot resume the match.' };
    }
    const room = session.room;
    if (!this.recordIdempotency(room, options?.idempotencyKey)) {
      return { ok: true };
    }
    const now = options?.now ?? Date.now();
    const res = applyResume({
      current: room.pause,
      actorPlayerId: session.player.id,
      actorIsHost: session.player.isHost,
      expectedPauseVersion: options?.expectedPauseVersion,
      now,
    });
    if (!res.ok) return res;

    const pausedAt = room.pause.pausedAt;
    room.pause = res.next;
    room.phaseDeadlineAt = res.restoredPhaseDeadlineAt;
    room.nightStepDeadlineAt = res.restoredNightStepDeadlineAt;
    if (pausedAt !== null) {
      const shiftMs = Math.max(0, now - pausedAt);
      if (room.phase === 'EXECUTION' && room.judgment) {
        room.judgment = {
          ...room.judgment,
          resultsStartedAt: room.judgment.resultsStartedAt + shiftMs,
          resultsEndsAt: room.judgment.resultsEndsAt + shiftMs,
          exileStartsAt:
            room.judgment.exileStartsAt !== null ? room.judgment.exileStartsAt + shiftMs : null,
          exileEndsAt:
            room.judgment.exileEndsAt !== null ? room.judgment.exileEndsAt + shiftMs : null,
        };
      }
      shiftGhostEvidenceTimersOnResume(room, shiftMs);
    }
    this.movementManager.onPauseChanged(room, now);

    // Restore neutral narrator text so no secret leaks on resume
    if (room.phase === 'NIGHT_ACTIONS') {
      room.nightPulseCounter += 1;
      this.pushNarrator(
        room,
        buildNeutralNightActionNarration(
          this.nextId('nar'),
          room.dayNumber,
          room.nightPulseCounter
        )
      );
    } else if (room.phase === 'DISCUSSION') {
      this.pushNarrator(room, buildDiscussionNarration(this.nextId('nar'), room.dayNumber));
    } else if (room.phase === 'VOTING') {
      this.pushNarrator(room, buildVotingNarration(this.nextId('nar'), room.dayNumber));
    }
    this.emit(room);
    return { ok: true };
  }

  public submitNightAction(
    session: AuthSession,
    payload: {
      promptId: string;
      targetId: string | null;
      message?: string;
      skip?: boolean;
      idempotencyKey?: string;
    },
    now = Date.now()
  ): { ok: true } | { ok: false; status: number; error: string } {
    const player = session.player;
    const room = session.room;
    if (!player) return { ok: false, status: 403, error: 'Display mode cannot act.' };
    if (!player.isAlive) return { ok: false, status: 403, error: 'Eliminated players cannot act.' };
    if (room.pause.isPaused) return { ok: false, status: 409, error: 'The match is paused.' };
    if (room.phase !== 'NIGHT_ACTIONS') {
      return { ok: false, status: 400, error: 'Night actions are not currently open.' };
    }

    const active = room.nightQueue.find(
      (item) => item.actorId === player.id && item.promptId === payload.promptId
    );
    if (!active) {
      return { ok: false, status: 403, error: 'No active night action is assigned to you right now.' };
    }

    const idempotencyKey =
      typeof payload.idempotencyKey === 'string' && payload.idempotencyKey.trim().length > 0
        ? payload.idempotencyKey.trim()
        : undefined;
    const inFlightLockKey = idempotencyKey
      ? `${room.id}:${player.id}:${idempotencyKey}`
      : null;

    // Preserve accepted pre-cutoff retries safely without reopening the submission window.
    if (idempotencyKey && room.idempotencyKeys.has(idempotencyKey)) {
      return { ok: true };
    }
    if (inFlightLockKey && this.inFlightNightActionKeys.has(inFlightLockKey)) {
      return { ok: true };
    }

    // Shared simultaneous night deadline (inclusive).
    if (room.phaseDeadlineAt !== null && now >= room.phaseDeadlineAt) {
      return { ok: false, status: 408, error: 'The window for this action has expired.' };
    }

    // Stage 7C: Server-authoritative final 10-second submission cutoff for 3D matches.
    // Preserves 2D gameplay and existing 2D UI unchanged.
    if (
      room.settings.gameMode === '3d' &&
      room.phaseDeadlineAt !== null &&
      now >= room.phaseDeadlineAt - NIGHT_ACTION_CUTOFF_MS
    ) {
      return {
        ok: false,
        status: 408,
        error: 'Night action submissions closed for the final 10 seconds before dawn.',
      };
    }

    if (inFlightLockKey) {
      this.inFlightNightActionKeys.add(inFlightLockKey);
    }

    try {
      const skippedPrompts = this.getNightSkippedPromptIds(room);
      if (active.skipped || skippedPrompts.has(active.promptId)) {
        return { ok: false, status: 409, error: 'You have already passed on your action for tonight.' };
      }

      const rec = room.roles.get(player.id);
      if (!rec) return { ok: false, status: 400, error: 'Role assignment missing.' };

      // Explicit Skip / Pass: final for this player tonight; clears any earlier pending choice
      // without consuming uses or ending the shared countdown.
      if (payload.skip === true) {
        if (payload.targetId !== null) {
          return { ok: false, status: 400, error: 'Cannot specify a target when skipping an action.' };
        }
        skippedPrompts.add(active.promptId);
        active.skipped = true;
        room.nightActions = room.nightActions.filter(
          (a) =>
            !(
              a.nightNumber === room.dayNumber &&
              a.actorId === player.id &&
              a.actionType === active.actionType
            )
        );
        this.recordIdempotency(room, idempotencyKey);
        this.emit(room);
        return { ok: true };
      }

      if (active.actionType === 'instinct_card') {
        if (!rec.instinctCardId) {
          return { ok: false, status: 400, error: 'No instinct card is assigned.' };
        }
        if (rec.instinctCardUsed) {
          return { ok: false, status: 409, error: 'This instinct card has already been used.' };
        }
        const card = INSTINCT_CARD_REGISTRY[rec.instinctCardId];
        if (payload.targetId === null) {
          if (card.requiresTarget) {
            return { ok: false, status: 400, error: 'Select another living player.' };
          }
          // Require explicit skip: false confirmation for no-target instinct cards so ambiguous nulls never activate them.
          if (payload.skip !== false) {
            return { ok: false, status: 400, error: 'Specify whether to confirm or skip this action.' };
          }
        } else if (!card.requiresTarget) {
          return { ok: false, status: 400, error: 'This action does not accept a target.' };
        }
      } else if (active.actionType === 'role_ability' && payload.targetId === null) {
        if (payload.skip === false) {
          return { ok: false, status: 400, error: 'Select a valid target.' };
        }
        // Preserve legacy skip behavior for role abilities omitting `skip` with `targetId: null`
        skippedPrompts.add(active.promptId);
        active.skipped = true;
        room.nightActions = room.nightActions.filter(
          (a) =>
            !(
              a.nightNumber === room.dayNumber &&
              a.actorId === player.id &&
              a.actionType === active.actionType
            )
        );
        this.recordIdempotency(room, idempotencyKey);
        this.emit(room);
        return { ok: true };
      }

      // Validate role availability & target eligibility server-side BEFORE replacing any prior pending action.
      if (active.actionType === 'role_ability') {
        const def = ROLE_REGISTRY[rec.roleId];
        if (def.usesPerMatch !== undefined && (rec.usesRemaining ?? 0) <= 0) {
          return { ok: false, status: 409, error: 'No remaining uses for this ability.' };
        }
        if (def.cooldownNights && rec.lastUsedNight !== undefined) {
          if (room.dayNumber - rec.lastUsedNight <= def.cooldownNights) {
            return { ok: false, status: 409, error: 'This ability is recharging tonight.' };
          }
        }
      }

      if (payload.targetId !== null) {
        const target = room.players.get(payload.targetId);
        if (!target) return { ok: false, status: 400, error: 'Selected target does not exist.' };

        if (active.actionType === 'role_ability') {
          const def = ROLE_REGISTRY[rec.roleId];
          if (def.targetRequirement === 'dead_any') {
            if (target.isAlive) return { ok: false, status: 400, error: 'Select an eliminated player.' };
          } else {
            if (!target.isAlive) return { ok: false, status: 400, error: 'Select a living player.' };
            if (def.targetRequirement === 'alive_other' && target.id === player.id) {
              return { ok: false, status: 400, error: 'You cannot select yourself.' };
            }
            if (rec.roleId === 'assassin') {
              const targetRec = room.roles.get(target.id);
              if (targetRec && ROLE_REGISTRY[targetRec.roleId].faction === 'imposter') {
                return {
                  ok: false,
                  status: 400,
                  error: 'You cannot target a member of your own faction.',
                };
              }
              if (room.dayNumber === 1) {
                return {
                  ok: false,
                  status: 400,
                  error: 'First Night Truce: Assassin attacks are forbidden on Night 1.',
                };
              }
            }
          }
          if (def.noConsecutiveRepeat && rec.lastProtectedTargetId === payload.targetId) {
            return {
              ok: false,
              status: 400,
              error: 'You cannot protect the same player on consecutive nights.',
            };
          }
        } else if (active.actionType === 'instinct_card' && rec.instinctCardId) {
          const card = INSTINCT_CARD_REGISTRY[rec.instinctCardId];
          if (card.requiresTarget) {
            if (!target.isAlive || target.id === player.id) {
              return { ok: false, status: 400, error: 'Select another living player.' };
            }
          }
        }
      }

      const nextAction: SubmittedNightAction = {
        id: this.nextId('act'),
        nightNumber: room.dayNumber,
        actorId: player.id,
        actionType: active.actionType,
        roleId: active.actionType === 'role_ability' ? rec.roleId : undefined,
        instinctCardId: active.actionType === 'instinct_card' ? rec.instinctCardId : undefined,
        targetId: payload.targetId,
        message: payload.message ? String(payload.message).trim().slice(0, 180) : undefined,
        submittedAt: now,
      };

      // Replace existing pending choice for this player+actionType this night, leaving ability uses/cooldowns
      // uncommitted until shared night resolution so unlimited valid changes never double-consume uses.
      const existingIdx = room.nightActions.findIndex(
        (a) =>
          a.nightNumber === room.dayNumber &&
          a.actorId === player.id &&
          a.actionType === active.actionType
      );
      if (existingIdx >= 0) {
        room.nightActions[existingIdx] = nextAction;
      } else {
        room.nightActions.push(nextAction);
      }

      // Commit accepted idempotency key only AFTER full validation & mutation succeed.
      this.recordIdempotency(room, idempotencyKey);
      // Shared countdown stays active until phaseDeadlineAt — never end night early when everyone submits.
      this.emit(room);
      return { ok: true };
    } finally {
      if (inFlightLockKey) {
        this.inFlightNightActionKeys.delete(inFlightLockKey);
      }
    }
  }

  public submitVote(
    session: AuthSession,
    targetId: string | null,
    now = Date.now()
  ): { ok: true } | { ok: false; status: number; error: string } {
    const player = session.player;
    const room = session.room;
    if (!player) return { ok: false, status: 403, error: 'Display mode cannot vote.' };
    if (!player.isAlive) return { ok: false, status: 403, error: 'Eliminated players cannot vote.' };
    if (room.pause.isPaused) return { ok: false, status: 409, error: 'The match is paused.' };
    if (room.phase !== 'VOTING') {
      return { ok: false, status: 400, error: 'Voting is not currently open.' };
    }
    if (room.phaseDeadlineAt !== null && now >= room.phaseDeadlineAt) {
      return { ok: false, status: 408, error: 'Voting has closed.' };
    }
    const abandoned = this.getAbandonedVoterIds(room);
    if (abandoned.has(player.id)) {
      return { ok: false, status: 403, error: 'Your voting eligibility expired while disconnected.' };
    }
    // Untimed immutable voting: each eligible player submits strictly ONE unchangeable ballot.
    if (room.votes.has(player.id)) {
      return { ok: false, status: 409, error: 'Your vote has already been cast and cannot be changed.' };
    }

    if (targetId !== null) {
      const target = room.players.get(targetId);
      if (!target || !target.isAlive) {
        return { ok: false, status: 400, error: 'Invalid vote target.' };
      }
      if (target.id === player.id) {
        return { ok: false, status: 400, error: 'You cannot vote for yourself.' };
      }
    }

    const rec = room.roles.get(player.id);
    const weight = rec ? ROLE_REGISTRY[rec.roleId].voteWeight : 1;

    room.votes.set(player.id, {
      voterId: player.id,
      targetId,
      weight,
    });

    const resolved = this.checkVotingCompletion(room, now);
    if (!resolved) {
      this.emit(room);
    }
    return { ok: true };
  }

  private getEligibleVoters(room: ServerRoom): ServerPlayer[] {
    const abandoned = this.getAbandonedVoterIds(room);
    return Array.from(room.players.values()).filter(
      (p) => p.isAlive && !abandoned.has(p.id)
    );
  }

  private checkVotingCompletion(room: ServerRoom, now: number): boolean {
    if (room.phase !== 'VOTING' || room.pause.isPaused) return false;
    const eligible = this.getEligibleVoters(room);
    const allCast = eligible.every((p) => room.votes.has(p.id));
    if (allCast) {
      this.enterExecution(room, now);
      return true;
    }
    return false;
  }

  private checkPlayerAbandonmentExpiry(room: ServerRoom, now: number): boolean {
    if (room.phase !== 'VOTING' || room.pause.isPaused) return false;
    const abandoned = this.getAbandonedVoterIds(room);
    let newlyAbandoned = false;

    for (const p of room.players.values()) {
      if (!p.isAlive || p.isBot) continue;
      if (room.votes.has(p.id) || abandoned.has(p.id)) continue;
      if (p.isConnected) {
        if (p.disconnectedAt !== null) p.disconnectedAt = null;
        continue;
      }
      if (p.disconnectedAt === null || p.disconnectedAt === undefined) continue;
      if (now - p.disconnectedAt >= this.playerDisconnectGraceMs) {
        abandoned.add(p.id);
        newlyAbandoned = true;
      }
    }

    if (newlyAbandoned) {
      const resolved = this.checkVotingCompletion(room, now);
      if (!resolved) {
        this.emit(room);
      }
      return true;
    }
    return false;
  }

  public sendChatMessage(
    session: AuthSession,
    params: { channel: ChatChannel; body: string; now?: number }
  ): { ok: true; message: ChatMessageDTO } | { ok: false; status: number; error: string } {
    const player = session.player;
    const room = session.room;
    if (!player) return { ok: false, status: 403, error: 'Display mode cannot send chat messages.' };
    if (player.isBot) return { ok: false, status: 403, error: 'Bot players cannot send chat messages.' };

    const body = params.body.trim().slice(0, 400);
    if (!body) return { ok: false, status: 400, error: 'Message cannot be empty.' };

    const allowedWrite = this.getWritableChatChannels(room, player);
    if (!allowedWrite.includes(params.channel)) {
      return { ok: false, status: 403, error: 'You do not have permission to send messages in this channel.' };
    }

    const message: ChatMessageDTO = {
      id: this.nextId('msg'),
      channel: params.channel,
      senderId: player.id,
      senderName: player.name,
      senderAvatar: player.avatar,
      body,
      timestamp: params.now ?? Date.now(),
    };

    room.chat[params.channel].push(message);
    if (room.chat[params.channel].length > 200) {
      room.chat[params.channel].shift();
    }

    this.emit(room);
    return { ok: true, message };
  }

  /**
   * Internal server-only bot chat posting path.
   * - Has NO public HTTP or WebSocket endpoint.
   * - Keeps sendChatMessage() strictly rejecting bots.
   * - Enforces real server-assigned isBot identity, pause freeze, length bounds,
   *   and the exact same authoritative getWritableChatChannels() rules as humans.
   */
  public postInternalBotChat(
    room: ServerRoom,
    botId: string,
    channel: ChatChannel,
    rawBody: string,
    now = Date.now()
  ): { ok: true; message: ChatMessageDTO } | { ok: false; status: number; error: string } {
    const bot = room.players.get(botId);
    if (!bot || !bot.isBot) {
      return { ok: false, status: 403, error: 'Only server-managed bot players may use internal bot chat.' };
    }
    if (room.pause.isPaused) {
      return { ok: false, status: 409, error: 'Bot chat is frozen while the match is paused.' };
    }

    const body = rawBody.trim().slice(0, 400);
    if (!body) {
      return { ok: false, status: 400, error: 'Message cannot be empty.' };
    }

    const allowedWrite = this.getWritableChatChannels(room, bot);
    if (!allowedWrite.includes(channel)) {
      return { ok: false, status: 403, error: 'Bot does not have permission to post in this channel.' };
    }

    const message: ChatMessageDTO = {
      id: this.nextId('msg'),
      channel,
      senderId: bot.id,
      senderName: bot.name,
      senderAvatar: bot.avatar,
      body,
      timestamp: now,
    };

    room.chat[channel].push(message);
    if (room.chat[channel].length > 200) {
      room.chat[channel].shift();
    }

    this.emit(room);
    return { ok: true, message };
  }

  public requestAdvance(
    session: AuthSession,
    now = Date.now()
  ): { ok: true } | { ok: false; status: number; error: string } {
    const room = session.room;
    if (!session.player?.isHost) {
      return { ok: false, status: 403, error: 'Only the host can request an early phase advance.' };
    }
    if (room.pause.isPaused) {
      return { ok: false, status: 409, error: 'Cannot advance while the match is paused.' };
    }
    // Host may only hurry DISCUSSION or ROLE_ASSIGNMENT (never skip NIGHT_ACTIONS or bypass VOTING rules!)
    if (room.phase === 'DISCUSSION' || room.phase === 'ROLE_ASSIGNMENT' || room.phase === 'MORNING_ANNOUNCEMENT') {
      room.phaseDeadlineAt = now;
      this.tick(now);
      return { ok: true };
    }
    return { ok: false, status: 400, error: 'This phase advances automatically on the server schedule.' };
  }

  private isImposterChatOpenInPhase(phase: GamePhase): boolean {
    // Approved rule: Imposter chat opens ONLY starting from NIGHT_INTRO (unavailable in ROLE_ASSIGNMENT / ROLE_BRIEFING).
    return phase !== 'LOBBY' && phase !== 'ROLE_ASSIGNMENT' && phase !== 'ROLE_BRIEFING';
  }

  private getAllowedReadChatChannels(room: ServerRoom, player: ServerPlayer | null): ChatChannel[] {
    if (!player) {
      // Shared display sees only lobby/public
      return room.phase === 'LOBBY' ? ['lobby'] : ['public'];
    }
    if (room.phase === 'LOBBY') return ['lobby'];
    if (room.phase === 'GAME_OVER') return ['lobby', 'public', 'imposter', 'ghost'];

    if (!player.isAlive) {
      return ['public', 'ghost'];
    }

    const channels: ChatChannel[] = ['public'];
    const rec = room.roles.get(player.id);
    if (
      rec &&
      ROLE_REGISTRY[rec.roleId].faction === 'imposter' &&
      room.settings.imposterChatEnabled &&
      this.isImposterChatOpenInPhase(room.phase)
    ) {
      channels.push('imposter');
    }
    return channels;
  }

  private getWritableChatChannels(room: ServerRoom, player: ServerPlayer): ChatChannel[] {
    if (room.phase === 'LOBBY') return ['lobby'];
    if (room.phase === 'GAME_OVER') return ['public', 'lobby'];
    if (!player.isAlive) return ['ghost'];

    const channels: ChatChannel[] = [];
    // Public chat open during Discussion, Voting, Morning, Execution, and ALWAYS while Paused!
    if (
      room.pause.isPaused ||
      room.phase === 'DISCUSSION' ||
      room.phase === 'VOTING' ||
      room.phase === 'MORNING_ANNOUNCEMENT' ||
      room.phase === 'EXECUTION'
    ) {
      channels.push('public');
    }

    const rec = room.roles.get(player.id);
    if (
      rec &&
      ROLE_REGISTRY[rec.roleId].faction === 'imposter' &&
      room.settings.imposterChatEnabled &&
      this.isImposterChatOpenInPhase(room.phase)
    ) {
      channels.push('imposter');
    }
    return channels;
  }

  private buildNightQueue(room: ServerRoom): NightQueueItem[] {
    const queue: NightQueueItem[] = [];
    const hasDeadPlayers = Array.from(room.players.values()).some((p) => !p.isAlive);

    for (const player of room.players.values()) {
      if (!player.isAlive) continue;
      const rec = room.roles.get(player.id);
      if (!rec) continue;
      const def = ROLE_REGISTRY[rec.roleId];

      if (rec.roleId === 'crew_member') {
        if (rec.instinctCardId && !rec.instinctCardUsed && room.settings.allowInstinctCards) {
          queue.push({
            actorId: player.id,
            actionType: 'instinct_card',
            priority: def.nightPriority,
            promptId: this.nextId('prm'),
          });
        }
        continue;
      }

      if (!def.actsAtNight) continue;
      if (def.usesPerMatch !== undefined && (rec.usesRemaining ?? 0) <= 0) continue;
      if (def.cooldownNights && rec.lastUsedNight !== undefined) {
        if (room.dayNumber - rec.lastUsedNight <= def.cooldownNights) continue;
      }
      if (def.targetRequirement === 'dead_any' && !hasDeadPlayers) continue;

      queue.push({
        actorId: player.id,
        actionType: 'role_ability',
        priority: def.nightPriority,
        promptId: this.nextId('prm'),
      });
    }

    // Sort by configured role priority, tie-break with seatIndex for determinism
    queue.sort((a, b) => {
      if (a.priority !== b.priority) return a.priority - b.priority;
      const seatA = room.players.get(a.actorId)?.seatIndex ?? 0;
      const seatB = room.players.get(b.actorId)?.seatIndex ?? 0;
      return seatA - seatB;
    });
    return queue;
  }

  private addPrivateEvent(room: ServerRoom, playerId: string, ev: PrivateEvent): void {
    const list = room.privateEvents.get(playerId) ?? [];
    list.push(ev);
    if (list.length > 50) list.shift();
    room.privateEvents.set(playerId, list);
  }

  /**
   * Authoritative combined tick used by deterministic tests (runs both gameplay rules and movement step).
   * Production live scheduler decouples 500ms `tickGameplay` from 20Hz (`50ms`) `tickMovement`.
   */
  public tick(now = Date.now()): void {
    for (const room of this.roomsById.values()) {
      this.tickRoom(room, now, true);
    }
  }

  /**
   * Decoupled 500ms gameplay scheduler tick (timers, bot decisions, chat, phase transitions).
   * Continuous character physics runs separately in `tickMovement()` at 20Hz.
   */
  public tickGameplay(now = Date.now()): void {
    for (const room of this.roomsById.values()) {
      this.tickRoom(room, now, false);
    }
  }

  /**
   * Decoupled 20Hz (`50ms`) 3D movement simulation tick with throttled `80ms` (`12.5Hz`)
   * non-empty delta broadcasts. Skips 2D rooms and paused rooms with zero broadcasts.
   */
  public tickMovement(now = Date.now()): void {
    for (const room of this.roomsById.values()) {
      this.processScheduledMovementRoom(room, now);
    }
  }

  private tickRoom(room: ServerRoom, now: number, includeMovement: boolean): void {
    // Check host disconnect grace expiry even in LOBBY or while PAUSED so a genuinely
    // departed host never permanently locks lobby start or pause resume.
    // This NEVER advances phase timers, night queues, or game progression.
    this.checkHostGraceExpiry(room, now);

    if (!isMatchActive(room.phase)) {
      if (!room.pause.isPaused && (room.phase === 'LOBBY' || room.phase === 'GAME_OVER')) {
        this.processBotSocial(room, now);
        if (includeMovement) this.processMovement(room, now);
      }
      return;
    }
    if (room.pause.isPaused) return; // HARD GUARANTEE: nothing ticks while paused!

    if (room.phase === 'ROLE_BRIEFING') {
      // Advance ONLY once every living eligible human has confirmed ready (no timer, no host override).
      if (this.areAllBriefingPlayersReady(room)) {
        this.enterNightIntro(room, now);
      }
      if (includeMovement) this.processMovement(room, now);
      return;
    }

    if (room.phase === 'NIGHT_ACTIONS') {
      // Single shared night countdown: stays active until phaseDeadlineAt even when everyone submits early.
      if (room.phaseDeadlineAt !== null && now >= room.phaseDeadlineAt) {
        this.enterNightResolution(room, now);
        return;
      }
      this.processBots(room, now);
      this.processBotSocial(room, now);
      if (includeMovement) this.processMovement(room, now);
      return;
    }

    if (room.phase === 'VOTING') {
      // Untimed voting: check formal player disconnect abandonment grace expiry and completion.
      this.checkPlayerAbandonmentExpiry(room, now);
      if (room.phase === 'VOTING') {
        this.checkVotingCompletion(room, now);
      }
      if (room.phase === 'VOTING') {
        this.processBots(room, now);
        this.processBotSocial(room, now);
        if (includeMovement) this.processMovement(room, now);
      }
      return;
    }

    if (
      room.phase === 'EXECUTION' &&
      room.settings.gameMode === '3d' &&
      room.judgment &&
      room.judgment.stage === 'results' &&
      room.judgment.exilePlayerId &&
      room.judgment.exileStartsAt !== null &&
      now >= room.judgment.exileStartsAt &&
      (room.phaseDeadlineAt === null || now < room.phaseDeadlineAt)
    ) {
      room.judgment = {
        ...room.judgment,
        stage: 'exile',
      };
      this.emit(room);
    }

    if (room.phaseDeadlineAt !== null && now >= room.phaseDeadlineAt) {
      switch (room.phase) {
        case 'ROLE_ASSIGNMENT':
          this.enterRoleBriefing(room, now);
          break;
        case 'NIGHT_INTRO':
          this.enterNightActions(room, now);
          break;
        case 'MORNING_ANNOUNCEMENT':
          this.checkVictoryAfterMorning(room, now);
          break;
        case 'DISCUSSION':
          this.enterVoting(room, now);
          break;
        case 'EXECUTION':
          this.checkVictoryAfterExecution(room, now);
          break;
        default:
          break;
      }
    }

    // Run bots strictly AFTER expiration/transition/victory checks complete.
    this.processBots(room, now);
    this.processBotSocial(room, now);
    if (includeMovement) this.processMovement(room, now);
  }

  /**
   * Executes host-controlled QA bot decisions strictly within the existing 500ms tick.
   * - Never runs when inactive or paused.
   * - Supports simultaneous shared-timer NIGHT_ACTIONS and untimed VOTING (phaseDeadlineAt === null).
   * - Distinguishes permanent validation rejections (never retry) from transient errors
   *   (bounded max 2 retries with 500ms -> 1000ms backoff).
   * - Isolates each bot in its own try/catch so one failure never blocks others or humans.
   */
  public processBots(room: ServerRoom, now = Date.now()): void {
    if (!isMatchActive(room.phase)) return;
    if (room.pause.isPaused) return;
    if (room.phase !== 'NIGHT_ACTIONS' && room.phase !== 'VOTING') return;

    const roomPrefix = `${room.id}:`;
    for (const key of this.botSchedules.keys()) {
      if (!key.startsWith(roomPrefix)) continue;
      const pid = key.slice(roomPrefix.length);
      if (!room.players.has(pid)) {
        this.botSchedules.delete(key);
      }
    }

    if (room.phase === 'NIGHT_ACTIONS') {
      const deadlineAt = room.phaseDeadlineAt;
      const submissionCutoffAt =
        deadlineAt !== null
          ? room.settings.gameMode === '3d'
            ? deadlineAt - NIGHT_ACTION_CUTOFF_MS
            : deadlineAt
          : null;
      if (submissionCutoffAt !== null && now >= submissionCutoffAt) return;
      const skippedPrompts = this.getNightSkippedPromptIds(room);

      const eligibleBotItems = room.nightQueue.filter((item) => {
        const bot = room.players.get(item.actorId);
        return Boolean(bot && bot.isBot && bot.isAlive);
      });

      for (const active of eligibleBotItems) {
        if (room.phase !== 'NIGHT_ACTIONS' || room.pause.isPaused) return;
        const bot = room.players.get(active.actorId);
        if (!bot || !bot.isBot || !bot.isAlive) continue;

        const alreadySubmitted = room.nightActions.some(
          (a) =>
            a.nightNumber === room.dayNumber &&
            a.actorId === bot.id &&
            a.actionType === active.actionType
        );
        if (alreadySubmitted || skippedPrompts.has(active.promptId)) continue;

        const actionKey = `NIGHT_ACTIONS:${room.dayNumber}:${active.promptId}`;
        const scheduleKey = `${room.id}:${bot.id}`;
        let sched = this.botSchedules.get(scheduleKey);
        if (!sched || sched.actionKey !== actionKey) {
          const currentRng = typeof bot.botRngState === 'number' ? bot.botRngState : (bot.botSeed ?? 1);
          const delayDraw = drawBotThinkDelayMs(currentRng, 1000, 3000);
          bot.botRngState = delayDraw.nextRngState;
          const desiredAt = now + delayDraw.delayMs;
          const scheduledAt =
            submissionCutoffAt !== null
              ? Math.min(desiredAt, Math.max(now, submissionCutoffAt - 1000))
              : desiredAt;
          sched = {
            actionKey,
            scheduledAt,
            status: 'pending',
            transientAttempts: 0,
            nextRetryAt: scheduledAt,
          };
          this.botSchedules.set(scheduleKey, sched);
        }

        if (sched.status !== 'pending' || now < sched.nextRetryAt) continue;

        try {
          if (room.phase !== 'NIGHT_ACTIONS' || room.pause.isPaused || !bot.isAlive) continue;
          const latestCutoff =
            room.phaseDeadlineAt !== null
              ? room.settings.gameMode === '3d'
                ? room.phaseDeadlineAt - NIGHT_ACTION_CUTOFF_MS
                : room.phaseDeadlineAt
              : null;
          if (latestCutoff !== null && now >= latestCutoff) {
            sched.status = 'permanent_failed';
            sched.lastErrorKind = 'permanent';
            continue;
          }

          const obs = buildBotObservation(this.buildClientState(room, bot, false, now));
          if (!obs || !obs.activePrompt || obs.activePrompt.submitted || obs.activePrompt.promptId !== active.promptId) {
            sched.status = 'permanent_failed';
            sched.lastErrorKind = 'permanent';
            continue;
          }

          const currentRng = typeof bot.botRngState === 'number' ? bot.botRngState : (bot.botSeed ?? 1);
          const reasoningCtx = this.buildBotReasoningContext(room, bot, now);
          const { decision, nextRngState } = decideBotAction(
            obs,
            bot.botProfile ?? 'random',
            currentRng,
            now,
            reasoningCtx
          );
          bot.botRngState = nextRngState;

          if (decision.kind !== 'night_action' || decision.payload.promptId !== active.promptId) {
            sched.status = 'permanent_failed';
            sched.lastErrorKind = 'permanent';
            continue;
          }

          const result = this.submitNightAction({ room, player: bot, isDisplayMode: false }, decision.payload, now);
          if (result.ok) {
            sched.status = 'completed';
            continue;
          }
          if (result.status >= 500) {
            this.handleTransientBotFailure(sched, now, room.phaseDeadlineAt);
            continue;
          }
          sched.status = 'permanent_failed';
          sched.lastErrorKind = 'permanent';
        } catch (err) {
          console.error(`[Bots] Transient night error for ${bot.name} in ${room.code}:`, err instanceof Error ? err.message : String(err));
          this.handleTransientBotFailure(sched, now, room.phaseDeadlineAt);
        }
      }
      return;
    }

    // VOTING phase — supports UNTIMED voting (phaseDeadlineAt === null) without freezing bots!
    const initialDeadlineAt = room.phaseDeadlineAt;
    if (initialDeadlineAt !== null && now >= initialDeadlineAt) return;

    const livingBots = Array.from(room.players.values())
      .filter((p) => p.isBot && p.isAlive)
      .sort((a, b) => a.seatIndex - b.seatIndex);

    for (const bot of livingBots) {
      if (room.phase !== 'VOTING' || room.pause.isPaused) return;
      const liveDeadline = room.phaseDeadlineAt;
      if (liveDeadline !== null && now >= liveDeadline) return;

      const actionKey = `VOTING:${room.dayNumber}:vote`;
      const scheduleKey = `${room.id}:${bot.id}`;
      let sched = this.botSchedules.get(scheduleKey);
      if (!sched || sched.actionKey !== actionKey) {
        const currentRng = typeof bot.botRngState === 'number' ? bot.botRngState : (bot.botSeed ?? 1);
        const delayDraw = drawBotThinkDelayMs(currentRng, 2000, 6000);
        bot.botRngState = delayDraw.nextRngState;
        const desiredAt = now + delayDraw.delayMs;
        const scheduledAt =
          liveDeadline !== null ? Math.min(desiredAt, Math.max(now, liveDeadline - 1000)) : desiredAt;
        sched = {
          actionKey,
          scheduledAt,
          status: 'pending',
          transientAttempts: 0,
          nextRetryAt: scheduledAt,
        };
        this.botSchedules.set(scheduleKey, sched);
      }

      if (sched.status !== 'pending' || now < sched.nextRetryAt) continue;

      try {
        if (room.phase !== 'VOTING' || room.pause.isPaused || !bot.isAlive) continue;
        if (room.phaseDeadlineAt !== null && now >= room.phaseDeadlineAt) continue;
        if (room.votes.has(bot.id)) {
          sched.status = 'completed';
          continue;
        }

        const obs = buildBotObservation(this.buildClientState(room, bot, false, now));
        if (!obs || !obs.voteStatus?.votingOpen || obs.voteStatus.hasVoted) {
          sched.status = 'permanent_failed';
          sched.lastErrorKind = 'permanent';
          continue;
        }

        const currentRng = typeof bot.botRngState === 'number' ? bot.botRngState : (bot.botSeed ?? 1);
        const reasoningCtx = this.buildBotReasoningContext(room, bot, now);
        const { decision, nextRngState } = decideBotAction(
          obs,
          bot.botProfile ?? 'random',
          currentRng,
          now,
          reasoningCtx
        );
        bot.botRngState = nextRngState;

        if (decision.kind !== 'vote') {
          sched.status = 'permanent_failed';
          sched.lastErrorKind = 'permanent';
          continue;
        }

        const result = this.submitVote({ room, player: bot, isDisplayMode: false }, decision.targetId, now);
        if (result.ok) {
          sched.status = 'completed';
          continue;
        }
        if (result.status >= 500) {
          this.handleTransientBotFailure(sched, now, room.phaseDeadlineAt);
          continue;
        }
        sched.status = 'permanent_failed';
        sched.lastErrorKind = 'permanent';
      } catch (err) {
        console.error(`[Bots] Transient vote error for ${bot.name} in ${room.code}:`, err instanceof Error ? err.message : String(err));
        this.handleTransientBotFailure(sched, now, room.phaseDeadlineAt);
      }
    }
  }

  private getSingleBotConfig(room: ServerRoom, bot: ServerPlayer): {
    difficulty: BotDifficulty;
    personality: BotPersonality;
    language: BotLanguage;
  } {
    const roomCfg = this.getRoomBotConfig(room);
    const botCfg = roomCfg.bots[bot.id];
    return {
      difficulty: normalizeBotDifficulty(botCfg?.difficulty ?? bot.botDifficulty),
      personality: normalizeBotPersonality(botCfg?.personality ?? bot.botPersonality),
      language: normalizeBotLanguage(roomCfg.language),
    };
  }

  private buildBotReasoningContext(
    room: ServerRoom,
    bot: ServerPlayer,
    now: number
  ): BotReasoningContext | undefined {
    const singleCfg = this.getSingleBotConfig(room, bot);
    const socialObs = buildBotSocialObservation({
      state: this.buildClientState(room, bot, false, now),
      allowedWriteChannels: this.getWritableChatChannels(room, bot),
      botConfig: singleCfg,
    });
    if (!socialObs) {
      return {
        difficulty: singleCfg.difficulty,
        personality: singleCfg.personality,
      };
    }
    const evidence = extractLegitimateEvidence(socialObs);
    return {
      difficulty: singleCfg.difficulty,
      personality: singleCfg.personality,
      suspicionByPlayerId: evidence.suspicionByPlayerId,
      ownSuspectIds: evidence.ownSuspectIds,
      ownClearedIds: evidence.ownClearedIds,
    };
  }

  private isAuthorizedHumanMessageForChannel(
    room: ServerRoom,
    sender: ServerPlayer,
    channel: ChatChannel
  ): boolean {
    if (sender.isBot || room.pause.isPaused) return false;
    return this.getWritableChatChannels(room, sender).includes(channel);
  }

  private getBotActiveSocialChannel(room: ServerRoom, bot: ServerPlayer): ChatChannel {
    if (room.phase === 'LOBBY') return 'lobby';
    if (room.phase === 'GAME_OVER') return 'public';
    if (!bot.isAlive) return 'ghost';
    const rec = room.roles.get(bot.id);
    if (
      rec &&
      ROLE_REGISTRY[rec.roleId].faction === 'imposter' &&
      room.settings.imposterChatEnabled &&
      (room.phase === 'NIGHT_INTRO' ||
        room.phase === 'NIGHT_ACTIONS' ||
        room.phase === 'MORNING_ANNOUNCEMENT')
    ) {
      return 'imposter';
    }
    return 'public';
  }

  private getRoomPhaseMessageCap(botCount: number, phase: GamePhase): number {
    if (phase === 'LOBBY') return Math.min(6, Math.max(2, botCount));
    if (phase === 'GAME_OVER') return Math.min(4, Math.max(1, botCount));
    if (phase === 'VOTING') return Math.min(3, Math.max(1, Math.ceil(botCount * 0.5)));
    if (phase === 'DISCUSSION') return Math.min(10, Math.max(3, botCount * 2));
    return Math.min(6, Math.max(2, botCount));
  }

  /**
   * Bounded, deterministic, server-only bot social conversation scheduler.
   * - Runs strictly inside the existing 500ms server tick (no uncontrolled timers).
   * - Completely frozen when paused.
   * - Staggers messages across bots (ROOM_BOT_MIN_GAP_MS) and caps bot-to-bot chains.
   * - Cancels pending speech automatically on phase changes, pause, restart, or bot removal.
   */
  public processBotSocial(room: ServerRoom, now = Date.now()): void {
    if (room.pause.isPaused) return;
    if (room.phase === 'ROLE_ASSIGNMENT' || room.phase === 'ROLE_BRIEFING') return;

    const bots = Array.from(room.players.values())
      .filter((p) => p.isBot)
      .sort((a, b) => a.seatIndex - b.seatIndex);
    if (bots.length === 0) {
      this.botSocialStates.delete(room.id);
      return;
    }

    const phaseKey = `${room.phase}:${room.dayNumber}`;
    let social = this.botSocialStates.get(room.id);
    if (!social) {
      social = {
        phaseKey,
        phaseMessagesTotal: 0,
        botChainLengthByChannel: createEmptyBotChainLengths(),
        lastBotMessageAt: 0,
        lastBotSenderId: null,
        lastObservedHumanMessageIdByChannel: createEmptyObservedHumanMessageIds(),
        bots: new Map(),
      };
      this.botSocialStates.set(room.id, social);
    } else if (social.phaseKey !== phaseKey) {
      social.phaseKey = phaseKey;
      social.phaseMessagesTotal = 0;
      social.botChainLengthByChannel = createEmptyBotChainLengths();
      social.lastBotSenderId = null;
      social.lastObservedHumanMessageIdByChannel = createEmptyObservedHumanMessageIds();
      for (const entry of social.bots.values()) {
        entry.messagesThisPhase = 0;
        entry.lastRepliedMessageId = null;
        entry.pendingSpeak = null;
        entry.nextEvalAt = now;
      }
    }

    // Prune removed bots
    const liveBotIds = new Set(bots.map((b) => b.id));
    for (const pid of social.bots.keys()) {
      if (!liveBotIds.has(pid)) social.bots.delete(pid);
    }

    // Track the latest authorized human message independently per channel so
    // an authorized human reply in imposter/ghost/lobby/public resets ONLY that channel's chain.
    for (const channel of SOCIAL_CHANNELS) {
      const list = room.chat[channel];
      for (let i = list.length - 1; i >= 0; i--) {
        const msg = list[i];
        if (msg.isSystem || liveBotIds.has(msg.senderId)) continue;
        const sender = room.players.get(msg.senderId);
        if (!sender || sender.isBot) continue;
        if (!this.isAuthorizedHumanMessageForChannel(room, sender, channel)) continue;
        if (msg.id !== social.lastObservedHumanMessageIdByChannel[channel]) {
          social.lastObservedHumanMessageIdByChannel[channel] = msg.id;
          social.botChainLengthByChannel[channel] = 0;
        }
        break;
      }
    }

    const roomCap = this.getRoomPhaseMessageCap(bots.length, room.phase);
    if (social.phaseMessagesTotal >= roomCap) return;

    // 1. Flush at most ONE due pending message respecting ROOM_BOT_MIN_GAP_MS
    for (const bot of bots) {
      const entry = social.bots.get(bot.id);
      if (!entry?.pendingSpeak) continue;
      if (entry.pendingSpeak.phaseKey !== phaseKey) {
        entry.pendingSpeak = null;
        continue;
      }
      if (now < entry.pendingSpeak.sendAt) continue;
      if (social.lastBotMessageAt > 0 && now - social.lastBotMessageAt < ROOM_BOT_MIN_GAP_MS) {
        return;
      }

      const pending = entry.pendingSpeak;
      entry.pendingSpeak = null;
      if (room.phaseDeadlineAt !== null && now >= room.phaseDeadlineAt - 1000) continue;

      const res = this.postInternalBotChat(room, bot.id, pending.channel, pending.body, now);
      if (res.ok) {
        entry.messagesThisPhase += 1;
        entry.lastSpokeAt = now;
        if (pending.replyToMessageId) entry.lastRepliedMessageId = pending.replyToMessageId;
        entry.recentOwnBodies.push(pending.body);
        if (entry.recentOwnBodies.length > MAX_RECENT_OWN_BODIES) {
          entry.recentOwnBodies.shift();
        }
        social.phaseMessagesTotal += 1;
        social.lastBotMessageAt = now;
        social.lastBotSenderId = bot.id;
        social.botChainLengthByChannel[pending.channel] += 1;
      }
      return;
    }

    // 2. Evaluate next eligible bot if no speech is currently pending for it
    for (const bot of bots) {
      if (room.pause.isPaused) return;
      let entry = social.bots.get(bot.id);
      if (!entry) {
        const currentRng = typeof bot.botRngState === 'number' ? bot.botRngState : (bot.botSeed ?? 1);
        const stagger = drawBotThinkDelayMs(currentRng, 2_200, 6_500);
        bot.botRngState = stagger.nextRngState;
        entry = {
          recentOwnBodies: [],
          messagesThisPhase: 0,
          lastSpokeAt: null,
          lastRepliedMessageId: null,
          nextEvalAt: now + stagger.delayMs,
          pendingSpeak: null,
        };
        social.bots.set(bot.id, entry);
      }
      if (entry.pendingSpeak || now < entry.nextEvalAt) continue;

      const writable = this.getWritableChatChannels(room, bot);
      if (writable.length === 0) {
        entry.nextEvalAt = now + 2_500;
        continue;
      }

      try {
        const singleCfg = this.getSingleBotConfig(room, bot);
        const obs = buildBotSocialObservation({
          state: this.buildClientState(room, bot, false, now),
          allowedWriteChannels: writable,
          botConfig: singleCfg,
        });
        if (!obs) {
          entry.nextEvalAt = now + 3_000;
          continue;
        }

        const activeChannel = this.getBotActiveSocialChannel(room, bot);
        const memory: BotSocialMemorySnapshot = {
          recentOwnBodies: entry.recentOwnBodies,
          messagesThisPhase: entry.messagesThisPhase,
          phaseMessagesTotal: social.phaseMessagesTotal,
          lastSpokeAt: entry.lastSpokeAt,
          lastRepliedMessageId: entry.lastRepliedMessageId,
          botChainLength: social.botChainLengthByChannel[activeChannel],
          lastBotSenderId: social.lastBotSenderId,
        };

        const currentRng = typeof bot.botRngState === 'number' ? bot.botRngState : (bot.botSeed ?? 1);
        const decision = decideBotConversation(obs, memory, currentRng, now, MAX_BOT_CHAIN_LENGTH);
        bot.botRngState = decision.nextRngState;

        if (decision.kind === 'speak') {
          const desiredAt = now + decision.delayMs;
          const sendAt =
            room.phaseDeadlineAt !== null
              ? Math.min(desiredAt, Math.max(now, room.phaseDeadlineAt - 1_500))
              : desiredAt;
          entry.pendingSpeak = {
            channel: decision.channel,
            body: decision.body,
            sendAt,
            phaseKey,
            ...(decision.replyToMessageId ? { replyToMessageId: decision.replyToMessageId } : {}),
          };
          entry.nextEvalAt = sendAt + 2_000;
        } else if (decision.kind === 'wait') {
          entry.nextEvalAt = now + Math.max(1_000, decision.waitMs);
        } else {
          entry.nextEvalAt = now + 4_500;
        }
      } catch (err) {
        console.error(
          `[Bots] Social evaluation error for ${bot.name} in ${room.code}:`,
          err instanceof Error ? err.message : String(err)
        );
        entry.nextEvalAt = now + 5_000;
      }
    }
  }

  private handleTransientBotFailure(
    sched: BotActionSchedule,
    now: number,
    deadlineAt: number | null
  ): void {
    sched.lastErrorKind = 'transient';
    sched.transientAttempts += 1;
    // Bounded policy: max 2 retries (3 total attempts) with 500ms -> 1000ms backoff
    if (sched.transientAttempts > 2) {
      sched.status = 'retry_exhausted';
      return;
    }
    const backoffMs = sched.transientAttempts === 1 ? 500 : 1000;
    const nextRetryAt = now + backoffMs;
    if (deadlineAt !== null && nextRetryAt >= deadlineAt) {
      sched.status = 'retry_exhausted';
      return;
    }
    sched.nextRetryAt = nextRetryAt;
  }

  private enterRoleBriefing(room: ServerRoom, now: number): void {
    assertTransition(room.phase, 'ROLE_BRIEFING');
    room.phase = 'ROLE_BRIEFING';
    room.dayNumber = 1; // Approved decision #5
    room.phaseStartedAt = now;
    room.phaseDeadlineAt = null; // Untimed: waits until all eligible humans confirm ready
    room.nightStepDeadlineAt = null;
    for (const p of room.players.values()) {
      p.isReady = Boolean(p.isBot);
    }
    this.pushNarrator(room, buildRoleBriefingNarration(this.nextId('nar')));
    if (this.areAllBriefingPlayersReady(room)) {
      this.enterNightIntro(room, now);
      return;
    }
    this.emit(room);
  }

  private enterNightIntro(room: ServerRoom, now: number): void {
    assertTransition(room.phase, 'NIGHT_INTRO');
    room.phase = 'NIGHT_INTRO';
    room.phaseStartedAt = now;
    room.phaseDeadlineAt = now + room.settings.nightIntroDurationSec * 1000;
    room.nightActions = [];
    room.nightSilenceIds = new Set();
    room.nightSkippedPromptIds = new Set();
    room.cameFromMorning = false;
    this.pushNarrator(room, buildNightIntroNarration(this.nextId('nar'), room.dayNumber));
    this.emit(room);
  }

  private enterNightActions(room: ServerRoom, now: number): void {
    assertTransition(room.phase, 'NIGHT_ACTIONS');
    room.phase = 'NIGHT_ACTIONS';
    room.phaseStartedAt = now;
    room.nightQueue = this.buildNightQueue(room);
    room.nightQueueIndex = 0;
    room.nightPulseCounter += 1;
    room.pendingAdvanceAfterSubmitTimer = null;
    room.nightSkippedPromptIds = new Set();

    // Single shared night countdown — remains active even if everyone submits early or zero actors exist.
    room.phaseDeadlineAt = now + room.settings.nightActionDurationSec * 1000;
    room.nightStepDeadlineAt = null;

    this.pushNarrator(
      room,
      buildNeutralNightActionNarration(this.nextId('nar'), room.dayNumber, room.nightPulseCounter)
    );
    this.emit(room);
  }

  private enterNightResolution(room: ServerRoom, now: number): void {
    assertTransition(room.phase, 'NIGHT_RESOLUTION');
    room.phase = 'NIGHT_RESOLUTION';
    room.nightStepDeadlineAt = null;
    room.pendingAdvanceAfterSubmitTimer = null;

    const skippedPrompts = this.getNightSkippedPromptIds(room);
    const skippedActionKeys = this.getSkippedNightActionKeys(room.nightQueue, skippedPrompts);
    room.nightActions = room.nightActions.filter((a) => {
      if (a.nightNumber !== room.dayNumber) return true;
      return !a.skipped && !skippedActionKeys.has(`${a.actorId}:${a.actionType}`);
    });
    const currentNightActions = room.nightActions.filter(
      (a) => a.nightNumber === room.dayNumber
    );
    const rolesForResolution = new Map(
      Array.from(room.roles.entries()).map(([playerId, rec]) => [
        playerId,
        {
          ...rec,
          ...(rec.executionerTargetIds ? { executionerTargetIds: [...rec.executionerTargetIds] } : {}),
          ...(rec.executionerCompletedTargetIds
            ? { executionerCompletedTargetIds: [...rec.executionerCompletedTargetIds] }
            : {}),
        },
      ])
    );

    const resolution = resolveNight({
      nightNumber: room.dayNumber,
      players: Array.from(room.players.values()).map((p) => ({
        id: p.id,
        name: p.name,
        isAlive: p.isAlive,
      })),
      roles: rolesForResolution,
      actions: currentNightActions,
      revealRoleOnElimination: room.settings.revealRoleOnElimination,
      lastNightClueFallback: room.lastNightSummaryClue,
      now,
    });

    // Commit ability usage, cooldowns, and instinct card consumption strictly once per final
    // non-skipped, non-silenced action (silenced players never lose charges or cooldowns).
    const committedActors = new Set<string>();
    for (let i = currentNightActions.length - 1; i >= 0; i -= 1) {
      const action = currentNightActions[i];
      const key = `${action.actorId}:${action.actionType}`;
      if (committedActors.has(key)) continue;
      const queueItem = room.nightQueue.find(
        (q) => q.actorId === action.actorId && q.actionType === action.actionType
      );
      if (action.skipped || queueItem?.skipped || (queueItem && skippedPrompts.has(queueItem.promptId))) {
        committedActors.add(key);
        continue;
      }
      if (resolution.silencedPlayerIds.has(action.actorId)) {
        committedActors.add(key);
        continue;
      }
      const actor = room.players.get(action.actorId);
      const rec = room.roles.get(action.actorId);
      if (!actor?.isAlive || !rec) continue;

      if (action.actionType === 'role_ability' && action.targetId !== null) {
        const def = ROLE_REGISTRY[rec.roleId];
        const target = room.players.get(action.targetId);
        if (!target) continue;
        if (def.targetRequirement === 'dead_any' ? target.isAlive : !target.isAlive) continue;
        if (def.targetRequirement === 'alive_other' && target.id === actor.id) continue;
        if (rec.roleId === 'assassin') {
          if (room.dayNumber === 1) continue;
          const targetRec = room.roles.get(target.id);
          if (targetRec && ROLE_REGISTRY[targetRec.roleId].faction === 'imposter') continue;
        }
        committedActors.add(key);
        if (def.noConsecutiveRepeat) rec.lastProtectedTargetId = action.targetId;
        if (def.usesPerMatch !== undefined && rec.usesRemaining !== undefined) {
          // Bodyguard charge is consumed ONLY when an actual interception occurs
          if (rec.roleId !== 'bodyguard' || resolution.bodyguardInterceptedActorIds.has(action.actorId)) {
            rec.usesRemaining = Math.max(0, rec.usesRemaining - 1);
          }
        }
        if (def.cooldownNights) rec.lastUsedNight = room.dayNumber;
      } else if (action.actionType === 'instinct_card' && !rec.instinctCardUsed) {
        committedActors.add(key);
        rec.instinctCardUsed = true;
      }
    }

    room.lastNightSummaryClue = resolution.lastNightSummaryClue;
    room.nightSilenceIds = resolution.silencedPlayerIds;

    // Record strictly neutral aggregate night mechanics for Forgotten Evidence clue synthesis
    const assassinKillTargets = currentNightActions.filter(
      (a) =>
        !a.skipped &&
        !resolution.silencedPlayerIds.has(a.actorId) &&
        a.actionType === 'role_ability' &&
        a.roleId === 'assassin' &&
        a.targetId !== null
    );
    const hadDoctorOrGuardSave =
      resolution.bodyguardInterceptedActorIds.size > 0 ||
      (room.dayNumber >= 2 &&
        assassinKillTargets.some(
          (a) => a.targetId !== null && !resolution.deaths.some((d) => d.playerId === a.targetId)
        ));
    recordNightLedgerFacts(room, {
      nightNumber: room.dayNumber,
      hadSave: hadDoctorOrGuardSave,
      hadSilence: resolution.silencedPlayerIds.size > 0,
      hadDeception: resolution.manipulatedPlayerIds.size > 0,
      hadMultiStrike: assassinKillTargets.length >= 2,
      deathCount: resolution.deaths.length,
    });

    // Apply deaths and transfer fallen guests into Ghost Realm upon Dawn
    const nightDeadIds = new Set<string>();
    if (!room.ghostEnteredPlayerIds) room.ghostEnteredPlayerIds = new Set();
    for (const d of resolution.deaths) {
      const target = room.players.get(d.playerId);
      const rec = room.roles.get(d.playerId);
      if (!target) continue;
      target.isAlive = false;
      target.eliminationReason = d.reason;
      target.eliminatedDay = room.dayNumber;
      nightDeadIds.add(d.playerId);
      room.ghostEnteredPlayerIds.add(d.playerId);
      if (room.settings.revealRoleOnElimination && rec) {
        target.revealedRole = rec.roleId;
        target.revealedFaction = ROLE_REGISTRY[rec.roleId].faction;
      }
    }
    // Guarantee every newly fallen night victim (attack or bodyguard sacrifice) receives Ghost tasks at Dawn
    for (const deadId of nightDeadIds) {
      ensureGhostTasksAssigned(room, deadId, now);
    }

    // Replace any Executioner mark killed by night attack or bodyguard sacrifice immediately
    if (nightDeadIds.size > 0) {
      const replacements = replaceFallenExecutionerTargets({
        roles: room.roles,
        players: Array.from(room.players.values()).map((p) => ({ id: p.id, isAlive: p.isAlive })),
        eliminatedPlayerIds: nightDeadIds,
        rng: secureRandomFloat,
      });
      for (const rep of replacements) {
        const fallenName = room.players.get(rep.replacedTargetId)?.name ?? 'Your mark';
        const nextName = rep.replacementTargetId
          ? room.players.get(rep.replacementTargetId)?.name ?? 'another guest'
          : null;
        this.addPrivateEvent(room, rep.executionerId, {
          id: this.nextId('pe'),
          type: 'info',
          title: 'Mark Replaced',
          message: nextName
            ? `${fallenName} fell before daytime voting. Your replacement mark is ${nextName}.`
            : `${fallenName} fell before daytime voting, leaving no additional replacement marks available.`,
          nightNumber: room.dayNumber,
          timestamp: now,
        });
      }
    }

    // Deliver private results strictly to authorized recipients
    for (const [playerId, events] of resolution.privateEventsByPlayer.entries()) {
      for (const ev of events) {
        this.addPrivateEvent(room, playerId, ev);
      }
    }

    // Assassin elimination ends the match at VICTORY_CHECK instead of promoting a helper.

    // Move directly to MORNING_ANNOUNCEMENT
    assertTransition('NIGHT_RESOLUTION', 'MORNING_ANNOUNCEMENT');
    room.phase = 'MORNING_ANNOUNCEMENT';
    room.phaseStartedAt = now;
    room.phaseDeadlineAt = now + room.settings.morningDurationSec * 1000;
    room.cameFromMorning = true;

    this.pushNarrator(
      room,
      buildMorningAnnouncementNarration(
        this.nextId('nar'),
        room.dayNumber,
        resolution.deaths.map((d) => {
          const rec = room.roles.get(d.playerId);
          // Trigger strictly for direct Assassin night attacks on explicit significant Crew roles (NOT bodyguard sacrifice).
          const significance: 'standard' | 'key_crew_loss' =
            d.reason === 'night_attack' && isSignificantCrewRole(rec?.roleId)
              ? 'key_crew_loss'
              : 'standard';
          return {
            name: d.playerName,
            revealedRoleName: d.revealedRoleName,
            reason: d.reason,
            significance,
          };
        })
      )
    );
    this.emit(room);
  }

  private checkVictoryAfterMorning(room: ServerRoom, now: number): void {
    assertTransition(room.phase, 'VICTORY_CHECK');
    room.phase = 'VICTORY_CHECK';
    room.phaseStartedAt = now;
    room.phaseDeadlineAt = null;

    const result = evaluateVictory({
      players: Array.from(room.players.values()),
      roles: room.roles,
      priorIndependentWinners: room.independentWinners,
    });
    room.independentWinners = result.independentWinners;

    if (result.isGameOver) {
      assertTransition('VICTORY_CHECK', 'GAME_OVER');
      this.finalizeGameOver(room, result, now);
      return;
    }

    assertTransition('VICTORY_CHECK', 'DISCUSSION');
    room.phase = 'DISCUSSION';
    room.cameFromMorning = false;
    room.phaseStartedAt = now;
    room.phaseDeadlineAt = now + room.settings.discussionDurationSec * 1000;
    this.pushNarrator(room, buildDiscussionNarration(this.nextId('nar'), room.dayNumber));
    this.emit(room);
  }

  private enterVoting(room: ServerRoom, now: number): void {
    assertTransition(room.phase, 'VOTING');
    room.phase = 'VOTING';
    room.phaseStartedAt = now;
    // Untimed voting: strictly null deadline; closes once all eligible non-abandoned voters submit.
    room.phaseDeadlineAt = null;
    room.votes = new Map();
    room.abandonedVoterIds = new Set();
    room.lastVoteSummary = undefined;
    this.pushNarrator(room, buildVotingNarration(this.nextId('nar'), room.dayNumber));
    this.emit(room);
  }

  private enterExecution(room: ServerRoom, now: number): void {
    assertTransition(room.phase, 'EXECUTION');
    room.phase = 'EXECUTION';
    room.phaseStartedAt = now;
    room.phaseDeadlineAt = now + room.settings.executionDurationSec * 1000;
    room.judgment = null;

    // Snapshot every player alive when voting concludes BEFORE marking any victim eliminated,
    // so the anonymous tally popup includes every living candidate (including 0-vote players).
    const alivePlayersAtClose = Array.from(room.players.values())
      .filter((p) => p.isAlive)
      .sort((a, b) => a.seatIndex - b.seatIndex);
    const aliveIds = new Set(alivePlayersAtClose.map((p) => p.id));

    const tally = tallyVotes({
      votes: Array.from(room.votes.values()),
      alivePlayerIds: aliveIds,
      tieEliminatesNobody: true,
    });

    const candidateResults: CandidateVoteResultDTO[] = alivePlayersAtClose
      .map((p) => ({
        playerId: p.id,
        playerName: p.name,
        avatar: p.avatar,
        seatIndex: p.seatIndex,
        votes: tally.countsByTarget.get(p.id) ?? 0,
        isEliminated: tally.eliminatedPlayerId === p.id,
      }))
      .sort((a, b) => b.votes - a.votes || a.seatIndex - b.seatIndex);

    let eliminatedInfo: {
      name: string;
      revealedRoleName?: string;
      revealedFaction?: Faction;
    } | null = null;

    if (tally.eliminatedPlayerId) {
      const victim = room.players.get(tally.eliminatedPlayerId);
      const rec = room.roles.get(tally.eliminatedPlayerId);
      if (victim && victim.isAlive && rec) {
        victim.isAlive = false;
        victim.eliminationReason = 'day_vote';
        victim.eliminatedDay = room.dayNumber;
        if (room.settings.revealRoleOnElimination) {
          victim.revealedRole = rec.roleId;
          victim.revealedFaction = ROLE_REGISTRY[rec.roleId].faction;
        }
        eliminatedInfo = {
          name: victim.name,
          revealedRoleName: room.settings.revealRoleOnElimination
            ? ROLE_REGISTRY[rec.roleId].name
            : undefined,
          revealedFaction: room.settings.revealRoleOnElimination
            ? ROLE_REGISTRY[rec.roleId].faction
            : undefined,
        };
      }
    }

    room.lastVoteSummary = {
      dayNumber: room.dayNumber,
      eliminatedPlayerId: tally.eliminatedPlayerId,
      eliminatedPlayerName: eliminatedInfo?.name ?? null,
      revealedRoleName: eliminatedInfo?.revealedRoleName,
      revealedFaction: eliminatedInfo?.revealedFaction,
      wasTie: tally.wasTie,
      totalVotes: tally.totalVotes,
      abstainCount: tally.abstainCount,
      candidateResults,
    };

    // Check independent Joker / Multi-Target Executioner objectives right after daytime elimination
    const victoryCheck = evaluateVictory({
      players: Array.from(room.players.values()),
      roles: room.roles,
      votedOutPlayerId: tally.eliminatedPlayerId,
      priorIndependentWinners: room.independentWinners,
    });
    room.independentWinners = victoryCheck.independentWinners;

    if (victoryCheck.jokerJustWonPlayerId) {
      this.addPrivateEvent(room, victoryCheck.jokerJustWonPlayerId, {
        id: this.nextId('pe'),
        type: 'victory_status',
        title: 'Last Laugh Achieved',
        message: 'The council voted you out. You have fulfilled your independent objective.',
        nightNumber: room.dayNumber,
        timestamp: now,
      });
    }

    for (const prog of victoryCheck.executionerProgressUpdates ?? []) {
      const execRec = room.roles.get(prog.playerId);
      if (execRec) {
        const completed = [...(execRec.executionerCompletedTargetIds ?? [])];
        if (!completed.includes(prog.eliminatedTargetId)) {
          completed.push(prog.eliminatedTargetId);
        }
        execRec.executionerCompletedTargetIds = completed;
        const activeTargets =
          execRec.executionerTargetIds && execRec.executionerTargetIds.length > 0
            ? execRec.executionerTargetIds
            : execRec.executionerTargetId
            ? [execRec.executionerTargetId]
            : [];
        execRec.executionerTargetId = activeTargets.find((id) => !completed.includes(id));
      }

      this.addPrivateEvent(room, prog.playerId, {
        id: this.nextId('pe'),
        type: prog.justWon ? 'victory_status' : 'info',
        title: prog.justWon
          ? 'Contract Fulfilled'
          : `Mark Eliminated (${prog.completedCount}/${prog.quota})`,
        message: prog.justWon
          ? `All ${prog.quota} marked targets have been voted out while you survived. You claim an independent victory.`
          : `${eliminatedInfo?.name ?? 'Your marked target'} was voted out by the council (${prog.completedCount}/${prog.quota} completed).`,
        nightNumber: room.dayNumber,
        timestamp: now,
      });
    }

    // Assassin elimination transitions to VICTORY_CHECK -> GAME_OVER (Crew victory); no helper promotion.

    if (room.settings.gameMode === '3d') {
      const resultsStartedAt = now;
      const resultsEndsAt = now + VOTING_RESULTS_REVEAL_MS;
      const elimId = tally.eliminatedPlayerId;
      if (elimId) {
        const exileStartsAt = resultsEndsAt;
        const exileEndsAt = exileStartsAt + EXILE_CINEMATIC_MS;
        room.phaseDeadlineAt = exileEndsAt;
        room.judgment = {
          eventId: `judgment-${room.sessionId}-d${room.dayNumber}-${elimId}`,
          stage: 'results',
          resultsStartedAt,
          resultsEndsAt,
          exileStartsAt,
          exileEndsAt,
          exileDurationMs: EXILE_CINEMATIC_MS,
          exilePlayerId: elimId,
        };
      } else {
        room.phaseDeadlineAt = resultsEndsAt;
        room.judgment = {
          eventId: `judgment-${room.sessionId}-d${room.dayNumber}-none`,
          stage: 'results',
          resultsStartedAt,
          resultsEndsAt,
          exileStartsAt: null,
          exileEndsAt: null,
          exileDurationMs: 0,
          exilePlayerId: null,
        };
      }
    } else {
      room.judgment = null;
    }

    this.pushNarrator(
      room,
      buildExecutionNarration(this.nextId('nar'), room.dayNumber, eliminatedInfo, tally.wasTie)
    );
    this.emit(room);
  }

  private checkVictoryAfterExecution(room: ServerRoom, now: number): void {
    assertTransition(room.phase, 'VICTORY_CHECK');
    room.phase = 'VICTORY_CHECK';
    room.phaseStartedAt = now;
    room.phaseDeadlineAt = null;
    room.judgment = null;

    const result = evaluateVictory({
      players: Array.from(room.players.values()),
      roles: room.roles,
      priorIndependentWinners: room.independentWinners,
    });
    room.independentWinners = result.independentWinners;

    if (result.isGameOver) {
      assertTransition('VICTORY_CHECK', 'GAME_OVER');
      this.finalizeGameOver(room, result, now);
      return;
    }

    // Transfer any newly exiled / eliminated participant cleanly into Ghost Realm after Judgment ends
    if (!room.ghostEnteredPlayerIds) room.ghostEnteredPlayerIds = new Set();
    for (const p of room.players.values()) {
      if (!p.isAlive) {
        room.ghostEnteredPlayerIds.add(p.id);
        ensureGhostTasksAssigned(room, p.id, now);
      }
    }

    // Clear stale voting tally summary before entering the next night cycle
    room.lastVoteSummary = undefined;
    room.dayNumber += 1;
    assertTransition('VICTORY_CHECK', 'NIGHT_INTRO');
    room.phase = 'NIGHT_INTRO';
    room.phaseStartedAt = now;
    room.phaseDeadlineAt = now + room.settings.nightIntroDurationSec * 1000;
    room.nightActions = [];
    room.nightSilenceIds = new Set();
    room.cameFromMorning = false;
    this.pushNarrator(room, buildNightIntroNarration(this.nextId('nar'), room.dayNumber));
    this.emit(room);
  }

  private finalizeGameOver(
    room: ServerRoom,
    result: ReturnType<typeof evaluateVictory>,
    now: number
  ): void {
    assertTransition(room.phase, 'GAME_OVER');
    room.phase = 'GAME_OVER';
    room.phaseStartedAt = now;
    room.phaseDeadlineAt = null;
    room.nightStepDeadlineAt = null;
    room.pendingAdvanceAfterSubmitTimer = null;
    room.judgment = null;
    room.pause = createInitialPauseRecord();

    // Reveal all identities strictly at GAME_OVER
    for (const p of room.players.values()) {
      const rec = room.roles.get(p.id);
      if (rec) {
        p.revealedRole = rec.roleId;
        p.revealedFaction = ROLE_REGISTRY[rec.roleId].faction;
      }
    }

    room.victory = buildVictorySummary({
      players: Array.from(room.players.values()),
      roles: room.roles,
      result,
      totalDays: room.dayNumber,
      endedAt: now,
    });
    this.pushNarrator(
      room,
      buildGameOverNarration(this.nextId('nar'), result.winningFaction, result.reason, room.dayNumber)
    );
    this.emit(room);
  }

  private toPublicPlayer(p: ServerPlayer, room?: ServerRoom): PublicPlayer {
    const pub: PublicPlayer = {
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      isHost: p.isHost,
      isReady: p.isReady,
      isAlive: p.isAlive,
      isConnected: p.isConnected,
      seatIndex: p.seatIndex,
      joinedAt: p.joinedAt,
    };
    if (p.revealedRole) pub.revealedRole = p.revealedRole;
    if (p.revealedFaction) pub.revealedFaction = p.revealedFaction;
    if (p.eliminationReason) pub.eliminationReason = p.eliminationReason;
    if (p.eliminatedDay !== undefined) pub.eliminatedDay = p.eliminatedDay;
    if (p.isBot) {
      pub.isBot = true;
    }
    if (room?.phase === 'ROLE_BRIEFING') {
      pub.briefingReady = p.isBot ? true : p.isReady;
    }
    if (room?.phase === 'VOTING' && room.abandonedVoterIds?.has(p.id)) {
      pub.votingAbandoned = true;
    }
    return pub;
  }

  /**
   * Builds a strictly privacy-isolated ClientGameState tailored for one specific viewer.
   * NO secret role, NO active night actor, NO unauthorized chat, NO individual vote leaks!
   */
  public buildClientState(
    room: ServerRoom,
    player: ServerPlayer | null,
    isDisplayMode: boolean,
    now = Date.now()
  ): ClientGameState {
    const players = Array.from(room.players.values())
      .sort((a, b) => a.seatIndex - b.seatIndex)
      .map((p) => this.toPublicPlayer(p, room));

    const self = player ? this.toPublicPlayer(player, room) : null;

    // Private role ONLY for self, NEVER in Lobby, NEVER for Display mode, NEVER for other players
    let privateRole: PrivateRolePayload | null = null;
    if (player && !isDisplayMode && room.phase !== 'LOBBY') {
      const rec = room.roles.get(player.id);
      if (rec) {
        const def = ROLE_REGISTRY[rec.roleId];
        let cooldownRemainingNights: number | undefined;
        if (def.cooldownNights) {
          if (rec.lastUsedNight !== undefined) {
            const isDaytime =
              room.phase === 'MORNING_ANNOUNCEMENT' ||
              room.phase === 'DISCUSSION' ||
              room.phase === 'VOTING' ||
              room.phase === 'EXECUTION';
            const referenceNight = isDaytime ? room.dayNumber + 1 : room.dayNumber;
            cooldownRemainingNights = Math.max(
              0,
              rec.lastUsedNight + def.cooldownNights + 1 - referenceNight
            );
          } else {
            cooldownRemainingNights = 0;
          }
        }
        privateRole = {
          roleId: rec.roleId,
          roleName: def.name,
          faction: def.faction,
          description: def.description,
          abilityName: def.abilityName,
          abilityDescription: def.abilityDescription,
          winCondition: def.winCondition,
          specialInstructions: def.specialInstructions,
          usesRemaining: rec.usesRemaining,
          cooldownRemainingNights,
          lastProtectedTargetId: rec.lastProtectedTargetId,
          silencedThisNight: room.nightSilenceIds.has(player.id),
          promotedToAssassin: rec.promotedToAssassin,
        };
        if (rec.instinctCardId) {
          const card = INSTINCT_CARD_REGISTRY[rec.instinctCardId];
          privateRole.instinctCard = {
            id: card.id,
            name: card.name,
            description: card.description,
            used: rec.instinctCardUsed,
          };
        }
        if (rec.roleId === 'executioner') {
          const completedIds = rec.executionerCompletedTargetIds ?? [];
          const completedSet = new Set(completedIds);
          const rawTargetIds =
            rec.executionerTargetIds && rec.executionerTargetIds.length > 0
              ? rec.executionerTargetIds
              : rec.executionerTargetId
              ? [rec.executionerTargetId]
              : [];
          const allTrackedIds = [...completedIds];
          for (const id of rawTargetIds) {
            if (!allTrackedIds.includes(id)) allTrackedIds.push(id);
          }
          const primaryId =
            rawTargetIds.find((id) => !completedSet.has(id)) ??
            rec.executionerTargetId ??
            allTrackedIds[0];
          const quota =
            rec.executionerQuota ?? (rawTargetIds.length > 0 ? rawTargetIds.length : 1);

          privateRole.executionerQuota = quota;
          privateRole.executionerCompletedCount = completedIds.length;
          privateRole.executionerCompletedTargetIds = [...completedIds];
          privateRole.executionerTargets = allTrackedIds.map((targetId) => {
            const tp = room.players.get(targetId);
            const status: 'alive' | 'voted_out' | 'replaced' | 'eliminated' = completedSet.has(targetId)
              ? 'voted_out'
              : tp && !tp.isAlive
              ? 'eliminated'
              : 'alive';
            return {
              playerId: targetId,
              playerName: tp?.name ?? 'Unknown Guest',
              status,
            };
          });
          if (primaryId) {
            privateRole.executionerTargetId = primaryId;
            privateRole.executionerTargetName = room.players.get(primaryId)?.name;
          }
        } else if (rec.executionerTargetId) {
          privateRole.executionerTargetId = rec.executionerTargetId;
          privateRole.executionerTargetName = room.players.get(rec.executionerTargetId)?.name;
        }
        if (def.faction === 'imposter' && player.isAlive) {
          privateRole.fellowImposters = Array.from(room.players.values())
            .filter((other) => {
              if (other.id === player.id) return false;
              const oRec = room.roles.get(other.id);
              return oRec && ROLE_REGISTRY[oRec.roleId].faction === 'imposter';
            })
            .sort((a, b) => a.seatIndex - b.seatIndex)
            .map((other) => {
              const oRec = room.roles.get(other.id)!;
              const oDef = ROLE_REGISTRY[oRec.roleId];
              return {
                id: other.id,
                name: other.name,
                roleId: oRec.roleId,
                roleName: oDef.name,
                faction: oDef.faction,
                isAlive: other.isAlive,
              };
            });
        }
      }
    }

    // Simultaneous private night prompts for ALL eligible living actors during NIGHT_ACTIONS
    let activePrompt: PrivateActionPrompt | null = null;
    if (
      player &&
      !isDisplayMode &&
      player.isAlive &&
      room.phase === 'NIGHT_ACTIONS' &&
      !room.pause.isPaused
    ) {
      const current = room.nightQueue.find((q) => q.actorId === player.id);
      if (current) {
        const rec = room.roles.get(player.id);
        if (rec) {
          const alreadySubmitted = room.nightActions.find(
            (a) =>
              a.nightNumber === room.dayNumber &&
              a.actorId === player.id &&
              a.actionType === current.actionType
          );
          const alreadySkipped = Boolean(
            current.skipped || room.nightSkippedPromptIds?.has(current.promptId)
          );

          if (current.actionType === 'role_ability') {
            const def = ROLE_REGISTRY[rec.roleId];
            const eligibleTargets = Array.from(room.players.values())
              .filter((t) => {
                if (def.targetRequirement === 'dead_any') return !t.isAlive;
                if (!t.isAlive) return false;
                if (def.targetRequirement === 'alive_other' && t.id === player.id) return false;
                if (rec.roleId === 'assassin') {
                  const tRec = room.roles.get(t.id);
                  if (tRec && ROLE_REGISTRY[tRec.roleId].faction === 'imposter') return false;
                }
                if (def.noConsecutiveRepeat && rec.lastProtectedTargetId === t.id) return false;
                return true;
              })
              .sort((a, b) => a.seatIndex - b.seatIndex)
              .map((t) => ({ id: t.id, name: t.name, avatar: t.avatar }));

            activePrompt = {
              promptId: current.promptId,
              nightNumber: room.dayNumber,
              actionType: 'role_ability',
              roleId: rec.roleId,
              title: def.abilityName,
              instruction: def.abilityDescription,
              deadlineAt: room.phaseDeadlineAt,
              eligibleTargets,
              requiresTarget: def.targetRequirement !== 'none',
              allowsSkip: true,
              submitted: Boolean(alreadySubmitted || alreadySkipped),
              skipped: alreadySkipped,
              submittedTargetId: alreadySkipped ? null : (alreadySubmitted?.targetId ?? null),
            };
          } else if (current.actionType === 'instinct_card' && rec.instinctCardId) {
            const card = INSTINCT_CARD_REGISTRY[rec.instinctCardId];
            const eligibleTargets = card.requiresTarget
              ? Array.from(room.players.values())
                  .filter((t) => t.isAlive && t.id !== player.id)
                  .sort((a, b) => a.seatIndex - b.seatIndex)
                  .map((t) => ({ id: t.id, name: t.name, avatar: t.avatar }))
              : [];

            activePrompt = {
              promptId: current.promptId,
              nightNumber: room.dayNumber,
              actionType: 'instinct_card',
              instinctCardId: card.id,
              title: `Instinct Card · ${card.name}`,
              instruction: card.description,
              deadlineAt: room.phaseDeadlineAt,
              eligibleTargets,
              requiresTarget: card.requiresTarget,
              allowsSkip: true,
              allowMessage: card.id === 'anonymous_tip',
              submitted: Boolean(alreadySubmitted || alreadySkipped),
              skipped: alreadySkipped,
              submittedTargetId: alreadySkipped ? null : (alreadySubmitted?.targetId ?? null),
              submittedMessage: alreadySkipped ? undefined : alreadySubmitted?.message,
            };
          }
        }
      }
    }

    // Isolated chat channels
    const allowedChatChannels = this.getAllowedReadChatChannels(room, player);
    const chat: Record<ChatChannel, ChatMessageDTO[]> = {
      lobby: allowedChatChannels.includes('lobby') ? room.chat.lobby : [],
      public: allowedChatChannels.includes('public') ? room.chat.public : [],
      imposter: allowedChatChannels.includes('imposter') ? room.chat.imposter : [],
      ghost: allowedChatChannels.includes('ghost') ? room.chat.ghost : [],
    };

    // Pause permissions strictly computed on server
    const initiatorConnected = room.pause.pausedByPlayerId
      ? room.players.get(room.pause.pausedByPlayerId)?.isConnected ?? false
      : false;

    const pauseDTO = {
      isPaused: room.pause.isPaused,
      pausedByPlayerId: room.pause.pausedByPlayerId,
      pausedByName: room.pause.pausedByName,
      pausedAt: room.pause.pausedAt,
      pausedFromPhase: room.pause.pausedFromPhase,
      pausedRemainingMs: room.pause.pausedRemainingMs,
      pauseVersion: room.pause.pauseVersion,
      canResume: player
        ? canPlayerResume({ pause: room.pause, playerId: player.id, isHost: player.isHost })
        : false,
      initiatorConnected,
    };

    // Secret voting status (NEVER reveals who voted for whom)
    let voteStatus: VoteStatusDTO | null = null;
    if (room.phase === 'VOTING' || room.phase === 'EXECUTION' || room.phase === 'GAME_OVER') {
      const abandonedCount = room.abandonedVoterIds?.size ?? 0;
      const eligibleVotersCount = this.getEligibleVoters(room).length;
      const myVote = player ? room.votes.get(player.id) : undefined;
      const rec = player ? room.roles.get(player.id) : undefined;
      const playerAbandoned = Boolean(player && room.abandonedVoterIds?.has(player.id));
      voteStatus = {
        votingOpen: room.phase === 'VOTING' && !room.pause.isPaused && !playerAbandoned,
        myVoteTargetId: myVote?.targetId ?? null,
        hasVoted: Boolean(myVote),
        votesCastCount: room.votes.size,
        eligibleVotersCount,
        abandonedVotersCount: abandonedCount,
        voteWeight: rec ? ROLE_REGISTRY[rec.roleId].voteWeight : 1,
        tallySummary: room.phase !== 'VOTING' ? room.lastVoteSummary : undefined,
      };
    }

    return {
      roomCode: room.code,
      roomId: room.id,
      phase: room.phase,
      dayNumber: room.dayNumber,
      revision: room.revision,
      serverTime: now,
      phaseStartedAt: room.phaseStartedAt,
      phaseDeadlineAt: room.pause.isPaused ? null : room.phaseDeadlineAt,
      isDisplayMode,
      settings: (() => {
        const clean = { ...(room.settings as unknown as Record<string, unknown>) };
        delete clean._ghost_realm_state;
        delete clean._ghost_evidence_state;
        delete clean.qa_bots;
        delete clean.qa_bot_match;
        delete clean.qa_bot_language;
        return {
          ...(clean as unknown as RoomSettings),
          gameMode: normalizeGameMode(room.settings?.gameMode),
        };
      })(),
      players,
      self,
      pause: pauseDTO,
      narrator: room.narrator,
      narratorHistory: room.narratorHistory,
      privateRole,
      activePrompt,
      privateEvents: player && !isDisplayMode ? room.privateEvents.get(player.id) ?? [] : [],
      voteStatus,
      judgment:
        room.phase === 'EXECUTION' && room.settings.gameMode === '3d' && room.judgment
          ? { ...room.judgment }
          : null,
      forgottenEvidence: buildForgottenEvidenceClientDTO(room, player, isDisplayMode),
      allowedChatChannels,
      chat,
      victory: room.phase === 'GAME_OVER' ? room.victory : null,
      // Neutral boolean ONLY for the player who owns activePrompt (never exposed for others!)
      hasNightActionPending: Boolean(activePrompt && !activePrompt.submitted),
      isQaBotMatch: Boolean(room.hasBotParticipants),
      ...(player && !isDisplayMode && !player.isBot && player.isHost
        ? { hostBotConfig: this.getRoomBotConfig(room) }
        : {}),
    };
  }
}

export const canPauseNow = canPauseInPhase;
