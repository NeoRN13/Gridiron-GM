const PENALTY_TYPES = [
  { name:"False Start", yds:5, side:"OFF", pos:["OL","WR","TE","RB"], trait:"discipline" },
  { name:"Offensive Holding", yds:10, side:"OFF", pos:["OL","TE","WR"], trait:"technique" },
  { name:"Defensive Pass Interference", yds:15, side:"DEF", pos:["CB","S","LB"], trait:"awareness" },
  { name:"Roughing the Passer", yds:15, side:"DEF", pos:["DL","LB"], trait:"discipline" },
  { name:"Defensive Offsides", yds:5, side:"DEF", pos:["DL","LB"], trait:"discipline" },
  { name:"Illegal Contact", yds:5, side:"DEF", pos:["CB","S"], trait:"technique" }
];

const OWNER_MANDATES = ["Rebuild/Develop", "Playoff Contender", "Championship Run"];

const generatedRatingPlayers = new WeakSet();
let generatedRatingBatchDepth = 0;
const generatedPhysicalOffsets = {
  QB:[0, 0, -3], RB:[5, 5, 0], WR:[7, 5, -5], TE:[-2, -2, 4],
  OL:[-12, -8, 10], DL:[-7, -5, 8], LB:[0, 1, 4], CB:[8, 7, -5],
  S:[5, 5, 0], K:[-3, 0, -5], P:[-3, 0, -4], LS:[-8, -5, 4]
};
const generatedArchetypeStrengths = {
  "Field General":["SAC","MAC"], "Improviser":["SPD","AGI"],
  "Elusive Runner":["ELU","AGI"], "Bellcow Power":["BTK","STR"], "Receiving Back":["CAR","AGI"],
  "Slot/YAC":["RTE","AGI"], "Deep Threat":["SPD","REL"], "Possession":["CTH","RTE"],
  "Physical":["STR","REL"], "Receiving":["CTH","RTE"], "Blocking":["STR","REL"],
  "Hybrid":["CTH","REL"], "Zone Blocker":["PBK","AGI"], "Power Mauler":["RBK","STR"],
  "Speed Rusher":["FMV","SPD"], "Power Rusher":["PMV","STR"], "Run Stopper":["BSH","STR"],
  "Man-to-Man":["MCV","AGI"], "Zone Ballhawk":["ZCV","AWR"], "Box Enforcer":["BSH","STR"],
  "Edge Rusher":["FMV","SPD"], "Press Corner":["PRS","STR"], "Slot Defender":["MCV","AGI"],
  "Deep Safety":["ZCV","SPD"], "Power Kicker":["KPW"], "Precision Kicker":["KAC"],
  "Clutch Kicker":["KAC","AWR"], "Power Punter":["KPW"], "Directional Punter":["KAC"],
  "Hangtime Specialist":["KPW"], "Precision Snapper":["AWR"], "Blocking Snapper":["STR"],
  "Veteran Snapper":["AWR"]
};

function initializeGeneratedRatings(player, rookie = false) {
  const warrior = player.hiddenTraits && player.hiddenTraits.includes("WorkoutWarrior");
  const minimum = rookie && !warrior ? Math.min(99, player.ovr + 7) : player.ovr;
  player.pot = Math.min(99, player.ovr + 20, Math.max(minimum, player.pot));
  const strengths = generatedArchetypeStrengths[player.archetype] || [];
  const offsets = generatedPhysicalOffsets[player.pos] || [0, 0, 0];
  const rating = (key, offset = 0, maximum = 99) => {
    let hash = 2166136261;
    for (const char of `${player.id}:${key}`) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0;
    return Math.max(40, Math.min(maximum, player.ovr + offset + (hash % 7) - 3 +
      (strengths.includes(key) ? 5 : 0)));
  };
  const details = {
    SPD:rating("SPD", offsets[0]), AGI:rating("AGI", offsets[1]),
    STR:rating("STR", offsets[2]), STA:rating("STA", 5),
    AWR:player.awareness, DUR:player.durability
  };
  (DETAIL_POSITION_RATINGS[player.pos] || []).forEach(key => { details[key] = rating(key, 0, 96); });
  player.detailRatings = details;
  player.baselineRatings = { ...details };
}

// data.js owns generation; defer the final pass until its OVR and archetype adjustments are complete.
const originalGenPlayer = genPlayer;
genPlayer = function(pos, isRookie = false, tier = "depth", names) {
  const player = originalGenPlayer(pos, isRookie, tier, names);
  initializeGeneratedRatings(player, isRookie);
  if (generatedRatingBatchDepth) generatedRatingPlayers.add(player);
  return player;
};

const originalGenDraftProspect = genDraftProspect;
genDraftProspect = function(year, projectedRound, projectedPick, names) {
  const player = originalGenDraftProspect(year, projectedRound, projectedPick, names);
  initializeGeneratedRatings(player, true);
  return player;
};

const originalGenDraftClass = genDraftClass;
genDraftClass = function(year, names) {
  const players = originalGenDraftClass(year, names);
  players.forEach(player => {
    initializeGeneratedRatings(player, true);
    generatedRatingPlayers.delete(player);
  });
  return players;
};

function withGeneratedRatingBatch(action) {
  generatedRatingBatchDepth++;
  try { return action(); }
  finally { generatedRatingBatchDepth--; }
}

const originalInitNewLeague = initNewLeague;
initNewLeague = function(userTeamIdx, settings) {
  return withGeneratedRatingBatch(() => originalInitNewLeague(userTeamIdx, settings));
};

const originalEnsureInitialFreeAgents = ensureInitialFreeAgents;
ensureInitialFreeAgents = function(state) {
  return withGeneratedRatingBatch(() => originalEnsureInitialFreeAgents(state));
};

const originalEnsureBaselineRatings = ensureBaselineRatings;
ensureBaselineRatings = function(state) {
  if (state) {
    [...(state.teams || []).flatMap(team => team.roster || []), ...(state.freeAgents || []),
      ...(state.draftClass || [])].forEach(player => {
      if (!generatedRatingPlayers.has(player)) return;
      initializeGeneratedRatings(player, Boolean(player.draftYear));
      generatedRatingPlayers.delete(player);
    });
  }
  return originalEnsureBaselineRatings(state);
};

function ensureSettingsDefaults(state) {
  if (!state.settings || typeof state.settings !== "object" || Array.isArray(state.settings)) state.settings = {};
  const settings = state.settings;
  const keys = Object.keys(GM_DIFFICULTY_PRESETS.executive).filter(key => key !== "label");
  const presetId = Object.prototype.hasOwnProperty.call(GM_DIFFICULTY_PRESETS, settings.difficultyPreset)
    ? settings.difficultyPreset : "executive";
  const selected = GM_DIFFICULTY_PRESETS[presetId];
  keys.forEach(key => {
    const valid = Object.values(GM_DIFFICULTY_PRESETS).some(preset => preset[key] === settings[key]);
    if (!valid) settings[key] = selected[key];
  });
  const matchesSelected = keys.every(key => settings[key] === selected[key]);
  settings.difficultyPreset = settings.difficultyPreset === "custom" || !matchesSelected ? "custom" : presetId;
  return settings;
}

function getDisplayedPlayerOvr(player, viewerTeamId, settings) {
  const base = player.isMaskedSleeper ? player.maskedOvr : player.ovr;
  if (player.isMaskedSleeper) return base;
  const mode = settings.showExactOvr;
  const viewer = G && G.teams && G.teams.find(team => team.id === viewerTeamId);
  const own = Boolean(viewer && viewer.roster.some(member => member.id === player.id));
  if (mode === "all" || (mode === "own_roster" && own)) return base;
  const seed = `${player.id}:${G ? G.year : 0}:${G ? G.week : 0}`;
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) hash = Math.imul(hash ^ seed.charCodeAt(i), 16777619) >>> 0;
  const magnitude = own ? hash % 4 : 6 + hash % 7;
  let direction = (hash >>> 4) % 2 ? 1 : -1;
  if (base + direction * magnitude > 99 || base + direction * magnitude < 0) direction *= -1;
  return base + direction * magnitude;
}

function getSleeperScoutingOvr(player) {
  return player.isMaskedSleeper ? player.maskedOvr : player.ovr;
}

function revealEligibleSleepers(state) {
  const settings = ensureSettingsDefaults(state);
  const players = [...state.teams.flatMap(team => team.roster), ...(state.freeAgents || [])];
  const seen = new Set();
  players.forEach(player => {
    if (!player.isMaskedSleeper || !Number.isInteger(player.draftedBy) || seen.has(player.id)) return;
    seen.add(player.id);
    const seasonStarted = state.year >= player.draftYear && state.phase !== "OFFSEASON" &&
      state.phase !== "CONTRACT_DECISIONS";
    const eligible = settings.sleeperRevealPhase === "draft" ||
      (settings.sleeperRevealPhase === "post_camp" && (state.year > player.draftYear || seasonStarted ||
        (state.phase === "OFFSEASON" && state.offseasonStage === "FINAL_ROSTER" &&
          state.teams.some(team => team.campWearYear === player.draftYear)))) ||
      (settings.sleeperRevealPhase === "week_4" && (state.year > player.draftYear ||
        (seasonStarted && (state.phase !== "REGULAR" || state.week >= 4))));
    if (!eligible) return;
    player.isMaskedSleeper = false;
    const team = state.teams.find(candidate => candidate.roster.some(member => member.id === player.id)) ||
      state.teams.find(candidate => candidate.id === player.draftedBy);
    state.news.unshift(`${team.city} ${team.name} discovered ${player.pos} ${player.name} is a hidden talent.`);
  });
}

function ownerMandateMet(team) {
  const madePlayoffs = Boolean(G.playoffs && Object.values(G.playoffs.seeds).some(entries =>
    entries.some(entry => entry.teamId === team.id)));
  const champion = Boolean(G.playoffs && G.playoffs.championId === team.id);
  return team.owner.mandate === "Championship Run" ? champion :
    team.owner.mandate === "Playoff Contender" ? madePlayoffs : team.wins >= 6;
}

function ownerPolicy(owner) {
  return OWNER_POLICIES[owner.archetype === "Win-Now" ? "Win-Now Meddler" : owner.archetype];
}

function ensureFrontOffice() {
  if (!Array.isArray(G.staffCandidates)) G.staffCandidates = [];
  if (!Number.isInteger(G.staffCandidateNextId)) G.staffCandidateNextId = 1;
  G.teams.forEach(team => {
    if (!Number.isFinite(team.owner.seasonOpeningCash)) team.owner.seasonOpeningCash = team.cash;
    if (!Number.isFinite(team.owner.staffBuyouts)) team.owner.staffBuyouts = 0;
    if (!Number.isFinite(team.owner.staffAdvance)) team.owner.staffAdvance = 0;
    if (!team.owner.mandate) generateOwnerMandate(team, G.phase === "OFFSEASON" ? G.year + 1 : G.year);
  });
}

function generateOwnerMandate(team, year) {
  const active = team.roster.filter(player => player.squad === "ACTIVE")
    .sort((a, b) => b.ovr - a.ovr).slice(0, 22);
  const ovr = active.length ? active.reduce((sum, player) => sum + player.ovr, 0) / active.length : 60;
  let tier = ovr >= 82 ? 2 : ovr >= 75 ? 1 : 0;
  if (team.owner.archetype === "Win-Now Meddler" || team.owner.archetype === "Win-Now") tier = Math.min(2, tier + 1);
  if (team.owner.archetype === "Patient Builder") tier = Math.max(0, tier - 1);
  team.owner.mandate = OWNER_MANDATES[tier];
  team.owner.mandateYear = year;
}

function overrideOwnerMandate(mandate) {
  const team = G.teams[G.userTeamId];
  const owner = team.owner;
  const year = G.year + 1;
  if (G.phase !== "OFFSEASON" || getGmModifier("mandateOverride") <= 0 ||
      owner.mandateYear !== year || owner.mandateOverrideYear === year ||
      !OWNER_MANDATES.includes(mandate) || mandate === owner.mandate) return false;
  owner.mandate = mandate;
  owner.mandateOverrideYear = year;
  return true;
}

function evaluateOwnerSeason(team) {
  const owner = team.owner;
  if (owner.lastEvaluatedYear === G.year) return;
  const met = ownerMandateMet(team);
  const earnedIncentives = team.roster.reduce((sum, player) => sum + getEarnedIncentives(player), 0);
  const profitable = team.cash - getAnnualStaffCost(team.staff) - earnedIncentives -
    owner.staffAdvance >= owner.seasonOpeningCash;
  const compliant = getAnnualStaffCost(team.staff) + owner.staffBuyouts <= owner.annualStaffBudget;
  const modifier = team.id === G.userTeamId ? getGmModifier("approval") : 0;
  const rewardMultiplier = 1 + modifier / 20;
  const protectionMultiplier = Math.max(0.5, 1 - modifier / 40);
  const mandateChange = met ? 12 : -(14 - owner.patience);
  const changes = [mandateChange, profitable ? 4 : -4, compliant ? 3 : -8];
  const change = changes.reduce((sum, value) =>
    sum + value * (value > 0 ? rewardMultiplier : protectionMultiplier), 0);
  owner.approval = Math.max(0, Math.min(100, Math.round(owner.approval + change)));
  if (owner.approval >= 75) owner.annualStaffBudget = round1(owner.annualStaffBudget * 1.05);
  owner.lastEvaluatedYear = G.year;
}

function generateStaffMarket() {
  const usedNames = getReservedPlayerNames(G);
  G.teams.flatMap(team => [
    team.owner.name, team.staff.hc && team.staff.hc.name, team.staff.oc && team.staff.oc.name,
    team.staff.dc && team.staff.dc.name, team.staff.stCoord && team.staff.stCoord.name,
    team.staff.headPhysio && team.staff.headPhysio.name, team.staff.headScout && team.staff.headScout.name,
    ...team.staff.assistantPhysios.map(member => member.name),
    ...team.staff.regionalScouts.map(member => member.name)
  ]).forEach(name => { if (name) usedNames.add(name); });
  const names = FIRST_NAMES.flatMap(first => LAST_NAMES.map(last => `${first} ${last}`))
    .filter(name => !usedNames.has(name));
  const minimumSalary = {
    "HC":5.5, "OC":2, "DC":2, "ST Coord":1.2,
    "Head Physio":0.8, "Assistant Physio":0.8, "Head Scout":0.5, "Regional Scout":0.5
  };
  G.staffCandidates = [];
  Object.entries(STAFF_ROLES).forEach(([role, config]) => {
    for (let index = 0; index < 38; index++) {
      if (!names.length) throw new Error("Not enough unique fictional staff names for the hiring market.");
      const member = ["hc","oc","dc","stCoord"].includes(config.key) ? createCoachStaff(config.key) :
        role.includes("Physio") ? createMedicalStaff() : createScoutStaff(null);
      if (index < 32) {
        member.salary = minimumSalary[role];
        member.rating = Math.min(member.rating, 70);
      }
      member.name = names.splice(rand(0, names.length - 1), 1)[0];
      member.id = G.staffCandidateNextId++;
      member.role = role;
      member.preferredScheme = member.preferredScheme || pick(TEAM_SCHEMES.offense);
      member.personnelPrefs = member.personnelPrefs || createPersonnelPreferences();
      member.specialty = member.rehabSpecialty || member.positionSpecialty || member.preferredScheme;
      G.staffCandidates.push(member);
    }
  });
  G.staffMarketYear = G.year + 1;
}

function hireStaffMember(teamId, role, candidateId) {
  const team = G.teams[teamId];
  const config = STAFF_ROLES[role];
  const candidate = G.staffCandidates && G.staffCandidates.find(member => member.id === candidateId && member.role === role);
  if (!team || !config || !candidate) return false;
  const slots = config.max > 1 ? team.staff[config.key] : (team.staff[config.key] ? [team.staff[config.key]] : []);
  if (slots.length >= config.max) return false;
  const payroll = round1(getAnnualStaffCost(team.staff) + candidate.salary);
  const policy = ownerPolicy(team.owner);
  if (!policy || payroll + team.owner.staffBuyouts > round1(team.owner.annualStaffBudget * policy.overBudget) ||
      team.cash < payroll) return false;
  if (payroll + team.owner.staffBuyouts > team.owner.annualStaffBudget) {
    team.owner.approval = Math.max(0, team.owner.approval - 3);
  }
  const member = { ...candidate };
  delete member.id;
  delete member.role;
  if (role === "Regional Scout") member.assignedRegion =
    STAFF_REGIONS.find(region => !slots.some(scout => scout.assignedRegion === region)) || STAFF_REGIONS[0];
  if (config.max > 1) team.staff[config.key].push(member);
  else team.staff[config.key] = member;
  G.staffCandidates.splice(G.staffCandidates.indexOf(candidate), 1);
  return true;
}

function fireStaffMember(teamId, role, slotIndex = 0) {
  const team = G.teams[teamId];
  const config = STAFF_ROLES[role];
  if (!team || !config || !Number.isInteger(slotIndex) ||
      slotIndex < 0 || (config.max === 1 && slotIndex !== 0)) return false;
  const member = config.max > 1 ? team.staff[config.key][slotIndex] : team.staff[config.key];
  if (!member) return false;
  const policy = ownerPolicy(team.owner);
  if (!policy) return false;
  const buyout = round1(member.salary * Math.max(0, member.contractYears) * policy.buyout);
  if (team.cash < buyout || getAnnualStaffCost(team.staff) - member.salary + team.owner.staffBuyouts + buyout >
      round1(team.owner.annualStaffBudget * policy.overBudget)) return false;
  team.cash = round1(team.cash - buyout);
  team.owner.staffBuyouts = round1(team.owner.staffBuyouts + buyout);
  if (getAnnualStaffCost(team.staff) - member.salary + team.owner.staffBuyouts > team.owner.annualStaffBudget) {
    team.owner.approval = Math.max(0, team.owner.approval - 3);
  }
  if (config.max > 1) team.staff[config.key].splice(slotIndex, 1);
  else team.staff[config.key] = null;
  return true;
}

function assignRegionalScout(teamId, slotIndex, region) {
  const team = G.teams[teamId];
  if (!team || !Number.isInteger(slotIndex) || !team.staff.regionalScouts[slotIndex] ||
      !STAFF_REGIONS.includes(region)) return false;
  team.staff.regionalScouts[slotIndex].assignedRegion = region;
  return true;
}

function requestOwnerStaffSupport(teamId) {
  const team = G.teams[teamId];
  if (G.phase !== "OFFSEASON" || !team) return false;
  const vacancies = Object.entries(STAFF_ROLES).filter(([, config]) => config.max === 1 && !team.staff[config.key]);
  if (!vacancies.length) return false;
  let payroll = getAnnualStaffCost(team.staff);
  for (const [role] of vacancies) {
    const candidates = G.staffCandidates.filter(candidate => candidate.role === role)
      .sort((a, b) => a.salary - b.salary);
    if (!candidates.length) return false;
    payroll = round1(payroll + candidates[0].salary);
  }
  const requiredBudget = round1(payroll + team.owner.staffBuyouts);
  const advance = round1(Math.max(0, payroll - team.cash));
  if (!advance && requiredBudget <= team.owner.annualStaffBudget) return false;
  team.owner.annualStaffBudget = Math.max(team.owner.annualStaffBudget, requiredBudget);
  team.owner.staffAdvance = round1(team.owner.staffAdvance + advance);
  team.cash = round1(team.cash + advance);
  const penalty = { "Big Spender":2, "Patient Builder":3, "Win-Now Meddler":4, "Win-Now":4, "Penny Pincher":5 };
  team.owner.approval = Math.max(0, team.owner.approval - penalty[team.owner.archetype]);
  G.news.unshift(`${team.city}'s owner approved essential staff funding: ${fmtM(advance)} repayable at season end.`);
  return true;
}

function fillCpuStaff(includeUser = false) {
  G.teams.filter(team => includeUser || team.id !== G.userTeamId).forEach(team => {
    Object.entries(STAFF_ROLES).filter(([, config]) => config.max === 1).forEach(([role, config]) => {
      if (team.staff[config.key]) return;
      const candidates = G.staffCandidates.filter(candidate => candidate.role === role)
        .sort((a, b) => a.salary - b.salary);
      if (!candidates.some(candidate => hireStaffMember(team.id, role, candidate.id)) &&
          team.id !== G.userTeamId && requestOwnerStaffSupport(team.id)) {
        candidates.some(candidate => hireStaffMember(team.id, role, candidate.id));
      }
    });
  });
}

function awardGmXp(amount) {
  ensureGmCareer();
  const gm = G.gmProfile;
  gm.gmXp += amount;
  while (gm.gmXp >= gm.gmLevel * 100) {
    gm.gmXp -= gm.gmLevel * 100;
    gm.gmLevel++;
    gm.skillPoints++;
  }
}

function unlockGmSkill(key) {
  const gm = G.gmProfile;
  for (const [branch, skills] of Object.entries(GM_SKILL_TREE)) {
    const index = skills.findIndex(skill => skill.key === key);
    if (index < 0) continue;
    const cross = branch !== gm.background;
    const cost = cross ? GM_CROSS_SKILL_COSTS[index] : 0;
    if (gm.unlockedSkills.includes(key) || gm.skillPoints < 1 ||
        (cross && index >= 3) || (index > 0 && !gm.unlockedSkills.includes(skills[index - 1].key)) ||
        gm.personalNetWorth < cost) return false;
    gm.skillPoints--;
    gm.personalNetWorth = Math.round((gm.personalNetWorth - cost) * 100) / 100;
    if (cost) gm.personalLedger.push({ year:G.year, skill:key, expense:cost });
    gm.unlockedSkills.push(key);
    if (skills[index].modifier === "interviews") G.teams[G.userTeamId].interviewsRemaining += skills[index].amount;
    return true;
  }
  return false;
}

function hireGmProtege(details) {
  const gm = G.gmProfile;
  if (gm.age < 65 || gm.protege || !details || typeof details.name !== "string" ||
      !details.name.trim() || details.name.trim().length > 60 || !Number.isInteger(details.age) ||
      details.age < 18 || details.age >= gm.age ||
      !Object.prototype.hasOwnProperty.call(GM_SKILL_TREE, details.background)) return false;
  gm.protege = { name:details.name.trim(), age:details.age, background:details.background, mentorshipYears:0 };
  return true;
}

function retireGm(selectedSkills) {
  const gm = G.gmProfile;
  if (gm.age < 68 || !gm.protege || G.phase !== "OFFSEASON" || gm.lastAccountedYear !== G.year ||
      !Array.isArray(selectedSkills) || selectedSkills.length > 2 ||
      new Set(selectedSkills).size !== selectedSkills.length ||
      selectedSkills.some(key => !gm.unlockedSkills.includes(key))) return false;
  const protege = gm.protege;
  const oldInterviews = Math.floor(getGmModifier("interviews"));
  G.gmLineage.push(JSON.parse(JSON.stringify(gm)));
  const next = createGmProfile({ name:protege.name, age:protege.age, background:protege.background,
    generation:gm.generation + 1, teamId:G.userTeamId });
  next.personalNetWorth = Math.round(gm.personalNetWorth * 50) / 100;
  next.lastAccountedYear = gm.lastAccountedYear;
  next.jobOffer = gm.jobOffer;
  next.legacyPerks = selectedSkills.slice();
  selectedSkills.forEach(key => { next.legacyStrength[key] = Math.min(1, protege.mentorshipYears / 5); });
  G.gmProfile = next;
  G.teams[G.userTeamId].interviewsRemaining = Math.max(0, G.teams[G.userTeamId].interviewsRemaining +
    Math.floor(getGmModifier("interviews")) - oldInterviews);
  G.gmOwner.approval = G.teams[G.userTeamId].owner.approval;
  G.news.unshift(`${next.name} begins generation ${next.generation} as general manager.`);
  return true;
}

function acceptGmJobOffer(teamId) {
  const gm = G.gmProfile;
  const offer = gm.jobOffer;
  if (!offer || !offer.teamIds.includes(teamId)) return false;
  const changedTeam = G.userTeamId !== teamId;
  const previousTeam = G.teams[G.userTeamId];
  if (changedTeam) {
    const used = Object.values((G.scoutingReports || {})[previousTeam.id] || {}).filter(report => report.interviewed).length;
    previousTeam.interviewsRemaining = Math.max(0, 15 - used);
  }
  G.userTeamId = teamId;
  gm.teamId = teamId;
  if (changedTeam) {
    const used = Object.values((G.scoutingReports || {})[teamId] || {}).filter(report => report.interviewed).length;
    G.teams[teamId].interviewsRemaining = Math.max(0, 15 + Math.floor(getGmModifier("interviews")) - used);
  }
  gm.contract = { ...offer.contract };
  gm.jobOffer = null;
  G.gmOwner.approval = G.teams[teamId].owner.approval;
  G.gmOwner.directive = G.teams[teamId].owner.mandate;
  if (changedTeam && G.phase === "OFFSEASON") fillCpuStaff();
  if (changedTeam && G.phase === "OFFSEASON" && G.offseasonStage === "DRAFT") {
    G.draftTradeOffers = [];
    if (!simulateAIDraftPicks()) throw new Error("Unable to advance the draft after changing GM jobs.");
  }
  return true;
}

function accountGmSeason() {
  ensureGmCareer();
  ensureFrontOffice();
  const gm = G.gmProfile;
  if (gm.lastAccountedYear === G.year) return false;
  const team = G.teams[G.userTeamId];
  G.teams.forEach(evaluateOwnerSeason);
  const playoffGames = G.playoffs ? G.playoffs.rounds.flat().filter(game =>
    game.played && (game.homeId === team.id || game.awayId === team.id)) : [];
  const playoffWins = playoffGames.filter(game => game.winnerId === team.id).length;
  const madePlayoffs = Boolean(G.playoffs && Object.values(G.playoffs.seeds).some(entries =>
    entries.some(entry => entry.teamId === team.id)));
  const champion = Boolean(G.playoffs && G.playoffs.championId === team.id);
  const salary = gm.contract.yearsRemaining > 0 ? gm.contract.annualSalary : 0;
  const bonus = (madePlayoffs ? gm.contract.playoffBonus : 0) + (champion ? gm.contract.champBonus : 0);
  const net = Math.round((salary * (1 - GM_PERSONAL_OVERHEAD_RATE) + bonus) * 100) / 100;
  gm.personalNetWorth = Math.round((gm.personalNetWorth + net) * 100) / 100;
  gm.personalLedger.push({ year:G.year, salary, overhead:Math.round(salary * GM_PERSONAL_OVERHEAD_RATE * 100) / 100, bonus, net });
  gm.contract.yearsRemaining = Math.max(0, gm.contract.yearsRemaining - 1);
  gm.careerStats.wins += team.wins;
  gm.careerStats.losses += team.losses;
  gm.careerStats.playoffWins += playoffWins;
  gm.careerStats.championships += champion ? 1 : 0;
  gm.careerStats.seasons++;
  const directiveMet = ownerMandateMet(team);
  awardGmXp(team.wins * 10 + (directiveMet ? 30 : 0));
  G.gmOwner.approval = team.owner.approval;
  G.gmOwner.directive = team.owner.mandate;
  gm.age++;
  if (gm.protege) { gm.protege.age++; gm.protege.mentorshipYears++; }
  gm.lastAccountedYear = G.year;
  if (team.owner.approval < 20 && ensureSettingsDefaults(G).ownerFiring) {
    gm.jobOffer = { type:"new-team", teamIds:G.teams.filter(t => t.id !== team.id).slice(0, 3).map(t => t.id),
      contract:{ annualSalary:1.5, yearsRemaining:3, playoffBonus:0.5, champBonus:1 } };
  } else if (gm.contract.yearsRemaining === 0) {
    gm.jobOffer = { type:"extension", teamIds:[team.id],
      contract:{ annualSalary:2.5, yearsRemaining:3, playoffBonus:0.5, champBonus:1 } };
  }
  if (gm.age >= 75) {
    if (!gm.protege) hireGmProtege({ name:`${gm.name.slice(0, 35)} Successor ${gm.generation + 1}`, age:35, background:gm.background });
    retireGm(gm.unlockedSkills.slice(0, 2));
  }
  return true;
}

function discoverChipProspect(player) {
  if (!player.hiddenTraits || !player.hiddenTraits.includes("ChipOnShoulder") || player.chipDiscovered) return;
  player.chipDiscovered = true;
  G.chipDiscoveryYear = G.draftClass && G.draftClass.length
    ? G.draftClass[0].draftYear : G.year + 1;
  G.freeAgents = (G.freeAgents || []).filter(candidate =>
    candidate.id === player.id || !candidate.undraftedFreeAgent || candidate.chipDiscovered ||
    !candidate.hiddenTraits || !candidate.hiddenTraits.includes("ChipOnShoulder"));
}

function ageUnfoundChipFreeAgents(nextYear) {
  G.freeAgents = G.freeAgents.filter(player => {
    if (!player.undraftedFreeAgent || !player.hiddenTraits ||
        !player.hiddenTraits.includes("ChipOnShoulder") || player.chipDiscovered) return true;
    player.age++;
    return nextYear - player.draftYear < 3;
  });
}

function getSeasonDevelopmentGain(player, team) {
  const coachBonus = ((team.staff.hc ? team.staff.hc.rating : 60) - 75) * 0.05;
  const traitBonus = { Elite: 2, High: 1, Normal: 0, Limited: -1 }[player.developmentTrait] || 0;
  const growth = Math.max(0, rand(1, 4) + coachBonus + traitBonus);
  if (player.hiddenTraits && player.hiddenTraits.includes("OffFieldBaggage") &&
      player.suspensionYear === G.year) return 0;
  return Math.round(growth * (player.hiddenTraits && player.hiddenTraits.includes("ChipOnShoulder") ? 1.5 : 1));
}

const PROGRESSION_ATTRIBUTES = ["speed", "acceleration", "agility", "strength", "technique", "awareness"];
const PROGRESSION_PHYSICAL = ["speed", "acceleration", "agility", "strength"];

function progressionClamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function developDetailedRatings(player, amount, onField = false) {
  ensurePlayerBaselineRatings(player);
  (DETAIL_POSITION_RATINGS[player.pos] || []).forEach(key => {
    player.detailRatings[key] = progressionClamp(player.detailRatings[key] + amount, 40, 99);
  });
  if (onField && Number.isFinite(player.technique)) {
    player.technique = progressionClamp(player.technique + amount, 40, 99);
  }
}

function applySnapDevelopment(state, week) {
  if (![6, 12].includes(week)) return;
  state.teams.forEach(team => team.roster.forEach(player => {
    const marker = `${state.year}:${week}`;
    if (!Array.isArray(player.detailDevelopmentCheckpoints)) player.detailDevelopmentCheckpoints = [];
    if (player.detailDevelopmentCheckpoints.includes(marker)) return;
    player.detailDevelopmentCheckpoints.push(marker);
    const snaps = ensureStats(player).snaps;
    const games = Math.max(1, team.wins + team.losses);
    if (player.squad === "ACTIVE" && player.age <= 28 && snaps / (games * 65) >= 0.6) {
      developDetailedRatings(player, 1, true);
    }
  }));
}

function getPlayerPotential(player) {
  return progressionClamp(Number.isFinite(player.truePotential) ? player.truePotential :
    Number.isFinite(player.pot) ? player.pot : 99, 40, 99);
}

function getEffectiveOvr(player) {
  return progressionClamp(player.ovr + (player.effectiveOVRModifier || 0), 40, getPlayerPotential(player));
}

function ensureProgressionAttributes(player) {
  if (!player.motivationArchetype) player.motivationArchetype = generateMotivationArchetype();
  ensureContractTraits(player);
  if (!player.progressionBaseline) {
    PROGRESSION_ATTRIBUTES.forEach(key => {
      if (!Number.isFinite(player[key])) player[key] = player.ovr;
    });
    player.progressionBaseline = {
      ovr: progressionClamp(player.ovr, 40, getPlayerPotential(player)),
      attributes: Object.fromEntries(PROGRESSION_ATTRIBUTES.map(key => [key, player[key]]))
    };
  }
}

function calculateProgressionOvr(player) {
  const baseline = player.progressionBaseline;
  const movement = PROGRESSION_ATTRIBUTES.reduce((total, key) =>
    total + player[key] - baseline.attributes[key], 0) / PROGRESSION_ATTRIBUTES.length;
  return progressionClamp(Math.round(baseline.ovr + movement), 40, getPlayerPotential(player));
}

function getProgressionCoach(team, pos) {
  if (!team || !team.staff) return 60;
  const role = ["QB", "RB", "WR", "TE", "OL"].includes(pos) ? "oc" :
    ["DL", "EDGE", "LB", "CB", "S"].includes(pos) ? "dc" : "stCoord";
  return team.staff[role] ? team.staff[role].rating : 60;
}

// Progression uses a bounded games-and-depth proxy for playing time.
function getProgressionPlayingTime(player, team) {
  if (!team || player.squad !== "ACTIVE") return 0;
  const games = Math.max(1, Math.min(17, team.wins + team.losses || 17));
  const participation = progressionClamp((ensureStats(player).games || 0) / games, 0, 1);
  const peers = team.roster.filter(p => p.squad === "ACTIVE" && p.pos === player.pos)
    .sort((a, b) => b.ovr - a.ovr);
  const starterSlots = { QB:1, RB:1, WR:3, TE:1, OL:5, DL:4, EDGE:2, LB:3, CB:2, S:2, K:1, P:1, LS:1 };
  const rank = peers.indexOf(player);
  const depth = rank < (starterSlots[player.pos] || 1) ? 1 : 0.45;
  return participation * depth;
}

function hasProgressionMentor(player, team) {
  return Boolean(team && team.roster.some(other => other !== player && other.pos === player.pos &&
    Array.isArray(other.traits) && other.traits.includes("Mentor")));
}

function progressionPerformance(player) {
  const s = ensureStats(player);
  if (player.pos === "QB") return s.passYds + s.passTD * 20 - s.ints * 20;
  if (player.pos === "RB") return s.rushYds + s.recYds + (s.rushTD + s.recTD) * 20;
  if (["WR", "TE"].includes(player.pos)) return s.recYds + s.recTD * 20;
  if (["DL", "EDGE", "LB", "CB", "S"].includes(player.pos))
    return s.tackles + s.sacks * 8 + s.defInts * 15;
  return s.games;
}

function addProgressionTrait(player, trait, changes) {
  if (player.traits.includes(trait) || player.traits.length >= 4) return;
  player.traits.push(trait);
  changes.push(`+${trait}`);
}

function progressionDeclineAge(pos) {
  if (pos === "RB") return 27;
  if (["WR", "CB", "S", "EDGE", "LB"].includes(pos)) return 29;
  if (["OL", "DL", "TE"].includes(pos)) return 31;
  return 34;
}

function isTopTenExtension(player, contract) {
  const apy = contract.baseSalary + contract.proratedBonus + getContractRosterAndWorkoutBonus(contract);
  const higher = G.teams.flatMap(team => team.roster).filter(peer => peer.id !== player.id &&
    peer.pos === player.pos && peer.squad === "ACTIVE" && peer.contract &&
    getPlayerContractCapHit(peer) > apy).length;
  return higher < 10;
}

function runPlayerProgression(player, team, year, topPerformers, random = Math.random, mentorAvailable = null) {
  ensureProgressionAttributes(player);
  ensurePlayerBaselineRatings(player);
  const before = player.ovr;
  const beforeEffective = getEffectiveOvr(player);
  const beforeAttributes = Object.fromEntries(PROGRESSION_ATTRIBUTES.map(key => [key, player[key]]));
  const tags = [], traitChanges = [];
  const shield = player.eliteLongevityShield || before >= 92 ||
    (player.allProHonors || 0) >= 2 || (player.proBowlHonors || 0) >= 4;
  if (shield) { player.eliteLongevityShield = true; tags.push("Hall-of-Fame Longevity"); }
  const coach = getProgressionCoach(team, player.pos);
  const mentor = player.age <= 24 && (mentorAvailable === null
    ? hasProgressionMentor(player, team) : mentorAvailable);
  const share = getProgressionPlayingTime(player, team);
  const top = topPerformers.has(player.id);
  const timeScale = share >= 0.70 ? (top ? 1.25 : 1) : share >= 0.30 ? 0.65 :
    coach >= 85 || mentor ? 0.5 : 0.25;
  const coachScale = progressionClamp(1 + (coach - 75) / 100, 0.75, 1.25);
  const traitScale = player.draftYear && year <= player.draftYear ? 1 :
    (player.hiddenTraits || []).some(trait => ["ChipOnShoulder", "WorkEthic"].includes(trait)) ? 1.2 : 1;
  const growth = progressionClamp((getPlayerPotential(player) - before) / 5, 0, 4) *
    timeScale * coachScale * traitScale * (mentor ? 1.15 : 1);
  if (player.age <= 28 && !(player.suspensionYear === year &&
      (player.hiddenTraits || []).includes("OffFieldBaggage"))) {
    const physicalGrowth = player.age <= 25 ? growth : 0;
    PROGRESSION_PHYSICAL.forEach(key => { player[key] += physicalGrowth; });
    player.technique += growth;
    player.awareness += growth;
  } else if (player.age <= (player.pos === "QB" ? 32 : 29) && top) {
    player.awareness += 1;
  }
  const declineAge = progressionDeclineAge(player.pos) + (shield ? 3 : 0);
  if (player.age >= declineAge) {
    const rate = player.pos === "RB" ? (player.age > 30 ? 3.5 : 2.5) : 1.5;
    const decline = rate * (shield ? 0.5 : 1);
    const keys = ["OL", "DL", "TE"].includes(player.pos) ? ["strength", "agility", "technique"] :
      ["QB", "K", "P"].includes(player.pos) ? ["strength", "speed", "agility"] :
        ["speed", "acceleration", "agility"];
    keys.forEach(key => { player[key] -= decline; });
    player.ageSpeedLoss = (player.ageSpeedLoss || 0) + (keys.includes("speed") ? decline : 0);
  }
  const medical = team && team.medicalFacilities
    ? (getMedicalRating(team) + team.medicalFacilities.rehab) / 2 : 40;
  const majorRisk = (player.age >= 29 ? 0.5 : 0.25) * (1 - 0.5 * getMedicalScale(medical));
  const majorInjuries = [...(player.pendingMajorInjuries || [])];
  if (player.pendingMajorInjury) majorInjuries.push(player.pendingMajorInjury);
  if (!majorInjuries.length && player.injury) majorInjuries.push(player.injury);
  majorInjuries.forEach(injury => {
    const key = injury.id || injury.type;
    const recovered = (injury.isLowerBodyMajor || /ACL|Achilles|Patellar/i.test(injury.type || "")) &&
      !(injury.weeksRemaining > 0);
    if (!recovered || player.lastProgressionInjury === key) return;
    if (random() < majorRisk) {
      const loss = 2 + Math.floor(random() * 3);
      ["speed", "acceleration", "agility"].forEach(attribute => { player[attribute] -= loss; });
      tags.push("Major Injury Recovery");
    }
    player.lastProgressionInjury = key;
  });
  delete player.pendingMajorInjury;
  delete player.pendingMajorInjuries;

  player.effectiveOVRModifier = 0;
  const isPostPaydayReboundYear = player.postPaydaySeason === year;
  if (isPostPaydayReboundYear) {
    if (random() < 0.65) {
      const rebound = 3 + Math.floor(random() * 2);
      player.effectiveOVRModifier = rebound;
      tags.push("Post-Payday Rebound");
    }
    delete player.postPaydaySeason;
  } else if (player.motivationArchetype === "Resilient Veteran" && player.age >= 30 &&
      (player.previousSeasonOvrDrop || 0) >= 3 && random() < 0.60) {
    player.effectiveOVRModifier = 2 + Math.floor(random() * 3);
    tags.push("Veteran Conditioning Rebound");
  }
  if (player.pendingTopExtension && player.motivationArchetype === "Contract-Year Climber") {
    player.effectiveOVRModifier = -(3 + Math.floor(random() * 3));
    player.postPaydaySeason = year + 1;
    tags.push("Post-Extension Slump");
  } else if (!isPostPaydayReboundYear && player.motivationArchetype === "Contract-Year Climber" &&
      player.contract && player.contract.yearsLeft === 1) {
    player.effectiveOVRModifier = 2 + Math.floor(random() * 3);
    tags.push("Contract-Year Surge");
  }
  if (player.pendingHighGuarantee && player.motivationArchetype === "Complacent" &&
      !(team && team.staff && team.staff.hc && team.staff.hc.rating >= 85) && random() < 0.40) {
    const loss = 2 + Math.floor(random() * 2);
    PROGRESSION_ATTRIBUTES.forEach(key => { player[key] -= loss; });
    tags.push("Post-Contract Coasting");
  }
  delete player.pendingTopExtension;
  delete player.pendingHighGuarantee;
  PROGRESSION_ATTRIBUTES.forEach(key => { player[key] = progressionClamp(player[key], 40, 99); });
  Object.entries(DETAIL_PHYSICAL_RATINGS).forEach(([key, attribute]) => {
    if (Object.prototype.hasOwnProperty.call(beforeAttributes, attribute)) {
      player.detailRatings[key] = progressionClamp(player.detailRatings[key] +
        player[attribute] - beforeAttributes[attribute], 40, 99);
    }
  });
  developDetailedRatings(player, Math.round(player.technique - beforeAttributes.technique));
  player.ovr = calculateProgressionOvr(player);
  player.previousSeasonOvrDrop = Math.max(0, beforeEffective - getEffectiveOvr(player));

  if (player.age < 26 && (top || (player.allProHonors || 0) > 0) && random() < 0.25) {
    const choices = ["Clutch", "Playmaker"];
    if (player.awareness >= 80) choices.push("Captain");
    addProgressionTrait(player, choices[Math.floor(random() * choices.length)], traitChanges);
  }
  if (player.age >= 30 && player.awareness >= 82) addProgressionTrait(player, "Mentor", traitChanges);
  const missedGames = Math.max(player.injuryGamesMissed || 0, player.gamesMissedThisSeason || 0);
  const missed = missedGames >= 6;
  if (missed && player.missedSixGamesLastYear === year - 1) addProgressionTrait(player, "Injury Prone", traitChanges);
  if (missed) player.missedSixGamesLastYear = year;
  if ((player.ageSpeedLoss || 0) >= 4) addProgressionTrait(player, "Step Slow", traitChanges);
  player.injuryGamesMissed = 0;
  player.gamesMissedLastSeason = missedGames;
  player.gamesMissedThisSeason = 0;
  const movers = PROGRESSION_ATTRIBUTES.map(key => ({
    attribute: key, change: Math.round((player[key] - beforeAttributes[key]) * 10) / 10
  })).filter(item => item.change !== 0).sort((a, b) => Math.abs(b.change) - Math.abs(a.change)).slice(0, 3);
  const retired = player.age >= (["QB", "K", "P"].includes(player.pos) ? 36 : 33) && player.ovr < 68;
  return { playerId: player.id, name: player.name, pos: player.pos, teamId: team ? team.id : null,
    before, after: player.ovr, effectiveOvr: getEffectiveOvr(player), movers, tags, traitChanges, retired };
}

function generateWeeklyScoutBuzz(week) {
  if (!G.draftClass || !G.scoutingReports) return;
  G.teams.forEach(team => {
    const reports = G.scoutingReports[team.id];
    if (!reports) return;
    const prospect = G.draftClass[(week * 31 + team.id * 7) % G.draftClass.length];
    const report = prospect && reports[prospect.id];
    if (report && !report.qualitativeNotes.length) {
      report.qualitativeNotes.push(pick([
        "Local scouts report promising practice habits.",
        "Evaluators are divided about this prospect's consistency.",
        "A regional observer believes this player deserves another look.",
        "There is growing buzz after a strong practice."
      ]));
    }
  });
}

function progressProspectScouting(team, prospect, report) {
  const staff = team.staff || {};
  const regional = (staff.regionalScouts || []).find(scout => scout.assignedRegion === prospect.collegeRegion);
  const headRating = staff.headScout ? staff.headScout.rating : 50;
  const regionRating = regional ? regional.rating : 40;
  const specialty = regional && regional.positionSpecialty === prospect.pos ? 8 : 0;
  const gmAccuracy = team.id === G.userTeamId ? getGmModifier("accuracy") : 0;
  const quality = (headRating + regionRating) / 2 + specialty + gmAccuracy * 3;
  report.scoutProgress = Math.min(100, report.scoutProgress + Math.max(10, Math.round(quality / 3)));
  const radius = Math.max(2, Math.ceil(14 - quality / 12 - report.scoutProgress / 15));
  if (!report.estimateDirection) report.estimateDirection = Math.random() < 0.5 ? -1 : 1;
  const bias = report.estimateDirection * Math.max(1, Math.floor(radius / 2)) +
    (prospect.hiddenTraits && prospect.hiddenTraits.includes("WorkoutWarrior") ? 4 : 0);
  const scoutingOvr = getSleeperScoutingOvr(prospect);
  report.ovrRange = [Math.max(40, scoutingOvr + bias - radius), Math.min(99, scoutingOvr + bias + radius)];
  report.potRange = [Math.max(40, prospect.pot + bias - radius), Math.min(99, prospect.pot + bias + radius)];
  report.combineUnlocked = report.scoutProgress >= 35;
  const physioRating = staff.headPhysio ? staff.headPhysio.rating : 40;
  report.medicalUnlocked = report.scoutProgress + physioRating / 2 >= 100;
}

function getTeamDepthOrder(team, position) {
  if (!team.gameMedicalPrepared) ensureTeamGameplayState(team);
  return team.depthChart[position].map(id => team.roster.find(player =>
    player.id === id && player.squad === "ACTIVE")).filter(Boolean);
}

function getDefenseFrontProfile(team) {
  const scheme = team.staff && team.staff.dc && team.staff.dc.preferredScheme ||
    team.schemes && team.schemes.defenseFront || "Multiple Hybrid";
  if (scheme.includes("3-4")) return { label: "3-4", dl: 3, lb: 4, cb: 2, s: 2 };
  if (scheme.includes("4-2-5")) return { label: "4-2-5", dl: 4, lb: 2, cb: 3, s: 2 };
  return { label: "4-3", dl: 4, lb: 3, cb: 2, s: 2 };
}

function getOffensePackageProfile(team) {
  const scheme = team.staff && team.staff.oc && team.staff.oc.preferredScheme ||
    team.staff && team.staff.hc && team.staff.hc.preferredScheme ||
    team.schemes && team.schemes.offense || "West Coast Zone";
  if (scheme === "Air Raid") return { scheme, rb: 1, wr: 4, te: 1, ol: 5 };
  if (scheme === "Ground and Pound") return { scheme, rb: 2, wr: 2, te: 2, ol: 5 };
  return { scheme, rb: 1, wr: 3, te: 1, ol: 5 };
}

function getSubPackageCandidates(team, key) {
  const positions = SUB_PACKAGE_POSITIONS[key];
  if (!positions || !team) return [];
  return team.roster.filter(player => player.squad === "ACTIVE" && positions.includes(player.pos))
    .sort((a, b) => b.ovr - a.ovr);
}

function setSubPackageSpecialist(teamId, key, playerId) {
  const team = G.teams[teamId];
  if (!team || !Object.prototype.hasOwnProperty.call(SUB_PACKAGE_POSITIONS, key)) return false;
  ensureTeamGameplayState(team);
  if (playerId === "" || playerId === null) {
    team.subPackages[key] = null;
    return true;
  }
  const player = getSubPackageCandidates(team, key).find(candidate => candidate.id === playerId);
  if (!player) return false;
  team.subPackages[key] = player.id;
  return true;
}

function setTeamYouthRotation(teamId, mode) {
  const team = G.teams[teamId];
  if (!team || !["auto", "always", "off"].includes(mode)) return false;
  team.lateSeasonYouthRotation = mode;
  return true;
}

function moveDepthChartPlayer(teamId, position, playerId, direction) {
  const team = G.teams[teamId];
  if (!team || !DEPTH_CHART_POSITIONS.includes(position) ||
      ![-1, 1].includes(direction)) return false;
  ensureTeamGameplayState(team);
  const player = team.roster.find(candidate => candidate.id === playerId && candidate.squad === "ACTIVE");
  if (!player) return false;
  const order = team.depthChart[position];
  let index = order.indexOf(playerId);
  if (index < 0) {
    DEPTH_CHART_POSITIONS.forEach(key => {
      team.depthChart[key] = team.depthChart[key].filter(id => id !== playerId);
    });
    index = direction < 0 ? 0 : order.length;
    order.splice(index, 0, playerId);
    return true;
  }
  let nextIndex = index + direction;
  while (nextIndex >= 0 && nextIndex < order.length &&
      !team.roster.some(candidate => candidate.id === order[nextIndex] && candidate.squad === "ACTIVE")) {
    nextIndex += direction;
  }
  if (nextIndex < 0 || nextIndex >= order.length) return false;
  [order[index], order[nextIndex]] = [order[nextIndex], order[index]];
  return true;
}

function assignDepthChartPosition(teamId, playerId, position) {
  const team = G.teams[teamId];
  if (!team || !DEPTH_CHART_POSITIONS.includes(position)) return false;
  ensureTeamGameplayState(team);
  const player = team.roster.find(candidate => candidate.id === playerId && candidate.squad === "ACTIVE");
  if (!player) return false;
  DEPTH_CHART_POSITIONS.forEach(key => {
    team.depthChart[key] = team.depthChart[key].filter(id => id !== playerId);
  });
  team.depthChart[position].push(playerId);
  return true;
}

function autoSortDepthChart(teamId, mode = "best") {
  const team = G.teams[teamId];
  if (!team || !["best", "youth"].includes(mode)) return false;
  ensureTeamGameplayState(team);
  team.depthChart = createDefaultDepthChart(team.roster);
  if (mode === "youth") DEPTH_CHART_POSITIONS.forEach(position => {
    const order = team.depthChart[position];
    for (let index = 1; index < order.length; index++) {
      const current = team.roster.find(player => player.id === order[index]);
      const ahead = team.roster.find(player => player.id === order[index - 1]);
      if (current && ahead && current.age <= 24 && current.pot >= 85 &&
          ahead.age > 24 && ahead.ovr - current.ovr <= 5 && current.pot > ahead.pot) {
        [order[index - 1], order[index]] = [order[index], order[index - 1]];
      }
    }
  });
  assignBestSubPackages(team);
  return true;
}

function resetDepthChartToCoachDefault(teamId) {
  return autoSortDepthChart(teamId, "best");
}

function getSubPackageAttribute(player, key) {
  const value = player[key];
  if (Number.isFinite(value) && value > 0) return value;
  return player.ovr || 0;
}

function getSubPackageScore(player, slot) {
  const score = keys => keys.reduce((total, key) => total + getSubPackageAttribute(player, key), 0) / keys.length;
  const stat = player.stats || {};
  if (slot === "slotWR") return score(["speed","agility","routeRunning","hands"]) + (stat.recYds || 0) / 100;
  if (slot === "thirdDownRB") return score(["receiving","speed","agility"]) + (stat.recYds || 0) / 100;
  if (slot === "goalLineRB") return score(["power","strength","elusiveness"]);
  if (slot === "nickelCB") return score(["manCoverage","zoneCoverage","agility"]);
  if (slot === "dimeDB") return score(["awareness","manCoverage","zoneCoverage"]);
  if (slot === "rushEDGE") return score(["passRush","speedRush","powerRush","strength"]);
  if (slot === "kickReturner") return score(["speed","acceleration","agility"]);
  return score(["agility","hands","awareness"]);
}

function assignBestSubPackages(team) {
  ensureTeamGameplayState(team);
  Object.keys(SUB_PACKAGE_POSITIONS).forEach(key => {
    const best = getSubPackageCandidates(team, key).sort((a, b) =>
      getSubPackageScore(b, key) - getSubPackageScore(a, key))[0];
    team.subPackages[key] = best ? best.id : null;
  });
}

function getSubPackagePlayer(team, key) {
  if (!team.gameMedicalPrepared) ensureTeamGameplayState(team);
  const playerId = team.subPackages[key];
  const player = getSubPackageCandidates(team, key).find(candidate =>
    candidate.id === playerId && isPlayerAvailable(candidate));
  return player || getSubPackageCandidates(team, key).filter(isPlayerAvailable)
    .sort((a, b) => getSubPackageScore(b, key) - getSubPackageScore(a, key))[0] || null;
}

function isLateSeasonYouthRotationActive(team) {
  if (!team || G.phase !== "REGULAR" || G.week < 15 || G.week > 18 ||
      team.lateSeasonYouthRotation === "off") return false;
  if (team.lateSeasonYouthRotation === "always") return true;
  return team.clinchStatus === "e" || (G.week === 18 && team.clinchStatus === "z");
}

function getTeamPlayerDepthRank(team, player, hydrated = false) {
  if (!hydrated) ensureTeamGameplayState(team);
  for (const position of DEPTH_CHART_POSITIONS) {
    const rank = team.depthChart[position].indexOf(player.id);
    if (rank >= 0) return { position, rank };
  }
  return { position: player.pos, rank: 99 };
}

function getPlayerSnapShare(team, player, hydrated = false) {
  if (player.squad !== "ACTIVE" || !isPlayerAvailable(player)) return 0;
  const { rank } = getTeamPlayerDepthRank(team, player, hydrated);
  const shares = [0.78, 0.42, 0.22, 0.12];
  let share = shares[Math.min(rank, shares.length - 1)];
  const assignedSpecialty = Object.values(team.subPackages).includes(player.id);
  if (assignedSpecialty) share = Math.min(0.95, share + 0.12);
  if (team.gameShortRest) {
    if (rank === 0) share = Math.max(0, share - 0.04);
    else share = Math.min(0.95, share + 0.04);
  }
  if (isLateSeasonYouthRotationActive(team)) {
    if (player.age <= 24 && rank > 0) share = Math.min(0.9, share + 0.25);
    else if (player.age > 24 && rank === 0) share = Math.max(0.4, share - 0.25);
  }
  return Math.round(share * 100) / 100;
}

function getTeamDepthPlayers(team, position, count) {
  return getTeamDepthOrder(team, position).filter(isPlayerAvailable).slice(0, count);
}

function pickBySnapShare(players, extraWeight = null) {
  if (!players.length) return null;
  const weights = players.map(player => Math.max(0.05, player.snapShare || 0.1) +
    (extraWeight ? extraWeight(player) : 0));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let roll = Math.random() * total;
  for (let index = 0; index < players.length; index++) {
    roll -= weights[index];
    if (roll < 0) return players[index];
  }
  return players[players.length - 1];
}

function updateTeamSnapShares(team) {
  if (!team.gameMedicalPrepared) ensureTeamGameplayState(team);
  team.roster.filter(player => player.squad === "ACTIVE").forEach(player => {
    player.snapShare = getPlayerSnapShare(team, player, true);
  });
  team.roster.filter(player => player.squad !== "ACTIVE").forEach(player => { player.snapShare = 0; });
}

function getTeamUnitRatings(team) {
  updateTeamSnapShares(team);
  const topAvg = (position, count) => {
    const pool = getTeamDepthPlayers(team, position, count);
    return pool.length ? pool.reduce((sum, player) =>
      sum + (team.gameMedicalPrepared ? getGameEffectiveOvr(player) : getEffectiveOvr(player)), 0) / pool.length : 60;
  };
  const front = getDefenseFrontProfile(team);
  const packageProfile = getOffensePackageProfile(team);
  const off = (topAvg("QB",1)*1.6 + topAvg("RB",packageProfile.rb) +
    topAvg("WR",packageProfile.wr) + topAvg("TE",packageProfile.te) +
    topAvg("OL",packageProfile.ol)) /
    5.6;
  const def = (topAvg("DL",front.dl) + topAvg("LB",front.lb) + topAvg("CB",front.cb) + topAvg("S",front.s)) / 4;
  const careerBoost = team.id === G.userTeamId
    ? ((team.gmRosterMorale === undefined ? 50 : team.gmRosterMorale) - 50) / 10 -
      (team.gmRosterFatigue || 0) / 5 : 0;
  return {
    off: Math.round(off + ((team.staff.oc ? team.staff.oc.rating : 60) - 75)*0.15 + ((team.staff.hc ? team.staff.hc.rating : 60) - 75)*0.1 + careerBoost - (team.gameShortRest ? 1 : 0)),
    def: Math.round(def + ((team.staff.dc ? team.staff.dc.rating : 60) - 75)*0.15 + ((team.staff.hc ? team.staff.hc.rating : 60) - 75)*0.1 + careerBoost - (team.gameShortRest ? 1 : 0))
  };
}

function matchupRating(players, keys, fallback = 70) {
  if (!players.length) return fallback;
  return players.reduce((sum, player) => sum + keys.reduce((total, key) =>
    total + getSubPackageAttribute(player, key), 0) / keys.length, 0) / players.length;
}

function creditPossessionStats(offTeam, defTeam, isTD, isTurnover, gameContext = {}) {
  const offensivePackage = getOffensePackageProfile(offTeam);
  const quarterbacks = getTeamDepthPlayers(offTeam, "QB", 2);
  const protectingLead = gameContext.quarter === 4 && gameContext.lead >= 21;
  const qb = protectingLead && quarterbacks[1] && Math.random() < 0.5 ? quarterbacks[1] : quarterbacks[0];
  const rbs = getTeamDepthOrder(offTeam, "RB").filter(isPlayerAvailable);
  const slotWR = getSubPackagePlayer(offTeam, "slotWR");
  const receivingRB = getSubPackagePlayer(offTeam, "thirdDownRB");
  const goalLineRB = getSubPackagePlayer(offTeam, "goalLineRB");
  const profile = getDefenseFrontProfile(defTeam);
  const baseDefenders = [
    ...getTeamDepthOrder(defTeam, "DL").filter(isPlayerAvailable),
    ...getTeamDepthOrder(defTeam, "LB").filter(isPlayerAvailable),
    ...getTeamDepthOrder(defTeam, "CB").filter(isPlayerAvailable),
    ...getTeamDepthOrder(defTeam, "S").filter(isPlayerAvailable)
  ];
  const nickelCB = getSubPackagePlayer(defTeam, "nickelCB");
  const dimeDB = getSubPackagePlayer(defTeam, "dimeDB");
  const rushEDGE = getSubPackagePlayer(defTeam, "rushEDGE");
  const unique = players => [...new Map(players.filter(Boolean).map(player => [player.id, player])).values()];
  const targets = unique([
    ...getTeamDepthOrder(offTeam, "WR").filter(isPlayerAvailable),
    ...getTeamDepthOrder(offTeam, "TE").filter(isPlayerAvailable),
    ...getTeamDepthOrder(offTeam, "RB").filter(isPlayerAvailable),
    slotWR,
    receivingRB
  ]);
  const defenders = unique([...baseDefenders, nickelCB, dimeDB]);
  if (!qb) return;

  const blockers = getTeamDepthPlayers(offTeam, "OL", 5);
  const tackles = blockers.slice(0, 2);
  const protection = matchupRating(tackles, ["passBlock"]) * 0.6 +
    matchupRating(blockers, ["passBlock"]) * 0.4;
  const runBlocking = matchupRating(blockers, ["runBlock"]);
  const frontSeven = getTeamDepthPlayers(defTeam, "DL", profile.dl)
    .concat(getTeamDepthPlayers(defTeam, "LB", profile.lb));
  const runDefense = matchupRating(frontSeven, ["runDefense"]);
  const coverage = matchupRating(getTeamDepthPlayers(defTeam, "CB", profile.cb)
    .concat(getTeamDepthPlayers(defTeam, "S", profile.s)), ["manCoverage", "zoneCoverage"]);
  const receiving = matchupRating(targets.slice(0, 4), ["routeRunning"]);
  const passAtt = protectingLead ? rand(0, 1) : rand(2, 4);
  const completionChance = progressionClamp(0.65 + (receiving - coverage) / 300 + (protection - 75) / 500, 0.35, 0.85);
  const passCmp = Math.floor(passAtt * completionChance + Math.random());
  const qS = ensureStats(qb);
  qS.passAtt += passAtt;
  qS.passCmp += passCmp;

  const completedTargets = [];
  for (let i = 0; i < passAtt; i++) {
    if (!targets.length) break;
    const target = pickBySnapShare(targets, player =>
      (player.id === (slotWR && slotWR.id) ? (offensivePackage.wr >= 3 ? 0.45 : 0.2) : 0) +
      (player.id === (receivingRB && receivingRB.id) ? 0.3 : 0));
    const targetStats = ensureStats(target);
    targetStats.recTargets++;
    if (i < passCmp) {
      const receivingYards = Math.max(0, Math.round(rand(5, 15) *
        progressionClamp(1 + (receiving - coverage) / 150 + (protection - 75) / 250, 0.5, 1.5)));
      targetStats.rec++;
      targetStats.recYds += receivingYards;
      qS.passYds += receivingYards;
      completedTargets.push(target);
    }
  }

  if (rbs.length) {
    const rushAtt = protectingLead ? rand(3, 5) : rand(1, 3);
    const rb = isTD && goalLineRB && Math.random() < 0.55 ? goalLineRB :
      pickBySnapShare(unique([...rbs, goalLineRB]), player => player.id === (goalLineRB && goalLineRB.id) ? 0.2 : 0);
    if (!rb) return;
    const rbS = ensureStats(rb);
    rbS.rushAtt += rushAtt;
    rbS.rushYds += Math.max(0, Math.round(rand(rushAtt * 3, rushAtt * 5) *
      progressionClamp(1 + (runBlocking - runDefense) / 100, 0.4, 1.6)));
  }

  if (isTD) {
    if (completedTargets.length && Math.random() < (protectingLead ? 0.2 : 0.62)) {
      qS.passTD++;
      ensureStats(pick(completedTargets)).recTD++;
    } else if (rbs.length) {
      ensureStats(rbs[0]).rushTD++;
    }
  }

  if (isTurnover) {
    if (passAtt && Math.random() < 0.75) {
      qS.ints++;
      const db = pickBySnapShare(unique([
        ...getTeamDepthOrder(defTeam, "CB").filter(isPlayerAvailable),
        ...getTeamDepthOrder(defTeam, "S").filter(isPlayerAvailable),
        ...getTeamDepthOrder(defTeam, "LB").filter(isPlayerAvailable),
        nickelCB,
        dimeDB
      ]), player => player.id === (nickelCB && nickelCB.id) || player.id === (dimeDB && dimeDB.id) ? 0.3 : 0);
      if (db) ensureStats(db).defInts++;
    } else if (rbs.length) {
      const fumbler = pickBySnapShare(rbs);
      ensureStats(fumbler).fumLost++;
      const defender = pickBySnapShare(defenders);
      if (defender) ensureStats(defender).forcedFumbles++;
    }
  }

  for (let i = 0; i < rand(3, 5); i++) {
    const d = pickBySnapShare(defenders, player =>
      player.id === (nickelCB && nickelCB.id) || player.id === (dimeDB && dimeDB.id) ? 0.25 : 0);
    if (d) ensureStats(d).tackles += 1;
  }
  const rushers = unique([...getTeamDepthOrder(defTeam, "DL").filter(isPlayerAvailable),
    ...getTeamDepthOrder(defTeam, "LB").filter(isPlayerAvailable), rushEDGE]);
  const rushRating = rushEDGE ? matchupRating([rushEDGE], ["passRush", "speedRush", "powerRush"]) :
    matchupRating(rushers.slice(0, 4), ["passRush"]);
  const quickPass = /West Coast|Quick/i.test(offensivePackage.scheme);
  const mobile = /Scrambl|Improviser/i.test(qb.archetype || "") &&
    getSubPackageAttribute(qb, "mobility") >= 90;
  const containment = rushRating >= 94 && matchupRating(frontSeven, ["runDefense"]) >= 88;
  const eliteRush = rushEDGE && rushEDGE.ovr >= 94;
  const gravity = eliteRush ? 0.9 : 1;
  const sackChance = progressionClamp(0.032 * (1 + (rushRating - protection) / 55) * gravity *
    (quickPass && !containment ? 0.8 : 1) * (mobile && !containment ? 0.55 : 1), 0.004, 0.15);
  for (let i = 0; i < passAtt; i++) {
    if (Math.random() >= sackChance) continue;
    const rusher = rushEDGE && Math.random() < (eliteRush ? 0.6 : 0.7) ? rushEDGE :
      pickBySnapShare(rushers, player => player.id === (rushEDGE && rushEDGE.id) ? 0.5 : 0);
    if (rusher) { const s = ensureStats(rusher); s.sacks += 1; s.tackles += 1; }
  }
}

function creditReturnStats(team, type) {
  const key = type === "kickoff" ? "kickReturner" : "puntReturner";
  const unique = players => [...new Map(players.filter(Boolean).map(player => [player.id, player])).values()];
  const returner = getSubPackagePlayer(team, key) ||
    pickBySnapShare(unique([
      ...getTeamDepthPlayers(team, "WR", 2),
      ...getTeamDepthPlayers(team, "RB", 2),
      ...getTeamDepthPlayers(team, "CB", 1)
    ]));
  if (!returner) return;
  const stats = ensureStats(returner);
  if (type === "kickoff") {
    stats.kickReturns = (stats.kickReturns || 0) + 1;
    stats.kickReturnYds = (stats.kickReturnYds || 0) + rand(15, 30);
  } else {
    stats.puntReturns = (stats.puntReturns || 0) + 1;
    stats.puntReturnYds = (stats.puntReturnYds || 0) + rand(3, 15);
  }
}

function getMedicalRating(team) {
  const staff = team && team.staff;
  return staff && staff.headPhysio ? staff.headPhysio.rating : 40;
}

function getMedicalScale(rating) {
  return Math.max(0, Math.min(1, (rating - 40) / 59));
}

function applyTrainingCampWear(team, year) {
  ensureTeamGameplayState(team);
  if (team.campWearYear === year) return;
  const protection = 1 - 0.2 * getMedicalScale(getMedicalRating(team)) -
    0.15 * getMedicalScale(team.medicalFacilities.conditioning);
  team.roster.forEach(player => {
    const veteranWear = team.campIntensity === "high" && player.age >= 29 ? 5 : 0;
    player.campWear = Math.min(100, Math.round((15 + Math.random() * 20) * protection + veteranWear));
    if (getAccruedSeasons(player) === 0) {
      const growth = rand(1, 2);
      if (Number.isFinite(player.awareness)) player.awareness = Math.min(99, player.awareness + growth);
      if (Number.isFinite(player.playRecognition)) player.playRecognition = Math.min(99, player.playRecognition + growth);
    }
  });
  team.campWearYear = year;
}

function isShortRest(team, game) {
  if (G.phase !== "REGULAR" || G.week < 2 || !Array.isArray(G.schedule)) return false;
  const previous = G.schedule[G.week - 2];
  if (!Array.isArray(previous)) return false;
  const last = previous.find(item => item.homeId === team.id || item.awayId === team.id);
  return Boolean(last && Number.isInteger(last.day) && Number.isInteger(game.day) &&
    7 + game.day - last.day < 7);
}

function getInjuryExposure(team, player, opponent, bodyArea, shortRest = false) {
  const share = Math.max(0, Math.min(1, player.snapShare || 0));
  if (!share) return 0;
  const offense = getOffensePackageProfile(team).scheme;
  const opponentScheme = opponent ? getOffensePackageProfile(opponent).scheme : offense;
  const scheme = ["DL", "EDGE", "LB", "CB", "S"].includes(player.pos) ? opponentScheme : offense;
  let factor = 1;
  if (scheme === "Ground and Pound") {
    if (["OL", "RB", "TE", "DL", "EDGE", "LB"].includes(player.pos)) factor *= 1.35;
    if (player.pos === "WR") factor *= 0.8;
  } else if (scheme === "Air Raid") {
    if (player.pos === "OL") factor *= 0.8;
    if (bodyArea === "lower_soft" && ["WR", "CB"].includes(player.pos)) factor *= 1.4;
    if (player.pos === "QB") {
      factor *= 1.2;
      if (/Scrambl/i.test(player.archetype || "")) factor *= 1.3;
      const blockers = getTeamDepthPlayers(team, "OL", 5);
      if (blockers.length && blockers.reduce((sum, blocker) =>
        sum + getSubPackageAttribute(blocker, "passBlock"), 0) / blockers.length < 72) factor *= 1.25;
    }
  }
  const traits = [...(player.traits || []), ...(player.hiddenTraits || [])];
  if (traits.includes("Ironbody")) factor *= 0.7;
  if (traits.includes("Injury Prone") || traits.includes("InjuryProne")) factor *= 1.35;
  factor *= 1.5 - (player.durability - 40) / 118;
  if (bodyArea === "lower_soft") factor *= 1 - 0.2 * getMedicalScale(getMedicalRating(team));
  return 0.035 * share * factor;
}

function chooseInjuryBodyArea(player, random = Math.random) {
  const roll = random();
  if (roll < (["WR", "CB", "RB", "S"].includes(player.pos) ? 0.55 : 0.32)) return "lower_soft";
  if (roll < 0.65) return "lower_impact";
  return roll < 0.92 ? "upper" : "concussion";
}

function createGameInjury(player, bodyArea, random = Math.random, minorOnly = false) {
  const roll = random();
  const severity = minorOnly || roll < 0.48 ? "minor" : roll < 0.76 ? "moderate" :
    roll < 0.91 ? "severe" : "season_ending";
  const ranges = { minor:[1, 2], moderate:[3, 5], severe:[6, 10], season_ending:[16, 36] };
  const range = ranges[severity];
  const major = ["lower_soft", "lower_impact"].includes(bodyArea) &&
    ["severe", "season_ending"].includes(severity);
  const types = {
    lower_soft: major ? "Major tendon injury" : "Lower-body strain",
    lower_impact: major ? "Major knee injury" : "Lower-body bruise",
    upper: "Upper-body injury", concussion: "Concussion"
  };
  return { id: `${player.id}_${G.year}_${G.phase}_${G.week}_${Math.floor(random() * 1000000000)}`,
    type: types[bodyArea], bodyArea, severity,
    weeksRemaining: range[0] + Math.floor(random() * (range[1] - range[0] + 1)),
    playingThrough: false, isLowerBodyMajor: major,
    seasonEndingYear: severity === "season_ending" ? G.year : null, newThisWeek: true };
}

function choosePlayingThrough(team, player, random = Math.random) {
  const injury = player.injury;
  if (!injury || injury.weeksRemaining <= 0 || injury.severity !== "minor" || player.onIR) return false;
  if (G.phase === "POSTSEASON") return true;
  if (G.phase !== "REGULAR" || G.week < 15 || ["z", "e"].includes(team.clinchStatus)) return false;
  const loyalty = player.preferences && Number.isFinite(player.preferences.loyalty) ? player.preferences.loyalty : 50;
  return random() < Math.max(0, Math.min(1, (player.toughness + loyalty) / 200));
}

function getGameAttribute(player, key, team = null) {
  const base = Number.isFinite(player[key]) ? player[key] :
    ["energy", "stamina"].includes(key) ? 100 : player.ovr;
  if (team && team.gameShortRest && ["energy", "stamina"].includes(key)) return Math.max(0, base - 2);
  const injury = player.injury;
  if (!injury || !injury.playingThrough) return base;
  const keys = injury.bodyArea === "lower_soft" || injury.bodyArea === "lower_impact"
    ? ["speed", "acceleration", "agility"] : injury.bodyArea === "upper"
      ? ["strength", "throwPower", "runBlock", "passBlock"] : [];
  return keys.includes(key) ? Math.max(0, base - (injury.gamePenalty || 3)) : base;
}

function getGameEffectiveOvr(player) {
  const injury = player.injury;
  if (!injury || !injury.playingThrough) return getEffectiveOvr(player);
  const keys = injury.bodyArea === "lower_soft" || injury.bodyArea === "lower_impact"
    ? ["speed", "acceleration", "agility"] : injury.bodyArea === "upper"
      ? ["strength", "throwPower", "runBlock", "passBlock"] : [];
  const loss = keys.length ? keys.reduce((sum, key) => sum +
    (Number.isFinite(player[key]) ? player[key] : player.ovr) - getGameAttribute(player, key), 0) / keys.length : 0;
  return getEffectiveOvr(player) - loss;
}

function prepareTeamForGame(team, game) {
  ensureTeamGameplayState(team);
  team.gameMedicalPrepared = true;
  team.gameShortRest = isShortRest(team, game);
  team.roster.forEach(player => {
    if (player.injury) {
      player.injury.playingThrough = choosePlayingThrough(team, player);
      if (player.injury.playingThrough) player.injury.gamePenalty = rand(2, 4);
    }
  });
}

function applyGameInjuries(team, opponent) {
  const frequency = { low:0.65, realistic:1, brutal:1.35 }[ensureSettingsDefaults(G).injuryFrequency];
  team.roster.filter(player => player.squad === "ACTIVE" && isPlayerAvailable(player) && player.snapShare > 0)
    .forEach(player => {
      const existing = player.injury;
      if (existing && existing.playingThrough) {
        const traits = [...(player.traits || []), ...(player.hiddenTraits || [])];
        let risk = 0.2 * (traits.includes("Ironbody") ? 0.7 : 1);
        risk *= 1 - 0.2 * getMedicalScale(getMedicalRating(team));
        if (Math.random() < risk * frequency) {
          existing.severity = "moderate";
          existing.weeksRemaining = rand(3, 5);
          existing.playingThrough = false;
          existing.newThisWeek = true;
        }
        return;
      }
      if (existing && existing.weeksRemaining > 0) return;
      const bodyArea = chooseInjuryBodyArea(player);
      const risk = getInjuryExposure(team, player, opponent, bodyArea, team.gameShortRest);
      if (Math.random() < risk * frequency) {
        player.injury = createGameInjury(player, bodyArea);
      } else if (Math.random() < ((G.phase === "REGULAR" && G.week <= 3 ? player.campWear / 100 * 0.006 : 0) +
          (team.gameShortRest ? 0.002 : 0)) * player.snapShare *
          (1 - 0.2 * getMedicalScale(getMedicalRating(team))) * frequency) {
        player.injury = createGameInjury(player, "lower_soft", Math.random, true);
      }
    });
}

function advanceMedicalWeek(team) {
  ensureTeamGameplayState(team);
  team.roster.forEach(player => {
    if (player.onIR) player.irWeeksElapsed++;
    const injury = player.injury;
    if (!injury || injury.weeksRemaining <= 0) return;
    if (injury.newThisWeek) { delete injury.newThisWeek; return; }
    injury.weeksRemaining--;
    const rehab = (getMedicalRating(team) + team.medicalFacilities.rehab) / 2;
    if (["moderate", "severe"].includes(injury.severity) && injury.weeksRemaining > 0 &&
        Math.random() < 0.25 * getMedicalScale(rehab)) injury.weeksRemaining--;
    if (injury.weeksRemaining <= 0 && injury.isLowerBodyMajor) {
      if (!Array.isArray(player.pendingMajorInjuries)) player.pendingMajorInjuries = [];
      if (!player.pendingMajorInjuries.some(entry => (entry.id || entry.type) === (injury.id || injury.type)))
        player.pendingMajorInjuries.push({ ...injury });
    }
    if (injury.weeksRemaining <= 0) injury.playingThrough = false;
  });
  if (G.phase === "REGULAR" && G.week <= 4) team.roster.forEach(player => {
    player.campWear = Math.max(0, player.campWear - Math.ceil(player.campWear / (5 - G.week)));
  });
}

function placePlayerOnIR(team, player) {
  if (!team || !player || !team.roster.includes(player) || player.squad !== "ACTIVE" || player.onIR ||
      !player.injury || player.injury.weeksRemaining < 4) return false;
  player.onIR = true;
  player.squad = "IR";
  player.irWeeksElapsed = 0;
  player.injury.playingThrough = false;
  return true;
}

function canActivatePlayerFromIR(team, player) {
  return Boolean(team && player && team.roster.includes(player) && player.onIR && player.irWeeksElapsed >= 4 &&
      team.irActivationsUsed < 8 && (!player.injury || (player.injury.weeksRemaining === 0 &&
      player.injury.seasonEndingYear !== G.year)) &&
      getRosterSlotCount(team) + getReservedRosterSlots(team) +
        (getRosterLimit() === 90 ? 0 : 1) <= getRosterLimit());
}

function activatePlayerFromIR(team, player) {
  if (!canActivatePlayerFromIR(team, player)) return false;
  player.onIR = false;
  player.squad = "ACTIVE";
  player.irWeeksElapsed = 0;
  team.irActivationsUsed++;
  return true;
}

function manageCpuMedicalRoster(team) {
  ensureTeamGameplayState(team);
  team.roster.filter(player => player.onIR).forEach(player => activatePlayerFromIR(team, player));
  team.roster.filter(player => player.squad === "ACTIVE" && player.injury &&
    player.injury.weeksRemaining >= 4).forEach(player => placePlayerOnIR(team, player));
  const minimum = { QB:1, RB:1, WR:3, TE:1, OL:5, DL:3, LB:2, CB:2, S:2, K:1, P:1, LS:1 };
  const healthyAtPosition = position => team.roster.filter(player => player.pos === position &&
    player.squad === "ACTIVE" && !player.suspensionGames && !player.onIR &&
    (!player.injury || (player.injury.weeksRemaining <= 0 && player.injury.seasonEndingYear !== G.year))).length;
  Object.entries(minimum).forEach(([position, count]) => {
    while (healthyAtPosition(position) < count) {
      if (team.roster.filter(player => player.squad === "ACTIVE").length + getReservedRosterSlots(team) >= 53 ||
          getTeamCapInfo(team).space < 0.9) break;
      let player = (G.freeAgents || []).find(candidate => candidate.pos === position &&
        !candidate.freeAgentRights && isPlayerAvailable(candidate) &&
        (!candidate.injury || candidate.injury.weeksRemaining <= 0) &&
        !(G.offerSheets || []).some(sheet => sheet.status === "PENDING" && sheet.playerId === candidate.id));
      if (!player) {
        const names = getReservedPlayerNames(G);
        G.teams.forEach(item => {
          if (item.owner) names.add(item.owner.name);
          Object.values(item.staff || {}).forEach(value => {
            (Array.isArray(value) ? value : [value]).forEach(member => {
              if (member && member.name) names.add(member.name);
            });
          });
        });
        (G.staffCandidates || []).forEach(member => names.add(member.name));
        if (G.gmProfile) names.add(G.gmProfile.name);
        player = genPlayer(position, false, "depth", names);
      }
      G.freeAgents = (G.freeAgents || []).filter(candidate => candidate.id !== player.id);
      player.squad = "ACTIVE";
      player.onIR = false;
      player.contract = { yearsLeft:1, originalYears:1, baseSalary:0.9, proratedBonus:0 };
      player.compensatoryEligible = false;
      team.roster.push(player);
      G.news.unshift(`${team.city} ${team.name} signed ${player.pos} ${player.name} for injury depth.`);
    }
    if (healthyAtPosition(position) < count) {
      const key = `${G.year}_${G.phase}_${G.week}_${position}`;
      if (team.lastMedicalShortage !== key) {
        G.news.unshift(`${team.city} ${team.name} could not fill its healthy ${position} depth within roster and cap limits.`);
        team.lastMedicalShortage = key;
      }
    }
  });
  ensureTeamGameplayState(team);
}

function isPlayerAvailable(player) {
  return !player.onIR && !player.suspensionGames && !(player.injury &&
    ((player.injury.seasonEndingYear === G.year) || (player.injury.weeksRemaining > 0 &&
    !player.injury.playingThrough)));
}

function getAccruedSeasons(player) {
  if (!Number.isInteger(player.accruedSeasons) || player.accruedSeasons < 0) {
    player.accruedSeasons = player.draftYear
      ? Math.max(0, G.year - player.draftYear)
      : Math.max(0, player.age - 22);
  }
  return player.accruedSeasons;
}

function getFreeAgentClassification(player) {
  const seasons = getAccruedSeasons(player);
  return seasons < 3 ? "ERFA" : seasons === 3 ? "RFA" : "UFA";
}

function recordAccruedSeason(player, year) {
  if (player.accruedSeasonLastRecordedYear === year) return;
  const games = player.accruedSeasonGamesYear === year
    ? player.accruedSeasonGames : ensureStats(player).games;
  if (games >= 6) player.accruedSeasons = getAccruedSeasons(player) + 1;
  player.accruedSeasonLastRecordedYear = year;
}

function simSingleGame(game, isUserGame) {
  const home = G.teams[game.homeId];
  const away = G.teams[game.awayId];
  [home, away].forEach(team => prepareTeamForGame(team, game));
  if (G.phase === "REGULAR" && game.countsForStandings !== false && !game.played) {
    [home, away].forEach(team => team.roster.forEach(player => {
      if (!["ACTIVE", "IR"].includes(player.squad) || player.suspensionGames > 0) return;
      if (player.accruedSeasonGamesYear !== G.year) {
        player.accruedSeasonGamesYear = G.year;
        player.accruedSeasonGames = Math.min(17, ensureStats(player).games);
      }
      player.accruedSeasonGames++;
    }));
  }
  [home, away].forEach(team => team.roster.forEach(player => {
    if (player.squad === "ACTIVE" && player.hiddenTraits &&
        player.hiddenTraits.includes("OffFieldBaggage") &&
        player.suspensionYear !== G.year && Math.random() < 0.015) {
      player.suspensionYear = G.year;
      player.suspensionGames = rand(2, 4);
      team.gmRosterMorale = Math.max(0, (team.gmRosterMorale === undefined ? 50 : team.gmRosterMorale) - 5);
    }
  }));
  const hRat = getTeamUnitRatings(home);
  const aRat = getTeamUnitRatings(away);
  let hScore = 0, aScore = 0;
  const logs = [];
  const homeAdvantage = game.neutralSite ? 0 : 2;

  [home, away].forEach(tm => {
    tm.roster.filter(player => player.squad === "ACTIVE" && isPlayerAvailable(player)).forEach(player => {
      const stats = ensureStats(player);
      stats.games += 1;
      stats.snaps += Math.round(65 * player.snapShare);
      if (!Array.isArray(player.seasonStatTeams)) player.seasonStatTeams = [];
      const seasonTeam = `${tm.city} ${tm.name}`;
      if (!player.seasonStatTeams.includes(seasonTeam)) player.seasonStatTeams.push(seasonTeam);
      const slots = { QB:1, RB:1, WR:3, TE:1, OL:5, DL:4, EDGE:2, LB:3, CB:2, S:2, K:1, P:1, LS:1 };
      if (getTeamPlayerDepthRank(tm, player, true).rank < (slots[player.pos] || 1)) stats.starts++;
      if (G.phase === "REGULAR") {
        player.almanacStatsYear = G.year;
        if (!player.historyTeamGames) player.historyTeamGames = {};
        player.historyTeamGames[tm.id] = (player.historyTeamGames[tm.id] || 0) + 1;
      }
    });
  });

  for (let possession = 1; possession <= 24; possession++) {
    const isHomeOff = possession % 2 === 1;
    const offTeam = isHomeOff ? home : away;
    const defTeam = isHomeOff ? away : home;
    const offPower = isHomeOff ? hRat.off + 2 : aRat.off;
    const defPower = isHomeOff ? aRat.def : hRat.def;
    const qtr = Math.min(4, Math.ceil(possession / 6));
    let possessionYds = rand(20, 48) + Math.round((offPower - defPower) * 0.8);
    if (isHomeOff) possessionYds += homeAdvantage;

    if (Math.random() < 0.28) {
      const pen = pick(PENALTY_TYPES);
      const guiltyTeam = pen.side === "OFF" ? offTeam : defTeam;
      const candidates = guiltyTeam.roster.filter(p => p.squad === "ACTIVE" && isPlayerAvailable(p) && pen.pos.includes(p.pos));
      const offender = candidates.sort((a,b) => (a[pen.trait] + rand(0,35)) - (b[pen.trait] + rand(0,35)))[0];

      if (offender) {
        const oS = ensureStats(offender);
        oS.penalties += 1;
        oS.penYds += pen.yds;
        if (pen.side === "OFF") possessionYds -= pen.yds; else possessionYds += pen.yds;
        if (isUserGame) {
          logs.push({
            type: "PENALTY", qtr,
            text: `Q${qtr}: ${pen.name} (${pen.yds} yds) on ${guiltyTeam.name} — `,
            playerId: offender.id, playerName: `${offender.pos} ${offender.name}`, teamId: guiltyTeam.id
          });
        }
      }
    }

    const roll = rand(1, 100) + (offPower - defPower);
    if (roll > 74 && possessionYds >= 38) {
      creditPossessionStats(offTeam, defTeam, true, false, { quarter:qtr, lead:isHomeOff ? hScore-aScore : aScore-hScore });
      if (isHomeOff) hScore += 7; else aScore += 7;
      creditReturnStats(defTeam, "kickoff");
      if (isUserGame) logs.push({ type:"SCORE", qtr, text:`Q${qtr}: ${offTeam.name} touchdown (${possessionYds} yds)!` });
    } else if (roll > 48 && possessionYds >= 24) {
      creditPossessionStats(offTeam, defTeam, false, false, { quarter:qtr, lead:isHomeOff ? hScore-aScore : aScore-hScore });
      if (isHomeOff) hScore += 3; else aScore += 3;
      const kicker = getTeamDepthPlayers(offTeam, "K", 1)[0];
      if (kicker) ensureStats(kicker).fgMade++;
      creditReturnStats(defTeam, "kickoff");
      if (isUserGame) logs.push({ type:"SCORE", qtr, text:`Q${qtr}: ${offTeam.name} kicks a field goal.` });
    } else {
      const turnover = roll < 12;
      creditPossessionStats(offTeam, defTeam, false, turnover, { quarter:qtr, lead:isHomeOff ? hScore-aScore : aScore-hScore });
      if (!turnover) creditReturnStats(defTeam, "punt");
      if (turnover && isUserGame) logs.push({ type:"SCORE", qtr, text:`Q${qtr}: ${offTeam.name} turns the ball over.` });
    }
  }

  if (hScore === aScore) {
    const winner = Math.random() < 0.52 ? home : away;
    if (winner === home) hScore += 3; else aScore += 3;
    const kicker = getTeamDepthPlayers(winner, "K", 1)[0];
    if (kicker) ensureStats(kicker).fgMade++;
    if (isUserGame) logs.push({ type:"SCORE", qtr:5, text:`OT: Sudden-death field goal decides the game!` });
  }

  [home, away].forEach(team => team.roster.forEach(player => {
    if (player.suspensionGames > 0) player.suspensionGames--;
    if (player.injury && (player.injury.weeksRemaining > 0 || player.onIR ||
        player.injury.seasonEndingYear === G.year)) {
      if ((player.squad === "ACTIVE" || player.onIR) && !player.injury.playingThrough) {
        player.injuryGamesMissed = (player.injuryGamesMissed || 0) + 1;
        player.gamesMissedThisSeason++;
        player.careerGamesMissed++;
      }
    }
  }));
  applyGameInjuries(home, away);
  applyGameInjuries(away, home);
  delete home.gameShortRest;
  delete away.gameShortRest;
  delete home.gameMedicalPrepared;
  delete away.gameMedicalPrepared;
  game.played = true; game.homeScore = hScore; game.awayScore = aScore; game.logs = logs;
  const userTeam = [home, away].find(team => team.id === G.userTeamId);
  if (userTeam) {
    const won = (userTeam.id === home.id ? hScore > aScore : aScore > hScore);
    userTeam.gmRosterMorale = Math.max(0, Math.min(100, (userTeam.gmRosterMorale === undefined ? 50 : userTeam.gmRosterMorale) +
      (won ? 1 : -1) + getGmModifier("morale") * 0.25));
    userTeam.gmRosterFatigue = Math.max(0, Math.min(10, (userTeam.gmRosterFatigue || 0) + 0.75 - getGmModifier("fatigue") * 0.25));
  }
  if (game.countsForStandings !== false) {
    home.pf += hScore; home.pa += aScore;
    away.pf += aScore; away.pa += hScore;
    if (hScore > aScore) { home.wins++; away.losses++; } else { away.wins++; home.losses++; }
    if (G.phase === "REGULAR") recordCoachWin(hScore > aScore ? home : away);
  }

  const ticketRev = round1((home.stadium.capacity * (0.78 + home.stadium.tier * 0.06) * (65 + home.stadium.tier * 25)) / 1000000);
  home.cash = round1(home.cash + ticketRev);
}

function getPlayoffSeeds(teams = G.teams, schedule = G.schedule) {
  const records = new Map(teams.map(team => [team.id, { divisionWins: 0, conferenceWins: 0 }]));
  schedule.forEach(week => week.forEach(game => {
    if (!game.played) return;
    const home = teams[game.homeId];
    const away = teams[game.awayId];
    const winner = game.homeScore > game.awayScore ? home : away;
    if (home.conf === away.conf) records.get(winner.id).conferenceWins++;
    if (home.conf === away.conf && home.div === away.div) records.get(winner.id).divisionWins++;
  }));

  const compareTeams = (a, b, secondaryKey) =>
    (b.wins - a.wins) ||
    (records.get(b.id)[secondaryKey] - records.get(a.id)[secondaryKey]) ||
    ((b.pf - b.pa) - (a.pf - a.pa)) ||
    (b.pf - a.pf) ||
    (a.id - b.id);
  const seeds = {};
  ["Federal", "Continental"].forEach(conf => {
    const conferenceTeams = teams.filter(team => team.conf === conf);
    const divisionWinners = [...new Set(conferenceTeams.map(team => team.div))].map(div =>
      conferenceTeams.filter(team => team.div === div)
        .sort((a, b) => compareTeams(a, b, "divisionWins"))[0]
    ).sort((a, b) => compareTeams(a, b, "conferenceWins"));
    const divisionWinnerIds = new Set(divisionWinners.map(team => team.id));
    const wildCards = conferenceTeams.filter(team => !divisionWinnerIds.has(team.id))
      .sort((a, b) => compareTeams(a, b, "conferenceWins"))
      .slice(0, 3);
    seeds[conf] = [...divisionWinners, ...wildCards].map((team, index) => ({
      teamId: team.id,
      seed: index + 1,
      divisionWinner: index < divisionWinners.length
    }));
  });
  return seeds;
}

function evaluatePlayoffClinchStatus() {
  if (!G || G.week < 12 || G.week > 18 || G.phase !== "REGULAR") return false;
  const remaining = new Map(G.teams.map(team => [team.id, 0]));
  G.schedule.forEach(week => week.forEach(game => {
    if (game.played || game.countsForStandings === false) return;
    remaining.set(game.homeId, (remaining.get(game.homeId) || 0) + 1);
    remaining.set(game.awayId, (remaining.get(game.awayId) || 0) + 1);
  }));
  const maximumWins = new Map(G.teams.map(team => [
    team.id, team.wins + (remaining.get(team.id) || 0)
  ]));
  G.teams.forEach(team => {
    const conference = G.teams.filter(candidate =>
      candidate.conf === team.conf && candidate.id !== team.id);
    const division = conference.filter(candidate => candidate.div === team.div);
    const guaranteedAheadOfTeam = conference.filter(candidate =>
      candidate.wins > maximumWins.get(team.id)).length;
    const cannotWinDivision = division.some(candidate =>
      candidate.wins > maximumWins.get(team.id));
    const clinchedOneSeed = conference.every(candidate =>
      team.wins > maximumWins.get(candidate.id));
    const clinchedDivision = division.every(candidate =>
      team.wins > maximumWins.get(candidate.id));
    const teamsThatCanTieOrPass = conference.filter(candidate =>
      maximumWins.get(candidate.id) >= team.wins).length;
    team.clinchStatus = clinchedOneSeed ? "z" :
      clinchedDivision ? "y" :
      teamsThatCanTieOrPass <= 6 ? "x" :
      cannotWinDivision && guaranteedAheadOfTeam >= 7 ? "e" : null;
  });
  return true;
}

function makePlayoffGame(homeId, awayId, round, neutralSite = false) {
  return {
    homeId, awayId, round, neutralSite, countsForStandings: false,
    played: false, homeScore: 0, awayScore: 0, logs: []
  };
}

const ALMANAC_POSITIONS = { QB:1, RB:1, WR:3, TE:1, OL:5, DL:4, LB:3, CB:2, S:2, K:1, P:1, LS:1 };
const ALMANAC_RECORD_STATS = {
  "Passing Yards":"passYds", "Passing TDs":"passTD", "Rushing Yards":"rushYds",
  "Rushing TDs":"rushTD", "Receiving Yards":"recYds", "Receiving TDs":"recTD",
  "Receptions":"rec", "Sacks":"sacks", "Interceptions":"defInts", "Tackles":"tackles", "Field Goals":"fgMade"
};
const ALMANAC_OFFENSE = ["QB", "RB", "WR", "TE", "OL"];
const ALMANAC_DEFENSE = ["DL", "LB", "CB", "S"];

function ensureHistoricalSeeds(state) {
  const history = ensureLeagueHistory(state);
  Object.entries(HISTORICAL_RECORDS_SEED).forEach(([scope, entries]) => {
    entries.forEach(({ category, value, name, pos, teamId, year, isHistoricalSeed }) => {
      const current = history.records[scope][category];
      if (current && Number.isFinite(current.value) && current.value >= value) return;
      const team = TEAMS_DATA[teamId];
      history.records[scope][category] = {
        holderId:`history-${name.toLowerCase().replace(/ /g, "-")}`, name, pos, teamId,
        teamName:`${team.city} ${team.name}`, year, value, isHistoricalSeed
      };
    });
  });
  INAUGURAL_HOF_SEED.forEach(entry => {
    if (!history.hallOfFame.some(existing => existing.playerId === entry.playerId))
      history.hallOfFame.push({ ...entry, careerStats:{ ...entry.careerStats }, accolades:{ ...entry.accolades } });
  });
  return history;
}

function almanacTeamName(team) {
  return team ? `${team.city} ${team.name}` : "Unknown team";
}

function initializeSeasonExpectations() {
  if (G.week !== 1) return;
  G.teams.forEach(team => {
    if (team.expectationYear === G.year) return;
    const ratings = getTeamUnitRatings(team);
    team.expectedWins = Math.max(2, Math.min(15, 8.5 + (ratings.off + ratings.def - 150) / 8));
    team.expectationYear = G.year;
  });
}

function ensureCoachHistory(coach) {
  if (!coach) return null;
  if (!coach.id) coach.id = "coach_" + Math.random().toString(36).slice(2, 12);
  if (!Number.isFinite(coach.careerWins)) coach.careerWins = 0;
  if (!Number.isFinite(coach.careerChampionships)) coach.careerChampionships = 0;
  if (coach.historySeasonYear !== G.year) {
    coach.historySeasonYear = G.year;
    coach.historySeasonWins = 0;
    coach.historySeasonChampionships = 0;
  }
  return coach;
}

function recordCoachWin(team) {
  const coach = ensureCoachHistory(team.staff && team.staff.hc);
  if (!coach) return;
  coach.historySeasonWins++;
  coach.careerWins++;
}

function almanacPlayerScore(player, stats = ensureStats(player)) {
  const s = stats;
  if (player.pos === "QB") return s.passYds / 100 + s.passTD * 2 - s.ints * 1.5 +
    (s.passAtt ? 15 * s.passCmp / s.passAtt : 0) + s.rushYds / 100 + s.rushTD * 2;
  if (player.pos === "RB") return (s.rushYds + s.recYds) / 50 + (s.rushTD + s.recTD) * 2;
  if (["WR", "TE"].includes(player.pos)) return s.recYds / 50 + s.recTD * 2 + s.rec / 10;
  if (ALMANAC_DEFENSE.includes(player.pos))
    return s.tackles / 3 + s.sacks * 3 + s.defInts * 5 + s.forcedFumbles * 3;
  if (player.pos === "K") return s.fgMade * 2 + s.snaps / 100;
  return s.snaps / 25 + s.starts + player.ovr / 10 - s.penalties;
}

function almanacPlayerFact(entry) {
  return { playerId:entry.player.id, name:entry.player.name, pos:entry.player.pos,
    teamId:entry.team.id, teamName:almanacTeamName(entry.team), conference:entry.team.conf };
}

function updateAlmanacRecord(scope, category, value, holder, year) {
  if (!Number.isFinite(value) || value <= 0) return;
  const records = ensureLeagueHistory().records[scope];
  const previous = records[category];
  if (previous && value <= previous.value) return;
  records[category] = { ...holder, year, value };
  if (!previous || previous.holderId !== holder.holderId || previous.year !== year) {
    G.news.unshift(`${holder.name} set the ${scope === "career" ? "career" : "single-season"} ${category} record (${value}).`);
  }
}

function updateAlmanacRecords() {
  G.teams.forEach(team => {
    team.roster.forEach(player => {
      if (G.phase !== "REGULAR" && player.regularSeasonSnapshotYear !== G.year) return;
      const stats = player.regularSeasonSnapshotYear === G.year
        ? player.regularSeasonSnapshot : ensureStats(player);
      const career = player.regularCareerStats || ensureCareerStats(player);
      const currentIncluded = player.regularCareerLastYear === G.year ||
        (!player.regularCareerStats && player.careerStatsLastAddedYear === G.year);
      const holder = { holderId:player.id, name:player.name, teamId:team.id, teamName:almanacTeamName(team) };
      Object.entries(ALMANAC_RECORD_STATS).forEach(([category, key]) => {
        updateAlmanacRecord("singleSeason", category, stats[key], holder, G.year);
        updateAlmanacRecord("career", category, (career[key] || 0) + (currentIncluded ? 0 : stats[key]), holder, G.year);
      });
    });
    const coach = ensureCoachHistory(team.staff && team.staff.hc);
    if (!coach) return;
    const holder = { holderId:coach.id, name:coach.name, teamId:team.id, teamName:almanacTeamName(team) };
    updateAlmanacRecord("singleSeason", "Head Coach Wins", coach.historySeasonWins, holder, G.year);
    updateAlmanacRecord("career", "Head Coach Wins", coach.careerWins, holder, G.year);
    updateAlmanacRecord("singleSeason", "Head Coach Championships", coach.historySeasonChampionships, holder, G.year);
    updateAlmanacRecord("career", "Head Coach Championships", coach.careerChampionships, holder, G.year);
  });
}

function finalizeRegularSeasonHonors() {
  const history = ensureLeagueHistory();
  if (history.seasons.some(season => season.year === G.year && (season.awardsFinalized || season.awards))) return;
  let season = history.seasons.find(entry => entry.year === G.year);
  if (!season) {
    season = { year:G.year };
    history.seasons.push(season);
  }
  const entries = G.teams.flatMap(team => team.roster.map(player => ({ player, team, stats:ensureStats(player) })));
  (G.freeAgents || []).filter(player => player.almanacStatsYear === G.year).forEach(player => {
    const team = G.teams.find(candidate => candidate.id === player.previousTeamId);
    if (team) entries.push({ player, team, stats:ensureStats(player) });
  });
  entries.forEach(({ player }) => {
    ensurePlayerAccolades(player);
    player.honors = player.honors.filter(honor => honor !== "All-League" && honor !== "All-Star");
  });
  const played = entries.filter(entry => entry.stats.games > 0);
  entries.length = 0;
  entries.push(...played);
  entries.forEach(entry => {
    entry.score = almanacPlayerScore(entry.player, entry.stats) + Math.min(entry.stats.snaps, 1105) / 200;
  });
  const ranked = candidates => candidates.slice().sort((a, b) => b.score - a.score ||
    String(a.player.id).localeCompare(String(b.player.id)));
  const award = (candidates, key, withWins = false) => {
    const winner = candidates.slice().sort((a, b) =>
      (b.score + (withWins ? b.team.wins * 0.8 : 0)) -
      (a.score + (withWins ? a.team.wins * 0.8 : 0)) ||
      String(a.player.id).localeCompare(String(b.player.id)))[0];
    if (!winner) return null;
    winner.player[key]++;
    return almanacPlayerFact(winner);
  };
  const offensive = entries.filter(entry => ALMANAC_OFFENSE.includes(entry.player.pos));
  const defensive = entries.filter(entry => ALMANAC_DEFENSE.includes(entry.player.pos));
  const rookie = entry => entry.player.draftYear === G.year;
  const comeback = entries.filter(entry => {
    const player = entry.player;
    const prior = player.almanacPreviousSeason;
    const savedPrior = prior && prior.year === G.year - 1 ? prior : null;
    const missed = savedPrior ? savedPrior.gamesMissed :
      player.lastSeasonYear === G.year - 1 ? player.gamesMissedLastSeason : 0;
    const injury = missed >= 6 || (savedPrior && savedPrior.majorLowerBodyInjury);
    const slump = savedPrior && savedPrior.previousScore > 0 && savedPrior.score < savedPrior.previousScore * 0.7 &&
      entry.score > savedPrior.score * 1.5;
    return (injury || slump) && entry.score >= 20;
  });
  const coaches = G.teams.filter(team => team.staff && team.staff.hc).sort((a, b) =>
    ((b.wins - (b.expectationYear === G.year ? b.expectedWins : 8.5)) + b.wins * 0.25) -
    ((a.wins - (a.expectationYear === G.year ? a.expectedWins : 8.5)) + a.wins * 0.25) ||
    a.id - b.id);
  season.awards = {
    mvp:award(offensive.concat(defensive), "mvps", true),
    opoy:award(offensive, "opoys"), dpoy:award(defensive, "dpoys"),
    oroy:award(offensive.filter(rookie), "oroys"), droy:award(defensive.filter(rookie), "droys"),
    cpoy:award(comeback, "cpoys"),
    coty:coaches.length ? { name:coaches[0].staff.hc.name, teamId:coaches[0].id,
      teamName:almanacTeamName(coaches[0]) } : null
  };
  season.allLeague = { first:[], second:[] };
  season.allStars = { Federal:[], Continental:[] };
  Object.entries(ALMANAC_POSITIONS).forEach(([pos, count]) => {
    const position = ranked(entries.filter(entry => entry.player.pos === pos));
    ["first", "second"].forEach((tier, index) => {
      position.slice(index * count, (index + 1) * count).forEach(entry => {
        entry.player[index ? "allLeagueSecond" : "allLeagueFirst"]++;
        entry.player.allProHonors = (entry.player.allProHonors || 0) + 1;
        if (!entry.player.honors.includes("All-League")) entry.player.honors.push("All-League");
        season.allLeague[tier].push(almanacPlayerFact(entry));
      });
    });
    ["Federal", "Continental"].forEach(conf => {
      position.filter(entry => entry.team.conf === conf).slice(0, count).forEach(entry => {
        entry.player.allStarSelections++;
        entry.player.proBowlHonors = (entry.player.proBowlHonors || 0) + 1;
        if (!entry.player.honors.includes("All-Star")) entry.player.honors.push("All-Star");
        season.allStars[conf].push(almanacPlayerFact(entry));
      });
    });
  });
  entries.forEach(({ player, stats, score }) => {
    if (!player.regularCareerStats) {
      player.regularCareerStats = { ...ensureCareerStats(player) };
      if (player.careerStatsLastAddedYear === G.year) player.regularCareerLastYear = G.year;
    }
    if (player.regularCareerLastYear !== G.year) {
      PLAYER_STAT_KEYS.forEach(key => { player.regularCareerStats[key] = (player.regularCareerStats[key] || 0) + stats[key]; });
      player.regularCareerLastYear = G.year;
      if (player.ovr >= 92) player.peakSeasons = (player.peakSeasons || 0) + 1;
    }
    player.regularSeasonSnapshot = { ...stats };
    player.regularSeasonSnapshotYear = G.year;
    const injuries = [player.injury, player.pendingMajorInjury, ...(player.pendingMajorInjuries || [])].filter(Boolean);
    player.almanacPreviousSeason = { year:G.year, score, previousScore:
      player.almanacPreviousSeason ? player.almanacPreviousSeason.score : 0,
      gamesMissed:Math.max(player.gamesMissedThisSeason || 0, player.injuryGamesMissed || 0),
      majorLowerBodyInjury:injuries.some(injury => injury.isLowerBodyMajor) };
  });
  season.awardsFinalized = true;
  updateAlmanacRecords();
}

function finalizeChampionshipHistory() {
  const history = ensureLeagueHistory();
  let season = history.seasons.find(entry => entry.year === G.year);
  if (!season) {
    season = { year:G.year };
    history.seasons.push(season);
  }
  if (season.championshipFinalized || Number.isInteger(season.championId)) return;
  const finalRound = G.playoffs.rounds[G.playoffs.rounds.length - 1];
  const game = finalRound && finalRound[0];
  if (!game || !Number.isInteger(game.winnerId)) return;
  const champion = G.teams[game.winnerId];
  const runnerUp = G.teams[game.winnerId === game.homeId ? game.awayId : game.homeId];
  season.championId = champion.id;
  season.championName = almanacTeamName(champion);
  season.runnerUpId = runnerUp.id;
  season.runnerUpName = almanacTeamName(runnerUp);
  season.score = { champion:game.winnerId === game.homeId ? game.homeScore : game.awayScore,
    runnerUp:game.winnerId === game.homeId ? game.awayScore : game.homeScore };
  season.playoffResults = G.playoffs.rounds.flat().map(result => ({
    round:result.round, homeId:result.homeId, awayId:result.awayId,
    homeName:almanacTeamName(G.teams[result.homeId]), awayName:almanacTeamName(G.teams[result.awayId]),
    homeScore:result.homeScore, awayScore:result.awayScore, winnerId:result.winnerId
  }));
  Object.values(season.allStars || {}).flat().forEach(fact => {
    fact.championshipFinalist = fact.teamId === champion.id || fact.teamId === runnerUp.id;
  });
  champion.roster.filter(player => player.squad === "ACTIVE" || player.onIR || player.squad === "IR")
    .forEach(player => { ensurePlayerAccolades(player); player.championships++; });
  const coach = ensureCoachHistory(champion.staff && champion.staff.hc);
  if (coach) {
    coach.careerChampionships++;
    coach.historySeasonChampionships++;
  }
  season.championshipFinalized = true;
  updateAlmanacRecords();
}

function beginPostseason() {
  finalizeRegularSeasonHonors();
  const seeds = getPlayoffSeeds();
  const round = [];
  ["Federal", "Continental"].forEach(conf => {
    const conferenceSeeds = seeds[conf];
    round.push(
      makePlayoffGame(conferenceSeeds[1].teamId, conferenceSeeds[6].teamId, "WILD_CARD"),
      makePlayoffGame(conferenceSeeds[2].teamId, conferenceSeeds[5].teamId, "WILD_CARD"),
      makePlayoffGame(conferenceSeeds[3].teamId, conferenceSeeds[4].teamId, "WILD_CARD")
    );
  });
  G.playoffs = { seeds, rounds: [round], currentRound: 0, championId: null };
  G.phase = "POSTSEASON";
  G.news.unshift(`${G.year} playoff field set: seven teams from each conference are competing for the league championship.`);
}

function buildNextPlayoffRound() {
  const playoffs = G.playoffs;
  const winners = playoffs.rounds[playoffs.currentRound].map(game => game.winnerId);
  const seedByTeamId = {};
  ["Federal", "Continental"].forEach(conf => playoffs.seeds[conf].forEach(entry => {
    seedByTeamId[entry.teamId] = entry.seed;
  }));
  const nextRound = [];

  if (playoffs.currentRound === 0) {
    ["Federal", "Continental"].forEach(conf => {
      const conferenceWinners = winners.filter(teamId => G.teams[teamId].conf === conf)
        .sort((a, b) => seedByTeamId[a] - seedByTeamId[b]);
      const divisionalSeeds = [1, ...conferenceWinners.map(teamId => seedByTeamId[teamId])]
        .sort((a, b) => a - b);
      nextRound.push(
        makePlayoffGame(playoffs.seeds[conf][divisionalSeeds[0] - 1].teamId,
          playoffs.seeds[conf][divisionalSeeds[3] - 1].teamId, "DIVISIONAL"),
        makePlayoffGame(playoffs.seeds[conf][divisionalSeeds[1] - 1].teamId,
          playoffs.seeds[conf][divisionalSeeds[2] - 1].teamId, "DIVISIONAL")
      );
    });
  } else if (playoffs.currentRound === 1) {
    ["Federal", "Continental"].forEach(conf => {
      const conferenceWinners = winners.filter(teamId => G.teams[teamId].conf === conf)
        .sort((a, b) => seedByTeamId[a] - seedByTeamId[b]);
      nextRound.push(makePlayoffGame(conferenceWinners[0], conferenceWinners[1], "CONFERENCE"));
    });
  } else if (playoffs.currentRound === 2) {
    const federalChampion = winners.find(teamId => G.teams[teamId].conf === "Federal");
    const continentalChampion = winners.find(teamId => G.teams[teamId].conf === "Continental");
    nextRound.push(makePlayoffGame(federalChampion, continentalChampion, "LEAGUE", true));
  }

  playoffs.currentRound++;
  if (nextRound.length) playoffs.rounds.push(nextRound);
  else {
    playoffs.championId = winners[0];
    G.champions = G.champions || [];
    G.champions.unshift({ year: G.year, teamId: playoffs.championId });
    finalizeChampionshipHistory();
    G.news.unshift(`${G.teams[playoffs.championId].city} ${G.teams[playoffs.championId].name} won the ${G.year} League Championship!`);
    beginContractDecisions();
  }
}

function simWeek() {
  const userTeam = G.teams[G.userTeamId];
  const activeCount = userTeam.roster.filter(p => p.squad === "ACTIVE").length;
  if (activeCount > 53) { alert(`Active roster is ${activeCount}/53. Cut or demote players first.`); return; }
  const cap = getTeamCapInfo(userTeam);
  if (cap.space < 0) { alert(`Over salary cap by ${fmtM(Math.abs(cap.space))}. Clear cap space first.`); return; }

  if (G.phase === "REGULAR" && G.week <= 18) {
    initializeSeasonExpectations();
    const completedWeek = G.week;
    G.teams.filter(team => team.id !== G.userTeamId).forEach(manageCpuMedicalRoster);
    signAiFreeAgents({ inSeason:true });
    G.teams.forEach(team => recordRegularWeekCash(team, G.year, G.week));
    if (G.week >= 6 && G.week <= 14) generateWeeklyScoutBuzz(G.week);
    G.lastWeekLogs = [];
    G.schedule[G.week - 1].forEach(g => {
      const isUser = g.homeId === G.userTeamId || g.awayId === G.userTeamId;
      simSingleGame(g, isUser);
      if (isUser) G.lastWeekLogs = g.logs;
    });
    G.teams.forEach(advanceMedicalWeek);
    applySnapDevelopment(G, completedWeek);
    updateAlmanacRecords();
    if (completedWeek >= 7 && completedWeek <= 9) simulateCpuDeadlineTrades(completedWeek);
    if (completedWeek >= 12) evaluatePlayoffClinchStatus();
    G.week++;
    revealEligibleSleepers(G);
    if (G.week > 18) {
      beginPostseason();
    }
  } else if (G.phase === "POSTSEASON" && G.playoffs) {
    G.teams.filter(team => team.id !== G.userTeamId).forEach(manageCpuMedicalRoster);
    signAiFreeAgents({ inSeason:true });
    const round = G.playoffs.rounds[G.playoffs.currentRound];
    G.lastWeekLogs = [];
    round.forEach(game => {
      const isUser = game.homeId === G.userTeamId || game.awayId === G.userTeamId;
      simSingleGame(game, isUser);
      game.winnerId = game.homeScore > game.awayScore ? game.homeId : game.awayId;
      if (isUser) G.lastWeekLogs = game.logs;
    });
    G.teams.forEach(advanceMedicalWeek);
    buildNextPlayoffRound();
  }
  saveGame(); render();
}

function getPlayerAskingTerms(player) {
  const marketAav = getPlayerMarketAav(player);
  const years = player.age >= 32 ? 1 : player.age >= 29 ? 2 : player.age <= 25 ? 4 : 3;
  const discount = isLateVeteranFreeAgent(player) ? 0.82 : 1;
  const baseMarket = discount === 1 ? marketAav : getPlayerMarketAav(player, true);
  const askingAmount = multiplier => roundMoney(round1(baseMarket * multiplier) * discount);
  return {
    years,
    baseSalary: askingAmount(0.82),
    signingBonus: askingAmount(years * 0.18),
    playingTimeBonus: askingAmount(0.06),
    milestoneBonus: askingAmount(0.06),
    marketAav
  };
}

function recordPlayerCashPayment(team, player, amount, category, year, options = {}) {
  if (!Number.isFinite(amount) || amount < 0 || !Number.isInteger(year)) {
    throw new Error("Invalid player cash payment.");
  }
  const amountDollars = Math.round(amount * 1000000);
  if (amountDollars === 0) return;
  if (!Array.isArray(team.playerCashPayments)) team.playerCashPayments = [];
  if (year === 2026) {
    const reconciliations = [
      ["openingBaseObligation", category === "baseSalary" || category === "guaranteedBase"
        ? amountDollars : Math.round((options.reconciledBase || 0) * 1000000)],
      ["openingRosterObligation", category === "rosterBonus" ? amountDollars :
        Math.round((options.reconciledRoster || 0) * 1000000)],
      ["openingWorkoutObligation", category === "workoutBonus" ? amountDollars : 0]
    ];
    reconciliations.forEach(([seedCategory, paid]) => {
      if (!paid) return;
      const seed = team.playerCashPayments.find(payment => payment.year === year &&
        payment.playerId === player.id && payment.category === seedCategory);
      if (seed) seed.amountDollars -= Math.min(seed.amountDollars, paid);
    });
  }
  const payment = { year, playerId: player.id, category, amountDollars };
  if (Number.isInteger(options.week)) payment.week = options.week;
  team.playerCashPayments.push(payment);
  if (options.debitCash !== false) {
    team.cash = Math.round((team.cash - amountDollars / 1000000) * 1000000) / 1000000;
  }
}

function seedOpeningCashObligations(state) {
  if (!state || state.year !== 2026 ||
      !["REGULAR", "POSTSEASON", "CONTRACT_DECISIONS"].includes(state.phase)) return;
  state.teams.forEach(team => {
    if (team.openingCashSeeded) return;
    const existing = (team.playerCashPayments || []).some(payment =>
      payment.year === 2026 && payment.amountDollars > 0);
    const recorded = team.cashSpentByYear && Number(team.cashSpentByYear[2026]) > 0;
    if (existing || recorded) return;
    if (!Array.isArray(team.playerCashPayments)) team.playerCashPayments = [];
    team.roster.filter(player => player.squad === "ACTIVE" || player.squad === "PS" || player.onIR)
      .forEach(player => {
        const contract = player.contract;
        const base = Math.round((contract.baseSalary || 0) * 1000000);
        const bonus = Math.round((contract.proratedBonus || 0) * 1000000);
        if (base) team.playerCashPayments.push({ year:2026, playerId:player.id,
          category:"openingBaseObligation", amountDollars:base });
        if (bonus) team.playerCashPayments.push({ year:2026, playerId:player.id,
          category:"openingBonusObligation", amountDollars:bonus });
        ["rosterBonus", "workoutBonus"].forEach(category => {
          const amount = Math.round((contract[category] || 0) * 1000000);
          if (amount) team.playerCashPayments.push({ year:2026, playerId:player.id,
            category:category === "rosterBonus" ? "openingRosterObligation" : "openingWorkoutObligation",
            amountDollars:amount });
        });
      });
    team.openingCashSeeded = true;
  });
}

function clearUnpaidOpeningCash(team, playerId = null) {
  (team.playerCashPayments || []).forEach(payment => {
    if (payment.year === 2026 && (playerId === null || payment.playerId === playerId) &&
        ["openingBaseObligation", "openingRosterObligation", "openingWorkoutObligation"].includes(payment.category)) {
      payment.amountDollars = 0;
    }
  });
}

function recordRegularWeekCash(team, year, week) {
  if (!Array.isArray(team.cashFloorYears)) team.cashFloorYears = [];
  let season = team.cashFloorYears.find(entry => entry.year === year);
  if (!season) {
    season = { year, baseCapDollars: Math.round(G.leagueBaseCap * 1000000),
      complete: week === 1, paidWeeks: [] };
    team.cashFloorYears.push(season);
  }
  if (season.paidWeeks.includes(week)) return;
  if (week !== season.paidWeeks.length + 1) season.complete = false;
  team.roster.filter(player => player.squad === "ACTIVE" || player.squad === "PS" || player.onIR)
    .forEach(player => {
      if ((player.squad === "ACTIVE" || player.onIR) && player.suspensionGames > 0) return;
      if (player.squad === "ACTIVE" || player.onIR) {
        ["rosterBonus", "workoutBonus"].forEach(category => {
          const paidYear = `${category}PaidYear`;
          if (player.contract[paidYear] === year || !(player.contract[category] > 0)) return;
          recordPlayerCashPayment(team, player, player.contract[category], category, year,
            { week, debitCash: false });
          player.contract[paidYear] = year;
        });
      }
      const annualSalary = Number.isFinite(player.contract.payrollBaseSalary)
        ? player.contract.payrollBaseSalary : player.contract.baseSalary;
      const salaryDollars = Math.round(annualSalary * 1000000);
      const installment = Math.round(salaryDollars * week / 18) -
        Math.round(salaryDollars * (week - 1) / 18);
      recordPlayerCashPayment(team, player, installment / 1000000, "baseSalary", year,
        { week, debitCash: false });
    });
  season.paidWeeks.push(week);
  if (year === 2026 && week === 18) clearUnpaidOpeningCash(team);
}

function getCashFloorWindow(team, year) {
  const start = 2026 + Math.floor((year - 2026) / 3) * 3;
  const years = (team.cashFloorYears || []).filter(entry => entry.year >= start && entry.year <= year);
  const spentDollars = (team.playerCashPayments || [])
    .filter(payment => payment.year >= start && payment.year <= year)
    .reduce((sum, payment) => sum + payment.amountDollars, 0);
  const baseCapDollars = years.reduce((sum, entry) => sum + entry.baseCapDollars, 0);
  const complete = years.length === 3 && years.every(entry => entry.complete && entry.paidWeeks.length === 18);
  return { start, yearInWindow: year - start + 1, years, spentDollars, baseCapDollars,
    minimumDollars: Math.floor((baseCapDollars * 9 + 9) / 10), complete };
}

function assessCashFloor(team, year, rollover) {
  const window = getCashFloorWindow(team, year);
  if (window.yearInWindow !== 3 || !window.complete) return rollover;
  if (!Array.isArray(team.cashFloorPenalties)) team.cashFloorPenalties = [];
  if (team.cashFloorPenalties.some(entry => entry.windowStart === window.start)) return rollover;
  const deficit = Math.max(0, window.minimumDollars - window.spentDollars);
  const players = team.roster.slice().sort((a, b) => String(a.id).localeCompare(String(b.id)));
  if (deficit && !players.length) throw new Error("Cannot distribute a cash floor penalty without roster players.");
  const fromRollover = Math.min(Math.round(rollover * 1000000), deficit);
  const cashCharge = deficit - fromRollover;
  const distributions = players.map((player, index) => ({
    playerId: player.id,
    amountDollars: Math.floor(deficit / players.length) + (index < deficit % players.length ? 1 : 0)
  })).filter(entry => entry.amountDollars > 0);
  team.cash = Math.round(team.cash * 1000000 - cashCharge) / 1000000;
  team.cashFloorPenalties.push({ windowStart: window.start, year, deficitDollars: deficit,
    rolloverDollars: fromRollover, cashDollars: cashCharge, distributions });
  if (deficit) G.news.unshift(`${team.city} ${team.name} paid a cash floor shortfall of ${fmtM(deficit / 1000000)} to its roster.`);
  return (Math.round(rollover * 1000000) - fromRollover) / 1000000;
}

function getCurrentPlayerPaymentYear() {
  return G.phase === "OFFSEASON" ? G.year + 1 : G.year;
}

function getMilestoneDescription(player) {
  const milestones = {
    QB: "30 passing TDs",
    RB: "8 total TDs",
    WR: "8 receiving TDs",
    TE: "8 receiving TDs",
    DL: "10 sacks",
    LB: "100 tackles",
    CB: "4 interceptions",
    S: "4 interceptions"
  };
  return milestones[player.pos] || "16 games played";
}

function getProjectedTeamCapSpace(team) {
  const rollover = G.pendingSeasonRollover;
  if (!rollover) return getTeamCapInfo(team).space;
  const commitments = team.roster.reduce((total, player) =>
    total + getProjectedPlayerCommitment(player), team.deadCapNext);
  return roundMoney(rollover.nextLeagueBaseCap + (rollover.rolloverCaps[team.id] || 0) - commitments);
}

function getFutureBonusSchedule(contract) {
  if (Array.isArray(contract.bonusProrationSchedule)) return contract.bonusProrationSchedule.slice(1);
  return Array.from({ length: Math.max(0, contract.yearsLeft - 1) }, () => contract.proratedBonus);
}

function getPlayerContractLedger(player, state) {
  const contract = player && player.contract;
  if (!contract || !state) return [];
  const years = Math.max(0, Math.floor(contract.yearsLeft || 0));
  const voidYears = Math.max(0, Math.floor(contract.voidYears || 0));
  const count = Math.max(years + voidYears,
    Array.isArray(contract.bonusProrationSchedule) ? contract.bonusProrationSchedule.length : 0);
  const year = state.phase === "OFFSEASON" ? state.year + 1 : state.year;
  const bonus = Array.from({ length:count }, (_, index) =>
    Array.isArray(contract.bonusProrationSchedule) ? contract.bonusProrationSchedule[index] || 0 :
      index < years ? contract.proratedBonus || 0 : 0);
  const futureBase = Number.isFinite(contract.baseSalaryAfterRestructure) ? contract.baseSalaryAfterRestructure :
    Number.isFinite(contract.baseSalaryAfterTrade) ? contract.baseSalaryAfterTrade : contract.baseSalary || 0;
  const salary = index => index >= years ? 0 : index === 0 ? contract.baseSalary || 0 :
    Array.isArray(contract.baseSalarySchedule) ? contract.baseSalarySchedule[index] || 0 : futureBase;
  const team = (state.teams || []).find(candidate => (candidate.roster || []).includes(player));
  const paidBase = (team && team.playerCashPayments || []).filter(payment =>
    payment.year === year && payment.playerId === player.id && payment.category === "baseSalary")
    .reduce((sum, payment) => sum + payment.amountDollars, 0) / 1000000;
  return bonus.map((proratedBonus, index) => {
    const isVoidYear = index >= years;
    const baseSalary = salary(index);
    const roster = index === 0 ? contract.rosterBonus || 0 :
      Number.isFinite(contract.rosterBonusAfterRestructure) ? contract.rosterBonusAfterRestructure :
        Number.isFinite(contract.rosterBonusAfterTrade) ? contract.rosterBonusAfterTrade : contract.rosterBonus || 0;
    const workout = index === 0 ? contract.workoutBonus || 0 :
      Number.isFinite(contract.workoutBonusAfterTrade) ? contract.workoutBonusAfterTrade : contract.workoutBonus || 0;
    const remaining = bonus.slice(index).reduce((sum, value) => sum + value, 0);
    const scheduledHit = baseSalary + proratedBonus + (isVoidYear ? 0 : roster + workout);
    const totalCapHit = isVoidYear ? index === years ? remaining : 0 : scheduledHit;
    const guaranteedSchedule = Array.from({ length:Math.max(years, (contract.guaranteedBaseSchedule || []).length) },
      (_, i) => {
        if (i < index) return 0;
        const vested = contract.rollingGuarantee && index > 0
          ? i - index < Math.min(2, years - index) : i < (contract.guaranteedBaseYears || 0);
        const projectedSalary = index === 0 && i > 0 && !Array.isArray(contract.baseSalarySchedule)
          ? Number.isFinite(contract.baseSalaryAfterRestructure) ? contract.baseSalaryAfterRestructure : contract.baseSalary || 0
          : salary(i);
        return Math.max(vested ? projectedSalary : 0, (contract.guaranteedBaseSchedule || [])[i] || 0);
      }).reduce((sum, value) => sum + value, 0);
    let remainingGuarantee = contract.guaranteedAmount || 0;
    if (contract.guaranteePercentage) {
      for (let future = 1; future <= index; future++) {
        remainingGuarantee = roundMoney(Math.max(0, remainingGuarantee -
          (salary(future) + bonus[future]) * contract.guaranteePercentage));
      }
    }
    const guaranteedAmount = Math.max(0, remainingGuarantee - remaining);
    const guaranteedBase = Math.max(guaranteedSchedule, guaranteedAmount);
    const paidBonuses = index === 0
      ? (contract.rosterBonusPaidYear === year ? roster : 0) +
        (contract.workoutBonusPaidYear === year ? workout : 0) : 0;
    const paidExtra = index === 0 ? Math.max(0, paidBase - Math.min(baseSalary, guaranteedBase)) : 0;
    const preJuneDead = roundMoney(remaining + guaranteedBase + paidBonuses + paidExtra);
    const postJuneDead = roundMoney(proratedBonus + guaranteedBase + paidBonuses + paidExtra);
    return {
      year:year + index, baseSalary:roundMoney(baseSalary), proratedBonus:roundMoney(proratedBonus),
      totalCapHit:roundMoney(totalCapHit), isVoidYear,
      preJuneDead:isVoidYear ? null : preJuneDead,
      preJuneSavings:isVoidYear ? null : roundMoney(totalCapHit - preJuneDead),
      postJuneDead:isVoidYear ? null : postJuneDead,
      postJuneNext:isVoidYear ? null : roundMoney(Math.max(0, remaining - proratedBonus)),
      postJuneSavings:isVoidYear ? null : roundMoney(totalCapHit - postJuneDead)
    };
  });
}

function getFutureGuaranteedBaseSchedule(contract) {
  if (Array.isArray(contract.guaranteedBaseSchedule)) return contract.guaranteedBaseSchedule.slice(1);
  if (!Number.isFinite(contract.guaranteedAmount) || !contract.guaranteePercentage) return [];
  const futureBonus = getFutureBonusSchedule(contract).reduce((sum, amount) => sum + amount, 0);
  const annualGuarantee = (contract.baseSalary + contract.proratedBonus) * contract.guaranteePercentage;
  let remaining = roundMoney(Math.max(0, contract.guaranteedAmount - annualGuarantee - futureBonus));
  const futureBase = Number.isFinite(contract.baseSalaryAfterRestructure)
    ? contract.baseSalaryAfterRestructure : Number.isFinite(contract.baseSalaryAfterTrade)
      ? contract.baseSalaryAfterTrade : contract.baseSalary;
  return Array.from({ length: Math.max(0, contract.yearsLeft - 1) }, (_, index) => {
    const salary = Array.isArray(contract.baseSalarySchedule) ? contract.baseSalarySchedule[index + 1] : futureBase;
    const amount = roundMoney(Math.min(salary, remaining));
    remaining = roundMoney(Math.max(0, remaining - amount));
    return amount;
  });
}

function getProjectedPlayerCommitment(player) {
  const contract = player.pendingContract || player.contract;
  if (player.freeAgentRights && !player.pendingContract) {
    return round1(player.freeAgentRights.salary +
      getFutureBonusSchedule(contract).reduce((sum, amount) => sum + amount, 0));
  }
  if (!player.pendingContract && (player.pendingRelease || contract.yearsLeft <= 1)) {
    return round1(getFutureBonusSchedule(contract).reduce((sum, amount) => sum + amount, 0));
  }
  if (player.squad !== "ACTIVE") return 0.3;
  const bonus = !player.pendingContract && Array.isArray(contract.bonusProrationSchedule)
    ? contract.bonusProrationSchedule[1] || 0 : contract.proratedBonus;
  const base = !player.pendingContract && Array.isArray(contract.baseSalarySchedule)
    ? contract.baseSalarySchedule[1] : !player.pendingContract && Number.isFinite(contract.baseSalaryAfterRestructure)
    ? contract.baseSalaryAfterRestructure : !player.pendingContract && Number.isFinite(contract.baseSalaryAfterTrade)
      ? contract.baseSalaryAfterTrade : contract.baseSalary;
  const rosterBonus = !player.pendingContract && Number.isFinite(contract.rosterBonusAfterRestructure)
    ? contract.rosterBonusAfterRestructure : !player.pendingContract && Number.isFinite(contract.rosterBonusAfterTrade)
      ? contract.rosterBonusAfterTrade : contract.rosterBonus || 0;
  const workoutBonus = !player.pendingContract && Number.isFinite(contract.workoutBonusAfterTrade)
    ? contract.workoutBonusAfterTrade : contract.workoutBonus || 0;
  return round1(base + bonus + rosterBonus + workoutBonus + (player.pendingVoidAcceleration || 0));
}

function getEffectiveContractOffer(offer) {
  if (!offer || typeof offer !== "object") return null;
  const structure = offer.bonusStructure === undefined ? "standard" : offer.bonusStructure;
  if (!["standard", "front_loaded", "back_loaded"].includes(structure) ||
      !Number.isInteger(offer.years) || offer.years < 1 || offer.years > 5 ||
      !Number.isFinite(offer.baseSalary) || offer.baseSalary <= 0 ||
      !Number.isFinite(offer.signingBonus) || offer.signingBonus < 0) return null;
  const effective = { ...offer, bonusStructure: structure };
  if (structure === "standard") {
    effective.baseSalarySchedule = Array(offer.years).fill(offer.baseSalary);
    return effective;
  }
  if (Math.abs(offer.baseSalary * 10 - Math.round(offer.baseSalary * 10)) > 1e-8 ||
      Math.abs(offer.signingBonus * 10 - Math.round(offer.signingBonus * 10)) > 1e-8) return null;
  const minimum = 0.9;
  const totalBase = Math.round(offer.baseSalary * offer.years * 10);
  const totalBonus = Math.round(offer.signingBonus * 10);
  const minimumTenths = Math.round(minimum * 10);
  if (totalBase < minimumTenths * offer.years || (structure === "back_loaded" && offer.years < 2)) return null;
  let bonusTenths;
  let baseTenths;
  if (structure === "front_loaded") {
    bonusTenths = totalBonus + Math.round((totalBase - minimumTenths * offer.years) * 0.6);
    baseTenths = totalBase + totalBonus - bonusTenths;
    effective.baseSalarySchedule = Array.from({ length: offer.years }, (_, index) =>
      (Math.floor(baseTenths / offer.years) + (index < baseTenths % offer.years ? 1 : 0)) / 10);
  } else {
    bonusTenths = Math.round((totalBase + totalBonus) * 0.2);
    baseTenths = totalBase + totalBonus - bonusTenths;
    if (baseTenths < minimumTenths * offer.years) return null;
    const extra = baseTenths - minimumTenths * offer.years;
    const weights = Array.from({ length: offer.years - 1 }, (_, index) => index + 1);
    const weightTotal = weights.reduce((sum, weight) => sum + weight, 0);
    let remaining = extra;
    effective.baseSalarySchedule = [minimum];
    weights.forEach((weight, index) => {
      const share = index === weights.length - 1 ? remaining : Math.floor(extra * weight / weightTotal);
      remaining -= share;
      effective.baseSalarySchedule.push((minimumTenths + share) / 10);
    });
  }
  effective.baseSalary = effective.baseSalarySchedule[0];
  effective.signingBonus = bonusTenths / 10;
  return effective;
}

function getOfferBonusSchedule(player, offer, isResigning) {
  const voidYears = offer.voidYears === undefined ? 0 : offer.voidYears;
  if (!Number.isInteger(voidYears) || voidYears < 0 || voidYears > 4) return null;
  const carried = isResigning ? getFutureBonusSchedule(player.contract) : [];
  if (carried.length > offer.years) return null;
  const length = offer.years + voidYears;
  const proratedYears = Math.min(5, length);
  const tenths = Math.round(offer.signingBonus * 10);
  return Array.from({ length }, (_, index) => round1((carried[index] || 0) +
    (index < proratedYears
      ? (Math.floor(tenths / proratedYears) + (index < tenths % proratedYears ? 1 : 0)) / 10
      : 0)));
}

function getNegotiationCapPreview(team, offer, player = null, isEffective = false) {
  let capBefore = G.phase === "CONTRACT_DECISIONS"
    ? getProjectedTeamCapSpace(team)
    : getTeamCapInfo(team).space;
  offer = isEffective ? offer : getEffectiveContractOffer(offer);
  if (!offer) return { capBefore, capHit: null, capAfter: null };
  const years = Number(offer.years);
  const baseSalary = Number(offer.baseSalary);
  const signingBonus = Number(offer.signingBonus);
  const rosterBonus = offer.rosterBonus === undefined ? 0 : Number(offer.rosterBonus);
  const workoutBonus = offer.workoutBonus === undefined ? 0 : Number(offer.workoutBonus);
  if (!Number.isInteger(years) || years < 1 || years > 5 ||
      !Number.isFinite(baseSalary) || baseSalary <= 0 ||
      !Number.isFinite(signingBonus) || signingBonus < 0 ||
      !Number.isFinite(rosterBonus) || rosterBonus < 0 ||
      !Number.isFinite(workoutBonus) || workoutBonus < 0) {
    return { capBefore, capHit: null, capAfter: null };
  }
  const isResigning = G.phase === "CONTRACT_DECISIONS" && player;
  if (isResigning && G.pendingSeasonRollover) {
    capBefore = roundMoney(capBefore + getProjectedPlayerCommitment(player));
  } else if (player && player.freeAgentRights && player.freeAgentRights.teamId === team.id) {
    capBefore = roundMoney(capBefore + player.freeAgentRights.salary);
  }
  const schedule = getOfferBonusSchedule(player, { ...offer, years, signingBonus }, isResigning);
  if (!schedule) return { capBefore, capHit: null, capAfter: null };
  const capHit = round1(baseSalary + rosterBonus + workoutBonus + schedule[0]);
  return { capBefore, capHit, capAfter: roundMoney(capBefore - capHit) };
}

function getPositionContractComparison(player, offerCapHit) {
  const positionPeers = G.teams.flatMap(team => team.roster)
    .filter(candidate => candidate.id !== player.id &&
      candidate.squad === "ACTIVE" && candidate.pos === player.pos &&
      candidate.contract && Number.isFinite(candidate.contract.baseSalary) &&
      Number.isFinite(candidate.contract.proratedBonus))
    .map(candidate => ({
      capHit: getPlayerContractCapHit(candidate),
      ovr: candidate.ovr,
      age: candidate.age
    }));
  const similarPeers = positionPeers.filter(peer =>
    Math.abs(peer.ovr - player.ovr) <= 5 && Math.abs(peer.age - player.age) <= 4);
  const ratingPeers = positionPeers.filter(peer => Math.abs(peer.ovr - player.ovr) <= 5);
  const peers = similarPeers.length >= 3
    ? similarPeers
    : ratingPeers.length >= 3
      ? ratingPeers
      : positionPeers;
  const basis = peers === similarPeers
    ? "similar age and rating"
    : peers === ratingPeers && ratingPeers.length >= 3
      ? "similar rating"
      : "all active players at this position";
  const averageCapHit = peers.length
    ? round1(peers.reduce((total, peer) => total + peer.capHit, 0) / peers.length)
    : getPlayerMarketAav(player);
  return {
    averageCapHit,
    count: peers.length,
    basis: peers.length ? basis : "estimated positional market value",
    difference: Number.isFinite(offerCapHit) ? round1(averageCapHit - offerCapHit) : null
  };
}

function getReservedRosterSlots(team, excludingPlayerId = null, excludingSheetId = null) {
  return (G.freeAgents || []).filter(player => player.id !== excludingPlayerId &&
    player.freeAgentRights && player.freeAgentRights.teamId === team.id).length +
    (G.offerSheets || []).filter(sheet => sheet.status === "PENDING" &&
      sheet.id !== excludingSheetId && sheet.signingTeamId === team.id).length;
}

function getRosterLimit() {
  return G.phase === "OFFSEASON" && ["DRAFT", "POST_DRAFT", "FINAL_ROSTER"].includes(G.offseasonStage) ? 90 : 53;
}

function getRosterSlotCount(team) {
  return team.roster.filter(player => getRosterLimit() === 90
    ? player.squad !== "PS" : player.squad === "ACTIVE").length;
}

function evaluateFreeAgentOffer(player, team, offer) {
  const isResigning = G.phase === "CONTRACT_DECISIONS";
  if (!isResigning && !["OFFSEASON", "REGULAR", "POSTSEASON"].includes(G.phase)) {
    return { accepted: false, reason: "Negotiations open after expiring-contract decisions." };
  }
  const playerIsAvailable = player && (isResigning
    ? team.roster.some(candidate => candidate.id === player.id) &&
      !player.pendingContract && !player.pendingRelease &&
      (G.pendingContractDecisions.includes(player.id) || player.contract.yearsLeft > 1)
    : G.freeAgents.some(candidate => candidate.id === player.id));
  if (!player || !playerIsAvailable) {
    return { accepted: false, reason: "This player is no longer available." };
  }
  if (!isResigning && player.freeAgentRights && player.freeAgentRights.type === "ERFA" &&
      player.freeAgentRights.teamId !== team.id) {
    return { accepted: false, reason: "Exclusive-rights players cannot negotiate with another team." };
  }
  if (!isResigning && (G.offerSheets || []).some(sheet =>
    sheet.status === "PENDING" && sheet.playerId === player.id)) {
    return { accepted: false, reason: "This player already has a pending offer sheet." };
  }
  if (isResigning && player.squad === "PS") {
    return { accepted: false, reason: "Practice-squad contracts are renewed at the standard rate." };
  }
  if (!offer || typeof offer !== "object") {
    return { accepted: false, reason: "Enter a valid contract offer." };
  }
  ensureContractTraits(player);
  if (offer.autoRestructureClause !== undefined && typeof offer.autoRestructureClause !== "boolean") {
    return { accepted: false, reason: "Select a valid auto-restructure clause option." };
  }
  if (offer.rollingGuarantee !== undefined && typeof offer.rollingGuarantee !== "boolean") {
    return { accepted: false, reason: "Select a valid rolling guarantee option." };
  }
  const rosterBonus = offer.rosterBonus === undefined ? 0 : offer.rosterBonus;
  const workoutBonus = offer.workoutBonus === undefined ? 0 : offer.workoutBonus;
  const money = [offer.baseSalary, offer.signingBonus, offer.playingTimeBonus, offer.milestoneBonus,
    rosterBonus, workoutBonus];
  if (!Number.isInteger(offer.years) || offer.years < 1 || offer.years > 5 ||
      money.some(amount => !Number.isFinite(amount) || amount < 0) || offer.baseSalary <= 0) {
    return { accepted: false, reason: "Enter a valid contract term and non-negative offer amounts." };
  }
  if (!isResigning && G.phase !== "OFFSEASON" && offer.years !== 1) {
    return { accepted: false, reason: "In-season free-agent contracts must be for one year." };
  }
  offer = getEffectiveContractOffer(offer);
  if (!offer) {
    return { accepted: false, reason: "The selected structure requires amounts in $0.1M increments, minimum salaries, and at least two years for a back-loaded contract." };
  }
  if (offer.rollingGuarantee && offer.years < 2) {
    return { accepted: false, reason: "Rolling guarantees require a multi-year contract." };
  }
  if (offer.autoRestructureClause && !canOfferAutoRestructureClause(player, isResigning, offer.years)) {
    return { accepted: false, reason: "The auto-restructure clause requires a long-term extension for a Team Loyal player rated 90 or higher without the Mercenary trait." };
  }
  const reservedSlots = getReservedRosterSlots(team, player.id);
  if (!isResigning && getRosterSlotCount(team) + reservedSlots >= getRosterLimit()) {
    return { accepted: false, reason: `Your roster is full (${getRosterLimit()} players). Create a roster spot before signing a player.` };
  }
  const schedule = getOfferBonusSchedule(player, offer, isResigning);
  if (!schedule) {
    return { accepted: false, reason: "Enter 0–4 void years and extend through all remaining bonus years." };
  }
  const carriedGuaranteeYears = isResigning
    ? Math.max(0, (player.contract.guaranteedBaseYears || 0) - 1) : 0;
  const carriedGuaranteeSchedule = isResigning ? getFutureGuaranteedBaseSchedule(player.contract) : [];
  if (carriedGuaranteeSchedule.some((amount, index) => amount > (offer.baseSalarySchedule[index] || 0))) {
    return { accepted: false, reason: "The extension must preserve the player's vested future base salary." };
  }
  if (carriedGuaranteeYears > 0) {
    const previousFutureBase = Number.isFinite(player.contract.baseSalaryAfterRestructure)
      ? player.contract.baseSalaryAfterRestructure : player.contract.baseSalary;
    if (Array.from({ length: carriedGuaranteeYears }, (_, index) =>
      offer.baseSalarySchedule[index] < (Array.isArray(player.contract.baseSalarySchedule)
        ? player.contract.baseSalarySchedule[index + 1] : previousFutureBase)).some(Boolean)) {
      return { accepted: false, reason: "The extension must preserve the player's vested future base salary." };
    }
  }
  const capHit = round1(offer.baseSalary + rosterBonus + workoutBonus + schedule[0]);
  const capSpace = getNegotiationCapPreview(team, offer, player, true).capBefore;
  if (capHit > capSpace) return { accepted: false, reason: `That offer adds ${fmtM(capHit)} to the cap, but only ${fmtM(capSpace)} is available.` };
  if (offer.signingBonus > team.cash) return { accepted: false, reason: `The signing bonus exceeds your available cash of ${fmtM(team.cash)}.` };

  const marketAav = getPlayerMarketAav(player);
  const offerAav = offer.baseSalarySchedule.reduce((sum, amount) => sum + amount, 0) / offer.years +
    rosterBonus + workoutBonus + offer.signingBonus / offer.years +
    (offer.playingTimeBonus + offer.milestoneBonus) * 0.5;
  const preferences = getPlayerPreferences(player);
  const gamesPlayed = Math.max(1, team.wins + team.losses);
  const winRate = team.wins / gamesPlayed;
  const positionDepth = team.roster.filter(p => p.id !== player.id && p.squad === "ACTIVE" && p.pos === player.pos).length;
  const positionTarget = POS_TARGETS[player.pos] || 1;
  const roleOpportunity = 1 - positionDepth / positionTarget;
  const desired = getPlayerAskingTerms(player);
  const desiredCapHit = desired.baseSalary + desired.signingBonus / desired.years;
  const basePayFit = offer.baseSalary / capHit - desired.baseSalary / desiredCapHit;
  const structureScore = ((preferences.basePay - 50) / 50) * basePayFit * 18;
  const score = 50 + ((offerAav / marketAav) - 1) * 80 +
    ((preferences.winning - 50) / 50) * (winRate - 0.5) * 20 +
    ((preferences.market - 50) / 50) * (team.marketSize - 1.2) * 12 +
    ((preferences.role - 50) / 50) * roleOpportunity * 10 +
    (isResigning || player.previousTeamId === team.id ? ((preferences.loyalty - 50) / 50) * 10 : 0) -
    Math.abs(offer.years - desired.years) * 1.5 + structureScore +
    (team.id === G.userTeamId ? getGmModifier("negotiation") : 0);
  const status = score >= 53 ? "IMMEDIATE" : score >= 40 ? "CONSIDER" : "UNLIKELY";
  return {
    accepted: status === "IMMEDIATE",
    score: round1(score),
    status,
    capHit,
    offerAav: round1(offerAav),
    marketAav,
    reason: status === "IMMEDIATE"
      ? "The player accepted your offer."
      : status === "CONSIDER"
        ? "The player is considering the offer but needs a stronger fit before agreeing."
        : "The player is unlikely to sign. Improve the value, contract length, or fit with their priorities."
  };
}

function canOfferAutoRestructureClause(player, isResigning, years) {
  return Boolean(isResigning && years >= 3 && player && player.ovr >= 90 &&
    Array.isArray(player.traits) && player.traits.includes("Team Loyal") &&
    !player.traits.includes("Mercenary"));
}

function signFreeAgent(playerId, offer) {
  const team = G.teams[G.userTeamId];
  const isResigning = G.phase === "CONTRACT_DECISIONS";
  const player = isResigning
    ? team.roster.find(candidate => candidate.id === playerId)
    : G.freeAgents.find(candidate => candidate.id === playerId);
  if (!player) return { accepted: false, reason: "This player is no longer available." };
  const response = evaluateFreeAgentOffer(player, team, offer);
  if (!response.accepted) return response;
  if (!isResigning && player.freeAgentRights && player.freeAgentRights.teamId !== team.id) {
    return submitProtectedOffer(team, player, offer, response.capHit);
  }

  offer = getEffectiveContractOffer(offer);
  recordPlayerCashPayment(team, player, offer.signingBonus, "signingBonus",
    isResigning ? G.year + 1 : getCurrentPlayerPaymentYear());
  const bonusProrationSchedule = getOfferBonusSchedule(player, offer, isResigning);
  const contract = {
    yearsLeft: offer.years,
    originalYears: offer.years,
    baseSalary: round1(offer.baseSalary),
    baseSalarySchedule: offer.baseSalarySchedule.slice(),
    bonusStructure: offer.bonusStructure,
    rosterBonus: round1(offer.rosterBonus || 0),
    workoutBonus: round1(offer.workoutBonus || 0),
    proratedBonus: bonusProrationSchedule[0],
    bonusProrationSchedule,
    voidYears: offer.voidYears || 0,
    autoRestructureClause: Boolean(offer.autoRestructureClause),
    rollingGuarantee: Boolean(offer.rollingGuarantee),
    guaranteedBaseYears: Math.max(offer.rollingGuarantee ? Math.min(2, offer.years) : 0,
      isResigning ? Math.max(0, (player.contract.guaranteedBaseYears || 0) - 1) : 0),
    guaranteedBaseSchedule: isResigning ? getFutureGuaranteedBaseSchedule(player.contract) : [],
    incentives: {
      playingTime: round1(offer.playingTimeBonus),
      milestone: round1(offer.milestoneBonus)
    }
  };
  if (isResigning) {
    player.pendingContract = contract;
    if (player.draftedBy === team.id) {
      ensureContractTraits(player);
      if (!player.traits.includes("Mercenary")) addProgressionTrait(player, "Team Loyal", []);
    }
    player.pendingTopExtension = isTopTenExtension(player, contract);
    player.pendingHighGuarantee = offer.signingBonus >=
      (offer.baseSalarySchedule.reduce((sum, amount) => sum + amount, 0) + offer.signingBonus) * 0.5;
    G.pendingContractDecisions = G.pendingContractDecisions.filter(id => id !== playerId);
    G.news.unshift(`${team.city} ${team.name} re-signed ${player.pos} ${player.name} to a ${offer.years}-year contract.`);
  } else {
    recordCompensatorySigning(player, team, offer.baseSalarySchedule.reduce((sum, amount) => sum + amount, 0) / offer.years + (offer.rosterBonus || 0) +
      (offer.workoutBonus || 0) + offer.signingBonus / offer.years);
    discoverChipProspect(player);
    delete player.undraftedFreeAgent;
    player.contract = contract;
    if (player.freeAgentRights) {
      player.compensatoryEligible = false;
      delete player.freeAgentRights;
    } else if (G.offseasonStage !== "FREE_AGENCY") {
      player.compensatoryEligible = false;
    }
    player.squad = "ACTIVE";
    player.freeAgentAcquisitionYear = getCurrentPlayerPaymentYear();
    team.roster.push(player);
    G.freeAgents = G.freeAgents.filter(candidate => candidate.id !== playerId);
    G.news.unshift(`${team.city} ${team.name} signed ${player.pos} ${player.name} to a ${offer.years}-year contract.`);
  }
  saveGame();
  render();
  return response;
}

function signAiFreeAgents(options = {}) {
  G.teams.filter(team => team.id !== G.userTeamId).forEach(team => {
    Object.entries(POS_TARGETS).forEach(([position, target]) => {
      const attempted = new Set();
      const heldPlayers = () => (G.freeAgents || []).filter(player =>
        player.freeAgentRights && player.freeAgentRights.teamId === team.id);
      const pendingOffers = () => (G.offerSheets || []).filter(sheet =>
        sheet.status === "PENDING" && sheet.signingTeamId === team.id);
      while (team.roster.filter(player => player.squad === "ACTIVE" && player.pos === position).length +
          heldPlayers().filter(player => player.pos === position).length +
          pendingOffers().filter(sheet => {
            const player = G.freeAgents.find(candidate => candidate.id === sheet.playerId);
            return player && player.pos === position;
          }).length < target) {
        if (getRosterSlotCount(team) + heldPlayers().length + pendingOffers().length >= getRosterLimit()) break;
        const capSpace = getTeamCapInfo(team).space;
        if (capSpace < 0.9) break;
        const available = G.freeAgents
          .filter(player => player.pos === position && (!options.inSeason || !player.freeAgentRights) &&
            getPlayerMarketAav(player) <= capSpace &&
            !attempted.has(player.id) && !(G.offerSheets || []).some(sheet =>
              sheet.status === "PENDING" && sheet.playerId === player.id))
          .sort((a, b) => b.ovr - a.ovr);
        let player = available[0];
        if (player) {
          if (player.freeAgentRights) {
            attempted.add(player.id);
            const offer = { years: 1, baseSalary: round1(getPlayerMarketAav(player) * 1.1),
              signingBonus: 0, playingTimeBonus: 0, milestoneBonus: 0 };
            const response = evaluateFreeAgentOffer(player, team, offer);
            if (response.accepted) submitProtectedOffer(team, player, offer, response.capHit);
            continue;
          }
          discoverChipProspect(player);
          delete player.undraftedFreeAgent;
          const marketAav = getPlayerMarketAav(player);
          const floorNeed = getCpuCashFloorNeed(team);
          const premium = Math.max(0, Math.min(floorNeed, capSpace - marketAav, marketAav));
          const salary = Math.floor((marketAav + premium) * 10 + 1e-8) / 10;
          recordCompensatorySigning(player, team, salary);
          G.freeAgents = G.freeAgents.filter(candidate => candidate.id !== player.id);
          player.contract = { yearsLeft: 1, originalYears: 1, baseSalary: salary, proratedBonus: 0 };
          player.freeAgentAcquisitionYear = getCurrentPlayerPaymentYear();
          if (G.offseasonStage !== "FREE_AGENCY") player.compensatoryEligible = false;
        } else if (options.inSeason) {
          break;
        } else {
          player = genPlayer(position, false, "depth");
          player.contract = { yearsLeft: 1, originalYears: 1, baseSalary: 0.9, proratedBonus: 0 };
        }
        player.squad = "ACTIVE";
        team.roster.push(player);
      }
    });
    improveCpuCashFloor(team);
  });
}

function improveCpuCashFloor(team) {
  const attempted = new Set();
  while (getCpuCashFloorNeed(team) > 0) {
    const candidates = (G.freeAgents || []).filter(player => !player.freeAgentRights &&
      !attempted.has(player.id) && !(G.offerSheets || []).some(sheet =>
        sheet.status === "PENDING" && sheet.playerId === player.id))
      .sort((a, b) => b.ovr - a.ovr);
    let changed = false;
    for (const player of candidates) {
      attempted.add(player.id);
      const replaceable = team.roster.filter(candidate =>
        candidate.squad === "ACTIVE" && candidate.pos === player.pos && candidate.ovr < player.ovr &&
        !candidate.pendingContract && !candidate.pendingRelease)
        .sort((a, b) => a.ovr - b.ovr)[0];
      if (!replaceable) continue;
      const dead = getCutDeadCap(replaceable);
      const maximum = getTeamCapInfo(team).space + getPlayerContractCapHit(replaceable) - dead.totalAccel;
      const market = getPlayerMarketAav(player);
      const replacedSalary = replaceable.contract.baseSalary + getContractRosterAndWorkoutBonus(replaceable.contract);
      const salary = Math.floor(Math.min(maximum, market * 2,
        Math.max(market, replacedSalary + getCpuCashFloorNeed(team))) * 10 + 1e-8) / 10;
      if (salary < market || salary <= replacedSalary) continue;
      team.deadCapCurrent = roundMoney(team.deadCapCurrent + dead.totalAccel);
      if (dead.guaranteedBase) {
        recordPlayerCashPayment(team, replaceable, dead.guaranteedBase, "guaranteedBase", G.year + 1,
          { debitCash: false });
      }
      replaceable.previousTeamId = team.id;
      replaceable.compensatoryEligible = false;
      replaceable.contract.yearsLeft = 0;
      recordCompensatorySigning(player, team, salary);
      discoverChipProspect(player);
      delete player.undraftedFreeAgent;
      player.squad = "ACTIVE";
      player.contract = { yearsLeft: 1, originalYears: 1, baseSalary: salary, proratedBonus: 0 };
      player.freeAgentAcquisitionYear = G.year + 1;
      team.roster.splice(team.roster.indexOf(replaceable), 1, player);
      G.freeAgents = G.freeAgents.filter(candidate => candidate.id !== player.id);
      G.freeAgents.push(replaceable);
      G.news.unshift(`${team.city} ${team.name} signed ${player.pos} ${player.name} while addressing its cash spending floor.`);
      changed = true;
      break;
    }
    if (!changed) break;
  }
}

function getCpuCashFloorNeed(team) {
  if (G.phase !== "OFFSEASON" || G.offseasonStage !== "FREE_AGENCY") return 0;
  const year = G.year + 1;
  const window = getCashFloorWindow(team, year);
  if (window.yearInWindow !== 3 || window.years.length !== 2 ||
      window.years.some(entry => !entry.complete || entry.paidWeeks.length !== 18)) return 0;
  const capDollars = window.baseCapDollars + Math.round(G.leagueBaseCap * 1000000);
  const required = Math.floor((capDollars * 9 + 9) / 10);
  const projectedSalaries = team.roster.filter(player => player.squad === "ACTIVE" || player.squad === "PS" || player.onIR)
    .reduce((sum, player) => sum + Math.round((player.contract.baseSalary +
      (player.squad === "ACTIVE" || player.onIR ? getContractRosterAndWorkoutBonus(player.contract) : 0)) * 1000000), 0);
  const protectedSalaries = (G.freeAgents || []).filter(player =>
    player.freeAgentRights && player.freeAgentRights.teamId === team.id)
    .reduce((sum, player) => sum + Math.round(player.freeAgentRights.salary * 1000000), 0);
  const pendingSalaries = (G.offerSheets || []).filter(sheet =>
    sheet.status === "PENDING" && sheet.signingTeamId === team.id)
    .reduce((sum, sheet) => sum + Math.round((sheet.offer.baseSalary +
      (sheet.offer.rosterBonus || 0) + (sheet.offer.workoutBonus || 0)) * 1000000), 0);
  return Math.max(0, required - window.spentDollars - projectedSalaries - protectedSalaries - pendingSalaries) / 1000000;
}

function getEarnedIncentives(player) {
  const incentives = player.contract.incentives || {};
  const stats = ensureStats(player);
  const milestoneHit = {
    QB: stats.passTD >= 30,
    RB: stats.rushTD + stats.recTD >= 8,
    WR: stats.recTD >= 8,
    TE: stats.recTD >= 8,
    DL: stats.sacks >= 10,
    LB: stats.tackles >= 100,
    CB: stats.defInts >= 4,
    S: stats.defInts >= 4
  };
  const earned = (stats.games >= 14 ? incentives.playingTime || 0 : 0) +
    (milestoneHit[player.pos] === undefined
      ? (stats.games >= 16 ? incentives.milestone || 0 : 0)
      : (milestoneHit[player.pos] ? incentives.milestone || 0 : 0));
  return round1(earned);
}

function getRightsSalary(player, type) {
  const cap = G.pendingSeasonRollover ? G.pendingSeasonRollover.nextLeagueBaseCap : G.leagueBaseCap;
  const rates = { ERFA: 0, FIRST: 0.025, SECOND: 0.018, ORIGINAL: 0.012, ROFR: 0.01 };
  if (Object.prototype.hasOwnProperty.call(rates, type)) {
    return type === "ERFA" ? 0.9 : round1(Math.max(0.9, cap * rates[type]));
  }
  if (type !== "FRANCHISE" && type !== "TRANSITION") return null;
  const count = type === "FRANCHISE" ? 5 : 10;
  const salaries = G.teams.flatMap(team => team.roster)
    .filter(candidate => candidate.pos === player.pos && candidate.squad === "ACTIVE")
    .map(candidate => getPlayerContractCapHit(candidate))
    .sort((a, b) => b - a).slice(0, count);
  const average = salaries.length ? salaries.reduce((sum, amount) => sum + amount, 0) / salaries.length : 0.9;
  const consecutive = player.lastTagYear === G.year ? (player.consecutiveTagCount || 0) + 1 : 1;
  const multiplier = type === "FRANCHISE" && consecutive >= 3 ? 1.44 : 1.2;
  return Math.ceil(Math.max(average, multiplier * getPlayerContractCapHit(player)) * 10 - 1e-9) / 10;
}

function assignFreeAgentRights(team, player, type) {
  if (G.phase !== "CONTRACT_DECISIONS" || !player || player.squad !== "ACTIVE" ||
      player.contract.yearsLeft !== 1 || player.pendingContract || player.pendingRelease ||
      player.freeAgentRights || !team.roster.includes(player)) {
    return { accepted: false, reason: "Only an unsigned expiring active player can receive a tender or tag." };
  }
  const classification = getFreeAgentClassification(player);
  const allowed = classification === "ERFA" ? ["ERFA"] :
    classification === "RFA" ? ["FIRST", "SECOND", "ORIGINAL", "ROFR"] : [];
  const isTag = type === "FRANCHISE" || type === "TRANSITION";
  if (!isTag && !allowed.includes(type)) return { accepted: false, reason: "This tender does not match the player's accrued seasons." };
  if (isTag && team.taggedOffseasonYear === G.year + 1) {
    return { accepted: false, reason: "This team has already used its offseason tag." };
  }
  const salary = getRightsSalary(player, type);
  const capSpace = getProjectedTeamCapSpace(team);
  if (salary > capSpace) return { accepted: false, reason: "Insufficient projected cap space for this tender or tag." };
  const compensationRound = type === "FIRST" || type === "FRANCHISE" ? 1 :
    type === "SECOND" ? 2 : type === "ORIGINAL" && Number.isInteger(player.draftRound) &&
      player.draftRound >= 1 && player.draftRound <= 7 ? player.draftRound : 0;
  player.freeAgentRights = {
    teamId: team.id, year: G.year + 1, type, salary,
    compensationRound, compensationPicks: type === "FRANCHISE" ? 2 : compensationRound ? 1 : 0
  };
  if (isTag) {
    player.consecutiveTagCount = player.lastTagYear === G.year ? (player.consecutiveTagCount || 0) + 1 : 1;
    player.lastTagYear = G.year + 1;
    team.taggedOffseasonYear = G.year + 1;
  }
  if (type === "ERFA") {
    player.pendingVoidAcceleration = round1(getFutureBonusSchedule(player.contract).reduce((sum, amount) => sum + amount, 0));
    player.pendingContract = { yearsLeft: 1, originalYears: 1, baseSalary: salary,
      proratedBonus: 0, guaranteedBaseYears: 1 };
  }
  if (team.id === G.userTeamId) {
    G.pendingContractDecisions = G.pendingContractDecisions.filter(id => id !== player.id);
  }
  G.news.unshift(`${team.city} ${team.name} assigned a ${type} tender or tag to ${player.pos} ${player.name}.`);
  return { accepted: true };
}

function applyUserFreeAgentRights(playerId, type) {
  const team = G.teams[G.userTeamId];
  const result = assignFreeAgentRights(team, team.roster.find(player => player.id === playerId), type);
  if (!result.accepted) { alert(result.reason); return false; }
  saveGame(); render(); return true;
}

function applyCpuFreeAgentTenders() {
  G.teams.filter(team => team.id !== G.userTeamId).forEach(team => {
    team.roster.filter(player => player.squad === "ACTIVE" && player.contract.yearsLeft === 1 && player.ovr >= 70)
      .sort((a, b) => b.ovr - a.ovr).forEach(player => {
        const classification = getFreeAgentClassification(player);
        const type = classification === "ERFA" ? "ERFA" : classification === "RFA"
          ? player.ovr >= 85 ? "FIRST" : player.ovr >= 78 ? "SECOND" :
            player.draftRound ? "ORIGINAL" : "ROFR" : null;
        if (type) assignFreeAgentRights(team, player, type);
      });
  });
}

function ensureDraftAssetsForYear(year) {
  G.teams.forEach(team => { if (!Array.isArray(team.draftPicks)) team.draftPicks = []; });
  if (G.teams.some(team => team.draftPicks.some(pick => pick.year === year && !pick.isCompensatory)) ||
      (G.draftPicks || []).some(pick => pick.year === year && !pick.isCompensatory)) return;
  for (let round = 1; round <= 7; round++) {
    G.teams.forEach(originalTeam => {
      originalTeam.draftPicks.push({
        year, round, pick: originalTeam.id + 1, originalTeamId: originalTeam.id,
        origTeamId: originalTeam.id, currentTeamId: originalTeam.id, teamId: originalTeam.id
      });
    });
  }
}

function getCompensationAssets(team, rights) {
  if (!rights.compensationPicks) return [];
  const years = Array.from({ length: rights.compensationPicks }, (_, index) => rights.year + index);
  const reserved = new Set((G.offerSheets || []).filter(sheet => sheet.status === "PENDING")
    .flatMap(sheet => (sheet.compensation || []).map(pick => `${pick.year}:${pick.round}:${pick.originalTeamId}`)));
  const assets = years.map(year => {
    if (reserved.has(`${year}:${rights.compensationRound}:${team.id}`)) return null;
    const knownYear = G.teams.some(candidate => (candidate.draftPicks || [])
      .some(pick => pick.year === year && !pick.isCompensatory)) ||
      (G.draftPicks || []).some(pick => pick.year === year && !pick.isCompensatory);
    if (!knownYear) return { year, round: rights.compensationRound, originalTeamId: team.id };
    const owned = (team.draftPicks || []).find(pick => !pick.isCompensatory &&
      pick.year === year && pick.round === rights.compensationRound &&
      (Number.isInteger(pick.originalTeamId) ? pick.originalTeamId : pick.origTeamId) === team.id &&
      getDraftPickOwner(pick) === team.id);
    return owned ? { year, round: rights.compensationRound, originalTeamId: team.id } : null;
  });
  if (!assets.every(Boolean)) return null;
  years.forEach(ensureDraftAssetsForYear);
  return assets;
}

function submitProtectedOffer(team, player, offer, capHit) {
  if (G.phase !== "OFFSEASON" || G.offseasonStage !== "FREE_AGENCY" || !player ||
      !player.freeAgentRights || player.freeAgentRights.teamId === team.id) {
    return { accepted: false, reason: "This player is not available for a protected offer sheet." };
  }
  const evaluation = evaluateFreeAgentOffer(player, team, offer);
  if (!evaluation.accepted) return evaluation;
  capHit = evaluation.capHit;
  const rights = player.freeAgentRights;
  const compensation = getCompensationAssets(team, rights);
  if (!compensation) return { accepted: false, reason: "The required original draft pick compensation is unavailable." };
  if (!Array.isArray(G.offerSheets)) G.offerSheets = [];
  const sheet = {
    id: `sheet_${G.year}_${player.id}`, year: rights.year, playerId: player.id,
    signingTeamId: team.id, originalTeamId: rights.teamId, rightsType: rights.type,
    compensation, offer: { ...offer }, capHit, status: "PENDING"
  };
  G.offerSheets.push(sheet);
  G.news.unshift(`${team.city} ${team.name} submitted an offer sheet for ${player.pos} ${player.name}.`);
  const original = G.teams[rights.teamId];
  if (original.id !== G.userTeamId) {
    const effective = getEffectiveContractOffer(offer);
    const match = getTeamCapInfo(original).space + rights.salary >= capHit &&
      original.cash >= effective.signingBonus &&
      effective.baseSalarySchedule.reduce((sum, amount) => sum + amount, 0) / effective.years +
        (effective.rosterBonus || 0) + (effective.workoutBonus || 0) +
        effective.signingBonus / effective.years <= getPlayerMarketAav(player) * 1.15;
    const result = resolveProtectedOffer(sheet.id, match);
    if (!result.accepted) return result;
  }
  saveGame(); render();
  return { accepted: true, reason: sheet.status === "PENDING" ? "The offer sheet is awaiting a match decision." : "The offer sheet was resolved." };
}

function resolveProtectedOffer(sheetId, match) {
  if (typeof match !== "boolean") return { accepted: false, reason: "Select match or decline." };
  const sheet = (G.offerSheets || []).find(candidate => candidate.id === sheetId && candidate.status === "PENDING");
  if (!sheet) return { accepted: false, reason: "This offer sheet is no longer pending." };
  const player = G.freeAgents.find(candidate => candidate.id === sheet.playerId);
  const original = G.teams[sheet.originalTeamId];
  const signing = G.teams[sheet.signingTeamId];
  if (!player || !player.freeAgentRights || player.freeAgentRights.teamId !== original.id) {
    return { accepted: false, reason: "The player's rights are no longer available." };
  }
  const recipient = match ? original : signing;
  const effective = getEffectiveContractOffer(sheet.offer);
  if (!effective) return { accepted: false, reason: "The offer sheet has invalid contract terms." };
  const availableCap = match
    ? getTeamCapInfo(original).space + player.freeAgentRights.salary
    : getTeamCapInfo(signing).space + sheet.capHit;
  if (availableCap < sheet.capHit || recipient.cash < effective.signingBonus) {
    return { accepted: false, reason: "The signing team lacks the cap space or cash required by the offer." };
  }
  if (getRosterSlotCount(recipient) + getReservedRosterSlots(recipient, player.id, sheet.id) >= getRosterLimit()) {
    return { accepted: false, reason: "The signing team needs an active roster spot." };
  }
  const assets = sheet.compensation.map(asset => signing.draftPicks.find(pick =>
    !pick.isCompensatory && pick.year === asset.year && pick.round === asset.round &&
    (Number.isInteger(pick.originalTeamId) ? pick.originalTeamId : pick.origTeamId) === asset.originalTeamId &&
    getDraftPickOwner(pick) === signing.id));
  if (!match && assets.some(asset => !asset)) {
    return { accepted: false, reason: "The required draft pick compensation is no longer available." };
  }
  if (!match) {
    assets.forEach(asset => {
      signing.draftPicks.splice(signing.draftPicks.indexOf(asset), 1);
      asset.currentTeamId = original.id;
      asset.teamId = original.id;
      original.draftPicks.push(asset);
    });
  }
  const schedule = getOfferBonusSchedule(player, effective, false);
  const contract = {
    yearsLeft: effective.years, originalYears: effective.years,
    baseSalary: round1(effective.baseSalary), baseSalarySchedule: effective.baseSalarySchedule.slice(),
    bonusStructure: effective.bonusStructure, rosterBonus: round1(effective.rosterBonus || 0),
    workoutBonus: round1(effective.workoutBonus || 0), proratedBonus: schedule[0],
    bonusProrationSchedule: schedule, voidYears: effective.voidYears || 0,
    autoRestructureClause: false, rollingGuarantee: Boolean(effective.rollingGuarantee),
    guaranteedBaseYears: effective.rollingGuarantee ? Math.min(2, effective.years) : 0,
    incentives: { playingTime: round1(effective.playingTimeBonus), milestone: round1(effective.milestoneBonus) }
  };
  sheet.status = match ? "MATCHED" : "DECLINED";
  recordPlayerCashPayment(recipient, player, effective.signingBonus, "signingBonus", sheet.year);
  player.contract = contract;
  player.squad = "ACTIVE";
  player.freeAgentAcquisitionYear = sheet.year;
  player.compensatoryEligible = false;
  delete player.freeAgentRights;
  G.freeAgents = G.freeAgents.filter(candidate => candidate.id !== player.id);
  recipient.roster.push(player);
  G.news.unshift(`${original.city} ${original.name} ${match ? "matched" : "declined"} the offer sheet for ${player.pos} ${player.name}.`);
  return { accepted: true };
}

function resolveUserOfferSheet(sheetId, match) {
  const sheet = (G.offerSheets || []).find(candidate => candidate.id === sheetId);
  if (!sheet || sheet.originalTeamId !== G.userTeamId) return false;
  const result = resolveProtectedOffer(sheetId, match);
  if (!result.accepted) { alert(result.reason); return false; }
  closeModal(); saveGame(); render(); showNextUserOfferSheet(); return true;
}

function beginContractDecisions() {
  const revGrowth = 1 + (rand(50, 90) / 1000);
  const rolloverCaps = {};
  G.teams.forEach(team => {
    team.roster.forEach(player => {
      addCurrentSeasonToCareer(player, G.year);
      recordAccruedSeason(player, G.year);
    });
    const earnedIncentives = team.roster.reduce((total, player) => total + getEarnedIncentives(player), 0);
    rolloverCaps[team.id] = roundMoney(Math.max(0, getTeamCapInfo(team).space - earnedIncentives));
  });
  G.pendingSeasonRollover = {
    revGrowth,
    nextLeagueBaseCap: round1(G.leagueBaseCap * revGrowth),
    rolloverCaps
  };
  const userTeam = G.teams[G.userTeamId];
  G.pendingContractDecisions = userTeam.roster
    .filter(player => player.contract.yearsLeft === 1)
    .map(player => player.id);
  G.teams.forEach(team => { team.clinchStatus = null; });
  G.phase = "CONTRACT_DECISIONS";
  G.offseasonStage = "RESIGNING";
  G.week = 23;
  applyCpuFreeAgentTenders();
  if (!G.draftClass.length || G.draftClass[0].draftYear !== G.year + 1) {
    G.draftClass = genDraftClass(G.year + 1);
    initializeScoutingReports();
  }
  G.draftPickIdx = 0;
}

function initializeDraftOrder() {
  G.draftYear = G.year + 1;
  const playoffTier = getDraftPlayoffTiers();
  const coinFlips = new Map(G.teams.map(team => [team.id, Math.random()]));
  const sos = new Map(G.teams.map(team => [team.id, getDraftStrengthOfSchedule(team.id)]));
  const compareRecord = (a, b) => {
    const gamesA = a.wins + a.losses || 1;
    const gamesB = b.wins + b.losses || 1;
    return (a.wins / gamesA - b.wins / gamesB) ||
      ((sos.get(a.id) || 0) - (sos.get(b.id) || 0)) ||
      (coinFlips.get(a.id) - coinFlips.get(b.id));
  };
  const order = G.teams.filter(team => !playoffTier.has(team.id))
    .sort(compareRecord)
    .concat(G.teams.filter(team => playoffTier.has(team.id)).sort((a, b) =>
      playoffTier.get(a.id) - playoffTier.get(b.id) || compareRecord(a, b)));
  const existingPicks = getSavedDraftPickOwnership(G.draftYear);
  const picks = [];
  const compensatoryAwards = getCompensatoryPickAwards(G.draftYear);
  const compPicksByRound = new Map();
  for (let round = 3; round <= 7; round++) {
    compPicksByRound.set(round, compensatoryAwards.filter(award => award.round === round)
      .map((award, index) => ({ teamId: award.teamId, pick: 33 + index })));
  }
  for (let round = 1; round <= 7; round++) {
    order.forEach((team, index) => {
      const saved = existingPicks.get(`${round}:${team.id}`);
      const currentTeamId = saved ? saved.currentTeamId : team.id;
      picks.push({
        year: G.draftYear,
        round,
        pick: index + 1,
        overall: picks.length + 1,
        teamId: currentTeamId,
        originalTeamId: team.id,
        currentTeamId,
        playerId: null,
        isCompensatory: false
      });
    });
    (compPicksByRound.get(round) || []).forEach(compPick => {
      const originalTeamId = compPick.teamId;
      const saved = existingPicks.get(`${round}:${originalTeamId}:comp:${compPick.pick}`);
      const currentTeamId = saved ? saved.currentTeamId : originalTeamId;
      picks.push({
        year: G.draftYear,
        round,
        pick: compPick.pick,
        overall: picks.length + 1,
        teamId: currentTeamId,
        originalTeamId,
        currentTeamId,
        playerId: null,
        isCompensatory: true
      });
    });
  }
  G.draftPicks = picks;
  refreshTeamDraftPickAssets(G.draftYear);
  if (!Array.isArray(G.draftHistory)) G.draftHistory = [];
  if (!Array.isArray(G.draftTradeHistory)) G.draftTradeHistory = [];
  G.draftTradeOffers = [];
  G.draftPickIdx = 0;
  simulateAIDraftPicks();
}

function getDraftStrengthOfSchedule(teamId) {
  const opponents = [];
  (G.schedule || []).forEach(week => week.forEach(game => {
    if (game.countsForStandings === false || game.homeId === game.awayId) return;
    if (game.homeId === teamId) opponents.push(game.awayId);
    else if (game.awayId === teamId) opponents.push(game.homeId);
  }));
  if (!opponents.length) return 0;
  const opponentWinPct = opponents.map(opponentId => {
    const opponent = G.teams[opponentId];
    if (!opponent) return 0;
    const games = opponent.wins + opponent.losses;
    return games ? opponent.wins / games : 0;
  });
  return opponentWinPct.reduce((total, value) => total + value, 0) / opponentWinPct.length;
}

function getDraftPlayoffTiers() {
  const tiers = new Map();
  const playoffs = G.playoffs;
  if (!playoffs || !Array.isArray(playoffs.rounds)) return tiers;
  playoffs.rounds.forEach((round, roundIndex) => {
    round.forEach(game => {
      const winnerId = Number.isInteger(game.winnerId)
        ? game.winnerId
        : game.homeScore > game.awayScore ? game.homeId : game.awayId;
      const loserId = winnerId === game.homeId ? game.awayId : game.homeId;
      if (loserId !== undefined) tiers.set(loserId, roundIndex + 1);
    });
  });
  if (Number.isInteger(playoffs.championId)) {
    tiers.set(playoffs.championId, 6);
    const finalRound = playoffs.rounds[playoffs.rounds.length - 1] || [];
    const final = finalRound.find(game =>
      game.homeId === playoffs.championId || game.awayId === playoffs.championId);
    if (final) tiers.set(final.homeId === playoffs.championId ? final.awayId : final.homeId, 5);
  }
  return tiers;
}

function getSavedDraftPickOwnership(year) {
  const saved = new Map();
  const remember = (pick, ownerId) => {
    if (!pick || pick.year !== year || !Number.isInteger(pick.round)) return;
    const savedOriginalTeamId = Number.isInteger(pick.originalTeamId)
      ? pick.originalTeamId : pick.origTeamId;
    if (!Number.isInteger(savedOriginalTeamId)) return;
    const originalTeamId = savedOriginalTeamId;
    const currentTeamId = Number.isInteger(pick.currentTeamId) ? pick.currentTeamId :
      Number.isInteger(pick.teamId) ? pick.teamId :
        Number.isInteger(pick.ownerTeamId) ? pick.ownerTeamId : ownerId;
    const key = `${pick.round}:${originalTeamId}${pick.isCompensatory ? `:comp:${pick.pick}` : ""}`;
    if (!saved.has(key) && Number.isInteger(currentTeamId)) saved.set(key, { currentTeamId });
  };
  (G.draftPicks || []).forEach(pick => remember(pick));
  (G.teams || []).forEach(team =>
    (team.draftPicks || []).forEach(pick => remember(pick, team.id)));
  return saved;
}

function normalizeDraftPickAssets() {
  const normalize = (pick, defaultOwnerId) => {
    if (!pick || typeof pick !== "object") return;
    const originalTeamId = Number.isInteger(pick.originalTeamId) ? pick.originalTeamId :
      Number.isInteger(pick.origTeamId) ? pick.origTeamId :
        Number.isInteger(pick.teamId) ? pick.teamId : defaultOwnerId;
    const currentTeamId = Number.isInteger(pick.currentTeamId) ? pick.currentTeamId :
      Number.isInteger(pick.teamId) ? pick.teamId : defaultOwnerId;
    if (Number.isInteger(originalTeamId)) {
      pick.originalTeamId = originalTeamId;
      pick.origTeamId = originalTeamId;
    }
    if (Number.isInteger(currentTeamId)) {
      pick.currentTeamId = currentTeamId;
      pick.teamId = currentTeamId;
    }
  };
  (G.draftPicks || []).forEach(pick => normalize(pick));
  (G.teams || []).forEach(team =>
    (team.draftPicks || []).forEach(pick => normalize(pick, team.id)));
}

function getDraftPickOwner(pick) {
  return Number.isInteger(pick && pick.currentTeamId) ? pick.currentTeamId : pick && pick.teamId;
}

function refreshTeamDraftPickAssets(year) {
  G.teams.forEach(team => {
    const future = (team.draftPicks || []).filter(pick => pick.year !== year);
    const owned = G.draftPicks.filter(pick => pick.currentTeamId === team.id).map(pick => ({
      year: pick.year,
      round: pick.round,
      pick: pick.pick,
      overall: pick.overall,
      originalTeamId: pick.originalTeamId,
      origTeamId: pick.originalTeamId,
      currentTeamId: team.id,
      teamId: team.id,
      isCompensatory: Boolean(pick.isCompensatory)
    }));
    team.draftPicks = future.concat(owned);
  });
}

function recordCompensatorySigning(player, team, apy) {
  if (G.phase !== "OFFSEASON" || G.offseasonStage !== "FREE_AGENCY" ||
      player.compensatoryEligible !== true || player.freeAgentRights ||
      player.compensatoryEligibleYear !== G.year + 1 ||
      !Number.isInteger(player.previousTeamId) || player.previousTeamId === team.id) return;
  if (!Array.isArray(G.compensatoryTransactions)) G.compensatoryTransactions = [];
  const year = G.year + 1;
  if (G.compensatoryTransactions.some(entry => entry.year === year && entry.playerId === player.id)) return;
  const snapShare = Number.isFinite(player.snapShare) ? Math.max(0, Math.min(1, player.snapShare)) : 0;
  const honors = Array.isArray(player.honors) ? player.honors : [];
  const multiplier = 1 + snapShare * 0.1 +
    (honors.includes("All-League") ? 0.05 : honors.includes("All-Star") ? 0.025 : 0);
  const score = apy * multiplier;
  const ratio = score / G.leagueBaseCap;
  const round = ratio >= 0.06 ? 3 : ratio >= 0.04 ? 4 : ratio >= 0.025 ? 5 :
    ratio >= 0.015 ? 6 : 7;
  G.compensatoryTransactions.push({
    year, playerId: player.id, playerName: player.name, fromTeamId: player.previousTeamId,
    toTeamId: team.id, apy, score, round
  });
}

function getCompensatoryPickTracker(draftYear) {
  const transactions = (G.compensatoryTransactions || []).filter(entry => entry.year === draftYear);
  const teams = G.teams.map(team => {
    const losses = transactions.filter(entry => entry.fromTeamId === team.id);
    const gains = transactions.filter(entry => entry.toTeamId === team.id)
      .sort((a, b) => b.round - a.round || a.score - b.score);
    const remaining = losses.slice();
    const cancellations = [];
    gains.forEach(gain => {
      const eligible = remaining.filter(loss => gain.round <= loss.round)
        .sort((a, b) => b.round - a.round || a.score - b.score);
      if (!eligible.length) return;
      const loss = eligible[0];
      remaining.splice(remaining.indexOf(loss), 1);
      cancellations.push({ gain, loss });
    });
    return { teamId: team.id, losses, gains, cancellations,
      uncancelled: remaining.sort((a, b) => b.score - a.score).slice(0, 4) };
  });
  const awards = teams.flatMap(team => team.uncancelled.map(loss => ({
    teamId: team.teamId, round: loss.round, score: loss.score, playerId: loss.playerId
  }))).sort((a, b) => b.score - a.score || a.teamId - b.teamId ||
    String(a.playerId).localeCompare(String(b.playerId))).slice(0, 32);
  return { teams, awards };
}

function getCompensatoryPickAwards(draftYear) {
  return getCompensatoryPickTracker(draftYear).awards;
}

function getRookieContract(overallPick, round) {
  const annualValue = round1(Math.max(0.9, 9.5 - (Math.max(1, overallPick) - 1) * 0.038));
  const baseSalary = round1(annualValue * 0.75);
  const proratedBonus = round1(annualValue - baseSalary);
  const guaranteePercentage = round === 1 ? 1 : round === 2 ? 0.5 : round === 3 ? 0.25 : 0.1;
  return {
    yearsLeft: 4,
    originalYears: 4,
    baseSalary,
    proratedBonus,
    guaranteedAmount: round1(annualValue * 4 * guaranteePercentage),
    guaranteePercentage,
    hasFifthYearOption: round === 1
  };
}

function getOwnedUpcomingDraftPicks(state, teamId) {
  const team = state.teams.find(candidate => candidate.id === teamId);
  if (!team) return [];
  const year = state.year + 1;
  return (team.draftPicks || []).filter(pick => pick.year === year &&
    getDraftPickOwner(pick) === teamId && !pick.playerId &&
    !(state.draftPicks || []).some(current => getPlayerTradePickKey(current) ===
      getPlayerTradePickKey(pick) && current.playerId));
}

function getRookiePoolReserve(state, teamId) {
  const amount = getOwnedUpcomingDraftPicks(state, teamId).reduce((total, pick) => {
    const overall = Number.isInteger(pick.overall) ? pick.overall : (pick.round - 1) * 32 + pick.pick;
    const contract = getRookieContract(overall, pick.round);
    return total + contract.baseSalary + contract.proratedBonus;
  }, 0);
  return roundMoney(amount);
}

function getDraftPickTradeValue(overallPick) {
  return Math.max(1, Math.round(1000 * Math.pow(0.965, Math.max(0, overallPick - 1))));
}

function chooseAiDraftProspect(team) {
  return G.draftClass
    .filter(prospect => prospect.draftable && prospect.draftedBy === null)
    .map(prospect => {
      const positionCount = team.roster.filter(player =>
        player.squad === "ACTIVE" && player.pos === prospect.pos).length;
      const need = Math.max(0, (POS_TARGETS[prospect.pos] || 0) - positionCount);
      const scoutedOvr = (getSleeperScoutingOvr(prospect) * 0.55) + (prospect.draftGrade * 0.45);
      const scoutedPot = (prospect.pot * 0.7) + (prospect.draftGrade * 0.3);
      const pick = G.draftPicks[G.draftPickIdx];
      const premium = pick && pick.round === 1 &&
        ["QB", "OL", "DL", "WR", "CB"].includes(prospect.pos)
        ? ({ QB: 10, OL: 7, DL: 7, WR: 6, CB: 6 }[prospect.pos])
        : 0;
      return {
        prospect,
        score: scoutedOvr * 0.4 + scoutedPot * 0.25 +
          prospect.draftGrade * 0.35 + Math.min(5, need) * 2.5 + premium
      };
    })
    .sort((a, b) => b.score - a.score)[0];
}

function getTeamDraftNeeds(team) {
  return Object.entries(POS_TARGETS).map(([position, target]) => ({
    position,
    count: team.roster.filter(player => player.squad === "ACTIVE" && player.pos === position).length,
    target,
    deficit: Math.max(0, target - team.roster.filter(player =>
      player.squad === "ACTIVE" && player.pos === position).length)
  })).sort((a, b) => b.deficit - a.deficit || a.position.localeCompare(b.position));
}

function recordDraftSelection(team, pick, prospect) {
  discoverChipProspect(prospect);
  prospect.squad = "ROOKIE";
  prospect.contract = getRookieContract(pick.overall, pick.round);
  recordPlayerCashPayment(team, prospect, prospect.contract.proratedBonus * prospect.contract.originalYears,
    "signingBonus", pick.year, { debitCash: false });
  prospect.draftedBy = team.id;
  prospect.draftRound = pick.round;
  prospect.draftPick = pick.pick;
  prospect.draftOverall = pick.overall;
  team.roster.push(prospect);
  revealEligibleSleepers(G);
  pick.playerId = prospect.id;
  G.draftHistory.push({
    year: pick.year,
    teamId: team.id,
    round: pick.round,
    pick: pick.pick,
    overall: pick.overall,
    originalTeamId: pick.originalTeamId,
    isCompensatory: Boolean(pick.isCompensatory),
    playerId: prospect.id,
    playerName: prospect.name,
    pos: prospect.pos
  });
  G.draftTradeOffers = [];
  if (team.id === G.userTeamId && prospect.ovr >= 75) awardGmXp(20);
}

function getDraftTradeOffers(pick) {
  if (!pick || pick.currentTeamId !== G.userTeamId) return [];
  const pickIndex = G.draftPicks.indexOf(pick);
  const target = chooseAiDraftProspect(G.teams[G.userTeamId]);
  if (!target) return [];
  const minimumGrade = pick.round === 1 ? 82 : pick.round === 2 ? 76 : 70;
  const offers = [];
  G.teams.filter(team => team.id !== G.userTeamId).forEach(team => {
    const futurePicks = G.draftPicks.slice(pickIndex + 1).filter(candidate =>
      candidate.currentTeamId === team.id && candidate.playerId === null);
    const primary = futurePicks[0];
    const extra = futurePicks.find(candidate => candidate !== primary &&
      candidate.overall <= (primary ? primary.overall + 64 : Infinity));
    if (!primary || primary.overall - pick.overall > 20 ||
        target.prospect.projectedRound > pick.round ||
        target.prospect.draftGrade < minimumGrade) return;
    const offeredPicks = [primary, extra].filter(Boolean);
    const offeredValue = offeredPicks.reduce((total, candidate) =>
      total + getDraftPickTradeValue(candidate.overall), 0);
    const requestedValue = getDraftPickTradeValue(pick.overall);
    const difficulty = { lenient:0.85, standard:1, hardcore:1.18 }[ensureSettingsDefaults(G).tradeDifficulty];
    if (offeredValue < requestedValue * 1.05 / difficulty) return;
    const teamChoice = chooseAiDraftProspect(team);
    if (!teamChoice || teamChoice.prospect.id !== target.prospect.id) return;
    offers.push({
      id: `${team.id}-${pick.overall}-${primary.overall}`,
      teamId: team.id,
      teamName: `${team.city} ${team.name}`,
      targetPickOverall: pick.overall,
      offeredPickOveralls: offeredPicks.map(candidate => candidate.overall),
      offeredValue,
      requestedValue,
      playerId: target.prospect.id,
      playerName: target.prospect.name,
      position: target.prospect.pos
    });
  });
  return offers.sort((a, b) => b.offeredValue - a.offeredValue);
}

function applyDraftTradeOffer(offer) {
  if (!isTradeWindowOpen() || G.phase !== "OFFSEASON" || G.offseasonStage !== "DRAFT") return false;
  const targetPick = G.draftPicks.find(pick =>
    pick.overall === offer.targetPickOverall && pick.currentTeamId === G.userTeamId &&
    pick.playerId === null);
  const tradedPicks = offer.offeredPickOveralls.map(overall => G.draftPicks.find(pick =>
    pick.overall === overall && pick.currentTeamId === offer.teamId && pick.playerId === null));
  if (!targetPick || tradedPicks.some(pick => !pick)) return false;
  const userTeamId = targetPick.currentTeamId;
  targetPick.currentTeamId = offer.teamId;
  targetPick.teamId = offer.teamId;
  tradedPicks.forEach(pick => {
    pick.currentTeamId = userTeamId;
    pick.teamId = userTeamId;
  });
  G.draftTradeHistory.push({
    year: G.draftYear,
    overall: targetPick.overall,
    fromTeamId: userTeamId,
    toTeamId: offer.teamId,
    receivedPickOveralls: tradedPicks.map(pick => pick.overall)
  });
  refreshTeamDraftPickAssets(G.draftYear);
  G.draftTradeOffers = [];
  return true;
}

function acceptDraftTradeOffer(offerId) {
  if (!isTradeWindowOpen() || G.phase !== "OFFSEASON" || G.offseasonStage !== "DRAFT") return false;
  const offer = (G.draftTradeOffers || []).find(candidate => candidate.id === offerId);
  if (!offer || !applyDraftTradeOffer(offer)) return false;
  saveGame();
  render();
  return true;
}

function simulateOneAIDraftPick() {
  if (G.phase !== "OFFSEASON" || G.offseasonStage !== "DRAFT" ||
      G.draftPickIdx >= G.draftPicks.length) return false;
  G.draftTradeOffers = [];
  let pick = G.draftPicks[G.draftPickIdx];
  if (pick.currentTeamId === G.userTeamId) return false;
  const offers = getDraftTradeOffersForCpuPick(pick);
  if (offers.length && offers[0].offeredValue >= getDraftPickTradeValue(pick.overall) * 1.1) {
    applyCpuDraftTradeOffer(offers[0], pick);
    pick = G.draftPicks[G.draftPickIdx];
  }
  const team = G.teams[pick.currentTeamId];
  if (getRosterSlotCount(team) >= 90) {
    const candidate = team.roster.filter(player => player.squad === "ACTIVE" || player.squad === "ROOKIE")
      .sort((a, b) => getSleeperScoutingOvr(a) - getSleeperScoutingOvr(b))[0];
    if (!candidate) throw new Error("The drafting team cannot create a camp roster spot.");
    releasePlayerToWaivers(G, team, candidate);
  }
  const choice = chooseAiDraftProspect(team);
  if (!choice) return false;
  recordDraftSelection(team, pick, choice.prospect);
  G.draftPickIdx++;
  refreshTeamDraftPickAssets(G.draftYear);
  return true;
}

function getDraftTradeOffersForCpuPick(pick) {
  const originalUserTeamId = G.userTeamId;
  return G.teams.filter(team => team.id !== pick.currentTeamId && team.id !== originalUserTeamId)
    .flatMap(team => {
      const futurePicks = G.draftPicks.slice(G.draftPickIdx + 1).filter(candidate =>
        candidate.currentTeamId === team.id && candidate.playerId === null);
      const primary = futurePicks[0];
      const extra = futurePicks.find(candidate => candidate !== primary &&
        candidate.overall <= (primary ? primary.overall + 64 : Infinity));
      const choice = chooseAiDraftProspect(team);
      const minimumGrade = pick.round === 1 ? 86 : pick.round === 2 ? 80 : 74;
      if (!primary || primary.overall - pick.overall > 16 || !choice ||
          choice.prospect.projectedRound > pick.round ||
          choice.prospect.draftGrade < minimumGrade) return [];
      const offeredPicks = [primary, extra].filter(Boolean);
      const offeredValue = offeredPicks.reduce((total, candidate) =>
        total + getDraftPickTradeValue(candidate.overall), 0);
      return offeredValue >= getDraftPickTradeValue(pick.overall) * 1.1
        ? [{ teamId: team.id, offeredPicks, offeredValue }]
        : [];
    }).sort((a, b) => b.offeredValue - a.offeredValue);
}

function applyCpuDraftTradeOffer(offer, targetPick) {
  if (!isTradeWindowOpen() || G.phase !== "OFFSEASON" || G.offseasonStage !== "DRAFT") return false;
  const tradingTeamId = targetPick.currentTeamId;
  targetPick.currentTeamId = offer.teamId;
  targetPick.teamId = offer.teamId;
  offer.offeredPicks.forEach(pick => {
    pick.currentTeamId = tradingTeamId;
    pick.teamId = tradingTeamId;
  });
  G.draftTradeHistory.push({
    year: G.draftYear,
    overall: targetPick.overall,
    fromTeamId: tradingTeamId,
    toTeamId: offer.teamId,
    receivedPickOveralls: offer.offeredPicks.map(pick => pick.overall)
  });
  refreshTeamDraftPickAssets(G.draftYear);
}

function simulateAIDraftPicks() {
  if (G.phase !== "OFFSEASON" || G.offseasonStage !== "DRAFT") return false;
  while (G.draftPickIdx < G.draftPicks.length &&
      G.draftPicks[G.draftPickIdx].currentTeamId !== G.userTeamId)
    if (!simulateOneAIDraftPick()) return false;
  return true;
}

function runDraftToMyPick() {
  if (G.phase !== "OFFSEASON" || G.offseasonStage !== "DRAFT") return false;
  while (G.draftPickIdx < G.draftPicks.length &&
      G.draftPicks[G.draftPickIdx].currentTeamId !== G.userTeamId)
    if (!simulateOneAIDraftPick()) return false;
  return true;
}

function simulateDraftCurrentRound() {
  if (G.phase !== "OFFSEASON" || G.offseasonStage !== "DRAFT" ||
      G.draftPickIdx >= G.draftPicks.length) return false;
  const round = G.draftPicks[G.draftPickIdx].round;
  let progressed = false;
  while (G.draftPickIdx < G.draftPicks.length &&
      G.draftPicks[G.draftPickIdx].round === round &&
      G.draftPicks[G.draftPickIdx].currentTeamId !== G.userTeamId) {
    if (!simulateOneAIDraftPick()) return false;
    progressed = true;
  }
  return progressed;
}

function makeUserDraftSelection(playerId) {
  if (G.phase !== "OFFSEASON" || G.offseasonStage !== "DRAFT" ||
      G.draftPickIdx >= G.draftPicks.length) return false;
  const pick = G.draftPicks[G.draftPickIdx];
  if (pick.currentTeamId !== G.userTeamId) return false;
  const team = G.teams[G.userTeamId];
  if (team.roster.filter(player => player.squad !== "PS").length >= 90) return false;
  const prospect = G.draftClass.find(candidate =>
    candidate.id === playerId && candidate.draftable && candidate.draftedBy === null);
  if (!prospect) return false;
  recordDraftSelection(G.teams[G.userTeamId], pick, prospect);
  G.draftPickIdx++;
  refreshTeamDraftPickAssets(G.draftYear);
  return true;
}

function simulateNextDraftPick() {
  if (!simulateOneAIDraftPick()) return false;
  return true;
}

function advanceOffseasonStage() {
  if (G.phase === "CONTRACT_DECISIONS") {
    G.phase = "OFFSEASON";
    G.offseasonStage = "FREE_AGENCY";
    processSeasonRolloverAndCap();
    G.teams.filter(team => team.id !== G.userTeamId).forEach(applyAutomaticRestructures);
    signAiFreeAgents();
    G.news.unshift(`${G.year + 1} league year begins. Unsigned expiring contracts have entered free agency.`);
  } else if (G.phase === "OFFSEASON" && G.offseasonStage === "FREE_AGENCY") {
    if (G.gmProfile.jobOffer) {
      alert("Resolve your GM job offer in the GM Office before the draft.");
      return false;
    }
    if ((G.offerSheets || []).some(sheet => sheet.status === "PENDING")) {
      alert("Resolve all pending offer sheets before the draft.");
      return false;
    }
    if (!finalizeUnsignedRights()) return false;
    G.offseasonStage = "DRAFT";
    initializeDraftOrder();
    G.news.unshift(`${G.year + 1} League Draft weekend begins.`);
  } else if (G.phase === "OFFSEASON" && G.offseasonStage === "DRAFT") {
    if (!Array.isArray(G.draftPicks)) return false;
    if (G.draftPickIdx < G.draftPicks.length) return false;
    G.draftClass.filter(prospect => prospect.draftedBy === null).forEach(prospect => {
      if (prospect.hiddenTraits && prospect.hiddenTraits.includes("ChipOnShoulder") &&
          G.chipDiscoveryYear === prospect.draftYear) return;
      prospect.squad = "ACTIVE";
      prospect.previousTeamId = null;
      prospect.undraftedFreeAgent = true;
      prospect.contract = { yearsLeft: 1, originalYears: 1, baseSalary: 0.9, proratedBonus: 0 };
      G.freeAgents.push(prospect);
    });
    G.draftClass = [];
    signAiFreeAgents();
    G.offseasonStage = "POST_DRAFT";
    G.news.unshift(`${G.year + 1} draft weekend is complete. Camp rosters are ready.`);
  } else {
    return false;
  }
  saveGame();
  render();
  if (G.phase === "OFFSEASON" && G.offseasonStage === "FREE_AGENCY") showNextUserOfferSheet();
  return true;
}

function runSummerCamp() {
  if (G.phase !== "OFFSEASON" || G.offseasonStage !== "POST_DRAFT") return false;
  const overfull = G.teams.find(team => getRosterSlotCount(team) > 90);
  if (overfull) { alert(`${overfull.city} has more than 90 camp players.`); return false; }
  G.teams.forEach(team => {
    applyTrainingCampWear(team, G.year + 1);
    team.roster.forEach(player => {
      if (player.lastDetailedCampYear === G.year + 1) return;
      player.lastDetailedCampYear = G.year + 1;
      if (player.age <= 25) developDetailedRatings(player, 1, true);
    });
  });
  G.offseasonStage = "FINAL_ROSTER";
  G.teams.filter(team => team.id !== G.userTeamId).forEach(team => autoCutTo53(G, team.id));
  revealEligibleSleepers(G);
  G.news.unshift("Summer camp has concluded. Final roster cutdowns are due before Week 1.");
  saveGame(); render();
  return true;
}

function finalizeUnsignedRights() {
  if ((G.offerSheets || []).some(sheet => sheet.status === "PENDING")) return false;
  const protectedPlayers = (G.freeAgents || []).filter(player => player.freeAgentRights);
  const overfull = G.teams.find(team => team.roster.filter(player => player.squad === "ACTIVE").length +
    protectedPlayers.filter(player => player.freeAgentRights.teamId === team.id).length > 53);
  if (overfull) {
    alert(`${overfull.city} needs an active roster spot for its tendered or tagged players.`);
    return false;
  }
  protectedPlayers.forEach(player => {
    const rights = player.freeAgentRights;
    const team = G.teams[rights.teamId];
    player.contract = { yearsLeft: 1, originalYears: 1, baseSalary: rights.salary,
      proratedBonus: 0, guaranteedBaseYears: 1 };
    player.squad = "ACTIVE";
    player.compensatoryEligible = false;
    delete player.freeAgentRights;
    team.roster.push(player);
    G.freeAgents = G.freeAgents.filter(candidate => candidate.id !== player.id);
    G.news.unshift(`${team.city} ${team.name} retained ${player.pos} ${player.name} on the tender or tag.`);
  });
  return true;
}

function releaseExpiringPlayer(playerId) {
  if (G.phase !== "CONTRACT_DECISIONS" || !G.pendingContractDecisions.includes(playerId)) return false;
  const team = G.teams[G.userTeamId];
  const player = team.roster.find(candidate => candidate.id === playerId);
  if (!player) return false;
  player.pendingRelease = true;
  G.pendingContractDecisions = G.pendingContractDecisions.filter(id => id !== playerId);
  G.news.unshift(`${team.city} ${team.name} will release ${player.pos} ${player.name} to free agency.`);
  saveGame();
  render();
  return true;
}

function reSignPracticeSquadPlayer(playerId) {
  if (G.phase !== "CONTRACT_DECISIONS" || !G.pendingContractDecisions.includes(playerId)) return false;
  const team = G.teams[G.userTeamId];
  const player = team.roster.find(candidate => candidate.id === playerId);
  if (!player || player.squad !== "PS") return false;
  player.pendingContract = { yearsLeft: 1, originalYears: 1, baseSalary: 0.3, proratedBonus: 0 };
  G.pendingContractDecisions = G.pendingContractDecisions.filter(id => id !== playerId);
  G.news.unshift(`${team.city} ${team.name} retained ${player.pos} ${player.name} on the practice squad.`);
  saveGame();
  render();
  return true;
}

function archiveRetiredPlayer(player, team, retirementYear) {
  const history = ensureLeagueHistory();
  if (history.retiredPlayers.some(entry => entry.playerId === player.id) ||
      history.hallOfFame.some(entry => entry.playerId === player.id)) return;
  ensurePlayerAccolades(player);
  const teams = Object.entries(player.historyTeamGames || {}).sort((a, b) => b[1] - a[1] || Number(a[0]) - Number(b[0]));
  const primaryId = teams.length ? Number(teams[0][0]) : team ? team.id : player.previousTeamId;
  const primary = G.teams.find(candidate => candidate.id === primaryId);
  history.retiredPlayers.push({
    playerId:player.id, name:player.name, pos:player.pos, primaryTeamId:primary ? primary.id : null,
    primaryTeamName:almanacTeamName(primary), retirementYear,
    careerStats:{ ...ensureCareerStats(player) }, peakSeasons:player.peakSeasons || 0,
    accolades:Object.fromEntries(PLAYER_ACCOLADE_KEYS.map(key => [key, player[key]]))
  });
}

function calculateHofScore(player) {
  const s = player.careerStats || {};
  const a = player.accolades || {};
  let production;
  if (player.pos === "QB") production = (s.passYds || 0) / 1000 + (s.passTD || 0) / 15;
  else if (player.pos === "RB") production = ((s.rushYds || 0) + (s.recYds || 0)) / 250 +
    ((s.rushTD || 0) + (s.recTD || 0)) / 5;
  else if (["WR", "TE"].includes(player.pos)) production = (s.recYds || 0) / 250 + (s.recTD || 0) / 5;
  else if (ALMANAC_DEFENSE.includes(player.pos)) production = (s.tackles || 0) / 35 +
    (s.sacks || 0) / 2 + (s.defInts || 0) * 1.5;
  else if (player.pos === "K") production = (s.fgMade || 0) / 8;
  else production = (s.starts || 0) / 3;
  return Math.round((production + (s.starts || 0) / 15 + (player.peakSeasons || 0) * 3 +
    (a.mvps || 0) * 12 + ((a.opoys || 0) + (a.dpoys || 0)) * 6 +
    (a.allLeagueFirst || 0) * 4 + (a.allStarSelections || 0) * 2 +
    (a.championships || 0) * 2) * 10) / 10;
}

function inductHallOfFame(inductionYear) {
  const history = ensureLeagueHistory();
  if (history.hofProcessedYears.includes(inductionYear)) return;
  const inducted = new Set(history.hallOfFame.map(entry => entry.playerId));
  const eligible = history.retiredPlayers.filter(player =>
    Number.isInteger(player.retirementYear) && inductionYear - player.retirementYear >= 5 &&
    !inducted.has(player.playerId))
    .map(player => ({ player, score:calculateHofScore(player) }))
    .filter(entry => entry.score >= 35)
    .sort((a, b) => b.score - a.score || String(a.player.playerId).localeCompare(String(b.player.playerId)));
  eligible.slice(0, 5).forEach(({ player, score }) => {
    history.hallOfFame.push({ ...player, inductionYear, hofScore:score,
      firstBallot:inductionYear - player.retirementYear === 5 && score >= 90 });
    G.news.unshift(`${player.name} entered the ${inductionYear} Hall of Fame.`);
  });
  history.hofProcessedYears.push(inductionYear);
}

function processSeasonRolloverAndCap() {
  if (G.progressionReport && G.progressionReport.year === G.year) return;
  accountGmSeason();
  const allPlayers = G.teams.flatMap(team => team.roster);
  const topPerformers = new Set();
  [...new Set(allPlayers.map(player => player.pos))].forEach(pos => {
    allPlayers.filter(player => player.pos === pos && progressionPerformance(player) > 0)
      .sort((a, b) => progressionPerformance(b) - progressionPerformance(a)).slice(0, 10)
      .forEach(player => topPerformers.add(player.id));
  });
  const report = { year: G.year, players: [], retirements: [] };
  const mentors = new Map(G.teams.map(team => [team.id, new Set(team.roster
    .filter(player => Array.isArray(player.traits) && player.traits.includes("Mentor"))
    .map(player => player.pos))]));
  const pendingRollover = G.pendingSeasonRollover;
  const endingBaseCap = G.leagueBaseCap;
  const revGrowth = pendingRollover ? pendingRollover.revGrowth : 1 + (rand(50, 90) / 1000);
  G.leagueRevenueIndex = round1(G.leagueRevenueIndex * revGrowth);
  G.leagueBaseCap = pendingRollover
    ? pendingRollover.nextLeagueBaseCap
    : round1(G.leagueBaseCap * revGrowth);
  G.freeAgents = G.freeAgents || [];
  ageUnfoundChipFreeAgents(G.year + 1);
  G.freeAgents = G.freeAgents.filter(player => {
    if (player.undraftedFreeAgent && !player.chipDiscovered) return true;
    if (player.almanacStatsYear === G.year) addCurrentSeasonToCareer(player, G.year);
    player.age++;
    const entry = runPlayerProgression(player, null, G.year, topPerformers);
    report.players.push(entry);
    if (entry.retired) {
      report.retirements.push(entry);
      archiveRetiredPlayer(player, null, G.year);
    }
    return !entry.retired;
  });

  G.teams.forEach(t => {
    t.roster.forEach(player => {
      addCurrentSeasonToCareer(player, G.year);
      recordAccruedSeason(player, G.year);
    });
    const earnedIncentives = round1(t.roster.reduce((total, player) => total + getEarnedIncentives(player), 0));
    t.deadCapCurrent = roundMoney(t.deadCapCurrent + earnedIncentives);
    t.roster.forEach(player => recordPlayerCashPayment(t, player, getEarnedIncentives(player), "incentive", G.year));
    const capInfo = getTeamCapInfo(t);
    const rollover = pendingRollover
      ? pendingRollover.rolloverCaps[t.id] || 0
      : Math.max(0, roundMoney(capInfo.space - (G.leagueBaseCap - endingBaseCap)));
    t.rolloverCap = assessCashFloor(t, G.year, rollover);
    t.deadCapCurrent = t.deadCapNext;
    t.deadCapNext = 0;
    t.postJune1CutsRemaining = 2;

    const staffCost = getAnnualStaffCost(t.staff);
    t.cash = round1(t.cash - staffCost - t.owner.staffAdvance);
    t.owner.staffAdvance = 0;

    t.roster = t.roster.filter(p => {
      p.age += 1;
      if (p.pendingContract) {
        t.deadCapCurrent = roundMoney(t.deadCapCurrent + (p.pendingVoidAcceleration || 0));
        delete p.pendingVoidAcceleration;
        p.contract = p.pendingContract;
        delete p.pendingContract;
        if (p.freeAgentRights && p.freeAgentRights.type === "ERFA") delete p.freeAgentRights;
      } else {
        p.contract.yearsLeft -= 1;
        if (Array.isArray(p.contract.baseSalarySchedule)) {
          p.contract.baseSalarySchedule.shift();
          if (p.contract.baseSalarySchedule.length) p.contract.baseSalary = p.contract.baseSalarySchedule[0];
        }
        if (Array.isArray(p.contract.guaranteedBaseSchedule)) p.contract.guaranteedBaseSchedule.shift();
        if (!p.contract.rollingGuarantee && p.contract.guaranteedBaseYears) {
          p.contract.guaranteedBaseYears = Math.max(0, p.contract.guaranteedBaseYears - 1);
        }
        if (Number.isFinite(p.contract.baseSalaryAfterRestructure)) {
          if (!Array.isArray(p.contract.baseSalarySchedule)) p.contract.baseSalary = p.contract.baseSalaryAfterRestructure;
          delete p.contract.baseSalaryAfterRestructure;
          delete p.contract.payrollBaseSalary;
        }
        if (Number.isFinite(p.contract.baseSalaryAfterTrade)) {
          if (!Array.isArray(p.contract.baseSalarySchedule)) p.contract.baseSalary = p.contract.baseSalaryAfterTrade;
          delete p.contract.baseSalaryAfterTrade;
          delete p.contract.payrollBaseSalary;
        }
        if (Array.isArray(p.contract.bonusProrationSchedule)) {
          p.contract.bonusProrationSchedule.shift();
          p.contract.proratedBonus = p.contract.bonusProrationSchedule[0] || 0;
        }
      }
      p.restructuredThisYear = false;
      if (Number.isFinite(p.contract.rosterBonusAfterRestructure)) {
        p.contract.rosterBonus = p.contract.rosterBonusAfterRestructure;
        delete p.contract.rosterBonusAfterRestructure;
      }
      if (Number.isFinite(p.contract.rosterBonusAfterTrade)) {
        p.contract.rosterBonus = p.contract.rosterBonusAfterTrade;
        delete p.contract.rosterBonusAfterTrade;
      }
      if (Number.isFinite(p.contract.workoutBonusAfterTrade)) {
        p.contract.workoutBonus = p.contract.workoutBonusAfterTrade;
        delete p.contract.workoutBonusAfterTrade;
      }
      if (p.contract.rollingGuarantee) {
        p.contract.guaranteedBaseYears = Math.min(2, Math.max(0, p.contract.yearsLeft));
      }
      if (Number.isFinite(p.contract.guaranteedAmount) && p.contract.guaranteePercentage) {
        const annualGuarantee = (p.contract.baseSalary + p.contract.proratedBonus) *
          p.contract.guaranteePercentage;
        p.contract.guaranteedAmount = roundMoney(Math.max(0,
          p.contract.guaranteedAmount - annualGuarantee));
      }
      const entry = runPlayerProgression(p, t, G.year, topPerformers, Math.random,
        mentors.get(t.id).has(p.pos) && !(Array.isArray(p.traits) && p.traits.includes("Mentor")));
      report.players.push(entry);
      if (entry.retired) {
        report.retirements.push(entry);
        archiveRetiredPlayer(p, t, G.year);
        t.deadCapCurrent = roundMoney(t.deadCapCurrent + getRemainingProratedBonus(p.contract));
        return false;
      }
      const released = Boolean(p.pendingRelease);
      if (released) {
        delete p.pendingRelease;
        p.contract.yearsLeft = 0;
      }
      if (p.contract.yearsLeft > 0) return true;
      t.deadCapCurrent = roundMoney(t.deadCapCurrent + getRemainingProratedBonus(p.contract));
      p.previousTeamId = t.id;
      if (p.onIR) { p.onIR = false; p.squad = "ACTIVE"; p.irWeeksElapsed = 0; }
      p.compensatoryEligible = !released && !p.freeAgentRights &&
        getFreeAgentClassification(p) === "UFA";
      p.compensatoryEligibleYear = p.compensatoryEligible ? G.year + 1 : null;
      G.freeAgents.push(p);
      return false;
    });
  });

  inductHallOfFame(G.year + 1);
  G.progressionReport = report;
  G.teams.forEach(team => {
    Object.values(STAFF_ROLES).forEach(config => {
      if (config.max === 1) {
        const member = team.staff[config.key];
        if (member && --member.contractYears <= 0) team.staff[config.key] = null;
      } else {
        team.staff[config.key] = team.staff[config.key].filter(member => --member.contractYears > 0);
      }
    });
    team.owner.staffBuyouts = 0;
    team.owner.seasonOpeningCash = team.cash;
    generateOwnerMandate(team, G.year + 1);
  });
  generateStaffMarket();
  fillCpuStaff();

  if (!Array.isArray(G.draftClass) || !G.draftClass.length) {
    G.draftClass = genDraftClass(G.year + 1);
    initializeScoutingReports();
  }
  G.draftPickIdx = 0;
  G.news.unshift(`${G.year} Season Complete! League revenue grew ${((revGrowth-1)*100).toFixed(1)}%, raising the base cap to ${fmtM(G.leagueBaseCap)}. Unused cap rolled over!`);
  G.pendingSeasonRollover = null;
  G.pendingContractDecisions = [];
}

function releasePlayerToWaivers(state, team, player, options = {}, summary = { cuts: [], claimed: [], practiceSquad: [] }) {
  if (state !== G || !team.roster.includes(player)) throw new Error("Cannot release a player outside the current roster.");
  const excluded = new Set(options.excluded || []);
  excluded.add(team.id);
  const wasPracticeSquad = player.squad === "PS";
  const dead = wasPracticeSquad ? null : getCutDeadCap(player);
  const claimContract = JSON.parse(JSON.stringify(player.contract));
  const paidBase = wasPracticeSquad ? 0 : Math.min(player.contract.baseSalary, getPaidPlayerBaseSalary(player, team));
  if (Number.isFinite(claimContract.guaranteedAmount)) {
    claimContract.guaranteedAmount = roundMoney(Math.max(0,
      claimContract.guaranteedAmount - getRemainingProratedBonus(player.contract) - paidBase));
  }
  if (Array.isArray(claimContract.guaranteedBaseSchedule) && claimContract.guaranteedBaseSchedule.length) {
    claimContract.guaranteedBaseSchedule[0] = roundMoney(Math.max(0, claimContract.guaranteedBaseSchedule[0] - paidBase));
  }
  if (paidBase) {
    claimContract.payrollBaseSalary = claimContract.baseSalary;
    claimContract.baseSalaryAfterTrade = claimContract.baseSalary;
    claimContract.baseSalary = roundMoney(claimContract.baseSalary - paidBase);
  }
  ["rosterBonus", "workoutBonus"].forEach(category => {
    if (claimContract[`${category}PaidYear`] !== getCurrentPlayerPaymentYear()) return;
    claimContract[`${category}AfterTrade`] = claimContract[category] || 0;
    claimContract[category] = 0;
    delete claimContract[`${category}PaidYear`];
  });
  if (dead) {
    if (options.postJune1) {
      team.deadCapCurrent = roundMoney(team.deadCapCurrent + dead.postJuneNow);
      team.deadCapNext = roundMoney(team.deadCapNext + dead.postJuneNext);
      team.postJune1CutsRemaining = getPostJune1CutsRemaining(team) - 1;
    } else team.deadCapCurrent = roundMoney(team.deadCapCurrent + dead.totalAccel);
    if (dead.guaranteedBase) {
      const year = getCurrentPlayerPaymentYear();
      const paid = (team.playerCashPayments || []).filter(payment =>
        payment.year === year && payment.playerId === player.id && payment.category === "baseSalary")
        .reduce((sum, payment) => sum + payment.amountDollars, 0) / 1000000;
      recordPlayerCashPayment(team, player, Math.max(0, dead.guaranteedBase - Math.min(paid, player.contract.baseSalary)),
        "guaranteedBase", year, { debitCash: false });
    }
  }
  if (getCurrentPlayerPaymentYear() === 2026) clearUnpaidOpeningCash(team, player.id);
  team.roster.splice(team.roster.indexOf(player), 1);
  player.previousTeamId = team.id;
  player.compensatoryEligible = false;
  summary.cuts.push({ playerId: player.id, name: player.name, teamId: team.id });
  claimContract.proratedBonus = 0;
  if (Array.isArray(claimContract.bonusProrationSchedule))
    claimContract.bonusProrationSchedule = claimContract.bonusProrationSchedule.map(() => 0);
  const priority = state.teams.filter(candidate => candidate.id !== state.userTeamId && !excluded.has(candidate.id))
    .sort((a, b) => a.wins / (a.wins + a.losses || 1) - b.wins / (b.wins + b.losses || 1) ||
      getDraftStrengthOfSchedule(a.id) - getDraftStrengthOfSchedule(b.id) || a.id - b.id);
  if (!wasPracticeSquad && getAccruedSeasons(player) < 4) {
    for (const candidate of priority) {
      const active = candidate.roster.filter(member => member.squad === "ACTIVE" || member.squad === "ROOKIE");
      if (active.length > 53 || (player.ovr < 66 && player.pot < 80)) continue;
      const samePosition = active.filter(member => member.pos === player.pos);
      const need = samePosition.length < (POS_TARGETS[player.pos] || 1);
      const replaceable = need ? active.filter(member => active.filter(other =>
        other.pos === member.pos).length > (POS_TARGETS[member.pos] || 1)) : samePosition;
      const replacement = active.length === 53 ? replaceable
        .filter(member => !member.onIR && !member.pendingContract && !member.pendingRelease)
        .sort((a, b) => getSleeperScoutingOvr(a) - getSleeperScoutingOvr(b))[0] : null;
      if ((!need && !replacement) || (active.length === 53 && (!replacement ||
          getSleeperScoutingOvr(player) + Math.max(0, player.pot - player.ovr) * 0.25 <
            getSleeperScoutingOvr(replacement) + 3))) continue;
      const replacementSavings = replacement
        ? getPlayerContractCapHit(replacement) - getCutDeadCap(replacement).totalAccel : 0;
      const claimHit = claimContract.baseSalary + getContractRosterAndWorkoutBonus(claimContract);
      if (getTeamCapInfo(candidate).space + replacementSavings < claimHit) continue;
      if (replacement) releasePlayerToWaivers(state, candidate, replacement, { excluded }, summary);
      player.contract = claimContract;
      player.squad = "ACTIVE";
      player.waiverCleared = false;
      candidate.roster.push(player);
      summary.claimed.push({ playerId: player.id, name: player.name, teamId: candidate.id });
      state.news.unshift(`${candidate.city} ${candidate.name} claimed ${player.pos} ${player.name} off waivers.`);
      refreshPendingRollover(team);
      return { claimed: true, teamId: candidate.id };
    }
  }
  player.waiverCleared = true;
  if (options.practiceSquad && team.roster.filter(member => member.squad === "PS").length < 16) {
    player.squad = "PS";
    player.contract = { yearsLeft: 1, originalYears: 1, baseSalary: 0.3, proratedBonus: 0 };
    team.roster.push(player);
    summary.practiceSquad.push({ playerId: player.id, name: player.name, teamId: team.id });
  } else {
    player.squad = "ACTIVE";
    player.contract.yearsLeft = 0;
    state.freeAgents.push(player);
  }
  refreshPendingRollover(team);
  return { claimed: false, practiceSquad: Boolean(options.practiceSquad && team.roster.includes(player)) };
}

function autoCutTo53(state, teamId) {
  if (state !== G) throw new Error("Cutdown requires the current league state.");
  const team = state.teams.find(candidate => candidate.id === teamId);
  if (!team) throw new Error("Cannot cut down an unknown team.");
  const summary = { cuts: [], claimed: [], practiceSquad: [] };
  while (team.roster.filter(player => player.squad === "PS").length > 16) {
    const excess = team.roster.filter(player => player.squad === "PS")
      .sort((a, b) => getSleeperScoutingOvr(a) - getSleeperScoutingOvr(b))[0];
    releasePlayerToWaivers(state, team, excess, {}, summary);
  }
  while (team.roster.filter(player => player.squad === "ACTIVE" || player.squad === "ROOKIE").length > 53) {
    const active = team.roster.filter(player => (player.squad === "ACTIVE" || player.squad === "ROOKIE") && !player.onIR);
    if (!active.length) throw new Error("No eligible players are available for the cutdown.");
    const score = player => {
      const depth = active.filter(member => member.pos === player.pos).length;
      const ovr = team.id === state.userTeamId ? getDisplayedPlayerOvr(player, team.id, ensureSettingsDefaults(state)) :
        getSleeperScoutingOvr(player);
      return ovr + Math.max(0, player.pot - ovr) * (getAccruedSeasons(player) < 4 ? 0.35 : 0.1) +
        Math.min(20, getCutDeadCap(player).totalAccel) +
        (depth <= (POS_TARGETS[player.pos] || 1) ? 18 : 0);
    };
    active.sort((a, b) => score(a) - score(b) || String(a.id).localeCompare(String(b.id)));
    releasePlayerToWaivers(state, team, active[0], { practiceSquad: team.id === state.userTeamId }, summary);
  }
  team.roster.filter(player => player.squad === "ROOKIE").forEach(player => { player.squad = "ACTIVE"; });
  return summary;
}

function cutPlayer(playerId, postJune1 = false) {
  const team = G.teams[G.userTeamId];
  const player = team.roster.find(candidate => candidate.id === playerId);
  if (!player) return false;
  if (postJune1 && (player.squad !== "ACTIVE" ||
      (player.contract.yearsLeft <= 1 && !(player.contract.voidYears > 0)))) {
    alert("A Post-June 1 designation requires an active player with multiple contract years remaining.");
    return false;
  }
  if (postJune1 && getPostJune1CutsRemaining(team) === 0) {
    alert("This team has already used both Post-June 1 designations this league year.");
    return false;
  }
  releasePlayerToWaivers(G, team, player, { postJune1 });
  closeModal(); saveGame(); render();
  return true;
}

function getPlayerTradeValue(player, team) {
  const count = team.roster.filter(candidate =>
    candidate.squad === "ACTIVE" && candidate.pos === player.pos).length;
  const need = Math.max(0, (POS_TARGETS[player.pos] || 0) - count);
  const potential = Number.isFinite(player.pot) ? player.pot : player.ovr;
  return player.ovr * 2 + Math.max(0, potential - player.ovr) * 0.4 -
    Math.max(0, player.age - 27) * 1.5 -
    (player.contract.baseSalary + getContractRosterAndWorkoutBonus(player.contract)) * 0.5 + need * 3;
}

function getPlayerTradePickKey(pick) {
  const original = Number.isInteger(pick.originalTeamId) ? pick.originalTeamId : pick.origTeamId;
  return `${pick.year}:${pick.round}:${original}:${pick.isCompensatory ? pick.pick : 0}`;
}

function isAvailablePlayerTradePick(team, pick) {
  if (!pick || !(team.draftPicks || []).includes(pick) || getDraftPickOwner(pick) !== team.id ||
      !Number.isInteger(pick.year) || pick.year < getCurrentPlayerPaymentYear() ||
      !Number.isInteger(pick.round) || pick.round < 1 || pick.round > 7 ||
      !Number.isInteger(pick.originalTeamId) || !G.teams[pick.originalTeamId] ||
      !Number.isInteger(pick.pick) || pick.pick < 1 ||
      (pick.isCompensatory ? pick.round < 3 || pick.pick < 33 : pick.pick > 32)) return false;
  const key = getPlayerTradePickKey(pick);
  const current = (G.draftPicks || []).find(candidate => getPlayerTradePickKey(candidate) === key);
  if (current && (getDraftPickOwner(current) !== team.id || current.playerId)) return false;
  return !(G.offerSheets || []).some(sheet => sheet.status === "PENDING" &&
    (sheet.compensation || []).some(asset => !pick.isCompensatory &&
      asset.year === pick.year && asset.round === pick.round && asset.originalTeamId === pick.originalTeamId));
}

function getPlayerTradePickValue(pick) {
  if (!pick) return 0;
  const overall = Number.isInteger(pick.overall) ? pick.overall : (pick.round - 1) * 32 + pick.pick;
  return getDraftPickTradeValue(overall) / 8 *
    Math.pow(0.85, Math.max(0, pick.year - getCurrentPlayerPaymentYear()));
}

function transferPlayerTradePick(from, to, pick) {
  if (!pick) return;
  from.draftPicks.splice(from.draftPicks.indexOf(pick), 1);
  pick.currentTeamId = to.id;
  pick.teamId = to.id;
  to.draftPicks.push(pick);
  const current = (G.draftPicks || []).find(candidate =>
    getPlayerTradePickKey(candidate) === getPlayerTradePickKey(pick));
  if (current) { current.currentTeamId = to.id; current.teamId = to.id; }
}

function isTradeWindowOpen() {
  return G.phase === "OFFSEASON" || G.phase === "CONTRACT_DECISIONS" ||
    (G.phase === "REGULAR" && G.week >= 1 && G.week <= 9);
}

function tradeAssetPackages(team, partner, outgoing, incoming, options = {}) {
  const reject = reason => ({ accepted:false, reason });
  if (!isTradeWindowOpen()) return reject("Trade Deadline Passed (Reopens in Offseason).");
  if (!team || !partner || team === partner || G.teams[team.id] !== team ||
      G.teams[partner.id] !== partner || !outgoing || !incoming ||
      !Array.isArray(outgoing.players) || !Array.isArray(outgoing.picks) ||
      !Array.isArray(incoming.players) || !Array.isArray(incoming.picks)) {
    return reject("Select valid teams and trade packages.");
  }
  const sides = [{ owner:team, assets:outgoing }, { owner:partner, assets:incoming }];
  for (const { owner, assets } of sides) {
    if (!assets.players.length && !assets.picks.length) return reject("Each team must offer at least one asset.");
    if (new Set(assets.players.map(player => player && player.id)).size !== assets.players.length ||
        new Set(assets.picks.map(pick => pick && getPlayerTradePickKey(pick))).size !== assets.picks.length ||
        assets.players.some(player => !player || !owner.roster.includes(player) ||
          player.squad !== "ACTIVE" || player.pendingContract || player.pendingRelease || player.onIR) ||
        assets.picks.some(pick => !isAvailablePlayerTradePick(owner, pick))) {
      return reject("A trade asset is duplicated, unavailable, or reserved.");
    }
  }
  const postJune = Boolean(options.postJune1);
  const designated = postJune ? outgoing.players[0] : null;
  if (postJune && (!designated || getPostJune1CutsRemaining(team) === 0 ||
      (designated.contract.yearsLeft <= 1 && !(designated.contract.voidYears > 0)))) {
    return reject("A Post-June 1 trade requires a remaining designation and future contract years.");
  }
  if (getRosterLimit() === 90 && team.roster.filter(player => player.squad !== "PS").length -
      outgoing.players.length + incoming.players.length > 90) {
    return reject("The camp roster cannot exceed 90 players.");
  }
  const active = owner => owner.roster.filter(player => player.squad === "ACTIVE").length;
  const cpu = partner.id === G.userTeamId ? team : partner;
  const cpuOutgoing = cpu === team ? outgoing : incoming;
  const cpuIncoming = cpu === team ? incoming : outgoing;
  const excess = cpuIncoming.players.length > cpuOutgoing.players.length
    ? Math.max(0, active(cpu) - cpuOutgoing.players.length + cpuIncoming.players.length - 53) : 0;
  const cuts = cpu.roster.filter(player => player.squad === "ACTIVE" && !player.onIR &&
    !player.pendingContract && !player.pendingRelease && !cpuOutgoing.players.includes(player) &&
    player.ovr >= 40 && player.ovr <= 62)
    .map(player => ({ player, dead:getCutDeadCap(player) }))
    .sort((a, b) => getPlayerTradeValue(a.player, cpu) - getPlayerTradeValue(b.player, cpu) ||
      a.dead.totalAccel - b.dead.totalAccel ||
      String(a.player.id).localeCompare(String(b.player.id))).slice(0, excess);
  if (cuts.length < excess) return reject("The other team cannot make enough eligible bubble cuts.");
  const year = getCurrentPlayerPaymentYear();
  const terms = (player, owner) => {
    const contract = player.contract;
    const paidBase = Math.min(contract.baseSalary, getPaidPlayerBaseSalary(player, owner));
    const paidBonuses = (contract.rosterBonusPaidYear === year ? contract.rosterBonus || 0 : 0) +
      (contract.workoutBonusPaidYear === year ? contract.workoutBonus || 0 : 0);
    return { player, owner, paidBase, paidBonuses, bonus:getRemainingProratedBonus(contract) };
  };
  const sent = outgoing.players.map(player => terms(player, team));
  const received = incoming.players.map(player => terms(player, partner));
  const outgoingSpace = entries => entries.reduce((sum, entry) =>
    sum + getPlayerContractCapHit(entry.player) -
      (entry.player === designated ? entry.player.contract.proratedBonus : entry.bonus) -
      entry.paidBase - entry.paidBonuses, 0);
  const incomingCost = entries => entries.reduce((sum, entry) =>
    sum + entry.player.contract.baseSalary + getContractRosterAndWorkoutBonus(entry.player.contract) -
      entry.paidBase - entry.paidBonuses, 0);
  const cutSavings = cuts.reduce((sum, entry) => sum + entry.dead.netSavingsNow, 0);
  const teamSpace = getTeamCapInfo(team).space + outgoingSpace(sent) - incomingCost(received) +
    (cpu === team ? cutSavings : 0);
  const partnerSpace = getTeamCapInfo(partner).space + outgoingSpace(received) - incomingCost(sent) +
    (cpu === partner ? cutSavings : 0);
  if (teamSpace < -0.000001 || partnerSpace < -0.000001) {
    return reject("Both teams must remain under the salary cap after the trade.");
  }
  const value = (assets, recipient) => assets.players.reduce((sum, player) =>
    sum + getPlayerTradeValue(player, recipient), 0) +
    assets.picks.reduce((sum, pick) => sum + getPlayerTradePickValue(pick), 0);
  const givenToCpu = cpu === partner ? outgoing : incoming;
  const givenByCpu = cpu === partner ? incoming : outgoing;
  const receivedValue = value(givenToCpu, cpu) - cuts.reduce((sum, entry) =>
    sum + getPlayerTradeValue(entry.player, cpu), 0);
  const offeredValue = value(givenByCpu, cpu);
  const difficulty = { lenient:0.85, standard:1, hardcore:1.18 }[ensureSettingsDefaults(G).tradeDifficulty];
  if (receivedValue < offeredValue * 0.9 * difficulty) {
    return reject("The other team declined the trade based on net value, needs, and salary.");
  }
  if (options.preview) return { accepted:true, cuts:cuts.map(entry => entry.player.id), teamSpace, partnerSpace };
  const transfer = entry => {
    const { player, owner, bonus, paidBase, paidBonuses } = entry;
    const contract = player.contract;
    const currentBonus = player === designated ? contract.proratedBonus : bonus;
    owner.deadCapCurrent = roundMoney(owner.deadCapCurrent + currentBonus + paidBase + paidBonuses);
    if (player === designated) owner.deadCapNext = roundMoney(owner.deadCapNext + bonus - currentBonus);
    if (Number.isFinite(contract.guaranteedAmount)) {
      const guaranteedBase = Math.max(0, contract.guaranteedAmount - bonus);
      contract.guaranteedAmount = roundMoney(Math.max(0, guaranteedBase -
        Math.min(paidBase, contract.baseSalary, guaranteedBase)));
    }
    if (Array.isArray(contract.guaranteedBaseSchedule) && contract.guaranteedBaseSchedule.length) {
      contract.guaranteedBaseSchedule[0] = roundMoney(Math.max(0, contract.guaranteedBaseSchedule[0] - paidBase));
    }
    if (paidBase) {
      const futureBase = Number.isFinite(contract.baseSalaryAfterRestructure) ? contract.baseSalaryAfterRestructure :
        Number.isFinite(contract.baseSalaryAfterTrade) ? contract.baseSalaryAfterTrade : contract.baseSalary;
      if (!Number.isFinite(contract.payrollBaseSalary)) contract.payrollBaseSalary = contract.baseSalary;
      contract.baseSalaryAfterTrade = futureBase;
      contract.baseSalary = roundMoney(contract.baseSalary - paidBase);
    }
    contract.proratedBonus = 0;
    if (Array.isArray(contract.bonusProrationSchedule)) {
      contract.bonusProrationSchedule = contract.bonusProrationSchedule.map(() => 0);
    }
    ["rosterBonus", "workoutBonus"].forEach(category => {
      if (contract[`${category}PaidYear`] !== year) return;
      contract[`${category}AfterTrade`] = contract[category] || 0;
      contract[category] = 0;
      delete contract[`${category}PaidYear`];
    });
    if (year === 2026) clearUnpaidOpeningCash(owner, player.id);
    owner.roster.splice(owner.roster.indexOf(player), 1);
  };
  sent.concat(received).forEach(transfer);
  if (postJune) team.postJune1CutsRemaining = getPostJune1CutsRemaining(team) - 1;
  team.roster.push(...incoming.players);
  partner.roster.push(...outgoing.players);
  outgoing.picks.forEach(pick => transferPlayerTradePick(team, partner, pick));
  incoming.picks.forEach(pick => transferPlayerTradePick(partner, team, pick));
  const cutSummary = { cuts:[], claimed:[], practiceSquad:[] };
  cuts.forEach(entry => releasePlayerToWaivers(G, cpu, entry.player, { excluded:[team.id, partner.id] }, cutSummary));
  ensureTeamGameplayState(team);
  ensureTeamGameplayState(partner);
  if (!Array.isArray(G.playerTradeHistory)) G.playerTradeHistory = [];
  G.playerTradeHistory.push({ year, teamId:team.id, partnerId:partner.id,
    outgoingPlayers:outgoing.players.map(player => player.id),
    incomingPlayers:incoming.players.map(player => player.id),
    outgoingPicks:outgoing.picks.map(getPlayerTradePickKey),
    incomingPicks:incoming.picks.map(getPlayerTradePickKey), postJune1:postJune, cuts:cutSummary.cuts });
  cutSummary.cuts.forEach(cut => G.news.unshift(`${cpu.city} ${cpu.name} released ${cut.name} after a trade.`));
  G.news.unshift(`${team.city} ${team.name} completed a trade with ${partner.city} ${partner.name}.`);
  return { accepted:true, cuts:cutSummary.cuts };
}

function tradePlayers(team, player, partner, incoming, postJune1 = false, outgoingPick = null, incomingPick = null) {
  if (!isTradeWindowOpen()) {
    return { accepted: false, reason: "Trade Deadline Passed (Reopens in Offseason)." };
  }
  if (!team || !partner || team.id === partner.id || !player || !incoming ||
      !team.roster.includes(player) || !partner.roster.includes(incoming) ||
      player.squad !== "ACTIVE" || incoming.squad !== "ACTIVE" ||
      player.pendingContract || incoming.pendingContract || player.pendingRelease || incoming.pendingRelease) {
    return { accepted: false, reason: "Both trade assets must be available active-roster players." };
  }
  if (typeof postJune1 !== "boolean") return { accepted: false, reason: "Select a valid trade designation." };
  if ((outgoingPick && !isAvailablePlayerTradePick(team, outgoingPick)) ||
      (incomingPick && !isAvailablePlayerTradePick(partner, incomingPick))) {
    return { accepted: false, reason: "A draft pick is unavailable, selected, or reserved for another offer." };
  }
  if ([team, partner].some(candidate => getRosterSlotCount(candidate) +
      getReservedRosterSlots(candidate) > getRosterLimit())) {
    return { accepted: false, reason: "Both teams must have room for their active rosters and reserved players." };
  }
  if (postJune1 && (getPostJune1CutsRemaining(team) === 0 ||
      (player.contract.yearsLeft <= 1 && !(player.contract.voidYears > 0)))) {
    return { accepted: false, reason: "A Post-June 1 trade requires a remaining designation and future contract years." };
  }
  const bonus = getRemainingProratedBonus(player.contract);
  const partnerBonus = getRemainingProratedBonus(incoming.contract);
  const year = getCurrentPlayerPaymentYear();
  const paidBonus = contract =>
    (contract.rosterBonusPaidYear === year ? contract.rosterBonus || 0 : 0) +
    (contract.workoutBonusPaidYear === year ? contract.workoutBonus || 0 : 0);
  const paid = paidBonus(player.contract), partnerPaid = paidBonus(incoming.contract);
  const paidBase = Math.min(player.contract.baseSalary, getPaidPlayerBaseSalary(player, team));
  const partnerPaidBase = Math.min(incoming.contract.baseSalary, getPaidPlayerBaseSalary(incoming, partner));
  const currentProration = postJune1 ? player.contract.proratedBonus : bonus;
  const currentDead = currentProration + paid + paidBase;
  const futureDead = postJune1 ? round1(bonus - currentProration) : 0;
  const teamSpace = getTeamCapInfo(team).space + getPlayerContractCapHit(player) -
    currentDead - incoming.contract.baseSalary + partnerPaidBase -
    getContractRosterAndWorkoutBonus(incoming.contract) + partnerPaid;
  const partnerSpace = getTeamCapInfo(partner).space + getPlayerContractCapHit(incoming) -
    partnerBonus - partnerPaid - partnerPaidBase - player.contract.baseSalary + paidBase -
    getContractRosterAndWorkoutBonus(player.contract) + paid;
  if (teamSpace < -0.000001 || partnerSpace < -0.000001) {
    return { accepted: false, reason: "Both teams must remain under the salary cap after the trade." };
  }
  const difficulty = team.id === G.userTeamId
    ? { lenient:0.85, standard:1, hardcore:1.18 }[ensureSettingsDefaults(G).tradeDifficulty] : 1;
  if (getPlayerTradeValue(player, partner) + getPlayerTradePickValue(outgoingPick) <
      (getPlayerTradeValue(incoming, partner) + getPlayerTradePickValue(incomingPick)) * 0.9 * difficulty) {
    return { accepted: false, reason: "The other team declined the trade based on player value, needs, and salary." };
  }
  const removeTransferredBonus = (contract, remainingBonus, paidBaseSalary) => {
    if (Number.isFinite(contract.guaranteedAmount)) {
      const guaranteedBase = Math.max(0, contract.guaranteedAmount - remainingBonus);
      contract.guaranteedAmount = roundMoney(Math.max(0, guaranteedBase -
        Math.min(paidBaseSalary, contract.baseSalary, guaranteedBase)));
    }
    if (Array.isArray(contract.guaranteedBaseSchedule) && contract.guaranteedBaseSchedule.length) {
      contract.guaranteedBaseSchedule[0] = roundMoney(Math.max(0,
        contract.guaranteedBaseSchedule[0] - paidBaseSalary));
    }
    if (paidBaseSalary) {
      const futureBase = Number.isFinite(contract.baseSalaryAfterRestructure) ? contract.baseSalaryAfterRestructure :
        Number.isFinite(contract.baseSalaryAfterTrade) ? contract.baseSalaryAfterTrade : contract.baseSalary;
      if (!Number.isFinite(contract.payrollBaseSalary)) contract.payrollBaseSalary = contract.baseSalary;
      contract.baseSalaryAfterTrade = futureBase;
      contract.baseSalary = roundMoney(contract.baseSalary - paidBaseSalary);
    }
    contract.proratedBonus = 0;
    if (Array.isArray(contract.bonusProrationSchedule)) {
      contract.bonusProrationSchedule = contract.bonusProrationSchedule.map(() => 0);
    }
    ["rosterBonus", "workoutBonus"].forEach(category => {
      if (contract[`${category}PaidYear`] !== year) return;
      contract[`${category}AfterTrade`] = contract[category] || 0;
      contract[category] = 0;
      delete contract[`${category}PaidYear`];
    });
  };
  team.deadCapCurrent = roundMoney(team.deadCapCurrent + currentDead);
  team.deadCapNext = roundMoney(team.deadCapNext + futureDead);
  partner.deadCapCurrent = roundMoney(partner.deadCapCurrent + partnerBonus + partnerPaid + partnerPaidBase);
  if (postJune1) team.postJune1CutsRemaining = getPostJune1CutsRemaining(team) - 1;
  removeTransferredBonus(player.contract, bonus, paidBase);
  removeTransferredBonus(incoming.contract, partnerBonus, partnerPaidBase);
  if (year === 2026) {
    clearUnpaidOpeningCash(team, player.id);
    clearUnpaidOpeningCash(partner, incoming.id);
  }
  team.roster.splice(team.roster.indexOf(player), 1, incoming);
  partner.roster.splice(partner.roster.indexOf(incoming), 1, player);
  transferPlayerTradePick(team, partner, outgoingPick);
  transferPlayerTradePick(partner, team, incomingPick);
  ensureTeamGameplayState(team);
  ensureTeamGameplayState(partner);
  if (!Array.isArray(G.playerTradeHistory)) G.playerTradeHistory = [];
  G.playerTradeHistory.push({ year: getCurrentPlayerPaymentYear(), teamId: team.id,
    partnerId: partner.id, playerId: player.id, incomingPlayerId: incoming.id, postJune1,
    outgoingPick: outgoingPick ? getPlayerTradePickKey(outgoingPick) : null,
    incomingPick: incomingPick ? getPlayerTradePickKey(incomingPick) : null });
  G.news.unshift(`${team.city} ${team.name} traded ${player.pos} ${player.name} to ${partner.city} ${partner.name} for ${incoming.pos} ${incoming.name}.`);
  return { accepted: true };
}

function simulateCpuDeadlineTrades(week = G.week) {
  if (G.phase !== "REGULAR" || week < 7 || week > 9 || !isTradeWindowOpen()) return 0;
  const cpuTeams = G.teams.filter(team => team.id !== G.userTeamId);
  const winPct = team => team.wins / Math.max(1, team.wins + team.losses);
  const sellers = cpuTeams.filter(team => winPct(team) <= 0.35)
    .sort((a, b) => winPct(a) - winPct(b));
  const buyers = cpuTeams.filter(team => winPct(team) >= 0.55)
    .sort((a, b) => winPct(b) - winPct(a));
  const usedBuyers = new Set();
  let tradesMade = 0;
  sellers.forEach(seller => {
    const veterans = seller.roster.filter(player => player.squad === "ACTIVE" &&
      player.age >= 27 && player.contract.yearsLeft <= 1 &&
      !player.pendingContract && !player.pendingRelease)
      .sort((a, b) => b.ovr - a.ovr);
    for (const veteran of veterans) {
      const buyer = buyers.find(candidate => !usedBuyers.has(candidate.id) &&
        candidate.id !== seller.id && getTeamDepthOrder(candidate, veteran.pos).length > 1);
      if (!buyer) continue;
      const replacement = getTeamDepthOrder(buyer, veteran.pos).slice(1)
        .sort((a, b) => a.ovr - b.ovr)[0];
      const pick = (buyer.draftPicks || []).filter(candidate =>
        isAvailablePlayerTradePick(buyer, candidate))
        .sort((a, b) => getPlayerTradePickValue(b) - getPlayerTradePickValue(a))[0];
      if (!replacement || !pick) continue;
      const result = tradePlayers(buyer, replacement, seller, veteran, false, pick, null);
      if (!result.accepted) continue;
      usedBuyers.add(buyer.id);
      tradesMade++;
      G.news[0] = `${buyer.city} ${buyer.name} acquired expiring veteran ${veteran.pos} ${veteran.name} from ${seller.city} ${seller.name} for ${replacement.name} and a Round ${pick.round} pick.`;
      break;
    }
  });
  return tradesMade;
}

function getRestructureTerms(player, team, additionalVoidYears = 0) {
  if (!player || player.squad !== "ACTIVE" || player.contract.yearsLeft < 1) {
    return { reason: "Restructures require an active player with a current contract." };
  }
  const existingVoidYears = player.contract.voidYears || 0;
  if (!Number.isInteger(additionalVoidYears) || additionalVoidYears < 0 ||
      additionalVoidYears > 4 || existingVoidYears + additionalVoidYears > 4) {
    return { reason: "A contract may have at most four void years." };
  }
  if (player.contract.yearsLeft + existingVoidYears + additionalVoidYears < 2) {
    return { reason: "Restructures require at least two active or void contract years." };
  }
  if (player.restructuredThisYear) return { reason: "This player has already been restructured this league year." };
  const minimum = Math.max(0.9, round1(1.1 - (team.id === G.userTeamId ? getGmModifier("restructure") : 0)));
  const season = (team.cashFloorYears || []).find(entry => entry.year === getCurrentPlayerPaymentYear());
  const remainingWeeks = season && G.phase !== "OFFSEASON"
    ? G.phase === "REGULAR" ? Math.max(0, 19 - G.week) : 0 : 18;
  const annualBase = Number.isFinite(player.contract.payrollBaseSalary)
    ? player.contract.payrollBaseSalary : player.contract.baseSalary;
  const unpaidBase = Math.max(0, player.contract.baseSalary - getPaidPlayerBaseSalary(player, team));
  const baseConvertible = Math.max(0, Math.floor(Math.min(unpaidBase,
    (annualBase - minimum) * remainingWeeks / 18) * 10 + 1e-8) / 10);
  const rosterConvertible = remainingWeeks > 0 &&
    player.contract.rosterBonusPaidYear !== getCurrentPlayerPaymentYear() ? player.contract.rosterBonus || 0 : 0;
  const convertible = round1(baseConvertible + rosterConvertible);
  if (convertible <= 0) return { reason: "The player's base salary is already at the minimum." };
  if (team.cash < convertible) return { reason: "Insufficient team cash to pay the signing bonus." };
  const years = Math.min(5, player.contract.yearsLeft + existingVoidYears + additionalVoidYears);
  const tenths = Math.round(convertible * 10);
  const amounts = Array.from({ length: years }, (_, index) =>
    (Math.floor(tenths / years) + (index < tenths % years ? 1 : 0)) / 10);
  const payrollBaseSalary = remainingWeeks
    ? roundMoney(annualBase - baseConvertible * 18 / remainingWeeks) : annualBase;
  return { convertible, baseConvertible, rosterConvertible, amounts, payrollBaseSalary,
    savings: round1(convertible - amounts[0]) };
}

function projectRestructuredContract(original, terms, additionalVoidYears) {
  const contract = { ...original };
  if (Array.isArray(contract.guaranteedBaseSchedule)) {
    contract.guaranteedBaseSchedule = contract.guaranteedBaseSchedule.slice();
  }
  const schedule = Array.isArray(contract.bonusProrationSchedule)
    ? contract.bonusProrationSchedule.slice()
    : Array.from({ length: contract.yearsLeft }, () => contract.proratedBonus);
  const totalYears = contract.yearsLeft + (contract.voidYears || 0) + additionalVoidYears;
  while (schedule.length < totalYears) schedule.push(0);
  terms.amounts.forEach((amount, index) => {
    schedule[index] = round1(schedule[index] + amount);
  });
  contract.bonusProrationSchedule = schedule;
  contract.voidYears = (contract.voidYears || 0) + additionalVoidYears;
  if (Array.isArray(contract.guaranteedBaseSchedule) && contract.guaranteedBaseSchedule.length) {
    contract.guaranteedBaseSchedule[0] = roundMoney(Math.max(0,
      contract.guaranteedBaseSchedule[0] - terms.baseConvertible));
  }
  contract.proratedBonus = schedule[0];
  contract.baseSalaryAfterRestructure = Number.isFinite(contract.baseSalaryAfterTrade)
    ? contract.baseSalaryAfterTrade : contract.baseSalary;
  contract.baseSalary = roundMoney(contract.baseSalary - terms.baseConvertible);
  if (terms.rosterConvertible) {
    contract.rosterBonusAfterRestructure = contract.rosterBonus;
    contract.rosterBonus = 0;
  }
  contract.payrollBaseSalary = terms.payrollBaseSalary;
  return contract;
}

function applyPlayerRestructure(team, player, additionalVoidYears = 0) {
  const terms = getRestructureTerms(player, team, additionalVoidYears);
  if (terms.reason) return { accepted: false, reason: terms.reason };
  Object.assign(player.contract, projectRestructuredContract(player.contract, terms, additionalVoidYears));
  player.restructuredThisYear = true;
  recordPlayerCashPayment(team, player, terms.convertible, "restructureBonus",
    getCurrentPlayerPaymentYear(), { reconciledBase:terms.baseConvertible, reconciledRoster:terms.rosterConvertible });
  refreshPendingRollover(team);
  return { accepted: true };
}

function refreshPendingRollover(team) {
  if (G.phase === "CONTRACT_DECISIONS" && G.pendingSeasonRollover) {
    const earned = team.roster.reduce((sum, candidate) => sum + getEarnedIncentives(candidate), 0);
    G.pendingSeasonRollover.rolloverCaps[team.id] =
      roundMoney(Math.max(0, getTeamCapInfo(team).space - earned));
  }
}

function applyAutomaticRestructures(team) {
  const candidates = team.roster.filter(player => player.squad === "ACTIVE")
    .sort((a, b) =>
      Number(Boolean(b.contract.autoRestructureClause)) - Number(Boolean(a.contract.autoRestructureClause)) ||
      b.contract.baseSalary - a.contract.baseSalary);
  for (const player of candidates) {
    if (getTeamCapInfo(team).space >= 0) break;
    const result = applyPlayerRestructure(team, player);
    if (result.accepted) {
      G.news.unshift(player.contract.autoRestructureClause
        ? `${team.city} ${team.name} exercised an auto-restructure clause for ${player.pos} ${player.name}.`
        : `${team.city} ${team.name} restructured ${player.pos} ${player.name}'s contract.`);
    }
  }
}

function ensureCpuCapCompliance() {
  for (const team of G.teams.filter(candidate => candidate.id !== G.userTeamId)) {
    while (getTeamCapInfo(team).space < 0) {
      const deficit = -getTeamCapInfo(team).space;
      const restructures = team.roster.map(player => ({ player, terms:getRestructureTerms(player, team) }))
        .filter(entry => !entry.terms.reason && entry.terms.savings > 0)
        .sort((a, b) => b.terms.savings - a.terms.savings);
      const cuts = team.roster.filter(player => player.squad === "ACTIVE")
        .map(player => ({ player, dead:getCutDeadCap(player) }))
        .filter(entry => entry.dead.netSavingsNow > 0)
        .sort((a, b) => a.dead.totalAccel - b.dead.totalAccel || a.player.ovr - b.player.ovr);
      const restructure = restructures.find(entry => entry.terms.savings >= deficit);
      const cut = cuts.find(entry => entry.dead.netSavingsNow >= deficit);
      const choice = restructure || (!cut && restructures[0]);
      if (choice) {
        applyPlayerRestructure(team, choice.player);
        G.news.unshift(`${team.city} ${team.name} restructured ${choice.player.name} for cap compliance.`);
      } else {
        const selected = cut || cuts[0];
        if (!selected) return { team, deficit };
        const player = selected.player;
        team.deadCapCurrent = roundMoney(team.deadCapCurrent + selected.dead.totalAccel);
        if (selected.dead.guaranteedBase) {
          const paid = getPaidPlayerBaseSalary(player, team);
          const remaining = Math.max(0, selected.dead.guaranteedBase - Math.min(paid, player.contract.baseSalary));
          recordPlayerCashPayment(team, player, remaining, "guaranteedBase", getCurrentPlayerPaymentYear(), { debitCash:false });
        }
        team.roster.splice(team.roster.indexOf(player), 1);
        player.previousTeamId = team.id;
        player.compensatoryEligible = false;
        player.contract.yearsLeft = 0;
        G.freeAgents.push(player);
        G.news.unshift(`${team.city} ${team.name} released ${player.name} for cap compliance.`);
      }
    }
  }
  return null;
}

function restructureContract(playerId, additionalVoidYears = 0) {
  const team = G.teams[G.userTeamId];
  const player = team.roster.find(candidate => candidate.id === playerId);
  const result = applyPlayerRestructure(team, player, additionalVoidYears);
  if (!result.accepted) { alert(result.reason); return false; }
  closeModal(); saveGame(); render();
  return true;
}

function toggleSquad(playerId) {
  const team = G.teams[G.userTeamId];
  const p = team.roster.find(x => x.id === playerId);
  if (!p) return;
  if (p.onIR) { alert("Activate this player from IR before changing squads."); return; }
  const activeCount = team.roster.filter(x => x.squad === "ACTIVE").length;
  const psCount = team.roster.filter(x => x.squad === "PS").length;

  if (p.squad === "ROOKIE") {
    return assignDraftedRookie(playerId, activeCount < 53 ? "ACTIVE" : "PS");
  } else if (p.squad === "PS") {
    if (getRosterSlotCount(team) + getReservedRosterSlots(team) >= getRosterLimit()) {
      alert(`Roster and reserved slots are full (${getRosterLimit()}/${getRosterLimit()}).`); return;
    }
    p.squad = "ACTIVE";
    p.contract.baseSalary = Math.max(0.9, p.contract.baseSalary);
  } else {
    if (psCount >= 16) { alert("Practice Squad is full (16/16)."); return; }
    const result = releasePlayerToWaivers(G, team, p, { practiceSquad: true });
    if (result.claimed) alert(`${G.teams[result.teamId].city} claimed ${p.name} on waivers.`);
  }
  closeModal(); saveGame(); render();
}

function assignDraftedRookie(playerId, squad) {
  const team = G.teams[G.userTeamId];
  const player = team.roster.find(candidate => candidate.id === playerId);
  if (!player || player.squad !== "ROOKIE" ||
      G.phase !== "OFFSEASON" || G.offseasonStage !== "FINAL_ROSTER") return false;
  if (squad === "ACTIVE") {
    if (team.roster.filter(candidate => candidate.squad === "ACTIVE").length >= getRosterLimit()) {
      alert(`Active roster is full (${getRosterLimit()}/${getRosterLimit()}).`);
      return false;
    }
    player.squad = "ACTIVE";
  } else if (squad === "PS") {
    if (team.roster.filter(candidate => candidate.squad === "PS").length >= 16) {
      alert("Practice squad is full (16/16).");
      return false;
    }
    const result = releasePlayerToWaivers(G, team, player, { practiceSquad: true });
    if (result.claimed) alert(`${G.teams[result.teamId].city} claimed ${player.name} on waivers.`);
  } else {
    return false;
  }
  closeModal();
  saveGame();
  render();
  return true;
}

function upgradeStadium(type) {
  const t = G.teams[G.userTeamId];
  if (type === "REMODEL" && t.stadium.tier === 1) {
    if (t.cash < 45) { alert("Need $45.0M in cash reserves for a major remodel."); return; }
    t.cash = round1(t.cash - 45);
    t.stadium.tier = 2;
    t.stadium.capacity += 6500;
    t.stadium.name = t.city + " Arena";
    G.news.unshift(`${t.city} ${t.name} completed a ${fmtM(45)} stadium remodel, boosting capacity and ticket revenue!`);
  } else if (type === "NEW_DOME" && t.stadium.tier < 3) {
    if (t.cash < 110) { alert("Need $110.0M in cash reserves to construct a new dome stadium."); return; }
    t.cash = round1(t.cash - 110);
    t.stadium.tier = 3;
    t.stadium.capacity = 76000;
    t.stadium.name = t.city + " Dome";
    G.news.unshift(`${t.city} ${t.name} opened a state-of-the-art ${fmtM(110)} Dome Stadium!`);
  }
  saveGame(); render();
}

function upgradeScouting() {
  const t = G.teams[G.userTeamId];
  if (t.staff.scouting.level >= 5) return;
  const cost = t.staff.scouting.level * 4.0;
  if (t.cash < cost) { alert(`Need ${fmtM(cost)} cash to expand Scouting Dept.`); return; }
  if (getAnnualStaffCost(t.staff) + 1.5 + t.owner.staffBuyouts > t.owner.annualStaffBudget ||
      t.cash - cost < getAnnualStaffCost(t.staff) + 1.5) {
    alert("Insufficient owner staff budget or cash for the expanded scouting department."); return;
  }
  t.cash = round1(t.cash - cost);
  t.staff.scouting.level += 1;
  t.staff.scouting.budget = round1(t.staff.scouting.budget + 1.5);
  saveGame(); render();
}

function startNextRegularSeason() {
  if (G.phase !== "OFFSEASON" || G.offseasonStage !== "FINAL_ROSTER") return false;
  if (G.gmProfile.jobOffer) {
    alert("Resolve your GM job offer in the GM Office before starting the season.");
    return false;
  }
  const userTeam = G.teams[G.userTeamId];
  fillCpuStaff(true);
  const incomplete = G.teams.find(team => Object.values(STAFF_ROLES).some(config =>
    config.max === 1 && !team.staff[config.key]));
  if (incomplete) {
    alert(`${incomplete.city} must fill every required staff role before the season starts.`);
    return false;
  }
  const activeCount = userTeam.roster.filter(player => player.squad === "ACTIVE").length;
  if (activeCount > 53) {
    alert(`Active roster is ${activeCount}/53. Cut or demote players before Week 1.`);
    return false;
  }
  if (userTeam.roster.filter(player => player.squad === "PS").length > 16) {
    alert("Practice squad exceeds 16 players. Release players before Week 1.");
    return false;
  }
  if (userTeam.roster.some(player => player.squad === "ROOKIE")) {
    alert("Assign or release every drafted rookie before Week 1.");
    return false;
  }
  const originalState = JSON.parse(JSON.stringify(G));
  for (let week = 0; week < 24; week++) G.teams.forEach(advanceMedicalWeek);
  signAiFreeAgents();
  G.teams.filter(team => team.id !== G.userTeamId).forEach(team => autoCutTo53(G, team.id));
  const capFailure = ensureCpuCapCompliance();
  if (capFailure) {
    const message = `${capFailure.team.city} ${capFailure.team.name} cannot clear its ${fmtM(capFailure.deficit)} cap deficit.`;
    G = originalState;
    alert(message);
    return false;
  }
  G.year += 1; G.week = 1; G.phase = "REGULAR";
  ensureDraftAssetsForYear(G.year + 3);
  G.freeAgents = G.freeAgents.filter(player => !player.undraftedFreeAgent ||
    (player.hiddenTraits && player.hiddenTraits.includes("ChipOnShoulder") && !player.chipDiscovered));
  G.freeAgents.forEach(player => {
    player.stats = {}; player.seasonStatTeams = []; delete player.seasonStatTeamsIncomplete; ensureStats(player);
  });
  G.draftClass = genDraftClass(G.year + 1);
  initializeScoutingReports();
  G.offseasonStage = null;
  G.playoffs = null;
  G.teams.forEach(t => {
    t.wins = 0; t.losses = 0; t.pf = 0; t.pa = 0;
    t.clinchStatus = null;
    t.irActivationsUsed = 0;
    t.gmRosterFatigue = 0;
    t.roster.forEach(p => {
      p.stats = {}; p.seasonStatTeams = []; delete p.seasonStatTeamsIncomplete; ensureStats(p);
    });
    ensureTeamGameplayState(t);
    applyTrainingCampWear(t, G.year);
  });
  revealEligibleSleepers(G);
  G.schedule = generateSchedule(G.teams);
  G.scheduleRulesVersion = SCHEDULE_RULES_VERSION;
  saveGame(); render();
  return true;
}
