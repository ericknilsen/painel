const VIEWS = [['assetClass', 'Class'], ['type', 'Type'], ['institution', 'Institution'], ['name', 'Asset'], ['currency', 'Currency']];
const COUNTRIES = [['Canada', 'canada', '🇨🇦'], ['Brazil', 'brazil', '🇧🇷']];
const BUCKETS = [['assetClass', 'Class'], ['target', 'Targets'], ['bucket', 'Type'], ['institution', 'Institution'], ['account', 'Account'], ['volatility', 'Volatility'], ['liquidity', 'Liquidity']];
const OPTIONAL = { account: 'hasAccount', volatility: 'hasVolatility', liquidity: 'hasLiquidity' }; // only shown if the sheet has the column
const LEVELS = ['Low', 'Medium', 'High'];
const VOLATILITY_COLOR = { Low: 1, Medium: 4, High: 8 }; // blue, yellow and red
// Fixed order: each type always has the same color (c1 to c8) in the donut.
const ASSET_TYPES = ['Equity ETFs', 'Cash ETFs', 'Accounts and savings', 'Bond ETFs', 'Brazilian fixed income',
  'Retirement plan', 'Brazilian equities', 'Gold, silver and crypto'];
const state = { section: { investments: 'overview', spending: 'month', trips: 'trip' }, bucket: 'assetClass', share: null, investAmount: '1000', contribution: null, option: null, selection: null, simulated: {}, search: '', data: null, view: 'type', country: 'All', currency: 'CAD', expanded: new Set(), concealed: false, editing: null, saved: null,
  login: null, error: null, snapshot: null, history: null, historyError: null, period: 'month',
  screen: ['spending', 'trips'].find((k) => k === sessionStorage.getItem('screen')) || 'investments', trips: null, tripsError: null, trip: null, tripPerson: '', tripType: null, tripNotice: null, openTripTypes: new Set(), lastMove: null, spending: null, spendingError: null, month: null, spendingPeriod: 'month', typePeriod: 'tudo', spendingPerson: '', donutType: null, mortgage: null, mortgageError: null, editingDebt: false, savedDebt: null, extrasOpen: false, expenseNotice: null, settlementNotice: null, paymentNotice: null, openTypes: new Set(), openPayers: new Set() };
const $ = (id) => document.getElementById(id);

const fmt = (n, casas) => n.toLocaleString(Language.local(), { minimumFractionDigits: casas, maximumFractionDigits: casas });
const pct = (n, casas = 1) => fmt(n * 100, casas) + '%';
// $ for Canadian and US dollars, R$ for Brazilian reais. The space does not break the line.
const money = (n, currency, casas = 0) => ({ BRL: 'R$', CAD: '$', USD: '$' }[currency] || currency) + (Language.current === 'en' ? '' : '\u00a0') + fmt(n, casas);
// Receives CAD and shows it in the chosen currency.
const amount = (cad) => cad === null ? t('no value') : state.concealed ? '••••'
  : visibleAmount(cad);
const sum = (list) => list.reduce((s, i) => s + (i.cad || 0), 0);
const share = (a, b) => (b ? a / b : 0);

function el(tag, className, ...children) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  e.append(...children);
  return e;
}
const row = (left, right, className = '') => el('div', 'row ' + className, el('span', '', left), el('span', '', right));

// The institution's icon, if there is one in the Icons tab.
const iconSrc = (institution) => state.data.icons?.get(institution);
function icon(institution) {
  const img = el('img', 'icon');
  img.src = iconSrc(institution);
  img.alt = '';
  return img;
}
const withIcon = (institution, text) => (iconSrc(institution) ? el('span', 'withIcon', icon(institution), el('span', '', text)) : text);

// Day change, in parentheses and with a sign: green if up, red if down.
function dayChange(day) {
  if (typeof day !== 'number') return '';
  const text = fmt(Math.abs(day), 2);
  const zero = text === fmt(0, 2);
  const e = el('span', zero ? '' : day > 0 ? 'up' : 'down', '(' + (zero ? '' : day > 0 ? '+' : '−') + text + '%)');
  e.title = t('Day change');
  return e;
}

// Bar split between Canada and Brazil; `scale` is the value that fills the whole width.
function bar(items, scale) {
  const track = el('div', 'track');
  COUNTRIES.forEach(([country, className]) => {
    const v = sum(items.filter((i) => i.country === country));
    if (v <= 0) return;
    const i = el('i', className);
    i.style.width = share(v, scale) * 100 + '%';
    i.dataset.tip = t(country) + '\n' + amount(v);
    track.append(i);
  });
  return track;
}

function buttons(id, options, key) {
  $(id).replaceChildren(...options.map(([k, label]) => {
    const b = el('button', '', t(label));
    b.type = 'button';
    b.setAttribute('aria-pressed', state[key] === k);
    b.onclick = () => {
      state[key] = k;
      if (key === 'bucket') state.share = null;
      else state.editing = state.saved = null;
      if (key !== 'currency' && key !== 'bucket') state.expanded.clear();
      render();
      if (key === 'bucket') animateCharts(k === 'target' ? '#allocation' : '#donut');
      if (key === 'view' || key === 'country') animateCharts('#list');
    };
    return b;
  }));
}

// Allocation menu in one line: fades the side that has more options to scroll to.
function updateMenuEdges() {
  const m = $('buckets');
  m.classList.toggle('before', m.scrollLeft > 2);
  m.classList.toggle('after', m.scrollLeft + m.clientWidth < m.scrollWidth - 2);
}

// Centers the chosen option, so its neighbors stay in view.
function showActiveTab() {
  const m = $('buckets');
  const b = m.querySelector('[aria-pressed=true]');
  if (b) m.scrollLeft += b.getBoundingClientRect().left - m.getBoundingClientRect().left - (m.clientWidth - b.offsetWidth) / 2;
  updateMenuEdges();
}

function groupBy(items, key) {
  const m = new Map();
  items.forEach((i) => m.set(i[key], [...(m.get(i[key]) || []), i]));
  return [...m].map(([name, its]) => ({ name, items: its, total: sum(its) })).sort((a, b) => b.total - a.total);
}

const keyOf = (i) => i.source && i.source.tab + '!' + i.source.row;
const qty = (n) => n.toLocaleString(Language.local(), { maximumFractionDigits: 8 });

// In Portuguese, "1.100,5", "1100,5" or "1100.5" (a single dot is decimal). In English, "1,100.5" or "1100.5".
// The preview shows how the number was understood.
function parseQuantity(text) {
  let n = text.replace(/\s/g, '');
  if (Language.current === 'en') {
    if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(n)) n = n.replace(/,/g, '');
  } else if (/^(\d+|\d{1,3}(\.\d{3})+),\d+$/.test(n)) n = n.replace(/\./g, '').replace(',', '.');
  return /^\d+(\.\d+)?$/.test(n) ? Number(n) : null;
}

function button(label, className, action) {
  const b = el('button', className, label);
  b.type = 'button';
  b.onclick = action;
  return b;
}

// What gets edited: the quantity of the asset or, for accounts and retirement plans, the balance in the account's currency.
const currentOf = (i) => (i.quantity === null ? i.balance : i.quantity);
const display = (i, n) => (i.quantity === null ? money(n, i.currency, 2) : qty(n));

async function saveItem(item, to, key) {
  const token = Login.token();
  if (!token) throw errorT('Your access has expired. Tap Refresh and try again.');
  const from = currentOf(item);
  await saveQuantity(token, item.source, from, to);
  state.editing = null;
  state.saved = { key, from, to };
  await load();
  // The list is reordered by value; keep the asset in view.
  const notice = document.querySelector('.saved');
  if (notice) notice.scrollIntoView({ block: 'nearest' });
}

// With `purchase`, what is typed is added to the current quantity.
function quantityForm(item, key, purchase) {
  const current = currentOf(item);
  const isBalance = item.quantity === null;
  const field = el('input');
  field.inputMode = 'decimal';
  field.autocomplete = 'off';
  field.value = purchase ? '' : current.toLocaleString(Language.local(), { maximumFractionDigits: 20, useGrouping: false });
  field.setAttribute('aria-label', t(purchase ? 'Quantity of {0} bought' : isBalance ? 'New balance of {0}' : 'New quantity of {0}', item.name));
  const preview = el('p', 'sub');
  preview.setAttribute('role', 'status');
  const save = el('button', 'save', t('Save'));
  const cancel = button(t('Cancel'), '', () => { state.editing = null; render(); });
  const newValue = () => {
    const n = (isBalance ? parseAmount : parseQuantity)(field.value);
    return purchase && n !== null ? Number((current + n).toFixed(8)) : n;
  };
  const check = () => {
    const n = newValue();
    save.disabled = n === null || n === current;
    preview.textContent = n === null ? t(purchase ? 'Enter how much you bought, for example {0}' : 'Enter just the number, for example {0}', fmt(purchase ? 2.5 : 183.85, purchase ? 1 : 2))
      : n === current ? t(isBalance ? 'Current balance: {0}' : 'Current quantity: {0}', display(item, n)) : t('From {0} to {1}', display(item, current), display(item, n));
  };
  field.oninput = check;
  check();
  const form = el('form', 'edit', el('div', 'fields', field, save, cancel), preview);
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (save.disabled) return;
    const n = newValue();
    field.disabled = save.disabled = cancel.disabled = true;
    preview.textContent = t('Saving to the sheet…');
    try {
      await saveItem(item, n, key);
    } catch (error) {
      field.disabled = save.disabled = cancel.disabled = false;
      preview.textContent = error.message;
    }
  };
  return form;
}

// What appears below the asset: edit button, form or the result of the last save.
function editControls(item, purchase = false) {
  if (!item.source || state.concealed) return [];
  const key = (purchase ? 'purchase ' : '') + keyOf(item);
  if (state.editing === key) return [quantityForm(item, key, purchase)];
  const open = button(t(purchase ? 'Record purchase' : item.quantity === null ? 'Edit balance' : 'Edit quantity'), 'action', () => {
    state.editing = key;
    state.saved = null;
    render();
    const field = document.querySelector('.edit input');
    field.focus();
    field.select();
  });
  const g = state.saved;
  if (!g || g.key !== key) return [open];
  const notice = el('span', 'sub', t('Saved: {0} → {1}', display(item, g.from), display(item, g.to)));
  notice.setAttribute('role', 'status');
  const undo = button(t('Undo'), 'action', async () => {
    undo.disabled = true;
    try {
      await saveItem(item, g.from, key);
    } catch (error) {
      notice.textContent = error.message;
      undo.disabled = false;
    }
  });
  return [el('div', 'saved', notice, undo), open];
}

const simplify = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toUpperCase();

// Assets with the text in the ticker: first the exact match, then the ones that start with it, then the others.
function findAssets(text) {
  const b = simplify(text);
  const order = (g) => (simplify(g.name) === b ? 0 : simplify(g.name).startsWith(b) ? 1 : 2);
  return groupBy(state.data.items.filter((i) => simplify(i.name).includes(b)), 'name').sort((x, y) => order(x) - order(y));
}

const inSelection = (i) => state.selection.every(([key, name]) => i[key] === name);

// Shows in the list only the assets of one allocation item, for example a class at an institution. `selection` is a list of [column, value].
function showHoldings(selection) {
  state.selection = selection;
  state.search = $('search').value = '';
  state.editing = state.saved = null;
  const groups = groupBy(state.data.items.filter(inSelection), 'name');
  state.expanded = new Set(groups.length === 1 ? [groups[0].name] : []);
  renderList();
  goToSection('assets');
  $('selection').focus({ preventScroll: true });
}

function renderSelection(items) {
  $('selection').hidden = !state.selection;
  $('selection').replaceChildren(...(state.selection ? [
    el('div', '', el('div', 'name', state.selection.map(([, name]) => term(t(name))).join(' · ')), el('div', 'sub', amount(sum(items)))),
    button(t('Show all'), 'action', () => {
      state.selection = state.editing = state.saved = null;
      state.expanded.clear();
      renderList();
    })] : []));
}

// While searching, the whole portfolio counts: the country and group filters go away. Same with a selection from the allocation.
function renderList() {
  const search = state.search.trim();
  // The selection ends if no asset fits it anymore.
  if (state.selection && !state.data.items.some(inSelection)) state.selection = null;
  const { selection } = state;
  const view = search || selection ? 'name' : state.view;
  $('search').placeholder = t('Search by ticker, for example {0}', 'VT');
  $('countryFilter').hidden = $('views').parentElement.hidden = Boolean(search || selection);
  const items = state.data.items.filter((i) => selection ? inSelection(i) : search || state.country === 'All' || i.country === state.country);
  renderSelection(items);
  const total = sum(items);
  const groups = search ? findAssets(search) : groupBy(items, view);
  const largest = Math.max(0, ...groups.map((g) => g.total));
  if (search && !groups.length) {
    $('list').replaceChildren(el('p', 'sub block', t('No asset with “{0}” in the ticker', search)));
    return;
  }
  $('list').replaceChildren(...groups.map((g) => {
    const isOpen = state.expanded.has(g.name);
    const header = el('button', 'header',
      row(view === 'name' ? g.name : view === 'institution' ? withIcon(g.name, t(g.name)) : term(t(g.name)), pct(share(g.total, total)), 'name'),
      bar(g.items, largest),
      row(view === 'name' ? term(g.items[0].description)
        : t(g.items.length === 1 ? '{0} holding' : '{0} holdings', g.items.length),
        amount(g.total), 'sub'));
    header.type = 'button';
    header.setAttribute('aria-expanded', isOpen);
    header.onclick = () => { isOpen ? state.expanded.delete(g.name) : state.expanded.add(g.name); render(); };
    const group = el('div', 'group', header);
    if (isOpen) {
      group.append(el('div', 'items', ...[...g.items].sort((a, b) => (b.cad || 0) - (a.cad || 0)).map((i) => {
        const detail = i.quantity === null || i.price === null ? ''
          : el('span', '', (state.concealed ? '••••' : qty(i.quantity)) + ' × ' + money(i.price, i.currency, 2) + ' ', dayChange(i.day));
        const account = ['Brazil', 'Retirement plan', 'Not specified'].includes(i.account) ? '' : i.account;
        const institution = ![i.name, 'Not specified'].includes(i.institution) && i.institution;
        // By asset, the group header already has the ticker and the description.
        const byAsset = view === 'name';
        const name = byAsset ? [institution || i.name, account].filter(Boolean).join(' · ') : i.name;
        const about = byAsset ? '' : [term(i.description), account, view !== 'institution' && institution].filter(Boolean).join(' · ');
        const slice = pct(share(i.cad || 0, total), 2);
        return el('div', 'item', row(view === 'institution' ? name : withIcon(i.institution, name), amount(i.cad), 'name'),
          ...(about && detail ? [el('div', 'sub', about)] : []), row(detail || about, slice, 'sub'), ...editControls(i));
      })));
    }
    return group;
  }));
}

// Classes from the Class column of the Aggregate tab, largest to smallest, with the target tick.
function renderAllocation(items, total) {
  const targets = new Map(state.data.goals.map((m) => [m.assetClass, m.target]));
  const classes = [...new Set([...targets.keys(), ...items.map((i) => i.assetClass)])].map((name) => {
    const classTotal = sum(items.filter((i) => i.assetClass === name));
    return { name, total: classTotal, current: share(classTotal, total), target: targets.get(name) ?? null };
  }).sort((a, b) => b.total - a.total);
  const scale = Math.max(...classes.flatMap((c) => [c.current, c.target || 0])) * 1.02;
  $('allocation').replaceChildren(...classes.map((c) => {
    const i = el('i', 'highlight');
    i.style.width = share(c.current, scale) * 100 + '%';
    const track = el('div', 'track', i);
    if (c.target !== null) {
      const tick = el('span', 'target');
      tick.style.left = share(c.target, scale) * 100 + '%';
      track.append(tick);
    }
    const slice = el('div', 'slice',
      el('div', '', el('div', 'name', term(c.name)), el('div', 'sub', amount(c.total))),
      track,
      el('div', '', el('div', 'name', pct(c.current)), el('div', 'sub', c.target === null ? t('no target') : t('target {0}', pct(c.target)))));
    slice.dataset.tip = term(c.name) + '\n' + amount(c.total) + ' · ' + pct(c.current) +
      (c.target === null ? '' : '\n' + t('Target: {0}', amount(c.target * total) + ' · ' + pct(c.target)));
    return slice;
  }));
}

// Donut slices for the chosen view. The color follows alphabetical order (or ASSET_TYPES), not the value,
// so it does not change when prices move. There are 8 colors: beyond that, the smallest become "Other".
function slicesOf(items, key) {
  const groups = groupBy(items, key).filter((g) => g.total > 0);
  const rest = groups.length > 8 ? groups.splice(7).flatMap((g) => g.items) : [];
  const byLevel = key === 'volatility' || key === 'liquidity';
  const order = key === 'bucket' ? ASSET_TYPES : byLevel ? [...LEVELS, 'Not specified'] : groups.map((g) => g.name).sort((a, b) => a.localeCompare(b, 'pt'));
  const shares = groups.map((g) => ({ ...g, color: key === 'volatility' ? VOLATILITY_COLOR[g.name] || 0 : order.indexOf(g.name) + 1, inside: key === 'bucket' || key === 'assetClass' ? 'institution' : byLevel ? 'assetClass' : 'bucket' }));
  return rest.length ? [...shares, { name: 'Other', items: rest, total: sum(rest), color: 0, inside: key }] : shares;
}

// Amount of money. Same as a quantity, but in Portuguese "1.000" is a thousand.
function parseAmount(text) {
  const n = text.replace(/\s/g, '');
  return parseQuantity(Language.current === 'pt' && /^\d{1,3}(\.\d{3})+$/.test(n) ? n.replace(/\./g, '') : n);
}

// Splits `cad` in the proportion of the Invest tab without exceeding what each class needs to reach its target.
// What a class does not use goes to the others; `leftover` is what remains with all of them on target.
function splitContribution(contributions, cad) {
  const limits = new Map(state.data.goals.map((m) => [m.assetClass, m.difference]));
  const shares = contributions.map((a) => ({ ...a, limit: limits.get(a.assetClass) ?? Infinity, cad: 0, full: false }));
  let leftover = cad;
  for (;;) {
    const remaining = shares.filter((p) => !p.full);
    const weight = remaining.reduce((s, p) => s + p.share, 0);
    const filled = remaining.filter((p) => leftover * p.share / weight >= p.limit);
    if (!filled.length) {
      remaining.forEach((p) => { p.cad = leftover * p.share / weight; });
      return { shares, leftover: remaining.length ? 0 : leftover };
    }
    filled.forEach((p) => { p.full = true; p.cad = Math.max(0, p.limit); });
    leftover -= sum(filled);
  }
}

// Assets of the class already in the portfolio, with how much of each `cad` would buy if it all went there.
function optionsFor(assetClass, cad) {
  const items = state.data.items.filter((i) => i.assetClass === assetClass && i.quantity !== null && i.price);
  const text = cad ? t('Assets you already hold in this class, and how much of each {0} buys', visibleAmount(cad)) : t('Assets you already hold in this class');
  return el('div', 'classOptions', el('p', 'sub', text), ...groupBy(items, 'name').map((g) => {
    const i = g.items[0];
    const units = (cad || 0) * state.data.rates[i.currency] / i.price;
    const isOpen = state.option === g.name;
    const header = el('button', 'holding',
      row(g.name, cad ? '≈ ' + units.toLocaleString(Language.local(), units < 1 ? { maximumSignificantDigits: 3 } : { maximumFractionDigits: 2 }) : '', 'name'),
      row(term(i.description), money(i.price, i.currency, 2) + (typeof i.mer === 'number' && i.mer ? ' · MER ' + pct(i.mer / 100, 2) : ''), 'sub'));
    header.type = 'button';
    header.setAttribute('aria-expanded', isOpen);
    header.onclick = () => { state.option = isOpen ? null : g.name; state.editing = state.saved = null; renderContributions(); focusOn('.holding[data-name="' + CSS.escape(g.name) + '"]'); };
    header.dataset.name = g.name;
    return el('div', '', header, ...(isOpen ? g.items.map((x) => el('div', 'where',
      row(withIcon(x.institution, [x.institution, x.account].filter((c) => !['Brazil', 'Not specified'].includes(c)).join(' · ') || t('Not specified')),
        t('holds {0}', state.concealed ? '••••' : qty(x.quantity))), ...editControls(x, true))) : []));
  }));
}
const visibleAmount = (cad) => money(cad * state.data.rates[state.currency], state.currency);
const focusOn = (selector) => { const e = $('contributions').querySelector(selector); if (e) e.focus({ preventScroll: true }); };

// How to split the next investment. The full width of the bar is 100%.
function renderContributions() {
  const { contributions } = state.data;
  $('invest').hidden = !contributions.length;
  $('investAmount').value = state.investAmount;
  $('investAmountLabel').textContent = t('How much you have to invest, in {0}', state.currency);
  const n = parseAmount(state.investAmount);
  const rate = state.data.rates[state.currency];
  const { shares, leftover } = n ? splitContribution(contributions, n / rate) : { shares: contributions, leftover: 0 };
  $('investAmountNotice').textContent = n === null && state.investAmount.trim() ? t('Enter just the number, for example {0}', fmt(1000, 0))
    : leftover * rate >= 0.5 ? t('All reach their targets, with {0} left over.', money(leftover * rate, state.currency)) : '';
  $('contributions').replaceChildren(...shares.map((a) => {
    const fraction = n ? a.cad * rate / n : a.share;
    const i = el('i', 'highlight');
    i.style.width = Math.min(1, fraction) * 100 + '%';
    const selected = state.contribution === a.assetClass;
    const header = el('button', 'slice',
      el('div', '', el('div', 'name', term(a.assetClass)), el('div', 'sub', a.full ? t('reaches target') : a.missing === null ? '' : t('{0} below target', pct(a.missing)))),
      el('div', 'track', i),
      el('div', '', el('div', 'name', n === null ? '' : money(n && a.cad * rate, state.currency)), el('div', 'sub', pct(fraction))));
    header.type = 'button';
    header.setAttribute('aria-expanded', selected);
    header.dataset.name = a.assetClass;
    header.onclick = () => {
      state.contribution = selected ? null : a.assetClass;
      state.option = state.editing = state.saved = null;
      renderContributions();
      focusOn('.slice[data-name="' + CSS.escape(a.assetClass) + '"]');
    };
    return selected ? el('div', '', header, optionsFor(a.assetClass, n && a.cad)) : header;
  }));
}

function renderDonut(items, total) {
  const svg = (tag, attrs) => {
    const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.entries(attrs).forEach(([k, v]) => e.setAttribute(k, v));
    return e;
  };
  const nameOf = (p) => term(t(p.name));
  const shares = slicesOf(items, state.bucket);
  const selected = shares.find((p) => p.name === state.share);
  const open = (p, k) => {
    state.share = p === selected ? null : p.name;
    render();
    $('donut').querySelectorAll('.share')[k].focus({ preventScroll: true });
  };

  // In the institution view, the icon sits next to the slice and replaces the color dot in the legend.
  const icons = state.bucket === 'institution' && shares.some((p) => iconSrc(p.name));
  const [radius, side, gap] = [91, 15, 3.8]; // gap: minimum distance between icons, in % of the circle
  const middle = icons ? 100 : 90;
  const ordered = [...shares].sort((a, b) => (a.color || 9) - (b.color || 9));
  const positions = new Map();
  if (icons) {
    let before = 0;
    ordered.forEach((p) => {
      const size = share(p.total, total) * 100;
      if (iconSrc(p.name)) positions.set(p, before + size / 2);
      before += size;
    });
    const names = [...positions.keys()];
    for (let pass = 0; pass < 30; pass++) {
      names.slice(1).forEach((p, k) => {
        const missing = gap - (positions.get(p) - positions.get(names[k]));
        if (missing <= 0) return;
        positions.set(names[k], positions.get(names[k]) - missing / 2);
        positions.set(p, positions.get(p) + missing / 2);
      });
    }
  }
  const s = svg('svg', { viewBox: `0 0 ${middle * 2} ${middle * 2}`, 'aria-hidden': 'true' });
  let start = 0;
  ordered.forEach((p) => {
    const size = share(p.total, total) * 100;
    const arc = svg('circle', { cx: middle, cy: middle, r: icons ? 68 : 74, pathLength: 100, class: 'c' + p.color + (selected && p !== selected ? ' dimmed' : ''),
      'stroke-dasharray': Math.max(0.3, size - 0.5) + ' 100', 'stroke-dashoffset': -start, transform: `rotate(-90 ${middle} ${middle})` });
    const color = icons && state.data.colors.get(p.name);
    if (color) {
      arc.classList.add('branded');
      arc.style.setProperty('--brand', color);
    }
    const marks = [arc];
    if (positions.has(p)) {
      const angle = (positions.get(p) / 100) * 2 * Math.PI;
      const pos = { x: middle + radius * Math.sin(angle) - side / 2, y: middle - radius * Math.cos(angle) - side / 2, width: side, height: side };
      const dimmed = selected && p !== selected ? ' dimmed' : '';
      marks.push(svg('image', { ...pos, href: iconSrc(p.name), class: 'brand' + dimmed }), svg('rect', { ...pos, rx: 3, class: 'frame' + dimmed }));
    }
    marks.forEach((m) => {
      m.dataset.tip = nameOf(p) + '\n' + amount(p.total) + ' · ' + pct(share(p.total, total));
      m.onclick = () => open(p, shares.indexOf(p));
    });
    s.append(...marks);
    start += size;
  });
  const center = el('div', 'center', el('div', 'name', selected ? pct(share(selected.total, total)) : amount(total)),
    el('div', 'sub', selected ? nameOf(selected) : t('Total')));

  const list = el('div', '', ...shares.map((p, k) => {
    const header = el('button', 'share', icons && iconSrc(p.name) ? icon(p.name) : el('span', 'dot c' + p.color), el('span', '', nameOf(p)),
      el('span', '', amount(p.total)), el('span', 'name', pct(share(p.total, total))));
    header.type = 'button';
    header.setAttribute('aria-expanded', p === selected);
    header.onclick = () => open(p, k);
    if (p !== selected) return header;
    return el('div', '', header, el('div', 'inside',
      ...groupBy(p.items, p.inside).filter((g) => g.total > 0)
        .map((g) => {
          const b = el('button', 'row go', el('span', '', p.inside === 'institution' ? withIcon(g.name, nameOf(g)) : nameOf(g)),
            el('span', '', amount(g.total) + ' · ' + pct(share(g.total, p.total))));
          b.type = 'button';
          // In "Other", each row is already a whole group of the view.
          b.onclick = () => showHoldings(p.inside === state.bucket ? [[p.inside, g.name]] : [[state.bucket, p.name], [p.inside, g.name]]);
          return b;
        })));
  }));
  $('donut').replaceChildren(el('div', 'ring' + (icons ? ' thin' : ''), s, center), list);
  list.classList.toggle('withMarks', icons);
}

// Years until `goal`, contributing every two weeks (26 per year), like the NPER in the Time Progress tab. null = never gets there.
function yearsUntil(goal, initial, contribution, rate) {
  if (initial >= goal) return 0;
  const i = rate / 26;
  const n = i ? Math.log((goal * i + contribution) / (initial * i + contribution)) / Math.log(1 + i) : (goal - initial) / contribution;
  return isFinite(n) ? n / 26 : null;
}

// Duration in words, expected month and age at the end of that month (null without a birth date).
function forecast(years, birthDate) {
  const months = Math.max(1, Math.round(years * 12));
  const unit = (n, unit) => n.toLocaleString(Language.local(), { style: 'unit', unit, unitDisplay: 'long' });
  const today = new Date();
  const end = new Date(today.getFullYear(), today.getMonth() + months, 1);
  return {
    duration: new Intl.ListFormat(Language.local()).format(
      [Math.floor(months / 12) && unit(Math.floor(months / 12), 'year'), months % 12 && unit(months % 12, 'month')].filter(Boolean)),
    when: end.toLocaleDateString(Language.local(), { month: 'long', year: 'numeric' }),
    age: birthDate ? end.getFullYear() - birthDate.getFullYear() - (end.getMonth() < birthDate.getMonth() ? 1 : 0) : null,
  };
}

// Summary at the top: always with the sheet's values, ignoring anything being simulated.
function retirementSummary(total) {
  const { plan } = state.data;
  if (!plan) return [];
  const years = yearsUntil(plan.goal, total, plan.contribution, plan.rate);
  if (years === null || years > 100) return [];
  if (years === 0) return [row(t('Retirement'), t('You have reached the target'), 'name retirementLine')];
  const { duration, when, age } = forecast(years, plan.birthDate);
  return [row(t('Retirement'), duration, 'name retirementLine'), row('', age === null ? when : t('{0}, age {1}', when, age), 'sub')];
}

function renderRetirement(total) {
  const { plan } = state.data;
  $('retirement').hidden = !plan;
  if (!plan) return;
  const s = state.simulated;
  const text = (n) => n.toLocaleString(Language.local(), { maximumFractionDigits: 4, useGrouping: false });
  $('biweeklyContribution').value = s.contribution ?? text(plan.contribution);
  $('returnRate').value = s.rate ?? text(plan.rate * 100);
  const contribution = parseAmount($('biweeklyContribution').value);
  const rate = parseQuantity($('returnRate').value);
  const valid = contribution !== null && rate !== null && rate <= 100;
  const years = valid ? yearsUntil(plan.goal, total, contribution, rate / 100) : null;
  const rows = [];
  if (!valid) rows.push(el('p', 'sub', t('Enter just numbers, for example {0} and {1}', fmt(1000, 0), fmt(5.5, 1))));
  else if (years === 0) rows.push(el('div', 'timeframe', t('You have reached the target')));
  else if (years === null || years > 100) rows.push(el('div', 'timeframe', t('The target is more than 100 years away')));
  else {
    const { duration, when, age } = forecast(years, plan.birthDate);
    rows.push(el('div', 'timeframe', duration), el('p', 'sub', age !== null ? t('Around {0}, at age {1}', when, age) : t('Around {0}', when)));
  }
  rows.push(el('p', 'sub', t('Target of {0}: withdrawing {1} a year, it covers {2} per month', amount(plan.goal), pct(plan.withdrawal), amount(plan.goal * plan.withdrawal / 12))));
  if (s.contribution !== undefined || s.rate !== undefined) {
    rows.push(button(t('Back to the sheet values'), 'action', () => { state.simulated = {}; renderRetirement(total); }));
  }
  $('timeframe').replaceChildren(...rows);
}

// Small box with the value, for everything with data-tip: on mouse over or on tap.
function showTip(e) {
  const target = e.target.isConnected && e.target.closest('[data-tip]');
  const d = $('tip');
  d.hidden = !target;
  if (!target) return;
  const [name, ...rows] = target.dataset.tip.split('\n');
  d.replaceChildren(el('div', 'name', name), ...rows.map((l) => el('div', '', l)));
  const above = e.clientY - d.offsetHeight - 14;
  d.style.left = Math.max(8, Math.min(e.clientX - d.offsetWidth / 2, document.documentElement.clientWidth - d.offsetWidth - 8)) + 'px';
  d.style.top = (above < 8 ? e.clientY + 20 : above) + 'px';
}

// How much of the investment goal has been reached.
function progress(total, objective) {
  const i = el('i', 'highlight');
  i.style.width = Math.min(1, total / objective) * 100 + '%';
  return [row(t('Investment goal'), pct(total / objective), 'name'), el('div', 'track', i),
    row(t('{0} to go', amount(Math.max(0, objective - total))), amount(objective), 'sub')];
}

function render() {
  $('tip').hidden = true;
  const { items, otherAssets, objective, warnings } = state.data;
  const total = sum(items);
  $('content').hidden = false;
  $('total').textContent = amount(total);
  // The summary at the top leads to the Retirement section, when it exists.
  const summary = [...(objective ? progress(total, objective) : []), ...retirementSummary(total)];
  const shortcut = button('', 'shortcut', () => goToSection('plan'));
  shortcut.append(...summary);
  $('goal').replaceChildren(...(summary.length && state.data.plan ? [shortcut] : summary));
  $('summary').textContent = ''; // only for loading, sign-in and errors

  const withoutValue = items.filter((i) => i.cad === null).map((i) => i.name);
  $('warnings').replaceChildren(...warnings.concat(withoutValue.length ? [['Not in the total, no value in the sheet: {0}', withoutValue.join(', ')]] : [])
    .map((a) => el('p', 'notice', t(...a))));

  buttons('currencies', [['CAD', 'CAD'], ['USD', 'USD'], ['BRL', 'BRL']], 'currency');
  buttons('countryFilter', [['All', 'All'], ['Canada', 'Canada'], ['Brazil', 'Brazil']], 'country');
  buttons('views', VIEWS, 'view');

  $('countries').replaceChildren(el('div', 'block', bar(items, total), ...COUNTRIES.map(([country, , emoji]) => {
    const v = sum(items.filter((i) => i.country === country));
    const flag = el('span', 'flag', emoji);
    flag.setAttribute('role', 'img');
    flag.setAttribute('aria-label', t(country));
    flag.title = t(country);
    return el('div', 'country', flag, el('span', '', amount(v) + ' · ' + pct(share(v, total))));
  })));

  const buckets = BUCKETS.filter(([k]) => !OPTIONAL[k] || state.data[OPTIONAL[k]]);
  if (!buckets.some(([k]) => k === state.bucket)) state.bucket = 'assetClass';
  buttons('buckets', buckets, 'bucket');
  showActiveTab();
  $('allocation').hidden = state.bucket !== 'target';
  $('donut').hidden = state.bucket === 'target';
  if (state.bucket === 'target') renderAllocation(items, total);
  else renderDonut(items, total);
  renderContributions();
  renderRetirement(total);
  renderList();
  renderTrend();
  renderMortgage();

  const netWorth = el('div', 'block', el('div', 'name', t('Net worth')), row(t('Investments'), amount(total)),
    ...otherAssets.map((b) => row(t('{0} (your share)', term(b.name)), amount(b.cad))),
    row(t('Total'), amount(total + sum(otherAssets)), 'name'));

  const { rates, usdBrl } = state.data;
  // Assets with a quantity: accounts, savings and retirement plans are left out. The same asset in two accounts is two positions.
  const positions = items.filter((i) => i.quantity > 0);
  const counts = el('div', 'block', el('div', 'name', t('Holdings')),
    row(t('Different holdings'), fmt(new Set(positions.map((i) => i.name)).size, 0)),
    row(t('Positions across all accounts'), fmt(positions.length, 0)));

  $('extras').replaceChildren(netWorth, counts, el('div', 'block', el('div', 'name', t('Exchange rates')),
    row('1 USD → CAD', money(1 / rates.USD, 'CAD', 4)),
    row('1 USD → BRL', money(usdBrl, 'BRL', 4)),
    row('1 CAD → BRL', money(rates.BRL, 'BRL', 4))));

  // MER weighted by the value of each ETF. BTC and ETH have a zero MER in the sheet and stay out of the average.
  const withMer = items.filter((i) => i.cad && typeof i.mer === 'number' && i.mer > 0);
  if (withMer.length) {
    const cost = withMer.reduce((s, i) => s + i.cad * i.mer / 100, 0);
    $('extras').append(el('div', 'block', el('div', 'name', 'ETFs'),
      row(t('Number of holdings'), fmt(new Set(withMer.map((i) => i.name)).size, 0)),
      row(t('Average MER'), pct(cost / sum(withMer), 2)),
      row(t('Approximate cost per year'), amount(cost))));
  }
}

// `messageParts` is the text key and its values, as in t().
function showError(messageParts) {
  state.error = messageParts;
  $('summary').textContent = t('Could not read the sheet');
  $('warnings').replaceChildren(el('p', 'notice', t(...messageParts)));
}

function askSignIn(message) {
  state.login = message;
  document.querySelector('main').dataset.screen = 'investments'; // the sign-in takes the place of the investments
  $('screens').hidden = $('sections').hidden = true;
  $('total').textContent = '';
  $('goal').replaceChildren();
  $('summary').textContent = t(message);
  $('warnings').replaceChildren();
  $('content').hidden = $('hide').hidden = $('refresh').hidden = true;
  $('currencies').replaceChildren();
  $('signIn').hidden = false;
}

// Header buttons: only the icon is visible, the name shows on hover and to screen readers.
const TOOL_ICONS = {
  Hide: ['M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z', 'M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6z'],
  Show: ['M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z', 'M4 4l16 16'],
  Refresh: ['M20 12a8 8 0 1 1-2.4-5.7', 'M20 3.5v4.5h-4.5'],
};
function setTool(id, name) {
  $(id).replaceChildren(strokes(TOOL_ICONS[name] || TOOL_ICONS.Refresh));
  $(id).title = t(name);
  $(id).setAttribute('aria-label', t(name));
}

async function load() {
  const token = Login.token();
  if (!token) return Login.signedInBefore() ? Login.signIn(true) : askSignIn('Sign in to see your finances.');
  $('refresh').disabled = true;
  setTool('refresh', 'Reading…');
  $('refresh').classList.add('reading');
  showScreen();
  // Spending and trips are only read when their screen is open; otherwise, the next time it opens.
  const other = [state.screen === 'spending' ? loadSpending(token) : state.spending = null, state.screen === 'trips' ? loadTrips(token) : state.trips = null];
  try {
    const data = await readPortfolio(token);
    if (!Login.token()) return; // access expired while reading, and the screen is already asking to sign in
    const first = !state.data;
    state.data = data;
    state.login = state.error = null;
    state.snapshot = snapshotOf(state.data);
    render();
    if (first && state.screen === 'investments') animateCharts('main');
    if (state.screen === 'investments') document.querySelector('.navAdd').disabled = false;
    if (state.screen === 'spending' && state.spending) renderSpending(); // now with the bank icons
    fetchHistory(token);
    fetchMortgage(token);
    await Promise.all(other);
  } catch (e) {
    if (e.status === 401) { Login.forget(); return askSignIn('Your access has expired. Sign in again.'); }
    if (e.status === 403 || e.status === 404) { Login.forget(); askSignIn('Could not read the sheet'); }
    showError(e.messageParts || [e.message]);
  } finally {
    $('refresh').disabled = false;
    setTool('refresh', 'Refresh');
    $('refresh').classList.remove('reading');
  }
}

document.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') showTip(e); });
document.addEventListener('click', showTip);
document.addEventListener('scroll', () => { $('tip').hidden = true; }, { passive: true });
document.documentElement.addEventListener('pointerleave', () => { $('tip').hidden = true; });

setTool('hide', 'Hide');
setTool('refresh', 'Refresh');
$('trend').addEventListener('toggle', () => { if (state.data) renderTrend(); if ($('trend').open) animateCharts('#snapshots'); });
$('refresh').onclick = load;
$('theme').onclick = Theme.toggle;
$('language').onclick = () => {
  Language.toggle();
  Language.apply();
  setTool('refresh', 'Refresh');
  setTool('hide', state.concealed ? 'Show' : 'Hide');
  if (!$('screens').hidden) showScreen();
  if (state.data) render();
  if (state.login) askSignIn(state.login);
  if (state.error) showError(state.error);
};
$('investAmount').oninput = () => { state.investAmount = $('investAmount').value; renderContributions(); };
$('search').oninput = () => {
  state.search = $('search').value;
  state.selection = null;
  state.editing = state.saved = null;
  // Opens the asset right away when only one is left or the ticker is complete.
  const matches = state.search.trim() ? findAssets(state.search) : [];
  const open = matches.length === 1 ? matches : matches.filter((g) => simplify(g.name) === simplify(state.search));
  state.expanded = new Set(open.map((g) => g.name));
  renderList();
};
[['biweeklyContribution', 'contribution'], ['returnRate', 'rate']].forEach(([id, key]) => {
  $(id).oninput = () => { state.simulated[key] = $(id).value; renderRetirement(sum(state.data.items)); };
});
$('buckets').addEventListener('scroll', updateMenuEdges, { passive: true });
addEventListener('resize', () => { updateMenuEdges(); if (state.data) renderTrend(); });
$('signIn').onclick = () => Login.signIn(false);
$('hide').onclick = () => {
  state.concealed = !state.concealed;
  setTool('hide', state.concealed ? 'Show' : 'Hide');
  if (state.data) render();
  if (state.screen === 'spending') renderSpending();
  if (state.screen === 'trips') renderTrips();
};

Language.apply();
if (!CONFIG.clientId) showError(['Google sign-in is not set up yet.']);
else if (Login.receive() === 'error') askSignIn('Sign in to see your finances.');
else load();
