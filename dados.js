// Lê a planilha pela API do Google e junta os ativos do Brasil e do Canadá.
// A escrita aqui é só a quantidade de um ativo, ou o saldo de uma conta, em gravarQuantidade.
const ABAS = ['Currencies', 'ETFs', 'Ações', 'FIIs', 'Títulos', 'Savings', 'Group Retirement', 'Other', 'Aggregate', 'Invest', 'Net Worth', 'Time Progress', 'Cash Flow', 'Icons'];

let carteira = CONFIG.carteiras[0]; // a que está aberta; lerCarteira escolhe

async function pedirPlanilha(token, caminho, opcoes = {}, planilha = carteira.planilha) {
  const r = await fetch('https://sheets.googleapis.com/v4/spreadsheets/' + planilha + caminho,
    { ...opcoes, headers: { Authorization: 'Bearer ' + token } });
  if (r.ok) return r.json();
  const erro = erroT(...(r.status === 403 || r.status === 404
    ? ['Esta conta do Google não tem acesso à planilha, ou a permissão não foi marcada.']
    : ['O Google respondeu com erro {0}. Tente atualizar em um minuto.', r.status]));
  erro.status = r.status;
  throw erro;
}

// Abre a primeira carteira a que a conta tem acesso e devolve os nomes das abas. Quem decide o acesso é o compartilhamento no Google.
async function abrirCarteira(token) {
  let negado;
  for (const c of CONFIG.carteiras) {
    try {
      const { sheets } = await pedirPlanilha(token, '?fields=sheets.properties.title', {}, c.planilha);
      carteira = c;
      return sheets.map((s) => s.properties.title);
    } catch (e) {
      if (e.status !== 403 && e.status !== 404) throw e;
      negado = e;
    }
  }
  throw negado;
}

async function lerCarteira(token) {
  const pedir = (caminho) => pedirPlanilha(token, caminho);
  const existentes = await abrirCarteira(token);
  const nomes = ABAS.filter((a) => existentes.includes(a));
  const p = new URLSearchParams({ valueRenderOption: 'UNFORMATTED_VALUE' });
  nomes.forEach((n) => p.append('ranges', "'" + n + "'"));
  // A data de nascimento só existe dentro da fórmula da idade, na aba Time Progress.
  const f = new URLSearchParams({ valueRenderOption: 'FORMULA', ranges: "'Time Progress'" });
  const [faixas, formulas] = await Promise.all([
    nomes.length ? pedir('/values:batchGet?' + p).then((r) => r.valueRanges) : [],
    nomes.includes('Time Progress') ? pedir('/values:batchGet?' + f).then((r) => r.valueRanges[0].values || [], () => []) : [],
  ]);
  const dados = montarCarteira(Object.fromEntries(nomes.map((n, i) => [n, faixas[i].values || []])));
  const idade = formulas.find((l) => cartTexto_(l[0]) === 'Retirement Age');
  const data = idade && /(\d{4})-(\d{2})-(\d{2})/.exec(idade[1]);
  if (dados.plano) dados.plano.nascimento = data ? new Date(data[1], data[2] - 1, data[3]) : null;
  return dados;
}

// Grava uma quantidade. Antes, relê a linha: só grava se for o mesmo ativo e a quantidade
// ainda for a que estava na tela. Nunca escreve por cima de fórmula.
async function gravarQuantidade(token, origem, de, para, planilha = carteira.planilha) {
  const faixa = (coluna) => "'" + origem.aba + "'!" + coluna + origem.linha;
  const p = new URLSearchParams({ valueRenderOption: 'FORMULA' });
  [origem.coluna, ...origem.confere.map(([c]) => c)].forEach((c) => p.append('ranges', faixa(c)));
  const [atual, ...ids] = (await pedirPlanilha(token, '/values:batchGet?' + p, {}, planilha)).valueRanges
    .map((f) => (f.values && f.values[0] ? f.values[0][0] : ''));
  if (origem.confere.some(([, texto], i) => cartTexto_(ids[i]) !== texto) || atual !== de) {
    throw erroT('A planilha mudou desde a última leitura. Nada foi gravado: toque em Atualizar e tente de novo.');
  }
  const alvo = faixa(origem.coluna);
  await pedirPlanilha(token, '/values/' + encodeURIComponent(alvo) + '?valueInputOption=RAW',
    { method: 'PUT', body: JSON.stringify({ range: alvo, values: [[para]] }) }, planilha);
}

// Recebe {aba: linhas}. Todos os totais saem em CAD.
function montarCarteira(abas) {
  const avisos = [];
  const ler = (aba, colunas) => cartLerAba_(abas[aba] || [], aba, colunas, avisos);

  const cambio = {};
  ler('Currencies', ['Conversion', 'Rate']).forEach((l) => { cambio[l.Conversion] = cartNumero_(l.Rate); });
  const taxas = { CAD: 1, USD: cambio['CAD/USD'], BRL: cambio['CAD/BRL'] };
  if (!taxas.USD || !taxas.BRL) throw erroT('A aba Currencies está sem o câmbio CAD/USD ou CAD/BRL. Tente atualizar em um minuto.');
  const emCad = (valor, moeda) => (valor === null || !taxas[moeda] ? null : valor / taxas[moeda]);

  const itens = [];
  const incluir = (i) => {
    i.pais = i.moeda === 'BRL' ? 'Brasil' : 'Canadá';
    i.instituicao = i.instituicao || 'Sem informação';
    // Conta (RRSP, TFSA...) só existe se a aba tiver essa coluna, e vale para o Canadá.
    i.conta = i.pais === 'Brasil' ? 'Brasil' : i.conta || (i.tipo === 'Previdência' ? i.tipo : 'Sem informação');
    i.quadro = quadroDe_(i);
    itens.push(i);
  };

  // Onde está a quantidade e quais células identificam o ativo naquela linha.
  const origem = (l, quantidade, ids) => (typeof l[quantidade] !== 'number' ? null : {
    aba: l._aba, linha: l._linha, coluna: l._colunas[quantidade], confere: ids.map((c) => [l._colunas[c], cartTexto_(l[c])]).concat(l._conta ? [[l._colunaConta, l._conta]] : []),
  });

  // Colunas que o painel usa se existirem, sem avisar quando faltam.
  const opcional = (aba, coluna) => ((abas[aba] || []).some((l) => l.map(cartTexto_).includes(coluna)) ? [coluna] : []);
  const DIA = 'Day Change (%)'; // variação do dia, em %
  const dia = (l) => (typeof l[DIA] === 'number' ? l[DIA] : null);

  ler('ETFs', ['Class', 'Ticket', 'Description', 'Quantity', 'Currency', 'Value', 'Total (CAD)', 'MER (%)', 'Broker', ...opcional('ETFs', DIA)])
    .filter((l) => l.Ticket && l.Class)
    .forEach((l) => incluir({
      tipo: 'ETFs e cripto', classe: l.Class, nome: l.Ticket.replace(/^TSE:/, ''), descricao: l.Description,
      quantidade: cartNumero_(l.Quantity), moeda: l.Currency, preco: cartNumero_(l.Value),
      cad: cartNumero_(l['Total (CAD)']), mer: cartNumero_(l['MER (%)']), dia: dia(l), instituicao: l.Broker, conta: l._conta,
      origem: origem(l, 'Quantity', ['Ticket', 'Broker']),
    }));

  const brasil = (l, tipo, classe, nome, descricao, coluna, ids) => {
    const total = cartNumero_(l.Total);
    const qtd = cartNumero_(l[coluna]);
    incluir({
      tipo: tipo, classe: classe, nome: nome, descricao: descricao, quantidade: qtd, moeda: 'BRL',
      preco: total !== null && qtd ? total / qtd : null, cad: emCad(total, 'BRL'), dia: dia(l), instituicao: l.Broker,
      origem: origem(l, coluna, ids),
    });
  };
  // "Quantidate" está escrito assim na planilha.
  ler('Ações', ['Ticket', 'Empresa', 'Quantidate', 'Total', 'Broker', ...opcional('Ações', DIA)]).filter((l) => l.Ticket)
    .forEach((l) => brasil(l, 'Ações', 'Emerging', l.Ticket, l.Empresa, 'Quantidate', ['Ticket', 'Empresa']));
  // Sem a coluna Descrição, mostra o segmento.
  ler('FIIs', ['Ticket', 'Segmento', 'Quantidade', 'Total', 'Broker', ...opcional('FIIs', 'Descrição'), ...opcional('FIIs', DIA)]).filter((l) => l.Ticket)
    .forEach((l) => brasil(l, 'FIIs', 'Emerging', l.Ticket, l['Descrição'] || l.Segmento, 'Quantidade', ['Ticket', 'Broker']));
  ler('Títulos', ['Tipo', 'Título', 'Quantidade', 'Total', 'Broker']).filter((l) => l['Título'])
    .forEach((l) => brasil(l, 'Renda fixa', 'Bond', l['Título'], l.Tipo, 'Quantidade', ['Título', 'Broker']));

  // `saldo` é o valor na moeda da conta: aqui não há quantidade.
  const saldo = (l, instituicao, coluna, tipo, classe) => {
    const valor = cartNumero_(l[coluna]);
    incluir({
      tipo: tipo, classe: classe, nome: l[instituicao], descricao: tipo, quantidade: null, moeda: l.Currency, saldo: valor,
      preco: null, cad: emCad(valor, l.Currency), instituicao: l[instituicao], conta: l._conta,
      origem: origem(l, coluna, [instituicao, 'Currency']),
    });
  };
  ler('Savings', ['Institution', 'Value', 'Currency']).filter((l) => l.Institution && l.Institution !== 'Total')
    .forEach((l) => saldo(l, 'Institution', 'Value', 'Conta e poupança', 'Cash'));
  ler('Group Retirement', ['Broker', 'Total', 'Currency']).filter((l) => l.Broker && l.Broker !== 'Total')
    .forEach((l) => saldo(l, 'Broker', 'Total', 'Previdência', 'Group Retirement'));

  const bens = ler('Other', ['Item', 'Share']).filter((l) => l.Item && l.Item !== 'Total')
    .map((l) => ({ nome: l.Item, cad: cartNumero_(l.Share) }));

  const metas = ler('Aggregate', ['Class', '%', 'Target', 'Diff (CAD)']).filter((l) => l.Class && l.Class !== 'Total')
    .map((l) => ({ classe: l.Class, atual: cartNumero_(l['%']), alvo: cartNumero_(l.Target), diferenca: cartNumero_(l['Diff (CAD)']) }));

  // Classificação de cada classe na aba Aggregate, se a coluna existir. "Volatitity" está escrito assim na planilha.
  const classificar = (campo, coluna) => {
    if (!(abas.Aggregate || []).some((l) => l.map(cartTexto_).includes(coluna))) return false;
    const m = new Map(ler('Aggregate', ['Class', coluna]).map((l) => [l.Class, l[coluna]]));
    itens.forEach((i) => { i[campo] = m.get(i.classe) || 'Sem informação'; });
    return true;
  };
  const temVolatilidade = classificar('volatilidade', 'Volatitity') || classificar('volatilidade', 'Volatility');
  const temLiquidez = classificar('liquidez', 'Liquidity');

  // Aba Invest: só as classes abaixo do alvo. `falta` é quanto falta, em % do alvo.
  const aportes = ler('Invest', ['Class', 'Diff', 'Buy Distribution'])
    .map((l) => ({ classe: l.Class, falta: cartNumero_(l.Diff), parte: cartNumero_(l['Buy Distribution']) }))
    .filter((a) => a.classe && a.parte > 0);

  const objetivo = ler('Net Worth', ['Item', 'CAD']).find((l) => l.Item === 'Liquid Target');

  const projecao = Object.fromEntries(ler('Time Progress', ['Item', 'Value']).map((l) => [l.Item, cartNumero_(l.Value)]));
  const plano = { taxa: projecao['Net Interest Rate'], aporte: projecao['Biweekly Payment'], meta: projecao.Target };
  // Taxa de retirada: quanto da meta se gasta por ano. Sem a coluna na planilha, vale a regra dos 4%.
  const retirada = cartNumero_(cartLerAba_(abas['Cash Flow'] || [], 'Cash Flow', ['Withdrawal Rate'], [])[0]?.['Withdrawal Rate']);
  plano.retirada = retirada > 0 && retirada < 1 ? retirada : 0.04;

  // Aba Icons, opcional: um PNG pequeno em base64 por instituição.
  const icones = new Map((abas.Icons ? ler('Icons', ['Institution', 'Icon']) : [])
    .filter((l) => /^iVBORw0KGgo[A-Za-z0-9+/]+=*$/.test(l.Icon)).map((l) => [l.Institution, 'data:image/png;base64,' + l.Icon]));
  // Coluna Color, opcional: a cor da fatia de cada instituição, como #820AD1.
  const temCor = (abas.Icons || []).some((l) => l.map(cartTexto_).includes('Color'));
  const cores = new Map((temCor ? ler('Icons', ['Institution', 'Color']) : []).filter((l) => /^#[0-9a-f]{6}$/i.test(l.Color)).map((l) => [l.Institution, l.Color]));

  return {
    icones: icones, cores: cores,
    plano: [plano.taxa, plano.aporte, plano.meta].every((v) => typeof v === 'number') ? plano : null,
    temVolatilidade: temVolatilidade,
    temLiquidez: temLiquidez,
    temConta: itens.some((i) => !['Brasil', 'Previdência', 'Sem informação'].includes(i.conta)),
    itens: itens, bens: bens, metas: metas, aportes: aportes, taxas: taxas, dolarReal: cambio['USD/BRL'] || taxas.BRL / taxas.USD, avisos: avisos,
    objetivo: objetivo ? cartNumero_(objetivo.CAD) : null,
  };
}

// Tipo de ativo da rosca. Separa os ETFs pelo que eles têm dentro.
function quadroDe_(i) {
  if (i.tipo === 'Ações' || i.tipo === 'FIIs') return 'Ações e FIIs do Brasil';
  if (i.tipo === 'Renda fixa') return 'Tesouro e CDB';
  if (i.tipo !== 'ETFs e cripto') return i.tipo;
  return { Cash: 'ETFs de caixa', Bond: 'ETFs de renda fixa', 'Stores of Value': 'Ouro, prata e cripto' }[i.classe] || 'ETFs de ações';
}

// Linhas da aba como objetos {coluna: valor}. O cabeçalho é a primeira linha com todas as colunas.
function cartLerAba_(valores, nome, colunas, avisos) {
  const inicio = valores.findIndex((l) => {
    const nomes = l.map(cartTexto_);
    return colunas.every((c) => nomes.includes(c));
  });
  if (inicio < 0) {
    avisos.push(['Não li a aba {0}: preciso das colunas {1}.', nome, colunas.join(', ')]);
    return [];
  }
  const nomes = valores[inicio].map(cartTexto_);
  const conta = nomes.findIndex((n) => /^(account|account type|conta|tipo de conta)$/i.test(n));
  const letras = Object.fromEntries(colunas.map((c) => [c, String.fromCharCode(65 + nomes.indexOf(c))]));
  return valores.slice(inicio + 1).map((l, k) => {
    const o = { _aba: nome, _linha: inicio + 2 + k, _colunas: letras, _conta: conta < 0 ? '' : cartTexto_(l[conta]), _colunaConta: String.fromCharCode(65 + conta) };
    colunas.forEach((c) => {
      const v = l[nomes.indexOf(c)];
      o[c] = typeof v === 'number' ? v : cartTexto_(v);
    });
    return o;
  });
}

function cartTexto_(v) {
  return String(v === null || v === undefined ? '' : v).trim();
}

// Número, ou null se a célula estiver vazia ou com erro (#N/A, Loading...).
function cartNumero_(v) {
  if (typeof v === 'number') return isFinite(v) ? v : null;
  let s = cartTexto_(v).replace(/[$\s]/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  return s !== '' && isFinite(Number(s)) ? Number(s) : null;
}
