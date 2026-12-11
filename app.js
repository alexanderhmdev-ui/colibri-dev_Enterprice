import './app.config.js';

const DEFAULT_LOGO = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="32" r="30" fill="#fff"/><path d="M18 33c8-13 19-16 31-11-8 2-13 7-16 15-5 1-10-1-15-4Z" fill="#3FA622"/><path d="M33 36c-8-7-11-14-8-22 8 5 12 12 12 20Z" fill="#0B224B"/><path d="M47 23l13-8-10 13Z" fill="#F59E0B"/><circle cx="39" cy="27" r="2" fill="#fff"/><path d="M25 36c-3 8-1 13 5 17-9 0-15-4-18-11Z" fill="#84cc16"/></svg>');
const KEYS = { scriptUrl: 'colibri_script_url', companyName: 'colibri_company_name', companyLogo: 'colibri_company_logo' };
const SCREEN_IDS = { inicio: 'inicio', empresa: 'empresa', formacion: 'clases', cursos: 'cursos', ayuda: 'ayuda', contacto: 'contacto', certificados: 'certificados', terminos: 'terminos', admin: 'admin-screen' };
const SCREEN_ALIASES = { clases: 'formacion' };

let certificates = [];
let isAdmin = false;
let adminSessionToken = '';
let workbook = null;
let pendingImports = [];
let gradeSelections = {};
let activeScreen = 'inicio';
let transitionTimer = null;
let modalCloseTimer = null;
let isVerifying = false;

function prefersReducedMotion() {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function showScreenElement(destination, animate = true) {
  document.querySelectorAll('.app-screen').forEach(view => {
    if (view !== destination) {
      view.classList.add('hidden');
      view.classList.remove('is-leaving', 'is-entering');
    }
  });
  destination.classList.remove('hidden', 'is-leaving', 'is-entering');
  if (animate && !prefersReducedMotion()) {
    void destination.offsetWidth;
    destination.classList.add('is-entering');
  }
}

function navigateTo(screen, options = {}) {
  screen = SCREEN_ALIASES[screen] || screen;
  if (!Object.prototype.hasOwnProperty.call(SCREEN_IDS, screen)) screen = 'inicio';
  if (screen === 'admin' && !isAdmin) { openModal('login-modal'); return false; }
  const destination = document.getElementById(SCREEN_IDS[screen]);
  if (!destination) return false;

  const current = document.querySelector('.app-screen:not(.hidden)');
  if (transitionTimer) {
    clearTimeout(transitionTimer);
    transitionTimer = null;
  }

  document.querySelectorAll('[data-screen-nav]').forEach(link => {
    const active = link.dataset.screenNav === screen;
    link.classList.toggle('is-active', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });

  const mobileMenu = document.getElementById('mobile-navigation');
  if (mobileMenu) mobileMenu.classList.add('hidden');
  const menuButton = document.getElementById('mobile-menu-button');
  if (menuButton) menuButton.setAttribute('aria-expanded', 'false');

  if (options.history !== false && window.location.hash !== `#${screen}`) {
    window.history.pushState({ screen }, '', `#${screen}`);
  }

  const instant = options.instant || prefersReducedMotion() || !current || current === destination;
  activeScreen = screen;

  if (instant) {
    showScreenElement(destination, options.animate !== false);
  } else {
    current.classList.remove('is-entering');
    current.classList.add('is-leaving');
    transitionTimer = setTimeout(() => {
      transitionTimer = null;
      showScreenElement(destination, true);
    }, 145);
  }

  window.scrollTo({ top: 0, behavior: screen === 'admin' || prefersReducedMotion() ? 'instant' : 'smooth' });
  return true;
}

function screenFromLocation() {
  if (new URLSearchParams(window.location.search).get('cert')) return 'certificados';
  const rawRoute = window.location.hash.slice(1);
  const route = SCREEN_ALIASES[rawRoute] || rawRoute;
  return Object.prototype.hasOwnProperty.call(SCREEN_IDS, route) ? route : 'inicio';
}

function escapeHtml(value) { const div = document.createElement('div'); div.textContent = String(value ?? ''); return div.innerHTML; }
function escapeAttr(value) { return escapeHtml(value).replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }

function normalizeCert(cert) {
  return {
    codigo: String(cert.codigo || '').trim().toUpperCase(),
    dni: String(cert.dni || '').trim().toUpperCase(),
    estudiante: String(cert.estudiante || '').trim(),
    programa: String(cert.programa || '').trim(),
    tipo: String(cert.tipo || 'Institucional').trim(),
    horas: String(cert.horas || '').trim(),
    fecha: String(cert.fecha || '').trim(),
    promedio: String(cert.promedio ?? '').trim(),
    estado: String(cert.estado || '').trim().toUpperCase(),
    driveUrl: String(cert.driveUrl || '').trim(),
    driveFileId: String(cert.driveFileId || '').trim()
  };
}

function getScriptUrl() {
  const saved = (localStorage.getItem(KEYS.scriptUrl) || window.COLIBRI_CONFIG?.appsScriptUrl || '').trim();
  if (!saved) return '';
  try {
    const url = new URL(saved);
    if (url.origin !== 'https://script.google.com' || !/^\/macros\/s\/[A-Za-z0-9_-]+\/exec\/?$/.test(url.pathname)) return '';
    return url.href;
  } catch (_) { return ''; }
}

function localDate() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function applyBrand() {
  const name = localStorage.getItem(KEYS.companyName) || 'Colibrí Dev.';
  const logo = localStorage.getItem(KEYS.companyLogo) || DEFAULT_LOGO;
  document.title = name + ' | Tecnología y formación';
  ['company-name', 'footer-company-name', 'admin-company-name'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.textContent = name;
  });
  const diplomaName = document.getElementById('diploma-company-name');
  if (diplomaName) diplomaName.textContent = name.toUpperCase();
  ['brand-logo', 'diploma-logo', 'brand-preview', 'footer-logo'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.src = logo;
  });
  const nameInput = document.getElementById('company-name-input');
  if (nameInput) nameInput.value = name;
  const footerShort = document.getElementById('footer-company-short');
  if (footerShort) footerShort.textContent = name;
}

function setBrandFeedback(message, success) {
  const el = document.getElementById('brand-feedback');
  el.textContent = message;
  el.className = 'mt-3 block text-sm ' + (success ? 'text-green-700' : 'text-red-700');
}

function readLogoFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('No se pudo leer el archivo seleccionado.'));
    reader.readAsDataURL(file);
  });
}

function postMessageRequest(url, action, payload = {}) {
  return new Promise((resolve, reject) => {
    const requestId = 'colibri_' + Date.now() + '_' + Math.random().toString(36).slice(2);
    const frame = document.createElement('iframe');
    const form = document.createElement('form');
    const timeout = setTimeout(() => finish(new Error('La solicitud a Google Apps Script agotó el tiempo de espera.')), 25000);
    frame.name = requestId;
    frame.hidden = true;
    form.method = 'POST';
    form.action = url;
    form.target = frame.name;
    form.hidden = true;
    const fields = { action, payload: JSON.stringify(payload), requestId, frontendOrigin: window.location.origin };
    Object.keys(fields).forEach(name => {
      const input = document.createElement('input');
      input.type = 'hidden';
      input.name = name;
      input.value = fields[name];
      form.appendChild(input);
    });
    function finish(error, data) {
      clearTimeout(timeout);
      window.removeEventListener('message', onMessage);
      frame.remove();
      form.remove();
      if (error) reject(error); else resolve(data);
    }
    function onMessage(event) {
      const isAppsScriptSandbox = /^https:\/\/[a-z0-9-]+-script\.googleusercontent\.com$/i.test(event.origin);
      if ((event.source !== frame.contentWindow && !isAppsScriptSandbox) || !event.data || event.data.requestId !== requestId || event.data.source !== 'colibri-apps-script') return;
      finish(null, event.data.result);
    }
    window.addEventListener('message', onMessage);
    document.body.appendChild(frame);
    document.body.appendChild(form);
    try { form.submit(); } catch (error) { finish(error); }
  });
}

async function api(action, payload = {}) {
  const url = getScriptUrl();
  if (!url) return { ok: false, error: 'NO_URL' };
  const requestPayload = { ...payload };
  if (action !== 'verify' && action !== 'adminAuth') {
    if (!adminSessionToken) return { ok: false, error: 'AUTH_REQUIRED' };
    requestPayload.adminSessionToken = adminSessionToken;
  }
  try {
    const result = await postMessageRequest(url, action, requestPayload);
    if (result && result.error === 'AUTH_REQUIRED' && action !== 'adminAuth') {
      clearAdminSession();
      navigateTo('inicio');
      openModal('login-modal');
      setLoginFeedback('La sesión caducó. Vuelve a ingresar.');
    }
    return result;
  } catch (error) {
    return { ok: false, error: error.message || 'CONNECTION_ERROR' };
  }
}

async function verify(query) {
  const clean = String(query || '').trim().toUpperCase();
  if (!clean) return { ok: false, error: 'EMPTY' };
  if (!/^[A-Z0-9][A-Z0-9-]{4,63}$/.test(clean)) return { ok: false, error: 'NOT_FOUND' };
  const remote = await api('verify', { query: clean });
  if (remote.ok && remote.certificado) {
    const certificate = remote.certificado;
    return {
      ok: true,
      certificado: {
        codigo: String(certificate.codigo || ''),
        estudiante: String(certificate.estudiante || ''),
        programa: String(certificate.programa || ''),
        fecha: String(certificate.fecha || ''),
        estado: String(certificate.estado || '')
      }
    };
  }
  return { ok: false, error: remote.error || 'CONNECTION_ERROR' };
}

function showVerifyFeedback(type, message) {
  const box = document.getElementById('verify-feedback');
  box.className = 'mx-auto mt-6 max-w-3xl rounded-xl border px-4 py-3 text-sm font-semibold ' +
    (type === 'success' ? 'border-green-300 bg-green-50 text-green-800' : 'border-red-200 bg-red-50 text-red-700');
  box.textContent = message;
  box.classList.remove('hidden');
}

function buildVerificationUrl(code) {
  const base = (window.COLIBRI_CONFIG?.siteUrl || '').trim();
  const url = base ? new URL(base) : new URL(window.location.href);
  url.search = '';
  url.searchParams.set('cert', code);
  url.hash = '#certificados';
  return url.toString();
}

function renderCertificate(cert) {
  document.getElementById('certificate-result').classList.remove('hidden');
  document.getElementById('dip-estudiante').textContent = cert.estudiante;
  document.getElementById('dip-programa').textContent = cert.programa;
  document.getElementById('dip-tipo').textContent = cert.tipo || 'Certificado verificado';

  const hoursEl = document.getElementById('dip-horas');
  hoursEl.textContent = cert.horas || '';
  hoursEl.classList.toggle('hidden', !cert.horas);

  document.getElementById('dip-fecha').textContent = formatDate(cert.fecha);
  document.getElementById('dip-codigo').textContent = cert.codigo;

  const average = document.getElementById('dip-promedio');
  average.textContent = cert.promedio ? `Promedio: ${cert.promedio}` : '';
  average.classList.toggle('hidden', !cert.promedio);

  const qr = document.getElementById('certificate-qr');
  qr.innerHTML = '';
  if (window.QRCode) {
    new QRCode(qr, {
      text: buildVerificationUrl(cert.codigo),
      width: 92,
      height: 92,
      colorDark: '#0B224B',
      colorLight: '#ffffff',
      correctLevel: QRCode.CorrectLevel.H
    });
  }
  document.getElementById('certificate-result').scrollIntoView({ behavior: prefersReducedMotion() ? 'instant' : 'smooth', block: 'center' });
}

function formatDate(value) {
  if (!value) return 'Sin fecha';
  const text = String(value);
  let date;
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) date = new Date(text + 'T00:00:00');
  else if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(text)) { const [day, month, year] = text.split('/').map(Number); date = new Date(year, month - 1, day); }
  else date = new Date(text);
  return isNaN(date) ? value : new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: 'long', year: 'numeric' }).format(date);
}

async function handleVerify(raw) {
  if (isVerifying) return;
  const clean = String(raw || '').trim();
  const submitBtn = document.getElementById('verify-submit');
  document.getElementById('certificate-result').classList.add('hidden');
  isVerifying = true;
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'Validando certificado...';
  }
  try {
    const result = await verify(clean);
    if (result.ok) {
      showVerifyFeedback('success', 'Certificado válido.');
      renderCertificate(result.certificado);
    } else if (result.error === 'NOT_APPROVED') {
      showVerifyFeedback('error', 'Registro encontrado, pero el promedio es inferior a 10,5. No se emitirá un certificado.');
    } else if (result.error === 'AVERAGE_REQUIRED') {
      showVerifyFeedback('error', 'Registro encontrado, pero todavía no tiene un promedio válido para emitir el certificado.');
    } else if (result.error === 'CONNECTION_ERROR' || result.error === 'NO_URL' || /agotó el tiempo/i.test(String(result.error || ''))) {
      showVerifyFeedback('error', 'No fue posible consultar Google Sheets desde este origen. Verifica la conexión o los orígenes permitidos en Apps Script.');
    } else {
      showVerifyFeedback('error', clean ? 'No se encontró un certificado aprobado con ese código.' : 'Ingrese el código del certificado.');
    }
  } finally {
    isVerifying = false;
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.innerHTML = 'Validar certificado <span aria-hidden="true">→</span>';
    }
  }
}

function openModal(id) {
  const modal = document.getElementById(id);
  if (!modal) return;
  if (modalCloseTimer) {
    clearTimeout(modalCloseTimer);
    modalCloseTimer = null;
  }
  const feedback = document.getElementById('login-feedback');
  if (feedback && id === 'login-modal') {
    feedback.textContent = '';
    feedback.classList.add('hidden');
  }
  modal.classList.remove('hidden');
  modal.setAttribute('aria-hidden', 'false');
  requestAnimationFrame(() => {
    modal.classList.add('is-open');
    const pwd = document.getElementById('admin-password');
    if (id === 'login-modal' && pwd) pwd.focus();
  });
}

function closeModal(id) {
  const modal = document.getElementById(id);
  if (!modal) return;
  modal.classList.remove('is-open');
  modal.setAttribute('aria-hidden', 'true');
  if (modalCloseTimer) clearTimeout(modalCloseTimer);
  modalCloseTimer = setTimeout(() => {
    if (!modal.classList.contains('is-open')) modal.classList.add('hidden');
  }, prefersReducedMotion() ? 0 : 240);
}

function setLoginFeedback(message, success = false) {
  const feedback = document.getElementById('login-feedback');
  feedback.textContent = message;
  feedback.className = 'mt-3 rounded-lg px-3 py-2 text-sm ' + (success ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700');
}

function clearAdminSession() {
  isAdmin = false;
  adminSessionToken = '';
  certificates = [];
  const tbody = document.getElementById('certificate-table-body');
  if (tbody) tbody.innerHTML = '';
  const recent = document.getElementById('dashboard-recent');
  if (recent) recent.innerHTML = '';
}

async function authenticateAdmin(event) {
  event.preventDefault();
  const form = document.getElementById('login-form');
  const button = document.getElementById('login-submit');
  const password = document.getElementById('admin-password').value;
  if (!getScriptUrl()) { setLoginFeedback('Falta configurar la URL de Apps Script en app.config.js.'); return; }
  button.disabled = true;
  setLoginFeedback('Validando acceso...', true);
  const result = await api('adminAuth', { password });
  form.reset();
  button.disabled = false;
  if (!result.ok) {
    const message = result.error === 'ADMIN_PASSWORD_NOT_CONFIGURED' ? 'Configura la contraseña en Apps Script ejecutando configureAdminPassword().' :
      result.error === 'INVALID_PASSWORD' ? 'La contraseña no es correcta.' :
      result.error === 'OAUTH_NOT_CONFIGURED' ? 'La versión publicada de Apps Script está desactualizada. Reemplaza su código por Codigo.gs y despliega una nueva versión.' :
      result.error === 'La solicitud a Google Apps Script agotó el tiempo de espera.' ? 'Apps Script tardó demasiado en responder (revisa que este dominio esté en COLIBRI_FRONTEND_ORIGINS).' :
      'No se pudo validar el acceso. Comprueba la conexión con Apps Script e inténtalo de nuevo.';
    setLoginFeedback(message);
    return;
  }
  adminSessionToken = String(result.sessionToken || '');
  if (!adminSessionToken) { setLoginFeedback('Apps Script no devolvió una sesión válida.'); return; }
  isAdmin = true;
  closeModal('login-modal');
  navigateTo('admin');
  const refresh = await refreshCertificates();
  if (!refresh.ok) {
    showSyncFeedback('Acceso autorizado, pero no se pudo cargar Google Sheets. Revise la conexión.', false);
    setDashboardConnection(false);
    renderAdminDashboard();
  }
  renderTable();
}

function setDashboardConnection(connected) {
  const status = document.getElementById('dashboard-status');
  const feedback = document.getElementById('dashboard-feedback');
  const live = document.querySelector('.dashboard-live');
  if (status) status.textContent = connected ? 'Conectado a Sheets' : 'Sin conexión';
  if (live) {
    live.classList.toggle('is-connected', connected);
    live.classList.toggle('is-error', !connected);
  }
  if (feedback) {
    feedback.textContent = connected ? 'Datos actualizados desde Google Sheets.' : 'No se pudo sincronizar con Google Sheets. Revisa la conexión en Configuración.';
    feedback.classList.toggle('hidden', connected);
    feedback.classList.toggle('is-error', !connected);
  }
}

function certificateMonth(value) {
  if (!value) return '';
  let date;
  if (value instanceof Date) date = value;
  else {
    const text = String(value).trim();
    const iso = text.match(/^(\d{4})-(\d{2})/);
    const local = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (iso) return `${iso[1]}-${iso[2]}`;
    if (local) date = new Date(Number(local[3]), Number(local[2]) - 1, 1);
    else date = new Date(text);
  }
  if (!date || isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function monthTitle(value) {
  const [year, month] = value.split('-').map(Number);
  if (!year || !month) return value;
  return new Intl.DateTimeFormat('es', { month: 'long', year: 'numeric' }).format(new Date(year, month - 1, 1));
}

function renderAdminDashboard() {
  const students = new Set(certificates.map(cert => cert.dni || cert.estudiante).filter(Boolean));
  const programs = [...new Set(certificates.map(cert => cert.programa).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
  const approved = certificates.filter(cert => (cert.estado || statusForAverage(cert.promedio)) === 'APROBADO').length;
  document.getElementById('dashboard-students').textContent = String(students.size);
  document.getElementById('dashboard-programs').textContent = String(programs.length);
  document.getElementById('dashboard-certificates').textContent = String(certificates.length);
  document.getElementById('dashboard-approved').textContent = String(approved);
  document.getElementById('dashboard-approval-rate').textContent = certificates.length
    ? `${Math.round(approved / certificates.length * 100)}% de los registros`
    : 'Aún no hay registros';

  const programSelect = document.getElementById('dashboard-program-filter');
  const periodSelect = document.getElementById('dashboard-period-filter');
  const months = [...new Set(certificates.map(cert => certificateMonth(cert.fecha)).filter(Boolean))].sort().reverse();
  const previousProgram = programSelect.value || 'all';
  const previousPeriod = periodSelect.value || 'all';
  programSelect.innerHTML = '<option value="all">Todos</option>' + programs.map(program => `<option value="${escapeAttr(program)}">${escapeHtml(program)}</option>`).join('');
  periodSelect.innerHTML = '<option value="all">Todos</option>' + months.map(month => `<option value="${month}">${escapeHtml(monthTitle(month))}</option>`).join('');
  programSelect.value = programs.includes(previousProgram) ? previousProgram : 'all';
  periodSelect.value = months.includes(previousPeriod) ? previousPeriod : 'all';

  const selectedProgram = programSelect.value;
  const selectedPeriod = periodSelect.value;
  const scoped = certificates.filter(cert => selectedProgram === 'all' || cert.programa === selectedProgram);
  const recent = certificates
    .filter(cert => (selectedProgram === 'all' || cert.programa === selectedProgram) && (selectedPeriod === 'all' || certificateMonth(cert.fecha) === selectedPeriod))
    .sort((a, b) => certificateMonth(b.fecha).localeCompare(certificateMonth(a.fecha)) || String(b.fecha || '').localeCompare(String(a.fecha || '')))
    .slice(0, 6);
  const monthly = [];
  const current = new Date();
  for (let offset = 5; offset >= 0; offset--) {
    const date = new Date(current.getFullYear(), current.getMonth() - offset, 1);
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
    monthly.push({ key, label: new Intl.DateTimeFormat('es', { month: 'short' }).format(date), count: scoped.filter(cert => certificateMonth(cert.fecha) === key).length });
  }
  const maxCount = Math.max(1, ...monthly.map(item => item.count));
  const hasMonthlyData = monthly.some(item => item.count > 0);
  document.getElementById('dashboard-chart').innerHTML = monthly.map(item => `<div class="chart-column" aria-label="${escapeAttr(monthTitle(item.key))}: ${item.count} certificados"><span>${item.count || ''}</span><div class="chart-bar-track"><i style="--bar-height:${item.count ? Math.max(8, Math.round(item.count / maxCount * 100)) : 0}%"></i></div><small>${escapeHtml(item.label)}</small></div>`).join('');
  document.getElementById('dashboard-chart-empty').classList.toggle('hidden', hasMonthlyData);
  document.getElementById('dashboard-chart').classList.toggle('has-no-data', !hasMonthlyData);
  document.getElementById('dashboard-recent').innerHTML = recent.map(cert => {
    const state = cert.estado || statusForAverage(cert.promedio);
    return `<tr><td><strong>${escapeHtml(cert.estudiante || 'Sin nombre')}</strong></td><td>${escapeHtml(cert.programa || '—')}</td><td>${escapeHtml(formatDate(cert.fecha))}</td><td><span class="status-pill status-${state.toLowerCase()}">${escapeHtml(state)}</span></td></tr>`;
  }).join('');
  document.getElementById('dashboard-recent-empty').classList.toggle('hidden', recent.length > 0);
}

function switchTab(name) {
  document.querySelectorAll('.admin-tab').forEach(tab => {
    const active = tab.dataset.tab === name;
    tab.classList.toggle('active', active);
    tab.setAttribute('aria-selected', String(active));
  });
  document.querySelectorAll('.admin-tab-panel').forEach(panel => panel.classList.add('hidden'));
  document.getElementById('tab-' + name).classList.remove('hidden');
  if (name === 'tabla') renderTable();
  if (name === 'resumen') renderAdminDashboard();
}

function resetForm() {
  document.getElementById('certificate-form').reset();
  document.getElementById('cert-editing-code').value = '';
  document.getElementById('cert-date').value = localDate();
  document.getElementById('save-certificate').textContent = 'Guardar certificado';
}

function showSyncFeedback(message, success = true) {
  const feedback = document.getElementById('sync-feedback');
  feedback.textContent = message;
  feedback.className = 'mt-3 block text-sm ' + (success ? 'text-green-700' : 'text-red-700');
}

async function saveCertificate(event) {
  event.preventDefault();
  const cert = normalizeCert({
    codigo: document.getElementById('cert-code').value, dni: document.getElementById('cert-dni').value,
    estudiante: document.getElementById('cert-student').value, programa: document.getElementById('cert-program').value,
    tipo: document.getElementById('cert-type').value, horas: document.getElementById('cert-hours').value,
    promedio: document.getElementById('cert-average').value, fecha: document.getElementById('cert-date').value
  });
  cert.estado = statusForAverage(cert.promedio);
  if (!cert.dni || !cert.estudiante || !cert.programa) return;
  const button = document.getElementById('save-certificate');
  button.disabled = true;
  try {
    if (!getScriptUrl()) { showSyncFeedback('Configure Google Apps Script antes de guardar registros oficiales.', false); return; }
    const response = await api('saveCert', cert);
    if (!response.ok) { showSyncFeedback('No se pudo guardar en Google Sheets. Revise la conexión antes de continuar.', false); return; }
    const refresh = await refreshCertificates();
    if (!refresh.ok) { showSyncFeedback('El registro se guardó, pero no se pudo actualizar la tabla.', false); return; }
    resetForm(); switchTab('tabla');
  } finally { button.disabled = false; }
}

async function deleteCertificate(code) {
  if (!confirm('¿Eliminar el certificado ' + code + '?')) return;
  if (!getScriptUrl()) { showSyncFeedback('Configure Google Apps Script antes de eliminar registros oficiales.', false); return; }
  const response = await api('deleteCert', { codigo: code });
  if (!response.ok) { showSyncFeedback('No se pudo eliminar el registro de Google Sheets.', false); return; }
  await refreshCertificates(); renderTable();
}

function editCertificate(code) {
  const cert = certificates.find(c => c.codigo === code);
  if (!cert) return;
  document.getElementById('cert-editing-code').value = cert.codigo;
  document.getElementById('cert-code').value = cert.codigo;
  document.getElementById('cert-dni').value = cert.dni;
  document.getElementById('cert-student').value = cert.estudiante;
  document.getElementById('cert-program').value = cert.programa;
  document.getElementById('cert-type').value = cert.tipo;
  document.getElementById('cert-hours').value = cert.horas;
  document.getElementById('cert-average').value = cert.promedio;
  document.getElementById('cert-date').value = cert.fecha;
  document.getElementById('save-certificate').textContent = 'Actualizar certificado';
  switchTab('emitir');
}

function renderTable(filter = '') {
  const term = filter.trim().toUpperCase();
  const rows = certificates.filter(c => [c.codigo, c.dni, c.estudiante, c.programa, c.tipo, c.promedio].join(' ').toUpperCase().includes(term));
  document.getElementById('certificate-table-body').innerHTML = rows.map(c => {
    const status = c.estado || statusForAverage(c.promedio);
    const pdfAction = c.driveUrl && /^https:\/\/drive\.google\.com\//i.test(c.driveUrl)
      ? `<a class="table-action" href="${escapeAttr(c.driveUrl)}" target="_blank" rel="noopener">PDF</a>`
      : `<button class="table-action" type="button" data-pdf="${escapeAttr(c.codigo)}">Generar PDF</button>`;
    return `<tr><td><strong>${escapeHtml(c.codigo)}</strong></td><td>${escapeHtml(c.estudiante)}</td><td>${escapeHtml(c.dni)}</td><td>${escapeHtml(c.programa)}</td><td>${escapeHtml(c.promedio || '—')}</td><td><span class="status-pill status-${status.toLowerCase()}">${escapeHtml(status)}</span></td><td><button class="table-action" type="button" data-view="${escapeAttr(c.codigo)}">Ver</button><button class="table-action" type="button" data-edit="${escapeAttr(c.codigo)}">Editar</button>${pdfAction}<button class="table-action danger" type="button" data-delete="${escapeAttr(c.codigo)}">Eliminar</button></td></tr>`;
  }).join('') || '<tr><td colspan="7" class="py-8 text-center text-slate-500">No hay certificados registrados.</td></tr>';
}

async function refreshCertificates() {
  if (!getScriptUrl()) return { ok: false, error: 'NO_URL' };
  const response = await api('getAll');
  if (response.ok && Array.isArray(response.certificados)) {
    certificates = response.certificados.map(normalizeCert);
    if (isAdmin) {
      setDashboardConnection(true);
      renderAdminDashboard();
      renderTable(document.getElementById('certificate-search').value);
    }
  } else if (isAdmin) {
    setDashboardConnection(false);
  }
  return response;
}

async function generateCertificatePdf(code) {
  const response = await api('generatePdf', { codigo: code });
  if (!response.ok) { showSyncFeedback('No se pudo generar el PDF. Verifique permisos de Drive.', false); return; }
  await refreshCertificates();
  showSyncFeedback('PDF generado y guardado con acceso restringido a la carpeta institucional.', true);
}

async function syncFromSheet() {
  const url = document.getElementById('script-url').value.trim();
  const feedback = document.getElementById('sync-feedback');
  if (!url) { showSyncFeedback('Ingrese la URL de implementación de Google Apps Script.', false); return; }
  localStorage.setItem(KEYS.scriptUrl, url);
  if (!getScriptUrl()) { showSyncFeedback('Use la URL HTTPS de una implementación de Google Apps Script que termine en /exec.', false); return; }
  feedback.textContent = 'Sincronizando...';
  feedback.className = 'mt-3 block text-sm text-slate-600';
  const result = await refreshCertificates();
  if (result.ok) {
    showSyncFeedback('Conexión correcta: ' + certificates.length + ' registros sincronizados.', true);
    if (workbook) renderImportPreview();
  } else showSyncFeedback('No se pudo sincronizar. Revise la URL y los permisos del Apps Script.', false);
}

function normalizeHeader(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}
function findColumn(headers, aliases) {
  const normalized = headers.map(header => ({ header, key: normalizeHeader(header) }));
  const choices = aliases.map(normalizeHeader);
  const match = normalized.find(item => choices.includes(item.key));
  return match ? match.header : null;
}
function parseNumber(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const match = String(value ?? '').trim().replace(/\s/g, '').match(/-?\d+(?:[.,]\d+)?/);
  if (!match) return null;
  const parsed = Number(match[0].replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : null;
}
function statusForAverage(value) {
  const average = parseNumber(value);
  if (average === null) return 'PENDIENTE';
  return average >= 10.5 ? 'APROBADO' : 'DESAPROBADO';
}

const COLUMN_ALIASES = {
  dni: ['dni', 'documento', 'numero documento', 'n documento', 'identificacion', 'cedula', 'cedula de ciudadania', 'numero de cedula', 'id estudiante', 'student id'],
  estudiante: ['nombre', 'estudiante', 'alumno', 'nombre completo', 'nombres y apellidos', 'nombre del estudiante', 'nombres', 'full name', 'student name'],
  programa: ['programa', 'curso', 'nombre del curso', 'capacitacion', 'formacion', 'diplomado', 'course', 'program'],
  tipo: ['tipo', 'tipo de certificado'],
  horas: ['horas', 'horas academicas', 'intensidad horaria', 'duracion horas'],
  fecha: ['fecha', 'fecha de finalizacion', 'fecha de emision', 'fecha final'],
  promedio: ['promedio', 'average', 'nota final', 'calificacion final', 'promedio final', 'final grade']
};

function extractRecords(sheetName) {
  const rows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { defval: '', raw: false });
  if (!rows.length) return { headers: [], records: [], invalid: 0, averageDescription: 'No se encontraron filas.' };
  const headers = Object.keys(rows[0]);
  const mapped = Object.fromEntries(Object.keys(COLUMN_ALIASES).map(key => [key, findColumn(headers, COLUMN_ALIASES[key])]));
  const detectedGradeColumns = headers.filter(header => {
    const key = normalizeHeader(header);
    const gradeName = /^(nota|calificacion|calif|grade|score|puntaje|evaluacion|parcial|examen|quiz|taller|actividad|trabajo)(\s|\d|$)/.test(key);
    return gradeName && !/(promedio|total|maximo|ponderacion|porcentaje|peso)/.test(key) && header !== mapped.promedio;
  });
  const nonGradeAliases = new Set(Object.values(mapped).filter(Boolean));
  const gradeCandidates = headers.filter(header => !nonGradeAliases.has(header) && rows.some(row => parseNumber(row[header]) !== null));
  const availableDetectedGrades = detectedGradeColumns.filter(header => gradeCandidates.includes(header));
  const gradeColumns = Object.prototype.hasOwnProperty.call(gradeSelections, sheetName)
    ? gradeSelections[sheetName].filter(header => gradeCandidates.includes(header))
    : availableDetectedGrades;
  let invalid = 0;
  const records = rows.map(row => {
    const dni = String(mapped.dni ? row[mapped.dni] || '' : '').trim();
    const estudiante = String(mapped.estudiante ? row[mapped.estudiante] || '' : '').trim();
    if (!dni || !estudiante) { invalid++; return null; }
    let promedio = '';
    if (mapped.promedio) {
      const existing = parseNumber(row[mapped.promedio]);
      if (existing !== null) promedio = String(Math.round(existing * 100) / 100);
    }
    if (promedio === '' && gradeColumns.length) {
      const grades = gradeColumns.map(header => parseNumber(row[header])).filter(value => value !== null);
      if (grades.length) promedio = (grades.reduce((sum, value) => sum + value, 0) / grades.length).toFixed(2).replace(/\.00$/, '');
    }
    return {
      dni, estudiante, programa: String(mapped.programa ? row[mapped.programa] || '' : '').trim() || 'Programa de formación',
      tipo: String(mapped.tipo ? row[mapped.tipo] || '' : '').trim() || 'Institucional',
      horas: String(mapped.horas ? row[mapped.horas] || '' : '').trim(), fecha: String(mapped.fecha ? row[mapped.fecha] || '' : '').trim() || localDate(),
      promedio
    };
  }).filter(Boolean);
  const averageDescription = mapped.promedio ? 'Se usará el promedio incluido en la hoja.' : gradeColumns.length ? `Promedio simple de ${gradeColumns.length} columna(s) de notas: ${gradeColumns.join(', ')}.` : 'No se encontró promedio ni columnas de notas; el promedio quedará vacío.';
  return { headers, records, invalid, averageDescription, mapped, gradeColumns, gradeCandidates };
}

function renderImportPreview() {
  if (!workbook) return;
  const sheetName = document.getElementById('excel-sheet-select').value;
  const result = extractRecords(sheetName);
  pendingImports = result.records;
  const approved = result.records.filter(record => statusForAverage(record.promedio) === 'APROBADO').length;
  const failed = result.records.filter(record => statusForAverage(record.promedio) === 'DESAPROBADO').length;
  const pending = result.records.length - approved - failed;
  const summary = document.getElementById('excel-import-summary');
  const mapText = `Columnas detectadas: estudiante ${result.mapped?.estudiante || 'no detectado'}, documento ${result.mapped?.dni || 'no detectado'}, programa ${result.mapped?.programa || 'no detectado'}.`;
  summary.textContent = `${result.records.length} estudiante(s) listos: ${approved} aprobado(s), ${failed} desaprobado(s), ${pending} pendiente(s); mínimo 10,5. ${result.invalid} fila(s) omitidas por falta de nombre o documento. ${result.averageDescription} ${mapText}`;
  const picker = document.getElementById('excel-grade-picker');
  const options = document.getElementById('excel-grade-options');
  picker.classList.toggle('hidden', !!result.mapped?.promedio || !result.gradeCandidates.length);
  options.innerHTML = result.gradeCandidates.map(header => `<label class="grade-option"><input type="checkbox" data-grade-column="${escapeAttr(header)}" ${result.gradeColumns.includes(header) ? 'checked' : ''}><span>${escapeHtml(header)}</span></label>`).join('');
  const head = document.getElementById('excel-preview-head');
  const body = document.getElementById('excel-preview-body');
  const headers = result.headers.slice(0, 6);
  head.innerHTML = '<tr>' + headers.map(header => `<th>${escapeHtml(header)}</th>`).join('') + '</tr>';
  const sample = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { defval: '', raw: false }).slice(0, 5);
  body.innerHTML = sample.map(row => '<tr>' + headers.map(header => `<td>${escapeHtml(row[header])}</td>`).join('') + '</tr>').join('') || '<tr><td class="py-5 text-slate-500">La pestaña no contiene datos.</td></tr>';
  const button = document.getElementById('import-excel-button');
  button.disabled = !result.records.length || !getScriptUrl();
  if (!getScriptUrl()) summary.textContent += ' Configure primero la conexión de Google Sheets en la pestaña Configuración.';
}

function showImportFeedback(message, success = true) {
  const feedback = document.getElementById('excel-import-feedback');
  feedback.textContent = message;
  feedback.className = 'rounded-lg border px-4 py-3 text-sm ' + (success ? 'border-green-200 bg-green-50 text-green-800' : 'border-red-200 bg-red-50 text-red-800');
}

function buildImportBatches(records) {
  const batches = []; let current = [];
  for (const record of records) {
    const candidate = [...current, record];
    const size = encodeURIComponent(JSON.stringify({ registros: candidate })).length;
    if (current.length && (size > 2600 || candidate.length >= 8)) { batches.push(current); current = [record]; }
    else current = candidate;
  }
  if (current.length) batches.push(current);
  return batches;
}

async function importExcelRecords() {
  if (!pendingImports.length || !getScriptUrl()) return;
  const button = document.getElementById('import-excel-button');
  button.disabled = true;
  const batches = buildImportBatches(pendingImports);
  let inserted = 0, updated = 0, failed = 0;
  for (let index = 0; index < batches.length; index++) {
    showImportFeedback(`Importando bloque ${index + 1} de ${batches.length}…`);
    const response = await api('importBatch', { registros: batches[index] });
    if (response.ok) { inserted += Number(response.insertados || 0); updated += Number(response.actualizados || 0); }
    else failed += batches[index].length;
  }
  const sync = await refreshCertificates();
  if (sync.ok) {
    renderTable();
    showImportFeedback(`Importación terminada: ${inserted} registro(s) nuevo(s), ${updated} actualizado(s)${failed ? `, ${failed} con error` : ''}. Los códigos quedaron guardados en Google Sheets.`);
  } else showImportFeedback('Los datos se enviaron, pero no se pudo volver a leer Google Sheets. Verifique la conexión.', false);
  button.disabled = !pendingImports.length || !getScriptUrl();
}

async function loadWorkbook(file) {
  const controls = document.getElementById('excel-workbook-controls');
  controls.classList.remove('hidden');
  if (!window.XLSX) { showImportFeedback('No se pudo cargar el lector de Excel. Recargue la página e inténtelo nuevamente.', false); return; }
  try {
    const data = await file.arrayBuffer();
    workbook = XLSX.read(data, { type: 'array', cellDates: true });
    gradeSelections = {};
    const select = document.getElementById('excel-sheet-select');
    select.innerHTML = workbook.SheetNames.map(name => `<option value="${escapeAttr(name)}">${escapeHtml(name)}</option>`).join('');
    controls.classList.remove('hidden');
    renderImportPreview();
    document.getElementById('excel-import-feedback').classList.add('hidden');
  } catch (_) { showImportFeedback('No se pudo leer el archivo. Compruebe que sea un Excel o CSV válido.', false); }
}

window.addEventListener('DOMContentLoaded', () => {
  localStorage.removeItem('colibri_admin_password');
  localStorage.removeItem('colibri_dev_admin_pass_v1');
  applyBrand();
  navigateTo(screenFromLocation(), { history: false, instant: true });
  window.addEventListener('popstate', () => navigateTo(screenFromLocation(), { history: false }));
  document.querySelectorAll('[data-screen-nav]').forEach(link => link.addEventListener('click', e => {
    e.preventDefault();
    navigateTo(link.dataset.screenNav);
  }));
  document.querySelectorAll('.faq-item').forEach(details => {
    const summary = details.querySelector('summary');
    if (summary) {
      summary.setAttribute('aria-expanded', String(details.open));
      details.addEventListener('toggle', () => summary.setAttribute('aria-expanded', String(details.open)));
    }
  });
  document.getElementById('mobile-menu-button').addEventListener('click', () => {
    const menu = document.getElementById('mobile-navigation');
    const opening = menu.classList.contains('hidden');
    menu.classList.toggle('hidden', !opening);
    document.getElementById('mobile-menu-button').setAttribute('aria-expanded', String(opening));
  });
  document.getElementById('cert-date').value = localDate();
  document.getElementById('script-url').value = getScriptUrl();
  document.getElementById('footer-year').textContent = String(new Date().getFullYear());
  document.getElementById('verify-form').addEventListener('submit', e => {
    e.preventDefault();
    handleVerify(document.getElementById('verify-input').value);
  });
  document.getElementById('admin-access').addEventListener('click', () => {
    if (isAdmin) navigateTo('admin');
    else openModal('login-modal');
  });
  document.getElementById('login-form').addEventListener('submit', authenticateAdmin);
  document.querySelectorAll('[data-close]').forEach(btn => btn.addEventListener('click', () => closeModal(btn.dataset.close)));
  document.querySelectorAll('.modal').forEach(modal => modal.addEventListener('click', e => { if (e.target === modal) closeModal(modal.id); }));
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      document.querySelectorAll('.modal.is-open').forEach(modal => closeModal(modal.id));
    }
  });
  document.getElementById('admin-exit').addEventListener('click', () => {
    clearAdminSession();
    navigateTo('inicio');
  });
  document.querySelectorAll('.admin-tab').forEach(tab => tab.addEventListener('click', () => switchTab(tab.dataset.tab)));
  document.querySelectorAll('[data-open-tab]').forEach(button => button.addEventListener('click', () => switchTab(button.dataset.openTab)));
  document.getElementById('dashboard-program-filter').addEventListener('change', renderAdminDashboard);
  document.getElementById('dashboard-period-filter').addEventListener('change', renderAdminDashboard);
  document.getElementById('certificate-form').addEventListener('submit', saveCertificate);
  document.getElementById('reset-certificate-form').addEventListener('click', resetForm);
  document.getElementById('certificate-search').addEventListener('input', e => renderTable(e.target.value));
  document.getElementById('certificate-table-body').addEventListener('click', e => {
    const btn = e.target.closest('button'); if (!btn) return;
    if (btn.dataset.view) {
      document.getElementById('verify-input').value = btn.dataset.view;
      navigateTo('certificados');
      handleVerify(btn.dataset.view);
    }
    if (btn.dataset.edit) editCertificate(btn.dataset.edit);
    if (btn.dataset.pdf) generateCertificatePdf(btn.dataset.pdf);
    if (btn.dataset.delete) deleteCertificate(btn.dataset.delete);
  });
  document.getElementById('save-script-url').addEventListener('click', syncFromSheet);
  document.getElementById('excel-file').addEventListener('change', e => { const file = e.target.files[0]; if (file) loadWorkbook(file); });
  document.getElementById('excel-sheet-select').addEventListener('change', renderImportPreview);
  document.getElementById('excel-grade-options').addEventListener('change', e => {
    const checkbox = e.target.closest('[data-grade-column]'); if (!checkbox || !workbook) return;
    const sheetName = document.getElementById('excel-sheet-select').value;
    gradeSelections[sheetName] = Array.from(document.querySelectorAll('#excel-grade-options [data-grade-column]:checked')).map(input => input.dataset.gradeColumn);
    renderImportPreview();
  });
  document.getElementById('import-excel-button').addEventListener('click', importExcelRecords);
  document.getElementById('company-logo-input').addEventListener('change', async e => {
    const file = e.target.files[0]; if (!file) return;
    if (!file.type.startsWith('image/')) { setBrandFeedback('Seleccione un archivo de imagen válido.', false); e.target.value = ''; return; }
    if (file.size > 512 * 1024) { setBrandFeedback('El logo supera el límite de 512 KB.', false); e.target.value = ''; return; }
    try { document.getElementById('brand-preview').src = await readLogoFile(file); setBrandFeedback('Vista previa lista. Pulse Guardar identidad para aplicar el logo.', true); }
    catch (error) { setBrandFeedback(error.message, false); }
  });
  document.getElementById('save-brand').addEventListener('click', async () => {
    const name = document.getElementById('company-name-input').value.trim();
    const file = document.getElementById('company-logo-input').files[0];
    if (!name) { setBrandFeedback('Ingrese el nombre de la empresa.', false); return; }
    if (file && file.size > 512 * 1024) { setBrandFeedback('El logo supera el límite de 512 KB.', false); return; }
    try {
      const logo = file ? await readLogoFile(file) : null;
      localStorage.setItem(KEYS.companyName, name);
      if (logo) localStorage.setItem(KEYS.companyLogo, logo);
      applyBrand(); document.getElementById('company-logo-input').value = '';
      setBrandFeedback(logo ? 'Nombre y logo guardados en este navegador.' : 'Nombre de la empresa guardado en este navegador.', true);
    } catch (_) { setBrandFeedback('No se pudo guardar la identidad. Pruebe con una imagen más pequeña o libere espacio del navegador.', false); }
  });
  document.getElementById('reset-brand').addEventListener('click', () => {
    localStorage.removeItem(KEYS.companyName); localStorage.removeItem(KEYS.companyLogo);
    document.getElementById('company-logo-input').value = ''; applyBrand(); setBrandFeedback('Se restauraron el nombre y el logo iniciales.', true);
  });
  document.getElementById('print-certificate').addEventListener('click', () => window.print());
  document.getElementById('copy-certificate-link').addEventListener('click', async () => {
    const code = document.getElementById('dip-codigo').textContent.trim();
    if (!code) return;
    const btn = document.getElementById('copy-certificate-link');
    try {
      await navigator.clipboard.writeText(buildVerificationUrl(code));
      const original = btn.textContent;
      btn.textContent = 'Enlace copiado ✓';
      setTimeout(() => { btn.textContent = original; }, 2200);
    } catch (_) {
      showVerifyFeedback('success', 'Enlace de verificación: ' + buildVerificationUrl(code));
    }
  });
  const cert = new URLSearchParams(window.location.search).get('cert');
  if (cert) { document.getElementById('verify-input').value = cert; handleVerify(cert); }
});
