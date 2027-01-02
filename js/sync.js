const LEGACY_PENDING_KEY = 'estudo_trtrs_pending_ops_v1';
const LEGACY_SETTINGS_KEY = 'estudo_trtrs_settings_v1';
const THEME_KEY = 'estudo_theme';
const CUSTOM_PROFILES_KEY = 'estudo_custom_profiles';
const ACTIVE_PROFILE_KEY = 'estudo_active_profile';
const STUDENT_SESSION_KEY = 'estudo_student_session';
const BUILTIN_PROFILE_IDS = new Set(['trt-rs', 'delegado-de-policia']);

export function loadStudentSession() {
  try {
    const raw = localStorage.getItem(STUDENT_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveStudentSession(session) {
  if (!session || typeof session !== 'object') {
    localStorage.removeItem(STUDENT_SESSION_KEY);
    return null;
  }
  const allowed = Array.isArray(session.allowedProfiles)
    ? [...new Set(session.allowedProfiles.map((id) => String(id || '').trim().toLowerCase()).filter(Boolean))]
    : [];
  if (allowed.length === 0) {
    localStorage.removeItem(STUDENT_SESSION_KEY);
    return null;
  }
  const hasWildcard = allowed.includes('*');
  const rawDefault = String(session.defaultProfile || '').trim().toLowerCase();
  const fallbackDefault = allowed.find((id) => id !== '*') || 'trt-rs';
  const defaultProfile =
    rawDefault && (hasWildcard || allowed.includes(rawDefault)) ? rawDefault : fallbackDefault;
  const rawRole = String(session.role || '').trim().toLowerCase();
  const role = rawRole === 'admin' || rawRole === 'mentor' || rawRole === 'student' ? rawRole : 'student';
  const rawProvider = String(session.authProvider || '').trim().toLowerCase();
  const authProvider =
    rawProvider === 'firebase' || rawProvider === 'token' || rawProvider === 'local'
      ? rawProvider
      : session.studentToken
        ? 'token'
        : 'local';

  const normalized = {
    authProvider,
    firebaseUid: String(session.firebaseUid || '').trim(),
    email: String(session.email || '').trim().toLowerCase(),
    role,
    studentId: String(session.studentId || session.firebaseUid || defaultProfile).trim(),
    studentName: String(session.studentName || '').trim(),
    studentToken: String(session.studentToken || '').trim(),
    allowedProfiles: allowed,
    defaultProfile,
    lockProfile: role === 'admin' ? false : Boolean(session.lockProfile)
  };
  localStorage.setItem(STUDENT_SESSION_KEY, JSON.stringify(normalized));
  if (defaultProfile && defaultProfile !== '*') {
    localStorage.setItem(ACTIVE_PROFILE_KEY, defaultProfile);
  }
  return normalized;
}

export function clearStudentSession() {
  localStorage.removeItem(STUDENT_SESSION_KEY);
}

export function getActiveProfileId() {
  return window.ESTUDO_CONFIG?.id || 'trt-rs';
}

function appsScriptKey(id) {
  return `estudo_apps_script_${id}`;
}

function secretKey(id) {
  return `estudo_secret_${id}`;
}

function pendingKey(id) {
  return `estudo_pending_${id}`;
}

function goalKey(id) {
  return `estudo_goal_${id}`;
}

function extendedPlanKey(id) {
  return `estudo_extended_plan_${id}`;
}

function readLegacySettings() {
  try {
    const raw = localStorage.getItem(LEGACY_SETTINGS_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function loadSettings(profileId = getActiveProfileId()) {
  try {
    const legacy = profileId === 'trt-rs' ? readLegacySettings() : null;
    const storedScript = localStorage.getItem(appsScriptKey(profileId));
    const storedSecret = localStorage.getItem(secretKey(profileId));
    const storedTheme = localStorage.getItem(THEME_KEY);

    return {
      appsScriptUrl:
        (storedScript !== null ? storedScript : null) ||
        legacy?.appsScriptUrl ||
        window.ESTUDO_CONFIG?.appsScriptUrl ||
        '',
      secret:
        (storedSecret !== null ? storedSecret : null) ||
        legacy?.secret ||
        '',
      theme: storedTheme || legacy?.theme || 'light'
    };
  } catch {
    return {
      appsScriptUrl: window.ESTUDO_CONFIG?.appsScriptUrl || '',
      secret: '',
      theme: 'light'
    };
  }
}

export function saveSettings(partial, profileId = getActiveProfileId()) {
  const current = loadSettings(profileId);
  const next = { ...current, ...partial };
  try {
    if ('appsScriptUrl' in partial) {
      const val = (next.appsScriptUrl || '').trim();
      if (val) localStorage.setItem(appsScriptKey(profileId), val);
      else localStorage.removeItem(appsScriptKey(profileId));
      if (window.ESTUDO_CONFIG && window.ESTUDO_CONFIG.id === profileId) {
        window.ESTUDO_CONFIG.appsScriptUrl = val;
      }
    }
    if ('secret' in partial) {
      const val = (next.secret || '').trim();
      if (val) localStorage.setItem(secretKey(profileId), val);
      else localStorage.removeItem(secretKey(profileId));
    }
    if ('theme' in partial) {
      localStorage.setItem(THEME_KEY, next.theme || 'light');
    }
  } catch {
    // ignore storage quota errors
  }
  return next;
}

export function loadPendingOps(profileId = getActiveProfileId()) {
  try {
    const key = pendingKey(profileId);
    const raw = localStorage.getItem(key);
    if (raw) return JSON.parse(raw);

    // Migração automática do formato legado para o perfil padrão trt-rs
    if (profileId === 'trt-rs') {
      const legacyRaw = localStorage.getItem(LEGACY_PENDING_KEY);
      if (legacyRaw) {
        localStorage.setItem(key, legacyRaw);
        localStorage.removeItem(LEGACY_PENDING_KEY);
        return JSON.parse(legacyRaw);
      }
    }
    return {};
  } catch {
    return {};
  }
}

export function savePendingOps(ops, profileId = getActiveProfileId()) {
  localStorage.setItem(pendingKey(profileId), JSON.stringify(ops));
  return ops;
}

export function upsertPendingOp(key, op, profileId = getActiveProfileId()) {
  const ops = loadPendingOps(profileId);
  ops[key] = { ...op, savedAt: new Date().toISOString() };
  return savePendingOps(ops, profileId);
}

export function removePendingOp(key, profileId = getActiveProfileId()) {
  const ops = loadPendingOps(profileId);
  delete ops[key];
  return savePendingOps(ops, profileId);
}

export function clearAllPendingOps(profileId = getActiveProfileId()) {
  return savePendingOps({}, profileId);
}

export function saveStudyGoal(goal, profileId = getActiveProfileId()) {
  localStorage.setItem(goalKey(profileId), JSON.stringify(goal));
  if (window.ESTUDO_CONFIG && window.ESTUDO_CONFIG.id === profileId) {
    window.ESTUDO_CONFIG.studyGoal = { ...window.ESTUDO_CONFIG.studyGoal, ...goal };
  }
  // Sincroniza também o cache de perfis customizados para nunca reidratar A/B/C indevidamente
  if (!BUILTIN_PROFILE_IDS.has(profileId)) {
    try {
      const custom = loadCustomProfiles();
      if (custom[profileId]) {
        custom[profileId] = {
          ...custom[profileId],
          studyGoal: { ...(custom[profileId].studyGoal || {}), ...goal }
        };
        localStorage.setItem(CUSTOM_PROFILES_KEY, JSON.stringify(custom));
      }
    } catch {
      // ignore storage errors
    }
  }
  return goal;
}

export function resetStudyGoal(profileId = getActiveProfileId()) {
  localStorage.removeItem(goalKey(profileId));
  const baseGoal =
    window.ESTUDO_ALL_PROFILES?.[profileId]?.studyGoal ||
    window.ESTUDO_PROFILES?.[profileId]?.studyGoal || {
      startDate: '2026-12-28',
      targetWeeks: 16,
      daysPerWeek: 6,
      hoursPerDay: 3,
      structureMode: 'completo',
      blockMinutes: 75,
      autoWeeks: false
    };
  if (window.ESTUDO_CONFIG && window.ESTUDO_CONFIG.id === profileId) {
    window.ESTUDO_CONFIG.studyGoal = { ...baseGoal };
  }
  return { ...baseGoal };
}

export function loadExtendedPlanSessions(profileId = getActiveProfileId()) {
  try {
    const raw = localStorage.getItem(extendedPlanKey(profileId));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function saveExtendedPlanSession(sessionKey, data, profileId = getActiveProfileId()) {
  const current = loadExtendedPlanSessions(profileId);
  const next = { ...current };
  const entry = {
    activity: String(data?.activity || '').trim(),
    questions: String(data?.questions || '').trim(),
    time: String(data?.time || '').trim(),
    checked: Boolean(data?.checked),
    updatedAt: new Date().toISOString()
  };
  next[sessionKey] = entry;
  try {
    localStorage.setItem(extendedPlanKey(profileId), JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  return next;
}

/* ==================== Perfis customizados ==================== */

export function isBuiltinProfile(id) {
  return BUILTIN_PROFILE_IDS.has(id);
}

export function loadCustomProfiles() {
  try {
    const raw = localStorage.getItem(CUSTOM_PROFILES_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function validateProfile(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'O JSON precisa ser um objeto de perfil válido.' };
  }
  const id = typeof raw.id === 'string' ? raw.id.trim().toLowerCase() : '';
  if (!/^[a-z0-9-]{2,40}$/.test(id)) {
    return {
      ok: false,
      error: 'O campo "id" deve ter de 2 a 40 caracteres (letras minúsculas, números e hífen).'
    };
  }
  if (BUILTIN_PROFILE_IDS.has(id)) {
    return {
      ok: false,
      error: `O id "${id}" é reservado para o perfil padrão. Escolha outro identificador (ex.: delegado-pc, analista-jud).`
    };
  }
  const spreadsheetId = typeof raw.spreadsheetId === 'string' ? raw.spreadsheetId.trim() : '';
  if (!/^[a-zA-Z0-9_-]{20,80}$/.test(spreadsheetId)) {
    return {
      ok: false,
      error: 'O campo "spreadsheetId" é obrigatório e deve ser o ID válido da planilha do Google Sheets.'
    };
  }

  const regDef = raw.sheets?.registro;
  const regGid = regDef && regDef.gid !== undefined && regDef.gid !== null ? Number(regDef.gid) : NaN;
  if (!Number.isInteger(regGid) || regGid < 0) {
    return {
      ok: false,
      error: 'O campo "sheets.registro.gid" é obrigatório e deve ser um número inteiro (GID da aba Registro).'
    };
  }

  const template = window.ESTUDO_ALL_PROFILES?.['trt-rs'] || window.ESTUDO_PROFILES?.['trt-rs'] || {};
  const normalizedSheets = {};
  for (const [key, def] of Object.entries(raw.sheets || {})) {
    if (!def || typeof def !== 'object') continue;
    const gid = Number(def.gid);
    if (!Number.isInteger(gid) || gid < 0) continue;
    normalizedSheets[key] = {
      name: typeof def.name === 'string' && def.name.trim() ? def.name : key,
      gid
    };
  }
  if (!normalizedSheets.registro) {
    normalizedSheets.registro = {
      name: raw.sheetName || 'Registro de Questões',
      gid: regGid
    };
  }

  const profile = {
    id,
    studentName: (typeof raw.studentName === 'string' && raw.studentName.trim()) || '',
    appTitle: (typeof raw.appTitle === 'string' && raw.appTitle.trim()) || `Painel de Estudo — ${id.toUpperCase()}`,
    appSubtitle: (typeof raw.appSubtitle === 'string' && raw.appSubtitle.trim()) || 'Controle de Questões por Ciclo',
    spreadsheetId,
    sheetName: (typeof raw.sheetName === 'string' && raw.sheetName.trim()) || normalizedSheets.registro.name || 'Registro de Questões',
    mode: typeof raw.mode === 'string' && raw.mode.trim() ? raw.mode.trim() : (template.mode || 'cycles_matrix'),
    sheets: normalizedSheets,
    columns: raw.columns && typeof raw.columns === 'object' ? { ...template.columns, ...raw.columns } : { ...(template.columns || { materia: 1, filtro: 2, bloco: 3 }) },
    cycles: Array.isArray(raw.cycles) && raw.cycles.length > 0 ? raw.cycles : (template.cycles || []),
    studyGoal: { ...(template.studyGoal || { startDate: '2026-12-28', targetWeeks: 16, daysPerWeek: 6, hoursPerDay: 3 }), ...(raw.studyGoal || {}) },
    thresholds: { ...(template.thresholds || { excellent: 90, attention: 80, doubtRateAlert: 12, reviewDaysWarning: 30, reviewDaysUrgent: 60 }), ...(raw.thresholds || {}) },
    apiBase: (typeof raw.apiBase === 'string' && raw.apiBase.trim()) || template.apiBase || '/api',
    appsScriptUrl: typeof raw.appsScriptUrl === 'string' ? raw.appsScriptUrl.trim() : ''
  };

  return { ok: true, profile };
}

export function saveCustomProfile(profile) {
  const custom = loadCustomProfiles();
  custom[profile.id] = profile;
  localStorage.setItem(CUSTOM_PROFILES_KEY, JSON.stringify(custom));
  if (window.ESTUDO_ALL_PROFILES) {
    window.ESTUDO_ALL_PROFILES[profile.id] = profile;
  }
  const session = window.ESTUDO_STUDENT_SESSION;
  const isAllowed = !session || (Array.isArray(session.allowedProfiles) && session.allowedProfiles.includes(profile.id));
  if (window.ESTUDO_PROFILES && isAllowed) {
    window.ESTUDO_PROFILES[profile.id] = profile;
  }
  return custom;
}

export function removeCustomProfile(id) {
  if (BUILTIN_PROFILE_IDS.has(id)) return false;
  const custom = loadCustomProfiles();
  if (!(id in custom)) return false;
  delete custom[id];
  localStorage.setItem(CUSTOM_PROFILES_KEY, JSON.stringify(custom));
  if (window.ESTUDO_ALL_PROFILES) {
    delete window.ESTUDO_ALL_PROFILES[id];
  }
  if (window.ESTUDO_PROFILES) {
    delete window.ESTUDO_PROFILES[id];
  }
  try {
    if (localStorage.getItem(ACTIVE_PROFILE_KEY) === id) {
      const fallback = window.ESTUDO_STUDENT_SESSION?.defaultProfile || 'trt-rs';
      localStorage.setItem(ACTIVE_PROFILE_KEY, fallback);
    }
  } catch {
    // ignore
  }
  return true;
}

export function setActiveProfile(id) {
  localStorage.setItem(ACTIVE_PROFILE_KEY, id);
}

/* ==================== Leitura e escrita na planilha ==================== */

function buildGidsParam(config) {
  const sheets = config?.sheets || {};
  const pairs = [];
  for (const [key, def] of Object.entries(sheets)) {
    if (key === 'dashboard') continue;
    if (def && Number.isInteger(Number(def.gid))) {
      pairs.push(`${key}:${Number(def.gid)}`);
    }
  }
  return pairs.join(',');
}

/**
 * Busca todas as abas via /api/sheets (Vercel Function, zero CORS) com fallback automático para CSV direto.
 */
export async function fetchAllSheetTabs(
  config,
  { allowDirectFallback = true, hideSpreadsheetIdForBuiltin = false } = {}
) {
  const gidsParam = buildGidsParam(config);
  const qs = new URLSearchParams();
  const omitSpreadsheetId = hideSpreadsheetIdForBuiltin && isBuiltinProfile(config?.id);
  if (!omitSpreadsheetId && config.spreadsheetId) {
    qs.set('spreadsheetId', config.spreadsheetId);
  }
  if (gidsParam) qs.set('gids', gidsParam);
  if (config.id) qs.set('profileId', config.id);
  const apiUrl = `${config.apiBase || '/api'}/sheets?${qs.toString()}`;

  const headers = {};
  if (config.studentToken) {
    headers['X-Student-Token'] = config.studentToken;
  }

  let apiError = null;
  let serverMeta = null;

  try {
    const res = await fetch(apiUrl, { cache: 'no-store', headers });
    const json = await res.json().catch(() => null);
    if (json && typeof json === 'object') {
      if (typeof json.writeConfigured === 'boolean') {
        serverMeta = {
          writeConfiguredServer: Boolean(json.writeConfigured),
          writeModeServer: json.writeMode || 'client_or_local'
        };
      }
      if (res.ok && json.ok && json.tabs) {
        return {
          source: 'api',
          fetchedAt: json.fetchedAt,
          writeConfiguredServer: Boolean(json.writeConfigured),
          writeModeServer: json.writeMode || 'client_or_local',
          tabs: json.tabs
        };
      }
      if (json.error) {
        apiError = json.error;
      }
    }
  } catch {
    // Fallback para CSV direto apenas quando autorizado (modo admin)
  }

  // Alunos nunca fazem requisição direta a docs.google.com/spreadsheets
  if (!allowDirectFallback) {
    const err = new Error(
      apiError ||
        'Não foi possível carregar os dados do curso no servidor. Verifique sua conexão e tente novamente.'
    );
    if (serverMeta) {
      err.writeConfiguredServer = serverMeta.writeConfiguredServer;
      err.writeModeServer = serverMeta.writeModeServer;
    }
    throw err;
  }

  // Fallback direto (exclusivo para Admin): tenta export CSV por GID e gviz/tq para Registro
  const tabKeys = Object.keys(config.sheets || {}).filter((k) => k !== 'dashboard');
  const tabs = {};
  await Promise.all(
    tabKeys.map(async (k) => {
      const sheetDef = config.sheets[k];
      if (!sheetDef || sheetDef.gid === undefined) return;
      try {
        const res = await fetch(config.exportCsvUrl(sheetDef.gid), { cache: 'no-store' });
        if (res.ok) {
          const text = await res.text();
          if (!/^\s*<(?:!doctype\s+html|html)\b/i.test(text)) {
            tabs[k] = text;
          }
        }
      } catch {
        if (k === 'registro') {
          try {
            const res = await fetch(config.csvUrl, { cache: 'no-store' });
            if (res.ok) {
              const text = await res.text();
              if (!/^\s*<(?:!doctype\s+html|html)\b/i.test(text)) {
                tabs[k] = text;
              }
            }
          } catch {
            // ignore
          }
        }
      }
    })
  );

  if (!tabs.registro) {
    const err = new Error(
      apiError ||
        'Não foi possível carregar os dados da planilha. Verifique sua conexão, o ID da planilha ou as permissões de compartilhamento.'
    );
    if (serverMeta) {
      err.writeConfiguredServer = serverMeta.writeConfiguredServer;
      err.writeModeServer = serverMeta.writeModeServer;
    }
    throw err;
  }

  return {
    source: 'direct_csv',
    fetchedAt: new Date().toISOString(),
    writeConfiguredServer: serverMeta?.writeConfiguredServer || false,
    writeModeServer: serverMeta?.writeModeServer || 'client_or_local',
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
    profileId: config.id || '',
    studentToken: config.studentToken || '',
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
      profileId: config.id || '',
      studentToken: config.studentToken || '',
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

/* ==================== Disparo de E-mails & Nova Planilha ==================== */

function emailPrefsKey(id) {
  return `estudo_email_${id}`;
}

export const DEFAULT_EMAIL_PREFS = {
  emailTo: '',
  schedule: 'study_days', // 'daily' | 'study_days' | 'weekdays' | 'weekly' | 'off'
  hour: 7,
  weekday: 'SUNDAY',
  studyDays: [1, 2, 3, 4, 5, 6],
  enabled: true,
  syncedRemote: false
};

export function loadEmailPrefs(profileId = getActiveProfileId()) {
  try {
    const raw = localStorage.getItem(emailPrefsKey(profileId));
    const parsed = raw ? JSON.parse(raw) : {};
    return {
      ...DEFAULT_EMAIL_PREFS,
      ...parsed,
      studyDays: Array.isArray(parsed.studyDays) && parsed.studyDays.length > 0
        ? parsed.studyDays
        : DEFAULT_EMAIL_PREFS.studyDays
    };
  } catch {
    return { ...DEFAULT_EMAIL_PREFS };
  }
}

export function saveEmailPrefs(partial, profileId = getActiveProfileId()) {
  const next = { ...loadEmailPrefs(profileId), ...partial };
  localStorage.setItem(emailPrefsKey(profileId), JSON.stringify(next));
  return next;
}

export async function callAppsScriptAction(action, extraPayload, config, settings) {
  const res = await fetch(`${config.apiBase || '/api'}/write`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action,
      profileId: config.id || '',
      studentToken: config.studentToken || '',
      spreadsheetId: config.spreadsheetId,
      appsScriptUrl: settings?.appsScriptUrl || '',
      secret: settings?.secret || '',
      ...extraPayload
    })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    const err = new Error(data.error || `Erro HTTP ${res.status}`);
    err.code = data.code || '';
    throw err;
  }
  return data;
}

export async function authenticateStudentToken(studentToken, config, settings) {
  return callAppsScriptAction('authStudent', { studentToken: String(studentToken || '').trim() }, config, settings);
}

export async function configureRemoteEmail(emailConfig, config, settings, adminAuth = {}) {
  return callAppsScriptAction(
    'configureEmail',
    {
      emailConfig,
      studentToken: '',
      idToken: adminAuth?.idToken || '',
      adminEmail: adminAuth?.adminEmail || '',
      adminUid: adminAuth?.adminUid || ''
    },
    config,
    settings
  );
}

export async function sendEmailReportNow(emailConfig, config, settings, adminAuth = {}) {
  return callAppsScriptAction(
    'sendEmailNow',
    {
      emailConfig,
      studentToken: '',
      idToken: adminAuth?.idToken || '',
      adminEmail: adminAuth?.adminEmail || '',
      adminUid: adminAuth?.adminUid || ''
    },
    config,
    settings
  );
}

export async function createRemoteSpreadsheet(spec, config, settings) {
  const payload = {
    action: 'createStudy',
    profileId: spec.profileId || config.id || '',
    studentToken: config.studentToken || '',
    spreadsheetId: config.spreadsheetId,
    templateSpreadsheetId: spec.templateSpreadsheetId || config.spreadsheetId,
    secret: settings?.secret || '',
    spec
  };

  const scriptUrl = (settings?.appsScriptUrl || '').trim();
  const targetUrl = scriptUrl || `${config.apiBase || '/api'}/write`;

  const res = await fetch(targetUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    redirect: 'follow',
    body: JSON.stringify(payload)
  });

  const rawText = await res.text();
  let data = {};
  try {
    data = JSON.parse(rawText);
  } catch {
    throw new Error(
      res.ok
        ? 'O Apps Script não retornou JSON válido. Verifique se a versão atualizada está implantada como App da Web com acesso "Qualquer pessoa".'
        : `Erro HTTP ${res.status} ao criar planilha.`
    );
  }

  if (!res.ok || data.ok === false) {
    const err = new Error(data.error || `Erro HTTP ${res.status}`);
    err.code = data.code || '';
    throw err;
  }
  return data;
}

export async function parseEditalPdfFile(file, config) {
  const apiUrl = `${config?.apiBase || '/api'}/parse-edital`;
  const arrayBuf = await file.arrayBuffer();
  const res = await fetch(apiUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/pdf' },
    body: arrayBuf
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || `Erro HTTP ${res.status} ao ler o PDF.`);
  }
  return data;
}

export async function parseEditalTextRemote(text, config) {
  const apiUrl = `${config?.apiBase || '/api'}/parse-edital`;
  const res = await fetch(apiUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || `Erro HTTP ${res.status} ao analisar o texto.`);
  }
  return data;
}

/* ==================== Log Diário de Horas (espelho local + Apps Script) ==================== */

function hoursLogKey(id) {
  return `estudo_hours_log_${id}`;
}

function normalizeHoursDateClient(rawDate) {
  const str = String(rawDate || '').trim();
  const iso = str.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) {
    return { iso: `${iso[1]}-${iso[2]}-${iso[3]}`, br: `${iso[3]}/${iso[2]}/${iso[1]}` };
  }
  const br = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (br) {
    const yyyy = br[3].length === 2 ? String(2000 + Number(br[3])) : br[3];
    const mm = String(Number(br[2])).padStart(2, '0');
    const dd = String(Number(br[1])).padStart(2, '0');
    return { iso: `${yyyy}-${mm}-${dd}`, br: `${dd}/${mm}/${yyyy}` };
  }
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return { iso: `${y}-${m}-${d}`, br: `${d}/${m}/${y}` };
}

export function normalizeHoursLogEntry(raw = {}) {
  const dt = normalizeHoursDateClient(raw.date || raw.dateBR || raw.data || '');
  let minutos = Number(raw.minutos);
  let horas = Number(raw.horas);
  if (!Number.isFinite(minutos) || minutos <= 0) {
    minutos = Number.isFinite(horas) && horas > 0 ? Math.round(horas * 60) : 0;
  } else {
    minutos = Math.round(minutos);
  }
  if (!Number.isFinite(horas) || horas <= 0) {
    horas = minutos > 0 ? Math.round((minutos / 60) * 100) / 100 : 0;
  } else {
    horas = Math.round(horas * 100) / 100;
  }

  const criadoEm = String(raw.criadoEm || new Date().toISOString()).trim();
  return {
    rowNumber: Number.isInteger(Number(raw.rowNumber)) && Number(raw.rowNumber) >= 2 ? Number(raw.rowNumber) : null,
    date: dt.iso,
    dateBR: dt.br,
    materia: String(raw.materia || 'Geral').trim(),
    conteudo: String(raw.conteudo || raw.conteudoTrabalhado || '').trim(),
    tipo: String(raw.tipo || 'Teoria/PDF').trim() || 'Teoria/PDF',
    minutos,
    horas,
    observacao: String(raw.observacao || '').trim(),
    criadoEm,
    pendingSync: Boolean(raw.pendingSync)
  };
}

export function loadHoursLogLocal(profileId = getActiveProfileId()) {
  try {
    const raw = localStorage.getItem(hoursLogKey(profileId));
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed.map(normalizeHoursLogEntry).filter((e) => e.minutos > 0);
  } catch {
    return [];
  }
}

export function saveHoursLogLocal(entries, profileId = getActiveProfileId()) {
  const normalized = (Array.isArray(entries) ? entries : [])
    .map(normalizeHoursLogEntry)
    .filter((e) => e.minutos > 0);
  try {
    localStorage.setItem(hoursLogKey(profileId), JSON.stringify(normalized));
  } catch {
    // ignore quota errors
  }
  return normalized;
}

export function mergeHoursLogEntries(remoteEntries, localEntries) {
  const remoteNorm = (Array.isArray(remoteEntries) ? remoteEntries : [])
    .map((e) => normalizeHoursLogEntry({ ...e, pendingSync: false }))
    .filter((e) => e.minutos > 0);

  const remoteKeys = new Set(
    remoteNorm.map((e) => e.criadoEm || `${e.date}|${e.materia}|${e.conteudo}|${e.minutos}`)
  );

  const localPending = (Array.isArray(localEntries) ? localEntries : [])
    .map(normalizeHoursLogEntry)
    .filter((e) => {
      if (!e.pendingSync || e.minutos <= 0) return false;
      const k = e.criadoEm || `${e.date}|${e.materia}|${e.conteudo}|${e.minutos}`;
      return !remoteKeys.has(k);
    });

  return [...remoteNorm, ...localPending];
}

export async function fetchRemoteHoursLog(config, settings) {
  const scriptUrl = (settings?.appsScriptUrl || '').trim();
  if (scriptUrl) {
    const qs = new URLSearchParams({
      action: 'hoursLog',
      spreadsheetId: config.spreadsheetId
    });
    if (config.id) qs.set('profileId', config.id);
    if (config.studentToken) qs.set('studentToken', config.studentToken);
    if (settings?.secret) qs.set('secret', settings.secret);

    const res = await fetch(`${scriptUrl}?${qs.toString()}`, {
      method: 'GET',
      redirect: 'follow',
      cache: 'no-store'
    });
    const text = await res.text();
    const data = JSON.parse(text);
    if (!res.ok || data.ok === false) {
      throw new Error(data.error || `Erro HTTP ${res.status} ao buscar Log de Horas`);
    }
    return (data.entries || []).map((e) => normalizeHoursLogEntry({ ...e, pendingSync: false }));
  }

  const res = await fetch(`${config.apiBase || '/api'}/write`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      action: 'hoursLog',
      profileId: config.id || '',
      studentToken: config.studentToken || '',
      spreadsheetId: config.spreadsheetId,
      secret: settings?.secret || ''
    })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    const err = new Error(data.error || `Erro HTTP ${res.status} ao buscar Log de Horas`);
    err.code = data.code || '';
    throw err;
  }
  return (data.entries || []).map((e) => normalizeHoursLogEntry({ ...e, pendingSync: false }));
}

export async function postRemoteHoursLog(entry, config, settings) {
  const payload = {
    action: 'logHours',
    profileId: config.id || '',
    studentToken: config.studentToken || '',
    spreadsheetId: config.spreadsheetId,
    secret: settings?.secret || '',
    entry
  };

  const scriptUrl = (settings?.appsScriptUrl || '').trim();
  const targetUrl = scriptUrl || `${config.apiBase || '/api'}/write`;

  const res = await fetch(targetUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    redirect: 'follow',
    body: JSON.stringify(payload)
  });

  const rawText = await res.text();
  let data = {};
  try {
    data = JSON.parse(rawText);
  } catch {
    throw new Error(
      res.ok
        ? 'O Apps Script não retornou JSON válido. Verifique se a versão v4 do Code.gs está implantada.'
        : `Erro HTTP ${res.status} ao salvar horas.`
    );
  }

  if (!res.ok || data.ok === false) {
    const err = new Error(data.error || `Erro HTTP ${res.status} ao salvar horas.`);
    err.code = data.code || '';
    throw err;
  }
  return data;
}

export async function deleteRemoteHoursLog(entry, config, settings) {
  const payload = {
    action: 'deleteHoursLog',
    profileId: config.id || '',
    studentToken: config.studentToken || '',
    spreadsheetId: config.spreadsheetId,
    secret: settings?.secret || '',
    rowNumber: entry.rowNumber || 0,
    criadoEm: entry.criadoEm || ''
  };

  const scriptUrl = (settings?.appsScriptUrl || '').trim();
  const targetUrl = scriptUrl || `${config.apiBase || '/api'}/write`;

  const res = await fetch(targetUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    redirect: 'follow',
    body: JSON.stringify(payload)
  });

  const rawText = await res.text();
  let data = {};
  try {
    data = JSON.parse(rawText);
  } catch {
    throw new Error(
      res.ok
        ? 'O Apps Script não retornou JSON válido ao excluir lançamento.'
        : `Erro HTTP ${res.status} ao excluir lançamento.`
    );
  }

  if (!res.ok || data.ok === false) {
    const err = new Error(data.error || `Erro HTTP ${res.status} ao excluir lançamento.`);
    err.code = data.code || '';
    throw err;
  }
  return data;
}

/* ==================== Editor de Edital / Cronograma (Apps Script + fallback local) ==================== */

function syllabusOpsKey(id) {
  return `estudo_syllabus_ops_${id}`;
}

function syllabusDraftKey(id) {
  return `estudo_syllabus_draft_${id}`;
}

export function loadPendingSyllabusOps(profileId = getActiveProfileId()) {
  try {
    const raw = localStorage.getItem(syllabusOpsKey(profileId));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function savePendingSyllabusOps(ops, profileId = getActiveProfileId()) {
  const list = Array.isArray(ops) ? ops : [];
  try {
    localStorage.setItem(syllabusOpsKey(profileId), JSON.stringify(list));
  } catch {
    // ignore storage quota errors
  }
  return list;
}

export function enqueuePendingSyllabusOp(op, profileId = getActiveProfileId()) {
  const current = loadPendingSyllabusOps(profileId);
  const next = [
    ...current,
    {
      id: op.id || `syl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      action: op.action,
      payload: op.payload || {},
      label: op.label || op.action,
      savedAt: new Date().toISOString()
    }
  ];
  return savePendingSyllabusOps(next, profileId);
}

export function removePendingSyllabusOp(id, profileId = getActiveProfileId()) {
  const current = loadPendingSyllabusOps(profileId);
  return savePendingSyllabusOps(
    current.filter((o) => o.id !== id),
    profileId
  );
}

export function clearPendingSyllabusOps(profileId = getActiveProfileId()) {
  return savePendingSyllabusOps([], profileId);
}

export function isSyllabusNotFoundError(err) {
  if (!err) return false;
  if (err.code === 'NOT_FOUND') return true;
  const msg = String(err.message || err || '');
  return /(item\s+n[aã]o\s+encontrad[oa]|nenhum\s+item\s+correspondente\s+encontrad[oa])/i.test(msg);
}

export function loadSyllabusDraft(profileId = getActiveProfileId()) {
  try {
    return localStorage.getItem(syllabusDraftKey(profileId)) || '';
  } catch {
    return '';
  }
}

export function saveSyllabusDraft(text, profileId = getActiveProfileId()) {
  try {
    if (text) localStorage.setItem(syllabusDraftKey(profileId), text);
    else localStorage.removeItem(syllabusDraftKey(profileId));
  } catch {
    // ignore
  }
}

/**
 * Envia uma ação do Editor de Edital (addSyllabusItems, renameSyllabusItem, deleteSyllabusItem, syncSyllabus)
 * via POST com Content-Type: text/plain;charset=utf-8 para o Apps Script (ou proxy /api/write).
 */
export async function callSyllabusAction(action, extraPayload, config, settings) {
  const payload = {
    action,
    profileId: config.id || '',
    studentToken: config.studentToken || '',
    spreadsheetId: config.spreadsheetId,
    sheetName: config.sheetName || 'Registro de Questões',
    secret: settings?.secret || '',
    ...extraPayload
  };

  const scriptUrl = (settings?.appsScriptUrl || '').trim();
  const targetUrl = scriptUrl || `${config.apiBase || '/api'}/write`;

  const res = await fetch(targetUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    redirect: 'follow',
    body: JSON.stringify(payload)
  });

  const rawText = await res.text();
  let data = {};
  try {
    data = JSON.parse(rawText);
  } catch {
    throw new Error(
      res.ok
        ? 'O Apps Script não retornou JSON válido. Verifique se a versão v6 do Code.gs está implantada.'
        : `Erro HTTP ${res.status} ao atualizar edital.`
    );
  }

  // Preserva retorno estruturado HAS_HISTORY para confirmação interativa no modal
  if (data.ok === false && data.code === 'HAS_HISTORY') {
    return data;
  }

  if (!res.ok || data.ok === false) {
    const msg = data.error || `Erro HTTP ${res.status} ao atualizar edital.`;
    const err = new Error(msg);
    err.code =
      data.code ||
      (/(item\s+n[aã]o\s+encontrad[oa]|nenhum\s+item\s+correspondente\s+encontrad[oa])/i.test(msg)
        ? 'NOT_FOUND'
        : '');
    err.isAppError = data.ok === false;
    err.httpStatus = res.status;
    throw err;
  }
  return data;
}

/**
 * Envia a configuração de estrutura da planilha (`setSheetStructure`: `enxuto` | `completo` e `blockMinutes`)
 * via POST text/plain para o Apps Script v6 (ou proxy /api/write).
 */
export async function postSheetStructure(extraPayload, config, settings) {
  const payload = {
    action: 'setSheetStructure',
    profileId: config.id || '',
    studentToken: config.studentToken || '',
    spreadsheetId: config.spreadsheetId,
    sheetName: config.sheetName || 'Registro de Questões',
    secret: settings?.secret || '',
    ...extraPayload
  };

  const scriptUrl = (settings?.appsScriptUrl || '').trim();
  const targetUrl = scriptUrl || `${config.apiBase || '/api'}/write`;

  const res = await fetch(targetUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    redirect: 'follow',
    body: JSON.stringify(payload)
  });

  const rawText = await res.text();
  let data = {};
  try {
    data = JSON.parse(rawText);
  } catch {
    throw new Error(
      res.ok
        ? 'O Apps Script não retornou JSON válido. Verifique se a versão v6 do Code.gs está implantada.'
        : `Erro HTTP ${res.status} ao salvar estrutura da planilha.`
    );
  }

  if (data.ok === false && data.code === 'CONFIRM_REDUCE') {
    return data;
  }

  if (!res.ok || data.ok === false) {
    const err = new Error(data.error || `Erro HTTP ${res.status} ao salvar estrutura da planilha.`);
    err.code = data.code || '';
    throw err;
  }
  return data;
}

/**
 * Solicita a criação/atualização da aba "Legenda_Blocos" e nota curta na aba "Início" via Apps Script v6.
 */
export async function postCreateBlocksLegend(config, settings) {
  const payload = {
    action: 'createBlocksLegendSheet',
    profileId: config.id || '',
    studentToken: config.studentToken || '',
    spreadsheetId: config.spreadsheetId,
    secret: settings?.secret || ''
  };

  const scriptUrl = (settings?.appsScriptUrl || '').trim();
  const targetUrl = scriptUrl || `${config.apiBase || '/api'}/write`;

  const res = await fetch(targetUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    redirect: 'follow',
    body: JSON.stringify(payload)
  });

  const rawText = await res.text();
  let data = {};
  try {
    data = JSON.parse(rawText);
  } catch {
    throw new Error(
      res.ok
        ? 'O Apps Script não retornou JSON válido. Atualize o Code.gs para a versão v6.'
        : `Erro HTTP ${res.status} ao criar aba Legenda_Blocos.`
    );
  }

  if (!res.ok || data.ok === false) {
    throw new Error(data.error || `Erro HTTP ${res.status} ao criar aba Legenda_Blocos.`);
  }
  return data;
}

/**
 * Executa diagnóstico de saúde da planilha via Apps Script v7 (ação checkSheetHealth),
 * listando todas as abas e células com erros de fórmula (#ERROR!, #REF!, #DIV/0!, #VALUE!, #N/A).
 */
export async function checkRemoteSheetHealth(config, settings) {
  const payload = {
    action: 'checkSheetHealth',
    profileId: config.id || '',
    studentToken: config.studentToken || '',
    spreadsheetId: config.spreadsheetId,
    sheetName: config.sheetName || 'Registro de Questões',
    secret: settings?.secret || ''
  };

  const scriptUrl = (settings?.appsScriptUrl || '').trim();
  const targetUrl = scriptUrl || `${config.apiBase || '/api'}/write`;

  const res = await fetch(targetUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    redirect: 'follow',
    body: JSON.stringify(payload)
  });

  const rawText = await res.text();
  let data = {};
  try {
    data = JSON.parse(rawText);
  } catch {
    throw new Error(
      res.ok
        ? 'O Apps Script não retornou JSON válido. Atualize o Code.gs para a versão v7.'
        : `Erro HTTP ${res.status} ao verificar saúde da planilha.`
    );
  }

  if (!res.ok || data.ok === false || typeof data.sheetsScanned !== 'number') {
    const err = new Error(
      data.error ||
        'A implantação atual do Apps Script ainda não suporta checkSheetHealth (atualize para a versão v7).'
    );
    err.unsupportedAction = typeof data.sheetsScanned !== 'number' && !data.error;
    throw err;
  }
  return data;
}

/**
 * Executa reparo seguro de fórmulas em F:BV, limpeza de cabeçalhos órfãos e ressincronização
 * de "Controle por Bloco", gráficos e totais via Apps Script v7 (ação repairSheetHealth).
 */
export async function repairRemoteSheetHealth(config, settings, extraPayload = {}) {
  const payload = {
    action: 'repairSheetHealth',
    profileId: config.id || '',
    studentToken: config.studentToken || '',
    spreadsheetId: config.spreadsheetId,
    sheetName: config.sheetName || 'Registro de Questões',
    secret: settings?.secret || '',
    ...extraPayload
  };

  const scriptUrl = (settings?.appsScriptUrl || '').trim();
  const targetUrl = scriptUrl || `${config.apiBase || '/api'}/write`;

  const res = await fetch(targetUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    redirect: 'follow',
    body: JSON.stringify(payload)
  });

  const rawText = await res.text();
  let data = {};
  try {
    data = JSON.parse(rawText);
  } catch {
    throw new Error(
      res.ok
        ? 'O Apps Script não retornou JSON válido. Atualize o Code.gs para a versão v7.'
        : `Erro HTTP ${res.status} ao reparar fórmulas da planilha.`
    );
  }

  if (!res.ok || data.ok === false) {
    throw new Error(data.error || `Erro HTTP ${res.status} ao reparar fórmulas da planilha.`);
  }
  return data;
}

export async function fetchRemotePdfChecklist(config, settings) {
  const scriptUrl = (settings?.appsScriptUrl || '').trim();
  const payload = {
    action: 'pdfChecklist',
    profileId: config.id || '',
    studentToken: config.studentToken || '',
    spreadsheetId: config.spreadsheetId,
    secret: settings?.secret || ''
  };

  const targetUrl = scriptUrl || `${config.apiBase || '/api'}/write`;
  const res = await fetch(targetUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    redirect: 'follow',
    body: JSON.stringify(payload)
  });

  const rawText = await res.text();
  let data = {};
  try {
    data = JSON.parse(rawText);
  } catch {
    throw new Error('Apps Script não retornou JSON para Conferencia_PDF.');
  }

  if (!res.ok || data.ok === false) {
    throw new Error(data.error || `Erro HTTP ${res.status} ao carregar Conferencia_PDF.`);
  }
  return Array.isArray(data.entries) ? data.entries : [];
}

export async function postRemotePdfChecklist(record, config, settings) {
  const scriptUrl = (settings?.appsScriptUrl || '').trim();
  const payload = {
    action: 'savePdfChecklist',
    profileId: config.id || '',
    studentToken: config.studentToken || '',
    spreadsheetId: config.spreadsheetId,
    secret: settings?.secret || '',
    pdfCheck: record
  };

  const targetUrl = scriptUrl || `${config.apiBase || '/api'}/write`;
  const res = await fetch(targetUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    redirect: 'follow',
    body: JSON.stringify(payload)
  });

  const rawText = await res.text();
  let data = {};
  try {
    data = JSON.parse(rawText);
  } catch {
    throw new Error(
      res.ok
        ? 'O Apps Script não retornou JSON válido. Atualize o Code.gs para a versão v8.'
        : `Erro HTTP ${res.status} ao salvar conferência de PDF.`
    );
  }

  if (!res.ok || data.ok === false) {
    throw new Error(data.error || `Erro HTTP ${res.status} ao salvar conferência de PDF.`);
  }
  return data;
}

/* ==================== Prioridades & Origem do Edital (aba Prioridades_Edital) ==================== */

export async function fetchRemoteSyllabusMeta(config, settings) {
  const scriptUrl = (settings?.appsScriptUrl || '').trim();
  const payload = {
    action: 'syllabusMeta',
    profileId: config.id || '',
    studentToken: config.studentToken || '',
    spreadsheetId: config.spreadsheetId,
    secret: settings?.secret || ''
  };

  let res;
  if (scriptUrl) {
    res = await fetch(scriptUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      redirect: 'follow',
      body: JSON.stringify(payload)
    });
  } else {
    res = await fetch(`${config.apiBase || '/api'}/write`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
  }

  const rawText = await res.text();
  let data = {};
  try {
    data = JSON.parse(rawText);
  } catch {
    throw new Error('Apps Script não retornou JSON para Prioridades_Edital.');
  }

  if (!res.ok || data.ok === false) {
    throw new Error(data.error || `Erro HTTP ${res.status} ao carregar Prioridades_Edital.`);
  }
  return Array.isArray(data.entries) ? data.entries : [];
}

export async function postRemoteSyllabusMeta(entries = [], config, settings) {
  const scriptUrl = (settings?.appsScriptUrl || '').trim();
  const payload = {
    action: 'saveSyllabusMeta',
    profileId: config.id || '',
    studentToken: config.studentToken || '',
    spreadsheetId: config.spreadsheetId,
    secret: settings?.secret || '',
    metaEntries: Array.isArray(entries) ? entries : []
  };

  const targetUrl = scriptUrl || `${config.apiBase || '/api'}/write`;
  const res = await fetch(targetUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    redirect: 'follow',
    body: JSON.stringify(payload)
  });

  const rawText = await res.text();
  let data = {};
  try {
    data = JSON.parse(rawText);
  } catch {
    throw new Error(
      res.ok
        ? 'O Apps Script não retornou JSON válido. Atualize o Code.gs para v10.'
        : `Erro HTTP ${res.status} ao salvar prioridades do edital.`
    );
  }

  if (!res.ok || data.ok === false) {
    throw new Error(data.error || `Erro HTTP ${res.status} ao salvar prioridades do edital.`);
  }
  return data;
}

/**
 * Carrega os itens da aba "Registro de Questões" de outro perfil salvo para uso
 * no Comparador de Editais (somente leitura via /api/sheets ou fallback direto).
 */
export async function fetchProfileItemsForCompare(profileCfg, fetchOptions = {}) {
  if (!profileCfg?.spreadsheetId && !isBuiltinProfile(profileCfg?.id)) {
    throw new Error('Perfil selecionado não possui fonte de dados configurada.');
  }
  const { parseRegistro } = await import('./parser.js');
  const tempCfg = {
    ...profileCfg,
    apiBase: profileCfg.apiBase || '/api',
    sheetName: profileCfg.sheetName || profileCfg.sheets?.registro?.name || 'Registro de Questões',
    sheets: {
      registro: profileCfg.sheets?.registro || { name: 'Registro de Questões', gid: 2138506666 }
    }
  };
  const res = await fetchAllSheetTabs(tempCfg, fetchOptions);
  const items = parseRegistro(res.tabs?.registro || '', tempCfg);
  return items.map((it) => {
    const cycleValues = Object.values(it.cycles || {});
    let seguros = 0;
    let duvidas = 0;
    let erros = 0;
    let total = 0;
    for (const c of cycleValues) {
      seguros += Number(c.seguros) || 0;
      duvidas += Number(c.duvidas) || 0;
      erros += Number(c.erros) || 0;
      total += Number(c.total) || 0;
    }
    const acertos = seguros + duvidas;
    return {
      ...it,
      cycleCount: cycleValues.length,
      totals: {
        seguros,
        duvidas,
        erros,
        total,
        aproveitamento: total > 0 ? (acertos / total) * 100 : null
      }
    };
  });
}

function customScheduleKey(uid, profileId) {
  return `estudo_custom_schedule_${String(uid || 'local').trim()}_${String(profileId || getActiveProfileId()).trim()}`;
}

export function loadCustomScheduleLocal(uid, profileId = getActiveProfileId()) {
  try {
    const raw = localStorage.getItem(customScheduleKey(uid, profileId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCustomScheduleLocal(uid, profileId = getActiveProfileId(), items = []) {
  const list = Array.isArray(items) ? items : [];
  try {
    localStorage.setItem(customScheduleKey(uid, profileId), JSON.stringify(list));
  } catch {
    // ignore storage quota errors
  }
  return list;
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
    `registro-questoes-${getActiveProfileId()}-${new Date().toISOString().slice(0, 10)}.csv`,
    '\uFEFF' + lines.join('\n'),
    'text/csv;charset=utf-8'
  );
}
