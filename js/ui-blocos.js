import { formatInt, formatPct, pctTone } from './charts.js';
import { BLOCKS_LEGEND } from './goal.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function resolveProfileCourseLabel(cfg) {
  const rawTitle = String(cfg?.appTitle || '').trim();
  const stripped = rawTitle.replace(/^Painel de Estudo\s*[—–-]\s*/i, '').trim();
  if (cfg?.id === 'trt-rs') {
    return stripped ? `${stripped} (AJAJ + TJAA)` : 'TRT RS (AJAJ + TJAA)';
  }
  return stripped || cfg?.id || 'perfil ativo';
}

export function renderBlocos(container, state, actions) {
  const { analytics, controle } = state;
  const { subjectsSummary, blockTotals, kpis } = analytics;
  const isEnxuto = (analytics.structureMode || state.goal?.goal?.structureMode) === 'enxuto';
  const cfg = window.ESTUDO_CONFIG || {};
  const isTrtRs = cfg.id === 'trt-rs';
  const courseLabel = resolveProfileCourseLabel(cfg);

  const especificas = subjectsSummary.filter((s) => s.group === 'Específicas');
  const basicas = subjectsSummary.filter((s) => s.group === 'Básicas');
  const outras = subjectsSummary.filter((s) => s.group !== 'Específicas' && s.group !== 'Básicas');

  const rawLcNote = String(controle?.lcNote || '').trim();
  const shouldShowSheetNote =
    Boolean(rawLcNote) && (isTrtRs || !/\b(TRT\s*4?|AJAJ|TJAA|TST)\b/i.test(rawLcNote));

  const neutralLegendHtml = `
    <div class="footnote-box blocks-legend-footnote">
      <div style="margin-bottom:6px;">
        <strong>Legenda dos Blocos (${isEnxuto ? 'Modo Enxuto' : 'Padrão A, B e C'}):</strong>
      </div>
      <div class="blocks-legend-grid">
        ${BLOCKS_LEGEND.map(
          (item) => `
          <div class="blocks-legend-item">
            <span class="badge badge-${item.badgeTone}">${escapeHtml(item.label)}</span>
            <span>${escapeHtml(item.role)}</span>
          </div>
        `
        ).join('')}
      </div>
      ${
        shouldShowSheetNote
          ? `<div style="margin-top:10px;padding-top:8px;border-top:1px dashed var(--border);"><strong>Nota da Planilha:</strong> ${escapeHtml(rawLcNote)}</div>`
          : ''
      }
    </div>
  `;

  if (isEnxuto) {
    const renderEnxutoGroup = (title, list) => {
      if (!list || list.length === 0) return '';
      return `
        <tr class="matrix-group-row">
          <td colspan="8">${escapeHtml(title)}</td>
        </tr>
        ${list
          .map((s) => {
            const tone = pctTone(s.aproveitamento);
            const covPct = s.filtrosTotal > 0 ? Math.round((s.filtrosIniciados / s.filtrosTotal) * 100) : 0;
            return `
              <tr style="cursor:pointer" data-matrix-sigla="${escapeHtml(s.sigla)}" title="Clique para ver os tópicos de ${escapeHtml(s.materia)}">
                <td><span class="sigla-tag">${escapeHtml(s.sigla)}</span></td>
                <td style="font-weight:600; white-space:nowrap">${escapeHtml(s.materia)}</td>
                <td class="num-col mono">${s.filtrosIniciados}/${s.filtrosTotal} <span style="color:var(--ink-muted);font-size:0.76rem">(${covPct}%)</span></td>
                <td class="num-col">${formatInt(s.seguros)}</td>
                <td class="num-col">${formatInt(s.duvidas)}</td>
                <td class="num-col">${formatInt(s.erros)}</td>
                <td class="num-col"><strong>${formatInt(s.total)}</strong></td>
                <td class="num-col">
                  ${s.total > 0 ? `<span class="badge badge-${tone}">${formatPct(s.aproveitamento)}</span>` : '<span class="badge badge-neutral">—</span>'}
                </td>
              </tr>
            `;
          })
          .join('')}
      `;
    };

    const totalTone = pctTone(kpis.aproveitamentoGeral);
    const totalCov = kpis.filtrosTotal > 0 ? Math.round((kpis.filtrosIniciados / kpis.filtrosTotal) * 100) : 0;

    container.innerHTML = `
      <div class="section-header">
        <div>
          <h2>Controle Consolidado — Modo Enxuto</h2>
          <p class="section-subtitle">
            Consolidado em tempo real das matérias de <strong>${escapeHtml(courseLabel)}</strong> (1 bloco único por tópico, sem divisão A/B/C), preservando todo o histórico lançado.
          </p>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" id="btn-blocos-open-goal">Ajustar estrutura</button>
      </div>

      <div class="card" style="padding:0; overflow:hidden;">
        <div class="table-scroll">
          <table class="data-table matrix-table">
            <thead>
              <tr>
                <th>Sigla</th>
                <th>Matéria</th>
                <th class="num-col">Tópicos (Bloco Único)</th>
                <th class="num-col">Seg.</th>
                <th class="num-col">Dúv.</th>
                <th class="num-col">Err.</th>
                <th class="num-col">Total</th>
                <th class="num-col">Apr. (%)</th>
              </tr>
            </thead>
            <tbody>
              ${renderEnxutoGroup('Matérias Específicas', especificas)}
              ${renderEnxutoGroup('Matérias Básicas', basicas)}
              ${renderEnxutoGroup('Outras Matérias', outras)}
            </tbody>
            <tfoot>
              <tr style="background: var(--surface-subtle);">
                <td colspan="2"><strong>TOTAL GERAL CONSOLIDADO</strong></td>
                <td class="num-col mono"><strong>${kpis.filtrosIniciados}/${kpis.filtrosTotal}</strong> (${totalCov}%)</td>
                <td class="num-col"><strong>${formatInt(kpis.acertosSeguros)}</strong></td>
                <td class="num-col"><strong>${formatInt(kpis.acertosDuvida)}</strong></td>
                <td class="num-col"><strong>${formatInt(kpis.erros)}</strong></td>
                <td class="num-col"><strong>${formatInt(kpis.totalQuestoes)}</strong></td>
                <td class="num-col"><span class="badge badge-${totalTone}">${formatPct(kpis.aproveitamentoGeral)}</span></td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      ${neutralLegendHtml}
    `;

    container.querySelector('#btn-blocos-open-goal')?.addEventListener('click', () => actions.openGoalModal());
    container.querySelectorAll('[data-matrix-sigla]').forEach((tr) => {
      tr.addEventListener('click', () => actions.jumpToSubject(tr.dataset.matrixSigla));
    });
    return;
  }

  const renderCells = (b) => {
    if (b.semFiltro && b.total === 0) {
      return `<td class="sem-filtro-cell block-cell-start" colspan="5">SEM FILTRO</td>`;
    }
    const tone = pctTone(b.aproveitamento);
    return `
      <td class="num-col block-cell-start">${formatInt(b.seguros)}</td>
      <td class="num-col">${formatInt(b.duvidas)}</td>
      <td class="num-col">${formatInt(b.erros)}</td>
      <td class="num-col"><strong>${formatInt(b.total)}</strong></td>
      <td class="num-col">
        ${b.total > 0 ? `<span class="badge badge-${tone}">${formatPct(b.aproveitamento)}</span>` : '<span class="badge badge-neutral">—</span>'}
      </td>
    `;
  };

  const renderGroupRows = (title, list) => {
    if (!list || list.length === 0) return '';
    return `
      <tr class="matrix-group-row">
        <td colspan="17">${escapeHtml(title)}</td>
      </tr>
      ${list
        .map(
          (s) => `
        <tr style="cursor:pointer" data-matrix-sigla="${escapeHtml(s.sigla)}" title="Clique para ver os filtros de ${escapeHtml(s.materia)}">
          <td><span class="sigla-tag">${escapeHtml(s.sigla)}</span></td>
          <td style="font-weight:600; white-space:nowrap">${escapeHtml(s.materia)}</td>
          ${renderCells(s.blocks.A)}
          ${renderCells(s.blocks.B)}
          ${renderCells(s.blocks.C)}
        </tr>
      `
        )
        .join('')}
    `;
  };

  const renderTotalBlock = (bt) => {
    const tone = pctTone(bt.aproveitamento);
    return `
      <td class="num-col block-cell-start"><strong>${formatInt(bt.seguros)}</strong></td>
      <td class="num-col"><strong>${formatInt(bt.duvidas)}</strong></td>
      <td class="num-col"><strong>${formatInt(bt.erros)}</strong></td>
      <td class="num-col"><strong>${formatInt(bt.total)}</strong></td>
      <td class="num-col"><span class="badge badge-${tone}">${formatPct(bt.aproveitamento)}</span></td>
    `;
  };

  container.innerHTML = `
    <div class="section-header">
      <div>
        <h2>Controle por Bloco (A · B · C)</h2>
        <p class="section-subtitle">
          Consolidado em tempo real das matérias de <strong>${escapeHtml(courseLabel)}</strong>, refletindo imediatamente qualquer novo lançamento.
        </p>
      </div>
      <button type="button" class="btn btn-secondary btn-sm" id="btn-blocos-open-goal">Ajustar estrutura</button>
    </div>

    <div class="card" style="padding:0; overflow:hidden;">
      <div class="table-scroll">
        <table class="data-table matrix-table">
          <thead>
            <tr>
              <th rowspan="2">Sigla</th>
              <th rowspan="2">Matéria</th>
              <th class="block-group-head" colspan="5">Bloco A</th>
              <th class="block-group-head" colspan="5">Bloco B</th>
              <th class="block-group-head" colspan="5">Bloco C</th>
            </tr>
            <tr>
              <th class="num-col block-cell-start">Seg.</th>
              <th class="num-col">Dúv.</th>
              <th class="num-col">Err.</th>
              <th class="num-col">Total</th>
              <th class="num-col">%</th>
              <th class="num-col block-cell-start">Seg.</th>
              <th class="num-col">Dúv.</th>
              <th class="num-col">Err.</th>
              <th class="num-col">Total</th>
              <th class="num-col">%</th>
              <th class="num-col block-cell-start">Seg.</th>
              <th class="num-col">Dúv.</th>
              <th class="num-col">Err.</th>
              <th class="num-col">Total</th>
              <th class="num-col">%</th>
            </tr>
          </thead>
          <tbody>
            ${renderGroupRows('Matérias Específicas', especificas)}
            ${renderGroupRows('Matérias Básicas', basicas)}
            ${renderGroupRows('Outras Matérias', outras)}
          </tbody>
          <tfoot>
            <tr style="background: var(--surface-subtle);">
              <td colspan="2"><strong>TOTAL GERAL POR BLOCO</strong></td>
              ${renderTotalBlock(blockTotals.A)}
              ${renderTotalBlock(blockTotals.B)}
              ${renderTotalBlock(blockTotals.C)}
            </tr>
          </tfoot>
        </table>
      </div>
    </div>

    ${neutralLegendHtml}
  `;

  container.querySelector('#btn-blocos-open-goal')?.addEventListener('click', () => actions.openGoalModal());
  container.querySelectorAll('[data-matrix-sigla]').forEach((tr) => {
    tr.addEventListener('click', () => actions.jumpToSubject(tr.dataset.matrixSigla));
  });
}
