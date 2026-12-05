# Gridiron-GM

## Draft system

The April draft runs in one offseason session. Its 224 base selections are ordered by reverse regular-season win percentage; non-playoff ties use lower opponent win percentage (SOS), while playoff teams are grouped by their elimination round. Remaining ties are resolved by a one-time random coin flip when the order is generated. Pick assets retain both `originalTeamId` and `currentTeamId`, so traded rights do not change the order slot.

Compensatory picks use a deterministic project rule because the league has no historical compensation model: a player qualifies when their overall rating is at least 70 and they signed with a new team during the upcoming league year. Each former team receives one pick for each net qualifying loss after subtracting qualifying acquisitions, capped at four per team and 32 league-wide. Awards are ranked by net losses, then the lost player's rating, and placed after the regular selections in Rounds 3–7 (7, 7, 6, 6, and 6 slots). Compensatory picks use the same transferable pick assets as base selections.

Rookie contracts last four years. The annual cap slot is `max($0.9M, $9.5M - $0.038M × (overall pick - 1))`, split 75% base salary and 25% prorated signing bonus. Round 1 contracts are fully guaranteed and include a fifth-year-option flag; guarantees decline to 50% in Round 2, 25% in Round 3, and 10% in Rounds 4–7. The game's generic OL/DL groups receive the OT/EDGE Round 1 premium. Drafted rookies remain outside the 53-player active roster and 16-player practice squad until assigned during the final roster period.

Trade values use a Rich Hill-style exponential chart (`max(1, round(1000 × 0.965^(overall pick - 1)))`). CPU offers and user pick shopping exchange unselected picks only; accepts update the current owner without changing either pick's original owner or draft slot.

## Post-June 1 cuts

Each team may designate up to two eligible active-player cuts per league year as Post-June 1 cuts. The current year's prorated bonus remains on the current cap, and the remaining prorated bonus moves to next year's dead cap. Unused designations do not carry over; the counter resets at offseason rollover. Existing v2 saves without the counter start with two available.

Active players can have the current year's base salary converted to an immediately paid bonus, subject to team cash and once per player per league year. The bonus is prorated over at most five remaining active or void years, with rounding allocated across the schedule; future base salaries are unchanged.

Restructures and negotiated contracts may add up to four void years. A one-year deal needs at least one void year to be restructured. Remaining void-year bonus accelerates at natural expiration or a standard cut, while a Post-June 1 cut moves future bonus to the following year. An extension signed before expiration carries the old future bonus into active years without acceleration; its term must cover those years.

Players may have the Team Loyal or Mercenary trait. An original-team draft pick can earn Team Loyal when re-signing, unless they are a Mercenary. A re-signing offer of at least three years can include an auto-restructure clause only for a Team Loyal player rated at least 90 without the Mercenary trait. CPU teams prioritize existing clauses when restructuring over-cap rosters and only do so when the bonus is affordable; other restructures are treated as mutually agreed.

Multi-year offers can include a rolling guarantee: the current and next active year's base salaries are vested, and each offseason the next year vests. Vested base pay is charged and paid on release; existing vested future base must be preserved in an extension. Explicit signing, restructure, incentive, and guaranteed-base payouts are recorded separately from cap charges.

Free-agent classifications use accrued seasons: fewer than three is ERFA, three is RFA, and four or more is UFA. A season accrues after six regular-season games on the active roster, including injury absences but excluding suspensions. Generated veterans use age minus 22 as an initial experience estimate; older v2 saves without experience use that estimate, or time since draft when available. Pre-tracking games in an older save use the recorded games-played count as a migration proxy.

## Franchise schema v2

New franchises use `SCHEMA_VERSION = 2`. Saves from older schemas are discarded when save slots are read; valid v2 saves are preserved. Teams now store offensive/defensive schemes, owner preferences and staff budgets, expanded coaching/medical/scouting staff, and per-team scouting reports. Annual front-office cost includes staff salaries and the scouting budget. Players and prospects share position archetypes, upgrade buckets, XP, hidden traits, and an explicit injury state. Scouting progress, combine access, interviews, and qualitative reports are team-specific rather than stored on the shared prospect.

## Offseason progression

After re-signing and before free agency, the league records a saved progression and retirement report. Base ratings follow attribute changes and stay between 40 and the player's potential (at most 99); temporary motivation modifiers affect game ratings separately. The report can be reopened from the hub and includes team and league progression and league retirements.

The simulation does not record snaps, position coaches, or discipline grades. Playing time is therefore a bounded proxy: games played divided by scheduled regular-season games, multiplied by 1.0 for a starter by position/depth or 0.45 for a reserve. Offensive, defensive, or special-teams coordinator rating represents development coaching; an 85-rated head coach represents strict discipline. Honors can trigger longevity when available, but this version does not generate All-Pro or Pro Bowl awards. Major-injury effects use the existing injury state; the game does not currently generate injuries. Injured players who are not playing through miss games while their recovery timer counts down.

## GM career

The GM Office tracks a personal balance in millions, entirely separate from team cash and the player cap. At each offseason rollover, the GM receives salary less 30% personal overhead, plus a playoff bonus for reaching the postseason and a championship bonus for winning the title. Contracts expire after their final paid season; an extension or, below 20 owner approval, offers from three other teams must be accepted before the draft. The owner evaluates the season mandate, profitability after staff payroll, and staff budget compliance; Businessman approval skills increase rewards and protect against losses. Approval of 75 or higher increases the next staff budget by 5%.

The Finances screen includes the owner and front office. Each owner sets an annual staff budget and a preseason mandate based on roster strength and their archetype. The first Businessman approval skill also allows one mandate override per offseason. The hiring market opens after season rollover, retains its candidates through save/load, and refreshes each offseason. Staff payroll and scouting costs are paid from team cash at rollover, not the player salary cap; a hire requires enough cash for the committed annual payroll. Firing incurs an immediate buyout based on salary, remaining years, and the owner's policy. Big Spender and Win-Now Meddler owners permit limited budget overages at an approval penalty; the other owners block them. CPU teams fill required vacancies, and remaining vacancies are filled where affordable before a new season starts. If cash or budget is insufficient for essential vacancies, owners can increase the budget and provide a cash advance, repayable at season end, at an archetype-dependent approval cost; CPU owners do this automatically. Regional scouts can be assigned to any of the four regions.

Every win grants 10 XP, a drafted player with 75 or higher overall grants 20 XP, and meeting the nine-win directive grants 30 XP. Each level requires 100 times the current level in XP and awards one skill point. Skills must be unlocked in tier order; each costs one point, and cross-discipline tiers 1–3 additionally cost $1.50M, $2.25M, and $3.00M respectively. Cross-discipline tiers 4–5 are unavailable.

From age 65, a GM can hire a protégé. After the season at age 68 or older, retirement transfers half the personal balance and up to two selected unlocked skills, each at 20% strength per mentorship year (maximum 100%). At 75 retirement is automatic; if necessary, a successor is created automatically and the first two unlocked skills are inherited. The league and its history continue unchanged. Existing schema-v2 saves without a career profile receive a default profile on load.