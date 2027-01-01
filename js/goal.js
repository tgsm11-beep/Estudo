import {
  buildTopicBaseMetaKey,
  buildTopicMetaKey,
  computePriorityTierCoverage,
  resolveItemMeta,
  resolveSubjectMeta
} from './priority.js';

const DAY_MS = 24 * 60 * 60 * 1000;

export const GOAL_DEFAULTS = {
  startDate: '2026-12-28',
  targetWeeks: 16,
  daysPerWeek: 6,
  hoursPerDay: 3,
  minutesPerQuestion: 3,
  structureMode: 'completo', // 'completo' (A, B e C) | 'enxuto' (1 bloco por tópico)
  blockMinutes: 75,          // Tempo médio por bloco (min): 45, 60, 75, 90...
  autoWeeks: false           // Ajustar semanas automaticamente pelo tempo diário
};

export const MAX_GOAL_WEEKS = 192;

export const GOAL_WEEK_PRESETS = [8, 12, 16, 20, 24, 48];

export const BLOCK_MINUTE_PRESETS = [45, 60, 75, 90];

export const BLOCKS_LEGEND = [
  {
    key: 'A',
    label: 'Bloco A',
    badgeTone: 'info',
    role: 'Núcleo / lei seca, conceitos centrais e recorte principal do tópico.',
    whatToLog: 'Questões essenciais do núcleo teórico e literalidade legal.',
    whenToUse: 'Primeiro contato com o tópico no Ciclo 1.'
  },
  {
    key: 'B',
    label: 'Bloco B',
    badgeTone: 'neutral',
    role: 'Complemento / jurisprudência, súmulas, doutrina ou recorte extra.',
    whatToLog: 'Questões de jurisprudência, súmulas, doutrina e aprofundamento.',
    whenToUse: 'Consolidação intermediária após concluir o núcleo.'
  },
  {
    key: 'C',
    label: 'Bloco C',
    badgeTone: 'warning',
    role: 'Ajuste fino / questões mistas, pegadinhas, simulados e revisão de erros.',
    whatToLog: 'Baterias mistas, exceções, pegadinhas de banca e caderno de erros.',
    whenToUse: 'Reta final, revisão de alto rendimento e fechamento de lacunas.'
  },
  {
    key: 'ENXUTO',
    label: 'Enxuto',
    badgeTone: 'success',
    role: '1 bloco único consolidado (ideal para carga reduzida, ex.: 1h/dia, ou revisão rápida).',
    whatToLog: 'Todas as questões do tópico reunidas em um único bloco por ciclo.',
    whenToUse: 'Rotina enxuta (1h/dia), pós-edital curto ou revisão acelerada.'
  }
];

function clamp(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function normalizeStructureMode(raw) {
  const v = String(raw || '').trim().toLowerCase();
  if (v === 'enxuto' || v === 'single' || v === '1') return 'enxuto';
  return 'completo';
}

export function normalizeStudyGoal(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const startDate =
    typeof src.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(src.startDate.trim())
      ? src.startDate.trim()
      : GOAL_DEFAULTS.startDate;

  const rawBlockMinutes = src.blockMinutes ?? src.minutesPerBlock;
  const blockMinutes = Math.round(clamp(rawBlockMinutes, 15, 240, GOAL_DEFAULTS.blockMinutes));

  return {
    startDate,
    targetWeeks: Math.round(clamp(src.targetWeeks, 1, MAX_GOAL_WEEKS, GOAL_DEFAULTS.targetWeeks)),
    daysPerWeek: Math.round(clamp(src.daysPerWeek, 1, 7, GOAL_DEFAULTS.daysPerWeek)),
    hoursPerDay: Math.round(clamp(src.hoursPerDay, 0.5, 16, GOAL_DEFAULTS.hoursPerDay) * 10) / 10,
    minutesPerQuestion:
      Math.round(clamp(src.minutesPerQuestion, 1, 15, GOAL_DEFAULTS.minutesPerQuestion) * 10) / 10,
    structureMode: normalizeStructureMode(src.structureMode ?? src.blocksMode),
    blockMinutes,
    minutesPerBlock: blockMinutes,
    autoWeeks: Boolean(src.autoWeeks)
  };
}

export function parseISODateUTC(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const ms = Date.UTC(y, mo - 1, d);
  return Number.isFinite(ms) ? ms : null;
}

function toUtcMidnight(dateObj) {
  if (!(dateObj instanceof Date) || Number.isNaN(dateObj.getTime())) return null;
  return Date.UTC(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate());
}

export function formatDateBRFromMs(ms) {
  if (!Number.isFinite(ms)) return '—';
  const d = new Date(ms);
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = d.getUTCFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

export function formatShortDateBRFromMs(ms) {
  if (!Number.isFinite(ms)) return '—';
  const d = new Date(ms);
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}`;
}

/**
 * Intercala blocos restantes por matéria usando chave (i + 0.5) / n para distribuir
 * proporcionalmente todas as disciplinas ao longo das semanas do plano.
 */
function interleaveBySubject(items, subjectTieBreakerMap = null) {
  const groups = new Map();
  for (const item of items) {
    if (!groups.has(item.sigla)) groups.set(item.sigla, []);
    groups.get(item.sigla).push(item);
  }

  const scored = [];
  for (const [sigla, list] of groups.entries()) {
    const n = list.length;
    const stats = subjectTieBreakerMap ? subjectTieBreakerMap.get(sigla) : null;
    const coveragePct = stats ? stats.pctDone : 100;
    const errorRate = stats ? stats.errorRate : 0;
    const origOrder = stats ? stats.origOrder : (list[0]?.rowNumber ?? 0);
    list.forEach((item, idx) => {
      scored.push({
        item,
        key: (idx + 0.5) / n,
        groupSize: n,
        coveragePct,
        errorRate,
        origOrder
      });
    });
  }

  scored.sort((a, b) => {
    if (Math.abs(a.key - b.key) > 1e-9) return a.key - b.key;
    if (subjectTieBreakerMap) {
      if (Math.abs(a.coveragePct - b.coveragePct) > 0.05) return a.coveragePct - b.coveragePct;
      if (Math.abs(b.errorRate - a.errorRate) > 0.05) return b.errorRate - a.errorRate;
      if (a.origOrder !== b.origOrder) return a.origOrder - b.origOrder;
    }
    if (b.groupSize !== a.groupSize) return b.groupSize - a.groupSize;
    return a.item.rowNumber - b.item.rowNumber;
  });

  return scored.map((s) => s.item);
}

/**
 * Ordenação ponderada transparente:
 *  1) Faixa de incidência do preset (P1 peso 5 -> P2 peso 3 -> P3 peso 1)
 *  2) Desempate por menor cobertura (%) e maior taxa de erros
 *  3) Ordem original do edital (intercalando disciplinas dentro de cada faixa)
 */
function interleaveByPriorityAndSubject(items, priorityMeta = {}, subjectTieBreakerMap = null) {
  const buckets = { alta: [], media: [], baixa: [] };
  for (const item of items || []) {
    const meta = resolveItemMeta(priorityMeta, item);
    const enriched = {
      ...item,
      priority: meta.key,
      priorityCode: meta.code,
      priorityWeight: meta.weight,
      origin: meta.origin || item.origin || ''
    };
    (buckets[meta.key] || buckets.media).push(enriched);
  }

  return [
    ...interleaveBySubject(buckets.alta, subjectTieBreakerMap),
    ...interleaveBySubject(buckets.media, subjectTieBreakerMap),
    ...interleaveBySubject(buckets.baixa, subjectTieBreakerMap)
  ];
}

/**
 * Calcula o avanço e o ritmo semanal necessário em tópicos/filtros para fechar o edital.
 */
export function calcularMetaEdital(totalTopicosEdital, topicosEstudados, goal, today = new Date()) {
  const start = new Date(`${goal.startDate}T00:00:00`);
  const msDay = 24 * 60 * 60 * 1000;

  const targetWeeks = Math.max(1, Number(goal.targetWeeks) || 12);
  const totalDays = targetWeeks * 7;
  const elapsedDays = Math.max(0, Math.floor((today - start) / msDay));
  const remainingDays = Math.max(1, totalDays - elapsedDays);
  const remainingWeeks = remainingDays / 7;

  const faltamTopicos = Math.max(0, totalTopicosEdital - topicosEstudados);
  const pctConcluido = totalTopicosEdital > 0 ? (topicosEstudados / totalTopicosEdital) * 100 : 0;
  const topicosPorSemana = faltamTopicos / remainingWeeks;

  return {
    totalTopicosEdital,
    topicosEstudados,
    faltamTopicos,
    pctConcluido,
    remainingDays,
    remainingWeeks,
    topicosPorSemana
  };
}

/**
 * Calcula métricas de prazo, ritmo necessário, viabilidade de horas,
 * cobertura restante por matéria e cronograma semanal sugerido.
 */
export function computeStudyGoal(
  analytics,
  rawGoal,
  semFiltroMap = {},
  today = new Date(),
  options = {}
) {
  const priorityMeta = options?.priorityMeta || {};
  const sortMode = options?.sortMode === 'weighted' ? 'weighted' : 'edital';
  const newStudyFocus = options?.newStudyFocus?.active ? options.newStudyFocus : null;
  const baseGoal = normalizeStudyGoal(rawGoal);
  const todayMs = toUtcMidnight(today) ?? toUtcMidnight(new Date());
  const startMs = parseISODateUTC(baseGoal.startDate) ?? todayMs;

  const allItems = analytics?.rawEnrichedItems || analytics?.enrichedItems || [];
  const sfMap = semFiltroMap || {};
  const rawEligible = allItems.filter((item) => {
    const isSemFiltro = Boolean(sfMap[`${item.sigla}:${item.bloco}`]);
    return item.cycleCount > 0 || !isSemFiltro;
  });

  // Estatísticas reais da planilha para confirmação ao reduzir de Completo -> Enxuto
  let sheetBCTotal = 0;
  let sheetBCWithHistory = 0;
  let sheetBCEmpty = 0;
  for (const it of allItems) {
    if (it.bloco === 'B' || it.bloco === 'C') {
      sheetBCTotal += 1;
      if (it.cycleCount > 0) sheetBCWithHistory += 1;
      else sheetBCEmpty += 1;
    }
  }

  // Aplica a estrutura selecionada ('enxuto' = 1 bloco por tópico | 'completo' = Blocos A, B e C)
  let eligibleItems = rawEligible;
  if (baseGoal.structureMode === 'enxuto') {
    const byTopic = new Map();
    for (const item of rawEligible) {
      const key = `${item.sigla}::${item.filtro}`;
      if (!byTopic.has(key)) byTopic.set(key, []);
      byTopic.get(key).push(item);
    }
    eligibleItems = [];
    for (const list of byTopic.values()) {
      const started = list.find((it) => it.cycleCount > 0);
      const primary = started || list.find((it) => it.bloco === 'A') || list[0];
      if (primary) eligibleItems.push(primary);
    }
  } else if (baseGoal.structureMode === 'completo' && rawEligible.length > 0 && sheetBCTotal === 0) {
    // Planilha atual está no modo enxuto (só Bloco A): projeta Blocos B e C para prévia/ritmo real
    const expanded = [];
    let synthRow = 950000;
    for (const item of rawEligible) {
      expanded.push(item);
      for (const extraBk of ['B', 'C']) {
        synthRow += 1;
        expanded.push({
          ...item,
          id: `${item.id || item.rowNumber}-proj-${extraBk}`,
          rowNumber: synthRow,
          bloco: extraBk,
          cycleCount: 0,
          cycleList: [],
          projected: true
        });
      }
    }
    eligibleItems = expanded;
  }

  const startedItems = [];
  const remainingItems = [];
  let doneSinceStart = 0;
  let firstCycleQSum = 0;
  let firstCycleQCount = 0;

  for (const item of eligibleItems) {
    if (item.cycleCount > 0) {
      startedItems.push(item);
      const firstCycle = item.cycleList?.[0];
      if (firstCycle && firstCycle.total > 0) {
        firstCycleQSum += firstCycle.total;
        firstCycleQCount += 1;
      }
      const firstMs = toUtcMidnight(firstCycle?.parsedDate);
      if (firstMs !== null && firstMs >= startMs) {
        doneSinceStart += 1;
      }
    } else {
      remainingItems.push(item);
    }
  }

  const totalBlocks = eligibleItems.length;
  const startedBlocks = startedItems.length;
  const remainingBlocks = remainingItems.length;

  const configuredBaseQ =
    typeof window !== 'undefined' && window.ESTUDO_CONFIG?.questionGoal
      ? window.ESTUDO_CONFIG.questionGoal.baseMode === 'none'
        ? 0
        : window.ESTUDO_CONFIG.questionGoal.baseMode === 'weekly'
          ? Math.round((Number(window.ESTUDO_CONFIG.questionGoal.baseValue) || 0) / Math.max(1, g.daysPerWeek))
          : Number(window.ESTUDO_CONFIG.questionGoal.baseValue)
      : null;
  const fallbackQPerBlock =
    configuredBaseQ !== null && Number.isFinite(configuredBaseQ) ? Math.max(0, configuredBaseQ) : 20;
  const avgQuestionsPerBlock =
    firstCycleQCount > 0 ? firstCycleQSum / firstCycleQCount : fallbackQPerBlock;

  const remainingQuestionsEst = Math.round(remainingBlocks * avgQuestionsPerBlock);
  const reviewQueue = analytics?.review?.queue || [];
  const reviewQuestionsEst = Math.round(
    reviewQueue.reduce(
      (sum, item) => sum + (item.latestCycle?.total > 0 ? item.latestCycle.total : avgQuestionsPerBlock),
      0
    )
  );

  // Horas estimadas para novos blocos C1 vinculadas a blockMinutes / minutesPerBlock
  const hoursForNew = (remainingBlocks * baseGoal.blockMinutes) / 60;
  const hoursForReview = (reviewQuestionsEst * baseGoal.minutesPerQuestion) / 60;
  const hoursNeeded = hoursForNew + hoursForReview;

  const hoursPerWeekBudget = baseGoal.daysPerWeek * baseGoal.hoursPerDay;
  const suggestedWeeks =
    hoursPerWeekBudget > 0
      ? Math.min(MAX_GOAL_WEEKS, Math.max(1, Math.ceil(hoursNeeded / (hoursPerWeekBudget * 0.9))))
      : baseGoal.targetWeeks;

  // Se "Ajustar semanas automaticamente pelo tempo diário" estiver ativo, adota suggestedWeeks (até 192 sem.)
  const goal = {
    ...baseGoal,
    targetWeeks:
      baseGoal.autoWeeks && remainingBlocks > 0 ? suggestedWeeks : baseGoal.targetWeeks
  };

  const totalDays = goal.targetWeeks * 7;
  const endMs = startMs + (totalDays - 1) * DAY_MS;

  let timeStatus = 'active'; // 'before_start' | 'active' | 'ended'
  let currentWeek = 1;
  let daysRemaining = totalDays;
  let daysUntilStart = 0;
  let elapsedFraction = 0;

  if (todayMs < startMs) {
    timeStatus = 'before_start';
    currentWeek = 0;
    daysUntilStart = Math.max(1, Math.round((startMs - todayMs) / DAY_MS));
    daysRemaining = totalDays;
    elapsedFraction = 0;
  } else if (todayMs > endMs) {
    timeStatus = 'ended';
    currentWeek = goal.targetWeeks;
    daysRemaining = 0;
    elapsedFraction = 1;
  } else {
    timeStatus = 'active';
    const elapsedDays = Math.floor((todayMs - startMs) / DAY_MS);
    currentWeek = Math.min(goal.targetWeeks, Math.floor(elapsedDays / 7) + 1);
    daysRemaining = Math.max(1, Math.floor((endMs - todayMs) / DAY_MS) + 1);
    elapsedFraction = Math.min(1, Math.max(0, (elapsedDays + 1) / totalDays));
  }

  const weeksRemaining = daysRemaining > 0 ? daysRemaining / 7 : 0;
  const studyDaysRemaining =
    daysRemaining > 0 ? Math.max(1, Math.round(weeksRemaining * goal.daysPerWeek)) : 0;
  const hoursAvailable = studyDaysRemaining * goal.hoursPerDay;

  const baselineToClose = remainingBlocks + doneSinceStart;
  const expectedDone = baselineToClose * elapsedFraction;
  const paceDelta = doneSinceStart - expectedDone;

  const overallPct = totalBlocks > 0 ? (startedBlocks / totalBlocks) * 100 : 100;
  const windowDonePct = baselineToClose > 0 ? (doneSinceStart / baselineToClose) * 100 : 100;
  const windowExpectedPct = elapsedFraction * 100;

  const utilization =
    hoursAvailable > 0 ? hoursNeeded / hoursAvailable : hoursNeeded > 0 ? Infinity : 0;

  const effectiveWeeks = weeksRemaining > 0 ? Math.max(1 / 7, weeksRemaining) : 0;
  const blocksPerWeek = effectiveWeeks > 0 ? remainingBlocks / effectiveWeeks : remainingBlocks;
  const blocksPerStudyDay =
    studyDaysRemaining > 0 ? remainingBlocks / studyDaysRemaining : remainingBlocks;
  const questionsPerWeek =
    effectiveWeeks > 0
      ? (remainingQuestionsEst + reviewQuestionsEst) / effectiveWeeks
      : remainingQuestionsEst + reviewQuestionsEst;

  let feasibility;
  if (remainingBlocks === 0) {
    feasibility = {
      code: 'closed',
      label: 'Edital fechado',
      tone: 'success',
      detail: 'Todos os blocos com filtro do edital já foram iniciados no Ciclo 1.'
    };
  } else if (timeStatus === 'ended') {
    feasibility = {
      code: 'expired',
      label: 'Prazo encerrado',
      tone: 'danger',
      detail: `O prazo terminou em ${formatDateBRFromMs(endMs)} com ${remainingBlocks} bloco${remainingBlocks === 1 ? '' : 's'} pendente${remainingBlocks === 1 ? '' : 's'}. Ajuste a meta para replanejar.`
    };
  } else if (utilization <= 0.85) {
    feasibility = {
      code: 'comfortable',
      label: 'Ritmo confortável',
      tone: 'success',
      detail: `Carga estimada usa ${Math.round(utilization * 100)}% do tempo disponível, com folga para revisões e simulados.`
    };
  } else if (utilization <= 1.0) {
    feasibility = {
      code: 'tight',
      label: 'Ritmo ajustado',
      tone: 'warning',
      detail: `Carga estimada usa ${Math.round(utilization * 100)}% do tempo disponível. Viável mantendo constância diária.`
    };
  } else {
    feasibility = {
      code: 'over',
      label: 'Acima da capacidade',
      tone: 'danger',
      detail: `Carga estimada excede o tempo disponível (${Math.round(utilization * 100)}%). Sugestão: ${suggestedWeeks} semanas ou aumentar horas/dia.`
    };
  }

  const totalTopicosEdital = analytics?.kpis?.filtrosTotal ?? 0;
  const topicosEstudados = analytics?.kpis?.filtrosIniciados ?? 0;
  const edital = calcularMetaEdital(totalTopicosEdital, topicosEstudados, goal, today);

  // Cobertura restante por matéria (tópicos, blocos e taxa de erros para desempate transparente)
  const subjectMap = new Map();
  let subjectOrderCounter = 0;
  for (const item of eligibleItems) {
    if (!subjectMap.has(item.sigla)) {
      subjectMap.set(item.sigla, {
        sigla: item.sigla,
        materia: item.materia,
        origOrder: subjectOrderCounter++,
        totalBlocks: 0,
        startedBlocks: 0,
        remainingBlocks: 0,
        totalQuestions: 0,
        totalErrors: 0,
        _topicsTotal: new Set(),
        _topicsStarted: new Set()
      });
    }
    const entry = subjectMap.get(item.sigla);
    entry.totalBlocks += 1;
    entry.totalQuestions += Number(item.totals?.total) || 0;
    entry.totalErrors += Number(item.totals?.erros) || 0;
    entry._topicsTotal.add(item.filtro);
    if (item.cycleCount > 0) {
      entry.startedBlocks += 1;
      entry._topicsStarted.add(item.filtro);
    } else {
      entry.remainingBlocks += 1;
    }
  }

  const priorityCoverage = computePriorityTierCoverage(eligibleItems, priorityMeta, goal.blockMinutes);

  const subjectTieBreakerMap = new Map();
  const bySubject = [...subjectMap.values()]
    .map((s) => {
      const totalTopics = s._topicsTotal.size;
      const startedTopics = s._topicsStarted.size;
      const remainingTopics = Math.max(0, totalTopics - startedTopics);
      const subjPrio = resolveSubjectMeta(priorityMeta, s.materia, s.sigla);
      const pctDone = s.totalBlocks > 0 ? (s.startedBlocks / s.totalBlocks) * 100 : 100;
      const errorRate = s.totalQuestions > 0 ? (s.totalErrors / s.totalQuestions) * 100 : 0;
      const row = {
        sigla: s.sigla,
        materia: s.materia,
        origOrder: s.origOrder,
        priority: subjPrio.key,
        priorityCode: subjPrio.code,
        priorityWeight: subjPrio.weight,
        priorityTone: subjPrio.tone,
        totalBlocks: s.totalBlocks,
        startedBlocks: s.startedBlocks,
        remainingBlocks: s.remainingBlocks,
        totalTopics,
        startedTopics,
        remainingTopics,
        pctDone,
        errorRate,
        blocksPerWeek: effectiveWeeks > 0 ? s.remainingBlocks / effectiveWeeks : s.remainingBlocks,
        topicsPerWeek: edital.remainingWeeks > 0 ? remainingTopics / edital.remainingWeeks : remainingTopics
      };
      subjectTieBreakerMap.set(s.sigla, row);
      return row;
    })
    .sort((a, b) => {
      if (sortMode === 'weighted') {
        if (b.priorityWeight !== a.priorityWeight) return b.priorityWeight - a.priorityWeight;
        if (Math.abs(a.pctDone - b.pctDone) > 0.05) return a.pctDone - b.pctDone;
        if (Math.abs(b.errorRate - a.errorRate) > 0.05) return b.errorRate - a.errorRate;
        return a.origOrder - b.origOrder;
      }
      return b.remainingBlocks - a.remainingBlocks || a.origOrder - b.origOrder;
    });

  // Prepara lista de blocos a distribuir (suporta Modo Estudo Novo + revisão de comuns fracos)
  const newKeySet = new Set(newStudyFocus?.newTopicKeys || []);
  const weakKeySet = new Set(newStudyFocus?.weakCommonKeys || []);
  let schedulePool = remainingItems.map((it) => {
    const meta = resolveItemMeta(priorityMeta, it);
    return {
      ...it,
      priority: meta.key,
      priorityCode: meta.code,
      priorityWeight: meta.weight,
      origin: meta.origin || '',
      isCommonReview: false
    };
  });

  let newStudyFocusSummary = null;
  if (newStudyFocus) {
    const matchesKeySet = (item, set) => {
      const k1 = buildTopicMetaKey(item.materiaRaw || item.materia, item.filtro);
      const k2 = buildTopicBaseMetaKey(item.materiaRaw || item.materia, item.filtro);
      return set.has(k1) || set.has(k2);
    };

    const onlyNewBlocks = schedulePool.filter(
      (it) => it.origin === 'novo' || (newKeySet.size > 0 && matchesKeySet(it, newKeySet))
    );

    const seenReviewTopics = new Set();
    const weakReviewBlocks = [];
    for (const it of eligibleItems) {
      const meta = resolveItemMeta(priorityMeta, it);
      const isWeakKey = weakKeySet.size > 0 && matchesKeySet(it, weakKeySet);
      const isCommonLow =
        meta.origin === 'comum' &&
        it.cycleCount > 0 &&
        it.totals?.aproveitamento !== null &&
        it.totals?.aproveitamento < 85;
      if (!isWeakKey && !isCommonLow) continue;

      const tUid = `${it.sigla}::${it.filtro}`;
      if (seenReviewTopics.has(tUid)) continue;
      seenReviewTopics.add(tUid);
      weakReviewBlocks.push({
        ...it,
        priority: meta.key,
        priorityCode: meta.code,
        priorityWeight: meta.weight,
        origin: 'comum',
        isCommonReview: true
      });
    }

    schedulePool = [...onlyNewBlocks, ...weakReviewBlocks];
    newStudyFocusSummary = {
      active: true,
      label: newStudyFocus.label || 'Plano Estudo Novo',
      newBlocksCount: onlyNewBlocks.length,
      weakReviewCount: weakReviewBlocks.length,
      totalPoolCount: schedulePool.length,
      estimatedHours: (schedulePool.length * goal.blockMinutes) / 60
    };
  }

  // Cronograma semanal sugerido (distribui os blocos não iniciados nas semanas restantes)
  const weeklySchedule = [];
  if (schedulePool.length > 0) {
    const ordered =
      sortMode === 'weighted'
        ? interleaveByPriorityAndSubject(schedulePool, priorityMeta, subjectTieBreakerMap)
        : interleaveBySubject(schedulePool);
    const startWeekNum = timeStatus === 'active' ? currentWeek : 1;
    const totalSchedWeeks =
      timeStatus === 'active'
        ? Math.max(1, goal.targetWeeks - currentWeek + 1)
        : goal.targetWeeks;
    const basePerWeek = Math.floor(ordered.length / totalSchedWeeks);
    const extra = ordered.length % totalSchedWeeks;

    let cursor = 0;
    for (let idx = 0; idx < totalSchedWeeks; idx++) {
      const count = basePerWeek + (idx < extra ? 1 : 0);
      const slice = ordered.slice(cursor, cursor + count);
      cursor += count;
      const weekNum = startWeekNum + idx;
      const weekStartMs =
        timeStatus === 'ended'
          ? todayMs + idx * 7 * DAY_MS
          : startMs + (weekNum - 1) * 7 * DAY_MS;
      const weekEndMs = weekStartMs + 6 * DAY_MS;

      const subjectsCount = new Map();
      for (const b of slice) {
        subjectsCount.set(b.sigla, (subjectsCount.get(b.sigla) || 0) + 1);
      }

      weeklySchedule.push({
        weekNum,
        label: timeStatus === 'ended' ? `Semana +${idx + 1}` : `Semana ${weekNum}`,
        dateRange: `${formatShortDateBRFromMs(weekStartMs)} – ${formatShortDateBRFromMs(weekEndMs)}`,
        startMs: weekStartMs,
        endMs: weekEndMs,
        isCurrent:
          (timeStatus === 'active' && weekNum === currentWeek) ||
          (timeStatus === 'before_start' && idx === 0) ||
          (timeStatus === 'ended' && idx === 0),
        blocks: slice,
        estimatedQuestions: Math.round(slice.length * avgQuestionsPerBlock),
        estimatedHours: (slice.length * goal.blockMinutes) / 60,
        subjectBadges: [...subjectsCount.entries()].sort((a, b) => b[1] - a[1])
      });
    }
  }

  return {
    goal,
    edital,
    sortMode,
    priorityCoverage,
    newStudyFocusSummary,
    structure: {
      mode: goal.structureMode,
      label: goal.structureMode === 'enxuto' ? 'Enxuto (1 bloco/tóp)' : 'Padrão (Blocos A, B e C)',
      blockMinutes: goal.blockMinutes,
      sheetBlocksTotal: rawEligible.length,
      sheetBCTotal,
      sheetBCWithHistory,
      sheetBCEmpty
    },
    timeline: {
      startMs,
      endMs,
      todayMs,
      startDateBR: formatDateBRFromMs(startMs),
      endDateBR: formatDateBRFromMs(endMs),
      timeStatus,
      currentWeek,
      daysUntilStart,
      daysRemaining,
      weeksRemaining,
      studyDaysRemaining,
      elapsedFraction
    },
    counts: {
      totalBlocks,
      startedBlocks,
      remainingBlocks,
      doneSinceStart,
      baselineToClose,
      expectedDone,
      paceDelta,
      overallPct,
      windowDonePct,
      windowExpectedPct,
      avgQuestionsPerBlock,
      remainingQuestionsEst,
      reviewQuestionsEst,
      reviewQueueCount: reviewQueue.length
    },
    pace: {
      blocksPerWeek,
      blocksPerStudyDay,
      questionsPerWeek,
      hoursPerWeekBudget,
      hoursAvailable,
      hoursForNew,
      hoursForReview,
      hoursNeeded,
      utilization,
      suggestedWeeks
    },
    feasibility,
    bySubject,
    weeklySchedule
  };
}

/**
 * Consolida os lançamentos diários de horas executadas comparando com:
 *  - Horas estimadas e horas disponíveis da aba "Meta & Ritmo"
 *  - Meta semanal (dias/sem × horas/dia) e saldo da semana atual (Seg–Dom)
 */
export function computeHoursLogSummary(entries = [], goalData = null, today = new Date()) {
  const list = Array.isArray(entries) ? entries : [];
  const todayMs = toUtcMidnight(today) ?? toUtcMidnight(new Date());
  const todayDate = new Date(todayMs);
  // Semana civil atual: Segunda (0) até Domingo (6)
  const dow = todayDate.getUTCDay(); // 0=Dom..6=Sáb
  const offsetFromMonday = dow === 0 ? 6 : dow - 1;
  const weekStartMs = todayMs - offsetFromMonday * DAY_MS;
  const weekEndMs = weekStartMs + 6 * DAY_MS;

  let totalMinutes = 0;
  let weekMinutes = 0;
  let todayMinutes = 0;
  let pendingCount = 0;
  const typeMinutesMap = new Map();

  const sortedEntries = [...list].sort((a, b) => {
    const da = String(a.date || '');
    const db = String(b.date || '');
    if (da !== db) return db.localeCompare(da);
    return String(b.criadoEm || '').localeCompare(String(a.criadoEm || ''));
  });

  for (const item of sortedEntries) {
    const mins = Math.max(0, Number(item.minutos) || Math.round((Number(item.horas) || 0) * 60));
    if (mins <= 0) continue;
    totalMinutes += mins;
    if (item.pendingSync) pendingCount += 1;

    const tipo = String(item.tipo || 'Estudo').trim() || 'Estudo';
    typeMinutesMap.set(tipo, (typeMinutesMap.get(tipo) || 0) + mins);

    const itemMs = parseISODateUTC(item.date);
    if (itemMs !== null) {
      if (itemMs >= weekStartMs && itemMs <= weekEndMs) {
        weekMinutes += mins;
      }
      if (itemMs === todayMs) {
        todayMinutes += mins;
      }
    }
  }

  const totalHours = totalMinutes / 60;
  const weekHours = weekMinutes / 60;
  const todayHours = todayMinutes / 60;

  const estimatedHours = Math.max(0, Number(goalData?.pace?.hoursNeeded) || 0);
  const availableHours = Math.max(0, Number(goalData?.pace?.hoursAvailable) || 0);
  const weeklyTargetHours = Math.max(0, Number(goalData?.pace?.hoursPerWeekBudget) || 0);

  const pctEstimated = estimatedHours > 0 ? (totalHours / estimatedHours) * 100 : 0;
  const pctAvailable = availableHours > 0 ? (totalHours / availableHours) * 100 : 0;
  const weekPct = weeklyTargetHours > 0 ? (weekHours / weeklyTargetHours) * 100 : 0;
  const weekDeltaHours = weekHours - weeklyTargetHours;

  let weekStatus = 'on_track';
  if (weeklyTargetHours > 0) {
    if (weekDeltaHours >= 0.05) weekStatus = 'ahead';
    else if (weekDeltaHours <= -0.05) weekStatus = 'behind';
  }

  const byType = Array.from(typeMinutesMap.entries())
    .map(([tipo, mins]) => ({
      tipo,
      minutos: mins,
      horas: mins / 60,
      pct: totalMinutes > 0 ? (mins / totalMinutes) * 100 : 0
    }))
    .sort((a, b) => b.minutos - a.minutos);

  return {
    entriesCount: sortedEntries.length,
    pendingCount,
    totalMinutes,
    totalHours,
    todayMinutes,
    todayHours,
    estimatedHours,
    availableHours,
    pctEstimated,
    pctAvailable,
    weekStartBR: formatShortDateBRFromMs(weekStartMs),
    weekEndBR: formatShortDateBRFromMs(weekEndMs),
    weekMinutes,
    weekHours,
    weeklyTargetHours,
    weekDeltaHours,
    weekPct,
    weekStatus,
    byType,
    sortedEntries
  };
}
