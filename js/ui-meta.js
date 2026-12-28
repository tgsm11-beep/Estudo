import { formatInt } from './charts.js';
import { GOAL_WEEK_PRESETS } from './goal.js';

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

export function renderMetaView(container, state, actions) {
  const goalData = state.goal;
  if (!goalData) {
    container.innerHTML = `<div class="empty-state"><h3>Meta ainda não calculada</h3><p>Carregue os dados da planilha para visualizar seu ritmo de estudos.</p></div>`;
    return;
  }

  const { goal, edital, timeline, counts, pace, feasibility, bySubject, weeklySchedule } = goalData;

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
      return `
        <tr>
          <td>
            <div style="display:flex;align-items:center;gap:8px;">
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
                    .map(
                      (b) => `
                        <div class="goal-block-row">
                          <div class="goal-block-info">
                            <span class="sigla-tag">${escapeHtml(b.sigla)}</span>
                            <span class="badge badge-neutral">Bloco ${escapeHtml(b.bloco)}</span>
                            <span class="goal-block-title">${escapeHtml(b.filtro)}</span>
                          </div>
                          <button type="button" class="btn btn-secondary btn-xs" data-launch-c1="${b.rowNumber}">
                            Lançar C1
                          </button>
                        </div>
                      `
                    )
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
                    <span class="mono"><strong>${w.blocks.length}</strong> bloco${w.blocks.length === 1 ? '' : 's'}</span>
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
      : `<div class="empty-state"><h3>Todos os blocos já foram iniciados</h3><p>Excelente! Foque agora nos ciclos de revisão e nos filtros com dúvidas.</p></div>`;

  container.innerHTML = `
    <div class="section-header">
      <div>
        <h2>Meta &amp; Ritmo de Estudo</h2>
        <p class="section-subtitle">${timelineSubtitle}</p>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
        <div class="chip-row" style="margin:0;">${presetChipsHtml}</div>
        <button class="btn btn-primary btn-sm" type="button" id="btn-open-goal-modal">
          Ajustar meta
        </button>
      </div>
    </div>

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
        <span class="kpi-label">Blocos Restantes (C1)</span>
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

    <section class="card goal-progress-card">
      <div class="card-header" style="margin-bottom:10px;">
        <div>
          <h3 class="card-title">Avanço do Edital &amp; Ritmo da Meta</h3>
          <p class="card-caption">${escapeHtml(feasibility.detail)}</p>
        </div>
        <span class="badge badge-${paceDeltaTone}">${escapeHtml(paceDeltaLabel)}</span>
      </div>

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
          <span>Blocos desde ${timeline.startDateBR}: <strong>${counts.doneSinceStart}</strong> (esp.: ${fmtDec(counts.expectedDone)})</span>
          <span>Carga: <strong>${goal.daysPerWeek}d/sem × ${fmtDec(goal.hoursPerDay)}h = ${fmtDec(pace.hoursPerWeekBudget)}h/sem</strong> (${fmtDec(goal.minutesPerQuestion)} min/q)</span>
        </div>
      </div>

      <div class="goal-breakdown-row">
        <div class="goal-breakdown-pill">
          <span>Novos blocos (C1)</span>
          <strong>~${formatInt(counts.remainingQuestionsEst)} q · ${fmtDec(pace.hoursForNew)}h</strong>
          <small>Média de ${fmtDec(counts.avgQuestionsPerBlock)} q/bloco</small>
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

    <div class="grid-2" style="align-items:start;">
      <section class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Cobertura por Matéria</h3>
            <p class="card-caption">Tópicos iniciados e blocos pendentes no Ciclo 1 (exclui células SEM FILTRO)</p>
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
            <p class="card-caption">Intercalação automática dos ${counts.remainingBlocks} blocos restantes · clique numa semana para expandir e lançar o C1</p>
          </div>
        </div>
        <div class="goal-schedule-list">
          ${scheduleHtml}
        </div>
      </section>
    </div>
  `;

  container.querySelector('#btn-open-goal-modal')?.addEventListener('click', () => {
    actions.openGoalModal();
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
}
