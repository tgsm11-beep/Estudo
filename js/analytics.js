import {
  SUBJECT_META,
  colIndexToLetter,
  matchSubjectMeta,
  parseDateBR,
  parseDurationMinutes,
  parseIntBR
} from './parser.js';
import {
  computeSyllabusDiff,
  normalizeSyllabusSubjectKey,
  normalizeSyllabusTopicKey
} from './planner.js';

/**
 * Aplica operações locais pendentes do Editor de Edital sobre os itens base,
 * garantindo que contagens de tópicos, blocos (C1) e horas estimadas atualizem mesmo offline.
 */
export function applyPendingSyllabusOpsToRegistro(baseItems, syllabusOps = []) {
  const ops = Array.isArray(syllabusOps) ? syllabusOps : [];
  if (ops.length === 0) return baseItems;

  let list = (baseItems || []).map((it) => ({ ...it }));
  let synthSeq = 900000;

  for (const op of ops) {
    const p = op?.payload || {};

    if (op.action === 'addSyllabusItems' || op.action === 'syncSyllabus') {
      const toAdd =
        op.action === 'syncSyllabus'
          ? computeSyllabusDiff(p.syllabusText || p.text || '', list, p.blocksMode || 'abc').toAdd
          : (Array.isArray(p.items) ? p.items : []).flatMap((it) => {
              const rawText = `# ${it.materia || ''}${it.sigla ? ` [${it.sigla}]` : ''}\n- ${it.topico || ''}`;
              const mode = Array.isArray(it.blocos) && it.blocos.length === 1 ? 'single' : it.blocos === 1 ? 'single' : 'abc';
              return computeSyllabusDiff(rawText, list, mode).toAdd.map((x) => ({
                ...x,
                blocos: Array.isArray(it.blocos) && it.blocos.length > 0 ? it.blocos : x.blocos
              }));
            });

      for (const item of toAdd) {
        const formattedMat = item.sigla ? `${item.materia} [${item.sigla}]` : item.materia;
        const meta = matchSubjectMeta(formattedMat) || {
          sigla: item.sigla || 'MAT',
          label: item.materia,
          group: 'Específicas'
        };
        const blocks = Array.isArray(item.blocos) && item.blocos.length > 0 ? item.blocos : ['A', 'B', 'C'];
        for (const blk of blocks) {
          synthSeq += 1;
          list.push({
            id: `local-row-${synthSeq}`,
            rowNumber: synthSeq,
            materia: meta.label,
            materiaRaw: formattedMat,
            sigla: meta.sigla,
            group: meta.group,
            filtro: item.topico,
            bloco: String(blk).replace(/^bloco[\s\-–]*/i, '').toUpperCase() || 'A',
            cycles: {},
            localPending: true
          });
        }
      }
      continue;
    }

    if (op.action === 'renameSyllabusItem') {
      if (p.targetType === 'materia') {
        const oldKey = normalizeSyllabusSubjectKey(p.oldMateria || p.materia);
        const formattedNew = p.newSigla ? `${p.newMateria} [${p.newSigla}]` : p.newMateria;
        const nextMeta = matchSubjectMeta(formattedNew);
        if (oldKey && nextMeta) {
          list = list.map((it) => {
            if (normalizeSyllabusSubjectKey(it.materiaRaw || it.materia) !== oldKey) return it;
            return {
              ...it,
              materia: nextMeta.label,
              materiaRaw: formattedNew,
              sigla: nextMeta.sigla,
              group: nextMeta.group
            };
          });
        }
      } else if (p.targetType === 'topico') {
        const matKey = normalizeSyllabusSubjectKey(p.materia || p.oldMateria);
        const oldTopKey = normalizeSyllabusTopicKey(p.oldTopico || p.topico);
        if (matKey && oldTopKey && p.newTopico) {
          list = list.map((it) => {
            if (
              normalizeSyllabusSubjectKey(it.materiaRaw || it.materia) === matKey &&
              normalizeSyllabusTopicKey(it.filtro) === oldTopKey
            ) {
              return { ...it, filtro: p.newTopico };
            }
            return it;
          });
        }
      }
      continue;
    }

    if (op.action === 'deleteSyllabusItem') {
      const matKey = normalizeSyllabusSubjectKey(p.materia);
      const topKey = p.targetType === 'topico' ? normalizeSyllabusTopicKey(p.topico) : '';
      const onlyEmpty = Boolean(p.onlyEmpty);
      list = list.filter((it) => {
        if (normalizeSyllabusSubjectKey(it.materiaRaw || it.materia) !== matKey) return true;
        if (p.targetType === 'topico' && normalizeSyllabusTopicKey(it.filtro) !== topKey) return true;
        const hasHistory = Object.keys(it.cycles || {}).length > 0;
        if (onlyEmpty && hasHistory) return true;
        return false;
      });
    }
  }

  return list;
}

/**
 * Aplica edições locais pendentes sobre os itens da planilha para atualização reativa imediata.
 */
export function applyPendingToRegistro(baseItems, pendingOps) {
  const opsByRow = new Map();
  for (const op of Object.values(pendingOps || {})) {
    if (op.action === 'updateCycle') {
      const rowKey = Number(op.rowNumber);
      if (!opsByRow.has(rowKey)) opsByRow.set(rowKey, []);
      opsByRow.get(rowKey).push(op);
    }
  }
  if (opsByRow.size === 0) return baseItems;

  return baseItems.map((item) => {
    const rowOps = opsByRow.get(item.rowNumber);
    if (!rowOps || rowOps.length === 0) return item;
    const cycles = { ...item.cycles };
    for (const op of rowOps) {
      const cNum = Number(op.cycleNum);
      if (!Number.isInteger(cNum) || cNum < 1) continue;

      if (op.clear) {
        delete cycles[cNum];
      } else {
        const d = op.data || {};
        const seguros = parseIntBR(d.seguros);
        const duvidas = parseIntBR(d.duvidas);
        const erros = parseIntBR(d.erros);
        const total = seguros + duvidas + erros;
        const acertos = seguros + duvidas;
        const sc = op.startCol;
        cycles[cNum] = {
          cycleNum: cNum,
          startCol: sc,
          rangeA1: `${colIndexToLetter(sc)}${item.rowNumber}:${colIndexToLetter(sc + 3)}${item.rowNumber}`,
          date: d.date || '',
          parsedDate: parseDateBR(d.date),
          seguros,
          duvidas,
          erros,
          total,
          acertos,
          aproveitamento: total > 0 ? (acertos / total) * 100 : null,
          doubtRate: acertos > 0 ? (duvidas / acertos) * 100 : 0,
          pending: true
        };
      }
    }
    return { ...item, cycles };
  });
}

export function applyPendingToPlano(baseWeeks, pendingOps) {
  const opsByKey = new Map();
  for (const op of Object.values(pendingOps || {})) {
    if (op.action === 'updatePlanSession') {
      opsByKey.set(`${op.sheetName}:${op.colIndex}:${op.rows.checkRow}`, op);
    }
  }
  if (opsByKey.size === 0) return baseWeeks;

  return baseWeeks.map((week) => ({
    ...week,
    days: week.days.map((day) => ({
      ...day,
      sessions: day.sessions.map((s) => {
        const op = opsByKey.get(`${s.sheetName}:${s.colIndex}:${s.rows.checkRow}`);
        if (!op) return s;
        const d = op.data || {};
        const checked = Boolean(d.checked);
        const status = checked
          ? 'Missão Cumprida'
          : day.date
            ? 'Em andamento'
            : '';
        return {
          ...s,
          activity: d.activity ?? s.activity,
          questions: d.questions ?? s.questions,
          questionsNum: parseIntBR(d.questions),
          time: d.time ?? s.time,
          timeMinutes: parseDurationMinutes(d.time),
          checked,
          status,
          pending: true
        };
      })
    }))
  }));
}

/**
 * Calcula todos os indicadores, séries históricas, matrizes por bloco e fila inteligente de revisão.
 */
export function computeAnalytics(items, controleMeta, weeks, config) {
  const thresholds = config.thresholds || {
    excellent: 90,
    attention: 80,
    doubtRateAlert: 12,
    reviewDaysWarning: 30,
    reviewDaysUrgent: 60
  };

  let totalQuestoes = 0;
  let acertosSeguros = 0;
  let acertosDuvida = 0;
  let erros = 0;
  let lancamentosTotal = 0;
  let blocosPreenchidos = 0;
  let cicloMaximoAtivo = 0;

  const filtersSeen = new Set();
  const filtersStarted = new Set();

  // Agregadores por ciclo (config.cycles)
  const configuredCycles = Array.isArray(config?.cycles) && config.cycles.length > 0
    ? config.cycles
    : Array.from({ length: 10 }, (_, idx) => ({ num: idx + 1 }));
  const maxCycleNum = configuredCycles.reduce((m, c) => Math.max(m, Number(c.num) || 0), 1);
  const cycleStatsMap = new Map();
  for (const cyc of configuredCycles) {
    const c = Number(cyc.num);
    if (!Number.isInteger(c) || c < 1) continue;
    cycleStatsMap.set(c, {
      cycleNum: c,
      entries: 0,
      seguros: 0,
      duvidas: 0,
      erros: 0,
      total: 0,
      acertos: 0,
      aproveitamento: null,
      doubtRate: 0,
      pairedCount: 0,
      pairedDeltaSum: 0,
      avgDeltaFromPrev: null
    });
  }

  // Agregadores por matéria (preserva todas as 11 matérias oficiais na ordem da planilha)
  const subjectMap = new Map();
  for (const meta of SUBJECT_META) {
    subjectMap.set(meta.sigla, {
      sigla: meta.sigla,
      materia: meta.label,
      group: meta.group,
      seguros: 0,
      duvidas: 0,
      erros: 0,
      total: 0,
      acertos: 0,
      aproveitamento: null,
      doubtRate: 0,
      blocosTotal: 0,
      blocosPreenchidos: 0,
      filtrosTotal: 0,
      filtrosIniciados: 0,
      _filterSet: new Set(),
      _filterStartedSet: new Set(),
      blocks: {
        A: { seguros: 0, duvidas: 0, erros: 0, total: 0, acertos: 0, aproveitamento: null, semFiltro: Boolean(controleMeta?.semFiltroMap?.[`${meta.sigla}:A`]) },
        B: { seguros: 0, duvidas: 0, erros: 0, total: 0, acertos: 0, aproveitamento: null, semFiltro: Boolean(controleMeta?.semFiltroMap?.[`${meta.sigla}:B`]) },
        C: { seguros: 0, duvidas: 0, erros: 0, total: 0, acertos: 0, aproveitamento: null, semFiltro: Boolean(controleMeta?.semFiltroMap?.[`${meta.sigla}:C`]) }
      }
    });
  }

  // Agregadores por Bloco (A, B, C)
  const blockTotals = {
    A: { bloco: 'A', seguros: 0, duvidas: 0, erros: 0, total: 0, acertos: 0, aproveitamento: null, filledBlocks: 0, totalBlocks: 0 },
    B: { bloco: 'B', seguros: 0, duvidas: 0, erros: 0, total: 0, acertos: 0, aproveitamento: null, filledBlocks: 0, totalBlocks: 0 },
    C: { bloco: 'C', seguros: 0, duvidas: 0, erros: 0, total: 0, acertos: 0, aproveitamento: null, filledBlocks: 0, totalBlocks: 0 }
  };

  // Encontra data de referência mais recente da planilha (para cálculo realista de dias sem revisar)
  let latestSheetDate = null;
  for (const item of items) {
    for (const entry of Object.values(item.cycles)) {
      if (entry.parsedDate && (!latestSheetDate || entry.parsedDate > latestSheetDate)) {
        latestSheetDate = entry.parsedDate;
      }
    }
  }
  const today = new Date();
  const refDate = latestSheetDate && latestSheetDate > today ? latestSheetDate : today;

  // Itens enriquecidos com métricas do último ciclo e evolução
  const enrichedItems = [];
  const pairedTransitions = []; // comparações C1->C2, C2->C3

  for (const item of items) {
    const filterKey = `${item.sigla}::${item.filtro}`;
    filtersSeen.add(filterKey);

    if (!subjectMap.has(item.sigla)) {
      subjectMap.set(item.sigla, {
        sigla: item.sigla,
        materia: item.materia,
        group: item.group,
        seguros: 0,
        duvidas: 0,
        erros: 0,
        total: 0,
        acertos: 0,
        aproveitamento: null,
        doubtRate: 0,
        blocosTotal: 0,
        blocosPreenchidos: 0,
        filtrosTotal: 0,
        filtrosIniciados: 0,
        _filterSet: new Set(),
        _filterStartedSet: new Set(),
        blocks: {
          A: { seguros: 0, duvidas: 0, erros: 0, total: 0, acertos: 0, aproveitamento: null, semFiltro: false },
          B: { seguros: 0, duvidas: 0, erros: 0, total: 0, acertos: 0, aproveitamento: null, semFiltro: false },
          C: { seguros: 0, duvidas: 0, erros: 0, total: 0, acertos: 0, aproveitamento: null, semFiltro: false }
        }
      });
    }

    const subj = subjectMap.get(item.sigla);
    subj.blocosTotal++;
    subj._filterSet.add(filterKey);
    if (blockTotals[item.bloco]) blockTotals[item.bloco].totalBlocks++;

    const cycleList = Object.values(item.cycles).sort((a, b) => a.cycleNum - b.cycleNum);
    const hasCycles = cycleList.length > 0;

    let itemTotal = 0;
    let itemSeg = 0;
    let itemDuv = 0;
    let itemErr = 0;

    if (hasCycles) {
      blocosPreenchidos++;
      subj.blocosPreenchidos++;
      filtersStarted.add(filterKey);
      subj._filterStartedSet.add(filterKey);
      if (blockTotals[item.bloco]) blockTotals[item.bloco].filledBlocks++;
    }

    for (let idx = 0; idx < cycleList.length; idx++) {
      const c = cycleList[idx];
      if (c.cycleNum > cicloMaximoAtivo) cicloMaximoAtivo = c.cycleNum;
      lancamentosTotal++;

      totalQuestoes += c.total;
      acertosSeguros += c.seguros;
      acertosDuvida += c.duvidas;
      erros += c.erros;

      itemTotal += c.total;
      itemSeg += c.seguros;
      itemDuv += c.duvidas;
      itemErr += c.erros;

      const cs = cycleStatsMap.get(c.cycleNum);
      if (cs) {
        cs.entries++;
        cs.seguros += c.seguros;
        cs.duvidas += c.duvidas;
        cs.erros += c.erros;
        cs.total += c.total;
        cs.acertos += c.acertos;
      }

      subj.seguros += c.seguros;
      subj.duvidas += c.duvidas;
      subj.erros += c.erros;
      subj.total += c.total;
      subj.acertos += c.acertos;

      if (subj.blocks[item.bloco]) {
        const sb = subj.blocks[item.bloco];
        sb.seguros += c.seguros;
        sb.duvidas += c.duvidas;
        sb.erros += c.erros;
        sb.total += c.total;
        sb.acertos += c.acertos;
      }

      if (blockTotals[item.bloco]) {
        const bt = blockTotals[item.bloco];
        bt.seguros += c.seguros;
        bt.duvidas += c.duvidas;
        bt.erros += c.erros;
        bt.total += c.total;
        bt.acertos += c.acertos;
      }

      if (idx > 0) {
        const prev = cycleList[idx - 1];
        if (prev.aproveitamento !== null && c.aproveitamento !== null) {
          const delta = c.aproveitamento - prev.aproveitamento;
          if (cs) {
            cs.pairedCount++;
            cs.pairedDeltaSum += delta;
          }
          pairedTransitions.push({
            item,
            fromCycle: prev.cycleNum,
            toCycle: c.cycleNum,
            fromPct: prev.aproveitamento,
            toPct: c.aproveitamento,
            delta
          });
        }
      }
    }

    const latestCycle = hasCycles ? cycleList[cycleList.length - 1] : null;
    const prevCycle = cycleList.length >= 2 ? cycleList[cycleList.length - 2] : null;
    const trendDelta =
      latestCycle && prevCycle && latestCycle.aproveitamento !== null && prevCycle.aproveitamento !== null
        ? latestCycle.aproveitamento - prevCycle.aproveitamento
        : null;

    const daysSinceLast =
      latestCycle && latestCycle.parsedDate
        ? Math.max(0, Math.round((refDate.getTime() - latestCycle.parsedDate.getTime()) / 86400000))
        : null;

    const itemAcertos = itemSeg + itemDuv;
    const itemApr = itemTotal > 0 ? (itemAcertos / itemTotal) * 100 : null;
    const itemDoubtRate = itemAcertos > 0 ? (itemDuv / itemAcertos) * 100 : 0;

    // Pontuação de prioridade de revisão (0..100)
    let reviewScore = 0;
    const reviewReasons = [];
    if (latestCycle && latestCycle.total > 0) {
      const apr = latestCycle.aproveitamento ?? 100;
      if (apr < thresholds.attention) {
        reviewScore += Math.min(55, (thresholds.attention - apr) * 2.2 + 28);
        reviewReasons.push(`Aproveitamento baixo (${apr.toFixed(1).replace('.', ',')}%)`);
      } else if (apr < thresholds.excellent) {
        reviewScore += (thresholds.excellent - apr) * 1.8;
        reviewReasons.push(`Abaixo da meta de ${thresholds.excellent}%`);
      }

      if (latestCycle.doubtRate >= thresholds.doubtRateAlert && latestCycle.duvidas >= 2) {
        reviewScore += Math.min(28, latestCycle.doubtRate * 0.9);
        reviewReasons.push(`${latestCycle.duvidas} acertos com dúvida (${latestCycle.doubtRate.toFixed(0)}%)`);
      }

      if (latestCycle.erros >= 3) {
        reviewScore += Math.min(18, latestCycle.erros * 2.4);
      }

      if (daysSinceLast !== null && daysSinceLast >= thresholds.reviewDaysUrgent) {
        reviewScore += 22;
        reviewReasons.push(`${daysSinceLast} dias sem revisar`);
      } else if (daysSinceLast !== null && daysSinceLast >= thresholds.reviewDaysWarning) {
        reviewScore += 12;
        reviewReasons.push(`${daysSinceLast} dias desde o último ciclo`);
      }

      if (trendDelta !== null && trendDelta < -3) {
        reviewScore += 12;
        reviewReasons.push(`Queda de ${Math.abs(trendDelta).toFixed(1).replace('.', ',')} p.p.`);
      }
    }

    enrichedItems.push({
      ...item,
      cycleList,
      cycleCount: cycleList.length,
      nextCycleNum: Math.min(maxCycleNum, (latestCycle?.cycleNum || 0) + 1),
      latestCycle,
      prevCycle,
      trendDelta,
      daysSinceLast,
      totals: {
        seguros: itemSeg,
        duvidas: itemDuv,
        erros: itemErr,
        total: itemTotal,
        acertos: itemAcertos,
        aproveitamento: itemApr,
        doubtRate: itemDoubtRate
      },
      reviewScore: Math.round(Math.min(100, reviewScore)),
      reviewReasons
    });
  }

  // Finaliza percentuais de ciclos
  const cyclesSummary = [];
  for (const cs of cycleStatsMap.values()) {
    cs.aproveitamento = cs.total > 0 ? (cs.acertos / cs.total) * 100 : null;
    cs.doubtRate = cs.acertos > 0 ? (cs.duvidas / cs.acertos) * 100 : 0;
    cs.avgDeltaFromPrev = cs.pairedCount > 0 ? cs.pairedDeltaSum / cs.pairedCount : null;
    cyclesSummary.push(cs);
  }

  // Finaliza percentuais de matérias e blocos
  const subjectsSummary = [];
  for (const s of subjectMap.values()) {
    if (s.blocosTotal === 0) continue;
    s.aproveitamento = s.total > 0 ? (s.acertos / s.total) * 100 : null;
    s.doubtRate = s.acertos > 0 ? (s.duvidas / s.acertos) * 100 : 0;
    s.filtrosTotal = s._filterSet.size;
    s.filtrosIniciados = s._filterStartedSet.size;
    delete s._filterSet;
    delete s._filterStartedSet;

    for (const bk of ['A', 'B', 'C']) {
      const b = s.blocks[bk];
      b.aproveitamento = b.total > 0 ? (b.acertos / b.total) * 100 : null;
    }
    subjectsSummary.push(s);
  }

  for (const bk of ['A', 'B', 'C']) {
    const bt = blockTotals[bk];
    bt.aproveitamento = bt.total > 0 ? (bt.acertos / bt.total) * 100 : null;
  }

  const acertosTotal = acertosSeguros + acertosDuvida;
  const aproveitamentoGeral = totalQuestoes > 0 ? (acertosTotal / totalQuestoes) * 100 : 0;
  const taxaConfianca = acertosTotal > 0 ? (acertosSeguros / acertosTotal) * 100 : 0;
  const taxaDuvida = acertosTotal > 0 ? (acertosDuvida / acertosTotal) * 100 : 0;

  // Listas de revisão e alertas
  const reviewQueue = enrichedItems
    .filter((it) => it.latestCycle && it.reviewScore >= 14)
    .sort((a, b) => b.reviewScore - a.reviewScore);

  const lowAccuracy = enrichedItems
    .filter((it) => it.latestCycle && it.latestCycle.aproveitamento !== null && it.latestCycle.aproveitamento < thresholds.excellent)
    .sort((a, b) => (a.latestCycle.aproveitamento ?? 100) - (b.latestCycle.aproveitamento ?? 100));

  const highDoubt = enrichedItems
    .filter((it) => it.latestCycle && it.latestCycle.duvidas > 0)
    .sort((a, b) => b.latestCycle.doubtRate - a.latestCycle.doubtRate || b.latestCycle.duvidas - a.latestCycle.duvidas);

  const overdueReview = enrichedItems
    .filter((it) => it.daysSinceLast !== null && it.daysSinceLast >= thresholds.reviewDaysWarning)
    .sort((a, b) => (b.daysSinceLast ?? 0) - (a.daysSinceLast ?? 0));

  const unstartedBlocks = enrichedItems.filter((it) => it.cycleCount === 0);

  // Resumo do Plano de Estudos
  let planSessionsDone = 0;
  let planSessionsOverdue = 0;
  let planTotalMinutes = 0;
  let planTotalQuestions = 0;
  let activeWeeks = 0;

  for (const w of weeks || []) {
    let weekHasActivity = false;
    for (const d of w.days) {
      for (const s of d.sessions) {
        if (s.activity || s.checked || s.questionsNum > 0 || s.timeMinutes > 0) {
          weekHasActivity = true;
        }
        if (s.checked || s.status.toLowerCase().includes('cumprida')) {
          planSessionsDone++;
        } else if (s.status.toLowerCase().includes('atraso')) {
          planSessionsOverdue++;
        }
        planTotalMinutes += s.timeMinutes;
        planTotalQuestions += s.questionsNum;
      }
    }
    if (weekHasActivity) activeWeeks++;
  }

  return {
    kpis: {
      totalQuestoes,
      acertosSeguros,
      acertosDuvida,
      acertosTotal,
      erros,
      aproveitamentoGeral,
      taxaConfianca,
      taxaDuvida,
      blocosPreenchidos,
      blocosTotal: enrichedItems.length,
      filtrosIniciados: filtersStarted.size,
      filtrosTotal: filtersSeen.size,
      lancamentosTotal,
      cicloMaximoAtivo,
      refDate
    },
    cyclesSummary,
    activeCycles: cyclesSummary.filter((c) => c.entries > 0),
    subjectsSummary,
    blockTotals,
    enrichedItems,
    pairedTransitions,
    review: {
      queue: reviewQueue,
      lowAccuracy,
      highDoubt,
      overdueReview,
      unstartedBlocks
    },
    planSummary: {
      totalWeeks: (weeks || []).length,
      activeWeeks,
      sessionsDone: planSessionsDone,
      sessionsOverdue: planSessionsOverdue,
      totalMinutes: planTotalMinutes,
      totalQuestions: planTotalQuestions
    }
  };
}
