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

    if (payload.action === 'createSpreadsheet') {
      return jsonResponse(createSpreadsheet_(payload.spec || {}));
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
   Criação de planilha completa do zero no Google Sheets
   ============================================================================ */

function createSpreadsheet_(spec) {
  var studentName = String(spec.studentName || 'Estudante').trim();
  var examTitle = String(spec.examTitle || 'Novo Concurso').trim();
  var title = String(spec.spreadsheetTitle || (studentName + ' - ' + examTitle + ' - Controle de Resultados')).trim();
  var blocksMode = spec.blocksMode === 'single' ? 'single' : 'abc';
  var blockLabels = blocksMode === 'single' ? ['Bloco - A'] : ['Bloco - A', 'Bloco - B', 'Bloco - C'];
  var goal = spec.studyGoal || {};
  var targetWeeks = Math.max(1, Math.min(104, Math.round(Number(goal.targetWeeks || 16))));
  var daysPerWeek = Math.max(1, Math.min(7, Math.round(Number(goal.daysPerWeek || 6))));
  var hoursPerDay = Math.max(0.5, Math.min(16, Number(goal.hoursPerDay || 3)));
  var startDate = String(goal.startDate || '2026-12-28');
  var endDateBR = String(spec.endDateBR || '');

  var subjects = Array.isArray(spec.subjects) ? spec.subjects : [];
  if (subjects.length === 0) {
    throw new Error('Informe ao menos uma matéria com tópicos para criar a planilha.');
  }

  var ss = SpreadsheetApp.create(title);
  var sheetsMeta = {};

  // 1) Aba Início
  var inicioSheet = ss.getSheets()[0];
  inicioSheet.setName('Início');
  var totalTopicos = 0;
  for (var si = 0; si < subjects.length; si++) {
    totalTopicos += (subjects[si].topics || []).length;
  }
  var totalBlocos = totalTopicos * blockLabels.length;

  var inicioRows = [
    ['', 'CONTROLE DE RESULTADOS — ' + examTitle.toUpperCase(), '', ''],
    ['', '', '', ''],
    ['', 'NOME DO MENTORANDO:', studentName, ''],
    ['', 'CONCURSO:', examTitle, ''],
    ['', 'DATA DA SUA PROVA / META:', endDateBR || startDate, ''],
    ['', 'INÍCIO DO PLANO:', startDate, ''],
    ['', 'META DE SEMANAS:', targetWeeks, ''],
    ['', 'CARGA DIÁRIA:', daysPerWeek + ' dias/sem × ' + hoursPerDay + 'h/dia', ''],
    ['', 'TÓPICOS DO EDITAL:', totalTopicos, ''],
    ['', 'BLOCOS NO REGISTRO:', totalBlocos, '']
  ];
  inicioSheet.getRange(2, 1, inicioRows.length, 4).setValues(inicioRows);
  inicioSheet.getRange('B2:D2').merge().setBackground('#1B4D3E').setFontColor('#FFFFFF').setFontWeight('bold').setFontSize(13);
  inicioSheet.getRange('B4:B11').setFontWeight('bold').setBackground('#F0EDE5');
  inicioSheet.setColumnWidth(1, 28);
  inicioSheet.setColumnWidth(2, 230);
  inicioSheet.setColumnWidth(3, 320);
  sheetsMeta.inicio = { name: 'Início', gid: inicioSheet.getSheetId() };

  // 2) Aba Registro de Questões (mesma estrutura fixa F..BV de 10 ciclos)
  var regSheet = ss.insertSheet(DEFAULT_SHEET_NAME);
  var regTotalCols = 74; // até BV
  if (regSheet.getMaxColumns() < regTotalCols) {
    regSheet.insertColumnsAfter(regSheet.getMaxColumns(), regTotalCols - regSheet.getMaxColumns());
  }

  var headerRow3 = new Array(regTotalCols).fill('');
  var headerRow4 = new Array(regTotalCols).fill('');
  headerRow3[1] = 'CONTROLE DE QUESTÕES POR CICLO — ' + examTitle.toUpperCase();
  headerRow4[1] = 'Mat.';
  headerRow4[2] = 'Filtro de Questões';
  headerRow4[3] = 'Bloco';

  for (var cIdx = 0; cIdx < CYCLE_BLOCKS.length; cIdx++) {
    var sc = CYCLE_BLOCKS[cIdx].startCol;
    headerRow3[sc] = 'CICLO ' + CYCLE_BLOCKS[cIdx].num;
    headerRow4[sc]     = 'Data';
    headerRow4[sc + 1] = 'Acertos (Seguros)';
    headerRow4[sc + 2] = 'Acertos (Com dúvida)';
    headerRow4[sc + 3] = 'Erros';
    headerRow4[sc + 4] = 'Total';
    headerRow4[sc + 5] = 'Apr. (%)';
  }

  regSheet.getRange(3, 1, 2, regTotalCols).setValues([headerRow3, headerRow4]);
  regSheet.getRange(3, 2, 1, regTotalCols - 1).setBackground('#1B4D3E').setFontColor('#FFFFFF').setFontWeight('bold');
  regSheet.getRange(4, 2, 1, regTotalCols - 1).setBackground('#264A3E').setFontColor('#FFFFFF').setFontWeight('bold');

  var dataRows = [];
  for (var sIdx = 0; sIdx < subjects.length; sIdx++) {
    var subj = subjects[sIdx];
    var matLabel = String(subj.materia || subj.sigla || 'Geral').trim();
    var topics = Array.isArray(subj.topics) ? subj.topics : [];
    for (var tIdx = 0; tIdx < topics.length; tIdx++) {
      var topicLabel = String(topics[tIdx] || '').trim();
      if (!topicLabel) continue;
      for (var bIdx = 0; bIdx < blockLabels.length; bIdx++) {
        var rowArr = new Array(regTotalCols).fill('');
        rowArr[1] = matLabel;
        rowArr[2] = topicLabel;
        rowArr[3] = blockLabels[bIdx];
        dataRows.push(rowArr);
      }
    }
  }

  var lastDataRow = 4 + dataRows.length;
  if (dataRows.length > 0) {
    if (regSheet.getMaxRows() < lastDataRow + 5) {
      regSheet.insertRowsAfter(regSheet.getMaxRows(), lastDataRow + 5 - regSheet.getMaxRows());
    }
    regSheet.getRange(5, 1, dataRows.length, regTotalCols).setValues(dataRows);

    // Preenche fórmulas de Total e Apr. (%) em bloco por ciclo (rápido e preserva edição futura)
    for (var ci = 0; ci < CYCLE_BLOCKS.length; ci++) {
      var sc0 = CYCLE_BLOCKS[ci].startCol;
      var segL = colIndexToLetter_(sc0 + 1);
      var duvL = colIndexToLetter_(sc0 + 2);
      var errL = colIndexToLetter_(sc0 + 3);
      var totL = colIndexToLetter_(sc0 + 4);
      var formulas = [];
      for (var ri = 0; ri < dataRows.length; ri++) {
        var rNum = 5 + ri;
        formulas.push([
          '=IF(COUNTA(' + segL + rNum + ':' + errL + rNum + ')=0,"",SUM(' + segL + rNum + ':' + errL + rNum + '))',
          '=IF(' + totL + rNum + '="","",IF(' + totL + rNum + '=0,0,(' + segL + rNum + '+' + duvL + rNum + ')/' + totL + rNum + '))'
        ]);
      }
      regSheet.getRange(5, sc0 + 5, dataRows.length, 2).setFormulas(formulas);
      regSheet.getRange(5, sc0 + 6, dataRows.length, 1).setNumberFormat('0.0%');
    }
  }

  regSheet.setFrozenRows(4);
  regSheet.setFrozenColumns(4);
  regSheet.setColumnWidth(2, 180);
  regSheet.setColumnWidth(3, 300);
  regSheet.setColumnWidth(4, 95);
  sheetsMeta.registro = { name: DEFAULT_SHEET_NAME, gid: regSheet.getSheetId() };

  // 3) Aba Controle por Bloco (colunas C..I Bloco A, L..R Bloco B, U..AA Bloco C)
  var ctrlSheet = ss.insertSheet('Controle por Bloco');
  var ctrlCols = 27; // até AA
  if (ctrlSheet.getMaxColumns() < ctrlCols) {
    ctrlSheet.insertColumnsAfter(ctrlSheet.getMaxColumns(), ctrlCols - ctrlSheet.getMaxColumns());
  }
  var ctrlHead3 = new Array(ctrlCols).fill('');
  var ctrlHead4 = new Array(ctrlCols).fill('');
  var ctrlBlockDefs = [
    { bloco: 'A', label: 'Bloco - A', start: 2 },
    { bloco: 'B', label: 'Bloco - B', start: 11 },
    { bloco: 'C', label: 'Bloco - C', start: 20 }
  ];
  for (var cb = 0; cb < ctrlBlockDefs.length; cb++) {
    var st = ctrlBlockDefs[cb].start;
    ctrlHead3[st] = 'BLOCO ' + ctrlBlockDefs[cb].bloco;
    ctrlHead4[st]     = 'SIGLAS';
    ctrlHead4[st + 1] = 'MATÉRIAS';
    ctrlHead4[st + 2] = 'Seguros';
    ctrlHead4[st + 3] = 'Com dúvida';
    ctrlHead4[st + 4] = 'Erros';
    ctrlHead4[st + 5] = 'Total';
    ctrlHead4[st + 6] = 'Apr. (%)';
  }
  ctrlSheet.getRange(3, 1, 2, ctrlCols).setValues([ctrlHead3, ctrlHead4]);
  ctrlSheet.getRange(3, 3, 2, ctrlCols - 2).setBackground('#1B4D3E').setFontColor('#FFFFFF').setFontWeight('bold');

  var sumCyclesFormula = function (offsetFromCycleStart, matRef, blocoLabel) {
    var parts = [];
    for (var k = 0; k < CYCLE_BLOCKS.length; k++) {
      var colL = colIndexToLetter_(CYCLE_BLOCKS[k].startCol + offsetFromCycleStart);
      parts.push(
        "SUMIFS('" + DEFAULT_SHEET_NAME + "'!$" + colL + '$5:$' + colL + '$' + Math.max(5, lastDataRow) +
        ",'" + DEFAULT_SHEET_NAME + "'!$B$5:$B$" + Math.max(5, lastDataRow) + ',' + matRef +
        ",'" + DEFAULT_SHEET_NAME + "'!$D$5:$D$" + Math.max(5, lastDataRow) + ',"' + blocoLabel + '")'
      );
    }
    return '=' + parts.join('+');
  };

  var ctrlRows = [];
  for (var sj = 0; sj < subjects.length; sj++) {
    var sub = subjects[sj];
    var rIdx1 = 5 + sj;
    var rowC = new Array(ctrlCols).fill('');
    for (var bi = 0; bi < ctrlBlockDefs.length; bi++) {
      var def = ctrlBlockDefs[bi];
      var sCol = def.start;
      rowC[sCol] = String(sub.sigla || 'MAT').toUpperCase();
      rowC[sCol + 1] = String(sub.materia || sub.sigla || 'Geral');
      if (blocksMode === 'single' && def.bloco !== 'A') {
        rowC[sCol + 2] = 'SEM FILTRO';
      } else {
        var matCell = colIndexToLetter_(sCol + 1) + rIdx1;
        var segCell = colIndexToLetter_(sCol + 2) + rIdx1;
        var duvCell = colIndexToLetter_(sCol + 3) + rIdx1;
        var errCell = colIndexToLetter_(sCol + 4) + rIdx1;
        var totCell = colIndexToLetter_(sCol + 5) + rIdx1;
        rowC[sCol + 2] = sumCyclesFormula(1, matCell, def.label);
        rowC[sCol + 3] = sumCyclesFormula(2, matCell, def.label);
        rowC[sCol + 4] = sumCyclesFormula(3, matCell, def.label);
        rowC[sCol + 5] = '=SUM(' + segCell + ':' + errCell + ')';
        rowC[sCol + 6] = '=IF(' + totCell + '=0,"",(' + segCell + '+' + duvCell + ')/' + totCell + ')';
      }
    }
    ctrlRows.push(rowC);
  }
  if (ctrlRows.length > 0) {
    ctrlSheet.getRange(5, 1, ctrlRows.length, ctrlCols).setValues(ctrlRows);
    ctrlSheet.getRange(5, 9, ctrlRows.length, 1).setNumberFormat('0.0%');
    ctrlSheet.getRange(5, 18, ctrlRows.length, 1).setNumberFormat('0.0%');
    ctrlSheet.getRange(5, 27, ctrlRows.length, 1).setNumberFormat('0.0%');
  }
  sheetsMeta.controle = { name: 'Controle por Bloco', gid: ctrlSheet.getSheetId() };

  // 4) Abas Plano de Estudos (1/3), (2/3), (3/3) preenchidas com o cronograma gerado
  var planWeeks = Array.isArray(spec.planWeeks) ? spec.planWeeks : [];
  if (planWeeks.length > 0) {
    var phaseBuckets = [
      { key: 'plano1', name: 'Plano de Estudos (1/3)', weeks: planWeeks.filter(function (w) { return w.weekNum <= 10; }) },
      { key: 'plano2', name: 'Plano de Estudos (2/3)', weeks: planWeeks.filter(function (w) { return w.weekNum >= 11 && w.weekNum <= 20; }) },
      { key: 'plano3', name: 'Plano de Estudos (3/3)', weeks: planWeeks.filter(function (w) { return w.weekNum >= 21; }) }
    ];

    for (var p = 0; p < phaseBuckets.length; p++) {
      var bucket = phaseBuckets[p];
      if (bucket.weeks.length === 0) continue;
      var pSheet = ss.insertSheet(bucket.name);
      buildPlanoTab_(pSheet, bucket.weeks);
      sheetsMeta[bucket.key] = { name: bucket.name, gid: pSheet.getSheetId() };
    }
  }

  SpreadsheetApp.flush();

  // Compartilha em modo "qualquer pessoa com o link pode visualizar" para leitura CSV imediata no Painel
  var sharedOk = false;
  if (spec.sharePublicRead !== false) {
    try {
      DriveApp.getFileById(ss.getId()).setSharing(
        DriveApp.Access.ANYONE_WITH_LINK,
        DriveApp.Permission.VIEW
      );
      sharedOk = true;
    } catch (shareErr) {
      sharedOk = false;
    }
  }

  return {
    ok: true,
    spreadsheetId: ss.getId(),
    spreadsheetUrl: ss.getUrl(),
    spreadsheetTitle: ss.getName(),
    sharedPublicRead: sharedOk,
    sheets: sheetsMeta
  };
}

function buildPlanoTab_(sheet, weeks) {
  // Cada semana ocupa 33 linhas (1 header + 1 data + 6 sessões × 5 linhas + 1 linha em branco = 33)
  var dayCols = ['SEGUNDA', 'TERÇA', 'QUARTA', 'QUINTA', 'SEXTA', 'SÁBADO', 'DOMINGO'];
  var totalRows = weeks.length * 33 + 2;
  var totalCols = 9; // Col A vazia, Col B rótulos, Cols C..I dias da semana
  if (sheet.getMaxRows() < totalRows) {
    sheet.insertRowsAfter(sheet.getMaxRows(), totalRows - sheet.getMaxRows());
  }

  var grid = [];
  for (var r = 0; r < totalRows; r++) {
    grid.push(new Array(totalCols).fill(''));
  }

  var checkRanges = [];

  for (var wIdx = 0; wIdx < weeks.length; wIdx++) {
    var week = weeks[wIdx];
    var baseRow0 = 1 + wIdx * 33; // 0-based -> 1-based row = baseRow0 + 1
    var wLabel = 'SEMANA Nº ' + String(week.weekNum).padStart(2, '0');
    grid[baseRow0][1] = wLabel;
    for (var d = 0; d < 7; d++) {
      grid[baseRow0][2 + d] = dayCols[d];
      var dayObj = (week.days || [])[d] || {};
      grid[baseRow0 + 1][2 + d] = dayObj.date || '';
    }
    grid[baseRow0 + 1][1] = 'DATA';

    for (var s = 0; s < 6; s++) {
      var stRow0 = baseRow0 + 2 + s * 5;
      var actRow1 = stRow0 + 2;
      var chkRow1 = stRow0 + 5;
      grid[stRow0][1]     = 'Status S' + (s + 1);
      grid[stRow0 + 1][1] = 'Atividades';
      grid[stRow0 + 2][1] = 'Questões';
      grid[stRow0 + 3][1] = 'Tempo';
      grid[stRow0 + 4][1] = 'Check';

      for (var d2 = 0; d2 < 7; d2++) {
        var dayData = (week.days || [])[d2] || {};
        var sess = (dayData.sessions || [])[s] || null;
        var colLetter = colIndexToLetter_(2 + d2);
        grid[stRow0][2 + d2] =
          '=IF(' + colLetter + chkRow1 + '=TRUE,"MISSÃO CUMPRIDA",IF(' + colLetter + actRow1 + '="","","PENDENTE"))';
        if (sess) {
          grid[stRow0 + 1][2 + d2] = sess.activity || '';
          grid[stRow0 + 2][2 + d2] = sess.questions !== undefined && sess.questions !== null ? sess.questions : '';
          grid[stRow0 + 3][2 + d2] = sess.time || '';
        }
        grid[stRow0 + 4][2 + d2] = false;
      }
      checkRanges.push('C' + chkRow1 + ':I' + chkRow1);
    }
  }

  sheet.getRange(1, 1, totalRows, totalCols).setValues(grid);

  // Estilização dos cabeçalhos de cada semana e inserção de checkboxes
  for (var wi = 0; wi < weeks.length; wi++) {
    var hRow1 = 2 + wi * 33;
    sheet.getRange(hRow1, 2, 1, 8).setBackground('#1B4D3E').setFontColor('#FFFFFF').setFontWeight('bold');
    sheet.getRange(hRow1 + 1, 2, 1, 8).setBackground('#F0EDE5').setFontWeight('bold');
  }
  if (checkRanges.length > 0) {
    sheet.getRangeList(checkRanges).insertCheckboxes();
  }

  sheet.setColumnWidth(1, 24);
  sheet.setColumnWidth(2, 125);
  for (var c = 3; c <= 9; c++) {
    sheet.setColumnWidth(c, 195);
  }
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}
