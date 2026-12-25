// Reads the spreadsheet through the Google API and gathers the assets held in Brazil and Canada.
// The only thing written here is the quantity of an asset, or the balance of an account, in saveQuantity.
const TABS = ['Currencies', 'ETFs', 'Ações', 'FIIs', 'Títulos', 'Savings', 'Group Retirement', 'Other', 'Aggregate', 'Invest', 'Net Worth', 'Time Progress', 'Cash Flow', 'Icons'];

let portfolio = CONFIG.portfolios[0]; // the one that is open; readPortfolio chooses it

async function requestSheet(token, path, options = {}, spreadsheet = portfolio.spreadsheet) {
  const r = await fetch('https://sheets.googleapis.com/v4/spreadsheets/' + spreadsheet + path,
    { ...options, headers: { Authorization: 'Bearer ' + token } });
  if (r.ok) return r.json();
  const error = errorT(...(r.status === 403 || r.status === 404
    ? ['This Google account has no access to the sheet, or the permission was not ticked.']
    : ['Google returned error {0}. Try refreshing in a minute.', r.status]));
  error.status = r.status;
  throw error;
}

// Opens the first portfolio the account has access to and returns the tab names. Access is decided by how the file is shared on Google.
async function openPortfolio(token) {
  let denied;
  for (const c of CONFIG.portfolios) {
    try {
      const { sheets } = await requestSheet(token, '?fields=sheets.properties.title', {}, c.spreadsheet);
      portfolio = c;
      return sheets.map((s) => s.properties.title);
    } catch (e) {
      if (e.status !== 403 && e.status !== 404) throw e;
      denied = e;
    }
  }
  throw denied;
}

async function readPortfolio(token) {
  const request = (path) => requestSheet(token, path);
  const existing = await openPortfolio(token);
  const names = TABS.filter((a) => existing.includes(a));
  const p = new URLSearchParams({ valueRenderOption: 'UNFORMATTED_VALUE' });
  names.forEach((n) => p.append('ranges', "'" + n + "'"));
  // The birth date only exists inside the age formula, in the Time Progress tab.
  const f = new URLSearchParams({ valueRenderOption: 'FORMULA', ranges: "'Time Progress'" });
  const [ranges, formulas] = await Promise.all([
    names.length ? request('/values:batchGet?' + p).then((r) => r.valueRanges) : [],
    names.includes('Time Progress') ? request('/values:batchGet?' + f).then((r) => r.valueRanges[0].values || [], () => []) : [],
  ]);
  const data = buildPortfolio(Object.fromEntries(names.map((n, i) => [n, ranges[i].values || []])));
  const age = formulas.find((l) => cellText(l[0]) === 'Retirement Age');
  const date = age && /(\d{4})-(\d{2})-(\d{2})/.exec(age[1]);
  if (data.plan) data.plan.birthDate = date ? new Date(date[1], date[2] - 1, date[3]) : null;
  return data;
}

// Saves a quantity. It reads the row again first: it only writes if the asset is the same and the quantity
// is still the one that was on screen. It never overwrites a formula.
async function saveQuantity(token, source, from, to, spreadsheet = portfolio.spreadsheet) {
  const range = (column) => "'" + source.tab + "'!" + column + source.row;
  const p = new URLSearchParams({ valueRenderOption: 'FORMULA' });
  [source.column, ...source.verify.map(([c]) => c)].forEach((c) => p.append('ranges', range(c)));
  const [current, ...ids] = (await requestSheet(token, '/values:batchGet?' + p, {}, spreadsheet)).valueRanges
    .map((f) => (f.values && f.values[0] ? f.values[0][0] : ''));
  if (source.verify.some(([, text], i) => cellText(ids[i]) !== text) || current !== from) {
    throw errorT('The sheet has changed since it was last read. Nothing was saved: tap Refresh and try again.');
  }
  const target = range(source.column);
  await requestSheet(token, '/values/' + encodeURIComponent(target) + '?valueInputOption=RAW',
    { method: 'PUT', body: JSON.stringify({ range: target, values: [[to]] }) }, spreadsheet);
}

// Receives {tab: rows}. All totals come out in CAD.
function buildPortfolio(tabs) {
  const warnings = [];
  const read = (tab, columns) => readTab(tabs[tab] || [], tab, columns, warnings);

  const exchange = {};
  read('Currencies', ['Conversion', 'Rate']).forEach((l) => { exchange[l.Conversion] = cellNumber(l.Rate); });
  const rates = { CAD: 1, USD: exchange['CAD/USD'], BRL: exchange['CAD/BRL'] };
  if (!rates.USD || !rates.BRL) throw errorT('The Currencies tab is missing the CAD/USD or CAD/BRL rate. Try refreshing in a minute.');
  const toCad = (amount, currency) => (amount === null || !rates[currency] ? null : amount / rates[currency]);

  const items = [];
  const add = (i) => {
    i.country = i.currency === 'BRL' ? 'Brazil' : 'Canada';
    i.institution = i.institution || 'Not specified';
    // The account (RRSP, TFSA...) only exists if the tab has that column, and it applies to Canada.
    i.account = i.country === 'Brazil' ? 'Brazil' : i.account || (i.type === 'Retirement plan' ? i.type : 'Not specified');
    i.bucket = bucketOf(i);
    items.push(i);
  };

  // Where the quantity is and which cells identify the asset in that row.
  const source = (l, quantity, ids) => (typeof l[quantity] !== 'number' ? null : {
    tab: l._tab, row: l._row, column: l._columns[quantity], verify: ids.map((c) => [l._columns[c], cellText(l[c])]).concat(l._account ? [[l._accountColumn, l._account]] : []),
  });

  // Columns the dashboard uses when they exist, with no warning when they are missing.
  const optional = (tab, column) => ((tabs[tab] || []).some((l) => l.map(cellText).includes(column)) ? [column] : []);
  const DAY_CHANGE = 'Day Change (%)'; // day change, in %
  const day = (l) => (typeof l[DAY_CHANGE] === 'number' ? l[DAY_CHANGE] : null);

  read('ETFs', ['Class', 'Ticket', 'Description', 'Quantity', 'Currency', 'Value', 'Total (CAD)', 'MER (%)', 'Broker', ...optional('ETFs', DAY_CHANGE)])
    .filter((l) => l.Ticket && l.Class)
    .forEach((l) => add({
      type: 'ETFs and crypto', assetClass: l.Class, name: l.Ticket.replace(/^TSE:/, ''), description: l.Description,
      quantity: cellNumber(l.Quantity), currency: l.Currency, price: cellNumber(l.Value),
      cad: cellNumber(l['Total (CAD)']), mer: cellNumber(l['MER (%)']), day: day(l), institution: l.Broker, account: l._account,
      source: source(l, 'Quantity', ['Ticket', 'Broker']),
    }));

  const addBrazilian = (l, type, assetClass, name, description, column, ids) => {
    const total = cellNumber(l.Total);
    const qty = cellNumber(l[column]);
    add({
      type: type, assetClass: assetClass, name: name, description: description, quantity: qty, currency: 'BRL',
      price: total !== null && qty ? total / qty : null, cad: toCad(total, 'BRL'), day: day(l), institution: l.Broker,
      source: source(l, column, ids),
    });
  };
  // "Quantidate" is spelled this way in the sheet.
  read('Ações', ['Ticket', 'Empresa', 'Quantidate', 'Total', 'Broker', ...optional('Ações', DAY_CHANGE)]).filter((l) => l.Ticket)
    .forEach((l) => addBrazilian(l, 'Stocks', 'Emerging', l.Ticket, l.Empresa, 'Quantidate', ['Ticket', 'Empresa']));
  // Without the Descrição column, shows the segment.
  read('FIIs', ['Ticket', 'Segmento', 'Quantidade', 'Total', 'Broker', ...optional('FIIs', 'Descrição'), ...optional('FIIs', DAY_CHANGE)]).filter((l) => l.Ticket)
    .forEach((l) => addBrazilian(l, 'REITs', 'Emerging', l.Ticket, l['Descrição'] || l.Segmento, 'Quantidade', ['Ticket', 'Broker']));
  read('Títulos', ['Tipo', 'Título', 'Quantidade', 'Total', 'Broker']).filter((l) => l['Título'])
    .forEach((l) => addBrazilian(l, 'Fixed income', 'Bond', l['Título'], l.Tipo, 'Quantidade', ['Título', 'Broker']));

  // `balance` is the value in the account's currency: there is no quantity here.
  const balance = (l, institution, column, type, assetClass) => {
    const amount = cellNumber(l[column]);
    add({
      type: type, assetClass: assetClass, name: l[institution], description: type, quantity: null, currency: l.Currency, balance: amount,
      price: null, cad: toCad(amount, l.Currency), institution: l[institution], account: l._account,
      source: source(l, column, [institution, 'Currency']),
    });
  };
  read('Savings', ['Institution', 'Value', 'Currency']).filter((l) => l.Institution && l.Institution !== 'Total')
    .forEach((l) => balance(l, 'Institution', 'Value', 'Accounts and savings', 'Cash'));
  read('Group Retirement', ['Broker', 'Total', 'Currency']).filter((l) => l.Broker && l.Broker !== 'Total')
    .forEach((l) => balance(l, 'Broker', 'Total', 'Retirement plan', 'Group Retirement'));

  const otherAssets = read('Other', ['Item', 'Share']).filter((l) => l.Item && l.Item !== 'Total')
    .map((l) => ({ name: l.Item, cad: cellNumber(l.Share) }));

  const goals = read('Aggregate', ['Class', '%', 'Target', 'Diff (CAD)']).filter((l) => l.Class && l.Class !== 'Total')
    .map((l) => ({ assetClass: l.Class, current: cellNumber(l['%']), target: cellNumber(l.Target), difference: cellNumber(l['Diff (CAD)']) }));

  // Rating of each class in the Aggregate tab, if the column exists. "Volatitity" is spelled this way in the sheet.
  const classify = (field, column) => {
    if (!(tabs.Aggregate || []).some((l) => l.map(cellText).includes(column))) return false;
    const m = new Map(read('Aggregate', ['Class', column]).map((l) => [l.Class, l[column]]));
    items.forEach((i) => { i[field] = m.get(i.assetClass) || 'Not specified'; });
    return true;
  };
  const hasVolatility = classify('volatility', 'Volatitity') || classify('volatility', 'Volatility');
  const hasLiquidity = classify('liquidity', 'Liquidity');

  // Invest tab: only the classes below target. `missing` is how much is missing, in % of the target.
  const contributions = read('Invest', ['Class', 'Diff', 'Buy Distribution'])
    .map((l) => ({ assetClass: l.Class, missing: cellNumber(l.Diff), share: cellNumber(l['Buy Distribution']) }))
    .filter((a) => a.assetClass && a.share > 0);

  const objective = read('Net Worth', ['Item', 'CAD']).find((l) => l.Item === 'Liquid Target');

  const projection = Object.fromEntries(read('Time Progress', ['Item', 'Value']).map((l) => [l.Item, cellNumber(l.Value)]));
  const plan = { rate: projection['Net Interest Rate'], contribution: projection['Biweekly Payment'], goal: projection.Target };
  // Withdrawal rate: how much of the goal is spent per year. Without the column in the sheet, the 4% rule applies.
  const withdrawal = cellNumber(readTab(tabs['Cash Flow'] || [], 'Cash Flow', ['Withdrawal Rate'], [])[0]?.['Withdrawal Rate']);
  plan.withdrawal = withdrawal > 0 && withdrawal < 1 ? withdrawal : 0.04;

  // Icons tab, optional: a small base64 PNG per institution.
  const icons = new Map((tabs.Icons ? read('Icons', ['Institution', 'Icon']) : [])
    .filter((l) => /^iVBORw0KGgo[A-Za-z0-9+/]+=*$/.test(l.Icon)).map((l) => [l.Institution, 'data:image/png;base64,' + l.Icon]));
  // Color column, optional: the color of each institution's slice, like #820AD1.
  const hasColor = (tabs.Icons || []).some((l) => l.map(cellText).includes('Color'));
  const colors = new Map((hasColor ? read('Icons', ['Institution', 'Color']) : []).filter((l) => /^#[0-9a-f]{6}$/i.test(l.Color)).map((l) => [l.Institution, l.Color]));

  return {
    icons: icons, colors: colors,
    plan: [plan.rate, plan.contribution, plan.goal].every((v) => typeof v === 'number') ? plan : null,
    hasVolatility: hasVolatility,
    hasLiquidity: hasLiquidity,
    hasAccount: items.some((i) => !['Brazil', 'Retirement plan', 'Not specified'].includes(i.account)),
    items: items, otherAssets: otherAssets, goals: goals, contributions: contributions, rates: rates, usdBrl: exchange['USD/BRL'] || rates.BRL / rates.USD, warnings: warnings,
    objective: objective ? cellNumber(objective.CAD) : null,
  };
}

// Asset type for the donut. Splits the ETFs by what they hold.
function bucketOf(i) {
  if (i.type === 'Stocks' || i.type === 'REITs') return 'Brazilian equities';
  if (i.type === 'Fixed income') return 'Brazilian fixed income';
  if (i.type !== 'ETFs and crypto') return i.type;
  return { Cash: 'Cash ETFs', Bond: 'Bond ETFs', 'Stores of Value': 'Gold, silver and crypto' }[i.assetClass] || 'Equity ETFs';
}

// Rows of the tab as {column: value} objects. The header is the first row with all the columns.
function readTab(values, name, columns, warnings) {
  const start = values.findIndex((l) => {
    const names = l.map(cellText);
    return columns.every((c) => names.includes(c));
  });
  if (start < 0) {
    warnings.push(['Could not read the {0} tab: it needs the columns {1}.', name, columns.join(', ')]);
    return [];
  }
  const names = values[start].map(cellText);
  const account = names.findIndex((n) => /^(account|account type|conta|tipo de conta)$/i.test(n));
  const letters = Object.fromEntries(columns.map((c) => [c, String.fromCharCode(65 + names.indexOf(c))]));
  return values.slice(start + 1).map((l, k) => {
    const o = { _tab: name, _row: start + 2 + k, _columns: letters, _account: account < 0 ? '' : cellText(l[account]), _accountColumn: String.fromCharCode(65 + account) };
    columns.forEach((c) => {
      const v = l[names.indexOf(c)];
      o[c] = typeof v === 'number' ? v : cellText(v);
    });
    return o;
  });
}

function cellText(v) {
  return String(v === null || v === undefined ? '' : v).trim();
}

// Number, or null if the cell is empty or has an error (#N/A, Loading...).
function cellNumber(v) {
  if (typeof v === 'number') return isFinite(v) ? v : null;
  let s = cellText(v).replace(/[$\s]/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  return s !== '' && isFinite(Number(s)) ? Number(s) : null;
}
