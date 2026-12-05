let currentTab = "hub";
let rosterFilter = "ALL";
let rosterSort = "ovr";
let freeAgentPosFilter = "ALL";
let draftPosFilter = "ALL";
let draftRoundFilter = "ALL";
let statsScope = "TEAM"; // TEAM | LEAGUE
let statsCat = "PASS";   // PASS | RUSH | REC | DEF | PEN
let statsSortKey = "YDS";
let statsSortDirection = -1;
let leagueView = "STANDINGS";
let almanacView = "TIMELINE";
let almanacYear = null;
let scheduleTeamId = null;
let newGameTeamId = 31;
let newSaveSlotId = 1;
let pendingConfirmationAction = null;
let staffMarketFilter = "ALL";
let playerShopOffers = [];
let playerShopPlayerId = null;
let newGameSettings = ensureSettingsDefaults({ settings:{} });

if (typeof document.addEventListener === "function") {
  document.addEventListener("pointerdown", event => {
    const menu = document.getElementById("navigationMenu");
    if (menu && menu.open && !menu.contains(event.target)) menu.open = false;
  });
  document.addEventListener("keydown", event => {
    const menu = document.getElementById("navigationMenu");
    if (event.key === "Escape" && menu && menu.open) {
      menu.open = false;
      const summary = menu.querySelector("summary");
      if (summary) summary.focus();
    }
  });
}

function displayedOvr(player) {
  return getDisplayedPlayerOvr(player, G.userTeamId, ensureSettingsDefaults(G));
}

function displayedPot(player, teamId) {
  const settings = ensureSettingsDefaults(G);
  return !player.isMaskedSleeper && (settings.showExactOvr === "all" ||
    (settings.showExactOvr === "own_roster" && teamId === G.userTeamId)) ? player.pot : "?";
}

function playerInjuryBadge(player) {
  if (player.onIR) return `<span class="badge">IR</span>`;
  const injury = player.injury;
  if (!injury || (injury.weeksRemaining <= 0 && injury.seasonEndingYear !== G.year)) return "";
  return `<span class="badge">${injury.playingThrough ? "Q" : "OUT"}</span>`;
}

function visiblePlayerTraits(traits) {
  return (traits || []).filter(trait => ensureSettingsDefaults(G).revealDurability ||
    !["Injury Prone", "InjuryProne", "Ironbody"].includes(trait.replace(/^\+/, "")));
}

function visibleScoutingNotes(notes) {
  return (notes || []).map(note => {
    if (!note.startsWith("Traits: ")) return note;
    const traits = visiblePlayerTraits(note.slice(8).split(", "))
      .filter(trait => trait !== "ChipOnShoulder");
    return `Traits: ${traits.join(", ") || "None"}`;
  });
}

function difficultyControls(settings, target) {
  const options = {
    showExactOvr:[["all","Exact ratings"],["own_roster","Exact own roster"],["foggy","Foggy ratings"]],
    sleeperRevealPhase:[["draft","At draft"],["post_camp","After camp"],["week_4","Week 4"]],
    revealDurability:[[true,"Visible"],[false,"Hidden"]],
    revealMotivation:[[true,"Visible"],[false,"Hidden"]],
    injuryFrequency:[["low","Low"],["realistic","Realistic"],["brutal","Brutal"]],
    tradeDifficulty:[["lenient","Lenient"],["standard","Standard"],["hardcore","Hardcore"]],
    ownerFiring:[[true,"Enabled"],[false,"Disabled"]]
  };
  const labels = { showExactOvr:"Overall visibility", sleeperRevealPhase:"Sleeper reveal",
    revealDurability:"Durability", revealMotivation:"Motivation", injuryFrequency:"Injury frequency",
    tradeDifficulty:"Trade difficulty", ownerFiring:"Owner firing" };
  return `<div class="card-header"><span>GM Difficulty</span><span class="badge">${settings.difficultyPreset === "custom" ? "Custom" : GM_DIFFICULTY_PRESETS[settings.difficultyPreset].label}</span></div>
    <div class="grid-3">${Object.entries(GM_DIFFICULTY_PRESETS).map(([id, preset]) =>
      `<div class="card"><b>${preset.label}</b><div class="sub-meta">Ratings: ${options.showExactOvr.find(option => option[0] === preset.showExactOvr)[1]} • Sleeper: ${options.sleeperRevealPhase.find(option => option[0] === preset.sleeperRevealPhase)[1]}</div>
        <div class="sub-meta">Injuries: ${preset.injuryFrequency} • Trades: ${preset.tradeDifficulty} • Firing: ${preset.ownerFiring ? "on" : "off"}</div>
        <button type="button" class="${settings.difficultyPreset === id ? "success" : "secondary"}" onclick="selectDifficultyPreset('${target}','${id}')">${settings.difficultyPreset === id ? "Selected" : "Select"}</button></div>`).join("")}</div>
    <details ${settings.difficultyPreset === "custom" ? "open" : ""}><summary>Customize difficulty</summary>
      ${Object.entries(options).map(([key, choices]) => `<label>${labels[key]}<select onchange="changeDifficultySetting('${target}','${key}',this.value)">
        ${choices.map(([value, label]) => `<option value="${value}" ${settings[key] === value ? "selected" : ""}>${label}</option>`).join("")}</select></label>`).join("")}
    </details>`;
}

function refreshDifficultyControls(target) {
  const element = document.getElementById(target === "new" ? "newDifficultyControls" : "leagueDifficultyControls");
  if (element) element.innerHTML = difficultyControls(target === "new" ? newGameSettings : G.settings, target);
}

function selectDifficultyPreset(target, id) {
  if (!Object.prototype.hasOwnProperty.call(GM_DIFFICULTY_PRESETS, id)) return;
  const settings = { ...GM_DIFFICULTY_PRESETS[id], difficultyPreset:id };
  delete settings.label;
  if (target === "new") newGameSettings = settings;
  else {
    G.settings = settings;
    revealEligibleSleepers(G);
    saveGame();
  }
  refreshDifficultyControls(target);
}

function changeDifficultySetting(target, key, value) {
  const settings = target === "new" ? newGameSettings : G.settings;
  if (!Object.prototype.hasOwnProperty.call(GM_DIFFICULTY_PRESETS.executive, key) || key === "label") return;
  settings[key] = value === "true" ? true : value === "false" ? false : value;
  ensureSettingsDefaults({ settings });
  if (target !== "new") {
    revealEligibleSleepers(G);
    saveGame();
  }
  refreshDifficultyControls(target);
}

function openLeagueSettings() {
  openModal(`<h3>League Settings</h3><div id="leagueDifficultyControls">${difficultyControls(ensureSettingsDefaults(G), "league")}</div>
    <button class="secondary" onclick="closeModal();render()">Close</button>`);
}

function navigationMenuHtml() {
  const groups = [
    ["Team", [["Roster","roster"],["Depth Chart","depth-chart"],["Staff & Facilities","staff"],["GM Office","gm"]]],
    ["Transactions", [["Cap / Contracts","finances"],["Free Agents","free-agents"],["Trade Hub","trade"],
      ["Draft & Scouting","draft"],["Comp Picks","compensatory"]]],
    ["League & History", [["League Standings & Schedule","league"],["Stats","stats"],["Almanac & HOF","almanac"]]],
    ["System", [["League Settings","settings"],["GM Handbook / FAQ","handbook"],["Patch Notes","patch"]]]
  ];
  return `<details id="navigationMenu" style="position:relative" onkeydown="if(event.key==='Escape'){this.open=false;this.querySelector('summary').focus()}">
    <summary class="badge" style="cursor:pointer;white-space:nowrap">☰ Menu</summary>
    <div class="card" style="position:absolute;top:100%;left:0;width:230px;max-height:80vh;overflow:auto;z-index:40">
    ${groups.map(([group, entries]) => `<div><b>${group}</b>${entries.map(([label, target]) =>
      `<button class="secondary sm" style="display:block;width:100%;text-align:left;margin:4px 0" onclick="navigateMenu('${target}')">${label}</button>`).join("")}</div>`).join("")}
    </div></details>`;
}

function quickNavigationHtml() {
  const active = G.teams[G.userTeamId].roster.filter(player => player.squad === "ACTIVE").length;
  return [["hub","Hub"],["roster","Roster"],["depth-chart","Depth Chart"],["finances","Cap / Contracts"]]
    .map(([tab, label]) => `<button class="tab-btn${currentTab === tab ? " active" : ""}" style="flex:1 1 0;min-width:0"
      data-tab="${tab}" onclick="switchTab('${tab}')">${label}</button>`).join("") +
    `<button class="tab-btn" style="flex:1 1 0;min-width:0" ${active > 53 && ["REGULAR","POSTSEASON"].includes(G.phase) ? "disabled" : ""} onclick="quickAdvance()">Advance Week</button>`;
}

function navigateMenu(target) {
  const menu = document.getElementById("navigationMenu");
  if (menu) {
    menu.open = false;
    const summary = menu.querySelector && menu.querySelector("summary");
    if (summary) summary.focus();
  }
  if (target === "settings") return openLeagueSettings();
  if (target === "handbook") return openHandbook();
  if (target === "patch") return openPatchNotes();
  switchTab(target);
}

function quickAdvance() {
  if (G.phase === "REGULAR" || G.phase === "POSTSEASON") return requestAdvanceWeek();
  switchTab("hub");
}

function switchTab(tab) {
  currentTab = tab;
  document.querySelectorAll(".tab-btn").forEach(b => b.classList.toggle("active", b.dataset.tab === tab));
  render();
}

function jumpToPlayer(teamId, playerId) {
  if (teamId !== G.userTeamId) {
    const t = G.teams[teamId];
    const p = t.roster.find(x => x.id === playerId);
    if (p) openModal(`<h3>${p.name} (${t.name})</h3><p>${p.pos} • Age ${p.age} • OVR ${displayedOvr(p)}</p><p>Season Penalties: <b>${p.stats.penalties}</b> (${p.stats.penYds} yds)</p><button onclick="closeModal()">Close</button>`);
    return;
  }
  rosterFilter = "ALL";
  switchTab("roster");
  setTimeout(() => {
    const el = document.getElementById("row_" + playerId);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.classList.add("highlight-flash");
    }
  }, 80);
}

function renderHeader() {
  const t = G.teams[G.userTeamId];
  const capSpace = G.phase === "CONTRACT_DECISIONS"
    ? getProjectedTeamCapSpace(t)
    : getTeamCapInfo(t).space;
  const playoffRounds = ["Wild Card", "Divisional", "Conference Championship", "League Championship"];
  const offseasonLabels = {
    RESIGNING: "February — Re-signing Window",
    FREE_AGENCY: "March — Free Agency",
    DRAFT: "April — League Draft",
    POST_DRAFT: "Post-Draft — Camp Roster",
    FINAL_ROSTER: "Summer — Final Roster Period"
  };
  const seasonStatus = G.phase === "REGULAR" ? `Week ${G.week}` :
    G.phase === "POSTSEASON" ? playoffRounds[G.playoffs.currentRound] :
    G.phase === "CONTRACT_DECISIONS" ? offseasonLabels.RESIGNING :
    offseasonLabels[G.offseasonStage] || "Offseason";
  const seasonYear = G.phase === "CONTRACT_DECISIONS" || G.phase === "OFFSEASON" ? G.year + 1 : G.year;
  document.getElementById("hdrTeamName").textContent = `${t.city} ${t.name} (${t.wins}-${t.losses})`;
  document.getElementById("hdrMeta").textContent = `${seasonYear} • ${seasonStatus} • Cash ${fmtM(t.cash)}`;
  document.getElementById("headerVersion").textContent = APP_VERSION;
  const capEl = document.getElementById("hdrCapSpace");
  capEl.textContent = fmtM(capSpace);
  capEl.className = "cap-val " + (capSpace < 0 ? "cap-neg" : "");
}

function render() {
  const main = document.getElementById("appMain");
  const header = document.getElementById("appHeader");
  const nav = document.getElementById("appNav");
  if (!G) {
    header.style.display = "none";
    nav.style.display = "none";
    main.innerHTML = `<div class="card">Loading franchise saves…</div>`;
    return getSaveSlots().then(slots => {
      if (!G) main.innerHTML = viewTitleScreen(slots);
    });
  }
  if (typeof header.insertAdjacentHTML === "function" && !document.getElementById("navigationMenu")) {
    header.insertAdjacentHTML("afterbegin", navigationMenuHtml());
  }
  nav.innerHTML = quickNavigationHtml();
  document.querySelectorAll(".tab-btn").forEach(button => {
    button.classList.toggle("active", button.dataset.tab === currentTab);
    if (button.dataset.tab === "free-agents") {
      button.innerHTML = G.phase === "CONTRACT_DECISIONS"
        ? "<span>📝</span>Contracts"
        : "<span>🤝</span>Free Agents";
    }
  });
  header.style.display = "";
  nav.style.display = "";
  renderHeader();
  if (currentTab === "hub") main.innerHTML = viewHub();
  else if (currentTab === "roster") main.innerHTML = viewRoster();
  else if (currentTab === "free-agents") main.innerHTML = viewFreeAgents();
  else if (currentTab === "finances") main.innerHTML = viewFinances();
  else if (currentTab === "staff") main.innerHTML = viewStaffFacilities();
  else if (currentTab === "draft") main.innerHTML = viewDraft();
  else if (currentTab === "compensatory") main.innerHTML = viewCompensatoryTracker();
  else if (currentTab === "league") main.innerHTML = viewLeague();
  else if (currentTab === "almanac") main.innerHTML = viewAlmanac();
  else if (currentTab === "depth-chart") main.innerHTML = viewDepthChart();
  else if (currentTab === "trade") main.innerHTML = viewTradeHub();
  else if (currentTab === "stats") main.innerHTML = viewStats();
  else if (currentTab === "gm") main.innerHTML = viewGmOffice();
}

function viewTitleScreen(slots) {
  const emptySlots = slots.filter(slot => !slot.game);
  if (emptySlots.length && !emptySlots.some(slot => slot.id === newSaveSlotId)) newSaveSlotId = emptySlots[0].id;
  const saveCards = slots.map(slot => {
    if (!slot.game) {
      return `<div class="save-slot"><div><b>Save Slot ${slot.id}</b><div class="sub-meta">Empty</div></div><span class="badge">Available</span></div>`;
    }
    const game = slot.game;
    const team = game.teams[game.userTeamId];
    const offseasonLabels = {
      RESIGNING: "February — Re-signing",
      FREE_AGENCY: "March — Free Agency",
      DRAFT: "April — Draft",
      POST_DRAFT: "Post-Draft — Camp Roster",
      FINAL_ROSTER: "Summer — Final Roster"
    };
    const status = game.phase === "REGULAR" ? `Week ${game.week}` :
      game.phase === "POSTSEASON" ? ["Wild Card", "Divisional", "Conference Championship", "League Championship"][game.playoffs.currentRound] :
      game.phase === "CONTRACT_DECISIONS" ? offseasonLabels.RESIGNING :
      offseasonLabels[game.offseasonStage] || "Offseason";
    const seasonYear = game.phase === "CONTRACT_DECISIONS" || game.phase === "OFFSEASON" ? game.year + 1 : game.year;
    return `
      <div class="save-slot">
        <div>
          <b>Save Slot ${slot.id} — ${team.city} ${team.name}</b>
          <div class="sub-meta">${seasonYear} • ${status} • ${team.wins}-${team.losses}</div>
        </div>
        <div class="save-slot-actions">
          <button class="sm success" onclick="loadSaveSlot(${slot.id})">Load</button>
          <button class="sm danger" onclick="deleteSaveSlot(${slot.id})">Delete</button>
        </div>
      </div>`;
  }).join("");
  return `
    <div class="title-screen">
      <section class="title-hero">
        <div class="title-mark">🏈</div>
        <div class="title-kicker">Front Office • Franchise Mode</div>
        <h1>${escapeGmText(APP_NAME)}</h1>
        <p>Build your franchise. Draft your future. Chase the championship.</p>
        <div class="title-release-actions">
          <button class="version-pill" onclick="openPatchNotes()" aria-label="Open patch notes">${escapeGmText(APP_VERSION)}</button>
          <button class="secondary sm" onclick="openHandbook()">New GM Guide / Rules</button>
        </div>
      </section>
      <section class="card">
        <div class="card-header"><span>Start a New Franchise</span><span class="badge">${emptySlots.length}/${MAX_SAVE_SLOTS} slots free</span></div>
        ${emptySlots.length ? `
          <label class="sub-meta" for="newGameTeam">Choose your team</label>
          <select id="newGameTeam" style="margin:5px 0 10px" onchange="newGameTeamId=Number(this.value)">
            ${TEAMS_DATA.map((team, index) => `<option value="${index}" ${index === newGameTeamId ? "selected" : ""}>${team.city} ${team.name}</option>`).join("")}
          </select>
          <label class="sub-meta" for="newSaveSlot">Choose an empty save slot</label>
          <select id="newSaveSlot" style="margin:5px 0 10px" onchange="newSaveSlotId=Number(this.value)">
            ${emptySlots.map(slot => `<option value="${slot.id}" ${slot.id === newSaveSlotId ? "selected" : ""}>Save Slot ${slot.id}</option>`).join("")}
          </select>
          <h3>Create your GM</h3>
          <label for="gmName">Name</label><input id="gmName" value="Alden Vale" maxlength="60">
          <label for="gmAge">Age</label><input id="gmAge" type="number" min="18" max="74" value="40">
          <label for="gmHeight">Height (inches)</label><input id="gmHeight" type="number" min="48" max="96" value="72">
          <label for="gmWeight">Weight (lb)</label><input id="gmWeight" type="number" min="80" max="500" value="200">
          <label for="gmHometown">Hometown</label><input id="gmHometown" value="Alder Bay" maxlength="60">
          <label for="gmBackground">Background</label><select id="gmBackground">
            ${Object.keys(GM_SKILL_TREE).map(branch => `<option value="${branch}">${branch}</option>`).join("")}
          </select>
          <label for="gmPosition">Former position (Former Player)</label><input id="gmPosition" value="QB" maxlength="20">
          <div id="newDifficultyControls" class="card">${difficultyControls(newGameSettings, "new")}</div>
          <button class="success" style="width:100%" onclick="startNewGameInSlot(newSaveSlotId,newGameTeamId)">Create Franchise</button>
        ` : `<p style="color:var(--muted)">All save slots are full. Delete a save to create another franchise.</p>`}
      </section>
      <section class="card">
        <div class="card-header"><span>Your Franchises</span><span class="badge">${MAX_SAVE_SLOTS} Save Slots</span></div>
        ${saveCards}
      </section>
    </div>
  `;
}

async function startNewGameInSlot(slotId, teamId) {
  const slot = (await getSaveSlots()).find(savedSlot => savedSlot.id === slotId);
  if (!slot || slot.game) { alert("Choose an empty save slot."); return; }
  const field = (id, fallback) => {
    const element = document.getElementById(id);
    return element && element.value !== undefined ? element.value : fallback;
  };
  const details = {
    name:field("gmName", "Alden Vale").trim(), age:Number(field("gmAge", 40)),
    height:Number(field("gmHeight", 72)), weight:Number(field("gmWeight", 200)),
    hometown:field("gmHometown", "Alder Bay").trim(), background:field("gmBackground", "FormerPlayer"),
    formerPosition:field("gmPosition", "QB").trim()
  };
  if (!details.name || details.name.length > 60 || !details.hometown || details.hometown.length > 60 ||
      !Number.isInteger(details.age) || details.age < 18 || details.age > 74 ||
      !Number.isInteger(details.height) || details.height < 48 || details.height > 96 ||
      !Number.isInteger(details.weight) || details.weight < 80 || details.weight > 500 ||
      !Object.prototype.hasOwnProperty.call(GM_SKILL_TREE, details.background) ||
      (details.background === "FormerPlayer" && (!details.formerPosition || details.formerPosition.length > 20))) {
    alert("Enter a valid GM profile before creating the franchise."); return;
  }
  activeSaveSlotId = slotId;
  await initNewLeague(teamId, newGameSettings);
  G.gmProfile = createGmProfile({ ...details, teamId });
  await saveGame();
  currentTab = "hub";
  render();
}

async function loadSaveSlot(slotId) {
  const slot = (await getSaveSlots()).find(savedSlot => savedSlot.id === slotId);
  if (!slot || !slot.game) return;
  if (slot.game.schemaVersion !== SCHEMA_VERSION) {
    await deleteSaveSlotData(slotId);
    return;
  }
  activeSaveSlotId = slotId;
  G = slot.game;
  ensureSettingsDefaults(G);
  ensureHistoricalSeeds(G);
  G.teams.forEach(ensureTeamGameplayState);
  seedOpeningCashObligations(G);
  ensureGmCareer();
  const needsStaffMarket = !Array.isArray(G.staffCandidates) || !Number.isInteger(G.staffMarketYear);
  ensureFrontOffice();
  if (needsStaffMarket) generateStaffMarket();
  if (!Array.isArray(G.champions)) G.champions = [];
  if (!Array.isArray(G.freeAgents)) G.freeAgents = [];
  ensureInitialFreeAgents(G);
  if (!Array.isArray(G.pendingContractDecisions)) G.pendingContractDecisions = [];
  if (typeof G.playoffs === "undefined") G.playoffs = null;
  if (!G.offseasonStage && G.phase === "CONTRACT_DECISIONS") {
    G.offseasonStage = "RESIGNING";
    G.draftClass = genDraftClass(G.year + 1);
    initializeScoutingReports();
    G.draftPickIdx = 0;
  } else if (!G.offseasonStage && G.phase === "OFFSEASON") {
    G.offseasonStage = "DRAFT";
  }
  if (!Array.isArray(G.draftClass) ||
      (!G.draftClass.length &&
        (G.phase === "CONTRACT_DECISIONS" || (G.phase === "OFFSEASON" && ["FREE_AGENCY", "DRAFT"].includes(G.offseasonStage)))) ||
      (G.draftClass.length && G.draftClass.some(prospect =>
        !prospect.combine || !Number.isFinite(prospect.combine.grade) ||
        !Number.isFinite(prospect.combine.forty) || !Number.isFinite(prospect.draftGrade) ||
        typeof prospect.draftable !== "boolean"))) {
    G.draftClass = genDraftClass(G.year + 1);
    initializeScoutingReports();
  }
  if (!Array.isArray(G.draftPicks)) G.draftPicks = [];
  if (!Array.isArray(G.draftHistory)) G.draftHistory = [];
  if (!Array.isArray(G.draftTradeHistory)) G.draftTradeHistory = [];
  if (!Array.isArray(G.draftTradeOffers)) G.draftTradeOffers = [];
  normalizeDraftPickAssets();
  for (let year = G.year + 1; year <= G.year + 3; year++) ensureDraftAssetsForYear(year);
  if (G.phase === "OFFSEASON" && G.offseasonStage === "DRAFT" &&
      (!G.draftPicks.length || G.draftYear !== G.year + 1)) initializeDraftOrder();
  [...G.teams.flatMap(team => team.roster), ...G.freeAgents, ...(G.draftClass || [])].forEach(player => {
    ensurePlayerMedicalState(player);
    ensurePlayerAccolades(player);
    ensureStats(player);
    ensureCareerStats(player);
    if (player.stats.games > 0 && !Array.isArray(player.seasonStatTeams))
      player.seasonStatTeamsIncomplete = true;
  });
  ensureBaselineRatings(G);
  if (!G.scheduleRulesVersion || G.scheduleRulesVersion < SCHEDULE_RULES_VERSION) {
    const hasPlayedGames = G.schedule.some(week => week.some(game => game.played));
    if (!hasPlayedGames) G.schedule = generateSchedule(G.teams);
    G.scheduleRulesVersion = SCHEDULE_RULES_VERSION;
  }
  ensureScheduleGameDays(G.schedule);
  revealEligibleSleepers(G);
  await saveGame();
  currentTab = "hub";
  render();
  if (G.phase === "OFFSEASON" && G.offseasonStage === "FREE_AGENCY") showNextUserOfferSheet();
}

async function deleteSaveSlot(slotId) {
  const slots = await getSaveSlots();
  const slot = slots.find(savedSlot => savedSlot.id === slotId);
  if (!slot || !slot.game) return;
  const team = slot.game.teams[slot.game.userTeamId];
  openConfirmationModal(
    "Delete franchise save",
    `Delete Save Slot ${slotId} (${team.city} ${team.name})? This cannot be undone.`,
    "Delete Save",
    () => deleteSaveSlotConfirmed(slotId)
  );
}

async function deleteSaveSlotConfirmed(slotId) {
  const slots = await getSaveSlots();
  const slot = slots.find(savedSlot => savedSlot.id === slotId);
  if (!slot || !slot.game) return;
  await deleteSaveSlotData(slotId);
  render();
}

async function returnToTitleScreen() {
  await saveGame();
  activeSaveSlotId = null;
  G = null;
  currentTab = "hub";
  render();
}

function resetCurrentSave() {
  const teamId = G.userTeamId;
  openConfirmationModal(
    "Restart franchise",
    "Start this franchise over? Its current save will be replaced.",
    "Restart Franchise",
    () => restartCurrentSave(teamId)
  );
}

async function restartCurrentSave(teamId) {
  await initNewLeague(teamId);
  currentTab = "hub";
  render();
}

function escapeGmText(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
  })[char]);
}

let handbookSectionIndex = 0;
let releaseModalReturnFocus = null;

function openPatchNotes() {
  releaseModalReturnFocus = document.activeElement;
  openModal(`<h3>Patch Notes</h3>${PATCH_NOTES.map(note =>
    `<section><h4>${escapeGmText(note.version)}</h4><ul>${note.items.map(item =>
      `<li>${escapeGmText(item)}</li>`).join("")}</ul></section>`).join("")}
    <button class="secondary" id="patchNotesClose" onclick="closeModal()">Close</button>`);
  document.getElementById("patchNotesClose").focus();
}

function handbookEntriesHtml(section, query) {
  const keyword = query.trim().toLowerCase();
  const entries = section.entries.filter(entry =>
    `${entry.title} ${entry.text}`.toLowerCase().includes(keyword));
  return entries.length ? entries.map(entry =>
    `<section><h4>${escapeGmText(entry.title)}</h4><p>${escapeGmText(entry.text)}</p></section>`).join("")
    : "<p>No matching entries in this section.</p>";
}

function openHandbook() {
  handbookSectionIndex = 0;
  releaseModalReturnFocus = document.activeElement;
  openModal(`<h3>GM Handbook / FAQ</h3>
    <div class="handbook-tabs" role="group" aria-label="Handbook sections">
      ${GM_HANDBOOK_SECTIONS.map((section, index) =>
        `<button class="sm ${index ? "secondary" : ""}" id="handbookSection${index}" type="button" aria-pressed="${index === 0}" onclick="selectHandbookSection(${index})">${escapeGmText(section.title)}</button>`).join("")}
    </div>
    <label for="handbookFilter">Filter this section by keyword</label>
    <input id="handbookFilter" type="search" oninput="renderHandbookEntries()">
    <div id="handbookEntries" aria-live="polite"></div>
    <button class="secondary" onclick="closeModal()">Close</button>`);
  renderHandbookEntries();
  document.getElementById("handbookSection0").focus();
}

function selectHandbookSection(index) {
  handbookSectionIndex = index;
  document.querySelectorAll(".handbook-tabs button").forEach((button, buttonIndex) => {
    button.setAttribute("aria-pressed", String(buttonIndex === index));
    button.classList.toggle("secondary", buttonIndex !== index);
  });
  renderHandbookEntries();
}

function renderHandbookEntries() {
  const filter = document.getElementById("handbookFilter").value;
  document.getElementById("handbookEntries").innerHTML =
    handbookEntriesHtml(GM_HANDBOOK_SECTIONS[handbookSectionIndex], filter);
}

function viewAlmanac() {
  const history = ensureLeagueHistory();
  const seasons = history.seasons.slice().sort((a, b) => b.year - a.year);
  const navigation = `<div class="card"><div class="grid-3">
    ${[["TIMELINE","Champions & Timeline"],["AWARDS","Awards & Honors"],["HOF","Hall of Fame"],["RECORDS","Record Book"]]
      .map(([key, label]) => `<button class="${almanacView === key ? "" : "secondary"}" onclick="almanacView='${key}';render()">${label}</button>`).join("")}
    </div></div>`;
  const person = fact => fact ? `${escapeGmText(fact.name)}${fact.pos ? ` (${escapeGmText(fact.pos)})` : ""} - ${escapeGmText(fact.teamName || "")}` : "Not awarded";
  if (almanacView === "AWARDS") {
    const completed = seasons.filter(season => season.awardsFinalized || season.awards);
    if (!completed.length) return navigation + `<div class="card">No completed season awards yet.</div>`;
    const season = completed.find(entry => entry.year === almanacYear) || completed[0];
    const labels = { mvp:"League MVP", opoy:"Offensive Player of the Year", dpoy:"Defensive Player of the Year",
      oroy:"Offensive Rookie of the Year", droy:"Defensive Rookie of the Year",
      cpoy:"Comeback Player of the Year", coty:"Coach of the Year" };
    const roster = (title, list) => `<div class="card"><div class="card-header">${title}</div>${
      (list || []).map(fact => `<div class="row"><span>${person(fact)}</span>${fact.championshipFinalist ? "<span>Championship finalist</span>" : ""}</div>`).join("") || "No selections."}</div>`;
    return navigation + `<div class="card"><label>Season <select onchange="almanacYear=Number(this.value);render()">${
      completed.map(entry => `<option value="${Number(entry.year)}" ${entry === season ? "selected" : ""}>${escapeGmText(entry.year)}</option>`).join("")
      }</select></label>${Object.entries(labels).map(([key, label]) =>
      `<div class="row"><span>${label}</span><b>${person((season.awards || {})[key])}</b></div>`).join("")}</div>` +
      roster("First All-League", (season.allLeague || {}).first) +
      roster("Second All-League", (season.allLeague || {}).second) +
      roster("Federal All-Stars", (season.allStars || {}).Federal) +
      roster("Continental All-Stars", (season.allStars || {}).Continental);
  }
  if (almanacView === "HOF") {
    return navigation + (history.hallOfFame.slice().sort((a, b) => b.inductionYear - a.inductionYear)
      .map(entry => {
        const stats = entry.careerStats || {};
        const trophies = Object.values(entry.accolades || {}).reduce((sum, value) => sum + (Number.isFinite(value) ? value : 0), 0);
        const statText = Object.entries(ALMANAC_RECORD_STATS).filter(([, key]) => stats[key])
          .map(([label, key]) => `${label}: ${escapeGmText(stats[key])}`).join(" | ");
        return `<div class="card"><div class="card-header"><b>${escapeGmText(entry.name)} (${escapeGmText(entry.pos)})</b>
          ${entry.isHistoricalSeed ? `<span class="badge">Charter HOF</span>` : `<span>${entry.firstBallot ? "First ballot" : ""}</span>`}</div>
          <p>${escapeGmText(entry.primaryTeamName)} | Inducted ${escapeGmText(entry.inductionYear)} | Retired ${escapeGmText(entry.retirementYear)}</p>
          <p>${trophies} honors | Score ${escapeGmText(entry.hofScore)}</p><p>${statText || "No recorded career totals."}</p></div>`;
      }).join("") || `<div class="card">No Hall of Fame inductees yet.</div>`);
  }
  if (almanacView === "RECORDS") {
    return navigation + ["singleSeason", "career"].map(scope => `<div class="card"><div class="card-header">${
      scope === "career" ? "Career" : "Single-season"} Records</div>${Object.keys(ALMANAC_RECORD_STATS).concat(["Head Coach Wins", "Head Coach Championships"])
      .map(category => {
        const record = history.records[scope][category];
        return `<div class="row"><span>${category}</span><b>${record ?
          `${escapeGmText(record.value)} - ${escapeGmText(record.name)}, ${escapeGmText(record.teamName)} (${escapeGmText(record.year)})${record.isHistoricalSeed ? ' <span class="badge">Pre-Era Record</span>' : ""}` : "Not recorded"}</b></div>`;
      }).join("")}</div>`).join("");
  }
  const champions = seasons.filter(season => season.championshipFinalized || season.championName);
  (G.champions || []).forEach(champion => {
    if (champions.some(season => season.year === champion.year)) return;
    const team = G.teams.find(candidate => candidate.id === champion.teamId);
    champions.push({ year:champion.year, championName:almanacTeamName(team) });
  });
  champions.sort((a, b) => b.year - a.year);
  return navigation + (champions.map(season => `<div class="card">
    <div class="card-header"><b>${escapeGmText(season.year)} - ${escapeGmText(season.championName)}</b></div>
    <p>${season.runnerUpName && season.score ?
      `Defeated ${escapeGmText(season.runnerUpName)} ${escapeGmText(season.score.champion)}-${escapeGmText(season.score.runnerUp)}` :
      "Score and runner-up not recorded."}</p>
    ${(season.playoffResults || []).map(game => `<div class="row"><span>${escapeGmText(game.round)}</span><span>${escapeGmText(game.homeName)} ${escapeGmText(game.homeScore)} - ${escapeGmText(game.awayScore)} ${escapeGmText(game.awayName)}</span></div>`).join("")}
    </div>`).join("") || `<div class="card">No championships recorded yet.</div>`);
}

function formatGmMoney(amount) {
  return `$${amount.toFixed(2)}M`;
}

function viewGmOffice() {
  const gm = G.gmProfile;
  const contract = gm.contract;
  const offer = gm.jobOffer;
  const branches = Object.entries(GM_SKILL_TREE).map(([branch, skills]) => `
    <div class="card"><h3>${branch}${branch === gm.background ? " (Primary)" : ""}</h3>
      ${skills.map((skill, index) => {
        const owned = gm.unlockedSkills.includes(skill.key);
        const cross = branch !== gm.background;
        const locked = cross && index >= 3;
        const cost = cross && !locked ? ` + ${formatGmMoney(GM_CROSS_SKILL_COSTS[index])}` : "";
        return `<div class="row"><span>Tier ${index + 1}: ${skill.modifier} +${skill.amount}</span>
          ${owned ? "<b>Unlocked</b>" : locked ? "<span>Primary only</span>" :
            `<button class="sm" onclick="buyGmSkill('${skill.key}')">1 point${cost}</button>`}</div>`;
      }).join("")}</div>`).join("");
  const protege = gm.protege
    ? `<p>${escapeGmText(gm.protege.name)}, age ${gm.protege.age}, ${escapeGmText(gm.protege.background)} • ${gm.protege.mentorshipYears} mentorship years</p>`
    : gm.age >= 65 ? `<label for="protegeName">Name</label><input id="protegeName" maxlength="60">
      <label for="protegeAge">Age</label><input id="protegeAge" type="number" min="18" max="${gm.age - 1}" value="35">
      <label for="protegeBackground">Background</label><select id="protegeBackground">${Object.keys(GM_SKILL_TREE).map(branch =>
        `<option value="${branch}">${branch}</option>`).join("")}</select>
      <button onclick="createProtegeFromOffice()">Hire Protégé</button>` : "<p>Mentorship unlocks at age 65.</p>";
  const succession = gm.protege && gm.age >= 68 && G.phase === "OFFSEASON"
    ? `<p>Select up to two unlocked skills to inherit. Effect strength is mentorship years / 5, up to 100%.</p>
      ${gm.unlockedSkills.map(key => `<label class="legacy-option"><input type="checkbox" class="legacy-choice" value="${escapeGmText(key)}"> ${escapeGmText(key)}</label>`).join("")}
      <button onclick="retireFromOffice()">Retire and promote Protégé</button>` : "";
  const offers = offer ? `<div class="card"><h3>${offer.type === "extension" ? "Contract extension" : "New-team offers"}</h3>
    <p>${fmtM(offer.contract.annualSalary)} per year for ${offer.contract.yearsRemaining} years; playoff ${fmtM(offer.contract.playoffBonus)}, championship ${fmtM(offer.contract.champBonus)}.</p>
    ${offer.teamIds.map(id => `<button onclick="chooseGmJob(${id})">${escapeGmText(G.teams[id].city)} ${escapeGmText(G.teams[id].name)}</button>`).join("")}</div>` : "";
  const lineage = G.gmLineage.map(old => `<div class="row"><b>Generation ${old.generation}: ${escapeGmText(old.name)}</b>
    <span>${old.careerStats.wins}-${old.careerStats.losses}, ${old.careerStats.playoffWins} playoff wins, ${old.careerStats.championships} titles, ${old.careerStats.seasons} seasons</span></div>`).join("");
  const ledger = gm.personalLedger.slice().reverse().map(entry => entry.skill
    ? `<div class="row"><span>${entry.year}: ${escapeGmText(entry.skill)}</span><b>-${formatGmMoney(entry.expense)}</b></div>`
    : `<div class="row"><span>${entry.year}: salary ${formatGmMoney(entry.salary)}, overhead ${formatGmMoney(entry.overhead)}, bonuses ${formatGmMoney(entry.bonus)}</span><b>+${formatGmMoney(entry.net)}</b></div>`).join("");
  const team = G.teams[G.userTeamId];
  return `<div class="card"><h2>GM Office: ${escapeGmText(gm.name)}</h2>
    <p>Generation ${gm.generation} • Age ${gm.age} • ${escapeGmText(gm.background)} • ${escapeGmText(gm.hometown)}</p>
    <p>Height ${gm.height} in • Weight ${gm.weight} lb${gm.formerPosition ? ` • Former position ${escapeGmText(gm.formerPosition)}` : ""}</p>
    <p>Career: ${gm.careerStats.wins}-${gm.careerStats.losses}, ${gm.careerStats.playoffWins} playoff wins, ${gm.careerStats.championships} championships, ${gm.careerStats.seasons} seasons</p>
    <p>Personal net worth: <b>${formatGmMoney(gm.personalNetWorth)}</b> (separate from franchise cash and player cap)</p>
    <p>Contract: ${fmtM(contract.annualSalary)}/year, ${contract.yearsRemaining} years remaining; playoff ${fmtM(contract.playoffBonus)}, championship ${fmtM(contract.champBonus)}. Salary overhead: ${GM_PERSONAL_OVERHEAD_RATE * 100}%.</p>
    <p>Level ${gm.gmLevel} • XP ${gm.gmXp}/${gm.gmLevel * 100} • ${gm.skillPoints} skill points • Owner approval ${team.owner.approval}/100</p>
    <p>Roster morale ${Math.round(team.gmRosterMorale === undefined ? 50 : team.gmRosterMorale)}/100 • Fatigue ${(team.gmRosterFatigue || 0).toFixed(1)}/10</p>
    <p>Owner mandate: ${escapeGmText(team.owner.mandate)}. Earn XP from wins, draft hits (75+ OVR), and meeting your mandate.</p>
    <p>Legacy perks: ${gm.legacyPerks.length ? gm.legacyPerks.map(key => `${escapeGmText(key)} (${Math.round((gm.legacyStrength[key] || 0) * 100)}%)`).join(", ") : "None"}</p></div>
    ${offers}<div class="card"><h2>Personal ledger</h2>${ledger || "<p>No transactions yet.</p>"}</div><h2>Skill Tree</h2>${branches}
    <div class="card"><h2>Protégé &amp; Succession</h2>${protege}${succession}
      <p>Retirement is available after the season from age 68; succession is automatic at age 75.</p></div>
    <div class="card"><h2>Dynasty Lineage</h2>${lineage || "<p>No retired GMs yet.</p>"}</div>`;
}

function buyGmSkill(key) {
  if (!unlockGmSkill(key)) { alert("Unlock previous tiers and ensure you have enough points and personal funds."); return; }
  saveGame(); render();
}

function createProtegeFromOffice() {
  const details = { name:document.getElementById("protegeName").value,
    age:Number(document.getElementById("protegeAge").value),
    background:document.getElementById("protegeBackground").value };
  if (!hireGmProtege(details)) { alert("Enter a valid protégé name, age, and background."); return; }
  saveGame(); render();
}

function retireFromOffice() {
  const choices = Array.from(document.querySelectorAll(".legacy-choice:checked")).map(input => input.value);
  if (!retireGm(choices)) { alert("Choose at most two unlocked skills and retire during the offseason."); return; }
  saveGame(); render();
}

function chooseGmJob(teamId) {
  if (!acceptGmJobOffer(teamId)) { alert("This GM offer is no longer available."); return; }
  saveGame(); render();
}

function injuredStarterAlert(team) {
  ensureTeamGameplayState(team);
  const offense = getOffensePackageProfile(team);
  const defense = getDefenseFrontProfile(team);
  const slots = { QB:1, RB:offense.rb, WR:offense.wr, TE:offense.te, OL:offense.ol,
    DL:defense.dl, LB:defense.lb, CB:defense.cb, S:defense.s };
  const injured = Object.entries(slots).flatMap(([position, count]) =>
    team.depthChart[position].slice(0, count).map(id => team.roster.find(player => player.id === id)))
    .filter(player => player && (player.onIR || (player.injury &&
      (player.injury.weeksRemaining > 0 || player.injury.seasonEndingYear === G.year))));
  return injured.length ? `<div class="sub-meta" style="color:var(--red);margin:8px 0">Injured starters: ${
    injured.map(player => `${player.pos} ${escapeGmText(player.name)}`).join(", ")}</div>` : "";
}

function viewInjuryReport(team) {
  ensureTeamGameplayState(team);
  const players = team.roster.filter(player => player.onIR || (player.injury &&
    (player.injury.weeksRemaining > 0 || player.injury.seasonEndingYear === G.year)));
  return `<div class="card">
    <div class="card-header"><span>Injury Report — ${escapeGmText(team.city)} ${escapeGmText(team.name)}</span>
      <span class="badge">IR returns ${Math.max(0, 8 - team.irActivationsUsed)} / 8</span></div>
    ${players.length ? players.map(player => {
      const injury = player.injury;
      const details = injury ? `${escapeGmText(injury.type)} • ${escapeGmText(injury.bodyArea)} • ${injury.weeksRemaining} week(s) • ${injury.playingThrough ? "Playing Through" : "Out"}` : "IR";
      const control = team.id !== G.userTeamId ? "" : player.onIR
        ? `<button class="sm secondary" ${canActivatePlayerFromIR(team, player) ? "" : "disabled"} onclick="changePlayerIR('${player.id}', false)">Activate from IR</button>`
        : injury && injury.weeksRemaining >= 4
          ? `<button class="sm secondary" onclick="changePlayerIR('${player.id}', true)">Place on IR</button>` : "";
      return `<div class="row"><span><b>${player.pos} ${escapeGmText(player.name)}</b> ${player.onIR ? `<span class="badge">IR ${player.irWeeksElapsed} weeks</span>` : ""}<br><span class="sub-meta">${details}</span></span>${control}</div>`;
    }).join("") : `<div class="sub-meta">No current injuries.</div>`}
  </div>`;
}

function changePlayerIR(playerId, place) {
  const team = G.teams[G.userTeamId];
  const player = team.roster.find(candidate => candidate.id === playerId);
  const success = place ? placePlayerOnIR(team, player) : activatePlayerFromIR(team, player);
  if (!success) {
    alert(place ? "IR requires an active player with at least four weeks remaining." :
      "Activation requires four weeks on IR, recovery, an available return and an open active roster spot.");
    return;
  }
  saveGame(); render();
}

function viewOverRosterBanner(team) {
  const active = team.roster.filter(player => player.squad === "ACTIVE").length;
  return active > 53 ? `<div class="card"><b>Over 53 active players: ${active}/53</b>
    <p>Release or demote players before advancing the week.</p></div>` : "";
}

function viewHub() {
  const t = G.teams[G.userTeamId];
  const ratings = getTeamUnitRatings(t);
  const activeCount = t.roster.filter(p => p.squad === "ACTIVE").length;
  const psCount = t.roster.filter(p => p.squad === "PS").length;
  const rookieCount = t.roster.filter(p => p.squad === "ROOKIE").length;

  let nextMatchHtml = "";
  if (G.phase === "REGULAR") {
    const g = G.schedule[G.week - 1].find(x => x.homeId === G.userTeamId || x.awayId === G.userTeamId);
    if (!g) {
      nextMatchHtml = `
        <div class="card">
          <div class="card-header"><span>Week ${G.week}</span><span class="badge ps">Bye Week</span></div>
          <button style="width:100%" onclick="requestAdvanceWeek()">Simulate Week ${G.week}</button>
        </div>`;
    } else {
      const opp = G.teams[g.homeId === G.userTeamId ? g.awayId : g.homeId];
      const loc = g.homeId === G.userTeamId ? "vs" : "@";
      nextMatchHtml = `
        <div class="card">
          <div class="card-header"><span>Week ${G.week} Matchup</span><span class="badge">${loc} ${opp.city} ${opp.name} (${opp.wins}-${opp.losses})</span></div>
          ${injuredStarterAlert(t)}
          <button style="width:100%" onclick="requestAdvanceWeek()">Simulate Week ${G.week}</button>
        </div>`;
    }
  } else if (G.phase === "POSTSEASON" && G.playoffs) {
    const roundLabels = ["Wild Card", "Divisional", "Conference Championship", "League Championship"];
    const round = G.playoffs.rounds[G.playoffs.currentRound];
    const game = round.find(x => x.homeId === G.userTeamId || x.awayId === G.userTeamId);
    const seed = G.playoffs.seeds[G.teams[G.userTeamId].conf].find(entry => entry.teamId === G.userTeamId);
    const matchup = game
      ? `${game.homeId === G.userTeamId ? "vs" : "@"} ${G.teams[game.homeId === G.userTeamId ? game.awayId : game.homeId].city} ${G.teams[game.homeId === G.userTeamId ? game.awayId : game.homeId].name}`
      : seed && G.playoffs.currentRound === 0 ? `#${seed.seed} seed — first-round bye` : "Your team's playoff run has ended.";
    nextMatchHtml = `
      <div class="card">
        <div class="card-header"><span>${roundLabels[G.playoffs.currentRound]}</span><span class="badge">${matchup}</span></div>
        ${game ? injuredStarterAlert(t) : ""}
        <button style="width:100%" onclick="simWeek()">Simulate ${roundLabels[G.playoffs.currentRound]} Games</button>
      </div>`;
  } else if (G.phase === "CONTRACT_DECISIONS") {
    nextMatchHtml = `
      <div class="card">
        <div class="card-header"><span>February — Re-signing Window</span><span class="badge">${G.pendingContractDecisions.length} undecided</span></div>
        <p style="color:var(--muted);margin-top:0">Negotiate with expiring players, manage your roster, or scout prospects. You can advance at any time; undecided players automatically enter free agency when the new league year opens.</p>
        <button style="width:100%" onclick="switchTab('free-agents')">Review Expiring Players</button>
        <button class="success" style="width:100%;margin-top:8px" onclick="advanceOffseasonStage()">Open Free Agency — March</button>
      </div>`;
  } else if (G.phase === "OFFSEASON" && G.offseasonStage === "FREE_AGENCY") {
    nextMatchHtml = `
      <div class="card">
        <div class="card-header"><span>March — Free Agency</span><span class="badge">${(G.freeAgents || []).length} available</span></div>
        <p style="color:var(--muted);margin-top:0">The new league year is open. Sign free agents, manage the roster, and continue scouting before draft weekend.</p>
        <button class="success" style="width:100%" onclick="advanceOffseasonStage()">Advance to the April Draft</button>
      </div>`;
  } else if (G.phase === "OFFSEASON" && G.offseasonStage === "DRAFT") {
    const currentPick = G.draftPicks[G.draftPickIdx];
    const userPicksRemaining = G.draftPicks
      .slice(G.draftPickIdx)
      .filter(pick => getDraftPickOwner(pick) === G.userTeamId).length;
    const draftComplete = G.draftPickIdx >= G.draftPicks.length;
    nextMatchHtml = `
      <div class="card">
        <div class="card-header"><span>April — League Draft</span><span class="badge">${draftComplete ? "Complete" : `Round ${currentPick.round} • Pick ${currentPick.overall}`}</span></div>
        <p style="color:var(--muted);margin-top:0">${draftComplete
          ? "All seven rounds are complete. Remaining prospects will enter the undrafted free-agent pool."
          : `Your next selection is ${getDraftPickOwner(currentPick) === G.userTeamId
            ? "now" : "after the AI picks"}. ${userPicksRemaining} of your picks remain.`}</p>
        <button style="width:100%" onclick="switchTab('draft')">Open Draft Board</button>
        ${draftComplete ? `<button class="success" style="width:100%;margin-top:8px" onclick="advanceOffseasonStage()">Finish Draft Weekend</button>` : ""}
      </div>`;
  } else if (G.phase === "OFFSEASON" && G.offseasonStage === "POST_DRAFT") {
    const picks = (G.draftHistory || []).filter(pick => pick.year === G.year + 1 && pick.teamId === t.id);
    nextMatchHtml = `
      <div class="card">
        <div class="card-header"><span>Post-Draft Recap &amp; Camp Roster</span><span class="badge">${getRosterSlotCount(t)}/90</span></div>
        <p>Your draft picks:</p>
        ${picks.length ? picks.map(pick => `<div class="row"><span>Round ${pick.round}, pick ${pick.pick}</span><b>${escapeGmText(pick.pos)} ${escapeGmText(pick.playerName)}</b></div>`).join("") : `<p class="sub-meta">No selections this year.</p>`}
        <label>Camp intensity <select onchange="setCampIntensity(this.value)">
          <option value="normal" ${t.campIntensity === "normal" ? "selected" : ""}>Normal</option>
          <option value="high" ${t.campIntensity === "high" ? "selected" : ""}>High</option>
        </select></label>
        <button class="success" style="width:100%" onclick="runSummerCamp()">Start Summer Camp</button>
      </div>`;
  } else {
    nextMatchHtml = `
      <div class="card">
        <div class="card-header"><span>Summer — Final Roster Period</span><span class="badge">${G.year + 1} Prep</span></div>
        <p style="color:var(--muted);margin-top:0">Make final roster and free-agent moves, review finances, and prepare for the regular season. Your active roster must be at 53 players before Week 1.</p>
        ${t.campWearYear === G.year + 1 ? `<p class="sub-meta">Summer camp is complete.</p>` : `<label>Camp intensity <select onchange="setCampIntensity(this.value)">
          <option value="normal" ${t.campIntensity === "normal" ? "selected" : ""}>Normal</option>
          <option value="high" ${t.campIntensity === "high" ? "selected" : ""}>High</option>
        </select></label>`}
        <button class="secondary" style="width:100%" onclick="autoCutUserRoster()">Auto-Cut to 53</button>
        <button style="width:100%" onclick="startNextRegularSeason()">Advance to ${G.year + 1} Week 1</button>
      </div>`;
  }

  const logsHtml = G.lastWeekLogs.length ? G.lastWeekLogs.map(l => {
    if (l.type === "PENALTY") {
      return `<div class="log-item log-pen">🚩 ${l.text}<span class="pen-link" onclick="jumpToPlayer(${l.teamId}, '${l.playerId}')">${l.playerName}</span></div>`;
    }
    return `<div class="log-item">${l.text}</div>`;
  }).join("") : `<div style="color:var(--muted);font-size:12px">Simulate a week to view drive results and live penalty offenders.</div>`;

  return `
    ${viewOverRosterBanner(t)}
    ${G.phase === "REGULAR" && G.week === 9 && isTradeWindowOpen()
      ? `<div class="card"><b>Week 9 Trade Deadline</b><p>Trades lock after this week.</p><button class="secondary" onclick="switchTab('trade')">Open Trade Hub</button></div>` : ""}
    ${isLateSeasonYouthRotationActive(t) ? `<div class="card"><span class="badge rookie">${lateSeasonRotationLabel(t)}</span></div>` : ""}
    ${nextMatchHtml}
    ${G.progressionReport ? `<div class="card"><button class="secondary" style="width:100%" onclick="openProgressionReport()">Offseason Progression &amp; Retirement Report</button></div>` : ""}
    <div class="card"><button class="secondary" style="width:100%" onclick="returnToTitleScreen()">Save & Return to Title Screen</button></div>
    <div class="card">
      <div class="card-header"><span>Team Snapshot</span><span>${getRosterLimit() === 90 ? `Camp roster: ${getRosterSlotCount(t)}/90` : `Active: ${activeCount}/53`} • PS: ${psCount}/16${rookieCount ? ` • Rookies: ${rookieCount}` : ""}</span></div>
      <div class="grid-3">
        <div class="stat-box"><div class="stat-lbl">Offense</div><div class="stat-num">${ratings.off}</div></div>
        <div class="stat-box"><div class="stat-lbl">Defense</div><div class="stat-num">${ratings.def}</div></div>
        <div class="stat-box"><div class="stat-lbl">Stadium</div><div class="stat-num">Tier ${t.stadium.tier}</div></div>
      </div>
    </div>
    <div class="card">
      <div class="card-header"><span>Last Game Play-by-Play & Penalties</span></div>
      ${logsHtml}
    </div>
    <div class="card">
      <div class="card-header"><span>League Wire</span></div>
      ${G.news.slice(0,4).map(n => `<div class="row" style="font-size:12px">${escapeGmText(n)}</div>`).join("")}
    </div>
  `;
}

function requestAdvanceWeek() {
  const active = G.teams[G.userTeamId].roster.filter(player => player.squad === "ACTIVE").length;
  if (active > 53) { alert(`Active roster is ${active}/53. Cut or demote players first.`); return false; }
  if (G.phase === "REGULAR" && G.week === 9 && isTradeWindowOpen()) {
    openModal(`<h3>Week 9 Trade Deadline</h3>
      <p>Week 9 Trade Deadline: All trades lock once you advance past this week. Open Trade Hub or Advance Week anyway?</p>
      <button class="secondary" onclick="closeModal();switchTab('trade')">Open Trade Hub</button>
      <button class="success" onclick="confirmDeadlineAdvance()">Confirm &amp; Advance</button>`);
    return false;
  }
  simWeek();
  return true;
}

function confirmDeadlineAdvance() {
  if (G.phase !== "REGULAR" || G.week !== 9 || !isTradeWindowOpen()) return false;
  closeModal();
  simWeek();
  return true;
}

function autoCutUserRoster() {
  if (G.phase !== "OFFSEASON" || G.offseasonStage !== "FINAL_ROSTER") return false;
  const result = autoCutTo53(G, G.userTeamId);
  const names = entries => entries.length ? entries.map(entry =>
    `${escapeGmText(entry.name)} (${escapeGmText(G.teams[entry.teamId].city)})`).join(", ") : "None";
  saveGame(); render();
  openModal(`<h3>Roster Cutdown</h3>
    <p>Cuts: ${names(result.cuts)}</p>
    <p>Waiver claims: ${names(result.claimed)}</p>
    <p>Practice squad additions: ${names(result.practiceSquad)}</p>
    <button class="secondary" onclick="closeModal()">Close</button>`);
  return true;
}

function setCampIntensity(value) {
  if (!["normal", "high"].includes(value)) throw new Error("Invalid camp intensity.");
  G.teams[G.userTeamId].campIntensity = value;
  saveGame();
  render();
}

function openProgressionReport(tab = "team") {
  const report = G.progressionReport;
  if (!report) return;
  const entries = tab === "retirements" ? report.retirements :
    tab === "league" ? report.players : report.players.filter(entry => entry.teamId === G.userTeamId);
  const rows = entries.map(entry => {
    const movers = entry.movers.map(item => `${escapeGmText(item.attribute)} ${item.change > 0 ? "+" : ""}${item.change}`).join(", ");
    const notes = visiblePlayerTraits([...entry.tags, ...entry.traitChanges])
      .filter(note => G.settings.revealMotivation ||
        !["Post-Payday Rebound", "Veteran Conditioning Rebound", "Post-Extension Slump",
          "Contract-Year Surge", "Post-Contract Coasting"].includes(note))
      .map(escapeGmText).join(" · ");
    const team = G.teams.find(candidate => candidate.id === entry.teamId);
    const player = team && team.roster.find(candidate => candidate.id === entry.playerId);
    const rating = G.settings.showExactOvr === "all" && (!player || !player.isMaskedSleeper)
      ? `${entry.before} → ${entry.after} (${entry.after - entry.before >= 0 ? "+" : ""}${entry.after - entry.before}) · Effective ${entry.effectiveOvr}`
      : player ? `OVR ${displayedOvr(player)}` : "OVR hidden";
    return `<div class="row"><div><b>${escapeGmText(entry.name)}</b> (${escapeGmText(entry.pos)}${team ? `, ${escapeGmText(team.city)} ${escapeGmText(team.name)}` : ""})<div class="sub-meta">${movers || "No attribute changes"}${notes ? ` · ${notes}` : ""}</div></div><span class="badge">${rating}</span></div>`;
  }).join("");
  openModal(`<h3>${report.year} Offseason Progression &amp; Retirement Report</h3>
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      <button onclick="openProgressionReport('team')">Your Team</button>
      <button onclick="openProgressionReport('league')">League Progression</button>
      <button onclick="openProgressionReport('retirements')">League Retirements</button>
    </div>
    ${rows || "<p>No players to show.</p>"}
    <button class="secondary" onclick="closeModal()">Close</button>`);
}

function viewRoster() {
  const t = G.teams[G.userTeamId];
  let list = [...t.roster];
  if (rosterFilter === "PS") list = list.filter(p => p.squad === "PS");
  else if (rosterFilter === "ROOKIE") list = list.filter(p => p.squad === "ROOKIE");
  else if (rosterFilter !== "ALL") list = list.filter(p => p.squad !== "PS" && p.pos === rosterFilter);

  list.sort((a,b) => {
    if (rosterSort === "ovr") return displayedOvr(b) - displayedOvr(a);
    if (rosterSort === "cap") return getPlayerContractCapHit(b) - getPlayerContractCapHit(a);
    if (rosterSort === "pen") return b.stats.penalties - a.stats.penalties;
    return a.age - b.age;
  });

  const positions = ["ALL","PS","ROOKIE","QB","RB","WR","TE","OL","DL","LB","CB","S","K","P","LS"];
  return `
    ${viewOverRosterBanner(t)}
    ${viewCashFloorTracker(t)}
    ${viewInjuryReport(t)}
    ${G.phase === "OFFSEASON" && G.offseasonStage === "FINAL_ROSTER"
      ? `<div class="card"><button class="secondary" onclick="autoCutUserRoster()">Auto-Cut to 53</button></div>` : ""}
    <div class="card">
      <div class="grid-2" style="margin-bottom:8px">
        <select onchange="rosterFilter=this.value;render()">
          ${positions.map(pos => `<option value="${pos}" ${rosterFilter===pos?"selected":""}>Filter: ${pos === "PS" ? "Practice Squad (16)" : pos === "ROOKIE" ? "Unassigned Rookies" : pos}</option>`).join("")}
        </select>
        <select onchange="rosterSort=this.value;render()">
          <option value="ovr" ${rosterSort==="ovr"?"selected":""}>Sort: Overall</option>
          <option value="cap" ${rosterSort==="cap"?"selected":""}>Sort: Cap Hit</option>
          <option value="pen" ${rosterSort==="pen"?"selected":""}>Sort: Penalties</option>
          <option value="age" ${rosterSort==="age"?"selected":""}>Sort: Age</option>
        </select>
      </div>
      ${list.map(p => {
        const capHit = round1(getPlayerContractCapHit(p));
        return `
          <div class="row" id="row_${p.id}" onclick="openPlayerModal('${p.id}')" style="cursor:pointer">
            <div>
              <div>
                <span class="badge">${p.pos}</span>
                ${p.squad === "PS" ? `<span class="badge ps">PS</span>` : ""}
                ${playerInjuryBadge(p)}
                ${p.squad === "ROOKIE" ? `<span class="badge rookie">ROOKIE</span>` : ""}
                ${visiblePlayerTraits(p.traits).filter(trait => ["Injury Prone", "Ironbody"].includes(trait))
                  .map(trait => `<span class="badge">${trait}</span>`).join("")}
                <b>${p.name}</b> <span style="color:var(--muted);font-size:12px">(${p.age}y)</span>
              </div>
              <div style="font-size:11px;color:var(--muted);margin-top:2px">
                Cap: ${fmtM(capHit)} (${p.contract.yearsLeft}y) • Bonus: ${fmtM(p.contract.proratedBonus)}/yr • Flags: ${p.stats.penalties} (${p.stats.penYds}y)
              </div>
            </div>
            <div style="text-align:right">
              <span class="badge ovr">${displayedOvr(p)}</span>
              <span class="badge pot">${p.pot}</span>
              ${G.settings.showExactOvr === "all" && !p.isMaskedSleeper && getEffectiveOvr(p) !== p.ovr ? `<div class="sub-meta">Effective ${getEffectiveOvr(p)}</div>` : ""}
            </div>
          </div>`;
      }).join("")}
    </div>
  `;
}

function viewFreeAgents() {
  if (G.phase === "CONTRACT_DECISIONS") return viewContractDecisions();
  const freeAgents = (G.freeAgents || [])
    .filter(player => freeAgentPosFilter === "ALL" || player.pos === freeAgentPosFilter)
    .sort((a, b) => displayedOvr(b) - displayedOvr(a))
    .slice(0, 60);
  const positions = ["ALL", ...Object.keys(POS_TARGETS)];
  const offSeason = G.phase === "OFFSEASON";
  const pendingSheets = (G.offerSheets || []).filter(sheet =>
    sheet.status === "PENDING" && sheet.originalTeamId === G.userTeamId);
  return `
    ${offSeason ? viewCompensatoryTracker() : ""}
    ${pendingSheets.length ? `<div class="card"><div class="card-header"><span>Offer Sheets Awaiting Your Decision</span></div>
      ${pendingSheets.map(sheet => {
        const player = G.freeAgents.find(candidate => candidate.id === sheet.playerId);
        return player ? `<div class="row"><span>${escapeGmText(player.name)} • ${fmtM(sheet.capHit)}/yr</span>
          <button class="sm" onclick="openOfferSheetModal('${sheet.id}')">Review Offer</button></div>` : "";
      }).join("")}</div>` : ""}
    <div class="card">
      <div class="card-header"><span>${offSeason ? G.year + 1 : G.year} Free Agent Market</span><span class="badge">${(G.freeAgents || []).length} available</span></div>
      <p class="sub-meta">${offSeason
        ? "Players with expired contracts are available to re-sign or sign. Offers are evaluated against market value, team fit, and each player's priorities."
        : "In-season free agents may sign one-year contracts."}</p>
      ${["OFFSEASON", "REGULAR", "POSTSEASON"].includes(G.phase) ? `
        <select style="margin-bottom:8px" onchange="freeAgentPosFilter=this.value;render()">
          ${positions.map(pos => `<option value="${pos}" ${freeAgentPosFilter===pos?"selected":""}>Position: ${pos}</option>`).join("")}
        </select>
        ${freeAgents.length ? freeAgents.map(player => {
          const ask = getPlayerAskingTerms(player);
          const preferences = getPlayerPreferences(player);
          const preferenceLabels = [
            ["winning", "Winning"], ["role", "Playing time"], ["market", "Market size"],
            ["loyalty", "Loyalty"], ["basePay", "Contract structure"]
          ].sort((a, b) => preferences[b[0]] - preferences[a[0]]);
          const isResigning = player.previousTeamId === G.userTeamId;
          return `
            <div class="row">
              <div>
                <b><span class="badge">${player.pos}</span> ${player.name}</b>
                <div class="sub-meta">Age ${player.age} • OVR ${displayedOvr(player)} • Ask ${fmtM(ask.marketAav)}/yr • ${ask.years} years${player.freeAgentRights ? ` • ${player.freeAgentRights.type} rights` : ""}</div>
                <div class="sub-meta">Priorities: ${preferenceLabels.slice(0, 2).map(item => item[1]).join(", ")}</div>
              </div>
              <button class="sm ${isResigning ? "success" : ""}" onclick="openFreeAgentNegotiationModal('${player.id}')">
                ${isResigning ? "Re-sign" : player.freeAgentRights ? "Offer Sheet" : "Negotiate"}
              </button>
            </div>`;
        }).join("") : `<div class="sub-meta">No players are available at this position.</div>`}
      ` : ""}
    </div>
  `;
}

function viewCompensatoryTracker() {
  const tracker = getCompensatoryPickTracker(G.year + 1);
  const team = tracker.teams.find(entry => entry.teamId === G.userTeamId);
  const awards = tracker.awards.filter(award => award.teamId === G.userTeamId);
  const describe = entry => `${escapeGmText(entry.playerName)} (${fmtM(entry.apy)}/yr, round ${entry.round})`;
  return `<div class="card">
    <div class="card-header"><span>Compensatory Pick Tracker</span></div>
    <div class="row"><span>Qualifying losses</span><span>${team.losses.length ? team.losses.map(describe).join(", ") : "None"}</span></div>
    <div class="row"><span>Qualifying gains</span><span>${team.gains.length ? team.gains.map(describe).join(", ") : "None"}</span></div>
    <div class="row"><span>Cancellations</span><span>${team.cancellations.length ? team.cancellations.map(pair =>
      `${escapeGmText(pair.gain.playerName)} cancels ${escapeGmText(pair.loss.playerName)}`).join(", ") : "None"}</span></div>
    <div class="row"><span>Projected picks</span><span>${awards.length ? awards.map(award => `Round ${award.round}`).join(", ") : "None"}</span></div>
  </div>`;
}

function openOfferSheetModal(sheetId) {
  const sheet = (G.offerSheets || []).find(candidate =>
    candidate.id === sheetId && candidate.status === "PENDING" && candidate.originalTeamId === G.userTeamId);
  if (!sheet) return;
  const player = G.freeAgents.find(candidate => candidate.id === sheet.playerId);
  if (!player) return;
  const signingTeam = G.teams[sheet.signingTeamId];
  const effective = getEffectiveContractOffer(sheet.offer);
  if (!effective) { alert("This offer sheet has invalid contract terms."); return; }
  const compensation = sheet.compensation.length
    ? sheet.compensation.map(pick => `${pick.year} round ${pick.round}`).join(", ")
    : "No draft-pick compensation";
  openModal(`<h3>Offer Sheet: ${escapeGmText(player.name)}</h3>
    <p>${escapeGmText(signingTeam.city)} offers ${effective.years} years with annual base ${effective.baseSalarySchedule.map(fmtM).join(", ")}, ${fmtM(effective.rosterBonus || 0)} roster bonus and ${fmtM(effective.workoutBonus || 0)} workout bonus per year, with ${fmtM(effective.signingBonus)} signing bonus.</p>
    <p>Declining transfers: ${escapeGmText(compensation)}.</p>
    <button class="success" onclick="resolveUserOfferSheet('${sheet.id}', true)">Match Offer</button>
    <button class="danger" onclick="resolveUserOfferSheet('${sheet.id}', false)">Decline &amp; Collect Compensation</button>
    <button class="secondary" onclick="closeModal()">Decide Later</button>`);
}

function showNextUserOfferSheet() {
  const sheet = (G.offerSheets || []).find(candidate =>
    candidate.status === "PENDING" && candidate.originalTeamId === G.userTeamId);
  if (sheet) openOfferSheetModal(sheet.id);
}

function viewContractDecisions() {
  const team = G.teams[G.userTeamId];
  const expiringPlayers = G.pendingContractDecisions
    .map(playerId => team.roster.find(player => player.id === playerId))
    .filter(Boolean)
    .sort((a, b) => displayedOvr(b) - displayedOvr(a));
  return `
    <div class="card">
      <div class="card-header">
        <span>${G.year} Expiring Contracts</span>
        <span class="badge">${expiringPlayers.length} undecided</span>
      </div>
      <p class="sub-meta">This February window is for negotiating with expiring players. Resolve contracts now or leave them undecided; unsigned players enter free agency automatically in March.</p>
      <div class="row"><span>Projected next-year cap space</span><b>${fmtM(getProjectedTeamCapSpace(team))}</b></div>
    </div>
    ${expiringPlayers.length ? expiringPlayers.map(player => {
      const preferences = getPlayerPreferences(player);
      const topPriority = Object.keys(preferences).sort((a, b) => preferences[b] - preferences[a])[0];
      const preferenceNames = { winning: "Winning", role: "Playing time", market: "Market size", loyalty: "Loyalty", basePay: "Contract structure" };
      const currentCapHit = player.squad === "PS"
        ? 0.3
        : getPlayerContractCapHit(player);
      const ask = player.squad === "PS" ? null : getPlayerAskingTerms(player);
      const classification = getFreeAgentClassification(player);
      const tenders = classification === "ERFA" ? [["ERFA", "Exclusive rights"]] :
        classification === "RFA" ? [["FIRST", "First-round tender"], ["SECOND", "Second-round tender"],
          ["ORIGINAL", "Original-round tender"], ["ROFR", "Right of first refusal"]] : [];
      return `
        <div class="card">
          <div class="row">
            <div>
              <b><span class="badge">${player.pos}</span> ${player.name} <span class="badge ${player.squad === "PS" ? "ps" : ""}">${player.squad}</span></b>
              <div class="sub-meta">Age ${player.age} • ${player.contract.yearsLeft} year remaining • ${getFreeAgentClassification(player)} (${getAccruedSeasons(player)} accrued seasons)</div>
            </div>
            <span class="badge ovr">${displayedOvr(player)}</span>
          </div>
          <div class="row"><span>Current cap hit</span><b>${fmtM(currentCapHit)}</b></div>
          ${ask
            ? `<div class="row"><span>Player's asking value</span><b>${fmtM(ask.marketAav)}/yr for about ${ask.years} years</b></div>`
            : `<div class="row"><span>Practice squad contract</span><span>${fmtM(0.3)}/yr standard rate</span></div>`}
          <div class="row"><span>Top priority</span><span>${preferenceNames[topPriority]}</span></div>
          <div style="display:flex;flex-direction:column;gap:8px;margin-top:8px">
            ${player.squad === "PS"
              ? `<button class="success" onclick="reSignPracticeSquadPlayer('${player.id}')">Keep on Practice Squad</button>`
              : `<button class="success" onclick="openFreeAgentNegotiationModal('${player.id}', true)">Negotiate Re-signing</button>`}
            ${player.squad === "ACTIVE" ? `
              ${tenders.map(([type, label]) => `<button class="secondary" onclick="applyUserFreeAgentRights('${player.id}', '${type}')">${label}: ${fmtM(getRightsSalary(player, type))}</button>`).join("")}
              <button class="secondary" ${team.taggedOffseasonYear === G.year + 1 ? "disabled" : ""} onclick="applyUserFreeAgentRights('${player.id}', 'FRANCHISE')">Non-exclusive franchise tag: ${fmtM(getRightsSalary(player, "FRANCHISE"))}</button>
              <button class="secondary" ${team.taggedOffseasonYear === G.year + 1 ? "disabled" : ""} onclick="applyUserFreeAgentRights('${player.id}', 'TRANSITION')">Transition tag: ${fmtM(getRightsSalary(player, "TRANSITION"))}</button>` : ""}
            <button class="danger" onclick="confirmReleaseExpiringPlayer('${player.id}')">Release to Free Agency</button>
          </div>
        </div>`;
    }).join("") : `<div class="card"><p class="sub-meta">No players are awaiting a re-signing decision. You can continue managing the franchise or open free agency when ready.</p></div>`}
    <div class="card">
      <p class="sub-meta">You do not need to resolve every contract here. Any player still unsigned when the March league year opens will automatically enter free agency.</p>
      <button class="success" style="width:100%" onclick="advanceOffseasonStage()">Open Free Agency — March</button>
    </div>
  `;
}

function confirmReleaseExpiringPlayer(playerId) {
  const player = G.teams[G.userTeamId].roster.find(candidate => candidate.id === playerId);
  if (!player || !G.pendingContractDecisions.includes(playerId)) return;
  openConfirmationModal(
    "Release expiring player",
    `Release ${player.name} to free agency? This player will leave your roster.`,
    "Release Player",
    () => releaseExpiringPlayer(playerId)
  );
}

function formatNegotiationStats(player, stats) {
  const production = [];
  if (player.pos === "QB") {
    production.push(`${stats.passCmp}/${stats.passAtt} pass, ${stats.passYds} pass yds, ${stats.passTD} TD, ${stats.ints} INT, ${stats.fumLost} fumbles lost`);
    if (stats.rushAtt) production.push(`${stats.rushYds} rush yds, ${stats.rushTD} TD`);
  } else if (["RB","WR","TE"].includes(player.pos)) {
    if (player.pos === "RB") production.push(`${stats.rushAtt} carries, ${stats.rushYds} rush yds, ${stats.rushTD} rush TD, ${stats.fumLost} fumbles lost`);
    production.push(`${stats.rec}/${stats.recTargets} rec, ${stats.recYds} rec yds, ${stats.recTD} TD, ${stats.fumLost} fumbles lost`);
    if (player.pos !== "RB" && stats.rushAtt) production.push(`${stats.rushYds} rush yds, ${stats.rushTD} TD`);
  } else if (["DL","LB","CB","S"].includes(player.pos)) {
    production.push(`${stats.tackles} tackles, ${stats.sacks} sacks, ${stats.defInts} INT, ${stats.forcedFumbles} FF, ${stats.fumLost} fumbles lost`);
  }
  return `${stats.games} GP${production.length ? ` • ${production.join(" • ")}` : ""} • ${stats.penalties} penalties (${stats.penYds} yds)`;
}

function updateNegotiationPreview(playerId) {
  const player = G.phase === "CONTRACT_DECISIONS"
    ? G.teams[G.userTeamId].roster.find(candidate => candidate.id === playerId)
    : (G.freeAgents || []).find(candidate => candidate.id === playerId);
  if (!player) return;
  const clause = document.getElementById("negAutoRestructure");
  clause.disabled = !canOfferAutoRestructureClause(player, G.phase === "CONTRACT_DECISIONS",
    Number(document.getElementById("negYears").value));
  if (clause.disabled) clause.checked = false;
  const preview = getNegotiationCapPreview(G.teams[G.userTeamId], {
    years: Number(document.getElementById("negYears").value),
    baseSalary: Number(document.getElementById("negBaseSalary").value),
    signingBonus: Number(document.getElementById("negSigningBonus").value),
    rosterBonus: Number(document.getElementById("negRosterBonus").value || 0),
    workoutBonus: Number(document.getElementById("negWorkoutBonus").value || 0),
    bonusStructure: document.getElementById("negBonusStructure").value,
    voidYears: Number(document.getElementById("negVoidYears").value || 0)
  }, player);
  const effective = getEffectiveContractOffer({
    years: Number(document.getElementById("negYears").value),
    baseSalary: Number(document.getElementById("negBaseSalary").value),
    signingBonus: Number(document.getElementById("negSigningBonus").value),
    bonusStructure: document.getElementById("negBonusStructure").value
  });
  document.getElementById("negEffectiveStructure").textContent = effective
    ? `Signing bonus ${fmtM(effective.signingBonus)}; annual base: ${effective.baseSalarySchedule.map(fmtM).join(", ")}`
    : "Enter valid terms for the selected structure.";
  document.getElementById("negCapBefore").textContent = fmtM(preview.capBefore);
  const capHitElement = document.getElementById("negCapHit");
  const capAfterElement = document.getElementById("negCapAfter");
  const valueElement = document.getElementById("negValueComparison");
  if (preview.capHit === null) {
    capHitElement.textContent = "Enter a valid offer";
    capAfterElement.textContent = "—";
    valueElement.textContent = "Enter a valid offer to compare value.";
    updateNegotiationStatus({
      reason: "Enter a valid term, base salary, and signing bonus to see the player's response."
    });
    return;
  }
  capHitElement.textContent = `${fmtM(preview.capHit)}/yr`;
  capAfterElement.textContent = fmtM(preview.capAfter);
  capAfterElement.style.color = preview.capAfter < 0 ? "var(--red)" : "";

  const comparison = getPositionContractComparison(player, preview.capHit);
  const sample = comparison.count
    ? `${comparison.count} active ${player.pos}s; ${comparison.basis}`
    : comparison.basis;
  document.getElementById("negPeerAverage").textContent =
    `${fmtM(comparison.averageCapHit)}/yr (${sample})`;
  const direction = comparison.difference >= 0 ? "below" : "above";
  const percent = comparison.averageCapHit > 0
    ? Math.round(Math.abs(comparison.difference) / comparison.averageCapHit * 100)
    : 0;
  valueElement.textContent =
    `${fmtM(Math.abs(comparison.difference))}/yr ${direction} comparable average (${percent}%)`;
  updateNegotiationStatus(evaluateFreeAgentOffer(player, G.teams[G.userTeamId], {
    years: Number(document.getElementById("negYears").value),
    baseSalary: Number(document.getElementById("negBaseSalary").value),
    signingBonus: Number(document.getElementById("negSigningBonus").value),
    rosterBonus: Number(document.getElementById("negRosterBonus").value || 0),
    workoutBonus: Number(document.getElementById("negWorkoutBonus").value || 0),
    playingTimeBonus: Number(document.getElementById("negPlayingBonus").value),
    milestoneBonus: Number(document.getElementById("negMilestoneBonus").value),
    bonusStructure: document.getElementById("negBonusStructure").value,
    voidYears: Number(document.getElementById("negVoidYears").value || 0),
    rollingGuarantee: Boolean(document.getElementById("negRollingGuarantee").checked),
    autoRestructureClause: Boolean(clause.checked)
  }));
}

function getNegotiationStatus(result) {
  if (!Number.isFinite(result.score)) {
    return {
      level: "blocked",
      label: "Offer needs adjustment",
      explanation: result.reason || "Complete the offer to check the player's response.",
      fit: null
    };
  }
  const level = result.status || (result.score >= 53 ? "IMMEDIATE" : result.score >= 40 ? "CONSIDER" : "UNLIKELY");
  const labels = {
    IMMEDIATE: "Signs immediately",
    CONSIDER: "Will consider the offer",
    UNLIKELY: "Not likely to sign"
  };
  const explanations = {
    IMMEDIATE: "Submitting this offer will finalize the contract.",
    CONSIDER: "The offer is close; improve its value or match their priorities to secure agreement.",
    UNLIKELY: "Increase the offer or adjust its structure to better match the player's preferences."
  };
  return {
    level: level.toLowerCase(),
    label: labels[level],
    explanation: explanations[level],
    fit: Math.max(0, Math.min(100, result.score))
  };
}

function updateNegotiationStatus(result) {
  const state = getNegotiationStatus(result);
  const indicator = document.getElementById("negotiationIndicator");
  const status = document.getElementById("negotiationStatus");
  const details = document.getElementById("negotiationStatusDetails");
  const score = document.getElementById("negotiationScore");
  const meter = document.getElementById("negotiationMeterFill");
  indicator.dataset.level = state.level;
  status.textContent = state.label;
  details.textContent = state.explanation;
  if (state.fit === null) {
    score.textContent = "Offer fit: —";
    meter.style.width = "0%";
    meter.setAttribute("aria-valuenow", "0");
    return;
  }
  score.textContent = `Offer fit: ${Math.round(state.fit)}/100`;
  meter.style.width = `${state.fit}%`;
  meter.setAttribute("aria-valuenow", String(Math.round(state.fit)));
}

function openFreeAgentNegotiationModal(playerId, isExpiringPlayer = false) {
  const player = isExpiringPlayer
    ? G.teams[G.userTeamId].roster.find(candidate => candidate.id === playerId)
    : (G.freeAgents || []).find(candidate => candidate.id === playerId);
  if (!player) return;
  ensureContractTraits(player);
  const ask = getPlayerAskingTerms(player);
  const isResigning = isExpiringPlayer || player.previousTeamId === G.userTeamId;
  const preferenceNames = { winning: "Winning", role: "Playing time", market: "Market size", loyalty: "Loyalty" };
  const preferences = getPlayerPreferences(player);
  const priority = Object.keys(preferenceNames).sort((a, b) => preferences[b] - preferences[a])[0];
  const milestone = getMilestoneDescription(player);
  const contractStructure = preferences.basePay >= 65
    ? "Prefers higher base pay"
    : preferences.basePay <= 35
      ? "Prefers signing bonus"
      : "Balanced base and bonus";
  const currentStats = ensureStats(player);
  const careerStats = ensureCareerStats(player);
  const latestSeason = player.lastSeasonYear ? `${player.lastSeasonYear} season` : "Most recent season";
  const preview = getNegotiationCapPreview(G.teams[G.userTeamId], ask, player);
  const comparison = getPositionContractComparison(player, preview.capHit);
  const sample = comparison.count
    ? `${comparison.count} active ${player.pos}s; ${comparison.basis}`
    : comparison.basis;
  const valueText = comparison.difference === null
    ? "Enter a valid offer to compare value."
    : `${fmtM(Math.abs(comparison.difference))}/yr ${comparison.difference >= 0 ? "below" : "above"} comparable average (${comparison.averageCapHit > 0 ? Math.round(Math.abs(comparison.difference) / comparison.averageCapHit * 100) : 0}%)`;
  openModal(`
    ${viewCashFloorTracker(G.teams[G.userTeamId])}
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
      <h3 style="margin:0">${player.name}</h3>
      <span class="badge">${player.pos} • OVR ${displayedOvr(player)}</span>
    </div>
    <div class="card" style="background:var(--card-alt)">
      <div class="row"><span>Player's asking value</span><b>${fmtM(ask.marketAav)}/yr</b></div>
      <div class="row"><span>Preferred term</span><b>${ask.years} years</b></div>
      <div class="row"><span>Top priority</span><b>${preferenceNames[priority]}</b></div>
      <div class="row"><span>Milestone target</span><b>${milestone}</b></div>
      <div class="row"><span>Contract structure</span><b>${contractStructure}</b></div>
    </div>
    <div id="negotiationIndicator" class="negotiation-indicator" data-level="blocked">
      <div class="row"><b>Negotiation outlook</b><b id="negotiationStatus">Checking offer...</b></div>
      <div class="negotiation-meter"><div id="negotiationMeterFill" class="negotiation-meter-fill" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"></div></div>
      <div id="negotiationStatusDetails" class="sub-meta"></div>
      <div id="negotiationScore" class="sub-meta">Offer fit: —</div>
    </div>
    <div class="card" style="background:var(--card-alt)">
      <div class="card-header"><span>Season and Career Stats</span></div>
      <div class="row"><span>${latestSeason}</span><span>${formatNegotiationStats(player, currentStats)}</span></div>
      <div class="row"><span>Career</span><span>${formatNegotiationStats(player, careerStats)}</span></div>
    </div>
    <div class="grid-2">
      <label>Years<input id="negYears" type="number" min="1" max="${!isExpiringPlayer && G.phase !== "OFFSEASON" ? 1 : 5}" step="1" value="${!isExpiringPlayer && G.phase !== "OFFSEASON" ? 1 : ask.years}" oninput="updateNegotiationPreview('${player.id}')"></label>
      <label>Base salary / year (M)<input id="negBaseSalary" type="number" min="0.1" step="0.1" value="${ask.baseSalary.toFixed(1)}" oninput="updateNegotiationPreview('${player.id}')"></label>
      <label>Signing bonus (M)<input id="negSigningBonus" type="number" min="0" step="0.1" value="${ask.signingBonus.toFixed(1)}" oninput="updateNegotiationPreview('${player.id}')"></label>
      <label>Contract structure<select id="negBonusStructure" onchange="updateNegotiationPreview('${player.id}')">
        <option value="standard">Balanced</option>
        <option value="front_loaded">Front-Loaded Signing Bonus</option>
        <option value="back_loaded">Back-Loaded</option>
      </select></label>
      <label>Roster bonus / year (M)<input id="negRosterBonus" type="number" min="0" step="0.1" value="0" oninput="updateNegotiationPreview('${player.id}')"></label>
      <label>Workout bonus / year (M)<input id="negWorkoutBonus" type="number" min="0" step="0.1" value="0" oninput="updateNegotiationPreview('${player.id}')"></label>
      <label>Void years<input id="negVoidYears" type="number" min="0" max="4" step="1" value="0" oninput="updateNegotiationPreview('${player.id}')"></label>
      <label>Playing-time incentive / year (M)<input id="negPlayingBonus" type="number" min="0" step="0.1" value="${ask.playingTimeBonus.toFixed(1)}" oninput="updateNegotiationPreview('${player.id}')"></label>
      <label>Milestone incentive / year (M)<input id="negMilestoneBonus" type="number" min="0" step="0.1" value="${ask.milestoneBonus.toFixed(1)}" oninput="updateNegotiationPreview('${player.id}')"></label>
    </div>
    <p id="negEffectiveStructure" class="sub-meta"></p>
    <label><input id="negAutoRestructure" type="checkbox" onchange="updateNegotiationPreview('${player.id}')"> Unilateral auto-restructure clause (Team Loyal, 90+ OVR, extension of at least 3 years)</label>
    <label><input id="negRollingGuarantee" type="checkbox" onchange="updateNegotiationPreview('${player.id}')"> Rolling guarantee (multi-year contracts)</label>
    <div class="card" style="background:var(--card-alt)">
      <div class="card-header"><span>Cap and Positional Value Preview</span></div>
      <div class="row"><span>Available cap before offer</span><b id="negCapBefore">${fmtM(preview.capBefore)}</b></div>
      <div class="row"><span>Offer's annual cap hit</span><b id="negCapHit">${preview.capHit === null ? "Enter a valid offer" : `${fmtM(preview.capHit)}/yr`}</b></div>
      <div class="row"><span>Available cap after offer</span><b id="negCapAfter">${preview.capAfter === null ? "—" : fmtM(preview.capAfter)}</b></div>
      <div class="row"><span>Comparable average cap hit</span><span id="negPeerAverage">${fmtM(comparison.averageCapHit)}/yr (${sample})</span></div>
      <div class="row"><span>A/V value vs peers</span><b id="negValueComparison">${valueText}</b></div>
    </div>
    <p class="sub-meta">Higher base pay with a lower signing bonus reduces bonus proration and dead-cap exposure; players differ in which structure they prefer. Playing-time incentive: 14 games. Milestone incentive: ${milestone}. Conditional incentives are excluded from cap until earned. Peer values use active players at the same position.</p>
    <div id="negotiationFeedback" class="sub-meta" style="margin:8px 0"></div>
    <div style="display:flex;flex-direction:column;gap:8px">
      <button class="success" onclick="submitFreeAgentOffer('${player.id}')">${isResigning ? "Submit Re-signing Offer" : "Submit Contract Offer"}</button>
      <button class="secondary" onclick="closeModal()">Cancel</button>
    </div>
  `);
  updateNegotiationPreview(player.id);
}

function submitFreeAgentOffer(playerId) {
  const offer = {
    years: Number(document.getElementById("negYears").value),
    baseSalary: Number(document.getElementById("negBaseSalary").value),
    signingBonus: Number(document.getElementById("negSigningBonus").value),
    bonusStructure: document.getElementById("negBonusStructure").value,
    rosterBonus: Number(document.getElementById("negRosterBonus").value || 0),
    workoutBonus: Number(document.getElementById("negWorkoutBonus").value || 0),
    playingTimeBonus: Number(document.getElementById("negPlayingBonus").value),
    milestoneBonus: Number(document.getElementById("negMilestoneBonus").value),
    voidYears: Number(document.getElementById("negVoidYears").value || 0),
    rollingGuarantee: Boolean(document.getElementById("negRollingGuarantee").checked),
    autoRestructureClause: Boolean(document.getElementById("negAutoRestructure").checked)
  };
  const response = signFreeAgent(playerId, offer);
  if (response.accepted) {
    closeModal();
    render();
  } else {
    const feedback = document.getElementById("negotiationFeedback");
    if (feedback) feedback.textContent = response.reason;
  }
}

function viewCashFloorTracker(team) {
  const year = G.phase === "OFFSEASON" ? G.year + 1 : G.year;
  const window = getCashFloorWindow(team, year);
  const cap = getTeamCapInfo(team);
  const capForProjection = G.pendingSeasonRollover
    ? G.pendingSeasonRollover.nextLeagueBaseCap : G.leagueBaseCap;
  const knownYears = new Set(window.years.map(entry => entry.year));
  const currentYear = window.years.find(entry => entry.year === year);
  const unknownPast = Array.from({ length: Math.max(0, year - window.start) }, (_, index) =>
    window.start + index).some(past => !knownYears.has(past)) ||
    window.years.some(entry => entry.year < year && (!entry.complete || entry.paidWeeks.length !== 18)) ||
    (G.phase === "REGULAR" && G.week > 1 && (!currentYear || !currentYear.complete));
  let projectedCapDollars = window.baseCapDollars;
  for (let projectedYear = window.start; projectedYear <= window.start + 2; projectedYear++) {
    if (!knownYears.has(projectedYear)) projectedCapDollars += Math.round(capForProjection * 1000000);
  }
  const target = Math.floor((projectedCapDollars * 9 + 9) / 10);
  const needed = Math.max(0, target - window.spentDollars);
  const progress = target ? Math.min(100, window.spentDollars * 100 / target) : 0;
  const fraction = G.phase === "REGULAR" ? Math.max(0, Math.min(18, G.week - 1)) / 18 :
    G.phase === "OFFSEASON" ? 0 : 1;
  const onPace = window.spentDollars >= target * (window.yearInWindow - 1 + fraction) / 3;
  const money = dollars => fmtM(dollars / 1000000);
  const rollover = G.pendingSeasonRollover
    ? G.pendingSeasonRollover.rolloverCaps[team.id] || 0 :
      Math.max(0, cap.space - team.roster.reduce((sum, player) => sum + getEarnedIncentives(player), 0));
  const status = unknownPast ? "Incomplete history" : onPace ? "On Pace" :
    `Caution: ${money(needed)} Needed by End of Year 3`;
  return `<div class="card">
    <div class="card-header"><span>Cap Rollover &amp; 3-Year Cash Floor</span><span class="badge">${status}</span></div>
    <div class="row"><span>Base cap + rollover = adjusted cap</span><b>${money(Math.round(cap.baseCap * 1000000))} + ${money(Math.round(cap.rollover * 1000000))} = ${money(Math.round(cap.effectiveCap * 1000000))}</b></div>
    <div class="row"><span>Active cap space / projected next rollover</span><b>${money(Math.round(cap.space * 1000000))} / ${money(Math.round(rollover * 1000000))}</b></div>
    <div class="row"><span>Year ${window.yearInWindow} of 3 (${window.start}–${window.start + 2})</span><b>${money(window.spentDollars)} / ${unknownPast ? "Unavailable" : money(target)}</b></div>
    <div class="negotiation-meter"><div class="negotiation-meter-fill" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(progress)}" style="width:${progress}%"></div></div>
    <div class="sub-meta">${unknownPast ? "Historical cash or cap data is unavailable; no floor penalty is assessed for this incomplete window." : "Target estimates future base caps at the current base cap; actual year-end requirements use recorded caps."}</div>
    <div class="sub-meta">Signing bonuses count 100% toward current-year cash spending.</div>
  </div>`;
}

function viewFinances() {
  const t = G.teams[G.userTeamId];
  const cap = getTeamCapInfo(t);
  const rookieReserve = getRookiePoolReserve(G, t.id);
  const rookiePicks = getOwnedUpcomingDraftPicks(G, t.id).length;
  return `
    ${viewCashFloorTracker(t)}
    <div class="card">
      <div class="card-header"><span>${G.year} Salary Cap & Rollover</span></div>
      <div class="row"><span>League Base Cap (Revenue Indexed)</span><b>${fmtM(cap.baseCap)}</b></div>
      <div class="row"><span>Prior Year Cap Rollover</span><b style="color:var(--green)">+${fmtM(cap.rollover)}</b></div>
      <div class="row"><span>Effective Team Cap</span><b>${fmtM(cap.effectiveCap)}</b></div>
      <div class="row"><span>Active and Reserved Commitments</span><span>${fmtM(cap.activeCap)}</span></div>
      ${cap.rightsCap ? `<div class="row"><span>Included: Tender and Tag Holds</span><span>${fmtM(cap.rightsCap)}</span></div>` : ""}
      ${cap.offerSheetCap ? `<div class="row"><span>Included: Offer Sheet Holds</span><span>${fmtM(cap.offerSheetCap)}</span></div>` : ""}
      <div class="row"><span>Practice Squad (16)</span><span>${fmtM(cap.psCap)}</span></div>
      <div class="row"><span>Rookie Pool Reserve:</span><span>${fmtM(rookieReserve)} (${rookiePicks} picks)</span></div>
      <div class="row"><span>Current Year Dead Cap</span><span style="color:var(--red)">${fmtM(cap.deadCapCurrent)}</span></div>
      <div class="row"><span>Next Year Dead Cap (Post-June 1)</span><span style="color:var(--yellow)">${fmtM(cap.deadCapNext)}</span></div>
      <div class="row"><span><b>Available Cap Space (Rolls Over)</b></span><b style="color:${cap.space>=0?'var(--green)':'var(--red)'}">${fmtM(cap.space)}</b></div>
    </div>
  `;
}

function viewStaffFacilities() {
  const t = G.teams[G.userTeamId];
  return `
    <div class="card" id="staffFacilities">
      <div class="card-header"><span>Stadium & Owner Cash (${fmtM(t.cash)})</span></div>
      <div class="row"><span>Venue</span><b>${t.stadium.name} (Tier ${t.stadium.tier})</b></div>
      <div class="row"><span>Capacity</span><span>${t.stadium.capacity.toLocaleString()} seats</span></div>
      <div style="display:flex;gap:8px;margin-top:8px">
        ${t.stadium.tier === 1 ? `<button class="secondary" style="flex:1" onclick="upgradeStadium('REMODEL')">Remodel (${fmtM(45)})</button>` : ""}
        ${t.stadium.tier < 3 ? `<button class="success" style="flex:1" onclick="upgradeStadium('NEW_DOME')">Build Dome (${fmtM(110)})</button>` : `<span class="badge">Max Tier Modern Dome</span>`}
      </div>
    </div>
    ${viewFrontOffice()}
    <div class="card">
      <div class="row">
        <div><b>Scouting Dept Level ${t.staff.scouting.level}/5</b><div class="sub-meta">Improves prospect rating estimates</div></div>
        ${t.staff.scouting.level < 5 ? `<button class="sm" onclick="upgradeScouting()">Expand (${fmtM(t.staff.scouting.level * 4)})</button>` : `<span class="badge">Max</span>`}
      </div>
    </div>
  `;
}

function viewFrontOffice() {
  const team = G.teams[G.userTeamId];
  const owner = team.owner;
  const offseason = G.phase === "OFFSEASON";
  const canOverride = offseason && getGmModifier("mandateOverride") > 0 &&
    owner.mandateYear === G.year + 1 && owner.mandateOverrideYear !== G.year + 1;
  const rows = Object.entries(STAFF_ROLES).map(([role, config]) => {
    const members = config.max > 1 ? team.staff[config.key] :
      (team.staff[config.key] ? [team.staff[config.key]] : []);
    const filled = members.map((member, index) => `<div class="row">
      <span><b>${role}: ${escapeGmText(member.name)}</b>
        <span class="sub-meta">RTG ${member.rating} • ${fmtM(member.salary)}/yr • ${member.contractYears} years</span>
        ${role === "Regional Scout" ? `<select aria-label="Scout region" onchange="changeScoutRegion(${index}, this.value)">
          ${STAFF_REGIONS.map(region => `<option value="${region}" ${region === member.assignedRegion ? "selected" : ""}>${region}</option>`).join("")}</select>` : ""}
      </span><button class="sm secondary" onclick="dismissFrontOfficeStaff('${role}', ${index})">Fire</button></div>`).join("");
    return filled + (members.length < config.max ? `<div class="row"><span>${role}: ${members.length ? "Open slot" : "Vacant"}</span>
      <button class="sm" onclick="showStaffMarket('${role}')">Find candidates</button></div>` : "");
  }).join("");
  return `<div class="card"><div class="card-header"><span>Front Office / Owner &amp; Staff</span></div>
    <p><b>${escapeGmText(owner.name)}</b> • ${escapeGmText(owner.archetype)} • Patience ${owner.patience}/10</p>
    <p>Mandate: <b>${escapeGmText(owner.mandate)}</b> • Approval ${owner.approval}/100</p>
    <progress max="100" value="${owner.approval}"></progress>
    <p>Annual staff budget ${fmtM(owner.annualStaffBudget)} • Committed payroll ${fmtM(getAnnualStaffCost(team.staff))} • Buyouts ${fmtM(owner.staffBuyouts)} • Cash ${fmtM(team.cash)} • Staff advance due ${fmtM(owner.staffAdvance)}</p>
    ${canOverride ? `<select id="ownerMandate">${OWNER_MANDATES.filter(m => m !== owner.mandate).map(m => `<option value="${m}">${m}</option>`).join("")}</select>
      <button onclick="changeOwnerMandate()">Override mandate</button>` : ""}
    <button onclick="showStaffMarket('ALL')">Staff hiring market</button>
    ${offseason ? `<button class="secondary" onclick="requestStaffSupportFromOffice()">Request essential staff funding</button>
      <p>Owner funding covers required vacancies only, reduces approval and must be repaid at season end.</p>` : ""}
    ${rows}</div>`;
}

function changeOwnerMandate() {
  if (!overrideOwnerMandate(document.getElementById("ownerMandate").value)) {
    alert("This mandate cannot be overridden."); return;
  }
  saveGame(); render();
}

function requestStaffSupportFromOffice() {
  if (!requestOwnerStaffSupport(G.userTeamId)) {
    alert("No essential staff funding is needed or candidates are unavailable."); return;
  }
  saveGame(); render();
}

function changeScoutRegion(index, region) {
  if (!assignRegionalScout(G.userTeamId, index, region)) { alert("Invalid scout or region."); return; }
  saveGame(); render();
}

function dismissFrontOfficeStaff(role, index) {
  const team = G.teams[G.userTeamId];
  const config = STAFF_ROLES[role];
  const member = config && (config.max > 1 ? team.staff[config.key][index] : team.staff[config.key]);
  if (!member) { alert("This staff member is no longer available."); return; }
  const buyout = round1(member.salary * Math.max(0, member.contractYears) * ownerPolicy(team.owner).buyout);
  openConfirmationModal("Fire staff member", `Fire ${escapeGmText(member.name)}? The cash buyout is ${fmtM(buyout)}.`,
    "Fire", () => {
      if (!fireStaffMember(team.id, role, index)) {
        alert("The owner cannot afford or approve this buyout."); return;
      }
      saveGame(); render();
    });
}

function showStaffMarket(role) {
  staffMarketFilter = role;
  const candidates = G.staffCandidates.filter(candidate => role === "ALL" || candidate.role === role);
  openModal(`<h3>Staff Hiring Market</h3>
    <label>Role <select onchange="showStaffMarket(this.value)"><option value="ALL">All roles</option>
      ${Object.keys(STAFF_ROLES).map(item => `<option value="${item}" ${role === item ? "selected" : ""}>${item}</option>`).join("")}</select></label>
    ${candidates.map(candidate => `<div class="row"><span>${escapeGmText(candidate.name)} • ${candidate.role} • RTG ${candidate.rating} • ${fmtM(candidate.salary)}/yr</span>
      <button class="sm" onclick="interviewStaffCandidate(${candidate.id})">Interview</button></div>`).join("") || "<p>No candidates available.</p>"}
    <button onclick="closeModal()">Close</button>`);
}

function interviewStaffCandidate(id) {
  const candidate = G.staffCandidates.find(member => member.id === id);
  if (!candidate) { alert("This candidate is no longer available."); return; }
  openModal(`<h3>${escapeGmText(candidate.name)} — ${candidate.role}</h3>
    <p>Rating ${candidate.rating} • ${fmtM(candidate.salary)}/year • ${candidate.contractYears} years</p>
    <p>Specialty: ${escapeGmText(candidate.specialty)} • Scheme: ${escapeGmText(candidate.preferredScheme)}</p>
    <p>Personnel: ${escapeGmText(Object.values(candidate.personnelPrefs).join(", "))}</p>
    <button onclick="signStaffCandidate(${candidate.id})">Hire</button>
    <button class="secondary" onclick="showStaffMarket(staffMarketFilter)">Back</button>`);
}

function signStaffCandidate(id) {
  const candidate = G.staffCandidates.find(member => member.id === id);
  if (!candidate || !hireStaffMember(G.userTeamId, candidate.role, id)) {
    alert("Unable to hire: check the open role, owner budget and available cash."); return;
  }
  saveGame(); closeModal(); render();
}

function scoutProspect(id) {
  const scoutingOpen = G.phase === "REGULAR" || G.phase === "CONTRACT_DECISIONS" ||
    (G.phase === "OFFSEASON" && ["FREE_AGENCY", "DRAFT"].includes(G.offseasonStage));
  if (!scoutingOpen) return;
  const t = G.teams[G.userTeamId];
  const p = G.draftClass.find(x => x.id === id);
  const report = p && getProspectScoutingReport(G.userTeamId, id);
  if (!p || !report || report.scoutProgress >= 100 || p.draftedBy !== null) return false;
  if (t.cash < 0.5) { alert("Need $0.5M cash to run private workout."); return; }
  t.cash = round1(t.cash - 0.5);
  progressProspectScouting(t, p, report);
  saveGame(); render();
  return true;
}

function interviewProspect(id) {
  const scoutingOpen = G.phase === "REGULAR" || G.phase === "CONTRACT_DECISIONS" ||
    (G.phase === "OFFSEASON" && ["FREE_AGENCY", "DRAFT"].includes(G.offseasonStage));
  if (!scoutingOpen) return false;
  const team = G.teams[G.userTeamId];
  const prospect = G.draftClass.find(candidate => candidate.id === id);
  const report = prospect && getProspectScoutingReport(G.userTeamId, id);
  if (!prospect || !report || report.interviewed || prospect.draftedBy !== null) return false;
  if (team.interviewsRemaining <= 0) {
    alert("Your scouting staff has used all prospect interviews.");
    return false;
  }
  if (team.cash < 0.5) { alert("Need $0.5M cash to conduct a prospect interview."); return false; }
  team.cash = round1(team.cash - 0.5);
  team.interviewsRemaining--;
  report.interviewed = true;
  report.scoutProgress = 100;
  const visibleOvr = displayedOvr(prospect);
  report.ovrRange = [visibleOvr, visibleOvr];
  report.potRange = [prospect.pot, prospect.pot];
  report.combineUnlocked = true;
  report.medicalUnlocked = true;
  const accuracy = getGmModifier("accuracy");
  const interviewDetail = value => accuracy >= 1 ? ` (${value}/100)` : "";
  report.qualitativeNotes = [
    `Football IQ: ${interviewRatingLabel(prospect.footballIQ)}${interviewDetail(prospect.footballIQ)}`,
    `Development: ${prospect.developmentTrait}`,
    `Game speed: ${interviewRatingLabel(prospect.gameSpeed)}${interviewDetail(prospect.gameSpeed)}`,
    `Traits: ${visiblePlayerTraits(prospect.hiddenTraits).filter(trait => trait !== "ChipOnShoulder").join(", ") || "None"}`
  ];
  saveGame(); render();
  return true;
}

function draftProspect(id) {
  if (G.phase !== "OFFSEASON" || G.offseasonStage !== "DRAFT") {
    alert("The draft opens in April after free agency."); return;
  }
  const t = G.teams[G.userTeamId];
  const p = G.draftClass.find(prospect =>
    prospect.id === id && prospect.draftable && prospect.draftedBy === null);
  if (!p) return false;
  if (t.roster.filter(player => player.squad !== "PS").length >= 90) {
    alert("Your offseason roster is full (90 players)."); return false;
  }
  const pick = G.draftPicks[G.draftPickIdx];
  if (!makeUserDraftSelection(id)) {
    alert("It is not your pick. AI selections advance automatically.");
    return false;
  }
  G.news.unshift(`${t.city} ${t.name} selected ${p.pos} ${p.name} in Round ${pick.round}, Pick ${pick.pick} (#${pick.overall}).`);
  finishDraftFromUi();
  saveGame();
  if (G.offseasonStage === "POST_DRAFT") switchTab("hub"); else render();
  return true;
}

function finishDraftFromUi() {
  if (G.phase === "OFFSEASON" && G.offseasonStage === "DRAFT" &&
      G.draftPickIdx >= G.draftPicks.length) advanceOffseasonStage();
}

function simulateDraftNextPick() {
  if (!simulateNextDraftPick()) return false;
  finishDraftFromUi();
  saveGame();
  if (G.offseasonStage === "POST_DRAFT") switchTab("hub"); else render();
  return true;
}

function simulateDraftToMyPick() {
  if (!runDraftToMyPick()) return false;
  finishDraftFromUi();
  saveGame();
  if (G.offseasonStage === "POST_DRAFT") switchTab("hub"); else render();
  return true;
}

function simulateDraftRound() {
  if (!simulateDraftCurrentRound()) return false;
  finishDraftFromUi();
  saveGame();
  if (G.offseasonStage === "POST_DRAFT") switchTab("hub"); else render();
  return true;
}

function shopCurrentPick() {
  if (G.phase !== "OFFSEASON" || G.offseasonStage !== "DRAFT") return false;
  const pick = G.draftPicks[G.draftPickIdx];
  if (!pick || pick.currentTeamId !== G.userTeamId) return false;
  G.draftTradeOffers = getDraftTradeOffers(pick);
  saveGame(); render();
  return true;
}

function interviewRatingLabel(value) {
  if (value >= 88) return "Exceptional";
  if (value >= 76) return "Strong";
  if (value >= 64) return "Average";
  if (value >= 52) return "Developing";
  return "Concerning";
}

function viewDraft() {
  const t = G.teams[G.userTeamId];
  const positions = ["ALL","QB","RB","WR","TE","OL","DL","LB","CB","S","K","P","LS"];
  const available = G.draftClass.filter(prospect => prospect.draftedBy === null);
  const list = available.filter(prospect => {
    const positionMatches = draftPosFilter === "ALL" || prospect.pos === draftPosFilter;
    const roundMatches = draftRoundFilter === "ALL" ||
      (draftRoundFilter === "UDFA" ? !prospect.draftable : prospect.projectedRound === Number(draftRoundFilter));
    return positionMatches && roundMatches;
  });
  const scoutingOpen = G.phase === "REGULAR" || G.phase === "CONTRACT_DECISIONS" ||
    (G.phase === "OFFSEASON" && ["FREE_AGENCY", "DRAFT"].includes(G.offseasonStage));
  const draftOpen = G.phase === "OFFSEASON" && G.offseasonStage === "DRAFT";
  const currentPick = draftOpen ? G.draftPicks[G.draftPickIdx] : null;
  const currentTeamId = currentPick && getDraftPickOwner(currentPick);
  const userOnClock = currentPick && currentTeamId === G.userTeamId;
  const draftComplete = draftOpen && !currentPick;
  const formatImpact = value => `${value > 0 ? "+" : ""}${value}`;
  const needs = getTeamDraftNeeds(t).filter(need => need.deficit > 0).slice(0, 5);
  const ticker = G.draftHistory.slice(-12).reverse();
  const offers = G.draftTradeOffers || [];

  return `
    ${G.phase === "OFFSEASON" ? viewCompensatoryTracker() : ""}
    <div class="card">
      <div class="card-header">
        <span>${G.year + 1} Combine & Draft</span>
        <span class="badge">Scouting Lvl ${t.staff.scouting.level} • Interviews ${t.interviewsRemaining}/${15 + Math.floor(getGmModifier("interviews"))}</span>
      </div>
      ${!scoutingOpen
        ? `<p class="sub-meta">${G.phase === "OFFSEASON" ? "Draft weekend has concluded." : "Draft scouting opens during the February re-signing window."}</p>`
        : !draftOpen ? `<p class="sub-meta">Scouting is open. Draft selections begin in April after free agency.</p>` : ""}
      ${draftOpen ? `<p class="sub-meta">${draftComplete
        ? `All ${G.draftPicks.length} picks are complete. Remaining prospects will enter free agency.`
        : userOnClock
          ? `You are on the clock: Round ${currentPick.round}, Pick ${currentPick.pick} (#${currentPick.overall})${currentPick.isCompensatory ? " — Compensatory" : ""}.`
          : `${G.teams[currentTeamId].city} ${G.teams[currentTeamId].name} is on the clock. ${G.draftPicks.length - G.draftPickIdx} picks remain.`}</p>` : ""}
      ${draftOpen && !draftComplete ? `
        <div class="draft-controls">
          ${userOnClock
            ? `<button class="secondary" onclick="shopCurrentPick()">Shop Current Pick</button>`
            : `<button onclick="simulateDraftNextPick()">Sim Next Pick</button>
               <button class="secondary" onclick="simulateDraftToMyPick()">Sim to My Pick</button>
               <button class="secondary" onclick="simulateDraftRound()">Sim Current Round</button>`}
        </div>
        <div class="draft-needs"><b>Team needs</b> ${needs.length
          ? needs.map(need => `${need.position} (${need.deficit})`).join(" • ")
          : "No immediate positional shortages"}</div>
        ${offers.length ? `<div class="draft-offers">
          <b>CPU trade-up offers</b>
          ${offers.map(offer => `<div class="row">
            <span>${offer.teamName} offers ${offer.offeredPickOveralls.map(overall => `#${overall}`).join(" + ")} for #${offer.targetPickOverall} to draft ${offer.position} ${offer.playerName}</span>
            <button class="sm success" onclick="acceptDraftTradeOfferFromUi('${offer.id}')">Accept</button>
          </div>`).join("")}
        </div>` : ""}
        ${ticker.length ? `<div class="draft-ticker"><b>Live draft ticker</b>
          ${ticker.map(selection => `<div class="draft-ticker-item">
            <span>#${selection.overall} • R${selection.round}.${selection.pick}${selection.isCompensatory ? " COMP" : ""}</span>
            <span>${G.teams[selection.teamId].abbr} ${selection.pos} ${selection.playerName}</span>
          </div>`).join("")}
        </div>` : ""}` : ""}
      <select style="margin-bottom:8px" onchange="draftPosFilter=this.value;render()">
        ${positions.map(pos => `<option value="${pos}" ${draftPosFilter===pos?"selected":""}>Position: ${pos}</option>`).join("")}
      </select>
      <select style="margin-bottom:8px" onchange="draftRoundFilter=this.value;render()">
        <option value="ALL" ${draftRoundFilter === "ALL" ? "selected" : ""}>All projected rounds</option>
        ${[1,2,3,4,5,6,7].map(round =>
          `<option value="${round}" ${draftRoundFilter === String(round) ? "selected" : ""}>Round ${round}</option>`).join("")}
        <option value="UDFA" ${draftRoundFilter === "UDFA" ? "selected" : ""}>Undrafted prospects</option>
      </select>
      ${scoutingOpen ? list.map(p => {
        const report = getProspectScoutingReport(G.userTeamId, p.id);
        const estOvr = displayedOvr(p);
        const estPot = report ? report.potRange.join("-") : "50-99";
        const scoutingProgress = report ? report.scoutProgress : 0;
        return `
          <div class="row">
            <div>
              <div><span class="badge">${p.pos}</span> <b>#${p.consensusRank} ${p.name}</b> <span class="sub-meta">(${p.age}y)</span></div>
              <div class="sub-meta">${p.projectedRound ? `Projected Round ${p.projectedRound} • Grade ${p.draftGrade}` : `Undrafted prospect • Grade ${p.draftGrade}`} • ${p.collegeRegion || "Unknown region"}</div>
              <div class="sub-meta">Combine: ${report && report.combineUnlocked ? "Unlocked" : "Locked"} • Medical: ${report && report.medicalUnlocked && Number.isFinite(p.medicalGrade) ? p.medicalGrade : "Locked"}</div>
              ${report && report.combineUnlocked ? `<div class="sub-meta">Combine: ${p.combine.forty.toFixed(2)}s 40-yard • ${p.combine.bench} bench • ${p.combine.vert}" vert • ${p.combine.shuttle.toFixed(2)}s shuttle</div>
                <div class="sub-meta">Combine grade ${p.combine.grade} • OVR ${formatImpact(p.combine.impactOvr)} • POT ${formatImpact(p.combine.impactPot)}</div>` : ""}
              <div class="sub-meta">OVR: <b>${estOvr}</b> • POT: <b>${estPot}</b></div>
              ${report && !report.interviewed && report.qualitativeNotes.length ? `<div class="sub-meta">Scout buzz: ${visibleScoutingNotes(report.qualitativeNotes).join(" • ")}</div>` : ""}
              ${report && report.interviewed
                ? `<div class="sub-meta">Interview: ${visibleScoutingNotes(report.qualitativeNotes).join(" • ")}</div>`
                : ""}
            </div>
            <div style="display:flex;flex-direction:column;gap:4px">
              ${scoutingOpen && report && scoutingProgress < 100 ? `<button class="sm secondary" onclick="scoutProspect('${p.id}')">Private Workout (${scoutingProgress}%) ($0.5M)</button>` : report && scoutingProgress >= 100 ? `<span class="badge ovr">Fully Scouted</span>` : ""}
              ${scoutingOpen && report && !report.interviewed && t.interviewsRemaining > 0 ? `<button class="sm secondary" onclick="interviewProspect('${p.id}')">Interview ($0.5M)</button>` : report && report.interviewed ? `<span class="badge">Interviewed</span>` : ""}
              ${userOnClock && p.draftable ? `<button class="sm success" onclick="draftProspect('${p.id}')">Draft Player</button>` : ""}
            </div>
          </div>`;
      }).join("") : ""}
    </div>
  `;
}

function acceptDraftTradeOfferFromUi(offerId) {
  const offer = (G.draftTradeOffers || []).find(candidate => candidate.id === offerId);
  if (!offer || !acceptDraftTradeOffer(offerId)) return false;
  openModal(`<h3>Trade Completed!</h3><p>Sent: pick #${offer.targetPickOverall}</p>
    <p>Received: ${offer.offeredPickOveralls.map(overall => `pick #${overall}`).join(", ")}</p>
    <p>Updated cap space: ${fmtM(getTeamCapInfo(G.teams[G.userTeamId]).space)}</p>
    <button onclick="closeModal()">Close</button>`);
  return true;
}

function viewStats() {
  const categories = {
    PASS:{ label:"Passing", columns:[["CMP","passCmp"],["ATT","passAtt"],["YDS","passYds"],["TD","passTD"],["INT","ints"]],
      include:p => p.pos === "QB" || safeStat(p.stats,"passAtt") > 0 },
    RUSH:{ label:"Rushing", columns:[["ATT","rushAtt"],["YDS","rushYds"],["TD","rushTD"]],
      include:p => ["RB","QB"].includes(p.pos) || safeStat(p.stats,"rushAtt") > 0 },
    REC:{ label:"Receiving", columns:[["REC","rec"],["TGT","recTargets"],["YDS","recYds"],["TD","recTD"]],
      include:p => ["WR","TE","RB"].includes(p.pos) || safeStat(p.stats,"recTargets") > 0 },
    DEF:{ label:"Defense", columns:[["TKL","tackles"],["SACK","sacks"],["INT","defInts"]],
      include:p => ["DL","EDGE","LB","CB","S"].includes(p.pos) },
    KICK:{ label:"Kicking", columns:[["FG","fgMade"]], include:p => ["K","P"].includes(p.pos) },
    PEN:{ label:"OL / Discipline", columns:[], include:p => p.pos === "OL" || safeStat(p.stats,"penalties") > 0 }
  };
  const category = categories[statsCat] || categories.PASS;
  const columns = [["OVR","ovr"],["GP","games"], ...category.columns,
    ["PEN","penalties"],["PEN YDS","penYds"],["PEN/G","penRate"],["PEN YDS/G","penYdsRate"]];
  const teams = statsScope === "TEAM" ? [G.teams[G.userTeamId]] : G.teams;
  const pool = teams.flatMap(team => team.roster
    .filter(player => (statsScope === "TEAM" || player.squad === "ACTIVE") && category.include(player))
    .map(player => ({player, team})));
  const value = (entry, key) => {
    const stats = entry.player.stats || {}, games = safeStat(stats,"games");
    if (key === "ovr") return displayedOvr(entry.player);
    if (key === "penRate") return games ? safeStat(stats,"penalties") / games : 0;
    if (key === "penYdsRate") return games ? safeStat(stats,"penYds") / games : 0;
    return safeStat(stats,key);
  };
  const sortColumn = columns.find(([label]) => label === statsSortKey) || columns[2] || columns[0];
  pool.sort((a,b) => statsSortDirection * (value(a,sortColumn[1]) - value(b,sortColumn[1])) ||
    String(a.player.name).localeCompare(String(b.player.name)));
  const sortable = ["YDS","TD","INT","SACK","TKL","FG","PEN","PEN YDS","PEN/G","PEN YDS/G","OVR"];
  const headers = columns.map(([label]) => `<th${label === sortColumn[0] ? ` aria-sort="${statsSortDirection < 0 ? "descending" : "ascending"}"` : ""}>${
    sortable.includes(label) ? `<button class="secondary sm" onclick="sortLeagueStats('${label}')">${label}</button>` : label}</th>`).join("");
  const rows = pool.map(entry => {
    const player = entry.player;
    const id = escapeGmText(JSON.stringify(String(player.id)));
    return `<tr><td><button class="secondary sm" onclick="openPlayerModal(${id},${Number(entry.team.id)})">${escapeGmText(player.name)}</button></td>
      <td>${escapeGmText(player.pos)}</td><td>${escapeGmText(entry.team.city)} ${escapeGmText(entry.team.name)}</td>${
      columns.map(([,key]) => `<td>${key === "penRate" || key === "penYdsRate" ? value(entry,key).toFixed(1) : value(entry,key)}</td>`).join("")}</tr>`;
  }).join("");
  return `<div class="card"><div class="card-header"><span>${G.year} Season Statistics</span></div>
    <div class="grid-2" style="margin-bottom:10px"><select aria-label="Statistics scope" onchange="statsScope=this.value;render()">
      <option value="TEAM" ${statsScope === "TEAM" ? "selected" : ""}>My Team</option>
      <option value="LEAGUE" ${statsScope === "LEAGUE" ? "selected" : ""}>League Leaders (32)</option></select>
      <select aria-label="Statistics category" onchange="statsCat=this.value;render()">${Object.entries(categories).map(([key, item]) =>
        `<option value="${key}" ${statsCat === key ? "selected" : ""}>${item.label}</option>`).join("")}</select></div>
    <div style="overflow-x:auto"><table><thead><tr><th>Player</th><th>POS</th><th>Team</th>${headers}</tr></thead>
      <tbody>${rows || `<tr><td colspan="${columns.length + 3}">No statistics recorded.</td></tr>`}</tbody></table></div></div>`;
}

function sortLeagueStats(key) {
  if (statsSortKey === key) statsSortDirection *= -1;
  else { statsSortKey = key; statsSortDirection = -1; }
  render();
}

function viewLeague() {
  if (scheduleTeamId === null || !G.teams[scheduleTeamId]) scheduleTeamId = G.userTeamId;
  const selectedTeam = G.teams[scheduleTeamId];
  if (leagueView === "INJURIES") return `
    <div class="card"><div class="grid-3">
      <button class="secondary" onclick="leagueView='STANDINGS';render()">Standings</button>
      <button class="secondary" onclick="leagueView='SCHEDULE';render()">Schedule</button>
      <button class="secondary" onclick="leagueView='PLAYOFFS';render()">Playoffs</button>
    </div><select aria-label="Select team injury report" onchange="scheduleTeamId=Number(this.value);render()">
      ${G.teams.map(team => `<option value="${team.id}" ${team.id === selectedTeam.id ? "selected" : ""}>${team.city} ${team.name}</option>`).join("")}
    </select></div>${viewInjuryReport(selectedTeam)}`;
  if (leagueView === "PLAYOFFS") return viewPlayoffs();
  if (leagueView === "SCHEDULE") {
    const teamGames = G.schedule.map((games, index) => {
      const game = games.find(g => g.homeId === selectedTeam.id || g.awayId === selectedTeam.id);
      if (!game) return { week: index + 1, game: null, isByeWeek: index >= 4 && index <= 13 };
      const isHome = game.homeId === selectedTeam.id;
      const opponent = G.teams[isHome ? game.awayId : game.homeId];
      return { week: index + 1, game, isHome, opponent };
    });
    const gameCount = teamGames.filter(item => item.game).length;
    const byeCount = teamGames.filter(item => !item.game && item.isByeWeek).length;
    const unscheduledCount = teamGames.filter(item => !item.game && !item.isByeWeek).length;
    const validSchedule = gameCount === 17 && byeCount === 1 && unscheduledCount === 0;
    return `
      <div class="card">
        <div class="card-header">
          <span>Season Schedule</span>
          <span class="badge ${validSchedule ? "ovr" : "ps"}">${gameCount}/17 games • ${byeCount} bye${unscheduledCount ? ` • ${unscheduledCount} unscheduled` : ""}</span>
        </div>
        <div class="grid-3" style="margin-bottom:10px">
          <button class="secondary" onclick="leagueView='STANDINGS';render()">Standings</button>
          <button onclick="leagueView='SCHEDULE';render()">Schedule</button>
          <button class="secondary" onclick="leagueView='PLAYOFFS';render()">Playoffs</button>
          <button class="secondary" onclick="leagueView='INJURIES';render()">Injuries</button>
        </div>
        <select aria-label="Select team schedule" onchange="scheduleTeamId=Number(this.value);render()">
          ${G.teams.map(t => `<option value="${t.id}" ${t.id === selectedTeam.id ? "selected" : ""}>${t.city} ${t.name}</option>`).join("")}
        </select>
        <div class="sub-meta" style="margin:8px 0">${selectedTeam.conf} ${selectedTeam.div} • ${gameCount} scheduled games • ${byeCount} bye week${byeCount === 1 ? "" : "s"}</div>
        ${teamGames.map(item => {
          if (!item.game) {
            const label = item.isByeWeek ? "BYE" : "No game scheduled";
            return `<div class="row"><span><b>Week ${item.week}</b></span><span class="badge ${item.isByeWeek ? "ps" : ""}" ${item.isByeWeek ? "" : 'style="color:var(--red)"'}>${label}</span></div>`;
          }
          const result = item.game.played
            ? `${item.game.homeScore}-${item.game.awayScore} ${item.game.homeScore === item.game.awayScore ? "TIE" : ((item.isHome ? item.game.homeScore > item.game.awayScore : item.game.awayScore > item.game.homeScore) ? "W" : "L")}`
            : "Scheduled";
          return `
            <div class="row">
              <span><b>Week ${item.week}</b> • ${item.isHome ? "vs" : "@"} ${item.opponent.city} ${item.opponent.name}</span>
              <span class="badge">${result}</span>
            </div>`;
        }).join("")}
      </div>
    `;
  }

  const sorted = [...G.teams].sort((a,b) => (b.wins - a.wins) || ((b.pf-b.pa) - (a.pf-a.pa)));
  return `
    <div class="card">
      <div class="card-header">
        <span>32-Team Standings</span>
        <div>
          <button class="sm secondary" onclick="switchUserTeamModal()">Switch Team</button>
          <button class="sm secondary" onclick="openLeagueSettings()">League Settings</button>
          <button class="sm danger" onclick="resetCurrentSave()">Reset</button>

        </div>
      </div>
      <div class="grid-3" style="margin-bottom:10px">
        <button onclick="leagueView='STANDINGS';render()">Standings</button>
        <button class="secondary" onclick="scheduleTeamId=G.userTeamId;leagueView='SCHEDULE';render()">Schedule</button>
        <button class="secondary" onclick="leagueView='PLAYOFFS';render()">Playoffs</button>
        <button class="secondary" onclick="scheduleTeamId=G.userTeamId;leagueView='INJURIES';render()">Injuries</button>
      </div>
      ${sorted.map((t, i) => `
        <div class="row" style="${t.id===G.userTeamId?'background:rgba(56,189,248,0.1);padding:8px;border-radius:6px':''}">
          <div><b>#${i+1} ${t.city} ${t.name}</b> <span class="badge">${t.conf} ${t.div}</span>
            ${t.clinchStatus ? `<span class="badge ${t.clinchStatus === "e" ? "ps" : "ovr"}">${({ z:"z — #1 Seed", y:"y — Division", x:"x — Clinched", e:"e — Eliminated" })[t.clinchStatus]}</span>` : ""}
          </div>
          <div><b>${t.wins}-${t.losses}</b> <span class="sub-meta">(${t.pf - t.pa >= 0 ? "+" : ""}${t.pf - t.pa})</span></div>
        </div>
      `).join("")}
    </div>
  `;
}

function viewTradeHub() {
  const team = G.teams[G.userTeamId];
  const open = isTradeWindowOpen();
  const listed = new Set(G.userTradeBlock || []);
  const showValue = ensureSettingsDefaults(G).difficultyPreset !== "blind_gm";
  const players = team.roster.filter(player => player.squad === "ACTIVE")
    .sort((a, b) => displayedOvr(b) - displayedOvr(a));
  const block = G.teams.filter(candidate => candidate.id !== team.id).flatMap(candidate => {
    const rebuilding = candidate.wins + candidate.losses >= 4 &&
      candidate.wins / (candidate.wins + candidate.losses) <= 0.35;
    const capTight = getTeamCapInfo(candidate).space < getRookiePoolReserve(G, candidate.id) + 10;
    return candidate.roster.filter(player => {
      if (player.squad !== "ACTIVE" || player.onIR || player.pendingContract || player.pendingRelease) return false;
      const depth = candidate.roster.filter(member => member.squad === "ACTIVE" && member.pos === player.pos).length;
      return (capTight && getPlayerContractCapHit(player) >= 5) ||
        (rebuilding && player.age >= 28) || depth > (POS_TARGETS[player.pos] || 1);
    }).map(player => ({ team:candidate, player }));
  }).sort((a, b) => b.player.ovr - a.player.ovr).slice(0, 40);
  return `
    <div class="card">
      <div class="card-header"><span>Trade Hub</span><span class="badge ${open ? "ovr" : "ps"}">${open ? "Trade Window Open" : "Locked"}</span></div>
      ${open
        ? `<p class="sub-meta">Player and draft-pick trades are available through Week 9 and during the offseason.</p>`
        : `<div class="negotiation-indicator" data-level="unlikely"><b>Trade Deadline Passed (Reopens in Offseason)</b><div class="sub-meta">Player and draft-pick trades are locked for the rest of the season and playoffs.</div></div>`}
      <button ${open ? "" : "disabled"} onclick="openPlayerTradeModal(null)">Build Trade</button>
      ${players.map(player => `<div class="row"><span><b>${escapeGmText(player.name)}</b> • ${player.pos} • OVR ${displayedOvr(player)}${showValue ? ` • TV ${Math.round(getPlayerTradeValue(player, team))}` : ""}${listed.has(player.id) ? " • On block" : ""}</span>
        <span><button class="sm secondary" ${open ? "" : "disabled"} onclick="toggleUserTradeBlock('${player.id}')">${listed.has(player.id) ? "Remove from Block" : "Add to Trade Block"}</button>
        <button class="sm secondary" ${open ? "" : "disabled"} onclick="shopUserPlayer('${player.id}')">Shop Player</button></span></div>`).join("")}
    </div><div class="card"><div class="card-header"><span>League Trade Block</span></div>
      ${block.map(({team:owner, player}) => `<div class="row"><span>${escapeGmText(owner.city)} ${escapeGmText(owner.name)} • ${escapeGmText(player.name)} • ${player.pos} • OVR ${displayedOvr(player)}${showValue ? ` • TV ${Math.round(getPlayerTradeValue(player, team))}` : ""}</span>
        <button class="sm secondary" ${open ? "" : "disabled"} onclick="openPlayerTradeModal(null, ${owner.id}, '${player.id}')">Propose Trade</button></div>`).join("") || "<p>No players are currently listed.</p>"}</div>`;
}

function toggleUserTradeBlock(playerId) {
  const team = G.teams[G.userTeamId];
  if (!team.roster.some(player => player.id === playerId && player.squad === "ACTIVE")) return false;
  if (!Array.isArray(G.userTradeBlock)) G.userTradeBlock = [];
  if (G.userTradeBlock.includes(playerId)) G.userTradeBlock = G.userTradeBlock.filter(id => id !== playerId);
  else G.userTradeBlock.push(playerId);
  saveGame(); render(); return true;
}

function shopUserPlayer(playerId) {
  if (!isTradeWindowOpen()) return;
  const team = G.teams[G.userTeamId], player = team.roster.find(candidate =>
    candidate.id === playerId && candidate.squad === "ACTIVE" && !candidate.onIR);
  if (!player) return;
  playerShopPlayerId = player.id;
  playerShopOffers = [];
  for (const partner of G.teams.filter(candidate => candidate.id !== team.id)) {
    const outgoing = { players:[player], picks:[] };
    const picks = (partner.draftPicks || []).filter(pick => isAvailablePlayerTradePick(partner, pick))
      .sort((a, b) => getPlayerTradePickValue(b) - getPlayerTradePickValue(a));
    const players = partner.roster.filter(candidate => candidate.squad === "ACTIVE" && !candidate.onIR &&
      !candidate.pendingContract && !candidate.pendingRelease)
      .sort((a, b) => Math.abs(getPlayerTradeValue(a, partner) - getPlayerTradeValue(player, partner)) -
        Math.abs(getPlayerTradeValue(b, partner) - getPlayerTradeValue(player, partner))).slice(0, 12);
    const packages = players.map(candidate => ({ players:[candidate], picks:[] }))
      .concat(picks.map(pick => ({ players:[], picks:[pick] })));
    const incoming = packages.find(assets => tradeAssetPackages(team, partner, outgoing, assets, { preview:true }).accepted);
    if (incoming) playerShopOffers.push({ partnerId:partner.id, outgoing, incoming });
    if (playerShopOffers.length === 4) break;
  }
  renderPlayerShopOffers();
}

function renderPlayerShopOffers() {
  const team = G.teams[G.userTeamId];
  const player = team.roster.find(candidate => candidate.id === playerShopPlayerId);
  if (!player) return;
  openModal(`<h3>Shop ${escapeGmText(player.name)}</h3>
    ${playerShopOffers.map((offer, index) => {
      const partner = G.teams[offer.partnerId];
      const players = offer.incoming.players.map(candidate => {
        const id = escapeGmText(JSON.stringify(String(candidate.id)));
        return `<div><button class="sm secondary" onclick="openPlayerModal(${id}, ${partner.id}, true)">${escapeGmText(candidate.name)}</button>
          ${escapeGmText(candidate.pos)} • Age ${escapeGmText(candidate.age)} • OVR ${escapeGmText(displayedOvr(candidate))}
          • POT ${escapeGmText(displayedPot(candidate, partner.id))} • ${escapeGmText(candidate.contract.yearsLeft)} years
          • Cap ${escapeGmText(fmtM(getPlayerContractCapHit(candidate)))}</div>`;
      }).join("");
      const picks = offer.incoming.picks.map(pick =>
        `${escapeGmText(pick.year)} round ${escapeGmText(pick.round)} pick ${escapeGmText(pick.pick)}`).join(", ");
      return `<div class="row"><span>${escapeGmText(partner.city)} ${escapeGmText(partner.name)} offers ${players}${picks ? `<div>${picks}</div>` : ""}</span>
        <button class="sm" onclick="acceptPlayerShopOffer(${index})">Accept Offer</button></div>`;
    }).join("") || "<p>No qualifying offers are available.</p>"}
    <button class="secondary" onclick="closeModal()">Close</button>`);
}

function acceptPlayerShopOffer(index) {
  const offer = playerShopOffers[index];
  if (!offer) return false;
  return completeAssetTrade(G.teams[G.userTeamId], G.teams[offer.partnerId], offer.outgoing, offer.incoming);
}

function viewDepthChart() {
  const team = G.teams[G.userTeamId];
  ensureTeamGameplayState(team);
  const profile = getDefenseFrontProfile(team);
  const renderPosition = position => {
    const active = getTeamDepthOrder(team, position);
    const injuredReserve = team.roster.filter(player => player.onIR &&
      (team.depthChart[position].includes(player.id) ||
        (player.pos === position && !DEPTH_CHART_POSITIONS.some(key => team.depthChart[key].includes(player.id)))));
    const players = active.concat(injuredReserve);
    return `<section class="card"><div class="card-header"><span>${position}</span><span class="sub-meta">${players.length} players</span></div>
      ${players.map((player, index) => `<div class="row">
        <span><b>${index + 1}.</b> <button class="sm secondary" onclick="openPlayerModal(${escapeGmText(JSON.stringify(String(player.id)))}, ${team.id})">${escapeGmText(player.name)}</button> ${playerInjuryBadge(player)} • OVR ${displayedOvr(player)} • Age ${player.age}</span>
        <span><select aria-label="Assign ${escapeGmText(player.name)} depth position" style="width:auto" ${player.onIR ? "disabled" : ""} onchange="setDepthChartPosition(${team.id},'${player.id}',this.value)">
          ${DEPTH_CHART_POSITIONS.map(candidate => `<option value="${candidate}" ${candidate === position ? "selected" : ""}>${candidate}</option>`).join("")}
        </select>
        <button class="sm secondary" ${player.onIR || index === 0 ? "disabled" : ""} onclick="moveDepthChartPlayerFromUi(${team.id},'${position}','${player.id}',-1)">Move Up</button>
        <button class="sm secondary" ${player.onIR || index === active.length - 1 ? "disabled" : ""} onclick="moveDepthChartPlayerFromUi(${team.id},'${position}','${player.id}',1)">Move Down</button></span>
      </div>`).join("") || `<div class="sub-meta">No players assigned.</div>`}
    </section>`;
  };
  const specialist = (key, label) => {
    const candidates = getSubPackageCandidates(team, key);
    return `<label>${label}<select onchange="setSubPackageSpecialistFromUi('${key}',this.value)">
      <option value="">Coach default</option>${candidates.map(player =>
        `<option value="${player.id}" ${team.subPackages[key] === player.id ? "selected" : ""}>${escapeGmText(player.name)} • ${player.pos} • OVR ${displayedOvr(player)}</option>`).join("")}
    </select></label>`;
  };
  return `
    <div class="card">
      <div class="card-header"><span>Depth Chart</span><span class="badge">${profile.label} Base Front</span></div>
      <div class="grid-3">
        <button onclick="autoSortDepthChartFromUi(${team.id},'best')">Auto-Sort: Best OVR</button>
        <button class="secondary" onclick="autoSortDepthChartFromUi(${team.id},'youth')">Auto-Sort: Develop Youth</button>
        <button class="secondary" onclick="resetDepthChartFromUi(${team.id})">Reset to Coach Default</button>
      </div>
      ${isLateSeasonYouthRotationActive(team) ? `<div class="negotiation-indicator" data-level="consider" style="margin-top:10px"><b>${lateSeasonRotationLabel(team)}</b></div>` : ""}
      <label style="margin-top:10px">Late-Season Youth Rotation
        <select onchange="setLateSeasonYouthRotation(this.value)">
          <option value="auto" ${team.lateSeasonYouthRotation === "auto" ? "selected" : ""}>Auto</option>
          <option value="always" ${team.lateSeasonYouthRotation === "always" ? "selected" : ""}>Always (Weeks 15–18)</option>
          <option value="off" ${team.lateSeasonYouthRotation === "off" ? "selected" : ""}>Off</option>
        </select>
      </label>
    </div>
    <div class="card"><div class="card-header"><span>Offense</span><span class="sub-meta">${getOffensePackageProfile(team).scheme}</span></div>
      ${["QB","RB","WR","TE","OL"].map(renderPosition).join("")}</div>
    <div class="card"><div class="card-header"><span>Defense</span><span class="sub-meta">${profile.label} • ${profile.dl} DL / ${profile.lb} LB starters</span></div>
      ${["DL","LB","CB","S"].map(renderPosition).join("")}</div>
    <div class="card"><div class="card-header"><span>Special Teams</span></div>
      ${["K","P","LS"].map(renderPosition).join("")}</div>
    <div class="card">
      <div class="card-header"><span>Situational &amp; Sub-Packages</span></div>
      ${specialist("slotWR","Slot WR • 11 personnel")}
      ${specialist("thirdDownRB","3rd-Down / Receiving RB")}
      ${specialist("goalLineRB","Goal-Line / Short-Yardage RB")}
      ${specialist("nickelCB","Nickel CB")}
      ${specialist("dimeDB","Dime DB")}
      ${specialist("rushEDGE","Sub-Package Rush EDGE")}
      ${specialist("kickReturner","Kick Returner (KR)")}
      ${specialist("puntReturner","Punt Returner (PR)")}
    </div>`;
}

function lateSeasonRotationLabel(team) {
  const reason = team.clinchStatus === "e" ? "Eliminated from Playoffs" :
    team.clinchStatus === "z" ? "#1 Seed Clinched" : "Late-Season Youth Rotation";
  return `${reason} — Youth Evaluation Rotation Active`;
}

function setLateSeasonYouthRotation(mode) {
  if (!setTeamYouthRotation(G.userTeamId, mode)) return false;
  saveGame();
  render();
  return true;
}

function setDepthChartPosition(teamId, playerId, position) {
  if (!assignDepthChartPosition(teamId, playerId, position)) return false;
  saveGame();
  render();
  return true;
}

function moveDepthChartPlayerFromUi(teamId, position, playerId, direction) {
  if (!moveDepthChartPlayer(teamId, position, playerId, direction)) return false;
  saveGame();
  render();
  return true;
}

function autoSortDepthChartFromUi(teamId, mode) {
  if (!autoSortDepthChart(teamId, mode)) return false;
  saveGame();
  render();
  return true;
}

function resetDepthChartFromUi(teamId) {
  if (!resetDepthChartToCoachDefault(teamId)) return false;
  saveGame();
  render();
  return true;
}

function setSubPackageSpecialistFromUi(key, playerId) {
  if (!setSubPackageSpecialist(G.userTeamId, key, playerId)) return false;
  saveGame();
  render();
  return true;
}

function viewPlayoffs() {
  const seeds = G.playoffs ? G.playoffs.seeds : getPlayoffSeeds();
  const labels = {
    WILD_CARD: "Wild Card",
    DIVISIONAL: "Divisional Championship",
    CONFERENCE: "Conference Championship",
    LEAGUE: "League Championship"
  };
  const seedByTeamId = {};
  ["Federal", "Continental"].forEach(conf => seeds[conf].forEach(entry => {
    seedByTeamId[entry.teamId] = entry.seed;
  }));
  const fieldHtml = ["Federal", "Continental"].map(conf => `
    <div class="card" style="background:var(--card-alt)">
      <div class="card-header"><span>${conf} Playoff Seeds</span><span class="badge">7 teams</span></div>
      ${seeds[conf].map(entry => {
        const team = G.teams[entry.teamId];
        const label = entry.seed === 1
          ? `Division winner • ${G.playoffs ? "First-round bye" : "Projected bye"}`
          : entry.divisionWinner ? "Division winner" : "Wild card";
        return `<div class="row"><span><b>#${entry.seed} ${team.city} ${team.name}</b><div class="sub-meta">${label} • ${team.div} • ${team.wins}-${team.losses}</div></span></div>`;
      }).join("")}
    </div>
  `).join("");
  const bracketHtml = G.playoffs ? G.playoffs.rounds.map((round, index) => `
    <div class="card">
      <div class="card-header"><span>${labels[round[0].round]}</span><span class="badge">${round.filter(game => game.played).length}/${round.length} complete</span></div>
      ${round.map(game => {
        const home = G.teams[game.homeId];
        const away = G.teams[game.awayId];
        const result = game.played ? `${game.homeScore} – ${game.awayScore}` : "Upcoming";
        const winner = game.played ? game.winnerId : null;
        return `<div class="row"><span><b>#${seedByTeamId[game.homeId]} ${home.city} ${home.name}</b> vs <b>#${seedByTeamId[game.awayId]} ${away.city} ${away.name}</b><div class="sub-meta">${game.neutralSite ? "Neutral site" : `${home.conf} home field`}</div></span><span class="badge ${winner !== null ? "ovr" : ""}">${winner === game.homeId ? "W " : winner === game.awayId ? "L " : ""}${result}</span></div>`;
      }).join("")}
    </div>
  `).join("") : `<div class="card"><div class="sub-meta">${G.phase === "REGULAR" ? `Projected field based on standings through Week ${G.week - 1}. The bracket locks when Week 18 is complete.` : "The playoff bracket will appear when the regular season is complete."}</div></div>`;
  const championHtml = G.champions && G.champions.length ? `
    <div class="card">
      <div class="card-header"><span>League Champions</span></div>
      ${G.champions.slice(0, 5).map(champion => `<div class="row"><span>${champion.year} Champion</span><b>${G.teams[champion.teamId].city} ${G.teams[champion.teamId].name}</b></div>`).join("")}
    </div>` : "";
  return `
    <div class="card">
      <div class="card-header"><span>${G.playoffs ? `${G.year} Playoff Bracket` : "Projected Playoff Picture"}</span></div>
      <div class="grid-3" style="margin-bottom:10px">
        <button class="secondary" onclick="leagueView='STANDINGS';render()">Standings</button>
        <button class="secondary" onclick="scheduleTeamId=G.userTeamId;leagueView='SCHEDULE';render()">Schedule</button>
        <button onclick="leagueView='PLAYOFFS';render()">Playoffs</button>
      </div>
      ${G.playoffs && G.playoffs.championId !== null ? `<div class="stat-box" style="margin-bottom:10px"><div class="stat-lbl">${G.year} League Champion</div><div class="stat-num">${G.teams[G.playoffs.championId].city} ${G.teams[G.playoffs.championId].name}</div></div>` : ""}
    </div>
    ${fieldHtml}
    ${bracketHtml}
    ${championHtml}
  `;
}

function openModal(html) {
  document.getElementById("modalContent").innerHTML = html;
  document.getElementById("modalBackdrop").classList.add("open");
}

function openConfirmationModal(title, message, confirmLabel, onConfirm) {
  pendingConfirmationAction = onConfirm;
  openModal(`
    <h3>${title}</h3>
    <p>${message}</p>
    <div style="display:flex;gap:8px;justify-content:flex-end">
      <button class="secondary" onclick="resolveConfirmation(false)">Cancel</button>
      <button class="danger" onclick="resolveConfirmation(true)">${confirmLabel}</button>
    </div>
  `);
}

function resolveConfirmation(confirmed) {
  const action = pendingConfirmationAction;
  pendingConfirmationAction = null;
  closeModal();
  if (confirmed && action) return action();
}

function closeModal(e) {
  if (!e || e.target.id === "modalBackdrop") {
    pendingConfirmationAction = null;
    document.getElementById("modalBackdrop").classList.remove("open");
    if (releaseModalReturnFocus) {
      releaseModalReturnFocus.focus();
      releaseModalReturnFocus = null;
    }
  }
}

function safeStat(stats, key) {
  return stats && Number.isFinite(stats[key]) ? stats[key] : 0;
}

function playerStatColumns(pos) {
  if (pos === "QB") return [["CMP","passCmp"],["ATT","passAtt"],["YDS","passYds"],["TD","passTD"],["INT","ints"]];
  if (pos === "RB") return [["ATT","rushAtt"],["YDS","rushYds"],["TD","rushTD"],["REC","rec"],["REC YDS","recYds"]];
  if (["WR","TE"].includes(pos)) return [["REC","rec"],["TGT","recTargets"],["YDS","recYds"],["TD","recTD"]];
  if (["DL","EDGE","LB","CB","S"].includes(pos)) return [["TKL","tackles"],["SACK","sacks"],["INT","defInts"]];
  if (["K","P"].includes(pos)) return [["FG","fgMade"]];
  return [];
}

function playerStatsTable(player, team) {
  const history = Array.isArray(player.seasonStatHistory) ? player.seasonStatHistory.slice() : [];
  const current = ensureStats(player);
  if (!history.some(entry => entry.year === G.year)) {
    const teams = player.seasonStatTeams || [];
    history.push({year:G.year, team:player.seasonStatTeamsIncomplete ? "Unknown" : teams.length > 1 ? "Multiple teams" :
      teams[0] || `${team.city} ${team.name}`, stats:current});
  }
  const career = { ...ensureCareerStats(player) };
  if (player.careerStatsLastAddedYear !== G.year)
    PLAYER_STAT_KEYS.forEach(key => { career[key] = safeStat(career,key) + safeStat(current,key); });
  const columns = playerStatColumns(player.pos);
  const cells = stats => {
    const games = safeStat(stats,"games"), penalties = safeStat(stats,"penalties"), yards = safeStat(stats,"penYds");
    return `<td>${games}</td>${columns.map(([,key]) => `<td>${safeStat(stats,key)}</td>`).join("")}
      <td>${penalties}</td><td>${yards}</td><td>${(games ? penalties / games : 0).toFixed(1)}</td><td>${(games ? yards / games : 0).toFixed(1)}</td>`;
  };
  return `<div class="card"><h4>Season statistics</h4><div style="overflow-x:auto"><table>
    <thead><tr><th>Season</th><th>Team</th><th>GP</th>${columns.map(([label]) => `<th>${label}</th>`).join("")}
      <th>PEN</th><th>PEN YDS</th><th>PEN/G</th><th>PEN YDS/G</th></tr></thead>
    <tbody>${history.map(entry => `<tr><td>${escapeGmText(entry.year)}</td><td>${escapeGmText(entry.team || "Unknown")}</td>${cells(entry.stats)}</tr>`).join("")}</tbody>
    <tfoot><tr style="font-weight:bold"><td colspan="2">Career</td>${cells(career)}</tr></tfoot></table></div></div>`;
}

function playerRatingsHtml(player, team) {
  ensurePlayerBaselineRatings(player);
  const settings = ensureSettingsDefaults(G);
  const visible = !player.isMaskedSleeper && (settings.showExactOvr === "all" ||
    (settings.showExactOvr === "own_roster" && team.id === G.userTeamId));
  const keys = ["SPD","AGI","STR","STA","AWR", ...(settings.revealDurability ? ["DUR"] : []),
    ...(DETAIL_POSITION_RATINGS[player.pos] || [])];
  const injury = player.injury && player.injury.playingThrough ? player.injury : null;
  const affected = injury && (injury.bodyArea === "lower_soft" || injury.bodyArea === "lower_impact"
    ? ["SPD","AGI"] : injury.bodyArea === "upper" ? ["STR","THP","PBK","RBK"] : []);
  const rows = keys.map(key => {
    const rating = key === "DUR" && Number.isFinite(player.durability) ? player.durability : player.detailRatings[key];
    const value = Math.max(40, Math.min(99, Math.round(rating)));
    const delta = value - Math.round(player.baselineRatings[key]);
    const dip = visible && injury && affected.includes(key) ? Math.min(value - 40, injury.gamePenalty || 3) : 0;
    return `<div class="row"><span>${key}</span><span>${visible ? `${value} <span style="color:var(--${delta > 0 ? "green" : delta < 0 ? "red" : "muted"})">${delta > 0 ? "+" : ""}${delta}</span>${dip ? ` <span class="badge">Playing through -${dip}</span>` : ""}` : "Hidden"}</span></div>`;
  }).join("");
  const snaps = safeStat(player.stats,"snaps");
  const games = Math.max(0, team.wins + team.losses);
  const share = games ? Math.min(100, Math.round(snaps / (games * 65) * 100)) : 0;
  return `<div class="card"><h4>Attributes</h4>${rows}<p>Season snaps: ${snaps} (${share}% estimated share)</p></div>`;
}

function playerLedgerHtml(player) {
  const rows = getPlayerContractLedger(player,G);
  const money = value => value === null ? "—" : fmtM(value);
  return `<div class="card"><h4>Contract ledger</h4><p class="sub-meta">Future release values are estimates; void bonuses accelerate in the first void year.</p>
    <div style="overflow-x:auto"><table><thead><tr><th>Year</th><th>Base Salary</th><th>Prorated Bonus</th><th>Total Cap Hit</th>
      <th>Pre-June-1 Dead</th><th>Pre-June-1 Savings</th><th>Post-June-1 Dead</th><th>Post-June-1 Savings</th><th>Next-year Dead</th></tr></thead>
    <tbody>${rows.map(row => `<tr><td>${row.year}${row.isVoidYear ? " (void)" : ""}</td><td>${money(row.baseSalary)}</td>
      <td>${money(row.proratedBonus)}</td><td>${money(row.totalCapHit)}</td><td>${money(row.preJuneDead)}</td>
      <td>${money(row.preJuneSavings)}</td><td>${money(row.postJuneDead)}</td><td>${money(row.postJuneSavings)}</td><td>${money(row.postJuneNext)}</td></tr>`).join("")}</tbody></table></div></div>`;
}

function openPlayerModal(playerId, teamId = G.userTeamId, returnToShop = false) {
  const t = G.teams.find(team => team.id === teamId);
  if (!t) return;
  const p = t.roster.find(x => x.id === playerId);
  if (!p) return;
  const own = t.id === G.userTeamId;
  const playerIdArgument = escapeGmText(JSON.stringify(String(p.id)));
  const settings = ensureSettingsDefaults(G);
  const ratingsVisible = !p.isMaskedSleeper && (settings.showExactOvr === "all" ||
    (settings.showExactOvr === "own_roster" && own));
  const existingVoidYears = p.contract.voidYears || 0;
  const minimumVoidYears = p.contract.yearsLeft === 1 && existingVoidYears === 0 ? 1 : 0;
  const restructureTerms = own ? getRestructureTerms(p, t, minimumVoidYears) : { reason:"Not your player." };
  ensurePlayerAccolades(p);
  ensureStats(p);

  openModal(`
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
      <h3 style="margin:0">${escapeGmText(p.name)}</h3>
      <span class="badge">${escapeGmText(p.pos)} • ${escapeGmText(p.squad)}</span>
    </div>
    <div class="grid-3" style="margin-bottom:10px">
      <div class="stat-box"><div class="stat-lbl">OVR / POT</div><div class="stat-num">${displayedOvr(p)} / ${ratingsVisible ? p.pot : "?"}</div></div>
      <div class="stat-box"><div class="stat-lbl">Age</div><div class="stat-num">${escapeGmText(p.age)}</div></div>
      <div class="stat-box"><div class="stat-lbl">Penalties</div><div class="stat-num">${safeStat(p.stats,"penalties")} (${safeStat(p.stats,"penYds")}y)</div></div>
    </div>
    ${G.settings.showExactOvr === "all" && !p.isMaskedSleeper && getEffectiveOvr(p) !== p.ovr ? `<p>Effective OVR this season: ${getEffectiveOvr(p)} (base ${p.ovr})</p>` : ""}
    ${visiblePlayerTraits(p.traits).length ? `<p>Traits: ${visiblePlayerTraits(p.traits).map(escapeGmText).join(", ")}</p>` : ""}
    ${G.settings.revealDurability && ratingsVisible ? `<p>Durability: ${p.durability}</p>` : ""}
    ${G.settings.revealMotivation && p.motivationArchetype ? `<p>Motivation: ${escapeGmText(p.motivationArchetype)}</p>` : ""}
    <div class="card"><b>Career Accolades</b><p>MVP ${p.mvps} | OPOY ${p.opoys} | DPOY ${p.dpoys} | OROY ${p.oroys} | DROY ${p.droys} | CPOY ${p.cpoys}</p>
      <p>First All-League ${p.allLeagueFirst} | Second All-League ${p.allLeagueSecond} | All-Star ${p.allStarSelections} | Championships ${p.championships}</p></div>
    ${playerRatingsHtml(p,t)}
    ${playerStatsTable(p,t)}
    ${playerLedgerHtml(p)}

    <div style="display:flex;flex-direction:column;gap:8px">
      ${own ? `
      ${p.squad === "ROOKIE" && G.offseasonStage === "FINAL_ROSTER"
        ? `<button class="success" onclick="assignDraftedRookie(${playerIdArgument}, 'ACTIVE')">Assign to 53-Man Active Roster</button>
           <button class="secondary" onclick="assignDraftedRookie(${playerIdArgument}, 'PS')">Assign to 16-Man Practice Squad</button>`
        : p.squad === "ROOKIE"
          ? `<p class="sub-meta">This drafted player remains on the offseason roster until the final roster period.</p>`
        : p.onIR ? `<p class="sub-meta">Activate this player from IR in the injury report.</p>`
        : `<button class="secondary" onclick="toggleSquad(${playerIdArgument})">
            ${p.squad === "PS" ? "Promote to 53-Man Active Roster" : "Demote to 16-Man Practice Squad"}
          </button>`}
      ${!restructureTerms.reason ? `<label>Additional void years
        <input id="restructureVoidYears" type="number" min="${minimumVoidYears}" max="${4 - existingVoidYears}" step="1" value="${minimumVoidYears}">
        </label><button class="success" onclick="submitPlayerRestructure(${playerIdArgument})">Restructure Base / Roster Bonus</button>` : ""}
      ${G.phase === "CONTRACT_DECISIONS" && p.squad === "ACTIVE" && !p.pendingContract && !p.pendingRelease
        ? `<button class="secondary" onclick="openFreeAgentNegotiationModal(${playerIdArgument}, true)">Negotiate Extension</button>` : ""}
      ${p.squad === "ACTIVE" && isTradeWindowOpen()
        ? `<button class="secondary" onclick="openPlayerTradeModal(${playerIdArgument})">Propose Player Trade</button>
          <button class="secondary" onclick="toggleUserTradeBlock(${playerIdArgument});closeModal()">Add to Trade Block / Remove</button>
          <button class="secondary" onclick="shopUserPlayer(${playerIdArgument})">Shop Player</button>` : ""}
      <button class="danger" onclick="openReleasePreview(${playerIdArgument})">Release Player</button>
      ` : ""}
      ${returnToShop ? `<button class="secondary" onclick="renderPlayerShopOffers()">Back to Offers</button>` : ""}
      <button class="secondary" onclick="closeModal()">Close</button>
    </div>
  `);
}

function openPlayerTradeModal(playerId, partnerId, incomingId) {
  if (!isTradeWindowOpen()) return;
  const team = G.teams[G.userTeamId];
  const partner = G.teams.find(candidate => candidate.id === partnerId && candidate.id !== team.id) ||
    G.teams.find(candidate => candidate.id !== team.id);
  const showValue = ensureSettingsDefaults(G).difficultyPreset !== "blind_gm";
  const assets = (owner, side) => {
    const players = owner.roster.filter(player => player.squad === "ACTIVE" && !player.onIR &&
      !player.pendingContract && !player.pendingRelease).sort((a, b) => displayedOvr(b) - displayedOvr(a));
    const picks = (owner.draftPicks || []).filter(pick => isAvailablePlayerTradePick(owner, pick));
    return players.map(player => `<label class="row"><span><input type="checkbox" data-trade-side="${side}" data-trade-kind="player"
      value="${escapeGmText(player.id)}" ${(side === "out" && player.id === playerId) || (side === "in" && player.id === incomingId) ? "checked" : ""} onchange="updateTradeMeter(${partner.id})">
      ${escapeGmText(player.name)} • ${player.pos} • OVR ${displayedOvr(player)}</span>
      ${showValue ? `<span class="badge">TV ${Math.round(getPlayerTradeValue(player, partner))}</span>` : ""}</label>`).join("") +
      picks.map(pick => `<label class="row"><span><input type="checkbox" data-trade-side="${side}" data-trade-kind="pick"
        value="${escapeGmText(getPlayerTradePickKey(pick))}" onchange="updateTradeMeter(${partner.id})">
        ${pick.year} Round ${pick.round} Pick ${pick.pick}${pick.isCompensatory ? " (Compensatory)" : ""}</span>
        ${showValue ? `<span class="badge">TV ${Math.round(getPlayerTradePickValue(pick))}</span>` : ""}</label>`).join("");
  };
  openModal(`<h3>Build Trade</h3>
    <label>Trade partner<select onchange="openPlayerTradeModal(null, Number(this.value))">
      ${G.teams.filter(candidate => candidate.id !== team.id).map(candidate =>
        `<option value="${candidate.id}" ${candidate.id === partner.id ? "selected" : ""}>${escapeGmText(candidate.city)} ${escapeGmText(candidate.name)}</option>`).join("")}
    </select></label>
    ${showValue ? `<div id="tradeBalance" class="negotiation-indicator" aria-live="polite"></div>` : ""}
    <h4>Your Offer</h4><div style="max-height:24vh;overflow:auto">${assets(team, "out")}</div>
    <h4>Their Offer</h4><div style="max-height:24vh;overflow:auto">${assets(partner, "in")}</div>
    <label><input id="tradePostJune1" type="checkbox" ${getPostJune1CutsRemaining(team) === 0 ? "disabled" : ""}>
      Post-June 1 designation for the first selected player (${getPostJune1CutsRemaining(team)}/2 remaining)</label>
    <button onclick="confirmPlayerTrade(${partner.id})">Review Trade</button>
    <button class="secondary" onclick="closeModal()">Cancel</button>`);
  if (showValue) updateTradeMeter(partner.id);
}

function selectedTradePackage(owner, side) {
  const inputs = Array.from(document.querySelectorAll(`[data-trade-side="${side}"]:checked`));
  const values = kind => new Set(inputs.filter(input => input.dataset.tradeKind === kind).map(input => input.value));
  const players = values("player"), picks = values("pick");
  return { players:owner.roster.filter(player => players.has(String(player.id))),
    picks:(owner.draftPicks || []).filter(pick => picks.has(getPlayerTradePickKey(pick))) };
}

function updateTradeMeter(partnerId) {
  const team = G.teams[G.userTeamId], partner = G.teams[partnerId];
  const meter = document.getElementById("tradeBalance");
  if (!meter || !partner) return;
  const value = assets => Math.round(assets.players.reduce((sum, player) =>
    sum + getPlayerTradeValue(player, partner), 0) +
    assets.picks.reduce((sum, pick) => sum + getPlayerTradePickValue(pick), 0));
  const yours = value(selectedTradePackage(team, "out"));
  const theirs = value(selectedTradePackage(partner, "in"));
  const progress = yours + theirs ? Math.round(yours * 100 / (yours + theirs)) : 50;
  meter.innerHTML = `<b>Your Offer: ${yours} TV / Their Offer: ${theirs} TV</b>
    <div class="negotiation-meter"><div class="negotiation-meter-fill" role="meter" aria-valuemin="0"
      aria-valuemax="100" aria-valuenow="${progress}" style="width:${progress}%"></div></div>`;
}

function tradeAssetsText(assets) {
  return assets.players.map(player => escapeGmText(player.name)).concat(assets.picks.map(pick =>
    `${pick.year} round ${pick.round} pick ${pick.pick}`)).join(", ") || "None";
}

function confirmAssetTrade(team, partner, outgoing, incoming, options = {}) {
  const preview = tradeAssetPackages(team, partner, outgoing, incoming, { ...options, preview:true });
  if (!preview.accepted) { alert(preview.reason); return false; }
  const sent = tradeAssetsText(outgoing), received = tradeAssetsText(incoming);
  openConfirmationModal("Confirm Player Trade",
    `Send ${sent}; receive ${received}${options.postJune1 ? " with a Post-June 1 designation" : ""}?`,
    "Submit Trade", () => completeAssetTrade(team, partner, outgoing, incoming, options));
  return true;
}

function completeAssetTrade(team, partner, outgoing, incoming, options = {}) {
  const sent = tradeAssetsText(outgoing), received = tradeAssetsText(incoming);
  const result = tradeAssetPackages(team, partner, outgoing, incoming, options);
  if (!result.accepted) { alert(result.reason); return false; }
  saveGame(); render();
  openModal(`<h3>Trade Completed!</h3><p>Sent: ${sent}</p><p>Received: ${received}</p>
    <p>Updated cap space: ${fmtM(getTeamCapInfo(team).space)}</p>
    <button onclick="closeModal()">Close</button>`);
  return true;
}

function confirmPlayerTrade(partnerId) {
  const team = G.teams[G.userTeamId], partner = G.teams[partnerId];
  if (!partner) return false;
  return confirmAssetTrade(team, partner, selectedTradePackage(team, "out"),
    selectedTradePackage(partner, "in"), { postJune1:document.getElementById("tradePostJune1").checked });
}

function submitPlayerRestructure(playerId) {
  const team = G.teams[G.userTeamId];
  const player = team.roster.find(candidate => candidate.id === playerId);
  const voidYears = Number(document.getElementById("restructureVoidYears").value);
  const terms = getRestructureTerms(player, team, voidYears);
  if (terms.reason) { alert(terms.reason); return false; }
  const projected = { ...player, contract:projectRestructuredContract(player.contract, terms, voidYears) };
  const state = { year:G.year, phase:G.phase, teams:[{ roster:[projected],
    playerCashPayments:team.playerCashPayments || [] }] };
  const ledger = getPlayerContractLedger(projected, state);
  const years = ledger.map(entry => `${entry.year}${entry.isVoidYear ? " (void)" : ""}: cap ${fmtM(entry.totalCapHit)}, proration ${fmtM(entry.proratedBonus)}, remaining prorated dead cap ${fmtM(ledger.filter(next => next.year >= entry.year).reduce((sum, next) => sum + next.proratedBonus, 0))}`).join("<br>");
  openConfirmationModal("Confirm restructure",
    `Convert ${fmtM(terms.convertible)}; current-year cap space saved: ${fmtM(terms.savings)}.<br>Annual restructures remaining: 1/1 → 0/1.<br>${years}`,
    "Restructure", () => restructureContract(playerId, voidYears));
  return true;
}

function openReleasePreview(playerId, postJune1 = false) {
  const team = G.teams[G.userTeamId];
  const player = team.roster.find(candidate => candidate.id === playerId);
  if (!player) return;
  const practice = player.squad === "PS";
  const dead = practice ? { currentHit:0.3, totalAccel:0, postJuneNow:0, postJuneNext:0 } : getCutDeadCap(player);
  const canPostJune = player.squad === "ACTIVE" && getPostJune1CutsRemaining(team) > 0 &&
    (player.contract.yearsLeft > 1 || player.contract.voidYears > 0);
  if (!canPostJune) postJune1 = false;
  const selectedDead = postJune1 ? dead.postJuneNow : dead.totalAccel;
  const id = JSON.stringify(playerId).replace(/"/g, "&quot;");
  openModal(`<h3>Confirm release</h3>
    <p>Release ${escapeGmText(player.name)}? Current cap hit: ${fmtM(dead.currentHit)}.</p>
    <p>Pre-June 1 dead cap: ${fmtM(dead.totalAccel)}; Post-June 1 dead cap: ${fmtM(dead.postJuneNow)} current / ${fmtM(dead.postJuneNext)} next year.</p>
    ${canPostJune ? `<label>Designation <select onchange="openReleasePreview(${id}, this.value === 'post')">
      <option value="pre" ${postJune1 ? "" : "selected"}>Pre-June 1</option>
      <option value="post" ${postJune1 ? "selected" : ""}>Post-June 1 (${getPostJune1CutsRemaining(team)} remaining)</option></select></label>` : ""}
    <p>Current-year cap space saved: ${fmtM(dead.currentHit - selectedDead)}.
    ${!practice && getAccruedSeasons(player) < 4 ? "Subject to waivers." : "Enters free agency."}</p>
    <button class="danger" onclick="cutPlayer(${id}, ${postJune1})">Confirm Release</button>
    <button class="secondary" onclick="closeModal()">Cancel</button>`);
}

function switchUserTeamModal() {
  openModal(`
    <h3>Select Controlled Franchise</h3>
    <div style="max-height:55vh;overflow-y:auto">
      ${G.teams.map(t => `
        <div class="row" onclick="G.userTeamId=${t.id};saveGame();closeModal();render()" style="cursor:pointer">
          <span>${t.city} ${t.name}</span>
          <span class="badge">${t.wins}-${t.losses}</span>
        </div>
      `).join("")}
    </div>
  `);
}

render();

