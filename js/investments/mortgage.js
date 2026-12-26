// Mortgage section, on the Investments screen: reads the Mortgage Debt tab of the CONFIG.spending spreadsheet, in CAD, and edits the debt.
const MORTGAGE_COLUMNS = ['Item', 'Purchase Value', 'Down Payment', 'Mortgage', 'Extra Paid', 'Total Paid', 'Debt'];

async function readMortgage(token) {
  const p = new URLSearchParams({ valueRenderOption: 'UNFORMATTED_VALUE', ranges: "'Mortgage Debt'" });
  const [range] = (await requestSheet(token, '/values:batchGet?' + p, {}, CONFIG.spending)).valueRanges;
  const warnings = [];
  const l = readTab(range.values || [], 'Mortgage Debt', MORTGAGE_COLUMNS, warnings).find((x) => x.Item);
  if (warnings.length) throw errorT(...warnings[0]);
  if (!l) throw errorT('The {0} tab is empty.', 'Mortgage Debt');
  const n = (column) => cellNumber(l[column]);
  return { price: n('Purchase Value'), downPayment: n('Down Payment'), original: n('Mortgage'), paidDown: n('Extra Paid'), totalPaid: n('Total Paid'), debt: n('Debt'),
    source: { tab: l._tab, row: l._row, column: l._columns.Debt, verify: [[l._columns.Item, l.Item]] } };
}

// If it fails, only this section says so: the rest of the dashboard does not depend on it.
async function fetchMortgage(token) {
  try {
    state.mortgage = await readMortgage(token);
    state.mortgageError = null;
  } catch (e) {
    state.mortgageError = e.messageParts || [e.message];
  }
  renderMortgage();
  if (state.spending) return;
  // Extra payments are stored with the spending. Without them, the section just leaves that part out.
  // The trips come along: the Spending screen will use what is read here, and its settlement needs them.
  const [spending] = await Promise.all([readSpending(token), state.trips || fetchTrips(token)]).catch(() => [null]);
  state.spending ||= spending;
  renderExtras();
}

// The extra payment is an entry in the Expenses tab: it counts in the settlement, but not in spending.
function renderExtras() {
  const box = $('mortgageExtras');
  box.hidden = !state.spending || !state.data; // the values depend on the exchange rates, read with the investments
  if (box.hidden) return;
  const extras = state.spending.spending.filter(isExtra).sort((a, b) => b.date - a.date || b.row - a.row);
  const [latest] = extras;
  const record = button(t('Add extra payment'), 'action', () => {
    state.expenseNotice = null;
    openExpense(null, { type: 'Housing', item: latest?.item || 'Mortgage Extra', amount: latest?.amount, person: latest?.person, date: nextExtra(latest) });
  });
  // On the Spending screen, the notice with Undo appears there.
  const notice = state.expenseNotice && state.screen === 'investments' ? [state.expenseNotice] : [];
  if (!latest) return box.replaceChildren(el('div', 'name', t('Extra payments')), el('p', 'sub', t('No extra payments in the sheet.')), ...notice, record);
  const toggleList = button(t(state.extrasOpen ? 'Hide list' : 'See by month'), 'action', () => {
    state.extrasOpen = !state.extrasOpen;
    renderExtras();
    box.querySelector('[aria-expanded]').focus({ preventScroll: true });
  });
  toggleList.setAttribute('aria-expanded', Boolean(state.extrasOpen));
  const scroll = box.querySelector('.items')?.scrollTop || 0;
  const day = (g) => g.date.toLocaleDateString(Language.local(), { day: 'numeric', month: 'short', year: 'numeric' });
  box.replaceChildren(row(t('Extra payments'), amount(sumAmounts(extras)), 'name'),
    el('p', 'sub', t(extras.length === 1 ? '{0} payment, on {1}' : '{0} payments, the latest on {1}', extras.length, day(latest))),
    ...notice, el('div', 'row', record, toggleList),
    ...(state.extrasOpen ? [el('div', 'items', ...extras.map((g) => tappable(g, row(day(g), amount(g.amount)), el('div', 'sub', g.person))))] : []));
  // Five rows in view; the others scroll inside the list.
  const list = box.querySelector('.items');
  if (!list || extras.length <= 5) return;
  const height = list.children[5].offsetTop - list.children[0].offsetTop;
  if (height > 0) list.style.maxHeight = height + 'px';
  list.scrollTop = scroll;
}

// One month after the latest, on the same day; today, if there is none yet or if more than a month has passed.
function nextExtra(latest) {
  const today = new Date();
  if (!latest) return today;
  const { date } = latest;
  const end = new Date(date.getFullYear(), date.getMonth() + 2, 0).getDate();
  const next = new Date(date.getFullYear(), date.getMonth() + 1, Math.min(date.getDate(), end));
  return monthOf(next) < monthOf(today) ? today : next;
}

async function saveDebt(to) {
  const { debt: from, source } = state.mortgage;
  const token = tokenOrError();
  await saveQuantity(token, source, from, to, CONFIG.spending);
  state.editingDebt = false;
  state.savedDebt = { from, to };
  await fetchMortgage(token);
  load(); // the debt is part of the net worth, through the House tab
}

function debtForm(current) {
  const field = el('input');
  field.inputMode = 'decimal';
  field.autocomplete = 'off';
  field.value = fmt(current, 2);
  field.setAttribute('aria-label', t('New debt, in CAD'));
  const preview = el('p', 'sub');
  preview.setAttribute('role', 'status');
  const save = el('button', 'save', t('Save'));
  const cancel = button(t('Cancel'), '', () => { state.editingDebt = false; renderMortgage(); });
  const check = () => {
    const n = parseDebt(field.value);
    save.disabled = n === null || n === current;
    preview.textContent = n === null ? t('Enter just the number, for example {0}', fmt(183.85, 2))
      : n === current ? t('Current debt: {0}', money(n, 'CAD', 2))
        : t(n < current ? 'From {0} to {1}: {2} less' : 'From {0} to {1}: {2} more', money(current, 'CAD', 2), money(n, 'CAD', 2), money(Math.abs(n - current), 'CAD', 2));
  };
  field.oninput = check;
  check();
  const form = el('form', 'editDebt', el('div', 'sub', t('New debt, in CAD')), el('div', 'fields', field, save, cancel), preview);
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (save.disabled) return;
    const n = parseDebt(field.value);
    field.disabled = save.disabled = cancel.disabled = true;
    preview.textContent = t('Saving to the sheet…');
    try {
      await saveDebt(n);
    } catch (error) {
      field.disabled = save.disabled = cancel.disabled = false;
      preview.textContent = error.messageParts ? error.message : t('The connection failed. Tap Refresh to see the current state.');
    }
  };
  return form;
}

// Like parseMoney, but accepts zero: the debt is paid off.
const parseDebt = (text) => (/^[$\s]*0+([.,]0{1,2})?\s*$/.test(text) ? 0 : parseMoney(text));

// Below the debt: the button, the form or the result of the last save.
function debtControls(h) {
  if (h.debt === null || state.concealed) return [];
  if (state.editingDebt) return [debtForm(h.debt)];
  const open = button(t('Edit debt'), 'action', () => {
    state.editingDebt = true;
    state.savedDebt = null;
    renderMortgage();
    const field = document.querySelector('.editDebt input');
    field.focus();
    field.select();
  });
  const g = state.savedDebt;
  if (!g) return [open];
  const notice = el('span', 'sub', t('Saved: {0} → {1}', money(g.from, 'CAD', 2), money(g.to, 'CAD', 2)));
  notice.setAttribute('role', 'status');
  const undo = button(t('Undo'), 'action', async () => {
    undo.disabled = true;
    try {
      await saveDebt(g.from);
    } catch (error) {
      notice.textContent = error.messageParts ? error.message : t('The connection failed. Tap Refresh to see the current state.');
      undo.disabled = false;
    }
  });
  return [el('div', 'savedDebt', notice, undo), open];
}

function renderMortgage() {
  const { mortgage: h, mortgageError: error } = state;
  $('mortgage').hidden = !h && !error;
  renderExtras();
  if (!h || error) return $('mortgageData').replaceChildren(...(error ? [el('p', 'sub', t('Could not read the mortgage') + '. ' + t(...error))] : []));
  const i = el('i', 'color c1');
  const fraction = h.price > 0 && h.totalPaid !== null ? h.totalPaid / h.price : null;
  i.style.width = Math.max(0, Math.min(1, fraction || 0)) * 100 + '%';
  $('mortgageData').replaceChildren(
    el('div', 'sub', t('Left to pay')),
    el('div', 'debt', amount(h.debt)),
    ...(fraction === null ? [] : [el('div', 'track', i), el('p', 'sub', t('{0} of the purchase price is paid', pct(fraction)))]),
    el('div', 'mortgageRows', row(t('Purchase price'), amount(h.price)), row(t('Down payment'), amount(h.downPayment)), row(t('Original mortgage'), amount(h.original)),
      row(t('Mortgage paid down'), amount(h.paidDown)), row(t('Total paid, with down payment'), amount(h.totalPaid), 'name')),
    ...debtControls(h));
}
