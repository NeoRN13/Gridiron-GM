const TEAMS_DATA = [
  { city:"Buffalo", name:"Bills", conf:"AFC", div:"East", mkt:1.1 },
  { city:"Miami", name:"Dolphins", conf:"AFC", div:"East", mkt:1.4 },
  { city:"New England", name:"Patriots", conf:"AFC", div:"East", mkt:1.5 },
  { city:"New York", name:"Jets", conf:"AFC", div:"East", mkt:1.9 },
  { city:"Baltimore", name:"Ravens", conf:"AFC", div:"North", mkt:1.2 },
  { city:"Cincinnati", name:"Bengals", conf:"AFC", div:"North", mkt:1.0 },
  { city:"Cleveland", name:"Browns", conf:"AFC", div:"North", mkt:1.1 },
  { city:"Pittsburgh", name:"Steelers", conf:"AFC", div:"North", mkt:1.2 },
  { city:"Houston", name:"Texans", conf:"AFC", div:"South", mkt:1.5 },
  { city:"Indianapolis", name:"Colts", conf:"AFC", div:"South", mkt:1.1 },
  { city:"Jacksonville", name:"Jaguars", conf:"AFC", div:"South", mkt:0.95 },
  { city:"Tennessee", name:"Titans", conf:"AFC", div:"South", mkt:1.05 },
  { city:"Denver", name:"Broncos", conf:"AFC", div:"West", mkt:1.3 },
  { city:"Kansas City", name:"Chiefs", conf:"AFC", div:"West", mkt:1.15 },
  { city:"Las Vegas", name:"Raiders", conf:"AFC", div:"West", mkt:1.35 },
  { city:"Los Angeles", name:"Chargers", conf:"AFC", div:"West", mkt:1.7 },
  { city:"Dallas", name:"Cowboys", conf:"NFC", div:"East", mkt:1.95 },
  { city:"New York", name:"Giants", conf:"NFC", div:"East", mkt:1.9 },
  { city:"Philadelphia", name:"Eagles", conf:"NFC", div:"East", mkt:1.6 },
  { city:"Washington", name:"Commanders", conf:"NFC", div:"East", mkt:1.5 },
  { city:"Chicago", name:"Bears", conf:"NFC", div:"North", mkt:1.75 },
  { city:"Detroit", name:"Lions", conf:"NFC", div:"North", mkt:1.25 },
  { city:"Green Bay", name:"Packers", conf:"NFC", div:"North", mkt:0.9 },
  { city:"Minnesota", name:"Vikings", conf:"NFC", div:"North", mkt:1.25 },
  { city:"Atlanta", name:"Falcons", conf:"NFC", div:"South", mkt:1.45 },
  { city:"Carolina", name:"Panthers", conf:"NFC", div:"South", mkt:1.1 },
  { city:"New Orleans", name:"Saints", conf:"NFC", div:"South", mkt:1.0 },
  { city:"Tampa Bay", name:"Buccaneers", conf:"NFC", div:"South", mkt:1.2 },
  { city:"Arizona", name:"Cardinals", conf:"NFC", div:"West", mkt:1.35 },
  { city:"Los Angeles", name:"Rams", conf:"NFC", div:"West", mkt:1.75 },
  { city:"San Francisco", name:"49ers", conf:"NFC", div:"West", mkt:1.7 },
  { city:"Seattle", name:"Seahawks", conf:"NFC", div:"West", mkt:1.35 }
];

const POS_TARGETS = { QB:3, RB:4, WR:6, TE:3, OL:9, DL:8, LB:7, CB:6, S:4, K:1, P:1, LS:1 };
const FIRST_NAMES = ["Jalen","Marcus","Devon","Trey","Caleb","Bryce","Drake","Derrick","Aidan","Micah","Justin","Tyreek","CeeDee","Puka","Amon-Ra","Brock","Sauce","Patrick","Lamar","Josh","Bijan","Jahmyr","Maxx","Nick","Fred","Roquan","Kyle","Trent","Penei","Creed","Zack","Quenton","Myles","TJ","Chris","Dexter","Jaire","Pat","Derek","Antoine","Jessie","Budda","Evan","Tyler","Jake","Cam","Cole","Sam","Will","Jordan","DeVonta","Garrett","Malik","Rome","Marvin","Joe","Tua","Dak","Jared","Baker"];
const LAST_NAMES = ["Carter","Williams","Smith","Johnson","Brown","Jones","Davis","Miller","Wilson","Moore","Taylor","Anderson","Thomas","Jackson","White","Harris","Martin","Thompson","Garcia","Martinez","Robinson","Clark","Rodriguez","Lewis","Lee","Walker","Hall","Allen","Young","Hernandez","King","Wright","Lopez","Hill","Scott","Green","Adams","Baker","Gonzalez","Nelson","Mitchell","Perez","Roberts","Turner","Phillips","Campbell","Parker","Evans","Edwards","Collins","Stewart","Sanchez","Morris","Rogers","Reed","Cook","Morgan","Bell","Murphy","Bailey"];

let G = null;
const rand = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
const pick = arr => arr[Math.floor(Math.random() * arr.length)];
const round1 = n => Math.round(n * 10) / 10;
const fmtM = n => (n < 0 ? "-$" : "$") + Math.abs(n).toFixed(1) + "M";

function genPlayer(pos, isRookie = false, tier = "depth") {
  const age = isRookie ? rand(21, 23) : rand(22, 33);
  let baseOvr = tier === "star" ? rand(84, 93) : tier === "starter" ? rand(73, 81) : rand(58, 71);
  if (isRookie) baseOvr = rand(56, 79);
  const pot = Math.min(99, baseOvr + (age <= 24 ? rand(6, 20) : age <= 27 ? rand(1, 7) : 0));

  const yrs = isRookie ? 4 : rand(1, 4);
  const aav = isRookie ? round1(0.9 + (baseOvr - 55) * 0.12) :
              baseOvr >= 88 ? round1(rand(16, 25)) :
              baseOvr >= 81 ? round1(rand(7, 13)) :
              baseOvr >= 75 ? round1(rand(2.2, 5.0)) : round1(rand(0.9, 1.5));
  const totalVal = round1(aav * yrs);
  const bonusTotal = round1(totalVal * (isRookie ? 0.45 : rand(25, 50) / 100));
  const bonusPerYr = round1(bonusTotal / yrs);
  const baseSal = round1(Math.max(0.8, aav - bonusPerYr));

  return {
    id: "p_" + Math.random().toString(36).slice(2, 10),
    name: pick(FIRST_NAMES) + " " + pick(LAST_NAMES),
    pos, age, ovr: baseOvr, pot,
    discipline: rand(45, 95),
    technique: rand(45, 95),
    awareness: rand(45, 95),
    squad: "ACTIVE",
    contract: { yearsLeft: yrs, baseSalary: baseSal, proratedBonus: bonusPerYr, originalYears: yrs },
    stats: { games: 0, passYds: 0, passTD: 0, ints: 0, rushYds: 0, rushTD: 0, rec: 0, recYds: 0, recTD: 0, tackles: 0, sacks: 0, defInts: 0, penalties: 0, penYds: 0 }

  };
}

function genDraftClass(year) {
  const positions = ["QB","RB","WR","TE","OL","DL","LB","CB","S","K","P","LS"];
  const prospects = [];
  for (let i = 0; i < 230; i++) {
    const pos = i < 180 ? pick(positions.slice(0, 9)) : pick(positions);
    const p = genPlayer(pos, true, "depth");
    p.ovr = Math.min(82, Math.max(54, Math.round(78 - (i * 0.09) + rand(-6, 6))));
    p.pot = Math.min(99, p.ovr + rand(5, 22));
    p.scouted = false;
    p.combine = {
      forty: (pos === "WR" || pos === "CB" || pos === "RB") ? (4.26 + Math.random()*0.32).toFixed(2) :
             (pos === "OL" || pos === "DL") ? (4.78 + Math.random()*0.48).toFixed(2) : (4.45 + Math.random()*0.35).toFixed(2),
      bench: rand(14, 36),
      vert: rand(28, 42)
    };
    prospects.push(p);
  }
  return prospects.sort((a,b) => (b.ovr + b.pot*0.4 + rand(-8,8)) - (a.ovr + a.pot*0.4));
}
function generateSchedule(teams) {
  const weeks = [];
  const ids = teams.map(t => t.id);
  for (let w = 1; w <= 18; w++) {
    const shuffled = [...ids].sort(() => Math.random() - 0.5);
    const games = [];
    for (let i = 0; i < 32; i += 2) {
      games.push({ homeId: shuffled[i], awayId: shuffled[i+1], played: false, homeScore: 0, awayScore: 0, logs: [] });
    }
    weeks.push(games);
  }
  return weeks;
}

function initNewLeague(userTeamIdx = 31) {
  const baseCap = 255.0;
  const starEligible = ["QB","RB","WR","TE","OL","DL","LB","CB","S"];
  const teams = TEAMS_DATA.map((t, idx) => {
    const roster = [];
    const starPositions = [...starEligible].sort(() => Math.random() - 0.5).slice(0, rand(3, 5));

    Object.entries(POS_TARGETS).forEach(([pos, count]) => {
      for (let i = 0; i < count; i++) {
        let tier = "depth";
        if (i === 0 && starPositions.includes(pos)) tier = "star";
        else if (i === 0 || (i === 1 && count >= 6 && Math.random() < 0.45)) tier = "starter";
        const p = genPlayer(pos, false, tier);
        if (["K","P","LS"].includes(pos)) {
          p.ovr = rand(65, 78);
          p.contract.baseSalary = round1(rand(0.9, 2.2));
          p.contract.proratedBonus = round1(rand(0.2, 0.8));
        }
        roster.push(p);
      }
    });

    const psPositions = ["QB","RB","WR","WR","TE","OL","OL","OL","DL","DL","LB","LB","CB","CB","S","WR"];
    psPositions.forEach(pos => {
      const p = genPlayer(pos, false, "depth");
      p.age = rand(21, 25);
      p.pot = Math.min(86, p.ovr + rand(8, 16));
      p.squad = "PS";
      p.contract = { yearsLeft: 1, baseSalary: 0.3, proratedBonus: 0, originalYears: 1 };
      roster.push(p);
    });

    return {
      id: idx, city: t.city, name: t.name, conf: t.conf, div: t.div, marketSize: t.mkt,
      wins: 0, losses: 0, pf: 0, pa: 0,
      cash: 85.0, rolloverCap: round1(rand(4, 15)),
      deadCapCurrent: 0, deadCapNext: 0,
      stadium: { name: t.city + " Field", capacity: Math.round(62000 + t.mkt * 6000), tier: 1 },
      staff: {
        hc: { name: pick(FIRST_NAMES)+" "+pick(LAST_NAMES), rating: rand(65,88), salary: 6.5 },
        oc: { name: pick(FIRST_NAMES)+" "+pick(LAST_NAMES), rating: rand(62,86), salary: 2.5 },
        dc: { name: pick(FIRST_NAMES)+" "+pick(LAST_NAMES), rating: rand(62,86), salary: 2.5 },
        scouting: { level: 2, budget: 3.0 }
      },
      roster,
      draftPicks: [1,2,3,4,5,6,7].map(r => ({ year: 2026, round: r, origTeamId: idx }))
    };
  });

  G = {
    year: 2026, week: 1, phase: "REGULAR", userTeamId: userTeamIdx,
    leagueBaseCap: baseCap, leagueRevenueIndex: 1.0,
    teams, schedule: generateSchedule(teams),
    lastWeekLogs: [], draftClass: genDraftClass(2026), draftPickIdx: 0,
    news: ["2026 Season Ready! Manage your 53-man active roster, 16-man practice squad, cap rollover, and stadium revenue."]
  };
  saveGame();
}

function ensureStats(p) {
  if (!p.stats) p.stats = {};
  const keys = ["games","passYds","passTD","ints","rushYds","rushTD","rec","recYds","recTD","tackles","sacks","defInts","penalties","penYds"];
  keys.forEach(k => { if (typeof p.stats[k] !== "number") p.stats[k] = 0; });
  return p.stats;
}

function saveGame() { localStorage.setItem("gridiron_gm_save_v1", JSON.stringify(G)); }

function getTeamCapInfo(team) {
  const effectiveCap = round1(G.leagueBaseCap + team.rolloverCap);
  let activeCap = 0, psCap = 0;
  team.roster.forEach(p => {
    if (p.squad === "ACTIVE") activeCap += p.contract.baseSalary + p.contract.proratedBonus;
    else psCap += 0.3;
  });
  const totalUsed = round1(activeCap + psCap + team.deadCapCurrent);
  return {
    baseCap: G.leagueBaseCap, rollover: team.rolloverCap, effectiveCap,
    activeCap: round1(activeCap), psCap: round1(psCap),
    deadCapCurrent: round1(team.deadCapCurrent), deadCapNext: round1(team.deadCapNext),
    totalUsed, space: round1(effectiveCap - totalUsed)
  };
}

function getCutDeadCap(player) {
  const yrs = player.contract.yearsLeft;
  const perYr = player.contract.proratedBonus;
  const totalAccel = round1(yrs * perYr);
  const currentHit = round1(player.contract.baseSalary + perYr);
  return {
    totalAccel, currentHit, netSavingsNow: round1(currentHit - totalAccel),
    postJuneNow: perYr, postJuneNext: round1(Math.max(0, yrs - 1) * perYr)
  };
}
