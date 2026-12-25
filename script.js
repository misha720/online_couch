// ============================================
// Отладка
// ============================================
console.log('[boot] script.js загружен');

// ============================================
// Определение устройства
// ============================================
function isMobileDevice() {
  return window.matchMedia('(max-width: 767px)').matches;
}

// ============================================
// Загрузка пользователей через API
// ============================================
async function loadUsers() {
  const response = await fetch('/api/users?nocache=' + Date.now(), { cache: 'no-store' });
  if (!response.ok) throw new Error('Не удалось загрузить пользователей');
  return await response.json();
}

async function loadUserById(id) {
  const response = await fetch(`/api/user?id=${encodeURIComponent(id)}&nocache=${Date.now()}`, { cache: 'no-store' });
  if (!response.ok) return null;
  try {
    return await response.json();
  } catch (e) {
    return null;
  }
}

// ============================================
// Проверка авторизации
// ============================================
async function checkAuth() {
  try {
    const currentUserId = localStorage.getItem('userId');
    if (currentUserId === null) {
      redirectToSignIn();
      return null;
    }

    const freshUser = await loadUserById(currentUserId);
    if (freshUser) {
      const users = await loadUsers();
      return { user: freshUser, users };
    }

    const users = await loadUsers();
    const user = users.find(u => String(u.id) === String(currentUserId));
    if (!user) {
      redirectToSignIn();
      return null;
    }

    return { user, users };
  } catch (error) {
    console.error('[auth] ошибка:', error);
    redirectToSignIn();
    return null;
  }
}

function redirectToSignIn() {
  window.location.href = 'sign_in.html';
}

// ============================================
// Нормализация значений метрик
// ============================================
function clampStress(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.min(5, Math.max(0, Math.round(n)));
}

function normalizeWater(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.round(n * 100) / 100);
}

function normalizeWeight(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  const half = Math.round(n * 2) / 2;
  return Math.max(0, half);
}

function normalizeSleep(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  const half = Math.round(n * 2) / 2;
  return Math.max(0, half);
}

function formatSleepHint(value) {
  const totalMinutes = Math.round(normalizeSleep(value) * 60);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${h} ч ${m} мин`;
}

// ============================================
// Маска телефона +7 (999) 123-45-67
// ============================================
function formatPhoneInput(raw) {
  let digits = String(raw || '').replace(/\D/g, '');

  if (digits.startsWith('8')) digits = '7' + digits.slice(1);
  if (!digits.startsWith('7')) digits = '7' + digits;

  digits = digits.slice(0, 11);
  const rest = digits.slice(1);

  let result = '+7';
  if (rest.length > 0) result += ' (' + rest.slice(0, 3);
  if (rest.length >= 3) result += ') ' + rest.slice(3, 6);
  if (rest.length >= 6) result += '-' + rest.slice(6, 8);
  if (rest.length >= 8) result += '-' + rest.slice(8, 10);
  return result;
}

function normalizePhoneForSave(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length <= 1 && digits[0] === '7') return '';
  return formatPhoneInput(raw);
}

// ============================================
// Поиск самой свежей записи метрик
// ============================================
function getLatestMetric(metricsList) {
  if (!Array.isArray(metricsList) || metricsList.length === 0) return null;

  let latest = null;
  let latestTime = -Infinity;

  for (const entry of metricsList) {
    if (!entry || typeof entry !== 'object') continue;
    const dateStr = entry.date;
    let t = -Infinity;
    if (typeof dateStr === 'string') {
      const parsed = Date.parse(dateStr);
      if (!Number.isNaN(parsed)) t = parsed;
    }
    if (t >= latestTime) {
      latestTime = t;
      latest = entry;
    }
  }

  return latest || metricsList[metricsList.length - 1];
}

// Новый формат хранит историю в subscriptions, старый бэкенд отдаёт один subscription.
function getClientSubscriptions(client) {
  if (!client || typeof client !== 'object') return [];
  if (Array.isArray(client.subscriptions)) return client.subscriptions;
  if (client.subscription && typeof client.subscription === 'object') return [client.subscription];
  return [];
}

// ============================================
// Отрисовка метрик (Вода / Вес / Стресс / Сон)
// ============================================
function renderMetrics(metricsList) {
  const waterEl = document.getElementById('waterValue');
  const weightEl = document.getElementById('weightValue');
  const stressEl = document.getElementById('stressValue');
  const sleepEl = document.getElementById('sleepValue');
  const dateEl = document.getElementById('metricsDate');

  if (waterEl) waterEl.textContent = '0';
  if (weightEl) weightEl.textContent = '0';
  if (stressEl) stressEl.textContent = '0';
  if (sleepEl) sleepEl.textContent = '0';
  if (dateEl) {
    dateEl.textContent = '';
    dateEl.classList.add('is-hidden');
  }

  const latest = getLatestMetric(metricsList);
  if (!latest) return;

  if (waterEl && latest.water !== undefined) waterEl.textContent = normalizeWater(latest.water);
  if (weightEl && latest.weight !== undefined) weightEl.textContent = normalizeWeight(latest.weight);
  if (stressEl && latest.stress !== undefined) stressEl.textContent = clampStress(latest.stress);
  if (sleepEl && latest.sleep !== undefined) sleepEl.textContent = normalizeSleep(latest.sleep);

  if (dateEl) {
    if (latest.date) {
      dateEl.textContent = formatDate(latest.date);
      dateEl.classList.remove('is-hidden');
    } else {
      dateEl.classList.add('is-hidden');
    }
  }
}

function formatDate(isoDate) {
  const parts = String(isoDate).split('-');
  if (parts.length !== 3) return isoDate;
  const [y, m, d] = parts;
  return `${d}.${m}.${y}`;
}

// ============================================
// Хелпер: карусель дат (dashboard + statistics)
// ============================================
function initDatePicker(opts) {
  const {
    daysId,
    stripId,
    prevId,
    nextId,
    onDateChange
  } = opts;

  const daysEl = document.getElementById(daysId);
  const stripEl = document.getElementById(stripId);
  const prevBtn = document.getElementById(prevId);
  const nextBtn = document.getElementById(nextId);

  if (!stripEl) return null;

  const MONTHS_SHORT = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  let selectedDate = new Date(today);

  const RANGE = 3;

  function toIso(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function isSameDay(a, b) {
    return a.getFullYear() === b.getFullYear()
      && a.getMonth() === b.getMonth()
      && a.getDate() === b.getDate();
  }

  function formatDayLabel(d) {
    if (isSameDay(d, today)) {
      return `Сегодня, ${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`;
    }
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);
    if (isSameDay(d, yesterday)) {
      return `Вчера, ${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`;
    }
    return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`;
  }

  function updateArrows() {
    if (nextBtn) {
      const tomorrow = new Date(selectedDate);
      tomorrow.setDate(selectedDate.getDate() + 1);
      nextBtn.disabled = tomorrow.getTime() > today.getTime();
    }
  }

  function renderDays() {
    stripEl.innerHTML = '';

    const dates = [];
    for (let offset = -RANGE; offset <= RANGE; offset++) {
      const d = new Date(selectedDate);
      d.setDate(selectedDate.getDate() + offset);
      if (d.getTime() > today.getTime()) continue;
      dates.push(d);
    }

    dates.sort((a, b) => a - b);

    dates.forEach(d => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'stats-day';
      btn.dataset.date = toIso(d);

      const active = isSameDay(d, selectedDate);
      if (active) {
        btn.classList.add('stats-day--active');
        btn.textContent = formatDayLabel(d);
      } else {
        btn.textContent = String(d.getDate());
      }

      btn.addEventListener('click', () => {
        selectedDate = new Date(d);
        renderDays();
        if (typeof onDateChange === 'function') {
          onDateChange(toIso(selectedDate));
        }
      });

      stripEl.appendChild(btn);
    });

    updateArrows();
  }

  function shiftDate(delta) {
    const next = new Date(selectedDate);
    next.setDate(selectedDate.getDate() + delta);
    if (next.getTime() > today.getTime()) return;
    selectedDate = next;
    renderDays();
    if (typeof onDateChange === 'function') {
      onDateChange(toIso(selectedDate));
    }
  }

  if (prevBtn) prevBtn.addEventListener('click', () => shiftDate(-1));
  if (nextBtn) nextBtn.addEventListener('click', () => shiftDate(1));

  let touchStartX = null;
  if (daysEl) {
    daysEl.addEventListener('touchstart', (e) => {
      if (!e.touches || !e.touches[0]) return;
      touchStartX = e.touches[0].clientX;
    }, { passive: true });

    daysEl.addEventListener('touchend', (e) => {
      if (touchStartX === null) return;
      const endX = e.changedTouches && e.changedTouches[0] ? e.changedTouches[0].clientX : touchStartX;
      const dx = endX - touchStartX;
      touchStartX = null;

      if (Math.abs(dx) < 40) return;
      if (dx > 0) shiftDate(-1);
      else shiftDate(1);
    }, { passive: true });
  }

  let mouseDownX = null;
  let mouseDown = false;
  if (daysEl) {
    daysEl.addEventListener('mousedown', (e) => {
      mouseDown = true;
      mouseDownX = e.clientX;
    });

    document.addEventListener('mouseup', (e) => {
      if (!mouseDown) return;
      mouseDown = false;
      if (mouseDownX === null) return;
      const dx = e.clientX - mouseDownX;
      mouseDownX = null;

      if (Math.abs(dx) < 40) return;
      if (dx > 0) shiftDate(-1);
      else shiftDate(1);
    });
  }

  renderDays();

  return {
    getDate: () => toIso(selectedDate)
  };
}

// ============================================
// Универсальное модальное окно метрик
// ============================================
function initMetricModal() {
  const modal = document.getElementById('metricModal');
  if (!modal) return;
  if (modal.dataset.inited === '1') return;
  modal.dataset.inited = '1';

  const overlay = document.getElementById('metricModalOverlay');
  const titleEl = document.getElementById('metricModalTitle');
  const stepperEl = document.getElementById('metricStepper');
  const scaleEl = document.getElementById('metricScale');
  const numberEl = document.getElementById('metricNumber');
  const numberInput = document.getElementById('metricNumberInput');
  const valueEl = document.getElementById('metricValue');
  const hintEl = document.getElementById('metricStepHint');
  const minusBtn = document.getElementById('metricMinus');
  const plusBtn = document.getElementById('metricPlus');
  const cancelBtn = document.getElementById('metricCancel');
  const saveBtn = document.getElementById('metricSave');
  const scaleButtons = Array.from(document.querySelectorAll('.modal__scale-btn'));

  const weightStepperEl = document.getElementById('metricWeightStepper');
  const weightInput = document.getElementById('metricWeightInput');
  const weightMinusBtn = document.getElementById('metricWeightMinus');
  const weightPlusBtn = document.getElementById('metricWeightPlus');
  const weightHintEl = document.getElementById('metricWeightHint');

  let currentMetric = 'water';
  let currentValue = 0;

  function getConfig() {
    if (currentMetric === 'weight') {
      return {
        title: 'Вес',
        kind: 'weight',
        normalize: normalizeWeight,
        valueId: 'weightValue',
        metric: 'weight'
      };
    }
    if (currentMetric === 'sleep') {
      return {
        title: 'Сон',
        kind: 'stepper',
        step: 0.5,
        normalize: normalizeSleep,
        hint: (v) => `Шаг 30 мин · ${formatSleepHint(v)}`,
        valueId: 'sleepValue',
        metric: 'sleep'
      };
    }
    if (currentMetric === 'stress') {
      return {
        title: 'Стресс',
        kind: 'scale',
        normalize: clampStress,
        valueId: 'stressValue',
        metric: 'stress'
      };
    }
    return {
      title: 'Вода',
      kind: 'stepper',
      step: 0.25,
      normalize: normalizeWater,
      hint: () => 'Шаг 0.25',
      valueId: 'waterValue',
      metric: 'water'
    };
  }

  function updateView() {
    const cfg = getConfig();

    if (cfg.kind === 'scale') {
      scaleButtons.forEach(btn => {
        const v = Number(btn.getAttribute('data-stress'));
        btn.classList.toggle('modal__scale-btn--active', v === currentValue);
      });
      return;
    }

    if (cfg.kind === 'weight') {
      if (weightInput) weightInput.value = String(currentValue);
      return;
    }

    if (valueEl) valueEl.textContent = currentValue;
    if (hintEl) hintEl.textContent = cfg.hint(currentValue);
  }

  function openModal(metric) {
    currentMetric = (metric === 'sleep' || metric === 'stress' || metric === 'weight') ? metric : 'water';
    const cfg = getConfig();

    if (titleEl) titleEl.textContent = cfg.title;

    const valueElOnPage = document.getElementById(cfg.valueId);
    currentValue = cfg.normalize(valueElOnPage ? valueElOnPage.textContent : 0);

    if (stepperEl) stepperEl.hidden = true;
    if (hintEl) hintEl.hidden = true;
    if (scaleEl) scaleEl.hidden = true;
    if (numberEl) numberEl.hidden = true;
    if (weightStepperEl) weightStepperEl.hidden = true;
    if (weightHintEl) weightHintEl.hidden = true;

    if (cfg.kind === 'scale') {
      if (scaleEl) scaleEl.hidden = false;
    } else if (cfg.kind === 'weight') {
      if (weightStepperEl) weightStepperEl.hidden = false;
      if (weightHintEl) weightHintEl.hidden = false;
      if (weightInput) {
        setTimeout(() => {
          weightInput.focus();
          if (weightInput.select) {
            try { weightInput.select(); } catch (e) {}
          }
        }, 0);
      }
    } else {
      if (stepperEl) stepperEl.hidden = false;
      if (hintEl) hintEl.hidden = false;
    }

    updateView();

    modal.hidden = false;
    modal.removeAttribute('hidden');
    modal.style.display = 'flex';
    document.body.classList.add('no-scroll');
  }

  function closeModal() {
    modal.hidden = true;
    modal.setAttribute('hidden', '');
    modal.style.display = '';
    document.body.classList.remove('no-scroll');
  }

  document.addEventListener('click', (e) => {
    const trigger = e.target.closest('[data-metric]');
    if (!trigger) return;
    const metric = trigger.getAttribute('data-metric');
    if (metric === 'water' || metric === 'sleep' || metric === 'stress' || metric === 'weight') {
      e.preventDefault();
      openModal(metric);
    }
  });

  if (overlay) overlay.addEventListener('click', closeModal);
  if (cancelBtn) cancelBtn.addEventListener('click', closeModal);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !modal.hidden) closeModal();
  });

  if (minusBtn) {
    minusBtn.addEventListener('click', () => {
      const cfg = getConfig();
      if (cfg.kind !== 'stepper') return;
      currentValue = cfg.normalize(currentValue - cfg.step);
      updateView();
    });
  }

  if (plusBtn) {
    plusBtn.addEventListener('click', () => {
      const cfg = getConfig();
      if (cfg.kind !== 'stepper') return;
      currentValue = cfg.normalize(currentValue + cfg.step);
      updateView();
    });
  }

  if (weightInput) {
    weightInput.addEventListener('input', () => {
      const cfg = getConfig();
      if (cfg.kind !== 'weight') return;
      const n = Number(weightInput.value);
      if (Number.isFinite(n)) {
        currentValue = cfg.normalize(n);
      }
    });
  }

  if (weightMinusBtn) {
    weightMinusBtn.addEventListener('click', () => {
      const cfg = getConfig();
      if (cfg.kind !== 'weight') return;
      currentValue = cfg.normalize(currentValue - 0.5);
      updateView();
    });
  }

  if (weightPlusBtn) {
    weightPlusBtn.addEventListener('click', () => {
      const cfg = getConfig();
      if (cfg.kind !== 'weight') return;
      currentValue = cfg.normalize(currentValue + 0.5);
      updateView();
    });
  }

  scaleButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      const cfg = getConfig();
      if (cfg.kind !== 'scale') return;
      const v = Number(btn.getAttribute('data-stress'));
      if (Number.isFinite(v)) {
        currentValue = cfg.normalize(v);
        updateView();
      }
    });
  });

  if (saveBtn) {
    saveBtn.addEventListener('click', async () => {
      const cfg = getConfig();

      if (cfg.kind === 'scale' && (currentValue < 1 || currentValue > 5)) return;

      if (cfg.kind === 'weight' && weightInput) {
        currentValue = cfg.normalize(weightInput.value);
      }

      try {
        const userId = localStorage.getItem('userId');
        const response = await fetch('/api/user/metric', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: userId,
            metric: cfg.metric,
            value: currentValue
          })
        });

        if (!response.ok) {
          console.error('[metric] не удалось сохранить');
          return;
        }

        const serverData = await response.json().catch(() => null);
        closeModal();

        const freshUser = await loadUserById(userId);
        if (freshUser) {
          renderMetrics(freshUser.metrics);
        } else if (serverData && serverData.entry) {
          renderMetrics([serverData.entry]);
        } else {
          const valueElOnPage = document.getElementById(cfg.valueId);
          if (valueElOnPage) valueElOnPage.textContent = currentValue;
        }
      } catch (err) {
        console.error('[metric] ошибка сохранения:', err);
      }
    });
  }
}

// ============================================
// Toolbar
// ============================================
function initToolbar() {
  const items = document.querySelectorAll('.toolbar__item');
  if (!items.length) return;
  items.forEach(item => {
    item.addEventListener('click', (e) => {
      const href = item.getAttribute('href');
      if (!href || href === '#') {
        e.preventDefault();
        items.forEach(i => i.classList.remove('toolbar__item--active'));
        item.classList.add('toolbar__item--active');
      }
    });
  });
}

// ============================================
// Toolbar: переключение кнопок по роли
// ============================================
async function initToolbarRole() {
  const statsItem = document.getElementById('toolbarStats');
  const clientsItem = document.getElementById('toolbarClients');
  if (!statsItem && !clientsItem) return;

  try {
    const userId = localStorage.getItem('userId');
    if (!userId) return;
    const user = await loadUserById(userId);
    if (!user) return;

    const isTrainer = user.type === 'coach' || user.type === 'trainer';

    if (statsItem) statsItem.hidden = isTrainer;
    if (clientsItem) clientsItem.hidden = !isTrainer;
  } catch (e) {
    console.warn('[toolbar role] ошибка:', e);
  }
}

// ============================================
// Показать/скрыть пароль
// ============================================
function initPasswordToggles() {
  document.querySelectorAll('.auth-field__toggle').forEach(btn => {
    btn.addEventListener('click', () => {
      const targetId = btn.getAttribute('data-toggle');
      if (!targetId) return;
      const input = document.getElementById(targetId);
      if (!input) return;
      const isPassword = input.type === 'password';
      input.type = isPassword ? 'text' : 'password';
      btn.setAttribute('aria-label', isPassword ? 'Скрыть пароль' : 'Показать пароль');
    });
  });
}

// ============================================
// Dashboard
// ============================================
async function initDashboard() {
  if (!document.body.classList.contains('dashboard-page')) return;

  const auth = await checkAuth();
  if (!auth) return;

  const { user } = auth;

  if (user.gender === undefined || user.gender === null || user.gender === '') user.gender = 'man';
  if (user.purpose === undefined || user.purpose === null || user.purpose === '') user.purpose = 'maintenance';
  if (user.age === undefined || user.age === null || user.age === 0) user.age = 18;
  if (user.height === undefined || user.height === null || user.height === 0) user.height = 170;
  if (user.weight === undefined || user.weight === null || user.weight === 0) user.weight = 75;

  const nameEl = document.getElementById('userName');
  if (nameEl) {
    const fullName = `${user.first_name || ''} ${user.last_name || ''}`.trim();
    nameEl.textContent = fullName || 'Пользователь';
  }

  const avatarEl = document.getElementById('userAvatar');
  if (avatarEl) {
    avatarEl.src = user.photo || 'src/no_photo.png';
  }

  renderMetrics(user.metrics);

  const isTrainer = user.type === 'coach' || user.type === 'trainer';
  let couchCard = null;
  const allUsers = auth.users || [];

  if (isTrainer) {
    try {
      const resp = await fetch(`/api/couch?id=${encodeURIComponent(user.id)}&nocache=${Date.now()}`, { cache: 'no-store' });
      if (resp.ok) {
        couchCard = await resp.json();
      }
    } catch (e) {
      console.warn('[couch] не удалось загрузить карточку тренера:', e);
    }
  }

  function renderClientsForDate(isoDate) {
    const section = document.getElementById('clientsToday');
    const listEl = document.getElementById('clientsTodayList');
    const countEl = document.getElementById('clientsTodayCount');
    const emptyEl = document.getElementById('clientsTodayEmpty');

    if (!section || !listEl) return;

    if (!isTrainer) {
      section.hidden = true;
      return;
    }

    section.hidden = false;
    listEl.innerHTML = '';

    const matched = [];

    if (couchCard && Array.isArray(couchCard.clients)) {
      couchCard.clients.forEach(cl => {
        if (!cl || typeof cl !== 'object') return;
        const subscriptions = getClientSubscriptions(cl);

        for (let subIndex = 0; subIndex < subscriptions.length; subIndex++) {
          const sub = subscriptions[subIndex] || {};
          const visits = Array.isArray(sub.visits) ? sub.visits : [];
          const visitIndex = visits.findIndex(v => {
            if (!v || typeof v !== 'object' || !v.date) return false;
            const d = String(v.date).split(' ')[0];
            return d === isoDate;
          });

          if (visitIndex >= 0) {
            matched.push({ cl, subIndex, visitIndex });
            break;
          }
        }
      });
    }

    if (matched.length === 0) {
      if (emptyEl) emptyEl.hidden = false;
      if (countEl) countEl.textContent = '';
      return;
    }

    if (emptyEl) emptyEl.hidden = true;

    matched.forEach(({ cl, subIndex, visitIndex }) => {
      const clientUser = allUsers.find(u => String(u.id) === String(cl.client_id));
      const fullName = clientUser
        ? `${clientUser.first_name || ''} ${clientUser.last_name || ''}`.trim() || `Клиент #${cl.client_id}`
        : `${cl.first_name || ''} ${cl.last_name || ''}`.trim() || `Клиент #${cl.client_id}`;
      const photo = (clientUser && clientUser.photo) || cl.photo || 'src/no_photo.png';
      const phone = (clientUser && clientUser.phone) || cl.phone || '';

      const subscriptions = getClientSubscriptions(cl);
      const sub = subscriptions[subIndex] || {};
      const visits = Array.isArray(sub.visits) ? sub.visits : [];
      const visit = visits[visitIndex];

      const visitTime = visit ? (String(visit.date).split(' ')[1] || '') : '';
      const visitStatus = visit
        ? (visit.status === 'carried_out'
          ? 'done'
          : (visit.status === 'written_off' ? 'spent' : 'scheduled'))
        : '';

      const statusSymbol = visitStatus === 'done' ? '✔' : (visitStatus === 'spent' ? '✕' : '•');
      const statusClass = visitStatus === 'done'
        ? 'client-card__status--done'
        : (visitStatus === 'spent' ? 'client-card__status--spent' : 'client-card__status--scheduled');

      const card = document.createElement('div');
      card.className = 'client-card client-card--clickable';
      card.innerHTML = `
                <div class="client-card__avatar">
                    <img src="${photo}" alt="${fullName}">
                </div>
                <div class="client-card__info">
                    <span class="client-card__name">${fullName}</span>
                    <span class="client-card__meta">${phone}</span>
                </div>
                <div class="client-card__time">
                    ${visitTime ? `<span class="client-card__time-text">${visitTime}</span>` : ''}
                    ${visitStatus ? `<span class="client-card__status ${statusClass}">${statusSymbol}</span>` : ''}
                </div>
            `;

      card.addEventListener('click', () => {
        window.location.href = `client_profile.html?id=${encodeURIComponent(cl.client_id)}&openSub=${subIndex}&openVisit=${visitIndex}`;
      });

      listEl.appendChild(card);
    });
  }

  initDatePicker({
    daysId: 'dashboardDays',
    stripId: 'dashboardDaysStrip',
    prevId: 'dashboardPrevBtn',
    nextId: 'dashboardNextBtn',
    onDateChange: (isoDate) => {
      console.log('[dashboard] выбран день:', isoDate);
      if (isTrainer) {
        renderClientsForDate(isoDate);
      }
    }
  });

  if (isTrainer) {
    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const dd = String(today.getDate()).padStart(2, '0');
    renderClientsForDate(`${yyyy}-${mm}-${dd}`);
  }

  document.body.dataset.device = isMobileDevice() ? 'mobile' : 'desktop';
  document.body.dataset.userType = user.type || 'client';
  if (!isTrainer) {
    var daysEl = document.getElementById('dashboardDays');
    if (daysEl) daysEl.hidden = true;
  }
}

// ============================================
// Профиль (profile.html)
// ============================================
function initProfile() {
  if (!document.body.classList.contains('profile-page')) return;

  const GENDER_LABELS = { man: 'Мужской', woman: 'Женский' };
  const PURPOSE_LABELS = { maintenance: 'Поддержание', loss: 'Похудение', gain: 'Набор массы' };

  const FIELD_TITLES = {
    gender: 'Пол',
    age: 'Возраст',
    height: 'Рост',
    purpose: 'Цель',
    phone: 'Номер телефона',
    social: 'Соц. сеть',
    couch: 'Код тренера'
  };

  const avatarEl = document.getElementById('profileAvatar');
  const fullNameEl = document.getElementById('profileFullName');
  const genderLabelEl = document.getElementById('profileGenderLabel');
  const errorEl = document.getElementById('profileError');
  const photoInput = document.getElementById('profilePhotoInput');

  const modal = document.getElementById('profileModal');
  const modalOverlay = document.getElementById('profileModalOverlay');
  const modalTitle = document.getElementById('profileModalTitle');
  const modalInput = document.getElementById('profileModalInput');
  const modalSelect = document.getElementById('profileModalSelect');
  const modalHint = document.getElementById('profileModalHint');
  const modalCancel = document.getElementById('profileModalCancel');
  const modalSave = document.getElementById('profileModalSave');

  const valueEls = {
    gender: document.getElementById('profileGenderValue'),
    age: document.getElementById('profileAgeValue'),
    height: document.getElementById('profileHeightValue'),
    purpose: document.getElementById('profilePurposeValue'),
    phone: document.getElementById('profilePhoneValue'),
    social: document.getElementById('profileSocialValue'),
    couch: document.getElementById('profileCouchValue')
  };

  const couchRow = document.getElementById('profileCouchRow');
  const couchLabel = document.getElementById('profileCouchLabel');

  let currentUser = null;
  let editingField = null;
  let editingType = 'text';

  function renderProfile(user) {
    currentUser = user;

    const fullName = `${user.first_name || ''} ${user.last_name || ''}`.trim() || 'Пользователь';
    if (fullNameEl) fullNameEl.textContent = fullName;

    const gender = user.gender || 'man';
    if (genderLabelEl) genderLabelEl.textContent = GENDER_LABELS[gender] || gender;

    if (avatarEl) avatarEl.src = user.photo || 'src/no_photo.png';

    if (valueEls.gender) valueEls.gender.textContent = GENDER_LABELS[gender] || gender;
    if (valueEls.age) valueEls.age.textContent = user.age ? String(user.age) : '—';
    if (valueEls.height) valueEls.height.textContent = user.height ? `${user.height} см` : '—';
    if (valueEls.purpose) valueEls.purpose.textContent = PURPOSE_LABELS[user.purpose] || (user.purpose || '—');
    if (valueEls.phone) valueEls.phone.textContent = user.phone || '—';
    if (valueEls.social) valueEls.social.textContent = user.social || '—';
    if (valueEls.couch) valueEls.couch.textContent = user.couch || '—';
  }
  async function renderTrainerPlansLink(user) {
    const link = document.getElementById('trainerPlansLink');
    const countEl = document.getElementById('trainerPlansCount');
    if (!link || !countEl) return;

    const isTrainer = user.type === 'coach' || user.type === 'trainer';
    if (!isTrainer) {
      link.hidden = true;
      return;
    }

    try {
      const resp = await fetch(`/api/work-plans?author_id=${encodeURIComponent(user.id)}&nocache=${Date.now()}`, { cache: 'no-store' });
      if (!resp.ok) { link.hidden = true; return; }
      const plans = await resp.json();
      const count = Array.isArray(plans) ? plans.length : 0;
      countEl.textContent = String(count);
      link.hidden = false;
    } catch (e) {
      link.hidden = true;
    }
  }
  async function renderTrainerCode(user) {
    const isTrainer = user.type === 'coach' || user.type === 'trainer';
    if (!isTrainer) return;

    try {
      const resp = await fetch(`/api/couch?id=${encodeURIComponent(user.id)}&nocache=${Date.now()}`, { cache: 'no-store' });
      if (resp.ok) {
        const card = await resp.json();
        if (card && card.code && valueEls.couch) {
          valueEls.couch.textContent = String(card.code).toUpperCase();
        }
      }
    } catch (e) {
      console.warn('[profile] не удалось загрузить код тренера:', e);
    }
  }

  function loadProfile() {
    return checkAuth().then(auth => {
      if (!auth) return;
      renderProfile(auth.user);
      renderTrainerPlansLink(auth.user);
      renderTrainerCode(auth.user);
    });
  }

  async function saveField(field, value) {
    if (!currentUser || !field) return;

    try {
      const payload = { id: currentUser.id };
      payload[field] = value;

      const response = await fetch('/api/user/profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      let data = null;
      try { data = await response.json(); } catch (err) {}

      if (!response.ok) {
        if (errorEl) errorEl.textContent = (data && data.error) || 'Не удалось сохранить';
        return;
      }

      if (errorEl) errorEl.textContent = '';
      await loadProfile();
    } catch (err) {
      console.error('[profile] ошибка сохранения:', err);
      if (errorEl) errorEl.textContent = 'Сервер недоступен';
    }
  }

  function getOptionsForField(field) {
    if (field === 'gender') {
      return [
        { value: 'man', label: 'Мужской' },
        { value: 'woman', label: 'Женский' }
      ];
    }
    if (field === 'purpose') {
      return [
        { value: 'maintenance', label: 'Поддержание' },
        { value: 'loss', label: 'Похудение' },
        { value: 'gain', label: 'Набор массы' }
      ];
    }
    return [];
  }

  function openProfileModal(field, type) {
    if (!currentUser || !modal) return;

    editingField = field;
    editingType = type;

    if (modalTitle) modalTitle.textContent = FIELD_TITLES[field] || field;

    if (modalInput) {
      modalInput.hidden = true;
      modalInput.value = '';
    }
    if (modalSelect) {
      modalSelect.hidden = true;
      modalSelect.innerHTML = '';
    }
    if (modalHint) {
      modalHint.hidden = true;
      modalHint.textContent = '';
    }

    if (type === 'select') {
      if (modalSelect) {
        const options = getOptionsForField(field);
        const raw = currentUser[field] != null ? currentUser[field] : '';
        options.forEach(opt => {
          const o = document.createElement('option');
          o.value = opt.value;
          o.textContent = opt.label;
          if (String(opt.value) === String(raw)) o.selected = true;
          modalSelect.appendChild(o);
        });
        modalSelect.hidden = false;
        setTimeout(() => modalSelect.focus(), 0);
      }
    } else {
      if (modalInput) {
        modalInput.hidden = false;

        if (field === 'phone') {
          modalInput.type = 'tel';
          modalInput.value = formatPhoneInput(currentUser.phone || '');
          modalInput.placeholder = '+7 (___) ___-__-__';
          if (modalHint) {
            modalHint.hidden = false;
            modalHint.textContent = 'Формат: +7 (999) 123-45-67';
          }
        } else {
          modalInput.type = type === 'number' ? 'number' : 'text';
          modalInput.value = currentUser[field] != null ? String(currentUser[field]) : '';
          modalInput.placeholder = '';
          if (type === 'number') modalInput.step = '1';
        }

        setTimeout(() => modalInput.focus(), 0);
      }
    }

    modal.hidden = false;
    modal.removeAttribute('hidden');
    modal.style.display = 'flex';
    document.body.classList.add('no-scroll');
  }

  function closeProfileModal() {
    if (!modal) return;
    modal.hidden = true;
    modal.setAttribute('hidden', '');
    modal.style.display = '';
    document.body.classList.remove('no-scroll');
    editingField = null;
  }

  document.querySelectorAll('.profile-row').forEach(row => {
    row.addEventListener('click', () => {
      const field = row.getAttribute('data-field');
      const type = row.getAttribute('data-type') || 'text';

      const isTrainer = currentUser && (currentUser.type === 'coach' || currentUser.type === 'trainer');
      if (field === 'couch' && isTrainer) {
        return;
      }

      openProfileModal(field, type);
    });
  });

  if (modalOverlay) modalOverlay.addEventListener('click', closeProfileModal);
  if (modalCancel) modalCancel.addEventListener('click', closeProfileModal);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && modal && !modal.hidden) {
      closeProfileModal();
    }
  });

  if (modalInput) {
    modalInput.addEventListener('input', () => {
      if (editingField === 'phone') {
        modalInput.value = formatPhoneInput(modalInput.value);
        try {
          modalInput.setSelectionRange(modalInput.value.length, modalInput.value.length);
        } catch (e) {}
      }
    });
  }

  if (modalSave) {
    modalSave.addEventListener('click', async () => {
      if (!editingField) return;

      const field = editingField;
      const type = editingType;

      let newValue;

      if (type === 'select') {
        newValue = modalSelect ? modalSelect.value : '';
      } else {
        const raw = modalInput ? modalInput.value : '';

        if (field === 'phone') {
          newValue = normalizePhoneForSave(raw);
        } else if (type === 'number') {
          const n = Number(raw);
          newValue = Number.isFinite(n) ? n : 0;
        } else {
          newValue = String(raw || '').trim();
        }
      }

      closeProfileModal();
      await saveField(field, newValue);
    });
  }

  if (photoInput) {
    photoInput.addEventListener('change', () => {
      const file = photoInput.files && photoInput.files[0];
      if (!file) return;

      if (!file.type.startsWith('image/')) {
        if (errorEl) errorEl.textContent = 'Выберите изображение';
        return;
      }

      if (file.size > 5 * 1024 * 1024) {
        if (errorEl) errorEl.textContent = 'Файл слишком большой (максимум 5 МБ)';
        return;
      }

      const reader = new FileReader();
      reader.onload = async (ev) => {
        const dataUrl = ev.target.result;

        try {
          const userId = localStorage.getItem('userId');
          const response = await fetch('/api/user/photo', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: userId, photo: dataUrl })
          });

          let data = null;
          try { data = await response.json(); } catch (err) {}

          if (!response.ok) {
            if (errorEl) errorEl.textContent = (data && data.error) || 'Ошибка сохранения фото';
            return;
          }

          if (avatarEl) avatarEl.src = data.photo || (dataUrl);
          await loadProfile();
        } catch (err) {
          console.error('[profile] ошибка фото:', err);
          if (errorEl) errorEl.textContent = 'Сервер недоступен';
        }
      };
      reader.readAsDataURL(file);
    });
  }

  loadProfile();
}

// ============================================
// Статистика — выбор дня + график веса
// ============================================
function initStatistics() {
  if (!document.body.classList.contains('stats-page')) return;

  const weightSvg = document.getElementById('statsWeightSvg');

  initDatePicker({
    daysId: 'statsDays',
    stripId: 'statsDaysStrip',
    prevId: 'statsPrevBtn',
    nextId: 'statsNextBtn',
    onDateChange: (isoDate) => {
      console.log('[stats] выбран день:', isoDate);
    }
  });

  function renderWeightChart(user) {
    if (!weightSvg) return;

    const width = 600;
    const height = 200;
    const padLeft = 48;
    const padRight = 20;
    const padTop = 20;
    const padBottom = 36;

    const chartW = width - padLeft - padRight;
    const chartH = height - padTop - padBottom;

    let pointsData = [];
    if (Array.isArray(user.metrics)) {
      pointsData = user.metrics
        .filter(m => m && typeof m === 'object' && m.date && m.weight !== undefined && m.weight !== null)
        .map(m => ({ date: String(m.date), value: Number(m.weight) }))
        .filter(p => Number.isFinite(p.value));
    }

    pointsData.sort((a, b) => String(a.date).localeCompare(String(b.date)));

    if (pointsData.length === 0) {
      weightSvg.innerHTML = `<text x="${width / 2}" y="${height / 2}" fill="rgba(255,255,255,0.4)" font-size="14" text-anchor="middle">Нет данных о весе</text>`;
      return;
    }

    const values = pointsData.map(p => p.value);
    let minV = Math.min(...values);
    let maxV = Math.max(...values);

    if (minV === maxV) {
      minV -= 1;
      maxV += 1;
    } else {
      const pad = (maxV - minV) * 0.15;
      minV -= pad;
      maxV += pad;
    }

    const points = pointsData.map((p, i) => {
      const x = padLeft + (pointsData.length === 1
        ? chartW / 2
        : (i / (pointsData.length - 1)) * chartW);
      const y = padTop + chartH - ((p.value - minV) / (maxV - minV)) * chartH;
      return { x, y, ...p };
    });

    let svg = '';

    const gridLines = 4;
    for (let i = 0; i <= gridLines; i++) {
      const y = padTop + (i / gridLines) * chartH;
      const val = (maxV - (i / gridLines) * (maxV - minV)).toFixed(1);
      svg += `<line x1="${padLeft}" y1="${y}" x2="${width - padRight}" y2="${y}" stroke="rgba(255,255,255,0.07)" stroke-width="1"/>`;
      svg += `<text x="${padLeft - 8}" y="${y + 4}" fill="rgba(255,255,255,0.45)" font-size="11" text-anchor="end">${val}</text>`;
    }

    const maxLabels = 6;
    const step = Math.max(1, Math.ceil(points.length / maxLabels));
    points.forEach((p, i) => {
      if (i % step === 0 || i === points.length - 1) {
        const label = p.date.slice(5);
        svg += `<text x="${p.x}" y="${height - 12}" fill="rgba(255,255,255,0.45)" font-size="11" text-anchor="middle">${label}</text>`;
      }
    });

    if (points.length > 1) {
      const d = points.map((p, i) => (i === 0 ? `M ${p.x} ${p.y}` : `L ${p.x} ${p.y}`)).join(' ');
      svg += `<path d="${d}" fill="none" stroke="#FF0000" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>`;
    }

    points.forEach(p => {
      svg += `<circle cx="${p.x}" cy="${p.y}" r="4" fill="#141823" stroke="#FF0000" stroke-width="2.5"/>`;
      svg += `<text x="${p.x}" y="${p.y - 10}" fill="#ffffff" font-size="11" text-anchor="middle">${p.value}</text>`;
    });

    svg += `<text x="${width - padRight}" y="${padTop - 4}" fill="rgba(255,255,255,0.45)" font-size="11" text-anchor="end">Вес, кг</text>`;

    weightSvg.innerHTML = svg;
  }

  checkAuth().then(auth => {
    if (!auth) return;
    renderWeightChart(auth.user);
  });
}
// ============================================
// Мои тренировки (work_plan_list.html)
// ============================================
async function initWorkPlanListPage() {
  if (!document.body.classList.contains('work-plan-page')) return;

  const listEl = document.getElementById('workPlanList');
  const emptyEl = document.getElementById('workPlanEmpty');
  if (!listEl) return;

  const auth = await checkAuth();
  if (!auth) return;

  const { user } = auth;
  const isTrainer = user.type === 'coach' || user.type === 'trainer';
  if (!isTrainer) {
    window.location.href = 'profile.html';
    return;
  }

  let plans = [];
  try {
    const resp = await fetch(`/api/work-plans?author_id=${encodeURIComponent(user.id)}&nocache=${Date.now()}`, { cache: 'no-store' });
    if (resp.ok) {
      const data = await resp.json();
      plans = Array.isArray(data) ? data : [];
    }
  } catch (e) {
    console.warn('[work-plan-list] ошибка загрузки:', e);
  }

  listEl.innerHTML = '';

  if (plans.length === 0) {
    if (emptyEl) emptyEl.hidden = false;
    return;
  }
  if (emptyEl) emptyEl.hidden = true;

  plans.forEach(plan => {
    const title = plan.title || 'Тренировка';
    const count = plan.exercise_count != null ? plan.exercise_count : 0;

    const item = document.createElement('a');
    item.className = 'work-plan-item';
    item.href = `work_plan.html?id=${encodeURIComponent(plan.id_plan)}`;

    item.innerHTML = `
      <span class="work-plan-item__title">${escapeHtml(title)}</span>
      <span class="work-plan-item__count">${count} упр.</span>
    `;

    listEl.appendChild(item);
  });
}
// ============================================
// Клиенты (clients.html)
// ============================================
async function initClientsPage() {
  if (!document.body.classList.contains('clients-page')) return;

  const listEl = document.getElementById('clientsList');
  const emptyEl = document.getElementById('clientsEmpty');
  if (!listEl) return;

  const auth = await checkAuth();
  if (!auth) return;

  const { user, users } = auth;
  const isTrainer = user.type === 'coach' || user.type === 'trainer';

  let clients = [];

  if (isTrainer) {
    try {
      const resp = await fetch(`/api/couch?id=${encodeURIComponent(user.id)}&nocache=${Date.now()}`, { cache: 'no-store' });
      if (resp.ok) {
        const couchCard = await resp.json();
        if (couchCard && Array.isArray(couchCard.clients)) {
          clients = couchCard.clients.map(cl => {
            const u = users.find(x => String(x.id) === String(cl.client_id));
            return u || cl;
          });
        }
      }
    } catch (e) {
      console.warn('[clients] не удалось загрузить карточку тренера:', e);
    }
  }

  listEl.innerHTML = '';

  if (clients.length === 0) {
    if (emptyEl) emptyEl.hidden = false;
    return;
  }

  if (emptyEl) emptyEl.hidden = true;

  clients.forEach(client => {
    const id = client.id !== undefined ? client.id : client.client_id;
    const fullName = `${client.first_name || ''} ${client.last_name || ''}`.trim() || 'Клиент';
    const photo = client.photo || 'src/no_photo.png';

    const card = document.createElement('a');
    card.className = 'clients-card';
    card.href = `client_profile.html?id=${encodeURIComponent(id)}`;

    card.innerHTML = `
            <div class="clients-card__avatar">
                <img src="${photo}" alt="${fullName}">
            </div>
            <div class="clients-card__info">
                <span class="clients-card__name">${fullName}</span>
                <span class="clients-card__meta">${client.phone || ''}</span>
            </div>
        `;

    listEl.appendChild(card);
  });
}
















// ============================================
// Чаты с клиентами (chats.html)
// ============================================
// ============ ЧАТЫ ============

async function loadChats() {
  try {
    const resp = await fetch(`/api/chats?nocache=${Date.now()}`, { cache: 'no-store' });
    if (!resp.ok) return [];
    const data = await resp.json();
    return Array.isArray(data) ? data : [];
  } catch (e) {
    console.warn('[chats] не удалось загрузить чаты с сервера:', e);
    return [];
  }
}

// Отправка сообщения: сервер запишет его в chats.json и вернёт сохранённый вариант.
async function sendChatMessage(sender, recipient, text) {
  const resp = await fetch('/api/chat/send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sender: sender, recipient: recipient, message: text })
  });
  if (!resp.ok) {
    throw new Error('Сервер не принял сообщение');
  }
  return await resp.json();
}

// Экранируем текст, чтобы введённое сообщение не сломало разметку страницы.
function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatChatTime(value) {
  if (!value) return '';
  const d = new Date(value);
  return isNaN(d) ? String(value)
    : d.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}


function countUnread(chat, me) {
  return (chat.messages || []).filter(
    (m) => String(m.sender) !== String(me.id) && m.read === false
  ).length;
}


function messageHtml(msg, meId) {
  const text = msg.message || msg.mesagge || '';
  const mine = String(msg.sender) === String(meId);

  let mediaHtml = '';
  if (msg.media) {
    const src = typeof msg.media === 'string' ? msg.media : (msg.media.url || '');
    if (/\.(png|jpe?g|gif|webp|svg|avif)$/i.test(src)) {
      mediaHtml = `<img class="chat-msg__media" src="${escapeHtml(src)}" alt="вложение">`;
    } else if (/\.(mp4|webm|ogg)$/i.test(src)) {
      mediaHtml = `<video class="chat-msg__media" src="${escapeHtml(src)}" controls></video>`;
    } else if (src) {
      mediaHtml = `<a class="chat-msg__file" href="${escapeHtml(src)}" target="_blank">📎 Файл</a>`;
    }
  }

  return `
        <div class="chat-msg ${mine ? 'chat-msg--mine' : ''}">
            ${mediaHtml}
            <div class="chat-msg__text">${escapeHtml(text)}</div>
            <div class="chat-msg__time">${formatChatTime(msg.date)}</div>
        </div>`;
}

async function openChat(clientId) {
  const listEl = document.getElementById('chatsList');
  if (!listEl) return;

  const auth = await checkAuth();
  if (!auth) return;

  const { user, users } = auth;

  const chatsArr = await loadChats();
  const chat = chatsArr.find(c =>
    (String(c.interlocutor_1) === String(user.id) && String(c.interlocutor_2) === String(clientId)) ||
    (String(c.interlocutor_1) === String(clientId) && String(c.interlocutor_2) === String(user.id))
  );

  const person = users.find(x => String(x.id) === String(clientId)) || {};
  const fullName = `${person.first_name || ''} ${person.last_name || ''}`.trim() || 'Клиент';
  const photo = person.photo || 'src/no_photo.png';

  // Теперь сообщения приходят только с сервера — из chats.json.
  const messages = chat && Array.isArray(chat.messages) ? [...chat.messages] : [];
  messages.sort((a, b) => new Date(a.date) - new Date(b.date));

  // Скрытие тулбара при открытии переписки
  const toolbar = document.getElementById('toolbar');
  if (toolbar) toolbar.hidden = true;

  listEl.innerHTML = `
        <a class="chat-back" href="chats.html">← Все чаты</a>
        <div class="chat-header">
            <div class="chats-card__avatar"><img src="${escapeHtml(photo)}" alt="${escapeHtml(fullName)}"></div>
            <span class="chats-card__name">${escapeHtml(fullName)}</span>
        </div>
        <div class="chat-messages" id="chatMessages"></div>
        <form class="chat-form" id="chatForm">
            <input type="text" id="chatInput" placeholder="Сообщение..." autocomplete="off">
            <button type="submit">Отправить</button>
        </form>
    `;

  const msgEl = document.getElementById('chatMessages');
  const render = () => {
    msgEl.innerHTML = messages.length
      ? messages.map(m => messageHtml(m, user.id)).join('')
      : '<div class="chat-empty-msg">Сообщений пока нет — напишите первым</div>';
    msgEl.scrollTop = msgEl.scrollHeight;
  };
  render();

  document.getElementById('chatForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = document.getElementById('chatInput');
    const text = input.value.trim();
    if (!text) return;

    const submitBtn = e.target.querySelector('button');
    if (submitBtn) submitBtn.disabled = true;
    try {
      const saved = await sendChatMessage(user.id, clientId, text);
      messages.push(saved);
      input.value = '';
      render();
    } catch (err) {
      console.error('[chats] не удалось отправить сообщение:', err);
      alert('Не удалось отправить сообщение. Убедитесь, что запущен python-сервер.');
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });
}

async function renderChatList() {
  console.log('[chats] renderChatList запущен');
  const listEl = document.getElementById('chatsList');
  const emptyEl = document.getElementById('chatsEmpty');

  //Появление чата, если тот был скрыт
  const toolbar = document.getElementById('toolbar');
  if (toolbar) toolbar.hidden = false;

  if (!listEl) {
    console.warn('[chats] нет элемента #chatsList');
    return;
  }

  const auth = await checkAuth();
  if (!auth) return;

  const { user, users } = auth;
  const isTrainer = user.type === 'coach' || user.type === 'trainer';

  let interlocutors = [];
  if (isTrainer) {
    try {
      const resp = await fetch(`/api/couch?id=${encodeURIComponent(user.id)}&nocache=${Date.now()}`, { cache: 'no-store' });
      if (resp.ok) {
        const couchCard = await resp.json();
        if (couchCard && Array.isArray(couchCard.clients)) {
          interlocutors = couchCard.clients.map(cl => {
            const u = users.find(x => String(x.id) === String(cl.client_id));
            return u || cl;
          });
        }
      }
    } catch (e) {
      console.warn('[chats] не удалось загрузить карточку тренера:', e);
    }
  }

  const chatsArr = await loadChats();
  const chatByOther = {};
  chatsArr.forEach(chat => {
    const me1 = String(chat.interlocutor_1) === String(user.id);
    const me2 = String(chat.interlocutor_2) === String(user.id);
    if (!me1 && !me2) return;
    const otherId = me1 ? chat.interlocutor_2 : chat.interlocutor_1;
    chatByOther[String(otherId)] = chat;
  });

  if (interlocutors.length === 0) {
    interlocutors = Object.keys(chatByOther).map(id => {
      const u = users.find(x => String(x.id) === String(id));
      return u || { id: id };
    });
  }

  console.log('[chats] собеседников для отрисовки:', interlocutors.length, interlocutors);

  listEl.innerHTML = '';
  if (interlocutors.length === 0) {
    if (emptyEl) emptyEl.hidden = false;
    return;
  }
  if (emptyEl) emptyEl.hidden = true;

  interlocutors.forEach(person => {
    const id = person.id !== undefined ? person.id : person.client_id;
    const chat = chatByOther[String(id)];
    const msgs = chat && Array.isArray(chat.messages) ? chat.messages : [];
    const last = msgs[msgs.length - 1] || null;

    const fullName = `${person.first_name || ''} ${person.last_name || ''}`.trim() || 'Клиент';
    const photo = person.photo || 'src/no_photo.png';
    const text = last ? (last.message || last.mesagge || 'Вложение') : 'Нет сообщений';
    const time = last ? formatChatTime(last.date) : '';

    const card = document.createElement('a');
    card.className = 'chats-card';
    card.href = `chats.html?client=${encodeURIComponent(id)}`;

    card.innerHTML = `
            <div class="chats-card__avatar">
                <img src="${escapeHtml(photo)}" alt="${escapeHtml(fullName)}">
            </div>
            <div class="chats-card__info">
                <span class="chats-card__name">${escapeHtml(fullName)}</span>
                <span class="chats-card__meta">${escapeHtml(text)}</span>
            </div>
            <div class="chats-card__time">${escapeHtml(time)}</div>
        `;

    listEl.appendChild(card);
  });

  console.log('[chats] карточек отрисовано:', interlocutors.length);
}

async function initChatsPage() {
  console.log('[chats] init запущен');
  if (!document.body.classList.contains('chats-page')) return;

  const clientId = new URLSearchParams(location.search).get('client');
  console.log('[chats] clientId из адреса:', clientId);

  if (clientId) {
    await openChat(clientId);
  } else {
    await renderChatList();
  }
}










// ============================================
// Поиск тренера клиента и отправка сообщения в чат
// ============================================
async function findTrainerIdByClient(clientUser) {
  if (!clientUser || !clientUser.couch) return null;
  const code = String(clientUser.couch || '').trim().toUpperCase();
  if (!code) return null;

  try {
    const usersResp = await fetch('/api/users?nocache=' + Date.now(), { cache: 'no-store' });
    if (usersResp.ok) {
      const users = await usersResp.json();
      if (Array.isArray(users)) {
        const trainer = users.find(u =>
          u && (u.type === 'coach' || u.type === 'trainer') &&
          String(u.couch || '').trim().toUpperCase() === code
        );
        if (trainer && trainer.id != null) return trainer.id;
      }
    }
  } catch (e) {}

  // fallback: через couch_db по коду
  try {
    const couchResp = await fetch('/api/couch/by-code?code=' + encodeURIComponent(code) + '&nocache=' + Date.now(), { cache: 'no-store' });
    if (couchResp.ok) {
      const card = await couchResp.json();
      if (card && card.couch_id != null) return card.couch_id;
    }
  } catch (e) {}

  return null;
}

async function sendMessageToTrainer(clientUser, text) {
  if (!clientUser || !text) return false;
  const trainerId = await findTrainerIdByClient(clientUser);
  if (trainerId == null) return false;

  try {
    const resp = await fetch('/api/chat/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sender: clientUser.id,
        recipient: trainerId,
        message: text
      })
    });
    return resp.ok;
  } catch (e) {
    console.warn('[chat] не удалось отправить сообщение тренеру:', e);
    return false;
  }
}

// ============================================
// Замеры тела (statistics.html)
// ============================================
function initMeteringBlock() {
  const isClientProfile = document.body.classList.contains('client-profile-page');
  const isStats = document.body.classList.contains('stats-page');
  if (!isClientProfile && !isStats) return;

  const section = document.getElementById('clientMeteringSection');
  const block = document.getElementById('clientMeteringBlock');
  if (!section || !block) return;

  // clientId: на client_profile — из URL, на statistics — из localStorage
  let clientId = null;
  if (isClientProfile) {
    const params = new URLSearchParams(window.location.search);
    clientId = params.get('id');
  } else {
    clientId = localStorage.getItem('userId');
  }
  if (!clientId) return;

  const FIELDS = [
    ['chest', 'Грудь', 'см'],
    ['waist', 'Талия', 'см'],
    ['butt', 'Попа', 'см'],
    ['shoulder', 'Плечо', 'см'],
    ['thigh', 'Бедро', 'см'],
    ['calves', 'Икры', 'см'],
    ['neck', 'Шея', 'см'],
    ['wrist', 'Запястье', 'см'],
    ['weight', 'Вес', 'кг']
  ];

  const elName = document.getElementById('meteringCurrentLabel');
  const elDate = document.getElementById('meteringLastDate');
  const elValue = document.getElementById('meteringLastValue');
  const elUnit = document.getElementById('meteringLastUnit');
  const elDelta = document.getElementById('meteringDelta');
  const elChart = document.getElementById('meteringChart');
  const elList = document.getElementById('meteringList');
  const openBtn = document.getElementById('meteringOpenBtn');

  const modal = document.getElementById('meteringModal');
  const overlay = document.getElementById('meteringOverlay');
  const dateInput = document.getElementById('meteringDateInput');
  const weightInput = document.getElementById('meteringWeightInput');
  const saveBtn = document.getElementById('meteringSave');
  const cancelBtn = document.getElementById('meteringCancel');
  const errorEl = document.getElementById('meteringError');

  const inputs = {
    chest: document.getElementById('meterChest'),
    waist: document.getElementById('meterWaist'),
    butt: document.getElementById('meterButt'),
    shoulder: document.getElementById('meterShoulder'),
    thigh: document.getElementById('meterThigh'),
    calves: document.getElementById('meterCalves'),
    neck: document.getElementById('meterNeck'),
    wrist: document.getElementById('meterWrist'),
    weight: weightInput
  };

  let metering = [];
  let selectedKey = 'waist';

  function getClient() {
    return fetch(`/api/client?id=${encodeURIComponent(clientId)}&nocache=${Date.now()}`, { cache: 'no-store' })
      .then(r => r.ok ? r.json() : null)
      .then(data => {
        if (!data) return null;
        return data.client;
      })
      .catch(() => null);
  }

  function pad2(n) { return n < 10 ? '0' + n : '' + n; }

  function formatDateRu(iso) {
    const parts = String(iso || '').split('-');
    if (parts.length !== 3) return iso || '';
    return `${parts[2]}.${parts[1]}.${parts[0]}`;
  }

  // сортировка записей по дате
  function sortedMetering() {
    return [...metering]
      .filter(m => m && typeof m === 'object' && m.date)
      .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  }

  function getFieldValue(entry, key) {
    if (!entry || entry[key] === undefined || entry[key] === null) return null;
    const n = Number(entry[key]);
    return Number.isFinite(n) ? n : null;
  }

  function smoothPath(pts) {
    if (pts.length === 0) return '';
    if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
    let d = `M ${pts[0].x} ${pts[0].y}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i - 1] || pts[i];
      const p1 = pts[i];
      const p2 = pts[i + 1];
      const p3 = pts[i + 2] || p2;
      const cp1x = p1.x + (p2.x - p0.x) / 6;
      const cp1y = p1.y + (p2.y - p0.y) / 6;
      const cp2x = p2.x - (p3.x - p1.x) / 6;
      const cp2y = p2.y - (p3.y - p1.y) / 6;
      d += ` C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${p2.x} ${p2.y}`;
    }
    return d;
  }

  function renderChart(key) {
    const field = FIELDS.find(f => f[0] === key);
    const unit = field ? field[2] : 'см';

    const points = sortedMetering()
      .map(m => ({ date: m.date, value: getFieldValue(m, key) }))
      .filter(p => p.value !== null);

    if (elName) elName.textContent = field ? field[1] : key;
    if (elUnit) elUnit.textContent = unit;
    if (elDelta) elDelta.textContent = '';

    if (points.length === 0) {
      if (elDate) elDate.textContent = '';
      if (elValue) elValue.textContent = '—';
      if (elChart) elChart.innerHTML = '<div class="metering-block__empty">Нет данных</div>';
      return;
    }

    const last = points[points.length - 1];
    if (elDate) elDate.textContent = formatDateRu(last.date);
    if (elValue) elValue.textContent = String(last.value);

    // Дельта от предыдущего замера
    if (points.length >= 2 && elDelta) {
      const prev = points[points.length - 2];
      const diff = Math.round((last.value - prev.value) * 10) / 10;
      const sign = diff > 0 ? '+' : '';
      elDelta.textContent = `${sign}${diff} ${unit} с ${formatDateRu(prev.date)}`;
    }

    // SVG-график
    if (!elChart) return;
    const W = 600, H = 200;
    const padL = 44, padR = 16, padT = 18, padB = 30;
    const chartW = W - padL - padR;
    const chartH = H - padT - padB;

    let values = points.map(p => p.value);
    let minV = Math.min(...values);
    let maxV = Math.max(...values);
    if (minV === maxV) { minV -= 1; maxV += 1; }
    else { const pad = (maxV - minV) * 0.15; minV -= pad; maxV += pad; }

    const pts = points.map((p, i) => {
      const x = padL + (points.length === 1 ? chartW / 2 : (i / (points.length - 1)) * chartW);
      const y = padT + chartH - ((p.value - minV) / (maxV - minV)) * chartH;
      return { x, y, ...p };
    });

    const gradId = 'meteringGrad_' + key;
    const glowId = 'meteringGlow_' + key;

    let svg = `
      <defs>
        <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#FF0000" stop-opacity="0.35"/>
          <stop offset="100%" stop-color="#FF0000" stop-opacity="0"/>
        </linearGradient>
        <filter id="${glowId}" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="4" result="blur"/>
        </filter>
      </defs>
    `;

    // Сетка (пунктир, деликатная)
    const gridLines = 4;
    for (let i = 0; i <= gridLines; i++) {
      const y = padT + (i / gridLines) * chartH;
      const val = (maxV - (i / gridLines) * (maxV - minV)).toFixed(1);
      svg += `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="rgba(255,255,255,0.06)" stroke-width="1" stroke-dasharray="4 4"/>`;
      svg += `<text x="${padL - 8}" y="${y + 4}" fill="rgba(255,255,255,0.4)" font-size="10" text-anchor="end">${val}</text>`;
    }

    // Подписи дат
    const maxLabels = 5;
    const step = Math.max(1, Math.ceil(points.length / maxLabels));
    pts.forEach((p, i) => {
      if (i % step === 0 || i === points.length - 1) {
        const label = String(p.date).slice(5);
        svg += `<text x="${p.x}" y="${H - 10}" fill="rgba(255,255,255,0.45)" font-size="11" text-anchor="middle">${label}</text>`;
      }
    });

    // Плавная линия
    const linePath = smoothPath(pts);

    // Градиентная заливка под линией
    if (pts.length > 1) {
      const area = linePath + ` L ${pts[pts.length - 1].x} ${padT + chartH} L ${pts[0].x} ${padT + chartH} Z`;
      svg += `<path d="${area}" fill="url(#${gradId})"/>`;
      // Свечение
      svg += `<path d="${linePath}" fill="none" stroke="#FF0000" stroke-width="7" stroke-opacity="0.25" filter="url(#${glowId})"/>`;
      // Линия
      svg += `<path d="${linePath}" fill="none" stroke="#FF0000" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>`;
    }

    // Точки
    pts.forEach((p, i) => {
      const isLast = i === pts.length - 1;
      svg += `<circle cx="${p.x}" cy="${p.y}" r="4" fill="#141823" stroke="#FF0000" stroke-width="2.5"/>`;
      svg += `<text x="${p.x}" y="${p.y - 10}" fill="#ffffff" font-size="11" text-anchor="middle">${p.value}</text>`;
      if (isLast) {
        svg += `<circle cx="${p.x}" cy="${p.y}" r="6" fill="#FF0000" opacity="0.6" class="metering-last-dot-pulse"/>`;
      }
    });

    svg += `<text x="${W - padR}" y="${padT - 4}" fill="rgba(255,255,255,0.45)" font-size="11" text-anchor="end">${escapeHtml(unit === 'кг' ? 'Вес, кг' : (field ? field[1] : '') + ', ' + unit)}</text>`;

    elChart.innerHTML = `<svg viewBox="0 0 ${W} ${H}" class="metering-block__svg">${svg}</svg>`;
  }

  function renderList() {
    if (!elList) return;
    elList.innerHTML = '';

    const sorted = sortedMetering();
    const lastEntry = sorted.length ? sorted[sorted.length - 1] : null;

    FIELDS.forEach(([key, label, unit]) => {
      // есть ли хоть одно значение по этому параметру
      const values = sorted.map(m => getFieldValue(m, key)).filter(v => v !== null);
      if (values.length === 0) return;

      const lastVal = values[values.length - 1];
      const prevVal = values.length >= 2 ? values[values.length - 2] : null;
      const delta = prevVal !== null ? Math.round((lastVal - prevVal) * 10) / 10 : null;

      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'metering-row' + (key === selectedKey ? ' metering-row--active' : '');

      const deltaText = delta === null ? '' : `${delta > 0 ? '+' : ''}${delta}`;
      row.innerHTML = `
        <span class="metering-row__dot"></span>
        <span class="metering-row__name">${escapeHtml(label)}</span>
        <span class="metering-row__delta">${escapeHtml(deltaText)}</span>
        <span class="metering-row__value">${escapeHtml(String(lastVal))}</span>
      `;

      row.addEventListener('click', () => {
        selectedKey = key;
        renderChart(key);
        renderList();
      });

      elList.appendChild(row);
    });
  }

  function renderAll() {
    renderChart(selectedKey);
    renderList();
  }

  function loadAndRender() {
    return getClient().then(client => {
      if (!client) return;
      metering = Array.isArray(client.metering) ? client.metering : [];
      renderAll();
    });
  }

  // --- Модалка ---
  function openModal() {
    if (!modal) return;
    if (dateInput) {
      const t = new Date();
      dateInput.value = `${t.getFullYear()}-${pad2(t.getMonth() + 1)}-${pad2(t.getDate())}`;
    }
    FIELDS.forEach(([key]) => {
      const el = inputs[key];
      if (el) el.value = '';
    });
    if (errorEl) { errorEl.hidden = true; errorEl.textContent = ''; }
    modal.hidden = false;
    modal.removeAttribute('hidden');
    modal.style.display = 'flex';
    document.body.classList.add('no-scroll');
  }

  function closeModal() {
    if (!modal) return;
    modal.hidden = true;
    modal.setAttribute('hidden', '');
    modal.style.display = '';
    document.body.classList.remove('no-scroll');
  }

  if (openBtn) openBtn.addEventListener('click', openModal);
  if (overlay) overlay.addEventListener('click', closeModal);
  if (cancelBtn) cancelBtn.addEventListener('click', closeModal);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && modal && !modal.hidden) closeModal();
  });

  // При выборе даты в модалке — подставить значения, если запись за эту дату есть
  if (dateInput) {
    dateInput.addEventListener('change', () => {
      const d = dateInput.value;
      const entry = metering.find(m => m && m.date === d);
      FIELDS.forEach(([key]) => {
        const el = inputs[key];
        if (!el) return;
        el.value = entry && entry[key] !== undefined && entry[key] !== null ? String(entry[key]) : '';
      });
    });
  }

  if (saveBtn) {
    saveBtn.addEventListener('click', async () => {
      const date = dateInput ? dateInput.value : '';
      if (!date) {
        if (errorEl) { errorEl.hidden = false; errorEl.textContent = 'Укажите дату'; }
        return;
      }

      const payload = { id: clientId, date };
      let hasAny = false;

      FIELDS.forEach(([key]) => {
        const el = inputs[key];
        if (!el) return;
        const raw = String(el.value || '').trim();
        if (raw === '') return;
        const num = Number(raw);
        if (Number.isFinite(num) && num >= 0) {
          payload[key] = num;
          hasAny = true;
        }
      });

      if (!hasAny) {
        if (errorEl) { errorEl.hidden = false; errorEl.textContent = 'Введите хотя бы один замер'; }
        return;
      }

      try {
        const resp = await fetch('/api/user/metering', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        let data = null;
        try { data = await resp.json(); } catch (e) {}
        if (!resp.ok) {
          if (errorEl) { errorEl.hidden = false; errorEl.textContent = (data && data.error) || 'Не удалось сохранить'; }
          return;
        }
        closeModal();

        // Отправляем замеры тренеру в чат (если у клиента есть тренер)
        try {
          const auth = await checkAuth();
          if (auth && auth.user && auth.user.couch) {
            const reportPayload = {};
            FIELDS.forEach(([key]) => {
              if (payload[key] !== undefined) reportPayload[key] = payload[key];
            });
            await sendMeteringToTrainer(auth.user, reportPayload);
          }
        } catch (e) {
          console.warn('[metering] не удалось отправить замеры в чат:', e);
        }

        await loadAndRender();
      } catch (e) {
        console.error('[metering] ошибка сохранения:', e);
        if (errorEl) { errorEl.hidden = false; errorEl.textContent = 'Сервер недоступен'; }
      }
    });
  }

  loadAndRender();
}

async function sendMeteringToTrainer(clientUser, payload) {
  if (!clientUser || !clientUser.couch) return;

  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  const now = new Date();
  const dateStr = `${pad2(now.getDate())}.${pad2(now.getMonth() + 1)}.${now.getFullYear()}`;

  const LABELS = {
    chest: 'Грудь',
    waist: 'Талия',
    butt: 'Попа',
    shoulder: 'Плечо',
    thigh: 'Бедро',
    calves: 'Икры',
    neck: 'Шея',
    wrist: 'Запястье'
  };

  let text = `📏 Замеры тела\n📅 ${dateStr}\n`;
  let any = false;

  Object.keys(LABELS).forEach(key => {
    if (payload[key] !== undefined && payload[key] !== null && payload[key] !== '') {
      text += `\n• ${LABELS[key]}: ${payload[key]} см`;
      any = true;
    }
  });

  if (!any) return;

  await sendMessageToTrainer(clientUser, text.trim());
}


// ============================================
// Отправка отчёта о тренировке тренеру в чат
// ============================================
async function sendWorkoutReportToTrainer(clientUser, result, durationSeconds) {
  if (!clientUser || !clientUser.couch) return;
  if (!Array.isArray(result) || result.length === 0) return;

  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function fmtDuration(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const ss = s % 60;
    return `${pad2(h)}:${pad2(m)}:${pad2(ss)}`;
  }

  const now = new Date();
  const dateStr = `${pad2(now.getDate())}.${pad2(now.getMonth() + 1)}.${now.getFullYear()}`;

  let text = `🏋️ Тренировка завершена\n📅 ${dateStr}\n⏱ Длительность: ${fmtDuration(durationSeconds)}\n`;

  result.forEach((ex, i) => {
    text += `\n${i + 1}. ${ex.name || 'Упражнение'}\n`;
    (ex.sets || []).forEach(s => {
      text += `   • ${s.weight} кг × ${s.rep}\n`;
    });
  });

  text = text.trim();
  await sendMessageToTrainer(clientUser, text);
}

// ============================================
// Тренировка (workout.html)
// ============================================
async function initWorkoutPage() {
  if (!document.body.classList.contains('workout-page')) return;

  const closeBtn = document.getElementById('workoutClose');
  const pauseBtn = document.getElementById('workoutPause');
  const pauseIcon = document.getElementById('workoutPauseIcon');
  const timerEl = document.getElementById('workoutTimer');
  const dotsEl = document.getElementById('workoutDots');
  const prevBtn = document.getElementById('workoutPrev');
  const nextBtn = document.getElementById('workoutNext');
  const videoWrap = document.getElementById('workoutVideoWrap');
  const videoEl = document.getElementById('workoutVideo');
  const titleEl = document.getElementById('workoutTitle');
  const setsEl = document.getElementById('workoutSets');
  const finishBtn = document.getElementById('workoutFinishBtn');
  const finishModal = document.getElementById('workoutFinishModal');
  const finishOverlay = document.getElementById('workoutFinishOverlay');
  const finishConfirm = document.getElementById('workoutFinishConfirm');
  const finishCancel = document.getElementById('workoutFinishCancel');
  const exitModal = document.getElementById('workoutExitModal');
  const exitOverlay = document.getElementById('workoutExitOverlay');
  const exitConfirm = document.getElementById('workoutExitConfirm');
  const exitCancel = document.getElementById('workoutExitCancel');

  const auth = await checkAuth();
  if (!auth) return;

  const { user } = auth;
  const isTrainer = user.type === 'coach' || user.type === 'trainer';
  if (isTrainer) {
    window.location.href = 'dashboard.html';
    return;
  }

  const params = new URLSearchParams(window.location.search);
  const urlPlanId = params.get('id');

  // Определяем визит и план
  let visit = null;
  let planId = urlPlanId;

  if (!planId) {
    try {
      const resp = await fetch(`/api/next-visit?id=${encodeURIComponent(user.id)}&nocache=${Date.now()}`, { cache: 'no-store' });
      if (!resp.ok) { window.location.href = 'dashboard.html'; return; }
      const data = await resp.json();
      visit = data && data.visit;
      if (!visit || !visit.id_work_plan) {
        window.location.href = 'dashboard.html';
        return;
      }
      if (visit.status === 'carried_out' || visit.status === 'written_off') {
        window.location.href = 'dashboard.html';
        return;
      }
      planId = visit.id_work_plan;
    } catch (e) {
      window.location.href = 'dashboard.html';
      return;
    }
  }

  // Загружаем план
  let plan = null;
  try {
    const resp = await fetch(`/api/work-plan?id=${encodeURIComponent(planId)}&nocache=${Date.now()}`, { cache: 'no-store' });
    if (!resp.ok) { window.location.href = 'dashboard.html'; return; }
    plan = await resp.json();
  } catch (e) {
    window.location.href = 'dashboard.html';
    return;
  }

  const exercises = Array.isArray(plan.exercise) ? plan.exercise : [];
  if (exercises.length === 0) {
    window.location.href = 'dashboard.html';
    return;
  }

  // Локальное состояние: для каждого упражнения — массив подходов
  // { rep, weight, done } — done ставится при клике на чекбокс
  const state = exercises.map(ex => ({
    name: ex.name || 'Упражнение',
    video: ex.video || '',
    sets: (Array.isArray(ex.sets) ? ex.sets : []).map(s => ({
      rep: s.rep != null ? s.rep : 0,
      weight: s.weight != null ? s.weight : 0,
      done: false
    }))
  }));

  let currentIndex = 0;
  let paused = false;
  let finished = false;

  // Таймер
  let startTs = Date.now();
  let elapsedBeforePause = 0; // мс, накопленные до паузы
  let timerInterval = null;

  function formatHMS(ms) {
    const total = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const pad = (n) => (n < 10 ? '0' + n : '' + n);
    return `${pad(h)}:${pad(m)}:${pad(s)}`;
  }

  function getElapsedMs() {
    if (paused) return elapsedBeforePause;
    return elapsedBeforePause + (Date.now() - startTs);
  }

  function tickTimer() {
    if (timerEl) timerEl.textContent = formatHMS(getElapsedMs());
  }

  function startTimer() {
    tickTimer();
    if (timerInterval) clearInterval(timerInterval);
    timerInterval = setInterval(tickTimer, 1000);
  }

  function pauseTimer() {
    if (paused) return;
    elapsedBeforePause += (Date.now() - startTs);
    paused = true;
    if (pauseIcon) pauseIcon.src = 'src/play.png';
  }

  function resumeTimer() {
    if (!paused) return;
    startTs = Date.now();
    paused = false;
    if (pauseIcon) pauseIcon.src = 'src/pause.png';
    tickTimer();
  }

  // Отрисовка точек
  function renderDots() {
    if (!dotsEl) return;
    dotsEl.innerHTML = '';
    state.forEach((_, i) => {
      const dot = document.createElement('span');
      dot.className = 'workout-dot' + (i === currentIndex ? ' workout-dot--active' : '');
      dotsEl.appendChild(dot);
    });
  }

  // Отрисовка упражнения
  function renderExercise() {
    const ex = state[currentIndex];
    if (!ex) return;

    // Видео
    if (videoWrap && videoEl) {
      const hasVideo = !!(ex.video && String(ex.video).trim());
      if (hasVideo) {
        videoWrap.hidden = false;
        videoEl.src = ex.video;
        videoEl.load();
        videoEl.play().catch(() => {});
      } else {
        videoWrap.hidden = true;
        videoEl.removeAttribute('src');
      }
    }

    // Название
    if (titleEl) titleEl.textContent = ex.name || 'Упражнение';

    // Подходы
    renderSets();

    // Стрелки
    if (prevBtn) prevBtn.disabled = currentIndex === 0;
    if (nextBtn) nextBtn.disabled = currentIndex === state.length - 1;

    // Кнопка завершения
    const isLast = currentIndex === state.length - 1;
    if (finishBtn) finishBtn.hidden = !isLast;

    renderDots();
  }

  function renderSets() {
    if (!setsEl) return;
    const ex = state[currentIndex];
    setsEl.innerHTML = '';

    (ex.sets || []).forEach((set, setIndex) => {
      const row = document.createElement('div');
      row.className = 'workout-set';

      row.innerHTML = `
        <div class="workout-set__num">${setIndex + 1}</div>
        <div class="workout-set__inputs">
          <label class="workout-set__field">
            <input type="number" class="workout-set__input" data-set-weight="${setIndex}" min="0" step="0.5" inputmode="decimal" value="${set.weight != null ? escapeHtml(String(set.weight)) : ''}" ${paused || finished ? 'disabled' : ''}>
            <span class="workout-set__unit">кг</span>
          </label>
          <label class="workout-set__field">
            <input type="number" class="workout-set__input" data-set-rep="${setIndex}" min="0" step="1" inputmode="numeric" value="${set.rep != null ? escapeHtml(String(set.rep)) : ''}" ${paused || finished ? 'disabled' : ''}>
            <span class="workout-set__unit">повт</span>
          </label>
        </div>
        <button type="button" class="workout-set__check" data-set-check="${setIndex}" aria-label="Отметить подход">
          <img width="28" height="28" src="src/${set.done ? 'checkbox_active.png' : 'checkbox_passive.png'}" alt="Отметить"/>
        </button>
      `;

      const weightInput = row.querySelector(`[data-set-weight="${setIndex}"]`);
      const repInput = row.querySelector(`[data-set-rep="${setIndex}"]`);
      const checkBtn = row.querySelector(`[data-set-check="${setIndex}"]`);

      if (weightInput) {
        weightInput.addEventListener('input', () => {
          const n = Number(weightInput.value);
          if (Number.isFinite(n)) set.weight = n;
        });
      }
      if (repInput) {
        repInput.addEventListener('input', () => {
          const n = Number(repInput.value);
          if (Number.isFinite(n)) set.rep = n;
        });
      }
      if (checkBtn) {
        checkBtn.addEventListener('click', () => {
          if (paused || finished) return;
          set.done = !set.done;
          const img = checkBtn.querySelector('img');
          if (img) img.src = set.done ? 'src/checkbox_active.png' : 'src/checkbox_passive.png';
        });
      }

      setsEl.appendChild(row);
    });
  }

  // Переходы
  function goTo(index) {
    if (index < 0 || index >= state.length) return;
    currentIndex = index;
    renderExercise();
  }

  if (prevBtn) prevBtn.addEventListener('click', () => goTo(currentIndex - 1));
  if (nextBtn) nextBtn.addEventListener('click', () => {
    if (currentIndex < state.length - 1) goTo(currentIndex + 1);
  });

  // Пауза / продолжить
  if (pauseBtn) {
    pauseBtn.addEventListener('click', () => {
      if (finished) return;
      if (paused) resumeTimer();
      else pauseTimer();
      renderSets(); // блокируем/разблокируем инпуты
    });
  }

  // Крестик — выход без сохранения
  function openExitModal() {
    if (!exitModal) return;
    exitModal.hidden = false;
    exitModal.removeAttribute('hidden');
    exitModal.style.display = 'flex';
    document.body.classList.add('no-scroll');
  }

  function closeExitModal() {
    if (!exitModal) return;
    exitModal.hidden = true;
    exitModal.setAttribute('hidden', '');
    exitModal.style.display = '';
    document.body.classList.remove('no-scroll');
  }

  if (closeBtn) {
    closeBtn.addEventListener('click', () => {
      if (finished) { window.location.href = 'dashboard.html'; return; }
      openExitModal();
    });
  }

  if (exitOverlay) exitOverlay.addEventListener('click', closeExitModal);
  if (exitCancel) exitCancel.addEventListener('click', closeExitModal);
  if (exitConfirm) {
    exitConfirm.addEventListener('click', () => {
      window.location.href = 'dashboard.html';
    });
  }

  // Завершение
  function openFinishModal() {
    if (!finishModal) return;
    finishModal.hidden = false;
    finishModal.removeAttribute('hidden');
    finishModal.style.display = 'flex';
    document.body.classList.add('no-scroll');
  }

  function closeFinishModal() {
    if (!finishModal) return;
    finishModal.hidden = true;
    finishModal.setAttribute('hidden', '');
    finishModal.style.display = '';
    document.body.classList.remove('no-scroll');
  }

  if (finishBtn) finishBtn.addEventListener('click', openFinishModal);
  if (finishOverlay) finishOverlay.addEventListener('click', closeFinishModal);
  if (finishCancel) finishCancel.addEventListener('click', closeFinishModal);

  // Собираем отчёт (только отмеченные подходы)
  function buildResult() {
    const result = [];
    state.forEach((ex, exIndex) => {
      const doneSets = [];
      (ex.sets || []).forEach((s, setIndex) => {
        if (s && s.done === true) {
          doneSets.push({
            rep: Number(s.rep) || 0,
            weight: Number(s.weight) || 0,
            set_index: setIndex
          });
        }
      });
      if (doneSets.length > 0) {
        result.push({
          exercise_index: exIndex,
          name: ex.name,
          sets: doneSets
        });
      }
    });
    return result;
  }

  if (finishConfirm) {
    finishConfirm.addEventListener('click', async () => {
      if (finished) return;
      finished = true;

      const result = buildResult();

      // Если ни один подход не отмечен — не списываем, не отправляем
      if (result.length === 0) {
        closeFinishModal();
        window.location.href = 'dashboard.html';
        return;
      }

      const durationSeconds = Math.floor(getElapsedMs() / 1000);

      if (!visit) {
        // Открыто по ?id=, без привязки к визиту — просто выходим
        closeFinishModal();
        window.location.href = 'dashboard.html';
        return;
      }

      // Нужно найти subIndex/visitIndex визита. У нас есть только visit из /api/next-visit,
      // но не индексы. Запросим /api/client?id=<userId> и найдём по дате.
      try {
        const clientResp = await fetch(`/api/client?id=${encodeURIComponent(user.id)}&nocache=${Date.now()}`, { cache: 'no-store' });
        const clientData = clientResp.ok ? await clientResp.json() : null;
        const subs = clientData && Array.isArray(clientData.subscriptions) ? clientData.subscriptions : [];

        let foundSubIndex = -1;
        let foundVisitIndex = -1;
        for (let si = 0; si < subs.length && foundSubIndex < 0; si++) {
          const sub = subs[si] || {};
          const visits = Array.isArray(sub.visits) ? sub.visits : [];
          for (let vi = 0; vi < visits.length; vi++) {
            const v = visits[vi];
            if (v && v.date === visit.date) {
              foundSubIndex = si;
              foundVisitIndex = vi;
              break;
            }
          }
        }

        if (foundSubIndex >= 0 && foundVisitIndex >= 0) {
          await fetch('/api/client/visit/result', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              id: user.id,
              subscription_index: foundSubIndex,
              visit_index: foundVisitIndex,
              result: result,
              duration_seconds: durationSeconds
            })
          });
        }
        // Обновляем веса/повторы в самом плане (для прогрессии нагрузок)
        try {
          await fetch('/api/work-plan/apply-result', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              id_plan: plan.id_plan,
              result: result
            })
          });
        } catch (e) {
          console.warn('[workout] не удалось обновить план:', e);
        }

        // Отправляем отчёт тренеру в чат от лица клиента
        await sendWorkoutReportToTrainer(user, result, durationSeconds);
      } catch (e) {
        console.error('[workout] ошибка сохранения отчёта:', e);
      }

      closeFinishModal();
      window.location.href = 'dashboard.html';
    });
  }

  // Старт
  renderExercise();
  startTimer();
}

// ============================================
// Добавление клиента тренером (add_new_client.html)
// ============================================
function initAddClientPage() {
  if (!document.body.classList.contains('add-client-page')) return;

  const form = document.getElementById('addClientForm');
  if (!form) return;

  const photoInput = document.getElementById('addClientPhotoInput');
  const photoImg = document.getElementById('addClientPhotoImg');
  const firstNameInput = document.getElementById('addClientFirstName');
  const lastNameInput = document.getElementById('addClientLastName');
  const phoneInput = document.getElementById('addClientPhone');
  const errorEl = document.getElementById('addClientError');

  let selectedPhoto = null;

  if (photoInput && photoImg) {
    photoInput.addEventListener('change', () => {
      const file = photoInput.files && photoInput.files[0];
      if (!file) return;

      if (!file.type.startsWith('image/')) {
        if (errorEl) errorEl.textContent = 'Выберите изображение';
        return;
      }

      if (file.size > 5 * 1024 * 1024) {
        if (errorEl) errorEl.textContent = 'Файл слишком большой (максимум 5 МБ)';
        return;
      }

      if (errorEl) errorEl.textContent = '';
      selectedPhoto = file;

      const reader = new FileReader();
      reader.onload = (e) => {
        photoImg.src = e.target.result;
      };
      reader.readAsDataURL(file);
    });
  }

  if (phoneInput) {
    phoneInput.addEventListener('input', () => {
      phoneInput.value = formatPhoneInput(phoneInput.value);
      try {
        phoneInput.setSelectionRange(phoneInput.value.length, phoneInput.value.length);
      } catch (e) {}
    });
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (errorEl) errorEl.textContent = '';

    const firstName = (firstNameInput?.value || '').trim();
    const lastName = (lastNameInput?.value || '').trim();
    const phone = normalizePhoneForSave(phoneInput?.value || '');

    if (!firstName) {
      if (errorEl) errorEl.textContent = 'Введите имя';
      return;
    }
    if (!lastName) {
      if (errorEl) errorEl.textContent = 'Введите фамилию';
      return;
    }
    if (!phone) {
      if (errorEl) errorEl.textContent = 'Введите номер телефона';
      return;
    }

    try {
      const trainerId = localStorage.getItem('userId');
      let couchCode = '';

      if (trainerId) {
        try {
          const resp = await fetch(`/api/couch?id=${encodeURIComponent(trainerId)}&nocache=${Date.now()}`, { cache: 'no-store' });
          if (resp.ok) {
            const card = await resp.json();
            if (card && card.code) couchCode = String(card.code).toUpperCase();
          }
        } catch (e) {}
      }

      const response = await fetch('/api/user/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          first_name: firstName,
          last_name: lastName,
          phone,
          couch: couchCode
        })
      });

      let data = null;
      try { data = await response.json(); } catch (err) {}

      if (!response.ok) {
        if (errorEl) errorEl.textContent = (data && data.error) || 'Ошибка добавления клиента';
        return;
      }

      const newClientId = data && data.id !== undefined
        ? data.id
        : (data && data.client && data.client.client_id);

      if (selectedPhoto && newClientId !== undefined) {
        const reader = new FileReader();
        reader.onload = async (ev) => {
          const dataUrl = ev.target.result;
          try {
            await fetch('/api/client/photo', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ id: newClientId, photo: dataUrl })
            });
          } catch (err) {
            console.warn('[add client] ошибка сохранения фото:', err);
          }
          window.location.href = 'clients.html';
        };
        reader.readAsDataURL(selectedPhoto);
      } else {
        window.location.href = 'clients.html';
      }
    } catch (err) {
      console.error('[add client] ошибка:', err);
      if (errorEl) errorEl.textContent = 'Сервер недоступен';
    }
  });
}

// ============================================
// Профиль клиента (client_profile.html)
// ============================================
function initClientProfilePage() {
  if (!document.body.classList.contains('client-profile-page')) return;

  const params = new URLSearchParams(window.location.search);
  const clientId = params.get('id');
  if (!clientId) {
    window.location.href = 'clients.html';
    return;
  }

  const avatarEl = document.getElementById('clientProfileAvatar');
  const nameEl = document.getElementById('clientProfileName');
  const metaEl = document.getElementById('clientProfileMeta');
  const photoInput = document.getElementById('clientProfilePhotoInput');

  const toggleBtn = document.getElementById('clientProfileToggle');
  const fieldsEl = document.getElementById('clientProfileFields');

  const deleteBtn = document.getElementById('clientDeleteBtn');
  const deleteModal = document.getElementById('deleteClientModal');
  const deleteOverlay = document.getElementById('deleteClientOverlay');
  const deleteYes = document.getElementById('deleteClientYes');
  const deleteNo = document.getElementById('deleteClientNo');

  const fieldModal = document.getElementById('clientFieldModal');
  const fieldModalOverlay = document.getElementById('clientFieldModalOverlay');
  const fieldModalTitle = document.getElementById('clientFieldModalTitle');
  const fieldInput = document.getElementById('clientFieldInput');
  const fieldSelect = document.getElementById('clientFieldSelect');
  const fieldHint = document.getElementById('clientFieldHint');
  const fieldCancel = document.getElementById('clientFieldCancel');
  const fieldSave = document.getElementById('clientFieldSave');

  const visitModal = document.getElementById('visitModal');
  const visitOverlay = document.getElementById('visitModalOverlay');
  const visitDateInput = document.getElementById('visitDateInput');
  const visitTimeInput = document.getElementById('visitTimeInput');
  const visitError = document.getElementById('visitError');
  const visitCancel = document.getElementById('visitCancel');
  const visitSave = document.getElementById('visitSave');

  const visitModalTitle = document.getElementById('visitModalTitle');
  const visitDelete = document.getElementById('visitDelete');
  const visitDoneInput = document.getElementById('visitDoneInput');

  const newSubModal = document.getElementById('newSubModal');
  const newSubOverlay = document.getElementById('newSubOverlay');
  const newSubStart = document.getElementById('newSubStart');
  const newSubEnd = document.getElementById('newSubEnd');
  const newSubPrice = document.getElementById('newSubPrice');
  const newSubQuantity = document.getElementById('newSubQuantity');
  const newSubPaid = document.getElementById('newSubPaid');
  const newSubError = document.getElementById('newSubError');
  const newSubCancel = document.getElementById('newSubCancel');
  const newSubSave = document.getElementById('newSubSave');

  const newSubBtn = document.getElementById('newSubscriptionBtn');
  const openChatBtn = document.getElementById('openChatBtn');

  const activeList = document.getElementById('activeSubsList');
  const endedList = document.getElementById('endedSubsList');
  // --- Брони ---
  const bookingSection = document.getElementById('clientBookingSection');
  const bookingEditDate = document.getElementById('bookingEditDate');
  const bookingEditTime = document.getElementById('bookingEditTime');
  const bookingApproveBtn = document.getElementById('bookingApproveBtn');
  const bookingRejectBtn = document.getElementById('bookingRejectBtn');

  let currentBooking = null;

  function renderBooking(client) {
    if (!bookingSection) return;
    const reqs = (client && Array.isArray(client.booking_requests)) ? client.booking_requests : [];
    const pending = reqs.find(r => r && r.status === 'pending');
    if (!pending) {
      bookingSection.hidden = true;
      currentBooking = null;
      return;
    }
    currentBooking = pending;
    bookingSection.hidden = false;
    if (bookingEditDate) bookingEditDate.value = pending.desired_date || '';
    if (bookingEditTime) bookingEditTime.value = pending.desired_time || '';
  }

  async function refreshBookingFromClient() {
    // перезагрузить клиента (чтобы получить booking_requests)
    await loadClient();
  }

  if (bookingApproveBtn) {
    bookingApproveBtn.addEventListener('click', async () => {
      if (!currentBooking) return;
      const date = bookingEditDate ? bookingEditDate.value : '';
      const time = bookingEditTime ? bookingEditTime.value : '';
      if (!date || !time) return;

      try {
        const resp = await fetch('/api/booking/approve', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            request_id: currentBooking.id,
            desired_date: date,
            desired_time: time
          })
        });
        let data = null;
        try { data = await resp.json(); } catch (e) {}
        if (!resp.ok) {
          alert((data && data.error) || 'Не удалось одобрить');
          return;
        }
        // Сообщение клиенту в чат от лица тренера
        try {
          const trainerId = localStorage.getItem('userId');
          const trainer = await loadUserById(trainerId);
          if (trainer) {
            await fetch('/api/chat/send', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ sender: trainer.id, recipient: clientId, message: 'Бронь одобрена' })
            });
          }
        } catch (e) {}
        await loadClient();
      } catch (e) {
        console.error('[booking] ошибка одобрения:', e);
      }
    });
  }

  if (bookingRejectBtn) {
    bookingRejectBtn.addEventListener('click', async () => {
      if (!currentBooking) return;
      try {
        const resp = await fetch('/api/booking/reject', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ request_id: currentBooking.id })
        });
        let data = null;
        try { data = await resp.json(); } catch (e) {}
        if (!resp.ok) {
          alert((data && data.error) || 'Не удалось отклонить');
          return;
        }
        try {
          const trainerId = localStorage.getItem('userId');
          const trainer = await loadUserById(trainerId);
          if (trainer) {
            await fetch('/api/chat/send', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ sender: trainer.id, recipient: clientId, message: 'В брони отказано' })
            });
          }
        } catch (e) {}
        await loadClient();
      } catch (e) {
        console.error('[booking] ошибка отказа:', e);
      }
    });
  }
  let currentClient = null;
  let currentSubs = [];
  let editingField = null;
  let editingType = 'text';
  let editingVisit = null;

  const GENDER_LABELS = { man: 'Мужской', woman: 'Женский' };
  const PURPOSE_LABELS = { maintenance: 'Поддержание', loss: 'Похудение', gain: 'Набор массы' };

  const FIELD_TITLES = {
    gender: 'Пол',
    age: 'Возраст',
    height: 'Рост',
    purpose: 'Цель',
    phone: 'Номер телефона',
    social: 'Соц. сеть',
    weight: 'Вес (кг)'
  };

  const valueEls = {
    gender: document.getElementById('clientGenderValue'),
    age: document.getElementById('clientAgeValue'),
    height: document.getElementById('clientHeightValue'),
    purpose: document.getElementById('clientPurposeValue'),
    phone: document.getElementById('clientPhoneValue'),
    social: document.getElementById('clientSocialValue'),
    weight: document.getElementById('clientWeightValue')
  };

  function renderClient() {
    if (!currentClient) return;

    const fullName = `${currentClient.first_name || ''} ${currentClient.last_name || ''}`.trim() || 'Клиент';
    if (nameEl) nameEl.textContent = fullName;
    if (metaEl) metaEl.textContent = currentClient.phone || '';
    if (avatarEl) avatarEl.src = currentClient.photo || 'src/no_photo.png';

    if (valueEls.gender) valueEls.gender.textContent = GENDER_LABELS[currentClient.gender] || currentClient.gender || '—';
    if (valueEls.age) valueEls.age.textContent = currentClient.age ? String(currentClient.age) : '—';
    if (valueEls.height) valueEls.height.textContent = currentClient.height ? `${currentClient.height} см` : '—';
    if (valueEls.purpose) valueEls.purpose.textContent = PURPOSE_LABELS[currentClient.purpose] || (currentClient.purpose || '—');
    if (valueEls.phone) valueEls.phone.textContent = currentClient.phone || '—';
    if (valueEls.social) valueEls.social.textContent = currentClient.social || '—';
    if (valueEls.weight) valueEls.weight.textContent = currentClient.weight ? `${currentClient.weight} кг` : '—';
  }

  function renderSubscriptions() {
    if (!activeList || !endedList) return;

    activeList.innerHTML = '';
    endedList.innerHTML = '';

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    currentSubs.forEach((sub, subIndex) => {
      const visits = Array.isArray(sub.visits) ? sub.visits : [];
      const maxCount = sub.quantity || visits.length || 0;
      const doneCount = visits.filter(v => v && v.status === 'carried_out').length;

      const endDateStr = sub.end_date || '';
      const endDate = endDateStr ? new Date(endDateStr) : null;
      const isActive = endDate && !isNaN(endDate) && endDate >= today;

      const card = document.createElement('div');
      card.className = 'sub-card';
      card.dataset.subIndex = String(subIndex);

      card.innerHTML = `
                <div class="sub-card__row">
                    <span class="sub-card__count">${doneCount}/${maxCount}</span>
                    <span class="sub-card__price">${sub.price ? sub.price + ' ₽' : ''}</span>
                </div>
                <div class="sub-card__row">
                    <span class="sub-card__dates">${sub.start_date || ''}-${sub.end_date || ''}</span>
                </div>
                <div class="sub-card__visits" hidden></div>
            `;

      const visitsEl = card.querySelector('.sub-card__visits');

      for (let i = 0; i < maxCount; i++) {
        const visit = visits[i];
        const item = document.createElement('div');
        item.className = 'visit-item';

        if (visit && visit.date) {
          const isDone = visit.status === 'carried_out';
          const isSpent = visit.status === 'written_off';
          const symbol = isDone ? '✔' : (isSpent ? '✕' : '•');
          const cls = isDone
            ? 'visit-item__status--done'
            : (isSpent ? 'visit-item__status--spent' : 'visit-item__status--scheduled');
          item.innerHTML = `
                        <span class="visit-item__num">№${i + 1}</span>
                        <span class="visit-item__text">${visit.date}</span>
                        <span class="visit-item__status ${cls}">${symbol}</span>
                    `;
          item.addEventListener('click', (e) => {
            e.stopPropagation();
            openVisitModal(subIndex, i);
          });
        } else {
          item.innerHTML = `
                        <span class="visit-item__num">№${i + 1}</span>
                        <span class="visit-item__text">Добавить занятие</span>
                    `;
          item.addEventListener('click', (e) => {
            e.stopPropagation();
            openVisitModal(subIndex, i);
          });
        }

        visitsEl.appendChild(item);
      }

      card.addEventListener('click', () => {
        visitsEl.hidden = !visitsEl.hidden;
      });

      if (isActive) {
        activeList.appendChild(card);
      } else {
        endedList.appendChild(card);
      }
    });
  }

  function loadClient() {
    return fetch(`/api/client?id=${encodeURIComponent(clientId)}&nocache=${Date.now()}`, { cache: 'no-store' })
      .then(r => r.ok ? r.json() : null)
      .then(data => {
        if (!data) return;
        currentClient = data.client;
        currentSubs = data.subscriptions || [];
        renderClient();
        renderSubscriptions();
        currentClient.booking_requests = Array.isArray(data.booking_requests) ? data.booking_requests : [];
        renderBooking(currentClient);
      })
      .catch(err => console.error('[client profile] ошибка:', err));
  }

  if (toggleBtn && fieldsEl) {
    toggleBtn.addEventListener('click', () => {
      fieldsEl.hidden = !fieldsEl.hidden;
      toggleBtn.classList.toggle('is-open', !fieldsEl.hidden);
    });
  }

  if (photoInput) {
    photoInput.addEventListener('change', () => {
      const file = photoInput.files && photoInput.files[0];
      if (!file) return;

      if (!file.type.startsWith('image/')) return;
      if (file.size > 5 * 1024 * 1024) return;

      const reader = new FileReader();
      reader.onload = async (ev) => {
        const dataUrl = ev.target.result;
        try {
          await fetch('/api/client/photo', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: clientId, photo: dataUrl })
          });
          loadClient();
        } catch (e) {
          console.error('[client photo] ошибка:', e);
        }
      };
      reader.readAsDataURL(file);
    });
  }

  function openFieldModal(field, type) {
    if (!currentClient || !fieldModal) return;
    editingField = field;
    editingType = type;

    if (fieldModalTitle) fieldModalTitle.textContent = FIELD_TITLES[field] || field;

    if (fieldInput) { fieldInput.hidden = true; fieldInput.value = ''; }
    if (fieldSelect) { fieldSelect.hidden = true; fieldSelect.innerHTML = ''; }
    if (fieldHint) { fieldHint.hidden = true; fieldHint.textContent = ''; }

    if (type === 'select') {
      const options = field === 'gender'
        ? [{ value: 'man', label: 'Мужской' }, { value: 'woman', label: 'Женский' }]
        : [{ value: 'maintenance', label: 'Поддержание' }, { value: 'loss', label: 'Похудение' }, { value: 'gain', label: 'Набор массы' }];

      options.forEach(opt => {
        const o = document.createElement('option');
        o.value = opt.value;
        o.textContent = opt.label;
        if (String(opt.value) === String(currentClient[field])) o.selected = true;
        fieldSelect.appendChild(o);
      });
      fieldSelect.hidden = false;
    } else {
      if (fieldInput) {
        fieldInput.hidden = false;
        if (type === 'phone') {
          fieldInput.type = 'tel';
          fieldInput.value = formatPhoneInput(currentClient.phone || '');
          if (fieldHint) {
            fieldHint.hidden = false;
            fieldHint.textContent = 'Формат: +7 (999) 123-45-67';
          }
        } else {
          fieldInput.type = type === 'number' ? 'number' : 'text';
          fieldInput.value = currentClient[field] != null ? String(currentClient[field]) : '';
          if (type === 'number') fieldInput.step = '1';
        }
        setTimeout(() => fieldInput.focus(), 0);
      }
    }

    fieldModal.hidden = false;
    fieldModal.removeAttribute('hidden');
    fieldModal.style.display = 'flex';
    document.body.classList.add('no-scroll');
  }

  function closeFieldModal() {
    if (!fieldModal) return;
    fieldModal.hidden = true;
    fieldModal.setAttribute('hidden', '');
    fieldModal.style.display = '';
    document.body.classList.remove('no-scroll');
    editingField = null;
  }

  document.querySelectorAll('.profile-row').forEach(row => {
    row.addEventListener('click', () => {
      const field = row.getAttribute('data-field');
      const type = row.getAttribute('data-type') || 'text';
      openFieldModal(field, type);
    });
  });

  if (fieldModalOverlay) fieldModalOverlay.addEventListener('click', closeFieldModal);
  if (fieldCancel) fieldCancel.addEventListener('click', closeFieldModal);

  if (fieldInput) {
    fieldInput.addEventListener('input', () => {
      if (editingField === 'phone') {
        fieldInput.value = formatPhoneInput(fieldInput.value);
      }
    });
  }

  if (fieldSave) {
    fieldSave.addEventListener('click', async () => {
      if (!editingField || !currentClient) return;

      const field = editingField;
      const type = editingType;

      let newValue;
      if (type === 'select') {
        newValue = fieldSelect ? fieldSelect.value : '';
      } else {
        const raw = fieldInput ? fieldInput.value : '';
        if (field === 'phone') {
          newValue = normalizePhoneForSave(raw);
        } else if (type === 'number') {
          const n = Number(raw);
          newValue = Number.isFinite(n) ? n : 0;
        } else {
          newValue = String(raw || '').trim();
        }
      }

      closeFieldModal();

      try {
        await fetch('/api/client/update', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: currentClient.id, [field]: newValue })
        });
        loadClient();
      } catch (e) {
        console.error('[client update] ошибка:', e);
      }
    });
  }

  if (deleteBtn && deleteModal) {
    deleteBtn.addEventListener('click', () => {
      deleteModal.hidden = false;
      deleteModal.removeAttribute('hidden');
      deleteModal.style.display = 'flex';
      document.body.classList.add('no-scroll');
    });
  }

  function closeDeleteModal() {
    if (!deleteModal) return;
    deleteModal.hidden = true;
    deleteModal.setAttribute('hidden', '');
    deleteModal.style.display = '';
    document.body.classList.remove('no-scroll');
  }

  if (deleteOverlay) deleteOverlay.addEventListener('click', closeDeleteModal);
  if (deleteNo) deleteNo.addEventListener('click', closeDeleteModal);
  if (deleteYes) {
    deleteYes.addEventListener('click', async () => {
      try {
        await fetch('/api/client/delete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: clientId })
        });
        window.location.href = 'clients.html';
      } catch (e) {
        console.error('[client delete] ошибка:', e);
      }
    });
  }
  let workPlansCache = null;

  async function loadWorkPlanOptions() {
    const select = document.getElementById('visitWorkPlanSelect');
    if (!select) return;

    if (!workPlansCache) {
      try {
        const trainerId = localStorage.getItem('userId');
        const resp = await fetch(`/api/work-plans?author_id=${encodeURIComponent(trainerId)}&nocache=${Date.now()}`, { cache: 'no-store' });
        workPlansCache = resp.ok ? await resp.json() : [];
      } catch (e) {
        workPlansCache = [];
      }
    }

    select.innerHTML = '<option value="">— Не выбрана —</option>';
    (workPlansCache || []).forEach(plan => {
      const opt = document.createElement('option');
      opt.value = String(plan.id_plan);
      opt.textContent = plan.title || `Тренировка #${plan.id_plan}`;
      select.appendChild(opt);
    });
  }
  function openVisitModal(subIndex, visitIndex) {
    editingVisit = { subIndex, visitIndex };
    if (visitError) { visitError.hidden = true; visitError.textContent = ''; }

    const sub = currentSubs[subIndex] || {};
    const visits = Array.isArray(sub.visits) ? sub.visits : [];
    const visit = visits[visitIndex];

    const hasVisit = visit && visit.date;

    if (visitModalTitle) visitModalTitle.textContent = hasVisit ? 'Редактировать занятие' : 'Добавить занятие';

    if (hasVisit) {
      const parts = String(visit.date).split(' ');
      if (visitDateInput) visitDateInput.value = parts[0] || '';
      if (visitTimeInput) visitTimeInput.value = parts[1] || '';
      if (visitDoneInput) visitDoneInput.checked = visit.status === 'carried_out';
      if (visitDelete) visitDelete.hidden = false;
    } else {
      if (visitDateInput) visitDateInput.value = '';
      if (visitTimeInput) visitTimeInput.value = '';
      if (visitDoneInput) visitDoneInput.checked = false;
      if (visitDelete) visitDelete.hidden = true;
    }

    visitModal.hidden = false;
    visitModal.removeAttribute('hidden');
    visitModal.style.display = 'flex';
    document.body.classList.add('no-scroll');

    workPlansCache = null;
    loadWorkPlanOptions().then(() => {
      const select = document.getElementById('visitWorkPlanSelect');
      if (select) {
        select.value = (visit && visit.id_work_plan != null) ? String(visit.id_work_plan) : '';
      }
    });
  }

  function closeVisitModal() {
    if (!visitModal) return;
    visitModal.hidden = true;
    visitModal.setAttribute('hidden', '');
    visitModal.style.display = '';
    document.body.classList.remove('no-scroll');
    editingVisit = null;
  }

  if (visitOverlay) visitOverlay.addEventListener('click', closeVisitModal);
  if (visitCancel) visitCancel.addEventListener('click', closeVisitModal);

  if (visitDelete) {
    visitDelete.addEventListener('click', async () => {
      if (!editingVisit) return;
      try {
        await fetch('/api/client/visit/delete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: clientId,
            subscription_index: editingVisit.subIndex,
            visit_index: editingVisit.visitIndex
          })
        });
        closeVisitModal();
        loadClient();
      } catch (e) {
        console.error('[visit delete] ошибка:', e);
      }
    });
  }

  if (visitSave) {
    visitSave.addEventListener('click', async () => {
      if (!editingVisit) return;

      const date = visitDateInput ? visitDateInput.value : '';
      const time = visitTimeInput ? visitTimeInput.value : '';

      if (!date || !time) {
        if (visitError) {
          visitError.hidden = false;
          visitError.textContent = 'Укажите дату и время';
        }
        return;
      }
      const select = document.getElementById('visitWorkPlanSelect');
      const idWorkPlanRaw = select ? select.value : '';
      const idWorkPlan = idWorkPlanRaw === '' ? null : Number(idWorkPlanRaw);
      try {
        await fetch('/api/client/visit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: clientId,
            subscription_index: editingVisit.subIndex,
            visit_index: editingVisit.visitIndex,
            date,
            time,
            done: !!(visitDoneInput && visitDoneInput.checked),
            id_work_plan: idWorkPlan
          })
        });
        workPlansCache = null;
        closeVisitModal();
        loadClient();
      } catch (e) {
        console.error('[visit add] ошибка:', e);
      }
    });
  }

  function openNewSubModal() {
    if (!newSubModal) return;
    if (newSubError) { newSubError.hidden = true; newSubError.textContent = ''; }
    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const dd = String(today.getDate()).padStart(2, '0');
    if (newSubStart) newSubStart.value = `${yyyy}-${mm}-${dd}`;
    if (newSubEnd) newSubEnd.value = '';
    if (newSubPrice) newSubPrice.value = '';
    if (newSubQuantity) newSubQuantity.value = '';
    if (newSubPaid) newSubPaid.value = '';

    newSubModal.hidden = false;
    newSubModal.removeAttribute('hidden');
    newSubModal.style.display = 'flex';
    document.body.classList.add('no-scroll');
  }

  function closeNewSubModal() {
    if (!newSubModal) return;
    newSubModal.hidden = true;
    newSubModal.setAttribute('hidden', '');
    newSubModal.style.display = '';
    document.body.classList.remove('no-scroll');
  }

  if (newSubBtn) {
    newSubBtn.addEventListener('click', openNewSubModal);
  }

  if (openChatBtn) {
    openChatBtn.addEventListener('click', () => {
      window.location.href = 'chats.html?client=' + encodeURIComponent(clientId);
    });
  }

  if (newSubOverlay) newSubOverlay.addEventListener('click', closeNewSubModal);
  if (newSubCancel) newSubCancel.addEventListener('click', closeNewSubModal);

  if (newSubSave) {
    newSubSave.addEventListener('click', async () => {
      const start = newSubStart ? newSubStart.value : '';
      const end = newSubEnd ? newSubEnd.value : '';
      const price = newSubPrice ? newSubPrice.value : '';
      const quantity = newSubQuantity ? newSubQuantity.value : '';
      const paid = newSubPaid ? newSubPaid.value : '';

      if (!start || !end) {
        if (newSubError) { newSubError.hidden = false; newSubError.textContent = 'Укажите даты начала и окончания'; }
        return;
      }

      try {
        const resp = await fetch('/api/client/subscription/add', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: clientId,
            start_date: start,
            end_date: end,
            price: price || 0,
            quantity: quantity || 0,
            paid: paid || 0
          })
        });

        let data = null;
        try { data = await resp.json(); } catch (e) {}

        if (!resp.ok) {
          if (newSubError) { newSubError.hidden = false; newSubError.textContent = (data && data.error) || 'Ошибка сохранения'; }
          return;
        }

        closeNewSubModal();
        loadClient();
      } catch (e) {
        console.error('[new sub] ошибка:', e);
        if (newSubError) { newSubError.hidden = false; newSubError.textContent = 'Сервер недоступен'; }
      }
    });
  }

  const openVisitParam = params.get('openVisit');
  const openSubParam = params.get('openSub');
  const openVisitIndex = openVisitParam !== null ? Number(openVisitParam) : -1;
  const openSubIndex = openSubParam !== null ? Number(openSubParam) : 0;

  loadClient().then(() => {
    if (!Number.isInteger(openVisitIndex) || openVisitIndex < 0) return;
    if (!Number.isInteger(openSubIndex) || openSubIndex < 0) return;
    if (!Array.isArray(currentSubs) || currentSubs.length === 0) return;
    if (openSubIndex >= currentSubs.length) return;

    const sub = currentSubs[openSubIndex] || {};
    const visits = Array.isArray(sub.visits) ? sub.visits : [];
    if (openVisitIndex < (sub.quantity || visits.length || 0)) {
      openVisitModal(openSubIndex, openVisitIndex);
    }
  });
}

// ============================================
// Авторизация (sign_in.html) — по телефону
// ============================================
function initSignIn() {
  const form = document.getElementById('signInForm');
  if (!form) return;

  const phoneInput = document.getElementById('phone');
  const passwordInput = document.getElementById('password');
  const errorEl = document.getElementById('authError');
  const rememberInput = document.getElementById('rememberMe');

  if (phoneInput) {
    phoneInput.addEventListener('input', () => {
      phoneInput.value = formatPhoneInput(phoneInput.value);
    });
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (errorEl) errorEl.textContent = '';

    const phone = normalizePhoneForSave(phoneInput?.value || '');
    const password = passwordInput?.value || '';

    if (!phone || !password) {
      if (errorEl) errorEl.textContent = 'Введите телефон и пароль';
      return;
    }

    try {
      const response = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, password })
      });

      let data = null;
      try { data = await response.json(); } catch (err) {}

      if (!response.ok) {
        if (errorEl) errorEl.textContent = (data && data.error) || 'Неверный телефон или пароль';
        return;
      }

      localStorage.setItem('userId', String(data.user.id));
      if (rememberInput) {
        localStorage.setItem('rememberMe', rememberInput.checked ? '1' : '0');
      }

      window.location.href = 'dashboard.html';
    } catch (err) {
      console.error('[login] ошибка:', err);
      if (errorEl) errorEl.textContent = 'Сервер недоступен. Запустите python server.py';
    }
  });
}

// ============================================
// Регистрация — шаг 1 (по телефону)
// ============================================
function initSignUp() {
  const form = document.getElementById('signUpForm');
  if (!form) return;

  const nameInput = document.getElementById('name');
  const lastNameInput = document.getElementById('lastName');
  const phoneInput = document.getElementById('phone');
  const passwordInput = document.getElementById('password');
  const confirmInput = document.getElementById('confirmPassword');
  const errorEl = document.getElementById('signUpError');

  if (phoneInput) {
    phoneInput.addEventListener('input', () => {
      phoneInput.value = formatPhoneInput(phoneInput.value);
    });
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (errorEl) errorEl.textContent = '';

    const firstName = (nameInput?.value || '').trim();
    const lastName = (lastNameInput?.value || '').trim();
    const phone = normalizePhoneForSave(phoneInput?.value || '');
    const password = passwordInput?.value || '';
    const confirm = confirmInput?.value || '';

    if (!firstName) {
      if (errorEl) errorEl.textContent = 'Введите имя';
      return;
    }
    if (!lastName) {
      if (errorEl) errorEl.textContent = 'Введите фамилию';
      return;
    }
    if (!phone) {
      if (errorEl) errorEl.textContent = 'Введите номер телефона';
      return;
    }
    if (password.length < 6) {
      if (errorEl) errorEl.textContent = 'Пароль должен быть не менее 6 символов';
      return;
    }
    if (password !== confirm) {
      if (errorEl) errorEl.textContent = 'Пароли не совпадают';
      return;
    }

    try {
      const response = await fetch('/api/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          first_name: firstName,
          last_name: lastName,
          phone,
          password
        })
      });

      let data = null;
      try { data = await response.json(); } catch (err) {}

      if (!response.ok) {
        if (errorEl) errorEl.textContent = (data && data.error) || 'Ошибка регистрации';
        return;
      }

      localStorage.setItem('userId', String(data.user.id));
      window.location.href = 'sign_up_photo.html';
    } catch (err) {
      console.error('[signup] ошибка:', err);
      if (errorEl) errorEl.textContent = 'Сервер недоступен. Запустите python server.py';
    }
  });
}

// ============================================
// Регистрация — шаг 2: фото
// ============================================
function initSignUpPhoto() {
  const form = document.getElementById('signUpPhotoForm');
  if (!form) return;

  const fileInput = document.getElementById('photoInput');
  const previewImg = document.getElementById('photoPreviewImg');
  const errorEl = document.getElementById('photoError');
  const skipBtn = document.getElementById('skipPhotoBtn');

  let selectedFile = null;

  if (fileInput && previewImg) {
    fileInput.addEventListener('change', () => {
      const file = fileInput.files && fileInput.files[0];
      if (!file) return;

      if (!file.type.startsWith('image/')) {
        if (errorEl) errorEl.textContent = 'Выберите изображение';
        return;
      }

      if (file.size > 5 * 1024 * 1024) {
        if (errorEl) errorEl.textContent = 'Файл слишком большой (максимум 5 МБ)';
        return;
      }

      if (errorEl) errorEl.textContent = '';
      selectedFile = file;

      const reader = new FileReader();
      reader.onload = (e) => {
        previewImg.src = e.target.result;
      };
      reader.readAsDataURL(file);
    });
  }

  if (skipBtn) {
    skipBtn.addEventListener('click', () => {
      window.location.href = 'sign_up_trainer.html';
    });
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (errorEl) errorEl.textContent = '';

    if (!selectedFile) {
      if (errorEl) errorEl.textContent = 'Выберите фото или нажмите «Пропустить»';
      return;
    }

    const reader = new FileReader();
    reader.onload = async (ev) => {
      const dataUrl = ev.target.result;

      try {
        const userId = localStorage.getItem('userId');
        const response = await fetch('/api/user/photo', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: userId, photo: dataUrl })
        });

        let data = null;
        try { data = await response.json(); } catch (err) {}

        if (!response.ok) {
          if (errorEl) errorEl.textContent = (data && data.error) || 'Ошибка сохранения фото';
          return;
        }

        window.location.href = 'sign_up_trainer.html';
      } catch (err) {
        console.error('[photo] ошибка:', err);
        if (errorEl) errorEl.textContent = 'Сервер недоступен';
      }
    };
    reader.readAsDataURL(selectedFile);
  });
}

// ============================================
// Регистрация — шаг 3: код тренера
// ============================================
function initSignUpTrainer() {
  const form = document.getElementById('signUpTrainerForm');
  if (!form) return;

  const usernameInput = document.getElementById('trainerUsername');
  const errorEl = document.getElementById('trainerError');
  const skipBtn = document.getElementById('skipTrainerBtn');
  const iAmTrainerBtn = document.getElementById('iAmTrainerBtn');

  if (skipBtn) {
    skipBtn.addEventListener('click', () => {
      window.location.href = 'dashboard.html';
    });
  }

  if (iAmTrainerBtn) {
    iAmTrainerBtn.addEventListener('click', async () => {
      if (errorEl) errorEl.textContent = '';

      try {
        const userId = localStorage.getItem('userId');
        const response = await fetch('/api/user/type', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: userId, type: 'coach' })
        });

        let data = null;
        try { data = await response.json(); } catch (err) {}

        if (!response.ok) {
          if (errorEl) errorEl.textContent = (data && data.error) || 'Ошибка сохранения';
          return;
        }

        window.location.href = 'dashboard.html';
      } catch (err) {
        console.error('[trainer] ошибка:', err);
        if (errorEl) errorEl.textContent = 'Сервер недоступен';
      }
    });
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (errorEl) errorEl.textContent = '';

    const code = (usernameInput?.value || '').trim();

    if (!code) {
      if (errorEl) errorEl.textContent = 'Введите код тренера';
      return;
    }

    try {
      const userId = localStorage.getItem('userId');
      const response = await fetch('/api/user/trainer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: userId, couch: code })
      });

      let data = null;
      try { data = await response.json(); } catch (err) {}

      if (!response.ok) {
        if (errorEl) errorEl.textContent = (data && data.error) || 'Тренер с таким кодом не найден';
        return;
      }

      window.location.href = 'dashboard.html';
    } catch (err) {
      console.error('[trainer-code] ошибка:', err);
      if (errorEl) errorEl.textContent = 'Сервер недоступен';
    }
  });
}

// ============================================
// Запуск
// ============================================
function boot() {
  console.log('[boot] boot() вызван');

  initMetricModal();
  initDashboard();
  initProfile();
  initStatistics();
  initClientsPage();
  initAddClientPage();
  initClientProfilePage();
  initToolbar();
  initToolbarRole();
  initPasswordToggles();
  initMeteringBlock();
  initSignIn();
  initSignUp();
  initSignUpPhoto();
  initSignUpTrainer();
  initChatsPage();
  initWorkPlanListPage();
  initWorkPlanViewPage();
  initAddWorkPage();
  initWorkoutPage();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}


// ============ НЕПРОЧИТАННЫЕ СООБЩЕНИЯ (добавка) ============
(function () {
  const POLL_MS = 3000;

  const style = document.createElement("style");
  style.textContent = `
    .chat-unread-badge {
      min-width: 20px;
      height: 20px;
      padding: 0 6px;
      margin-left: 8px;
      border-radius: 999px;
      background: #ef4444;
      color: #fff;
      font-size: 12px;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
  `;
  document.head.appendChild(style);

  function getMyId() {
    return (
      localStorage.getItem("userId") ||
      localStorage.getItem("user_id") ||
      localStorage.getItem("id") ||
      ""
    );
  }

  async function fetchJson(url, options) {
    const res = await fetch(url, options);
    if (!res.ok) throw new Error("HTTP " + res.status);
    return res.json();
  }

  function isUnread(msg, myId) {
    return !!msg && String(msg.sender) !== String(myId) && msg.read === false;
  }

  function unreadByChat(chats, myId) {
    const result = new Map();
    (Array.isArray(chats) ? chats : []).forEach((chat) => {
      if (!chat || !Array.isArray(chat.messages)) return;
      const first = String(chat.interlocutor_1);
      const second = String(chat.interlocutor_2);
      let other = "";
      if (first === String(myId)) other = second;
      else if (second === String(myId)) other = first;
      else return;

      const unread = chat.messages.filter((m) => isUnread(m, myId)).length;
      if (unread > 0) result.set(other, unread);
    });
    return result;
  }

  function clearBadges() {
    document.querySelectorAll(".chat-unread-badge").forEach((b) => b.remove());
  }

  function putBadge(item, count) {
    if (!item || item.querySelector(".chat-unread-badge")) return;
    const badge = document.createElement("span");
    badge.className = "chat-unread-badge";
    badge.textContent = count > 9 ? "9+" : String(count);
    item.appendChild(badge);
  }

  let userNameById = {};

  function findItemForClient(listEl, clientId) {
    const links = listEl.querySelectorAll("a[href]");
    for (const a of links) {
      const m = (a.getAttribute("href") || "").match(/[?&]client=([^&]*)/);
      if (m && decodeURIComponent(m[1]) === String(clientId)) {
        return a.closest("#chatsList > *") || a;
      }
    }

    const name = (userNameById[clientId] || "").trim().toLowerCase();
    if (!name) return null;
    for (const item of listEl.children) {
      if (item.querySelector(".chat-unread-badge")) continue;
      if (item.textContent.toLowerCase().includes(name)) return item;
    }
    return null;
  }

  async function refresh() {
    const myId = getMyId();
    if (!myId) return;

    const chats = await fetchJson("/api/chats");
    const unread = unreadByChat(chats, myId);

    const openClient = new URLSearchParams(location.search).get("client");
    if (openClient && unread.has(String(openClient))) {
      await fetchJson("/api/chat/read", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user: myId, interlocutor: openClient }),
      });
      unread.delete(String(openClient));
    }

    const list = document.getElementById("chatsList");
    clearBadges();
    if (!list || unread.size === 0) return;

    for (const [clientId, count] of unread) {
      putBadge(findItemForClient(list, clientId), count);
    }
  }

  function tick() {
    if (document.hidden) return;
    refresh().catch(() => {});
  }

  fetchJson("/api/users")
    .then((users) => {
      userNameById = {};
      (Array.isArray(users) ? users : []).forEach((u) => {
        if (u && u.id != null) {
          userNameById[String(u.id)] =
            `${u.first_name || ""} ${u.last_name || ""}`.trim();
        }
      });
    })
    .catch(() => {});

  tick();
  setInterval(tick, POLL_MS);
})();


// ============================================
// Создание новой тренировки (add_new_work.html)
// ============================================
async function initAddWorkPage() {
  if (!document.body.classList.contains('add-work-page')) return;

  const statusEl = document.getElementById('addWorkStatus');

  const auth = await checkAuth();
  if (!auth) return;

  const { user } = auth;
  const isTrainer = user.type === 'coach' || user.type === 'trainer';
  if (!isTrainer) {
    window.location.href = 'dashboard.html';
    return;
  }

  try {
    const resp = await fetch('/api/work-plan/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ author_id: user.id })
    });

    let data = null;
    try { data = await resp.json(); } catch (e) {}

    if (!resp.ok || !data || data.id_plan == null) {
      if (statusEl) statusEl.textContent = (data && data.error) || 'Не удалось создать тренировку';
      return;
    }

    window.location.href = `work_plan.html?id=${encodeURIComponent(data.id_plan)}`;
  } catch (e) {
    console.error('[add work] ошибка:', e);
    if (statusEl) statusEl.textContent = 'Сервер недоступен';
  }
}

// ============================================
// Редактор тренировки (work_plan.html)
// ============================================
async function initWorkPlanViewPage() {
  if (!document.body.classList.contains('work-plan-view-page')) return;

  const params = new URLSearchParams(window.location.search);
  const planId = params.get('id');
  if (!planId) {
    window.location.href = 'work_plan_list.html';
    return;
  }

  const auth = await checkAuth();
  if (!auth) return;

  const { user } = auth;
  const isTrainer = user.type === 'coach' || user.type === 'trainer';
  if (!isTrainer) {
    window.location.href = 'dashboard.html';
    return;
  }

  // Элементы
  const typeBtn = document.getElementById('workPlanTypeBtn');
  const typeIcon = document.getElementById('workPlanTypeIcon');
  const titleBtn = document.getElementById('workPlanTitleBtn');
  const metaEl = document.getElementById('workPlanMeta');
  const exercisesEl = document.getElementById('workPlanExercises');
  const emptyEl = document.getElementById('workPlanEmpty');
  const addExerciseBtn = document.getElementById('workPlanAddExercise');
  const relaxInput = document.getElementById('workPlanRelaxInput');
  const saveBtn = document.getElementById('workPlanSave');
  // Модалка библиотеки упражнений
  const exLibOwn = document.getElementById('exerciseLibOwn');
  const exLibModal = document.getElementById('exerciseLibModal');
  const exLibClose = document.getElementById('exerciseLibClose');
  const exLibCats = document.getElementById('exerciseLibCats');
  const exLibSearch = document.getElementById('exerciseLibSearch');
  const exLibList = document.getElementById('exerciseLibList');
  const exLibEmpty = document.getElementById('exerciseLibEmpty');

  // Модалка названия
  const titleModal = document.getElementById('workPlanTitleModal');
  const titleOverlay = document.getElementById('workPlanTitleOverlay');
  const titleInput = document.getElementById('workPlanTitleInput');
  const titleError = document.getElementById('workPlanTitleError');
  const titleCancel = document.getElementById('workPlanTitleCancel');
  const titleSave = document.getElementById('workPlanTitleSave');

  // Модалка типа
  const typeModal = document.getElementById('workPlanTypeModal');
  const typeOverlay = document.getElementById('workPlanTypeOverlay');
  const typeSelect = document.getElementById('workPlanTypeSelect');
  const typeCancel = document.getElementById('workPlanTypeCancel');
  const typeSave = document.getElementById('workPlanTypeSave');

  // Модалка названия упражнения
  const exModal = document.getElementById('exerciseNameModal');
  const exOverlay = document.getElementById('exerciseNameOverlay');
  const exInput = document.getElementById('exerciseNameInput');
  const exCancel = document.getElementById('exerciseNameCancel');
  const exSave = document.getElementById('exerciseNameSave');

  // Видео
  const videoOverlay = document.getElementById('videoOverlay');
  const videoPlayer = document.getElementById('videoOverlayPlayer');
  const videoClose = document.getElementById('videoOverlayClose');
  const videoInput = document.getElementById('workPlanVideoInput');

  let plan = null;
  let typeIcons = [];
  let editingExerciseIndex = -1;
  let pendingVideoExIndex = -1;

  // --- Библиотека упражнений ---
  let exLibCurrentType = '';

  function openExerciseLib() {
    if (!exLibModal) return;
    exLibCurrentType = (plan.type || '').trim();
    if (exLibSearch) exLibSearch.value = '';
    renderExLibCats();
    renderExLibList();
    exLibModal.hidden = false;
    exLibModal.removeAttribute('hidden');
    exLibModal.style.display = 'flex';
    document.body.classList.add('no-scroll');
  }

  function closeExerciseLib() {
    if (!exLibModal) return;
    exLibModal.hidden = true;
    exLibModal.setAttribute('hidden', '');
    exLibModal.style.display = '';
    document.body.classList.remove('no-scroll');
  }

  function renderExLibCats() {
    if (!exLibCats) return;
    exLibCats.innerHTML = '';

    const allBtn = document.createElement('button');
    allBtn.type = 'button';
    allBtn.className = 'exercise-lib__cat' + (exLibCurrentType === '' ? ' exercise-lib__cat--active' : '');
    allBtn.textContent = 'Все';
    allBtn.addEventListener('click', () => {
      exLibCurrentType = '';
      renderExLibCats();
      renderExLibList();
    });
    exLibCats.appendChild(allBtn);

    (typeIcons || []).forEach(t => {
      const type = t.type || '';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'exercise-lib__cat' + (String(exLibCurrentType).toLowerCase() === String(type).toLowerCase() ? ' exercise-lib__cat--active' : '');
      btn.innerHTML = `<img class="exercise-lib__cat-icon" src="${escapeHtml(t.file || 'src/no_type.png')}" alt=""><span>${escapeHtml(type)}</span>`;
      btn.addEventListener('click', () => {
        exLibCurrentType = type;
        renderExLibCats();
        renderExLibList();
      });
      exLibCats.appendChild(btn);
    });
  }

  function renderExLibList() {
    if (!exLibList) return;
    exLibList.innerHTML = '';

    const query = (exLibSearch && exLibSearch.value || '').trim().toLowerCase();

    // Собираем все упражнения из всех категорий
    let all = [];
    (typeIcons || []).forEach(t => {
      const type = t.type || '';
      const file = t.file || 'src/no_type.png';
      const exercises = Array.isArray(t.exercise) ? t.exercise : [];
      exercises.forEach(ex => {
        if (!ex || typeof ex !== 'object') return;
        all.push({
          type,
          file,
          name: ex.name || 'Упражнение',
          video: ex.video || '',
          description: ex.description || ''
        });
      });
    });

    // Фильтр по поиску (по name, по всем категориям)
    let filtered = all;
    if (query) {
      filtered = all.filter(item => String(item.name).toLowerCase().includes(query));
    }

    // Если выбрана категория — оставляем только её
    if (exLibCurrentType) {
      const byType = filtered.filter(item => String(item.type).toLowerCase() === String(exLibCurrentType).toLowerCase());
      const others = filtered.filter(item => String(item.type).toLowerCase() !== String(exLibCurrentType).toLowerCase());
      filtered = [...byType, ...others];
    }

    if (filtered.length === 0) {
      if (exLibEmpty) exLibEmpty.hidden = false;
      return;
    }
    if (exLibEmpty) exLibEmpty.hidden = true;

    filtered.forEach(item => {
      const card = document.createElement('div');
      card.className = 'exercise-lib__card';

      const hasVideo = !!(item.video && String(item.video).trim());
      const videoSrc = hasVideo ? item.video : 'src/no_video_work.mp4';

      card.innerHTML = `
        <div class="exercise-lib__thumb">
          <video class="exercise-lib__video" src="${escapeHtml(videoSrc)}" muted preload="metadata" playsinline></video>
          ${hasVideo ? '<button type="button" class="exercise-lib__play" aria-label="Видео">▶</button>' : ''}
          <button type="button" class="exercise-lib__add" aria-label="Добавить">+</button>
        </div>
        <div class="exercise-lib__name">${escapeHtml(item.name)}</div>
        <div class="exercise-lib__type">${escapeHtml(item.type)}</div>
      `;

      const addBtn = card.querySelector('.exercise-lib__add');
      if (addBtn) {
        addBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          addExerciseFromLib(item);
        });
      }

      const playBtn = card.querySelector('.exercise-lib__play');
      if (playBtn && hasVideo && videoPlayer && videoOverlay) {
        playBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          videoPlayer.src = videoSrc;
          videoOverlay.hidden = false;
          videoPlayer.play().catch(() => {});
        });
      }

      exLibList.appendChild(card);
    });
  }

  function addExerciseFromLib(item) {
    if (!Array.isArray(plan.exercise)) plan.exercise = [];
    plan.exercise.push({
      video: item.video || '',
      name: item.name || 'Упражнение',
      description: item.description || '',
      sets: [{ rep: 12, weight: 20, time: Number(relaxInput && relaxInput.value) || 120 }]
    });
    renderExercises();
    renderHead();
    closeExerciseLib();
  }

  // --- Загрузка ---
  try {
    const resp = await fetch(`/api/work-plan?id=${encodeURIComponent(planId)}&nocache=${Date.now()}`, { cache: 'no-store' });
    if (!resp.ok) {
      window.location.href = 'work_plan_list.html';
      return;
    }
    plan = await resp.json();
  } catch (e) {
    console.error('[work-plan] ошибка загрузки:', e);
    window.location.href = 'work_plan_list.html';
    return;
  }

  if (String(plan.author_id) !== String(user.id)) {
    window.location.href = 'dashboard.html';
    return;
  }

  try {
    const resp = await fetch('/api/type-icons?nocache=' + Date.now(), { cache: 'no-store' });
    if (resp.ok) {
      const data = await resp.json();
      typeIcons = Array.isArray(data) ? data : [];
    }
  } catch (e) {
    typeIcons = [];
  }

  // --- Хелперы ---
  function findTypeIcon(typeName) {
    if (!typeName) return 'src/no_type.png';
    const lower = String(typeName).toLowerCase();
    const found = (typeIcons || []).find(t => t && String(t.type || '').toLowerCase() === lower);
    return (found && found.file) ? found.file : 'src/no_type.png';
  }

  function formatDuration(seconds) {
    const s = Math.max(0, Math.round(Number(seconds) || 0));
    const m = Math.round(s / 60);
    return m + ' мин';
  }

  function countSets(exercises) {
    return (exercises || []).reduce((acc, ex) => acc + ((ex && Array.isArray(ex.sets)) ? ex.sets.length : 0), 0);
  }

  function computeDuration() {
    const relax = Number(relaxInput && relaxInput.value) || Number(plan.relax) || 0;
    const totalSets = countSets(plan.exercise);
    return relax * Math.max(0, totalSets - 1);
  }

  function renderHead() {
    const title = plan.title || 'Новая тренировка';
    if (titleBtn) titleBtn.textContent = title;
    if (typeIcon) typeIcon.src = findTypeIcon(plan.type);
    if (metaEl) {
      const exCount = Array.isArray(plan.exercise) ? plan.exercise.length : 0;
      metaEl.textContent = `${exCount} упражнений · ${formatDuration(computeDuration())}`;
    }
  }

  function renderExercises() {
    if (!exercisesEl) return;
    exercisesEl.innerHTML = '';

    const list = Array.isArray(plan.exercise) ? plan.exercise : [];

    if (list.length === 0) {
      if (emptyEl) emptyEl.hidden = false;
      return;
    }
    if (emptyEl) emptyEl.hidden = true;

    list.forEach((ex, exIndex) => {
      const card = document.createElement('div');
      card.className = 'exercise-card';
      card.dataset.index = String(exIndex);

      const hasVideo = !!(ex && ex.video && String(ex.video).trim());
      const videoSrc = hasVideo ? ex.video : 'src/no_video_work.mp4';

      card.innerHTML = `
        <div class="exercise-card__head">
          <div class="exercise-card__thumbs" data-thumb>
            <video class="exercise-card__thumb" src="${escapeHtml(videoSrc)}" muted preload="metadata" playsinline></video>
            <span class="exercise-card__thumb-hint">${hasVideo ? 'Заменить' : 'Добавить видео'}</span>
          </div>
          <div class="exercise-card__info">
            <button type="button" class="exercise-card__name">${escapeHtml(ex.name || 'Упражнение')}</button>
          </div>
          <div class="exercise-card__arrows">
            <button type="button" class="exercise-card__arrow exercise-card__arrow--up" data-act="up" aria-label="Выше" ${exIndex === 0 ? 'disabled' : ''}>
              <img width="18" height="18" src="src/arrow.png" alt="Выше" style="transform: rotate(90deg);"/>
            </button>
            <button type="button" class="exercise-card__arrow exercise-card__arrow--down" data-act="down" aria-label="Ниже" ${exIndex === list.length - 1 ? 'disabled' : ''}>
              <img width="18" height="18" src="src/arrow.png" alt="Ниже" style="transform: rotate(270deg);"/>
            </button>
          </div>
          <button type="button" class="exercise-card__toggle" aria-label="Настройки подходов">
            <img width="18" height="18" src="src/arrow.png" alt="Развернуть" style="transform: rotate(180deg);"/>
          </button>
        </div>
        <div class="exercise-card__body" hidden>
          <div class="exercise-sets" data-sets></div>
          <button type="button" class="exercise-sets__add" data-add-set>+ Добавить подход</button>
          <button type="button" class="exercise-set__remove-ex" data-remove-ex>Удалить упражнение</button>
        </div>
      `;

      // Миниатюра: клик → выбор видео
      const thumbWrap = card.querySelector('[data-thumb]');
      if (thumbWrap) {
        thumbWrap.addEventListener('click', () => {
          selectVideoForExercise(exIndex);
        });
      }

      const nameBtn = card.querySelector('.exercise-card__name');
      if (nameBtn) {
        nameBtn.addEventListener('click', () => {
          editingExerciseIndex = exIndex;
          if (exInput) exInput.value = (ex && ex.name) || '';
          if (exModal) { exModal.hidden = false; exModal.style.display = 'flex'; document.body.classList.add('no-scroll'); }
          setTimeout(() => { if (exInput) exInput.focus(); }, 0);
        });
      }

      const upBtn = card.querySelector('[data-act="up"]');
      const downBtn = card.querySelector('[data-act="down"]');
      if (upBtn) upBtn.addEventListener('click', () => moveExercise(exIndex, -1));
      if (downBtn) downBtn.addEventListener('click', () => moveExercise(exIndex, 1));

      const toggleBtn = card.querySelector('.exercise-card__toggle');
      const bodyEl = card.querySelector('.exercise-card__body');
      if (toggleBtn && bodyEl) {
        toggleBtn.addEventListener('click', () => {
          bodyEl.hidden = !bodyEl.hidden;
          const img = toggleBtn.querySelector('img');
          if (img) img.style.transform = bodyEl.hidden ? 'rotate(180deg)' : 'rotate(270deg)';
        });
      }

      const setsEl = card.querySelector('[data-sets]');
      const addSetBtn = card.querySelector('[data-add-set]');
      const removeExBtn = card.querySelector('[data-remove-ex]');
      if (removeExBtn) {
        removeExBtn.addEventListener('click', () => {
          const list = plan.exercise;
          if (!Array.isArray(list)) return;
          list.splice(exIndex, 1);
          renderExercises();
          renderHead();
        });
      }

      if (setsEl) renderExerciseSets(setsEl, ex);

      if (addSetBtn) {
        addSetBtn.addEventListener('click', () => {
          if (!plan.exercise[exIndex].sets) plan.exercise[exIndex].sets = [];
          plan.exercise[exIndex].sets.push({ rep: 12, weight: 20, time: Number(relaxInput && relaxInput.value) || 120 });
          renderExerciseSets(setsEl, plan.exercise[exIndex]);
          renderHead();
        });
      }

      exercisesEl.appendChild(card);
    });
  }

  function renderExerciseSets(container, ex) {
    container.innerHTML = '';
    const sets = Array.isArray(ex && ex.sets) ? ex.sets : [];

    sets.forEach((set, setIndex) => {
      const row = document.createElement('div');
      row.className = 'exercise-set';
      row.innerHTML = `
        <span class="exercise-set__num">${setIndex + 1}</span>
        <input type="number" class="exercise-set__input exercise-set__input--weight" min="0" step="0.5" placeholder="Вес" value="${set && set.weight != null ? escapeHtml(String(set.weight)) : ''}">
        <input type="number" class="exercise-set__input exercise-set__input--rep" min="0" step="1" placeholder="Повторы" value="${set && set.rep != null ? escapeHtml(String(set.rep)) : ''}">
        <button type="button" class="exercise-set__remove" aria-label="Удалить подход" ${setIndex === 0 ? 'hidden' : ''}>×</button>
      `;

      const weightInput = row.querySelector('.exercise-set__input--weight');
      const repInput = row.querySelector('.exercise-set__input--rep');
      const removeBtn = row.querySelector('.exercise-set__remove');

      if (weightInput) {
        weightInput.addEventListener('input', () => {
          const n = Number(weightInput.value);
          if (Number.isFinite(n)) sets[setIndex].weight = n;
        });
      }
      if (repInput) {
        repInput.addEventListener('input', () => {
          const n = Number(repInput.value);
          if (Number.isFinite(n)) sets[setIndex].rep = n;
        });
      }
      if (removeBtn) {
        removeBtn.addEventListener('click', () => {
          if (setIndex === 0) return;
          sets.splice(setIndex, 1);
          renderExerciseSets(container, ex);
          renderHead();
        });
      }

      container.appendChild(row);
    });
  }

  function moveExercise(index, delta) {
    const list = plan.exercise;
    const target = index + delta;
    if (target < 0 || target >= list.length) return;
    const [item] = list.splice(index, 1);
    list.splice(target, 0, item);
    renderExercises();
  }

  // --- Выбор видео ---
  function selectVideoForExercise(exIndex) {
    pendingVideoExIndex = exIndex;
    if (videoInput) {
      videoInput.value = '';
      videoInput.click();
    }
  }

  if (videoInput) {
    videoInput.addEventListener('change', () => {
      const file = videoInput.files && videoInput.files[0];
      if (!file || pendingVideoExIndex < 0) return;

      if (!file.type.startsWith('video/')) {
        alert('Выберите видеофайл');
        return;
      }
      if (file.size > 100 * 1024 * 1024) {
        alert('Файл слишком большой (максимум 100 МБ)');
        return;
      }

      const reader = new FileReader();
      reader.onload = async (ev) => {
        const dataUrl = ev.target.result;
        try {
          const resp = await fetch('/api/work-plan/exercise-video', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              id_plan: plan.id_plan,
              exercise_index: pendingVideoExIndex,
              video: dataUrl
            })
          });

          let data = null;
          try { data = await resp.json(); } catch (e) {}

          if (!resp.ok || !data || !data.video) {
            alert((data && data.error) || 'Не удалось загрузить видео');
            return;
          }

          if (plan.exercise[pendingVideoExIndex]) {
            plan.exercise[pendingVideoExIndex].video = data.video;
          }
          pendingVideoExIndex = -1;
          renderExercises();
        } catch (e) {
          console.error('[work-plan] ошибка загрузки видео:', e);
          alert('Сервер недоступен');
        }
      };
      reader.readAsDataURL(file);
    });
  }

  // --- Модалки ---
  function openTitleModal() {
    if (!titleModal || !titleInput) return;
    titleInput.value = plan.title || '';
    if (titleError) { titleError.hidden = true; titleError.textContent = ''; }
    titleModal.hidden = false;
    titleModal.style.display = 'flex';
    document.body.classList.add('no-scroll');
    setTimeout(() => titleInput.focus(), 0);
  }

  function closeTitleModal() {
    if (!titleModal) return;
    titleModal.hidden = true;
    titleModal.style.display = '';
    document.body.classList.remove('no-scroll');
  }

  function openTypeModal() {
    if (!typeModal || !typeSelect) return;
    typeSelect.innerHTML = '';
    const emptyOpt = document.createElement('option');
    emptyOpt.value = '';
    emptyOpt.textContent = '— Не выбран —';
    typeSelect.appendChild(emptyOpt);

    (typeIcons || []).forEach(t => {
      const opt = document.createElement('option');
      opt.value = t.type || '';
      opt.textContent = t.type || '';
      if (String(t.type || '').toLowerCase() === String(plan.type || '').toLowerCase()) opt.selected = true;
      typeSelect.appendChild(opt);
    });

    typeModal.hidden = false;
    typeModal.style.display = 'flex';
    document.body.classList.add('no-scroll');
  }

  function closeTypeModal() {
    if (!typeModal) return;
    typeModal.hidden = true;
    typeModal.style.display = '';
    document.body.classList.remove('no-scroll');
  }

  function closeExModal() {
    if (!exModal) return;
    exModal.hidden = true;
    exModal.style.display = '';
    document.body.classList.remove('no-scroll');
    editingExerciseIndex = -1;
  }

  // --- Кнопки ---
  if (exLibOwn) {
    exLibOwn.addEventListener('click', () => {
      if (!Array.isArray(plan.exercise)) plan.exercise = [];
      plan.exercise.push({
        video: '',
        name: 'Новое упражнение',
        description: '',
        sets: [{ rep: 12, weight: 20, time: Number(relaxInput && relaxInput.value) || 120 }]
      });
      renderExercises();
      renderHead();
      closeExerciseLib();
    });
  }
  if (typeBtn) typeBtn.addEventListener('click', openTypeModal);
  if (titleBtn) titleBtn.addEventListener('click', openTitleModal);

  if (exLibClose) exLibClose.addEventListener('click', closeExerciseLib);
  if (exLibModal) {
    exLibModal.addEventListener('click', (e) => {
      if (e.target === exLibModal) closeExerciseLib();
    });
  }
  if (exLibSearch) {
    exLibSearch.addEventListener('input', renderExLibList);
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && exLibModal && !exLibModal.hidden) closeExerciseLib();
  });

  if (titleOverlay) titleOverlay.addEventListener('click', closeTitleModal);
  if (titleCancel) titleCancel.addEventListener('click', closeTitleModal);
  if (titleSave) {
    titleSave.addEventListener('click', () => {
      const val = (titleInput && titleInput.value || '').trim();
      if (!val) {
        if (titleError) { titleError.hidden = false; titleError.textContent = 'Введите название'; }
        return;
      }
      plan.title = val;
      closeTitleModal();
      renderHead();
    });
  }

  if (typeOverlay) typeOverlay.addEventListener('click', closeTypeModal);
  if (typeCancel) typeCancel.addEventListener('click', closeTypeModal);
  if (typeSave) {
    typeSave.addEventListener('click', () => {
      plan.type = typeSelect ? typeSelect.value : '';
      closeTypeModal();
      renderHead();
    });
  }

  if (exOverlay) exOverlay.addEventListener('click', closeExModal);
  if (exCancel) exCancel.addEventListener('click', closeExModal);
  if (exSave) {
    exSave.addEventListener('click', () => {
      if (editingExerciseIndex < 0 || !plan.exercise[editingExerciseIndex]) { closeExModal(); return; }
      const val = (exInput && exInput.value || '').trim();
      if (!val) { closeExModal(); return; }
      plan.exercise[editingExerciseIndex].name = val;
      closeExModal();
      renderExercises();
    });
  }

  if (addExerciseBtn) {
    addExerciseBtn.addEventListener('click', openExerciseLib);
  }

  if (relaxInput) {
    relaxInput.value = plan.relax != null ? String(plan.relax) : '120';
    relaxInput.addEventListener('input', () => {
      const n = Number(relaxInput.value);
      if (Number.isFinite(n) && n >= 0) {
        plan.relax = n;
        renderHead();
      }
    });
  }

  if (saveBtn) {
    saveBtn.addEventListener('click', async () => {
      const title = (plan.title || '').trim();
      if (!title) {
        alert('Введите название тренировки');
        return;
      }
      const relaxVal = Number(plan.relax) || 0;
      (plan.exercise || []).forEach(ex => {
        (ex.sets || []).forEach(s => { s.time = relaxVal; });
      });

      try {
        const resp = await fetch('/api/work-plan/update', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id_plan: plan.id_plan,
            author_id: user.id,
            title: plan.title,
            type: plan.type || '',
            relax: relaxVal,
            exercise: plan.exercise || []
          })
        });

        let data = null;
        try { data = await resp.json(); } catch (e) {}

        if (!resp.ok) {
          alert((data && data.error) || 'Не удалось сохранить');
          return;
        }
        saveBtn.textContent = 'Сохранено';
        setTimeout(() => { saveBtn.textContent = 'Сохранить'; }, 1500);
      } catch (e) {
        console.error('[work-plan] ошибка сохранения:', e);
        alert('Сервер недоступен');
      }
    });
  }

  // Первичная отрисовка
  renderHead();
  renderExercises();
}

// ============ МОЙ ПРОФИЛЬ (новая версия) ============
function initProfile() {
  if (!document.body.classList.contains('profile-page')) return;

  const GENDER_LABELS = { man: 'Мужской', woman: 'Женский' };
  const PURPOSE_LABELS = { maintenance: 'Поддержание', loss: 'Похудение', gain: 'Набор массы' };

  const FIELD_TITLES = {
    gender: 'Пол',
    age: 'Возраст',
    height: 'Рост',
    purpose: 'Цель',
    phone: 'Номер телефона',
    social: 'Соц. сеть',
    weight: 'Вес (кг)',
    couch: 'Код тренера'
  };

  const avatarEl = document.getElementById('profileAvatar');
  const nameEl = document.getElementById('clientProfileName');
  const metaEl = document.getElementById('clientProfileMeta');
  const errorEl = document.getElementById('profileError');
  const photoInput = document.getElementById('clientProfilePhotoInput');

  const toggleBtn = document.getElementById('clientProfileToggle');
  const fieldsEl = document.getElementById('clientProfileFields');

  const openChatBtn = document.getElementById('openChatBtn');
  if (openChatBtn) openChatBtn.style.display = 'none';

  const modal = document.getElementById('profileModal');
  const modalOverlay = document.getElementById('profileModalOverlay');
  const modalTitle = document.getElementById('profileModalTitle');
  const modalInput = document.getElementById('profileModalInput');
  const modalSelect = document.getElementById('profileModalSelect');
  const modalHint = document.getElementById('profileModalHint');
  const modalCancel = document.getElementById('profileModalCancel');
  const modalSave = document.getElementById('profileModalSave');

  const valueEls = {
    gender: document.getElementById('clientGenderValue'),
    age: document.getElementById('clientAgeValue'),
    height: document.getElementById('clientHeightValue'),
    purpose: document.getElementById('clientPurposeValue'),
    phone: document.getElementById('clientPhoneValue'),
    social: document.getElementById('clientSocialValue'),
    weight: document.getElementById('clientWeightValue'),
    couch: document.getElementById('clientCouchValue')
  };

  let currentUser = null;
  let editingField = null;
  let editingType = 'text';

  function showError(text) {
    if (errorEl) errorEl.textContent = text || '';
  }

  function renderProfile(user) {
    currentUser = user;

    const fullName = `${user.first_name || ''} ${user.last_name || ''}`.trim() || 'Пользователь';
    if (nameEl) nameEl.textContent = fullName;
    if (metaEl) metaEl.textContent = user.phone || '';
    if (avatarEl) avatarEl.src = user.photo || 'src/no_photo.png';

    const gender = user.gender || 'man';
    if (valueEls.gender) valueEls.gender.textContent = GENDER_LABELS[gender] || gender;
    if (valueEls.age) valueEls.age.textContent = user.age ? String(user.age) : '—';
    if (valueEls.height) valueEls.height.textContent = user.height ? `${user.height} см` : '—';
    if (valueEls.purpose) valueEls.purpose.textContent = PURPOSE_LABELS[user.purpose] || (user.purpose || '—');
    if (valueEls.phone) valueEls.phone.textContent = user.phone || '—';
    if (valueEls.social) valueEls.social.textContent = user.social || '—';
    if (valueEls.weight) valueEls.weight.textContent = user.weight ? `${user.weight} кг` : '—';
    if (valueEls.couch) valueEls.couch.textContent = user.couch || '—';
  }

  async function renderTrainerCode(user) {
    const isTrainer = user.type === 'coach' || user.type === 'trainer';
    if (!isTrainer) return;

    try {
      const resp = await fetch(`/api/couch?id=${encodeURIComponent(user.id)}&nocache=${Date.now()}`, { cache: 'no-store' });
      if (resp.ok) {
        const card = await resp.json();
        if (card && card.code && valueEls.couch) {
          valueEls.couch.textContent = String(card.code).toUpperCase();
        }
      }
    } catch (e) {
      console.warn('[profile] не удалось загрузить код тренера:', e);
    }
  }

  function loadProfile() {
    return checkAuth().then(auth => {
      if (!auth) return;
      renderProfile(auth.user);
      renderTrainerCode(auth.user);
      renderTrainerPlansLink(auth.user);
    });
  }
  async function renderTrainerPlansLink(user) {
    const link = document.getElementById('trainerPlansLink');
    const countEl = document.getElementById('trainerPlansCount');
    if (!link || !countEl) return;

    const isTrainer = user.type === 'coach' || user.type === 'trainer';
    if (!isTrainer) {
      link.hidden = true;
      return;
    }

    try {
      const resp = await fetch(`/api/work-plans?author_id=${encodeURIComponent(user.id)}&nocache=${Date.now()}`, { cache: 'no-store' });
      if (!resp.ok) { link.hidden = true; return; }
      const plans = await resp.json();
      const count = Array.isArray(plans) ? plans.length : 0;
      countEl.textContent = String(count);
      link.hidden = false;
    } catch (e) {
      link.hidden = true;
    }
  }

  async function saveField(field, value) {
    if (!currentUser || !field) return;

    try {
      const payload = { id: currentUser.id };
      payload[field] = value;

      const response = await fetch('/api/user/profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      let data = null;
      try { data = await response.json(); } catch (err) {}

      if (!response.ok) {
        showError((data && data.error) || 'Не удалось сохранить');
        return;
      }

      showError('');
      await loadProfile();
    } catch (err) {
      console.error('[profile] ошибка сохранения:', err);
      showError('Сервер недоступен');
    }
  }

  function getOptionsForField(field) {
    if (field === 'gender') {
      return [
        { value: 'man', label: 'Мужской' },
        { value: 'woman', label: 'Женский' }
      ];
    }
    if (field === 'purpose') {
      return [
        { value: 'maintenance', label: 'Поддержание' },
        { value: 'loss', label: 'Похудение' },
        { value: 'gain', label: 'Набор массы' }
      ];
    }
    return [];
  }

  function openProfileModal(field, type) {
    if (!currentUser || !modal) return;

    editingField = field;
    editingType = type;

    if (modalTitle) modalTitle.textContent = FIELD_TITLES[field] || field;

    if (modalInput) { modalInput.hidden = true; modalInput.value = ''; }
    if (modalSelect) { modalSelect.hidden = true; modalSelect.innerHTML = ''; }
    if (modalHint) { modalHint.hidden = true; modalHint.textContent = ''; }

    if (type === 'select') {
      if (modalSelect) {
        const options = getOptionsForField(field);
        const raw = currentUser[field] != null ? currentUser[field] : '';
        options.forEach(opt => {
          const o = document.createElement('option');
          o.value = opt.value;
          o.textContent = opt.label;
          if (String(opt.value) === String(raw)) o.selected = true;
          modalSelect.appendChild(o);
        });
        modalSelect.hidden = false;
        setTimeout(() => modalSelect.focus(), 0);
      }
    } else {
      if (modalInput) {
        modalInput.hidden = false;

        if (field === 'phone') {
          modalInput.type = 'tel';
          modalInput.value = formatPhoneInput(currentUser.phone || '');
          modalInput.placeholder = '+7 (___) ___-__-__';
          if (modalHint) {
            modalHint.hidden = false;
            modalHint.textContent = 'Формат: +7 (999) 123-45-67';
          }
        } else {
          modalInput.type = type === 'number' ? 'number' : 'text';
          modalInput.value = currentUser[field] != null ? String(currentUser[field]) : '';
          modalInput.placeholder = '';
          if (type === 'number') modalInput.step = '1';
        }

        setTimeout(() => modalInput.focus(), 0);
      }
    }

    modal.hidden = false;
    modal.removeAttribute('hidden');
    modal.style.display = 'flex';
    document.body.classList.add('no-scroll');
  }

  function closeProfileModal() {
    if (!modal) return;
    modal.hidden = true;
    modal.setAttribute('hidden', '');
    modal.style.display = '';
    document.body.classList.remove('no-scroll');
    editingField = null;
  }

  if (toggleBtn && fieldsEl) {
    toggleBtn.addEventListener('click', () => {
      fieldsEl.hidden = !fieldsEl.hidden;
      toggleBtn.classList.toggle('is-open', !fieldsEl.hidden);
    });
  }

  document.querySelectorAll('.profile-row').forEach(row => {
    row.addEventListener('click', () => {
      const field = row.getAttribute('data-field');
      const type = row.getAttribute('data-type') || 'text';

      const isTrainer = currentUser && (currentUser.type === 'coach' || currentUser.type === 'trainer');
      if (field === 'couch' && isTrainer) {
        return;
      }

      openProfileModal(field, type);
    });
  });

  if (modalOverlay) modalOverlay.addEventListener('click', closeProfileModal);
  if (modalCancel) modalCancel.addEventListener('click', closeProfileModal);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && modal && !modal.hidden) {
      closeProfileModal();
    }
  });

  if (modalInput) {
    modalInput.addEventListener('input', () => {
      if (editingField === 'phone') {
        modalInput.value = formatPhoneInput(modalInput.value);
        try {
          modalInput.setSelectionRange(modalInput.value.length, modalInput.value.length);
        } catch (e) {}
      }
    });
  }

  if (modalSave) {
    modalSave.addEventListener('click', async () => {
      if (!editingField) return;

      const field = editingField;
      const type = editingType;

      let newValue;

      if (type === 'select') {
        newValue = modalSelect ? modalSelect.value : '';
      } else {
        const raw = modalInput ? modalInput.value : '';

        if (field === 'phone') {
          newValue = normalizePhoneForSave(raw);
        } else if (type === 'number') {
          const n = Number(raw);
          newValue = Number.isFinite(n) ? n : 0;
        } else {
          newValue = String(raw || '').trim();
        }
      }

      closeProfileModal();
      await saveField(field, newValue);
    });
  }

  if (photoInput) {
    photoInput.addEventListener('change', () => {
      const file = photoInput.files && photoInput.files[0];
      if (!file) return;

      if (!file.type.startsWith('image/')) {
        showError('Выберите изображение');
        return;
      }

      if (file.size > 5 * 1024 * 1024) {
        showError('Файл слишком большой (максимум 5 МБ)');
        return;
      }

      const reader = new FileReader();
      reader.onload = async (ev) => {
        const dataUrl = ev.target.result;

        try {
          const userId = (currentUser && currentUser.id) || localStorage.getItem('userId');
          const response = await fetch('/api/user/photo', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: userId, photo: dataUrl })
          });

          let data = null;
          try { data = await response.json(); } catch (err) {}

          if (!response.ok) {
            showError((data && data.error) || 'Ошибка сохранения фото');
            return;
          }

          if (avatarEl) avatarEl.src = data.photo || dataUrl;
          showError('');
          await loadProfile();
        } catch (err) {
          console.error('[profile] ошибка фото:', err);
          showError('Сервер недоступен');
        }
      };
      reader.readAsDataURL(file);
    });
  }

  loadProfile();
}


/* ===== Ближайшая тренировка / бронь (дашборд клиента) ===== */
(function () {
  var MONTHS = ["января", "февраля", "марта", "апреля", "мая", "июня",
    "июля", "августа", "сентября", "октября", "ноября", "декабря"];

  function pad(n) { return n < 10 ? "0" + n : "" + n; }

  function getCurrentUserId() {
    try { return localStorage.getItem("userId"); } catch (e) { return null; }
  }

  function formatDate(d, now) {
    var dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    var visitStart = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    var diffDays = Math.round((visitStart - dayStart) / 86400000);
    var text = d.getDate() + " " + MONTHS[d.getMonth()];
    if (diffDays === 0) return "Сегодня, " + text;
    if (diffDays === 1) return "Завтра, " + text;
    return text;
  }

  function statusText(status) {
    if (status === "carried_out") return "Проведена";
    if (status === "written_off") return "Списана";
    return "Ожидается";
  }

  function formatDuration(seconds) {
    var s = Math.max(0, Math.round(Number(seconds) || 0));
    var m = Math.round(s / 60);
    if (m < 60) return m + " мин";
    var h = Math.floor(m / 60);
    var mm = m % 60;
    return h + " ч" + (mm ? " " + mm + " мин" : "");
  }

  var panel = document.getElementById("nextWorkoutPanel");
  var whenEl = document.getElementById("nextWorkoutWhen");
  var timeEl = document.getElementById("nextWorkoutTime");
  var statusEl = document.getElementById("nextWorkoutStatus");
  var typeEl = document.getElementById("nextWorkoutType");
  var titleEl = document.getElementById("nextWorkoutTitle");
  var durationEl = document.getElementById("nextWorkoutDuration");
  var exercisesEl = document.getElementById("nextWorkoutExercises");
  var btnEl = document.getElementById("nextWorkoutBtn");
  var bookBtn = document.getElementById("nextWorkoutBookBtn");
  var cancelBtn = document.getElementById("nextWorkoutCancelBtn");

  if (!panel || !whenEl || !timeEl || !statusEl) return;

  function resetMeta() {
    if (typeEl) typeEl.textContent = "";
    if (titleEl) titleEl.textContent = "";
    if (durationEl) durationEl.textContent = "";
    if (exercisesEl) exercisesEl.textContent = "";
    if (btnEl) btnEl.hidden = true;
    if (bookBtn) bookBtn.hidden = true;
    if (cancelBtn) cancelBtn.hidden = true;
  }

  function showEmpty() {
    resetMeta();
    whenEl.textContent = "Записи на тренировку нет";
    timeEl.textContent = "";
    statusEl.textContent = "";
    if (bookBtn) bookBtn.hidden = false;
    panel.hidden = false;
  }

  function showFuture(visit, d) {
    resetMeta();
    whenEl.textContent = formatDate(d, new Date());
    timeEl.textContent = pad(d.getHours()) + ":" + pad(d.getMinutes());
    statusEl.textContent = statusText(visit.status);
    if (typeEl) typeEl.textContent = visit.type || "";
    if (titleEl) titleEl.textContent = visit.title || "";
    if (durationEl) durationEl.textContent = visit.duration_seconds ? "⏱ " + formatDuration(visit.duration_seconds) : "";
    if (exercisesEl) exercisesEl.textContent = visit.exercise_count ? "💪 " + visit.exercise_count : "";
    if (btnEl) btnEl.hidden = true;
    panel.hidden = false;
  }

  function showToday(visit, d) {
    resetMeta();
    whenEl.textContent = formatDate(d, new Date());
    timeEl.textContent = pad(d.getHours()) + ":" + pad(d.getMinutes());
    statusEl.textContent = statusText(visit.status);
    if (typeEl) typeEl.textContent = visit.type || "";
    if (titleEl) titleEl.textContent = visit.title || "";
    if (durationEl) durationEl.textContent = visit.duration_seconds ? "⏱ " + formatDuration(visit.duration_seconds) : "";
    if (exercisesEl) exercisesEl.textContent = visit.exercise_count ? "💪 " + visit.exercise_count : "";
    var noStart = visit.status === "carried_out" || visit.status === "written_off";
    if (btnEl) btnEl.hidden = noStart;
    panel.hidden = false;
  }

  function showPendingBooking(req) {
    resetMeta();
    var d = new Date(String(req.desired_date) + "T" + String(req.desired_time || "00:00"));
    whenEl.textContent = isNaN(d) ? "Заявка отправлена" : "Заявка на " + formatDate(d, new Date());
    timeEl.textContent = isNaN(d) ? "" : pad(d.getHours()) + ":" + pad(d.getMinutes());
    statusEl.textContent = "Ожидает подтверждения";
    if (cancelBtn) cancelBtn.hidden = false;
    panel.hidden = false;
  }

  function showRejectedBooking(req) {
    resetMeta();
    var d = new Date(String(req.desired_date) + "T" + String(req.desired_time || "00:00"));
    whenEl.textContent = isNaN(d) ? "Заявка отклонена" : "Заявка на " + formatDate(d, new Date()) + " отклонена";
    timeEl.textContent = "";
    statusEl.textContent = "";
    if (bookBtn) bookBtn.hidden = false;
    panel.hidden = false;
  }

  function load() {
    var id = getCurrentUserId();
    if (!id) { panel.hidden = true; return; }

    fetch("/api/user?id=" + encodeURIComponent(id) + "&nocache=" + Date.now(), { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (user) {
        if (!user) { panel.hidden = true; return; }
        var isTrainer = user.type === "coach" || user.type === "trainer";
        if (isTrainer) { panel.hidden = true; return; }

        // Сначала проверяем pending-заявки
        fetch("/api/booking/requests?client_id=" + encodeURIComponent(id) + "&nocache=" + Date.now(), { cache: "no-store" })
          .then(function (r) { return r.ok ? r.json() : []; })
          .then(function (reqs) {
            var list = Array.isArray(reqs) ? reqs : [];
            var now = new Date();

            // Удаляем/игнорируем просроченные pending (по дате/времени)
            var pending = null;
            var rejected = null;
            list.forEach(function (req) {
              if (!req || typeof req !== "object") return;
              var d = new Date(String(req.desired_date) + "T" + String(req.desired_time || "00:00"));
              if (req.status === "pending") {
                if (!isNaN(d) && d < now) return; // просрочено — игнор
                if (!pending) pending = req;
              } else if (req.status === "rejected") {
                rejected = req;
              }
            });

            if (pending) { showPendingBooking(pending); return; }
            if (rejected) { showRejectedBooking(rejected); return; }

            // Нет pending/rejected — смотрим визит (сегодня/будущее)
            fetch("/api/next-visit?id=" + encodeURIComponent(id) + "&nocache=" + Date.now(), { cache: "no-store" })
              .then(function (r) { return r.json(); })
              .then(function (data) {
                var visit = data && data.visit;
                if (!visit || !visit.date) { showEmpty(); return; }
                var d = new Date(String(visit.date).replace(" ", "T"));
                if (isNaN(d)) { showEmpty(); return; }

                var isToday = (visit.is_today === true);
                if (isToday) showToday(visit, d);
                else showFuture(visit, d);
              })
              .catch(function () { showEmpty(); });
          })
          .catch(function () {
            // если бронь не загрузилась — пробуем визит
            fetch("/api/next-visit?id=" + encodeURIComponent(id) + "&nocache=" + Date.now(), { cache: "no-store" })
              .then(function (r) { return r.json(); })
              .then(function (data) {
                var visit = data && data.visit;
                if (!visit || !visit.date) { showEmpty(); return; }
                var d = new Date(String(visit.date).replace(" ", "T"));
                if (isNaN(d)) { showEmpty(); return; }
                var isToday = (function () {
                  var n = new Date();
                  return d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
                })();
                if (isToday) showToday(visit, d); else showFuture(visit, d);
              })
              .catch(function () { showEmpty(); });
          });
      })
      .catch(function () { panel.hidden = true; });
  }

  // Кнопка «Записаться» → модалка
  var bookingModal = document.getElementById("bookingModal");
  var bookingOverlay = document.getElementById("bookingOverlay");
  var bookingDate = document.getElementById("bookingDate");
  var bookingTime = document.getElementById("bookingTime");
  var bookingSubmit = document.getElementById("bookingSubmit");
  var bookingCancel = document.getElementById("bookingCancel");
  var bookingError = document.getElementById("bookingError");

  function openBookingModal() {
    if (!bookingModal) return;
    if (bookingDate) {
      var t = new Date();
      bookingDate.value = `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`;
    }
    if (bookingTime) bookingTime.value = "";
    if (bookingError) { bookingError.hidden = true; bookingError.textContent = ""; }
    bookingModal.hidden = false;
    bookingModal.removeAttribute("hidden");
    bookingModal.style.display = "flex";
    document.body.classList.add("no-scroll");
  }

  function closeBookingModal() {
    if (!bookingModal) return;
    bookingModal.hidden = true;
    bookingModal.setAttribute("hidden", "");
    bookingModal.style.display = "";
    document.body.classList.remove("no-scroll");
  }

  if (bookBtn) bookBtn.addEventListener("click", openBookingModal);
  if (bookingOverlay) bookingOverlay.addEventListener("click", closeBookingModal);
  if (bookingCancel) bookingCancel.addEventListener("click", closeBookingModal);

  if (bookingSubmit) {
    bookingSubmit.addEventListener("click", async function () {
      var date = bookingDate ? bookingDate.value : "";
      var time = bookingTime ? bookingTime.value : "";
      if (!date || !time) {
        if (bookingError) { bookingError.hidden = false; bookingError.textContent = "Укажите дату и время"; }
        return;
      }
      var id = getCurrentUserId();
      if (!id) return;
      try {
        var resp = await fetch("/api/booking/request", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ client_id: id, desired_date: date, desired_time: time })
        });
        var data = null;
        try { data = await resp.json(); } catch (e) {}
        if (!resp.ok) {
          if (bookingError) { bookingError.hidden = false; bookingError.textContent = (data && data.error) || "Не удалось отправить"; }
          return;
        }
        closeBookingModal();

        // Отправить сообщение тренеру в чат от лица клиента
        try {
          var user = await fetch("/api/user?id=" + encodeURIComponent(id) + "&nocache=" + Date.now(), { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; });
          if (user && user.couch) {
            var dt = new Date(date + "T" + time);
            var dd = pad(dt.getDate()) + "." + pad(dt.getMonth() + 1) + "." + dt.getFullYear();
            var tt = pad(dt.getHours()) + ":" + pad(dt.getMinutes());
            var text = "Новая бронь на " + dd + " " + tt;
            await sendMessageToTrainer(user, text);
          }
        } catch (e) {}

        load();
      } catch (e) {
        if (bookingError) { bookingError.hidden = false; bookingError.textContent = "Сервер недоступен"; }
      }
    });
  }

  // Отмена pending
  if (cancelBtn) {
    cancelBtn.addEventListener("click", async function () {
      var id = getCurrentUserId();
      if (!id) return;
      try {
        var reqs = await fetch("/api/booking/requests?client_id=" + encodeURIComponent(id) + "&nocache=" + Date.now(), { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : []; });
        var pending = (Array.isArray(reqs) ? reqs : []).find(function (r) { return r && r.status === "pending"; });
        if (!pending) { load(); return; }
        await fetch("/api/booking/cancel", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ request_id: pending.id })
        });
        load();
      } catch (e) {}
    });
  }

  load();
})();