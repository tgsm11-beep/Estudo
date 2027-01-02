/**
 * Integração Firebase Authentication (e-mail/senha) + Cloud Firestore
 * para vínculo de permissões e isolamento de cursos por aluno.
 *
 * Coleções Firestore utilizadas:
 *  - student_permissions/{uid}         : permissão ativa vinculada ao UID do Firebase Auth
 *  - student_invites/{emailLower}      : vínculo pré-cadastrado por e-mail (resgatado no 1º login)
 *  - student_state/{uid}/profiles/{id} : preferências em nuvem isoladas por aluno e perfil
 */

const FIREBASE_SDK_VERSION = '11.6.1';

export const DEFAULT_FIREBASE_CONFIG = {
  apiKey: 'AIzaSyBfS8jBEIkAiGPc7pEDL8JWJy_SaHqOz8A',
  authDomain: 'estudo-aprovacao.firebaseapp.com',
  projectId: 'estudo-aprovacao',
  storageBucket: 'estudo-aprovacao.firebasestorage.app',
  messagingSenderId: '527493427075',
  appId: '1:527493427075:web:abadf7d502b75a208910b6',
  measurementId: 'G-0SXNL4YMFY'
};

export const ADMIN_UID = '8TFYrtoiKmhuzUx6TjAM2GoC3gW2';
export const ADMIN_EMAIL = 'tgsm11@gmail.com';

export function isAuthorizedAdmin(user, permission = null) {
  if (!user) return false;
  const uid = String(user.uid || user.firebaseUid || '').trim();
  const email = String(user.email || '').trim().toLowerCase();
  if (uid !== ADMIN_UID || email !== ADMIN_EMAIL) return false;
  if (permission) {
    return permission.active !== false && permission.role === 'admin';
  }
  return true;
}

export const FIRESTORE_COLLECTIONS = {
  permissions: 'student_permissions',
  invites: 'student_invites',
  studentState: 'student_state',
  schedules: 'student_schedules'
};

let sdkOverrideForTests = null;
let initPromise = null;

/**
 * Permite injetar mocks do SDK Firebase em testes unitários Node.js.
 */
export function _setFirebaseSdkForTests(mockBundle) {
  sdkOverrideForTests = mockBundle || null;
  initPromise = null;
}

export function getFirebaseConfig() {
  if (typeof window !== 'undefined' && window.ESTUDO_FIREBASE_CONFIG?.apiKey) {
    return window.ESTUDO_FIREBASE_CONFIG;
  }
  return DEFAULT_FIREBASE_CONFIG;
}

async function loadFirebaseModules() {
  if (sdkOverrideForTests) return sdkOverrideForTests;
  const base = `https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}`;
  const [appMod, authMod, fsMod] = await Promise.all([
    import(`${base}/firebase-app.js`),
    import(`${base}/firebase-auth.js`),
    import(`${base}/firebase-firestore.js`)
  ]);
  return { appMod, authMod, fsMod };
}

export async function initFirebase() {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    const cfg = getFirebaseConfig();
    if (!cfg || !cfg.apiKey || !cfg.projectId) {
      throw new Error('Configuração Firebase ausente.');
    }
    const { appMod, authMod, fsMod } = await loadFirebaseModules();
    const existing = typeof appMod.getApps === 'function' ? appMod.getApps() : [];
    const app = existing.length > 0 ? existing[0] : appMod.initializeApp(cfg);
    const auth = authMod.getAuth(app);
    const db = fsMod.getFirestore(app);
    return { app, auth, db, authMod, fsMod, config: cfg };
  })().catch((err) => {
    initPromise = null;
    throw err;
  });
  return initPromise;
}

export function mapFirebaseAuthError(err) {
  const code = String(err?.code || '').trim().toLowerCase();
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return 'E-mail ou senha incorretos. Verifique os dados e tente novamente.';
  }
  if (code === 'auth/invalid-email') {
    return 'Formato de e-mail inválido.';
  }
  if (code === 'auth/email-already-in-use') {
    return 'Este e-mail já está cadastrado. Use a aba "Entrar" ou recupere sua senha.';
  }
  if (code === 'auth/weak-password') {
    return 'A senha precisa ter pelo menos 6 caracteres.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Muitas tentativas seguidas. Aguarde alguns instantes antes de tentar novamente.';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'Este método de login ainda não foi ativado no Firebase Console (Authentication → Sign-in method).';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'Este domínio não está autorizado no Firebase Console (Authentication → Settings → Authorized domains).';
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'Janela de login do Google fechada antes da conclusão. Tente novamente.';
  }
  if (code === 'auth/popup-blocked') {
    return 'O navegador bloqueou o popup do Google. Redirecionando ou libere popups para este site.';
  }
  if (code === 'auth/account-exists-with-different-credential') {
    return 'Já existe uma conta com este e-mail usando outro método de login (ex.: e-mail e senha).';
  }
  if (code === 'auth/network-request-failed') {
    return 'Falha de rede ao conectar ao Firebase. Verifique sua conexão.';
  }
  if (code === 'permission-denied' || code === 'firestore/permission-denied') {
    return 'Permissão negada no Firestore. Verifique se as regras de segurança (firestore.rules) e o vínculo do aluno estão publicados.';
  }
  if (code === 'unavailable' || code === 'firestore/unavailable') {
    return 'Cloud Firestore indisponível no momento. Tente novamente em instantes.';
  }
  return err instanceof Error ? err.message : String(err || 'Erro ao comunicar com o Firebase.');
}

/**
 * Extrai detalhes técnicos exatos (code/message) do erro Firebase junto da mensagem amigável.
 */
export function formatFirebaseErrorDetail(err) {
  const code = String(err?.code || '').trim();
  const message = String(err?.message || (typeof err === 'string' ? err : '')).trim();
  const friendly = mapFirebaseAuthError(err);
  const rawParts = [];
  if (code) rawParts.push(code);
  if (message && message !== friendly) rawParts.push(message);
  const detail = rawParts.join(' — ');
  const full = detail ? `${friendly} [${detail}]` : friendly;
  return { code, message, friendly, detail, full };
}

/**
 * Normaliza um documento de permissão vindo do Firestore (student_permissions ou student_invites).
 */
export function normalizeFirestorePermissionDoc(raw, fallbackUid = '', fallbackEmail = '') {
  if (!raw || typeof raw !== 'object') return null;

  const uid = String(raw.uid || fallbackUid || '').trim();
  const email = String(raw.email || fallbackEmail || '').trim().toLowerCase();
  const studentName = String(raw.studentName || '').trim().slice(0, 120);
  const isExclusiveAdmin = uid === ADMIN_UID && email === ADMIN_EMAIL;
  const rawRole = String(raw.role || 'student').trim().toLowerCase();
  const role = rawRole === 'admin' && isExclusiveAdmin ? 'admin' : rawRole === 'mentor' ? 'mentor' : 'student';

  const rawAllowed = Array.isArray(raw.allowedProfiles)
    ? raw.allowedProfiles
        .map((id) => String(id || '').trim().toLowerCase())
        .filter(Boolean)
    : [];
  const allowedProfiles = [...new Set(rawAllowed)];

  if (allowedProfiles.length === 0) return null;

  const hasWildcard = isExclusiveAdmin && (allowedProfiles.includes('*') || role === 'admin');
  const rawDefault = String(raw.defaultProfile || '').trim().toLowerCase();
  const defaultProfile =
    rawDefault && (hasWildcard || allowedProfiles.includes(rawDefault))
      ? rawDefault
      : allowedProfiles.find((id) => id !== '*') || 'trt-rs';

  const lockProfile =
    isExclusiveAdmin
      ? false
      : raw.lockProfile !== undefined
        ? Boolean(raw.lockProfile)
        : !hasWildcard && allowedProfiles.length <= 1;

  const active = raw.active !== false;
  const profiles =
    raw.profiles && typeof raw.profiles === 'object' && !Array.isArray(raw.profiles)
      ? raw.profiles
      : {};

  return {
    uid,
    email,
    studentName,
    role,
    allowedProfiles,
    defaultProfile,
    lockProfile,
    active,
    profiles,
    updatedAt: String(raw.updatedAt || '').trim(),
    updatedBy: String(raw.updatedBy || '').trim()
  };
}

/**
 * Converte a permissão normalizada do Firestore em:
 *  - session: objeto compatível com localStorage `estudo_student_session` e `config.js`
 *  - profilesToHydrate: definições de perfis embutidas no Firestore para auto-configuração no dispositivo
 */
export function buildStudentSessionFromPermission(permission, allProfilesMap = {}) {
  if (!permission || !permission.active) {
    return { ok: false, reason: 'inactive', error: 'O acesso deste aluno está desativado no Firestore.' };
  }

  const allProfiles = { ...(allProfilesMap || {}) };
  const profilesToHydrate = [];

  for (const [pKey, pDef] of Object.entries(permission.profiles || {})) {
    if (!pDef || typeof pDef !== 'object') continue;
    const id = String(pDef.id || pKey || '').trim().toLowerCase();
    if (!id || id === 'trt-rs' || id === 'delegado-de-policia' || !pDef.spreadsheetId) continue;
    profilesToHydrate.push({
      ...pDef,
      id,
      studentName: pDef.studentName || permission.studentName || ''
    });
    allProfiles[id] = { ...(allProfiles[id] || {}), ...pDef, id };
  }

  const isExclusiveAdmin =
    permission.uid === ADMIN_UID && permission.email === ADMIN_EMAIL && permission.role === 'admin';
  const isWildcard = isExclusiveAdmin && (permission.role === 'admin' || permission.allowedProfiles.includes('*'));
  const validAllowed = isWildcard
    ? Object.keys(allProfiles)
    : permission.allowedProfiles.filter((id) => Boolean(allProfiles[id]));

  if (validAllowed.length === 0) {
    return {
      ok: false,
      reason: 'no_matching_profiles',
      error: `Nenhum dos perfis autorizados (${permission.allowedProfiles.join(', ')}) possui planilha cadastrada. Peça ao mentor para incluir o spreadsheetId no vínculo.`
    };
  }

  const defaultProfile = validAllowed.includes(permission.defaultProfile)
    ? permission.defaultProfile
    : validAllowed[0];

  const session = {
    authProvider: 'firebase',
    firebaseUid: permission.uid || '',
    studentId: permission.uid || defaultProfile,
    studentName: permission.studentName || '',
    email: permission.email || '',
    role: isExclusiveAdmin ? 'admin' : 'student',
    studentToken: '',
    allowedProfiles: isWildcard ? ['*'] : validAllowed,
    resolvedAllowedProfiles: validAllowed,
    defaultProfile,
    lockProfile: isExclusiveAdmin ? false : Boolean(permission.lockProfile)
  };

  return {
    ok: true,
    session,
    profilesToHydrate
  };
}

/**
 * Monta um snapshot enxuto de um perfil para salvar dentro de `profiles` no Firestore,
 * permitindo que o aluno acesse seu curso automaticamente em qualquer celular/computador.
 */
export function buildCompactProfileSnapshot(profileObj, fallbackStudentName = '') {
  if (!profileObj || !profileObj.id || !profileObj.spreadsheetId) return null;
  const cleanSheets = {};
  for (const [k, def] of Object.entries(profileObj.sheets || {})) {
    if (!def || typeof def !== 'object') continue;
    const gid = Number(def.gid);
    if (!Number.isInteger(gid) || gid < 0) continue;
    cleanSheets[k] = { name: String(def.name || k), gid };
  }
  return {
    id: String(profileObj.id).trim().toLowerCase(),
    studentName: String(profileObj.studentName || fallbackStudentName || '').trim(),
    appTitle: String(profileObj.appTitle || `Painel de Estudo — ${profileObj.id}`).trim(),
    appSubtitle: String(profileObj.appSubtitle || 'Controle de Questões por Ciclo').trim(),
    priorityPreset: String(profileObj.priorityPreset || '').trim(),
    spreadsheetId: String(profileObj.spreadsheetId).trim(),
    sheetName: String(profileObj.sheetName || cleanSheets.registro?.name || 'Registro de Questões').trim(),
    sheets: cleanSheets,
    appsScriptUrl: String(profileObj.appsScriptUrl || '').trim()
  };
}

export async function signInWithEmail(email, password) {
  const { auth, authMod } = await initFirebase();
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail || !password) {
    throw new Error('Informe e-mail e senha para entrar.');
  }
  const cred = await authMod.signInWithEmailAndPassword(auth, cleanEmail, password);
  return cred.user;
}

function isLikelyMobileWebview() {
  if (typeof navigator === 'undefined') return false;
  const ua = String(navigator.userAgent || '');
  return /Android|iPhone|iPad|iPod|Mobile|CriOS|FxiOS|FBAN|FBAV|Instagram|Line/i.test(ua);
}

/**
 * Login com Google via GoogleAuthProvider:
 * usa signInWithPopup por padrão e faz fallback automático para signInWithRedirect
 * quando popups estiverem bloqueados ou não suportados (comum em navegadores mobile).
 */
export async function signInWithGoogle({ preferRedirectOnMobile = false } = {}) {
  const { auth, authMod } = await initFirebase();
  const provider = new authMod.GoogleAuthProvider();
  if (typeof provider.setCustomParameters === 'function') {
    provider.setCustomParameters({ prompt: 'select_account' });
  }

  const shouldFallbackToRedirect = (err) => {
    const code = String(err?.code || '').toLowerCase();
    return (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment' ||
      code === 'auth/web-storage-unsupported' ||
      (isLikelyMobileWebview() && code === 'auth/popup-closed-by-user')
    );
  };

  if (preferRedirectOnMobile && isLikelyMobileWebview() && typeof authMod.signInWithRedirect === 'function') {
    await authMod.signInWithRedirect(auth, provider);
    return { redirected: true, user: null };
  }

  try {
    const cred = await authMod.signInWithPopup(auth, provider);
    return { redirected: false, user: cred?.user || null };
  } catch (err) {
    if (shouldFallbackToRedirect(err) && typeof authMod.signInWithRedirect === 'function') {
      await authMod.signInWithRedirect(auth, provider);
      return { redirected: true, user: null };
    }
    throw err;
  }
}

export async function consumeGoogleRedirectResult() {
  const { auth, authMod } = await initFirebase();
  if (typeof authMod.getRedirectResult !== 'function') return null;
  const res = await authMod.getRedirectResult(auth);
  return res?.user || null;
}

export async function signUpWithEmail(email, password, displayName = '') {
  const { auth, authMod } = await initFirebase();
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail || !password) {
    throw new Error('Informe e-mail e senha para criar sua conta.');
  }
  const cred = await authMod.createUserWithEmailAndPassword(auth, cleanEmail, password);
  const cleanName = String(displayName || '').trim().slice(0, 120);
  if (cleanName && typeof authMod.updateProfile === 'function') {
    await authMod.updateProfile(cred.user, { displayName: cleanName }).catch(() => {});
  }
  return cred.user;
}

export async function sendPasswordReset(email) {
  const { auth, authMod } = await initFirebase();
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail) {
    throw new Error('Informe o e-mail da conta para enviar o link de redefinição.');
  }
  await authMod.sendPasswordResetEmail(auth, cleanEmail);
  return true;
}

export async function signOutFirebase() {
  const { auth, authMod } = await initFirebase();
  await authMod.signOut(auth);
  return true;
}

export async function observeFirebaseAuth(callback) {
  const { auth, authMod } = await initFirebase();
  return authMod.onAuthStateChanged(auth, (user) => {
    callback(user || null);
  });
}

/**
 * Busca a permissão do usuário autenticado em `student_permissions/{uid}`.
 * Se ainda não existir, consulta convite pré-cadastrado em `student_invites/{emailLower}`
 * em modo somente leitura (escritas em `student_permissions` e `student_invites` são exclusivas do Admin).
 */
export async function fetchOrClaimStudentPermission(user) {
  if (!user || !user.uid) {
    return { found: false, uid: '', email: '' };
  }
  const { db, fsMod } = await initFirebase();
  const uid = String(user.uid).trim();
  const emailLower = String(user.email || '').trim().toLowerCase();

  const permRef = fsMod.doc(db, FIRESTORE_COLLECTIONS.permissions, uid);
  const permSnap = await fsMod.getDoc(permRef);

  if (permSnap.exists()) {
    const normalized = normalizeFirestorePermissionDoc(permSnap.data(), uid, emailLower);
    return {
      found: Boolean(normalized),
      permission: normalized,
      claimedFromInvite: false,
      fromInvite: false,
      uid,
      email: emailLower
    };
  }

  if (emailLower) {
    const inviteRef = fsMod.doc(db, FIRESTORE_COLLECTIONS.invites, emailLower);
    const inviteSnap = await fsMod.getDoc(inviteRef);
    if (inviteSnap.exists()) {
      const inviteRaw = inviteSnap.data() || {};
      const inviteNorm = normalizeFirestorePermissionDoc(inviteRaw, uid, emailLower);
      if (inviteNorm) {
        return {
          found: true,
          permission: inviteNorm,
          claimedFromInvite: true,
          fromInvite: true,
          uid,
          email: emailLower
        };
      }
    }
  }

  return {
    found: false,
    permission: null,
    claimedFromInvite: false,
    fromInvite: false,
    uid,
    email: emailLower
  };
}

/**
 * Grava vínculo de permissão no Firestore (exclusivo do Administrador autorizado).
 * - Se `targetType === 'uid'` (ou `uid` informado): grava em `student_permissions/{uid}`.
 * - Se `targetType === 'email'` (pré-cadastro): grava em `student_invites/{emailLower}`.
 */
export async function saveStudentPermissionBinding(input, actorUser = null) {
  if (!isAuthorizedAdmin(actorUser)) {
    throw new Error('Acesso negado: apenas o administrador autorizado (tgsm11@gmail.com) pode gerenciar vínculos no Firestore.');
  }

  const { db, fsMod } = await initFirebase();

  const targetType = input?.targetType === 'uid' ? 'uid' : 'email';
  const uid = String(input?.uid || '').trim();
  const email = String(input?.email || '').trim().toLowerCase();
  const studentName = String(input?.studentName || '').trim().slice(0, 120);
  const rawRole = String(input?.role || 'student').trim().toLowerCase();
  const isTargetAdmin = uid === ADMIN_UID && email === ADMIN_EMAIL;
  const role = rawRole === 'admin' && isTargetAdmin ? 'admin' : rawRole === 'mentor' ? 'mentor' : 'student';
  const allowedProfiles = [
    ...new Set(
      (Array.isArray(input?.allowedProfiles) ? input.allowedProfiles : [])
        .map((id) => String(id || '').trim().toLowerCase())
        .filter(Boolean)
    )
  ];

  const emailRegex = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;
  if (targetType === 'uid' && !uid) {
    throw new Error('Informe o UID do usuário no Firebase Authentication.');
  }
  if (targetType === 'email') {
    if (!email || !emailRegex.test(email)) {
      throw new Error('Informe um e-mail válido para vincular o aluno no Firestore.');
    }
  } else if (email && !emailRegex.test(email)) {
    throw new Error('Formato de e-mail inválido.');
  }
  if (allowedProfiles.length === 0) {
    throw new Error('Selecione ao menos um curso/perfil autorizado.');
  }
  if (targetType === 'email' && rawRole === 'admin') {
    throw new Error('Convites por e-mail aceitam apenas perfil Aluno ou Mentor.');
  }

  const defaultProfile =
    input?.defaultProfile && (allowedProfiles.includes('*') || allowedProfiles.includes(input.defaultProfile))
      ? String(input.defaultProfile).trim().toLowerCase()
      : allowedProfiles.find((id) => id !== '*') || 'trt-rs';

  const lockProfile = role === 'admin' ? false : Boolean(input?.lockProfile);
  const active = input?.active !== false;
  const profiles =
    input?.profiles && typeof input.profiles === 'object' && !Array.isArray(input.profiles)
      ? input.profiles
      : {};

  const nowIso = new Date().toISOString();
  const updatedBy = String(actorUser?.email || actorUser?.uid || '').trim().slice(0, 128);

  if (targetType === 'uid') {
    const docData = {
      uid,
      email,
      studentName,
      role,
      allowedProfiles,
      defaultProfile,
      lockProfile,
      active,
      profiles,
      updatedAt: nowIso,
      updatedBy
    };
    await fsMod.setDoc(fsMod.doc(db, FIRESTORE_COLLECTIONS.permissions, uid), docData);
    return { ok: true, targetType: 'uid', id: uid, record: docData };
  }

  const inviteData = {
    email,
    studentName,
    role,
    allowedProfiles,
    defaultProfile,
    lockProfile,
    active,
    profiles,
    updatedAt: nowIso,
    updatedBy
  };
  await fsMod.setDoc(fsMod.doc(db, FIRESTORE_COLLECTIONS.invites, email), inviteData);
  return { ok: true, targetType: 'email', id: email, record: inviteData };
}

export async function togglePermissionBindingActive(source, docId, nextActive, existingRecord, actorUser = null) {
  if (!isAuthorizedAdmin(actorUser)) {
    throw new Error('Acesso negado: apenas o administrador autorizado (tgsm11@gmail.com) pode ativar ou revogar acessos.');
  }
  const targetType = source === 'invite' ? 'email' : 'uid';
  const rec = existingRecord || {};
  return saveStudentPermissionBinding(
    {
      targetType,
      uid: targetType === 'uid' ? String(docId || rec.uid || '').trim() : '',
      email: targetType === 'email' ? String(docId || rec.email || '').trim().toLowerCase() : String(rec.email || '').trim().toLowerCase(),
      studentName: rec.studentName || '',
      role: rec.role || 'student',
      allowedProfiles: Array.isArray(rec.allowedProfiles) ? rec.allowedProfiles : [],
      defaultProfile: rec.defaultProfile || '',
      lockProfile: Boolean(rec.lockProfile),
      active: Boolean(nextActive),
      profiles: rec.profiles || {}
    },
    actorUser
  );
}

export async function listAllPermissionBindings(actorUser = null) {
  if (actorUser && !isAuthorizedAdmin(actorUser)) {
    throw new Error('Acesso negado: apenas o administrador autorizado pode listar vínculos.');
  }
  const { db, fsMod } = await initFirebase();
  const [permSnap, inviteSnap] = await Promise.all([
    fsMod.getDocs(fsMod.collection(db, FIRESTORE_COLLECTIONS.permissions)),
    fsMod.getDocs(fsMod.collection(db, FIRESTORE_COLLECTIONS.invites))
  ]);

  const permissions = [];
  permSnap.forEach((docSnap) => {
    const norm = normalizeFirestorePermissionDoc(docSnap.data(), docSnap.id);
    if (norm) permissions.push({ ...norm, docId: docSnap.id, source: 'permission' });
  });

  const invites = [];
  inviteSnap.forEach((docSnap) => {
    const norm = normalizeFirestorePermissionDoc(docSnap.data(), '', docSnap.id);
    if (norm) invites.push({ ...norm, docId: docSnap.id, source: 'invite' });
  });

  return { permissions, invites };
}

export async function deletePermissionBinding(source, docId, actorUser = null) {
  if (actorUser && !isAuthorizedAdmin(actorUser)) {
    throw new Error('Acesso negado: apenas o administrador autorizado pode remover vínculos.');
  }
  const { db, fsMod } = await initFirebase();
  const col =
    source === 'invite' ? FIRESTORE_COLLECTIONS.invites : FIRESTORE_COLLECTIONS.permissions;
  await fsMod.deleteDoc(fsMod.doc(db, col, String(docId || '').trim()));
  return { ok: true };
}

/**
 * Sincroniza preferências do perfil (studyGoal, priorityMeta, sortMode, hoursLog, pdfChecklist)
 * na coleção isolada `student_state/{uid}/profiles/{profileId}` do aluno autenticado.
 */
export async function syncProfileCloudState(uid, profileId, partial = {}) {
  if (!uid || !profileId) return null;
  const { db, fsMod } = await initFirebase();
  const payload = { updatedAt: new Date().toISOString() };
  if (partial.studyGoal && typeof partial.studyGoal === 'object') payload.studyGoal = partial.studyGoal;
  if (partial.priorityMeta && typeof partial.priorityMeta === 'object') payload.priorityMeta = partial.priorityMeta;
  if (partial.sortMode === 'weighted' || partial.sortMode === 'edital') payload.sortMode = partial.sortMode;
  if (Array.isArray(partial.hoursLog)) {
    payload.hoursLog = partial.hoursLog.slice(0, 500);
  }
  if (partial.pdfChecklist && typeof partial.pdfChecklist === 'object' && !Array.isArray(partial.pdfChecklist)) {
    const entries = Object.entries(partial.pdfChecklist).slice(0, 500);
    payload.pdfChecklist = Object.fromEntries(entries);
  }

  const ref = fsMod.doc(db, FIRESTORE_COLLECTIONS.studentState, uid, 'profiles', profileId);
  await fsMod.setDoc(ref, payload, { merge: true });
  return payload;
}

export async function loadProfileCloudState(uid, profileId) {
  if (!uid || !profileId) return null;
  const { db, fsMod } = await initFirebase();
  const ref = fsMod.doc(db, FIRESTORE_COLLECTIONS.studentState, uid, 'profiles', profileId);
  const snap = await fsMod.getDoc(ref);
  return snap.exists() ? snap.data() : null;
}

/* ==================== Cronograma Editável do Aluno (student_schedules/{uid}) ==================== */

const VALID_SCHEDULE_DAYS = new Set(['seg', 'ter', 'qua', 'qui', 'sex', 'sab', 'dom']);
const VALID_SCHEDULE_BLOCKS = new Set(['A', 'B', 'C', 'Único']);

export function normalizeScheduleItem(raw = {}, fallbackIndex = 0) {
  const id = String(raw.id || `sch-${Date.now()}-${fallbackIndex}-${Math.random().toString(36).slice(2, 6)}`)
    .trim()
    .slice(0, 64);
  const disciplina = String(raw.disciplina || raw.materia || '').trim().slice(0, 120);
  const topico = String(raw.topico || raw.conteudo || '').trim().slice(0, 220);

  const rawBloco = String(raw.bloco || 'Único').trim();
  let bloco = 'Único';
  if (/^[ABC]$/i.test(rawBloco)) bloco = rawBloco.toUpperCase();
  else if (VALID_SCHEDULE_BLOCKS.has(rawBloco)) bloco = rawBloco;

  const rawDays = Array.isArray(raw.days)
    ? raw.days
        .map((d) => String(d || '').trim().toLowerCase().slice(0, 3))
        .filter((d) => VALID_SCHEDULE_DAYS.has(d))
    : [];
  const days = rawDays.length > 0 ? [...new Set(rawDays)] : ['seg', 'qua', 'sex'];

  const rawMin = Number(raw.minutes);
  const minutes = Number.isFinite(rawMin) ? Math.min(600, Math.max(5, Math.round(rawMin))) : 60;

  const rawQ = Number(raw.questionsGoal);
  const questionsGoal = Number.isFinite(rawQ) ? Math.min(1000, Math.max(0, Math.round(rawQ))) : 0;
  const questionsMode =
    raw.questionsMode === 'auto' || raw.questionsMode === 'custom'
      ? raw.questionsMode
      : 'auto';

  const rawPrio = String(raw.priority || 'media').trim().toLowerCase();
  const priority = rawPrio === 'alta' || rawPrio === 'p1' ? 'alta' : rawPrio === 'baixa' || rawPrio === 'p3' ? 'baixa' : 'media';

  return {
    id,
    disciplina,
    topico,
    bloco,
    days,
    minutes,
    questionsMode,
    questionsGoal,
    priority,
    marksEditalTopic: Boolean(raw.marksEditalTopic),
    editalTopicKey: String(raw.editalTopicKey || '').trim().slice(0, 260),
    notes: String(raw.notes || '').trim().slice(0, 300),
    completed: Boolean(raw.completed),
    order: Number.isFinite(Number(raw.order)) ? Number(raw.order) : fallbackIndex
  };
}

export function normalizeScheduleItemsList(items = []) {
  return (Array.isArray(items) ? items : [])
    .map((it, idx) => normalizeScheduleItem(it, idx))
    .filter((it) => Boolean(it.disciplina))
    .slice(0, 200)
    .map((it, idx) => ({ ...it, order: idx }));
}

export async function loadStudentSchedule(uid) {
  const cleanUid = String(uid || '').trim();
  if (!cleanUid) return null;
  const { db, fsMod } = await initFirebase();
  const ref = fsMod.doc(db, FIRESTORE_COLLECTIONS.schedules, cleanUid);
  const snap = await fsMod.getDoc(ref);
  if (!snap.exists()) return null;
  const data = snap.data() || {};
  const profiles =
    data.profiles && typeof data.profiles === 'object' && !Array.isArray(data.profiles)
      ? data.profiles
      : {};
  return {
    uid: cleanUid,
    profiles,
    updatedAt: String(data.updatedAt || ''),
    updatedBy: String(data.updatedBy || '')
  };
}

export async function saveStudentScheduleProfile(uid, profileId, items = [], actorUser = null, questionGoal = null) {
  const cleanUid = String(uid || '').trim();
  const cleanProfileId = String(profileId || '').trim().toLowerCase().slice(0, 64);
  if (!cleanUid || !cleanProfileId) {
    throw new Error('Usuário ou curso inválido para salvar o cronograma.');
  }

  const { db, fsMod } = await initFirebase();
  const ref = fsMod.doc(db, FIRESTORE_COLLECTIONS.schedules, cleanUid);

  let existingProfiles = {};
  try {
    const snap = await fsMod.getDoc(ref);
    if (snap.exists()) {
      const data = snap.data() || {};
      if (data.profiles && typeof data.profiles === 'object' && !Array.isArray(data.profiles)) {
        existingProfiles = { ...data.profiles };
      }
    }
  } catch {
    // Se não existir ou falhar leitura prévia, cria mapa limpo
  }

  const normalizedItems = normalizeScheduleItemsList(items);
  const nowIso = new Date().toISOString();
  const updatedBy = String(actorUser?.email || actorUser?.uid || cleanUid).trim().slice(0, 128);
  const prevProfile = existingProfiles[cleanProfileId] || {};
  const prevQuestionGoal = prevProfile.questionGoal || null;
  const resolvedQuestionGoal =
    questionGoal && typeof questionGoal === 'object' ? questionGoal : prevQuestionGoal;

  const profilePayload = {
    ...prevProfile,
    items: normalizedItems,
    updatedAt: nowIso
  };
  if (resolvedQuestionGoal) {
    profilePayload.questionGoal = resolvedQuestionGoal;
  }

  const nextProfiles = {
    ...existingProfiles,
    [cleanProfileId]: profilePayload
  };

  // Mantém no máximo 30 perfis por documento (conforme firestore.rules)
  const keys = Object.keys(nextProfiles);
  if (keys.length > 30) {
    for (const k of keys.slice(0, keys.length - 30)) {
      if (k !== cleanProfileId) delete nextProfiles[k];
    }
  }

  const docData = {
    uid: cleanUid,
    profiles: nextProfiles,
    updatedAt: nowIso,
    updatedBy
  };

  await fsMod.setDoc(ref, docData);
  return { ok: true, items: normalizedItems, record: docData };
}

/**
 * Fonte única de verdade das horas lançadas manualmente e tópicos atendidos do edital
 * sob student_schedules/{uid}.profiles[profileId], preservando items e questionGoal.
 */
export async function saveStudentHoursLog(
  uid,
  profileId,
  hoursLog = [],
  actorUser = null,
  editalAttendedKeys = null
) {
  const cleanUid = String(uid || '').trim();
  const cleanProfileId = String(profileId || '').trim().toLowerCase().slice(0, 64);
  if (!cleanUid || !cleanProfileId) {
    throw new Error('Usuário ou curso inválido para salvar horas no Firestore.');
  }

  const { db, fsMod } = await initFirebase();
  const ref = fsMod.doc(db, FIRESTORE_COLLECTIONS.schedules, cleanUid);

  let existingProfiles = {};
  const snap = await fsMod.getDoc(ref);
  if (snap.exists()) {
    const data = snap.data() || {};
    if (data.profiles && typeof data.profiles === 'object' && !Array.isArray(data.profiles)) {
      existingProfiles = { ...data.profiles };
    }
  }

  const prevProfile = existingProfiles[cleanProfileId] || {};
  const nowIso = new Date().toISOString();
  const updatedBy = String(actorUser?.email || actorUser?.uid || cleanUid).trim().slice(0, 128);
  const safeHours = (Array.isArray(hoursLog) ? hoursLog : [])
    .slice(0, 500)
    .map((e) => ({
      date: String(e?.date || '').slice(0, 20),
      materia: String(e?.materia || '').slice(0, 140),
      conteudo: String(e?.conteudo || '').slice(0, 300),
      tipo: String(e?.tipo || 'Teoria/PDF').slice(0, 60),
      minutos: Math.max(0, Math.min(1440, Math.round(Number(e?.minutos) || 0))),
      horas: Math.round(((Number(e?.minutos) || 0) / 60) * 100) / 100,
      observacao: String(e?.observacao || '').slice(0, 300),
      marksEditalTopic: Boolean(e?.marksEditalTopic),
      editalTopicKey: String(e?.editalTopicKey || '').slice(0, 260),
      criadoEm: String(e?.criadoEm || nowIso).slice(0, 64),
      pendingSync: false
    }));

  const safeAttended = Array.isArray(editalAttendedKeys)
    ? [...new Set(editalAttendedKeys.map((k) => String(k || '').trim()).filter(Boolean))].slice(0, 1000)
    : Array.isArray(prevProfile.editalAttendedKeys)
      ? prevProfile.editalAttendedKeys
      : [];

  const nextProfiles = {
    ...existingProfiles,
    [cleanProfileId]: {
      ...prevProfile,
      items: Array.isArray(prevProfile.items) ? prevProfile.items : [],
      hoursLog: safeHours,
      hoursUpdatedAt: nowIso,
      editalAttendedKeys: safeAttended,
      updatedAt: nowIso
    }
  };

  const keys = Object.keys(nextProfiles);
  if (keys.length > 30) {
    for (const k of keys.slice(0, keys.length - 30)) {
      if (k !== cleanProfileId) delete nextProfiles[k];
    }
  }

  const docData = {
    uid: cleanUid,
    profiles: nextProfiles,
    updatedAt: nowIso,
    updatedBy
  };

  await fsMod.setDoc(ref, docData);
  return { ok: true, hoursLog: safeHours, editalAttendedKeys: safeAttended, hoursUpdatedAt: nowIso };
}
