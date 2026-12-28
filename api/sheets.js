const DEFAULT_SPREADSHEET_ID = '1W2kFEJlSTIypslGCFxg9f_TVsqr_jUpeZw-LMDKozX4';

// GIDs padrão do perfil TRT RS (usados quando o cliente não envia ?gids=)
const DEFAULT_SHEET_GIDS = {
  inicio: 339173265,
  registro: 2138506666,
  controle: 525540139,
  plano1: 583213808,
  plano2: 685655361,
  plano3: 1134021812
};

const ALLOWED_KEYS = new Set(['inicio', 'registro', 'controle', 'plano1', 'plano2', 'plano3']);

function sanitizeSpreadsheetId(id) {
  if (!id || typeof id !== 'string') return null;
  return /^[a-zA-Z0-9_-]{20,80}$/.test(id) ? id : null;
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

async function fetchTabCsv(spreadsheetId, gid) {
  const url = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/export?format=csv&gid=${gid}`;
  const response = await fetch(url, {
    headers: {
      'User-Agent': 'PainelEstudo/1.1',
      Accept: 'text/csv,text/plain;q=0.9,*/*;q=0.8'
    },
    redirect: 'follow'
  });

  if (!response.ok) {
    throw new Error(`Falha ao ler aba gid=${gid} (HTTP ${response.status})`);
  }
  return response.text();
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');

  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  try {
    const query = req.query || {};
    const spreadsheetId =
      sanitizeSpreadsheetId(query.spreadsheetId) ||
      sanitizeSpreadsheetId(process.env.SPREADSHEET_ID) ||
      DEFAULT_SPREADSHEET_ID;
    const gidMap = parseGids(query.gids) || DEFAULT_SHEET_GIDS;
    const requestedTab = typeof query.tab === 'string' ? query.tab : null;

    const writeMode = process.env.GOOGLE_SERVICE_ACCOUNT_JSON
      ? 'service_account'
      : process.env.APPS_SCRIPT_URL
        ? 'apps_script'
        : 'client_or_local';

    const base = {
      ok: true,
      fetchedAt: new Date().toISOString(),
      spreadsheetId,
      writeConfigured: writeMode !== 'client_or_local',
      writeMode
    };

    if (requestedTab && gidMap[requestedTab] !== undefined) {
      const csv = await fetchTabCsv(spreadsheetId, gidMap[requestedTab]);
      res.status(200).json({ ...base, tabs: { [requestedTab]: csv } });
      return;
    }

    const keys = Object.keys(gidMap);
    const results = await Promise.allSettled(keys.map((k) => fetchTabCsv(spreadsheetId, gidMap[k])));
    const tabs = {};
    const tabErrors = {};
    results.forEach((r, i) => {
      if (r.status === 'fulfilled') tabs[keys[i]] = r.value;
      else tabErrors[keys[i]] = r.reason instanceof Error ? r.reason.message : 'erro';
    });

    if (!tabs.registro) {
      throw new Error(tabErrors.registro || 'Aba Registro de Questões indisponível');
    }

    res.status(200).json({ ...base, tabs, tabErrors });
  } catch (err) {
    res.status(502).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Erro ao consultar a planilha'
    });
  }
}
