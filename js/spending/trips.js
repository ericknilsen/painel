// Trips screen: reads and edits the CONFIG.trips spreadsheet, one row per trip and one column per type of spending, always in CAD.
// Trips stay out of the Spending screen. Each person's share reaches their average and goal through the Trips tab of the spending
// spreadsheet, which repeats the split below: a new type or another split has to change there too.
// Name in English, in Portuguese, color, and whether it is split in half; the others follow the household split.
const TRIP_TYPES = {
  Flights: ['Flights', 'Passagens', 1, true], Lodging: ['Lodging', 'Hospedagem', 2, true], Car: ['Car', 'Carro', 3, false],
  Food: ['Food', 'Alimentação', 4, false], Activities: ['Activities', 'Passeios', 6, false], Other: ['Other', 'Outros', 5, false],
};
const TRIP_ICONS = {
  Flights: ['M10.5 13.5L3 11l1.5-1.5 7 .5L16 5.5c1-1 2.6-1.4 3.3-.8.6.7.2 2.3-.8 3.3L14 12.5l.5 7L13 21z', 'M8 15l-3 3'],
  Lodging: ['M3 5v14', 'M3 16h18v3', 'M21 16v-3a3 3 0 0 0-3-3h-7v6', 'M7 12v.01'],
  Car: EXPENSE_ICONS.Car,
  Food: ['M7 3v18', 'M4 3v5a3 3 0 0 0 6 0V3', 'M17 21v-7h-2.5V7c0-2.5 1-4 2.5-4z'],
  Activities: ['M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z', 'M15.5 8.5l-2 5-5 2 2-5z'],
  Other: EXPENSE_ICONS.Other,
};
const TRIP_COLUMNS = ['Trip', 'Date', ...Object.keys(TRIP_TYPES)];
const tripTypeName = (type) => TRIP_TYPES[type][Language.current === 'pt' ? 1 : 0];
const tripIcon = (type) => strokes(TRIP_ICONS[type], 'expenseIcon c' + TRIP_TYPES[type][2]);
const tripMonth = (trip, options = { month: 'long', year: 'numeric' }) => monthName(trip.month, options);

async function readTrips(token) {
  const range = (...tabs) => '/values:batchGet?' + new URLSearchParams([['valueRenderOption', 'UNFORMATTED_VALUE'], ...tabs.map((a) => ['ranges', a])]);
  const [trips, household] = await Promise.all([requestSheet(token, range("'Trips'"), {}, CONFIG.trips),
    requestSheet(token, range("'Aggregate'", "'Trips'"), {}, CONFIG.spending)]);
  return buildTrips(trips.valueRanges[0].values || [], ...household.valueRanges.map((r) => r.values || []));
}

function buildTrips(values, aggregate, averages) {
  const warnings = [];
  const shares = readTab(aggregate, 'Aggregate', ['Person', 'Proportion'], warnings).map((l) => ({ name: cellText(l.Person), share: cellNumber(l.Proportion) }))
    .filter((l) => l.name && l.share !== null);
  let skipped = 0;
  const trips = readTab(values, 'Trips', TRIP_COLUMNS, warnings).filter((l) => TRIP_COLUMNS.some((c) => cellText(l[c]))).flatMap((l) => {
    const date = dateFromSheet(l.Date);
    if (!date || !cellText(l.Trip)) { skipped++; return []; }
    const amounts = Object.fromEntries(Object.keys(TRIP_TYPES).map((c) => [c, cellNumber(l[c]) || 0]));
    return [{ name: cellText(l.Trip), date, month: monthOf(date), amounts, total: Object.values(amounts).reduce((s, v) => s + v, 0),
      row: l._row, raw: Object.fromEntries(TRIP_COLUMNS.map((c) => [c, l[c]])) }];
  }).sort((a, b) => a.date - b.date || a.row - b.row);
  if (skipped) warnings.push(['Trips with no name or date, left out: {0}', skipped]);
  // The spreadsheet needs permission to read the trips; until then the cell holds an error.
  if (shares.length && averages.slice(1, shares.length + 1).some((l) => cellNumber(l[1]) === null)) {
    warnings.push(['Trips are not in the average or the goal yet: the Trips tab of the spending sheet still needs access.']);
  }
  return { trips, shares, warnings };
}

// What one person pays of each type; without a person, the whole amount.
const tripAmount = (trip, type, person, shares) => trip.amounts[type] * (!person ? 1 : TRIP_TYPES[type][3] ? 1 / shares.length : person.share);
const tripTotal = (trip, person, shares) => Object.keys(TRIP_TYPES).reduce((s, type) => s + tripAmount(trip, type, person, shares), 0);

async function loadTrips(token = Login.token()) {
  if (!token) return load(); // no valid access: signs in again
  state.tripsError = null;
  const first = !state.trips;
  if (first) renderTrips();
  try {
    state.trips = await readTrips(token);
  } catch (e) {
    if (e.status === 401) { Login.forget(); return askSignIn('Your access has expired. Sign in again.'); }
    state.trips = null;
    state.tripsError = e.messageParts || [e.message];
  }
  renderTrips();
  if (first) animateCharts('#trips');
}

function renderTrips() {
  const box = $('trips');
  const { trips: data, tripsError: error } = state;
  if (error) return box.replaceChildren(el('p', 'notice', t('Could not read the sheet') + '. ' + t(...error)));
  if (!data) return box.replaceChildren(el('p', 'sub', t('Loading the sheet')));
  const navAdd = document.querySelector('.navAdd');
  if (navAdd && state.screen === 'trips') navAdd.disabled = false;
  const top = [...data.warnings.map((a) => el('p', 'notice', t(...a))), ...(state.tripNotice ? [state.tripNotice] : [])];
  if (!data.trips.length) return box.replaceChildren(...top, el('p', 'sub', t('No trips yet.')), button(t('Add trip'), 'action', () => openTrip()));
  const today = monthOf(new Date());
  // Opens on the next trip, or on the last one if there is none ahead.
  const trip = data.trips.find((v) => v.row === state.trip) || data.trips.find((v) => v.month >= today) || data.trips[data.trips.length - 1];
  state.trip = trip.row;
  box.replaceChildren(...top, ...(state.section.trips === 'compare' ? compareTrips(data) : tripDetails(data, trip)));
}

// Bar split by type; `scale` is the value that fills the whole width.
function tripBar(trip, scale, person, shares) {
  const track = el('div', 'track');
  Object.keys(TRIP_TYPES).forEach((type) => {
    const v = tripAmount(trip, type, person, shares);
    if (v <= 0) return;
    const i = el('i', 'color c' + TRIP_TYPES[type][2]);
    i.style.width = share(v, scale) * 100 + '%';
    i.dataset.tip = tripTypeName(type) + '\n' + cadMoney(v);
    track.append(i);
  });
  return track;
}

function tripDetails({ trips, shares }, trip) {
  const k = trips.indexOf(trip);
  const arrow = (sign, label, to) => {
    const b = button(sign, 'arrow', () => { state.trip = to.row; state.tripNotice = null; renderTrips(); animateCharts('#trips'); });
    b.setAttribute('aria-label', t(label));
    b.disabled = !to;
    return b;
  };
  const day = trip.date.toLocaleDateString(Language.local(), { day: 'numeric', month: 'long', year: 'numeric' });
  const heading = el('div', 'month', arrow('‹', 'Previous trip', trips[k - 1]), el('div', 'tripName', el('div', 'name', trip.name), el('div', 'sub', day)), arrow('›', 'Next trip', trips[k + 1]));
  // A trip counts in the average for the 12 months after the one it happens in.
  const [since, until] = [1, 12].map((n) => monthName(monthOf(new Date(trip.date.getFullYear(), trip.date.getMonth() + n, 1)), { month: 'short', year: 'numeric' }));
  const summary = el('div', 'box block tripSummary', el('div', 'total', cadMoney(trip.total)), tripBar(trip, trip.total),
    ...shares.map((p) => row(p.name, cadMoney(tripTotal(trip, p, shares), 2), 'name')),
    el('p', 'sub', t('Counts in the average and the goal from {0} to {1}.', since, until)),
    button(t('Edit trip'), 'action soft', () => openTrip(trip)));
  const list = el('div', 'box', ...Object.keys(TRIP_TYPES).map((type) => {
    const v = trip.amounts[type];
    const i = el('i', 'color c' + TRIP_TYPES[type][2]);
    i.style.width = Math.max(0, Math.min(1, share(v, trip.total))) * 100 + '%';
    const b = button('', 'header tappable', () => openTripAmount(trip, type));
    b.append(row(el('span', 'withIcon', tripIcon(type), el('span', '', tripTypeName(type))), cadMoney(v, 2), 'name'),
      ...(v > 0 ? [el('div', 'track', i)] : []),
      el('div', 'row sub', el('span', '', t('Split {0}', TRIP_TYPES[type][3] ? '50/50' : splitRatio(shares))), el('span', 'plain', v > 0 ? pct(share(v, trip.total)) : '')));
    return el('div', 'group', b);
  }));
  return [el('div', 'twoColumns', el('div', '', el('div', 'monthBar', heading), summary), el('div', '', el('h2', '', t('Categories')), list))];
}

// One bar per trip, newest first, on the same scale. Tapping the name opens the trip.
function compareTrips({ trips, shares }) {
  const person = shares.find((p) => p.name === state.tripPerson);
  const people = el('div', 'options periods', ...[['', t('Total')], ...shares.map((p) => [p.name, p.name])].map(([k, label]) => {
    const b = button(label, '', () => {
      state.tripPerson = k;
      renderTrips();
      animateCharts('#trips');
      document.querySelector('#trips [data-person="' + CSS.escape(k) + '"]')?.focus({ preventScroll: true });
    });
    b.dataset.person = k;
    b.setAttribute('aria-pressed', (person?.name || '') === k);
    return b;
  }));
  const totals = new Map(trips.map((v) => [v, tripTotal(v, person, shares)]));
  const largest = Math.max(...totals.values());
  const used = Object.keys(TRIP_TYPES).filter((type) => trips.some((v) => v.amounts[type] > 0));
  const bars = [...trips].reverse().map((trip) => {
    const b = button('', 'tappable', () => { state.trip = trip.row; goToSection('trip'); });
    b.append(row(trip.name, cadMoney(totals.get(trip)), 'name'), el('div', 'sub', tripMonth(trip)));
    return el('div', 'tripBar', b, tripBar(trip, largest, person, shares));
  });
  const average = [...totals.values()].reduce((s, v) => s + v, 0) / trips.length;
  return [el('div', 'narrow', el('h2', '', t('Cost of each trip')), ...(shares.length > 1 ? [people] : []),
    el('div', 'box block', ...bars, el('div', 'tripLegend sub', ...used.map((type) => el('span', '', el('i', 'dot c' + TRIP_TYPES[type][2]), tripTypeName(type)))),
      ...(trips.length > 1 ? [row(t('Average per trip'), cadMoney(average), 'average')] : [])))];
}

// Reads the tab again before saving. With `trip`, it only goes on if the `same` columns of its row are still as they were on screen.
async function prepareTrips(token, trip, same = TRIP_COLUMNS) {
  const p = new URLSearchParams({ valueRenderOption: 'UNFORMATTED_VALUE', ranges: "'Trips'" });
  const [tabs, r] = await Promise.all([requestSheet(token, '?fields=sheets.properties(title,sheetId)', {}, CONFIG.trips),
    requestSheet(token, '/values:batchGet?' + p, {}, CONFIG.trips)]);
  const warnings = [];
  const rows = readTab([...(r.valueRanges[0].values || []), []], 'Trips', TRIP_COLUMNS, warnings);
  if (warnings.length) throw errorT('The columns of the {0} tab changed. Nothing was saved.', 'Trips');
  const current = trip && rows.find((l) => l._row === trip.row);
  if (trip && (!current || same.some((c) => current[c] !== trip.raw[c]))) {
    throw errorT('The sheet has changed since it was last read. Nothing was saved: tap Refresh and try again.');
  }
  return { current, sheetId: tabs.sheets.find((s) => s.properties.title === 'Trips').properties.sheetId, column: (c) => rows[0]._columns[c].charCodeAt(0) - 65 };
}
const sendTrips = (token, requests) => requestSheet(token, ':batchUpdate', { method: 'POST', body: JSON.stringify({ requests }) }, CONFIG.trips);
const tripCell = (c, v) => ({ ...expenseCell(v), ...(c === 'Date' ? DATE_FORMAT : {}) });

async function insertTrip(token, entry) {
  const { sheetId, column } = await prepareTrips(token);
  const values = Array.from({ length: Math.max(...TRIP_COLUMNS.map(column)) + 1 }, () => ({}));
  TRIP_COLUMNS.forEach((c) => { values[column(c)] = tripCell(c, entry[c]); });
  await sendTrips(token, [{ appendCells: { sheetId, rows: [{ values }], fields: 'userEnteredValue,userEnteredFormat.numberFormat' } }]);
}

const tripUpdates = (sheetId, column, trip, changes) => Object.entries(changes).map(([c, v]) => ({ updateCells: {
  range: { sheetId, startRowIndex: trip.row - 1, endRowIndex: trip.row, startColumnIndex: column(c), endColumnIndex: column(c) + 1 },
  rows: [{ values: [tripCell(c, v)] }], fields: 'userEnteredValue' + (c === 'Date' ? ',userEnteredFormat.numberFormat' : '') } }));

// Only writes to the columns that changed.
async function updateTrip(token, trip, changes) {
  const { sheetId, column } = await prepareTrips(token, trip);
  await sendTrips(token, tripUpdates(sheetId, column, trip, changes));
}

// Adds to what is in the sheet now, so two people can add spending to the same trip.
async function addToTrip(token, trip, type, extra) {
  const { sheetId, column, current } = await prepareTrips(token, trip, ['Trip', 'Date']);
  const before = cellNumber(current[type]);
  if (before === null && cellText(current[type])) throw errorT('The sheet has changed since it was last read. Nothing was saved: tap Refresh and try again.');
  await sendTrips(token, tripUpdates(sheetId, column, trip, { [type]: Number(((before || 0) + extra).toFixed(2)) }));
}

async function deleteTrip(token, trip) {
  const { sheetId } = await prepareTrips(token, trip);
  await sendTrips(token, [{ deleteDimension: { range: { sheetId, dimension: 'ROWS', startIndex: trip.row - 1, endIndex: trip.row } } }]);
}

// Shows what was done, with the option to undo.
function notifyTrip(message, onUndo) {
  const text = el('span', 'sub', message);
  text.setAttribute('role', 'status');
  const undo = button(t('Undo'), 'action', async () => {
    undo.disabled = true;
    try {
      await onUndo();
      state.tripNotice = null;
      await loadTrips();
    } catch (e) {
      text.textContent = e.messageParts ? e.message : t('The connection failed. Tap Refresh to see the current state.');
      undo.disabled = false;
    }
  });
  state.tripNotice = el('div', 'saved', text, undo);
  renderTrips();
}

// Dialog shared by the forms below: `onSave` writes to the sheet and `after` shows the result.
function tripDialog(title, content, onSave, after) {
  const dialog = $('dialog');
  const close = button('×', 'close', () => dialog.close());
  close.setAttribute('aria-label', t('Close'));
  const notice = el('p', 'sub');
  notice.setAttribute('role', 'status');
  const form = el('form', 'entry', el('div', 'top', el('h2', '', title), close), ...content(notice));
  const run = async (action) => {
    const controls = [...form.elements].filter((x) => !x.disabled);
    controls.forEach((x) => { x.disabled = true; });
    notice.textContent = t('Saving to the sheet…');
    try {
      await action(tokenOrError());
    } catch (error) {
      controls.forEach((x) => { x.disabled = false; });
      notice.textContent = error.messageParts ? error.message : t('The connection failed. Tap Refresh to see the current state.');
      return;
    }
    dialog.close();
    state.tripNotice = null;
    await loadTrips();
    if (state.trips) after();
  };
  form.onsubmit = (e) => { e.preventDefault(); run(onSave); };
  dialog.replaceChildren(form);
  dialog.showModal();
  return { form, run };
}

const moneyInput = (v) => {
  const input = el('input');
  input.inputMode = 'decimal';
  input.autocomplete = 'off';
  input.placeholder = fmt(0, 2);
  if (v) input.value = fmt(v, 2);
  return input;
};
// Empty or zero clears the cell; null if it is not an amount.
const moneyOrEmpty = (text) => (/^[$\s]*0*([.,]0*)?$/.test(text) ? '' : parseMoney(text));
const tripField = (label, control, wide) => el('label', 'field sub' + (wide ? ' wide' : ''), el('span', '', label), control);

// One type of one trip: adds a new expense to it, or corrects the total.
function openTripAmount(trip, type) {
  const before = trip.amounts[type];
  const input = moneyInput(0);
  let added = 0;
  const add = el('button', 'signIn', t(before ? 'Add to the total' : 'Save'));
  const replace = button(t('Use as the new total'), 'check replace', () => dialog.run((token) => updateTrip(token, trip, { [type]: moneyOrEmpty(input.value) })));
  const preview = el('p', 'sub');
  const check = () => {
    const v = moneyOrEmpty(input.value);
    add.disabled = !v;
    replace.disabled = v === null || !input.value.trim() || v === before;
    preview.textContent = v ? before ? t('Adding makes {0}.', cadMoney(before + v, 2)) : '' : v === null ? t('Enter the amount, for example {0}', fmt(25.9, 2)) : '';
  };
  input.oninput = check;
  const dialog = tripDialog(tripTypeName(type) + ' · ' + trip.name, (notice) => [
    ...(before ? [el('div', 'name', row(t('Current total'), cadMoney(before, 2)))] : []),
    el('div', 'grid', tripField(t('Amount, in CAD'), input, true)), preview, notice, add, ...(before ? [replace] : [])],
  (token) => { added = moneyOrEmpty(input.value); return addToTrip(token, trip, type, added); },
  () => {
    const saved = state.trips.trips.find((v) => v.row === trip.row);
    if (saved) notifyTrip(t('{0} is now {1}.', tripTypeName(type), cadMoney(saved.amounts[type], 2)), () => updateTrip(tokenOrError(), saved,
      { [type]: added ? Number((saved.amounts[type] - added).toFixed(2)) || '' : trip.raw[type] })); // undoing a sum keeps what someone else added meanwhile
  });
  check();
  input.focus();
}

// Without `trip`, adds a new one.
function openTrip(trip) {
  const name = el('input');
  name.autocomplete = 'off';
  name.placeholder = t('Where to?');
  const date = el('input');
  date.type = 'date';
  date.value = toDateInput(trip?.date || new Date());
  if (trip) name.value = trip.name;
  const amounts = Object.keys(TRIP_TYPES).map((type) => [type, moneyInput(trip?.amounts[type])]);
  // Whatever was not touched stays exactly as it is in the sheet.
  const readForm = () => {
    const entry = { Trip: name.value.trim(), Date: date.value ? toDateNumber(date.value) : '', ...Object.fromEntries(amounts.map(([type, input]) => [type, moneyOrEmpty(input.value)])) };
    if (trip) {
      if (date.value === toDateInput(trip.date)) entry.Date = trip.raw.Date;
      amounts.forEach(([type]) => { if ((entry[type] || 0) === Number(trip.amounts[type].toFixed(2)) && entry[type] !== null) entry[type] = trip.raw[type]; });
    }
    return entry;
  };
  const changes = (entry) => Object.fromEntries(TRIP_COLUMNS.filter((c) => entry[c] !== trip.raw[c]).map((c) => [c, entry[c]]));
  const save = el('button', 'signIn', t(trip ? 'Save' : 'Add trip'));
  const hint = el('p', 'sub');
  const check = () => {
    const entry = readForm();
    const missing = !entry.Trip ? t('Enter the name of the trip.') : !date.value ? t('Choose the date.')
      : amounts.some(([type]) => entry[type] === null) ? t('Enter the amount, for example {0}', fmt(25.9, 2)) : '';
    hint.textContent = missing;
    save.disabled = Boolean(missing || (trip && !Object.keys(changes(entry)).length));
  };
  name.oninput = date.oninput = check;
  amounts.forEach(([, input]) => { input.oninput = check; });
  let entry;
  const { form } = tripDialog(t(trip ? 'Edit trip' : 'Add trip'), (notice) => [
    el('div', 'grid', tripField(t('Trip'), name, true), tripField(t('Start date'), date, true), ...amounts.map(([type, input]) => tripField(tripTypeName(type) + ', CAD', input))),
    hint, notice, save, ...(trip ? [button(t('Delete trip'), 'deleteButton', () => confirmDeleteTrip(trip, form))] : [])],
  (token) => {
    entry = readForm();
    return trip ? updateTrip(token, trip, changes(entry)) : insertTrip(token, entry);
  },
  () => {
    const saved = state.trips.trips.findLast((v) => (!trip || v.row === trip.row) && TRIP_COLUMNS.every((c) => v.raw[c] === entry[c]));
    if (!saved) return;
    state.trip = saved.row;
    if (state.section.trips !== 'trip') goToSection('trip');
    notifyTrip(t(trip ? 'Trip updated: {0}.' : 'Trip added: {0}.', saved.name), () => (trip
      ? updateTrip(tokenOrError(), saved, Object.fromEntries(TRIP_COLUMNS.filter((c) => trip.raw[c] !== saved.raw[c]).map((c) => [c, trip.raw[c]])))
      : deleteTrip(tokenOrError(), saved)));
  });
  check();
  if (!trip) name.focus();
}

// Replaces the form with a question. Only the red button deletes; Cancel goes back to the form.
function confirmDeleteTrip(trip, form) {
  const dialog = $('dialog');
  const cancel = button(t('Cancel'), 'check', () => dialog.replaceChildren(form));
  const notice = el('p', 'sub');
  notice.setAttribute('role', 'status');
  const remove = button(t('Delete'), 'destructive', async () => {
    remove.disabled = cancel.disabled = true;
    notice.textContent = t('Deleting from the sheet…');
    try {
      await deleteTrip(tokenOrError(), trip);
    } catch (error) {
      remove.disabled = cancel.disabled = false;
      notice.textContent = error.messageParts ? error.message : t('The connection failed. Tap Refresh to see the current state.');
      return;
    }
    dialog.close();
    state.trip = state.tripNotice = null;
    await loadTrips();
    if (state.trips) notifyTrip(t('Trip deleted: {0}.', trip.name), () => insertTrip(tokenOrError(), trip.raw));
  });
  dialog.replaceChildren(el('div', 'entry', el('h2', 'question', t('Delete this trip?')), el('div', 'name', row(trip.name, cadMoney(trip.total, 2))), el('div', 'sub', tripMonth(trip)),
    el('p', 'sub deleteNotice', t('It will also be removed from the sheet.')), notice, el('div', 'buttons', cancel, remove)));
  cancel.focus();
}
