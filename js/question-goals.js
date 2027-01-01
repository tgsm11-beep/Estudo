/**
 * Modelo flexível de metas de questões no cronograma.
 * Substitui qualquer padrão fixo/hardcoded ("25 questões/dia") por configuração editável:
 *  - Meta base por dia, por semana ou 0 (leitura/revisão pura)
 *  - Variação por dia da semana (Seg–Dom: valores absolutos ou multiplicadores, incluindo 0)
 *  - Progressão por semana/ciclo (rampa percentual mensal com teto de reta final, ou faixas de semanas)
 *  - Sobrescrita opcional por disciplina/bloco (inclusive 0 para leitura/revisão pura)
 */

export const QUESTION_DAY_KEYS = ['seg', 'ter', 'qua', 'qui', 'sex', 'sab', 'dom'];

export const QUESTION_DAY_LABELS = {
  seg: 'Seg',
  ter: 'Ter',
  qua: 'Qua',
  qui: 'Qui',
  sex: 'Sex',
  sab: 'Sáb',
  dom: 'Dom'
};

export const DEFAULT_QUESTION_GOAL_CONFIG = {
  baseMode: 'daily', // 'daily' | 'weekly' | 'none'
  baseValue: 20, // fallback inicial editável (nunca "mínimo oficial")
  dayVariationMode: 'multiplier', // 'multiplier' | 'fixed'
  dayValues: {
    seg: 1,
    ter: 1,
    qua: 1,
    qui: 1,
    sex: 1,
    sab: 1,
    dom: 0
  },
  progressionMode: 'none', // 'none' | 'monthly_pct' | 'phases'
  monthlyRampPct: 10, // +10% a cada 4 semanas
  finalStretchCap: 0, // 0 = sem teto; >0 = teto máximo diário na reta final
  phases: [
    { fromWeek: 1, toWeek: 4, factor: 0.8 },
    { fromWeek: 5, toWeek: 12, factor: 1.0 },
    { fromWeek: 13, toWeek: 192, factor: 1.25 }
  ]
};

function clamp(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function normalizeQuestionGoalConfig(raw = null) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const baseMode = ['daily', 'weekly', 'none'].includes(src.baseMode) ? src.baseMode : 'daily';
  const maxBase = baseMode === 'weekly' ? 5000 : 1000;
  const rawBase = src.baseValue !== undefined && src.baseValue !== null ? src.baseValue : DEFAULT_QUESTION_GOAL_CONFIG.baseValue;
  const baseValue = baseMode === 'none' ? 0 : Math.round(clamp(rawBase, 0, maxBase, DEFAULT_QUESTION_GOAL_CONFIG.baseValue));

  const dayVariationMode = src.dayVariationMode === 'fixed' ? 'fixed' : 'multiplier';
  const rawDays = src.dayValues && typeof src.dayValues === 'object' ? src.dayValues : {};
  const dayValues = {};
  for (const dk of QUESTION_DAY_KEYS) {
    const defVal = dayVariationMode === 'fixed'
      ? (dk === 'dom' ? 0 : baseMode === 'weekly' ? Math.round(baseValue / 6) : baseValue)
      : DEFAULT_QUESTION_GOAL_CONFIG.dayValues[dk];
    if (dayVariationMode === 'fixed') {
      dayValues[dk] = Math.round(clamp(rawDays[dk] ?? defVal, 0, 1000, defVal));
    } else {
      dayValues[dk] = Math.round(clamp(rawDays[dk] ?? defVal, 0, 5, defVal) * 100) / 100;
    }
  }

  const progressionMode = ['none', 'monthly_pct', 'phases'].includes(src.progressionMode)
    ? src.progressionMode
    : 'none';
  const monthlyRampPct = Math.round(clamp(src.monthlyRampPct ?? 10, -50, 200, 10) * 10) / 10;
  const finalStretchCap = Math.round(clamp(src.finalStretchCap ?? 0, 0, 1000, 0));

  const rawPhases = Array.isArray(src.phases) && src.phases.length > 0
    ? src.phases
    : DEFAULT_QUESTION_GOAL_CONFIG.phases;
  const phases = rawPhases.slice(0, 6).map((p, idx) => ({
    fromWeek: Math.round(clamp(p?.fromWeek ?? (idx === 0 ? 1 : idx * 4 + 1), 1, 192, 1)),
    toWeek: Math.round(clamp(p?.toWeek ?? 192, 1, 192, 192)),
    factor: Math.round(clamp(p?.factor ?? 1, 0, 5, 1) * 100) / 100
  }));

  return {
    baseMode,
    baseValue,
    dayVariationMode,
    dayValues,
    progressionMode,
    monthlyRampPct,
    finalStretchCap,
    phases
  };
}

function storageKeyForProfile(profileId) {
  const id = String(profileId || window.ESTUDO_CONFIG?.id || 'trt-rs').trim();
  return `estudo_question_goal_${id}`;
}

export function loadQuestionGoalConfig(profileId) {
  try {
    const raw = localStorage.getItem(storageKeyForProfile(profileId));
    if (raw) {
      return normalizeQuestionGoalConfig(JSON.parse(raw));
    }
  } catch {
    // ignore storage errors
  }
  const fromCfg = window.ESTUDO_CONFIG?.questionGoal;
  return normalizeQuestionGoalConfig(fromCfg || null);
}

export function saveQuestionGoalConfig(rawConfig, profileId) {
  const normalized = normalizeQuestionGoalConfig(rawConfig);
  try {
    localStorage.setItem(storageKeyForProfile(profileId), JSON.stringify(normalized));
  } catch {
    // ignore quota errors
  }
  if (typeof window !== 'undefined' && window.ESTUDO_CONFIG) {
    window.ESTUDO_CONFIG.questionGoal = normalized;
  }
  return normalized;
}

/**
 * Calcula o fator multiplicador da semana/ciclo conforme progressão configurada.
 */
export function getWeekProgressionFactor(questionGoal, weekNum = 1) {
  const cfg = normalizeQuestionGoalConfig(questionGoal);
  const w = Math.max(1, Math.round(Number(weekNum) || 1));

  if (cfg.progressionMode === 'monthly_pct') {
    const monthIndex = Math.floor((w - 1) / 4);
    const factor = Math.pow(1 + cfg.monthlyRampPct / 100, monthIndex);
    return Math.max(0, Math.min(5, factor));
  }

  if (cfg.progressionMode === 'phases') {
    const matched = cfg.phases.find((p) => w >= p.fromWeek && w <= p.toWeek);
    if (matched) return Math.max(0, matched.factor);
    const last = cfg.phases[cfg.phases.length - 1];
    return last ? Math.max(0, last.factor) : 1;
  }

  return 1;
}

/**
 * Calcula a meta total de questões para um dia específico (Seg–Dom) em determinada semana.
 * Retorna 0 para dias de leitura/revisão pura ou quando baseMode === 'none'.
 */
export function computeDayQuestionTarget({ questionGoal, weekNum = 1, dayKey = 'seg' } = {}) {
  const cfg = normalizeQuestionGoalConfig(questionGoal);
  const dk = QUESTION_DAY_KEYS.includes(dayKey) ? dayKey : 'seg';

  if (cfg.baseMode === 'none') return 0;

  let baseForDay = 0;
  if (cfg.dayVariationMode === 'fixed') {
    baseForDay = Math.max(0, Number(cfg.dayValues[dk]) || 0);
  } else {
    const mult = Math.max(0, Number(cfg.dayValues[dk]) || 0);
    if (mult === 0 || cfg.baseValue <= 0) return 0;

    if (cfg.baseMode === 'weekly') {
      const sumWeights = QUESTION_DAY_KEYS.reduce(
        (acc, k) => acc + Math.max(0, Number(cfg.dayValues[k]) || 0),
        0
      );
      if (sumWeights <= 0) return 0;
      baseForDay = (cfg.baseValue * mult) / sumWeights;
    } else {
      baseForDay = cfg.baseValue * mult;
    }
  }

  if (baseForDay <= 0) return 0;

  const factor = getWeekProgressionFactor(cfg, weekNum);
  let target = Math.round(baseForDay * factor);
  if (cfg.finalStretchCap > 0) {
    target = Math.min(cfg.finalStretchCap, target);
  }
  return Math.max(0, target);
}

/**
 * Calcula a meta de questões para uma sessão/bloco específica, respeitando:
 * 1) Sobrescrita explícita por disciplina/bloco (inclusive 0 = leitura/revisão pura)
 * 2) Regra flexível do dia da semana + progressão semanal
 */
export function computeSessionQuestionTarget({
  questionGoal,
  weekNum = 1,
  dayKey = 'seg',
  sessionsInDay = 1,
  itemOverride = null
} = {}) {
  // 1) Sobrescrita explícita na disciplina/bloco
  if (itemOverride && typeof itemOverride === 'object') {
    if (itemOverride.questionsMode === 'custom') {
      return Math.max(0, Math.round(Number(itemOverride.questionsGoal) || 0));
    }
    if (itemOverride.overrideQuestions !== undefined && itemOverride.overrideQuestions !== null && itemOverride.overrideQuestions !== '') {
      return Math.max(0, Math.round(Number(itemOverride.overrideQuestions) || 0));
    }
  }

  const dayTarget = computeDayQuestionTarget({ questionGoal, weekNum, dayKey });
  if (dayTarget <= 0) return 0;
  const count = Math.max(1, Math.round(Number(sessionsInDay) || 1));
  return Math.max(1, Math.round(dayTarget / count));
}

/**
 * Soma estimada de questões na semana N considerando Seg–Dom.
 */
export function computeWeeklyQuestionEstimate(questionGoal, weekNum = 1) {
  const cfg = normalizeQuestionGoalConfig(questionGoal);
  let total = 0;
  const byDay = {};
  for (const dk of QUESTION_DAY_KEYS) {
    const q = computeDayQuestionTarget({ questionGoal: cfg, weekNum, dayKey: dk });
    byDay[dk] = q;
    total += q;
  }
  return { total, byDay, weekNum };
}

/**
 * Gera rótulo curto e descrição transparente do critério de metas de questões
 * para exibição na grade, no Meu Cronograma Editável, no IA Cronograma e na Prévia/PDF/Excel.
 */
export function describeQuestionGoalCriteria(questionGoal) {
  const cfg = normalizeQuestionGoalConfig(questionGoal);
  if (cfg.baseMode === 'none' || (cfg.dayVariationMode !== 'fixed' && cfg.baseValue === 0)) {
    return {
      shortLabel: 'Leitura/revisão pura (0 questões obrigatórias)',
      fullLabel: 'Sem meta fixa de questões (dias de leitura/revisão pura; sobrescrita por disciplina permitida)'
    };
  }

  const dayVals = QUESTION_DAY_KEYS.map((k) => cfg.dayValues[k]);
  const zeroDays = QUESTION_DAY_KEYS.filter((k) => (Number(cfg.dayValues[k]) || 0) === 0).map((k) => QUESTION_DAY_LABELS[k]);
  const hasDayDiff = new Set(dayVals.map((v) => Number(v) || 0)).size > 1;

  const basePart =
    cfg.dayVariationMode === 'fixed'
      ? `Meta variável por dia (${computeWeeklyQuestionEstimate(cfg, 1).total} q/sem)`
      : cfg.baseMode === 'weekly'
        ? `${cfg.baseValue} q/semana`
        : `${cfg.baseValue} q/dia`;

  const dayPart = hasDayDiff
    ? zeroDays.length > 0
      ? `variação Seg–Dom (${zeroDays.join(', ')}: 0)`
      : 'variação por dia da semana'
    : 'distribuição uniforme';

  let progPart = '';
  if (cfg.progressionMode === 'monthly_pct' && cfg.monthlyRampPct !== 0) {
    const sign = cfg.monthlyRampPct > 0 ? '+' : '';
    progPart = `rampa ${sign}${cfg.monthlyRampPct}%/mês`;
  } else if (cfg.progressionMode === 'phases') {
    const p1 = cfg.phases[0];
    const pLast = cfg.phases[cfg.phases.length - 1];
    progPart = `faixas por semana (${Math.round((p1?.factor || 1) * 100)}% → ${Math.round((pLast?.factor || 1) * 100)}%)`;
  }
  if (cfg.finalStretchCap > 0) {
    progPart = progPart ? `${progPart}, teto ${cfg.finalStretchCap}/dia` : `teto ${cfg.finalStretchCap}/dia`;
  }

  const isVariable = hasDayDiff || cfg.progressionMode !== 'none' || cfg.dayVariationMode === 'fixed' || cfg.baseMode === 'weekly';
  const shortLabel = isVariable
    ? `Meta variável por dia/semana (${basePart})`
    : `Meta configurável (${basePart})`;

  const parts = [basePart, dayPart, progPart].filter(Boolean);
  return {
    shortLabel,
    fullLabel: parts.join(' · ')
  };
}
