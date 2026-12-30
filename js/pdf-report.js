import { isSheetErrorToken, sanitizeCellText } from './parser.js';

const MENTOR_NOTES_PREFIX = 'estudo_mentor_notes_';

export function escapePdfHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Sanitiza texto livre removendo tokens de erro de planilha (#REF!, #DIV/0!, #VALUE!, #ERROR!, #N/A).
 */
export function safePdfText(val, fallback = '—') {
  const cleaned = sanitizeCellText(val);
  return cleaned || fallback;
}

/**
 * Retorna número finito seguro ou null quando ausente/inválido/token de erro.
 */
export function safePdfNum(val) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'string' && isSheetErrorToken(val)) return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

export function safePdfInt(val, fallback = '—') {
  const n = safePdfNum(val);
  if (n === null) return fallback;
  return Math.round(n).toLocaleString('pt-BR');
}

export function safePdfPct(val, decimals = 1, fallback = '—') {
  const n = safePdfNum(val);
  if (n === null) return fallback;
  return `${n.toFixed(decimals).replace('.', ',')}%`;
}

export function safePdfHours(val, decimals = 1, fallback = '—') {
  const n = safePdfNum(val);
  if (n === null) return fallback;
  return `${n.toFixed(decimals).replace('.', ',')}h`;
}

export function formatMinutesCompact(mins) {
  const n = safePdfNum(mins);
  if (n === null || n <= 0) return '—';
  const total = Math.round(n);
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m} min`;
  if (m === 0) return `${h}h`;
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

export function formatISODateToBR(isoStr) {
  const clean = safePdfText(isoStr, '');
  if (!clean) return '—';
  const m = clean.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  return clean;
}

export function loadMentorNotes(profileId) {
  const id = String(profileId || 'trt-rs').trim();
  const empty = {
    paperSize: 'A4',
    periodLabel: '',
    attentionPoints: '',
    paceAdjustment: '',
    nextSteps: ''
  };
  try {
    const raw = localStorage.getItem(`${MENTOR_NOTES_PREFIX}${id}`);
    if (!raw) return empty;
    const parsed = JSON.parse(raw);
    return {
      paperSize: parsed.paperSize === 'Letter' ? 'Letter' : 'A4',
      periodLabel: String(parsed.periodLabel || ''),
      attentionPoints: String(parsed.attentionPoints || ''),
      paceAdjustment: String(parsed.paceAdjustment || ''),
      nextSteps: String(parsed.nextSteps || '')
    };
  } catch {
    return empty;
  }
}

export function saveMentorNotes(profileId, notes = {}) {
  const id = String(profileId || 'trt-rs').trim();
  const normalized = {
    paperSize: notes.paperSize === 'Letter' ? 'Letter' : 'A4',
    periodLabel: String(notes.periodLabel || '').slice(0, 140),
    attentionPoints: String(notes.attentionPoints || '').slice(0, 1500),
    paceAdjustment: String(notes.paceAdjustment || '').slice(0, 1500),
    nextSteps: String(notes.nextSteps || '').slice(0, 1500)
  };
  try {
    localStorage.setItem(`${MENTOR_NOTES_PREFIX}${id}`, JSON.stringify(normalized));
  } catch {
    // ignore storage quota
  }
  return normalized;
}

function pdfPctToneColor(pct) {
  const n = safePdfNum(pct);
  if (n === null) return '#64748B';
  if (n >= 90) return '#1B7F56';
  if (n >= 80) return '#B86E18';
  return '#C43D3D';
}

function pdfToneClass(pct) {
  const n = safePdfNum(pct);
  if (n === null) return 'neutral';
  if (n >= 90) return 'success';
  if (n >= 80) return 'warning';
  return 'danger';
}

function buildWeeklyHoursSeries(hoursEntries = []) {
  const byWeek = new Map();
  for (const item of hoursEntries || []) {
    const dStr = safePdfText(item?.date, '');
    const mins = safePdfNum(item?.minutos) ?? (safePdfNum(item?.horas) ?? 0) * 60;
    if (!dStr || !mins || mins <= 0) continue;
    const m = dStr.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) continue;
    const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    const dow = dt.getUTCDay();
    const offset = dow === 0 ? 6 : dow - 1;
    const monMs = dt.getTime() - offset * 86400000;
    const monDt = new Date(monMs);
    const key = monDt.toISOString().slice(0, 10);
    const label = `${String(monDt.getUTCDate()).padStart(2, '0')}/${String(monDt.getUTCMonth() + 1).padStart(2, '0')}`;
    if (!byWeek.has(key)) {
      byWeek.set(key, { key, label, minutes: 0, sessions: 0 });
    }
    const w = byWeek.get(key);
    w.minutes += mins;
    w.sessions += 1;
  }
  return Array.from(byWeek.values())
    .sort((a, b) => a.key.localeCompare(b.key))
    .slice(-8);
}

/**
 * Gráfico SVG 1: Evolução de Aproveitamento por Ciclo (ou Horas por Semana se ainda sem ciclos).
 * Cores hex explícitas para impressão nítida em A4/Carta (independente do tema escuro da tela).
 */
export function buildPdfEvolutionSvg(activeCycles = [], hoursEntries = []) {
  const cycles = (activeCycles || []).filter((c) => safePdfNum(c?.total) > 0);

  if (cycles.length > 0) {
    const width = 540;
    const height = 226;
    const padL = 44;
    const padR = 20;
    const padT = 30;
    const padB = 46;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    const maxQty = Math.max(10, ...cycles.map((c) => safePdfNum(c.total) || 0));
    const validPcts = cycles.map((c) => safePdfNum(c.aproveitamento)).filter((v) => v !== null);
    const minVal = validPcts.length > 0 ? Math.min(...validPcts) : 60;
    const minPct = Math.max(40, Math.min(75, Math.floor((minVal - 10) / 5) * 5));
    const maxPct = 100;

    const stepX = plotW / Math.max(1, cycles.length);
    const barW = Math.min(48, Math.max(20, stepX * 0.42));

    const yPct = (pct) => {
      const clamped = Math.max(minPct, Math.min(maxPct, pct));
      return padT + plotH - ((clamped - minPct) / Math.max(1, maxPct - minPct)) * plotH;
    };

    const ticks = [minPct, Math.round((minPct + 100) / 2), 90, 100]
      .filter((v, idx, arr) => v >= minPct && v <= 100 && arr.indexOf(v) === idx)
      .sort((a, b) => a - b);

    const gridSvg = ticks
      .map((tick) => {
        const y = yPct(tick);
        const isMeta = tick === 90;
        return `
          <line x1="${padL}" y1="${y.toFixed(1)}" x2="${width - padR}" y2="${y.toFixed(1)}"
            stroke="${isMeta ? '#1B4D3E' : '#E2E8F0'}" stroke-width="${isMeta ? '1.2' : '1'}"
            stroke-dasharray="${isMeta ? '4 4' : ''}" opacity="${isMeta ? '0.65' : '1'}"></line>
          <text x="${padL - 8}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" fill="#475569"
            font-family="'JetBrains Mono', monospace" font-size="10">${tick}%</text>
        `;
      })
      .join('');

    const points = [];
    const barsSvg = cycles
      .map((c, idx) => {
        const cx = padL + stepX * idx + stepX / 2;
        const qty = safePdfNum(c.total) || 0;
        const apr = safePdfNum(c.aproveitamento);
        const barH = Math.max(8, (qty / maxQty) * (plotH * 0.68));
        const barY = padT + plotH - barH;
        const py = yPct(apr !== null ? apr : minPct);
        points.push({ x: cx, y: py, apr });

        return `
          <rect x="${(cx - barW / 2).toFixed(1)}" y="${barY.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}"
            rx="5" fill="#DCECE6" stroke="#1B4D3E" stroke-opacity="0.3" stroke-width="1"></rect>
          <text x="${cx.toFixed(1)}" y="${padT + plotH + 16}" text-anchor="middle" fill="#1E293B"
            font-family="'Plus Jakarta Sans', sans-serif" font-size="11" font-weight="700">Ciclo ${c.cycleNum}</text>
          <text x="${cx.toFixed(1)}" y="${padT + plotH + 31}" text-anchor="middle" fill="#64748B"
            font-family="'JetBrains Mono', monospace" font-size="9.5">${safePdfInt(qty, '0')} q.</text>
        `;
      })
      .join('');

    const pathD = points
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ');

    const dotsSvg = points
      .map(
        (p) => `
          <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="5" fill="#FFFFFF" stroke="#1B4D3E" stroke-width="2.5"></circle>
          <text x="${p.x.toFixed(1)}" y="${(p.y - 10).toFixed(1)}" text-anchor="middle" fill="#0F172A"
            font-family="'JetBrains Mono', monospace" font-size="10.5" font-weight="700">${safePdfPct(p.apr)}</text>
        `
      )
      .join('');

    return {
      mode: 'cycles',
      title: 'Evolução de Aproveitamento por Ciclo',
      subtitle: 'Linha: aproveitamento (%) · Barras: volume de questões · Linha tracejada: meta 90%',
      svg: `
        <svg class="pdf-svg-chart" viewBox="0 0 ${width} ${height}" width="100%" role="img" aria-label="Evolução de aproveitamento por ciclo">
          ${gridSvg}
          ${barsSvg}
          ${points.length > 1 ? `<path d="${pathD}" fill="none" stroke="#1B4D3E" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"></path>` : ''}
          ${dotsSvg}
        </svg>
      `
    };
  }

  // Fallback: evolução semanal de horas registradas quando ainda não há ciclos de questões
  const weekly = buildWeeklyHoursSeries(hoursEntries);
  if (weekly.length > 0) {
    const width = 540;
    const height = 216;
    const padL = 44;
    const padR = 18;
    const padT = 26;
    const padB = 42;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    const maxHours = Math.max(1, ...weekly.map((w) => w.minutes / 60));
    const stepX = plotW / Math.max(1, weekly.length);
    const barW = Math.min(46, Math.max(20, stepX * 0.48));

    const bars = weekly
      .map((w, idx) => {
        const hrs = w.minutes / 60;
        const cx = padL + stepX * idx + stepX / 2;
        const barH = Math.max(8, (hrs / maxHours) * plotH);
        const barY = padT + plotH - barH;
        return `
          <rect x="${(cx - barW / 2).toFixed(1)}" y="${barY.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}"
            rx="5" fill="#1B4D3E" opacity="0.85"></rect>
          <text x="${cx.toFixed(1)}" y="${(barY - 6).toFixed(1)}" text-anchor="middle" fill="#0F172A"
            font-family="'JetBrains Mono', monospace" font-size="10" font-weight="700">${safePdfHours(hrs)}</text>
          <text x="${cx.toFixed(1)}" y="${padT + plotH + 16}" text-anchor="middle" fill="#334155"
            font-family="'Plus Jakarta Sans', sans-serif" font-size="10" font-weight="600">Sem ${escapePdfHtml(w.label)}</text>
          <text x="${cx.toFixed(1)}" y="${padT + plotH + 30}" text-anchor="middle" fill="#64748B"
            font-family="'JetBrains Mono', monospace" font-size="9">${w.sessions} reg.</text>
        `;
      })
      .join('');

    return {
      mode: 'weekly_hours',
      title: 'Evolução de Horas Estudadas por Semana',
      subtitle: 'Ainda sem ciclos de questões lançados — exibindo horas executadas por semana civil',
      svg: `
        <svg class="pdf-svg-chart" viewBox="0 0 ${width} ${height}" width="100%" role="img" aria-label="Evolução de horas estudadas por semana">
          <line x1="${padL}" y1="${padT + plotH}" x2="${width - padR}" y2="${padT + plotH}" stroke="#CBD5E1" stroke-width="1"></line>
          <line x1="${padL}" y1="${padT}" x2="${width - padR}" y2="${padT}" stroke="#E2E8F0" stroke-dasharray="4 4" stroke-width="1"></line>
          <text x="${padL - 8}" y="${padT + 4}" text-anchor="end" fill="#64748B" font-family="'JetBrains Mono', monospace" font-size="10">${safePdfHours(maxHours)}</text>
          <text x="${padL - 8}" y="${padT + plotH + 4}" text-anchor="end" fill="#64748B" font-family="'JetBrains Mono', monospace" font-size="10">0h</text>
          ${bars}
        </svg>
      `
    };
  }

  return {
    mode: 'empty',
    title: 'Evolução de Aproveitamento por Ciclo',
    subtitle: 'Os gráficos serão preenchidos automaticamente após o primeiro lançamento de questões ou horas.',
    svg: `
      <div class="pdf-empty-chart">
        <strong>Sem ciclos ou semanas registradas ainda</strong>
        <span>Registre o Ciclo 1 em "Lançar Questões" para acompanhar a curva de evolução.</span>
      </div>
    `
  };
}

/**
 * Gráfico SVG 2: Distribuição de Acertos (Seguros / Com Dúvida) e Erros.
 */
export function buildPdfDistributionSvg(kpis = {}) {
  const seg = Math.max(0, safePdfNum(kpis.acertosSeguros) || 0);
  const duv = Math.max(0, safePdfNum(kpis.acertosDuvida) || 0);
  const err = Math.max(0, safePdfNum(kpis.erros) || 0);
  const total = seg + duv + err;

  const safePct = total > 0 ? (seg / total) * 100 : 0;
  const doubtPct = total > 0 ? (duv / total) * 100 : 0;
  const errPct = total > 0 ? (err / total) * 100 : 0;
  const apr = total > 0 ? ((seg + duv) / total) * 100 : null;

  const r = 60;
  const cx = 78;
  const cy = 78;
  const circ = 2 * Math.PI * r;
  const safeLen = (safePct / 100) * circ;
  const doubtLen = (doubtPct / 100) * circ;
  const errLen = (errPct / 100) * circ;

  return `
    <div class="pdf-donut-wrap">
      <svg viewBox="0 0 156 156" width="144" height="144" class="pdf-donut-svg" role="img" aria-label="Distribuição de acertos e erros">
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#E2E8F0" stroke-width="18"></circle>
        ${
          total > 0
            ? `
          <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#1B7F56" stroke-width="18"
            stroke-dasharray="${safeLen.toFixed(2)} ${circ.toFixed(2)}" stroke-dashoffset="0"
            transform="rotate(-90 ${cx} ${cy})"></circle>
          <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#D9822B" stroke-width="18"
            stroke-dasharray="${doubtLen.toFixed(2)} ${circ.toFixed(2)}" stroke-dashoffset="${(-safeLen).toFixed(2)}"
            transform="rotate(-90 ${cx} ${cy})"></circle>
          <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#C43D3D" stroke-width="18"
            stroke-dasharray="${errLen.toFixed(2)} ${circ.toFixed(2)}" stroke-dashoffset="${(-(safeLen + doubtLen)).toFixed(2)}"
            transform="rotate(-90 ${cx} ${cy})"></circle>
        `
            : ''
        }
        <text x="${cx}" y="${cy - 2}" text-anchor="middle" fill="#0F172A"
          font-family="'Source Serif 4', Georgia, serif" font-size="22" font-weight="700">${safePdfPct(apr)}</text>
        <text x="${cx}" y="${cy + 15}" text-anchor="middle" fill="#64748B"
          font-family="'Plus Jakarta Sans', sans-serif" font-size="9.5" font-weight="700">APROVEITAMENTO</text>
      </svg>

      <div class="pdf-donut-legend">
        <div class="pdf-legend-row">
          <span class="pdf-legend-dot" style="background:#1B7F56;"></span>
          <span class="pdf-legend-label">Acertos seguros</span>
          <strong class="pdf-legend-val">${safePdfInt(seg, '0')}</strong>
          <span class="pdf-legend-pct">${total > 0 ? safePdfPct(safePct) : '—'}</span>
        </div>
        <div class="pdf-legend-row">
          <span class="pdf-legend-dot" style="background:#D9822B;"></span>
          <span class="pdf-legend-label">Acertos com dúvida</span>
          <strong class="pdf-legend-val">${safePdfInt(duv, '0')}</strong>
          <span class="pdf-legend-pct">${total > 0 ? safePdfPct(doubtPct) : '—'}</span>
        </div>
        <div class="pdf-legend-row">
          <span class="pdf-legend-dot" style="background:#C43D3D;"></span>
          <span class="pdf-legend-label">Erros</span>
          <strong class="pdf-legend-val">${safePdfInt(err, '0')}</strong>
          <span class="pdf-legend-pct">${total > 0 ? safePdfPct(errPct) : '—'}</span>
        </div>
        <div class="pdf-legend-total">
          <span>Total analisado</span>
          <strong>${safePdfInt(total, '0')} questões</strong>
        </div>
      </div>
    </div>
  `;
}

/**
 * Gráfico SVG 3: Cobertura e Desempenho por Matéria (horizontal empilhado, sem corte de legenda)
 * + Comparativo por Bloco A/B/C quando structureMode === 'completo', ou Consolidado quando 'enxuto'.
 */
export function buildPdfSubjectsAndBlocksHtml(analytics = {}, isEnxuto = false) {
  const subjects = [...(analytics.subjectsSummary || [])].sort((a, b) => {
    const ta = safePdfNum(a.total) || 0;
    const tb = safePdfNum(b.total) || 0;
    if (ta === 0 && tb === 0) return String(a.materia || '').localeCompare(String(b.materia || ''));
    if (ta === 0) return 1;
    if (tb === 0) return -1;
    return (safePdfNum(b.aproveitamento) ?? 0) - (safePdfNum(a.aproveitamento) ?? 0);
  });

  const blockTotals = analytics.blockTotals || {};
  const kpis = analytics.kpis || {};

  let blocksBannerHtml = '';
  if (isEnxuto) {
    const tot = Math.max(0, safePdfNum(kpis.totalQuestoes) || 0);
    const segW = tot > 0 ? ((safePdfNum(kpis.acertosSeguros) || 0) / tot) * 100 : 0;
    const duvW = tot > 0 ? ((safePdfNum(kpis.acertosDuvida) || 0) / tot) * 100 : 0;
    const errW = tot > 0 ? ((safePdfNum(kpis.erros) || 0) / tot) * 100 : 0;
    blocksBannerHtml = `
      <div class="pdf-blocks-strip pdf-blocks-enxuto">
        <div class="pdf-block-pill">
          <div class="pdf-block-pill-head">
            <strong>Bloco Único Consolidado (Modo Enxuto)</strong>
            <span>${safePdfInt(kpis.filtrosIniciados, '0')}/${safePdfInt(kpis.filtrosTotal, '0')} tópicos iniciados</span>
            <strong style="color:${pdfPctToneColor(kpis.aproveitamentoGeral)};">${safePdfPct(kpis.aproveitamentoGeral)}</strong>
          </div>
          <div class="pdf-stacked-bar">
            ${tot > 0 ? `<span style="width:${segW.toFixed(2)}%;background:#1B7F56;"></span><span style="width:${duvW.toFixed(2)}%;background:#D9822B;"></span><span style="width:${errW.toFixed(2)}%;background:#C43D3D;"></span>` : ''}
          </div>
        </div>
      </div>
    `;
  } else {
    blocksBannerHtml = `
      <div class="pdf-blocks-grid-3">
        ${['A', 'B', 'C']
          .map((bk) => {
            const b = blockTotals[bk] || {};
            const tot = Math.max(0, safePdfNum(b.total) || 0);
            const segW = tot > 0 ? ((safePdfNum(b.seguros) || 0) / tot) * 100 : 0;
            const duvW = tot > 0 ? ((safePdfNum(b.duvidas) || 0) / tot) * 100 : 0;
            const errW = tot > 0 ? ((safePdfNum(b.erros) || 0) / tot) * 100 : 0;
            const roleDesc =
              bk === 'A' ? 'Núcleo / Lei Seca' : bk === 'B' ? 'Complemento / Jurisp.' : 'Ajuste Fino / Revisão';
            return `
              <div class="pdf-block-pill">
                <div class="pdf-block-pill-head">
                  <strong>Bloco ${bk}</strong>
                  <strong style="color:${pdfPctToneColor(b.aproveitamento)};">${safePdfPct(b.aproveitamento)}</strong>
                </div>
                <div class="pdf-block-pill-sub">${roleDesc} · ${safePdfInt(b.filledBlocks, '0')}/${safePdfInt(b.totalBlocks, '0')} bl. · ${safePdfInt(tot, '0')} q.</div>
                <div class="pdf-stacked-bar">
                  ${tot > 0 ? `<span style="width:${segW.toFixed(2)}%;background:#1B7F56;"></span><span style="width:${duvW.toFixed(2)}%;background:#D9822B;"></span><span style="width:${errW.toFixed(2)}%;background:#C43D3D;"></span>` : ''}
                </div>
              </div>
            `;
          })
          .join('')}
      </div>
    `;
  }

  if (subjects.length === 0) {
    return `${blocksBannerHtml}<div class="pdf-empty-chart"><strong>Nenhuma matéria cadastrada no perfil ativo.</strong></div>`;
  }

  // Renderiza gráfico vetorial de barras por matéria com largura confortável para nomes longos
  const rowH = 28;
  const padT = 8;
  const padB = 10;
  const svgW = 700;
  const labelW = 235;
  const barX = labelW + 10;
  const barW = 265;
  const metaX = barX + barW + 12;
  const svgH = padT + subjects.length * rowH + padB;

  const rowsSvg = subjects
    .map((s, idx) => {
      const y = padT + idx * rowH;
      const tot = Math.max(0, safePdfNum(s.total) || 0);
      const seg = Math.max(0, safePdfNum(s.seguros) || 0);
      const duv = Math.max(0, safePdfNum(s.duvidas) || 0);
      const err = Math.max(0, safePdfNum(s.erros) || 0);
      const apr = safePdfNum(s.aproveitamento);
      const filled = safePdfNum(s.filledBlocks) ?? 0;
      const totalBl = safePdfNum(s.totalBlocks) ?? 0;
      const covPct = totalBl > 0 ? Math.round((filled / totalBl) * 100) : 0;

      const safeW = tot > 0 ? (seg / tot) * barW : 0;
      const duvW = tot > 0 ? (duv / tot) * barW : 0;
      const errW = tot > 0 ? (err / tot) * barW : 0;

      const rawName = safePdfText(s.materia, 'Matéria');
      const shortName = rawName.length > 29 ? `${rawName.slice(0, 28)}…` : rawName;
      const sigla = safePdfText(s.sigla, 'MAT').slice(0, 6);
      const barY = y + 7;
      const barH = 12;
      const meta90X = barX + barW * 0.9;

      return `
        <g>
          ${idx % 2 === 1 ? `<rect x="0" y="${y}" width="${svgW}" height="${rowH}" fill="#F8FAFC" rx="3"></rect>` : ''}
          <rect x="4" y="${y + 5}" width="44" height="16" rx="4" fill="#EAF3EF"></rect>
          <text x="26" y="${y + 16.5}" text-anchor="middle" fill="#1B4D3E"
            font-family="'JetBrains Mono', monospace" font-size="9" font-weight="700">${escapePdfHtml(sigla)}</text>
          <text x="54" y="${y + 17}" fill="#1E293B"
            font-family="'Plus Jakarta Sans', sans-serif" font-size="10.5" font-weight="600">${escapePdfHtml(shortName)}</text>
          <rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" rx="4" fill="#E2E8F0"></rect>
          ${
            tot > 0
              ? `
            <rect x="${barX}" y="${barY}" width="${safeW.toFixed(1)}" height="${barH}" rx="3" fill="#1B7F56"></rect>
            <rect x="${(barX + safeW).toFixed(1)}" y="${barY}" width="${duvW.toFixed(1)}" height="${barH}" fill="#D9822B"></rect>
            <rect x="${(barX + safeW + duvW).toFixed(1)}" y="${barY}" width="${errW.toFixed(1)}" height="${barH}" rx="2" fill="#C43D3D"></rect>
          `
              : ''
          }
          <line x1="${meta90X.toFixed(1)}" y1="${barY - 2}" x2="${meta90X.toFixed(1)}" y2="${barY + barH + 2}"
            stroke="#0F172A" stroke-width="1" stroke-dasharray="2 2" opacity="0.45"></line>
          <text x="${metaX}" y="${y + 17}" fill="#475569"
            font-family="'JetBrains Mono', monospace" font-size="9.5">${filled}/${totalBl} (${covPct}%)</text>
          <text x="${metaX + 86}" y="${y + 17}" fill="#64748B"
            font-family="'JetBrains Mono', monospace" font-size="9.5">${tot > 0 ? `${safePdfInt(tot, '0')} q.` : 'Sem reg.'}</text>
          <text x="${svgW - 6}" y="${y + 17}" text-anchor="end" fill="${pdfPctToneColor(apr)}"
            font-family="'JetBrains Mono', monospace" font-size="10.5" font-weight="700">${safePdfPct(apr)}</text>
        </g>
      `;
    })
    .join('');

  return `
    ${blocksBannerHtml}
    <div class="pdf-subjects-svg-wrap">
      <div class="pdf-subjects-col-head">
        <span>Matéria</span>
        <span>Desempenho (Seguros / Dúvida / Erros · tracejado = 90%)</span>
        <span>Cob. · Vol. · Apr.</span>
      </div>
      <svg class="pdf-svg-chart" viewBox="0 0 ${svgW} ${svgH}" width="100%" role="img" aria-label="Cobertura e desempenho por matéria">
        ${rowsSvg}
      </svg>
    </div>
  `;
}

function renderMentorNoteField(title, value, hint) {
  const clean = String(value || '').trim();
  if (clean) {
    return `
      <div class="pdf-mentor-box">
        <h4>${escapePdfHtml(title)}</h4>
        <div class="pdf-mentor-text">${escapePdfHtml(clean).replace(/\n/g, '<br>')}</div>
      </div>
    `;
  }
  return `
    <div class="pdf-mentor-box">
      <h4>${escapePdfHtml(title)}</h4>
      <p class="pdf-mentor-hint">${escapePdfHtml(hint)}</p>
      <div class="pdf-ruled-lines">
        <span></span>
        <span></span>
        <span></span>
      </div>
    </div>
  `;
}

/**
 * Monta o HTML completo do Relatório Executivo de Mentoria (A4 / Carta).
 */
export function buildMentorshipReportHtml(state = {}, config = {}, mentorNotes = {}, now = new Date()) {
  const analytics = state.analytics || {};
  const kpis = analytics.kpis || {};
  const goalData = state.goal || null;
  const hoursSummary = state.hoursLogSummary || null;
  const reviewQueue = analytics.review?.queue || [];
  const activeCycles = analytics.activeCycles || [];

  const profileId = safePdfText(config.id, 'perfil');
  const isTrtRs = profileId === 'trt-rs';
  const studentLabelTitle = isTrtRs ? 'Mentorando(a)' : 'Estudante / Mentorando(a)';
  const studentName = safePdfText(state.studentName || config.studentName, 'Não informado');
  const courseTitle = safePdfText(
    String(config.appTitle || '')
      .replace(/^Painel de Estudo\s*[—–-]\s*/i, '')
      .trim() || config.id,
    'Plano de Estudos'
  );

  const structureMode =
    analytics.structureMode || goalData?.goal?.structureMode || config?.studyGoal?.structureMode || 'completo';
  const isEnxuto = structureMode === 'enxuto';
  const structureLabel = isEnxuto ? 'Enxuto (1 bloco único/tópico)' : 'Padrão Completo (Blocos A, B e C)';

  const targetWeeks = safePdfNum(goalData?.goal?.targetWeeks ?? config?.studyGoal?.targetWeeks);
  const daysPerWeek = safePdfNum(goalData?.goal?.daysPerWeek ?? config?.studyGoal?.daysPerWeek);
  const hoursPerDay = safePdfNum(goalData?.goal?.hoursPerDay ?? config?.studyGoal?.hoursPerDay);
  const blockMinutes = safePdfNum(goalData?.goal?.blockMinutes ?? config?.studyGoal?.blockMinutes);
  const startDateBR = safePdfText(goalData?.timeline?.startDateBR || formatISODateToBR(config?.studyGoal?.startDate));
  const endDateBR = safePdfText(goalData?.timeline?.endDateBR);
  const remainingDays = safePdfNum(goalData?.timeline?.remainingDays);

  const emittedAt = now.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });

  const periodAuto =
    startDateBR !== '—' && endDateBR !== '—'
      ? `${startDateBR} a ${endDateBR}${targetWeeks ? ` (${targetWeeks} sem.)` : ''}`
      : targetWeeks
        ? `Horizonte de ${targetWeeks} semanas`
        : 'Período integral da planilha';
  const periodLabel = safePdfText(mentorNotes.periodLabel, periodAuto);

  // KPIs sanitizados
  const totalQ = safePdfNum(kpis.totalQuestoes) ?? 0;
  const acertosTot = safePdfNum(kpis.acertosTotal) ?? 0;
  const errosTot = safePdfNum(kpis.erros) ?? 0;
  const aprGeral = safePdfNum(kpis.aproveitamentoGeral);
  const taxaSeg = safePdfNum(kpis.taxaConfianca);
  const filtrosInit = safePdfNum(kpis.filtrosIniciados) ?? 0;
  const filtrosTot = safePdfNum(kpis.filtrosTotal) ?? 0;
  const editalPct = filtrosTot > 0 ? (filtrosInit / filtrosTot) * 100 : null;

  const execHours = safePdfNum(hoursSummary?.totalHours) ?? 0;
  const estHours = safePdfNum(hoursSummary?.estimatedHours ?? goalData?.pace?.hoursNeeded);
  const pctEstHours = estHours && estHours > 0 ? (execHours / estHours) * 100 : null;

  const weekHours = safePdfNum(hoursSummary?.weekHours) ?? 0;
  const weekTarget = safePdfNum(hoursSummary?.weeklyTargetHours ?? goalData?.pace?.hoursPerWeekBudget);
  const weekDelta = weekTarget !== null ? weekHours - weekTarget : null;
  let rhythmStatus = 'Sem meta semanal';
  let rhythmTone = 'neutral';
  if (weekTarget !== null && weekTarget > 0) {
    if (weekDelta >= 0.05) {
      rhythmStatus = `Adiantado (+${safePdfHours(weekDelta)})`;
      rhythmTone = 'success';
    } else if (weekDelta <= -0.05) {
      rhythmStatus = `Atrasado (-${safePdfHours(Math.abs(weekDelta))})`;
      rhythmTone = 'danger';
    } else {
      rhythmStatus = 'No ritmo exato';
      rhythmTone = 'success';
    }
  } else if (goalData?.feasibility?.label) {
    rhythmStatus = safePdfText(goalData.feasibility.label);
    rhythmTone = goalData.feasibility.tone || 'neutral';
  }

  // Gráficos vetoriais
  const evolutionChart = buildPdfEvolutionSvg(activeCycles, hoursSummary?.sortedEntries || []);
  const distributionHtml = buildPdfDistributionSvg(kpis);
  const subjectsAndBlocksHtml = buildPdfSubjectsAndBlocksHtml(analytics, isEnxuto);

  // Diagnóstico 1: Top tópicos com menor aproveitamento (ou maior dúvida)
  const lowestTopics = (analytics.enrichedItems || [])
    .filter((it) => (safePdfNum(it.totals?.total) || 0) > 0)
    .sort((a, b) => {
      const aa = safePdfNum(a.totals?.aproveitamento) ?? 100;
      const bb = safePdfNum(b.totals?.aproveitamento) ?? 100;
      if (aa !== bb) return aa - bb;
      return (safePdfNum(b.totals?.doubtRate) ?? 0) - (safePdfNum(a.totals?.doubtRate) ?? 0);
    })
    .slice(0, 6);

  const lowestTopicsRowsHtml =
    lowestTopics.length > 0
      ? lowestTopics
          .map(
            (it) => `
          <tr>
            <td><strong>${escapePdfHtml(safePdfText(it.sigla))}</strong> · ${escapePdfHtml(safePdfText(it.materia))}</td>
            <td>${escapePdfHtml(safePdfText(it.filtro))}${!isEnxuto && it.bloco ? ` <span class="pdf-chip">Bl. ${escapePdfHtml(it.bloco)}</span>` : ''}</td>
            <td class="num">${safePdfInt(it.totals?.total, '0')}</td>
            <td class="num">${safePdfPct(it.totals?.doubtRate, 0)}</td>
            <td class="num"><strong style="color:${pdfPctToneColor(it.totals?.aproveitamento)};">${safePdfPct(it.totals?.aproveitamento)}</strong></td>
          </tr>
        `
          )
          .join('')
      : `<tr><td colspan="5" class="pdf-table-empty">Nenhum tópico com questões registradas ainda.</td></tr>`;

  // Diagnóstico 2: Fila de revisão prioritária
  const topReview = reviewQueue.slice(0, 8);
  const reviewRowsHtml =
    topReview.length > 0
      ? topReview
          .map((it) => {
            const c = it.latestCycle || {};
            const days = safePdfNum(it.daysSinceLast);
            const reason = safePdfText((it.reviewReasons || [])[0], 'Revisão sugerida');
            return `
              <tr>
                <td class="num"><span class="pdf-prio-pill ${it.reviewScore >= 55 ? 'is-high' : 'is-med'}">${safePdfInt(it.reviewScore, '0')}</span></td>
                <td><strong>${escapePdfHtml(safePdfText(it.sigla))}</strong> · ${escapePdfHtml(safePdfText(it.filtro))}${!isEnxuto && it.bloco ? ` <span class="pdf-chip">Bl. ${escapePdfHtml(it.bloco)}</span>` : ''}</td>
                <td class="num">C${safePdfInt(c.cycleNum, '1')} · ${safePdfPct(c.aproveitamento)}</td>
                <td class="num">${days !== null ? `${days}d` : '—'}</td>
                <td>${escapePdfHtml(reason)}</td>
              </tr>
            `;
          })
          .join('')
      : `<tr><td colspan="5" class="pdf-table-empty">Sem alertas críticos na fila de revisão.</td></tr>`;

  // Diagnóstico 3: Últimos lançamentos de horas & conteúdo trabalhado
  const recentHours = (hoursSummary?.sortedEntries || []).slice(0, 8);
  const hoursRowsHtml =
    recentHours.length > 0
      ? recentHours
          .map((e) => {
            const obs = safePdfText(e.observacao, '');
            const conteudo = safePdfText(e.conteudo, '—');
            return `
              <tr>
                <td class="num">${escapePdfHtml(formatISODateToBR(e.date))}</td>
                <td>${escapePdfHtml(safePdfText(e.materia, 'Geral'))}</td>
                <td><span class="pdf-chip">${escapePdfHtml(safePdfText(e.tipo, 'Estudo'))}</span></td>
                <td class="num"><strong>${escapePdfHtml(formatMinutesCompact(e.minutos || (e.horas || 0) * 60))}</strong></td>
                <td>${escapePdfHtml(conteudo)}${obs ? `<div class="pdf-obs-line">Obs.: ${escapePdfHtml(obs)}</div>` : ''}</td>
              </tr>
            `;
          })
          .join('')
      : `<tr><td colspan="5" class="pdf-table-empty">Nenhum lançamento diário registrado em "Log de Horas" ainda.</td></tr>`;

  const hoursByTypeHtml =
    (hoursSummary?.byType || []).length > 0
      ? `<div class="pdf-type-pills">${hoursSummary.byType
          .slice(0, 6)
          .map(
            (t) =>
              `<span class="pdf-type-pill"><strong>${escapePdfHtml(safePdfText(t.tipo))}</strong>: ${safePdfHours(t.horas)} (${safePdfPct(t.pct, 0)})</span>`
          )
          .join('')}</div>`
      : '';

  return `
    <article class="pdf-doc" data-paper-size="${escapePdfHtml(mentorNotes.paperSize || 'A4')}">
      <!-- Cabeçalho Executivo de Mentoria -->
      <header class="pdf-header">
        <div class="pdf-header-brand">
          <div class="pdf-monogram">EST</div>
          <div>
            <div class="pdf-kicker">RELATÓRIO EXECUTIVO DE MENTORIA</div>
            <h1 class="pdf-title">${escapePdfHtml(courseTitle)}</h1>
          </div>
        </div>
        <div class="pdf-header-stamp">
          <span class="pdf-struct-badge">${escapePdfHtml(structureLabel)}</span>
          <small>Emitido em ${escapePdfHtml(emittedAt)}</small>
        </div>
      </header>

      <section class="pdf-meta-grid">
        <div class="pdf-meta-item">
          <span>${escapePdfHtml(studentLabelTitle)}</span>
          <strong>${escapePdfHtml(studentName)}</strong>
        </div>
        <div class="pdf-meta-item">
          <span>Período / Horizonte</span>
          <strong>${escapePdfHtml(periodLabel)}</strong>
        </div>
        <div class="pdf-meta-item">
          <span>Meta &amp; Ritmo Configurado</span>
          <strong>${daysPerWeek !== null ? `${daysPerWeek}d/sem` : '—'} · ${hoursPerDay !== null ? `${String(hoursPerDay).replace('.', ',')}h/dia` : '—'} · ${blockMinutes !== null ? `${blockMinutes} min/bl.` : '—'}</strong>
        </div>
        <div class="pdf-meta-item">
          <span>Perfil · Prazo</span>
          <strong>${escapePdfHtml(profileId)}${remainingDays !== null ? ` · ${remainingDays} dias restantes` : ''}</strong>
        </div>
      </section>

      <!-- KPIs Principais -->
      <section class="pdf-section">
        <h2 class="pdf-section-title">1. Indicadores-Chave de Desempenho (KPIs)</h2>
        <div class="pdf-kpi-grid">
          <div class="pdf-kpi-card">
            <span class="pdf-kpi-label">Questões Resolvidas</span>
            <strong class="pdf-kpi-value">${safePdfInt(totalQ, '0')}</strong>
            <span class="pdf-kpi-sub">${safePdfInt(acertosTot, '0')} acertos · ${safePdfInt(errosTot, '0')} erros</span>
          </div>
          <div class="pdf-kpi-card is-${pdfToneClass(aprGeral)}">
            <span class="pdf-kpi-label">Aproveitamento Geral</span>
            <strong class="pdf-kpi-value" style="color:${pdfPctToneColor(aprGeral)};">${safePdfPct(aprGeral)}</strong>
            <span class="pdf-kpi-sub">${aprGeral !== null ? (aprGeral >= 90 ? 'Acima da meta (90%)' : 'Meta de referência: 90%') : 'Sem questões registradas'}</span>
          </div>
          <div class="pdf-kpi-card">
            <span class="pdf-kpi-label">Taxa de Segurança</span>
            <strong class="pdf-kpi-value">${safePdfPct(taxaSeg)}</strong>
            <span class="pdf-kpi-sub">${safePdfInt(kpis.acertosSeguros, '0')} seguros · ${safePdfInt(kpis.acertosDuvida, '0')} c/ dúvida</span>
          </div>
          <div class="pdf-kpi-card">
            <span class="pdf-kpi-label">Cobertura do Edital</span>
            <strong class="pdf-kpi-value">${safePdfPct(editalPct)}</strong>
            <span class="pdf-kpi-sub">${safePdfInt(filtrosInit, '0')}/${safePdfInt(filtrosTot, '0')} tópicos · ${isEnxuto ? 'bloco único' : `${safePdfInt(kpis.blocosPreenchidos, '0')}/${safePdfInt(kpis.blocosTotal, '0')} blocos`}</span>
          </div>
          <div class="pdf-kpi-card">
            <span class="pdf-kpi-label">Horas Executadas vs. Estimadas</span>
            <strong class="pdf-kpi-value">${safePdfHours(execHours)} <small>/ ${safePdfHours(estHours)}</small></strong>
            <span class="pdf-kpi-sub">${pctEstHours !== null ? `${safePdfPct(pctEstHours)} do esforço estimado` : 'Sem estimativa ativa'}</span>
          </div>
          <div class="pdf-kpi-card is-${rhythmTone}">
            <span class="pdf-kpi-label">Saldo / Ritmo Semanal</span>
            <strong class="pdf-kpi-value">${safePdfHours(weekHours)} <small>/ ${safePdfHours(weekTarget)}</small></strong>
            <span class="pdf-kpi-sub">${escapePdfHtml(rhythmStatus)}${hoursSummary?.weekStartBR ? ` (${escapePdfHtml(hoursSummary.weekStartBR)}–${escapePdfHtml(hoursSummary.weekEndBR)})` : ''}</span>
          </div>
        </div>
      </section>

      <!-- Gráficos de Desempenho (Vetorial SVG) -->
      <section class="pdf-section pdf-avoid-break">
        <h2 class="pdf-section-title">2. Gráficos de Desempenho</h2>
        <div class="pdf-charts-row-2">
          <div class="pdf-chart-card">
            <div class="pdf-chart-card-head">
              <h3>${escapePdfHtml(evolutionChart.title)}</h3>
              <p>${escapePdfHtml(evolutionChart.subtitle)}</p>
            </div>
            ${evolutionChart.svg}
          </div>
          <div class="pdf-chart-card">
            <div class="pdf-chart-card-head">
              <h3>Distribuição de Acertos e Erros</h3>
              <p>Equilíbrio entre segurança conceitual, dúvidas e lacunas</p>
            </div>
            ${distributionHtml}
          </div>
        </div>
      </section>

      <!-- Cobertura e Desempenho por Matéria / Bloco -->
      <section class="pdf-section pdf-avoid-break">
        <h2 class="pdf-section-title">3. Cobertura e Desempenho por Matéria ${isEnxuto ? '(Consolidado — Modo Enxuto)' : '(Estrutura Blocos A, B e C)'}</h2>
        <div class="pdf-chart-card">
          ${subjectsAndBlocksHtml}
        </div>
      </section>

      ${
        goalData?.priorityCoverage?.tiers?.length
          ? `
      <!-- Cobertura por Faixa de Incidência (P1, P2, P3) -->
      <section class="pdf-section pdf-avoid-break">
        <h2 class="pdf-section-title">3.1. Cobertura por Faixa de Incidência em Prova (P1 · P2 · P3)</h2>
        <table class="pdf-table">
          <thead>
            <tr>
              <th>Faixa / Peso</th>
              <th class="num">Tópicos Estudados</th>
              <th class="num">Cobertura</th>
              <th class="num">${isEnxuto ? 'Tópicos Rest.' : 'Blocos Rest.'}</th>
              <th class="num">Horas Est.</th>
              <th class="num">Aproveitamento</th>
            </tr>
          </thead>
          <tbody>
            ${goalData.priorityCoverage.tiers
              .map(
                (t) => `
              <tr>
                <td><strong style="color:${t.color};">${escapePdfHtml(t.code)}</strong> · ${escapePdfHtml(t.label)} <span class="pdf-chip">peso ${t.weight}</span></td>
                <td class="num">${safePdfInt(t.studiedTopics, '0')}/${safePdfInt(t.totalTopics, '0')}</td>
                <td class="num"><strong>${safePdfPct(t.pctConcluido)}</strong></td>
                <td class="num">${safePdfInt(t.remainingBlocks, '0')}</td>
                <td class="num">${safePdfHours(t.estimatedHours)}</td>
                <td class="num">${t.aproveitamento !== null ? `<strong style="color:${pdfPctToneColor(t.aproveitamento)};">${safePdfPct(t.aproveitamento)}</strong>` : '—'}</td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      </section>
      `
          : ''
      }

      <!-- Diagnóstico para Mentoria -->
      <section class="pdf-section pdf-avoid-break">
        <h2 class="pdf-section-title">4. Diagnóstico para Mentoria</h2>

        <div class="pdf-diag-block">
          <h3>Pontos Críticos — Menor Aproveitamento / Maior Dúvida</h3>
          <table class="pdf-table">
            <thead>
              <tr>
                <th style="width:26%;">Matéria</th>
                <th>Tópico</th>
                <th class="num" style="width:10%;">Quest.</th>
                <th class="num" style="width:10%;">Dúvida</th>
                <th class="num" style="width:12%;">Apr. (%)</th>
              </tr>
            </thead>
            <tbody>${lowestTopicsRowsHtml}</tbody>
          </table>
        </div>

        <div class="pdf-diag-block">
          <h3>Fila de Revisão Prioritária (${safePdfInt(reviewQueue.length, '0')} pendente${reviewQueue.length === 1 ? '' : 's'})</h3>
          <table class="pdf-table">
            <thead>
              <tr>
                <th class="num" style="width:8%;">Prio.</th>
                <th>Matéria / Tópico</th>
                <th class="num" style="width:15%;">Últ. Ciclo</th>
                <th class="num" style="width:9%;">Há</th>
                <th style="width:28%;">Motivo Principal</th>
              </tr>
            </thead>
            <tbody>${reviewRowsHtml}</tbody>
          </table>
        </div>

        <div class="pdf-diag-block">
          <h3>Últimos Lançamentos de Horas &amp; Conteúdo Trabalhado</h3>
          ${hoursByTypeHtml}
          <table class="pdf-table">
            <thead>
              <tr>
                <th class="num" style="width:12%;">Data</th>
                <th style="width:22%;">Matéria</th>
                <th style="width:14%;">Tipo</th>
                <th class="num" style="width:11%;">Tempo</th>
                <th>Conteúdo Trabalhado / Observações</th>
              </tr>
            </thead>
            <tbody>${hoursRowsHtml}</tbody>
          </table>
        </div>
      </section>

      <!-- Bloco de Encaminhamento do Mentor -->
      <section class="pdf-section pdf-avoid-break">
        <h2 class="pdf-section-title">5. Encaminhamento da Mentoria</h2>
        <div class="pdf-mentor-grid">
          ${renderMentorNoteField('Pontos de atenção', mentorNotes.attentionPoints, 'Tópicos com alta dúvida, gargalos de banca ou lacunas conceituais a atacar.')}
          ${renderMentorNoteField('Ajuste de meta / ritmo', mentorNotes.paceAdjustment, 'Eventual revisão de horas/dia, semanas de horizonte ou distribuição entre teoria e questões.')}
          ${renderMentorNoteField('Próximos passos da semana', mentorNotes.nextSteps, 'Ações prioritárias acordadas entre mentor e aluno até o próximo encontro.')}
        </div>
      </section>

      <footer class="pdf-footer">
        <span>Painel de Estudo · Relatório de Mentoria (${escapePdfHtml(profileId)})</span>
        <span>${escapePdfHtml(studentName)} · ${escapePdfHtml(structureLabel)} · Emitido em ${escapePdfHtml(emittedAt)}</span>
      </footer>
    </article>
  `;
}

/**
 * Monta e aciona a impressão nativa formatada (A4 ou Carta), restaurando o título da página após concluir.
 */
export function triggerMentorshipPdfPrint(state, config, mentorNotes = {}) {
  const root = document.getElementById('pdf-print-root');
  if (!root) return false;

  const html = buildMentorshipReportHtml(state, config, mentorNotes, new Date());
  root.innerHTML = html;

  const paper = mentorNotes.paperSize === 'Letter' ? 'letter' : 'A4';
  let pageStyle = document.getElementById('pdf-dynamic-page-style');
  if (!pageStyle) {
    pageStyle = document.createElement('style');
    pageStyle.id = 'pdf-dynamic-page-style';
    document.head.appendChild(pageStyle);
  }
  pageStyle.textContent = `@media print { @page { size: ${paper} portrait; margin: 11mm 12mm; } }`;

  const prevTitle = document.title;
  const slug = String(config?.id || 'estudo').replace(/[^a-z0-9-_]+/gi, '-');
  const todayStr = new Date().toISOString().slice(0, 10);
  document.title = `Relatorio-Mentoria-${slug}-${todayStr}`;
  document.body.classList.add('is-printing-mentorship-pdf');

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    document.title = prevTitle;
    document.body.classList.remove('is-printing-mentorship-pdf');
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);

  // Pequeno delay para garantir layout/paint dos SVGs antes de abrir o diálogo de impressão/PDF
  setTimeout(() => {
    try {
      window.print();
    } finally {
      setTimeout(cleanup, 1200);
    }
  }, 80);

  return true;
}
