/**
 * Painel de Estudo — Google Apps Script Web App
 * Recursos:
 *  - Gravação segura na planilha (preservando fórmulas Total, Apr.% e Status)
 *  - Disparo automático de e-mails configurável diretamente pelo app (frequência, dias, horário e teste)
 *  - Criação de nova planilha completa do zero no Google Sheets (Início, Registro com 10 ciclos,
 *    Controle por Bloco e Plano de Estudos preenchido a partir do edital em PDF)
 *
 * Como instalar / atualizar (2 minutos):
 * 1. Na sua planilha Google, abra: Extensões → Apps Script
 * 2. Apague o conteúdo anterior e cole TODO este código e salve
 * 3. Clique em: Implantar → Nova implantação (ou Gerenciar implantações → Nova versão) → Tipo: App da Web
 *    - Executar como: Eu (sua conta)
 *    - Quem pode acessar: Qualquer pessoa
 * 4. Autorize as permissões (Sheets, Drive, Gmail/MailApp e Triggers)
 * 5. Copie a URL (/exec) e cole em "⚙ Sincronização & Perfis" no Painel.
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
  { num: 8,  startCol: 54 }, // BC..BF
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
    service: 'Painel de Estudo (Apps Script v2)',
    features: ['write', 'email_schedule', 'create_spreadsheet'],
    timestamp: new Date().toISOString()
  });
}

function doPost(e) {
  try {
    var payload = JSON.parse((e && e.postData && e.postData.contents) || '{}');

    if (OPTIONAL_SECRET && payload.secret !== OPTIONAL_SECRET) {
      return jsonResponse({ ok: false, error: 'Chave secreta inválida.' });
    }

    if (payload.action === 'createStudy' || payload.action === 'createSpreadsheet') {
      return jsonResponse(createStudy_(payload));
    }

    if (payload.action === 'getEmailConfig') {
      return jsonResponse(getEmailConfig_());
    }

    if (payload.action === 'configureEmail') {
      return jsonResponse(configureEmail_(payload.emailConfig || {}, payload.spreadsheetId));
    }

    if (payload.action === 'sendEmailNow') {
      var sent = enviarRelatorioEstudo(
        Object.assign({ force: true, spreadsheetId: payload.spreadsheetId }, payload.emailConfig || {})
      );
      return jsonResponse({
        ok: true,
        sentTo: sent.sentTo,
        subject: sent.subject,
        message: 'Relatório enviado agora para ' + sent.sentTo + '!'
      });
    }

    var ss = payload.spreadsheetId
      ? SpreadsheetApp.openById(payload.spreadsheetId)
      : SpreadsheetApp.openById(resolveSpreadsheetId_());

    if (payload.action === 'ping') {
      return jsonResponse({
        ok: true,
        spreadsheetTitle: ss.getName(),
        features: ['write', 'email_schedule', 'create_spreadsheet'],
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

/* ============================================================================
   Gravação de ciclos e sessões do Plano de Estudos
   ============================================================================ */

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

/* ============================================================================
   Utilitários compartilhados
   ============================================================================ */

function colIndexToLetter_(index) {
  var n = index;
  var result = '';
  while (n >= 0) {
    result = String.fromCharCode((n % 26) + 65) + result;
    n = Math.floor(n / 26) - 1;
  }
  return result;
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

  var shortMatch = raw.match(/(\d{1,2})\s*\/\s*(\d{1,2})(?!\/\d)/);
  if (shortMatch) {
    return new Date(new Date().getFullYear(), Number(shortMatch[2]) - 1, Number(shortMatch[1]));
  }
  return null;
}

/* ============================================================================
   Agendamento e envio de relatórios por e-mail
   ============================================================================ */

function getEmailConfig_() {
  var props = PropertiesService.getScriptProperties();
  var triggers = ScriptApp.getProjectTriggers().filter(function (t) {
    return t.getHandlerFunction() === 'enviarRelatorioEstudo';
  });

  var studyDaysRaw = props.getProperty('EMAIL_STUDY_DAYS') || '1,2,3,4,5,6';
  var studyDays = studyDaysRaw
    .split(',')
    .map(function (d) { return Number(d.trim()); })
    .filter(function (d) { return !isNaN(d) && d >= 0 && d <= 6; });

  return {
    ok: true,
    config: {
      emailTo:
        props.getProperty('EMAIL_TO') ||
        Session.getActiveUser().getEmail() ||
        Session.getEffectiveUser().getEmail() ||
        '',
      enabled: props.getProperty('EMAIL_ENABLED') !== 'false' && triggers.length > 0,
      schedule: props.getProperty('EMAIL_SCHEDULE') || (triggers.length > 0 ? 'daily' : 'off'),
      hour: Number(props.getProperty('EMAIL_HOUR') || 7),
      weekday: props.getProperty('EMAIL_WEEKDAY') || 'SUNDAY',
      studyDays: studyDays.length ? studyDays : [1, 2, 3, 4, 5, 6],
      targetWeeks: Number(props.getProperty('TARGET_WEEKS') || 16),
      startDate: props.getProperty('START_DATE') || '2026-12-28',
      appUrl: props.getProperty('APP_URL') || 'https://estudo-aprovacao.vercel.app/#dashboard',
      spreadsheetId: resolveSpreadsheetId_(),
      activeTriggersCount: triggers.length
    }
  };
}

function configureEmail_(cfg, fallbackSpreadsheetId) {
  var props = PropertiesService.getScriptProperties();
  var schedule = String(cfg.schedule || 'daily');
  var enabled = cfg.enabled !== false && schedule !== 'off';
  var hour = Math.max(0, Math.min(23, Math.floor(Number(cfg.hour !== undefined ? cfg.hour : 7))));
  var weekday = String(cfg.weekday || 'SUNDAY').toUpperCase();
  var validWeekdays = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
  if (validWeekdays.indexOf(weekday) === -1) weekday = 'SUNDAY';

  var studyDays = Array.isArray(cfg.studyDays)
    ? cfg.studyDays
        .map(function (d) { return Number(d); })
        .filter(function (d) { return !isNaN(d) && d >= 0 && d <= 6; })
    : [1, 2, 3, 4, 5, 6];

  var updates = {
    EMAIL_ENABLED: enabled ? 'true' : 'false',
    EMAIL_SCHEDULE: enabled ? schedule : 'off',
    EMAIL_HOUR: String(hour),
    EMAIL_WEEKDAY: weekday,
    EMAIL_STUDY_DAYS: studyDays.join(',')
  };

  if (cfg.emailTo) updates.EMAIL_TO = String(cfg.emailTo).trim();
  if (cfg.targetWeeks) updates.TARGET_WEEKS = String(Math.max(1, Math.round(Number(cfg.targetWeeks))));
  if (cfg.startDate) updates.START_DATE = String(cfg.startDate).trim();
  if (cfg.appUrl) updates.APP_URL = String(cfg.appUrl).trim();
  if (cfg.spreadsheetId || fallbackSpreadsheetId) {
    updates.SPREADSHEET_ID = String(cfg.spreadsheetId || fallbackSpreadsheetId).trim();
  }

  props.setProperties(updates, false);

  // Recria o trigger conforme o cronograma escolhido
  removerTriggerDiarioEstudo();

  if (enabled) {
    var builder = ScriptApp.newTrigger('enviarRelatorioEstudo').timeBased().atHour(hour);
    if (schedule === 'weekly') {
      builder.onWeekDay(ScriptApp.WeekDay[weekday]).create();
    } else {
      // 'daily', 'weekdays' e 'study_days' executam todo dia no horário e filtram o dia da semana em enviarRelatorioEstudo()
      builder.everyDays(1).create();
    }
  }

  var desc = !enabled
    ? 'Disparos automáticos pausados.'
    : schedule === 'weekly'
      ? 'E-mail semanal agendado (' + weekday + ' às ' + String(hour).padStart(2, '0') + ':00).'
      : schedule === 'study_days'
        ? 'E-mail agendado nos dias de estudo às ' + String(hour).padStart(2, '0') + ':00.'
        : schedule === 'weekdays'
          ? 'E-mail agendado de segunda a sexta às ' + String(hour).padStart(2, '0') + ':00.'
          : 'E-mail diário agendado às ' + String(hour).padStart(2, '0') + ':00.';

  return {
    ok: true,
    message: desc,
    config: getEmailConfig_().config
  };
}

/**
 * Disparo automático de e-mail — Estudo / Progresso do Edital
 * Pode ser executado manualmente, via trigger ou pelo botão "Enviar agora" no app.
 */
function enviarRelatorioEstudo(opts) {
  opts = opts || {};
  var props = PropertiesService.getScriptProperties();
  var force = Boolean(opts.force);

  if (!force) {
    var enabledFlag = props.getProperty('EMAIL_ENABLED');
    var schedule = props.getProperty('EMAIL_SCHEDULE') || 'daily';
    if (enabledFlag === 'false' || schedule === 'off') {
      return { skipped: true, reason: 'disabled' };
    }

    // Dia da semana atual no fuso America/Sao_Paulo (0=Dom..6=Sáb)
    var isoDow = Number(Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'u')); // 1=Mon..7=Sun
    var jsDow = isoDow === 7 ? 0 : isoDow;

    if (schedule === 'weekdays' && (jsDow === 0 || jsDow === 6)) {
      return { skipped: true, reason: 'weekend' };
    }
    if (schedule === 'study_days') {
      var allowedRaw = props.getProperty('EMAIL_STUDY_DAYS') || '1,2,3,4,5,6';
      var allowed = allowedRaw.split(',').map(function (d) { return Number(d.trim()); });
      if (allowed.indexOf(jsDow) === -1) {
        return { skipped: true, reason: 'rest_day' };
      }
    }
  }

  var emailTo =
    opts.emailTo ||
    props.getProperty('EMAIL_TO') ||
    Session.getActiveUser().getEmail() ||
    Session.getEffectiveUser().getEmail();
  if (!emailTo) {
    throw new Error('Informe o e-mail destinatário (EMAIL_TO) no painel ou nas Propriedades do script.');
  }

  var targetWeeks = Math.max(1, Number(opts.targetWeeks || props.getProperty('TARGET_WEEKS') || 16));
  var startDateStr = opts.startDate || props.getProperty('START_DATE') || '2026-12-28';
  var appUrl = opts.appUrl || props.getProperty('APP_URL') || 'https://estudo-aprovacao.vercel.app/#dashboard';
  var ssId = opts.spreadsheetId || resolveSpreadsheetId_();

  var ss = SpreadsheetApp.openById(ssId);
  var sh = ss.getSheetByName(DEFAULT_SHEET_NAME);
  if (!sh) throw new Error('Aba "' + DEFAULT_SHEET_NAME + '" não encontrada.');

  var lastRow = sh.getLastRow();
  var maxCols = Math.min(74, Math.max(12, sh.getLastColumn()));
  var values = sh.getRange(1, 1, lastRow, maxCols).getDisplayValues();

  var currentMat = '';
  var currentFiltro = '';
  var totalBlocos = 0;
  var blocosEstudados = 0;
  var filtrosMap = {};
  var filtrosEstudadosMap = {};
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
    var fKey = (currentMat || 'Geral') + '::' + effFiltro;
    filtrosMap[fKey] = true;

    totalBlocos++;
    var seg = 0, duv = 0, err = 0, tot = 0;
    var lastDate = null;

    for (var j = 0; j < CYCLE_BLOCKS.length; j++) {
      var s = CYCLE_BLOCKS[j].startCol;
      if (s >= r.length) break;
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
      blocosEstudados++;
      filtrosEstudadosMap[fKey] = true;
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

  var totalTopicosUnicos = Object.keys(filtrosMap).length;
  var topicosUnicosEstudados = Object.keys(filtrosEstudadosMap).length;
  var faltamTopicos = Math.max(0, totalTopicosUnicos - topicosUnicosEstudados);
  var pctTopicos = totalTopicosUnicos > 0 ? ((topicosUnicosEstudados / totalTopicosUnicos) * 100).toFixed(1) : '0.0';

  var faltamBlocos = Math.max(0, totalBlocos - blocosEstudados);
  var pctBlocos = totalBlocos > 0 ? ((blocosEstudados / totalBlocos) * 100).toFixed(1) : '0.0';
  var aprGeral = totalQuestoes > 0 ? (((totalSeguros + totalDuvida) / totalQuestoes) * 100).toFixed(1) : '0.0';

  var start = new Date(startDateStr + 'T00:00:00');
  var elapsedDays = Math.max(0, Math.floor((today - start) / msDay));
  var remainingWeeks = Math.max(0.14, (targetWeeks * 7 - elapsedDays) / 7);
  var ritmoTopicos = (faltamTopicos / remainingWeeks).toFixed(1);
  var ritmoBlocos = (faltamBlocos / remainingWeeks).toFixed(1);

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

  var subject = '[Estudo] ' + pctTopicos + '% do edital · Faltam ' + faltamTopicos + ' tópicos (' + ritmoTopicos + '/sem)';
  var html =
    '<div style="font-family:Arial,sans-serif;max-width:600px;color:#0f172a">' +
      '<h2 style="margin-bottom:4px">Resumo de Estudo — ' + escapeHtml_(ss.getName()) + '</h2>' +
      '<p style="color:#64748b;margin-top:0">Meta de ' + targetWeeks + ' semanas · Atualizado em ' + Utilities.formatDate(today, 'America/Sao_Paulo', 'dd/MM/yyyy HH:mm') + '</p>' +
      '<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:12px 16px;margin:16px 0">' +
        '<p style="margin:4px 0"><strong>Tópicos do edital:</strong> ' + topicosUnicosEstudados + '/' + totalTopicosUnicos + ' (' + pctTopicos + '%) · Faltam ' + faltamTopicos + ' (' + ritmoTopicos + ' tóp/sem)</p>' +
        '<p style="margin:4px 0"><strong>Blocos (C1):</strong> ' + blocosEstudados + '/' + totalBlocos + ' (' + pctBlocos + '%) · Faltam ' + faltamBlocos + ' (' + ritmoBlocos + ' bl/sem)</p>' +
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
    subject: subject,
    htmlBody: html
  });

  return { sentTo: emailTo, subject: subject };
}

/**
 * Execute UMA vez manualmente (ou pelo app) para criar o disparo diário às 07:00.
 */
function criarTriggerDiarioEstudo() {
  return configureEmail_({ schedule: 'daily', hour: 7, enabled: true });
}

function removerTriggerDiarioEstudo() {
  ScriptApp.getProjectTriggers()
    .filter(function (t) { return t.getHandlerFunction() === 'enviarRelatorioEstudo'; })
    .forEach(function (t) { ScriptApp.deleteTrigger(t); });
}

/* ============================================================================
   Criação de nova planilha clonando o modelo pelo Drive (ação: createStudy)
   ============================================================================ */

function createStudy_(payload) {
  payload = payload || {};
  var spec = payload.spec && typeof payload.spec === 'object' ? payload.spec : payload;
  var studentName = String(spec.studentName || 'Estudante').trim();
  var examTitle = String(spec.examTitle || 'Novo Estudo').trim();
  var title = String(
    spec.spreadsheetTitle || (studentName + ' - ' + examTitle + ' - Controle de Resultados')
  ).trim();
  var templateId = String(
    spec.templateSpreadsheetId ||
      payload.templateSpreadsheetId ||
      payload.spreadsheetId ||
      resolveSpreadsheetId_()
  ).trim();

  // 1) Clona a planilha modelo pelo Google Drive (preserva layout, gráficos e fórmulas)
  var templateFile = DriveApp.getFileById(templateId);
  var copiedFile = templateFile.makeCopy(title);

  // 2) Libera leitura por link ("Qualquer pessoa com o link pode visualizar")
  var sharedOk = false;
  if (spec.sharePublicRead !== false) {
    try {
      copiedFile.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      sharedOk = true;
    } catch (shareErr) {
      sharedOk = false;
    }
  }

  var ss = SpreadsheetApp.openById(copiedFile.getId());

  // 3) Atualiza cabeçalho do estudante na aba Início (sem tocar em fórmulas)
  var inicioSheet = ss.getSheetByName('Início');
  if (inicioSheet) {
    updateInicioMeta_(inicioSheet, studentName, examTitle, spec.endDateBR || '');
  }

  // 4) Limpa APENAS os lançamentos antigos dos 10 ciclos em "Registro de Questões"
  //    (colunas Data, Acertos Seguros, Com Dúvida e Erros; preserva 100% das fórmulas Total e Apr. %)
  var regSheet = ss.getSheetByName(DEFAULT_SHEET_NAME);
  if (regSheet) {
    clearRegistroEntries_(regSheet);
  }

  // 5) Limpa APENAS os lançamentos antigos das abas "Plano de Estudos" (preserva fórmulas Status)
  //    e preenche o novo cronograma caso spec.planWeeks tenha sido enviado
  var planWeeksByNum = {};
  if (Array.isArray(spec.planWeeks)) {
    for (var pw = 0; pw < spec.planWeeks.length; pw++) {
      var wObj = spec.planWeeks[pw];
      if (wObj && wObj.weekNum) planWeeksByNum[Number(wObj.weekNum)] = wObj;
    }
  }

  var allSheets = ss.getSheets();
  var sheetsMeta = {};

  for (var i = 0; i < allSheets.length; i++) {
    var sh = allSheets[i];
    var rawName = sh.getName();
    var trimmed = rawName.trim();
    var norm = normalizeSheetKey_(trimmed);

    if (norm === 'INICIO') {
      sheetsMeta.inicio = { name: rawName, gid: sh.getSheetId() };
    } else if (norm === 'REGISTRO DE QUESTOES') {
      sheetsMeta.registro = { name: rawName, gid: sh.getSheetId() };
    } else if (norm === 'CONTROLE POR BLOCO') {
      sheetsMeta.controle = { name: rawName, gid: sh.getSheetId() };
    } else if (norm.indexOf('DASHBOARD') !== -1) {
      sheetsMeta.dashboard = { name: rawName, gid: sh.getSheetId() };
    } else if (norm.indexOf('PLANO DE ESTUDOS') === 0) {
      clearAndFillPlanoSheet_(sh, planWeeksByNum);
      if (trimmed.indexOf('(1/3)') !== -1) sheetsMeta.plano1 = { name: rawName, gid: sh.getSheetId() };
      else if (trimmed.indexOf('(2/3)') !== -1) sheetsMeta.plano2 = { name: rawName, gid: sh.getSheetId() };
      else if (trimmed.indexOf('(3/3)') !== -1) sheetsMeta.plano3 = { name: rawName, gid: sh.getSheetId() };
    }
  }

  SpreadsheetApp.flush();

  return {
    ok: true,
    spreadsheetId: ss.getId(),
    spreadsheetUrl: ss.getUrl(),
    spreadsheetTitle: ss.getName(),
    sharedPublicRead: sharedOk,
    sheets: sheetsMeta
  };
}

function normalizeSheetKey_(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

function updateInicioMeta_(sheet, studentName, examTitle, examDate) {
  var maxR = Math.min(30, sheet.getLastRow() || 15);
  var maxC = Math.min(15, sheet.getLastColumn() || 8);
  var range = sheet.getRange(1, 1, maxR, maxC);
  var values = range.getDisplayValues();
  var formulas = range.getFormulas();

  var writeNextEditable = function (rIdx, cIdx, val) {
    if (!val) return;
    // Descobre o fim da célula mesclada do rótulo (ex.: C8:D8) para não escrever dentro do próprio rótulo
    var startCol0 = cIdx + 1;
    try {
      var labelCell = sheet.getRange(rIdx + 1, cIdx + 1);
      if (labelCell.isPartOfMerge && labelCell.isPartOfMerge()) {
        var merges = labelCell.getMergedRanges();
        if (merges && merges.length > 0) {
          startCol0 = Math.max(startCol0, merges[0].getLastColumn()); // getLastColumn() é 1-based -> próximo índice 0-based
        }
      }
    } catch (_) {}

    // 1) Se já existe um valor preenchido à direita (ex.: E8 = nome antigo), substitui diretamente essa célula
    for (var k = startCol0; k < maxC; k++) {
      if (formulas[rIdx][k]) continue;
      var existing = String(values[rIdx][k] || '').trim();
      var existingNorm = normalizeSheetKey_(existing);
      if (existingNorm.indexOf('DATA') !== -1 || existingNorm.indexOf('FALTAM') !== -1) break;
      if (existing) {
        sheet.getRange(rIdx + 1, k + 1).setValue(val);
        return;
      }
    }

    // 2) Caso contrário, escreve na primeira célula livre logo após o rótulo
    for (var k2 = startCol0; k2 < maxC; k2++) {
      if (formulas[rIdx][k2]) continue;
      var exNorm = normalizeSheetKey_(values[rIdx][k2]);
      if (exNorm.indexOf('DATA') !== -1 || exNorm.indexOf('FALTAM') !== -1) break;
      sheet.getRange(rIdx + 1, k2 + 1).setValue(val);
      return;
    }
  };

  for (var r = 0; r < maxR; r++) {
    for (var c = 0; c < maxC; c++) {
      var norm = normalizeSheetKey_(values[r][c]);
      if (!norm) continue;
      if (norm.indexOf('NOME DO MENTORANDO') === 0) {
        writeNextEditable(r, c, studentName);
      } else if (norm.indexOf('CONCURSO:') === 0) {
        writeNextEditable(r, c, examTitle);
      } else if (examDate && norm.indexOf('DATA DA SUA PROVA') === 0) {
        writeNextEditable(r, c, examDate);
      }
    }
  }
}

function clearRegistroEntries_(regSheet) {
  var lastRow = regSheet.getLastRow();
  if (lastRow < 5) return;

  var ranges = [];
  for (var i = 0; i < CYCLE_BLOCKS.length; i++) {
    var sc = CYCLE_BLOCKS[i].startCol;
    var startL = colIndexToLetter_(sc);
    var endL = colIndexToLetter_(sc + 3); // Apenas Data, Seguros, Com dúvida e Erros
    ranges.push(startL + '5:' + endL + lastRow);
  }
  if (ranges.length > 0) {
    regSheet.getRangeList(ranges).clearContent();
  }
}

function clearAndFillPlanoSheet_(sheet, planWeeksByNum) {
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  if (lastRow < 5 || lastCol < 8) return;

  var values = sheet.getRange(1, 1, lastRow, lastCol).getDisplayValues();
  var clearRanges = [];
  var checkRanges = [];
  var weekPlacements = [];

  for (var rIdx = 0; rIdx < values.length; rIdx++) {
    var row = values[rIdx];
    for (var cIdx = 0; cIdx < row.length; cIdx++) {
      var cell = String(row[cIdx] || '').trim();
      var m = cell.match(/^SEMANA\s+N[º°o]\s*0*(\d+)$/i);
      if (!m) continue;

      var weekNum = Number(m[1]);
      var mondayCol = -1;
      for (var k = cIdx + 1; k < Math.min(row.length, cIdx + 6); k++) {
        if (normalizeSheetKey_(row[k]) === 'SEGUNDA') {
          mondayCol = k;
          break;
        }
      }
      if (mondayCol === -1) continue;

      var startColL = colIndexToLetter_(mondayCol);
      var endColL = colIndexToLetter_(mondayCol + 6);

      for (var s = 0; s < 6; s++) {
        var statusRow0 = rIdx + 2 + s * 5;
        var actRow1 = statusRow0 + 2;  // 1-based (preserva statusRow0 + 1 que é fórmula)
        var timeRow1 = statusRow0 + 4; // cobre Atividades, Questões e Tempo
        var checkRow1 = statusRow0 + 5;
        if (checkRow1 > lastRow) break;

        clearRanges.push(startColL + actRow1 + ':' + endColL + timeRow1);
        checkRanges.push(startColL + checkRow1 + ':' + endColL + checkRow1);
      }

      if (planWeeksByNum[weekNum]) {
        weekPlacements.push({
          weekNum: weekNum,
          rIdx: rIdx,
          mondayCol: mondayCol,
          weekData: planWeeksByNum[weekNum]
        });
      }
    }
  }

  if (clearRanges.length > 0) {
    sheet.getRangeList(clearRanges).clearContent();
  }
  if (checkRanges.length > 0) {
    sheet.getRangeList(checkRanges).setValue(false);
  }

  // Preenche sessões geradas se o usuário tiver criado um cronograma a partir do PDF
  for (var wp = 0; wp < weekPlacements.length; wp++) {
    var p = weekPlacements[wp];
    var days = p.weekData.days || [];
    var dateValues = [];
    for (var d = 0; d < 7; d++) {
      dateValues.push((days[d] && days[d].date) || '');
    }
    if (p.rIdx + 2 <= lastRow) {
      sheet.getRange(p.rIdx + 2, p.mondayCol + 1, 1, 7).setValues([dateValues]);
    }
    for (var sIdx = 0; sIdx < 6; sIdx++) {
      var baseActRow1 = p.rIdx + 4 + sIdx * 5;
      if (baseActRow1 + 2 > lastRow) break;
      var actRow = [];
      var qRow = [];
      var tRow = [];
      var hasAny = false;
      for (var d2 = 0; d2 < 7; d2++) {
        var sess = (days[d2] && days[d2].sessions && days[d2].sessions[sIdx]) || null;
        if (sess && sess.activity) hasAny = true;
        actRow.push((sess && sess.activity) || '');
        qRow.push(sess && sess.questions !== undefined && sess.questions !== null ? sess.questions : '');
        tRow.push((sess && sess.time) || '');
      }
      if (hasAny) {
        sheet.getRange(baseActRow1, p.mondayCol + 1, 3, 7).setValues([actRow, qRow, tRow]);
      }
    }
  }
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}
