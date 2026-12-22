// Lê a planilha pela API do Google e junta os ativos do Brasil e do Canadá.
// A única escrita é a quantidade de um ativo, em gravarQuantidade.
const ABAS = ['Currencies', 'ETFs', 'Ações', 'FIIs', 'Títulos', 'Savings', 'Group Retirement', 'Other', 'Aggregate', 'Net Worth'];

async function pedirPlanilha(token, caminho, opcoes = {}) {
  const r = await fetch('https://sheets.googleapis.com/v4/spreadsheets/' + CONFIG.planilha + caminho,
    { ...opcoes, headers: { Authorization: 'Bearer ' + token } });
  if (r.ok) return r.json();
  const erro = new Error(r.status === 403 || r.status === 404
    ? 'Esta conta do Google não tem acesso à planilha, ou a permissão não foi marcada.'
    : 'O Google respondeu com erro ' + r.status + '. Tente atualizar em um minuto.');
  erro.status = r.status;
  throw erro;
}

async function lerCarteira(token) {
  const pedir = (caminho) => pedirPlanilha(token, caminho);
  const existentes = (await pedir('?fields=sheets.properties.title')).sheets.map((s) => s.properties.title);
  const nomes = ABAS.filter((a) => existentes.includes(a));
  const p = new URLSearchParams({ valueRenderOption: 'UNFORMATTED_VALUE' });
  nomes.forEach((n) => p.append('ranges', "'" + n + "'"));
  const faixas = nomes.length ? (await pedir('/values:batchGet?' + p)).valueRanges : [];
  return montarCarteira(Object.fromEntries(nomes.map((n, i) => [n, faixas[i].values || []])));
}

// Grava uma quantidade. Antes, relê a linha: só grava se for o mesmo ativo e a quantidade
// ainda for a que estava na tela. Nunca escreve por cima de fórmula.
async function gravarQuantidade(token, origem, de, para) {
  const faixa = (coluna) => "'" + origem.aba + "'!" + coluna + origem.linha;
  const p = new URLSearchParams({ valueRenderOption: 'FORMULA' });
  [origem.coluna, ...origem.confere.map(([c]) => c)].forEach((c) => p.append('ranges', faixa(c)));
  const [atual, ...ids] = (await pedirPlanilha(token, '/values:batchGet?' + p)).valueRanges
    .map((f) => (f.values && f.values[0] ? f.values[0][0] : ''));
  if (origem.confere.some(([, texto], i) => cartTexto_(ids[i]) !== texto) || atual !== de) {
    throw new Error('A planilha mudou desde a última leitura. Nada foi gravado: toque em Atualizar e tente de novo.');
  }
  const alvo = faixa(origem.coluna);
  await pedirPlanilha(token, '/values/' + encodeURIComponent(alvo) + '?valueInputOption=RAW',
    { method: 'PUT', body: JSON.stringify({ range: alvo, values: [[para]] }) });
}

// Recebe {aba: linhas}. Todos os totais saem em CAD.
function montarCarteira(abas) {
  const avisos = [];
  const ler = (aba, colunas) => cartLerAba_(abas[aba] || [], aba, colunas, avisos);

  const cambio = {};
  ler('Currencies', ['Conversion', 'Rate']).forEach((l) => { cambio[l.Conversion] = cartNumero_(l.Rate); });
  const taxas = { CAD: 1, USD: cambio['CAD/USD'], BRL: cambio['CAD/BRL'] };
  if (!taxas.USD || !taxas.BRL) throw new Error('A aba Currencies está sem o câmbio CAD/USD ou CAD/BRL. Tente atualizar em um minuto.');
  const emCad = (valor, moeda) => (valor === null || !taxas[moeda] ? null : valor / taxas[moeda]);

  const itens = [];
  const incluir = (i) => {
    i.pais = i.moeda === 'BRL' ? 'Brasil' : 'Canadá';
    i.instituicao = i.instituicao || 'Sem informação';
    itens.push(i);
  };

  // Onde está a quantidade e quais células identificam o ativo naquela linha.
  const origem = (l, quantidade, ids) => (typeof l[quantidade] !== 'number' ? null : {
    aba: l._aba, linha: l._linha, coluna: l._colunas[quantidade], confere: ids.map((c) => [l._colunas[c], cartTexto_(l[c])]),
  });

  ler('ETFs', ['Class', 'Ticket', 'Description', 'Quantity', 'Currency', 'Value', 'Total (CAD)', 'MER (%)', 'Broker'])
    .filter((l) => l.Ticket && l.Class)
    .forEach((l) => incluir({
      tipo: 'ETFs e cripto', classe: l.Class, nome: l.Ticket.replace(/^TSE:/, ''), descricao: l.Description,
      quantidade: cartNumero_(l.Quantity), moeda: l.Currency, preco: cartNumero_(l.Value),
      cad: cartNumero_(l['Total (CAD)']), mer: cartNumero_(l['MER (%)']), instituicao: l.Broker,
      origem: origem(l, 'Quantity', ['Ticket', 'Broker']),
    }));

  const brasil = (l, tipo, classe, nome, descricao, coluna, ids) => {
    const total = cartNumero_(l.Total);
    const qtd = cartNumero_(l[coluna]);
    incluir({
      tipo: tipo, classe: classe, nome: nome, descricao: descricao, quantidade: qtd, moeda: 'BRL',
      preco: total !== null && qtd ? total / qtd : null, cad: emCad(total, 'BRL'), instituicao: l.Broker,
      origem: origem(l, coluna, ids),
    });
  };
  // "Quantidate" está escrito assim na planilha.
  ler('Ações', ['Ticket', 'Empresa', 'Quantidate', 'Total']).filter((l) => l.Ticket)
    .forEach((l) => brasil(l, 'Ações', 'Emerging', l.Ticket, l.Empresa, 'Quantidate', ['Ticket', 'Empresa']));
  ler('FIIs', ['Ticket', 'Segmento', 'Quantidade', 'Total', 'Broker']).filter((l) => l.Ticket)
    .forEach((l) => brasil(l, 'FIIs', 'Emerging', l.Ticket, l.Segmento, 'Quantidade', ['Ticket', 'Broker']));
  ler('Títulos', ['Tipo', 'Título', 'Quantidade', 'Total', 'Broker']).filter((l) => l['Título'])
    .forEach((l) => brasil(l, 'Renda fixa', 'Bond', l['Título'], l.Tipo, 'Quantidade', ['Título', 'Broker']));

  const saldo = (nome, valor, moeda, tipo, classe) => incluir({
    tipo: tipo, classe: classe, nome: nome, descricao: tipo, quantidade: null, moeda: moeda,
    preco: null, cad: emCad(cartNumero_(valor), moeda), instituicao: nome,
  });
  ler('Savings', ['Institution', 'Value', 'Currency']).filter((l) => l.Institution && l.Institution !== 'Total')
    .forEach((l) => saldo(l.Institution, l.Value, l.Currency, 'Conta e poupança', 'Cash'));
  ler('Group Retirement', ['Broker', 'Total', 'Currency']).filter((l) => l.Broker && l.Broker !== 'Total')
    .forEach((l) => saldo(l.Broker, l.Total, l.Currency, 'Previdência', 'Group Retirement'));

  const bens = ler('Other', ['Item', 'Share']).filter((l) => l.Item && l.Item !== 'Total')
    .map((l) => ({ nome: l.Item, cad: cartNumero_(l.Share) }));

  const metas = ler('Aggregate', ['Class', '%', 'Target', 'Diff (CAD)']).filter((l) => l.Class && l.Class !== 'Total')
    .map((l) => ({ classe: l.Class, atual: cartNumero_(l['%']), alvo: cartNumero_(l.Target), diferenca: cartNumero_(l['Diff (CAD)']) }));

  const objetivo = ler('Net Worth', ['Item', 'CAD']).find((l) => l.Item === 'Liquid Target');

  return {
    itens: itens, bens: bens, metas: metas, taxas: taxas, avisos: avisos,
    objetivo: objetivo ? cartNumero_(objetivo.CAD) : null,
  };
}

// Linhas da aba como objetos {coluna: valor}. O cabeçalho é a primeira linha com todas as colunas.
function cartLerAba_(valores, nome, colunas, avisos) {
  const inicio = valores.findIndex((l) => {
    const nomes = l.map(cartTexto_);
    return colunas.every((c) => nomes.includes(c));
  });
  if (inicio < 0) {
    avisos.push('Não li a aba ' + nome + ': preciso das colunas ' + colunas.join(', ') + '.');
    return [];
  }
  const nomes = valores[inicio].map(cartTexto_);
  const letras = Object.fromEntries(colunas.map((c) => [c, String.fromCharCode(65 + nomes.indexOf(c))]));
  return valores.slice(inicio + 1).map((l, k) => {
    const o = { _aba: nome, _linha: inicio + 2 + k, _colunas: letras };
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
