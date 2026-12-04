const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function createIndexedDB() {
  const records = new Map();
  let hasStore = false;
  const database = {
    objectStoreNames: { contains() { return hasStore; } },
    createObjectStore() { hasStore = true; },
    transaction() {
      const transaction = {};
      transaction.objectStore = () => ({
        getAll() {
          const request = {};
          queueMicrotask(() => {
            request.result = [...records.values()];
            if (request.onsuccess) request.onsuccess();
          });
          return request;
        },
        put(record) {
          records.set(record.id, record);
          queueMicrotask(() => { if (transaction.oncomplete) transaction.oncomplete(); });
        },
        delete(id) {
          records.delete(id);
          queueMicrotask(() => { if (transaction.oncomplete) transaction.oncomplete(); });
        }
      });
      return transaction;
    }
  };
  return {
    open() {
      const request = {};
      queueMicrotask(() => {
        request.result = database;
        if (!hasStore && request.onupgradeneeded) request.onupgradeneeded();
        if (request.onsuccess) request.onsuccess();
      });
      return request;
    }
  };
}

async function createGame(initializeGame = true) {
  const elements = new Map();
  const storage = new Map();
  const getElementById = id => {
    if (!elements.has(id)) {
      elements.set(id, {
        textContent: "",
        innerHTML: "",
        className: "",
        style: {},
        dataset: {},
        setAttribute() {},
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
      getItem(key) { return storage.has(key) ? storage.get(key) : null; },
      setItem(key, value) { storage.set(key, String(value)); },
      removeItem(key) { storage.delete(key); }
    },
    indexedDB: createIndexedDB()
  });
  ["data.js", "sim.js", "ui.js"].forEach(file => {
    const source = fs.readFileSync(path.join(__dirname, "..", file), "utf8");
    vm.runInContext(source, context, { filename: file });
  });
  context.testStorage = storage;
  if (initializeGame) {
    await vm.runInContext("activeSaveSlotId = 1; initNewLeague(31); G.leagueBaseCap = 10000;", context);
    await vm.runInContext("saveWriteQueue", context);
  } else {
    await vm.runInContext("render()", context);
  }
  return context;
}

test("supports independent save slots and migrates an existing single save", async () => {
  const context = await createGame(false);
  const storage = context.testStorage;
  const run = script => vm.runInContext(script, context);
  const title = run('document.getElementById("appMain").innerHTML');
  assert.match(title, /GRIDIRON GM/);
  assert.match(title, /5 Save Slots/);

  await run("startNewGameInSlot(1, 0)");
  await run("G.week = 7; saveGame()");
  await run("startNewGameInSlot(2, 1)");
  await run("G.week = 12; saveGame()");
  await run("returnToTitleScreen()");
  const storedSlots = await run("getSaveSlots()");
  assert.equal(storedSlots.filter(slot => slot.game).length, 2);

  await run("loadSaveSlot(1)");
  assert.equal(run("G.userTeamId"), 0);
  assert.equal(run("G.week"), 7);
  await run("loadSaveSlot(2)");
  assert.equal(run("G.userTeamId"), 1);
  assert.equal(run("G.week"), 12);

  await run("deleteSaveSlotData(1); deleteSaveSlotData(2)");
  storage.set("gridiron_gm_save_v1", JSON.stringify(storedSlots[0].game));
  const migratedSlots = await run("getSaveSlots()");
  assert.equal(migratedSlots[0].game.userTeamId, 0);
  assert.equal(storage.has("gridiron_gm_save_v1"), false);
});

test("generates round-based prospects with combine-driven ratings and rare late gems", async () => {
  const context = await createGame();
  const data = JSON.parse(JSON.stringify(vm.runInContext(`
    (() => {
      const prospects = genDraftClass(2027);
      const average = (round, key) => {
        const group = prospects.filter(player => player.projectedRound === round);
        return group.reduce((sum, player) => sum + player[key], 0) / group.length;
      };
      return {
        count: prospects.length,
        roundCounts: [1,2,3,4,5,6,7].map(round =>
          prospects.filter(player => player.projectedRound === round).length),
        undraftedCount: prospects.filter(player => !player.draftable).length,
        firstRoundOvr: average(1, "ovr"),
        seventhRoundOvr: average(7, "ovr"),
        firstRoundPot: average(1, "pot"),
        seventhRoundPot: average(7, "pot"),
        lateGems: prospects.filter(player => player.lateRoundGem)
          .map(player => ({ round: player.projectedRound, pot: player.pot })),
        fictionalNames: prospects.every(player => {
          const [first, last] = player.name.split(" ");
          return FIRST_NAMES.includes(first) && LAST_NAMES.includes(last);
        }),
        stableTeamIds: TEAMS_DATA.every((team, id) =>
          Number.isInteger(id) && Boolean(team.city && team.name && team.abbr)),
        combineValid: prospects.every(player =>
          player.combine.grade >= 10 && player.combine.grade <= 99 &&
          player.combine.impactOvr === getCombineRatingImpact(player.combine.grade).impactOvr &&
          player.combine.impactPot === getCombineRatingImpact(player.combine.grade).impactPot)
      };
    })()
  `, context)));

  assert.equal(data.count, 262);
  assert.deepEqual(data.roundCounts, [32,32,32,32,32,32,64]);
  assert.equal(data.undraftedCount, 6);
  assert.ok(data.firstRoundOvr > data.seventhRoundOvr + 10);
  assert.ok(data.firstRoundPot > data.seventhRoundPot + 10);
  assert.ok(data.lateGems.every(player => player.round >= 5 && player.pot >= 88));
  assert.equal(data.combineValid, true);
  assert.equal(data.fictionalNames, true);
  assert.equal(data.stableTeamIds, true);
  const gemOdds = JSON.parse(JSON.stringify(vm.runInContext(`
    (() => {
      const originalRandom = Math.random;
      try {
        Math.random = () => 0.019;
        const gem = genDraftProspect(2027, 5, 1);
        Math.random = () => 0.02;
        const ordinary = genDraftProspect(2027, 5, 1);
        return { gem: gem.lateRoundGem, ordinary: ordinary.lateRoundGem };
      } finally {
        Math.random = originalRandom;
      }
    })()
  `, context)));
  assert.deepEqual(gemOdds, { gem: true, ordinary: false },
    "late-round gems should occur only below the two-percent threshold");
  assert.deepEqual(JSON.parse(JSON.stringify(vm.runInContext("getCombineRatingImpact(100)", context))),
    { impactOvr: 4, impactPot: 6 });
  assert.deepEqual(JSON.parse(JSON.stringify(vm.runInContext("getCombineRatingImpact(0)", context))),
    { impactOvr: -4, impactPot: -6 });
  assert.deepEqual(JSON.parse(JSON.stringify(vm.runInContext(
    "getDraftProspectRatings(70, 84, { impactOvr: 4, impactPot: 6 }, 70, 70, 0, false)", context))),
  { ovr: 74, pot: 90 }, "combine scores should directly raise both OVR and POT");
  assert.deepEqual(JSON.parse(JSON.stringify(vm.runInContext(
    "getDraftProspectRatings(70, 84, { impactOvr: -4, impactPot: -6 }, 70, 70, 0, false)", context))),
  { ovr: 66, pot: 78 }, "poor combine scores should directly lower both OVR and POT");
});

test("the seven-round draft gives every team distinct selections, including team zero", async () => {
  const context = await createGame();
  const result = JSON.parse(JSON.stringify(vm.runInContext(`
    (() => {
      const previousGame = G;
      try {
        const teams = Array.from({ length: 32 }, (_, id) => ({
          id, wins: 0, losses: 0, pf: 0, pa: 0, roster: [], draftPicks: []
        }));
        G = {
          year: 2026, userTeamId: 0, phase: "OFFSEASON", offseasonStage: "DRAFT",
          teams, draftClass: genDraftClass(2027), draftPicks: [], draftHistory: [], draftPickIdx: 0
        };
        initializeDraftOrder();
        while (G.draftPickIdx < G.draftPicks.length) {
          const pick = G.draftPicks[G.draftPickIdx];
          if (pick.currentTeamId !== G.userTeamId) {
            if (!simulateAIDraftPicks()) throw new Error("AI draft stalled.");
            continue;
          }
          const prospect = G.draftClass.find(player =>
            player.draftable && player.draftedBy === null);
          if (!prospect || !makeUserDraftSelection(prospect.id)) {
            throw new Error("User draft stalled.");
          }
        }
        return {
          pickCount: G.draftPicks.length,
          historyCount: G.draftHistory.length,
          uniqueProspects: new Set(G.draftHistory.map(pick => pick.playerId)).size,
          userPicks: G.draftHistory.filter(pick => pick.teamId === G.userTeamId).length,
          roundCounts: [1,2,3,4,5,6,7].map(round =>
            G.draftHistory.filter(pick => pick.round === round).length),
          remainingUndrafted: G.draftClass.filter(player => player.draftedBy === null).length
        };
      } finally {
        G = previousGame;
      }
    })()
  `, context)));

  assert.deepEqual(result, {
    pickCount: 224,
    historyCount: 224,
    uniqueProspects: 224,
    userPicks: 7,
    roundCounts: [32,32,32,32,32,32,32],
    remainingUndrafted: 38
  });
});

test("draft order applies playoff tiers, SOS tiebreakers, and preserves traded pick owners", async () => {
  const context = await createGame();
  const result = JSON.parse(JSON.stringify(vm.runInContext(`
    (() => {
      const previousGame = G;
      try {
        const teams = Array.from({ length: 32 }, (_, id) => ({
          id, wins: id < 2 ? 3 : id < 16 ? 8 : 3,
          losses: id < 2 ? 7 : id < 16 ? 2 : 7,
          pf: 0, pa: 0, roster: [], draftPicks: []
        }));
        teams[2].wins = 2; teams[2].losses = 8;
        teams[3].wins = 4; teams[3].losses = 6;
        teams[30].draftPicks.push({
          year: 2027, round: 1, pick: 1, originalTeamId: 0, origTeamId: 0,
          currentTeamId: 30, teamId: 30
        });
        const sosGames = [{ homeId: 0, awayId: 2 }, { homeId: 1, awayId: 3 }];
        for (let id = 16; id < 32; id++) sosGames.push({ homeId: id, awayId: 4 });
        const rounds = [
          [[2,3,2],[4,5,4],[6,7,6],[8,9,8],[10,11,10],[12,13,12]],
          [[14,2,14],[15,4,15],[6,8,6],[10,12,10]],
          [[14,6,14],[15,10,15]],
          [[14,15,14]]
        ].map(round => round.map(([homeId, awayId, winnerId]) =>
          ({ homeId, awayId, winnerId, homeScore: 1, awayScore: 0, played: true })));
        G = {
          year: 2026, userTeamId: 31, phase: "OFFSEASON", offseasonStage: "DRAFT",
          teams, schedule: [sosGames],
          playoffs: { rounds, championId: 14 }, draftClass: genDraftClass(2027),
          draftPicks: [], draftHistory: [], draftTradeHistory: [], draftPickIdx: 0
        };
        G.draftClass.filter(player => player.draftable).forEach(player => {
          player.ovr = 50;
          player.pot = 55;
          player.draftGrade = 20;
          player.projectedRound = 7;
        });
        initializeDraftOrder();
        return {
          firstTwo: G.draftPicks.slice(0, 2).map(pick => pick.originalTeamId),
          playoffGroups: [
            G.draftPicks.slice(18, 24), G.draftPicks.slice(24, 28),
            G.draftPicks.slice(28, 30), G.draftPicks.slice(30, 31),
            G.draftPicks.slice(31, 32)
          ].map(group => group.map(pick => pick.originalTeamId).sort((a, b) => a - b)),
          tradedPick: G.draftPicks.find(pick =>
            pick.round === 1 && pick.originalTeamId === 0),
          count: G.draftPicks.length,
          picksForCurrentOwner: G.teams[30].draftPicks.some(pick =>
            pick.year === 2027 && pick.round === 1 && pick.originalTeamId === 0)
        };
      } finally {
        G = previousGame;
      }
    })()
  `, context)));

  assert.deepEqual(result.firstTwo, [0, 1],
    "the lower-SOS team should win a tied non-playoff record");
  assert.deepEqual(result.playoffGroups, [
    [3,5,7,9,11,13], [2,4,8,12], [6,10], [15], [14]
  ]);
  assert.equal(result.tradedPick.originalTeamId, 0);
  assert.equal(result.tradedPick.currentTeamId, 30);
  assert.equal(result.count, 224);
  assert.equal(result.picksForCurrentOwner, true);
});

test("compensatory picks fill Rounds 3–7 and a 256-pick draft preserves roster and cap rules", async () => {
  const context = await createGame();
  const result = JSON.parse(JSON.stringify(vm.runInContext(`
    (() => {
      const year = 2027;
      G.year = 2026;
      G.userTeamId = 31;
      G.phase = "OFFSEASON";
      G.offseasonStage = "DRAFT";
      G.playoffs = null;
      G.draftClass = genDraftClass(year);
      G.draftPicks = [];
      G.draftHistory = [];
      G.draftTradeHistory = [];
      let signing = 0;
      for (let formerTeamId = 0; formerTeamId < 8; formerTeamId++) {
        for (let loss = 0; loss < 4; loss++) {
          const player = genPlayer("WR", false, "depth");
          player.id = "compensatory_" + signing;
          player.ovr = 70 + loss;
          player.previousTeamId = formerTeamId;
          player.freeAgentAcquisitionYear = year;
          player.squad = "ROOKIE";
          G.teams[8 + (signing % 24)].roster.push(player);
          signing++;
        }
      }
      initializeDraftOrder();
      const initial = {
        count: G.draftPicks.length,
        compensatoryCount: G.draftPicks.filter(pick => pick.isCompensatory).length,
        roundCounts: [1,2,3,4,5,6,7].map(round =>
          G.draftPicks.filter(pick => pick.round === round).length),
        compRounds: G.draftPicks.filter(pick => pick.isCompensatory)
          .map(pick => pick.round).filter((round, index, list) => list.indexOf(round) === index)
      };
      while (G.draftPickIdx < G.draftPicks.length) {
        const pick = G.draftPicks[G.draftPickIdx];
        if (pick.currentTeamId !== G.userTeamId) {
          if (!simulateAIDraftPicks()) throw new Error("AI draft stalled.");
        } else {
          const prospect = G.draftClass.find(player =>
            player.draftable && player.draftedBy === null);
          if (!prospect || !makeUserDraftSelection(prospect.id)) {
            throw new Error("User draft stalled.");
          }
        }
      }
      const drafted = G.teams.flatMap(team =>
        team.roster.filter(player => Number.isInteger(player.draftedBy)));
      const firstRounder = drafted.find(player => player.draftOverall === 1);
      const secondRounder = drafted.find(player => player.draftRound === 2);
      return {
        initial,
        picks: G.draftHistory.length,
        uniquePlayers: new Set(G.draftHistory.map(selection => selection.playerId)).size,
        undrafted: G.draftClass.filter(player => player.draftedBy === null).length,
        contractsValid: drafted.every(player => player.contract.yearsLeft === 4 &&
          player.contract.hasFifthYearOption === (player.draftRound === 1) &&
          Number.isFinite(player.contract.baseSalary + player.contract.proratedBonus) &&
          player.contract.baseSalary + player.contract.proratedBonus > 0),
        guaranteesValid: drafted.every(player =>
          player.contract.guaranteePercentage === (player.draftRound === 1 ? 1 :
            player.draftRound === 2 ? 0.5 : player.draftRound === 3 ? 0.25 : 0.1)),
        firstRoundOption: firstRounder.contract.hasFifthYearOption,
        secondRoundOption: secondRounder.contract.hasFifthYearOption,
        userRoster: {
          active: G.teams[G.userTeamId].roster.filter(player => player.squad === "ACTIVE").length,
          practice: G.teams[G.userTeamId].roster.filter(player => player.squad === "PS").length,
          rookies: G.teams[G.userTeamId].roster.filter(player =>
            player.squad === "ROOKIE" && Number.isInteger(player.draftedBy)).length,
          capFinite: Number.isFinite(getTeamCapInfo(G.teams[G.userTeamId]).totalUsed),
          capUnderLimit: getTeamCapInfo(G.teams[G.userTeamId]).totalUsed < G.leagueBaseCap
        },
        tradeCount: G.draftTradeHistory.length
      };
    })()
  `, context)));

  assert.equal(result.initial.count, 256);
  assert.equal(result.initial.compensatoryCount, 32);
  assert.deepEqual(result.initial.roundCounts, [32,32,39,39,38,38,38]);
  assert.deepEqual(result.initial.compRounds, [3,4,5,6,7]);
  assert.equal(result.picks, 256);
  assert.equal(result.uniquePlayers, 256);
  assert.equal(result.undrafted, 6);
  assert.equal(result.contractsValid, true);
  assert.equal(result.guaranteesValid, true);
  assert.equal(result.firstRoundOption, true);
  assert.equal(result.secondRoundOption, false);
  assert.deepEqual(result.userRoster, {
    active: 53, practice: 16, rookies: 7, capFinite: true, capUnderLimit: true
  });
});

test("CPU draft evaluation blends scouted OVR/POT, positional needs, and Round 1 premiums", async () => {
  const context = await createGame();
  const result = JSON.parse(JSON.stringify(vm.runInContext(`
    (() => {
      const team = G.teams[0];
      const qb = {
        id: "qb_target", pos: "QB", draftable: true, draftedBy: null,
        ovr: 82, pot: 88, draftGrade: 80
      };
      const rb = {
        id: "rb_target", pos: "RB", draftable: true, draftedBy: null,
        ovr: 75, pot: 84, draftGrade: 88
      };
      team.roster = Object.entries(POS_TARGETS).flatMap(([position, target]) =>
        Array.from({ length: target }, () => ({ pos: position, squad: "ACTIVE" })));
      G.draftClass = [qb, rb];
      G.draftPicks = [{ round: 1 }];
      const roundOneChoice = chooseAiDraftProspect(team).prospect.id;
      G.draftPicks[0].round = 2;
      const roundTwoChoice = chooseAiDraftProspect(team).prospect.id;
      team.roster = team.roster.filter(player => player.pos !== "QB");
      const neededQuarterbackChoice = chooseAiDraftProspect(team).prospect.id;
      return { roundOneChoice, roundTwoChoice, neededQuarterbackChoice };
    })()
  `, context)));

  assert.equal(result.roundOneChoice, "qb_target",
    "the Round 1 premium should make an otherwise lower-rated premium position the top fit");
  assert.equal(result.roundTwoChoice, "rb_target",
    "without the premium, the blended scouting grade should drive the selection");
  assert.equal(result.neededQuarterbackChoice, "qb_target",
    "a major positional need should outweigh a modest difference in prospect grade");
});

test("pick value chart and CPU/user draft-up trades exchange only future pick ownership", async () => {
  const context = await createGame();
  const result = JSON.parse(JSON.stringify(vm.runInContext(`
    (() => {
      G.teams.forEach(team => {
        team.roster = [];
        team.wins = team.id === 0 ? 0 : 17;
        team.losses = team.id === 0 ? 17 : 0;
      });
      G.userTeamId = 0;
      G.phase = "OFFSEASON";
      G.offseasonStage = "DRAFT";
      G.draftClass = genDraftClass(2027);
      G.draftPicks = [];
      G.draftHistory = [];
      G.draftTradeHistory = [];
      G.draftClass.filter(player => player.draftable).forEach(player => {
        player.ovr = 50;
        player.pot = 55;
        player.draftGrade = 20;
        player.projectedRound = 7;
      });
      const elite = G.draftClass.find(player => player.draftable);
      elite.ovr = 99;
      elite.pot = 99;
      elite.draftGrade = 99;
      elite.projectedRound = 1;
      initializeDraftOrder();
      const originalFirstPick = G.draftPicks[0];
      const onClockBoard = viewDraft();
      const offers = getDraftTradeOffers(originalFirstPick);
      G.draftTradeOffers = offers;
      const accepted = offers.length ? acceptDraftTradeOffer(offers[0].id) : false;
      const cpuTurnBoard = viewDraft();
      return {
        values: [1, 32, 224].map(getDraftPickTradeValue),
        offerCount: offers.length,
        offerFair: offers.length > 0 &&
          offers[0].offeredValue >= offers[0].requestedValue * 1.05,
        accepted,
        currentOverall: G.draftPicks[G.draftPickIdx].overall,
        currentOwner: G.draftPicks[G.draftPickIdx].currentTeamId,
        originalOwner: G.draftPicks[G.draftPickIdx].originalTeamId,
        tradeCount: G.draftTradeHistory.length,
        firstPickOwner: offers.length ? offers[0].teamId : null,
        onClockBoard,
        cpuTurnBoard
      };
    })()
  `, context)));

  assert.equal(result.values[0], 1000);
  assert.ok(result.values[0] > result.values[1] && result.values[1] > result.values[2]);
  assert.equal(result.offerCount > 0, true);
  assert.equal(result.offerFair, true);
  assert.equal(result.accepted, true);
  assert.equal(result.currentOverall, 1);
  assert.equal(result.currentOwner, result.firstPickOwner);
  assert.equal(result.originalOwner, 0);
  assert.equal(result.tradeCount, 1);
  assert.match(result.onClockBoard, /Draft Player/);
  assert.match(result.onClockBoard, /Shop Current Pick/);
  assert.match(result.cpuTurnBoard, /Sim Next Pick/);
  assert.match(result.cpuTurnBoard, /Sim to My Pick/);
  assert.match(result.cpuTurnBoard, /Sim Current Round/);
});

test("CPU trades up for a falling elite prospect when chart value and positional fit justify it", async () => {
  const context = await createGame();
  const result = JSON.parse(JSON.stringify(vm.runInContext(`
    (() => {
      const previousGame = G;
      try {
        const teams = G.teams.map(team => ({
          ...team,
          roster: [],
          wins: team.id === 0 ? 0 : 17,
          losses: team.id === 0 ? 17 : 0,
          draftPicks: team.draftPicks.map(pick => ({ ...pick }))
        }));
        G = {
          year: 2026, userTeamId: 31, phase: "OFFSEASON", offseasonStage: "DRAFT",
          teams, schedule: [], playoffs: null, draftClass: genDraftClass(2027),
          draftPicks: [], draftHistory: [], draftTradeHistory: [], draftPickIdx: 0
        };
        G.draftClass.filter(player => player.draftable).forEach(player => {
          player.ovr = 50;
          player.pot = 55;
          player.draftGrade = 20;
          player.projectedRound = 7;
        });
        const elite = G.draftClass.find(player => player.draftable);
        elite.ovr = 99;
        elite.pot = 99;
        elite.draftGrade = 99;
        elite.projectedRound = 1;
        initializeDraftOrder();
        return {
          tradeForFirstPick: G.draftTradeHistory.some(trade => trade.overall === 1),
          firstSelection: G.draftHistory.find(selection => selection.overall === 1),
          hasMovedOnClock: G.draftPickIdx > 0
        };
      } finally {
        G = previousGame;
      }
    })()
  `, context)));

  assert.equal(result.tradeForFirstPick, true);
  assert.notEqual(result.firstSelection.teamId, 0,
    "the original holder should receive lower picks when an AI team trades up");
  assert.equal(result.firstSelection.playerId.length > 0, true);
  assert.equal(result.hasMovedOnClock, true);
});

test("prospect interviews reveal football IQ, development, and game-speed reports", async () => {
  const context = await createGame();
  const prospectId = vm.runInContext("G.draftClass[0].id", context);
  const cashBefore = vm.runInContext("G.teams[G.userTeamId].cash", context);
  vm.runInContext("G.phase = 'OFFSEASON'; G.offseasonStage = 'FREE_AGENCY'", context);

  assert.equal(vm.runInContext(`interviewProspect(${JSON.stringify(prospectId)})`, context), true);
  assert.equal(vm.runInContext("G.teams[G.userTeamId].cash", context), cashBefore - 0.5);
  const board = vm.runInContext("viewDraft()", context);
  assert.match(board, /Football IQ/);
  assert.match(board, /Development/);
  assert.match(board, /Game speed/);
  assert.match(board, /Combine grade/);
  const roundSevenBoardCount = vm.runInContext(`
    (() => {
      draftRoundFilter = "7";
      return (viewDraft().match(/Projected Round 7/g) || []).length;
    })()
  `, context);
  assert.equal(roundSevenBoardCount, 64,
    "the round filter should display the full prospect group, including additional compensatory prospects");
  assert.equal(vm.runInContext(`interviewProspect(${JSON.stringify(prospectId)})`, context), false,
    "an interview should only be available once per prospect");
});

test("confirms destructive save actions with an in-app modal", async () => {
  const context = await createGame(false);
  const run = script => vm.runInContext(script, context);
  await run("startNewGameInSlot(1, 31)");
  await run("saveWriteQueue");

  await run("deleteSaveSlot(1)");
  assert.match(run('document.getElementById("modalContent").innerHTML'), /Delete franchise save/);
  await run("resolveConfirmation(false)");
  assert.ok((await run("getSaveSlots()"))[0].game, "canceling should preserve the save");

  await run("deleteSaveSlot(1)");
  await run("resolveConfirmation(true)");
  assert.equal((await run("getSaveSlots()"))[0].game, null, "confirming should delete the save");
});

test("negotiates free-agent contracts using player value, priorities, and cap limits", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  const league = run("G");
  const player = league.teams[0].roster.shift();
  player.id = "negotiation_test_player";
  player.pos = "TE";
  player.ovr = 93;
  player.age = 27;
  player.preferences = { winning: 100, role: 50, market: 50, loyalty: 50 };
  player.previousTeamId = 0;
  league.freeAgents = [player];
  league.phase = "OFFSEASON";
  league.teams[31].roster = [];
  league.leagueBaseCap = 255;
  league.teams[31].rolloverCap = 0;
  league.teams[31].wins = 12;
  league.teams[31].losses = 5;

  assert.ok(run("getPlayerMarketAav({ pos: 'TE', ovr: 93, age: 27 })") >
    run("getPlayerMarketAav({ pos: 'TE', ovr: 80, age: 27 })"));
  assert.ok(run("getPlayerMarketAav({ pos: 'TE', ovr: 93, age: 27 })") >
    run("getPlayerMarketAav({ pos: 'RB', ovr: 93, age: 27 })"));

  const offer = { years: 3, baseSalary: 20, signingBonus: 0, playingTimeBonus: 0, milestoneBonus: 0 };
  player.preferences.basePay = 100;
  const basePayPreferenceScore = run(`evaluateFreeAgentOffer(G.freeAgents[0], G.teams[31], ${JSON.stringify({
    years: 3, baseSalary: 20, signingBonus: 0, playingTimeBonus: 0, milestoneBonus: 0
  })}).score`);
  const signingBonusPreferenceScore = run(`evaluateFreeAgentOffer(G.freeAgents[0], G.teams[31], ${JSON.stringify({
    years: 3, baseSalary: 16, signingBonus: 12, playingTimeBonus: 0, milestoneBonus: 0
  })}).score`);
  assert.ok(basePayPreferenceScore > signingBonusPreferenceScore,
    "players who prefer base pay should favor a higher-base, lower-bonus structure at equal cap hit");
  assert.equal(run("getNegotiationStatus({ score: 39 }).label"), "Not likely to sign");
  assert.equal(run("getNegotiationStatus({ score: 46 }).label"), "Will consider the offer");
  assert.equal(run("getNegotiationStatus({ score: 53 }).label"), "Signs immediately");

  const winningTeamScore = run(`evaluateFreeAgentOffer(G.freeAgents[0], G.teams[31], ${JSON.stringify(offer)}).score`);
  league.teams[31].wins = 5;
  league.teams[31].losses = 12;
  const losingTeamScore = run(`evaluateFreeAgentOffer(G.freeAgents[0], G.teams[31], ${JSON.stringify(offer)}).score`);
  assert.ok(winningTeamScore > losingTeamScore, "players who prioritize winning should value winning teams more");

  league.teams[31].wins = 12;
  league.teams[31].losses = 5;
  const accepted = run(`signFreeAgent("negotiation_test_player", ${JSON.stringify({
    years: 3, baseSalary: 40, signingBonus: 30, playingTimeBonus: 2, milestoneBonus: 2
  })})`);
  assert.equal(accepted.accepted, true);
  assert.equal(league.freeAgents.length, 0);
  const signedPlayer = league.teams[31].roster.find(candidate => candidate.id === "negotiation_test_player");
  assert.equal(signedPlayer.contract.yearsLeft, 3);
  assert.equal(signedPlayer.contract.proratedBonus, 10);
  assert.deepEqual(JSON.parse(JSON.stringify(signedPlayer.contract.incentives)), { playingTime: 2, milestone: 2 });
  assert.equal(league.teams[31].cash, 55);
  signedPlayer.stats.games = 17;
  signedPlayer.stats.recTD = 8;
  assert.equal(run(`getEarnedIncentives(G.teams[31].roster.find(player => player.id === "negotiation_test_player"))`), 4);

  league.teams[31].roster = [];
  league.leagueBaseCap = 0.5;
  league.teams[31].rolloverCap = 0;
  league.freeAgents = [{ id: "cap_test", pos: "TE", ovr: 70, age: 25, preferences: {} }];
  const capRejected = run(`evaluateFreeAgentOffer(
    G.freeAgents[0],
    G.teams[31],
    { years: 1, baseSalary: 1, signingBonus: 0, playingTimeBonus: 0, milestoneBonus: 0 }
  )`);
  assert.equal(capRejected.accepted, false);
  assert.match(capRejected.reason, /cap/);
});

test("previews negotiation cap and positional value and accumulates career stats once", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  const previewAndComparison = JSON.parse(JSON.stringify(run(`
    (() => {
    G.teams.forEach(team => { team.roster = []; });
    const player = genPlayer("TE", false, "depth");
    player.id = "negotiation_preview_player";
    player.ovr = 93;
    player.age = 27;
    player.stats.games = 17;
    player.stats.rec = 64;
    player.stats.recTargets = 82;
    player.stats.recYds = 810;
    player.stats.penalties = 3;
    player.stats.penYds = 25;
    player.careerStats.rec = 64;
    player.careerStats.recTargets = 82;
    player.careerStats.recYds = 810;
    player.careerStats.penalties = 3;
    player.careerStats.penYds = 25;
    player.lastSeasonYear = G.year - 1;
    G.userTeamId = 0;
    G.freeAgents = [player];
    G.phase = "OFFSEASON";
    G.leagueBaseCap = 300;
    G.teams[0].rolloverCap = 0;
    G.teams[0].deadCapCurrent = 0;
    G.teams[1].roster = [10, 12, 14].map((salary, index) => ({
      id: "peer_" + index,
      pos: "TE",
      ovr: 92 + index,
      age: 26 + index,
      squad: "ACTIVE",
      contract: { baseSalary: salary, proratedBonus: 2 }
    }));
    const offer = { years: 3, baseSalary: 20, signingBonus: 6 };
    const preview = getNegotiationCapPreview(G.teams[0], offer);
    const comparison = getPositionContractComparison(player, preview.capHit);
    openFreeAgentNegotiationModal(player.id);
    document.getElementById("negYears").value = 2;
    document.getElementById("negBaseSalary").value = 18;
    document.getElementById("negSigningBonus").value = 4;
    updateNegotiationPreview(player.id);
    return {
      preview,
      comparison,
      modal: document.getElementById("modalContent").innerHTML,
      updatedCapHit: document.getElementById("negCapHit").textContent,
      updatedCapAfter: document.getElementById("negCapAfter").textContent
    };
    })()
  `)));
  assert.deepEqual(previewAndComparison.preview, { capBefore: 300, capHit: 22, capAfter: 278 });
  assert.equal(previewAndComparison.comparison.averageCapHit, 14);
  assert.equal(previewAndComparison.comparison.count, 3);
  assert.equal(previewAndComparison.comparison.difference, -8);
  assert.equal(previewAndComparison.updatedCapHit, "$20.0M/yr");
  assert.equal(previewAndComparison.updatedCapAfter, "$280.0M");
  assert.match(previewAndComparison.modal, /Season and Career Stats/);
  assert.match(previewAndComparison.modal, /penalties \(25 yds\)/);
  assert.match(previewAndComparison.modal, /Available cap before offer/);
  assert.match(previewAndComparison.modal, /Comparable average cap hit/);

  const careerTotals = JSON.parse(JSON.stringify(run(`
    (() => {
    const player = genPlayer("TE", false, "depth");
    G.teams[0].roster = [player];
    player.stats.games = 17;
    player.stats.penalties = 4;
    player.stats.penYds = 30;
    addCurrentSeasonToCareer(player, G.year);
    addCurrentSeasonToCareer(player, G.year);
    const firstSeason = { games: player.careerStats.games, penalties: player.careerStats.penalties, penYds: player.careerStats.penYds };
    player.stats.games = 16;
    player.stats.penalties = 2;
    player.stats.penYds = 15;
    addCurrentSeasonToCareer(player, G.year + 1);
    return {
      firstSeason,
      afterSecondSeason: {
        games: player.careerStats.games,
        penalties: player.careerStats.penalties,
        penYds: player.careerStats.penYds
      }
    };
    })()
  `)));
  assert.deepEqual(careerTotals.firstSeason, { games: 17, penalties: 4, penYds: 30 });
  assert.deepEqual(careerTotals.afterSecondSeason, { games: 33, penalties: 6, penYds: 45 });
});

test("migrates completed-season player stats into career totals for existing saves", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  const legacyGame = JSON.parse(JSON.stringify(run("G")));
  legacyGame.phase = "OFFSEASON";
  legacyGame.year = 2025;
  const player = legacyGame.teams[legacyGame.userTeamId].roster[0];
  delete player.careerStats;
  delete player.careerStatsLastAddedYear;
  delete player.lastSeasonYear;
  player.stats.games = 17;
  player.stats.penalties = 5;
  player.stats.penYds = 40;
  context.legacyGame = legacyGame;
  await run("putSaveSlot(1, legacyGame)");
  await run("loadSaveSlot(1)");

  const migratedPlayer = run(`G.teams[G.userTeamId].roster[0]`);
  assert.equal(migratedPlayer.careerStats.games, 17);
  assert.equal(migratedPlayer.careerStats.penalties, 5);
  assert.equal(migratedPlayer.careerStats.penYds, 40);
  assert.equal(migratedPlayer.careerStatsLastAddedYear, 2025);
  assert.equal(migratedPlayer.lastSeasonYear, 2025);
  assert.equal(run("G.offseasonStage"), "DRAFT",
    "existing offseason saves should resume with the draft window open");
  assert.equal(run("G.draftPicks.length"), 224,
    "legacy offseason saves should receive a complete draft order");

  const legacyDecisionGame = JSON.parse(JSON.stringify(legacyGame));
  legacyDecisionGame.phase = "CONTRACT_DECISIONS";
  legacyDecisionGame.offseasonStage = undefined;
  legacyDecisionGame.draftClass = [];
  context.legacyDecisionGame = legacyDecisionGame;
  await run("putSaveSlot(2, legacyDecisionGame)");
  await run("loadSaveSlot(2)");
  assert.equal(run("G.offseasonStage"), "RESIGNING",
    "existing contract-decision saves should resume in the re-signing window");
  assert.ok(run("G.draftClass.length") > 0,
    "legacy contract-decision saves should get the upcoming draft class for scouting");
});

test("migrates legacy draft-pick ownership without losing traded pick origins", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  const legacyGame = JSON.parse(JSON.stringify(run("G")));
  legacyGame.phase = "OFFSEASON";
  legacyGame.offseasonStage = "DRAFT";
  legacyGame.year = 2025;
  legacyGame.draftYear = 2026;
  legacyGame.draftPickIdx = 0;
  legacyGame.draftClass = run("genDraftClass(2026)");
  legacyGame.draftPicks = Array.from({ length: 224 }, (_, index) => {
    const round = Math.floor(index / 32) + 1;
    const pick = index % 32 + 1;
    return {
      year: 2026, round, pick, overall: index + 1,
      teamId: round === 1 && pick === 1 ? 30 : pick - 1,
      originalTeamId: round === 1 && pick === 1 ? 0 : pick - 1,
      playerId: null
    };
  });
  context.legacyDraftGame = legacyGame;
  await run("putSaveSlot(3, legacyDraftGame)");
  await run("loadSaveSlot(3)");

  assert.equal(run("G.draftPicks[0].originalTeamId"), 0);
  assert.equal(run("G.draftPicks[0].currentTeamId"), 30);
  assert.equal(run("G.draftPicks[0].teamId"), 30);
});

test("generates realistic passing and rushing volume across a 17-game season", async () => {
  const context = await createGame();
  const result = JSON.parse(JSON.stringify(vm.runInContext(`
    (() => {
      const qb = genPlayer("QB", false, "star");
      const rbs = [genPlayer("RB", false, "star"), genPlayer("RB", false, "starter")];
      const targets = [
        genPlayer("WR", false, "starter"),
        genPlayer("WR", false, "starter"),
        genPlayer("TE", false, "starter")
      ];
      G.teams[0].roster = [qb, ...rbs, ...targets];
      G.teams[1].roster = [];
      Math.random = () => 0.5;
      for (let drive = 0; drive < 17 * 12; drive++) {
        creditPossessionStats(G.teams[0], G.teams[1], false, false);
      }
      const all = G.teams[0].roster.map(player => player.stats);
      return {
        passAtt: qb.stats.passAtt,
        passCmp: qb.stats.passCmp,
        passYds: qb.stats.passYds,
        rushAtt: rbs.reduce((total, player) => total + player.stats.rushAtt, 0),
        rushYds: rbs.reduce((total, player) => total + player.stats.rushYds, 0),
        recTargets: all.reduce((total, stats) => total + stats.recTargets, 0),
        receptions: all.reduce((total, stats) => total + stats.rec, 0),
        receivingYards: all.reduce((total, stats) => total + stats.recYds, 0),
        targetsAreConsistent: all.every(stats => stats.rec <= stats.recTargets)
      };
    })()
  `, context)));

  assert.equal(result.passAtt, 17 * 12 * 3);
  assert.equal(result.passCmp, 17 * 12 * 2);
  assert.equal(result.rushAtt, 17 * 12 * 2);
  assert.equal(result.receptions, result.passCmp);
  assert.equal(result.recTargets, result.passAtt);
  assert.equal(result.receivingYards, result.passYds);
  assert.equal(result.rushYds / result.rushAtt, 4);
  assert.equal(result.targetsAreConsistent, true);
});
test("full regular season advances through the league playoff bracket", async () => {
  const context = await createGame();
  const league = () => vm.runInContext("G", context);
  const schedule = league().schedule;
  const teamGameCounts = Array(32).fill(0);
  const teamByeCounts = Array(32).fill(0);

  assert.equal(league().teams.length, 32);
  assert.equal(new Set(league().teams.map(team => team.abbr)).size, 32);
  league().teams.forEach((team, teamId) => {
    assert.equal(team.id, teamId);
    assert.ok(team.city && team.name && team.stadium.name);
    assert.ok(team.conf === "Federal" || team.conf === "Continental");
    assert.match(team.stadium.name, new RegExp(team.city));
  });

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
  ["Federal", "Continental"].forEach(conf => {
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
  ["Federal", "Continental"].forEach(conf => {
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
  vm.runInContext("G.teams[G.userTeamId].roster[0].contract.yearsLeft = 1", context);
  vm.runInContext("simWeek()", context);

  assert.equal(league().phase, "CONTRACT_DECISIONS");
  assert.equal(league().offseasonStage, "RESIGNING");
  assert.notEqual(league().playoffs.championId, null);
  assert.equal(league().champions[0].teamId, league().playoffs.championId);
  assert.deepEqual(Array.from(league().playoffs.rounds, round => round.length), [6, 4, 2, 1]);
  assert.ok(league().playoffs.rounds.flat().every(game => game.played));
  assert.match(vm.runInContext("viewPlayoffs()", context), /League Championship/);
  assert.equal(league().freeAgents.length, 0, "free agency should wait for expiring-contract decisions");
  const pendingIds = Array.from(league().pendingContractDecisions);
  assert.ok(pendingIds.length > 0, "the user should be prompted about expiring players");
  assert.match(vm.runInContext("viewFreeAgents()", context), /Expiring Contracts/);
  assert.equal(vm.runInContext("currentTab = 'hub'; render(); currentTab", context), "hub",
    "the user should be able to leave the expiring-contract screen");
  assert.match(vm.runInContext("viewHub()", context), /Open Free Agency/);
  const resignId = pendingIds.find(playerId =>
    league().teams[league().userTeamId].roster.find(player => player.id === playerId).squad === "ACTIVE");
  assert.ok(resignId, "an expiring active-roster player should be available to re-sign");
  const askingTerms = JSON.parse(JSON.stringify(vm.runInContext(
    `getPlayerAskingTerms(G.teams[G.userTeamId].roster.find(player => player.id === ${JSON.stringify(resignId)}))`,
    context
  )));
  const resignOffer = {
    years: Math.min(5, askingTerms.years + 1),
    baseSalary: Math.round(askingTerms.marketAav * 1.5 * 10) / 10,
    signingBonus: 0,
    playingTimeBonus: 0,
    milestoneBonus: 0
  };
  const resignResult = vm.runInContext(
    `signFreeAgent(${JSON.stringify(resignId)}, ${JSON.stringify(resignOffer)})`,
    context
  );
  assert.equal(resignResult.accepted, true);
  const playerAfterOffer = league().teams[league().userTeamId].roster.find(player => player.id === resignId);
  assert.equal(playerAfterOffer.contract.yearsLeft, 1, "the current-season contract stays intact until rollover");
  const pendingContract = playerAfterOffer.pendingContract;
  assert.equal(pendingContract.yearsLeft, resignOffer.years);
  const practiceSquadId = Array.from(league().pendingContractDecisions).find(playerId =>
    league().teams[league().userTeamId].roster.find(player => player.id === playerId).squad === "PS");
  assert.ok(practiceSquadId, "practice-squad expirations should also require a decision");
  assert.equal(vm.runInContext(`reSignPracticeSquadPlayer(${JSON.stringify(practiceSquadId)})`, context), true);
  const remainingIds = Array.from(league().pendingContractDecisions);
  assert.ok(remainingIds.length > 0, "some expiring players should remain undecided for the deadline test");
  remainingIds.slice(0, -1).forEach(playerId =>
    vm.runInContext(`releaseExpiringPlayer(${JSON.stringify(playerId)})`, context));
  const skippedId = remainingIds[remainingIds.length - 1];
  assert.equal(league().phase, "CONTRACT_DECISIONS",
    "resolving or releasing players should not automatically end the re-signing window");
  assert.equal(league().pendingContractDecisions.includes(skippedId), true);
  assert.equal(vm.runInContext("advanceOffseasonStage()", context), true);
  assert.equal(league().phase, "OFFSEASON");
  assert.equal(league().offseasonStage, "FREE_AGENCY");
  assert.equal(league().pendingContractDecisions.length, 0);
  assert.equal(league().pendingSeasonRollover, null);
  assert.ok(league().freeAgents.some(player => player.id === skippedId) ||
    league().teams.some(team => team.id !== league().userTeamId &&
      team.roster.some(player => player.id === skippedId)),
  "unsigned expiring players should leave the user roster for free agency, even if AI signs them immediately");
  const resignedPlayer = league().teams[league().userTeamId].roster.find(player => player.id === resignId);
  assert.equal(resignedPlayer.contract.yearsLeft, resignOffer.years,
    "a re-signed contract should start at its full term in the next season");
  assert.equal(resignedPlayer.pendingContract, undefined);
  const retainedPracticeSquadPlayer = league().teams[league().userTeamId].roster.find(player => player.id === practiceSquadId);
  assert.equal(retainedPracticeSquadPlayer.squad, "PS");
  assert.equal(retainedPracticeSquadPlayer.contract.yearsLeft, 1);
  assert.ok(league().freeAgents.length > 0, "released and other expiring contracts should enter free agency");
  assert.equal(vm.runInContext("advanceOffseasonStage()", context), true);
  assert.equal(league().offseasonStage, "DRAFT", "draft weekend should follow free agency");
  assert.ok(league().draftPicks.length >= 224 && league().draftPicks.length <= 256);
  assert.equal(league().draftPicks.filter(pick => !pick.isCompensatory).length, 224);
  assert.equal(league().draftPicks[league().draftPickIdx].currentTeamId, league().userTeamId,
    "AI selections should advance to the user's turn");
  assert.match(vm.runInContext("viewDraft()", context), /You are on the clock/);
  assert.equal(vm.runInContext("advanceOffseasonStage()", context), false,
    "the user cannot end draft weekend before making all seven picks");
  const firstUserProspect = vm.runInContext(
    "G.draftClass.find(player => player.draftable && player.draftedBy === null).id", context);
  assert.equal(vm.runInContext(`draftProspect(${JSON.stringify(firstUserProspect)})`, context), true);
  const draftSummary = JSON.parse(JSON.stringify(vm.runInContext(`
    (() => {
      const expectedUserSelections = G.draftPicks.filter(pick =>
        pick.currentTeamId === G.userTeamId).length - 1;
      const expectedTotalSelections = G.draftPicks.length;
      let userSelections = 0;
      while (G.draftPickIdx < G.draftPicks.length) {
        const pick = G.draftPicks[G.draftPickIdx];
        if (pick.currentTeamId !== G.userTeamId) {
          if (!simulateAIDraftPicks()) throw new Error("AI draft stalled before a user pick.");
          continue;
        }
        const prospect = G.draftClass.find(player => player.draftable && player.draftedBy === null);
        if (!prospect || !makeUserDraftSelection(prospect.id)) throw new Error("User draft selection failed.");
        userSelections++;
      }
      return {
        userSelections,
        expectedUserSelections,
        expectedTotalSelections,
        totalSelections: G.draftHistory.length,
        userHistory: G.draftHistory.filter(selection => selection.teamId === G.userTeamId).length
      };
    })()
  `, context)));
  assert.equal(draftSummary.userSelections, draftSummary.expectedUserSelections);
  assert.equal(draftSummary.totalSelections, draftSummary.expectedTotalSelections);
  assert.equal(draftSummary.userHistory, draftSummary.expectedUserSelections + 1);
  assert.equal(league().draftPicks.length, draftSummary.expectedTotalSelections);
  assert.equal(vm.runInContext("advanceOffseasonStage()", context), true);
  assert.equal(league().offseasonStage, "FINAL_ROSTER",
    "the final roster period should follow draft weekend");
  assert.equal(league().draftClass.length, 0, "undrafted prospects should enter the free-agent pool");
  vm.runInContext(`
    (() => {
      const team = G.teams[G.userTeamId];
      team.roster.filter(player => player.squad === "ROOKIE").forEach(rookie => {
        const activeCount = team.roster.filter(player => player.squad === "ACTIVE").length;
        const practiceCount = team.roster.filter(player => player.squad === "PS").length;
        if (activeCount < 53) {
          assignDraftedRookie(rookie.id, "ACTIVE");
        } else if (practiceCount < 16) {
          assignDraftedRookie(rookie.id, "PS");
        } else {
          const lowest = team.roster.filter(player => player.squad === "ACTIVE")
            .sort((a, b) => a.ovr - b.ovr)[0];
          cutPlayer(lowest.id);
          assignDraftedRookie(rookie.id, "ACTIVE");
        }
      });
      while (team.roster.filter(player => player.squad === "ACTIVE").length > 53) {
        const lowest = team.roster.filter(player => player.squad === "ACTIVE")
          .sort((a, b) => a.ovr - b.ovr)[0];
        cutPlayer(lowest.id);
      }
    })()
  `, context);
  vm.runInContext("startNextRegularSeason()", context);
  assert.equal(league().phase, "REGULAR");
  assert.equal(league().offseasonStage, null);
  league().teams.filter(team => team.id !== league().userTeamId).forEach(team => {
    assert.equal(team.roster.filter(player => player.squad === "ACTIVE").length, 53,
      `${team.city} ${team.name} should replenish its active roster`);
  });
  await vm.runInContext("saveWriteQueue", context);
});
