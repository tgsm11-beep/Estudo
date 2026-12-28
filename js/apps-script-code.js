export const APPS_SCRIPT_CODE = `/**
 * Painel de Estudo — TRT RS (AJAJ + TJAA)
 * Google Apps Script Web App para gravação segura na planilha.
 *
 * 1. Na planilha, abra: Extensões -> Apps Script
 * 2. Cole todo este código e salve
 * 3. Clique em: Implantar -> Nova implantação -> App da Web
 *    - Executar como: Eu
 *    - Quem pode acessar: Qualquer pessoa
 * 4. Copie a URL (/exec) e cole em "Sincronização" no Painel.
 */

var OPTIONAL_SECRET = '';

var CYCLE_START_COLS = {
  1: 5, 2: 12, 3: 19, 4: 26, 5: 33,
  6: 40, 7: 47, 8: 54, 9: 61, 10: 68
};

function doGet() {
  return jsonResponse({ ok: true, service: 'Painel TRT RS' });
}

function doPost(e) {
  try {
    var payload = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (OPTIONAL_SECRET && payload.secret !== OPTIONAL_SECRET) {
      return jsonResponse({ ok: false, error: 'Chave secreta inválida.' });
    }
    var ss = payload.spreadsheetId
      ? SpreadsheetApp.openById(payload.spreadsheetId)
      : SpreadsheetApp.getActiveSpreadsheet();

    if (payload.action === 'ping') {
      return jsonResponse({
        ok: true,
        spreadsheetTitle: ss.getName(),
        message: 'Conexão verificada com sucesso!'
      });
    }

    var ops = payload.action === 'batch' && Array.isArray(payload.operations)
      ? payload.operations
      : [payload];

    for (var i = 0; i < ops.length; i++) {
      applyOperation_(ss, ops[i]);
    }
    SpreadsheetApp.flush();
    return jsonResponse({ ok: true, updatedOperations: ops.length });
  } catch (err) {
    return jsonResponse({ ok: false, error: err && err.message ? err.message : String(err) });
  }
}

function applyOperation_(ss, op) {
  if (op.action === 'updateCycle') {
    var sheet = ss.getSheetByName(op.sheetName || 'Registro de Questões');
    if (!sheet) throw new Error('Aba não encontrada: ' + op.sheetName);
    var row = Number(op.rowNumber);
    var explicitCol = op.startCol !== undefined && op.startCol !== null ? Number(op.startCol) : NaN;
    var startCol0 =
      !isNaN(explicitCol) && explicitCol === Math.floor(explicitCol) && explicitCol >= 0 && explicitCol <= 300
        ? explicitCol
        : CYCLE_START_COLS[Number(op.cycleNum)];
    if (!row || row < 5 || startCol0 === undefined) throw new Error('Coordenadas inválidas');

    var range = sheet.getRange(row, startCol0 + 1, 1, 4);
    if (op.clear) {
      range.clearContent();
      return;
    }
    var d = op.data || {};
    var seguros = d.seguros === '' || d.seguros == null ? '' : Number(d.seguros);
    var duvidas = d.duvidas === '' || d.duvidas == null ? '' : Number(d.duvidas);
    var erros   = d.erros   === '' || d.erros   == null ? '' : Number(d.erros);
    range.setValues([[d.date || '', seguros, duvidas, erros]]);
    return;
  }

  if (op.action === 'updatePlanSession') {
    var planSheet = ss.getSheetByName(op.sheetName);
    if (!planSheet) throw new Error('Aba do plano não encontrada: ' + op.sheetName);
    var col1 = Number(op.colIndex) + 1;
    var rows = op.rows || {};
    var data = op.data || {};
    if (rows.activityRow)  planSheet.getRange(rows.activityRow, col1).setValue(data.activity || '');
    if (rows.questionsRow) planSheet.getRange(rows.questionsRow, col1).setValue(data.questions === '' || data.questions == null ? '' : data.questions);
    if (rows.timeRow)      planSheet.getRange(rows.timeRow, col1).setValue(data.time || '');
    if (rows.checkRow)     planSheet.getRange(rows.checkRow, col1).setValue(Boolean(data.checked));
    return;
  }
  throw new Error('Ação desconhecida: ' + op.action);
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}`;
