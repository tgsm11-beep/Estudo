import { formatInt } from './charts.js';
import { isAuthorizedAdmin } from './firebase-auth.js';
import { GOAL_WEEK_PRESETS, MAX_GOAL_WEEKS } from './goal.js';
import { computePdfCheckProgress, findPdfCheckRecord } from './pdf-checklist.js';
import { PRIORITY_RULE_LEGEND, resolveContestPresetForProfile } from './priority.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtDec(val, digits = 1) {
  if (!Number.isFinite(val)) return '—';
  return val.toFixed(digits).replace('.', ',');
}

export function buildOverloadQuickFixes(goal, pace, feasibility) {
  const isOver =
    (Number.isFinite(pace?.utilization) && pace.utilization > 1) ||
    feasibility?.code === 'over' ||
    feasibility?.code === 'tight';
  if (!isOver || !goal) return [];

  const fixes = [];

  if (goal.structureMode !== 'enxuto') {
    fixes.push({
      id: 'enxuto',
      label: 'Alternar para Enxuto (1 bl/tóp)',
      tone: 'primary',
      patch: { structureMode: 'enxuto' }
    });
  }

  const currentHours = Number(goal.hoursPerDay) || 2;
  const neededDaily = Number(pace?.hoursNeeded) && Number(pace?.hoursAvailable) > 0
    ? currentHours * (pace.hoursNeeded / pace.hoursAvailable)
    : currentHours + 0.5;
  const nextHours = Math.min(
    12,
    Math.max(
      Math.round((currentHours + 0.5) * 2) / 2,
      Math.min(Math.round((currentHours + 2) * 2) / 2, Math.ceil(neededDaily * 2) / 2)
    )
  );
  if (nextHours > currentHours) {
    fixes.push({
      id: 'hours',
      label: `Ajustar para ${fmtDec(nextHours)}h/dia`,
      tone: 'secondary',
      patch: { hoursPerDay: nextHours }
    });
  }

  const currentBlockMin = Number(goal.blockMinutes) || 75;
  if (currentBlockMin > 45) {
    const nextMin = Math.max(30, currentBlockMin - 15);
    fixes.push({
      id: 'blockMinutes',
      label: `Reduzir para ${nextMin} min/bloco`,
      tone: 'secondary',
      patch: { blockMinutes: nextMin }
    });
  }

  const suggestedWeeks = Math.min(MAX_GOAL_WEEKS, Math.max(1, Math.round(Number(pace?.suggestedWeeks) || 0)));
  if (suggestedWeeks > Number(goal.targetWeeks || 0)) {
    fixes.push({
      id: 'weeks',
      label: `Ajustar prazo para ${suggestedWeeks} sem.`,
      tone: 'secondary',
      patch: { targetWeeks: suggestedWeeks, autoWeeks: false }
    });
  }

  return fixes;
}

export function renderMetaView(container, state, actions) {
  const goalData = state.goal;
  if (!goalData) {
    container.innerHTML = `<div class="empty-state"><h3>Meta ainda não calculada</h3><p>Carregue os dados da planilha para visualizar seu ritmo de estudos.</p></div>`;
    return;
  }

  const { goal, edital, timeline, counts, pace, feasibility, bySubject, weeklySchedule, priorityCoverage, newStudyFocusSummary } = goalData;
  const isEnxuto = goal.structureMode === 'enxuto';
  const sortMode = state.sortMode === 'weighted' ? 'weighted' : 'edital';
  const pdfMap = state.pdfChecklist || {};
  const overloadFixes = buildOverloadQuickFixes(goal, pace, feasibility);

  const presetChipsHtml = GOAL_WEEK_PRESETS.map(
    (w) => `
      <button type="button" class="chip ${goal.targetWeeks === w ? 'is-active' : ''}" data-goal-preset="${w}">
        ${w} sem
      </button>
    `
  ).join('');

  let timelineSubtitle = '';
  if (timeline.timeStatus === 'before_start') {
    timelineSubtitle = `Início previsto em ${timeline.startDateBR} (faltam ${timeline.daysUntilStart} dia${timeline.daysUntilStart === 1 ? '' : 's'}) · Fim em ${timeline.endDateBR}`;
  } else if (timeline.timeStatus === 'ended') {
    timelineSubtitle = `Prazo encerrado em ${timeline.endDateBR} · Início em ${timeline.startDateBR}`;
  } else {
    timelineSubtitle = `Semana ${timeline.currentWeek} de ${goal.targetWeeks} · ${timeline.startDateBR} até ${timeline.endDateBR} (${edital.remainingDays} dia${edital.remainingDays === 1 ? '' : 's'} / ${fmtDec(edital.remainingWeeks)} sem. restantes)`;
  }

  const paceDeltaLabel =
    counts.baselineToClose === 0
      ? 'Meta concluída'
      : timeline.timeStatus === 'before_start'
        ? `A iniciar em ${timeline.startDateBR}`
        : counts.paceDelta >= 0.5
          ? `+${fmtDec(counts.paceDelta)} blocos à frente`
          : counts.paceDelta <= -0.5
            ? `${fmtDec(counts.paceDelta)} blocos em atraso`
            : 'No ritmo esperado';

  const paceDeltaTone =
    counts.baselineToClose === 0 || counts.paceDelta >= -0.5 ? 'success' : counts.paceDelta >= -4 ? 'warning' : 'danger';

  const hoursRatioPct = Number.isFinite(pace.utilization) ? Math.round(pace.utilization * 100) : 999;

  const subjectRowsHtml = bySubject
    .map((s) => {
      const doneTone = s.remainingBlocks === 0 ? 'success' : s.pctDone >= 50 ? 'info' : 'neutral';
      const prioCode = s.priorityCode || 'P2';
      return `
        <tr>
          <td>
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <span class="prio-pill is-${prioCode.toLowerCase()}" title="Prioridade de incidência: ${prioCode}">${prioCode}</span>
              <span class="sigla-tag">${escapeHtml(s.sigla)}</span>
              <button type="button" class="link-btn" data-meta-subject="${escapeHtml(s.sigla)}">${escapeHtml(s.materia)}</button>
            </div>
          </td>
          <td class="mono">${s.startedTopics}/${s.totalTopics}</td>
          <td class="mono"><strong>${s.remainingBlocks}</strong><span style="color:var(--ink-muted)">/${s.totalBlocks}</span></td>
          <td class="mono">${s.remainingBlocks > 0 ? fmtDec(s.blocksPerWeek) + '/sem' : '—'}</td>
          <td>
            <div class="goal-mini-bar">
              <div class="goal-mini-track">
                <div class="goal-mini-fill is-${doneTone}" style="width:${Math.min(100, s.pctDone).toFixed(1)}%"></div>
              </div>
              <span class="mono" style="font-size:0.78rem;min-width:44px;text-align:right;">${Math.round(s.pctDone)}%</span>
            </div>
          </td>
        </tr>
      `;
    })
    .join('');

  const expandedSet = state.expandedGoalWeeks;
  const scheduleHtml =
    weeklySchedule.length > 0
      ? weeklySchedule
          .map((w) => {
            const isOpen = expandedSet.has(w.weekNum);
            const badges = w.subjectBadges
              .slice(0, 6)
              .map(([sigla, cnt]) => `<span class="badge badge-neutral">${escapeHtml(sigla)} ×${cnt}</span>`)
              .join('');

            const blocksListHtml = isOpen
              ? `
                <div class="goal-week-blocks">
                  ${w.blocks
                    .map((b) => {
                      const pdfRec = findPdfCheckRecord(pdfMap, {
                        sigla: b.sigla,
                        filtro: b.filtro,
                        bloco: b.bloco,
                        structureMode: goal.structureMode
                      });
                      const pdfProg = computePdfCheckProgress(pdfRec);
                      const prioCode = b.priorityCode || 'P2';
                      const originPill =
                        b.origin === 'novo'
                          ? '<span class="origin-pill is-novo">NOVO</span>'
                          : b.isCommonReview
                            ? '<span class="origin-pill is-review">REV COMUM</span>'
                            : '';
                      return `
                        <div class="goal-block-row">
                          <div class="goal-block-info">
                            <span class="prio-pill is-${prioCode.toLowerCase()}" title="Prioridade ${prioCode}">${prioCode}</span>
                            ${originPill}
                            <span class="sigla-tag">${escapeHtml(b.sigla)}</span>
                            ${isEnxuto ? '' : `<span class="badge badge-neutral">Bloco ${escapeHtml(b.bloco)}</span>`}
                            <span class="goal-block-title">${escapeHtml(b.filtro)}</span>
                          </div>
                          <div class="goal-block-actions">
                            <button type="button" class="btn btn-ghost btn-xs pdf-pill-btn is-${pdfProg.tone}"
                              data-meta-pdf-sigla="${escapeHtml(b.sigla)}"
                              data-meta-pdf-materia="${escapeHtml(b.materia || b.sigla)}"
                              data-meta-pdf-filtro="${escapeHtml(b.filtro)}"
                              data-meta-pdf-bloco="${escapeHtml(isEnxuto ? 'Único' : b.bloco)}"
                              title="Conferência de PDF da aula (${pdfProg.checksDone}/3 concluídos)">
                              📄 ${escapeHtml(pdfProg.badgeLabel)}
                            </button>
                            <button type="button" class="btn btn-ghost btn-xs"
                              data-meta-hours-materia="${escapeHtml(b.materia || b.sigla)}"
                              data-meta-hours-filtro="${escapeHtml(b.filtro)}"
                              title="Lançar horas estudadas neste tópico">
                              + Horas
                            </button>
                            <button type="button" class="btn btn-secondary btn-xs" data-launch-c1="${b.rowNumber}" title="Lançar questões pré-preenchidas (Ciclo 1)">
                              + Questões
                            </button>
                          </div>
                        </div>
                      `;
                    })
                    .join('')}
                </div>
              `
              : '';

            return `
              <div class="goal-week-card ${w.isCurrent ? 'is-current' : ''}">
                <div class="goal-week-head" data-toggle-goal-week="${w.weekNum}" role="button" tabindex="0">
                  <div class="goal-week-title">
                    <strong>${escapeHtml(w.label)}</strong>
                    <span class="mono" style="color:var(--ink-muted);font-size:0.8rem;">${escapeHtml(w.dateRange)}</span>
                    ${w.isCurrent ? '<span class="badge badge-info">Atual</span>' : ''}
                  </div>
                  <div class="goal-week-meta">
                    <span class="mono"><strong>${w.blocks.length}</strong> ${isEnxuto ? 'tóp.' : `bloco${w.blocks.length === 1 ? '' : 's'}`}</span>
                    <span class="mono" style="color:var(--ink-muted);">~${formatInt(w.estimatedQuestions)} q · ${fmtDec(w.estimatedHours)}h</span>
                    <span class="goal-week-chevron">${isOpen ? '▾' : '▸'}</span>
                  </div>
                </div>
                <div class="goal-week-subjects">${badges}${w.subjectBadges.length > 6 ? `<span class="badge badge-neutral">+${w.subjectBadges.length - 6}</span>` : ''}</div>
                ${blocksListHtml}
              </div>
            `;
          })
          .join('')
      : `<div class="empty-state"><h3>${newStudyFocusSummary?.active ? 'Nenhum tópico NOVO pendente' : 'Todos os blocos já foram iniciados'}</h3><p>${newStudyFocusSummary?.active ? 'Todos os itens exclusivos do novo edital e revisões comuns fracas foram concluídos ou não há itens marcados como NOVO.' : 'Excelente! Foque agora nos ciclos de revisão e nos filtros com dúvidas.'}</p></div>`;

  const quickFixBarHtml =
    overloadFixes.length > 0
      ? `
        <div class="goal-quickfix-bar is-${feasibility.tone}" role="region" aria-label="Ajustes rápidos de carga">
          <div class="goal-quickfix-head">
            <strong>⚡ Carga acima da capacidade (${hoursRatioPct}%) — Ajustes rápidos de 1 clique:</strong>
            <span>Escolha uma opção para reequilibrar o cronograma imediatamente sem perder lançamentos.</span>
          </div>
          <div class="goal-quickfix-actions">
            ${overloadFixes
              .map(
                (fx) => `
                  <button type="button" class="btn btn-${fx.tone} btn-xs" data-goal-quickfix="${fx.id}">
                    ${escapeHtml(fx.label)}
                  </button>
                `
              )
              .join('')}
          </div>
        </div>
      `
      : '';

  const activePresetInfo = resolveContestPresetForProfile(window.ESTUDO_CONFIG || {});
  const priorityCoverageCardHtml = priorityCoverage?.tiers?.length
    ? `
      <section class="card priority-tier-card">
        <div class="card-header" style="margin-bottom:10px;">
          <div>
            <h3 class="card-title">Cobertura por Faixa de Incidência (P1 · P2 · P3)</h3>
            <p class="card-caption">
              Concurso ativo: <strong>${escapeHtml(activePresetInfo.contestName)}</strong> · ${escapeHtml(activePresetInfo.presetLabel)}
              ${activePresetInfo.hasSpecificRules ? '' : ' (sem tabela específica — ajuste os pesos na prévia)'}
            </p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
            <button type="button" class="btn btn-secondary btn-xs" id="btn-apply-incidence-preset-meta"
              title="${escapeHtml(activePresetInfo.buttonTooltip)}">
              🎯 ${escapeHtml(activePresetInfo.buttonLabel)}
            </button>
            <button type="button" class="btn btn-ghost btn-xs" id="btn-open-compare-card">
              ⇄ Comparar Editais
            </button>
          </div>
        </div>
        <div class="priority-rule-legend" role="note" aria-label="${escapeHtml(PRIORITY_RULE_LEGEND.title)}">
          <strong>ℹ ${escapeHtml(PRIORITY_RULE_LEGEND.title)}:</strong>
          <span>${escapeHtml(PRIORITY_RULE_LEGEND.shortText)}</span>
        </div>
        <div class="priority-tier-grid">
          ${priorityCoverage.tiers
            .map((t) => {
              const pct = Math.min(100, Math.max(0, t.pctConcluido || 0));
              const aprTxt =
                t.aproveitamento !== null ? `${fmtDec(t.aproveitamento)}% acerto` : 'Sem questões';
              return `
                <div class="priority-tier-box is-${t.code.toLowerCase()}">
                  <div class="priority-tier-head">
                    <span class="prio-pill is-${t.code.toLowerCase()}">${escapeHtml(t.code)}</span>
                    <strong>${escapeHtml(t.label)}</strong>
                    <span class="badge badge-neutral">Peso ${t.weight}</span>
                  </div>
                  <div class="priority-tier-metric mono">
                    <strong>${t.studiedTopics}/${t.totalTopics}</strong>
                    <span>tópicos (${fmtDec(t.pctConcluido)}%)</span>
                  </div>
                  <div class="goal-bar-track" style="height:8px;">
                    <div class="goal-bar-fill is-tier-${t.code.toLowerCase()}" style="width:${pct.toFixed(1)}%"></div>
                  </div>
                  <div class="priority-tier-foot">
                    <span>Faltam <strong>${t.remainingBlocks}</strong> ${isEnxuto ? 'tóp.' : 'bl.'} (${fmtDec(t.estimatedHours)}h)</span>
                    <span>${escapeHtml(aprTxt)}</span>
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>
      </section>
    `
    : '';

  const newFocusBannerHtml = newStudyFocusSummary?.active
    ? `
      <div class="new-study-focus-banner" role="region" aria-label="Plano filtrado para Estudo Novo">
        <div>
          <strong>⚡ Modo Estudo Novo ativo (${escapeHtml(newStudyFocusSummary.label)})</strong>
          <span>
            Cronograma filtrado para <strong>${newStudyFocusSummary.newBlocksCount}</strong> ${isEnxuto ? 'tópico(s)' : 'bloco(s)'} exclusivos <code>NOVO</code>
            ${newStudyFocusSummary.weakReviewCount > 0 ? ` + <strong>${newStudyFocusSummary.weakReviewCount}</strong> revisão(ões) de tópicos comuns abaixo de 85%` : ''}
            (~${fmtDec(newStudyFocusSummary.estimatedHours)}h estimadas).
          </span>
        </div>
        <button type="button" class="btn btn-secondary btn-xs" id="btn-clear-new-study-focus">Mostrar edital completo</button>
      </div>
    `
    : '';

  container.innerHTML = `
    <div class="section-header">
      <div>
        <h2>Meta &amp; Ritmo de Estudo</h2>
        <p class="section-subtitle">${timelineSubtitle}</p>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
        <div class="chip-row" style="margin:0;">${presetChipsHtml}</div>
        <button class="btn btn-secondary btn-sm" type="button" id="btn-open-compare-meta">
          ⇄ Comparar Editais
        </button>
        <button class="btn btn-secondary btn-sm" type="button" id="btn-open-ai-meta">
          ✨ IA Cronograma
        </button>
        <button class="btn btn-secondary btn-sm" type="button" id="btn-open-pomodoro-meta">
          ⏱ Pomodoro
        </button>
        <button class="btn btn-primary btn-sm" type="button" id="btn-open-hours-meta">
          + Lançar Horas
        </button>
        <button class="btn btn-secondary btn-sm" type="button" id="btn-open-preview-meta">
          👁 Prévia do Relatório
        </button>
        <button class="btn btn-secondary btn-sm" type="button" id="btn-open-schedule-export-meta">
          ⬇ Exportar (PDF / Excel)
        </button>
        <button class="btn btn-secondary btn-sm" type="button" id="btn-open-syllabus-meta">
          Gerenciar Edital / Matérias
        </button>
        <button class="btn btn-secondary btn-sm" type="button" id="btn-open-wizard-meta">
          ${isAuthorizedAdmin(state.firebaseUser, state.firebasePermission) ? '+ Novo Cronograma / Planilha' : '+ Criar Meu Cronograma'}
        </button>
        <button class="btn btn-secondary btn-sm" type="button" id="btn-open-goal-modal">
          Ajustar meta
        </button>
      </div>
    </div>

    ${newFocusBannerHtml}

    <div class="kpi-grid">
      <article class="kpi-card">
        <span class="kpi-label">Tópicos do Edital</span>
        <div class="kpi-value">${edital.topicosEstudados}<span style="font-size:1.05rem;color:var(--ink-muted)">/${edital.totalTopicosEdital}</span></div>
        <div class="kpi-meta">
          <span class="badge badge-info">${fmtDec(edital.pctConcluido)}%</span>
          <span>Faltam <strong>${edital.faltamTopicos}</strong> (${fmtDec(edital.topicosPorSemana)} tóp/sem)</span>
        </div>
      </article>

      <article class="kpi-card">
        <span class="kpi-label">Prazo da Meta</span>
        <div class="kpi-value">${timeline.timeStatus === 'before_start' ? `Sem. 0` : `Sem. ${timeline.currentWeek}`}<span style="font-size:1.05rem;color:var(--ink-muted)">/${goal.targetWeeks}</span></div>
        <div class="kpi-meta">
          <span>Fim: <strong>${timeline.endDateBR}</strong></span>
          <span>·</span>
          <span>${edital.remainingDays}d rest.</span>
        </div>
      </article>

      <article class="kpi-card">
        <span class="kpi-label">${isEnxuto ? 'Tópicos Restantes (C1)' : 'Blocos Restantes (C1)'}</span>
        <div class="kpi-value">${counts.remainingBlocks}<span style="font-size:1.05rem;color:var(--ink-muted)">/${counts.totalBlocks}</span></div>
        <div class="kpi-meta">
          <span><strong>${fmtDec(pace.blocksPerWeek)}</strong> bl/sem</span>
          <span>·</span>
          <span>${fmtDec(pace.blocksPerStudyDay, 2)}/dia útil</span>
        </div>
      </article>

      <article class="kpi-card">
        <span class="kpi-label">Horas Estimadas vs Disponíveis</span>
        <div class="kpi-value">${fmtDec(pace.hoursNeeded, 0)}h<span style="font-size:1.05rem;color:var(--ink-muted)"> / ${fmtDec(pace.hoursAvailable, 0)}h</span></div>
        <div class="kpi-meta">
          <span class="badge badge-${feasibility.tone}">${escapeHtml(feasibility.label)}</span>
          ${Number.isFinite(pace.utilization) ? `<span class="mono">${hoursRatioPct}%</span>` : ''}
        </div>
      </article>
    </div>

    ${priorityCoverageCardHtml}

    ${renderHoursComparisonCard(state, goalData)}

    <section class="card goal-progress-card">
      <div class="card-header" style="margin-bottom:10px;">
        <div>
          <h3 class="card-title">Avanço do Edital &amp; Ritmo da Meta</h3>
          <p class="card-caption">${escapeHtml(feasibility.detail)}</p>
        </div>
        <span class="badge badge-${paceDeltaTone}">${escapeHtml(paceDeltaLabel)}</span>
      </div>

      ${quickFixBarHtml}

      <div class="goal-bar-wrap">
        <div class="goal-bar-track" title="Avanço total do edital em tópicos: ${fmtDec(edital.pctConcluido)}%">
          <div class="goal-bar-fill" style="width:${Math.min(100, edital.pctConcluido).toFixed(1)}%"></div>
          ${
            timeline.timeStatus === 'active'
              ? `<div class="goal-bar-expected" style="left:${Math.min(100, counts.windowExpectedPct).toFixed(1)}%" title="Tempo decorrido da meta: ${fmtDec(counts.windowExpectedPct)}%"></div>`
              : ''
          }
        </div>
        <div class="goal-bar-legend">
          <span>Edital: <strong>${edital.topicosEstudados} de ${edital.totalTopicosEdital} tópicos</strong> (${fmtDec(edital.pctConcluido)}%) · meta de <strong>${fmtDec(edital.topicosPorSemana)} tópicos/sem</strong></span>
          <span>Estrutura: <strong>${isEnxuto ? 'Enxuto (1 bloco/tóp)' : 'Padrão (A, B e C)'}</strong> · <strong>${goal.blockMinutes} min/bloco</strong></span>
          <span>Carga: <strong>${goal.daysPerWeek}d/sem × ${fmtDec(goal.hoursPerDay)}h = ${fmtDec(pace.hoursPerWeekBudget)}h/sem</strong> (${fmtDec(goal.minutesPerQuestion)} min/q)</span>
        </div>
      </div>

      <div class="goal-breakdown-row">
        <div class="goal-breakdown-pill">
          <span>Novos blocos (C1 · ${isEnxuto ? 'Enxuto' : 'A/B/C'})</span>
          <strong>${counts.remainingBlocks} bl · ${fmtDec(pace.hoursForNew)}h</strong>
          <small>${goal.blockMinutes} min/bloco · ~${formatInt(counts.remainingQuestionsEst)} q</small>
        </div>
        <div class="goal-breakdown-pill">
          <span>Fila de revisão (${counts.reviewQueueCount})</span>
          <strong>~${formatInt(counts.reviewQuestionsEst)} q · ${fmtDec(pace.hoursForReview)}h</strong>
          <small>Baseado no último ciclo de cada filtro</small>
        </div>
        <div class="goal-breakdown-pill">
          <span>Capacidade até ${timeline.endDateBR}</span>
          <strong>${timeline.studyDaysRemaining} dias úteis · ${fmtDec(pace.hoursAvailable)}h</strong>
          <small>${feasibility.code === 'over' ? `Sugestão: ${pace.suggestedWeeks} semanas` : 'Dentro do horizonte definido'}</small>
        </div>
      </div>
    </section>

    ${renderEmailScheduleCard(state, goal)}

    <div class="grid-2" style="align-items:start;">
      <section class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Cobertura por Matéria</h3>
            <p class="card-caption">Tópicos iniciados e blocos pendentes no Ciclo 1 · ${sortMode === 'weighted' ? 'Regra: P1/P2/P3 → menor cobertura/erros → edital' : 'Volume pendente'}</p>
          </div>
          <div class="sort-toggle-group" role="group" aria-label="Ordenação de cobertura">
            <button type="button" class="sort-toggle-btn ${sortMode === 'weighted' ? 'is-active' : ''}" data-set-sort-mode="weighted">Incidência</button>
            <button type="button" class="sort-toggle-btn ${sortMode !== 'weighted' ? 'is-active' : ''}" data-set-sort-mode="edital">Edital</button>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Matéria</th>
                <th>Tópicos</th>
                <th>Blocos rest.</th>
                <th>Ritmo</th>
                <th style="min-width:130px;">Cobertura</th>
              </tr>
            </thead>
            <tbody>
              ${subjectRowsHtml}
            </tbody>
          </table>
        </div>
      </section>

      <section class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Cronograma Semanal Sugerido</h3>
            <p class="card-caption">${sortMode === 'weighted' ? 'Intercalação ponderada: P1/P2/P3 (peso 5/3/1) → menor cobertura/erros → ordem do edital' : `Intercalação automática dos ${counts.remainingBlocks} ${isEnxuto ? 'tópicos' : 'blocos'} restantes`}</p>
          </div>
          <div class="sort-toggle-group" role="group" aria-label="Ordenação do cronograma semanal">
            <button type="button" class="sort-toggle-btn ${sortMode === 'weighted' ? 'is-active' : ''}" data-set-sort-mode="weighted">Maior incidência</button>
            <button type="button" class="sort-toggle-btn ${sortMode !== 'weighted' ? 'is-active' : ''}" data-set-sort-mode="edital">Ordem do edital</button>
          </div>
        </div>
        <div class="goal-schedule-list">
          ${scheduleHtml}
        </div>
      </section>
    </div>
  `;

  container.querySelector('#btn-open-compare-meta')?.addEventListener('click', () => {
    actions.openCompareEditaisModal();
  });

  container.querySelector('#btn-open-compare-card')?.addEventListener('click', () => {
    actions.openCompareEditaisModal();
  });

  container.querySelector('#btn-apply-incidence-preset-meta')?.addEventListener('click', () => {
    actions.openPriorityPresetModal();
  });

  container.querySelector('#btn-clear-new-study-focus')?.addEventListener('click', () => {
    actions.clearNewStudyFocus();
  });

  container.querySelectorAll('[data-set-sort-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      actions.setSortMode(btn.dataset.setSortMode);
    });
  });

  container.querySelector('#btn-open-ai-meta')?.addEventListener('click', () => {
    actions.openAiScheduleModal();
  });

  container.querySelector('#btn-open-pomodoro-meta')?.addEventListener('click', () => {
    actions.openPomodoroModal();
  });

  container.querySelector('#btn-open-hours-meta')?.addEventListener('click', () => {
    actions.openHoursModal({});
  });

  container.querySelector('#btn-open-preview-meta')?.addEventListener('click', () => {
    actions.openScheduleExportModal();
  });

  container.querySelector('#btn-open-schedule-export-meta')?.addEventListener('click', () => {
    actions.openScheduleExportModal();
  });

  container.querySelector('#btn-open-syllabus-meta')?.addEventListener('click', () => {
    actions.openSyllabusModal();
  });

  container.querySelector('#btn-open-goal-modal')?.addEventListener('click', () => {
    actions.openGoalModal();
  });

  container.querySelector('#btn-open-wizard-meta')?.addEventListener('click', () => {
    actions.openCreatePlanModal();
  });

  container.querySelectorAll('[data-goal-quickfix]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const fx = overloadFixes.find((item) => item.id === btn.dataset.goalQuickfix);
      if (fx) actions.applyGoalQuickFix(fx.patch, fx.label);
    });
  });

  container.querySelectorAll('[data-goal-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const weeks = Number(btn.dataset.goalPreset);
      actions.quickSetGoalWeeks(weeks);
    });
  });

  container.querySelectorAll('[data-meta-subject]').forEach((btn) => {
    btn.addEventListener('click', () => {
      actions.jumpToSubject(btn.dataset.metaSubject);
    });
  });

  container.querySelectorAll('[data-toggle-goal-week]').forEach((el) => {
    const toggle = () => {
      const w = Number(el.dataset.toggleGoalWeek);
      actions.toggleGoalWeek(w);
    };
    el.addEventListener('click', toggle);
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggle();
      }
    });
  });

  container.querySelectorAll('[data-launch-c1]').forEach((btn) => {
    btn.addEventListener('click', () => {
      actions.openCycleModal({
        rowNumber: Number(btn.dataset.launchC1),
        cycleNum: 1
      });
    });
  });

  container.querySelectorAll('[data-meta-hours-materia]').forEach((btn) => {
    btn.addEventListener('click', () => {
      actions.openHoursModal({
        materia: btn.dataset.metaHoursMateria,
        conteudo: btn.dataset.metaHoursFiltro,
        tipo: 'Teoria/PDF'
      });
    });
  });

  container.querySelectorAll('[data-meta-pdf-filtro]').forEach((btn) => {
    btn.addEventListener('click', () => {
      actions.openPdfCheckModal({
        sigla: btn.dataset.metaPdfSigla,
        materia: btn.dataset.metaPdfMateria,
        filtro: btn.dataset.metaPdfFiltro,
        bloco: btn.dataset.metaPdfBloco
      });
    });
  });

  // Controles do Log de Horas executadas
  bindHoursLogEvents(container, actions);

  // Controles de disparo de e-mail conforme cronograma
  bindEmailScheduleEvents(container, state, actions);
}

function renderEmailScheduleCard(state, goal) {
  if (!isAuthorizedAdmin(state.firebaseUser, state.firebasePermission)) {
    return '';
  }
  const email = state.emailPrefs || {
    emailTo: '',
    schedule: 'study_days',
    hour: 7,
    weekday: 'SUNDAY',
    studyDays: [1, 2, 3, 4, 5, 6],
    enabled: true,
    syncedRemote: false
  };
  const canRemote = Boolean(state.writeConfiguredServer || state.settings?.appsScriptUrl);
  const schedules = [
    { key: 'daily', label: 'Diário' },
    { key: 'study_days', label: `Dias de estudo (${goal.daysPerWeek}d/sem)` },
    { key: 'weekdays', label: 'Seg a Sex' },
    { key: 'weekly', label: 'Semanal' },
    { key: 'off', label: 'Pausado' }
  ];
  const dayLabels = [
    { d: 1, label: 'Seg' },
    { d: 2, label: 'Ter' },
    { d: 3, label: 'Qua' },
    { d: 4, label: 'Qui' },
    { d: 5, label: 'Sex' },
    { d: 6, label: 'Sáb' },
    { d: 0, label: 'Dom' }
  ];
  const weekdayOptions = [
    ['SUNDAY', 'Domingo'],
    ['MONDAY', 'Segunda-feira'],
    ['TUESDAY', 'Terça-feira'],
    ['WEDNESDAY', 'Quarta-feira'],
    ['THURSDAY', 'Quinta-feira'],
    ['FRIDAY', 'Sexta-feira'],
    ['SATURDAY', 'Sábado']
  ];
  const hourOptions = Array.from({ length: 18 }, (_, i) => i + 5)
    .map((h) => `<option value="${h}" ${Number(email.hour) === h ? 'selected' : ''}>${String(h).padStart(2, '0')}:00</option>`)
    .join('');

  const statusBadge =
    email.schedule === 'off' || !email.enabled
      ? '<span class="badge badge-neutral">Disparos pausados</span>'
      : email.syncedRemote
        ? `<span class="badge badge-success">Agendado no Apps Script · ${String(email.hour).padStart(2, '0')}:00</span>`
        : canRemote
          ? '<span class="badge badge-warning">Alterações pendentes — clique em Salvar</span>'
          : '<span class="badge badge-warning">Conecte o Apps Script para ativar</span>';

  return `
    <section class="card email-schedule-card">
      <div class="card-header" style="margin-bottom:12px;">
        <div>
          <h3 class="card-title">Disparo Automático de E-mails</h3>
          <p class="card-caption">Ajuste a frequência e o horário do resumo diário/semanal conforme o seu cronograma de ${goal.targetWeeks} semanas.</p>
        </div>
        ${statusBadge}
      </div>

      <div class="chip-row" style="margin-bottom:12px;">
        ${schedules
          .map(
            (s) => `
              <button type="button" class="chip ${email.schedule === s.key ? 'is-active' : ''}" data-email-schedule="${s.key}">
                ${escapeHtml(s.label)}
              </button>
            `
          )
          .join('')}
      </div>

      ${
        email.schedule === 'study_days'
          ? `
            <div class="email-days-row">
              <span class="email-days-label">Dias com disparo:</span>
              <div class="chip-row" style="margin:0;">
                ${dayLabels
                  .map((item) => {
                    const active = (email.studyDays || []).includes(item.d);
                    return `<button type="button" class="chip chip-sm ${active ? 'is-active' : ''}" data-email-day="${item.d}">${item.label}</button>`;
                  })
                  .join('')}
              </div>
              <button type="button" class="btn btn-ghost btn-xs" id="btn-sync-days-from-goal" title="Ajustar dias conforme meta (${goal.daysPerWeek}d/sem)">
                Usar ${goal.daysPerWeek}d da meta
              </button>
            </div>
          `
          : ''
      }

      <div class="email-controls-grid">
        <div class="form-field">
          <label for="email-dispatch-to">E-mail destinatário</label>
          <input id="email-dispatch-to" type="text" placeholder="ex.: seuemail@gmail.com" value="${escapeHtml(email.emailTo || '')}">
        </div>

        <div class="form-field">
          <label for="email-dispatch-hour">Horário (Brasília)</label>
          <select id="email-dispatch-hour" ${email.schedule === 'off' ? 'disabled' : ''}>
            ${hourOptions}
          </select>
        </div>

        ${
          email.schedule === 'weekly'
            ? `
              <div class="form-field">
                <label for="email-dispatch-weekday">Dia da semana</label>
                <select id="email-dispatch-weekday">
                  ${weekdayOptions
                    .map(([val, lbl]) => `<option value="${val}" ${email.weekday === val ? 'selected' : ''}>${lbl}</option>`)
                    .join('')}
                </select>
              </div>
            `
            : ''
        }
      </div>

      <div class="email-actions-row">
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn btn-primary btn-sm" id="btn-save-email-schedule">
            Salvar e agendar disparos
          </button>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-send-email-now">
            Enviar e-mail agora
          </button>
          ${
            email.schedule !== 'off'
              ? '<button type="button" class="btn btn-danger-ghost btn-sm" id="btn-pause-email-schedule">Pausar disparos</button>'
              : ''
          }
        </div>
        ${
          !canRemote
            ? '<button type="button" class="btn btn-ghost btn-xs" id="btn-email-open-settings">⚙ Conectar Apps Script</button>'
            : ''
        }
      </div>
    </section>
  `;
}

function bindEmailScheduleEvents(container, state, actions) {
  const readDraft = (overrides = {}) => {
    const emailTo = (container.querySelector('#email-dispatch-to')?.value ?? state.emailPrefs.emailTo ?? '').trim();
    const hourEl = container.querySelector('#email-dispatch-hour');
    const wdEl = container.querySelector('#email-dispatch-weekday');
    return {
      ...state.emailPrefs,
      emailTo,
      hour: hourEl ? Number(hourEl.value) : state.emailPrefs.hour,
      weekday: wdEl ? wdEl.value : state.emailPrefs.weekday,
      ...overrides
    };
  };

  container.querySelectorAll('[data-email-schedule]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const schedule = btn.dataset.emailSchedule;
      actions.updateEmailDraft(readDraft({ schedule, enabled: schedule !== 'off', syncedRemote: false }));
    });
  });

  container.querySelectorAll('[data-email-day]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const dayNum = Number(btn.dataset.emailDay);
      const current = new Set(state.emailPrefs.studyDays || []);
      if (current.has(dayNum)) {
        if (current.size > 1) current.delete(dayNum);
      } else {
        current.add(dayNum);
      }
      actions.updateEmailDraft(readDraft({ studyDays: [...current], syncedRemote: false }));
    });
  });

  container.querySelector('#btn-sync-days-from-goal')?.addEventListener('click', () => {
    const dCount = state.goal?.goal?.daysPerWeek || 6;
    const order = [1, 2, 3, 4, 5, 6, 0];
    actions.updateEmailDraft(readDraft({ studyDays: order.slice(0, dCount), syncedRemote: false }));
  });

  container.querySelector('#btn-save-email-schedule')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Agendando…';
    try {
      await actions.applyEmailSchedule(readDraft());
    } finally {
      btn.disabled = false;
      btn.textContent = 'Salvar e agendar disparos';
    }
  });

  container.querySelector('#btn-send-email-now')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Enviando…';
    try {
      await actions.sendEmailNow(readDraft());
    } finally {
      btn.disabled = false;
      btn.textContent = 'Enviar e-mail agora';
    }
  });

  container.querySelector('#btn-pause-email-schedule')?.addEventListener('click', async () => {
    await actions.applyEmailSchedule(readDraft({ schedule: 'off', enabled: false }));
  });

  container.querySelector('#btn-email-open-settings')?.addEventListener('click', () => {
    actions.openSettingsModal();
  });
}

function formatDurationCompact(mins) {
  const m = Math.max(0, Math.round(Number(mins) || 0));
  const h = Math.floor(m / 60);
  const rem = m % 60;
  if (h === 0) return `${rem} min`;
  if (rem === 0) return `${h}h`;
  return `${h}h${String(rem).padStart(2, '0')}`;
}

function renderHoursComparisonCard(state, goalData) {
  const summary = state.hoursSummary || {
    entriesCount: 0,
    pendingCount: 0,
    totalMinutes: 0,
    totalHours: 0,
    todayHours: 0,
    estimatedHours: goalData?.pace?.hoursNeeded || 0,
    availableHours: goalData?.pace?.hoursAvailable || 0,
    pctEstimated: 0,
    pctAvailable: 0,
    weekStartBR: '—',
    weekEndBR: '—',
    weekHours: 0,
    weeklyTargetHours: goalData?.pace?.hoursPerWeekBudget || 0,
    weekDeltaHours: -(goalData?.pace?.hoursPerWeekBudget || 0),
    weekPct: 0,
    weekStatus: 'behind',
    byType: [],
    sortedEntries: []
  };

  const weekBalanceTone =
    summary.weekStatus === 'ahead' || summary.weekStatus === 'on_track'
      ? 'success'
      : summary.weekPct >= 50
        ? 'warning'
        : 'danger';

  const weekBalanceText =
    summary.weeklyTargetHours <= 0
      ? 'Sem meta semanal definida'
      : summary.weekStatus === 'ahead'
        ? `+${fmtDec(summary.weekDeltaHours)}h adiantado`
        : summary.weekStatus === 'on_track'
          ? 'Na meta semanal'
          : `${fmtDec(summary.weekDeltaHours)}h atrasado (faltam ${fmtDec(Math.abs(summary.weekDeltaHours))}h)`;

  const totalBarPct = Math.min(100, Math.max(0, summary.pctEstimated));
  const weekBarPct = Math.min(100, Math.max(0, summary.weekPct));

  const typePillsHtml =
    summary.byType.length > 0
      ? `<div class="hours-type-pills">${summary.byType
          .slice(0, 6)
          .map(
            (t) =>
              `<span class="badge badge-neutral">${escapeHtml(t.tipo)}: <strong>${fmtDec(t.horas)}h</strong></span>`
          )
          .join('')}</div>`
      : '';

  const recent = summary.sortedEntries.slice(0, 12);
  const rowsHtml =
    recent.length > 0
      ? recent
          .map(
            (entry) => `
              <tr>
                <td class="mono hours-col-date">${escapeHtml(entry.dateBR)}</td>
                <td>
                  <div class="hours-entry-main">
                    <strong>${escapeHtml(entry.materia)}</strong>
                    ${entry.conteudo ? `<span class="hours-entry-content">${escapeHtml(entry.conteudo)}</span>` : ''}
                    ${entry.observacao ? `<small class="hours-entry-obs">${escapeHtml(entry.observacao)}</small>` : ''}
                  </div>
                </td>
                <td class="hours-col-type">
                  <span class="badge badge-neutral">${escapeHtml(entry.tipo)}</span>
                  ${entry.pendingSync ? '<span class="badge badge-warning" title="Salvo localmente; aguardando envio à planilha">Local</span>' : ''}
                </td>
                <td class="mono hours-col-dur">
                  <strong>${fmtDec(entry.horas, 2)}h</strong>
                  <small class="field-hint">${formatDurationCompact(entry.minutos)}</small>
                </td>
                <td class="hours-col-actions">
                  <button
                    type="button"
                    class="btn btn-danger-ghost btn-xs"
                    data-delete-hours-log="${escapeHtml(entry.criadoEm)}"
                    aria-label="Excluir lançamento de ${escapeHtml(entry.materia)}"
                  >
                    Excluir
                  </button>
                </td>
              </tr>
            `
          )
          .join('')
      : '';

  const logListHtml =
    recent.length > 0
      ? `
        <div class="table-wrap hours-log-table-wrap">
          <table class="data-table hours-log-table">
            <thead>
              <tr>
                <th>Data</th>
                <th>Matéria &amp; Conteúdo trabalhado</th>
                <th>Tipo</th>
                <th>Tempo</th>
                <th style="text-align:right;">Ação</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml}
            </tbody>
          </table>
        </div>
        ${
          summary.entriesCount > recent.length
            ? `<p class="field-hint" style="margin:8px 0 0;">Exibindo os ${recent.length} lançamentos mais recentes de ${summary.entriesCount} registrados na aba "Log de Horas".</p>`
            : ''
        }
      `
      : `
        <div class="hours-empty-state">
          <p>Nenhum lançamento de horas registrado ainda para este perfil.</p>
          <button type="button" class="btn btn-primary btn-sm" id="btn-open-hours-empty">+ Lançar primeiras horas</button>
        </div>
      `;

  const hSync = state.hoursSyncStatus || 'idle';
  const hoursSyncBadgeHtml =
    hSync === 'saving'
      ? '<span class="badge badge-info" role="status" aria-live="polite">⟳ Sincronizando no Firestore…</span>'
      : hSync === 'synced'
        ? '<span class="badge badge-success" role="status" aria-live="polite">✓ Salvo no Firestore</span>'
        : hSync === 'error'
          ? '<span class="badge badge-danger" role="status" aria-live="polite">⚠ Erro ao salvar no Firestore</span>'
          : '<span class="badge badge-neutral" role="status">☁ Firestore</span>';

  const hoursSyncErrorHtml =
    hSync === 'error' && state.hoursSyncError
      ? `<div class="info-banner" style="margin-bottom:12px;border-color:rgba(220,38,38,.4);background:rgba(220,38,38,.08);color:var(--danger,#b91c1c);">
           <strong>Falha na sincronização de horas (Firestore):</strong> <code>${escapeHtml(state.hoursSyncError)}</code>
         </div>`
      : '';

  return `
    <section class="card hours-compare-card" id="hours-log-card">
      <div class="card-header" style="margin-bottom:14px;">
        <div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <h3 class="card-title" style="margin:0;">Horas Executadas vs. Estimadas &amp; Meta Semanal</h3>
            ${hoursSyncBadgeHtml}
          </div>
          <p class="card-caption" style="margin-top:4px;">Controle diário sincronizado na sua conta (<code>student_schedules</code>) com espelho local offline.</p>
        </div>
        <div class="hours-card-actions">
          ${
            summary.pendingCount > 0 || hSync === 'error'
              ? `<button type="button" class="btn btn-warning btn-sm" id="btn-sync-hours-pending">${hSync === 'error' ? '↻ Tentar salvar no Firestore' : `Sincronizar horas (${summary.pendingCount})`}</button>`
              : ''
          }
          <button type="button" class="btn btn-secondary btn-sm" id="btn-open-pomodoro-card">⏱ Pomodoro</button>
          <button type="button" class="btn btn-primary btn-sm" id="btn-open-hours-card">+ Lançar Horas</button>
        </div>
      </div>
      ${hoursSyncErrorHtml}

      <div class="hours-compare-grid">
        <div class="hours-compare-box">
          <div class="hours-compare-top">
            <span class="hours-compare-label">Total Executado vs. Estimado</span>
            <span class="badge badge-info">${fmtDec(summary.pctEstimated)}% concluído</span>
          </div>
          <div class="hours-compare-value mono">
            <strong>${fmtDec(summary.totalHours)}h</strong>
            <span>/ ${fmtDec(summary.estimatedHours, 0)}h estimadas</span>
          </div>
          <div class="goal-bar-track" style="height:9px;" title="${fmtDec(summary.pctEstimated)}% das horas estimadas">
            <div class="goal-bar-fill" style="width:${totalBarPct.toFixed(1)}%"></div>
          </div>
          <div class="hours-compare-foot">
            <span>Disponível no plano: <strong>${fmtDec(summary.availableHours, 0)}h</strong> (${fmtDec(summary.pctAvailable)}% usado)</span>
            <span>Hoje: <strong>${fmtDec(summary.todayHours)}h</strong></span>
          </div>
        </div>

        <div class="hours-compare-box">
          <div class="hours-compare-top">
            <span class="hours-compare-label">Semana Atual (${escapeHtml(summary.weekStartBR)} a ${escapeHtml(summary.weekEndBR)})</span>
            <span class="badge badge-${weekBalanceTone}">${escapeHtml(weekBalanceText)}</span>
          </div>
          <div class="hours-compare-value mono">
            <strong>${fmtDec(summary.weekHours)}h</strong>
            <span>/ ${fmtDec(summary.weeklyTargetHours)}h meta semanal</span>
          </div>
          <div class="goal-bar-track" style="height:9px;" title="${fmtDec(summary.weekPct)}% da meta semanal">
            <div class="goal-bar-fill ${summary.weekStatus === 'ahead' || summary.weekStatus === 'on_track' ? 'is-success-fill' : ''}" style="width:${weekBarPct.toFixed(1)}%"></div>
          </div>
          <div class="hours-compare-foot">
            <span>Progresso semanal: <strong>${fmtDec(summary.weekPct, 0)}%</strong></span>
            <span>Registros: <strong>${summary.entriesCount}</strong></span>
          </div>
        </div>
      </div>

      ${typePillsHtml}

      <div class="hours-log-section">
        <div class="hours-log-subhead">
          <h4>Últimos lançamentos diários</h4>
          <span class="field-hint">${summary.entriesCount} lançamento${summary.entriesCount === 1 ? '' : 's'} · ${fmtDec(summary.totalHours)}h totais</span>
        </div>
        ${logListHtml}
      </div>
    </section>
  `;
}

function bindHoursLogEvents(container, actions) {
  container.querySelector('#btn-open-pomodoro-card')?.addEventListener('click', () => {
    actions.openPomodoroModal();
  });
  container.querySelector('#btn-open-hours-card')?.addEventListener('click', () => {
    actions.openHoursModal({});
  });
  container.querySelector('#btn-open-hours-empty')?.addEventListener('click', () => {
    actions.openHoursModal({});
  });
  container.querySelector('#btn-sync-hours-pending')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Sincronizando…';
    try {
      await actions.syncPendingHours();
    } finally {
      btn.disabled = false;
    }
  });
  container.querySelectorAll('[data-delete-hours-log]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.deleteHoursLog;
      if (!id) return;
      btn.disabled = true;
      try {
        await actions.deleteHoursEntry(id);
      } finally {
        btn.disabled = false;
      }
    });
  });
}
