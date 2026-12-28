import { formatInt } from './charts.js';
import { formatMinutesHM } from './parser.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderPlano(container, state, actions) {
  const weeks = state.weeks || [];
  const { planSummary } = state.analytics;

  if (weeks.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <h3>Plano de Estudos ainda não configurado</h3>
        <p>Este perfil ainda não possui abas de Plano de Estudos. Você pode criar um cronograma do zero a partir do edital em PDF.</p>
        <div style="margin-top:14px;">
          <button type="button" class="btn btn-primary btn-sm" id="btn-open-wizard-plano-empty">+ Criar Cronograma do Zero</button>
        </div>
      </div>`;
    container.querySelector('#btn-open-wizard-plano-empty')?.addEventListener('click', () => {
      actions.openCreatePlanModal();
    });
    return;
  }

  // Seleciona semana atual ou a última semana com atividade registrada
  let selectedWeekNum = state.selectedWeekNum;
  if (!selectedWeekNum || !weeks.some((w) => w.weekNum === selectedWeekNum)) {
    const withActivity = weeks.filter((w) =>
      w.days.some((d) => d.sessions.some((s) => s.activity || s.checked))
    );
    selectedWeekNum =
      withActivity.length > 0
        ? withActivity[withActivity.length - 1].weekNum
        : weeks[0].weekNum;
    state.selectedWeekNum = selectedWeekNum;
  }

  const maxWeekNum = weeks.reduce((m, w) => Math.max(m, w.weekNum), 1);
  const activeWeek = weeks.find((w) => w.weekNum === selectedWeekNum) || weeks[0];
  const activePhase = activeWeek.phase;

  const phaseWeeks = weeks.filter((w) => w.phase === activePhase);

  // Estatísticas da semana selecionada
  let weekDone = 0;
  let weekMinutes = 0;
  let weekQuestions = 0;
  let weekPlanned = 0;

  for (const d of activeWeek.days) {
    for (const s of d.sessions) {
      if (s.activity || s.checked || s.questionsNum > 0 || s.timeMinutes > 0) weekPlanned++;
      if (s.checked) weekDone++;
      weekMinutes += s.timeMinutes;
      weekQuestions += s.questionsNum;
    }
  }

  const phases = [
    { phase: 1, label: 'Parte 1/3 · Semanas 01–10' },
    { phase: 2, label: 'Parte 2/3 · Semanas 11–20' },
    { phase: 3, label: `Parte 3/3 · Semanas 21–${Math.max(30, maxWeekNum)}` }
  ].filter((p) => weeks.some((w) => w.phase === p.phase));

  const weekPillsHtml = phaseWeeks
    .map((w) => {
      const hasAct = w.days.some((d) => d.sessions.some((s) => s.activity || s.checked));
      return `
        <button type="button"
          class="week-pill ${w.weekNum === activeWeek.weekNum ? 'is-active' : ''} ${hasAct ? 'has-activity' : ''}"
          data-select-week="${w.weekNum}">
          S${String(w.weekNum).padStart(2, '0')}
        </button>
      `;
    })
    .join('');

  const daysGridHtml = activeWeek.days
    .map((day) => {
      const dayMinutes = day.sessions.reduce((acc, s) => acc + s.timeMinutes, 0);
      const sessionsHtml = day.sessions
        .map((s) => {
          const isEmpty = !s.activity && !s.checked && !s.questions && !s.time;
          const statusTag = s.checked
            ? '<span class="badge badge-success">Cumprida</span>'
            : s.activity
              ? '<span class="badge badge-warning">Pendente</span>'
              : '';

          return `
            <div class="plan-session-card ${s.checked ? 'is-done' : ''} ${isEmpty ? 'is-empty' : ''}"
                 data-edit-session="${day.dayIndex}:${s.sessionNum}"
                 role="button" tabindex="0"
                 title="Clique para editar ou marcar como cumprida">
              <div class="plan-session-top">
                <span>Sessão ${s.sessionNum}${s.pending ? ' ●' : ''}</span>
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

  container.innerHTML = `
    <div class="section-header">
      <div>
        <h2>Plano de Estudos (${weeks.length} Semana${weeks.length === 1 ? '' : 's'})</h2>
        <p class="section-subtitle">
          Acompanhamento completo das abas do Plano de Estudos. Clique em qualquer sessão para atualizar atividade, tempo ou marcar check.
        </p>
      </div>
      <button type="button" class="btn btn-primary btn-sm" id="btn-open-wizard-plano">
        + Criar Cronograma do Zero
      </button>
    </div>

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
        <div class="kpi-meta"><span>Sessões concluídas na semana</span></div>
      </article>
      <article class="kpi-card">
        <span class="kpi-label">${escapeHtml(activeWeek.label)} · Carga</span>
        <div class="kpi-value">${formatMinutesHM(weekMinutes)}</div>
        <div class="kpi-meta"><span>${formatInt(weekQuestions)} questões/páginas nesta semana</span></div>
      </article>
    </div>

    <div class="week-selector-bar">
      <div class="phase-row">
        <div class="filter-chips">
          ${phases
            .map(
              (p) =>
                `<button type="button" class="chip ${p.phase === activePhase ? 'is-active' : ''}" data-select-phase="${p.phase}">${p.label}</button>`
            )
            .join('')}
        </div>
        <div style="display:flex; gap:6px;">
          <button class="btn btn-secondary btn-xs" type="button" id="btn-prev-week" ${activeWeek.weekNum <= 1 ? 'disabled' : ''}>← Anterior</button>
          <button class="btn btn-secondary btn-xs" type="button" id="btn-next-week" ${activeWeek.weekNum >= maxWeekNum ? 'disabled' : ''}>Próxima →</button>
        </div>
      </div>
      <div class="week-pills">${weekPillsHtml}</div>
    </div>

    <div class="plan-week-grid">${daysGridHtml}</div>
  `;

  container.querySelector('#btn-open-wizard-plano')?.addEventListener('click', () => {
    actions.openCreatePlanModal();
  });

  container.querySelectorAll('[data-select-phase]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ph = Number(btn.dataset.selectPhase);
      const firstOfPhase = weeks.find((w) => w.phase === ph);
      if (firstOfPhase) actions.selectWeek(firstOfPhase.weekNum);
    });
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
