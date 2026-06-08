const pages = [
  { id: 'dashboard', label: 'Дашборд', title: 'Дашборд', subtitle: 'Оперативний стан клініки' },
  { id: 'calendar', label: 'Календар', title: 'Календар прийомів', subtitle: 'Записи, статуси та вільний час' },
  { id: 'staff', label: 'Персонал', title: 'Персонал', subtitle: 'Лікарі, спеціалізації та активність' },
  { id: 'patients', label: 'Пацієнти', title: 'Пацієнти', subtitle: 'Реєстрація, пошук і картка пацієнта' },
  { id: 'medical', label: 'Медкарта', title: 'Електронна медична картка', subtitle: 'Візити, діагнози, рекомендації та документи' },
  { id: 'services', label: 'Послуги', title: 'Послуги', subtitle: 'Прайс і послуги у візиті' },
  { id: 'payments', label: 'Каса', title: 'Оплати', subtitle: 'Фіксація оплат і боргів' },
  { id: 'notifications', label: 'Сповіщення', title: 'Сповіщення', subtitle: 'Нагадування про прийоми та неоплачені послуги' },
  { id: 'accounts', label: 'Користувачі', title: 'Облікові записи', subtitle: 'Ролі, створення та блокування користувачів' },
];

const state = {
  token: localStorage.getItem('clinicToken'),
  account: null,
  activePage: 'dashboard',
  selectedClientId: null,
  calendarDate: toDateInputValue(new Date()),
  calendarSpecialistId: '',
  patientSearch: '',
};

const INACTIVITY_LIMIT_MS = 15 * 60 * 1000;
let inactivityTimer = null;

const pageAccess = {
  dashboard: ['admin', 'doctor', 'registrar', 'user'],
  calendar: ['admin', 'doctor', 'registrar'],
  staff: ['admin'],
  patients: ['admin', 'doctor', 'registrar'],
  medical: ['admin', 'doctor'],
  services: ['admin', 'registrar'],
  payments: ['admin', 'registrar'],
  notifications: ['admin', 'registrar'],
  accounts: ['admin'],
};

const $ = (selector) => document.querySelector(selector);
const loginView = $('#login-view');
const appShell = $('#app-shell');
const pageContent = $('#page-content');
const pageTitle = $('#page-title');
const pageSubtitle = $('#page-subtitle');
const toolbar = $('#page-toolbar');
const topnav = $('#topnav');
const toast = $('#toast');

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function money(value) {
  return `${Number(value || 0).toLocaleString('uk-UA')} ₴`;
}

function fullName(item, prefix = '') {
  return [item[`${prefix}last_name`], item[`${prefix}first_name`], item[`${prefix}middle_name`]]
    .filter(Boolean)
    .join(' ');
}

function shortName(item, prefix = '') {
  return [item[`${prefix}last_name`], item[`${prefix}first_name`]]
    .filter(Boolean)
    .join(' ');
}

function formatDate(value) {
  if (!value) return '';
  return new Date(value).toLocaleDateString('uk-UA');
}

function formatDateTime(value) {
  if (!value) return '';
  return new Date(value).toLocaleString('uk-UA');
}

function notify(message, type = 'success') {
  toast.textContent = message;
  toast.className = `toast ${type}`;
  window.setTimeout(() => toast.className = 'toast hidden', 3000);
}

function formDataToJson(form) {
  return Object.fromEntries(new FormData(form).entries());
}

function options(items, selected, label) {
  return items.map((item) => {
    const value = String(item.id);
    const isSelected = String(selected || '') === value ? 'selected' : '';
    return `<option value="${value}" ${isSelected}>${escapeHtml(label(item))}</option>`;
  }).join('');
}

async function api(path, options = {}) {
  const headers = options.headers ? { ...options.headers } : {};
  const isFormData = options.body instanceof FormData;

  if (!isFormData) {
    headers['Content-Type'] = 'application/json';
  }

  if (state.token) {
    headers.Authorization = `Bearer ${state.token}`;
  }

  const response = await fetch(path, { ...options, headers });
  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await response.json() : {};

  if (!response.ok) {
    const authExpired = /токен|сесі|token|session/i.test(data.error || '');
    if (response.status === 401 || (response.status === 403 && authExpired)) {
      logout(true);
    }
    throw new Error(data.error || 'Помилка запиту');
  }

  return data;
}

function setLoading() {
  pageContent.innerHTML = '<div class="empty-state">Завантаження...</div>';
}

function canOpenPage(pageId) {
  const allowedRoles = pageAccess[pageId] || [];
  const role = state.account?.role || 'user';
  return allowedRoles.length === 0 || allowedRoles.includes(role);
}

function renderNav() {
  const visiblePages = pages.filter((page) => canOpenPage(page.id));

  topnav.innerHTML = visiblePages.map((page) => `
    <button class="nav-link ${state.activePage === page.id ? 'active' : ''}" data-page="${page.id}">
      ${escapeHtml(page.label)}
    </button>
  `).join('');
}

function showApp() {
  loginView.classList.add('hidden');
  appShell.classList.remove('hidden');
  $('#current-user').textContent = state.account
    ? `${state.account.username} · ${state.account.role || 'user'}`
    : '';
  startInactivityWatcher();
  renderNav();
  renderPage(state.activePage);
}

function showLogin() {
  appShell.classList.add('hidden');
  loginView.classList.remove('hidden');
}

function startInactivityWatcher() {
  stopInactivityWatcher();

  const resetTimer = () => {
    window.clearTimeout(inactivityTimer);
    inactivityTimer = window.setTimeout(() => logout(true), INACTIVITY_LIMIT_MS);
  };

  ['click', 'keydown', 'mousemove', 'scroll', 'touchstart'].forEach((eventName) => {
    window.addEventListener(eventName, resetTimer, { passive: true });
  });

  window.__clinicResetInactivityTimer = resetTimer;
  resetTimer();
}

function stopInactivityWatcher() {
  if (window.__clinicResetInactivityTimer) {
    ['click', 'keydown', 'mousemove', 'scroll', 'touchstart'].forEach((eventName) => {
      window.removeEventListener(eventName, window.__clinicResetInactivityTimer);
    });
  }

  window.clearTimeout(inactivityTimer);
  inactivityTimer = null;
}

function logout(isAutomatic = false) {
  const token = state.token;
  if (token) {
    fetch('/api/auth/logout', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    }).catch(() => {});
  }

  state.token = null;
  state.account = null;
  localStorage.removeItem('clinicToken');
  stopInactivityWatcher();
  showLogin();

  if (isAutomatic) {
    $('#login-message').textContent = 'Сеанс завершено через неактивність. Увійдіть ще раз.';
  }
}

async function renderPage(pageId) {
  if (!canOpenPage(pageId)) {
    pageId = 'dashboard';
  }

  state.activePage = pageId;
  const page = pages.find((item) => item.id === pageId) || pages[0];
  pageTitle.textContent = page.title;
  pageSubtitle.textContent = page.subtitle;
  toolbar.innerHTML = '';
  renderNav();
  setLoading();

  try {
    if (pageId === 'dashboard') await renderDashboard();
    if (pageId === 'calendar') await renderCalendar();
    if (pageId === 'staff') await renderStaff();
    if (pageId === 'patients') await renderPatients();
    if (pageId === 'medical') await renderMedical();
    if (pageId === 'services') await renderServices();
    if (pageId === 'payments') await renderPayments();
    if (pageId === 'notifications') await renderNotifications();
    if (pageId === 'accounts') await renderAccounts();
  } catch (error) {
    pageContent.innerHTML = `<div class="empty-state error">${escapeHtml(error.message)}</div>`;
  }
}

async function loadCommonData() {
  const [clients, staff, appointments] = await Promise.all([
    api('/api/clients'),
    api('/api/staff'),
    api('/api/appointments'),
  ]);

  return { clients, staff, appointments };
}

function toDateInputValue(date) {
  const copy = new Date(date);
  copy.setMinutes(copy.getMinutes() - copy.getTimezoneOffset());
  return copy.toISOString().slice(0, 10);
}

function appointmentDateKey(value) {
  if (!value) return '';
  return String(value).slice(0, 10);
}

function getWeekDays(dateValue) {
  const date = new Date(`${dateValue}T00:00:00`);
  const day = date.getDay() || 7;
  const monday = new Date(date);
  monday.setDate(date.getDate() - day + 1);

  return Array.from({ length: 7 }, (_, index) => {
    const current = new Date(monday);
    current.setDate(monday.getDate() + index);
    return current;
  });
}

function moveCalendar(days) {
  const date = new Date(`${state.calendarDate}T00:00:00`);
  date.setDate(date.getDate() + days);
  state.calendarDate = toDateInputValue(date);
  renderPage('calendar');
}

async function renderDashboard() {
  const data = await api('/api/dashboard');
  const metrics = data.metrics;

  pageContent.innerHTML = `
    <div class="metric-grid">
      <article class="metric"><span>Пацієнти</span><strong>${metrics.clients}</strong></article>
      <article class="metric"><span>Активні лікарі</span><strong>${metrics.staff}</strong></article>
      <article class="metric"><span>Прийоми сьогодні</span><strong>${metrics.appointments_today}</strong></article>
      <article class="metric"><span>Неоплачені рахунки</span><strong>${metrics.unpaid}</strong></article>
      <article class="metric"><span>Очікують сповіщення</span><strong>${metrics.pending_notifications}</strong></article>
    </div>
    <section class="data-panel">
      <div class="panel-title">Найближчі записи</div>
      ${renderAppointmentsTable(data.upcoming)}
    </section>
  `;
}

async function renderCalendar() {
  const { clients, staff, appointments } = await loadCommonData();
  const selectedDayAppointments = appointments.filter(
    (item) => appointmentDateKey(item.appointment_date) === state.calendarDate
  );

  toolbar.innerHTML = `
    <button type="button" class="secondary-action" id="prev-week">Попередній тиждень</button>
    <button type="button" class="secondary-action" id="today-calendar">Сьогодні</button>
    <input type="date" id="calendar-date" value="${escapeHtml(state.calendarDate)}" />
    <button type="button" class="secondary-action" id="next-week">Наступний тиждень</button>
  `;

  pageContent.innerHTML = `
    <section class="split-layout wide-left">
      <section class="data-panel calendar-panel">
        <div class="panel-title">Календар тижня</div>
        ${renderCalendarGrid(appointments)}
      </section>
      <form class="data-panel compact-form" id="appointment-form">
        <div class="panel-title">Новий запис</div>
        <label><span>Пацієнт</span><select name="client_id" required>${options(clients, '', fullName)}</select></label>
        <label><span>Лікар</span><select name="specialist_id" required>${options(staff, '', (item) => `${fullName(item)} · ${item.specialization || 'Без спеціалізації'}`)}</select></label>
        <div class="form-row">
          <label><span>Дата</span><input name="appointment_date" type="date" value="${escapeHtml(state.calendarDate)}" required /></label>
          <label><span>Початок</span><input name="start_time" type="time" value="09:00" required /></label>
          <label><span>Кінець</span><input name="end_time" type="time" value="09:30" required /></label>
        </div>
        <label><span>Причина</span><textarea name="reason" rows="3"></textarea></label>
        <button class="primary-action" type="submit">Створити запис</button>
      </form>
    </section>
    <section class="data-panel">
      <div class="panel-title">Записи на ${formatDate(state.calendarDate)}</div>
      ${renderAppointmentsTable(selectedDayAppointments, true)}
    </section>
  `;

  $('#calendar-date').addEventListener('change', (event) => {
    state.calendarDate = event.target.value;
    renderPage('calendar');
  });
  $('#prev-week').addEventListener('click', () => moveCalendar(-7));
  $('#today-calendar').addEventListener('click', () => {
    state.calendarDate = toDateInputValue(new Date());
    renderPage('calendar');
  });
  $('#next-week').addEventListener('click', () => moveCalendar(7));
  $('#appointment-form').addEventListener('submit', submitAppointment);
  document.querySelectorAll('[data-status]').forEach((button) => {
    button.addEventListener('click', updateAppointmentStatus);
  });
}

function renderCalendarGrid(appointments) {
  const weekDays = getWeekDays(state.calendarDate);
  const timeSlots = Array.from({ length: 10 }, (_, index) => `${String(index + 9).padStart(2, '0')}:00`);
  const todayKey = toDateInputValue(new Date());

  return `
    <div class="calendar-grid">
      <div class="calendar-corner">Час</div>
      ${weekDays.map((day) => {
        const key = toDateInputValue(day);
        return `
          <div class="calendar-day ${key === state.calendarDate ? 'selected' : ''} ${key === todayKey ? 'today' : ''}">
            <strong>${day.toLocaleDateString('uk-UA', { weekday: 'short' })}</strong>
            <span>${day.toLocaleDateString('uk-UA', { day: '2-digit', month: '2-digit' })}</span>
          </div>
        `;
      }).join('')}

      ${timeSlots.map((slot) => `
        <div class="calendar-time">${slot}</div>
        ${weekDays.map((day) => {
          const key = toDateInputValue(day);
          const visits = appointments.filter((item) =>
            appointmentDateKey(item.appointment_date) === key &&
            item.start_time?.slice(0, 2) === slot.slice(0, 2)
          );

          return `
            <div class="calendar-cell ${key === state.calendarDate ? 'selected' : ''}">
              ${visits.length ? visits.map((item) => `
                <article class="calendar-visit ${item.status}">
                  <strong>${escapeHtml(item.start_time?.slice(0, 5))} - ${escapeHtml(item.end_time?.slice(0, 5))}</strong>
                  <span>${escapeHtml(shortName(item, 'client_'))}</span>
                  <small>${escapeHtml(shortName(item, 'specialist_'))}</small>
                </article>
              `).join('') : '<span class="calendar-free">Вільно</span>'}
            </div>
          `;
        }).join('')}
      `).join('')}
    </div>
  `;
}

function renderAppointmentsTable(appointments, withActions = false) {
  if (!appointments || appointments.length === 0) {
    return '<div class="empty-state">Записів поки немає.</div>';
  }

  return `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Дата</th>
            <th>Час</th>
            <th>Пацієнт</th>
            <th>Лікар</th>
            <th>Статус</th>
            <th>Сума</th>
            ${withActions ? '<th></th>' : ''}
          </tr>
        </thead>
        <tbody>
          ${appointments.map((item) => `
            <tr>
              <td>${formatDate(item.appointment_date)}</td>
              <td>${escapeHtml(item.start_time?.slice(0, 5))} - ${escapeHtml(item.end_time?.slice(0, 5))}</td>
              <td>${escapeHtml(shortName(item, 'client_'))}</td>
              <td>${escapeHtml(shortName(item, 'specialist_'))}</td>
              <td><span class="status ${escapeHtml(item.status)}">${escapeHtml(item.status)}</span></td>
              <td>${money(item.services_total)}</td>
              ${withActions ? `
                <td class="row-actions">
                  <button data-edit-appointment="${item.id}">Редагувати</button>
                  <button data-status="completed" data-id="${item.id}">Завершити</button>
                  <button data-status="cancelled" data-id="${item.id}">Скасувати</button>
                </td>` : ''}
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

async function submitAppointment(event) {
  event.preventDefault();
  await api('/api/appointments', {
    method: 'POST',
    body: JSON.stringify(formDataToJson(event.target)),
  });
  notify('Запис створено');
  event.target.reset();
  renderPage('calendar');
}

async function updateAppointmentStatus(event) {
  await api(`/api/appointments/${event.target.dataset.id}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status: event.target.dataset.status }),
  });
  notify('Статус оновлено');
  renderPage('calendar');
}

async function renderStaff() {
  const [staff, specializations] = await Promise.all([
    api('/api/staff'),
    api('/api/staff/specializations'),
  ]);

  pageContent.innerHTML = `
    <section class="split-layout">
      <form class="data-panel compact-form" id="staff-form">
        <div class="panel-title">Додати лікаря</div>
        <input type="hidden" name="id" />
        <label><span>Прізвище</span><input name="last_name" required /></label>
        <label><span>Імʼя</span><input name="first_name" required /></label>
        <label><span>По батькові</span><input name="middle_name" /></label>
        <label><span>Спеціалізація</span><select name="specialization_id">${options(specializations, '', (item) => item.name)}</select></label>
        <label><span>Телефон</span><input name="phone" /></label>
        <label><span>Email</span><input name="email" type="email" /></label>
        <button class="primary-action" type="submit">Зберегти</button>
      </form>
      <section class="data-panel">
        <div class="panel-title">Список персоналу</div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>ПІБ</th><th>Спеціалізація</th><th>Телефон</th><th>Email</th><th>Активний</th><th></th></tr></thead>
            <tbody>
              ${staff.map((item) => `
                <tr>
                  <td>${escapeHtml(fullName(item))}</td>
                  <td>${escapeHtml(item.specialization || '')}</td>
                  <td>${escapeHtml(item.phone || '')}</td>
                  <td>${escapeHtml(item.email || '')}</td>
                  <td>${item.is_active ? 'Так' : 'Ні'}</td>
                  <td class="row-actions">
                    <button data-edit-staff="${item.id}">Редагувати</button>
                    <button data-toggle-staff="${item.id}" data-active="${!item.is_active}">${item.is_active ? 'Блокувати' : 'Активувати'}</button>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </section>
    </section>
  `;

  $('#staff-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const payload = formDataToJson(event.target);
    const id = payload.id;
    delete payload.id;

    await api(id ? `/api/staff/${id}` : '/api/staff', {
      method: id ? 'PUT' : 'POST',
      body: JSON.stringify(payload),
    });
    notify('Персонал збережено');
    renderPage('staff');
  });

  document.querySelectorAll('[data-edit-staff]').forEach((button) => {
    button.addEventListener('click', () => {
      const item = staff.find((doctor) => String(doctor.id) === button.dataset.editStaff);
      const form = $('#staff-form');
      Object.entries(item).forEach(([key, value]) => {
        if (form.elements[key]) form.elements[key].value = value || '';
      });
      form.elements.id.value = item.id;
    });
  });

  document.querySelectorAll('[data-toggle-staff]').forEach((button) => {
    button.addEventListener('click', async () => {
      await api(`/api/staff/${button.dataset.toggleStaff}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: button.dataset.active === 'true' }),
      });
      notify('Статус лікаря змінено');
      renderPage('staff');
    });
  });
}

async function renderPatients() {
  const clients = await api(`/api/clients?search=${encodeURIComponent(state.patientSearch)}`);

  toolbar.innerHTML = `
    <form class="inline-form" id="patient-search-form">
      <input type="search" id="patient-search" placeholder="Пошук: ПІБ, телефон, ID або карта" value="${escapeHtml(state.patientSearch)}" />
      <button type="submit" class="secondary-action">Шукати</button>
      <button type="button" class="ghost-action" id="patient-search-clear">Очистити</button>
    </form>
  `;

  pageContent.innerHTML = `
    <section class="split-layout">
      <form class="data-panel compact-form" id="patient-form">
        <div class="panel-title">Пацієнт</div>
        <input type="hidden" name="id" />
        <label><span>Прізвище</span><input name="last_name" required /></label>
        <label><span>Імʼя</span><input name="first_name" required /></label>
        <label><span>По батькові</span><input name="middle_name" /></label>
        <div class="form-row">
          <label><span>Дата народження</span><input name="birth_date" type="date" /></label>
          <label><span>Стать</span><select name="gender"><option></option><option>Жіноча</option><option>Чоловіча</option></select></label>
        </div>
        <label><span>Телефон</span><input name="phone" /></label>
        <label><span>Email</span><input name="email" type="email" /></label>
        <label><span>Адреса</span><input name="address" /></label>
        <label><span>Номер карти</span><input name="card_number" /></label>
        <button class="primary-action" type="submit">Зберегти пацієнта</button>
      </form>
      <section class="data-panel">
        <div class="panel-title">Реєстр пацієнтів</div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Пацієнт</th><th>Дата народження</th><th>Телефон</th><th>Email</th><th>Карта</th><th></th></tr></thead>
            <tbody>
              ${clients.map((item) => `
                <tr>
                  <td><button class="link-action" data-open-card="${item.id}">${escapeHtml(fullName(item))}</button></td>
                  <td>${formatDate(item.birth_date)}</td>
                  <td>${escapeHtml(item.phone || '')}</td>
                  <td>${escapeHtml(item.email || '')}</td>
                  <td>${escapeHtml(item.card_number || '')}</td>
                  <td class="row-actions"><button data-edit-client="${item.id}">Редагувати</button></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </section>
    </section>
  `;

  $('#patient-search-form').addEventListener('submit', (event) => {
    event.preventDefault();
    state.patientSearch = $('#patient-search').value.trim();
    renderPage('patients');
  });

  $('#patient-search-clear').addEventListener('click', () => {
    state.patientSearch = '';
    renderPage('patients');
  });

  $('#patient-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const payload = formDataToJson(event.target);
    const id = payload.id;
    delete payload.id;

    await api(id ? `/api/clients/${id}` : '/api/clients', {
      method: id ? 'PUT' : 'POST',
      body: JSON.stringify(payload),
    });
    notify('Пацієнта збережено');
    renderPage('patients');
  });

  document.querySelectorAll('[data-edit-client]').forEach((button) => {
    button.addEventListener('click', () => {
      const item = clients.find((client) => String(client.id) === button.dataset.editClient);
      const form = $('#patient-form');
      Object.entries(item).forEach(([key, value]) => {
        if (form.elements[key]) form.elements[key].value = key === 'birth_date' && value ? value.slice(0, 10) : value || '';
      });
      form.elements.id.value = item.id;
    });
  });

  document.querySelectorAll('[data-open-card]').forEach((button) => {
    button.addEventListener('click', () => {
      state.selectedClientId = button.dataset.openCard;
      renderPage('medical');
    });
  });
}

async function renderMedical() {
  const [{ clients, appointments }, documentTypes] = await Promise.all([
    loadCommonData(),
    api('/api/documents/types'),
  ]);

  const selectedClientId = state.selectedClientId || clients[0]?.id;
  state.selectedClientId = selectedClientId || null;

  if (!selectedClientId) {
    pageContent.innerHTML = '<div class="empty-state">Спочатку додай пацієнта.</div>';
    return;
  }

  const [card, documents] = await Promise.all([
    api(`/api/clients/${selectedClientId}`),
    api(`/api/documents?client_id=${selectedClientId}`),
  ]);
  const medical = await api(`/api/medical/client/${selectedClientId}`);
  const clientAppointments = appointments.filter((item) => String(item.client_id) === String(selectedClientId));

  toolbar.innerHTML = `
    <select id="medical-client">${options(clients, selectedClientId, fullName)}</select>
  `;

  pageContent.innerHTML = `
    <section class="split-layout wide-left">
      <section class="data-panel">
        <div class="panel-title">${escapeHtml(fullName(card.client))}</div>
        <div class="info-grid">
          <span>Телефон</span><strong>${escapeHtml(card.client.phone || '')}</strong>
          <span>Email</span><strong>${escapeHtml(card.client.email || '')}</strong>
          <span>Номер карти</span><strong>${escapeHtml(card.client.card_number || '')}</strong>
          <span>Дата народження</span><strong>${formatDate(card.client.birth_date)}</strong>
        </div>
        <div class="panel-title muted">Історія візитів</div>
        ${renderAppointmentsTable(card.appointments)}
      </section>
      <form class="data-panel compact-form" id="medical-result-form">
        <div class="panel-title">Результат прийому</div>
        <label><span>Прийом</span><select name="appointment_id" required>${options(clientAppointments, '', (item) => `${formatDate(item.appointment_date)} ${item.start_time?.slice(0, 5)} · ${shortName(item, 'specialist_')}`)}</select></label>
        <label><span>Скарги</span><textarea name="complaints" rows="3"></textarea></label>
        <label><span>Анамнез</span><textarea name="anamnesis" rows="3"></textarea></label>
        <label><span>Висновок</span><textarea name="conclusion" rows="3"></textarea></label>
        <div class="form-row">
          <label><span>Код діагнозу</span><input name="diagnosis_code" placeholder="Z00" /></label>
          <label><span>Діагноз</span><input name="diagnosis_name" /></label>
        </div>
        <label><span>Рекомендації</span><textarea name="recommendation_text" rows="3"></textarea></label>
        <label><span>Обстеження</span><input name="examination_title" /></label>
        <label><span>Результат обстеження</span><textarea name="examination_result" rows="3"></textarea></label>
        <button class="primary-action" type="submit">Зберегти результат</button>
      </form>
    </section>
    <section class="split-layout">
      <section class="data-panel">
        <div class="panel-title">Медичні записи</div>
        ${medical.visits.length ? medical.visits.map((visit) => `
          <article class="record-line">
            <strong>${formatDate(visit.appointment_date)} · ${escapeHtml(shortName(visit, 'specialist_'))}</strong>
            <span>${escapeHtml(visit.conclusion || 'Без висновку')}</span>
          </article>
        `).join('') : '<div class="empty-state">Результатів прийомів ще немає.</div>'}
      </section>
      <section class="data-panel">
        <div class="panel-title">Документи</div>
        <form class="inline-form" id="document-form">
          <input type="hidden" name="client_id" value="${selectedClientId}" />
          <select name="document_type_id">${options(documentTypes, '', (item) => item.name)}</select>
          <input type="file" name="file" required />
          <button class="secondary-action" type="submit">Додати</button>
        </form>
        ${documents.length ? documents.map((doc) => `
          <article class="record-line">
            <strong>${escapeHtml(doc.file_name)}</strong>
            <span>${escapeHtml(doc.document_type || 'Документ')} · ${formatDateTime(doc.created_at)}</span>
            <a href="/${escapeHtml(doc.file_path)}" target="_blank">Відкрити</a>
          </article>
        `).join('') : '<div class="empty-state">Документів ще немає.</div>'}
      </section>
    </section>
  `;

  $('#medical-client').addEventListener('change', (event) => {
    state.selectedClientId = event.target.value;
    renderPage('medical');
  });

  $('#medical-result-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    await api('/api/medical/results', {
      method: 'POST',
      body: JSON.stringify(formDataToJson(event.target)),
    });
    notify('Результат прийому збережено');
    renderPage('medical');
  });

  $('#document-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    await api('/api/documents', {
      method: 'POST',
      body: new FormData(event.target),
    });
    notify('Документ прикріплено');
    renderPage('medical');
  });
}

async function renderServices() {
  const [procedures, categories, appointments] = await Promise.all([
    api('/api/procedures'),
    api('/api/procedures/categories'),
    api('/api/appointments'),
  ]);

  pageContent.innerHTML = `
    <section class="split-layout">
      <form class="data-panel compact-form" id="procedure-form">
        <div class="panel-title">Нова послуга</div>
        <label><span>Назва</span><input name="name" required /></label>
        <label><span>Категорія</span><select name="category_id">${options(categories, '', (item) => item.name)}</select></label>
        <div class="form-row">
          <label><span>Ціна</span><input name="price" type="number" min="0" step="0.01" required /></label>
          <label><span>Тривалість</span><input name="duration" type="number" min="1" value="30" /></label>
        </div>
        <label><span>Опис</span><textarea name="description" rows="3"></textarea></label>
        <button class="primary-action" type="submit">Додати послугу</button>
      </form>
      <form class="data-panel compact-form" id="appointment-procedure-form">
        <div class="panel-title">Послуга у візит</div>
        <label><span>Візит</span><select name="appointment_id">${options(appointments, '', (item) => `${formatDate(item.appointment_date)} · ${shortName(item, 'client_')}`)}</select></label>
        <label><span>Послуга</span><select name="procedure_id">${options(procedures, '', (item) => `${item.name} · ${money(item.price)}`)}</select></label>
        <label><span>Кількість</span><input name="quantity" type="number" min="1" value="1" /></label>
        <button class="secondary-action" type="submit">Додати до візиту</button>
      </form>
    </section>
    <section class="data-panel">
      <div class="panel-title">Прайс</div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Категорія</th><th>Назва</th><th>Тривалість</th><th>Ціна</th><th>Активна</th></tr></thead>
          <tbody>
            ${procedures.map((item) => `
              <tr>
                <td>${escapeHtml(item.category || '')}</td>
                <td>${escapeHtml(item.name)}</td>
                <td>${escapeHtml(item.duration || '')} хв</td>
                <td>${money(item.price)}</td>
                <td>${item.is_active ? 'Так' : 'Ні'}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </section>
  `;

  $('#procedure-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    await api('/api/procedures', {
      method: 'POST',
      body: JSON.stringify(formDataToJson(event.target)),
    });
    notify('Послугу додано');
    renderPage('services');
  });

  $('#appointment-procedure-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const payload = formDataToJson(event.target);
    const appointmentId = payload.appointment_id;
    delete payload.appointment_id;
    await api(`/api/procedures/appointment/${appointmentId}`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    notify('Послугу додано до візиту');
    renderPage('services');
  });
}

async function renderPayments() {
  const [payments, appointments] = await Promise.all([
    api('/api/payments'),
    api('/api/appointments'),
  ]);

  pageContent.innerHTML = `
    <section class="split-layout">
      <form class="data-panel compact-form" id="payment-form">
        <div class="panel-title">Нова оплата</div>
        <label><span>Візит</span><select name="appointment_id" required>${options(appointments, '', (item) => `${formatDate(item.appointment_date)} · ${shortName(item, 'client_')}`)}</select></label>
        <label><span>Сума</span><input name="amount" type="number" min="1" step="0.01" required /></label>
        <label><span>Метод</span><select name="payment_method"><option value="card">Картка</option><option value="cash">Готівка</option><option value="transfer">Переказ</option></select></label>
        <label><span>Статус</span><select name="status"><option value="paid">Оплачено</option><option value="pending">Очікує</option></select></label>
        <button class="primary-action" type="submit">Провести оплату</button>
      </form>
      <section class="data-panel">
        <div class="panel-title">Історія оплат</div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Пацієнт</th><th>Дата візиту</th><th>Сума</th><th>Метод</th><th>Статус</th><th>Дата оплати</th></tr></thead>
            <tbody>
              ${payments.map((item) => `
                <tr>
                  <td>${escapeHtml(shortName(item, 'client_'))}</td>
                  <td>${formatDate(item.appointment_date)}</td>
                  <td>${money(item.amount)}</td>
                  <td>${escapeHtml(item.payment_method || '')}</td>
                  <td><span class="status ${escapeHtml(item.status)}">${escapeHtml(item.status)}</span></td>
                  <td>${formatDateTime(item.paid_at)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </section>
    </section>
  `;

  $('#payment-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    await api('/api/payments', {
      method: 'POST',
      body: JSON.stringify(formDataToJson(event.target)),
    });
    notify('Оплату збережено');
    renderPage('payments');
  });
}

async function renderNotifications() {
  const [{ clients, appointments }, notifications] = await Promise.all([
    loadCommonData(),
    api('/api/notifications'),
  ]);

  toolbar.innerHTML = `
    <button type="button" class="secondary-action" id="generate-unpaid">Сформувати борги</button>
  `;

  pageContent.innerHTML = `
    <section class="split-layout">
      <form class="data-panel compact-form" id="notification-form">
        <div class="panel-title">Нове сповіщення</div>
        <label><span>Пацієнт</span><select name="client_id" required>${options(clients, '', fullName)}</select></label>
        <label><span>Візит</span><select name="appointment_id"><option value="">Без привʼязки</option>${options(appointments, '', (item) => `${formatDate(item.appointment_date)} · ${shortName(item, 'client_')}`)}</select></label>
        <label><span>Тип</span><select name="type"><option value="appointment_reminder">Нагадування</option><option value="payment_reminder">Неоплачена послуга</option><option value="schedule_changed">Зміна розкладу</option></select></label>
        <label><span>Коли</span><input name="scheduled_at" type="datetime-local" /></label>
        <label><span>Текст</span><textarea name="message" rows="4" required></textarea></label>
        <button class="primary-action" type="submit">Створити</button>
      </form>
      <section class="data-panel">
        <div class="panel-title">Черга сповіщень</div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Пацієнт</th><th>Тип</th><th>Повідомлення</th><th>Заплановано</th><th>Статус</th><th></th></tr></thead>
            <tbody>
              ${notifications.map((item) => `
                <tr>
                  <td>${escapeHtml(shortName(item, 'client_'))}</td>
                  <td>${escapeHtml(item.type || '')}</td>
                  <td>${escapeHtml(item.message || '')}</td>
                  <td>${formatDateTime(item.scheduled_at)}</td>
                  <td><span class="status ${escapeHtml(item.status)}">${escapeHtml(item.status)}</span></td>
                  <td class="row-actions">${item.status !== 'sent' ? `<button data-sent="${item.id}">Позначити</button>` : ''}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </section>
    </section>
  `;

  $('#generate-unpaid').addEventListener('click', async () => {
    const result = await api('/api/notifications/generate-unpaid', { method: 'POST' });
    notify(`Створено сповіщень: ${result.created}`);
    renderPage('notifications');
  });

  $('#notification-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    await api('/api/notifications', {
      method: 'POST',
      body: JSON.stringify(formDataToJson(event.target)),
    });
    notify('Сповіщення створено');
    renderPage('notifications');
  });

  document.querySelectorAll('[data-sent]').forEach((button) => {
    button.addEventListener('click', async () => {
      await api(`/api/notifications/${button.dataset.sent}/sent`, { method: 'PATCH' });
      notify('Сповіщення позначено як надіслане');
      renderPage('notifications');
    });
  });
}

async function renderAccounts() {
  const [accounts, roles] = await Promise.all([
    api('/api/accounts'),
    api('/api/accounts/roles'),
  ]);

  pageContent.innerHTML = `
    <section class="split-layout">
      <form class="data-panel compact-form" id="account-form">
        <div class="panel-title" id="account-form-title">Новий користувач</div>
        <input type="hidden" name="id" />
        <label><span>Логін</span><input name="username" required /></label>
        <label><span>Email</span><input name="email" type="email" required /></label>
        <label><span>Новий пароль</span><input name="password" type="password" placeholder="Заповни тільки якщо треба змінити" /></label>
        <label><span>Роль</span><select name="roleName">${roles.map((role) => `<option value="${escapeHtml(role.name)}">${escapeHtml(role.name)}</option>`).join('')}</select></label>
        <label><span>Статус</span><select name="is_active"><option value="true">Активний</option><option value="false">Заблокований</option></select></label>
        <div class="form-actions">
          <button class="primary-action" type="submit">Зберегти</button>
          <button class="secondary-action" type="button" id="account-reset">Очистити</button>
        </div>
      </form>
      <section class="data-panel">
        <div class="panel-title">Користувачі</div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>ID</th><th>Логін</th><th>Email</th><th>Роль</th><th>Останній вхід</th><th>Активний</th><th></th></tr></thead>
            <tbody>
              ${accounts.map((item) => `
                <tr>
                  <td>${item.id}</td>
                  <td>${escapeHtml(item.username)}</td>
                  <td>${escapeHtml(item.email)}</td>
                  <td>${escapeHtml(item.role || '')}</td>
                  <td>${formatDateTime(item.last_login_at)}</td>
                  <td>${item.is_active ? 'Так' : 'Ні'}</td>
                  <td class="row-actions">
                    <button data-edit-account="${item.id}">Редагувати</button>
                    <button data-account="${item.id}" data-active="${!item.is_active}">${item.is_active ? 'Блокувати' : 'Активувати'}</button>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </section>
    </section>
  `;

  $('#account-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const payload = formDataToJson(event.target);
    const id = payload.id;
    delete payload.id;

    await api(id ? `/api/accounts/${id}` : '/api/accounts', {
      method: id ? 'PUT' : 'POST',
      body: JSON.stringify(payload),
    });
    notify(id ? 'Користувача оновлено' : 'Користувача створено');
    renderPage('accounts');
  });

  $('#account-reset').addEventListener('click', () => {
    const form = $('#account-form');
    form.reset();
    form.elements.id.value = '';
    $('#account-form-title').textContent = 'Новий користувач';
  });

  document.querySelectorAll('[data-edit-account]').forEach((button) => {
    button.addEventListener('click', () => {
      const item = accounts.find((account) => String(account.id) === button.dataset.editAccount);
      const form = $('#account-form');

      form.elements.id.value = item.id;
      form.elements.username.value = item.username || '';
      form.elements.email.value = item.email || '';
      form.elements.password.value = '';
      form.elements.roleName.value = item.role || 'user';
      form.elements.is_active.value = String(item.is_active);
      $('#account-form-title').textContent = `Редагування: ${item.username}`;
      form.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });

  document.querySelectorAll('[data-account]').forEach((button) => {
    button.addEventListener('click', async () => {
      await api(`/api/accounts/${button.dataset.account}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: button.dataset.active === 'true' }),
      });
      notify('Статус користувача змінено');
      renderPage('accounts');
    });
  });
}

function calendarTime(value) {
  return String(value || '').slice(0, 5);
}

function isCalendarSlotAvailable(dayKey, slot, schedules) {
  if (!state.calendarSpecialistId) return true;

  const daySchedules = schedules.filter((item) =>
    String(item.specialist_id) === String(state.calendarSpecialistId) &&
    appointmentDateKey(item.work_date) === dayKey
  );

  if (daySchedules.length === 0) return true;

  return daySchedules.some((item) =>
    item.is_available &&
    calendarTime(item.start_time) <= slot &&
    calendarTime(item.end_time) > slot
  );
}

function renderScheduleList(schedules) {
  if (!state.calendarSpecialistId) {
    return '<div class="empty-state">Оберіть лікаря, щоб бачити його графік.</div>';
  }

  if (!schedules.length) {
    return '<div class="empty-state">Для цього тижня графік ще не задано. Якщо графіка немає, система використовує типовий робочий день 09:00-18:00.</div>';
  }

  return schedules.map((item) => `
    <article class="record-line schedule-line">
      <strong>${formatDate(item.work_date)} · ${escapeHtml(calendarTime(item.start_time))}-${escapeHtml(calendarTime(item.end_time))}</strong>
      <span>${item.is_available ? 'Доступний для запису' : 'Недоступний'}</span>
      ${['admin', 'registrar'].includes(state.account?.role) ? `<button type="button" class="link-action" data-delete-schedule="${item.id}">Видалити</button>` : ''}
    </article>
  `).join('');
}

async function renderCalendar() {
  const { clients, staff, appointments } = await loadCommonData();

  if (!state.calendarSpecialistId && staff[0]) {
    state.calendarSpecialistId = String(staff[0].id);
  }

  const weekDays = getWeekDays(state.calendarDate);
  const weekFrom = toDateInputValue(weekDays[0]);
  const weekTo = toDateInputValue(weekDays[6]);
  const scheduleUrl = `/api/staff/schedules?from=${weekFrom}&to=${weekTo}${state.calendarSpecialistId ? `&specialist_id=${state.calendarSpecialistId}` : ''}`;
  const schedules = await api(scheduleUrl);
  const visibleAppointments = state.calendarSpecialistId
    ? appointments.filter((item) => String(item.specialist_id) === String(state.calendarSpecialistId))
    : appointments;
  const selectedDayAppointments = visibleAppointments.filter(
    (item) => appointmentDateKey(item.appointment_date) === state.calendarDate
  );
  const canManageSchedule = ['admin', 'registrar'].includes(state.account?.role);

  toolbar.innerHTML = `
    <select id="calendar-specialist">
      <option value="">Всі лікарі</option>
      ${staff.map((item) => `<option value="${item.id}" ${String(item.id) === String(state.calendarSpecialistId) ? 'selected' : ''}>${escapeHtml(fullName(item))}</option>`).join('')}
    </select>
    <button type="button" class="secondary-action" id="prev-week">Попередній тиждень</button>
    <button type="button" class="secondary-action" id="today-calendar">Сьогодні</button>
    <input type="date" id="calendar-date" value="${escapeHtml(state.calendarDate)}" />
    <button type="button" class="secondary-action" id="next-week">Наступний тиждень</button>
  `;

  pageContent.innerHTML = `
    <section class="split-layout wide-left">
      <section class="data-panel calendar-panel">
        <div class="panel-title">Календар тижня</div>
        ${renderCalendarGrid(visibleAppointments, schedules)}
      </section>
      <section class="side-stack">
        <form class="data-panel compact-form" id="appointment-form">
          <div class="panel-title" id="appointment-form-title">Новий запис</div>
          <input type="hidden" name="id" />
          <label><span>Пацієнт</span><select name="client_id" required>${options(clients, '', fullName)}</select></label>
          <label><span>Лікар</span><select name="specialist_id" required>${options(staff, state.calendarSpecialistId, (item) => `${fullName(item)} · ${item.specialization || 'Без спеціалізації'}`)}</select></label>
          <div class="form-row">
            <label><span>Дата</span><input name="appointment_date" type="date" value="${escapeHtml(state.calendarDate)}" required /></label>
            <label><span>Початок</span><input name="start_time" type="time" value="09:00" required /></label>
            <label><span>Кінець</span><input name="end_time" type="time" value="09:30" required /></label>
          </div>
          <label><span>Статус</span><select name="status"><option value="scheduled">Заплановано</option><option value="completed">Завершено</option><option value="cancelled">Скасовано</option></select></label>
          <label><span>Причина</span><textarea name="reason" rows="3"></textarea></label>
          <div class="form-actions">
            <button class="primary-action" id="appointment-submit" type="submit">Створити запис</button>
            <button class="secondary-action" type="button" id="appointment-reset">Очистити</button>
          </div>
        </form>
        <section class="data-panel compact-form">
          <div class="panel-title">Графік лікаря</div>
          ${canManageSchedule ? `
            <form class="compact-form" id="schedule-form">
              <label><span>Лікар</span><select name="specialist_id" required>${options(staff, state.calendarSpecialistId, fullName)}</select></label>
              <label><span>Дата</span><input name="work_date" type="date" value="${escapeHtml(state.calendarDate)}" required /></label>
              <div class="form-row">
                <label><span>Початок</span><input name="start_time" type="time" value="09:00" required /></label>
                <label><span>Кінець</span><input name="end_time" type="time" value="18:00" required /></label>
              </div>
              <label><span>Доступність</span><select name="is_available"><option value="true">Доступний</option><option value="false">Недоступний</option></select></label>
              <button class="secondary-action" type="submit">Додати графік</button>
            </form>
          ` : ''}
          ${renderScheduleList(schedules)}
        </section>
      </section>
    </section>
    <section class="data-panel">
      <div class="panel-title">Записи на ${formatDate(state.calendarDate)}</div>
      ${renderAppointmentsTable(selectedDayAppointments, true)}
    </section>
  `;

  $('#calendar-specialist').addEventListener('change', (event) => {
    state.calendarSpecialistId = event.target.value;
    renderPage('calendar');
  });
  $('#calendar-date').addEventListener('change', (event) => {
    state.calendarDate = event.target.value;
    renderPage('calendar');
  });
  $('#prev-week').addEventListener('click', () => moveCalendar(-7));
  $('#today-calendar').addEventListener('click', () => {
    state.calendarDate = toDateInputValue(new Date());
    renderPage('calendar');
  });
  $('#next-week').addEventListener('click', () => moveCalendar(7));
  $('#appointment-form').addEventListener('submit', submitAppointment);
  $('#appointment-reset').addEventListener('click', () => {
    const form = $('#appointment-form');
    form.reset();
    form.elements.id.value = '';
    form.elements.appointment_date.value = state.calendarDate;
    form.elements.specialist_id.value = state.calendarSpecialistId;
    $('#appointment-form-title').textContent = 'Новий запис';
    $('#appointment-submit').textContent = 'Створити запис';
  });

  if (canManageSchedule && $('#schedule-form')) {
    $('#schedule-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      await api('/api/staff/schedules', {
        method: 'POST',
        body: JSON.stringify(formDataToJson(event.target)),
      });
      notify('Графік лікаря додано');
      renderPage('calendar');
    });
  }

  document.querySelectorAll('[data-delete-schedule]').forEach((button) => {
    button.addEventListener('click', async () => {
      await api(`/api/staff/schedules/${button.dataset.deleteSchedule}`, { method: 'DELETE' });
      notify('Графік видалено');
      renderPage('calendar');
    });
  });

  document.querySelectorAll('[data-edit-appointment]').forEach((button) => {
    button.addEventListener('click', () => {
      const item = visibleAppointments.find((appointment) => String(appointment.id) === button.dataset.editAppointment);
      const form = $('#appointment-form');

      form.elements.id.value = item.id;
      form.elements.client_id.value = item.client_id || '';
      form.elements.specialist_id.value = item.specialist_id || '';
      form.elements.appointment_date.value = appointmentDateKey(item.appointment_date);
      form.elements.start_time.value = calendarTime(item.start_time);
      form.elements.end_time.value = calendarTime(item.end_time);
      form.elements.status.value = item.status || 'scheduled';
      form.elements.reason.value = item.reason || '';
      $('#appointment-form-title').textContent = `Редагування запису #${item.id}`;
      $('#appointment-submit').textContent = 'Оновити запис';
      form.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });

  document.querySelectorAll('[data-status]').forEach((button) => {
    button.addEventListener('click', updateAppointmentStatus);
  });
}

function renderCalendarGrid(appointments, schedules = []) {
  const weekDays = getWeekDays(state.calendarDate);
  const timeSlots = Array.from({ length: 10 }, (_, index) => `${String(index + 9).padStart(2, '0')}:00`);
  const todayKey = toDateInputValue(new Date());

  return `
    <div class="calendar-grid">
      <div class="calendar-corner">Час</div>
      ${weekDays.map((day) => {
        const key = toDateInputValue(day);
        return `
          <div class="calendar-day ${key === state.calendarDate ? 'selected' : ''} ${key === todayKey ? 'today' : ''}">
            <strong>${day.toLocaleDateString('uk-UA', { weekday: 'short' })}</strong>
            <span>${day.toLocaleDateString('uk-UA', { day: '2-digit', month: '2-digit' })}</span>
          </div>
        `;
      }).join('')}

      ${timeSlots.map((slot) => `
        <div class="calendar-time">${slot}</div>
        ${weekDays.map((day) => {
          const key = toDateInputValue(day);
          const visits = appointments.filter((item) =>
            appointmentDateKey(item.appointment_date) === key &&
            calendarTime(item.start_time).slice(0, 2) === slot.slice(0, 2)
          );
          const isAvailable = isCalendarSlotAvailable(key, slot, schedules);

          return `
            <div class="calendar-cell ${key === state.calendarDate ? 'selected' : ''} ${isAvailable ? '' : 'unavailable'}">
              ${visits.length ? visits.map((item) => `
                <article class="calendar-visit ${item.status}">
                  <strong>${escapeHtml(calendarTime(item.start_time))} - ${escapeHtml(calendarTime(item.end_time))}</strong>
                  <span>${escapeHtml(shortName(item, 'client_'))}</span>
                  <small>${escapeHtml(shortName(item, 'specialist_'))}</small>
                </article>
              `).join('') : `<span class="${isAvailable ? 'calendar-free' : 'calendar-busy'}">${isAvailable ? 'Вільно' : 'Немає графіка'}</span>`}
            </div>
          `;
        }).join('')}
      `).join('')}
    </div>
  `;
}

async function submitAppointment(event) {
  event.preventDefault();
  const payload = formDataToJson(event.target);
  const id = payload.id;
  delete payload.id;

  await api(id ? `/api/appointments/${id}` : '/api/appointments', {
    method: id ? 'PUT' : 'POST',
    body: JSON.stringify(payload),
  });

  state.calendarDate = payload.appointment_date || state.calendarDate;
  state.calendarSpecialistId = payload.specialist_id || state.calendarSpecialistId;
  notify(id ? 'Запис оновлено' : 'Запис створено');
  renderPage('calendar');
}

$('#show-reset').addEventListener('click', () => {
  $('#password-reset-panel').classList.toggle('hidden');
  $('#reset-message').textContent = '';
});

$('#reset-request-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  $('#reset-message').textContent = '';

  try {
    const result = await api('/api/auth/password-reset/request', {
      method: 'POST',
      body: JSON.stringify({ login: $('#reset-login').value }),
    });

    $('#reset-token').value = result.resetToken || '';
    $('#reset-message').textContent = `${result.message} Код діє ${result.expiresInMinutes} хв.`;
  } catch (error) {
    $('#reset-message').textContent = error.message;
  }
});

$('#reset-confirm-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  $('#reset-message').textContent = '';

  try {
    const result = await api('/api/auth/password-reset/confirm', {
      method: 'POST',
      body: JSON.stringify({
        token: $('#reset-token').value,
        password: $('#reset-password').value,
      }),
    });

    $('#reset-message').textContent = result.message;
    $('#reset-password').value = '';
  } catch (error) {
    $('#reset-message').textContent = error.message;
  }
});

$('#login-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  $('#login-message').textContent = '';

  try {
    const result = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        login: $('#login-username').value,
        password: $('#login-password').value,
      }),
    });

    state.token = result.token;
    state.account = result.account;
    localStorage.setItem('clinicToken', state.token);
    showApp();
  } catch (error) {
    $('#login-message').textContent = error.message;
  }
});

$('#logout-btn').addEventListener('click', logout);

topnav.addEventListener('click', (event) => {
  const button = event.target.closest('[data-page]');
  if (!button) return;
  renderPage(button.dataset.page);
});

async function init() {
  if (!state.token) {
    showLogin();
    return;
  }

  try {
    state.account = await api('/api/auth/me');
    showApp();
  } catch (error) {
    logout();
  }
}

init();
