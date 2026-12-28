/**
 * Painel de Estudo — TRT RS (AJAJ + TJAA)
 * Google Apps Script Web App para gravação segura na planilha + relatório diário por e-mail.
 *
 * Como instalar a gravação (2 minutos):
 * 1. Na sua planilha Google, abra: Extensões → Apps Script
 * 2. Apague o conteúdo inicial e cole TODO este código
 * 3. (Opcional) Defina uma chave secreta em OPTIONAL_SECRET abaixo
 * 4. Clique em: Implantar → Nova implantação → Tipo: App da Web
 *    - Executar como: Eu (sua conta)
 *    - Quem pode acessar: Qualquer pessoa
 * 5. Copie a URL gerada (https://script.google.com/macros/s/.../exec)
 * 6. Cole no botão "Sincronização" do Painel ou na variável APPS_SCRIPT_URL na Vercel.
 *
 * Como ativar o relatório diário por e-mail (07:00):
 * 1. Em Configurações do projeto → Propriedades do script, configure (opcional):
 *      EMAIL_TO       (ex.: "tgsm11@gmail.com")
 *      TARGET_WEEKS   (ex.: "16")
 *      START_DATE     (ex.: "2026-12-28")
 *      APP_URL        (ex.: "https://estudo-aprovacao.vercel.app/#dashboard")
 *      SPREADSHEET_ID (opcional se o script estiver vinculado à planilha)
 * 2. Execute UMA vez manualmente a função criarTriggerDiarioEstudo() e autorize as permissões.
 */

var OPTIONAL_SECRET = ''; // Opcional: se preencher, informe o mesmo valor no Painel
var DEFAULT_SPREADSHEET_ID = '1W2kFEJlSTIypslGCFxg9f_TVsqr_jUpeZw-LMDKozX4';
var DEFAULT_SHEET_NAME = 'Registro de Questões';

var CYCLE_BLOCKS = [
  { num: 1,  startCol: 5  }, // F..K (escreve F..I, preserva J=Total e K=Apr.%)
  { num: 2,  startCol: 12 }, // M..R
  { num: 3,  startCol: 19 }, // T..Y
  { num: 4,  startCol: 26 }, // AA..AF
  { num: 5,  startCol: 33 }, // AH..AM
  { num: 6,  startCol: 40 }, // AO..AT
  { num: 7,  startCol: 47 }, // AV..BA
  { num: 8,  startCol: 54 }, // BC..BH
  { num: 9,  startCol: 61 }, // BJ..BO
  { num: 10, startCol: 68 }  // BQ..BV
];

var CYCLE_START_COLS = {
  1: 5, 2: 12, 3: 19, 4: 26, 5: 33,
  6: 40, 7: 47, 8: 54, 9: 61, 10: 68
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
      : SpreadsheetApp.openById(resolveSpreadsheetId_());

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
    var sheet = ss.getSheetByName(op.sheetName || DEFAULT_SHEET_NAME);
    if (!sheet) throw new Error('Aba não encontrada: ' + (op.sheetName || DEFAULT_SHEET_NAME));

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

function resolveSpreadsheetId_() {
  var propId = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (propId) return propId.trim();
  var active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) return active.getId();
  return DEFAULT_SPREADSHEET_ID;
}

function toNum_(val) {
  if (typeof val === 'number') return isNaN(val) ? 0 : val;
  var cleaned = String(val || '').replace(/\./g, '').replace(',', '.').replace(/[^\d.-]/g, '');
  var n = Number(cleaned);
  return isNaN(n) ? 0 : n;
}

function escapeHtml_(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function parseBrDate_(str) {
  var raw = String(str || '').trim();
  if (!raw) return null;

  var full = raw.match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (full) {
    var year = full[3].length === 2 ? 2000 + Number(full[3]) : Number(full[3]);
    return new Date(year, Number(full[2]) - 1, Number(full[1]));
  }

  // Datas curtas como "15,19, 25/10" -> usa a última data informada no ano atual
  var shortMatch = raw.match(/(\d{1,2})\s*\/\s*(\d{1,2})(?!\/\d)/);
  if (shortMatch) {
    return new Date(new Date().getFullYear(), Number(shortMatch[2]) - 1, Number(shortMatch[1]));
  }
  return null;
}

/**
 * Disparo automático de e-mail — Estudo / Progresso do Edital
 * Configure o destinatário e as semanas em Propriedades do Script:
 *   EMAIL_TO       (ex.: "tgsm11@gmail.com")
 *   TARGET_WEEKS   (ex.: "16")
 *   START_DATE     (ex.: "2026-12-28")
 *   APP_URL        (ex.: "https://estudo-aprovacao.vercel.app/#dashboard")
 */
function enviarRelatorioEstudo() {
  var props = PropertiesService.getScriptProperties();
  var emailTo =
    props.getProperty('EMAIL_TO') ||
    Session.getActiveUser().getEmail() ||
    Session.getEffectiveUser().getEmail();
  if (!emailTo) {
    throw new Error('Defina a propriedade EMAIL_TO em Configurações do projeto → Propriedades do script.');
  }

  var targetWeeks = Math.max(1, Number(props.getProperty('TARGET_WEEKS') || 16));
  var startDateStr = props.getProperty('START_DATE') || '2026-12-28';
  var appUrl = props.getProperty('APP_URL') || 'https://estudo-aprovacao.vercel.app/#dashboard';

  var ss = SpreadsheetApp.openById(resolveSpreadsheetId_());
  var sh = ss.getSheetByName(DEFAULT_SHEET_NAME);
  if (!sh) throw new Error('Aba "' + DEFAULT_SHEET_NAME + '" não encontrada.');

  var lastRow = sh.getLastRow();
  var values = sh.getRange(1, 1, lastRow, 74).getDisplayValues(); // até BV

  var currentMat = '';
  var currentFiltro = '';
  var totalTopicos = 0;
  var estudados = 0;
  var totalQuestoes = 0;
  var totalSeguros = 0;
  var totalDuvida = 0;
  var totalErros = 0;

  var topicosStats = [];
  var today = new Date();
  var msDay = 24 * 60 * 60 * 1000;

  for (var i = 4; i < values.length; i++) {
    var r = values[i];
    var m = String(r[1] || '').trim();
    var filtro = String(r[2] || '').trim();
    var bloco = String(r[3] || '').trim();

    if (m && !filtro && !bloco) {
      currentMat = m;
      currentFiltro = '';
      continue;
    }
    if (m) {
      currentMat = m;
      if (filtro) currentFiltro = filtro;
    } else if (filtro) {
      currentFiltro = filtro;
    }
    if (!filtro && !bloco) continue;
    var effFiltro = filtro || currentFiltro || 'Geral';

    totalTopicos++;
    var seg = 0, duv = 0, err = 0, tot = 0;
    var lastDate = null;

    for (var j = 0; j < CYCLE_BLOCKS.length; j++) {
      var s = CYCLE_BLOCKS[j].startCol;
      var dStr = String(r[s] || '').trim();
      var cSeg = toNum_(r[s + 1]);
      var cDuv = toNum_(r[s + 2]);
      var cErr = toNum_(r[s + 3]);
      var cTot = toNum_(r[s + 4]) || (cSeg + cDuv + cErr);

      if (dStr || cTot > 0) {
        seg += cSeg;
        duv += cDuv;
        err += cErr;
        tot += cTot;
        var parsed = parseBrDate_(dStr);
        if (parsed && (!lastDate || parsed > lastDate)) lastDate = parsed;
      }
    }

    if (tot > 0) {
      estudados++;
      totalQuestoes += tot;
      totalSeguros += seg;
      totalDuvida += duv;
      totalErros += err;

      var apr = ((seg + duv) / tot) * 100;
      var doubtRate = (seg + duv) > 0 ? (duv / (seg + duv)) * 100 : 0;
      var daysSince = lastDate ? Math.floor((today - lastDate) / msDay) : null;

      topicosStats.push({
        materia: currentMat || 'Geral',
        filtro: effFiltro,
        bloco: bloco,
        tot: tot,
        apr: apr,
        doubtRate: doubtRate,
        daysSince: daysSince
      });
    }
  }

  var faltam = Math.max(0, totalTopicos - estudados);
  var pctEdital = totalTopicos > 0 ? ((estudados / totalTopicos) * 100).toFixed(1) : '0.0';
  var aprGeral = totalQuestoes > 0 ? (((totalSeguros + totalDuvida) / totalQuestoes) * 100).toFixed(1) : '0.0';

  var start = new Date(startDateStr + 'T00:00:00');
  var elapsedDays = Math.max(0, Math.floor((today - start) / msDay));
  var remainingWeeks = Math.max(0.14, (targetWeeks * 7 - elapsedDays) / 7);
  var ritmoSemanal = (faltam / remainingWeeks).toFixed(1);

  var piorDesempenho = topicosStats
    .slice()
    .sort(function (a, b) { return a.apr - b.apr || b.doubtRate - a.doubtRate; })
    .slice(0, 5);

  var revisaoAtrasada = topicosStats
    .filter(function (t) { return t.daysSince !== null && t.daysSince >= 30; })
    .sort(function (a, b) { return b.daysSince - a.daysSince; })
    .slice(0, 5);

  var piorHtml = piorDesempenho.length
    ? piorDesempenho.map(function (t) {
        var blk = t.bloco ? ' (' + escapeHtml_(t.bloco) + ')' : '';
        return '<li><strong>' + escapeHtml_(t.materia) + ':</strong> ' + escapeHtml_(t.filtro) + blk +
          ' — ' + t.apr.toFixed(1) + '% (dúvida: ' + t.doubtRate.toFixed(0) + '%, ' + t.tot + ' questões)</li>';
      }).join('')
    : '<li>Nenhum tópico abaixo da meta ainda.</li>';

  var atrasoHtml = revisaoAtrasada.length
    ? revisaoAtrasada.map(function (t) {
        var blk = t.bloco ? ' (' + escapeHtml_(t.bloco) + ')' : '';
        return '<li><strong>' + escapeHtml_(t.materia) + ':</strong> ' + escapeHtml_(t.filtro) + blk +
          ' — há ' + t.daysSince + ' dias</li>';
      }).join('')
    : '<li>Nenhuma revisão atrasada!</li>';

  var html =
    '<div style="font-family:Arial,sans-serif;max-width:600px;color:#0f172a">' +
      '<h2 style="margin-bottom:4px">Resumo de Estudo — Meta de ' + targetWeeks + ' semanas</h2>' +
      '<p style="color:#64748b;margin-top:0">Atualizado em ' + Utilities.formatDate(today, 'America/Sao_Paulo', 'dd/MM/yyyy HH:mm') + '</p>' +
      '<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:12px 16px;margin:16px 0">' +
        '<p style="margin:4px 0"><strong>Progresso do edital:</strong> ' + estudados + '/' + totalTopicos + ' tópicos (' + pctEdital + '%)</p>' +
        '<p style="margin:4px 0"><strong>Faltam:</strong> ' + faltam + ' tópicos · <strong>Ritmo necessário:</strong> ' + ritmoSemanal + ' tópicos/semana</p>' +
        '<p style="margin:4px 0"><strong>Questões resolvidas:</strong> ' + totalQuestoes + ' · <strong>Aproveitamento geral:</strong> ' + aprGeral + '%</p>' +
      '</div>' +
      '<h3>Pontos de melhoria (menor acerto / maior dúvida)</h3>' +
      '<ul>' + piorHtml + '</ul>' +
      '<h3>Revisões atrasadas (30+ dias)</h3>' +
      '<ul>' + atrasoHtml + '</ul>' +
      '<p style="margin-top:20px">' +
        '<a href="' + escapeHtml_(appUrl) + '" style="background:#1b4d3e;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none;font-weight:bold">' +
          'Abrir Painel Estudo' +
        '</a>' +
      '</p>' +
    '</div>';

  MailApp.sendEmail({
    to: emailTo,
    subject: '[Estudo] ' + pctEdital + '% do edital · Faltam ' + faltam + ' tópicos (' + ritmoSemanal + '/sem)',
    htmlBody: html
  });
}

/**
 * Execute UMA vez manualmente no editor do Apps Script para criar o disparo diário às 07:00.
 */
function criarTriggerDiarioEstudo() {
  ScriptApp.getProjectTriggers()
    .filter(function (t) { return t.getHandlerFunction() === 'enviarRelatorioEstudo'; })
    .forEach(function (t) { ScriptApp.deleteTrigger(t); });

  ScriptApp.newTrigger('enviarRelatorioEstudo')
    .timeBased()
    .everyDays(1)
    .atHour(7)
    .create();
}

/**
 * Remove o disparo diário automático de e-mail.
 */
function removerTriggerDiarioEstudo() {
  ScriptApp.getProjectTriggers()
    .filter(function (t) { return t.getHandlerFunction() === 'enviarRelatorioEstudo'; })
    .forEach(function (t) { ScriptApp.deleteTrigger(t); });
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}
