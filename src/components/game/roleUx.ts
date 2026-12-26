import type {
  ClientGameState,
  PrivateRolePayload,
  PublicPlayer,
  RoleId,
} from '../../../shared/types.ts';
import {
  INSTINCT_CARD_REGISTRY,
  ROLE_REGISTRY,
} from '../../../game/roles/roleRegistry.ts';

export type RoleStatusBadge =
  | 'Ready'
  | 'Confirmed'
  | 'Passed'
  | 'Truce'
  | 'Recharging'
  | 'Exhausted'
  | 'Silenced'
  | 'Waiting Target'
  | 'Passive'
  | 'Objective'
  | 'Standby'
  | 'Out';

export interface TargetRestrictionInfo {
  eligible: boolean;
  reason?: string;
  warning?: string;
  tagLabel?: string;
}

export interface RoleUxState {
  roleId: RoleId | null;
  statusBadge: RoleStatusBadge;
  restrictionNotice: string | null;
  shortRestrictionTag: string | null;
  abilitySummary: string;
  nightOneTruceActive: boolean;
  sheriffRechargingTonight: boolean;
  doctorBlockedTargetId: string | null;
  doctorBlockedTargetName: string | null;
  isSilencerPrompt: boolean;
  hasDeadPlayers: boolean;
  getTargetRestriction: (
    player: PublicPlayer,
    eligibleTargetIds: ReadonlySet<string>
  ) => TargetRestrictionInfo;
}

export function deriveRoleUxState(state: ClientGameState): RoleUxState {
  const role: PrivateRolePayload | null = state.privateRole;
  const roleId = role?.roleId ?? null;
  const roleDef = roleId ? ROLE_REGISTRY[roleId] : undefined;
  const prompt = state.activePrompt;
  const alive = Boolean(state.self?.isAlive);
  const deadPlayers = state.players.filter((p) => !p.isAlive);
  const hasDeadPlayers = deadPlayers.length > 0;

  const nightOneTruceActive = Boolean(
    roleId === 'assassin' &&
      state.dayNumber === 1 &&
      state.phase === 'NIGHT_ACTIONS'
  );
  const assassinDayOneGeneral = Boolean(roleId === 'assassin' && state.dayNumber === 1);

  const doctorBlockedTargetId =
    roleId === 'doctor' && role?.lastProtectedTargetId
      ? role.lastProtectedTargetId
      : null;
  const doctorBlockedTargetName = doctorBlockedTargetId
    ? state.players.find((p) => p.id === doctorBlockedTargetId)?.name ?? 'Previous guest'
    : null;

  const isSilencerPrompt = Boolean(
    prompt?.actionType === 'role_ability' &&
      (prompt.roleId === 'silencer' || roleId === 'silencer')
  );

  // Server skips adding Sheriff to nightQueue on cooldown nights (cooldownNights: 1),
  // though PrivateRolePayload omits cooldownRemainingNights outside NIGHT_ACTIONS.
  const sheriffRechargingTonight = Boolean(
    roleId === 'sheriff' &&
      state.phase === 'NIGHT_ACTIONS' &&
      alive &&
      !role?.silencedThisNight &&
      (!prompt || prompt.actionType !== 'role_ability')
  );

  let statusBadge: RoleStatusBadge = 'Standby';
  if (!alive && state.phase !== 'LOBBY' && state.phase !== 'ROLE_ASSIGNMENT') {
    statusBadge = 'Out';
  } else if (role?.silencedThisNight && state.phase === 'NIGHT_ACTIONS') {
    statusBadge = 'Silenced';
  } else if (nightOneTruceActive) {
    statusBadge = 'Truce';
  } else if (sheriffRechargingTonight) {
    statusBadge = 'Recharging';
  } else if (
    roleId === 'psychic' &&
    typeof role?.usesRemaining === 'number' &&
    role.usesRemaining > 0 &&
    !hasDeadPlayers &&
    state.phase === 'NIGHT_ACTIONS'
  ) {
    statusBadge = 'Waiting Target';
  } else if (typeof role?.usesRemaining === 'number' && role.usesRemaining <= 0) {
    statusBadge = roleDef?.actsAtNight ? 'Exhausted' : 'Passive';
  } else if (
    roleId === 'crew_member' &&
    role?.instinctCard?.used &&
    !prompt
  ) {
    statusBadge = 'Exhausted';
  } else if (prompt?.skipped) {
    statusBadge = 'Passed';
  } else if (prompt?.submitted) {
    statusBadge = 'Confirmed';
  } else if (prompt) {
    statusBadge = 'Ready';
  } else if (roleId === 'executioner' || roleId === 'joker' || roleId === 'survivor') {
    statusBadge = 'Objective';
  } else if (roleId === 'mayor' || roleId === 'accomplice' || roleId === 'crew_member') {
    statusBadge = 'Passive';
  }

  let restrictionNotice: string | null = null;
  let shortRestrictionTag: string | null = null;

  if (prompt?.actionType === 'instinct_card' && prompt.instinctCardId) {
    const cardDef = INSTINCT_CARD_REGISTRY[prompt.instinctCardId];
    shortRestrictionTag = '1-Use Instinct';
    restrictionNotice = `${cardDef.name}: ${cardDef.description}`;
  } else if (role) {
    switch (role.roleId) {
      case 'assassin': {
        if (nightOneTruceActive || assassinDayOneGeneral) {
          shortRestrictionTag = 'Night 1 Truce';
          restrictionNotice =
            'First Night Truce active — attacks fail on Night 1. Living Imposter allies are excluded from targets.';
        } else {
          shortRestrictionTag = 'No Ally Fire';
          restrictionNotice =
            'Only one faction attack resolves per night. Imposter allies cannot be targeted.';
        }
        break;
      }
      case 'manipulator': {
        shortRestrictionTag = 'Can Self-Target';
        restrictionNotice =
          'False Trail inverts Detective & Sheriff readings on your chosen living guest (including yourself).';
        break;
      }
      case 'silencer': {
        shortRestrictionTag = 'Ally Caution';
        restrictionNotice =
          'Quiet Hour can block any other living guest — avoid selecting your fellow Imposters unless intentional.';
        break;
      }
      case 'accomplice': {
        shortRestrictionTag = 'Appears Clean';
        restrictionNotice =
          'Passive Alibi shields you from Sheriff checks. Keep the Assassin alive at all costs.';
        break;
      }
      case 'detective': {
        shortRestrictionTag = 'Report at Dawn';
        restrictionNotice =
          'Inspects faction alignment each night; Manipulator False Trail can invert the result.';
        break;
      }
      case 'sheriff': {
        if (sheriffRechargingTonight) {
          shortRestrictionTag = 'Recharging (1 Night)';
          restrictionNotice =
            'Suspicion Check is recharging tonight (1-night cooldown after use). Available tomorrow night.';
        } else {
          shortRestrictionTag = '1-Night Cooldown';
          restrictionNotice =
            'Usable every other night (1-night recharge after use). Accomplice appears clean.';
        }
        break;
      }
      case 'doctor': {
        if (doctorBlockedTargetName) {
          shortRestrictionTag = `Locked: ${doctorBlockedTargetName}`;
          restrictionNotice = `Consecutive protection rule: you cannot protect ${doctorBlockedTargetName} again tonight.`;
        } else {
          shortRestrictionTag = 'No Repeat Nights';
          restrictionNotice =
            'Can shield yourself or another living guest, but never the same player two nights in a row.';
        }
        break;
      }
      case 'bodyguard': {
        const left = role.usesRemaining ?? 1;
        shortRestrictionTag = left > 0 ? `${left} Use Left` : 'Intercept Spent';
        restrictionNotice =
          left > 0
            ? 'Single-use intercept: if your guarded guest is attacked tonight, you fall in their place.'
            : 'Final Intercept has already been expended for this match.';
        break;
      }
      case 'tracker': {
        shortRestrictionTag = 'Detects Visits';
        restrictionNotice =
          'Reveals whether your target performed a night action, not who they visited.';
        break;
      }
      case 'psychic': {
        const left = role.usesRemaining ?? 1;
        if (left <= 0) {
          shortRestrictionTag = 'Echo Spent';
          restrictionNotice = 'Lingering Echo has already been used this match.';
        } else if (!hasDeadPlayers) {
          shortRestrictionTag = 'Needs Eliminated';
          restrictionNotice =
            'Lingering Echo unlocks once at least one guest has been eliminated.';
        } else {
          shortRestrictionTag = `${left} Use · Dead Only`;
          restrictionNotice = 'Select any eliminated guest once per match for a private clue.';
        }
        break;
      }
      case 'mayor': {
        shortRestrictionTag = '2× Council Vote';
        restrictionNotice = 'Your secret daytime council ballot automatically counts twice.';
        break;
      }
      case 'crew_member': {
        if (role.instinctCard) {
          shortRestrictionTag = role.instinctCard.used
            ? 'Instinct Used'
            : `Instinct: ${role.instinctCard.name}`;
          restrictionNotice = role.instinctCard.used
            ? `Your ${role.instinctCard.name} card has been spent.`
            : `${role.instinctCard.name}: ${role.instinctCard.description}`;
        } else {
          shortRestrictionTag = 'No Night Skill';
          restrictionNotice = 'No active night role — use daytime deduction and voting discipline.';
        }
        break;
      }
      case 'joker': {
        shortRestrictionTag = 'Win by Exile';
        restrictionNotice = 'Win only if eliminated by daytime vote; night elimination ends your bid.';
        break;
      }
      case 'survivor': {
        shortRestrictionTag = 'Survive to End';
        restrictionNotice = 'Stay alive until Crew or Imposters win to claim shared victory.';
        break;
      }
      case 'executioner': {
        if (role.executionerTargetName) {
          shortRestrictionTag = `Mark: ${role.executionerTargetName}`;
          restrictionNotice = `Secret Mark: convince the council to banish ${role.executionerTargetName} by daytime vote.`;
        } else {
          shortRestrictionTag = 'Secret Mark';
          restrictionNotice = 'Your private mark must be eliminated by daytime vote.';
        }
        break;
      }
    }
  }

  let abilitySummary = roleDef?.summary ?? role?.abilityDescription ?? '';
  if (prompt?.actionType === 'instinct_card' && prompt.instinctCardId) {
    abilitySummary = INSTINCT_CARD_REGISTRY[prompt.instinctCardId].description;
  }

  const alliesById = new Map(
    (role?.fellowImposters ?? []).map((ally) => [ally.id, ally])
  );

  const getTargetRestriction = (
    player: PublicPlayer,
    eligibleTargetIds: ReadonlySet<string>
  ): TargetRestrictionInfo => {
    const isEligible = eligibleTargetIds.has(player.id);
    const ally = alliesById.get(player.id);

    if (isEligible) {
      if (
        ally &&
        state.self?.isAlive &&
        !state.isDisplayMode &&
        (isSilencerPrompt || state.phase === 'VOTING')
      ) {
        const warning = isSilencerPrompt
          ? `${player.name} is your Imposter ally (${ally.roleName}) — Quiet Hour blocks ally actions tonight.`
          : `${player.name} is an Imposter ally (${ally.roleName}).`;
        return {
          eligible: true,
          warning,
          tagLabel: 'Ally Caution',
        };
      }
      return { eligible: true };
    }

    if (doctorBlockedTargetId && player.id === doctorBlockedTargetId) {
      return {
        eligible: false,
        reason: `${player.name} was protected last night and cannot be chosen two nights in a row.`,
        tagLabel: 'Protected Last Night',
      };
    }

    if (ally && roleId === 'assassin' && player.isAlive) {
      return {
        eligible: false,
        reason: `${player.name} is an Imposter ally (${ally.roleName}) and cannot be targeted.`,
        tagLabel: 'Ally · Locked',
      };
    }

    if (player.id === state.self?.id) {
      return {
        eligible: false,
        reason: 'You cannot select yourself for this action.',
        tagLabel: 'Self',
      };
    }

    if (!player.isAlive) {
      return {
        eligible: false,
        reason: `${player.name} has already been eliminated.`,
        tagLabel: 'Eliminated',
      };
    }

    if (roleId === 'psychic' && player.isAlive) {
      return {
        eligible: false,
        reason: `Lingering Echo only reads guests who have already been eliminated.`,
        tagLabel: 'Living',
      };
    }

    return {
      eligible: false,
      reason: `${player.name} cannot be targeted right now.`,
      tagLabel: 'Locked',
    };
  };

  return {
    roleId,
    statusBadge,
    restrictionNotice,
    shortRestrictionTag,
    abilitySummary,
    nightOneTruceActive,
    sheriffRechargingTonight,
    doctorBlockedTargetId,
    doctorBlockedTargetName,
    isSilencerPrompt,
    hasDeadPlayers,
    getTargetRestriction,
  };
}

/**
 * Orders players cleanly for full-screen target selection:
 * 1) Currently eligible targets (sorted by seatIndex),
 * 2) Ineligible / restricted targets (Doctor repeat block, self, allies, dead) so
 *    players immediately see both active choices and clear lock indicators for 6..20 players.
 */
export function getOverlayTargetPool(
  state: ClientGameState,
  eligibleTargetIds: ReadonlySet<string>
): PublicPlayer[] {
  const bySeat = [...state.players].sort((a, b) => a.seatIndex - b.seatIndex);
  const eligible: PublicPlayer[] = [];
  const restricted: PublicPlayer[] = [];
  for (const player of bySeat) {
    if (eligibleTargetIds.has(player.id)) {
      eligible.push(player);
    } else {
      restricted.push(player);
    }
  }
  return [...eligible, ...restricted];
}
