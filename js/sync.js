const PENDING_KEY = 'estudo_trtrs_pending_ops_v1';
const SETTINGS_KEY = 'estudo_trtrs_settings_v1';

export function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return {
      appsScriptUrl: parsed.appsScriptUrl || window.ESTUDO_CONFIG?.appsScriptUrl || '',
      secret: parsed.secret || '',
      theme: parsed.theme || 'light'
    };
  } catch {
    return { appsScriptUrl: '', secret: '', theme: 'light' };
  }
}

export function saveSettings(partial) {
  const current = loadSettings();
  const next = { ...current, ...partial };
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
  return next;
}

export function loadPendingOps() {
  try {
    const raw = localStorage.getItem(PENDING_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function savePendingOps(ops) {
  localStorage.setItem(PENDING_KEY, JSON.stringify(ops));
  return ops;
}

export function upsertPendingOp(key, op) {
  const ops = loadPendingOps();
  ops[key] = { ...op, savedAt: new Date().toISOString() };
  return savePendingOps(ops);
}

export function removePendingOp(key) {
  const ops = loadPendingOps();
  delete ops[key];
  return savePendingOps(ops);
}

export function clearAllPendingOps() {
  return savePendingOps({});
}

/**
 * Busca todas as abas via /api/sheets (Vercel Function, zero CORS) com fallback automático para CSV direto.
 */
export async function fetchAllSheetTabs(config) {
  const apiUrl = `${config.apiBase || '/api'}/sheets?spreadsheetId=${encodeURIComponent(config.spreadsheetId)}`;
  try {
    const res = await fetch(apiUrl, { cache: 'no-store' });
    if (res.ok) {
      const json = await res.json();
      if (json.ok && json.tabs) {
        return {
          source: 'api',
          fetchedAt: json.fetchedAt,
          writeConfiguredServer: Boolean(json.writeConfigured),
          writeModeServer: json.writeMode || 'client_or_local',
          tabs: json.tabs
        };
      }
    }
  } catch {
    // Fallback para CSV direto (ex: GitHub Pages ou abertura estática)
  }

  // Fallback direto: tenta export CSV por GID e gviz/tq para Registro
  const tabKeys = ['inicio', 'registro', 'controle', 'plano1', 'plano2', 'plano3'];
  const tabs = {};
  await Promise.all(
    tabKeys.map(async (k) => {
      const sheetDef = config.sheets[k];
      if (!sheetDef) return;
      try {
        const res = await fetch(config.exportCsvUrl(sheetDef.gid), { cache: 'no-store' });
        if (res.ok) {
          tabs[k] = await res.text();
        }
      } catch {
        if (k === 'registro') {
          const res = await fetch(config.csvUrl, { cache: 'no-store' });
          if (res.ok) tabs[k] = await res.text();
        }
      }
    })
  );

  if (!tabs.registro) {
    throw new Error('Não foi possível carregar os dados da planilha. Verifique sua conexão ou permissões da planilha.');
  }

  return {
    source: 'direct_csv',
    fetchedAt: new Date().toISOString(),
    writeConfiguredServer: false,
    writeModeServer: 'client_or_local',
    tabs
  };
}

/**
 * Envia uma ou mais operações para a planilha via /api/write (Apps Script proxy ou Service Account).
 * Se a escrita na planilha ainda não estiver configurada, retorna { synced: false, queuedLocally: true }.
 */
export async function pushOperationsToSheet(operations, config, settings, serverWriteConfigured) {
  const hasRemoteTarget = Boolean(serverWriteConfigured || settings.appsScriptUrl);
  if (!hasRemoteTarget) {
    return {
      synced: false,
      queuedLocally: true,
      reason: 'not_configured'
    };
  }

  const payload = {
    action: 'batch',
    spreadsheetId: config.spreadsheetId,
    appsScriptUrl: settings.appsScriptUrl || '',
    secret: settings.secret || '',
    operations
  };

  const apiUrl = `${config.apiBase || '/api'}/write`;
  try {
    const res = await fetch(apiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) {
      if (data.code === 'WRITE_NOT_CONFIGURED') {
        return { synced: false, queuedLocally: true, reason: 'not_configured' };
      }
      throw new Error(data.error || `Erro HTTP ${res.status}`);
    }
    return { synced: true, result: data };
  } catch (err) {
    return {
      synced: false,
      queuedLocally: true,
      reason: 'error',
      error: err instanceof Error ? err.message : 'Falha na comunicação com o servidor'
    };
  }
}

export async function testWriteConnection(config, appsScriptUrl, secret) {
  const res = await fetch(`${config.apiBase || '/api'}/write`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'ping',
      spreadsheetId: config.spreadsheetId,
      appsScriptUrl: appsScriptUrl || '',
      secret: secret || ''
    })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || `Erro HTTP ${res.status}`);
  }
  return data;
}

export function downloadFile(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportRegistroCsv(enrichedItems) {
  const header = [
    'Linha',
    'Sigla',
    'Matéria',
    'Filtro de Questões',
    'Bloco',
    'Ciclo',
    'Data',
    'Acertos Seguros',
    'Acertos Com Dúvida',
    'Erros',
    'Total',
    'Aproveitamento (%)'
  ];
  const lines = [header.join(';')];
  for (const item of enrichedItems) {
    if (item.cycleList.length === 0) continue;
    for (const c of item.cycleList) {
      const row = [
        item.rowNumber,
        item.sigla,
        `"${item.materia.replace(/"/g, '""')}"`,
        `"${item.filtro.replace(/"/g, '""')}"`,
        `Bloco ${item.bloco}`,
        c.cycleNum,
        `"${c.date}"`,
        c.seguros,
        c.duvidas,
        c.erros,
        c.total,
        c.aproveitamento !== null ? c.aproveitamento.toFixed(2).replace('.', ',') : ''
      ];
      lines.push(row.join(';'));
    }
  }
  downloadFile(
    `registro-questoes-trt-rs-${new Date().toISOString().slice(0, 10)}.csv`,
    '\uFEFF' + lines.join('\n'),
    'text/csv;charset=utf-8'
  );
}
