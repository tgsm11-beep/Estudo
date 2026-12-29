import { APPS_SCRIPT_CODE } from './apps-script-code.js';
import { formatPct } from './charts.js';
import { MAX_GOAL_WEEKS, computeStudyGoal, normalizeStudyGoal } from './goal.js';
import { colIndexToLetter, formatDateBR } from './parser.js';
import {
  buildMentorshipReportHtml,
  loadMentorNotes,
  saveMentorNotes,
  triggerMentorshipPdfPrint
} from './pdf-report.js';
import {
  buildSyllabusTree,
  computeSyllabusDiff,
  editorTextToSubjects,
  estimateScheduleFromDailyTime,
  generateStudyPlanWeeks,
  slugifyProfileId,
  subjectsToEditorText
} from './planner.js';
import {
  downloadFile,
  isBuiltinProfile,
  loadSyllabusDraft,
  parseEditalPdfFile,
  parseEditalTextRemote,
  saveSyllabusDraft
} from './sync.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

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

  function getRawItems() {
    const a = getState().analytics;
    return a?.rawEnrichedItems || a?.enrichedItems || [];
  }

  function findMatchingItem() {
    const items = getRawItems();
    const sigla = selMateria.value;
    const filtro = selFiltro.value;
    const bloco = selBloco.value;
    return (
      items.find((it) => it.sigla === sigla && it.filtro === filtro && it.bloco === bloco) ||
      items.find((it) => it.sigla === sigla && it.filtro === filtro) ||
      null
    );
  }

  function populateFilterDropdown(sigla, preferredFiltro) {
    const items = getRawItems().filter((it) => it.sigla === sigla);
    const uniqueFilters = [...new Set(items.map((it) => it.filtro))];
    selFiltro.innerHTML = uniqueFilters
      .map((f) => `<option value="${f.replace(/"/g, '&quot;')}">${escapeHtml(f)}</option>`)
      .join('');
    if (preferredFiltro && uniqueFilters.includes(preferredFiltro)) {
      selFiltro.value = preferredFiltro;
    }
    populateBlocoDropdown(sigla, selFiltro.value, selBloco.value);
  }

  function populateBlocoDropdown(sigla, filtro, preferredBloco) {
    const matching = getRawItems().filter(
      (it) => it.sigla === sigla && it.filtro === filtro
    );
    const isEnxuto = (getState().analytics?.structureMode || window.ESTUDO_CONFIG?.studyGoal?.structureMode) === 'enxuto';
    const blocoFieldWrap = selBloco?.closest('.form-field');
    if (blocoFieldWrap) {
      blocoFieldWrap.classList.toggle('hidden', isEnxuto);
    }
    const blocos = matching.map((m) => m.bloco);
    selBloco.innerHTML = blocos
      .map((b) => `<option value="${escapeHtml(b)}">${isEnxuto ? 'Bloco único' : `Bloco ${escapeHtml(b)}`}</option>`)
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
  // Modal 3: Ajustar Meta de Estudo
  // =========================================================================
  const formGoal = document.getElementById('form-goal');
  const inpGoalStart = document.getElementById('goal-start-date');
  const inpGoalWeeks = document.getElementById('goal-target-weeks');
  const chkGoalAutoWeeks = document.getElementById('goal-auto-weeks');
  const inpGoalDays = document.getElementById('goal-days-week');
  const inpGoalHours = document.getElementById('goal-hours-day');
  const inpGoalMinQ = document.getElementById('goal-min-question');
  const selGoalStructure = document.getElementById('goal-structure-mode');
  const inpGoalBlockMin = document.getElementById('goal-block-minutes');
  const boxGoalReduceConfirm = document.getElementById('goal-reduce-confirm');
  const txtGoalReduceDesc = document.getElementById('goal-reduce-desc');
  const chkGoalConfirmReduce = document.getElementById('goal-confirm-reduce-chk');
  const btnGoalCreateLegend = document.getElementById('btn-goal-create-legend');

  let goalModalInitialStructure = 'completo';

  function readGoalForm() {
    return normalizeStudyGoal({
      startDate: inpGoalStart.value,
      targetWeeks: inpGoalWeeks.value,
      daysPerWeek: inpGoalDays.value,
      hoursPerDay: inpGoalHours.value,
      minutesPerQuestion: inpGoalMinQ.value,
      structureMode: selGoalStructure?.value || 'completo',
      blockMinutes: inpGoalBlockMin?.value || 75,
      autoWeeks: Boolean(chkGoalAutoWeeks?.checked)
    });
  }

  const goalModalPresets = document.querySelectorAll('[data-goal-modal-preset]');
  const goalBlockMinChips = document.querySelectorAll('[data-goal-block-min]');

  function syncGoalModalPresetChips(weeks) {
    const val = Number(weeks);
    goalModalPresets.forEach((btn) => {
      btn.classList.toggle('is-active', Number(btn.dataset.goalModalPreset) === val);
    });
  }

  function syncGoalBlockMinChips(mins) {
    const val = Number(mins);
    goalBlockMinChips.forEach((btn) => {
      btn.classList.toggle('is-active', Number(btn.dataset.goalBlockMin) === val);
    });
  }

  function needsReduceConfirmation(draft, preview) {
    const hasSheetBC = (preview?.structure?.sheetBCTotal || 0) > 0;
    return draft.structureMode === 'enxuto' && goalModalInitialStructure !== 'enxuto' && hasSheetBC;
  }

  function updateGoalPreview() {
    const state = getState();
    const draft = readGoalForm();
    const preview = computeStudyGoal(state.analytics, draft, state.controle?.semFiltroMap);

    if (chkGoalAutoWeeks?.checked && inpGoalWeeks) {
      inpGoalWeeks.value = String(preview.goal.targetWeeks);
      inpGoalWeeks.readOnly = true;
    } else if (inpGoalWeeks) {
      inpGoalWeeks.readOnly = false;
    }

    syncGoalModalPresetChips(preview.goal.targetWeeks);
    syncGoalBlockMinChips(preview.goal.blockMinutes);

    const showReduceConfirm = needsReduceConfirmation(draft, preview);
    if (boxGoalReduceConfirm) {
      boxGoalReduceConfirm.classList.toggle('hidden', !showReduceConfirm);
      if (showReduceConfirm && txtGoalReduceDesc) {
        const hist = preview.structure.sheetBCWithHistory;
        const empty = preview.structure.sheetBCEmpty;
        txtGoalReduceDesc.textContent =
          `Sua planilha possui ${preview.structure.sheetBCTotal} bloco(s) B/C (${hist} com histórico preservado e ${empty} sem lançamentos). Nenhum lançamento existente nem a área BX:CF serão alterados.`;
      }
    }

    const blocksEl = document.getElementById('goal-preview-blocks');
    if (blocksEl) {
      const modeTag = preview.goal.structureMode === 'enxuto' ? 'Enxuto' : 'A/B/C';
      blocksEl.textContent = `${preview.counts.totalBlocks} blocos (${modeTag}) · ${preview.counts.remainingBlocks} rest.`;
    }
    const paceEl = document.getElementById('goal-preview-pace');
    if (paceEl) {
      paceEl.textContent =
        `${preview.pace.blocksPerStudyDay.toFixed(2).replace('.', ',')} bl/dia · ${preview.pace.blocksPerWeek.toFixed(1).replace('.', ',')} bl/sem`;
    }
    const endEl = document.getElementById('goal-preview-end');
    if (endEl) {
      endEl.textContent = `${preview.goal.targetWeeks} sem. · ${preview.timeline.endDateBR}`;
    }
    const hoursEl = document.getElementById('goal-preview-hours');
    if (hoursEl) {
      hoursEl.textContent =
        `${Math.round(preview.pace.hoursNeeded)}h / ${Math.round(preview.pace.hoursAvailable)}h (${preview.feasibility.label})`;
    }

    return { draft, preview };
  }

  goalModalPresets.forEach((btn) => {
    btn.addEventListener('click', () => {
      const w = Number(btn.dataset.goalModalPreset);
      if (Number.isFinite(w) && inpGoalWeeks) {
        if (chkGoalAutoWeeks) chkGoalAutoWeeks.checked = false;
        inpGoalWeeks.readOnly = false;
        inpGoalWeeks.value = String(w);
        updateGoalPreview();
      }
    });
  });

  goalBlockMinChips.forEach((btn) => {
    btn.addEventListener('click', () => {
      const mins = Number(btn.dataset.goalBlockMin);
      if (Number.isFinite(mins) && inpGoalBlockMin) {
        inpGoalBlockMin.value = String(mins);
        updateGoalPreview();
      }
    });
  });

  [
    inpGoalStart,
    inpGoalWeeks,
    chkGoalAutoWeeks,
    inpGoalDays,
    inpGoalHours,
    inpGoalMinQ,
    selGoalStructure,
    inpGoalBlockMin
  ].forEach((el) => {
    el?.addEventListener('input', updateGoalPreview);
    el?.addEventListener('change', updateGoalPreview);
  });

  btnGoalCreateLegend?.addEventListener('click', async () => {
    const prevText = btnGoalCreateLegend.textContent;
    btnGoalCreateLegend.disabled = true;
    btnGoalCreateLegend.textContent = 'Atualizando planilha…';
    try {
      await actions.createBlocksLegendSheet();
    } finally {
      btnGoalCreateLegend.disabled = false;
      btnGoalCreateLegend.textContent = prevText;
    }
  });

  formGoal?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const { draft, preview } = updateGoalPreview();
    const requireConfirm = needsReduceConfirmation(draft, preview);
    if (requireConfirm && !chkGoalConfirmReduce?.checked) {
      actions.toast(
        'Marque a caixa de confirmação para reduzir de Padrão (A/B/C) para Enxuto preservando seu histórico.',
        'warning'
      );
      chkGoalConfirmReduce?.focus();
      return;
    }

    const submitBtn = document.getElementById('btn-goal-submit');
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Salvando…';
    }
    try {
      await actions.saveGoal(
        { ...draft, targetWeeks: preview.goal.targetWeeks },
        {
          confirmReduce: Boolean(chkGoalConfirmReduce?.checked),
          previousStructureMode: goalModalInitialStructure
        }
      );
      closeModal('modal-goal');
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Salvar Meta';
      }
    }
  });

  document.getElementById('btn-goal-reset')?.addEventListener('click', () => {
    actions.resetGoal();
    closeModal('modal-goal');
  });

  // =========================================================================
  // Modal 3b: Lançar Horas de Estudo Executadas
  // =========================================================================
  const formHours = document.getElementById('form-hours');
  const inpHoursDate = document.getElementById('hours-date');
  const selHoursTipo = document.getElementById('hours-tipo');
  const selHoursMateria = document.getElementById('hours-materia');
  const wrapHoursCustomMateria = document.getElementById('hours-materia-custom-wrap');
  const inpHoursCustomMateria = document.getElementById('hours-materia-custom');
  const inpHoursConteudo = document.getElementById('hours-conteudo');
  const inpHoursDuration = document.getElementById('hours-duration');
  const selHoursUnit = document.getElementById('hours-unit');
  const inpHoursObs = document.getElementById('hours-observacao');

  function getHoursModalMinutes() {
    const raw = Number(String(inpHoursDuration?.value || '').replace(',', '.'));
    if (!Number.isFinite(raw) || raw <= 0) return 0;
    return selHoursUnit?.value === 'h' ? Math.round(raw * 60) : Math.round(raw);
  }

  function updateHoursPreview() {
    const mins = getHoursModalMinutes();
    const hrs = mins / 60;
    const durEl = document.getElementById('hours-preview-duration');
    const wkEl = document.getElementById('hours-preview-week');

    if (durEl) {
      durEl.textContent = `${mins} min (${hrs.toFixed(2).replace('.', ',')}h)`;
    }
    if (wkEl) {
      const state = getState();
      const summary = state.hoursSummary;
      if (summary && summary.weeklyTargetHours > 0) {
        const projected = summary.weekHours + hrs;
        wkEl.textContent = `${projected.toFixed(1).replace('.', ',')}h / ${summary.weeklyTargetHours.toFixed(1).replace('.', ',')}h`;
      } else {
        wkEl.textContent = `${hrs.toFixed(1).replace('.', ',')}h`;
      }
    }
  }

  selHoursMateria?.addEventListener('change', () => {
    const isCustom = selHoursMateria.value === '__custom__';
    wrapHoursCustomMateria?.classList.toggle('hidden', !isCustom);
    if (inpHoursCustomMateria) {
      inpHoursCustomMateria.required = isCustom;
      if (isCustom) inpHoursCustomMateria.focus();
    }
  });

  [inpHoursDuration, selHoursUnit].forEach((el) => {
    el?.addEventListener('input', updateHoursPreview);
    el?.addEventListener('change', updateHoursPreview);
  });

  document.querySelectorAll('[data-hours-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mins = Number(btn.dataset.hoursPreset || 0);
      if (!mins || !inpHoursDuration || !selHoursUnit) return;
      if (selHoursUnit.value === 'h') {
        inpHoursDuration.value = String(Math.round((mins / 60) * 100) / 100);
      } else {
        inpHoursDuration.value = String(mins);
      }
      updateHoursPreview();
    });
  });

  formHours?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const mins = getHoursModalMinutes();
    if (mins <= 0 || mins > 1440) {
      actions.toast('Informe um tempo válido (entre 1 minuto e 24 horas).', 'warning');
      inpHoursDuration?.focus();
      return;
    }

    const materia =
      selHoursMateria?.value === '__custom__'
        ? (inpHoursCustomMateria?.value || '').trim()
        : (selHoursMateria?.value || '').trim();
    if (!materia) {
      actions.toast('Informe a matéria estudada.', 'warning');
      return;
    }

    const conteudo = (inpHoursConteudo?.value || '').trim();
    if (!conteudo) {
      actions.toast('Descreva o conteúdo trabalhado.', 'warning');
      inpHoursConteudo?.focus();
      return;
    }

    const btn = document.getElementById('btn-hours-submit');
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Salvando…';
    }
    try {
      await actions.saveHoursEntry({
        date: inpHoursDate?.value || new Date().toISOString().slice(0, 10),
        materia,
        conteudo,
        tipo: selHoursTipo?.value || 'Teoria/PDF',
        minutos: mins,
        horas: Math.round((mins / 60) * 100) / 100,
        observacao: (inpHoursObs?.value || '').trim()
      });
      closeModal('modal-hours');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Salvar Horas';
      }
    }
  });

  // =========================================================================
  // Modal 4: Configurações de Sincronização & Perfis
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

  function renderSheetHealthReport(report) {
    const box = document.getElementById('sheet-health-result');
    const btnRepair = document.getElementById('btn-repair-sheet-health');
    if (!box) return;
    if (!report) {
      box.classList.add('hidden');
      box.innerHTML = '';
      btnRepair?.classList.add('hidden');
      return;
    }

    const healthy = Boolean(report.healthy);
    box.classList.remove('hidden', 'is-ok', 'is-warn');
    box.classList.add(healthy ? 'is-ok' : 'is-warn');

    const sheetsWithErrors = Array.isArray(report.sheetsWithErrors) ? report.sheetsWithErrors : [];
    const sourceLabel = report.source === 'apps_script' ? 'Apps Script (planilha completa)' : 'Leitura CSV local';
    const localeBadge = report.locale ? `<span class="badge badge-neutral">${escapeHtml(report.locale)}</span>` : '';
    const orphanBadge =
      Number(report.orphanHeaders || 0) > 0
        ? `<span class="badge badge-warning">${report.orphanHeaders} cabeçalho(s) órfão(s)</span>`
        : '';

    const sheetsHtml = sheetsWithErrors
      .map((sh) => {
        const tokensHtml = Object.entries(sh.errorsByType || {})
          .map(([tok, cnt]) => `<span class="badge badge-danger">${escapeHtml(tok)}: ${cnt}</span>`)
          .join('');
        const cellsHtml = (sh.sampleCells || [])
          .slice(0, 15)
          .map(
            (c) =>
              `<span class="sheet-health-cell-chip" title="${escapeHtml(c.formula || c.value)}">${escapeHtml(c.a1)} (${escapeHtml(c.value)})</span>`
          )
          .join('');
        const extraCount = Math.max(0, (sh.errorCount || 0) - Math.min(15, (sh.sampleCells || []).length));
        return `
          <div class="sheet-health-sheet-card">
            <div class="sheet-health-sheet-head">
              <strong>${escapeHtml(sh.sheetName)}</strong>
              <div class="sheet-health-tokens">${tokensHtml}</div>
            </div>
            <div class="sheet-health-cells">
              ${cellsHtml}
              ${extraCount > 0 ? `<span class="field-hint">+${extraCount} célula(s)</span>` : ''}
            </div>
          </div>
        `;
      })
      .join('');

    const noticeHtml = report.remoteNotice
      ? `<p class="field-hint" style="margin:0;">Aviso Apps Script: ${escapeHtml(report.remoteNotice)}</p>`
      : '';

    box.innerHTML = `
      <div class="sheet-health-head">
        <div>
          <strong>${healthy ? '✓ Planilha saudável' : `⚠ ${report.totalErrors} erro(s) de fórmula`}</strong>
          <span class="field-hint"> · ${report.sheetsScanned || 0} aba(s) verificada(s) · ${escapeHtml(sourceLabel)}</span>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          ${localeBadge}
          ${orphanBadge}
        </div>
      </div>
      <p style="margin:0;">${escapeHtml(report.summary || '')}</p>
      ${noticeHtml}
      ${sheetsHtml ? `<div class="sheet-health-list">${sheetsHtml}</div>` : ''}
    `;

    if (btnRepair) {
      const showRepair = Boolean(report.canRepair && (!healthy || report.repaired === false));
      btnRepair.classList.toggle('hidden', !showRepair);
    }
  }

  document.getElementById('btn-check-sheet-health')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Verificando…';
    try {
      const report = await actions.checkSheetHealth();
      renderSheetHealthReport(report);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Verificar saúde da planilha';
    }
  });

  document.getElementById('btn-repair-sheet-health')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Corrigindo…';
    try {
      const report = await actions.repairSheetHealth();
      if (report) renderSheetHealthReport(report);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Corrigir fórmulas e sincronizar abas';
    }
  });

  function renderStudentModeSection() {
    const state = getState();
    const session = window.ESTUDO_STUDENT_SESSION || null;
    const cfg = window.ESTUDO_CONFIG || {};
    const allProfiles = Object.values(window.ESTUDO_ALL_PROFILES || window.ESTUDO_PROFILES || {});

    const badge = document.getElementById('student-mode-badge');
    const activeCard = document.getElementById('student-session-active');
    const formWrap = document.getElementById('student-session-form-wrap');
    const nameEl = document.getElementById('student-session-name');
    const lockBadge = document.getElementById('student-session-lock-badge');
    const tokenBadge = document.getElementById('student-session-token-badge');
    const coursesEl = document.getElementById('student-session-courses');

    if (session) {
      if (badge) {
        badge.textContent = 'Modo Aluno Ativo';
        badge.className = 'badge badge-success';
      }
      activeCard?.classList.remove('hidden');
      formWrap?.classList.add('hidden');

      if (nameEl) {
        nameEl.textContent = session.studentName || state.studentName || session.studentId || 'Aluno';
      }
      lockBadge?.classList.toggle('hidden', !cfg.lockProfile);
      tokenBadge?.classList.toggle('hidden', !session.studentToken);

      if (coursesEl) {
        const labels = (session.allowedProfiles || []).map((id) => {
          const p = window.ESTUDO_PROFILES?.[id] || window.ESTUDO_ALL_PROFILES?.[id];
          return (p?.appTitle || id).replace(/^Painel de Estudo\s*[—–-]\s*/i, '');
        });
        coursesEl.textContent = `Cursos autorizados: ${labels.join(', ') || '—'}`;
      }
    } else {
      if (badge) {
        badge.textContent = 'Modo Livre';
        badge.className = 'badge badge-neutral';
      }
      activeCard?.classList.add('hidden');
      formWrap?.classList.remove('hidden');
    }

    const inpName = document.getElementById('student-local-name');
    if (inpName) {
      inpName.value = session?.studentName || state.studentName || cfg.studentName || '';
    }
    const chkLock = document.getElementById('student-local-lock');
    if (chkLock) {
      chkLock.checked = session ? Boolean(session.lockProfile) : true;
    }
    const tokenInput = document.getElementById('student-token-input');
    if (tokenInput) {
      tokenInput.value = '';
    }

    const checklist = document.getElementById('student-local-profiles');
    if (checklist) {
      const selectedIds = new Set(
        session?.allowedProfiles?.length ? session.allowedProfiles : [cfg.id || 'trt-rs']
      );
      checklist.innerHTML = allProfiles
        .map((p) => {
          const label = (p.appTitle || p.id).replace(/^Painel de Estudo\s*[—–-]\s*/i, '');
          const checked = selectedIds.has(p.id) ? 'checked' : '';
          return `
            <label class="student-profile-chip">
              <input type="checkbox" value="${escapeHtml(p.id)}" ${checked}>
              <span>${escapeHtml(label)}</span>
              <code style="font-size:0.72rem;opacity:0.7;">${escapeHtml(p.id)}</code>
            </label>
          `;
        })
        .join('');
    }
  }

  document.getElementById('btn-switch-student')?.addEventListener('click', () => {
    const formWrap = document.getElementById('student-session-form-wrap');
    if (!formWrap) return;
    const isNowHidden = formWrap.classList.toggle('hidden');
    if (!isNowHidden) {
      document.getElementById('student-token-input')?.focus();
    }
  });

  document.getElementById('btn-exit-student')?.addEventListener('click', () => {
    actions.exitStudentSession();
  });

  document.getElementById('btn-student-token-login')?.addEventListener('click', async () => {
    const inp = document.getElementById('student-token-input');
    const btn = document.getElementById('btn-student-token-login');
    const token = (inp?.value || '').trim();
    if (!token) {
      actions.toast('Informe o código/token do aluno para autenticar.', 'warning');
      inp?.focus();
      return;
    }
    btn.disabled = true;
    btn.textContent = 'Validando…';
    try {
      await actions.loginStudentByToken(token);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Entrar com código';
    }
  });

  document.getElementById('btn-student-local-activate')?.addEventListener('click', () => {
    const studentName = (document.getElementById('student-local-name')?.value || '').trim();
    const lockProfile = Boolean(document.getElementById('student-local-lock')?.checked);
    const checkedBoxes = Array.from(
      document.querySelectorAll('#student-local-profiles input[type="checkbox"]:checked')
    );
    const allowedProfiles = checkedBoxes.map((el) => el.value).filter(Boolean);
    if (allowedProfiles.length === 0) {
      actions.toast('Selecione pelo menos um curso autorizado para o aluno.', 'warning');
      return;
    }
    actions.activateLocalStudentSession({ studentName, allowedProfiles, lockProfile });
  });

  function renderProfilesList() {
    const container = document.getElementById('profiles-list');
    if (!container) return;
    const profiles = Object.values(window.ESTUDO_PROFILES || {});
    const activeId = window.ESTUDO_CONFIG?.id;
    const isStudentSession = Boolean(window.ESTUDO_STUDENT_SESSION);
    const isLockedStudent = Boolean(isStudentSession && window.ESTUDO_CONFIG?.lockProfile);

    const adminActions = document.getElementById('profiles-admin-actions');
    const importWrap = document.getElementById('profiles-import-wrap');
    const descEl = document.getElementById('profiles-section-desc');

    adminActions?.classList.toggle('hidden', isLockedStudent);
    importWrap?.classList.toggle('hidden', isLockedStudent);
    if (descEl) {
      descEl.innerHTML = isLockedStudent
        ? 'Curso exclusivo ativo para este aluno. Para alterar cursos ou trocar de aluno, use <strong>Trocar aluno</strong> ou <strong>Sair</strong> na seção acima.'
        : 'Alterne entre concursos no seletor do topo ou via URL (<code>?perfil=id</code>). Crie um novo cronograma + planilha do zero ou importe um JSON abaixo.';
    }

    container.innerHTML = profiles
      .map((p) => {
        const isActive = p.id === activeId;
        const builtin = isBuiltinProfile(p.id);
        return `
          <div class="profile-row ${isActive ? 'is-active' : ''}">
            <div class="profile-row-info">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <strong>${escapeHtml(p.appTitle || p.id)}</strong>
                <code style="font-size:0.75rem;">${escapeHtml(p.id)}</code>
                ${isActive ? '<span class="badge badge-success">Ativo</span>' : ''}
                ${isLockedStudent && isActive ? '<span class="badge badge-warning">Exclusivo</span>' : ''}
                ${builtin ? '<span class="badge badge-neutral">Padrão</span>' : ''}
              </div>
              <small class="field-hint">Planilha: <code>${escapeHtml((p.spreadsheetId || '').slice(0, 18))}…</code> · Modo: ${escapeHtml(p.mode || 'cycles_matrix')}</small>
            </div>
            <div class="profile-row-actions">
              ${!isActive && !isLockedStudent ? `<button type="button" class="btn btn-secondary btn-xs" data-open-profile="${escapeHtml(p.id)}">Abrir</button>` : ''}
              ${!builtin && !isStudentSession ? `<button type="button" class="btn btn-danger-ghost btn-xs" data-remove-profile="${escapeHtml(p.id)}">Remover</button>` : ''}
            </div>
          </div>
        `;
      })
      .join('');

    container.querySelectorAll('[data-open-profile]').forEach((btn) => {
      btn.addEventListener('click', () => actions.switchProfile(btn.dataset.openProfile));
    });
    container.querySelectorAll('[data-remove-profile]').forEach((btn) => {
      btn.addEventListener('click', () => {
        actions.deleteProfile(btn.dataset.removeProfile);
        renderProfilesList();
        renderStudentModeSection();
      });
    });
  }

  document.getElementById('btn-copy-profile-json')?.addEventListener('click', async () => {
    const cfg = window.ESTUDO_CONFIG;
    const exportObj = {
      id: `${cfg.id}-copia`,
      appTitle: cfg.appTitle,
      appSubtitle: cfg.appSubtitle,
      spreadsheetId: cfg.spreadsheetId,
      sheetName: cfg.sheetName,
      mode: cfg.mode || 'cycles_matrix',
      sheets: cfg.sheets,
      columns: cfg.columns,
      cycles: cfg.cycles,
      studyGoal: cfg.studyGoal,
      thresholds: cfg.thresholds,
      apiBase: cfg.apiBase || '/api',
      appsScriptUrl: ''
    };
    const json = JSON.stringify(exportObj, null, 2);
    try {
      await navigator.clipboard.writeText(json);
      actions.toast('JSON do perfil atual copiado! Altere id, spreadsheetId e gids para criar um novo.', 'success');
    } catch {
      document.getElementById('profile-import-json').value = json;
      actions.toast('JSON preenchido no campo abaixo para você copiar ou editar.', 'info');
    }
  });

  document.getElementById('btn-import-profile')?.addEventListener('click', () => {
    const textarea = document.getElementById('profile-import-json');
    const rawText = (textarea?.value || '').trim();
    if (!rawText) {
      actions.toast('Cole o JSON do perfil antes de adicionar.', 'warning');
      return;
    }
    try {
      const parsed = JSON.parse(rawText);
      actions.importProfile(parsed);
    } catch (err) {
      actions.toast(`JSON inválido: ${err instanceof Error ? err.message : 'verifique a sintaxe'}`, 'danger');
    }
  });

  document.getElementById('btn-export-pdf-settings')?.addEventListener('click', () => {
    closeModal('modal-settings');
    actions.openPdfReportModal();
  });
  document.getElementById('btn-export-csv').addEventListener('click', () => actions.exportCsv());
  document.getElementById('btn-discard-pending').addEventListener('click', () => {
    actions.discardPending();
    closeModal('modal-settings');
  });

  document.getElementById('btn-open-syllabus-settings')?.addEventListener('click', () => {
    closeModal('modal-settings');
    actions.openSyllabusModal();
  });

  document.getElementById('btn-open-wizard-settings')?.addEventListener('click', () => {
    closeModal('modal-settings');
    actions.openCreatePlanModal();
  });

  // =========================================================================
  // Modal 4b: Editor de Cronograma / Edital em Tempo Real (#modal-syllabus)
  // =========================================================================
  const sylExpanded = new Set();
  let sylActiveTab = 'visual'; // 'visual' | 'batch'
  let sylAddingTopicFor = null; // subject.key
  let sylEditingTarget = null;  // { type: 'materia'|'topico', key, materia, sigla, topico }
  let sylPendingConfirm = null; // { targetType, materia, topico, blocksWithHistory, totalBlocks }

  const sylSearchInp = document.getElementById('syl-search');
  const sylNewSubjForm = document.getElementById('form-syl-new-subject');
  const sylBatchText = document.getElementById('syl-batch-text');
  const sylBatchBlocks = document.getElementById('syl-batch-blocks');
  const sylSyncBatchBtn = document.getElementById('btn-syl-sync-batch');

  function setSyllabusTab(tab) {
    sylActiveTab = tab === 'batch' ? 'batch' : 'visual';
    document.querySelectorAll('[data-syl-tab]').forEach((btn) => {
      const active = btn.dataset.sylTab === sylActiveTab;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    document.getElementById('syl-panel-visual')?.classList.toggle('hidden', sylActiveTab !== 'visual');
    document.getElementById('syl-panel-batch')?.classList.toggle('hidden', sylActiveTab !== 'batch');
    if (sylActiveTab === 'batch') updateSyllabusBatchPreview();
  }

  document.querySelectorAll('[data-syl-tab]').forEach((btn) => {
    btn.addEventListener('click', () => setSyllabusTab(btn.dataset.sylTab));
  });

  function renderSyllabusConfirmBox() {
    const box = document.getElementById('syl-confirm-box');
    if (!box) return;
    if (!sylPendingConfirm) {
      box.classList.add('hidden');
      box.innerHTML = '';
      return;
    }

    const c = sylPendingConfirm;
    const label =
      c.targetType === 'materia'
        ? `a matéria "${c.materia}"`
        : `o tópico "${c.topico}" (${c.materia})`;
    const hasHist = c.blocksWithHistory > 0;

    box.innerHTML = `
      <div class="syl-confirm-text">
        <strong>Confirmar remoção de ${escapeHtml(label)}</strong>
        <p>${
          hasHist
            ? `Este item possui <strong>${c.blocksWithHistory} bloco(s) com lançamentos de questões</strong> (de ${c.totalBlocks} bloco(s)). Você pode remover apenas os blocos vazios ou excluir tudo (sem afetar BX:CF).`
            : `Serão limpos ${c.totalBlocks} bloco(s) sem lançamentos em "Registro de Questões" (a área BX:CF permanece intacta).`
        }</p>
      </div>
      <div class="syl-confirm-actions">
        ${
          hasHist
            ? `<button type="button" class="btn btn-secondary btn-xs" id="btn-syl-confirm-empty">Remover só blocos vazios</button>
               <button type="button" class="btn btn-danger btn-xs" id="btn-syl-confirm-force">Excluir com histórico</button>`
            : `<button type="button" class="btn btn-danger btn-xs" id="btn-syl-confirm-force">Confirmar remoção</button>`
        }
        <button type="button" class="btn btn-ghost btn-xs" id="btn-syl-confirm-cancel">Cancelar</button>
      </div>
    `;
    box.classList.remove('hidden');

    box.querySelector('#btn-syl-confirm-cancel')?.addEventListener('click', () => {
      sylPendingConfirm = null;
      renderSyllabusConfirmBox();
    });
    box.querySelector('#btn-syl-confirm-empty')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = 'Removendo…';
      const target = sylPendingConfirm;
      sylPendingConfirm = null;
      renderSyllabusConfirmBox();
      await actions.deleteSyllabusItem({
        targetType: target.targetType,
        materia: target.materiaRaw || target.materia,
        sigla: target.sigla || '',
        topico: target.topico,
        onlyEmpty: true,
        force: false
      });
    });
    box.querySelector('#btn-syl-confirm-force')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = 'Excluindo…';
      const target = sylPendingConfirm;
      sylPendingConfirm = null;
      renderSyllabusConfirmBox();
      await actions.deleteSyllabusItem({
        targetType: target.targetType,
        materia: target.materiaRaw || target.materia,
        sigla: target.sigla || '',
        topico: target.topico,
        force: true,
        onlyEmpty: false
      });
    });
  }

  function renderSyllabusVisualList() {
    const state = getState();
    const listEl = document.getElementById('syl-subjects-list');
    const subEl = document.getElementById('syl-modal-subtitle');
    const pendingBanner = document.getElementById('syl-pending-banner');
    const pendingLabel = document.getElementById('syl-pending-label');
    if (!listEl) return;

    const items = getRawItems();
    const tree = buildSyllabusTree(items);
    const totalTopics = tree.reduce((s, m) => s + m.topics.length, 0);
    const totalBlocks = tree.reduce((s, m) => s + m.totalBlocks, 0);

    if (subEl) {
      subEl.textContent = `Perfil ativo: ${window.ESTUDO_CONFIG?.id || 'trt-rs'} · ${tree.length} matérias · ${totalTopics} tópicos · ${totalBlocks} blocos (C1) — área BX:CF protegida.`;
    }

    const pendingCount = (state.pendingSyllabusOps || []).length;
    if (pendingBanner && pendingLabel) {
      pendingBanner.classList.toggle('hidden', pendingCount === 0);
      pendingLabel.textContent = `${pendingCount} alteração(ões) do edital salva(s) localmente aguardando envio à planilha.`;
    }

    const q = (sylSearchInp?.value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();

    const filtered = tree
      .map((subj) => {
        if (!q) return subj;
        const normMat = `${subj.sigla} ${subj.materia}`
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase();
        if (normMat.includes(q)) return subj;
        const matchingTopics = subj.topics.filter((t) =>
          t.topico
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .includes(q)
        );
        if (matchingTopics.length > 0) return { ...subj, topics: matchingTopics };
        return null;
      })
      .filter(Boolean);

    if (filtered.length === 0) {
      listEl.innerHTML = `<div class="hours-empty-state"><p>${
        q
          ? 'Nenhuma matéria ou tópico corresponde ao filtro.'
          : 'Nenhuma matéria cadastrada ainda. Clique em "+ Nova Matéria" ou importe em lote.'
      }</p></div>`;
      return;
    }

    listEl.innerHTML = filtered
      .map((subj) => {
        const isOpen = Boolean(q) || sylExpanded.has(subj.key);
        const isEditingSubj =
          sylEditingTarget && sylEditingTarget.type === 'materia' && sylEditingTarget.key === subj.key;
        const isAddingTopic = sylAddingTopicFor === subj.key;

        const editSubjHtml = isEditingSubj
          ? `
            <form class="syl-inline-edit" data-syl-rename-subj-form="${escapeHtml(subj.key)}">
              <input type="text" name="newMateria" value="${escapeHtml(subj.materia)}" placeholder="Novo nome da matéria" maxlength="140" required>
              <input type="text" name="newSigla" value="${escapeHtml(subj.sigla)}" placeholder="Sigla" maxlength="8" style="max-width:90px;">
              <button type="submit" class="btn btn-primary btn-xs">Salvar</button>
              <button type="button" class="btn btn-ghost btn-xs" data-syl-cancel-inline="1">Cancelar</button>
            </form>
          `
          : '';

        const addTopicHtml = isAddingTopic
          ? `
            <form class="syl-inline-form syl-inline-topic-form" data-syl-add-topic-form="${escapeHtml(subj.key)}">
              <div class="syl-inline-topic-grid">
                <textarea name="topics" rows="2" placeholder="Digite 1 ou mais tópicos (um por linha)…" required></textarea>
                <select name="blocksMode">
                  <option value="abc">Blocos A, B e C</option>
                  <option value="single">Enxuto (1 bloco)</option>
                </select>
              </div>
              <div class="settings-actions-row" style="margin-top:6px;">
                <button type="button" class="btn btn-ghost btn-xs" data-syl-cancel-inline="1">Cancelar</button>
                <button type="submit" class="btn btn-primary btn-xs">Adicionar Tópico(s)</button>
              </div>
            </form>
          `
          : '';

        const topicsHtml = isOpen
          ? `
            <div class="syl-topics-body">
              ${addTopicHtml}
              ${subj.topics
                .map((t) => {
                  const isEditingTopic =
                    sylEditingTarget &&
                    sylEditingTarget.type === 'topico' &&
                    sylEditingTarget.subjectKey === subj.key &&
                    sylEditingTarget.key === t.key;

                  if (isEditingTopic) {
                    return `
                      <div class="syl-topic-row">
                        <form class="syl-inline-edit" style="width:100%;" data-syl-rename-topic-form="${escapeHtml(subj.key)}" data-old-topic="${escapeHtml(t.topico)}">
                          <input type="text" name="newTopico" value="${escapeHtml(t.topico)}" maxlength="260" required>
                          <button type="submit" class="btn btn-primary btn-xs">Salvar</button>
                          <button type="button" class="btn btn-ghost btn-xs" data-syl-cancel-inline="1">Cancelar</button>
                        </form>
                      </div>
                    `;
                  }

                  return `
                    <div class="syl-topic-row">
                      <div class="syl-topic-info">
                        <span class="syl-topic-name">${escapeHtml(t.topico)}</span>
                        <span class="syl-topic-meta">
                          <span class="badge badge-neutral">${t.blocos.length} bl.</span>
                          ${t.totalQuestions > 0 ? `<span class="badge badge-info">${t.totalQuestions} q.</span>` : ''}
                        </span>
                      </div>
                      <div class="syl-row-actions">
                        <button type="button" class="btn btn-ghost btn-xs" data-syl-edit-topic="${escapeHtml(subj.key)}" data-topic-key="${escapeHtml(t.key)}" data-topic-name="${escapeHtml(t.topico)}" title="Renomear tópico">✎</button>
                        <button type="button" class="btn btn-danger-ghost btn-xs" data-syl-del-topic="${escapeHtml(subj.key)}" data-topic-name="${escapeHtml(t.topico)}" data-hist="${t.blocksWithHistory}" data-total="${t.blocos.length}" title="Remover tópico">🗑</button>
                      </div>
                    </div>
                  `;
                })
                .join('')}
            </div>
          `
          : '';

        return `
          <div class="syl-subj-card">
            <div class="syl-subj-head">
              <button type="button" class="syl-subj-toggle" data-syl-toggle-subj="${escapeHtml(subj.key)}" aria-expanded="${isOpen}">
                <span class="goal-week-chevron">${isOpen ? '▾' : '▸'}</span>
                <span class="sigla-tag">${escapeHtml(subj.sigla || 'MAT')}</span>
                <strong class="syl-subj-name">${escapeHtml(subj.materia)}</strong>
                <span class="field-hint">${subj.topics.length} tóp. · ${subj.totalBlocks} bl.</span>
              </button>
              <div class="syl-row-actions">
                <button type="button" class="btn btn-secondary btn-xs" data-syl-open-add-topic="${escapeHtml(subj.key)}">+ Tópico</button>
                <button type="button" class="btn btn-ghost btn-xs" data-syl-edit-subj="${escapeHtml(subj.key)}" title="Renomear matéria">✎</button>
                <button type="button" class="btn btn-danger-ghost btn-xs" data-syl-del-subj="${escapeHtml(subj.key)}" title="Remover matéria">🗑</button>
              </div>
            </div>
            ${editSubjHtml}
            ${topicsHtml}
          </div>
        `;
      })
      .join('');

    const subjByKey = new Map(tree.map((s) => [s.key, s]));

    listEl.querySelectorAll('[data-syl-toggle-subj]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const k = btn.dataset.sylToggleSubj;
        if (sylExpanded.has(k)) sylExpanded.delete(k);
        else sylExpanded.add(k);
        renderSyllabusVisualList();
      });
    });

    listEl.querySelectorAll('[data-syl-open-add-topic]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const k = btn.dataset.sylOpenAddTopic;
        sylExpanded.add(k);
        sylAddingTopicFor = sylAddingTopicFor === k ? null : k;
        sylEditingTarget = null;
        renderSyllabusVisualList();
        listEl.querySelector(`[data-syl-add-topic-form="${k}"] textarea`)?.focus();
      });
    });

    listEl.querySelectorAll('[data-syl-edit-subj]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const subj = subjByKey.get(btn.dataset.sylEditSubj);
        if (!subj) return;
        sylEditingTarget = { type: 'materia', key: subj.key, materia: subj.materia, sigla: subj.sigla };
        sylAddingTopicFor = null;
        renderSyllabusVisualList();
        listEl.querySelector(`[data-syl-rename-subj-form="${subj.key}"] input[name="newMateria"]`)?.focus();
      });
    });

    listEl.querySelectorAll('[data-syl-edit-topic]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sk = btn.dataset.sylEditTopic;
        sylExpanded.add(sk);
        sylEditingTarget = {
          type: 'topico',
          subjectKey: sk,
          key: btn.dataset.topicKey,
          topico: btn.dataset.topicName
        };
        sylAddingTopicFor = null;
        renderSyllabusVisualList();
        listEl.querySelector('[data-syl-rename-topic-form] input[name="newTopico"]')?.focus();
      });
    });

    listEl.querySelectorAll('[data-syl-cancel-inline]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sylEditingTarget = null;
        sylAddingTopicFor = null;
        renderSyllabusVisualList();
      });
    });

    listEl.querySelectorAll('[data-syl-del-subj]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const subj = subjByKey.get(btn.dataset.sylDelSubj);
        if (!subj) return;
        sylPendingConfirm = {
          targetType: 'materia',
          materia: subj.materia,
          materiaRaw: subj.materiaRaw,
          sigla: subj.sigla || '',
          topico: '',
          blocksWithHistory: subj.blocksWithHistory,
          totalBlocks: subj.totalBlocks
        };
        renderSyllabusConfirmBox();
      });
    });

    listEl.querySelectorAll('[data-syl-del-topic]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const subj = subjByKey.get(btn.dataset.sylDelTopic);
        if (!subj) return;
        sylPendingConfirm = {
          targetType: 'topico',
          materia: subj.materia,
          materiaRaw: subj.materiaRaw,
          sigla: subj.sigla || '',
          topico: btn.dataset.topicName,
          blocksWithHistory: Number(btn.dataset.hist || 0),
          totalBlocks: Number(btn.dataset.total || 0)
        };
        renderSyllabusConfirmBox();
      });
    });

    listEl.querySelectorAll('[data-syl-add-topic-form]').forEach((form) => {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const subj = subjByKey.get(form.dataset.sylAddTopicForm);
        if (!subj) return;
        const lines = String(form.elements.topics?.value || '')
          .split(/\r?\n/)
          .map((l) => l.replace(/^[-•*]\s*/, '').trim())
          .filter(Boolean);
        if (lines.length === 0) return;

        const mode = form.elements.blocksMode?.value || 'abc';
        const blocos = mode === 'single' ? ['A'] : ['A', 'B', 'C'];
        const submitBtn = form.querySelector('button[type="submit"]');
        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.textContent = 'Salvando…';
        }
        try {
          await actions.addSyllabusItems(
            lines.map((topico) => ({
              materia: subj.materiaRaw || subj.materia,
              sigla: subj.sigla,
              topico,
              blocos
            })),
            mode
          );
          sylAddingTopicFor = null;
        } finally {
          renderSyllabusVisualList();
        }
      });
    });

    listEl.querySelectorAll('[data-syl-rename-subj-form]').forEach((form) => {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const subj = subjByKey.get(form.dataset.sylRenameSubjForm);
        if (!subj) return;
        const newMateria = String(form.elements.newMateria?.value || '').trim();
        const newSigla = String(form.elements.newSigla?.value || '').trim().toUpperCase();
        if (!newMateria) return;

        const submitBtn = form.querySelector('button[type="submit"]');
        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.textContent = 'Salvando…';
        }
        try {
          await actions.renameSyllabusItem({
            targetType: 'materia',
            oldMateria: subj.materiaRaw || subj.materia,
            oldSigla: subj.sigla || '',
            newMateria,
            newSigla
          });
          sylEditingTarget = null;
        } finally {
          renderSyllabusVisualList();
        }
      });
    });

    listEl.querySelectorAll('[data-syl-rename-topic-form]').forEach((form) => {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const subj = subjByKey.get(form.dataset.sylRenameTopicForm);
        const oldTopico = form.dataset.oldTopic || '';
        const newTopico = String(form.elements.newTopico?.value || '').trim();
        if (!subj || !oldTopico || !newTopico) return;

        const submitBtn = form.querySelector('button[type="submit"]');
        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.textContent = 'Salvando…';
        }
        try {
          await actions.renameSyllabusItem({
            targetType: 'topico',
            materia: subj.materiaRaw || subj.materia,
            sigla: subj.sigla || '',
            oldTopico,
            newTopico
          });
          sylEditingTarget = null;
        } finally {
          renderSyllabusVisualList();
        }
      });
    });
  }

  function updateSyllabusBatchPreview() {
    const state = getState();
    const rawText = sylBatchText?.value || '';
    const mode = sylBatchBlocks?.value || 'abc';
    saveSyllabusDraft(rawText, window.ESTUDO_CONFIG?.id);

    const diff = computeSyllabusDiff(rawText, getRawItems(), mode);

    const elNewTopics = document.getElementById('syl-diff-new-topics');
    const elNewBlocks = document.getElementById('syl-diff-new-blocks');
    const elDups = document.getElementById('syl-diff-duplicates');
    const diffList = document.getElementById('syl-diff-list');

    if (elNewTopics) {
      elNewTopics.textContent = `${diff.toAdd.length} tópico${diff.toAdd.length === 1 ? '' : 's'}${
        diff.newSubjectsCount > 0 ? ` (${diff.newSubjectsCount} nova${diff.newSubjectsCount === 1 ? '' : 's'} mat.)` : ''
      }`;
    }
    if (elNewBlocks) {
      elNewBlocks.textContent = `${diff.addedBlocksCount} bloco${diff.addedBlocksCount === 1 ? '' : 's'}`;
    }
    if (elDups) {
      elDups.textContent = `${diff.duplicates.length} duplicado${diff.duplicates.length === 1 ? '' : 's'}`;
    }

    if (sylSyncBatchBtn) {
      sylSyncBatchBtn.disabled = diff.toAdd.length === 0;
      sylSyncBatchBtn.textContent =
        diff.toAdd.length > 0
          ? `Sincronizar ${diff.toAdd.length} novo${diff.toAdd.length === 1 ? '' : 's'} tópico${diff.toAdd.length === 1 ? '' : 's'}`
          : 'Nenhum tópico novo para sincronizar';
    }

    if (diffList) {
      if (diff.toAdd.length === 0) {
        diffList.innerHTML =
          rawText.trim().length > 0
            ? `<p class="field-hint" style="margin:8px 0 0;">Todos os ${diff.duplicates.length} tópico(s) digitados já existem na planilha — nenhuma duplicação será criada.</p>`
            : '';
      } else {
        const previewItems = diff.toAdd.slice(0, 20);
        diffList.innerHTML = `
          <div class="syl-diff-box">
            <strong>Pré-visualização do que será adicionado:</strong>
            <ul>
              ${previewItems
                .map(
                  (it) =>
                    `<li><span class="badge badge-success">+ Novo</span> <strong>${escapeHtml(it.materia)}${it.sigla ? ` [${escapeHtml(it.sigla)}]` : ''}:</strong> ${escapeHtml(it.topico)} <span class="field-hint">(${it.blocos.length} bl.)</span></li>`
                )
                .join('')}
              ${
                diff.toAdd.length > previewItems.length
                  ? `<li class="field-hint">… e mais ${diff.toAdd.length - previewItems.length} tópico(s).</li>`
                  : ''
              }
            </ul>
          </div>
        `;
      }
    }
  }

  sylSearchInp?.addEventListener('input', renderSyllabusVisualList);

  document.getElementById('btn-syl-toggle-new-subj')?.addEventListener('click', () => {
    sylNewSubjForm?.classList.toggle('hidden');
    if (sylNewSubjForm && !sylNewSubjForm.classList.contains('hidden')) {
      document.getElementById('syl-new-materia')?.focus();
    }
  });

  document.getElementById('btn-syl-cancel-new-subj')?.addEventListener('click', () => {
    sylNewSubjForm?.classList.add('hidden');
  });

  sylNewSubjForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const materia = (document.getElementById('syl-new-materia')?.value || '').trim();
    const sigla = (document.getElementById('syl-new-sigla')?.value || '').trim().toUpperCase();
    const mode = document.getElementById('syl-new-blocks')?.value || 'abc';
    const topicLines = (document.getElementById('syl-new-first-topic')?.value || '')
      .split(/\r?\n/)
      .map((l) => l.replace(/^[-•*]\s*/, '').trim())
      .filter(Boolean);

    if (!materia || topicLines.length === 0) {
      actions.toast('Informe o nome da matéria e ao menos um tópico.', 'warning');
      return;
    }

    const btn = document.getElementById('btn-syl-save-new-subj');
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Adicionando…';
    }
    try {
      const blocos = mode === 'single' ? ['A'] : ['A', 'B', 'C'];
      await actions.addSyllabusItems(
        topicLines.map((topico) => ({ materia, sigla, topico, blocos })),
        mode
      );
      sylNewSubjForm.reset();
      sylNewSubjForm.classList.add('hidden');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Adicionar Matéria';
      }
      renderSyllabusVisualList();
    }
  });

  sylBatchText?.addEventListener('input', updateSyllabusBatchPreview);
  sylBatchBlocks?.addEventListener('change', updateSyllabusBatchPreview);

  document.getElementById('btn-syl-load-current')?.addEventListener('click', () => {
    const state = getState();
    const tree = buildSyllabusTree(getRawItems());
    const text = subjectsToEditorText(
      tree.map((s) => ({
        materia: s.materia,
        sigla: s.sigla,
        topics: s.topics.map((t) => t.topico)
      }))
    );
    if (sylBatchText) {
      sylBatchText.value = text;
      updateSyllabusBatchPreview();
    }
    actions.toast('Edital atual carregado no editor. Adicione novos tópicos abaixo das matérias!', 'default');
  });

  document.getElementById('btn-syl-clear-batch')?.addEventListener('click', () => {
    if (sylBatchText) {
      sylBatchText.value = '';
      updateSyllabusBatchPreview();
    }
  });

  sylSyncBatchBtn?.addEventListener('click', async () => {
    const rawText = (sylBatchText?.value || '').trim();
    const mode = sylBatchBlocks?.value || 'abc';
    if (!rawText) return;
    sylSyncBatchBtn.disabled = true;
    sylSyncBatchBtn.textContent = 'Sincronizando…';
    try {
      const res = await actions.syncSyllabusBatch(rawText, mode);
      if (res && res.ok && res.syncedRemote && sylBatchText) {
        sylBatchText.value = '';
        saveSyllabusDraft('', window.ESTUDO_CONFIG?.id);
      }
    } finally {
      renderSyllabusVisualList();
      updateSyllabusBatchPreview();
    }
  });

  document.getElementById('btn-syl-sync-pending')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Sincronizando…';
    try {
      await actions.syncPendingSyllabusOps();
    } finally {
      btn.disabled = false;
      btn.textContent = 'Sincronizar pendentes';
      renderSyllabusVisualList();
      updateSyllabusBatchPreview();
    }
  });

  document.getElementById('btn-syl-discard-pending')?.addEventListener('click', () => {
    actions.discardPendingSyllabusOps();
    renderSyllabusVisualList();
    updateSyllabusBatchPreview();
  });

  // =========================================================================
  // Modal 5: Criar Cronograma do Zero + Nova Planilha no Google Sheets
  // =========================================================================
  const formWiz = document.getElementById('form-create-plan');
  const inpWizStudent = document.getElementById('wiz-student-name');
  const inpWizExam = document.getElementById('wiz-exam-title');
  const inpWizId = document.getElementById('wiz-profile-id');
  const inpWizPdf = document.getElementById('wiz-pdf-file');
  const statusWizPdf = document.getElementById('wiz-pdf-status');
  const txtWizEdital = document.getElementById('wiz-edital-text');
  const chkWizAutoWeeks = document.getElementById('wiz-auto-weeks');
  const inpWizStart = document.getElementById('wiz-start-date');
  const inpWizDays = document.getElementById('wiz-days-week');
  const inpWizHours = document.getElementById('wiz-hours-day');
  const inpWizWeeks = document.getElementById('wiz-target-weeks');
  const inpWizMinBlock = document.getElementById('wiz-min-block');
  const selWizBlocksMode = document.getElementById('wiz-blocks-mode');
  const chkWizShare = document.getElementById('wiz-share-public');
  const resultWizBanner = document.getElementById('wiz-result-banner');

  let wizIdTouched = false;

  inpWizId?.addEventListener('input', () => {
    wizIdTouched = true;
  });

  inpWizExam?.addEventListener('input', () => {
    if (!wizIdTouched && inpWizId) {
      inpWizId.value = slugifyProfileId(inpWizExam.value);
    }
  });

  function computeWizardEstimate() {
    const subjects = editorTextToSubjects(txtWizEdital?.value || '');
    const autoWeeks = Boolean(chkWizAutoWeeks?.checked);
    const est = estimateScheduleFromDailyTime({
      subjects,
      blocksMode: selWizBlocksMode?.value || 'abc',
      startDate: inpWizStart?.value || '2026-12-28',
      daysPerWeek: Number(inpWizDays?.value || 6),
      hoursPerDay: Number(inpWizHours?.value || 3),
      minutesPerBlock: Number(inpWizMinBlock?.value || 75),
      autoWeeks,
      manualWeeks: Number(inpWizWeeks?.value || 16)
    });

    if (autoWeeks && inpWizWeeks) {
      inpWizWeeks.value = est.targetWeeks;
      inpWizWeeks.readOnly = true;
    } else if (inpWizWeeks) {
      inpWizWeeks.readOnly = false;
    }

    const countsEl = document.getElementById('wiz-prev-counts');
    const deadlineEl = document.getElementById('wiz-prev-deadline');
    const paceEl = document.getElementById('wiz-prev-pace');

    if (countsEl) {
      countsEl.textContent = `${subjects.length} matéria${subjects.length === 1 ? '' : 's'} · ${est.totalTopics} tópicos · ${est.totalBlocks} blocos`;
    }
    if (deadlineEl) {
      deadlineEl.textContent =
        est.totalTopics > 0
          ? `${est.targetWeeks} sem. (fim ${est.endDateBR})`
          : 'Adicione o edital acima';
    }
    if (paceEl) {
      if (est.totalTopics === 0) {
        paceEl.textContent = '—';
      } else {
        const pctUse = Math.round(est.utilization * 100);
        paceEl.textContent = `${est.topicsPerWeek.toFixed(1).replace('.', ',')} tóp/sem · ${est.blocksPerWeek.toFixed(1).replace('.', ',')} bl/sem (${pctUse}% de ${Math.round(est.hoursAvailable)}h)`;
      }
    }

    return { subjects, est };
  }

  [txtWizEdital, chkWizAutoWeeks, inpWizStart, inpWizDays, inpWizHours, inpWizWeeks, inpWizMinBlock, selWizBlocksMode].forEach((el) => {
    el?.addEventListener('input', computeWizardEstimate);
    el?.addEventListener('change', computeWizardEstimate);
  });

  inpWizPdf?.addEventListener('change', async () => {
    const file = inpWizPdf.files?.[0];
    if (!file) return;
    if (statusWizPdf) {
      statusWizPdf.classList.remove('hidden', 'is-error', 'is-success');
      statusWizPdf.textContent = `Lendo "${file.name}" (${(file.size / 1024).toFixed(0)} KB)…`;
    }
    try {
      const parsed = await parseEditalPdfFile(file, window.ESTUDO_CONFIG);
      if (parsed.subjects && parsed.subjects.length > 0) {
        txtWizEdital.value = subjectsToEditorText(parsed.subjects);
        computeWizardEstimate();
        if (statusWizPdf) {
          statusWizPdf.classList.add('is-success');
          statusWizPdf.textContent = `PDF lido (${parsed.pagesCount} pág., seção "${parsed.detectedSection}"): ${parsed.subjects.length} matérias e ${parsed.totalTopics} tópicos extraídos. Revise abaixo se quiser ajustar.`;
        }
        actions.toast(`${parsed.totalTopics} tópicos extraídos do PDF!`, 'success');
      } else {
        if (statusWizPdf) {
          statusWizPdf.classList.add('is-error');
          statusWizPdf.textContent = 'Não foi possível identificar matérias automaticamente neste PDF. Cole o Conteúdo Programático no campo abaixo e clique em "Estruturar texto colado".';
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao processar o PDF.';
      if (statusWizPdf) {
        statusWizPdf.classList.add('is-error');
        statusWizPdf.textContent = msg;
      }
      actions.toast(msg, 'danger');
    } finally {
      inpWizPdf.value = '';
    }
  });

  document.getElementById('btn-wiz-parse-text')?.addEventListener('click', async () => {
    const raw = (txtWizEdital?.value || '').trim();
    if (raw.length < 25) {
      actions.toast('Cole o texto do Conteúdo Programático no campo abaixo primeiro.', 'warning');
      return;
    }
    try {
      const parsed = await parseEditalTextRemote(raw, window.ESTUDO_CONFIG);
      if (parsed.subjects && parsed.subjects.length > 0) {
        txtWizEdital.value = subjectsToEditorText(parsed.subjects);
        computeWizardEstimate();
        if (statusWizPdf) {
          statusWizPdf.classList.remove('hidden', 'is-error');
          statusWizPdf.classList.add('is-success');
          statusWizPdf.textContent = `Texto estruturado: ${parsed.subjects.length} matérias e ${parsed.totalTopics} tópicos prontos.`;
        }
        actions.toast(`${parsed.totalTopics} tópicos estruturados!`, 'success');
      } else {
        actions.toast('Não foram encontrados tópicos no texto colado.', 'warning');
      }
    } catch (err) {
      actions.toast(err instanceof Error ? err.message : 'Erro ao estruturar texto.', 'danger');
    }
  });

  document.getElementById('btn-wiz-open-settings')?.addEventListener('click', () => {
    closeModal('modal-create-plan');
    actions.openSettingsModal();
  });

  document.getElementById('btn-wiz-download-preview')?.addEventListener('click', () => {
    const { subjects, est } = computeWizardEstimate();
    if (subjects.length === 0) {
      actions.toast('Envie um PDF ou informe ao menos 1 matéria e tópico para baixar o cronograma.', 'warning');
      return;
    }
    const planWeeks = generateStudyPlanWeeks({
      subjects,
      blocksMode: selWizBlocksMode.value,
      startDate: inpWizStart.value,
      targetWeeks: est.targetWeeks,
      daysPerWeek: est.daysPerWeek,
      minutesPerBlock: est.minutesPerBlock
    });
    const lines = ['Semana;Dia;Data;Sessão;Atividade;Questões;Tempo'];
    for (const w of planWeeks) {
      for (const d of w.days) {
        d.sessions.forEach((s, idx) => {
          lines.push([
            `Semana ${String(w.weekNum).padStart(2, '0')}`,
            d.dayName,
            d.date,
            idx + 1,
            `"${s.activity.replace(/"/g, '""')}"`,
            s.questions,
            s.time
          ].join(';'));
        });
      }
    }
    const slug = slugifyProfileId(inpWizId.value || inpWizExam.value) || 'novo-cronograma';
    downloadFile(`cronograma-${slug}-${est.targetWeeks}sem.csv`, '\uFEFF' + lines.join('\n'), 'text/csv;charset=utf-8');
    actions.toast('Cronograma CSV exportado!', 'success');
  });

  formWiz?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const { subjects, est } = computeWizardEstimate();
    const profileId = slugifyProfileId(inpWizId.value);
    if (!/^[a-z0-9-]{2,40}$/.test(profileId) || profileId === 'trt-rs') {
      actions.toast('Escolha um ID de perfil válido (ex.: delegado-pc, analista-jud; "trt-rs" é reservado).', 'warning');
      return;
    }

    const submitBtn = document.getElementById('btn-wiz-create');
    submitBtn.disabled = true;
    submitBtn.textContent = 'Clonando planilha modelo no Google Drive…';
    if (resultWizBanner) resultWizBanner.classList.add('hidden');

    try {
      const targetWeeks =
        subjects.length > 0
          ? est.targetWeeks
          : Math.max(1, Math.min(MAX_GOAL_WEEKS, Math.round(Number(inpWizWeeks?.value || 16))));
      const planWeeks = subjects.length > 0
        ? generateStudyPlanWeeks({
            subjects,
            blocksMode: selWizBlocksMode.value,
            startDate: inpWizStart.value,
            targetWeeks,
            daysPerWeek: est.daysPerWeek,
            minutesPerBlock: est.minutesPerBlock
          })
        : [];

      const wizardStructureMode = selWizBlocksMode.value === 'single' ? 'enxuto' : 'completo';
      const spec = {
        studentName: inpWizStudent.value.trim(),
        examTitle: inpWizExam.value.trim(),
        profileId,
        templateSpreadsheetId: window.ESTUDO_CONFIG.spreadsheetId,
        spreadsheetTitle: `${inpWizStudent.value.trim()} - ${inpWizExam.value.trim()} - Controle de Resultados`,
        blocksMode: selWizBlocksMode.value,
        structureMode: wizardStructureMode,
        blockMinutes: est.minutesPerBlock,
        sharePublicRead: Boolean(chkWizShare?.checked),
        endDateBR: est.endDateBR,
        studyGoal: {
          startDate: inpWizStart.value,
          targetWeeks,
          daysPerWeek: est.daysPerWeek,
          hoursPerDay: est.hoursPerDay,
          minutesPerQuestion: 3,
          structureMode: wizardStructureMode,
          blockMinutes: est.minutesPerBlock
        },
        subjects,
        planWeeks
      };

      const created = await actions.createNewStudySheet(spec);
      if (created && resultWizBanner) {
        resultWizBanner.classList.remove('hidden');
        resultWizBanner.innerHTML = `Planilha criada! <a href="${escapeHtml(created.spreadsheetUrl)}" target="_blank" rel="noopener noreferrer">Abrir no Google Sheets ↗</a> — redirecionando para o novo perfil…`;
      }
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Criar Planilha no Google Sheets';
    }
  });

  // =========================================================================
  // Modal 6: Relatório Executivo de Mentoria — Exportar PDF (#modal-pdf-report)
  // =========================================================================
  const formPdf = document.getElementById('form-pdf-report');
  const selPdfPaper = document.getElementById('pdf-paper-size');
  const inpPdfPeriod = document.getElementById('pdf-period-label');
  const txtPdfAttention = document.getElementById('pdf-note-attention');
  const txtPdfPace = document.getElementById('pdf-note-pace');
  const txtPdfSteps = document.getElementById('pdf-note-steps');
  const pdfContextStrip = document.getElementById('pdf-context-strip');
  const pdfPreviewStage = document.getElementById('pdf-preview-stage');
  let pdfActiveTab = 'config';

  function collectPdfNotesFromForm() {
    return {
      paperSize: selPdfPaper?.value === 'Letter' ? 'Letter' : 'A4',
      periodLabel: (inpPdfPeriod?.value || '').trim(),
      attentionPoints: (txtPdfAttention?.value || '').trim(),
      paceAdjustment: (txtPdfPace?.value || '').trim(),
      nextSteps: (txtPdfSteps?.value || '').trim()
    };
  }

  function renderPdfModalPreview() {
    if (!pdfPreviewStage) return;
    const state = getState();
    const notes = collectPdfNotesFromForm();
    pdfPreviewStage.innerHTML = buildMentorshipReportHtml(state, window.ESTUDO_CONFIG || {}, notes, new Date());
  }

  function setPdfModalTab(tab) {
    pdfActiveTab = tab === 'preview' ? 'preview' : 'config';
    document.querySelectorAll('[data-pdf-tab]').forEach((btn) => {
      const active = btn.dataset.pdfTab === pdfActiveTab;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    document.getElementById('pdf-panel-config')?.classList.toggle('hidden', pdfActiveTab !== 'config');
    document.getElementById('pdf-panel-preview')?.classList.toggle('hidden', pdfActiveTab !== 'preview');
    if (pdfActiveTab === 'preview') renderPdfModalPreview();
  }

  document.querySelectorAll('[data-pdf-tab]').forEach((btn) => {
    btn.addEventListener('click', () => setPdfModalTab(btn.dataset.pdfTab));
  });

  [selPdfPaper, inpPdfPeriod, txtPdfAttention, txtPdfPace, txtPdfSteps].forEach((el) => {
    el?.addEventListener('input', () => {
      saveMentorNotes(window.ESTUDO_CONFIG?.id, collectPdfNotesFromForm());
    });
    el?.addEventListener('change', () => {
      saveMentorNotes(window.ESTUDO_CONFIG?.id, collectPdfNotesFromForm());
    });
  });

  document.getElementById('btn-pdf-clear-notes')?.addEventListener('click', () => {
    if (inpPdfPeriod) inpPdfPeriod.value = '';
    if (txtPdfAttention) txtPdfAttention.value = '';
    if (txtPdfPace) txtPdfPace.value = '';
    if (txtPdfSteps) txtPdfSteps.value = '';
    saveMentorNotes(window.ESTUDO_CONFIG?.id, collectPdfNotesFromForm());
    if (pdfActiveTab === 'preview') renderPdfModalPreview();
    actions.toast('Anotações da mentoria limpas (o PDF exibirá linhas pautadas).', 'info');
  });

  formPdf?.addEventListener('submit', (e) => {
    e.preventDefault();
    const state = getState();
    const notes = saveMentorNotes(window.ESTUDO_CONFIG?.id, collectPdfNotesFromForm());
    closeModal('modal-pdf-report');
    const ok = triggerMentorshipPdfPrint(state, window.ESTUDO_CONFIG || {}, notes);
    if (!ok) {
      actions.toast('Não foi possível preparar a impressão do PDF.', 'danger');
    }
  });

  return {
    openCycleModal({ rowNumber, cycleNum } = {}) {
      const state = getState();
      const subjects = state.analytics?.subjectsSummary || [];
      const items = getRawItems();
      if (items.length === 0) return;

      selMateria.innerHTML = subjects
        .map((s) => `<option value="${escapeHtml(s.sigla)}">${escapeHtml(s.sigla)} — ${escapeHtml(s.materia)}</option>`)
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
      document.getElementById('modal-plan-subtitle').textContent = session.isExtended
        ? `${day.date || 'Sem data'} · Semana estendida (salva localmente neste navegador)`
        : `${day.date || 'Sem data'} · Aba "${session.sheetName.trim()}"`;
      document.getElementById('plan-activity').value = session.activity || '';
      document.getElementById('plan-questions').value = session.questions || '';
      document.getElementById('plan-time').value = session.time || '';
      document.getElementById('plan-checked').checked = Boolean(session.checked);
      openModal('modal-plan');
    },

    openGoalModal() {
      const g = normalizeStudyGoal(window.ESTUDO_CONFIG?.studyGoal);
      goalModalInitialStructure = g.structureMode;
      inpGoalStart.value = g.startDate;
      inpGoalWeeks.value = g.targetWeeks;
      if (chkGoalAutoWeeks) chkGoalAutoWeeks.checked = Boolean(g.autoWeeks);
      inpGoalDays.value = g.daysPerWeek;
      inpGoalHours.value = g.hoursPerDay;
      inpGoalMinQ.value = g.minutesPerQuestion;
      if (selGoalStructure) selGoalStructure.value = g.structureMode;
      if (inpGoalBlockMin) inpGoalBlockMin.value = String(g.blockMinutes);
      if (chkGoalConfirmReduce) chkGoalConfirmReduce.checked = false;
      updateGoalPreview();
      openModal('modal-goal');
      setTimeout(() => inpGoalWeeks.focus(), 60);
    },

    openHoursModal(prefill = {}) {
      const state = getState();
      const types = window.ESTUDO_CONFIG?.hoursLogTypes || [
        'Teoria/PDF',
        'Questões',
        'Revisão',
        'Jurisprudência',
        'Peças',
        'Prova Oral',
        'Simulado'
      ];
      if (selHoursTipo) {
        selHoursTipo.innerHTML = types
          .map((t) => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`)
          .join('');
        if (prefill.tipo && types.includes(prefill.tipo)) {
          selHoursTipo.value = prefill.tipo;
        }
      }

      const subjects = state.analytics?.subjectsSummary || [];
      if (selHoursMateria) {
        const opts = subjects.map((s) => {
          const label = s.materia && s.materia !== s.sigla ? `${s.sigla} — ${s.materia}` : s.sigla;
          const val = s.materia || s.sigla;
          return `<option value="${escapeHtml(val)}">${escapeHtml(label)}</option>`;
        });
        opts.push('<option value="Geral / Revisão Integrada">Geral / Revisão Integrada</option>');
        opts.push('<option value="__custom__">Outra matéria…</option>');
        selHoursMateria.innerHTML = opts.join('');
        if (prefill.materia) {
          selHoursMateria.value = prefill.materia;
        }
      }
      wrapHoursCustomMateria?.classList.add('hidden');
      if (inpHoursCustomMateria) {
        inpHoursCustomMateria.value = '';
        inpHoursCustomMateria.required = false;
      }

      const todayLocal = new Date();
      const todayIso = `${todayLocal.getFullYear()}-${String(todayLocal.getMonth() + 1).padStart(2, '0')}-${String(todayLocal.getDate()).padStart(2, '0')}`;
      if (inpHoursDate) inpHoursDate.value = prefill.date || todayIso;
      if (inpHoursConteudo) inpHoursConteudo.value = prefill.conteudo || '';
      if (selHoursUnit) selHoursUnit.value = 'min';
      if (inpHoursDuration) inpHoursDuration.value = prefill.minutos ? String(prefill.minutos) : '60';
      if (inpHoursObs) inpHoursObs.value = prefill.observacao || '';

      updateHoursPreview();
      openModal('modal-hours');
      setTimeout(() => inpHoursConteudo?.focus(), 60);
    },

    openSyllabusModal(defaultTab = 'visual') {
      sylPendingConfirm = null;
      sylEditingTarget = null;
      sylAddingTopicFor = null;
      renderSyllabusConfirmBox();

      const preferredBlocks =
        window.ESTUDO_CONFIG?.studyGoal?.structureMode === 'enxuto' ? 'single' : 'abc';
      const sylNewBlocks = document.getElementById('syl-new-blocks');
      if (sylNewBlocks) sylNewBlocks.value = preferredBlocks;
      if (sylBatchBlocks) sylBatchBlocks.value = preferredBlocks;

      if (sylBatchText && !sylBatchText.value) {
        const draft = loadSyllabusDraft(window.ESTUDO_CONFIG?.id);
        if (draft) sylBatchText.value = draft;
      }

      setSyllabusTab(defaultTab);
      renderSyllabusVisualList();
      updateSyllabusBatchPreview();
      openModal('modal-syllabus');
    },

    refreshSyllabusModal() {
      const preferredBlocks =
        window.ESTUDO_CONFIG?.studyGoal?.structureMode === 'enxuto' ? 'single' : 'abc';
      const sylNewBlocks = document.getElementById('syl-new-blocks');
      if (sylNewBlocks) sylNewBlocks.value = preferredBlocks;
      if (sylBatchBlocks) sylBatchBlocks.value = preferredBlocks;

      const modal = document.getElementById('modal-syllabus');
      if (!modal || modal.classList.contains('hidden')) return;
      renderSyllabusConfirmBox();
      renderSyllabusVisualList();
      if (sylActiveTab === 'batch') updateSyllabusBatchPreview();
    },

    openCreatePlanModal() {
      const state = getState();
      const canRemote = Boolean(state.writeConfiguredServer || state.settings?.appsScriptUrl);
      const noScriptBanner = document.getElementById('wiz-no-script-banner');
      if (noScriptBanner) noScriptBanner.classList.toggle('hidden', canRemote);
      if (resultWizBanner) resultWizBanner.classList.add('hidden');

      if (!inpWizStudent.value && state.studentName) {
        inpWizStudent.value = state.studentName;
      }
      if (!inpWizStart.value) {
        const g = normalizeStudyGoal(window.ESTUDO_CONFIG?.studyGoal);
        inpWizStart.value = g.startDate || new Date().toISOString().slice(0, 10);
      }
      wizIdTouched = Boolean(inpWizId.value);
      computeWizardEstimate();
      openModal('modal-create-plan');
      setTimeout(() => inpWizStudent?.focus(), 60);
    },

    openSettingsModal() {
      const state = getState();
      const profileLabel = document.getElementById('settings-profile-label');
      if (profileLabel) profileLabel.textContent = window.ESTUDO_CONFIG?.id || 'trt-rs';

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

      renderStudentModeSection();
      renderProfilesList();
      openModal('modal-settings');
    },

    openPdfReportModal() {
      const state = getState();
      const cfg = window.ESTUDO_CONFIG || {};
      const goal = normalizeStudyGoal(cfg.studyGoal);
      const saved = loadMentorNotes(cfg.id);

      if (selPdfPaper) selPdfPaper.value = saved.paperSize || 'A4';
      if (inpPdfPeriod) inpPdfPeriod.value = saved.periodLabel || '';
      if (txtPdfAttention) txtPdfAttention.value = saved.attentionPoints || '';
      if (txtPdfPace) txtPdfPace.value = saved.paceAdjustment || '';
      if (txtPdfSteps) txtPdfSteps.value = saved.nextSteps || '';

      const studentDisplay = state.studentName || cfg.studentName || 'Não informado';
      const structDisplay = goal.structureMode === 'enxuto' ? 'Enxuto (bloco único)' : 'Completo (Blocos A, B e C)';
      const courseDisplay = String(cfg.appTitle || cfg.id || '')
        .replace(/^Painel de Estudo\s*[—–-]\s*/i, '')
        .trim();

      if (pdfContextStrip) {
        pdfContextStrip.innerHTML = `
          <span>
            <strong>${escapeHtml(courseDisplay)}</strong> · ${escapeHtml(studentDisplay)} ·
            Meta: <strong>${goal.targetWeeks} sem.</strong> (${goal.daysPerWeek}d/sem · ${String(goal.hoursPerDay).replace('.', ',')}h/dia · ${goal.blockMinutes} min/bl.) ·
            Estrutura: <strong>${escapeHtml(structDisplay)}</strong>
          </span>
        `;
      }

      setPdfModalTab('config');
      openModal('modal-pdf-report');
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
