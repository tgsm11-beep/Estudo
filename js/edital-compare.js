/**
 * Comparador / Cruzamento de Dois Editais (Base A vs. Novo B)
 * Matching normalizado (sem acentos, pontuação, numeração e stopwords) com
 * classificação automática em Comum, Parcial e Estudo Novo (NOVO).
 */

import {
  buildSubjectMetaKey,
  buildTopicMetaKey,
  getPriorityInfo,
  normalizeMetaSubjectKey,
  normalizeMetaTopicKey,
  normalizePriority,
  priorityToWeight,
  resolveItemMeta
} from './priority.js';

export const COMMON_THRESHOLD = 0.72;
export const PARTIAL_THRESHOLD = 0.42;

const PT_STOPWORDS = new Set([
  'a', 'ao', 'aos', 'as', 'ate', 'com', 'como', 'contra', 'da', 'das', 'de', 'do', 'dos',
  'e', 'em', 'entre', 'na', 'nas', 'no', 'nos', 'o', 'os', 'ou', 'para', 'pela', 'pelas',
  'pelo', 'pelos', 'por', 'que', 'se', 'sem', 'sob', 'sobre', 'seu', 'sua', 'seus', 'suas',
  'um', 'uma', 'uns', 'umas', 'art', 'arts', 'artigo', 'artigos', 'lei', 'leis', 'n', 'no',
  'numero', 'disposicoes', 'gerais', 'nocoes', 'introducao', 'teoria', 'geral', 'conceito',
  'conceitos', 'aspectos', 'principais', 'tema', 'topico', 'modulo', 'bloco', 'parte', 'item'
]);

/**
 * Normaliza texto de tópico/matéria para comparação semântica lexical:
 * remove acentos, prefixo "FILTRO 01 -", numeração de edital ("1.2.3", "II -", "a)"),
 * pontuação e stopwords portuguesas.
 */
export function normalizeForComparison(rawText) {
  let text = String(rawText || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  // Remove prefixo "filtro 01 -" ou "bloco a"
  text = text
    .replace(/^\s*filtro\s*0*\d+\s*[-–:|.]\s*/i, '')
    .replace(/\(\s*bloco\s+[abc]\s*\)/gi, ' ')
    .replace(/\s*\[[a-z0-9/]{1,8}\]\s*$/i, ' ');

  // Remove numeração inicial de edital: "1.2.3 -", "1)", "a)", "IV -", "Capítulo 3:"
  text = text
    .replace(/^\s*(?:capitulo|titulo|secao|unidade|modulo)\s+[ivxlcdm0-9]+\s*[-–:.]?\s*/gi, '')
    .replace(/^\s*(?:\d+(?:\.\d+)*|[ivxlcdm]{1,5}|[a-z])\s*[).:\-–]\s+/gi, '')
    .replace(/\b\d+(?:\.\d+){1,4}\b/g, ' ');

  // Remove pontuação e caracteres especiais
  text = text
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const tokens = text ? text.split(' ').filter((w) => w.length > 1 || /^\d+$/.test(w)) : [];
  const significantTokens = tokens.filter((w) => !PT_STOPWORDS.has(w) && w.length > 1);

  return {
    normalized: text,
    tokens,
    significantTokens: significantTokens.length > 0 ? significantTokens : tokens
  };
}

function buildBigrams(str) {
  const clean = String(str || '').replace(/\s+/g, ' ').trim();
  if (clean.length < 2) return clean ? [clean] : [];
  const out = [];
  for (let i = 0; i < clean.length - 1; i++) {
    out.push(clean.slice(i, i + 2));
  }
  return out;
}

function diceCoefficient(strA, strB) {
  if (!strA || !strB) return 0;
  if (strA === strB) return 1;
  const a = buildBigrams(strA);
  const b = buildBigrams(strB);
  if (a.length === 0 || b.length === 0) return 0;

  const counts = new Map();
  for (const bg of a) counts.set(bg, (counts.get(bg) || 0) + 1);
  let matches = 0;
  for (const bg of b) {
    const c = counts.get(bg) || 0;
    if (c > 0) {
      matches++;
      counts.set(bg, c - 1);
    }
  }
  return (2 * matches) / (a.length + b.length);
}

/**
 * Pontuação de similaridade (0..1) entre dois tópicos usando combinação de
 * Jaccard de tokens significativos, Containment (subconjunto) e Dice de bigramas.
 */
export function computeTopicSimilarity(textA, textB, sameSubject = false) {
  const a = typeof textA === 'string' ? normalizeForComparison(textA) : textA;
  const b = typeof textB === 'string' ? normalizeForComparison(textB) : textB;

  if (!a?.normalized || !b?.normalized) return 0;
  if (a.normalized === b.normalized) return 1;

  const setA = new Set(a.significantTokens);
  const setB = new Set(b.significantTokens);
  if (setA.size === 0 || setB.size === 0) return 0;

  const joinedA = [...setA].sort().join(' ');
  const joinedB = [...setB].sort().join(' ');
  if (joinedA === joinedB) return 0.98;

  // Interseção com tolerância a radical/plural (>= 5 chars compartilhando prefixo de 5+)
  let exactInter = 0;
  let fuzzyInter = 0;
  const arrB = [...setB];
  for (const tokA of setA) {
    if (setB.has(tokA)) {
      exactInter++;
      fuzzyInter++;
    } else if (tokA.length >= 5) {
      const stem = tokA.slice(0, Math.min(tokA.length - 1, 6));
      if (arrB.some((tokB) => tokB.length >= 5 && (tokB.startsWith(stem) || tokA.startsWith(tokB.slice(0, 6))))) {
        fuzzyInter += 0.85;
      }
    }
  }

  const unionSize = setA.size + setB.size - exactInter;
  const jaccard = unionSize > 0 ? Math.min(1, fuzzyInter / unionSize) : 0;
  const minSize = Math.min(setA.size, setB.size);
  const containment = minSize > 0 ? Math.min(1, fuzzyInter / minSize) : 0;
  const dice = diceCoefficient(joinedA, joinedB);

  let score = 0.42 * jaccard + 0.36 * containment + 0.22 * dice;

  if (sameSubject && fuzzyInter > 0) {
    score = Math.min(0.99, score + 0.08);
  } else if (!sameSubject) {
    // Evita falsos positivos entre matérias distintas (ex.: "Princípios" em Penal vs. Adm)
    if (minSize <= 1 && exactInter <= 1) {
      score *= 0.55;
    } else if (score < 0.82) {
      score *= 0.84;
    }
  }

  return Math.max(0, Math.min(1, Number(score.toFixed(4))));
}

function subjectsMatch(subjA, subjB) {
  const ka = normalizeMetaSubjectKey(subjA?.materia || subjA?.sigla || '');
  const kb = normalizeMetaSubjectKey(subjB?.materia || subjB?.sigla || '');
  if (!ka || !kb) return false;
  if (ka === kb) return true;
  if (subjA?.sigla && subjB?.sigla && subjA.sigla.toUpperCase() === subjB.sigla.toUpperCase()) return true;
  const normA = normalizeForComparison(ka);
  const normB = normalizeForComparison(kb);
  return computeTopicSimilarity(normA, normB, true) >= 0.72;
}

/**
 * Indexa os tópicos únicos do Edital Base (A) agregando histórico de estudo e aproveitamento.
 */
export function buildBaseTopicsIndex(baseItems = [], baseMetaMap = {}) {
  const map = new Map();

  for (const item of baseItems || []) {
    const filtro = String(item.filtro || item.topico || '').trim();
    const materia = String(item.materia || item.materiaRaw || item.sigla || '').trim();
    if (!filtro || !materia) continue;

    const sk = normalizeMetaSubjectKey(materia);
    const tk = normalizeMetaTopicKey(filtro);
    const uid = `${sk}::${tk}`;

    if (!map.has(uid)) {
      const resolved = resolveItemMeta(baseMetaMap, item);
      map.set(uid, {
        uid,
        subjectKey: sk,
        topicKey: tk,
        metaKey: buildTopicMetaKey(materia, filtro),
        sigla: String(item.sigla || '').trim().toUpperCase(),
        materia,
        filtro,
        normTopic: normalizeForComparison(filtro),
        priority: resolved.key,
        weight: resolved.weight,
        totalQuestoes: 0,
        acertosTotal: 0,
        cycleCount: 0,
        studied: false,
        aproveitamento: null,
        rowNumbers: []
      });
    }

    const entry = map.get(uid);
    const tot = Number(item.totals?.total ?? item.totalQuestoes ?? 0) || 0;
    const seg = Number(item.totals?.seguros ?? 0) || 0;
    const duv = Number(item.totals?.duvidas ?? 0) || 0;
    const cycles = Number(item.cycleCount ?? (item.cycles?.length || 0)) || 0;

    entry.totalQuestoes += tot;
    entry.acertosTotal += seg + duv;
    entry.cycleCount = Math.max(entry.cycleCount, cycles);
    if (cycles > 0 || tot > 0) entry.studied = true;
    if (item.rowNumber) entry.rowNumbers.push(item.rowNumber);
  }

  for (const entry of map.values()) {
    entry.aproveitamento =
      entry.totalQuestoes > 0 ? (entry.acertosTotal / entry.totalQuestoes) * 100 : null;
  }

  return [...map.values()];
}

/**
 * Executa o cruzamento completo entre Edital Base (A) e Edital Novo (B).
 *
 * @param {object} params
 * @param {Array}  params.baseItems - itens do perfil base (rawEnrichedItems ou parsed)
 * @param {Array}  params.newSubjects - saída de editorTextToSubjects(texto) ou árvore de outro perfil
 * @param {object} params.baseMetaMap - mapa de prioridades do perfil base
 * @param {string} params.structureMode - 'enxuto' | 'completo'
 * @param {number} params.blockMinutes - minutos por bloco
 * @param {number} params.hoursPerWeekBudget - horas disponíveis por semana (daysPerWeek * hoursPerDay)
 * @param {object} params.manualOverrides - { [itemId]: 'comum' | 'novo' }
 * @param {object} params.inheritHistoryOverrides - { [itemId]: boolean }
 * @param {object} params.priorityOverrides - { [itemId]: 'alta' | 'media' | 'baixa' }
 */
export function compareEditais({
  baseItems = [],
  newSubjects = [],
  baseMetaMap = {},
  structureMode = 'completo',
  blockMinutes = 75,
  hoursPerWeekBudget = 12,
  manualOverrides = {},
  inheritHistoryOverrides = {},
  priorityOverrides = {}
} = {}) {
  const baseIndex = buildBaseTopicsIndex(baseItems, baseMetaMap);
  const items = [];
  const seenIds = new Set();

  for (const subj of newSubjects || []) {
    const materia = String(subj.materia || '').trim();
    const sigla = String(subj.sigla || '').trim().toUpperCase();
    const subjPriority = subj.priority ? normalizePriority(subj.priority) : null;
    const topics = Array.isArray(subj.topics) ? subj.topics : [];
    const topicMetaList = Array.isArray(subj.topicMeta) ? subj.topicMeta : [];

    for (let idx = 0; idx < topics.length; idx++) {
      const topico = String(topics[idx] || '').trim();
      if (!topico) continue;

      const tMeta = topicMetaList[idx] || {};
      const id = `${normalizeMetaSubjectKey(materia)}::${normalizeMetaTopicKey(topico)}`;
      if (seenIds.has(id)) continue;
      seenIds.add(id);

      const normNew = normalizeForComparison(topico);

      let bestMatch = null;
      let bestScore = 0;
      let bestSameSubject = false;

      for (const base of baseIndex) {
        const sameSubj = subjectsMatch({ materia, sigla }, base);
        const score = computeTopicSimilarity(normNew, base.normTopic, sameSubj);
        if (
          score > bestScore ||
          (score === bestScore && sameSubj && !bestSameSubject)
        ) {
          bestScore = score;
          bestMatch = base;
          bestSameSubject = sameSubj;
        }
      }

      let autoStatus = 'novo';
      if (bestScore >= COMMON_THRESHOLD) autoStatus = 'comum';
      else if (bestScore >= PARTIAL_THRESHOLD) autoStatus = 'parcial';

      const manual = manualOverrides[id];
      const status = manual === 'comum' || manual === 'novo' ? manual : autoStatus;

      const defaultPriority =
        priorityOverrides[id] ||
        tMeta.priority ||
        subjPriority ||
        (bestMatch && bestScore >= PARTIAL_THRESHOLD ? bestMatch.priority : null) ||
        'media';
      const priority = normalizePriority(defaultPriority);
      const prioInfo = getPriorityInfo(priority);

      const defaultInherit = Boolean(status === 'comum' && bestMatch?.studied);
      const inheritHistory =
        inheritHistoryOverrides[id] !== undefined
          ? Boolean(inheritHistoryOverrides[id])
          : defaultInherit;

      items.push({
        id,
        materia,
        sigla,
        topico,
        topicMetaKey: buildTopicMetaKey(materia, topico),
        subjectMetaKey: buildSubjectMetaKey(materia),
        priority,
        priorityCode: prioInfo.code,
        weight: priorityToWeight(priority),
        autoStatus,
        status,
        isManualOverride: Boolean(manual),
        score: bestScore,
        scorePct: Math.round(bestScore * 100),
        sameSubjectMatch: bestSameSubject,
        matchedBase: bestScore >= 0.25 ? bestMatch : null,
        inheritHistory
      });
    }
  }

  // Ordena por prioridade (P1 -> P2 -> P3), depois NOVO -> Parcial -> Comum
  const statusRank = { novo: 0, parcial: 1, comum: 2 };
  items.sort((a, b) => {
    if (b.weight !== a.weight) return b.weight - a.weight;
    if (statusRank[a.status] !== statusRank[b.status]) return statusRank[a.status] - statusRank[b.status];
    return a.materia.localeCompare(b.materia, 'pt-BR') || a.topico.localeCompare(b.topico, 'pt-BR');
  });

  const comumItems = items.filter((i) => i.status === 'comum');
  const parcialItems = items.filter((i) => i.status === 'parcial');
  const novoItems = items.filter((i) => i.status === 'novo');

  const totalNewEdital = items.length;
  const overlapPct = totalNewEdital > 0 ? (comumItems.length / totalNewEdital) * 100 : 0;

  const blocksPerTopic = structureMode === 'enxuto' ? 1 : 3;
  const mins = Math.max(15, Number(blockMinutes) || 75);
  const novoBlocks = novoItems.length * blocksPerTopic;
  const novoHours = (novoBlocks * mins) / 60;
  const parcialBlocks = parcialItems.length * blocksPerTopic;
  const parcialHours = (parcialBlocks * mins) / 60;
  const novoWeeks =
    hoursPerWeekBudget > 0 && novoHours > 0 ? Math.max(1, Math.ceil(novoHours / hoursPerWeekBudget)) : 0;

  // Itens comuns com histórico fraco (< 85%) para entrar na revisão do modo "Estudo Novo"
  const weakComumItems = comumItems.filter(
    (i) =>
      i.matchedBase &&
      i.matchedBase.studied &&
      i.matchedBase.aproveitamento !== null &&
      i.matchedBase.aproveitamento < 85
  );
  const unstudiedComumCount = comumItems.filter((i) => !i.matchedBase?.studied).length;

  return {
    items,
    summary: {
      totalNewEdital,
      baseTopicsCount: baseIndex.length,
      comumCount: comumItems.length,
      parcialCount: parcialItems.length,
      novoCount: novoItems.length,
      overlapPct,
      blocksPerTopic,
      blockMinutes: mins,
      structureMode: structureMode === 'enxuto' ? 'enxuto' : 'completo',
      novoBlocks,
      novoHours,
      parcialBlocks,
      parcialHours,
      novoWeeks,
      weakComumItems,
      weakComumCount: weakComumItems.length,
      unstudiedComumCount
    }
  };
}

/**
 * Gera payload pronto para exportação no cronograma (syncSyllabus):
 * - Texto estruturado contendo SOMENTE tópicos NOVO (evita duplicar itens Comuns).
 * - Metadados de Prioridade e Origem ('novo' / 'comum') para persistir em Prioridades_Edital.
 */
export function buildExportFromComparison(compareResult, includeParcialAsNovo = false) {
  const items = compareResult?.items || [];
  const toExport = items.filter(
    (i) => i.status === 'novo' || (includeParcialAsNovo && i.status === 'parcial')
  );

  const bySubject = new Map();
  for (const item of toExport) {
    const key = normalizeMetaSubjectKey(item.materia);
    if (!bySubject.has(key)) {
      bySubject.set(key, {
        materia: item.materia,
        sigla: item.sigla,
        topics: []
      });
    }
    bySubject.get(key).topics.push(item);
  }

  const textBlocks = [];
  for (const subj of bySubject.values()) {
    const head = `# ${subj.materia}${subj.sigla ? ` [${subj.sigla}]` : ''}`;
    const lines = subj.topics.map((t) => `- ${t.topico} [${t.priority}] (Novo)`);
    textBlocks.push(`${head}\n${lines.join('\n')}`);
  }

  const metaEntries = [];
  for (const item of items) {
    if (item.status === 'novo' || (includeParcialAsNovo && item.status === 'parcial')) {
      metaEntries.push({
        key: item.topicMetaKey,
        type: 'topic',
        sigla: item.sigla,
        materia: item.materia,
        topico: item.topico,
        priority: item.priority,
        weight: item.weight,
        origin: 'novo'
      });
    } else if (item.status === 'comum' && item.matchedBase) {
      metaEntries.push({
        key: item.matchedBase.metaKey || buildTopicMetaKey(item.matchedBase.materia, item.matchedBase.filtro),
        type: 'topic',
        sigla: item.matchedBase.sigla || item.sigla,
        materia: item.matchedBase.materia,
        topico: item.matchedBase.filtro,
        priority: item.priority,
        weight: item.weight,
        origin: 'comum'
      });
    }
  }

  return {
    text: textBlocks.join('\n\n'),
    metaEntries,
    novoCount: toExport.length,
    comumCount: items.filter((i) => i.status === 'comum').length,
    subjectsCount: bySubject.size,
    newTopicKeys: toExport.map((i) => i.topicMetaKey),
    weakCommonKeys: (compareResult?.summary?.weakComumItems || [])
      .map((i) => i.matchedBase?.metaKey)
      .filter(Boolean)
  };
}
