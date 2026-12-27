import { APPS_SCRIPT_CODE } from './apps-script-code.js';
import { formatPct } from './charts.js';
import { colIndexToLetter, formatDateBR } from './parser.js';

export function setupModals(getState, actions) {
  // Fecha modais ao clicar no backdrop ou botão data-close-modal
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
  });

  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeModal(backdrop.id);
    });
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      document.querySelectorAll('.modal-backdrop:not(.hidden)').forEach((m) => closeModal(m.id));
    }
  });

  // =========================================================================
  // Modal 1: Lançar / Editar Questões por Ciclo
  // =========================================================================
  const formCycle = document.getElementById('form-cycle');
  const selMateria = document.getElementById('cycle-materia');
  const selFiltro = document.getElementById('cycle-filtro');
  const selBloco = document.getElementById('cycle-bloco');
  const selCycleNum = document.getElementById('cycle-num');
  const inpDate = document.getElementById('cycle-date');
  const inpSeguros = document.getElementById('cycle-seguros');
  const inpDuvidas = document.getElementById('cycle-duvidas');
  const inpErros = document.getElementById('cycle-erros');
  const btnClear = document.getElementById('btn-cycle-clear');

  let currentCycleItem = null;

  function findMatchingItem() {
    const items = getState().analytics?.enrichedItems || [];
    const sigla = selMateria.value;
    const filtro = selFiltro.value;
    const bloco = selBloco.value;
    return items.find((it) => it.sigla === sigla && it.filtro === filtro && it.bloco === bloco) || null;
  }

  function populateFilterDropdown(sigla, preferredFiltro) {
    const items = (getState().analytics?.enrichedItems || []).filter((it) => it.sigla === sigla);
    const uniqueFilters = [...new Set(items.map((it) => it.filtro))];
    selFiltro.innerHTML = uniqueFilters
      .map((f) => `<option value="${f.replace(/"/g, '&quot;')}">${f}</option>`)
      .join('');
    if (preferredFiltro && uniqueFilters.includes(preferredFiltro)) {
      selFiltro.value = preferredFiltro;
    }
    populateBlocoDropdown(sigla, selFiltro.value, selBloco.value);
  }

  function populateBlocoDropdown(sigla, filtro, preferredBloco) {
    const matching = (getState().analytics?.enrichedItems || []).filter(
      (it) => it.sigla === sigla && it.filtro === filtro
    );
    const blocos = matching.map((m) => m.bloco);
    selBloco.innerHTML = blocos
      .map((b) => `<option value="${b}">Bloco ${b}</option>`)
      .join('');
    if (preferredBloco && blocos.includes(preferredBloco)) {
      selBloco.value = preferredBloco;
    }
    loadCycleFieldsFromSelection();
  }

  function loadCycleFieldsFromSelection(preferredCycleNum) {
    currentCycleItem = findMatchingItem();
    const cfgCycles = window.ESTUDO_CONFIG.cycles;

    selCycleNum.innerHTML = cfgCycles
      .map((c) => {
        const existing = currentCycleItem?.cycles?.[c.num];
        const statusText = existing ? ` — preenchido (${formatPct(existing.aproveitamento)})` : ' — vazio';
        return `<option value="${c.num}">Ciclo ${c.num}${statusText}</option>`;
      })
      .join('');

    if (preferredCycleNum) {
      selCycleNum.value = String(preferredCycleNum);
    } else if (currentCycleItem) {
      selCycleNum.value = String(currentCycleItem.nextCycleNum || 1);
    }

    syncCycleInputs();
  }

  function syncCycleInputs() {
    const cNum = Number(selCycleNum.value || 1);
    const existing = currentCycleItem?.cycles?.[cNum];

    if (existing) {
      inpDate.value = existing.date || formatDateBR(new Date());
      inpSeguros.value = existing.seguros;
      inpDuvidas.value = existing.duvidas;
      inpErros.value = existing.erros;
      btnClear.classList.remove('hidden');
      document.getElementById('modal-cycle-title').textContent = `Editar Ciclo ${cNum}`;
    } else {
      inpDate.value = formatDateBR(new Date());
      inpSeguros.value = '';
      inpDuvidas.value = '0';
      inpErros.value = '0';
      btnClear.classList.add('hidden');
      document.getElementById('modal-cycle-title').textContent = `Lançar Questões — Ciclo ${cNum}`;
    }

    updateCyclePreview();
  }

  function updateCyclePreview() {
    const seg = Math.max(0, Number(inpSeguros.value || 0));
    const duv = Math.max(0, Number(inpDuvidas.value || 0));
    const err = Math.max(0, Number(inpErros.value || 0));
    const total = seg + duv + err;
    const pct = total > 0 ? ((seg + duv) / total) * 100 : null;

    document.getElementById('preview-total').textContent = `${total} questões`;
    document.getElementById('preview-pct').textContent = pct !== null ? formatPct(pct) : '—';

    const cNum = Number(selCycleNum.value || 1);
    const cDef = window.ESTUDO_CONFIG.cycles.find((c) => c.num === cNum);
    if (currentCycleItem && cDef) {
      const startL = colIndexToLetter(cDef.startCol);
      const endL = colIndexToLetter(cDef.startCol + 3);
      document.getElementById('preview-range').textContent = `${startL}${currentCycleItem.rowNumber}:${endL}${currentCycleItem.rowNumber}`;
    } else {
      document.getElementById('preview-range').textContent = '—';
    }
  }

  selMateria.addEventListener('change', () => populateFilterDropdown(selMateria.value));
  selFiltro.addEventListener('change', () => populateBlocoDropdown(selMateria.value, selFiltro.value, selBloco.value));
  selBloco.addEventListener('change', () => loadCycleFieldsFromSelection());
  selCycleNum.addEventListener('change', () => syncCycleInputs());
  [inpSeguros, inpDuvidas, inpErros].forEach((el) => el.addEventListener('input', updateCyclePreview));

  formCycle.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!currentCycleItem) return;
    const cNum = Number(selCycleNum.value);
    const cDef = window.ESTUDO_CONFIG.cycles.find((c) => c.num === cNum);
    if (!cDef) return;

    const seg = Math.max(0, Math.round(Number(inpSeguros.value || 0)));
    const duv = Math.max(0, Math.round(Number(inpDuvidas.value || 0)));
    const err = Math.max(0, Math.round(Number(inpErros.value || 0)));

    if (seg + duv + err === 0) {
      actions.toast('Informe pelo menos 1 questão (seguros, dúvida ou erros).', 'warning');
      return;
    }

    const submitBtn = document.getElementById('btn-cycle-submit');
    submitBtn.disabled = true;
    submitBtn.textContent = 'Salvando…';

    try {
      await actions.saveCycle({
        item: currentCycleItem,
        cycleNum: cNum,
        startCol: cDef.startCol,
        clear: false,
        data: {
          date: inpDate.value.trim(),
          seguros: seg,
          duvidas: duv,
          erros: err
        }
      });
      closeModal('modal-cycle');
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Salvar Lançamento';
    }
  });

  btnClear.addEventListener('click', async () => {
    if (!currentCycleItem) return;
    const cNum = Number(selCycleNum.value);
    const cDef = window.ESTUDO_CONFIG.cycles.find((c) => c.num === cNum);
    if (!cDef) return;

    btnClear.disabled = true;
    try {
      await actions.saveCycle({
        item: currentCycleItem,
        cycleNum: cNum,
        startCol: cDef.startCol,
        clear: true,
        data: { date: '', seguros: '', duvidas: '', erros: '' }
      });
      closeModal('modal-cycle');
    } finally {
      btnClear.disabled = false;
    }
  });

  // =========================================================================
  // Modal 2: Editar Sessão do Plano de Estudos
  // =========================================================================
  const formPlan = document.getElementById('form-plan');
  let currentPlanCtx = null;

  formPlan.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!currentPlanCtx) return;

    const btn = document.getElementById('btn-plan-submit');
    btn.disabled = true;
    btn.textContent = 'Salvando…';

    try {
      await actions.savePlanSession({
        ...currentPlanCtx,
        data: {
          activity: document.getElementById('plan-activity').value.trim(),
          questions: document.getElementById('plan-questions').value.trim(),
          time: document.getElementById('plan-time').value.trim(),
          checked: document.getElementById('plan-checked').checked
        }
      });
      closeModal('modal-plan');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Salvar Sessão';
    }
  });

  // =========================================================================
  // Modal 3: Configurações de Sincronização
  // =========================================================================
  document.getElementById('apps-script-preview').textContent = APPS_SCRIPT_CODE;

  document.getElementById('btn-copy-script').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(APPS_SCRIPT_CODE);
      actions.toast('Código Code.gs copiado para a área de transferência!', 'success');
    } catch {
      actions.toast('Selecione e copie o código manualmente no bloco abaixo.', 'warning');
    }
  });

  document.getElementById('form-settings').addEventListener('submit', (e) => {
    e.preventDefault();
    const url = document.getElementById('settings-script-url').value.trim();
    const secret = document.getElementById('settings-secret').value.trim();
    actions.saveSyncSettings({ appsScriptUrl: url, secret });
    closeModal('modal-settings');
  });

  document.getElementById('btn-test-connection').addEventListener('click', async () => {
    const btn = document.getElementById('btn-test-connection');
    const url = document.getElementById('settings-script-url').value.trim();
    const secret = document.getElementById('settings-secret').value.trim();
    btn.disabled = true;
    btn.textContent = 'Testando…';
    try {
      await actions.testSync(url, secret);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Testar conexão';
    }
  });

  document.getElementById('btn-export-csv').addEventListener('click', () => actions.exportCsv());
  document.getElementById('btn-discard-pending').addEventListener('click', () => {
    actions.discardPending();
    closeModal('modal-settings');
  });

  return {
    openCycleModal({ rowNumber, cycleNum } = {}) {
      const state = getState();
      const subjects = state.analytics?.subjectsSummary || [];
      const items = state.analytics?.enrichedItems || [];
      if (items.length === 0) return;

      selMateria.innerHTML = subjects
        .map((s) => `<option value="${s.sigla}">${s.sigla} — ${s.materia}</option>`)
        .join('');

      const target = rowNumber ? items.find((it) => it.rowNumber === rowNumber) : items[0];
      if (target) {
        selMateria.value = target.sigla;
        populateFilterDropdown(target.sigla, target.filtro);
        populateBlocoDropdown(target.sigla, target.filtro, target.bloco);
        loadCycleFieldsFromSelection(cycleNum || target.nextCycleNum || 1);
      }

      openModal('modal-cycle');
      setTimeout(() => inpSeguros.focus(), 60);
    },

    openPlanModal({ week, day, session }) {
      currentPlanCtx = { week, day, session };
      document.getElementById('modal-plan-title').textContent = `${week.label} · ${day.dayName} (Sessão ${session.sessionNum})`;
      document.getElementById('modal-plan-subtitle').textContent = `${day.date || 'Sem data'} · Aba "${session.sheetName.trim()}"`;
      document.getElementById('plan-activity').value = session.activity || '';
      document.getElementById('plan-questions').value = session.questions || '';
      document.getElementById('plan-time').value = session.time || '';
      document.getElementById('plan-checked').checked = Boolean(session.checked);
      openModal('modal-plan');
    },

    openSettingsModal() {
      const state = getState();
      document.getElementById('settings-script-url').value = state.settings.appsScriptUrl || '';
      document.getElementById('settings-secret').value = state.settings.secret || '';

      const banner = document.getElementById('settings-server-banner');
      if (state.writeConfiguredServer) {
        banner.textContent = `Escrita ativa via servidor Vercel (${state.writeModeServer === 'service_account' ? 'Google Service Account' : 'APPS_SCRIPT_URL'}). Você pode sobrescrever localmente abaixo se desejar.`;
        banner.classList.remove('hidden');
      } else {
        banner.classList.add('hidden');
      }

      const pendingCount = Object.keys(state.pendingOps || {}).length;
      const discardBtn = document.getElementById('btn-discard-pending');
      if (pendingCount > 0) {
        discardBtn.classList.remove('hidden');
        discardBtn.textContent = `Descartar fila local (${pendingCount})`;
      } else {
        discardBtn.classList.add('hidden');
      }

      openModal('modal-settings');
    }
  };
}

function openModal(id) {
  const el = document.getElementById(id);
  if (!el) return;
  el.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function closeModal(id) {
  const el = document.getElementById(id);
  if (!el) return;
  el.classList.add('hidden');
  if (document.querySelectorAll('.modal-backdrop:not(.hidden)').length === 0) {
    document.body.style.overflow = '';
  }
}
