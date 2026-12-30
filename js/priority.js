/**
 * Modelo de priorização por incidência em prova (P1 / P2 / P3)
 * e helpers de cobertura, preset Delegado e persistência local por perfil.
 */

export const PRIORITY_LEVELS = {
  alta: {
    key: 'alta',
    code: 'P1',
    label: 'Alta (P1)',
    shortLabel: 'P1 · Alta',
    weight: 5,
    tone: 'danger',
    color: '#dc2626',
    order: 1
  },
  media: {
    key: 'media',
    code: 'P2',
    label: 'Média (P2)',
    shortLabel: 'P2 · Média',
    weight: 3,
    tone: 'info',
    color: '#2563eb',
    order: 2
  },
  baixa: {
    key: 'baixa',
    code: 'P3',
    label: 'Baixa (P3)',
    shortLabel: 'P3 · Baixa',
    weight: 1,
    tone: 'neutral',
    color: '#64748b',
    order: 3
  }
};

export const PRIORITY_ORDER = ['alta', 'media', 'baixa'];

const PRIORITY_META_PREFIX = 'estudo_priority_meta_';
const SORT_MODE_PREFIX = 'estudo_sort_mode_';
const NEW_FOCUS_PREFIX = 'estudo_new_focus_';

export function normalizePriority(raw, fallback = 'media') {
  if (raw === null || raw === undefined || raw === '') return fallback;
  if (typeof raw === 'number') {
    if (raw >= 5) return 'alta';
    if (raw <= 1) return 'baixa';
    return 'media';
  }
  const s = String(raw)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();

  if (!s) return fallback;
  if (s === 'alta' || s === 'high' || s === 'p1' || s === '1' || s === '5' || s === 'max' || s === 'critica') {
    return 'alta';
  }
  if (s === 'baixa' || s === 'low' || s === 'p3' || s === '3' || s === 'min' || s === 'acessoria') {
    return 'baixa';
  }
  if (s === 'media' || s === 'medium' || s === 'normal' || s === 'p2' || s === '2' || s === 'padrao') {
    return 'media';
  }
  return fallback;
}

export function priorityToWeight(raw) {
  return PRIORITY_LEVELS[normalizePriority(raw)].weight;
}

export function getPriorityInfo(raw) {
  return PRIORITY_LEVELS[normalizePriority(raw)];
}

export function normalizeOrigin(raw) {
  const s = String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
  if (!s) return '';
  if (s === 'novo' || s === 'new' || s === 'exclusivo' || s === 'estudo novo') return 'novo';
  if (s === 'comum' || s === 'common' || s === 'herdado' || s === 'base') return 'comum';
  if (s === 'parcial' || s === 'partial') return 'parcial';
  return '';
}

/**
 * Extrai marcadores opcionais de prioridade e origem de linhas do editor/lote:
 *   Ex.: "# Direito Penal [DP] (P1)" -> cleanText: "Direito Penal [DP]", priority: "alta"
 *   Ex.: "- Teoria do crime [alta] (Novo)" -> cleanText: "Teoria do crime", priority: "alta", origin: "novo"
 */
export function extractPriorityAndOriginMarkers(rawText) {
  let text = String(rawText || '').trim();
  let priority = null;
  let origin = '';

  const tokenRegex = /(?:\s|^)(?:\(([^()]{1,20})\)|\[([^\[\]]{1,20})\])(?=\s|$)/gi;
  const removals = [];
  let match;

  while ((match = tokenRegex.exec(text)) !== null) {
    const inner = String(match[1] ?? match[2] ?? '').trim();
    const norm = inner
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();

    if (/^(p1|alta|high|peso\s*5)$/.test(norm)) {
      priority = 'alta';
      removals.push(match[0]);
    } else if (/^(p2|media|medium|peso\s*3)$/.test(norm)) {
      priority = 'media';
      removals.push(match[0]);
    } else if (/^(p3|baixa|low|peso\s*1)$/.test(norm)) {
      priority = 'baixa';
      removals.push(match[0]);
    } else if (/^(novo|new|estudo novo)$/.test(norm)) {
      origin = 'novo';
      removals.push(match[0]);
    } else if (/^(comum|common)$/.test(norm)) {
      origin = 'comum';
      removals.push(match[0]);
    } else if (/^(parcial|partial)$/.test(norm)) {
      origin = 'parcial';
      removals.push(match[0]);
    }
  }

  if (removals.length > 0) {
    for (const r of removals) {
      text = text.replace(r, ' ');
    }
    text = text.replace(/\s+/g, ' ').trim();
  }

  return {
    cleanText: text,
    priority,
    origin
  };
}

export function normalizeMetaSubjectKey(raw) {
  return String(raw || '')
    .replace(/\s*\[[A-Za-z0-9/]{1,8}\]\s*$/, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

export function normalizeMetaTopicKey(raw) {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

function stripFiltroPrefix(normTopic) {
  return String(normTopic || '').replace(/^FILTRO\s*0*\d+\s*[-–:]\s*/, '').trim();
}

export function buildSubjectMetaKey(materia) {
  const k = normalizeMetaSubjectKey(materia);
  return k ? `subject::${k}` : '';
}

export function buildTopicMetaKey(materia, topico) {
  const sk = normalizeMetaSubjectKey(materia);
  const tk = normalizeMetaTopicKey(topico);
  return sk && tk ? `topic::${sk}::${tk}` : '';
}

export function buildTopicBaseMetaKey(materia, topico) {
  const sk = normalizeMetaSubjectKey(materia);
  const tk = stripFiltroPrefix(normalizeMetaTopicKey(topico));
  return sk && tk ? `topic::${sk}::${tk}` : '';
}

export function normalizePriorityMetaEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const type = raw.type === 'topic' || raw.topico ? 'topic' : 'subject';
  const materia = String(raw.materia || '').trim();
  const sigla = String(raw.sigla || '').trim().toUpperCase();
  const topico = type === 'topic' ? String(raw.topico || raw.filtro || '').trim() : '';
  const key =
    String(raw.key || '').trim() ||
    (type === 'topic' ? buildTopicMetaKey(materia, topico) : buildSubjectMetaKey(materia));
  if (!key) return null;

  const hasExplicitPriority =
    raw.priority !== undefined && raw.priority !== null && String(raw.priority).trim() !== '';
  const priority = hasExplicitPriority ? normalizePriority(raw.priority) : null;
  const weight = priority ? priorityToWeight(priority) : null;
  const origin = normalizeOrigin(raw.origin || raw.origemEdital || '');

  return {
    key,
    type,
    sigla,
    materia,
    topico,
    priority: priority || 'media',
    hasPriority: hasExplicitPriority,
    weight: weight || 3,
    origin,
    updatedAt: raw.updatedAt || raw.atualizadoEm || new Date().toISOString()
  };
}

export function resolveSubjectMeta(metaMap, materia, sigla = '') {
  const map = metaMap && typeof metaMap === 'object' ? metaMap : {};
  const exact = map[buildSubjectMetaKey(materia)];
  if (exact) {
    const info = getPriorityInfo(exact.priority);
    return {
      ...info,
      origin: normalizeOrigin(exact.origin),
      source: 'subject',
      entry: exact
    };
  }
  if (sigla) {
    const bySigla = map[buildSubjectMetaKey(sigla)];
    if (bySigla) {
      const info = getPriorityInfo(bySigla.priority);
      return {
        ...info,
        origin: normalizeOrigin(bySigla.origin),
        source: 'subject',
        entry: bySigla
      };
    }
  }
  return {
    ...PRIORITY_LEVELS.media,
    origin: '',
    source: 'default',
    entry: null
  };
}

export function resolveItemMeta(metaMap, item) {
  const map = metaMap && typeof metaMap === 'object' ? metaMap : {};
  const materia = item?.materiaRaw || item?.materia || item?.sigla || '';
  const topico = item?.filtro || item?.topico || '';

  const exactTopic = topico ? map[buildTopicMetaKey(materia, topico)] : null;
  const strippedTopic = !exactTopic && topico ? map[buildTopicBaseMetaKey(materia, topico)] : null;
  const topicEntry = exactTopic || strippedTopic || null;

  const subjectEntry =
    map[buildSubjectMetaKey(materia)] ||
    (item?.materia && map[buildSubjectMetaKey(item.materia)]) ||
    (item?.sigla && map[buildSubjectMetaKey(item.sigla)]) ||
    null;

  let priority = 'media';
  let source = 'default';
  if (topicEntry && topicEntry.hasPriority !== false && topicEntry.priority) {
    priority = normalizePriority(topicEntry.priority);
    source = 'topic';
  } else if (subjectEntry && subjectEntry.hasPriority !== false && subjectEntry.priority) {
    priority = normalizePriority(subjectEntry.priority);
    source = 'subject';
  }

  const origin = normalizeOrigin(topicEntry?.origin || subjectEntry?.origin || '');
  const info = getPriorityInfo(priority);

  return {
    ...info,
    origin,
    source,
    topicEntry,
    subjectEntry
  };
}

/**
 * Explicação transparente da regra de ordenação ponderada por incidência.
 */
export const PRIORITY_RULE_LEGEND = {
  title: 'Como a ordem ponderada é calculada',
  shortText:
    '1º Faixa de incidência do preset (P1 peso 5 · P2 peso 3 · P3 peso 1) → 2º Desempate por menor cobertura e maior taxa de erros → 3º Ordem original do edital.',
  steps: [
    '1º Faixa de incidência: P1 Alta (peso 5), P2 Média (peso 3) e P3 Baixa (peso 1).',
    '2º Desempate automático: menor cobertura (%) no Ciclo 1 e maior taxa de erros / menor aproveitamento.',
    '3º Ordem original do edital: intercalação equilibrada preservando a sequência das disciplinas.'
  ]
};

/**
 * Tabelas de pesos vinculadas ao concurso/perfil ativo.
 * Nunca apagam lançamentos nem alteram a área protegida BX:CF da planilha.
 */
const DELEGADO_RULES = {
  presetId: 'delegado',
  presetLabel: 'Carreira Policial / Delegado',
  hasSpecificRules: true,
  shortDescription:
    'Prioriza Direito Penal, Processo Penal, Constitucional, Administrativo e Legislação Penal Especial em P1 (peso 5), antes de disciplinas complementares (P2) e acessórias (P3).',
  p1Siglas: new Set(['DP', 'DPE', 'DPEN', 'DPP', 'DPROC', 'DC', 'DCO', 'DCON', 'DA', 'DAD', 'DADM', 'LPE', 'LSP']),
  p1Patterns: [
    /\bDIREITO PENAL\b/,
    /\bPENAL\b(?!.*PROCESS)/,
    /\bPROCESSUAL PENAL\b/,
    /\bPROCESSO PENAL\b/,
    /\bDIREITO CONSTITUCIONAL\b/,
    /\bCONSTITUCIONAL\b/,
    /\bDIREITO ADMINISTRATIVO\b/,
    /\bADMINISTRATIVO\b/,
    /\bLEGISLACAO PENAL ESPECIAL\b/,
    /\bLEIS PENAIS ESPECIAIS\b/,
    /\bPENAL EXTRAVAGANTE\b/,
    /\bLEGISLACAO EXTRAVAGANTE\b/
  ],
  p3Siglas: new Set(['LPO', 'LP', 'PORT', 'INF', 'TI', 'RLM', 'RL', 'MAT', 'ATU', 'ARQ', 'ETI', 'LC', 'CONT']),
  p3Patterns: [
    /\bPORTUGUES/,
    /\bLINGUA PORTUGUESA\b/,
    /\bINFORMATICA\b/,
    /\bRACIOCINIO LOGICO\b/,
    /\bMATEMATICA\b/,
    /\bATUALIDADES\b/,
    /\bARQUIVOLOGIA\b/,
    /\bETICA\b/,
    /\bADMINISTRACAO GERAL\b/,
    /\bADMINISTRACAO PUBLICA\b/,
    /\bCONTABILIDADE\b/,
    /\bECONOMIA\b/,
    /\bHISTORIA\b/,
    /\bGEOGRAFIA\b/,
    /\bESTATISTICA\b/,
    /\bLEGISLACAO CORRELATA\b/,
    /\bLEGISLACOES CORRELATAS\b/,
    /\bREDACAO\b/
  ]
};

const TRT_RULES = {
  presetId: 'trt',
  presetLabel: 'Tribunal Regional do Trabalho (TRT)',
  hasSpecificRules: true,
  shortDescription:
    'Prioriza Direito do Trabalho, Processo do Trabalho, Língua Portuguesa, Constitucional e Administrativo em P1 (peso 5), mantendo Civil/Processo Civil em P2 e disciplinas acessórias em P3.',
  p1Siglas: new Set(['DT', 'DTR', 'DTRAB', 'DPT', 'DPTR', 'LPO', 'LP', 'PORT', 'DC', 'DCO', 'DCON', 'DA', 'DAD', 'DADM']),
  p1Patterns: [
    /\bDIREITO DO TRABALHO\b/,
    /\bTRABALHO\b(?!.*PROCESS)/,
    /\bPROCESSUAL DO TRABALHO\b/,
    /\bPROCESSO DO TRABALHO\b/,
    /\bLINGUA PORTUGUESA\b/,
    /\bPORTUGUES/,
    /\bDIREITO CONSTITUCIONAL\b/,
    /\bCONSTITUCIONAL\b/,
    /\bDIREITO ADMINISTRATIVO\b/,
    /\bADMINISTRATIVO\b/
  ],
  p3Siglas: new Set(['RLM', 'RL', 'MAT', 'INF', 'TI', 'LC', 'ATU', 'ETI', 'ARQ', 'SUST', 'DH']),
  p3Patterns: [
    /\bRACIOCINIO LOGICO\b/,
    /\bMATEMATICA\b/,
    /\bINFORMATICA\b/,
    /\bLEGISLACAO CORRELATA\b/,
    /\bLEGISLACOES CORRELATAS\b/,
    /\bATUALIDADES\b/,
    /\bETICA\b/,
    /\bARQUIVOLOGIA\b/,
    /\bSUSTENTABILIDADE\b/,
    /\bACESSIBILIDADE\b/,
    /\bGESTAO\b/,
    /\bDIREITOS HUMANOS\b/
  ]
};

const NEUTRAL_RULES = {
  presetId: 'neutral',
  presetLabel: 'Preset neutro (editável)',
  hasSpecificRules: false,
  shortDescription:
    'Não há tabela de incidência pré-definida para este concurso. Todas as matérias iniciam em P2 · Média (peso 3) e podem ser ajustadas livremente na prévia antes de confirmar.',
  p1Siglas: new Set(),
  p1Patterns: [],
  p3Siglas: new Set(),
  p3Patterns: []
};

export function getProfileContestName(profileConfig = {}) {
  const title = String(profileConfig?.appTitle || '')
    .replace(/^Painel de Estudo\s*[—–\-:]\s*/i, '')
    .trim();
  if (title) return title;
  const id = String(profileConfig?.id || '').trim();
  if (!id) return 'Concurso ativo';
  if (id === 'trt-rs') return 'TRT RS';
  return id
    .split(/[-_]+/)
    .filter(Boolean)
    .map((w) => (w.length <= 3 ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1)))
    .join(' ');
}

/**
 * Resolve dinamicamente qual tabela de incidência corresponde ao perfil/concurso ativo.
 * Evita aplicar regras de Delegado em outros concursos e oferece fallback neutro editável.
 */
export function resolveContestPresetForProfile(profileConfig = {}) {
  const profileId = String(profileConfig?.id || '').trim().toLowerCase();
  const contestName = getProfileContestName(profileConfig);
  const explicit = String(profileConfig?.priorityPreset || '').trim().toLowerCase();

  const contextNorm = `${profileId} ${contestName} ${profileConfig?.appSubtitle || ''}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  let rules = NEUTRAL_RULES;
  if (explicit === 'trt' || explicit === 'trt-rs') {
    rules = TRT_RULES;
  } else if (explicit === 'delegado' || explicit === 'policial') {
    rules = DELEGADO_RULES;
  } else if (explicit === 'neutral' || explicit === 'neutro') {
    rules = NEUTRAL_RULES;
  } else if (
    profileId === 'trt-rs' ||
    /\b(trt|ajaj|tjaa|justica do trabalho|tribunal regional do trabalho)\b/.test(contextNorm)
  ) {
    rules = TRT_RULES;
  } else if (
    /\b(delegad[oa]|policia civil|policia federal|pc[\s-]?[a-z]{2}|delta)\b/.test(contextNorm)
  ) {
    rules = DELEGADO_RULES;
  }

  return {
    presetId: rules.presetId,
    presetLabel: rules.presetLabel,
    hasSpecificRules: rules.hasSpecificRules,
    shortDescription: rules.shortDescription,
    contestName,
    profileId: profileId || 'perfil-ativo',
    buttonLabel: 'Aplicar preset de incidência',
    buttonTooltip: rules.hasSpecificRules
      ? `Pré-visualizar e aplicar preset de incidência para ${contestName} (${rules.presetLabel}), sem apagar lançamentos nem alterar BX:CF`
      : `Abrir prévia editável de incidência para ${contestName} (fallback neutro — personalize P1/P2/P3 antes de confirmar)`,
    rules
  };
}

function classifySubjectWithRules(materia, sigla, rules) {
  if (!rules || !rules.hasSpecificRules) {
    return {
      priority: 'media',
      reason: 'Fallback neutro (peso 3 — editável)'
    };
  }
  const normName = normalizeMetaSubjectKey(materia);
  const normSigla = String(sigla || '').trim().toUpperCase();

  if (rules.p1Siglas.has(normSigla) || rules.p1Patterns.some((rx) => rx.test(normName))) {
    return {
      priority: 'alta',
      reason: `Núcleo de alta incidência (${rules.presetLabel})`
    };
  }
  if (rules.p3Siglas.has(normSigla) || rules.p3Patterns.some((rx) => rx.test(normName))) {
    return {
      priority: 'baixa',
      reason: `Disciplina acessória / menor peso (${rules.presetLabel})`
    };
  }
  return {
    priority: 'media',
    reason: `Complementar / peso intermediário (${rules.presetLabel})`
  };
}

export function classifySubjectPriorityForProfile(materia, sigla = '', profileConfig = {}) {
  const resolved = resolveContestPresetForProfile(profileConfig);
  return classifySubjectWithRules(materia, sigla, resolved.rules).priority;
}

/**
 * Monta o preset dinâmico para o perfil/concurso ativo, incluindo linhas de prévia
 * comparando prioridade atual vs. proposta antes de o usuário confirmar.
 */
export function buildProfileIncidencePreset(subjectsTree = [], profileConfig = {}, existingMetaMap = {}) {
  const preset = resolveContestPresetForProfile(profileConfig);
  const entries = [];
  const previewRows = [];
  let p1 = 0;
  let p2 = 0;
  let p3 = 0;
  let changedCount = 0;

  for (const subj of subjectsTree || []) {
    const materia = subj.materia || subj.materiaRaw || subj.sigla || '';
    const sigla = subj.sigla || '';
    if (!materia) continue;

    const currentMeta = resolveSubjectMeta(existingMetaMap, materia, sigla);
    let proposedPriority;
    let reason;

    if (preset.hasSpecificRules) {
      const classified = classifySubjectWithRules(materia, sigla, preset.rules);
      proposedPriority = classified.priority;
      reason = classified.reason;
    } else {
      // Fallback neutro: preserva edição manual prévia se existir, ou inicia em P2 (peso 3)
      proposedPriority = currentMeta.source === 'subject' ? currentMeta.key : 'media';
      reason =
        currentMeta.source === 'subject'
          ? 'Prioridade atual mantida (editável na prévia)'
          : 'Fallback neutro P2 · peso 3 (editável na prévia)';
    }

    const proposedInfo = getPriorityInfo(proposedPriority);
    if (proposedPriority === 'alta') p1++;
    else if (proposedPriority === 'baixa') p3++;
    else p2++;

    const changed = currentMeta.key !== proposedPriority || currentMeta.source === 'default';
    if (changed) changedCount++;

    const entry = normalizePriorityMetaEntry({
      type: 'subject',
      sigla,
      materia,
      priority: proposedPriority
    });
    if (entry) {
      entries.push(entry);
      previewRows.push({
        key: entry.key,
        sigla,
        materia,
        topicsCount: Array.isArray(subj.topics) ? subj.topics.length : Number(subj.totalTopics || 0),
        totalBlocks: Number(subj.totalBlocks || 0),
        currentPriority: currentMeta.key,
        currentCode: currentMeta.code,
        currentSource: currentMeta.source,
        proposedPriority,
        proposedCode: proposedInfo.code,
        proposedWeight: proposedInfo.weight,
        changed,
        reason
      });
    }
  }

  return {
    preset,
    entries,
    previewRows,
    summary: { p1, p2, p3, total: entries.length, changedCount }
  };
}

/**
 * Compatibilidade retroativa para chamadas diretas ao preset de Delegado.
 */
export function classifyDelegadoSubjectPriority(materia, sigla = '') {
  return classifySubjectWithRules(materia, sigla, DELEGADO_RULES).priority;
}

export function buildDelegadoIncidencePreset(subjectsTree = []) {
  return buildProfileIncidencePreset(subjectsTree, { id: 'delegado', priorityPreset: 'delegado' });
}

/**
 * Calcula cobertura, blocos restantes, horas estimadas e aproveitamento
 * agrupados por faixa de incidência (P1 Alta, P2 Média, P3 Baixa).
 */
export function computePriorityTierCoverage(eligibleItems = [], metaMap = {}, blockMinutes = 75) {
  const tierBuckets = {
    alta: {
      ...PRIORITY_LEVELS.alta,
      _topicsTotal: new Set(),
      _topicsStudied: new Set(),
      totalBlocks: 0,
      startedBlocks: 0,
      remainingBlocks: 0,
      totalQuestions: 0,
      acertosTotal: 0
    },
    media: {
      ...PRIORITY_LEVELS.media,
      _topicsTotal: new Set(),
      _topicsStudied: new Set(),
      totalBlocks: 0,
      startedBlocks: 0,
      remainingBlocks: 0,
      totalQuestions: 0,
      acertosTotal: 0
    },
    baixa: {
      ...PRIORITY_LEVELS.baixa,
      _topicsTotal: new Set(),
      _topicsStudied: new Set(),
      totalBlocks: 0,
      startedBlocks: 0,
      remainingBlocks: 0,
      totalQuestions: 0,
      acertosTotal: 0
    }
  };

  for (const item of eligibleItems || []) {
    const resolved = resolveItemMeta(metaMap, item);
    const bucket = tierBuckets[resolved.key] || tierBuckets.media;
    const topicUid = `${item.sigla || item.materia}::${item.filtro || item.rowNumber}`;

    bucket._topicsTotal.add(topicUid);
    bucket.totalBlocks += 1;

    const studied = (item.cycleCount || 0) > 0 || (item.totals?.total || 0) > 0;
    if (studied) {
      bucket._topicsStudied.add(topicUid);
      bucket.startedBlocks += 1;
    } else {
      bucket.remainingBlocks += 1;
    }

    const tot = Number(item.totals?.total) || 0;
    const acertos = (Number(item.totals?.seguros) || 0) + (Number(item.totals?.duvidas) || 0);
    bucket.totalQuestions += tot;
    bucket.acertosTotal += acertos;
  }

  const mins = Math.max(15, Number(blockMinutes) || 75);
  const tiers = PRIORITY_ORDER.map((key) => {
    const b = tierBuckets[key];
    const totalTopics = b._topicsTotal.size;
    const studiedTopics = b._topicsStudied.size;
    const remainingTopics = Math.max(0, totalTopics - studiedTopics);
    return {
      key: b.key,
      code: b.code,
      label: b.label,
      shortLabel: b.shortLabel,
      weight: b.weight,
      tone: b.tone,
      color: b.color,
      totalTopics,
      studiedTopics,
      remainingTopics,
      pctConcluido: totalTopics > 0 ? (studiedTopics / totalTopics) * 100 : 0,
      totalBlocks: b.totalBlocks,
      startedBlocks: b.startedBlocks,
      remainingBlocks: b.remainingBlocks,
      estimatedHours: (b.remainingBlocks * mins) / 60,
      totalQuestions: b.totalQuestions,
      aproveitamento: b.totalQuestions > 0 ? (b.acertosTotal / b.totalQuestions) * 100 : null
    };
  });

  const totalTopics = tiers.reduce((s, t) => s + t.totalTopics, 0);
  const studiedTopics = tiers.reduce((s, t) => s + t.studiedTopics, 0);
  const totalBlocks = tiers.reduce((s, t) => s + t.totalBlocks, 0);
  const remainingBlocks = tiers.reduce((s, t) => s + t.remainingBlocks, 0);

  return {
    tiers,
    totalTopics,
    studiedTopics,
    totalBlocks,
    remainingBlocks
  };
}

function resolveProfileId(profileId) {
  return profileId || (typeof window !== 'undefined' && window.ESTUDO_CONFIG?.id) || 'trt-rs';
}

export function loadPriorityMetaLocal(profileId) {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(`${PRIORITY_META_PREFIX}${resolveProfileId(profileId)}`);
    const parsed = raw ? JSON.parse(raw) : {};
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out = {};
    for (const [k, v] of Object.entries(parsed)) {
      const norm = normalizePriorityMetaEntry({ key: k, ...(v || {}) });
      if (norm) out[norm.key] = norm;
    }
    return out;
  } catch {
    return {};
  }
}

export function savePriorityMetaLocal(metaMap, profileId) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(
      `${PRIORITY_META_PREFIX}${resolveProfileId(profileId)}`,
      JSON.stringify(metaMap || {})
    );
  } catch {
    // ignore quota errors
  }
}

export function upsertLocalPriorityEntries(metaMap, entries = []) {
  const next = { ...(metaMap || {}) };
  for (const raw of entries || []) {
    const norm = normalizePriorityMetaEntry(raw);
    if (!norm) continue;
    const prev = next[norm.key];
    next[norm.key] = {
      ...(prev || {}),
      ...norm,
      // Preserva origin anterior se a nova entrada não especificou
      origin: norm.origin || prev?.origin || '',
      // Preserva prioridade anterior se nova entrada veio apenas para marcar origin
      priority: norm.hasPriority ? norm.priority : prev?.priority || norm.priority,
      weight: norm.hasPriority ? norm.weight : prev?.weight || norm.weight
    };
  }
  return next;
}

export function mergePriorityMetaMaps(remoteEntries = [], localMap = {}) {
  const merged = {};
  for (const raw of remoteEntries || []) {
    const norm = normalizePriorityMetaEntry(raw);
    if (norm) merged[norm.key] = norm;
  }
  for (const [k, v] of Object.entries(localMap || {})) {
    const norm = normalizePriorityMetaEntry({ key: k, ...(v || {}) });
    if (!norm) continue;
    const remote = merged[norm.key];
    if (!remote) {
      merged[norm.key] = norm;
    } else {
      const localTs = Date.parse(norm.updatedAt || '') || 0;
      const remoteTs = Date.parse(remote.updatedAt || '') || 0;
      merged[norm.key] = localTs >= remoteTs
        ? { ...remote, ...norm, origin: norm.origin || remote.origin || '' }
        : { ...norm, ...remote, origin: remote.origin || norm.origin || '' };
    }
  }
  return merged;
}

export function loadSortModeLocal(profileId) {
  try {
    if (typeof localStorage === 'undefined') return 'edital';
    const raw = localStorage.getItem(`${SORT_MODE_PREFIX}${resolveProfileId(profileId)}`);
    return raw === 'weighted' ? 'weighted' : 'edital';
  } catch {
    return 'edital';
  }
}

export function saveSortModeLocal(mode, profileId) {
  try {
    if (typeof localStorage === 'undefined') return;
    const clean = mode === 'weighted' ? 'weighted' : 'edital';
    localStorage.setItem(`${SORT_MODE_PREFIX}${resolveProfileId(profileId)}`, clean);
  } catch {
    // ignore
  }
}

export function loadNewStudyFocusLocal(profileId) {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(`${NEW_FOCUS_PREFIX}${resolveProfileId(profileId)}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.active) return null;
    return {
      active: true,
      label: String(parsed.label || 'Plano Estudo Novo'),
      newTopicKeys: Array.isArray(parsed.newTopicKeys) ? parsed.newTopicKeys : [],
      weakCommonKeys: Array.isArray(parsed.weakCommonKeys) ? parsed.weakCommonKeys : [],
      createdAt: parsed.createdAt || ''
    };
  } catch {
    return null;
  }
}

export function saveNewStudyFocusLocal(focus, profileId) {
  try {
    if (typeof localStorage === 'undefined') return;
    const key = `${NEW_FOCUS_PREFIX}${resolveProfileId(profileId)}`;
    if (!focus || !focus.active) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, JSON.stringify(focus));
    }
  } catch {
    // ignore
  }
}
