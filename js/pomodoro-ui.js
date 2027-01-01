import {
  buildHoursEntryFromPomodoro,
  completePomodoroPhase,
  computePomodoroSnapshot,
  loadPomodoroState,
  pausePomodoro,
  playPomodoroChime,
  resetPomodoro,
  resumePomodoro,
  savePomodoroState,
  selectPomodoroPreset,
  startPomodoro
} from './pomodoro.js';
import { closeExclusiveModal, openExclusiveModal } from './overlay-manager.js';

const RING_CIRCUMFERENCE = 2 * Math.PI * 80; // r=80 -> ~502.65

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function setupPomodoroUI(getState, actions) {
  const profileId = window.ESTUDO_CONFIG?.id || 'trt-rs';
  const baseTitle = document.title;

  const modalEl = document.getElementById('modal-pomodoro');
  const stageEl = document.getElementById('pomo-timer-stage');
  const ringEl = document.getElementById('pomo-ring-progress');
  const timeDisplayEl = document.getElementById('pomo-time-display');
  const statusSubEl = document.getElementById('pomo-status-sub');
  const phaseBadgeEl = document.getElementById('pomo-phase-badge');
  const studiedLabelEl = document.getElementById('pomo-studied-label');

  const unsavedBannerEl = document.getElementById('pomo-unsaved-banner');
  const unsavedTextEl = document.getElementById('pomo-unsaved-text');
  const btnSaveUnsaved = document.getElementById('btn-pomo-save-unsaved');
  const btnDiscardUnsaved = document.getElementById('btn-pomo-discard-unsaved');

  const presetBtns = document.querySelectorAll('[data-pomo-preset]');
  const customGridEl = document.getElementById('pomo-custom-grid');
  const inpCustomFocus = document.getElementById('pomo-custom-focus');
  const inpCustomBreak = document.getElementById('pomo-custom-break');

  const btnStart = document.getElementById('btn-pomo-start');
  const btnPause = document.getElementById('btn-pomo-pause');
  const btnResume = document.getElementById('btn-pomo-resume');
  const btnReset = document.getElementById('btn-pomo-reset');
  const btnFinish = document.getElementById('btn-pomo-finish');

  const selMateria = document.getElementById('pomo-materia');
  const wrapCustomMateria = document.getElementById('pomo-materia-custom-wrap');
  const inpCustomMateria = document.getElementById('pomo-materia-custom');
  const selTipo = document.getElementById('pomo-tipo');
  const inpConteudo = document.getElementById('pomo-conteudo');
  const chkAutoSave = document.getElementById('pomo-auto-save');
  const chkSound = document.getElementById('pomo-sound-enabled');

  const headerBtn = document.getElementById('btn-pomodoro');
  const headerDot = document.getElementById('header-pomo-dot');
  const headerLabel = document.getElementById('header-pomo-label');

  const miniBar = document.getElementById('pomodoro-mini-bar');
  const miniOpen = document.getElementById('pomo-mini-open');
  const miniTime = document.getElementById('pomo-mini-time');
  const miniPhase = document.getElementById('pomo-mini-phase');
  const miniSubject = document.getElementById('pomo-mini-subject');
  const btnMiniToggle = document.getElementById('btn-pomo-mini-toggle');
  const btnMiniFinish = document.getElementById('btn-pomo-mini-finish');

  let pomoState = loadPomodoroState(profileId);
  let tickTimerId = null;
  let completingLock = false;
  let savingLock = false;

  function persist(nextState) {
    pomoState = savePomodoroState(nextState, profileId);
  }

  function isModalOpen() {
    return Boolean(modalEl && !modalEl.classList.contains('hidden'));
  }

  function resolveDisplaySubject() {
    if (pomoState.materia === '__custom__') {
      return pomoState.customMateria || 'Outra matéria';
    }
    return pomoState.materia || 'Geral / Revisão Integrada';
  }

  function populateDropdowns() {
    const state = getState();
    const types = window.ESTUDO_CONFIG?.hoursLogTypes || [
      'Teoria/PDF',
      'Questões',
      'Revisão',
      'Jurisprudência',
      'Peças',
      'Prova Oral',
      'Simulado'
    ];

    if (selTipo) {
      selTipo.innerHTML = types
        .map((t) => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`)
        .join('');
      selTipo.value = types.includes(pomoState.tipo) ? pomoState.tipo : types[0];
    }

    const subjects = state?.analytics?.subjectsSummary || [];
    if (selMateria) {
      const opts = subjects.map((s) => {
        const label = s.materia && s.materia !== s.sigla ? `${s.sigla} — ${s.materia}` : s.sigla;
        const val = s.materia || s.sigla;
        return `<option value="${escapeHtml(val)}">${escapeHtml(label)}</option>`;
      });
      opts.push('<option value="Geral / Revisão Integrada">Geral / Revisão Integrada</option>');
      opts.push('<option value="__custom__">Outra matéria…</option>');
      selMateria.innerHTML = opts.join('');

      const knownValues = new Set([
        ...subjects.map((s) => s.materia || s.sigla),
        'Geral / Revisão Integrada',
        '__custom__'
      ]);
      if (pomoState.materia && knownValues.has(pomoState.materia)) {
        selMateria.value = pomoState.materia;
      } else if (subjects.length > 0 && !pomoState.materia) {
        selMateria.value = subjects[0].materia || subjects[0].sigla;
        persist({ ...pomoState, materia: selMateria.value });
      } else if (!pomoState.materia) {
        selMateria.value = 'Geral / Revisão Integrada';
      } else {
        selMateria.value = 'Geral / Revisão Integrada';
      }
    }

    const isCustomMat = selMateria?.value === '__custom__';
    wrapCustomMateria?.classList.toggle('hidden', !isCustomMat);
    if (inpCustomMateria && inpCustomMateria.value !== pomoState.customMateria) {
      inpCustomMateria.value = pomoState.customMateria || '';
    }
    if (inpConteudo && document.activeElement !== inpConteudo) {
      inpConteudo.value = pomoState.conteudo || '';
    }
    if (chkAutoSave) chkAutoSave.checked = pomoState.autoSave !== false;
    if (chkSound) chkSound.checked = pomoState.soundEnabled !== false;
    if (inpCustomFocus && document.activeElement !== inpCustomFocus) {
      inpCustomFocus.value = String(pomoState.customFocusMin);
    }
    if (inpCustomBreak && document.activeElement !== inpCustomBreak) {
      inpCustomBreak.value = String(pomoState.customBreakMin);
    }
  }

  async function saveFocusMinutes(sourceState, minutes) {
    if (savingLock || !minutes || minutes <= 0) return false;
    savingLock = true;
    try {
      const entry = buildHoursEntryFromPomodoro(sourceState, minutes, new Date());
      await actions.saveHoursEntry(entry);
      return true;
    } finally {
      savingLock = false;
    }
  }

  async function handleFinishPhase({ manual = false } = {}) {
    if (completingLock) return;
    completingLock = true;
    try {
      const prevState = { ...pomoState };
      const now = Date.now();
      const result = completePomodoroPhase(pomoState, now, { manual });

      if (manual && result.finishedPhase === 'focus' && result.minutesToSave <= 0) {
        actions.toast('Estude pelo menos 15 segundos antes de salvar o tempo no Log de Horas.', 'warning');
        return;
      }

      persist(result.nextState);
      stopTickLoop();
      syncUI();

      if (prevState.soundEnabled) {
        playPomodoroChime(result.finishedPhase);
      }

      if (result.finishedPhase === 'focus') {
        if (result.shouldAutoSave) {
          await saveFocusMinutes(prevState, result.minutesToSave);
          if (!manual && result.nextState.phase === 'break') {
            actions.toast(
              `Foco concluído (${result.minutesToSave} min salvos)! Pausa de ${result.nextState.phaseDurationMs / 60000} min pronta.`,
              'success'
            );
          }
        } else if (result.minutesToSave > 0) {
          actions.toast(
            `Foco concluído (${result.minutesToSave} min)! Confirme no Pomodoro para gravar no Log de Horas.`,
            'info'
          );
        }
      } else {
        actions.toast('Pausa finalizada! Pronto para iniciar o próximo foco.', 'default');
      }
    } finally {
      completingLock = false;
      syncUI();
    }
  }

  function startTickLoop() {
    if (tickTimerId !== null) return;
    tickTimerId = window.setInterval(() => {
      reconcileNow();
    }, 250);
  }

  function stopTickLoop() {
    if (tickTimerId !== null) {
      window.clearInterval(tickTimerId);
      tickTimerId = null;
    }
  }

  function reconcileNow() {
    const snap = computePomodoroSnapshot(pomoState, Date.now());
    if (snap.isFinished) {
      handleFinishPhase({ manual: false });
      return;
    }
    if (pomoState.status === 'running') {
      startTickLoop();
    } else {
      stopTickLoop();
    }
    syncUI(snap);
  }

  function syncUI(existingSnap = null) {
    const snap = existingSnap || computePomodoroSnapshot(pomoState, Date.now());
    const isBreak = snap.phase === 'break';
    const isRunning = snap.status === 'running';
    const isPaused = snap.status === 'paused';
    const isIdle = snap.status === 'idle';

    // Modal stage & ring
    if (stageEl) {
      stageEl.classList.toggle('is-running', isRunning);
      stageEl.classList.toggle('is-paused', isPaused);
      stageEl.classList.toggle('is-break', isBreak);
    }

    if (ringEl) {
      const offset = RING_CIRCUMFERENCE * (1 - snap.progressPct / 100);
      ringEl.setAttribute('stroke-dasharray', RING_CIRCUMFERENCE.toFixed(2));
      ringEl.setAttribute('stroke-dashoffset', offset.toFixed(2));
    }

    if (timeDisplayEl) timeDisplayEl.textContent = snap.formatted;

    if (phaseBadgeEl) {
      phaseBadgeEl.textContent = isBreak
        ? `Pausa (${snap.durations.breakMin} min)`
        : `Foco (${snap.durations.focusMin} min)`;
      phaseBadgeEl.className = `badge ${isBreak ? 'badge-info' : isRunning ? 'badge-success' : 'badge-neutral'}`;
    }

    if (statusSubEl) {
      if (isRunning) statusSubEl.textContent = isBreak ? 'Descansando…' : 'Em foco agora';
      else if (isPaused) statusSubEl.textContent = 'Pausado';
      else statusSubEl.textContent = isBreak ? 'Pronto para pausa' : 'Pronto para iniciar';
    }

    if (studiedLabelEl) {
      const studiedText =
        snap.studiedMinutes > 0
          ? `${snap.studiedMinutes} min`
          : snap.studiedFocusMs >= 1000
            ? `${Math.floor(snap.studiedFocusMs / 1000)}s`
            : '0 min';
      studiedLabelEl.textContent = `Tempo focado: ${studiedText} · Ciclos: ${pomoState.completedFocusCount}`;
    }

    // Presets
    presetBtns.forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.pomoPreset === pomoState.presetId);
    });
    customGridEl?.classList.toggle('hidden', pomoState.presetId !== 'custom');

    // Control buttons
    btnStart?.classList.toggle('hidden', !isIdle);
    btnPause?.classList.toggle('hidden', !isRunning);
    btnResume?.classList.toggle('hidden', !isPaused);
    if (btnStart) {
      btnStart.textContent = isBreak ? 'Iniciar pausa' : 'Iniciar';
    }
    if (btnFinish) {
      if (isBreak) {
        btnFinish.textContent = 'Pular pausa';
        btnFinish.disabled = false;
      } else {
        btnFinish.textContent =
          snap.studiedMinutes > 0
            ? `Concluir e salvar (${snap.studiedMinutes} min)`
            : 'Concluir e salvar tempo';
        btnFinish.disabled = isIdle && snap.studiedFocusMs < 15000;
      }
    }

    // 1-click pending save banner (when auto-save is off)
    if (unsavedBannerEl && unsavedTextEl) {
      const hasUnsaved = snap.unsavedMinutes > 0;
      unsavedBannerEl.classList.toggle('hidden', !hasUnsaved);
      if (hasUnsaved) {
        unsavedTextEl.textContent = `Foco concluído (${snap.unsavedMinutes} min)! Clique para registrar na aba "Log de Horas".`;
        if (btnSaveUnsaved) {
          btnSaveUnsaved.textContent = `Salvar ${snap.unsavedMinutes} min agora`;
        }
      }
    }

    // Topbar button
    if (headerBtn && headerLabel && headerDot) {
      headerBtn.classList.toggle('is-running', isRunning);
      headerBtn.classList.toggle('is-paused', isPaused);
      headerBtn.classList.toggle('is-break', isBreak);
      headerDot.classList.toggle('hidden', isIdle);
      headerLabel.textContent = isIdle ? 'Pomodoro' : snap.formatted;
    }

    // Meta tab button live readout (when Meta tab is rendered)
    const metaBtn = document.getElementById('btn-open-pomodoro-meta');
    if (metaBtn) {
      metaBtn.textContent = isIdle ? '⏱ Pomodoro' : `⏱ ${snap.formatted}`;
    }

    // Floating mini-bar (only when active or pending save AND modal is closed)
    if (miniBar) {
      const shouldShowMini = (!isIdle || snap.unsavedMinutes > 0) && !isModalOpen();
      miniBar.classList.toggle('hidden', !shouldShowMini);
      miniBar.classList.toggle('is-running', isRunning);
      miniBar.classList.toggle('is-paused', isPaused);
      miniBar.classList.toggle('is-break', isBreak);

      if (miniTime) miniTime.textContent = snap.formatted;
      if (miniPhase) {
        miniPhase.textContent =
          snap.unsavedMinutes > 0
            ? `Concluído (${snap.unsavedMinutes} min)`
            : isBreak
              ? isPaused
                ? 'Pausa · Pausado'
                : 'Pausa'
              : isPaused
                ? 'Foco · Pausado'
                : 'Em foco';
      }
      if (miniSubject) {
        const sub = resolveDisplaySubject();
        miniSubject.textContent = pomoState.conteudo ? `${sub} · ${pomoState.conteudo}` : sub;
      }
      if (btnMiniToggle) {
        if (snap.unsavedMinutes > 0 && isIdle) {
          btnMiniToggle.textContent = 'Abrir';
        } else if (isRunning) {
          btnMiniToggle.textContent = 'Pausar';
        } else if (isPaused) {
          btnMiniToggle.textContent = 'Retomar';
        } else {
          btnMiniToggle.textContent = 'Iniciar';
        }
      }
      if (btnMiniFinish) {
        if (snap.unsavedMinutes > 0) {
          btnMiniFinish.textContent = `Salvar ${snap.unsavedMinutes}m`;
          btnMiniFinish.disabled = false;
        } else if (isBreak) {
          btnMiniFinish.textContent = 'Pular';
          btnMiniFinish.disabled = false;
        } else {
          btnMiniFinish.textContent = 'Salvar';
          btnMiniFinish.disabled = snap.studiedFocusMs < 15000;
        }
      }
    }

    // Document title
    if (isRunning) {
      document.title = `${snap.formatted} · ${isBreak ? 'Pausa' : 'Foco'} | ${baseTitle}`;
    } else if (document.title !== baseTitle) {
      document.title = baseTitle;
    }
  }

  function openModal() {
    populateDropdowns();
    openExclusiveModal(modalEl || 'modal-pomodoro');
    reconcileNow();
  }

  // Event bindings: Presets
  presetBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.pomoPreset;
      persist(
        selectPomodoroPreset(
          pomoState,
          id,
          inpCustomFocus ? Number(inpCustomFocus.value) : undefined,
          inpCustomBreak ? Number(inpCustomBreak.value) : undefined
        )
      );
      syncUI();
    });
  });

  [inpCustomFocus, inpCustomBreak].forEach((el) => {
    el?.addEventListener('change', () => {
      persist(
        selectPomodoroPreset(
          pomoState,
          'custom',
          Number(inpCustomFocus?.value || 30),
          Number(inpCustomBreak?.value || 5)
        )
      );
      syncUI();
    });
  });

  // Controls
  btnStart?.addEventListener('click', () => {
    persist(startPomodoro(pomoState, Date.now()));
    reconcileNow();
  });

  btnPause?.addEventListener('click', () => {
    persist(pausePomodoro(pomoState, Date.now()));
    reconcileNow();
  });

  btnResume?.addEventListener('click', () => {
    persist(resumePomodoro(pomoState, Date.now()));
    reconcileNow();
  });

  btnReset?.addEventListener('click', () => {
    persist(resetPomodoro(pomoState, { toPhase: 'focus' }));
    reconcileNow();
  });

  btnFinish?.addEventListener('click', () => {
    handleFinishPhase({ manual: true });
  });

  btnSaveUnsaved?.addEventListener('click', async () => {
    const snap = computePomodoroSnapshot(pomoState, Date.now());
    if (snap.unsavedMinutes <= 0) return;
    const prev = { ...pomoState };
    persist({ ...pomoState, unsavedFocusMs: 0 });
    syncUI();
    await saveFocusMinutes(prev, snap.unsavedMinutes);
  });

  btnDiscardUnsaved?.addEventListener('click', () => {
    persist({ ...pomoState, unsavedFocusMs: 0 });
    syncUI();
  });

  // Session metadata persistence
  selMateria?.addEventListener('change', () => {
    const isCustom = selMateria.value === '__custom__';
    wrapCustomMateria?.classList.toggle('hidden', !isCustom);
    persist({ ...pomoState, materia: selMateria.value });
    if (isCustom) inpCustomMateria?.focus();
    syncUI();
  });

  inpCustomMateria?.addEventListener('input', () => {
    persist({ ...pomoState, customMateria: inpCustomMateria.value.trim() });
    syncUI();
  });

  selTipo?.addEventListener('change', () => {
    persist({ ...pomoState, tipo: selTipo.value });
  });

  inpConteudo?.addEventListener('input', () => {
    persist({ ...pomoState, conteudo: inpConteudo.value.trim() });
    syncUI();
  });

  chkAutoSave?.addEventListener('change', () => {
    persist({ ...pomoState, autoSave: Boolean(chkAutoSave.checked) });
  });

  chkSound?.addEventListener('change', () => {
    persist({ ...pomoState, soundEnabled: Boolean(chkSound.checked) });
  });

  // Floating mini-bar events
  miniOpen?.addEventListener('click', openModal);
  miniOpen?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openModal();
    }
  });

  btnMiniToggle?.addEventListener('click', () => {
    const snap = computePomodoroSnapshot(pomoState, Date.now());
    if (snap.unsavedMinutes > 0 && pomoState.status === 'idle') {
      openModal();
    } else if (pomoState.status === 'running') {
      persist(pausePomodoro(pomoState, Date.now()));
      reconcileNow();
    } else if (pomoState.status === 'paused') {
      persist(resumePomodoro(pomoState, Date.now()));
      reconcileNow();
    } else {
      persist(startPomodoro(pomoState, Date.now()));
      reconcileNow();
    }
  });

  btnMiniFinish?.addEventListener('click', async () => {
    const snap = computePomodoroSnapshot(pomoState, Date.now());
    if (snap.unsavedMinutes > 0) {
      const prev = { ...pomoState };
      persist({ ...pomoState, unsavedFocusMs: 0 });
      syncUI();
      await saveFocusMinutes(prev, snap.unsavedMinutes);
      return;
    }
    handleFinishPhase({ manual: true });
  });

  // Sync visibility of mini-bar whenever modal closes (close button, backdrop click, or Escape)
  modalEl?.querySelectorAll('[data-close-modal="modal-pomodoro"]').forEach((btn) => {
    btn.addEventListener('click', () => setTimeout(() => syncUI(), 10));
  });
  modalEl?.addEventListener('click', (e) => {
    if (e.target === modalEl) setTimeout(() => syncUI(), 10);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') setTimeout(() => syncUI(), 10);
  });

  // Reconcile immediately when returning from locked screen or background tab
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      reconcileNow();
    }
  });
  window.addEventListener('focus', () => {
    reconcileNow();
  });

  // Initial sync & auto-resume if running across reload
  populateDropdowns();
  reconcileNow();

  return {
    openPomodoroModal: openModal,
    syncUI() {
      syncUI();
    },
    refreshSubjects() {
      populateDropdowns();
      syncUI();
    }
  };
}
