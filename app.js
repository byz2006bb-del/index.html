/* ==========================================================================
   KU SunGuard JS - Application Logic
   Features: Mock Auth, Time Simulation (Play/Pause/Speed), UV interpolation,
             KU Tiger state machine, Sunscreen Timer (sim-time linked),
             Water intake tracker, Web Notification API, Web Audio synthesizer.
   ========================================================================== */

// --- 1. CONFIGURATION & SIMULATION DATA ---
const SIM_START_MIN = 540;   // 09:00 AM (in minutes)
const SIM_END_MIN = 1320;    // 10:00 PM (in minutes)

// Weather and UV Index data for Seoul/KU in typical May/June Ipselenti day
const hourlyData = [
  { hour: 9, uv: 1, temp: 20, icon: "☀️", weather: "맑음", stage: "축제 입장 및 응원 준비" },
  { hour: 10, uv: 2.5, temp: 22, icon: "☀️", weather: "맑음", stage: "동아리 사전 공연" },
  { hour: 11, uv: 4.8, temp: 24, icon: "☀️", weather: "맑음", stage: "본공연 오프닝 및 응원" },
  { hour: 12, uv: 6.5, temp: 26, icon: "☀️", weather: "맑음", stage: "응원 오리엔테이션" },
  { hour: 13, uv: 8.2, temp: 28, icon: "☀️", weather: "맑음", stage: "낮 응원전 피크" },
  { hour: 14, uv: 9.0, temp: 29, icon: "☀️", weather: "맑음", stage: "기온 최고치 및 자외선 주의" },
  { hour: 15, uv: 7.5, temp: 28, icon: "🌤️", weather: "구름 조금", stage: "1부 특별 공연 시작" },
  { hour: 16, uv: 5.2, temp: 27, icon: "🌤️", weather: "구름 조금", stage: "1부 응원전" },
  { hour: 17, uv: 3.5, temp: 25, icon: "🌤️", weather: "구름 조금", stage: "저녁 만찬 및 휴식" },
  { hour: 18, uv: 1.8, temp: 23, icon: "☁️", weather: "흐림", stage: "2부 아티스트 공연 오프닝" },
  { hour: 19, uv: 0.2, temp: 21, icon: "☁️", weather: "흐림", stage: "입실렌티 인기 가수 무대" },
  { hour: 20, uv: 0.0, temp: 20, icon: "🌙", weather: "맑은 밤", stage: "축제 메인 콘서트" },
  { hour: 21, uv: 0.0, temp: 19, icon: "🌙", weather: "맑은 밤", stage: "아티스트 피날레 및 응원" },
  { hour: 22, uv: 0.0, temp: 18, icon: "🌙", weather: "맑은 밤", stage: "축제 종료 및 퇴장" }
];

// --- 2. GLOBAL STATE ---
let currentUser = null;
let simTime = SIM_START_MIN; // current simulated time (minutes from midnight)
let isPlaying = false;
let simIntervalId = null;
let lastRealTime = null; // for delta time calculation

// Sunscreen & Hydration states
let sunscreenTimerRemaining = 0; // remaining time in simulated seconds
let customIntervalMinutes = 180;  // sunscreen interval set by user (minutes)
let waterConsumedMl = 0;
let lastWaterReminderSimTime = SIM_START_MIN; // track water reminders

// Audio Context
let audioCtx = null;

// --- 3. DOM ELEMENTS ---
const screens = {
  login: document.getElementById('screen-login'),
  register: document.getElementById('screen-register'),
  skinSetup: document.getElementById('screen-skin-setup'),
  dashboard: document.getElementById('screen-dashboard')
};

// --- 4. WEB AUDIO SYNTHESIZER ---
function initAudio() {
  if (audioCtx) return;
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (AudioContext) {
    audioCtx = new AudioContext();
    document.getElementById('audio-enable-banner').style.display = 'none';
  }
}

// Synthesize a friendly double-chime alarm sound (G4 -> C5)
function playAlarmSound() {
  if (!audioCtx) {
    // If not initialized yet, try to auto-init
    initAudio();
    if (!audioCtx) return;
  }
  
  if (audioCtx.state === 'suspended') {
    audioCtx.resume();
  }

  const now = audioCtx.currentTime;
  
  // First Tone (G4)
  const osc1 = audioCtx.createOscillator();
  const gain1 = audioCtx.createGain();
  osc1.type = 'sine';
  osc1.frequency.setValueAtTime(392.00, now); // G4
  
  gain1.gain.setValueAtTime(0, now);
  gain1.gain.linearRampToValueAtTime(0.3, now + 0.05);
  gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
  
  osc1.connect(gain1);
  gain1.connect(audioCtx.destination);
  osc1.start(now);
  osc1.stop(now + 0.4);
  
  // Second Tone (C5)
  const osc2 = audioCtx.createOscillator();
  const gain2 = audioCtx.createGain();
  osc2.type = 'sine';
  osc2.frequency.setValueAtTime(523.25, now + 0.25); // C5
  
  gain2.gain.setValueAtTime(0, now + 0.25);
  gain2.gain.linearRampToValueAtTime(0.3, now + 0.3);
  gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.7);
  
  osc2.connect(gain2);
  gain2.connect(audioCtx.destination);
  osc2.start(now + 0.25);
  osc2.stop(now + 0.7);
}

// Show/Hide audio banner for browsers blocking autoplay
function checkAudioAutoplay() {
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (AudioContext) {
    const tempCtx = new AudioContext();
    if (tempCtx.state === 'suspended') {
      document.getElementById('audio-enable-banner').style.display = 'flex';
    }
    tempCtx.close();
  }
}

// --- 5. NOTIFICATION SYSTEM ---
let notificationsEnabled = false;

function requestNotificationPermission() {
  if (!("Notification" in window)) {
    showToast("⚠️ 알림 거부됨", "이 브라우저는 웹 데스크톱 알림을 지원하지 않습니다.");
    return;
  }
  
  Notification.requestPermission().then(permission => {
    if (permission === "granted") {
      notificationsEnabled = true;
      showToast("🔔 알림 설정 완료", "이제 백그라운드에서도 선크림 및 수분 알림을 받아보실 수 있습니다.");
      document.getElementById('modal-notif').style.display = 'none';
    } else {
      showToast("ℹ️ 알림 미승인", "알림 설정이 취소되었습니다. 앱 화면 내에서만 알림이 표시됩니다.");
      document.getElementById('modal-notif').style.display = 'none';
    }
  });
}

function sendNotification(title, body, tag = 'general') {
  // 1. Play sound
  playAlarmSound();

  // 2. Show HTML Toast
  showToast(title, body, tag);

  // 3. Show System Push if granted
  if (notificationsEnabled && Notification.permission === "granted") {
    new Notification(title, {
      body: body,
      icon: "https://emojicdn.elk.sh/🐯"
    });
  }
}

function showToast(title, body, type = 'general') {
  const container = document.getElementById('toast-container');
  const toast = document.createElement('div');
  toast.className = `toast ${type === 'danger' ? 'toast-danger' : type === 'water' ? 'toast-water' : ''}`;
  
  toast.innerHTML = `
    <div class="toast-header">
      <span>${title}</span>
      <button class="toast-close">&times;</button>
    </div>
    <div class="toast-body">${body}</div>
  `;
  
  // Close button trigger
  toast.querySelector('.toast-close').addEventListener('click', () => {
    toast.style.opacity = '0';
    setTimeout(() => toast.remove(), 300);
  });
  
  container.appendChild(toast);
  
  // Auto remove toast after 6 seconds
  setTimeout(() => {
    if (toast.parentNode) {
      toast.style.opacity = '0';
      setTimeout(() => toast.remove(), 300);
    }
  }, 6000);
}

// --- 6. ROUTING & SCREEN CONTROL ---
function showScreen(screenId) {
  Object.keys(screens).forEach(key => {
    screens[key].style.display = 'none';
  });
  screens[screenId].style.display = 'flex';
  
  if (screenId === 'dashboard') {
    initDashboard();
  }
}

// --- 7. MOCK DATABASE (LocalStorage) ---
function getStoredUsers() {
  const users = localStorage.getItem('ku_sunguard_users');
  return users ? JSON.parse(users) : {};
}

function saveStoredUsers(users) {
  localStorage.setItem('ku_sunguard_users', JSON.stringify(users));
}

function getActiveUser() {
  const user = localStorage.getItem('ku_sunguard_active_user');
  return user ? JSON.parse(user) : null;
}

function saveActiveUser(user) {
  localStorage.setItem('ku_sunguard_active_user', JSON.stringify(user));
  currentUser = user;
}

// --- 8. AUTHENTICATION LOGIC ---
document.getElementById('login-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const id = document.getElementById('login-id').value.trim();
  const pw = document.getElementById('login-pw').value;
  
  const users = getStoredUsers();
  const user = users[id];
  
  if (user && user.password === pw) {
    saveActiveUser(user);
    showToast("🔓 로그인 성공", `호랑이 광장에 오신 것을 환영합니다, ${user.name} 학우님!`);
    
    if (!user.skinType) {
      showScreen('skinSetup');
    } else {
      showScreen('dashboard');
    }
  } else {
    showToast("❌ 로그인 실패", "아이디 또는 비밀번호가 올바르지 않습니다.", "danger");
  }
});

document.getElementById('register-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const name = document.getElementById('register-name').value.trim();
  const id = document.getElementById('register-id').value.trim();
  const pw = document.getElementById('register-pw').value;
  
  const users = getStoredUsers();
  if (users[id]) {
    showToast("❌ 회원가입 오류", "이미 가입되어 있는 학번/ID입니다.", "danger");
    return;
  }
  
  users[id] = {
    id: id,
    name: name,
    password: pw,
    skinType: null,
    waterLogs: [],
    sunscreenLogs: []
  };
  
  saveStoredUsers(users);
  showToast("🎉 가입 완료", "회원가입이 정상적으로 완료되었습니다. 로그인해 주세요!");
  showScreen('login');
});

document.getElementById('btn-go-register').addEventListener('click', () => showScreen('register'));
document.getElementById('btn-go-login').addEventListener('click', () => showScreen('login'));

document.getElementById('btn-logout').addEventListener('click', () => {
  pauseSimulation();
  localStorage.removeItem('ku_sunguard_active_user');
  currentUser = null;
  showToast("🔒 로그아웃", "안전하게 로그아웃되었습니다.");
  showScreen('login');
});

// Skin Type Save & Setup
document.getElementById('btn-save-skin').addEventListener('click', () => {
  const selectedSkin = document.querySelector('input[name="skin-type"]:checked').value;
  
  currentUser.skinType = selectedSkin;
  
  // Sync to database
  const users = getStoredUsers();
  users[currentUser.id] = currentUser;
  saveStoredUsers(users);
  saveActiveUser(currentUser);
  
  showToast("🛡️ 맞춤 설계 완료", "피부 타입에 맞춰 최적 알림 주기가 생성되었습니다.");
  showScreen('dashboard');
});

// --- 9. INTERPOLATE UV & WEATHER VALUES ---
function getSimulatedWeather(timeInMinutes) {
  const currentHour = timeInMinutes / 60;
  
  // Find surrounding hours in hourlyData
  let lower = hourlyData[0];
  let upper = hourlyData[hourlyData.length - 1];
  
  for (let i = 0; i < hourlyData.length - 1; i++) {
    if (currentHour >= hourlyData[i].hour && currentHour <= hourlyData[i+1].hour) {
      lower = hourlyData[i];
      upper = hourlyData[i+1];
      break;
    }
  }
  
  if (currentHour <= hourlyData[0].hour) return { ...hourlyData[0] };
  if (currentHour >= hourlyData[hourlyData.length - 1].hour) return { ...hourlyData[hourlyData.length - 1] };
  
  // Calculate interpolation fraction
  const t = (currentHour - lower.hour) / (upper.hour - lower.hour);
  
  // Interpolated values
  const uv = lower.uv + (upper.uv - lower.uv) * t;
  const temp = Math.round(lower.temp + (upper.temp - lower.temp) * t);
  
  // Discrete values from nearest node
  const nearest = t < 0.5 ? lower : upper;
  
  return {
    hour: currentHour,
    uv: Math.round(uv * 10) / 10,
    temp: temp,
    icon: nearest.icon,
    weather: nearest.weather,
    stage: nearest.stage
  };
}

// Get UV Level label & color category
function getUvInfo(uv) {
  if (uv < 3) return { label: '낮음', class: 'safe', style: 'text-safe', bgStyle: 'bg-safe' };
  if (uv < 6) return { label: '보통', class: 'moderate', style: 'text-moderate', bgStyle: 'bg-moderate' };
  if (uv < 8) return { label: '높음', class: 'high', style: 'text-high', bgStyle: 'bg-high' };
  if (uv < 11) return { label: '매우 높음', class: 'veryhigh', style: 'text-veryhigh', bgStyle: 'bg-veryhigh' };
  return { label: '위험', class: 'extreme', style: 'text-extreme', bgStyle: 'bg-extreme' };
}

// --- 10. TIGER CHARACTER STATE MACHINE ---
function updateTigerCharacter(uv) {
  const tiger = document.getElementById('ku-tiger');
  const statusTitle = document.getElementById('tiger-status-title');
  const statusDesc = document.getElementById('tiger-status-desc');
  const tigerCard = document.getElementById('tiger-card');
  
  // Remove all state classes
  tiger.removeAttribute('class');
  
  if (uv < 3) {
    // SAFE
    tiger.classList.add('state-safe');
    statusTitle.innerText = "🐯 자외선 안전 지대";
    statusDesc.innerText = "자외선이 미미해 마음껏 입실렌티 응원을 준비하고 즐기기 좋아요!";
    tigerCard.style.boxShadow = "var(--shadow-premium)";
  } else if (uv < 6) {
    // MODERATE
    tiger.classList.add('state-moderate');
    statusTitle.innerText = "😎 호랑이 선글라스 모드";
    statusDesc.innerText = "자외선 노출이 시작됩니다. 멋진 선글라스를 끼고 눈을 보호하세요!";
    tigerCard.style.boxShadow = "0 10px 30px rgba(241, 196, 15, 0.15)";
  } else if (uv < 8) {
    // HIGH
    tiger.classList.add('state-high');
    statusTitle.innerText = "🧴 양 뺨 선크림 볼터치!";
    statusDesc.innerText = "선크림 재도포가 꼭 필요해요! 호랑이 얼굴에 하얀 수호막을 씌워주세요.";
    tigerCard.style.boxShadow = "0 10px 30px rgba(230, 126, 34, 0.2)";
  } else {
    // DANGER & EXTREME (8+)
    tiger.classList.add('state-danger');
    statusTitle.innerText = "🥵 햇볕 폭탄! 수분 시급!";
    statusDesc.innerText = "자외선 폭발 상태! 땀 흘리는 호랑이를 위해 사파리 모자를 씌우고 그늘로 대피하세요!";
    tigerCard.style.boxShadow = "0 10px 30px rgba(231, 76, 60, 0.35)";
  }
}

// --- 11. CORE TIMELINE SIMULATOR ---

// Formats minutes from midnight to HH:MM string
function formatMinutesToTimeStr(totalMinutes) {
  const h = Math.floor(totalMinutes / 60);
  const m = Math.floor(totalMinutes % 60);
  return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
}

// Setup static horizontal preview timeline of the festival day
function buildHourlyTimelineUI() {
  const container = document.getElementById('hourly-timeline-container');
  container.innerHTML = '';
  
  hourlyData.forEach(node => {
    const isUvExtreme = node.uv >= 8;
    const isUvHigh = node.uv >= 6 && node.uv < 8;
    const isUvMod = node.uv >= 3 && node.uv < 6;
    
    let dotColor = 'var(--color-safe)';
    if (isUvExtreme) dotColor = 'var(--color-veryhigh)';
    else if (isUvHigh) dotColor = 'var(--color-high)';
    else if (isUvMod) dotColor = 'var(--color-moderate)';
    
    const tick = document.createElement('div');
    tick.className = 'hourly-tick';
    tick.dataset.hour = node.hour;
    tick.innerHTML = `
      <span class="time">${node.hour.toString().padStart(2, '0')}:00</span>
      <span class="icon">${node.icon}</span>
      <span class="uv-dot" style="background-color: ${dotColor}"></span>
      <span class="temp">${node.temp}°C</span>
    `;
    
    tick.addEventListener('click', () => {
      simTime = node.hour * 60;
      document.getElementById('sim-time-slider').value = simTime;
      updateSimulationData(false);
    });
    
    container.appendChild(tick);
  });
}

// Highlight the hourly tick closest to current simulated hour
function highlightTimelineTick(currentHour) {
  const ticks = document.querySelectorAll('.hourly-tick');
  const roundedHour = Math.round(currentHour);
  
  ticks.forEach(tick => {
    const tickHour = parseInt(tick.dataset.hour);
    if (tickHour === roundedHour) {
      tick.classList.add('active');
    } else {
      tick.classList.remove('active');
    }
  });
}

// Update UI dashboard based on current simulation state
function updateSimulationData(isAutoTick = false, minutesElapsed = 0) {
  // Clamp boundaries
  if (simTime >= SIM_END_MIN) {
    simTime = SIM_END_MIN;
    pauseSimulation();
  }
  
  const formattedTime = formatMinutesToTimeStr(simTime);
  document.getElementById('sim-time-display').innerText = formattedTime;
  document.getElementById('sim-time-slider').value = simTime;
  
  // 1. Fetch UV & Weather
  const weather = getSimulatedWeather(simTime);
  
  // Highlight horizontal timeline
  highlightTimelineTick(simTime / 60);
  
  // Update UV values text
  const uvInfo = getUvInfo(weather.uv);
  const uvValEl = document.getElementById('current-uv-value');
  const uvLvlEl = document.getElementById('current-uv-level');
  
  uvValEl.innerText = weather.uv.toFixed(1);
  uvValEl.className = `uv-val ${uvInfo.style}`;
  
  uvLvlEl.innerText = uvInfo.label;
  uvLvlEl.className = `uv-badge ${uvInfo.bgStyle}`;
  
  document.getElementById('current-weather-icon').innerText = weather.icon;
  document.getElementById('current-temp').innerText = `${weather.temp}°C`;
  document.getElementById('timeline-stage-badge').innerText = weather.stage;
  
  // Fill danger bar index: scale 0 to 11 (WHO standard max is 11)
  const dangerBarFillPercent = Math.min((weather.uv / 11) * 100, 100);
  const fillBar = document.getElementById('uv-danger-bar-fill');
  fillBar.style.width = `${dangerBarFillPercent}%`;
  
  // Change fill bar color depending on risk
  fillBar.style.backgroundColor = `var(--color-${uvInfo.class})`;
  
  // Update Tiger Accessories and description text
  updateTigerCharacter(weather.uv);
  
  // 2. Dynamically Scale recommended sunscreen interval with UV
  // Base intervals: oily: 180m, dry: 150m, sensitive: 120m
  let baseInterval = 180;
  if (currentUser && currentUser.skinType) {
    if (currentUser.skinType === 'dry') baseInterval = 150;
    else if (currentUser.skinType === 'sensitive') baseInterval = 120;
  }
  
  let scaleFactor = 1.0;
  if (weather.uv >= 8) scaleFactor = 0.5; // High stress reduces interval by half
  else if (weather.uv >= 6) scaleFactor = 0.7;
  else if (weather.uv >= 3) scaleFactor = 0.85;
  
  const recommendedMinutes = Math.round(baseInterval * scaleFactor);
  const recHours = Math.floor(recommendedMinutes / 60);
  const recMins = recommendedMinutes % 60;
  document.getElementById('recommended-interval-text').innerText = 
    recHours > 0 ? `${recHours}시간 ${recMins}분` : `${recMins}분`;
  
  // 3. Count down Sunscreen timer using SIMULATED elapsed time
  if (isAutoTick && minutesElapsed > 0) {
    if (sunscreenTimerRemaining > 0) {
      // elapsed time is in minutes, convert to seconds for timer resolution
      const simulatedSecondsPassed = minutesElapsed * 60;
      sunscreenTimerRemaining = Math.max(sunscreenTimerRemaining - simulatedSecondsPassed, 0);
      
      // Trigger warning notification when hits 0
      if (sunscreenTimerRemaining === 0) {
        sendNotification(
          "🚨 선크림 재도포 경보!", 
          `자외선 수치(${weather.uv})와 학우님의 피부 타입 분석 결과, 선크림 차단막이 소실되었습니다. 뺨과 이마에 덧발라주세요!`, 
          'danger'
        );
      }
    }
    
    // 4. Hydration Hourly Reminder (triggers every 60 simulated minutes)
    const minutesSinceLastWaterReminder = simTime - lastWaterReminderSimTime;
    if (minutesSinceLastWaterReminder >= 60) {
      lastWaterReminderSimTime = simTime;
      sendNotification(
        "💧 수분 섭취 안내",
        `장시간 응원으로 땀 배출이 많습니다! 탈수를 막기 위해 물 한 컵(250ml)을 섭취해 주세요.`,
        'water'
      );
    }
  }
  
  updateTimerUI();
}

// Sunscreen circle & numeric display
function updateTimerUI() {
  const digits = document.getElementById('timer-digits');
  const timerCircle = document.getElementById('timer-progress');
  
  if (sunscreenTimerRemaining <= 0) {
    digits.innerText = "REAPPLY!";
    digits.style.color = "var(--color-veryhigh)";
    timerCircle.style.strokeDashoffset = "314.16"; // empty ring
    document.querySelector('.timer-label').innerText = "보호 차단막 만료";
    return;
  }
  
  digits.style.color = "var(--color-text-main)";
  document.querySelector('.timer-label').innerText = "자외선 차단막 유지중";
  
  const h = Math.floor(sunscreenTimerRemaining / 3600);
  const m = Math.floor((sunscreenTimerRemaining % 3600) / 60);
  const s = Math.floor(sunscreenTimerRemaining % 60);
  
  digits.innerText = `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  
  // Circle progress fill: stroke-dasharray is 314.16 (2 * PI * r=50)
  const totalTimerDurationSec = customIntervalMinutes * 60;
  const ratio = sunscreenTimerRemaining / totalTimerDurationSec;
  const strokeOffset = 314.16 - (314.16 * ratio);
  timerCircle.style.strokeDashoffset = strokeOffset;
}

// Start simulation playback loop
function startSimulation() {
  if (isPlaying) return;
  
  if (simTime >= SIM_END_MIN) {
    // Reset to morning if play is pressed at the end
    simTime = SIM_START_MIN;
    sunscreenTimerRemaining = customIntervalMinutes * 60;
    lastWaterReminderSimTime = SIM_START_MIN;
    showToast("⏱️ 시뮬레이션 리셋", "축제 시작 오전 9시로 타임라인이 재설정되었습니다.");
  }
  
  isPlaying = true;
  document.getElementById('btn-sim-play').innerText = "⏸️ 일시정지";
  lastRealTime = Date.now();
  
  simIntervalId = setInterval(() => {
    const now = Date.now();
    const realDeltaMs = now - lastRealTime;
    lastRealTime = now;
    
    // Speed multiplier from dropdown
    const speedMultiplier = parseInt(document.getElementById('select-sim-speed').value);
    
    // Calculate elapsed simulated minutes
    // speed = 60x means 1 real second = 60 simulated seconds = 1 simulated minute.
    // So 1 ms real time = 60 ms simulated time.
    const simDeltaMs = realDeltaMs * speedMultiplier;
    const simDeltaMinutes = simDeltaMs / 1000 / 60;
    
    simTime += simDeltaMinutes;
    updateSimulationData(true, simDeltaMinutes);
  }, 200);
}

function pauseSimulation() {
  if (!isPlaying) return;
  isPlaying = false;
  document.getElementById('btn-sim-play').innerText = "▶️ 재생";
  clearInterval(simIntervalId);
}

// Timeline bindings
document.getElementById('sim-time-slider').addEventListener('input', (e) => {
  pauseSimulation();
  simTime = parseInt(e.target.value);
  updateSimulationData(false);
});

document.getElementById('btn-sim-play').addEventListener('click', () => {
  initAudio(); // Initialize audio context on first click
  if (isPlaying) {
    pauseSimulation();
  } else {
    startSimulation();
  }
});

// --- 12. LOGGING ACTIONS (Sunscreen, Water) ---
function addHistoryLog(type, text) {
  const logContainer = document.getElementById('activity-log');
  const emptyEl = logContainer.querySelector('.log-empty');
  if (emptyEl) emptyEl.remove();
  
  const formattedSimTime = formatMinutesToTimeStr(simTime);
  const logItem = document.createElement('div');
  logItem.className = `log-item ${type === 'water' ? 'log-water' : 'log-sun'}`;
  logItem.innerHTML = `
    <span class="text">${text}</span>
    <span class="time">${formattedSimTime}</span>
  `;
  
  logContainer.insertBefore(logItem, logContainer.firstChild);
}

// Sunscreen Apply Button Trigger
document.getElementById('btn-apply-suncream').addEventListener('click', () => {
  initAudio();
  // Reset Timer to Custom interval setting
  sunscreenTimerRemaining = customIntervalMinutes * 60;
  updateTimerUI();
  
  addHistoryLog('sunscreen', "🧴 선크림을 전면 덧발랐습니다.");
  showToast("🧴 쉴드 활성화", `자외선 차단 필터가 ${customIntervalMinutes}분 동안 꼼꼼하게 재설정되었습니다.`);
  
  // Close potential browser or in-app modals warning sunscreen
  const toastWarnings = document.querySelectorAll('.toast-danger');
  toastWarnings.forEach(toast => {
    toast.style.opacity = '0';
    setTimeout(() => toast.remove(), 300);
  });
});

// Water drink trigger
document.getElementById('btn-drink-water').addEventListener('click', () => {
  initAudio();
  waterConsumedMl = Math.min(waterConsumedMl + 250, 3000);
  
  // Update water visual glass
  const waterPercent = Math.min((waterConsumedMl / 2000) * 100, 100);
  document.getElementById('water-fill').style.height = `${waterPercent}%`;
  document.getElementById('hydration-percentage').innerText = `${Math.round(waterPercent)}%`;
  document.getElementById('current-water-val').innerText = waterConsumedMl;
  
  addHistoryLog('water', "💧 시원한 생수 한 컵(250ml)을 섭취했습니다.");
  showToast("💧 수분 보충", "체내 수분이 채워져 땀 배출과 체온 조절 능력이 상승합니다.");
  
  // Remove water notifications
  const waterWarnings = document.querySelectorAll('.toast-water');
  waterWarnings.forEach(toast => {
    toast.style.opacity = '0';
    setTimeout(() => toast.remove(), 300);
  });
});

// Water Reset Trigger
document.getElementById('btn-reset-water').addEventListener('click', () => {
  waterConsumedMl = 0;
  document.getElementById('water-fill').style.height = '0%';
  document.getElementById('hydration-percentage').innerText = '0%';
  document.getElementById('current-water-val').innerText = '0';
  addHistoryLog('water', "♻️ 수분 기록을 초기화했습니다.");
});

// Sunscreen Interval slider setting
const customIntervalSlider = document.getElementById('custom-interval');
customIntervalSlider.addEventListener('input', (e) => {
  customIntervalMinutes = parseInt(e.target.value);
  document.getElementById('custom-interval-val').innerText = `${customIntervalMinutes}분`;
  
  // Adjust remaining time proportionally or just set it
  // Let's cap remaining time to new duration if it exceeds it
  const maxSec = customIntervalMinutes * 60;
  if (sunscreenTimerRemaining > maxSec) {
    sunscreenTimerRemaining = maxSec;
  }
  updateTimerUI();
});

// --- 13. DASHBOARD INITIATION ---
function initDashboard() {
  if (!currentUser) return;
  
  // User profiles
  document.getElementById('user-display-name').innerText = `${currentUser.name} 학우님`;
  
  let skinTypeName = '지성 피부';
  if (currentUser.skinType === 'dry') {
    skinTypeName = '건성 피부';
    customIntervalMinutes = 150;
  } else if (currentUser.skinType === 'sensitive') {
    skinTypeName = '민감성 피부';
    customIntervalMinutes = 120;
  } else {
    customIntervalMinutes = 180;
  }
  
  document.getElementById('user-display-skin').innerText = skinTypeName;
  document.getElementById('custom-interval').value = customIntervalMinutes;
  document.getElementById('custom-interval-val').innerText = `${customIntervalMinutes}분`;
  
  // Reset state variables
  simTime = SIM_START_MIN;
  isPlaying = false;
  if (simIntervalId) clearInterval(simIntervalId);
  
  // Reset sunscreen timer
  sunscreenTimerRemaining = customIntervalMinutes * 60;
  waterConsumedMl = 0;
  lastWaterReminderSimTime = SIM_START_MIN;
  
  // Update water components
  document.getElementById('water-fill').style.height = '0%';
  document.getElementById('hydration-percentage').innerText = '0%';
  document.getElementById('current-water-val').innerText = '0';
  
  // Reset history
  const logContainer = document.getElementById('activity-log');
  logContainer.innerHTML = '<div class="log-empty">기록된 행동이 없습니다.</div>';
  
  // Build hourly forecasts
  buildHourlyTimelineUI();
  updateSimulationData(false);
  
  // Show notification permission dialog
  if ("Notification" in window && Notification.permission === "default") {
    setTimeout(() => {
      document.getElementById('modal-notif').style.display = 'flex';
    }, 2000);
  }
}

// Notification buttons triggers
document.getElementById('btn-allow-notif').addEventListener('click', requestNotificationPermission);
document.getElementById('btn-close-notif').addEventListener('click', () => {
  document.getElementById('modal-notif').style.display = 'none';
  showToast("ℹ️ 화면 알림 모드", "앱 화면 내 팝업으로 알림을 확인합니다.");
});

// Audio Activation Banner triggers
document.getElementById('btn-enable-audio').addEventListener('click', () => {
  initAudio();
});

// Auto initialize audio on body click to satisfy security constraints
document.body.addEventListener('click', () => {
  initAudio();
}, { once: true });

// --- 14. ROUTING AUTO-BOOTSTRAP ---
window.addEventListener('DOMContentLoaded', () => {
  checkAudioAutoplay();
  
  currentUser = getActiveUser();
  if (currentUser) {
    if (!currentUser.skinType) {
      showScreen('skinSetup');
    } else {
      showScreen('dashboard');
    }
  } else {
    showScreen('login');
  }
});
