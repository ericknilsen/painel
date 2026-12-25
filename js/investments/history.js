// Monthly snapshots of the portfolio, in its `history` spreadsheet: one row per month, always in CAD.
// A scheduled script inside that spreadsheet writes them at the start of each month. The dashboard only reads.
const HISTORY_TAB = 'Histórico';

// null if any value is missing: an incomplete snapshot would spoil the comparison.
function snapshotOf(data, today = new Date()) {
  const { items, otherAssets, rates, warnings } = data;
  if (warnings.length || !items.length || [...items, ...otherAssets].some((i) => i.cad === null)) return null;
  const n = (v) => Math.round(v * 100) / 100;
  const twoDigits = (v) => String(v).padStart(2, '0');
  const month = today.getFullYear() + '-' + twoDigits(today.getMonth() + 1);
  const snapshot = new Map([['Mês', month], ['Atualizado em', month + '-' + twoDigits(today.getDate())], ['Investimentos', n(sum(items))],
    ['Outros bens', n(sum(otherAssets))], ['Patrimônio', n(sum(items) + sum(otherAssets))], ['CAD/USD', rates.USD], ['CAD/BRL', rates.BRL]]);
  groupBy(items, 'assetClass').forEach((g) => snapshot.set('Classe: ' + g.name, n(g.total)));
  groupBy(items, 'institution').forEach((g) => snapshot.set('Instituição: ' + g.name, n(g.total)));
  return snapshot;
}

async function readHistory(token) {
  const p = new URLSearchParams({ valueRenderOption: 'UNFORMATTED_VALUE', ranges: "'" + HISTORY_TAB + "'" });
  return (await requestSheet(token, '/values:batchGet?' + p, {}, portfolio.history)).valueRanges[0].values || [];
}

// Snapshots from the sheet, oldest to newest, with the current one in place of this month's.
function snapshotsFrom(rows, now) {
  const names = (rows[0] || []).map(cellText);
  const snapshots = new Map();
  rows.slice(1).forEach((l) => {
    const v = (c) => cellNumber(l[names.indexOf(c)]);
    const month = cellText(l[names.indexOf('Mês')]);
    if (/^\d{4}-(0[1-9]|1[0-2])$/.test(month) && v('Patrimônio') !== null) {
      snapshots.set(month, { month, total: v('Patrimônio'), investments: v('Investimentos'), rates: { CAD: 1, USD: v('CAD/USD'), BRL: v('CAD/BRL') } });
    }
  });
  if (now) {
    snapshots.set(now.get('Mês'), { month: now.get('Mês'), total: now.get('Patrimônio'), investments: now.get('Investimentos'),
      rates: { CAD: 1, USD: now.get('CAD/USD'), BRL: now.get('CAD/BRL') } });
  }
  return [...snapshots.values()].sort((a, b) => a.month.localeCompare(b.month));
}

// Each snapshot uses the exchange rate of its own month. By year, the last snapshot of the year counts.
function renderTrend() {
  const { rates } = state.data;
  const loaded = state.history || state.historyError;
  const snapshots = loaded ? snapshotsFrom(state.history || [], state.snapshot) : [];
  $('trend').hidden = !snapshots.length && !state.historyError;
  if ($('trend').hidden) return;
  const years = new Map(snapshots.map((f) => [f.month.slice(0, 4), f]));
  const byYear = state.period === 'year';
  $('periods').replaceChildren(...[['month', 'Last 12 months'], ['year', 'By year']].map(([k, label]) => {
    const b = button(t(label), '', () => { state.period = k; renderTrend(); animateCharts('#snapshots'); });
    b.setAttribute('aria-pressed', byYear === (k === 'year'));
    return b;
  }));
  const points = (byYear ? [...years.values()] : snapshots).map((f) => {
    const rate = f.rates[state.currency] || rates[state.currency];
    const [year, month] = f.month.split('-').map(Number);
    return { month: f.month, date: new Date(year, month - 1, 1), x: byYear ? year : year * 12 + month, // position in time: a month with no snapshot leaves a gap
      total: f.total * rate, investments: f.investments === null ? null : f.investments * rate };
  });
  points.forEach((f, k) => {
    f.change = Object.fromEntries(SERIES.map(([field]) => [field, k && points[k - 1][field] && f[field] !== null ? (f[field] / points[k - 1][field] - 1) * 100 : null]));
  });
  const name = (f) => (byYear ? f.month.slice(0, 4) : f.date.toLocaleDateString(Language.local(), { month: 'long', year: 'numeric' }));
  const shortLabel = (f) => (byYear ? f.month.slice(0, 4)
    : f.date.toLocaleDateString(Language.local(), { month: 'short' }).replace('.', '') + (Language.current === 'en' ? ' ' : '/') + f.month.slice(2, 4));
  const latest = points[points.length - 1];
  const block = el('div', 'block');
  if (latest) {
    // The most recent values double as the legend of the lines.
    block.append(el('div', 'name', name(latest)),
      ...SERIES.filter(([field]) => latest[field] !== null).map(([field, label, color]) => {
        const change = dayChange(latest.change[field]);
        if (change) change.title = '';
        return row(el('span', '', el('span', 'dot ' + color), t(label)), el('span', '', change, change && ' ', snapshotMoney(latest[field])), 'legend');
      }),
      lineChart(byYear ? points : points.filter((f) => f.x > latest.x - 12), name, shortLabel));
  }
  $('snapshots').replaceChildren(...(state.historyError ? [el('p', 'sub block', t('Could not read the history.') + ' ' + state.historyError)] : []), ...(latest ? [block] : []));
}

const SERIES = [['total', 'Net worth', 'c1'], ['investments', 'Investments', 'c2']];
const snapshotMoney = (v) => (state.concealed ? '••••' : money(v, state.currency));

// Round values for the axis, covering the smallest to the largest. The axis does not start at zero, so the change is visible.
function axisTicks(min, max) {
  const gap = (max - min) * 0.1 || max * 0.05 || 1;
  const raw = (max - min + 2 * gap) / 3;
  const base = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].find((m) => m * base >= raw) * base;
  const start = Math.max(0, Math.floor((min - gap) / step));
  const marks = [];
  for (let k = start; marks.length < 2 || marks[marks.length - 1] < max + gap / 2; k++) marks.push(k * step);
  return marks;
}

// Net worth and investments over time. Drawn at the screen width, so the text does not shrink on a phone.
function lineChart(points, name, shortLabel) {
  const svg = (tag, attrs, text) => {
    const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.entries(attrs).forEach(([k, v]) => e.setAttribute(k, v));
    if (text) e.textContent = text;
    return e;
  };
  const width = Math.max(240, $('snapshots').clientWidth - 32);
  const [height, top, bottom] = [200, 12, 26];
  const left = state.concealed ? 12 : 58;
  const right = 16;
  const values = points.flatMap((f) => SERIES.map(([field]) => f[field])).filter((v) => v !== null);
  const marks = axisTicks(Math.min(...values), Math.max(...values));
  const [y0, y1] = [marks[0], marks[marks.length - 1]];
  const [x0, x1] = [points[0].x, points[points.length - 1].x];
  const px = (f) => (x1 === x0 ? (left + width - right) / 2 : left + 8 + (f.x - x0) / (x1 - x0) * (width - left - right - 8));
  const py = (v) => height - bottom - (v - y0) / (y1 - y0) * (height - top - bottom);
  const summary = (f) => SERIES.filter(([field]) => f[field] !== null).map(([field, label]) => {
    const change = dayChange(f.change[field]);
    return t(label) + ': ' + snapshotMoney(f[field]) + (change && ' ' + change.textContent);
  });
  const g = svg('svg', { width: width, height: height, viewBox: `0 0 ${width} ${height}`, class: 'trend', role: 'img',
    'aria-label': points.map((f) => name(f) + ': ' + summary(f).join(', ')).join('; ') });
  const axisLabel = (v) => v.toLocaleString(Language.local(), { notation: 'compact', maximumFractionDigits: 2 });
  marks.forEach((v) => {
    g.append(svg('line', { x1: left, x2: width, y1: py(v), y2: py(v), class: 'grid-line' }));
    if (!state.concealed) g.append(svg('text', { x: left - 8, y: py(v) + 4, 'text-anchor': 'end' }, axisLabel(v)));
  });
  // Dates from last to first, skipping the ones that would overlap the next.
  let free = Infinity;
  [...points].reverse().forEach((f) => {
    if (px(f) > free - 54) return;
    free = px(f);
    g.append(svg('text', { x: Math.min(px(f), width - 20), y: height - 6, 'text-anchor': 'middle' }, shortLabel(f)));
  });
  // When points are very close, the dots would cover the line: only the last one stays.
  const crowded = points.some((f, k) => k && px(f) - px(points[k - 1]) < 16);
  [...SERIES].reverse().forEach(([field, , color]) => {
    const present = points.filter((f) => f[field] !== null);
    g.append(svg('polyline', { points: present.map((f) => px(f) + ',' + py(f[field])).join(' '), class: 'curve ' + color, pathLength: 1 }),
      ...present.filter((f, k) => !crowded || k === present.length - 1).map((f) => svg('circle', { cx: px(f), cy: py(f[field]), r: 4.5, class: 'snapshotPoint ' + color })));
  });
  points.forEach((f, k) => {
    const startX = k ? (px(points[k - 1]) + px(f)) / 2 : 0;
    const end = k < points.length - 1 ? (px(f) + px(points[k + 1])) / 2 : width;
    const target = svg('rect', { x: startX, y: 0, width: end - startX, height: height, class: 'hitArea' });
    target.dataset.tip = [name(f), ...summary(f)].join('\n');
    g.append(target);
  });
  return g;
}

// After each read, without delaying the screen.
async function fetchHistory(token) {
  if (!portfolio.history) return; // this portfolio has no monthly snapshots
  try {
    state.history = await readHistory(token);
    state.historyError = null;
  } catch (e) {
    state.historyError = e.message;
  }
  renderTrend();
}
