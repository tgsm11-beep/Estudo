/**
 * Endpoint opcional de sugestão de cronograma ("IA Cronograma").
 * - Se `customEndpoint` (HTTPS público) ou `process.env.AI_SCHEDULE_ENDPOINT` estiver configurado,
 *   encaminha o resumo estruturado + prompt para esse serviço externo.
 * - Caso contrário, gera uma recomendação estruturada e imediata baseada nos dados reais do perfil
 *   (matérias pendentes, pontos fracos, teto diário de horas e prazo).
 */

const DAY_NAMES = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo'];

function isSafeExternalHttpsUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      /^169\.254\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function buildDeterministicScheduleSuggestion(payload = {}) {
  const profile = payload.profile || {};
  const goal = payload.goal || {};
  const progress = payload.progress || {};
  const subjects = Array.isArray(payload.subjects) ? payload.subjects : [];
  const weakTopics = Array.isArray(payload.weakTopics) ? payload.weakTopics : [];
  const currentWeekBlocks = Array.isArray(payload.currentWeekBlocks) ? payload.currentWeekBlocks : [];
  const focus = payload.focus || 'balanced';

  const daysPerWeek = Math.max(1, Math.min(7, Math.round(Number(goal.daysPerWeek) || 6)));
  const hoursPerDay = Math.max(0.5, Number(goal.hoursPerDay) || 2);
  const blockMinutes = Math.max(25, Math.round(Number(profile.blockMinutes) || 60));
  const dailyMinutes = Math.round(hoursPerDay * 60);
  const blocksPerDay = Math.max(1, Math.min(4, Math.floor(dailyMinutes / blockMinutes) || 1));

  // Recomendações objetivas de capacidade
  const adjustments = [];
  const util = Number(goal.utilizationPct);
  if (Number.isFinite(util) && util > 100) {
    if (profile.structureMode !== 'enxuto') {
      adjustments.push(
        `A carga atual ocupa ${util}% da sua capacidade: alternar para o modo Enxuto (1 bloco por tópico) reduz o volume inicial e ajuda a fechar o edital sem atrasos.`
      );
    }
    if (goal.suggestedWeeks && goal.suggestedWeeks > goal.targetWeeks) {
      adjustments.push(
        `Considere estender o horizonte de ${goal.targetWeeks} para ${goal.suggestedWeeks} semanas ou elevar a carga diária acima de ${String(hoursPerDay).replace('.', ',')}h/dia.`
      );
    }
    if (blockMinutes > 60) {
      adjustments.push(
        `Reduzir o tempo médio por bloco de ${blockMinutes} min para ${Math.max(45, blockMinutes - 15)} min melhora a cadência semanal.`
      );
    }
  } else {
    adjustments.push(
      `Sua capacidade semanal (${String(goal.hoursPerWeekBudget || (daysPerWeek * hoursPerDay)).replace('.', ',')}h/sem) comporta o ritmo atual com margem para revisões.`
    );
  }

  if (weakTopics.length > 0) {
    const topWeak = weakTopics
      .slice(0, 3)
      .map((w) => `${w.sigla} (${w.filtro})`)
      .join(', ');
    adjustments.push(`Reserve 25–30% da semana para revisar prioridades críticas: ${topWeak}.`);
  }

  // Prioriza matérias com mais blocos pendentes e menor cobertura
  const pendingSubjects = [...subjects]
    .filter((s) => Number(s.remainingBlocks || 0) > 0)
    .sort((a, b) => (b.remainingBlocks || 0) - (a.remainingBlocks || 0) || (a.pctDone || 0) - (b.pctDone || 0));

  const reviewRatio = focus === 'weak_spots' ? 0.5 : focus === 'enxuto_routine' ? 0.25 : 0.3;
  const weeklyPlan = [];
  let newCursor = 0;
  let weakCursor = 0;

  for (let d = 0; d < daysPerWeek; d++) {
    const slots = [];
    for (let s = 0; s < blocksPerDay; s++) {
      const shouldReview =
        weakTopics.length > 0 &&
        ((focus === 'weak_spots' && s === 0) || (s === blocksPerDay - 1 && (d + s) % Math.max(2, Math.round(1 / reviewRatio)) === 0));

      if (shouldReview) {
        const w = weakTopics[weakCursor % weakTopics.length];
        weakCursor++;
        slots.push({
          type: 'Revisão + Questões',
          sigla: w.sigla,
          topic: w.filtro,
          minutes: blockMinutes,
          note: w.aproveitamento !== null ? `Último acerto: ${String(w.aproveitamento).replace('.', ',')}%` : 'Revisão dirigida'
        });
      } else if (currentWeekBlocks.length > 0 && newCursor < currentWeekBlocks.length) {
        const b = currentWeekBlocks[newCursor];
        newCursor++;
        slots.push({
          type: focus === 'enxuto_routine' ? 'PDF Enxuto + Questões' : 'Teoria/PDF + C1',
          sigla: b.sigla,
          topic: b.filtro,
          minutes: blockMinutes,
          note: profile.structureMode === 'enxuto' ? 'Bloco único' : `Bloco ${b.bloco || 'A'}`
        });
      } else if (pendingSubjects.length > 0) {
        const subj = pendingSubjects[newCursor % pendingSubjects.length];
        newCursor++;
        slots.push({
          type: 'Avanço de Edital',
          sigla: subj.sigla,
          topic: `${subj.materia} (${subj.remainingBlocks} pendentes)`,
          minutes: blockMinutes,
          note: `Cobertura atual: ${String(subj.pctDone || 0).replace('.', ',')}%`
        });
      } else {
        slots.push({
          type: 'Simulado / Revisão Geral',
          sigla: 'REV',
          topic: 'Bateria mista + caderno de erros',
          minutes: blockMinutes,
          note: 'Manutenção de alto desempenho'
        });
      }
    }

    weeklyPlan.push({
      day: DAY_NAMES[d],
      totalMinutes: slots.reduce((acc, item) => acc + item.minutes, 0),
      slots
    });
  }

  const summary = `Sugestão gerada para ${profile.exam || 'o perfil ativo'} (${profile.studentName || 'Estudante'}): ${daysPerWeek} dias/sem · ${blocksPerDay} bloco(s) de ${blockMinutes} min/dia (${progress.pctEdital ?? 0}% do edital coberto).`;

  const markdownLines = [
    `## Sugestão de Cronograma — ${profile.exam || 'Concurso'}`,
    summary,
    '',
    '### Ajustes recomendados',
    ...adjustments.map((a) => `- ${a}`),
    '',
    '### Grade sugerida para a semana',
    ...weeklyPlan.map(
      (day) =>
        `- **${day.day}** (${Math.round(day.totalMinutes / 60 * 10) / 10}h): ` +
        day.slots.map((sl) => `[${sl.sigla}] ${sl.topic} (${sl.type} · ${sl.minutes}m)`).join(' | ')
    )
  ];

  return {
    ok: true,
    source: 'builtin_planner',
    summary,
    adjustments,
    weeklyPlan,
    markdown: markdownLines.join('\n')
  };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');

  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method not allowed' });
    return;
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const payload = body.payload || {};
    const prompt = typeof body.prompt === 'string' ? body.prompt : '';
    const customEndpoint = typeof body.customEndpoint === 'string' ? body.customEndpoint.trim() : '';
    const envEndpoint = String(process.env.AI_SCHEDULE_ENDPOINT || '').trim();

    if (customEndpoint && !isSafeExternalHttpsUrl(customEndpoint)) {
      res.status(400).json({
        ok: false,
        error: 'URL de endpoint personalizada inválida. Use um endereço público HTTPS.'
      });
      return;
    }

    const forwardUrl = customEndpoint || (isSafeExternalHttpsUrl(envEndpoint) ? envEndpoint : '');

    if (forwardUrl) {
      const headers = {
        'Content-Type': 'application/json',
        Accept: 'application/json'
      };
      if (!customEndpoint && process.env.AI_SCHEDULE_API_KEY) {
        headers.Authorization = `Bearer ${process.env.AI_SCHEDULE_API_KEY}`;
      }

      const upstream = await fetch(forwardUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({ payload, prompt })
      });
      const text = await upstream.text();
      let parsed = null;
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = { ok: upstream.ok, markdown: text.slice(0, 6000) };
      }

      if (!upstream.ok) {
        res.status(502).json({
          ok: false,
          error: parsed?.error || `Endpoint externo retornou HTTP ${upstream.status}`
        });
        return;
      }

      res.status(200).json({
        ok: true,
        source: 'external_endpoint',
        ...parsed
      });
      return;
    }

    const suggestion = buildDeterministicScheduleSuggestion(payload);
    res.status(200).json(suggestion);
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Erro interno ao gerar sugestão de cronograma.'
    });
  }
}
