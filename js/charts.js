/**
 * Gráficos SVG puros, leves e responsivos (zero dependências externas).
 */

export function formatPct(val) {
  if (val === null || val === undefined || Number.isNaN(val)) return '—';
  return `${val.toFixed(1).replace('.', ',')}%`;
}

export function formatInt(val) {
  return Number(val || 0).toLocaleString('pt-BR');
}

export function pctTone(val) {
  if (val === null || val === undefined) return 'neutral';
  if (val >= 90) return 'success';
  if (val >= 80) return 'warning';
  return 'danger';
}

/**
 * Gráfico Donut SVG: composição de Acertos Seguros, Com Dúvida e Erros.
 */
export function renderCompositionDonut(kpis) {
  const total = Math.max(1, kpis.totalQuestoes);
  const safePct = (kpis.acertosSeguros / total) * 100;
  const doubtPct = (kpis.acertosDuvida / total) * 100;
  const errPct = (kpis.erros / total) * 100;

  const r = 68;
  const cx = 92;
  const cy = 92;
  const circ = 2 * Math.PI * r;

  const safeLen = (safePct / 100) * circ;
  const doubtLen = (doubtPct / 100) * circ;
  const errLen = (errPct / 100) * circ;

  return `
    <div class="donut-layout">
      <svg viewBox="0 0 184 184" width="184" height="184" role="img" aria-label="Composição de acertos e erros">
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--chart-track)" stroke-width="18"></circle>
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--chart-safe)" stroke-width="18"
          stroke-dasharray="${safeLen} ${circ}" stroke-dashoffset="0"
          transform="rotate(-90 ${cx} ${cy})"></circle>
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--chart-doubt)" stroke-width="18"
          stroke-dasharray="${doubtLen} ${circ}" stroke-dashoffset="${-safeLen}"
          transform="rotate(-90 ${cx} ${cy})"></circle>
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--chart-error)" stroke-width="18"
          stroke-dasharray="${errLen} ${circ}" stroke-dashoffset="${-(safeLen + doubtLen)}"
          transform="rotate(-90 ${cx} ${cy})"></circle>
        <text x="${cx}" y="${cy - 4}" text-anchor="middle" fill="var(--ink)" font-family="var(--font-serif)" font-size="25" font-weight="700">
          ${formatPct(kpis.aproveitamentoGeral)}
        </text>
        <text x="${cx}" y="${cy + 16}" text-anchor="middle" fill="var(--ink-muted)" font-family="var(--font-sans)" font-size="11" font-weight="600">
          APROVEITAMENTO
        </text>
      </svg>

      <div class="legend-list">
        <div class="legend-item">
          <div class="legend-left">
            <span class="legend-swatch" style="background: var(--chart-safe)"></span>
            <span>Acertos seguros</span>
          </div>
          <div class="legend-right">
            <strong>${formatInt(kpis.acertosSeguros)}</strong>
            <span>${formatPct(safePct)} do total</span>
          </div>
        </div>

        <div class="legend-item">
          <div class="legend-left">
            <span class="legend-swatch" style="background: var(--chart-doubt)"></span>
            <span>Acertos com dúvida</span>
          </div>
          <div class="legend-right">
            <strong>${formatInt(kpis.acertosDuvida)}</strong>
            <span>${formatPct(doubtPct)} do total</span>
          </div>
        </div>

        <div class="legend-item">
          <div class="legend-left">
            <span class="legend-swatch" style="background: var(--chart-error)"></span>
            <span>Erros</span>
          </div>
          <div class="legend-right">
            <strong>${formatInt(kpis.erros)}</strong>
            <span>${formatPct(errPct)} do total</span>
          </div>
        </div>
      </div>
    </div>
  `;
}

/**
 * Gráfico combinado SVG: barras de volume de questões + curva de aproveitamento (%) por ciclo.
 */
export function renderCycleEvolutionChart(activeCycles) {
  if (!activeCycles || activeCycles.length === 0) {
    return `<div class="empty-state"><h3>Nenhum ciclo lançado ainda</h3><p>Clique em "Lançar Questões" para iniciar o Ciclo 1.</p></div>`;
  }

  const width = 560;
  const height = 232;
  const padL = 44;
  const padR = 24;
  const padT = 26;
  const padB = 46;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const maxQty = Math.max(10, ...activeCycles.map((c) => c.total));
  const minPct = Math.max(50, Math.floor((Math.min(...activeCycles.map((c) => c.aproveitamento ?? 100)) - 10) / 5) * 5);
  const maxPct = 100;

  const count = activeCycles.length;
  const stepX = plotW / Math.max(1, count);
  const barW = Math.min(54, Math.max(24, stepX * 0.4));

  const yPct = (pct) => {
    const clamped = Math.max(minPct, Math.min(maxPct, pct));
    return padT + plotH - ((clamped - minPct) / Math.max(1, maxPct - minPct)) * plotH;
  };

  // Linhas horizontais de referência (%)
  const gridTicks = [minPct, Math.round((minPct + 100) / 2), 90, 100]
    .filter((v, idx, arr) => v >= minPct && v <= 100 && arr.indexOf(v) === idx)
    .sort((a, b) => a - b);

  const gridLines = gridTicks
    .map((tick) => {
      const y = yPct(tick);
      const isGoal = tick === 90;
      return `
        <line x1="${padL}" y1="${y}" x2="${width - padR}" y2="${y}"
          stroke="${isGoal ? 'var(--brand)' : 'var(--border)'}"
          stroke-width="${isGoal ? '1.2' : '1'}"
          stroke-dasharray="${isGoal ? '4 4' : ''}" opacity="${isGoal ? '0.5' : '1'}"></line>
        <text x="${padL - 8}" y="${y + 4}" text-anchor="end" fill="var(--ink-muted)"
          font-family="var(--font-mono)" font-size="10">${tick}%</text>
      `;
    })
    .join('');

  const points = [];
  const barsAndLabels = activeCycles
    .map((c, idx) => {
      const cx = padL + stepX * idx + stepX / 2;
      const barH = Math.max(10, (c.total / maxQty) * (plotH * 0.72));
      const barY = padT + plotH - barH;
      const py = yPct(c.aproveitamento ?? minPct);
      points.push({ x: cx, y: py, c });

      return `
        <rect x="${cx - barW / 2}" y="${barY}" width="${barW}" height="${barH}" rx="6"
          fill="var(--brand-soft)" stroke="var(--brand)" stroke-opacity="0.22"></rect>
        <text x="${cx}" y="${padT + plotH + 17}" text-anchor="middle" fill="var(--ink-secondary)"
          font-family="var(--font-sans)" font-size="11.5" font-weight="600">Ciclo ${c.cycleNum}</text>
        <text x="${cx}" y="${padT + plotH + 31}" text-anchor="middle" fill="var(--ink-muted)"
          font-family="var(--font-mono)" font-size="9.5">${formatInt(c.total)} q.</text>
      `;
    })
    .join('');

  const pathD = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');

  const dots = points
    .map((p) => {
      return `
        <circle cx="${p.x}" cy="${p.y}" r="5.5" fill="var(--surface)" stroke="var(--brand)" stroke-width="2.6"></circle>
        <text x="${p.x}" y="${p.y - 11}" text-anchor="middle" fill="var(--ink)"
          font-family="var(--font-mono)" font-size="11" font-weight="700">${formatPct(p.c.aproveitamento)}</text>
      `;
    })
    .join('');

  return `
    <div class="chart-wrap">
      <svg class="chart-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Evolução de aproveitamento e questões por ciclo">
        ${gridLines}
        ${barsAndLabels}
        ${points.length > 1 ? `<path d="${pathD}" fill="none" stroke="var(--brand)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"></path>` : ''}
        ${dots}
      </svg>
    </div>
  `;
}

/**
 * Ranking horizontal empilhado por matéria (clicável para filtrar o Registro de Questões).
 * Suporta ordenação por incidência em prova (P1 -> P2 -> P3) ou ordem padrão/desempenho.
 */
export function renderSubjectBars(subjectsSummary, options = {}) {
  const sortMode = options?.sortMode === 'weighted' ? 'weighted' : 'edital';
  const resolvePrio = typeof options?.resolvePriority === 'function' ? options.resolvePriority : null;

  const enriched = [...subjectsSummary].map((s, idx) => {
    const prio = resolvePrio ? resolvePrio(s) : null;
    const covDen = Number(s.filtrosTotal) || Number(s.blocosTotal) || 0;
    const covNum = Number(s.filtrosIniciados) || Number(s.blocosPreenchidos) || 0;
    const coveragePct = covDen > 0 ? (covNum / covDen) * 100 : 100;
    const errorRate = s.total > 0 ? ((Number(s.erros) || 0) / s.total) * 100 : 0;
    return {
      ...s,
      _origIdx: idx,
      _prioCode: prio?.code || '',
      _prioWeight: prio?.weight || 3,
      _prioTone: prio?.tone || 'neutral',
      _coveragePct: coveragePct,
      _errorRate: errorRate
    };
  });

  const ordered = enriched.sort((a, b) => {
    if (sortMode === 'weighted') {
      if (b._prioWeight !== a._prioWeight) return b._prioWeight - a._prioWeight;
      if (Math.abs(a._coveragePct - b._coveragePct) > 0.05) return a._coveragePct - b._coveragePct;
      if (Math.abs(b._errorRate - a._errorRate) > 0.05) return b._errorRate - a._errorRate;
      return a._origIdx - b._origIdx;
    }
    if (a.total === 0 && b.total === 0) return a._origIdx - b._origIdx;
    if (a.total === 0) return 1;
    if (b.total === 0) return -1;
    return (b.aproveitamento ?? 0) - (a.aproveitamento ?? 0);
  });

  return `
    <div class="subject-bars">
      ${ordered
        .map((s) => {
          const total = s.total;
          const safeW = total > 0 ? (s.seguros / total) * 100 : 0;
          const doubtW = total > 0 ? (s.duvidas / total) * 100 : 0;
          const errW = total > 0 ? (s.erros / total) * 100 : 0;
          const tone = pctTone(s.aproveitamento);
          const prioBadge = s._prioCode
            ? `<span class="prio-pill is-${s._prioCode.toLowerCase()}" title="Prioridade de incidência: ${s._prioCode}">${s._prioCode}</span>`
            : '';

          return `
            <div class="subject-bar-row" data-jump-subject="${s.sigla}" role="button" tabindex="0"
                 title="Clique para filtrar ${s.materia} no Registro de Questões">
              <div class="subject-bar-label">
                ${prioBadge}
                <span class="sigla-tag">${s.sigla}</span>
                <span class="subject-bar-name">${s.materia}</span>
              </div>
              <div class="stacked-bar-track" aria-hidden="true">
                ${total > 0 ? `
                  <div class="stacked-seg-safe" style="width:${safeW.toFixed(2)}%"></div>
                  <div class="stacked-seg-doubt" style="width:${doubtW.toFixed(2)}%"></div>
                  <div class="stacked-seg-err" style="width:${errW.toFixed(2)}%"></div>
                ` : ''}
                <div class="bar-target-line" title="Meta 90%"></div>
              </div>
              <span class="subject-bar-qty">${total > 0 ? `${formatInt(total)} q.` : 'Sem reg.'}</span>
              <span class="subject-bar-pct ${tone !== 'neutral' ? `badge-${tone}` : ''}" style="background:transparent">
                ${formatPct(s.aproveitamento)}
              </span>
            </div>
          `;
        })
        .join('')}
    </div>
  `;
}
