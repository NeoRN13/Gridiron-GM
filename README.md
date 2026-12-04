# Gridiron-GM

## Draft system

The April draft runs in one offseason session. Its 224 base selections are ordered by reverse regular-season win percentage; non-playoff ties use lower opponent win percentage (SOS), while playoff teams are grouped by their elimination round. Remaining ties are resolved by a one-time random coin flip when the order is generated. Pick assets retain both `originalTeamId` and `currentTeamId`, so traded rights do not change the order slot.

Compensatory picks use a deterministic project rule because the league has no historical compensation model: a player qualifies when their overall rating is at least 70 and they signed with a new team during the upcoming league year. Each former team receives one pick for each net qualifying loss after subtracting qualifying acquisitions, capped at four per team and 32 league-wide. Awards are ranked by net losses, then the lost player's rating, and placed after the regular selections in Rounds 3–7 (7, 7, 6, 6, and 6 slots). Compensatory picks use the same transferable pick assets as base selections.

Rookie contracts last four years. The annual cap slot is `max($0.9M, $9.5M - $0.038M × (overall pick - 1))`, split 75% base salary and 25% prorated signing bonus. Round 1 contracts are fully guaranteed and include a fifth-year-option flag; guarantees decline to 50% in Round 2, 25% in Round 3, and 10% in Rounds 4–7. The game's generic OL/DL groups receive the OT/EDGE Round 1 premium. Drafted rookies remain outside the 53-player active roster and 16-player practice squad until assigned during the final roster period.

Trade values use a Rich Hill-style exponential chart (`max(1, round(1000 × 0.965^(overall pick - 1)))`). CPU offers and user pick shopping exchange unselected picks only; accepts update the current owner without changing either pick's original owner or draft slot.

## Franchise schema v2

New franchises use `SCHEMA_VERSION = 2`. Saves from older schemas are discarded when save slots are read; valid v2 saves are preserved. Teams now store offensive/defensive schemes, owner preferences and staff budgets, expanded coaching/medical/scouting staff, and per-team scouting reports. Annual front-office cost includes staff salaries and the scouting budget. Players and prospects share position archetypes, upgrade buckets, XP, hidden traits, and an explicit injury state. Scouting progress, combine access, interviews, and qualitative reports are team-specific rather than stored on the shared prospect.