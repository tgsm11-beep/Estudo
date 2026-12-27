window.ESTUDO_CONFIG = {
  appTitle: 'Painel de Estudo — TRT RS',
  appSubtitle: 'AJAJ + TJAA · Controle de Questões por Ciclo',
  spreadsheetId: '1W2kFEJlSTIypslGCFxg9f_TVsqr_jUpeZw-LMDKozX4',
  sheetName: 'Registro de Questões',
  // URL direta via Google Visualization CSV (funciona para abas específicas)
  get csvUrl() {
    const base = `https://docs.google.com/spreadsheets/d/${this.spreadsheetId}/gviz/tq`;
    return `${base}?tqx=out:csv&sheet=${encodeURIComponent(this.sheetName)}`;
  },
  // URL de exportação CSV fiel (preserva índices de linha 1-based e datas mistas)
  exportCsvUrl(gid) {
    return `https://docs.google.com/spreadsheets/d/${this.spreadsheetId}/export?format=csv&gid=${gid}`;
  },
  // Mapeamento exato das abas da planilha (nomes reais + GIDs)
  sheets: {
    inicio:   { name: 'Início',                   gid: 339173265  },
    registro: { name: 'Registro de Questões',     gid: 2138506666 },
    controle: { name: 'Controle por Bloco',       gid: 525540139  },
    dashboard:{ name: 'Análise p/ (Dashboard)',   gid: 191889973  },
    plano1:   { name: ' Plano de Estudos (1/3)',  gid: 583213808  },
    plano2:   { name: '  Plano de Estudos (2/3)', gid: 685655361  },
    plano3:   { name: 'Plano de Estudos (3/3)',   gid: 1134021812 }
  },
  // Faixas fixas dos 10 ciclos na aba "Registro de Questões" (índices 0-based: A=0, B=1...)
  columns: {
    materia: 1, // B: Mat.
    filtro: 2,  // C: Filtro de Questões
    bloco: 3    // D: Bloco
  },
  // Cada ciclo tem 6 colunas: Data, Acertos (Seguros), Acertos (Com dúvida), Erros, Total, Apr. (%)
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
  // Metas de referência para alertas e revisão
  thresholds: {
    excellent: 90,
    attention: 80,
    doubtRateAlert: 12, // % de acertos com dúvida sobre acertos totais
    reviewDaysWarning: 30,
    reviewDaysUrgent: 60
  },
  // Endpoints da API Vercel (fallback automático para CSV direto se offline/estático)
  apiBase: '/api',
  // Opcional: URL fixa do Google Apps Script Web App (também configurável na UI ou via env APPS_SCRIPT_URL na Vercel)
  appsScriptUrl: ''
};
