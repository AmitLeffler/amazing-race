// קליינט המירוץ למיליון - 100% דינמי ומנוהל מפאנל המנהלים (ללא שום תחנות/מצרכים קשיחים!)
const socket = io();

let currentTeamState = null;
let currentStationData = null;
let lastRenderedStationKey = '';
let lastHintWidgetHash = '';

let userId = sessionStorage.getItem('race_user_id');
if (!userId) {
  userId = 'usr_' + Date.now().toString(36) + '_' + Math.random().toString(36).substring(2, 7);
  sessionStorage.setItem('race_user_id', userId);
}
let userName = sessionStorage.getItem('race_user_name') || localStorage.getItem('race_user_name');
let teamId = sessionStorage.getItem('race_team_id') || localStorage.getItem('race_team_id');

// אלמנטים גלובליים
const joinModal = document.getElementById('joinModal');
const joinGameTitle = document.getElementById('joinGameTitle');
const teamSelect = document.getElementById('teamSelect');
const playerNameInput = document.getElementById('playerNameInput');
const btnJoin = document.getElementById('btnJoin');

const teamBadgeEl = document.getElementById('teamBadge');
const membersCountEl = document.getElementById('membersCount');
const stationsRemainingEl = document.getElementById('stationsRemaining');
const hintsUsedCountEl = document.getElementById('hintsUsedCount');
const liveAnsweredText = document.getElementById('liveAnsweredText');
const liveProgressDots = document.getElementById('liveProgressDots');

const ingredientsBarCard = document.getElementById('ingredientsBarCard');
const ingredientsBarTitle = document.getElementById('ingredientsBarTitle');
const ingredientsSlotsEl = document.getElementById('ingredientsSlots');
const ingredientsRatioText = document.getElementById('ingredientsRatioText');

const stationLocationBanner = document.getElementById('stationLocationBanner');
const stationLocationText = document.getElementById('stationLocationText');
const stationTitleEl = document.getElementById('stationTitle');
const stationBadgeEl = document.getElementById('stationBadge');
const stationContentEl = document.getElementById('stationContent');

const ingredientModal = document.getElementById('ingredientModal');
const ingredientModalIcon = document.getElementById('ingredientModalIcon');
const ingredientModalImg = document.getElementById('ingredientModalImg');
const ingredientModalTitle = document.getElementById('ingredientModalTitle');
const ingredientModalDesc = document.getElementById('ingredientModalDesc');
const btnCloseModal = document.getElementById('btnCloseModal');

const imageLightboxModal = document.getElementById('imageLightboxModal');
const lightboxImg = document.getElementById('lightboxImg');
const btnCloseLightbox = document.getElementById('btnCloseLightbox');

const rickrollOverlay = document.getElementById('rickrollOverlay');
const rickrollTimerEl = document.getElementById('rickrollTimer');
const rickrollWarning = document.getElementById('rickrollWarning');
let rickrollTimerInterval = null;

const catVideoOverlay = document.getElementById('catVideoOverlay');
const catVideoTimerEl = document.getElementById('catVideoTimer');
const catVideoWarning = document.getElementById('catVideoWarning');
let catVideoTimerInterval = null;

const meniMamtaraOverlay = document.getElementById('meniMamtaraOverlay');
const meniMamtaraTimerEl = document.getElementById('meniMamtaraTimer');
const meniMamtaraWarning = document.getElementById('meniMamtaraWarning');
let meniMamtaraTimerInterval = null;

function escapeHtml(str) {
  return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function updateTeamSelectOptions(count = 10) {
  if (!teamSelect) return;
  const curVal = teamSelect.value;
  teamSelect.innerHTML = '';
  for (let i = 1; i <= count; i++) {
    const opt = document.createElement('option');
    opt.value = String(i);
    opt.textContent = `קבוצה ${i}`;
    teamSelect.appendChild(opt);
  }
  if (curVal && parseInt(curVal) <= count) {
    teamSelect.value = curVal;
  }
}

function applyGameSettings(settings) {
  if (!settings) return;
  if (settings.gameTitle) {
    document.title = settings.gameTitle;
    if (joinGameTitle) joinGameTitle.textContent = settings.gameTitle;
  }
  if (ingredientsBarTitle && settings.ingredientsBarTitle) {
    ingredientsBarTitle.textContent = settings.ingredientsBarTitle;
  }
}

// טעינה ראשונית של הגדרות כלליות לפני כניסה לקבוצה
fetch('/api/public/bootstrap')
  .then(r => r.json())
  .then(data => {
    if (data.numTeams) updateTeamSelectOptions(data.numTeams);
    if (data.gameSettings) applyGameSettings(data.gameSettings);
  })
  .catch(() => {});

socket.on('config_updated', (cfg) => {
  if (cfg && cfg.numTeams) {
    updateTeamSelectOptions(cfg.numTeams);
    if (currentTeamState) currentTeamState.numTeams = cfg.numTeams;
  }
});

socket.on('game_settings_updated', (settings) => {
  applyGameSettings(settings);
  if (currentTeamState) {
    currentTeamState.gameSettings = settings;
    if (currentTeamState.isGameCompleted) renderVictoryScreen(currentTeamState);
  }
});

// כפיית סאונד מלא בסרטוני עונש
function enforceVideoSound(video, warningEl, overlay) {
  if (!video) return;

  const forceUnmute = () => {
    try {
      video.muted = false;
      video.volume = 1.0;
      if (video.paused) video.play();
      if (warningEl) warningEl.style.display = 'none';
    } catch (e) {
      console.warn('forceUnmute error:', e);
    }
  };

  if (overlay && !overlay.dataset.soundBound) {
    overlay.dataset.soundBound = '1';
    overlay.addEventListener('click', forceUnmute);
    overlay.addEventListener('touchstart', forceUnmute, { passive: true });
    overlay.addEventListener('pointerdown', forceUnmute, { passive: true });
  }

  if (warningEl && !warningEl.dataset.soundBound) {
    warningEl.dataset.soundBound = '1';
    warningEl.addEventListener('click', (e) => {
      e.stopPropagation();
      forceUnmute();
    });
  }

  video.muted = false;
  video.volume = 1.0;
  const playPromise = video.play();
  if (playPromise !== undefined) {
    playPromise.then(() => {
      if (warningEl) warningEl.style.display = 'none';
    }).catch(() => {
      video.muted = true;
      video.play().catch(() => {});
      if (warningEl) warningEl.style.display = 'block';
    });
  }
}

// סגירת הגדלת תמונה
function openImageLightbox(src) {
  if (!src || !imageLightboxModal || !lightboxImg) return;
  lightboxImg.src = src;
  imageLightboxModal.classList.add('active');
}
if (btnCloseLightbox) {
  btnCloseLightbox.addEventListener('click', () => imageLightboxModal.classList.remove('active'));
}
if (imageLightboxModal) {
  imageLightboxModal.addEventListener('click', (e) => {
    if (e.target === imageLightboxModal) imageLightboxModal.classList.remove('active');
  });
}

// מאגר סרטוני חתולים שונים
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

// חיבור אוטומטי
socket.on('connect', () => {
  if (teamId && userName) {
    socket.emit('join_team', { teamId, memberName: userName, userId });
  }
});

if (teamId && userName) {
  joinModal.classList.remove('active');
  socket.emit('join_team', { teamId, memberName: userName, userId });
} else {
  joinModal.classList.add('active');
}

// בדיקת עונש וידאו פעיל בריענון דף (מתחיל מהתחלה!)
try {
  const savedPenaltyRaw = sessionStorage.getItem('active_penalty');
  if (savedPenaltyRaw) {
    const savedPenalty = JSON.parse(savedPenaltyRaw);
    if (savedPenalty && savedPenalty.type === 'solution') {
      setTimeout(() => triggerMeniMamtara(savedPenalty.durationSeconds || 60, savedPenalty.stationId, savedPenalty.solution), 50);
    } else if (savedPenalty && savedPenalty.type === 'hint') {
      setTimeout(() => triggerCatVideo(savedPenalty.durationSeconds || 60, savedPenalty.stationId, savedPenalty.hint, savedPenalty.hintIndex || 1, savedPenalty.videoUrl), 50);
    }
  }
} catch (e) {}

btnJoin.addEventListener('click', () => {
  const selectedTeam = teamSelect.value;
  const name = playerNameInput.value.trim() || 'שחקן ' + Math.floor(Math.random() * 100);
  if (!selectedTeam) return;

  teamId = selectedTeam;
  userName = name;
  sessionStorage.setItem('race_team_id', teamId);
  sessionStorage.setItem('race_user_name', userName);
  localStorage.setItem('race_team_id', teamId);
  localStorage.setItem('race_user_name', userName);

  joinModal.classList.remove('active');
  socket.emit('join_team', { teamId, memberName: userName, userId });
});

window.addEventListener('beforeunload', () => {
  if (teamId && userId) socket.emit('leave_team', { teamId, userId });
});
window.addEventListener('pagehide', () => {
  if (teamId && userId) socket.emit('leave_team', { teamId, userId });
});

// סנכרון מצב קבוצתי
socket.on('team_state_sync', (state) => {
  currentTeamState = state;
  updateUI(state);
});

// משוב אימות תשובה מהשרת (רק התשובה מפאנל המנהלים מתקבלת!)
socket.on('answer_feedback', ({ success, message }) => {
  const errEl = document.getElementById('customCodeErr');
  const inputEl = document.getElementById('customCodeInput');
  const submitBtn = document.getElementById('btnSubmitCustomCode');
  if (submitBtn) submitBtn.disabled = false;

  if (success) {
    if (errEl) errEl.classList.add('hidden');
    if (window.gameAudio) window.gameAudio.playSuccessSound();
  } else {
    if (errEl) {
      errEl.textContent = message || 'תשובה שגויה! נסו שוב.';
      errEl.classList.remove('hidden');
    }
    if (inputEl) {
      inputEl.classList.add('border-red-500');
      setTimeout(() => inputEl.classList.remove('border-red-500'), 1500);
    }
  }
});

socket.on('station_advanced', () => {
  if (window.gameAudio) window.gameAudio.playSuccessSound();
});

socket.on('ingredients_unlocked_event', ({ ingredients }) => {
  if (ingredients && ingredients.length > 0) {
    showIngredientModal(ingredients[0]);
  }
});

socket.on('hint_unlocked', ({ stationId, hint, unlockedHintsCount, unlockedHintsList }) => {
  try { sessionStorage.removeItem('active_penalty'); } catch (e) {}
  if (catVideoTimerInterval) {
    clearInterval(catVideoTimerInterval);
    catVideoTimerInterval = null;
  }
  if (catVideoOverlay) catVideoOverlay.classList.remove('active');
  const catVid = document.getElementById('catVideoPlayer');
  if (catVid) { catVid.pause(); catVid.currentTime = 0; }

  if (currentTeamState && currentTeamState.currentStationId === stationId) {
    currentTeamState.hintUnlocked = true;
    currentTeamState.hintText = hint;
    if (unlockedHintsCount !== undefined) currentTeamState.unlockedHintsCount = unlockedHintsCount;
    if (unlockedHintsList !== undefined) currentTeamState.unlockedHintsList = unlockedHintsList;
    if (window.gameAudio) window.gameAudio.playSuccessSound();
    updateUI(currentTeamState);
  }
});

socket.on('hint_votes_updated', ({ stationId, count, needed }) => {
  if (currentTeamState && currentTeamState.currentStationId === stationId) {
    currentTeamState.hintVotesCount = count;
    if (needed) currentTeamState.hintVotesNeeded = needed;
    const voteBtnSpan = document.getElementById('hintVotesBadge');
    const totalMembers = Math.max(1, currentTeamState.membersCount || 1);
    const neededCount = currentTeamState.hintVotesNeeded || needed || Math.max(1, Math.ceil(totalMembers / 3));
    if (voteBtnSpan) voteBtnSpan.textContent = `${count} / ${neededCount} אישרו`;
  }
});

socket.on('cat_video_hint_start', ({ stationId, hint, hintIndex, durationSeconds, videoUrl }) => {
  triggerCatVideo(durationSeconds || 60, stationId, hint, hintIndex || 1, videoUrl);
});

socket.on('solution_unlocked', ({ stationId, solution }) => {
  try { sessionStorage.removeItem('active_penalty'); } catch (e) {}
  if (meniMamtaraTimerInterval) {
    clearInterval(meniMamtaraTimerInterval);
    meniMamtaraTimerInterval = null;
  }
  if (meniMamtaraOverlay) meniMamtaraOverlay.classList.remove('active');
  const meniVid = document.getElementById('meniMamtaraPlayer');
  if (meniVid) { meniVid.pause(); meniVid.currentTime = 125; }

  if (currentTeamState && currentTeamState.currentStationId === stationId) {
    currentTeamState.solutionUnlocked = true;
    currentTeamState.solutionText = solution;
    if (window.gameAudio) window.gameAudio.playSuccessSound();
    updateUI(currentTeamState);
  }
});

socket.on('solution_votes_updated', ({ stationId, count, needed }) => {
  if (currentTeamState && currentTeamState.currentStationId === stationId) {
    currentTeamState.solutionVotesCount = count;
    if (needed) currentTeamState.solutionVotesNeeded = needed;
    const voteBtnSpan = document.getElementById('solutionVotesBadge');
    const totalMembers = Math.max(1, currentTeamState.membersCount || 1);
    const neededCount = currentTeamState.solutionVotesNeeded || needed || Math.max(1, Math.ceil(totalMembers / 2));
    if (voteBtnSpan) voteBtnSpan.textContent = `${count} / ${neededCount} אישרו`;
  }
});

socket.on('meni_mamtara_solution_start', ({ stationId, solution, durationSeconds }) => {
  triggerMeniMamtara(durationSeconds || 60, stationId, solution);
});

socket.on('sabotage_alert', ({ byTeam, type, durationSeconds }) => {
  triggerRickroll(durationSeconds || 15, type, byTeam);
});

socket.on('error_message', ({ message }) => {
  if (message) alert(message);
});

// עדכון ממשק חכם — אינו מאפס בשום אופן שדות קלט של שחקנים אחרים כשחבר קבוצה מגיש תשובה!
function updateUI(state) {
  if (state.gameSettings) applyGameSettings(state.gameSettings);

  teamBadgeEl.textContent = state.teamName;
  membersCountEl.textContent = `${state.membersCount} מחוברים`;
  stationsRemainingEl.textContent = `${state.stationsRemaining} / ${state.totalSteps}`;

  if (hintsUsedCountEl) {
    hintsUsedCountEl.textContent = state.hintsUsedCount || 0;
  }

  renderIngredientsBar(state.ingredients || [], state.unlockedIngredients || []);

  liveAnsweredText.textContent = `${state.answeredCount} / ${state.requiredCount}`;
  renderProgressDots(state.answeredCount, state.requiredCount);

  // מצב בו עדיין אין תחנות מוגדרות בדף המנהלים
  if (state.noStationsYet || !state.currentStation) {
    lastRenderedStationKey = 'NO_STATIONS';
    if (stationLocationBanner) stationLocationBanner.classList.add('hidden');
    stationTitleEl.textContent = 'ממתינים להוספת תחנות...';
    stationBadgeEl.textContent = 'הכנת המשחק';
    stationContentEl.innerHTML = `
      <div class="bg-slate-800 p-10 rounded-2xl border border-slate-700 text-center">
        <div class="text-5xl mb-3">🗺️</div>
        <h3 class="text-xl font-black text-yellow-300 mb-2">המשחק בהכנה</h3>
        <p class="text-slate-300 text-sm">עדיין לא הוגדרו תחנות בפאנל המנהלים. ברגע שיוספו תחנות, המסך יתעדכן אוטומטית!</p>
      </div>
    `;
    return;
  }

  // מסך ניצחון וסיום המשחק
  if (state.isGameCompleted) {
    lastRenderedStationKey = 'VICTORY';
    if (stationLocationBanner) stationLocationBanner.classList.add('hidden');
    renderVictoryScreen(state);
    return;
  }

  // בדיקת עונש וידאו פעיל (רמז / פתרון)
  if (state.activeSolutionPenalty && state.activeSolutionPenalty.stationId === state.currentStationId && !state.solutionUnlocked) {
    if (!meniMamtaraOverlay || !meniMamtaraOverlay.classList.contains('active')) {
      triggerMeniMamtara(state.activeSolutionPenalty.durationSeconds || 60, state.activeSolutionPenalty.stationId, state.activeSolutionPenalty.solution);
    }
  } else if (state.activeHintPenalty && state.activeHintPenalty.stationId === state.currentStationId) {
    const curUnlocked = state.unlockedHintsCount || 0;
    if (curUnlocked < state.activeHintPenalty.hintIndex) {
      if (!catVideoOverlay || !catVideoOverlay.classList.contains('active')) {
        triggerCatVideo(
          state.activeHintPenalty.durationSeconds || 60,
          state.activeHintPenalty.stationId,
          state.activeHintPenalty.hint,
          state.activeHintPenalty.hintIndex || 1,
          state.activeHintPenalty.videoUrl
        );
      }
    }
  }

  const station = state.currentStation;
  currentStationData = station;

  // הצגת המיקום בבירור מעל התחנה כאשר הוגדר מיקום בדף המנהלים!
  if (stationLocationBanner && stationLocationText) {
    if (station.location && station.location.trim() !== '') {
      stationLocationText.textContent = station.location.trim();
      stationLocationBanner.classList.remove('hidden');
    } else {
      stationLocationBanner.classList.add('hidden');
    }
  }

  stationTitleEl.textContent = station.name;
  stationBadgeEl.textContent = station.isFinal
    ? `🏆 תחנת הסיום (שלב ${state.currentStepIndex + 1} מתוך ${state.totalSteps})`
    : `תחנה ${station.id} • שלב ${state.currentStepIndex + 1} מתוך ${state.totalSteps}`;

  const alreadyAnswered = !!(state.answeredUsers && state.answeredUsers.includes(userId));
  const stationKey = `${station.id}_${state.currentStepIndex}_${alreadyAnswered}_${state.currentStationStartedAt || 0}`;

  if (stationKey !== lastRenderedStationKey) {
    // עברנו תחנה חדשה או שסטטוס השחקן הנוכחי (ענה/לא ענה) השתנה -> רינדור מלא
    lastRenderedStationKey = stationKey;
    lastHintWidgetHash = '';
    renderStationContent(station, state, alreadyAnswered);
  } else {
    // אנחנו באותה תחנה ובאותו סטטוס אישי!
    // לעולם לא מוחקים את שדה הטקסט של השחקן — רק מעדכנים נתונים דינמיים במקום!
    updateStationInPlace(station, state, alreadyAnswered);
  }
}

function renderIngredientsBar(ingredientsList, unlockedIds) {
  if (!ingredientsBarCard || !ingredientsSlotsEl) return;

  if (!ingredientsList || ingredientsList.length === 0) {
    ingredientsBarCard.classList.add('hidden');
    return;
  }

  ingredientsBarCard.classList.remove('hidden');
  if (ingredientsRatioText) {
    ingredientsRatioText.textContent = `${unlockedIds.length} / ${ingredientsList.length} מצרכים`;
  }

  ingredientsSlotsEl.innerHTML = '';
  ingredientsList.forEach((ing) => {
    const isUnlocked = unlockedIds.includes(ing.id);
    const slot = document.createElement('div');
    slot.className = `flex flex-col items-center justify-center p-2 rounded-xl min-w-[74px] transition-all cursor-pointer shrink-0 ${
      isUnlocked ? 'bg-slate-700 border border-yellow-400 shadow-md scale-105' : 'bg-slate-900 opacity-45 border border-slate-700/60'
    }`;

    const visualHtml = isUnlocked
      ? (ing.image
          ? `<img src="${ing.image}" alt="${escapeHtml(ing.name)}" class="w-9 h-9 rounded-lg object-cover mb-1 border border-yellow-400/70">`
          : `<span class="text-2xl mb-1">${escapeHtml(ing.icon || '🎁')}</span>`)
      : `<span class="text-2xl mb-1">❓</span>`;

    slot.innerHTML = `
      ${visualHtml}
      <span class="text-[11px] font-bold text-center leading-tight">${isUnlocked ? escapeHtml(ing.name) : 'נעול'}</span>
    `;
    slot.addEventListener('click', () => {
      if (isUnlocked) showIngredientModal(ing);
    });
    ingredientsSlotsEl.appendChild(slot);
  });
}

function renderProgressDots(answered, required) {
  liveProgressDots.innerHTML = '';
  for (let i = 0; i < required; i++) {
    const dot = document.createElement('div');
    dot.className = `w-3 h-3 rounded-full transition-all ${
      i < answered ? 'bg-green-500 shadow-[0_0_8px_rgba(34,197,94,0.8)]' : 'bg-slate-700'
    }`;
    liveProgressDots.appendChild(dot);
  }
}

function showIngredientModal(ing) {
  if (!ing) return;
  if (ing.image && ing.image.trim() !== '') {
    ingredientModalIcon.classList.add('hidden');
    ingredientModalImg.src = ing.image;
    ingredientModalImg.classList.remove('hidden');
  } else {
    ingredientModalImg.classList.add('hidden');
    ingredientModalImg.src = '';
    ingredientModalIcon.textContent = ing.icon || '🎁';
    ingredientModalIcon.classList.remove('hidden');
  }
  ingredientModalTitle.textContent = ing.name || 'מצרך חדש';
  ingredientModalDesc.textContent = ing.desc || '';
  ingredientModal.classList.add('active');
  if (window.gameAudio) window.gameAudio.playIngredientUnlockSound();
}

btnCloseModal.addEventListener('click', () => {
  ingredientModal.classList.remove('active');
});

function submitAnswerToServer(codeText) {
  if (!currentStationData || !currentTeamState) return;
  const submitBtn = document.getElementById('btnSubmitCustomCode');
  if (submitBtn) submitBtn.disabled = true;

  socket.emit('submit_answer', {
    teamId: currentTeamState.teamId,
    userId,
    stationId: currentStationData.id,
    answerData: { code: codeText }
  });
}

// מסך ניצחון דינמי 100% כולל הצגת המיקום שאליו הגיעה הקבוצה!
function getRankDisplay(rank) {
  if (rank === 1) {
    return {
      medal: '🥇',
      label: 'מקום ראשון!',
      badgeText: '🥇 מקום ראשון!',
      cardClass: 'from-yellow-500/30 via-amber-500/20 to-yellow-600/30 border-yellow-400 text-yellow-200 shadow-[0_0_30px_rgba(250,204,21,0.45)]'
    };
  }
  if (rank === 2) {
    return {
      medal: '🥈',
      label: 'מקום שני!',
      badgeText: '🥈 מקום שני!',
      cardClass: 'from-slate-400/25 via-slate-500/20 to-slate-400/25 border-slate-300 text-slate-100 shadow-[0_0_25px_rgba(203,213,225,0.35)]'
    };
  }
  if (rank === 3) {
    return {
      medal: '🥉',
      label: 'מקום שלישי!',
      badgeText: '🥉 מקום שלישי!',
      cardClass: 'from-amber-700/35 via-orange-800/25 to-amber-700/35 border-amber-500 text-amber-200 shadow-[0_0_25px_rgba(245,158,11,0.35)]'
    };
  }
  return {
    medal: '🏅',
    label: `הגעתם למקום ה-${rank}!`,
    badgeText: `🏅 מקום ${rank}!`,
    cardClass: 'from-cyan-600/25 via-slate-800 to-blue-600/25 border-cyan-400 text-cyan-200 shadow-[0_0_25px_rgba(34,211,238,0.3)]'
  };
}

function renderVictoryScreen(state) {
  const settings = state.gameSettings || {};
  const ingredientsList = state.ingredients || [];
  const unlockedIds = state.unlockedIngredients || [];
  const unlockedObjs = ingredientsList.filter(i => unlockedIds.includes(i.id));
  const rank = state.finishRank;
  const rankInfo = rank ? getRankDisplay(rank) : null;

  stationTitleEl.textContent = `🏆 ${settings.victoryTitle || 'כל הכבוד! סיימתם את המירוץ!'} 🏆`;
  stationBadgeEl.textContent = rankInfo ? rankInfo.badgeText : 'ניצחון ענק! 🎉';

  const rankBannerHtml = rankInfo ? `
    <div class="bg-gradient-to-l ${rankInfo.cardClass} border-2 rounded-2xl px-6 py-4 mb-6 max-w-md mx-auto">
      <div class="text-xs font-bold uppercase tracking-wider opacity-90 mb-1">הדירוג הסופי שלכם במירוץ</div>
      <div class="text-3xl sm:text-4xl font-black flex items-center justify-center gap-3">
        <span>${rankInfo.medal}</span>
        <span>${rankInfo.label}</span>
      </div>
    </div>
  ` : '';

  const ingredientsSummaryHtml = unlockedObjs.length > 0 ? `
    <div class="mb-6">
      <p class="text-slate-300 text-sm mb-3 font-bold">המצרכים שאספתם בדרך (${unlockedObjs.length} / ${ingredientsList.length}):</p>
      <div class="flex flex-wrap justify-center gap-2.5 max-w-lg mx-auto">
        ${unlockedObjs.map(ing => `
          <div class="inline-flex items-center gap-2 bg-slate-800/90 border border-yellow-400/60 px-3 py-1.5 rounded-xl text-sm font-bold text-yellow-300 shadow">
            ${ing.image
              ? `<img src="${ing.image}" alt="${escapeHtml(ing.name)}" class="w-6 h-6 rounded-md object-cover">`
              : `<span>${escapeHtml(ing.icon || '🎁')}</span>`}
            <span>${escapeHtml(ing.name)}</span>
          </div>
        `).join('')}
      </div>
    </div>
  ` : '';

  stationContentEl.innerHTML = `
    <div class="bg-gradient-to-b from-yellow-950/60 to-slate-900 p-8 rounded-3xl border-4 border-yellow-400 shadow-[0_0_60px_rgba(250,204,21,0.5)] text-center animate-fade-in" dir="rtl">
      <div class="text-7xl mb-4 animate-bounce">${rankInfo ? rankInfo.medal : '🏆'}🎉✨</div>
      <h2 class="text-3xl sm:text-4xl font-black text-yellow-300 mb-3">${escapeHtml(settings.victoryTitle || 'כל הכבוד! סיימתם את המירוץ!')}</h2>
      ${rankBannerHtml}
      <p class="text-slate-200 text-lg mb-6 leading-relaxed max-w-lg mx-auto">
        ${escapeHtml(settings.victorySubtitle || 'השלמתם בהצלחה את כל התחנות במשחק!')}
      </p>

      ${ingredientsSummaryHtml}

      <div class="bg-slate-800 p-6 rounded-2xl border-2 border-yellow-500/70 max-w-md mx-auto mb-6 shadow-xl">
        <h4 class="text-xl font-bold text-white mb-2">${escapeHtml(settings.victoryTaskTitle || 'המשימה הסופית:')}</h4>
        <p class="text-yellow-300 text-base font-black mb-3">${escapeHtml(settings.victoryTaskText || 'גשו מיד אל המנחה לקבלת ההנחיות האחרונות!')}</p>
        <div class="inline-flex items-center gap-2 bg-slate-900/90 border border-amber-500/40 px-3.5 py-1.5 rounded-xl text-amber-200 text-xs font-bold">
          <span>💡 סה"כ רמזים שנלקחו במירוץ:</span>
          <span class="text-yellow-400 font-black text-sm">${state.hintsUsedCount || 0}</span>
        </div>
      </div>

      <p class="text-xs text-slate-400">${escapeHtml(state.teamName)} – סיום רשמי${rank ? ` • מקום ${rank}` : ''}</p>
    </div>
  `;
}

// רינדור מלא של תחנה (מתבצע רק במעבר תחנה או בשינוי סטטוס השחקן עצמו!)
function renderStationContent(station, state, alreadyAnswered) {
  const container = stationContentEl;
  container.innerHTML = '';

  if (alreadyAnswered) {
    const answeredBlock = document.createElement('div');
    answeredBlock.className = 'text-center py-12 bg-slate-800 rounded-2xl p-6 border border-slate-700';
    answeredBlock.dir = 'rtl';
    answeredBlock.innerHTML = `
      <div class="text-6xl mb-3 animate-bounce">👏🎉</div>
      <h3 class="text-2xl font-black text-green-400 mb-2">התשובה שלך נרשמה בהצלחה!</h3>
      <p class="text-slate-300 text-sm mb-6">ממתינים ששאר חברי הקבוצה יענו על מנת לעבור לתחנה הבאה...</p>
      <div class="inline-block bg-slate-900 p-5 rounded-xl border border-slate-700">
        <span class="text-3xl font-bold text-yellow-400" id="waitingAnsweredCount">${state.answeredCount}</span>
        <span class="text-xl text-slate-500 mx-2">/</span>
        <span class="text-3xl font-bold text-white" id="waitingRequiredCount">${state.requiredCount}</span>
        <p class="text-xs text-slate-400 mt-1">חברי קבוצה שענו נכון עד כה</p>
      </div>
    `;
    container.appendChild(answeredBlock);
    return;
  }

  const isFinal = !!station.isFinal;
  const hasImg = !!(station.image && station.image.trim() !== '');

  container.innerHTML = `
    <div class="bg-slate-800 p-5 sm:p-6 rounded-2xl shadow-xl border border-slate-700 text-right" dir="rtl">
      <h3 class="text-2xl font-bold text-yellow-300 mb-3" id="stationCardHeading">${escapeHtml(station.name)}</h3>

      <!-- תמונת התחנה (אם הועלתה מפאנל המנהלים) -->
      <div id="stationImageWrap" class="${hasImg ? 'mb-5 text-center' : 'hidden mb-5 text-center'}">
        <img
          id="stationCardImage"
          src="${hasImg ? station.image : ''}"
          alt="${escapeHtml(station.name)}"
          class="max-w-full max-h-[460px] mx-auto rounded-2xl border-2 border-slate-600 shadow-2xl object-contain cursor-zoom-in bg-slate-950"
        />
        <p class="text-[11px] text-slate-400 mt-1.5">🔍 לחצו על התמונה להגדלה</p>
      </div>

      <div id="stationCardQuestion" class="bg-slate-900 p-5 rounded-xl border border-slate-700 text-slate-200 text-base leading-relaxed mb-6 font-medium whitespace-pre-wrap">${escapeHtml(station.question || 'הזינו את הקוד לפתיחת התחנה:')}</div>

      <div class="max-w-md mx-auto space-y-3">
        <input type="text" id="customCodeInput" autocomplete="off" class="w-full p-3.5 rounded-xl bg-slate-900 border-2 border-slate-600 focus:border-yellow-400 text-white font-bold text-center text-xl" placeholder="הכניסו את התשובה / הקוד...">
        <div id="customCodeErr" class="text-red-400 text-sm font-bold text-center hidden">תשובה שגויה! נסו שוב.</div>
        <button id="btnSubmitCustomCode" type="button" class="w-full bg-yellow-500 hover:bg-yellow-400 text-slate-900 font-black py-3.5 rounded-xl shadow-lg transition-all text-lg cursor-pointer active:scale-95">
          ${isFinal ? '🏆 אישור קוד הגמר של המירוץ!' : 'אישור תשובה והמשך 🚀'}
        </button>
      </div>

      <div id="stationHintSlot"></div>
    </div>
  `;

  const imgEl = document.getElementById('stationCardImage');
  if (imgEl) {
    imgEl.addEventListener('click', () => {
      if (imgEl.src) openImageLightbox(imgEl.src);
    });
  }

  const submitBtn = document.getElementById('btnSubmitCustomCode');
  const inputEl = document.getElementById('customCodeInput');
  const errEl = document.getElementById('customCodeErr');

  const handleSubmit = () => {
    const val = inputEl.value.trim();
    if (!val) {
      errEl.textContent = 'נא להזין תשובה לפני השליחה.';
      errEl.classList.remove('hidden');
      return;
    }
    errEl.classList.add('hidden');
    submitAnswerToServer(val);
  };

  submitBtn.addEventListener('click', handleSubmit);
  inputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleSubmit();
    }
  });

  renderHintWidgetIfChanged(document.getElementById('stationHintSlot'), station, state);
}

// עדכון נקודתי במקום בלבד – שומר על כל טקסט שהשחקן מקליד בתיבת התשובה!
function updateStationInPlace(station, state, alreadyAnswered) {
  if (alreadyAnswered) {
    const waitAns = document.getElementById('waitingAnsweredCount');
    const waitReq = document.getElementById('waitingRequiredCount');
    if (waitAns) waitAns.textContent = state.answeredCount;
    if (waitReq) waitReq.textContent = state.requiredCount;
    return;
  }

  const heading = document.getElementById('stationCardHeading');
  if (heading && heading.textContent !== station.name) {
    heading.textContent = station.name;
  }

  const qEl = document.getElementById('stationCardQuestion');
  const expectedQ = station.question || 'הזינו את הקוד לפתיחת התחנה:';
  if (qEl && qEl.textContent !== expectedQ) {
    qEl.textContent = expectedQ;
  }

  const imgWrap = document.getElementById('stationImageWrap');
  const imgEl = document.getElementById('stationCardImage');
  if (imgWrap && imgEl) {
    const hasImg = !!(station.image && station.image.trim() !== '');
    if (hasImg) {
      if (imgEl.getAttribute('src') !== station.image) imgEl.src = station.image;
      imgWrap.classList.remove('hidden');
    } else {
      imgWrap.classList.add('hidden');
    }
  }

  const hintSlot = document.getElementById('stationHintSlot');
  if (hintSlot) {
    renderHintWidgetIfChanged(hintSlot, station, state);
  }
}

function formatMmSs(sec) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

let solutionLockoutInterval = null;
function startSolutionLockoutTicker(initialSeconds) {
  if (solutionLockoutInterval) {
    clearInterval(solutionLockoutInterval);
    solutionLockoutInterval = null;
  }
  let sec = initialSeconds;
  const timerEl = document.getElementById('solutionLockoutTimer');
  if (!timerEl || sec <= 0) return;

  solutionLockoutInterval = setInterval(() => {
    sec--;
    const el = document.getElementById('solutionLockoutTimer');
    if (el) el.textContent = formatMmSs(Math.max(0, sec));
    if (sec <= 0) {
      clearInterval(solutionLockoutInterval);
      solutionLockoutInterval = null;
      if (currentTeamState) {
        currentTeamState.canRevealSolution = true;
        currentTeamState.solutionLockoutSeconds = 0;
        lastHintWidgetHash = '';
        updateUI(currentTeamState);
      }
    }
  }, 1000);
}

function renderHintWidgetIfChanged(slot, station, state) {
  if (!slot) return;
  const hashObj = {
    sId: station.id,
    hints: state.hints,
    unlockedHintsCount: state.unlockedHintsCount,
    hintVotesCount: state.hintVotesCount,
    hintVotesNeeded: state.hintVotesNeeded,
    allowSolutionReveal: state.allowSolutionReveal,
    solutionUnlocked: state.solutionUnlocked,
    solutionVotesCount: state.solutionVotesCount,
    solutionVotesNeeded: state.solutionVotesNeeded,
    solutionText: state.solutionText,
    canRevealSolution: state.canRevealSolution,
    lockoutMin: state.solutionLockoutMinutes,
    hasLockout: (state.solutionLockoutSeconds > 0 && !state.canRevealSolution)
  };
  const newHash = JSON.stringify(hashObj);
  if (newHash === lastHintWidgetHash) return;
  lastHintWidgetHash = newHash;
  renderHintWidget(slot, station, state);
}

function renderHintWidget(slot, station, state) {
  if (!slot) return;

  const totalMembers = Math.max(1, state.membersCount || 1);
  const needed = state.hintVotesNeeded || Math.max(1, Math.ceil(totalMembers / 3));
  const votesCount = state.hintVotesCount || 0;

  const hints = Array.isArray(state.hints) ? state.hints : [];
  const totalHints = hints.length;
  const unlockedCount = typeof state.unlockedHintsCount === 'number' ? state.unlockedHintsCount : 0;
  const unlockedHintsList = Array.isArray(state.unlockedHintsList) ? state.unlockedHintsList : hints.slice(0, unlockedCount);

  const hasMoreHints = unlockedCount < totalHints;
  const allowsSolution = (station.allowSolutionReveal !== false && state.allowSolutionReveal !== false);
  const canRequestSolution = allowsSolution && (unlockedCount >= totalHints || totalHints === 0);
  const solutionBlockedNotice = (!allowsSolution && (unlockedCount >= totalHints || totalHints === 0));

  const isSolUnlocked = !!state.solutionUnlocked;
  const solVotesCount = state.solutionVotesCount || 0;
  const solNeeded = state.solutionVotesNeeded || Math.max(1, Math.ceil(totalMembers / 2));
  const solText = state.solutionText || '';

  slot.innerHTML = `
    <div class="mt-6 space-y-4 text-right" dir="rtl">
      ${unlockedCount > 0 ? `
        <div class="bg-amber-950/80 border-2 border-amber-500/80 p-4 rounded-2xl text-amber-200 text-sm font-bold shadow-lg space-y-3">
          <div class="flex items-center justify-between border-b border-amber-600/50 pb-2 flex-wrap gap-2">
            <span class="text-yellow-400 font-black text-base flex items-center gap-1.5">
              <span>💡</span>
              <span>רמזים שנחשפו (${unlockedCount} מתוך ${totalHints}):</span>
            </span>
            <span class="text-xs bg-amber-900/90 text-amber-300 px-2.5 py-0.5 rounded-full border border-amber-600/60 font-mono">
              מחיר ששולם: ${unlockedCount} סרטוני חתולים 🐱
            </span>
          </div>
          <div class="space-y-2.5">
            ${unlockedHintsList.map((h, i) => `
              <div class="bg-slate-900/90 p-3 rounded-xl border border-amber-600/40">
                <div class="text-yellow-400 font-bold text-xs mb-1">💡 רמז #${i + 1}:</div>
                <p class="text-slate-100 text-sm leading-relaxed">${escapeHtml(h)}</p>
              </div>
            `).join('')}
          </div>
        </div>
      ` : ''}

      ${hasMoreHints ? `
        <div class="bg-slate-900/90 border border-amber-600/50 p-4 rounded-2xl text-center shadow-md">
          <button id="btnVoteHint" type="button" class="bg-amber-600/30 hover:bg-amber-600/50 border-2 border-amber-500/70 text-amber-300 font-bold py-2.5 px-5 rounded-xl text-sm transition-all inline-flex items-center gap-2 shadow-sm cursor-pointer active:scale-95">
            <span class="text-base">💡</span>
            <span>בקשת רמז נוסף (רמז ${unlockedCount + 1} מתוך ${totalHints}) - מחיר: סרטון חתולים 🐱</span>
            <span id="hintVotesBadge" class="bg-amber-900/90 px-2.5 py-0.5 rounded-full text-xs font-mono text-yellow-300 border border-amber-600 font-black">
              ${votesCount} / ${needed} אישרו
            </span>
          </button>
          <p class="text-slate-300 text-xs mt-2 font-medium">
            חשיפת כל רמז מחייבת הצבעה של לפחות שליש מהקבוצה (${needed} שחקנים) וצפייה בסרטון חתולים של 60 שניות 🐱
          </p>
        </div>
      ` : ''}

      ${canRequestSolution ? `
        ${isSolUnlocked ? `
          <div class="bg-emerald-950/90 border-2 border-emerald-500 p-4 rounded-2xl shadow-lg">
            <div class="flex items-center gap-2 mb-2 text-emerald-400 font-black text-base">
              <span>🎯</span>
              <span>הפתרון המלא שנחשף (התשובה מפאנל מנהלים):</span>
            </div>
            <p class="text-white text-lg font-black leading-relaxed font-mono bg-slate-900/95 p-3 rounded-xl border border-emerald-500/50 text-center tracking-wider">${escapeHtml(solText || 'תשובה לא הוגדרה')}</p>
            <p class="text-xs text-emerald-300/80 text-center mt-2 font-semibold">הזינו את התשובה הזו למעבר לתחנה הבאה! ✨</p>
          </div>
        ` : (state.solutionLockoutSeconds > 0 && !state.canRevealSolution ? `
          <div class="bg-slate-900/90 border border-amber-600/40 p-4 rounded-2xl text-center shadow-md">
            <div class="flex items-center justify-center gap-2 text-amber-300 font-bold text-sm mb-1.5">
              <span class="text-lg">⏳</span>
              <span>חשיפת הפתרון נעולה כעת</span>
            </div>
            <p class="text-slate-300 text-xs mb-3 max-w-sm mx-auto font-medium">
              פתיחת התשובה תתאפשר רק לאחר ${state.solutionLockoutMinutes !== undefined ? state.solutionLockoutMinutes : 10} דקות ללא הצלחה בתחנה זו.
            </p>
            <div class="inline-flex items-center gap-2.5 bg-slate-950 px-5 py-2 rounded-xl border border-amber-500/50 shadow-inner">
              <span class="text-slate-400 text-xs font-bold">זמן שנותר לפתיחה:</span>
              <span class="text-amber-300 font-mono font-black text-base tracking-wider" id="solutionLockoutTimer">${formatMmSs(state.solutionLockoutSeconds)}</span>
            </div>
          </div>
        ` : `
          <div class="bg-slate-900/90 border border-yellow-600/50 p-4 rounded-2xl text-center shadow-md">
            <button id="btnVoteSolution" type="button" class="bg-yellow-600/30 hover:bg-yellow-600/50 border-2 border-yellow-500 text-yellow-300 font-bold py-2.5 px-5 rounded-xl text-sm transition-all inline-flex items-center gap-2 shadow-sm cursor-pointer active:scale-95">
              <span class="text-base">🔓</span>
              <span>חשיפת הפתרון המלא (מחיר: שיר מני ממטרה של דקה 🚿🎶)</span>
              <span id="solutionVotesBadge" class="bg-yellow-900/90 px-2.5 py-0.5 rounded-full text-xs font-mono text-yellow-300 border border-yellow-600 font-black">
                ${solVotesCount} / ${solNeeded} אישרו
              </span>
            </button>
            <p class="text-slate-300 text-xs mt-2 font-medium">
              ${totalHints > 0 ? 'מיציתם את כל הרמזים?' : 'תקועים?'} נדרש אישור של לפחות חצי מהקבוצה (${solNeeded} מתוך ${totalMembers}) וצפייה בשיר של מני ממטרה לחשיפת התשובה הנכונה!
            </p>
          </div>
        `)}
      ` : (solutionBlockedNotice ? `
        <div class="bg-slate-900/70 border border-slate-700/80 p-3.5 rounded-2xl text-center text-slate-300 text-xs font-semibold shadow-inner">
          🔒 בתחנה זו הוגדר על ידי המנהל כי לא ניתן לחשוף את הפתרון. עליכם לפצח את החידה בעצמכם! 💪
        </div>
      ` : '')}
    </div>
  `;

  const btnH = document.getElementById('btnVoteHint');
  if (btnH) {
    btnH.addEventListener('click', () => {
      if (confirm(`פתיחת רמז ${unlockedCount + 1} תחייב את כל חברי הקבוצה לצפות בסרטון חתולים במשך דקה שלמה (60 שניות). האם להצביע לפתיחת הרמז?`)) {
        socket.emit('vote_hint', { stationId: station.id });
      }
    });
  }

  const btnS = document.getElementById('btnVoteSolution');
  if (btnS) {
    btnS.addEventListener('click', () => {
      if (confirm('חשיפת הפתרון המלא תחייב את כל חברי הקבוצה לצפות ולהאזין לשיר של מני ממטרה במשך דקה שלמה (60 שניות). האם להצביע לחשיפת הפתרון?')) {
        socket.emit('vote_solution', { stationId: station.id });
      }
    });
  }

  if (state.solutionLockoutSeconds > 0 && !state.canRevealSolution && !isSolUnlocked) {
    startSolutionLockoutTicker(state.solutionLockoutSeconds);
  }
}

// הפעלת ריקרול (15 שניות)
function triggerRickroll(seconds = 15, type = 'sabotage', byTeam = '') {
  if (rickrollTimerInterval) {
    clearInterval(rickrollTimerInterval);
    rickrollTimerInterval = null;
  }

  rickrollOverlay.classList.add('active');
  const titleEl = rickrollOverlay.querySelector('h2');
  const descEl = rickrollOverlay.querySelector('p');
  if (titleEl) titleEl.textContent = `🚨 מתקפת ריקרול מ-${byTeam || 'מנהל הפעילות'}! 🚨`;
  if (descEl) descEl.textContent = 'צפו בריקרול עד תום הטיימר...';

  const video = document.getElementById('rickrollVideo');
  if (video) {
    video.currentTime = 0;
    enforceVideoSound(video, rickrollWarning, rickrollOverlay);
  }

  let timeLeft = seconds;
  if (rickrollTimerEl) rickrollTimerEl.textContent = `${timeLeft} שניות`;

  rickrollTimerInterval = setInterval(() => {
    if (video) {
      const isSilent = video.muted || video.volume === 0 || video.paused;
      if (isSilent) {
        if (rickrollWarning) rickrollWarning.style.display = 'block';
        return;
      } else if (rickrollWarning) {
        rickrollWarning.style.display = 'none';
      }
    }

    timeLeft--;
    if (rickrollTimerEl) rickrollTimerEl.textContent = `${Math.max(0, timeLeft)} שניות`;
    if (timeLeft <= 0) {
      clearInterval(rickrollTimerInterval);
      rickrollTimerInterval = null;
      rickrollOverlay.classList.remove('active');
      if (rickrollWarning) rickrollWarning.style.display = 'none';
      if (video) { video.pause(); video.currentTime = 0; }
    }
  }, 1000);
}

// הפעלת סרטון חתולים לרמז (60 שניות)
function triggerCatVideo(seconds = 60, stationId, hint = '', hintIndex = 1, videoUrl = null) {
  const chosenVideo = videoUrl || getCatVideoForHint(stationId, hintIndex);
  try {
    sessionStorage.setItem('active_penalty', JSON.stringify({
      type: 'hint',
      stationId,
      hint,
      hintIndex,
      videoUrl: chosenVideo,
      durationSeconds: seconds
    }));
  } catch (e) {}

  if (catVideoTimerInterval) {
    clearInterval(catVideoTimerInterval);
    catVideoTimerInterval = null;
  }

  if (!catVideoOverlay) return;
  catVideoOverlay.classList.add('active');

  const video = document.getElementById('catVideoPlayer');
  if (video) {
    if (video.getAttribute('src') !== chosenVideo) {
      video.src = chosenVideo;
      video.load();
    }
    video.currentTime = 0;
    enforceVideoSound(video, catVideoWarning, catVideoOverlay);
  }

  let timeLeft = seconds;
  if (catVideoTimerEl) catVideoTimerEl.textContent = `${timeLeft} שניות`;

  catVideoTimerInterval = setInterval(() => {
    if (video) {
      const isSilent = video.muted || video.volume === 0 || video.paused;
      if (isSilent) {
        if (catVideoWarning) catVideoWarning.style.display = 'block';
        return;
      } else if (catVideoWarning) {
        catVideoWarning.style.display = 'none';
      }
    }

    timeLeft--;
    if (catVideoTimerEl) catVideoTimerEl.textContent = `${Math.max(0, timeLeft)} שניות`;
    if (timeLeft <= 0) {
      clearInterval(catVideoTimerInterval);
      catVideoTimerInterval = null;
      catVideoOverlay.classList.remove('active');
      if (catVideoWarning) catVideoWarning.style.display = 'none';
      try { sessionStorage.removeItem('active_penalty'); } catch (e) {}
      if (video) { video.pause(); video.currentTime = 0; }

      if (window.gameAudio) window.gameAudio.playSuccessSound();
      socket.emit('cat_video_hint_completed', { stationId });
    }
  }, 1000);
}

// הפעלת שיר פתיחה מני ממטרה לחשיפת פתרון מלא (60 שניות החל מ-2:05)
function triggerMeniMamtara(seconds = 60, stationId, solution = '') {
  try {
    sessionStorage.setItem('active_penalty', JSON.stringify({
      type: 'solution',
      stationId,
      solution,
      durationSeconds: seconds
    }));
  } catch (e) {}

  if (meniMamtaraTimerInterval) {
    clearInterval(meniMamtaraTimerInterval);
    meniMamtaraTimerInterval = null;
  }

  if (!meniMamtaraOverlay) return;
  meniMamtaraOverlay.classList.add('active');

  const START_TIME = 125;
  const video = document.getElementById('meniMamtaraPlayer');
  if (video) {
    const applyStartTime = () => {
      try { video.currentTime = START_TIME; } catch (e) {}
    };
    if (video.readyState >= 1) applyStartTime();
    else video.addEventListener('loadedmetadata', applyStartTime, { once: true });
    applyStartTime();
    enforceVideoSound(video, meniMamtaraWarning, meniMamtaraOverlay);
  }

  let timeLeft = seconds;
  if (meniMamtaraTimerEl) meniMamtaraTimerEl.textContent = `${timeLeft} שניות`;

  meniMamtaraTimerInterval = setInterval(() => {
    if (video) {
      const isSilent = video.muted || video.volume === 0 || video.paused;
      if (isSilent) {
        if (meniMamtaraWarning) meniMamtaraWarning.style.display = 'block';
        return;
      } else if (meniMamtaraWarning) {
        meniMamtaraWarning.style.display = 'none';
      }
    }

    timeLeft--;
    if (meniMamtaraTimerEl) meniMamtaraTimerEl.textContent = `${Math.max(0, timeLeft)} שניות`;
    if (timeLeft <= 0) {
      clearInterval(meniMamtaraTimerInterval);
      meniMamtaraTimerInterval = null;
      meniMamtaraOverlay.classList.remove('active');
      if (meniMamtaraWarning) meniMamtaraWarning.style.display = 'none';
      try { sessionStorage.removeItem('active_penalty'); } catch (e) {}
      if (video) { video.pause(); video.currentTime = START_TIME; }

      if (window.gameAudio) window.gameAudio.playSuccessSound();
      socket.emit('meni_mamtara_solution_completed', { stationId });
    }
  }, 1000);
}
