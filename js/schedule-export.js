/**
 * Exportação do Cronograma (Dia, Semana, Mês e Ano) em Excel (.xlsx) e PDF para impressão.
 *
 * - Gera arquivos .xlsx (OOXML válido em ZIP Store + CRC-32) 100% client-side, sem dependências externas.
 * - Gera visualização de impressão limpa (@media print, paisagem/retrato) sem menus ou botões.
 */

export const WEEKDAY_DEFS = [
  { key: 'seg', jsDay: 1, short: 'Seg', label: 'Segunda-feira' },
  { key: 'ter', jsDay: 2, short: 'Ter', label: 'Terça-feira' },
  { key: 'qua', jsDay: 3, short: 'Qua', label: 'Quarta-feira' },
  { key: 'qui', jsDay: 4, short: 'Qui', label: 'Quinta-feira' },
  { key: 'sex', jsDay: 5, short: 'Sex', label: 'Sexta-feira' },
  { key: 'sab', jsDay: 6, short: 'Sáb', label: 'Sábado' },
  { key: 'dom', jsDay: 0, short: 'Dom', label: 'Domingo' }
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
  const dd = String(dt.getDate()).padStart(2, '0');
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const yyyy = dt.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

function formatDateISOLocal(dt) {
  const dd = String(dt.getDate()).padStart(2, '0');
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const yyyy = dt.getFullYear();
  return `${yyyy}-${mm}-${dd}`;
}

function addDays(dt, offset) {
  const next = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + offset);
  return next;
}

function startOfWeekMonday(dt) {
  const day = dt.getDay(); // 0=Dom..6=Sab
  const diff = day === 0 ? -6 : 1 - day;
  return addDays(dt, diff);
}

function formatMinutesLabel(mins) {
  const total = Math.max(0, Math.round(Number(mins) || 0));
  if (total === 0) return '0 min';
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m} min`;
  if (m === 0) return `${h}h`;
  return `${h}h${String(m).padStart(2, '0')}`;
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

/**
 * Monta as linhas e metadados estruturados do cronograma para exportação em Excel e PDF.
 */
export function buildScheduleExportData({
  period = 'week',
  referenceDate = new Date(),
  sourceMode = 'auto', // 'auto' | 'custom' | 'course'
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
    rangeStart = ref;
    rangeEnd = ref;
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
      // Consolidação mensal (12 meses) mantendo cada disciplina/bloco do cronograma recorrente do aluno
      const year = ref.getFullYear();
      for (let m = 0; m < 12; m++) {
        const monthStart = new Date(year, m, 1);
        const monthEnd = new Date(year, m + 1, 0);
        // Conta quantas ocorrências de cada dia da semana existem no mês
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
          const totalQuestions = unitQuestions * occurrences;
          const daysShort = itemDays.map((k) => WEEKDAY_BY_KEY.get(k)?.short || k).join(', ');

          rows.push({
            dateIso: formatDateISOLocal(monthStart),
            dateBr: `${MONTH_NAMES[m].slice(0, 3)}/${year}`,
            dayLabel: `${occurrences} sessões (${daysShort})`,
            disciplina: String(item.disciplina || item.materia || '').trim(),
            topico: String(item.topico || item.conteudo || '').trim() || '—',
            bloco: formatBlockLabel(item.bloco, structureMode),
            minutes: totalMin,
            hours: Math.round((totalMin / 60) * 100) / 100,
            questionsGoal: totalQuestions,
            priority: formatPriorityLabel(item.priority),
            status: item.completed ? 'Concluído' : 'Planejado',
            notes: String(item.notes || '').trim()
          });
        }
      }
    } else {
      // Dia, Semana ou Mês: expansão dia a dia exata no calendário
      for (let d = new Date(rangeStart); d <= rangeEnd; d = addDays(d, 1)) {
        const wd = WEEKDAY_BY_JS.get(d.getDay());
        if (!wd) continue;
        for (const item of cleanCustom) {
          const itemDays = normalizeDaysList(item.days);
          if (!itemDays.includes(wd.key)) continue;
          const minutes = Math.max(5, Math.round(Number(item.minutes) || 60));
          const questionsGoal = Math.max(0, Math.round(Number(item.questionsGoal) || 0));
          rows.push({
            dateIso: formatDateISOLocal(d),
            dateBr: formatDateBRLocal(d),
            dayLabel: wd.short,
            disciplina: String(item.disciplina || item.materia || '').trim(),
            topico: String(item.topico || item.conteudo || '').trim() || '—',
            bloco: formatBlockLabel(item.bloco, structureMode),
            minutes,
            hours: Math.round((minutes / 60) * 100) / 100,
            questionsGoal,
            priority: formatPriorityLabel(item.priority),
            status: item.completed ? 'Concluído' : 'Planejado',
            notes: String(item.notes || '').trim()
          });
        }
      }
    }
  } else {
    // Fonte: Plano de Estudos do curso (state.weeks)
    const defaultBlockMin = Math.max(15, Number(goal?.goal?.blockMinutes) || 75);
    const goalStartDate = parseIsoOrDate(goal?.goal?.startDate || rangeStart);
    const flatSessions = [];

    for (const w of Array.isArray(weeks) ? weeks : []) {
      const weekOffset = Math.max(0, (Number(w.weekNum) || 1) - 1) * 7;
      for (const day of w.days || []) {
        const parsedDate = parseBrDateSafe(day.date) || addDays(goalStartDate, weekOffset + (Number(day.dayIndex) || 0));
        for (const s of day.sessions || []) {
          const act = String(s.activity || '').trim();
          if (!act && !s.checked && !(s.questionsNum > 0) && !(s.timeMinutes > 0)) continue;
          const blkMatch = act.match(/\(Bloco\s+([A-Z])\)/i);
          const cleanAct = act.replace(/\s*\(Bloco\s+[A-Z]\)\s*/i, '').trim();
          const parts = cleanAct.split(/\s*[-—–:]\s*/);
          const disciplina = parts.length > 1 ? parts[0].trim() : cleanAct || 'Estudo Geral';
          const topico = parts.length > 1 ? parts.slice(1).join(' — ').trim() : '—';
          const minutes = s.timeMinutes > 0 ? Math.round(s.timeMinutes) : defaultBlockMin;
          const questionsGoal = Number(s.questionsNum) > 0 ? Math.round(Number(s.questionsNum)) : 0;

          flatSessions.push({
            dateObj: parsedDate,
            dateIso: formatDateISOLocal(parsedDate),
            dateBr: formatDateBRLocal(parsedDate),
            dayLabel: `${w.label || `S${String(w.weekNum).padStart(2, '0')}`} · ${String(day.dayName || '').slice(0, 3)}`,
            disciplina,
            topico,
            bloco: formatBlockLabel(blkMatch ? blkMatch[1] : structureMode === 'enxuto' ? 'Único' : 'A', structureMode),
            minutes,
            hours: Math.round((minutes / 60) * 100) / 100,
            questionsGoal,
            priority: s.priorityCode ? formatPriorityLabel(s.priorityCode) : 'P2 · Média',
            status: s.checked ? 'Cumprida' : s.isSuggested ? 'Sugerida' : 'Pendente',
            notes: s.origin === 'novo' ? 'Tópico NOVO do edital' : ''
          });
        }
      }
    }

    const inRange = flatSessions.filter((r) => r.dateObj >= rangeStart && r.dateObj <= rangeEnd);
    const chosen =
      inRange.length > 0
        ? inRange
        : safePeriod === 'day'
          ? flatSessions.slice(0, 4)
          : safePeriod === 'week'
            ? flatSessions.slice(0, 21)
            : safePeriod === 'month'
              ? flatSessions.slice(0, 90)
              : flatSessions;

    for (const item of chosen) {
      const { dateObj: _omit, ...cleanRow } = item;
      rows.push(cleanRow);
    }
  }

  // Resumo por disciplina
  const bySubjectMap = new Map();
  let totalMinutes = 0;
  let totalQuestions = 0;
  let completedCount = 0;

  for (const r of rows) {
    totalMinutes += Number(r.minutes) || 0;
    totalQuestions += Number(r.questionsGoal) || 0;
    if (r.status === 'Concluído' || r.status === 'Cumprida') completedCount++;

    const subjKey = r.disciplina || 'Geral';
    const cur = bySubjectMap.get(subjKey) || { disciplina: subjKey, sessions: 0, minutes: 0, questions: 0 };
    cur.sessions += 1;
    cur.minutes += Number(r.minutes) || 0;
    cur.questions += Number(r.questionsGoal) || 0;
    bySubjectMap.set(subjKey, cur);
  }

  const bySubject = Array.from(bySubjectMap.values())
    .map((s) => ({
      ...s,
      hours: Math.round((s.minutes / 60) * 100) / 100
    }))
    .sort((a, b) => b.minutes - a.minutes || a.disciplina.localeCompare(b.disciplina, 'pt-BR'));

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
    bySubject
  };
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
  // Fallback para ambientes sem TextEncoder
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

    // Local File Header (30 bytes + filename)
    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    writeU32(lv, 0, 0x04034b50); // signature
    writeU16(lv, 4, 20); // version needed
    writeU16(lv, 6, 0x0800); // UTF-8 flag
    writeU16(lv, 8, 0); // method: STORE
    writeU16(lv, 10, 0); // mod time
    writeU16(lv, 12, 0x5421); // mod date
    writeU32(lv, 14, crc);
    writeU32(lv, 18, size);
    writeU32(lv, 22, size);
    writeU16(lv, 26, nameBytes.length);
    writeU16(lv, 28, 0);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, dataBytes);

    // Central Directory Header (46 bytes + filename)
    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    writeU32(cv, 0, 0x02014b50); // signature
    writeU16(cv, 4, 20); // version made by
    writeU16(cv, 6, 20); // version needed
    writeU16(cv, 8, 0x0800); // UTF-8 flag
    writeU16(cv, 10, 0); // method: STORE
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

function buildWorksheetXml(sheetRows, colWidths = []) {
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
            return buildCellXml(rowNum, cIdx, c.v, c.s || r.style || 0);
          }
          return buildCellXml(rowNum, cIdx, c, r.style || 0);
        })
        .join('');
      const htAttr = r.height ? ` ht="${r.height}" customHeight="1"` : '';
      return `<row r="${rowNum}"${htAttr}>${cells}</row>`;
    })
    .join('');

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  ${colsXml}
  <sheetData>${rowsXml}</sheetData>
</worksheet>`;
}

/**
 * Gera um arquivo .xlsx (Uint8Array) válido a partir dos dados de exportação do cronograma.
 */
export function generateScheduleXlsxUint8Array(exportData) {
  const meta = exportData?.meta || {};
  const rows = exportData?.rows || [];
  const bySubject = exportData?.bySubject || [];

  // Estilos:
  // 0 = Normal, 1 = Título (negrito 13pt verde-escuro), 2 = Subtítulo/Meta (cinza itálico),
  // 3 = Cabeçalho Tabela (fundo #0F2E1F, texto branco negrito), 4 = Célula normal c/ borda,
  // 5 = Numérico decimal (0.00) c/ borda, 6 = Totalizador (fundo suave negrito)
  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="4">
    <font><sz val="10"/><name val="Calibri"/><color rgb="FF1E293B"/></font>
    <font><b/><sz val="13"/><name val="Calibri"/><color rgb="FF0F2E1F"/></font>
    <font><i/><sz val="10"/><name val="Calibri"/><color rgb="FF475569"/></font>
    <font><b/><sz val="10"/><name val="Calibri"/><color rgb="FFFFFFFF"/></font>
  </fonts>
  <fills count="4">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF0F2E1F"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFE2E8F0"/></left>
      <right style="thin"><color rgb="FFE2E8F0"/></right>
      <top style="thin"><color rgb="FFE2E8F0"/></top>
      <bottom style="thin"><color rgb="FFE2E8F0"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="7">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
    <xf numFmtId="0" fontId="3" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"/>
    <xf numFmtId="2" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>
    <xf numFmtId="0" fontId="1" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
  </cellXfs>
</styleSheet>`;

  const sheet1Rows = [
    { height: 24, style: 1, cells: [`Estudo - Aprovação · Cronograma (${meta.periodLabel || 'Período'})`] },
    {
      style: 2,
      cells: [
        `Aluno(a): ${meta.studentName || '—'}  |  Curso: ${meta.courseName || '—'}  |  Período: ${meta.periodTitle || '—'}`
      ]
    },
    {
      style: 2,
      cells: [
        `Fonte: ${meta.sourceLabel || 'Cronograma'}  |  Estrutura: ${meta.structureLabel || '—'}  |  Gerado em: ${meta.generatedAt || ''}`
      ]
    },
    { cells: [] },
    {
      height: 22,
      style: 3,
      cells: [
        'Data / Período',
        'Dia / Cadência',
        'Disciplina',
        'Tópico / Conteúdo',
        'Bloco',
        'Duração (min)',
        'Horas',
        'Meta de Questões',
        'Prioridade',
        'Status',
        'Observação'
      ]
    }
  ];

  if (rows.length === 0) {
    sheet1Rows.push({
      style: 4,
      cells: ['—', '—', 'Nenhum item planejado para este período', '—', '—', 0, 0, 0, '—', '—', '']
    });
  } else {
    for (const r of rows) {
      sheet1Rows.push({
        style: 4,
        cells: [
          r.dateBr,
          r.dayLabel,
          r.disciplina,
          r.topico,
          r.bloco,
          { v: Number(r.minutes) || 0, s: 4 },
          { v: Number(r.hours) || 0, s: 5 },
          { v: Number(r.questionsGoal) || 0, s: 4 },
          r.priority,
          r.status,
          r.notes || ''
        ]
      });
    }
    sheet1Rows.push({
      height: 22,
      style: 6,
      cells: [
        'TOTAL',
        `${rows.length} bloco(s)`,
        '',
        '',
        '',
        { v: Number(meta.totalMinutes) || 0, s: 6 },
        { v: Number(meta.totalHours) || 0, s: 6 },
        { v: Number(meta.totalQuestions) || 0, s: 6 },
        '',
        `${meta.completedCount || 0} concluído(s)`,
        ''
      ]
    });
  }

  const sheet2Rows = [
    { height: 24, style: 1, cells: [`Resumo do Cronograma — ${meta.periodTitle || ''}`] },
    { style: 2, cells: [`Aluno(a): ${meta.studentName || '—'}  |  Curso: ${meta.courseName || '—'}`] },
    { cells: [] },
    { height: 22, style: 3, cells: ['Indicador', 'Valor'] },
    { style: 4, cells: ['Período exportado', meta.periodTitle || '—'] },
    { style: 4, cells: ['Total de sessões / blocos', Number(meta.totalRows) || 0] },
    { style: 4, cells: ['Carga total (minutos)', Number(meta.totalMinutes) || 0] },
    { style: 4, cells: ['Carga total (horas)', { v: Number(meta.totalHours) || 0, s: 5 }] },
    { style: 4, cells: ['Meta total de questões', Number(meta.totalQuestions) || 0] },
    { cells: [] },
    { height: 22, style: 3, cells: ['Disciplina', 'Blocos / Sessões', 'Minutos', 'Horas', 'Meta de Questões'] }
  ];

  for (const s of bySubject) {
    sheet2Rows.push({
      style: 4,
      cells: [
        s.disciplina,
        s.sessions,
        s.minutes,
        { v: Number(s.hours) || 0, s: 5 },
        s.questions
      ]
    });
  }

  const sheet1Xml = buildWorksheetXml(sheet1Rows, [15, 20, 26, 36, 16, 14, 10, 16, 13, 13, 26]);
  const sheet2Xml = buildWorksheetXml(sheet2Rows, [32, 18, 14, 12, 18]);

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
    <sheet name="Cronograma" sheetId="1" r:id="rId1"/>
    <sheet name="Resumo" sheetId="2" r:id="rId2"/>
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
    { name: 'xl/styles.xml', data: stylesXml },
    { name: 'xl/worksheets/sheet1.xml', data: sheet1Xml },
    { name: 'xl/worksheets/sheet2.xml', data: sheet2Xml }
  ]);
}

export function downloadScheduleXlsx(exportData) {
  const bytes = generateScheduleXlsxUint8Array(exportData);
  const blob = new Blob([bytes], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
  const slug = String(exportData?.meta?.profileId || 'estudo').replace(/[^a-z0-9-_]+/gi, '-');
  const periodSlug = String(exportData?.meta?.period || 'semana');
  const dateTag = exportData?.meta?.rangeStartIso || new Date().toISOString().slice(0, 10);
  const filename = `cronograma-${slug}-${periodSlug}-${dateTag}.xlsx`;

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

/* ==================== Visualização Limpa para Impressão / PDF ==================== */

export function buildSchedulePrintHtml(exportData, { orientation = 'landscape' } = {}) {
  const meta = exportData?.meta || {};
  const rows = exportData?.rows || [];
  const bySubject = exportData?.bySubject || [];

  const rowsHtml =
    rows.length === 0
      ? `<tr><td colspan="9" style="text-align:center;padding:18px;color:#64748b;">Nenhum item de cronograma encontrado para este período.</td></tr>`
      : rows
          .map(
            (r) => `
          <tr>
            <td class="col-nowrap">${escapeHtml(r.dateBr)}</td>
            <td class="col-nowrap">${escapeHtml(r.dayLabel)}</td>
            <td><strong>${escapeHtml(r.disciplina)}</strong></td>
            <td>${escapeHtml(r.topico)}</td>
            <td class="col-nowrap">${escapeHtml(r.bloco)}</td>
            <td class="col-num">${escapeHtml(formatMinutesLabel(r.minutes))}</td>
            <td class="col-num">${r.questionsGoal > 0 ? escapeHtml(String(r.questionsGoal)) : '—'}</td>
            <td class="col-nowrap">${escapeHtml(r.priority)}</td>
            <td>${escapeHtml(r.status)}${r.notes ? ` · ${escapeHtml(r.notes)}` : ''}</td>
          </tr>
        `
          )
          .join('');

  const summaryRowsHtml = bySubject
    .map(
      (s) => `
        <tr>
          <td><strong>${escapeHtml(s.disciplina)}</strong></td>
          <td class="col-num">${s.sessions}</td>
          <td class="col-num">${escapeHtml(formatMinutesLabel(s.minutes))} (${s.hours.toFixed(1).replace('.', ',')}h)</td>
          <td class="col-num">${s.questions > 0 ? s.questions : '—'}</td>
        </tr>
      `
    )
    .join('');

  return `
    <article class="sched-print-doc is-${orientation === 'portrait' ? 'portrait' : 'landscape'}">
      <header class="sched-print-header">
        <div>
          <div class="sched-print-kicker">Estudo - Aprovação · Cronograma para Impressão</div>
          <h1 class="sched-print-title">${escapeHtml(meta.courseName || 'Plano de Estudos')} — ${escapeHtml(meta.periodLabel || '')}</h1>
          <p class="sched-print-sub">
            <strong>Estudante:</strong> ${escapeHtml(meta.studentName || '—')} ·
            <strong>Período:</strong> ${escapeHtml(meta.periodTitle || '—')} ·
            <strong>Estrutura:</strong> ${escapeHtml(meta.structureLabel || '—')}
          </p>
        </div>
        <div class="sched-print-meta-right">
          <span>${escapeHtml(meta.sourceLabel || '')}</span>
          <small>Emitido em ${escapeHtml(meta.generatedAt || '')}</small>
        </div>
      </header>

      <section class="sched-print-kpis">
        <div class="sched-print-kpi">
          <span>Blocos / Sessões</span>
          <strong>${meta.totalRows || 0}</strong>
        </div>
        <div class="sched-print-kpi">
          <span>Carga Total</span>
          <strong>${escapeHtml(formatMinutesLabel(meta.totalMinutes || 0))} (${(meta.totalHours || 0).toFixed(1).replace('.', ',')}h)</strong>
        </div>
        <div class="sched-print-kpi">
          <span>Meta de Questões</span>
          <strong>${meta.totalQuestions || 0}</strong>
        </div>
        <div class="sched-print-kpi">
          <span>Disciplinas</span>
          <strong>${bySubject.length}</strong>
        </div>
      </section>

      <section class="sched-print-section">
        <h2>Grade do Cronograma (${escapeHtml(meta.periodTitle || '')})</h2>
        <table class="sched-print-table">
          <thead>
            <tr>
              <th>Data / Mês</th>
              <th>Dia / Cadência</th>
              <th>Disciplina</th>
              <th>Tópico / Conteúdo</th>
              <th>Bloco</th>
              <th class="col-num">Tempo</th>
              <th class="col-num">Questões</th>
              <th>Prioridade</th>
              <th>Status / Obs.</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </section>

      ${
        bySubject.length > 0
          ? `
        <section class="sched-print-section sched-print-summary-block">
          <h2>Resumo por Disciplina</h2>
          <table class="sched-print-table sched-print-table-compact">
            <thead>
              <tr>
                <th>Disciplina</th>
                <th class="col-num">Sessões / Blocos</th>
                <th class="col-num">Carga Total</th>
                <th class="col-num">Meta de Questões</th>
              </tr>
            </thead>
            <tbody>${summaryRowsHtml}</tbody>
          </table>
        </section>
      `
          : ''
      }
    </article>
  `;
}

export function triggerSchedulePdfPrint(exportData, { orientation = 'landscape', paperSize = 'A4' } = {}) {
  const root = document.getElementById('pdf-print-root');
  if (!root) return false;

  const safeOrientation = orientation === 'portrait' ? 'portrait' : 'landscape';
  const paper = paperSize === 'Letter' ? 'letter' : 'A4';

  root.innerHTML = buildSchedulePrintHtml(exportData, { orientation: safeOrientation });

  let pageStyle = document.getElementById('pdf-dynamic-page-style');
  if (!pageStyle) {
    pageStyle = document.createElement('style');
    pageStyle.id = 'pdf-dynamic-page-style';
    document.head.appendChild(pageStyle);
  }
  pageStyle.textContent = `@media print { @page { size: ${paper} ${safeOrientation}; margin: 10mm 11mm; } }`;

  const prevTitle = document.title;
  const slug = String(exportData?.meta?.profileId || 'estudo').replace(/[^a-z0-9-_]+/gi, '-');
  const periodSlug = String(exportData?.meta?.period || 'semana');
  const dateTag = exportData?.meta?.rangeStartIso || new Date().toISOString().slice(0, 10);
  document.title = `Cronograma-${slug}-${periodSlug}-${dateTag}`;
  document.body.classList.add('is-printing-mentorship-pdf');

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    document.title = prevTitle;
    document.body.classList.remove('is-printing-mentorship-pdf');
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);

  setTimeout(() => {
    try {
      window.print();
    } finally {
      setTimeout(cleanup, 1200);
    }
  }, 120);

  return true;
}
