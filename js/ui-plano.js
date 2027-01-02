import { formatInt } from './charts.js';
import { isAuthorizedAdmin } from './firebase-auth.js';
import { formatMinutesHM, normalizeText } from './parser.js';
import { computePdfCheckProgress, findPdfCheckRecord } from './pdf-checklist.js';
import { resolveItemMeta } from './priority.js';
import {
  computeSessionQuestionTarget,
  describeQuestionGoalCriteria,
  loadQuestionGoalConfig
} from './question-goals.js';
import { WEEKDAY_DEFS } from './schedule-export.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function padWeek(n) {
  return String(n).padStart(2, '0');
}

function matchSessionToRegistroItem(activityText, rawItems = []) {
  const clean = String(activityText || '').trim();
  if (!clean || !Array.isArray(rawItems) || rawItems.length === 0) return null;

  const blkMatch = clean.match(/\(Bloco\s+([A-Z])\)/i);
  const desiredBloco = blkMatch ? blkMatch[1].toUpperCase() : '';
  const withoutBlk = clean.replace(/\s*\(Bloco\s+[A-Z]\)\s*/i, '').trim();

  const siglaMatch = withoutBlk.match(/^([A-Z0-9]{2,6})\s*[-—–:|]\s*(.+)$/i);
  const desiredSigla = siglaMatch ? siglaMatch[1].toUpperCase() : '';
  const topicPart = normalizeText(siglaMatch ? siglaMatch[2] : withoutBlk);

  const candidates = desiredSigla
    ? rawItems.filter((it) => String(it.sigla || '').toUpperCase() === desiredSigla)
    : rawItems;

  const byTopic = candidates.filter((it) => {
    const fNorm = normalizeText(it.filtro);
    return fNorm === topicPart || (topicPart.length >= 5 && (fNorm.includes(topicPart) || topicPart.includes(fNorm)));
  });

  if (byTopic.length > 0) {
    if (desiredBloco) {
      const exactBlk = byTopic.find((it) => it.bloco === desiredBloco);
      if (exactBlk) return exactBlk;
    }
    return byTopic[0];
  }

  if (desiredSigla && candidates.length > 0) {
    return candidates[0];
  }
  return null;
}

function computeWeeklyTotalsFromCustom(items = [], questionGoal = null, weekNum = 1) {
  let weeklySessions = 0;
  let weeklyMinutes = 0;
  let weeklyQuestions = 0;

  // Conta quantas sessões existem em cada dia para dividir a meta diária com precisão
  const countByDay = {};
  for (const it of items) {
    const days = Array.isArray(it.days) && it.days.length > 0 ? it.days : ['seg'];
    for (const dk of days) {
      countByDay[dk] = (countByDay[dk] || 0) + 1;
    }
  }

  for (const it of items) {
    const days = Array.isArray(it.days) && it.days.length > 0 ? it.days : ['seg'];
    weeklySessions += days.length;
    weeklyMinutes += (Number(it.minutes) || 0) * days.length;
    for (const dk of days) {
      weeklyQuestions += computeSessionQuestionTarget({
        questionGoal,
        weekNum,
        dayKey: dk,
        sessionsInDay: countByDay[dk] || 1,
        itemOverride: it
      });
    }
  }
  return {
    weeklySessions,
    weeklyMinutes,
    weeklyHours: Math.round((weeklyMinutes / 60) * 10) / 10,
    weeklyQuestions
  };
}

function renderStudentEditableScheduleSection(state, structureMode) {
  const items = Array.isArray(state.customScheduleItems) ? state.customScheduleItems : [];
  const editingId = state.editingScheduleItemId || null;
  const showForm = Boolean(state.showScheduleForm || editingId);
  const editingItem = editingId ? items.find((it) => it.id === editingId) || null : null;
  const isEnxuto = structureMode === 'enxuto';
  const defaultMinutes = Number(window.ESTUDO_CONFIG?.studyGoal?.blockMinutes) || 60;
  const isLockedCourse = Boolean(window.ESTUDO_CONFIG?.lockProfile && !isAuthorizedAdmin(state.firebaseUser, state.firebasePermission));
  const subjects = state.analytics?.subjectsSummary || [];
  const activeQGoal = state.questionGoal || loadQuestionGoalConfig(window.ESTUDO_CONFIG?.id);
  const qGoalCriteria = describeQuestionGoalCriteria(activeQGoal);
  const totals = computeWeeklyTotalsFromCustom(items, activeQGoal, 1);

  const syncStatus = state.customScheduleSyncStatus || 'idle';
  const syncBadgeHtml =
    syncStatus === 'saving'
      ? '<span class="badge badge-info" role="status" aria-live="polite">⟳ Sincronizando no Firestore…</span>'
      : syncStatus === 'synced'
        ? '<span class="badge badge-success" role="status" aria-live="polite">✓ Salvo no Firestore</span>'
        : syncStatus === 'error'
          ? '<span class="badge badge-warning" role="status" aria-live="polite">⚠ Salvo localmente (aguardando Firestore)</span>'
          : '<span class="badge badge-neutral" role="status">☁ Sincronizado com Firestore</span>';

  const formDisciplina = editingItem?.disciplina || '';
  const formTopico = editingItem?.topico || '';
  const formBloco = editingItem?.bloco || (isEnxuto ? 'Único' : 'A');
  const formDays = new Set(editingItem?.days || ['seg', 'qua', 'sex']);
  const formMinutes = editingItem?.minutes || defaultMinutes;
  const formQMode = editingItem?.questionsMode === 'custom' ? 'custom' : 'auto';
  const formQuestions = editingItem?.questionsGoal ?? 0;
  const formPriority = editingItem?.priority || 'media';
  const formMarksEdital = Boolean(editingItem?.marksEditalTopic);
  const formNotes = editingItem?.notes || '';

  const editalTopics = [];
  const seenEditalKeys = new Set();
  for (const it of state.analytics?.items || []) {
    const mat = String(it.materia || '').trim();
    const top = String(it.filtro || '').trim();
    if (!mat || !top) continue;
    const key = `${mat.toLowerCase()}::${top.toLowerCase()}`;
    if (seenEditalKeys.has(key)) continue;
    seenEditalKeys.add(key);
    editalTopics.push({ key, materia: mat, topico: top });
  }
  const initialFilteredTopics = formDisciplina
    ? editalTopics.filter((t) => t.materia.toLowerCase() === formDisciplina.toLowerCase())
    : editalTopics;
  const topicsDatalistHtml = (initialFilteredTopics.length > 0 ? initialFilteredTopics : editalTopics)
    .slice(0, 300)
    .map((t) => `<option value="${escapeHtml(t.topico)}">${escapeHtml(t.materia)}</option>`)
    .join('');

  const datalistHtml = subjects
    .map((s) => `<option value="${escapeHtml(s.materia || s.sigla || '')}"></option>`)
    .join('');

  const listHtml =
    items.length === 0
      ? `
        <div class="student-sched-empty">
          <p>Você ainda não adicionou blocos no seu cronograma próprio deste curso.</p>
          <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin-top:8px;">
            <button type="button" class="btn btn-primary btn-sm" id="btn-sched-add-first">+ Adicionar primeiro bloco</button>
            ${
              subjects.length > 0
                ? '<button type="button" class="btn btn-secondary btn-sm" id="btn-sched-seed-empty">↻ Importar matérias do curso</button>'
                : ''
            }
          </div>
        </div>
      `
      : `
        <div class="student-sched-list" role="list">
          ${items
            .map((item, idx) => {
              const prioCode = item.priority === 'alta' ? 'P1' : item.priority === 'baixa' ? 'P3' : 'P2';
              const blocoText = item.bloco === 'Único' ? 'Enxuto' : `Bloco ${item.bloco}`;
              const daysHtml = (item.days || [])
                .map((dk) => {
                  const def = WEEKDAY_DEFS.find((d) => d.key === dk);
                  return `<span class="student-sched-day-tag">${escapeHtml(def?.short || dk)}</span>`;
                })
                .join('');
              const qMetaHtml =
                item.questionsMode === 'custom'
                  ? item.questionsGoal > 0
                    ? `<span title="Sobrescrita manual desta disciplina/bloco">🎯 ${item.questionsGoal} q/sessão (manual)</span>`
                    : '<span title="Sobrescrita manual: leitura ou revisão pura">📖 0 q (leitura/revisão)</span>'
                  : '<span title="Segue a meta variável configurada no cronograma">🎯 Auto (regra do cronograma)</span>';
              return `
                <article class="student-sched-row ${item.completed ? 'is-completed' : ''} ${editingId === item.id ? 'is-editing' : ''}" role="listitem">
                  <div class="student-sched-row-left">
                    <label class="student-sched-check-wrap" title="Marcar bloco como concluído">
                      <input type="checkbox" data-sched-toggle="${escapeHtml(item.id)}" ${item.completed ? 'checked' : ''} aria-label="Concluir ${escapeHtml(item.disciplina)}">
                    </label>
                    <div class="student-sched-info">
                      <div class="student-sched-title-line">
                        <strong>${escapeHtml(item.disciplina)}</strong>
                        <span class="badge ${item.bloco === 'Único' ? 'badge-success' : 'badge-info'}">${escapeHtml(blocoText)}</span>
                        <span class="prio-pill is-${prioCode.toLowerCase()}">${prioCode}</span>
                        ${item.marksEditalTopic ? '<span class="badge badge-success" title="Atendimento automático ao tópico do edital">✓ Edital</span>' : ''}
                      </div>
                      ${item.topico ? `<div class="student-sched-topic">${escapeHtml(item.topico)}</div>` : ''}
                      <div class="student-sched-meta">
                        <div class="student-sched-days-group">${daysHtml}</div>
                        <span>⏱ ${formatMinutesHM(item.minutes)} (${item.minutes} min)</span>
                        ${qMetaHtml}
                        ${item.notes ? `<span class="student-sched-notes">📝 ${escapeHtml(item.notes)}</span>` : ''}
                      </div>
                    </div>
                  </div>
                  <div class="student-sched-row-actions">
                    <button type="button" class="btn btn-ghost btn-xs" data-sched-move-up="${escapeHtml(item.id)}" ${idx === 0 ? 'disabled' : ''} title="Mover para cima" aria-label="Mover para cima">↑</button>
                    <button type="button" class="btn btn-ghost btn-xs" data-sched-move-down="${escapeHtml(item.id)}" ${idx === items.length - 1 ? 'disabled' : ''} title="Mover para baixo" aria-label="Mover para baixo">↓</button>
                    <button type="button" class="btn btn-secondary btn-xs" data-sched-edit="${escapeHtml(item.id)}">Editar</button>
                    <button type="button" class="btn btn-danger-ghost btn-xs" data-sched-delete="${escapeHtml(item.id)}">Excluir</button>
                  </div>
                </article>
              `;
            })
            .join('')}
        </div>
      `;

  const attendedCount = Array.isArray(state.editalAttendedKeys) ? state.editalAttendedKeys.length : 0;

  return `
    <section class="card student-sched-card" id="student-editable-schedule">
      <div class="student-sched-head">
        <div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <h3 class="card-title" style="margin:0;">Meu Cronograma Editável</h3>
            ${syncBadgeHtml}
            ${attendedCount > 0 ? `<span class="badge badge-info" title="Tópicos do edital marcados como atendidos na sua conta">✓ ${attendedCount} tópico(s) do edital atendido(s)</span>` : ''}
            ${isLockedCourse ? '<span class="badge badge-neutral" title="Troca de curso bloqueada pelo mentor; você pode editar livremente os blocos deste cronograma">🔒 Perfil bloqueado (troca de curso)</span>' : ''}
          </div>
          <p class="card-caption" style="margin-top:4px;">
            Crie, edite, reordene e remova seus blocos de estudo deste curso. Tudo é salvo automaticamente na sua conta (<code>student_schedules</code>).
          </p>
          <p class="field-hint" style="margin-top:4px;">
            <strong>🎯 Critério de questões:</strong> ${escapeHtml(qGoalCriteria.fullLabel)}
          </p>
        </div>
        <div class="student-sched-head-actions">
          <button type="button" class="btn btn-primary btn-sm" id="btn-sched-toggle-form">
            ${showForm && !editingId ? 'Fechar formulário' : '+ Novo Bloco'}
          </button>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-sched-open-wizard-inline" title="Criar ou recriar cronograma completo a partir de matérias/PDF">
            + Criar Cronograma
          </button>
          ${
            subjects.length > 0
              ? '<button type="button" class="btn btn-secondary btn-sm" id="btn-sched-seed-course" title="Preencher rapidamente com as matérias do curso ativo">↻ Importar matérias</button>'
              : ''
          }
          <button type="button" class="btn btn-secondary btn-sm" id="btn-sched-export-inline">
            👁 Prévia do Relatório (PDF / Excel)
          </button>
        </div>
      </div>

      ${
        items.length > 0
          ? `
            <div class="student-sched-stats">
              <span><strong>${items.length}</strong> bloco${items.length === 1 ? '' : 's'} configurado${items.length === 1 ? '' : 's'}</span>
              <span>·</span>
              <span><strong>${totals.weeklySessions}</strong> sessões/semana</span>
              <span>·</span>
              <span><strong>${formatMinutesHM(totals.weeklyMinutes)}</strong> (${totals.weeklyHours.toFixed(1).replace('.', ',')}h/sem)</span>
              <span>·</span>
              <span><strong>${formatInt(totals.weeklyQuestions)}</strong> questões/semana</span>
            </div>
          `
          : ''
      }

      <form id="form-student-sched-item" class="student-sched-form ${showForm ? '' : 'hidden'}">
        <div class="student-sched-form-title">
          <strong>${editingItem ? `Editando: ${escapeHtml(editingItem.disciplina)}` : 'Adicionar novo bloco ao meu cronograma'}</strong>
          ${editingItem ? '<button type="button" class="btn btn-ghost btn-xs" id="btn-sched-cancel-edit">Cancelar edição</button>' : ''}
        </div>
        <datalist id="sched-subjects-datalist">${datalistHtml}</datalist>
        <datalist id="sched-topics-datalist">${topicsDatalistHtml}</datalist>

        <div class="form-grid-3">
          <div class="form-field">
            <label for="sched-item-disciplina">Disciplina * (edital ou livre)</label>
            <input id="sched-item-disciplina" type="text" list="sched-subjects-datalist" maxlength="120" required placeholder="Ex.: Direito Penal" value="${escapeHtml(formDisciplina)}" autocomplete="off">
          </div>
          <div class="form-field">
            <label for="sched-item-bloco">Bloco</label>
            <select id="sched-item-bloco">
              <option value="Único" ${formBloco === 'Único' ? 'selected' : ''}>Enxuto (Bloco Único)</option>
              <option value="A" ${formBloco === 'A' ? 'selected' : ''}>Bloco A — Núcleo / Lei Seca</option>
              <option value="B" ${formBloco === 'B' ? 'selected' : ''}>Bloco B — Jurisprudência / Doutrina</option>
              <option value="C" ${formBloco === 'C' ? 'selected' : ''}>Bloco C — Revisão / Questões Mistas</option>
            </select>
          </div>
          <div class="form-field">
            <label for="sched-item-priority">Prioridade</label>
            <select id="sched-item-priority">
              <option value="alta" ${formPriority === 'alta' ? 'selected' : ''}>P1 · Alta incidência</option>
              <option value="media" ${formPriority === 'media' ? 'selected' : ''}>P2 · Média incidência</option>
              <option value="baixa" ${formPriority === 'baixa' ? 'selected' : ''}>P3 · Baixa incidência</option>
            </select>
          </div>
        </div>

        <div class="form-grid-3" style="margin-top:8px;">
          <div class="form-field">
            <label for="sched-item-topico">Tópico / Conteúdo (sugestões do edital ou livre)</label>
            <input id="sched-item-topico" type="text" list="sched-topics-datalist" maxlength="220" placeholder="Digite para filtrar tópicos do edital ou informe um tópico livre…" value="${escapeHtml(formTopico)}" autocomplete="off">
            <label class="checkbox-field" for="sched-item-mark-edital" style="margin-top:6px;">
              <input id="sched-item-mark-edital" type="checkbox" ${formMarksEdital ? 'checked' : ''}>
              <span>Marcar como atendimento ao tópico do edital</span>
            </label>
          </div>
          <div class="form-field">
            <label for="sched-item-minutes">Duração por sessão (min) *</label>
            <input id="sched-item-minutes" type="number" min="5" max="600" step="5" required value="${escapeHtml(String(formMinutes))}">
            <div class="hours-quick-chips" style="margin-top:4px;">
              <button type="button" class="chip chip-sm" data-sched-min-preset="45">45m</button>
              <button type="button" class="chip chip-sm" data-sched-min-preset="60">1h</button>
              <button type="button" class="chip chip-sm" data-sched-min-preset="75">1h15</button>
              <button type="button" class="chip chip-sm" data-sched-min-preset="90">1h30</button>
              <button type="button" class="chip chip-sm" data-sched-min-preset="120">2h</button>
            </div>
          </div>
          <div class="form-field">
            <label for="sched-item-qmode">Meta de questões (disciplina/bloco)</label>
            <select id="sched-item-qmode">
              <option value="auto" ${formQMode === 'auto' ? 'selected' : ''}>Seguir regra do cronograma (Auto)</option>
              <option value="custom" ${formQMode === 'custom' ? 'selected' : ''}>Sobrescrever este bloco (Manual)</option>
            </select>
            <input id="sched-item-questions" type="number" min="0" max="1000" step="1" style="margin-top:4px;" placeholder="0 = leitura/revisão pura" value="${escapeHtml(String(formQuestions))}" ${formQMode === 'auto' ? 'disabled' : ''}>
          </div>
        </div>

        <div class="form-field" style="margin-top:8px;">
          <label>Dias da semana *</label>
          <div class="student-sched-days-picker" id="sched-days-picker">
            ${WEEKDAY_DEFS.map(
              (d) => `
                <label class="student-profile-chip student-sched-day-chip">
                  <input type="checkbox" name="sched-day" value="${d.key}" ${formDays.has(d.key) ? 'checked' : ''}>
                  <span>${d.short}</span>
                </label>
              `
            ).join('')}
          </div>
        </div>

        <div class="form-field" style="margin-top:8px;">
          <label for="sched-item-notes">Observação (opcional)</label>
          <input id="sched-item-notes" type="text" maxlength="300" placeholder="Ex.: Alternar leitura seca + 20 questões comentadas" value="${escapeHtml(formNotes)}">
        </div>

        <div class="student-sched-form-actions">
          <button type="button" class="btn btn-ghost btn-sm" id="btn-sched-form-close">Cancelar</button>
          <button type="submit" class="btn btn-primary btn-sm" id="btn-sched-form-save">
            ${editingItem ? 'Salvar alterações' : 'Adicionar bloco'}
          </button>
        </div>
      </form>

      ${listHtml}
    </section>
  `;
}

function bindStudentEditableScheduleEvents(container, state, actions) {
  const openAddForm = () => {
    state.editingScheduleItemId = null;
    state.showScheduleForm = !state.showScheduleForm;
    renderPlano(container, state, actions);
    if (state.showScheduleForm) {
      setTimeout(() => container.querySelector('#sched-item-disciplina')?.focus(), 40);
    }
  };

  container.querySelector('#btn-sched-toggle-form')?.addEventListener('click', openAddForm);
  container.querySelector('#btn-sched-add-first')?.addEventListener('click', () => {
    state.editingScheduleItemId = null;
    state.showScheduleForm = true;
    renderPlano(container, state, actions);
    setTimeout(() => container.querySelector('#sched-item-disciplina')?.focus(), 40);
  });

  const cancelForm = () => {
    state.editingScheduleItemId = null;
    state.showScheduleForm = false;
    renderPlano(container, state, actions);
  };
  container.querySelector('#btn-sched-cancel-edit')?.addEventListener('click', cancelForm);
  container.querySelector('#btn-sched-form-close')?.addEventListener('click', cancelForm);

  container.querySelector('#btn-sched-seed-course')?.addEventListener('click', () => {
    actions.seedScheduleFromCourse();
  });
  container.querySelector('#btn-sched-seed-empty')?.addEventListener('click', () => {
    actions.seedScheduleFromCourse();
  });
  container.querySelector('#btn-sched-open-wizard-inline')?.addEventListener('click', () => {
    actions.openCreatePlanModal();
  });
  container.querySelector('#btn-sched-export-inline')?.addEventListener('click', () => {
    actions.openScheduleExportModal();
  });

  container.querySelectorAll('[data-sched-min-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const inp = container.querySelector('#sched-item-minutes');
      if (inp) inp.value = btn.dataset.schedMinPreset;
    });
  });

  const qModeSel = container.querySelector('#sched-item-qmode');
  const qValInp = container.querySelector('#sched-item-questions');
  qModeSel?.addEventListener('change', () => {
    if (qValInp) qValInp.disabled = qModeSel.value !== 'custom';
  });

  // Autocomplete dinâmico de tópicos filtrado pela disciplina do edital + marcação automática
  const inpSchedDisc = container.querySelector('#sched-item-disciplina');
  const inpSchedTop = container.querySelector('#sched-item-topico');
  const dlSchedTopics = container.querySelector('#sched-topics-datalist');
  const chkSchedMarkEdital = container.querySelector('#sched-item-mark-edital');
  const editalItemsList = [];
  const seenKeyMap = new Set();
  for (const it of state.analytics?.items || []) {
    const mat = String(it.materia || '').trim();
    const top = String(it.filtro || '').trim();
    if (!mat || !top) continue;
    const key = `${mat.toLowerCase()}::${top.toLowerCase()}`;
    if (seenKeyMap.has(key)) continue;
    seenKeyMap.add(key);
    editalItemsList.push({ key, materia: mat, topico: top });
  }

  const refreshSchedTopicsDatalist = () => {
    if (!dlSchedTopics) return;
    const discLower = String(inpSchedDisc?.value || '').trim().toLowerCase();
    const filtered = discLower
      ? editalItemsList.filter((t) => t.materia.toLowerCase().includes(discLower))
      : editalItemsList;
    const list = filtered.length > 0 ? filtered : editalItemsList;
    dlSchedTopics.innerHTML = list
      .slice(0, 300)
      .map((t) => `<option value="${escapeHtml(t.topico)}">${escapeHtml(t.materia)}</option>`)
      .join('');
  };

  inpSchedDisc?.addEventListener('input', refreshSchedTopicsDatalist);
  inpSchedDisc?.addEventListener('change', refreshSchedTopicsDatalist);

  const syncSchedTopicMatch = () => {
    const typed = String(inpSchedTop?.value || '').trim().toLowerCase();
    if (!typed) return;
    const discLower = String(inpSchedDisc?.value || '').trim().toLowerCase();
    const match =
      editalItemsList.find((t) => t.topico.toLowerCase() === typed && (!discLower || t.materia.toLowerCase() === discLower)) ||
      editalItemsList.find((t) => t.topico.toLowerCase() === typed);
    if (match) {
      if (inpSchedDisc && !inpSchedDisc.value.trim()) {
        inpSchedDisc.value = match.materia;
      }
      if (chkSchedMarkEdital) chkSchedMarkEdital.checked = true;
    }
  };
  inpSchedTop?.addEventListener('input', syncSchedTopicMatch);
  inpSchedTop?.addEventListener('change', syncSchedTopicMatch);

  container.querySelector('#form-student-sched-item')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const disciplina = (container.querySelector('#sched-item-disciplina')?.value || '').trim();
    const topico = (container.querySelector('#sched-item-topico')?.value || '').trim();
    const bloco = container.querySelector('#sched-item-bloco')?.value || 'Único';
    const priority = container.querySelector('#sched-item-priority')?.value || 'media';
    const minutes = Number(container.querySelector('#sched-item-minutes')?.value) || 60;
    const questionsMode = container.querySelector('#sched-item-qmode')?.value === 'custom' ? 'custom' : 'auto';
    const questionsGoal =
      questionsMode === 'custom'
        ? Math.max(0, Math.round(Number(container.querySelector('#sched-item-questions')?.value) || 0))
        : 0;
    const marksEditalTopic = Boolean(container.querySelector('#sched-item-mark-edital')?.checked);
    const editalTopicKey = topico ? `${disciplina.toLowerCase()}::${topico.toLowerCase()}` : '';
    const notes = (container.querySelector('#sched-item-notes')?.value || '').trim();
    const days = Array.from(container.querySelectorAll('#sched-days-picker input[type="checkbox"]:checked'))
      .map((el) => el.value)
      .filter(Boolean);

    if (!disciplina) {
      actions.toast('Informe o nome da disciplina.', 'warning');
      return;
    }
    if (days.length === 0) {
      actions.toast('Selecione ao menos um dia da semana.', 'warning');
      return;
    }

    const payload = {
      disciplina,
      topico,
      bloco,
      priority,
      minutes,
      questionsMode,
      questionsGoal,
      marksEditalTopic,
      editalTopicKey,
      days,
      notes
    };
    const editingId = state.editingScheduleItemId;
    state.editingScheduleItemId = null;
    state.showScheduleForm = false;

    if (editingId) {
      await actions.updateScheduleItem(editingId, payload);
    } else {
      await actions.addScheduleItem(payload);
    }
  });

  container.querySelectorAll('[data-sched-toggle]').forEach((chk) => {
    chk.addEventListener('change', () => {
      actions.toggleScheduleItemCompleted(chk.dataset.schedToggle, chk.checked);
    });
  });

  container.querySelectorAll('[data-sched-move-up]').forEach((btn) => {
    btn.addEventListener('click', () => {
      actions.moveScheduleItem(btn.dataset.schedMoveUp, -1);
    });
  });

  container.querySelectorAll('[data-sched-move-down]').forEach((btn) => {
    btn.addEventListener('click', () => {
      actions.moveScheduleItem(btn.dataset.schedMoveDown, 1);
    });
  });

  container.querySelectorAll('[data-sched-edit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.editingScheduleItemId = btn.dataset.schedEdit;
      state.showScheduleForm = true;
      renderPlano(container, state, actions);
      setTimeout(() => container.querySelector('#sched-item-disciplina')?.focus(), 40);
    });
  });

  container.querySelectorAll('[data-sched-delete]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (state.editingScheduleItemId === btn.dataset.schedDelete) {
        state.editingScheduleItemId = null;
        state.showScheduleForm = false;
      }
      actions.deleteScheduleItem(btn.dataset.schedDelete);
    });
  });
}

export function renderPlano(container, state, actions) {
  const weeks = state.weeks || [];
  const { planSummary } = state.analytics;
  const activeGoal = state.goal?.goal || null;
  const structureMode = state.analytics?.structureMode || activeGoal?.structureMode || 'completo';
  const isEnxuto = structureMode === 'enxuto';
  const isAdmin = isAuthorizedAdmin(state.firebaseUser, state.firebasePermission);
  const rawItems = state.analytics?.rawEnrichedItems || [];
  const pdfMap = state.pdfChecklist || {};
  const editableSectionHtml = renderStudentEditableScheduleSection(state, structureMode);

  if (weeks.length === 0) {
    container.innerHTML = `
      ${editableSectionHtml}
      <div class="empty-state" style="margin-top:16px;">
        <h3>Plano semanal automático ainda não configurado</h3>
        <p>Você pode editar seus blocos acima, exportar em Excel/PDF ou ajustar sua meta de semanas.</p>
        <div style="margin-top:14px;display:flex;gap:8px;justify-content:center;flex-wrap:wrap;">
          <button type="button" class="btn btn-secondary btn-sm" id="btn-open-sched-export-empty">👁 Prévia do Relatório (PDF / Excel)</button>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-open-ai-plano-empty">✨ IA Cronograma</button>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-open-goal-plano-empty">Ajustar meta</button>
          <button type="button" class="btn btn-primary btn-sm" id="btn-open-wizard-plano-empty">${isAdmin ? '+ Criar Cronograma do Zero' : '+ Criar Meu Cronograma'}</button>
        </div>
      </div>`;
    bindStudentEditableScheduleEvents(container, state, actions);
    container.querySelector('#btn-open-sched-export-empty')?.addEventListener('click', () => {
      actions.openScheduleExportModal();
    });
    container.querySelector('#btn-open-ai-plano-empty')?.addEventListener('click', () => {
      actions.openAiScheduleModal();
    });
    container.querySelector('#btn-open-goal-plano-empty')?.addEventListener('click', () => {
      actions.openGoalModal();
    });
    container.querySelector('#btn-open-wizard-plano-empty')?.addEventListener('click', () => {
      actions.openCreatePlanModal();
    });
    return;
  }

  // Seleciona semana atual ou a última semana com atividade registrada
  let selectedWeekNum = state.selectedWeekNum;
  if (!selectedWeekNum || !weeks.some((w) => w.weekNum === selectedWeekNum)) {
    const withRealActivity = weeks.filter((w) =>
      w.days.some((d) => d.sessions.some((s) => (!s.isSuggested && s.activity) || s.checked))
    );
    selectedWeekNum =
      withRealActivity.length > 0
        ? withRealActivity[withRealActivity.length - 1].weekNum
        : weeks[0].weekNum;
    state.selectedWeekNum = selectedWeekNum;
  }

  const maxWeekNum = weeks.reduce((m, w) => Math.max(m, w.weekNum), 1);
  const activeWeek = weeks.find((w) => w.weekNum === selectedWeekNum) || weeks[0];
  const activePhase = activeWeek.phase || Math.ceil(activeWeek.weekNum / 10);

  const phaseWeeks = weeks.filter((w) => (w.phase || Math.ceil(w.weekNum / 10)) === activePhase);

  // Estatísticas da semana selecionada
  let weekDone = 0;
  let weekMinutes = 0;
  let weekQuestions = 0;
  let weekPlanned = 0;

  for (const d of activeWeek.days) {
    for (const s of d.sessions) {
      if (s.activity || s.checked || s.questionsNum > 0 || s.timeMinutes > 0) weekPlanned++;
      if (s.checked) weekDone++;
      if (!s.isSuggested || s.checked) {
        weekMinutes += s.timeMinutes;
        weekQuestions += s.questionsNum;
      }
    }
  }

  // Fases dinâmicas de 10 em 10 semanas (suporta 1 até 192 semanas)
  const phaseNumbers = [...new Set(weeks.map((w) => w.phase || Math.ceil(w.weekNum / 10)))].sort(
    (a, b) => a - b
  );
  const totalPhases = phaseNumbers.length;
  const phases = phaseNumbers.map((ph, idx) => {
    const inPhase = weeks.filter((w) => (w.phase || Math.ceil(w.weekNum / 10)) === ph);
    const firstW = inPhase[0]?.weekNum ?? (ph - 1) * 10 + 1;
    const lastW = inPhase[inPhase.length - 1]?.weekNum ?? Math.min(maxWeekNum, ph * 10);
    const allExtended = inPhase.every((w) => w.isExtended);
    return {
      phase: ph,
      label: `Fase ${idx + 1}/${totalPhases} · S${padWeek(firstW)}–${padWeek(lastW)}${allExtended ? ' (Meta)' : ''}`
    };
  });

  const phaseSelectorHtml =
    phases.length <= 6
      ? `
        <div class="filter-chips">
          ${phases
            .map(
              (p) =>
                `<button type="button" class="chip ${p.phase === activePhase ? 'is-active' : ''}" data-select-phase="${p.phase}">${escapeHtml(p.label)}</button>`
            )
            .join('')}
        </div>
      `
      : `
        <div class="plano-phase-select-wrap">
          <label for="plano-phase-select" class="plano-select-label">Fase</label>
          <select id="plano-phase-select" class="plano-select" aria-label="Selecionar fase do plano">
            ${phases
              .map(
                (p) =>
                  `<option value="${p.phase}" ${p.phase === activePhase ? 'selected' : ''}>${escapeHtml(p.label)}</option>`
              )
              .join('')}
          </select>
        </div>
      `;

  const weekJumpOptionsHtml = weeks
    .map((w) => {
      const hasAct = w.days.some((d) =>
        d.sessions.some((s) => (!s.isSuggested && s.activity) || s.checked)
      );
      const hasSug = w.days.some((d) => d.sessions.some((s) => s.isSuggested && s.activity));
      const firstDate = w.days?.[0]?.date || '';
      const marker = hasAct ? ' •' : hasSug ? ' ◦' : '';
      return `<option value="${w.weekNum}" ${w.weekNum === activeWeek.weekNum ? 'selected' : ''}>S${padWeek(w.weekNum)}${firstDate ? ` (${firstDate})` : ''}${w.isExtended ? ' · Meta' : ''}${marker}</option>`;
    })
    .join('');

  const weekPillsHtml = phaseWeeks
    .map((w) => {
      const hasAct = w.days.some((d) =>
        d.sessions.some((s) => (!s.isSuggested && s.activity) || s.checked)
      );
      const hasSug = !hasAct && w.days.some((d) => d.sessions.some((s) => s.isSuggested && s.activity));
      return `
        <button type="button"
          class="week-pill ${w.weekNum === activeWeek.weekNum ? 'is-active' : ''} ${hasAct ? 'has-activity' : ''} ${hasSug ? 'has-suggested' : ''} ${w.isExtended ? 'is-extended' : ''}"
          data-select-week="${w.weekNum}">
          S${padWeek(w.weekNum)}
        </button>
      `;
    })
    .join('');

  const daysGridHtml = activeWeek.days
    .map((day) => {
      const dayMinutes = day.sessions.reduce(
        (acc, s) => acc + (!s.isSuggested || s.checked ? s.timeMinutes : 0),
        0
      );
      const sessionsHtml = day.sessions
        .map((s) => {
          const isEmpty = !s.activity && !s.checked && !s.questions && !s.time;
          const statusTag = s.checked
            ? '<span class="badge badge-success">Cumprida</span>'
            : s.isSuggested && s.activity
              ? '<span class="badge badge-info">Sugerida</span>'
              : s.activity
                ? '<span class="badge badge-warning">Pendente</span>'
                : '';

          const matched = !isEmpty && s.activity ? matchSessionToRegistroItem(s.activity, rawItems) : null;
          const resolvedPrio = matched
            ? resolveItemMeta(state.priorityMeta || {}, matched)
            : s.priorityCode
              ? { code: s.priorityCode, origin: s.origin || '' }
              : null;
          const prioTagHtml = resolvedPrio?.code
            ? `<span class="prio-pill is-${resolvedPrio.code.toLowerCase()}" title="Prioridade de incidência ${resolvedPrio.code}">${resolvedPrio.code}</span>`
            : '';
          const originTagHtml =
            (resolvedPrio?.origin || s.origin) === 'novo'
              ? '<span class="origin-pill is-novo">NOVO</span>'
              : s.isCommonReview
                ? '<span class="origin-pill is-review">REV</span>'
                : '';

          const pdfRec = matched
            ? findPdfCheckRecord(pdfMap, {
                sigla: matched.sigla,
                filtro: matched.filtro,
                bloco: matched.bloco,
                structureMode
              })
            : null;
          const pdfProg = computePdfCheckProgress(pdfRec);

          const quickActionsHtml = !isEmpty && s.activity
            ? `
              <div class="plan-session-quick">
                ${
                  matched
                    ? `<button type="button" class="plan-quick-btn" data-plan-quick-cycle="${matched.rowNumber}" data-plan-quick-cyclenum="${matched.nextCycleNum || 1}" title="Lançar questões pré-preenchidas">+ C${matched.nextCycleNum || 1}</button>`
                    : ''
                }
                <button type="button" class="plan-quick-btn"
                  data-plan-quick-hours-materia="${escapeHtml(matched?.materia || '')}"
                  data-plan-quick-hours-topic="${escapeHtml(matched?.filtro || s.activity)}"
                  title="Lançar horas desta sessão">+ h</button>
                ${
                  matched
                    ? `<button type="button" class="plan-quick-btn is-${pdfProg.tone}"
                         data-plan-quick-pdf-sigla="${escapeHtml(matched.sigla)}"
                         data-plan-quick-pdf-materia="${escapeHtml(matched.materia)}"
                         data-plan-quick-pdf-filtro="${escapeHtml(matched.filtro)}"
                         data-plan-quick-pdf-bloco="${escapeHtml(isEnxuto ? 'Único' : matched.bloco)}"
                         title="Conferência de PDF (${pdfProg.checksDone}/3)">📄 ${escapeHtml(pdfProg.badgeLabel)}</button>`
                    : ''
                }
              </div>
            `
            : '';

          return `
            <div class="plan-session-card ${s.checked ? 'is-done' : ''} ${s.isSuggested && !s.checked ? 'is-suggested' : ''} ${isEmpty ? 'is-empty' : ''}"
                 data-edit-session="${day.dayIndex}:${s.sessionNum}"
                 role="button" tabindex="0"
                 title="Clique para editar ou marcar como cumprida">
              <div class="plan-session-top">
                <span style="display:inline-flex;align-items:center;gap:4px;">Sessão ${s.sessionNum}${s.pending ? ' ●' : ''} ${prioTagHtml}${originTagHtml}</span>
                ${statusTag}
              </div>
              <div class="plan-session-act">
                ${s.activity ? escapeHtml(s.activity) : '<span style="color:var(--ink-muted);font-weight:400">+ Adicionar atividade</span>'}
              </div>
              ${
                s.questions || s.time
                  ? `
                <div class="plan-session-metrics">
                  <span>${s.questions ? `${escapeHtml(s.questions)} q/pg` : ''}</span>
                  <span>${s.time ? escapeHtml(s.time) : ''}</span>
                </div>
              `
                  : ''
              }
              ${quickActionsHtml}
            </div>
          `;
        })
        .join('');

      return `
        <div class="plan-day-col">
          <div class="plan-day-header">
            <div class="plan-day-name">${escapeHtml(day.dayName)}</div>
            <div class="plan-day-date">${day.date ? escapeHtml(day.date) : 'Sem data'}${dayMinutes > 0 ? ` · ${formatMinutesHM(dayMinutes)}` : ''}</div>
          </div>
          <div class="plan-day-sessions">${sessionsHtml}</div>
        </div>
      `;
    })
    .join('');

  const sortMode = state.sortMode === 'weighted' ? 'weighted' : 'edital';
  const newFocus = state.goal?.newStudyFocusSummary;
  const goalSummaryText = activeGoal
    ? `Meta ativa: ${activeGoal.targetWeeks} semana${activeGoal.targetWeeks === 1 ? '' : 's'} (${activeGoal.daysPerWeek}d/sem · ${String(activeGoal.hoursPerDay).replace('.', ',')}h/dia) · ${sortMode === 'weighted' ? 'Ordem ponderada: P1/P2/P3 (peso 5/3/1) → menor cobertura/erros → ordem do edital' : 'Ordem do edital'}.`
    : 'Acompanhamento completo das semanas do Plano de Estudos.';

  container.innerHTML = `
    <div class="section-header">
      <div>
        <h2>Plano de Estudos (${weeks.length} Semana${weeks.length === 1 ? '' : 's'})</h2>
        <p class="section-subtitle">
          ${escapeHtml(goalSummaryText)} Personalize seu cronograma abaixo ou exporte em Excel (.xlsx) e PDF.
        </p>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
        <div class="sort-toggle-group" role="group" aria-label="Ordenação do plano">
          <button type="button" class="sort-toggle-btn ${sortMode === 'weighted' ? 'is-active' : ''}" data-set-sort-mode="weighted">Maior incidência</button>
          <button type="button" class="sort-toggle-btn ${sortMode !== 'weighted' ? 'is-active' : ''}" data-set-sort-mode="edital">Ordem do edital</button>
        </div>
        <button type="button" class="btn btn-primary btn-sm" id="btn-open-report-preview-plano">
          👁 Prévia do Relatório
        </button>
        <button type="button" class="btn btn-secondary btn-sm" id="btn-open-schedule-export">
          ⬇ Exportar (PDF / Excel)
        </button>
        <button type="button" class="btn btn-secondary btn-sm" id="btn-open-compare-plano">
          ⇄ Comparar Editais
        </button>
        <button type="button" class="btn btn-secondary btn-sm" id="btn-open-ai-plano">
          ✨ IA Cronograma
        </button>
        <button type="button" class="btn btn-secondary btn-sm" id="btn-open-goal-plano">
          Ajustar meta
        </button>
        <button type="button" class="btn btn-secondary btn-sm" id="btn-open-wizard-plano">
          ${isAdmin ? '+ Criar Cronograma do Zero' : '+ Criar Meu Cronograma'}
        </button>
      </div>
    </div>

    ${editableSectionHtml}

    ${
      newFocus?.active
        ? `
      <div class="new-study-focus-banner">
        <div>
          <strong>⚡ Plano filtrado para Estudo Novo (${escapeHtml(newFocus.label)})</strong>
          <span>Exibindo sugestões focadas nos ${newFocus.newBlocksCount} itens exclusivos <code>NOVO</code>${newFocus.weakReviewCount > 0 ? ` + ${newFocus.weakReviewCount} revisões de comuns abaixo de 85%` : ''}.</span>
        </div>
        <button type="button" class="btn btn-secondary btn-xs" id="btn-clear-focus-plano">Mostrar edital completo</button>
      </div>
    `
        : ''
    }

    <div class="kpi-grid">
      <article class="kpi-card">
        <span class="kpi-label">Sessões Cumpridas (Geral)</span>
        <div class="kpi-value is-success">${formatInt(planSummary.sessionsDone)}</div>
        <div class="kpi-meta"><span>${planSummary.activeWeeks} de ${planSummary.totalWeeks} semanas com atividade</span></div>
      </article>
      <article class="kpi-card">
        <span class="kpi-label">Tempo Total Registrado</span>
        <div class="kpi-value">${formatMinutesHM(planSummary.totalMinutes)}</div>
        <div class="kpi-meta"><span>${formatInt(planSummary.totalQuestions)} questões/páginas no plano</span></div>
      </article>
      <article class="kpi-card">
        <span class="kpi-label">${escapeHtml(activeWeek.label)} · Sessões</span>
        <div class="kpi-value">${weekDone}<span style="font-size:1.1rem;color:var(--ink-muted)">/${Math.max(weekDone, weekPlanned)}</span></div>
        <div class="kpi-meta">
          ${
            activeWeek.isExtended
              ? '<span class="badge badge-info">Semana estendida (Meta)</span>'
              : '<span>Sessões concluídas na semana</span>'
          }
        </div>
      </article>
      <article class="kpi-card">
        <span class="kpi-label">${escapeHtml(activeWeek.label)} · Carga</span>
        <div class="kpi-value">${formatMinutesHM(weekMinutes)}</div>
        <div class="kpi-meta"><span>${formatInt(weekQuestions)} questões/páginas registradas nesta semana</span></div>
      </article>
    </div>

    <div class="week-selector-bar">
      <div class="phase-row">
        ${phaseSelectorHtml}
        <div class="plano-nav-controls">
          <select id="plano-week-jump" class="plano-select" aria-label="Ir direto para a semana">
            ${weekJumpOptionsHtml}
          </select>
          <button class="btn btn-secondary btn-xs" type="button" id="btn-prev-week" ${activeWeek.weekNum <= 1 ? 'disabled' : ''}>← Anterior</button>
          <button class="btn btn-secondary btn-xs" type="button" id="btn-next-week" ${activeWeek.weekNum >= maxWeekNum ? 'disabled' : ''}>Próxima →</button>
        </div>
      </div>
      <div class="week-pills">${weekPillsHtml}</div>
    </div>

    <div class="plan-week-grid">${daysGridHtml}</div>
  `;

  bindStudentEditableScheduleEvents(container, state, actions);

  container.querySelector('#btn-open-report-preview-plano')?.addEventListener('click', () => {
    actions.openScheduleExportModal();
  });

  container.querySelector('#btn-open-schedule-export')?.addEventListener('click', () => {
    actions.openScheduleExportModal();
  });

  container.querySelectorAll('[data-set-sort-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      actions.setSortMode(btn.dataset.setSortMode);
    });
  });

  container.querySelector('#btn-open-compare-plano')?.addEventListener('click', () => {
    actions.openCompareEditaisModal();
  });

  container.querySelector('#btn-clear-focus-plano')?.addEventListener('click', () => {
    actions.clearNewStudyFocus();
  });

  container.querySelector('#btn-open-ai-plano')?.addEventListener('click', () => {
    actions.openAiScheduleModal();
  });

  container.querySelector('#btn-open-goal-plano')?.addEventListener('click', () => {
    actions.openGoalModal();
  });

  container.querySelector('#btn-open-wizard-plano')?.addEventListener('click', () => {
    actions.openCreatePlanModal();
  });

  container.querySelectorAll('[data-select-phase]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ph = Number(btn.dataset.selectPhase);
      const firstOfPhase = weeks.find((w) => (w.phase || Math.ceil(w.weekNum / 10)) === ph);
      if (firstOfPhase) actions.selectWeek(firstOfPhase.weekNum);
    });
  });

  container.querySelector('#plano-phase-select')?.addEventListener('change', (e) => {
    const ph = Number(e.target.value);
    const firstOfPhase = weeks.find((w) => (w.phase || Math.ceil(w.weekNum / 10)) === ph);
    if (firstOfPhase) actions.selectWeek(firstOfPhase.weekNum);
  });

  container.querySelector('#plano-week-jump')?.addEventListener('change', (e) => {
    const wNum = Number(e.target.value);
    if (Number.isInteger(wNum) && wNum >= 1) actions.selectWeek(wNum);
  });

  container.querySelectorAll('[data-select-week]').forEach((btn) => {
    btn.addEventListener('click', () => actions.selectWeek(Number(btn.dataset.selectWeek)));
  });

  container.querySelector('#btn-prev-week')?.addEventListener('click', () => {
    if (activeWeek.weekNum > 1) actions.selectWeek(activeWeek.weekNum - 1);
  });

  container.querySelector('#btn-next-week')?.addEventListener('click', () => {
    if (activeWeek.weekNum < maxWeekNum) actions.selectWeek(activeWeek.weekNum + 1);
  });

  container.querySelectorAll('[data-plan-quick-cycle]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      actions.openCycleModal({
        rowNumber: Number(btn.dataset.planQuickCycle),
        cycleNum: Number(btn.dataset.planQuickCyclenum) || 1
      });
    });
  });

  container.querySelectorAll('[data-plan-quick-hours-topic]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      actions.openHoursModal({
        materia: btn.dataset.planQuickHoursMateria,
        conteudo: btn.dataset.planQuickHoursTopic,
        tipo: 'Teoria/PDF'
      });
    });
  });

  container.querySelectorAll('[data-plan-quick-pdf-filtro]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      actions.openPdfCheckModal({
        sigla: btn.dataset.planQuickPdfSigla,
        materia: btn.dataset.planQuickPdfMateria,
        filtro: btn.dataset.planQuickPdfFiltro,
        bloco: btn.dataset.planQuickPdfBloco
      });
    });
  });

  container.querySelectorAll('[data-edit-session]').forEach((card) => {
    const open = () => {
      const [dIdx, sNum] = card.dataset.editSession.split(':').map(Number);
      const day = activeWeek.days[dIdx];
      const session = day?.sessions.find((s) => s.sessionNum === sNum);
      if (day && session) {
        actions.openPlanModal({ week: activeWeek, day, session });
      }
    };
    card.addEventListener('click', open);
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        open();
      }
    });
  });
}
