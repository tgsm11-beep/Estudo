import { formatInt, formatPct, pctTone } from './charts.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderRevisao(container, state, actions) {
  const { review, kpis, structureMode } = state.analytics;
  const isEnxuto = (structureMode || state.goal?.goal?.structureMode) === 'enxuto';
  const subTab = state.reviewSubTab || 'priority';

  const tabs = [
    { key: 'priority', label: `Prioridade Geral (${review.queue.length})` },
    { key: 'low', label: `Abaixo de 90% (${review.lowAccuracy.length})` },
    { key: 'doubt', label: `Mais Dúvidas (${review.highDoubt.length})` },
    { key: 'overdue', label: `Tempo sem Revisar (${review.overdueReview.length})` },
    { key: 'unstarted', label: `Não Iniciados (${review.unstartedBlocks.length})` }
  ];

  let list = review.queue;
  if (subTab === 'low') list = review.lowAccuracy;
  else if (subTab === 'doubt') list = review.highDoubt;
  else if (subTab === 'overdue') list = review.overdueReview;
  else if (subTab === 'unstarted') list = review.unstartedBlocks;

  const listHtml =
    list.length > 0
      ? list
          .slice(0, 60)
          .map((item) => {
            const latest = item.latestCycle;
            const tone = pctTone(latest?.aproveitamento);
            const scoreClass =
              item.reviewScore >= 55 ? 'is-high' : item.reviewScore >= 30 ? 'is-medium' : 'is-low';

            if (!latest) {
              return `
                <article class="review-card">
                  <div class="priority-score is-low">
                    <span>C1</span>
                    <small>novo</small>
                  </div>
                  <div class="review-main">
                    <div class="review-meta-top">
                      <span class="sigla-tag">${escapeHtml(item.sigla)}</span>
                      <span class="badge badge-neutral">${escapeHtml(item.materia)}</span>
                      ${isEnxuto ? '<span class="badge badge-success">Bloco único</span>' : `<span class="badge badge-info">Bloco ${escapeHtml(item.bloco)}</span>`}
                    </div>
                    <h3>${escapeHtml(item.filtro)}</h3>
                    <div class="review-reasons">
                      <span class="badge badge-neutral">${isEnxuto ? 'Ainda sem lançamentos' : `Ainda sem lançamentos · Linha ${item.rowNumber}`}</span>
                    </div>
                  </div>
                  <div class="review-actions">
                    <button class="btn btn-primary btn-sm" type="button" data-review-row="${item.rowNumber}" data-review-cycle="1">
                      Iniciar Ciclo 1
                    </button>
                  </div>
                </article>
              `;
            }

            const reasons =
              item.reviewReasons.length > 0
                ? item.reviewReasons
                : [
                    `${latest.duvidas} c/ dúvida (${latest.doubtRate.toFixed(0)}%)`,
                    `${latest.erros} erro${latest.erros === 1 ? '' : 's'}`
                  ];

            const editLatestRow = latest.sourceRowNumber || item.rowNumber;

            return `
              <article class="review-card">
                <div class="priority-score ${scoreClass}">
                  <span>${item.reviewScore}</span>
                  <small>prio</small>
                </div>
                <div class="review-main">
                  <div class="review-meta-top">
                    <span class="sigla-tag">${escapeHtml(item.sigla)}</span>
                    ${isEnxuto ? '' : `<span class="badge badge-neutral">Bloco ${escapeHtml(item.bloco)}</span>`}
                    <span class="badge badge-${tone}">Último (C${latest.cycleNum}): ${formatPct(latest.aproveitamento)}</span>
                    ${latest.date ? `<span style="font-size:0.78rem;color:var(--ink-muted)">Data: ${escapeHtml(latest.date)}</span>` : ''}
                  </div>
                  <h3>${escapeHtml(item.filtro)}</h3>
                  <div class="review-reasons">
                    ${reasons.map((r) => `<span class="badge badge-warning">${escapeHtml(r)}</span>`).join('')}
                    <span class="badge badge-neutral">${formatInt(latest.seguros)} seg · ${formatInt(latest.duvidas)} dúv · ${formatInt(latest.erros)} err</span>
                  </div>
                </div>
                <div class="review-actions">
                  <button class="btn btn-primary btn-sm" type="button" data-review-row="${item.rowNumber}" data-review-cycle="${item.nextCycleNum}">
                    Registrar Ciclo ${item.nextCycleNum}
                  </button>
                  <button class="btn btn-ghost btn-xs" type="button" data-review-row="${editLatestRow}" data-review-cycle="${latest.cycleNum}">
                    Editar C${latest.cycleNum}
                  </button>
                </div>
              </article>
            `;
          })
          .join('')
      : `<div class="empty-state"><h3>Nenhum item nesta categoria</h3><p>Excelente trabalho — não há pendências neste recorte.</p></div>`;

  container.innerHTML = `
    <div class="section-header">
      <div>
        <h2>Revisão &amp; Pontos Fracos</h2>
        <p class="section-subtitle">
          Fila priorizada automaticamente combinando aproveitamento abaixo da meta, acertos com dúvida e intervalo desde a última resolução.
        </p>
      </div>
    </div>

    <div class="kpi-grid">
      <article class="kpi-card">
        <span class="kpi-label">Itens na Fila de Revisão</span>
        <div class="kpi-value is-warning">${review.queue.length}</div>
        <div class="kpi-meta"><span>${isEnxuto ? 'Tópicos' : 'Blocos'} com score de atenção ≥ 14</span></div>
      </article>
      <article class="kpi-card">
        <span class="kpi-label">Abaixo da Meta (90%)</span>
        <div class="kpi-value is-danger">${review.lowAccuracy.length}</div>
        <div class="kpi-meta"><span>No ciclo mais recente</span></div>
      </article>
      <article class="kpi-card">
        <span class="kpi-label">Acertos com Dúvida</span>
        <div class="kpi-value">${formatInt(kpis.acertosDuvida)}</div>
        <div class="kpi-meta"><span>${formatPct(kpis.taxaDuvida)} de todos os acertos</span></div>
      </article>
      <article class="kpi-card">
        <span class="kpi-label">Há +30 Dias sem Revisar</span>
        <div class="kpi-value">${review.overdueReview.length}</div>
        <div class="kpi-meta"><span>Candidatos à revisão espaçada</span></div>
      </article>
    </div>

    <div class="sub-tabs">
      ${tabs
        .map(
          (t) =>
            `<button type="button" class="chip ${subTab === t.key ? 'is-active' : ''}" data-review-subtab="${t.key}">${t.label}</button>`
        )
        .join('')}
    </div>

    <div class="review-list">${listHtml}</div>
  `;

  container.querySelectorAll('[data-review-subtab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      actions.setReviewSubTab(btn.dataset.reviewSubtab);
    });
  });

  container.querySelectorAll('[data-review-row]').forEach((btn) => {
    btn.addEventListener('click', () => {
      actions.openCycleModal({
        rowNumber: Number(btn.dataset.reviewRow),
        cycleNum: Number(btn.dataset.reviewCycle)
      });
    });
  });
}
