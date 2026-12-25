// Spending screen: reads the CONFIG.spending spreadsheet, shared by two people, always in CAD. expense-form.js does the writing.
const EXPENSE_TYPES = { House: ['House', 'Casa', 1], Groceries: ['Groceries', 'Mercado', 2], Car: ['Car', 'Carro', 3], Utilities: ['Utilities', 'Contas', 4], Other: ['Other', 'Outros', 5] };
const expenseTypeName = (type) => (Object.hasOwn(EXPENSE_TYPES, type) ? EXPENSE_TYPES[type][Language.current === 'pt' ? 1 : 0] : type);
// Each category has an icon in its own color; the ones not listed use the tag.
const EXPENSE_ICONS = {
  House: ['M3 11.5L12 4l9 7.5', 'M5.5 9.5V20h13V9.5', 'M10 20v-5.5h4V20'],
  Groceries: ['M2.5 4h2.6l2.4 11h10.3l2.2-8H6', 'M9 19.5v.01', 'M16.5 19.5v.01'],
  Car: ['M3.5 17v-4.5L6 6.5h12l2.5 6V17z', 'M3.5 12.5h17', 'M6.5 17v2.5', 'M17.5 17v2.5'],
  Utilities: ['M13 2.5L5 13.5h6l-1 8 8-11h-6z'],
  Other: ['M3.5 3.5h8l9 9-8 8-9-9z', 'M8 8v.01'],
};
const expenseColor = (type) => 'c' + (Object.hasOwn(EXPENSE_TYPES, type) ? EXPENSE_TYPES[type][2] : 0);
function svg(tag, attrs) {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  return e;
}
function strokes(paths, className = '') {
  const e = svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true', class: className });
  e.append(...paths.map((d) => svg('path', { d })));
  return e;
}
const expenseIcon = (type) => strokes(EXPENSE_ICONS[Object.hasOwn(EXPENSE_ICONS, type) ? type : 'Other'], 'expenseIcon ' + expenseColor(type));
// The extra payment reduces the house debt: it is money saved, not consumption.
const isExtra = (g) => /^mortgage extra$/i.test(g.item);
const cadMoney = (v, casas = 0) => (state.concealed ? '••••' : money(v, 'CAD', casas));
const sumAmounts = (list) => list.reduce((s, g) => s + g.amount, 0);
const monthOf = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
const monthToDate = (month) => new Date(Number(month.slice(0, 4)), Number(month.slice(5)) - 1, 1);
const monthName = (month, options = { month: 'long', year: 'numeric' }) => monthToDate(month).toLocaleDateString(Language.local(), options);

// The person paid for something of their own: it counts as their spending, but is not split or settled.
const INDIVIDUAL = 'Individual';
const splitRatio = (shares) => shares.map((p) => fmt(p.share * 100, 0)).join('/');

// The sheet sends the date as a number of days; if it was typed as text, it comes as day/month/year.
function dateFromSheet(v) {
  if (typeof v === 'number' && v > 0) return new Date(1899, 11, 30 + Math.floor(v));
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(cellText(v));
  const d = m && new Date(m[3], m[2] - 1, m[1]);
  return d && d.getMonth() === m[2] - 1 ? d : null;
}

async function readSpending(token) {
  const tabs = ['Expenses', 'Income', 'Paid', 'Aggregate'];
  const p = new URLSearchParams({ valueRenderOption: 'UNFORMATTED_VALUE' });
  tabs.forEach((a) => p.append('ranges', "'" + a + "'"));
  const ranges = (await requestSheet(token, '/values:batchGet?' + p, {}, CONFIG.spending)).valueRanges;
  return buildSpending(Object.fromEntries(tabs.map((a, i) => [a, ranges[i].values || []])));
}

function buildSpending(tabs) {
  const warnings = [];
  const read = (name, columns) => readTab(tabs[name], name, columns, warnings);
  // Optional column: without it, every expense is shared.
  const canBeIndividual = tabs.Expenses.some((l) => ['Type', 'Item', 'Value', 'Person', 'Date', INDIVIDUAL].every((c) => l.map(cellText).includes(c)));
  let skipped = 0;
  const withDate = (l) => {
    const amount = cellNumber(l.Value);
    const date = dateFromSheet(l.Date);
    if (amount === null || !date) { skipped++; return []; }
    return [{ type: cellText(l.Type) || 'Other', item: cellText(l.Item), person: cellText(l.Person), amount, date, month: monthOf(date), individual: /^yes$/i.test(cellText(l[INDIVIDUAL])),
      row: l._row, raw: { Type: l.Type, Item: l.Item, Value: l.Value, Person: l.Person, Date: l.Date, [INDIVIDUAL]: l[INDIVIDUAL] } }];
  };
  const filledIn = (l) => cellText(l.Item) || cellText(l.Value);
  const spending = read('Expenses', ['Type', 'Item', 'Value', 'Person', 'Date', ...(canBeIndividual ? [INDIVIDUAL] : [])]).filter(filledIn).flatMap(withDate);
  const payments = read('Paid', ['Person', 'Item', 'Value', 'Date']).filter(filledIn).flatMap(withDate);
  const incomes = new Map(); // for each person
  read('Income', ['Person', 'Value']).forEach((l) => incomes.set(cellText(l.Person), (incomes.get(cellText(l.Person)) || 0) + (cellNumber(l.Value) || 0)));
  const income = [...incomes.values()].reduce((s, v) => s + v, 0);
  const shares = read('Aggregate', ['Person', 'Proportion']).map((l) => ({ name: cellText(l.Person), share: cellNumber(l.Proportion) }))
    .filter((l) => l.name && l.share !== null);
  if (skipped) warnings.push(['Entries with no value or date, left out: {0}', skipped]);
  return { spending, payments, income, incomes, shares, canBeIndividual, warnings };
}

// Same calculation as the Aggregate tab: what each one spent and paid to the other, against their share.
// Individual expenses are left out.
// Returns who owes, to whom and how much; null if the split is not between two people.
function settlement(spending, payments, shares) {
  if (shares.length !== 2) return null;
  const sumOf = (list, name) => sumAmounts(list.filter((g) => g.person === name && !g.individual));
  const [a, b] = shares.map((p) => p.name);
  const net = sumOf(spending, a) - (sumOf(spending, a) + sumOf(spending, b)) * shares[0].share + sumOf(payments, a) - sumOf(payments, b);
  return net < 0 ? { debtor: a, creditor: b, amount: -net } : { debtor: b, creditor: a, amount: net };
}

function showScreen() {
  document.querySelector('main').dataset.screen = state.screen;
  $('screens').hidden = false;
  $('screens').replaceChildren(...[['investments', 'Investments'], ['spending', 'Spending']].map(([k, label]) => {
    const b = button(t(label), '', () => {
      state.screen = k;
      state.expenseNotice = state.settlementNotice = state.paymentNotice = null;
      sessionStorage.setItem('screen', k);
      showScreen();
      if (k === 'spending' && !state.spending) loadSpending();
    });
    b.setAttribute('aria-pressed', state.screen === k);
    return b;
  }));
  if (state.screen === 'spending') renderSpending();
  else if (state.data) { showActiveTab(); renderTrend(); renderExtras(); } // measurements that need the screen to be visible
}

async function loadSpending(token = Login.token()) {
  if (!token) return load(); // no valid access: signs in again
  state.spendingError = null;
  if (!state.spending) renderSpending();
  try {
    state.spending = await readSpending(token);
  } catch (e) {
    if (e.status === 401) { Login.forget(); return askSignIn('Your access has expired. Sign in again.'); }
    state.spending = null;
    state.spendingError = e.messageParts || [e.message];
  }
  renderSpending();
  renderExtras();
}

function renderSpending() {
  const box = $('spending');
  const { spending: data, spendingError: error } = state;
  if (error) return box.replaceChildren(el('p', 'notice', t('Could not read the sheet') + '. ' + t(...error)));
  if (!data) return box.replaceChildren(el('p', 'sub', t('Loading the sheet')));
  const warnings = data.warnings.map((a) => el('p', 'notice', t(...a)));
  const months = [...new Set(data.spending.map((g) => g.month))].sort();
  const addButton = button(t('Add expense'), 'action', () => openExpense());
  const notice = state.expenseNotice ? [state.expenseNotice] : [];
  if (!months.length) return box.replaceChildren(...warnings, ...notice, el('p', 'sub', t('No spending in the sheet.')), addButton);

  const today = new Date();
  const current = monthOf(today);
  // A month with only payments can be opened too, but it does not count in the spending averages.
  const withPayments = [...new Set([...months, ...data.payments.map((p) => p.month)])].sort();
  if (!withPayments.includes(state.month)) state.month = withPayments.includes(current) ? current : withPayments[withPayments.length - 1];
  const { month } = state;
  const k = withPayments.indexOf(month);
  const goTo = (m) => { state.month = m; state.expenseNotice = state.paymentNotice = null; state.openTypes.clear(); renderSpending(); };
  const ofMonth = data.spending.filter((g) => g.month === month);
  const consumption = ofMonth.filter((g) => !isExtra(g));
  const total = sumAmounts(consumption);

  const arrow = (sign, label, m) => {
    const b = button(sign, 'arrow', () => goTo(m));
    b.setAttribute('aria-label', t(label));
    b.disabled = !m;
    return b;
  };
  const [monthLabel, monthsPanel] = calendar(month, withPayments, current, goTo);
  const heading = el('div', 'month', arrow('‹', 'Previous month', withPayments[k - 1]), monthLabel, arrow('›', 'Next month', withPayments[k + 1]));

  // The same average as the dashed line in the chart.
  const { average } = lastTwelve(data.spending, months, current);
  const comparison = average === null ? '' : t(total > average ? '{0} more than the {1} monthly average' : '{0} less than the {1} monthly average', cadMoney(Math.abs(total - average)), cadMoney(average));

  const sections = [...warnings, heading, monthsPanel, el('div', 'total', cadMoney(total)), ...(comparison ? banner(month + ' average', total > average ? 'near' : 'info', comparison) : []), ...limitUsage(total, data.income * LIMIT, month, month === current)];
  const balance = settlement(data.spending, data.payments, data.shares);
  if (balance) {
    const settled = balance.amount < 0.005;
    sections.push(el('div', 'box block balance',
      el('div', 'name', settled ? t('All settled') : t('{0} owes {2} {1}', balance.debtor, cadMoney(balance.amount, 2), balance.creditor)),
      ...(settled ? [] : transferLinks(balance.amount)), ...(state.settlementNotice ? [state.settlementNotice] : []),
      button(t('Record payment'), 'action', () => openPayment(balance))));
  }
  sections.push(el('div', 'top holdings', el('h2', '', t('Categories')), addButton), ...notice, consumption.length ? categoryList(consumption, total) : el('p', 'sub', t('No expenses this month.')), ...spendingTrend(data, months, current, goTo),
    el('h2', '', t('Spending by type')), ...spendingDonut(data.spending, months, current),
    el('h2', '', t('Payments') + ' · ' + monthName(month)), ...(state.paymentNotice ? [state.paymentNotice] : []), monthPayments(data.payments.filter((p) => p.month === month)));
  box.replaceChildren(...sections);
}

// The month name opens a calendar: one year at a time, with only the months that have spending.
function calendar(month, months, current, goTo) {
  const panel = el('div', 'box block calendar');
  panel.id = 'calendar';
  panel.hidden = true;
  const years = [...new Set(months.map((m) => m.slice(0, 4)))];
  let year;
  const display = (a) => {
    year = a;
    const i = years.indexOf(year);
    const arrow = (sign, label, to) => {
      const b = button(sign, 'arrow', () => {
        display(to);
        const [before, after] = panel.querySelectorAll('.arrow');
        const same = sign === '‹' ? before : after;
        (same.disabled ? (same === before ? after : before) : same).focus();
      });
      b.setAttribute('aria-label', t(label));
      b.disabled = !to;
      return b;
    };
    const yearLabel = el('span', 'name', year);
    yearLabel.setAttribute('role', 'status');
    panel.replaceChildren(el('div', 'month', arrow('‹', 'Previous year', years[i - 1]), yearLabel, arrow('›', 'Next year', years[i + 1])),
      el('div', 'monthGrid', ...Array.from({ length: 12 }, (_, n) => {
        const m = year + '-' + String(n + 1).padStart(2, '0');
        const b = button(monthName(m, { month: 'short' }).replace('.', ''), m === current ? 'thisMonth' : '', () => {
          goTo(m);
          document.querySelector('.monthLabel').focus();
        });
        b.setAttribute('aria-label', monthName(m));
        b.setAttribute('aria-pressed', m === month);
        b.disabled = !months.includes(m);
        return b;
      })));
  };
  const open = (show) => {
    if (show) display(month.slice(0, 4));
    panel.hidden = !show;
    name.setAttribute('aria-expanded', show);
  };
  const name = button(monthName(month), 'name monthLabel', () => open(panel.hidden));
  name.setAttribute('aria-controls', 'calendar');
  name.setAttribute('aria-expanded', false);
  panel.onkeydown = name.onkeydown = (e) => {
    if (e.key !== 'Escape' || panel.hidden) return;
    open(false);
    name.focus();
  };
  return [name, panel];
}

// The mobile address opens the bank's app; if it is not installed, nothing useful shows up. That is why the tip links to the website.
// On a phone the link opens the app; on a computer, the bank's website.
const BANKS = [
  { name: 'RBC', app: 'https://mobile.rbcroyalbank.com/', site: 'https://secure.royalbank.com/statics/login-service-ui/index#/full/signin?LANGUAGE=ENGLISH',
    steps: 'In RBC, tap Move Money, then Send an Interac e-Transfer.' },
  { name: 'Wealthsimple', app: 'https://app.wealthsimple.com/74rd/', site: 'https://my.wealthsimple.com/app/login',
    steps: 'In Wealthsimple, open your chequing account, then tap Interac e-Transfer.' },
];

// Some browsers block the modern copy, others the old one: one working is enough.
// The old one goes first because it is immediate, before the bank takes over the screen.
async function copyText(text) {
  const focused = document.activeElement;
  const field = el('textarea', '');
  field.value = text;
  field.readOnly = true;
  document.body.append(field);
  field.focus({ preventScroll: true });
  field.setSelectionRange(0, text.length);
  let copied = false;
  try { copied = document.execCommand('copy'); } catch { /* tries the modern one */ }
  field.remove();
  focused?.focus?.({ preventScroll: true });
  try { await navigator.clipboard.writeText(text); copied = true; } catch { /* the old one counts */ }
  return copied;
}

// Copies the amount and opens the chosen bank. The person sends the money there.
function transferLinks(amount) {
  const external = (content, className, href) => {
    const a = el('a', className, content);
    Object.assign(a, { href, target: '_blank', rel: 'noopener noreferrer' });
    return a;
  };
  const mobile = /iPhone|iPad|Android/.test(navigator.userAgent);
  const tip = el('p', 'sub');
  tip.setAttribute('role', 'status');
  const options = BANKS.map((bank) => {
    const open = external(state.data ? withIcon(bank.name, bank.name) : bank.name, 'check openBank', mobile ? bank.app : bank.site);
    open.setAttribute('aria-label', t('Transfer with {0}', bank.name));
    open.onclick = async () => {
      const copied = await copyText(amount.toFixed(2));
      tip.replaceChildren((copied ? t('Amount copied: {0}.', cadMoney(amount, 2)) : t('Could not copy. The amount is {0}.', cadMoney(amount, 2)))
        + ' ' + t(bank.steps),
        ...(mobile ? [' ', external(t('App did not open? Use the website.'), '', bank.site)] : []));
    };
    return open;
  });
  return [el('p', 'sub', t('Transfer with')), el('div', 'banks', ...options), tip];
}

// One entry; tapping it opens the edit form.
function tappable(g, ...content) {
  return asButton(() => openExpense(g), content);
}

function asButton(onTap, content) {
  const b = button('', 'item tappable', onTap);
  b.append(...content);
  return b;
}

// One row per category; tapping it opens the entries of the month.
// What each person sent the other in the month, from the Paid tab. Each person is a drawer that starts closed, showing only the total.
function monthPayments(payments) {
  if (!payments.length) return el('p', 'sub', t('No payments this month.'));
  const people = [...new Set(payments.map((p) => p.person))];
  return el('div', 'box', ...people.map((name) => {
    const list = payments.filter((p) => p.person === name).sort((a, b) => b.date - a.date || b.row - a.row);
    const isOpen = state.openPayers.has(name);
    const header = button('', 'header', () => {
      if (!state.openPayers.delete(name)) state.openPayers.add(name);
      renderSpending();
      document.querySelector('#spending [data-payer="' + CSS.escape(name) + '"]')?.focus({ preventScroll: true });
    });
    header.dataset.payer = name;
    header.setAttribute('aria-expanded', isOpen);
    header.append(row(t('{0} paid', name), cadMoney(sumAmounts(list), 2), 'name'));
    return el('div', 'group payments', header, ...(isOpen ? [el('div', 'items', ...list.map((p) => asButton(() => openPayment(null, p), [row(p.item || t('Payment'), cadMoney(p.amount, 2)),
        el('div', 'sub', p.date.toLocaleDateString(Language.local(), { day: 'numeric', month: 'short' }))])))] : []));
  }));
}

function categoryList(spending, total) {
  const groups = new Map();
  spending.forEach((g) => groups.set(g.type, [...(groups.get(g.type) || []), g]));
  return el('div', 'box', ...[...groups].map(([type, list]) => [type, list, sumAmounts(list)]).sort((a, b) => b[2] - a[2]).map(([type, list, v]) => {
    const isOpen = state.openTypes.has(type);
    const i = el('i', 'color ' + expenseColor(type));
    i.style.width = Math.max(0, Math.min(1, share(v, total))) * 100 + '%';
    const header = button('', 'header', () => {
      if (!state.openTypes.delete(type)) state.openTypes.add(type);
      renderSpending();
      document.querySelector('#spending [data-type="' + CSS.escape(type) + '"]')?.focus({ preventScroll: true });
    });
    header.dataset.type = type;
    header.setAttribute('aria-expanded', isOpen);
    header.append(row(el('span', 'withIcon', expenseIcon(type), el('span', '', expenseTypeName(type))), cadMoney(v), 'name'), el('div', 'track', i),
      row(t(list.length === 1 ? '{0} entry' : '{0} entries', list.length), pct(share(v, total)), 'sub'));
    const items = isOpen ? [el('div', 'items', ...[...list].sort((a, b) => b.date - a.date || b.amount - a.amount).map((g) => tappable(g,
      row(g.item || expenseTypeName(type), cadMoney(g.amount, 2)),
      el('div', 'sub', g.date.toLocaleDateString(Language.local(), { day: 'numeric', month: 'short' }) + ' · ' + g.person + (g.individual ? ' · ' + t('Individual') : '')))))] : [];
    return el('div', 'group', header, ...items);
  }));
}

// Period tabs of a chart; `field` keeps the choice in `state`.
function tabsFor(field, pairs) {
  return el('div', 'options periods', ...pairs.map(([k, label]) => {
    const id = field + '-' + k;
    const b = button(t(label), '', () => {
      state[field] = k;
      renderSpending();
      document.querySelector('#spending [data-tab="' + id + '"]')?.focus({ preventScroll: true });
    });
    b.dataset.tab = id;
    b.setAttribute('aria-pressed', state[field] === k);
    return b;
  }));
}
const MONTH_OR_YEAR = [['month', 'Last 12 months'], ['year', 'By year']];

// Donut with spending by type: the period total, or the average of the same closed months as the dashed line. Tapping a type shows its share in the center.
function spendingDonut(spending, months, current) {
  const averaged = state.typePeriod === 'average';
  const twelve = lastTwelve(spending, months, current);
  const dialog = state.typePeriod === 'tudo' ? months : averaged ? twelve.closed : twelve.list.map((m) => m.month).filter((m) => m >= months[0]);
  const tabs = el('div', 'scroller', tabsFor('typePeriod', [['tudo', 'All'], ['twelve', 'Last 12 months'], ['average', 'Monthly average']]));
  const groups = new Map();
  spending.filter((g) => dialog.includes(g.month) && !isExtra(g)).forEach((g) => groups.set(g.type, (groups.get(g.type) || 0) + g.amount / (averaged ? dialog.length : 1)));
  const shares = [...groups].map(([type, amount]) => ({ type, amount, color: expenseColor(type) })).filter((p) => p.amount > 0).sort((a, b) => b.amount - a.amount);
  const total = shares.reduce((s, p) => s + p.amount, 0);
  if (!total) return [tabs, el('p', 'sub', t('No expenses in this period.'))];
  const selected = shares.find((p) => p.type === state.donutType);
  const open = (p) => {
    state.donutType = p === selected ? null : p.type;
    renderSpending();
    document.querySelector('#spending [data-share="' + CSS.escape(p.type) + '"]')?.focus({ preventScroll: true });
  };
  const drawing = svg('svg', { viewBox: '0 0 180 180', 'aria-hidden': 'true' });
  let start = 0;
  shares.forEach((p) => {
    const size = share(p.amount, total) * 100;
    const arc = svg('circle', { cx: 90, cy: 90, r: 74, pathLength: 100, class: p.color + (selected && p !== selected ? ' dimmed' : ''),
      'stroke-dasharray': Math.max(0.3, size - 0.5) + ' 100', 'stroke-dashoffset': -start, transform: 'rotate(-90 90 90)' });
    arc.dataset.tip = expenseTypeName(p.type) + '\n' + cadMoney(p.amount) + ' · ' + pct(share(p.amount, total));
    arc.onclick = () => open(p);
    drawing.append(arc);
    start += size;
  });
  const center = el('div', 'center', el('div', 'name', selected ? pct(share(selected.amount, total)) : cadMoney(total)), el('div', 'sub', selected ? expenseTypeName(selected.type) : t(averaged ? 'per month' : 'Total')));
  const list = el('div', '', ...shares.map((p) => {
    const b = button('', 'share', () => open(p));
    b.append(expenseIcon(p.type), el('span', '', expenseTypeName(p.type)), el('span', '', cadMoney(p.amount)), el('span', 'name', pct(share(p.amount, total))));
    b.dataset.share = p.type;
    b.setAttribute('aria-pressed', p === selected);
    return b;
  }));
  const shortLabel = (m) => monthName(m, { month: 'short', year: 'numeric' });
  return [tabs, el('div', 'box donut withMarks', el('div', 'ring', drawing, center), list),
    el('p', 'sub', dialog.length > 1 ? t('{0} to {1}', shortLabel(dialog[0]), shortLabel(dialog[dialog.length - 1])) : shortLabel(dialog[0]))];
}

function stem(amount, largest) {
  const i = el('i');
  i.style.height = Math.max(0, amount / largest) * 100 + '%';
  return el('span', 'stem', i);
}

// Columns with the scale on the left, starting at zero, and the reference lines on top.
function columnChart(className, columns, maximum, lines = []) {
  const raw = Math.max(maximum, 1) / 4;
  const base = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].find((m) => m * base >= raw) * base;
  const top = Math.ceil(maximum / step) * step || step;
  const at = (e, v) => { e.style.bottom = v / top * 100 + '%'; return e; };
  const backdrop = el('div', 'scale');
  for (let v = 0; v <= top + step / 2; v += step) {
    backdrop.append(at(el('div', 'level', el('span', '', state.concealed ? '' : v.toLocaleString(Language.local(), { notation: 'compact', maximumFractionDigits: 2 }))), v));
  }
  const overlay = el('div', 'scale', ...lines.map((l) => at(el('i', 'reference ' + l.color), l.amount)));
  return el('div', 'chart' + (state.concealed ? ' noScale' : ''), backdrop, el('div', 'columns ' + className, ...columns(top)), overlay);
}

// One column per year, with the total. The average uses only closed months, so an incomplete year can be compared.
// In a chart for one person, `all` are the months in the sheet: a month with no spending of theirs also counts in the average.
function byYear(spending, current, all = null, maximum = 0) {
  const list = [...new Set((all || spending.map((g) => g.month)).map((m) => m.slice(0, 4)))].sort().map((year) => {
    const ofYear = spending.filter((g) => g.month.startsWith(year) && !isExtra(g));
    const closed = ofYear.filter((g) => g.month < current);
    const months = all ? all.filter((m) => m.startsWith(year) && m < current).length : new Set(closed.map((g) => g.month)).size;
    return { year, amount: sumAmounts(ofYear), average: months ? sumAmounts(closed) / months : null };
  });
  const columns = columnChart('years', (top) => list.map((a) => {
    const c = el('div', 'column', stem(a.amount, top), el('span', 'sub', a.year), el('span', 'yearAmount', cadMoney(a.amount)));
    if (a.year === state.month.slice(0, 4)) c.classList.add('current');
    return c;
  }), Math.max(maximum, ...list.map((a) => a.amount)));
  return el('div', 'box block', columns, ...list.filter((a) => a.average !== null).map((a) => row(t('Monthly average in {0}', a.year), cadMoney(a.average), 'average')));
}

// The 12 months up to the last one in the sheet. The average uses only the closed ones.
function lastTwelve(spending, months, current) {
  const end = monthToDate(months[months.length - 1]);
  const list = Array.from({ length: 12 }, (_, i) => monthOf(new Date(end.getFullYear(), end.getMonth() - 11 + i, 1)))
    .map((month) => ({ month, amount: sumAmounts(spending.filter((g) => g.month === month && !isExtra(g))) }));
  // The average uses the last 12 closed months, like the Cash Flow tab. The month in progress is left out.
  const latest = months.findLast((m) => m < current);
  const since = latest && monthOf(new Date(monthToDate(latest).getFullYear(), monthToDate(latest).getMonth() - 11, 1));
  const closed = latest ? months.filter((m) => m >= since && m <= latest) : [];
  const sum = sumAmounts(spending.filter((g) => closed.includes(g.month) && !isExtra(g)));
  return { list, closed, average: closed.length ? sum / closed.length : null };
}

const LIMIT = 0.7; // share of the income
const NEAR = 0.8; // share of the limit from which the dashboard warns

// Box with an icon: circle with an i (information), triangle (attention) or octagon (danger).
const NOTICE_ICONS = {
  info: ['M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z', 'M12 11v5.5', 'M12 7.5v.01'],
  near: ['M12 3.5L22 20.5H2z', 'M12 10v4.5', 'M12 17.5v.01'],
  danger: ['M8 2.5h8L21.5 8v8L16 21.5H8L2.5 16V8z', 'M12 7v6', 'M12 16.5v.01'],
};
// Dismissed messages, by month, topic and severity: if it gets worse, the new one shows up. Reloading the page brings them all back.
const dismissed = new Set();
function banner(topic, type, text) {
  const key = topic + ' ' + type;
  if (dismissed.has(key)) return [];
  const close = button('✕', 'dismiss', () => { dismissed.add(key); box.remove(); });
  close.setAttribute('aria-label', t('Close') + ': ' + text);
  const box = el('div', 'notice banner ' + type, strokes(NOTICE_ICONS[type]), el('span', '', text), close);
  return [box];
}

// How much of the limit the month used. Becomes an alert near the limit or above it.
function limitUsage(total, limit, month, inProgress) {
  const topic = month + ' limit';
  if (!(limit > 0)) return [];
  const usage = total / limit;
  const howMuch = Math.floor(usage * 100 + 1e-9);
  if (total > limit) return banner(topic, 'danger', t('Heads up: you are {0} over the {1} limit.', cadMoney(total - limit), cadMoney(limit)));
  if (usage >= NEAR) return banner(topic, 'near', t(inProgress ? 'Careful: you have used {0}% of the {1} limit.' : 'This month reached {0}% of the {1} limit.', howMuch, cadMoney(limit)));
  return banner(topic, 'info', t('{0}% of the {1} limit', howMuch, cadMoney(limit)));
}

// One column per month; tapping it moves the screen to that month.
function twelveMonths({ spending, income }, months, current, goTo, maximum = 0) {
  const { list, average } = lastTwelve(spending, months, current);
  const lines = [];
  if (income > 0) lines.push({ color: 'limit', amount: income * LIMIT, label: t('Limit ({0}% of income)', LIMIT * 100) });
  if (average !== null) lines.push({ color: 'monthAverage', amount: average, label: t('Monthly average') });
  const columns = columnChart('', (top) => list.map((m) => {
    const b = button('', 'column', () => goTo(m.month));
    b.append(stem(m.amount, top), el('span', 'sub', monthName(m.month, { month: 'narrow' })));
    b.setAttribute('aria-pressed', m.month === state.month);
    b.setAttribute('aria-label', monthName(m.month) + ': ' + cadMoney(m.amount));
    b.dataset.tip = monthName(m.month) + '\n' + cadMoney(m.amount);
    b.disabled = !months.includes(m.month);
    return b;
  }), Math.max(maximum, ...list.map((m) => m.amount), ...lines.map((l) => l.amount)), lines);
  return el('div', 'box block', columns,
    ...lines.map((l) => row(el('span', '', el('i', 'swatch ' + l.color), l.label), cadMoney(l.amount), 'average')));
}

// Each person's share: shared spending split by the proportion in the Aggregate tab, no matter who paid or when they settled up.
// Individual expenses go entirely to the person who paid.
// Without a split between two people, who paid is what counts.
function splitSpending({ spending, shares }) {
  const consumption = spending.filter((g) => !isExtra(g));
  return shares.length === 2 ? consumption.flatMap((g) => g.individual ? [g] : shares.map((p) => ({ ...g, person: p.name, amount: g.amount * p.share }))) : consumption;
}

// Spending over time: everyone's or one person's. People share the same scale, so they can be compared.
function spendingTrend(data, months, current, goTo) {
  const consumption = splitSpending(data);
  const people = [...new Set([...data.shares.map((p) => p.name), ...consumption.map((g) => g.person)])]
    .map((name) => ({ name, spending: consumption.filter((g) => g.person === name), income: data.incomes.get(name) || 0 })).filter((p) => p.name && p.spending.length);
  const several = people.length > 1;
  const person = several && people.find((p) => p.name === state.spendingPerson);
  if (!person) state.spendingPerson = '';
  const year = state.spendingPeriod === 'year';
  const { list } = lastTwelve(consumption, months, current);
  const slices = year ? [...new Set(months.map((m) => m.slice(0, 4)))] : list.map((m) => m.month);
  const maximum = person ? Math.max(...people.flatMap((p) => [year ? 0 : p.income * LIMIT, ...slices.map((f) => sumAmounts(p.spending.filter((g) => g.month.startsWith(f))))])) : 0;
  // Changing the month changes the height of what is above: the screen follows the tapped chart.
  const keepInView = (m) => {
    const before = box.getBoundingClientRect().top;
    goTo(m);
    scrollBy(0, $('spendingTrend').getBoundingClientRect().top - before);
  };
  const source = person || { spending: data.spending.filter((g) => !isExtra(g)), income: data.income };
  const box = year ? byYear(source.spending, current, person ? months : null, maximum) : twelveMonths(source, months, current, keepInView, maximum);
  box.id = 'spendingTrend';
  if (!year) box.append(row(monthName(state.month), cadMoney(sumAmounts(source.spending.filter((g) => g.month === state.month))), 'average'));
  return [el('h2', '', t('Spending over time')),
    ...(several ? [el('div', 'scroller', tabsFor('spendingPerson', [['', 'Total'], ...people.map((p) => [p.name, p.name])]))] : []),
    tabsFor('spendingPeriod', MONTH_OR_YEAR), box,
    ...(person && data.shares.length === 2 ? [el('p', 'sub', t(person.spending.some((g) => g.individual) ? '{0}% of shared spending, plus individual expenses' : '{0}% of total spending', fmt(data.shares.find((p) => p.name === person.name).share * 100, 0)))] : [])];
}
