// Formulário de gastos: inclui, altera ou apaga uma linha da aba Expenses. Os pagamentos do acerto vão para a aba Paid.
const COLUNAS_GASTO = ['Type', 'Item', 'Value', 'Person', 'Date'];
const COLUNAS_PAGO = ['Person', 'Item', 'Value', 'Date'];
const colunasDe = (aba) => (aba === 'Paid' ? COLUNAS_PAGO : COLUNAS_GASTO);
const doisDigitos = (n) => String(n).padStart(2, '0');
const paraCampoData = (d) => d.getFullYear() + '-' + doisDigitos(d.getMonth() + 1) + '-' + doisDigitos(d.getDate());
const paraNumeroData = (texto) => { const [a, m, d] = texto.split('-').map(Number); return (Date.UTC(a, m - 1, d) - Date.UTC(1899, 11, 30)) / 864e5; };

// Relê a aba antes de gravar. Com `linha`, só segue se ela ainda estiver como `de`.
async function prepararGasto(token, linha, de, aba = 'Expenses') {
  const colunas = colunasDe(aba);
  const p = new URLSearchParams({ valueRenderOption: 'UNFORMATTED_VALUE', ranges: "'" + aba + "'" });
  const [abas, r] = await Promise.all([pedirPlanilha(token, '?fields=sheets.properties(title,sheetId)', {}, CONFIG.gastos),
    pedirPlanilha(token, '/values:batchGet?' + p, {}, CONFIG.gastos)]);
  const avisos = [];
  const linhas = cartLerAba_([...(r.valueRanges[0].values || []), []], aba, colunas, avisos);
  if (avisos.length) throw erroT('As colunas da aba {0} mudaram. Nada foi gravado.', aba);
  const atual = linha && linhas.find((l) => l._linha === linha);
  if (linha && (!atual || colunas.some((c) => atual[c] !== de[c]))) {
    throw erroT('A planilha mudou desde a última leitura. Nada foi gravado: toque em Atualizar e tente de novo.');
  }
  return { sheetId: abas.sheets.find((s) => s.properties.title === aba).properties.sheetId,
    coluna: (c) => linhas[0]._colunas[c].charCodeAt(0) - 65 };
}

const celulaGasto = (v) => (v === '' ? {} : { userEnteredValue: typeof v === 'number' ? { numberValue: v } : { stringValue: v } });
const FORMATO_DATA = { userEnteredFormat: { numberFormat: { type: 'DATE', pattern: 'd/m/yyyy' } } };
const enviarGasto = (token, requests) => pedirPlanilha(token, ':batchUpdate', { method: 'POST', body: JSON.stringify({ requests }) }, CONFIG.gastos);

async function incluirGasto(token, novo, aba = 'Expenses') {
  const { sheetId, coluna } = await prepararGasto(token, null, null, aba);
  const colunas = colunasDe(aba);
  const values = Array.from({ length: Math.max(...colunas.map(coluna)) + 1 }, () => ({}));
  colunas.forEach((c) => { values[coluna(c)] = { ...celulaGasto(novo[c]), ...(c === 'Date' ? FORMATO_DATA : {}) }; });
  await enviarGasto(token, [{ appendCells: { sheetId, rows: [{ values }], fields: 'userEnteredValue,userEnteredFormat.numberFormat' } }]);
}

// Só escreve nas colunas que mudaram.
async function alterarGasto(token, linha, de, para, aba = 'Expenses') {
  const { sheetId, coluna } = await prepararGasto(token, linha, de, aba);
  await enviarGasto(token, colunasDe(aba).filter((c) => para[c] !== de[c]).map((c) => {
    const data = c === 'Date' && typeof para[c] === 'number' && typeof de[c] !== 'number';
    return { updateCells: {
      range: { sheetId, startRowIndex: linha - 1, endRowIndex: linha, startColumnIndex: coluna(c), endColumnIndex: coluna(c) + 1 },
      rows: [{ values: [{ ...celulaGasto(para[c]), ...(data ? FORMATO_DATA : {}) }] }],
      fields: 'userEnteredValue' + (data ? ',userEnteredFormat.numberFormat' : ''),
    } };
  }));
}

// Tira a linha inteira, para não ficar um buraco no meio da aba.
async function apagarGasto(token, linha, de, aba = 'Expenses') {
  const { sheetId } = await prepararGasto(token, linha, de, aba);
  await enviarGasto(token, [{ deleteDimension: { range: { sheetId, dimension: 'ROWS', startIndex: linha - 1, endIndex: linha } } }]);
}

// Dinheiro: maior que zero e no máximo duas casas. Em português, "1.500" é mil e quinhentos, e não 1,5.
function lerDinheiro(texto) {
  const milhar = Idioma.atual === 'en' ? /^\d{1,3}(,\d{3})+$/ : /^\d{1,3}(\.\d{3})+$/;
  const limpo = texto.replace(/[$\s]/g, '');
  const n = milhar.test(limpo) ? Number(limpo.replace(/[.,]/g, '')) : lerQuantidade(limpo);
  return n > 0 && Number(n.toFixed(2)) === n ? n : null;
}

// Sem `gasto`, inclui um novo, já no nome de quem está usando o painel. `modelo` é um novo já preenchido, com a descrição fixa.
function abrirGasto(gasto, modelo) {
  const inicial = gasto || modelo;
  const { gastos, partes } = estado.gastos;
  const campo = (rotulo, controle, largo) => el('label', 'campo sub' + (largo ? ' largo' : ''), el('span', '', t(rotulo)), controle);
  const escolha = (opcoes) => el('select', '', ...opcoes.map(([v, rotulo]) => new Option(rotulo, v)));
  const comAtual = (lista, atual) => [...new Set([...lista, ...(atual ? [atual] : [])])];

  const valor = el('input');
  valor.inputMode = 'decimal';
  valor.autocomplete = 'off';
  valor.placeholder = fmt(25.9, 2);
  const item = el('input');
  item.autocomplete = 'off';
  item.placeholder = t('Mercado da semana');
  item.setAttribute('list', 'itensGasto');
  const vezes = new Map();
  gastos.forEach((g) => vezes.set(g.item, (vezes.get(g.item) || 0) + 1));
  const sugestoes = el('datalist', '', ...[...vezes].filter(([nome, n]) => nome && n > 1).sort((a, b) => b[1] - a[1]).map(([nome]) => new Option('', nome)));
  sugestoes.id = 'itensGasto';
  const tipo = escolha([['', t('Escolha')], ...comAtual([...Object.keys(TIPOS_GASTO), ...gastos.map((g) => g.tipo)]).map((k) => [k, nomeGasto(k)])]);
  const pessoa = escolha(comAtual(partes.map((p) => p.nome), inicial?.pessoa).map((p) => [p, p]));
  const data = el('input');
  data.type = 'date';
  data.value = paraCampoData(inicial?.data || new Date());
  pessoa.value = (partes[CONFIG.carteiras.indexOf(carteira)] || partes[0])?.nome || '';
  if (inicial) {
    if (inicial.valor) valor.value = fmt(inicial.valor, 2);
    item.value = inicial.item;
    tipo.value = inicial.tipo;
    if (inicial.pessoa) pessoa.value = inicial.pessoa;
  }
  item.readOnly = Boolean(modelo);

  const titulo = t(gasto ? 'Alterar gasto' : modelo ? 'Registrar pagamento extra' : 'Adicionar gasto');
  const aviso = el('p', 'sub');
  aviso.setAttribute('role', 'status');
  const salvar = el('button', 'entrar', gasto ? t('Salvar') : titulo);
  // O que não foi mexido continua exatamente como está na planilha.
  const lido = () => {
    const n = lerDinheiro(valor.value);
    const novo = { Type: tipo.value, Item: item.value.trim(), Value: n, Person: pessoa.value, Date: data.value ? paraNumeroData(data.value) : '' };
    if (gasto) {
      if (n === Number(gasto.valor.toFixed(2))) novo.Value = gasto.bruto.Value;
      if (data.value === paraCampoData(gasto.data)) novo.Date = gasto.bruto.Date;
      if (tipo.value === gasto.tipo) novo.Type = gasto.bruto.Type;
    }
    return novo;
  };
  const conferir = () => {
    const novo = lido();
    const falta = novo.Value === null ? t('Digite o valor, por exemplo {0}', fmt(25.9, 2))
      : !novo.Item ? t('Digite a descrição.')
        : !tipo.value ? t('Escolha a categoria.')
          : !novo.Person ? t('Escolha a pessoa.')
            : !data.value ? t('Escolha a data.') : '';
    const igual = gasto && COLUNAS_GASTO.every((c) => novo[c] === gasto.bruto[c]);
    const repetido = !falta && !igual && gastos.some((g) => g !== gasto && g.valor === lerDinheiro(valor.value)
      && g.item.toLowerCase() === novo.Item.toLowerCase() && paraCampoData(g.data) === data.value);
    salvar.disabled = Boolean(falta || igual);
    aviso.textContent = falta || (repetido ? t('Atenção: já existe um gasto igual nesta data.') : '');
  };
  item.oninput = () => {
    const antes = gastos.findLast((g) => g.item.toLowerCase() === item.value.trim().toLowerCase());
    if (antes && !tipo.value) tipo.value = antes.tipo;
    conferir();
  };
  valor.oninput = data.oninput = tipo.onchange = pessoa.onchange = conferir;

  const janela = $('janela');
  const fechar = botao('×', 'fechar', () => janela.close());
  fechar.setAttribute('aria-label', t('Fechar'));
  const form = el('form', 'novo', el('div', 'topo', el('h2', '', titulo), fechar),
    el('div', 'grade', campo('Valor, em CAD', valor), campo('Data', data), campo('Descrição', item, true), campo('Categoria', tipo), campo('Pessoa', pessoa)),
    sugestoes, aviso, salvar, ...(gasto ? [botao(t('Apagar gasto'), 'apagar', () => confirmarApagar(gasto, form))] : []));
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (salvar.disabled) return;
    const novo = lido();
    const [ano, mes, dia] = data.value.split('-').map(Number);
    const controles = [...form.elements].filter((x) => !x.disabled);
    controles.forEach((x) => { x.disabled = true; });
    aviso.textContent = t('Gravando na planilha…');
    try {
      const token = tokenOuErro();
      await (gasto ? alterarGasto(token, gasto.linha, gasto.bruto, novo) : incluirGasto(token, novo));
    } catch (erro) {
      controles.forEach((x) => { x.disabled = false; });
      aviso.textContent = erro.partes ? erro.message : t('A conexão falhou. Atualize e veja se o gasto entrou antes de tentar de novo.');
      return;
    }
    janela.close();
    await mostrarGasto(novo, new Date(ano, mes - 1, dia), gasto);
  };
  conferir();
  janela.replaceChildren(form);
  janela.showModal();
  if (!gasto) valor.focus();
}

// Troca o formulário por uma pergunta. Só o botão vermelho apaga; Cancelar volta ao formulário.
// Serve para gastos e, com `aba` = 'Paid', para pagamentos.
function confirmarApagar(gasto, form, aba = 'Expenses') {
  const pago = aba === 'Paid';
  const janela = $('janela');
  const aviso = el('p', 'sub');
  aviso.setAttribute('role', 'status');
  const cancelar = botao(t('Cancelar'), 'conferir', () => { janela.replaceChildren(form); });
  const apagar = botao(t('Apagar'), 'perigo', async () => {
    apagar.disabled = cancelar.disabled = true;
    aviso.textContent = t('Apagando da planilha…');
    try {
      await apagarGasto(tokenOuErro(), gasto.linha, gasto.bruto, aba);
    } catch (erro) {
      apagar.disabled = cancelar.disabled = false;
      aviso.textContent = erro.partes ? erro.message : t('A conexão falhou. Toque em Atualizar para ver como ficou.');
      return;
    }
    janela.close();
    estado.mes = gasto.mes;
    if (pago) estado.avisoPagamento = null; // o Desfazer de um registro não vale mais
    await carregarGastos();
    avisarGasto(pago ? t('Pagamento apagado: {0}, de {1}.', grana(gasto.valor, 2), gasto.pessoa) : t('Gasto apagado: {0}.', gasto.item), async () => {
      // Volta no fim da aba: abrir uma linha no meio mexeria nas fórmulas da planilha.
      await incluirGasto(tokenOuErro(), gasto.bruto, aba);
      estado.mes = gasto.mes;
      if (!pago) estado.tiposAbertos = new Set([gasto.tipo]);
    }, pago ? 'avisoPago' : 'avisoGasto');
  });
  janela.replaceChildren(el('div', 'novo', el('h2', 'pergunta', t(pago ? 'Apagar este pagamento?' : 'Apagar este gasto?')),
    el('div', 'nome', linha(gasto.item || (pago ? t('Pagamento') : nomeGasto(gasto.tipo)), grana(gasto.valor, 2))),
    el('p', 'sub', [gasto.data.toLocaleDateString(Idioma.local(), { day: 'numeric', month: 'long', year: 'numeric' }), ...(pago ? [] : [nomeGasto(gasto.tipo)]), gasto.pessoa].join(' · ')),
    el('p', 'sub avisoApagar', t(pago ? 'Ele também sai da planilha, e o acerto muda.' : 'Ele também sai da planilha.')), aviso, el('div', 'botoes', cancelar, apagar)));
  cancelar.focus();
}

// Mostra o que foi feito, com a opção de desfazer.
function avisarGasto(mensagem, aoDesfazer, campo = 'avisoGasto') {
  const texto = el('span', 'sub', mensagem);
  texto.setAttribute('role', 'status');
  const desfazer = botao(t('Desfazer'), 'acao', async () => {
    desfazer.disabled = true;
    try {
      await aoDesfazer();
      estado[campo] = null;
      await carregarGastos();
    } catch (e) {
      texto.textContent = e.partes ? e.message : t('A conexão falhou. Toque em Atualizar para ver como ficou.');
      desfazer.disabled = false;
    }
  });
  estado[campo] = el('div', 'gravado', texto, ...(aoDesfazer ? [desfazer] : []));
  desenharGastos();
  desenharExtras();
}

// Abre o mês e a categoria do gasto gravado.
async function mostrarGasto(novo, data, antes) {
  estado.mes = mesDe(data);
  estado.tiposAbertos = new Set([novo.Type || 'Other']);
  estado.avisoGasto = null;
  await carregarGastos();
  if (!estado.gastos) return;
  const gravado = estado.gastos.gastos.findLast((g) => (!antes || g.linha === antes.linha) && COLUNAS_GASTO.every((c) => g.bruto[c] === novo[c]));
  avisarGasto(t(antes ? 'Gasto alterado: {0}.' : 'Gasto adicionado: {0}.', novo.Item), gravado && (async () => {
    if (!antes) return apagarGasto(tokenOuErro(), gravado.linha, gravado.bruto);
    await alterarGasto(tokenOuErro(), gravado.linha, gravado.bruto, antes.bruto);
    estado.mes = mesDe(antes.data);
    estado.tiposAbertos = new Set([antes.tipo]);
  }));
}

// Registra o que uma pessoa mandou à outra. Já vem com quem deve e o valor que zera o acerto; um valor menor abate só uma parte.
// Com `pago`, altera um pagamento já registrado.
function abrirPagamento(conta, pago) {
  const { gastos, partes } = estado.gastos;
  const pagos = estado.gastos.pagos.filter((p) => p !== pago);
  const nomes = [...new Set([...partes.map((p) => p.nome), ...(pago ? [pago.pessoa] : [])])];
  const campo = (rotulo, controle, largo) => el('label', 'campo sub' + (largo ? ' largo' : ''), el('span', '', t(rotulo)), controle);
  const valor = el('input');
  valor.inputMode = 'decimal';
  valor.autocomplete = 'off';
  valor.placeholder = fmt(25.9, 2);
  if (pago || conta.valor >= 0.005) valor.value = fmt((pago || conta).valor, 2);
  const data = el('input');
  data.type = 'date';
  data.value = paraCampoData(pago?.data || new Date());
  const pessoa = el('select', '', ...nomes.map((n) => new Option(n, n)));
  pessoa.value = pago ? pago.pessoa : conta.deve;
  const item = el('input');
  item.autocomplete = 'off';
  item.value = pago ? pago.item : 'Payment';
  const aviso = el('p', 'sub');
  aviso.setAttribute('role', 'status');
  const salvar = el('button', 'entrar', t(pago ? 'Salvar' : 'Registrar pagamento'));
  // O que não foi mexido continua exatamente como está na planilha.
  const lido = () => {
    const n = lerDinheiro(valor.value);
    const novo = { Person: pessoa.value, Item: item.value.trim(), Value: n, Date: data.value ? paraNumeroData(data.value) : '' };
    if (pago) {
      if (n === Number(pago.valor.toFixed(2))) novo.Value = pago.bruto.Value;
      if (data.value === paraCampoData(pago.data)) novo.Date = pago.bruto.Date;
      if (pessoa.value === pago.pessoa) novo.Person = pago.bruto.Person;
      if (novo.Item === pago.item) novo.Item = pago.bruto.Item;
    }
    return novo;
  };
  const conferir = () => {
    const novo = lido();
    const falta = novo.Value === null ? t('Digite o valor, por exemplo {0}', fmt(25.9, 2))
      : !data.value ? t('Escolha a data.')
        : !novo.Item ? t('Digite a descrição.') : '';
    const igual = pago && COLUNAS_PAGO.every((c) => novo[c] === pago.bruto[c]);
    salvar.disabled = Boolean(falta || igual);
    if (falta || igual) { aviso.textContent = falta; return; }
    const quanto = lerDinheiro(valor.value);
    const depois = acerto(gastos, [...pagos, { pessoa: pessoa.value, valor: quanto }], partes);
    const repetido = pagos.some((p) => p.pessoa === pessoa.value && p.valor === quanto && paraCampoData(p.data) === data.value);
    aviso.textContent = (repetido ? t('Atenção: já existe um pagamento igual nesta data.') + ' ' : '')
      + (!depois ? '' : depois.valor < 0.005 ? t(pago ? 'Com a alteração, o acerto fica zerado.' : 'Depois deste pagamento, o acerto fica zerado.')
        : t(pago ? 'Com a alteração: {0} deve {1} a {2}.' : 'Depois deste pagamento: {0} deve {1} a {2}.', depois.deve, grana(depois.valor, 2), depois.recebe));
  };
  valor.oninput = data.oninput = item.oninput = pessoa.onchange = conferir;

  const janela = $('janela');
  const fechar = botao('×', 'fechar', () => janela.close());
  fechar.setAttribute('aria-label', t('Fechar'));
  const form = el('form', 'novo', el('div', 'topo', el('h2', '', t(pago ? 'Alterar pagamento' : 'Registrar pagamento')), fechar),
    el('div', 'grade', campo('Valor, em CAD', valor), campo('Data', data), campo('Quem pagou', pessoa), campo('Descrição', item)), aviso, salvar,
    ...(pago ? [botao(t('Apagar pagamento'), 'apagar', () => confirmarApagar(pago, form, 'Paid'))] : []));
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (salvar.disabled) return;
    const novo = lido();
    const mes = data.value.slice(0, 7);
    const controles = [...form.elements];
    controles.forEach((x) => { x.disabled = true; });
    aviso.textContent = t('Gravando na planilha…');
    try {
      await (pago ? alterarGasto(tokenOuErro(), pago.linha, pago.bruto, novo, 'Paid') : incluirGasto(tokenOuErro(), novo, 'Paid'));
    } catch (erro) {
      controles.forEach((x) => { x.disabled = false; });
      aviso.textContent = erro.partes ? erro.message : t('A conexão falhou. Atualize e veja se o acerto mudou antes de tentar de novo.');
      return;
    }
    janela.close();
    estado.avisoPagamento = estado.avisoPago = null;
    if (pago) {
      estado.mes = mes;
      estado.pagosAbertos.add(pessoa.value);
    }
    await carregarGastos();
    if (!estado.gastos) return;
    if (pago) {
      return avisarGasto(t('Pagamento alterado: {0}, de {1}.', grana(lerDinheiro(valor.value), 2), pessoa.value), async () => {
        await alterarGasto(tokenOuErro(), pago.linha, novo, pago.bruto, 'Paid');
        estado.mes = pago.mes;
      }, 'avisoPago');
    }
    const gravado = estado.gastos.pagos.findLast((p) => COLUNAS_PAGO.every((c) => p.bruto[c] === novo[c]));
    avisarGasto(t('Pagamento registrado: {0}, de {1}.', grana(novo.Value, 2), novo.Person),
      gravado && (() => apagarGasto(tokenOuErro(), gravado.linha, gravado.bruto, 'Paid')), 'avisoPagamento');
  };
  conferir();
  janela.replaceChildren(form);
  janela.showModal();
}
