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

var OPTIONAL_SECRET = ''; // Opcional: se preencher, informe o mesmo valor no Painel (ou use Script Property EMAIL_ADMIN_SECRET)
var ADMIN_EMAIL = 'tgsm11@gmail.com';
var ADMIN_UID = '8TFYrtoiKmhuzUx6TjAM2GoC3gW2';
var DEFAULT_SPREADSHEET_ID = '1W2kFEJlSTIypslGCFxg9f_TVsqr_jUpeZw-LMDKozX4';
var DEFAULT_SHEET_NAME = 'Registro de Questões';
var ACCESS_SHEET_NAME = 'Acessos'; // Aba opcional com colunas: studentToken, studentName, allowedProfiles, spreadsheetId
var HOURS_LOG_SHEET_NAME = 'Log de Horas';
var HOURS_LOG_HEADERS = ['Data', 'Matéria', 'Conteúdo Trabalhado', 'Tipo', 'Minutos', 'Horas', 'Observação', 'CriadoEm'];
var PDF_CHECK_SHEET_NAME = 'Conferencia_PDF';
var PDF_CHECK_HEADERS = [
  'Chave',
  'Sigla',
  'Matéria',
  'Tópico',
  'Bloco',
  'LinkPDF',
  'ReferenciaArquivo',
  'TotalPaginas',
  'PaginaAtual',
  'PdfConcluido',
  'ResumoGrifos',
  'QuestoesFeitas',
  'AtualizadoEm'
];
var BLOCKS_LEGEND_SHEET_NAME = 'Legenda_Blocos';
var CONTROLE_SHEET_NAME = 'Controle por Bloco';
var SYLLABUS_META_SHEET_NAME = 'Prioridades_Edital';
var SYLLABUS_META_HEADERS = [
  'Chave',
  'Tipo',
  'Sigla',
  'Matéria',
  'Tópico',
  'Prioridade',
  'Peso',
  'OrigemEdital',
  'AtualizadoEm'
];
var SHEET_ERROR_TOKEN_RE = /^#(ERROR!|REF!|DIV\/0!|VALUE!|N\/A|NAME\?|NUM!|NULL!|LOADING\.\.\.)$/i;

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

function doGet(e) {
  try {
    var params = (e && e.parameter) || {};
    var action = String(params.action || '').trim();
    var masterSs = openMasterSpreadsheetSafe_();

    if (action === 'authStudent') {
      var authRes = authorizeStudentRequest_(params, masterSs, 'authStudent');
      if (!authRes.ok) return jsonResponse(authRes);
      return jsonResponse({
        ok: true,
        student: formatStudentPayload_(authRes.entry),
        timestamp: new Date().toISOString()
      });
    }

    if (action === 'hoursLog') {
      var hoursAuth = authorizeStudentRequest_(params, masterSs, 'hoursLog');
      if (!hoursAuth.ok) return jsonResponse(hoursAuth);

      var hoursSsId =
        String(params.spreadsheetId || '').trim() ||
        (hoursAuth.entry && !hoursAuth.isAdmin && hoursAuth.entry.spreadsheetId) ||
        resolveSpreadsheetId_();
      var hoursSs = SpreadsheetApp.openById(hoursSsId);
      return jsonResponse(readHoursLog_(hoursSs));
    }

    if (action === 'pdfChecklist') {
      var pdfAuth = authorizeStudentRequest_(params, masterSs, 'pdfChecklist');
      if (!pdfAuth.ok) return jsonResponse(pdfAuth);

      var pdfSsId =
        String(params.spreadsheetId || '').trim() ||
        (pdfAuth.entry && !pdfAuth.isAdmin && pdfAuth.entry.spreadsheetId) ||
        resolveSpreadsheetId_();
      var pdfSs = SpreadsheetApp.openById(pdfSsId);
      return jsonResponse(readPdfChecklist_(pdfSs));
    }

    if (action === 'syllabusMeta') {
      var metaAuth = authorizeStudentRequest_(params, masterSs, 'syllabusMeta');
      if (!metaAuth.ok) return jsonResponse(metaAuth);

      var metaSsId =
        String(params.spreadsheetId || '').trim() ||
        (metaAuth.entry && !metaAuth.isAdmin && metaAuth.entry.spreadsheetId) ||
        resolveSpreadsheetId_();
      var metaSs = SpreadsheetApp.openById(metaSsId);
      return jsonResponse(readSyllabusMeta_(metaSs));
    }

    if (action === 'checkSheetHealth') {
      var healthAuth = authorizeStudentRequest_(params, masterSs, 'checkSheetHealth');
      if (!healthAuth.ok) return jsonResponse(healthAuth);

      var healthSsId =
        String(params.spreadsheetId || '').trim() ||
        (healthAuth.entry && !healthAuth.isAdmin && healthAuth.entry.spreadsheetId) ||
        resolveSpreadsheetId_();
      var healthSs = SpreadsheetApp.openById(healthSsId);
      return jsonResponse(checkSheetHealth_(healthSs, params));
    }

    var isReadRequest =
      action === 'read' ||
      Boolean(params.spreadsheetId) ||
      Boolean(params.profileId) ||
      Boolean(params.sheetName);

    if (isReadRequest) {
      var readAuth = authorizeStudentRequest_(params, masterSs, 'read');
      if (!readAuth.ok) return jsonResponse(readAuth);

      var targetSsId =
        String(params.spreadsheetId || '').trim() ||
        (readAuth.entry && readAuth.entry.spreadsheetId) ||
        resolveSpreadsheetId_();
      var targetSs = SpreadsheetApp.openById(targetSsId);
      var sheetName = String(params.sheetName || DEFAULT_SHEET_NAME).trim();
      var sheet = targetSs.getSheetByName(sheetName);
      if (!sheet) {
        return jsonResponse({ ok: false, error: 'Aba não encontrada: ' + sheetName });
      }
      var rawRows = sheet.getDataRange().getDisplayValues();
      var shouldSanitize = String(params.sanitizeErrors || '').toLowerCase() !== 'false';
      var rows = shouldSanitize ? sanitizeDisplayMatrix_(rawRows) : rawRows;
      return jsonResponse({
        ok: true,
        spreadsheetId: targetSs.getId(),
        spreadsheetTitle: targetSs.getName(),
        sheetName: sheetName,
        rows: rows,
        student: readAuth.entry ? formatStudentPayload_(readAuth.entry) : null,
        timestamp: new Date().toISOString()
      });
    }

    var dir = loadAccessDirectory_(masterSs);
    return jsonResponse({
      ok: true,
      service: 'Painel de Estudo (Apps Script v10)',
      authRequired: dir.authConfigured,
      features: [
        'write',
        'email_schedule',
        'create_spreadsheet',
        'student_auth',
        'hours_log',
        'pdf_checklist',
        'priority_meta',
        'syllabus_editor',
        'sheet_structure',
        'blocks_legend',
        'sheet_health',
        'closing_matrix_sync'
      ],
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    return jsonResponse({
      ok: false,
      error: err && err.message ? err.message : String(err)
    });
  }
}

function doPost(e) {
  try {
    var payload = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var action = String(payload.action || '').trim();

    // Ações administrativas de e-mail NUNCA exigem código/token de aluno nem OPTIONAL_SECRET antigo:
    // validam apenas admin (tgsm11@gmail.com / idToken Firebase com FIREBASE_API_KEY) ou Script Property EMAIL_ADMIN_SECRET / WRITE_SECRET.
    if (
      action === 'getEmailConfig' ||
      action === 'configureEmail' ||
      action === 'sendEmailNow' ||
      action === 'sendExpiryRemindersNow' ||
      action === 'testExpiryAlerts'
    ) {
      var emailAuth = authorizeAdminEmailRequest_(payload);
      if (!emailAuth.ok) {
        return jsonResponse(emailAuth);
      }

      var emailSsId = extractSpreadsheetIdValue_(
        payload.spreadsheetId ||
          (payload.emailConfig && payload.emailConfig.spreadsheetId) ||
          ''
      );

      if (action === 'getEmailConfig') {
        return jsonResponse(getEmailConfig_());
      }

      if (action === 'configureEmail') {
        return jsonResponse(configureEmail_(payload.emailConfig || {}, emailSsId));
      }

      if (action === 'testExpiryAlerts') {
        return jsonResponse(testarAlertasVigencia({ spreadsheetId: emailSsId }));
      }

      if (action === 'sendExpiryRemindersNow') {
        return jsonResponse(enviarAlertasVigenciaAlunos({ force: true, spreadsheetId: emailSsId }));
      }

      if (action === 'sendEmailNow') {
        try {
          var sent = enviarRelatorioEstudo(
            Object.assign(
              {
                force: true,
                spreadsheetId: emailSsId
              },
              payload.emailConfig || {}
            )
          );
          if (sent && sent.ok === false) {
            return jsonResponse(sent);
          }
          return jsonResponse({
            ok: true,
            sentTo: sent.sentTo,
            subject: sent.subject,
            authMethod: emailAuth.method || '',
            message: 'Relatório enviado agora para ' + sent.sentTo + '!'
          });
        } catch (mailErr) {
          var errMsg = mailErr && mailErr.message ? mailErr.message : String(mailErr);
          return jsonResponse({
            ok: false,
            code: 'EMAIL_SEND_FAILED',
            error: errMsg
          });
        }
      }
    }

    var masterSs = openMasterSpreadsheetSafe_();
    var dir = loadAccessDirectory_(masterSs);
    var hasStudentToken = Boolean(String(payload.studentToken || payload.token || '').trim());

    if (OPTIONAL_SECRET && payload.secret !== OPTIONAL_SECRET && !(hasStudentToken && dir.authConfigured)) {
      return jsonResponse({ ok: false, error: 'Chave secreta inválida.' });
    }

    if (action === 'authStudent') {
      var loginAuth = authorizeStudentRequest_(payload, masterSs, 'authStudent');
      if (!loginAuth.ok) return jsonResponse(loginAuth);
      return jsonResponse({
        ok: true,
        student: formatStudentPayload_(loginAuth.entry),
        timestamp: new Date().toISOString()
      });
    }

    var reqProfileId = String(
      payload.profileId || (payload.spec && payload.spec.profileId) || ''
    ).trim();
    var reqSpreadsheetId = String(
      payload.spreadsheetId || (payload.spec && payload.spec.spreadsheetId) || ''
    ).trim();

    var auth = authorizeStudentRequest_(
      {
        studentToken: payload.studentToken || payload.token || '',
        secret: payload.secret || '',
        profileId: reqProfileId,
        spreadsheetId: reqSpreadsheetId
      },
      masterSs,
      action || 'write'
    );
    if (!auth.ok) {
      return jsonResponse(auth);
    }

    if (action === 'createStudy' || action === 'createSpreadsheet') {
      return jsonResponse(createStudy_(payload));
    }

    var effectiveSsId =
      reqSpreadsheetId ||
      (auth.entry && !auth.isAdmin && auth.entry.spreadsheetId) ||
      resolveSpreadsheetId_();
    var ss = SpreadsheetApp.openById(effectiveSsId);

    if (action === 'hoursLog') {
      return jsonResponse(readHoursLog_(ss));
    }

    if (action === 'logHours') {
      return jsonResponse(logHoursEntry_(ss, payload));
    }

    if (action === 'deleteHoursLog') {
      return jsonResponse(deleteHoursLogEntry_(ss, payload));
    }

    if (action === 'pdfChecklist') {
      return jsonResponse(readPdfChecklist_(ss));
    }

    if (action === 'savePdfChecklist') {
      return jsonResponse(savePdfChecklistEntry_(ss, payload));
    }

    if (action === 'syllabusMeta') {
      return jsonResponse(readSyllabusMeta_(ss));
    }

    if (action === 'saveSyllabusMeta') {
      return jsonResponse(saveSyllabusMeta_(ss, payload));
    }

    if (action === 'addSyllabusItems') {
      return jsonResponse(addSyllabusItems_(ss, payload));
    }

    if (action === 'renameSyllabusItem') {
      return jsonResponse(renameSyllabusItem_(ss, payload));
    }

    if (action === 'deleteSyllabusItem') {
      return jsonResponse(deleteSyllabusItem_(ss, payload));
    }

    if (action === 'syncSyllabus') {
      return jsonResponse(syncSyllabus_(ss, payload));
    }

    if (action === 'setSheetStructure') {
      return jsonResponse(setSheetStructure_(ss, payload));
    }

    if (action === 'createBlocksLegendSheet' || action === 'upsertBlocksLegend') {
      return jsonResponse(createBlocksLegendSheet_(ss, payload));
    }

    if (action === 'checkSheetHealth') {
      return jsonResponse(checkSheetHealth_(ss, payload));
    }

    if (action === 'repairSheetHealth') {
      return jsonResponse(repairSheetHealth_(ss, payload));
    }

    if (action === 'ping') {
      return jsonResponse({
        ok: true,
        spreadsheetTitle: ss.getName(),
        authActive: auth.authActive,
        student: auth.entry ? formatStudentPayload_(auth.entry) : null,
        features: [
          'write',
          'email_schedule',
          'create_spreadsheet',
          'student_auth',
          'hours_log',
          'pdf_checklist',
          'priority_meta',
          'syllabus_editor',
          'sheet_structure',
          'blocks_legend',
          'sheet_health',
          'closing_matrix_sync'
        ],
        message: 'Conexão verificada com sucesso!'
      });
    }

    var ops =
      action === 'batch' && Array.isArray(payload.operations)
        ? payload.operations
        : [payload];

    var updated = 0;
    for (var i = 0; i < ops.length; i++) {
      var op = ops[i] || {};
      if (auth.authActive && !auth.isAdmin && (op.spreadsheetId || op.profileId)) {
        var opAuth = authorizeStudentRequest_(
          {
            studentToken: payload.studentToken || payload.token || '',
            secret: payload.secret || '',
            profileId: op.profileId || reqProfileId,
            spreadsheetId: op.spreadsheetId || effectiveSsId
          },
          masterSs,
          op.action || 'write'
        );
        if (!opAuth.ok) return jsonResponse(opAuth);
      }
      applyOperation_(ss, op);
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
   Autenticação opcional por token de aluno e isolamento de cursos/planilhas
   Fontes suportadas:
     1) Propriedade do Script: STUDENT_TOKENS_JSON (array ou mapa por token)
        e opcional REQUIRE_STUDENT_AUTH = "true"
     2) Aba "Acessos" na planilha principal com colunas:
        studentToken | studentName | allowedProfiles | spreadsheetId | lockProfile | role | canCreateStudy
   ============================================================================ */

function openMasterSpreadsheetSafe_(explicitId) {
  try {
    var id = resolveSpreadsheetId_(explicitId);
    if (!id) return null;
    return SpreadsheetApp.openById(id);
  } catch (_) {
    return null;
  }
}

function parseListField_(raw) {
  if (Array.isArray(raw)) {
    return raw.map(function (v) { return String(v || '').trim(); }).filter(Boolean);
  }
  var str = String(raw || '').trim();
  if (!str) return [];
  if (str.charAt(0) === '[') {
    try {
      var arr = JSON.parse(str);
      if (Array.isArray(arr)) {
        return arr.map(function (v) { return String(v || '').trim(); }).filter(Boolean);
      }
    } catch (_) {}
  }
  return str.split(/[,;|\n]+/).map(function (v) { return v.trim(); }).filter(Boolean);
}

function extractSpreadsheetIdValue_(raw) {
  var s = String(raw || '').trim();
  if (!s) return '';
  // Aceita ID puro ou URL completa com /spreadsheets/d/<ID> ou /d/<ID>
  var m = s.match(/\/d\/([a-zA-Z0-9_-]{15,})/);
  if (m) return m[1];
  // Remove querystrings/barras finais acidentais
  s = s.replace(/[?#].*$/, '').replace(/^\/+|\/+$/g, '');
  return s;
}

function parseBoolField_(val, fallback) {
  if (val === true || val === false) return val;
  var s = String(val === undefined || val === null ? '' : val).trim().toLowerCase();
  if (!s) return fallback;
  if (s === 'true' || s === '1' || s === 'sim' || s === 'yes' || s === 's') return true;
  if (s === 'false' || s === '0' || s === 'nao' || s === 'não' || s === 'no' || s === 'n') return false;
  return fallback;
}

function normalizeAccessEntry_(raw, fallbackToken) {
  if (!raw || typeof raw !== 'object') return null;
  var token = String(raw.studentToken || raw.token || fallbackToken || '').trim();
  if (!token) return null;
  if (raw.active !== undefined && !parseBoolField_(raw.active, true)) return null;

  var profiles = parseListField_(raw.allowedProfiles || raw.profileIds || raw.profileId || raw.cursos)
    .map(function (p) { return p.toLowerCase(); });
  var uniqueProfiles = [];
  for (var i = 0; i < profiles.length; i++) {
    if (uniqueProfiles.indexOf(profiles[i]) === -1) uniqueProfiles.push(profiles[i]);
  }

  var ssRaw = parseListField_(raw.spreadsheetIds || raw.spreadsheetId || raw.planilha)
    .map(extractSpreadsheetIdValue_)
    .filter(Boolean);
  var uniqueSs = [];
  for (var j = 0; j < ssRaw.length; j++) {
    if (uniqueSs.indexOf(ssRaw[j]) === -1) uniqueSs.push(ssRaw[j]);
  }

  var role = String(raw.role || 'student').trim().toLowerCase() || 'student';
  var isAdmin = role === 'admin' || uniqueProfiles.indexOf('*') !== -1 || uniqueSs.indexOf('*') !== -1;
  var defaultProfile = String(raw.defaultProfile || '').trim().toLowerCase();
  if (!defaultProfile || (uniqueProfiles.length > 0 && uniqueProfiles.indexOf(defaultProfile) === -1)) {
    defaultProfile = uniqueProfiles[0] || '';
  }

  return {
    studentId: String(raw.studentId || defaultProfile || token).trim(),
    studentToken: token,
    studentName: String(raw.studentName || raw.name || '').trim(),
    allowedProfiles: uniqueProfiles,
    defaultProfile: defaultProfile,
    spreadsheetId: uniqueSs[0] || '',
    spreadsheetIds: uniqueSs,
    lockProfile: parseBoolField_(raw.lockProfile, uniqueProfiles.length <= 1),
    role: isAdmin ? 'admin' : 'student',
    canCreateStudy: parseBoolField_(raw.canCreateStudy, isAdmin)
  };
}

function loadAccessDirectory_(masterSs) {
  var props = PropertiesService.getScriptProperties();
  var requireAuth = parseBoolField_(props.getProperty('REQUIRE_STUDENT_AUTH'), false);
  var byToken = {};

  // 1) Carrega de ScriptProperties (STUDENT_TOKENS_JSON)
  var rawJson = props.getProperty('STUDENT_TOKENS_JSON');
  if (rawJson) {
    try {
      var parsed = JSON.parse(rawJson);
      if (Array.isArray(parsed)) {
        for (var i = 0; i < parsed.length; i++) {
          var entryArr = normalizeAccessEntry_(parsed[i], '');
          if (entryArr) byToken[entryArr.studentToken] = entryArr;
        }
      } else if (parsed && typeof parsed === 'object') {
        var keys = Object.keys(parsed);
        for (var k = 0; k < keys.length; k++) {
          var entryMap = normalizeAccessEntry_(parsed[keys[k]], keys[k]);
          if (entryMap) byToken[entryMap.studentToken] = entryMap;
        }
      }
    } catch (_) {}
  }

  // 2) Carrega da aba "Acessos" (se existir na planilha principal)
  if (masterSs) {
    var accessSheet = null;
    var sheets = masterSs.getSheets();
    for (var s = 0; s < sheets.length; s++) {
      if (normalizeSheetKey_(sheets[s].getName()) === normalizeSheetKey_(ACCESS_SHEET_NAME)) {
        accessSheet = sheets[s];
        break;
      }
    }
    if (accessSheet && accessSheet.getLastRow() >= 2 && accessSheet.getLastColumn() >= 1) {
      var rows = accessSheet.getDataRange().getDisplayValues();
      var headers = rows[0].map(function (h) {
        return normalizeSheetKey_(h).replace(/[^A-Z0-9]+/g, '');
      });

      var colOf = function (aliases) {
        for (var a = 0; a < aliases.length; a++) {
          var idx = headers.indexOf(aliases[a]);
          if (idx !== -1) return idx;
        }
        return -1;
      };

      var cToken = colOf(['STUDENTTOKEN', 'TOKEN', 'CODIGO', 'CODIGOALUNO', 'CODIGODOALUNO']);
      var cId = colOf(['STUDENTID', 'ID', 'IDALUNO']);
      var cName = colOf(['STUDENTNAME', 'NOME', 'NOMEDOALUNO', 'ALUNO', 'ESTUDANTE', 'MENTORANDO']);
      var cProfiles = colOf(['ALLOWEDPROFILES', 'PERFIS', 'CURSOS', 'PROFILEID', 'PROFILEIDS', 'PERFISAUTORIZADOS']);
      var cDefault = colOf(['DEFAULTPROFILE', 'PERFILPADRAO']);
      var cSheet = colOf(['SPREADSHEETID', 'SPREADSHEETIDS', 'PLANILHA', 'IDPLANILHA']);
      var cLock = colOf(['LOCKPROFILE', 'BLOQUEARPERFIL', 'BLOQUEADO']);
      var cRole = colOf(['ROLE', 'PAPEL', 'TIPO']);
      var cCreate = colOf(['CANCREATESTUDY', 'CRIARPLANILHA', 'PODECRIAR']);
      var cActive = colOf(['ACTIVE', 'ATIVO', 'STATUS']);

      if (cToken !== -1) {
        for (var r = 1; r < rows.length; r++) {
          var row = rows[r];
          var tokenVal = String(row[cToken] || '').trim();
          if (!tokenVal) continue;
          var entryRow = normalizeAccessEntry_(
            {
              studentToken: tokenVal,
              studentId: cId !== -1 ? row[cId] : '',
              studentName: cName !== -1 ? row[cName] : '',
              allowedProfiles: cProfiles !== -1 ? row[cProfiles] : '',
              defaultProfile: cDefault !== -1 ? row[cDefault] : '',
              spreadsheetId: cSheet !== -1 ? row[cSheet] : '',
              lockProfile: cLock !== -1 ? row[cLock] : '',
              role: cRole !== -1 ? row[cRole] : '',
              canCreateStudy: cCreate !== -1 ? row[cCreate] : '',
              active: cActive !== -1 ? row[cActive] : ''
            },
            tokenVal
          );
          if (entryRow) byToken[entryRow.studentToken] = entryRow;
        }
      }
    }
  }

  return {
    authConfigured: requireAuth || Object.keys(byToken).length > 0,
    byToken: byToken
  };
}

function formatStudentPayload_(entry) {
  if (!entry) return null;
  return {
    studentId: entry.studentId,
    studentName: entry.studentName,
    allowedProfiles: entry.allowedProfiles,
    defaultProfile: entry.defaultProfile,
    spreadsheetId: entry.spreadsheetId,
    spreadsheetIds: entry.spreadsheetIds,
    lockProfile: entry.lockProfile,
    role: entry.role
  };
}

function authorizeStudentRequest_(params, masterSs, actionName) {
  params = params || {};
  var dir = loadAccessDirectory_(masterSs);

  if (!dir.authConfigured) {
    if (actionName === 'authStudent') {
      return {
        ok: false,
        code: 'AUTH_NOT_CONFIGURED',
        error: 'Autenticação de aluno não configurada no Apps Script (crie a aba "Acessos" ou configure STUDENT_TOKENS_JSON).'
      };
    }
    return { ok: true, authActive: false, isAdmin: false, entry: null };
  }

  // Bypass administrativo via OPTIONAL_SECRET
  if (OPTIONAL_SECRET && params.secret && params.secret === OPTIONAL_SECRET) {
    return {
      ok: true,
      authActive: true,
      isAdmin: true,
      entry: {
        studentId: 'admin',
        studentName: 'Administrador',
        allowedProfiles: ['*'],
        defaultProfile: '',
        spreadsheetId: '',
        spreadsheetIds: ['*'],
        lockProfile: false,
        role: 'admin',
        canCreateStudy: true
      }
    };
  }

  var token = String(params.studentToken || params.token || '').trim();
  if (!token) {
    return {
      ok: false,
      code: 'AUTH_REQUIRED',
      error: 'Código/token de aluno obrigatório para esta operação.'
    };
  }

  var entry = dir.byToken[token];
  if (!entry) {
    return {
      ok: false,
      code: 'INVALID_TOKEN',
      error: 'Código/token de aluno inválido ou inativo.'
    };
  }

  if (entry.role === 'admin') {
    return { ok: true, authActive: true, isAdmin: true, entry: entry };
  }

  if (actionName === 'authStudent') {
    return { ok: true, authActive: true, isAdmin: false, entry: entry };
  }

  var reqProfile = String(params.profileId || '').trim().toLowerCase();
  var reqSsId = extractSpreadsheetIdValue_(params.spreadsheetId || '');

  if (reqProfile && entry.allowedProfiles.length > 0 && entry.allowedProfiles.indexOf(reqProfile) === -1) {
    return {
      ok: false,
      code: 'FORBIDDEN_PROFILE',
      error: 'Acesso negado: o aluno não tem permissão para o perfil "' + reqProfile + '".'
    };
  }

  if (actionName === 'createStudy' || actionName === 'createSpreadsheet') {
    if (!entry.canCreateStudy) {
      return {
        ok: false,
        code: 'FORBIDDEN_ACTION',
        error: 'Acesso negado: este código de aluno não tem permissão para criar novas planilhas.'
      };
    }
    if (reqSsId && entry.spreadsheetIds.length > 0 && entry.spreadsheetIds.indexOf(reqSsId) === -1 && reqSsId !== resolveSpreadsheetId_()) {
      return {
        ok: false,
        code: 'FORBIDDEN_SPREADSHEET',
        error: 'Acesso negado: planilha modelo não autorizada para este aluno.'
      };
    }
    return { ok: true, authActive: true, isAdmin: false, entry: entry };
  }

  if (reqSsId && entry.spreadsheetIds.length > 0 && entry.spreadsheetIds.indexOf(reqSsId) === -1) {
    return {
      ok: false,
      code: 'FORBIDDEN_SPREADSHEET',
      error: 'Acesso negado: o aluno não tem permissão para a planilha solicitada.'
    };
  }

  return { ok: true, authActive: true, isAdmin: false, entry: entry };
}

/* ============================================================================
   Gravação de ciclos e sessões do Plano de Estudos
   ============================================================================ */

function applyOperation_(ss, op) {
  if (op.action === 'updateCycle' || op.action === 'upsertCycle') {
    var sheet = ss.getSheetByName(op.sheetName || DEFAULT_SHEET_NAME);
    if (!sheet) throw new Error('Aba não encontrada: ' + (op.sheetName || DEFAULT_SHEET_NAME));

    var row = Number(op.rowNumber);
    var cycleNum = Number(op.cycleNum);
    var detectedCycles = detectCycleColumns_(sheet);
    var matchedCycle = null;
    for (var ci = 0; ci < detectedCycles.length; ci++) {
      if (detectedCycles[ci].num === cycleNum) {
        matchedCycle = detectedCycles[ci];
        break;
      }
    }

    var explicitCol = op.startCol !== undefined && op.startCol !== null ? Number(op.startCol) : NaN;
    var startCol0 =
      matchedCycle
        ? matchedCycle.dateCol
        : !isNaN(explicitCol) && explicitCol === Math.floor(explicitCol) && explicitCol >= 0 && explicitCol <= 300
          ? explicitCol
          : CYCLE_START_COLS[cycleNum];

    if (!row || row < 5) throw new Error('Linha inválida: ' + row);
    if (startCol0 === undefined) throw new Error('Ciclo inválido: ' + cycleNum);

    // 1-based column in Apps Script: startCol0 + 1; escreve APENAS 4 colunas (preserva fórmulas Total e Apr. %)
    var range = sheet.getRange(row, startCol0 + 1, 1, 4);
    if (op.clear) {
      range.clearContent();
    } else {
      var d = op.data || {};
      var seguros = d.seguros === '' || d.seguros === null || d.seguros === undefined ? '' : Number(d.seguros);
      var duvidas = d.duvidas === '' || d.duvidas === null || d.duvidas === undefined ? '' : Number(d.duvidas);
      var erros   = d.erros   === '' || d.erros   === null || d.erros   === undefined ? '' : Number(d.erros);

      range.setValues([[d.date || '', seguros, duvidas, erros]]);
    }

    // Garante que fórmulas Total/Apr.(%) e totalização de linha em BX:CA existam nessa linha
    ensureCycleFormulasForRows_(sheet, row, 1, detectedCycles);
    ensureRowClosingFormulasForRange_(sheet, row, 1, detectedCycles);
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

function resolveSpreadsheetId_(explicitId) {
  var cleanExplicit = extractSpreadsheetIdValue_(explicitId || '');
  if (cleanExplicit) return cleanExplicit;
  var propId = extractSpreadsheetIdValue_(
    PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID') || ''
  );
  if (propId) return propId;
  var active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) return active.getId();
  return extractSpreadsheetIdValue_(DEFAULT_SPREADSHEET_ID);
}

function sanitizeDisplayText_(val) {
  var s = String(val === undefined || val === null ? '' : val).trim();
  if (!s || isSheetErrorToken_(s)) return '';
  return s;
}

function sanitizeDisplayMatrix_(rows) {
  if (!Array.isArray(rows)) return [];
  var out = [];
  for (var r = 0; r < rows.length; r++) {
    var row = rows[r] || [];
    var cleanRow = [];
    for (var c = 0; c < row.length; c++) {
      var cell = row[c];
      cleanRow.push(isSheetErrorToken_(cell) ? '' : cell);
    }
    out.push(cleanRow);
  }
  return out;
}

function toNum_(val) {
  if (typeof val === 'number') return isNaN(val) ? 0 : val;
  if (isSheetErrorToken_(val)) return 0;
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
  var ssId = resolveSpreadsheetId_(opts.spreadsheetId || '');
  if (!ssId) {
    throw new Error('Script Property SPREADSHEET_ID ausente. Informe apenas o ID puro da planilha nas Propriedades do script.');
  }

  var ss;
  try {
    ss = SpreadsheetApp.openById(ssId);
  } catch (openErr) {
    throw new Error(
      'Não foi possível abrir a planilha (SPREADSHEET_ID="' +
        ssId +
        '"). Verifique se informou apenas o ID puro e se a conta do Apps Script tem acesso. Detalhe: ' +
        (openErr && openErr.message ? openErr.message : String(openErr))
    );
  }
  var sh = ss.getSheetByName(DEFAULT_SHEET_NAME);
  if (!sh) throw new Error('Aba "' + DEFAULT_SHEET_NAME + '" não encontrada na planilha "' + ss.getName() + '".');

  var lastRow = sh.getLastRow();
  var cycleCols = detectCycleColumns_(sh);
  var closingInfo = detectClosingMatrixCols_(sh, cycleCols);
  var maxCols = Math.min(closingInfo.startCol, Math.max(12, sh.getLastColumn()));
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
    var m = sanitizeDisplayText_(r[1]);
    var filtro = sanitizeDisplayText_(r[2]);
    var bloco = sanitizeDisplayText_(r[3]);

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

    for (var j = 0; j < cycleCols.length; j++) {
      var cd = cycleCols[j];
      if (cd.dateCol >= r.length) break;
      var dStr = sanitizeDisplayText_(r[cd.dateCol]);
      var cSeg = toNum_(r[cd.segCol]);
      var cDuv = toNum_(r[cd.duvCol]);
      var cErr = toNum_(r[cd.errCol]);
      var cTot = cSeg + cDuv + cErr;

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

  try {
    MailApp.sendEmail({
      to: emailTo,
      subject: subject,
      htmlBody: html
    });
  } catch (mailErr) {
    throw new Error(
      'Falha ao enviar e-mail via MailApp para "' +
        emailTo +
        '": ' +
        (mailErr && mailErr.message ? mailErr.message : String(mailErr))
    );
  }

  return { sentTo: emailTo, subject: subject };
}

/**
 * Execute UMA vez manualmente (ou pelo app) para criar o disparo diário às 07:00.
 */
function criarTriggerDiarioEstudo() {
  return configureEmail_({ schedule: 'daily', hour: 7, enabled: true });
}

/**
 * Valida acesso administrativo para disparo/configuração de e-mails SEM exigir token de aluno.
 * Ordem de aceitação:
 *  1) Firebase idToken validado via Script Property FIREBASE_API_KEY (exigindo tgsm11@gmail.com / 8TFYrtoiKmhuzUx6TjAM2GoC3gW2)
 *  2) Script Property fixa EMAIL_ADMIN_SECRET ou WRITE_SECRET (ou OPTIONAL_SECRET)
 *  3) Identidade exclusiva de admin (tgsm11@gmail.com + UID 8TFYrtoiKmhuzUx6TjAM2GoC3gW2) quando nenhuma secret fixa foi definida
 */
function authorizeAdminEmailRequest_(payload) {
  payload = payload || {};
  var props = PropertiesService.getScriptProperties();
  var configuredSecret = String(
    props.getProperty('EMAIL_ADMIN_SECRET') ||
      props.getProperty('WRITE_SECRET') ||
      OPTIONAL_SECRET ||
      ''
  ).trim();
  var firebaseApiKey = String(props.getProperty('FIREBASE_API_KEY') || '').trim();

  var providedSecret = String(payload.adminSecret || payload.secret || '').trim();
  var idToken = String(payload.idToken || '').trim();
  var reqEmail = String(payload.adminEmail || '').trim().toLowerCase();
  var reqUid = String(payload.adminUid || '').trim();

  // 1) Validação criptográfica do Firebase idToken (quando FIREBASE_API_KEY está configurada)
  if (idToken && firebaseApiKey) {
    try {
      var lookupRes = UrlFetchApp.fetch(
        'https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + encodeURIComponent(firebaseApiKey),
        {
          method: 'post',
          contentType: 'application/json',
          payload: JSON.stringify({ idToken: idToken }),
          muteHttpExceptions: true
        }
      );
      if (lookupRes.getResponseCode() === 200) {
        var lookupJson = JSON.parse(lookupRes.getContentText() || '{}');
        var fbUser = lookupJson && lookupJson.users && lookupJson.users[0];
        if (
          fbUser &&
          String(fbUser.localId || '') === ADMIN_UID &&
          String(fbUser.email || '').toLowerCase() === ADMIN_EMAIL
        ) {
          return { ok: true, method: 'firebase_id_token', email: ADMIN_EMAIL };
        }
        return {
          ok: false,
          code: 'ADMIN_ONLY',
          error: 'Disparo manual de e-mails é restrito à conta administradora (' + ADMIN_EMAIL + ').'
        };
      }
    } catch (err) {
      return {
        ok: false,
        code: 'FIREBASE_VERIFY_ERROR',
        error: 'Falha ao validar idToken Firebase (verifique Script Property FIREBASE_API_KEY): ' + String(err)
      };
    }
  }

  // 2) Validação via Script Property fixa (EMAIL_ADMIN_SECRET / WRITE_SECRET)
  if (configuredSecret) {
    if (providedSecret && providedSecret === configuredSecret) {
      return { ok: true, method: 'script_property_secret', email: ADMIN_EMAIL };
    }
    // Se enviou idToken mas faltou FIREBASE_API_KEY, orienta claramente qual Script Property configurar
    if (idToken && !firebaseApiKey) {
      return {
        ok: false,
        code: 'MISSING_SCRIPT_PROPERTY',
        error:
          'Script Property FIREBASE_API_KEY ausente para validar o login do admin, ou informe o valor de EMAIL_ADMIN_SECRET em "⚙ Sincronização".'
      };
    }
    return {
      ok: false,
      code: 'INVALID_ADMIN_SECRET',
      error:
        'Chave administrativa inválida. Configure a Script Property EMAIL_ADMIN_SECRET (ou FIREBASE_API_KEY) no Apps Script.'
    };
  }

  // 3) Sem secret fixa configurada: aceita exclusivamente identidade do admin tgsm11@gmail.com / UID
  if (reqEmail === ADMIN_EMAIL && reqUid === ADMIN_UID) {
    return { ok: true, method: 'admin_identity', email: ADMIN_EMAIL };
  }

  return {
    ok: false,
    code: 'ADMIN_AUTH_REQUIRED',
    error:
      'Autenticação administrativa obrigatória (' +
      ADMIN_EMAIL +
      '). Faça login como admin ou configure a Script Property EMAIL_ADMIN_SECRET / FIREBASE_API_KEY.'
  };
}

var ACCESS_ALERT_HEADERS = [
  'email',
  'expiresAt',
  'active',
  'role',
  'name',
  'd30SentAt',
  'd15SentAt',
  'lastDailyNoticeDate',
  'expiredNoticeSentAt'
];

/**
 * Garante que a aba "Acessos" exista na planilha com os cabeçalhos obrigatórios.
 * Se ainda não existir, cria automaticamente; se já existir, adiciona colunas faltantes sem apagar dados.
 */
function ensureAccessSheet_(ss) {
  var sh = ss.getSheetByName(ACCESS_SHEET_NAME);
  var created = false;
  if (!sh) {
    sh = ss.insertSheet(ACCESS_SHEET_NAME);
    sh.getRange(1, 1, 1, ACCESS_ALERT_HEADERS.length).setValues([ACCESS_ALERT_HEADERS]);
    sh.getRange(1, 1, 1, ACCESS_ALERT_HEADERS.length).setFontWeight('bold');
    sh.setFrozenRows(1);
    created = true;
    return { sheet: sh, created: created, headers: ACCESS_ALERT_HEADERS.slice() };
  }

  var lastCol = Math.max(1, sh.getLastColumn());
  var firstRow = sh.getLastRow() >= 1 ? sh.getRange(1, 1, 1, lastCol).getDisplayValues()[0] : [];
  var existingLower = firstRow.map(function (h) {
    return String(h || '').trim().toLowerCase();
  });

  if (existingLower.filter(Boolean).length === 0) {
    sh.getRange(1, 1, 1, ACCESS_ALERT_HEADERS.length).setValues([ACCESS_ALERT_HEADERS]);
    sh.getRange(1, 1, 1, ACCESS_ALERT_HEADERS.length).setFontWeight('bold');
    sh.setFrozenRows(1);
    return { sheet: sh, created: false, headers: ACCESS_ALERT_HEADERS.slice() };
  }

  var toAppend = [];
  for (var i = 0; i < ACCESS_ALERT_HEADERS.length; i++) {
    var colName = ACCESS_ALERT_HEADERS[i];
    var colLower = colName.toLowerCase();
    var hasAlias =
      (colLower === 'name' && (existingLower.indexOf('name') !== -1 || existingLower.indexOf('studentname') !== -1 || existingLower.indexOf('nome') !== -1)) ||
      (colLower === 'expiresat' && (existingLower.indexOf('expiresat') !== -1 || existingLower.indexOf('validuntil') !== -1 || existingLower.indexOf('vigenciaate') !== -1)) ||
      (colLower === 'active' && (existingLower.indexOf('active') !== -1 || existingLower.indexOf('ativo') !== -1));
    if (!hasAlias && existingLower.indexOf(colLower) === -1) {
      toAppend.push(colName);
    }
  }

  if (toAppend.length > 0) {
    var startCol = firstRow.length + 1;
    sh.getRange(1, startCol, 1, toAppend.length).setValues([toAppend]);
    sh.getRange(1, startCol, 1, toAppend.length).setFontWeight('bold');
  }

  var updatedHeaders = sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getDisplayValues()[0];
  return { sheet: sh, created: created, headers: updatedHeaders };
}

/**
 * Aceita Date do Sheets, YYYY-MM-DD, YYYY/MM/DD, DD/MM/YYYY e DD/MM/YY.
 */
function parseFlexibleDate_(raw) {
  if (raw instanceof Date && !isNaN(raw.getTime())) {
    return new Date(raw.getFullYear(), raw.getMonth(), raw.getDate());
  }
  var s = String(raw === undefined || raw === null ? '' : raw).trim();
  if (!s) return null;

  var mIso = s.match(/^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})/);
  if (mIso) {
    var dIso = new Date(Number(mIso[1]), Number(mIso[2]) - 1, Number(mIso[3]));
    return isNaN(dIso.getTime()) ? null : dIso;
  }

  var mBr = s.match(/^(\d{1,2})[-\/](\d{1,2})[-\/](\d{2,4})$/);
  if (mBr) {
    var yr = mBr[3].length === 2 ? 2000 + Number(mBr[3]) : Number(mBr[3]);
    var dBr = new Date(yr, Number(mBr[2]) - 1, Number(mBr[1]));
    return isNaN(dBr.getTime()) ? null : dBr;
  }

  return null;
}

/**
 * Rotina automática de alertas de vigência (30 dias, 15 dias e diário nos últimos 7 dias até o bloqueio).
 * NÃO exige token manual do aluno: lê diretamente a aba "Acessos" (criando-a automaticamente se não existir)
 * e registra os envios nas colunas d30SentAt, d15SentAt, lastDailyNoticeDate e expiredNoticeSentAt.
 */
function enviarAlertasVigenciaAlunos(opts) {
  opts = opts || {};
  var dryRun = Boolean(opts.dryRun);
  var props = PropertiesService.getScriptProperties();
  var appUrl = String(props.getProperty('APP_URL') || 'https://estudo-aprovacao.vercel.app/').trim();
  var ssId = resolveSpreadsheetId_(opts.spreadsheetId || '');
  if (!ssId) {
    return {
      ok: false,
      code: 'MISSING_SPREADSHEET_ID',
      error: 'Script Property SPREADSHEET_ID ausente. Informe apenas o ID puro da planilha.'
    };
  }

  var ss;
  try {
    ss = SpreadsheetApp.openById(ssId);
  } catch (openErr) {
    return {
      ok: false,
      code: 'SPREADSHEET_OPEN_ERROR',
      error:
        'Não foi possível abrir a planilha (SPREADSHEET_ID="' +
        ssId +
        '"): ' +
        (openErr && openErr.message ? openErr.message : String(openErr))
    };
  }

  var ensured = ensureAccessSheet_(ss);
  var sh = ensured.sheet;
  if (sh.getLastRow() < 2) {
    var emptyRes = {
      ok: true,
      dryRun: dryRun,
      spreadsheetId: ssId,
      spreadsheetName: ss.getName(),
      accessSheetCreated: ensured.created,
      checked: 0,
      sent: 0,
      skipped: [],
      recipients: [],
      message: ensured.created
        ? 'Aba "Acessos" criada automaticamente com os cabeçalhos padrão. Adicione alunos (email e expiresAt) para receberem alertas.'
        : 'Aba "Acessos" encontrada, mas ainda sem linhas de alunos cadastrados.'
    };
    Logger.log('[enviarAlertasVigenciaAlunos] ' + JSON.stringify(emptyRes));
    return emptyRes;
  }

  var rawValues = sh.getDataRange().getValues();
  var displayValues = sh.getDataRange().getDisplayValues();
  var headers = displayValues[0].map(function (h) {
    return String(h || '').trim().toLowerCase();
  });

  var findCol = function (aliases) {
    for (var a = 0; a < aliases.length; a++) {
      var idx = headers.indexOf(aliases[a]);
      if (idx !== -1) return idx;
    }
    return -1;
  };

  var colEmail = findCol(['email', 'e-mail']);
  var colName = findCol(['name', 'studentname', 'nome']);
  var colExpires = findCol(['expiresat', 'validuntil', 'vigenciaate', 'vencimento']);
  var colActive = findCol(['active', 'ativo']);
  var colRole = findCol(['role', 'papel']);
  var colD30 = findCol(['d30sentat']);
  var colD15 = findCol(['d15sentat']);
  var colDaily = findCol(['lastdailynoticedate']);
  var colExpired = findCol(['expirednoticesentat']);

  if (colEmail === -1 || colExpires === -1) {
    return {
      ok: false,
      code: 'MISSING_ACCESS_COLUMNS',
      error: 'Aba "Acessos" precisa das colunas "email" e "expiresAt" (YYYY-MM-DD ou DD/MM/YYYY).'
    };
  }

  var today = new Date();
  var todayMid = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  var todayIso = Utilities.formatDate(todayMid, 'America/Sao_Paulo', 'yyyy-MM-dd');
  var nowIso = new Date().toISOString();
  var msDay = 24 * 60 * 60 * 1000;

  var sentList = [];
  var skippedList = [];
  var errorsList = [];
  var checked = 0;

  for (var i = 1; i < displayValues.length; i++) {
    var rowDisp = displayValues[i];
    var rowRaw = rawValues[i];
    var rowNum = i + 1;

    var email = String(rowDisp[colEmail] || '').trim().toLowerCase();
    var expRawVal = rowRaw[colExpires] instanceof Date ? rowRaw[colExpires] : rowDisp[colExpires];
    var expDispStr = String(rowDisp[colExpires] || '').trim();

    if (!email || email.indexOf('@') === -1) {
      if (expDispStr) skippedList.push({ row: rowNum, reason: 'email_invalido', email: email });
      continue;
    }

    if (colRole !== -1 && String(rowDisp[colRole] || '').trim().toLowerCase() === 'admin') {
      skippedList.push({ row: rowNum, email: email, reason: 'admin_ignorado' });
      continue;
    }

    if (colActive !== -1 && !parseBoolField_(rowDisp[colActive], true)) {
      skippedList.push({ row: rowNum, email: email, reason: 'inativo' });
      continue;
    }

    var expDate = parseFlexibleDate_(expRawVal);
    if (!expDate) {
      skippedList.push({ row: rowNum, email: email, reason: 'data_invalida', rawDate: expDispStr });
      continue;
    }

    checked++;
    var daysLeft = Math.round((expDate.getTime() - todayMid.getTime()) / msDay);
    var stage = '';
    var targetCol = -1;
    var alreadySent = false;

    if (daysLeft === 30) {
      stage = '30d';
      targetCol = colD30;
      alreadySent = targetCol !== -1 && Boolean(String(rowDisp[targetCol] || '').trim());
    } else if (daysLeft === 15) {
      stage = '15d';
      targetCol = colD15;
      alreadySent = targetCol !== -1 && Boolean(String(rowDisp[targetCol] || '').trim());
    } else if (daysLeft >= 0 && daysLeft <= 7) {
      stage = 'daily_' + daysLeft + 'd';
      targetCol = colDaily;
      alreadySent = targetCol !== -1 && String(rowDisp[targetCol] || '').trim().slice(0, 10) === todayIso;
    } else if (daysLeft < 0) {
      stage = 'expired';
      targetCol = colExpired;
      alreadySent = targetCol !== -1 && Boolean(String(rowDisp[targetCol] || '').trim());
    } else {
      skippedList.push({ row: rowNum, email: email, daysLeft: daysLeft, reason: 'fora_da_janela' });
      continue;
    }

    if (!opts.force && alreadySent) {
      skippedList.push({ row: rowNum, email: email, daysLeft: daysLeft, stage: stage, reason: 'ja_enviado' });
      continue;
    }

    var studentName = colName !== -1 && rowDisp[colName] ? String(rowDisp[colName]).trim() : 'Aluno(a)';
    var expBr = Utilities.formatDate(expDate, 'America/Sao_Paulo', 'dd/MM/yyyy');
    var subject =
      daysLeft > 0
        ? '[Estudo - Aprovação] Seu acesso vence em ' + daysLeft + ' dia(s) (' + expBr + ')'
        : '[Estudo - Aprovação] Aviso final: vigência encerrada / sujeito a bloqueio (' + expBr + ')';

    if (dryRun) {
      sentList.push({ row: rowNum, email: email, name: studentName, daysLeft: daysLeft, stage: stage, subject: subject, wouldSend: true });
      continue;
    }

    var bodyHtml =
      '<div style="font-family:Arial,sans-serif;max-width:600px;color:#0f172a">' +
      '<h2 style="color:#0f2e1f;margin-bottom:6px">Aviso de Vigência — Estudo - Aprovação</h2>' +
      '<p>Olá, <strong>' + escapeHtml_(studentName) + '</strong>,</p>' +
      '<p>' +
      (daysLeft > 0
        ? 'Seu acesso ao painel de estudos vence em <strong>' + daysLeft + ' dia(s)</strong> (data limite: <strong>' + expBr + '</strong>).'
        : 'O prazo de vigência do seu acesso (' + expBr + ') chegou ao limite e está sujeito a bloqueio automático.') +
      '</p>' +
      '<p>Fale com o mentor (' + ADMIN_EMAIL + ') para renovar sem perder seu histórico e cronograma.</p>' +
      '<p style="margin-top:18px"><a href="' + escapeHtml_(appUrl) + '" style="background:#0f2e1f;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none;font-weight:bold">Abrir Estudo - Aprovação</a></p>' +
      '</div>';

    try {
      MailApp.sendEmail({ to: email, subject: subject, htmlBody: bodyHtml });
      if (targetCol !== -1) {
        sh.getRange(rowNum, targetCol + 1).setValue(stage.indexOf('daily_') === 0 ? todayIso : nowIso);
      }
      sentList.push({ row: rowNum, email: email, name: studentName, daysLeft: daysLeft, stage: stage });
    } catch (sendErr) {
      errorsList.push({
        row: rowNum,
        email: email,
        error: sendErr && sendErr.message ? sendErr.message : String(sendErr)
      });
    }
  }

  var result = {
    ok: errorsList.length === 0,
    dryRun: dryRun,
    spreadsheetId: ssId,
    spreadsheetName: ss.getName(),
    accessSheetCreated: ensured.created,
    checked: checked,
    sent: sentList.length,
    recipients: sentList,
    skipped: skippedList,
    errors: errorsList,
    message: dryRun
      ? 'Diagnóstico (simulação): ' + sentList.length + ' alerta(s) elegível(is) de ' + checked + ' aluno(s) ativo(s).'
      : 'Rotina de vigência concluída: ' + sentList.length + ' e-mail(s) enviado(s) de ' + checked + ' aluno(s) ativo(s).'
  };
  Logger.log('[enviarAlertasVigenciaAlunos] ' + JSON.stringify(result));
  return result;
}

/**
 * Execute UMA vez no editor do Apps Script para ativar o disparo automático diário de alertas de vigência (30d, 15d e diário até bloqueio).
 * Remove duplicatas, cria a aba "Acessos" automaticamente se não existir e agenda o gatilho diário às 08:00.
 */
function criarTriggerAlertasVigencia() {
  var removed = 0;
  ScriptApp.getProjectTriggers()
    .filter(function (t) { return t.getHandlerFunction() === 'enviarAlertasVigenciaAlunos'; })
    .forEach(function (t) {
      ScriptApp.deleteTrigger(t);
      removed++;
    });

  var ssId = resolveSpreadsheetId_();
  var ss = openMasterSpreadsheetSafe_(ssId);
  var accessInfo = ss ? ensureAccessSheet_(ss) : { created: false, sheet: null };

  ScriptApp.newTrigger('enviarAlertasVigenciaAlunos')
    .timeBased()
    .everyDays(1)
    .atHour(8)
    .create();

  var res = {
    ok: true,
    removedDuplicates: removed,
    spreadsheetId: ssId,
    spreadsheetFound: Boolean(ss),
    accessSheetCreated: Boolean(accessInfo.created),
    message:
      'Trigger diário de alertas de vigência criado para 08:00 (' +
      removed +
      ' duplicata(s) removida(s)' +
      (accessInfo.created ? '; aba "Acessos" criada automaticamente' : '') +
      ').'
  };
  Logger.log('[criarTriggerAlertasVigencia] ' + JSON.stringify(res));
  return res;
}

/**
 * Função segura de diagnóstico (dry-run: NÃO envia e-mails reais).
 * Execute no editor do Apps Script para conferir Script Properties, SPREADSHEET_ID, aba "Acessos",
 * triggers ativos e quais alunos entrariam nas faixas de 30d / 15d / diário / expirado.
 */
function testarAlertasVigencia(opts) {
  opts = opts || {};
  var props = PropertiesService.getScriptProperties();
  var rawSsProp = String(props.getProperty('SPREADSHEET_ID') || '').trim();
  var cleanSsId = resolveSpreadsheetId_(opts.spreadsheetId || '');
  var emailTo = String(props.getProperty('EMAIL_TO') || '').trim();
  var appUrl = String(props.getProperty('APP_URL') || '').trim();
  var hasFbKey = Boolean(String(props.getProperty('FIREBASE_API_KEY') || '').trim());
  var hasAdminSecret = Boolean(
    String(props.getProperty('EMAIL_ADMIN_SECRET') || props.getProperty('WRITE_SECRET') || '').trim()
  );

  var triggers = ScriptApp.getProjectTriggers().map(function (t) {
    return t.getHandlerFunction();
  });

  var warnings = [];
  if (!rawSsProp) warnings.push('SPREADSHEET_ID não definido nas Script Properties (usando fallback).');
  if (rawSsProp && rawSsProp !== extractSpreadsheetIdValue_(rawSsProp)) {
    warnings.push('SPREADSHEET_ID contém URL completa — higienizado automaticamente para "' + cleanSsId + '".');
  }
  if (!emailTo) warnings.push('EMAIL_TO não definido nas Script Properties.');
  if (!appUrl) warnings.push('APP_URL não definido nas Script Properties (usando padrão estudo-aprovacao.vercel.app).');
  if (!hasFbKey && !hasAdminSecret) {
    warnings.push('Configure FIREBASE_API_KEY (recomendado) ou EMAIL_ADMIN_SECRET nas Script Properties.');
  }

  var sim = enviarAlertasVigenciaAlunos({ dryRun: true, spreadsheetId: cleanSsId });
  var report = {
    ok: sim.ok,
    diagnostics: {
      spreadsheetIdResolved: cleanSsId,
      emailToConfigured: Boolean(emailTo),
      appUrlConfigured: Boolean(appUrl),
      firebaseApiKeyConfigured: hasFbKey,
      adminSecretConfigured: hasAdminSecret,
      activeTriggers: triggers,
      remainingDailyEmailQuota: MailApp.getRemainingDailyQuota(),
      warnings: warnings
    },
    simulation: sim
  };
  Logger.log('[testarAlertasVigencia] ' + JSON.stringify(report, null, 2));
  return report;
}

function removerTriggerDiarioEstudo() {
  ScriptApp.getProjectTriggers()
    .filter(function (t) { return t.getHandlerFunction() === 'enviarRelatorioEstudo'; })
    .forEach(function (t) { ScriptApp.deleteTrigger(t); });
}

/* ============================================================================
   Criação de nova planilha clonando o modelo pelo Drive (ação: createStudy)
   - Limpa matérias, tópicos, blocos e lançamentos antigos em Registro e Controle
   - Atualiza cabeçalhos/títulos/notas removendo marcas residuais de tribunal
   - Mantém formatação, validações e a área protegida BX:CF 100% intacta
   ============================================================================ */

function scrubResidualTribunalText_(text, examTitle, studentName) {
  var s = String(text || '');
  if (!s) return s;
  var out = s;
  if (/trteiros/i.test(out)) {
    out = out.replace(/trteiros/gi, examTitle || 'Painel de Estudo');
  }
  if (/ajaj\s*\+\s*tjaa/i.test(out)) {
    out = out.replace(/ajaj\s*\+\s*tjaa/gi, (examTitle || 'Estudo').toUpperCase());
  }
  if (studentName && /j[eé]ssica\s+menezes(\s+da\s+costa)?/i.test(out)) {
    out = out.replace(/j[eé]ssica\s+menezes(\s+da\s+costa)?/gi, studentName);
  }
  return out;
}

function createStudy_(payload) {
  payload = payload || {};
  var spec = payload.spec && typeof payload.spec === 'object' ? payload.spec : payload;
  var studentName = String(spec.studentName || 'Estudante').trim();
  var examTitle = String(spec.examTitle || 'Novo Estudo').trim();
  var profileId = String(spec.profileId || payload.profileId || '').trim().toLowerCase();
  var isTrtRs = profileId === 'trt-rs';
  var rawMode = String(spec.structureMode || spec.blocksMode || 'abc').trim().toLowerCase();
  var structureMode =
    rawMode === 'enxuto' || rawMode === 'single' || rawMode === '1' ? 'enxuto' : 'completo';
  var rawMin = Number(
    spec.blockMinutes != null
      ? spec.blockMinutes
      : spec.minutesPerBlock != null
        ? spec.minutesPerBlock
        : 75
  );
  var blockMinutes = !isNaN(rawMin) && rawMin > 0 ? Math.max(15, Math.min(240, Math.round(rawMin))) : 75;

  var title = String(
    spec.spreadsheetTitle || (studentName + ' - ' + examTitle + ' - Controle de Resultados')
  ).trim();
  var templateId = String(
    spec.templateSpreadsheetId ||
      payload.templateSpreadsheetId ||
      payload.spreadsheetId ||
      resolveSpreadsheetId_()
  ).trim();

  // 1) Clona a planilha modelo pelo Google Drive (preserva layout, gráficos e formatação)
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

  // Salva metadados de estrutura do novo perfil
  try {
    PropertiesService.getScriptProperties().setProperty(
      'SHEET_STRUCTURE_' + ss.getId(),
      JSON.stringify({
        structureMode: structureMode,
        blockMinutes: blockMinutes,
        examTitle: examTitle,
        profileId: profileId,
        updatedAt: new Date().toISOString()
      })
    );
  } catch (_) {}

  // 3) Atualiza cabeçalho do estudante e remove textos residuais de tribunal na aba Início
  var inicioSheet = ss.getSheetByName('Início');
  if (inicioSheet) {
    updateInicioMeta_(inicioSheet, studentName, examTitle, spec.endDateBR || '', isTrtRs);
  }

  // 4) Reset limpo em "Registro de Questões" (limpa matérias, tópicos, blocos, ciclos antigos
  //    e resíduos de valores/fórmulas na matriz final BX:CF a partir da linha 5; atualiza B3;
  //    preserva formatação, larguras, validações de dados e proteções da faixa BX:CF)
  var regSheet = ss.getSheetByName(DEFAULT_SHEET_NAME);
  var populatedTopics = 0;
  var closingSync = null;
  if (regSheet) {
    resetRegistroForNewStudy_(regSheet, examTitle, studentName, isTrtRs);

    // Se o wizard enviou matérias/tópicos do edital (PDF ou texto), já popula a partir da linha 5
    if (Array.isArray(spec.subjects) && spec.subjects.length > 0) {
      var flatItems = [];
      for (var si = 0; si < spec.subjects.length; si++) {
        var subj = spec.subjects[si] || {};
        var sName = String(subj.materia || '').trim();
        var sSigla = String(subj.sigla || '').trim().toUpperCase();
        var sTopics = Array.isArray(subj.topics) ? subj.topics : [];
        if (!sName || sTopics.length === 0) continue;
        for (var ti = 0; ti < sTopics.length; ti++) {
          var tName = String(sTopics[ti] || '').trim();
          if (!tName) continue;
          flatItems.push({
            materia: sName,
            sigla: sSigla,
            topico: tName,
            blocos: structureMode === 'enxuto' ? ['A'] : ['A', 'B', 'C']
          });
        }
      }
      if (flatItems.length > 0) {
        var addRes = addSyllabusItemsLocked_(
          ss,
          flatItems,
          regSheet.getName(),
          structureMode === 'enxuto' ? 'single' : 'abc'
        );
        populatedTopics = addRes && addRes.addedTopics ? addRes.addedTopics : 0;
      }
    }

    // Reconstroi a faixa final BX:CF (totais por linha e resumo por matéria/bloco) sem alterar proteções/formatação
    closingSync = ensureClosingMatrixFormulas_(regSheet, null, null, structureMode);
  }

  // 5) Sincroniza "Controle por Bloco", atualiza títulos/nota neutra, reancora gráficos
  //    e zera/revincula contadores em "Início" e "Análise p/ (Dashboard)"
  syncControlePorBloco_(ss, {
    structureMode: structureMode,
    examTitle: examTitle,
    studentName: studentName,
    profileId: profileId,
    isTrtRs: isTrtRs,
    sheetName: DEFAULT_SHEET_NAME
  });

  // 6) Limpa lançamentos antigos das abas "Plano de Estudos" (preserva fórmulas Status)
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
      if (!isTrtRs) {
        scrubHeaderRows_(sh, 3, Math.min(20, sh.getLastColumn() || 12), examTitle, studentName);
      }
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
    structureMode: structureMode,
    blockMinutes: blockMinutes,
    populatedTopics: populatedTopics,
    closingSync: closingSync,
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

function scrubHeaderRows_(sheet, maxRows, maxCols, examTitle, studentName) {
  var rCount = Math.min(maxRows, Math.max(1, sheet.getLastRow() || maxRows));
  var cCount = Math.min(maxCols, Math.max(1, sheet.getLastColumn() || maxCols));
  var range = sheet.getRange(1, 1, rCount, cCount);
  var vals = range.getDisplayValues();
  var forms = range.getFormulas();
  for (var r = 0; r < rCount; r++) {
    for (var c = 0; c < cCount; c++) {
      if (forms[r][c]) continue;
      var txt = String(vals[r][c] || '');
      if (!txt) continue;
      var cleaned = scrubResidualTribunalText_(txt, examTitle, studentName);
      if (cleaned !== txt) {
        sheet.getRange(r + 1, c + 1).setValue(cleaned);
      }
    }
  }
}

function updateInicioMeta_(sheet, studentName, examTitle, examDate, isTrtRs) {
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
          startCol0 = Math.max(startCol0, merges[0].getLastColumn());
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
      if (formulas[r][c]) continue;
      var rawVal = String(values[r][c] || '');
      var norm = normalizeSheetKey_(rawVal);
      if (!norm) continue;

      if (norm.indexOf('NOME DO MENTORANDO') === 0 || norm.indexOf('MENTORANDO:') === 0) {
        if (!isTrtRs && norm.indexOf('NOME DO MENTORANDO') === 0) {
          sheet.getRange(r + 1, c + 1).setValue('ESTUDANTE:');
        }
        writeNextEditable(r, c, studentName);
      } else if (norm.indexOf('CONCURSO:') === 0) {
        writeNextEditable(r, c, examTitle);
      } else if (examDate && norm.indexOf('DATA DA SUA PROVA') === 0) {
        writeNextEditable(r, c, examDate);
      } else if (!isTrtRs && norm.indexOf('CONTROLE DE RESULTADOS') === 0) {
        sheet.getRange(r + 1, c + 1).setValue('Controle de Resultados — ' + examTitle);
      } else if (!isTrtRs) {
        var scrubbed = scrubResidualTribunalText_(rawVal, examTitle, studentName);
        if (scrubbed !== rawVal) {
          sheet.getRange(r + 1, c + 1).setValue(scrubbed);
        }
      }
    }
  }
}

function resetRegistroForNewStudy_(regSheet, examTitle, studentName, isTrtRs) {
  // Atualiza título da aba (B3) e limpa resíduos de tribunal no cabeçalho (A1:E4)
  var headerTitle = 'Registro de Questões | ' + String(examTitle || 'ESTUDO').trim().toUpperCase();
  regSheet.getRange(3, 2).setValue(headerTitle);

  if (!isTrtRs) {
    var a1 = String(regSheet.getRange(1, 1).getDisplayValue() || '').trim();
    if (/^bom\s+daa$/i.test(a1)) {
      regSheet.getRange(1, 1).clearContent();
    }
    scrubHeaderRows_(regSheet, 4, 5, examTitle, studentName);
  }

  // Limpa completamente matérias, tópicos, blocos (B5:D), ciclos antigos (F5..fim dos ciclos)
  // e resíduos de valores/fórmulas antigos da matriz final BX5:CF{lastRow}.
  // Usa apenas clearContent() -> preserva 100% da formatação, larguras, validações,
  // cabeçalhos das linhas 1..4 e proteções da faixa BX:CF (NUNCA chama deleteRow()).
  var lastRow = regSheet.getLastRow();
  if (lastRow < 5) return;

  var numRows = lastRow - 4;
  var cycleCols = detectCycleColumns_(regSheet);
  var closingInfo = detectClosingMatrixCols_(regSheet, cycleCols);
  var lastCycleCol1 = closingInfo.startCol; // 1-based col imediatamente antes de BX (ex.: col 75 = BW)
  var sheetLastCol = Math.max(4, regSheet.getLastColumn());

  regSheet.getRange(5, 2, numRows, 3).clearContent(); // B5:D{lastRow}
  if (lastCycleCol1 >= 6) {
    var clearWidth = Math.min(lastCycleCol1, sheetLastCol) - 5;
    if (clearWidth > 0) {
      regSheet.getRange(5, 6, numRows, clearWidth).clearContent(); // F5:BW{lastRow}
    }
  }

  // Limpa valores/fórmulas residuais da matriz de encerramento BX5:CF{lastRow} preservando proteções e estilos
  if (sheetLastCol >= closingInfo.startCol + 1) {
    try {
      var closingWidth = Math.min(closingInfo.width, sheetLastCol - closingInfo.startCol);
      if (closingWidth > 0) {
        regSheet.getRange(5, closingInfo.startCol + 1, numRows, closingWidth).clearContent();
      }
    } catch (_) {}
  }
}

function clearRegistroEntries_(regSheet) {
  var lastRow = regSheet.getLastRow();
  if (lastRow < 5) return;

  var cycleCols = detectCycleColumns_(regSheet);
  var ranges = [];
  for (var i = 0; i < cycleCols.length; i++) {
    var c = cycleCols[i];
    var startL = colIndexToLetter_(c.dateCol);
    var endL = colIndexToLetter_(c.errCol); // Apenas Data, Seguros, Com dúvida e Erros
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

      // Limpa também a linha de datas antigas do template antes de gravar o novo cronograma
      if (rIdx + 2 <= lastRow) {
        clearRanges.push(startColL + (rIdx + 2) + ':' + endColL + (rIdx + 2));
      }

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

/* ============================================================================
   Log diário de horas de estudo executadas (aba dedicada "Log de Horas")
   Nunca altera "Registro de Questões" nem a área protegida BX:CF.
   ============================================================================ */

function findHoursLogSheet_(ss) {
  var exact = ss.getSheetByName(HOURS_LOG_SHEET_NAME);
  if (exact) return exact;
  var sheets = ss.getSheets();
  var targetNorm = normalizeSheetKey_(HOURS_LOG_SHEET_NAME);
  for (var i = 0; i < sheets.length; i++) {
    if (normalizeSheetKey_(sheets[i].getName()) === targetNorm) {
      return sheets[i];
    }
  }
  return null;
}

function ensureHoursLogSheet_(ss) {
  var sheet = findHoursLogSheet_(ss);
  if (!sheet) {
    sheet = ss.insertSheet(HOURS_LOG_SHEET_NAME);
    sheet.getRange(1, 1, 1, HOURS_LOG_HEADERS.length).setValues([HOURS_LOG_HEADERS]);
    try {
      sheet.setFrozenRows(1);
      sheet.getRange(1, 1, 1, HOURS_LOG_HEADERS.length).setFontWeight('bold');
    } catch (_) {}
    return sheet;
  }

  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, HOURS_LOG_HEADERS.length).setValues([HOURS_LOG_HEADERS]);
    try {
      sheet.setFrozenRows(1);
      sheet.getRange(1, 1, 1, HOURS_LOG_HEADERS.length).setFontWeight('bold');
    } catch (_) {}
  }
  return sheet;
}

function normalizeHoursDate_(rawDate) {
  var str = String(rawDate || '').trim();
  var iso = str.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) {
    return {
      iso: iso[1] + '-' + iso[2] + '-' + iso[3],
      br: iso[3] + '/' + iso[2] + '/' + iso[1]
    };
  }
  var br = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (br) {
    var yyyy = br[3].length === 2 ? String(2000 + Number(br[3])) : br[3];
    var mm = ('0' + Number(br[2])).slice(-2);
    var dd = ('0' + Number(br[1])).slice(-2);
    return {
      iso: yyyy + '-' + mm + '-' + dd,
      br: dd + '/' + mm + '/' + yyyy
    };
  }
  var now = new Date();
  var y = now.getFullYear();
  var m = ('0' + (now.getMonth() + 1)).slice(-2);
  var d = ('0' + now.getDate()).slice(-2);
  return {
    iso: y + '-' + m + '-' + d,
    br: d + '/' + m + '/' + y
  };
}

function toDecimalNum_(val) {
  if (typeof val === 'number') return isNaN(val) ? 0 : val;
  var s = String(val === undefined || val === null ? '' : val).trim();
  if (!s || isSheetErrorToken_(s)) return 0;
  var hasDot = s.indexOf('.') !== -1;
  var hasComma = s.indexOf(',') !== -1;
  var normalized = s;
  if (hasDot && hasComma) {
    normalized = s.lastIndexOf(',') > s.lastIndexOf('.')
      ? s.replace(/\./g, '').replace(',', '.')
      : s.replace(/,/g, '');
  } else if (hasComma) {
    normalized = s.replace(',', '.');
  }
  normalized = normalized.replace(/[^\d.-]/g, '');
  var n = Number(normalized);
  return isNaN(n) ? 0 : n;
}

function readHoursLog_(ss) {
  var sheet = findHoursLogSheet_(ss);
  if (!sheet || sheet.getLastRow() < 2) {
    return {
      ok: true,
      spreadsheetId: ss.getId(),
      sheetName: HOURS_LOG_SHEET_NAME,
      entries: [],
      timestamp: new Date().toISOString()
    };
  }

  var lastRow = sheet.getLastRow();
  var numCols = Math.max(HOURS_LOG_HEADERS.length, sheet.getLastColumn());
  var values = sheet.getRange(2, 1, lastRow - 1, Math.min(numCols, HOURS_LOG_HEADERS.length)).getDisplayValues();
  var entries = [];

  for (var i = 0; i < values.length; i++) {
    var r = values[i];
    var rawDate = String(r[0] || '').trim();
    var materia = String(r[1] || '').trim();
    var conteudo = String(r[2] || '').trim();
    var tipo = String(r[3] || '').trim();
    var minutos = Math.round(toDecimalNum_(r[4]));
    var horas = toDecimalNum_(r[5]);
    var observacao = String(r[6] || '').trim();
    var criadoEm = String(r[7] || '').trim();

    if (!rawDate && !materia && !conteudo && minutos <= 0 && horas <= 0) continue;

    if (minutos <= 0 && horas > 0) minutos = Math.round(horas * 60);
    if (minutos > 0) horas = Math.round((minutos / 60) * 100) / 100;

    var dt = normalizeHoursDate_(rawDate);
    entries.push({
      rowNumber: i + 2,
      date: dt.iso,
      dateBR: dt.br,
      materia: materia || 'Geral',
      conteudo: conteudo,
      tipo: tipo || 'Estudo',
      minutos: Math.round(minutos),
      horas: Math.round(horas * 100) / 100,
      observacao: observacao,
      criadoEm: criadoEm
    });
  }

  return {
    ok: true,
    spreadsheetId: ss.getId(),
    sheetName: sheet.getName(),
    entries: entries,
    timestamp: new Date().toISOString()
  };
}

function logHoursEntry_(ss, payload) {
  payload = payload || {};
  var raw = payload.entry && typeof payload.entry === 'object' ? payload.entry : payload;

  var dt = normalizeHoursDate_(raw.date || raw.data || '');
  var materia = String(raw.materia || '').trim().slice(0, 140);
  var conteudo = String(raw.conteudo || raw.conteudoTrabalhado || '').trim().slice(0, 300);
  var tipo = String(raw.tipo || 'Teoria/PDF').trim().slice(0, 60) || 'Teoria/PDF';
  var observacao = String(raw.observacao || '').trim().slice(0, 500);
  var criadoEm = String(raw.criadoEm || new Date().toISOString()).trim().slice(0, 64);

  var minutos = toDecimalNum_(raw.minutos);
  var horas = toDecimalNum_(raw.horas);
  if (minutos <= 0 && horas > 0) {
    minutos = Math.round(horas * 60);
    horas = Math.round((minutos / 60) * 100) / 100;
  } else if (minutos > 0) {
    minutos = Math.round(minutos);
    horas = Math.round((minutos / 60) * 100) / 100;
  }

  if (!materia) {
    return { ok: false, error: 'Informe a matéria estudada.' };
  }
  if (minutos <= 0 || minutos > 1440) {
    return { ok: false, error: 'Informe um tempo executado válido (entre 1 minuto e 24 horas).' };
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var sheet = ensureHoursLogSheet_(ss);
    var nextRow = Math.max(2, sheet.getLastRow() + 1);
    sheet.getRange(nextRow, 1, 1, HOURS_LOG_HEADERS.length).setValues([
      [dt.br, materia, conteudo, tipo, minutos, horas, observacao, criadoEm]
    ]);
    SpreadsheetApp.flush();

    var created = {
      rowNumber: nextRow,
      date: dt.iso,
      dateBR: dt.br,
      materia: materia,
      conteudo: conteudo,
      tipo: tipo,
      minutos: minutos,
      horas: horas,
      observacao: observacao,
      criadoEm: criadoEm
    };

    return {
      ok: true,
      spreadsheetId: ss.getId(),
      sheetName: sheet.getName(),
      entry: created,
      entries: readHoursLog_(ss).entries,
      timestamp: new Date().toISOString()
    };
  } finally {
    lock.releaseLock();
  }
}

function deleteHoursLogEntry_(ss, payload) {
  payload = payload || {};
  var targetCriadoEm = String(payload.criadoEm || (payload.entry && payload.entry.criadoEm) || '').trim();
  var targetRow = Number(payload.rowNumber || (payload.entry && payload.entry.rowNumber) || 0);

  if (!targetCriadoEm && (!targetRow || targetRow < 2)) {
    return { ok: false, error: 'Informe rowNumber ou criadoEm do lançamento a excluir.' };
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var sheet = findHoursLogSheet_(ss);
    if (!sheet || sheet.getLastRow() < 2) {
      return { ok: false, error: 'Aba "Log de Horas" ainda não possui lançamentos.' };
    }

    var lastRow = sheet.getLastRow();
    var rowToDelete = -1;

    if (targetCriadoEm) {
      var idCol = sheet.getRange(2, 8, lastRow - 1, 1).getDisplayValues();
      for (var i = 0; i < idCol.length; i++) {
        if (String(idCol[i][0] || '').trim() === targetCriadoEm) {
          rowToDelete = i + 2;
          break;
        }
      }
    }

    if (rowToDelete === -1 && targetRow >= 2 && targetRow <= lastRow) {
      rowToDelete = Math.floor(targetRow);
    }

    if (rowToDelete < 2 || rowToDelete > lastRow) {
      return { ok: false, error: 'Lançamento não encontrado na aba "Log de Horas".' };
    }

    sheet.deleteRow(rowToDelete);
    SpreadsheetApp.flush();

    return {
      ok: true,
      spreadsheetId: ss.getId(),
      deletedRow: rowToDelete,
      entries: readHoursLog_(ss).entries,
      timestamp: new Date().toISOString()
    };
  } finally {
    lock.releaseLock();
  }
}

/* ============================================================================
   Editor de Cronograma / Edital em tempo real na aba "Registro de Questões"
   - Nunca chama deleteRow() nem insertRow() para preservar 100% da área BX:CF
   - Preserva lançamentos existentes e fórmulas de Total e Apr. (%) em F:BV
   - Protegido por LockService contra gravação simultânea
   ============================================================================ */

function extractSubjectSigla_(str) {
  var s = String(str || '').trim();
  if (!s) return '';
  var bracket = s.match(/\[\s*([A-Za-z0-9/]{1,8})\s*\]\s*$/);
  if (bracket) return bracket[1].toUpperCase();
  var paren = s.match(/\(\s*([A-Za-z0-9/]{1,8})\s*\)\s*$/);
  if (paren) return paren[1].toUpperCase();
  var prefix = s.match(/^([A-Z0-9/]{2,8})\s*[-–—:]\s+.+/);
  if (prefix) return prefix[1].toUpperCase();
  if (/^[A-Z0-9/]{2,8}$/.test(s)) return s.toUpperCase();
  return '';
}

function normalizeSubjectKey_(str) {
  var cleaned = String(str || '')
    .replace(/\s*[\[\(]\s*[A-Za-z0-9/]{1,8}\s*[\]\)]\s*$/, '')
    .replace(/^[A-Z0-9/]{2,8}\s*[-–—:]\s+/, '')
    .replace(/[:;.\s]+$/, '')
    .trim();
  return normalizeSheetKey_(cleaned || str);
}

function normalizeTopicKey_(str) {
  return normalizeSheetKey_(str);
}

function stripFiltroPrefix_(normTopic) {
  return String(normTopic || '').replace(/^FILTRO\s*0*\d+\s*[-–:]\s*/, '').trim();
}

function normalizeBlocoLetter_(raw) {
  var s = String(raw || '').trim();
  var m = s.match(/bloco[\s\-–]*([A-Z0-9])/i);
  if (m) return m[1].toUpperCase();
  if (/^[A-Z0-9]$/i.test(s)) return s.toUpperCase();
  return s ? s.toUpperCase() : 'A';
}

function formatBlocoLabel_(letter) {
  return 'Bloco - ' + normalizeBlocoLetter_(letter);
}

function normalizeBlocksList_(blocos, fallbackMode) {
  if (Array.isArray(blocos) && blocos.length > 0) {
    var out = [];
    for (var i = 0; i < blocos.length; i++) {
      var l = normalizeBlocoLetter_(blocos[i]);
      if (out.indexOf(l) === -1) out.push(l);
    }
    return out.length ? out : ['A'];
  }
  if (blocos === 1 || blocos === '1' || blocos === 'single' || blocos === 'enxuto') {
    return ['A'];
  }
  if (blocos === 3 || blocos === '3' || blocos === 'abc') {
    return ['A', 'B', 'C'];
  }
  if (fallbackMode === 1 || fallbackMode === '1' || fallbackMode === 'single' || fallbackMode === 'enxuto') {
    return ['A'];
  }
  return ['A', 'B', 'C'];
}

function formatSubjectCell_(materia, sigla) {
  var cleanName = String(materia || '').replace(/\s*\[[A-Za-z0-9/]{1,8}\]\s*$/, '').trim();
  var cleanSigla = String(sigla || '').trim().toUpperCase();
  if (!cleanName) return '';
  return cleanSigla ? cleanName + ' [' + cleanSigla + ']' : cleanName;
}

function rowHasCycleHistory_(rowValues, optCycleCols) {
  var cycles = optCycleCols || CYCLE_BLOCKS;
  for (var c = 0; c < cycles.length; c++) {
    var cd = cycles[c];
    var dCol = cd.dateCol != null ? cd.dateCol : cd.startCol;
    var sCol = cd.segCol != null ? cd.segCol : cd.startCol + 1;
    var uCol = cd.duvCol != null ? cd.duvCol : cd.startCol + 2;
    var eCol = cd.errCol != null ? cd.errCol : cd.startCol + 3;
    if (dCol >= rowValues.length) break;
    var v0 = String(rowValues[dCol] || '').trim();
    var v1 = String(rowValues[sCol] || '').trim();
    var v2 = String(rowValues[uCol] || '').trim();
    var v3 = String(rowValues[eCol] || '').trim();
    if (
      (v0 && !isSheetErrorToken_(v0)) ||
      (v1 && !isSheetErrorToken_(v1)) ||
      (v2 && !isSheetErrorToken_(v2)) ||
      (v3 && !isSheetErrorToken_(v3))
    ) {
      return true;
    }
  }
  return false;
}

function scanRegistroRows_(sheet) {
  var lastRow = Math.max(4, sheet.getLastRow());
  var cycleCols = detectCycleColumns_(sheet);
  var closingInfo = detectClosingMatrixCols_(sheet, cycleCols);
  var maxCols = Math.min(closingInfo.startCol, Math.max(4, sheet.getLastColumn()));
  var values = lastRow >= 5 ? sheet.getRange(5, 1, lastRow - 4, maxCols).getDisplayValues() : [];

  var rowsMeta = [];
  var existingTopicKeys = {};
  var existingTopicCoreKeys = {};
  var existingBlockKeys = {};
  var lastContentRow = 4;
  var lastSubjectKey = '';
  var currentMateriaRaw = '';
  var currentSubjectKey = '';
  var currentSubjectSigla = '';
  var currentTopicoRaw = '';
  var currentTopicKey = '';
  var currentTopicCore = '';

  for (var i = 0; i < values.length; i++) {
    var rowNum = i + 5;
    var r = values[i];
    var matCell = sanitizeDisplayText_(r[1]);
    var fltCell = sanitizeDisplayText_(r[2]);
    var blkCell = sanitizeDisplayText_(r[3]);

    if (matCell || fltCell || blkCell) {
      lastContentRow = rowNum;
    }

    if (matCell) {
      currentMateriaRaw = matCell.replace(/\s+/g, ' ').trim();
      currentSubjectKey = normalizeSubjectKey_(currentMateriaRaw);
      currentSubjectSigla = extractSubjectSigla_(currentMateriaRaw);
      currentTopicoRaw = '';
      currentTopicKey = '';
      currentTopicCore = '';
      lastSubjectKey = currentSubjectKey;
    }

    if (fltCell) {
      currentTopicoRaw = fltCell.replace(/\s+/g, ' ').trim();
      currentTopicKey = normalizeTopicKey_(currentTopicoRaw);
      currentTopicCore = stripFiltroPrefix_(currentTopicKey);
    }

    var isSubjectHeaderOnly = Boolean(matCell && !fltCell && !blkCell);
    var isDataRow = Boolean(blkCell && currentSubjectKey && currentTopicKey);
    var blocoLetter = isDataRow ? normalizeBlocoLetter_(blkCell) : '';
    var hasHistory = isDataRow ? rowHasCycleHistory_(r, cycleCols) : false;

    if (isDataRow) {
      var tk = currentSubjectKey + '::' + currentTopicKey;
      var tck = currentSubjectKey + '::' + (currentTopicCore || currentTopicKey);
      existingTopicKeys[tk] = true;
      existingTopicCoreKeys[tck] = true;
      existingBlockKeys[tk + '::' + blocoLetter] = rowNum;
      existingBlockKeys[tck + '::' + blocoLetter] = rowNum;
    }

    rowsMeta.push({
      rowNumber: rowNum,
      matCell: matCell,
      fltCell: fltCell,
      blkCell: blkCell,
      subjectRaw: currentMateriaRaw,
      subjectKey: currentSubjectKey,
      subjectSigla: currentSubjectSigla,
      topicRaw: currentTopicoRaw,
      topicKey: currentTopicKey,
      topicCore: currentTopicCore,
      bloco: blocoLetter,
      isSubjectHeaderOnly: isSubjectHeaderOnly,
      isDataRow: isDataRow,
      hasHistory: hasHistory
    });
  }

  return {
    rowsMeta: rowsMeta,
    existingTopicKeys: existingTopicKeys,
    existingTopicCoreKeys: existingTopicCoreKeys,
    existingBlockKeys: existingBlockKeys,
    lastContentRow: lastContentRow,
    lastSubjectKey: lastSubjectKey
  };
}

function isSheetErrorToken_(val) {
  return SHEET_ERROR_TOKEN_RE.test(String(val || '').trim());
}

function getFormulaArgSep_(ss) {
  var locale = '';
  try {
    locale = String((ss && ss.getSpreadsheetLocale ? ss.getSpreadsheetLocale() : '') || '').toLowerCase();
  } catch (_) {}
  // Locales com vírgula decimal (como pt_BR) exigem ';' entre argumentos de fórmula no Google Sheets
  if (!locale || /^(pt|es|fr|de|it|nl|pl|ru|tr|sv|no|da|fi|cs|sk|hu|ro|bg|hr|sl|el|uk|vi|id|ca)/i.test(locale)) {
    return ';';
  }
  return ',';
}

/**
 * Detecta dinamicamente o início da faixa de encerramento da matriz de ciclos (BX:CF,
 * col 75..83 0-based) na aba "Registro de Questões", preservando seus cabeçalhos/proteções.
 */
function detectClosingMatrixCols_(sheet, optCycleCols) {
  var lastCycleEnd = 73; // BV = 73 (0-based)
  if (Array.isArray(optCycleCols) && optCycleCols.length > 0) {
    lastCycleEnd = optCycleCols[optCycleCols.length - 1].aprCol;
  }
  var defaultStart = Math.max(75, lastCycleEnd + 2); // BX = 75 (0-based, col 76 1-based)
  var startCol = defaultStart;

  if (sheet && sheet.getRange) {
    try {
      var lastCol = Math.min(96, Math.max(defaultStart + 9, sheet.getLastColumn() || 84));
      var headers = sheet.getRange(3, 1, 2, lastCol).getDisplayValues();
      var r3 = headers[0] || [];
      var r4 = headers[1] || [];
      for (var c = Math.max(10, lastCycleEnd + 1); c < lastCol; c++) {
        var h3 = normalizeSheetKey_(r3[c]);
        var h4 = normalizeSheetKey_(r4[c]);
        if (
          h3.indexOf('NAO FACA NENHUMA ALTERACAO') !== -1 ||
          h4.indexOf('AREA PROTEGIDA') !== -1
        ) {
          startCol = c;
          break;
        }
      }
    } catch (_) {}
  }

  return {
    startCol: startCol,         // BX (0-based 75, 1-based 76)
    endCol: startCol + 8,       // CF (0-based 83, 1-based 84)
    width: 9,                   // BX..CF (4 cols totais por linha + 5 cols resumo por matéria/bloco)
    rowSegCol: startCol,        // BX
    rowDuvCol: startCol + 1,    // BY
    rowErrCol: startCol + 2,    // BZ
    rowTotCol: startCol + 3,    // CA
    subjBlockCol: startCol + 4, // CB
    subjSegCol: startCol + 5,   // CC
    subjDuvCol: startCol + 6,   // CD
    subjErrCol: startCol + 7,   // CE
    subjTotCol: startCol + 8    // CF
  };
}

/**
 * Detecta dinamicamente as colunas de cada ciclo a partir da linha 4 de "Registro de Questões",
 * encerrando estritamente antes da faixa final de consolidação (BX:CF).
 */
function detectCycleColumns_(sheet) {
  var fallback = [];
  for (var f = 0; f < CYCLE_BLOCKS.length; f++) {
    var sc0 = CYCLE_BLOCKS[f].startCol;
    fallback.push({
      num: CYCLE_BLOCKS[f].num,
      dateCol: sc0,
      segCol: sc0 + 1,
      duvCol: sc0 + 2,
      errCol: sc0 + 3,
      totCol: sc0 + 4,
      aprCol: sc0 + 5
    });
  }
  if (!sheet || !sheet.getRange) return fallback;

  try {
    var scanLimit = Math.min(90, Math.max(12, sheet.getLastColumn() || 84));
    var headerRows = sheet.getRange(3, 1, 2, scanLimit).getDisplayValues();
    var row3 = headerRows[0] || [];
    var headerRow = headerRows[1] || [];

    // Identifica início da matriz final BX:CF para não confundir colunas de consolidação com ciclos
    var stopBeforeCol = Math.min(scanLimit, 75);
    for (var mc = 10; mc < scanLimit; mc++) {
      var m3 = normalizeSheetKey_(row3[mc]);
      var m4 = normalizeSheetKey_(headerRow[mc]);
      if (
        m3.indexOf('NAO FACA NENHUMA ALTERACAO') !== -1 ||
        m4.indexOf('AREA PROTEGIDA') !== -1
      ) {
        stopBeforeCol = mc;
        break;
      }
    }

    var detected = [];
    for (var col = 4; col <= stopBeforeCol - 6; col++) {
      var h0 = normalizeSheetKey_(headerRow[col]);
      if (h0 !== 'DATA') continue;

      var segCol = -1;
      var duvCol = -1;
      var errCol = -1;
      var totCol = -1;
      var aprCol = -1;

      for (var k = 1; k <= 6 && col + k < stopBeforeCol; k++) {
        var hk = normalizeSheetKey_(headerRow[col + k]);
        if (!hk) continue;
        if (segCol === -1 && (hk.indexOf('SEGURO') !== -1 || (hk.indexOf('ACERTO') !== -1 && hk.indexOf('DUVIDA') === -1))) {
          segCol = col + k;
        } else if (duvCol === -1 && hk.indexOf('DUVIDA') !== -1) {
          duvCol = col + k;
        } else if (errCol === -1 && hk.indexOf('ERRO') !== -1) {
          errCol = col + k;
        } else if (totCol === -1 && hk.indexOf('TOTAL') !== -1) {
          totCol = col + k;
        } else if (aprCol === -1 && (hk.indexOf('APR') !== -1 || hk.indexOf('%') !== -1)) {
          aprCol = col + k;
        }
      }

      if (segCol !== -1 && duvCol !== -1 && errCol !== -1 && totCol !== -1 && aprCol !== -1) {
        detected.push({
          num: detected.length + 1,
          dateCol: col,
          segCol: segCol,
          duvCol: duvCol,
          errCol: errCol,
          totCol: totCol,
          aprCol: aprCol
        });
        col = aprCol;
      }
    }

    return detected.length > 0 ? detected : fallback;
  } catch (_) {
    return fallback;
  }
}

function buildCycleTotalFormula_(cycleDef, rowNum, sep) {
  var segL = colIndexToLetter_(cycleDef.segCol);
  var errL = colIndexToLetter_(cycleDef.errCol);
  // Retorna 0 numérico quando vazio (compatível com a planilha modelo e seguro para somas em BX:CF)
  return '=IFERROR(SUM(' + segL + rowNum + ':' + errL + rowNum + ')' + sep + '0)';
}

function buildCycleAprFormula_(cycleDef, rowNum, sep) {
  var segL = colIndexToLetter_(cycleDef.segCol);
  var duvL = colIndexToLetter_(cycleDef.duvCol);
  var totL = colIndexToLetter_(cycleDef.totCol);
  return (
    '=IFERROR(IF(' +
    totL +
    rowNum +
    '>0' +
    sep +
    '((' +
    segL +
    rowNum +
    '+' +
    duvL +
    rowNum +
    ')/' +
    totL +
    rowNum +
    ')*100' +
    sep +
    '"")' +
    sep +
    '"")'
  );
}

function ensureCycleFormulasForRows_(sheet, startRow, numRows, optCycleCols) {
  if (numRows <= 0) return { repairedCells: 0, clearedStrayCells: 0 };
  var ss = sheet.getParent ? sheet.getParent() : null;
  var sep = getFormulaArgSep_(ss);
  var cycles = optCycleCols || detectCycleColumns_(sheet);
  var closingInfo = detectClosingMatrixCols_(sheet, cycles);

  // Lê colunas B:D para aplicar fórmulas SOMENTE em linhas de dados (Bloco preenchido)
  var metaVals = sheet.getRange(startRow, 2, numRows, 3).getDisplayValues();
  var isDataFlags = [];
  for (var m = 0; m < numRows; m++) {
    isDataFlags.push(Boolean(sanitizeDisplayText_(metaVals[m][2])));
  }

  var repairedCells = 0;
  var clearedStrayCells = 0;

  for (var c = 0; c < cycles.length; c++) {
    var cd = cycles[c];
    if (cd.aprCol >= closingInfo.startCol) continue; // garantia estrita antes da faixa BX:CF

    var totCol1 = cd.totCol + 1;
    var aprCol1 = cd.aprCol + 1;
    var isAdjacent = aprCol1 === totCol1 + 1;

    if (isAdjacent) {
      var targetRange = sheet.getRange(startRow, totCol1, numRows, 2);
      var existingFormulas = targetRange.getFormulas();
      var existingDisplays = targetRange.getDisplayValues();
      var needsWrite = false;
      var nextFormulas = [];

      for (var i = 0; i < numRows; i++) {
        var rNum = startRow + i;
        var curTotF = existingFormulas[i][0] || '';
        var curAprF = existingFormulas[i][1] || '';
        var curTotD = existingDisplays[i][0] || '';
        var curAprD = existingDisplays[i][1] || '';

        if (!isDataFlags[i]) {
          // Em linhas separadoras/cabeçalhos, remove fórmulas quebradas ou soltas para evitar #ERROR!
          if (curTotF || isSheetErrorToken_(curTotD)) {
            curTotF = '';
            needsWrite = true;
            clearedStrayCells++;
          }
          if (curAprF || isSheetErrorToken_(curAprD)) {
            curAprF = '';
            needsWrite = true;
            clearedStrayCells++;
          }
          nextFormulas.push([curTotF, curAprF]);
          continue;
        }

        var expectedTot = buildCycleTotalFormula_(cd, rNum, sep);
        var expectedApr = buildCycleAprFormula_(cd, rNum, sep);

        var totBroken =
          !curTotF ||
          isSheetErrorToken_(curTotD) ||
          (sep === ';' && curTotF.indexOf(',') !== -1) ||
          curTotF.indexOf('COUNTA(') !== -1; // migra fórmula antiga que retornava "" para 0 seguro em BX:CA
        var aprBroken =
          !curAprF ||
          isSheetErrorToken_(curAprD) ||
          (sep === ';' && curAprF.indexOf(',') !== -1);

        if (totBroken) {
          curTotF = expectedTot;
          needsWrite = true;
          repairedCells++;
        }
        if (aprBroken) {
          curAprF = expectedApr;
          needsWrite = true;
          repairedCells++;
        }
        nextFormulas.push([curTotF, curAprF]);
      }

      if (needsWrite) {
        targetRange.setFormulas(nextFormulas);
      }
    } else {
      // Fallback caso Total e Apr.(%) não sejam colunas adjacentes
      var totR = sheet.getRange(startRow, totCol1, numRows, 1);
      var aprR = sheet.getRange(startRow, aprCol1, numRows, 1);
      var totF = totR.getFormulas();
      var totD = totR.getDisplayValues();
      var aprF = aprR.getFormulas();
      var aprD = aprR.getDisplayValues();
      var writeTot = false;
      var writeApr = false;
      for (var j = 0; j < numRows; j++) {
        var rn = startRow + j;
        if (!isDataFlags[j]) {
          if (totF[j][0] || isSheetErrorToken_(totD[j][0])) {
            totF[j][0] = '';
            writeTot = true;
            clearedStrayCells++;
          }
          if (aprF[j][0] || isSheetErrorToken_(aprD[j][0])) {
            aprF[j][0] = '';
            writeApr = true;
            clearedStrayCells++;
          }
        } else {
          if (
            !totF[j][0] ||
            isSheetErrorToken_(totD[j][0]) ||
            (sep === ';' && totF[j][0].indexOf(',') !== -1) ||
            totF[j][0].indexOf('COUNTA(') !== -1
          ) {
            totF[j][0] = buildCycleTotalFormula_(cd, rn, sep);
            writeTot = true;
            repairedCells++;
          }
          if (!aprF[j][0] || isSheetErrorToken_(aprD[j][0]) || (sep === ';' && aprF[j][0].indexOf(',') !== -1)) {
            aprF[j][0] = buildCycleAprFormula_(cd, rn, sep);
            writeApr = true;
            repairedCells++;
          }
        }
      }
      if (writeTot) totR.setFormulas(totF);
      if (writeApr) aprR.setFormulas(aprF);
    }

    // Limpa eventuais fórmulas soltas/quebradas na coluna Data em lote (evita timeout em planilhas grandes)
    var dateRange = sheet.getRange(startRow, cd.dateCol + 1, numRows, 1);
    var dateForms = dateRange.getFormulas();
    var dateDisps = dateRange.getDisplayValues();
    var dateColL = colIndexToLetter_(cd.dateCol);
    var strayDateA1s = [];
    for (var dIdx = 0; dIdx < numRows; dIdx++) {
      if (
        (!isDataFlags[dIdx] && dateForms[dIdx][0]) ||
        isSheetErrorToken_(dateDisps[dIdx][0])
      ) {
        strayDateA1s.push(dateColL + (startRow + dIdx));
        clearedStrayCells++;
      }
    }
    if (strayDateA1s.length > 0) {
      sheet.getRangeList(strayDateA1s).clearContent();
    }
  }

  return { repairedCells: repairedCells, clearedStrayCells: clearedStrayCells };
}

/**
 * Monta as 4 fórmulas de encerramento por linha (BX:CA) somando todos os ciclos detectados
 * usando SUM(c1;c2;...) protegido com IFERROR(..., 0) para evitar #VALUE! / #ERROR!.
 */
function buildRowClosingFormulas_(cycleCols, rowNum, sep) {
  if (!cycleCols || cycleCols.length === 0) return ['', '', '', ''];
  var segRefs = [];
  var duvRefs = [];
  var errRefs = [];
  var totRefs = [];
  for (var i = 0; i < cycleCols.length; i++) {
    var cd = cycleCols[i];
    segRefs.push(colIndexToLetter_(cd.segCol) + rowNum);
    duvRefs.push(colIndexToLetter_(cd.duvCol) + rowNum);
    errRefs.push(colIndexToLetter_(cd.errCol) + rowNum);
    totRefs.push(colIndexToLetter_(cd.totCol) + rowNum);
  }
  return [
    '=IFERROR(SUM(' + segRefs.join(sep) + ')' + sep + '0)',
    '=IFERROR(SUM(' + duvRefs.join(sep) + ')' + sep + '0)',
    '=IFERROR(SUM(' + errRefs.join(sep) + ')' + sep + '0)',
    '=IFERROR(SUM(' + totRefs.join(sep) + ')' + sep + '0)'
  ];
}

/**
 * Atualiza rapidamente apenas BX:CA para um intervalo específico de linhas (ex.: lançamento de ciclo),
 * preservando cabeçalhos (1..4), formatação, validações e proteções da faixa BX:CF.
 */
function ensureRowClosingFormulasForRange_(sheet, startRow, numRows, optCycleCols) {
  if (!sheet || numRows <= 0 || startRow < 5) return { synced: false, updatedRows: 0 };
  var cycles = optCycleCols || detectCycleColumns_(sheet);
  var closingInfo = detectClosingMatrixCols_(sheet, cycles);
  var maxCols = sheet.getMaxColumns ? sheet.getMaxColumns() : sheet.getLastColumn();
  if (maxCols < closingInfo.rowTotCol + 1) return { synced: false, updatedRows: 0 };

  var ss = sheet.getParent ? sheet.getParent() : null;
  var sep = getFormulaArgSep_(ss);
  var metaVals = sheet.getRange(startRow, 2, numRows, 3).getDisplayValues();

  try {
    var bxRange = sheet.getRange(startRow, closingInfo.rowSegCol + 1, numRows, 4);
    var curForms = bxRange.getFormulas();
    var curDisps = bxRange.getDisplayValues();
    var nextVals = [];
    var changed = false;
    var updatedRows = 0;

    for (var i = 0; i < numRows; i++) {
      var rNum = startRow + i;
      var isData = Boolean(sanitizeDisplayText_(metaVals[i][2]));
      if (!isData) {
        var hasAny = curForms[i][0] || curForms[i][1] || curForms[i][2] || curForms[i][3] ||
          isSheetErrorToken_(curDisps[i][0]) || isSheetErrorToken_(curDisps[i][1]) ||
          isSheetErrorToken_(curDisps[i][2]) || isSheetErrorToken_(curDisps[i][3]);
        if (hasAny) {
          changed = true;
          updatedRows++;
        }
        nextVals.push(['', '', '', '']);
      } else {
        var expected = buildRowClosingFormulas_(cycles, rNum, sep);
        var rowBroken = false;
        for (var k = 0; k < 4; k++) {
          var cf = curForms[i][k] || '';
          var cd = curDisps[i][k] || '';
          if (
            !cf ||
            isSheetErrorToken_(cd) ||
            cf.indexOf('+') !== -1 || // substitui legado =SUM(G6+N6+...) vulnerável a #VALUE!
            (sep === ';' && cf.indexOf(',') !== -1)
          ) {
            rowBroken = true;
            break;
          }
        }
        if (rowBroken) {
          nextVals.push(expected);
          changed = true;
          updatedRows++;
        } else {
          nextVals.push([curForms[i][0], curForms[i][1], curForms[i][2], curForms[i][3]]);
        }
      }
    }

    if (changed) {
      bxRange.setValues(nextVals);
    }
    return { synced: true, updatedRows: updatedRows };
  } catch (err) {
    return { synced: false, updatedRows: 0, warning: err && err.message ? err.message : String(err) };
  }
}

function buildClosingSubjectRollupFormula_(spans, srcColLetter, blockLetter, enxuto, sep) {
  if (!spans || spans.length === 0) return '=IFERROR(0' + sep + '0)';
  if (enxuto) {
    var args = [];
    for (var s = 0; s < spans.length; s++) {
      args.push(srcColLetter + spans[s].startRow + ':' + srcColLetter + spans[s].endRow);
    }
    return '=IFERROR(SUM(' + args.join(sep) + ')' + sep + '0)';
  }
  var terms = [];
  for (var s2 = 0; s2 < spans.length; s2++) {
    var sp = spans[s2];
    terms.push(
      'SUMIF($D$' +
        sp.startRow +
        ':$D$' +
        sp.endRow +
        sep +
        '"*' +
        blockLetter +
        '"' +
        sep +
        srcColLetter +
        sp.startRow +
        ':' +
        srcColLetter +
        sp.endRow +
        ')'
    );
  }
  return '=IFERROR(' + terms.join('+') + sep + '0)';
}

/**
 * Sincroniza integralmente a faixa final BX5:CF{lastRow} de "Registro de Questões":
 *  - BX:CA: totais relativos por linha somando todos os ciclos detectados (IFERROR + SUM)
 *  - CB:CF: consolidado por matéria e bloco (A/B/C ou ÚNICO no modo enxuto) alinhado aos intervalos ativos
 * Preserva 100% de cabeçalhos (linhas 1..4), formatação, larguras, validações e proteções da faixa BX:CF.
 */
function ensureClosingMatrixFormulas_(sheet, optScan, optCycleCols, optStructureMode) {
  if (!sheet) return { synced: false, dataRows: 0, subjects: 0 };
  var lastRow = sheet.getLastRow();
  if (lastRow < 5) return { synced: true, dataRows: 0, subjects: 0 };

  var ss = sheet.getParent ? sheet.getParent() : null;
  var sep = getFormulaArgSep_(ss);
  var cycles = optCycleCols || detectCycleColumns_(sheet);
  var closingInfo = detectClosingMatrixCols_(sheet, cycles);
  var maxCols = sheet.getMaxColumns ? sheet.getMaxColumns() : sheet.getLastColumn();
  if (maxCols < closingInfo.rowTotCol + 1) {
    return { synced: false, dataRows: 0, subjects: 0, reason: 'Planilha sem faixa BX:CF.' };
  }

  var scan = optScan || scanRegistroRows_(sheet);
  var structureMode = inferStructureModeForSheet_(ss, scan, optStructureMode);
  var isEnxuto = structureMode === 'enxuto';
  var numRows = lastRow - 4;

  var dataRowFlags = [];
  for (var i = 0; i < numRows; i++) dataRowFlags.push(false);
  for (var m = 0; m < scan.rowsMeta.length; m++) {
    var rm = scan.rowsMeta[m];
    var idx = rm.rowNumber - 5;
    if (idx >= 0 && idx < numRows && rm.isDataRow) {
      dataRowFlags[idx] = true;
    }
  }

  var bxMatrix = [];
  var dataRowsCount = 0;
  for (var r = 0; r < numRows; r++) {
    var rowNum = r + 5;
    if (dataRowFlags[r]) {
      bxMatrix.push(buildRowClosingFormulas_(cycles, rowNum, sep));
      dataRowsCount++;
    } else {
      bxMatrix.push(['', '', '', '']);
    }
  }

  var subjects = extractSubjectsSpansFromScan_(scan);
  var hasRollupCols = maxCols >= closingInfo.subjTotCol + 1;
  var cbMatrix = [];
  if (hasRollupCols) {
    for (var z = 0; z < numRows; z++) {
      cbMatrix.push(['', '', '', '', '']);
    }
    var segL = colIndexToLetter_(closingInfo.rowSegCol);
    var duvL = colIndexToLetter_(closingInfo.rowDuvCol);
    var errL = colIndexToLetter_(closingInfo.rowErrCol);
    var totL = colIndexToLetter_(closingInfo.rowTotCol);

    for (var si = 0; si < subjects.length; si++) {
      var subj = subjects[si];
      if (!subj.spans || subj.spans.length === 0) continue;
      var anchorRow = subj.spans[0].startRow;
      var nextAnchorRow =
        si + 1 < subjects.length && subjects[si + 1].spans && subjects[si + 1].spans.length > 0
          ? subjects[si + 1].spans[0].startRow
          : lastRow + 4;

      // Sigla na linha acima da primeira linha de dados da matéria (igual ao modelo: CC5 = "DCO")
      var labelIdx = anchorRow - 6;
      if (labelIdx >= 0 && labelIdx < numRows && !cbMatrix[labelIdx][0] && !cbMatrix[labelIdx][1]) {
        cbMatrix[labelIdx][1] = subj.sigla;
      }

      var blockDefs = isEnxuto
        ? [{ label: 'ÚNICO', letter: 'A', enxuto: true }]
        : [
            { label: 'A', letter: 'A', enxuto: false },
            { label: 'B', letter: 'B', enxuto: false },
            { label: 'C', letter: 'C', enxuto: false }
          ];

      for (var bi = 0; bi < blockDefs.length; bi++) {
        var targetRow = anchorRow + bi;
        if (targetRow >= nextAnchorRow) break; // evita sobreposição com a próxima matéria
        var tIdx = targetRow - 5;
        if (tIdx < 0 || tIdx >= numRows) continue;
        var bd = blockDefs[bi];
        cbMatrix[tIdx] = [
          bd.label,
          buildClosingSubjectRollupFormula_(subj.spans, segL, bd.letter, bd.enxuto, sep),
          buildClosingSubjectRollupFormula_(subj.spans, duvL, bd.letter, bd.enxuto, sep),
          buildClosingSubjectRollupFormula_(subj.spans, errL, bd.letter, bd.enxuto, sep),
          buildClosingSubjectRollupFormula_(subj.spans, totL, bd.letter, bd.enxuto, sep)
        ];
      }
    }
  }

  try {
    sheet.getRange(5, closingInfo.rowSegCol + 1, numRows, 4).setValues(bxMatrix);
    if (hasRollupCols) {
      sheet.getRange(5, closingInfo.subjBlockCol + 1, numRows, 5).setValues(cbMatrix);
    }
    return {
      synced: true,
      structureMode: structureMode,
      dataRows: dataRowsCount,
      subjects: subjects.length,
      rangeA1:
        colIndexToLetter_(closingInfo.startCol) +
        '5:' +
        colIndexToLetter_(hasRollupCols ? closingInfo.subjTotCol : closingInfo.rowTotCol) +
        lastRow
    };
  } catch (err) {
    return {
      synced: false,
      dataRows: dataRowsCount,
      subjects: subjects.length,
      warning: err && err.message ? err.message : String(err)
    };
  }
}

/**
 * Remove cabeçalhos órfãos de matéria sem tópicos e repara fórmulas quebradas em todos os ciclos
 * bem como na faixa final de encerramento BX:CF (preservando histórico, estilos e proteções).
 */
function cleanRegistroBrokenAndOrphanRows_(sheet, optStructureMode) {
  var lastRow = sheet.getLastRow();
  if (lastRow < 5) {
    return { orphanHeadersCleared: 0, repairedCells: 0, clearedStrayCells: 0, closingMatrix: { synced: true, dataRows: 0 } };
  }

  var scan = scanRegistroRows_(sheet);
  var orphanHeadersCleared = 0;

  // Identifica cabeçalhos de matéria sem nenhuma linha de dados abaixo antes da próxima matéria
  for (var i = 0; i < scan.rowsMeta.length; i++) {
    var rm = scan.rowsMeta[i];
    if (!rm.isSubjectHeaderOnly) continue;
    var hasChildData = false;
    for (var j = i + 1; j < scan.rowsMeta.length; j++) {
      var next = scan.rowsMeta[j];
      if (next.matCell) break;
      if (next.isDataRow) {
        hasChildData = true;
        break;
      }
    }
    if (!hasChildData) {
      sheet.getRange(rm.rowNumber, 2, 1, 3).clearContent();
      orphanHeadersCleared++;
    }
  }

  // Repara fórmulas quebradas em todos os ciclos detectados e ressincroniza a faixa final BX:CF
  var cycleCols = detectCycleColumns_(sheet);
  var fixRes = ensureCycleFormulasForRows_(sheet, 5, lastRow - 4, cycleCols);
  var closingRes = ensureClosingMatrixFormulas_(sheet, null, cycleCols, optStructureMode);

  return {
    orphanHeadersCleared: orphanHeadersCleared,
    repairedCells: fixRes.repairedCells,
    clearedStrayCells: fixRes.clearedStrayCells,
    closingMatrix: closingRes
  };
}

function addSyllabusItemsLocked_(ss, items, sheetName, fallbackBlocksMode) {
  var sheet = ss.getSheetByName(sheetName || DEFAULT_SHEET_NAME);
  if (!sheet) {
    return { ok: false, error: 'Aba não encontrada: ' + (sheetName || DEFAULT_SHEET_NAME) };
  }

  var list = Array.isArray(items) ? items : [];
  if (list.length === 0) {
    return { ok: false, error: 'Nenhum item de edital informado.' };
  }

  var scan = scanRegistroRows_(sheet);
  var seenTopicKeys = Object.assign({}, scan.existingTopicKeys);
  var seenTopicCoreKeys = Object.assign({}, scan.existingTopicCoreKeys);

  var rowsToWrite = []; // cada entrada: [colB, colC, colD]
  var addedList = [];
  var addedTopics = 0;
  var skippedDuplicates = 0;
  var runningSubjectKey = scan.lastSubjectKey;

  for (var i = 0; i < list.length; i++) {
    var it = list[i] || {};
    var materia = String(it.materia || '').trim().slice(0, 140);
    var sigla = String(it.sigla || '').trim().toUpperCase().slice(0, 8);
    var topico = String(it.topico || it.filtro || '').trim().slice(0, 260);
    if (!materia || !topico) continue;

    var subjKey = normalizeSubjectKey_(materia);
    var topicKey = normalizeTopicKey_(topico);
    var topicCore = stripFiltroPrefix_(topicKey) || topicKey;
    var fullKey = subjKey + '::' + topicKey;
    var coreKey = subjKey + '::' + topicCore;

    if (seenTopicKeys[fullKey] || seenTopicCoreKeys[coreKey]) {
      skippedDuplicates++;
      continue;
    }

    seenTopicKeys[fullKey] = true;
    seenTopicCoreKeys[coreKey] = true;

    var blocks = normalizeBlocksList_(it.blocos, fallbackBlocksMode);

    // Se mudou de matéria em relação à última linha preenchida, escreve cabeçalho da matéria em B
    if (subjKey !== runningSubjectKey) {
      if (scan.lastContentRow >= 5 || rowsToWrite.length > 0) {
        rowsToWrite.push(['', '', '']);
      }
      rowsToWrite.push([formatSubjectCell_(materia, sigla), '', '']);
      runningSubjectKey = subjKey;
    } else if (rowsToWrite.length > 0) {
      rowsToWrite.push(['', '', '']);
    }

    for (var b = 0; b < blocks.length; b++) {
      rowsToWrite.push(['', b === 0 ? topico : '', formatBlocoLabel_(blocks[b])]);
    }

    addedTopics++;
    addedList.push({
      materia: materia,
      sigla: sigla,
      topico: topico,
      blocos: blocks
    });
  }

  if (rowsToWrite.length === 0) {
    return {
      ok: true,
      addedTopics: 0,
      addedRows: 0,
      skippedDuplicates: skippedDuplicates,
      addedList: [],
      message: skippedDuplicates > 0
        ? 'Todos os tópicos informados já existem na planilha (' + skippedDuplicates + ' duplicado(s) ignorado(s)).'
        : 'Nenhum item novo para adicionar.'
    };
  }

  var startRow = scan.lastContentRow + 1;
  if (scan.lastContentRow >= 5 && rowsToWrite[0][0] === '' && rowsToWrite[0][1] !== '') {
    // Espaçador antes do primeiro tópico caso continue na mesma matéria
    rowsToWrite.unshift(['', '', '']);
  }

  var endRow = startRow + rowsToWrite.length - 1;
  var maxRows = sheet.getMaxRows();
  if (endRow > maxRows) {
    sheet.insertRowsAfter(maxRows, endRow - maxRows);
  }

  // Grava nas colunas B:D (cols 2..4); preserva lançamentos existentes nos ciclos e estilos/proteções de BX:CF
  sheet.getRange(startRow, 2, rowsToWrite.length, 3).setValues(rowsToWrite);

  // Garante fórmulas de Total e Apr. (%) em todos os ciclos detectados e totais de linha em BX:CA
  var cycleCols = detectCycleColumns_(sheet);
  ensureCycleFormulasForRows_(sheet, startRow, rowsToWrite.length, cycleCols);
  ensureRowClosingFormulasForRange_(sheet, startRow, rowsToWrite.length, cycleCols);
  SpreadsheetApp.flush();

  return {
    ok: true,
    addedTopics: addedTopics,
    addedRows: rowsToWrite.length,
    skippedDuplicates: skippedDuplicates,
    addedList: addedList,
    startRow: startRow,
    message:
      addedTopics +
      ' tópico(s) adicionado(s) com sucesso' +
      (skippedDuplicates > 0 ? ' (' + skippedDuplicates + ' duplicado(s) ignorado(s)).' : '.')
  };
}

function addSyllabusItems_(ss, payload) {
  payload = payload || {};
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var sheetName = payload.sheetName || DEFAULT_SHEET_NAME;
    var modeHint = payload.structureMode || payload.blocksMode || '';
    var rawItems = Array.isArray(payload.items) ? payload.items : [];
    var cleanedItems = [];
    var derivedMeta = [];

    for (var i = 0; i < rawItems.length; i++) {
      var raw = rawItems[i] || {};
      var matEx = extractPriorityAndOriginMarkers_(raw.materia || '');
      var topEx = extractPriorityAndOriginMarkers_(raw.topico || raw.filtro || '');
      var effPrio = raw.priority || topEx.priority || matEx.priority || '';
      var effOrigin = raw.origin || raw.origemEdital || topEx.origin || matEx.origin || '';
      var cleanMat = matEx.cleanText || String(raw.materia || '').trim();
      var cleanTop = topEx.cleanText || String(raw.topico || raw.filtro || '').trim();

      cleanedItems.push({
        materia: cleanMat,
        sigla: raw.sigla || '',
        topico: cleanTop,
        blocos: raw.blocos
      });

      if ((effPrio || effOrigin) && cleanMat && cleanTop) {
        derivedMeta.push({
          type: 'topic',
          sigla: raw.sigla || extractSubjectSigla_(cleanMat),
          materia: cleanMat,
          topico: cleanTop,
          priority: effPrio || undefined,
          origin: effOrigin || ''
        });
      }
    }

    var res = addSyllabusItemsLocked_(
      ss,
      cleanedItems,
      sheetName,
      payload.blocksMode || payload.structureMode
    );
    var extraMeta = Array.isArray(payload.metaEntries)
      ? payload.metaEntries
      : Array.isArray(payload.priorityMeta)
        ? payload.priorityMeta
        : [];
    var allMeta = derivedMeta.concat(extraMeta);
    if (allMeta.length > 0) {
      res.priorityMetaSync = upsertSyllabusMetaLocked_(ss, allMeta);
    }

    if (res && res.ok && res.addedTopics > 0) {
      var regSheet = ss.getSheetByName(sheetName);
      if (regSheet) {
        res.closingSync = ensureClosingMatrixFormulas_(regSheet, null, null, modeHint);
      }
      res.controleSync = syncControlePorBloco_(ss, {
        structureMode: modeHint,
        profileId: payload.profileId || '',
        sheetName: sheetName
      });
    }
    SpreadsheetApp.flush();
    return res;
  } finally {
    lock.releaseLock();
  }
}

function findMatchingSubjectRows_(rowsMeta, matKey, sigla) {
  var exact = [];
  for (var i = 0; i < rowsMeta.length; i++) {
    if (rowsMeta[i].subjectKey === matKey) exact.push(rowsMeta[i]);
  }
  if (exact.length > 0 || !sigla) return exact;
  var cleanSigla = String(sigla || '').trim().toUpperCase();
  if (!cleanSigla) return exact;
  var bySigla = [];
  for (var j = 0; j < rowsMeta.length; j++) {
    if (rowsMeta[j].subjectSigla && rowsMeta[j].subjectSigla === cleanSigla) {
      bySigla.push(rowsMeta[j]);
    }
  }
  return bySigla;
}

function renameSyllabusItem_(ss, payload) {
  payload = payload || {};
  var targetType = String(payload.targetType || '').trim().toLowerCase();
  var sheetName = payload.sheetName || DEFAULT_SHEET_NAME;

  if (targetType !== 'materia' && targetType !== 'topico') {
    return { ok: false, error: 'targetType deve ser "materia" ou "topico".' };
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var sheet = ss.getSheetByName(sheetName);
    if (!sheet) return { ok: false, error: 'Aba não encontrada: ' + sheetName };

    var scan = scanRegistroRows_(sheet);
    var updatedRows = 0;

    if (targetType === 'materia') {
      var oldMat = String(payload.oldMateria || payload.materia || '').trim();
      var oldSigla = String(payload.oldSigla || payload.sigla || extractSubjectSigla_(oldMat)).trim().toUpperCase();
      var newMat = String(payload.newMateria || '').trim().slice(0, 140);
      var newSigla = String(payload.newSigla || '').trim().toUpperCase().slice(0, 8);
      if (!oldMat || !newMat) {
        return { ok: false, error: 'Informe oldMateria e newMateria para renomear a matéria.' };
      }
      var oldKey = normalizeSubjectKey_(oldMat);
      var formattedMat = formatSubjectCell_(newMat, newSigla);
      var matRows = findMatchingSubjectRows_(scan.rowsMeta, oldKey, oldSigla);

      for (var i = 0; i < matRows.length; i++) {
        var rm = matRows[i];
        if (rm.matCell) {
          sheet.getRange(rm.rowNumber, 2).setValue(formattedMat);
          updatedRows++;
        }
      }
    } else {
      var matRef = String(payload.materia || payload.oldMateria || '').trim();
      var matSigla = String(payload.sigla || extractSubjectSigla_(matRef)).trim().toUpperCase();
      var oldTop = String(payload.oldTopico || payload.topico || '').trim();
      var newTop = String(payload.newTopico || '').trim().slice(0, 260);
      if (!matRef || !oldTop || !newTop) {
        return { ok: false, error: 'Informe materia, oldTopico e newTopico para renomear o tópico.' };
      }
      var matKey = normalizeSubjectKey_(matRef);
      var oldTopKey = normalizeTopicKey_(oldTop);
      var oldTopCore = stripFiltroPrefix_(oldTopKey);
      var subjRows = findMatchingSubjectRows_(scan.rowsMeta, matKey, matSigla);

      var matchedTopicRows = [];
      for (var j = 0; j < subjRows.length; j++) {
        var rt = subjRows[j];
        if (rt.fltCell && normalizeTopicKey_(rt.fltCell) === oldTopKey) {
          matchedTopicRows.push(rt);
        }
      }
      if (matchedTopicRows.length === 0 && oldTopCore) {
        for (var j2 = 0; j2 < subjRows.length; j2++) {
          var rt2 = subjRows[j2];
          if (rt2.fltCell && stripFiltroPrefix_(normalizeTopicKey_(rt2.fltCell)) === oldTopCore) {
            matchedTopicRows.push(rt2);
          }
        }
      }
      for (var j3 = 0; j3 < matchedTopicRows.length; j3++) {
        sheet.getRange(matchedTopicRows[j3].rowNumber, 3).setValue(newTop);
        updatedRows++;
      }
    }

    if (updatedRows === 0) {
      return {
        ok: false,
        code: 'NOT_FOUND',
        error: 'Nenhum item correspondente encontrado em "' + sheetName + '".'
      };
    }

    var closingSync = ensureClosingMatrixFormulas_(sheet, null, null, payload.structureMode || '');
    var controleSync = syncControlePorBloco_(ss, {
      structureMode: payload.structureMode || '',
      profileId: payload.profileId || '',
      sheetName: sheetName
    });

    SpreadsheetApp.flush();
    return {
      ok: true,
      targetType: targetType,
      updatedRows: updatedRows,
      closingSync: closingSync,
      controleSync: controleSync,
      message: 'Renomeado com sucesso (' + updatedRows + ' linha(s) atualizada(s)).'
    };
  } finally {
    lock.releaseLock();
  }
}

function clearCycleInputsForRow_(sheet, rowNumber, clearFormulasToo, optCycleCols) {
  var cycles = optCycleCols || detectCycleColumns_(sheet);
  var closingInfo = detectClosingMatrixCols_(sheet, cycles);
  var maxCycleIdx = Math.max(5, closingInfo.startCol - 1);
  var ranges = [];
  for (var c = 0; c < cycles.length; c++) {
    var cd = cycles[c];
    var endCol = clearFormulasToo ? cd.aprCol : cd.errCol;
    if (endCol > maxCycleIdx) endCol = maxCycleIdx;
    ranges.push(colIndexToLetter_(cd.dateCol) + rowNumber + ':' + colIndexToLetter_(endCol) + rowNumber);
  }
  if (ranges.length > 0) {
    sheet.getRangeList(ranges).clearContent();
  }
}

function deleteSyllabusItem_(ss, payload) {
  payload = payload || {};
  var targetType = String(payload.targetType || '').trim().toLowerCase();
  var materia = String(payload.materia || '').trim();
  var sigla = String(payload.sigla || extractSubjectSigla_(materia)).trim().toUpperCase();
  var topico = String(payload.topico || '').trim();
  var force = Boolean(payload.force);
  var onlyEmpty = Boolean(payload.onlyEmpty);
  var sheetName = payload.sheetName || DEFAULT_SHEET_NAME;

  if (targetType !== 'materia' && targetType !== 'topico') {
    return { ok: false, error: 'targetType deve ser "materia" ou "topico".' };
  }
  if (!materia || (targetType === 'topico' && !topico)) {
    return { ok: false, error: 'Informe a matéria' + (targetType === 'topico' ? ' e o tópico' : '') + ' a remover.' };
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var sheet = ss.getSheetByName(sheetName);
    if (!sheet) return { ok: false, error: 'Aba não encontrada: ' + sheetName };

    var scan = scanRegistroRows_(sheet);
    var matKey = normalizeSubjectKey_(materia);
    var topKey = targetType === 'topico' ? normalizeTopicKey_(topico) : '';
    var topCore = targetType === 'topico' ? stripFiltroPrefix_(topKey) : '';
    var subjRows = findMatchingSubjectRows_(scan.rowsMeta, matKey, sigla);

    var matching = [];
    if (targetType === 'materia') {
      for (var i = 0; i < subjRows.length; i++) {
        var r = subjRows[i];
        if (r.isSubjectHeaderOnly || r.isDataRow) matching.push(r);
      }
    } else {
      for (var i2 = 0; i2 < subjRows.length; i2++) {
        var r2 = subjRows[i2];
        if (r2.isDataRow && r2.topicKey === topKey) matching.push(r2);
      }
      if (matching.length === 0 && topCore) {
        for (var i3 = 0; i3 < subjRows.length; i3++) {
          var r3 = subjRows[i3];
          if (r3.isDataRow && r3.topicCore === topCore) matching.push(r3);
        }
      }
    }

    if (matching.length === 0) {
      return {
        ok: false,
        code: 'NOT_FOUND',
        error: 'Item não encontrado em "' + sheetName + '".'
      };
    }

    var withHistory = matching.filter(function (m) { return m.hasHistory; });
    if (withHistory.length > 0 && !force && !onlyEmpty) {
      return {
        ok: false,
        code: 'HAS_HISTORY',
        hasHistory: true,
        rowsWithHistory: withHistory.length,
        totalRows: matching.length,
        error:
          'Este item possui ' +
          withHistory.length +
          ' bloco(s) com questões já lançadas. Confirme para excluir também o histórico ou remova apenas os blocos sem lançamentos.'
      };
    }

    var toRemoveSet = {};
    var keptRows = [];
    for (var k = 0; k < matching.length; k++) {
      var item = matching[k];
      if (onlyEmpty && item.hasHistory) {
        keptRows.push(item);
      } else if (onlyEmpty && item.isSubjectHeaderOnly && withHistory.length > 0) {
        keptRows.push(item);
      } else {
        toRemoveSet[item.rowNumber] = item;
      }
    }

    // Garante que nenhuma linha restante perca seu rótulo de Matéria (col B) ou Tópico (col C)
    if (targetType === 'topico') {
      // Se vamos remover uma linha que tinha matCell em B, transfere matCell para próxima linha restante da mesma matéria
      var removedMatHeader = null;
      for (var mIdx = 0; mIdx < matching.length; mIdx++) {
        if (toRemoveSet[matching[mIdx].rowNumber] && matching[mIdx].matCell) {
          removedMatHeader = matching[mIdx].matCell;
          break;
        }
      }
      var remainingSubjData = [];
      for (var sIdx = 0; sIdx < subjRows.length; sIdx++) {
        var cand = subjRows[sIdx];
        if (!toRemoveSet[cand.rowNumber] && cand.isDataRow) {
          remainingSubjData.push(cand);
        }
      }
      if (removedMatHeader && remainingSubjData.length > 0) {
        if (!remainingSubjData[0].matCell) {
          sheet.getRange(remainingSubjData[0].rowNumber, 2).setValue(removedMatHeader);
        }
      }
      // Se nenhum tópico da matéria restará, limpa também eventuais cabeçalhos órfãos dessa matéria
      if (remainingSubjData.length === 0) {
        for (var hIdx = 0; hIdx < subjRows.length; hIdx++) {
          if (subjRows[hIdx].isSubjectHeaderOnly) {
            toRemoveSet[subjRows[hIdx].rowNumber] = subjRows[hIdx];
          }
        }
      }
      // Se onlyEmpty manteve blocos do tópico mas removeu a primeira linha (que tinha fltCell), preserva fltCell na primeira linha mantida
      if (keptRows.length > 0 && !keptRows[0].fltCell) {
        sheet.getRange(keptRows[0].rowNumber, 3).setValue(keptRows[0].topicRaw);
      }
    } else if (onlyEmpty && keptRows.length > 0) {
      // Preserva rótulos de tópico nos blocos mantidos com histórico
      var seenKeptTopics = {};
      for (var kr = 0; kr < keptRows.length; kr++) {
        var kept = keptRows[kr];
        if (kept.isDataRow && !seenKeptTopics[kept.topicKey]) {
          seenKeptTopics[kept.topicKey] = true;
          if (!kept.fltCell) sheet.getRange(kept.rowNumber, 3).setValue(kept.topicRaw);
        }
      }
    }

    // Limpa SOMENTE B:D e entradas/fórmulas dos ciclos — NUNCA chama deleteRow(), preserva estilos e proteções de BX:CF
    var cycleCols = detectCycleColumns_(sheet);
    var removedCount = 0;
    var clearedHistory = 0;
    var rowNums = Object.keys(toRemoveSet);
    for (var d = 0; d < rowNums.length; d++) {
      var rObj = toRemoveSet[rowNums[d]];
      sheet.getRange(rObj.rowNumber, 2, 1, 3).clearContent();
      if (force && rObj.hasHistory) {
        clearCycleInputsForRow_(sheet, rObj.rowNumber, true, cycleCols);
        clearedHistory++;
      } else if (!rObj.hasHistory) {
        clearCycleInputsForRow_(sheet, rObj.rowNumber, true, cycleCols);
      }
      removedCount++;
    }

    var closingSync = ensureClosingMatrixFormulas_(sheet, null, cycleCols, payload.structureMode || '');
    var controleSync = syncControlePorBloco_(ss, {
      structureMode: payload.structureMode || '',
      profileId: payload.profileId || '',
      sheetName: sheetName
    });

    SpreadsheetApp.flush();
    return {
      ok: true,
      targetType: targetType,
      removedRows: removedCount,
      keptWithHistory: keptRows.filter(function (x) { return x.isDataRow; }).length,
      clearedHistory: clearedHistory,
      closingSync: closingSync,
      controleSync: controleSync,
      message:
        removedCount > 0
          ? removedCount + ' linha(s) removida(s) da estrutura' +
            (keptRows.length > 0 ? ' (blocos com histórico preservados).' : '.')
          : 'Nenhuma linha sem histórico encontrada para remover.'
    };
  } finally {
    lock.releaseLock();
  }
}

function parseSyllabusText_(text) {
  var lines = String(text || '')
    .replace(/\r/g, '\n')
    .split('\n');

  var items = [];
  var metaEntries = [];
  var currentMateria = '';
  var currentSigla = '';
  var currentSubjPriority = '';
  var currentSubjOrigin = '';
  var subjectsSeen = {};

  for (var i = 0; i < lines.length; i++) {
    var line = String(lines[i] || '').trim();
    if (!line) continue;

    if (line.charAt(0) === '#') {
      var rawHead = line.replace(/^#+\s*/, '').trim();
      var headEx = extractPriorityAndOriginMarkers_(rawHead);
      var cleanHead = headEx.cleanText || rawHead;
      var m = cleanHead.match(/^(.+?)\s*\[([A-Za-z0-9/]{1,8})\]\s*$/);
      currentMateria = (m ? m[1] : cleanHead).trim();
      currentSigla = m ? m[2].toUpperCase() : '';
      currentSubjPriority = headEx.priority || '';
      currentSubjOrigin = headEx.origin || '';
      if (currentMateria) {
        subjectsSeen[normalizeSubjectKey_(currentMateria)] = true;
        if (currentSubjPriority || currentSubjOrigin) {
          metaEntries.push({
            type: 'subject',
            sigla: currentSigla,
            materia: currentMateria,
            priority: currentSubjPriority || undefined,
            origin: currentSubjOrigin || ''
          });
        }
      }
      continue;
    }

    var rawTopico = line.replace(/^[-•*]\s*/, '').trim();
    if (!rawTopico) continue;
    var topEx = extractPriorityAndOriginMarkers_(rawTopico);
    var topico = topEx.cleanText || rawTopico;
    if (!topico) continue;
    if (!currentMateria) {
      currentMateria = 'Conteúdo Geral';
      currentSigla = 'GER';
      currentSubjPriority = '';
      currentSubjOrigin = '';
      subjectsSeen[normalizeSubjectKey_(currentMateria)] = true;
    }
    var effPrio = topEx.priority || currentSubjPriority || '';
    var effOrigin = topEx.origin || currentSubjOrigin || '';
    items.push({
      materia: currentMateria,
      sigla: currentSigla,
      topico: topico,
      priority: effPrio || undefined,
      origin: effOrigin || ''
    });
    if (effPrio || effOrigin) {
      metaEntries.push({
        type: 'topic',
        sigla: currentSigla,
        materia: currentMateria,
        topico: topico,
        priority: effPrio || undefined,
        origin: effOrigin || ''
      });
    }
  }

  return {
    subjectsCount: Object.keys(subjectsSeen).length,
    items: items,
    metaEntries: metaEntries
  };
}

function syncSyllabus_(ss, payload) {
  payload = payload || {};
  var rawText = String(payload.syllabusText || payload.text || '').trim();
  if (!rawText) {
    return { ok: false, error: 'Informe o texto do edital (# Matéria [SIGLA] e - Tópico).' };
  }

  var parsed = parseSyllabusText_(rawText);
  if (parsed.items.length === 0) {
    return { ok: false, error: 'Nenhum tópico encontrado. Use "# Matéria [SIGLA]" e linhas "- Tópico".' };
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var sheetName = payload.sheetName || DEFAULT_SHEET_NAME;
    var modeHint = payload.structureMode || payload.blocksMode || '';
    var result = addSyllabusItemsLocked_(
      ss,
      parsed.items,
      sheetName,
      payload.blocksMode || payload.structureMode
    );
    var extraMeta = Array.isArray(payload.metaEntries)
      ? payload.metaEntries
      : Array.isArray(payload.priorityMeta)
        ? payload.priorityMeta
        : [];
    var allMeta = (parsed.metaEntries || []).concat(extraMeta);
    if (allMeta.length > 0) {
      result.priorityMetaSync = upsertSyllabusMetaLocked_(ss, allMeta);
    }

    var regSheet = ss.getSheetByName(sheetName);
    if (regSheet) {
      result.cleanup = cleanRegistroBrokenAndOrphanRows_(regSheet, modeHint);
      result.closingSync = result.cleanup && result.cleanup.closingMatrix;
    }
    result.controleSync = syncControlePorBloco_(ss, {
      structureMode: modeHint,
      profileId: payload.profileId || '',
      sheetName: sheetName
    });
    result.parsedSubjects = parsed.subjectsCount;
    result.parsedTopics = parsed.items.length;
    SpreadsheetApp.flush();
    return result;
  } finally {
    lock.releaseLock();
  }
}

/* ============================================================================
   Metadados de Prioridade (Incidência P1/P2/P3) & Origem do Edital (Comum/Novo)
   - Armazenados na aba dedicada "Prioridades_Edital" (nunca toca na área BX:CF)
   - Idempotente por Chave (subject::MAT ou topic::MAT::TOPICO)
   ============================================================================ */

function normalizePriorityValue_(raw, fallback) {
  if (raw === null || raw === undefined || raw === '') return fallback || '';
  if (typeof raw === 'number') {
    if (raw >= 5) return 'alta';
    if (raw <= 1) return 'baixa';
    return 'media';
  }
  var s = String(raw)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
  if (!s) return fallback || '';
  if (s === 'alta' || s === 'high' || s === 'p1' || s === '1' || s === '5') return 'alta';
  if (s === 'baixa' || s === 'low' || s === 'p3' || s === '3' || s === 'min') return 'baixa';
  if (s === 'media' || s === 'medium' || s === 'normal' || s === 'p2' || s === '2') return 'media';
  return fallback || '';
}

function priorityToWeight_(prio) {
  var p = normalizePriorityValue_(prio, 'media');
  if (p === 'alta') return 5;
  if (p === 'baixa') return 1;
  return 3;
}

function normalizeOriginValue_(raw) {
  var s = String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
  if (!s) return '';
  if (s === 'novo' || s === 'new' || s === 'exclusivo' || s === 'estudo novo') return 'novo';
  if (s === 'comum' || s === 'common' || s === 'herdado') return 'comum';
  if (s === 'parcial' || s === 'partial') return 'parcial';
  return '';
}

function extractPriorityAndOriginMarkers_(rawText) {
  var text = String(rawText || '').trim();
  var priority = '';
  var origin = '';
  var tokenRegex = /(?:\s|^)(?:\(([^()]{1,20})\)|\[([^\[\]]{1,20})\])(?=\s|$)/gi;
  var removals = [];
  var match;

  while ((match = tokenRegex.exec(text)) !== null) {
    var inner = String(match[1] != null ? match[1] : match[2] != null ? match[2] : '').trim();
    var norm = inner
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();

    if (/^(p1|alta|high|peso\s*5)$/.test(norm)) {
      priority = 'alta';
      removals.push(match[0]);
    } else if (/^(p2|media|medium|peso\s*3)$/.test(norm)) {
      priority = 'media';
      removals.push(match[0]);
    } else if (/^(p3|baixa|low|peso\s*1)$/.test(norm)) {
      priority = 'baixa';
      removals.push(match[0]);
    } else if (/^(novo|new|estudo novo)$/.test(norm)) {
      origin = 'novo';
      removals.push(match[0]);
    } else if (/^(comum|common)$/.test(norm)) {
      origin = 'comum';
      removals.push(match[0]);
    } else if (/^(parcial|partial)$/.test(norm)) {
      origin = 'parcial';
      removals.push(match[0]);
    }
  }

  for (var i = 0; i < removals.length; i++) {
    text = text.replace(removals[i], ' ');
  }
  text = text.replace(/\s+/g, ' ').trim();

  return {
    cleanText: text,
    priority: priority,
    origin: origin
  };
}

function buildSyllabusMetaKey_(type, materia, topico) {
  var sk = normalizeSubjectKey_(materia);
  if (!sk) return '';
  if (type === 'topic' && topico) {
    var tk = normalizeTopicKey_(topico);
    return tk ? 'topic::' + sk + '::' + tk : '';
  }
  return 'subject::' + sk;
}

function findSyllabusMetaSheet_(ss) {
  var exact = ss.getSheetByName(SYLLABUS_META_SHEET_NAME);
  if (exact) return exact;
  var sheets = ss.getSheets();
  for (var i = 0; i < sheets.length; i++) {
    if (normalizeSheetKey_(sheets[i].getName()) === 'PRIORIDADES_EDITAL') {
      return sheets[i];
    }
  }
  return null;
}

function ensureSyllabusMetaSheet_(ss) {
  var sh = findSyllabusMetaSheet_(ss);
  if (!sh) {
    sh = ss.insertSheet(SYLLABUS_META_SHEET_NAME);
    sh.getRange(1, 1, 1, SYLLABUS_META_HEADERS.length)
      .setValues([SYLLABUS_META_HEADERS])
      .setFontWeight('bold')
      .setBackground('#0f172a')
      .setFontColor('#ffffff');
    sh.setFrozenRows(1);
    return sh;
  }
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, SYLLABUS_META_HEADERS.length)
      .setValues([SYLLABUS_META_HEADERS])
      .setFontWeight('bold')
      .setBackground('#0f172a')
      .setFontColor('#ffffff');
    sh.setFrozenRows(1);
  }
  return sh;
}

function readSyllabusMeta_(ss) {
  var sh = findSyllabusMetaSheet_(ss);
  if (!sh || sh.getLastRow() < 2) {
    return {
      ok: true,
      spreadsheetId: ss.getId(),
      sheetName: SYLLABUS_META_SHEET_NAME,
      entries: [],
      timestamp: new Date().toISOString()
    };
  }
  var lastRow = sh.getLastRow();
  var vals = sh.getRange(2, 1, lastRow - 1, SYLLABUS_META_HEADERS.length).getDisplayValues();
  var entries = [];
  for (var i = 0; i < vals.length; i++) {
    var r = vals[i];
    var key = String(r[0] || '').trim();
    if (!key) continue;
    var prio = normalizePriorityValue_(r[5], 'media') || 'media';
    entries.push({
      key: key,
      type: String(r[1] || '').trim() === 'topic' ? 'topic' : 'subject',
      sigla: String(r[2] || '').trim().toUpperCase(),
      materia: String(r[3] || '').trim(),
      topico: String(r[4] || '').trim(),
      priority: prio,
      weight: Number(r[6]) || priorityToWeight_(prio),
      origin: normalizeOriginValue_(r[7]),
      updatedAt: String(r[8] || '').trim()
    });
  }
  return {
    ok: true,
    spreadsheetId: ss.getId(),
    sheetName: sh.getName(),
    entries: entries,
    timestamp: new Date().toISOString()
  };
}

function upsertSyllabusMetaLocked_(ss, entries) {
  var list = Array.isArray(entries) ? entries : [];
  if (list.length === 0) {
    return { updated: 0, inserted: 0, total: 0 };
  }

  var sh = ensureSyllabusMetaSheet_(ss);
  var lastRow = sh.getLastRow();
  var existingByKey = {};
  if (lastRow >= 2) {
    var existingVals = sh.getRange(2, 1, lastRow - 1, SYLLABUS_META_HEADERS.length).getDisplayValues();
    for (var i = 0; i < existingVals.length; i++) {
      var ek = String(existingVals[i][0] || '').trim();
      if (ek) {
        existingByKey[ek] = {
          rowNumber: i + 2,
          row: existingVals[i]
        };
      }
    }
  }

  var nowIso = new Date().toISOString();
  var updated = 0;
  var inserted = 0;
  var toAppend = [];
  var pendingAppendByKey = {};

  for (var j = 0; j < list.length; j++) {
    var raw = list[j] || {};
    var type = raw.type === 'topic' || raw.topico ? 'topic' : 'subject';
    var materia = String(raw.materia || '').replace(/\s*\[[A-Za-z0-9/]{1,8}\]\s*$/, '').trim().slice(0, 140);
    var sigla = String(raw.sigla || extractSubjectSigla_(raw.materia || '') || '').trim().toUpperCase().slice(0, 8);
    var topico = type === 'topic' ? String(raw.topico || raw.filtro || '').trim().slice(0, 260) : '';
    var key = String(raw.key || '').trim() || buildSyllabusMetaKey_(type, materia, topico);
    if (!key) continue;

    var explicitPrio = normalizePriorityValue_(raw.priority, '');
    var explicitOrigin = normalizeOriginValue_(raw.origin || raw.origemEdital || '');

    if (existingByKey[key]) {
      var prev = existingByKey[key].row;
      var nextPrio = explicitPrio || normalizePriorityValue_(prev[5], 'media') || 'media';
      var nextWeight = priorityToWeight_(nextPrio);
      var nextOrigin = explicitOrigin || normalizeOriginValue_(prev[7]);
      var rowArr = [
        key,
        type,
        sigla || String(prev[2] || '').trim(),
        materia || String(prev[3] || '').trim(),
        topico || String(prev[4] || '').trim(),
        nextPrio,
        nextWeight,
        nextOrigin,
        nowIso
      ];
      sh.getRange(existingByKey[key].rowNumber, 1, 1, SYLLABUS_META_HEADERS.length).setValues([rowArr]);
      existingByKey[key].row = rowArr;
      updated++;
    } else if (pendingAppendByKey[key] !== undefined) {
      var pIdx = pendingAppendByKey[key];
      var pPrev = toAppend[pIdx];
      var mergedPrio = explicitPrio || normalizePriorityValue_(pPrev[5], 'media') || 'media';
      toAppend[pIdx] = [
        key,
        type,
        sigla || pPrev[2],
        materia || pPrev[3],
        topico || pPrev[4],
        mergedPrio,
        priorityToWeight_(mergedPrio),
        explicitOrigin || pPrev[7],
        nowIso
      ];
    } else {
      var initPrio = explicitPrio || 'media';
      var newRow = [
        key,
        type,
        sigla,
        materia,
        topico,
        initPrio,
        priorityToWeight_(initPrio),
        explicitOrigin,
        nowIso
      ];
      pendingAppendByKey[key] = toAppend.length;
      toAppend.push(newRow);
      inserted++;
    }
  }

  if (toAppend.length > 0) {
    var appendStart = Math.max(2, sh.getLastRow() + 1);
    sh.getRange(appendStart, 1, toAppend.length, SYLLABUS_META_HEADERS.length).setValues(toAppend);
  }

  return {
    updated: updated,
    inserted: inserted,
    total: updated + inserted,
    sheetName: sh.getName()
  };
}

function saveSyllabusMeta_(ss, payload) {
  payload = payload || {};
  var entries = Array.isArray(payload.metaEntries)
    ? payload.metaEntries
    : Array.isArray(payload.priorityMeta)
      ? payload.priorityMeta
      : [];
  if (entries.length === 0) {
    return { ok: false, error: 'Nenhum metadado de prioridade/origem informado.' };
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var syncRes = upsertSyllabusMetaLocked_(ss, entries);
    SpreadsheetApp.flush();
    return {
      ok: true,
      spreadsheetId: ss.getId(),
      sheetName: syncRes.sheetName || SYLLABUS_META_SHEET_NAME,
      updated: syncRes.updated,
      inserted: syncRes.inserted,
      entries: readSyllabusMeta_(ss).entries,
      message: 'Prioridades e origem salvas em "' + SYLLABUS_META_SHEET_NAME + '" (' + syncRes.total + ' registro(s)).',
      timestamp: new Date().toISOString()
    };
  } finally {
    lock.releaseLock();
  }
}

/* ============================================================================
   Estrutura da Planilha (setSheetStructure) & Aba Legenda_Blocos
   - Usa LockService para evitar conflito de gravação simultânea
   - NUNCA apaga lançamentos existentes (F:BV) nem toca na área protegida BX:CF
   ============================================================================ */

function setSheetStructure_(ss, payload) {
  payload = payload || {};
  var rawMode = String(payload.structureMode || payload.mode || '').trim().toLowerCase();
  var structureMode = rawMode === 'enxuto' || rawMode === 'single' ? 'enxuto' : 'completo';
  var rawMin = Number(payload.blockMinutes != null ? payload.blockMinutes : payload.minutesPerBlock);
  var blockMinutes = !isNaN(rawMin) && rawMin > 0 ? Math.max(15, Math.min(240, Math.round(rawMin))) : 75;
  var confirmReduce = Boolean(payload.confirmReduce);
  var applyToSheet = payload.applyToSheet !== false;
  var sheetName = String(payload.sheetName || DEFAULT_SHEET_NAME).trim();

  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var sheet = ss.getSheetByName(sheetName);
    if (!sheet) {
      return { ok: false, error: 'Aba não encontrada: ' + sheetName };
    }

    var scan = scanRegistroRows_(sheet);
    var cycleCols = detectCycleColumns_(sheet);
    var clearedEmptyBC = 0;
    var preservedWithHistory = 0;
    var addedBlocks = 0;

    if (structureMode === 'enxuto' && applyToSheet) {
      var bcRows = [];
      var bcWithHistory = [];
      var bcEmpty = [];
      for (var i = 0; i < scan.rowsMeta.length; i++) {
        var r = scan.rowsMeta[i];
        if (!r.isDataRow) continue;
        if (r.bloco === 'B' || r.bloco === 'C') {
          bcRows.push(r);
          if (r.hasHistory) bcWithHistory.push(r);
          else bcEmpty.push(r);
        }
      }

      if (bcRows.length > 0 && !confirmReduce) {
        return {
          ok: false,
          code: 'CONFIRM_REDUCE',
          bcTotal: bcRows.length,
          bcWithHistory: bcWithHistory.length,
          bcEmpty: bcEmpty.length,
          error:
            'A planilha possui ' +
            bcRows.length +
            ' bloco(s) B/C (' +
            bcWithHistory.length +
            ' com histórico preservado e ' +
            bcEmpty.length +
            ' sem lançamentos). Confirme para aplicar o modo Enxuto sem apagar histórico nem alterar BX:CF.'
        };
      }

      preservedWithHistory = bcWithHistory.length;

      // Limpa SOMENTE B:D e fórmulas vazias das linhas B/C sem lançamentos — NUNCA chama deleteRow() nem toca BX:CF
      var emptyRowSet = {};
      for (var eIdx = 0; eIdx < bcEmpty.length; eIdx++) {
        emptyRowSet[bcEmpty[eIdx].rowNumber] = bcEmpty[eIdx];
      }

      for (var k = 0; k < bcEmpty.length; k++) {
        var er = bcEmpty[k];
        if (er.matCell) {
          for (var s = 0; s < scan.rowsMeta.length; s++) {
            var cand = scan.rowsMeta[s];
            if (cand.subjectKey === er.subjectKey && cand.isDataRow && !emptyRowSet[cand.rowNumber]) {
              if (!cand.matCell) sheet.getRange(cand.rowNumber, 2).setValue(er.matCell);
              break;
            }
          }
        }
        if (er.fltCell) {
          for (var t = 0; t < scan.rowsMeta.length; t++) {
            var candT = scan.rowsMeta[t];
            if (
              candT.subjectKey === er.subjectKey &&
              candT.topicKey === er.topicKey &&
              candT.isDataRow &&
              !emptyRowSet[candT.rowNumber]
            ) {
              if (!candT.fltCell) sheet.getRange(candT.rowNumber, 3).setValue(er.fltCell);
              break;
            }
          }
        }
        sheet.getRange(er.rowNumber, 2, 1, 3).clearContent();
        clearCycleInputsForRow_(sheet, er.rowNumber, true, cycleCols);
        clearedEmptyBC++;
      }
    } else if (structureMode === 'completo' && applyToSheet) {
      // Para tópicos que possuem apenas Bloco A, adiciona Blocos B e C faltantes sem mexer em BX:CF
      var topicOrder = [];
      var topicMap = {};
      for (var j = 0; j < scan.rowsMeta.length; j++) {
        var rowM = scan.rowsMeta[j];
        if (!rowM.isDataRow) continue;
        var tk = rowM.subjectKey + '::' + rowM.topicKey;
        if (!topicMap[tk]) {
          topicMap[tk] = {
            subjectRaw: rowM.subjectRaw,
            topicRaw: rowM.topicRaw,
            blocks: {}
          };
          topicOrder.push(tk);
        }
        if (rowM.bloco) topicMap[tk].blocks[rowM.bloco] = true;
      }

      var rowsToAppend = [];
      for (var ti = 0; ti < topicOrder.length; ti++) {
        var info = topicMap[topicOrder[ti]];
        var missing = [];
        if (!info.blocks.B) missing.push('B');
        if (!info.blocks.C) missing.push('C');
        for (var mi = 0; mi < missing.length; mi++) {
          rowsToAppend.push([
            mi === 0 ? info.subjectRaw : '',
            mi === 0 ? info.topicRaw : '',
            'Bloco - ' + missing[mi]
          ]);
          addedBlocks++;
        }
      }

      if (rowsToAppend.length > 0) {
        var startRow = Math.max(5, scan.lastContentRow + 1);
        var neededRows = startRow + rowsToAppend.length - 1;
        if (sheet.getMaxRows() < neededRows) {
          sheet.insertRowsAfter(sheet.getMaxRows(), neededRows - sheet.getMaxRows());
        }
        sheet.getRange(startRow, 2, rowsToAppend.length, 3).setValues(rowsToAppend);
        ensureCycleFormulasForRows_(sheet, startRow, rowsToAppend.length, cycleCols);
      }
    }

    var props = PropertiesService.getScriptProperties();
    var prevMeta = {};
    try {
      prevMeta = JSON.parse(props.getProperty('SHEET_STRUCTURE_' + ss.getId()) || '{}') || {};
    } catch (_) {}
    props.setProperty(
      'SHEET_STRUCTURE_' + ss.getId(),
      JSON.stringify(
        Object.assign({}, prevMeta, {
          structureMode: structureMode,
          blockMinutes: blockMinutes,
          profileId: payload.profileId || prevMeta.profileId || '',
          updatedAt: new Date().toISOString()
        })
      )
    );

    var closingSync = ensureClosingMatrixFormulas_(sheet, null, cycleCols, structureMode);
    var controleSync = syncControlePorBloco_(ss, {
      structureMode: structureMode,
      profileId: payload.profileId || prevMeta.profileId || '',
      sheetName: sheetName
    });

    SpreadsheetApp.flush();
    return {
      ok: true,
      structureMode: structureMode,
      blockMinutes: blockMinutes,
      clearedEmptyBC: clearedEmptyBC,
      preservedWithHistory: preservedWithHistory,
      addedBlocks: addedBlocks,
      closingSync: closingSync,
      controleSync: controleSync,
      message:
        structureMode === 'enxuto'
          ? 'Estrutura Enxuto salva (' +
            blockMinutes +
            ' min/bloco). ' +
            (clearedEmptyBC > 0 ? clearedEmptyBC + ' linha(s) B/C vazias limpas; ' : '') +
            preservedWithHistory +
            ' bloco(s) com histórico preservado(s).'
          : 'Estrutura Padrão (A/B/C) salva (' +
            blockMinutes +
            ' min/bloco).' +
            (addedBlocks > 0 ? ' ' + addedBlocks + ' bloco(s) B/C adicionado(s).' : '')
    };
  } finally {
    lock.releaseLock();
  }
}

function createBlocksLegendSheet_(ss, payload) {
  payload = payload || {};
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var sheet = ss.getSheetByName(BLOCKS_LEGEND_SHEET_NAME);
    var created = false;
    if (!sheet) {
      sheet = ss.insertSheet(BLOCKS_LEGEND_SHEET_NAME);
      created = true;
    }

    var rows = [
      ['Legenda dos Blocos de Estudo — Referência Rápida', '', '', ''],
      ['Bloco', 'Papel no Estudo', 'O que Lançar', 'Quando Usar'],
      [
        'Bloco A',
        'Núcleo / lei seca, conceitos centrais e recorte principal do tópico.',
        'Questões essenciais do núcleo teórico e literalidade legal.',
        'Primeiro contato com o tópico no Ciclo 1.'
      ],
      [
        'Bloco B',
        'Complemento / jurisprudência, súmulas, doutrina ou recorte extra.',
        'Questões de jurisprudência, súmulas, doutrina e aprofundamento.',
        'Consolidação intermediária após concluir o núcleo.'
      ],
      [
        'Bloco C',
        'Ajuste fino / questões mistas, pegadinhas, simulados e revisão de erros.',
        'Baterias mistas, exceções, pegadinhas de banca e caderno de erros.',
        'Reta final, revisão de alto rendimento e fechamento de lacunas.'
      ],
      [
        'Enxuto',
        '1 bloco único consolidado (ideal para carga reduzida, ex.: 1h/dia, ou revisão rápida).',
        'Todas as questões do tópico reunidas em um único bloco por ciclo.',
        'Rotina enxuta (1h/dia), pós-edital curto ou revisão acelerada.'
      ],
      [
        'Atualizado em: ' + Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'dd/MM/yyyy HH:mm'),
        '',
        '',
        ''
      ]
    ];

    sheet.getRange(1, 1, rows.length, 4).breakApart();
    sheet.getRange(1, 1, rows.length, 4).setValues(rows);

    // Estilização limpa e legível
    sheet.getRange(1, 1, 1, 4).merge()
      .setBackground('#1B4D3E')
      .setFontColor('#FFFFFF')
      .setFontWeight('bold')
      .setFontSize(12)
      .setVerticalAlignment('middle');
    sheet.setRowHeight(1, 34);

    sheet.getRange(2, 1, 1, 4)
      .setBackground('#EAF3EF')
      .setFontColor('#0F172A')
      .setFontWeight('bold')
      .setVerticalAlignment('middle');
    sheet.setRowHeight(2, 28);

    sheet.getRange(3, 1, 4, 4)
      .setWrap(true)
      .setVerticalAlignment('middle')
      .setBorder(true, true, true, true, true, true, '#CBD5E1', SpreadsheetApp.BorderStyle.SOLID);
    sheet.getRange(3, 1, 4, 1).setFontWeight('bold');
    sheet.getRange(3, 1).setBackground('#EFF6FF');
    sheet.getRange(4, 1).setBackground('#F1F5F9');
    sheet.getRange(5, 1).setBackground('#FEF3C7');
    sheet.getRange(6, 1).setBackground('#ECFDF5');
    for (var rH = 3; rH <= 6; rH++) {
      sheet.setRowHeight(rH, 44);
    }

    sheet.getRange(7, 1, 1, 4).merge().setFontColor('#64748B').setFontStyle('italic').setFontSize(9);
    sheet.setFrozenRows(2);
    sheet.setColumnWidth(1, 130);
    sheet.setColumnWidth(2, 340);
    sheet.setColumnWidth(3, 320);
    sheet.setColumnWidth(4, 300);

    // Adiciona nota curta de referência no topo da aba "Início" se ainda não existir (sem sobrescrever nada)
    var inicioNoteAdded = false;
    var inicioSheet = ss.getSheetByName('Início');
    if (inicioSheet) {
      var checkRows = Math.min(18, Math.max(6, inicioSheet.getLastRow() || 6));
      var checkCols = Math.min(10, Math.max(6, inicioSheet.getLastColumn() || 6));
      var topVals = inicioSheet.getRange(1, 1, checkRows, checkCols).getDisplayValues();
      var alreadyHasRef = false;
      for (var ri = 0; ri < topVals.length; ri++) {
        for (var ci = 0; ci < topVals[ri].length; ci++) {
          var txt = String(topVals[ri][ci] || '');
          if (txt.indexOf('Legenda_Blocos') !== -1 || txt.indexOf('Legenda dos Blocos') !== -1) {
            alreadyHasRef = true;
            break;
          }
        }
        if (alreadyHasRef) break;
      }

      if (!alreadyHasRef) {
        var noteText =
          'Referência dos blocos: consulte a aba "Legenda_Blocos" (Bloco A = Núcleo/Lei Seca · Bloco B = Jurisprudência/Complemento · Bloco C = Ajuste Fino/Revisão · Enxuto = 1 bloco único).';
        // Procura primeira célula livre no topo (linhas 1 a 3, colunas B a H) ou usa a primeira linha livre abaixo
        var targetCell = null;
        for (var rr = 0; rr < Math.min(3, topVals.length) && !targetCell; rr++) {
          var rowEmpty = true;
          for (var cc = 0; cc < topVals[rr].length; cc++) {
            if (String(topVals[rr][cc] || '').trim() !== '') {
              rowEmpty = false;
              break;
            }
          }
          if (rowEmpty) {
            targetCell = inicioSheet.getRange(rr + 1, 2);
          }
        }
        if (!targetCell) {
          var nextFreeRow = Math.max(2, (inicioSheet.getLastRow() || 1) + 2);
          targetCell = inicioSheet.getRange(nextFreeRow, 2);
        }
        targetCell
          .setValue(noteText)
          .setFontColor('#1B4D3E')
          .setFontStyle('italic')
          .setFontSize(9);
        inicioNoteAdded = true;
      }
    }

    SpreadsheetApp.flush();
    return {
      ok: true,
      sheetName: BLOCKS_LEGEND_SHEET_NAME,
      sheetGid: sheet.getSheetId(),
      created: created,
      inicioNoteAdded: inicioNoteAdded,
      message:
        (created ? 'Aba "Legenda_Blocos" criada com sucesso!' : 'Aba "Legenda_Blocos" atualizada com sucesso!') +
        (inicioNoteAdded ? ' Referência curta adicionada na aba "Início".' : '')
    };
  } finally {
    lock.releaseLock();
  }
}

/* ============================================================================
   Sincronização automática de "Controle por Bloco", gráficos e totais
   - Lê dinamicamente as matérias e intervalos de linhas de "Registro de Questões" (A:BV)
   - Gera fórmulas dinâmicas protegidas por IFERROR(...) e compatíveis com o locale da planilha
   - NUNCA toca na área protegida BX:CF de "Registro de Questões"
   ============================================================================ */

function buildDefaultSigla_(name) {
  var norm = normalizeSheetKey_(name).replace(/[^A-Z0-9 ]/g, ' ');
  var stop = { DE: 1, DA: 1, DO: 1, DAS: 1, DOS: 1, E: 1, EM: 1, A: 1, O: 1, AS: 1, OS: 1, NO: 1, NA: 1 };
  var words = norm.split(/\s+/).filter(function (w) { return w && !stop[w]; });
  if (words.length >= 2) {
    return (words[0].charAt(0) + words.slice(1).map(function (w) { return w.slice(0, 2); }).join('')).slice(0, 5);
  }
  if (words.length === 1) return words[0].slice(0, 4);
  return 'MAT';
}

function cleanSubjectDisplayName_(raw) {
  return String(raw || '')
    .replace(/\s*[\[\(]\s*[A-Za-z0-9/]{1,8}\s*[\]\)]\s*$/, '')
    .replace(/^[A-Z0-9/]{2,8}\s*[-–—:]\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function inferStructureModeForSheet_(ss, scan, explicitMode) {
  var raw = String(explicitMode || '').trim().toLowerCase();
  if (raw === 'enxuto' || raw === 'single' || raw === '1') return 'enxuto';
  if (raw === 'completo' || raw === 'abc' || raw === '3') return 'completo';

  try {
    var saved = PropertiesService.getScriptProperties().getProperty('SHEET_STRUCTURE_' + ss.getId());
    if (saved) {
      var parsed = JSON.parse(saved);
      if (parsed && (parsed.structureMode === 'enxuto' || parsed.structureMode === 'completo')) {
        return parsed.structureMode;
      }
    }
  } catch (_) {}

  var hasData = false;
  var hasBC = false;
  for (var i = 0; i < scan.rowsMeta.length; i++) {
    var rm = scan.rowsMeta[i];
    if (!rm.isDataRow) continue;
    hasData = true;
    if (rm.bloco === 'B' || rm.bloco === 'C') {
      hasBC = true;
      break;
    }
  }
  return hasData && !hasBC ? 'enxuto' : 'completo';
}

function extractSubjectsSpansFromScan_(scan) {
  var subjectsOrder = [];
  var byKey = {};
  var usedSiglas = {};

  for (var i = 0; i < scan.rowsMeta.length; i++) {
    var rm = scan.rowsMeta[i];
    if (!rm.isDataRow || !rm.subjectKey) continue;

    var subj = byKey[rm.subjectKey];
    if (!subj) {
      var dispName = cleanSubjectDisplayName_(rm.subjectRaw) || rm.subjectRaw;
      var sigla = rm.subjectSigla || buildDefaultSigla_(dispName);
      var baseSigla = sigla;
      var seq = 2;
      while (usedSiglas[sigla]) {
        sigla = baseSigla.slice(0, 4) + seq++;
      }
      usedSiglas[sigla] = true;

      subj = {
        key: rm.subjectKey,
        sigla: sigla,
        materia: dispName,
        blocks: { A: false, B: false, C: false },
        spans: []
      };
      byKey[rm.subjectKey] = subj;
      subjectsOrder.push(subj);
    }

    if (rm.bloco === 'A' || rm.bloco === 'B' || rm.bloco === 'C') {
      subj.blocks[rm.bloco] = true;
    } else {
      subj.blocks.A = true;
    }

    var lastSpan = subj.spans.length > 0 ? subj.spans[subj.spans.length - 1] : null;
    if (lastSpan && rm.rowNumber <= lastSpan.endRow + 2) {
      lastSpan.endRow = rm.rowNumber;
    } else {
      subj.spans.push({ startRow: rm.rowNumber, endRow: rm.rowNumber });
    }
  }

  return subjectsOrder;
}

function buildControleMetricFormula_(regSheetName, spans, cycleCols, fieldKey, blockLetter, enxuto, sep) {
  var quotedSheet = "'" + String(regSheetName).replace(/'/g, "''") + "'";
  if (!spans || spans.length === 0 || !cycleCols || cycleCols.length === 0) {
    return '0';
  }

  if (enxuto) {
    var sumArgs = [];
    for (var s = 0; s < spans.length; s++) {
      var sp = spans[s];
      for (var c = 0; c < cycleCols.length; c++) {
        var colL = colIndexToLetter_(cycleCols[c][fieldKey]);
        sumArgs.push(quotedSheet + '!' + colL + sp.startRow + ':' + colL + sp.endRow);
      }
    }
    return '=IFERROR(SUM(' + sumArgs.join(sep) + ')' + sep + '0)';
  }

  var terms = [];
  for (var s2 = 0; s2 < spans.length; s2++) {
    var sp2 = spans[s2];
    var critRange = quotedSheet + '!$D$' + sp2.startRow + ':$D$' + sp2.endRow;
    for (var c2 = 0; c2 < cycleCols.length; c2++) {
      var colL2 = colIndexToLetter_(cycleCols[c2][fieldKey]);
      var valRange = quotedSheet + '!' + colL2 + '$' + sp2.startRow + ':' + colL2 + '$' + sp2.endRow;
      terms.push('SUMIF(' + critRange + sep + '"*' + blockLetter + '"' + sep + valRange + ')');
    }
  }
  return '=IFERROR(' + terms.join('+') + sep + '0)';
}

function syncControlePorBloco_(ss, opts) {
  opts = opts || {};
  var regSheetName = String(opts.sheetName || DEFAULT_SHEET_NAME).trim();
  var regSheet = ss.getSheetByName(regSheetName);
  var ctrlSheet = ss.getSheetByName(CONTROLE_SHEET_NAME);
  if (!regSheet || !ctrlSheet) {
    return { synced: false, reason: 'Aba Registro de Questões ou Controle por Bloco ausente.' };
  }

  var propsMeta = {};
  try {
    propsMeta = JSON.parse(PropertiesService.getScriptProperties().getProperty('SHEET_STRUCTURE_' + ss.getId()) || '{}') || {};
  } catch (_) {}

  var profileId = String(opts.profileId || propsMeta.profileId || '').trim().toLowerCase();
  var isTrtRs = opts.isTrtRs != null ? Boolean(opts.isTrtRs) : (profileId ? profileId === 'trt-rs' : ss.getId() === DEFAULT_SPREADSHEET_ID);

  var examTitle = String(opts.examTitle || propsMeta.examTitle || '').trim();
  if (!examTitle) {
    var b3 = String(regSheet.getRange(3, 2).getDisplayValue() || '').trim();
    var mPipe = b3.match(/\|\s*(.+)$/);
    examTitle = mPipe ? mPipe[1].trim() : ss.getName().replace(/\s*-\s*Controle de Resultados.*$/i, '').trim();
  }
  var studentName = String(opts.studentName || '').trim();

  var scan = scanRegistroRows_(regSheet);
  var structureMode = inferStructureModeForSheet_(ss, scan, opts.structureMode);
  var isEnxuto = structureMode === 'enxuto';
  var cycleCols = detectCycleColumns_(regSheet);
  var sep = getFormulaArgSep_(ss);
  var subjects = extractSubjectsSpansFromScan_(scan);

  // 1) Atualiza cabeçalhos da aba "Controle por Bloco" (linhas 1..7)
  if (!isTrtRs) {
    if (examTitle) {
      ctrlSheet.getRange(2, 2).setValue(examTitle.toUpperCase());
    }
    var b4Val = String(ctrlSheet.getRange(4, 2).getDisplayValue() || '');
    if (/tecnico\s+judiciario|analista\s+judiciario|trteiros|ajaj|tjaa/i.test(normalizeSheetKey_(b4Val))) {
      ctrlSheet.getRange(4, 2).clearContent();
    }
    scrubHeaderRows_(ctrlSheet, 6, 27, examTitle, studentName);
  }

  ctrlSheet.getRange(5, 2).setValue(isEnxuto ? 'CONTROLE CONSOLIDADO — MODO ENXUTO' : 'CONTROLE POR BLOCO');
  ctrlSheet.getRange(7, 2).setValue(isEnxuto ? 'BLOCO ÚNICO (ENXUTO)' : 'BLOCO A');
  ctrlSheet.getRange(7, 11).setValue(isEnxuto ? 'BLOCO B (INATIVO NO MODO ENXUTO)' : 'BLOCO B');
  ctrlSheet.getRange(7, 20).setValue(isEnxuto ? 'BLOCO C (INATIVO NO MODO ENXUTO)' : 'BLOCO C');

  // 2) Descobre extensão atual de linhas usadas a partir da linha 9 para limpeza segura
  var existingLastRow = Math.max(23, ctrlSheet.getLastRow());
  var scanCtrlRows = Math.min(existingLastRow, 200);
  var clearCount = Math.max(15, scanCtrlRows - 8, subjects.length + 4);
  if (ctrlSheet.getMaxRows() < 9 + clearCount + 2) {
    ctrlSheet.insertRowsAfter(ctrlSheet.getMaxRows(), 9 + clearCount + 2 - ctrlSheet.getMaxRows());
  }

  // Quebra mesclas residuais da área de tabela (B9:AA{...}) antes de reescrever
  var tableArea = ctrlSheet.getRange(9, 2, clearCount, 26);
  tableArea.breakApart();
  tableArea.clearContent();

  // 3) Monta matriz limpa de matérias (linhas 9 .. 9 + subjects.length - 1)
  var startRow = 9;
  var grid = [];
  for (var idx = 0; idx < subjects.length; idx++) {
    var subj = subjects[idx];
    var rNum = startRow + idx;
    var rowArr = [];
    for (var z = 0; z < 26; z++) rowArr.push('');

    // Bloco A (cols B..I -> offsets 0..7)
    rowArr[0] = idx === 0 ? (isEnxuto ? 'Matérias (Enxuto)' : 'Matérias do Edital') : '';
    rowArr[1] = subj.sigla;
    rowArr[2] = subj.materia;
    if (isEnxuto || subj.blocks.A) {
      rowArr[3] = buildControleMetricFormula_(regSheetName, subj.spans, cycleCols, 'segCol', 'A', isEnxuto, sep);
      rowArr[4] = buildControleMetricFormula_(regSheetName, subj.spans, cycleCols, 'duvCol', 'A', isEnxuto, sep);
      rowArr[5] = buildControleMetricFormula_(regSheetName, subj.spans, cycleCols, 'errCol', 'A', isEnxuto, sep);
      rowArr[6] = '=IFERROR(SUM(E' + rNum + ':G' + rNum + ')' + sep + '0)';
      rowArr[7] = '=IFERROR(IF(H' + rNum + '>0' + sep + '((E' + rNum + '+F' + rNum + ')/H' + rNum + ')*100' + sep + '"")' + sep + '"")';
    } else {
      rowArr[3] = 'SEM FILTRO';
      rowArr[7] = '';
    }

    // Blocos B (cols K..R -> offsets 9..16) e C (cols T..AA -> offsets 18..25) apenas no modo completo
    if (!isEnxuto) {
      rowArr[9] = idx === 0 ? 'Matérias do Edital' : '';
      rowArr[10] = subj.sigla;
      rowArr[11] = subj.materia;
      if (subj.blocks.B) {
        rowArr[12] = buildControleMetricFormula_(regSheetName, subj.spans, cycleCols, 'segCol', 'B', false, sep);
        rowArr[13] = buildControleMetricFormula_(regSheetName, subj.spans, cycleCols, 'duvCol', 'B', false, sep);
        rowArr[14] = buildControleMetricFormula_(regSheetName, subj.spans, cycleCols, 'errCol', 'B', false, sep);
        rowArr[15] = '=IFERROR(SUM(N' + rNum + ':P' + rNum + ')' + sep + '0)';
        rowArr[16] = '=IFERROR(IF(Q' + rNum + '>0' + sep + '((N' + rNum + '+O' + rNum + ')/Q' + rNum + ')*100' + sep + '"")' + sep + '"")';
      } else {
        rowArr[12] = 'SEM FILTRO';
      }

      rowArr[18] = idx === 0 ? 'Matérias do Edital' : '';
      rowArr[19] = subj.sigla;
      rowArr[20] = subj.materia;
      if (subj.blocks.C) {
        rowArr[21] = buildControleMetricFormula_(regSheetName, subj.spans, cycleCols, 'segCol', 'C', false, sep);
        rowArr[22] = buildControleMetricFormula_(regSheetName, subj.spans, cycleCols, 'duvCol', 'C', false, sep);
        rowArr[23] = buildControleMetricFormula_(regSheetName, subj.spans, cycleCols, 'errCol', 'C', false, sep);
        rowArr[24] = '=IFERROR(SUM(W' + rNum + ':Y' + rNum + ')' + sep + '0)';
        rowArr[25] = '=IFERROR(IF(Z' + rNum + '>0' + sep + '((W' + rNum + '+X' + rNum + ')/Z' + rNum + ')*100' + sep + '"")' + sep + '"")';
      } else {
        rowArr[21] = 'SEM FILTRO';
      }
    }

    grid.push(rowArr);
  }

  if (grid.length > 0) {
    ctrlSheet.getRange(startRow, 2, grid.length, 26).setValues(grid);
  }

  // 4) Nota / legenda neutra abaixo da tabela (substitui nota fixa de tribunal fora de trt-rs)
  var lastSubjRow = subjects.length > 0 ? startRow + subjects.length - 1 : startRow;
  var noteRow = Math.max(21, lastSubjRow + 2);
  var noteText = isTrtRs
    ? 'Legislação Correlata (LC): abrange os seguintes normativos — Lei de Acesso à Informação (Lei nº 12.527/2011 – LAI); Lei de Abuso de Autoridade (Lei nº 13.869/2019 – LAA); Lei Geral de Proteção de Dados (Lei nº 13.709/2018 – LGPD); Lei das OSCs (Lei nº 13.019/2014); Lei das Pessoas com Deficiência (Lei nº 13.146/2015 – PCD); e o Regimento Interno do órgão (RI).'
    : isEnxuto
      ? 'Estrutura Enxuto (' + (examTitle || 'Perfil Ativo') + '): 1 bloco único consolidado por tópico. Totais calculados automaticamente a partir de "Registro de Questões".'
      : 'Legenda dos Blocos (' + (examTitle || 'Perfil Ativo') + '): Bloco A = Núcleo/Lei Seca · Bloco B = Complemento/Jurisprudência · Bloco C = Ajuste Fino/Questões Mistas. Totais sincronizados automaticamente com "Registro de Questões".';

  ctrlSheet.getRange(noteRow, 2, 1, 8).merge().setValue(noteText).setWrap(true);
  if (!isEnxuto) {
    ctrlSheet.getRange(noteRow, 11, 1, 8).merge().setValue(noteText).setWrap(true);
    ctrlSheet.getRange(noteRow, 20, 1, 8).merge().setValue(noteText).setWrap(true);
  }

  // 5) Reancora gráficos embutidos de "Controle por Bloco" para o intervalo ativo de matérias
  var chartsUpdated = reanchorControleCharts_(ctrlSheet, lastSubjRow, structureMode);

  // 6) Atualiza/zera contadores em "Início" e "Análise p/ (Dashboard)"
  syncInicioAndDashboardTotals_(ss, ctrlSheet, lastSubjRow, structureMode, sep);

  return {
    synced: true,
    structureMode: structureMode,
    subjectsCount: subjects.length,
    lastSubjRow: lastSubjRow,
    chartsUpdated: chartsUpdated
  };
}

function reanchorControleCharts_(ctrlSheet, lastSubjRow, structureMode) {
  var updated = 0;
  try {
    var charts = ctrlSheet.getCharts ? ctrlSheet.getCharts() : [];
    var endRow = Math.max(9, lastSubjRow);
    var numRows = endRow - 7; // inclui linha 8 (cabeçalho) até endRow

    for (var i = 0; i < charts.length; i++) {
      var chart = charts[i];
      var opts = chart.getOptions ? chart.getOptions() : null;
      var title = String((opts && opts.get ? opts.get('title') : '') || '');
      var normTitle = normalizeSheetKey_(title);

      var blockKey = 'A';
      if (normTitle.indexOf('BLOCO B') !== -1) blockKey = 'B';
      else if (normTitle.indexOf('BLOCO C') !== -1) blockKey = 'C';

      var isDist = normTitle.indexOf('DISTRIBUI') !== -1 || normTitle.indexOf('ACERTOS E ERROS') !== -1;

      var siglaCol = blockKey === 'A' ? 3 : blockKey === 'B' ? 12 : 21; // C, L, U
      var pctCol = blockKey === 'A' ? 9 : blockKey === 'B' ? 18 : 27;   // I, R, AA
      var segCol = blockKey === 'A' ? 5 : blockKey === 'B' ? 14 : 23;   // E, N, W

      try {
        var builder = chart.modify().clearRanges();
        if (isDist) {
          builder.addRange(ctrlSheet.getRange(8, siglaCol, numRows, 1));
          builder.addRange(ctrlSheet.getRange(8, segCol, numRows, 3));
        } else {
          builder.addRange(ctrlSheet.getRange(8, siglaCol, numRows, 1));
          builder.addRange(ctrlSheet.getRange(8, pctCol, numRows, 1));
        }
        if (structureMode === 'enxuto' && blockKey === 'A') {
          builder.setOption(
            'title',
            isDist ? 'Distribuição de Acertos e Erros - Bloco Único' : 'Evolução de Aproveitamento (%) - Bloco Único'
          );
        }
        ctrlSheet.updateChart(builder.build());
        updated++;
      } catch (_) {}
    }
  } catch (_) {}
  return updated;
}

function syncInicioAndDashboardTotals_(ss, ctrlSheet, lastSubjRow, structureMode, sep) {
  var endRow = Math.max(9, lastSubjRow);
  var ctrlName = "'" + String(ctrlSheet.getName()).replace(/'/g, "''") + "'";
  var isEnxuto = structureMode === 'enxuto';

  var acertosFormula = isEnxuto
    ? '=IFERROR(SUM(' + ctrlName + '!E9:F' + endRow + ')' + sep + '0)'
    : '=IFERROR(SUM(' +
      ctrlName + '!E9:F' + endRow + sep +
      ctrlName + '!N9:O' + endRow + sep +
      ctrlName + '!W9:X' + endRow + ')' + sep + '0)';

  var errosFormula = isEnxuto
    ? '=IFERROR(SUM(' + ctrlName + '!G9:G' + endRow + ')' + sep + '0)'
    : '=IFERROR(SUM(' +
      ctrlName + '!G9:G' + endRow + sep +
      ctrlName + '!P9:P' + endRow + sep +
      ctrlName + '!Y9:Y' + endRow + ')' + sep + '0)';

  // Atualiza células de total geral na aba "Análise p/ (Dashboard)" (AC20=Acertos, AC21=Erros, AC22=Total)
  var dashSheet = null;
  var sheets = ss.getSheets();
  for (var s = 0; s < sheets.length; s++) {
    if (normalizeSheetKey_(sheets[s].getName()).indexOf('DASHBOARD') !== -1) {
      dashSheet = sheets[s];
      break;
    }
  }

  if (dashSheet) {
    try {
      dashSheet.getRange('AC20').setFormula(acertosFormula);
      dashSheet.getRange('AC21').setFormula(errosFormula);
      dashSheet.getRange('AC22').setFormula('=IFERROR(SUM(AC20:AC21)' + sep + '0)');
    } catch (_) {}
  }

  // Garante que "Início" também aponte de forma protegida com IFERROR para os totais reais
  var inicioSheet = ss.getSheetByName('Início');
  if (inicioSheet) {
    try {
      var maxR = Math.min(35, inicioSheet.getLastRow() || 30);
      var maxC = Math.min(12, inicioSheet.getLastColumn() || 10);
      var vals = inicioSheet.getRange(1, 1, maxR, maxC).getDisplayValues();
      for (var r = 0; r < maxR; r++) {
        for (var c = 0; c < maxC; c++) {
          if (normalizeSheetKey_(vals[r][c]) === 'QUESTOES RESOLVIDAS') {
            var totalFormula = isEnxuto
              ? '=IFERROR(SUM(' + ctrlName + '!H9:H' + endRow + ')' + sep + '0)'
              : '=IFERROR(SUM(' +
                ctrlName + '!H9:H' + endRow + sep +
                ctrlName + '!Q9:Q' + endRow + sep +
                ctrlName + '!Z9:Z' + endRow + ')' + sep + '0)';
            inicioSheet.getRange(r + 1, c + 2).setFormula(totalFormula);
            if (c + 4 <= maxC) inicioSheet.getRange(r + 1, c + 4).setFormula(acertosFormula);
            if (c + 6 <= maxC) inicioSheet.getRange(r + 1, c + 6).setFormula(errosFormula);
            return;
          }
        }
      }
    } catch (_) {}
  }
}

/* ============================================================================
   Diagnóstico e Reparo de Saúde da Planilha (checkSheetHealth / repairSheetHealth)
   - Lista todas as abas e células com erro de fórmula (#ERROR!, #REF!, #DIV/0!, #VALUE!, #N/A)
   - repairSheetHealth corrige fórmulas de ciclos em F:BV, remove órfãos e ressincroniza
     "Controle por Bloco" + gráficos + "Início" sem tocar em BX:CF nem apagar histórico
   ============================================================================ */

function checkSheetHealth_(ss, opts) {
  opts = opts || {};
  var sheets = ss.getSheets();
  var locale = '';
  try {
    locale = ss.getSpreadsheetLocale();
  } catch (_) {}

  var totalErrors = 0;
  var sheetsWithErrors = [];
  var orphanHeaders = 0;
  var maxSamplePerSheet = 25;

  for (var s = 0; s < sheets.length; s++) {
    var sh = sheets[s];
    var name = sh.getName();
    var lastRow = sh.getLastRow();
    var lastCol = sh.getLastColumn();
    if (lastRow === 0 || lastCol === 0) continue;

    var scanRows = Math.min(lastRow, 1500);
    var scanCols = Math.min(lastCol, 90);
    var range = sh.getRange(1, 1, scanRows, scanCols);
    var displays = range.getDisplayValues();
    var formulas = range.getFormulas();

    var errCount = 0;
    var errorsByType = {};
    var sampleCells = [];

    for (var r = 0; r < displays.length; r++) {
      var rowD = displays[r];
      var rowF = formulas[r];
      for (var c = 0; c < rowD.length; c++) {
        var val = String(rowD[c] || '').trim();
        if (!val || val.charAt(0) !== '#') continue;
        if (!isSheetErrorToken_(val)) continue;

        errCount++;
        totalErrors++;
        var tok = val.toUpperCase();
        errorsByType[tok] = (errorsByType[tok] || 0) + 1;
        if (sampleCells.length < maxSamplePerSheet) {
          sampleCells.push({
            a1: colIndexToLetter_(c) + (r + 1),
            value: tok,
            formula: String(rowF[c] || '').slice(0, 120)
          });
        }
      }
    }

    if (normalizeSheetKey_(name) === normalizeSheetKey_(DEFAULT_SHEET_NAME)) {
      var regScan = scanRegistroRows_(sh);
      for (var i = 0; i < regScan.rowsMeta.length; i++) {
        var rm = regScan.rowsMeta[i];
        if (!rm.isSubjectHeaderOnly) continue;
        var hasChild = false;
        for (var j = i + 1; j < regScan.rowsMeta.length; j++) {
          if (regScan.rowsMeta[j].matCell) break;
          if (regScan.rowsMeta[j].isDataRow) {
            hasChild = true;
            break;
          }
        }
        if (!hasChild) orphanHeaders++;
      }
    }

    if (errCount > 0) {
      sheetsWithErrors.push({
        sheetName: name,
        errorCount: errCount,
        errorsByType: errorsByType,
        sampleCells: sampleCells
      });
    }
  }

  var healthy = totalErrors === 0 && orphanHeaders === 0;
  return {
    ok: true,
    healthy: healthy,
    spreadsheetId: ss.getId(),
    spreadsheetTitle: ss.getName(),
    locale: locale,
    sheetsScanned: sheets.length,
    totalErrors: totalErrors,
    orphanHeaders: orphanHeaders,
    sheetsWithErrors: sheetsWithErrors,
    summary: healthy
      ? 'Planilha saudável! Nenhum erro de fórmula encontrado nas ' + sheets.length + ' abas.'
      : 'Encontrados ' +
        totalErrors +
        ' erro(s) de fórmula em ' +
        sheetsWithErrors.length +
        ' aba(s)' +
        (orphanHeaders > 0 ? ' e ' + orphanHeaders + ' cabeçalho(s) órfão(s).' : '.'),
    checkedAt: new Date().toISOString()
  };
}

function repairSheetHealth_(ss, payload) {
  payload = payload || {};
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var sheetName = String(payload.sheetName || DEFAULT_SHEET_NAME).trim();
    var regSheet = ss.getSheetByName(sheetName);
    var cleanup = { orphanHeadersCleared: 0, repairedCells: 0, clearedStrayCells: 0, closingMatrix: null };
    if (regSheet) {
      cleanup = cleanRegistroBrokenAndOrphanRows_(regSheet, payload.structureMode || '');
    }

    var controleSync = syncControlePorBloco_(ss, {
      structureMode: payload.structureMode || '',
      profileId: payload.profileId || '',
      examTitle: payload.examTitle || '',
      studentName: payload.studentName || '',
      sheetName: sheetName
    });

    SpreadsheetApp.flush();
    var afterHealth = checkSheetHealth_(ss, payload);
    afterHealth.repaired = true;
    afterHealth.cleanup = cleanup;
    afterHealth.closingSync = cleanup.closingMatrix || null;
    afterHealth.controleSync = controleSync;
    afterHealth.message =
      'Reparo concluído: ' +
      cleanup.repairedCells +
      ' fórmula(s) de ciclo corrigida(s), ' +
      cleanup.clearedStrayCells +
      ' célula(s) solta(s) limpa(s), ' +
      cleanup.orphanHeadersCleared +
      ' cabeçalho(s) órfão(s) removido(s), matriz final BX:CF e Controle por Bloco ressincronizados.';
    return afterHealth;
  } finally {
    lock.releaseLock();
  }
}

/* ============================================================================
   Conferência de PDF das aulas (aba dedicada "Conferencia_PDF")
   Persiste apenas metadados leves (link, referência, páginas e checklist 3 itens),
   sem alterar "Registro de Questões" nem a área protegida BX:CF.
   ============================================================================ */

function findPdfCheckSheet_(ss) {
  var exact = ss.getSheetByName(PDF_CHECK_SHEET_NAME);
  if (exact) return exact;
  var sheets = ss.getSheets();
  var targetNorm = normalizeSheetKey_(PDF_CHECK_SHEET_NAME);
  for (var i = 0; i < sheets.length; i++) {
    if (normalizeSheetKey_(sheets[i].getName()) === targetNorm) {
      return sheets[i];
    }
  }
  return null;
}

function ensurePdfCheckSheet_(ss) {
  var sheet = findPdfCheckSheet_(ss);
  if (!sheet) {
    sheet = ss.insertSheet(PDF_CHECK_SHEET_NAME);
    sheet.getRange(1, 1, 1, PDF_CHECK_HEADERS.length).setValues([PDF_CHECK_HEADERS]);
    try {
      sheet.setFrozenRows(1);
      sheet.getRange(1, 1, 1, PDF_CHECK_HEADERS.length).setFontWeight('bold');
    } catch (_) {}
    return sheet;
  }

  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, PDF_CHECK_HEADERS.length).setValues([PDF_CHECK_HEADERS]);
    try {
      sheet.setFrozenRows(1);
      sheet.getRange(1, 1, 1, PDF_CHECK_HEADERS.length).setFontWeight('bold');
    } catch (_) {}
  }
  return sheet;
}

function parseSheetBool_(val) {
  if (val === true) return true;
  var s = String(val === undefined || val === null ? '' : val).trim().toUpperCase();
  return s === 'TRUE' || s === 'SIM' || s === '1' || s === 'VERDADEIRO' || s === 'OK';
}

function sanitizePdfMetaText_(val, maxLen) {
  var s = String(val === undefined || val === null ? '' : val)
    .replace(/[\r\n\t]+/g, ' ')
    .trim();
  if (!s || /^data:/i.test(s) || s.length > 2000) return '';
  return s.slice(0, maxLen || 180);
}

function readPdfChecklist_(ss) {
  var sheet = findPdfCheckSheet_(ss);
  if (!sheet || sheet.getLastRow() < 2) {
    return {
      ok: true,
      spreadsheetId: ss.getId(),
      sheetName: PDF_CHECK_SHEET_NAME,
      entries: [],
      timestamp: new Date().toISOString()
    };
  }

  var lastRow = sheet.getLastRow();
  var values = sheet.getRange(2, 1, lastRow - 1, PDF_CHECK_HEADERS.length).getDisplayValues();
  var entries = [];

  for (var i = 0; i < values.length; i++) {
    var r = values[i];
    var key = sanitizePdfMetaText_(r[0], 260);
    if (!key) continue;
    entries.push({
      key: key,
      sigla: sanitizePdfMetaText_(r[1], 16).toUpperCase(),
      materia: sanitizePdfMetaText_(r[2], 120),
      topico: sanitizePdfMetaText_(r[3], 220),
      bloco: sanitizePdfMetaText_(r[4], 16) || 'Único',
      pdfUrl: sanitizePdfMetaText_(r[5], 600),
      pdfRef: sanitizePdfMetaText_(r[6], 180),
      totalPages: Math.max(0, Math.round(toDecimalNum_(r[7]))),
      currentPage: Math.max(0, Math.round(toDecimalNum_(r[8]))),
      pdfDone: parseSheetBool_(r[9]),
      summaryDone: parseSheetBool_(r[10]),
      questionsDone: parseSheetBool_(r[11]),
      updatedAt: sanitizePdfMetaText_(r[12], 40)
    });
  }

  return {
    ok: true,
    spreadsheetId: ss.getId(),
    sheetName: sheet.getName(),
    entries: entries,
    timestamp: new Date().toISOString()
  };
}

function savePdfChecklistEntry_(ss, payload) {
  var rec = (payload && payload.pdfCheck) || payload || {};
  var key = sanitizePdfMetaText_(rec.key, 260);
  if (!key) {
    return { ok: false, error: 'Chave do tópico obrigatória para salvar conferência de PDF.' };
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var sheet = ensurePdfCheckSheet_(ss);
    var lastRow = sheet.getLastRow();
    var targetRow = -1;

    if (lastRow >= 2) {
      var keys = sheet.getRange(2, 1, lastRow - 1, 1).getDisplayValues();
      for (var i = 0; i < keys.length; i++) {
        if (String(keys[i][0] || '').trim() === key) {
          targetRow = i + 2;
          break;
        }
      }
    }

    var pdfUrl = sanitizePdfMetaText_(rec.pdfUrl, 600);
    if (pdfUrl && !/^https?:\/\//i.test(pdfUrl)) pdfUrl = '';
    var pdfRef = sanitizePdfMetaText_(rec.pdfRef, 180);
    var totalPages = Math.max(0, Math.min(20000, Math.round(toDecimalNum_(rec.totalPages))));
    var currentPage = Math.max(0, Math.min(20000, Math.round(toDecimalNum_(rec.currentPage))));
    if (totalPages > 0 && currentPage > totalPages) currentPage = totalPages;
    var pdfDone = Boolean(rec.pdfDone);
    var summaryDone = Boolean(rec.summaryDone);
    var questionsDone = Boolean(rec.questionsDone);
    var updatedAt = sanitizePdfMetaText_(rec.updatedAt, 40) || new Date().toISOString();

    var isEmpty =
      !pdfUrl &&
      !pdfRef &&
      totalPages === 0 &&
      currentPage === 0 &&
      !pdfDone &&
      !summaryDone &&
      !questionsDone;

    if (isEmpty) {
      if (targetRow !== -1) {
        sheet.deleteRow(targetRow);
      }
      var afterDelete = readPdfChecklist_(ss);
      afterDelete.deleted = targetRow !== -1;
      afterDelete.message = 'Vínculo de PDF removido da aba "Conferencia_PDF".';
      return afterDelete;
    }

    var rowValues = [
      key,
      sanitizePdfMetaText_(rec.sigla, 16).toUpperCase(),
      sanitizePdfMetaText_(rec.materia, 120),
      sanitizePdfMetaText_(rec.topico || rec.filtro, 220),
      sanitizePdfMetaText_(rec.bloco, 16) || 'Único',
      pdfUrl,
      pdfRef,
      totalPages,
      currentPage,
      pdfDone,
      summaryDone,
      questionsDone,
      updatedAt
    ];

    if (targetRow !== -1) {
      sheet.getRange(targetRow, 1, 1, PDF_CHECK_HEADERS.length).setValues([rowValues]);
    } else {
      sheet.appendRow(rowValues);
    }

    SpreadsheetApp.flush();
    var afterSave = readPdfChecklist_(ss);
    afterSave.message = 'Conferência de PDF salva na aba "Conferencia_PDF"!';
    return afterSave;
  } finally {
    lock.releaseLock();
  }
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}
