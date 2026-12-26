# AFTER HOURS — Full Role and Gameplay Audit (Stage F)

## Role Registry Audit (All 15 Roles)
1. **Assassin (Imposter):** Enforces Night 1 Truce (attacks fail with private notice on Night 1, no friendly fire on fellow imposters). Promotes next imposter on death.
2. **Manipulator (Imposter):** Inverts Detective and Sheriff readings on chosen guest via False Trail.
3. **Silencer (Imposter):** Quiet Hour blocks target's night ability; resource consumption and cooldowns are preserved safely when silenced.
4. **Accomplice (Imposter):** Passive Alibi appears clean to Sheriff checks.
5. **Detective (Crew):** Investigates faction alignment each night (susceptible to Manipulator False Trail).
6. **Doctor (Crew):** Protects living guests; enforces repeat-protection (cannot protect the same guest two nights in a row). Emits private "Shield Held" confirmations.
7. **Sheriff (Imposter/Crew variant — Crew Investigator):** Suspicion Check with 1-night cooldown recharge. Surfaces remaining nights correctly in UI.
8. **Bodyguard (Crew):** Single-use intercept; consumes charge only upon actual physical interception.
9. **Tracker (Crew):** Detects whether target performed a night action.
10. **Psychic (Crew):** Lingering Echo unlocks once at least one guest is eliminated (1 use per match).
11. **Mayor (Crew):** Passive 2x council vote weight.
12. **Crew Member (Crew):** Standard deduction with optional 1-use Instinct card.
13. **Joker (Independent):** Wins immediately if eliminated by daytime vote.
14. **Survivor (Independent):** Stays alive to match conclusion to claim victory.
15. **Executioner (Independent):** Multi-target quota based on player count (6-8: 2, 9-15: 3, 16-20: 4). Daytime vote eliminations advance progress. Automatic replacement if target dies at night. Requires `isAlive === true` to win.
