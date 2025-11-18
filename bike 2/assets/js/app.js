// 应用状态
const state = {
    isLoggedIn: false,
    isTracking: false,
    rideData: { time: 0, distance: 0, speed: 0, calories: 0 },
    rideHistory: { speed: [], distance: [], time: [] },
    maxHistory: 30,
    lastUpdate: Date.now(),
    dataCache: {},
    timer: null,
    maps: { record: null, location: null },
    userLocation: null,
    authToken: null,
    bikeLocked: true,
    batteryLevel: 85,
    apiLoaded: false,
    mapInitAttempts: 0,
    userData: { name: 'Alex Johnson', age: '24', gender: '男', height: '175cm', weight: '68kg' },
    charts: { ride: null },
    autoPauseEnabled: true,
    autoPauseThreshold: 5,
    autoPauseCounter: 0,
    isAutoPaused: false,
    quickFilter: null,
    sosCountdown: 0,
    sosTimer: null,
    tourIndex: 0,
    facilities: [],
    currentFilter: 'all',
    facilityMarkers: [],
    rideGoal: { target: 120, weeklyDistance: 48.6, sessionDistance: 0, streak: 3 },
    missions: [
        { id: 1, title: '晨间启动', description: '7:30前完成至少3公里热身。', reward: 40, done: false },
        { id: 2, title: '节奏冲刺', description: '在单次骑行中保持 20km/h 以上速度 10 分钟。', reward: 60, done: false },
        { id: 3, title: '绿色通勤', description: '今日用骑行替代一次短途驾车，节省 1kg 碳排。', reward: 50, done: true }
    ],
    missionXp: 0,
    weatherForecast: null,
    insightIndex: 0,
    syncStatus: 'synced',
    syncLocked: false,
    syncTimer: null,
    lastSyncTime: 0,
    performanceMetrics: {
        avgSpeed: 0,
        maxSpeed: 0,
        totalTime: 0,
        totalDistance: 0
    }
};

const FACILITY_TYPES = {
    restaurant: {
        name: '餐厅',
        icon: 'utensils',
        iconClass: 'fas fa-utensils',
        color: '#FF6B6B',
        poiType: '050000',
        keyword: ''
    },
    store: {
        name: '商店',
        icon: 'shopping-cart',
        iconClass: 'fas fa-shopping-bag',
        color: '#4ECDC4',
        poiType: '060000',
        keyword: ''
    },
    repair: {
        name: '维修点',
        icon: 'wrench',
        iconClass: 'fas fa-tools',
        color: '#45B7D1',
        poiType: '090000',
        keyword: '电动车维修,电动自行车维修'
    },
    charging: {
        name: '充电区',
        icon: 'bolt',
        iconClass: 'fas fa-bolt',
        color: '#96CEB4',
        poiType: '110100',
        keyword: '充电站'
    }
};

const TOUR_STORAGE_KEY = 'bikemate-tour-seen';
const TOUR_STEPS = [
    {
        title: '欢迎来到BikeMate',
        body: '实时骑行数据和地图追踪会在此处呈现，点击底部导航探索各个页面。'
    },
    {
        title: '附近设施更聪明',
        body: '使用快速筛选即可定位最近、收藏或正在营业的设施，并在地图上查看路线。'
    },
    {
        title: '安全功能',
        body: '骑行过程中可在右下角触发SOS分享，并依靠自动暂停确保数据准确。'
    }
];

const DISTANCE_INCREMENT = 0.3 / 60;

state.weatherForecast = null;

const uiRefs = {};

function getUI(id) {
    if (!id) return null;
    const cached = uiRefs[id];
    if (cached && cached.isConnected) {
        return cached;
    }
    const element = document.getElementById(id);
    if (element) {
        uiRefs[id] = element;
    }
    return element;
}

function clampBatteryLevel(value) {
    const numeric = Number(value);
    const safeValue = Number.isFinite(numeric) ? numeric : 0;
    return Math.round(Math.max(0, Math.min(100, safeValue)));
}

function refreshUIRefs() {
    [
        'notification', 'time-value', 'speed-value', 'distance-value', 'calories-value',
        'avg-speed', 'max-speed', 'pace', 'sync-status',
        'time-trend', 'speed-trend', 'distance-trend', 'calories-trend',
        'goal-target-text', 'goal-progress-text', 'goal-progress-km-text', 'goal-complete-text', 
        'goal-remaining-text', 'goal-average-text', 'goal-streak-text', 'goal-slider', 
        'goal-slider-display', 'goal-motivation-text', 'goal-celebration', 'goal-milestones',
        'mission-list', 'mission-xp', 'insight-weather', 'insight-tip', 'insight-air', 
        'insight-time', 'insight-wind', 'insight-recommendation', 'current-time', 
        'badge-live', 'badge-paused', 'badge-autopause', 'sos-button', 'facility-list',
        'perf-fps', 'perf-frame', 'low-motion-toggle', 'perf-panel', 'insight-aqi', 'insight-aqi-meta', 'weather-updated', 'forecast-grid', 'weather-card'
    ].forEach(id => getUI(id));
}

let goalUiFrame = null;
let goalProgressAnim = null;
let metricsFrame = null;
let facilityFilterTimer = null;
let mapLoadRequested = false;
let apiLoadTimeout = null;

// 滑块优化相关变量
let sliderUpdateFrame = null;
let sliderCommitTimer = null;
let sliderIsActive = false;
let sliderPreviewValue = null;
let sliderThrottleTimer = null;
const SLIDER_THROTTLE_MS = 16;  // ~60fps
const SLIDER_COMMIT_DEBOUNCE_MS = 300;

window.state = state;

let notificationTimer = null;
const ambientIntervals = { clock: null, battery: null, location: null };
let isDocumentHidden = typeof document !== 'undefined' ? document.hidden : false;
let facilityFetchController = null;

let perfStats = {
    lastTime: null,
    frameCount: 0,
    fps: 0,
    avgFrameMs: 0,
    frameWindow: [],
    rafId: null,
    enabled: true
};

function scheduleApiTimeoutCheck() {
    if (apiLoadTimeout || !mapLoadRequested) return;
    apiLoadTimeout = setTimeout(() => {
        if (!state.apiLoaded && mapLoadRequested) {
            updateApiStatus('error', 'API加载超时，请点击"强制加载地图"按钮', 'error');
        }
        apiLoadTimeout = null;
    }, 10000);
}

function requestMapForPage(targetPage) {
    const initPageMap = () => {
        if (targetPage === 'record' && state.apiLoaded && !state.maps.record) {
            setTimeout(() => initRecordMap(), 100);
        } else if (targetPage === 'location' && state.apiLoaded && !state.maps.location) {
            setTimeout(() => initLocationMap(), 100);
        }
    };

    if (state.apiLoaded) {
        initPageMap();
        return;
    }

    if (typeof loadAmapApi !== 'function') {
        console.warn('地图加载器不可用');
        return;
    }

    mapLoadRequested = true;
    updateApiStatus('info', '正在加载地图API...', 'info');
    scheduleApiTimeoutCheck();

    loadAmapApi()
        .then(() => {
            state.apiLoaded = true;
            initPageMap();
        })
        .catch((err) => {
            console.error('高德地图API加载失败', err);
            updateApiStatus('error', '地图API加载失败，请重试', 'error');
        });
}

function formatTime(seconds) {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

function showNotification(message, type = 'success') {
    const notification = getUI('notification');
    if (!notification) return;
    notification.textContent = message;
    notification.classList.remove('success', 'info', 'error', 'warning', 'show');
    notification.classList.add(type);
    requestAnimationFrame(() => notification.classList.add('show'));
    if (notificationTimer) {
        clearTimeout(notificationTimer);
    }
    notificationTimer = setTimeout(() => {
        notification.classList.remove('show');
    }, 3200);
}

function updateLowMotionClass(enabled) {
    if (typeof document === 'undefined') return;
    document.body.classList.toggle('low-motion', !!enabled);
}

function toggleLowMotion(enabled) {
    const value = typeof enabled === 'boolean' ? enabled : !document.body.classList.contains('low-motion');
    updateLowMotionClass(value);
    try {
        window.localStorage.setItem('bikemate-low-motion', value ? '1' : '0');
    } catch (e) {}
}

function initLowMotionFromSettings() {
    try {
        const stored = window.localStorage.getItem('bikemate-low-motion');
        if (stored === '1') {
            updateLowMotionClass(true);
            const toggle = document.getElementById('low-motion-toggle');
            if (toggle) toggle.checked = true;
            return;
        }
    } catch (e) {}

    if (window.matchMedia) {
        const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
        if (mq.matches) {
            updateLowMotionClass(true);
            const toggle = document.getElementById('low-motion-toggle');
            if (toggle) toggle.checked = true;
        }
    }
}

function togglePerfPanel(forceVisible) {
    const panel = document.getElementById('perf-panel');
    if (!panel) return;
    const currentlyVisible = panel.classList.contains('visible');
    const next = typeof forceVisible === 'boolean' ? forceVisible : !currentlyVisible;
    panel.classList.toggle('visible', next);
    panel.classList.toggle('hidden', !next);
}

function startPerfMonitor() {
    const fpsEl = document.getElementById('perf-fps');
    const frameEl = document.getElementById('perf-frame');
    if (!fpsEl || !frameEl) return;

    perfStats.lastTime = performance.now();
    perfStats.frameCount = 0;
    perfStats.frameWindow = [];
    perfStats.enabled = true;

    const loop = (now) => {
        if (!perfStats.enabled) return;
        const dt = now - perfStats.lastTime;
        perfStats.lastTime = now;
        perfStats.frameCount += 1;
        if (dt > 0) perfStats.frameWindow.push(dt);
        if (perfStats.frameWindow.length > 60) perfStats.frameWindow.shift();

        const n = perfStats.frameWindow.length;
        if (n > 0) {
            const sum = perfStats.frameWindow.reduce((a, b) => a + b, 0);
            perfStats.avgFrameMs = sum / n;
            perfStats.fps = Math.round(1000 / perfStats.avgFrameMs);
            fpsEl.textContent = `${perfStats.fps}`;
            frameEl.textContent = `${perfStats.avgFrameMs.toFixed(1)} ms`;
        }

        perfStats.rafId = requestAnimationFrame(loop);
    };

    if (perfStats.rafId) cancelAnimationFrame(perfStats.rafId);
    perfStats.rafId = requestAnimationFrame(loop);
}

function updateTrackingBadges() {
    const liveBadge = getUI('badge-live');
    const pausedBadge = getUI('badge-paused');
    const autopauseBadge = getUI('badge-autopause');
    if (liveBadge) {
        liveBadge.classList.toggle('hidden', !state.isTracking || state.isAutoPaused);
    }
    if (pausedBadge) {
        pausedBadge.classList.toggle('hidden', state.isTracking);
    }
    if (autopauseBadge) {
        autopauseBadge.classList.toggle('hidden', !state.isAutoPaused);
    }
}

function updateSOSButton() {
    const sosButton = getUI('sos-button');
    if (!sosButton) return;
    sosButton.classList.toggle('hidden', !state.isLoggedIn || !state.isTracking);
    const badge = sosButton.querySelector('.sos-badge');
    if (badge) {
        badge.textContent = state.sosCountdown ? `${state.sosCountdown}秒` : '3秒';
    }
}

function getGoalProgressKm() {
    return Number((state.rideGoal.weeklyDistance + state.rideGoal.sessionDistance).toFixed(2));
}

// Enhanced goal UI update with animations and visual feedback
function updateGoalUI() {
    if (!state.rideGoal || isDocumentHidden) return;
    
    const snapshot = {
        target: state.rideGoal.target,
        completed: getGoalProgressKm(),
        streak: state.rideGoal.streak
    };
    
    snapshot.remaining = Math.max(snapshot.target - snapshot.completed, 0);
    snapshot.percent = snapshot.target > 0 ? Math.min(100, Math.round((snapshot.completed / snapshot.target) * 100)) : 0;
    snapshot.dailyAverage = Number((snapshot.completed / 7).toFixed(1));
    
    if (goalUiFrame) {
        cancelAnimationFrame(goalUiFrame);
    }
    
    goalUiFrame = requestAnimationFrame(() => {
        goalUiFrame = null;
        applyGoalSnapshot(snapshot);
        startGoalProgressAnimation(snapshot.percent, snapshot.completed);
        updateGoalMilestones(snapshot.percent);
        updateMotivationalMessage(snapshot.percent, snapshot.remaining);
    });
}

// Smooth animation for goal progress ring and percentage
function startGoalProgressAnimation(targetPercent, completedKm) {
    const progressCircle = document.getElementById('goal-progress-circle');
    const percentEl = getUI('goal-progress-text');
    const progressKmEl = getUI('goal-progress-km-text');
    if (!progressCircle || !percentEl) return;

    const radius = 70;
    const circumference = 2 * Math.PI * radius;

    const now = performance.now();
    const duration = 500; // ms

    const parsedTextPercent = parseFloat(percentEl.textContent);
    const startPercentRaw = goalProgressAnim && typeof goalProgressAnim.currentPercent === 'number'
        ? goalProgressAnim.currentPercent
        : (isNaN(parsedTextPercent) ? 0 : parsedTextPercent);
    const clampedStart = isFinite(startPercentRaw) ? Math.max(0, Math.min(100, startPercentRaw)) : 0;

    goalProgressAnim = {
        startTime: now,
        endTime: now + duration,
        startPercent: clampedStart,
        targetPercent,
        completedKm,
        currentPercent: clampedStart,
        frameId: goalProgressAnim?.frameId || null
    };

    if (goalProgressAnim.frameId) {
        cancelAnimationFrame(goalProgressAnim.frameId);
    }

    const easeOutCubic = t => 1 - Math.pow(1 - t, 3);

    const step = (time) => {
        if (!goalProgressAnim) return;
        const { startTime, endTime, startPercent, targetPercent } = goalProgressAnim;
        const progress = Math.min(1, Math.max(0, (time - startTime) / (endTime - startTime)));
        const eased = easeOutCubic(progress);
        const current = startPercent + (targetPercent - startPercent) * eased;
        goalProgressAnim.currentPercent = current;

        const offset = circumference - (current / 100) * circumference;
        progressCircle.style.strokeDashoffset = offset;
        percentEl.textContent = `${Math.round(current)}%`;
        if (progressKmEl && typeof goalProgressAnim.completedKm === 'number') {
            progressKmEl.textContent = `${goalProgressAnim.completedKm} km`;
        }

        if (progress < 1) {
            goalProgressAnim.frameId = requestAnimationFrame(step);
        } else {
            goalProgressAnim.currentPercent = targetPercent;
            goalProgressAnim.frameId = null;
        }
    };

    goalProgressAnim.frameId = requestAnimationFrame(step);
}

// Apply goal snapshot with enhanced visual feedback
function applyGoalSnapshot(snapshot) {
    // Update text elements
    const targetEl = getUI('goal-target-text');
    const progressEl = getUI('goal-progress-text');
    const progressKmEl = getUI('goal-progress-km-text');
    const completeEl = getUI('goal-complete-text');
    const remainingEl = getUI('goal-remaining-text');
    const averageEl = getUI('goal-average-text');
    const streakEl = getUI('goal-streak-text');
    const sliderDisplay = getUI('goal-slider-display');
    const slider = getUI('goal-slider');
    
    if (targetEl) targetEl.textContent = `本周目标 ${snapshot.target} km`;
    // percentage and ring are animated in startGoalProgressAnimation
    if (progressKmEl) progressKmEl.textContent = `${snapshot.completed} km`;
    if (completeEl) completeEl.textContent = `${snapshot.completed} km`;
    if (remainingEl) remainingEl.textContent = `${snapshot.remaining} km`;
    if (averageEl) averageEl.textContent = `${snapshot.dailyAverage} km`;
    if (sliderDisplay) sliderDisplay.textContent = `${snapshot.target} km`;
    
    // Update streak badge
    if (streakEl) {
        const streakNumber = streakEl.querySelector('.streak-number');
        const streakLabel = streakEl.querySelector('.streak-label');
        if (streakNumber) streakNumber.textContent = snapshot.streak;
        if (streakLabel) streakLabel.textContent = snapshot.streak === 1 ? '天连续' : '天连续';
    }
    
    // Animate progress ring (SVG circle)
    // Progress ring is driven by startGoalProgressAnimation
    
    // Update slider value
    if (slider && document.activeElement !== slider) {
        slider.value = snapshot.target;
    }
    
    // Trigger celebration if goal reached
    if (snapshot.percent >= 100 && snapshot.completed > 0) {
        triggerGoalCelebration();
    }
}

// Update milestone achievements
function updateGoalMilestones(percent) {
    const milestones = document.querySelectorAll('.milestone-item');
    milestones.forEach(milestone => {
        const milestoneValue = parseInt(milestone.getAttribute('data-milestone'), 10);
        if (percent >= milestoneValue) {
            milestone.classList.add('achieved');
        } else {
            milestone.classList.remove('achieved');
        }
    });
}

// Update motivational message based on progress
function updateMotivationalMessage(percent, remaining) {
    const motivationEl = getUI('goal-motivation-text');
    if (!motivationEl) return;
    
    let message = '';
    
    if (percent === 0) {
        message = '开始骑行，向着目标前进！🚴';
    } else if (percent < 25) {
        message = `良好的开端！还需 ${remaining} km，保持节奏！💪`;
    } else if (percent < 50) {
        message = `已完成 ${percent}%，继续加油！你做得很棒！⭐`;
    } else if (percent < 75) {
        message = `超过一半了！再努力 ${remaining} km 就能达成目标！🔥`;
    } else if (percent < 100) {
        message = `太棒了！只剩 ${remaining} km，胜利在望！🏆`;
    } else {
        message = `恭喜！你已完成本周目标！继续保持优秀表现！🎉`;
    }
    
    motivationEl.textContent = message;
}

// Trigger celebration animation
function triggerGoalCelebration() {
    const celebration = getUI('goal-celebration');
    if (!celebration) return;
    
    // Only trigger once per session
    if (celebration.classList.contains('active')) return;
    
    celebration.classList.add('active');
    
    // Create confetti particles
    for (let i = 0; i < 20; i++) {
        const particle = document.createElement('div');
        particle.className = 'confetti-particle';
        particle.style.cssText = `
            position: absolute;
            width: 8px;
            height: 8px;
            background: ${['#8B5CF6', '#06B6D4', '#10B981', '#F59E0B'][Math.floor(Math.random() * 4)]};
            border-radius: 50%;
            left: ${50 + (Math.random() - 0.5) * 40}%;
            top: ${50 + (Math.random() - 0.5) * 40}%;
            animation: confetti ${0.8 + Math.random() * 0.4}s ease-out forwards;
        `;
        celebration.appendChild(particle);
    }
    
    // Add confetti animation
    if (!document.getElementById('confetti-animation')) {
        const style = document.createElement('style');
        style.id = 'confetti-animation';
        style.textContent = `
            @keyframes confetti {
                0% { transform: translate(0, 0) scale(1); opacity: 1; }
                100% { 
                    transform: translate(${Math.random() * 200 - 100}px, ${Math.random() * 200 - 100}px) scale(0); 
                    opacity: 0; 
                }
            }
        `;
        document.head.appendChild(style);
    }
    
    // Clean up after animation
    setTimeout(() => {
        celebration.classList.remove('active');
        celebration.innerHTML = '';
    }, 2000);
    
    // Show success notification
    showNotification('🎉 恭喜！你已完成本周骑行目标！', 'success');
}

function finalizeGoalSession() {
    if (!state.rideGoal) return;
    if (state.rideGoal.sessionDistance > 0) {
        state.rideGoal.weeklyDistance = Number((state.rideGoal.weeklyDistance + state.rideGoal.sessionDistance).toFixed(2));
        state.rideGoal.sessionDistance = 0;
    }
    updateGoalUI();
}

function previewGoalTarget(value) {
    if (!state.rideGoal) return;
    
    // 节流处理：防止高频触发
    if (sliderThrottleTimer) return;
    
    sliderThrottleTimer = setTimeout(() => {
        sliderThrottleTimer = null;
    }, SLIDER_THROTTLE_MS);
    
    // 标记滑块激活状态
    sliderIsActive = true;
    sliderPreviewValue = Number(value);
    
    // 使用 requestAnimationFrame 优化渲染
    if (sliderUpdateFrame) {
        cancelAnimationFrame(sliderUpdateFrame);
    }
    
    sliderUpdateFrame = requestAnimationFrame(() => {
        sliderUpdateFrame = null;
        
        // 仅更新显示值，不触发完整UI重绘
        updateSliderDisplayOnly(sliderPreviewValue);
        
        // 清除旧的提交定时器，重新设置防抖
        if (sliderCommitTimer) {
            clearTimeout(sliderCommitTimer);
        }
        
        // 防抖：滑动停止后300ms才触发完整更新
        sliderCommitTimer = setTimeout(() => {
            if (sliderIsActive && sliderPreviewValue !== null) {
                commitSliderPreview(sliderPreviewValue);
            }
        }, SLIDER_COMMIT_DEBOUNCE_MS);
    });
}

// 仅更新滑块显示值（轻量DOM操作）
function updateSliderDisplayOnly(value) {
    const sliderDisplay = getUI('goal-slider-display');
    if (!sliderDisplay) return;
    
    // 直接更新文本，不触发动画
    sliderDisplay.textContent = `${value} km`;
}

function commitGoalTarget(value) {
    // 滑块释放时触发
    sliderIsActive = false;
    
    // 清除防抖定时器
    if (sliderCommitTimer) {
        clearTimeout(sliderCommitTimer);
        sliderCommitTimer = null;
    }
    
    // 立即提交当前值
    const targetValue = Number(value);
    commitSliderPreview(targetValue);
}

// 提交滑块预览值（实际更新state和完整UI）
function commitSliderPreview(value) {
    if (!state.rideGoal) return;
    
    const targetValue = Number(value);
    const oldValue = state.rideGoal.target;
    
    // 如果值没有变化，跳过
    if (oldValue === targetValue) return;
    
    // 更新state
    state.rideGoal.target = targetValue;
    
    // 使用 requestAnimationFrame 批量更新UI
    if (goalUiFrame) {
        cancelAnimationFrame(goalUiFrame);
    }
    
    goalUiFrame = requestAnimationFrame(() => {
        goalUiFrame = null;
        
        // 完整更新目标UI
        updateGoalUI();
        
        // 显示反馈
        showNotification(`✅ 本周目标已设置为 ${targetValue} km`, 'success');
        
        // 触觉反馈（移动设备）
        if (window.navigator && window.navigator.vibrate) {
            window.navigator.vibrate(50);
        }
        
        // 动画反馈
        triggerSliderCommitAnimation();
    });
}

// 滑块提交动画反馈
function triggerSliderCommitAnimation() {
    const sliderDisplay = getUI('goal-slider-display');
    if (!sliderDisplay) return;
    
    // 使用CSS动画代替JS动画
    sliderDisplay.classList.add('slider-commit-pulse');
    
    // 移除动画类
    setTimeout(() => {
        sliderDisplay.classList.remove('slider-commit-pulse');
    }, 300);
}

function renderMissions() {
    const list = getUI('mission-list');
    if (!list) return;
    state.missionXp = state.missions.filter(m => m.done).reduce((sum, mission) => sum + mission.reward, 0);
    const xpEl = getUI('mission-xp');
    if (xpEl) {
        xpEl.textContent = `${state.missionXp} XP`;
    }
    list.innerHTML = state.missions.map(mission => `
        <div class="mission-item ${mission.done ? 'completed' : ''}">
            <div class="mission-info">
                <div class="mission-title">${mission.title}</div>
                <div class="mission-desc">${mission.description}</div>
                <div class="mission-meta">奖励 ${mission.reward} XP</div>
            </div>
            <button class="mission-btn ${mission.done ? 'completed' : ''}" onclick="toggleMissionCompletion(${mission.id})">
                ${mission.done ? '已完成' : '完成'}
            </button>
        </div>
    `).join('');
}

function toggleMissionCompletion(id) {
    state.missions = state.missions.map(mission => mission.id === id ? { ...mission, done: !mission.done } : mission);
    renderMissions();
    const mission = state.missions.find(m => m.id === id);
    if (mission) {
        showNotification(mission.done ? `${mission.title} 完成，获得 ${mission.reward} XP` : `${mission.title} 已重置`, mission.done ? 'success' : 'info');
    }
}

function setWeatherPlaceholder(message = 'This function is still under development') {
    const placeholder = message || 'This function is still under development';
    ['insight-weather', 'insight-tip', 'insight-air', 'insight-air-meta', 'insight-time', 'insight-wind', 'insight-recommendation', 'insight-aqi', 'insight-aqi-meta', 'weather-updated']
        .forEach(id => {
            const el = getUI(id);
            if (el) el.textContent = placeholder;
        });
    const forecastGrid = getUI('forecast-grid');
    if (forecastGrid) {
        forecastGrid.innerHTML = `<div class="forecast-item"><div class="forecast-day">${placeholder}</div></div>`;
    }
}

function setWeatherLoading(isLoading) {
    const card = getUI('weather-card');
    if (card) card.classList.toggle('loading', !!isLoading);
    if (isLoading) {
        setWeatherPlaceholder('加载中...');
    }
}

function updateWeatherUI(weatherData) {
    // 只更新四宫格天气信息
    if (!weatherData) {
        setWeatherPlaceholder();
        return;
    }
    // 兼容 live 和 forecast 数据，优先用 forecast
    let city = '--', desc = '--', temp = '--', wind = '--';
    if (weatherData.casts && weatherData.casts.length) {
        city = weatherData.city || '--';
        const firstCast = weatherData.casts[0];
        desc = (firstCast.dayweather || '--') + ' / ' + (firstCast.nightweather || '--');
        temp = (firstCast.daytemp || '--') + '℃ ~ ' + (firstCast.nighttemp || '--') + '℃';
        wind = (firstCast.daywind ? firstCast.daywind + '风' : '') + (firstCast.daypower ? (' ' + firstCast.daypower + '级') : '');
    } else if (weatherData.live) {
        city = weatherData.city || '--';
        desc = weatherData.live.weather || '--';
        temp = weatherData.live.temperature ? weatherData.live.temperature + '℃' : '--';
        wind = (weatherData.live.winddirection ? weatherData.live.winddirection + '风' : '') + (weatherData.live.windpower ? (' ' + weatherData.live.windpower + '级') : '');
    }
    const cityEl = document.getElementById('weather-city');
    const descEl = document.getElementById('weather-desc');
    const tempEl = document.getElementById('weather-temp');
    const windEl = document.getElementById('weather-wind');
    if (cityEl) cityEl.textContent = city;
    if (descEl) descEl.textContent = desc;
    if (tempEl) tempEl.textContent = temp;
    if (windEl) windEl.textContent = wind.trim() || '--';
    // 未来天气预报和更新时间等原有逻辑保留
    const updatedEl = getUI('weather-updated');
    if (updatedEl) {
        const now = new Date();
        updatedEl.textContent = `更新于 ${now.toLocaleTimeString('zh-CN', { hour12: false })}`;
    }
    // forecast-grid 及7天预报已移除
}

function getAmapKey() {
    return window.__AMAP_KEY__ || 'ca544fecfb222fa00fb4219fbbebae1f';
}

function getWeatherIcon(desc = '') {
    const text = (desc || '').toLowerCase();
    if (text.includes('雷')) return '⛈️';
    if (text.includes('雨')) return '🌧️';
    if (text.includes('雪')) return '❄️';
    if (text.includes('云')) return '☁️';
    if (text.includes('阴')) return '☁️';
    if (text.includes('雾') || text.includes('霾')) return '🌫️';
    if (text.includes('晴')) return '☀️';
    return '🌤️';
}

async function fetchWeatherForecastFromAmap() {
    const key = getAmapKey();
    if (!key) {
        updateWeatherUI(null);
        return;
    }

    let locationParam = '';
    if (state.userLocation) {
        locationParam = `${state.userLocation.lng},${state.userLocation.lat}`;
    } else if (state.maps.location && state.maps.location.getCenter) {
        const center = state.maps.location.getCenter();
        if (center?.lng && center?.lat) {
            locationParam = `${center.lng},${center.lat}`;
        }
    }

    let cityCode = '';

    try {
        if (locationParam) {
            const regeoUrl = `https://restapi.amap.com/v3/geocode/regeo?location=${locationParam}&key=${key}`;
            const regeoRes = await fetch(regeoUrl);
            const regeoData = await regeoRes.json();
            cityCode = regeoData?.regeocode?.addressComponent?.adcode || '';
        }
    } catch (err) {
        console.warn('地理编码失败，改用IP定位', err);
    }

    const queryCity = cityCode || 'auto';
    try {
        const [liveRes, forecastRes] = await Promise.all([
            fetch(`https://restapi.amap.com/v3/weather/weatherInfo?key=${key}&extensions=base&city=${encodeURIComponent(queryCity)}`),
            fetch(`https://restapi.amap.com/v3/weather/weatherInfo?key=${key}&extensions=all&city=${encodeURIComponent(queryCity)}`)
        ]);

        const liveData = await liveRes.json().catch(() => null);
        const forecastData = await forecastRes.json().catch(() => null);

        const live = liveData?.status === '1' ? liveData?.lives?.[0] : null;
        const forecast = forecastData?.status === '1' ? forecastData?.forecasts?.[0] : null;

        if (!live && !forecast) {
            updateWeatherUI(null);
            return;
        }

        const normalized = {
            city: forecast?.city || live?.city || '',
            province: forecast?.province || live?.province || '',
            reportTime: live?.reporttime || forecast?.reporttime || '',
            casts: forecast?.casts || [],
            live,
            aqi: live?.aqi ? { aqi: live.aqi, category: '实时' } : null
        };
        state.weatherForecast = normalized;
        updateWeatherUI(normalized);
    } catch (err) {
        console.error('天气获取失败', err);
        updateWeatherUI(null);
    }
}

async function refreshWeatherForecast() {
    setWeatherLoading(true);
    await fetchWeatherForecastFromAmap();
    setWeatherLoading(false);
}

function updateApiStatus(status, message, type = '') {
    const statusEl = document.getElementById('api-status');
    if (!statusEl) return;
    statusEl.className = `api-status ${type}`.trim();
    statusEl.innerHTML = `<i class="fas fa-${status === 'success' ? 'check-circle' : status === 'error' ? 'exclamation-triangle' : 'spinner fa-spin'}"></i> ${message}`;
}

function updateBikeLockButton() {
    const badge = document.getElementById('bike-lock-status');
    const render = document.querySelector('.bike-render');
    if (!badge) return;
    badge.classList.toggle('unlocked', !state.bikeLocked);
    badge.innerHTML = state.bikeLocked ? '<i class="fas fa-lock"></i><span>已上锁</span>' : '<i class="fas fa-lock-open"></i><span>已解锁</span>' ;
    if (render) {
        render.classList.toggle('unlocked', !state.bikeLocked);
    }
}

function toggleBikeLock() {
    state.bikeLocked = !state.bikeLocked;
    updateBikeLockButton();
    showNotification(state.bikeLocked ? '车辆已上锁' : '车辆已解锁', state.bikeLocked ? 'info' : 'success');
}

function toggleDebugInfo() {
    const debugInfo = document.getElementById('map-debug-info');
    if (debugInfo) {
        debugInfo.style.display = debugInfo.style.display === 'none' ? 'block' : 'none';
    }
}

function updateDebugInfo() {
    const statusEl = document.getElementById('debug-status');
    const apiEl = document.getElementById('debug-api');
    const mapStatusEl = document.getElementById('map-status');
    if (statusEl) {
        statusEl.textContent = state.apiLoaded ? '状态: API已加载' : '状态: 等待API';
    }
    if (apiEl) {
        apiEl.textContent = `API: ${state.apiLoaded ? '加载完成' : '加载中...'}`;
    }
    if (mapStatusEl) {
        mapStatusEl.textContent = state.maps.record ? '地图状态: 已初始化' : '地图状态: 等待初始化';
    }
}

window.performanceMonitor = {
    metrics: {},
    start(label) {
        this.metrics[label] = { start: performance.now(), end: null };
    },
    end(label) {
        const metric = this.metrics[label];
        if (metric && metric.start) {
            metric.end = performance.now();
        }
    },
    get(label) {
        const metric = this.metrics[label];
        return metric && metric.end ? metric.end - metric.start : null;
    },
    report() {
        const summary = Object.entries(this.metrics).reduce((acc, [label, metric]) => {
            if (metric && metric.start && metric.end) {
                acc[label] = `${(metric.end - metric.start).toFixed(2)}ms`;
            }
            return acc;
        }, {});
        if (Object.keys(summary).length === 0) {
            return;
        }
        console.table(summary);
    }
};

function forceLoadMap() {
    if (state.maps.record) {
        state.maps.record.destroy();
        state.maps.record = null;
    }
    updateApiStatus('info', '正在重新加载地图...', 'info');
    requestMapForPage('record');
}

function navigateTo(pageId) {
    if (!state.isLoggedIn && pageId !== 'login-page') {
        showNotification('请先登录以访问此页面', 'warning');
        pageId = 'login-page';
    }
    document.querySelectorAll('.page').forEach(page => {
        page.classList.toggle('active', page.id === pageId);
    });
    document.querySelectorAll('.nav-item').forEach(item => {
        const match = item.getAttribute('onclick');
        if (!match) return;
        const target = match.match(/'([^']+)'/);
        if (!target) return;
        item.classList.toggle('active', target[1] === pageId);
    });
    if (pageId === 'record-page') {
        requestMapForPage('record');
        initChart();
    } else if (pageId === 'location-page') {
        requestMapForPage('location');
    }
}

function updateCurrentTime() {
    const timeEl = getUI('current-time');
    if (!timeEl) return;
    const now = new Date();
    timeEl.textContent = now.toLocaleTimeString('zh-CN', { hour12: false });
}

function startAmbientUpdates() {
    stopAmbientUpdates();
    updateCurrentTime();
    updateBattery();
    updateLocationTime();
    ambientIntervals.clock = setInterval(updateCurrentTime, 1000);
    ambientIntervals.battery = setInterval(() => {
        state.batteryLevel = clampBatteryLevel(state.batteryLevel + (Math.random() - 0.5));
        updateBattery();
    }, 15000);
    ambientIntervals.location = setInterval(updateLocationTime, 20000);
}

function stopAmbientUpdates() {
    Object.keys(ambientIntervals).forEach(key => {
        if (ambientIntervals[key]) {
            clearInterval(ambientIntervals[key]);
            ambientIntervals[key] = null;
        }
    });
}

function handleVisibilityChange() {
    isDocumentHidden = document.hidden;
    if (isDocumentHidden) {
        stopAmbientUpdates();
        if (goalUiFrame) {
            cancelAnimationFrame(goalUiFrame);
            goalUiFrame = null;
        }
        if (metricsFrame) {
            cancelAnimationFrame(metricsFrame);
            metricsFrame = null;
        }
    } else {
        startAmbientUpdates();
        updateGoalUI();
        updateRideMetrics();
    }
}

function handleLogin() {
    const accountInput = document.getElementById('account');
    const passwordInput = document.getElementById('password');
    if (!accountInput || !passwordInput) return;
    const email = accountInput.value.trim();
    const password = passwordInput.value.trim();
    // 测试版本：不校验邮箱/密码有效性，直接允许进入
    state.isLoggedIn = true;
    state.authToken = 'test-token';
    localStorage.setItem('bikemate-token', state.authToken);
    showNotification('已登录（测试模式，无需验证）');
    navigateTo('record-page');
    updateTrackingBadges();
    updateSOSButton();
    updateBikeLockButton();
    setTimeout(maybeStartTour, 600);
}

function handleLogout() {
    state.isLoggedIn = false;
    state.authToken = null;
    localStorage.removeItem('bikemate-token');
    if (state.maps.record) {
        state.maps.record.destroy();
        state.maps.record = null;
    }
    if (state.maps.location) {
        state.maps.location.destroy();
        state.maps.location = null;
    }
    state.quickFilter = null;
    state.isTracking = false;
    state.isAutoPaused = false;
    if (state.timer) {
        clearInterval(state.timer);
        state.timer = null;
    }
    if (state.sosTimer) {
        clearInterval(state.sosTimer);
        state.sosTimer = null;
    }
    state.sosCountdown = 0;
    finalizeGoalSession();
    updateTrackingBadges();
    updateSOSButton();
    showNotification('已退出登录');
    navigateTo('login-page');
}


function toggleTracking() {
    const btn = document.getElementById('tracking-btn');
    const icon = document.getElementById('tracking-icon');
    const text = document.getElementById('tracking-text');

    if (!btn || !icon || !text) return;

    if (!state.isTracking) {
        state.isTracking = true;
        state.rideData = { time: 0, distance: 0, speed: 0, calories: 0 };
        if (state.rideGoal) {
            state.rideGoal.sessionDistance = 0;
            updateGoalUI();
        }
        
        // 重置同步状态
        state.syncLocked = false;
        state.lastSyncTime = 0;
        if (state.syncTimer) {
            clearTimeout(state.syncTimer);
            state.syncTimer = null;
        }
        setSyncStatusSafe('synced');
        
        btn.className = 'btn btn-danger';
        icon.className = 'fas fa-stop';
        text.textContent = '停止追踪';
        showNotification('追踪已开始');
        state.isAutoPaused = false;
        state.autoPauseCounter = 0;
        updateTrackingBadges();
        updateSOSButton();
        state.timer = setInterval(() => {
            const newSpeed = Number((12 + Math.random() * 12).toFixed(1));
            state.rideData.speed = newSpeed;

            if (state.autoPauseEnabled) {
                if (newSpeed < 2.5) {
                    state.autoPauseCounter++;
                    if (!state.isAutoPaused && state.autoPauseCounter >= state.autoPauseThreshold) {
                        state.isAutoPaused = true;
                        showNotification('检测到停留，追踪已自动暂停', 'info');
                        updateTrackingBadges();
                    }
                } else {
                    state.autoPauseCounter = 0;
                    if (state.isAutoPaused) {
                        state.isAutoPaused = false;
                        showNotification('骑行恢复，追踪继续', 'success');
                        updateTrackingBadges();
                    }
                }
            }

            if (state.isAutoPaused) {
                updateRideMetrics();
                return;
            }

            state.rideData.time++;
            state.rideData.distance = Number((state.rideData.time * DISTANCE_INCREMENT).toFixed(1));
            state.rideData.calories = Math.round(state.rideData.distance * 22);
            if (state.rideGoal) {
                state.rideGoal.sessionDistance = Number((state.rideGoal.sessionDistance + DISTANCE_INCREMENT).toFixed(2));
                updateGoalUI();
            }
            updateRideMetrics();
        }, 1000);
    } else {
        state.isTracking = false;
        btn.className = 'btn btn-primary';
        icon.className = 'fas fa-play';
        text.textContent = '开始骑行';
        showNotification('追踪已停止');
        if (state.timer) {
            clearInterval(state.timer);
            state.timer = null;
        }
        if (state.sosTimer) {
            clearInterval(state.sosTimer);
            state.sosTimer = null;
            state.sosCountdown = 0;
        }
        
        // 清理同步状态
        state.syncLocked = false;
        if (state.syncTimer) {
            clearTimeout(state.syncTimer);
            state.syncTimer = null;
        }
        setSyncStatusSafe('synced');
        
        state.isAutoPaused = false;
        state.autoPauseCounter = 0;
        finalizeGoalSession();
        updateTrackingBadges();
        updateSOSButton();
    }
}

// 增强的实时数据更新机制（带防抖和状态锁定）
function updateRideMetrics() {
    if (metricsFrame || isDocumentHidden) return;
    
    const now = Date.now();
    const timeDiff = (now - state.lastUpdate) / 1000;
    state.lastUpdate = now;
    
    metricsFrame = requestAnimationFrame(() => {
        metricsFrame = null;
        
        try {
            const { time, distance, speed, calories } = state.rideData;
            
            // 仅在首次更新或数据有显著变化时触发同步状态
            const shouldShowSyncing = shouldTriggerSyncStatus();
            if (shouldShowSyncing) {
                triggerSyncStatusUpdate();
            }
            
            // 记录历史数据（用于趋势计算）
            updateDataHistory('speed', speed);
            updateDataHistory('distance', distance);
            updateDataHistory('time', time);
            
            // 计算性能指标
            updatePerformanceMetrics();
            
            // 批量更新UI元素
            const updates = [
                { id: 'time-value', value: formatTime(time), animate: false },
                { id: 'speed-value', value: speed.toFixed(1), animate: true },
                { id: 'distance-value', value: distance.toFixed(1), animate: true },
                { id: 'calories-value', value: Math.round(calories), animate: true }
            ];
            
            batchUpdateUI(updates);
            
            // 更新趋势指示器
            updateTrendIndicators();
            
            // 更新数据摘要
            updateDataSummary();
            
        } catch (error) {
            console.error('更新指标失败:', error);
            setSyncStatusSafe('error');
        }
    });
}

// 批量更新UI（性能优化）
function batchUpdateUI(updates) {
    updates.forEach(({ id, value, animate }) => {
        const element = getUI(id);
        if (!element) return;
        
        const oldValue = element.textContent;
        if (oldValue === value.toString()) return;
        
        if (animate && !document.body.classList.contains('low-motion')) {
            element.style.transition = 'transform 0.3s ease, color 0.3s ease';
            element.style.transform = 'scale(1.1)';
            element.style.color = '#60A5FA';
            
            setTimeout(() => {
                element.textContent = value;
                element.style.transform = 'scale(1)';
                element.style.color = '';
            }, 150);
        } else {
            element.textContent = value;
        }
    });
}

// 更新数据历史
function updateDataHistory(key, value) {
    if (!state.rideHistory[key]) {
        state.rideHistory[key] = [];
    }
    
    state.rideHistory[key].push(value);
    
    if (state.rideHistory[key].length > state.maxHistory) {
        state.rideHistory[key].shift();
    }
}

// 计算趋势
function calculateTrend(key) {
    const history = state.rideHistory[key];
    if (!history || history.length < 2) return 'neutral';
    
    const recent = history.slice(-5);
    const avg = recent.reduce((a, b) => a + b, 0) / recent.length;
    const latest = recent[recent.length - 1];
    
    const diff = latest - avg;
    const threshold = avg * 0.05;
    
    if (diff > threshold) return 'up';
    if (diff < -threshold) return 'down';
    return 'neutral';
}

// 更新趋势指示器
function updateTrendIndicators() {
    const trends = {
        speed: calculateTrend('speed'),
        distance: calculateTrend('distance')
    };
    
    // 更新速度趋势
    const speedTrend = getUI('speed-trend');
    if (speedTrend) {
        const history = state.rideHistory.speed || [];
        const change = history.length >= 2 
            ? (history[history.length - 1] - history[history.length - 2]).toFixed(1)
            : 0;
        
        speedTrend.className = 'metric-trend ' + trends.speed;
        const icon = trends.speed === 'up' ? 'fa-arrow-up' : trends.speed === 'down' ? 'fa-arrow-down' : 'fa-minus';
        speedTrend.innerHTML = `<i class="fas ${icon}"></i> <span>${change > 0 ? '+' : ''}${change}</span>`;
    }
    
    // 更新距离趋势
    const distanceTrend = getUI('distance-trend');
    if (distanceTrend) {
        const history = state.rideHistory.distance || [];
        const change = history.length >= 2 
            ? (history[history.length - 1] - history[history.length - 2]).toFixed(2)
            : 0;
        
        distanceTrend.className = 'metric-trend up';
        distanceTrend.innerHTML = `<i class="fas fa-plus"></i> <span>+${change}</span>`;
    }
    
    // 更新卡路里趋势
    const caloriesTrend = getUI('calories-trend');
    if (caloriesTrend) {
        const calories = Math.round(state.rideData.calories);
        const lastCalories = state.dataCache.lastCalories || 0;
        const change = calories - lastCalories;
        
        caloriesTrend.className = 'metric-trend up';
        caloriesTrend.innerHTML = `<i class="fas fa-plus"></i> <span>+${change}</span>`;
        
        state.dataCache.lastCalories = calories;
    }
}

// 更新性能指标
function updatePerformanceMetrics() {
    const { speed, distance, time } = state.rideData;
    
    // 更新最高速度
    if (speed > state.performanceMetrics.maxSpeed) {
        state.performanceMetrics.maxSpeed = speed;
    }
    
    // 计算平均速度
    if (time > 0) {
        state.performanceMetrics.avgSpeed = (distance / (time / 3600));
    }
    
    state.performanceMetrics.totalTime = time;
    state.performanceMetrics.totalDistance = distance;
}

// 更新数据摘要
function updateDataSummary() {
    const avgSpeedEl = getUI('avg-speed');
    const maxSpeedEl = getUI('max-speed');
    const paceEl = getUI('pace');
    
    if (avgSpeedEl) {
        avgSpeedEl.textContent = state.performanceMetrics.avgSpeed.toFixed(1) + ' km/h';
    }
    
    if (maxSpeedEl) {
        maxSpeedEl.textContent = state.performanceMetrics.maxSpeed.toFixed(1) + ' km/h';
    }
    
    if (paceEl) {
        const pace = state.performanceMetrics.avgSpeed > 0 
            ? 60 / state.performanceMetrics.avgSpeed 
            : 0;
        const paceMin = Math.floor(pace);
        const paceSec = Math.round((pace - paceMin) * 60);
        paceEl.textContent = pace > 0 ? `${paceMin}:${paceSec.toString().padStart(2, '0')}/km` : '--:--/km';
    }
}

// 判断是否应该触发同步状态更新（防抖条件）
function shouldTriggerSyncStatus() {
    const now = Date.now();
    const timeSinceLastSync = now - state.lastSyncTime;
    
    // 防抖：距离上次同步至少2秒才触发新的同步
    const SYNC_DEBOUNCE_MS = 2000;
    
    // 如果正在同步中且未超时，不触发
    if (state.syncLocked && timeSinceLastSync < SYNC_DEBOUNCE_MS) {
        return false;
    }
    
    // 如果已经是synced状态且时间未超过防抖周期，不触发
    if (state.syncStatus === 'synced' && timeSinceLastSync < SYNC_DEBOUNCE_MS) {
        return false;
    }
    
    return true;
}

// 触发同步状态更新（带锁定机制）
function triggerSyncStatusUpdate() {
    if (state.syncLocked) return;
    
    // 锁定状态
    state.syncLocked = true;
    state.lastSyncTime = Date.now();
    
    // 清除旧的定时器
    if (state.syncTimer) {
        clearTimeout(state.syncTimer);
        state.syncTimer = null;
    }
    
    // 立即显示同步中
    setSyncStatusSafe('syncing');
    
    // 200ms后显示已同步（模拟同步完成）
    state.syncTimer = setTimeout(() => {
        setSyncStatusSafe('synced');
        state.syncLocked = false;
        state.syncTimer = null;
    }, 200);
}

// 安全更新同步状态（内部使用，带冲突检测）
function setSyncStatusSafe(status) {
    // 验证状态值
    const validStatuses = ['syncing', 'synced', 'error', 'offline'];
    if (!validStatuses.includes(status)) {
        console.warn('无效的同步状态:', status);
        return;
    }
    
    // 如果状态没有变化，跳过更新
    if (state.syncStatus === status) return;
    
    state.syncStatus = status;
    const syncStatusEl = getUI('sync-status');
    if (!syncStatusEl) return;
    
    syncStatusEl.className = 'sync-status ' + status;
    
    const statusConfig = {
        syncing: { icon: 'fa-circle-notch fa-spin', text: '同步中' },
        synced: { icon: 'fa-check-circle', text: '已同步' },
        error: { icon: 'fa-exclamation-circle', text: '错误' },
        offline: { icon: 'fa-wifi-slash', text: '离线' }
    };
    
    const config = statusConfig[status];
    syncStatusEl.innerHTML = `<i class="fas ${config.icon}"></i><span>${config.text}</span>`;
}

// 更新同步状态（公共API，用于外部调用）
function updateSyncStatus(status) {
    // 特殊状态（error, offline）可以立即设置，不受锁定限制
    if (status === 'error' || status === 'offline') {
        // 清除锁定和定时器
        state.syncLocked = false;
        if (state.syncTimer) {
            clearTimeout(state.syncTimer);
            state.syncTimer = null;
        }
        setSyncStatusSafe(status);
        return;
    }
    
    // 普通状态使用防抖机制
    if (status === 'syncing' || status === 'synced') {
        if (shouldTriggerSyncStatus()) {
            triggerSyncStatusUpdate();
        }
    }
}

function triggerSOS() {
    if (state.sosTimer || !state.isTracking) {
        return;
    }

    state.sosCountdown = 3;
    updateSOSButton();
    showNotification('准备发送SOS位置...', 'warning');

    state.sosTimer = setInterval(() => {
        state.sosCountdown -= 1;
        if (state.sosCountdown > 0) {
            updateSOSButton();
            return;
        }

        clearInterval(state.sosTimer);
        state.sosTimer = null;
        state.sosCountdown = 0;
        updateSOSButton();
        showNotification('SOS位置已分享给紧急联系人', 'error');
    }, 1000);
}

// UI功能
function editField(fieldName, element) {
    const currentValue = element.textContent;
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'form-control';
    input.value = currentValue;
    input.style.marginTop = '8px';

    const saveBtn = document.createElement('button');
    saveBtn.className = 'btn btn-primary';
    saveBtn.textContent = '保存';
    saveBtn.style.marginTop = '8px';
    saveBtn.onclick = () => {
        state.userData[fieldName] = input.value;
        element.textContent = input.value;
        element.style.display = 'inline';
        input.remove();
        saveBtn.remove();
        showNotification(`${fieldName}已更新`);
    };

    element.style.display = 'none';
    element.parentNode.appendChild(input);
    element.parentNode.appendChild(saveBtn);
    input.focus();
    input.select();
}

function showAvatarModal() {
    const modal = document.getElementById('modal');
    const modalTitle = document.getElementById('modal-title');
    const modalBody = document.getElementById('modal-body');

    modalTitle.textContent = '选择头像';
    modalBody.innerHTML = `
        <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin: 20px 0;">
            ${['user', 'user-tie', 'user-astronaut', 'user-ninja'].map(icon => `
                <div style="width: 50px; height: 50px; border-radius: 50%; display: flex; align-items: center; justify-content: center; cursor: pointer; border: 2px solid transparent;" onclick="selectAvatar('${icon}', this)">
                    <i class="fas fa-${icon}" style="font-size: 24px;"></i>
                </div>
            `).join('')}
        </div>
    `;

    modal.classList.add('active');
}

function selectAvatar(icon, element) {
    document.querySelectorAll('#modal-body > div > div').forEach(el => {
        el.style.borderColor = 'transparent';
    });
    element.style.borderColor = 'var(--primary)';

    document.getElementById('modal-save').onclick = () => {
        document.querySelector('.avatar').innerHTML = `<i class="fas fa-${icon}"></i>`;
        closeModal();
        showNotification('头像已更新');
    };
}

function closeModal() {
    document.getElementById('modal').classList.remove('active');
}

// 开发中提示
function showDevNotice(featureName) {
    const overlay = document.getElementById('dev-overlay');
    const notice = document.getElementById('dev-notice');
    const noticeText = document.getElementById('dev-notice-text');

    if (noticeText) {
        noticeText.textContent = `${featureName}正在开发中，敬请期待！`;
    }

    overlay?.classList.add('visible');
    notice?.classList.add('visible');
}

function closeDevNotice() {
    document.getElementById('dev-overlay')?.classList.remove('visible');
    document.getElementById('dev-notice')?.classList.remove('visible');
}

// 高德地图相关函数 - 增强版
function initRecordMap() {
    performanceMonitor.start('记录地图初始化');
    performanceMonitor.start('总加载时间');

    // 检查地图API是否加载
    if (typeof AMap === 'undefined') {
        console.error('高德地图API未加载');
        performanceMonitor.end('记录地图初始化');
        return;
    }
    if (state.maps.record || !document.getElementById('record-map-placeholder')) return;

    const placeholder = document.getElementById('record-map-placeholder');
    const debugStatus = document.getElementById('debug-status');
    const mapStatusEl = document.getElementById('map-status');

    state.mapInitAttempts++;

    // 检查高德地图API是否加载
    if (typeof AMap === 'undefined') {
        console.error('高德地图API未加载');
        if (placeholder) {
            placeholder.innerHTML = `
                <div style="text-align: center; padding: 40px;">
                    <i class="fas fa-exclamation-triangle" style="font-size: 48px; margin-bottom: 16px; color: var(--warning);"></i>
                    <div style="color: var(--text-secondary); margin-bottom: 12px;">地图加载失败</div>
                    <div style="color: var(--text-secondary); font-size: 12px;">尝试次数: ${state.mapInitAttempts}/3</div>
                    <button class="btn btn-primary" style="margin-top: 12px; padding: 8px 16px; font-size: 12px;" onclick="forceLoadMap()">
                        <i class="fas fa-redo"></i> 重试
                    </button>
                </div>
            `;
        }
        if (debugStatus) {
            debugStatus.textContent = '状态: API未加载';
        }
        if (mapStatusEl) {
            mapStatusEl.textContent = `地图状态: 初始化失败 (尝试${state.mapInitAttempts}次)`;
        }
        return;
    }

    try {
        // 更新调试信息
        if (debugStatus) {
            debugStatus.textContent = '状态: 正在初始化地图...';
        }
        if (mapStatusEl) {
            mapStatusEl.textContent = '地图状态: 正在初始化...';
        }

        // 初始化地图 - 使用高德地图坐标系
        state.maps.record = new AMap.Map('record-map', {
            zoom: 15,
            center: [121.130, 31.460], // [经度, 纬度] - 西交利物浦大学太仓校区
            mapStyle: 'amap://styles/normal',
            features: ['bg', 'road', 'building', 'point'],
            viewMode: '2D'
        });

        // 添加地图控件
        state.maps.record.addControl(new AMap.Scale());
        state.maps.record.addControl(new AMap.ToolBar({ position: 'RB' }));

        // 创建骑行路径
        const path = [
            [121.130, 31.460],
            [121.131, 31.461],
            [121.132, 31.462],
            [121.133, 31.463],
            [121.134, 31.464]
        ];

        // 绘制骑行轨迹
        const polyline = new AMap.Polyline({
            path: path,
            strokeColor: "#8B5CF6",
            strokeWeight: 6,
            strokeOpacity: 0.8,
            strokeStyle: "solid",
            lineJoin: 'round',
            showDir: true
        });

        polyline.setMap(state.maps.record);

        // 添加起点和终点标记 - 使用内联SVG避免ORB错误
        const startMarker = new AMap.Marker({
            position: path[0],
            icon: new AMap.Icon({
                size: new AMap.Size(30, 30),
                image: `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='30' height='30' viewBox='0 0 24 24' fill='none' stroke='%2322C55E' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M5 3v4'/%3E%3Cpath d='m9 3-2.45 2.45'/%3E%3Cpath d='M3 9h4'/%3E%3Cpath d='m13 13-8 8'/%3E%3Cpath d='m13 21-4-4'/%3E%3C/svg%3E`,
                imageSize: new AMap.Size(30, 30)
            }),
            title: '起点'
        });

        const endMarker = new AMap.Marker({
            position: path[path.length - 1],
            icon: new AMap.Icon({
                size: new AMap.Size(30, 30),
                image: `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='30' height='30' viewBox='0 0 24 24' fill='none' stroke='%23EF4444' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M12 2v4M12 18v4M4 12h4M18 12h4M2 2l20 20M22 2L2 22'/%3E%3C/svg%3E`,
                imageSize: new AMap.Size(30, 30)
            }),
            title: '终点'
        });

        startMarker.setMap(state.maps.record);
        endMarker.setMap(state.maps.record);

        // 自适应视野
        state.maps.record.setFitView([polyline, startMarker, endMarker]);

        // 隐藏加载提示
        if (placeholder) {
            placeholder.classList.add('hidden');
        }

        // 更新调试信息
        if (debugStatus) {
            debugStatus.textContent = '状态: 地图加载成功';
        }
        if (mapStatusEl) {
            mapStatusEl.textContent = '地图状态: 初始化成功';
        }

        showNotification('地图加载成功');

        // 结束性能监控并报告
        performanceMonitor.end('记录地图初始化');
        performanceMonitor.end('总加载时间');
        performanceMonitor.report();

    } catch (error) {
        console.error('高德地图初始化失败:', error);
        if (placeholder) {
            placeholder.innerHTML = `
                <div style="text-align: center; padding: 40px;">
                    <i class="fas fa-exclamation-triangle" style="font-size: 48px; margin-bottom: 16px; color: var(--warning);"></i>
                    <div style="color: var(--text-secondary); margin-bottom: 12px;">地图初始化失败</div>
                    <div style="color: var(--text-secondary); font-size: 12px;">错误: ${error.message}</div>
                    <button class="btn btn-primary" style="margin-top: 12px; padding: 8px 16px; font-size: 12px;" onclick="forceLoadMap()">
                        <i class="fas fa-redo"></i> 重试
                    </button>
                </div>
            `;
        }
        if (debugStatus) {
            debugStatus.textContent = `状态: 初始化失败 - ${error.message}`;
        }
        if (mapStatusEl) {
            mapStatusEl.textContent = `地图状态: 初始化失败 - ${error.message}`;
        }
    }
}

function initLocationMap() {
    performanceMonitor.start('位置地图初始化');
    performanceMonitor.start('总加载时间');

    if (state.maps.location || !document.getElementById('location-map-placeholder')) {
        performanceMonitor.end('位置地图初始化');
        return;
    }

    const placeholder = document.getElementById('location-map-placeholder');

    // 检查高德地图API是否加载
    if (typeof AMap === 'undefined') {
        console.error('高德地图API未加载');
        if (placeholder) {
            placeholder.innerHTML = `
                <div style="text-align: center; padding: 40px;">
                    <i class="fas fa-exclamation-triangle" style="font-size: 48px; margin-bottom: 16px; color: var(--warning);"></i>
                    <div style="color: var(--text-secondary);">地图加载失败，请检查网络连接</div>
                </div>
            `;
        }
        return;
    }

    // 显示加载提示
    if (placeholder) {
        placeholder.innerHTML = `
            <div style="text-align: center; padding: 40px;">
                <i class="fas fa-map-marker-alt" style="font-size: 48px; margin-bottom: 16px; color: var(--primary);"></i>
                <div style="color: var(--text-secondary);">正在获取您的位置...</div>
            </div>
        `;
    }

    try {
        // 默认位置 - 快速显示
        const defaultLng = 121.130;
        const defaultLat = 31.460;

        // 立即初始化地图，使用默认位置快速显示
        state.maps.location = new AMap.Map('location-map', {
            zoom: 15,
            center: [defaultLng, defaultLat],
            mapStyle: 'amap://styles/normal',
            features: ['bg', 'road', 'building', 'point'],
            viewMode: '2D'
        });

        // 添加地图控件
        state.maps.location.addControl(new AMap.Scale());
        state.maps.location.addControl(new AMap.ToolBar({ position: 'RB' }));

        // 统一更新位置的工具函数
        const applyUserLocation = (lng, lat, accuracy, source = 'browser') => {
            state.userLocation = { lng, lat, accuracy: accuracy || null, source };
            if (state.maps.location) {
                state.maps.location.setCenter([lng, lat]);
                state.maps.location.setZoom(17);
            }
            if (marker) {
                marker.setPosition([lng, lat]);
                marker.setTitle(source === 'manual' ? '手动设置位置' : '当前位置');
            }
            if (infoWindow) {
                const accText = accuracy ? `<br>精度: ~${Math.round(accuracy)} 米 (${source})` : '';
                infoWindow.setContent(`<div style="padding: 10px;"><strong>当前位置</strong>${accText}</div>`);
                infoWindow.open(state.maps.location, [lng, lat]);
            }
            refreshWeatherForecast();
        };

        // 使用高德原生定位作为兜底/精度提升
        const startAmapGeolocation = () => {
            if (!window.AMap || !state.maps.location) return;
            AMap.plugin('AMap.Geolocation', () => {
                const geo = new AMap.Geolocation({
                    enableHighAccuracy: true,
                    timeout: 8000,
                    zoomToAccuracy: true,
                    showButton: false,
                    extensions: 'all'
                });
                geo.getCurrentPosition((status, result) => {
                    if (status === 'complete' && result.position) {
                        const { lng, lat } = result.position;
                        const accuracy = result.accuracy || null;
                        applyUserLocation(lng, lat, accuracy, 'amap');
                        showNotification('已使用高德定位优化位置', 'info');
                    } else {
                        console.warn('高德定位失败', result);
                    }
                });
            });
        };

        // 添加默认位置标记 - 使用内联SVG避免ORB错误
        const marker = new AMap.Marker({
            position: [defaultLng, defaultLat],
            icon: new AMap.Icon({
                size: new AMap.Size(30, 30),
                image: `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='30' height='30' viewBox='0 0 24 24' fill='none' stroke='%234A6FA5' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M12 2C8.1 2 5 5.1 5 9c0 5.2 7 13 7 13s7-7.8 7-13c0-3.9-3.1-7-7-7Z'/%3E%3Ccircle cx='12' cy='9' r='3'/%3E%3C/svg%3E`,
                imageSize: new AMap.Size(30, 30)
            }),
            title: '默认位置',
            animation: 'AMAP_ANIMATION_DROP'
        });

        marker.setMap(state.maps.location);

        // 添加信息窗体
        const infoWindow = new AMap.InfoWindow({
            content: '<div style="padding: 10px;"><strong>当前位置</strong><br>设备所在位置</div>',
            offset: new AMap.Pixel(0, -30)
        });

        marker.on('click', function() {
            infoWindow.open(state.maps.location, marker.getPosition());
        });

        // 隐藏加载提示，显示快速初始化的地图
        if (placeholder) {
            placeholder.classList.add('hidden');
        }

        // 仅显示设备位置，不添加设施标记
        applyUserLocation(defaultLng, defaultLat, null, 'fallback');

        // 后台异步获取精确位置
        if (navigator.geolocation) {
            // 开始精确位置获取性能监控
            performanceMonitor.start('精确位置获取');

            // 显示正在获取精确位置的通知
            showNotification('正在获取您的精确位置...');

            navigator.geolocation.getCurrentPosition(
                // 位置获取成功 - 后台更新地图
                function(position) {
                    const { longitude, latitude } = position.coords;
                    const accuracy = position.coords.accuracy;
                    console.log('获取到设备精确位置:', longitude, latitude);

                    applyUserLocation(longitude, latitude, accuracy, 'browser');
                    showNotification('已更新到您的精确位置');
                    performanceMonitor.end('精确位置获取');

                    // 结束总性能监控并报告
                    performanceMonitor.end('位置地图初始化');
                    performanceMonitor.end('总加载时间');
                    performanceMonitor.report();

                    // 如果浏览器返回的精度较差，尝试高德原生定位再细化
                    if (accuracy && accuracy > 150) {
                        startAmapGeolocation();
                    }
                },
                // 位置获取失败 - 保持使用默认位置
                function(error) {
                    console.error('获取精确位置失败:', error);

                    // 显示详细错误信息给用户
                    let errorMessage = '无法获取精确位置，继续使用默认位置';
                    switch(error.code) {
                        case error.PERMISSION_DENIED:
                            errorMessage = '位置权限被拒绝，请在浏览器设置中允许获取位置';
                            break;
                        case error.POSITION_UNAVAILABLE:
                            errorMessage = '位置信息不可用，请检查设备定位服务是否开启';
                            break;
                        case error.TIMEOUT:
                            errorMessage = '获取位置超时，请检查网络连接或稍后重试';
                            break;
                        default:
                            errorMessage = '获取位置失败，可能原因：1.HTTP协议限制 2.权限未授予 3.设备定位未开启';
                    }

                    // 显示详细错误通知
                    showNotification(errorMessage, 'warning');
                    console.log('位置获取错误详情:', errorMessage, error);

                    performanceMonitor.end('精确位置获取');

                    // 结束总性能监控并报告
                    performanceMonitor.end('位置地图初始化');
                    performanceMonitor.end('总加载时间');
                    performanceMonitor.report();

                    // 尝试高德定位作为兜底
                    startAmapGeolocation();
                },
                // 位置选项 - 优化设置
                {
                    enableHighAccuracy: true, // 优先高精度
                    timeout: 8000, // 适当放宽超时以提升成功率
                    maximumAge: 10000 // 允许10秒缓存，避免陈旧数据
                }
            );
        } else {
            // 浏览器不支持Geolocation API
            console.error('浏览器不支持位置定位功能');
            if (placeholder) {
                placeholder.innerHTML = `
                    <div style="text-align: center; padding: 40px;">
                        <i class="fas fa-exclamation-triangle" style="font-size: 48px; margin-bottom: 16px; color: var(--warning);"></i>
                        <div style="color: var(--text-secondary);">您的浏览器不支持位置定位功能</div>
                    </div>
                `;
            }
        }
    } catch (error) {
        console.error('定位功能初始化失败:', error);
        if (placeholder) {
            placeholder.innerHTML = `
                <div style="text-align: center; padding: 40px;">
                    <i class="fas fa-exclamation-triangle" style="font-size: 48px; margin-bottom: 16px; color: var(--warning);"></i>
                    <div style="color: var(--text-secondary);">定位功能初始化失败</div>
                </div>
            `;
        }
    }
}

function addFacilityMarkers(userLng, userLat) {
    if (!state.maps.location) return;

    // 清除已有标记
    if (state.facilityMarkers.length > 0) {
        state.facilityMarkers.forEach(marker => {
            marker.setMap(null);
        });
        state.facilityMarkers = [];
    }

    // 设施图标配置 - 使用内联SVG避免ORB错误
        const iconConfig = {
            restaurant: { 
                icon: 'utensils', 
                color: '#FF6B6B', 
                // 使用内联SVG而不是远程图片URL
                svgIcon: `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='30' height='30' viewBox='0 0 24 24' fill='none' stroke='%23FF6B6B' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m18 8-1.46-1.46a2 2 0 0 0-2.82 0L8 12v8h8Z'/%3E%3Ccircle cx='12' cy='16' r='1'/%3E%3Cpath d='m15 5-2-2-2 2'/%3E%3C/svg%3E`
            },
            store: { 
                icon: 'shopping-cart', 
                color: '#4ECDC4', 
                svgIcon: `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='30' height='30' viewBox='0 0 24 24' fill='none' stroke='%234ECDC4' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='9' cy='21' r='1'/%3E%3Ccircle cx='20' cy='21' r='1'/%3E%3Cpath d='M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6'/%3E%3C/svg%3E`
            },
            repair: { 
                icon: 'wrench', 
                color: '#45B7D1', 
                svgIcon: `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='30' height='30' viewBox='0 0 24 24' fill='none' stroke='%2345B7D1' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z'/%3E%3C/svg%3E`
            },
            charging: { 
                icon: 'bolt', 
                color: '#96CEB4', 
                svgIcon: `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='30' height='30' viewBox='0 0 24 24' fill='none' stroke='%2396CEB4' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M13 2L3 14h9l-1 8 10-12h-9l1-8z'/%3E%3C/svg%3E`
            }
        };

    // 为每个设施添加标记
    state.facilities.forEach(facility => {
        if (!facility.location) return;
        const config = iconConfig[facility.type];
        const position = [facility.location.lng, facility.location.lat];
        const marker = new AMap.Marker({
            position: position,
            title: facility.name,
            icon: new AMap.Icon({
                size: new AMap.Size(30, 30),
                image: config.svgIcon,  // 使用内联SVG替代远程图标
                imageSize: new AMap.Size(30, 30)
            }),
            animation: 'AMAP_ANIMATION_DROP'
        });

        // 创建信息窗体内容
        let infoContent = `<div style="padding: 10px; min-width: 200px;">
            <h4 style="margin: 0 0 8px 0; color: var(--text);">${facility.name}</h4>
            <p style="margin: 4px 0; color: var(--text-secondary); font-size: 14px;">
                <i class="fas fa-map-marker-alt"></i> ${facility.address}
            </p>
            <p style="margin: 4px 0; color: var(--text-secondary); font-size: 14px;">
                <i class="fas fa-route"></i> ${facility.distance} 公里
            </p>`;

        // 根据设施类型添加特定信息
        if (facility.type === 'restaurant') {
            infoContent += `
                <p style="margin: 4px 0; color: var(--text-secondary); font-size: 14px;">
                    ${facility.tel ? `<i class="fas fa-phone"></i> ${facility.tel}<br>` : ''}
                    ${typeof facility.rating === 'number' ? `<i class="fas fa-star"></i> ${facility.rating} ⭐<br>` : ''}
                    ${facility.business_area ? `<i class="fas fa-map-marker-alt"></i> ${facility.business_area}` : ''}
                </p>`;
        } else if (facility.type === 'store') {
            infoContent += `
                <p style="margin: 4px 0; color: var(--text-secondary); font-size: 14px;">
                    ${facility.tel ? `<i class="fas fa-phone"></i> ${facility.tel}<br>` : ''}
                    ${typeof facility.rating === 'number' ? `<i class="fas fa-star"></i> ${facility.rating} ⭐<br>` : ''}
                    ${facility.business_area ? `<i class="fas fa-map-marker-alt"></i> ${facility.business_area}` : ''}
                </p>`;
        } else if (facility.type === 'repair') {
            infoContent += `
                <p style="margin: 4px 0; color: var(--text-secondary); font-size: 14px;">
                    ${facility.tel ? `<i class="fas fa-phone"></i> ${facility.tel}<br>` : ''}
                    ${facility.hours ? `<i class="fas fa-clock"></i> ${facility.hours}<br>` : ''}
                    ${typeof facility.rating === 'number' ? `<i class="fas fa-star"></i> ${facility.rating} ⭐` : ''}
                </p>`;
        } else if (facility.type === 'charging') {
            if (typeof facility.available === 'number' && typeof facility.total === 'number' && facility.total > 0) {
                const percentage = Math.round((facility.available / facility.total) * 100);
                const color = percentage > 50 ? 'var(--success)' : percentage > 20 ? 'var(--warning)' : 'var(--danger)';
                infoContent += `
                    <p style="margin: 4px 0; color: ${color}; font-size: 14px;">
                        <i class="fas fa-plug"></i> ${facility.available}/${facility.total} 可用<br>
                        <i class="fas fa-percentage"></i> ${percentage}% 空闲
                    </p>`;
            }
        }

        infoContent += `
            <button onclick="navigateToFacility(${facility.id})" style="margin-top: 8px; padding: 6px 12px; background: var(--primary); color: white; border: none; border-radius: 4px; cursor: pointer; font-size: 12px;">
                <i class="fas fa-directions"></i> 导航
            </button>
        </div>`;

        const infoWindow = new AMap.InfoWindow({
            content: infoContent,
            offset: new AMap.Pixel(0, -30)
        });

        marker.on('click', function() {
            infoWindow.open(state.maps.location, marker.getPosition());
        });

        marker.setMap(state.maps.location);
        state.facilityMarkers.push(marker);
    });
}

function updateQuickActionUI() {
    document.querySelectorAll('.quick-action').forEach(actionEl => {
        const action = actionEl.dataset.action;
        actionEl.classList.toggle('active', state.quickFilter === action);
    });
}

function setFacilityQuickFilter(action) {
    state.quickFilter = state.quickFilter === action ? null : action;
    updateQuickActionUI();
    renderFacilities();
}

function renderFacilities() {
    const facilityList = document.getElementById('facility-list');
    if (!facilityList) return;

    updateQuickActionUI();

    // 过滤设施
    let filteredFacilities = state.currentFilter === 'all' 
        ? [...state.facilities] 
        : state.facilities.filter(f => f.type === state.currentFilter);

    switch (state.quickFilter) {
        case 'open':
            filteredFacilities = filteredFacilities.filter(f => f.open === true);
            break;
        case 'nearest':
            filteredFacilities = filteredFacilities.slice().sort((a, b) => a.distance - b.distance).slice(0, 3);
            break;
        default:
            break;
    }

    // 按距离排序
    filteredFacilities.sort((a, b) => (a.distance || 0) - (b.distance || 0));

    // 渲染设施列表
    facilityList.innerHTML = filteredFacilities.map(facility => {
        const config = FACILITY_TYPES[facility.type] || {};

        // 开放状态指示
        const openStatusClass = facility.open === true ? 'open' : facility.open === false ? 'closed' : 'unknown';
        const openStatusText = facility.open === true ? '营业中' : facility.open === false ? '已关闭' : '状态未知';
        const facilityDetails = buildFacilityDetailSection(facility);

        return `
            <div class="facility-item" onclick="showFacilityOnMap(${facility.id})">
                <div class="facility-header">
                    <div class="facility-icon" style="background: ${config.color || '#4ECDC4'}; color: white;">
                        <i class="fas fa-${config.icon || 'map-marker-alt'}"></i>
                    </div>
                    <div class="facility-basic-info">
                        <div class="facility-name-row">
                            <div class="facility-name">${facility.name}</div>
                            <div class="open-status ${openStatusClass}">
                                ${openStatusText}
                            </div>
                        </div>
                        <div class="facility-meta">
                            <span class="facility-distance">
                                <i class="fas fa-map-marker-alt"></i> ${facility.distance ?? '--'} 公里
                            </span>
                            <span class="facility-type">${config.name || facility.type}</span>
                        </div>
                    </div>
                </div>

                <div class="facility-address">
                    <i class="fas fa-map-marker-alt text-gray-500"></i>
                    <span>${facility.address}</span>
                </div>

                ${facilityDetails}

                <div class="facility-actions">
                    <button onclick="event.stopPropagation(); navigateToFacility(${facility.id})" 
                            class="navigate-btn">
                        <i class="fas fa-directions"></i> 导航
                    </button>
                </div>
            </div>
        `;
    }).join('');

    // 无结果提示
    if (filteredFacilities.length === 0) {
        facilityList.innerHTML = `
            <div class="no-results">
                <i class="fas fa-search"></i>
                <p>未找到设施</p>
                <button onclick="filterFacilities('all')" class="try-all-btn">查看全部类型</button>
            </div>
        `;
    }
}

function buildFacilityDetailSection(facility) {
    const detailItems = [];

    const pushItem = (iconClass, content, contentClass = '') => {
        if (!content) return;
        const spanClass = contentClass ? ` class="${contentClass}"` : '';
        detailItems.push(`
            <div class="detail-item">
                <i class="${iconClass}"></i>
                <span${spanClass}>${content}</span>
            </div>
        `);
    };

    if (typeof facility.rating === 'number') {
        pushItem('fas fa-star text-warning', facility.rating, 'rating');
    }

    const typeSpecificBuilders = {
        restaurant: () => pushItem('fas fa-utensils', facility.cuisine),
        store: () => pushItem('fas fa-tag', facility.category),
        repair: () => pushItem('fas fa-toolbox', facility.services),
        charging: () => {
            if (typeof facility.available === 'number' && typeof facility.total === 'number' && facility.total > 0) {
                const { percentage, statusClass } = getChargingAvailabilityMeta(facility);
                pushItem(`fas fa-plug ${statusClass}`, `${facility.available}/${facility.total} 可用`);
                pushItem(`fas fa-percentage ${statusClass}`, `${percentage}% 空闲`);
            }
        }
    };

    if (typeSpecificBuilders[facility.type]) {
        typeSpecificBuilders[facility.type]();
    }

    pushItem('fas fa-clock', facility.businessHours);
    if (facility.tel && facility.tel !== '暂无联系电话') {
        pushItem('fas fa-phone-alt', facility.tel);
    }

    if (!detailItems.length) {
        return '';
    }

    return `
        <div class="facility-details">
            ${detailItems.join('')}
        </div>
    `;
}

function getChargingAvailabilityMeta(facility) {
    if (!facility.total) {
        return { percentage: 0, statusClass: 'text-success' };
    }
    const percentage = Math.max(0, Math.min(100, Math.round((facility.available / facility.total) * 100)));
    let statusClass = 'text-success';
    if (percentage <= 20) {
        statusClass = 'text-danger';
    } else if (percentage <= 50) {
        statusClass = 'text-warning';
    }
    return { percentage, statusClass };
}


function maybeStartTour() {
    if (!state.isLoggedIn || typeof localStorage === 'undefined') return;
    if (localStorage.getItem(TOUR_STORAGE_KEY)) return;

    const overlay = document.getElementById('tour-overlay');
    if (!overlay) return;

    state.tourIndex = 0;
    updateTourContent();
    overlay.classList.add('visible');
}

function updateTourContent() {
    const title = document.getElementById('tour-title');
    const body = document.getElementById('tour-body');
    const stepsContainer = document.getElementById('tour-steps');
    const nextBtn = document.getElementById('tour-next-btn');

    const step = TOUR_STEPS[state.tourIndex];
    if (title) title.textContent = step?.title || '';
    if (body) body.textContent = step?.body || '';

    if (stepsContainer) {
        stepsContainer.innerHTML = TOUR_STEPS.map((_, index) => (
            `<span class="tour-step ${index === state.tourIndex ? 'active' : ''}"></span>`
        )).join('');
    }

    if (nextBtn) {
        nextBtn.textContent = state.tourIndex === TOUR_STEPS.length - 1 ? '完成' : '下一步';
    }
}

function nextTourStep() {
    if (state.tourIndex < TOUR_STEPS.length - 1) {
        state.tourIndex += 1;
        updateTourContent();
        return;
    }
    completeTour(false);
}

function skipTour() {
    completeTour(true);
}

function completeTour(skipped) {
    const overlay = document.getElementById('tour-overlay');
    if (overlay) {
        overlay.classList.remove('visible');
    }
    if (typeof localStorage !== 'undefined') {
        localStorage.setItem(TOUR_STORAGE_KEY, 'true');
    }
    showNotification(skipped ? '已跳过引导，可在帮助中重新查看' : '已完成上手引导，祝您骑行愉快！', 'info');
}

function filterFacilities(type) {
    prepareFacilityFilterUI(type);
    if (facilityFilterTimer) {
        clearTimeout(facilityFilterTimer);
    }
    facilityFilterTimer = setTimeout(() => {
        facilityFilterTimer = null;
        processFacilityFilter(type);
    }, 120);
}

function prepareFacilityFilterUI(type) {
    state.currentFilter = type;
    document.querySelectorAll('.facility-tab').forEach(tab => {
        tab.classList.remove('active');
    });
    const activeTab = document.querySelector(`.facility-tab[onclick="filterFacilities('${type}')"]`);
    if (activeTab) {
        activeTab.classList.add('active');
    }
    updateQuickActionUI();

    const facilityList = getUI('facility-list');
    if (facilityList) {
        facilityList.innerHTML = '<div class="loading-indicator">加载中...</div>';
    }
}

function processFacilityFilter(type) {
    // 检查是否有位置信息
    if (!state.userLocation && (!state.maps.location || !state.maps.location.getCenter())) {
        const facilityList = getUI('facility-list');
        if (facilityList) {
            facilityList.innerHTML = `
                <div class="no-results">
                    <i class="fas fa-map-marker-alt"></i>
                    <p>无法获取当前位置，暂未加载附近设施。</p>
                </div>
            `;
        }
        return;
    }

    // 获取当前位置
    let currentLng, currentLat;
    if (state.userLocation) {
        currentLng = state.userLocation.lng;
        currentLat = state.userLocation.lat;
    } else {
        const center = state.maps.location.getCenter();
        currentLng = center.lng;
        currentLat = center.lat;
    }

    // 调用高德地图API获取数据
    if (facilityFetchController) {
        facilityFetchController.abort();
    }
    facilityFetchController = new AbortController();
    const controller = facilityFetchController;

    async function fetchAndUpdateData() {
        try {
            // 获取筛选的设施类型
            const facilityTypes = type === 'all' 
                ? Object.keys(FACILITY_TYPES)
                : [type];

            let allResults = [];

            // 遍历每种类型获取数据
            for (const facilityType of facilityTypes) {
                const results = await fetchNearbyFacilities(currentLng, currentLat, facilityType, { signal: controller.signal });
                allResults = [...allResults, ...results];
            }

            // 如果获取到了数据，更新状态中的设施列表
            state.facilities = allResults;

            // 重新渲染设施列表
            renderFacilities();

            // 仅显示设备位置，不更新设施标记

            // 检查数据可用性
            checkDataAvailability(type, state.facilities);
        } catch (error) {
            if (error.name === 'AbortError') {
                return;
            }
            console.error('获取设施数据失败:', error);
            renderFacilities();
        } finally {
            if (facilityFetchController === controller) {
                facilityFetchController = null;
            }
        }
    }

    fetchAndUpdateData();
}

function showFacilityOnMap(facilityId) {
    const facility = state.facilities.find(f => f.id === facilityId);
    if (!facility || !state.maps.location || !facility.location) return;

    const position = [facility.location.lng, facility.location.lat];

    // 移动地图到设施位置
    state.maps.location.setCenter(position);
    state.maps.location.setZoom(16);

    // 显示信息窗体
    const infoWindow = new AMap.InfoWindow({
        content: `<div style="padding: 10px; min-width: 200px;">
            <h4 style="margin: 0 0 8px 0; color: var(--text);">${facility.name}</h4>
            <p style="margin: 4px 0; color: var(--text-secondary); font-size: 14px;">
                <i class="fas fa-map-marker-alt"></i> ${facility.address}
            </p>
            <p style="margin: 4px 0; color: var(--text-secondary); font-size: 14px;">
                <i class="fas fa-route"></i> ${facility.distance} 公里
            </p>
            <button onclick="navigateToFacility(${facility.id})" style="margin-top: 8px; padding: 6px 12px; background: var(--primary); color: white; border: none; border-radius: 4px; cursor: pointer; font-size: 12px;">
                <i class="fas fa-directions"></i> 导航
            </button>
        </div>`,
        offset: new AMap.Pixel(0, -30)
    });

    infoWindow.open(state.maps.location, position);

    showNotification(`正在显示${facility.name}`);
}


// 从高德地图API获取POI数据的函数
async function fetchNearbyFacilities(lng, lat, facilityType, options = {}) {
    const { signal } = options;
    try {
        // 显示全局加载状态
        showGlobalLoading(true);
        // 显示通知
        showNotification('正在获取附近设施数据...', 'info');

        // 设置查询参数
        const facilityConfig = FACILITY_TYPES[facilityType];
        const params = new URLSearchParams({
            location: `${lng},${lat}`,
            keywords: facilityConfig?.keyword || '',
            types: facilityType !== 'all' ? (facilityConfig?.poiType || '') : '',
            radius: 2000,  // 查询半径2公里
            offset: 20,    // 返回20条结果
            page: 1,
            key: getAmapKey()
        });

        // 设置请求超时
        const timeoutPromise = new Promise((_, reject) => {
            setTimeout(() => reject(new Error('请求超时')), 10000);
        });

        const apiUrl = `https://restapi.amap.com/v3/place/around?${params}`;
        const fetchPromise = fetch(apiUrl, { signal });

        // 竞争fetch和超时
        const response = await Promise.race([fetchPromise, timeoutPromise]);

        // 检查响应状态
        if (!response.ok) {
            const errorMsg = `API请求失败: ${response.status}`;
            console.error(errorMsg);
            showNotification(errorMsg, 'error');
            return [];
        }

        const data = await response.json();

        // 检查API返回的状态码
        if (data.status !== '1') {
            const errorMsg = `API返回错误: ${data.info || '未知错误'}`;
            console.error(errorMsg);
            showNotification(errorMsg, 'error');
            return [];
        }

        // 处理返回的POI数据
        const poiList = data.pois || [];

        // 检查是否有结果
        if (poiList.length === 0) {
            console.info(`未找到${getTypeName(facilityType)}相关数据`);
            showNotification(`附近暂无${getTypeName(facilityType)}信息`, 'info');
        }

        return processPOIData(poiList, lng, lat, facilityType);
    } catch (error) {
        console.error('获取POI数据异常:', error);

        // 根据错误类型显示不同的提示
        if (error.message === '请求超时') {
            showNotification('网络连接超时，请检查网络设置', 'error');
        } else if (error.message.includes('Network')) {
            showNotification('网络连接错误，请检查网络设置', 'error');
        } else {
            showNotification('获取设施数据失败，请稍后重试', 'error');
        }

        return [];
    } finally {
        // 隐藏全局加载状态
        showGlobalLoading(false);
    }
}

// 显示/隐藏全局加载状态
function showGlobalLoading(show) {
    let loadingElement = document.getElementById('global-loading');

    if (!loadingElement && show) {
        // 创建加载元素
        loadingElement = document.createElement('div');
        loadingElement.id = 'global-loading';
        loadingElement.className = 'global-loading-overlay';
        loadingElement.innerHTML = `
            <div class="loading-spinner"></div>
            <div class="loading-text">加载中...</div>
        `;
        document.body.appendChild(loadingElement);

        // 添加样式
        const style = document.createElement('style');
        style.textContent = `
            .global-loading-overlay {
                position: fixed;
                top: 0;
                left: 0;
                width: 100%;
                height: 100%;
                background: rgba(0, 0, 0, 0.3);
                display: flex;
                flex-direction: column;
                justify-content: center;
                align-items: center;
                z-index: 9999;
                backdrop-filter: blur(2px);
            }
            .loading-spinner {
                width: 40px;
                height: 40px;
                border: 4px solid #f3f3f3;
                border-top: 4px solid #007aff;
                border-radius: 50%;
                animation: spin 1s linear infinite;
            }
            .loading-text {
                margin-top: 10px;
                color: #333;
                font-size: 14px;
                background: white;
                padding: 5px 10px;
                border-radius: 4px;
            }
            @keyframes spin {
                0% { transform: rotate(0deg); }
                100% { transform: rotate(360deg); }
            }
        `;
        document.head.appendChild(style);
    }

    if (loadingElement) {
        loadingElement.style.display = show ? 'flex' : 'none';
    }
}

// 获取类型名称
function getTypeName(type) {
    return FACILITY_TYPES[type]?.name || type;
}

// 处理POI数据，转换为应用需要的格式
function processPOIData(poiList, userLng, userLat, facilityType) {
    try {
        const facilities = poiList.map((poi, index) => {
            // 安全地解析坐标
            let poiLng = 0, poiLat = 0;
            try {
                const [lng, lat] = poi.location.split(',').map(Number);
                poiLng = lng || 0;
                poiLat = lat || 0;
            } catch (e) {
                console.warn('解析坐标失败:', poi.location);
            }

            // 计算距离
            let distance = 0;
            try {
                distance = calculateDistance(userLng, userLat, poiLng, poiLat);
            } catch (e) {
                console.warn('计算距离失败:', e);
            }

            // 过滤非电动自行车维修点
            if (facilityType === 'repair') {
                const text = `${poi.name || ''} ${poi.address || ''} ${poi.type || ''} ${poi.typecode || ''}`.toLowerCase();
                const hasBike = /(电动自行车|电动车|e-bike|ebike|自行车|单车)/i.test(text);
                const isCarOnly = /(汽车|轿车|汽修|车行|轮胎店)/i.test(text);
                if (!hasBike || isCarOnly) {
                    return null;
                }
            }

            const facility = {
                id: Date.now() + index,
                name: poi.name || '未知地点',
                type: facilityType,
                distance: Math.round(distance / 100) / 10, // 保留一位小数
                address: poi.address || '地址未知',
                location: { lng: poiLng, lat: poiLat },
                rating: poi.rating ? parseFloat(poi.rating) : null,
                business_area: poi.business_area || '',
                tel: poi.tel || '',
                open: poi.biz_ext?.business_status === '1' ? true : (poi.biz_ext?.business_status === '3' ? false : null),
                businessHours: poi.biz_ext?.open_time || poi.opentime || ''
            };

            return facility;
        }).filter(Boolean);

        // 按距离排序
        return facilities.sort((a, b) => a.distance - b.distance);
    } catch (error) {
        console.error('处理POI数据失败:', error);
        showNotification('处理数据失败，请稍后重试', 'error');
        return [];
    }
}

// 计算两点之间的距离（米）
function calculateDistance(lng1, lat1, lng2, lat2) {
    try {
        // 验证输入参数
        if (typeof lng1 !== 'number' || typeof lat1 !== 'number' || 
            typeof lng2 !== 'number' || typeof lat2 !== 'number') {
            throw new Error('坐标参数必须是数字');
        }

        const R = 6371e3; // 地球半径（米）
        const φ1 = (lat1 * Math.PI) / 180;
        const φ2 = (lat2 * Math.PI) / 180;
        const Δφ = ((lat2 - lat1) * Math.PI) / 180;
        const Δλ = ((lng2 - lng1) * Math.PI) / 180;

        const a =
            Math.sin(Δφ / 2) * Math.sin(Δφ / 2) +
            Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) * Math.sin(Δλ / 2);
        const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

        return R * c;
    } catch (error) {
        console.error('计算距离失败:', error);
        return 0;
    }
}

function navigateToFacility(facilityId) {
    const facility = state.facilities.find(f => f.id === facilityId);
    if (!facility) return;

    // 检查是否有位置信息和设施位置信息
    if (state.userLocation && facility.location) {
        // 使用高德地图导航
        const url = `https://uri.amap.com/navigation?from=${state.userLocation.lng},${state.userLocation.lat}&to=${facility.location.lng},${facility.location.lat}&mode=walk`;
        window.open(url, '_blank');
        showNotification(`开始导航到${facility.name}`);
    } else {
        // 模拟导航
        showNotification(`开始导航到${facility.name}`);
        setTimeout(() => {
            showNotification(`已到达${facility.name}`, 'success');
        }, 3000);
    }
}

// 检查数据可用性，显示开发中提示
function checkDataAvailability(type, facilities) {
    // 数据完全依赖高德返回，此处无需人工填充占位
}

// 图表
function initChart() {
    if (state.charts.ride) return;

    const canvas = document.getElementById('ride-chart');
    if (!canvas) return;

    if (typeof Chart === 'undefined') {
        console.warn('Chart.js is not available');
        const chartContainer = canvas.parentElement;
        if (chartContainer) {
            chartContainer.innerHTML = `
                <div style="text-align: center; padding: 40px; color: var(--text-secondary);">
                    <i class="fas fa-chart-bar" style="font-size: 40px; margin-bottom: 12px; opacity: 0.5;"></i>
                    <div style="font-size: 14px;">图表加载中...</div>
                </div>
            `;
        }
        return;
    }

    try {
        const ctx = canvas.getContext('2d');
        if (!ctx) {
            console.error('Unable to get 2D context from canvas');
            return;
        }

        state.charts.ride = new Chart(ctx, {
            type: 'bar',
            data: {
                labels: ['周一', '周二', '周三', '周四', '周五', '周六', '周日'],
                datasets: [{
                    label: '距离 (公里)',
                    data: [12, 19, 8, 15, 22, 18, 25],
                    backgroundColor: 'rgba(139, 92, 246, 0.7)',
                    hoverBackgroundColor: 'rgba(139, 92, 246, 0.9)',
                    borderRadius: 6,
                    borderSkipped: false
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        backgroundColor: 'rgba(0,0,0,0.8)',
                        titleColor: '#fff',
                        bodyColor: '#fff',
                        borderColor: 'rgba(255,255,255,0.2)',
                        borderWidth: 1,
                        padding: 12,
                        displayColors: false,
                        callbacks: {
                            label: function(context) {
                                return context.parsed.y + ' 公里';
                            }
                        }
                    }
                },
                scales: {
                    y: {
                        beginAtZero: true,
                        ticks: {
                            color: 'var(--text-secondary)',
                            callback: function(value) {
                                return value + ' 公里';
                            }
                        },
                        grid: {
                            color: 'rgba(255,255,255,0.05)',
                            drawBorder: false
                        }
                    },
                    x: {
                        ticks: {
                            color: 'var(--text-secondary)'
                        },
                        grid: { display: false },
                        border: { display: false }
                    }
                }
            }
        });
    } catch (error) {
        console.error('Chart initialization failed:', error);
        const chartContainer = canvas.parentElement;
        if (chartContainer) {
            chartContainer.innerHTML = `
                <div style="text-align: center; padding: 40px; color: var(--text-secondary);">
                    <i class="fas fa-exclamation-circle" style="font-size: 40px; margin-bottom: 12px; opacity: 0.5;"></i>
                    <div style="font-size: 14px;">图表加载失败</div>
                </div>
            `;
        }
    }
}

function changeChartPeriod(period, button) {
    document.querySelectorAll('.period-btn').forEach(btn => {
        btn.classList.remove('active');
    });
    button.classList.add('active');

    if (state.charts.ride) {
        let newData, newLabels;

        switch(period) {
            case 'week':
                newLabels = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
                newData = [12, 19, 8, 15, 22, 18, 25];
                break;
            case 'month':
                newLabels = ['第1周', '第2周', '第3周', '4周'];
                newData = [85, 92, 78, 95];
                break;
            case 'year':
                newLabels = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'];
                newData = [120, 135, 155, 180, 195, 210, 225, 240, 220, 200, 185, 170];
                break;
        }

        state.charts.ride.data.labels = newLabels;
        state.charts.ride.data.datasets[0].data = newData;
        state.charts.ride.update();
    }
}

// 更新电池和位置时间
function updateBattery() {
    const batteryElement = document.getElementById('bike-battery-percent');
    const normalized = clampBatteryLevel(state.batteryLevel);
    state.batteryLevel = normalized;
    if (batteryElement) batteryElement.textContent = `${normalized}%`;
}

function updateLocationTime() {
    const element = document.getElementById('last-updated');
    if (element) {
        const minutesAgo = Math.floor(Math.random() * 5) + 1;
        element.textContent = `最后更新: ${minutesAgo} 分钟前`;
    }
}

// 初始化优化的滑块
function initOptimizedSlider() {
    const slider = getUI('goal-slider');
    if (!slider) return;
    
    // 使用 passive 监听器优化触摸性能
    slider.addEventListener('input', (e) => {
        previewGoalTarget(e.target.value);
    }, { passive: true });
    
    // 滑块释放时提交
    slider.addEventListener('change', (e) => {
        commitGoalTarget(e.target.value);
    });
    
    // 移动设备触摸优化
    slider.addEventListener('touchstart', () => {
        sliderIsActive = true;
    }, { passive: true });
    
    slider.addEventListener('touchend', () => {
        // touchend 后的 change 事件会处理提交
        sliderIsActive = false;
    }, { passive: true });
    
    console.log('✅ 滑块组件已优化初始化');
}

/* ==================== 模拟骑行路线生成功能 ==================== */
// 主入口：生成并渲染软件模拟骑行路线
async function generateSimulatedRoute(options = {}) {
    const statusEl = ensureRouteStatusEl();
    const map = state.maps.record;

    // 检查AMap是否已加载
    if (typeof AMap === 'undefined') {
        setRouteStatus('错误：高德地图API未加载');
        showNotification('地图API未加载，请稍后重试', 'error');
        return;
    }

    // 检查地图实例
    if (!map) {
        setRouteStatus('错误：地图尚未初始化');
        showNotification('请先加载地图再生成路线', 'error');
        return;
    }

    // 状态：开始位置获取
    setRouteStatus('定位中：获取当前位置...');

    const startPos = await acquireUserLocation(8000).catch(err => {
        setRouteStatus('定位失败：' + (err && err.message ? err.message : '无法获取位置'));
        showNotification('定位失败，已使用地图中心作为起点', 'warning');
        return null;
    });

    const center = startPos || (map ? map.getCenter() : null);
    if (!center) {
        setRouteStatus('错误：无法确定起点位置');
        showNotification('无法确定起点位置，路线生成已取消', 'error');
        return;
    }

    setRouteStatus('路径计算：生成闭环路径...');

    // 生成闭环经纬度点（基于几何算法并受地图投影尺度限制）
    let lat, lng;
    if (center.lat !== undefined && center.lng !== undefined) {
        lat = center.lat;
        lng = center.lng;
    } else if (typeof center.getLat === 'function' && typeof center.getLng === 'function') {
        lat = center.getLat();
        lng = center.getLng();
    } else {
        setRouteStatus('错误：无法解析中心坐标');
        showNotification('坐标格式错误', 'error');
        return;
    }

    // 验证坐标有效性
    if (isNaN(lat) || isNaN(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
        setRouteStatus('错误：坐标值无效 (lat:' + lat + ', lng:' + lng + ')');
        showNotification('获取的坐标无效，请确保地图已加载', 'error');
        console.error('无效坐标:', { lat, lng, center });
        return;
    }

    console.log('路线中心点:', { lat, lng });

    const opts = Object.assign({
        radiusKm: 3,         // 默认半径3km
        pointCount: 64,      // 生成点数
        smoothingPasses: 2   // 平滑次数
    }, options || {});

    const rawPath = generateCircularLoop([lng, lat], opts.radiusKm, opts.pointCount, 0.15);
    console.log('原始路径:', rawPath.length, '点，首点:', rawPath[0]);
    
    const smoothPath = smoothPathChaikin(rawPath, opts.smoothingPasses);
    console.log('平滑路径:', smoothPath.length, '点，首点:', smoothPath[0]);

    // 验证路径点有效性
    if (smoothPath.length === 0 || !smoothPath[0] || isNaN(smoothPath[0][0]) || isNaN(smoothPath[0][1])) {
        setRouteStatus('错误：路径生成失败');
        showNotification('路径计算出错，请重试', 'error');
        console.error('无效的路径数据:', smoothPath[0]);
        return;
    }

    console.log('路径验证通过，准备渲染...');

    setRouteStatus('渲染中：在地图上绘制路线...');

    try {
        // 清理旧图层
        removeExistingSimulatedRoute();

        // 渲染折线 - AMap.Polyline接受 [[lng, lat], ...] 格式
        const polyline = new AMap.Polyline({
            path: smoothPath,  // 直接使用 [[lng, lat], ...] 数组
            strokeColor: '#8B5CF6',
            strokeWeight: 5,
            strokeOpacity: 0.95,
            lineJoin: 'round',
            showDir: true
        });
        polyline.setMap(map);
        polyline.__simulated = true;

        // 渲染起止标记（同一点）- 使用数组第一个点
        const startPoint = smoothPath[0];
        console.log('标记点坐标:', startPoint);
        
        if (!startPoint || isNaN(startPoint[0]) || isNaN(startPoint[1])) {
            throw new Error('起点坐标无效: ' + JSON.stringify(startPoint));
        }
        
        const startLngLat = new AMap.LngLat(startPoint[0], startPoint[1]);
        const startMarker = new AMap.Marker({
            position: startLngLat,
            title: '起点/终点',
            content: '<div class="sim-marker">起/终</div>'
        });
        startMarker.setMap(map);
        startMarker.__simulated = true;

        // 缩放并居中到路线范围
        map.setFitView([polyline, startMarker], false, [40, 40, 40, 40]);

        setRouteStatus('完成：模拟路线已生成并渲染');
        showNotification('模拟骑行路线生成完成', 'success');
    } catch (err) {
        console.error('渲染模拟路线失败', err);
        setRouteStatus('错误：渲染失败');
        showNotification('渲染模拟路线时出错', 'error');
    }
}

// 确保页面存在路线状态显示元素
function ensureRouteStatusEl() {
    let el = getUI('route-status');
    if (!el) {
        const container = document.createElement('div');
        container.id = 'route-status';
        container.className = 'route-status';
        container.setAttribute('aria-live', 'polite');
        const parent = document.querySelector('#record-page .card') || document.querySelector('#record-page');
        if (parent) parent.insertBefore(container, parent.firstChild);
        el = container;
    }
    return el;
}

function setRouteStatus(text) {
    const el = ensureRouteStatusEl();
    if (!el) return;
    el.textContent = text;
}

// 获取用户位置，返回 { lat, lng }
function acquireUserLocation(timeoutMs = 8000) {
    return new Promise((resolve, reject) => {
        if (!navigator.geolocation) {
            reject(new Error('浏览器不支持地理定位'));
            return;
        }

        let done = false;
        const timer = setTimeout(() => {
            if (done) return;
            done = true;
            reject(new Error('定位超时'));
        }, timeoutMs);

        navigator.geolocation.getCurrentPosition(pos => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        }, err => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            reject(err);
        }, { enableHighAccuracy: false, maximumAge: 30000, timeout: timeoutMs });
    });
}

// 生成一个近似圆形闭环（会加入少量随机扰动以显得自然）
// 参数 center: [lng, lat] 格式
function generateCircularLoop(center, radiusKm = 3, count = 64, perturbFactor = 0.1) {
    const lng = center[0];
    const lat = center[1];
    const points = [];
    
    // 验证输入
    if (isNaN(lat) || isNaN(lng)) {
        console.error('generateCircularLoop: 无效的中心坐标', center);
        return [];
    }
    
    // 地球一经纬度大致转换
    const latDegPerKm = 1 / 111.32; // approx
    const lonDegPerKm = 1 / (111.32 * Math.cos(lat * Math.PI / 180));

    for (let i = 0; i < count; i++) {
        const theta = (i / count) * Math.PI * 2;
        const r = radiusKm * (1 + (Math.random() - 0.5) * perturbFactor);
        const dy = Math.sin(theta) * r * latDegPerKm;
        const dx = Math.cos(theta) * r * lonDegPerKm;
        // 返回格式: [lng, lat]
        points.push([lng + dx, lat + dy]);
    }
    // Ensure closed
    if (points.length > 0) points.push(points[0].slice());
    return points;
}

// Chaikin 平滑算法（简单且快速）
// 输入输出格式: [[lng, lat], ...]
function smoothPathChaikin(path, passes = 1) {
    if (!path || path.length < 3) return path || [];
    let result = path.slice();
    for (let p = 0; p < passes; p++) {
        const out = [];
        for (let i = 0; i < result.length - 1; i++) {
            const a = result[i];
            const b = result[i + 1];
            
            // 验证数据有效性
            if (!a || !b || a.length < 2 || b.length < 2) {
                console.warn('Chaikin: 跳过无效点', { a, b });
                continue;
            }
            
            // 保持 [lng, lat] 格式
            const q = [a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25];
            const r = [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75];
            out.push(q);
            out.push(r);
        }
        
        // close it - 确保有数据才闭合
        if (out.length > 0) {
            out.push(out[0].slice());
            result = out;
        } else {
            console.error('Chaikin: 平滑后无有效点');
            return result; // 返回原始数据
        }
    }
    return result;
}

function removeExistingSimulatedRoute() {
    try {
        const map = state.maps.record;
        if (!map) return;
        
        // 获取所有覆盖物（兼容不同版本API）
        let overlays = [];
        if (typeof map.getAllOverlays === 'function') {
            overlays = map.getAllOverlays() || [];
        } else {
            // 备用方案：分别获取
            const markers = map.getAllOverlays ? map.getAllOverlays('marker') : [];
            const polylines = map.getAllOverlays ? map.getAllOverlays('polyline') : [];
            overlays = [...(markers || []), ...(polylines || [])];
        }
        
        overlays.forEach(o => {
            if (o && o.__simulated) {
                map.remove(o);
            }
        });
    } catch (e) {
        console.warn('清理旧路线时出错:', e);
    }
}

/* ==================== 结束模拟骑行路线功能 ==================== */

// 初始化
document.addEventListener('DOMContentLoaded', () => {
    console.log('页面加载完成，开始初始化...');
    initLowMotionFromSettings();
    startPerfMonitor();
    refreshUIRefs();

    // 自动恢复已存在的登录会话
    const storedToken = localStorage.getItem('bikemate-token');
    if (storedToken) {
        state.authToken = storedToken;
        state.isLoggedIn = true;
    }

    // 监听API加载完成事件
    window.addEventListener('amap-ready', function() {
        console.log('高德地图API加载完成');
        state.apiLoaded = true;
        updateApiStatus('success', '高德地图API加载成功！', 'success');

        // 隐藏状态提示
        setTimeout(() => {
            const statusEl = document.getElementById('api-status');
            if (statusEl) {
                statusEl.style.display = 'none';
            }
        }, 3000);

        // 如果当前在地图页面，初始化地图
        const recordPage = document.getElementById('record-page');
        if (recordPage && recordPage.classList.contains('active')) {
            setTimeout(() => initRecordMap(), 500);
        }
    });

    // 初始化页面
    navigateTo(state.isLoggedIn ? 'record-page' : 'login-page');
    updateRideMetrics();
    updateBattery();
    updateBikeLockButton();
    updateTrackingBadges();
    updateSOSButton();
    updateQuickActionUI();
    updateGoalUI();
    renderMissions();
    refreshWeatherForecast();
    initChart();
    
    // 初始化优化的滑块事件监听器
    initOptimizedSlider();

    // 绑定模拟路线生成按钮
    const simulateRouteBtn = document.getElementById('simulate-route-btn');
    if (simulateRouteBtn) {
        simulateRouteBtn.addEventListener('click', () => {
            generateSimulatedRoute({ radiusKm: 3, pointCount: 64, smoothingPasses: 2 });
        });
    }

    // 允许点击车辆渲染直接解锁/锁定
    const bikeRender = document.querySelector('.bike-render');
    if (bikeRender) {
        bikeRender.addEventListener('click', () => {
            toggleBikeLock();
        });
    }

    // 定时更新
    startAmbientUpdates();
    document.addEventListener('visibilitychange', handleVisibilityChange);

    // 绑定回车键登录
    const passwordInput = document.getElementById('password');
    if (passwordInput) {
        passwordInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') handleLogin();
        });
    }
});

// 确保所有函数和代码块正确闭合
