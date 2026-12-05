const SCHEMA_VERSION = 2;
const APP_NAME = "Fourth and Ledger";
const APP_VERSION = "v0.9.0-beta";
const PATCH_NOTES = [
  { version: "v0.9.0-beta", items: [
    "Introducing the Fourth and Ledger name.",
    "Choose GM difficulty and customize scouting fog-of-war.",
    "Explore pre-seeded records and a charter Hall of Fame.",
    "Matchups, schemes and situational sub-packages shape simulation.",
    "Season awards and the almanac track your league's history.",
    "Manage custom injuries, injured reserve, contracts and the salary cap."
  ] }
];
const GM_HANDBOOK_SECTIONS = [
  { title: "Season & Roster", entries: [
    { title: "Schedule and playoffs", text: "Play 17 games over 18 weeks with one bye. Fourteen teams reach the playoffs; the top seed in each conference gets a first-round bye." },
    { title: "Standings and trades", text: "z marks the top seed, y a division winner, x a playoff berth and e elimination. Player and draft-pick trades close after Week 9 and reopen in the offseason. Trade packages can include multiple players and picks from the next three draft classes. Shop a player for offers or use the league trade block." },
    { title: "Roster and youth", text: "Carry up to 90 players from the draft through camp, then cut to 53 active players and a 16-player practice squad. Players with fewer than four accrued seasons pass through waivers before joining the practice squad. Late-season youth rotation can be automatic, always on or off." },
    { title: "Injured reserve", text: "Eligible players need at least four weeks remaining on their injury. They must spend four calendar weeks on IR and recover before activation; each team gets eight returns per season." }
  ] },
  { title: "Cap & Contracts", entries: [
    { title: "Restructures and void years", text: "Convert eligible unpaid base salary and roster bonus into prorated bonus once per player per league year. Add up to four void years; an extension before expiration can carry forward the remaining bonus." },
    { title: "Clauses and guarantees", text: "A re-signing extension of at least three years can offer an auto-restructure clause to a Team Loyal player rated 90 or higher who is not a Mercenary. Rolling guarantees vest the current and next active year's base pay." },
    { title: "Cap management", text: "Cuts and trades share two Post-June 1 designations per team each year. Unused cap space rolls over without a fixed limit. The rookie pool reserve estimates upcoming owned picks but is not a cap hold. Teams must meet a 90% cash-spending floor over each complete three-year window; signing bonuses count in full in the year paid." },
    { title: "Contract structures", text: "Choose balanced, front-loaded or back-loaded pay. Front-loaded offers convert 60% of eligible base pay above the minimum to a signing bonus; back-loaded offers require at least two years and raise base pay after the first year." },
    { title: "Rights and compensation", text: "Use franchise or transition tags and ERFA or RFA tenders; protected players can receive offer sheets. Qualifying net free-agent losses can earn up to four compensatory picks per team in rounds 3-7. Free agents can sign one-year deals during the season and playoffs; staff hiring is available year-round." }
  ] },
  { title: "Scouting, Draft & Progression", entries: [
    { title: "Scouting", text: "Each draft class has 300 prospects. Staff and scouting reports affect what you know; GM difficulty controls overall ratings and other fog-of-war." },
    { title: "Late-round sleepers", text: "Rounds 5-7 can contain Chip on Shoulder sleepers. Reveal timing depends on settings: at the draft, after camp, or in Week 4." },
    { title: "Player development", text: "Position-specific age curves shape progression and decline. Elite Longevity Shields can slow decline, Mentor veterans help young teammates, and motivation archetypes can remain hidden." }
  ] },
  { title: "Depth Chart, Camp & Injuries", entries: [
    { title: "Specialist slots", text: "Set slot receiver, third-down and goal-line backs, nickel corner, dime defensive back, rush edge, kick returner and punt returner." },
    { title: "Camp and short rest", text: "Training camp intensity affects camp wear, which fades during the first four weeks. Short-rest games reduce readiness and increase rotation and minor-tweak risk." },
    { title: "Injuries and recovery", text: "In a must-win situation or the playoffs, eligible minor injuries can be played through with temporary attribute penalties of 2-4 points. Durability and physio staff affect injury risk and recovery." }
  ] },
  { title: "Difficulty, Awards & HOF", entries: [
    { title: "Difficulty", text: "Front Office, Executive and Blind GM offer presets; customize visibility, sleeper reveal timing, injury frequency, trade difficulty and owner firing." },
    { title: "Awards and almanac", text: "Season awards, All-League teams and conference All-Star selections are recorded in the almanac alongside championships and records." },
    { title: "History and Hall of Fame", text: "The Pre-Era Record Book and charter Hall of Fame give the league a fictional history. Retired players become eligible for the Hall of Fame ballot after five years." }
  ] }
];
const GM_DIFFICULTY_PRESETS = {
  front_office: { label:"Front Office", showExactOvr:"all", sleeperRevealPhase:"draft",
    revealDurability:true, revealMotivation:true, injuryFrequency:"low", tradeDifficulty:"lenient", ownerFiring:false },
  executive: { label:"Executive", showExactOvr:"own_roster", sleeperRevealPhase:"post_camp",
    revealDurability:false, revealMotivation:false, injuryFrequency:"realistic", tradeDifficulty:"standard", ownerFiring:true },
  blind_gm: { label:"Blind GM", showExactOvr:"foggy", sleeperRevealPhase:"week_4",
    revealDurability:false, revealMotivation:false, injuryFrequency:"brutal", tradeDifficulty:"hardcore", ownerFiring:true }
};
const TEAMS_DATA = [
  { city:"Alder Bay", name:"Arrows", abbr:"ABY", conf:"Federal", div:"East", mkt:1.1, primary:"#2E7D32", secondary:"#DCE775" },
  { city:"Crownvale", name:"Kings", abbr:"CVL", conf:"Federal", div:"East", mkt:1.4, primary:"#6A1B9A", secondary:"#F2C94C" },
  { city:"Nova Point", name:"Voyagers", abbr:"NVP", conf:"Federal", div:"East", mkt:1.5, primary:"#1565C0", secondary:"#90CAF9" },
  { city:"Solport", name:"Suns", abbr:"SLP", conf:"Federal", div:"East", mkt:1.9, primary:"#EF6C00", secondary:"#FFCC80" },
  { city:"Frostgate", name:"Furies", abbr:"FGT", conf:"Federal", div:"North", mkt:1.2, primary:"#5C6BC0", secondary:"#C5CAE9" },
  { city:"Iron Hollow", name:"Forgemen", abbr:"IHL", conf:"Federal", div:"North", mkt:1.0, primary:"#455A64", secondary:"#FF8A65" },
  { city:"Lake Caldera", name:"Volcanoes", abbr:"LCK", conf:"Federal", div:"North", mkt:1.1, primary:"#7B1FA2", secondary:"#FFB74D" },
  { city:"Copper Ridge", name:"Riveters", abbr:"CPR", conf:"Federal", div:"North", mkt:1.2, primary:"#A15C38", secondary:"#D7CCC8" },
  { city:"Gulfhaven", name:"Tide", abbr:"GFH", conf:"Federal", div:"South", mkt:1.5, primary:"#00838F", secondary:"#80CBC4" },
  { city:"Palm Vista", name:"Palms", abbr:"PVT", conf:"Federal", div:"South", mkt:1.1, primary:"#558B2F", secondary:"#C5E1A5" },
  { city:"Redwater", name:"Corsairs", abbr:"RWT", conf:"Federal", div:"South", mkt:0.95, primary:"#B71C1C", secondary:"#F48FB1" },
  { city:"Cypress Reach", name:"Swifts", abbr:"CSR", conf:"Federal", div:"South", mkt:1.05, primary:"#00796B", secondary:"#B2DFDB" },
  { city:"High Mesa", name:"Outlaws", abbr:"HMS", conf:"Federal", div:"West", mkt:1.3, primary:"#5D4037", secondary:"#FFE082" },
  { city:"Golden Bluff", name:"Goldbacks", abbr:"GBF", conf:"Federal", div:"West", mkt:1.15, primary:"#C28A00", secondary:"#FFF176" },
  { city:"Silver Coast", name:"Shoreline", abbr:"SVC", conf:"Federal", div:"West", mkt:1.35, primary:"#607D8B", secondary:"#CFD8DC" },
  { city:"Redwood Bay", name:"Redwoods", abbr:"RWB", conf:"Federal", div:"West", mkt:1.7, primary:"#33691E", secondary:"#AED581" },
  { city:"Bellemont", name:"Bells", abbr:"BLM", conf:"Continental", div:"East", mkt:1.95, primary:"#283593", secondary:"#BBDEFB" },
  { city:"Harborview", name:"Captains", abbr:"HBV", conf:"Continental", div:"East", mkt:1.9, primary:"#01579B", secondary:"#81D4FA" },
  { city:"Juniper City", name:"Jays", abbr:"JPC", conf:"Continental", div:"East", mkt:1.6, primary:"#00695C", secondary:"#B2DFDB" },
  { city:"Stonebridge", name:"Sentinels", abbr:"STB", conf:"Continental", div:"East", mkt:1.5, primary:"#4527A0", secondary:"#CE93D8" },
  { city:"Northwind", name:"Cyclones", abbr:"NWN", conf:"Continental", div:"North", mkt:1.75, primary:"#0277BD", secondary:"#B3E5FC" },
  { city:"Timberline", name:"Loggers", abbr:"TML", conf:"Continental", div:"North", mkt:1.25, primary:"#4E342E", secondary:"#D7CCC8" },
  { city:"Greenhaven", name:"Lanterns", abbr:"GVN", conf:"Continental", div:"North", mkt:0.9, primary:"#1B5E20", secondary:"#A5D6A7" },
  { city:"Frostlake", name:"Auroras", abbr:"FTL", conf:"Continental", div:"North", mkt:1.25, primary:"#283593", secondary:"#80DEEA" },
  { city:"Marigold", name:"Hawks", abbr:"MRG", conf:"Continental", div:"South", mkt:1.45, primary:"#AD1457", secondary:"#F8BBD0" },
  { city:"Foxhaven", name:"Foxes", abbr:"FXH", conf:"Continental", div:"South", mkt:1.1, primary:"#8E24AA", secondary:"#CE93D8" },
  { city:"Saint Orin", name:"Oracles", abbr:"SOR", conf:"Continental", div:"South", mkt:1.0, primary:"#3949AB", secondary:"#FFD54F" },
  { city:"Sunridge", name:"Sunbirds", abbr:"SNR", conf:"Continental", div:"South", mkt:1.2, primary:"#D84315", secondary:"#FFCC80" },
  { city:"Cinder Mesa", name:"Embers", abbr:"CMS", conf:"Continental", div:"West", mkt:1.35, primary:"#BF360C", secondary:"#FFAB91" },
  { city:"Lumen Bay", name:"Lancers", abbr:"LMB", conf:"Continental", div:"West", mkt:1.75, primary:"#37474F", secondary:"#FFE082" },
  { city:"Summit City", name:"Peak", abbr:"SMC", conf:"Continental", div:"West", mkt:1.7, primary:"#6D4C41", secondary:"#E1BEE7" },
  { city:"Seabrook", name:"Sirens", abbr:"SBK", conf:"Continental", div:"West", mkt:1.35, primary:"#00897B", secondary:"#80CBC4" }
];

const HISTORICAL_RECORDS_SEED = {
  singleSeason: [
    ["Passing Yards", 5477, "Edrin Vell", "QB", 0, 2017],
    ["Passing TDs", 55, "Mavren Pell", "QB", 1, 2009],
    ["Rushing Yards", 2105, "Toren Quillan", "RB", 2, 1996],
    ["Rushing TDs", 28, "Soren Vossel", "RB", 3, 2004],
    ["Receiving Yards", 1964, "Jalen Wrennor", "WR", 4, 2018],
    ["Receptions", 149, "Rellan Corwin", "WR", 5, 2021],
    ["Receiving TDs", 23, "Calen Wythe", "WR", 6, 1992],
    ["Sacks", 22.5, "Davor Flintell", "DL", 7, 2001],
    ["Interceptions", 14, "Veylan Orrick", "CB", 8, 1984],
    ["Field Goals", 44, "Kellan Sorrel", "K", 9, 2012]
  ],
  career: [
    ["Passing Yards", 89214, "Edrin Vell", "QB", 0, 2021],
    ["Passing TDs", 649, "Mavren Pell", "QB", 1, 2016],
    ["Rushing Yards", 18355, "Toren Quillan", "RB", 2, 2008],
    ["Rushing TDs", 164, "Soren Vossel", "RB", 3, 2013],
    ["Receiving Yards", 22895, "Jalen Wrennor", "WR", 4, 2020],
    ["Receptions", 1549, "Rellan Corwin", "WR", 5, 2021],
    ["Receiving TDs", 197, "Calen Wythe", "WR", 6, 2006],
    ["Sacks", 200, "Davor Flintell", "DL", 7, 2011],
    ["Interceptions", 81, "Veylan Orrick", "CB", 8, 2002],
    ["Field Goals", 591, "Kellan Sorrel", "K", 9, 2020],
    ["Head Coach Wins", 328, "Brennar Thorne", "HC", 10, 2015]
  ]
};
const INAUGURAL_HOF_SEED = [
  { playerId:"history-edrin-vell", name:"Edrin Vell", pos:"QB", primaryTeamId:0,
    retirementYear:2021, inductionYear:2026, hofScore:120, firstBallot:true,
    careerStats:{ passYds:89214 }, accolades:{}, isHistoricalSeed:true },
  { playerId:"history-toren-quillan", name:"Toren Quillan", pos:"RB", primaryTeamId:2,
    retirementYear:2008, inductionYear:2013, hofScore:110, firstBallot:true,
    careerStats:{ rushYds:18355 }, accolades:{}, isHistoricalSeed:true },
  { playerId:"history-davor-flintell", name:"Davor Flintell", pos:"DL", primaryTeamId:7,
    retirementYear:2011, inductionYear:2016, hofScore:105, firstBallot:true,
    careerStats:{ sacks:200 }, accolades:{}, isHistoricalSeed:true }
].map(entry => ({ ...entry,
  primaryTeamName:`${TEAMS_DATA[entry.primaryTeamId].city} ${TEAMS_DATA[entry.primaryTeamId].name}` }));
Object.keys(HISTORICAL_RECORDS_SEED).forEach(scope => {
  HISTORICAL_RECORDS_SEED[scope] = HISTORICAL_RECORDS_SEED[scope].map(
    ([category, value, name, pos, teamId, year]) => ({
      category, value, name, pos, teamId, year, isHistoricalSeed:true
    }));
});

const POS_TARGETS = { QB:3, RB:4, WR:6, TE:3, OL:9, DL:8, LB:7, CB:6, S:4, K:1, P:1, LS:1 };
const DEPTH_CHART_POSITIONS = Object.keys(POS_TARGETS);
const SUB_PACKAGE_POSITIONS = {
  slotWR: ["WR","TE","RB"],
  thirdDownRB: ["RB"],
  goalLineRB: ["RB"],
  nickelCB: ["CB","S"],
  dimeDB: ["CB","S","LB"],
  rushEDGE: ["DL","LB"],
  kickReturner: ["WR","RB","CB","S"],
  puntReturner: ["WR","RB","CB","S"]
};
const SUB_PACKAGE_KEYS = [
  "slotWR", "thirdDownRB", "goalLineRB", "nickelCB", "dimeDB",
  "rushEDGE", "kickReturner", "puntReturner"
];
const POSITION_MARKET_AAV = { QB:42, RB:15, WR:29, TE:20, OL:24, DL:26, LB:19, CB:25, S:17, K:4, P:3, LS:1.5 };
const SCHEDULE_RULES_VERSION = 3;
const MAX_SAVE_SLOTS = 5;
const SAVE_DATABASE_NAME = "gridiron_gm_saves";
const SAVE_OBJECT_STORE = "franchises";
const PLAYER_STAT_KEYS = ["games","starts","snaps","fgMade","passAtt","passCmp","passYds","passTD","ints","rushAtt","rushYds","rushTD","recTargets","rec","recYds","recTD","tackles","sacks","defInts","fumLost","forcedFumbles","penalties","penYds"];
const DETAIL_POSITION_RATINGS = {
  QB:["THP","SAC","MAC","DAC"], RB:["CAR","ELU","BTK"], WR:["CTH","RTE","REL"],
  TE:["CTH","RTE","REL"], OL:["PBK","RBK"], DL:["PMV","FMV","BSH","TAK"],
  EDGE:["PMV","FMV","BSH","TAK"], LB:["PMV","FMV","BSH","TAK"],
  CB:["MCV","ZCV","PRS"], S:["MCV","ZCV","PRS"], K:["KPW","KAC"], P:["KPW","KAC"]
};
const DETAIL_BUCKETS = {
  THP:"armStrength", SAC:"accuracy", MAC:"accuracy", DAC:"accuracy", CAR:"vision",
  ELU:"elusiveness", BTK:"power", CTH:"hands", RTE:"routeRunning", REL:"physicality",
  PBK:"passBlocking", RBK:"runBlocking", PMV:"powerRush", FMV:"speedRush",
  BSH:"runDefense", TAK:"runSupport", MCV:"manCoverage", ZCV:"zoneCoverage",
  PRS:"press", KPW:"kickPower", KAC:"accuracy"
};
const DETAIL_PHYSICAL_RATINGS = { SPD:"speed", AGI:"agility", STR:"strength", STA:"stamina", AWR:"awareness", DUR:"durability" };
const PLAYER_ACCOLADE_KEYS = ["mvps","opoys","dpoys","oroys","droys","cpoys","allLeagueFirst","allLeagueSecond","allStarSelections","championships"];
const FIRST_NAMES = ["Alden","Bran","Caius","Corven","Dael","Emric","Fen","Garrick","Hollis","Iven","Joric","Kael","Lennox","Marek","Nolan","Orin","Perrin","Quill","Riven","Silas","Tavian","Ulric","Vesper","Wilder","Xander","Yoren","Zane","Zevin"];
const LAST_NAMES = ["Arden","Blackthorn","Brightwell","Calder","Dunmar","Everett","Fairwind","Gale","Hawthorne","Iverson","Jaxley","Kestrel","Larkspur","Marlow","North","Oakley","Pryce","Quarry","Redmond","Stonefield","Talis","Vale","Weston","Whitlock","York","Zander"];
["Aver","Bren","Cadr","Daven","Evir","Farin","Galen","Harven","Ivar","Jev","Korin","Lorin","Maven","Norven","Orren","Pavin","Rell","Savin","Toren","Varen"].forEach(prefix =>
  ["an","en","ic","or","us"].forEach(suffix => FIRST_NAMES.push(prefix + suffix)));
["Ash","Birch","Cinder","Dusk","Elder","Fallow","Glade","Hollow","Iron","Juniper","Keen","Light","Moss","North","Oaken","Pine","River","Silver","Thorn","Willow"].forEach(prefix =>
  ["barrow","brook","crest","field","grove","haven","ridge","vale"].forEach(suffix => LAST_NAMES.push(prefix + suffix)));
const generateFictionalName = () => `${pick(FIRST_NAMES)} ${pick(LAST_NAMES)}`;

function getReservedPlayerNames(state) {
  const names = new Set([
    ...Object.values(HISTORICAL_RECORDS_SEED).flat().map(entry => entry.name),
    ...INAUGURAL_HOF_SEED.map(entry => entry.name)
  ]);
  if (state) {
    if (state.gmProfile && state.gmProfile.name) names.add(state.gmProfile.name);
    (state.gmLineage || []).forEach(gm => { if (gm && gm.name) names.add(gm.name); });
    [...(state.teams || []).flatMap(team => team.roster || []), ...(state.freeAgents || []),
      ...(state.draftClass || [])].forEach(player => { if (player && player.name) names.add(player.name); });
    (state.staffCandidates || []).forEach(member => { if (member && member.name) names.add(member.name); });
    (state.teams || []).forEach(team => {
      if (team.owner && team.owner.name) names.add(team.owner.name);
      if (!team.staff) return;
      Object.values(team.staff).forEach(value => {
        (Array.isArray(value) ? value : [value]).forEach(member => {
          if (member && member.name) names.add(member.name);
        });
      });
    });
    const history = state.leagueHistory || {};
    (history.hallOfFame || []).forEach(player => { if (player.name) names.add(player.name); });
  }
  return names;
}

function generateUniquePlayerName(names) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const name = generateFictionalName();
    if (!names.has(name)) { names.add(name); return name; }
  }
  for (const first of FIRST_NAMES) for (const last of LAST_NAMES) {
    const name = `${first} ${last}`;
    if (!names.has(name)) { names.add(name); return name; }
  }
  throw new Error("The fictional player name pool is exhausted.");
}
const TEAM_SCHEMES = {
  offense: ["West Coast Zone","West Coast Spread","Air Raid","Ground and Pound","Vertical Play-Action"],
  defenseFront: ["Disguise 3-4","4-2-5 Nickel Match","Aggressive 4-3 Wide-9","Multiple Hybrid"],
  coverageSpecialty: ["Man","Zone"],
  specialTeams: ["Aggressive Return/Block","Field Position","Analytics Aggressive"]
};
const SCHEME_MATCHUPS = {
  offenseVsFront: {
    "West Coast Zone": {
      strongAgainst: ["Aggressive 4-3 Wide-9"],
      weakAgainst: ["Disguise 3-4"],
      positionalStatWeights: { QB: { awareness: 0.35, technique: 0.35, ovr: 0.30 }, RB: { technique: 0.40, awareness: 0.30, ovr: 0.30 }, OL: { technique: 0.45, discipline: 0.25, ovr: 0.30 } }
    },
    "West Coast Spread": {
      strongAgainst: ["Disguise 3-4"],
      weakAgainst: ["4-2-5 Nickel Match"],
      positionalStatWeights: { QB: { awareness: 0.35, technique: 0.40, ovr: 0.25 }, WR: { technique: 0.35, awareness: 0.30, ovr: 0.35 }, RB: { awareness: 0.35, technique: 0.30, ovr: 0.35 } }
    },
    "Air Raid": {
      strongAgainst: ["Multiple Hybrid"],
      weakAgainst: ["4-2-5 Nickel Match"],
      positionalStatWeights: { QB: { awareness: 0.30, technique: 0.45, ovr: 0.25 }, WR: { technique: 0.40, awareness: 0.30, ovr: 0.30 }, OL: { technique: 0.45, discipline: 0.20, ovr: 0.35 } }
    },
    "Ground and Pound": {
      strongAgainst: ["4-2-5 Nickel Match"],
      weakAgainst: ["Aggressive 4-3 Wide-9"],
      positionalStatWeights: { RB: { ovr: 0.35, technique: 0.35, awareness: 0.30 }, OL: { technique: 0.35, discipline: 0.25, ovr: 0.40 }, TE: { technique: 0.35, awareness: 0.30, ovr: 0.35 } }
    },
    "Vertical Play-Action": {
      strongAgainst: ["Disguise 3-4"],
      weakAgainst: ["Multiple Hybrid"],
      positionalStatWeights: { QB: { awareness: 0.30, technique: 0.40, ovr: 0.30 }, WR: { ovr: 0.40, technique: 0.35, awareness: 0.25 }, RB: { awareness: 0.35, technique: 0.35, ovr: 0.30 } }
    }
  },
  defenseFrontVsOffense: {
    "Disguise 3-4": { strongAgainst: ["West Coast Zone"], weakAgainst: ["West Coast Spread","Vertical Play-Action"] },
    "4-2-5 Nickel Match": { strongAgainst: ["West Coast Spread","Air Raid"], weakAgainst: ["Ground and Pound"] },
    "Aggressive 4-3 Wide-9": { strongAgainst: ["Ground and Pound"], weakAgainst: ["West Coast Zone"] },
    "Multiple Hybrid": { strongAgainst: ["Vertical Play-Action"], weakAgainst: ["Air Raid"] }
  },
  defensivePositionalStatWeights: {
    DL: { technique: 0.40, discipline: 0.25, ovr: 0.35 },
    LB: { awareness: 0.35, technique: 0.30, ovr: 0.35 },
    CB: { awareness: 0.40, technique: 0.35, ovr: 0.25 },
    S: { awareness: 0.45, technique: 0.30, ovr: 0.25 }
  }
};
const POSITION_ARCHETYPES = {
  QB: { archetypes: ["Field General","Improviser"], buckets: ["accuracy","armStrength","pocketPresence","mobility"] },
  RB: { archetypes: ["Elusive Runner","Bellcow Power","Receiving Back"], buckets: ["elusiveness","power","vision","receiving"] },
  WR: { archetypes: ["Slot/YAC","Deep Threat","Possession","Physical"], buckets: ["routeRunning","hands","speed","physicality"] },
  TE: { archetypes: ["Receiving","Blocking","Hybrid"], buckets: ["routeRunning","hands","blocking","physicality"] },
  OL: { archetypes: ["Zone Blocker","Power Mauler"], buckets: ["passBlocking","runBlocking","agility","power"] },
  DL: { archetypes: ["Speed Rusher","Power Rusher","Run Stopper"], buckets: ["speedRush","powerRush","runDefense","technique"] },
  LB: { archetypes: ["Man-to-Man","Zone Ballhawk","Box Enforcer","Edge Rusher"], buckets: ["manCoverage","zoneCoverage","runDefense","passRush"] },
  CB: { archetypes: ["Man-to-Man","Zone Ballhawk","Press Corner","Slot Defender"], buckets: ["manCoverage","zoneCoverage","press","ballSkills"] },
  S: { archetypes: ["Man-to-Man","Zone Ballhawk","Box Enforcer","Deep Safety"], buckets: ["manCoverage","zoneCoverage","runSupport","ballSkills"] },
  K: { archetypes: ["Power Kicker","Precision Kicker","Clutch Kicker"], buckets: ["kickPower","accuracy","consistency"] },
  P: { archetypes: ["Power Punter","Directional Punter","Hangtime Specialist"], buckets: ["puntPower","accuracy","hangtime"] },
  LS: { archetypes: ["Precision Snapper","Blocking Snapper","Veteran Snapper"], buckets: ["snapAccuracy","blocking","awareness"] }
};
const HIDDEN_TRAITS = ["ChipOnShoulder","OffFieldBaggage","WorkoutWarrior","HighMotor","InjuryProne"];
const CONTRACT_TRAITS = ["Team Loyal", "Mercenary"];
const OWNER_ARCHETYPES = ["Big Spender","Patient Builder","Win-Now Meddler","Penny Pincher"];
const OWNER_POLICIES = {
  "Big Spender": { budget:38, patience:7, buyout:0.5, overBudget:1.1 },
  "Patient Builder": { budget:30, patience:9, buyout:0.6, overBudget:1 },
  "Win-Now Meddler": { budget:34, patience:3, buyout:0.75, overBudget:1.05 },
  "Penny Pincher": { budget:26, patience:5, buyout:1, overBudget:1 }
};
const STAFF_ROLES = {
  "HC": { key:"hc", max:1 }, "OC": { key:"oc", max:1 },
  "DC": { key:"dc", max:1 }, "ST Coord": { key:"stCoord", max:1 },
  "Head Physio": { key:"headPhysio", max:1 }, "Assistant Physio": { key:"assistantPhysios", max:2 },
  "Head Scout": { key:"headScout", max:1 }, "Regional Scout": { key:"regionalScouts", max:4 }
};
// All GM money amounts are in millions, independently of team cash and cap.
const GM_PERSONAL_OVERHEAD_RATE = 0.30;
const GM_SKILL_TREE = {
  FormerPlayer: [
    { key:"player_morale_1", modifier:"morale", amount:1 },
    { key:"player_fatigue_1", modifier:"fatigue", amount:1 },
    { key:"player_morale_2", modifier:"morale", amount:1 },
    { key:"player_fatigue_2", modifier:"fatigue", amount:1 },
    { key:"player_morale_3", modifier:"morale", amount:2 }
  ],
  FormerScout: [
    { key:"scout_interviews_1", modifier:"interviews", amount:2 },
    { key:"scout_accuracy_1", modifier:"accuracy", amount:1 },
    { key:"scout_interviews_2", modifier:"interviews", amount:2 },
    { key:"scout_accuracy_2", modifier:"accuracy", amount:1 },
    { key:"scout_accuracy_3", modifier:"accuracy", amount:2 }
  ],
  Negotiator: [
    { key:"negotiation_1", modifier:"negotiation", amount:2 },
    { key:"restructure_1", modifier:"restructure", amount:0.05 },
    { key:"negotiation_2", modifier:"negotiation", amount:2 },
    { key:"restructure_2", modifier:"restructure", amount:0.05 },
    { key:"negotiation_3", modifier:"negotiation", amount:3 }
  ],
  Businessman: [
    { key:"approval_1", modifier:"approval", amount:2 },
    { key:"approval_2", modifier:"approval", amount:2 },
    { key:"approval_3", modifier:"approval", amount:2 },
    { key:"approval_4", modifier:"approval", amount:3 },
    { key:"approval_5", modifier:"approval", amount:3 }
  ]
};
const GM_CROSS_SKILL_COSTS = [1.5, 2.25, 3];
const STAFF_REGIONS = ["Southeast","Midwest","West","Northeast"];
const POSITION_SPECIALTIES = ["QB","RB","WR","TE","OL","DL","LB","CB","S","K","P","LS"];

let G = null;
let activeSaveSlotId = null;
let saveDatabasePromise = null;
let saveWriteQueue = Promise.resolve();
const rand = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
const pick = arr => arr[Math.floor(Math.random() * arr.length)];
const round1 = n => Math.round(n * 10) / 10;
const roundMoney = n => Math.round(n * 1000000) / 1000000;
const fmtM = n => (n < 0 ? "-$" : "$") + Math.abs(n).toFixed(1) + "M";
function ensurePlayerBaselineRatings(player) {
  if (!player || typeof player !== "object") return;
  if (!player.detailRatings || typeof player.detailRatings !== "object") player.detailRatings = {};
  const keys = [...Object.keys(DETAIL_PHYSICAL_RATINGS), ...(DETAIL_POSITION_RATINGS[player.pos] || [])];
  keys.forEach(key => {
    if (Number.isFinite(player.detailRatings[key])) return;
    const field = DETAIL_PHYSICAL_RATINGS[key];
    const buckets = player.archetypeBuckets || {};
    const bucket = buckets[DETAIL_BUCKETS[key]];
    const fallback = field === "stamina" ? 99 :
      Number.isFinite(player.technique) && !field ? player.technique : player.ovr;
    const value = field && Number.isFinite(player[field]) ? player[field] :
      (Number.isFinite(fallback) ? fallback : 60) + (Number.isFinite(bucket) ? bucket : 0);
    player.detailRatings[key] = Math.max(40, Math.min(99, Math.round(value)));
  });
  if (!player.baselineRatings || typeof player.baselineRatings !== "object") {
    player.baselineRatings = { ...player.detailRatings };
  }
  keys.forEach(key => {
    if (!Number.isFinite(player.baselineRatings[key])) player.baselineRatings[key] = player.detailRatings[key];
  });
}

function ensureBaselineRatings(state) {
  if (!state || typeof state !== "object") return;
  [...(state.teams || []).flatMap(team => team.roster || []), ...(state.freeAgents || []),
    ...(state.draftClass || [])].forEach(ensurePlayerBaselineRatings);
}
function createDefaultDepthChart(roster) {
  return Object.fromEntries(DEPTH_CHART_POSITIONS.map(position => [
    position,
    roster.filter(player => player.squad === "ACTIVE" && player.pos === position)
      .sort((a, b) => b.ovr - a.ovr).map(player => player.id)
  ]));
}
function createDefaultSubPackages() {
  return Object.fromEntries(SUB_PACKAGE_KEYS.map(key => [key, null]));
}
function ensurePlayerMedicalState(player) {
  if (!Number.isFinite(player.durability)) player.durability = 75;
  player.durability = Math.max(40, Math.min(99, player.durability));
  if (!Number.isFinite(player.toughness)) player.toughness = 70;
  if (!Number.isFinite(player.campWear)) player.campWear = 0;
  player.campWear = Math.max(0, Math.min(100, player.campWear));
  ["gamesMissedThisSeason", "gamesMissedLastSeason", "careerGamesMissed", "irWeeksElapsed"].forEach(key => {
    if (!Number.isFinite(player[key]) || player[key] < 0) player[key] = 0;
  });
  if (Number.isFinite(player.injuryGamesMissed))
    player.gamesMissedThisSeason = Math.max(player.gamesMissedThisSeason, player.injuryGamesMissed);
  player.onIR = player.onIR === true || player.squad === "IR";
  if (player.onIR) player.squad = "IR";
  const injury = player.injury;
  if (!injury || !injury.type) {
    player.injury = null;
  } else {
    if (!["lower_soft", "lower_impact", "upper", "concussion"].includes(injury.bodyArea))
      injury.bodyArea = /ACL|Achilles|Patellar/i.test(injury.type) ? "lower_impact" : "upper";
    if (!["minor", "moderate", "severe", "season_ending"].includes(injury.severity))
      injury.severity = injury.weeksRemaining >= 6 ? "severe" : injury.weeksRemaining >= 3 ? "moderate" : "minor";
    injury.weeksRemaining = Math.max(0, Number.isFinite(injury.weeksRemaining) ? injury.weeksRemaining : 0);
    injury.playingThrough = injury.playingThrough === true;
    injury.isLowerBodyMajor = injury.isLowerBodyMajor === true ||
      /ACL|Achilles|Patellar/i.test(injury.type);
  }
  return player;
}

function ensurePlayerAccolades(player) {
  PLAYER_ACCOLADE_KEYS.forEach(key => {
    if (!Number.isFinite(player[key]) || player[key] < 0) player[key] = 0;
  });
  if (!Number.isFinite(player.allProHonors)) player.allProHonors = player.allLeagueFirst + player.allLeagueSecond;
  if (!Number.isFinite(player.proBowlHonors)) player.proBowlHonors = player.allStarSelections;
  if (!Array.isArray(player.honors)) player.honors = [];
  return player;
}

function ensureLeagueHistory(state = G) {
  if (!state.leagueHistory || typeof state.leagueHistory !== "object" || Array.isArray(state.leagueHistory))
    state.leagueHistory = {};
  const history = state.leagueHistory;
  ["seasons", "hallOfFame", "retiredPlayers", "hofProcessedYears"].forEach(key => {
    if (!Array.isArray(history[key])) history[key] = [];
  });
  if (!history.records || typeof history.records !== "object" || Array.isArray(history.records))
    history.records = {};
  ["singleSeason", "career"].forEach(key => {
    if (!history.records[key] || typeof history.records[key] !== "object" || Array.isArray(history.records[key]))
      history.records[key] = {};
  });
  return history;
}

function ensureTeamGameplayState(team) {
  if (!team || !Array.isArray(team.roster)) return;
  if (!["normal", "high"].includes(team.campIntensity)) team.campIntensity = "normal";
  team.roster.forEach(ensurePlayerMedicalState);
  if (!Number.isInteger(team.irActivationsUsed) || team.irActivationsUsed < 0)
    team.irActivationsUsed = 0;
  team.irActivationsUsed = Math.min(8, team.irActivationsUsed);
  if (!team.medicalFacilities || typeof team.medicalFacilities !== "object")
    team.medicalFacilities = { rehab: 70, conditioning: 70 };
  ["rehab", "conditioning"].forEach(key => {
    if (!Number.isFinite(team.medicalFacilities[key])) team.medicalFacilities[key] = 70;
    team.medicalFacilities[key] = Math.max(40, Math.min(99, team.medicalFacilities[key]));
  });
  if (!["x", "y", "z", "e"].includes(team.clinchStatus)) team.clinchStatus = null;
  if (!["auto", "always", "off"].includes(team.lateSeasonYouthRotation)) {
    team.lateSeasonYouthRotation = "auto";
  }
  if (!team.depthChart || typeof team.depthChart !== "object" || Array.isArray(team.depthChart)) {
    team.depthChart = createDefaultDepthChart(team.roster);
  }
  const activeById = new Map(team.roster.filter(player => player.squad === "ACTIVE" || player.onIR)
    .map(player => [player.id, player]));
  const assigned = new Set();
  DEPTH_CHART_POSITIONS.forEach(position => {
    const savedOrder = Array.isArray(team.depthChart[position]) ? team.depthChart[position] : [];
    team.depthChart[position] = savedOrder.filter(id => {
      if (!activeById.has(id) || assigned.has(id)) return false;
      assigned.add(id);
      return true;
    });
  });
  team.roster.filter(player => player.squad === "ACTIVE" && !assigned.has(player.id))
    .forEach(player => {
      if (!team.depthChart[player.pos]) team.depthChart[player.pos] = [];
      team.depthChart[player.pos].push(player.id);
      assigned.add(player.id);
    });
  if (!team.subPackages || typeof team.subPackages !== "object" || Array.isArray(team.subPackages)) {
    team.subPackages = createDefaultSubPackages();
  }
  SUB_PACKAGE_KEYS.forEach(key => {
    const playerId = team.subPackages[key];
    const player = activeById.get(playerId);
    if (!player || !SUB_PACKAGE_POSITIONS[key].includes(player.pos)) team.subPackages[key] = null;
  });
}
function createGmProfile(details = {}) {
  const background = Object.prototype.hasOwnProperty.call(GM_SKILL_TREE, details.background) ? details.background : "FormerPlayer";
  return {
    name: details.name || "Alden Vale", age: details.age || 40,
    height: details.height || 72, weight: details.weight || 200,
    hometown: details.hometown || "Alder Bay", generation: details.generation || 1,
    background, teamId: Number.isInteger(details.teamId) ? details.teamId : null,
    formerPosition: background === "FormerPlayer" ? (details.formerPosition || "QB") : null,
    gmXp: 0, gmLevel: 1, skillPoints: 0, personalNetWorth: 2,
    contract: { annualSalary: 2, yearsRemaining: 3, playoffBonus: 0.5, champBonus: 1 },
    unlockedSkills: [], legacyPerks: [], legacyStrength: {},
    protege: null, careerStats: { wins:0, losses:0, playoffWins:0, championships:0, seasons:0 },
    personalLedger: [], lastAccountedYear: null, jobOffer: null
  };
}

function ensureGmCareer() {
  if (!G.gmProfile) G.gmProfile = createGmProfile();
  if (!Number.isInteger(G.gmProfile.teamId)) G.gmProfile.teamId = G.userTeamId;
  if (!Array.isArray(G.gmLineage)) G.gmLineage = [];
  if (!G.gmOwner) G.gmOwner = { approval: 50, directive: "Win at least 9 regular-season games" };
}

function getGmModifier(key) {
  if (!G || !G.gmProfile) return 0;
  if (key === "mandateOverride") {
    const gm = G.gmProfile;
    return gm.unlockedSkills.includes("approval_1") ? 1 :
      (gm.legacyPerks.includes("approval_1") ? ((gm.legacyStrength || {}).approval_1 || 0) : 0);
  }
  const gm = G.gmProfile;
  return Object.values(GM_SKILL_TREE).flat().reduce((sum, skill) => {
    if (skill.modifier !== key) return sum;
    const active = gm.unlockedSkills.includes(skill.key) ? 1 : 0;
    const inherited = gm.legacyPerks.includes(skill.key) ? ((gm.legacyStrength || {})[skill.key] || 0) : 0;
    return sum + skill.amount * (active + inherited);
  }, 0);
}
const createEmptyPlayerStats = () => PLAYER_STAT_KEYS.reduce((stats, key) => {
  stats[key] = 0;
  return stats;
}, {});

function createArchetypeBuckets(pos) {
  const archetype = POSITION_ARCHETYPES[pos];
  return archetype.buckets.reduce((buckets, bucket) => {
    buckets[bucket] = 0;
    return buckets;
  }, {});
}

function createPersonnelPreferences() {
  return {
    rbStyle: pick(["Bellcow","Committee","Receiving"]),
    wrPriority: pick(["Slot/YAC","Deep Threat","Possession","Physical"]),
    teRole: pick(["Receiving","Blocking","Hybrid"]),
    coveragePref: pick(["Man","Zone"])
  };
}

function createCoachStaff(role) {
  const roleOptions = {
    hc: { rating: [65,88], salary: [5.5,8.0], schemes: TEAM_SCHEMES.offense },
    oc: { rating: [62,86], salary: [2.0,4.0], schemes: TEAM_SCHEMES.offense },
    dc: { rating: [62,86], salary: [2.0,4.0], schemes: TEAM_SCHEMES.defenseFront },
    stCoord: { rating: [60,84], salary: [1.2,2.5], schemes: TEAM_SCHEMES.specialTeams }
  };
  const options = roleOptions[role];
  return {
    id: "coach_" + Math.random().toString(36).slice(2, 12),
    name: generateFictionalName(),
    age: rand(35, 68),
    rating: rand(options.rating[0], options.rating[1]),
    salary: round1(rand(options.salary[0] * 10, options.salary[1] * 10) / 10),
    contractYears: rand(1, 5),
    preferredScheme: pick(options.schemes),
    personnelPrefs: createPersonnelPreferences()
  };
}

function createMedicalStaff(rehabSpecialty) {
  return {
    name: generateFictionalName(),
    age: rand(28, 65),
    rating: rand(55, 90),
    salary: round1(rand(8, 24) / 10),
    contractYears: rand(1, 4),
    rehabSpecialty: rehabSpecialty || pick(["Soft Tissue","Orthopedic","Neuro","General"])
  };
}

function createScoutStaff(assignedRegion) {
  return {
    name: generateFictionalName(),
    age: rand(25, 68),
    rating: rand(50, 92),
    salary: round1(rand(5, 16) / 10),
    contractYears: rand(1, 4),
    assignedRegion: assignedRegion === undefined ? null : assignedRegion,
    positionSpecialty: pick(POSITION_SPECIALTIES)
  };
}

function createTeamStaff() {
  const regionalScouts = [];
  const regionCount = rand(2, 4);
  const regions = STAFF_REGIONS.slice().sort(() => Math.random() - 0.5);
  for (let index = 0; index < regionCount; index++) {
    regionalScouts.push(createScoutStaff(regions[index]));
  }
  return {
    hc: createCoachStaff("hc"),
    oc: createCoachStaff("oc"),
    dc: createCoachStaff("dc"),
    stCoord: createCoachStaff("stCoord"),
    headPhysio: createMedicalStaff(),
    assistantPhysios: Array.from({ length: rand(1, 2) }, () => createMedicalStaff()),
    headScout: createScoutStaff(null),
    regionalScouts,
    scouting: { level: 2, budget: 3.0 }
  };
}

function getAnnualStaffCost(staff) {
  const employees = [
    staff.hc, staff.oc, staff.dc, staff.stCoord, staff.headPhysio, staff.headScout,
    ...(staff.assistantPhysios || []), ...(staff.regionalScouts || [])
  ];
  return round1(employees.reduce((total, employee) => total + (employee ? employee.salary : 0), 0) +
    staff.scouting.budget);
}

function createTeamSchemes() {
  return {
    offense: pick(TEAM_SCHEMES.offense),
    defenseFront: pick(TEAM_SCHEMES.defenseFront),
    coverageSpecialty: pick(TEAM_SCHEMES.coverageSpecialty),
    specialTeams: pick(TEAM_SCHEMES.specialTeams)
  };
}

function createTeamOwner(staff) {
  const archetype = pick(OWNER_ARCHETYPES);
  const policy = OWNER_POLICIES[archetype];
  return {
    name: generateFictionalName(),
    archetype,
    patience: policy.patience,
    approval: rand(45, 85),
    annualStaffBudget: Math.min(38, Math.max(policy.budget, getAnnualStaffCost(staff))),
    mandate: null, mandateYear: null, mandateOverrideYear: null, seasonOpeningCash: 85,
    staffBuyouts: 0, staffAdvance: 0
  };
}

function getScoutingReportTemplate() {
  return {
    scoutProgress: 0,
    ovrRange: [40, 89],
    potRange: [50, 99],
    combineUnlocked: false,
    medicalUnlocked: false,
    interviewed: false,
    qualitativeNotes: []
  };
}

function createScoutingReports(teams, prospects) {
  return teams.reduce((reportsByTeam, team) => {
    reportsByTeam[team.id] = prospects.reduce((teamReports, prospect) => {
      const report = getScoutingReportTemplate();
      const staff = team.staff || {};
      const regional = (staff.regionalScouts || []).find(scout =>
        scout.assignedRegion === prospect.collegeRegion);
      const quality = ((staff.headScout ? staff.headScout.rating : 50) +
        (regional ? regional.rating : 40)) / 2 +
        (regional && regional.positionSpecialty === prospect.pos ? 8 : 0) +
        (G && team.id === G.userTeamId ? getGmModifier("accuracy") * 3 : 0);
      const radius = Math.max(8, Math.ceil(19 - quality / 10));
      const estimate = Math.round(45 + prospect.draftGrade * 0.34);
      report.ovrRange = [Math.max(40, estimate - radius), Math.min(99, estimate + radius)];
      report.potRange = [Math.max(40, estimate + 11 - radius), Math.min(99, estimate + 11 + radius)];
      teamReports[prospect.id] = report;
      return teamReports;
    }, {});
    return reportsByTeam;
  }, {});
}

function initializeScoutingReports() {
  G.scoutingReports = createScoutingReports(G.teams, G.draftClass);
  G.teams.forEach(team => { team.interviewsRemaining = 15 + (team.id === G.userTeamId ? Math.floor(getGmModifier("interviews")) : 0); });
}

function getProspectScoutingReport(teamId, prospectId) {
  if (!G || !G.scoutingReports || !G.scoutingReports[teamId]) return null;
  return G.scoutingReports[teamId][prospectId] || null;
}

function isLateVeteranFreeAgent(player) {
  return Boolean(G && G.phase === "OFFSEASON" && G.offseasonStage === "FINAL_ROSTER" &&
    Array.isArray(G.freeAgents) && G.freeAgents.includes(player) && player.ovr >= 72 &&
    player.ovr <= 79 && getAccruedSeasons(player) > 0);
}

function getPlayerMarketAav(player, ignoreLateDiscount = false) {
  const positionValue = POSITION_MARKET_AAV[player.pos] || 2;
  const ageFactor = player.age <= 25 ? 1.05 : player.age <= 28 ? 1 : player.age === 29 ? 0.9 :
    player.age === 30 ? 0.8 : player.age === 31 ? 0.68 : player.age === 32 ? 0.56 : 0.45;
  const capBase = G && G.pendingSeasonRollover
    ? G.pendingSeasonRollover.nextLeagueBaseCap
    : G && G.leagueBaseCap;
  const capIndex = Number.isFinite(capBase) ? capBase / 255 : 1;
  const market = round1(Math.max(0.9, positionValue * Math.pow(1.075, player.ovr - 90) *
    ageFactor * capIndex));
  return !ignoreLateDiscount && isLateVeteranFreeAgent(player) ? roundMoney(market * 0.82) : market;
}

function getPlayerPreferences(player) {
  const preferences = player.preferences || {};
  return {
    winning: Number.isFinite(preferences.winning) ? preferences.winning : 50,
    role: Number.isFinite(preferences.role) ? preferences.role : 50,
    market: Number.isFinite(preferences.market) ? preferences.market : 50,
    loyalty: Number.isFinite(preferences.loyalty) ? preferences.loyalty : 50,
    basePay: Number.isFinite(preferences.basePay) ? preferences.basePay : 50
  };
}

function generateMotivationArchetype() {
  const roll = Math.random();
  return roll < 0.45 ? "Perennial Pro" : roll < 0.65 ? "Contract-Year Climber" :
    roll < 0.80 ? "Resilient Veteran" : "Complacent";
}

function generateContractTraits(random = Math.random) {
  const roll = random();
  return roll < 0.1 ? [CONTRACT_TRAITS[0]] : roll < 0.2 ? [CONTRACT_TRAITS[1]] : [];
}

function ensureContractTraits(player) {
  if (!Array.isArray(player.traits)) player.traits = generateContractTraits();
  return player.traits;
}

function genPlayer(pos, isRookie = false, tier = "depth", names = getReservedPlayerNames(G)) {
  const age = isRookie ? rand(21, 23) : rand(22, 33);
  const archetype = POSITION_ARCHETYPES[pos];
  if (!archetype) throw new Error(`Unknown player position "${pos}".`);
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
    name: generateUniquePlayerName(names),
    pos, age, ovr: baseOvr, pot, accruedSeasons: isRookie ? 0 : Math.max(0, age - 22),
    motivationArchetype: generateMotivationArchetype(),
    discipline: rand(45, 95),
    durability: rand(40, 99),
    toughness: rand(40, 99),
    campWear: 0,
    gamesMissedThisSeason: 0, gamesMissedLastSeason: 0, careerGamesMissed: 0,
    onIR: false, irWeeksElapsed: 0,
    technique: rand(45, 95),
    awareness: rand(45, 95),
    archetype: pick(archetype.archetypes),
    xp: 0,
    skillPoints: 0,
    snapShare: 0,
    archetypeBuckets: createArchetypeBuckets(pos),
    traits: [...generateContractTraits(), ...(Math.random() < 0.05 ? ["Ironbody"] : [])],
    hiddenTraits: HIDDEN_TRAITS.filter(trait =>
      !["ChipOnShoulder","OffFieldBaggage","WorkoutWarrior"].includes(trait) && Math.random() < 0.1),
    injury: null,
    preferences: { winning: rand(0, 100), role: rand(0, 100), market: rand(0, 100), loyalty: rand(0, 100), basePay: rand(0, 100) },
    squad: "ACTIVE",
    contract: { yearsLeft: yrs, baseSalary: baseSal, proratedBonus: bonusPerYr, originalYears: yrs },
    stats: createEmptyPlayerStats(),
    careerStats: createEmptyPlayerStats(),
    ...Object.fromEntries(PLAYER_ACCOLADE_KEYS.map(key => [key, 0])),
    careerStatsLastAddedYear: null,
    lastSeasonYear: null
  };
}

function ensureInitialFreeAgents(state) {
  if (!state || state.year !== 2026 || state.initialFreeAgentsInitialized ||
      state.phase === "OFFSEASON" || state.phase === "CONTRACT_DECISIONS") return;
  if (!Array.isArray(state.freeAgents)) state.freeAgents = [];
  if (!state.freeAgents.length) {
    const names = getReservedPlayerNames(state);
    const positions = Object.keys(POS_TARGETS);
    for (let index = 0; index < 100; index++) {
      const pos = positions[index % positions.length];
      const player = genPlayer(pos, false, "depth", names);
      const specialist = index < positions.length && ["K", "P", "LS"].includes(pos);
      player.age = specialist ? rand(31, 35) : index % 3 === 0 ? rand(21, 24) : rand(25, 33);
      player.accruedSeasons = Math.max(0, player.age - 22);
      player.ovr = specialist ? rand(78, 81) : rand(60, 77);
      player.pot = Math.max(player.ovr, Math.min(99, player.ovr + (player.age <= 24 ? rand(5, 16) : rand(0, 5))));
      player.contract = { yearsLeft: 0, originalYears: 0, baseSalary: 0, proratedBonus: 0 };
      player.previousTeamId = null;
      state.freeAgents.push(player);
    }
  }
  state.initialFreeAgentsInitialized = true;
}

const DRAFT_ROUND_PROFILES = [
  null,
  { ovr: [70, 79], pot: [84, 96], grade: [86, 99] },
  { ovr: [66, 75], pot: [80, 92], grade: [77, 91] },
  { ovr: [62, 72], pot: [76, 89], grade: [69, 83] },
  { ovr: [59, 69], pot: [72, 85], grade: [62, 77] },
  { ovr: [56, 66], pot: [68, 82], grade: [55, 71] },
  { ovr: [53, 63], pot: [64, 78], grade: [48, 65] },
  { ovr: [51, 61], pot: [61, 75], grade: [41, 59] }
];
const DRAFT_POSITION_POOL = [
  "QB","RB","RB","WR","WR","WR","TE","OL","OL","OL","OL",
  "DL","DL","DL","LB","LB","CB","CB","CB","S","S"
];
const DRAFT_SPECIAL_POSITIONS = ["K","P","LS"];

function getCombineRatingImpact(grade) {
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  return {
    impactOvr: clamp(Math.round((grade - 50) / 12), -4, 4),
    impactPot: clamp(Math.round((grade - 50) / 8), -6, 6)
  };
}

function getDraftProspectRatings(baseOvr, basePot, combine, footballIQ, gameSpeed, developmentImpact, isLateRoundGem) {
  const ovr = Math.min(82, Math.max(48,
    baseOvr + combine.impactOvr + Math.round((footballIQ - 70) / 25) + Math.round((gameSpeed - 70) / 25)));
  const projectedPot = basePot + combine.impactPot + developmentImpact;
  const pot = Math.min(99, Math.max(ovr, isLateRoundGem ? Math.max(88, projectedPot) : projectedPot));
  return { ovr, pot };
}

function genCombineResults(pos) {
  const fortyRanges = {
    QB: [4.55, 4.95], RB: [4.35, 4.70], WR: [4.30, 4.65], TE: [4.50, 4.90],
    OL: [4.85, 5.45], DL: [4.60, 5.15], LB: [4.45, 4.85], CB: [4.28, 4.60],
    S: [4.35, 4.72], K: [4.55, 5.05], P: [4.60, 5.10], LS: [4.65, 5.15]
  };
  const benchAverages = { QB: 17, RB: 20, WR: 18, TE: 23, OL: 29, DL: 28, LB: 24, CB: 17, S: 19, K: 16, P: 16, LS: 19 };
  const fortyRange = fortyRanges[pos];
  const forty = Number((fortyRange[0] + Math.random() * (fortyRange[1] - fortyRange[0])).toFixed(2));
  const bench = rand(14, 36);
  const vert = rand(28, 42);
  const shuttle = Number((4.0 + Math.random() * 0.7).toFixed(2));
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const expectedForty = (fortyRange[0] + fortyRange[1]) / 2;
  const speedScore = clamp(50 + (expectedForty - forty) * 55, 10, 99);
  const strengthScore = clamp(50 + (bench - benchAverages[pos]) * 2.4, 10, 99);
  const explosionScore = clamp(50 + (vert - 34) * 3, 10, 99);
  const agilityScore = clamp(50 + (4.35 - shuttle) * 24, 10, 99);
  const weights = ["OL","DL"].includes(pos) ? [0.2, 0.4, 0.22, 0.18] :
    ["RB","WR","CB","S"].includes(pos) ? [0.4, 0.12, 0.28, 0.2] :
    ["K","P","LS"].includes(pos) ? [0.2, 0.05, 0.45, 0.3] : [0.32, 0.25, 0.24, 0.19];
  const grade = Math.round(
    speedScore * weights[0] + strengthScore * weights[1] +
    explosionScore * weights[2] + agilityScore * weights[3]
  );
  const ratingImpact = getCombineRatingImpact(grade);
  return {
    forty, bench, vert, shuttle, grade,
    impactOvr: ratingImpact.impactOvr,
    impactPot: ratingImpact.impactPot
  };
}

function genDraftProspect(year, projectedRound, projectedPick, names = getReservedPlayerNames(G)) {
  const profile = projectedRound
    ? DRAFT_ROUND_PROFILES[projectedRound]
    : { ovr: [48, 57], pot: [56, 70], grade: [28, 46] };
  const specialTeamsProspect = (projectedRound >= 6 || !projectedRound) && Math.random() < 0.08;
  const pos = specialTeamsProspect ? pick(DRAFT_SPECIAL_POSITIONS) : pick(DRAFT_POSITION_POOL);
  const prospect = genPlayer(pos, true, "depth", names);
  const combine = genCombineResults(pos);
  const isLateRoundGem = projectedRound >= 5 && Math.random() < 0.02;
  const footballIQ = rand(40, 95);
  const gameSpeed = rand(45, 95);
  const developmentRoll = Math.random();
  const developmentTrait = isLateRoundGem
    ? developmentRoll < 0.65 ? "Elite" : "High"
    : developmentRoll < 0.07 ? "Elite" :
      developmentRoll < 0.29 ? "High" : developmentRoll < 0.82 ? "Normal" : "Limited";
  const developmentImpact = { Elite: 5, High: 2, Normal: 0, Limited: -4 }[developmentTrait];
  const baseOvr = rand(profile.ovr[0], profile.ovr[1]);
  const basePot = isLateRoundGem
    ? rand(88, 95)
    : Math.max(baseOvr + 3, rand(profile.pot[0], profile.pot[1]));
  const ratings = getDraftProspectRatings(
    baseOvr, basePot, combine, footballIQ, gameSpeed, developmentImpact, isLateRoundGem
  );
  const bounds = projectedRound === 1 ? [73, projectedPick <= 5 && Math.random() < 0.1 ? 84 : 82] :
    projectedRound === 2 ? [68, 76] : projectedRound === 3 ? [64, 72] :
      projectedRound ? [56, 68] : [48, 62];
  const ovr = Math.max(bounds[0], Math.min(bounds[1], ratings.ovr));
  const pot = ratings.pot;
  const consensusGrade = Math.min(99, Math.max(20,
    rand(profile.grade[0], profile.grade[1]) + Math.round((combine.grade - 50) * 0.08) -
    (isLateRoundGem ? rand(4, 9) : 0)));

  prospect.ovr = ovr;
  prospect.pot = pot;
  prospect.awareness = footballIQ;
  prospect.footballIQ = footballIQ;
  prospect.gameSpeed = gameSpeed;
  prospect.developmentTrait = developmentTrait;
  prospect.projectedRound = projectedRound;
  prospect.projectedPick = projectedPick;
  prospect.maximumInitialOvr = bounds[1];
  prospect.draftable = Boolean(projectedRound);
  prospect.draftYear = year;
  prospect.draftGrade = consensusGrade;
  prospect.lateRoundGem = isLateRoundGem;
  prospect.draftedBy = null;
  prospect.combine = combine;
  const rookieAav = round1(Math.max(0.9, 0.9 + (ovr - 55) * 0.12));
  prospect.contract = {
    yearsLeft: 4, originalYears: 4,
    baseSalary: round1(rookieAav * 0.55),
    proratedBonus: round1(rookieAav * 0.45 / 4)
  };
  return prospect;
}

function genDraftClass(year, names = getReservedPlayerNames(G)) {
  const prospects = [];
  for (let round = 1; round <= 7; round++) {
    for (let pickNumber = 1; pickNumber <= 32; pickNumber++) {
      prospects.push(genDraftProspect(year, round, pickNumber, names));
    }
  }
  for (let pickNumber = 33; pickNumber <= 64; pickNumber++) {
    prospects.push(genDraftProspect(year, 7, pickNumber, names));
  }
  for (let pickNumber = 1; pickNumber <= 44; pickNumber++) {
    prospects.push(genDraftProspect(year, null, pickNumber, names));
  }
  const surges = STAFF_REGIONS.slice().sort(() => Math.random() - 0.5).slice(0, rand(1, 2));
  const surgePositions = {
    Southeast: ["WR","CB"], Midwest: ["OL","DL"],
    West: ["QB","WR"], Northeast: ["LB","S"]
  };
  prospects.forEach(prospect => {
    prospect.collegeRegion = pick(STAFF_REGIONS);
    prospect.medicalGrade = rand(50, 99);
    const boost = surges.includes(prospect.collegeRegion) &&
      surgePositions[prospect.collegeRegion].includes(prospect.pos) ? 2 : 0;
    prospect.ovr = prospect.maximumInitialOvr === 84 ? rand(83, 84) :
      Math.min(prospect.maximumInitialOvr, prospect.ovr + boost);
    prospect.pot = Math.max(prospect.ovr, Math.min(99, prospect.pot + boost));
    prospect.lateRoundGem = false;
  });
  const choose = (pool, count) => pool.sort(() => Math.random() - 0.5).slice(0, count);
  choose(prospects.filter(prospect => prospect.projectedRound >= 5 && prospect.projectedRound <= 7), 3).forEach(prospect => {
    prospect.hiddenTraits.push("ChipOnShoulder");
    prospect.ovr = rand(71, 77);
    prospect.maskedOvr = rand(57, 63);
    prospect.isMaskedSleeper = true;
    prospect.pot = rand(80, 88);
    prospect.lateRoundGem = true;
  });
  const early = prospects.slice(0, 64);
  choose(early, rand(3, 5)).forEach(prospect => {
    prospect.hiddenTraits.push("OffFieldBaggage");
    prospect.combine.grade = Math.max(80, prospect.combine.grade);
    Object.assign(prospect.combine, getCombineRatingImpact(prospect.combine.grade));
    prospect.combine.vert = Math.max(38, prospect.combine.vert);
    prospect.combine.shuttle = Math.min(4.15, prospect.combine.shuttle);
  });
  choose(early.filter(prospect => !prospect.hiddenTraits.includes("OffFieldBaggage")), rand(4, 6))
    .forEach(prospect => {
      prospect.hiddenTraits.push("WorkoutWarrior");
      prospect.footballIQ = prospect.awareness = rand(40, 54);
      prospect.pot = prospect.ovr + rand(0, 3);
      prospect.combine.grade = 95;
      Object.assign(prospect.combine, getCombineRatingImpact(95));
      prospect.combine.forty = Math.max(4.2, Number((prospect.combine.forty - 0.2).toFixed(2)));
      prospect.combine.bench = 36;
      prospect.combine.vert = 42;
      prospect.combine.shuttle = 4;
      prospect.draftGrade = Math.min(99, prospect.draftGrade + 5);
    });
  prospects.forEach(prospect => {
    if (!prospect.projectedRound || prospect.isMaskedSleeper) return;
    const min = prospect.projectedRound === 1 ? 73 : prospect.projectedRound === 2 ? 68 :
      prospect.projectedRound === 3 ? 64 : 56;
    prospect.ovr = Math.max(min, Math.min(prospect.maximumInitialOvr, prospect.ovr));
    prospect.pot = Math.max(prospect.ovr, prospect.pot);
  });
  prospects.sort((a, b) => b.draftGrade - a.draftGrade);
  prospects.forEach((prospect, index) => { prospect.consensusRank = index + 1; });
  prospects.forEach(ensurePlayerBaselineRatings);
  return prospects;
}
function generateScheduleLegacy(teams) {
  const edges = [];
  const edgeSet = new Set();
  const addEdge = (a, b, count = 1) => {
    const lo = Math.min(a, b), hi = Math.max(a, b);
    const key = `${lo}-${hi}`;
    for (let i = 0; i < count; i++) {
      if (!edgeSet.has(key) || i > 0) {
        edges.push({ a: lo, b: hi });
      }
      edgeSet.add(key);
    }
  };
  const addUnique = (a, b) => {
    const lo = Math.min(a, b), hi = Math.max(a, b);
    const key = `${lo}-${hi}`;
    if (lo !== hi && !edgeSet.has(key)) {
      edgeSet.add(key);
      edges.push({ a: lo, b: hi });
    }
  };

  // Six division games, with each pair meeting twice.
  teams.forEach(team => {
    teams.filter(t => t.conf === team.conf && t.div === team.div && t.id !== team.id)
      .forEach(rival => addUnique(team.id, rival.id));
  });
  const divisionEdges = [...edges];
  edges.length = 0;
  divisionEdges.forEach(edge => addUnique(edge.a, edge.b));
  teams.forEach(team => {
    teams.filter(t => t.conf === team.conf && t.div === team.div && t.id !== team.id)
      .forEach(rival => {
        if (!edgeSet.has(`${Math.min(team.id, rival.id)}-${Math.max(team.id, rival.id)}-div2`)) {
          edgeSet.add(`${Math.min(team.id, rival.id)}-${Math.max(team.id, rival.id)}-div2`);
          edges.push({ a: team.id, b: rival.id });
        }
      });
  });

  // Four cross-conference division matchups.
  teams.filter(t => t.conf === "Federal").forEach(team => {
    const targetDivs = [...new Set(teams.filter(t => t.conf === "Continental").map(t => t.div))];
    targetDivs.forEach((targetDiv, index) => {
      const pool = teams.filter(t => t.conf === "Continental" && t.div === targetDiv);
      addUnique(team.id, pool[(team.id + index) % pool.length].id);
    });
  });

  // Seven rotating same-conference opponents outside the division.
  ["Federal", "Continental"].forEach(conf => {
    const confTeams = teams.filter(t => t.conf === conf);
    confTeams.forEach(team => {
      const candidates = confTeams
        .filter(t => t.div !== team.div && t.id !== team.id)
        .sort((a, b) => {
          const da = edges.filter(e => e.a === team.id || e.b === team.id).length;
          const db = edges.filter(e => e.a === team.id || e.b === team.id).length;
          return da - db;
        });
      let added = 0;
      for (const rival of candidates) {
        if (edges.filter(e => e.a === team.id || e.b === team.id).length >= 17) break;
        if (edges.filter(e => e.a === rival.id || e.b === rival.id).length >= 17) continue;
        const before = edges.length;
        addUnique(team.id, rival.id);
        if (edges.length > before) added++;
        if (added >= 7) break;
      }
    });
  });

  const remaining = [...edges];
  const weeks = Array.from({ length: 18 }, () => []);
  for (let w = 0; w < 17 && remaining.length; w++) {
    const available = teams.map(t => t.id);
    while (available.length >= 2) {
      const candidates = remaining
        .filter(e => available.includes(e.a) && available.includes(e.b))
        .sort(() => Math.random() - 0.5);
      if (!candidates.length) break;
      const edge = candidates[0];
      const homeId = Math.random() < 0.5 ? edge.a : edge.b;
      const awayId = homeId === edge.a ? edge.b : edge.a;
      weeks[w].push({ homeId, awayId, played: false, homeScore: 0, awayScore: 0, logs: [] });
      available.splice(available.indexOf(edge.a), 1);
      available.splice(available.indexOf(edge.b), 1);
      remaining.splice(remaining.indexOf(edge), 1);
    }
  }

  while (remaining.length) {
    const edge = remaining[0];
    let placed = false;
    for (let w = 0; w < 18 && !placed; w++) {
      if (weeks[w].some(g => g.homeId === edge.a || g.awayId === edge.a ||
                             g.homeId === edge.b || g.awayId === edge.b)) continue;
      const homeId = Math.random() < 0.5 ? edge.a : edge.b;
      const awayId = homeId === edge.a ? edge.b : edge.a;
      weeks[w].push({ homeId, awayId, played: false, homeScore: 0, awayScore: 0, logs: [] });
      remaining.shift();
      placed = true;
    }
    if (!placed) break;
  }
  return weeks;
}

function generateSchedule(teams) {
  const makeGame = (a, b, reverseHome = null) => {
    const home = reverseHome ? b : a;
    const away = reverseHome ? a : b;
    return { homeId: home.id, awayId: away.id, played: false, homeScore: 0, awayScore: 0, logs: [] };
  };
  const shuffle = values => [...values].sort(() => Math.random() - 0.5);
  const divisionGroups = [];
  const divisionGames = new Set();
  [...new Set(teams.map(team => `${team.conf}-${team.div}`))].forEach(key => {
    const [conf, div] = key.split("-");
    divisionGroups.push(shuffle(teams.filter(team => team.conf === conf && team.div === div)));
  });
  const rounds = Array.from({ length: 17 }, () => []);
  const divisionPairings = [
    [[0, 1], [2, 3]],
    [[0, 2], [1, 3]],
    [[0, 3], [1, 2]]
  ];

  // Six division games: every rival twice, with home/away reversed.
  for (let roundIndex = 0; roundIndex < 6; roundIndex++) {
    divisionGroups.forEach(group => {
      divisionPairings[roundIndex % 3].forEach(([a, b]) => {
        const matchup = makeGame(group[a], group[b], roundIndex >= 3);
        rounds[roundIndex].push(matchup);
        divisionGames.add(matchup);
      });
    });
  }

  // Seven conference games using balanced, non-division pairings.
  ["Federal", "Continental"].forEach(conf => {
    const groups = divisionGroups.filter(group => group[0].conf === conf);
    if (groups.length !== 4 || groups.some(group => group.length !== 4)) {
      throw new Error(`Cannot build a 17-game schedule for ${conf}: expected four divisions of four teams.`);
    }
    for (let roundIndex = 0; roundIndex < 7; roundIndex++) {
      const divisionPairs = roundIndex < 4 ? [[0, 1], [2, 3]] : [[0, 2], [1, 3]];
      const rotation = roundIndex < 4 ? roundIndex : roundIndex - 4;
      divisionPairs.forEach(([leftIndex, rightIndex]) => {
        for (let teamIndex = 0; teamIndex < 4; teamIndex++) {
          const left = groups[leftIndex][teamIndex];
          const right = groups[rightIndex][(teamIndex + rotation) % 4];
          rounds[6 + roundIndex].push(makeGame(left, right));
        }
      });
    }
  });

  // Four distinct interconference opponents per team.
  const federal = shuffle(teams.filter(team => team.conf === "Federal"));
  const continental = shuffle(teams.filter(team => team.conf === "Continental"));
  for (let roundIndex = 0; roundIndex < 4; roundIndex++) {
    for (let i = 0; i < 16; i++) {
      rounds[13 + roundIndex].push(makeGame(federal[i], continental[(i + roundIndex * 4) % 16]));
    }
  }

  // Orient the 11 non-division games per team to finish with eight or nine home games.
  const dummyId = Math.max(...teams.map(team => team.id)) + 1;
  const edges = [];
  rounds.forEach(round => round.forEach(matchup => {
    if (!divisionGames.has(matchup)) edges.push({ a: matchup.homeId, b: matchup.awayId, matchup });
  }));
  teams.forEach(team => edges.push({ a: dummyId, b: team.id, matchup: null }));
  const adjacency = new Map([...teams.map(team => team.id), dummyId].map(id => [id, []]));
  edges.forEach((edge, index) => {
    adjacency.get(edge.a).push(index);
    adjacency.get(edge.b).push(index);
  });
  const usedEdges = new Set();
  const stack = [{ id: dummyId, enteringEdge: null }];
  const circuit = [];
  while (stack.length) {
    const current = stack[stack.length - 1];
    const edgeIndex = adjacency.get(current.id).find(index => !usedEdges.has(index));
    if (edgeIndex === undefined) {
      circuit.push(stack.pop());
      continue;
    }
    usedEdges.add(edgeIndex);
    const edge = edges[edgeIndex];
    const nextId = edge.a === current.id ? edge.b : edge.a;
    stack.push({ id: nextId, enteringEdge: edgeIndex });
  }
  circuit.reverse();
  for (let i = 1; i < circuit.length; i++) {
    const edge = edges[circuit[i].enteringEdge];
    if (edge.matchup) {
      edge.matchup.homeId = circuit[i - 1].id;
      edge.matchup.awayId = circuit[i].id;
    }
  }

  // Move one game per team from Weeks 5–14 to Week 18 to create league-style byes.
  function chooseByeGames() {
    const byeWeeks = Array.from({ length: 10 }, (_, index) => index + 4);
    const gamesPerWeek = shuffle([2, 2, 2, 2, 2, 2, 1, 1, 1, 1]);
    const usedTeams = new Set();
    const selected = [];
    let visited = 0;

    function combinations(round, count) {
      const results = [];
      function collect(start, chosen, chosenTeams) {
        if (chosen.length === count) {
          results.push([...chosen]);
          return;
        }
        for (let i = start; i < round.length; i++) {
          const matchup = round[i];
          if (usedTeams.has(matchup.homeId) || usedTeams.has(matchup.awayId) ||
              chosenTeams.has(matchup.homeId) || chosenTeams.has(matchup.awayId)) continue;
          chosen.push(matchup);
          chosenTeams.add(matchup.homeId);
          chosenTeams.add(matchup.awayId);
          collect(i + 1, chosen, chosenTeams);
          chosenTeams.delete(matchup.homeId);
          chosenTeams.delete(matchup.awayId);
          chosen.pop();
        }
      }
      collect(0, [], new Set());
      return shuffle(results);
    }

    function assign(remainingWeeks) {
      if (++visited > 50000) return false;
      if (!remainingWeeks.length) return usedTeams.size === teams.length;

      let chosenIndex = -1;
      let options = null;
      remainingWeeks.forEach((weekIndex, index) => {
        const weekOptions = combinations(rounds[weekIndex], gamesPerWeek[byeWeeks.indexOf(weekIndex)]);
        if (options === null || weekOptions.length < options.length) {
          chosenIndex = index;
          options = weekOptions;
        }
      });
      if (!options || !options.length) return false;

      const weekIndex = remainingWeeks[chosenIndex];
      for (const option of options) {
        option.forEach(matchup => {
          usedTeams.add(matchup.homeId);
          usedTeams.add(matchup.awayId);
          selected.push({ weekIndex, matchup });
        });
        const nextWeeks = remainingWeeks.filter((_, index) => index !== chosenIndex);
        if (assign(nextWeeks)) return true;
        option.forEach(matchup => {
          usedTeams.delete(matchup.homeId);
          usedTeams.delete(matchup.awayId);
          selected.pop();
        });
      }
      return false;
    }

    return assign(byeWeeks) ? selected : null;
  }

  let byeGames = null;
  for (let attempt = 0; attempt < 20 && !byeGames; attempt++) {
    rounds.sort(() => Math.random() - 0.5);
    byeGames = chooseByeGames();
  }
  if (!byeGames) throw new Error("Unable to place all team byes between Weeks 5 and 14.");

  const weeks = [...rounds.map(round => [...round]), []];
  byeGames.forEach(({ weekIndex, matchup }) => {
    const round = weeks[weekIndex];
    round.splice(round.indexOf(matchup), 1);
    weeks[17].push(matchup);
  });
  ensureScheduleGameDays(weeks);
  return weeks;
}

function ensureScheduleGameDays(schedule) {
  if (!Array.isArray(schedule)) return;
  schedule.forEach((week, index) => {
    if (!Array.isArray(week)) return;
    week.forEach((game, gameIndex) => {
      if (!Number.isInteger(game.day)) game.day = index > 0 && gameIndex === 0 ? 4 : 7;
    });
  });
}

function initNewLeague(userTeamIdx = 31, settings = null) {
  const baseCap = 255.0;
  const playerNames = getReservedPlayerNames(null);
  const starEligible = ["QB","RB","WR","TE","OL","DL","LB","CB","S"];
  const teams = TEAMS_DATA.map((t, idx) => {
    const roster = [];
    const starPositions = [...starEligible].sort(() => Math.random() - 0.5).slice(0, rand(3, 5));

    Object.entries(POS_TARGETS).forEach(([pos, count]) => {
      for (let i = 0; i < count; i++) {
        let tier = "depth";
        if (i === 0 && starPositions.includes(pos)) tier = "star";
        else if (i === 0 || (i === 1 && count >= 6 && Math.random() < 0.45)) tier = "starter";
        const p = genPlayer(pos, false, tier, playerNames);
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
      const p = genPlayer(pos, false, "depth", playerNames);
      p.age = rand(21, 25);
      p.pot = Math.min(86, p.ovr + rand(8, 16));
      p.squad = "PS";
      p.contract = { yearsLeft: 1, baseSalary: 0.3, proratedBonus: 0, originalYears: 1 };
      roster.push(p);
    });

    const active = roster.filter(player => player.squad === "ACTIVE");
    const payroll = active.reduce((sum, player) => sum + player.contract.baseSalary, 0);
    const proration = active.reduce((sum, player) => sum + player.contract.proratedBonus, 0);
    const salaryFactor = baseCap * 0.84 / payroll;
    const bonusFactor = baseCap * 0.04 / proration;
    active.forEach(player => {
      player.contract.baseSalary = round1(player.contract.baseSalary * salaryFactor);
      player.contract.proratedBonus = round1(player.contract.proratedBonus * bonusFactor);
    });

    const staff = createTeamStaff();
    return {
      id: idx, city: t.city, name: t.name, abbr: t.abbr, conf: t.conf, div: t.div,
      marketSize: t.mkt, primary: t.primary, secondary: t.secondary,
      wins: 0, losses: 0, pf: 0, pa: 0,
      clinchStatus: null, depthChart: createDefaultDepthChart(roster),
      subPackages: createDefaultSubPackages(), lateSeasonYouthRotation: "auto",
      cash: 85.0, rolloverCap: round1(rand(4, 15)),
      deadCapCurrent: 0, deadCapNext: 0, postJune1CutsRemaining: 2,
      schemes: createTeamSchemes(),
      owner: createTeamOwner(staff),
      interviewsRemaining: 15,
      stadium: { name: t.city + " " + t.name + " Arena", capacity: Math.round(62000 + t.mkt * 6000), tier: 1 },
      staff,
      roster,
      draftPicks: [2027,2028,2029].flatMap(year => [1,2,3,4,5,6,7].map(round => ({
        year, round, pick: idx + 1, originalTeamId: idx,
        origTeamId: idx, currentTeamId: idx, teamId: idx
      })))
    };
  });

  G = {
    schemaVersion: SCHEMA_VERSION, settings: settings ? { ...settings } : {},
    year: 2026, week: 1, phase: "REGULAR", userTeamId: userTeamIdx,
    offseasonStage: null,
    scheduleRulesVersion: SCHEDULE_RULES_VERSION,
    playoffs: null, champions: [], freeAgents: [],
    pendingContractDecisions: [], pendingSeasonRollover: null,
    leagueBaseCap: baseCap, leagueRevenueIndex: 1.0,
    teams, schedule: generateSchedule(teams),
    lastWeekLogs: [], draftClass: genDraftClass(2027, playerNames), draftPickIdx: 0,
    draftYear: null, draftPicks: [], draftHistory: [], draftTradeHistory: [], draftTradeOffers: [],
    scoutingReports: {}, gmProfile: createGmProfile({ teamId:userTeamIdx }), gmLineage: [],
    gmOwner: { approval: 50, directive: "Win at least 9 regular-season games" },
    news: ["2026 Season Ready! Manage your 53-man active roster, 16-man practice squad, cap rollover, and stadium revenue."]
  };
  ensureSettingsDefaults(G);
  ensureInitialFreeAgents(G);
  ensureBaselineRatings(G);
  G.scoutingReports = createScoutingReports(G.teams, G.draftClass);
  ensureHistoricalSeeds(G);
  G.teams.forEach(team => { ensureTeamGameplayState(team); applyTrainingCampWear(team, G.year); });
  const capFailure = ensureCpuCapCompliance();
  if (capFailure) throw new Error(`${capFailure.team.city} ${capFailure.team.name} cannot clear its ${fmtM(capFailure.deficit)} cap deficit.`);
  seedOpeningCashObligations(G);
  G.staffCandidates = [];
  G.staffCandidateNextId = 1;
  G.teams.forEach(team => generateOwnerMandate(team, G.year));
  generateStaffMarket();
  return saveGame();
}

function ensureStats(p) {
  if (!p.stats) p.stats = {};
  PLAYER_STAT_KEYS.forEach(key => { if (typeof p.stats[key] !== "number") p.stats[key] = 0; });
  return p.stats;
}

function ensureCareerStats(p) {
  if (!p.careerStats) p.careerStats = {};
  PLAYER_STAT_KEYS.forEach(key => { if (typeof p.careerStats[key] !== "number") p.careerStats[key] = 0; });
  return p.careerStats;
}

function addCurrentSeasonToCareer(p, seasonYear) {
  if (p.careerStatsLastAddedYear === seasonYear) return;
  const seasonStats = ensureStats(p);
  const careerStats = ensureCareerStats(p);
  if (!Array.isArray(p.seasonStatHistory)) p.seasonStatHistory = [];
  if (!p.seasonStatHistory.some(entry => entry.year === seasonYear)) {
    const teams = p.seasonStatTeams || [];
    p.seasonStatHistory.push({ year:seasonYear,
      team:p.seasonStatTeamsIncomplete ? "Unknown" :
        teams.length === 1 ? teams[0] : teams.length > 1 ? "Multiple teams" : "Unknown",
      stats:{ ...seasonStats } });
  }
  PLAYER_STAT_KEYS.forEach(key => { careerStats[key] += seasonStats[key]; });
  p.careerStatsLastAddedYear = seasonYear;
  p.lastSeasonYear = seasonYear;
}

function openSaveDatabase() {
  if (!saveDatabasePromise) {
    saveDatabasePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(SAVE_DATABASE_NAME, 1);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(SAVE_OBJECT_STORE)) {
          database.createObjectStore(SAVE_OBJECT_STORE, { keyPath: "id" });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("Unable to open the franchise save database."));
      request.onblocked = () => reject(new Error("Franchise save database upgrade is blocked by another open tab."));
    });
  }
  return saveDatabasePromise;
}

function readSaveRecords(database) {
  return new Promise((resolve, reject) => {
    const request = database.transaction(SAVE_OBJECT_STORE, "readonly").objectStore(SAVE_OBJECT_STORE).getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Unable to read franchise saves."));
  });
}

function putSaveSlot(slotId, game) {
  return openSaveDatabase().then(database => new Promise((resolve, reject) => {
    const transaction = database.transaction(SAVE_OBJECT_STORE, "readwrite");
    transaction.objectStore(SAVE_OBJECT_STORE).put({ id: slotId, game });
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error(`Unable to save franchise slot ${slotId}.`));
    transaction.onabort = () => reject(transaction.error || new Error(`Saving franchise slot ${slotId} was aborted.`));
  }));
}

function isV2SavePayload(game) {
  return Boolean(game && typeof game === "object" && game.schemaVersion === SCHEMA_VERSION);
}

function discardSaveSlotIfObsolete(slotId) {
  return openSaveDatabase().then(database => new Promise((resolve, reject) => {
    const transaction = database.transaction(SAVE_OBJECT_STORE, "readwrite");
    const store = transaction.objectStore(SAVE_OBJECT_STORE);
    const request = store.get(slotId);
    request.onsuccess = () => {
      const record = request.result;
      if (record && record.game !== null && typeof record.game !== "undefined" &&
          !isV2SavePayload(record.game)) {
        store.delete(slotId);
      }
    };
    request.onerror = () => reject(request.error || new Error(`Unable to inspect franchise slot ${slotId}.`));
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error(`Unable to reset obsolete franchise slot ${slotId}.`));
    transaction.onabort = () => reject(transaction.error || new Error(`Resetting obsolete franchise slot ${slotId} was aborted.`));
  }));
}

function getSaveSlots() {
  return openSaveDatabase().then(database => readSaveRecords(database).then(records => {
    const obsoleteRecords = records.filter(record =>
      record.game !== null && typeof record.game !== "undefined" &&
      !isV2SavePayload(record.game));
    return Promise.all(obsoleteRecords.map(record => discardSaveSlotIfObsolete(record.id)))
      .then(() => readSaveRecords(database))
      .then(currentRecords => Array.from({ length: MAX_SAVE_SLOTS }, (_, index) => {
        const savedSlot = currentRecords.find(record => record.id === index + 1);
        return { id: index + 1, game: savedSlot ? savedSlot.game : null };
      }));
  }));
}

function deleteSaveSlotData(slotId) {
  return openSaveDatabase().then(database => new Promise((resolve, reject) => {
    const transaction = database.transaction(SAVE_OBJECT_STORE, "readwrite");
    transaction.objectStore(SAVE_OBJECT_STORE).delete(slotId);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error(`Unable to delete franchise slot ${slotId}.`));
    transaction.onabort = () => reject(transaction.error || new Error(`Deleting franchise slot ${slotId} was aborted.`));
  }));
}

function saveGame() {
  if (activeSaveSlotId === null) throw new Error("Select a save slot before saving the game.");
  if (!G || G.schemaVersion !== SCHEMA_VERSION) {
    throw new Error(`Cannot save a franchise without schema version ${SCHEMA_VERSION}.`);
  }
  ensureBaselineRatings(G);
  const snapshot = JSON.parse(JSON.stringify(G));
  const write = saveWriteQueue.then(() => putSaveSlot(activeSaveSlotId, snapshot));
  saveWriteQueue = write.then(() => undefined, () => undefined);
  return write;
}

function getContractRosterAndWorkoutBonus(contract) {
  return (contract.rosterBonus || 0) + (contract.workoutBonus || 0);
}

function getPlayerContractCapHit(player) {
  return player.contract.baseSalary + player.contract.proratedBonus +
    getContractRosterAndWorkoutBonus(player.contract);
}

function getPaidPlayerBaseSalary(player, team = null) {
  const owner = team || G.teams.find(candidate => candidate.roster.includes(player));
  if (!owner) return 0;
  const year = getCurrentPlayerPaymentYear();
  return (owner.playerCashPayments || []).filter(payment =>
    payment.year === year && payment.playerId === player.id && payment.category === "baseSalary")
    .reduce((sum, payment) => sum + payment.amountDollars, 0) / 1000000;
}

function getTeamCapInfo(team) {
  const effectiveCap = roundMoney(G.leagueBaseCap + team.rolloverCap);
  let activeCap = 0, psCap = 0, rightsCap = 0, offerSheetCap = 0;
  team.roster.forEach(p => {
    if (p.squad === "PS") psCap += 0.3;
    else activeCap += getPlayerContractCapHit(p);
  });
  (G.freeAgents || []).forEach(player => {
    if (player.freeAgentRights && player.freeAgentRights.teamId === team.id) {
      rightsCap += player.freeAgentRights.salary;
    }
  });
  (G.offerSheets || []).forEach(sheet => {
    if (sheet.status === "PENDING" && sheet.signingTeamId === team.id) offerSheetCap += sheet.capHit;
  });
  activeCap += rightsCap + offerSheetCap;
  const totalUsed = roundMoney(activeCap + psCap + team.deadCapCurrent);
  return {
    baseCap: G.leagueBaseCap, rollover: team.rolloverCap, effectiveCap,
    activeCap: roundMoney(activeCap), psCap: roundMoney(psCap),
    rightsCap: round1(rightsCap), offerSheetCap: round1(offerSheetCap),
    deadCapCurrent: roundMoney(team.deadCapCurrent), deadCapNext: roundMoney(team.deadCapNext),
    totalUsed, space: roundMoney(effectiveCap - totalUsed)
  };
}

function getCutDeadCap(player) {
  const perYr = player.contract.proratedBonus;
  const remainingBonus = getRemainingProratedBonus(player.contract);
  const contract = player.contract;
  const vestedYears = Math.min(contract.yearsLeft, contract.guaranteedBaseYears || 0);
  const futureBase = Number.isFinite(contract.baseSalaryAfterRestructure)
    ? contract.baseSalaryAfterRestructure : contract.baseSalary;
  const guaranteedSchedule = Array.isArray(contract.guaranteedBaseSchedule) ? contract.guaranteedBaseSchedule : [];
  const guaranteedByYear = Array.from({ length: Math.max(vestedYears, guaranteedSchedule.length) }, (_, index) => {
    const salary = index === 0 ? contract.baseSalary : Array.isArray(contract.baseSalarySchedule)
      ? contract.baseSalarySchedule[index] || 0 : futureBase;
    return Math.max(index < vestedYears ? salary : 0, guaranteedSchedule[index] || 0);
  }).reduce((sum, amount) => sum + amount, 0);
  const guaranteedBase = roundMoney(Math.max(guaranteedByYear,
    (contract.guaranteedAmount || 0) - remainingBonus, 0));
  const year = getCurrentPlayerPaymentYear();
  const paidBonuses = (contract.rosterBonusPaidYear === year ? contract.rosterBonus || 0 : 0) +
    (contract.workoutBonusPaidYear === year ? contract.workoutBonus || 0 : 0);
  const paidBase = getPaidPlayerBaseSalary(player);
  const additionalPaidBase = Math.max(0, paidBase - Math.min(contract.baseSalary, guaranteedBase));
  const totalAccel = roundMoney(remainingBonus + guaranteedBase + paidBonuses + additionalPaidBase);
  const currentHit = roundMoney(getPlayerContractCapHit(player));
  return {
    totalAccel, currentHit, netSavingsNow: roundMoney(currentHit - totalAccel),
    guaranteedBase,
    postJuneNow: roundMoney(perYr + guaranteedBase + paidBonuses + additionalPaidBase),
    postJuneNext: round1(Math.max(0, remainingBonus - perYr))
  };
}

function getRemainingProratedBonus(contract) {
  if (Array.isArray(contract.bonusProrationSchedule)) {
    return round1(contract.bonusProrationSchedule.reduce((sum, amount) => sum + amount, 0));
  }
  return round1(Math.max(0, contract.yearsLeft) * contract.proratedBonus);
}

function getPostJune1CutsRemaining(team) {
  return Number.isInteger(team.postJune1CutsRemaining)
    ? Math.max(0, Math.min(2, team.postJune1CutsRemaining)) : 2;
}
