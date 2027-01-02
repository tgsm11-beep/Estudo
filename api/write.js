import crypto from 'node:crypto';

const DEFAULT_SPREADSHEET_ID = '1W2kFEJlSTIypslGCFxg9f_TVsqr_jUpeZw-LMDKozX4';
const CYCLE_START_COLS = {
  1: 5,
  2: 12,
  3: 19,
  4: 26,
  5: 33,
  6: 40,
  7: 47,
  8: 54,
  9: 61,
  10: 68
};

function colIndexToLetter(index) {
  let n = index;
  let result = '';
  while (n >= 0) {
    result = String.fromCharCode((n % 26) + 65) + result;
    n = Math.floor(n / 26) - 1;
  }
  return result;
}

function isValidAppsScriptUrl(url) {
  if (!url || typeof url !== 'string') return false;
  try {
    const parsed = new URL(url.trim());
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname === 'script.google.com' &&
      parsed.pathname.startsWith('/macros/s/')
    );
  } catch {
    return false;
  }
}

function sanitizeSpreadsheetId(id) {
  if (!id || typeof id !== 'string') return null;
  return /^[a-zA-Z0-9_-]{20,80}$/.test(id) ? id : null;
}

function base64Url(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

async function getGoogleAccessToken(serviceAccount) {
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64Url(
    JSON.stringify({
      iss: serviceAccount.client_email,
      scope: 'https://www.googleapis.com/auth/spreadsheets',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600
    })
  );

  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${header}.${claim}`);
  const signature = signer
    .sign(serviceAccount.private_key, 'base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');

  const jwt = `${header}.${claim}.${signature}`;

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt
    })
  });

  if (!tokenRes.ok) {
    const text = await tokenRes.text();
    throw new Error(`Erro de autenticação Google Service Account: ${text.slice(0, 200)}`);
  }

  const tokenJson = await tokenRes.json();
  return tokenJson.access_token;
}

function buildValueRanges(operation) {
  if (operation.action === 'updateCycle' || operation.action === 'upsertCycle') {
    const rowNumber = Number(operation.rowNumber);
    const cycleNum = Number(operation.cycleNum);
    const explicitCol =
      operation.startCol !== undefined && operation.startCol !== null
        ? Number(operation.startCol)
        : NaN;
    const startCol =
      Number.isInteger(explicitCol) && explicitCol >= 0 && explicitCol <= 300
        ? explicitCol
        : CYCLE_START_COLS[cycleNum];
    if (!Number.isInteger(rowNumber) || rowNumber < 5 || rowNumber > 2000) {
      throw new Error(`Linha inválida para ciclo: ${operation.rowNumber}`);
    }
    if (!Number.isInteger(cycleNum) || cycleNum < 1 || cycleNum > 50 || startCol === undefined) {
      throw new Error(`Ciclo inválido: ${operation.cycleNum}`);
    }
    const sheetName = operation.sheetName || 'Registro de Questões';
    const startLetter = colIndexToLetter(startCol);
    const endLetter = colIndexToLetter(startCol + 3);
    // Escreve APENAS Data, Acertos (Seguros), Acertos (Com dúvida) e Erros — preservando fórmulas Total e Apr. (%)
    const values = operation.clear
      ? [['', '', '', '']]
      : [[
          operation.data?.date ?? '',
          operation.data?.seguros === '' || operation.data?.seguros == null ? '' : Number(operation.data.seguros),
          operation.data?.duvidas === '' || operation.data?.duvidas == null ? '' : Number(operation.data.duvidas),
          operation.data?.erros === '' || operation.data?.erros == null ? '' : Number(operation.data.erros)
        ]];

    return [
      {
        range: `'${sheetName}'!${startLetter}${rowNumber}:${endLetter}${rowNumber}`,
        values
      }
    ];
  }

  if (operation.action === 'updatePlanSession') {
    const sheetName = operation.sheetName;
    const colIndex = Number(operation.colIndex);
    const rows = operation.rows || {};
    if (!sheetName || !Number.isInteger(colIndex) || colIndex < 0 || colIndex > 60) {
      throw new Error('Parâmetros inválidos para sessão do Plano de Estudos');
    }
    const colLetter = colIndexToLetter(colIndex);
    const d = operation.data || {};
    const ranges = [];
    if (Number.isInteger(rows.activityRow)) {
      ranges.push({
        range: `'${sheetName}'!${colLetter}${rows.activityRow}`,
        values: [[d.activity ?? '']]
      });
    }
    if (Number.isInteger(rows.questionsRow)) {
      ranges.push({
        range: `'${sheetName}'!${colLetter}${rows.questionsRow}`,
        values: [[d.questions === '' || d.questions == null ? '' : d.questions]]
      });
    }
    if (Number.isInteger(rows.timeRow)) {
      ranges.push({
        range: `'${sheetName}'!${colLetter}${rows.timeRow}`,
        values: [[d.time ?? '']]
      });
    }
    if (Number.isInteger(rows.checkRow)) {
      ranges.push({
        range: `'${sheetName}'!${colLetter}${rows.checkRow}`,
        values: [[Boolean(d.checked)]]
      });
    }
    return ranges;
  }

  throw new Error(`Ação não suportada: ${operation.action}`);
}

async function writeViaServiceAccount(spreadsheetId, operations) {
  const sa = JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON);
  const accessToken = await getGoogleAccessToken(sa);
  const data = operations.flatMap(buildValueRanges);

  const apiUrl = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchUpdate`;
  const response = await fetch(apiUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      valueInputOption: 'USER_ENTERED',
      data
    })
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Google Sheets API HTTP ${response.status}: ${text.slice(0, 300)}`);
  }

  const result = await response.json();
  return {
    ok: true,
    mode: 'service_account',
    updatedCells: result.totalUpdatedCells || 0,
    updatedRanges: data.map((d) => d.range)
  };
}

async function writeViaAppsScript(scriptUrl, payload) {
  const response = await fetch(scriptUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'text/plain;charset=utf-8',
      Accept: 'application/json'
    },
    redirect: 'follow',
    body: JSON.stringify(payload)
  });

  const rawText = await response.text();
  let parsed = null;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    if (!response.ok) {
      throw new Error(`Apps Script retornou HTTP ${response.status}: ${rawText.slice(0, 220)}`);
    }
    throw new Error(
      'O endpoint do Apps Script não retornou JSON. Verifique se a implantação está publicada como "App da Web" com acesso "Qualquer pessoa".'
    );
  }

  if (!response.ok) {
    const err = new Error(parsed.error || `Erro no Apps Script (HTTP ${response.status})`);
    err.code = parsed.code || '';
    throw err;
  }

  if (parsed.ok === false) {
    if (parsed.code === 'HAS_HISTORY' || parsed.code === 'CONFIRM_REDUCE') {
      return { ...parsed, mode: 'apps_script' };
    }
    const err = new Error(parsed.error || `Erro no Apps Script (HTTP ${response.status})`);
    err.code = parsed.code || '';
    err.isAppError = true;
    throw err;
  }

  return { ...parsed, ok: true, mode: 'apps_script' };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');

  if (req.method === 'GET') {
    const mode = process.env.GOOGLE_SERVICE_ACCOUNT_JSON
      ? 'service_account'
      : process.env.APPS_SCRIPT_URL
        ? 'apps_script'
        : 'not_configured';
    res.status(200).json({ ok: true, configured: mode !== 'not_configured', mode });
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method not allowed' });
    return;
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const spreadsheetId =
      sanitizeSpreadsheetId(body.spreadsheetId) ||
      sanitizeSpreadsheetId(process.env.SPREADSHEET_ID) ||
      DEFAULT_SPREADSHEET_ID;
    const action = body.action;

    const envScriptUrl = process.env.APPS_SCRIPT_URL || '';
    const clientScriptUrl = typeof body.appsScriptUrl === 'string' ? body.appsScriptUrl.trim() : '';

    if (clientScriptUrl && !isValidAppsScriptUrl(clientScriptUrl)) {
      res.status(400).json({
        ok: false,
        error: 'URL do Apps Script inválida. Deve começar com https://script.google.com/macros/s/'
      });
      return;
    }

    const effectiveScriptUrl = clientScriptUrl || envScriptUrl;

    if (action === 'ping') {
      if (process.env.GOOGLE_SERVICE_ACCOUNT_JSON && !clientScriptUrl) {
        const sa = JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON);
        await getGoogleAccessToken(sa);
        res.status(200).json({ ok: true, mode: 'service_account', message: 'Service Account autenticada com sucesso.' });
        return;
      }
      if (!effectiveScriptUrl) {
        res.status(400).json({ ok: false, error: 'Nenhum endpoint de escrita configurado.' });
        return;
      }
      const result = await writeViaAppsScript(effectiveScriptUrl, {
        action: 'ping',
        spreadsheetId,
        profileId: body.profileId || '',
        studentToken: body.studentToken || '',
        secret: body.secret || process.env.APPS_SCRIPT_SECRET || ''
      });
      res.status(200).json(result);
      return;
    }

    const passthroughActions = new Set([
      'authStudent',
      'hoursLog',
      'logHours',
      'deleteHoursLog',
      'pdfChecklist',
      'savePdfChecklist',
      'syllabusMeta',
      'saveSyllabusMeta',
      'addSyllabusItems',
      'renameSyllabusItem',
      'deleteSyllabusItem',
      'syncSyllabus',
      'setSheetStructure',
      'createBlocksLegendSheet',
      'upsertBlocksLegend',
      'checkSheetHealth',
      'repairSheetHealth',
      'getEmailConfig',
      'configureEmail',
      'sendEmailNow',
      'sendExpiryRemindersNow',
      'testExpiryAlerts',
      'createStudy',
      'createSpreadsheet'
    ]);

    if (passthroughActions.has(action)) {
      if (!effectiveScriptUrl) {
        res.status(501).json({
          ok: false,
          code: 'WRITE_NOT_CONFIGURED',
          error:
            'Conecte a URL do Google Apps Script em "⚙ Sincronização & Perfis" para gerenciar disparos de e-mail, log de horas, conferência de PDF, prioridades, editor de edital, saúde da planilha, autenticação de aluno ou criar planilhas no Google Sheets.'
        });
        return;
      }
      const isEmailAction = [
        'getEmailConfig',
        'configureEmail',
        'sendEmailNow',
        'sendExpiryRemindersNow',
        'testExpiryAlerts'
      ].includes(action);
      const forwardPayload = {
        action,
        spreadsheetId,
        profileId: body.profileId || '',
        studentToken: isEmailAction ? '' : body.studentToken || body.token || '',
        secret:
          body.secret ||
          (isEmailAction ? process.env.EMAIL_ADMIN_SECRET || '' : '') ||
          process.env.APPS_SCRIPT_SECRET ||
          ''
      };
      const passthroughFields = [
        'idToken',
        'adminEmail',
        'adminUid',
        'adminSecret',
        'templateSpreadsheetId',
        'emailConfig',
        'spec',
        'entry',
        'pdfCheck',
        'metaEntries',
        'priorityMeta',
        'priority',
        'origin',
        'rowNumber',
        'criadoEm',
        'items',
        'targetType',
        'materia',
        'sigla',
        'oldMateria',
        'oldSigla',
        'newMateria',
        'newSigla',
        'topico',
        'oldTopico',
        'newTopico',
        'force',
        'onlyEmpty',
        'syllabusText',
        'text',
        'blocksMode',
        'structureMode',
        'mode',
        'blockMinutes',
        'minutesPerBlock',
        'confirmReduce',
        'applyToSheet',
        'examTitle',
        'studentName',
        'sheetName'
      ];
      for (const f of passthroughFields) {
        if (body[f] !== undefined) forwardPayload[f] = body[f];
      }

      const result = await writeViaAppsScript(effectiveScriptUrl, forwardPayload);
      res.status(200).json(result);
      return;
    }

    const operations =
      action === 'batch' && Array.isArray(body.operations)
        ? body.operations
        : [body];

    if (process.env.GOOGLE_SERVICE_ACCOUNT_JSON && !clientScriptUrl) {
      const result = await writeViaServiceAccount(spreadsheetId, operations);
      res.status(200).json(result);
      return;
    }

    if (effectiveScriptUrl) {
      const result = await writeViaAppsScript(effectiveScriptUrl, {
        action: 'batch',
        spreadsheetId,
        profileId: body.profileId || '',
        studentToken: body.studentToken || '',
        secret: body.secret || process.env.APPS_SCRIPT_SECRET || '',
        operations
      });
      res.status(200).json(result);
      return;
    }

    res.status(501).json({
      ok: false,
      code: 'WRITE_NOT_CONFIGURED',
      error:
        'Escrita na planilha ainda não conectada. Configure a URL do Google Apps Script em "Sincronização" (ou a variável APPS_SCRIPT_URL na Vercel).'
    });
  } catch (err) {
    const status = err && err.isAppError ? 400 : 500;
    res.status(status).json({
      ok: false,
      code: (err && err.code) || '',
      error: err instanceof Error ? err.message : 'Erro interno ao gravar na planilha'
    });
  }
}
