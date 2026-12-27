import { formatInt, formatPct, pctTone } from './charts.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderBlocos(container, state, actions) {
  const { analytics, controle } = state;
  const { subjectsSummary, blockTotals } = analytics;

  const especificas = subjectsSummary.filter((s) => s.group === 'Específicas');
  const basicas = subjectsSummary.filter((s) => s.group === 'Básicas');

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

  const renderGroupRows = (title, list) => `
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
          Consolidado em tempo real das matérias específicas e básicas (AJAJ + TJAA), refletindo imediatamente qualquer novo lançamento.
        </p>
      </div>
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

    <div class="footnote-box">
      <strong>Nota da Planilha:</strong> ${escapeHtml(controle?.lcNote || '')}
    </div>
  `;

  container.querySelectorAll('[data-matrix-sigla]').forEach((tr) => {
    tr.addEventListener('click', () => actions.jumpToSubject(tr.dataset.matrixSigla));
  });
}
