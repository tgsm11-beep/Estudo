import { formatInt, formatPct, pctTone } from './charts.js';
import { normalizeText } from './parser.js';
import { computePdfCheckProgress, findPdfCheckRecord } from './pdf-checklist.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderQuestoes(container, state, actions) {
  const { analytics, filters } = state;
  const { enrichedItems, subjectsSummary } = analytics;
  const structureMode = analytics.structureMode || state.goal?.goal?.structureMode || 'completo';
  const isEnxuto = structureMode === 'enxuto';
  const pdfMap = state.pdfChecklist || {};

  const queryNorm = normalizeText(filters.search);
  const filtered = enrichedItems.filter((item) => {
    if (filters.sigla && item.sigla !== filters.sigla) return false;
    if (!isEnxuto && filters.bloco && item.bloco !== filters.bloco) return false;

    if (filters.cycle) {
      const cNum = Number(filters.cycle);
      if (!item.cycles[cNum]) return false;
    }

    if (filters.status === 'filled' && item.cycleCount === 0) return false;
    if (filters.status === 'empty' && item.cycleCount > 0) return false;
    if (filters.status === 'alert') {
      if (!item.latestCycle || (item.latestCycle.aproveitamento ?? 100) >= 85) return false;
    }
    if (filters.status === 'doubt') {
      if (!item.latestCycle || item.latestCycle.duvidas === 0) return false;
    }
    if (filters.status === 'pending') {
      if (!item.cycleList.some((c) => c.pending)) return false;
    }

    if (queryNorm) {
      const hay = normalizeText(
        isEnxuto
          ? `${item.sigla} ${item.materia} ${item.filtro}`
          : `${item.sigla} ${item.materia} ${item.filtro} Bloco ${item.bloco}`
      );
      if (!hay.includes(queryNorm)) return false;
    }
    return true;
  });

  // Agrupa resultados por matéria mantendo a ordem oficial da planilha
  const grouped = new Map();
  for (const item of filtered) {
    if (!grouped.has(item.sigla)) {
      grouped.set(item.sigla, {
        sigla: item.sigla,
        materia: item.materia,
        group: item.group,
        items: [],
        totalQ: 0,
        acertos: 0
      });
    }
    const g = grouped.get(item.sigla);
    g.items.push(item);
    g.totalQ += item.totals.total;
    g.acertos += item.totals.acertos;
  }

  const subjectOptions = subjectsSummary
    .map(
      (s) =>
        `<option value="${escapeHtml(s.sigla)}" ${filters.sigla === s.sigla ? 'selected' : ''}>${escapeHtml(s.sigla)} — ${escapeHtml(s.materia)}</option>`
    )
    .join('');

  const configuredCycles = window.ESTUDO_CONFIG?.cycles || Array.from({ length: 10 }, (_, idx) => ({ num: idx + 1 }));
  const maxCycleCount = configuredCycles.length;
  const cycleOptions = configuredCycles
    .map((c) => `<option value="${c.num}" ${String(filters.cycle) === String(c.num) ? 'selected' : ''}>Ciclo ${c.num}</option>`)
    .join('');

  const statusChips = [
    { key: 'all', label: 'Todos' },
    { key: 'filled', label: 'Com lançamentos' },
    { key: 'empty', label: 'Não iniciados' },
    { key: 'alert', label: 'Abaixo de 85%' },
    { key: 'doubt', label: 'Com dúvidas' }
  ];

  const unitSingular = isEnxuto ? 'tópico' : 'bloco';
  const unitPlural = isEnxuto ? 'tópicos' : 'blocos';

  const groupsHtml =
    grouped.size > 0
      ? [...grouped.values()]
          .map((g) => {
            const pct = g.totalQ > 0 ? (g.acertos / g.totalQ) * 100 : null;
            const tone = pctTone(pct);
            const collapsed = state.collapsedSubjects.has(g.sigla);

            const rowsHtml = g.items
              .map((item) => {
                const latest = item.latestCycle;
                const latestTone = pctTone(latest?.aproveitamento);
                const pdfRec = findPdfCheckRecord(pdfMap, {
                  sigla: item.sigla,
                  filtro: item.filtro,
                  bloco: item.bloco,
                  structureMode
                });
                const pdfProg = computePdfCheckProgress(pdfRec);
                const pdfTitleParts = [`Conferência de PDF (${pdfProg.checksDone}/3)`];
                if (pdfRec?.pdfRef) pdfTitleParts.push(pdfRec.pdfRef);
                if (pdfRec?.totalPages > 0) pdfTitleParts.push(`${pdfRec.currentPage}/${pdfRec.totalPages} pág.`);

                const pills = item.cycleList
                  .map((c) => {
                    const ct = pctTone(c.aproveitamento);
                    const targetRow = c.sourceRowNumber || item.rowNumber;
                    return `
                      <button type="button"
                        class="cycle-pill is-${ct} ${c.pending ? 'is-pending' : ''}"
                        data-edit-row="${targetRow}"
                        data-edit-cycle="${c.cycleNum}"
                        title="Ciclo ${c.cycleNum} (${c.date || 'sem data'}): ${c.seguros} seg, ${c.duvidas} dúv, ${c.erros} err — clique para editar">
                        <strong>C${c.cycleNum}</strong>
                        <span>${formatPct(c.aproveitamento)}</span>
                        ${c.pending ? '<span title="Pendente de sincronizar">●</span>' : ''}
                      </button>
                    `;
                  })
                  .join('');

                const addBtn =
                  item.cycleCount < maxCycleCount
                    ? `<button type="button" class="cycle-pill-add" data-edit-row="${item.rowNumber}" data-edit-cycle="${item.nextCycleNum}" title="Lançar Ciclo ${item.nextCycleNum}">+ C${item.nextCycleNum}</button>`
                    : '';

                const pdfBtn = `
                  <button type="button"
                    class="pdf-pill-inline is-${pdfProg.tone}"
                    data-pdf-check-sigla="${escapeHtml(item.sigla)}"
                    data-pdf-check-materia="${escapeHtml(item.materia)}"
                    data-pdf-check-filtro="${escapeHtml(item.filtro)}"
                    data-pdf-check-bloco="${escapeHtml(isEnxuto ? 'Único' : item.bloco)}"
                    title="${escapeHtml(pdfTitleParts.join(' · '))}">
                    📄 ${escapeHtml(pdfProg.badgeLabel)}
                  </button>
                `;

                const trendHtml =
                  item.trendDelta !== null
                    ? `<span class="badge ${item.trendDelta >= 0 ? 'badge-success' : 'badge-danger'}">
                         ${item.trendDelta >= 0 ? '▲' : '▼'} ${Math.abs(item.trendDelta).toFixed(1).replace('.', ',')} p.p.
                       </span>`
                    : '';

                return `
                  <tr>
                    <td class="filter-name-cell">
                      <div class="filter-name-top">
                        <span>${escapeHtml(item.filtro)}</span>
                        ${pdfBtn}
                      </div>
                      <span class="filter-row-meta">
                        ${isEnxuto ? 'Bloco único consolidado' : `Linha ${item.rowNumber}`}
                        ${latest?.date ? ` · Última data: ${escapeHtml(latest.date)}` : ''}
                        ${pdfRec?.pdfRef ? ` · PDF: ${escapeHtml(pdfRec.pdfRef)}` : ''}
                        ${pdfRec?.totalPages > 0 ? ` (${pdfRec.currentPage}/${pdfRec.totalPages} pág.)` : ''}
                      </span>
                    </td>
                    ${isEnxuto ? '' : `<td><span class="badge badge-neutral">Bloco ${escapeHtml(item.bloco)}</span></td>`}
                    <td>
                      <div class="cycle-pills-row">
                        ${pills}
                        ${addBtn}
                      </div>
                    </td>
                    <td class="num-col">${item.totals.total > 0 ? formatInt(item.totals.total) : '—'}</td>
                    <td class="num-col">${item.totals.duvidas > 0 ? `<span class="badge badge-warning">${formatInt(item.totals.duvidas)}</span>` : '0'}</td>
                    <td class="num-col">${item.totals.erros > 0 ? `<span class="badge badge-danger">${formatInt(item.totals.erros)}</span>` : '0'}</td>
                    <td class="num-col">
                      ${latest ? `<span class="badge badge-${latestTone}">${formatPct(latest.aproveitamento)}</span>` : '<span class="badge badge-neutral">—</span>'}
                      ${trendHtml}
                    </td>
                  </tr>
                `;
              })
              .join('');

            return `
              <section class="subject-group">
                <div class="subject-group-header" data-toggle-subject="${escapeHtml(g.sigla)}">
                  <div class="subject-group-title">
                    <span class="sigla-tag">${escapeHtml(g.sigla)}</span>
                    <h3>${escapeHtml(g.materia)}</h3>
                    <span class="badge badge-neutral">${g.items.length} ${g.items.length === 1 ? unitSingular : unitPlural}</span>
                  </div>
                  <div class="subject-group-metrics">
                    <span style="font-size:0.8rem;color:var(--ink-muted)">${formatInt(g.totalQ)} questões</span>
                    <span class="badge badge-${tone}">${formatPct(pct)}</span>
                    <span class="mono" style="font-size:0.8rem;color:var(--ink-muted)">${collapsed ? '▸' : '▾'}</span>
                  </div>
                </div>
                ${
                  collapsed
                    ? ''
                    : `
                  <div class="table-scroll">
                    <table class="data-table">
                      <thead>
                        <tr>
                          <th>${isEnxuto ? 'Tópico / Filtro de Questões' : 'Filtro de Questões'}</th>
                          ${isEnxuto ? '' : '<th>Bloco</th>'}
                          <th>Ciclos (clique para editar ou lançar)</th>
                          <th class="num-col">Questões</th>
                          <th class="num-col">Dúvidas</th>
                          <th class="num-col">Erros</th>
                          <th class="num-col">Último %</th>
                        </tr>
                      </thead>
                      <tbody>${rowsHtml}</tbody>
                    </table>
                  </div>
                `
                }
              </section>
            `;
          })
          .join('')
      : `<div class="empty-state"><h3>Nenhum filtro encontrado</h3><p>Ajuste os filtros ou limpe a busca para visualizar todos os registros.</p></div>`;

  container.innerHTML = `
    <div class="section-header">
      <div>
        <h2>Registro de Questões por Ciclo</h2>
        <p class="section-subtitle">
          ${
            isEnxuto
              ? 'Modo Enxuto ativo (1 bloco consolidado por tópico, preservando todo o histórico da planilha). Clique em qualquer ciclo para editar ou em <strong>+ C</strong> para registrar nova bateria.'
              : 'Explore todos os filtros e blocos (A, B e C) da planilha. Clique em qualquer ciclo para editar ou em <strong>+ C</strong> para registrar uma nova bateria.'
          }
        </p>
      </div>
      <button class="btn btn-primary btn-sm" type="button" id="questoes-btn-new">+ Novo Lançamento</button>
    </div>

    <div class="filter-bar">
      <div class="filter-controls ${isEnxuto ? 'filter-controls-enxuto' : ''}">
        <input id="filter-search" class="input" type="search" placeholder="Buscar tópico, filtro ou matéria…" value="${escapeHtml(filters.search)}">
        <select id="filter-sigla" aria-label="Filtrar por matéria">
          <option value="">Todas as matérias</option>
          ${subjectOptions}
        </select>
        ${
          isEnxuto
            ? ''
            : `
          <select id="filter-bloco" aria-label="Filtrar por bloco">
            <option value="">Todos os blocos</option>
            <option value="A" ${filters.bloco === 'A' ? 'selected' : ''}>Bloco A</option>
            <option value="B" ${filters.bloco === 'B' ? 'selected' : ''}>Bloco B</option>
            <option value="C" ${filters.bloco === 'C' ? 'selected' : ''}>Bloco C</option>
          </select>
        `
        }
        <select id="filter-cycle" aria-label="Filtrar por ciclo">
          <option value="">Todos os ciclos</option>
          ${cycleOptions}
        </select>
        <button id="filter-reset" class="btn btn-secondary" type="button">Limpar filtros</button>
      </div>
      <div class="filter-chips">
        ${statusChips
          .map(
            (c) =>
              `<button type="button" class="chip ${filters.status === c.key ? 'is-active' : ''}" data-status-chip="${c.key}">${c.label}</button>`
          )
          .join('')}
      </div>
    </div>

    <div class="results-summary">
      <span>Exibindo <strong>${filtered.length}</strong> de ${enrichedItems.length} ${unitPlural} (${grouped.size} matéria${grouped.size === 1 ? '' : 's'})${isEnxuto ? ' · Modo Enxuto' : ''}</span>
      <span>Dica: clique em qualquer pílula <code class="mono">C1</code>, <code class="mono">C2</code>… para editar ou corrigir o lançamento</span>
    </div>

    ${groupsHtml}
  `;

  const searchInput = container.querySelector('#filter-search');
  searchInput.addEventListener('input', (e) => {
    actions.updateFilters({ search: e.target.value }, { preserveFocus: 'filter-search', cursorPos: e.target.selectionStart });
  });

  container.querySelector('#filter-sigla').addEventListener('change', (e) => {
    actions.updateFilters({ sigla: e.target.value });
  });

  container.querySelector('#filter-bloco')?.addEventListener('change', (e) => {
    actions.updateFilters({ bloco: e.target.value });
  });

  container.querySelector('#filter-cycle').addEventListener('change', (e) => {
    actions.updateFilters({ cycle: e.target.value });
  });

  container.querySelector('#filter-reset').addEventListener('click', () => {
    actions.updateFilters({ search: '', sigla: '', bloco: '', cycle: '', status: 'all' });
  });

  container.querySelector('#questoes-btn-new').addEventListener('click', () => {
    actions.openCycleModal({});
  });

  container.querySelectorAll('[data-status-chip]').forEach((chip) => {
    chip.addEventListener('click', () => {
      actions.updateFilters({ status: chip.dataset.statusChip });
    });
  });

  container.querySelectorAll('[data-toggle-subject]').forEach((head) => {
    head.addEventListener('click', () => {
      actions.toggleSubjectCollapse(head.dataset.toggleSubject);
    });
  });

  container.querySelectorAll('[data-edit-row]').forEach((btn) => {
    btn.addEventListener('click', () => {
      actions.openCycleModal({
        rowNumber: Number(btn.dataset.editRow),
        cycleNum: Number(btn.dataset.editCycle)
      });
    });
  });

  container.querySelectorAll('[data-pdf-check-filtro]').forEach((btn) => {
    btn.addEventListener('click', () => {
      actions.openPdfCheckModal({
        sigla: btn.dataset.pdfCheckSigla,
        materia: btn.dataset.pdfCheckMateria,
        filtro: btn.dataset.pdfCheckFiltro,
        bloco: btn.dataset.pdfCheckBloco
      });
    });
  });
}
