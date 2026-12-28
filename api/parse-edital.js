import { extractText } from 'unpdf';

const KNOWN_SUBJECTS = [
  { re: /^(?:NO[ÇC][ÕO]ES\s+DE\s+)?L[ÍI]NGUA\s+PORTUGUESA|PORTUGU[ÊE]S$/i, sigla: 'LPO', label: 'Língua Portuguesa', group: 'Básicas' },
  { re: /^(?:NO[ÇC][ÕO]ES\s+DE\s+)?RACIOC[ÍI]NIO\s+L[ÓO]GICO(?:\s*(?:E\s*)?MATEM[ÁA]TICO)?$/i, sigla: 'RLM', label: 'Raciocínio Lógico Matemático', group: 'Básicas' },
  { re: /^(?:NO[ÇC][ÕO]ES\s+DE\s+)?MATEM[ÁA]TICA(?:\s+FINANCEIRA)?$/i, sigla: 'MAT', label: 'Matemática', group: 'Básicas' },
  { re: /^(?:NO[ÇC][ÕO]ES\s+DE\s+)?INFORM[ÁA]TICA(?:\s+B[ÁA]SICA)?|TECNOLOGIA\s+DA\s+INFORMA[ÇC][ÃA]O$/i, sigla: 'INF', label: 'Informática', group: 'Básicas' },
  { re: /^(?:NO[ÇC][ÕO]ES\s+DE\s+)?DIREITO\s+CONSTITUCIONAL$/i, sigla: 'DCO', label: 'Direito Constitucional', group: 'Específicas' },
  { re: /^(?:NO[ÇC][ÕO]ES\s+DE\s+)?DIREITO\s+ADMINISTRATIVO$/i, sigla: 'DAD', label: 'Direito Administrativo', group: 'Específicas' },
  { re: /^(?:NO[ÇC][ÕO]ES\s+DE\s+)?DIREITO\s+DO\s+TRABALHO$/i, sigla: 'DT', label: 'Direito do Trabalho', group: 'Específicas' },
  { re: /^(?:NO[ÇC][ÕO]ES\s+DE\s+)?DIREITO\s+PROCESSUAL\s+DO\s+TRABALHO$/i, sigla: 'DPT', label: 'Direito Processual do Trabalho', group: 'Específicas' },
  { re: /^(?:NO[ÇC][ÕO]ES\s+DE\s+)?DIREITO\s+CIVIL$/i, sigla: 'DCI', label: 'Direito Civil', group: 'Específicas' },
  { re: /^(?:NO[ÇC][ÕO]ES\s+DE\s+)?DIREITO\s+PROCESSUAL\s+CIVIL$/i, sigla: 'DPCI', label: 'Direito Processual Civil', group: 'Específicas' },
  { re: /^(?:NO[ÇC][ÕO]ES\s+DE\s+)?DIREITO\s+ELEITORAL$/i, sigla: 'DEL', label: 'Direito Eleitoral', group: 'Específicas' },
  { re: /^(?:NO[ÇC][ÕO]ES\s+DE\s+)?DIREITO\s+PENAL$/i, sigla: 'DPE', label: 'Direito Penal', group: 'Específicas' },
  { re: /^(?:NO[ÇC][ÕO]ES\s+DE\s+)?DIREITO\s+PROCESSUAL\s+PENAL$/i, sigla: 'DPP', label: 'Direito Processual Penal', group: 'Específicas' },
  { re: /^(?:NO[ÇC][ÕO]ES\s+DE\s+)?DIREITO\s+TRIBUT[ÁA]RIO$/i, sigla: 'DTR', label: 'Direito Tributário', group: 'Específicas' },
  { re: /^(?:NO[ÇC][ÕO]ES\s+DE\s+)?DIREITO\s+PREVIDENCI[ÁA]RIO|SEGURIDADE\s+SOCIAL$/i, sigla: 'DPV', label: 'Direito Previdenciário', group: 'Específicas' },
  { re: /^(?:NO[ÇC][ÕO]ES\s+DE\s+)?DIREITO\s+EMPRESARIAL$/i, sigla: 'DEM', label: 'Direito Empresarial', group: 'Específicas' },
  { re: /^(?:NO[ÇC][ÕO]ES\s+DE\s+)?DIREITO\s+AMBIENTAL$/i, sigla: 'DAM', label: 'Direito Ambiental', group: 'Específicas' },
  { re: /^(?:NO[ÇC][ÕO]ES\s+DE\s+)?DIREITO\s+FINANCEIRO$/i, sigla: 'DFI', label: 'Direito Financeiro', group: 'Específicas' },
  { re: /^(?:NO[ÇC][ÕO]ES\s+DE\s+)?DIREITOS?\s+HUMANOS$/i, sigla: 'DHU', label: 'Direitos Humanos', group: 'Básicas' },
  { re: /^(?:NO[ÇC][ÕO]ES\s+DE\s+)?ADMINISTRA[ÇC][ÃA]O\s+GERAL(?:\s+E\s+GEST[ÃA]O\s+DE\s+PESSOAS)?$/i, sigla: 'AG/GP', label: 'Administração Geral', group: 'Específicas' },
  { re: /^(?:NO[ÇC][ÕO]ES\s+DE\s+)?ADMINISTRA[ÇC][ÃA]O\s+P[ÚU]BLICA$/i, sigla: 'APU', label: 'Administração Pública', group: 'Específicas' },
  { re: /^(?:NO[ÇC][ÕO]ES\s+DE\s+)?GEST[ÃA]O\s+DE\s+PESSOAS$/i, sigla: 'GPE', label: 'Gestão de Pessoas', group: 'Específicas' },
  { re: /^(?:NO[ÇC][ÕO]ES\s+DE\s+)?ADMINISTRA[ÇC][ÃA]O\s+FINANCEIRA\s+E\s+OR[ÇC]AMENT[ÁA]RIA|AFO|OR[ÇC]AMENTO\s+P[ÚU]BLICO$/i, sigla: 'AFO', label: 'Administração Financeira e Orçamentária', group: 'Específicas' },
  { re: /^(?:NO[ÇC][ÕO]ES\s+DE\s+)?CONTABILIDADE\s+P[ÚU]BLICA$/i, sigla: 'CPU', label: 'Contabilidade Pública', group: 'Específicas' },
  { re: /^(?:NO[ÇC][ÕO]ES\s+DE\s+)?CONTABILIDADE(?:\s+GERAL)?$/i, sigla: 'CON', label: 'Contabilidade Geral', group: 'Específicas' },
  { re: /^(?:NO[ÇC][ÕO]ES\s+DE\s+)?AUDITORIA(?:\s+GOVERNAMENTAL|\s+FISCAL)?$/i, sigla: 'AUD', label: 'Auditoria', group: 'Específicas' },
  { re: /^(?:NO[ÇC][ÕO]ES\s+DE\s+)?ECONOMIA$/i, sigla: 'ECO', label: 'Economia', group: 'Específicas' },
  { re: /^(?:NO[ÇC][ÕO]ES\s+DE\s+)?ESTAT[ÍI]STICA$/i, sigla: 'EST', label: 'Estatística', group: 'Básicas' },
  { re: /^(?:NO[ÇC][ÕO]ES\s+DE\s+)?ARQUIVOLOGIA$/i, sigla: 'ARQ', label: 'Arquivologia', group: 'Básicas' },
  { re: /^(?:NO[ÇC][ÕO]ES\s+DE\s+)?[ÉE]TICA(?:\s+NO\s+SERVI[ÇC]O\s+P[ÚU]BLICO)?$/i, sigla: 'ETI', label: 'Ética no Serviço Público', group: 'Básicas' },
  { re: /^ATUALIDADES$/i, sigla: 'ATU', label: 'Atualidades', group: 'Básicas' },
  { re: /^REGIMENTO\s+INTERNO.*$/i, sigla: 'RI', label: 'Regimento Interno', group: 'Específicas' },
  { re: /^LEGISLA[ÇC][ÃA]O(?:\s+CORRELATA|\s+ESPEC[ÍI]FICA|\s+APLICADA|\s+DO\s+.*)?$/i, sigla: 'LC', label: 'Legislação Específica', group: 'Básicas' }
];

function normalizeAccents(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function makeSigla(name, usedSet) {
  const stop = new Set(['DE', 'DA', 'DO', 'DAS', 'DOS', 'E', 'EM', 'A', 'O', 'AS', 'OS', 'NO', 'NA', 'PARA', 'COM', 'NOCOES']);
  const words = normalizeAccents(name)
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !stop.has(w));
  let base = '';
  if (words.length >= 2) base = words[0][0] + words.slice(1).map((w) => w.slice(0, 2)).join('').slice(0, 3);
  else if (words.length === 1) base = words[0].slice(0, 4);
  else base = 'MAT';
  base = base.slice(0, 5);
  let cand = base;
  let n = 2;
  while (usedSet.has(cand)) {
    cand = `${base.slice(0, 3)}${n++}`;
  }
  usedSet.add(cand);
  return cand;
}

function cleanHeaderCandidate(line) {
  return line
    .replace(/^[\dIVX]+[\.\)\-–]\s*/i, '')
    .replace(/[:\-–\s]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function matchKnownSubject(line) {
  const cleaned = cleanHeaderCandidate(line);
  if (!cleaned || cleaned.length < 3 || cleaned.length > 85) return null;
  for (const ks of KNOWN_SUBJECTS) {
    if (ks.re.test(cleaned)) {
      return { sigla: ks.sigla, materia: cleaned.length <= 55 ? toTitleClean(cleaned) : ks.label, group: ks.group };
    }
  }
  return null;
}

function toTitleClean(str) {
  if (str === str.toUpperCase()) {
    const lower = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'em', 'a', 'o', 'no', 'na', 'para', 'com']);
    return str
      .toLowerCase()
      .split(/\s+/)
      .map((w, idx) => (idx > 0 && lower.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
      .join(' ');
  }
  return str;
}

function looksLikeGenericSubjectHeader(line) {
  const trimmed = line.trim();
  if (trimmed.length < 4 || trimmed.length > 75) return false;
  if (/^\d+\.\d+/.test(trimmed)) return false; // subtópico 1.1
  if (/[;,\.]$/.test(trimmed) && !/:$/.test(trimmed)) return false;
  const cleaned = cleanHeaderCandidate(trimmed);
  const norm = normalizeAccents(cleaned).toUpperCase();
  if (/^(ANEXO|CAPITULO|SECAO|EDITAL|CONCURSO|PROVA|DISPOSICOES|CRONOGRAMA|PAGINA|CONHECIMENTOS|CONTEUDO PROGRAMATICO|CARGO|VAGAS|REMUNERACAO)/.test(norm)) {
    return false;
  }
  // Cabeçalho todo em maiúsculas com 1..7 palavras OU terminando com ':'
  const words = cleaned.split(/\s+/);
  if (words.length > 8) return false;
  const isAllCaps = cleaned === cleaned.toUpperCase() && /[A-ZÁÉÍÓÚÂÊÔÃÕÇ]{3,}/.test(cleaned);
  const endsColon = /:$/.test(trimmed) && /^[A-ZÁÉÍÓÚÂÊÔÃÕÇ]/.test(cleaned);
  return isAllCaps || endsColon;
}

function splitTopicsFromBlock(text) {
  const normalized = text
    .replace(/\r/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{2,}/g, '\n')
    .trim();
  if (!normalized) return [];

  // 1) Tenta dividir por itens numerados de nível 1: "1. ...", "2. ..." ou "1 ...", "2 ..."
  const joined = normalized.replace(/\n/g, ' ');
  const topNumbered = joined.split(/(?:^|\s)(?=\d{1,2}\.(?!\d)\s+|\d{1,2}\s+(?=[A-ZÁÉÍÓÚÂÊÔÃÕÇ]))/g)
    .map((s) => s.trim())
    .filter((s) => /^\d{1,2}[\.\s]/.test(s) && s.length >= 6);

  let rawTopics = [];
  if (topNumbered.length >= 2) {
    rawTopics = topNumbered;
  } else {
    // 2) Tenta por linhas com marcadores ou linhas distintas
    const lines = normalized
      .split('\n')
      .map((l) => l.replace(/^[•\-–\*]\s*/, '').trim())
      .filter((l) => l.length >= 4);

    if (lines.length >= 2) {
      rawTopics = lines;
    } else {
      // 3) Fallback: separa por ponto e vírgula ou ponto seguido de maiúscula
      rawTopics = joined
        .split(/\s*;\s*|\.\s+(?=[A-ZÁÉÍÓÚÂÊÔÃÕÇ])/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 5);
    }
  }

  // Limpa, remove duplicatas e limita tamanho por tópico
  const seen = new Set();
  const clean = [];
  for (let t of rawTopics) {
    t = t
      .replace(/^\d{1,2}\s*[\.\)\-–]?\s*/, '')
      .replace(/[;\.\s]+$/, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (t.length < 4) continue;
    if (t.length > 140) {
      const cut = t.slice(0, 137);
      const lastSpace = cut.lastIndexOf(' ');
      t = (lastSpace > 80 ? cut.slice(0, lastSpace) : cut) + '…';
    }
    const key = normalizeAccents(t).toUpperCase();
    if (seen.has(key)) continue;
    seen.add(key);
    clean.push(t);
  }

  return clean.slice(0, 45);
}

/**
 * Extrai matérias e tópicos estruturados a partir do texto de um edital (PDF ou colado).
 */
export function parseEditalText(rawText) {
  const full = String(rawText || '').replace(/\r/g, '\n');
  let workingText = full;
  let detectedSection = 'documento inteiro';

  // Localiza início da seção de Conteúdo Programático (evita regras gerais do edital)
  const sectionMatch = full.match(
    /(?:CONTE[ÚU]DO\s+PROGRAM[ÁA]TICO|PROGRAMA\s+DAS\s+PROVAS|CONHECIMENTOS\s+B[ÁA]SICOS\s*E\s*ESPEC[ÍI]FICOS|ANEXO\s+[IVX\d]+\s*[-–—:]?\s*CONTE[ÚU]DO)/i
  );
  if (sectionMatch && typeof sectionMatch.index === 'number') {
    workingText = full.slice(sectionMatch.index);
    detectedSection = sectionMatch[0].replace(/\s+/g, ' ').trim();
  }

  const lines = workingText
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  let currentGroup = 'Específicas';
  const subjects = [];
  const usedSiglas = new Set();
  let current = null;

  const flushCurrent = () => {
    if (!current) return;
    const topics = splitTopicsFromBlock(current.buffer.join('\n'));
    if (topics.length > 0) {
      subjects.push({
        sigla: current.sigla,
        materia: current.materia,
        group: current.group,
        topics
      });
    }
    current = null;
  };

  for (const line of lines) {
    const norm = normalizeAccents(line).toUpperCase();

    if (/^CONHECIMENTOS\s+(?:BASICOS|GERAIS)/.test(norm)) {
      currentGroup = 'Básicas';
      continue;
    }
    if (/^CONHECIMENTOS\s+ESPECIFICOS/.test(norm)) {
      currentGroup = 'Específicas';
      continue;
    }
    if (/^(?:PAGINA\s+\d+|\d+\s*$|ANEXO\s+[IVX\d]+|CONTEUDO\s+PROGRAMATICO|PROGRAMA\s+DAS\s+PROVAS)/.test(norm)) {
      continue;
    }

    // Linha com "MATÉRIA: 1. Tópico..." na mesma linha
    const inlineColon = line.match(/^([^:]{3,65}):\s+(.{10,})$/);
    if (inlineColon) {
      const known = matchKnownSubject(inlineColon[1]);
      if (known) {
        flushCurrent();
        const sigla = usedSiglas.has(known.sigla) ? makeSigla(known.materia, usedSiglas) : (usedSiglas.add(known.sigla), known.sigla);
        current = {
          sigla,
          materia: known.materia,
          group: known.group || currentGroup,
          buffer: [inlineColon[2]]
        };
        continue;
      }
    }

    const known = matchKnownSubject(line);
    if (known) {
      flushCurrent();
      const sigla = usedSiglas.has(known.sigla) ? makeSigla(known.materia, usedSiglas) : (usedSiglas.add(known.sigla), known.sigla);
      current = {
        sigla,
        materia: known.materia,
        group: known.group || currentGroup,
        buffer: []
      };
      continue;
    }

    if (looksLikeGenericSubjectHeader(line)) {
      const cleaned = cleanHeaderCandidate(line);
      flushCurrent();
      current = {
        sigla: makeSigla(cleaned, usedSiglas),
        materia: toTitleClean(cleaned),
        group: currentGroup,
        buffer: []
      };
      continue;
    }

    if (!current) {
      current = {
        sigla: makeSigla('Conteúdo Geral', usedSiglas),
        materia: 'Conteúdo Geral',
        group: currentGroup,
        buffer: []
      };
    }
    current.buffer.push(line);
  }

  flushCurrent();

  // Consolida matérias duplicadas com mesmo nome normalizado
  const mergedMap = new Map();
  for (const s of subjects) {
    const key = normalizeAccents(s.materia).toUpperCase();
    if (!mergedMap.has(key)) {
      mergedMap.set(key, { ...s, topics: [...s.topics] });
    } else {
      const existing = mergedMap.get(key);
      const seenT = new Set(existing.topics.map((t) => normalizeAccents(t).toUpperCase()));
      for (const t of s.topics) {
        const tk = normalizeAccents(t).toUpperCase();
        if (!seenT.has(tk)) {
          seenT.add(tk);
          existing.topics.push(t);
        }
      }
    }
  }

  const finalSubjects = [...mergedMap.values()].filter((s) => s.topics.length > 0);
  const totalTopics = finalSubjects.reduce((acc, s) => acc + s.topics.length, 0);

  return {
    detectedSection,
    subjects: finalSubjects,
    totalTopics
  };
}

async function readRawBuffer(req) {
  if (Buffer.isBuffer(req.body)) return req.body;
  if (req.body instanceof Uint8Array) return Buffer.from(req.body);
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks);
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method not allowed' });
    return;
  }

  try {
    const contentType = String(req.headers?.['content-type'] || '').toLowerCase();
    let extractedText = '';
    let pagesCount = 0;

    if (contentType.includes('application/pdf')) {
      const buf = await readRawBuffer(req);
      if (!buf || buf.length < 10) {
        res.status(400).json({ ok: false, error: 'Arquivo PDF vazio ou inválido.' });
        return;
      }
      if (buf.length > 4.5 * 1024 * 1024) {
        res.status(413).json({ ok: false, error: 'PDF muito grande (máximo 4,5 MB). Envie apenas as páginas do Conteúdo Programático ou cole o texto.' });
        return;
      }
      const result = await extractText(new Uint8Array(buf), { mergePages: false });
      pagesCount = result.totalPages || (Array.isArray(result.text) ? result.text.length : 1);
      extractedText = Array.isArray(result.text) ? result.text.join('\n') : String(result.text || '');
    } else {
      const rawBody =
        typeof req.body === 'string'
          ? JSON.parse(req.body || '{}')
          : Buffer.isBuffer(req.body)
            ? JSON.parse(req.body.toString('utf8') || '{}')
            : req.body || {};

      if (rawBody.pdfBase64) {
        const cleanB64 = String(rawBody.pdfBase64).replace(/^data:application\/pdf;base64,/, '');
        const buf = Buffer.from(cleanB64, 'base64');
        const result = await extractText(new Uint8Array(buf), { mergePages: false });
        pagesCount = result.totalPages || (Array.isArray(result.text) ? result.text.length : 1);
        extractedText = Array.isArray(result.text) ? result.text.join('\n') : String(result.text || '');
      } else if (rawBody.text) {
        extractedText = String(rawBody.text);
        pagesCount = 1;
      } else {
        res.status(400).json({ ok: false, error: 'Envie um arquivo PDF ou o texto do Conteúdo Programático.' });
        return;
      }
    }

    if (!extractedText || extractedText.trim().length < 25) {
      res.status(422).json({
        ok: false,
        error:
          'Não foi possível extrair texto selecionável deste PDF (pode ser um PDF escaneado como imagem). Cole o texto do Conteúdo Programático manualmente no campo abaixo.'
      });
      return;
    }

    const parsed = parseEditalText(extractedText);
    res.status(200).json({
      ok: true,
      pagesCount,
      charCount: extractedText.length,
      detectedSection: parsed.detectedSection,
      subjects: parsed.subjects,
      totalTopics: parsed.totalTopics
    });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Erro ao processar o PDF do edital.'
    });
  }
}
