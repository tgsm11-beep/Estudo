import { APPS_SCRIPT_CODE } from './apps-script-code.js';
import {
  AI_PROVIDERS,
  buildAiSchedulePayload,
  buildAiSchedulePrompt,
  loadAiSchedulePrefs,
  requestAiScheduleSuggestion,
  saveAiSchedulePrefs
} from './ai-schedule.js';
import { formatPct } from './charts.js';
import { ADMIN_UID, buildCompactProfileSnapshot, isAuthorizedAdmin } from './firebase-auth.js';
import { MAX_GOAL_WEEKS, computeStudyGoal, normalizeStudyGoal } from './goal.js';
import { colIndexToLetter, formatDateBR } from './parser.js';
import {
  buildPdfCheckKey,
  computePdfCheckProgress,
  findPdfCheckRecord,
  normalizePdfCheckRecord,
  sanitizePdfUrl
} from './pdf-checklist.js';
import {
  buildMentorshipReportHtml,
  loadMentorNotes,
  saveMentorNotes,
  triggerMentorshipPdfPrint
} from './pdf-report.js';
import {
  buildFilledWeeksCatalog,
  buildMatrixReportData,
  buildMatrixReportHtml,
  downloadMatrixScheduleXlsx,
  estimateMatrixPrintPages,
  triggerMatrixPdfPrint
} from './schedule-export.js';
import {
  closeAllOverlays,
  closeExclusiveModal,
  openExclusiveModal
} from './overlay-manager.js';
import {
  QUESTION_DAY_KEYS,
  computeWeeklyQuestionEstimate,
  describeQuestionGoalCriteria,
  loadQuestionGoalConfig,
  normalizeQuestionGoalConfig
} from './question-goals.js';
import {
  buildExportFromComparison,
  compareEditais
} from './edital-compare.js';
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
  PRIORITY_RULE_LEGEND,
  buildProfileIncidencePreset,
  extractPriorityAndOriginMarkers,
  getPriorityInfo,
  normalizePriority,
  priorityToWeight,
  resolveContestPresetForProfile,
  resolveItemMeta,
  resolveSubjectMeta
} from './priority.js';
import {
  downloadFile,
  fetchProfileItemsForCompare,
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
  const dlHoursTopics = document.getElementById('hours-topics-datalist');
  const chkHoursMarkEdital = document.getElementById('hours-mark-edital');
  const hintHoursEditalMatch = document.getElementById('hours-edital-match-hint');
  const inpHoursDuration = document.getElementById('hours-duration');
  const selHoursUnit = document.getElementById('hours-unit');
  const inpHoursObs = document.getElementById('hours-observacao');
  let matchedHoursEditalKey = '';

  function getEditalTopicsFromState() {
    const state = getState();
    const items = state.analytics?.items || [];
    const seen = new Set();
    const list = [];
    for (const it of items) {
      const materia = String(it.materia || '').trim();
      const topico = String(it.filtro || '').trim();
      if (!materia || !topico) continue;
      const key = `${materia.toLowerCase()}::${topico.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      list.push({ key, materia, sigla: String(it.sigla || '').trim(), topico });
    }
    return list;
  }

  function populateHoursTopicsDatalist() {
    if (!dlHoursTopics) return;
    const selectedMat =
      selHoursMateria?.value && selHoursMateria.value !== '__custom__'
        ? selHoursMateria.value.trim().toLowerCase()
        : '';
    const catalog = getEditalTopicsFromState();
    const filtered = selectedMat
      ? catalog.filter((t) => t.materia.toLowerCase() === selectedMat)
      : catalog;
    const finalList = filtered.length > 0 ? filtered : catalog;
    dlHoursTopics.innerHTML = finalList
      .slice(0, 300)
      .map((t) => `<option value="${escapeHtml(t.topico)}">${escapeHtml(t.materia)}</option>`)
      .join('');
  }

  function syncHoursEditalTopicMatch() {
    const typed = String(inpHoursConteudo?.value || '').trim().toLowerCase();
    matchedHoursEditalKey = '';
    if (!typed) {
      hintHoursEditalMatch?.classList.add('hidden');
      return;
    }
    const catalog = getEditalTopicsFromState();
    const selectedMat =
      selHoursMateria?.value && selHoursMateria.value !== '__custom__'
        ? selHoursMateria.value.trim().toLowerCase()
        : '';
    const match =
      catalog.find((t) => t.topico.toLowerCase() === typed && (!selectedMat || t.materia.toLowerCase() === selectedMat)) ||
      catalog.find((t) => t.topico.toLowerCase() === typed);

    if (match) {
      matchedHoursEditalKey = match.key;
      if (selHoursMateria) {
        const exactOpt = Array.from(selHoursMateria.options).find(
          (o) => o.value.toLowerCase() === match.materia.toLowerCase()
        );
        if (exactOpt) {
          selHoursMateria.value = exactOpt.value;
          wrapHoursCustomMateria?.classList.add('hidden');
        }
      }
      if (chkHoursMarkEdital) chkHoursMarkEdital.checked = true;
      if (hintHoursEditalMatch) {
        hintHoursEditalMatch.textContent = `✓ Tópico do edital identificado (${match.materia}) — cobertura será atualizada automaticamente.`;
        hintHoursEditalMatch.classList.remove('hidden');
      }
    } else if (hintHoursEditalMatch) {
      hintHoursEditalMatch.textContent = 'Tópico livre (não listado no edital ativo).';
      hintHoursEditalMatch.classList.remove('hidden');
    }
  }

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
    populateHoursTopicsDatalist();
    syncHoursEditalTopicMatch();
  });

  inpHoursConteudo?.addEventListener('input', syncHoursEditalTopicMatch);
  inpHoursConteudo?.addEventListener('change', syncHoursEditalTopicMatch);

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
        observacao: (inpHoursObs?.value || '').trim(),
        marksEditalTopic: Boolean(chkHoursMarkEdital?.checked),
        editalTopicKey: matchedHoursEditalKey || `${materia.toLowerCase()}::${conteudo.toLowerCase()}`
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
    const firebaseBadge = document.getElementById('student-session-firebase-badge');
    const lockBadge = document.getElementById('student-session-lock-badge');
    const tokenBadge = document.getElementById('student-session-token-badge');
    const coursesEl = document.getElementById('student-session-courses');
    const fbStatusTitle = document.getElementById('settings-firebase-status-title');
    const fbStatusDesc = document.getElementById('settings-firebase-status-desc');
    const fbOpenBtn = document.getElementById('btn-open-firebase-auth-settings');

    if (fbStatusTitle && fbStatusDesc) {
      if (state.firebaseUser) {
        const roleLabel =
          state.firebasePermission?.role === 'admin'
            ? 'Admin'
            : state.firebasePermission?.role === 'mentor'
              ? 'Mentor'
              : 'Aluno';
        fbStatusTitle.textContent = `🔐 Conectado via Firebase (${roleLabel}): ${state.firebaseUser.email || state.firebaseUser.uid}`;
        fbStatusDesc.textContent = state.firebasePermission
          ? 'Permissões vinculadas via Cloud Firestore ativas neste dispositivo.'
          : 'Conta autenticada, aguardando vínculo de cursos no Firestore.';
        if (fbOpenBtn) fbOpenBtn.textContent = 'Gerenciar Conta Firebase';
      } else {
        fbStatusTitle.textContent = '🔐 Login com E-mail/Senha (Firebase Auth + Firestore)';
        fbStatusDesc.textContent =
          'Entre com sua conta Firebase para carregar automaticamente seus cursos autorizados e isolar o painel por aluno.';
        if (fbOpenBtn) fbOpenBtn.textContent = 'Entrar / Conta Firebase';
      }
    }

    if (session) {
      if (badge) {
        badge.textContent = session.authProvider === 'firebase' ? 'Firebase Auth Ativo' : 'Modo Aluno Ativo';
        badge.className = 'badge badge-success';
      }
      activeCard?.classList.remove('hidden');
      formWrap?.classList.add('hidden');

      if (nameEl) {
        nameEl.textContent = session.studentName || state.studentName || session.email || session.studentId || 'Aluno';
      }
      firebaseBadge?.classList.toggle('hidden', session.authProvider !== 'firebase');
      lockBadge?.classList.toggle('hidden', !cfg.lockProfile);
      tokenBadge?.classList.toggle('hidden', !session.studentToken);

      if (coursesEl) {
        const hasWildcard = (session.allowedProfiles || []).includes('*');
        const labels = hasWildcard
          ? ['Todos os perfis (Acesso total)']
          : (session.allowedProfiles || []).map((id) => {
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
          const checked = selectedIds.has(p.id) || selectedIds.has('*') ? 'checked' : '';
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

  document.getElementById('btn-open-firebase-auth-settings')?.addEventListener('click', () => {
    closeModal('modal-settings');
    actions.openFirebaseAuthModal();
  });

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

    const activePreset = resolveContestPresetForProfile(window.ESTUDO_CONFIG || {});
    if (subEl) {
      subEl.textContent = `Concurso ativo: ${activePreset.contestName} (${window.ESTUDO_CONFIG?.id || 'trt-rs'}) · ${tree.length} matérias · ${totalTopics} tópicos · ${totalBlocks} blocos (C1) — área BX:CF protegida.`;
    }
    const sylPresetBtn = document.getElementById('btn-syl-incidence-preset');
    if (sylPresetBtn) {
      sylPresetBtn.title = activePreset.buttonTooltip;
      sylPresetBtn.textContent = `🎯 ${activePreset.buttonLabel}`;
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

    const prioMap = state.priorityMeta || {};

    listEl.innerHTML = filtered
      .map((subj) => {
        const isOpen = Boolean(q) || sylExpanded.has(subj.key);
        const isEditingSubj =
          sylEditingTarget && sylEditingTarget.type === 'materia' && sylEditingTarget.key === subj.key;
        const isAddingTopic = sylAddingTopicFor === subj.key;
        const subjMeta = resolveSubjectMeta(prioMap, subj.materia, subj.sigla);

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
                <textarea name="topics" rows="2" placeholder="Digite 1 ou mais tópicos (um por linha; opcional: [alta], [media], [baixa])…" required></textarea>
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

                  const tMeta = resolveItemMeta(prioMap, {
                    materia: subj.materia,
                    materiaRaw: subj.materiaRaw,
                    sigla: subj.sigla,
                    filtro: t.topico
                  });
                  const originPill =
                    tMeta.origin === 'novo'
                      ? '<span class="origin-pill is-novo">NOVO</span>'
                      : tMeta.origin === 'comum'
                        ? '<span class="origin-pill is-comum">Comum</span>'
                        : '';

                  return `
                    <div class="syl-topic-row">
                      <div class="syl-topic-info">
                        <span class="syl-topic-name">${escapeHtml(t.topico)}</span>
                        <span class="syl-topic-meta">
                          ${originPill}
                          <span class="badge badge-neutral">${t.blocos.length} bl.</span>
                          ${t.totalQuestions > 0 ? `<span class="badge badge-info">${t.totalQuestions} q.</span>` : ''}
                        </span>
                      </div>
                      <div class="syl-row-actions">
                        <select class="prio-select is-${tMeta.code.toLowerCase()}"
                          data-syl-topic-prio="${escapeHtml(subj.key)}"
                          data-topic-name="${escapeHtml(t.topico)}"
                          aria-label="Prioridade do tópico ${escapeHtml(t.topico)}"
                          title="Prioridade / Incidência do tópico">
                          <option value="alta" ${tMeta.key === 'alta' ? 'selected' : ''}>P1 Alta</option>
                          <option value="media" ${tMeta.key === 'media' ? 'selected' : ''}>P2 Média</option>
                          <option value="baixa" ${tMeta.key === 'baixa' ? 'selected' : ''}>P3 Baixa</option>
                        </select>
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
                <select class="prio-select is-${subjMeta.code.toLowerCase()}"
                  data-syl-subj-prio="${escapeHtml(subj.key)}"
                  aria-label="Prioridade da matéria ${escapeHtml(subj.materia)}"
                  title="Prioridade / Incidência da matéria">
                  <option value="alta" ${subjMeta.key === 'alta' ? 'selected' : ''}>P1 Alta</option>
                  <option value="media" ${subjMeta.key === 'media' ? 'selected' : ''}>P2 Média</option>
                  <option value="baixa" ${subjMeta.key === 'baixa' ? 'selected' : ''}>P3 Baixa</option>
                </select>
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

    listEl.querySelectorAll('[data-syl-subj-prio]').forEach((sel) => {
      sel.addEventListener('change', async () => {
        const subj = subjByKey.get(sel.dataset.sylSubjPrio);
        if (!subj) return;
        const priority = normalizePriority(sel.value);
        await actions.updatePriorityMeta([
          {
            type: 'subject',
            sigla: subj.sigla,
            materia: subj.materia,
            priority,
            weight: priorityToWeight(priority)
          }
        ]);
        renderSyllabusVisualList();
      });
    });

    listEl.querySelectorAll('[data-syl-topic-prio]').forEach((sel) => {
      sel.addEventListener('change', async () => {
        const subj = subjByKey.get(sel.dataset.sylTopicPrio);
        const topico = sel.dataset.topicName || '';
        if (!subj || !topico) return;
        const priority = normalizePriority(sel.value);
        await actions.updatePriorityMeta([
          {
            type: 'topic',
            sigla: subj.sigla,
            materia: subj.materia,
            topico,
            priority,
            weight: priorityToWeight(priority)
          }
        ]);
        renderSyllabusVisualList();
      });
    });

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
        const rawLines = String(form.elements.topics?.value || '')
          .split(/\r?\n/)
          .map((l) => l.replace(/^[-•*]\s*/, '').trim())
          .filter(Boolean);
        if (rawLines.length === 0) return;

        const subjPrio = resolveSubjectMeta(getState().priorityMeta || {}, subj.materia, subj.sigla);
        const mode = form.elements.blocksMode?.value || 'abc';
        const blocos = mode === 'single' ? ['A'] : ['A', 'B', 'C'];
        const submitBtn = form.querySelector('button[type="submit"]');
        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.textContent = 'Salvando…';
        }
        try {
          const parsedItems = rawLines.map((line) => {
            const parsed = extractPriorityAndOriginMarkers(line);
            const effPrio = parsed.priority || subjPrio.key || 'media';
            return {
              materia: subj.materiaRaw || subj.materia,
              sigla: subj.sigla,
              topico: parsed.cleanText || line,
              blocos,
              priority: effPrio,
              weight: priorityToWeight(effPrio),
              origin: parsed.origin || ''
            };
          });
          await actions.addSyllabusItems(parsedItems, mode);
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
                .map((it) => {
                  const pInfo = getPriorityInfo(it.priority);
                  const origBadge = it.origin === 'novo' ? ' <span class="origin-pill is-novo">NOVO</span>' : '';
                  return `<li><span class="badge badge-success">+ Novo</span> <span class="prio-pill is-${pInfo.code.toLowerCase()}">${pInfo.code}</span>${origBadge} <strong>${escapeHtml(it.materia)}${it.sigla ? ` [${escapeHtml(it.sigla)}]` : ''}:</strong> ${escapeHtml(it.topico)} <span class="field-hint">(${it.blocos.length} bl.)</span></li>`;
                })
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

  document.getElementById('btn-syl-incidence-preset')?.addEventListener('click', () => {
    actions.openPriorityPresetModal();
  });

  document.getElementById('btn-syl-open-compare')?.addEventListener('click', () => {
    closeModal('modal-syllabus');
    actions.openCompareEditaisModal();
  });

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
    const subjPriority = normalizePriority(document.getElementById('syl-new-priority')?.value || 'media');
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
      const itemsToAdd = topicLines.map((line) => {
        const parsed = extractPriorityAndOriginMarkers(line);
        const effPrio = parsed.priority || subjPriority;
        return {
          materia,
          sigla,
          topico: parsed.cleanText || line,
          blocos,
          priority: effPrio,
          weight: priorityToWeight(effPrio),
          origin: parsed.origin || ''
        };
      });
      await actions.addSyllabusItems(itemsToAdd, mode, [
        {
          type: 'subject',
          sigla,
          materia,
          priority: subjPriority,
          weight: priorityToWeight(subjPriority)
        }
      ]);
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
    const prioMap = state.priorityMeta || {};
    const tree = buildSyllabusTree(getRawItems());
    const text = subjectsToEditorText(
      tree.map((s) => {
        const sm = resolveSubjectMeta(prioMap, s.materia, s.sigla);
        return {
          materia: s.materia,
          sigla: s.sigla,
          priority: sm.key,
          topics: s.topics.map((t) => t.topico),
          topicMeta: s.topics.map((t) => {
            const tm = resolveItemMeta(prioMap, {
              materia: s.materia,
              materiaRaw: s.materiaRaw,
              sigla: s.sigla,
              filtro: t.topico
            });
            return { priority: tm.key, origin: tm.origin };
          })
        };
      })
    );
    if (sylBatchText) {
      sylBatchText.value = text;
      updateSyllabusBatchPreview();
    }
    actions.toast('Edital atual carregado no editor com suas prioridades.', 'default');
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
  let wizStudentMode = false;

  function setWizardStudentMode(on) {
    wizStudentMode = Boolean(on);
    const titleEl = document.getElementById('modal-create-plan-title');
    if (titleEl) {
      titleEl.textContent = wizStudentMode
        ? 'Criar Meu Cronograma (salvo na sua conta)'
        : 'Criar Cronograma do Zero & Nova Planilha';
    }
    // Campos exclusivos do mentor (nova planilha / novo perfil) ficam ocultos e não obrigatórios para o aluno
    [inpWizId, inpWizExam].forEach((el) => {
      if (!el) return;
      el.required = !wizStudentMode;
      el.closest('.form-field')?.classList.toggle('hidden', wizStudentMode);
    });
    chkWizShare?.closest('.wizard-options-row')?.classList.toggle('hidden', wizStudentMode);
    const submitBtn = document.getElementById('btn-wiz-create');
    if (submitBtn) {
      submitBtn.textContent = wizStudentMode ? 'Salvar Meu Cronograma' : 'Criar Planilha no Google Sheets';
    }
  }

  const selWizQBaseMode = document.getElementById('wiz-q-base-mode');
  const inpWizQBaseVal = document.getElementById('wiz-q-base-value');
  const lblWizQBaseVal = document.getElementById('wiz-q-base-value-label');
  const wrapWizQBaseVal = document.getElementById('wiz-q-base-value-wrap');
  const selWizQDayMode = document.getElementById('wiz-q-day-mode');
  const selWizQProgMode = document.getElementById('wiz-q-prog-mode');
  const inpWizQRampPct = document.getElementById('wiz-q-ramp-pct');
  const wrapWizQRamp = document.getElementById('wiz-q-ramp-wrap');
  const inpWizQCap = document.getElementById('wiz-q-cap');
  const pillWizQCriteria = document.getElementById('wiz-q-criteria-pill');
  const hintWizQPreview = document.getElementById('wiz-q-preview-hint');

  function readWizardQuestionGoal() {
    const dayValues = {};
    QUESTION_DAY_KEYS.forEach((dk) => {
      const inp = document.querySelector(`[data-wiz-qday="${dk}"]`);
      dayValues[dk] = inp ? Number(inp.value) : 1;
    });
    return normalizeQuestionGoalConfig({
      baseMode: selWizQBaseMode?.value || 'daily',
      baseValue: Number(inpWizQBaseVal?.value ?? 20),
      dayVariationMode: selWizQDayMode?.value || 'multiplier',
      dayValues,
      progressionMode: selWizQProgMode?.value || 'none',
      monthlyRampPct: Number(inpWizQRampPct?.value ?? 10),
      finalStretchCap: Number(inpWizQCap?.value ?? 0)
    });
  }

  function populateWizardQuestionGoal(rawCfg) {
    const cfg = normalizeQuestionGoalConfig(rawCfg);
    if (selWizQBaseMode) selWizQBaseMode.value = cfg.baseMode;
    if (inpWizQBaseVal) inpWizQBaseVal.value = String(cfg.baseValue);
    if (selWizQDayMode) selWizQDayMode.value = cfg.dayVariationMode;
    if (selWizQProgMode) selWizQProgMode.value = cfg.progressionMode;
    if (inpWizQRampPct) inpWizQRampPct.value = String(cfg.monthlyRampPct);
    if (inpWizQCap) inpWizQCap.value = String(cfg.finalStretchCap);
    QUESTION_DAY_KEYS.forEach((dk) => {
      const inp = document.querySelector(`[data-wiz-qday="${dk}"]`);
      if (inp) {
        inp.step = cfg.dayVariationMode === 'fixed' ? '1' : '0.25';
        inp.value = String(cfg.dayValues[dk]);
      }
    });
    syncWizardQuestionGoalUI();
  }

  function syncWizardQuestionGoalUI() {
    const cfg = readWizardQuestionGoal();
    const isNone = cfg.baseMode === 'none';
    if (wrapWizQBaseVal) wrapWizQBaseVal.classList.toggle('hidden', isNone);
    if (lblWizQBaseVal) {
      lblWizQBaseVal.textContent =
        cfg.baseMode === 'weekly' ? 'Meta base (questões/semana)' : 'Meta base (questões/dia)';
    }
    if (wrapWizQRamp) wrapWizQRamp.classList.toggle('hidden', cfg.progressionMode !== 'monthly_pct');
    QUESTION_DAY_KEYS.forEach((dk) => {
      const inp = document.querySelector(`[data-wiz-qday="${dk}"]`);
      if (inp) {
        inp.step = cfg.dayVariationMode === 'fixed' ? '1' : '0.25';
        inp.disabled = isNone;
      }
    });
    const desc = describeQuestionGoalCriteria(cfg);
    if (pillWizQCriteria) pillWizQCriteria.textContent = desc.shortLabel;
    if (hintWizQPreview) {
      const w1 = computeWeeklyQuestionEstimate(cfg, 1);
      const w8 = computeWeeklyQuestionEstimate(cfg, 8);
      hintWizQPreview.textContent = isNone
        ? 'Modo leitura/revisão pura (0 questões obrigatórias). Você ainda pode definir questões manualmente em disciplinas específicas.'
        : `Semana 1: ~${w1.total} q/sem · Semana 8: ~${w8.total} q/sem · ${desc.fullLabel}`;
    }
    return cfg;
  }

  [selWizQBaseMode, inpWizQBaseVal, selWizQDayMode, selWizQProgMode, inpWizQRampPct, inpWizQCap].forEach((el) => {
    el?.addEventListener('input', syncWizardQuestionGoalUI);
    el?.addEventListener('change', syncWizardQuestionGoalUI);
  });
  document.querySelectorAll('[data-wiz-qday]').forEach((inp) => {
    inp.addEventListener('input', syncWizardQuestionGoalUI);
    inp.addEventListener('change', syncWizardQuestionGoalUI);
  });

  function buildStudentScheduleItemsFromWizard(subjects, est, questionGoal) {
    const dayOrder = ['seg', 'ter', 'qua', 'qui', 'sex', 'sab', 'dom'];
    const activeDays = dayOrder.slice(0, Math.max(1, Math.min(7, Number(est.daysPerWeek) || 6)));
    const singleBlock = selWizBlocksMode?.value === 'single';
    const blocks = ['A', 'B', 'C'];
    const fallbackQ =
      questionGoal?.baseMode === 'none'
        ? 0
        : Math.max(0, Math.round(Number(questionGoal?.baseValue) || 0));
    return subjects.slice(0, 200).map((s, i) => {
      const d1 = activeDays[i % activeDays.length];
      const d2 = activeDays[(i + Math.ceil(activeDays.length / 2)) % activeDays.length];
      return {
        disciplina: String(s.materia || '').trim(),
        topico: (s.topics || []).slice(0, 3).join('; '),
        bloco: singleBlock ? 'Único' : blocks[i % 3],
        days: [...new Set([d1, d2])],
        minutes: est.minutesPerBlock || 60,
        questionsMode: 'auto',
        questionsGoal: fallbackQ,
        priority: s.priority || 'media'
      };
    });
  }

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
    const questionGoal = readWizardQuestionGoal();
    const planWeeks = generateStudyPlanWeeks({
      subjects,
      blocksMode: selWizBlocksMode.value,
      startDate: inpWizStart.value,
      targetWeeks: est.targetWeeks,
      daysPerWeek: est.daysPerWeek,
      minutesPerBlock: est.minutesPerBlock,
      questionGoal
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
    const questionGoal = readWizardQuestionGoal();
    if (wizStudentMode) {
      if (subjects.length === 0) {
        actions.toast('Informe ao menos 1 matéria (# Matéria) para criar seu cronograma.', 'warning');
        return;
      }
      const submitBtnStu = document.getElementById('btn-wiz-create');
      submitBtnStu.disabled = true;
      submitBtnStu.textContent = 'Salvando na sua conta…';
      try {
        const targetWeeks = Math.max(
          1,
          Math.min(MAX_GOAL_WEEKS, Math.round(Number(est.targetWeeks || inpWizWeeks?.value || 16)))
        );
        const wizardStructureMode = selWizBlocksMode?.value === 'single' ? 'enxuto' : 'completo';
        const goalPatch = {
          startDate: inpWizStart?.value || new Date().toISOString().slice(0, 10),
          targetWeeks,
          daysPerWeek: est.daysPerWeek,
          hoursPerDay: est.hoursPerDay,
          structureMode: wizardStructureMode,
          blockMinutes: est.minutesPerBlock
        };
        const ok = await actions.replaceStudentSchedule(
          buildStudentScheduleItemsFromWizard(subjects, est, questionGoal),
          goalPatch,
          questionGoal
        );
        if (ok !== false) closeModal('modal-create-plan');
      } finally {
        submitBtnStu.disabled = false;
        submitBtnStu.textContent = 'Salvar Meu Cronograma';
      }
      return;
    }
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
            minutesPerBlock: est.minutesPerBlock,
            questionGoal
          })
        : [];
      actions.saveQuestionGoal?.(questionGoal, { silent: true });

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

  // =========================================================================
  // Modal 10: IA Cronograma (Prompt Estruturado + Endpoint Opcional)
  // =========================================================================
  const aiContextStrip = document.getElementById('ai-context-strip');
  const selAiFocus = document.getElementById('ai-focus-select');
  const selAiProvider = document.getElementById('ai-provider-select');
  const inpAiExtraNotes = document.getElementById('ai-extra-notes');
  const txtAiPrompt = document.getElementById('ai-schedule-prompt');
  const inpAiEndpointUrl = document.getElementById('ai-endpoint-url');
  const btnAiRebuild = document.getElementById('btn-ai-rebuild-prompt');
  const btnAiCopyOnly = document.getElementById('btn-ai-copy-only');
  const btnAiCopyOpen = document.getElementById('btn-ai-copy-open');
  const btnAiRunEndpoint = document.getElementById('btn-ai-run-endpoint');
  const boxAiEndpointResult = document.getElementById('ai-endpoint-result');

  function refreshAiPromptContent() {
    const state = getState();
    const cfg = window.ESTUDO_CONFIG || {};
    const focus = selAiFocus?.value || 'balanced';
    const extraNotes = inpAiExtraNotes?.value || '';
    const prompt = buildAiSchedulePrompt(state, cfg, { focus, extraNotes });
    if (txtAiPrompt) txtAiPrompt.value = prompt;

    const payload = buildAiSchedulePayload(state, cfg, { focus, extraNotes });
    if (aiContextStrip) {
      const utilText = payload.goal.utilizationPct !== null ? `${payload.goal.utilizationPct}% cap.` : '—';
      aiContextStrip.innerHTML = `
        <span>
          <strong>${escapeHtml(payload.profile.exam)}</strong> ·
          Cobertura: <strong>${payload.progress.topicosEstudados}/${payload.progress.totalTopicos}</strong> (${String(payload.progress.pctEdital).replace('.', ',')}%) ·
          <strong>${String(payload.goal.hoursPerWeekBudget).replace('.', ',')}h/sem</strong> ·
          Meta: <strong>${payload.goal.targetWeeks} sem.</strong> (${utilText}) ·
          Pontos fracos: <strong>${payload.weakTopics.length}</strong>
        </span>
      `;
    }
    saveAiSchedulePrefs(
      {
        focus,
        provider: selAiProvider?.value || 'chatgpt',
        endpointUrl: inpAiEndpointUrl?.value?.trim() || '/api/ai-schedule',
        extraNotes
      },
      cfg.id
    );
  }

  async function copyTextSafe(text) {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }

  selAiFocus?.addEventListener('change', refreshAiPromptContent);
  selAiProvider?.addEventListener('change', () => {
    saveAiSchedulePrefs({ provider: selAiProvider.value }, window.ESTUDO_CONFIG?.id);
  });
  inpAiExtraNotes?.addEventListener('input', refreshAiPromptContent);
  inpAiEndpointUrl?.addEventListener('change', () => {
    saveAiSchedulePrefs({ endpointUrl: inpAiEndpointUrl.value.trim() || '/api/ai-schedule' }, window.ESTUDO_CONFIG?.id);
  });
  btnAiRebuild?.addEventListener('click', () => {
    refreshAiPromptContent();
    actions.toast('Prompt atualizado com os dados mais recentes do perfil.', 'info');
  });

  const boxAiCopyFeedback = document.getElementById('ai-copy-feedback');
  let aiCopyFeedbackTimer = null;

  function showAiCopyFeedback(msg, tone = 'success') {
    if (!boxAiCopyFeedback) return;
    boxAiCopyFeedback.textContent = msg;
    boxAiCopyFeedback.className = `ai-copy-feedback is-${tone}`;
    boxAiCopyFeedback.classList.remove('hidden');
    if (aiCopyFeedbackTimer) clearTimeout(aiCopyFeedbackTimer);
    aiCopyFeedbackTimer = setTimeout(() => {
      boxAiCopyFeedback.classList.add('hidden');
    }, 5000);
  }

  btnAiCopyOnly?.addEventListener('click', async () => {
    const text = txtAiPrompt?.value?.trim();
    if (!text) return;
    const prevLabel = btnAiCopyOnly.textContent;
    try {
      await copyTextSafe(text);
      btnAiCopyOnly.textContent = '✓ Prompt copiado!';
      setTimeout(() => {
        btnAiCopyOnly.textContent = prevLabel;
      }, 2200);
      showAiCopyFeedback('✓ Prompt estruturado copiado para a área de transferência!', 'success');
      actions.toast('Prompt estruturado copiado para a área de transferência!', 'success');
    } catch {
      showAiCopyFeedback('Selecione o texto do prompt acima e copie manualmente (Ctrl+C).', 'warning');
      actions.toast('Selecione o texto do prompt e copie manualmente (Ctrl+C).', 'warning');
    }
  });

  btnAiCopyOpen?.addEventListener('click', async () => {
    const text = txtAiPrompt?.value?.trim();
    if (!text) return;
    const providerId = selAiProvider?.value || 'chatgpt';
    const provider = AI_PROVIDERS.find((p) => p.id === providerId) || AI_PROVIDERS[0];
    let copied = false;
    try {
      copied = await copyTextSafe(text);
    } catch {
      copied = false;
    }

    const hostLabel = provider.id === 'chatgpt' ? 'chatgpt.com' : provider.label;
    showAiCopyFeedback(
      copied
        ? `✓ Prompt copiado! Confirme para abrir ${hostLabel} em uma nova aba.`
        : `Prompt pronto! Confirme para abrir ${hostLabel} em uma nova aba.`,
      'success'
    );

    const proceed = window.confirm(
      `${copied ? 'Prompt copiado para a área de transferência!\n\n' : ''}Deseja abrir ${provider.label} (${hostLabel}) em uma nova aba?\n\nSe o texto não preencher automaticamente, cole com Ctrl+V.`
    );
    if (!proceed) {
      actions.toast('Prompt mantido na área de transferência. Você pode colá-lo na IA quando preferir.', 'info');
      return;
    }

    const url = provider.buildUrl(text);
    window.open(url, '_blank', 'noopener,noreferrer');
    actions.toast(`Abrindo ${provider.label} em nova aba — cole (Ctrl+V) se necessário.`, 'success');
  });

  btnAiRunEndpoint?.addEventListener('click', async () => {
    const state = getState();
    const cfg = window.ESTUDO_CONFIG || {};
    const endpointUrl = inpAiEndpointUrl?.value?.trim() || '/api/ai-schedule';
    const payload = buildAiSchedulePayload(state, cfg, {
      focus: selAiFocus?.value || 'balanced',
      extraNotes: inpAiExtraNotes?.value || ''
    });
    const prompt = txtAiPrompt?.value?.trim() || buildAiSchedulePrompt(state, cfg);

    btnAiRunEndpoint.disabled = true;
    btnAiRunEndpoint.textContent = 'Gerando…';
    try {
      const res = await requestAiScheduleSuggestion(endpointUrl, payload, prompt);
      if (boxAiEndpointResult) {
        const adjHtml = Array.isArray(res.adjustments) && res.adjustments.length > 0
          ? `<ul class="ai-res-list">${res.adjustments.map((a) => `<li>${escapeHtml(a)}</li>`).join('')}</ul>`
          : '';
        const weekHtml = Array.isArray(res.weeklyPlan) && res.weeklyPlan.length > 0
          ? `<div class="ai-res-week">${res.weeklyPlan
              .map(
                (d) => `
                  <div class="ai-res-day">
                    <strong>${escapeHtml(d.day)}</strong>
                    <span>${(d.slots || []).map((sl) => `[${escapeHtml(sl.sigla)}] ${escapeHtml(sl.topic)} (${sl.minutes}m)`).join(' · ')}</span>
                  </div>
                `
              )
              .join('')}</div>`
          : '';
        const fallbackMd = !weekHtml && res.markdown ? `<pre class="code-block">${escapeHtml(res.markdown)}</pre>` : '';
        boxAiEndpointResult.innerHTML = `
          <div class="ai-res-head">
            <strong>${escapeHtml(res.summary || 'Sugestão de cronograma gerada')}</strong>
            <button type="button" class="btn btn-ghost btn-xs" id="btn-ai-copy-result">Copiar sugestão</button>
          </div>
          ${adjHtml}
          ${weekHtml}
          ${fallbackMd}
        `;
        boxAiEndpointResult.classList.remove('hidden');
        boxAiEndpointResult.querySelector('#btn-ai-copy-result')?.addEventListener('click', async () => {
          const md = res.markdown || res.summary || '';
          if (md) {
            await copyTextSafe(md).catch(() => {});
            actions.toast('Sugestão copiada!', 'success');
          }
        });
      }
      actions.toast('Sugestão de cronograma gerada com sucesso!', 'success');
    } catch (err) {
      actions.toast(err instanceof Error ? err.message : 'Erro ao consultar endpoint de sugestão.', 'danger');
    } finally {
      btnAiRunEndpoint.disabled = false;
      btnAiRunEndpoint.textContent = 'Gerar sugestão';
    }
  });

  // =========================================================================
  // Modal 11: Conferência de PDF das Aulas
  // =========================================================================
  const formPdfCheck = document.getElementById('form-pdf-check');
  const inpPdfCheckUrl = document.getElementById('pdf-check-url');
  const btnPdfCheckOpenUrl = document.getElementById('btn-pdf-check-open-url');
  const inpPdfCheckRef = document.getElementById('pdf-check-ref');
  const inpPdfCheckFilePicker = document.getElementById('pdf-check-file-picker');
  const inpPdfCheckTotal = document.getElementById('pdf-check-total-pages');
  const inpPdfCheckCurrent = document.getElementById('pdf-check-current-page');
  const chkPdfCheckDone = document.getElementById('pdf-check-done');
  const chkPdfCheckSummary = document.getElementById('pdf-check-summary');
  const chkPdfCheckQuestions = document.getElementById('pdf-check-questions');
  const btnPdfCheckClear = document.getElementById('btn-pdf-check-clear');

  let currentPdfCheckCtx = null;

  function updatePdfCheckPreview() {
    const cleanUrl = sanitizePdfUrl(inpPdfCheckUrl?.value || '');
    if (btnPdfCheckOpenUrl) {
      if (cleanUrl) {
        btnPdfCheckOpenUrl.href = cleanUrl;
        btnPdfCheckOpenUrl.classList.remove('hidden');
      } else {
        btnPdfCheckOpenUrl.href = '#';
        btnPdfCheckOpenUrl.classList.add('hidden');
      }
    }

    const prog = computePdfCheckProgress({
      pdfUrl: cleanUrl,
      pdfRef: inpPdfCheckRef?.value || '',
      totalPages: Number(inpPdfCheckTotal?.value || 0),
      currentPage: Number(inpPdfCheckCurrent?.value || 0),
      pdfDone: Boolean(chkPdfCheckDone?.checked),
      summaryDone: Boolean(chkPdfCheckSummary?.checked),
      questionsDone: Boolean(chkPdfCheckQuestions?.checked)
    });

    const lbl = document.getElementById('pdf-check-progress-label');
    const pctEl = document.getElementById('pdf-check-pages-pct');
    const fill = document.getElementById('pdf-check-progress-fill');
    if (lbl) lbl.textContent = `Checklist: ${prog.checksDone}/${prog.totalChecks} concluídos`;
    if (pctEl) {
      pctEl.textContent =
        prog.pagePct !== null
          ? `${prog.pagePct}% das páginas`
          : prog.isComplete
            ? '100% conferido'
            : '—';
    }
    if (fill) {
      const barW = prog.pagePct !== null ? prog.pagePct : Math.round((prog.checksDone / 3) * 100);
      fill.style.width = `${barW}%`;
      fill.className = `goal-mini-fill is-${prog.isComplete ? 'success' : 'info'}`;
    }
  }

  inpPdfCheckFilePicker?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file && inpPdfCheckRef) {
      // Lê APENAS o nome do arquivo — nunca carrega nem salva o binário do PDF
      inpPdfCheckRef.value = String(file.name || '').slice(0, 180);
      updatePdfCheckPreview();
      actions.toast(`Referência "${file.name}" vinculada (somente nome, sem armazenar arquivo pesado).`, 'info');
    }
    e.target.value = '';
  });

  [
    inpPdfCheckUrl,
    inpPdfCheckRef,
    inpPdfCheckTotal,
    inpPdfCheckCurrent,
    chkPdfCheckDone,
    chkPdfCheckSummary,
    chkPdfCheckQuestions
  ].forEach((el) => {
    el?.addEventListener('input', updatePdfCheckPreview);
    el?.addEventListener('change', updatePdfCheckPreview);
  });

  formPdfCheck?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!currentPdfCheckCtx) return;

    const rawUrl = (inpPdfCheckUrl?.value || '').trim();
    const safeUrl = sanitizePdfUrl(rawUrl);
    if (rawUrl && !safeUrl) {
      actions.toast('Informe um link válido começando com http:// ou https://', 'warning');
      return;
    }

    const submitBtn = document.getElementById('btn-pdf-check-submit');
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Salvando…';
    }

    try {
      const record = normalizePdfCheckRecord({
        ...currentPdfCheckCtx,
        pdfUrl: safeUrl,
        pdfRef: (inpPdfCheckRef?.value || '').trim(),
        totalPages: Number(inpPdfCheckTotal?.value || 0),
        currentPage: Number(inpPdfCheckCurrent?.value || 0),
        pdfDone: Boolean(chkPdfCheckDone?.checked),
        summaryDone: Boolean(chkPdfCheckSummary?.checked),
        questionsDone: Boolean(chkPdfCheckQuestions?.checked),
        updatedAt: new Date().toISOString()
      });
      await actions.savePdfCheck(record, { clear: false });
      closeModal('modal-pdf-check');
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Salvar Conferência';
      }
    }
  });

  btnPdfCheckClear?.addEventListener('click', async () => {
    if (!currentPdfCheckCtx) return;
    btnPdfCheckClear.disabled = true;
    try {
      const cleared = normalizePdfCheckRecord({
        ...currentPdfCheckCtx,
        pdfUrl: '',
        pdfRef: '',
        totalPages: 0,
        currentPage: 0,
        pdfDone: false,
        summaryDone: false,
        questionsDone: false,
        updatedAt: new Date().toISOString()
      });
      await actions.savePdfCheck(cleared, { clear: true });
      closeModal('modal-pdf-check');
    } finally {
      btnPdfCheckClear.disabled = false;
    }
  });

  // =========================================================================
  // Modal 8: Comparador / Cruzamento de Editais (#modal-compare-editais)
  // =========================================================================
  const selCompareBase = document.getElementById('compare-base-profile');
  const selCompareBProfile = document.getElementById('compare-b-profile');
  const wrapCompareBText = document.getElementById('compare-b-text-wrap');
  const wrapCompareBProfile = document.getElementById('compare-b-profile-wrap');
  const txtCompareB = document.getElementById('compare-b-text');
  const inpCompareBPdf = document.getElementById('compare-b-pdf-input');
  const elCompareBPdfStatus = document.getElementById('compare-b-pdf-status');
  const inpCompareLabel = document.getElementById('compare-label-input');
  const btnRunCompare = document.getElementById('btn-run-compare-editais');
  const secCompareResults = document.getElementById('compare-results-section');
  const gridCompareSummary = document.getElementById('compare-summary-grid');
  const listCompareItems = document.getElementById('compare-items-list');
  const inpCompareSearch = document.getElementById('compare-result-search');
  const chkCompareIncludeParcial = document.getElementById('compare-include-parcial');
  const btnCompareGenNew = document.getElementById('btn-compare-generate-new-plan');
  const btnCompareExport = document.getElementById('btn-compare-export-schedule');
  const elCompareBaseCount = document.getElementById('compare-base-count');

  let cmpSourceBMode = 'text'; // 'text' | 'profile'
  let cmpActiveFilter = 'all'; // 'all' | 'novo' | 'parcial' | 'comum'
  let cmpBaseItemsCache = [];
  let cmpNewSubjectsCache = [];
  let cmpManualOverrides = {};
  let cmpInheritOverrides = {};
  let cmpPriorityOverrides = {};
  let cmpLastResult = null;

  function setCompareSourceBMode(mode) {
    cmpSourceBMode = mode === 'profile' ? 'profile' : 'text';
    document.querySelectorAll('[data-compare-b-mode]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.compareBMode === cmpSourceBMode);
    });
    wrapCompareBText?.classList.toggle('hidden', cmpSourceBMode !== 'text');
    wrapCompareBProfile?.classList.toggle('hidden', cmpSourceBMode !== 'profile');
  }

  document.querySelectorAll('[data-compare-b-mode]').forEach((btn) => {
    btn.addEventListener('click', () => setCompareSourceBMode(btn.dataset.compareBMode));
  });

  function populateCompareProfileSelects() {
    const profiles = Object.values(window.ESTUDO_PROFILES || {});
    const activeId = window.ESTUDO_CONFIG?.id || 'trt-rs';

    const optsHtml = profiles
      .map((p) => {
        const title = String(p.appTitle || p.id).replace(/^Painel de Estudo\s*[—–-]\s*/i, '');
        return `<option value="${escapeHtml(p.id)}">${escapeHtml(title)}${p.id === activeId ? ' (ativo)' : ''}</option>`;
      })
      .join('');

    if (selCompareBase) {
      selCompareBase.innerHTML = optsHtml;
      selCompareBase.value = activeId;
    }
    if (selCompareBProfile) {
      const otherProfiles = profiles.filter((p) => p.id !== activeId);
      selCompareBProfile.innerHTML =
        otherProfiles.length > 0
          ? otherProfiles
              .map((p) => {
                const title = String(p.appTitle || p.id).replace(/^Painel de Estudo\s*[—–-]\s*/i, '');
                return `<option value="${escapeHtml(p.id)}">${escapeHtml(title)}</option>`;
              })
              .join('')
          : `<option value="">Nenhum outro perfil salvo (use "Colar texto / PDF")</option>`;
    }
  }

  inpCompareBPdf?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (elCompareBPdfStatus) elCompareBPdfStatus.textContent = `Extraindo texto de "${file.name}"…`;
    try {
      const parsed = await parseEditalPdfFile(file);
      const subjects = Array.isArray(parsed?.subjects) ? parsed.subjects : [];
      if (subjects.length > 0 && txtCompareB) {
        txtCompareB.value = subjectsToEditorText(subjects);
        if (inpCompareLabel && !inpCompareLabel.value.trim()) {
          inpCompareLabel.value = file.name.replace(/\.pdf$/i, '').slice(0, 60);
        }
        if (elCompareBPdfStatus) {
          elCompareBPdfStatus.textContent = `Extraído com sucesso: ${subjects.length} matéria(s) de "${file.name}". Clique em "Comparar Editais".`;
        }
      } else {
        if (elCompareBPdfStatus) {
          elCompareBPdfStatus.textContent = 'Não foi possível estruturar o PDF automaticamente; cole o texto manualmente acima.';
        }
      }
    } catch (err) {
      if (elCompareBPdfStatus) {
        elCompareBPdfStatus.textContent = `Erro ao ler PDF: ${err instanceof Error ? err.message : 'tente colar o texto.'}`;
      }
    } finally {
      e.target.value = '';
    }
  });

  function recomputeAndRenderCompareResults() {
    const state = getState();
    const goal = normalizeStudyGoal(window.ESTUDO_CONFIG?.studyGoal);
    const hoursPerWeekBudget = Math.max(1, (goal.daysPerWeek || 6) * (goal.hoursPerDay || 3));

    cmpLastResult = compareEditais({
      baseItems: cmpBaseItemsCache,
      newSubjects: cmpNewSubjectsCache,
      baseMetaMap: state.priorityMeta || {},
      structureMode: goal.structureMode,
      blockMinutes: goal.blockMinutes,
      hoursPerWeekBudget,
      manualOverrides: cmpManualOverrides,
      inheritHistoryOverrides: cmpInheritOverrides,
      priorityOverrides: cmpPriorityOverrides
    });

    const { items, summary } = cmpLastResult;
    secCompareResults?.classList.remove('hidden');

    const elAll = document.getElementById('cmp-cnt-all');
    const elNovo = document.getElementById('cmp-cnt-novo');
    const elParcial = document.getElementById('cmp-cnt-parcial');
    const elComum = document.getElementById('cmp-cnt-comum');
    if (elAll) elAll.textContent = String(summary.totalNewEdital);
    if (elNovo) elNovo.textContent = String(summary.novoCount);
    if (elParcial) elParcial.textContent = String(summary.parcialCount);
    if (elComum) elComum.textContent = String(summary.comumCount);

    const includeParcial = Boolean(chkCompareIncludeParcial?.checked);
    const effectiveNewCount = summary.novoCount + (includeParcial ? summary.parcialCount : 0);
    const effectiveNewBlocks = summary.novoBlocks + (includeParcial ? summary.parcialBlocks : 0);
    const effectiveNewHours = summary.novoHours + (includeParcial ? summary.parcialHours : 0);

    if (gridCompareSummary) {
      gridCompareSummary.innerHTML = `
        <div class="compare-kpi-box is-overlap">
          <span>Aproveitamento entre editais</span>
          <strong class="mono">${summary.overlapPct.toFixed(1).replace('.', ',')}%</strong>
          <small>${summary.comumCount} comuns de ${summary.totalNewEdital} tópicos</small>
        </div>
        <div class="compare-kpi-box is-novo">
          <span>Estudo Novo (exclusivo B)</span>
          <strong class="mono">${effectiveNewCount} tóp.</strong>
          <small>${summary.parcialCount} parcial(is) em revisão</small>
        </div>
        <div class="compare-kpi-box is-hours">
          <span>Horas só p/ Estudo Novo</span>
          <strong class="mono">${effectiveNewHours.toFixed(1).replace('.', ',')}h</strong>
          <small>${effectiveNewBlocks} bl. · ${summary.blockMinutes} min/bl (${summary.structureMode === 'enxuto' ? 'Enxuto' : 'A/B/C'})</small>
        </div>
        <div class="compare-kpi-box is-review">
          <span>Revisão de comuns fracos</span>
          <strong class="mono">${summary.weakComumCount} tóp.</strong>
          <small>${summary.novoWeeks > 0 ? `~${summary.novoWeeks} sem. p/ zerar o novo` : 'Edital coberto'}</small>
        </div>
      `;
    }

    if (btnCompareGenNew) btnCompareGenNew.disabled = effectiveNewCount === 0 && summary.weakComumCount === 0;
    if (btnCompareExport) {
      btnCompareExport.disabled = effectiveNewCount === 0 && summary.comumCount === 0;
      btnCompareExport.textContent =
        effectiveNewCount > 0
          ? `Exportar ${effectiveNewCount} tópico${effectiveNewCount === 1 ? '' : 's'} NOVO(s) no cronograma`
          : 'Salvar metadados (sem duplicar comuns)';
    }

    const q = (inpCompareSearch?.value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();

    const filtered = items.filter((it) => {
      if (cmpActiveFilter !== 'all' && it.status !== cmpActiveFilter) return false;
      if (!q) return true;
      const hay = `${it.sigla} ${it.materia} ${it.topico} ${it.matchedBase?.filtro || ''}`
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
      return hay.includes(q);
    });

    if (!listCompareItems) return;
    if (filtered.length === 0) {
      listCompareItems.innerHTML = `<div class="hours-empty-state"><p>Nenhum item encontrado com o filtro atual.</p></div>`;
      return;
    }

    listCompareItems.innerHTML = filtered
      .map((it) => {
        const statusBadge =
          it.status === 'novo'
            ? '<span class="origin-pill is-novo">NOVO</span>'
            : it.status === 'parcial'
              ? `<span class="badge badge-warning">Parcial · ${it.scorePct}%</span>`
              : `<span class="badge badge-success">Comum · ${it.scorePct}%</span>`;

        const matchDetail =
          it.matchedBase && it.status !== 'novo'
            ? `<div class="compare-match-detail">
                 <span>Base A: <strong>${escapeHtml(it.matchedBase.sigla || it.matchedBase.materia)}</strong> — ${escapeHtml(it.matchedBase.filtro)}</span>
                 ${
                   it.matchedBase.studied
                     ? `<span class="badge badge-info">${it.matchedBase.totalQuestoes} q · ${formatPct(it.matchedBase.aproveitamento)}</span>`
                     : `<span class="badge badge-neutral">Ainda não estudado na Base A</span>`
                 }
               </div>`
            : it.matchedBase && it.scorePct >= 30
              ? `<div class="compare-match-detail"><span>Mais próximo na Base A (${it.scorePct}%): ${escapeHtml(it.matchedBase.filtro)}</span></div>`
              : '';

        let controlsHtml = '';
        if (it.status === 'parcial') {
          controlsHtml = `
            <button type="button" class="btn btn-secondary btn-xs" data-cmp-set-status="${escapeHtml(it.id)}" data-status="comum">✓ Vincular (Comum)</button>
            <button type="button" class="btn btn-primary btn-xs" data-cmp-set-status="${escapeHtml(it.id)}" data-status="novo">Tratar como NOVO</button>
          `;
        } else if (it.status === 'comum') {
          controlsHtml = `
            ${
              it.matchedBase?.studied
                ? `<label class="compare-inherit-chk"><input type="checkbox" data-cmp-inherit="${escapeHtml(it.id)}" ${it.inheritHistory ? 'checked' : ''}> Herdar histórico</label>`
                : ''
            }
            <button type="button" class="btn btn-ghost btn-xs" data-cmp-set-status="${escapeHtml(it.id)}" data-status="novo" title="Desvincular e estudar como novo">Desvincular</button>
          `;
        } else {
          controlsHtml = `
            ${
              it.isManualOverride
                ? `<button type="button" class="btn btn-ghost btn-xs" data-cmp-reset-status="${escapeHtml(it.id)}" title="Voltar à classificação automática">↺ Auto</button>`
                : ''
            }
          `;
        }

        return `
          <div class="compare-item-row is-${it.status}">
            <div class="compare-item-main">
              <div class="compare-item-top">
                ${statusBadge}
                <span class="sigla-tag">${escapeHtml(it.sigla || 'MAT')}</span>
                <strong>${escapeHtml(it.materia)}</strong>
                <span class="compare-item-topic">${escapeHtml(it.topico)}</span>
              </div>
              ${matchDetail}
            </div>
            <div class="compare-item-actions">
              <select class="prio-select is-${it.priorityCode.toLowerCase()}" data-cmp-prio="${escapeHtml(it.id)}" aria-label="Prioridade de ${escapeHtml(it.topico)}">
                <option value="alta" ${it.priority === 'alta' ? 'selected' : ''}>P1 Alta</option>
                <option value="media" ${it.priority === 'media' ? 'selected' : ''}>P2 Média</option>
                <option value="baixa" ${it.priority === 'baixa' ? 'selected' : ''}>P3 Baixa</option>
              </select>
              ${controlsHtml}
            </div>
          </div>
        `;
      })
      .join('');

    listCompareItems.querySelectorAll('[data-cmp-set-status]').forEach((btn) => {
      btn.addEventListener('click', () => {
        cmpManualOverrides[btn.dataset.cmpSetStatus] = btn.dataset.status;
        recomputeAndRenderCompareResults();
      });
    });

    listCompareItems.querySelectorAll('[data-cmp-reset-status]').forEach((btn) => {
      btn.addEventListener('click', () => {
        delete cmpManualOverrides[btn.dataset.cmpResetStatus];
        recomputeAndRenderCompareResults();
      });
    });

    listCompareItems.querySelectorAll('[data-cmp-inherit]').forEach((chk) => {
      chk.addEventListener('change', () => {
        cmpInheritOverrides[chk.dataset.cmpInherit] = chk.checked;
        recomputeAndRenderCompareResults();
      });
    });

    listCompareItems.querySelectorAll('[data-cmp-prio]').forEach((sel) => {
      sel.addEventListener('change', () => {
        cmpPriorityOverrides[sel.dataset.cmpPrio] = normalizePriority(sel.value);
        recomputeAndRenderCompareResults();
      });
    });
  }

  document.querySelectorAll('[data-compare-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      cmpActiveFilter = btn.dataset.compareFilter || 'all';
      document.querySelectorAll('[data-compare-filter]').forEach((b) => {
        b.classList.toggle('is-active', b.dataset.compareFilter === cmpActiveFilter);
      });
      if (cmpLastResult) recomputeAndRenderCompareResults();
    });
  });

  inpCompareSearch?.addEventListener('input', () => {
    if (cmpLastResult) recomputeAndRenderCompareResults();
  });

  chkCompareIncludeParcial?.addEventListener('change', () => {
    if (cmpLastResult) recomputeAndRenderCompareResults();
  });

  btnRunCompare?.addEventListener('click', async () => {
    const activeId = window.ESTUDO_CONFIG?.id || 'trt-rs';
    const baseProfileId = selCompareBase?.value || activeId;

    btnRunCompare.disabled = true;
    btnRunCompare.textContent = 'Comparando…';
    try {
      const compareFetchOpts = {
        allowDirectFallback: isModalUserAdmin(),
        hideSpreadsheetIdForBuiltin: !isModalUserAdmin()
      };
      // 1. Carrega Edital Base (A)
      if (baseProfileId === activeId) {
        cmpBaseItemsCache = getRawItems();
      } else {
        const baseCfg = window.ESTUDO_PROFILES?.[baseProfileId];
        if (!baseCfg) throw new Error('Perfil base não encontrado.');
        cmpBaseItemsCache = await fetchProfileItemsForCompare(baseCfg, compareFetchOpts);
      }
      if (elCompareBaseCount) {
        elCompareBaseCount.textContent = `${buildSyllabusTree(cmpBaseItemsCache).reduce((s, m) => s + m.topics.length, 0)} tópicos na base`;
      }

      // 2. Carrega Edital Novo (B)
      if (cmpSourceBMode === 'profile') {
        const bProfileId = selCompareBProfile?.value || '';
        const bCfg = window.ESTUDO_PROFILES?.[bProfileId];
        if (!bCfg) {
          actions.toast('Selecione um perfil salvo ou mude para "Colar texto / PDF".', 'warning');
          return;
        }
        const bItems =
          bProfileId === activeId
            ? getRawItems()
            : await fetchProfileItemsForCompare(bCfg, compareFetchOpts);
        const treeB = buildSyllabusTree(bItems);
        cmpNewSubjectsCache = treeB.map((s) => ({
          materia: s.materia,
          sigla: s.sigla,
          priority: null,
          topics: s.topics.map((t) => t.topico),
          topicMeta: s.topics.map(() => ({ priority: null, origin: '' }))
        }));
      } else {
        const rawText = (txtCompareB?.value || '').trim();
        if (!rawText) {
          actions.toast('Cole o texto estruturado do Edital B ou carregue um PDF primeiro.', 'warning');
          return;
        }
        cmpNewSubjectsCache = editorTextToSubjects(rawText);
      }

      if (cmpNewSubjectsCache.length === 0) {
        actions.toast('Nenhum tópico encontrado no Edital B. Use "# Matéria [SIGLA]" e "- Tópico".', 'warning');
        return;
      }

      cmpManualOverrides = {};
      cmpInheritOverrides = {};
      cmpPriorityOverrides = {};
      cmpActiveFilter = 'all';
      document.querySelectorAll('[data-compare-filter]').forEach((b) => {
        b.classList.toggle('is-active', b.dataset.compareFilter === 'all');
      });

      recomputeAndRenderCompareResults();
    } catch (err) {
      actions.toast(`Falha ao comparar editais: ${err instanceof Error ? err.message : 'erro desconhecido'}`, 'danger');
    } finally {
      btnRunCompare.disabled = false;
      btnRunCompare.textContent = '⇄ Comparar Editais';
    }
  });

  btnCompareGenNew?.addEventListener('click', async () => {
    if (!cmpLastResult) return;
    const includeParcial = Boolean(chkCompareIncludeParcial?.checked);
    const label = (inpCompareLabel?.value || '').trim() || 'Estudo Novo (Comparativo)';
    const exported = buildExportFromComparison(cmpLastResult, includeParcial);

    btnCompareGenNew.disabled = true;
    const orig = btnCompareGenNew.textContent;
    btnCompareGenNew.textContent = 'Gerando plano…';
    try {
      await actions.activateNewStudyPlanFromCompare({
        label,
        exported,
        summary: cmpLastResult.summary
      });
      closeModal('modal-compare-editais');
    } finally {
      btnCompareGenNew.disabled = false;
      btnCompareGenNew.textContent = orig;
    }
  });

  btnCompareExport?.addEventListener('click', async () => {
    if (!cmpLastResult) return;
    const includeParcial = Boolean(chkCompareIncludeParcial?.checked);
    const exported = buildExportFromComparison(cmpLastResult, includeParcial);
    const goal = normalizeStudyGoal(window.ESTUDO_CONFIG?.studyGoal);
    const blocksMode = goal.structureMode === 'enxuto' ? 'single' : 'abc';

    btnCompareExport.disabled = true;
    const orig = btnCompareExport.textContent;
    btnCompareExport.textContent = 'Exportando…';
    try {
      await actions.exportComparisonToSchedule({
        exported,
        blocksMode
      });
      closeModal('modal-compare-editais');
    } finally {
      btnCompareExport.disabled = false;
      btnCompareExport.textContent = orig;
    }
  });

  // =========================================================================
  // Modal 9: Prévia & Confirmação do Preset de Incidência (#modal-priority-preset)
  // =========================================================================
  const elPresetSubtitle = document.getElementById('preset-modal-subtitle');
  const elPresetBanner = document.getElementById('preset-context-banner');
  const elPresetRuleLegend = document.getElementById('preset-rule-legend');
  const elPresetList = document.getElementById('preset-preview-list');
  const elPresetP1 = document.getElementById('preset-cnt-p1');
  const elPresetP2 = document.getElementById('preset-cnt-p2');
  const elPresetP3 = document.getElementById('preset-cnt-p3');
  const chkPresetWeighted = document.getElementById('preset-activate-weighted');
  const btnConfirmPreset = document.getElementById('btn-confirm-apply-preset');

  let presetDraftState = null; // { preset, rows: [...] }

  function renderPriorityPresetPreview() {
    if (!presetDraftState) return;
    const { preset, rows } = presetDraftState;

    if (elPresetSubtitle) {
      elPresetSubtitle.textContent = `Concurso ativo: ${preset.contestName} (${preset.profileId}) · Tabela: ${preset.presetLabel}`;
    }

    if (elPresetBanner) {
      elPresetBanner.classList.toggle('is-neutral', !preset.hasSpecificRules);
      elPresetBanner.innerHTML = `
        <div class="preset-preview-banner-top">
          <span class="badge ${preset.hasSpecificRules ? 'badge-info' : 'badge-warning'}">${escapeHtml(preset.presetLabel)}</span>
          <strong>${escapeHtml(preset.contestName)}</strong>
        </div>
        <span>${escapeHtml(preset.shortDescription)}</span>
      `;
    }

    if (elPresetRuleLegend) {
      elPresetRuleLegend.innerHTML = `
        <strong>ℹ ${escapeHtml(PRIORITY_RULE_LEGEND.title)}:</strong>
        <span>${escapeHtml(PRIORITY_RULE_LEGEND.shortText)}</span>
      `;
    }

    let p1 = 0;
    let p2 = 0;
    let p3 = 0;
    for (const r of rows) {
      if (r.proposedPriority === 'alta') p1++;
      else if (r.proposedPriority === 'baixa') p3++;
      else p2++;
    }
    if (elPresetP1) elPresetP1.textContent = `${p1} mat.`;
    if (elPresetP2) elPresetP2.textContent = `${p2} mat.`;
    if (elPresetP3) elPresetP3.textContent = `${p3} mat.`;

    if (!elPresetList) return;
    if (rows.length === 0) {
      elPresetList.innerHTML = `<div class="hours-empty-state"><p>Nenhuma matéria encontrada neste perfil.</p></div>`;
      if (btnConfirmPreset) btnConfirmPreset.disabled = true;
      return;
    }

    if (btnConfirmPreset) btnConfirmPreset.disabled = false;

    const sortedRows = [...rows].sort((a, b) => {
      const wa = priorityToWeight(a.proposedPriority);
      const wb = priorityToWeight(b.proposedPriority);
      if (wb !== wa) return wb - wa;
      return a.origIndex - b.origIndex;
    });

    elPresetList.innerHTML = sortedRows
      .map((r) => {
        const curCode = r.currentCode || 'P2';
        const propInfo = getPriorityInfo(r.proposedPriority);
        const isChanged = r.currentPriority !== r.proposedPriority || r.currentSource === 'default';
        return `
          <div class="preset-preview-row ${isChanged ? 'is-changed' : ''}">
            <div class="preset-preview-info">
              <div class="preset-preview-title">
                <span class="sigla-tag">${escapeHtml(r.sigla || 'MAT')}</span>
                <strong>${escapeHtml(r.materia)}</strong>
                <span class="field-hint">${r.topicsCount} tóp. · ${r.totalBlocks} bl.</span>
              </div>
              <div class="preset-preview-reason">${escapeHtml(r.reason)}</div>
            </div>
            <div class="preset-preview-controls">
              <span class="prio-pill is-${curCode.toLowerCase()}" title="Prioridade atual">${curCode}</span>
              <span class="preset-arrow" aria-hidden="true">→</span>
              <select class="prio-select is-${propInfo.code.toLowerCase()}"
                data-preset-row-key="${escapeHtml(r.key)}"
                aria-label="Prioridade proposta para ${escapeHtml(r.materia)}">
                <option value="alta" ${r.proposedPriority === 'alta' ? 'selected' : ''}>P1 Alta (peso 5)</option>
                <option value="media" ${r.proposedPriority === 'media' ? 'selected' : ''}>P2 Média (peso 3)</option>
                <option value="baixa" ${r.proposedPriority === 'baixa' ? 'selected' : ''}>P3 Baixa (peso 1)</option>
              </select>
            </div>
          </div>
        `;
      })
      .join('');

    elPresetList.querySelectorAll('[data-preset-row-key]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const key = sel.dataset.presetRowKey;
        const target = presetDraftState?.rows?.find((r) => r.key === key);
        if (!target) return;
        const nextPrio = normalizePriority(sel.value);
        target.proposedPriority = nextPrio;
        target.proposedCode = getPriorityInfo(nextPrio).code;
        target.proposedWeight = priorityToWeight(nextPrio);
        target.reason = 'Ajustado manualmente na prévia';
        renderPriorityPresetPreview();
      });
    });
  }

  btnConfirmPreset?.addEventListener('click', async () => {
    if (!presetDraftState || presetDraftState.rows.length === 0) return;
    btnConfirmPreset.disabled = true;
    const origLabel = btnConfirmPreset.textContent;
    btnConfirmPreset.textContent = 'Aplicando…';
    try {
      const entries = presetDraftState.rows.map((r) => ({
        key: r.key,
        type: 'subject',
        sigla: r.sigla,
        materia: r.materia,
        priority: r.proposedPriority,
        weight: priorityToWeight(r.proposedPriority)
      }));
      const activateWeighted = chkPresetWeighted ? Boolean(chkPresetWeighted.checked) : true;
      await actions.applyProfilePriorityPreset(entries, {
        activateWeighted,
        contestName: presetDraftState.preset.contestName
      });
      closeModal('modal-priority-preset');
      renderSyllabusVisualList();
    } finally {
      btnConfirmPreset.disabled = false;
      btnConfirmPreset.textContent = origLabel;
    }
  });

  // =========================================================================
  // Modal 14: Conta Firebase (E-mail/Senha) & Editor de Perfis Admin (Firestore)
  // =========================================================================
  let fbAuthTab = 'login'; // 'login' | 'signup'
  let fbBindingsLoaded = false;
  let fbBindingsCache = [];
  let fbEditingBinding = null; // registro atualmente em edição no formulário Admin
  const fbCustomProfileTags = new Set();

  const fbSignedOutEl = document.getElementById('fb-auth-signed-out');
  const fbSignedInEl = document.getElementById('fb-auth-signed-in');
  const fbFormAuth = document.getElementById('form-fb-auth');
  const fbSignupNameWrap = document.getElementById('fb-signup-name-wrap');
  const fbNameInp = document.getElementById('fb-auth-name');
  const fbEmailInp = document.getElementById('fb-auth-email');
  const fbPassInp = document.getElementById('fb-auth-password');
  const fbFeedbackEl = document.getElementById('fb-auth-feedback');
  const fbSubmitBtn = document.getElementById('btn-fb-submit');
  const fbResetPassBtn = document.getElementById('btn-fb-reset-password');

  const fbAdminSection = document.getElementById('fb-admin-section');
  const fbBindEditBanner = document.getElementById('fb-bind-edit-banner');
  const fbBindEditLabel = document.getElementById('fb-bind-edit-label');
  const btnFbCancelEdit = document.getElementById('btn-fb-cancel-edit');
  const btnFbResetForm = document.getElementById('btn-fb-reset-form');
  const fbBindForm = document.getElementById('form-fb-binding');
  const fbBindTypeSel = document.getElementById('fb-bind-type');
  const fbBindRoleSel = document.getElementById('fb-bind-role');
  const fbBindRoleAdminOpt = document.getElementById('fb-bind-role-admin-opt');
  const fbBindEmailInp = document.getElementById('fb-bind-email');
  const fbBindNameInp = document.getElementById('fb-bind-name');
  const fbBindUidWrap = document.getElementById('fb-bind-uid-wrap');
  const fbBindUidInp = document.getElementById('fb-bind-uid');
  const fbBindProfilesList = document.getElementById('fb-bind-profiles-list');
  const fbBindCustomProfileInp = document.getElementById('fb-bind-custom-profile');
  const btnFbAddProfileTag = document.getElementById('btn-fb-add-profile-tag');
  const fbBindDefaultSel = document.getElementById('fb-bind-default-profile');
  const fbBindLockChk = document.getElementById('fb-bind-lock');
  const fbBindActiveChk = document.getElementById('fb-bind-active');
  const fbBindSaveBtn = document.getElementById('btn-fb-save-binding');
  const fbBindingsListEl = document.getElementById('fb-bindings-list');
  const fbBindingsCountEl = document.getElementById('fb-bindings-count');

  function showFbAuthFeedback(msg, tone = 'danger') {
    if (!fbFeedbackEl) return;
    if (!msg) {
      fbFeedbackEl.classList.add('hidden');
      fbFeedbackEl.textContent = '';
      return;
    }
    fbFeedbackEl.textContent = msg;
    fbFeedbackEl.className = `fb-auth-feedback is-${tone}`;
    fbFeedbackEl.classList.remove('hidden');
  }

  function setFbAuthTab(tab) {
    fbAuthTab = tab === 'signup' ? 'signup' : 'login';
    document.querySelectorAll('[data-fb-tab]').forEach((btn) => {
      const active = btn.dataset.fbTab === fbAuthTab;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    fbSignupNameWrap?.classList.toggle('hidden', fbAuthTab !== 'signup');
    if (fbPassInp) {
      fbPassInp.setAttribute('autocomplete', fbAuthTab === 'signup' ? 'new-password' : 'current-password');
    }
    if (fbSubmitBtn) {
      fbSubmitBtn.textContent = fbAuthTab === 'signup' ? 'Criar conta' : 'Entrar com e-mail';
    }
    fbResetPassBtn?.classList.toggle('hidden', fbAuthTab === 'signup');
    showFbAuthFeedback('');
  }

  document.querySelectorAll('[data-fb-tab]').forEach((btn) => {
    btn.addEventListener('click', () => setFbAuthTab(btn.dataset.fbTab));
  });

  function syncFbBindDefaultOptions(preferredValue = '') {
    if (!fbBindDefaultSel || !fbBindProfilesList) return;
    const checked = Array.from(fbBindProfilesList.querySelectorAll('input[type="checkbox"]:checked'))
      .map((el) => el.value)
      .filter(Boolean);
    const allProfiles = Object.values(window.ESTUDO_ALL_PROFILES || window.ESTUDO_PROFILES || {});
    const isWildcard = checked.includes('*');
    const candidateIds = isWildcard
      ? [...new Set([...allProfiles.map((p) => p.id), ...checked.filter((id) => id !== '*'), ...fbCustomProfileTags])]
      : checked;
    const prev = preferredValue || fbBindDefaultSel.value;

    if (candidateIds.length === 0) {
      fbBindDefaultSel.innerHTML = '<option value="">Selecione ao menos um curso acima</option>';
      return;
    }
    fbBindDefaultSel.innerHTML = candidateIds
      .map((id) => {
        const p = (window.ESTUDO_ALL_PROFILES || window.ESTUDO_PROFILES || {})[id];
        const label = (p?.appTitle || id).replace(/^Painel de Estudo\s*[—–-]\s*/i, '');
        return `<option value="${escapeHtml(id)}">${escapeHtml(label)} (${escapeHtml(id)})</option>`;
      })
      .join('');
    if (candidateIds.includes(prev)) {
      fbBindDefaultSel.value = prev;
    }
  }

  function isModalUserAdmin() {
    const st = getState();
    return isAuthorizedAdmin(st.firebaseUser, st.firebasePermission);
  }

  function renderFbBindProfileCheckboxes(selectedIds = [], preferredDefault = '') {
    if (!fbBindProfilesList) return;
    const allProfiles = Object.values(window.ESTUDO_ALL_PROFILES || window.ESTUDO_PROFILES || {});
    const knownIds = new Set(allProfiles.map((p) => p.id));
    for (const id of selectedIds) {
      if (id && id !== '*' && !knownIds.has(id)) {
        fbCustomProfileTags.add(id);
      }
    }

    const selSet = new Set(
      selectedIds.length > 0 ? selectedIds : [window.ESTUDO_CONFIG?.id || 'trt-rs']
    );
    const isActorAdmin = isModalUserAdmin();

    const items = allProfiles.map((p) => {
      const label = (p.appTitle || p.id).replace(/^Painel de Estudo\s*[—–-]\s*/i, '');
      const checked = selSet.has(p.id) ? 'checked' : '';
      return `
        <label class="student-profile-chip">
          <input type="checkbox" value="${escapeHtml(p.id)}" ${checked}>
          <span>${escapeHtml(label)}</span>
          <code style="font-size:0.72rem;opacity:0.7;">${escapeHtml(p.id)}</code>
        </label>
      `;
    });

    for (const customId of fbCustomProfileTags) {
      if (knownIds.has(customId)) continue;
      items.push(`
        <label class="student-profile-chip">
          <input type="checkbox" value="${escapeHtml(customId)}" ${selSet.has(customId) ? 'checked' : ''}>
          <span>${escapeHtml(customId)}</span>
          <code style="font-size:0.72rem;opacity:0.7;">custom</code>
        </label>
      `);
    }

    if (isActorAdmin) {
      items.push(`
        <label class="student-profile-chip">
          <input type="checkbox" value="*" ${selSet.has('*') ? 'checked' : ''}>
          <span>Todos os cursos (*)</span>
          <code style="font-size:0.72rem;opacity:0.7;">*</code>
        </label>
      `);
    }

    fbBindProfilesList.innerHTML = items.join('');
    fbBindProfilesList.querySelectorAll('input[type="checkbox"]').forEach((chk) => {
      chk.addEventListener('change', () => syncFbBindDefaultOptions());
    });
    syncFbBindDefaultOptions(preferredDefault);
  }

  function syncFbBindTypeUI() {
    const type = fbBindTypeSel?.value || 'uid';
    const isUid = type === 'uid';
    fbBindUidWrap?.classList.toggle('hidden', !isUid);
    if (fbBindUidInp) fbBindUidInp.required = isUid;
    if (fbBindEmailInp) fbBindEmailInp.required = !isUid;

    const isActorAdmin = isModalUserAdmin();
    if (fbBindRoleAdminOpt) {
      const allowAdmin = isActorAdmin && isUid;
      fbBindRoleAdminOpt.disabled = !allowAdmin;
      fbBindRoleAdminOpt.hidden = !allowAdmin;
      if (!allowAdmin && fbBindRoleSel?.value === 'admin') {
        fbBindRoleSel.value = 'student';
      }
    }
  }

  function resetFbBindingForm() {
    fbEditingBinding = null;
    fbBindEditBanner?.classList.add('hidden');
    if (fbBindForm) fbBindForm.reset();
    if (fbBindTypeSel) {
      fbBindTypeSel.disabled = false;
      fbBindTypeSel.value = 'uid';
    }
    if (fbBindUidInp) fbBindUidInp.readOnly = false;
    if (fbBindEmailInp) fbBindEmailInp.readOnly = false;
    if (fbBindRoleSel) fbBindRoleSel.value = 'student';
    if (fbBindLockChk) fbBindLockChk.checked = true;
    if (fbBindActiveChk) fbBindActiveChk.checked = true;
    if (fbBindSaveBtn) fbBindSaveBtn.textContent = 'Salvar perfil no Firestore';
    renderFbBindProfileCheckboxes();
    syncFbBindTypeUI();
  }

  function populateFbBindingFormForEdit(row) {
    if (!row) return;
    fbEditingBinding = row;
    const targetType = row.source === 'invite' ? 'email' : 'uid';
    if (fbBindTypeSel) {
      fbBindTypeSel.value = targetType;
      fbBindTypeSel.disabled = true;
    }
    syncFbBindTypeUI();

    if (fbBindUidInp) {
      fbBindUidInp.value = targetType === 'uid' ? row.uid || row.docId || '' : '';
      fbBindUidInp.readOnly = targetType === 'uid';
    }
    if (fbBindEmailInp) {
      fbBindEmailInp.value = row.email || (targetType === 'email' ? row.docId : '');
      fbBindEmailInp.readOnly = targetType === 'email';
    }
    if (fbBindNameInp) fbBindNameInp.value = row.studentName || '';
    if (fbBindRoleSel) {
      fbBindRoleSel.value = row.role === 'admin' && targetType === 'uid' ? 'admin' : 'student';
    }
    if (fbBindLockChk) fbBindLockChk.checked = Boolean(row.lockProfile);
    if (fbBindActiveChk) fbBindActiveChk.checked = row.active !== false;

    renderFbBindProfileCheckboxes(row.allowedProfiles || [], row.defaultProfile || '');

    if (fbBindEditLabel) {
      fbBindEditLabel.textContent =
        targetType === 'uid'
          ? `Editando student_permissions/${row.docId} (${row.studentName || row.email || 'sem nome'})`
          : `Editando student_invites/${row.docId}`;
    }
    fbBindEditBanner?.classList.remove('hidden');
    if (fbBindSaveBtn) fbBindSaveBtn.textContent = 'Atualizar perfil no Firestore';
    fbBindForm?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  fbBindTypeSel?.addEventListener('change', syncFbBindTypeUI);
  btnFbCancelEdit?.addEventListener('click', resetFbBindingForm);
  btnFbResetForm?.addEventListener('click', resetFbBindingForm);

  btnFbAddProfileTag?.addEventListener('click', () => {
    const raw = String(fbBindCustomProfileInp?.value || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, '-');
    if (!raw) {
      actions.toast('Digite um identificador de curso válido (ex.: delegado-pf).', 'warning');
      return;
    }
    const currentlyChecked = Array.from(
      fbBindProfilesList?.querySelectorAll('input[type="checkbox"]:checked') || []
    ).map((el) => el.value);
    fbCustomProfileTags.add(raw);
    renderFbBindProfileCheckboxes([...currentlyChecked, raw], fbBindDefaultSel?.value || raw);
    if (fbBindCustomProfileInp) fbBindCustomProfileInp.value = '';
  });

  function renderFbBindingsList(data) {
    if (!fbBindingsListEl) return;
    const permissions = data?.permissions || [];
    const invites = data?.invites || [];
    const total = permissions.length + invites.length;
    if (fbBindingsCountEl) fbBindingsCountEl.textContent = String(total);

    if (total === 0) {
      fbBindingsCache = [];
      fbBindingsListEl.innerHTML =
        '<p class="field-hint">Nenhum vínculo ou convite encontrado no Firestore ainda.</p>';
      return;
    }

    const isActorAdmin = isModalUserAdmin();
    const allRows = [
      ...permissions.map((p) => ({ ...p, kindLabel: 'Ativo (UID)' })),
      ...invites.map((i) => ({ ...i, kindLabel: 'Convite (E-mail)' }))
    ];
    fbBindingsCache = allRows;

    fbBindingsListEl.innerHTML = allRows
      .map((row, idx) => {
        const isActive = row.active !== false;
        const isSelfAdmin = row.source !== 'invite' && row.uid === ADMIN_UID;
        const roleBadge =
          row.role === 'admin'
            ? '<span class="badge badge-danger">Admin</span>'
            : row.role === 'mentor'
              ? '<span class="badge badge-warning">Mentor</span>'
              : '<span class="badge badge-info">Aluno</span>';
        const kindBadge =
          row.source === 'invite'
            ? '<span class="badge badge-neutral">Convite</span>'
            : '<span class="badge badge-info">UID</span>';
        const activeBadge = isActive
          ? '<span class="badge badge-success">Conta: Ativa</span>'
          : '<span class="badge badge-danger">Conta: Expirada / Revogada</span>';
        const coursesStr = (row.allowedProfiles || []).join(', ');

        return `
          <div class="fb-binding-row ${!isActive ? 'is-revoked' : ''}">
            <div class="fb-binding-row-info">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <strong>${escapeHtml(row.studentName || row.email || row.docId)}</strong>
                ${roleBadge}
                ${kindBadge}
                ${activeBadge}
                ${row.lockProfile ? '<span class="badge badge-neutral" title="Troca de curso bloqueada; edição do cronograma interno liberada">🔒 Perfil bloqueado</span>' : ''}
              </div>
              <small class="field-hint">
                ${escapeHtml(row.email || '—')}
                ${row.uid ? ` · UID: <code>${escapeHtml(row.uid.slice(0, 14))}…</code>` : ''}
              </small>
              <small class="field-hint">
                Cursos: <code>${escapeHtml(coursesStr)}</code> · Padrão: <code>${escapeHtml(row.defaultProfile || '—')}</code>
              </small>
            </div>
            <div class="fb-binding-row-actions">
              ${
                isActorAdmin
                  ? `
                    <button type="button" class="btn btn-secondary btn-xs" data-fb-edit-idx="${idx}">Editar</button>
                    <button type="button" class="btn ${isActive ? 'btn-warning' : 'btn-primary'} btn-xs" data-fb-toggle-idx="${idx}" ${isSelfAdmin && isActive ? 'disabled title="Não é possível revogar a própria conta Admin"' : ''}>
                      ${isActive ? 'Revogar' : 'Reativar'}
                    </button>
                    <button type="button" class="btn btn-danger-ghost btn-xs" data-fb-del-source="${escapeHtml(row.source)}" data-fb-del-id="${escapeHtml(row.docId)}" ${isSelfAdmin ? 'disabled title="Não é possível remover a própria conta Admin"' : ''}>Remover</button>
                  `
                  : ''
              }
            </div>
          </div>
        `;
      })
      .join('');

    fbBindingsListEl.querySelectorAll('[data-fb-edit-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const row = fbBindingsCache[Number(btn.dataset.fbEditIdx)];
        if (row) populateFbBindingFormForEdit(row);
      });
    });

    fbBindingsListEl.querySelectorAll('[data-fb-toggle-idx]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const row = fbBindingsCache[Number(btn.dataset.fbToggleIdx)];
        if (!row) return;
        const nextActive = row.active === false;
        const actionLabel = nextActive ? 'reativar o acesso' : 'desativar/revogar o acesso';
        if (!window.confirm(`Deseja ${actionLabel} de "${row.studentName || row.email || row.docId}"?`)) return;
        btn.disabled = true;
        try {
          const ok = await actions.toggleFirestoreBindingActive(row.source, row.docId, nextActive, row);
          if (ok) await loadAndRenderFbBindings();
        } finally {
          btn.disabled = false;
        }
      });
    });

    fbBindingsListEl.querySelectorAll('[data-fb-del-id]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const source = btn.dataset.fbDelSource;
        const docId = btn.dataset.fbDelId;
        if (!window.confirm(`Remover vínculo "${docId}" do Firestore?`)) return;
        btn.disabled = true;
        try {
          const ok = await actions.removeFirestoreBinding(source, docId);
          if (ok) {
            if (fbEditingBinding && fbEditingBinding.docId === docId) resetFbBindingForm();
            await loadAndRenderFbBindings();
          }
        } finally {
          btn.disabled = false;
        }
      });
    });
  }

  async function loadAndRenderFbBindings() {
    if (!fbBindingsListEl) return;
    if (!isModalUserAdmin()) return;
    fbBindingsListEl.innerHTML = '<p class="field-hint">Carregando perfis do Firestore…</p>';
    const res = await actions.loadFirestoreBindings();
    if (res) {
      fbBindingsLoaded = true;
      renderFbBindingsList(res);
    } else {
      const errDetail = getState().firebaseBindingsError;
      fbBindingsListEl.innerHTML = errDetail
        ? `<div class="fb-error-banner" role="alert"><strong>❌ Erro ao listar vínculos</strong><p>${escapeHtml(errDetail.friendly)}</p>${errDetail.detail ? `<code class="fb-error-code">${escapeHtml(errDetail.detail)}</code>` : ''}</div>`
        : '<p class="field-hint">Não foi possível listar perfis. Verifique se sua conta é o administrador autorizado e se as regras foram publicadas.</p>';
    }
  }

  function renderFirebaseAuthModal() {
    const state = getState();
    const user = state.firebaseUser || null;
    const perm = state.firebasePermission || null;
    const fbError = state.firebaseError || null;

    if (!user) {
      fbSignedOutEl?.classList.remove('hidden');
      fbSignedInEl?.classList.add('hidden');
      setFbAuthTab(fbAuthTab);
      if (fbError) {
        showFbAuthFeedback(fbError.full || fbError.friendly || String(fbError), 'danger');
      }
      return;
    }

    fbSignedOutEl?.classList.add('hidden');
    fbSignedInEl?.classList.remove('hidden');

    const nameEl = document.getElementById('fb-account-name');
    const emailEl = document.getElementById('fb-account-email');
    const uidEl = document.getElementById('fb-account-uid');
    const roleBadge = document.getElementById('fb-account-role-badge');
    const statusBadge = document.getElementById('fb-account-status-badge');
    const coursesEl = document.getElementById('fb-account-courses');
    const errorBanner = document.getElementById('fb-error-banner');
    const errorFriendlyEl = document.getElementById('fb-error-friendly');
    const errorDetailEl = document.getElementById('fb-error-detail');
    const unlinkedBanner = document.getElementById('fb-unlinked-banner');
    const unlinkedMsg = document.getElementById('fb-unlinked-message');

    if (nameEl) {
      nameEl.textContent = perm?.studentName || user.displayName || user.email || 'Usuário Firebase';
    }
    if (emailEl) emailEl.textContent = user.email || '—';
    if (uidEl) uidEl.textContent = user.uid || '—';

    const isExclusiveAdmin = isAuthorizedAdmin(user, perm);
    if (roleBadge) {
      roleBadge.textContent = isExclusiveAdmin ? 'Admin' : 'Aluno';
      roleBadge.className = `badge ${isExclusiveAdmin ? 'badge-danger' : 'badge-info'}`;
    }

    const lockBadge = document.getElementById('fb-account-lock-badge');
    if (statusBadge) {
      if (fbError || state.firebaseStatus === 'error') {
        statusBadge.textContent = 'Erro Firestore';
        statusBadge.className = 'badge badge-danger';
      } else if (!perm) {
        statusBadge.textContent = 'Conta: Pendente';
        statusBadge.className = 'badge badge-warning';
      } else if (!perm.active) {
        statusBadge.textContent = 'Conta: Expirada / Revogada';
        statusBadge.className = 'badge badge-danger';
      } else {
        statusBadge.textContent = 'Conta: Ativa';
        statusBadge.className = 'badge badge-success';
      }
    }
    if (lockBadge) {
      const showLock = Boolean(perm && perm.active && !isExclusiveAdmin && perm.lockProfile);
      lockBadge.classList.toggle('hidden', !showLock);
    }

    if (coursesEl) {
      if (fbError) {
        coursesEl.textContent = 'Cursos autorizados: não foi possível ler student_permissions no Firestore.';
      } else if (!perm) {
        coursesEl.textContent = 'Cursos autorizados: nenhum vínculo encontrado ainda no Firestore.';
      } else if (isExclusiveAdmin) {
        coursesEl.textContent = 'Cursos autorizados: todos os cursos (*) · acesso administrativo.';
      } else {
        const labels = perm.allowedProfiles.map((id) => {
          const p = window.ESTUDO_ALL_PROFILES?.[id] || window.ESTUDO_PROFILES?.[id];
          return (p?.appTitle || id).replace(/^Painel de Estudo\s*[—–-]\s*/i, '');
        });
        coursesEl.textContent = `Cursos autorizados: ${labels.join(', ')}`;
      }
    }

    const hasError = Boolean(fbError);
    errorBanner?.classList.toggle('hidden', !hasError);
    if (hasError) {
      if (errorFriendlyEl) {
        errorFriendlyEl.textContent = fbError.friendly || 'Erro ao ler permissões no Firestore.';
      }
      if (errorDetailEl) {
        const rawText = fbError.detail || fbError.message || fbError.code || '';
        errorDetailEl.textContent = rawText;
        errorDetailEl.classList.toggle('hidden', !rawText);
      }
    }

    const isUnlinkedOrInactive = !hasError && (!perm || !perm.active);
    unlinkedBanner?.classList.toggle('hidden', !isUnlinkedOrInactive);
    if (unlinkedMsg && isUnlinkedOrInactive) {
      unlinkedMsg.innerHTML = !perm
        ? `Envie seu e-mail (<code>${escapeHtml(user.email || '')}</code>) ou UID acima ao mentor para cadastrar seu acesso em <code>student_permissions/${escapeHtml(user.uid)}</code> ou <code>student_invites/${escapeHtml((user.email || '').toLowerCase())}</code>, depois clique em <strong>Atualizar vínculo</strong>.`
        : 'O acesso desta conta está marcado como <code>active: false</code> no Firestore. Fale com o mentor para reativar.';
    }

    // Painel administrativo exclusivo de tgsm11@gmail.com (UID 8TFYrtoiKmhuzUx6TjAM2GoC3gW2) com role === 'admin'
    const canManage = Boolean(!hasError && isExclusiveAdmin);
    fbAdminSection?.classList.toggle('hidden', !canManage);
    if (canManage) {
      if (!fbEditingBinding) {
        renderFbBindProfileCheckboxes();
        syncFbBindTypeUI();
      }
      if (!fbBindingsLoaded) {
        loadAndRenderFbBindings();
      }
    }
  }

  fbFormAuth?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = (fbEmailInp?.value || '').trim();
    const password = fbPassInp?.value || '';
    const displayName = (fbNameInp?.value || '').trim();
    if (!email || !password) {
      showFbAuthFeedback('Preencha e-mail e senha para continuar.', 'warning');
      return;
    }

    showFbAuthFeedback('');
    if (fbSubmitBtn) {
      fbSubmitBtn.disabled = true;
      fbSubmitBtn.textContent = fbAuthTab === 'signup' ? 'Criando conta…' : 'Entrando…';
    }
    try {
      const res =
        fbAuthTab === 'signup'
          ? await actions.signupFirebaseEmail(email, password, displayName)
          : await actions.loginFirebaseEmail(email, password);
      if (res?.ok) {
        if (fbPassInp) fbPassInp.value = '';
        renderFirebaseAuthModal();
      } else if (res?.error) {
        showFbAuthFeedback(res.error, 'danger');
      }
    } finally {
      if (fbSubmitBtn) {
        fbSubmitBtn.disabled = false;
        fbSubmitBtn.textContent = fbAuthTab === 'signup' ? 'Criar conta' : 'Entrar com e-mail';
      }
    }
  });

  fbResetPassBtn?.addEventListener('click', async () => {
    const email = (fbEmailInp?.value || '').trim();
    if (!email) {
      showFbAuthFeedback('Digite seu e-mail no campo acima para receber o link de redefinição de senha.', 'warning');
      fbEmailInp?.focus();
      return;
    }
    fbResetPassBtn.disabled = true;
    try {
      const res = await actions.resetFirebasePassword(email);
      if (res?.ok) {
        showFbAuthFeedback(`E-mail de redefinição enviado para ${email}. Verifique sua caixa de entrada e spam.`, 'success');
      } else if (res?.error) {
        showFbAuthFeedback(res.error, 'danger');
      }
    } finally {
      fbResetPassBtn.disabled = false;
    }
  });

  document.getElementById('btn-fb-google')?.addEventListener('click', async () => {
    const btn = document.getElementById('btn-fb-google');
    if (!btn || btn.disabled) return;
    showFbAuthFeedback('');
    const origHtml = btn.innerHTML;
    btn.disabled = true;
    btn.textContent = 'Conectando ao Google…';
    try {
      const res = await actions.loginFirebaseGoogle();
      if (res?.ok) {
        renderFirebaseAuthModal();
      } else if (res?.error) {
        showFbAuthFeedback(res.error, 'danger');
      }
    } finally {
      btn.disabled = false;
      btn.innerHTML = origHtml;
    }
  });

  document.getElementById('btn-fb-copy-uid')?.addEventListener('click', async () => {
    const uid = getState().firebaseUser?.uid || '';
    if (!uid) return;
    await copyTextSafe(uid).catch(() => {});
    actions.toast('UID copiado para a área de transferência!', 'success');
  });

  document.getElementById('btn-fb-refresh-perm')?.addEventListener('click', async () => {
    const btn = document.getElementById('btn-fb-refresh-perm');
    if (!btn || btn.disabled) return;
    const origText = btn.textContent;
    btn.disabled = true;
    btn.textContent = '↻ Atualizando…';
    try {
      fbBindingsLoaded = false;
      await actions.refreshFirebasePermission({ interactive: true });
      renderFirebaseAuthModal();
    } finally {
      btn.disabled = false;
      btn.textContent = origText;
    }
  });

  document.getElementById('btn-fb-signout')?.addEventListener('click', async () => {
    fbBindingsLoaded = false;
    resetFbBindingForm();
    await actions.signOutFirebaseAccount();
    renderFirebaseAuthModal();
  });

  document.getElementById('btn-fb-reload-bindings')?.addEventListener('click', () => {
    loadAndRenderFbBindings();
  });

  fbBindForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const targetType = fbBindTypeSel?.value === 'email' ? 'email' : 'uid';
    const uid = (fbBindUidInp?.value || '').trim();
    const email = (fbBindEmailInp?.value || '').trim().toLowerCase();
    const studentName = (fbBindNameInp?.value || '').trim();
    const role = fbBindRoleSel?.value || 'student';
    const lockProfile = Boolean(fbBindLockChk?.checked);
    const active = fbBindActiveChk ? Boolean(fbBindActiveChk.checked) : true;
    const allowedProfiles = Array.from(
      fbBindProfilesList?.querySelectorAll('input[type="checkbox"]:checked') || []
    )
      .map((el) => el.value)
      .filter(Boolean);
    const defaultProfile = fbBindDefaultSel?.value || allowedProfiles[0] || 'trt-rs';

    if (allowedProfiles.length === 0) {
      actions.toast('Selecione ao menos um curso autorizado para o aluno.', 'warning');
      return;
    }

    // Embute snapshots enxutos apenas de perfis customizados (não embute os built-ins)
    const allProfilesMap = window.ESTUDO_ALL_PROFILES || window.ESTUDO_PROFILES || {};
    const profileIdsToEmbed = allowedProfiles.includes('*')
      ? Object.keys(allProfilesMap)
      : allowedProfiles;
    const profiles = { ...(fbEditingBinding?.profiles || {}) };
    for (const pid of profileIdsToEmbed) {
      if (isBuiltinProfile(pid)) continue;
      const snap = buildCompactProfileSnapshot(allProfilesMap[pid], studentName);
      if (snap) profiles[pid] = snap;
    }

    if (fbBindSaveBtn) {
      fbBindSaveBtn.disabled = true;
      fbBindSaveBtn.textContent = 'Salvando…';
    }
    try {
      const ok = await actions.saveFirestoreBinding({
        targetType,
        uid,
        email,
        studentName,
        role,
        allowedProfiles,
        defaultProfile,
        lockProfile,
        active,
        profiles
      });
      if (ok) {
        resetFbBindingForm();
        await loadAndRenderFbBindings();
      }
    } finally {
      if (fbBindSaveBtn) {
        fbBindSaveBtn.disabled = false;
        fbBindSaveBtn.textContent = fbEditingBinding
          ? 'Atualizar perfil no Firestore'
          : 'Salvar perfil no Firestore';
      }
    }
  });

  // =========================================================================
  // Modal 15: Prévia do Relatório & Exportação (Matriz Semanal com Status — PDF e Excel)
  // =========================================================================
  let matrixSelectionMode = 'single'; // 'single' | 'range' | 'all'
  const matrixModeChips = document.getElementById('sched-matrix-mode-chips');
  const matrixSingleWrap = document.getElementById('sched-matrix-single-wrap');
  const matrixRangeWrap = document.getElementById('sched-matrix-range-wrap');
  const matrixWeekSel = document.getElementById('sched-matrix-week-select');
  const matrixRangeStartSel = document.getElementById('sched-matrix-range-start');
  const matrixRangeEndSel = document.getElementById('sched-matrix-range-end');
  const schedExportSourceSel = document.getElementById('sched-export-source');
  const chkMatrixShowStatus = document.getElementById('sched-matrix-show-status');
  const chkMatrixShowSummary = document.getElementById('sched-matrix-show-summary');
  const matrixFilledInfoEl = document.getElementById('sched-matrix-filled-info');
  const schedExportPreviewWrap = document.getElementById('sched-export-preview-wrap');
  const btnSchedExportXlsx = document.getElementById('btn-sched-export-xlsx');
  const btnSchedExportPdf = document.getElementById('btn-sched-export-pdf');

  function syncMatrixModeUI() {
    matrixModeChips?.querySelectorAll('[data-matrix-mode]').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.matrixMode === matrixSelectionMode);
    });
    matrixSingleWrap?.classList.toggle('hidden', matrixSelectionMode !== 'single');
    matrixRangeWrap?.classList.toggle('hidden', matrixSelectionMode !== 'range');
  }

  function formatMatrixWeekOption(w) {
    const range = w.dateRangeLabel ? ` · ${w.dateRangeLabel}` : '';
    const itemsTxt = `${w.filledCount} ${w.filledCount === 1 ? 'item' : 'itens'}`;
    const doneTxt = w.filledCount > 0 ? ` (${w.doneCount} cumpr.)` : '';
    return `${w.label}${range} — ${itemsTxt}${doneTxt}`;
  }

  function populateMatrixWeekSelectors({ resetToDefault = false } = {}) {
    const state = getState();
    const cfg = window.ESTUDO_CONFIG || {};
    const structureMode = state.analytics?.structureMode || cfg.studyGoal?.structureMode || 'completo';
    const sourceMode = schedExportSourceSel?.value || 'auto';

    const catalog = buildFilledWeeksCatalog({
      weeks: state.weeks || [],
      customItems: state.customScheduleItems || [],
      goal: state.goal || null,
      questionGoal: state.questionGoal || loadQuestionGoalConfig(cfg.id),
      structureMode,
      sourceMode
    });

    const pool = catalog.filledWeeks.length > 0 ? catalog.filledWeeks : catalog.allWeeks;
    const prevSingle = Number(matrixWeekSel?.value || 0);
    const prevStart = Number(matrixRangeStartSel?.value || 0);
    const prevEnd = Number(matrixRangeEndSel?.value || 0);

    const optionsHtml =
      pool.length > 0
        ? pool.map((w) => `<option value="${w.weekNum}">${escapeHtml(formatMatrixWeekOption(w))}</option>`).join('')
        : '<option value="1">Nenhuma semana preenchida</option>';

    if (matrixWeekSel) {
      matrixWeekSel.innerHTML = optionsHtml;
      const validPrev = !resetToDefault && pool.some((w) => w.weekNum === prevSingle);
      matrixWeekSel.value = String(validPrev ? prevSingle : catalog.defaultWeekNum);
    }

    if (matrixRangeStartSel && matrixRangeEndSel) {
      matrixRangeStartSel.innerHTML = optionsHtml;
      matrixRangeEndSel.innerHTML = optionsHtml;
      const firstNum = pool[0]?.weekNum || 1;
      const lastNum = pool[pool.length - 1]?.weekNum || firstNum;
      const validStart = !resetToDefault && pool.some((w) => w.weekNum === prevStart);
      const validEnd = !resetToDefault && pool.some((w) => w.weekNum === prevEnd);
      matrixRangeStartSel.value = String(validStart ? prevStart : firstNum);
      matrixRangeEndSel.value = String(validEnd ? prevEnd : lastNum);
    }

    if (matrixFilledInfoEl) {
      const filledTotal = catalog.filledWeeks.length;
      matrixFilledInfoEl.textContent =
        filledTotal > 0
          ? `${filledTotal} semana${filledTotal === 1 ? '' : 's'} com preenchimento (${catalog.sourceLabel})`
          : `Nenhuma semana preenchida (${catalog.sourceLabel})`;
    }

    return catalog;
  }

  function getCurrentMatrixReportData() {
    const state = getState();
    const cfg = window.ESTUDO_CONFIG || {};
    const courseName = String(cfg.appTitle || cfg.id || 'Estudo - Aprovação')
      .replace(/^Painel de Estudo\s*[—–-]\s*/i, '')
      .trim();
    const structureMode = state.analytics?.structureMode || cfg.studyGoal?.structureMode || 'completo';
    const sourceMode = schedExportSourceSel?.value || 'auto';

    return buildMatrixReportData({
      selectionMode: matrixSelectionMode,
      weekNum: Number(matrixWeekSel?.value || 0) || null,
      rangeStart: Number(matrixRangeStartSel?.value || 0) || null,
      rangeEnd: Number(matrixRangeEndSel?.value || 0) || null,
      showStatus: chkMatrixShowStatus ? Boolean(chkMatrixShowStatus.checked) : true,
      showStatusSummary: chkMatrixShowSummary ? Boolean(chkMatrixShowSummary.checked) : true,
      sourceMode,
      customItems: state.customScheduleItems || [],
      weeks: state.weeks || [],
      goal: state.goal || null,
      questionGoal: state.questionGoal || loadQuestionGoalConfig(cfg.id),
      structureMode,
      studentName: state.studentName || cfg.studentName || state.firebasePermission?.studentName || '',
      courseName,
      profileId: cfg.id || 'estudo'
    });
  }

  function refreshScheduleExportPreview() {
    syncMatrixModeUI();
    const data = getCurrentMatrixReportData();
    const pageEstimate = estimateMatrixPrintPages(data);
    const pageEstEl = document.getElementById('sched-matrix-page-estimate');
    if (pageEstEl) {
      pageEstEl.textContent = `📄 ${pageEstimate.label}`;
    }
    if (schedExportPreviewWrap) {
      schedExportPreviewWrap.innerHTML = buildMatrixReportHtml(data);
    }
    return data;
  }

  matrixModeChips?.querySelectorAll('[data-matrix-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      matrixSelectionMode = btn.dataset.matrixMode || 'single';
      refreshScheduleExportPreview();
    });
  });

  matrixWeekSel?.addEventListener('change', refreshScheduleExportPreview);
  matrixRangeStartSel?.addEventListener('change', refreshScheduleExportPreview);
  matrixRangeEndSel?.addEventListener('change', refreshScheduleExportPreview);
  chkMatrixShowStatus?.addEventListener('change', refreshScheduleExportPreview);
  chkMatrixShowSummary?.addEventListener('change', refreshScheduleExportPreview);
  schedExportSourceSel?.addEventListener('change', () => {
    populateMatrixWeekSelectors({ resetToDefault: true });
    refreshScheduleExportPreview();
  });

  btnSchedExportXlsx?.addEventListener('click', () => {
    try {
      const data = refreshScheduleExportPreview();
      const filename = downloadMatrixScheduleXlsx(data);
      actions.toast(`Cronograma matricial exportado em Excel: ${filename}`, 'success');
    } catch (err) {
      actions.toast(err instanceof Error ? err.message : 'Erro ao gerar arquivo Excel (.xlsx).', 'danger');
    }
  });

  btnSchedExportPdf?.addEventListener('click', () => {
    try {
      const data = refreshScheduleExportPreview();
      const est = estimateMatrixPrintPages(data);
      closeModal('modal-schedule-export');
      actions.toast(`Preparando impressão: ${est.label}.`, 'info');
      triggerMatrixPdfPrint(data, { paperSize: 'A4' });
    } catch (err) {
      actions.toast(err instanceof Error ? err.message : 'Erro ao preparar visualização PDF.', 'danger');
    }
  });

  return {
    openCycleModal({ rowNumber, sigla, filtro, bloco, cycleNum } = {}) {
      const state = getState();
      const subjects = state.analytics?.subjectsSummary || [];
      const items = getRawItems();
      if (items.length === 0) return;

      selMateria.innerHTML = subjects
        .map((s) => `<option value="${escapeHtml(s.sigla)}">${escapeHtml(s.sigla)} — ${escapeHtml(s.materia)}</option>`)
        .join('');

      let target = rowNumber ? items.find((it) => it.rowNumber === rowNumber) : null;
      if (!target && (sigla || filtro)) {
        target =
          items.find(
            (it) =>
              (!sigla || it.sigla === sigla) &&
              (!filtro || it.filtro === filtro) &&
              (!bloco || it.bloco === bloco)
          ) ||
          items.find((it) => (!sigla || it.sigla === sigla) && (!filtro || it.filtro === filtro)) ||
          items.find((it) => sigla && it.sigla === sigla) ||
          null;
      }
      if (!target) target = items[0];

      if (target) {
        selMateria.value = target.sigla;
        populateFilterDropdown(target.sigla, target.filtro);
        populateBlocoDropdown(target.sigla, target.filtro, bloco || target.bloco);
        loadCycleFieldsFromSelection(cycleNum || target.nextCycleNum || 1);
      }

      const advDetails = document.getElementById('cycle-advanced-details');
      if (advDetails) advDetails.open = false;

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
          const matchedSubj = subjects.find(
            (s) => s.materia === prefill.materia || s.sigla === prefill.materia
          );
          selHoursMateria.value = matchedSubj ? matchedSubj.materia || matchedSubj.sigla : prefill.materia;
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

      if (chkHoursMarkEdital) chkHoursMarkEdital.checked = false;
      populateHoursTopicsDatalist();
      syncHoursEditalTopicMatch();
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
      const isAdminUser = isAuthorizedAdmin(state.firebaseUser, state.firebasePermission);
      const isActiveStudent =
        Boolean(state.firebaseUser?.uid) && state.firebasePermission?.active !== false;
      if (!isAdminUser && !isActiveStudent) {
        actions.toast('Entre com uma conta ativa para criar seu cronograma.', 'warning');
        return;
      }
      setWizardStudentMode(!isAdminUser);
      const canRemote = Boolean(state.writeConfiguredServer || state.settings?.appsScriptUrl);
      const noScriptBanner = document.getElementById('wiz-no-script-banner');
      if (noScriptBanner) noScriptBanner.classList.toggle('hidden', canRemote || wizStudentMode);
      if (wizStudentMode && txtWizEdital && !txtWizEdital.value.trim()) {
        const courseSubjects = (state.analytics?.subjectsSummary || [])
          .map((s) => ({ materia: String(s.materia || s.sigla || '').trim(), sigla: s.sigla || '', topics: [] }))
          .filter((s) => s.materia);
        if (courseSubjects.length > 0) {
          txtWizEdital.value = subjectsToEditorText(courseSubjects);
        } else if (Array.isArray(state.customScheduleItems) && state.customScheduleItems.length > 0) {
          const fromCustom = state.customScheduleItems
            .map((it) => ({
              materia: String(it.disciplina || '').trim(),
              topics: it.topico ? String(it.topico).split(';').map((t) => t.trim()).filter(Boolean) : []
            }))
            .filter((s) => s.materia);
          if (fromCustom.length > 0) txtWizEdital.value = subjectsToEditorText(fromCustom);
        }
      }
      if (resultWizBanner) resultWizBanner.classList.add('hidden');

      if (!inpWizStudent.value) {
        const fallbackName =
          state.studentName ||
          state.firebasePermission?.studentName ||
          state.firebaseUser?.displayName ||
          state.firebaseUser?.email ||
          '';
        if (fallbackName) inpWizStudent.value = fallbackName;
      }
      if (!inpWizStart.value) {
        const g = normalizeStudyGoal(window.ESTUDO_CONFIG?.studyGoal);
        inpWizStart.value = g.startDate || new Date().toISOString().slice(0, 10);
      }
      wizIdTouched = Boolean(inpWizId.value);
      populateWizardQuestionGoal(state.questionGoal || loadQuestionGoalConfig(window.ESTUDO_CONFIG?.id));
      computeWizardEstimate();
      openModal('modal-create-plan');
      setTimeout(() => inpWizStudent?.focus(), 60);
    },

    openSettingsModal() {
      const state = getState();
      if (!isAuthorizedAdmin(state.firebaseUser, state.firebasePermission)) {
        actions.toast('Configurações administrativas restritas ao administrador autorizado.', 'warning');
        return;
      }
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
    },

    openAiScheduleModal() {
      const cfg = window.ESTUDO_CONFIG || {};
      const prefs = loadAiSchedulePrefs(cfg.id);
      if (selAiFocus) selAiFocus.value = prefs.focus || 'balanced';
      if (selAiProvider) selAiProvider.value = prefs.provider || 'chatgpt';
      if (inpAiEndpointUrl) inpAiEndpointUrl.value = prefs.endpointUrl || '/api/ai-schedule';
      if (inpAiExtraNotes) inpAiExtraNotes.value = prefs.extraNotes || '';
      if (boxAiEndpointResult) boxAiEndpointResult.classList.add('hidden');
      refreshAiPromptContent();
      openModal('modal-ai-schedule');
    },

    openPdfCheckModal({ sigla = '', materia = '', filtro = '', topico = '', bloco = '' } = {}) {
      const state = getState();
      const structureMode =
        state.analytics?.structureMode || window.ESTUDO_CONFIG?.studyGoal?.structureMode || 'completo';
      const topicLabel = String(filtro || topico || '').trim();
      if (!topicLabel) return;

      const effectiveBloco = structureMode === 'enxuto' ? 'Único' : bloco || 'A';
      const key = buildPdfCheckKey({
        sigla,
        filtro: topicLabel,
        bloco: effectiveBloco,
        structureMode
      });
      const existing = findPdfCheckRecord(state.pdfChecklist || {}, {
        sigla,
        filtro: topicLabel,
        bloco: effectiveBloco,
        structureMode
      });

      currentPdfCheckCtx = {
        key: existing?.key || key,
        sigla: sigla || existing?.sigla || '',
        materia: materia || existing?.materia || sigla || '',
        topico: topicLabel,
        bloco: effectiveBloco,
        structureMode
      };

      const subtitle = document.getElementById('modal-pdf-check-subtitle');
      if (subtitle) {
        subtitle.textContent = `${currentPdfCheckCtx.sigla ? `${currentPdfCheckCtx.sigla} · ` : ''}${topicLabel}${structureMode === 'enxuto' ? '' : ` (Bloco ${effectiveBloco})`}`;
      }

      if (inpPdfCheckUrl) inpPdfCheckUrl.value = existing?.pdfUrl || '';
      if (inpPdfCheckRef) inpPdfCheckRef.value = existing?.pdfRef || '';
      if (inpPdfCheckTotal) inpPdfCheckTotal.value = existing?.totalPages ? String(existing.totalPages) : '';
      if (inpPdfCheckCurrent) inpPdfCheckCurrent.value = existing?.currentPage ? String(existing.currentPage) : '';
      if (chkPdfCheckDone) chkPdfCheckDone.checked = Boolean(existing?.pdfDone);
      if (chkPdfCheckSummary) chkPdfCheckSummary.checked = Boolean(existing?.summaryDone);
      if (chkPdfCheckQuestions) chkPdfCheckQuestions.checked = Boolean(existing?.questionsDone);

      updatePdfCheckPreview();
      openModal('modal-pdf-check');
    },

    openCompareEditaisModal() {
      populateCompareProfileSelects();
      const baseTree = buildSyllabusTree(getRawItems());
      const baseTopicsCount = baseTree.reduce((s, m) => s + m.topics.length, 0);
      if (elCompareBaseCount) {
        elCompareBaseCount.textContent = `${baseTopicsCount} tópicos no perfil ativo`;
      }
      setCompareSourceBMode(cmpSourceBMode);
      openModal('modal-compare-editais');
    },

    openPriorityPresetModal() {
      const state = getState();
      const tree = buildSyllabusTree(getRawItems());
      const built = buildProfileIncidencePreset(tree, window.ESTUDO_CONFIG || {}, state.priorityMeta || {});
      presetDraftState = {
        preset: built.preset,
        rows: built.previewRows.map((row, idx) => ({ ...row, origIndex: idx }))
      };
      if (chkPresetWeighted) chkPresetWeighted.checked = true;
      renderPriorityPresetPreview();
      openModal('modal-priority-preset');
    },

    openFirebaseAuthModal() {
      renderFirebaseAuthModal();
      openModal('modal-firebase-auth');
    },

    openScheduleExportModal({ selectionMode = 'single', weekNum = null } = {}) {
      matrixSelectionMode = ['single', 'range', 'all'].includes(selectionMode) ? selectionMode : 'single';
      populateMatrixWeekSelectors({ resetToDefault: true });
      if (weekNum && matrixWeekSel) {
        const hasOpt = Array.from(matrixWeekSel.options).some((o) => Number(o.value) === Number(weekNum));
        if (hasOpt) matrixWeekSel.value = String(weekNum);
      }
      refreshScheduleExportPreview();
      openModal('modal-schedule-export');
    },

    refreshFirebaseAuthModal() {
      const modalEl = document.getElementById('modal-firebase-auth');
      if (modalEl && !modalEl.classList.contains('hidden')) {
        renderFirebaseAuthModal();
      }
      renderStudentModeSection();
    }
  };
}

function openModal(id) {
  openExclusiveModal(id);
}

function closeModal(id) {
  closeExclusiveModal(id);
}
