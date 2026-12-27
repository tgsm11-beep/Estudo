const DEFAULT_SPREADSHEET_ID = '1W2kFEJlSTIypslGCFxg9f_TVsqr_jUpeZw-LMDKozX4';

const SHEET_GIDS = {
  inicio: 339173265,
  registro: 2138506666,
  controle: 525540139,
  plano1: 583213808,
  plano2: 685655361,
  plano3: 1134021812
};

function sanitizeSpreadsheetId(id) {
  if (!id || typeof id !== 'string') return DEFAULT_SPREADSHEET_ID;
  return /^[a-zA-Z0-9_-]{20,80}$/.test(id) ? id : DEFAULT_SPREADSHEET_ID;
}

async function fetchTabCsv(spreadsheetId, gid) {
  const url = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/export?format=csv&gid=${gid}`;
  const response = await fetch(url, {
    headers: {
      'User-Agent': 'PainelEstudoTRTRS/1.0',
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
    const spreadsheetId = sanitizeSpreadsheetId(
      process.env.SPREADSHEET_ID || query.spreadsheetId
    );
    const requestedTab = typeof query.tab === 'string' ? query.tab : null;

    const writeMode = process.env.GOOGLE_SERVICE_ACCOUNT_JSON
      ? 'service_account'
      : process.env.APPS_SCRIPT_URL
        ? 'apps_script'
        : 'client_or_local';

    if (requestedTab && SHEET_GIDS[requestedTab]) {
      const csv = await fetchTabCsv(spreadsheetId, SHEET_GIDS[requestedTab]);
      res.status(200).json({
        ok: true,
        fetchedAt: new Date().toISOString(),
        spreadsheetId,
        writeConfigured: writeMode !== 'client_or_local',
        writeMode,
        tabs: { [requestedTab]: csv }
      });
      return;
    }

    const entries = await Promise.all(
      Object.entries(SHEET_GIDS).map(async ([key, gid]) => {
        const csv = await fetchTabCsv(spreadsheetId, gid);
        return [key, csv];
      })
    );

    res.status(200).json({
      ok: true,
      fetchedAt: new Date().toISOString(),
      spreadsheetId,
      writeConfigured: writeMode !== 'client_or_local',
      writeMode,
      tabs: Object.fromEntries(entries)
    });
  } catch (err) {
    res.status(502).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Erro ao consultar a planilha'
    });
  }
}
