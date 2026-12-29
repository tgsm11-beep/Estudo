import { MAX_GOAL_WEEKS, formatDateBRFromMs, parseISODateUTC } from './goal.js';

const DAY_MS = 24 * 60 * 60 * 1000;

export function slugifyProfileId(raw) {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
}

export function formatMinutesHHMM(mins) {
  const total = Math.max(15, Math.round(mins));
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Converte texto editável no formato:
 *   # Língua Portuguesa [LPO]
 *   - Compreensão e interpretação de textos
 *   - Ortografia oficial
 * em lista estruturada de matérias e tópicos.
 */
export function subjectsToEditorText(subjects) {
  return (subjects || [])
    .map((s) => {
      const head = `# ${s.materia}${s.sigla ? ` [${s.sigla}]` : ''}`;
      const body = (s.topics || []).map((t) => `- ${t}`).join('\n');
      return `${head}\n${body}`;
    })
    .join('\n\n');
}

export function editorTextToSubjects(text) {
  const lines = String(text || '')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const subjects = [];
  let current = null;
  const usedSiglas = new Set();

  const buildSigla = (name) => {
    const words = name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase()
      .replace(/[^A-Z0-9 ]/g, ' ')
      .split(/\s+/)
      .filter((w) => w && !['DE', 'DA', 'DO', 'DAS', 'DOS', 'E', 'EM', 'A', 'O'].includes(w));
    let base =
      words.length >= 2
        ? words[0][0] + words.slice(1).map((w) => w.slice(0, 2)).join('').slice(0, 3)
        : (words[0] || 'MAT').slice(0, 4);
    base = base.slice(0, 5);
    let cand = base;
    let i = 2;
    while (usedSiglas.has(cand)) cand = `${base.slice(0, 3)}${i++}`;
    usedSiglas.add(cand);
    return cand;
  };

  for (const line of lines) {
    if (line.startsWith('#')) {
      const rawHead = line.replace(/^#+\s*/, '').trim();
      const m = rawHead.match(/^(.+?)\s*\[([A-Za-z0-9/]{1,8})\]\s*$/);
      const materia = (m ? m[1] : rawHead).trim() || 'Geral';
      const explicitSigla = m ? m[2].toUpperCase() : null;
      const sigla = explicitSigla || buildSigla(materia);
      if (explicitSigla) usedSiglas.add(explicitSigla);
      current = { sigla, materia, group: 'Específicas', topics: [] };
      subjects.push(current);
      continue;
    }

    const topic = line.replace(/^[-•*]\s*/, '').trim();
    if (!topic) continue;
    if (!current) {
      current = { sigla: buildSigla('Conteúdo Geral'), materia: 'Conteúdo Geral', group: 'Específicas', topics: [] };
      subjects.push(current);
    }
    current.topics.push(topic);
  }

  return subjects.filter((s) => s.topics.length > 0);
}

export function normalizeSyllabusSubjectKey(raw) {
  return String(raw || '')
    .replace(/\s*\[[A-Za-z0-9/]{1,8}\]\s*$/, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

export function normalizeSyllabusTopicKey(raw) {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

function stripSyllabusFiltroPrefix(normTopic) {
  return String(normTopic || '').replace(/^FILTRO\s*0*\d+\s*[-–:]\s*/, '').trim();
}

/**
 * Agrupa os itens de Registro de Questões em árvore Matéria -> Tópicos -> Blocos/Histórico
 * para o Editor Visual de Edital.
 */
export function buildSyllabusTree(enrichedItems = []) {
  const subjectMap = new Map();

  for (const item of enrichedItems || []) {
    const subjKey = normalizeSyllabusSubjectKey(item.materiaRaw || item.materia);
    if (!subjKey) continue;

    if (!subjectMap.has(subjKey)) {
      subjectMap.set(subjKey, {
        key: subjKey,
        sigla: item.sigla || '',
        materia: item.materia || item.materiaRaw || '',
        materiaRaw: item.materiaRaw || item.materia || '',
        totalBlocks: 0,
        totalQuestions: 0,
        blocksWithHistory: 0,
        topicMap: new Map()
      });
    }

    const subj = subjectMap.get(subjKey);
    subj.totalBlocks += 1;
    const itemQ = Number(item.totalQuestoes) || 0;
    subj.totalQuestions += itemQ;
    const hasHist = Boolean(item.cycleCount > 0 || itemQ > 0);
    if (hasHist) subj.blocksWithHistory += 1;

    const topKey = normalizeSyllabusTopicKey(item.filtro);
    if (!subj.topicMap.has(topKey)) {
      subj.topicMap.set(topKey, {
        key: topKey,
        topico: item.filtro || '',
        blocos: [],
        totalQuestions: 0,
        blocksWithHistory: 0,
        rowNumbers: []
      });
    }
    const top = subj.topicMap.get(topKey);
    top.blocos.push(item.bloco || 'A');
    top.totalQuestions += itemQ;
    if (hasHist) top.blocksWithHistory += 1;
    top.rowNumbers.push(item.rowNumber);
  }

  return Array.from(subjectMap.values()).map((s) => ({
    key: s.key,
    sigla: s.sigla,
    materia: s.materia,
    materiaRaw: s.materiaRaw,
    totalBlocks: s.totalBlocks,
    totalQuestions: s.totalQuestions,
    blocksWithHistory: s.blocksWithHistory,
    topics: Array.from(s.topicMap.values())
  }));
}

/**
 * Calcula o diff em tempo real entre o texto estruturado (# Matéria [SIGLA] / - Tópico)
 * e os itens atualmente presentes na planilha, evitando duplicações.
 */
export function computeSyllabusDiff(rawText, existingItems = [], blocksMode = 'abc') {
  const parsedSubjects = editorTextToSubjects(rawText);
  const blocks =
    blocksMode === 'single' || blocksMode === 1 || blocksMode === '1'
      ? ['A']
      : ['A', 'B', 'C'];

  const existingSubjKeys = new Set();
  const existingTopicKeys = new Set();
  const existingTopicCoreKeys = new Set();

  for (const item of existingItems || []) {
    const sk = normalizeSyllabusSubjectKey(item.materiaRaw || item.materia);
    const tk = normalizeSyllabusTopicKey(item.filtro);
    const tck = stripSyllabusFiltroPrefix(tk) || tk;
    if (sk) existingSubjKeys.add(sk);
    if (sk && tk) {
      existingTopicKeys.add(`${sk}::${tk}`);
      existingTopicCoreKeys.add(`${sk}::${tck}`);
    }
  }

  const seenFull = new Set(existingTopicKeys);
  const seenCore = new Set(existingTopicCoreKeys);
  const newSubjectsSet = new Set();

  const toAdd = [];
  const duplicates = [];

  for (const subj of parsedSubjects) {
    const sk = normalizeSyllabusSubjectKey(subj.materia);
    for (const topico of subj.topics || []) {
      const tk = normalizeSyllabusTopicKey(topico);
      const tck = stripSyllabusFiltroPrefix(tk) || tk;
      const fullKey = `${sk}::${tk}`;
      const coreKey = `${sk}::${tck}`;

      if (seenFull.has(fullKey) || seenCore.has(coreKey)) {
        duplicates.push({ materia: subj.materia, sigla: subj.sigla, topico });
        continue;
      }

      seenFull.add(fullKey);
      seenCore.add(coreKey);
      if (!existingSubjKeys.has(sk)) newSubjectsSet.add(sk);

      toAdd.push({
        materia: subj.materia,
        sigla: subj.sigla,
        topico,
        blocos: blocks
      });
    }
  }

  return {
    parsedSubjectsCount: parsedSubjects.length,
    parsedTopicsCount: toAdd.length + duplicates.length,
    newSubjectsCount: newSubjectsSet.size,
    addedBlocksCount: toAdd.length * blocks.length,
    blocksPerTopic: blocks.length,
    toAdd,
    duplicates
  };
}

/**
 * Calcula automaticamente o prazo de conclusão do edital (semanas e data final)
 * com base nos tópicos extraídos do PDF e no tempo diário disponível.
 */
export function estimateScheduleFromDailyTime({
  subjects = [],
  blocksMode = 'abc',
  startDate = '2026-12-28',
  daysPerWeek = 6,
  hoursPerDay = 3,
  minutesPerBlock = 75,
  reviewReservePct = 0.15,
  autoWeeks = true,
  manualWeeks = 16
}) {
  const safeDays = Math.max(1, Math.min(7, Math.round(Number(daysPerWeek) || 6)));
  const safeHours = Math.max(0.5, Math.min(16, Number(hoursPerDay) || 3));
  const safeMinPerBlock = Math.max(20, Math.min(240, Number(minutesPerBlock) || 75));
  const reserve = Math.max(0, Math.min(0.4, Number(reviewReservePct) || 0.15));

  const totalTopics = subjects.reduce((sum, s) => sum + (s.topics?.length || 0), 0);
  const blocksMultiplier = blocksMode === 'single' ? 1 : 3;
  const totalBlocks = totalTopics * blocksMultiplier;

  const weeklyHoursGross = safeDays * safeHours;
  const weeklyHoursForNew = Math.max(0.5, weeklyHoursGross * (1 - reserve));
  const totalHoursForNew = (totalBlocks * safeMinPerBlock) / 60;
  const totalHoursWithReview = totalHoursForNew / (1 - reserve);

  const recommendedWeeks =
    totalBlocks > 0
      ? Math.max(1, Math.min(MAX_GOAL_WEEKS, Math.ceil(totalHoursForNew / weeklyHoursForNew)))
      : 1;

  const targetWeeks = autoWeeks
    ? recommendedWeeks
    : Math.max(1, Math.min(MAX_GOAL_WEEKS, Math.round(Number(manualWeeks) || recommendedWeeks)));

  const startMs = parseISODateUTC(startDate) ?? Date.UTC(2026, 11, 28);
  const endMs = startMs + (targetWeeks * 7 - 1) * DAY_MS;

  const hoursAvailable = targetWeeks * weeklyHoursGross;
  const utilization = hoursAvailable > 0 ? totalHoursWithReview / hoursAvailable : 0;
  const requiredHoursPerDay =
    targetWeeks * safeDays > 0 ? totalHoursWithReview / (targetWeeks * safeDays) : 0;

  return {
    totalTopics,
    totalBlocks,
    blocksMultiplier,
    daysPerWeek: safeDays,
    hoursPerDay: safeHours,
    minutesPerBlock: safeMinPerBlock,
    weeklyHoursGross,
    totalHoursForNew,
    totalHoursWithReview,
    hoursAvailable,
    utilization,
    recommendedWeeks,
    targetWeeks,
    requiredHoursPerDay,
    blocksPerWeek: targetWeeks > 0 ? totalBlocks / targetWeeks : totalBlocks,
    topicsPerWeek: targetWeeks > 0 ? totalTopics / targetWeeks : totalTopics,
    blocksPerStudyDay: targetWeeks * safeDays > 0 ? totalBlocks / (targetWeeks * safeDays) : totalBlocks,
    startDateBR: formatDateBRFromMs(startMs),
    endDateBR: formatDateBRFromMs(endMs)
  };
}

/**
 * Intercala blocos de todas as matérias proporcionalmente e distribui nas semanas
 * e dias úteis do Plano de Estudos (compatível 100% com parsePlanoDeEstudos e buildPlanoTab_).
 */
export function generateStudyPlanWeeks({
  subjects = [],
  blocksMode = 'abc',
  startDate = '2026-12-28',
  targetWeeks = 16,
  daysPerWeek = 6,
  minutesPerBlock = 75,
  questionsPerBlock = 25
}) {
  const blockLabels = blocksMode === 'single' ? ['A'] : ['A', 'B', 'C'];
  const safeWeeks = Math.max(1, Math.min(MAX_GOAL_WEEKS, Math.round(Number(targetWeeks) || 16)));
  const safeDays = Math.max(1, Math.min(7, Math.round(Number(daysPerWeek) || 6)));
  const timeStr = formatMinutesHHMM(minutesPerBlock);

  // Intercala blocos proporcionalmente por matéria
  const scored = [];
  subjects.forEach((subj, sIdx) => {
    const items = [];
    (subj.topics || []).forEach((topic) => {
      blockLabels.forEach((bk) => {
        items.push({ sigla: subj.sigla, materia: subj.materia, topic, bloco: bk });
      });
    });
    const n = items.length || 1;
    items.forEach((item, idx) => {
      scored.push({ item, key: (idx + 0.5) / n, sIdx });
    });
  });

  scored.sort((a, b) => (Math.abs(a.key - b.key) > 1e-9 ? a.key - b.key : a.sIdx - b.sIdx));
  const orderedBlocks = scored.map((s) => s.item);

  // Alinha início da semana 1 para a data de início
  const startMs = parseISODateUTC(startDate) ?? Date.UTC(2026, 11, 28);
  const dayNames = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo'];

  const totalStudySlots = safeWeeks * safeDays;
  const basePerDay = Math.floor(orderedBlocks.length / totalStudySlots);
  const extraDays = orderedBlocks.length % totalStudySlots;

  let cursor = 0;
  let globalStudyDayIdx = 0;
  const planWeeks = [];

  for (let w = 0; w < safeWeeks; w++) {
    const days = [];
    for (let d = 0; d < 7; d++) {
      const dateMs = startMs + (w * 7 + d) * DAY_MS;
      const sessions = [];
      const isStudyDay = d < safeDays;

      if (isStudyDay && cursor < orderedBlocks.length) {
        const countToday = Math.min(
          6,
          basePerDay + (globalStudyDayIdx < extraDays ? 1 : 0)
        );
        globalStudyDayIdx++;
        for (let s = 0; s < countToday && cursor < orderedBlocks.length; s++) {
          const blk = orderedBlocks[cursor++];
          const suffix = blocksMode === 'single' ? '' : ` (Bloco ${blk.bloco})`;
          sessions.push({
            activity: `${blk.sigla} — ${blk.topic}${suffix}`,
            questions: questionsPerBlock,
            time: timeStr
          });
        }
      } else if (isStudyDay) {
        globalStudyDayIdx++;
      }

      days.push({
        dayName: dayNames[d],
        date: formatDateBRFromMs(dateMs),
        sessions
      });
    }

    planWeeks.push({
      weekNum: w + 1,
      days
    });
  }

  return planWeeks;
}
