import { MAX_GOAL_WEEKS, formatDateBRFromMs, normalizeStructureMode, parseISODateUTC } from './goal.js';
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
  formatMinutesHHMM,
  normalizeSyllabusSubjectKey,
  normalizeSyllabusTopicKey
} from './planner.js';
import {
  QUESTION_DAY_KEYS,
  computeSessionQuestionTarget
} from './question-goals.js';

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

  const structureMode = normalizeStructureMode(config?.studyGoal?.structureMode);
  const rawEnrichedItems = enrichedItems;
  const activeItems =
    structureMode === 'enxuto'
      ? consolidateItemsForEnxuto(rawEnrichedItems, thresholds, maxCycleNum, refDate)
      : rawEnrichedItems;

  const activeBlocosTotal = activeItems.length;
  const activeBlocosPreenchidos = activeItems.filter((it) => it.cycleCount > 0).length;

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

    if (structureMode === 'enxuto') {
      s.blocosTotal = s.filtrosTotal;
      s.blocosPreenchidos = s.filtrosIniciados;
    }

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

  // Listas de revisão e alertas (consolidadas por tópico quando em modo enxuto)
  const reviewQueue = activeItems
    .filter((it) => it.latestCycle && it.reviewScore >= 14)
    .sort((a, b) => b.reviewScore - a.reviewScore);

  const lowAccuracy = activeItems
    .filter((it) => it.latestCycle && it.latestCycle.aproveitamento !== null && it.latestCycle.aproveitamento < thresholds.excellent)
    .sort((a, b) => (a.latestCycle.aproveitamento ?? 100) - (b.latestCycle.aproveitamento ?? 100));

  const highDoubt = activeItems
    .filter((it) => it.latestCycle && it.latestCycle.duvidas > 0)
    .sort((a, b) => b.latestCycle.doubtRate - a.latestCycle.doubtRate || b.latestCycle.duvidas - a.latestCycle.duvidas);

  const overdueReview = activeItems
    .filter((it) => it.daysSinceLast !== null && it.daysSinceLast >= thresholds.reviewDaysWarning)
    .sort((a, b) => (b.daysSinceLast ?? 0) - (a.daysSinceLast ?? 0));

  const unstartedBlocks = activeItems.filter((it) => it.cycleCount === 0);

  const planSummary = computePlanSummary(weeks);

  return {
    structureMode,
    kpis: {
      totalQuestoes,
      acertosSeguros,
      acertosDuvida,
      acertosTotal,
      erros,
      aproveitamentoGeral,
      taxaConfianca,
      taxaDuvida,
      blocosPreenchidos: activeBlocosPreenchidos,
      blocosTotal: activeBlocosTotal,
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
    enrichedItems: activeItems,
    rawEnrichedItems,
    pairedTransitions,
    review: {
      queue: reviewQueue,
      lowAccuracy,
      highDoubt,
      overdueReview,
      unstartedBlocks
    },
    planSummary
  };
}

/**
 * Consolida itens A/B/C em 1 bloco único por tópico para o modo `enxuto`,
 * preservando todos os lançamentos históricos sem alterar a planilha nem BX:CF.
 */
export function consolidateItemsForEnxuto(rawItems = [], thresholds = {}, maxCycleNum = 10, refDate = new Date()) {
  const th = {
    excellent: 90,
    attention: 80,
    doubtRateAlert: 12,
    reviewDaysWarning: 30,
    reviewDaysUrgent: 60,
    ...thresholds
  };

  const groups = new Map();
  for (const item of rawItems || []) {
    const key = `${item.sigla}::${item.filtro}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }

  const consolidated = [];
  for (const list of groups.values()) {
    const primary = list.find((it) => it.bloco === 'A') || list[0];
    const mergedCycles = {};

    for (const src of list) {
      for (const c of Object.values(src.cycles || {})) {
        const cNum = c.cycleNum;
        if (!mergedCycles[cNum]) {
          mergedCycles[cNum] = {
            ...c,
            sourceRowNumber: src.rowNumber,
            sourceCount: 1
          };
        } else {
          const acc = mergedCycles[cNum];
          acc.seguros += c.seguros;
          acc.duvidas += c.duvidas;
          acc.erros += c.erros;
          acc.total += c.total;
          acc.acertos += c.acertos;
          acc.aproveitamento = acc.total > 0 ? (acc.acertos / acc.total) * 100 : null;
          acc.doubtRate = acc.acertos > 0 ? (acc.duvidas / acc.acertos) * 100 : 0;
          acc.pending = Boolean(acc.pending || c.pending);
          acc.sourceCount += 1;
          if (c.parsedDate && (!acc.parsedDate || c.parsedDate > acc.parsedDate)) {
            acc.parsedDate = c.parsedDate;
            acc.date = c.date;
          }
        }
      }
    }

    const cycleList = Object.values(mergedCycles).sort((a, b) => a.cycleNum - b.cycleNum);
    const hasCycles = cycleList.length > 0;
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

    let itemSeg = 0;
    let itemDuv = 0;
    let itemErr = 0;
    let itemTotal = 0;
    for (const c of cycleList) {
      itemSeg += c.seguros;
      itemDuv += c.duvidas;
      itemErr += c.erros;
      itemTotal += c.total;
    }
    const itemAcertos = itemSeg + itemDuv;
    const itemApr = itemTotal > 0 ? (itemAcertos / itemTotal) * 100 : null;
    const itemDoubtRate = itemAcertos > 0 ? (itemDuv / itemAcertos) * 100 : 0;

    let reviewScore = 0;
    const reviewReasons = [];
    if (latestCycle && latestCycle.total > 0) {
      const apr = latestCycle.aproveitamento ?? 100;
      if (apr < th.attention) {
        reviewScore += Math.min(55, (th.attention - apr) * 2.2 + 28);
        reviewReasons.push(`Aproveitamento baixo (${apr.toFixed(1).replace('.', ',')}%)`);
      } else if (apr < th.excellent) {
        reviewScore += (th.excellent - apr) * 1.8;
        reviewReasons.push(`Abaixo da meta de ${th.excellent}%`);
      }
      if (latestCycle.doubtRate >= th.doubtRateAlert && latestCycle.duvidas >= 2) {
        reviewScore += Math.min(28, latestCycle.doubtRate * 0.9);
        reviewReasons.push(`${latestCycle.duvidas} acertos com dúvida (${latestCycle.doubtRate.toFixed(0)}%)`);
      }
      if (latestCycle.erros >= 3) {
        reviewScore += Math.min(18, latestCycle.erros * 2.4);
      }
      if (daysSinceLast !== null && daysSinceLast >= th.reviewDaysUrgent) {
        reviewScore += 22;
        reviewReasons.push(`${daysSinceLast} dias sem revisar`);
      } else if (daysSinceLast !== null && daysSinceLast >= th.reviewDaysWarning) {
        reviewScore += 12;
        reviewReasons.push(`${daysSinceLast} dias desde o último ciclo`);
      }
      if (trendDelta !== null && trendDelta < -3) {
        reviewScore += 12;
        reviewReasons.push(`Queda de ${Math.abs(trendDelta).toFixed(1).replace('.', ',')} p.p.`);
      }
    }

    consolidated.push({
      ...primary,
      bloco: 'Único',
      primaryBloco: primary.bloco,
      isConsolidated: true,
      sourceRowsCount: list.length,
      cycles: mergedCycles,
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

  return consolidated;
}

/**
 * Resume indicadores gerais das semanas do Plano de Estudos (reais + estendidas).
 */
export function computePlanSummary(weeks = []) {
  let planSessionsDone = 0;
  let planSessionsOverdue = 0;
  let planTotalMinutes = 0;
  let planTotalQuestions = 0;
  let activeWeeks = 0;

  for (const w of weeks || []) {
    let weekHasActivity = false;
    for (const d of w.days || []) {
      for (const s of d.sessions || []) {
        const isManualOrChecked = !s.isSuggested || s.checked;
        if (
          isManualOrChecked &&
          (s.activity || s.checked || s.questionsNum > 0 || s.timeMinutes > 0)
        ) {
          weekHasActivity = true;
        }
        const statusLower = String(s.status || '').toLowerCase();
        if (s.checked || statusLower.includes('cumprida')) {
          planSessionsDone++;
        } else if (statusLower.includes('atraso')) {
          planSessionsOverdue++;
        }
        if (isManualOrChecked) {
          planTotalMinutes += s.timeMinutes || 0;
          planTotalQuestions += s.questionsNum || 0;
        }
      }
    }
    if (weekHasActivity) activeWeeks++;
  }

  return {
    totalWeeks: (weeks || []).length,
    activeWeeks,
    sessionsDone: planSessionsDone,
    sessionsOverdue: planSessionsOverdue,
    totalMinutes: planTotalMinutes,
    totalQuestions: planTotalQuestions
  };
}

const LEGACY_TRT_TEMPLATE_TEXT_RE =
  /\b(TRT\s*4?|AJAJ|TJAA|TST|TRTEIROS|J[EÉ]SSICA\s+MENEZES|REGIMENTO\s+INTERNO|DIREITO\s+DO\s+TRABALHO|PROCESSO\s+DO\s+TRABALHO|LEGISLA[ÇC][AÃ]O\s+CORRELATA|JUSTI[ÇC]A\s+DO\s+TRABALHO)\b/i;
const LEGACY_TRT_TEMPLATE_SIGLAS = new Set([
  'DT',
  'DPT',
  'LC',
  'LPO',
  'DCO',
  'DAD',
  'RLM',
  'INF',
  'DPC',
  'DCV',
  'RED',
  'DIS'
]);

function extractLeadingSigla(activity) {
  const clean = String(activity || '').trim();
  if (!clean) return '';
  const m = clean.match(/^([A-Z]{2,5})(?:\s*[-—–:|/]\s*|\s+\()/);
  return m ? m[1].toUpperCase() : '';
}

function isLegacyTemplateSession(session, activeSiglas, activeSubjectsNorm) {
  if (!session || session.pending || session.isExtended) return false;
  const act = String(session.activity || '').trim();
  if (!act) return false;

  if (LEGACY_TRT_TEMPLATE_TEXT_RE.test(act)) {
    const actNorm = act
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase();
    const matchesOwnSubject = [...activeSubjectsNorm].some(
      (subj) => subj.length >= 6 && actNorm.includes(subj)
    );
    if (!matchesOwnSubject) return true;
  }

  const lead = extractLeadingSigla(act);
  if (lead && LEGACY_TRT_TEMPLATE_SIGLAS.has(lead) && activeSiglas.size > 0 && !activeSiglas.has(lead)) {
    return true;
  }

  return false;
}

/**
 * Garante que perfis novos/zerados (fora do perfil modelo trt-rs) não herdem
 * sessões, horas acumuladas (ex.: 167h) ou textos de exemplo do template na aba "Plano de Estudos".
 */
export function sanitizePlanWeeksForProfile(weeks = [], registroItems = [], config = null) {
  const list = Array.isArray(weeks) ? weeks : [];
  if (list.length === 0) return [];
  if (!config || config.id === 'trt-rs') return list;

  const activeSiglas = new Set();
  const activeSubjectsNorm = new Set();
  let totalLoggedQuestions = 0;

  for (const item of registroItems || []) {
    if (item?.sigla) activeSiglas.add(String(item.sigla).toUpperCase());
    if (item?.materia) {
      activeSubjectsNorm.add(
        String(item.materia)
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toUpperCase()
      );
    }
    const cycles = item?.cycles || {};
    for (const c of Object.values(cycles)) {
      totalLoggedQuestions += Number(c?.total || 0);
    }
  }

  let filledSheetSessions = 0;
  let templateMatchedSessions = 0;
  let checkedSheetSessions = 0;
  let totalSheetMinutes = 0;
  let hasManualPending = false;
  const goalStartMs = parseISODateUTC(config?.studyGoal?.startDate);
  let olderThanGoalCount = 0;

  for (const w of list) {
    for (const d of w.days || []) {
      const dParsed = d.parsedDate instanceof Date && !Number.isNaN(d.parsedDate.getTime()) ? d.parsedDate : null;
      const dMs = dParsed ? Date.UTC(dParsed.getFullYear(), dParsed.getMonth(), dParsed.getDate()) : null;
      for (const s of d.sessions || []) {
        if (s.pending) {
          hasManualPending = true;
          continue;
        }
        const hasContent = Boolean(s.activity || s.checked || s.questionsNum > 0 || s.timeMinutes > 0);
        if (!hasContent) continue;
        filledSheetSessions++;
        if (s.checked) checkedSheetSessions++;
        totalSheetMinutes += Number(s.timeMinutes || 0);
        if (goalStartMs !== null && dMs !== null && dMs < goalStartMs - 14 * 24 * 60 * 60 * 1000) {
          olderThanGoalCount++;
        }
        if (isLegacyTemplateSession(s, activeSiglas, activeSubjectsNorm)) {
          templateMatchedSessions++;
        }
      }
    }
  }

  // Detecta planilha clonada do template TRT RS com histórico antigo não zerado:
  // 1) Maioria das sessões pertence a matérias/textos do template TRT RS; ou
  // 2) Perfil completamente zerado em Registro de Questões (0 questões), mas com >15 sessões/10h antigas pré-marcadas no plano.
  const mostlyTemplate = filledSheetSessions > 0 && templateMatchedSessions / filledSheetSessions >= 0.45;
  const zeroedProfileWithLegacyDump =
    totalLoggedQuestions === 0 &&
    !hasManualPending &&
    filledSheetSessions >= 12 &&
    (checkedSheetSessions >= 10 || totalSheetMinutes >= 600 || olderThanGoalCount >= 10);

  const scrubWholeSheet = mostlyTemplate || zeroedProfileWithLegacyDump;

  if (!scrubWholeSheet && templateMatchedSessions === 0) {
    return list;
  }

  return list.map((w) => ({
    ...w,
    days: (w.days || []).map((d) => ({
      ...d,
      sessions: (d.sessions || []).map((s) => {
        if (s.pending) return s;
        const shouldScrub =
          scrubWholeSheet || isLegacyTemplateSession(s, activeSiglas, activeSubjectsNorm);
        if (!shouldScrub) return s;
        return {
          ...s,
          status: '',
          activity: '',
          questions: '',
          questionsNum: 0,
          time: '',
          timeMinutes: 0,
          checked: false,
          isTemplateScrubbed: true
        };
      })
    }))
  }));
}

/**
 * Estende as semanas do Plano de Estudos até a meta configurada (até 192 semanas),
 * preservando integralmente as semanas existentes da planilha (ex.: 1–30) e gerando
 * dinamicamente semanas adicionais sincronizadas com "Ajustar meta" + edições locais.
 */
export function extendPlanWeeksToGoal(sheetWeeks = [], goalData = null, extendedSessionsMap = {}) {
  const DAY_MS = 24 * 60 * 60 * 1000;
  const DAY_NAMES = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo'];

  const sheetMap = new Map();
  let maxSheetWeek = 0;
  let anchorFromSheetMs = null;

  for (const w of sheetWeeks || []) {
    const wNum = Number(w.weekNum);
    if (!Number.isInteger(wNum) || wNum < 1 || wNum > MAX_GOAL_WEEKS) continue;
    sheetMap.set(wNum, {
      ...w,
      phase: Math.ceil(wNum / 10),
      isExtended: false
    });
    if (wNum > maxSheetWeek) maxSheetWeek = wNum;
    const firstDate = w.days?.[0]?.parsedDate;
    if (firstDate instanceof Date && !Number.isNaN(firstDate.getTime())) {
      const mondayUtc = Date.UTC(firstDate.getFullYear(), firstDate.getMonth(), firstDate.getDate());
      anchorFromSheetMs = mondayUtc - (wNum - 1) * 7 * DAY_MS;
    }
  }

  const goal = goalData?.goal || null;
  const goalTarget = Math.min(
    MAX_GOAL_WEEKS,
    Math.max(0, Math.round(Number(goal?.targetWeeks) || 0))
  );

  const totalWeeks = Math.min(MAX_GOAL_WEEKS, Math.max(maxSheetWeek, goalTarget));
  if (totalWeeks === 0) return [];

  const startMs = parseISODateUTC(goal?.startDate) ?? anchorFromSheetMs ?? Date.UTC(2026, 11, 28);
  const daysPerWeek = Math.max(1, Math.min(7, Math.round(Number(goal?.daysPerWeek) || 6)));
  const activeQuestionGoal =
    (typeof window !== 'undefined' && window.ESTUDO_CONFIG?.questionGoal) || null;
  const fallbackQuestions = Math.max(0, Math.round(Number(goalData?.counts?.avgQuestionsPerBlock) || 20));
  const resolveSuggestedQ = (weekNum, dOffset, sessionsInDay) => {
    if (activeQuestionGoal) {
      return computeSessionQuestionTarget({
        questionGoal: activeQuestionGoal,
        weekNum,
        dayKey: QUESTION_DAY_KEYS[dOffset] || 'seg',
        sessionsInDay
      });
    }
    return fallbackQuestions;
  };
  const blockMins = Math.max(15, Math.round(Number(goal?.blockMinutes ?? goal?.minutesPerBlock) || 75));
  const estTimeStr = formatMinutesHHMM(blockMins);

  const schedByWeekNum = new Map();
  for (const sw of goalData?.weeklySchedule || []) {
    if (Number.isInteger(sw.weekNum)) {
      schedByWeekNum.set(sw.weekNum, sw);
    }
  }

  const overrides =
    extendedSessionsMap && typeof extendedSessionsMap === 'object' ? extendedSessionsMap : {};

  const isEnxuto = goal?.structureMode === 'enxuto';
  const result = [];
  for (let w = 1; w <= totalWeeks; w++) {
    const schedWeek = schedByWeekNum.get(w);
    const weekBlocks = Array.isArray(schedWeek?.blocks) ? schedWeek.blocks : [];

    // Distribui blocos sugeridos da semana pelos dias úteis da meta (até 6 sessões/dia)
    const dayBuckets = Array.from({ length: 7 }, () => []);
    if (weekBlocks.length > 0) {
      for (let i = 0; i < weekBlocks.length; i++) {
        const dIdx = i % daysPerWeek;
        if (dayBuckets[dIdx].length < 6) {
          dayBuckets[dIdx].push(weekBlocks[i]);
        }
      }
    }

    if (sheetMap.has(w)) {
      const sw = sheetMap.get(w);
      const hasRealContent = (sw.days || []).some((d) =>
        (d.sessions || []).some((s) => (!s.isSuggested && Boolean(s.activity)) || s.checked || s.pending)
      );
      if (!hasRealContent && weekBlocks.length > 0) {
        const hydratedDays = (sw.days || []).map((d, dOffset) => {
          const suggestedList = dayBuckets[dOffset] || [];
          const sessions = (d.sessions || []).map((s, sIdx) => {
            const suggestedBlock = suggestedList[sIdx];
            if (!suggestedBlock) return s;
            const blkTag = !isEnxuto && suggestedBlock.bloco ? ` (Bloco ${suggestedBlock.bloco})` : '';
            const revPrefix = suggestedBlock.isCommonReview ? '[Revisão] ' : '';
            const qVal = resolveSuggestedQ(w, dOffset, Math.max(1, suggestedList.length));
            return {
              ...s,
              isSuggested: true,
              status: 'Sugerida',
              activity: `${revPrefix}${suggestedBlock.sigla} — ${suggestedBlock.filtro}${blkTag}`,
              questions: qVal > 0 ? String(qVal) : '0',
              time: estTimeStr,
              questionsNum: qVal,
              timeMinutes: blockMins,
              priority: suggestedBlock.priority || 'media',
              priorityCode: suggestedBlock.priorityCode || 'P2',
              origin: suggestedBlock.origin || '',
              isCommonReview: Boolean(suggestedBlock.isCommonReview)
            };
          });
          return { ...d, sessions };
        });
        result.push({ ...sw, days: hydratedDays });
      } else {
        result.push(sw);
      }
      continue;
    }

    const days = DAY_NAMES.map((dayName, dOffset) => {
      const dateMs = startMs + ((w - 1) * 7 + dOffset) * DAY_MS;
      const dateStr = formatDateBRFromMs(dateMs);
      const parsedDate = parseDateBR(dateStr);
      const suggestedList = dayBuckets[dOffset];

      const sessions = [];
      for (let sNum = 1; sNum <= 6; sNum++) {
        const extKey = `w${w}:d${dOffset}:s${sNum}`;
        const hasOverride = Object.prototype.hasOwnProperty.call(overrides, extKey);
        const saved = hasOverride ? overrides[extKey] : null;
        const suggestedBlock = !hasOverride ? suggestedList[sNum - 1] : null;

        let activity = '';
        let questions = '';
        let time = '';
        let checked = false;
        let isSuggested = false;

        if (saved) {
          activity = String(saved.activity || '');
          questions = String(saved.questions || '');
          time = String(saved.time || '');
          checked = Boolean(saved.checked);
        } else if (suggestedBlock) {
          const blkTag = !isEnxuto && suggestedBlock.bloco ? ` (Bloco ${suggestedBlock.bloco})` : '';
          const revPrefix = suggestedBlock.isCommonReview ? '[Revisão] ' : '';
          activity = `${revPrefix}${suggestedBlock.sigla} — ${suggestedBlock.filtro}${blkTag}`;
          const qVal = resolveSuggestedQ(w, dOffset, Math.max(1, suggestedList.length));
          questions = qVal > 0 ? String(qVal) : '0';
          time = estTimeStr;
          checked = false;
          isSuggested = true;
        }

        const status = checked
          ? 'Missão Cumprida'
          : activity
            ? isSuggested
              ? 'Sugerida'
              : 'Em andamento'
            : '';

        sessions.push({
          sessionNum: sNum,
          sheetName: 'Plano Estendido (Local)',
          isExtended: true,
          isSuggested,
          extendedKey: extKey,
          colIndex: dOffset,
          rows: null,
          status,
          activity,
          questions,
          priority: suggestedBlock?.priority || '',
          priorityCode: suggestedBlock?.priorityCode || '',
          origin: suggestedBlock?.origin || '',
          isCommonReview: Boolean(suggestedBlock?.isCommonReview),
          questionsNum: parseIntBR(questions),
          time,
          timeMinutes: parseDurationMinutes(time),
          checked,
          pending: false
        });
      }

      return {
        dayIndex: dOffset,
        dayName,
        colIndex: dOffset,
        date: dateStr,
        parsedDate,
        sessions
      };
    });

    result.push({
      weekNum: w,
      phase: Math.ceil(w / 10),
      sheetName: 'Plano Estendido (Local)',
      isExtended: true,
      label: `Semana ${String(w).padStart(2, '0')}`,
      days
    });
  }

  return result;
}
