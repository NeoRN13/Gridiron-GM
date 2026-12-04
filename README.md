# Gridiron-GM

## Draft system

The April draft runs in one offseason session. Its 224 base selections are ordered by reverse regular-season win percentage; non-playoff ties use lower opponent win percentage (SOS), while playoff teams are grouped by their elimination round. Remaining ties are resolved by a one-time random coin flip when the order is generated. Pick assets retain both `originalTeamId` and `currentTeamId`, so traded rights do not change the order slot.

Compensatory picks use a deterministic project rule because the league has no historical compensation model: a player qualifies when their overall rating is at least 70 and they signed with a new team during the upcoming league year. Each former team receives one pick for each net qualifying loss after subtracting qualifying acquisitions, capped at four per team and 32 league-wide. Awards are ranked by net losses, then the lost player's rating, and placed after the regular selections in Rounds 3–7 (7, 7, 6, 6, and 6 slots). Compensatory picks use the same transferable pick assets as base selections.

Rookie contracts last four years. The annual cap slot is `max($0.9M, $9.5M - $0.038M × (overall pick - 1))`, split 75% base salary and 25% prorated signing bonus. Round 1 contracts are fully guaranteed and include a fifth-year-option flag; guarantees decline to 50% in Round 2, 25% in Round 3, and 10% in Rounds 4–7. The game's generic OL/DL groups receive the OT/EDGE Round 1 premium. Drafted rookies remain outside the 53-player active roster and 16-player practice squad until assigned during the final roster period.

Trade values use a Rich Hill-style exponential chart (`max(1, round(1000 × 0.965^(overall pick - 1)))`). CPU offers and user pick shopping exchange unselected picks only; accepts update the current owner without changing either pick's original owner or draft slot.

## Franchise schema v2

New franchises use `SCHEMA_VERSION = 2`. Saves from older schemas are discarded when save slots are read; valid v2 saves are preserved. Teams now store offensive/defensive schemes, owner preferences and staff budgets, expanded coaching/medical/scouting staff, and per-team scouting reports. Annual front-office cost includes staff salaries and the scouting budget. Players and prospects share position archetypes, upgrade buckets, XP, hidden traits, and an explicit injury state. Scouting progress, combine access, interviews, and qualitative reports are team-specific rather than stored on the shared prospect.

## GM career

The GM Office tracks a personal balance in millions, entirely separate from team cash and the player cap. At each offseason rollover, the GM receives salary less 30% personal overhead, plus a playoff bonus for reaching the postseason and a championship bonus for winning the title. Contracts expire after their final paid season; an extension or, at 20 or lower owner approval, offers from three other teams must be accepted before the draft. Owner approval changes with the regular-season record, a nine-win directive, championships, and GM skills.

Every win grants 10 XP, a drafted player with 75 or higher overall grants 20 XP, and meeting the nine-win directive grants 30 XP. Each level requires 100 times the current level in XP and awards one skill point. Skills must be unlocked in tier order; each costs one point, and cross-discipline tiers 1–3 additionally cost $1.50M, $2.25M, and $3.00M respectively. Cross-discipline tiers 4–5 are unavailable.

From age 65, a GM can hire a protégé. After the season at age 68 or older, retirement transfers half the personal balance and up to two selected unlocked skills, each at 20% strength per mentorship year (maximum 100%). At 75 retirement is automatic; if necessary, a successor is created automatically and the first two unlocked skills are inherited. The league and its history continue unchanged. Existing schema-v2 saves without a career profile receive a default profile on load.