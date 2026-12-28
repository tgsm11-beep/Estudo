(function () {
  const DEFAULT_PROFILES = {
    'trt-rs': {
      id: 'trt-rs',
      studentName: 'Jéssica Menezes da Costa',
      appTitle: 'Painel de Estudo — TRT RS',
      appSubtitle: 'AJAJ + TJAA · Controle de Questões por Ciclo',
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
        targetWeeks: 16,           // Altere para 8, 12, 16, 24 semanas...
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

  let savedProfiles = {};
  try {
    savedProfiles = JSON.parse(localStorage.getItem('estudo_custom_profiles') || '{}');
  } catch (_) {}

  const allProfiles = { ...DEFAULT_PROFILES, ...savedProfiles };
  const urlProfile = new URLSearchParams(window.location.search).get('perfil');
  const activeId =
    (urlProfile && allProfiles[urlProfile] && urlProfile) ||
    localStorage.getItem('estudo_active_profile') ||
    'trt-rs';

  const active = allProfiles[activeId] || allProfiles['trt-rs'];

  // Permite ajustar targetWeeks direto pela UI e salvar sem redeploy
  let savedGoal = null;
  try {
    savedGoal = JSON.parse(localStorage.getItem(`estudo_goal_${active.id}`) || 'null');
  } catch (_) {}

  window.ESTUDO_PROFILES = allProfiles;
  window.ESTUDO_CONFIG = {
    ...active,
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
