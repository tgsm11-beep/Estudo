/**
 * Painel de Estudo — TRT RS (AJAJ + TJAA)
 * Google Apps Script Web App para gravação segura na planilha.
 *
 * Como instalar (2 minutos):
 * 1. Na sua planilha Google, abra: Extensões → Apps Script
 * 2. Apague o conteúdo inicial e cole TODO este código
 * 3. (Opcional) Defina uma chave secreta em OPTIONAL_SECRET abaixo
 * 4. Clique em: Implantar → Nova implantação → Tipo: App da Web
 *    - Executar como: Eu (sua conta)
 *    - Quem pode acessar: Qualquer pessoa
 * 5. Copie a URL gerada (https://script.google.com/macros/s/.../exec)
 * 6. Cole no botão "Sincronização" do Painel ou na variável APPS_SCRIPT_URL na Vercel.
 */

var OPTIONAL_SECRET = ''; // Opcional: se preencher, informe o mesmo valor no Painel

var CYCLE_START_COLS = {
  1: 5,  // F..I (preserva J=Total e K=Apr.%)
  2: 12, // M..P
  3: 19, // T..W
  4: 26, // AA..AD
  5: 33, // AH..AK
  6: 40, // AO..AR
  7: 47, // AV..AY
  8: 54, // BC..BF
  9: 61, // BJ..BM
  10: 68 // BQ..BT
};

function doGet() {
  return jsonResponse({
    ok: true,
    service: 'Painel de Estudo — TRT RS (Apps Script)',
    timestamp: new Date().toISOString()
  });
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

    var ops =
      payload.action === 'batch' && Array.isArray(payload.operations)
        ? payload.operations
        : [payload];

    var updated = 0;
    for (var i = 0; i < ops.length; i++) {
      applyOperation_(ss, ops[i]);
      updated++;
    }

    SpreadsheetApp.flush();

    return jsonResponse({
      ok: true,
      updatedOperations: updated,
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    return jsonResponse({
      ok: false,
      error: err && err.message ? err.message : String(err)
    });
  }
}

function applyOperation_(ss, op) {
  if (op.action === 'updateCycle') {
    var sheet = ss.getSheetByName(op.sheetName || 'Registro de Questões');
    if (!sheet) throw new Error('Aba não encontrada: ' + (op.sheetName || 'Registro de Questões'));

    var row = Number(op.rowNumber);
    var cycleNum = Number(op.cycleNum);
    var explicitCol = op.startCol !== undefined && op.startCol !== null ? Number(op.startCol) : NaN;
    var startCol0 =
      !isNaN(explicitCol) && explicitCol === Math.floor(explicitCol) && explicitCol >= 0 && explicitCol <= 300
        ? explicitCol
        : CYCLE_START_COLS[cycleNum];

    if (!row || row < 5) throw new Error('Linha inválida: ' + row);
    if (startCol0 === undefined) throw new Error('Ciclo inválido: ' + cycleNum);

    // 1-based column in Apps Script: startCol0 + 1; escreve APENAS 4 colunas (preserva fórmulas Total e Apr. %)
    var range = sheet.getRange(row, startCol0 + 1, 1, 4);
    if (op.clear) {
      range.clearContent();
      return;
    }

    var d = op.data || {};
    var seguros = d.seguros === '' || d.seguros === null || d.seguros === undefined ? '' : Number(d.seguros);
    var duvidas = d.duvidas === '' || d.duvidas === null || d.duvidas === undefined ? '' : Number(d.duvidas);
    var erros   = d.erros   === '' || d.erros   === null || d.erros   === undefined ? '' : Number(d.erros);

    range.setValues([[d.date || '', seguros, duvidas, erros]]);
    return;
  }

  if (op.action === 'updatePlanSession') {
    var planSheet = ss.getSheetByName(op.sheetName);
    if (!planSheet) throw new Error('Aba do plano não encontrada: ' + op.sheetName);

    var col1 = Number(op.colIndex) + 1;
    var rows = op.rows || {};
    var data = op.data || {};

    // Nunca altera a linha Status (fórmula automática da planilha)
    if (rows.activityRow) {
      planSheet.getRange(rows.activityRow, col1).setValue(data.activity || '');
    }
    if (rows.questionsRow) {
      var qVal = data.questions === '' || data.questions === null || data.questions === undefined ? '' : data.questions;
      planSheet.getRange(rows.questionsRow, col1).setValue(qVal);
    }
    if (rows.timeRow) {
      planSheet.getRange(rows.timeRow, col1).setValue(data.time || '');
    }
    if (rows.checkRow) {
      planSheet.getRange(rows.checkRow, col1).setValue(Boolean(data.checked));
    }
    return;
  }

  throw new Error('Ação desconhecida: ' + op.action);
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}
