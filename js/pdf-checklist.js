import { normalizeSyllabusTopicKey } from './planner.js';

const STORAGE_PREFIX = 'estudo_pdf_check_';

function sanitizeShortText(val, maxLen = 180) {
  const s = String(val ?? '').replace(/[\r\n\t]+/g, ' ').trim();
  if (!s) return '';
  // Bloqueia qualquer payload binário/base64 (data:application/pdf;base64,...)
  if (/^data:/i.test(s) || s.length > 2000) return '';
  return s.slice(0, maxLen);
}

export function sanitizePdfUrl(rawUrl) {
  const s = String(rawUrl ?? '').trim();
  if (!s || /^data:/i.test(s) || /^javascript:/i.test(s)) return '';
  if (s.length > 600) return '';
  try {
    const parsed = new URL(s);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

export function buildPdfCheckKey({ sigla = '', filtro = '', topico = '', bloco = '', structureMode = 'completo' } = {}) {
  const s = String(sigla || 'GER').trim().toUpperCase().slice(0, 12);
  const topicNorm = normalizeSyllabusTopicKey(filtro || topico || '');
  if (!topicNorm) return '';
  const blkClean = String(bloco || '').trim().toUpperCase();
  const isEnxuto = structureMode === 'enxuto' || !blkClean || blkClean === 'UNICO' || blkClean === 'ÚNICO' || blkClean === 'U';
  if (isEnxuto) {
    return `${s}::${topicNorm}`;
  }
  return `${s}::${topicNorm}::${blkClean}`;
}

export function normalizePdfCheckRecord(raw = {}) {
  const sigla = sanitizeShortText(raw.sigla || '', 16).toUpperCase();
  const materia = sanitizeShortText(raw.materia || '', 120);
  const topico = sanitizeShortText(raw.topico || raw.filtro || '', 220);
  const rawBloco = sanitizeShortText(raw.bloco || '', 16);
  const bloco = rawBloco || 'Único';
  const structureMode = raw.structureMode || (bloco === 'Único' ? 'enxuto' : 'completo');
  const key =
    sanitizeShortText(raw.key || '', 260) ||
    buildPdfCheckKey({ sigla, filtro: topico, bloco, structureMode });

  const totalPages = Math.max(0, Math.min(20000, Math.round(Number(raw.totalPages) || 0)));
  const rawCurrent = Math.max(0, Math.min(20000, Math.round(Number(raw.currentPage) || 0)));
  const currentPage = totalPages > 0 ? Math.min(totalPages, rawCurrent) : rawCurrent;

  const pdfUrl = sanitizePdfUrl(raw.pdfUrl || '');
  const pdfRef = sanitizeShortText(raw.pdfRef || '', 180);
  const pdfDone = Boolean(raw.pdfDone);
  const summaryDone = Boolean(raw.summaryDone);
  const questionsDone = Boolean(raw.questionsDone);
  const updatedAt = sanitizeShortText(raw.updatedAt || '', 40) || new Date().toISOString();

  return {
    key,
    sigla,
    materia,
    topico,
    bloco,
    pdfUrl,
    pdfRef,
    totalPages,
    currentPage,
    pdfDone,
    summaryDone,
    questionsDone,
    updatedAt,
    pendingSync: Boolean(raw.pendingSync)
  };
}

export function isPdfCheckEmpty(rec) {
  if (!rec) return true;
  return !(
    rec.pdfUrl ||
    rec.pdfRef ||
    Number(rec.totalPages) > 0 ||
    Number(rec.currentPage) > 0 ||
    rec.pdfDone ||
    rec.summaryDone ||
    rec.questionsDone
  );
}

export function computePdfCheckProgress(record) {
  if (!record || isPdfCheckEmpty(record)) {
    return {
      checksDone: 0,
      totalChecks: 3,
      pagePct: null,
      isComplete: false,
      hasLink: false,
      hasMeta: false,
      badgeLabel: 'PDF',
      tone: 'neutral'
    };
  }
  const checksDone =
    (record.pdfDone ? 1 : 0) +
    (record.summaryDone ? 1 : 0) +
    (record.questionsDone ? 1 : 0);
  const totalPages = Math.max(0, Number(record.totalPages) || 0);
  const currentPage = Math.max(0, Number(record.currentPage) || 0);
  const pagePct =
    totalPages > 0
      ? Math.min(100, Math.round((Math.min(totalPages, currentPage) / totalPages) * 100))
      : null;
  const isComplete = checksDone === 3;
  const hasLink = Boolean(record.pdfUrl);
  const hasMeta = Boolean(record.pdfUrl || record.pdfRef || totalPages > 0 || checksDone > 0);
  const tone = isComplete ? 'success' : checksDone >= 1 || (pagePct !== null && pagePct > 0) ? 'info' : 'neutral';
  const badgeLabel = isComplete
    ? '3/3 ✓'
    : checksDone > 0
      ? `${checksDone}/3`
      : pagePct !== null
        ? `${pagePct}%`
        : hasLink || record.pdfRef
          ? 'PDF •'
          : 'PDF';

  return {
    checksDone,
    totalChecks: 3,
    pagePct,
    isComplete,
    hasLink,
    hasMeta,
    badgeLabel,
    tone
  };
}

export function findPdfCheckRecord(map, { sigla = '', filtro = '', topico = '', bloco = '', structureMode = 'completo' } = {}) {
  if (!map || typeof map !== 'object') return null;
  const exactKey = buildPdfCheckKey({ sigla, filtro, topico, bloco, structureMode });
  if (exactKey && map[exactKey] && !isPdfCheckEmpty(map[exactKey])) {
    return map[exactKey];
  }
  // Fallback entre modo enxuto e completo para não perder metadados ao alternar estrutura
  const enxutoKey = buildPdfCheckKey({ sigla, filtro, topico, bloco: '', structureMode: 'enxuto' });
  if (enxutoKey && map[enxutoKey] && !isPdfCheckEmpty(map[enxutoKey])) {
    return map[enxutoKey];
  }
  if (structureMode === 'enxuto' && enxutoKey) {
    for (const candidateBlk of ['A', 'B', 'C']) {
      const k = `${enxutoKey}::${candidateBlk}`;
      if (map[k] && !isPdfCheckEmpty(map[k])) return map[k];
    }
  }
  return null;
}

export function loadPdfChecklistLocal(profileId = 'trt-rs') {
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${profileId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const clean = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (!v || typeof v !== 'object') continue;
      const norm = normalizePdfCheckRecord({ ...v, key: v.key || k });
      if (norm.key && !isPdfCheckEmpty(norm)) {
        clean[norm.key] = norm;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function savePdfChecklistLocal(map = {}, profileId = 'trt-rs') {
  const clean = {};
  for (const [k, v] of Object.entries(map || {})) {
    if (!v || typeof v !== 'object') continue;
    const norm = normalizePdfCheckRecord({ ...v, key: v.key || k });
    if (norm.key && !isPdfCheckEmpty(norm)) {
      clean[norm.key] = norm;
    }
  }
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${profileId}`, JSON.stringify(clean));
  } catch {
    // ignore storage quota errors
  }
  return clean;
}

export function mergePdfChecklistMaps(remoteEntries = [], localMap = {}) {
  const merged = {};
  for (const entry of Array.isArray(remoteEntries) ? remoteEntries : []) {
    const norm = normalizePdfCheckRecord({ ...entry, pendingSync: false });
    if (norm.key && !isPdfCheckEmpty(norm)) {
      merged[norm.key] = norm;
    }
  }
  for (const [k, localRec] of Object.entries(localMap || {})) {
    const norm = normalizePdfCheckRecord({ ...localRec, key: localRec.key || k });
    if (!norm.key || isPdfCheckEmpty(norm)) continue;
    const remote = merged[norm.key];
    if (!remote || norm.pendingSync || (norm.updatedAt && remote.updatedAt && norm.updatedAt > remote.updatedAt)) {
      merged[norm.key] = norm;
    }
  }
  return merged;
}

export function computePdfChecklistStats(map = {}, items = [], structureMode = 'completo') {
  let linkedCount = 0;
  let pdfDoneCount = 0;
  let summaryDoneCount = 0;
  let questionsDoneCount = 0;
  let fullyDoneCount = 0;

  const seenKeys = new Set();
  for (const item of items || []) {
    const rec = findPdfCheckRecord(map, {
      sigla: item.sigla,
      filtro: item.filtro,
      bloco: item.bloco,
      structureMode
    });
    if (!rec || seenKeys.has(rec.key)) continue;
    seenKeys.add(rec.key);
    if (rec.pdfUrl || rec.pdfRef || rec.totalPages > 0) linkedCount++;
    if (rec.pdfDone) pdfDoneCount++;
    if (rec.summaryDone) summaryDoneCount++;
    if (rec.questionsDone) questionsDoneCount++;
    if (rec.pdfDone && rec.summaryDone && rec.questionsDone) fullyDoneCount++;
  }

  return {
    totalTargets: (items || []).length,
    linkedCount,
    pdfDoneCount,
    summaryDoneCount,
    questionsDoneCount,
    fullyDoneCount
  };
}
