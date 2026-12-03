let currentTab = "hub";
let rosterFilter = "ALL";
let rosterSort = "ovr";
let draftPosFilter = "ALL";

function switchTab(tab) {
  currentTab = tab;
  document.querySelectorAll(".tab-btn").forEach(b => b.classList.toggle("active", b.dataset.tab === tab));
  render();
}

function jumpToPlayer(teamId, playerId) {
  if (teamId !== G.userTeamId) {
    const t = G.teams[teamId];
    const p = t.roster.find(x => x.id === playerId);
    if (p) openModal(`<h3>${p.name} (${t.name})</h3><p>${p.pos} • Age ${p.age} • OVR ${p.ovr}</p><p>Season Penalties: <b>${p.stats.penalties}</b> (${p.stats.penYds} yds)</p><button onclick="closeModal()">Close</button>`);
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
  const cap = getTeamCapInfo(t);
  document.getElementById("hdrTeamName").textContent = `${t.city} ${t.name} (${t.wins}-${t.losses})`;
  document.getElementById("hdrMeta").textContent = `${G.year} • ${G.week <= 18 ? "Week " + G.week : "Offseason"} • Cash ${fmtM(t.cash)}`;
  const capEl = document.getElementById("hdrCapSpace");
  capEl.textContent = fmtM(cap.space);
  capEl.className = "cap-val " + (cap.space < 0 ? "cap-neg" : "");
}

function render() {
  if (!G) return;
  renderHeader();
  const main = document.getElementById("appMain");
  if (currentTab === "hub") main.innerHTML = viewHub();
  else if (currentTab === "roster") main.innerHTML = viewRoster();
  else if (currentTab === "finances") main.innerHTML = viewFinances();
  else if (currentTab === "draft") main.innerHTML = viewDraft();
  else if (currentTab === "league") main.innerHTML = viewLeague();
}

function viewHub() {
  const t = G.teams[G.userTeamId];
  const ratings = getTeamUnitRatings(t);
  const activeCount = t.roster.filter(p => p.squad === "ACTIVE").length;
  const psCount = t.roster.filter(p => p.squad === "PS").length;

  let nextMatchHtml = "";
  if (G.week <= 18) {
    const g = G.schedule[G.week - 1].find(x => x.homeId === G.userTeamId || x.awayId === G.userTeamId);
    const opp = G.teams[g.homeId === G.userTeamId ? g.awayId : g.homeId];
    const loc = g.homeId === G.userTeamId ? "vs" : "@";
    nextMatchHtml = `
      <div class="card">
        <div class="card-header"><span>Week ${G.week} Matchup</span><span class="badge">${loc} ${opp.city} ${opp.name} (${opp.wins}-${opp.losses})</span></div>
        <button style="width:100%" onclick="simWeek()">Simulate Week ${G.week}</button>
      </div>`;
  } else {
    nextMatchHtml = `
      <div class="card">
        <div class="card-header"><span>Offseason Hub</span><span class="badge">${G.year + 1} Prep</span></div>
        <p style="color:var(--muted);margin-top:0">Season complete! Cap rollover applied. Scout and draft rookies in the <b>Draft</b> tab or upgrade facilities in <b>Cap/Org</b>.</p>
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
    ${nextMatchHtml}
    <div class="card">
      <div class="card-header"><span>Team Snapshot</span><span>Active: ${activeCount}/53 • PS: ${psCount}/16</span></div>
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
      ${G.news.slice(0,4).map(n => `<div class="row" style="font-size:12px">${n}</div>`).join("")}
    </div>
  `;
}

function viewRoster() {
  const t = G.teams[G.userTeamId];
  let list = [...t.roster];
  if (rosterFilter === "PS") list = list.filter(p => p.squad === "PS");
  else if (rosterFilter !== "ALL") list = list.filter(p => p.squad === "ACTIVE" && p.pos === rosterFilter);

  list.sort((a,b) => {
    if (rosterSort === "ovr") return b.ovr - a.ovr;
    if (rosterSort === "cap") return (b.contract.baseSalary + b.contract.proratedBonus) - (a.contract.baseSalary + a.contract.proratedBonus);
    if (rosterSort === "pen") return b.stats.penalties - a.stats.penalties;
    return a.age - b.age;
  });

  const positions = ["ALL","PS","QB","RB","WR","TE","OL","DL","LB","CB","S","K","P","LS"];
  return `
    <div class="card">
      <div class="grid-2" style="margin-bottom:8px">
        <select onchange="rosterFilter=this.value;render()">
          ${positions.map(pos => `<option value="${pos}" ${rosterFilter===pos?"selected":""}>Filter: ${pos === "PS" ? "Practice Squad (16)" : pos}</option>`).join("")}
        </select>
        <select onchange="rosterSort=this.value;render()">
          <option value="ovr" ${rosterSort==="ovr"?"selected":""}>Sort: Overall</option>
          <option value="cap" ${rosterSort==="cap"?"selected":""}>Sort: Cap Hit</option>
          <option value="pen" ${rosterSort==="pen"?"selected":""}>Sort: Penalties</option>
          <option value="age" ${rosterSort==="age"?"selected":""}>Sort: Age</option>
        </select>
      </div>
      ${list.map(p => {
        const capHit = round1(p.contract.baseSalary + p.contract.proratedBonus);
        return `
          <div class="row" id="row_${p.id}" onclick="openPlayerModal('${p.id}')" style="cursor:pointer">
            <div>
              <div>
                <span class="badge">${p.pos}</span>
                ${p.squad === "PS" ? `<span class="badge ps">PS</span>` : ""}
                <b>${p.name}</b> <span style="color:var(--muted);font-size:12px">(${p.age}y)</span>
              </div>
              <div style="font-size:11px;color:var(--muted);margin-top:2px">
                Cap: ${fmtM(capHit)} (${p.contract.yearsLeft}y) • Bonus: ${fmtM(p.contract.proratedBonus)}/yr • Flags: ${p.stats.penalties} (${p.stats.penYds}y)
              </div>
            </div>
            <div style="text-align:right">
              <span class="badge ovr">${p.ovr}</span>
              <span class="badge pot">${p.pot}</span>
            </div>
          </div>`;
      }).join("")}
    </div>
  `;
}

function viewFinances() {
  const t = G.teams[G.userTeamId];
  const cap = getTeamCapInfo(t);
  return `
    <div class="card">
      <div class="card-header"><span>${G.year} Salary Cap & Rollover</span></div>
      <div class="row"><span>League Base Cap (Revenue Indexed)</span><b>${fmtM(cap.baseCap)}</b></div>
      <div class="row"><span>Prior Year Cap Rollover</span><b style="color:var(--green)">+${fmtM(cap.rollover)}</b></div>
      <div class="row"><span>Effective Team Cap</span><b>${fmtM(cap.effectiveCap)}</b></div>
      <div class="row"><span>Active 53-Man Commitments</span><span>${fmtM(cap.activeCap)}</span></div>
      <div class="row"><span>Practice Squad (16)</span><span>${fmtM(cap.psCap)}</span></div>
      <div class="row"><span>Current Year Dead Cap</span><span style="color:var(--red)">${fmtM(cap.deadCapCurrent)}</span></div>
      <div class="row"><span>Next Year Dead Cap (Post-June 1)</span><span style="color:var(--yellow)">${fmtM(cap.deadCapNext)}</span></div>
      <div class="row"><span><b>Available Cap Space (Rolls Over)</b></span><b style="color:${cap.space>=0?'var(--green)':'var(--red)'}">${fmtM(cap.space)}</b></div>
    </div>
    <div class="card">
      <div class="card-header"><span>Stadium & Owner Cash (${fmtM(t.cash)})</span></div>
      <div class="row"><span>Venue</span><b>${t.stadium.name} (Tier ${t.stadium.tier})</b></div>
      <div class="row"><span>Capacity</span><span>${t.stadium.capacity.toLocaleString()} seats</span></div>
      <div style="display:flex;gap:8px;margin-top:8px">
        ${t.stadium.tier === 1 ? `<button class="secondary" style="flex:1" onclick="upgradeStadium('REMODEL')">Remodel ($45M)</button>` : ""}
        ${t.stadium.tier < 3 ? `<button class="success" style="flex:1" onclick="upgradeStadium('NEW_DOME')">Build Dome ($110M)</button>` : `<span class="badge">Max Tier Modern Dome</span>`}
      </div>
    </div>
    <div class="card">
      <div class="card-header"><span>Coaching & Scouting Staff</span></div>
      <div class="row">
        <div><b>HC ${t.staff.hc.name}</b><div class="sub-meta">RTG ${t.staff.hc.rating} • ${fmtM(t.staff.hc.salary)}/yr</div></div>
        <button class="sm secondary" onclick="hireStaff('hc')">Upgrade ($8M)</button>
      </div>
      <div class="row">
        <div><b>OC ${t.staff.oc.name}</b><div class="sub-meta">RTG ${t.staff.oc.rating} • ${fmtM(t.staff.oc.salary)}/yr</div></div>
        <button class="sm secondary" onclick="hireStaff('oc')">Upgrade ($4M)</button>
      </div>
      <div class="row">
        <div><b>DC ${t.staff.dc.name}</b><div class="sub-meta">RTG ${t.staff.dc.rating} • ${fmtM(t.staff.dc.salary)}/yr</div></div>
        <button class="sm secondary" onclick="hireStaff('dc')">Upgrade ($4M)</button>
      </div>
      <div class="row">
        <div><b>Scouting Dept Level ${t.staff.scouting.level}/5</b><div class="sub-meta">Reveals true rookie ratings</div></div>
