const express = require('express');
const http = require('http');
const os = require('os');
const { Server } = require('socket.io');
const path = require('path');
const fs = require('fs');
const storage = require('./storage');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' },
  pingInterval: 5000,
  pingTimeout: 7000
});

const PORT = process.env.PORT || 3000;
const ADMIN_CODE = '281005';

const DATA_DIR = path.join(__dirname, 'data');
const STATIONS_FILE = path.join(DATA_DIR, 'stations_config.json');
const INGREDIENTS_FILE = path.join(DATA_DIR, 'ingredients_config.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'game_settings.json');
const UPLOADS_DIR = path.join(__dirname, 'public', 'uploads');

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(path.join(UPLOADS_DIR, 'stations'))) fs.mkdirSync(path.join(UPLOADS_DIR, 'stations'), { recursive: true });
if (!fs.existsSync(path.join(UPLOADS_DIR, 'ingredients'))) fs.mkdirSync(path.join(UPLOADS_DIR, 'ingredients'), { recursive: true });

// מאגר סרטוני חתולים שונים לכל רמז
const CAT_VIDEOS = [
  '/videos/cat_1.mp4',
  '/videos/cat_2.mp4',
  '/videos/cat_3.mp4',
  '/videos/cat_4.mp4',
  '/videos/cat_5.mp4',
  '/videos/cat_6.mp4'
];

function getCatVideoForHint(stationId, hintIndex) {
  const sNum = parseInt(stationId) || 1;
  const hNum = parseInt(hintIndex) || 1;
  const idx = Math.abs((sNum * 3 + hNum - 1)) % CAT_VIDEOS.length;
  return CAT_VIDEOS[idx];
}

function getLocalLanIp() {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal && !net.address.startsWith('169.254.')) {
        return net.address;
      }
    }
  }
  return 'localhost';
}

app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json({ limit: '25mb' }));

// --- נתוני המשחק הדינמיים (נטענים 100% מקבצי הקונפיגורציה של פאנל המנהלים) ---
let STATIONS = [];
let INGREDIENTS = [];
let gameSettings = {
  gameTitle: 'המירוץ למיליון',
  ingredientsBarTitle: 'מצרכים שנאספו במירוץ',
  victoryTitle: 'כל הכבוד! סיימתם את המירוץ!',
  victorySubtitle: 'השלמתם בהצלחה את כל התחנות במשחק!',
  victoryTaskTitle: 'המשימה הסופית:',
  victoryTaskText: 'גשו מיד אל המנחה לקבלת ההנחיות האחרונות!'
};

function sanitizeStation(raw, fallbackId) {
  const id = parseInt(raw.id) || fallbackId || 1;
  const hintsArr = Array.isArray(raw.hints)
    ? raw.hints.map(h => String(h).trim()).filter(h => h.length > 0)
    : (raw.hint && String(raw.hint).trim() ? [String(raw.hint).trim()] : []);
  const parsedLockout = parseInt(raw.solutionLockoutMinutes);
  return {
    id,
    name: String(raw.name || `תחנה ${id}`).trim(),
    location: raw.location !== undefined ? String(raw.location).trim() : '',
    question: raw.question !== undefined ? String(raw.question) : '',
    answer: raw.answer !== undefined ? String(raw.answer).trim() : '',
    image: raw.image !== undefined ? String(raw.image).trim() : '',
    hint: hintsArr[0] || '',
    hints: hintsArr,
    allowSolutionReveal: raw.allowSolutionReveal !== false && raw.allowSolutionReveal !== 'false',
    solutionLockoutMinutes: isNaN(parsedLockout) ? 10 : Math.max(0, parsedLockout),
    isFinal: raw.isFinal === true || raw.isFinal === 'true' || raw.type === 'admin_custom_final'
  };
}

function normalizeStationsOrder() {
  // תחנת הסיום (אם מסומנת) תמיד נשארת בסוף המערך
  const finalStations = STATIONS.filter(s => s.isFinal);
  let finalStation = null;
  if (finalStations.length > 0) {
    finalStation = finalStations[finalStations.length - 1];
    STATIONS.forEach(s => {
      if (s !== finalStation) s.isFinal = false;
    });
  }

  const normalStations = STATIONS.filter(s => s !== finalStation);
  normalStations.sort((a, b) => a.id - b.id);

  // וידוא מזהים עוקבים ונקיים 1..N
  normalStations.forEach((s, idx) => {
    s.id = idx + 1;
  });

  if (finalStation) {
    finalStation.id = normalStations.length + 1;
    STATIONS = [...normalStations, finalStation];
  } else {
    STATIONS = [...normalStations];
  }
}

function loadStationConfigs() {
  try {
    if (fs.existsSync(STATIONS_FILE)) {
      const data = JSON.parse(fs.readFileSync(STATIONS_FILE, 'utf8'));
      if (Array.isArray(data)) {
        STATIONS = data.map((cfg, idx) => sanitizeStation(cfg, idx + 1));
        normalizeStationsOrder();
      }
    } else {
      STATIONS = [];
      saveStationConfigs();
    }
  } catch (err) {
    console.error('Error loading stations config:', err);
    STATIONS = [];
  }
}

function saveStationConfigs() {
  try {
    normalizeStationsOrder();
    fs.writeFileSync(STATIONS_FILE, JSON.stringify(STATIONS, null, 2), 'utf8');
    storage.persistLater(STATIONS_FILE);
  } catch (err) {
    console.error('Error saving stations config:', err);
  }
}

function sanitizeIngredient(raw, fallbackId) {
  const id = parseInt(raw.id) || fallbackId || 1;
  const unlockAfter = parseInt(raw.unlockAfterStations);
  return {
    id,
    unlockAfterStations: isNaN(unlockAfter) ? 1 : Math.max(1, unlockAfter),
    name: String(raw.name || `מצרך ${id}`).trim(),
    desc: raw.desc !== undefined ? String(raw.desc).trim() : '',
    icon: raw.icon !== undefined && String(raw.icon).trim() !== '' ? String(raw.icon).trim() : '🎁',
    image: raw.image !== undefined ? String(raw.image).trim() : ''
  };
}

function loadIngredientConfigs() {
  try {
    if (fs.existsSync(INGREDIENTS_FILE)) {
      const data = JSON.parse(fs.readFileSync(INGREDIENTS_FILE, 'utf8'));
      if (Array.isArray(data)) {
        INGREDIENTS = data.map((cfg, idx) => sanitizeIngredient(cfg, idx + 1));
        INGREDIENTS.sort((a, b) => a.unlockAfterStations - b.unlockAfterStations || a.id - b.id);
      }
    } else {
      INGREDIENTS = [];
      saveIngredientConfigs();
    }
  } catch (err) {
    console.error('Error loading ingredients config:', err);
    INGREDIENTS = [];
  }
}

function saveIngredientConfigs() {
  try {
    INGREDIENTS.sort((a, b) => a.unlockAfterStations - b.unlockAfterStations || a.id - b.id);
    fs.writeFileSync(INGREDIENTS_FILE, JSON.stringify(INGREDIENTS, null, 2), 'utf8');
    storage.persistLater(INGREDIENTS_FILE);
  } catch (err) {
    console.error('Error saving ingredients config:', err);
  }
}

function loadGameSettings() {
  try {
    if (fs.existsSync(SETTINGS_FILE)) {
      const data = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));
      if (data && typeof data === 'object') {
        gameSettings = { ...gameSettings, ...data };
      }
    } else {
      saveGameSettings();
    }
  } catch (err) {
    console.error('Error loading game settings:', err);
  }
}

function saveGameSettings() {
  try {
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(gameSettings, null, 2), 'utf8');
    storage.persistLater(SETTINGS_FILE);
  } catch (err) {
    console.error('Error saving game settings:', err);
  }
}

// --- אימות תשובה מחמיר: מתקבלת אך ורק התשובה שהוגדרה בפאנל המנהלים! ---
function normalizeAnswerText(val) {
  return String(val || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '');
}

function isAnswerStrictlyCorrect(station, submittedRaw) {
  if (!station) return false;
  const expectedRaw = String(station.answer || '').trim();
  if (!expectedRaw) return false;

  const submittedNorm = normalizeAnswerText(submittedRaw);
  if (!submittedNorm) return false;

  // רק התשובה שמוגדרת בדף המנהלים תתקבל (אם המנהל הפריד אפשרויות במפורש ע"י |, נבדוק כל אחת מהן במדויק)
  const allowedList = expectedRaw
    .split('|')
    .map(part => normalizeAnswerText(part))
    .filter(part => part.length > 0);

  return allowedList.includes(submittedNorm);
}

// --- CRUD לתחנות ---
function applyStationUpdate({ stationId, newId, name, location, question, answer, image, hint, hints, allowSolutionReveal, solutionLockoutMinutes, isFinal }) {
  const sId = parseInt(stationId);
  const st = STATIONS.find(s => s.id === sId);
  if (!st) return null;

  if (allowSolutionReveal !== undefined) {
    st.allowSolutionReveal = (allowSolutionReveal === true || allowSolutionReveal === 'true');
  }

  if (solutionLockoutMinutes !== undefined) {
    const lm = parseInt(solutionLockoutMinutes);
    st.solutionLockoutMinutes = isNaN(lm) ? 10 : Math.max(0, lm);
  }

  if (isFinal !== undefined) {
    const wantFinal = (isFinal === true || isFinal === 'true');
    if (wantFinal) {
      STATIONS.forEach(s => { s.isFinal = false; });
      st.isFinal = true;
    } else {
      st.isFinal = false;
    }
  }

  if (name !== undefined && String(name).trim() !== '') {
    st.name = String(name).trim();
  }

  if (location !== undefined) st.location = String(location).trim();
  if (question !== undefined) st.question = String(question);
  if (answer !== undefined) st.answer = String(answer).trim();
  if (image !== undefined) st.image = String(image).trim();

  if (hints !== undefined && Array.isArray(hints)) {
    st.hints = hints.map(h => String(h).trim()).filter(h => h.length > 0);
    st.hint = st.hints[0] || '';
  } else if (hint !== undefined) {
    st.hint = String(hint).trim();
    st.hints = st.hint ? [st.hint] : [];
  }

  // שינוי מיקום מספרי (אם לא תחנת סיום)
  if (!st.isFinal && newId !== undefined && newId !== '' && parseInt(newId) !== sId) {
    const targetId = parseInt(newId);
    if (!isNaN(targetId) && targetId > 0) {
      const existingWithTargetId = STATIONS.find(s => s.id === targetId && !s.isFinal);
      if (existingWithTargetId) {
        existingWithTargetId.id = sId;
      }
      st.id = targetId;
    }
  }

  saveStationConfigs();
  refreshAllTeamRoutes();
  return st;
}

function addStation({ id, name, location, question, answer, image, hint, hints, allowSolutionReveal, solutionLockoutMinutes, isFinal }) {
  const wantFinal = (isFinal === true || isFinal === 'true');
  if (wantFinal) {
    STATIONS.forEach(s => { s.isFinal = false; });
  }

  const finalStation = STATIONS.find(s => s.isFinal);
  const normalStations = STATIONS.filter(s => s !== finalStation);

  const requestedPos = parseInt(id);
  const hintsArr = Array.isArray(hints)
    ? hints.map(h => String(h).trim()).filter(h => h.length > 0)
    : (hint && String(hint).trim() ? [String(hint).trim()] : []);
  const parsedLockout = parseInt(solutionLockoutMinutes);

  const newStation = {
    id: !isNaN(requestedPos) && requestedPos > 0 ? requestedPos : normalStations.length + 1,
    name: String(name || `תחנה ${normalStations.length + 1}`).trim(),
    location: location !== undefined ? String(location).trim() : '',
    question: question !== undefined ? String(question) : '',
    answer: answer !== undefined ? String(answer).trim() : '',
    image: image !== undefined ? String(image).trim() : '',
    hint: hintsArr[0] || '',
    hints: hintsArr,
    allowSolutionReveal: allowSolutionReveal !== false && allowSolutionReveal !== 'false',
    solutionLockoutMinutes: isNaN(parsedLockout) ? 10 : Math.max(0, parsedLockout),
    isFinal: wantFinal
  };

  if (wantFinal) {
    STATIONS.push(newStation);
  } else {
    const insertIdx = !isNaN(requestedPos) && requestedPos > 0
      ? Math.min(Math.max(0, requestedPos - 1), normalStations.length)
      : normalStations.length;
    normalStations.splice(insertIdx, 0, newStation);
    normalStations.forEach((s, i) => { s.id = i + 1; });
    STATIONS = finalStation ? [...normalStations, finalStation] : [...normalStations];
  }

  saveStationConfigs();
  refreshAllTeamRoutes();
  return newStation;
}

function deleteStation(stationId) {
  const sId = parseInt(stationId);
  const idx = STATIONS.findIndex(s => s.id === sId);
  if (idx === -1) return false;

  STATIONS.splice(idx, 1);
  saveStationConfigs();
  refreshAllTeamRoutes();
  return true;
}

function clearAllStations() {
  STATIONS = [];
  saveStationConfigs();
  for (const team of Object.values(teams)) {
    team.stationOrder = [];
    team.currentStepIndex = 0;
    team.completedStations = [];
    team.stationAnswers = {};
    team.isGameCompleted = false;
    team.finishRank = null;
    team.finishedAt = null;
  }
}

// --- CRUD למצרכים / פרסים ---
function addIngredient({ name, desc, icon, image, unlockAfterStations }) {
  const maxId = INGREDIENTS.reduce((max, i) => Math.max(max, i.id), 0);
  const newIng = sanitizeIngredient({
    id: maxId + 1,
    name,
    desc,
    icon,
    image,
    unlockAfterStations
  }, maxId + 1);
  INGREDIENTS.push(newIng);
  saveIngredientConfigs();
  syncIngredientsForAllTeams();
  return newIng;
}

function updateIngredient({ ingredientId, name, desc, icon, image, unlockAfterStations }) {
  const ingId = parseInt(ingredientId);
  const ing = INGREDIENTS.find(i => i.id === ingId);
  if (!ing) return null;

  if (name !== undefined && String(name).trim() !== '') ing.name = String(name).trim();
  if (desc !== undefined) ing.desc = String(desc).trim();
  if (icon !== undefined && String(icon).trim() !== '') ing.icon = String(icon).trim();
  if (image !== undefined) ing.image = String(image).trim();
  if (unlockAfterStations !== undefined) {
    const u = parseInt(unlockAfterStations);
    if (!isNaN(u) && u >= 1) ing.unlockAfterStations = u;
  }

  saveIngredientConfigs();
  syncIngredientsForAllTeams();
  return ing;
}

function deleteIngredient(ingredientId) {
  const ingId = parseInt(ingredientId);
  const idx = INGREDIENTS.findIndex(i => i.id === ingId);
  if (idx === -1) return false;
  INGREDIENTS.splice(idx, 1);
  saveIngredientConfigs();
  syncIngredientsForAllTeams();
  return true;
}

function syncIngredientsForAllTeams() {
  const validIds = new Set(INGREDIENTS.map(i => i.id));
  for (const [tId, team] of Object.entries(teams)) {
    team.unlockedIngredients = (team.unlockedIngredients || []).filter(id => validIds.has(id));
    checkAndUnlockIngredients(team);
    emitTeamState(tId);
  }
}

// --- הגדרות מערכת וקבוצות ---
let systemConfig = {
  strictMode: true,
  requiredMode: 'three_quarters', // 'three_quarters' | 'half' | 'single'
  minRequiredAnswers: 1,
  numTeams: 10,
  staggerRoutes: false
};

const teams = {};

function getFinalStationIndex() {
  if (STATIONS.length === 0) return -1;
  const markedIdx = STATIONS.findIndex(s => s.isFinal);
  if (markedIdx !== -1) return markedIdx;
  return STATIONS.length - 1;
}

// סידור תחנות לקבוצה: התחנה האחרונה (תחנת הסיום) תמיד בסוף המסלול!
function generateStationOrderForTeam(teamIndex, customStartStationId = null) {
  const total = STATIONS.length;
  if (total === 0) return [];
  if (total === 1) return [0];

  const finalIdx = getFinalStationIndex();
  const regularStationIndices = [];
  for (let i = 0; i < total; i++) {
    if (i !== finalIdx) regularStationIndices.push(i);
  }
  const intermediateCount = regularStationIndices.length;

  if (customStartStationId !== null && customStartStationId !== undefined) {
    const targetId = parseInt(customStartStationId);
    const foundPos = regularStationIndices.findIndex(idx => STATIONS[idx] && STATIONS[idx].id === targetId);
    if (foundPos !== -1) {
      const reordered = [];
      for (let i = 0; i < intermediateCount; i++) {
        reordered.push(regularStationIndices[(foundPos + i) % intermediateCount]);
      }
      reordered.push(finalIdx);
      return reordered;
    }
  }

  if (!systemConfig.staggerRoutes) {
    return [...regularStationIndices, finalIdx];
  }

  const startOffset = (teamIndex * 2 + 1) % intermediateCount;
  const reordered = [];
  for (let i = 0; i < intermediateCount; i++) {
    reordered.push(regularStationIndices[(startOffset + i) % intermediateCount]);
  }
  reordered.push(finalIdx);
  return reordered;
}

function refreshAllTeamRoutes() {
  for (const [tId, team] of Object.entries(teams)) {
    if (!team.isGameCompleted) {
      team.stationOrder = generateStationOrderForTeam(parseInt(tId) || 1, team.startStationId);
      if (team.stationOrder.length === 0) {
        team.currentStepIndex = 0;
      } else if (team.currentStepIndex >= team.stationOrder.length) {
        team.currentStepIndex = team.stationOrder.length - 1;
      }
    }
  }
}

// קביעת תחנת התחלה אישית לקבוצה (התחנה הסופית תמיד נשארת אחרונה!)
function setTeamStartStation(teamId, startStationId) {
  const tId = String(teamId);
  if (!teams[tId]) return { error: 'קבוצה לא נמצאה' };
  if (STATIONS.length === 0) return { error: 'אין תחנות מוגדרות במערכת' };

  const sId = parseInt(startStationId);
  const st = STATIONS.find(s => s.id === sId);
  const finalIdx = getFinalStationIndex();
  const finalStation = finalIdx >= 0 ? STATIONS[finalIdx] : null;

  if (!st) {
    return { error: 'תחנה לא נמצאה' };
  }
  if (STATIONS.length > 1 && finalStation && st.id === finalStation.id) {
    return { error: 'התחנה הסופית חייבת להיות תמיד אחרונה ולא יכולה להיות תחנת התחלה!' };
  }

  teams[tId].startStationId = sId;
  teams[tId].stationOrder = generateStationOrderForTeam(parseInt(tId) || 1, sId);
  teams[tId].currentStepIndex = 0;
  teams[tId].completedStations = [];
  teams[tId].stationAnswers = {};
  teams[tId].unlockedIngredients = [];
  teams[tId].hintVotes = {};
  teams[tId].unlockedHints = {};
  teams[tId].solutionVotes = {};
  teams[tId].unlockedSolutions = {};
  teams[tId].activeHintPenalty = null;
  teams[tId].activeSolutionPenalty = null;
  teams[tId].sabotagedUntil = null;
  teams[tId].isGameCompleted = false;
  teams[tId].finishRank = null;
  teams[tId].finishedAt = null;
  teams[tId].currentStationStartedAt = Date.now();

  recalculateFinishRanks();
  emitTeamState(tId);
  notifyAdmin();
  return { success: true, team: teams[tId] };
}

function scatterStartStations() {
  const finalIdx = getFinalStationIndex();
  const regularStations = STATIONS.filter((_, idx) => idx !== finalIdx);
  if (regularStations.length === 0) return;

  const teamKeys = Object.keys(teams).sort((a, b) => parseInt(a) - parseInt(b));
  teamKeys.forEach((tId, idx) => {
    const stationForTeam = regularStations[idx % regularStations.length];
    setTeamStartStation(tId, stationForTeam.id);
  });
}

function createTeamObject(teamId) {
  const i = parseInt(teamId) || 1;
  return {
    id: String(teamId),
    name: `קבוצה ${teamId}`,
    currentStepIndex: 0,
    currentStationStartedAt: Date.now(),
    startStationId: STATIONS.length > 0 ? STATIONS[0].id : 1,
    stationOrder: generateStationOrderForTeam(i, STATIONS.length > 0 ? STATIONS[0].id : 1),
    completedStations: [],
    members: [],
    stationAnswers: {},
    unlockedIngredients: [],
    hintVotes: {},
    unlockedHints: {},
    solutionVotes: {},
    unlockedSolutions: {},
    activeHintPenalty: null,
    activeSolutionPenalty: null,
    sabotagedUntil: null,
    sabotageType: null,
    sabotageByTeam: null,
    isGameCompleted: false,
    finishRank: null,
    finishedAt: null
  };
}

function getFinishedLeaderboard() {
  return Object.values(teams)
    .filter(t => t.isGameCompleted)
    .sort((a, b) => (a.finishedAt || 0) - (b.finishedAt || 0))
    .map((t, idx) => ({
      teamId: t.id,
      teamName: t.name,
      rank: idx + 1,
      finishedAt: t.finishedAt || null
    }));
}

function recalculateFinishRanks() {
  const finished = Object.values(teams)
    .filter(t => t.isGameCompleted)
    .sort((a, b) => (a.finishedAt || 0) - (b.finishedAt || 0));

  for (const team of Object.values(teams)) {
    if (!team.isGameCompleted) {
      team.finishRank = null;
      team.finishedAt = null;
    }
  }

  finished.forEach((team, idx) => {
    team.finishRank = idx + 1;
  });

  return finished.map(t => ({
    teamId: t.id,
    teamName: t.name,
    rank: t.finishRank,
    finishedAt: t.finishedAt
  }));
}

function ensureTeams(count = 10) {
  for (let i = 1; i <= count; i++) {
    const teamId = String(i);
    if (!teams[teamId]) {
      teams[teamId] = createTeamObject(teamId);
    }
  }
}


function getRequiredAnswersCount(team) {
  const totalMembers = team.members ? team.members.length : 0;
  if (!systemConfig.strictMode || systemConfig.requiredMode === 'single') return 1;
  if (totalMembers <= 1) return 1;

  if (systemConfig.requiredMode === 'half') {
    return Math.max(1, Math.ceil(totalMembers / 2));
  }

  // דרישת מעבר: לפחות 3/4 (75%) מהמשתמשים המחוברים (ולא כולם)
  const threeQuarters = Math.round(totalMembers * 0.75);
  const capped = totalMembers >= 3 ? Math.min(totalMembers - 1, threeQuarters) : Math.max(1, threeQuarters);
  return Math.max(1, capped);
}

function checkAndUnlockIngredients(team) {
  const completedCount = team.completedStations.length;
  const newlyUnlocked = [];
  for (const ing of INGREDIENTS) {
    if (completedCount >= ing.unlockAfterStations && !team.unlockedIngredients.includes(ing.id)) {
      team.unlockedIngredients.push(ing.id);
      newlyUnlocked.push(ing);
    }
  }
  return newlyUnlocked;
}

function advanceTeamToNextStation(team, currentStation) {
  const tId = team.id;
  team.activeHintPenalty = null;
  team.activeSolutionPenalty = null;
  if (currentStation && !team.completedStations.includes(currentStation.id)) {
    team.completedStations.push(currentStation.id);
  }

  const newIngredients = checkAndUnlockIngredients(team);
  if (newIngredients.length > 0) {
    io.to(`team_${tId}`).emit('ingredients_unlocked_event', {
      ingredients: newIngredients,
      allUnlocked: team.unlockedIngredients
    });
  }

  if (team.currentStepIndex >= team.stationOrder.length - 1) {
    if (!team.isGameCompleted) {
      team.isGameCompleted = true;
      team.finishedAt = Date.now();
    }
    const leaderboard = recalculateFinishRanks();
    io.to(`team_${tId}`).emit('game_victory', {
      teamName: team.name,
      finishRank: team.finishRank,
      leaderboard,
      completedStations: team.completedStations.length,
      totalIngredients: team.unlockedIngredients.length
    });
    // עדכון טבלת המיקומים אצל שאר הקבוצות שכבר סיימו
    for (const other of Object.values(teams)) {
      if (other.id !== tId && other.isGameCompleted) {
        emitTeamState(other.id);
      }
    }
  } else {
    team.currentStepIndex++;
    team.currentStationStartedAt = Date.now();
    io.to(`team_${tId}`).emit('station_advanced', {
      completedStationId: currentStation ? currentStation.id : null,
      nextStepIndex: team.currentStepIndex
    });
  }
}

function checkStationAdvance(team) {
  if (!team || team.isGameCompleted || team.stationOrder.length === 0) return;
  const currentStationIndex = team.stationOrder[team.currentStepIndex];
  const currentStation = STATIONS[currentStationIndex];
  if (!currentStation) return;

  const answersForCurStation = team.stationAnswers[currentStation.id] || {};
  const activeAnsweredUsers = Object.keys(answersForCurStation).filter(uId => team.members.some(m => m.id === uId));
  const answeredCount = activeAnsweredUsers.length;
  const requiredCount = getRequiredAnswersCount(team);

  if (answeredCount >= requiredCount && requiredCount > 0) {
    advanceTeamToNextStation(team, currentStation);
  }
}

function removeSocketFromAllTeams(socketId, userObjId = null) {
  let anyChanged = false;
  for (const [tId, team] of Object.entries(teams)) {
    const beforeCount = team.members.length;
    team.members = team.members.filter(m => {
      if (socketId && m.socketId === socketId) return false;
      if (userObjId && m.id === userObjId) return false;
      return true;
    });
    if (team.members.length !== beforeCount) {
      anyChanged = true;
      checkStationAdvance(team);
      emitTeamState(tId);
    }
  }
  if (anyChanged) {
    notifyAdmin();
  }
}

io.on('connection', (socket) => {
  let currentUser = null;
  let currentTeamId = null;

  socket.on('join_team', ({ teamId, memberName, userId }) => {
    currentTeamId = String(teamId);
    if (!teams[currentTeamId]) {
      teams[currentTeamId] = createTeamObject(currentTeamId);
    }

    const team = teams[currentTeamId];
    currentUser = {
      id: userId || `user_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      name: memberName || 'משתתף',
      socketId: socket.id
    };

    for (const [tId, otherTeam] of Object.entries(teams)) {
      if (tId !== currentTeamId) {
        const bCount = otherTeam.members.length;
        otherTeam.members = otherTeam.members.filter(m => m.socketId !== socket.id && m.id !== currentUser.id);
        if (otherTeam.members.length !== bCount) {
          checkStationAdvance(otherTeam);
          emitTeamState(tId);
        }
      }
    }

    const existingIndex = team.members.findIndex(m => m.id === currentUser.id);
    if (existingIndex >= 0) {
      team.members[existingIndex].socketId = socket.id;
      team.members[existingIndex].name = currentUser.name;
    } else {
      team.members.push(currentUser);
    }

    socket.join(`team_${currentTeamId}`);
    checkStationAdvance(team);
    emitTeamState(currentTeamId);
    notifyAdmin();
  });

  // הצבעה לרמז קבוצתי
  socket.on('vote_hint', ({ stationId }) => {
    if (!currentTeamId || !currentUser) return;
    const team = teams[currentTeamId];
    if (!team) return;

    if (!team.hintVotes) team.hintVotes = {};
    if (!team.unlockedHints) team.unlockedHints = {};

    const sId = parseInt(stationId);
    const st = STATIONS.find(s => s.id === sId);
    const stHints = st ? (Array.isArray(st.hints) ? st.hints : (st.hint ? [st.hint] : [])) : [];

    let unlockedCount = 0;
    if (typeof team.unlockedHints[sId] === 'number') unlockedCount = team.unlockedHints[sId];
    else if (team.unlockedHints[sId]) unlockedCount = 1;

    if (stHints.length === 0 || unlockedCount >= stHints.length) return;

    if (!team.hintVotes[sId]) team.hintVotes[sId] = [];
    if (!team.hintVotes[sId].includes(currentUser.id)) {
      team.hintVotes[sId].push(currentUser.id);
    }

    const votesCount = team.hintVotes[sId].length;
    const totalMembers = Math.max(1, team.members.length);
    const needed = Math.max(1, Math.ceil(totalMembers / 3));

    if (votesCount >= needed) {
      const nextHintIndex = unlockedCount;
      const nextHintText = stHints[nextHintIndex] || '';
      const chosenCatVideo = getCatVideoForHint(sId, nextHintIndex + 1);

      team.activeHintPenalty = {
        stationId: sId,
        hintIndex: nextHintIndex + 1,
        totalHints: stHints.length,
        hint: nextHintText,
        durationSeconds: 60,
        videoUrl: chosenCatVideo
      };

      io.to(`team_${currentTeamId}`).emit('cat_video_hint_start', {
        stationId: sId,
        hintIndex: nextHintIndex + 1,
        totalHints: stHints.length,
        hint: nextHintText,
        durationSeconds: 60,
        videoUrl: chosenCatVideo
      });
    } else {
      io.to(`team_${currentTeamId}`).emit('hint_votes_updated', {
        stationId: sId,
        count: votesCount,
        needed,
        hintIndex: unlockedCount + 1,
        totalHints: stHints.length
      });
    }

    emitTeamState(currentTeamId);
    notifyAdmin();
  });

  socket.on('cat_video_hint_completed', ({ stationId }) => {
    if (!currentTeamId) return;
    const team = teams[currentTeamId];
    if (!team) return;
    team.activeHintPenalty = null;
    if (!team.unlockedHints) team.unlockedHints = {};
    const sId = parseInt(stationId);
    const st = STATIONS.find(s => s.id === sId);
    const stHints = st ? (Array.isArray(st.hints) ? st.hints : (st.hint ? [st.hint] : [])) : [];

    let unlockedCount = typeof team.unlockedHints[sId] === 'number' ? team.unlockedHints[sId] : (team.unlockedHints[sId] ? 1 : 0);
    if (unlockedCount < stHints.length) {
      unlockedCount++;
      team.unlockedHints[sId] = unlockedCount;
      team.hintVotes[sId] = [];
    }

    io.to(`team_${currentTeamId}`).emit('hint_unlocked', {
      stationId: sId,
      unlockedHintsCount: unlockedCount,
      totalHints: stHints.length,
      hint: stHints[unlockedCount - 1] || '',
      unlockedHintsList: stHints.slice(0, unlockedCount)
    });
    emitTeamState(currentTeamId);
    notifyAdmin();
  });

  // הצבעה לחשיפת פתרון מלא
  socket.on('vote_solution', ({ stationId }) => {
    if (!currentTeamId || !currentUser) return;
    const team = teams[currentTeamId];
    if (!team) return;

    if (!team.solutionVotes) team.solutionVotes = {};
    if (!team.unlockedSolutions) team.unlockedSolutions = {};

    const sId = parseInt(stationId);
    const st = STATIONS.find(s => s.id === sId);
    if (st && st.allowSolutionReveal === false) {
      socket.emit('error_message', { message: 'בתחנה זו לא ניתן לחשוף את הפתרון.' });
      return;
    }

    const lockoutMinutes = (st && typeof st.solutionLockoutMinutes === 'number') ? st.solutionLockoutMinutes : 10;
    const LOCKOUT_MS = lockoutMinutes * 60 * 1000;
    const stationStartedAt = team.currentStationStartedAt || Date.now();
    const elapsedMs = Date.now() - stationStartedAt;
    if (lockoutMinutes > 0 && elapsedMs < LOCKOUT_MS) {
      const remainingSeconds = Math.ceil((LOCKOUT_MS - elapsedMs) / 1000);
      const remM = Math.floor(remainingSeconds / 60);
      const remS = remainingSeconds % 60;
      const remStr = `${remM}:${remS < 10 ? '0' : ''}${remS}`;
      socket.emit('error_message', {
        message: `חשיפת הפתרון נעולה! ניתן לפתוח את התשובה רק לאחר ${lockoutMinutes} דקות ללא הצלחה בתחנה (נותרו עוד ${remStr} דקות).`
      });
      return;
    }

    if (!team.solutionVotes[sId]) team.solutionVotes[sId] = [];
    if (!team.solutionVotes[sId].includes(currentUser.id)) {
      team.solutionVotes[sId].push(currentUser.id);
    }

    const votesCount = team.solutionVotes[sId].length;
    const totalMembers = Math.max(1, team.members.length);
    const needed = Math.max(1, Math.ceil(totalMembers / 2));
    const solText = st ? (st.answer || '') : '';

    if (votesCount >= needed) {
      if (!team.unlockedSolutions[sId]) {
        team.activeSolutionPenalty = {
          stationId: sId,
          solution: solText,
          durationSeconds: 60
        };

        io.to(`team_${currentTeamId}`).emit('meni_mamtara_solution_start', {
          stationId: sId,
          solution: solText,
          durationSeconds: 60
        });
      } else {
        io.to(`team_${currentTeamId}`).emit('solution_unlocked', {
          stationId: sId,
          solution: solText
        });
      }
    } else {
      io.to(`team_${currentTeamId}`).emit('solution_votes_updated', {
        stationId: sId,
        count: votesCount,
        needed
      });
    }

    emitTeamState(currentTeamId);
    notifyAdmin();
  });

  socket.on('meni_mamtara_solution_completed', ({ stationId }) => {
    if (!currentTeamId) return;
    const team = teams[currentTeamId];
    if (!team) return;
    team.activeSolutionPenalty = null;
    if (!team.unlockedSolutions) team.unlockedSolutions = {};
    const sId = parseInt(stationId);
    const st = STATIONS.find(s => s.id === sId);
    const solText = st ? (st.answer || '') : '';
    team.unlockedSolutions[sId] = true;
    io.to(`team_${currentTeamId}`).emit('solution_unlocked', {
      stationId: sId,
      solution: solText
    });
    emitTeamState(currentTeamId);
    notifyAdmin();
  });

  // שליחת תשובה לתחנה - אימות קפדני בצד השרת רק מול הפתרון שבפאנל המנהלים!
  socket.on('submit_answer', ({ teamId, userId, stationId, answerData }) => {
    const tId = String(teamId);
    const team = teams[tId];
    if (!team || team.isGameCompleted || team.stationOrder.length === 0) return;

    const currentStationIndex = team.stationOrder[team.currentStepIndex];
    const currentStation = STATIONS[currentStationIndex];
    if (!currentStation) return;

    if (currentStation.id !== parseInt(stationId)) {
      socket.emit('answer_feedback', { success: false, message: 'התחנה אינה התחנה הנוכחית של הקבוצה!' });
      return;
    }

    const submittedCode = (answerData && typeof answerData === 'object')
      ? (answerData.code !== undefined ? answerData.code : '')
      : answerData;

    if (!isAnswerStrictlyCorrect(currentStation, submittedCode)) {
      socket.emit('answer_feedback', { success: false, message: 'תשובה שגויה! רק התשובה המדויקת שהוגדרה תתקבל. נסו שוב.' });
      return;
    }

    socket.emit('answer_feedback', { success: true, message: 'תשובה נכונה! 🎉' });

    if (!team.stationAnswers[currentStation.id]) {
      team.stationAnswers[currentStation.id] = {};
    }
    team.stationAnswers[currentStation.id][userId] = {
      answeredAt: Date.now(),
      answerData: { code: String(submittedCode).trim() }
    };

    const activeAnsweredUsers = Object.keys(team.stationAnswers[currentStation.id]).filter(uId => team.members.some(m => m.id === uId));
    const answeredCount = activeAnsweredUsers.length;
    const requiredCount = getRequiredAnswersCount(team);

    if (answeredCount >= requiredCount && requiredCount > 0) {
      advanceTeamToNextStation(team, currentStation);
    }

    emitTeamState(tId);
    notifyAdmin();
  });

  socket.on('leave_team', ({ userId }) => {
    removeSocketFromAllTeams(socket.id, userId || (currentUser ? currentUser.id : null));
  });

  socket.on('disconnect', () => {
    removeSocketFromAllTeams(socket.id, currentUser ? currentUser.id : null);
  });

  // --- אירועי מנהל ---
  socket.on('admin_login', ({ code }) => {
    if (code === ADMIN_CODE) {
      socket.join('admin_room');
      socket.emit('admin_auth_success', {
        teams,
        stations: STATIONS,
        ingredients: INGREDIENTS,
        gameSettings,
        systemConfig,
        lanUrl: `http://${getLocalLanIp()}:${PORT}`
      });
    } else {
      socket.emit('admin_auth_failed', { message: 'קוד מנהל שגוי!' });
    }
  });

  socket.on('admin_force_advance', ({ teamId }) => {
    const team = teams[String(teamId)];
    if (!team || team.stationOrder.length === 0) return;
    const currentStationIndex = team.stationOrder[team.currentStepIndex];
    const curSt = STATIONS[currentStationIndex];
    if (curSt) {
      advanceTeamToNextStation(team, curSt);
      emitTeamState(teamId);
      notifyAdmin();
    }
  });

  socket.on('admin_trigger_rickroll', ({ teamId }) => {
    io.to(`team_${teamId}`).emit('sabotage_alert', {
      byTeam: 'מנהל הפעילות',
      type: 'sabotage',
      durationSeconds: 15
    });
  });

  socket.on('admin_reset_team', ({ teamId }) => {
    const tId = String(teamId);
    if (teams[tId]) {
      teams[tId].currentStepIndex = 0;
      teams[tId].completedStations = [];
      teams[tId].stationAnswers = {};
      teams[tId].unlockedIngredients = [];
      teams[tId].hintVotes = {};
      teams[tId].unlockedHints = {};
      teams[tId].solutionVotes = {};
      teams[tId].unlockedSolutions = {};
      teams[tId].activeHintPenalty = null;
      teams[tId].activeSolutionPenalty = null;
      teams[tId].sabotagedUntil = null;
      teams[tId].isGameCompleted = false;
      teams[tId].finishRank = null;
      teams[tId].finishedAt = null;
      teams[tId].currentStationStartedAt = Date.now();
      teams[tId].stationOrder = generateStationOrderForTeam(parseInt(tId) || 1, teams[tId].startStationId);
      recalculateFinishRanks();
      emitTeamState(tId);
      for (const other of Object.values(teams)) {
        if (other.id !== tId && other.isGameCompleted) emitTeamState(other.id);
      }
      notifyAdmin();
    }
  });

  socket.on('admin_set_team_start_station', ({ teamId, startStationId }) => {
    setTeamStartStation(teamId, startStationId);
  });

  socket.on('admin_scatter_start_stations', () => {
    scatterStartStations();
  });

  socket.on('admin_set_config', ({ strictMode, requiredMode, minRequiredAnswers, numTeams, staggerRoutes }) => {
    if (typeof strictMode === 'boolean') systemConfig.strictMode = strictMode;
    if (requiredMode) systemConfig.requiredMode = requiredMode;
    if (typeof staggerRoutes === 'boolean') {
      const changed = (systemConfig.staggerRoutes !== staggerRoutes);
      systemConfig.staggerRoutes = staggerRoutes;
      if (changed) {
        for (const tId of Object.keys(teams)) {
          teams[tId].stationOrder = generateStationOrderForTeam(parseInt(tId) || 1);
          emitTeamState(tId);
        }
      }
    }
    if (minRequiredAnswers) systemConfig.minRequiredAnswers = parseInt(minRequiredAnswers);
    if (numTeams && parseInt(numTeams) > 0) {
      systemConfig.numTeams = parseInt(numTeams);
      ensureTeams(systemConfig.numTeams);
    }
    io.emit('config_updated', systemConfig);
    notifyAdmin();
    for (const tId of Object.keys(teams)) {
      checkStationAdvance(teams[tId]);
      emitTeamState(tId);
    }
  });
});

function emitTeamState(teamId) {
  const team = teams[String(teamId)];
  if (!team) return;

  if (STATIONS.length === 0 || team.stationOrder.length === 0) {
    io.to(`team_${teamId}`).emit('team_state_sync', {
      teamId: team.id,
      teamName: team.name,
      noStationsYet: true,
      currentStepIndex: 0,
      totalSteps: 0,
      currentStationId: null,
      currentStation: null,
      completedStations: [],
      stationsRemaining: 0,
      membersCount: team.members.length,
      membersList: team.members.map(m => m.name),
      answeredCount: 0,
      requiredCount: 1,
      answeredUsers: [],
      ingredients: INGREDIENTS,
      unlockedIngredients: [],
      gameSettings,
      numTeams: systemConfig.numTeams,
      isGameCompleted: false
    });
    return;
  }

  if (team.currentStepIndex >= team.stationOrder.length) {
    team.currentStepIndex = team.stationOrder.length - 1;
  }

  const currentStationIndex = team.stationOrder[team.currentStepIndex];
  const currentStation = STATIONS[currentStationIndex];
  if (!currentStation) return;

  const answersForCurStation = team.stationAnswers[currentStation.id] || {};
  const activeAnsweredUsers = Object.keys(answersForCurStation).filter(uId => team.members.some(m => m.id === uId));
  const answeredCount = activeAnsweredUsers.length;
  const requiredCount = getRequiredAnswersCount(team);
  const stationsRemaining = Math.max(0, team.stationOrder.length - team.completedStations.length);

  const totalMembers = Math.max(1, team.members.length);
  const hintVotesNeeded = Math.max(1, Math.ceil(totalMembers / 3));
  const stHints = Array.isArray(currentStation.hints) ? currentStation.hints : (currentStation.hint ? [currentStation.hint] : []);

  let unlockedHintsCount = 0;
  if (typeof team.unlockedHints[currentStation.id] === 'number') {
    unlockedHintsCount = team.unlockedHints[currentStation.id];
  } else if (team.unlockedHints[currentStation.id]) {
    unlockedHintsCount = 1;
  }
  const unlockedHintsList = stHints.slice(0, unlockedHintsCount);

  let hintsUsedCount = 0;
  Object.values(team.unlockedHints || {}).forEach(val => {
    if (typeof val === 'number') hintsUsedCount += val;
    else if (val) hintsUsedCount += 1;
  });

  const votesList = (team.hintVotes && team.hintVotes[currentStation.id]) || [];

  const solutionVotesNeeded = Math.max(1, Math.ceil(totalMembers / 2));
  const solVotesList = (team.solutionVotes && team.solutionVotes[currentStation.id]) || [];
  const solutionUnlocked = !!(team.unlockedSolutions && team.unlockedSolutions[currentStation.id]);
  const solutionText = solutionUnlocked ? (currentStation.answer || '') : '';

  const stationStartedAt = team.currentStationStartedAt || Date.now();
  const elapsedMs = Date.now() - stationStartedAt;
  const lockoutMinutes = (typeof currentStation.solutionLockoutMinutes === 'number' ? currentStation.solutionLockoutMinutes : 10);
  const LOCKOUT_MS = lockoutMinutes * 60 * 1000;
  const solutionLockoutSeconds = Math.max(0, Math.ceil((LOCKOUT_MS - elapsedMs) / 1000));
  const canRevealSolution = (lockoutMinutes === 0) || (elapsedMs >= LOCKOUT_MS);

  // לא חושפים את התשובה הסודית לשחקנים לפני שנפתחה!
  const publicStation = {
    id: currentStation.id,
    name: currentStation.name,
    location: currentStation.location || '',
    question: currentStation.question || '',
    image: currentStation.image || '',
    isFinal: !!currentStation.isFinal,
    allowSolutionReveal: currentStation.allowSolutionReveal !== false,
    solutionLockoutMinutes: lockoutMinutes,
    hintsCount: stHints.length
  };

  io.to(`team_${teamId}`).emit('team_state_sync', {
    teamId: team.id,
    teamName: team.name,
    noStationsYet: false,
    currentStepIndex: team.currentStepIndex,
    totalSteps: team.stationOrder.length,
    currentStationIndex,
    currentStationId: currentStation.id,
    currentStation: publicStation,
    completedStations: team.completedStations,
    stationsRemaining,
    membersCount: team.members.length,
    membersList: team.members.map(m => m.name),
    answeredCount,
    requiredCount,
    answeredUsers: activeAnsweredUsers,
    ingredients: INGREDIENTS,
    unlockedIngredients: team.unlockedIngredients,
    gameSettings,
    strictMode: systemConfig.strictMode,
    hints: stHints,
    unlockedHintsCount,
    unlockedHintsList,
    hintVotesCount: votesList.length,
    hintVotesNeeded,
    hintUnlocked: unlockedHintsCount > 0,
    hintText: unlockedHintsList[unlockedHintsList.length - 1] || '',
    hintsUsedCount,
    solutionUnlocked,
    solutionVotesCount: solVotesList.length,
    solutionVotesNeeded,
    solutionText,
    allowSolutionReveal: (currentStation.allowSolutionReveal !== false),
    solutionLockoutMinutes: lockoutMinutes,
    currentStationStartedAt: stationStartedAt,
    solutionLockoutSeconds,
    canRevealSolution,
    activeHintPenalty: team.activeHintPenalty || null,
    activeSolutionPenalty: team.activeSolutionPenalty || null,
    numTeams: systemConfig.numTeams,
    isGameCompleted: team.isGameCompleted,
    finishRank: team.finishRank || null,
    finishedAt: team.finishedAt || null,
    leaderboard: getFinishedLeaderboard()
  });
}

function notifyAdmin() {
  io.to('admin_room').emit('admin_state_update', {
    teams,
    stations: STATIONS,
    ingredients: INGREDIENTS,
    gameSettings,
    systemConfig,
    lanUrl: `http://${getLocalLanIp()}:${PORT}`
  });
}

function broadcastAllTeams() {
  for (const tId of Object.keys(teams)) {
    emitTeamState(tId);
  }
}

// --- REST API ---
app.get('/api/status', (req, res) => {
  res.json({
    status: 'online',
    teamsCount: Object.keys(teams).length,
    totalStations: STATIONS.length,
    totalIngredients: INGREDIENTS.length
  });
});

app.get('/api/public/bootstrap', (req, res) => {
  res.json({
    numTeams: systemConfig.numTeams,
    gameSettings,
    totalStations: STATIONS.length,
    totalIngredients: INGREDIENTS.length
  });
});

// העלאת תמונות (לתחנות ולמצרכים)
app.post('/api/admin/upload-image', async (req, res) => {
  const { code, dataUrl, category } = req.body || {};
  if (code !== ADMIN_CODE) {
    return res.status(403).json({ error: 'Unauthorized' });
  }
  if (!dataUrl || typeof dataUrl !== 'string') {
    return res.status(400).json({ error: 'חסרים נתוני תמונה' });
  }

  const match = dataUrl.match(/^data:image\/(png|jpeg|jpg|gif|webp);base64,(.+)$/i);
  if (!match) {
    return res.status(400).json({ error: 'פורמט תמונה לא נתמך (נתמך: PNG, JPG, GIF, WEBP)' });
  }

  const ext = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase();
  const safeCategory = category === 'ingredients' ? 'ingredients' : 'stations';
  const dirPath = path.join(UPLOADS_DIR, safeCategory);
  if (!fs.existsSync(dirPath)) fs.mkdirSync(dirPath, { recursive: true });

  const fileName = `${Date.now()}_${Math.random().toString(36).substring(2, 8)}.${ext}`;
  const fullPath = path.join(dirPath, fileName);

  try {
    const buffer = Buffer.from(match[2], 'base64');
    fs.writeFileSync(fullPath, buffer);
    await storage.persist(fullPath);
    return res.json({ success: true, imageUrl: `/uploads/${safeCategory}/${fileName}` });
  } catch (err) {
    console.error('Image upload error:', err);
    return res.status(500).json({ error: 'שגיאה בשמירת התמונה בשרת' });
  }
});

// תחנות API
app.get('/api/admin/stations', (req, res) => {
  const code = req.query.code || req.headers['x-admin-code'];
  if (code !== ADMIN_CODE) return res.status(403).json({ error: 'Unauthorized' });
  res.json({ stations: STATIONS });
});

app.post('/api/admin/update-station', (req, res) => {
  const { code, stationId, newId, name, location, question, answer, image, hint, hints, allowSolutionReveal, solutionLockoutMinutes, isFinal } = req.body;
  if (code !== ADMIN_CODE) return res.status(403).json({ error: 'Unauthorized' });

  const updated = applyStationUpdate({ stationId, newId, name, location, question, answer, image, hint, hints, allowSolutionReveal, solutionLockoutMinutes, isFinal });
  if (!updated) return res.status(404).json({ error: 'Station not found' });

  notifyAdmin();
  broadcastAllTeams();
  res.json({ success: true, station: updated });
});

app.post('/api/admin/add-station', (req, res) => {
  const { code, id, name, location, question, answer, image, hint, hints, allowSolutionReveal, solutionLockoutMinutes, isFinal } = req.body;
  if (code !== ADMIN_CODE) return res.status(403).json({ error: 'Unauthorized' });

  const newStation = addStation({ id, name, location, question, answer, image, hint, hints, allowSolutionReveal, solutionLockoutMinutes, isFinal });
  notifyAdmin();
  broadcastAllTeams();
  res.json({ success: true, station: newStation, totalStations: STATIONS.length });
});

app.post('/api/admin/delete-station', (req, res) => {
  const { code, stationId } = req.body;
  if (code !== ADMIN_CODE) return res.status(403).json({ error: 'Unauthorized' });

  const ok = deleteStation(stationId);
  if (!ok) return res.status(400).json({ error: 'Station not found' });

  notifyAdmin();
  broadcastAllTeams();
  res.json({ success: true, totalStations: STATIONS.length });
});

app.post('/api/admin/clear-stations', (req, res) => {
  const { code } = req.body;
  if (code !== ADMIN_CODE) return res.status(403).json({ error: 'Unauthorized' });

  clearAllStations();
  notifyAdmin();
  broadcastAllTeams();
  res.json({ success: true, totalStations: 0 });
});

// מצרכים API
app.get('/api/admin/ingredients', (req, res) => {
  const code = req.query.code || req.headers['x-admin-code'];
  if (code !== ADMIN_CODE) return res.status(403).json({ error: 'Unauthorized' });
  res.json({ ingredients: INGREDIENTS });
});

app.post('/api/admin/add-ingredient', (req, res) => {
  const { code, name, desc, icon, image, unlockAfterStations } = req.body;
  if (code !== ADMIN_CODE) return res.status(403).json({ error: 'Unauthorized' });

  const created = addIngredient({ name, desc, icon, image, unlockAfterStations });
  notifyAdmin();
  res.json({ success: true, ingredient: created, ingredients: INGREDIENTS });
});

app.post('/api/admin/update-ingredient', (req, res) => {
  const { code, ingredientId, name, desc, icon, image, unlockAfterStations } = req.body;
  if (code !== ADMIN_CODE) return res.status(403).json({ error: 'Unauthorized' });

  const updated = updateIngredient({ ingredientId, name, desc, icon, image, unlockAfterStations });
  if (!updated) return res.status(404).json({ error: 'Ingredient not found' });

  notifyAdmin();
  res.json({ success: true, ingredient: updated, ingredients: INGREDIENTS });
});

app.post('/api/admin/delete-ingredient', (req, res) => {
  const { code, ingredientId } = req.body;
  if (code !== ADMIN_CODE) return res.status(403).json({ error: 'Unauthorized' });

  const ok = deleteIngredient(ingredientId);
  if (!ok) return res.status(404).json({ error: 'Ingredient not found' });

  notifyAdmin();
  res.json({ success: true, ingredients: INGREDIENTS });
});

// הגדרות משחק כלליות API
app.post('/api/admin/update-settings', (req, res) => {
  const { code, gameTitle, ingredientsBarTitle, victoryTitle, victorySubtitle, victoryTaskTitle, victoryTaskText } = req.body;
  if (code !== ADMIN_CODE) return res.status(403).json({ error: 'Unauthorized' });

  if (gameTitle !== undefined) gameSettings.gameTitle = String(gameTitle).trim() || 'המירוץ למיליון';
  if (ingredientsBarTitle !== undefined) gameSettings.ingredientsBarTitle = String(ingredientsBarTitle).trim();
  if (victoryTitle !== undefined) gameSettings.victoryTitle = String(victoryTitle).trim();
  if (victorySubtitle !== undefined) gameSettings.victorySubtitle = String(victorySubtitle).trim();
  if (victoryTaskTitle !== undefined) gameSettings.victoryTaskTitle = String(victoryTaskTitle).trim();
  if (victoryTaskText !== undefined) gameSettings.victoryTaskText = String(victoryTaskText).trim();

  saveGameSettings();
  io.emit('game_settings_updated', gameSettings);
  notifyAdmin();
  broadcastAllTeams();
  res.json({ success: true, gameSettings });
});

// תחנות התחלה לקבוצות API
app.post('/api/admin/set-team-start-station', (req, res) => {
  const { code, teamId, startStationId } = req.body;
  if (code !== ADMIN_CODE) return res.status(403).json({ error: 'Unauthorized' });
  const result = setTeamStartStation(teamId, startStationId);
  if (result.error) return res.status(400).json(result);
  res.json(result);
});

app.post('/api/admin/scatter-start-stations', (req, res) => {
  const { code } = req.body;
  if (code !== ADMIN_CODE) return res.status(403).json({ error: 'Unauthorized' });
  scatterStartStations();
  res.json({ success: true, teams });
});

async function start() {
  // קודם משחזרים נתונים שמורים, ורק אז טוענים אותם ומתחילים להאזין
  await storage.init([STATIONS_FILE, INGREDIENTS_FILE, SETTINGS_FILE]);
  loadStationConfigs();
  loadIngredientConfigs();
  loadGameSettings();
  ensureTeams(systemConfig.numTeams);
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`🚀 Amazing Race server running on http://localhost:${PORT} (LAN: http://${getLocalLanIp()}:${PORT})`);
  });
}

start().catch((err) => {
  console.error('Startup failed:', err);
  process.exit(1);
});
