/**
 * Componente leve de autocomplete de Disciplinas e Tópicos do Edital.
 * - Busca case-insensitive e sem acentos (normalize('NFD'))
 * - Lê todas as fontes disponíveis do perfil ativo (analytics.items, baseRegistro, subjectsSummary, customScheduleItems)
 * - Seleção via mousedown (com preventDefault antes do blur) para nunca perder o clique no desktop/mobile
 * - Suporte a texto livre quando o tópico não existe no edital
 */

export function normalizeSearchText(str) {
  return String(str ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Monta o catálogo unificado de disciplinas e tópicos do edital ativo.
 */
export function buildEditalCatalog(state = {}) {
  const topics = [];
  const seenTopicKeys = new Set();
  const subjectsMap = new Map();

  const registerSubject = (materia, sigla = '') => {
    const cleanMat = String(materia || '').trim();
    if (!cleanMat) return;
    const norm = normalizeSearchText(cleanMat);
    if (!subjectsMap.has(norm)) {
      subjectsMap.set(norm, {
        materia: cleanMat,
        sigla: String(sigla || '').trim(),
        norm
      });
    }
  };

  const registerTopic = (materia, topico, sigla = '') => {
    const cleanMat = String(materia || '').trim();
    const cleanTop = String(topico || '').trim();
    if (!cleanMat) return;
    registerSubject(cleanMat, sigla);
    if (!cleanTop) return;
    const key = `${normalizeSearchText(cleanMat)}::${normalizeSearchText(cleanTop)}`;
    if (seenTopicKeys.has(key)) return;
    seenTopicKeys.add(key);
    topics.push({
      key,
      materia: cleanMat,
      sigla: String(sigla || '').trim(),
      topico: cleanTop,
      materiaNorm: normalizeSearchText(cleanMat),
      topicoNorm: normalizeSearchText(cleanTop),
      searchNorm: normalizeSearchText(`${cleanMat} ${sigla} ${cleanTop}`)
    });
  };

  // 1) Itens analisados do edital (Registro de Questões / Edital ativo)
  for (const it of state.analytics?.items || []) {
    registerTopic(it.materia || it.sigla, it.filtro || it.topico, it.sigla);
  }

  // 2) Fallback: itens brutos do registro (caso analytics ainda esteja parcial)
  for (const it of state.baseRegistro || []) {
    registerTopic(it.materia || it.sigla, it.filtro || it.topico, it.sigla);
  }

  // 3) Resumo de matérias do curso
  for (const s of state.analytics?.subjectsSummary || []) {
    registerSubject(s.materia || s.sigla, s.sigla);
  }

  // 4) Blocos do Meu Cronograma Editável (ajuda em perfis recém-criados)
  for (const it of state.customScheduleItems || []) {
    registerTopic(it.disciplina, it.topico, '');
  }

  return {
    subjects: Array.from(subjectsMap.values()),
    topics
  };
}

/**
 * Filtra tópicos do edital com busca case-insensitive e sem acentos.
 * Prioriza tópicos da disciplina ativa quando selecionada, mas encontra correspondências em qualquer disciplina.
 */
export function filterEditalTopics(topics = [], query = '', activeMateria = '', limit = 30) {
  const qNorm = normalizeSearchText(query);
  const matNorm = normalizeSearchText(activeMateria);
  const tokens = qNorm ? qNorm.split(' ').filter(Boolean) : [];

  const scored = [];
  for (const t of topics) {
    const sameMat = Boolean(matNorm && (t.materiaNorm === matNorm || t.materiaNorm.includes(matNorm)));

    if (tokens.length === 0) {
      if (!matNorm || sameMat) {
        scored.push({ item: t, score: sameMat ? 10 : 5 });
      }
      continue;
    }

    const matchesAll = tokens.every((tok) => t.searchNorm.includes(tok));
    if (!matchesAll) continue;

    let score = 1;
    if (t.topicoNorm === qNorm) score += 100;
    else if (t.topicoNorm.startsWith(qNorm)) score += 40;
    else if (t.topicoNorm.includes(qNorm)) score += 20;
    if (sameMat) score += 30;
    scored.push({ item: t, score });
  }

  scored.sort((a, b) => b.score - a.score || a.item.topico.localeCompare(b.item.topico, 'pt-BR'));
  return scored.slice(0, limit).map((s) => s.item);
}

/**
 * Anexa dropdown interativo de autocomplete a um <input> existente.
 * Usa mousedown com preventDefault() antes do blur para garantir clique confiável.
 */
export function attachEditalAutocomplete({
  inputEl,
  dropdownEl,
  getCatalog,
  getActiveMateria = () => '',
  onSelect = () => {},
  onFreeText = () => {},
  maxItems = 25
} = {}) {
  if (!inputEl || !dropdownEl) return { refresh() {}, close() {}, destroy() {} };

  let currentMatches = [];
  let activeIdx = -1;
  let isOpen = false;

  function close() {
    isOpen = false;
    activeIdx = -1;
    dropdownEl.classList.add('hidden');
    dropdownEl.innerHTML = '';
    inputEl.setAttribute('aria-expanded', 'false');
  }

  function selectMatch(match) {
    if (!match) return;
    inputEl.value = match.topico;
    close();
    onSelect(match);
  }

  function render() {
    const catalog = getCatalog ? getCatalog() : { topics: [] };
    const topics = catalog?.topics || [];
    const activeMat = getActiveMateria ? getActiveMateria() : '';
    const query = inputEl.value || '';
    const qNorm = normalizeSearchText(query);

    currentMatches = filterEditalTopics(topics, query, activeMat, maxItems);
    activeIdx = currentMatches.length > 0 ? 0 : -1;

    if (topics.length === 0) {
      close();
      return;
    }

    if (currentMatches.length === 0) {
      if (!qNorm) {
        close();
        return;
      }
      dropdownEl.innerHTML = `
        <div class="edital-ac-empty">
          Nenhum tópico encontrado no edital para "<strong>${escapeHtml(query.trim())}</strong>".
          <span>Você pode continuar digitando como tópico livre.</span>
        </div>
      `;
      dropdownEl.classList.remove('hidden');
      isOpen = true;
      inputEl.setAttribute('aria-expanded', 'true');
      return;
    }

    dropdownEl.innerHTML = currentMatches
      .map(
        (m, idx) => `
          <div
            class="edital-ac-item ${idx === activeIdx ? 'is-active' : ''}"
            role="option"
            aria-selected="${idx === activeIdx ? 'true' : 'false'}"
            data-ac-idx="${idx}"
          >
            <span class="edital-ac-topic">${escapeHtml(m.topico)}</span>
            <span class="edital-ac-subject">${escapeHtml(m.materia)}</span>
          </div>
        `
      )
      .join('');

    dropdownEl.classList.remove('hidden');
    isOpen = true;
    inputEl.setAttribute('aria-expanded', 'true');
  }

  function highlightIndex(nextIdx) {
    if (currentMatches.length === 0) return;
    activeIdx = (nextIdx + currentMatches.length) % currentMatches.length;
    dropdownEl.querySelectorAll('.edital-ac-item').forEach((el, idx) => {
      const active = idx === activeIdx;
      el.classList.toggle('is-active', active);
      el.setAttribute('aria-selected', active ? 'true' : 'false');
      if (active) el.scrollIntoView({ block: 'nearest' });
    });
  }

  // mousedown executa ANTES do blur, garantindo que o clique selecione sem fechar antes!
  const handleDropdownMouseDown = (e) => {
    const itemEl = e.target.closest('[data-ac-idx]');
    if (!itemEl) return;
    e.preventDefault();
    const idx = Number(itemEl.dataset.acIdx);
    const match = currentMatches[idx];
    if (match) selectMatch(match);
  };

  const handleInput = () => {
    render();
    const catalog = getCatalog ? getCatalog() : { topics: [] };
    const qNorm = normalizeSearchText(inputEl.value);
    const exact = (catalog?.topics || []).find((t) => t.topicoNorm === qNorm);
    if (exact) {
      onSelect(exact);
    } else {
      onFreeText(inputEl.value);
    }
  };

  const handleFocus = () => {
    render();
  };

  const handleBlur = () => {
    // Pequeno atraso de segurança para toques em mobile após mousedown
    setTimeout(() => {
      close();
    }, 120);
  };

  const handleKeyDown = (e) => {
    if (!isOpen) {
      if (e.key === 'ArrowDown') {
        render();
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      highlightIndex(activeIdx + 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      highlightIndex(activeIdx - 1);
    } else if (e.key === 'Enter' && activeIdx >= 0 && currentMatches[activeIdx]) {
      e.preventDefault();
      selectMatch(currentMatches[activeIdx]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  };

  dropdownEl.addEventListener('mousedown', handleDropdownMouseDown);
  inputEl.addEventListener('input', handleInput);
  inputEl.addEventListener('focus', handleFocus);
  inputEl.addEventListener('blur', handleBlur);
  inputEl.addEventListener('keydown', handleKeyDown);

  return {
    refresh: render,
    close,
    destroy() {
      dropdownEl.removeEventListener('mousedown', handleDropdownMouseDown);
      inputEl.removeEventListener('input', handleInput);
      inputEl.removeEventListener('focus', handleFocus);
      inputEl.removeEventListener('blur', handleBlur);
      inputEl.removeEventListener('keydown', handleKeyDown);
    }
  };
}
