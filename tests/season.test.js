const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

test("opening roster obligations seed the cash floor once without double-counting weekly pay", async () => {
  const context = await createGame();
  const result = JSON.parse(vm.runInContext(`(() => {
    const team = G.teams[G.userTeamId];
    const before = getCashFloorWindow(team, G.year).spentDollars;
    seedOpeningCashObligations(G);
    const repeated = getCashFloorWindow(team, G.year).spentDollars;
    recordRegularWeekCash(team, G.year, 1);
    const afterWeek = getCashFloorWindow(team, G.year).spentDollars;
    return JSON.stringify({before, repeated, afterWeek,
      allTeams:G.teams.map(candidate => getCashFloorWindow(candidate, G.year).spentDollars)});
  })()`, context));
  assert.ok(result.before > 200000000);
  assert.ok(result.allTeams.every(amount => amount > 200000000));
  assert.equal(result.repeated, result.before);
  assert.equal(result.afterWeek, result.before);
});

test("opening obligations reconcile paid bonuses and remove unpaid salary on release", async () => {
  const context = await createGame();
  const result = JSON.parse(vm.runInContext(`(() => {
    const team = G.teams[G.userTeamId], player = team.roster.find(p => p.squad === "ACTIVE");
    team.roster = [player]; team.playerCashPayments = []; delete team.openingCashSeeded;
    player.accruedSeasons = 5;
    player.contract = {yearsLeft:1, baseSalary:10, proratedBonus:1, rosterBonus:2, workoutBonus:1};
    seedOpeningCashObligations(G);
    const seeded = getCashFloorWindow(team, 2026).spentDollars;
    recordRegularWeekCash(team, 2026, 1);
    const paid = getCashFloorWindow(team, 2026).spentDollars;
    releasePlayerToWaivers(G, team, player);
    const released = getCashFloorWindow(team, 2026).spentDollars;
    return JSON.stringify({seeded, paid, released});
  })()`, context));
  assert.equal(result.seeded, 14000000);
  assert.equal(result.paid, result.seeded);
  assert.equal(result.released, 4555556);
});

test("v2 opening-cash backfill is idempotent and preserves existing payments", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`globalThis.team = G.teams[G.userTeamId], globalThis.other = G.teams[0];
    delete team.openingCashSeeded; team.playerCashPayments = [];
    delete other.openingCashSeeded;
    other.playerCashPayments = [{year:2026, playerId:"existing", category:"baseSalary", amountDollars:123}];
    seedOpeningCashObligations(G); saveGame();`);
  const total = run("getCashFloorWindow(team, 2026).spentDollars");
  assert.ok(total > 200000000);
  assert.equal(run("other.playerCashPayments.length"), 1);
  await run("saveWriteQueue");
  await run("loadSaveSlot(1)");
  await run("loadSaveSlot(1)");
  assert.equal(run("getCashFloorWindow(G.teams[G.userTeamId], 2026).spentDollars"), total);
  assert.equal(run("G.teams[0].playerCashPayments.length"), 1);
  assert.equal(run("G.schemaVersion"), 2);
});

test("future draft classes and rookie reserve follow pick ownership and selections", async () => {
  const context = await createGame();
  const result = JSON.parse(vm.runInContext(`(() => {
    const team = G.teams[G.userTeamId], partner = G.teams.find(t => t.id !== team.id);
    const years = [...new Set(team.draftPicks.map(p => p.year))];
    const reserve = owner => ({amount:getRookiePoolReserve(G, owner.id),
      picks:getOwnedUpcomingDraftPicks(G, owner.id).length});
    const before = reserve(team);
    const pick = team.draftPicks.find(p => p.year === G.year + 1);
    transferPlayerTradePick(team, partner, pick);
    const traded = reserve(team);
    const partnerBefore = reserve(partner);
    G.draftPicks = [{...pick, playerId:"selected"}];
    const selected = reserve(partner);
    ensureDraftAssetsForYear(G.year + 4);
    ensureDraftAssetsForYear(G.year + 4);
    return JSON.stringify({years, before, traded, partnerBefore, selected,
      newPicks:team.draftPicks.filter(p => p.year === G.year + 4).length});
  })()`, context));
  assert.deepEqual(result.years, [2027, 2028, 2029]);
  assert.equal(result.before.picks, 7);
  assert.equal(result.traded.picks, 6);
  assert.ok(result.traded.amount < result.before.amount);
  assert.equal(result.selected.picks, result.partnerBefore.picks - 1);
  assert.ok(result.selected.amount < result.partnerBefore.amount);
  assert.equal(result.newPicks, 7);
});

test("starting a new season rolls the future pick horizon forward once", async () => {
  const context = await createGame();
  const result = JSON.parse(vm.runInContext(`(() => {
    G.phase = "OFFSEASON"; G.offseasonStage = "FINAL_ROSTER";
    fillCpuStaff = () => {}; signAiFreeAgents = () => {}; autoCutTo53 = () => {};
    ensureCpuCapCompliance = () => null; advanceMedicalWeek = () => {};
    const started = startNextRegularSeason();
    const years = G.teams.map(team => team.draftPicks.filter(p => p.year === 2030).length);
    ensureDraftAssetsForYear(2030);
    return JSON.stringify({started, year:G.year, years,
      repeated:G.teams.map(team => team.draftPicks.filter(p => p.year === 2030).length)});
  })()`, context));
  assert.equal(result.started, true);
  assert.equal(result.year, 2027);
  assert.ok(result.years.every(count => count === 7));
  assert.deepEqual(result.repeated, result.years);
});

test("in-season free agency and staff markets support one-year signings and open slots", async () => {
  const context = await createGame();
  const result = JSON.parse(vm.runInContext(`(() => {
    const team = G.teams[G.userTeamId], player = G.freeAgents[0];
    team.roster = []; team.cash = 1000; G.leagueBaseCap = 255;
    player.ovr = 65; player.age = 26;
    const offer = {years:1, baseSalary:100, signingBonus:0, playingTimeBonus:0, milestoneBonus:0};
    const invalid = evaluateFreeAgentOffer(player, team, {...offer, years:2});
    const signed = signFreeAgent(player.id, offer);
    const candidate = G.staffCandidates.find(c => c.role === "Regional Scout");
    team.staff.regionalScouts = [];
    team.owner.annualStaffBudget = 1000;
    const hired = hireStaffMember(team.id, candidate.role, candidate.id);
    return JSON.stringify({invalid, signed, hired, acquisition:player.freeAgentAcquisitionYear,
      rostered:team.roster.includes(player), market:viewFreeAgents(), staff:viewStaffFacilities()});
  })()`, context));
  assert.equal(result.invalid.accepted, false);
  assert.equal(result.signed.accepted, true, JSON.stringify(result.signed));
  assert.equal(result.rostered, true);
  assert.equal(result.acquisition, 2026);
  assert.equal(result.hired, true);
  assert.match(result.market, /one-year contracts/);
  assert.match(result.staff, /Staff hiring market/);
});

test("CPU in-season free agency uses the shared market and one-year contracts", async () => {
  const context = await createGame();
  const result = JSON.parse(vm.runInContext(`(() => {
    const cpu = G.teams.find(t => t.id !== G.userTeamId);
    const outgoing = cpu.roster.find(p => p.squad === "ACTIVE" && p.pos === "QB");
    cpu.roster.splice(cpu.roster.indexOf(outgoing), 1);
    const player = G.freeAgents.find(p => p.pos === "QB");
    player.freeAgentRights = null;
    G.freeAgents = [player];
    signAiFreeAgents({inSeason:true});
    return JSON.stringify({signed:cpu.roster.includes(player), term:player.contract.yearsLeft,
      year:player.freeAgentAcquisitionYear, count:cpu.roster.filter(p => p.squad === "ACTIVE").length});
  })()`, context));
  assert.equal(result.signed, true);
  assert.equal(result.term, 1);
  assert.equal(result.year, 2026);
  assert.equal(result.count, 53);
});

test("restructure and release previews show terms without mutating the contract", async () => {
  const context = await createGame();
  const result = JSON.parse(vm.runInContext(`(() => {
    const team = G.teams[G.userTeamId], player = team.roster.find(p => p.squad === "ACTIVE");
    team.cash = 1000;
    player.contract = {yearsLeft:2, originalYears:2, baseSalary:10, proratedBonus:1};
    document.getElementById("restructureVoidYears").value = "1";
    const before = JSON.stringify(player.contract);
    const terms = getRestructureTerms(player, team, 1);
    const projected = {...player, contract:projectRestructuredContract(player.contract, terms, 1)};
    const projectedLedger = getPlayerContractLedger(projected, {year:G.year, phase:G.phase,
      teams:[{roster:[projected], playerCashPayments:team.playerCashPayments}]});
    submitPlayerRestructure(player.id);
    const preview = document.getElementById("modalContent").innerHTML;
    const unchanged = JSON.stringify(player.contract) === before;
    resolveConfirmation(true);
    const ledger = getPlayerContractLedger(player, G);
    openReleasePreview(player.id);
    return JSON.stringify({preview, unchanged, ledger, projectedLedger,
      release:document.getElementById("modalContent").innerHTML});
  })()`, context));
  assert.equal(result.unchanged, true);
  assert.match(result.preview, /current-year cap space saved/i);
  assert.match(result.preview, /void/);
  assert.ok(result.ledger[2].isVoidYear);
  assert.deepEqual(result.projectedLedger, result.ledger);
  assert.match(result.release, /Pre-June 1 dead cap/);
  assert.match(result.release, /Post-June 1 dead cap/);
});

test("asymmetric trades transfer picks, allow user excess, and cut an eligible CPU bubble player", async () => {
  const context = await createGame();
  const result = JSON.parse(vm.runInContext(`(() => {
    const user = G.teams[G.userTeamId], cpu = G.teams.find(team => team.id !== user.id);
    const star = user.roster.find(p => p.squad === "ACTIVE");
    const bubble = cpu.roster.find(p => p.squad === "ACTIVE");
    star.ovr = 99; star.pot = 99; star.age = 22;
    bubble.ovr = 40; bubble.pot = 40; bubble.age = 30;
    bubble.contract = {yearsLeft:1, originalYears:1, baseSalary:0.9, proratedBonus:0};
    const pick = cpu.draftPicks.find(p => p.year === G.year + 1 && p.round === 7);
    const trade = tradeAssetPackages(user, cpu, {players:[star], picks:[]},
      {players:[], picks:[pick]});
    const cpuCount = cpu.roster.filter(p => p.squad === "ACTIVE").length;
    const owned = user.draftPicks.includes(pick);
    const cpuPlayer = cpu.roster.find(p => p.squad === "ACTIVE" && p !== star);
    cpuPlayer.ovr = 40; cpuPlayer.pot = 40; cpuPlayer.age = 35;
    const userPicks = user.draftPicks.filter(p => p.year <= G.year + 3);
    user.roster.push({ ...user.roster.find(p => p.squad === "ACTIVE"), id:"extra_test_player" });
    const reverse = tradeAssetPackages(user, cpu, {players:[], picks:userPicks},
      {players:[cpuPlayer], picks:[]});
    let blocked = false;
    try { requestAdvanceWeek(); } catch (error) { blocked = /53/.test(error.message); }
    return JSON.stringify({trade, cpuCount, owned, reverse,
      userCount:user.roster.filter(p => p.squad === "ACTIVE").length, blocked, week:G.week,
      banner:viewOverRosterBanner(user)});
  })()`, context));
  assert.equal(result.trade.accepted, true, result.trade.reason);
  assert.equal(result.trade.cuts.length, 1);
  assert.equal(result.cpuCount, 53);
  assert.equal(result.owned, true);
  assert.equal(result.reverse.accepted, true, result.reverse.reason);
  assert.equal(result.userCount, 54);
  assert.equal(result.blocked, true);
  assert.equal(result.week, 1);
  assert.ok(result.banner.includes("54/53"));
});

test("trade values respect the preset and shopping offers execute in one action", async () => {
  const context = await createGame();
  const result = JSON.parse(vm.runInContext(`(() => {
    const team = G.teams[G.userTeamId], player = team.roster.find(p => p.squad === "ACTIVE");
    player.ovr = 99; player.pot = 99; player.age = 22;
    G.leagueBaseCap = 255;
    G.teams.filter(t => t.id !== team.id).forEach(t => t.roster.filter(p => p.squad === "ACTIVE")
      .forEach(p => { p.ovr = 50; p.pot = 50; p.age = 28; }));
    G.teams.filter(t => t.id !== team.id).forEach(t => { t.rolloverCap = 0; });
    G.settings = {...GM_DIFFICULTY_PRESETS.front_office, difficultyPreset:"front_office"};
    openPlayerTradeModal(player.id);
    const visible = document.getElementById("modalContent").innerHTML;
    const frontHub = viewTradeHub();
    shopUserPlayer(player.id);
    const count = playerShopOffers.length;
    const completed = count ? acceptPlayerShopOffer(0) : false;
    const completion = document.getElementById("modalContent").innerHTML;
    G.settings = {...GM_DIFFICULTY_PRESETS.blind_gm, difficultyPreset:"blind_gm"};
    openPlayerTradeModal(null);
    return JSON.stringify({visible, frontHub, count, completed, completion,
      blind:document.getElementById("modalContent").innerHTML, hub:viewTradeHub()});
  })()`, context));
  assert.match(result.visible, /Your Offer/);
  assert.match(result.visible, /TV/);
  assert.doesNotMatch(result.frontHub, /No players are currently listed/);
  assert.ok(result.count >= 2 && result.count <= 4);
  assert.equal(result.completed, true);
  assert.match(result.completion, /Trade Completed!/);
  assert.doesNotMatch(result.blind, /TV|tradeBalance/);
  assert.doesNotMatch(result.hub, /TV \d/);
});

test("invalid and uncuttable trade packages leave assets unchanged", async () => {
  const context = await createGame();
  const result = JSON.parse(vm.runInContext(`(() => {
    const user = G.teams[G.userTeamId], cpu = G.teams.find(t => t.id !== user.id);
    cpu.roster.filter(p => p.squad === "ACTIVE").forEach(p => { p.ovr = 70; });
    const player = user.roster.find(p => p.squad === "ACTIVE");
    const pick = cpu.draftPicks.find(p => p.year === G.year + 1);
    const before = JSON.stringify({user:user.roster.map(p => p.id), cpu:cpu.roster.map(p => p.id),
      userPicks:user.draftPicks, cpuPicks:cpu.draftPicks});
    const duplicate = tradeAssetPackages(user, cpu, {players:[player, player], picks:[]},
      {players:[], picks:[pick]});
    const uncuttable = tradeAssetPackages(user, cpu, {players:[player], picks:[]},
      {players:[], picks:[pick]});
    return JSON.stringify({duplicate, uncuttable,
      unchanged:before === JSON.stringify({user:user.roster.map(p => p.id), cpu:cpu.roster.map(p => p.id),
        userPicks:user.draftPicks, cpuPicks:cpu.draftPicks})});
  })()`, context));
  assert.equal(result.duplicate.accepted, false);
  assert.equal(result.uncuttable.accepted, false);
  assert.match(result.uncuttable.reason, /bubble cuts/);
  assert.equal(result.unchanged, true);
});

test("package trade previews match post-June cap changes and consume a designation", async () => {
  const context = await createGame();
  const result = JSON.parse(vm.runInContext(`(() => {
    const user = G.teams[G.userTeamId], cpu = G.teams.find(t => t.id !== user.id);
    const outgoing = user.roster.find(p => p.squad === "ACTIVE");
    const incoming = cpu.roster.find(p => p.squad === "ACTIVE");
    outgoing.ovr = 99; outgoing.pot = 99; outgoing.age = 22;
    incoming.ovr = 40; incoming.pot = 40; incoming.age = 30;
    outgoing.contract = {yearsLeft:3, baseSalary:10, proratedBonus:2};
    incoming.contract = {yearsLeft:2, baseSalary:1, proratedBonus:0};
    const sent = {players:[outgoing], picks:[]}, received = {players:[incoming], picks:[]};
    const preview = tradeAssetPackages(user, cpu, sent, received, {preview:true, postJune1:true});
    const trade = tradeAssetPackages(user, cpu, sent, received, {postJune1:true});
    return JSON.stringify({preview, trade, space:getTeamCapInfo(user).space,
      deadNow:user.deadCapCurrent, deadNext:user.deadCapNext, remaining:getPostJune1CutsRemaining(user)});
  })()`, context));
  assert.equal(result.preview.accepted, true, result.preview.reason);
  assert.equal(result.trade.accepted, true, result.trade.reason);
  assert.equal(result.preview.teamSpace, result.space);
  assert.equal(result.deadNow, 2);
  assert.equal(result.deadNext, 4);
  assert.equal(result.remaining, 1);
});

test("CPU cuts multiple qualifying bubble players for a larger incoming package", async () => {
  const context = await createGame();
  const result = JSON.parse(vm.runInContext(`(() => {
    const user = G.teams[G.userTeamId], cpu = G.teams.find(t => t.id !== user.id);
    const players = user.roster.filter(p => p.squad === "ACTIVE").slice(0, 3);
    players.forEach(p => { p.ovr = 99; p.pot = 99; p.age = 22; });
    cpu.roster.filter(p => p.squad === "ACTIVE").slice(0, 3).forEach(p => {
      p.ovr = 40; p.pot = 40; p.age = 30;
      p.contract = {yearsLeft:1, originalYears:1, baseSalary:0.9, proratedBonus:0};
    });
    const pick = cpu.draftPicks.find(p => p.year === G.year + 1 && p.round === 7);
    const trade = tradeAssetPackages(user, cpu, {players, picks:[]}, {players:[], picks:[pick]});
    return JSON.stringify({trade, count:cpu.roster.filter(p => p.squad === "ACTIVE").length,
      history:G.playerTradeHistory[G.playerTradeHistory.length - 1]});
  })()`, context));
  assert.equal(result.trade.accepted, true, result.trade.reason);
  assert.equal(result.trade.cuts.length, 3);
  assert.equal(result.count, 53);
  assert.equal(result.history.cuts.length, 3);
});

test("detailed rating baselines survive backfill and snap checkpoints are idempotent", async () => {
  const context = await createGame();
  const result = JSON.parse(vm.runInContext(`(() => {
    const team = G.teams[G.userTeamId], player = team.roster.find(p => p.pos === "QB");
    const baseline = player.baselineRatings.SAC;
    player.detailRatings.SAC += 2;
    ensureBaselineRatings(G);
    const retained = player.baselineRatings.SAC;
    delete player.baselineRatings;
    ensureBaselineRatings(G);
    const backfilled = player.baselineRatings.SAC;
    player.age = 23; player.squad = "ACTIVE"; player.stats.snaps = 390;
    team.wins = 6; team.losses = 0;
    applySnapDevelopment(G, 6);
    const after = player.detailRatings.SAC;
    applySnapDevelopment(G, 6);
    return JSON.stringify({baseline, retained, backfilled, after, repeated:player.detailRatings.SAC});
  })()`, context));
  assert.equal(result.retained, result.baseline);
  assert.equal(result.backfilled, result.baseline + 2);
  assert.equal(result.after, result.backfilled + 1);
  assert.equal(result.repeated, result.after);
});

test("camp and snap checkpoints develop active young players without growing benched veterans", async () => {
  const context = await createGame();
  const result = JSON.parse(vm.runInContext(`(() => {
    const team = G.teams[G.userTeamId], player = team.roster.find(p => p.pos === "QB");
    const veteran = team.roster.find(p => p.pos === "RB");
    player.age = 23; player.detailRatings.SAC = 70; player.baselineRatings.SAC = 70;
    veteran.age = 34; veteran.squad = "PS"; veteran.detailRatings.CAR = 70;
    G.phase = "OFFSEASON"; G.offseasonStage = "POST_DRAFT";
    runSummerCamp();
    const camp = player.detailRatings.SAC;
    player.stats.snaps = 390; team.wins = 6; team.losses = 0;
    applySnapDevelopment(G,6);
    player.stats.snaps = 780; team.wins = 12;
    applySnapDevelopment(G,12);
    return JSON.stringify({camp, after:player.detailRatings.SAC, baseline:player.baselineRatings.SAC,
      veteran:veteran.detailRatings.CAR});
  })()`, context));
  assert.equal(result.camp, 71);
  assert.equal(result.after, 73);
  assert.equal(result.baseline, 70);
  assert.equal(result.veteran, 70);
});

test("offseason progression updates detailed attributes without changing their baseline", async () => {
  const context = await createGame();
  const result = JSON.parse(vm.runInContext(`(() => {
    const team = G.teams[G.userTeamId], player = team.roster.find(p => p.pos === "QB");
    player.age = 23; player.ovr = 65; player.pot = 90; player.truePotential = 90;
    player.technique = 65; player.awareness = 65; player.stats.games = 17;
    player.detailRatings.SAC = 70; player.baselineRatings.SAC = 70;
    team.wins = 17; team.losses = 0;
    delete player.progressionBaseline;
    runPlayerProgression(player, team, G.year, new Set(), () => 0.99);
    return JSON.stringify({current:player.detailRatings.SAC, baseline:player.baselineRatings.SAC});
  })()`, context));
  assert.ok(result.current > result.baseline);
  assert.equal(result.baseline, 70);
});

test("season history records career accumulation once without inventing past seasons", async () => {
  const context = await createGame();
  const result = JSON.parse(vm.runInContext(`(() => {
    const player = G.teams[G.userTeamId].roster[0];
    player.careerStats.games = 20;
    player.stats.games = 3; player.stats.penalties = 2;
    player.seasonStatTeams = ["First fictional club", "Second fictional club"];
    addCurrentSeasonToCareer(player, G.year); addCurrentSeasonToCareer(player, G.year);
    return JSON.stringify({history:player.seasonStatHistory, games:player.careerStats.games});
  })()`, context));
  assert.equal(result.history.length, 1);
  assert.equal(result.history[0].team, "Multiple teams");
  assert.equal(result.history[0].stats.penalties, 2);
  assert.equal(result.games, 23);
});

test("contract ledger matches current cuts and projects scheduled and void years", async () => {
  const context = await createGame();
  const result = JSON.parse(vm.runInContext(`(() => {
    const player = G.teams[G.userTeamId].roster[0];
    player.contract = {yearsLeft:2, voidYears:2, baseSalary:10, baseSalarySchedule:[10,12],
      proratedBonus:2, bonusProrationSchedule:[2,2,2,1], guaranteedBaseYears:1,
      rosterBonus:1, workoutBonus:0};
    return JSON.stringify({ledger:getPlayerContractLedger(player,G), cut:getCutDeadCap(player)});
  })()`, context));
  assert.equal(result.ledger.length, 4);
  assert.equal(result.ledger[0].totalCapHit, 13);
  assert.equal(result.ledger[0].preJuneDead, result.cut.totalAccel);
  assert.equal(result.ledger[0].postJuneDead, result.cut.postJuneNow);
  assert.equal(result.ledger[1].baseSalary, 12);
  assert.equal(result.ledger[2].isVoidYear, true);
  assert.equal(result.ledger[2].totalCapHit, 3);
  assert.equal(result.ledger[3].totalCapHit, 0);
});

test("navigation exposes the grouped menu and five quick actions", async () => {
  const context = await createGame();
  const menu = vm.runInContext("navigationMenuHtml()", context);
  const dock = vm.runInContext("quickNavigationHtml()", context);
  for (const label of ["Team", "Transactions", "League & History", "System", "Staff & Facilities",
    "GM Handbook / FAQ", "Patch Notes"]) assert.ok(menu.includes(label));
  assert.equal((dock.match(/<button/g) || []).length, 5);
  for (const label of ["Hub", "Roster", "Depth Chart", "Cap / Contracts", "Advance Week"])
    assert.ok(dock.includes(label));
  assert.doesNotMatch(dock, /Trade Hub|Free Agents/);
  vm.runInContext("render()", context);
});

test("player details gate ratings and show safe season penalty rates", async () => {
  const context = await createGame();
  const result = JSON.parse(vm.runInContext(`(() => {
    const team = G.teams[G.userTeamId], player = team.roster.find(p => p.pos === "QB");
    G.settings.showExactOvr = "all"; G.settings.revealDurability = false;
    player.stats.games = 0; player.stats.penalties = 2; player.stats.penYds = 15;
    player.injury = {playingThrough:true, bodyArea:"lower_soft", gamePenalty:3};
    openPlayerModal(player.id);
    const hidden = document.getElementById("modalContent").innerHTML;
    G.settings.revealDurability = true;
    openPlayerModal(player.id);
    const visible = document.getElementById("modalContent").innerHTML;
    G.settings.showExactOvr = "foggy";
    openPlayerModal(player.id);
    return JSON.stringify({hidden, visible, fog:document.getElementById("modalContent").innerHTML});
  })()`, context));
  for (const label of ["SPD", "AGI", "STR", "STA", "AWR", "THP", "SAC", "MAC", "DAC"])
    assert.ok(result.hidden.includes(`<span>${label}</span>`));
  assert.doesNotMatch(result.hidden, /<span>DUR<\/span>|NaN|Infinity/);
  assert.match(result.hidden, /Playing through -3/);
  assert.match(result.hidden, /<td>0\.0<\/td><td>0\.0<\/td>/);
  assert.match(result.visible, /<span>DUR<\/span>/);
  assert.match(result.fog, /<span>SPD<\/span><span>Hidden<\/span>/);
});

test("statistics tables sort discipline and safely link players with zero games", async () => {
  const context = await createGame();
  const result = JSON.parse(vm.runInContext(`(() => {
    const players = G.teams[G.userTeamId].roster.filter(p => p.pos === "OL");
    players.forEach(p => { p.stats.games = 0; p.stats.penalties = 0; p.stats.penYds = 0; });
    players[0].name = "<First>"; players[0].stats.penalties = 3;
    players[1].name = "Second"; players[1].stats.penalties = 1;
    statsCat = "PEN"; statsSortKey = "PEN"; statsSortDirection = -1;
    const descending = viewStats();
    statsSortDirection = 1;
    const ascending = viewStats();
    statsCat = "KICK";
    return JSON.stringify({descending, ascending, kicking:viewStats()});
  })()`, context));
  assert.match(result.descending, /<table>/);
  assert.match(result.descending, /PEN YDS\/G/);
  assert.match(result.descending, /&lt;First&gt;/);
  assert.ok(result.descending.indexOf("&lt;First&gt;") < result.descending.indexOf("Second"));
  assert.ok(result.ascending.indexOf("&lt;First&gt;") > result.ascending.indexOf("Second"));
  assert.doesNotMatch(result.descending, /NaN|Infinity/);
  assert.match(result.descending, /openPlayerModal/);
  assert.match(result.kicking, /Kicking/);
});

test("new player and statistics views retain fictional league identities", async () => {
  const context = await createGame();
  const html = vm.runInContext(`(() => {
    const player = G.teams[G.userTeamId].roster[0];
    openPlayerModal(player.id);
    statsScope = "LEAGUE";
    return document.getElementById("modalContent").innerHTML + viewStats();
  })()`, context);
  assert.doesNotMatch(html, /\b(?:Cardinals|Falcons|Ravens|Bills|Panthers|Bears|Bengals|Browns|Cowboys|Broncos|Lions|Packers|Texans|Colts|Jaguars|Chiefs|Raiders|Chargers|Rams|Dolphins|Vikings|Patriots|Saints|Giants|Jets|Eagles|Steelers|49ers|Seahawks|Buccaneers|Titans|Commanders|Tom Brady|Patrick Mahomes|Jerry Rice)\b/i);
});

test("new league has calibrated payroll, unique fictional players, and an idempotent initial market", async () => {
  const context = await createGame();
  const result = JSON.parse(vm.runInContext(`(() => {
    G.leagueBaseCap = 255;
    const payrolls = G.teams.map(team => team.roster.filter(p => p.squad === "ACTIVE")
      .reduce((sum, p) => sum + getPlayerContractCapHit(p), 0) / G.leagueBaseCap);
    const cashPayrolls = G.teams.map(team => team.roster.filter(p => p.squad === "ACTIVE")
      .reduce((sum, p) => sum + p.contract.baseSalary, 0) / G.leagueBaseCap);
    const names = [...G.teams.flatMap(team => team.roster), ...G.freeAgents, ...G.draftClass].map(p => p.name);
    const reserved = [...Object.values(HISTORICAL_RECORDS_SEED).flat(), ...INAUGURAL_HOF_SEED].map(p => p.name);
    const count = G.freeAgents.length;
    ensureInitialFreeAgents(G);
    const saved = G.freeAgents; G.freeAgents = []; ensureInitialFreeAgents(G);
    const repeated = G.freeAgents.length; G.freeAgents = saved;
    const old = JSON.parse(JSON.stringify(G)); old.freeAgents = []; delete old.initialFreeAgentsInitialized;
    ensureInitialFreeAgents(old);
    const hydrated = old.freeAgents.length;
    ensureInitialFreeAgents(old);
    return JSON.stringify({payrolls, cashPayrolls, count, repeated, hydrated, hydratedAgain:old.freeAgents.length, positions:[...new Set(saved.map(p => p.pos))],
      ratings:saved.map(p => p.ovr), unique:new Set(names).size === names.length,
      conflicts:names.filter(name => reserved.includes(name))});
  })()`, context));
  assert.ok(result.payrolls.every(value => value >= 0.8 && value <= 0.9));
  assert.ok(result.cashPayrolls.every(value => value >= 0.8 && value <= 0.9));
  assert.equal(result.count, 100);
  assert.equal(result.repeated, 0);
  assert.equal(result.hydrated, 100);
  assert.equal(result.hydratedAgain, 100);
  assert.equal(result.positions.length, 12);
  assert.ok(result.ratings.every(value => value >= 60 && value <= 81));
  assert.equal(result.unique, true);
  assert.deepEqual(result.conflicts, []);
});

test("draft ratings follow projected rounds except masked late sleepers", async () => {
  const context = await createGame();
  const result = JSON.parse(vm.runInContext(`JSON.stringify(G.draftClass.map(p =>
    ({round:p.projectedRound, pick:p.projectedPick, ovr:p.ovr, max:p.maximumInitialOvr,
      sleeper:Boolean(p.isMaskedSleeper), potential:p.pot})))`, context));
  for (const player of result) {
    if (!player.round || player.sleeper) continue;
    const bounds = player.round === 1 ? [73, player.pick <= 5 ? 84 : 82] :
      player.round === 2 ? [68, 76] : player.round === 3 ? [64, 72] : [56, 68];
    assert.ok(player.ovr >= bounds[0] && player.ovr <= bounds[1], JSON.stringify(player));
    assert.ok(player.potential >= player.ovr);
  }
  assert.ok(result.some(player => player.sleeper && player.ovr > 68));
});

test("contract structures preserve compensation and record the effective bonus once", async () => {
  const context = await createGame();
  const result = JSON.parse(vm.runInContext(`(() => {
    const team = G.teams[G.userTeamId], player = G.freeAgents[0];
    team.roster = []; team.cash = 1000; team.playerCashPayments = [];
    player.ovr = 65; player.age = 26;
    G.leagueBaseCap = 255;
    G.phase = "OFFSEASON"; G.offseasonStage = "FREE_AGENCY";
    const offer = {years:4, baseSalary:20, signingBonus:4, playingTimeBonus:0,
      milestoneBonus:0, bonusStructure:"front_loaded"};
    const before = JSON.stringify(offer);
    const front = getEffectiveContractOffer(offer);
    const back = getEffectiveContractOffer({...offer, bonusStructure:"back_loaded"});
    const invalid = getEffectiveContractOffer({...offer, years:1, bonusStructure:"back_loaded"});
    const preview = getNegotiationCapPreview(team, offer, player);
    evaluateFreeAgentOffer(player, team, offer); evaluateFreeAgentOffer(player, team, offer);
    const beforePayments = (team.playerCashPayments || []).length;
    const signed = signFreeAgent(player.id, offer);
    return JSON.stringify({front, back, invalid, preview, before, after:JSON.stringify(offer),
      beforePayments, signed, contract:player.contract, cash:team.cash,
      payments:team.playerCashPayments});
  })()`, context));
  assert.equal(result.before, result.after);
  assert.equal(result.invalid, null);
  assert.equal(result.beforePayments, 0);
  assert.equal(result.signed.accepted, true);
  for (const offer of [result.front, result.back]) {
    assert.ok(Math.abs(offer.baseSalarySchedule.reduce((a, b) => a + b, 0) + offer.signingBonus - 84) < 1e-8);
  }
  assert.equal(result.front.signingBonus, 49.8);
  assert.equal(result.back.signingBonus, 16.8);
  assert.equal(result.back.baseSalarySchedule[0], 0.9);
  assert.ok(result.back.baseSalarySchedule[1] < result.back.baseSalarySchedule[2] &&
    result.back.baseSalarySchedule[2] < result.back.baseSalarySchedule[3]);
  assert.equal(result.contract.bonusStructure, "front_loaded");
  assert.equal(result.payments.length, 1);
  assert.equal(result.payments[0].amountDollars, 49800000);
  assert.equal(result.cash, 950.2);
  assert.equal(result.preview.capHit, result.contract.baseSalary + result.contract.proratedBonus);
});

test("back-loaded extensions project scheduled salary and reject stripping vested guarantees", async () => {
  const context = await createGame();
  const result = JSON.parse(vm.runInContext(`(() => {
    const team=G.teams[G.userTeamId], player=team.roster[0];
    G.phase="CONTRACT_DECISIONS";
    player.contract={yearsLeft:3,originalYears:3,baseSalary:10,proratedBonus:0,
      guaranteedBaseYears:2,baseSalarySchedule:[10,10,10]};
    G.pendingContractDecisions=[player.id];
    const offer={years:4,baseSalary:20,signingBonus:4,playingTimeBonus:0,milestoneBonus:0,
      bonusStructure:"back_loaded"};
    const rejected=evaluateFreeAgentOffer(player,team,offer);
    player.contract={yearsLeft:3,originalYears:3,baseSalary:1,proratedBonus:0,
      baseSalarySchedule:[1,3,7]};
    const projected=getProjectedPlayerCommitment(player);
    return JSON.stringify({rejected,projected});
  })()`, context));
  assert.match(result.rejected.reason, /vested future base salary/);
  assert.equal(result.projected, 3);
});

test("back-loaded salaries and cash payments survive saving and season rollover", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`G.phase="OFFSEASON"; G.offseasonStage="FREE_AGENCY"; G.leagueBaseCap=255;
    globalThis.team=G.teams[G.userTeamId]; team.roster=[]; team.cash=1000;
    globalThis.player=G.freeAgents[0]; player.ovr=65; player.age=26;
    globalThis.offer={years:4,baseSalary:20,signingBonus:4,playingTimeBonus:0,
      milestoneBonus:0,bonusStructure:"back_loaded"};
    globalThis.signed=signFreeAgent(player.id,offer); globalThis.playerId=player.id;`);
  assert.equal(run("signed.accepted"), true);
  await run("saveWriteQueue");
  await run("loadSaveSlot(1)");
  run(`team=G.teams[G.userTeamId]; player=team.roster.find(p=>p.id===playerId);
    globalThis.schedule=player.contract.baseSalarySchedule.slice();
    recordRegularWeekCash(team,2027,1);`);
  assert.equal(run("player.contract.bonusStructure"), "back_loaded");
  assert.equal(run("player.contract.baseSalary"), 0.9);
  assert.equal(run("team.playerCashPayments.find(p=>p.playerId===playerId && p.category==='signingBonus').amountDollars"), 16800000);
  assert.equal(run("team.playerCashPayments.find(p=>p.playerId===playerId && p.category==='baseSalary').amountDollars"), 50000);
  run(`G.year=2027; processSeasonRolloverAndCap();
    player=G.teams[G.userTeamId].roster.find(p=>p.id===playerId);`);
  assert.equal(run("player.contract.baseSalary"), run("schedule[1]"));
  assert.equal(run("player.contract.baseSalarySchedule[0]"), run("schedule[1]"));
});

test("camp signing permits 90 roster players and rejects the 91st", async () => {
  const context = await createGame();
  const result = JSON.parse(vm.runInContext(`(() => {
    G.phase = "OFFSEASON"; G.offseasonStage = "DRAFT";
    const team = G.teams[G.userTeamId], player = G.freeAgents[0];
    while (getRosterSlotCount(team) < 89) {
      const copy = JSON.parse(JSON.stringify(team.roster[0]));
      copy.id = "camp_" + getRosterSlotCount(team); copy.squad = "ROOKIE";
      team.roster.push(copy);
    }
    const offer = {years:1,baseSalary:10,signingBonus:0,playingTimeBonus:0,milestoneBonus:0};
    const at89 = evaluateFreeAgentOffer(player, team, offer).reason;
    const copy = JSON.parse(JSON.stringify(team.roster[0])); copy.id = "camp_last"; copy.squad = "ROOKIE"; team.roster.push(copy);
    return JSON.stringify({at89, at90:evaluateFreeAgentOffer(player, team, offer).reason});
  })()`, context));
  assert.doesNotMatch(result.at89, /roster is full/i);
  assert.match(result.at90, /roster is full/i);
});

test("waivers use prior standings before practice squad and auto-cutdown enforces limits", async () => {
  const context = await createGame();
  const result = JSON.parse(vm.runInContext(`(() => {
    G.phase = "OFFSEASON"; G.offseasonStage = "FINAL_ROSTER";
    const user = G.teams[G.userTeamId], worst = G.teams[0], next = G.teams[1];
    G.teams.forEach(team => { team.wins=10; team.losses=7; });
    worst.wins=1; worst.losses=16; next.wins=2; next.losses=15;
    worst.roster=[]; next.roster=[];
    const player=user.roster.find(p => p.squad === "ACTIVE");
    player.ovr=80; player.pot=85; player.accruedSeasons=0;
    const claim=releasePlayerToWaivers(G,user,player,{practiceSquad:true});
    user.roster.splice(user.roster.findIndex(p => p.squad === "PS"), 1);
    const cleared=user.roster.find(p => p.squad === "ACTIVE");
    cleared.ovr=60; cleared.pot=60; cleared.accruedSeasons=0;
    const clearedResult=releasePlayerToWaivers(G,user,cleared,{practiceSquad:true});
    const added=[];
    while (user.roster.filter(p => p.squad === "ACTIVE").length < 60) {
      const p=genPlayer("WR",true,"depth"); p.ovr=60; p.pot=60;
      user.roster.push(p); added.push(p.id);
    }
    const summary=autoCutTo53(G,user.id);
    return JSON.stringify({claim, clearedResult, clearedOnPs:user.roster.includes(cleared) && cleared.squad==="PS",
      claimedByWorst:worst.roster.includes(player),
      userHasPlayer:user.roster.includes(player), active:user.roster.filter(p=>p.squad==="ACTIVE").length,
      practice:user.roster.filter(p=>p.squad==="PS").length, cuts:summary.cuts.length});
  })()`, context));
  assert.equal(result.claim.claimed, true);
  assert.equal(result.claim.teamId, 0);
  assert.equal(result.claimedByWorst, true);
  assert.equal(result.userHasPlayer, false);
  assert.equal(result.clearedResult.claimed, false);
  assert.equal(result.clearedOnPs, true);
  assert.ok(result.active <= 53);
  assert.ok(result.practice <= 16);
  assert.ok(result.cuts >= 7);
});

test("Week 9 user advance requires the trade deadline confirmation once", async () => {
  const context = await createGame();
  const result = JSON.parse(vm.runInContext(`(() => {
    const original = simWeek;
    let calls = 0;
    try {
      simWeek = () => { calls++; G.week++; };
      G.phase = "REGULAR"; G.week = 9;
      const hub = viewHub();
      const requested = requestAdvanceWeek();
      const modal = document.getElementById("modalContent").innerHTML;
      const before = calls;
      const confirmed = confirmDeadlineAdvance();
      const repeated = confirmDeadlineAdvance();
      return JSON.stringify({hub,modal,requested,before,confirmed,repeated,calls,week:G.week});
    } finally { simWeek = original; }
  })()`, context));
  assert.match(result.hub, /Week 9 Trade Deadline/);
  assert.match(result.modal, /Week 9 Trade Deadline: All trades lock once you advance past this week\. Open Trade Hub or Advance Week anyway\?/);
  assert.match(result.modal, /Open Trade Hub/);
  assert.match(result.modal, /Confirm &amp; Advance/);
  assert.equal(result.requested, false);
  assert.equal(result.before, 0);
  assert.equal(result.confirmed, true);
  assert.equal(result.repeated, false);
  assert.equal(result.calls, 1);
  assert.equal(result.week, 10);
});

test("matchup sack rates respond to protection and mobile quarterbacks", async () => {
  const context = await createGame();
  const result = JSON.parse(vm.runInContext(`(() => {
    let seed = 39812;
    Math.random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    const offense = G.teams[0], defense = G.teams[1];
    offense.staff.oc.preferredScheme = "Vertical Play-Action";
    defense.roster.filter(p => p.pos === "DL" || p.pos === "LB").forEach(p => {
      p.ovr = 70; p.runDefense = 70;
    });
    const edge = defense.roster.find(p => p.pos === "DL");
    edge.ovr = 99; edge.passRush = edge.speedRush = edge.powerRush = 99;
    defense.subPackages.rushEDGE = edge.id;
    const qb = getTeamDepthPlayers(offense, "QB", 1)[0];
    offense.gameMedicalPrepared = defense.gameMedicalPrepared = true;
    function sample(block, mobile) {
      offense.roster.filter(p => p.pos === "OL").forEach(p => { p.ovr = block; p.passBlock = block; });
      qb.archetype = mobile ? "Scrambler" : "Field General";
      qb.mobility = mobile ? 99 : 50;
      edge.stats.sacks = 0;
      for (let i = 0; i < 2400; i++) creditPossessionStats(offense, defense, false, false);
      return edge.stats.sacks / 2400 * 12 * 17;
    }
    return JSON.stringify({ poor:sample(55, false), solid:sample(88, false), mobile:sample(88, true) });
  })()`, context));
  assert.ok(result.poor > result.mobile * 1.8, JSON.stringify(result));
  assert.ok(result.solid >= 12 && result.solid <= 17, JSON.stringify(result));
});

test("summer camp development and late veteran prices respect eligibility", async () => {
  const context = await createGame();
  const result = JSON.parse(vm.runInContext(`(() => {
    const originalRandom = Math.random;
    let seed = 3921;
    const random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    try {
    const team = G.teams[0], rookie = team.roster[0], veteran = team.roster[1];
    rookie.age = 22; rookie.accruedSeasons = 0; rookie.awareness = 70; rookie.playRecognition = 70;
    veteran.age = 30; veteran.accruedSeasons = 7; veteran.ovr = 76;
    team.campIntensity = "high";
    const protection = 1 - 0.2 * getMedicalScale(getMedicalRating(team)) -
      0.15 * getMedicalScale(team.medicalFacilities.conditioning);
    const rookieWear = Math.round((15 + random() * 20) * protection);
    random();
    const veteranWear = Math.round((15 + random() * 20) * protection + 5);
    seed = 3921;
    Math.random = random;
    applyTrainingCampWear(team, G.year + 1);
    const first = [rookie.awareness, rookie.playRecognition, rookie.campWear, veteran.campWear];
    applyTrainingCampWear(team, G.year + 1);
    G.freeAgents.push(veteran);
    G.phase = "OFFSEASON"; G.offseasonStage = "FREE_AGENCY";
    const normal = getPlayerMarketAav(veteran);
    const normalTerms = getPlayerAskingTerms(veteran);
    G.offseasonStage = "FINAL_ROSTER";
    const discounted = getPlayerMarketAav(veteran);
    const discountedTerms = getPlayerAskingTerms(veteran);
    veteran.ovr = 80; const outOfRange = getPlayerMarketAav(veteran);
    G.offseasonStage = "FREE_AGENCY"; const regularOutOfRange = getPlayerMarketAav(veteran);
    return JSON.stringify({first, rookieWear, veteranWear, second:rookie.awareness, normal, discounted, normalTerms, discountedTerms, outOfRange, regularOutOfRange});
    } finally { Math.random = originalRandom; }
  })()`, context));
  assert.ok(result.first[0] >= 71 && result.first[0] <= 72);
  assert.equal(result.first[0], result.first[1]);
  assert.equal(result.second, result.first[0]);
  assert.equal(result.first[2], result.rookieWear);
  assert.equal(result.first[3], result.veteranWear);
  assert.ok(result.discounted / result.normal >= 0.8 && result.discounted / result.normal <= 0.85);
  for (const key of ["baseSalary", "signingBonus", "playingTimeBonus", "milestoneBonus"]) {
    if (result.normalTerms[key]) assert.ok(Math.abs(result.discountedTerms[key] / result.normalTerms[key] - 0.82) < 0.00001);
  }
  assert.equal(result.outOfRange, result.regularOutOfRange);
});

test("CPU cap compliance handles multiple seasons and reports impossible deficits", async () => {
  const context = await createGame();
  const result = JSON.parse(vm.runInContext(`(() => {
    const team = G.teams[0];
    const spaces = [];
    for (let season = 0; season < 3; season++) {
      G.phase = "OFFSEASON"; G.offseasonStage = "FINAL_ROSTER";
      G.leagueBaseCap = 255;
      team.rolloverCap = 0; team.deadCapCurrent = 0;
      const contract = team.roster.find(p => p.squad === "ACTIVE").contract;
      contract.baseSalary += Math.max(0, getTeamCapInfo(team).space + 8);
      if (!startNextRegularSeason()) return JSON.stringify({ failure:"start" });
      spaces.push(G.teams.filter(candidate => candidate.id !== G.userTeamId)
        .map(candidate => getTeamCapInfo(candidate).space));
      G.schedule.forEach((week, index) => {
        G.week = index + 1;
        const game = week.find(entry => entry.homeId === team.id || entry.awayId === team.id);
        if (game) simSingleGame(game, false);
      });
      G.teams.forEach(t => t.roster.forEach(p => { p.restructuredThisYear = false; }));
    }
    team.deadCapCurrent += 10000;
    const failure = ensureCpuCapCompliance();
    return JSON.stringify({spaces, failure:failure && failure.team.id, deficit:failure && failure.deficit});
  })()`, context));
  assert.equal(result.spaces.length, 3);
  assert.ok(result.spaces.every(season => season.length === 31 && season.every(space => space >= 0)));
  assert.equal(result.failure, 0);
  assert.ok(result.deficit > 0);
});

test("fourth-quarter leads shift opportunities to runs and backups", async () => {
  const context = await createGame();
  const result = JSON.parse(vm.runInContext(`(() => {
    let seed = 92;
    Math.random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    const offense = G.teams[0], defense = G.teams[1];
    offense.gameMedicalPrepared = defense.gameMedicalPrepared = true;
    const quarterbacks = getTeamDepthPlayers(offense, "QB", 2);
    function sample(lead) {
      offense.roster.forEach(p => { p.stats = createEmptyPlayerStats(); });
      for (let i = 0; i < 180; i++) creditPossessionStats(offense, defense, false, false, {quarter:4, lead});
      return { passes:quarterbacks.reduce((n, p) => n + p.stats.passAtt, 0),
        backup:quarterbacks[1].stats.passAtt,
        rushes:offense.roster.reduce((n, p) => n + p.stats.rushAtt, 0) };
    }
    return JSON.stringify({ close:sample(0), blowout:sample(28) });
  })()`, context));
  assert.ok(result.blowout.passes < result.close.passes / 3);
  assert.ok(result.blowout.rushes > result.close.rushes);
  assert.ok(result.blowout.backup > 0);
});

test("passing and rushing production respond to opposing unit ratings", async () => {
  const context = await createGame();
  const result = JSON.parse(vm.runInContext(`(() => {
    let seed;
    Math.random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    const offense = G.teams[0], defense = G.teams[1];
    offense.gameMedicalPrepared = defense.gameMedicalPrepared = true;
    const qb = getTeamDepthPlayers(offense, "QB", 1)[0];
    function sample(good) {
      seed = 126;
      offense.roster.forEach(p => {
        p.stats = createEmptyPlayerStats();
        if (p.pos === "OL") p.passBlock = p.runBlock = good ? 95 : 55;
        if (["WR", "TE", "RB"].includes(p.pos)) p.routeRunning = good ? 95 : 55;
      });
      defense.roster.forEach(p => {
        if (["CB", "S"].includes(p.pos)) p.manCoverage = p.zoneCoverage = good ? 55 : 95;
        if (["DL", "LB"].includes(p.pos)) p.runDefense = good ? 55 : 95;
      });
      for (let i = 0; i < 300; i++) creditPossessionStats(offense, defense, false, false);
      return {pass:qb.stats.passYds, rush:offense.roster.reduce((sum, p) => sum + p.stats.rushYds, 0)};
    }
    return JSON.stringify({good:sample(true), bad:sample(false)});
  })()`, context));
  assert.ok(result.good.pass > result.bad.pass * 1.3, JSON.stringify(result));
  assert.ok(result.good.rush > result.bad.rush * 1.5, JSON.stringify(result));
});

test("v2 saves hydrate missing historical entries on load", async () => {
  const context = await createGame();
  await vm.runInContext(`(() => {
    G.leagueHistory = { records:{singleSeason:{"Passing Yards":{value:6000, name:"Active Holder"}},
      career:{}}, hallOfFame:[] };
    return saveGame();
  })()`, context);
  await vm.runInContext("loadSaveSlot(1)", context);
  const result = JSON.parse(vm.runInContext(`JSON.stringify({
    record:G.leagueHistory.records.singleSeason["Passing Yards"],
    seeded:G.leagueHistory.records.career["Passing Yards"], hall:G.leagueHistory.hallOfFame.length,
    version:G.schemaVersion
  })`, context));
  assert.equal(result.version, 2);
  assert.equal(result.record.name, "Active Holder");
  assert.equal(result.seeded.value, 89214);
  assert.ok(result.hall > 0);
});

test("an impossible CPU cap deficit prevents Week 1 without partial roster moves", async () => {
  const context = await createGame();
  const result = JSON.parse(vm.runInContext(`(() => {
    G.phase = "OFFSEASON"; G.offseasonStage = "FINAL_ROSTER";
    const team = G.teams[0];
    team.deadCapCurrent = 20000;
    const before = JSON.stringify({roster:team.roster, freeAgents:G.freeAgents, dead:team.deadCapCurrent});
    let message = "";
    try { startNextRegularSeason(); } catch (error) { message = error.message; }
    return JSON.stringify({message, phase:G.phase,
      restored:before === JSON.stringify({roster:G.teams[0].roster, freeAgents:G.freeAgents, dead:G.teams[0].deadCapCurrent})});
  })()`, context));
  assert.match(result.message, /cannot clear its .* cap deficit/);
  assert.equal(result.phase, "OFFSEASON");
  assert.equal(result.restored, true);
});

test("almanac awards, quotas, comeback and downstream honors are idempotent", async () => {
  const context = await createGame();
  const result = vm.runInContext(`(() => {
    G.teams.forEach(team => {
      team.wins = 8;
      team.roster.forEach(player => { player.stats = createEmptyPlayerStats(); });
    });
    const team = G.teams[0], qb = team.roster.find(p => p.pos === "QB");
    const backup = team.roster.filter(p => p.pos === "QB")[1];
    const rb = team.roster.find(p => p.pos === "RB");
    const defender = team.roster.find(p => p.pos === "DL");
    const inactive = G.teams[1].roster[0]; inactive.honors = ["All-League", "Other"];
    qb.stats.games = 17; qb.stats.snaps = 900; qb.stats.passYds = 6500;
    qb.stats.passTD = 60; qb.stats.passAtt = 600; qb.stats.passCmp = 430;
    qb.id = "p_z"; backup.id = "p_a"; backup.stats = {...qb.stats, snaps:200};
    rb.stats.games = 16; rb.stats.snaps = 700; rb.stats.rushYds = 2000;
    rb.stats.rushTD = 20; rb.draftYear = G.year;
    rb.almanacPreviousSeason = { year:G.year-1, gamesMissed:7, score:1, previousScore:40 };
    defender.stats.games = 17; defender.stats.snaps = 800; defender.stats.tackles = 120;
    defender.stats.sacks = 20; defender.draftYear = G.year;
    finalizeRegularSeasonHonors();
    const season = G.leagueHistory.seasons[0];
    const before = [qb.mvps, rb.oroys, rb.cpoys, defender.droys, qb.allProHonors, qb.proBowlHonors];
    finalizeRegularSeasonHonors();
    return JSON.stringify({ winners:season.awards, qbId:qb.id, before, after:[qb.mvps, rb.oroys, rb.cpoys,
      defender.droys, qb.allProHonors, qb.proBowlHonors], first:season.allLeague.first,
      federal:season.allStars.Federal, honors:qb.honors, inactiveHonors:inactive.honors });
  })()`, context);
  const data = JSON.parse(result);
  assert.equal(data.winners.mvp.playerId, data.qbId);
  assert.equal(data.winners.mvp.playerId, data.first.find(player => player.pos === "QB").playerId);
  assert.equal(data.winners.oroy.playerId, data.winners.cpoy.playerId);
  assert.equal(data.winners.droy.playerId, data.winners.dpoy.playerId);
  assert.deepEqual(data.before, data.after);
  assert.equal(data.first.filter(player => player.pos === "QB").length, 1);
  assert.equal(data.federal.filter(player => player.pos === "QB").length, 1);
  assert.ok(data.honors.includes("All-League"));
  assert.ok(data.honors.includes("All-Star"));
  assert.deepEqual(data.inactiveHonors, ["Other"]);
});

test("almanac recognizes major injury and production slump comebacks", async () => {
  const context = await createGame();
  const results = vm.runInContext(`(() => {
    G.teams.forEach(team => team.roster.forEach(p => { p.stats = createEmptyPlayerStats(); }));
    const p = G.teams[0].roster.find(player => player.pos === "RB");
    p.stats.games = 17; p.stats.snaps = 800; p.stats.rushYds = 1800; p.stats.rushTD = 15;
    p.almanacPreviousSeason = { year:G.year-1, majorLowerBodyInjury:true, score:0, previousScore:0 };
    finalizeRegularSeasonHonors();
    const injury = G.leagueHistory.seasons[0].awards.cpoy.playerId === p.id;
    G.year++;
    p.almanacPreviousSeason = { year:G.year-1, gamesMissed:0, score:10, previousScore:30 };
    finalizeRegularSeasonHonors();
    const slump = G.leagueHistory.seasons.find(s => s.year === G.year).awards.cpoy.playerId === p.id;
    return [injury, slump];
  })()`, context);
  assert.deepEqual(Array.from(results), [true, true]);
});

test("championship facts, rings and records remain stable on repeat calls", async () => {
  const context = await createGame();
  const result = vm.runInContext(`(() => {
    const team = G.teams[0], opponent = G.teams[16], player = team.roster[0];
    const rival = opponent.roster[0];
    player.stats.games = 17; player.stats.passYds = 6000; player.stats.snaps = 800;
    rival.stats.games = 17; rival.stats.passYds = 5000; rival.stats.snaps = 800;
    finalizeRegularSeasonHonors();
    const game = {homeId:team.id, awayId:opponent.id, homeScore:28, awayScore:17,
      winnerId:team.id, round:"LEAGUE"};
    G.playoffs = {rounds:[[game]], championId:team.id};
    G.phase = "POSTSEASON";
    finalizeChampionshipHistory(); finalizeChampionshipHistory();
    const season = G.leagueHistory.seasons[0];
    return JSON.stringify({rings:player.championships, champ:season.championId,
      runnerUp:season.runnerUpId, score:season.score,
      finalistFlags:season.allStars.Federal.concat(season.allStars.Continental)
        .filter(fact => fact.playerId === player.id || fact.playerId === rival.id)
        .map(fact => fact.championshipFinalist),
      record:G.leagueHistory.records.singleSeason["Passing Yards"],
      coach:G.leagueHistory.records.career["Head Coach Championships"]});
  })()`, context);
  const data = JSON.parse(result);
  assert.equal(data.rings, 1);
  assert.equal(data.champ, 0);
  assert.equal(data.runnerUp, 16);
  assert.deepEqual(data.score, { champion:28, runnerUp:17 });
  assert.equal(data.record.value, 6000);
  assert.equal(data.coach.value, 1);
  assert.deepEqual(data.finalistFlags, [true, true]);
});

test("Hall of Fame observes five-year eligibility and does not repeat a class", async () => {
  const context = await createGame();
  const result = vm.runInContext(`(() => {
    const player = G.teams[0].roster[0];
    player.careerStats.passYds = 80000; player.careerStats.passTD = 700;
    player.pos = "QB"; player.mvps = 3; player.allLeagueFirst = 6;
    archiveRetiredPlayer(player, G.teams[0], 2026);
    inductHallOfFame(2030);
    const early = G.leagueHistory.hallOfFame.filter(entry => !entry.isHistoricalSeed).length;
    inductHallOfFame(2031); inductHallOfFame(2031);
    return JSON.stringify({early, inducted:G.leagueHistory.hallOfFame.filter(entry => !entry.isHistoricalSeed)});
  })()`, context);
  const data = JSON.parse(result);
  assert.equal(data.early, 0);
  assert.equal(data.inducted.length, 1);
  assert.equal(data.inducted[0].inductionYear, 2031);
  assert.equal(data.inducted[0].firstBallot, true);
});

test("historical seeds hydrate idempotently and retain stronger active records", async () => {
  const context = await createGame();
  const result = JSON.parse(vm.runInContext(`(() => {
    const records = G.leagueHistory.records;
    records.singleSeason["Passing Yards"] = { value:6000, name:"Active Holder" };
    records.career["Passing TDs"] = { value:100, name:"Old Holder" };
    const before = G.leagueHistory.hallOfFame.length;
    ensureHistoricalSeeds(G); ensureHistoricalSeeds(G);
    almanacView = "RECORDS"; const recordView = viewAlmanac();
    almanacView = "HOF"; const hofView = viewAlmanac();
    return JSON.stringify({ records, before, after:G.leagueHistory.hallOfFame.length,
      hall:G.leagueHistory.hallOfFame, recordView, hofView, seeds:HISTORICAL_RECORDS_SEED });
  })()`, context));
  assert.equal(result.records.singleSeason["Passing Yards"].name, "Active Holder");
  assert.equal(result.records.career["Passing TDs"].value, 649);
  assert.equal(result.records.singleSeason.Receptions.value, 149);
  assert.equal(result.records.career["Head Coach Wins"].value, 328);
  assert.deepEqual(result.seeds.singleSeason.map(entry => entry.value),
    [5477, 55, 2105, 28, 1964, 149, 23, 22.5, 14, 44]);
  assert.deepEqual(result.seeds.career.map(entry => entry.value),
    [89214, 649, 18355, 164, 22895, 1549, 197, 200, 81, 591, 328]);
  assert.equal(result.before, result.after);
  assert.match(result.recordView, /Pre-Era Record/);
  assert.match(result.hofView, /Charter HOF/);
  for (const entry of [...result.seeds.singleSeason, ...result.seeds.career]) {
    assert.equal(entry.isHistoricalSeed, true);
    assert.ok(entry.year >= 1984 && entry.year <= 2021);
    assert.doesNotMatch(entry.name, /\b(?:Brady|Manning|Rice|Smith|Favre|Brees|Montana|Sanders|Shula|Belichick)\b/i);
  }
  assert.ok(result.hall.every(entry => entry.isHistoricalSeed));
});

test("almanac hydration preserves existing v2 history and escapes names", async () => {
  const context = await createGame();
  const result = vm.runInContext(`(() => {
    G.leagueHistory = { seasons:[{year:2026, championshipFinalized:true, championName:"<script>",
      runnerUpName:"&", score:{champion:1, runnerUp:0}}], hallOfFame:[] };
    G.champions = [{year:2025, teamId:1}];
    const history = ensureLeagueHistory();
    almanacView = "TIMELINE";
    return JSON.stringify({year:history.seasons[0].year, records:history.records,
      html:viewAlmanac()});
  })()`, context);
  const data = JSON.parse(result);
  assert.equal(data.year, 2026);
  assert.deepEqual(data.records, {singleSeason:{}, career:{}});
  assert.ok(data.html.includes("&lt;script&gt;"));
  assert.ok(!data.html.includes("<script>"));
  assert.ok(data.html.includes("Score and runner-up not recorded."));
});

test("full positional honors feed longevity and compensatory picks", async () => {
  const context = await createGame();
  const result = vm.runInContext(`(() => {
    G.teams.forEach(team => team.roster.forEach(player => {
      player.stats = createEmptyPlayerStats(); player.stats.games = 17; player.stats.snaps = 800;
      player.stats.passYds = player.pos === "QB" ? 3500 : 0;
      player.stats.rushYds = player.pos === "RB" ? 1000 : 0;
      player.stats.recYds = ["WR","TE"].includes(player.pos) ? 1000 : 0;
      player.stats.tackles = ["DL","LB","CB","S"].includes(player.pos) ? 80 : 0;
    }));
    finalizeRegularSeasonHonors();
    const first = G.leagueHistory.seasons[0];
    const counts = entries => Object.fromEntries(Object.keys(ALMANAC_POSITIONS)
      .map(pos => [pos, entries.filter(p => p.pos === pos).length]));
    const firstCounts = counts(first.allLeague.first), secondCounts = counts(first.allLeague.second);
    const conferenceCounts = counts(first.allStars.Federal);
    const player = G.teams.flatMap(team => team.roster).find(p => p.id === first.allLeague.first[0].playerId);
    G.year++;
    finalizeRegularSeasonHonors();
    const team = G.teams.find(t => t.roster.includes(player));
    player.age = 34; player.ovr = 80;
    const longevity = runPlayerProgression(player, team, G.year, new Set(), () => 0.9).tags.includes("Hall-of-Fame Longevity");
    G.phase = "OFFSEASON"; G.offseasonStage = "FREE_AGENCY";
    player.compensatoryEligible = true; player.compensatoryEligibleYear = G.year + 1;
    player.previousTeamId = team.id;
    player.snapShare = 0;
    recordCompensatorySigning(player, G.teams.find(t => t.id !== team.id), 10);
    return JSON.stringify({firstCounts, secondCounts, conferenceCounts, longevity,
      compScore:G.compensatoryTransactions[0].score});
  })()`, context);
  const data = JSON.parse(result);
  const expected = { QB:1, RB:1, WR:3, TE:1, OL:5, DL:4, LB:3, CB:2, S:2, K:1, P:1, LS:1 };
  assert.deepEqual(data.firstCounts, expected);
  assert.deepEqual(data.secondCounts, expected);
  assert.deepEqual(data.conferenceCounts, expected);
  assert.equal(data.longevity, true);
  assert.equal(data.compScore, 10.5);
});

test("regular-season field goals and coach wins feed the record book", async () => {
  const context = await createGame();
  const result = vm.runInContext(`(() => {
    const game = G.schedule[0][0];
    const home = G.teams[game.homeId], away = G.teams[game.awayId];
    const originalRandom = Math.random;
    Math.random = () => 0.6;
    try { simSingleGame(game, false); } finally { Math.random = originalRandom; }
    updateAlmanacRecords();
    const goals = [home, away].reduce((sum, team) => sum + team.roster
      .filter(p => p.pos === "K").reduce((n, p) => n + p.stats.fgMade, 0), 0);
    return JSON.stringify({ goals, goalRecord:G.leagueHistory.records.singleSeason["Field Goals"],
      coachRecord:G.leagueHistory.records.career["Head Coach Wins"] });
  })()`, context);
  const data = JSON.parse(result);
  assert.ok(data.goals > 0);
  assert.ok(data.goalRecord.value > 0);
  assert.equal(data.coachRecord.value, 328);
});

test("all player record categories use regular-season and career totals without duplicate news", async () => {
  const context = await createGame();
  const result = vm.runInContext(`(() => {
    G.leagueHistory.records = { singleSeason:{}, career:{} };
    const player = G.teams[0].roster[0];
    player.stats = createEmptyPlayerStats(); player.stats.games = 17;
    player.regularCareerStats = createEmptyPlayerStats();
    Object.values(ALMANAC_RECORD_STATS).forEach(key => {
      player.stats[key] = 100; player.regularCareerStats[key] = 200;
    });
    updateAlmanacRecords();
    const firstNews = G.news.filter(text => text.includes("record")).length;
    updateAlmanacRecords();
    const secondNews = G.news.filter(text => text.includes("record")).length;
    return JSON.stringify({single:G.leagueHistory.records.singleSeason,
      career:G.leagueHistory.records.career, firstNews, secondNews,
      categories:Object.keys(ALMANAC_RECORD_STATS)});
  })()`, context);
  const data = JSON.parse(result);
  for (const category of data.categories) {
    assert.equal(data.single[category].value, 100, category);
    assert.equal(data.career[category].value, 300, category);
  }
  assert.equal(data.firstNews, data.secondNews);
});

test("existing v2 career totals and missed-game history remain usable", async () => {
  const context = await createGame();
  const result = vm.runInContext(`(() => {
    G.teams.forEach(team => team.roster.forEach(p => { p.stats = createEmptyPlayerStats(); }));
    const player = G.teams[0].roster.find(p => p.pos === "QB");
    player.careerStats.passYds = 30000; player.careerStatsLastAddedYear = G.year - 1;
    player.lastSeasonYear = G.year - 1; player.gamesMissedLastSeason = 7;
    player.stats.games = 17; player.stats.snaps = 800; player.stats.passYds = 4000;
    updateAlmanacRecords();
    const priorRecord = G.leagueHistory.records.career["Passing Yards"].value;
    finalizeRegularSeasonHonors();
    return JSON.stringify({ priorRecord, career:player.regularCareerStats.passYds,
      cpoy:G.leagueHistory.seasons[0].awards.cpoy.playerId });
  })()`, context);
  const data = JSON.parse(result);
  assert.equal(data.priorRecord, 89214);
  assert.equal(data.career, 34000);
  assert.ok(data.cpoy);
});

test("existing v2 award facts and accolade counters are preserved", async () => {
  const context = await createGame();
  const result = vm.runInContext(`(() => {
    const player = G.teams[0].roster[0];
    player.allLeagueFirst = 2; player.allLeagueSecond = 1; player.allStarSelections = 4;
    delete player.allProHonors; delete player.proBowlHonors;
    ensurePlayerAccolades(player);
    G.leagueHistory.seasons.push({ year:G.year, awards:{mvp:{name:"Preserved"}} });
    finalizeRegularSeasonHonors();
    return JSON.stringify({ allPro:player.allProHonors, allStar:player.proBowlHonors,
      saved:G.leagueHistory.seasons[0].awards.mvp.name });
  })()`, context);
  assert.deepEqual(JSON.parse(result), { allPro:3, allStar:4, saved:"Preserved" });
});

test("regular-season and playoff transitions persist the almanac once", async () => {
  const context = await createGame();
  vm.runInContext(`G.week = 18; simWeek();
    globalThis.awardId = G.leagueHistory.seasons[0].awards.mvp.playerId;
    for (let round = 0; round < 4; round++) simWeek();`, context);
  await vm.runInContext("saveWriteQueue.then(() => loadSaveSlot(1))", context);
  const result = JSON.parse(vm.runInContext(`JSON.stringify({
    phase:G.phase, year:G.year, history:G.leagueHistory,
    awardId, championId:G.playoffs.championId
  })`, context));
  assert.equal(result.phase, "CONTRACT_DECISIONS");
  assert.equal(result.history.seasons.length, 1);
  assert.equal(result.history.seasons[0].awards.mvp.playerId, result.awardId);
  assert.equal(result.history.seasons[0].championId, result.championId);
  assert.equal(result.history.seasons[0].playoffResults.length, 13);
});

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
        get(id) {
          const request = {};
          queueMicrotask(() => {
            request.result = records.get(id);
            if (request.onsuccess) request.onsuccess();
            if (transaction.oncomplete) transaction.oncomplete();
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
        focus() {},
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

test("difficulty defaults hydrate v2 saves and custom toggles survive save and load", async () => {
  const context = await createGame();
  const run = source => vm.runInContext(source, context);
  assert.equal(run("G.schemaVersion"), 2);
  assert.equal(run("G.settings.difficultyPreset"), "executive");
  assert.equal(run("ensureSettingsDefaults({settings:{difficultyPreset:'front_office'}}).ownerFiring"), false);
  assert.equal(run("ensureSettingsDefaults({settings:{difficultyPreset:'executive', ownerFiring:false}}).difficultyPreset"), "custom");
  assert.equal(run("ensureSettingsDefaults({settings:{...GM_DIFFICULTY_PRESETS.front_office, difficultyPreset:'executive'}}).difficultyPreset"), "custom");
  run("changeDifficultySetting('league', 'ownerFiring', 'false')");
  await run("saveWriteQueue");
  assert.equal(run("G.settings.difficultyPreset"), "custom");
  await run("loadSaveSlot(1)");
  assert.equal(run("G.settings.ownerFiring"), false);
  assert.equal(run("G.settings.difficultyPreset"), "custom");
  run("selectDifficultyPreset('league', 'blind_gm')");
  assert.equal(run("G.settings.showExactOvr"), "foggy");
  assert.equal(run("G.settings.difficultyPreset"), "blind_gm");
});

test("new franchises retain the selected preset and older v2 saves get executive defaults", async () => {
  const context = await createGame();
  const run = source => vm.runInContext(source, context);
  run("selectDifficultyPreset('new', 'front_office')");
  await run("startNewGameInSlot(2, 31)");
  assert.equal(run("G.settings.difficultyPreset"), "front_office");
  assert.equal(run("G.settings.ownerFiring"), false);
  run("delete G.settings");
  await run("saveGame()");
  await run("loadSaveSlot(2)");
  assert.equal(run("G.schemaVersion"), 2);
  assert.equal(run("G.settings.difficultyPreset"), "executive");
});

test("rating fog is deterministic, respects viewer ownership, and masks sleeper ratings", async () => {
  const context = await createGame();
  const result = JSON.parse(vm.runInContext(`JSON.stringify((() => {
    const own = G.teams[G.userTeamId].roster[0], rival = G.teams[0].roster[0];
    own.ovr = rival.ovr = 75;
    const all = { ...GM_DIFFICULTY_PRESETS.front_office };
    const executive = { ...GM_DIFFICULTY_PRESETS.executive };
    const blind = { ...GM_DIFFICULTY_PRESETS.blind_gm };
    const first = getDisplayedPlayerOvr(rival, G.userTeamId, blind);
    const sleeper = G.draftClass.find(p => p.isMaskedSleeper);
    const result = { all:getDisplayedPlayerOvr(rival,G.userTeamId,all),
      executiveOwn:getDisplayedPlayerOvr(own,G.userTeamId,executive),
      executiveRival:getDisplayedPlayerOvr(rival,G.userTeamId,executive),
      blindOwn:getDisplayedPlayerOvr(own,G.userTeamId,blind), first,
      same:getDisplayedPlayerOvr(rival,G.userTeamId,blind),
      sleeper:getDisplayedPlayerOvr(sleeper,G.userTeamId,all), mask:sleeper.maskedOvr };
    G.week++;
    result.nextWeek = getDisplayedPlayerOvr(rival,G.userTeamId,blind);
    return result;
  })())`, context));
  assert.equal(result.all, 75);
  assert.equal(result.executiveOwn, 75);
  assert.ok(Math.abs(result.executiveRival - 75) >= 6 && Math.abs(result.executiveRival - 75) <= 12);
  assert.ok(Math.abs(result.blindOwn - 75) <= 3);
  assert.ok(Math.abs(result.first - 75) >= 6 && Math.abs(result.first - 75) <= 12);
  assert.equal(result.first, result.same);
  assert.ok(Math.abs(result.nextWeek - 75) >= 6 && Math.abs(result.nextWeek - 75) <= 12);
  assert.equal(result.sleeper, result.mask);
});

test("drafted sleepers reveal once at the configured milestone", async () => {
  for (const phase of ["draft", "post_camp", "week_4"]) {
    const context = await createGame();
    const result = JSON.parse(vm.runInContext(`JSON.stringify((() => {
      G.settings.sleeperRevealPhase = ${JSON.stringify(phase)};
      G.phase = "OFFSEASON"; G.offseasonStage = "DRAFT";
      const team = G.teams[G.userTeamId], player = G.draftClass.find(p => p.isMaskedSleeper);
      const mask = player.maskedOvr, trueOvr = player.ovr, year = player.draftYear;
      recordDraftSelection(team, {year, round:6, pick:1, overall:161, originalTeamId:team.id}, player);
      const atDraft = player.isMaskedSleeper;
      G.year = year; G.week = 1; G.phase = "REGULAR"; revealEligibleSleepers(G);
      const afterCamp = player.isMaskedSleeper;
      G.week = 3; revealEligibleSleepers(G); const week3 = player.isMaskedSleeper;
      G.week = 4; revealEligibleSleepers(G); revealEligibleSleepers(G);
      return { mask, trueOvr, atDraft, afterCamp, week3, final:player.isMaskedSleeper,
        fictional:FIRST_NAMES.includes(player.name.split(" ")[0]) && LAST_NAMES.includes(player.name.split(" ")[1]),
        headlines:G.news.filter(n => n.includes(player.name) && n.includes(team.city + " " + team.name) && n.includes("hidden talent")).length };
    })())`, context));
    assert.ok(result.mask >= 57 && result.mask <= 63);
    assert.ok(result.trueOvr >= 71 && result.trueOvr <= 77);
    assert.equal(result.atDraft, phase !== "draft");
    assert.equal(result.afterCamp, phase === "week_4");
    assert.equal(result.week3, phase === "week_4");
    assert.equal(result.final, false);
    assert.equal(result.fictional, true);
    assert.equal(result.headlines, 1);
  }
});

test("season start and advancing into week four trigger sleeper reveals", async () => {
  for (const phase of ["post_camp", "week_4"]) {
    const context = await createGame();
    const result = JSON.parse(vm.runInContext(`JSON.stringify((() => {
      G.settings.sleeperRevealPhase = ${JSON.stringify(phase)};
      G.phase = "OFFSEASON"; G.offseasonStage = "DRAFT";
      const team = G.teams[G.userTeamId], player = G.draftClass.find(p => p.isMaskedSleeper);
      recordDraftSelection(team, {year:G.year + 1, round:6, pick:1, overall:161, originalTeamId:team.id}, player);
      team.roster.splice(team.roster.findIndex(p => p.squad === "PS"), 1);
      player.squad = "PS"; G.offseasonStage = "FINAL_ROSTER";
      fillCpuStaff = () => {}; signAiFreeAgents = () => {};
      const started = startNextRegularSeason(), atStart = player.isMaskedSleeper;
      G.week = 3; G.schedule[2] = [];
      initializeSeasonExpectations = () => {}; manageCpuMedicalRoster = () => {};
      recordRegularWeekCash = () => {}; advanceMedicalWeek = () => {}; updateAlmanacRecords = () => {};
      simWeek();
      return { started, atStart, week:G.week, atWeek4:player.isMaskedSleeper };
    })())`, context));
    assert.equal(result.started, true);
    assert.equal(result.atStart, phase === "week_4");
    assert.equal(result.week, 4);
    assert.equal(result.atWeek4, false);
  }
});

test("sleeper masking and a single reveal survive save reloads", async () => {
  const context = await createGame();
  const run = source => vm.runInContext(source, context);
  run(`G.settings.sleeperRevealPhase = "week_4";
    G.phase = "OFFSEASON"; G.offseasonStage = "DRAFT";
    globalThis.sleeperId = G.draftClass.find(p => p.isMaskedSleeper).id;
    const team = G.teams[G.userTeamId];
    recordDraftSelection(team, {year:G.year + 1, round:6, pick:1, overall:161, originalTeamId:team.id},
      G.draftClass.find(p => p.id === sleeperId));
    G.year++; G.week = 3; G.phase = "REGULAR"; G.offseasonStage = null;`);
  await run("saveGame()");
  await run("loadSaveSlot(1)");
  assert.equal(run("G.teams[G.userTeamId].roster.find(p => p.id === sleeperId).isMaskedSleeper"), true);
  run("G.week = 4; revealEligibleSleepers(G)");
  await run("saveGame()");
  await run("loadSaveSlot(1)");
  assert.equal(run("G.teams[G.userTeamId].roster.find(p => p.id === sleeperId).isMaskedSleeper"), false);
  assert.equal(run("G.news.filter(n => n.includes('hidden talent')).length"), 1);
});

test("difficulty controls gate sensitive player details and masked scouting", async () => {
  const context = await createGame();
  const result = JSON.parse(vm.runInContext(`JSON.stringify((() => {
    const player = G.teams[G.userTeamId].roster[0];
    player.traits = ["Ironbody", "Injury Prone", "Captain"];
    player.durability = 88; player.motivationArchetype = "Complacent";
    openPlayerModal(player.id);
    const hidden = document.getElementById("modalContent").innerHTML;
    selectDifficultyPreset("league", "front_office");
    openPlayerModal(player.id);
    const visible = document.getElementById("modalContent").innerHTML;
    const sleeper = G.draftClass.find(p => p.isMaskedSleeper);
    G.phase = "CONTRACT_DECISIONS";
    interviewProspect(sleeper.id);
    const report = getProspectScoutingReport(G.userTeamId, sleeper.id);
    return { hidden, visible, mask:sleeper.maskedOvr, trueOvr:sleeper.ovr, range:report.ovrRange,
      board:viewDraft(), sleeperName:sleeper.name };
  })())`, context));
  assert.doesNotMatch(result.hidden, /Ironbody|Injury Prone|Durability:|Motivation:|Complacent/);
  assert.match(result.hidden, /Captain/);
  assert.match(result.visible, /Ironbody|Injury Prone/);
  assert.match(result.visible, /Durability: 88/);
  assert.match(result.visible, /Motivation: Complacent/);
  assert.deepEqual(result.range, [result.mask, result.mask]);
  assert.notEqual(result.mask, result.trueOvr);
  assert.match(result.board, new RegExp(`OVR: <b>${result.mask}</b>`));
});

test("difficulty affects injury chance, user trades and owner firing without changing CPU trades", async () => {
  for (const preset of ["front_office", "executive", "blind_gm"]) {
    const context = await createGame();
    const result = JSON.parse(vm.runInContext(`JSON.stringify((() => {
      G.settings = { ...GM_DIFFICULTY_PRESETS[${JSON.stringify(preset)}], difficultyPreset:${JSON.stringify(preset)} };
      const team = G.teams[G.userTeamId], partner = G.teams[0];
      const p = team.roster.find(p => p.squad === "ACTIVE"), q = partner.roster.find(p => p.squad === "ACTIVE");
      team.roster.forEach(p => { p.snapShare = 0; p.injury = null; });
      p.snapShare = 1; p.campWear = 0;
      const originalRandom = Math.random, originalExposure = getInjuryExposure;
      Math.random = () => 0.08; getInjuryExposure = () => 0.1;
      applyGameInjuries(team, partner);
      const injured = Boolean(p.injury);
      p.injury = null; Math.random = () => 0.12;
      applyGameInjuries(team, partner);
      const brutalOnly = Boolean(p.injury);
      Math.random = originalRandom; getInjuryExposure = originalExposure;
      const originalValue = getPlayerTradeValue;
      getPlayerTradeValue = player => player === p ? 90 : 100;
      const trade = tradePlayers(team, p, partner, q).accepted;
      const cpuBuyer = G.teams[1], cpuSeller = G.teams[2];
      const cpuOut = cpuBuyer.roster.find(p => p.squad === "ACTIVE");
      const cpuIn = cpuSeller.roster.find(p => p.squad === "ACTIVE");
      getPlayerTradeValue = player => player === cpuOut ? 90 : 100;
      const cpuTrade = tradePlayers(cpuBuyer, cpuOut, cpuSeller, cpuIn).accepted;
      getPlayerTradeValue = originalValue;
      team.owner.mandate = "Rebuild/Develop"; team.owner.approval = 0;
      team.owner.seasonOpeningCash = 100000; team.owner.annualStaffBudget = 0; team.wins = 6;
      G.gmProfile.gmXp = 0; G.gmProfile.contract.yearsRemaining = 3;
      accountGmSeason();
      return { injured, brutalOnly, trade, cpuTrade, offer:G.gmProfile.jobOffer && G.gmProfile.jobOffer.type, xp:G.gmProfile.gmXp };
    })())`, context));
    assert.equal(result.injured, preset !== "front_office");
    assert.equal(result.brutalOnly, preset === "blind_gm");
    assert.equal(result.trade, preset !== "blind_gm");
    assert.equal(result.cpuTrade, true);
    assert.equal(result.offer, preset === "front_office" ? null : "new-team");
    assert.equal(result.xp, 90);
  }
});

test("auto-restructure clauses require loyal elite players on long-term extensions", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  assert.equal(run("generateContractTraits(() => 0.05)[0]"), "Team Loyal");
  assert.equal(run("generateContractTraits(() => 0.15)[0]"), "Mercenary");
  assert.equal(run("generateContractTraits(() => 0.5).length"), 0);
  run(`globalThis.team = G.teams[G.userTeamId];
    globalThis.player = team.roster[0];
    player.squad = 'ACTIVE'; player.ovr = 90; player.traits = ['Team Loyal'];
    player.contract.yearsLeft = 1; player.draftedBy = team.id;
    G.phase = 'CONTRACT_DECISIONS';
    G.pendingContractDecisions = [player.id];
    globalThis.offer = {years:3,baseSalary:3000,signingBonus:0,playingTimeBonus:0,milestoneBonus:0,autoRestructureClause:true};`);
  assert.equal(run("evaluateFreeAgentOffer(player, team, offer).accepted"), true);
  run("player.ovr = 89");
  assert.match(run("evaluateFreeAgentOffer(player, team, offer).reason"), /Team Loyal/);
  run("player.ovr = 90; player.traits = ['Mercenary']");
  assert.match(run("evaluateFreeAgentOffer(player, team, offer).reason"), /Team Loyal/);
  run("player.traits = ['Team Loyal', 'Mercenary']");
  assert.match(run("evaluateFreeAgentOffer(player, team, offer).reason"), /Mercenary/);
  run("player.traits = []; ");
  assert.match(run("evaluateFreeAgentOffer(player, team, offer).reason"), /Team Loyal/);
  run("player.traits = ['Team Loyal']; offer.years = 2");
  assert.match(run("evaluateFreeAgentOffer(player, team, offer).reason"), /long-term/);
  run("offer.years = 3");
  assert.equal(run("signFreeAgent(player.id, offer).accepted"), true);
  assert.equal(run("player.pendingContract.autoRestructureClause"), true);
});

test("camp wear and injury hydration preserve games and v2 medical history", async () => {
  const context = await createGame();
  const result = vm.runInContext(`(() => {
    const team = G.teams[G.userTeamId], player = team.roster[0];
    player.injury = { type: null, weeksRemaining: 0 };
    delete player.durability; delete player.campWear;
    player.injuryGamesMissed = 7; delete player.gamesMissedThisSeason;
    ensurePlayerMedicalState(player);
    const hydrated = { durability:player.durability, injury:player.injury, missed:player.gamesMissedThisSeason };
    const allMissedBefore = team.roster.reduce((n, p) => n + p.gamesMissedThisSeason, 0);
    applyTrainingCampWear(team, G.year + 1);
    const allMissedAfter = team.roster.reduce((n, p) => n + p.gamesMissedThisSeason, 0);
    return JSON.stringify({ hydrated, allMissedBefore, allMissedAfter,
      wear:team.roster.map(p => p.campWear), injured:team.roster.filter(p => p.injury).length });
  })()`, context);
  const data = JSON.parse(result);
  assert.deepEqual(data.hydrated, { durability:75, injury:null, missed:7 });
  assert.equal(data.allMissedAfter, data.allMissedBefore);
  assert.equal(data.injured, 0);
  assert.ok(data.wear.every(wear => wear >= 0 && wear <= 100));
});

test("scheme exposure, injury tiers, and Physio scale as specified", async () => {
  const context = await createGame();
  const data = JSON.parse(vm.runInContext(`(() => {
    const team = G.teams[0], opponent = G.teams[1];
    const rb = team.roster.find(p => p.pos === 'RB'), wr = team.roster.find(p => p.pos === 'WR');
    [rb, wr].forEach(p => { p.snapShare = 1; p.durability = 75; p.traits = []; p.hiddenTraits = []; });
    team.staff.headPhysio.rating = 40;
    team.staff.oc.preferredScheme = 'Ground and Pound';
    const runRb = getInjuryExposure(team, rb, opponent, 'lower_impact');
    const runWr = getInjuryExposure(team, wr, opponent, 'lower_soft');
    team.staff.oc.preferredScheme = 'Air Raid';
    const passRb = getInjuryExposure(team, rb, opponent, 'lower_impact');
    const passWr = getInjuryExposure(team, wr, opponent, 'lower_soft');
    const lowPhysio = getInjuryExposure(team, wr, opponent, 'lower_soft');
    team.staff.headPhysio.rating = 99;
    const highPhysio = getInjuryExposure(team, wr, opponent, 'lower_soft');
    const base = getInjuryExposure(team, rb, opponent, 'upper');
    rb.traits=['Ironbody']; const iron = getInjuryExposure(team, rb, opponent, 'upper');
    rb.traits=['Injury Prone']; const prone = getInjuryExposure(team, rb, opponent, 'upper');
    const tiers = [0.1, 0.6, 0.8, 0.95].map(roll => createGameInjury(wr, 'lower_impact', () => roll));
    const distribution = Array.from({length:100}, (_, i) =>
      createGameInjury(wr, 'lower_impact', () => i / 100).severity)
      .reduce((counts, severity) => { counts[severity]=(counts[severity] || 0)+1; return counts; }, {});
    return JSON.stringify({runRb, passRb, runWr, passWr, lowPhysio, highPhysio, tiers, distribution, base, iron, prone});
  })()`, context));
  assert.ok(data.runRb > data.passRb);
  assert.ok(data.passWr > data.runWr);
  assert.ok(Math.abs(data.highPhysio / data.lowPhysio - 0.8) < 1e-10);
  assert.ok(Math.abs(data.iron / data.base - 0.7) < 1e-10);
  assert.ok(Math.abs(data.prone / data.base - 1.35) < 1e-10);
  assert.deepEqual(data.distribution, {minor:48, moderate:28, severe:15, season_ending:9});
  assert.deepEqual(data.tiers.map(injury => injury.severity), ["minor", "moderate", "severe", "season_ending"]);
  [[1,2], [3,5], [6,10], [16,36]].forEach(([min,max], index) =>
    assert.ok(data.tiers[index].weeksRemaining >= min && data.tiers[index].weeksRemaining <= max));
});

test("play-through uses critical games and physical attributes only", async () => {
  const context = await createGame();
  const data = JSON.parse(vm.runInContext(`(() => {
    const team = G.teams[G.userTeamId], player = team.roster[0];
    Object.assign(player, { speed:90, acceleration:91, agility:92, strength:93,
      awareness:94, routeRunning:95, accuracy:96, toughness:99, preferences:{loyalty:99},
      injury:{type:'Strain',bodyArea:'lower_soft',severity:'minor',weeksRemaining:1,playingThrough:false} });
    G.phase = 'REGULAR'; G.week = 10;
    const ordinary = choosePlayingThrough(team, player, () => 0);
    G.week = 16; team.clinchStatus = 'e';
    const eliminated = choosePlayingThrough(team, player, () => 0);
    team.clinchStatus = 'z'; const topSeed = choosePlayingThrough(team, player, () => 0);
    team.clinchStatus = null; const contender = choosePlayingThrough(team, player, () => 0);
    G.phase = 'POSTSEASON'; const playoff = choosePlayingThrough(team, player, () => 0.99);
    player.injury.playingThrough = true; player.injury.gamePenalty = 3;
    const lowerSpeed=getGameAttribute(player,'speed'), lowerStrength=getGameAttribute(player,'strength');
    player.injury.bodyArea='upper';
    team.gameShortRest=true;
    return JSON.stringify({ordinary, eliminated, topSeed, contender, playoff, lowerSpeed, lowerStrength,
      speed:getGameAttribute(player,'speed'), strength:getGameAttribute(player,'strength'),
      awareness:getGameAttribute(player,'awareness'), route:getGameAttribute(player,'routeRunning'),
      accuracy:getGameAttribute(player,'accuracy'), stored:player.speed, energy:getGameAttribute(player,'energy',team)});
  })()`, context));
  assert.deepEqual(data, {ordinary:false, eliminated:false, topSeed:false, contender:true, playoff:true,
    lowerSpeed:87, lowerStrength:93, speed:90, strength:90, awareness:94, route:95, accuracy:96,
    stored:90, energy:98});
});

test("IR enforces return limits, active spots, and preserves depth assignments and cap", async () => {
  const context = await createGame();
  const data = JSON.parse(vm.runInContext(`(() => {
    const team = G.teams[G.userTeamId], player = team.roster.find(p => p.pos === 'QB');
    const cap = getTeamCapInfo(team).totalUsed, id = player.id;
    player.injury = {type:'Knee',bodyArea:'lower_impact',severity:'severe',weeksRemaining:6,playingThrough:false};
    const placed = placePlayerOnIR(team, player);
    ensureTeamGameplayState(team);
    const kept = team.depthChart.QB.includes(id), capOnIR = getTeamCapInfo(team).totalUsed;
    player.injury.weeksRemaining = 0; player.irWeeksElapsed = 3;
    const early = activatePlayerFromIR(team, player);
    player.irWeeksElapsed = 4; team.irActivationsUsed = 8;
    const exhausted = activatePlayerFromIR(team, player);
    team.irActivationsUsed = 7;
    const returned = activatePlayerFromIR(team, player);
    return JSON.stringify({placed,kept,cap,capOnIR,early,exhausted,returned,used:team.irActivationsUsed,squad:player.squad});
  })()`, context));
  assert.deepEqual(data, {placed:true, kept:true, cap:data.cap, capOnIR:data.cap, early:false,
    exhausted:false, returned:true, used:8, squad:"ACTIVE"});
});

test("unavailable starters and specialists record no game stats and get healthy replacements", async () => {
  const context = await createGame();
  const data = JSON.parse(vm.runInContext(`(() => {
    const team = G.teams[G.userTeamId], opponent = G.teams[0];
    const starter = getTeamDepthOrder(team, 'WR')[0];
    setSubPackageSpecialist(team.id, 'slotWR', starter.id);
    starter.injury = {type:'Strain',bodyArea:'lower_soft',severity:'severe',weeksRemaining:5,playingThrough:false};
    const originalGames = ensureStats(starter).games, originalSnaps = starter.stats.snaps || 0;
    const previous = Math.random; Math.random = () => 0.99;
    try { simSingleGame({homeId:team.id,awayId:opponent.id,played:false}, false); }
    finally { Math.random = previous; }
    return JSON.stringify({games:starter.stats.games-originalGames, snaps:(starter.stats.snaps || 0)-originalSnaps,
      share:starter.snapShare, replacement:getSubPackagePlayer(team,'slotWR').id !== starter.id,
      preserved:team.subPackages.slotWR === starter.id});
  })()`, context));
  assert.deepEqual(data, {games:0, snaps:0, share:0, replacement:true, preserved:true});
});

test("medical weeks progress through byes and rehab helps without changing untouched attributes", async () => {
  const context = await createGame();
  const data = JSON.parse(vm.runInContext(`(() => {
    const low = G.teams[0], high = G.teams[1], a = low.roster[0], b = high.roster[0];
    low.staff.headPhysio.rating = 40; low.medicalFacilities.rehab = 40;
    high.staff.headPhysio.rating = 99; high.medicalFacilities.rehab = 99;
    [a,b].forEach(p => { p.injury={type:'Strain',bodyArea:'lower_soft',severity:'moderate',weeksRemaining:5};
      p.campWear=40; p.onIR=true; p.squad='IR'; p.irWeeksElapsed=0; });
    G.phase='REGULAR'; G.week=1;
    const original = Math.random; Math.random=()=>0.2;
    try { advanceMedicalWeek(low); advanceMedicalWeek(high); } finally { Math.random=original; }
    return JSON.stringify({low:a.injury.weeksRemaining,high:b.injury.weeksRemaining,
      ir:a.irWeeksElapsed,wear:a.campWear});
  })()`, context));
  assert.deepEqual(data, {low:4, high:3, ir:1, wear:30});
});

test("medical history feeds progression, prone badge and major-injury protection", async () => {
  const context = await createGame();
  const data = JSON.parse(vm.runInContext(`(() => {
    const low = G.teams[0], high = G.teams[1], a = low.roster[0], b = high.roster[0];
    low.staff.headPhysio.rating=40; low.medicalFacilities.rehab=40;
    high.staff.headPhysio.rating=99; high.medicalFacilities.rehab=99;
    [a,b].forEach((p, index) => {
      p.age=28; p.traits=[]; p.pot=99;
      p.injury={id:'major'+index,type:'Major knee injury',bodyArea:'lower_impact',severity:'severe',
        weeksRemaining:1,playingThrough:false,isLowerBodyMajor:true};
    });
    const original=Math.random; Math.random=()=>0.99;
    try { advanceMedicalWeek(low); advanceMedicalWeek(high); } finally { Math.random=original; }
    const lowLoss=runPlayerProgression(a,low,G.year,new Set(),()=>0.18).tags.includes('Major Injury Recovery');
    const highLoss=runPlayerProgression(b,high,G.year,new Set(),()=>0.18).tags.includes('Major Injury Recovery');
    const p=G.teams[2].roster[0]; p.age=28; p.traits=[];
    p.gamesMissedThisSeason=6; p.injuryGamesMissed=0;
    runPlayerProgression(p,G.teams[2],G.year,new Set(),()=>0.99);
    p.gamesMissedThisSeason=6;
    runPlayerProgression(p,G.teams[2],G.year+1,new Set(),()=>0.99);
    return JSON.stringify({lowLoss,highLoss,prone:p.traits.includes('Injury Prone'),
      last:p.gamesMissedLastSeason,now:p.gamesMissedThisSeason,pending:!!a.pendingMajorInjuries});
  })()`, context));
  assert.deepEqual(data, {lowLoss:true, highLoss:false, prone:true, last:6, now:0, pending:false});
});

test("short rest honors byes and injury UI exposes IR controls and warnings", async () => {
  const context = await createGame();
  const data = JSON.parse(vm.runInContext(`(() => {
    const team=G.teams[G.userTeamId], player=getTeamDepthOrder(team,'QB')[0];
    const opponent=G.teams[0];
    G.phase='REGULAR'; G.week=2;
    G.schedule[0]=[{homeId:team.id,awayId:opponent.id,day:7}];
    const game={homeId:team.id,awayId:opponent.id,day:4};
    const short=isShortRest(team,game);
    G.schedule[0]=[]; const bye=isShortRest(team,game);
    player.injury={type:'Knee',bodyArea:'lower_impact',severity:'severe',weeksRemaining:6,playingThrough:false};
    const alert=injuredStarterAlert(team), report=viewInjuryReport(team);
    placePlayerOnIR(team,player);
    const irReport=viewInjuryReport(team);
    return JSON.stringify({short,bye,alert:alert.includes(player.name),body:report.includes('lower_impact'),
      place:report.includes('Place on IR'),activate:irReport.includes('Activate from IR'),
      returns:irReport.includes('8 / 8')});
  })()`, context));
  assert.deepEqual(data, {short:true, bye:false, alert:true, body:true, place:true, activate:true, returns:true});
});

test("CPU injury replacements use unique fictional identities and keep roster limits", async () => {
  const context = await createGame();
  const data = JSON.parse(vm.runInContext(`(() => {
    const team=G.teams[0];
    const names=new Set([...G.teams.flatMap(t=>t.roster),...G.draftClass].map(p=>p.name));
    G.freeAgents=[];
    team.roster.filter(p=>p.pos==='QB').forEach(p => {
      p.injury={type:'Knee',bodyArea:'lower_impact',severity:'severe',weeksRemaining:6,playingThrough:false};
    });
    const before=new Set(team.roster.map(p=>p.id));
    manageCpuMedicalRoster(team);
    const added=team.roster.filter(p=>!before.has(p.id));
    return JSON.stringify({count:added.length,unique:added.every(p=>!names.has(p.name)),
      fictional:added.every(p=>FIRST_NAMES.includes(p.name.split(' ')[0]) && LAST_NAMES.includes(p.name.split(' ')[1])),
      active:team.roster.filter(p=>p.squad==='ACTIVE').length, ir:team.roster.filter(p=>p.onIR).length});
  })()`, context));
  assert.ok(data.count >= 1);
  assert.equal(data.unique, true);
  assert.equal(data.fictional, true);
  assert.ok(data.active <= 53);
  assert.equal(data.ir, 3);
});

test("IR recovery carries across the offseason and returns reset for the new year", async () => {
  const context = await createGame();
  const data = JSON.parse(vm.runInContext(`(() => {
    const team=G.teams[G.userTeamId], player=team.roster[0], oldYear=G.year;
    player.injury={id:'long-injury',type:'Major knee injury',bodyArea:'lower_impact',severity:'season_ending',
      weeksRemaining:30,playingThrough:false,isLowerBodyMajor:true,seasonEndingYear:oldYear};
    placePlayerOnIR(team,player); team.irActivationsUsed=8;
    G.phase='OFFSEASON'; G.offseasonStage='FINAL_ROSTER';
    const started=startNextRegularSeason();
    const before={started,year:G.year,weeks:player.injury.weeksRemaining,ir:player.onIR,
      elapsed:player.irWeeksElapsed,returns:team.irActivationsUsed,
      tooEarly:activatePlayerFromIR(team,player)};
    for (let i=0;i<6;i++) advanceMedicalWeek(team);
    before.activated=activatePlayerFromIR(team,player);
    return JSON.stringify(before);
  })()`, context));
  assert.equal(data.started, true);
  assert.equal(data.weeks, 6);
  assert.equal(data.ir, true);
  assert.equal(data.elapsed, 24);
  assert.equal(data.returns, 0);
  assert.equal(data.tooEarly, false);
  assert.equal(data.activated, true);
});

test("a drafted player can earn loyalty on a second contract without overwriting mercenary status", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`globalThis.team = G.teams[G.userTeamId];
    globalThis.players = team.roster.slice(0, 2);
    players.forEach(p => { p.squad = 'ACTIVE'; p.draftedBy = team.id; p.contract.yearsLeft = 1; });
    players[0].traits = []; players[1].traits = ['Mercenary'];
    G.phase = 'CONTRACT_DECISIONS'; G.pendingContractDecisions = players.map(p => p.id);
    globalThis.offer = {years:3,baseSalary:3000,signingBonus:0,playingTimeBonus:0,milestoneBonus:0};`);
  assert.equal(run("signFreeAgent(players[0].id, offer).accepted"), true);
  assert.equal(run("players[0].traits.includes('Team Loyal')"), true);
  assert.equal(run("signFreeAgent(players[1].id, offer).accepted"), true);
  assert.equal(run("players[1].traits.includes('Team Loyal')"), false);
  assert.equal(run("players[1].traits.includes('Mercenary')"), true);
});

test("CPU restructures only when needed and affordable, prioritizing saved clauses", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`globalThis.team = G.teams[0]; globalThis.player = team.roster[0];
    globalThis.other = team.roster[1];
    team.roster = [player, other]; team.cash = 20; team.rolloverCap = 0;
    player.squad = 'ACTIVE';
    other.squad = 'ACTIVE';
    player.contract = {yearsLeft:3,baseSalary:8,proratedBonus:1,autoRestructureClause:true};
    other.contract = {yearsLeft:3,baseSalary:10,proratedBonus:1};
    G.leagueBaseCap = 16;`);
  assert.ok(run("getTeamCapInfo(team).space") < 0);
  run("applyAutomaticRestructures(team)");
  assert.equal(run("player.restructuredThisYear"), true);
  assert.notEqual(run("other.restructuredThisYear"), true);
  assert.ok(run("getTeamCapInfo(team).space") >= 0);
  const cash = run("team.cash");
  run("applyAutomaticRestructures(team)");
  assert.equal(run("team.cash"), cash);
  run(`team.roster = [player]; player.restructuredThisYear = false; player.contract.baseSalary = 10;
    delete player.contract.payrollBaseSalary; delete player.contract.baseSalaryAfterRestructure;
    player.contract.autoRestructureClause = false; team.cash = 0; G.leagueBaseCap = 1;`);
  run("applyAutomaticRestructures(team)");
  assert.equal(run("player.restructuredThisYear"), false);
  assert.equal(run("team.cash"), 0);
  run("team.cash = 20; applyAutomaticRestructures(team)");
  assert.equal(run("player.restructuredThisYear"), true);
});

test("restructures pay cash, conserve proration, and are limited to once per league year", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`globalThis.team = G.teams[G.userTeamId];
    globalThis.player = team.roster[0];
    player.age = 24; player.squad = 'ACTIVE';
    player.contract = {yearsLeft: 6, originalYears: 6, baseSalary: 10, proratedBonus: 1};
    team.cash = 50; team.playerCashPayments = [];`);
  assert.equal(run("restructureContract(player.id)"), true);
  assert.equal(run("player.contract.baseSalary"), 1.1);
  assert.equal(run("team.cash"), 41.1);
  assert.equal(run("team.playerCashPayments[0].category"), "restructureBonus");
  assert.equal(run("team.playerCashPayments[0].amountDollars"), 8900000);
  assert.equal(run("getRemainingProratedBonus(player.contract)"), 14.9);
  assert.equal(run("getCutDeadCap(player).postJuneNow"), 2.8);
  assert.equal(run("getCutDeadCap(player).postJuneNext"), 12.1);
  assert.equal(run("player.contract.bonusProrationSchedule.length"), 6);
  assert.equal(run("player.contract.bonusProrationSchedule[5]"), 1);
  assert.throws(() => run("restructureContract(player.id)"), /already been restructured/);
  assert.equal(run("team.cash"), 41.1);
  await run("saveWriteQueue");
  await run("loadSaveSlot(1)");
  run("team = G.teams[G.userTeamId]; player = team.roster[0]");
  assert.equal(run("team.playerCashPayments[0].amountDollars"), 8900000);
  assert.throws(() => run("restructureContract(player.id)"), /already been restructured/);
  run("beginContractDecisions(); processSeasonRolloverAndCap()");
  assert.equal(run("player.restructuredThisYear"), false);
  assert.equal(run("player.contract.yearsLeft"), 5);
  assert.equal(run("player.contract.baseSalary"), 10);
  assert.equal(run("getRemainingProratedBonus(player.contract)"), 12.1);
});

test("weekly salary payments are idempotent and midseason restructures convert only unpaid salary", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`globalThis.team = G.teams[G.userTeamId]; globalThis.player = team.roster[0];
    player.squad = 'ACTIVE'; player.contract = {yearsLeft:3,baseSalary:10,proratedBonus:0};
    team.roster = [player]; team.cash = 50;
    for (let week=1; week<=9; week++) { G.week=week; recordRegularWeekCash(team,G.year,week); }
    recordRegularWeekCash(team,G.year,9); G.week=10; restructureContract(player.id);
    for (let week=10; week<=18; week++) { G.week=week; recordRegularWeekCash(team,G.year,week); }`);
  assert.equal(run("team.playerCashPayments.filter(p => p.category === 'baseSalary').length"), 18);
  assert.equal(run("team.playerCashPayments.filter(p => p.category === 'baseSalary').reduce((n,p) => n+p.amountDollars,0)"), 5600000);
  assert.equal(run("team.playerCashPayments.find(p => p.category === 'restructureBonus').amountDollars"), 4400000);
  assert.equal(run("team.cash"), 45.6);
});

test("restructures convert unpaid roster bonuses and cash records include workout bonuses", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`globalThis.team=G.teams[G.userTeamId], globalThis.player=team.roster[0];
    player.squad='ACTIVE'; player.contract={yearsLeft:3,baseSalary:10,rosterBonus:2,
      workoutBonus:1,proratedBonus:0}; team.roster=[player]; team.cash=50; team.playerCashPayments=[];
    globalThis.before=getTeamCapInfo(team).activeCap;
    restructureContract(player.id);
    for (let week=1;week<=18;week++) { G.week=week; recordRegularWeekCash(team,G.year,week); }`);
  assert.equal(run("before"), 13);
  assert.equal(run("team.playerCashPayments.find(p => p.category==='restructureBonus').amountDollars"), 10900000);
  assert.equal(run("team.playerCashPayments.find(p => p.category==='workoutBonus').amountDollars"), 1000000);
  assert.equal(run("team.playerCashPayments.some(p => p.category==='rosterBonus')"), false);
  assert.equal(run("team.playerCashPayments.reduce((n,p) => n+p.amountDollars,0)"), 13000000);
  run("G.phase='POSTSEASON'; beginContractDecisions(); processSeasonRolloverAndCap()");
  assert.equal(run("player.contract.rosterBonus"), 2);
  assert.equal(run("player.contract.workoutBonus"), 1);
});

test("paid roster and workout bonuses stay with the original club after a trade", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`globalThis.team=G.teams[G.userTeamId], globalThis.partner=G.teams[0];
    globalThis.player=team.roster[0], globalThis.incoming=partner.roster[0];
    for (const p of [player,incoming]) { p.squad='ACTIVE'; p.ovr=85; p.pot=85; p.age=25; }
    player.contract={yearsLeft:3,baseSalary:5,rosterBonus:2,workoutBonus:1,proratedBonus:1};
    incoming.contract={yearsLeft:3,baseSalary:5,proratedBonus:0};
    team.roster=[player]; partner.roster=[incoming]; team.deadCapCurrent=team.deadCapNext=0;
    partner.deadCapCurrent=partner.deadCapNext=0; G.leagueBaseCap=100;
    recordRegularWeekCash(team,G.year,1); G.week=2;
    globalThis.unpaidRoster=getRestructureTerms(player,team).rosterConvertible;
    globalThis.cutDead=getCutDeadCap(player).totalAccel;
    globalThis.result=tradePlayers(team,player,partner,incoming,true);`);
  assert.equal(run("result.accepted"), true);
  assert.equal(run("unpaidRoster"), 0);
  assert.equal(run("cutDead"), 6.277778);
  assert.equal(run("team.deadCapCurrent"), 4.277778);
  assert.equal(run("team.deadCapNext"), 2);
  assert.equal(run("player.contract.rosterBonus"), 0);
  assert.equal(run("player.contract.workoutBonus"), 0);
  assert.equal(run("getTeamCapInfo(partner).activeCap"), 4.722222);
  assert.equal(run("getProjectedPlayerCommitment(player)"), 8);
});

test("midseason trade keeps paid salary on the old cap and allows restructuring only unpaid salary", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`globalThis.team=G.teams[G.userTeamId], globalThis.partner=G.teams[0];
    globalThis.player=team.roster[0], globalThis.incoming=partner.roster[0];
    for (const p of [player,incoming]) {
      p.squad='ACTIVE'; p.ovr=85; p.pot=85; p.age=25;
      p.contract={yearsLeft:3,baseSalary:10,proratedBonus:0};
    }
    team.roster=[player]; partner.roster=[incoming]; team.deadCapCurrent=partner.deadCapCurrent=0;
    team.playerCashPayments=[]; partner.playerCashPayments=[];
    G.leagueBaseCap=100; partner.cash=50;
    for (let week=1;week<=9;week++) {
      G.week=week; recordRegularWeekCash(team,G.year,week); recordRegularWeekCash(partner,G.year,week);
    }
    G.week=9; globalThis.trade=tradePlayers(team,player,partner,incoming);
    G.week=10;
    globalThis.restructure=applyPlayerRestructure(partner,player);
    for (let week=10;week<=18;week++) { G.week=week; recordRegularWeekCash(partner,G.year,week); }`);
  assert.equal(run("trade.accepted && restructure.accepted"), true);
  assert.equal(run("team.deadCapCurrent"), 5);
  assert.equal(run("player.contract.baseSalary"), 0.6);
  assert.equal(run("getProjectedPlayerCommitment(player)"), 11.5);
  assert.equal(run("team.playerCashPayments.filter(p=>p.playerId===player.id).reduce((n,p)=>n+p.amountDollars,0)"), 5000000);
  assert.equal(run("partner.playerCashPayments.filter(p=>p.playerId===player.id).reduce((n,p)=>n+p.amountDollars,0)"), 5000000);
});

test("negotiated roster and workout bonuses count toward cap and compensatory APY", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`globalThis.team=G.teams[G.userTeamId], globalThis.player=G.teams[0].roster.shift();
    player.pos='LS'; player.ovr=70; player.age=27; player.previousTeamId=0;
    player.compensatoryEligible=true; player.compensatoryEligibleYear=G.year+1;
    G.freeAgents=[player]; team.roster=[]; G.phase='OFFSEASON'; G.offseasonStage='FREE_AGENCY';
    globalThis.offer={years:2,baseSalary:40,signingBonus:4,rosterBonus:3,workoutBonus:1,
      playingTimeBonus:0,milestoneBonus:0};`);
  assert.equal(run("getNegotiationCapPreview(team,offer,player).capHit"), 46);
  assert.equal(run("signFreeAgent(player.id,offer).accepted"), true);
  assert.equal(run("getTeamCapInfo(team).activeCap"), 46);
  assert.equal(run("G.compensatoryTransactions[0].apy"), 46);
  await run("saveWriteQueue");
  await run("loadSaveSlot(1)");
  assert.equal(run("G.teams[G.userTeamId].roster[0].contract.rosterBonus"), 3);
});

test("cutting a guaranteed player does not pay already-paid salary twice", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`globalThis.team = G.teams[G.userTeamId]; globalThis.player = team.roster[0];
    player.squad = 'ACTIVE'; player.contract = {yearsLeft:1,baseSalary:10,proratedBonus:0,guaranteedBaseYears:1};
    team.roster = [player]; team.cash = 50; team.playerCashPayments = [];
    for (let week=1; week<=9; week++) { G.week=week; recordRegularWeekCash(team,G.year,week); }
    G.week=10; cutPlayer(player.id);`);
  assert.equal(run("team.playerCashPayments.find(p => p.category === 'guaranteedBase').amountDollars"), 5000000);
  assert.equal(run("team.playerCashPayments.reduce((n,p) => n+p.amountDollars,0)"), 10000000);
});

test("cutting a non-guaranteed player retains already-paid base on the cap", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`globalThis.team=G.teams[G.userTeamId], globalThis.player=team.roster[0];
    player.squad='ACTIVE'; player.contract={yearsLeft:1,baseSalary:5,proratedBonus:0};
    team.roster=[player]; team.deadCapCurrent=0;
    recordRegularWeekCash(team,G.year,1); G.week=2; cutPlayer(player.id);`);
  assert.equal(run("team.deadCapCurrent"), 0.277778);
  assert.equal(run("getTeamCapInfo(team).totalUsed"), 0.277778);
});

test("cash floor assesses exact shortfalls once and distributes them separately from spending", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`globalThis.team = G.teams[G.userTeamId]; team.roster = team.roster.slice(0, 3);
    team.cash = 20;
    team.cashFloorYears = [2026,2027,2028].map(year => ({
      year,baseCapDollars:100000001,complete:true,paidWeeks:Array.from({length:18},(_,i)=>i+1)
    }));
    team.playerCashPayments = [{year:2026,playerId:team.roster[0].id,category:'baseSalary',amountDollars:260000000}];
    globalThis.rollover = assessCashFloor(team,2028,2.500001);`);
  assert.equal(run("rollover"), 0);
  assert.equal(run("team.cash"), 12.499998);
  assert.equal(run("team.cashFloorPenalties[0].deficitDollars"), 10000003);
  assert.equal(run("team.cashFloorPenalties[0].distributions.reduce((n,p) => n+p.amountDollars,0)"), 10000003);
  assert.equal(run("getCashFloorWindow(team,2028).spentDollars"), 260000000);
  assert.equal(run("assessCashFloor(team,2028,0)"), 0);
  assert.equal(run("team.cashFloorPenalties.length"), 1);
  run("team.cashFloorYears[0].complete = false; team.cashFloorPenalties = []");
  assert.equal(run("assessCashFloor(team,2028,3)"), 3);
  assert.equal(run("team.cashFloorPenalties.length"), 0);
});

test("rollover preserves all unused space to the dollar", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`globalThis.team=G.teams[G.userTeamId]; team.roster=[]; team.deadCapCurrent=0;
    team.rolloverCap=0.123456; G.leagueBaseCap=100; beginContractDecisions();`);
  assert.equal(run("getTeamCapInfo(team).space"), 100.123456);
  assert.equal(run("G.pendingSeasonRollover.rolloverCaps[team.id]"), 100.123456);
});

test("season rollover assesses a complete three-year floor and exposes the tracker", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`globalThis.team = G.teams[G.userTeamId]; G.year = 2028;
    team.cashFloorYears = [2026,2027,2028].map(year => ({
      year,baseCapDollars:100000000,complete:true,paidWeeks:Array.from({length:18},(_,i)=>i+1)
    }));
    team.playerCashPayments = [{year:2026,playerId:team.roster[0].id,category:'baseSalary',amountDollars:269000000}];
    G.pendingSeasonRollover = {revGrowth:1,nextLeagueBaseCap:G.leagueBaseCap,
      rolloverCaps:Object.fromEntries(G.teams.map(t => [t.id,5]))};
    processSeasonRolloverAndCap();`);
  assert.equal(run("team.cashFloorPenalties[0].deficitDollars"), 1000000);
  assert.equal(run("team.rolloverCap"), 4);
  assert.match(run("viewFinances()"), /3-Year Cash Floor/);
  assert.match(run("viewRoster()"), /3-Year Cash Floor/);
  run("processSeasonRolloverAndCap()");
  assert.equal(run("team.cashFloorPenalties.length"), 1);
});

test("CPU free agency adds affordable salary when a complete cash window is behind pace", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`G.year=2027; G.phase='OFFSEASON'; G.offseasonStage='FREE_AGENCY'; G.leagueBaseCap=500;
    globalThis.team=G.teams[0]; team.roster.splice(team.roster.findIndex(p => p.squad==='ACTIVE' && p.pos==='WR'),1);
    team.cashFloorYears=[2026,2027].map(year => ({year,baseCapDollars:100000000,
      complete:true,paidWeeks:Array.from({length:18},(_,i)=>i+1)}));
    team.playerCashPayments=[];
    globalThis.player=genPlayer('WR',false,'starter');
    player.previousTeamId=null; player.freeAgentRights=null;
    G.freeAgents=[player]; globalThis.market=getPlayerMarketAav(player);
    signAiFreeAgents();`);
  assert.equal(run("team.roster.includes(player)"), true);
  assert.ok(run("player.contract.baseSalary") > run("market"));
  assert.ok(run("getTeamCapInfo(team).space") >= 0);
});

test("CPU can replace a weaker player to address its cash floor without exceeding cap", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`G.year=2027; G.phase='OFFSEASON'; G.offseasonStage='FREE_AGENCY'; G.leagueBaseCap=500;
    globalThis.team=G.teams[0], globalThis.old=team.roster[0];
    old.squad='ACTIVE'; old.pos='WR'; old.ovr=60;
    old.contract={yearsLeft:2,baseSalary:1,proratedBonus:0}; team.roster=[old]; team.cash=50;
    team.cashFloorYears=[2026,2027].map(year => ({year,baseCapDollars:100000000,
      complete:true,paidWeeks:Array.from({length:18},(_,i)=>i+1)}));
    team.playerCashPayments=[];
    globalThis.player=genPlayer('WR',false,'starter'); player.ovr=80; player.previousTeamId=null;
    G.freeAgents=[player]; improveCpuCashFloor(team);`);
  assert.equal(run("team.roster.includes(player)"), true);
  assert.equal(run("G.freeAgents.includes(old) && old.compensatoryEligible === false"), true);
  assert.ok(run("getTeamCapInfo(team).space") >= 0);
});

test("restructures update a pending rollover and project the restored base salary", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`globalThis.team = G.teams[G.userTeamId];
    globalThis.player = team.roster[0];
    player.squad = 'ACTIVE';
    player.contract = {yearsLeft: 4, originalYears: 4, baseSalary: 10, proratedBonus: 0};
    team.cash = 50;
    beginContractDecisions();
    globalThis.previousRollover = G.pendingSeasonRollover.rolloverCaps[team.id];
    restructureContract(player.id);`);
  assert.ok(Math.abs(run("G.pendingSeasonRollover.rolloverCaps[team.id] - previousRollover") - 6.6) < 0.00001);
  assert.equal(run("player.contract.baseSalaryAfterRestructure"), 10);
  assert.equal(run("player.contract.bonusProrationSchedule[1]"), 2.2);
  const projected = run("getProjectedTeamCapSpace(team)");
  run("player.contract.baseSalaryAfterRestructure = player.contract.baseSalary");
  assert.ok(Math.abs(run("getProjectedTeamCapSpace(team)") - projected - 8.9) < 0.00001);
});

test("void-year bonus accelerates at expiration and a post-June 1 cut splits it", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`globalThis.team = G.teams[G.userTeamId]; globalThis.player = team.roster[0];
    team.roster = [player]; team.cash = 50; team.deadCapCurrent = 0; team.deadCapNext = 0;
    player.age = 23; player.squad = 'ACTIVE';
    player.contract = {yearsLeft:1,originalYears:1,baseSalary:10.1,proratedBonus:1};
    restructureContract(player.id, 2);`);
  assert.equal(run("getRemainingProratedBonus(player.contract)"), 10);
  assert.equal(run("getCutDeadCap(player).postJuneNow"), 4);
  assert.equal(run("getCutDeadCap(player).postJuneNext"), 6);
  run("beginContractDecisions()");
  const projected = run("getProjectedTeamCapSpace(team)");
  run("player.contract.bonusProrationSchedule[1] = 0");
  assert.equal(run("getProjectedTeamCapSpace(team)") - projected, 3);
  run("player.contract.bonusProrationSchedule[1] = 3; processSeasonRolloverAndCap()");
  assert.equal(run("team.deadCapCurrent"), 6);
  assert.equal(run("team.roster.includes(player)"), false);
  assert.equal(run("G.freeAgents.includes(player)"), true);
});

test("pre-void extensions carry existing proration into active contract years", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`globalThis.team = G.teams[G.userTeamId]; globalThis.player = team.roster[0];
    team.roster = [player]; team.cash = 50; team.deadCapCurrent = 0; team.deadCapNext = 0;
    player.age = 23; player.squad = 'ACTIVE';
    player.contract = {yearsLeft:1,originalYears:1,baseSalary:10.1,proratedBonus:1};
    restructureContract(player.id, 2);
    beginContractDecisions();
    globalThis.offer = {years:1,baseSalary:5000,signingBonus:0,playingTimeBonus:0,milestoneBonus:0};`);
  assert.match(run("evaluateFreeAgentOffer(player, team, offer).reason"), /remaining bonus years/);
  run("offer.years = 2");
  assert.equal(run("signFreeAgent(player.id, offer).accepted"), true);
  assert.equal(run("player.pendingContract.bonusProrationSchedule[0]"), 3);
  assert.equal(run("player.pendingContract.bonusProrationSchedule[1]"), 3);
  run("processSeasonRolloverAndCap()");
  assert.equal(run("team.deadCapCurrent"), 0);
  assert.equal(run("player.contract.yearsLeft"), 2);
  assert.equal(run("player.contract.voidYears"), 0);
  assert.equal(run("getRemainingProratedBonus(player.contract)"), 6);
});

test("post-June 1 cuts include void-year proration in next year's dead cap", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`globalThis.team = G.teams[G.userTeamId]; globalThis.player = team.roster[0];
    team.cash = 50; team.deadCapCurrent = 0; team.deadCapNext = 0;
    player.squad = 'ACTIVE';
    player.contract = {yearsLeft:1,originalYears:1,baseSalary:10.1,proratedBonus:1};
    restructureContract(player.id, 2);`);
  assert.equal(run("cutPlayer(player.id, true)"), true);
  assert.equal(run("team.deadCapCurrent"), 4);
  assert.equal(run("team.deadCapNext"), 6);
  assert.equal(run("getPostJune1CutsRemaining(team)"), 1);
});

test("early extensions preserve old proration and can add void years", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`globalThis.team = G.teams[G.userTeamId]; globalThis.player = team.roster[0];
    team.roster = [player]; team.cash = 50;
    player.age = 23; player.squad = 'ACTIVE';
    player.contract = {yearsLeft:3,originalYears:3,baseSalary:10.1,proratedBonus:0};
    restructureContract(player.id, 2);
    beginContractDecisions();
    globalThis.offer = {years:4,baseSalary:5000,signingBonus:5,playingTimeBonus:0,milestoneBonus:0,voidYears:1};`);
  assert.equal(run("signFreeAgent(player.id, offer).accepted"), true);
  assert.equal(run("player.pendingContract.voidYears"), 1);
  assert.equal(run("player.pendingContract.proratedBonus"), 2.8);
  assert.equal(run("getRemainingProratedBonus(player.pendingContract)"), 12.2);
  assert.equal(run("team.playerCashPayments.find(p => p.category === 'signingBonus').amountDollars"), 5000000);
  run("processSeasonRolloverAndCap()");
  assert.equal(run("player.contract.yearsLeft"), 4);
  assert.equal(run("getRemainingProratedBonus(player.contract)"), 12.2);
});

test("rolling guarantees vest a year ahead and are paid and charged on a cut", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`globalThis.team = G.teams[G.userTeamId]; globalThis.player = team.roster[0];
    team.roster = [player]; team.cash = 50; team.deadCapCurrent = 0; team.deadCapNext = 0;
    player.age = 23; player.squad = 'ACTIVE';
    player.contract = {yearsLeft:4,originalYears:4,baseSalary:5,proratedBonus:1,
      rollingGuarantee:true,guaranteedBaseYears:2};`);
  assert.equal(run("getCutDeadCap(player).totalAccel"), 14);
  assert.equal(run("getCutDeadCap(player).postJuneNow"), 11);
  assert.equal(run("getCutDeadCap(player).postJuneNext"), 3);
  run("beginContractDecisions(); processSeasonRolloverAndCap()");
  assert.equal(run("player.contract.yearsLeft"), 3);
  assert.equal(run("player.contract.guaranteedBaseYears"), 2);
  const cash = run("team.cash");
  assert.equal(run("cutPlayer(player.id, true)"), true);
  assert.equal(run("team.cash"), cash);
  assert.equal(run("team.playerCashPayments.find(p => p.category === 'guaranteedBase').amountDollars"), 10000000);
  assert.equal(run("team.deadCapCurrent"), 11);
  assert.equal(run("team.deadCapNext"), 2);
});

test("rolling guarantees require multiple years and cannot be stripped by extension", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`globalThis.team = G.teams[G.userTeamId]; globalThis.player = team.roster[0];
    team.roster = [player]; team.cash = 50; player.age = 23; player.squad = 'ACTIVE';
    player.contract = {yearsLeft:2,originalYears:2,baseSalary:5,proratedBonus:1,
      rollingGuarantee:true,guaranteedBaseYears:2};
    beginContractDecisions();
    globalThis.offer = {years:1,baseSalary:5000,signingBonus:0,playingTimeBonus:0,milestoneBonus:0,rollingGuarantee:true};`);
  assert.match(run("evaluateFreeAgentOffer(player, team, offer).reason"), /multi-year/);
  run("offer.years = 2; offer.baseSalary = 4");
  assert.match(run("evaluateFreeAgentOffer(player, team, offer).reason"), /vested future/);
  run("offer.baseSalary = 5000");
  assert.equal(run("signFreeAgent(player.id, offer).accepted"), true);
  assert.equal(run("player.pendingContract.guaranteedBaseYears"), 2);
  assert.equal(run("player.pendingContract.rollingGuarantee"), true);
  run("delete player.pendingContract; offer.rollingGuarantee = false");
  assert.equal(run("signFreeAgent(player.id, offer).accepted"), true);
  assert.equal(run("player.pendingContract.guaranteedBaseYears"), 1);
});

test("early extensions preserve existing rookie guaranteed base salary", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`globalThis.team = G.teams[G.userTeamId]; globalThis.player = team.roster[0];
    team.roster = [player]; team.cash = 50; player.age = 23; player.squad = 'ACTIVE';
    player.contract = {yearsLeft:3,originalYears:4,baseSalary:5,proratedBonus:1,
      guaranteedAmount:18,guaranteePercentage:1};
    beginContractDecisions();
    globalThis.offer = {years:2,baseSalary:4,signingBonus:0,playingTimeBonus:0,milestoneBonus:0};`);
  assert.match(run("evaluateFreeAgentOffer(player, team, offer).reason"), /vested future/);
  run("offer.baseSalary = 5000");
  assert.equal(run("signFreeAgent(player.id, offer).accepted"), true);
  assert.equal(run("player.pendingContract.guaranteedBaseSchedule[0]"), 5);
  assert.equal(run("player.pendingContract.guaranteedBaseSchedule[1]"), 5);
  run("processSeasonRolloverAndCap()");
  assert.equal(run("getCutDeadCap(player).totalAccel"), 12);
});

test("accrued seasons classify expiring players and include injured active roster time", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`globalThis.player = G.teams[G.userTeamId].roster[0];
    player.accruedSeasons = 2; player.squad = 'ACTIVE';
    player.injury = {type:'Injury',weeksRemaining:50,severity:'Major',playingThrough:false};
    player.suspensionGames = 0; player.hiddenTraits = [];
    for (let week = 0; week < 6; week++) {
      simSingleGame({homeId:G.userTeamId,awayId:0,countsForStandings:true}, false);
    }`);
  assert.equal(run("player.stats.games"), 0);
  assert.equal(run("player.accruedSeasonGames"), 6);
  assert.equal(run("getFreeAgentClassification(player)"), "ERFA");
  run("recordAccruedSeason(player, G.year); recordAccruedSeason(player, G.year)");
  assert.equal(run("player.accruedSeasons"), 3);
  assert.equal(run("getFreeAgentClassification(player)"), "RFA");
  run("player.accruedSeasonGamesYear = G.year + 1; player.accruedSeasonGames = 6; recordAccruedSeason(player, G.year + 1)");
  assert.equal(run("getFreeAgentClassification(player)"), "UFA");
});

test("exclusive-rights tenders retain eligible players and tags are limited to one", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`globalThis.team = G.teams[G.userTeamId];
    globalThis.players = team.roster.slice(0, 3);
    players.forEach(p => { p.squad = 'ACTIVE'; p.contract.yearsLeft = 1; });
    players[0].accruedSeasons = 2; players[1].accruedSeasons = 4;
    players[2].accruedSeasons = 4;
    beginContractDecisions();`);
  assert.equal(run("applyUserFreeAgentRights(players[0].id, 'ERFA')"), true);
  assert.equal(run("players[0].pendingContract.baseSalary"), 0.9);
  const priorCap = run("players[1].contract.baseSalary + players[1].contract.proratedBonus");
  assert.equal(run("applyUserFreeAgentRights(players[1].id, 'FRANCHISE')"), true);
  assert.ok(run("players[1].freeAgentRights.salary") >= Math.round(priorCap * 1.2 * 10) / 10);
  assert.throws(() => run("applyUserFreeAgentRights(players[2].id, 'TRANSITION')"), /already used/);
  run("G.phase = 'OFFSEASON'; G.offseasonStage = 'FREE_AGENCY'; processSeasonRolloverAndCap()");
  assert.equal(run("team.roster.includes(players[0])"), true);
  assert.equal(run("G.freeAgents.includes(players[0])"), false);
  assert.equal(run("G.freeAgents.includes(players[1])"), true);
});

test("RFA offer sheets transfer the specified pick only when declined and survive save/load", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`globalThis.original = G.teams[G.userTeamId], globalThis.signing = G.teams[0];
    globalThis.player = original.roster.splice(0, 1)[0];
    signing.roster.splice(signing.roster.findIndex(p => p.squad === 'ACTIVE'), 1);
    player.squad = 'ACTIVE'; player.pos = 'WR'; player.age = 34; player.ovr = 60;
    player.freeAgentRights = {teamId:original.id,year:G.year+1,type:'SECOND',salary:4,
      compensationRound:2,compensationPicks:1};
    G.freeAgents.push(player); G.phase = 'OFFSEASON'; G.offseasonStage = 'FREE_AGENCY';
    globalThis.offer = {years:1,baseSalary:3000,signingBonus:0,playingTimeBonus:0,milestoneBonus:0};
    globalThis.response = submitProtectedOffer(signing, player, offer, 3000);`);
  assert.equal(run("response.accepted"), true);
  assert.equal(run("G.offerSheets[0].status"), "PENDING");
  assert.equal(run("G.offerSheets[0].compensation[0].round"), 2);
  assert.equal(run("getTeamCapInfo(original).rightsCap"), 4);
  assert.equal(run("getTeamCapInfo(signing).offerSheetCap"), 3000);
  assert.throws(() => run("advanceOffseasonStage()"), /Resolve all pending offer sheets/);
  await run("saveWriteQueue");
  await run("loadSaveSlot(1)");
  run("original = G.teams[G.userTeamId]; signing = G.teams[0]; player = G.freeAgents.find(p => p.freeAgentRights && p.freeAgentRights.teamId === original.id)");
  assert.equal(run("resolveUserOfferSheet(G.offerSheets[0].id, false)"), true);
  assert.equal(run("G.offerSheets[0].status"), "DECLINED");
  assert.equal(run("signing.roster.includes(player)"), true);
  assert.equal(run("getTeamCapInfo(original).rightsCap"), 0);
  assert.equal(run("getTeamCapInfo(signing).offerSheetCap"), 0);
  assert.equal(run("getSavedDraftPickOwnership(G.year + 1).get('2:0').currentTeamId"), run("original.id"));
  assert.throws(() => run("resolveUserOfferSheet(G.offerSheets[0].id, false)"), /no longer pending/);
});

test("matching an offer sheet retains the player without transferring a pick", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`globalThis.original = G.teams[G.userTeamId], globalThis.signing = G.teams[0];
    globalThis.player = original.roster.splice(0, 1)[0];
    signing.roster.splice(signing.roster.findIndex(p => p.squad === 'ACTIVE'), 1);
    player.squad = 'ACTIVE'; player.pos = 'WR'; player.age = 34; player.ovr = 60;
    player.freeAgentRights = {teamId:original.id,year:G.year+1,type:'FIRST',salary:6,
      compensationRound:1,compensationPicks:1};
    G.freeAgents.push(player); G.phase = 'OFFSEASON'; G.offseasonStage = 'FREE_AGENCY';
    globalThis.offer = {years:1,baseSalary:3000,signingBonus:0,rosterBonus:2,workoutBonus:1,playingTimeBonus:0,milestoneBonus:0};
    submitProtectedOffer(signing, player, offer, 3000);`);
  assert.equal(run("getTeamCapInfo(signing).offerSheetCap"), 3003);
  assert.equal(run("resolveUserOfferSheet(G.offerSheets[0].id, true)"), true);
  assert.equal(run("G.offerSheets[0].status"), "MATCHED");
  assert.equal(run("original.roster.includes(player)"), true);
  assert.equal(run("player.contract.rosterBonus + player.contract.workoutBonus"), 3);
  assert.equal(run("getSavedDraftPickOwnership(G.year + 1).get('1:0').currentTeamId"), 0);
});

test("tendered players reserve active roster spots during free agency", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`globalThis.team = G.teams[G.userTeamId];
    globalThis.player = team.roster.splice(team.roster.findIndex(p => p.squad === 'ACTIVE'), 1)[0];
    globalThis.practice = team.roster.find(p => p.squad === 'PS');
    player.freeAgentRights = {teamId:team.id,year:G.year+1,type:'ROFR',salary:3,
      compensationRound:0,compensationPicks:0};
    G.freeAgents.push(player); G.phase = 'OFFSEASON'; G.offseasonStage = 'FREE_AGENCY';`);
  assert.throws(() => run("toggleSquad(practice.id)"), /reserved slots are full/);
  assert.equal(run("practice.squad"), "PS");
});

test("non-exclusive tag compensation transfers two firsts and rejects missing picks", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`globalThis.original = G.teams[G.userTeamId], globalThis.signing = G.teams[0];
    globalThis.player = original.roster.splice(0, 1)[0];
    signing.roster.splice(signing.roster.findIndex(p => p.squad === 'ACTIVE'), 1);
    player.squad = 'ACTIVE'; player.pos = 'WR'; player.age = 34; player.ovr = 60;
    player.freeAgentRights = {teamId:original.id,year:G.year+1,type:'FRANCHISE',salary:6,
      compensationRound:1,compensationPicks:2};
    G.freeAgents.push(player); G.phase = 'OFFSEASON'; G.offseasonStage = 'FREE_AGENCY';
    globalThis.offer = {years:1,baseSalary:3000,signingBonus:0,playingTimeBonus:0,milestoneBonus:0};
    globalThis.first = signing.draftPicks.find(p => p.year === G.year+1 && p.round === 1);
    signing.draftPicks.splice(signing.draftPicks.indexOf(first), 1);
    first.currentTeamId = 1; first.teamId = 1; G.teams[1].draftPicks.push(first);`);
  assert.match(run("submitProtectedOffer(signing, player, offer, 3000).reason"), /compensation is unavailable/);
  assert.equal(run("(G.offerSheets || []).length"), 0);
  assert.ok(run("G.teams.every(t => t.draftPicks.filter(p => p.year === G.year+2).length === 7)"));
  run(`G.teams[1].draftPicks.splice(G.teams[1].draftPicks.indexOf(first), 1);
    first.currentTeamId = signing.id; first.teamId = signing.id; signing.draftPicks.push(first);`);
  assert.equal(run("submitProtectedOffer(signing, player, offer, 3000).accepted"), true);
  assert.equal(run("G.offerSheets[0].compensation.length"), 2);
  assert.equal(run("resolveUserOfferSheet(G.offerSheets[0].id, false)"), true);
  assert.equal(run("getSavedDraftPickOwnership(G.year+1).get('1:0').currentTeamId"), run("original.id"));
  assert.equal(run("getSavedDraftPickOwnership(G.year+2).get('1:0').currentTeamId"), run("original.id"));
});

test("an original-round tender on an undrafted player has no compensation", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`globalThis.team = G.teams[G.userTeamId]; globalThis.player = team.roster[0];
    player.squad = 'ACTIVE'; player.contract.yearsLeft = 1;
    player.accruedSeasons = 3; delete player.draftRound;
    beginContractDecisions();`);
  assert.equal(run("applyUserFreeAgentRights(player.id, 'ORIGINAL')"), true);
  assert.equal(run("player.freeAgentRights.compensationPicks"), 0);
});

test("user offer sheets to CPU rights holders resolve without qualifying for comp picks", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`globalThis.original = G.teams[0], globalThis.signing = G.teams[G.userTeamId];
    globalThis.player = original.roster.splice(0, 1)[0];
    signing.roster.splice(signing.roster.findIndex(p => p.squad === 'ACTIVE'), 1);
    player.squad = 'ACTIVE'; player.pos = 'WR'; player.age = 34; player.ovr = 70;
    player.previousTeamId = original.id;
    player.freeAgentRights = {teamId:original.id,year:G.year+1,type:'ROFR',salary:3,
      compensationRound:0,compensationPicks:0};
    G.freeAgents.push(player); G.phase = 'OFFSEASON'; G.offseasonStage = 'FREE_AGENCY';
    globalThis.offer = {years:1,baseSalary:3000,signingBonus:0,playingTimeBonus:0,milestoneBonus:0};`);
  assert.equal(run("signFreeAgent(player.id, offer).accepted"), true);
  assert.equal(run("G.offerSheets[0].status"), "DECLINED");
  assert.equal(run("G.offerSheets[0].compensation.length"), 0);
  assert.equal(run("signing.roster.includes(player)"), true);
  assert.equal(run("player.compensatoryEligible"), false);
  assert.equal(run("getCompensatoryPickAwards(G.year+1).some(award => award.teamId === original.id)"), false);
});

test("third consecutive franchise tags use 144 percent and reserve next-year cap", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`globalThis.team = G.teams[G.userTeamId]; globalThis.player = team.roster[0];
    G.teams.forEach(t => { t.roster = []; }); team.roster = [player];
    player.age = 23; player.squad = 'ACTIVE'; player.contract = {yearsLeft:1,baseSalary:10,proratedBonus:0};
    player.accruedSeasons = 5; player.lastTagYear = G.year; player.consecutiveTagCount = 2;
    G.phase = 'CONTRACT_DECISIONS'; G.pendingContractDecisions = [player.id];`);
  assert.equal(run("getRightsSalary(player, 'FRANCHISE')"), 14.4);
  assert.equal(run("applyUserFreeAgentRights(player.id, 'FRANCHISE')"), true);
  assert.equal(run("player.consecutiveTagCount"), 3);
  run("G.phase = 'OFFSEASON'; G.offseasonStage = 'FREE_AGENCY'; processSeasonRolloverAndCap()");
  assert.equal(run("getTeamCapInfo(team).activeCap"), 14.4);
  assert.equal(run("finalizeUnsignedRights()"), true);
  assert.equal(run("team.roster.includes(player)"), true);
  assert.equal(run("player.contract.guaranteedBaseYears"), 1);
  assert.equal(run("getTeamCapInfo(team).activeCap"), 14.4);
});

test("post-June 1 designations split bonus, persist, and reset once at rollover", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`globalThis.team = G.teams[G.userTeamId];
    delete team.postJune1CutsRemaining;
    team.deadCapCurrent = 0; team.deadCapNext = 0;
    team.roster.slice(0, 4).forEach(p => {
      p.squad = 'ACTIVE';
      p.contract = {yearsLeft: 3, originalYears: 3, baseSalary: 5, proratedBonus: 2};
    });
    globalThis.ids = team.roster.slice(0, 4).map(p => p.id);`);
  assert.equal(run("getPostJune1CutsRemaining(team)"), 2);
  assert.equal(run("cutPlayer(ids[0], true)"), true);
  assert.equal(run("team.deadCapCurrent"), 2);
  assert.equal(run("team.deadCapNext"), 4);
  assert.equal(run("getPostJune1CutsRemaining(team)"), 1);
  assert.equal(run("cutPlayer(ids[1], true)"), true);
  assert.throws(() => run("cutPlayer(ids[2], true)"), /already used both/);
  assert.equal(run("team.roster.some(p => p.id === ids[2])"), true);
  assert.equal(run("team.deadCapCurrent"), 4);
  assert.equal(run("team.deadCapNext"), 8);
  assert.equal(run("cutPlayer(ids[2], false)"), true);
  assert.equal(run("team.deadCapCurrent"), 10);
  assert.equal(run("getPostJune1CutsRemaining(team)"), 0);
  await run("saveWriteQueue");
  await run("loadSaveSlot(1)");
  run("team = G.teams[G.userTeamId]");
  assert.equal(run("getPostJune1CutsRemaining(team)"), 0);
  run("beginContractDecisions(); processSeasonRolloverAndCap()");
  assert.equal(run("getPostJune1CutsRemaining(team)"), 2);
  run("team.postJune1CutsRemaining = 1; processSeasonRolloverAndCap()");
  assert.equal(run("getPostJune1CutsRemaining(team)"), 1);
});

test("player trades accelerate bonuses, share the designation limit, and validate both caps", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`globalThis.team=G.teams[G.userTeamId]; globalThis.partner=G.teams[0];
    globalThis.outgoing=team.roster[0], globalThis.incoming=partner.roster[0];
    for (const p of [outgoing,incoming]) { p.squad='ACTIVE'; p.ovr=85; p.pot=85; p.age=25; }
    outgoing.contract={yearsLeft:4,baseSalary:10,proratedBonus:1,bonusProrationSchedule:[1,1,1,1]};
    incoming.contract={yearsLeft:3,baseSalary:10,proratedBonus:2,bonusProrationSchedule:[2,2,2],guaranteedAmount:12};
    team.roster=[outgoing]; partner.roster=[incoming]; team.deadCapCurrent=team.deadCapNext=0;
    partner.deadCapCurrent=partner.deadCapNext=0; G.leagueBaseCap=100;
    globalThis.result=tradePlayers(team,outgoing,partner,incoming,true);`);
  assert.equal(run("result.accepted"), true);
  assert.equal(run("team.deadCapCurrent"), 1);
  assert.equal(run("team.deadCapNext"), 3);
  assert.equal(run("partner.deadCapCurrent"), 6);
  assert.equal(run("team.postJune1CutsRemaining"), 1);
  assert.equal(run("incoming.contract.proratedBonus"), 0);
  assert.equal(run("incoming.contract.guaranteedAmount"), 6);
  assert.equal(run("tradePlayers(team,outgoing,partner,incoming,true).accepted"), false);
  run("team.postJune1CutsRemaining=0");
  assert.equal(run("tradePlayers(team,incoming,partner,outgoing,true).accepted"), false);
  run("G.leagueBaseCap=1; team.rolloverCap=partner.rolloverCap=0");
  assert.equal(run("tradePlayers(team,incoming,partner,outgoing,false).accepted"), false);
  assert.equal(run("G.playerTradeHistory.length"), 1);
});

test("standard player trades accelerate all bonuses and reject inadequate offers", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`globalThis.team=G.teams[G.userTeamId], globalThis.partner=G.teams[0];
    globalThis.outgoing=team.roster[0], globalThis.incoming=partner.roster[0];
    for (const p of [outgoing,incoming]) { p.squad='ACTIVE'; p.ovr=85; p.pot=85; p.age=25; }
    outgoing.ovr=45; outgoing.pot=45;
    outgoing.contract={yearsLeft:3,baseSalary:5,proratedBonus:1};
    incoming.contract={yearsLeft:3,baseSalary:5,proratedBonus:2};
    team.roster=[outgoing]; partner.roster=[incoming]; team.deadCapCurrent=team.deadCapNext=0;
    partner.deadCapCurrent=partner.deadCapNext=0; G.leagueBaseCap=100;`);
  assert.equal(run("tradePlayers(team,outgoing,partner,incoming).accepted"), false);
  assert.equal(run("team.roster[0] === outgoing"), true);
  run("outgoing.ovr=85; outgoing.pot=85");
  assert.equal(run("tradePlayers(team,outgoing,partner,incoming).accepted"), true);
  assert.equal(run("team.deadCapCurrent"), 3);
  assert.equal(run("team.deadCapNext"), 0);
  assert.equal(run("partner.deadCapCurrent"), 6);
  assert.equal(run("getPostJune1CutsRemaining(team)"), 2);
  await run("saveGame()");
  await run("loadSaveSlot(1)");
  assert.equal(run("G.playerTradeHistory.length"), 1);
});

test("multi-asset player trades transfer picks and reject reserved or invalid picks", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`globalThis.team=G.teams[G.userTeamId], globalThis.partner=G.teams[0];
    globalThis.outgoing=team.roster[0], globalThis.incoming=partner.roster[0];
    for (const p of [outgoing,incoming]) {
      p.squad='ACTIVE'; p.ovr=85; p.pot=85; p.age=25;
      p.contract={yearsLeft:2,baseSalary:5,proratedBonus:0};
    }
    team.roster=[outgoing]; partner.roster=[incoming]; G.leagueBaseCap=100;
    globalThis.offered=team.draftPicks.find(p => p.round===1);
    globalThis.requested={year:offered.year,round:3,pick:33,isCompensatory:true,
      originalTeamId:partner.id,currentTeamId:partner.id,teamId:partner.id};
    partner.draftPicks.push(requested);
    G.draftPicks=[{...offered,playerId:null},{...requested,playerId:null}];
    G.offerSheets=[{id:'reserved',status:'PENDING',signingTeamId:team.id,
      compensation:[{year:offered.year,round:offered.round,originalTeamId:offered.originalTeamId}]}];`);
  assert.equal(run("tradePlayers(team,outgoing,partner,incoming,false,offered,requested).accepted"), false);
  run("G.offerSheets=[]");
  assert.equal(run("tradePlayers(team,outgoing,partner,incoming,false,{...offered},requested).accepted"), false);
  assert.equal(run("tradePlayers(team,outgoing,partner,incoming,false,offered,requested).accepted"), true);
  assert.equal(run("partner.draftPicks.includes(offered) && team.draftPicks.includes(requested)"), true);
  assert.equal(run("G.draftPicks.find(p => p.round===1).currentTeamId"), 0);
  assert.equal(run("G.draftPicks.find(p => p.isCompensatory).currentTeamId"), run("team.id"));
  await run("saveGame()");
  await run("loadSaveSlot(1)");
  assert.equal(run("G.playerTradeHistory[0].outgoingPick !== null"), true);
});

test("contract, trade and almanac screens retain fictional league identities", async () => {
  const context = await createGame();
  const data = JSON.parse(JSON.stringify(vm.runInContext(`(() => {
    G.teams.forEach(team => team.roster.forEach(player => { player.stats.games = 1; player.stats.snaps = 50; }));
    finalizeRegularSeasonHonors();
    G.playoffs = {rounds:[[{homeId:0,awayId:16,homeScore:21,awayScore:14,winnerId:0,round:"LEAGUE"}]],championId:0};
    G.phase = "POSTSEASON"; finalizeChampionshipHistory();
    return {
    teams:G.teams.map(team => ({city:team.city,name:team.name})),
    players:G.teams.flatMap(team => team.roster.map(player => player.name)),
    first:FIRST_NAMES,last:LAST_NAMES, roster:viewRoster(), finances:viewFinances(),
    history:G.leagueHistory.seasons[0], almanac:viewAlmanac()
    };
  })()`, context)));
  const prohibitedCities = new Set(["Arizona","Atlanta","Baltimore","Buffalo","Carolina","Chicago",
    "Cincinnati","Cleveland","Dallas","Denver","Detroit","Green Bay","Houston","Indianapolis",
    "Jacksonville","Kansas City","Las Vegas","Los Angeles","Miami","Minnesota","New England",
    "New Orleans","New York","Philadelphia","Pittsburgh","San Francisco","Seattle","Tampa Bay",
    "Tennessee","Washington"]);
  const prohibitedNames = new Set(["Cardinals","Falcons","Ravens","Bills","Panthers","Bears",
    "Bengals","Browns","Cowboys","Broncos","Lions","Packers","Texans","Colts","Jaguars",
    "Chiefs","Raiders","Chargers","Rams","Dolphins","Vikings","Patriots","Saints","Giants",
    "Jets","Eagles","Steelers","49ers","Seahawks","Buccaneers","Titans","Commanders"]);
  assert.ok(data.teams.every(team => !prohibitedCities.has(team.city) && !prohibitedNames.has(team.name)));
  assert.ok(data.players.every(name => {
    const [first, last] = name.split(" ");
    return data.first.includes(first) && data.last.includes(last);
  }));
  assert.match(data.roster, /3-Year Cash Floor/);
  assert.match(data.finances, /3-Year Cash Floor/);
  const facts = Object.values(data.history.awards).filter(Boolean)
    .concat(data.history.allLeague.first, data.history.allLeague.second,
      data.history.allStars.Federal, data.history.allStars.Continental);
  assert.ok(facts.every(fact => {
    const [first, last] = fact.name.split(" ");
    return data.first.includes(first) && data.last.includes(last);
  }));
  assert.ok(data.almanac.includes(data.history.championName));
});

test("progression caps ratings, delays elite decline, and prevents age cliffs", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  const result = run(`(() => {
    const team = G.teams[0];
    const make = (age, ovr, pot) => {
      const p = genPlayer('RB');
      Object.assign(p, {age, ovr, pot, motivationArchetype:'Perennial Pro', stats:createEmptyPlayerStats()});
      p.stats.games = 17;
      return p;
    };
    const elite = make(29, 95, 99), standard = make(29, 90, 99), ceiling = make(24, 99, 99);
    const veteran = make(37, 99, 99);
    team.roster = [elite, standard, ceiling, veteran]; team.wins = 9; team.losses = 8;
    runPlayerProgression(elite, team, G.year, new Set(), () => 0.99);
    runPlayerProgression(standard, team, G.year, new Set(), () => 0.99);
    runPlayerProgression(ceiling, team, G.year, new Set(), () => 0.99);
    runPlayerProgression(veteran, team, G.year, new Set(), () => 0.99);
    return { elite:elite.ovr, eliteSpeed:elite.speed, standard:standard.ovr,
      standardSpeed:standard.speed, ceiling:ceiling.ovr, veteran:veteran.ovr, shield:elite.eliteLongevityShield };
  })()`);
  assert.equal(result.shield, true);
  assert.equal(result.eliteSpeed, 95);
  assert.ok(result.standardSpeed < 90);
  assert.ok(result.standard >= 87);
  assert.equal(result.ceiling, 99);
  assert.ok(result.veteran >= 96);
});

test("contract focus, payday slump, and rebound remain temporary and bounded", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  const result = run(`(() => {
    const team = G.teams[0], p = genPlayer('QB');
    Object.assign(p, {age:29, ovr:80, pot:90, motivationArchetype:'Contract-Year Climber'});
    team.roster = [p]; team.wins = 9; team.losses = 8; p.stats.games = 17;
    p.contract.yearsLeft = 1;
    runPlayerProgression(p, team, 2026, new Set(), () => 0);
    const surge = p.effectiveOVRModifier, base = p.ovr;
    p.contract.yearsLeft = 4; p.pendingTopExtension = true;
    runPlayerProgression(p, team, 2027, new Set(), () => 0);
    const slump = p.effectiveOVRModifier, afterSlump = p.ovr;
    runPlayerProgression(p, team, 2028, new Set(), () => 0);
    return {surge, slump, rebound:p.effectiveOVRModifier, base, afterSlump, final:p.ovr, effective:getEffectiveOvr(p)};
  })()`);
  assert.equal(result.surge, 2);
  assert.equal(result.slump, -3);
  assert.equal(result.rebound, 3);
  assert.equal(result.afterSlump, result.base);
  assert.equal(result.final, result.base);
  assert.ok(result.effective <= 90);
});

test("rebound probabilities and coach discipline respect their thresholds", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  const result = run(`(() => {
    const team = G.teams[0];
    const player = archetype => {
      const p = genPlayer('QB');
      Object.assign(p, {age:31, ovr:80, pot:99, motivationArchetype:archetype});
      team.roster = [p]; return p;
    };
    const check = (archetype, roll) => {
      const p = player(archetype);
      if (archetype === 'Resilient Veteran') p.previousSeasonOvrDrop = 3;
      else p.postPaydaySeason = 2026;
      runPlayerProgression(p, team, 2026, new Set(), () => roll);
      return p.effectiveOVRModifier;
    };
    const resilientHit = check('Resilient Veteran', 0.59);
    const resilientMiss = check('Resilient Veteran', 0.60);
    const paydayHit = check('Contract-Year Climber', 0.64);
    const paydayMiss = check('Contract-Year Climber', 0.65);
    const coast = strict => {
      const p = player('Complacent');
      team.staff.hc.rating = strict ? 85 : 84;
      p.pendingHighGuarantee = true;
      runPlayerProgression(p, team, 2026, new Set(), () => 0);
      return p.ovr;
    };
    return {resilientHit, resilientMiss, paydayHit, paydayMiss, strict:coast(true), lax:coast(false)};
  })()`);
  assert.ok(result.resilientHit >= 2 && result.resilientHit <= 4);
  assert.equal(result.resilientMiss, 0);
  assert.ok(result.paydayHit >= 3 && result.paydayHit <= 4);
  assert.equal(result.paydayMiss, 0);
  assert.equal(result.strict, 80);
  assert.equal(result.lax, 78);
});

test("mentor growth, injury risk, trait caps, and retirement are deterministic", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  const result = run(`(() => {
    const team = G.teams[0], p = genPlayer('WR');
    Object.assign(p, {age:23, ovr:70, pot:95, motivationArchetype:'Perennial Pro'});
    p.stats.games = 17; team.wins = 9; team.losses = 8;
    const other = JSON.parse(JSON.stringify(p));
    const mentor = genPlayer('WR'); mentor.traits = ['Mentor'];
    team.roster = [p, mentor];
    runPlayerProgression(p, team, 2026, new Set(), () => 0.99, true);
    team.roster = [other];
    runPlayerProgression(other, team, 2026, new Set(), () => 0.99, false);
    const veteran = genPlayer('RB');
    Object.assign(veteran, {age:34, ovr:60, pot:80, motivationArchetype:'Perennial Pro',
      traits:['One','Two','Three','Four'], injury:{type:'ACL', weeksRemaining:0}});
    team.roster = [veteran];
    const entry = runPlayerProgression(veteran, team, 2026, new Set(), () => 0);
    return {mentored:p.technique, ordinary:other.technique, retired:entry.retired,
      injury:entry.tags.includes('Major Injury Recovery'), traits:veteran.traits.length, speed:veteran.speed};
  })()`);
  assert.ok(result.mentored > result.ordinary);
  assert.equal(result.retired, true);
  assert.equal(result.injury, true);
  assert.equal(result.traits, 4);
  assert.ok(result.speed <= 56);
});

test("rollover persists its report and does not apply progression twice", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`globalThis.player = G.teams[G.userTeamId].roster[0];
    player.age = 23; player.ovr = 70; player.pot = 90; player.stats.games = 17;
    player.contract.yearsLeft = 4;
    G.teams[G.userTeamId].wins = 9; G.teams[G.userTeamId].losses = 8;
    beginContractDecisions(); advanceOffseasonStage();`);
  const id = run("player.id");
  const before = run("JSON.stringify(G.progressionReport)");
  await run("saveWriteQueue");
  await run("loadSaveSlot(1)");
  assert.equal(run("JSON.stringify(G.progressionReport)"), before);
  assert.ok(run(`G.progressionReport.players.some(entry => entry.playerId === '${id}')`));
  assert.match(run("viewHub()"), /Offseason Progression/);
  run("openProgressionReport('retirements')");
  assert.match(run("document.getElementById('modalContent').innerHTML"), /League Retirements/);
  const attributes = run(`JSON.stringify(PROGRESSION_ATTRIBUTES.map(key => G.teams.flatMap(t => t.roster).find(p => p.id === '${id}')[key]))`);
  run("processSeasonRolloverAndCap()");
  assert.equal(run("JSON.stringify(G.progressionReport)"), before);
  assert.equal(run(`JSON.stringify(PROGRESSION_ATTRIBUTES.map(key => G.teams.flatMap(t => t.roster).find(p => p.id === '${id}')[key]))`), attributes);
});

test("playing-time proxy, injury history, and positional extension threshold use actual data", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  const result = run(`(() => {
    const team = G.teams[0], player = genPlayer('QB'), reserve = genPlayer('QB');
    player.ovr = 90; reserve.ovr = 60; player.stats.games = reserve.stats.games = 17;
    team.roster = [player, reserve]; team.wins = 9; team.losses = 8;
    const starterShare = getProgressionPlayingTime(player, team);
    const reserveShare = getProgressionPlayingTime(reserve, team);
    const isTop = isTopTenExtension(player, {baseSalary:1000, proratedBonus:0});
    const notTop = isTopTenExtension(player, {baseSalary:0, proratedBonus:0});
    player.injuryGamesMissed = 6; player.age = 25; player.pot = 99;
    runPlayerProgression(player, team, 2026, new Set(), () => 0.99);
    player.injuryGamesMissed = 6;
    runPlayerProgression(player, team, 2027, new Set(), () => 0.99);
    return {starterShare, reserveShare, isTop, notTop, prone:player.traits.includes('Injury Prone')};
  })()`);
  assert.equal(result.starterShare, 1);
  assert.equal(result.reserveShare, 0.45);
  assert.equal(result.isTop, true);
  assert.equal(result.notTop, false);
  assert.equal(result.prone, true);
});

test("initializes and persists a default GM profile without a creation modal", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  assert.equal(run("G.gmProfile.name"), "Alden Vale");
  assert.equal(run("G.gmProfile.generation"), 1);
  assert.equal(run("G.gmProfile.background"), "FormerPlayer");
  assert.equal(run("G.gmLineage.length"), 0);
  assert.equal(run("FIRST_NAMES.includes(G.gmProfile.name.split(' ')[0]) && LAST_NAMES.includes(G.gmProfile.name.split(' ')[1])"), true);
  assert.match(run("viewGmOffice()"), /Personal net worth/);
  await run("saveGame()");
  await run("loadSaveSlot(1)");
  assert.equal(run("G.gmProfile.name"), "Alden Vale");
  await run("delete G.gmProfile; delete G.gmLineage; saveGame()");
  await run("loadSaveSlot(1)");
  assert.equal(run("G.gmProfile.name"), "Alden Vale");
  assert.equal(run("G.gmLineage.length"), 0);
  await run("restartCurrentSave(31)");
  assert.equal(run("G.gmProfile.name"), "Alden Vale");
  assert.equal(run("G.gmLineage.length"), 0);
  assert.ok(run("viewRoster().includes(G.teams[G.userTeamId].roster[0].name)"));
  assert.match(run("viewLeague()"), /Standings/);
  assert.match(run("viewHub()"), /2026/);
});

test("staff hiring and buyouts use owner budget and cash without changing player cap", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`G.phase = 'OFFSEASON'; G.offseasonStage = 'FREE_AGENCY'; generateStaffMarket();
    globalThis.team = G.teams[G.userTeamId];
    team.owner.archetype = 'Penny Pincher'; team.owner.annualStaffBudget = 100;
    team.cash = 100; team.staff.hc.contractYears = 2;
    globalThis.oldSalary = team.staff.hc.salary; globalThis.capBefore = getTeamCapInfo(team).totalUsed;`);
  assert.equal(run("fireStaffMember(team.id, 'HC', 0)"), true);
  assert.equal(run("team.cash"), run("round1(100 - oldSalary * 2)"));
  assert.equal(run("team.owner.staffBuyouts"), run("round1(oldSalary * 2)"));
  run("globalThis.candidate = G.staffCandidates.find(c => c.role === 'HC');");
  run("team.owner.annualStaffBudget = getAnnualStaffCost(team.staff)");
  assert.equal(run("hireStaffMember(team.id, 'HC', candidate.id)"), false);
  run("team.owner.annualStaffBudget = 100; team.cash = 0");
  assert.equal(run("hireStaffMember(team.id, 'HC', candidate.id)"), false);
  run("team.cash = 100");
  assert.equal(run("hireStaffMember(team.id, 'HC', candidate.id)"), true);
  assert.equal(run("hireStaffMember(team.id, 'HC', candidate.id)"), false);
  assert.equal(run("getTeamCapInfo(team).totalUsed"), run("capBefore"));
  assert.equal(run("assignRegionalScout(team.id, 0, 'West')"), true);
  assert.equal(run("assignRegionalScout(team.id, 0, 'Invalid')"), false);
  assert.equal(run("team.staff.regionalScouts[0].assignedRegion"), "West");
  await run("saveGame()");
  const ids = run("G.staffCandidates.map(c => c.id).join(',')");
  await run("loadSaveSlot(1)");
  assert.equal(run("G.staffCandidates.map(c => c.id).join(',')"), ids);
  assert.match(run("viewStaffFacilities()"), /Front Office \/ Owner/);
  assert.doesNotMatch(run("viewFinances()"), /Front Office \/ Owner/);
  assert.doesNotMatch(run("viewFinances()"), /Upgrade \(\$8M\)/);
});

test("owner mandates, approval modifiers and firing job offers preserve franchise history", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`G.phase='OFFSEASON'; G.offseasonStage='FREE_AGENCY';
    globalThis.team=G.teams[G.userTeamId];
    generateOwnerMandate(team, G.year+1);
    globalThis.mandate=team.owner.mandate === 'Rebuild/Develop' ? 'Playoff Contender' : 'Rebuild/Develop';`);
  assert.equal(run("overrideOwnerMandate(mandate)"), false);
  run("G.gmProfile.unlockedSkills.push('approval_1')");
  assert.ok(run("getGmModifier('mandateOverride')") > 0);
  const approval = run("team.owner.approval");
  assert.equal(run("overrideOwnerMandate(mandate)"), true);
  assert.equal(run("team.owner.approval"), approval);
  assert.equal(run("overrideOwnerMandate('Championship Run')"), false);
  run(`team.owner.mandate='Championship Run'; team.owner.approval=22;
    team.owner.seasonOpeningCash=team.cash+100; team.wins=0; team.losses=17;
    team.owner.annualStaffBudget=0; G.gmOwner.approval=50;
    G.champions.push({year:2025,teamId:1});
    globalThis.history=G.champions; accountGmSeason();`);
  assert.ok(run("team.owner.approval") < 20);
  assert.equal(run("G.gmProfile.jobOffer.type"), "new-team");
  assert.ok(run("G.gmProfile.jobOffer.teamIds.length") >= 3);
  assert.equal(run("G.gmProfile.jobOffer.teamIds.includes(team.id)"), false);
  assert.equal(run("acceptGmJobOffer(G.gmProfile.jobOffer.teamIds[0])"), true);
  assert.equal(run("G.gmProfile.teamId"), run("G.userTeamId"));
  assert.equal(run("G.champions === history && G.champions[0].year === 2025"), true);
});

test("CPU fills vacant required roles from persistent offseason staff market", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`G.phase='OFFSEASON'; G.offseasonStage='FREE_AGENCY';
    G.teams.filter(t => t.id !== G.userTeamId).forEach(t => {
      t.staff.hc = null; t.cash = 200; t.owner.annualStaffBudget = 100; t.owner.staffBuyouts = 0;
    }); generateStaffMarket(); fillCpuStaff();`);
  assert.equal(run("G.teams.filter(t => t.id !== G.userTeamId).every(t => !!t.staff.hc)"), true);
  assert.equal(run("G.staffCandidates.filter(c => c.role === 'HC').length"), 7);
});

test("staff candidates use unique fictional identities and CPU fills every required role", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`G.phase='OFFSEASON'; G.offseasonStage='FREE_AGENCY';
    G.teams.filter(t => t.id !== G.userTeamId).forEach(t => {
      Object.values(STAFF_ROLES).filter(role => role.max === 1).forEach(role => { t.staff[role.key] = null; });
      t.cash=200; t.owner.annualStaffBudget=100; t.owner.staffBuyouts=0;
    }); generateStaffMarket();`);
  assert.equal(run(`G.staffCandidates.every(c => {
    const [first, last] = c.name.split(' ');
    return FIRST_NAMES.includes(first) && LAST_NAMES.includes(last);
  })`), true);
  assert.equal(run("new Set(G.staffCandidates.map(c => c.name)).size"), run("G.staffCandidates.length"));
  assert.equal(run(`G.staffCandidates.every(c => !G.teams.some(t =>
    t.roster.some(p => p.name === c.name)) && !G.freeAgents.some(p => p.name === c.name) &&
    !G.draftClass.some(p => p.name === c.name) && c.name !== G.gmProfile.name)`), true);
  run("fillCpuStaff()");
  assert.equal(run(`G.teams.filter(t => t.id !== G.userTeamId).every(t =>
    Object.values(STAFF_ROLES).filter(role => role.max === 1).every(role => !!t.staff[role.key]))`), true);
});

test("owner approval rewards profitability and compliance and Businessman protects losses", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`globalThis.team = G.teams[G.userTeamId];
    team.owner.approval=60; team.owner.patience=5; team.owner.mandate='Rebuild/Develop';
    team.owner.annualStaffBudget=100; team.owner.seasonOpeningCash=0; team.wins=8;
    globalThis.budget=team.owner.annualStaffBudget; evaluateOwnerSeason(team);`);
  assert.equal(run("team.owner.approval"), 79);
  assert.equal(run("team.owner.annualStaffBudget"), 105);
  run(`team.owner.approval=50; team.owner.mandate='Championship Run';
    team.owner.annualStaffBudget=0; team.owner.seasonOpeningCash=team.cash+100;
    delete team.owner.lastEvaluatedYear; G.gmProfile.unlockedSkills=[];
    evaluateOwnerSeason(team); globalThis.unprotected=team.owner.approval;
    team.owner.approval=50; delete team.owner.lastEvaluatedYear;
    G.gmProfile.unlockedSkills=['approval_1']; evaluateOwnerSeason(team);`);
  assert.ok(run("team.owner.approval > unprotected"));
});

test("owner policies control buyouts and permitted staff budget overages", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`G.phase='OFFSEASON'; G.offseasonStage='FREE_AGENCY'; generateStaffMarket();
    globalThis.team=G.teams[G.userTeamId]; team.cash=200;
    team.owner.archetype='Big Spender'; team.owner.annualStaffBudget=100; team.owner.approval=50;
    team.staff.oc.contractYears=2; globalThis.salary=team.staff.oc.salary;
    fireStaffMember(team.id, 'OC', 0);
    globalThis.candidate=G.staffCandidates.find(c => c.role === 'OC');
    team.owner.annualStaffBudget=round1((getAnnualStaffCost(team.staff)+candidate.salary+team.owner.staffBuyouts)/1.05);`);
  assert.equal(run("team.owner.staffBuyouts"), run("salary"));
  assert.equal(run("hireStaffMember(team.id, 'OC', candidate.id)"), true);
  assert.equal(run("team.owner.approval"), 47);
});

test("owner firing threshold is strictly below 20", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`globalThis.team=G.teams[G.userTeamId]; team.owner.approval=20;
    team.owner.lastEvaluatedYear=G.year; accountGmSeason();`);
  assert.equal(run("G.gmProfile.jobOffer"), null);
  run(`G.year++; team.owner.approval=19; team.owner.lastEvaluatedYear=G.year; accountGmSeason();`);
  assert.equal(run("G.gmProfile.jobOffer.type"), "new-team");
});

test("rollover fills CPU staff expirations and refreshes the next-year market", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`G.phase='OFFSEASON'; G.offseasonStage='FREE_AGENCY';
    G.teams.forEach(t => Object.values(STAFF_ROLES).forEach(role => {
      if (role.max === 1) t.staff[role.key].contractYears=1;
    }));
    processSeasonRolloverAndCap();`);
  assert.equal(run(`G.teams.filter(t => t.id !== G.userTeamId).every(t =>
    Object.values(STAFF_ROLES).filter(role => role.max === 1).every(role => !!t.staff[role.key]))`), true);
  assert.equal(run("G.staffMarketYear"), run("G.year + 1"));
  assert.equal(run("G.teams.every(t => t.owner.mandateYear === G.year + 1)"), true);
  run("fillCpuStaff(true)");
  assert.equal(run(`G.teams.every(t =>
    Object.values(STAFF_ROLES).filter(role => role.max === 1).every(role => !!t.staff[role.key]))`), true);
});

test("owner support funds essential vacancies without bypassing cash or budget checks", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`G.phase='OFFSEASON'; G.offseasonStage='FREE_AGENCY'; generateStaffMarket();
    globalThis.team=G.teams[G.userTeamId]; team.staff.hc=null; team.cash=0;
    team.owner.annualStaffBudget=0; team.owner.approval=50;
    globalThis.candidate=G.staffCandidates.find(c => c.role==='HC');
    globalThis.cap=getTeamCapInfo(team).totalUsed;`);
  assert.equal(run("hireStaffMember(team.id, 'HC', candidate.id)"), false);
  assert.equal(run("requestOwnerStaffSupport(team.id)"), true);
  assert.ok(run("team.owner.staffAdvance") > 0);
  assert.ok(run("team.owner.approval") < 50);
  assert.equal(run("hireStaffMember(team.id, 'HC', candidate.id)"), true);
  assert.ok(run("getAnnualStaffCost(team.staff) <= team.owner.annualStaffBudget"));
  assert.equal(run("getTeamCapInfo(team).totalUsed"), run("cap"));
  run(`globalThis.cpu=G.teams[0]; cpu.staff.hc=null; cpu.cash=0;
    cpu.owner.annualStaffBudget=0; fillCpuStaff();`);
  assert.ok(run("cpu.staff.hc !== null && cpu.owner.staffAdvance > 0"));
  const debt = run("team.owner.staffAdvance");
  const cash = run("team.cash");
  const payroll = run("getAnnualStaffCost(team.staff)");
  run("processSeasonRolloverAndCap()");
  assert.equal(run("team.owner.staffAdvance"), 0);
  assert.equal(run("team.cash"), Math.round((cash - payroll - debt) * 10) / 10);
});

test("new-franchise screen accepts a custom GM profile", async () => {
  const context = await createGame(false);
  const run = script => vm.runInContext(script, context);
  assert.match(run('document.getElementById("appMain").innerHTML'), /Create your GM/);
  run(`document.getElementById('gmName').value = 'Corven Brightwell';
    document.getElementById('gmAge').value = '44';
    document.getElementById('gmHeight').value = '73';
    document.getElementById('gmWeight').value = '210';
    document.getElementById('gmHometown').value = 'Alder Bay';
    document.getElementById('gmBackground').value = 'FormerScout';
    document.getElementById('gmPosition').value = 'QB';`);
  await run("startNewGameInSlot(1, 0)");
  assert.equal(run("G.gmProfile.name"), "Corven Brightwell");
  assert.equal(run("G.gmProfile.background"), "FormerScout");
  assert.equal(run("G.gmProfile.formerPosition"), null);
  await run("loadSaveSlot(1)");
  assert.equal(run("G.gmProfile.age"), 44);
});

test("accounts GM pay and bonuses once without changing team cash or salary cap", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`G.phase = "OFFSEASON";
    G.teams[G.userTeamId].wins = 10; G.teams[G.userTeamId].losses = 7;
    G.playoffs = { seeds:{ Federal:[], Continental:[{ teamId:G.userTeamId }] },
      rounds:[[{ played:true, homeId:G.userTeamId, awayId:0, winnerId:G.userTeamId }]],
      championId:G.userTeamId };
    G.gmProfile.contract.yearsRemaining = 1;`);
  const cash = run("G.teams[G.userTeamId].cash");
  const cap = run("getTeamCapInfo(G.teams[G.userTeamId]).space");
  assert.equal(run("accountGmSeason()"), true);
  assert.equal(run("G.gmProfile.personalNetWorth"), 4.9);
  assert.equal(run("G.gmProfile.personalLedger[0].overhead"), 0.6);
  assert.equal(run("G.gmProfile.careerStats.playoffWins"), 1);
  assert.equal(run("G.gmProfile.careerStats.championships"), 1);
  assert.equal(run("G.gmProfile.jobOffer.type"), "extension");
  assert.equal(run("accountGmSeason()"), false);
  assert.equal(run("G.gmProfile.personalNetWorth"), 4.9);
  assert.equal(run("G.teams[G.userTeamId].cash"), cash);
  assert.equal(run("getTeamCapInfo(G.teams[G.userTeamId]).space"), cap);
  assert.equal(run("acceptGmJobOffer(G.userTeamId)"), true);
  run(`G.year++; G.playoffs = null; G.teams[G.userTeamId].wins = 0;
    G.teams[G.userTeamId].losses = 17; G.teams[G.userTeamId].owner.approval = 10; accountGmSeason();`);
  assert.equal(run("G.gmProfile.personalNetWorth"), 6.65);
  assert.equal(run("G.gmProfile.personalLedger[1].bonus"), 0);
  assert.equal(run("G.gmProfile.jobOffer.type"), "new-team");
  assert.equal(run("G.gmProfile.jobOffer.teamIds.includes(G.userTeamId)"), false);
  assert.throws(() => run("G.offseasonStage='FREE_AGENCY'; advanceOffseasonStage()"), /Resolve your GM job offer/);
  assert.equal(run("acceptGmJobOffer(G.gmProfile.jobOffer.teamIds[0])"), true);
  assert.equal(run("G.userTeamId"), 0);
});

test("enforces progressive primary and paid cross skills and stacks inherited modifiers", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run("G.gmProfile.skillPoints = 12; G.gmProfile.personalNetWorth = 10");
  assert.equal(run("unlockGmSkill('player_fatigue_1')"), false);
  assert.equal(run("unlockGmSkill('player_morale_1')"), true);
  assert.equal(run("G.gmProfile.personalNetWorth"), 10);
  assert.equal(run("unlockGmSkill('scout_interviews_1')"), true);
  assert.equal(run("G.gmProfile.personalNetWorth"), 8.5);
  assert.equal(run("G.teams[G.userTeamId].interviewsRemaining"), 17);
  assert.equal(run("unlockGmSkill('scout_accuracy_1')"), true);
  assert.equal(run("G.gmProfile.personalNetWorth"), 6.25);
  assert.equal(run("unlockGmSkill('scout_interviews_2')"), true);
  assert.equal(run("G.gmProfile.personalNetWorth"), 3.25);
  assert.equal(run("unlockGmSkill('scout_accuracy_2')"), false);
  run(`G.gmProfile.legacyPerks = ['player_morale_1'];
    G.gmProfile.legacyStrength = { player_morale_1:0.6 };`);
  assert.equal(run("getGmModifier('morale')"), 1.6);
  ["player_fatigue_1", "player_morale_2", "player_fatigue_2", "player_morale_3"].forEach(key =>
    assert.equal(run(`unlockGmSkill(${JSON.stringify(key)})`), true));
  assert.equal(run("G.gmProfile.personalNetWorth"), 3.25);
  run("G.gmProfile.personalNetWorth = 0");
  assert.equal(run("unlockGmSkill('negotiation_1')"), false);
  assert.equal(run("G.gmProfile.personalNetWorth"), 0);
});

test("successive GM generations preserve the league and mandatory succession is idempotent", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`G.phase = 'OFFSEASON'; G.gmProfile.age = 65; G.gmProfile.skillPoints = 2;
    unlockGmSkill('player_morale_1'); unlockGmSkill('player_fatigue_1');
    hireGmProtege({name:'Corven Brightwell',age:30,background:'FormerScout'});
    G.gmProfile.protege.mentorshipYears = 2;
    G.gmProfile.age = 67; G.teams[G.userTeamId].wins = 9;
    G.champions.push({year:2025,teamId:1});
    globalThis.savedSchedule = G.schedule; globalThis.savedHistory = G.champions;
    accountGmSeason(); globalThis.endowment = G.gmProfile.personalNetWorth / 2;`);
  assert.equal(run("retireGm(['player_morale_1','player_fatigue_1'])"), true);
  assert.equal(run("G.gmProfile.generation"), 2);
  assert.equal(run("G.gmProfile.background"), "FormerScout");
  assert.equal(run("G.gmProfile.personalNetWorth"), run("endowment"));
  assert.equal(run("getGmModifier('morale')"), 0.6);
  assert.equal(run("G.gmProfile.unlockedSkills.length"), 0);
  assert.equal(run("G.schedule === savedSchedule && G.champions === savedHistory"), true);
  assert.equal(run("G.gmLineage[0].careerStats.seasons"), 1);
  run(`G.year++; G.gmProfile.age = 74; accountGmSeason();`);
  assert.equal(run("G.gmProfile.generation"), 3);
  assert.equal(run("G.gmLineage.length"), 2);
  assert.match(run("G.gmProfile.name"), /Successor 3/);
  assert.equal(run("accountGmSeason()"), false);
  assert.equal(run("G.schedule === savedSchedule && G.champions === savedHistory"), true);
  await run("saveGame()");
  await run("loadSaveSlot(1)");
  assert.equal(run("G.gmProfile.generation"), 3);
  assert.equal(run("G.gmLineage.length"), 2);
  assert.equal(run("G.champions[0].year"), 2025);
});

test("GM modifiers affect negotiation, scouting, roster fatigue and draft XP", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`G.phase = 'OFFSEASON'; G.offseasonStage = 'FREE_AGENCY';
    G.freeAgents.push(G.teams[0].roster.shift());
    G.teams[G.userTeamId].roster.shift();
    globalThis.offer = {years:3,baseSalary:10,signingBonus:0,playingTimeBonus:0,milestoneBonus:0};
    globalThis.beforeScore = evaluateFreeAgentOffer(G.freeAgents[0], G.teams[G.userTeamId], offer).score;
    G.gmProfile.unlockedSkills = ['negotiation_1','scout_accuracy_1','player_fatigue_1',
      'restructure_1','restructure_2','approval_1'];
    globalThis.afterScore = evaluateFreeAgentOffer(G.freeAgents[0], G.teams[G.userTeamId], offer).score;`);
  assert.ok(Math.abs(run("afterScore - beforeScore") - 2) < 1e-9);
  run("interviewProspect(G.draftClass[0].id)");
  assert.match(run("getProspectScoutingReport(G.userTeamId, G.draftClass[0].id).qualitativeNotes[0]"), /\/100/);
  run(`G.teams[G.userTeamId].gmRosterFatigue = 0;
    simSingleGame({homeId:G.userTeamId,awayId:0,countsForStandings:false}, false);`);
  assert.equal(run("G.teams[G.userTeamId].gmRosterFatigue"), 0.5);
  run(`G.teams[G.userTeamId].roster[0].contract = {yearsLeft:4,baseSalary:10,proratedBonus:0};
    restructureContract(G.teams[G.userTeamId].roster[0].id);`);
  assert.equal(run("G.teams[G.userTeamId].roster[0].contract.baseSalary"), 1);
  run(`globalThis.xpBefore = G.gmProfile.gmXp;
    recordDraftSelection(G.teams[G.userTeamId], {year:G.year+1,round:1,pick:1,overall:1,originalTeamId:G.userTeamId}, {id:'career-draft-hit',name:'Alden Arden',pos:'QB',ovr:80});
  `);
  assert.equal(run("G.gmProfile.gmXp - xpBefore"), 20);
  run("G.teams[G.userTeamId].wins=10; G.teams[G.userTeamId].losses=7; accountGmSeason()");
  assert.equal(run("G.gmOwner.approval"), run("G.teams[G.userTeamId].owner.approval"));
});

test("supports independent save slots without importing old localStorage saves", async () => {
  const context = await createGame(false);
  const storage = context.testStorage;
  const run = script => vm.runInContext(script, context);
  const title = run('document.getElementById("appMain").innerHTML');
  assert.match(title, /Fourth and Ledger/);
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
  const emptySlots = await run("getSaveSlots()");
  assert.equal(emptySlots[0].game, null);
  assert.equal(storage.has("gridiron_gm_save_v1"), true);
});

test("release metadata and handbook are structured, fictional and rendered safely", async () => {
  const context = await createGame(false);
  const run = script => vm.runInContext(script, context);
  const metadata = JSON.parse(run("JSON.stringify({name:APP_NAME, version:APP_VERSION, notes:PATCH_NOTES, sections:GM_HANDBOOK_SECTIONS})"));
  assert.equal(metadata.name, "Fourth and Ledger");
  assert.match(metadata.version, /^v\d+\.\d+\.\d+-beta$/);
  assert.equal(metadata.notes[0].version, metadata.version);
  assert.ok(metadata.notes.every(note => note.version && note.items.length && note.items.every(item => typeof item === "string" && item.trim())));
  assert.equal(metadata.sections.length, 5);
  assert.ok(metadata.sections.every(section => section.title && section.entries.length &&
    section.entries.every(entry => entry.title && entry.text)));
  const releaseText = JSON.stringify(metadata) + fs.readFileSync(path.join(__dirname, "..", "CHANGELOG.md"), "utf8");
  const prohibited = /\b(?:NFL|NCAA|Super Bowl|Pro Bowl|Cardinals|Falcons|Ravens|Bills|Panthers|Bears|Bengals|Browns|Cowboys|Broncos|Lions|Packers|Texans|Colts|Jaguars|Chiefs|Raiders|Chargers|Rams|Dolphins|Vikings|Patriots|Saints|Giants|Jets|Eagles|Steelers|49ers|Seahawks|Buccaneers|Titans|Commanders|Tom Brady|Patrick Mahomes|Jerry Rice)\b/i;
  assert.doesNotMatch(releaseText, prohibited);
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  assert.match(html, /<button[^>]+onclick="openHandbook\(\)"[^>]*>GM Handbook \/ FAQ<\/button>/);
  assert.match(run('document.getElementById("appMain").innerHTML'), /New GM Guide \/ Rules/);
  run('document.getElementById("handbookFilter").value = ""; openHandbook()');
  const modal = run('document.getElementById("modalContent").innerHTML');
  assert.match(modal, /aria-pressed="true"/);
  assert.match(modal, /<label for="handbookFilter">/);
  assert.match(run('document.getElementById("handbookEntries").innerHTML'), /Schedule and playoffs/);
  run('document.getElementById("handbookFilter").value = "injured reserve"; renderHandbookEntries()');
  assert.match(run('document.getElementById("handbookEntries").innerHTML'), /Injured reserve/);
  assert.doesNotMatch(run('document.getElementById("handbookEntries").innerHTML'), /Schedule and playoffs/);
  run('document.getElementById("handbookFilter").value = ""; selectHandbookSection(1)');
  assert.match(run('document.getElementById("handbookEntries").innerHTML'), /Restructures and void years/);
  run("selectHandbookSection(0)");
  run('GM_HANDBOOK_SECTIONS[0].entries.push({title:"<script>", text:"<img>"}); document.getElementById("handbookFilter").value = ""; renderHandbookEntries()');
  assert.match(run('document.getElementById("handbookEntries").innerHTML'), /&lt;script&gt;/);
  assert.doesNotMatch(run('document.getElementById("handbookEntries").innerHTML'), /<script>/);
  run("openPatchNotes()");
  assert.match(run('document.getElementById("modalContent").innerHTML'), /v0\.9\.0-beta/);
  assert.equal(run("SAVE_DATABASE_NAME"), "gridiron_gm_saves");
});

test("initializes the v2 scheme, owner, staff, player, and team-specific scouting models", async () => {
  const context = await createGame();
  const data = JSON.parse(JSON.stringify(vm.runInContext(`
    (() => {
      const positions = ["QB","RB","WR","TE","OL","DL","LB","CB","S","K","P","LS"];
      const samplePlayers = positions.map(position => genPlayer(position));
      const team = G.teams[0];
      const prospect = G.draftClass[0];
      const firstReport = G.scoutingReports[0][prospect.id];
      const secondReport = G.scoutingReports[1][prospect.id];
      const staffNames = G.teams.flatMap(currentTeam => [
        currentTeam.owner.name,
        ...["hc","oc","dc","stCoord"].map(role => currentTeam.staff[role].name),
        currentTeam.staff.headPhysio.name,
        ...currentTeam.staff.assistantPhysios.map(member => member.name),
        currentTeam.staff.headScout.name,
        ...currentTeam.staff.regionalScouts.map(member => member.name)
      ]);
      return {
        schemaVersion: G.schemaVersion,
        teamCount: G.teams.length,
        cap: getTeamCapInfo(team),
        schemes: team.schemes,
        owner: team.owner,
        staffCost: getAnnualStaffCost(team.staff),
        interviewsRemaining: team.interviewsRemaining,
        staff: team.staff,
        teamRecords: G.teams.map(currentTeam => ({
          schemes: currentTeam.schemes,
          owner: currentTeam.owner,
          staffCost: getAnnualStaffCost(currentTeam.staff),
          interviewsRemaining: currentTeam.interviewsRemaining,
          staff: currentTeam.staff
        })),
        samplePlayers,
        prospect,
        scoutingReport: firstReport,
        separateTeamReport: firstReport !== secondReport,
        reportHasNoTrueRatings: !Object.prototype.hasOwnProperty.call(firstReport, "ovr") &&
          !Object.prototype.hasOwnProperty.call(firstReport, "pot"),
        fictionalStaffNames: staffNames.every(name => {
          const [first, last] = name.split(" ");
          return FIRST_NAMES.includes(first) && LAST_NAMES.includes(last);
        }),
        matchups: SCHEME_MATCHUPS
      };
    })()
  `, context)));
  assert.equal(data.schemaVersion, 2);
  assert.equal(data.teamCount, 32);
  assert.ok(Math.abs(data.cap.totalUsed -
    (data.cap.activeCap + data.cap.psCap + data.cap.deadCapCurrent)) < 0.0001);
  assert.deepEqual(Object.keys(data.schemes).sort(),
    ["coverageSpecialty","defenseFront","offense","specialTeams"].sort());
  assert.ok(["West Coast Zone","West Coast Spread","Air Raid","Ground and Pound","Vertical Play-Action"]
    .includes(data.schemes.offense));
  assert.ok(["Disguise 3-4","4-2-5 Nickel Match","Aggressive 4-3 Wide-9","Multiple Hybrid"]
    .includes(data.schemes.defenseFront));
  assert.ok(["Man","Zone"].includes(data.schemes.coverageSpecialty));
  assert.ok(["Aggressive Return/Block","Field Position","Analytics Aggressive"]
    .includes(data.schemes.specialTeams));
  assert.ok(["Win-Now Meddler","Patient Builder","Penny Pincher","Big Spender"].includes(data.owner.archetype));
  assert.equal(typeof data.owner.name, "string");
  assert.ok(data.owner.patience >= 1 && data.owner.patience <= 10);
  assert.ok(data.owner.approval >= 0 && data.owner.approval <= 100);
  assert.ok(data.owner.annualStaffBudget >= data.staffCost);
  assert.equal(data.interviewsRemaining, 15);

  const expectedRoles = ["hc","oc","dc","stCoord"];
  expectedRoles.forEach(role => {
    const coach = data.staff[role];
    assert.ok(coach.name && Number.isInteger(coach.age) && Number.isInteger(coach.rating));
    assert.ok(coach.salary > 0 && coach.contractYears > 0 && coach.preferredScheme);
    assert.ok(["Bellcow","Committee","Receiving"].includes(coach.personnelPrefs.rbStyle));
    assert.ok(["Slot/YAC","Deep Threat","Possession","Physical"].includes(coach.personnelPrefs.wrPriority));
    assert.ok(["Receiving","Blocking","Hybrid"].includes(coach.personnelPrefs.teRole));
    assert.ok(["Man","Zone"].includes(coach.personnelPrefs.coveragePref));
  });
  assert.ok(data.staff.assistantPhysios.length <= 2);
  [data.staff.headPhysio, ...data.staff.assistantPhysios].forEach(physio => {
    assert.ok(physio.name && physio.rehabSpecialty && physio.salary > 0 && physio.contractYears > 0);
  });
  assert.ok(data.staff.regionalScouts.length <= 4);
  [data.staff.headScout, ...data.staff.regionalScouts].forEach(scout => {
    assert.ok(scout.name && scout.salary > 0 && scout.contractYears > 0);
    assert.ok(["Southeast","Midwest","West","Northeast",null].includes(scout.assignedRegion));
    assert.ok(["QB","RB","WR","TE","OL","DL","LB","CB","S","K","P","LS"]
      .includes(scout.positionSpecialty));
  });

  const expectedArchetypes = {
    QB: ["Field General","Improviser"],
    RB: ["Elusive Runner","Bellcow Power","Receiving Back"],
    WR: ["Slot/YAC","Deep Threat","Possession","Physical"],
    TE: ["Receiving","Blocking","Hybrid"],
    OL: ["Zone Blocker","Power Mauler"],
    DL: ["Speed Rusher","Power Rusher","Run Stopper"],
    LB: ["Man-to-Man","Zone Ballhawk","Box Enforcer","Edge Rusher"],
    CB: ["Man-to-Man","Zone Ballhawk","Press Corner","Slot Defender"],
    S: ["Man-to-Man","Zone Ballhawk","Box Enforcer","Deep Safety"],
    K: ["Power Kicker","Precision Kicker","Clutch Kicker"],
    P: ["Power Punter","Directional Punter","Hangtime Specialist"],
    LS: ["Precision Snapper","Blocking Snapper","Veteran Snapper"]
  };
  data.samplePlayers.forEach(player => {
    assert.ok(expectedArchetypes[player.pos].includes(player.archetype));
    assert.equal(player.xp, 0);
    assert.equal(player.skillPoints, 0);
    assert.ok(Object.keys(player.archetypeBuckets).length >= 3 &&
      Object.keys(player.archetypeBuckets).length <= 4);
    assert.ok(Object.values(player.archetypeBuckets).every(tier => tier === 0));
    assert.ok(player.hiddenTraits.every(trait =>
      ["ChipOnShoulder","OffFieldBaggage","WorkoutWarrior","HighMotor","InjuryProne"].includes(trait)));
    assert.equal(player.injury, null);
  });
  assert.deepEqual(Object.keys(data.scoutingReport).sort(),
    ["combineUnlocked","interviewed","medicalUnlocked","ovrRange","potRange","qualitativeNotes","scoutProgress"].sort());
  assert.ok(data.scoutingReport.ovrRange[0] < data.scoutingReport.ovrRange[1]);
  assert.ok(data.scoutingReport.potRange[0] < data.scoutingReport.potRange[1]);
  assert.equal(data.scoutingReport.scoutProgress, 0);
  assert.equal(data.separateTeamReport, true);
  assert.equal(data.reportHasNoTrueRatings, true);
  assert.equal(data.fictionalStaffNames, true);
  assert.ok(data.prospect && !Object.prototype.hasOwnProperty.call(data.prospect, "scouted") &&
    !Object.prototype.hasOwnProperty.call(data.prospect, "interviewed"));
  assert.ok(data.matchups.offenseVsFront["Air Raid"].strongAgainst.length);
  assert.ok(data.matchups.defenseFrontVsOffense["4-2-5 Nickel Match"].weakAgainst.length);
  assert.ok(data.matchups.offenseVsFront["Ground and Pound"].positionalStatWeights.RB);
  data.teamRecords.forEach(team => {
    assert.ok(["West Coast Zone","West Coast Spread","Air Raid","Ground and Pound","Vertical Play-Action"]
      .includes(team.schemes.offense));
    assert.ok(["Disguise 3-4","4-2-5 Nickel Match","Aggressive 4-3 Wide-9","Multiple Hybrid"]
      .includes(team.schemes.defenseFront));
    assert.ok(["Man","Zone"].includes(team.schemes.coverageSpecialty));
    assert.ok(["Aggressive Return/Block","Field Position","Analytics Aggressive"]
      .includes(team.schemes.specialTeams));
    assert.ok(["Win-Now Meddler","Patient Builder","Penny Pincher","Big Spender"].includes(team.owner.archetype));
    assert.ok(team.owner.annualStaffBudget >= team.staffCost);
    assert.equal(team.interviewsRemaining, 15);
    ["hc","oc","dc","stCoord"].forEach(role => {
      const coach = team.staff[role];
      assert.ok(coach.name && Number.isInteger(coach.age) && Number.isInteger(coach.rating));
      assert.ok(coach.salary > 0 && coach.contractYears > 0 && coach.preferredScheme);
      assert.ok(coach.personnelPrefs && ["Man","Zone"].includes(coach.personnelPrefs.coveragePref));
    });
    assert.ok(team.staff.assistantPhysios.length <= 2);
    assert.ok(team.staff.regionalScouts.length <= 4);
  });
});

test("discards saves without schema v2 and preserves valid v2 save slots", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  const savedV2 = JSON.parse(JSON.stringify((await run("getSaveSlots()"))[0].game));
  const liveGameBeforeLoadAttempt = JSON.parse(JSON.stringify(run("G")));
  await run("discardSaveSlotIfObsolete(1)");

  const obsoleteSave = { year: 2019, teams: [], userTeamId: 7 };
  context.obsoleteSave = obsoleteSave;
  await run("putSaveSlot(3, obsoleteSave)");
  context.testStorage.set("gridiron_gm_save_v1", JSON.stringify(obsoleteSave));

  await run("loadSaveSlot(3)");
  const slots = await run("getSaveSlots()");
  assert.equal(slots[0].game.schemaVersion, 2);
  assert.equal(slots[0].game.userTeamId, savedV2.userTeamId);
  assert.deepEqual(JSON.parse(JSON.stringify(slots[0].game)), savedV2);
  assert.equal(slots[2].game, null);
  assert.equal(context.testStorage.has("gridiron_gm_save_v1"), true);
  assert.deepEqual(JSON.parse(JSON.stringify(run("G"))), liveGameBeforeLoadAttempt);

  const emptyContext = await createGame(false);
  const emptyRun = script => vm.runInContext(script, emptyContext);
  emptyContext.testStorage.set("gridiron_gm_save_v1", JSON.stringify(savedV2));
  const emptySlots = await emptyRun("getSaveSlots()");
  assert.equal(emptySlots[0].game, null);
  assert.equal(emptyContext.testStorage.has("gridiron_gm_save_v1"), true);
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

  assert.equal(data.count, 300);
  assert.deepEqual(data.roundCounts, [32,32,32,32,32,32,64]);
  assert.equal(data.undraftedCount, 44);
  assert.ok(data.firstRoundOvr > data.seventhRoundOvr + 10);
  assert.ok(data.firstRoundPot > data.seventhRoundPot + 10);
  assert.equal(data.lateGems.length, 3);
  assert.ok(data.lateGems.every(player => (player.round >= 5 || player.round === null) && player.pot >= 80 && player.pot <= 88));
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

test("draft tiers, regions and hidden archetypes have bounded class populations", async () => {
  const context = await createGame();
  const result = JSON.parse(JSON.stringify(vm.runInContext(`(() => {
    const players = genDraftClass(2028);
    const chips = players.filter(p => p.hiddenTraits.includes("ChipOnShoulder"));
    const baggage = players.filter(p => p.hiddenTraits.includes("OffFieldBaggage"));
    const warriors = players.filter(p => p.hiddenTraits.includes("WorkoutWarrior"));
    return {
      regions: players.every(p => STAFF_REGIONS.includes(p.collegeRegion)),
      chips: chips.length,
      chipValid: chips.every(p => p.projectedRound >= 5 && p.projectedRound <= 7 && p.isMaskedSleeper &&
        p.maskedOvr >= 57 && p.maskedOvr <= 63 && p.ovr >= 71 && p.ovr <= 77 && p.pot >= 80 && p.pot <= 88),
      baggage: baggage.length,
      baggageValid: baggage.every(p => p.projectedRound <= 2 && p.combine.grade >= 80),
      warriors: warriors.length,
      warriorValid: warriors.every(p => p.projectedRound <= 2 && p.combine.grade >= 95 &&
        p.footballIQ <= 54 && p.pot <= p.ovr + 3)
    };
  })()`, context)));
  assert.equal(result.regions, true);
  assert.equal(result.chips, 3);
  assert.equal(result.chipValid, true);
  assert.ok(result.baggage >= 3 && result.baggage <= 5 && result.baggageValid);
  assert.ok(result.warriors >= 4 && result.warriors <= 6 && result.warriorValid);
});

test("scouting is team-specific, staff-driven and interviews reveal only within their cap", async () => {
  const context = await createGame();
  const result = JSON.parse(JSON.stringify(vm.runInContext(`(() => {
    G.phase = "CONTRACT_DECISIONS";
    const team = G.teams[G.userTeamId];
    team.cash = 100;
    const prospect = G.draftClass.find(p => p.hiddenTraits.includes("WorkoutWarrior"));
    const report = getProspectScoutingReport(team.id, prospect.id);
    const boardBefore = viewDraft();
    const slow = getScoutingReportTemplate(), fast = getScoutingReportTemplate();
    const low = { id: -1, staff: { headScout:{rating:40}, regionalScouts:[], headPhysio:{rating:40} } };
    const high = { id: -2, staff: { headScout:{rating:99}, regionalScouts:[{
      rating:99, assignedRegion:prospect.collegeRegion, positionSpecialty:prospect.pos
    }], headPhysio:{rating:99} } };
    const baseline = createScoutingReports([low, high], [prospect]);
    const lowRange = baseline[low.id][prospect.id].ovrRange;
    const highRange = baseline[high.id][prospect.id].ovrRange;
    progressProspectScouting(low, prospect, slow);
    progressProspectScouting(high, prospect, fast);
    progressProspectScouting(low, prospect, slow);
    progressProspectScouting(high, prospect, fast);
    const progress = { slow:slow.scoutProgress, fast:fast.scoutProgress,
      slowMedical:slow.medicalUnlocked, fastMedical:fast.medicalUnlocked,
      estimate: fast.ovrRange, lowWidth:lowRange[1]-lowRange[0], highWidth:highRange[1]-highRange[0] };
    interviewProspect(prospect.id);
    const boardAfter = viewDraft();
    for (const p of G.draftClass) {
      if (team.interviewsRemaining === 0) break;
      if (p.id !== prospect.id) interviewProspect(p.id);
    }
    const remaining = team.interviewsRemaining;
    const count = Object.values(G.scoutingReports[team.id]).filter(r => r.interviewed).length;
    const originalAlert = alert;
    alert = () => {};
    const next = G.draftClass.find(p => !getProspectScoutingReport(team.id, p.id).interviewed);
    const denied = !interviewProspect(next.id);
    G.gmProfile.background = "FormerScout";
    G.gmProfile.skillPoints = 1;
    const unlocked = unlockGmSkill("scout_interviews_1");
    const bonus = team.interviewsRemaining;
    const accepted = interviewProspect(next.id);
    alert = originalAlert;
    return { beforeLeak: /ChipOnShoulder|OffFieldBaggage|WorkoutWarrior/.test(boardBefore),
      locked: boardBefore.includes("Combine: Locked"),
      afterReveal: boardAfter.includes("WorkoutWarrior"), progress,
      exactOvr: report.ovrRange[0] === displayedOvr(prospect) && report.ovrRange[1] === displayedOvr(prospect),
      exactPot: report.potRange[0] === prospect.pot && report.potRange[1] === prospect.pot,
      combine: report.combineUnlocked, medical: report.medicalUnlocked,
      otherTeam: getProspectScoutingReport((team.id + 1) % 32, prospect.id).interviewed,
      remaining, count, denied, unlocked, bonus, accepted };
  })()`, context)));
  assert.equal(result.beforeLeak, false);
  assert.equal(result.locked, true);
  assert.equal(result.afterReveal, true);
  assert.ok(result.progress.fast > result.progress.slow);
  assert.ok(result.progress.highWidth < result.progress.lowWidth);
  assert.equal(result.progress.fastMedical, true);
  assert.equal(result.progress.slowMedical, false);
  assert.equal(result.exactOvr && result.exactPot && result.combine && result.medical, true);
  assert.equal(result.otherTeam, false);
  assert.equal(result.remaining, 0);
  assert.equal(result.count, 15);
  assert.equal(result.denied && result.unlocked && result.accepted, true);
  assert.equal(result.bonus, 2);
});

test("unfound chips age out and a discovery flushes other holdovers", async () => {
  const context = await createGame();
  const result = JSON.parse(JSON.stringify(vm.runInContext(`(() => {
    const chips = G.draftClass.filter(p => p.hiddenTraits.includes("ChipOnShoulder"));
    chips.forEach(p => { p.undraftedFreeAgent = true; p.draftYear = 2027; });
    const ordinary = {id:"ordinary", undraftedFreeAgent:true, hiddenTraits:[], age:22};
    G.freeAgents = [ordinary, ...chips];
    const initialAge = chips[0].age;
    ageUnfoundChipFreeAgents(2028);
    const aged = chips[0].age === initialAge + 1 && G.freeAgents.length === 4;
    discoverChipProspect(chips[0]);
    const flushed = G.freeAgents.length === 2 && G.freeAgents.includes(ordinary) &&
      G.freeAgents.includes(chips[0]) && chips[0].chipDiscovered;
    chips[1].draftYear = 2027;
    G.freeAgents.push(chips[1]);
    ageUnfoundChipFreeAgents(2030);
    return { aged, flushed, expired: !G.freeAgents.includes(chips[1]) };
  })()`, context)));
  assert.equal(result.aged && result.flushed && result.expired, true);
});

test("three unfound classes accumulate at most nine chips", async () => {
  const context = await createGame();
  const result = JSON.parse(JSON.stringify(vm.runInContext(`(() => {
    G.freeAgents = [];
    for (let year = 2027; year <= 2029; year++) {
      ageUnfoundChipFreeAgents(year);
      const chips = genDraftClass(year).filter(p => p.hiddenTraits.includes("ChipOnShoulder"));
      chips.forEach(p => { p.undraftedFreeAgent = true; G.freeAgents.push(p); });
    }
    const accumulated = G.freeAgents.length;
    ageUnfoundChipFreeAgents(2030);
    return {accumulated, remaining:G.freeAgents.length,
      oldest:G.freeAgents.some(p => p.draftYear === 2027)};
  })()`, context)));
  assert.deepEqual(result, {accumulated:9, remaining:6, oldest:false});
});

test("chip development improves by half while a suspension stalls baggage development", async () => {
  const context = await createGame();
  const result = JSON.parse(JSON.stringify(vm.runInContext(`(() => {
    const random = Math.random;
    Math.random = () => 0.4;
    try {
      const team = {staff:{hc:{rating:75}}};
      const player = {developmentTrait:"Normal", hiddenTraits:[]};
      const ordinary = getSeasonDevelopmentGain(player, team);
      player.hiddenTraits = ["ChipOnShoulder"];
      const chip = getSeasonDevelopmentGain(player, team);
      player.hiddenTraits = ["OffFieldBaggage"];
      player.suspensionYear = G.year;
      return {ordinary, chip, stalled:getSeasonDevelopmentGain(player, team)};
    } finally { Math.random = random; }
  })()`, context)));
  assert.deepEqual(result, {ordinary:2, chip:3, stalled:0});
});

test("a CPU draft discovery flushes holdovers and prevents the remaining class accumulating", async () => {
  const context = await createGame();
  const result = JSON.parse(JSON.stringify(vm.runInContext(`(() => {
    const chips = G.draftClass.filter(p => p.hiddenTraits.includes("ChipOnShoulder"));
    const old = genDraftClass(2026).find(p => p.hiddenTraits.includes("ChipOnShoulder"));
    old.undraftedFreeAgent = true;
    G.freeAgents = [old];
    G.phase = "OFFSEASON";
    G.offseasonStage = "DRAFT";
    G.draftPicks = [];
    G.draftPickIdx = 0;
    recordDraftSelection(G.teams[(G.userTeamId + 1) % 32],
      {year:2027, round:7, pick:1, overall:193, originalTeamId:0}, chips[0]);
    const flushed = !G.freeAgents.includes(old);
    const originalSign = signAiFreeAgents;
    signAiFreeAgents = () => {};
    try {
      const advanced = advanceOffseasonStage();
      return { flushed, advanced, currentChips:G.freeAgents.filter(p =>
        p.hiddenTraits.includes("ChipOnShoulder")).length, ordinary:G.freeAgents.length > 0 };
    } finally { signAiFreeAgents = originalSign; }
  })()`, context)));
  assert.deepEqual(result, {flushed:true, advanced:true, currentChips:0, ordinary:true});
});

test("baggage can suspend a player for multiple games and hurt morale", async () => {
  const context = await createGame();
  const result = JSON.parse(JSON.stringify(vm.runInContext(`(() => {
    const home = G.teams[G.userTeamId], away = G.teams[(G.userTeamId + 1) % 32];
    const player = home.roster.find(p => p.squad === "ACTIVE");
    player.hiddenTraits = ["OffFieldBaggage"];
    home.gmRosterMorale = 60;
    const random = Math.random;
    Math.random = () => 0;
    try {
      const game = () => ({homeId:home.id, awayId:away.id});
      simSingleGame(game(), false);
      const first = player.suspensionGames === 1 && player.stats.games === 0;
      const morale = home.gmRosterMorale < 60;
      simSingleGame(game(), false);
      const second = player.suspensionGames === 0 && player.stats.games === 0;
      simSingleGame(game(), false);
      return {first, second, morale, returned:player.stats.games === 1};
    } finally { Math.random = random; }
  })()`, context)));
  assert.equal(result.first && result.second && result.morale && result.returned, true);
});

test("Week 1 cleans ordinary unsigned rookies but retains masked unfound chips", async () => {
  const context = await createGame();
  const result = JSON.parse(JSON.stringify(vm.runInContext(`(() => {
    const players = G.draftClass;
    const chip = players.find(p => p.hiddenTraits.includes("ChipOnShoulder"));
    const ordinary = players.find(p => !p.hiddenTraits.includes("ChipOnShoulder"));
    chip.undraftedFreeAgent = ordinary.undraftedFreeAgent = true;
    G.freeAgents = [chip, ordinary];
    G.phase = "OFFSEASON";
    G.offseasonStage = "FINAL_ROSTER";
    const board = viewFreeAgents();
    const originalSign = signAiFreeAgents;
    signAiFreeAgents = () => {};
    try {
      const started = startNextRegularSeason();
      return { started, chip: G.freeAgents.includes(chip), ordinary: G.freeAgents.includes(ordinary),
        masked: !/ChipOnShoulder|OffFieldBaggage|WorkoutWarrior/.test(board),
        nextClass: G.draftClass.length, reports: !!getProspectScoutingReport(G.userTeamId, G.draftClass[0].id) };
    } finally { signAiFreeAgents = originalSign; }
  })()`, context)));
  assert.deepEqual(result, { started:true, chip:true, ordinary:false, masked:true, nextClass:300, reports:true });
});

test("midseason buzz persists to offseason without exposing hidden traits", async () => {
  const context = await createGame();
  const result = JSON.parse(JSON.stringify(vm.runInContext(`(() => {
    for (let week = 6; week <= 14; week++) generateWeeklyScoutBuzz(week);
    const teamId = G.userTeamId;
    const notes = Object.values(G.scoutingReports[teamId]).flatMap(report => report.qualitativeNotes);
    const originalClass = G.draftClass;
    beginContractDecisions();
    return { count:notes.length, masked:!notes.some(note => /ChipOnShoulder|OffFieldBaggage|WorkoutWarrior/.test(note)),
      sameClass:G.draftClass === originalClass,
      preserved:Object.values(G.scoutingReports[teamId]).some(report => report.qualitativeNotes.length) };
  })()`, context)));
  assert.ok(result.count > 0 && result.count <= 9);
  assert.equal(result.masked && result.sameClass && result.preserved, true);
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
    remainingUndrafted: 76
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
          const round = signing < 7 ? 3 : signing < 14 ? 4 :
            signing < 20 ? 5 : signing < 26 ? 6 : 7;
          if (!G.compensatoryTransactions) G.compensatoryTransactions = [];
          G.compensatoryTransactions.push({year, playerId:"compensatory_" + signing,
            playerName:"Fictional Player", fromTeamId:formerTeamId,
            toTeamId:8 + (signing % 24), apy:10, score:40 - signing, round});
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
  assert.equal(result.undrafted, 44);
  assert.equal(result.contractsValid, true);
  assert.equal(result.guaranteesValid, true);
  assert.equal(result.firstRoundOption, true);
  assert.equal(result.secondRoundOption, false);
  assert.deepEqual(result.userRoster, {
    active: 53, practice: 16, rookies: 7, capFinite: true, capUnderLimit: true
  });
});

test("compensatory transactions exclude releases and post-draft signings and cancel comparable gains", async () => {
    const context = await createGame();
    const result = JSON.parse(JSON.stringify(vm.runInContext(`(() => {
      G.phase = "OFFSEASON"; G.offseasonStage = "FREE_AGENCY";
      const make = (id, from, eligible) => ({id, name:id, previousTeamId:from,
        compensatoryEligible:eligible, compensatoryEligibleYear:G.year+1});
      const team = G.teams[0], other = G.teams[1], third = G.teams[2];
      recordCompensatorySigning(make("loss", 0, true), other, G.leagueBaseCap * 0.05);
      recordCompensatorySigning(make("gain", 2, true), team, G.leagueBaseCap * 0.06);
      recordCompensatorySigning(make("released", 0, false), other, G.leagueBaseCap * 0.1);
      const old = make("old", 0, true); old.compensatoryEligibleYear--;
      recordCompensatorySigning(old, other, G.leagueBaseCap * 0.1);
      recordCompensatorySigning(make("loss", 0, true), other, G.leagueBaseCap * 0.05);
      G.offseasonStage = "DRAFT";
      recordCompensatorySigning(make("late", 0, true), third, G.leagueBaseCap * 0.1);
      const tracker = getCompensatoryPickTracker(G.year + 1);
      return {count:G.compensatoryTransactions.length,
        canceled:tracker.teams[0].cancellations.length,
        awards:tracker.awards.filter(award => award.teamId === 0).length};
    })()`, context)));
    assert.deepEqual(result, {count:2, canceled:1, awards:0});
});

test("compensatory awards respect per-team and league limits and gain tiers", async () => {
  const context = await createGame();
  const result = JSON.parse(JSON.stringify(vm.runInContext(`(() => {
    G.compensatoryTransactions = [];
    for (let team = 0; team < 10; team++) {
      for (let i = 0; i < 5; i++) G.compensatoryTransactions.push({
        year:G.year+1, playerId:team+":"+i, playerName:"Fictional Player",
        fromTeamId:team, toTeamId:31, apy:15, score:30-i, round:3
      });
    }
    G.compensatoryTransactions.push({year:G.year+1, playerId:"low-gain",
      playerName:"Fictional Player", fromTeamId:30, toTeamId:0, apy:1, score:1, round:7});
    const tracker = getCompensatoryPickTracker(G.year+1);
    return {count:tracker.awards.length, max:Math.max(...G.teams.map(team =>
      tracker.awards.filter(award => award.teamId === team.id).length)),
      cancellations:tracker.teams[0].cancellations.length};
  })()`, context)));
  assert.deepEqual(result, {count:32, max:4, cancellations:0});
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
  const userTeamId = vm.runInContext("G.userTeamId", context);
  const cashBefore = vm.runInContext("G.teams[G.userTeamId].cash", context);
  vm.runInContext("G.phase = 'OFFSEASON'; G.offseasonStage = 'FREE_AGENCY'", context);

  assert.equal(vm.runInContext(`scoutProspect(${JSON.stringify(prospectId)})`, context), true);
  assert.equal(vm.runInContext(`interviewProspect(${JSON.stringify(prospectId)})`, context), true);
  assert.equal(vm.runInContext("G.teams[G.userTeamId].cash", context), cashBefore - 1.0);
  assert.equal(vm.runInContext("G.teams[G.userTeamId].interviewsRemaining", context), 14);
  assert.equal(vm.runInContext(`getProspectScoutingReport(${userTeamId}, ${JSON.stringify(prospectId)}).combineUnlocked`, context), true);
  assert.equal(vm.runInContext(`getProspectScoutingReport(${userTeamId}, ${JSON.stringify(prospectId)}).interviewed`, context), true);
  assert.equal(vm.runInContext(`getProspectScoutingReport(0, ${JSON.stringify(prospectId)}).interviewed`, context), false);
  assert.equal(vm.runInContext(`G.draftClass.find(p => p.id === ${JSON.stringify(prospectId)}).interviewed`, context), undefined);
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

test("loads v2 saves without changing player data or draft-pick ownership", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  const v2Game = JSON.parse(JSON.stringify(run("G")));
  const player = v2Game.teams[v2Game.userTeamId].roster[0];
  player.stats.games = 17;
  player.stats.penalties = 5;
  player.stats.penYds = 40;
  player.careerStats.games = 31;
  player.careerStats.penalties = 8;
  const pick = {
    year: 2027, round: 1, pick: 1, overall: 1,
    teamId: 7, originalTeamId: 0, origTeamId: 0,
    currentTeamId: 7, playerId: null
  };
  v2Game.draftPicks = [pick];
  context.v2Game = v2Game;
  await run("putSaveSlot(1, v2Game)");
  await run("loadSaveSlot(1)");

  assert.equal(run("G.schemaVersion"), 2);
  assert.equal(run("G.teams[G.userTeamId].roster[0].stats.games"), 17);
  assert.equal(run("G.teams[G.userTeamId].roster[0].careerStats.games"), 31);
  assert.equal(run("G.teams[G.userTeamId].roster[0].careerStats.penalties"), 8);
  assert.equal(run("G.draftPicks[0].originalTeamId"), 0);
  assert.equal(run("G.draftPicks[0].origTeamId"), 0);
  assert.equal(run("G.draftPicks[0].currentTeamId"), 7);
  assert.equal(run("G.draftPicks[0].teamId"), 7);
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
  assert.ok(league().teams.every(team => team.clinchStatus === null),
    "clinch status should reset at the offseason boundary");
  assert.equal(league().offseasonStage, "RESIGNING");
  assert.notEqual(league().playoffs.championId, null);
  assert.equal(league().champions[0].teamId, league().playoffs.championId);
  assert.deepEqual(Array.from(league().playoffs.rounds, round => round.length), [6, 4, 2, 1]);
  assert.ok(league().playoffs.rounds.flat().every(game => game.played));
  assert.match(vm.runInContext("viewPlayoffs()", context), /League Championship/);
  const pendingIds = Array.from(league().pendingContractDecisions);
  assert.ok(pendingIds.every(id => !league().freeAgents.some(player => player.id === id)),
    "expiring players should remain on the roster during contract decisions");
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
  vm.runInContext("if (G.gmProfile.jobOffer) acceptGmJobOffer(G.gmProfile.jobOffer.teamIds[0])", context);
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
  assert.equal(league().offseasonStage, "POST_DRAFT",
    "the camp roster recap should follow draft weekend");
  assert.match(vm.runInContext("viewHub()", context), /Post-Draft Recap &amp; Camp Roster/);
  assert.equal(vm.runInContext("runSummerCamp()", context), true);
  assert.equal(league().offseasonStage, "FINAL_ROSTER");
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

test("trade deadline permits offseason and Weeks 1-9 trades but locks Weeks 10-18 and playoffs", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`G.leagueBaseCap=10000;
    globalThis.team=G.teams[0]; globalThis.partner=G.teams[1];
    globalThis.player=team.roster[0]; globalThis.incoming=partner.roster[0];
    player.pos=incoming.pos='QB'; player.ovr=incoming.ovr=82;
    player.pot=incoming.pot=85; player.age=incoming.age=27;
    player.contract={yearsLeft:3,baseSalary:1,proratedBonus:0};
    incoming.contract={yearsLeft:3,baseSalary:1,proratedBonus:0};
    team.roster=[player]; partner.roster=[incoming];
    team.depthChart={}; partner.depthChart={};
    G.phase='REGULAR'; G.week=1;`);
  assert.equal(run("isTradeWindowOpen()"), true);
  run("G.week=9");
  assert.equal(run("tradePlayers(team,player,partner,incoming).accepted"), true);
  assert.deepEqual(JSON.parse(run(`JSON.stringify(Array.from({length:9},(_,index) => {
    G.phase='REGULAR'; G.week=index+10; return isTradeWindowOpen();
  }))`)), Array(9).fill(false));
  run("G.week=10");
  run("globalThis.lockedPick=team.draftPicks[0]");
  assert.equal(run("isTradeWindowOpen()"), false);
  assert.equal(run("tradePlayers(team,team.roster[0],partner,partner.roster[0]).accepted"), false);
  assert.equal(run("tradePlayers(team,team.roster[0],partner,partner.roster[0],false,globalThis.lockedPick,null).accepted"), false);
  assert.equal(run("globalThis.lockedPick.currentTeamId===team.id"), true);
  assert.match(run("viewTradeHub()"), /Trade Deadline Passed \(Reopens in Offseason\)/);
  assert.match(run("viewTradeHub()"), /disabled onclick="openPlayerTradeModal/);
  run("G.phase='POSTSEASON'");
  assert.equal(run("isTradeWindowOpen()"), false);
  assert.equal(run("tradePlayers(team,team.roster[0],partner,partner.roster[0]).accepted"), false);
  run("G.phase='CONTRACT_DECISIONS'");
  assert.equal(run("isTradeWindowOpen()"), true);
  run("G.phase='OFFSEASON'; G.offseasonStage='DRAFT'");
  assert.equal(run("isTradeWindowOpen()"), true);
  assert.equal(run("tradePlayers(team,team.roster[0],partner,partner.roster[0]).accepted"), true);
});

test("CPU deadline teams trade expiring veterans for draft picks in Weeks 7-9", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`G.leagueBaseCap=10000; G.phase='REGULAR'; G.week=7; G.userTeamId=31;
    globalThis.buyer=G.teams[0]; globalThis.seller=G.teams[1];
    buyer.wins=6; buyer.losses=4; seller.wins=2; seller.losses=8;
    G.teams.filter(team => team.id !== buyer.id && team.id !== seller.id).forEach(team => team.roster=[]);
    globalThis.starter=buyer.roster[0]; globalThis.replacement=buyer.roster[1];
    globalThis.veteran=seller.roster[0];
    for (const player of [starter,replacement,veteran]) {
      player.pos='WR'; player.squad='ACTIVE'; player.contract={yearsLeft:3,baseSalary:1,proratedBonus:0};
    }
    starter.ovr=90; starter.pot=92; starter.age=26;
    replacement.ovr=65; replacement.pot=70; replacement.age=24;
    veteran.ovr=88; veteran.pot=88; veteran.age=31; veteran.contract.yearsLeft=1;
    buyer.roster=[starter,replacement]; seller.roster=[veteran];
    buyer.depthChart={}; seller.depthChart={};
    globalThis.pick=buyer.draftPicks.find(candidate => candidate.round===1);`);
  assert.equal(run("simulateCpuDeadlineTrades(10)"), 0);
  assert.equal(run("simulateCpuDeadlineTrades(7)"), 1);
  assert.equal(run("seller.roster.includes(veteran)"), false);
  assert.equal(run("seller.roster.includes(replacement)"), true);
  assert.equal(run("seller.draftPicks.includes(globalThis.pick)"), true);
  assert.equal(run("buyer.draftPicks.includes(globalThis.pick)"), false);
});

test("playoff clinch evaluator conservatively identifies z, y, x, and e outcomes", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  const setRecords = (target, targetWins, equalWins, equalIds, higherId, higherWins, equalIdWins = equalWins) => {
    run(`G.phase='REGULAR'; G.week=12; G.schedule=[];
      G.teams.forEach(team => { team.wins=0; team.losses=12; team.clinchStatus=null; });
      G.teams.filter(team => team.conf==='Federal').forEach(team => team.wins=${equalWins});
      G.teams[${target}].wins=${targetWins};
      [${equalIds.join(",")}].forEach(id => G.teams[id].wins=${equalIdWins});
      ${higherId === null ? "" : `G.teams[${higherId}].wins=${higherWins};`}
      evaluatePlayoffClinchStatus();`);
  };
  setRecords(0, 12, 11, [], null, 0);
  assert.equal(run("G.teams[0].clinchStatus"), "z");
  run(`G.teams.forEach(team => { team.wins=0; team.losses=12; team.clinchStatus=null; });
    G.teams[0].wins=12;
    G.schedule=[Array.from({length:13}, () => ({homeId:0,awayId:1,played:false}))];
    evaluatePlayoffClinchStatus();`);
  assert.notEqual(run("G.teams[0].clinchStatus"), "z",
    "an opponent with enough remaining games must prevent a premature #1-seed clinch");
  setRecords(4, 12, 10, [], 0, 13);
  assert.equal(run("G.teams[4].clinchStatus"), "y");
  setRecords(8, 10, 0, [0,1,2,3,4,9], null, 0, 10);
  assert.equal(run("G.teams[8].clinchStatus"), "x");
  setRecords(15, 1, 8, [], null, 0);
  assert.equal(run("G.teams[15].clinchStatus"), "e");
  assert.match(run("viewLeague()"), /Eliminated/);
});

test("depth chart migration, manual moves, and auto-sort preserve natural positions", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`globalThis.team=G.teams[0];
    delete team.depthChart; delete team.subPackages; delete team.clinchStatus;
    delete team.lateSeasonYouthRotation; ensureTeamGameplayState(team);
    globalThis.wrs=team.roster.filter(player => player.pos==='WR' && player.squad==='ACTIVE');
    globalThis.veteran=wrs[0]; globalThis.young=wrs[1];
    team.roster.filter(player => player.pos==='WR').forEach(player => {
      player.ovr=50; player.pot=50; player.age=29;
    });
    veteran.ovr=80; veteran.pot=80; veteran.age=30;
    young.ovr=77; young.pot=95; young.age=24;
    team.depthChart=createDefaultDepthChart(team.roster);
    team.depthChart.WR=[veteran.id,young.id];
    globalThis.corner=team.roster.find(player => player.pos==='CB' && player.squad==='ACTIVE');
    globalThis.migration={depth:Boolean(team.depthChart),sub:Boolean(team.subPackages),rotation:team.lateSeasonYouthRotation,status:team.clinchStatus};`);
  assert.deepEqual(JSON.parse(run("JSON.stringify(migration)")), {
    depth: true, sub: true, rotation: "auto", status: null
  });
  assert.equal(run("moveDepthChartPlayer(team.id,'WR',young.id,-1)"), true);
  assert.equal(run("team.depthChart.WR[0]===young.id"), true);
  run("autoSortDepthChart(team.id,'best')");
  assert.equal(run("team.depthChart.WR[0]===veteran.id"), true);
  run("autoSortDepthChart(team.id,'youth')");
  assert.equal(run("team.depthChart.WR[0]===young.id"), true);
  assert.equal(run("assignDepthChartPosition(team.id,corner.id,'WR')"), true);
  assert.equal(run("team.depthChart.WR.includes(corner.id)"), true);
  run("autoSortDepthChart(team.id,'best')");
  assert.equal(run("team.depthChart.WR.includes(corner.id)"), false);
  assert.equal(run("team.depthChart.CB.includes(corner.id)"), true);
  assert.equal(run("resetDepthChartToCoachDefault(team.id)"), true);
  assert.match(run("viewDepthChart()"), /Situational &amp; Sub-Packages/);
  assert.match(run("viewDepthChart()"), /Auto-Sort: Develop Youth/);
});

test("sub-package specialists receive role-specific snaps and statistical opportunities", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`G.phase='REGULAR'; G.week=1;
    globalThis.off=G.teams[0]; globalThis.def=G.teams[1];
    off.roster=[genPlayer('QB'),genPlayer('RB'),genPlayer('RB'),genPlayer('RB'),
      genPlayer('WR'),genPlayer('WR'),genPlayer('WR'),genPlayer('WR'),genPlayer('TE')];
    def.roster=[genPlayer('DL'),genPlayer('DL'),genPlayer('LB'),genPlayer('LB'),
      genPlayer('CB'),genPlayer('CB'),genPlayer('CB'),genPlayer('CB'),genPlayer('S'),genPlayer('S')];
    off.roster.forEach(player => { player.squad='ACTIVE'; player.ovr=75; });
    def.roster.forEach(player => { player.squad='ACTIVE'; player.ovr=75; });
    off.depthChart=createDefaultDepthChart(off.roster); def.depthChart=createDefaultDepthChart(def.roster);
    globalThis.slot=off.roster.filter(player => player.pos==='WR')[3];
    globalThis.receivingBack=off.roster.filter(player => player.pos==='RB')[2];
    globalThis.nickel=def.roster.filter(player => player.pos==='CB')[3];
    globalThis.returner=off.roster.filter(player => player.pos==='WR')[0];
    off.subPackages.slotWR=slot.id; off.subPackages.thirdDownRB=receivingBack.id;
    def.subPackages.nickelCB=nickel.id; off.subPackages.kickReturner=returner.id;
    off.subPackages.puntReturner=returner.id;
    updateTeamSnapShares(off); updateTeamSnapShares(def);
    for (let i=0;i<250;i++) creditPossessionStats(off,def,true,false);
    creditReturnStats(off,'kickoff'); creditReturnStats(off,'punt');`);
  assert.ok(run("slot.stats.recTargets > 0 && slot.stats.rec > 0"));
  assert.ok(run("receivingBack.stats.recTargets > 0 && receivingBack.stats.rec > 0"));
  assert.ok(run("nickel.stats.tackles > 0"));
  assert.ok(run("slot.snapShare > 0 && receivingBack.snapShare > 0 && nickel.snapShare > 0"));
  assert.equal(run("returner.stats.kickReturns"), 1);
  assert.equal(run("returner.stats.puntReturns"), 1);
});

test("late-season auto rotation increases young backup shares after elimination or a Week 18 bye", async () => {
  const context = await createGame();
  const run = script => vm.runInContext(script, context);
  run(`globalThis.team=G.teams[0]; G.userTeamId=team.id;
    globalThis.veteran=team.roster.find(player=>player.pos==='RB');
    globalThis.young=team.roster.find(player=>player.pos==='RB' && player.id!==veteran.id);
    team.roster=[veteran,young]; veteran.age=30; young.age=24;
    team.depthChart={RB:[veteran.id,young.id]}; team.subPackages=createDefaultSubPackages();
    team.lateSeasonYouthRotation='auto'; G.phase='REGULAR'; G.week=14; team.clinchStatus='e';
    globalThis.baseVeteran=getPlayerSnapShare(team,veteran);
    globalThis.baseYoung=getPlayerSnapShare(team,young);
    G.week=15; updateTeamSnapShares(team);
    globalThis.eliminatedVeteran=veteran.snapShare; globalThis.eliminatedYoung=young.snapShare;
    globalThis.hubBanner=viewHub(); globalThis.chartBanner=viewDepthChart();
    G.week=18; team.clinchStatus='z'; updateTeamSnapShares(team);
    globalThis.seedVeteran=veteran.snapShare; globalThis.seedYoung=young.snapShare;
    team.lateSeasonYouthRotation='off'; updateTeamSnapShares(team);
    globalThis.offYoung=young.snapShare;`);
  assert.equal(run("baseVeteran"), 0.78);
  assert.equal(run("baseYoung"), 0.42);
  assert.equal(run("eliminatedVeteran"), 0.53);
  assert.equal(run("eliminatedYoung"), 0.67);
  assert.match(run("hubBanner"), /Eliminated from Playoffs — Youth Evaluation Rotation Active/);
  assert.match(run("chartBanner"), /Eliminated from Playoffs — Youth Evaluation Rotation Active/);
  assert.equal(run("seedVeteran"), 0.53);
  assert.equal(run("seedYoung"), 0.67);
  assert.equal(run("offYoung"), 0.42);
});
