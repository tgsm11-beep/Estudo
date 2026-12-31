(function () {
  const DEFAULT_PROFILES = {
    'trt-rs': {
      id: 'trt-rs',
      studentName: 'Jéssica Menezes da Costa',
      appTitle: 'Painel de Estudo — TRT RS',
      appSubtitle: 'AJAJ + TJAA · Controle de Questões por Ciclo',
      priorityPreset: 'trt',
      spreadsheetId: '1W2kFEJlSTIypslGCFxg9f_TVsqr_jUpeZw-LMDKozX4',
      sheetName: 'Registro de Questões',
      mode: 'cycles_matrix', // 'cycles_matrix' | 'flat_table'
      sheets: {
        inicio:    { name: 'Início',                   gid: 339173265  },
        registro:  { name: 'Registro de Questões',     gid: 2138506666 },
        controle:  { name: 'Controle por Bloco',       gid: 525540139  },
        dashboard: { name: 'Análise p/ (Dashboard)',   gid: 191889973  },
        plano1:    { name: ' Plano de Estudos (1/3)',  gid: 583213808  },
        plano2:    { name: '  Plano de Estudos (2/3)', gid: 685655361  },
        plano3:    { name: 'Plano de Estudos (3/3)',   gid: 1134021812 }
      },
      columns: {
        materia: 1, // B: Mat.
        filtro: 2,  // C: Filtro de Questões
        bloco: 3    // D: Bloco
      },
      cycles: [
        { num: 1,  startCol: 5  }, // F..K
        { num: 2,  startCol: 12 }, // M..R
        { num: 3,  startCol: 19 }, // T..Y
        { num: 4,  startCol: 26 }, // AA..AF
        { num: 5,  startCol: 33 }, // AH..AM
        { num: 6,  startCol: 40 }, // AO..AT
        { num: 7,  startCol: 47 }, // AV..BA
        { num: 8,  startCol: 54 }, // BC..BH
        { num: 9,  startCol: 61 }, // BJ..BO
        { num: 10, startCol: 68 }  // BQ..BV
      ],
      // Meta ajustável de semanas para fechar o edital
      studyGoal: {
        startDate: '2026-12-28',   // YYYY-MM-DD (início do plano)
        targetWeeks: 16,           // Altere para 8, 12, 16, 20, 24, 48... até 192 semanas
        daysPerWeek: 6,            // Dias de estudo por semana
        hoursPerDay: 3             // Carga diária prevista
      },
      thresholds: {
        excellent: 90,
        attention: 80,
        doubtRateAlert: 12,
        reviewDaysWarning: 30,
        reviewDaysUrgent: 60
      },
      apiBase: '/api',
      appsScriptUrl: ''
    }
  };

  // Configuração do projeto Firebase (Estudo-aprovacao — Authentication e-mail/senha + Firestore)
  const FIREBASE_CONFIG = {
    apiKey: 'AIzaSyBfS8jBEIkAiGPc7pEDL8JWJy_SaHqOz8A',
    authDomain: 'estudo-aprovacao.firebaseapp.com',
    projectId: 'estudo-aprovacao',
    storageBucket: 'estudo-aprovacao.firebasestorage.app',
    messagingSenderId: '527493427075',
    appId: '1:527493427075:web:abadf7d502b75a208910b6',
    measurementId: 'G-0SXNL4YMFY'
  };

  let savedProfiles = {};
  try {
    savedProfiles = JSON.parse(localStorage.getItem('estudo_custom_profiles') || '{}');
  } catch (_) {}

  const allProfiles = { ...DEFAULT_PROFILES, ...savedProfiles };

  // Modo Aluno: estudo_student_session = {
  //   studentId, studentName, studentToken, allowedProfiles[], defaultProfile, lockProfile,
  //   authProvider ('firebase' | 'token' | 'local'), firebaseUid, email, role ('student' | 'mentor' | 'admin')
  // }
  let rawSession = null;
  try {
    rawSession = JSON.parse(localStorage.getItem('estudo_student_session') || 'null');
  } catch (_) {}

  let studentSession = null;
  let visibleProfiles = allProfiles;

  if (rawSession && typeof rawSession === 'object' && !Array.isArray(rawSession)) {
    const rawRole = String(rawSession.role || 'student').trim().toLowerCase();
    const role = rawRole === 'admin' || rawRole === 'mentor' ? rawRole : 'student';
    const rawList = Array.isArray(rawSession.allowedProfiles)
      ? rawSession.allowedProfiles.map((id) => String(id || '').trim().toLowerCase()).filter(Boolean)
      : [];

    const hasWildcard = rawList.includes('*') || role === 'admin';
    const resolvedAllowed = hasWildcard
      ? Object.keys(allProfiles)
      : [...new Set(rawList.filter((id) => Boolean(allProfiles[id])))];

    if (resolvedAllowed.length > 0) {
      const filteredMap = {};
      resolvedAllowed.forEach((id) => {
        filteredMap[id] = allProfiles[id];
      });
      visibleProfiles = filteredMap;

      const defaultProfile =
        rawSession.defaultProfile && filteredMap[rawSession.defaultProfile]
          ? rawSession.defaultProfile
          : resolvedAllowed[0];

      studentSession = {
        studentId: String(rawSession.studentId || rawSession.firebaseUid || defaultProfile).trim(),
        studentName: String(rawSession.studentName || '').trim(),
        studentToken: String(rawSession.studentToken || '').trim(),
        authProvider: String(rawSession.authProvider || (rawSession.firebaseUid ? 'firebase' : rawSession.studentToken ? 'token' : 'local')),
        firebaseUid: String(rawSession.firebaseUid || '').trim(),
        email: String(rawSession.email || '').trim().toLowerCase(),
        role,
        hasWildcard,
        allowedProfiles: resolvedAllowed,
        defaultProfile,
        lockProfile: role === 'admin' ? false : Boolean(rawSession.lockProfile)
      };
    }
  }

  const searchParams = new URLSearchParams(window.location.search);
  const urlProfile = searchParams.get('perfil');
  const fallbackId = studentSession ? studentSession.defaultProfile : 'trt-rs';

  // Se o modo aluno estiver ativo e a URL tentar abrir ?perfil= fora de allowedProfiles, bloqueia e redireciona
  if (studentSession && urlProfile && !visibleProfiles[urlProfile] && fallbackId && fallbackId !== urlProfile) {
    try {
      localStorage.setItem('estudo_active_profile', fallbackId);
      sessionStorage.setItem('estudo_blocked_profile', urlProfile);
    } catch (_) {}
    const redirectUrl = new URL(window.location.href);
    redirectUrl.searchParams.set('perfil', fallbackId);
    if (redirectUrl.toString() !== window.location.href) {
      window.location.replace(redirectUrl.toString());
    }
  }

  const storedActiveId = localStorage.getItem('estudo_active_profile');
  let activeId =
    (urlProfile && visibleProfiles[urlProfile] && urlProfile) ||
    (storedActiveId && visibleProfiles[storedActiveId] && storedActiveId) ||
    fallbackId;

  if (studentSession && !visibleProfiles[activeId]) {
    activeId = studentSession.defaultProfile;
  }
  if (studentSession && storedActiveId !== activeId) {
    try {
      localStorage.setItem('estudo_active_profile', activeId);
    } catch (_) {}
  }

  const active = visibleProfiles[activeId] || visibleProfiles[fallbackId] || allProfiles['trt-rs'];

  // Permite ajustar targetWeeks direto pela UI e salvar sem redeploy
  let savedGoal = null;
  try {
    savedGoal = JSON.parse(localStorage.getItem(`estudo_goal_${active.id}`) || 'null');
  } catch (_) {}

  window.ESTUDO_FIREBASE_CONFIG = FIREBASE_CONFIG;
  window.ESTUDO_ALL_PROFILES = allProfiles;
  window.ESTUDO_PROFILES = visibleProfiles;
  window.ESTUDO_STUDENT_SESSION = studentSession;
  window.ESTUDO_CONFIG = {
    ...active,
    studentName: (studentSession && studentSession.studentName) || active.studentName || '',
    studentToken: (studentSession && studentSession.studentToken) || '',
    studentEmail: (studentSession && studentSession.email) || '',
    studentRole: (studentSession && studentSession.role) || '',
    firebaseUid: (studentSession && studentSession.firebaseUid) || '',
    authProvider: (studentSession && studentSession.authProvider) || '',
    lockProfile: Boolean((studentSession && studentSession.lockProfile) || active.lockProfile),
    hoursLogSheetName: active.hoursLogSheetName || 'Log de Horas',
    priorityMetaSheetName: active.priorityMetaSheetName || 'Prioridades_Edital',
    priorityPreset: active.priorityPreset || '',
    sortMode:
      localStorage.getItem(`estudo_sort_mode_${active.id}`) === 'weighted' ? 'weighted' : 'edital',
    hoursLogTypes: Array.isArray(active.hoursLogTypes) && active.hoursLogTypes.length > 0
      ? active.hoursLogTypes
      : ['Teoria/PDF', 'Questões', 'Revisão', 'Jurisprudência', 'Peças', 'Prova Oral', 'Simulado'],
    studyGoal: { ...active.studyGoal, ...(savedGoal || {}) },
    appsScriptUrl: localStorage.getItem(`estudo_apps_script_${active.id}`) || active.appsScriptUrl || '',
    get csvUrl() {
      const base = `https://docs.google.com/spreadsheets/d/${this.spreadsheetId}/gviz/tq`;
      return `${base}?tqx=out:csv&sheet=${encodeURIComponent(this.sheetName)}`;
    },
    exportCsvUrl(gid) {
      return `https://docs.google.com/spreadsheets/d/${this.spreadsheetId}/export?format=csv&gid=${gid}`;
    }
  };
})();
