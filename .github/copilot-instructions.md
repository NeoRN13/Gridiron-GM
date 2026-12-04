# Copilot Instructions for Gridiron-GM

## Identity rules: strictly fictional

This project is a fictional football management game. All names shown to users must be invented for this project.

- Never add, restore, or generate real NFL team names, cities used as real NFL franchise identities, nicknames, abbreviations, logos, stadium names, coaches, or players.
- Never use recognizable real athlete names or combinations that clearly imitate a real player. Replacing only a surname or first name is not sufficient if the full identity remains recognizable.
- Do not use current or historical NFL franchise branding. Use original fictional city/market names and original fictional team names together.
- Common surnames and ordinary given names may be used only as random components of a clearly fictional, generated identity pool. Do not seed pools with notable NFL players or staff.
- When renaming existing content, replace the complete team identity consistently: city, team name, stadium name, standings, schedules, news, save data, tests, and UI text.
- When adding generated players or staff, use project-owned name pools or a generator that prevents duplicates and accidental cross-generation. Do not scrape or import sports databases.
- Preserve sports-generic terminology, positions, roster rules, and mechanics that are not proprietary identities.

Before finishing a change that touches names or visible league data:

1. Search the repository for team, player, coach, and stadium name strings.
2. Search for recognizable real names or real franchise nicknames.
3. Add or update a focused test that fails if prohibited identities are introduced.
4. Verify title screens, rosters, draft results, free agency, standings, news, save migrations, and UI rendering.

## Project conventions

- This is a browser-only JavaScript application. Do not introduce a framework or build step unless the repository is intentionally migrated.
- Keep the existing separation:
  - `data.js`: league data, initialization, save persistence, draft data, and shared constants/helpers.
  - `sim.js`: season, postseason, offseason, contracts, and simulation rules.
  - `ui.js`: tabs, rendering, modals, and browser interactions.
  - `index.html`: page structure and script/style loading.
  - `style.css`: presentation.
  - `tests/season.test.js`: Node.js VM-based behavior and regression coverage.
- Use plain JavaScript and existing global/helper patterns unless a change is substantial enough to justify a migration. Preserve browser compatibility.
- Avoid changing save schema in place. Implement backward-compatible save migration and add a regression test for existing save slots.
- Keep DOM updates in `ui.js` and simulation/state mutations in `sim.js` or `data.js` helpers. Do not embed large business rules in HTML event handlers.
- Preserve the 5-save-slot IndexedDB model, 53-player active roster, 16-player practice squad, salary cap, draft, free agency, and offseason flow unless the task explicitly changes them.
- Use Node.js built-in test tools. The current validation command is `node --test tests/season.test.js`.

## Fictional identity implementation

The league uses 32 original franchises from `TEAMS_DATA`. Team IDs 0-31 are stable and must not be reordered.

- Fictional team catalog fields include city, nickname, abbreviation, conference, division, market size, primary/secondary colors, and stadium identity.
- Player, prospect, and staff generation uses project-owned fictional name pools.
- Existing saves are migrated by team ID rather than rewritten by display-name text. Migration preserves standings, roster membership, contracts, and league state while replacing team/stadium/staff/player identities.
- The migration is guarded by `fictionalIdentityVersion` so names are not randomized repeatedly.
- Conference names are project-specific (`Federal` and `Continental`). Do not restore NFL conference abbreviations or real franchise identities.

## After identity migration

The next gameplay feature should be a player-trading system, because it is a natural GM action and is not currently implemented in the repository. Its roadmap is:

1. Add trade offer state and an asset model for players, draft picks, and optional future considerations.
2. Add a draft-pick ownership model that updates after trades and survives offseason rollover.
3. Implement AI trade evaluation using roster needs, player value, contracts, draft pick value, and salary/cap fit.
4. Add the trade UI to the roster and league views with confirmation and validation.
5. Persist trades and add tests for accepted, rejected, salary-cap, invalid-pick, and multi-asset scenarios.

Do not claim trades, player development, contracts, or other systems are complete unless the repository implementation and tests demonstrate them.
