/**
 * Motor do Cronômetro Pomodoro integrado ao Log de Horas.
 * Usa timestamps reais (Date.now()) para manter precisão mesmo se o celular/tablet
 * bloquear a tela, trocar de aba ou recarregar a página.
 */

export const POMODORO_PRESETS = {
  '25-5': { id: '25-5', label: '25/5', focusMin: 25, breakMin: 5 },
  '50-10': { id: '50-10', label: '50/10', focusMin: 50, breakMin: 10 },
  '60-0': { id: '60-0', label: '60/0', focusMin: 60, breakMin: 0 },
  custom: { id: 'custom', label: 'Personalizado', focusMin: 30, breakMin: 5 }
};

export const POMODORO_STORAGE_PREFIX = 'estudo_pomodoro_';

function clampInt(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

export function getPresetDurations(state) {
  const presetId = POMODORO_PRESETS[state?.presetId] ? state.presetId : '25-5';
  if (presetId === 'custom') {
    return {
      presetId: 'custom',
      label: `${clampInt(state?.customFocusMin, 1, 240, 30)}/${clampInt(state?.customBreakMin, 0, 60, 5)}`,
      focusMin: clampInt(state?.customFocusMin, 1, 240, 30),
      breakMin: clampInt(state?.customBreakMin, 0, 60, 5)
    };
  }
  const p = POMODORO_PRESETS[presetId];
  return {
    presetId: p.id,
    label: p.label,
    focusMin: p.focusMin,
    breakMin: p.breakMin
  };
}

export function createDefaultPomodoroState(overrides = {}) {
  const presetId = POMODORO_PRESETS[overrides.presetId] ? overrides.presetId : '25-5';
  const customFocusMin = clampInt(overrides.customFocusMin, 1, 240, 30);
  const customBreakMin = clampInt(overrides.customBreakMin, 0, 60, 5);
  const { focusMin } = getPresetDurations({ presetId, customFocusMin, customBreakMin });
  const durationMs = focusMin * 60000;

  return {
    presetId,
    customFocusMin,
    customBreakMin,
    phase: 'focus', // 'focus' | 'break'
    status: 'idle', // 'idle' | 'running' | 'paused'
    phaseDurationMs: durationMs,
    remainingMs: durationMs,
    targetEndAt: null,
    focusAccumulatedMs: 0,
    focusSegmentStartedAt: null,
    unsavedFocusMs: 0,
    completedFocusCount: 0,
    materia: '',
    customMateria: '',
    conteudo: '',
    tipo: 'Teoria/PDF',
    autoSave: true,
    soundEnabled: true,
    updatedAt: null,
    ...overrides
  };
}

export function normalizePomodoroState(raw) {
  const base = createDefaultPomodoroState();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;

  const presetId = POMODORO_PRESETS[raw.presetId] ? raw.presetId : base.presetId;
  const customFocusMin = clampInt(raw.customFocusMin, 1, 240, base.customFocusMin);
  const customBreakMin = clampInt(raw.customBreakMin, 0, 60, base.customBreakMin);
  const phase = raw.phase === 'break' ? 'break' : 'focus';
  const status = raw.status === 'running' || raw.status === 'paused' ? raw.status : 'idle';
  const { focusMin, breakMin } = getPresetDurations({ presetId, customFocusMin, customBreakMin });
  const fallbackDur = Math.max(1, phase === 'focus' ? focusMin : Math.max(1, breakMin)) * 60000;

  const phaseDurationMs =
    Number.isFinite(Number(raw.phaseDurationMs)) && Number(raw.phaseDurationMs) > 0
      ? Number(raw.phaseDurationMs)
      : fallbackDur;
  const remainingMs =
    Number.isFinite(Number(raw.remainingMs)) && Number(raw.remainingMs) >= 0
      ? Math.min(phaseDurationMs, Number(raw.remainingMs))
      : phaseDurationMs;

  return {
    presetId,
    customFocusMin,
    customBreakMin,
    phase,
    status,
    phaseDurationMs,
    remainingMs,
    targetEndAt:
      status === 'running' && Number.isFinite(Number(raw.targetEndAt))
        ? Number(raw.targetEndAt)
        : null,
    focusAccumulatedMs:
      Number.isFinite(Number(raw.focusAccumulatedMs)) && Number(raw.focusAccumulatedMs) >= 0
        ? Number(raw.focusAccumulatedMs)
        : 0,
    focusSegmentStartedAt:
      status === 'running' && phase === 'focus' && Number.isFinite(Number(raw.focusSegmentStartedAt))
        ? Number(raw.focusSegmentStartedAt)
        : null,
    unsavedFocusMs:
      Number.isFinite(Number(raw.unsavedFocusMs)) && Number(raw.unsavedFocusMs) >= 0
        ? Number(raw.unsavedFocusMs)
        : 0,
    completedFocusCount: clampInt(raw.completedFocusCount, 0, 9999, 0),
    materia: String(raw.materia || '').trim(),
    customMateria: String(raw.customMateria || '').trim(),
    conteudo: String(raw.conteudo || '').trim(),
    tipo: String(raw.tipo || 'Teoria/PDF').trim() || 'Teoria/PDF',
    autoSave: raw.autoSave !== false,
    soundEnabled: raw.soundEnabled !== false,
    updatedAt: raw.updatedAt || null
  };
}

export function loadPomodoroState(profileId = 'trt-rs') {
  try {
    const raw = localStorage.getItem(`${POMODORO_STORAGE_PREFIX}${profileId}`);
    if (!raw) return createDefaultPomodoroState();
    return normalizePomodoroState(JSON.parse(raw));
  } catch {
    return createDefaultPomodoroState();
  }
}

export function savePomodoroState(state, profileId = 'trt-rs') {
  const normalized = normalizePomodoroState({
    ...state,
    updatedAt: new Date().toISOString()
  });
  try {
    localStorage.setItem(`${POMODORO_STORAGE_PREFIX}${profileId}`, JSON.stringify(normalized));
  } catch {
    // ignore storage quota errors
  }
  return normalized;
}

export function formatTimerMMSS(ms) {
  const totalSec = Math.max(0, Math.ceil(Number(ms || 0) / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Calcula estado derivado em tempo real usando `now = Date.now()`.
 * O tempo de foco estudado é limitado ao fim da fase (`targetEndAt`) para que
 * bloqueios de tela longos nunca registrem horas fantasmas além da sessão.
 */
export function computePomodoroSnapshot(state, now = Date.now()) {
  const s = normalizePomodoroState(state);
  const durations = getPresetDurations(s);

  let remainingMs = s.remainingMs;
  if (s.status === 'running' && Number.isFinite(s.targetEndAt)) {
    remainingMs = Math.max(0, s.targetEndAt - now);
  }

  let studiedFocusMs = s.focusAccumulatedMs;
  if (s.phase === 'focus' && s.status === 'running' && Number.isFinite(s.focusSegmentStartedAt)) {
    const effectiveEnd = Number.isFinite(s.targetEndAt) ? Math.min(now, s.targetEndAt) : now;
    studiedFocusMs += Math.max(0, effectiveEnd - s.focusSegmentStartedAt);
  }

  // Cap ao limite da fase atual de foco
  if (s.phase === 'focus' && s.phaseDurationMs > 0) {
    studiedFocusMs = Math.min(studiedFocusMs, s.phaseDurationMs);
  }

  const elapsedMs = Math.max(0, s.phaseDurationMs - remainingMs);
  const progressPct = s.phaseDurationMs > 0 ? Math.min(100, (elapsedMs / s.phaseDurationMs) * 100) : 0;
  const isFinished = s.status === 'running' && remainingMs <= 0;
  const studiedMinutes = studiedFocusMs >= 15000 ? Math.max(1, Math.round(studiedFocusMs / 60000)) : 0;
  const unsavedMinutes = s.unsavedFocusMs >= 15000 ? Math.max(1, Math.round(s.unsavedFocusMs / 60000)) : 0;

  return {
    phase: s.phase,
    status: s.status,
    durations,
    phaseDurationMs: s.phaseDurationMs,
    remainingMs,
    elapsedMs,
    progressPct,
    formatted: formatTimerMMSS(remainingMs),
    studiedFocusMs,
    studiedMinutes,
    unsavedFocusMs: s.unsavedFocusMs,
    unsavedMinutes,
    isFinished
  };
}

export function selectPomodoroPreset(state, presetId, customFocusMin, customBreakMin) {
  const s = normalizePomodoroState(state);
  const nextPreset = POMODORO_PRESETS[presetId] ? presetId : s.presetId;
  const nextCustomFocus =
    customFocusMin !== undefined ? clampInt(customFocusMin, 1, 240, s.customFocusMin) : s.customFocusMin;
  const nextCustomBreak =
    customBreakMin !== undefined ? clampInt(customBreakMin, 0, 60, s.customBreakMin) : s.customBreakMin;

  const { focusMin, breakMin } = getPresetDurations({
    presetId: nextPreset,
    customFocusMin: nextCustomFocus,
    customBreakMin: nextCustomBreak
  });

  const next = {
    ...s,
    presetId: nextPreset,
    customFocusMin: nextCustomFocus,
    customBreakMin: nextCustomBreak
  };

  // Se estiver parado em idle (sem tempo acumulado), atualiza imediatamente o visor
  if (s.status === 'idle') {
    const phase = s.phase === 'break' && breakMin > 0 ? 'break' : 'focus';
    const durMs = (phase === 'focus' ? focusMin : breakMin) * 60000;
    next.phase = phase;
    next.phaseDurationMs = durMs;
    next.remainingMs = durMs;
  }

  return next;
}

export function startPomodoro(state, now = Date.now()) {
  const s = normalizePomodoroState(state);
  if (s.status === 'running') return s;

  const { focusMin, breakMin } = getPresetDurations(s);
  let phase = s.phase;
  if (phase === 'break' && breakMin <= 0) {
    phase = 'focus';
  }

  const phaseDurationMs =
    s.status === 'paused' && s.phaseDurationMs > 0
      ? s.phaseDurationMs
      : (phase === 'focus' ? focusMin : breakMin) * 60000;
  const remainingMs =
    s.status === 'paused' && s.remainingMs > 0 ? s.remainingMs : phaseDurationMs;

  return {
    ...s,
    phase,
    status: 'running',
    phaseDurationMs,
    remainingMs,
    targetEndAt: now + remainingMs,
    focusSegmentStartedAt: phase === 'focus' ? now : null,
    unsavedFocusMs: phase === 'focus' ? 0 : s.unsavedFocusMs
  };
}

export function pausePomodoro(state, now = Date.now()) {
  const s = normalizePomodoroState(state);
  if (s.status !== 'running') return s;

  const snap = computePomodoroSnapshot(s, now);
  return {
    ...s,
    status: 'paused',
    remainingMs: snap.remainingMs,
    targetEndAt: null,
    focusAccumulatedMs: snap.studiedFocusMs,
    focusSegmentStartedAt: null
  };
}

export function resumePomodoro(state, now = Date.now()) {
  const s = normalizePomodoroState(state);
  if (s.status !== 'paused') return s;
  return startPomodoro(s, now);
}

export function resetPomodoro(state, { toPhase = 'focus', keepUnsaved = false } = {}) {
  const s = normalizePomodoroState(state);
  const { focusMin, breakMin } = getPresetDurations(s);
  const phase = toPhase === 'break' && breakMin > 0 ? 'break' : 'focus';
  const durationMs = (phase === 'focus' ? focusMin : breakMin) * 60000;

  return {
    ...s,
    phase,
    status: 'idle',
    phaseDurationMs: durationMs,
    remainingMs: durationMs,
    targetEndAt: null,
    focusAccumulatedMs: 0,
    focusSegmentStartedAt: null,
    unsavedFocusMs: keepUnsaved ? s.unsavedFocusMs : 0
  };
}

/**
 * Conclui a fase atual (automática ao zerar ou manual via "Concluir e salvar tempo").
 * Retorna o próximo estado e os minutos efetivamente focados para registro em `logHours`.
 */
export function completePomodoroPhase(state, now = Date.now(), { manual = false } = {}) {
  const s = normalizePomodoroState(state);
  const snap = computePomodoroSnapshot(s, now);
  const { focusMin, breakMin } = snap.durations;

  if (s.phase === 'focus') {
    const studiedFocusMs = snap.studiedFocusMs;
    const minutesToSave =
      studiedFocusMs >= 15000
        ? Math.max(1, Math.round(studiedFocusMs / 60000))
        : !manual
          ? focusMin
          : 0;

    const shouldAutoSave = minutesToSave > 0 && (manual || s.autoSave);
    const nextPhase = !manual && breakMin > 0 ? 'break' : 'focus';
    const nextDurationMs = (nextPhase === 'break' ? breakMin : focusMin) * 60000;

    const nextState = {
      ...s,
      phase: nextPhase,
      status: 'idle',
      phaseDurationMs: nextDurationMs,
      remainingMs: nextDurationMs,
      targetEndAt: null,
      focusAccumulatedMs: 0,
      focusSegmentStartedAt: null,
      completedFocusCount: s.completedFocusCount + (minutesToSave > 0 ? 1 : 0),
      unsavedFocusMs: minutesToSave > 0 && !shouldAutoSave ? studiedFocusMs : 0
    };

    return {
      nextState,
      finishedPhase: 'focus',
      studiedFocusMs,
      minutesToSave,
      shouldAutoSave
    };
  }

  // Fase de pausa concluída -> volta para foco pronto para iniciar
  const focusDurMs = focusMin * 60000;
  return {
    nextState: {
      ...s,
      phase: 'focus',
      status: 'idle',
      phaseDurationMs: focusDurMs,
      remainingMs: focusDurMs,
      targetEndAt: null,
      focusAccumulatedMs: 0,
      focusSegmentStartedAt: null
    },
    finishedPhase: 'break',
    studiedFocusMs: 0,
    minutesToSave: 0,
    shouldAutoSave: false
  };
}

/**
 * Monta o lançamento compatível com `actions.saveHoursEntry` / POST `logHours`.
 */
export function buildHoursEntryFromPomodoro(state, minutes, nowDate = new Date()) {
  const s = normalizePomodoroState(state);
  const mins = Math.max(1, Math.min(1440, Math.round(Number(minutes) || 0)));
  const durations = getPresetDurations(s);

  const materia =
    s.materia === '__custom__'
      ? s.customMateria || 'Geral / Revisão Integrada'
      : s.materia || 'Geral / Revisão Integrada';
  const conteudo = s.conteudo || `Sessão Pomodoro (${durations.label})`;
  const tipo = s.tipo || 'Teoria/PDF';

  const yyyy = nowDate.getFullYear();
  const mm = String(nowDate.getMonth() + 1).padStart(2, '0');
  const dd = String(nowDate.getDate()).padStart(2, '0');

  return {
    date: `${yyyy}-${mm}-${dd}`,
    materia,
    conteudo,
    tipo,
    minutos: mins,
    horas: Math.round((mins / 60) * 100) / 100,
    observacao: `Cronômetro Pomodoro (${durations.label})`
  };
}

/**
 * Emite um aviso sonoro discreto via Web Audio API (sem arquivos externos).
 */
export function playPomodoroChime(phase = 'focus') {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = phase === 'focus' ? [523.25, 659.25, 783.99] : [440, 523.25];
    const start = ctx.currentTime + 0.02;

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start + idx * 0.16);
      gain.gain.setValueAtTime(0.0001, start + idx * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.11, start + idx * 0.16 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + idx * 0.16 + 0.34);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start + idx * 0.16);
      osc.stop(start + idx * 0.16 + 0.36);
    });

    setTimeout(() => {
      try {
        ctx.close();
      } catch {
        // ignore
      }
    }, 1200);
  } catch {
    // Web Audio pode estar bloqueado até interação do usuário
  }
}
