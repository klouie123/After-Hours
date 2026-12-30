import type { PointerEvent as ReactPointerEvent } from 'react';
import {
  Ban,
  Bell,
  Check,
  Clock,
  Crosshair,
  Eye,
  Footprints,
  HeartHandshake,
  Lock,
  Scale,
  Search,
  Shield,
  Skull,
  Sparkles,
  Target,
  VolumeX,
} from 'lucide-react';
import type { ClientGameState } from '../../../shared/types.ts';
import { ROLE_REGISTRY } from '../../../game/roles/roleRegistry.ts';
import { SkillCard, type SkillCardModel } from './SkillCard.tsx';
import { deriveRoleUxState } from './roleUx.ts';

export function buildSkillDeckCards(
  state: ClientGameState,
  opts: {
    armedCardKey: string | null;
    stagedTargetName?: string | null;
    pendingSkipConfirm?: boolean;
    pendingAbstainConfirm?: boolean;
    submissionClosed?: boolean;
  }
): SkillCardModel[] {
  const cards: SkillCardModel[] = [];
  const role = state.privateRole;
  const roleDef = role ? ROLE_REGISTRY[role.roleId] : undefined;
  const ux = deriveRoleUxState(state);
  const prompt = state.activePrompt;
  const paused = state.pause.isPaused;
  const cutoffClosed = Boolean(opts.submissionClosed && state.phase === 'NIGHT_ACTIONS');
  const nightControlsLocked = paused || cutoffClosed;
  const alive = Boolean(state.self?.isAlive);

  if (state.phase === 'NIGHT_ACTIONS') {
    if (prompt) {
      if (prompt.skipped) {
        cards.push({
          key: `night:${prompt.promptId}:passed`,
          archetype: 'conditional_locked',
          title: 'Night Action Passed',
          subtitle: 'Final until dawn',
          badgeText: 'Passed',
          requiresTarget: false,
          disabled: true,
          tone: 'muted',
          kind: 'info',
          roleId: role?.roleId,
          abilityText: 'You chose to pass tonight. Awaiting dawn resolution.',
          restrictionText: 'Locked until dawn',
        });
      } else {
        const isLimited =
          prompt.actionType === 'instinct_card' ||
          typeof role?.usesRemaining === 'number' ||
          typeof roleDef?.usesPerMatch === 'number';
        const archetype = !prompt.requiresTarget
          ? 'active_self'
          : isLimited
          ? 'active_limited'
          : 'active_reusable';
        const usesBadge =
          prompt.actionType === 'instinct_card'
            ? '1 Left'
            : typeof role?.usesRemaining === 'number'
            ? `${role.usesRemaining} Left`
            : ux.nightOneTruceActive
            ? 'Truce'
            : prompt.requiresTarget
            ? 'Night'
            : 'Self';
        const confirmed = Boolean(prompt.submitted && !prompt.skipped);
        const cardKey = `night:${prompt.promptId}`;
        const armed = opts.armedCardKey === cardKey;

        cards.push({
          key: cardKey,
          archetype,
          title: prompt.title,
          subtitle: cutoffClosed
            ? confirmed
              ? 'Sealed · Resolving at dawn'
              : 'Submissions closed (final 10s)'
            : armed
            ? prompt.requiresTarget
              ? 'Select target or drag'
              : 'Tap Confirm below'
            : opts.stagedTargetName
            ? `Staged: ${opts.stagedTargetName}`
            : confirmed
            ? 'Tap to change target'
            : prompt.requiresTarget
            ? 'Tap or drag to target'
            : 'Self action ready',
          badgeText: cutoffClosed ? (confirmed ? 'Sealed' : 'Closed') : confirmed ? 'Confirmed' : usesBadge,
          requiresTarget: cutoffClosed ? false : prompt.requiresTarget,
          disabled: nightControlsLocked,
          confirmed,
          armed: cutoffClosed ? false : armed,
          tone: cutoffClosed ? 'muted' : armed || confirmed ? 'brass' : ux.nightOneTruceActive ? 'crimson' : 'slate',
          kind: 'primary',
          roleId: role?.roleId,
          abilityText: prompt.instruction || ux.abilitySummary,
          restrictionText: cutoffClosed ? 'Final 10s Cutoff' : ux.shortRestrictionTag,
        });

        if (prompt.allowsSkip) {
          cards.push({
            key: `night:${prompt.promptId}:skip`,
            archetype: 'skip',
            title: 'Skip Tonight',
            subtitle: cutoffClosed
              ? 'Submissions closed (final 10s)'
              : opts.pendingSkipConfirm
              ? 'Confirm in dock below'
              : 'Forgo ability cleanly',
            badgeText: cutoffClosed ? 'Closed' : 'Final',
            requiresTarget: false,
            disabled: nightControlsLocked,
            armed: cutoffClosed ? false : Boolean(opts.pendingSkipConfirm),
            tone: cutoffClosed ? 'muted' : 'crimson',
            kind: 'skip',
            abilityText: 'Forgo using your night ability during this round.',
            restrictionText: cutoffClosed ? 'Final 10s Cutoff' : 'Cannot undo once passed',
          });
        }
      }
    } else if (role) {
      if (role.silencedThisNight) {
        cards.push({
          key: 'night:silenced',
          archetype: 'conditional_locked',
          title: 'Silenced Tonight',
          subtitle: 'You cannot act tonight',
          badgeText: 'Silenced',
          requiresTarget: false,
          disabled: true,
          tone: 'muted',
          kind: 'info',
          roleId: role.roleId,
          abilityText: 'The Silencer cut your access tonight. Your skill returns tomorrow.',
          restrictionText: 'Blocked by Quiet Hour',
        });
      } else if (ux.sheriffRechargingTonight) {
        cards.push({
          key: 'night:sheriff:cooldown',
          archetype: 'conditional_locked',
          title: role.abilityName,
          subtitle: 'Recharging until tomorrow night',
          badgeText: 'Recharging',
          requiresTarget: false,
          disabled: true,
          tone: 'muted',
          kind: 'info',
          roleId: 'sheriff',
          abilityText: ux.restrictionNotice ?? 'Suspicion Check acts every other night.',
          restrictionText: '1-Night Cooldown',
        });
      } else if (role.roleId === 'psychic' && typeof role.usesRemaining === 'number' && role.usesRemaining > 0 && !ux.hasDeadPlayers && alive) {
        cards.push({
          key: 'night:psychic:waiting-dead',
          archetype: 'conditional_locked',
          title: role.abilityName,
          subtitle: 'Needs an eliminated guest',
          badgeText: 'Locked',
          requiresTarget: false,
          disabled: true,
          tone: 'muted',
          kind: 'info',
          roleId: 'psychic',
          abilityText: ux.restrictionNotice ?? 'Unlocks once at least one guest is eliminated.',
          restrictionText: 'Dead Target Required',
        });
      } else if (role.roleId === 'executioner') {
        cards.push({
          key: 'role:executioner',
          archetype: 'objective',
          title: 'Executioner Mark',
          subtitle: role.executionerTargetName
            ? `Banish ${role.executionerTargetName}`
            : 'Watch the council vote',
          badgeText: 'Mark',
          requiresTarget: false,
          disabled: false,
          tone: 'brass',
          kind: 'role',
          roleId: 'executioner',
          abilityText: ux.abilitySummary,
          restrictionText: ux.shortRestrictionTag,
        });
      } else if (role.roleId === 'joker') {
        cards.push({
          key: 'role:joker',
          archetype: 'objective',
          title: role.abilityName,
          subtitle: 'Win if banished by vote',
          badgeText: 'Objective',
          requiresTarget: false,
          disabled: false,
          tone: 'brass',
          kind: 'role',
          roleId: 'joker',
          abilityText: ux.abilitySummary,
          restrictionText: ux.shortRestrictionTag,
        });
      } else if (role.roleId === 'mayor') {
        cards.push({
          key: 'role:mayor',
          archetype: 'passive',
          title: role.abilityName,
          subtitle: 'Council ballot counts 2x',
          badgeText: '2x Vote',
          requiresTarget: false,
          disabled: false,
          tone: 'slate',
          kind: 'role',
          roleId: 'mayor',
          abilityText: ux.abilitySummary,
          restrictionText: ux.shortRestrictionTag,
        });
      } else if (role.roleId === 'crew_member' || !roleDef?.actsAtNight) {
        cards.push({
          key: `role:${role.roleId}`,
          archetype: 'passive',
          title: role.abilityName,
          subtitle: 'Observe calmly until dawn',
          badgeText: 'Passive',
          requiresTarget: false,
          disabled: false,
          tone: 'slate',
          kind: 'role',
          roleId: role.roleId,
          abilityText: ux.abilitySummary,
          restrictionText: ux.shortRestrictionTag,
        });
      } else {
        cards.push({
          key: `night:waiting:${role.roleId}`,
          archetype: 'conditional_locked',
          title: role.abilityName,
          subtitle: alive
            ? 'Quiet hour · No active prompt'
            : 'Eliminated · Observing',
          badgeText: alive ? ux.statusBadge : 'Out',
          requiresTarget: false,
          disabled: true,
          tone: 'muted',
          kind: 'info',
          roleId: role.roleId,
          abilityText: ux.abilitySummary,
          restrictionText: ux.shortRestrictionTag,
        });
      }
    }
  } else if (state.phase === 'VOTING') {
    const voteStatus = state.voteStatus;
    if (voteStatus && alive && !state.self?.votingAbandoned) {
      if (voteStatus.hasVoted) {
        cards.push({
          key: 'vote:sealed',
          archetype: 'conditional_locked',
          title: 'Ballot Sealed',
          subtitle: 'Final · Awaiting hall count',
          badgeText: 'Sealed',
          requiresTarget: false,
          disabled: true,
          confirmed: true,
          tone: 'emerald',
          kind: 'info',
          abilityText: 'Your secret ballot is locked in until the tally resolves.',
          restrictionText: 'Votes cannot be changed',
        });
      } else if (voteStatus.votingOpen) {
        const voteKey = 'vote:ballot';
        cards.push({
          key: voteKey,
          archetype: 'vote',
          title: 'Council Ballot',
          subtitle: opts.stagedTargetName
            ? `Suspect: ${opts.stagedTargetName}`
            : 'Tap or drag to accuse',
          badgeText: voteStatus.voteWeight > 1 ? `${voteStatus.voteWeight}x Vote` : 'Ballot',
          requiresTarget: true,
          disabled: paused,
          armed: opts.armedCardKey === voteKey,
          tone: 'crimson',
          kind: 'primary',
          roleId: role?.roleId,
          abilityText: 'Cast a secret elimination vote against one living guest.',
          restrictionText:
            voteStatus.voteWeight > 1
              ? `Mayor Weight: ${voteStatus.voteWeight}× Vote`
              : 'Secret · Final once sealed',
        });

        cards.push({
          key: 'vote:abstain',
          archetype: 'skip',
          title: 'Abstain',
          subtitle: opts.pendingAbstainConfirm ? 'Confirm in dock below' : 'Cast no accusation',
          badgeText: 'Final',
          requiresTarget: false,
          disabled: paused,
          armed: Boolean(opts.pendingAbstainConfirm),
          tone: 'slate',
          kind: 'abstain',
          abilityText: 'Record a formal abstention without nominating anyone.',
          restrictionText: 'Cannot undo once sealed',
        });
      }
    } else if (state.self?.votingAbandoned) {
      cards.push({
        key: 'vote:abandoned',
        archetype: 'conditional_locked',
        title: 'Ballot Expired',
        subtitle: 'Disconnected past grace',
        badgeText: 'Locked',
        requiresTarget: false,
        disabled: true,
        tone: 'muted',
        kind: 'info',
        abilityText: 'Voting eligibility expired during disconnection.',
      });
    } else {
      cards.push({
        key: 'vote:observer',
        archetype: 'passive',
        title: 'Council Ballot',
        subtitle: 'Observing sealed votes',
        badgeText: 'Observing',
        requiresTarget: false,
        disabled: true,
        tone: 'muted',
        kind: 'info',
        abilityText: 'Eliminated guests observe council voting without casting ballots.',
      });
    }
  } else if (state.phase === 'ROLE_BRIEFING') {
    const myReady = Boolean(state.self?.briefingReady || state.self?.isReady);
    cards.push({
      key: 'briefing:ready',
      archetype: 'active_self',
      title: myReady ? 'Briefing Confirmed' : "I'm Ready",
      subtitle: myReady ? 'Waiting for other guests' : 'Tap to confirm role briefing',
      badgeText: myReady ? 'Ready' : 'Confirm',
      requiresTarget: false,
      disabled: myReady || paused || !alive,
      confirmed: myReady,
      tone: myReady ? 'emerald' : 'brass',
      kind: 'ready',
      abilityText: 'Confirm you have read your secret role card so Night 1 can begin.',
      restrictionText: myReady ? 'Ready Check Passed' : 'Required before Nightfall',
    });
    if (role) {
      cards.push({
        key: 'briefing:open-role',
        archetype: 'passive',
        title: 'Sealed Role Card',
        subtitle: 'Tap to inspect privately',
        badgeText: 'Private',
        requiresTarget: false,
        disabled: false,
        tone: 'slate',
        kind: 'role',
        roleId: role.roleId,
        abilityText: 'Shield your screen before revealing your private identity.',
        restrictionText: 'Conceals automatically on close',
      });
    }
  } else if (role) {
    const hasExecutionerMark = role.roleId === 'executioner' && role.executionerTargetName;
    cards.push({
      key: `status:${role.roleId}`,
      archetype:
        role.roleId === 'executioner' || role.roleId === 'joker' ? 'objective' : 'passive',
      title: role.abilityName,
      subtitle: hasExecutionerMark
        ? `Mark: ${role.executionerTargetName}`
        : role.instinctCard && !role.instinctCard.used
        ? `Instinct: ${role.instinctCard.name}`
        : 'Tap to inspect role card',
      badgeText: ux.statusBadge,
      requiresTarget: false,
      disabled: false,
      tone: role.faction === 'imposter' ? 'crimson' : role.faction === 'independent' ? 'brass' : 'slate',
      kind: 'role',
      roleId: role.roleId,
      abilityText: ux.abilitySummary,
      restrictionText: ux.shortRestrictionTag,
    });
  }

  if (state.privateEvents.length > 0) {
    cards.push({
      key: 'utility:notes',
      archetype: 'passive',
      title: 'Private Notes',
      subtitle: `${state.privateEvents.length} clue${state.privateEvents.length === 1 ? '' : 's'} logged`,
      badgeText: `${state.privateEvents.length}`,
      requiresTarget: false,
      disabled: false,
      tone: 'brass',
      kind: 'notes',
      abilityText: 'Review private dawn clues, alerts, and investigation results.',
      restrictionText: 'Visible only to you',
    });
  }

  return cards;
}

export function renderSkillCardIcon(card: SkillCardModel, large = false) {
  const cls = large ? 'w-5 h-5' : 'w-3.5 h-3.5';
  if (card.confirmed) return <Check className={`${cls} text-[#8ED0A6]`} aria-hidden="true" />;
  if (card.kind === 'skip' || card.kind === 'abstain') {
    return <Ban className={`${cls} text-[#EE8C93]`} aria-hidden="true" />;
  }
  if (card.kind === 'notes') {
    return <Bell className={`${cls} text-[#D7B273]`} aria-hidden="true" />;
  }
  if (card.archetype === 'vote') {
    return <Scale className={`${cls} text-[#EE8C93]`} aria-hidden="true" />;
  }
  if (card.roleId === 'assassin') {
    return <Skull className={`${cls} text-[#EE8C93]`} aria-hidden="true" />;
  }
  if (card.roleId === 'silencer') {
    return <VolumeX className={`${cls} text-[#EE8C93]`} aria-hidden="true" />;
  }
  if (card.roleId === 'detective' || card.roleId === 'sheriff') {
    return card.badgeText === 'Recharging' ? (
      <Clock className={`${cls} text-[#A9A9B1]`} aria-hidden="true" />
    ) : (
      <Search className={`${cls} text-[#95BCE5]`} aria-hidden="true" />
    );
  }
  if (card.roleId === 'doctor') {
    return <HeartHandshake className={`${cls} text-[#8ED0A6]`} aria-hidden="true" />;
  }
  if (card.roleId === 'tracker') {
    return <Footprints className={`${cls} text-[#95BCE5]`} aria-hidden="true" />;
  }
  if (card.archetype === 'active_self' || card.roleId === 'bodyguard') {
    return <Shield className={`${cls} text-[#D7B273]`} aria-hidden="true" />;
  }
  if (card.archetype === 'objective') {
    return <Target className={`${cls} text-[#D7B273]`} aria-hidden="true" />;
  }
  if (card.archetype === 'conditional_locked') {
    return <Lock className={`${cls} text-[#A9A9B1]`} aria-hidden="true" />;
  }
  if (card.archetype === 'passive') {
    return <Eye className={`${cls} text-[#D7B273]`} aria-hidden="true" />;
  }
  if (card.armed) {
    return <Crosshair className={`${cls} text-[#D7B273]`} aria-hidden="true" />;
  }
  return <Sparkles className={`${cls} text-[#D7B273]`} aria-hidden="true" />;
}

export function SkillDeck({
  state,
  armedCardKey,
  stagedTargetName,
  pendingSkipConfirm,
  pendingAbstainConfirm,
  draggingCardKey,
  submissionClosed = false,
  layout = 'showcase',
  onPressCard,
  onCardPointerDown,
}: {
  state: ClientGameState;
  armedCardKey: string | null;
  stagedTargetName?: string | null;
  pendingSkipConfirm?: boolean;
  pendingAbstainConfirm?: boolean;
  draggingCardKey?: string | null;
  submissionClosed?: boolean;
  layout?: 'compact' | 'showcase';
  onPressCard: (card: SkillCardModel) => void;
  onCardPointerDown?: (card: SkillCardModel, e: ReactPointerEvent<HTMLButtonElement>) => void;
}) {
  const cards = buildSkillDeckCards(state, {
    armedCardKey,
    stagedTargetName,
    pendingSkipConfirm,
    pendingAbstainConfirm,
    submissionClosed,
  });

  if (cards.length === 0) return null;

  const singleInDeck = cards.length === 1;

  return (
    <section
      aria-label="Role ability and phase deck"
      data-skill-deck="true"
      className={
        layout === 'showcase'
          ? `flex items-stretch gap-2.5 px-0.5 py-1 ${
              singleInDeck
                ? 'justify-center'
                : 'overflow-x-auto overscroll-x-contain snap-x snap-mandatory'
            }`
          : 'flex items-stretch gap-2 overflow-x-auto overscroll-x-contain snap-x snap-mandatory pb-0.5'
      }
    >
      {cards.map((card) => (
        <SkillCard
          key={card.key}
          card={card}
          layout={layout}
          singleInDeck={singleInDeck}
          icon={renderSkillCardIcon(card, layout === 'showcase')}
          isDragging={draggingCardKey === card.key}
          onPress={() => onPressCard(card)}
          onPointerDownCard={
            onCardPointerDown ? (e) => onCardPointerDown(card, e) : undefined
          }
        />
      ))}
    </section>
  );
}
