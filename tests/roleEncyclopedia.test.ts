import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { INSTINCT_CARD_REGISTRY, ROLE_REGISTRY } from '../game/roles/roleRegistry.ts';
import { getExecutionerQuota } from '../game/engine/roleDistributor.ts';
import type { RoleId } from '../shared/types.ts';
import {
  ENCYCLOPEDIA_CATEGORIES,
  ROLE_ENCYCLOPEDIA,
  filterRoleEncyclopedia,
  getCategoryCounts,
  getRoleEncyclopediaEntry,
} from '../src/data/roleEncyclopedia.ts';
import {
  RoleDetailModal,
  RoleEncyclopedia,
} from '../src/components/roles/RoleEncyclopedia.tsx';
import { HomePage } from '../src/pages/HomePage.tsx';

export function registerRoleEncyclopediaTests(
  test: (name: string, fn: () => void | Promise<void>) => void
): void {
  test('Role Encyclopedia 1: covers every implemented role in ROLE_REGISTRY with zero omissions or duplicates', () => {
    const registryIds = Object.keys(ROLE_REGISTRY).sort();
    const encyclopediaIds = ROLE_ENCYCLOPEDIA.map((entry) => entry.id).sort();

    assert.equal(registryIds.length, 15);
    assert.deepEqual(encyclopediaIds, registryIds);
    assert.equal(new Set(encyclopediaIds).size, registryIds.length);

    for (const entry of ROLE_ENCYCLOPEDIA) {
      assert.equal(entry.definition, ROLE_REGISTRY[entry.id]);
      assert.ok(entry.classificationLabel.length > 0);
      assert.ok(entry.tagline.length > 0);
      assert.ok(entry.purpose.length > 20);
      assert.ok(entry.objective.summary.length > 10);
      assert.ok(entry.objective.details.length > 0);
      assert.ok(entry.ability.name.length > 0);
      assert.ok(entry.ability.effect.length > 10);
      assert.ok(entry.ability.restrictions.length > 0);
      assert.ok(entry.ability.outcomes.length > 10);
      assert.ok(entry.strategy.playstyle.length > 10);
      assert.ok(entry.strategy.keyDecisions.length > 0);
      assert.ok(entry.strategy.commonMistakes.length > 0);
      assert.ok(entry.strategy.tacticalTips.length > 0);
      assert.ok(entry.interactions.length > 0);
      assert.ok(entry.winLoss.howToWin.length > 0);
      assert.ok(entry.winLoss.howToLose.length > 0);
    }
  });

  test('Role Encyclopedia 2: matches authoritative engine mechanics for complex roles', () => {
    const exec = getRoleEncyclopediaEntry('executioner');
    assert.ok(exec.executionerQuotaTable);
    assert.deepEqual(
      exec.executionerQuotaTable.map((row) => row.quota),
      [getExecutionerQuota(6), getExecutionerQuota(9), getExecutionerQuota(16)]
    );
    assert.equal(exec.interactions.some((i) => i.includes('Automatic Replacement')), true);
    assert.equal(exec.definition.appearsSuspiciousToSheriff, false);

    const bodyguard = getRoleEncyclopediaEntry('bodyguard');
    assert.equal(bodyguard.definition.usesPerMatch, 1);
    assert.equal(bodyguard.definition.canTargetSelf, false);
    assert.equal(bodyguard.interactions.some((i) => i.includes('NOT spent')), true);

    const doctor = getRoleEncyclopediaEntry('doctor');
    assert.equal(doctor.definition.noConsecutiveRepeat, true);
    assert.equal(doctor.definition.canTargetSelf, true);
    assert.equal(doctor.interactions.some((i) => i.includes('Shield Held')), true);

    const sheriff = getRoleEncyclopediaEntry('sheriff');
    assert.equal(sheriff.definition.cooldownNights, 1);
    assert.equal(sheriff.interactions.some((i) => i.includes('Accomplice: Appears clean')), true);
    assert.equal(sheriff.interactions.some((i) => i.includes('Joker: Appears suspicious')), true);

    const accomplice = getRoleEncyclopediaEntry('accomplice');
    assert.equal(accomplice.definition.appearsSuspiciousToSheriff, false);
    assert.equal(accomplice.interactions.some((i) => i.includes('Detective: Still shows')), true);

    const joker = getRoleEncyclopediaEntry('joker');
    assert.equal(joker.definition.appearsSuspiciousToSheriff, true);

    const assassin = getRoleEncyclopediaEntry('assassin');
    assert.equal(assassin.ability.timing.includes('Night 2'), true);
    assert.equal(assassin.interactions.some((i) => i.includes('No Helper Promotion')), true);

    const mayor = getRoleEncyclopediaEntry('mayor');
    assert.equal(mayor.definition.voteWeight, 2);

    const psychic = getRoleEncyclopediaEntry('psychic');
    assert.equal(psychic.definition.targetRequirement, 'dead_any');
    assert.equal(psychic.definition.usesPerMatch, 1);

    const guest = getRoleEncyclopediaEntry('crew_member');
    assert.ok(guest.instinctCards);
    assert.deepEqual(
      guest.instinctCards.map((c) => c.id).sort(),
      Object.keys(INSTINCT_CARD_REGISTRY).sort()
    );
  });

  test('Role Encyclopedia 3: category counts and search/filter logic stay accurate', () => {
    const counts = getCategoryCounts();
    assert.equal(counts.all, 15);
    assert.equal(
      counts.investigative + counts.protective + counts.support + counts.imposter + counts.independent,
      15
    );
    assert.equal(counts.investigative, 4);
    assert.equal(counts.protective, 2);
    assert.equal(counts.support, 2);
    assert.equal(counts.imposter, 4);
    assert.equal(counts.independent, 3);

    assert.equal(ENCYCLOPEDIA_CATEGORIES.length, 6);
    assert.equal(filterRoleEncyclopedia('all', '').length, 15);
    assert.equal(filterRoleEncyclopedia('investigative', '').length, 4);
    assert.equal(filterRoleEncyclopedia('imposter', 'truce').some((r) => r.id === 'assassin'), true);
    assert.equal(filterRoleEncyclopedia('independent', 'quota').some((r) => r.id === 'executioner'), true);
    assert.equal(filterRoleEncyclopedia('all', 'nonexistent_xyz_role').length, 0);
  });

  test('Role Encyclopedia 4: desktop & mobile views render cleanly with zero hidden match state or secrets', () => {
    const desktopHtml = renderToStaticMarkup(
      React.createElement(RoleEncyclopedia, { variant: 'desktop' })
    );
    const mobileHtml = renderToStaticMarkup(
      React.createElement(RoleEncyclopedia, { variant: 'mobile' })
    );

    for (const roleId of Object.keys(ROLE_REGISTRY) as RoleId[]) {
      const name = ROLE_REGISTRY[roleId].name;
      assert.equal(desktopHtml.includes(name), true, `Desktop missing ${name}`);
      assert.equal(mobileHtml.includes(name), true, `Mobile missing ${name}`);
    }

    assert.equal(desktopHtml.includes('type="search"'), true);
    assert.equal(mobileHtml.includes('type="search"'), true);
    assert.equal(desktopHtml.includes('View Details'), true);
    assert.equal(mobileHtml.includes('View Details'), true);

    const forbiddenSecrets = [
      'SUPABASE_SERVICE_ROLE_KEY',
      'SUPABASE_SECRET_KEY',
      'GEMINI_API_KEY',
      'executioner_eliminated_target_ids',
      'fellowImposters',
    ];
    for (const secret of forbiddenSecrets) {
      assert.equal(desktopHtml.includes(secret), false);
      assert.equal(mobileHtml.includes(secret), false);
    }
  });

  test('Role Encyclopedia 5: detail modal renders complete sections and special reference tables', () => {
    const execHtml = renderToStaticMarkup(
      React.createElement(RoleDetailModal, {
        entry: getRoleEncyclopediaEntry('executioner'),
        onClose: () => {},
        onSelectRole: () => {},
        navigationPool: ROLE_ENCYCLOPEDIA,
      })
    );
    assert.equal(execHtml.includes('role="dialog"'), true);
    assert.equal(execHtml.includes('Main Objective'), true);
    assert.equal(execHtml.includes('Abilities &amp; Mechanics'), true);
    assert.equal(execHtml.includes('Gameplay Strategy'), true);
    assert.equal(execHtml.includes('Important Interactions'), true);
    assert.equal(execHtml.includes('Winning &amp; Losing'), true);
    assert.equal(execHtml.includes('Quota Scaling by Starting Room Size'), true);
    assert.equal(execHtml.includes('6–8 players'), true);
    assert.equal(execHtml.includes('9–15 players'), true);
    assert.equal(execHtml.includes('16–20 players'), true);

    const guestHtml = renderToStaticMarkup(
      React.createElement(RoleDetailModal, {
        entry: getRoleEncyclopediaEntry('crew_member'),
        onClose: () => {},
        onSelectRole: () => {},
        navigationPool: ROLE_ENCYCLOPEDIA,
      })
    );
    assert.equal(guestHtml.includes('Possible Single-Use Instinct Cards'), true);
    assert.equal(guestHtml.includes('Last Witness'), true);
    assert.equal(guestHtml.includes('Self Defense'), true);
    assert.equal(guestHtml.includes('Observation'), true);
    assert.equal(guestHtml.includes('Anonymous Tip'), true);
  });

  test('Role Encyclopedia 6: HomePage preserves all core landing actions alongside the encyclopedia', () => {
    const homeHtml = renderToStaticMarkup(
      React.createElement(HomePage, {
        onGoCreate: () => {},
        onGoJoin: () => {},
        onGoDisplay: () => {},
        authUser: null,
        authConfigured: false,
        onSignInGoogle: async () => {},
        onSignInEmail: async () => {},
        onSignUpEmail: async () => {},
        onSignOut: async () => {},
        archive: [],
        stats: null,
        archiveLoading: false,
        onLoadArchive: async () => {},
        onDeleteArchive: async () => {},
      })
    );

    assert.equal(homeHtml.includes('id="roles"'), true);
    assert.equal(homeHtml.includes('Role Encyclopedia'), true);
    assert.equal(homeHtml.includes('Create Private Room'), true);
    assert.equal(homeHtml.includes('Join with Code'), true);
    assert.equal(homeHtml.includes('Shared Display'), true);
    assert.equal(homeHtml.includes('data-fullscreen-toggle="true"'), true);
  });
}
