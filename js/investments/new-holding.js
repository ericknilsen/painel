// "Add holding" form: inserts a new row in the ETFs, Ações or FIIs tab, with the same formulas as the others.
const f_ = (formula) => ({ formulaValue: formula });
const HOLDING_TYPES = {
  etf: {
    tab: 'ETFs', label: 'ETF', symbol: (ticker) => ticker,
    columns: ['Class', 'Ticket', 'Description', 'Quantity', 'Currency', 'Value', 'Total', 'Total (CAD)', 'Proportion', 'MER (%)', 'Broker', 'Account', 'Day Change (%)'],
    verify: [1, 3, 10, 11],
    row: (d, r) => [d.assetClass, d.ticker, d.description, d.quantity, d.currency, f_(`=GOOGLEFINANCE(B${r})`), f_(`=D${r}*F${r}`),
      f_(`=G${r}*GOOGLEFINANCE("CURRENCY:"&E${r}&"CAD")`), f_(`=H${r}/SUM(H:H)`), d.mer, d.institution, d.account, f_(`=IFERROR(GOOGLEFINANCE(B${r};"changepct");"")`)],
  },
  stock: {
    tab: 'Ações', label: 'Brazilian stock', symbol: (ticker) => 'BVMF:' + ticker, currency: 'BRL',
    columns: ['Ticket', 'Empresa', 'Setor', 'Quantidate', 'Total', 'Proporção', 'Objetivo', 'Lucro', 'Diff', 'Buy Rank', 'Broker', 'Day Change (%)'],
    verify: [0, 3, 10],
    row: (d, r) => [d.ticker, d.description, '', d.quantity, f_(`=D${r}*GOOGLEFINANCE(CONCAT("BVMF:";A${r}))`), f_(`=E${r}/SUM(E:E)`),
      f_(`=H${r}/SUM(H$2:H)`), 1, f_(`=G${r}-F${r}`), f_(`=RANK(I${r};I:I)`), d.institution,
      f_(`=IFERROR(GOOGLEFINANCE("BVMF:"&TRIM(A${r});"changepct");"")`)],
  },
  fii: {
    tab: 'FIIs', label: 'Brazilian REIT (FII)', symbol: (ticker) => ticker, currency: 'BRL',
    columns: ['Ticket', 'Segmento', 'Tipo', 'Ajustado', 'Quantidade', 'Total', 'Proporção', 'Objetivo', 'Diff', 'Buy Rank', 'Broker', 'Descrição', 'Day Change (%)'],
    verify: [0, 4, 10],
    row: (d, r) => [d.ticker, '', '', 1, d.quantity, f_(`=E${r}*GOOGLEFINANCE(A${r})`), f_(`=F${r}/SUM(F:F)`),
      f_(`=D${r}/SUM(D:D)`), f_(`=H${r}-G${r}`), f_(`=RANK(I${r};I:I)`), d.institution, d.description,
      f_(`=IFERROR(GOOGLEFINANCE(A${r};"changepct");"")`)],
  },
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function tokenOrError() {
  const token = Login.token();
  if (!token) throw errorT('Your access has expired. Tap Refresh and try again.');
  return token;
}

// Only the sheet queries Google Finance: the Check tab receives the ticker and returns price, name and currency.
async function lookUpPrice(token, symbol) {
  const write = (v) => requestSheet(token, '/values/' + encodeURIComponent("'Check'!A2") + '?valueInputOption=RAW',
    { method: 'PUT', body: JSON.stringify({ range: "'Check'!A2", values: [[v]] }) });
  const p = new URLSearchParams({ valueRenderOption: 'UNFORMATTED_VALUE', ranges: "'Check'!A2:D2" });
  await write('');
  await write(symbol);
  for (let i = 0; i < 6; i++) {
    const [echoed, price, name, currency] = ((await requestSheet(token, '/values:batchGet?' + p)).valueRanges[0].values || [[]])[0];
    if (echoed === symbol && typeof price === 'number' && price > 0) {
      const text = (v) => (typeof v === 'string' && !/^(#|loading)/i.test(v) ? v : '');
      return { price, name: text(name), currency: text(currency) };
    }
    await wait(800);
  }
  return null;
}

async function readTabForInsert(token, type) {
  const p = new URLSearchParams({ valueRenderOption: 'FORMULA', ranges: "'" + type.tab + "'" });
  const [tabs, r] = await Promise.all([requestSheet(token, '?fields=sheets.properties(title,sheetId)'), requestSheet(token, '/values:batchGet?' + p)]);
  const rows = r.valueRanges[0].values || [];
  if (type.columns.some((c, i) => cellText((rows[0] || [])[i]) !== c)) {
    throw errorT('The columns of the {0} tab changed. Nothing was saved.', type.tab);
  }
  return { rows, sheetId: tabs.sheets.find((s) => s.properties.title === type.tab).properties.sheetId };
}

const sendBatch = (token, requests) => requestSheet(token, ':batchUpdate', { method: 'POST', body: JSON.stringify({ requests }) });
const rowRange = (sheetId, row, columns) => ({ sheetId, startRowIndex: row - 1, endRowIndex: row, startColumnIndex: 0, endColumnIndex: columns });

// Writes to the first free row, copying the format of the row above.
async function insertHolding(token, type, d) {
  const { rows, sheetId } = await readTabForInsert(token, type);
  const row = rows.length + 1;
  const n = type.columns.length;
  const values = type.row(d, row);
  const cell = (v) => (v === '' || v === null ? {} : { userEnteredValue: typeof v === 'object' ? v : typeof v === 'number' ? { numberValue: v } : { stringValue: v } });
  await sendBatch(token, [
    { copyPaste: { source: rowRange(sheetId, row - 1, n), destination: rowRange(sheetId, row, n), pasteType: 'PASTE_FORMAT' } },
    { updateCells: { range: rowRange(sheetId, row, n), rows: [{ values: values.map(cell) }], fields: 'userEnteredValue' } },
  ]);
  return { type, row, values };
}

// Undoes only if the row is still the last one and is just as it was saved.
async function removeHolding(token, { type, row, values }) {
  const { rows, sheetId } = await readTabForInsert(token, type);
  const current = rows[row - 1] || [];
  if (rows.length !== row || type.verify.some((c) => (current[c] ?? '') !== values[c])) {
    throw errorT('The sheet changed since it was last read. Nothing was deleted.');
  }
  await sendBatch(token, [{ updateCells: { range: rowRange(sheetId, row, type.columns.length), fields: 'userEnteredValue' } }]);
}

function openNewHolding() {
  const { items, goals } = state.data;
  const unique = (list) => [...new Set(list)];
  const field = (label, input, wide) => el('label', 'field sub' + (wide ? ' wide' : ''), el('span', '', t(label)), input);
  const input = (example, mode) => {
    const e = el('input');
    e.autocomplete = 'off';
    e.placeholder = example;
    if (mode) e.inputMode = mode;
    return e;
  };
  const choice = (options, empty) => el('select', '', ...(empty ? [['', t(empty)]] : []).concat(options).map(([v, label]) => new Option(label, v)));

  const type = choice(Object.entries(HOLDING_TYPES).map(([k, v]) => [k, t(v.label)]));
  const ticker = input('VOO');
  ticker.setAttribute('autocapitalize', 'characters');
  ticker.spellcheck = false;
  const quantity = input('12', 'decimal');
  const description = input('Vanguard S&P 500 ETF');
  const assetClass = choice(goals.map((m) => m.assetClass).filter((c) => c !== 'Group Retirement').map((c) => [c, term(c)]), 'Choose');
  const currency = choice(['CAD', 'USD', 'BRL'].map((m) => [m, m]), 'Choose');
  const account = choice(unique(['RRSP', 'TFSA', 'Non-registered', ...items.map((i) => i.account).filter((c) => !['Brazil', 'Retirement plan', 'Not specified'].includes(c))]).map((c) => [c, c]), 'Choose');
  const institution = choice(unique(items.filter((i) => ['ETFs and crypto', 'Stocks', 'REITs'].includes(i.type) && i.institution !== 'Not specified').map((i) => i.institution)).sort().map((i) => [i, i]), 'Choose');
  const mer = input(fmt(0.03, 2), 'decimal');
  const check = button(t('Check price'), 'check', () => lookUp());
  const quote = el('p', 'sub quote');
  const notice = el('p', 'sub');
  quote.setAttribute('role', 'status');
  notice.setAttribute('role', 'status');
  const save = el('button', 'signIn', t('Add holding'));
  const classField = field('Class', assetClass), currencyField = field('Currency', currency), accountField = field('Account', account), merField = field('MER, in % (optional)', mer);

  let price = null; // { ticker, price, name, currency } of the last ticker checked
  let suggested = []; // [field, value] filled in from an asset that already exists
  const rule = () => HOLDING_TYPES[type.value];
  const typedTicker = () => ticker.value.trim().toUpperCase();
  const nameOf = (code) => code.replace(/^TSE:/, '');
  const isBrazilian = () => (rule().currency || currency.value) === 'BRL';
  const duplicate = () => items.find((i) => i.name === nameOf(typedTicker()) && i.institution === institution.value && (isBrazilian() || i.account === account.value));

  const update = () => {
    const etf = type.value === 'etf';
    classField.hidden = currencyField.hidden = merField.hidden = !etf;
    accountField.hidden = isBrazilian();
    currency.disabled = Boolean(price && price.currency);
    check.disabled = !typedTicker();
    const n = parseQuantity(quantity.value);
    const m = mer.value.trim() ? parseQuantity(mer.value) : '';
    const missing = !price ? 'Check the price before adding.'
      : !n ? 'Enter the quantity.'
        : etf && !assetClass.value ? 'Choose the class.'
          : etf && !currency.value ? 'Choose the currency.'
            : !isBrazilian() && !account.value ? 'Choose the account.'
              : !institution.value ? 'Choose the institution.'
                : m === null ? 'Enter the MER as a number.'
                  : duplicate() ? 'You already hold this in this account. Use Edit quantity.' : '';
    save.disabled = Boolean(missing);
    notice.textContent = missing ? t(missing) : t('Total: {0}', money(n * price.price, currency.value, 2));
  };

  async function lookUp() {
    const symbol = typedTicker();
    if (!symbol || check.disabled) return;
    const startType = type.value;
    check.disabled = true;
    quote.textContent = t('Checking Google Finance…');
    try {
      const r = await lookUpPrice(tokenOrError(), rule().symbol(symbol));
      if (typedTicker() !== symbol || type.value !== startType) return;
      if (!r) {
        quote.textContent = t(startType === 'etf' ? 'Google found no price. Try adding the exchange, for example TSE:CASH.' : 'Google found no price. Check the ticker.');
        return;
      }
      if (r.currency && !['CAD', 'USD', 'BRL'].includes(r.currency)) {
        quote.textContent = t('This asset is in {0}. The sheet only takes CAD, USD and BRL.', r.currency);
        return;
      }
      if (rule().currency && r.currency && r.currency !== rule().currency) {
        quote.textContent = t('This ticker is not Brazilian: {0}. Check the type.', r.name || r.currency);
        return;
      }
      price = r;
      currency.value = rule().currency || r.currency;
      quote.textContent = [r.name, money(r.price, currency.value, 2)].filter(Boolean).join(' · ')
        + (startType === 'etf' ? '. ' + t('If this is not the one, add the exchange, for example TSE:CASH.') : '');
      // If the asset is already held in another account, there is no need to enter the class and MER again.
      const same = startType === 'etf' && items.find((i) => i.name === nameOf(symbol) && i.type === 'ETFs and crypto');
      if (same) {
        suggested = [[assetClass, same.assetClass], [description, same.description],
          [mer, typeof same.mer === 'number' ? same.mer.toLocaleString(Language.local(), { maximumFractionDigits: 4 }) : '']].filter(([c]) => !c.value);
        suggested.forEach(([c, v]) => { c.value = v; });
      }
    } catch (e) {
      quote.textContent = e.status === 400 ? t('Could not find the Check tab in the sheet.') : e.message;
    } finally {
      update();
    }
  }

  const reset = () => {
    suggested.forEach(([c, v]) => { if (c.value === v) c.value = ''; });
    suggested = [];
    price = null;
    quote.textContent = '';
    currency.value = '';
    update();
  };
  ticker.oninput = reset;
  ticker.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); lookUp(); } };
  type.onchange = () => { ticker.placeholder = { etf: 'VOO', stock: 'PETR4', fii: 'HGLG11' }[type.value]; description.placeholder = { etf: 'Vanguard S&P 500 ETF', stock: 'Petrobras', fii: 'Pátria Log' }[type.value]; reset(); };
  [quantity, mer].forEach((e) => { e.oninput = update; });
  [assetClass, currency, account, institution].forEach((e) => { e.onchange = update; });

  const close = button('×', 'close', () => dialog.close());
  close.setAttribute('aria-label', t('Close'));
  const form = el('form', 'entry', el('div', 'top', el('h2', '', t('Add holding')), close),
    el('div', 'grid', field('Type', type), field('Quantity', quantity),
      el('div', 'wide lookup', field('Ticker', ticker), check), quote,
      classField, currencyField, accountField, field('Institution', institution), field('Description (optional)', description), merField), notice, save);
  const dialog = $('dialog');
  dialog.replaceChildren(form);
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (save.disabled) return;
    const d = {
      ticker: typedTicker(), quantity: parseQuantity(quantity.value), assetClass: assetClass.value, currency: currency.value, institution: institution.value,
      account: isBrazilian() ? '' : account.value, description: description.value.trim() || price.name || typedTicker(), mer: mer.value.trim() ? parseQuantity(mer.value) : '',
    };
    const controls = [...form.elements].filter((x) => !x.disabled);
    controls.forEach((x) => { x.disabled = true; });
    notice.textContent = t('Saving to the sheet…');
    try {
      const saved = await insertHolding(tokenOrError(), rule(), d);
      dialog.close();
      await showNewHolding(nameOf(d.ticker), saved);
    } catch (error) {
      controls.forEach((x) => { x.disabled = false; });
      notice.textContent = error.message;
    }
  };
  update();
  dialog.showModal();
  ticker.focus();
}

// Shows the new asset in the search. The price can take a few seconds to appear in the sheet.
async function showNewHolding(name, saved) {
  const ready = () => state.data.items.some((i) => i.name === name && i.source && i.source.row === saved.row && i.cad);
  await load();
  for (let i = 0; i < 3 && !ready(); i++) { await wait(1500); await load(); }
  $('search').value = name;
  $('search').oninput();
  const text = el('span', 'sub', t('{0} was added to the sheet.', name));
  text.setAttribute('role', 'status');
  const undo = button(t('Undo'), 'action', async () => {
    undo.disabled = true;
    try {
      await removeHolding(tokenOrError(), saved);
      $('newHoldingNotice').replaceChildren();
      $('search').value = '';
      $('search').oninput();
      await load();
    } catch (e) {
      text.textContent = e.message;
      undo.disabled = false;
    }
  });
  $('newHoldingNotice').replaceChildren(el('div', 'saved', text, undo));
  $('newHoldingNotice').scrollIntoView({ block: 'nearest' });
}

$('addHolding').onclick = openNewHolding;
