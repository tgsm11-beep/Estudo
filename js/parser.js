/**
 * RFC-4180 CSV parser + parsers especializados para todas as abas da planilha TRT RS.
 */

export const SUBJECT_META = [
  { key: 'DIREITO CONSTITUCIONAL', sigla: 'DCO', label: 'Direito Constitucional', group: 'Específicas' },
  { key: 'DIREITO ADMINISTRATIVO', sigla: 'DAD', label: 'Direito Administrativo', group: 'Específicas' },
  { key: 'DIREITO DO TRABALHO', sigla: 'DT', label: 'Direito do Trabalho', group: 'Específicas' },
  { key: 'DIREITO PROCESSUAL DO TRABALHO', sigla: 'DPT', label: 'Direito Processual do Trabalho', group: 'Específicas' },
  { key: 'DIREITO CIVIL', sigla: 'DCI', label: 'Direito Civil', group: 'Específicas' },
  { key: 'DIREITO PROCESSUAL CIVIL', sigla: 'DPCI', label: 'Direito Processual Civil', group: 'Específicas' },
  { key: 'ADMINISTRAÇÃO GERAL E GESTÃO DE PESSOAS', sigla: 'AG/GP', label: 'Adm. Geral e Gestão de Pessoas', group: 'Específicas' },
  { key: 'PORTUGUÊS', sigla: 'LPO', label: 'Língua Portuguesa', group: 'Básicas' },
  { key: 'LEGISLAÇÕES CORRELATAS', sigla: 'LC', label: 'Legislações Correlatas', group: 'Básicas' },
  { key: 'RACIOCÍNIO LÓGICO MATEMÁTICO', sigla: 'RLM', label: 'Raciocínio Lógico Matemático', group: 'Básicas' },
  { key: 'INFORMÁTICA', sigla: 'INF', label: 'Informática', group: 'Básicas' }
];

export function normalizeText(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

export function matchSubjectMeta(rawName) {
  const rawStr = String(rawName || '').trim();
  const explicitMatch = rawStr.match(/^(.+?)\s*\[([A-Za-z0-9/]{1,8})\]\s*$/);
  const cleanName = explicitMatch ? explicitMatch[1].trim() : rawStr;
  const explicitSigla = explicitMatch ? explicitMatch[2].toUpperCase() : null;

  const norm = normalizeText(cleanName);
  if (!norm) return null;
  for (const meta of SUBJECT_META) {
    const metaNorm = normalizeText(meta.key);
    const labelNorm = normalizeText(meta.label);
    if (norm === metaNorm || norm === labelNorm) {
      return explicitSigla ? { ...meta, sigla: explicitSigla, label: cleanName } : meta;
    }
    if (norm.includes('PORTUGUES') && meta.sigla === 'LPO') return explicitSigla ? { ...meta, sigla: explicitSigla } : meta;
    if (norm.includes('ADMINISTRACAO GERAL') && meta.sigla === 'AG/GP') return explicitSigla ? { ...meta, sigla: explicitSigla } : meta;
    if (norm.includes('LEGISLAC') && meta.sigla === 'LC') return explicitSigla ? { ...meta, sigla: explicitSigla } : meta;
    if (norm.includes('RACIOCINIO') && meta.sigla === 'RLM') return explicitSigla ? { ...meta, sigla: explicitSigla } : meta;
    if (norm.includes('INFORMATICA') && meta.sigla === 'INF') return explicitSigla ? { ...meta, sigla: explicitSigla } : meta;
  }

  if (explicitSigla) {
    return {
      key: cleanName,
      sigla: explicitSigla,
      label: cleanName,
      group: 'Específicas'
    };
  }

  const EXTRA_SUBJECTS = [
    { match: 'ELEITORAL', sigla: 'DEL', group: 'Específicas' },
    { match: 'TRIBUTARIO', sigla: 'DTR', group: 'Específicas' },
    { match: 'PROCESSUAL PENAL', sigla: 'DPP', group: 'Específicas' },
    { match: 'PENAL', sigla: 'DPE', group: 'Específicas' },
    { match: 'PREVIDENCIARIO', sigla: 'DPV', group: 'Específicas' },
    { match: 'EMPRESARIAL', sigla: 'DEM', group: 'Específicas' },
    { match: 'AMBIENTAL', sigla: 'DAM', group: 'Específicas' },
    { match: 'DIREITOS HUMANOS', sigla: 'DHU', group: 'Básicas' },
    { match: 'CONTABILIDADE PUBLICA', sigla: 'CPU', group: 'Específicas' },
    { match: 'CONTABILIDADE', sigla: 'CON', group: 'Específicas' },
    { match: 'ORCAMENT', sigla: 'AFO', group: 'Específicas' },
    { match: 'FINANCEIRO', sigla: 'DFI', group: 'Específicas' },
    { match: 'ESTATISTICA', sigla: 'EST', group: 'Básicas' },
    { match: 'MATEMATICA', sigla: 'MAT', group: 'Básicas' },
    { match: 'ETICA', sigla: 'ETI', group: 'Básicas' },
    { match: 'ATUALIDADES', sigla: 'ATU', group: 'Básicas' },
    { match: 'REGIMENTO INTERNO', sigla: 'RI', group: 'Específicas' },
    { match: 'ECONOMIA', sigla: 'ECO', group: 'Específicas' },
    { match: 'AUDITORIA', sigla: 'AUD', group: 'Específicas' },
    { match: 'ADMINISTRACAO PUBLICA', sigla: 'APU', group: 'Específicas' },
    { match: 'GESTAO DE PESSOAS', sigla: 'GPE', group: 'Específicas' },
    { match: 'ARQUIVOLOGIA', sigla: 'ARQ', group: 'Básicas' }
  ];

  for (const ex of EXTRA_SUBJECTS) {
    if (norm.includes(ex.match)) {
      return {
        key: rawName.trim(),
        sigla: ex.sigla,
        label: rawName.trim(),
        group: ex.group
      };
    }
  }

  // Gera sigla distinta a partir das palavras significativas (ignora preposições)
  const stopWords = new Set(['DE', 'DA', 'DO', 'DAS', 'DOS', 'E', 'EM', 'A', 'O', 'AS', 'OS', 'NO', 'NA', 'PARA', 'COM']);
  const words = norm.replace(/[^A-Z0-9 ]/g, ' ').split(/\s+/).filter((w) => w && !stopWords.has(w));
  let sigla = '';
  if (words.length >= 2) {
    sigla = words[0][0] + words.slice(1).map((w) => w.slice(0, 2)).join('').slice(0, 3);
  } else if (words.length === 1) {
    sigla = words[0].slice(0, 4);
  } else {
    sigla = norm.slice(0, 4) || 'MAT';
  }

  return {
    key: rawName.trim(),
    sigla: sigla.slice(0, 5),
    label: rawName.trim(),
    group: 'Específicas'
  };
}

export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

export const SHEET_ERROR_TOKEN_RE = /^#(ERROR!|REF!|DIV\/0!|VALUE!|N\/A|NAME\?|NUM!|NULL!|LOADING\.\.\.)$/i;

export function isSheetErrorToken(val) {
  if (val === null || val === undefined) return false;
  return SHEET_ERROR_TOKEN_RE.test(String(val).trim());
}

export function sanitizeCellText(val) {
  if (val === null || val === undefined) return '';
  const s = String(val).trim();
  if (!s || isSheetErrorToken(s)) return '';
  return s;
}

export function parseNumberBR(val) {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  if (!s || isSheetErrorToken(s)) return null;
  const cleaned = s.replace(/\./g, '').replace(',', '.').replace('%', '').trim();
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

export function parseIntBR(val) {
  const n = parseNumberBR(val);
  return n === null ? 0 : Math.round(n);
}

/**
 * Faz parse de datas brasileiras como "10/07/2026", "05/10/2026" ou datas múltiplas como "15,19, 25/10".
 */
export function parseDateBR(raw, fallbackYear = 2026) {
  if (!raw) return null;
  const s = sanitizeCellText(raw);
  if (!s) return null;

  // 1) Datas completas DD/MM/AAAA (pega a mais recente se houver várias)
  const fullMatches = [...s.matchAll(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})/g)];
  if (fullMatches.length > 0) {
    let latest = null;
    for (const m of fullMatches) {
      const day = Number(m[1]);
      const month = Number(m[2]);
      let year = Number(m[3]);
      if (year < 100) year += 2000;
      if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
        const d = new Date(year, month - 1, day);
        if (!latest || d > latest) latest = d;
      }
    }
    if (latest) return latest;
  }

  // 2) Datas curtas DD/MM (ex: "15,19, 25/10" -> 25/10/2026)
  const shortMatches = [...s.matchAll(/(\d{1,2})\/(\d{1,2})/g)];
  if (shortMatches.length > 0) {
    const last = shortMatches[shortMatches.length - 1];
    const day = Number(last[1]);
    const month = Number(last[2]);
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
      return new Date(fallbackYear, month - 1, day);
    }
  }

  // 3) ISO YYYY-MM-DD
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    return new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
  }
  return null;
}

export function formatDateBR(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '';
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

export function normalizeBloco(raw) {
  const s = sanitizeCellText(raw);
  const m = s.match(/bloco[\s\-–]*([A-C])/i);
  if (m) return m[1].toUpperCase();
  if (/^[ABC]$/i.test(s)) return s.toUpperCase();
  return s || '';
}

export function colIndexToLetter(index) {
  let n = index;
  let result = '';
  while (n >= 0) {
    result = String.fromCharCode((n % 26) + 65) + result;
    n = Math.floor(n / 26) - 1;
  }
  return result;
}

export function parseInicio(csvText) {
  const rows = parseCsv(csvText || '');
  const info = {
    studentName: '',
    examTitle: '',
    examDate: '',
    controlType: '',
    sheetTotals: null
  };

  for (const r of rows) {
    for (let c = 0; c < r.length; c++) {
      const cell = sanitizeCellText(r[c]);
      const norm = normalizeText(cell);
      if (
        norm.startsWith('NOME DO MENTORANDO') ||
        norm.startsWith('MENTORANDO:') ||
        norm.startsWith('ESTUDANTE:')
      ) {
        for (let k = c + 1; k < r.length; k++) {
          const val = sanitizeCellText(r[k]);
          if (val) {
            info.studentName = val;
            break;
          }
        }
      } else if (norm.startsWith('CONCURSO:')) {
        for (let k = c + 1; k < Math.min(r.length, c + 6); k++) {
          const val = sanitizeCellText(r[k]);
          if (val && !normalizeText(val).includes('DATA')) {
            info.examTitle = val;
            break;
          }
        }
      } else if (norm.startsWith('DATA DA SUA PROVA')) {
        for (let k = c + 1; k < Math.min(r.length, c + 4); k++) {
          const val = sanitizeCellText(r[k]);
          if (val && !normalizeText(val).includes('FALTAM')) {
            info.examDate = val;
            break;
          }
        }
      } else if (norm.startsWith('CONTROLE DE RESULTADOS')) {
        info.controlType = cell.replace(/\s+/g, ' ').trim();
      } else if (norm === 'QUESTOES RESOLVIDAS') {
        const total = parseIntBR(r[c + 1]);
        const acertos = parseIntBR(r[c + 3]);
        const erros = parseIntBR(r[c + 5]);
        if (total > 0) {
          info.sheetTotals = { total, acertos, erros };
        }
      }
    }
  }
  return info;
}

/**
 * Detecta dinamicamente os blocos de ciclos na linha 4 de "Registro de Questões"
 * (encerrando antes da faixa de consolidação BX:CF / "ÁREA PROTEGIDA").
 * Mantém fallback para config.cycles quando o cabeçalho não seguir o padrão esperado.
 */
export function detectRegistroCycleColumns(rows, fallbackCycles = []) {
  const headerRow3 = rows[2] || [];
  const headerRow4 = rows[3] || [];
  if (headerRow4.length < 10) return fallbackCycles;

  // Localiza início da matriz final BX:CF (padrão col 75 = BX)
  let stopBeforeCol = Math.min(headerRow4.length, 75);
  for (let c = 10; c < Math.min(headerRow4.length, 90); c++) {
    const h3 = normalizeText(sanitizeCellText(headerRow3[c]));
    const h4 = normalizeText(sanitizeCellText(headerRow4[c]));
    if (
      h3.includes('NAO FACA NENHUMA ALTERACAO') ||
      h4.includes('AREA PROTEGIDA')
    ) {
      stopBeforeCol = c;
      break;
    }
  }

  const detected = [];
  for (let col = 4; col <= stopBeforeCol - 5; col++) {
    const h0 = normalizeText(sanitizeCellText(headerRow4[col]));
    if (h0 !== 'DATA') continue;

    let segCol = -1;
    let duvCol = -1;
    let errCol = -1;
    for (let k = 1; k <= 6 && col + k < stopBeforeCol; k++) {
      const hk = normalizeText(sanitizeCellText(headerRow4[col + k]));
      if (!hk) continue;
      if (segCol === -1 && (hk.includes('SEGURO') || (hk.includes('ACERTO') && !hk.includes('DUVIDA')))) {
        segCol = col + k;
      } else if (duvCol === -1 && hk.includes('DUVIDA')) {
        duvCol = col + k;
      } else if (errCol === -1 && hk.includes('ERRO')) {
        errCol = col + k;
      }
    }

    if (segCol !== -1 && duvCol !== -1 && errCol !== -1) {
      detected.push({
        num: detected.length + 1,
        startCol: col,
        segCol,
        duvCol,
        errCol
      });
      col = errCol;
    }
  }

  return detected.length > 0 ? detected : fallbackCycles;
}

/**
 * Parser fiel da aba "Registro de Questões" usando cabeçalho dinâmico (antes de BX:CF)
 * com fallback para window.ESTUDO_CONFIG.columns e .cycles.
 * Preserva o rowNumber 1-based exato da planilha Google Sheets.
 */
export function parseRegistro(csvText, config) {
  const rows = parseCsv(csvText || '');
  const colMat = config.columns.materia;
  const colFlt = config.columns.filtro;
  const colBlk = config.columns.bloco;
  const cyclesCfg = detectRegistroCycleColumns(rows, config.cycles || []);

  const items = [];
  let currentSubjectRaw = '';
  let currentSubjectMeta = null;
  let currentFilter = '';

  for (let i = 0; i < rows.length; i++) {
    const rowNumber = i + 1; // 1-based Google Sheets row
    if (rowNumber < 5) continue;

    const r = rows[i];
    const matCell = sanitizeCellText(r[colMat]);
    const fltCell = sanitizeCellText(r[colFlt]);
    const blkCell = sanitizeCellText(r[colBlk]);

    if (matCell) {
      currentSubjectRaw = matCell.replace(/\s+/g, ' ').trim();
      currentSubjectMeta = matchSubjectMeta(currentSubjectRaw);
      currentFilter = '';
    }

    if (fltCell) {
      currentFilter = fltCell.replace(/\s+/g, ' ').trim();
    }

    if (!blkCell || !currentSubjectMeta || !currentFilter) continue;

    const bloco = normalizeBloco(blkCell);
    const cycles = {};

    for (const cDef of cyclesCfg) {
      const sc = cDef.startCol;
      const segIdx = cDef.segCol != null ? cDef.segCol : sc + 1;
      const duvIdx = cDef.duvCol != null ? cDef.duvCol : sc + 2;
      const errIdx = cDef.errCol != null ? cDef.errCol : sc + 3;
      const dateRaw = sanitizeCellText(r[sc]);
      const segRaw = sanitizeCellText(r[segIdx]);
      const duvRaw = sanitizeCellText(r[duvIdx]);
      const errRaw = sanitizeCellText(r[errIdx]);

      const hasInput = Boolean(dateRaw || segRaw || duvRaw || errRaw);
      if (!hasInput) continue;

      const seguros = parseIntBR(segRaw);
      const duvidas = parseIntBR(duvRaw);
      const erros = parseIntBR(errRaw);
      const total = seguros + duvidas + erros;
      const acertos = seguros + duvidas;
      const aproveitamento = total > 0 ? (acertos / total) * 100 : null;
      const doubtRate = acertos > 0 ? (duvidas / acertos) * 100 : 0;

      cycles[cDef.num] = {
        cycleNum: cDef.num,
        startCol: sc,
        rangeA1: `${colIndexToLetter(sc)}${rowNumber}:${colIndexToLetter(errIdx)}${rowNumber}`,
        date: dateRaw,
        parsedDate: parseDateBR(dateRaw),
        seguros,
        duvidas,
        erros,
        total,
        acertos,
        aproveitamento,
        doubtRate,
        pending: false
      };
    }

    items.push({
      id: `row-${rowNumber}`,
      rowNumber,
      materia: currentSubjectMeta.label,
      materiaRaw: currentSubjectRaw,
      sigla: currentSubjectMeta.sigla,
      group: currentSubjectMeta.group,
      filtro: currentFilter,
      bloco,
      blocoRaw: blkCell,
      cycles
    });
  }

  return items;
}

/**
 * Parser da aba "Controle por Bloco" (detecta quais combinações Matéria × Bloco são "SEM FILTRO" e a nota da LC).
 */
export function parseControlePorBloco(csvText) {
  const rows = parseCsv(csvText || '');
  const semFiltroMap = {}; // key: `${sigla}:${bloco}` -> true
  let lcNote = '';

  const blockCols = [
    { bloco: 'A', siglaCol: 2, matCol: 3, segCol: 4, duvCol: 5, errCol: 6, totCol: 7, pctCol: 8 },
    { bloco: 'B', siglaCol: 11, matCol: 12, segCol: 13, duvCol: 14, errCol: 15, totCol: 16, pctCol: 17 },
    { bloco: 'C', siglaCol: 20, matCol: 21, segCol: 22, duvCol: 23, errCol: 24, totCol: 25, pctCol: 26 }
  ];

  const sheetRows = [];

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const col1 = sanitizeCellText(r[1]);
    if (col1.startsWith('Legislação Correlata')) {
      lcNote = col1;
      continue;
    }

    const siglaA = sanitizeCellText(r[2]).replace(/\s+/g, '');
    if (!siglaA || normalizeText(siglaA) === 'SIGLAS') continue;

    const matNameA = sanitizeCellText(r[3]);
    const meta = SUBJECT_META.find(
      (m) => m.sigla.replace(/\s+/g, '') === siglaA
    ) || matchSubjectMeta(matNameA || siglaA);
    if (!meta) continue;

    const entry = {
      sigla: meta.sigla,
      materia: meta.label,
      group: meta.group,
      blocks: {}
    };

    for (const bc of blockCols) {
      const segRaw = sanitizeCellText(r[bc.segCol]);
      const isSemFiltro = normalizeText(segRaw) === 'SEM FILTRO';
      if (isSemFiltro) {
        semFiltroMap[`${meta.sigla}:${bc.bloco}`] = true;
      }
      entry.blocks[bc.bloco] = {
        semFiltro: isSemFiltro,
        seguros: isSemFiltro ? 0 : parseIntBR(segRaw),
        duvidas: isSemFiltro ? 0 : parseIntBR(r[bc.duvCol]),
        erros: isSemFiltro ? 0 : parseIntBR(r[bc.errCol]),
        total: isSemFiltro ? 0 : parseIntBR(r[bc.totCol]),
        pct: isSemFiltro ? null : parseNumberBR(r[bc.pctCol])
      };
    }

    sheetRows.push(entry);
  }

  return {
    rows: sheetRows,
    semFiltroMap,
    lcNote
  };
}

export function parseDurationMinutes(raw) {
  if (!raw) return 0;
  const s = sanitizeCellText(raw);
  if (!s) return 0;
  const m = s.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (m) {
    return Number(m[1]) * 60 + Number(m[2]);
  }
  return 0;
}

export function formatMinutesHM(totalMinutes) {
  const mins = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

/**
 * Parser das abas "Plano de Estudos (1/3)", "(2/3)" e "(3/3)" (suporta até 192 semanas).
 */
export function parsePlanoDeEstudos(tabsMap, sheetsConfig) {
  const defs = [
    { key: 'plano1', phase: 1, range: [1, 10] },
    { key: 'plano2', phase: 2, range: [11, 20] },
    { key: 'plano3', phase: 3, range: [21, 192] }
  ];
  const sources = defs
    .filter((d) => sheetsConfig && sheetsConfig[d.key] && sheetsConfig[d.key].name)
    .map((d) => ({ ...d, sheetName: sheetsConfig[d.key].name }));

  const weeks = [];
  const seenWeekNumbers = new Set();

  for (const src of sources) {
    const csv = tabsMap[src.key];
    if (!csv) continue;
    const rows = parseCsv(csv);

    for (let rIdx = 0; rIdx < rows.length; rIdx++) {
      const row = rows[rIdx];
      for (let cIdx = 0; cIdx < row.length; cIdx++) {
        const cell = sanitizeCellText(row[cIdx]);
        const weekMatch = cell.match(/^SEMANA\s+N[º°o]\s*0*(\d+)$/i);
        if (!weekMatch) continue;

        const weekNum = Number(weekMatch[1]);
        // Ignora o slot modelo duplicado "SEMANA Nº 08" no fim da linha 118 de cada aba
        if (weekNum < src.range[0] || weekNum > src.range[1]) continue;
        if (seenWeekNumbers.has(weekNum)) continue;

        // Localiza dinamicamente a coluna de "SEGUNDA" na mesma linha (trata deslocamento da Semana 12)
        let mondayCol = -1;
        for (let k = cIdx + 1; k < Math.min(row.length, cIdx + 6); k++) {
          if (normalizeText(sanitizeCellText(row[k])) === 'SEGUNDA') {
            mondayCol = k;
            break;
          }
        }
        if (mondayCol === -1) continue;

        seenWeekNumbers.add(weekNum);
        const dayNames = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo'];
        const dateRow = rows[rIdx + 1] || [];

        const days = dayNames.map((dayName, dOffset) => {
          const colIndex = mondayCol + dOffset;
          const dateStr = sanitizeCellText(dateRow[colIndex]);
          const sessions = [];

          // 6 sessões por dia; cada sessão ocupa 5 linhas: Status, Atividades, Questões, Tempo, Check
          for (let sNum = 1; sNum <= 6; sNum++) {
            const statusIdx = rIdx + 2 + (sNum - 1) * 5;
            const actIdx = statusIdx + 1;
            const qIdx = statusIdx + 2;
            const timeIdx = statusIdx + 3;
            const checkIdx = statusIdx + 4;

            if (checkIdx >= rows.length) break;

            const status = sanitizeCellText((rows[statusIdx] || [])[colIndex]);
            const activity = sanitizeCellText((rows[actIdx] || [])[colIndex]);
            const questions = sanitizeCellText((rows[qIdx] || [])[colIndex]);
            const time = sanitizeCellText((rows[timeIdx] || [])[colIndex]);
            const checkRaw = sanitizeCellText((rows[checkIdx] || [])[colIndex]).toUpperCase();
            const checked = checkRaw === 'TRUE' || checkRaw === 'VERDADEIRO';

            sessions.push({
              sessionNum: sNum,
              sheetName: src.sheetName,
              colIndex,
              rows: {
                statusRow: statusIdx + 1,
                activityRow: actIdx + 1,
                questionsRow: qIdx + 1,
                timeRow: timeIdx + 1,
                checkRow: checkIdx + 1
              },
              status,
              activity,
              questions,
              questionsNum: parseIntBR(questions),
              time,
              timeMinutes: parseDurationMinutes(time),
              checked,
              pending: false
            });
          }

          return {
            dayIndex: dOffset,
            dayName,
            colIndex,
            date: dateStr,
            parsedDate: parseDateBR(dateStr),
            sessions
          };
        });

        weeks.push({
          weekNum,
          phase: Math.ceil(weekNum / 10),
          sheetName: src.sheetName,
          isExtended: false,
          label: `Semana ${String(weekNum).padStart(2, '0')}`,
          days
        });
      }
    }
  }

  weeks.sort((a, b) => a.weekNum - b.weekNum);
  return weeks;
}

/**
 * Varredura local (fallback CSV) de erros de fórmula em todas as abas carregadas no navegador.
 */
export function scanCsvTabsForErrors(tabsMap = {}, sheetsConfig = {}) {
  const entries = Object.entries(tabsMap || {}).filter(([, csv]) => typeof csv === 'string' && csv.length > 0);
  let totalErrors = 0;
  const sheetsWithErrors = [];
  const maxSamplePerSheet = 25;

  for (const [key, csv] of entries) {
    const sheetName = (sheetsConfig?.[key]?.name || key).trim();
    const rows = parseCsv(csv);
    let errCount = 0;
    const errorsByType = {};
    const sampleCells = [];

    for (let r = 0; r < rows.length; r++) {
      const row = rows[r];
      for (let c = 0; c < row.length; c++) {
        const val = String(row[c] || '').trim();
        if (!val || val.charAt(0) !== '#') continue;
        if (!isSheetErrorToken(val)) continue;
        errCount += 1;
        totalErrors += 1;
        const tok = val.toUpperCase();
        errorsByType[tok] = (errorsByType[tok] || 0) + 1;
        if (sampleCells.length < maxSamplePerSheet) {
          sampleCells.push({
            a1: `${colIndexToLetter(c)}${r + 1}`,
            value: tok,
            formula: ''
          });
        }
      }
    }

    if (errCount > 0) {
      sheetsWithErrors.push({
        sheetName,
        errorCount: errCount,
        errorsByType,
        sampleCells
      });
    }
  }

  const healthy = totalErrors === 0;
  return {
    ok: true,
    source: 'csv',
    healthy,
    sheetsScanned: entries.length,
    totalErrors,
    orphanHeaders: 0,
    sheetsWithErrors,
    summary: healthy
      ? `Leitura CSV saudável! Nenhum erro de fórmula encontrado nas ${entries.length} aba(s) carregadas.`
      : `Encontrados ${totalErrors} erro(s) de fórmula em ${sheetsWithErrors.length} aba(s) (leitura CSV).`,
    checkedAt: new Date().toISOString()
  };
}
