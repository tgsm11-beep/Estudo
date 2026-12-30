import { formatInt } from './charts.js';
import { formatMinutesHM, normalizeText } from './parser.js';
import { computePdfCheckProgress, findPdfCheckRecord } from './pdf-checklist.js';
import { resolveItemMeta } from './priority.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function padWeek(n) {
  return String(n).padStart(2, '0');
}

function matchSessionToRegistroItem(activityText, rawItems = []) {
  const clean = String(activityText || '').trim();
  if (!clean || !Array.isArray(rawItems) || rawItems.length === 0) return null;

  const blkMatch = clean.match(/\(Bloco\s+([A-Z])\)/i);
  const desiredBloco = blkMatch ? blkMatch[1].toUpperCase() : '';
  const withoutBlk = clean.replace(/\s*\(Bloco\s+[A-Z]\)\s*/i, '').trim();

  const siglaMatch = withoutBlk.match(/^([A-Z0-9]{2,6})\s*[-—–:|]\s*(.+)$/i);
  const desiredSigla = siglaMatch ? siglaMatch[1].toUpperCase() : '';
  const topicPart = normalizeText(siglaMatch ? siglaMatch[2] : withoutBlk);

  const candidates = desiredSigla
    ? rawItems.filter((it) => String(it.sigla || '').toUpperCase() === desiredSigla)
    : rawItems;

  const byTopic = candidates.filter((it) => {
    const fNorm = normalizeText(it.filtro);
    return fNorm === topicPart || (topicPart.length >= 5 && (fNorm.includes(topicPart) || topicPart.includes(fNorm)));
  });

  if (byTopic.length > 0) {
    if (desiredBloco) {
      const exactBlk = byTopic.find((it) => it.bloco === desiredBloco);
      if (exactBlk) return exactBlk;
    }
    return byTopic[0];
  }

  if (desiredSigla && candidates.length > 0) {
    return candidates[0];
  }
  return null;
}

export function renderPlano(container, state, actions) {
  const weeks = state.weeks || [];
  const { planSummary } = state.analytics;
  const activeGoal = state.goal?.goal || null;
  const structureMode = state.analytics?.structureMode || activeGoal?.structureMode || 'completo';
  const isEnxuto = structureMode === 'enxuto';
  const rawItems = state.analytics?.rawEnrichedItems || [];
  const pdfMap = state.pdfChecklist || {};

  if (weeks.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <h3>Plano de Estudos ainda não configurado</h3>
        <p>Este perfil ainda não possui abas de Plano de Estudos. Você pode ajustar sua meta de semanas ou criar um cronograma do zero a partir do edital em PDF.</p>
        <div style="margin-top:14px;display:flex;gap:8px;justify-content:center;flex-wrap:wrap;">
          <button type="button" class="btn btn-secondary btn-sm" id="btn-open-ai-plano-empty">✨ IA Cronograma</button>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-open-goal-plano-empty">Ajustar meta</button>
          <button type="button" class="btn btn-primary btn-sm" id="btn-open-wizard-plano-empty">+ Criar Cronograma do Zero</button>
        </div>
      </div>`;
    container.querySelector('#btn-open-ai-plano-empty')?.addEventListener('click', () => {
      actions.openAiScheduleModal();
    });
    container.querySelector('#btn-open-goal-plano-empty')?.addEventListener('click', () => {
      actions.openGoalModal();
    });
    container.querySelector('#btn-open-wizard-plano-empty')?.addEventListener('click', () => {
      actions.openCreatePlanModal();
    });
    return;
  }

  // Seleciona semana atual ou a última semana com atividade registrada
  let selectedWeekNum = state.selectedWeekNum;
  if (!selectedWeekNum || !weeks.some((w) => w.weekNum === selectedWeekNum)) {
    const withRealActivity = weeks.filter((w) =>
      w.days.some((d) => d.sessions.some((s) => (!s.isSuggested && s.activity) || s.checked))
    );
    selectedWeekNum =
      withRealActivity.length > 0
        ? withRealActivity[withRealActivity.length - 1].weekNum
        : weeks[0].weekNum;
    state.selectedWeekNum = selectedWeekNum;
  }

  const maxWeekNum = weeks.reduce((m, w) => Math.max(m, w.weekNum), 1);
  const activeWeek = weeks.find((w) => w.weekNum === selectedWeekNum) || weeks[0];
  const activePhase = activeWeek.phase || Math.ceil(activeWeek.weekNum / 10);

  const phaseWeeks = weeks.filter((w) => (w.phase || Math.ceil(w.weekNum / 10)) === activePhase);

  // Estatísticas da semana selecionada
  let weekDone = 0;
  let weekMinutes = 0;
  let weekQuestions = 0;
  let weekPlanned = 0;

  for (const d of activeWeek.days) {
    for (const s of d.sessions) {
      if (s.activity || s.checked || s.questionsNum > 0 || s.timeMinutes > 0) weekPlanned++;
      if (s.checked) weekDone++;
      if (!s.isSuggested || s.checked) {
        weekMinutes += s.timeMinutes;
        weekQuestions += s.questionsNum;
      }
    }
  }

  // Fases dinâmicas de 10 em 10 semanas (suporta 1 até 192 semanas)
  const phaseNumbers = [...new Set(weeks.map((w) => w.phase || Math.ceil(w.weekNum / 10)))].sort(
    (a, b) => a - b
  );
  const totalPhases = phaseNumbers.length;
  const phases = phaseNumbers.map((ph, idx) => {
    const inPhase = weeks.filter((w) => (w.phase || Math.ceil(w.weekNum / 10)) === ph);
    const firstW = inPhase[0]?.weekNum ?? (ph - 1) * 10 + 1;
    const lastW = inPhase[inPhase.length - 1]?.weekNum ?? Math.min(maxWeekNum, ph * 10);
    const allExtended = inPhase.every((w) => w.isExtended);
    return {
      phase: ph,
      label: `Fase ${idx + 1}/${totalPhases} · S${padWeek(firstW)}–${padWeek(lastW)}${allExtended ? ' (Meta)' : ''}`
    };
  });

  const phaseSelectorHtml =
    phases.length <= 6
      ? `
        <div class="filter-chips">
          ${phases
            .map(
              (p) =>
                `<button type="button" class="chip ${p.phase === activePhase ? 'is-active' : ''}" data-select-phase="${p.phase}">${escapeHtml(p.label)}</button>`
            )
            .join('')}
        </div>
      `
      : `
        <div class="plano-phase-select-wrap">
          <label for="plano-phase-select" class="plano-select-label">Fase</label>
          <select id="plano-phase-select" class="plano-select" aria-label="Selecionar fase do plano">
            ${phases
              .map(
                (p) =>
                  `<option value="${p.phase}" ${p.phase === activePhase ? 'selected' : ''}>${escapeHtml(p.label)}</option>`
              )
              .join('')}
          </select>
        </div>
      `;

  const weekJumpOptionsHtml = weeks
    .map((w) => {
      const hasAct = w.days.some((d) =>
        d.sessions.some((s) => (!s.isSuggested && s.activity) || s.checked)
      );
      const hasSug = w.days.some((d) => d.sessions.some((s) => s.isSuggested && s.activity));
      const firstDate = w.days?.[0]?.date || '';
      const marker = hasAct ? ' •' : hasSug ? ' ◦' : '';
      return `<option value="${w.weekNum}" ${w.weekNum === activeWeek.weekNum ? 'selected' : ''}>S${padWeek(w.weekNum)}${firstDate ? ` (${firstDate})` : ''}${w.isExtended ? ' · Meta' : ''}${marker}</option>`;
    })
    .join('');

  const weekPillsHtml = phaseWeeks
    .map((w) => {
      const hasAct = w.days.some((d) =>
        d.sessions.some((s) => (!s.isSuggested && s.activity) || s.checked)
      );
      const hasSug = !hasAct && w.days.some((d) => d.sessions.some((s) => s.isSuggested && s.activity));
      return `
        <button type="button"
          class="week-pill ${w.weekNum === activeWeek.weekNum ? 'is-active' : ''} ${hasAct ? 'has-activity' : ''} ${hasSug ? 'has-suggested' : ''} ${w.isExtended ? 'is-extended' : ''}"
          data-select-week="${w.weekNum}">
          S${padWeek(w.weekNum)}
        </button>
      `;
    })
    .join('');

  const daysGridHtml = activeWeek.days
    .map((day) => {
      const dayMinutes = day.sessions.reduce(
        (acc, s) => acc + (!s.isSuggested || s.checked ? s.timeMinutes : 0),
        0
      );
      const sessionsHtml = day.sessions
        .map((s) => {
          const isEmpty = !s.activity && !s.checked && !s.questions && !s.time;
          const statusTag = s.checked
            ? '<span class="badge badge-success">Cumprida</span>'
            : s.isSuggested && s.activity
              ? '<span class="badge badge-info">Sugerida</span>'
              : s.activity
                ? '<span class="badge badge-warning">Pendente</span>'
                : '';

          const matched = !isEmpty && s.activity ? matchSessionToRegistroItem(s.activity, rawItems) : null;
          const resolvedPrio = matched
            ? resolveItemMeta(state.priorityMeta || {}, matched)
            : s.priorityCode
              ? { code: s.priorityCode, origin: s.origin || '' }
              : null;
          const prioTagHtml = resolvedPrio?.code
            ? `<span class="prio-pill is-${resolvedPrio.code.toLowerCase()}" title="Prioridade de incidência ${resolvedPrio.code}">${resolvedPrio.code}</span>`
            : '';
          const originTagHtml =
            (resolvedPrio?.origin || s.origin) === 'novo'
              ? '<span class="origin-pill is-novo">NOVO</span>'
              : s.isCommonReview
                ? '<span class="origin-pill is-review">REV</span>'
                : '';

          const pdfRec = matched
            ? findPdfCheckRecord(pdfMap, {
                sigla: matched.sigla,
                filtro: matched.filtro,
                bloco: matched.bloco,
                structureMode
              })
            : null;
          const pdfProg = computePdfCheckProgress(pdfRec);

          const quickActionsHtml = !isEmpty && s.activity
            ? `
              <div class="plan-session-quick">
                ${
                  matched
                    ? `<button type="button" class="plan-quick-btn" data-plan-quick-cycle="${matched.rowNumber}" data-plan-quick-cyclenum="${matched.nextCycleNum || 1}" title="Lançar questões pré-preenchidas">+ C${matched.nextCycleNum || 1}</button>`
                    : ''
                }
                <button type="button" class="plan-quick-btn"
                  data-plan-quick-hours-materia="${escapeHtml(matched?.materia || '')}"
                  data-plan-quick-hours-topic="${escapeHtml(matched?.filtro || s.activity)}"
                  title="Lançar horas desta sessão">+ h</button>
                ${
                  matched
                    ? `<button type="button" class="plan-quick-btn is-${pdfProg.tone}"
                         data-plan-quick-pdf-sigla="${escapeHtml(matched.sigla)}"
                         data-plan-quick-pdf-materia="${escapeHtml(matched.materia)}"
                         data-plan-quick-pdf-filtro="${escapeHtml(matched.filtro)}"
                         data-plan-quick-pdf-bloco="${escapeHtml(isEnxuto ? 'Único' : matched.bloco)}"
                         title="Conferência de PDF (${pdfProg.checksDone}/3)">📄 ${escapeHtml(pdfProg.badgeLabel)}</button>`
                    : ''
                }
              </div>
            `
            : '';

          return `
            <div class="plan-session-card ${s.checked ? 'is-done' : ''} ${s.isSuggested && !s.checked ? 'is-suggested' : ''} ${isEmpty ? 'is-empty' : ''}"
                 data-edit-session="${day.dayIndex}:${s.sessionNum}"
                 role="button" tabindex="0"
                 title="Clique para editar ou marcar como cumprida">
              <div class="plan-session-top">
                <span style="display:inline-flex;align-items:center;gap:4px;">Sessão ${s.sessionNum}${s.pending ? ' ●' : ''} ${prioTagHtml}${originTagHtml}</span>
                ${statusTag}
              </div>
              <div class="plan-session-act">
                ${s.activity ? escapeHtml(s.activity) : '<span style="color:var(--ink-muted);font-weight:400">+ Adicionar atividade</span>'}
              </div>
              ${
                s.questions || s.time
                  ? `
                <div class="plan-session-metrics">
                  <span>${s.questions ? `${escapeHtml(s.questions)} q/pg` : ''}</span>
                  <span>${s.time ? escapeHtml(s.time) : ''}</span>
                </div>
              `
                  : ''
              }
              ${quickActionsHtml}
            </div>
          `;
        })
        .join('');

      return `
        <div class="plan-day-col">
          <div class="plan-day-header">
            <div class="plan-day-name">${escapeHtml(day.dayName)}</div>
            <div class="plan-day-date">${day.date ? escapeHtml(day.date) : 'Sem data'}${dayMinutes > 0 ? ` · ${formatMinutesHM(dayMinutes)}` : ''}</div>
          </div>
          <div class="plan-day-sessions">${sessionsHtml}</div>
        </div>
      `;
    })
    .join('');

  const sortMode = state.sortMode === 'weighted' ? 'weighted' : 'edital';
  const newFocus = state.goal?.newStudyFocusSummary;
  const goalSummaryText = activeGoal
    ? `Meta ativa: ${activeGoal.targetWeeks} semana${activeGoal.targetWeeks === 1 ? '' : 's'} (${activeGoal.daysPerWeek}d/sem · ${String(activeGoal.hoursPerDay).replace('.', ',')}h/dia) · ${sortMode === 'weighted' ? 'Ordem ponderada: P1/P2/P3 (peso 5/3/1) → menor cobertura/erros → ordem do edital' : 'Ordem do edital'}.`
    : 'Acompanhamento completo das semanas do Plano de Estudos.';

  container.innerHTML = `
    <div class="section-header">
      <div>
        <h2>Plano de Estudos (${weeks.length} Semana${weeks.length === 1 ? '' : 's'})</h2>
        <p class="section-subtitle">
          ${escapeHtml(goalSummaryText)} Clique em qualquer sessão para atualizar atividade, tempo ou marcar check.
        </p>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
        <div class="sort-toggle-group" role="group" aria-label="Ordenação do plano">
          <button type="button" class="sort-toggle-btn ${sortMode === 'weighted' ? 'is-active' : ''}" data-set-sort-mode="weighted">Maior incidência</button>
          <button type="button" class="sort-toggle-btn ${sortMode !== 'weighted' ? 'is-active' : ''}" data-set-sort-mode="edital">Ordem do edital</button>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" id="btn-open-compare-plano">
          ⇄ Comparar Editais
        </button>
        <button type="button" class="btn btn-secondary btn-sm" id="btn-open-ai-plano">
          ✨ IA Cronograma
        </button>
        <button type="button" class="btn btn-secondary btn-sm" id="btn-open-goal-plano">
          Ajustar meta
        </button>
        <button type="button" class="btn btn-primary btn-sm" id="btn-open-wizard-plano">
          + Criar Cronograma do Zero
        </button>
      </div>
    </div>

    ${
      newFocus?.active
        ? `
      <div class="new-study-focus-banner">
        <div>
          <strong>⚡ Plano filtrado para Estudo Novo (${escapeHtml(newFocus.label)})</strong>
          <span>Exibindo sugestões focadas nos ${newFocus.newBlocksCount} itens exclusivos <code>NOVO</code>${newFocus.weakReviewCount > 0 ? ` + ${newFocus.weakReviewCount} revisões de comuns abaixo de 85%` : ''}.</span>
        </div>
        <button type="button" class="btn btn-secondary btn-xs" id="btn-clear-focus-plano">Mostrar edital completo</button>
      </div>
    `
        : ''
    }

    <div class="kpi-grid">
      <article class="kpi-card">
        <span class="kpi-label">Sessões Cumpridas (Geral)</span>
        <div class="kpi-value is-success">${formatInt(planSummary.sessionsDone)}</div>
        <div class="kpi-meta"><span>${planSummary.activeWeeks} de ${planSummary.totalWeeks} semanas com atividade</span></div>
      </article>
      <article class="kpi-card">
        <span class="kpi-label">Tempo Total Registrado</span>
        <div class="kpi-value">${formatMinutesHM(planSummary.totalMinutes)}</div>
        <div class="kpi-meta"><span>${formatInt(planSummary.totalQuestions)} questões/páginas no plano</span></div>
      </article>
      <article class="kpi-card">
        <span class="kpi-label">${escapeHtml(activeWeek.label)} · Sessões</span>
        <div class="kpi-value">${weekDone}<span style="font-size:1.1rem;color:var(--ink-muted)">/${Math.max(weekDone, weekPlanned)}</span></div>
        <div class="kpi-meta">
          ${
            activeWeek.isExtended
              ? '<span class="badge badge-info">Semana estendida (Meta)</span>'
              : '<span>Sessões concluídas na semana</span>'
          }
        </div>
      </article>
      <article class="kpi-card">
        <span class="kpi-label">${escapeHtml(activeWeek.label)} · Carga</span>
        <div class="kpi-value">${formatMinutesHM(weekMinutes)}</div>
        <div class="kpi-meta"><span>${formatInt(weekQuestions)} questões/páginas registradas nesta semana</span></div>
      </article>
    </div>

    <div class="week-selector-bar">
      <div class="phase-row">
        ${phaseSelectorHtml}
        <div class="plano-nav-controls">
          <select id="plano-week-jump" class="plano-select" aria-label="Ir direto para a semana">
            ${weekJumpOptionsHtml}
          </select>
          <button class="btn btn-secondary btn-xs" type="button" id="btn-prev-week" ${activeWeek.weekNum <= 1 ? 'disabled' : ''}>← Anterior</button>
          <button class="btn btn-secondary btn-xs" type="button" id="btn-next-week" ${activeWeek.weekNum >= maxWeekNum ? 'disabled' : ''}>Próxima →</button>
        </div>
      </div>
      <div class="week-pills">${weekPillsHtml}</div>
    </div>

    <div class="plan-week-grid">${daysGridHtml}</div>
  `;

  container.querySelectorAll('[data-set-sort-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      actions.setSortMode(btn.dataset.setSortMode);
    });
  });

  container.querySelector('#btn-open-compare-plano')?.addEventListener('click', () => {
    actions.openCompareEditaisModal();
  });

  container.querySelector('#btn-clear-focus-plano')?.addEventListener('click', () => {
    actions.clearNewStudyFocus();
  });

  container.querySelector('#btn-open-ai-plano')?.addEventListener('click', () => {
    actions.openAiScheduleModal();
  });

  container.querySelector('#btn-open-goal-plano')?.addEventListener('click', () => {
    actions.openGoalModal();
  });

  container.querySelector('#btn-open-wizard-plano')?.addEventListener('click', () => {
    actions.openCreatePlanModal();
  });

  container.querySelectorAll('[data-select-phase]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ph = Number(btn.dataset.selectPhase);
      const firstOfPhase = weeks.find((w) => (w.phase || Math.ceil(w.weekNum / 10)) === ph);
      if (firstOfPhase) actions.selectWeek(firstOfPhase.weekNum);
    });
  });

  container.querySelector('#plano-phase-select')?.addEventListener('change', (e) => {
    const ph = Number(e.target.value);
    const firstOfPhase = weeks.find((w) => (w.phase || Math.ceil(w.weekNum / 10)) === ph);
    if (firstOfPhase) actions.selectWeek(firstOfPhase.weekNum);
  });

  container.querySelector('#plano-week-jump')?.addEventListener('change', (e) => {
    const wNum = Number(e.target.value);
    if (Number.isInteger(wNum) && wNum >= 1) actions.selectWeek(wNum);
  });

  container.querySelectorAll('[data-select-week]').forEach((btn) => {
    btn.addEventListener('click', () => actions.selectWeek(Number(btn.dataset.selectWeek)));
  });

  container.querySelector('#btn-prev-week')?.addEventListener('click', () => {
    if (activeWeek.weekNum > 1) actions.selectWeek(activeWeek.weekNum - 1);
  });

  container.querySelector('#btn-next-week')?.addEventListener('click', () => {
    if (activeWeek.weekNum < maxWeekNum) actions.selectWeek(activeWeek.weekNum + 1);
  });

  container.querySelectorAll('[data-plan-quick-cycle]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      actions.openCycleModal({
        rowNumber: Number(btn.dataset.planQuickCycle),
        cycleNum: Number(btn.dataset.planQuickCyclenum) || 1
      });
    });
  });

  container.querySelectorAll('[data-plan-quick-hours-topic]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      actions.openHoursModal({
        materia: btn.dataset.planQuickHoursMateria,
        conteudo: btn.dataset.planQuickHoursTopic,
        tipo: 'Teoria/PDF'
      });
    });
  });

  container.querySelectorAll('[data-plan-quick-pdf-filtro]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      actions.openPdfCheckModal({
        sigla: btn.dataset.planQuickPdfSigla,
        materia: btn.dataset.planQuickPdfMateria,
        filtro: btn.dataset.planQuickPdfFiltro,
        bloco: btn.dataset.planQuickPdfBloco
      });
    });
  });

  container.querySelectorAll('[data-edit-session]').forEach((card) => {
    const open = () => {
      const [dIdx, sNum] = card.dataset.editSession.split(':').map(Number);
      const day = activeWeek.days[dIdx];
      const session = day?.sessions.find((s) => s.sessionNum === sNum);
      if (day && session) {
        actions.openPlanModal({ week: activeWeek, day, session });
      }
    };
    card.addEventListener('click', open);
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        open();
      }
    });
  });
}
