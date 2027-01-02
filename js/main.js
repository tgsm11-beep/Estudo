import {
  applyPendingSyllabusOpsToRegistro,
  applyPendingToPlano,
  applyPendingToRegistro,
  computeAnalytics,
  computePlanSummary,
  extendPlanWeeksToGoal,
  sanitizePlanWeeksForProfile
} from './analytics.js';
import { computeHoursLogSummary, computeStudyGoal, normalizeStudyGoal } from './goal.js';
import {
  buildStudentSessionFromPermission,
  consumeGoogleRedirectResult,
  deletePermissionBinding,
  fetchOrClaimStudentPermission,
  formatFirebaseErrorDetail,
  isAuthorizedAdmin,
  listAllPermissionBindings,
  loadProfileCloudState,
  loadStudentSchedule,
  mapFirebaseAuthError,
  normalizeScheduleItem,
  normalizeScheduleItemsList,
  observeFirebaseAuth,
  saveStudentHoursLog,
  saveStudentPermissionBinding,
  saveStudentScheduleProfile,
  sendPasswordReset,
  signInWithEmail,
  signInWithGoogle,
  signOutFirebase,
  signUpWithEmail,
  syncProfileCloudState,
  togglePermissionBindingActive
} from './firebase-auth.js';
import { setupModals } from './modals.js';
import { closeAllOverlays, closeMoreMenu, toggleMoreMenu } from './overlay-manager.js';
import {
  loadQuestionGoalConfig,
  normalizeQuestionGoalConfig,
  saveQuestionGoalConfig
} from './question-goals.js';
import { setupPomodoroUI } from './pomodoro-ui.js';
import {
  parseControlePorBloco,
  parseInicio,
  parsePlanoDeEstudos,
  parseRegistro,
  scanCsvTabsForErrors
} from './parser.js';
import {
  loadPdfChecklistLocal,
  mergePdfChecklistMaps,
  normalizePdfCheckRecord,
  savePdfChecklistLocal
} from './pdf-checklist.js';
import { buildSyllabusTree, computeSyllabusDiff } from './planner.js';
import {
  loadNewStudyFocusLocal,
  loadPriorityMetaLocal,
  loadSortModeLocal,
  mergePriorityMetaMaps,
  saveNewStudyFocusLocal,
  savePriorityMetaLocal,
  saveSortModeLocal,
  upsertLocalPriorityEntries
} from './priority.js';
import {
  authenticateStudentToken,
  callSyllabusAction,
  checkRemoteSheetHealth,
  clearAllPendingOps,
  clearPendingSyllabusOps,
  clearStudentSession,
  configureRemoteEmail,
  createRemoteSpreadsheet,
  deleteRemoteHoursLog,
  enqueuePendingSyllabusOp,
  exportRegistroCsv,
  fetchAllSheetTabs,
  fetchRemoteHoursLog,
  fetchRemotePdfChecklist,
  fetchRemoteSyllabusMeta,
  isBuiltinProfile,
  isSyllabusNotFoundError,
  loadCustomScheduleLocal,
  loadEmailPrefs,
  loadExtendedPlanSessions,
  loadHoursLogLocal,
  loadPendingOps,
  loadPendingSyllabusOps,
  loadSettings,
  mergeHoursLogEntries,
  normalizeHoursLogEntry,
  postCreateBlocksLegend,
  postRemoteHoursLog,
  postRemotePdfChecklist,
  postRemoteSyllabusMeta,
  postSheetStructure,
  pushOperationsToSheet,
  removeCustomProfile,
  removePendingOp,
  removePendingSyllabusOp,
  repairRemoteSheetHealth,
  resetStudyGoal,
  saveCustomProfile,
  saveCustomScheduleLocal,
  saveEmailPrefs,
  saveExtendedPlanSession,
  saveHoursLogLocal,
  saveSettings,
  saveStudentSession,
  saveStudyGoal,
  sendEmailReportNow,
  setActiveProfile,
  testWriteConnection,
  upsertPendingOp,
  validateProfile
} from './sync.js';
import { renderBlocos } from './ui-blocos.js';
import { renderDashboard } from './ui-dashboard.js';
import { renderMetaView } from './ui-meta.js';
import { renderPlano } from './ui-plano.js';
import { renderQuestoes } from './ui-questoes.js';
import { renderRevisao } from './ui-revisao.js';

const config = window.ESTUDO_CONFIG;
const VALID_TABS = ['dashboard', 'meta', 'questoes', 'revisao', 'blocos', 'plano'];

const state = {
  activeTab: 'dashboard',
  reviewSubTab: 'priority',
  selectedWeekNum: null,
  collapsedSubjects: new Set(),
  expandedGoalWeeks: new Set(),
  filters: {
    search: '',
    sigla: '',
    bloco: '',
    cycle: '',
    status: 'all'
  },
  settings: loadSettings(),
  emailPrefs: loadEmailPrefs(),
  pendingOps: loadPendingOps(),
  pendingSyllabusOps: loadPendingSyllabusOps(config.id),
  extendedPlanSessions: loadExtendedPlanSessions(config.id),
  hoursLog: loadHoursLogLocal(config.id),
  hoursSummary: null,
  hoursRemoteSynced: false,
  hoursSyncStatus: 'idle', // 'idle' | 'saving' | 'synced' | 'error'
  hoursSyncError: '',
  hoursDirtyLocal: false,
  editalAttendedKeys: [],
  pdfChecklist: loadPdfChecklistLocal(config.id),
  pdfRemoteSynced: false,
  priorityMeta: loadPriorityMetaLocal(config.id),
  priorityRemoteSynced: false,
  sortMode: loadSortModeLocal(config.id),
  newStudyFocus: loadNewStudyFocusLocal(config.id),
  writeConfiguredServer: false,
  writeModeServer: 'client_or_local',
  authGateState: 'checking', // 'checking' | 'signed_out' | 'pending' | 'unlocked'
  dataLoadedProfileId: null,
  firebaseUser: null,
  firebasePermission: null,
  firebaseStatus: 'idle',
  firebaseError: null,
  firebaseBindingsError: null,
  fetchedAt: null,
  rawTabs: null,
  inicio: null,
  studentName: '',
  baseRegistro: [],
  controle: null,
  baseWeeks: [],
  weeks: [],
  analytics: null,
  goal: null,
  customScheduleItems: [],
  customScheduleSyncStatus: 'idle',
  showScheduleForm: false,
  editingScheduleItemId: null
};

let modals = null;
let pomodoro = null;

function resolveActiveStudentName(cfg, inicio) {
  const explicit = typeof cfg?.studentName === 'string' ? cfg.studentName.trim() : '';
  if (explicit) return explicit;

  // Perfis customizados criados anteriormente guardam "<Nome> · Controle de Questões por Ciclo" no appSubtitle
  if (cfg?.id && cfg.id !== 'trt-rs') {
    const subMatch = String(cfg.appSubtitle || '').match(/^(.+?)\s*[·•|-]\s*Controle de Questões/i);
    if (subMatch && subMatch[1].trim()) return subMatch[1].trim();
  }

  const fromSheet = typeof inicio?.studentName === 'string' ? inicio.studentName.trim() : '';
  if (fromSheet) {
    const norm = fromSheet.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
    // Nunca herda o nome da planilha modelo TRT RS em outros perfis
    if (cfg?.id !== 'trt-rs' && norm.includes('JESSICA MENEZES')) {
      return '';
    }
    return fromSheet;
  }

  return '';
}

function toast(message, tone = 'default') {
  const container = document.getElementById('toast-container');
  const el = document.createElement('div');
  el.className = `toast ${tone !== 'default' ? `is-${tone}` : ''}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.25s ease';
    setTimeout(() => el.remove(), 260);
  }, 4200);
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  const sun = document.getElementById('theme-icon-sun');
  const moon = document.getElementById('theme-icon-moon');
  if (theme === 'dark') {
    sun.classList.add('hidden');
    moon.classList.remove('hidden');
  } else {
    sun.classList.remove('hidden');
    moon.classList.add('hidden');
  }
}

function isCurrentUserAdmin() {
  return isAuthorizedAdmin(state.firebaseUser, state.firebasePermission);
}

/**
 * Apenas o Admin autorizado pode realizar chamadas diretas de leitura/escrita em Google Sheets / Apps Script.
 * Alunos persistem suas edições exclusivamente no Cloud Firestore (student_schedules e student_state) + backup local.
 */
function canUseSheetsRemote() {
  return Boolean(isCurrentUserAdmin() && (state.writeConfiguredServer || state.settings?.appsScriptUrl));
}

function renderProfileSelector() {
  const wrap = document.getElementById('profile-selector-wrap');
  const lockIcon = document.getElementById('profile-lock-icon');
  const sel = document.getElementById('profile-select');
  if (!sel) return;

  const session = window.ESTUDO_STUDENT_SESSION || null;
  const profiles = Object.values(window.ESTUDO_PROFILES || {});
  const isAdmin = isCurrentUserAdmin();
  const isLocked = isAdmin ? false : Boolean(config.lockProfile || profiles.length <= 1);

  if (!isAdmin && profiles.length <= 1) {
    wrap?.classList.add('hidden');
    sel.classList.add('hidden');
    return;
  }

  sel.innerHTML = profiles
    .map((p) => {
      const label = (p.appTitle || p.id).replace(/^Painel de Estudo\s*[—–-]\s*/i, '');
      return `<option value="${p.id}" ${p.id === config.id ? 'selected' : ''}>${label}</option>`;
    })
    .join('');

  sel.disabled = isLocked;
  sel.classList.remove('hidden');
  wrap?.classList.remove('hidden');
  wrap?.classList.toggle('is-locked', isLocked);
  lockIcon?.classList.toggle('hidden', !isLocked);

  if (isLocked) {
    const owner = session?.studentName || config.studentName || 'aluno';
    sel.title = `Curso exclusivo de ${owner} (bloqueado).`;
  } else {
    sel.title = 'Trocar perfil de estudo';
  }
}

function updateAuthHeaderButton() {
  const btn = document.getElementById('btn-firebase-auth');
  const dot = document.getElementById('header-auth-dot');
  const label = document.getElementById('header-auth-label');
  const moreLabel = document.getElementById('more-auth-label');

  const user = state.firebaseUser;
  const perm = state.firebasePermission;

  if (!user) {
    btn?.classList.remove('is-signed-in', 'is-unlinked');
    dot?.classList.add('hidden');
    if (label) label.textContent = 'Entrar';
    if (moreLabel) moreLabel.textContent = 'Entrar / Conta (Firebase)';
    if (btn) btn.title = 'Entrar com e-mail/senha (Firebase Auth) e gerenciar permissões do aluno';
    return;
  }

  const fullName = perm?.studentName || user.displayName || user.email || 'Conta';
  const shortName = fullName.includes('@')
    ? fullName.split('@')[0].slice(0, 14)
    : fullName.split(/\s+/)[0].slice(0, 14);
  const rolePrefix = isCurrentUserAdmin() ? 'Admin · ' : '';
  const hasError = Boolean(state.firebaseError || state.firebaseStatus === 'error');
  const isLinked = Boolean(!hasError && perm && perm.active);
  const statusShort = hasError ? 'Erro Firestore' : isLinked ? 'Vinculado' : 'Sem vínculo';

  btn?.classList.add('is-signed-in');
  btn?.classList.toggle('is-unlinked', !isLinked);
  dot?.classList.remove('hidden');
  if (label) label.textContent = `${rolePrefix}${shortName}`;
  if (moreLabel) moreLabel.textContent = `Conta: ${shortName} (${statusShort})`;
  if (btn) {
    btn.title = hasError
      ? `${fullName} (${user.email || user.uid}) — ${state.firebaseError?.full || 'Erro ao consultar Firestore'}`
      : `${fullName} (${user.email || user.uid}) — ${isLinked ? 'Permissões Firestore ativas' : 'Aguardando vínculo no Firestore'}`;
  }
}

async function hydrateStudentSchedule(uid, profileId) {
  if (!uid || !profileId) return;
  state.questionGoal = loadQuestionGoalConfig(profileId);
  config.questionGoal = state.questionGoal;
  const localItems = normalizeScheduleItemsList(loadCustomScheduleLocal(uid, profileId));
  state.customScheduleItems = localItems;
  state.customScheduleSyncStatus = localItems.length > 0 ? 'idle' : 'idle';
  if (state.activeTab === 'plano' && state.analytics) {
    renderActiveView();
  }

  try {
    const doc = await loadStudentSchedule(uid);
    const profData = doc?.profiles?.[profileId];
    if (profData?.questionGoal && typeof profData.questionGoal === 'object') {
      state.questionGoal = saveQuestionGoalConfig(profData.questionGoal, profileId);
      config.questionGoal = state.questionGoal;
    }
    if (Array.isArray(profData?.editalAttendedKeys)) {
      state.editalAttendedKeys = [
        ...new Set([...(state.editalAttendedKeys || []), ...profData.editalAttendedKeys])
      ];
    }
    if (Array.isArray(profData?.hoursLog) && !state.hoursDirtyLocal) {
      const mergedHours = mergeHoursLogEntries(profData.hoursLog, state.hoursLog);
      state.hoursLog = saveHoursLogLocal(mergedHours, profileId);
      state.hoursSyncStatus = 'synced';
      state.hoursSyncError = '';
      if (state.analytics) {
        recomputeAndRender();
      }
    }
    if (profData?.items && Array.isArray(profData.items)) {
      const cloudItems = normalizeScheduleItemsList(profData.items);
      state.customScheduleItems = saveCustomScheduleLocal(uid, profileId, cloudItems);
      state.customScheduleSyncStatus = 'synced';
      if (state.activeTab === 'plano' && state.analytics) {
        recomputeAndRender();
      }
    } else if (localItems.length > 0) {
      state.customScheduleSyncStatus = 'idle';
    }
  } catch (err) {
    state.customScheduleSyncStatus = localItems.length > 0 ? 'error' : 'idle';
    if (state.hoursDirtyLocal) {
      state.hoursSyncStatus = 'error';
      state.hoursSyncError = `${err?.code || 'firestore-error'}: ${err?.message || String(err || '')}`;
    }
  }
}

async function hydrateCloudProfileState(uid, profileId) {
  if (!uid || !profileId) return;
  try {
    const cloud = await loadProfileCloudState(uid, profileId);
    if (!cloud || typeof cloud !== 'object') return;
    let changed = false;

    if (cloud.studyGoal && typeof cloud.studyGoal === 'object') {
      const merged = normalizeStudyGoal({ ...config.studyGoal, ...cloud.studyGoal });
      if (JSON.stringify(merged) !== JSON.stringify(normalizeStudyGoal(config.studyGoal))) {
        saveStudyGoal(merged, profileId);
        config.studyGoal = merged;
        changed = true;
      }
    }

    if (cloud.priorityMeta && typeof cloud.priorityMeta === 'object') {
      const mergedPrio = { ...(state.priorityMeta || {}), ...cloud.priorityMeta };
      if (JSON.stringify(mergedPrio) !== JSON.stringify(state.priorityMeta || {})) {
        state.priorityMeta = savePriorityMetaLocal(mergedPrio, profileId);
        changed = true;
      }
    }

    if ((cloud.sortMode === 'weighted' || cloud.sortMode === 'edital') && cloud.sortMode !== state.sortMode) {
      state.sortMode = cloud.sortMode;
      config.sortMode = cloud.sortMode;
      saveSortModeLocal(cloud.sortMode, profileId);
      changed = true;
    }

    if (Array.isArray(cloud.hoursLog) && cloud.hoursLog.length > 0 && !state.hoursDirtyLocal) {
      const mergedHours = mergeHoursLogEntries(cloud.hoursLog, state.hoursLog);
      state.hoursLog = saveHoursLogLocal(mergedHours, profileId);
      changed = true;
    }

    if (cloud.pdfChecklist && typeof cloud.pdfChecklist === 'object' && !Array.isArray(cloud.pdfChecklist)) {
      const mergedPdf = { ...(state.pdfChecklist || {}), ...cloud.pdfChecklist };
      state.pdfChecklist = savePdfChecklistLocal(mergedPdf, profileId);
      changed = true;
    }

    if (changed && state.analytics) {
      recomputeAndRender();
      actions._refreshGoalLinkedViews();
    }
  } catch {
    // Cloud state sync é best-effort e nunca bloqueia o funcionamento local
  }
}

function pushCloudProfileState(partial = {}) {
  const uid = state.firebaseUser?.uid;
  const perm = state.firebasePermission;
  if (!uid || !perm || !perm.active) return;
  const canAccess = perm.role === 'admin' || perm.allowedProfiles.includes('*') || perm.allowedProfiles.includes(config.id);
  if (!canAccess) return;
  syncProfileCloudState(uid, config.id, partial).catch(() => {});
}

let firebasePermInFlight = null;
let gateActiveTab = 'login';

function applyHeaderBrand() {
  const titleEl = document.getElementById('app-title');
  const subtitleEl = document.getElementById('app-subtitle');
  const courseName = String(config.appTitle || '')
    .replace(/^Painel de Estudo\s*[—–-]\s*/i, '')
    .trim();

  if (titleEl) titleEl.textContent = 'Estudo - Aprovação';
  if (subtitleEl) subtitleEl.textContent = 'Área do Aluno · Cronograma e Questões por Ciclo';
  document.title = courseName
    ? `Estudo - Aprovação | ${courseName}`
    : 'Estudo - Aprovação | Área do Aluno · Cronograma e Questões por Ciclo';

  const sheetLink = document.getElementById('footer-sheet-link');
  const footerLinksWrap = sheetLink?.closest('.footer-links');
  const isAdmin = isCurrentUserAdmin();
  if (sheetLink) {
    if (isAdmin && config.spreadsheetId) {
      sheetLink.href = `https://docs.google.com/spreadsheets/d/${config.spreadsheetId}/edit`;
      footerLinksWrap?.classList.remove('hidden');
    } else {
      // Alunos nunca recebem URL nem botão para abrir planilha do Google Sheets
      sheetLink.removeAttribute('href');
      footerLinksWrap?.classList.add('hidden');
    }
  }
}

function showGateFeedback(msg, tone = 'danger') {
  const el = document.getElementById('gate-auth-feedback');
  if (!el) return;
  if (!msg) {
    el.classList.add('hidden');
    el.textContent = '';
    return;
  }
  el.textContent = msg;
  el.className = `fb-auth-feedback is-${tone}`;
  el.classList.remove('hidden');
}

function setGateTab(tab) {
  gateActiveTab = tab === 'signup' ? 'signup' : 'login';
  document.querySelectorAll('[data-gate-tab]').forEach((btn) => {
    const active = btn.dataset.gateTab === gateActiveTab;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  document.getElementById('gate-signup-name-wrap')?.classList.toggle('hidden', gateActiveTab !== 'signup');
  document.getElementById('gate-signup-notice')?.classList.toggle('hidden', gateActiveTab !== 'signup');
  const cardHeading = document.querySelector('.auth-card-heading');
  if (cardHeading) {
    cardHeading.textContent = gateActiveTab === 'signup' ? 'Crie sua conta de aluno' : 'Acesse seu cronograma';
  }
  const passEl = document.getElementById('gate-auth-password');
  if (passEl) {
    passEl.setAttribute('autocomplete', gateActiveTab === 'signup' ? 'new-password' : 'current-password');
  }
  const submitBtn = document.getElementById('btn-gate-submit');
  if (submitBtn) {
    submitBtn.textContent = gateActiveTab === 'signup' ? 'Criar conta' : 'Entrar';
  }
  document.getElementById('btn-gate-reset-password')?.classList.toggle('hidden', gateActiveTab === 'signup');
  showGateFeedback('');
}

function resetLoadedDashboardState() {
  state.dataLoadedProfileId = null;
  state.fetchedAt = null;
  state.rawTabs = null;
  state.inicio = null;
  state.baseRegistro = [];
  state.controle = null;
  state.baseWeeks = [];
  state.weeks = [];
  state.analytics = null;
  state.goal = null;
  state.hoursSummary = null;
  state.selectedWeekNum = null;
  state.customScheduleItems = [];
  state.customScheduleSyncStatus = 'idle';
  state.showScheduleForm = false;
  state.editingScheduleItemId = null;
  state.collapsedSubjects.clear();
  state.expandedGoalWeeks.clear();
  for (const v of VALID_TABS) {
    const el = document.getElementById(`view-${v}`);
    if (el) el.innerHTML = '';
  }
}

/**
 * Alterna o perfil ativo em memória (sem location.reload()), atualizando ESTUDO_CONFIG,
 * estado local do perfil, cabeçalho e URL (?perfil=...) de forma instantânea.
 */
function activateProfileInPlace(targetProfileId, allProfilesMap) {
  const allProfiles = { ...(allProfilesMap || window.ESTUDO_ALL_PROFILES || window.ESTUDO_PROFILES || {}) };
  const target = allProfiles[targetProfileId];
  if (!target) return false;

  // Copia propriedades de dados do perfil mantendo getters/métodos (csvUrl, exportCsvUrl) em config
  const keysToCopy = [
    'id',
    'studentName',
    'appTitle',
    'appSubtitle',
    'priorityPreset',
    'spreadsheetId',
    'sheetName',
    'mode',
    'sheets',
    'columns',
    'cycles',
    'thresholds',
    'apiBase',
    'hoursLogSheetName',
    'priorityMetaSheetName',
    'hoursLogTypes'
  ];
  for (const k of keysToCopy) {
    if (target[k] !== undefined) {
      config[k] = target[k];
    }
  }

  let savedGoal = null;
  try {
    savedGoal = JSON.parse(localStorage.getItem(`estudo_goal_${target.id}`) || 'null');
  } catch {
    savedGoal = null;
  }
  config.studyGoal = normalizeStudyGoal({ ...(target.studyGoal || {}), ...(savedGoal || {}) });
  config.appsScriptUrl =
    localStorage.getItem(`estudo_apps_script_${target.id}`) || target.appsScriptUrl || '';
  config.sortMode = loadSortModeLocal(target.id);

  // Recarrega caches locais específicos do novo perfil
  state.settings = loadSettings(target.id);
  state.emailPrefs = loadEmailPrefs(target.id);
  state.pendingOps = loadPendingOps(target.id);
  state.pendingSyllabusOps = loadPendingSyllabusOps(target.id);
  state.extendedPlanSessions = loadExtendedPlanSessions(target.id);
  state.hoursLog = loadHoursLogLocal(target.id);
  state.pdfChecklist = loadPdfChecklistLocal(target.id);
  state.priorityMeta = loadPriorityMetaLocal(target.id);
  state.sortMode = config.sortMode;
  state.newStudyFocus = loadNewStudyFocusLocal(target.id);
  state.filters = { search: '', sigla: '', bloco: '', cycle: '', status: 'all' };

  resetLoadedDashboardState();
  setActiveProfile(target.id);
  applyHeaderBrand();

  try {
    const url = new URL(window.location.href);
    url.searchParams.set('perfil', target.id);
    if (url.toString() !== window.location.href) {
      window.history.replaceState(null, '', url.toString());
    }
  } catch {
    // ignore history errors
  }

  return true;
}

/**
 * Alterna visibilidade entre Auth Gate em tela cheia e o painel (#app-shell) sem recarregar.
 */
function syncAuthGateUI() {
  const gateEl = document.getElementById('auth-gate');
  const shellEl = document.getElementById('app-shell');
  const checkingEl = document.getElementById('auth-gate-checking');
  const loginEl = document.getElementById('auth-gate-login');
  const pendingEl = document.getElementById('auth-gate-pending');

  const isUnlocked = state.authGateState === 'unlocked';
  document.body.classList.toggle('auth-locked', !isUnlocked);
  gateEl?.classList.toggle('hidden', isUnlocked);
  shellEl?.classList.toggle('hidden', !isUnlocked);

  const isAdmin = isCurrentUserAdmin();
  document.body.classList.toggle('role-student', isUnlocked && !isAdmin);
  document.body.classList.toggle('role-admin', isUnlocked && isAdmin);
  applyHeaderBrand();

  if (isUnlocked) return;

  checkingEl?.classList.toggle('hidden', state.authGateState !== 'checking');
  loginEl?.classList.toggle('hidden', state.authGateState !== 'signed_out');
  pendingEl?.classList.toggle('hidden', state.authGateState !== 'pending');

  if (state.authGateState === 'signed_out') {
    if (state.firebaseError) {
      showGateFeedback(state.firebaseError.full || state.firebaseError.friendly || String(state.firebaseError), 'danger');
    }
    return;
  }

  if (state.authGateState === 'pending') {
    const user = state.firebaseUser;
    const perm = state.firebasePermission;
    const fbError = state.firebaseError;

    const badgeEl = document.getElementById('gate-pending-badge');
    const headingEl = document.getElementById('gate-pending-heading');
    const descEl = document.getElementById('gate-pending-desc');
    const emailEl = document.getElementById('gate-pending-email');
    const uidEl = document.getElementById('gate-pending-uid');
    const errBox = document.getElementById('gate-error-box');
    const errFriendly = document.getElementById('gate-error-friendly');
    const errDetail = document.getElementById('gate-error-detail');

    if (emailEl) emailEl.textContent = user?.email || '—';
    if (uidEl) uidEl.textContent = user?.uid || '—';

    if (fbError) {
      if (badgeEl) {
        badgeEl.textContent = 'Erro Firestore';
        badgeEl.className = 'badge badge-danger auth-gate-status-pill';
      }
      if (headingEl) headingEl.textContent = 'Acesso pendente de liberação pelo mentor';
      if (descEl) {
        descEl.textContent =
          'Não foi possível validar sua permissão no Cloud Firestore. Confira o erro exato abaixo ou clique em "Atualizar vínculo".';
      }
      errBox?.classList.remove('hidden');
      if (errFriendly) errFriendly.textContent = fbError.friendly || 'Erro ao consultar permissões.';
      if (errDetail) {
        const raw = fbError.detail || fbError.message || fbError.code || '';
        errDetail.textContent = raw;
        errDetail.classList.toggle('hidden', !raw);
      }
    } else if (perm && !perm.active) {
      if (badgeEl) {
        badgeEl.textContent = 'Acesso desativado';
        badgeEl.className = 'badge badge-danger auth-gate-status-pill';
      }
      if (headingEl) headingEl.textContent = 'Acesso pendente de liberação pelo mentor';
      if (descEl) {
        descEl.textContent =
          'Sua conta está autenticada, mas o acesso está marcado como desativado (active: false) no Firestore. Solicite a reativação ao mentor.';
      }
      errBox?.classList.add('hidden');
    } else {
      if (badgeEl) {
        badgeEl.textContent = 'Acesso pendente';
        badgeEl.className = 'badge badge-warning auth-gate-status-pill';
      }
      if (headingEl) headingEl.textContent = 'Acesso pendente de liberação pelo mentor';
      if (descEl) {
        descEl.innerHTML =
          'Sua conta foi autenticada, mas ainda não há um vínculo ativo em <code>student_permissions</code>. Envie seu e-mail ou UID ao mentor e depois clique em <strong>Atualizar vínculo</strong>.';
      }
      errBox?.classList.add('hidden');
    }
  }
}

function bindAuthGateEvents() {
  document.querySelectorAll('[data-gate-tab]').forEach((btn) => {
    btn.addEventListener('click', () => setGateTab(btn.dataset.gateTab));
  });

  const formGate = document.getElementById('form-auth-gate');
  const inpName = document.getElementById('gate-auth-name');
  const inpEmail = document.getElementById('gate-auth-email');
  const inpPass = document.getElementById('gate-auth-password');
  const btnSubmit = document.getElementById('btn-gate-submit');
  const btnReset = document.getElementById('btn-gate-reset-password');
  const btnGoogle = document.getElementById('btn-gate-google');
  const btnCopyUid = document.getElementById('btn-gate-copy-uid');
  const btnRefresh = document.getElementById('btn-gate-refresh');
  const btnSignout = document.getElementById('btn-gate-signout');

  formGate?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = (inpEmail?.value || '').trim();
    const password = inpPass?.value || '';
    const displayName = (inpName?.value || '').trim();
    if (!email || !password) {
      showGateFeedback('Informe seu e-mail e senha para entrar.', 'warning');
      return;
    }

    showGateFeedback('');
    if (btnSubmit) {
      btnSubmit.disabled = true;
      btnSubmit.textContent = gateActiveTab === 'signup' ? 'Criando conta…' : 'Entrando…';
    }
    try {
      const res =
        gateActiveTab === 'signup'
          ? await actions.signupFirebaseEmail(email, password, displayName)
          : await actions.loginFirebaseEmail(email, password);
      if (res?.ok) {
        if (inpPass) inpPass.value = '';
      } else if (res?.error) {
        showGateFeedback(res.error, 'danger');
      }
    } finally {
      if (btnSubmit) {
        btnSubmit.disabled = false;
        btnSubmit.textContent = gateActiveTab === 'signup' ? 'Criar conta' : 'Entrar';
      }
    }
  });

  btnReset?.addEventListener('click', async () => {
    const email = (inpEmail?.value || '').trim();
    if (!email) {
      showGateFeedback('Digite seu e-mail acima para receber o link de redefinição de senha.', 'warning');
      inpEmail?.focus();
      return;
    }
    btnReset.disabled = true;
    try {
      const res = await actions.resetFirebasePassword(email);
      if (res?.ok) {
        showGateFeedback(`Link de redefinição enviado para ${email}. Verifique sua caixa de entrada e spam.`, 'success');
      } else if (res?.error) {
        showGateFeedback(res.error, 'danger');
      }
    } finally {
      btnReset.disabled = false;
    }
  });

  btnGoogle?.addEventListener('click', async () => {
    if (btnGoogle.disabled) return;
    showGateFeedback('');
    const origHtml = btnGoogle.innerHTML;
    btnGoogle.disabled = true;
    btnGoogle.textContent = 'Conectando ao Google…';
    try {
      const res = await actions.loginFirebaseGoogle();
      if (!res?.ok && res?.error) {
        showGateFeedback(res.error, 'danger');
      }
    } finally {
      btnGoogle.disabled = false;
      btnGoogle.innerHTML = origHtml;
    }
  });

  btnCopyUid?.addEventListener('click', async () => {
    const uid = state.firebaseUser?.uid || '';
    if (!uid) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(uid);
      } else {
        const ta = document.createElement('textarea');
        ta.value = uid;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      toast('UID copiado para a área de transferência!', 'success');
    } catch {
      toast('Selecione e copie o UID manualmente.', 'warning');
    }
  });

  btnRefresh?.addEventListener('click', async () => {
    if (btnRefresh.disabled) return;
    const origText = btnRefresh.textContent;
    btnRefresh.disabled = true;
    btnRefresh.textContent = '↻ Verificando…';
    try {
      await actions.refreshFirebasePermission({ interactive: true });
    } finally {
      btnRefresh.disabled = false;
      btnRefresh.textContent = origText;
    }
  });

  btnSignout?.addEventListener('click', async () => {
    if (btnSignout.disabled) return;
    btnSignout.disabled = true;
    try {
      await actions.signOutFirebaseAccount();
    } finally {
      btnSignout.disabled = false;
    }
  });
}

function applySessionInMemory(saved, allProfilesMap) {
  const allProfiles = { ...(allProfilesMap || window.ESTUDO_ALL_PROFILES || window.ESTUDO_PROFILES || {}) };
  window.ESTUDO_ALL_PROFILES = allProfiles;

  if (!saved) {
    window.ESTUDO_STUDENT_SESSION = null;
    window.ESTUDO_PROFILES = allProfiles;
    config.lockProfile = Boolean(allProfiles[config.id]?.lockProfile);
    config.studentRole = '';
    config.studentEmail = '';
    config.firebaseUid = '';
    config.authProvider = '';
    renderProfileSelector();
    updateAuthHeaderButton();
    return;
  }

  const isWildcard = saved.role === 'admin' || (saved.allowedProfiles || []).includes('*');
  const resolvedAllowed = isWildcard
    ? Object.keys(allProfiles)
    : (saved.allowedProfiles || []).filter((id) => Boolean(allProfiles[id]));

  const visible = {};
  resolvedAllowed.forEach((id) => {
    visible[id] = allProfiles[id];
  });
  window.ESTUDO_PROFILES = Object.keys(visible).length > 0 ? visible : allProfiles;

  window.ESTUDO_STUDENT_SESSION = {
    ...saved,
    hasWildcard: isWildcard,
    allowedProfiles: resolvedAllowed
  };

  if (saved.studentName) config.studentName = saved.studentName;
  config.studentEmail = saved.email || '';
  config.studentRole = saved.role || '';
  config.firebaseUid = saved.firebaseUid || '';
  config.authProvider = saved.authProvider || 'firebase';
  config.lockProfile = saved.role === 'admin' ? false : Boolean(saved.lockProfile);

  renderProfileSelector();
  updateAuthHeaderButton();
  if (state.analytics && state.authGateState === 'unlocked') {
    recomputeAndRender();
  }
}

async function applyFirebasePermissionSession(user, permResult, { interactive = false } = {}) {
  state.firebaseUser = user || null;
  state.firebaseError = null;

  if (!user) {
    state.firebasePermission = null;
    state.firebaseStatus = 'signed_out';
    state.authGateState = 'signed_out';
    resetLoadedDashboardState();
    syncAuthGateUI();
    updateAuthHeaderButton();
    modals?.refreshFirebaseAuthModal();
    return { ok: true, signedOut: true };
  }

  if (!permResult?.found || !permResult.permission) {
    state.firebasePermission = null;
    state.firebaseStatus = 'unlinked';
    state.authGateState = 'pending';
    resetLoadedDashboardState();
    if (window.ESTUDO_STUDENT_SESSION?.authProvider === 'firebase') {
      clearStudentSession();
      applySessionInMemory(null);
    }
    syncAuthGateUI();
    updateAuthHeaderButton();
    modals?.refreshFirebaseAuthModal();
    if (interactive) {
      toast('Acesso pendente de liberação pelo mentor. Envie seu e-mail ou UID para ativação.', 'warning');
    }
    return { ok: true, unlinked: true };
  }

  const perm = permResult.permission;
  state.firebasePermission = perm;

  if (!perm.active) {
    state.firebaseStatus = 'inactive';
    state.authGateState = 'pending';
    resetLoadedDashboardState();
    if (window.ESTUDO_STUDENT_SESSION?.authProvider === 'firebase') {
      clearStudentSession();
      applySessionInMemory(null);
    }
    syncAuthGateUI();
    updateAuthHeaderButton();
    modals?.refreshFirebaseAuthModal();
    if (interactive) {
      toast('Acesso desativado (active: false) no Firestore. Contate o mentor.', 'warning');
    }
    return { ok: false, error: 'Acesso desativado no Firestore.' };
  }

  // Reidrata perfis embutidos no documento do Firestore (suporte multi-dispositivo)
  const existingProfiles = { ...(window.ESTUDO_ALL_PROFILES || window.ESTUDO_PROFILES || {}) };
  const built = buildStudentSessionFromPermission(perm, existingProfiles);
  if (!built.ok) {
    state.firebaseStatus = 'error';
    state.firebaseError = formatFirebaseErrorDetail(built.error || 'Nenhum curso autorizado encontrado para esta conta.');
    state.authGateState = 'pending';
    resetLoadedDashboardState();
    syncAuthGateUI();
    updateAuthHeaderButton();
    modals?.refreshFirebaseAuthModal();
    if (interactive) {
      toast(built.error || 'Nenhum curso autorizado encontrado para esta conta.', 'warning');
    }
    return built;
  }

  for (const rawProf of built.profilesToHydrate || []) {
    const validated = validateProfile(rawProf);
    if (validated.ok) {
      saveCustomProfile(validated.profile);
      existingProfiles[validated.profile.id] = validated.profile;
    }
  }

  const saved = saveStudentSession(built.session);
  const validAllowed = built.session.resolvedAllowedProfiles || saved.allowedProfiles || [];
  const isWildcard = saved.role === 'admin' || saved.allowedProfiles.includes('*');
  const activeProfileUnauthorized = !isWildcard && !validAllowed.includes(config.id);

  // Se o perfil atual não pertence ao aluno, alterna em memória para o defaultProfile SEM recarregar a página!
  if (activeProfileUnauthorized && saved.defaultProfile && existingProfiles[saved.defaultProfile]) {
    activateProfileInPlace(saved.defaultProfile, existingProfiles);
  }

  state.firebaseStatus = 'signed_in';
  applySessionInMemory(saved, existingProfiles);
  modals?.refreshFirebaseAuthModal();

  // Mostra feedback suave durante a carga inicial pós-OAuth para evitar flash de esqueletos vazios
  const wasLocked = state.authGateState !== 'unlocked';
  if (wasLocked) {
    state.authGateState = 'checking';
    const checkTitle = document.querySelector('#auth-gate-checking .auth-gate-checking-title');
    if (checkTitle) {
      checkTitle.textContent = 'Acesso liberado! Carregando seu painel e cronograma…';
    }
    syncAuthGateUI();
  }

  // Carrega dados do curso e cronograma antes de revelar o painel (com teto de 1.8s para manter agilidade)
  const initialLoads = [];
  if (state.dataLoadedProfileId !== config.id) {
    state.dataLoadedProfileId = config.id;
    initialLoads.push(loadData({ silent: false, bypassGateCheck: true }).catch(() => {}));
  }
  initialLoads.push(hydrateCloudProfileState(user.uid, config.id).catch(() => {}));
  initialLoads.push(hydrateStudentSchedule(user.uid, config.id).catch(() => {}));

  if (wasLocked && initialLoads.length > 0) {
    await Promise.race([
      Promise.allSettled(initialLoads),
      new Promise((resolve) => setTimeout(resolve, 1800))
    ]);
  }

  state.authGateState = 'unlocked';
  syncAuthGateUI();
  if (state.analytics) {
    renderActiveView();
  }

  if (interactive) {
    toast(
      permResult.claimedFromInvite
        ? `Convite ativado! Bem-vindo(a), ${saved.studentName || saved.email}.`
        : `Bem-vindo(a), ${saved.studentName || saved.email}!`,
      'success'
    );
  }
  return { ok: true, session: saved };
}

async function resolveAndApplyFirebasePermission(user, { interactive = false } = {}) {
  if (!user) {
    return applyFirebasePermissionSession(null, null, { interactive });
  }
  if (firebasePermInFlight) {
    return firebasePermInFlight;
  }

  firebasePermInFlight = (async () => {
    try {
      const permResult = await fetchOrClaimStudentPermission(user);
      return await applyFirebasePermissionSession(user, permResult, { interactive });
    } catch (err) {
      const detail = formatFirebaseErrorDetail(err);
      state.firebaseError = detail;
      state.firebaseStatus = 'error';
      state.authGateState = 'pending';
      resetLoadedDashboardState();
      syncAuthGateUI();
      updateAuthHeaderButton();
      modals?.refreshFirebaseAuthModal();
      console.warn('[Firebase] Erro ao consultar permissões no Firestore:', err);
      if (interactive) {
        toast(detail.full, 'danger');
      }
      return { ok: false, error: detail.full, errorDetail: detail };
    } finally {
      firebasePermInFlight = null;
    }
  })();

  return firebasePermInFlight;
}

let firebaseObserverStarted = false;
async function startFirebaseAuthObserver() {
  if (firebaseObserverStarted) return;
  firebaseObserverStarted = true;
  state.authGateState = 'checking';
  syncAuthGateUI();

  try {
    // Processa retorno de signInWithRedirect no mobile (se houver)
    await consumeGoogleRedirectResult().catch((err) => {
      const detail = formatFirebaseErrorDetail(err);
      state.firebaseError = detail;
      console.warn('[Firebase] Erro no retorno do redirect Google:', err);
    });

    await observeFirebaseAuth(async (user) => {
      if (!user) {
        const hadFirebaseSession = window.ESTUDO_STUDENT_SESSION?.authProvider === 'firebase';
        state.firebaseUser = null;
        state.firebasePermission = null;
        state.firebaseBindingsError = null;
        state.firebaseStatus = 'signed_out';
        state.authGateState = 'signed_out';
        resetLoadedDashboardState();
        if (hadFirebaseSession) {
          clearStudentSession();
          applySessionInMemory(null);
        } else {
          updateAuthHeaderButton();
        }
        syncAuthGateUI();
        modals?.refreshFirebaseAuthModal();
        return;
      }

      state.firebaseUser = user;
      updateAuthHeaderButton();
      await resolveAndApplyFirebasePermission(user, { interactive: false });
    });
  } catch (err) {
    const detail = formatFirebaseErrorDetail(err);
    state.firebaseError = detail;
    state.firebaseStatus = 'error';
    state.authGateState = 'signed_out';
    syncAuthGateUI();
    updateAuthHeaderButton();
    modals?.refreshFirebaseAuthModal();
    console.warn('[Firebase] Erro na inicialização da autenticação:', err);
  }
}

function recomputeAndRender(focusOptions = null) {
  state.studentName = resolveActiveStudentName(config, state.inicio);
  const normalizedGoal = normalizeStudyGoal(config.studyGoal);
  config.studyGoal = normalizedGoal;
  if (normalizedGoal.structureMode === 'enxuto' && state.filters.bloco) {
    state.filters = { ...state.filters, bloco: '' };
  }

  const withSyllabus = applyPendingSyllabusOpsToRegistro(state.baseRegistro, state.pendingSyllabusOps);
  const mergedRegistro = applyPendingToRegistro(withSyllabus, state.pendingOps);
  const rawSheetWeeks = applyPendingToPlano(state.baseWeeks, state.pendingOps);
  const sheetWeeks = sanitizePlanWeeksForProfile(rawSheetWeeks, mergedRegistro, config);
  state.analytics = computeAnalytics(mergedRegistro, state.controle, sheetWeeks, config);
  state.goal = computeStudyGoal(
    state.analytics,
    config.studyGoal,
    state.controle?.semFiltroMap,
    new Date(),
    {
      priorityMeta: state.priorityMeta,
      sortMode: state.sortMode,
      newStudyFocus: state.newStudyFocus
    }
  );
  state.weeks = extendPlanWeeksToGoal(sheetWeeks, state.goal, state.extendedPlanSessions);
  state.analytics.planSummary = computePlanSummary(state.weeks);
  state.hoursSummary = computeHoursLogSummary(state.hoursLog, state.goal);

  if (state.selectedWeekNum && !state.weeks.some((w) => w.weekNum === state.selectedWeekNum)) {
    state.selectedWeekNum = state.weeks.length > 0 ? state.weeks[state.weeks.length - 1].weekNum : null;
  }

  if (state.expandedGoalWeeks.size === 0 && state.goal.weeklySchedule.length > 0) {
    const current = state.goal.weeklySchedule.find((w) => w.isCurrent) || state.goal.weeklySchedule[0];
    if (current) state.expandedGoalWeeks.add(current.weekNum);
  }

  updateHeaderIndicators();
  renderActiveView();
  modals?.refreshSyllabusModal();
  pomodoro?.refreshSubjects();

  if (focusOptions?.preserveFocus) {
    const el = document.getElementById(focusOptions.preserveFocus);
    if (el) {
      el.focus();
      if (typeof focusOptions.cursorPos === 'number' && el.setSelectionRange) {
        el.setSelectionRange(focusOptions.cursorPos, focusOptions.cursorPos);
      }
    }
  }
}

function updateHeaderIndicators() {
  const pendingCount = Object.keys(state.pendingOps || {}).length;
  const pill = document.getElementById('sync-status-pill');
  const label = document.getElementById('sync-status-label');
  const moreStatus = document.getElementById('header-more-status');
  const btnSync = document.getElementById('btn-sync-pending');
  const pendingLabel = document.getElementById('pending-count-label');

  pill.classList.remove('is-live', 'is-pending', 'is-error');

  const isAdmin = isCurrentUserAdmin();
  const canRemoteWrite = canUseSheetsRemote();
  if (!isAdmin) {
    pill.classList.add('is-live');
    label.textContent = 'Nuvem sincronizada (Firestore)';
    btnSync.classList.add('hidden');
  } else if (pendingCount > 0) {
    pill.classList.add('is-pending');
    label.textContent = `${pendingCount} pendente${pendingCount === 1 ? '' : 's'} local`;
    btnSync.classList.remove('hidden');
    pendingLabel.textContent = `Sincronizar (${pendingCount})`;
  } else if (canRemoteWrite) {
    pill.classList.add('is-live');
    label.textContent = 'Planilha conectada (leitura + escrita)';
    btnSync.classList.add('hidden');
  } else {
    pill.classList.add('is-live');
    label.textContent = 'Planilha ao vivo (leitura)';
    btnSync.classList.add('hidden');
  }
  if (moreStatus) {
    moreStatus.textContent = label.textContent;
  }

  if (state.analytics) {
    document.getElementById('nav-count-questoes').textContent = state.analytics.kpis.blocosTotal;
    document.getElementById('nav-count-revisao').textContent = state.analytics.review.queue.length;
    document.getElementById('nav-count-plano').textContent = `${state.weeks.length} sem.`;
    const tabBlocos = document.getElementById('tab-btn-blocos');
    if (tabBlocos) {
      tabBlocos.textContent =
        state.analytics.structureMode === 'enxuto' ? 'Controle Consolidado' : 'Controle por Bloco';
    }
  }
  if (state.goal) {
    const metaCount = document.getElementById('nav-count-meta');
    if (metaCount) metaCount.textContent = `${state.goal.goal.targetWeeks} sem.`;
  }

  const footerStudent = document.getElementById('footer-student');
  if (footerStudent) {
    const studentPrefix = config.id === 'trt-rs' ? 'Mentorando' : 'Estudante';
    footerStudent.textContent = state.studentName ? `${studentPrefix}: ${state.studentName}` : `${studentPrefix}: —`;
  }
  if (state.fetchedAt) {
    const dt = new Date(state.fetchedAt);
    document.getElementById('footer-updated').textContent = `Última leitura: ${dt.toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    })}`;
  }
}

function renderActiveView() {
  if (!state.analytics) return;

  for (const v of VALID_TABS) {
    const el = document.getElementById(`view-${v}`);
    const btn = document.getElementById(`tab-btn-${v}`);
    if (!el || !btn) continue;
    const isActive = state.activeTab === v;
    el.classList.toggle('hidden', !isActive);
    btn.classList.toggle('is-active', isActive);
    btn.setAttribute('aria-selected', String(isActive));
  }

  const targetEl = document.getElementById(`view-${state.activeTab}`);
  if (state.activeTab === 'dashboard') renderDashboard(targetEl, state, actions);
  else if (state.activeTab === 'meta') renderMetaView(targetEl, state, actions);
  else if (state.activeTab === 'questoes') renderQuestoes(targetEl, state, actions);
  else if (state.activeTab === 'revisao') renderRevisao(targetEl, state, actions);
  else if (state.activeTab === 'blocos') renderBlocos(targetEl, state, actions);
  else if (state.activeTab === 'plano') renderPlano(targetEl, state, actions);
  pomodoro?.syncUI();
}

async function loadData({ silent = false, bypassGateCheck = false } = {}) {
  // Bloqueio estrito de dados: nunca busca dados do curso sem autenticação e permissão ativa confirmadas
  const hasVerifiedActiveSession =
    bypassGateCheck && state.firebaseStatus === 'signed_in' && Boolean(state.firebasePermission?.active);
  if (state.authGateState !== 'unlocked' && !hasVerifiedActiveSession) {
    return;
  }

  const loadingEl = document.getElementById('loading-state');
  const errorEl = document.getElementById('error-state');

  const mode = config.mode || 'cycles_matrix';
  if (mode !== 'cycles_matrix') {
    loadingEl.classList.add('hidden');
    errorEl.classList.remove('hidden');
    document.getElementById('error-message').textContent =
      `O modo "${mode}" configurado para o perfil "${config.id}" ainda não é suportado. Atualmente apenas o modo "cycles_matrix" está implementado.`;
    document.getElementById('btn-retry-load').classList.add('hidden');
    const pill = document.getElementById('sync-status-pill');
    pill.classList.add('is-error');
    document.getElementById('sync-status-label').textContent = `Modo "${mode}" não suportado`;
    return;
  }

  document.getElementById('btn-retry-load').classList.remove('hidden');

  if (!silent) {
    loadingEl.classList.remove('hidden');
    errorEl.classList.add('hidden');
    document.querySelectorAll('.tab-view').forEach((v) => v.classList.add('hidden'));
  }

  const isAdmin = isCurrentUserAdmin();

  try {
    const res = await fetchAllSheetTabs(config, {
      allowDirectFallback: isAdmin,
      hideSpreadsheetIdForBuiltin: !isAdmin
    });
    state.rawTabs = res.tabs;
    state.fetchedAt = res.fetchedAt;
    state.writeConfiguredServer = isAdmin ? res.writeConfiguredServer : false;
    state.writeModeServer = isAdmin ? res.writeModeServer : 'firestore';

    state.inicio = parseInicio(res.tabs.inicio || '');
    state.baseRegistro = parseRegistro(res.tabs.registro || '', config);
    state.controle = parseControlePorBloco(res.tabs.controle || '');
    state.baseWeeks = parsePlanoDeEstudos(res.tabs, config.sheets);

    loadingEl.classList.add('hidden');
    errorEl.classList.add('hidden');
    recomputeAndRender();
    if (isAdmin) {
      loadRemoteHoursLog();
      loadRemotePdfChecklist();
      loadRemoteSyllabusMeta();
    }

    if (silent) {
      toast(isAdmin ? 'Dados atualizados da planilha!' : 'Dados do curso atualizados!', 'success');
    }
  } catch (err) {
    if (isAdmin && err && typeof err.writeConfiguredServer === 'boolean') {
      state.writeConfiguredServer = err.writeConfiguredServer;
      state.writeModeServer = err.writeModeServer || state.writeModeServer;
    }
    loadingEl.classList.add('hidden');
    errorEl.classList.remove('hidden');
    document.getElementById('error-message').textContent =
      err instanceof Error ? err.message : 'Erro desconhecido ao carregar os dados do curso.';
    const pill = document.getElementById('sync-status-pill');
    pill.classList.add('is-error');
    document.getElementById('sync-status-label').textContent = 'Erro de conexão';
  }
}

async function loadRemoteHoursLog() {
  if (!canUseSheetsRemote()) return;
  try {
    const remoteEntries = await fetchRemoteHoursLog(config, state.settings);
    const merged = mergeHoursLogEntries(remoteEntries, state.hoursLog);
    state.hoursLog = saveHoursLogLocal(merged, config.id);
    state.hoursRemoteSynced = true;
    state.hoursSummary = computeHoursLogSummary(state.hoursLog, state.goal);
    if (state.activeTab === 'meta') {
      renderActiveView();
    }
  } catch {
    // Mantém silenciosamente o espelho local
  }
}

async function loadRemotePdfChecklist() {
  if (!canUseSheetsRemote()) return;
  try {
    const remoteEntries = await fetchRemotePdfChecklist(config, state.settings);
    const merged = mergePdfChecklistMaps(remoteEntries, state.pdfChecklist);
    state.pdfChecklist = savePdfChecklistLocal(merged, config.id);
    state.pdfRemoteSynced = true;
    if (['dashboard', 'meta', 'questoes', 'plano'].includes(state.activeTab)) {
      renderActiveView();
    }
  } catch {
    // Mantém silenciosamente o espelho local
  }
}

async function loadRemoteSyllabusMeta() {
  if (!canUseSheetsRemote()) return;
  try {
    const remoteEntries = await fetchRemoteSyllabusMeta(config, state.settings);
    const merged = mergePriorityMetaMaps(remoteEntries, state.priorityMeta);
    state.priorityMeta = merged;
    savePriorityMetaLocal(merged, config.id);
    state.priorityRemoteSynced = true;
    recomputeAndRender();
  } catch {
    // Mantém silenciosamente o espelho local
  }
}

const actions = {
  toast,

  switchTab(tab) {
    if (!VALID_TABS.includes(tab)) return;
    closeAllOverlays();
    state.activeTab = tab;
    window.location.hash = tab;
    renderActiveView();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  },

  jumpToSubject(sigla) {
    state.filters = { ...state.filters, sigla, search: '', bloco: '', cycle: '', status: 'all' };
    state.collapsedSubjects.delete(sigla);
    actions.switchTab('questoes');
  },

  updateFilters(partial, focusOptions = null) {
    state.filters = { ...state.filters, ...partial };
    recomputeAndRender(focusOptions);
  },

  toggleSubjectCollapse(sigla) {
    if (state.collapsedSubjects.has(sigla)) state.collapsedSubjects.delete(sigla);
    else state.collapsedSubjects.add(sigla);
    renderActiveView();
  },

  setReviewSubTab(subTab) {
    state.reviewSubTab = subTab;
    renderActiveView();
  },

  selectWeek(weekNum) {
    state.selectedWeekNum = weekNum;
    renderActiveView();
  },

  openCycleModal(opts) {
    modals.openCycleModal(opts);
  },

  openPlanModal(ctx) {
    modals.openPlanModal(ctx);
  },

  openGoalModal() {
    modals.openGoalModal();
  },

  openHoursModal(prefill = {}) {
    modals.openHoursModal(prefill);
  },

  openPomodoroModal() {
    pomodoro?.openPomodoroModal();
  },

  _hoursSyncTimer: null,
  _hoursSyncInFlight: null,

  async flushHoursFirestoreSync({ silentSuccess = false } = {}) {
    const uid = state.firebaseUser?.uid || '';
    if (!uid) return false;
    if (actions._hoursSyncInFlight) {
      return actions._hoursSyncInFlight;
    }

    state.hoursSyncStatus = 'saving';
    state.hoursSyncError = '';
    renderActiveView();

    const run = (async () => {
      try {
        const res = await saveStudentHoursLog(
          uid,
          config.id,
          state.hoursLog,
          state.firebaseUser,
          state.editalAttendedKeys
        );
        state.hoursLog = saveHoursLogLocal(res.hoursLog, config.id);
        state.editalAttendedKeys = res.editalAttendedKeys || state.editalAttendedKeys;
        state.hoursDirtyLocal = false;
        state.hoursSyncStatus = 'synced';
        state.hoursSyncError = '';
        recomputeAndRender();
        if (!silentSuccess) {
          toast('Horas sincronizadas — ✓ Salvo no Firestore!', 'success');
        }
        return true;
      } catch (err) {
        const code = err?.code || 'firestore-error';
        const msg = err?.message || String(err || 'Erro desconhecido ao salvar horas');
        state.hoursDirtyLocal = true;
        state.hoursSyncStatus = 'error';
        state.hoursSyncError = `${code}: ${msg}`;
        renderActiveView();
        toast(`Erro ao salvar horas no Firestore (${code}): ${msg}`, 'danger');
        return false;
      } finally {
        actions._hoursSyncInFlight = null;
      }
    })();

    actions._hoursSyncInFlight = run;
    return run;
  },

  scheduleHoursFirestoreSync({ immediate = false, silentSuccess = false } = {}) {
    state.hoursDirtyLocal = true;
    state.hoursSyncStatus = 'saving';
    state.hoursSyncError = '';
    if (actions._hoursSyncTimer) {
      clearTimeout(actions._hoursSyncTimer);
      actions._hoursSyncTimer = null;
    }
    if (immediate) {
      return actions.flushHoursFirestoreSync({ silentSuccess });
    }
    return new Promise((resolve) => {
      actions._hoursSyncTimer = setTimeout(async () => {
        actions._hoursSyncTimer = null;
        resolve(await actions.flushHoursFirestoreSync({ silentSuccess }));
      }, 300);
    });
  },

  async saveHoursEntry(draft) {
    const isAdmin = isCurrentUserAdmin();
    const canRemote = canUseSheetsRemote();
    const entry = normalizeHoursLogEntry({
      ...draft,
      criadoEm: new Date().toISOString(),
      pendingSync: true
    });
    if (draft.marksEditalTopic) {
      entry.marksEditalTopic = true;
      entry.editalTopicKey = String(
        draft.editalTopicKey || `${entry.materia.toLowerCase()}::${entry.conteudo.toLowerCase()}`
      ).trim();
      if (entry.editalTopicKey && !state.editalAttendedKeys.includes(entry.editalTopicKey)) {
        state.editalAttendedKeys = [...state.editalAttendedKeys, entry.editalTopicKey];
      }
    }

    // Aplica imediatamente no espelho local e recalcula totais (diários, semanais e Prévia)
    state.hoursLog = saveHoursLogLocal([entry, ...state.hoursLog], config.id);
    state.hoursDirtyLocal = true;
    recomputeAndRender();

    // Fonte única de verdade no Firestore: student_schedules/{uid} (com erro explícito code/message)
    const savedFirestore = await actions.scheduleHoursFirestoreSync({
      immediate: true,
      silentSuccess: isAdmin && canRemote
    });

    if (!isAdmin) {
      if (savedFirestore) {
        toast(
          `${entry.minutos} min (${entry.horas.toFixed(2).replace('.', ',')}h) salvos — ✓ Salvo no Firestore!${entry.marksEditalTopic ? ' (tópico do edital marcado)' : ''}`,
          'success'
        );
      }
      return savedFirestore;
    }

    if (!canRemote) {
      return savedFirestore;
    }

    try {
      const res = await postRemoteHoursLog(entry, config, state.settings);
      const remainingLocal = state.hoursLog.filter((e) => e.criadoEm !== entry.criadoEm);
      const merged = Array.isArray(res.entries)
        ? mergeHoursLogEntries(res.entries, remainingLocal)
        : [normalizeHoursLogEntry({ ...(res.entry || entry), pendingSync: false }), ...remainingLocal];
      state.hoursLog = saveHoursLogLocal(merged, config.id);
      state.hoursRemoteSynced = true;
      recomputeAndRender();
      toast(
        `${entry.minutos} min (${entry.horas.toFixed(2).replace('.', ',')}h) gravados no Firestore e na aba "Log de Horas"!`,
        'success'
      );
      return true;
    } catch (err) {
      toast(
        `Salvo no Firestore (aviso planilha: ${err instanceof Error ? err.message : 'erro ao sincronizar com a planilha'})`,
        'warning'
      );
      return savedFirestore;
    }
  },

  async deleteHoursEntry(criadoEm) {
    const target = state.hoursLog.find((e) => e.criadoEm === criadoEm);
    if (!target) return;

    state.hoursLog = saveHoursLogLocal(
      state.hoursLog.filter((e) => e.criadoEm !== criadoEm),
      config.id
    );
    state.hoursDirtyLocal = true;
    recomputeAndRender();

    const savedFirestore = await actions.scheduleHoursFirestoreSync({
      immediate: true,
      silentSuccess: true
    });

    const canRemote = canUseSheetsRemote();
    if (!isCurrentUserAdmin() || target.pendingSync || !canRemote) {
      if (savedFirestore) {
        toast('Lançamento de horas removido — ✓ Salvo no Firestore.', 'success');
      }
      return;
    }

    try {
      const res = await deleteRemoteHoursLog(target, config, state.settings);
      if (Array.isArray(res.entries)) {
        state.hoursLog = saveHoursLogLocal(mergeHoursLogEntries(res.entries, state.hoursLog), config.id);
        recomputeAndRender();
      }
      toast('Lançamento excluído do Firestore e da aba "Log de Horas"!', 'success');
    } catch (err) {
      toast(
        `Removido no Firestore (aviso planilha: ${err instanceof Error ? err.message : 'erro'})`,
        'warning'
      );
    }
  },

  async syncPendingHours() {
    const savedFirestore = await actions.flushHoursFirestoreSync({ silentSuccess: false });
    if (!isCurrentUserAdmin()) return savedFirestore;

    const pending = state.hoursLog.filter((e) => e.pendingSync);
    if (pending.length === 0) return savedFirestore;

    const canRemote = canUseSheetsRemote();
    if (!canRemote) {
      return savedFirestore;
    }

    let synced = 0;
    let lastRemoteEntries = null;
    const syncedIds = new Set();

    for (const item of pending) {
      try {
        const res = await postRemoteHoursLog(item, config, state.settings);
        synced += 1;
        syncedIds.add(item.criadoEm);
        if (Array.isArray(res.entries)) lastRemoteEntries = res.entries;
      } catch (err) {
        toast(
          `Erro ao sincronizar horas (${synced}/${pending.length}): ${err instanceof Error ? err.message : 'falha'}`,
          'danger'
        );
        break;
      }
    }

    if (synced > 0) {
      const remaining = state.hoursLog.filter((e) => !syncedIds.has(e.criadoEm));
      const next = lastRemoteEntries
        ? mergeHoursLogEntries(lastRemoteEntries, remaining)
        : state.hoursLog.map((e) => (syncedIds.has(e.criadoEm) ? { ...e, pendingSync: false } : e));
      state.hoursLog = saveHoursLogLocal(next, config.id);
      state.hoursRemoteSynced = true;
      recomputeAndRender();
      toast(`${synced} lançamento(s) de horas sincronizado(s) com "Log de Horas"!`, 'success');
    }
  },

  openSyllabusModal(defaultTab = 'visual') {
    modals.openSyllabusModal(defaultTab);
  },

  async _runSyllabusMutation(action, payload, label, successFallback) {
    const activeStructureMode = normalizeStudyGoal(config.studyGoal).structureMode;
    const enrichedPayload = {
      structureMode: activeStructureMode,
      ...(payload || {})
    };
    const canRemote = canUseSheetsRemote();
    if (!canRemote) {
      state.pendingSyllabusOps = enqueuePendingSyllabusOp({ action, payload: enrichedPayload, label }, config.id);
      recomputeAndRender();
      toast(
        isCurrentUserAdmin()
          ? 'Alteração salva localmente! Conecte o Apps Script para sincronizar com a planilha.'
          : 'Alteração aplicada no seu painel!',
        isCurrentUserAdmin() ? 'warning' : 'success'
      );
      return { ok: true, syncedRemote: false };
    }

    try {
      const res = await callSyllabusAction(action, enrichedPayload, config, state.settings);
      if (res && res.ok === false && res.code === 'HAS_HISTORY') {
        toast(res.error || 'Este item possui histórico de questões.', 'warning');
        return res;
      }
      await loadData({ silent: false }).catch(() => {});
      modals?.refreshSyllabusModal();
      toast(res.message || successFallback, 'success');
      return { ...res, ok: true, syncedRemote: true };
    } catch (err) {
      if (err && err.isAppError) {
        if (action === 'deleteSyllabusItem' && isSyllabusNotFoundError(err)) {
          await loadData({ silent: true }).catch(() => {});
          modals?.refreshSyllabusModal();
          toast('Este item já não existia na planilha — lista atualizada.', 'info');
          return { ok: true, syncedRemote: true, alreadyRemoved: true };
        }
        toast(
          err instanceof Error ? err.message : 'A planilha recusou esta alteração do edital.',
          'danger'
        );
        return { ok: false, syncedRemote: false, error: err instanceof Error ? err.message : String(err) };
      }
      state.pendingSyllabusOps = enqueuePendingSyllabusOp({ action, payload, label }, config.id);
      recomputeAndRender();
      toast(
        `Salvo localmente (fallback offline): ${err instanceof Error ? err.message : 'erro de rede'}`,
        'warning'
      );
      return { ok: true, syncedRemote: false };
    }
  },

  async addSyllabusItems(items, blocksMode = 'abc', extraMetaEntries = []) {
    const derivedMeta = [...(extraMetaEntries || [])];
    for (const it of items || []) {
      if (it.priority || it.origin) {
        derivedMeta.push({
          type: 'topic',
          sigla: it.sigla || '',
          materia: it.materia || '',
          topico: it.topico || '',
          priority: it.priority || 'media',
          weight: it.weight,
          origin: it.origin || ''
        });
      }
    }
    if (derivedMeta.length > 0) {
      state.priorityMeta = upsertLocalPriorityEntries(state.priorityMeta, derivedMeta);
      savePriorityMetaLocal(state.priorityMeta, config.id);
    }
    return actions._runSyllabusMutation(
      'addSyllabusItems',
      { items, blocksMode, metaEntries: derivedMeta },
      `Adicionar ${items.length} tópico(s)`,
      'Itens adicionados ao edital!'
    );
  },

  async renameSyllabusItem(payload) {
    return actions._runSyllabusMutation(
      'renameSyllabusItem',
      payload,
      `Renomear ${payload.targetType}`,
      'Item renomeado na planilha!'
    );
  },

  async deleteSyllabusItem(payload) {
    return actions._runSyllabusMutation(
      'deleteSyllabusItem',
      payload,
      `Remover ${payload.targetType}`,
      'Item removido da estrutura!'
    );
  },

  async syncSyllabusBatch(syllabusText, blocksMode = 'abc', extraMetaEntries = []) {
    const rawItems = state.analytics?.rawEnrichedItems || state.baseRegistro || [];
    const diff = computeSyllabusDiff(syllabusText, rawItems, blocksMode);
    const allMeta = [...(diff.metaEntries || []), ...(extraMetaEntries || [])];
    if (allMeta.length > 0) {
      state.priorityMeta = upsertLocalPriorityEntries(state.priorityMeta, allMeta);
      savePriorityMetaLocal(state.priorityMeta, config.id);
    }
    return actions._runSyllabusMutation(
      'syncSyllabus',
      { syllabusText, blocksMode, metaEntries: allMeta },
      'Sincronizar edital em lote',
      'Edital sincronizado com a planilha!'
    );
  },

  async syncPendingSyllabusOps() {
    const ops = [...(state.pendingSyllabusOps || [])];
    if (ops.length === 0) return;

    const canRemote = canUseSheetsRemote();
    if (!canRemote) {
      if (isCurrentUserAdmin()) {
        modals.openSettingsModal();
        toast('Configure o Apps Script em "⚙ Sincronização" para enviar as alterações do edital.', 'warning');
      }
      return;
    }

    let synced = 0;
    let reconciled = 0;
    for (const op of ops) {
      try {
        const res = await callSyllabusAction(op.action, op.payload, config, state.settings);
        if (res && res.ok === false && res.code === 'HAS_HISTORY') {
          toast(res.error || 'Operação pendente bloqueada por histórico.', 'warning');
          break;
        }
        state.pendingSyllabusOps = removePendingSyllabusOp(op.id, config.id);
        synced += 1;
      } catch (err) {
        if (
          (op.action === 'deleteSyllabusItem' || op.action === 'renameSyllabusItem') &&
          isSyllabusNotFoundError(err)
        ) {
          // Item já removido/alterado na planilha: reconcilia e segue para as demais pendências
          state.pendingSyllabusOps = removePendingSyllabusOp(op.id, config.id);
          reconciled += 1;
          continue;
        }
        toast(
          `Erro ao sincronizar edital (${synced}/${ops.length}): ${err instanceof Error ? err.message : 'falha'}`,
          'danger'
        );
        break;
      }
    }

    if (synced > 0 || reconciled > 0) {
      await loadData({ silent: false }).catch(() => {});
      recomputeAndRender();
      modals?.refreshSyllabusModal();
      if (synced > 0 && reconciled > 0) {
        toast(
          `${synced} alteração(ões) sincronizada(s) e ${reconciled} pendência(s) obsoleta(s) limpa(s)!`,
          'success'
        );
      } else if (synced > 0) {
        toast(`${synced} alteração(ões) do edital sincronizada(s) com a planilha!`, 'success');
      } else {
        toast(
          `${reconciled} pendência(s) obsoleta(s) limpa(s) — o edital já está em sincronia com a planilha.`,
          'info'
        );
      }
    }
  },

  discardPendingSyllabusOps() {
    const count = (state.pendingSyllabusOps || []).length;
    if (count === 0) return;
    state.pendingSyllabusOps = clearPendingSyllabusOps(config.id);
    recomputeAndRender();
    modals?.refreshSyllabusModal();
    toast(
      `${count} alteração(ões) local(is) do edital descartada(s).`,
      'info'
    );
  },

  openCreatePlanModal() {
    const isAdmin = isCurrentUserAdmin();
    const isActiveUser =
      Boolean(state.firebaseUser?.uid) && state.firebasePermission?.active !== false;
    if (!isAdmin && !isActiveUser) {
      toast('Entre com uma conta ativa para criar seu cronograma.', 'warning');
      return;
    }
    modals.openCreatePlanModal();
  },

  openSettingsModal() {
    modals.openSettingsModal();
  },

  updateEmailDraft(partial) {
    state.emailPrefs = saveEmailPrefs(partial, config.id);
    renderActiveView();
  },

  async _getAdminEmailAuth() {
    const user = state.firebaseUser;
    let idToken = '';
    if (user && typeof user.getIdToken === 'function') {
      try {
        idToken = await user.getIdToken();
      } catch {
        idToken = '';
      }
    }
    return {
      idToken,
      adminEmail: String(user?.email || '').trim().toLowerCase(),
      adminUid: String(user?.uid || '').trim()
    };
  },

  async applyEmailSchedule(draft) {
    if (!isCurrentUserAdmin()) return;
    state.emailPrefs = saveEmailPrefs({ ...draft, syncedRemote: false }, config.id);
    renderActiveView();

    const canRemote = canUseSheetsRemote();
    if (!canRemote) {
      toast('Preferências salvas localmente. Conecte o Apps Script em "⚙ Sincronização" para ativar o agendamento.', 'warning');
      return;
    }

    try {
      const adminAuth = await actions._getAdminEmailAuth();
      const payload = {
        ...state.emailPrefs,
        targetWeeks: config.studyGoal?.targetWeeks || 16,
        startDate: config.studyGoal?.startDate || '2026-12-28',
        appUrl: `${window.location.origin}/?perfil=${encodeURIComponent(config.id)}#meta`,
        spreadsheetId: config.spreadsheetId
      };
      const res = await configureRemoteEmail(payload, config, state.settings, adminAuth);
      state.emailPrefs = saveEmailPrefs({ ...state.emailPrefs, syncedRemote: true }, config.id);
      renderActiveView();
      toast(res.message || 'Disparo automático de e-mails atualizado no Apps Script!', 'success');
    } catch (err) {
      const codePrefix = err?.code ? `[${err.code}] ` : '';
      const hint =
        err?.code === 'AUTH_REQUIRED'
          ? ' — A implantação do Apps Script ainda está na versão antiga. Copie o novo Code.gs em "⚙ Sincronização", cole no Apps Script e publique uma Nova versão (Implantar → Gerenciar implantações).'
          : '';
      toast(`${codePrefix}${err instanceof Error ? err.message : 'Erro ao atualizar agendamento no Apps Script.'}${hint}`, 'danger');
    }
  },

  async sendEmailNow(draft) {
    if (!isCurrentUserAdmin()) return;
    state.emailPrefs = saveEmailPrefs(draft, config.id);
    const canRemote = canUseSheetsRemote();
    if (!canRemote) {
      modals.openSettingsModal();
      toast('Conecte o Apps Script em "⚙ Sincronização" para enviar relatórios por e-mail.', 'warning');
      return;
    }

    try {
      const adminAuth = await actions._getAdminEmailAuth();
      const payload = {
        ...state.emailPrefs,
        targetWeeks: config.studyGoal?.targetWeeks || 16,
        startDate: config.studyGoal?.startDate || '2026-12-28',
        appUrl: `${window.location.origin}/?perfil=${encodeURIComponent(config.id)}#dashboard`,
        spreadsheetId: config.spreadsheetId
      };
      const res = await sendEmailReportNow(payload, config, state.settings, adminAuth);
      toast(res.message || `Relatório enviado para ${res.sentTo || 'seu e-mail'}!`, 'success');
    } catch (err) {
      const codePrefix = err?.code ? `[${err.code}] ` : '';
      const hint =
        err?.code === 'AUTH_REQUIRED'
          ? ' — A implantação do Apps Script ainda está na versão antiga. Copie o novo Code.gs em "⚙ Sincronização", cole no Apps Script e publique uma Nova versão (Implantar → Gerenciar implantações).'
          : '';
      toast(`${codePrefix}${err instanceof Error ? err.message : 'Erro ao enviar e-mail de teste.'}${hint}`, 'danger');
    }
  },

  async createNewStudySheet(spec) {
    if (!isCurrentUserAdmin()) {
      toast('Criação de planilhas externas é restrita ao administrador autorizado.', 'warning');
      return null;
    }
    const canRemote = canUseSheetsRemote();
    if (!canRemote) {
      toast('Conecte a URL do Apps Script (v2) em "⚙ Sincronização" para criar a planilha no Google Sheets.', 'warning');
      return null;
    }

    try {
      const res = await createRemoteSpreadsheet(spec, config, state.settings);
      const profileSheets = res.sheets && res.sheets.registro ? res.sheets : config.sheets;
      const rawProfile = {
        id: spec.profileId,
        studentName: spec.studentName,
        appTitle: `Painel de Estudo — ${spec.examTitle}`,
        appSubtitle: `${spec.studentName} · Controle de Questões por Ciclo`,
        spreadsheetId: res.spreadsheetId,
        sheetName: profileSheets?.registro?.name || config.sheetName || 'Registro de Questões',
        mode: 'cycles_matrix',
        sheets: profileSheets,
        studyGoal: spec.studyGoal,
        appsScriptUrl: state.settings.appsScriptUrl || ''
      };

      const validated = validateProfile(rawProfile);
      if (!validated.ok) {
        toast(`Planilha criada (${res.spreadsheetId}), mas houve erro ao registrar perfil: ${validated.error}`, 'warning');
        return res;
      }

      saveCustomProfile(validated.profile);
      saveStudyGoal(spec.studyGoal, validated.profile.id);
      if (state.settings.appsScriptUrl || state.settings.secret) {
        saveSettings(
          { appsScriptUrl: state.settings.appsScriptUrl, secret: state.settings.secret },
          validated.profile.id
        );
      }

      renderProfileSelector();
      toast(
        res.sharedPublicRead
          ? `Planilha "${res.spreadsheetTitle}" criada no Google Sheets! Abrindo novo perfil…`
          : `Planilha criada! Compartilhe com link de visualização no Google Drive para leitura ao vivo.`,
        'success'
      );

      setTimeout(() => actions.switchProfile(validated.profile.id), 1200);
      return res;
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Falha ao criar nova planilha no Google Sheets.', 'danger');
      return null;
    }
  },

  _refreshGoalLinkedViews() {
    if (!state.analytics) return;
    if (state.activeTab !== 'dashboard') {
      const dashEl = document.getElementById('view-dashboard');
      if (dashEl) renderDashboard(dashEl, state, actions);
    }
    if (state.activeTab !== 'meta') {
      const metaEl = document.getElementById('view-meta');
      if (metaEl) renderMetaView(metaEl, state, actions);
    }
    if (state.activeTab !== 'questoes') {
      const questEl = document.getElementById('view-questoes');
      if (questEl) renderQuestoes(questEl, state, actions);
    }
    if (state.activeTab !== 'revisao') {
      const revEl = document.getElementById('view-revisao');
      if (revEl) renderRevisao(revEl, state, actions);
    }
    if (state.activeTab !== 'blocos') {
      const blkEl = document.getElementById('view-blocos');
      if (blkEl) renderBlocos(blkEl, state, actions);
    }
    if (state.activeTab !== 'plano') {
      const planoEl = document.getElementById('view-plano');
      if (planoEl) renderPlano(planoEl, state, actions);
    }
    modals?.refreshSyllabusModal();
    pomodoro?.syncUI();
  },

  quickSetGoalWeeks(weeks) {
    const nextGoal = normalizeStudyGoal({ ...config.studyGoal, targetWeeks: weeks, autoWeeks: false });
    saveStudyGoal(nextGoal, config.id);
    config.studyGoal = nextGoal;
    pushCloudProfileState({ studyGoal: nextGoal });
    if (state.emailPrefs?.syncedRemote) {
      state.emailPrefs = saveEmailPrefs({ syncedRemote: false }, config.id);
    }
    state.expandedGoalWeeks.clear();
    recomputeAndRender();
    actions._refreshGoalLinkedViews();
    toast(`Meta ajustada para ${nextGoal.targetWeeks} semanas.`, 'success');
  },

  async saveGoal(goalObj, options = {}) {
    const prevGoal = normalizeStudyGoal(config.studyGoal);
    const nextGoal = normalizeStudyGoal(goalObj);
    saveStudyGoal(nextGoal, config.id);
    config.studyGoal = nextGoal;
    pushCloudProfileState({ studyGoal: nextGoal });
    if (state.emailPrefs?.syncedRemote) {
      state.emailPrefs = saveEmailPrefs({ syncedRemote: false }, config.id);
    }
    state.expandedGoalWeeks.clear();
    recomputeAndRender();
    actions._refreshGoalLinkedViews();

    const prevMode = options.previousStructureMode || prevGoal.structureMode;
    const structureChanged = prevMode !== nextGoal.structureMode;
    const blockMinChanged = prevGoal.blockMinutes !== nextGoal.blockMinutes;
    const canRemote = canUseSheetsRemote();

    if (canRemote && (structureChanged || blockMinChanged)) {
      try {
        const res = await postSheetStructure(
          {
            structureMode: nextGoal.structureMode,
            blockMinutes: nextGoal.blockMinutes,
            confirmReduce: Boolean(options.confirmReduce),
            applyToSheet: structureChanged
          },
          config,
          state.settings
        );
        if (res && res.ok === false && res.code === 'CONFIRM_REDUCE') {
          toast(res.error || 'Confirme a redução de blocos para aplicar na planilha.', 'warning');
          return;
        }
        if (structureChanged && (res.clearedEmptyBC > 0 || res.addedBlocks > 0)) {
          await loadData({ silent: false }).catch(() => {});
          actions._refreshGoalLinkedViews();
        }
        toast(
          res.message ||
            `Meta (${nextGoal.targetWeeks} sem. · ${nextGoal.structureMode === 'enxuto' ? 'Enxuto' : 'A/B/C'} · ${nextGoal.blockMinutes} min/bl) sincronizada com a planilha!`,
          'success'
        );
        return;
      } catch (err) {
        toast(
          `Meta de ${nextGoal.targetWeeks} semanas salva localmente (${nextGoal.structureMode === 'enxuto' ? 'Enxuto' : 'A/B/C'} · ${nextGoal.blockMinutes} min/bl). Aviso na planilha: ${err instanceof Error ? err.message : 'atualize o Apps Script para v6'}.`,
          'warning'
        );
        return;
      }
    }

    toast(
      `Meta de ${nextGoal.targetWeeks} semanas salva (${nextGoal.structureMode === 'enxuto' ? 'Enxuto' : 'A/B/C'} · ${nextGoal.blockMinutes} min/bl)! Painel atualizado.`,
      'success'
    );
  },

  async createBlocksLegendSheet() {
    if (!isCurrentUserAdmin()) return null;
    const canRemote = canUseSheetsRemote();
    if (!canRemote) {
      modals.openSettingsModal();
      toast('Conecte a URL do Apps Script (v7) em "⚙ Sincronização" para criar a aba Legenda_Blocos na planilha.', 'warning');
      return null;
    }
    try {
      const res = await postCreateBlocksLegend(config, state.settings);
      toast(res.message || 'Aba "Legenda_Blocos" criada/atualizada na planilha!', 'success');
      return res;
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Erro ao criar aba Legenda_Blocos na planilha (verifique Apps Script v7).',
        'danger'
      );
      return null;
    }
  },

  async checkSheetHealth() {
    if (!isCurrentUserAdmin()) return null;
    const canRemote = canUseSheetsRemote();
    if (canRemote) {
      try {
        const remote = await checkRemoteSheetHealth(config, state.settings);
        toast(
          remote.summary || (remote.healthy ? 'Planilha saudável!' : 'Erros de fórmula encontrados.'),
          remote.healthy ? 'success' : 'warning'
        );
        return { ...remote, source: 'apps_script', canRepair: true };
      } catch (err) {
        // Fallback automático para varredura CSV quando Apps Script ainda está em versão anterior à v7
        const csvReport = scanCsvTabsForErrors(state.rawTabs, config.sheets);
        const note = err instanceof Error ? err.message : 'Apps Script indisponível';
        toast(
          `${csvReport.summary} (Aviso remoto: ${note})`,
          csvReport.healthy ? 'info' : 'warning'
        );
        return { ...csvReport, remoteNotice: note, canRepair: false };
      }
    }

    const csvReport = scanCsvTabsForErrors(state.rawTabs, config.sheets);
    toast(csvReport.summary, csvReport.healthy ? 'success' : 'warning');
    return { ...csvReport, canRepair: false };
  },

  async repairSheetHealth() {
    if (!isCurrentUserAdmin()) return null;
    const canRemote = canUseSheetsRemote();
    if (!canRemote) {
      toast('Conecte o Apps Script (v7) em "⚙ Sincronização" para corrigir fórmulas automaticamente.', 'warning');
      return null;
    }

    try {
      const goal = normalizeStudyGoal(config.studyGoal);
      const examTitle = String(config.appTitle || '')
        .replace(/^Painel de Estudo\s*[—–-]\s*/i, '')
        .trim();
      const res = await repairRemoteSheetHealth(config, state.settings, {
        structureMode: goal.structureMode,
        examTitle,
        studentName: state.studentName || config.studentName || ''
      });
      await loadData({ silent: false }).catch(() => {});
      actions._refreshGoalLinkedViews();
      toast(res.message || 'Fórmulas reparadas e Controle por Bloco ressincronizado!', 'success');
      return { ...res, source: 'apps_script', canRepair: true };
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Erro ao reparar fórmulas (verifique se o Apps Script v7 está implantado).',
        'danger'
      );
      return null;
    }
  },

  resetGoal() {
    const base = resetStudyGoal(config.id);
    config.studyGoal = base;
    state.expandedGoalWeeks.clear();
    recomputeAndRender();
    actions._refreshGoalLinkedViews();
    toast('Meta restaurada para o padrão do perfil.', 'default');
  },

  toggleGoalWeek(weekNum) {
    if (state.expandedGoalWeeks.has(weekNum)) state.expandedGoalWeeks.delete(weekNum);
    else state.expandedGoalWeeks.add(weekNum);
    renderActiveView();
  },

  switchProfile(id) {
    if (config.lockProfile && id !== config.id) {
      toast('Curso exclusivo bloqueado para este aluno.', 'warning');
      renderProfileSelector();
      return;
    }
    if (!window.ESTUDO_PROFILES?.[id]) {
      toast('Perfil não autorizado para o aluno ativo.', 'warning');
      renderProfileSelector();
      return;
    }
    if (id === config.id) return;
    activateProfileInPlace(id, window.ESTUDO_ALL_PROFILES || window.ESTUDO_PROFILES);
    renderProfileSelector();
    if (state.authGateState === 'unlocked') {
      state.dataLoadedProfileId = config.id;
      loadData({ silent: false });
      if (state.firebaseUser?.uid) {
        hydrateCloudProfileState(state.firebaseUser.uid, config.id);
        hydrateStudentSchedule(state.firebaseUser.uid, config.id);
      }
    }
  },

  activateLocalStudentSession({ studentName, allowedProfiles, lockProfile }) {
    const saved = saveStudentSession({
      studentId: allowedProfiles[0],
      studentName: studentName || '',
      studentToken: '',
      allowedProfiles,
      defaultProfile: allowedProfiles[0],
      lockProfile: Boolean(lockProfile)
    });
    if (!saved) {
      toast('Selecione ao menos um curso válido.', 'warning');
      return;
    }
    toast(`Modo aluno ativado para ${saved.studentName || saved.defaultProfile}. Recarregando…`, 'success');
    const url = new URL(window.location.href);
    url.searchParams.set('perfil', saved.defaultProfile);
    if (url.toString() === window.location.href) {
      window.location.reload();
    } else {
      window.location.href = url.toString();
    }
  },

  async loginStudentByToken(token) {
    try {
      const res = await authenticateStudentToken(token, config, state.settings);
      const st = res.student;
      if (!st || !Array.isArray(st.allowedProfiles) || st.allowedProfiles.length === 0) {
        toast('Código validado, mas nenhum perfil autorizado foi encontrado para este aluno.', 'warning');
        return;
      }

      const allProfiles = window.ESTUDO_ALL_PROFILES || window.ESTUDO_PROFILES || {};
      const defaultProfile = st.defaultProfile || st.allowedProfiles[0];

      // Se o perfil do aluno ainda não existir neste navegador (ou se o spreadsheetId foi atualizado no Apps Script), sincroniza automaticamente
      if (defaultProfile && defaultProfile !== '*' && st.spreadsheetId && st.spreadsheetId !== '*') {
        const existing = allProfiles[defaultProfile];
        if (!existing) {
          const tpl = allProfiles['trt-rs'] || config;
          const autoProfile = validateProfile({
            id: defaultProfile,
            studentName: st.studentName || '',
            appTitle: `Painel de Estudo — ${defaultProfile.replace(/-/g, ' ').toUpperCase()}`,
            appSubtitle: `${st.studentName || 'Aluno'} · Controle de Questões por Ciclo`,
            spreadsheetId: st.spreadsheetId,
            sheetName: tpl.sheetName || 'Registro de Questões',
            sheets: tpl.sheets,
            appsScriptUrl: state.settings.appsScriptUrl || ''
          });
          if (autoProfile.ok) {
            saveCustomProfile(autoProfile.profile);
          }
        } else if (!isBuiltinProfile(defaultProfile) && existing.spreadsheetId !== st.spreadsheetId) {
          const updated = {
            ...existing,
            spreadsheetId: st.spreadsheetId,
            studentName: st.studentName || existing.studentName || ''
          };
          saveCustomProfile(updated);
        }
      }

      const validAllowed =
        st.role === 'admin' || st.allowedProfiles.includes('*')
          ? Object.keys(window.ESTUDO_ALL_PROFILES || allProfiles)
          : st.allowedProfiles.filter((id) => Boolean((window.ESTUDO_ALL_PROFILES || allProfiles)[id]));

      if (validAllowed.length === 0) {
        toast('Nenhum dos perfis autorizados para este código está cadastrado neste painel.', 'warning');
        return;
      }

      const saved = saveStudentSession({
        studentId: st.studentId || validAllowed[0],
        studentName: st.studentName || '',
        studentToken: token,
        allowedProfiles: validAllowed,
        defaultProfile: validAllowed.includes(defaultProfile) ? defaultProfile : validAllowed[0],
        lockProfile: st.role === 'admin' ? false : Boolean(st.lockProfile)
      });

      toast(`Bem-vindo(a), ${saved.studentName || saved.studentId}! Carregando seus cursos…`, 'success');
      const url = new URL(window.location.href);
      url.searchParams.set('perfil', saved.defaultProfile);
      if (url.toString() === window.location.href) {
        window.location.reload();
      } else {
        window.location.href = url.toString();
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Não foi possível validar o código do aluno.', 'danger');
    }
  },

  async exitStudentSession() {
    const wasFirebase = Boolean(state.firebaseUser || window.ESTUDO_STUDENT_SESSION?.authProvider === 'firebase');
    clearStudentSession();
    if (wasFirebase) {
      await signOutFirebase().catch(() => {});
    }
    toast('Modo aluno encerrado. Restaurando perfis disponíveis…', 'default');
    const url = new URL(window.location.href);
    const hadParam = url.searchParams.has('perfil');
    url.searchParams.delete('perfil');
    if (hadParam) {
      window.location.href = url.toString();
    } else {
      window.location.reload();
    }
  },

  importProfile(rawObj) {
    const res = validateProfile(rawObj);
    if (!res.ok) {
      toast(res.error, 'danger');
      return;
    }
    saveCustomProfile(res.profile);
    renderProfileSelector();
    toast(`Perfil "${res.profile.id}" salvo! Abrindo…`, 'success');
    actions.switchProfile(res.profile.id);
  },

  deleteProfile(id) {
    const removed = removeCustomProfile(id);
    if (!removed) {
      toast('Não é possível remover este perfil.', 'warning');
      return;
    }
    renderProfileSelector();
    toast(`Perfil "${id}" removido.`, 'default');
    if (config.id === id) {
      actions.switchProfile('trt-rs');
    }
  },

  async saveCycle({ item, cycleNum, startCol, clear, data }) {
    const key = `cycle:${item.rowNumber}:${cycleNum}`;
    const op = {
      action: 'updateCycle',
      sheetName: config.sheetName,
      rowNumber: item.rowNumber,
      cycleNum,
      startCol,
      clear: Boolean(clear),
      data
    };

    // Aplica imediatamente na interface (otimista)
    state.pendingOps = upsertPendingOp(key, op);
    recomputeAndRender();

    if (!isCurrentUserAdmin()) {
      toast(
        clear
          ? `Ciclo ${cycleNum} limpo no seu painel.`
          : `Ciclo ${cycleNum} (${item.sigla}) salvo no seu painel!`,
        'success'
      );
      return;
    }

    const syncRes = await pushOperationsToSheet([op], config, state.settings, state.writeConfiguredServer);
    if (syncRes.synced) {
      state.pendingOps = removePendingOp(key);
      await loadData({ silent: false }).catch(() => {});
      toast(
        clear
          ? `Ciclo ${cycleNum} limpo direto na planilha Google Sheets!`
          : `Ciclo ${cycleNum} (${item.sigla} · Bloco ${item.bloco}) gravado na planilha!`,
        'success'
      );
    } else if (syncRes.reason === 'not_configured') {
      toast(
        'Salvo localmente no painel! Conecte o Apps Script em "Sincronização" para enviar direto à planilha.',
        'warning'
      );
    } else {
      toast(`Salvo na fila local (erro ao enviar: ${syncRes.error})`, 'danger');
    }
  },

  async savePlanSession({ week, day, session, data }) {
    if (session.isExtended && session.extendedKey) {
      state.extendedPlanSessions = saveExtendedPlanSession(session.extendedKey, data, config.id);
      recomputeAndRender();
      toast(
        `${week.label} (${day.dayName}, Sessão ${session.sessionNum}) salva no plano estendido!`,
        'success'
      );
      return;
    }

    const key = `plan:${session.sheetName}:${session.colIndex}:${session.rows.checkRow}`;
    const op = {
      action: 'updatePlanSession',
      sheetName: session.sheetName,
      colIndex: session.colIndex,
      rows: session.rows,
      data
    };

    state.pendingOps = upsertPendingOp(key, op);
    recomputeAndRender();

    if (!isCurrentUserAdmin()) {
      toast(`${week.label} (${day.dayName}, Sessão ${session.sessionNum}) salva no seu painel!`, 'success');
      return;
    }

    const syncRes = await pushOperationsToSheet([op], config, state.settings, state.writeConfiguredServer);
    if (syncRes.synced) {
      state.pendingOps = removePendingOp(key);
      await loadData({ silent: false }).catch(() => {});
      toast(`${week.label} (${day.dayName}, Sessão ${session.sessionNum}) atualizada na planilha!`, 'success');
    } else if (syncRes.reason === 'not_configured') {
      toast('Sessão salva localmente! Conecte o Apps Script em "Sincronização" para gravar na planilha.', 'warning');
    } else {
      toast(`Sessão salva na fila local (erro ao enviar: ${syncRes.error})`, 'danger');
    }
  },

  async syncPending() {
    if (!isCurrentUserAdmin()) return;
    const entries = Object.entries(state.pendingOps || {});
    if (entries.length === 0) return;

    const canRemote = canUseSheetsRemote();
    if (!canRemote) {
      modals.openSettingsModal();
      toast('Configure a URL do Google Apps Script para sincronizar sua fila local.', 'warning');
      return;
    }

    const btn = document.getElementById('btn-sync-pending');
    btn.disabled = true;
    try {
      const operations = entries.map(([, op]) => op);
      const syncRes = await pushOperationsToSheet(operations, config, state.settings, state.writeConfiguredServer);
      if (syncRes.synced) {
        state.pendingOps = clearAllPendingOps();
        await loadData({ silent: false });
        toast(`${operations.length} alteração(ões) sincronizada(s) com o Google Sheets!`, 'success');
      } else {
        toast(`Falha ao sincronizar: ${syncRes.error || 'verifique as configurações'}`, 'danger');
      }
    } finally {
      btn.disabled = false;
    }
  },

  saveSyncSettings({ appsScriptUrl, secret }) {
    if (!isCurrentUserAdmin()) return;
    state.settings = saveSettings({ appsScriptUrl, secret });
    updateHeaderIndicators();
    toast('Configurações de sincronização salvas!', 'success');
    if (Object.keys(state.pendingOps || {}).length > 0 && appsScriptUrl) {
      actions.syncPending();
    }
  },

  async testSync(url, secret) {
    if (!isCurrentUserAdmin()) return;
    try {
      const res = await testWriteConnection(config, url, secret);
      toast(res.message || `Conectado à planilha "${res.spreadsheetTitle || ''}"!`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Falha no teste de conexão.', 'danger');
    }
  },

  openPdfReportModal() {
    if (!state.analytics) {
      toast('Aguarde os dados do curso carregarem para gerar o relatório.', 'warning');
      return;
    }
    modals.openPdfReportModal();
  },

  openAiScheduleModal() {
    if (!state.analytics) {
      toast('Aguarde os dados do curso carregarem para montar o resumo.', 'warning');
      return;
    }
    modals.openAiScheduleModal();
  },

  openPdfCheckModal(target) {
    if (!state.analytics) return;
    modals.openPdfCheckModal(target);
  },

  async savePdfCheck(record, { clear = false } = {}) {
    const isAdmin = isCurrentUserAdmin();
    const normalized = normalizePdfCheckRecord({ ...record, pendingSync: isAdmin });
    if (!normalized.key) return;

    const nextMap = { ...(state.pdfChecklist || {}) };
    if (clear) {
      delete nextMap[normalized.key];
    } else {
      nextMap[normalized.key] = normalized;
    }
    state.pdfChecklist = savePdfChecklistLocal(nextMap, config.id);
    pushCloudProfileState({ pdfChecklist: state.pdfChecklist });
    renderActiveView();

    if (!isAdmin) {
      toast(clear ? 'Vínculo de PDF removido.' : 'Conferência de PDF salva na sua conta!', clear ? 'default' : 'success');
      return;
    }

    const canRemote = canUseSheetsRemote();
    if (!canRemote) {
      toast(
        clear
          ? 'Vínculo de PDF removido localmente.'
          : 'Conferência de PDF salva localmente! Conecte o Apps Script para sincronizar na aba "Conferencia_PDF".',
        clear ? 'default' : 'warning'
      );
      return;
    }

    try {
      const res = await postRemotePdfChecklist(normalized, config, state.settings);
      if (Array.isArray(res.entries)) {
        const merged = mergePdfChecklistMaps(
          res.entries,
          Object.fromEntries(
            Object.entries(state.pdfChecklist).filter(([k]) => k !== normalized.key)
          )
        );
        state.pdfChecklist = savePdfChecklistLocal(merged, config.id);
      } else if (!clear && state.pdfChecklist[normalized.key]) {
        state.pdfChecklist = savePdfChecklistLocal(
          {
            ...state.pdfChecklist,
            [normalized.key]: { ...state.pdfChecklist[normalized.key], pendingSync: false }
          },
          config.id
        );
      }
      state.pdfRemoteSynced = true;
      renderActiveView();
      toast(
        res.message ||
          (clear ? 'Vínculo de PDF removido da planilha.' : 'Conferência de PDF salva na aba "Conferencia_PDF"!'),
        'success'
      );
    } catch (err) {
      toast(
        `Salvo localmente (aviso na sincronização da planilha: ${err instanceof Error ? err.message : 'atualize o Apps Script para v8'}).`,
        'warning'
      );
    }
  },

  async applyGoalQuickFix(patch = {}, label = '') {
    const prevGoal = normalizeStudyGoal(config.studyGoal);
    const mergedGoal = normalizeStudyGoal({ ...prevGoal, ...patch });
    await actions.saveGoal(mergedGoal, {
      previousStructureMode: prevGoal.structureMode,
      confirmReduce: Boolean(patch.structureMode === 'enxuto' && prevGoal.structureMode !== 'enxuto')
    });
    if (label) {
      toast(`Ajuste rápido aplicado: ${label}.`, 'info');
    }
  },

  setSortMode(mode) {
    const next = mode === 'weighted' ? 'weighted' : 'edital';
    state.sortMode = next;
    config.sortMode = next;
    saveSortModeLocal(next, config.id);
    pushCloudProfileState({ sortMode: next });
    recomputeAndRender();
    actions._refreshGoalLinkedViews();
    toast(
      next === 'weighted'
        ? 'Ordenação alterada: Maior incidência primeiro (P1 → P2 → P3).'
        : 'Ordenação alterada: Ordem do edital.',
      'default'
    );
  },

  async updatePriorityMeta(entries = [], { silent = false } = {}) {
    if (!Array.isArray(entries) || entries.length === 0) return;
    state.priorityMeta = upsertLocalPriorityEntries(state.priorityMeta, entries);
    savePriorityMetaLocal(state.priorityMeta, config.id);
    pushCloudProfileState({ priorityMeta: state.priorityMeta });
    recomputeAndRender();
    actions._refreshGoalLinkedViews();

    const canRemote = canUseSheetsRemote();
    if (!canRemote) {
      if (!silent) toast('Prioridade salva na sua conta!', 'success');
      return;
    }

    try {
      await postRemoteSyllabusMeta(entries, config, state.settings);
      state.priorityRemoteSynced = true;
      if (!silent) toast('Prioridade salva na aba "Prioridades_Edital"!', 'success');
    } catch {
      if (!silent) toast('Prioridade salva localmente (atualize o Apps Script para v10 para sincronizar na planilha).', 'warning');
    }
  },

  openPriorityPresetModal() {
    const rawItems = state.analytics?.rawEnrichedItems || state.baseRegistro || [];
    const tree = buildSyllabusTree(rawItems);
    if (tree.length === 0) {
      toast('Nenhuma matéria encontrada neste perfil para configurar o preset.', 'warning');
      return;
    }
    modals.openPriorityPresetModal();
  },

  async applyProfilePriorityPreset(entries = [], { activateWeighted = true, contestName = '' } = {}) {
    if (!Array.isArray(entries) || entries.length === 0) {
      toast('Nenhuma matéria selecionada para aplicar o preset.', 'warning');
      return;
    }
    await actions.updatePriorityMeta(entries, { silent: true });
    if (activateWeighted) {
      state.sortMode = 'weighted';
      config.sortMode = 'weighted';
      saveSortModeLocal('weighted', config.id);
      pushCloudProfileState({ sortMode: 'weighted' });
    }
    recomputeAndRender();
    actions._refreshGoalLinkedViews();

    let p1 = 0;
    let p2 = 0;
    let p3 = 0;
    for (const e of entries) {
      if (e.priority === 'alta') p1++;
      else if (e.priority === 'baixa') p3++;
      else p2++;
    }
    const label = contestName || config.id || 'perfil ativo';
    toast(
      `Preset de incidência aplicado para ${label} (sem apagar lançamentos nem alterar BX:CF): ${p1} P1 · ${p2} P2 · ${p3} P3.`,
      'success'
    );
  },

  openCompareEditaisModal() {
    modals.openCompareEditaisModal();
  },

  openFirebaseAuthModal() {
    modals.openFirebaseAuthModal();
  },

  async loginFirebaseEmail(email, password) {
    try {
      const user = await signInWithEmail(email, password);
      state.firebaseUser = user;
      state.firebaseError = null;
      const applied = await resolveAndApplyFirebasePermission(user, { interactive: true });
      return { ok: true, applied };
    } catch (err) {
      const detail = formatFirebaseErrorDetail(err);
      toast(detail.full, 'danger');
      return { ok: false, error: detail.full, errorDetail: detail };
    }
  },

  async loginFirebaseGoogle() {
    try {
      const res = await signInWithGoogle();
      if (res?.redirected) {
        toast('Redirecionando para o login do Google…', 'info');
        return { ok: true, redirected: true };
      }
      if (res?.user) {
        state.firebaseUser = res.user;
        state.firebaseError = null;
        const applied = await resolveAndApplyFirebasePermission(res.user, { interactive: true });
        return { ok: true, applied };
      }
      return { ok: true };
    } catch (err) {
      const detail = formatFirebaseErrorDetail(err);
      toast(detail.full, 'danger');
      return { ok: false, error: detail.full, errorDetail: detail };
    }
  },

  async signupFirebaseEmail(email, password, displayName = '') {
    try {
      const user = await signUpWithEmail(email, password, displayName);
      state.firebaseUser = user;
      state.firebaseError = null;
      const applied = await resolveAndApplyFirebasePermission(user, { interactive: true });
      if (applied?.unlinked) {
        toast('Conta criada! Aguarde o mentor vincular seus cursos no Firestore usando seu e-mail ou UID.', 'info');
      }
      return { ok: true, applied };
    } catch (err) {
      const detail = formatFirebaseErrorDetail(err);
      toast(detail.full, 'danger');
      return { ok: false, error: detail.full, errorDetail: detail };
    }
  },

  async resetFirebasePassword(email) {
    try {
      await sendPasswordReset(email);
      toast(`Link de redefinição enviado para ${email}.`, 'success');
      return { ok: true };
    } catch (err) {
      const detail = formatFirebaseErrorDetail(err);
      toast(detail.full, 'danger');
      return { ok: false, error: detail.full, errorDetail: detail };
    }
  },

  async refreshFirebasePermission({ interactive = true } = {}) {
    if (!state.firebaseUser) {
      if (interactive) toast('Nenhuma conta Firebase autenticada no momento.', 'warning');
      return { ok: false };
    }
    return await resolveAndApplyFirebasePermission(state.firebaseUser, { interactive });
  },

  async signOutFirebaseAccount() {
    try {
      await signOutFirebase();
      const hadFirebaseSession = window.ESTUDO_STUDENT_SESSION?.authProvider === 'firebase';
      state.firebaseUser = null;
      state.firebasePermission = null;
      state.firebaseError = null;
      state.firebaseBindingsError = null;
      state.firebaseStatus = 'signed_out';
      state.authGateState = 'signed_out';
      resetLoadedDashboardState();
      if (hadFirebaseSession) {
        clearStudentSession();
        applySessionInMemory(null);
      } else {
        updateAuthHeaderButton();
      }
      // Fecha eventuais modais abertos e reativa a máscara inicial de login
      document.querySelectorAll('.modal-backdrop:not(.hidden)').forEach((el) => el.classList.add('hidden'));
      document.body.style.overflow = '';
      syncAuthGateUI();
      modals?.refreshFirebaseAuthModal();
      toast('Sessão encerrada com segurança.', 'default');
      return { ok: true };
    } catch (err) {
      const detail = formatFirebaseErrorDetail(err);
      toast(detail.full, 'danger');
      return { ok: false, error: detail.full, errorDetail: detail };
    }
  },

  async saveFirestoreBinding(bindingInput) {
    if (!isCurrentUserAdmin()) {
      toast('Acesso restrito: apenas o administrador autorizado (tgsm11@gmail.com) pode salvar vínculos.', 'danger');
      return false;
    }
    try {
      const res = await saveStudentPermissionBinding(bindingInput, state.firebaseUser);
      state.firebaseBindingsError = null;
      toast(
        res.targetType === 'uid'
          ? `Vínculo salvo em student_permissions/${res.id}!`
          : `Convite salvo em student_invites/${res.id}! O aluno terá acesso automático ao entrar.`,
        'success'
      );
      return true;
    } catch (err) {
      const detail = formatFirebaseErrorDetail(err);
      state.firebaseBindingsError = detail;
      toast(detail.full, 'danger');
      return false;
    }
  },

  async loadFirestoreBindings() {
    if (!isCurrentUserAdmin()) {
      return null;
    }
    try {
      const res = await listAllPermissionBindings(state.firebaseUser);
      state.firebaseBindingsError = null;
      return res;
    } catch (err) {
      const detail = formatFirebaseErrorDetail(err);
      state.firebaseBindingsError = detail;
      toast(detail.full, 'warning');
      return null;
    }
  },

  async toggleFirestoreBindingActive(source, docId, nextActive, existingRow) {
    if (!isCurrentUserAdmin()) {
      toast('Acesso restrito: apenas o administrador autorizado (tgsm11@gmail.com) pode ativar/revogar acessos.', 'danger');
      return false;
    }
    try {
      await togglePermissionBindingActive(source, docId, nextActive, existingRow, state.firebaseUser);
      state.firebaseBindingsError = null;
      toast(
        nextActive
          ? `Acesso de "${existingRow?.studentName || docId}" reativado no Firestore!`
          : `Acesso de "${existingRow?.studentName || docId}" revogado (active: false) no Firestore.`,
        nextActive ? 'success' : 'warning'
      );
      return true;
    } catch (err) {
      const detail = formatFirebaseErrorDetail(err);
      state.firebaseBindingsError = detail;
      toast(detail.full, 'danger');
      return false;
    }
  },

  async removeFirestoreBinding(source, docId) {
    if (!isCurrentUserAdmin()) {
      toast('Acesso restrito: apenas o administrador autorizado (tgsm11@gmail.com) pode remover vínculos.', 'danger');
      return false;
    }
    try {
      await deletePermissionBinding(source, docId, state.firebaseUser);
      state.firebaseBindingsError = null;
      toast(`Vínculo "${docId}" removido do Firestore.`, 'default');
      return true;
    } catch (err) {
      const detail = formatFirebaseErrorDetail(err);
      state.firebaseBindingsError = detail;
      toast(detail.full, 'danger');
      return false;
    }
  },

  /* ==================== Cronograma Próprio Editável (student_schedules/{uid}) & Exportação ==================== */

  openScheduleExportModal(opts = {}) {
    modals.openScheduleExportModal(opts);
  },

  async _persistCustomSchedule(nextItems, successMsg = 'Cronograma salvo na nuvem (Firestore)!', questionGoalOverride = null) {
    const uid = state.firebaseUser?.uid || '';
    const normalized = normalizeScheduleItemsList(nextItems);
    const activeQGoal = questionGoalOverride
      ? saveQuestionGoalConfig(questionGoalOverride, config.id)
      : state.questionGoal || loadQuestionGoalConfig(config.id);
    state.questionGoal = activeQGoal;
    config.questionGoal = activeQGoal;

    state.customScheduleItems = saveCustomScheduleLocal(uid, config.id, normalized);
    state.customScheduleSyncStatus = uid ? 'saving' : 'idle';
    if (state.activeTab === 'plano') renderActiveView();

    if (!uid) {
      toast(successMsg, 'success');
      return true;
    }

    try {
      await saveStudentScheduleProfile(uid, config.id, normalized, state.firebaseUser, activeQGoal);
      state.customScheduleSyncStatus = 'synced';
      if (state.activeTab === 'plano') renderActiveView();
      if (successMsg) toast(successMsg, 'success');
      return true;
    } catch (err) {
      state.customScheduleSyncStatus = 'error';
      if (state.activeTab === 'plano') renderActiveView();
      const detail = formatFirebaseErrorDetail(err);
      toast(`Salvo localmente (aviso Firestore: ${detail.friendly})`, 'warning');
      return false;
    }
  },

  async saveQuestionGoal(rawQuestionGoal, { silent = false } = {}) {
    const normalized = saveQuestionGoalConfig(rawQuestionGoal, config.id);
    state.questionGoal = normalized;
    config.questionGoal = normalized;
    recomputeAndRender();
    const uid = state.firebaseUser?.uid || '';
    if (uid) {
      try {
        await saveStudentScheduleProfile(
          uid,
          config.id,
          state.customScheduleItems || [],
          state.firebaseUser,
          normalized
        );
      } catch {
        // mantém salvo localmente se offline
      }
    }
    if (!silent) toast('Meta flexível de questões atualizada!', 'success');
    return normalized;
  },

  async replaceStudentSchedule(items = [], goalPatch = null, questionGoal = null) {
    if (!state.firebaseUser?.uid) {
      toast('Entre com sua conta para salvar o cronograma.', 'warning');
      return false;
    }
    if (questionGoal && typeof questionGoal === 'object') {
      const savedQ = saveQuestionGoalConfig(questionGoal, config.id);
      state.questionGoal = savedQ;
      config.questionGoal = savedQ;
    }
    if (goalPatch && typeof goalPatch === 'object') {
      const nextGoal = normalizeStudyGoal({ ...(config.studyGoal || {}), ...goalPatch });
      saveStudyGoal(nextGoal, config.id);
      config.studyGoal = nextGoal;
      pushCloudProfileState({ studyGoal: nextGoal });
      recomputeAndRender();
    }
    const list = (Array.isArray(items) ? items : []).map((it, idx) => normalizeScheduleItem(it, idx));
    const ok = await actions._persistCustomSchedule(
      list,
      `Cronograma criado com ${list.length} disciplina(s) e salvo na sua conta!`,
      state.questionGoal
    );
    if (state.activeTab !== 'plano') {
      actions.switchTab('plano');
    } else {
      renderActiveView();
    }
    return ok;
  },

  async addScheduleItem(draft) {
    const current = Array.isArray(state.customScheduleItems) ? state.customScheduleItems : [];
    const item = normalizeScheduleItem(draft, current.length);
    if (item.marksEditalTopic && item.editalTopicKey && !state.editalAttendedKeys.includes(item.editalTopicKey)) {
      state.editalAttendedKeys = [...state.editalAttendedKeys, item.editalTopicKey];
      actions.scheduleHoursFirestoreSync({ immediate: false, silentSuccess: true });
    }
    return actions._persistCustomSchedule(
      [...current, item],
      `Bloco "${item.disciplina}" adicionado — ✓ Salvo no Firestore!${item.marksEditalTopic ? ' (tópico do edital marcado)' : ''}`
    );
  },

  async updateScheduleItem(id, patch) {
    const current = Array.isArray(state.customScheduleItems) ? state.customScheduleItems : [];
    const next = current.map((it, idx) =>
      it.id === id ? normalizeScheduleItem({ ...it, ...patch, id }, idx) : it
    );
    const updated = next.find((it) => it.id === id);
    if (updated?.marksEditalTopic && updated.editalTopicKey && !state.editalAttendedKeys.includes(updated.editalTopicKey)) {
      state.editalAttendedKeys = [...state.editalAttendedKeys, updated.editalTopicKey];
      actions.scheduleHoursFirestoreSync({ immediate: false, silentSuccess: true });
    }
    return actions._persistCustomSchedule(next, 'Bloco atualizado — ✓ Salvo no Firestore!');
  },

  async toggleScheduleItemCompleted(id, completed) {
    const current = Array.isArray(state.customScheduleItems) ? state.customScheduleItems : [];
    const next = current.map((it) => (it.id === id ? { ...it, completed: Boolean(completed) } : it));
    return actions._persistCustomSchedule(
      next,
      completed ? 'Bloco marcado como concluído!' : 'Bloco reaberto.'
    );
  },

  async moveScheduleItem(id, delta) {
    const current = [...(Array.isArray(state.customScheduleItems) ? state.customScheduleItems : [])];
    const idx = current.findIndex((it) => it.id === id);
    if (idx < 0) return false;
    const targetIdx = idx + (delta < 0 ? -1 : 1);
    if (targetIdx < 0 || targetIdx >= current.length) return false;
    const [moved] = current.splice(idx, 1);
    current.splice(targetIdx, 0, moved);
    return actions._persistCustomSchedule(current, 'Ordem do cronograma atualizada!');
  },

  async deleteScheduleItem(id) {
    const current = Array.isArray(state.customScheduleItems) ? state.customScheduleItems : [];
    const target = current.find((it) => it.id === id);
    if (!target) return false;
    const next = current.filter((it) => it.id !== id);
    return actions._persistCustomSchedule(next, `Bloco "${target.disciplina}" removido do cronograma.`);
  },

  async seedScheduleFromCourse() {
    const subjects = state.analytics?.subjectsSummary || [];
    if (subjects.length === 0) {
      toast('Nenhuma matéria encontrada neste curso para importar.', 'warning');
      return false;
    }
    const existing = Array.isArray(state.customScheduleItems) ? state.customScheduleItems : [];
    const existingNames = new Set(existing.map((it) => String(it.disciplina || '').trim().toLowerCase()));
    const structureMode = state.analytics?.structureMode || config.studyGoal?.structureMode || 'completo';
    const defaultMin = Number(config.studyGoal?.blockMinutes) || 60;
    const dayCycle = [
      ['seg', 'qua'],
      ['ter', 'qui'],
      ['qua', 'sex'],
      ['qui', 'sab'],
      ['seg', 'sex'],
      ['ter', 'sab']
    ];

    const additions = [];
    subjects.forEach((subj, i) => {
      const name = String(subj.materia || subj.sigla || '').trim();
      if (!name || existingNames.has(name.toLowerCase())) return;
      additions.push(
        normalizeScheduleItem(
          {
            disciplina: name,
            topico: '',
            bloco: structureMode === 'enxuto' ? 'Único' : 'A',
            days: dayCycle[i % dayCycle.length],
            minutes: defaultMin,
            questionsMode: 'auto',
            questionsGoal: 0,
            priority: i < 4 ? 'alta' : i < 8 ? 'media' : 'baixa'
          },
          existing.length + additions.length
        )
      );
    });

    if (additions.length === 0) {
      toast('Todas as matérias deste curso já estão no seu cronograma.', 'info');
      return false;
    }
    return actions._persistCustomSchedule(
      [...existing, ...additions],
      `${additions.length} disciplina(s) importada(s) para o seu cronograma!`
    );
  },

  clearNewStudyFocus() {
    state.newStudyFocus = null;
    saveNewStudyFocusLocal(null, config.id);
    recomputeAndRender();
    actions._refreshGoalLinkedViews();
    toast('Filtro "Estudo Novo" desativado — exibindo edital completo.', 'default');
  },

  async activateNewStudyPlanFromCompare({ label, exported, summary } = {}) {
    const goal = normalizeStudyGoal(config.studyGoal);
    const blocksMode = goal.structureMode === 'enxuto' ? 'single' : 'abc';

    // Se houver tópicos NOVO que ainda não estão no edital, adiciona sem duplicar comuns
    if (exported?.text && exported.novoCount > 0) {
      await actions.syncSyllabusBatch(exported.text, blocksMode, exported.metaEntries || []);
    } else if (exported?.metaEntries?.length > 0) {
      await actions.updatePriorityMeta(exported.metaEntries, { silent: true });
    }

    const focus = {
      active: true,
      label: label || 'Estudo Novo',
      newTopicKeys: exported?.newTopicKeys || [],
      weakCommonKeys: exported?.weakCommonKeys || [],
      createdAt: new Date().toISOString()
    };
    state.newStudyFocus = focus;
    saveNewStudyFocusLocal(focus, config.id);
    state.sortMode = 'weighted';
    config.sortMode = 'weighted';
    saveSortModeLocal('weighted', config.id);
    recomputeAndRender();
    actions._refreshGoalLinkedViews();
    actions.switchTab('meta');
    toast(
      `Plano "Estudo Novo" ativado (${exported?.novoCount || 0} tópicos novos${summary?.weakComumCount ? ` + ${summary.weakComumCount} revisões comuns` : ''})!`,
      'success'
    );
  },

  async exportComparisonToSchedule({ exported, blocksMode = 'abc' } = {}) {
    if (!exported) return;
    if (exported.text && exported.novoCount > 0) {
      await actions.syncSyllabusBatch(exported.text, blocksMode, exported.metaEntries || []);
    } else if (exported.metaEntries?.length > 0) {
      await actions.updatePriorityMeta(exported.metaEntries, { silent: false });
    } else {
      toast('Nenhum tópico novo para exportar.', 'info');
    }
  },

  exportCsv() {
    if (!state.analytics) return;
    exportRegistroCsv(state.analytics.rawEnrichedItems || state.analytics.enrichedItems);
    toast('Arquivo CSV exportado com sucesso!', 'success');
  },

  discardPending() {
    state.pendingOps = clearAllPendingOps();
    recomputeAndRender();
    toast('Fila local descartada.', 'default');
  }
};

function init() {
  applyHeaderBrand();
  applyTheme(state.settings.theme || 'light');
  renderProfileSelector();
  updateAuthHeaderButton();
  syncAuthGateUI();
  bindAuthGateEvents();

  try {
    const blockedProfile = sessionStorage.getItem('estudo_blocked_profile');
    if (blockedProfile) {
      sessionStorage.removeItem('estudo_blocked_profile');
      toast(
        `Acesso restrito ao curso do aluno: o perfil "${blockedProfile}" não está autorizado nesta sessão.`,
        'warning'
      );
    }
  } catch {
    // ignore storage errors
  }

  // Restaura aba da URL (#meta, #questoes, #revisao, etc.)
  const hashTab = window.location.hash.replace('#', '');
  if (VALID_TABS.includes(hashTab)) {
    state.activeTab = hashTab;
  }

  modals = setupModals(() => state, actions);
  pomodoro = setupPomodoroUI(() => state, actions);

  document.getElementById('profile-select')?.addEventListener('change', (e) => {
    actions.switchProfile(e.target.value);
  });

  document.querySelectorAll('.nav-tab').forEach((tabBtn) => {
    tabBtn.addEventListener('click', () => actions.switchTab(tabBtn.dataset.tab));
  });

  const toggleTheme = () => {
    const nextTheme = state.settings.theme === 'dark' ? 'light' : 'dark';
    state.settings = saveSettings({ theme: nextTheme });
    applyTheme(nextTheme);
  };

  document.getElementById('btn-firebase-auth')?.addEventListener('click', () => actions.openFirebaseAuthModal());
  document.getElementById('btn-compare-editais')?.addEventListener('click', () => actions.openCompareEditaisModal());
  document.getElementById('btn-ai-schedule')?.addEventListener('click', () => actions.openAiScheduleModal());
  document.getElementById('btn-report-preview')?.addEventListener('click', () => actions.openScheduleExportModal());
  document.getElementById('btn-export-pdf')?.addEventListener('click', () => actions.openPdfReportModal());
  document.getElementById('btn-pomodoro')?.addEventListener('click', () => pomodoro.openPomodoroModal());
  document.getElementById('btn-new-hours')?.addEventListener('click', () => modals.openHoursModal({}));
  document.getElementById('btn-new-entry').addEventListener('click', () => modals.openCycleModal({}));
  document.getElementById('btn-refresh').addEventListener('click', () => loadData({ silent: true }));
  document.getElementById('btn-retry-load').addEventListener('click', () => loadData({ silent: false }));
  document.getElementById('btn-settings').addEventListener('click', () => modals.openSettingsModal());
  document.getElementById('btn-sync-pending').addEventListener('click', () => actions.syncPending());
  document.getElementById('btn-theme').addEventListener('click', toggleTheme);

  // Menu "Mais" no topo (mobile/tablet) — coordenado pelo gerenciador exclusivo de overlays
  const moreBtn = document.getElementById('btn-header-more');
  const moreMenu = document.getElementById('header-more-menu');

  moreBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleMoreMenu();
  });

  moreMenu?.querySelectorAll('[data-more-action]').forEach((item) => {
    item.addEventListener('click', () => {
      const act = item.dataset.moreAction;
      closeMoreMenu();
      if (act === 'firebase-auth') actions.openFirebaseAuthModal();
      else if (act === 'schedule-export') actions.openScheduleExportModal();
      else if (act === 'compare-editais') actions.openCompareEditaisModal();
      else if (act === 'ai-schedule') actions.openAiScheduleModal();
      else if (act === 'pdf-report') actions.openPdfReportModal();
      else if (act === 'pomodoro') pomodoro.openPomodoroModal();
      else if (act === 'refresh') loadData({ silent: true });
      else if (act === 'theme') toggleTheme();
      else if (act === 'settings') modals.openSettingsModal();
    });
  });

  document.addEventListener('click', (e) => {
    if (moreMenu && !moreMenu.classList.contains('hidden')) {
      const wrap = document.getElementById('header-more-wrap');
      if (wrap && !wrap.contains(e.target)) closeMoreMenu();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeAllOverlays();
  });

  // Inicia o Auth Gate obrigatório — loadData() só será chamado após autenticação + permissão ativa
  startFirebaseAuthObserver();
}

init();
