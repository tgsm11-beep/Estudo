import { APPS_SCRIPT_CODE } from './apps-script-code.js';
import { formatPct } from './charts.js';
import { computeStudyGoal, normalizeStudyGoal } from './goal.js';
import { colIndexToLetter, formatDateBR } from './parser.js';
import {
  editorTextToSubjects,
  estimateScheduleFromDailyTime,
  generateStudyPlanWeeks,
  slugifyProfileId,
  subjectsToEditorText
} from './planner.js';
import {
  downloadFile,
  isBuiltinProfile,
  parseEditalPdfFile,
  parseEditalTextRemote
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
      .map((f) => `<option value="${f.replace(/"/g, '&quot;')}">${escapeHtml(f)}</option>`)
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
      .map((b) => `<option value="${escapeHtml(b)}">Bloco ${escapeHtml(b)}</option>`)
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
  const inpGoalDays = document.getElementById('goal-days-week');
  const inpGoalHours = document.getElementById('goal-hours-day');
  const inpGoalMinQ = document.getElementById('goal-min-question');

  function readGoalForm() {
    return normalizeStudyGoal({
      startDate: inpGoalStart.value,
      targetWeeks: inpGoalWeeks.value,
      daysPerWeek: inpGoalDays.value,
      hoursPerDay: inpGoalHours.value,
      minutesPerQuestion: inpGoalMinQ.value
    });
  }

  function updateGoalPreview() {
    const state = getState();
    const draft = readGoalForm();
    const preview = computeStudyGoal(state.analytics, draft, state.controle?.semFiltroMap);
    document.getElementById('goal-preview-end').textContent = preview.timeline.endDateBR;
    document.getElementById('goal-preview-pace').textContent =
      `${preview.edital.topicosPorSemana.toFixed(1).replace('.', ',')} tóp/sem · ${preview.pace.blocksPerWeek.toFixed(1).replace('.', ',')} bl/sem`;
    document.getElementById('goal-preview-hours').textContent =
      `${Math.round(preview.pace.hoursNeeded)}h / ${Math.round(preview.pace.hoursAvailable)}h (${preview.feasibility.label})`;
  }

  [inpGoalStart, inpGoalWeeks, inpGoalDays, inpGoalHours, inpGoalMinQ].forEach((el) => {
    el?.addEventListener('input', updateGoalPreview);
    el?.addEventListener('change', updateGoalPreview);
  });

  formGoal?.addEventListener('submit', (e) => {
    e.preventDefault();
    actions.saveGoal(readGoalForm());
    closeModal('modal-goal');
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

  document.getElementById('btn-export-csv').addEventListener('click', () => actions.exportCsv());
  document.getElementById('btn-discard-pending').addEventListener('click', () => {
    actions.discardPending();
    closeModal('modal-settings');
  });

  document.getElementById('btn-open-wizard-settings')?.addEventListener('click', () => {
    closeModal('modal-settings');
    actions.openCreatePlanModal();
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
      actions.toast('Escolha um ID de perfil válido (ex.: tre-rs, trf4-ajaa; "trt-rs" é reservado).', 'warning');
      return;
    }

    const submitBtn = document.getElementById('btn-wiz-create');
    submitBtn.disabled = true;
    submitBtn.textContent = 'Clonando planilha modelo no Google Drive…';
    if (resultWizBanner) resultWizBanner.classList.add('hidden');

    try {
      const targetWeeks = subjects.length > 0 ? est.targetWeeks : Math.max(1, Math.round(Number(inpWizWeeks?.value || 16)));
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

      const spec = {
        studentName: inpWizStudent.value.trim(),
        examTitle: inpWizExam.value.trim(),
        profileId,
        templateSpreadsheetId: window.ESTUDO_CONFIG.spreadsheetId,
        spreadsheetTitle: `${inpWizStudent.value.trim()} - ${inpWizExam.value.trim()} - Controle de Resultados`,
        blocksMode: selWizBlocksMode.value,
        sharePublicRead: Boolean(chkWizShare?.checked),
        endDateBR: est.endDateBR,
        studyGoal: {
          startDate: inpWizStart.value,
          targetWeeks,
          daysPerWeek: est.daysPerWeek,
          hoursPerDay: est.hoursPerDay,
          minutesPerQuestion: 3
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

  return {
    openCycleModal({ rowNumber, cycleNum } = {}) {
      const state = getState();
      const subjects = state.analytics?.subjectsSummary || [];
      const items = state.analytics?.enrichedItems || [];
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
      document.getElementById('modal-plan-subtitle').textContent = `${day.date || 'Sem data'} · Aba "${session.sheetName.trim()}"`;
      document.getElementById('plan-activity').value = session.activity || '';
      document.getElementById('plan-questions').value = session.questions || '';
      document.getElementById('plan-time').value = session.time || '';
      document.getElementById('plan-checked').checked = Boolean(session.checked);
      openModal('modal-plan');
    },

    openGoalModal() {
      const g = normalizeStudyGoal(window.ESTUDO_CONFIG?.studyGoal);
      inpGoalStart.value = g.startDate;
      inpGoalWeeks.value = g.targetWeeks;
      inpGoalDays.value = g.daysPerWeek;
      inpGoalHours.value = g.hoursPerDay;
      inpGoalMinQ.value = g.minutesPerQuestion;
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

      const subjects = state.analytics?.subjects || [];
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
