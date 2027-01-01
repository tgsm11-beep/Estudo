const DEFAULT_SPREADSHEET_ID = '1W2kFEJlSTIypslGCFxg9f_TVsqr_jUpeZw-LMDKozX4';

const BUILTIN_PROFILE_SPREADSHEETS = {
  'trt-rs': '1W2kFEJlSTIypslGCFxg9f_TVsqr_jUpeZw-LMDKozX4',
  'delegado-de-policia': '1Jwi_RZ_8hIAOWEDYc1mYQo1ROOKfBlYZnUJ9x1idRp8'
};

// GIDs padrão do perfil TRT RS (usados quando o cliente não envia ?gids=)
const DEFAULT_SHEET_GIDS = {
  inicio: 339173265,
  registro: 2138506666,
  controle: 525540139,
  plano1: 583213808,
  plano2: 685655361,
  plano3: 1134021812
};

const DEFAULT_SHEET_NAMES = {
  inicio: 'Início',
  registro: 'Registro de Questões',
  controle: 'Controle por Bloco',
  plano1: ' Plano de Estudos (1/3)',
  plano2: '  Plano de Estudos (2/3)',
  plano3: 'Plano de Estudos (3/3)'
};

const ALLOWED_KEYS = new Set(['inicio', 'registro', 'controle', 'plano1', 'plano2', 'plano3']);

function sanitizeSpreadsheetId(id) {
  if (!id || typeof id !== 'string') return null;
  const trimmed = id.trim();
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]{15,80})/);
  const candidate = match ? match[1] : trimmed;
  return /^[a-zA-Z0-9_-]{20,80}$/.test(candidate) ? candidate : null;
}

/** Converte "registro:123,controle:456" em { registro: 123, controle: 456 } (somente chaves permitidas). */
function parseGids(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const out = {};
  for (const part of raw.split(',')) {
    const [key, gid] = part.split(':').map((s) => (s || '').trim());
    if (ALLOWED_KEYS.has(key) && /^\d{1,12}$/.test(gid)) out[key] = Number(gid);
  }
  return out.registro !== undefined ? out : null;
}

function looksLikeHtml(text) {
  const sample = String(text || '').trimStart().slice(0, 200).toLowerCase();
  return sample.startsWith('<!doctype html') || sample.startsWith('<html') || sample.includes('<title>google');
}

function rowsToCsv(rows) {
  return (rows || [])
    .map((row) =>
      (row || [])
        .map((cell) => {
          const s = String(cell ?? '');
          return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
        })
        .join(',')
    )
    .join('\n');
}

async function fetchTabByGid(spreadsheetId, gid) {
  const url = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/export?format=csv&gid=${gid}`;
  const response = await fetch(url, {
    headers: {
      'User-Agent': 'PainelEstudo/1.2',
      Accept: 'text/csv,text/plain;q=0.9,*/*;q=0.8'
    },
    redirect: 'follow'
  });

  const text = await response.text();
  if (!response.ok) {
    const err = new Error(`Falha ao ler aba gid=${gid} (HTTP ${response.status})`);
    err.status = response.status;
    throw err;
  }
  if (looksLikeHtml(text)) {
    const err = new Error('Planilha privada ou requer login no Google Drive.');
    err.code = 'PRIVATE_SHEET';
    throw err;
  }
  return text;
}

async function fetchTabByNameGviz(spreadsheetId, sheetName) {
  const url = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(sheetName)}`;
  const response = await fetch(url, {
    headers: {
      'User-Agent': 'PainelEstudo/1.2',
      Accept: 'text/csv,text/plain;q=0.9,*/*;q=0.8'
    },
    redirect: 'follow'
  });

  const text = await response.text();
  if (!response.ok) {
    const err = new Error(`Falha ao ler aba "${sheetName}" via gviz (HTTP ${response.status})`);
    err.status = response.status;
    throw err;
  }
  if (looksLikeHtml(text)) {
    const err = new Error('Planilha privada ou requer login no Google Drive.');
    err.code = 'PRIVATE_SHEET';
    throw err;
  }
  return text;
}

async function fetchTabViaAppsScript(scriptUrl, spreadsheetId, sheetName, { profileId, studentToken } = {}) {
  const qs = new URLSearchParams({
    action: 'read',
    spreadsheetId,
    sheetName
  });
  if (profileId) qs.set('profileId', profileId);
  if (studentToken) qs.set('studentToken', studentToken);

  const response = await fetch(`${scriptUrl}?${qs.toString()}`, {
    headers: { Accept: 'application/json' },
    redirect: 'follow'
  });
  const text = await response.text();
  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`Apps Script não retornou JSON ao ler "${sheetName}".`);
  }
  if (!response.ok || parsed.ok === false) {
    const err = new Error(parsed.error || `Erro no Apps Script ao ler "${sheetName}"`);
    err.code = parsed.code || '';
    throw err;
  }
  return rowsToCsv(parsed.rows || []);
}

async function fetchTabCsv(spreadsheetId, key, gid, opts = {}) {
  const sheetName = DEFAULT_SHEET_NAMES[key] || 'Registro de Questões';
  let firstErr = null;

  if (gid !== undefined) {
    try {
      return await fetchTabByGid(spreadsheetId, gid);
    } catch (err) {
      firstErr = err;
    }
  }

  // Fallback 1: tenta por nome da aba (funciona mesmo se o GID da planilha clonada/criada for diferente)
  if (!firstErr || firstErr.code !== 'PRIVATE_SHEET') {
    try {
      return await fetchTabByNameGviz(spreadsheetId, sheetName);
    } catch (gvizErr) {
      firstErr = firstErr || gvizErr;
    }
  }

  // Fallback 2: se a planilha for privada ou inacessível por link, tenta leitura autenticada via Apps Script
  if (opts.scriptUrl) {
    try {
      return await fetchTabViaAppsScript(opts.scriptUrl, spreadsheetId, sheetName, opts);
    } catch (asErr) {
      if (firstErr?.code === 'PRIVATE_SHEET') {
        throw new Error(
          `Planilha privada no Google Drive e leitura via Apps Script recusada (${asErr.message}). Compartilhe a planilha como "Qualquer pessoa com o link → Leitor" ou entre com o código do aluno.`
        );
      }
      throw firstErr || asErr;
    }
  }

  throw firstErr || new Error(`Não foi possível ler a aba "${sheetName}".`);
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');

  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const writeMode = process.env.GOOGLE_SERVICE_ACCOUNT_JSON
    ? 'service_account'
    : process.env.APPS_SCRIPT_URL
      ? 'apps_script'
      : 'client_or_local';
  const writeConfigured = writeMode !== 'client_or_local';

  try {
    const query = req.query || {};
    const profileIdKey = typeof query.profileId === 'string' ? query.profileId.trim().toLowerCase() : '';
    const rawId = typeof query.spreadsheetId === 'string' ? query.spreadsheetId.trim() : '';
    const spreadsheetId =
      sanitizeSpreadsheetId(rawId) ||
      BUILTIN_PROFILE_SPREADSHEETS[profileIdKey] ||
      sanitizeSpreadsheetId(process.env.SPREADSHEET_ID) ||
      DEFAULT_SPREADSHEET_ID;

    if (rawId && /^ID_PLANILHA/i.test(rawId)) {
      res.status(400).json({
        ok: false,
        code: 'PLACEHOLDER_SPREADSHEET_ID',
        writeConfigured,
        writeMode,
        error:
          'O ID da planilha configurado neste perfil ainda é o texto de exemplo ("' +
          rawId +
          '"). Substitua pelo ID real da planilha em STUDENT_TOKENS_JSON no Apps Script e entre novamente com o código do aluno.'
      });
      return;
    }

    const gidMap = parseGids(query.gids) || DEFAULT_SHEET_GIDS;
    const requestedTab = typeof query.tab === 'string' ? query.tab : null;
    const profileId = typeof query.profileId === 'string' ? query.profileId.trim() : '';
    const studentToken =
      (typeof req.headers['x-student-token'] === 'string' && req.headers['x-student-token'].trim()) ||
      (typeof query.studentToken === 'string' ? query.studentToken.trim() : '');
    const scriptUrl = process.env.APPS_SCRIPT_URL || '';

    const fetchOpts = { scriptUrl, profileId, studentToken };

    const base = {
      ok: true,
      fetchedAt: new Date().toISOString(),
      spreadsheetId,
      writeConfigured,
      writeMode
    };

    if (requestedTab && ALLOWED_KEYS.has(requestedTab)) {
      const csv = await fetchTabCsv(spreadsheetId, requestedTab, gidMap[requestedTab], fetchOpts);
      res.status(200).json({ ...base, tabs: { [requestedTab]: csv } });
      return;
    }

    const keys = Object.keys(gidMap);
    const results = await Promise.allSettled(
      keys.map((k) => fetchTabCsv(spreadsheetId, k, gidMap[k], fetchOpts))
    );
    const tabs = {};
    const tabErrors = {};
    results.forEach((r, i) => {
      if (r.status === 'fulfilled') tabs[keys[i]] = r.value;
      else tabErrors[keys[i]] = r.reason instanceof Error ? r.reason.message : 'erro';
    });

    if (!tabs.registro) {
      throw new Error(
        tabErrors.registro ||
          `Aba "Registro de Questões" indisponível na planilha ${spreadsheetId.slice(0, 12)}…. Verifique o ID e o compartilhamento da planilha.`
      );
    }

    res.status(200).json({ ...base, tabs, tabErrors });
  } catch (err) {
    res.status(502).json({
      ok: false,
      writeConfigured,
      writeMode,
      error: err instanceof Error ? err.message : 'Erro ao consultar a planilha'
    });
  }
}
