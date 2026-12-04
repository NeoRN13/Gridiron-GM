const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function createGame() {
  const elements = new Map();
  const getElementById = id => {
    if (!elements.has(id)) {
      elements.set(id, {
        textContent: "",
        innerHTML: "",
        className: "",
        classList: { add() {}, remove() {}, toggle() {} }
      });
    }
    return elements.get(id);
  };
  const context = vm.createContext({
    alert(message) { throw new Error(message); },
    document: {
      getElementById,
      querySelectorAll() { return []; }
    },
    localStorage: {
      getItem() { return null; },
      setItem() {},
      removeItem() {}
    }
  });
  ["data.js", "sim.js", "ui.js"].forEach(file => {
    const source = fs.readFileSync(path.join(__dirname, "..", file), "utf8");
    vm.runInContext(source, context, { filename: file });
  });
  vm.runInContext("initNewLeague(31); G.leagueBaseCap = 10000;", context);
  return context;
}

test("full regular season advances through the NFL playoff bracket", () => {
  const context = createGame();
  const league = () => vm.runInContext("G", context);
  const schedule = league().schedule;
  const teamGameCounts = Array(32).fill(0);
  const teamByeCounts = Array(32).fill(0);

  assert.equal(schedule.length, 18);
  schedule.forEach((week, weekIndex) => {
    const teamsPlaying = new Set();
    week.forEach(game => {
      assert.equal(teamsPlaying.has(game.homeId), false, "team scheduled twice in a week");
      assert.equal(teamsPlaying.has(game.awayId), false, "team scheduled twice in a week");
      teamsPlaying.add(game.homeId);
      teamsPlaying.add(game.awayId);
      teamGameCounts[game.homeId]++;
      teamGameCounts[game.awayId]++;
    });
    if (weekIndex >= 4 && weekIndex <= 13) {
      for (let teamId = 0; teamId < 32; teamId++) {
        if (!teamsPlaying.has(teamId)) teamByeCounts[teamId]++;
      }
    } else {
      assert.equal(teamsPlaying.size, 32, `unexpected bye in week ${weekIndex + 1}`);
    }
  });
  assert.equal(schedule[17].length, 16, "Week 18 should contain 16 games");
  assert.ok(teamGameCounts.every(count => count === 17), "each team should have 17 regular-season games");
  assert.ok(teamByeCounts.every(count => count === 1), "each team should have one bye in Weeks 5-14");

  for (let week = 0; week < 18; week++) vm.runInContext("simWeek()", context);
  assert.equal(league().phase, "POSTSEASON");
  assert.equal(league().playoffs.rounds[0].length, 6);

  const seeds = league().playoffs.seeds;
  const seedByTeamId = {};
  ["AFC", "NFC"].forEach(conf => {
    assert.equal(seeds[conf].length, 7);
    assert.equal(seeds[conf].filter(entry => entry.divisionWinner).length, 4);
    assert.equal(seeds[conf].filter(entry => !entry.divisionWinner).length, 3);
    seeds[conf].forEach(entry => { seedByTeamId[entry.teamId] = entry.seed; });
    assert.equal(
      league().playoffs.rounds[0].some(game => game.homeId === seeds[conf][0].teamId || game.awayId === seeds[conf][0].teamId),
      false,
      `${conf} top seed should have a Wild Card bye`
    );
    const conferenceGames = league().playoffs.rounds[0].filter(game => league().teams[game.homeId].conf === conf);
    assert.deepEqual(Array.from(conferenceGames, game => [seedByTeamId[game.homeId], seedByTeamId[game.awayId]]), [[2, 7], [3, 6], [4, 5]]);
  });

  const regularRecords = league().teams.map(team => [team.wins, team.losses, team.pf, team.pa]);
  vm.runInContext("simWeek()", context);
  assert.equal(league().playoffs.rounds[1].length, 4);
  league().teams.forEach((team, index) => {
    assert.deepEqual([team.wins, team.losses, team.pf, team.pa], regularRecords[index]);
  });
  ["AFC", "NFC"].forEach(conf => {
    const wildCardWinners = league().playoffs.rounds[0]
      .filter(game => league().teams[game.homeId].conf === conf)
      .map(game => game.winnerId);
    const expectedSeeds = [1, ...wildCardWinners.map(teamId => seedByTeamId[teamId])].sort((a, b) => a - b);
    const divisionalGames = league().playoffs.rounds[1].filter(game => league().teams[game.homeId].conf === conf);
    assert.equal(divisionalGames.length, 2);
    assert.ok(divisionalGames.some(game => seedByTeamId[game.homeId] === 1 &&
      seedByTeamId[game.awayId] === expectedSeeds[3]), `${conf} top seed should face the lowest surviving seed`);
    divisionalGames.forEach(game => assert.ok(seedByTeamId[game.homeId] < seedByTeamId[game.awayId]));
  });

  vm.runInContext("simWeek()", context);
  assert.equal(league().playoffs.rounds[2].length, 2);
  league().playoffs.rounds[2].forEach(game => {
    assert.equal(league().teams[game.homeId].conf, league().teams[game.awayId].conf);
    assert.ok(seedByTeamId[game.homeId] < seedByTeamId[game.awayId]);
  });
  vm.runInContext("simWeek()", context);
  assert.equal(league().playoffs.rounds[3].length, 1);
  assert.equal(league().playoffs.rounds[3][0].neutralSite, true);
  assert.notEqual(league().teams[league().playoffs.rounds[3][0].homeId].conf,
    league().teams[league().playoffs.rounds[3][0].awayId].conf);
  vm.runInContext("simWeek()", context);

  assert.equal(league().phase, "OFFSEASON");
  assert.notEqual(league().playoffs.championId, null);
  assert.equal(league().champions[0].teamId, league().playoffs.championId);
  assert.deepEqual(Array.from(league().playoffs.rounds, round => round.length), [6, 4, 2, 1]);
  assert.ok(league().playoffs.rounds.flat().every(game => game.played));
  assert.match(vm.runInContext("viewPlayoffs()", context), /League Championship/);
});
