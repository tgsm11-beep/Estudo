/**
 * Motor unificado de Prévia do Relatório e Exportação (PDF @media print e Excel .xlsx)
 * no layout matricial da mentoria COM Status (Cumprida / Em atraso / Pendente) + Resumo Consolidado.
 *
 * Garante 100% de consistência entre Prévia, PDF e Excel usando o mesmo payload filtrado.
 * Gera arquivos .xlsx (OOXML válido em ZIP Store + CRC-32) 100% client-side, sem dependências externas.
 */

import {
  computeSessionQuestionTarget,
  describeQuestionGoalCriteria
} from './question-goals.js';

export const WEEKDAY_DEFS = [
  { key: 'seg', jsDay: 1, short: 'Seg', upper: 'SEGUNDA', label: 'Segunda-feira' },
  { key: 'ter', jsDay: 2, short: 'Ter', upper: 'TERÇA', label: 'Terça-feira' },
  { key: 'qua', jsDay: 3, short: 'Qua', upper: 'QUARTA', label: 'Quarta-feira' },
  { key: 'qui', jsDay: 4, short: 'Qui', upper: 'QUINTA', label: 'Quinta-feira' },
  { key: 'sex', jsDay: 5, short: 'Sex', upper: 'SEXTA', label: 'Sexta-feira' },
  { key: 'sab', jsDay: 6, short: 'Sáb', upper: 'SÁBADO', label: 'Sábado' },
  { key: 'dom', jsDay: 0, short: 'Dom', upper: 'DOMINGO', label: 'Domingo' }
];

const WEEKDAY_BY_JS = new Map(WEEKDAY_DEFS.map((d) => [d.jsDay, d]));
const WEEKDAY_BY_KEY = new Map(WEEKDAY_DEFS.map((d) => [d.key, d]));

const MONTH_NAMES = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro'
];

export const PERIOD_LABELS = {
  day: 'Dia',
  week: 'Semana',
  month: 'Mês',
  year: 'Ano'
};

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeXml(str) {
  return String(str ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function pad2(n) {
  return String(Math.max(0, Math.floor(Number(n) || 0))).padStart(2, '0');
}

function parseIsoOrDate(input) {
  if (input instanceof Date && !Number.isNaN(input.getTime())) {
    return new Date(input.getFullYear(), input.getMonth(), input.getDate());
  }
  const str = String(input || '').trim();
  const mIso = str.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (mIso) {
    return new Date(Number(mIso[1]), Number(mIso[2]) - 1, Number(mIso[3]));
  }
  const mBr = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (mBr) {
    const yyyy = mBr[3].length === 2 ? 2000 + Number(mBr[3]) : Number(mBr[3]);
    return new Date(yyyy, Number(mBr[2]) - 1, Number(mBr[1]));
  }
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

function formatDateBRLocal(dt) {
  if (!(dt instanceof Date) || Number.isNaN(dt.getTime())) return '';
  return `${pad2(dt.getDate())}/${pad2(dt.getMonth() + 1)}/${dt.getFullYear()}`;
}

function formatDateShortBR(dtOrStr) {
  const dt = typeof dtOrStr === 'string' ? parseBrDateSafe(dtOrStr) : dtOrStr;
  if (!(dt instanceof Date) || Number.isNaN(dt.getTime())) return String(dtOrStr || '');
  return `${pad2(dt.getDate())}/${pad2(dt.getMonth() + 1)}`;
}

function formatDateISOLocal(dt) {
  if (!(dt instanceof Date) || Number.isNaN(dt.getTime())) return '';
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
}

function addDays(dt, offset) {
  return new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + offset);
}

function startOfWeekMonday(dt) {
  const day = dt.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  return addDays(dt, diff);
}

function formatMinutesHHMM(mins) {
  const total = Math.max(0, Math.round(Number(mins) || 0));
  if (total <= 0) return '00:00';
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${pad2(h)}:${pad2(m)}`;
}

function formatMinutesLabel(mins) {
  const total = Math.max(0, Math.round(Number(mins) || 0));
  if (total === 0) return '0 min';
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m} min`;
  if (m === 0) return `${h}h`;
  return `${h}h${pad2(m)}`;
}

function parseBrDateSafe(str) {
  const m = String(str || '').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (!m) return null;
  const yyyy = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  const d = new Date(yyyy, Number(m[2]) - 1, Number(m[1]));
  return Number.isNaN(d.getTime()) ? null : d;
}

function normalizeDaysList(days) {
  if (!Array.isArray(days) || days.length === 0) return ['seg', 'ter', 'qua', 'qui', 'sex'];
  const clean = days
    .map((d) => String(d || '').trim().toLowerCase().slice(0, 3))
    .filter((d) => WEEKDAY_BY_KEY.has(d));
  return clean.length > 0 ? [...new Set(clean)] : ['seg', 'ter', 'qua', 'qui', 'sex'];
}

function formatBlockLabel(bloco, structureMode) {
  const raw = String(bloco || '').trim();
  if (!raw || raw.toLowerCase() === 'unico' || raw.toLowerCase() === 'único' || raw.toLowerCase() === 'enxuto') {
    return 'Enxuto (Único)';
  }
  if (/^[ABC]$/i.test(raw)) {
    return structureMode === 'enxuto' ? 'Enxuto (Único)' : `Bloco ${raw.toUpperCase()}`;
  }
  return raw;
}

function formatPriorityLabel(prio) {
  const p = String(prio || 'media').trim().toLowerCase();
  if (p === 'alta' || p === 'p1') return 'P1 · Alta';
  if (p === 'baixa' || p === 'p3') return 'P3 · Baixa';
  return 'P2 · Média';
}

/* ==================== Motor Matricial da Mentoria com Status ==================== */

/**
 * Classifica o Status de uma sessão na matriz semanal:
 * - 'done'    -> "Cumprida"
 * - 'overdue' -> "Em atraso" (preenchida, não cumprida e data anterior a hoje)
 * - 'pending' -> "Pendente"  (preenchida, não cumprida e data hoje/futura ou sem data)
 * - 'empty'   -> ""
 */
export function resolveSessionMatrixStatus(session, dayDateObj, todayDateObj = new Date()) {
  const activity = String(session?.activity || '').trim();
  const questions = String(session?.questions || '').trim();
  const questionsNum = Number(session?.questionsNum) || 0;
  const time = String(session?.time || '').trim();
  const timeMinutes = Number(session?.timeMinutes) || 0;
  const checked = Boolean(session?.checked);
  const isFilled = Boolean(activity || checked || questionsNum > 0 || timeMinutes > 0 || questions || time);

  if (!isFilled) {
    return { code: 'empty', label: '', isFilled: false };
  }
  if (checked) {
    return { code: 'done', label: 'Cumprida', isFilled: true };
  }

  const todayMid = parseIsoOrDate(todayDateObj);
  if (dayDateObj instanceof Date && !Number.isNaN(dayDateObj.getTime())) {
    const dayMid = new Date(dayDateObj.getFullYear(), dayDateObj.getMonth(), dayDateObj.getDate());
    if (dayMid.getTime() < todayMid.getTime()) {
      return { code: 'overdue', label: 'Em atraso', isFilled: true };
    }
  }
  return { code: 'pending', label: 'Pendente', isFilled: true };
}

function normalizeCourseWeekToMatrix(week, goalStartDate, todayDateObj) {
  const weekNum = Math.max(1, Number(week?.weekNum) || 1);
  const baseMonday = startOfWeekMonday(addDays(goalStartDate, (weekNum - 1) * 7));

  let filledCount = 0;
  let realFilledCount = 0;
  let doneCount = 0;
  let overdueCount = 0;
  let pendingCount = 0;
  let totalMinutes = 0;
  let totalQuestions = 0;

  const days = WEEKDAY_DEFS.map((wd, dIdx) => {
    const srcDay = (week?.days || []).find((d) => Number(d.dayIndex) === dIdx) || (week?.days || [])[dIdx] || {};
    const parsedDate =
      (srcDay.parsedDate instanceof Date && !Number.isNaN(srcDay.parsedDate.getTime()) ? srcDay.parsedDate : null) ||
      parseBrDateSafe(srcDay.date) ||
      addDays(baseMonday, dIdx);
    const dateBr = String(srcDay.date || '').trim() || formatDateBRLocal(parsedDate);

    let dayMinutes = 0;
    const sessions = [];

    for (let sNum = 1; sNum <= 6; sNum++) {
      const srcSess = (srcDay.sessions || []).find((s) => Number(s.sessionNum) === sNum) || {};
      const statusInfo = resolveSessionMatrixStatus(srcSess, parsedDate, todayDateObj);
      const timeMinutes = Math.max(0, Math.round(Number(srcSess.timeMinutes) || 0));
      const questionsNum = Math.max(0, Math.round(Number(srcSess.questionsNum) || 0));
      const isReal =
        statusInfo.isFilled && (!srcSess.isSuggested || Boolean(srcSess.checked) || Boolean(srcSess.pending));

      if (statusInfo.isFilled) {
        filledCount++;
        if (isReal) realFilledCount++;
        if (statusInfo.code === 'done') doneCount++;
        else if (statusInfo.code === 'overdue') overdueCount++;
        else if (statusInfo.code === 'pending') pendingCount++;

        dayMinutes += timeMinutes;
        totalMinutes += timeMinutes;
        totalQuestions += questionsNum;
      }

      sessions.push({
        sessionNum: sNum,
        statusCode: statusInfo.code,
        statusLabel: statusInfo.label,
        isFilled: statusInfo.isFilled,
        isReal,
        isSuggested: Boolean(srcSess.isSuggested),
        activity: String(srcSess.activity || '').trim(),
        questions: String(srcSess.questions || (questionsNum > 0 ? String(questionsNum) : '')).trim(),
        questionsNum,
        time: String(srcSess.time || (timeMinutes > 0 ? formatMinutesHHMM(timeMinutes) : '')).trim(),
        timeMinutes,
        checked: Boolean(srcSess.checked)
      });
    }

    return {
      dayIndex: dIdx,
      dayKey: wd.key,
      dayShort: wd.short,
      dayUpper: wd.upper,
      dayLabel: wd.label,
      dateBr,
      dateIso: formatDateISOLocal(parsedDate),
      dateObj: parsedDate,
      dayMinutes,
      dayTimeFormatted: dayMinutes > 0 ? formatMinutesHHMM(dayMinutes) : '00:00',
      sessions
    };
  });

  const startDateBr = days[0]?.dateBr || '';
  const endDateBr = days[6]?.dateBr || '';
  const dateRangeLabel =
    startDateBr && endDateBr ? `${formatDateShortBR(startDateBr)} a ${formatDateShortBR(endDateBr)}` : '';
  const fullDateRange = startDateBr && endDateBr ? `${startDateBr} a ${endDateBr}` : '';
  const completionPct = filledCount > 0 ? Math.round((doneCount / filledCount) * 1000) / 10 : 0;

  return {
    weekNum,
    label: `Semana ${pad2(weekNum)}`,
    matrixTag: `SEMANA Nº ${pad2(weekNum)}`,
    startDateBr,
    endDateBr,
    dateRangeLabel,
    fullDateRange,
    days,
    filledCount,
    realFilledCount,
    doneCount,
    overdueCount,
    pendingCount,
    notDoneCount: overdueCount + pendingCount,
    completionPct,
    totalMinutes,
    totalHours: Math.round((totalMinutes / 60) * 100) / 100,
    totalTimeFormatted: formatMinutesHHMM(totalMinutes),
    totalQuestions
  };
}

function buildCustomMatrixWeeks(customItems = [], goal = null, structureMode = 'completo', todayDateObj = new Date(), questionGoal = null) {
  const cleanCustom = (Array.isArray(customItems) ? customItems : []).filter(
    (it) => it && typeof it === 'object' && String(it.disciplina || it.materia || '').trim()
  );
  if (cleanCustom.length === 0) return [];

  const goalStart = parseIsoOrDate(goal?.goal?.startDate || startOfWeekMonday(todayDateObj));
  const targetWeeks = Math.min(52, Math.max(1, Number(goal?.goal?.targetWeeks) || 4));
  const weeks = [];

  for (let w = 1; w <= targetWeeks; w++) {
    const monday = startOfWeekMonday(addDays(goalStart, (w - 1) * 7));
    const days = WEEKDAY_DEFS.map((wd, dIdx) => {
      const dt = addDays(monday, dIdx);
      const dayItems = cleanCustom
        .filter((it) => normalizeDaysList(it.days).includes(wd.key))
        .slice(0, 6);

      const sessions = [];
      for (let sNum = 1; sNum <= 6; sNum++) {
        const it = dayItems[sNum - 1];
        if (!it) {
          sessions.push({
            sessionNum: sNum,
            activity: '',
            questions: '',
            questionsNum: 0,
            time: '',
            timeMinutes: 0,
            checked: false,
            isSuggested: false
          });
          continue;
        }
        const blkTag =
          structureMode !== 'enxuto' && it.bloco && /^[ABC]$/i.test(String(it.bloco))
            ? ` (Bloco ${String(it.bloco).toUpperCase()})`
            : '';
        const topicPart = it.topico ? ` — ${it.topico}` : '';
        const mins = Math.max(5, Math.round(Number(it.minutes) || 60));
        const qGoal = computeSessionQuestionTarget({
          questionGoal,
          weekNum: w,
          dayKey: wd.key,
          sessionsInDay: Math.max(1, dayItems.length),
          itemOverride: it
        });
        sessions.push({
          sessionNum: sNum,
          activity: `${it.disciplina}${topicPart}${blkTag}`,
          questions: qGoal > 0 ? String(qGoal) : '0',
          questionsNum: qGoal,
          time: formatMinutesHHMM(mins),
          timeMinutes: mins,
          checked: Boolean(it.completed),
          isSuggested: false
        });
      }

      return {
        dayIndex: dIdx,
        dayName: wd.label,
        date: formatDateBRLocal(dt),
        parsedDate: dt,
        sessions
      };
    });

    weeks.push(
      normalizeCourseWeekToMatrix(
        { weekNum: w, days },
        goalStart,
        todayDateObj
      )
    );
  }

  return weeks;
}

/**
 * Monta dinamicamente o catálogo de semanas preenchidas a partir do cronograma ativo.
 * Padrão de seleção: última semana com preenchimento.
 */
export function buildFilledWeeksCatalog({
  weeks = [],
  customItems = [],
  goal = null,
  questionGoal = null,
  structureMode = 'completo',
  sourceMode = 'auto', // 'auto' | 'course' | 'custom'
  today = new Date()
} = {}) {
  const todayObj = parseIsoOrDate(today);
  const goalStart = parseIsoOrDate(goal?.goal?.startDate || startOfWeekMonday(todayObj));

  const courseMatrixWeeks = (Array.isArray(weeks) ? weeks : []).map((w) =>
    normalizeCourseWeekToMatrix(w, goalStart, todayObj)
  );
  const customMatrixWeeks = buildCustomMatrixWeeks(customItems, goal, structureMode, todayObj, questionGoal);

  const courseRealWeeks = courseMatrixWeeks.filter((w) => w.realFilledCount > 0);
  const courseAnyFilled = courseMatrixWeeks.filter((w) => w.filledCount > 0);

  let effectiveSource = 'course';
  let allWeeks = courseMatrixWeeks;

  if (sourceMode === 'custom' && customMatrixWeeks.length > 0) {
    effectiveSource = 'custom';
    allWeeks = customMatrixWeeks;
  } else if (sourceMode === 'course') {
    effectiveSource = 'course';
    allWeeks = courseMatrixWeeks;
  } else {
    // 'auto': prioriza registros preenchidos do Plano de Estudos; se não houver reais mas houver Cronograma Editável, usa o Editável
    if (courseRealWeeks.length > 0) {
      effectiveSource = 'course';
      allWeeks = courseMatrixWeeks;
    } else if (customMatrixWeeks.length > 0) {
      effectiveSource = 'custom';
      allWeeks = customMatrixWeeks;
    } else {
      effectiveSource = 'course';
      allWeeks = courseMatrixWeeks;
    }
  }

  // Semanas com base de preenchimento: se houver preenchimento real, destaca-as; senão, inclui todas com sessões preenchidas/sugeridas
  const realFilledWeeks = allWeeks.filter((w) => w.realFilledCount > 0);
  const anyFilledWeeks = allWeeks.filter((w) => w.filledCount > 0);
  const filledWeeks = realFilledWeeks.length > 0 ? realFilledWeeks : anyFilledWeeks;

  // Padrão: última semana com preenchimento (para cronograma próprio recorrente, usa semana atual ou Semana 01)
  let defaultWeekNum = 1;
  if (effectiveSource === 'custom' && filledWeeks.length > 0) {
    const currentWeek = filledWeeks.find((w) => {
      const s = w.days[0]?.dateObj;
      const e = w.days[6]?.dateObj;
      return s && e && todayObj >= s && todayObj <= e;
    });
    defaultWeekNum = currentWeek ? currentWeek.weekNum : filledWeeks[0].weekNum;
  } else if (filledWeeks.length > 0) {
    defaultWeekNum = filledWeeks[filledWeeks.length - 1].weekNum;
  } else if (allWeeks.length > 0) {
    defaultWeekNum = allWeeks[0].weekNum;
  }

  return {
    sourceUsed: effectiveSource,
    sourceLabel: effectiveSource === 'custom' ? 'Meu Cronograma Editável' : 'Plano de Estudos (Mentoria)',
    hasCustomItems: customMatrixWeeks.length > 0,
    hasCourseRealWeeks: courseRealWeeks.length > 0,
    hasCourseWeeks: courseAnyFilled.length > 0,
    allWeeks,
    filledWeeks,
    defaultWeekNum
  };
}

/**
 * Monta o payload unificado do Relatório Matricial com Status para Prévia, PDF e Excel.
 * Garante que os três formatos compartilhem exatamente o mesmo recorte filtrado e os mesmos totais.
 */
export function buildMatrixReportData({
  selectionMode = 'single', // 'single' | 'range' | 'all'
  weekNum = null,
  rangeStart = null,
  rangeEnd = null,
  showStatus = true,
  showStatusSummary = true,
  sourceMode = 'auto',
  customItems = [],
  weeks = [],
  goal = null,
  questionGoal = null,
  structureMode = 'completo',
  studentName = '',
  courseName = '',
  profileId = '',
  today = new Date()
} = {}) {
  const effectiveQGoal =
    questionGoal ||
    (typeof window !== 'undefined' && window.ESTUDO_CONFIG?.questionGoal) ||
    null;
  const qCriteria = describeQuestionGoalCriteria(effectiveQGoal);
  const catalog = buildFilledWeeksCatalog({
    weeks,
    customItems,
    goal,
    questionGoal: effectiveQGoal,
    structureMode,
    sourceMode,
    today
  });

  const pool = catalog.filledWeeks.length > 0 ? catalog.filledWeeks : catalog.allWeeks;
  const safeMode = ['single', 'range', 'all'].includes(selectionMode) ? selectionMode : 'single';

  let selectedWeeks = [];
  let scopeLabel = '';

  if (pool.length > 0) {
    if (safeMode === 'all') {
      selectedWeeks = pool;
      const first = pool[0];
      const last = pool[pool.length - 1];
      scopeLabel =
        pool.length === 1
          ? `${first.label} (${first.fullDateRange})`
          : `Todas as semanas preenchidas (${pool.length} sem. · ${first.label} a ${last.label})`;
    } else if (safeMode === 'range') {
      const firstPoolNum = pool[0].weekNum;
      const lastPoolNum = pool[pool.length - 1].weekNum;
      const rawStart = Number.isInteger(Number(rangeStart)) && Number(rangeStart) > 0 ? Number(rangeStart) : firstPoolNum;
      const rawEnd = Number.isInteger(Number(rangeEnd)) && Number(rangeEnd) > 0 ? Number(rangeEnd) : lastPoolNum;
      const lo = Math.min(rawStart, rawEnd);
      const hi = Math.max(rawStart, rawEnd);
      selectedWeeks = catalog.allWeeks.filter((w) => w.weekNum >= lo && w.weekNum <= hi && w.filledCount > 0);
      if (selectedWeeks.length === 0) {
        selectedWeeks = catalog.allWeeks.filter((w) => w.weekNum >= lo && w.weekNum <= hi);
      }
      if (selectedWeeks.length === 0) selectedWeeks = [pool[pool.length - 1]];
      const sFirst = selectedWeeks[0];
      const sLast = selectedWeeks[selectedWeeks.length - 1];
      scopeLabel =
        sFirst.weekNum === sLast.weekNum
          ? `${sFirst.label} (${sFirst.fullDateRange})`
          : `Intervalo: ${sFirst.label} a ${sLast.label} (${selectedWeeks.length} semana${selectedWeeks.length === 1 ? '' : 's'})`;
    } else {
      const desired = Number.isInteger(Number(weekNum)) && Number(weekNum) > 0 ? Number(weekNum) : catalog.defaultWeekNum;
      const found = catalog.allWeeks.find((w) => w.weekNum === desired) || pool[pool.length - 1];
      selectedWeeks = found ? [found] : [];
      scopeLabel = found ? `${found.label} (${found.fullDateRange || 'Sem data'})` : 'Sem semanas preenchidas';
    }
  } else {
    scopeLabel = 'Nenhuma semana preenchida encontrada';
  }

  // Consolida totais exatos do recorte selecionado
  let totalFilled = 0;
  let doneCount = 0;
  let overdueCount = 0;
  let pendingCount = 0;
  let totalMinutes = 0;
  let totalQuestions = 0;
  const flatSessions = [];

  for (const w of selectedWeeks) {
    totalFilled += w.filledCount;
    doneCount += w.doneCount;
    overdueCount += w.overdueCount;
    pendingCount += w.pendingCount;
    totalMinutes += w.totalMinutes;
    totalQuestions += w.totalQuestions;

    for (const d of w.days) {
      for (const s of d.sessions) {
        if (!s.isFilled) continue;
        flatSessions.push({
          weekNum: w.weekNum,
          weekLabel: w.label,
          dateBr: d.dateBr,
          dayUpper: d.dayUpper,
          sessionNum: s.sessionNum,
          statusCode: s.statusCode,
          statusLabel: s.statusLabel,
          activity: s.activity,
          questions: s.questions || (s.questionsNum > 0 ? String(s.questionsNum) : '—'),
          questionsNum: s.questionsNum,
          time: s.time || formatMinutesHHMM(s.timeMinutes),
          timeMinutes: s.timeMinutes,
          checked: s.checked
        });
      }
    }
  }

  const notDoneCount = overdueCount + pendingCount;
  const completionPct = totalFilled > 0 ? Math.round((doneCount / totalFilled) * 1000) / 10 : 0;

  return {
    meta: {
      selectionMode: safeMode,
      scopeLabel,
      showStatus: Boolean(showStatus),
      showStatusSummary: Boolean(showStatusSummary),
      sourceUsed: catalog.sourceUsed,
      sourceLabel: catalog.sourceLabel,
      studentName: String(studentName || '').trim() || 'Aluno(a)',
      courseName: String(courseName || profileId || 'Estudo - Aprovação').trim(),
      profileId: String(profileId || 'estudo').trim(),
      structureLabel: structureMode === 'enxuto' ? 'Enxuto (1 bloco único)' : 'Padrão (Blocos A, B e C)',
      questionGoalShort: qCriteria.shortLabel,
      questionGoalFull: qCriteria.fullLabel,
      generatedAt: new Date().toLocaleString('pt-BR'),
      selectedWeeksCount: selectedWeeks.length,
      totalFilled,
      doneCount,
      overdueCount,
      pendingCount,
      notDoneCount,
      completionPct,
      totalMinutes,
      totalHours: Math.round((totalMinutes / 60) * 100) / 100,
      totalTimeFormatted: formatMinutesHHMM(totalMinutes),
      totalQuestions
    },
    catalog,
    selectedWeeks,
    flatSessions
  };
}

/* ==================== Renderizador Unificado (Prévia + PDF @media print) ==================== */

function renderStatusSummaryHtml(reportData) {
  const m = reportData.meta;
  const weeks = reportData.selectedWeeks || [];
  const donePct = m.totalFilled > 0 ? (m.doneCount / m.totalFilled) * 100 : 0;
  const overduePct = m.totalFilled > 0 ? (m.overdueCount / m.totalFilled) * 100 : 0;
  const pendingPct = m.totalFilled > 0 ? (m.pendingCount / m.totalFilled) * 100 : 0;

  const weekRowsHtml = weeks
    .map(
      (w) => `
      <tr>
        <td class="col-nowrap"><strong>${escapeHtml(w.label)}</strong></td>
        <td class="col-nowrap">${escapeHtml(w.fullDateRange || '—')}</td>
        <td class="col-num">${w.filledCount}</td>
        <td class="col-num is-status-done">${w.doneCount}</td>
        <td class="col-num is-status-overdue">${w.overdueCount}</td>
        <td class="col-num is-status-pending">${w.pendingCount}</td>
        <td class="col-num"><strong>${w.completionPct.toFixed(1).replace('.', ',')}%</strong></td>
        <td class="col-num">${escapeHtml(w.totalTimeFormatted)}</td>
        <td class="col-num">${w.totalQuestions}</td>
      </tr>
    `
    )
    .join('');

  return `
    <section class="matrix-status-summary">
      <div class="matrix-status-summary-head">
        <div>
          <h2 class="matrix-section-title">Resumo Consolidado de Status</h2>
          <p class="matrix-section-sub">Acompanhamento de cumprimento no recorte selecionado (${escapeHtml(m.scopeLabel)}).</p>
        </div>
        <div class="matrix-status-pct-badge">
          <strong>${m.completionPct.toFixed(1).replace('.', ',')}%</strong>
          <span>cumprido</span>
        </div>
      </div>

      <div class="matrix-kpi-strip">
        <div class="matrix-kpi-box">
          <span>Sessões no recorte</span>
          <strong>${m.totalFilled}</strong>
        </div>
        <div class="matrix-kpi-box is-done">
          <span>Cumpridas</span>
          <strong>${m.doneCount}</strong>
        </div>
        <div class="matrix-kpi-box is-overdue">
          <span>Em atraso</span>
          <strong>${m.overdueCount}</strong>
        </div>
        <div class="matrix-kpi-box is-pending">
          <span>Pendentes</span>
          <strong>${m.pendingCount}</strong>
        </div>
        <div class="matrix-kpi-box">
          <span>Tempo total</span>
          <strong>${escapeHtml(m.totalTimeFormatted)} (${m.totalHours.toFixed(1).replace('.', ',')}h)</strong>
        </div>
        <div class="matrix-kpi-box">
          <span>Questões / Pgs.</span>
          <strong>${m.totalQuestions}</strong>
        </div>
      </div>

      <div class="matrix-status-bar" aria-label="Distribuição de status">
        <div class="matrix-bar-seg is-done" style="width:${donePct.toFixed(2)}%" title="Cumpridas: ${m.doneCount}"></div>
        <div class="matrix-bar-seg is-overdue" style="width:${overduePct.toFixed(2)}%" title="Em atraso: ${m.overdueCount}"></div>
        <div class="matrix-bar-seg is-pending" style="width:${pendingPct.toFixed(2)}%" title="Pendentes: ${m.pendingCount}"></div>
      </div>

      ${
        weeks.length > 1
          ? `
        <table class="matrix-summary-table">
          <thead>
            <tr>
              <th>Semana</th>
              <th>Período</th>
              <th class="col-num">Sessões</th>
              <th class="col-num">Cumpridas</th>
              <th class="col-num">Em atraso</th>
              <th class="col-num">Pendentes</th>
              <th class="col-num">% Cumprido</th>
              <th class="col-num">Tempo total</th>
              <th class="col-num">Questões</th>
            </tr>
          </thead>
          <tbody>
            ${weekRowsHtml}
          </tbody>
          <tfoot>
            <tr>
              <td colspan="2"><strong>TOTAL DO RECORTE (${weeks.length} semanas)</strong></td>
              <td class="col-num"><strong>${m.totalFilled}</strong></td>
              <td class="col-num is-status-done"><strong>${m.doneCount}</strong></td>
              <td class="col-num is-status-overdue"><strong>${m.overdueCount}</strong></td>
              <td class="col-num is-status-pending"><strong>${m.pendingCount}</strong></td>
              <td class="col-num"><strong>${m.completionPct.toFixed(1).replace('.', ',')}%</strong></td>
              <td class="col-num"><strong>${escapeHtml(m.totalTimeFormatted)}</strong></td>
              <td class="col-num"><strong>${m.totalQuestions}</strong></td>
            </tr>
          </tfoot>
        </table>
      `
          : ''
      }
    </section>
  `;
}

function renderSingleWeekMatrixHtml(week, { showStatus = true, isLast = true } = {}) {
  const rowsPerSession = showStatus ? 5 : 4;
  // Total de linhas do corpo sob o cabeçalho verde: 1 (DATA) + 6 * rowsPerSession + 1 (Tempo total)
  const totalSpanRows = 1 + 6 * rowsPerSession + 1;

  const dayHeadersHtml = week.days
    .map((d) => `<th class="matrix-day-th">${escapeHtml(d.dayUpper)}</th>`)
    .join('');

  const dateCellsHtml = week.days
    .map((d) => `<td class="matrix-date-cell">${escapeHtml(d.dateBr || '—')}</td>`)
    .join('');

  let sessionsRowsHtml = '';
  for (let sIdx = 0; sIdx < 6; sIdx++) {
    const sNum = sIdx + 1;
    const bandClass = sNum % 2 === 0 ? 'is-session-even' : 'is-session-odd';

    if (showStatus) {
      const statusCells = week.days
        .map((d) => {
          const s = d.sessions[sIdx];
          if (!s || !s.isFilled) return '<td class="matrix-status-cell is-empty">—</td>';
          return `<td class="matrix-status-cell is-${s.statusCode}"><span class="matrix-status-pill is-${s.statusCode}">${escapeHtml(s.statusLabel)}</span></td>`;
        })
        .join('');
      sessionsRowsHtml += `
        <tr class="matrix-row-status ${bandClass} is-session-start">
          <th class="matrix-field-th" scope="row"><span class="matrix-sess-badge">S${sNum}</span> Status</th>
          ${statusCells}
        </tr>
      `;
    }

    const actCells = week.days
      .map((d) => {
        const s = d.sessions[sIdx];
        const txt = s?.activity ? escapeHtml(s.activity) : '<span class="matrix-empty-dash">—</span>';
        return `<td class="matrix-act-cell">${txt}</td>`;
      })
      .join('');

    const qCells = week.days
      .map((d) => {
        const s = d.sessions[sIdx];
        const txt = s?.questions ? escapeHtml(s.questions) : '';
        return `<td class="matrix-num-cell">${txt || '<span class="matrix-empty-dash">—</span>'}</td>`;
      })
      .join('');

    const timeCells = week.days
      .map((d) => {
        const s = d.sessions[sIdx];
        const txt = s?.time ? escapeHtml(s.time) : '';
        return `<td class="matrix-num-cell">${txt || '<span class="matrix-empty-dash">—</span>'}</td>`;
      })
      .join('');

    const checkCells = week.days
      .map((d) => {
        const s = d.sessions[sIdx];
        if (!s || !s.isFilled) return '<td class="matrix-check-cell"><span class="matrix-box-empty">☐</span></td>';
        return s.checked
          ? '<td class="matrix-check-cell is-checked"><span class="matrix-box-checked">☑</span></td>'
          : '<td class="matrix-check-cell"><span class="matrix-box-open">☐</span></td>';
      })
      .join('');

    sessionsRowsHtml += `
      <tr class="matrix-row-activity ${bandClass} ${!showStatus ? 'is-session-start' : ''}">
        <th class="matrix-field-th" scope="row">${!showStatus ? `<span class="matrix-sess-badge">S${sNum}</span> ` : ''}Atividades</th>
        ${actCells}
      </tr>
      <tr class="matrix-row-questions ${bandClass}">
        <th class="matrix-field-th" scope="row">Questões Resolvidas | Pgto lidas</th>
        ${qCells}
      </tr>
      <tr class="matrix-row-time ${bandClass}">
        <th class="matrix-field-th" scope="row">Tempo de Leitura</th>
        ${timeCells}
      </tr>
      <tr class="matrix-row-check ${bandClass}">
        <th class="matrix-field-th" scope="row">Check</th>
        ${checkCells}
      </tr>
    `;
  }

  const totalCellsHtml = week.days
    .map((d) => `<td class="matrix-total-cell">${escapeHtml(d.dayTimeFormatted)}</td>`)
    .join('');

  return `
    <section class="matrix-week-sheet ${isLast ? 'is-last-week' : ''}">
      <div class="matrix-week-subbar">
        <span><strong>${escapeHtml(week.label)}</strong> · ${escapeHtml(week.fullDateRange || 'Sem data')}</span>
        <span>
          <strong>${week.doneCount}/${week.filledCount}</strong> cumpridas (${week.completionPct.toFixed(1).replace('.', ',')}%) ·
          ${week.overdueCount > 0 ? `<span class="is-status-overdue">${week.overdueCount} em atraso</span> · ` : ''}
          ${week.pendingCount} pendente${week.pendingCount === 1 ? '' : 's'} ·
          Tempo semanal: <strong>${escapeHtml(week.totalTimeFormatted)}</strong> ·
          Questões: <strong>${week.totalQuestions}</strong>
        </span>
      </div>

      <table class="matrix-week-table">
        <thead>
          <tr class="matrix-head-row">
            <th class="matrix-corner-th" colspan="2">PLANO SEMANAL DE MENTORIA</th>
            ${dayHeadersHtml}
          </tr>
        </thead>
        <tbody>
          <tr class="matrix-date-row">
            <th class="matrix-vertical-week-th" rowspan="${totalSpanRows}" scope="rowgroup">
              <div class="matrix-vertical-week-text">${escapeHtml(week.matrixTag)}</div>
            </th>
            <th class="matrix-field-th is-date-label" scope="row">DATA</th>
            ${dateCellsHtml}
          </tr>
          ${sessionsRowsHtml}
          <tr class="matrix-total-row">
            <th class="matrix-field-th is-total-label" scope="row">Tempo total</th>
            ${totalCellsHtml}
          </tr>
        </tbody>
      </table>
    </section>
  `;
}

/**
 * Estima de forma determinística a quantidade de páginas A4 Paisagem antes de chamar window.print().
 * Com a quebra controlada (resumo em página própria quando ativo + 1 folha A4 paisagem por semana),
 * evita explosão de páginas parciais/vazias.
 */
export function estimateMatrixPrintPages(reportData) {
  const m = reportData?.meta || {};
  const weeksCount = Array.isArray(reportData?.selectedWeeks) ? reportData.selectedWeeks.length : 0;
  if (weeksCount === 0) {
    return {
      totalPages: 1,
      summaryPages: 0,
      weekPages: 0,
      label: '1 página (sem semanas preenchidas)'
    };
  }
  const hasSummary = Boolean(m.showStatusSummary);
  const summaryPages = hasSummary ? (weeksCount > 18 ? 2 : 1) : 0;
  const weekPages = weeksCount;
  const totalPages = Math.max(1, summaryPages + weekPages);
  const detail = hasSummary
    ? `${summaryPages} resumo + ${weekPages} ${weekPages === 1 ? 'semana' : 'semanas'}`
    : `${weekPages} ${weekPages === 1 ? 'semana' : 'semanas'}`;
  return {
    totalPages,
    summaryPages,
    weekPages,
    label: `~${totalPages} ${totalPages === 1 ? 'página' : 'páginas'} A4 Paisagem (${detail})`
  };
}

/**
 * Renderizador ÚNICO usado tanto na Prévia do Relatório quanto na impressão/PDF (@media print).
 */
export function buildMatrixReportHtml(reportData) {
  const m = reportData?.meta || {};
  const weeks = reportData?.selectedWeeks || [];

  const rawSummaryHtml = m.showStatusSummary ? renderStatusSummaryHtml(reportData) : '';
  const summaryHtml =
    rawSummaryHtml && weeks.length > 0
      ? rawSummaryHtml.replace(
          'class="matrix-status-summary"',
          'class="matrix-status-summary has-following-weeks"'
        )
      : rawSummaryHtml;

  const weeksHtml =
    weeks.length === 0
      ? '<div class="matrix-empty-box">Nenhuma semana preenchida encontrada para o recorte selecionado.</div>'
      : weeks
          .map((w, idx) =>
            renderSingleWeekMatrixHtml(w, {
              showStatus: m.showStatus !== false,
              isLast: idx === weeks.length - 1
            })
          )
          .join('');

  return `
    <article class="matrix-report-doc">
      <header class="matrix-doc-header">
        <div class="matrix-doc-brand">
          <div class="matrix-doc-kicker">Estudo - Aprovação · Relatório Matricial da Mentoria</div>
          <h1 class="matrix-doc-title">${escapeHtml(m.courseName || 'Plano de Estudos')}</h1>
          <p class="matrix-doc-meta">
            <strong>Estudante:</strong> ${escapeHtml(m.studentName || '—')} ·
            <strong>Recorte:</strong> ${escapeHtml(m.scopeLabel || '—')} ·
            <strong>Estrutura:</strong> ${escapeHtml(m.structureLabel || '—')}
          </p>
          ${
            m.questionGoalFull
              ? `<p class="matrix-doc-meta"><strong>Meta de questões:</strong> ${escapeHtml(m.questionGoalFull)}</p>`
              : ''
          }
        </div>
        <div class="matrix-doc-right">
          <span class="matrix-doc-source-pill">${escapeHtml(m.sourceLabel || '')}</span>
          <small>Emitido em ${escapeHtml(m.generatedAt || '')}</small>
        </div>
      </header>

      ${summaryHtml}

      <div class="matrix-weeks-stack">
        ${weeksHtml}
      </div>
    </article>
  `;
}

/**
 * Dispara a impressão / salvamento em PDF (paisagem A4) usando EXATAMENTE o mesmo renderizador da Prévia,
 * isolando o DOM de impressão apenas ao recorte filtrado ativo e limpando #pdf-print-root após imprimir.
 */
export function triggerMatrixPdfPrint(reportData, { paperSize = 'A4' } = {}) {
  const root = document.getElementById('pdf-print-root');
  if (!root) return false;

  const paper = paperSize === 'Letter' ? 'letter' : 'A4';
  root.innerHTML = buildMatrixReportHtml(reportData);

  let pageStyle = document.getElementById('pdf-dynamic-page-style');
  if (!pageStyle) {
    pageStyle = document.createElement('style');
    pageStyle.id = 'pdf-dynamic-page-style';
    document.head.appendChild(pageStyle);
  }
  pageStyle.textContent = `@media print { @page { size: ${paper} landscape; margin: 8mm; } }`;

  const prevTitle = document.title;
  const slug = String(reportData?.meta?.profileId || 'estudo').replace(/[^a-z0-9-_]+/gi, '-');
  const firstW = reportData?.selectedWeeks?.[0]?.weekNum || 1;
  const lastW = reportData?.selectedWeeks?.[reportData.selectedWeeks.length - 1]?.weekNum || firstW;
  const tag = firstW === lastW ? `S${pad2(firstW)}` : `S${pad2(firstW)}-S${pad2(lastW)}`;
  document.title = `Cronograma-Mentoria-${slug}-${tag}`;
  document.body.classList.add('is-printing-mentorship-pdf');

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    document.title = prevTitle;
    document.body.classList.remove('is-printing-mentorship-pdf');
    root.innerHTML = '';
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);

  requestAnimationFrame(() => {
    setTimeout(() => {
      try {
        window.print();
      } finally {
        setTimeout(cleanup, 1500);
      }
    }, 60);
  });

  return true;
}

/* ==================== Motor ZIP (Store + CRC-32) e OOXML (.xlsx) ==================== */

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function encodeUtf8(str) {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str);
  }
  const out = [];
  for (let i = 0; i < str.length; i++) {
    let c = str.charCodeAt(i);
    if (c < 128) out.push(c);
    else if (c < 2048) out.push(192 | (c >> 6), 128 | (c & 63));
    else out.push(224 | (c >> 12), 128 | ((c >> 6) & 63), 128 | (c & 63));
  }
  return new Uint8Array(out);
}

function writeU16(view, offset, value) {
  view.setUint16(offset, value & 0xffff, true);
}

function writeU32(view, offset, value) {
  view.setUint32(offset, value >>> 0, true);
}

function createZipUint8Array(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encodeUtf8(entry.name);
    const dataBytes = entry.data instanceof Uint8Array ? entry.data : encodeUtf8(String(entry.data || ''));
    const crc = crc32(dataBytes);
    const size = dataBytes.length;

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    writeU32(lv, 0, 0x04034b50);
    writeU16(lv, 4, 20);
    writeU16(lv, 6, 0x0800);
    writeU16(lv, 8, 0);
    writeU16(lv, 10, 0);
    writeU16(lv, 12, 0x5421);
    writeU32(lv, 14, crc);
    writeU32(lv, 18, size);
    writeU32(lv, 22, size);
    writeU16(lv, 26, nameBytes.length);
    writeU16(lv, 28, 0);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, dataBytes);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    writeU32(cv, 0, 0x02014b50);
    writeU16(cv, 4, 20);
    writeU16(cv, 6, 20);
    writeU16(cv, 8, 0x0800);
    writeU16(cv, 10, 0);
    writeU16(cv, 12, 0);
    writeU16(cv, 14, 0x5421);
    writeU32(cv, 16, crc);
    writeU32(cv, 20, size);
    writeU32(cv, 24, size);
    writeU16(cv, 28, nameBytes.length);
    writeU16(cv, 30, 0);
    writeU16(cv, 32, 0);
    writeU16(cv, 34, 0);
    writeU16(cv, 36, 0);
    writeU32(cv, 38, 0);
    writeU32(cv, 42, offset);
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + dataBytes.length;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  writeU32(ev, 0, 0x06054b50);
  writeU16(ev, 4, 0);
  writeU16(ev, 6, 0);
  writeU16(ev, 8, entries.length);
  writeU16(ev, 10, entries.length);
  writeU32(ev, 12, centralSize);
  writeU32(ev, 16, offset);
  writeU16(ev, 20, 0);

  const totalLen = offset + centralSize + eocd.length;
  const out = new Uint8Array(totalLen);
  let cursor = 0;
  for (const part of localParts) {
    out.set(part, cursor);
    cursor += part.length;
  }
  for (const part of centralParts) {
    out.set(part, cursor);
    cursor += part.length;
  }
  out.set(eocd, cursor);
  return out;
}

function colNumberToRef(colIndexZeroBased) {
  let n = colIndexZeroBased + 1;
  let ref = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    ref = String.fromCharCode(65 + rem) + ref;
    n = Math.floor((n - 1) / 26);
  }
  return ref;
}

function buildCellXml(rowNum, colIdx, value, styleIdx = 0) {
  const ref = `${colNumberToRef(colIdx)}${rowNum}`;
  const sAttr = styleIdx > 0 ? ` s="${styleIdx}"` : '';
  if (typeof value === 'number' && Number.isFinite(value)) {
    return `<c r="${ref}"${sAttr}><v>${value}</v></c>`;
  }
  const text = String(value ?? '');
  return `<c r="${ref}" t="inlineStr"${sAttr}><is><t xml:space="preserve">${escapeXml(text)}</t></is></c>`;
}

function buildWorksheetXml(sheetRows, colWidths = [], mergeRanges = [], landscape = true) {
  const colsXml =
    colWidths.length > 0
      ? `<cols>${colWidths
          .map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`)
          .join('')}</cols>`
      : '';

  const rowsXml = sheetRows
    .map((r, idx) => {
      const rowNum = idx + 1;
      const cells = (r.cells || [])
        .map((c, cIdx) => {
          if (c && typeof c === 'object' && 'v' in c) {
            return buildCellXml(rowNum, cIdx, c.v, c.s ?? r.style ?? 0);
          }
          return buildCellXml(rowNum, cIdx, c, r.style ?? 0);
        })
        .join('');
      const htAttr = r.height ? ` ht="${r.height}" customHeight="1"` : '';
      return `<row r="${rowNum}"${htAttr}>${cells}</row>`;
    })
    .join('');

  const mergesXml =
    mergeRanges.length > 0
      ? `<mergeCells count="${mergeRanges.length}">${mergeRanges
          .map((ref) => `<mergeCell ref="${ref}"/>`)
          .join('')}</mergeCells>`
      : '';

  const pageSetupXml = landscape
    ? '<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>'
    : '<pageSetup paperSize="9" orientation="portrait" fitToWidth="1" fitToHeight="0"/>';

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  ${colsXml}
  <sheetData>${rowsXml}</sheetData>
  ${mergesXml}
  ${pageSetupXml}
</worksheet>`;
}

function buildWorkbookStylesXml() {
  // Índices de cellXfs (s):
  // 0 = Normal
  // 1 = Título (negrito 13pt verde-escuro)
  // 2 = Subtítulo/Meta (itálico cinza)
  // 3 = Cabeçalho Verde (#0F2E1F, branco negrito, centralizado)
  // 4 = Célula normal c/ borda e quebra de linha
  // 5 = Numérico decimal (0.00) c/ borda
  // 6 = Totalizador (fundo verde-claro suave negrito, centralizado)
  // 7 = Banner vertical SEMANA Nº XX (fundo #0F2E1F, dourado/branco negrito, textRotation=90)
  // 8 = Rótulo de campo (negrito fundo cinza-claro)
  // 9 = Status Cumprida (fundo verde-claro, texto verde-escuro negrito, centralizado)
  // 10 = Status Em atraso (fundo vermelho-claro, texto vermelho negrito, centralizado)
  // 11 = Status Pendente (fundo âmbar-claro, texto âmbar negrito, centralizado)
  // 12 = Célula centralizada c/ borda (datas, check, tempos)
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="8">
    <font><sz val="10"/><name val="Calibri"/><color rgb="FF1E293B"/></font>
    <font><b/><sz val="13"/><name val="Calibri"/><color rgb="FF0F2E1F"/></font>
    <font><i/><sz val="10"/><name val="Calibri"/><color rgb="FF475569"/></font>
    <font><b/><sz val="10"/><name val="Calibri"/><color rgb="FFFFFFFF"/></font>
    <font><b/><sz val="10"/><name val="Calibri"/><color rgb="FFE4C98E"/></font>
    <font><b/><sz val="10"/><name val="Calibri"/><color rgb="FF166534"/></font>
    <font><b/><sz val="10"/><name val="Calibri"/><color rgb="FFB91C1C"/></font>
    <font><b/><sz val="10"/><name val="Calibri"/><color rgb="FFB45309"/></font>
  </fonts>
  <fills count="8">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF0F2E1F"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFE6F0EA"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFDCFCE7"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFEE2E2"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFEF3C7"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFCBD5E1"/></left>
      <right style="thin"><color rgb="FFCBD5E1"/></right>
      <top style="thin"><color rgb="FFCBD5E1"/></top>
      <bottom style="thin"><color rgb="FFCBD5E1"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="13">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
    <xf numFmtId="0" fontId="3" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
    <xf numFmtId="2" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>
    <xf numFmtId="0" fontId="1" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="4" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" textRotation="90"/></xf>
    <xf numFmtId="0" fontId="0" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="5" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="6" fillId="6" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="7" fillId="7" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
  </cellXfs>
</styleSheet>`;
}

function statusCodeToXlsxStyle(code) {
  if (code === 'done') return 9;
  if (code === 'overdue') return 10;
  if (code === 'pending') return 11;
  return 12;
}

/**
 * Gera o arquivo .xlsx matricial (aba "Cronograma (Matriz)" + aba "Status & Resumo")
 * refletindo exatamente o mesmo recorte filtrado e os mesmos totais da Prévia e do PDF.
 */
export function generateMatrixScheduleXlsxUint8Array(reportData) {
  const m = reportData?.meta || {};
  const weeks = reportData?.selectedWeeks || [];
  const flatSessions = reportData?.flatSessions || [];
  const showStatus = m.showStatus !== false;

  const sheet1Rows = [
    { height: 24, style: 1, cells: [`Estudo - Aprovação · Cronograma Matricial da Mentoria`] },
    {
      style: 2,
      cells: [
        `Estudante: ${m.studentName || '—'}  |  Curso: ${m.courseName || '—'}  |  Recorte: ${m.scopeLabel || '—'}`
      ]
    },
    {
      style: 2,
      cells: [
        `Status consolidado: ${m.doneCount || 0}/${m.totalFilled || 0} cumpridas (${(m.completionPct || 0).toFixed(1).replace('.', ',')}%) · ${m.overdueCount || 0} em atraso · ${m.pendingCount || 0} pendentes · Tempo total: ${m.totalTimeFormatted || '00:00'} · Questões: ${m.totalQuestions || 0}`
      ]
    },
    { cells: [] }
  ];
  const sheet1Merges = [];

  if (weeks.length === 0) {
    sheet1Rows.push({
      style: 4,
      cells: ['', 'Nenhuma semana preenchida encontrada para o recorte selecionado.']
    });
  } else {
    for (const week of weeks) {
      // Linha cabeçalho verde (SEGUNDA..DOMINGO)
      sheet1Rows.push({
        height: 24,
        style: 3,
        cells: [
          'SEMANA',
          'SESSÃO / CAMPO',
          ...week.days.map((d) => d.dayUpper)
        ]
      });

      const firstWeekBodyRowNum = sheet1Rows.length + 1; // 1-based Excel row for DATA

      // Linha DATA
      sheet1Rows.push({
        height: 20,
        cells: [
          { v: week.matrixTag, s: 7 },
          { v: 'DATA', s: 8 },
          ...week.days.map((d) => ({ v: d.dateBr || '—', s: 12 }))
        ]
      });

      // Sessões 1..6
      for (let sIdx = 0; sIdx < 6; sIdx++) {
        const sNum = sIdx + 1;

        if (showStatus) {
          sheet1Rows.push({
            height: 19,
            cells: [
              { v: '', s: 7 },
              { v: `Sessão ${sNum} — Status`, s: 8 },
              ...week.days.map((d) => {
                const s = d.sessions[sIdx];
                if (!s || !s.isFilled) return { v: '—', s: 12 };
                return { v: s.statusLabel, s: statusCodeToXlsxStyle(s.statusCode) };
              })
            ]
          });
        }

        sheet1Rows.push({
          height: 28,
          cells: [
            { v: '', s: 7 },
            { v: showStatus ? 'Atividades' : `Sessão ${sNum} — Atividades`, s: 8 },
            ...week.days.map((d) => ({ v: d.sessions[sIdx]?.activity || '', s: 4 }))
          ]
        });

        sheet1Rows.push({
          height: 19,
          cells: [
            { v: '', s: 7 },
            { v: 'Questões Resolvidas | Pgto lidas', s: 8 },
            ...week.days.map((d) => {
              const s = d.sessions[sIdx];
              if (s?.questionsNum > 0 && String(s.questionsNum) === String(s.questions || '').trim()) {
                return { v: s.questionsNum, s: 12 };
              }
              return { v: s?.questions || '', s: 12 };
            })
          ]
        });

        sheet1Rows.push({
          height: 19,
          cells: [
            { v: '', s: 7 },
            { v: 'Tempo de Leitura', s: 8 },
            ...week.days.map((d) => ({ v: d.sessions[sIdx]?.time || '', s: 12 }))
          ]
        });

        sheet1Rows.push({
          height: 19,
          cells: [
            { v: '', s: 7 },
            { v: 'Check', s: 8 },
            ...week.days.map((d) => {
              const s = d.sessions[sIdx];
              if (!s || !s.isFilled) return { v: '☐', s: 12 };
              return s.checked ? { v: '☑', s: 9 } : { v: '☐', s: 12 };
            })
          ]
        });
      }

      // Linha final: Tempo total
      sheet1Rows.push({
        height: 22,
        cells: [
          { v: '', s: 7 },
          { v: `Tempo total (${week.totalTimeFormatted})`, s: 6 },
          ...week.days.map((d) => ({ v: d.dayTimeFormatted, s: 6 }))
        ]
      });

      const lastWeekBodyRowNum = sheet1Rows.length; // 1-based Excel row for Tempo total
      sheet1Merges.push(`A${firstWeekBodyRowNum}:A${lastWeekBodyRowNum}`);

      // Linha separadora entre semanas
      sheet1Rows.push({ cells: [] });
    }
  }

  // Aba 2: Status & Resumo (mesmo recorte e totais idênticos!)
  const sheet2Rows = [
    { height: 24, style: 1, cells: [`Status & Resumo Consolidado — ${m.courseName || ''}`] },
    { style: 2, cells: [`Estudante: ${m.studentName || '—'}  |  Recorte: ${m.scopeLabel || '—'}  |  Gerado em: ${m.generatedAt || ''}`] },
    { cells: [] },
    { height: 22, style: 3, cells: ['Indicador de Status', 'Valor'] },
    { height: 19, style: 0, cells: ['Critério de metas de questões', m.questionGoalFull || 'Meta configurável'] },
    { style: 4, cells: ['Semanas no recorte', Number(m.selectedWeeksCount) || 0] },
    { style: 4, cells: ['Total de sessões preenchidas', Number(m.totalFilled) || 0] },
    { cells: [{ v: 'Sessões Cumpridas', s: 4 }, { v: Number(m.doneCount) || 0, s: 9 }] },
    { cells: [{ v: 'Sessões Em atraso', s: 4 }, { v: Number(m.overdueCount) || 0, s: 10 }] },
    { cells: [{ v: 'Sessões Pendentes', s: 4 }, { v: Number(m.pendingCount) || 0, s: 11 }] },
    { style: 4, cells: ['Percentual cumprido (%)', { v: Number(m.completionPct) || 0, s: 5 }] },
    { style: 4, cells: ['Tempo total (HH:MM)', m.totalTimeFormatted || '00:00'] },
    { style: 4, cells: ['Tempo total (horas)', { v: Number(m.totalHours) || 0, s: 5 }] },
    { style: 4, cells: ['Total de Questões / Páginas', Number(m.totalQuestions) || 0] },
    { cells: [] },
    {
      height: 22,
      style: 3,
      cells: ['Semana', 'Período', 'Sessões', 'Cumpridas', 'Em atraso', 'Pendentes', '% Cumprido', 'Tempo total', 'Questões']
    }
  ];

  for (const w of weeks) {
    sheet2Rows.push({
      style: 4,
      cells: [
        w.label,
        w.fullDateRange || '—',
        w.filledCount,
        { v: w.doneCount, s: 9 },
        { v: w.overdueCount, s: w.overdueCount > 0 ? 10 : 12 },
        { v: w.pendingCount, s: w.pendingCount > 0 ? 11 : 12 },
        { v: w.completionPct, s: 5 },
        { v: w.totalTimeFormatted, s: 12 },
        w.totalQuestions
      ]
    });
  }

  if (weeks.length > 0) {
    sheet2Rows.push({
      height: 22,
      style: 6,
      cells: [
        'TOTAL',
        `${weeks.length} sem.`,
        m.totalFilled || 0,
        m.doneCount || 0,
        m.overdueCount || 0,
        m.pendingCount || 0,
        { v: m.completionPct || 0, s: 6 },
        m.totalTimeFormatted || '00:00',
        m.totalQuestions || 0
      ]
    });
  }

  if (flatSessions.length > 0) {
    sheet2Rows.push({ cells: [] });
    sheet2Rows.push({
      height: 22,
      style: 3,
      cells: ['Semana', 'Data', 'Dia', 'Sessão', 'Status', 'Atividades', 'Questões | Pgto', 'Tempo', 'Check']
    });
    for (const s of flatSessions) {
      sheet2Rows.push({
        style: 4,
        cells: [
          s.weekLabel,
          s.dateBr,
          s.dayUpper,
          `Sessão ${s.sessionNum}`,
          { v: s.statusLabel || '—', s: statusCodeToXlsxStyle(s.statusCode) },
          s.activity,
          s.questions,
          s.time,
          s.checked ? { v: '☑', s: 9 } : { v: '☐', s: 12 }
        ]
      });
    }
  }

  const sheet1Xml = buildWorksheetXml(sheet1Rows, [8, 30, 24, 24, 24, 24, 24, 24, 24], sheet1Merges, true);
  const sheet2Xml = buildWorksheetXml(sheet2Rows, [14, 22, 12, 12, 14, 34, 15, 13, 12], [], true);

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Cronograma (Matriz)" sheetId="1" r:id="rId1"/>
    <sheet name="Status e Resumo" sheetId="2" r:id="rId2"/>
  </sheets>
</workbook>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  return createZipUint8Array([
    { name: '[Content_Types].xml', data: contentTypesXml },
    { name: '_rels/.rels', data: rootRelsXml },
    { name: 'xl/workbook.xml', data: workbookXml },
    { name: 'xl/_rels/workbook.xml.rels', data: workbookRelsXml },
    { name: 'xl/styles.xml', data: buildWorkbookStylesXml() },
    { name: 'xl/worksheets/sheet1.xml', data: sheet1Xml },
    { name: 'xl/worksheets/sheet2.xml', data: sheet2Xml }
  ]);
}

export function downloadMatrixScheduleXlsx(reportData) {
  const bytes = generateMatrixScheduleXlsxUint8Array(reportData);
  const blob = new Blob([bytes], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
  const slug = String(reportData?.meta?.profileId || 'estudo').replace(/[^a-z0-9-_]+/gi, '-');
  const firstW = reportData?.selectedWeeks?.[0]?.weekNum || 1;
  const lastW = reportData?.selectedWeeks?.[reportData.selectedWeeks.length - 1]?.weekNum || firstW;
  const tag =
    reportData?.meta?.selectionMode === 'all'
      ? `todas-S${pad2(firstW)}-S${pad2(lastW)}`
      : firstW === lastW
        ? `S${pad2(firstW)}`
        : `S${pad2(firstW)}-S${pad2(lastW)}`;
  const filename = `cronograma-mentoria-${slug}-${tag}.xlsx`;

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  return filename;
}

/* ==================== Compatibilidade com Exportação por Período (Dia/Semana/Mês/Ano) ==================== */

export function buildScheduleExportData({
  period = 'week',
  referenceDate = new Date(),
  sourceMode = 'auto',
  customItems = [],
  weeks = [],
  goal = null,
  structureMode = 'completo',
  studentName = '',
  courseName = '',
  profileId = ''
} = {}) {
  const safePeriod = ['day', 'week', 'month', 'year'].includes(period) ? period : 'week';
  const ref = parseIsoOrDate(referenceDate);
  const cleanCustom = (Array.isArray(customItems) ? customItems : []).filter(
    (it) => it && typeof it === 'object' && String(it.disciplina || it.materia || '').trim()
  );
  const effectiveSource =
    sourceMode === 'custom'
      ? 'custom'
      : sourceMode === 'course'
        ? 'course'
        : cleanCustom.length > 0
          ? 'custom'
          : 'course';

  let rangeStart = ref;
  let rangeEnd = ref;
  let periodTitle = '';

  if (safePeriod === 'day') {
    const wd = WEEKDAY_BY_JS.get(ref.getDay());
    periodTitle = `Dia ${formatDateBRLocal(ref)} (${wd?.label || ''})`;
  } else if (safePeriod === 'week') {
    rangeStart = startOfWeekMonday(ref);
    rangeEnd = addDays(rangeStart, 6);
    periodTitle = `Semana de ${formatDateBRLocal(rangeStart)} a ${formatDateBRLocal(rangeEnd)}`;
  } else if (safePeriod === 'month') {
    rangeStart = new Date(ref.getFullYear(), ref.getMonth(), 1);
    rangeEnd = new Date(ref.getFullYear(), ref.getMonth() + 1, 0);
    periodTitle = `${MONTH_NAMES[ref.getMonth()]} de ${ref.getFullYear()}`;
  } else {
    rangeStart = new Date(ref.getFullYear(), 0, 1);
    rangeEnd = new Date(ref.getFullYear(), 11, 31);
    periodTitle = `Ano ${ref.getFullYear()} (Janeiro a Dezembro)`;
  }

  const rows = [];
  if (effectiveSource === 'custom' && cleanCustom.length > 0) {
    if (safePeriod === 'year') {
      const year = ref.getFullYear();
      for (let m = 0; m < 12; m++) {
        const monthStart = new Date(year, m, 1);
        const monthEnd = new Date(year, m + 1, 0);
        const dayCounts = { seg: 0, ter: 0, qua: 0, qui: 0, sex: 0, sab: 0, dom: 0 };
        for (let d = new Date(monthStart); d <= monthEnd; d = addDays(d, 1)) {
          const wd = WEEKDAY_BY_JS.get(d.getDay());
          if (wd) dayCounts[wd.key]++;
        }
        for (const item of cleanCustom) {
          const itemDays = normalizeDaysList(item.days);
          const occurrences = itemDays.reduce((acc, k) => acc + (dayCounts[k] || 0), 0);
          if (occurrences <= 0) continue;
          const unitMinutes = Math.max(5, Math.round(Number(item.minutes) || 60));
          const unitQuestions = Math.max(0, Math.round(Number(item.questionsGoal) || 0));
          const totalMin = unitMinutes * occurrences;
          rows.push({
            dateIso: formatDateISOLocal(monthStart),
            dateBr: `${MONTH_NAMES[m].slice(0, 3)}/${year}`,
            dayLabel: `${occurrences} sessões`,
            disciplina: String(item.disciplina || item.materia || '').trim(),
            topico: String(item.topico || item.conteudo || '').trim() || '—',
            bloco: formatBlockLabel(item.bloco, structureMode),
            minutes: totalMin,
            hours: Math.round((totalMin / 60) * 100) / 100,
            questionsGoal: unitQuestions * occurrences,
            priority: formatPriorityLabel(item.priority),
            status: item.completed ? 'Cumprida' : 'Pendente',
            notes: String(item.notes || '').trim()
          });
        }
      }
    } else {
      for (let d = new Date(rangeStart); d <= rangeEnd; d = addDays(d, 1)) {
        const wd = WEEKDAY_BY_JS.get(d.getDay());
        if (!wd) continue;
        for (const item of cleanCustom) {
          if (!normalizeDaysList(item.days).includes(wd.key)) continue;
          const minutes = Math.max(5, Math.round(Number(item.minutes) || 60));
          const statusInfo = resolveSessionMatrixStatus(
            { activity: item.disciplina, checked: item.completed, timeMinutes: minutes },
            d,
            new Date()
          );
          rows.push({
            dateIso: formatDateISOLocal(d),
            dateBr: formatDateBRLocal(d),
            dayLabel: wd.short,
            disciplina: String(item.disciplina || item.materia || '').trim(),
            topico: String(item.topico || item.conteudo || '').trim() || '—',
            bloco: formatBlockLabel(item.bloco, structureMode),
            minutes,
            hours: Math.round((minutes / 60) * 100) / 100,
            questionsGoal: Math.max(0, Math.round(Number(item.questionsGoal) || 0)),
            priority: formatPriorityLabel(item.priority),
            status: statusInfo.label || 'Pendente',
            notes: String(item.notes || '').trim()
          });
        }
      }
    }
  } else {
    const matrixReport = buildMatrixReportData({
      selectionMode: 'all',
      sourceMode: 'course',
      weeks,
      goal,
      structureMode,
      studentName,
      courseName,
      profileId
    });
    for (const s of matrixReport.flatSessions) {
      rows.push({
        dateIso: s.dateBr,
        dateBr: s.dateBr,
        dayLabel: `${s.weekLabel} · ${s.dayUpper.slice(0, 3)}`,
        disciplina: s.activity,
        topico: '—',
        bloco: structureMode === 'enxuto' ? 'Enxuto (Único)' : 'Bloco A',
        minutes: s.timeMinutes,
        hours: Math.round((s.timeMinutes / 60) * 100) / 100,
        questionsGoal: s.questionsNum,
        priority: 'P2 · Média',
        status: s.statusLabel || 'Pendente',
        notes: ''
      });
    }
  }

  let totalMinutes = 0;
  let totalQuestions = 0;
  let completedCount = 0;
  for (const r of rows) {
    totalMinutes += Number(r.minutes) || 0;
    totalQuestions += Number(r.questionsGoal) || 0;
    if (r.status === 'Cumprida' || r.status === 'Concluído') completedCount++;
  }

  return {
    meta: {
      period: safePeriod,
      periodLabel: PERIOD_LABELS[safePeriod],
      periodTitle,
      rangeStartIso: formatDateISOLocal(rangeStart),
      rangeEndIso: formatDateISOLocal(rangeEnd),
      sourceUsed: effectiveSource,
      sourceLabel: effectiveSource === 'custom' ? 'Cronograma Próprio do Aluno' : 'Plano de Estudos do Curso',
      studentName: String(studentName || '').trim() || 'Aluno(a)',
      courseName: String(courseName || profileId || 'Estudo - Aprovação').trim(),
      profileId: String(profileId || 'estudo').trim(),
      structureLabel: structureMode === 'enxuto' ? 'Enxuto (1 bloco único)' : 'Padrão (Blocos A, B e C)',
      generatedAt: new Date().toLocaleString('pt-BR'),
      totalRows: rows.length,
      totalMinutes,
      totalHours: Math.round((totalMinutes / 60) * 100) / 100,
      totalQuestions,
      completedCount
    },
    rows,
    bySubject: []
  };
}

export function generateScheduleXlsxUint8Array(exportData) {
  if (exportData?.selectedWeeks) {
    return generateMatrixScheduleXlsxUint8Array(exportData);
  }
  const fakeMatrix = {
    meta: {
      ...(exportData?.meta || {}),
      scopeLabel: exportData?.meta?.periodTitle || '',
      showStatus: true,
      showStatusSummary: true,
      selectedWeeksCount: 0,
      totalFilled: exportData?.rows?.length || 0,
      doneCount: exportData?.meta?.completedCount || 0,
      overdueCount: 0,
      pendingCount: Math.max(0, (exportData?.rows?.length || 0) - (exportData?.meta?.completedCount || 0)),
      completionPct: 0,
      totalTimeFormatted: formatMinutesHHMM(exportData?.meta?.totalMinutes || 0)
    },
    selectedWeeks: [],
    flatSessions: (exportData?.rows || []).map((r, i) => ({
      weekLabel: r.dayLabel || '—',
      dateBr: r.dateBr || '—',
      dayUpper: r.dayLabel || '—',
      sessionNum: i + 1,
      statusCode: r.status === 'Cumprida' ? 'done' : 'pending',
      statusLabel: r.status || 'Pendente',
      activity: r.disciplina || '',
      questions: String(r.questionsGoal || 0),
      time: formatMinutesHHMM(r.minutes || 0),
      checked: r.status === 'Cumprida'
    }))
  };
  return generateMatrixScheduleXlsxUint8Array(fakeMatrix);
}

export function downloadScheduleXlsx(exportData) {
  return downloadMatrixScheduleXlsx(exportData);
}

export function buildSchedulePrintHtml(exportData) {
  if (exportData?.selectedWeeks) {
    return buildMatrixReportHtml(exportData);
  }
  return buildMatrixReportHtml({
    meta: { ...(exportData?.meta || {}), showStatus: true, showStatusSummary: true },
    selectedWeeks: []
  });
}

export function triggerSchedulePdfPrint(exportData, opts = {}) {
  return triggerMatrixPdfPrint(exportData, opts);
}
