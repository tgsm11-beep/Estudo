import {
  formatInt,
  formatPct,
  pctTone,
  renderCompositionDonut,
  renderCycleEvolutionChart,
  renderSubjectBars
} from './charts.js';
import { formatMinutesHM } from './parser.js';
import { computePdfCheckProgress, findPdfCheckRecord } from './pdf-checklist.js';
import { resolveSubjectMeta } from './priority.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderCurrentWeekQuickCard(state, isEnxuto) {
  const schedule = state.goal?.weeklySchedule || [];
  if (schedule.length === 0) return '';
  const currentWeek = schedule.find((w) => w.isCurrent) || schedule[0];
  if (!currentWeek || !Array.isArray(currentWeek.blocks) || currentWeek.blocks.length === 0) return '';

  const pdfMap = state.pdfChecklist || {};
  const structureMode = state.goal?.goal?.structureMode || (isEnxuto ? 'enxuto' : 'completo');
  const rawItemsByRow = new Map((state.analytics?.rawEnrichedItems || []).map((it) => [it.rowNumber, it]));
  const visibleBlocks = currentWeek.blocks.slice(0, 5);
  const sortMode = state.sortMode === 'weighted' ? 'weighted' : 'edital';

  const rowsHtml = visibleBlocks
    .map((b) => {
      const matched = rawItemsByRow.get(b.rowNumber);
      const nextCycle = matched?.nextCycleNum || 1;
      const pdfRec = findPdfCheckRecord(pdfMap, {
        sigla: b.sigla,
        filtro: b.filtro,
        bloco: b.bloco,
        structureMode
      });
      const pdfProg = computePdfCheckProgress(pdfRec);
      const prioCode = b.priorityCode || 'P2';
      const originPill =
        b.origin === 'novo'
          ? '<span class="origin-pill is-novo">NOVO</span>'
          : b.isCommonReview
            ? '<span class="origin-pill is-review">REV</span>'
            : '';
      return `
        <div class="quick-week-row">
          <div class="quick-week-info">
            <span class="prio-pill is-${prioCode.toLowerCase()}" title="Prioridade de incidência ${prioCode}">${prioCode}</span>
            ${originPill}
            <span class="sigla-tag">${escapeHtml(b.sigla)}</span>
            ${isEnxuto ? '' : `<span class="badge badge-neutral">Bloco ${escapeHtml(b.bloco)}</span>`}
            <span class="quick-week-topic">${escapeHtml(b.filtro)}</span>
          </div>
          <div class="quick-week-actions">
            <button type="button" class="btn btn-ghost btn-xs pdf-pill-btn is-${pdfProg.tone}"
              data-dash-pdf-sigla="${escapeHtml(b.sigla)}"
              data-dash-pdf-materia="${escapeHtml(b.materia || matched?.materia || b.sigla)}"
              data-dash-pdf-filtro="${escapeHtml(b.filtro)}"
              data-dash-pdf-bloco="${escapeHtml(isEnxuto ? 'Único' : b.bloco)}"
              title="Conferência de PDF (${pdfProg.checksDone}/3 concluídos)">
              📄 ${escapeHtml(pdfProg.badgeLabel)}
            </button>
            <button type="button" class="btn btn-ghost btn-xs"
              data-dash-hours-materia="${escapeHtml(b.materia || matched?.materia || b.sigla)}"
              data-dash-hours-filtro="${escapeHtml(b.filtro)}"
              title="Lançar horas já pré-preenchido">
              + Horas
            </button>
            <button type="button" class="btn btn-primary btn-xs"
              data-dash-cycle-row="${b.rowNumber}"
              data-dash-cycle-num="${nextCycle}"
              title="Lançar questões já pré-preenchido (Ciclo ${nextCycle})">
              + C${nextCycle}
            </button>
          </div>
        </div>
      `;
    })
    .join('');

  return `
    <section class="card quick-week-card">
      <div class="card-header">
        <div>
          <h3 class="card-title">Foco da ${escapeHtml(currentWeek.label)} (${escapeHtml(currentWeek.dateRange)}) ${state.goal?.newStudyFocusSummary?.active ? '<span class="origin-pill is-novo">ESTUDO NOVO</span>' : ''}</h3>
          <p class="card-caption">Lançamento rápido já pré-preenchido · ${sortMode === 'weighted' ? 'Ordenado por maior incidência (P1→P3)' : 'Ordem do edital'} (${currentWeek.blocks.length} ${isEnxuto ? 'tópico' : 'bloco'}${currentWeek.blocks.length === 1 ? '' : 's'} · ~${String(currentWeek.estimatedHours.toFixed(1)).replace('.', ',')}h)</p>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
          <div class="sort-toggle-group" role="group" aria-label="Ordenação por incidência">
            <button type="button" class="sort-toggle-btn ${sortMode === 'weighted' ? 'is-active' : ''}" data-set-sort-mode="weighted">Maior incidência</button>
            <button type="button" class="sort-toggle-btn ${sortMode === 'edital' ? 'is-active' : ''}" data-set-sort-mode="edital">Ordem do edital</button>
          </div>
          <button class="btn btn-ghost btn-xs" type="button" data-open-ai-schedule>✨ IA Cronograma</button>
          <button class="btn btn-secondary btn-xs" type="button" data-go-tab="meta">Ver semana completa →</button>
        </div>
      </div>
      <div class="quick-week-list">${rowsHtml}</div>
    </section>
  `;
}

export function renderDashboard(container, state, actions) {
  const { analytics } = state;
  const { kpis, activeCycles, subjectsSummary, blockTotals, review, planSummary } = analytics;
  const isEnxuto = (analytics.structureMode || state.goal?.goal?.structureMode) === 'enxuto';
  const aprTone = pctTone(kpis.aproveitamentoGeral);

  const cycleCardsHtml = activeCycles
    .map((c) => {
      const deltaBadge =
        c.avgDeltaFromPrev !== null
          ? `<span class="badge ${c.avgDeltaFromPrev >= 0 ? 'badge-success' : 'badge-danger'}">
               ${c.avgDeltaFromPrev >= 0 ? '+' : ''}${c.avgDeltaFromPrev.toFixed(1).replace('.', ',')} p.p.
             </span>`
          : `<span class="badge badge-neutral">Base</span>`;

      return `
        <div class="cycle-mini-card">
          <div class="cycle-mini-head">
            <span>Ciclo ${c.cycleNum}</span>
            ${deltaBadge}
          </div>
          <div class="cycle-mini-pct">${formatPct(c.aproveitamento)}</div>
          <div class="cycle-mini-meta">
            ${formatInt(c.total)} questões · ${c.entries} ${isEnxuto ? 'lanç.' : `bloco${c.entries === 1 ? '' : 's'}`}
            ${c.pairedCount > 0 ? `· ${c.pairedCount} revisados` : ''}
          </div>
        </div>
      `;
    })
    .join('');

  const blockSectionHtml = isEnxuto
    ? (() => {
        const total = Math.max(1, kpis.totalQuestoes);
        const safeW = kpis.totalQuestoes > 0 ? (kpis.acertosSeguros / total) * 100 : 0;
        const doubtW = kpis.totalQuestoes > 0 ? (kpis.acertosDuvida / total) * 100 : 0;
        const errW = kpis.totalQuestoes > 0 ? (kpis.erros / total) * 100 : 0;
        return `
          <div class="block-summary-card block-summary-enxuto">
            <div class="block-card-head">
              <h3>Bloco Único Consolidado (Modo Enxuto)</h3>
              <span class="badge badge-${aprTone}">${kpis.filtrosIniciados}/${kpis.filtrosTotal} tópicos iniciados</span>
            </div>
            <div class="block-card-pct">${formatPct(kpis.aproveitamentoGeral)}</div>
            <div class="stacked-bar-track">
              ${
                kpis.totalQuestoes > 0
                  ? `
                <div class="stacked-seg-safe" style="width:${safeW.toFixed(2)}%"></div>
                <div class="stacked-seg-doubt" style="width:${doubtW.toFixed(2)}%"></div>
                <div class="stacked-seg-err" style="width:${errW.toFixed(2)}%"></div>
              `
                  : ''
              }
              <div class="bar-target-line"></div>
            </div>
            <div class="block-card-stats">
              <div><span>Total</span><strong>${formatInt(kpis.totalQuestoes)}</strong></div>
              <div><span>Seguros</span><strong>${formatInt(kpis.acertosSeguros)}</strong></div>
              <div><span>Com dúvida</span><strong>${formatInt(kpis.acertosDuvida)}</strong></div>
              <div><span>Erros</span><strong>${formatInt(kpis.erros)}</strong></div>
            </div>
          </div>
        `;
      })()
    : `<div class="grid-3">${['A', 'B', 'C']
        .map((bk) => {
          const b = blockTotals[bk];
          const tone = pctTone(b.aproveitamento);
          const total = Math.max(1, b.total);
          const safeW = b.total > 0 ? (b.seguros / total) * 100 : 0;
          const doubtW = b.total > 0 ? (b.duvidas / total) * 100 : 0;
          const errW = b.total > 0 ? (b.erros / total) * 100 : 0;

          return `
            <div class="block-summary-card">
              <div class="block-card-head">
                <h3>Bloco ${bk}</h3>
                <span class="badge badge-${tone}">${b.filledBlocks}/${b.totalBlocks} blocos</span>
              </div>
              <div class="block-card-pct">${formatPct(b.aproveitamento)}</div>
              <div class="stacked-bar-track">
                ${
                  b.total > 0
                    ? `
                  <div class="stacked-seg-safe" style="width:${safeW.toFixed(2)}%"></div>
                  <div class="stacked-seg-doubt" style="width:${doubtW.toFixed(2)}%"></div>
                  <div class="stacked-seg-err" style="width:${errW.toFixed(2)}%"></div>
                `
                    : ''
                }
                <div class="bar-target-line"></div>
              </div>
              <div class="block-card-stats">
                <div><span>Total</span><strong>${formatInt(b.total)}</strong></div>
                <div><span>Com dúvida</span><strong>${formatInt(b.duvidas)}</strong></div>
                <div><span>Erros</span><strong>${formatInt(b.erros)}</strong></div>
              </div>
            </div>
          `;
        })
        .join('')}</div>`;

  const topAlerts = review.queue.slice(0, 4);
  const alertsHtml =
    topAlerts.length > 0
      ? topAlerts
          .map((item) => {
            const c = item.latestCycle;
            const tone = pctTone(c?.aproveitamento);
            return `
              <div class="review-card" style="padding:12px 14px; grid-template-columns: 44px 1fr auto;">
                <div class="priority-score ${item.reviewScore >= 55 ? 'is-high' : 'is-medium'}" style="width:42px;height:42px;">
                  <span>${item.reviewScore}</span>
                  <small>prio</small>
                </div>
                <div class="review-main">
                  <div class="review-meta-top">
                    <span class="sigla-tag">${escapeHtml(item.sigla)}</span>
                    ${isEnxuto ? '' : `<span class="badge badge-neutral">Bloco ${escapeHtml(item.bloco)}</span>`}
                    <span class="badge badge-${tone}">C${c.cycleNum}: ${formatPct(c.aproveitamento)}</span>
                  </div>
                  <h3>${escapeHtml(item.filtro)}</h3>
                  <div class="review-reasons">
                    ${item.reviewReasons.slice(0, 2).map((r) => `<span class="badge badge-warning">${escapeHtml(r)}</span>`).join('')}
                  </div>
                </div>
                <button class="btn btn-secondary btn-xs" type="button" data-quick-review-row="${item.rowNumber}" data-quick-review-cycle="${item.nextCycleNum}">
                  + C${item.nextCycleNum}
                </button>
              </div>
            `;
          })
          .join('')
      : `<div class="empty-state"><h3>Nenhum alerta crítico</h3><p>Todos os filtros avaliados estão com desempenho excelente.</p></div>`;

  container.innerHTML = `
    <div class="section-header">
      <div>
        <h2>Visão Geral de Desempenho</h2>
        <p class="section-subtitle">
          ${state.studentName ? `${window.ESTUDO_CONFIG?.id === 'trt-rs' ? 'Mentorando' : 'Estudante'}: <strong>${escapeHtml(state.studentName)}</strong> · ` : ''}
          ${formatInt(kpis.lancamentosTotal)} lançamentos distribuídos em ${activeCycles.length} ciclo${activeCycles.length === 1 ? '' : 's'} ativo${activeCycles.length === 1 ? '' : 's'}
        </p>
      </div>
      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        <button class="btn btn-secondary btn-sm" type="button" data-open-compare-editais>
          ⇄ Comparar Editais
        </button>
        <button class="btn btn-secondary btn-sm" type="button" data-open-ai-schedule>
          ✨ IA Cronograma
        </button>
        <button class="btn btn-primary btn-sm" type="button" data-open-pdf-report>
          Exportar PDF (Mentoria)
        </button>
        <button class="btn btn-secondary btn-sm" type="button" data-go-tab="revisao">
          Ver fila de revisão (${review.queue.length})
        </button>
        <button class="btn btn-secondary btn-sm" type="button" data-go-tab="plano">
          Plano: ${planSummary.sessionsDone} sessões · ${formatMinutesHM(planSummary.totalMinutes)}
        </button>
      </div>
    </div>

    <div class="kpi-grid">
      <article class="kpi-card">
        <span class="kpi-label">Questões Resolvidas</span>
        <div class="kpi-value">${formatInt(kpis.totalQuestoes)}</div>
        <div class="kpi-meta">
          <span>${formatInt(kpis.acertosTotal)} acertos</span>
          <span>·</span>
          <span>${formatInt(kpis.erros)} erros</span>
        </div>
      </article>

      <article class="kpi-card">
        <span class="kpi-label">Aproveitamento Geral</span>
        <div class="kpi-value is-${aprTone}">${formatPct(kpis.aproveitamentoGeral)}</div>
        <div class="kpi-meta">
          <span class="badge badge-${aprTone}">${kpis.aproveitamentoGeral >= 90 ? 'Acima da meta (90%)' : 'Meta de referência: 90%'}</span>
        </div>
      </article>

      <article class="kpi-card">
        <span class="kpi-label">Taxa de Segurança</span>
        <div class="kpi-value">${formatPct(kpis.taxaConfianca)}</div>
        <div class="kpi-meta">
          <span>${formatInt(kpis.acertosSeguros)} seguros</span>
          <span>·</span>
          <span class="badge badge-warning">${formatInt(kpis.acertosDuvida)} c/ dúvida</span>
        </div>
      </article>

      <article class="kpi-card">
        <span class="kpi-label">Cobertura do Edital</span>
        <div class="kpi-value">${kpis.filtrosIniciados}<span style="font-size:1.1rem;color:var(--ink-muted)">/${kpis.filtrosTotal}</span></div>
        <div class="kpi-meta">
          <span>${
            isEnxuto
              ? `${kpis.filtrosIniciados} de ${kpis.filtrosTotal} tópicos (bloco único)`
              : `${kpis.blocosPreenchidos} de ${kpis.blocosTotal} blocos iniciados`
          }</span>
        </div>
      </article>
    </div>

    ${
      state.goal
        ? `
      <section class="goal-strip-card">
        <div class="goal-strip-main">
          <span class="badge badge-${state.goal.feasibility.tone}">${escapeHtml(state.goal.feasibility.label)}</span>
          <div class="goal-strip-text">
            <strong>Meta de ${state.goal.goal.targetWeeks} semanas</strong>
            <span>
              · ${state.goal.goal.structureMode === 'enxuto' ? 'Enxuto (1 bl/tóp)' : 'Padrão (A/B/C)'} · ${state.goal.goal.blockMinutes} min/bl
              · Fim em ${state.goal.timeline.endDateBR}
              · <strong>${state.goal.edital.topicosEstudados}/${state.goal.edital.totalTopicosEdital}</strong> tópicos (${state.goal.edital.pctConcluido.toFixed(1).replace('.', ',')}% · <strong>${state.goal.edital.topicosPorSemana.toFixed(1).replace('.', ',')}</strong> tóp/sem)
              · <strong>${state.goal.counts.remainingBlocks}</strong> ${isEnxuto ? 'tóp. rest.' : 'blocos rest.'} (${state.goal.pace.blocksPerWeek.toFixed(1).replace('.', ',')}/sem)
            </span>
          </div>
        </div>
        <div class="goal-strip-actions">
          <button class="btn btn-ghost btn-xs" type="button" data-open-goal-modal>Ajustar</button>
          <button class="btn btn-secondary btn-xs" type="button" data-go-tab="meta">Ver Meta &amp; Ritmo →</button>
        </div>
      </section>
    `
        : ''
    }

    ${renderCurrentWeekQuickCard(state, isEnxuto)}

    <div class="grid-2">
      <section class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Evolução entre Ciclos</h3>
            <p class="card-caption">Aproveitamento (%) e volume de questões por ciclo, com ganho médio em filtros refeitos</p>
          </div>
          <span class="badge badge-info">Meta 90%</span>
        </div>
        ${renderCycleEvolutionChart(activeCycles)}
        <div class="cycle-strip">${cycleCardsHtml}</div>
      </section>

      <section class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Composição das Respostas</h3>
            <p class="card-caption">Proporção entre domínio seguro, acertos com dúvida e erros</p>
          </div>
        </div>
        ${renderCompositionDonut(kpis)}
      </section>
    </div>

    ${blockSectionHtml}

    <div class="grid-2">
      <section class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Desempenho por Matéria</h3>
            <p class="card-caption">Clique em qualquer disciplina para abrir seus filtros · ${state.sortMode === 'weighted' ? 'Regra: P1/P2/P3 (peso 5/3/1) → menor cobertura/erros → ordem do edital' : 'Ordenado por aproveitamento / edital'}</p>
          </div>
          <div class="sort-toggle-group" role="group" aria-label="Ordenação de matérias">
            <button type="button" class="sort-toggle-btn ${state.sortMode === 'weighted' ? 'is-active' : ''}" data-set-sort-mode="weighted">Incidência</button>
            <button type="button" class="sort-toggle-btn ${state.sortMode !== 'weighted' ? 'is-active' : ''}" data-set-sort-mode="edital">Edital</button>
          </div>
        </div>
        ${renderSubjectBars(subjectsSummary, {
          sortMode: state.sortMode,
          resolvePriority: (s) => resolveSubjectMeta(state.priorityMeta || {}, s.materia, s.sigla)
        })}
      </section>

      <section class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Prioridades de Revisão</h3>
            <p class="card-caption">Tópicos que combinam menor aproveitamento, dúvidas ou tempo sem revisão</p>
          </div>
          <button class="btn btn-ghost btn-xs" type="button" data-go-tab="revisao">Ver tudo →</button>
        </div>
        <div class="review-list">${alertsHtml}</div>
      </section>
    </div>
  `;

  container.querySelectorAll('[data-jump-subject]').forEach((el) => {
    const go = () => actions.jumpToSubject(el.dataset.jumpSubject);
    el.addEventListener('click', go);
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        go();
      }
    });
  });

  container.querySelectorAll('[data-go-tab]').forEach((el) => {
    el.addEventListener('click', () => actions.switchTab(el.dataset.goTab));
  });

  container.querySelectorAll('[data-open-goal-modal]').forEach((el) => {
    el.addEventListener('click', () => actions.openGoalModal());
  });

  container.querySelectorAll('[data-open-pdf-report]').forEach((el) => {
    el.addEventListener('click', () => actions.openPdfReportModal());
  });

  container.querySelectorAll('[data-open-ai-schedule]').forEach((el) => {
    el.addEventListener('click', () => actions.openAiScheduleModal());
  });

  container.querySelectorAll('[data-open-compare-editais]').forEach((el) => {
    el.addEventListener('click', () => actions.openCompareEditaisModal());
  });

  container.querySelectorAll('[data-set-sort-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      actions.setSortMode(btn.dataset.setSortMode);
    });
  });

  container.querySelectorAll('[data-dash-cycle-row]').forEach((btn) => {
    btn.addEventListener('click', () => {
      actions.openCycleModal({
        rowNumber: Number(btn.dataset.dashCycleRow),
        cycleNum: Number(btn.dataset.dashCycleNum) || 1
      });
    });
  });

  container.querySelectorAll('[data-dash-hours-materia]').forEach((btn) => {
    btn.addEventListener('click', () => {
      actions.openHoursModal({
        materia: btn.dataset.dashHoursMateria,
        conteudo: btn.dataset.dashHoursFiltro,
        tipo: 'Teoria/PDF'
      });
    });
  });

  container.querySelectorAll('[data-dash-pdf-filtro]').forEach((btn) => {
    btn.addEventListener('click', () => {
      actions.openPdfCheckModal({
        sigla: btn.dataset.dashPdfSigla,
        materia: btn.dataset.dashPdfMateria,
        filtro: btn.dataset.dashPdfFiltro,
        bloco: btn.dataset.dashPdfBloco
      });
    });
  });

  container.querySelectorAll('[data-quick-review-row]').forEach((btn) => {
    btn.addEventListener('click', () => {
      actions.openCycleModal({
        rowNumber: Number(btn.dataset.quickReviewRow),
        cycleNum: Number(btn.dataset.quickReviewCycle)
      });
    });
  });
}
