import { computePdfChecklistStats } from './pdf-checklist.js';

const AI_PREFS_PREFIX = 'estudo_ai_schedule_prefs_';

export const AI_PROVIDERS = [
  {
    id: 'chatgpt',
    label: 'ChatGPT',
    url: 'https://chatgpt.com/',
    buildUrl(promptText) {
      if (promptText && promptText.length <= 3200) {
        return `https://chatgpt.com/?q=${encodeURIComponent(promptText)}`;
      }
      return 'https://chatgpt.com/';
    }
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    url: 'https://gemini.google.com/app',
    buildUrl() {
      return 'https://gemini.google.com/app';
    }
  },
  {
    id: 'claude',
    label: 'Claude',
    url: 'https://claude.ai/new',
    buildUrl() {
      return 'https://claude.ai/new';
    }
  }
];

export const AI_FOCUS_MODES = [
  {
    id: 'balanced',
    label: 'Equilibrar cronograma semanal (teoria + revisões + questões)'
  },
  {
    id: 'weak_spots',
    label: 'Intensivo nos pontos fracos, dúvidas e revisões atrasadas'
  },
  {
    id: 'enxuto_routine',
    label: 'Adaptar para rotina enxuta / baixa disponibilidade de horas'
  }
];

function fmtDec(val, digits = 1) {
  if (!Number.isFinite(val)) return '—';
  return val.toFixed(digits).replace('.', ',');
}

function cleanTitle(cfg) {
  return String(cfg?.appTitle || cfg?.id || 'Concurso')
    .replace(/^Painel de Estudo\s*[—–-]\s*/i, '')
    .trim();
}

export function loadAiSchedulePrefs(profileId = 'trt-rs') {
  try {
    const raw = localStorage.getItem(`${AI_PREFS_PREFIX}${profileId}`);
    if (!raw) {
      return { provider: 'chatgpt', focus: 'balanced', endpointUrl: '/api/ai-schedule', extraNotes: '' };
    }
    const p = JSON.parse(raw);
    return {
      provider: AI_PROVIDERS.some((x) => x.id === p?.provider) ? p.provider : 'chatgpt',
      focus: AI_FOCUS_MODES.some((x) => x.id === p?.focus) ? p.focus : 'balanced',
      endpointUrl: typeof p?.endpointUrl === 'string' && p.endpointUrl.trim() ? p.endpointUrl.trim() : '/api/ai-schedule',
      extraNotes: typeof p?.extraNotes === 'string' ? p.extraNotes.slice(0, 600) : ''
    };
  } catch {
    return { provider: 'chatgpt', focus: 'balanced', endpointUrl: '/api/ai-schedule', extraNotes: '' };
  }
}

export function saveAiSchedulePrefs(partial = {}, profileId = 'trt-rs') {
  const next = { ...loadAiSchedulePrefs(profileId), ...partial };
  try {
    localStorage.setItem(`${AI_PREFS_PREFIX}${profileId}`, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

export function buildAiSchedulePayload(state = {}, config = {}, options = {}) {
  const analytics = state.analytics || {};
  const kpis = analytics.kpis || {};
  const goalData = state.goal || {};
  const goal = goalData.goal || config.studyGoal || {};
  const pace = goalData.pace || {};
  const edital = goalData.edital || {};
  const timeline = goalData.timeline || {};
  const hoursSummary = state.hoursSummary || {};
  const structureMode = analytics.structureMode || goal.structureMode || 'completo';

  const bySubjectGoal = new Map((goalData.bySubject || []).map((s) => [s.sigla, s]));
  const subjects = (analytics.subjectsSummary || []).map((s) => {
    const g = bySubjectGoal.get(s.sigla);
    return {
      sigla: s.sigla,
      materia: s.materia,
      startedTopics: g?.startedTopics ?? s.filtrosIniciados ?? 0,
      totalTopics: g?.totalTopics ?? s.filtrosTotal ?? 0,
      remainingBlocks: g?.remainingBlocks ?? Math.max(0, (s.blocosTotal || 0) - (s.blocosPreenchidos || 0)),
      pctDone: Number.isFinite(g?.pctDone) ? Number(g.pctDone.toFixed(1)) : 0,
      totalQuestoes: s.total || 0,
      aproveitamento: Number.isFinite(s.aproveitamento) ? Number(s.aproveitamento.toFixed(1)) : null
    };
  });

  const weakTopics = (analytics.review?.queue || []).slice(0, 8).map((it) => ({
    sigla: it.sigla,
    materia: it.materia,
    filtro: it.filtro,
    bloco: structureMode === 'enxuto' ? 'Único' : it.bloco,
    aproveitamento: Number.isFinite(it.latestCycle?.aproveitamento)
      ? Number(it.latestCycle.aproveitamento.toFixed(1))
      : null,
    duvidas: it.latestCycle?.duvidas || 0,
    erros: it.latestCycle?.erros || 0,
    daysSinceLast: it.daysSinceLast,
    reviewScore: it.reviewScore,
    reasons: (it.reviewReasons || []).slice(0, 3)
  }));

  const currentWeek =
    (goalData.weeklySchedule || []).find((w) => w.isCurrent) ||
    (goalData.weeklySchedule || [])[0] ||
    null;

  const pdfProgress = computePdfChecklistStats(
    state.pdfChecklist || {},
    analytics.enrichedItems || [],
    structureMode
  );

  return {
    profile: {
      id: config.id || 'perfil',
      exam: cleanTitle(config),
      studentName: state.studentName || config.studentName || 'Estudante',
      structureMode,
      blockMinutes: Number(goal.blockMinutes || 75)
    },
    goal: {
      startDate: goal.startDate || '',
      endDateBR: timeline.endDateBR || '',
      targetWeeks: Number(goal.targetWeeks || 16),
      currentWeek: Number(timeline.currentWeek || 1),
      remainingWeeks: Number.isFinite(edital.remainingWeeks) ? Number(edital.remainingWeeks.toFixed(1)) : 0,
      daysPerWeek: Number(goal.daysPerWeek || 6),
      hoursPerDay: Number(goal.hoursPerDay || 3),
      hoursPerWeekBudget: Number.isFinite(pace.hoursPerWeekBudget) ? Number(pace.hoursPerWeekBudget.toFixed(1)) : 0,
      hoursNeeded: Number.isFinite(pace.hoursNeeded) ? Number(pace.hoursNeeded.toFixed(1)) : 0,
      hoursAvailable: Number.isFinite(pace.hoursAvailable) ? Number(pace.hoursAvailable.toFixed(1)) : 0,
      utilizationPct: Number.isFinite(pace.utilization) ? Math.round(pace.utilization * 100) : null,
      suggestedWeeks: Number(pace.suggestedWeeks || goal.targetWeeks || 16)
    },
    progress: {
      totalQuestoes: Number(kpis.totalQuestoes || 0),
      aproveitamentoGeral: Number.isFinite(kpis.aproveitamentoGeral) ? Number(kpis.aproveitamentoGeral.toFixed(1)) : null,
      taxaConfianca: Number.isFinite(kpis.taxaConfianca) ? Number(kpis.taxaConfianca.toFixed(1)) : null,
      topicosEstudados: Number(edital.topicosEstudados ?? kpis.filtrosIniciados ?? 0),
      totalTopicos: Number(edital.totalTopicosEdital ?? kpis.filtrosTotal ?? 0),
      pctEdital: Number.isFinite(edital.pctConcluido) ? Number(edital.pctConcluido.toFixed(1)) : 0,
      remainingBlocks: Number(goalData.counts?.remainingBlocks || 0),
      hoursLoggedTotal: Number.isFinite(hoursSummary.totalHours) ? Number(hoursSummary.totalHours.toFixed(1)) : 0,
      hoursLoggedWeek: Number.isFinite(hoursSummary.weekHours) ? Number(hoursSummary.weekHours.toFixed(1)) : 0
    },
    currentWeekLabel: currentWeek?.label || 'Semana 01',
    currentWeekBlocks: (currentWeek?.blocks || []).slice(0, 8).map((b) => ({
      sigla: b.sigla,
      filtro: b.filtro,
      bloco: structureMode === 'enxuto' ? 'Único' : b.bloco
    })),
    subjects,
    weakTopics,
    pdfProgress,
    focus: options.focus || 'balanced',
    extraNotes: String(options.extraNotes || '').trim()
  };
}

export function buildAiSchedulePrompt(state = {}, config = {}, options = {}) {
  const p = buildAiSchedulePayload(state, config, options);
  const focusObj = AI_FOCUS_MODES.find((f) => f.id === p.focus) || AI_FOCUS_MODES[0];
  const structLabel =
    p.profile.structureMode === 'enxuto'
      ? 'Enxuto (1 bloco consolidado por tópico)'
      : 'Padrão (Blocos A = núcleo/lei seca, B = jurisprudência/complemento, C = ajuste fino/questões)';

  const subjectsLines =
    p.subjects.length > 0
      ? p.subjects
          .map(
            (s) =>
              `- ${s.sigla} (${s.materia}): ${s.startedTopics}/${s.totalTopics} tópicos (${fmtDec(s.pctDone)}%), ${s.remainingBlocks} blocos restantes, aproveitamento ${s.aproveitamento !== null ? `${fmtDec(s.aproveitamento)}%` : 'sem questões'}`
          )
          .join('\n')
      : '- Nenhuma matéria cadastrada ainda.';

  const weakLines =
    p.weakTopics.length > 0
      ? p.weakTopics
          .map(
            (w) =>
              `- ${w.sigla} · ${w.filtro}${p.profile.structureMode === 'enxuto' ? '' : ` (Bloco ${w.bloco})`}: ${w.aproveitamento !== null ? `${fmtDec(w.aproveitamento)}%` : '—'} · ${w.duvidas} dúv · ${w.erros} err${w.reasons.length ? ` [${w.reasons.join('; ')}]` : ''}`
          )
          .join('\n')
      : '- Nenhum ponto fraco crítico registrado ainda (foco em avançar no Ciclo 1).';

  const currentWeekLines =
    p.currentWeekBlocks.length > 0
      ? p.currentWeekBlocks
          .map((b) => `- ${b.sigla} — ${b.filtro}${p.profile.structureMode === 'enxuto' ? '' : ` (Bloco ${b.bloco})`}`)
          .join('\n')
      : '- Sem blocos sugeridos pendentes nesta semana.';

  const lines = [
    `Atue como mentor sênior especialista em concursos públicos para o concurso **${p.profile.exam}**.`,
    `Monte um cronograma semanal prático e realista para **${p.profile.studentName}**, considerando os dados reais abaixo:`,
    '',
    '### 1. Configuração da Meta & Rotina',
    `- Concurso / Perfil: ${p.profile.exam} (${p.profile.id})`,
    `- Estrutura atual: ${structLabel}`,
    `- Tempo médio por bloco: ${p.profile.blockMinutes} min`,
    `- Meta de questões: ${(() => {
      const qg = cfg?.questionGoal;
      if (!qg) return 'Flexível/editável pelo aluno (permite 0 em leitura/revisão pura)';
      if (qg.baseMode === 'none' || (qg.dayVariationMode !== 'fixed' && Number(qg.baseValue) === 0)) {
        return 'Leitura/revisão pura (0 questões obrigatórias; sobrescrita por disciplina permitida)';
      }
      const base = qg.baseMode === 'weekly' ? `${qg.baseValue} q/semana` : `${qg.baseValue} q/dia`;
      const prog = qg.progressionMode === 'monthly_pct' ? ` · rampa ${qg.monthlyRampPct}%/mês` : qg.progressionMode === 'phases' ? ' · progressão por faixas de semanas' : '';
      const cap = Number(qg.finalStretchCap) > 0 ? ` · teto ${qg.finalStretchCap}/dia` : '';
      return `Meta variável (${base}${prog}${cap}; respeitar dias com 0 para leitura/revisão pura)`;
    })()}`,
    `- Disponibilidade: ${p.goal.daysPerWeek} dias/semana × ${fmtDec(p.goal.hoursPerDay)} h/dia = ${fmtDec(p.goal.hoursPerWeekBudget)} h/semana`,
    `- Horizonte da meta: ${p.goal.targetWeeks} semanas (semana atual: ${p.goal.currentWeek}; fim previsto: ${p.goal.endDateBR || '—'}; restam ~${fmtDec(p.goal.remainingWeeks)} sem.)`,
    `- Capacidade vs. Demanda: ${fmtDec(p.goal.hoursNeeded, 0)}h estimadas para ${fmtDec(p.goal.hoursAvailable, 0)}h disponíveis${p.goal.utilizationPct !== null ? ` (${p.goal.utilizationPct}% da capacidade; sugestão: ${p.goal.suggestedWeeks} sem.)` : ''}`,
    '',
    '### 2. Desempenho & Progresso Atual',
    `- Cobertura do edital: ${p.progress.topicosEstudados}/${p.progress.totalTopicos} tópicos (${fmtDec(p.progress.pctEdital)}%) · ${p.progress.remainingBlocks} blocos restantes no C1`,
    `- Questões resolvidas: ${p.progress.totalQuestoes} · Aproveitamento geral: ${p.progress.aproveitamentoGeral !== null ? `${fmtDec(p.progress.aproveitamentoGeral)}%` : '—'} · Taxa de segurança: ${p.progress.taxaConfianca !== null ? `${fmtDec(p.progress.taxaConfianca)}%` : '—'}`,
    `- Horas registradas (Log de Horas): ${fmtDec(p.progress.hoursLoggedTotal)}h no total · ${fmtDec(p.progress.hoursLoggedWeek)}h nesta semana`,
    `- Conferência de PDFs das aulas: ${p.pdfProgress.linkedCount} vinculados · ${p.pdfProgress.pdfDoneCount} PDFs concluídos · ${p.pdfProgress.fullyDoneCount} ciclos completos (PDF + resumo + questões)`,
    '',
    '### 3. Situação por Matéria',
    subjectsLines,
    '',
    '### 4. Pontos Fracos & Fila de Revisão Prioritária',
    weakLines,
    '',
    `### 5. Próximos Blocos Previstos (${p.currentWeekLabel})`,
    currentWeekLines,
    '',
    '### 6. Objetivo Prioritário deste Ajuste',
    `- Foco escolhido: ${focusObj.label}`,
    ...(p.extraNotes ? [`- Observação adicional do estudante/mentor: ${p.extraNotes}`] : []),
    '',
    '### O que preciso que você entregue:',
    `1. Uma grade semanal (${p.goal.daysPerWeek} dias, respeitando o teto de ${fmtDec(p.goal.hoursPerDay)}h/dia) intercalando matérias de alta prioridade, revisão dos pontos fracos e avanço em tópicos novos.`,
    '2. Recomendações objetivas se a carga estiver acima da capacidade (ex.: ajustar para modo Enxuto, redistribuir minutos/bloco ou revisar prazo).',
    '3. Checklist prático de execução diária (PDF/teoria → resumo/grifos → bateria de questões).'
  ];

  return lines.join('\n');
}

export async function requestAiScheduleSuggestion(endpointUrl, payload, prompt) {
  const target = String(endpointUrl || '/api/ai-schedule').trim() || '/api/ai-schedule';
  const isLocalApi = target.startsWith('/');
  const fetchUrl = isLocalApi ? target : '/api/ai-schedule';
  const body = isLocalApi
    ? { payload, prompt }
    : { payload, prompt, customEndpoint: target };

  const res = await fetch(fetchUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body)
  });

  const data = await res.json().catch(() => null);
  if (!res.ok || !data || data.ok === false) {
    throw new Error(data?.error || `Falha ao consultar endpoint de sugestão (HTTP ${res.status})`);
  }
  return data;
}
