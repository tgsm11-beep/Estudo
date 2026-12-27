import {
  applyPendingToPlano,
  applyPendingToRegistro,
  computeAnalytics
} from './analytics.js';
import { setupModals } from './modals.js';
import {
  parseControlePorBloco,
  parseInicio,
  parsePlanoDeEstudos,
  parseRegistro
} from './parser.js';
import {
  clearAllPendingOps,
  exportRegistroCsv,
  fetchAllSheetTabs,
  loadPendingOps,
  loadSettings,
  pushOperationsToSheet,
  removePendingOp,
  saveSettings,
  testWriteConnection,
  upsertPendingOp
} from './sync.js';
import { renderBlocos } from './ui-blocos.js';
import { renderDashboard } from './ui-dashboard.js';
import { renderPlano } from './ui-plano.js';
import { renderQuestoes } from './ui-questoes.js';
import { renderRevisao } from './ui-revisao.js';

const config = window.ESTUDO_CONFIG;

const state = {
  activeTab: 'dashboard',
  reviewSubTab: 'priority',
  selectedWeekNum: null,
  collapsedSubjects: new Set(),
  filters: {
    search: '',
    sigla: '',
    bloco: '',
    cycle: '',
    status: 'all'
  },
  settings: loadSettings(),
  pendingOps: loadPendingOps(),
  writeConfiguredServer: false,
  writeModeServer: 'client_or_local',
  fetchedAt: null,
  rawTabs: null,
  inicio: null,
  baseRegistro: [],
  controle: null,
  baseWeeks: [],
  weeks: [],
  analytics: null
};

let modals = null;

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

function recomputeAndRender(focusOptions = null) {
  const mergedRegistro = applyPendingToRegistro(state.baseRegistro, state.pendingOps);
  state.weeks = applyPendingToPlano(state.baseWeeks, state.pendingOps);
  state.analytics = computeAnalytics(mergedRegistro, state.controle, state.weeks, config);

  updateHeaderIndicators();
  renderActiveView();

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
  const btnSync = document.getElementById('btn-sync-pending');
  const pendingLabel = document.getElementById('pending-count-label');

  pill.classList.remove('is-live', 'is-pending', 'is-error');

  const canRemoteWrite = Boolean(state.writeConfiguredServer || state.settings.appsScriptUrl);
  if (pendingCount > 0) {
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

  if (state.analytics) {
    document.getElementById('nav-count-questoes').textContent = state.analytics.kpis.blocosTotal;
    document.getElementById('nav-count-revisao').textContent = state.analytics.review.queue.length;
    document.getElementById('nav-count-plano').textContent = `${state.weeks.length} sem.`;
  }

  if (state.inicio?.studentName) {
    document.getElementById('footer-student').textContent = `Mentorando: ${state.inicio.studentName}`;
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

  const views = ['dashboard', 'questoes', 'revisao', 'blocos', 'plano'];
  for (const v of views) {
    const el = document.getElementById(`view-${v}`);
    const btn = document.getElementById(`tab-btn-${v}`);
    const isActive = state.activeTab === v;
    el.classList.toggle('hidden', !isActive);
    btn.classList.toggle('is-active', isActive);
    btn.setAttribute('aria-selected', String(isActive));
  }

  const targetEl = document.getElementById(`view-${state.activeTab}`);
  if (state.activeTab === 'dashboard') renderDashboard(targetEl, state, actions);
  else if (state.activeTab === 'questoes') renderQuestoes(targetEl, state, actions);
  else if (state.activeTab === 'revisao') renderRevisao(targetEl, state, actions);
  else if (state.activeTab === 'blocos') renderBlocos(targetEl, state, actions);
  else if (state.activeTab === 'plano') renderPlano(targetEl, state, actions);
}

async function loadData({ silent = false } = {}) {
  const loadingEl = document.getElementById('loading-state');
  const errorEl = document.getElementById('error-state');

  if (!silent) {
    loadingEl.classList.remove('hidden');
    errorEl.classList.add('hidden');
    document.querySelectorAll('.tab-view').forEach((v) => v.classList.add('hidden'));
  }

  try {
    const res = await fetchAllSheetTabs(config);
    state.rawTabs = res.tabs;
    state.fetchedAt = res.fetchedAt;
    state.writeConfiguredServer = res.writeConfiguredServer;
    state.writeModeServer = res.writeModeServer;

    state.inicio = parseInicio(res.tabs.inicio || '');
    state.baseRegistro = parseRegistro(res.tabs.registro || '', config);
    state.controle = parseControlePorBloco(res.tabs.controle || '');
    state.baseWeeks = parsePlanoDeEstudos(res.tabs, config.sheets);

    loadingEl.classList.add('hidden');
    errorEl.classList.add('hidden');
    recomputeAndRender();

    if (silent) {
      toast('Dados atualizados da planilha!', 'success');
    }
  } catch (err) {
    loadingEl.classList.add('hidden');
    errorEl.classList.remove('hidden');
    document.getElementById('error-message').textContent =
      err instanceof Error ? err.message : 'Erro desconhecido ao consultar a planilha.';
    const pill = document.getElementById('sync-status-pill');
    pill.classList.add('is-error');
    document.getElementById('sync-status-label').textContent = 'Erro de conexão';
  }
}

const actions = {
  toast,

  switchTab(tab) {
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
    const entries = Object.entries(state.pendingOps || {});
    if (entries.length === 0) return;

    const canRemote = Boolean(state.writeConfiguredServer || state.settings.appsScriptUrl);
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
    state.settings = saveSettings({ appsScriptUrl, secret });
    updateHeaderIndicators();
    toast('Configurações de sincronização salvas!', 'success');
    if (Object.keys(state.pendingOps || {}).length > 0 && appsScriptUrl) {
      actions.syncPending();
    }
  },

  async testSync(url, secret) {
    try {
      const res = await testWriteConnection(config, url, secret);
      toast(res.message || `Conectado à planilha "${res.spreadsheetTitle || ''}"!`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Falha no teste de conexão.', 'danger');
    }
  },

  exportCsv() {
    if (!state.analytics) return;
    exportRegistroCsv(state.analytics.enrichedItems);
    toast('Arquivo CSV exportado com sucesso!', 'success');
  },

  discardPending() {
    state.pendingOps = clearAllPendingOps();
    recomputeAndRender();
    toast('Fila local descartada. Dados restaurados da planilha.', 'default');
  }
};

function init() {
  // Título e link da planilha a partir de window.ESTUDO_CONFIG
  document.getElementById('app-title').textContent = config.appTitle;
  document.getElementById('app-subtitle').textContent = config.appSubtitle;
  document.title = `${config.appTitle} | ${config.appSubtitle}`;
  document.getElementById('footer-sheet-link').href =
    `https://docs.google.com/spreadsheets/d/${config.spreadsheetId}/edit`;

  applyTheme(state.settings.theme || 'light');

  // Restaura aba da URL (#questoes, #revisao, etc.)
  const hashTab = window.location.hash.replace('#', '');
  if (['dashboard', 'questoes', 'revisao', 'blocos', 'plano'].includes(hashTab)) {
    state.activeTab = hashTab;
  }

  modals = setupModals(() => state, actions);

  document.querySelectorAll('.nav-tab').forEach((tabBtn) => {
    tabBtn.addEventListener('click', () => actions.switchTab(tabBtn.dataset.tab));
  });

  document.getElementById('btn-new-entry').addEventListener('click', () => modals.openCycleModal({}));
  document.getElementById('btn-refresh').addEventListener('click', () => loadData({ silent: true }));
  document.getElementById('btn-retry-load').addEventListener('click', () => loadData({ silent: false }));
  document.getElementById('btn-settings').addEventListener('click', () => modals.openSettingsModal());
  document.getElementById('btn-sync-pending').addEventListener('click', () => actions.syncPending());

  document.getElementById('btn-theme').addEventListener('click', () => {
    const nextTheme = state.settings.theme === 'dark' ? 'light' : 'dark';
    state.settings = saveSettings({ theme: nextTheme });
    applyTheme(nextTheme);
  });

  loadData();
}

init();
