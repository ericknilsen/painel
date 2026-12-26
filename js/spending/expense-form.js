// Expense form: inserts, updates or deletes a row in the Expenses tab. Settlement payments go to the Paid tab.
// trips.js writes with the same functions to the Trips and Items tabs, in the CONFIG.trips spreadsheet.
const EXPENSE_COLUMNS = ['Type', 'Item', 'Value', 'Person', 'Date'];
const PAYMENT_COLUMNS = ['Person', 'Item', 'Value', 'Date'];
const TAB_COLUMNS = { Trips: TRIP_COLUMNS, Items: ITEM_COLUMNS };
const spreadsheetFor = (tab) => (TAB_COLUMNS[tab] ? CONFIG.trips : CONFIG.spending);
const columnsFor = (tab) => TAB_COLUMNS[tab] || (tab === 'Paid' ? PAYMENT_COLUMNS : state.spending?.canBeIndividual ? [...EXPENSE_COLUMNS, INDIVIDUAL] : EXPENSE_COLUMNS);
const twoDigits = (n) => String(n).padStart(2, '0');
const toDateInput = (d) => d.getFullYear() + '-' + twoDigits(d.getMonth() + 1) + '-' + twoDigits(d.getDate());
const toDateNumber = (text) => { const [a, m, d] = text.split('-').map(Number); return (Date.UTC(a, m - 1, d) - Date.UTC(1899, 11, 30)) / 864e5; };

// Reads the tab again before saving. With `row`, it only goes on if that row is still equal to `from`.
async function prepareExpense(token, row, from, tab = 'Expenses') {
  const columns = columnsFor(tab);
  const p = new URLSearchParams({ valueRenderOption: 'UNFORMATTED_VALUE', ranges: "'" + tab + "'" });
  const [tabs, r] = await Promise.all([requestSheet(token, '?fields=sheets.properties(title,sheetId)', {}, spreadsheetFor(tab)),
    requestSheet(token, '/values:batchGet?' + p, {}, spreadsheetFor(tab))]);
  const warnings = [];
  const rows = readTab([...(r.valueRanges[0].values || []), []], tab, columns, warnings);
  if (warnings.length) throw errorT('The columns of the {0} tab changed. Nothing was saved.', tab);
  const current = row && rows.find((l) => l._row === row);
  if (row && (!current || columns.some((c) => current[c] !== from[c]))) {
    throw errorT('The sheet has changed since it was last read. Nothing was saved: tap Refresh and try again.');
  }
  return { rows, sheetId: tabs.sheets.find((s) => s.properties.title === tab).properties.sheetId,
    column: (c) => rows[0]._columns[c].charCodeAt(0) - 65 };
}

const expenseCell = (v) => (v === '' ? {} : { userEnteredValue: typeof v === 'number' ? { numberValue: v } : { stringValue: v } });
const isDateColumn = (c) => c === 'Date' || c === 'End';
const DATE_FORMAT = { userEnteredFormat: { numberFormat: { type: 'DATE', pattern: 'd/m/yyyy' } } };
const sendExpense = (token, requests, tab) => requestSheet(token, ':batchUpdate', { method: 'POST', body: JSON.stringify({ requests }) }, spreadsheetFor(tab));

const insertExpense = async (token, entry, tab = 'Expenses') => sendExpense(token, [appendRows(await prepareExpense(token, null, null, tab), [entry], tab)], tab);

// Adds rows at the end of a tab already read by prepareExpense.
function appendRows({ sheetId, column }, entries, tab) {
  const columns = columnsFor(tab);
  const rows = entries.map((entry) => {
    const values = Array.from({ length: Math.max(...columns.map(column)) + 1 }, () => ({}));
    columns.forEach((c) => { values[column(c)] = { ...expenseCell(entry[c]), ...(isDateColumn(c) ? DATE_FORMAT : {}) }; });
    return { values };
  });
  return { appendCells: { sheetId, rows, fields: 'userEnteredValue,userEnteredFormat.numberFormat' } };
}

// Only writes to the columns that changed.
async function updateExpense(token, row, from, to, tab = 'Expenses') {
  await sendExpense(token, cellUpdates(await prepareExpense(token, row, from, tab), row, from, to, tab), tab);
}

function cellUpdates({ sheetId, column }, row, from, to, tab) {
  return columnsFor(tab).filter((c) => to[c] !== from[c]).map((c) => {
    const date = isDateColumn(c) && typeof to[c] === 'number' && typeof from[c] !== 'number';
    return { updateCells: {
      range: { sheetId, startRowIndex: row - 1, endRowIndex: row, startColumnIndex: column(c), endColumnIndex: column(c) + 1 },
      rows: [{ values: [{ ...expenseCell(to[c]), ...(date ? DATE_FORMAT : {}) }] }],
      fields: 'userEnteredValue' + (date ? ',userEnteredFormat.numberFormat' : ''),
    } };
  });
}

// Removes the whole row, so there is no gap in the middle of the tab.
async function deleteExpense(token, row, from, tab = 'Expenses') {
  const { sheetId } = await prepareExpense(token, row, from, tab);
  await sendExpense(token, [removeRow(sheetId, row)], tab);
}
const removeRow = (sheetId, row) => ({ deleteDimension: { range: { sheetId, dimension: 'ROWS', startIndex: row - 1, endIndex: row } } });

// Money: greater than zero and at most two decimals. In Portuguese, "1.500" is one thousand five hundred, not 1.5.
function parseMoney(text) {
  const thousands = Language.current === 'en' ? /^\d{1,3}(,\d{3})+$/ : /^\d{1,3}(\.\d{3})+$/;
  const clean = text.replace(/[$\s]/g, '');
  const n = thousands.test(clean) ? Number(clean.replace(/[.,]/g, '')) : parseQuantity(clean);
  return n > 0 && Number(n.toFixed(2)) === n ? n : null;
}

// Without `expense`, inserts a new one, already under the name of the person using the dashboard. `template` is a new one already filled in, with a fixed description.
function openExpense(expense, template) {
  const initial = expense || template;
  const { spending, shares, canBeIndividual } = state.spending;
  const field = (label, control, wide) => el('label', 'field sub' + (wide ? ' wide' : ''), el('span', '', t(label)), control);
  const choice = (options) => el('select', '', ...options.map(([v, label]) => new Option(label, v)));
  const withCurrent = (list, current) => [...new Set([...list, ...(current ? [current] : [])])];

  const amount = el('input');
  amount.inputMode = 'decimal';
  amount.autocomplete = 'off';
  amount.placeholder = fmt(25.9, 2);
  const item = el('input');
  item.autocomplete = 'off';
  item.placeholder = t('Weekly groceries');
  item.setAttribute('list', 'expenseItems');
  const uses = new Map();
  spending.forEach((g) => uses.set(g.item, (uses.get(g.item) || 0) + 1));
  const suggestions = el('datalist', '', ...[...uses].filter(([name, n]) => name && n > 1).sort((a, b) => b[1] - a[1]).map(([name]) => new Option('', name)));
  suggestions.id = 'expenseItems';
  const type = choice([['', t('Choose')], ...withCurrent([...Object.keys(EXPENSE_TYPES), ...spending.map((g) => g.type)]).map((k) => [k, expenseTypeName(k)])]);
  const person = choice(withCurrent(shares.map((p) => p.name), initial?.person).map((p) => [p, p]));
  const date = el('input');
  date.type = 'date';
  date.value = toDateInput(initial?.date || new Date());
  person.value = (shares[CONFIG.portfolios.indexOf(portfolio)] || shares[0])?.name || '';
  if (initial) {
    if (initial.amount) amount.value = fmt(initial.amount, 2);
    item.value = initial.item;
    type.value = initial.type;
    if (initial.person) person.value = initial.person;
  }
  item.readOnly = Boolean(template);
  const individual = el('input');
  individual.type = 'checkbox';
  individual.checked = Boolean(expense?.individual);
  const individualHint = el('span', 'sub');
  const individualField = canBeIndividual && shares.length === 2 && !template
    ? [el('label', 'toggleField wide', individual, el('span', '', el('span', '', t('Individual expense')), individualHint))] : [];

  const title = t(expense ? 'Edit expense' : template ? 'Add extra payment' : 'Add expense');
  const notice = el('p', 'sub');
  notice.setAttribute('role', 'status');
  const save = el('button', 'signIn', expense ? t('Save') : title);
  // Whatever was not touched stays exactly as it is in the sheet.
  const readForm = () => {
    const n = parseMoney(amount.value);
    const entry = { Type: type.value, Item: item.value.trim(), Value: n, Person: person.value, Date: date.value ? toDateNumber(date.value) : '' };
    if (canBeIndividual) entry[INDIVIDUAL] = individual.checked ? 'Yes' : '';
    if (expense) {
      if (canBeIndividual && individual.checked === expense.individual) entry[INDIVIDUAL] = expense.raw[INDIVIDUAL];
      if (n === Number(expense.amount.toFixed(2))) entry.Value = expense.raw.Value;
      if (date.value === toDateInput(expense.date)) entry.Date = expense.raw.Date;
      if (type.value === expense.type) entry.Type = expense.raw.Type;
    }
    return entry;
  };
  const check = () => {
    const entry = readForm();
    const missing = entry.Value === null ? t('Enter the amount, for example {0}', fmt(25.9, 2))
      : !entry.Item ? t('Enter the description.')
        : !type.value ? t('Choose the category.')
          : !entry.Person ? t('Choose the person.')
            : !date.value ? t('Choose the date.') : '';
    individualHint.textContent = t(individual.checked ? '100% for {0}, outside the {1} split.' : 'Check it if this is only for {0}: it stays out of the {1} split.', person.value, splitRatio(shares));
    const same = expense && columnsFor('Expenses').every((c) => entry[c] === expense.raw[c]);
    const duplicate = !missing && !same && spending.some((g) => g !== expense && g.amount === parseMoney(amount.value)
      && g.item.toLowerCase() === entry.Item.toLowerCase() && toDateInput(g.date) === date.value);
    save.disabled = Boolean(missing || same);
    notice.textContent = missing || (duplicate ? t('Heads up: the same expense already exists on this date.') : '');
  };
  item.oninput = () => {
    const before = spending.findLast((g) => g.item.toLowerCase() === item.value.trim().toLowerCase());
    if (before && !type.value) type.value = before.type;
    check();
  };
  amount.oninput = date.oninput = type.onchange = person.onchange = individual.onchange = check;

  const dialog = $('dialog');
  const close = button('×', 'close', () => dialog.close());
  close.setAttribute('aria-label', t('Close'));
  const form = el('form', 'entry', el('div', 'top', el('h2', '', title), close),
    el('div', 'grid', field('Amount, in CAD', amount), field('Date', date), field('Description', item, true), field('Category', type), field('Person', person), ...individualField),
    suggestions, notice, save, ...(expense && !isExtra(expense) && state.trips ? [button(t('Move to a trip'), 'action soft', () => openMove(expense, form))] : []),
    ...(expense ? [button(t('Delete expense'), 'deleteButton', () => confirmDelete(expense, form))] : []));
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (save.disabled) return;
    const entry = readForm();
    const [year, month, day] = date.value.split('-').map(Number);
    const controls = [...form.elements].filter((x) => !x.disabled);
    controls.forEach((x) => { x.disabled = true; });
    notice.textContent = t('Saving to the sheet…');
    try {
      const token = tokenOrError();
      await (expense ? updateExpense(token, expense.row, expense.raw, entry) : insertExpense(token, entry));
    } catch (error) {
      controls.forEach((x) => { x.disabled = false; });
      notice.textContent = error.messageParts ? error.message : t('The connection failed. Refresh and check whether the expense was saved before trying again.');
      return;
    }
    dialog.close();
    await showExpense(entry, new Date(year, month - 1, day), expense);
  };
  check();
  dialog.replaceChildren(form);
  dialog.showModal();
  if (!expense) amount.focus();
}

// Replaces the form with a question. Only the red button deletes; Cancel goes back to the form.
// Works for expenses and, with `tab` = 'Paid', for payments.
function confirmDelete(expense, form, tab = 'Expenses') {
  const payment = tab === 'Paid';
  const dialog = $('dialog');
  const notice = el('p', 'sub');
  notice.setAttribute('role', 'status');
  const cancel = button(t('Cancel'), 'check', () => { dialog.replaceChildren(form); });
  const deleteButton = button(t('Delete'), 'destructive', async () => {
    deleteButton.disabled = cancel.disabled = true;
    notice.textContent = t('Deleting from the sheet…');
    try {
      await deleteExpense(tokenOrError(), expense.row, expense.raw, tab);
    } catch (error) {
      deleteButton.disabled = cancel.disabled = false;
      notice.textContent = error.messageParts ? error.message : t('The connection failed. Tap Refresh to see the current state.');
      return;
    }
    dialog.close();
    state.month = expense.month;
    if (payment) state.settlementNotice = null; // Undo for a recorded payment is no longer valid
    await loadSpending();
    notifyExpense(payment ? t('Payment deleted: {0}, from {1}.', cadMoney(expense.amount, 2), expense.person) : t('Expense deleted: {0}.', expense.item), async () => {
      // Goes back at the end of the tab: inserting a row in the middle would disturb the sheet's formulas.
      await insertExpense(tokenOrError(), expense.raw, tab);
      state.month = expense.month;
      if (!payment) state.openTypes = new Set([expense.type]);
    }, payment ? 'paymentNotice' : 'expenseNotice');
  });
  dialog.replaceChildren(el('div', 'entry', el('h2', 'question', t(payment ? 'Delete this payment?' : 'Delete this expense?')),
    el('div', 'name', row(expense.item || (payment ? t('Payment') : expenseTypeName(expense.type)), cadMoney(expense.amount, 2))),
    el('p', 'sub', [expense.date.toLocaleDateString(Language.local(), { day: 'numeric', month: 'long', year: 'numeric' }), ...(payment ? [] : [expenseTypeName(expense.type)]), expense.person, ...(expense.individual ? [t('Individual')] : [])].join(' · ')),
    el('p', 'sub deleteNotice', t(payment ? 'It is also removed from the sheet, and the balance changes.' : 'It will also be removed from the sheet.')), notice, el('div', 'buttons', cancel, deleteButton)));
  cancel.focus();
}

// Shows what was done, with the option to undo.
function notifyExpense(message, onUndo, field = 'expenseNotice') {
  const text = el('span', 'sub', message);
  text.setAttribute('role', 'status');
  const undo = button(t('Undo'), 'action', async () => {
    undo.disabled = true;
    try {
      await onUndo();
      state[field] = null;
      await loadSpending();
    } catch (e) {
      text.textContent = e.messageParts ? e.message : t('The connection failed. Tap Refresh to see the current state.');
      undo.disabled = false;
    }
  });
  state[field] = el('div', 'saved', text, ...(onUndo ? [undo] : []));
  renderSpending();
  renderExtras();
}

// Opens the month and category of the saved expense.
async function showExpense(entry, date, before) {
  state.month = monthOf(date);
  state.openTypes = new Set([currentType(entry.Type) || 'Other']);
  if (state.screen === 'spending') goToSection('month');
  state.expenseNotice = null;
  await loadSpending();
  if (!state.spending) return;
  const saved = state.spending.spending.findLast((g) => (!before || g.row === before.row) && columnsFor('Expenses').every((c) => g.raw[c] === entry[c]));
  notifyExpense(t(before ? 'Expense updated: {0}.' : 'Expense added: {0}.', entry.Item), saved && (async () => {
    if (!before) return deleteExpense(tokenOrError(), saved.row, saved.raw);
    await updateExpense(tokenOrError(), saved.row, saved.raw, before.raw);
    state.month = monthOf(before.date);
    state.openTypes = new Set([before.type]);
  }));
}

// Records what one person sent the other. Comes filled in with who owes and the amount that settles it; a smaller amount pays only part.
// With `payment`, updates a payment already recorded.
function openPayment(balance, payment) {
  const { spending, shares } = state.spending;
  const payments = state.spending.payments.filter((p) => p !== payment);
  const names = [...new Set([...shares.map((p) => p.name), ...(payment ? [payment.person] : [])])];
  const field = (label, control, wide) => el('label', 'field sub' + (wide ? ' wide' : ''), el('span', '', t(label)), control);
  const amount = el('input');
  amount.inputMode = 'decimal';
  amount.autocomplete = 'off';
  amount.placeholder = fmt(25.9, 2);
  if (payment || balance.amount >= 0.005) amount.value = fmt((payment || balance).amount, 2);
  const date = el('input');
  date.type = 'date';
  date.value = toDateInput(payment?.date || new Date());
  const person = el('select', '', ...names.map((n) => new Option(n, n)));
  person.value = payment ? payment.person : balance.debtor;
  const item = el('input');
  item.autocomplete = 'off';
  item.value = payment ? payment.item : 'Payment';
  const notice = el('p', 'sub');
  notice.setAttribute('role', 'status');
  const save = el('button', 'signIn', t(payment ? 'Save' : 'Record payment'));
  // Whatever was not touched stays exactly as it is in the sheet.
  const readForm = () => {
    const n = parseMoney(amount.value);
    const entry = { Person: person.value, Item: item.value.trim(), Value: n, Date: date.value ? toDateNumber(date.value) : '' };
    if (payment) {
      if (n === Number(payment.amount.toFixed(2))) entry.Value = payment.raw.Value;
      if (date.value === toDateInput(payment.date)) entry.Date = payment.raw.Date;
      if (person.value === payment.person) entry.Person = payment.raw.Person;
      if (entry.Item === payment.item) entry.Item = payment.raw.Item;
    }
    return entry;
  };
  const check = () => {
    const entry = readForm();
    const missing = entry.Value === null ? t('Enter the amount, for example {0}', fmt(25.9, 2))
      : !date.value ? t('Choose the date.')
        : !entry.Item ? t('Enter the description.') : '';
    const same = payment && PAYMENT_COLUMNS.every((c) => entry[c] === payment.raw[c]);
    save.disabled = Boolean(missing || same);
    if (missing || same) { notice.textContent = missing; return; }
    const howMuch = parseMoney(amount.value);
    const after = settlement(spending, [...payments, { person: person.value, amount: howMuch }], shares, tripItems());
    const duplicate = payments.some((p) => p.person === person.value && p.amount === howMuch && toDateInput(p.date) === date.value);
    notice.textContent = (duplicate ? t('Note: there is already an identical payment on this date.') + ' ' : '')
      + (!after ? '' : after.amount < 0.005 ? t(payment ? 'With this change, you are all settled up.' : 'After this payment, you are all settled up.')
        : t(payment ? 'With this change: {0} owes {2} {1}.' : 'After this payment: {0} owes {2} {1}.', after.debtor, cadMoney(after.amount, 2), after.creditor));
  };
  amount.oninput = date.oninput = item.oninput = person.onchange = check;

  const dialog = $('dialog');
  const close = button('×', 'close', () => dialog.close());
  close.setAttribute('aria-label', t('Close'));
  const form = el('form', 'entry', el('div', 'top', el('h2', '', t(payment ? 'Edit payment' : 'Record payment')), close),
    el('div', 'grid', field('Amount, in CAD', amount), field('Date', date), field('Who paid', person), field('Description', item)), notice, save,
    ...(payment ? [button(t('Delete payment'), 'deleteButton', () => confirmDelete(payment, form, 'Paid'))] : []));
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (save.disabled) return;
    const entry = readForm();
    const month = date.value.slice(0, 7);
    const controls = [...form.elements];
    controls.forEach((x) => { x.disabled = true; });
    notice.textContent = t('Saving to the sheet…');
    try {
      await (payment ? updateExpense(tokenOrError(), payment.row, payment.raw, entry, 'Paid') : insertExpense(tokenOrError(), entry, 'Paid'));
    } catch (error) {
      controls.forEach((x) => { x.disabled = false; });
      notice.textContent = error.messageParts ? error.message : t('The connection failed. Refresh and check whether the balance changed before trying again.');
      return;
    }
    dialog.close();
    state.settlementNotice = state.paymentNotice = null;
    if (payment) {
      state.month = month;
      state.openPayers.add(person.value);
    }
    await loadSpending();
    if (!state.spending) return;
    if (payment) {
      return notifyExpense(t('Payment updated: {0}, from {1}.', cadMoney(parseMoney(amount.value), 2), person.value), async () => {
        await updateExpense(tokenOrError(), payment.row, entry, payment.raw, 'Paid');
        state.month = payment.month;
      }, 'paymentNotice');
    }
    const saved = state.spending.payments.findLast((p) => PAYMENT_COLUMNS.every((c) => p.raw[c] === entry[c]));
    notifyExpense(t('Payment recorded: {0}, from {1}.', cadMoney(entry.Value, 2), entry.Person),
      saved && (() => deleteExpense(tokenOrError(), saved.row, saved.raw, 'Paid')), 'settlementNotice');
  };
  check();
  dialog.replaceChildren(form);
  dialog.showModal();
}
