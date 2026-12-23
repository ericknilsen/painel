// Formulário "Adicionar ativo": inclui uma linha nova na aba ETFs, Ações ou FIIs, com as mesmas fórmulas das outras.
const f_ = (formula) => ({ formulaValue: formula });
const TIPOS_NOVOS = {
  etf: {
    aba: 'ETFs', rotulo: 'ETF', simbolo: (ticker) => ticker,
    colunas: ['Class', 'Ticket', 'Description', 'Quantity', 'Currency', 'Value', 'Total', 'Total (CAD)', 'Proportion', 'MER (%)', 'Broker', 'Account', 'Day Change (%)'],
    confere: [1, 3, 10, 11],
    linha: (d, r) => [d.classe, d.ticker, d.descricao, d.quantidade, d.moeda, f_(`=GOOGLEFINANCE(B${r})`), f_(`=D${r}*F${r}`),
      f_(`=G${r}*GOOGLEFINANCE("CURRENCY:"&E${r}&"CAD")`), f_(`=H${r}/SUM(H:H)`), d.mer, d.instituicao, d.conta, f_(`=IFERROR(GOOGLEFINANCE(B${r};"changepct");"")`)],
  },
  acao: {
    aba: 'Ações', rotulo: 'Ação do Brasil', simbolo: (ticker) => 'BVMF:' + ticker, moeda: 'BRL',
    colunas: ['Ticket', 'Empresa', 'Setor', 'Quantidate', 'Total', 'Proporção', 'Objetivo', 'Lucro', 'Diff', 'Buy Rank', 'Broker', 'Day Change (%)'],
    confere: [0, 3, 10],
    linha: (d, r) => [d.ticker, d.descricao, '', d.quantidade, f_(`=D${r}*GOOGLEFINANCE(CONCAT("BVMF:";A${r}))`), f_(`=E${r}/SUM(E:E)`),
      f_(`=H${r}/SUM(H$2:H)`), 1, f_(`=G${r}-F${r}`), f_(`=RANK(I${r};I:I)`), d.instituicao,
      f_(`=IFERROR(GOOGLEFINANCE("BVMF:"&TRIM(A${r});"changepct");"")`)],
  },
  fii: {
    aba: 'FIIs', rotulo: 'FII', simbolo: (ticker) => ticker, moeda: 'BRL',
    colunas: ['Ticket', 'Segmento', 'Tipo', 'Ajustado', 'Quantidade', 'Total', 'Proporção', 'Objetivo', 'Diff', 'Buy Rank', 'Broker', 'Descrição', 'Day Change (%)'],
    confere: [0, 4, 10],
    linha: (d, r) => [d.ticker, '', '', 1, d.quantidade, f_(`=E${r}*GOOGLEFINANCE(A${r})`), f_(`=F${r}/SUM(F:F)`),
      f_(`=D${r}/SUM(D:D)`), f_(`=H${r}-G${r}`), f_(`=RANK(I${r};I:I)`), d.instituicao, d.descricao,
      f_(`=IFERROR(GOOGLEFINANCE(A${r};"changepct");"")`)],
  },
};
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

function tokenOuErro() {
  const token = Login.token();
  if (!token) throw erroT('Seu acesso expirou. Toque em Atualizar e tente de novo.');
  return token;
}

// Só a planilha consulta o Google Finance: a aba Check recebe o ticker e devolve preço, nome e moeda.
async function consultarPreco(token, simbolo) {
  const escrever = (v) => pedirPlanilha(token, '/values/' + encodeURIComponent("'Check'!A2") + '?valueInputOption=RAW',
    { method: 'PUT', body: JSON.stringify({ range: "'Check'!A2", values: [[v]] }) });
  const p = new URLSearchParams({ valueRenderOption: 'UNFORMATTED_VALUE', ranges: "'Check'!A2:D2" });
  await escrever('');
  await escrever(simbolo);
  for (let i = 0; i < 6; i++) {
    const [lido, preco, nome, moeda] = ((await pedirPlanilha(token, '/values:batchGet?' + p)).valueRanges[0].values || [[]])[0];
    if (lido === simbolo && typeof preco === 'number' && preco > 0) {
      const texto = (v) => (typeof v === 'string' && !/^(#|loading)/i.test(v) ? v : '');
      return { preco, nome: texto(nome), moeda: texto(moeda) };
    }
    await esperar(800);
  }
  return null;
}

async function lerAbaNova(token, tipo) {
  const p = new URLSearchParams({ valueRenderOption: 'FORMULA', ranges: "'" + tipo.aba + "'" });
  const [abas, r] = await Promise.all([pedirPlanilha(token, '?fields=sheets.properties(title,sheetId)'), pedirPlanilha(token, '/values:batchGet?' + p)]);
  const linhas = r.valueRanges[0].values || [];
  if (tipo.colunas.some((c, i) => cartTexto_((linhas[0] || [])[i]) !== c)) {
    throw erroT('As colunas da aba {0} mudaram. Nada foi gravado.', tipo.aba);
  }
  return { linhas, sheetId: abas.sheets.find((s) => s.properties.title === tipo.aba).properties.sheetId };
}

const enviarLote = (token, requests) => pedirPlanilha(token, ':batchUpdate', { method: 'POST', body: JSON.stringify({ requests }) });
const faixaLinha = (sheetId, linha, colunas) => ({ sheetId, startRowIndex: linha - 1, endRowIndex: linha, startColumnIndex: 0, endColumnIndex: colunas });

// Escreve na primeira linha livre, copiando o formato da linha de cima.
async function incluirAtivo(token, tipo, d) {
  const { linhas, sheetId } = await lerAbaNova(token, tipo);
  const linha = linhas.length + 1;
  const n = tipo.colunas.length;
  const valores = tipo.linha(d, linha);
  const celula = (v) => (v === '' || v === null ? {} : { userEnteredValue: typeof v === 'object' ? v : typeof v === 'number' ? { numberValue: v } : { stringValue: v } });
  await enviarLote(token, [
    { copyPaste: { source: faixaLinha(sheetId, linha - 1, n), destination: faixaLinha(sheetId, linha, n), pasteType: 'PASTE_FORMAT' } },
    { updateCells: { range: faixaLinha(sheetId, linha, n), rows: [{ values: valores.map(celula) }], fields: 'userEnteredValue' } },
  ]);
  return { tipo, linha, valores };
}

// Desfaz só se a linha ainda for a última e estiver como foi gravada.
async function removerAtivo(token, { tipo, linha, valores }) {
  const { linhas, sheetId } = await lerAbaNova(token, tipo);
  const atual = linhas[linha - 1] || [];
  if (linhas.length !== linha || tipo.confere.some((c) => (atual[c] ?? '') !== valores[c])) {
    throw erroT('A planilha mudou desde a última leitura. Nada foi apagado.');
  }
  await enviarLote(token, [{ updateCells: { range: faixaLinha(sheetId, linha, tipo.colunas.length), fields: 'userEnteredValue' } }]);
}

function abrirNovo() {
  const { itens, metas } = estado.dados;
  const semRepetir = (lista) => [...new Set(lista)];
  const campo = (rotulo, entrada, largo) => el('label', 'campo sub' + (largo ? ' largo' : ''), el('span', '', t(rotulo)), entrada);
  const entrada = (exemplo, modo) => {
    const e = el('input');
    e.autocomplete = 'off';
    e.placeholder = exemplo;
    if (modo) e.inputMode = modo;
    return e;
  };
  const escolha = (opcoes, vazio) => el('select', '', ...(vazio ? [['', t(vazio)]] : []).concat(opcoes).map(([v, rotulo]) => new Option(rotulo, v)));

  const tipo = escolha(Object.entries(TIPOS_NOVOS).map(([k, v]) => [k, t(v.rotulo)]));
  const ticker = entrada('VOO');
  ticker.setAttribute('autocapitalize', 'characters');
  ticker.spellcheck = false;
  const quantidade = entrada('12', 'decimal');
  const descricao = entrada('Vanguard S&P 500 ETF');
  const classe = escolha(metas.map((m) => m.classe).filter((c) => c !== 'Group Retirement').map((c) => [c, termo(c)]), 'Escolha');
  const moeda = escolha(['CAD', 'USD', 'BRL'].map((m) => [m, m]), 'Escolha');
  const conta = escolha(semRepetir(['RRSP', 'TFSA', 'Non-registered', ...itens.map((i) => i.conta).filter((c) => !['Brasil', 'Previdência', 'Sem informação'].includes(c))]).map((c) => [c, c]), 'Escolha');
  const instituicao = escolha(semRepetir(itens.filter((i) => ['ETFs e cripto', 'Ações', 'FIIs'].includes(i.tipo) && i.instituicao !== 'Sem informação').map((i) => i.instituicao)).sort().map((i) => [i, i]), 'Escolha');
  const mer = entrada(fmt(0.03, 2), 'decimal');
  const conferir = botao(t('Conferir preço'), 'conferir', () => consultar());
  const cotacao = el('p', 'sub cotacao');
  const aviso = el('p', 'sub');
  cotacao.setAttribute('role', 'status');
  aviso.setAttribute('role', 'status');
  const salvar = el('button', 'entrar', t('Adicionar ativo'));
  const cClasse = campo('Classe', classe), cMoeda = campo('Moeda', moeda), cConta = campo('Conta', conta), cMer = campo('MER, em % (opcional)', mer);

  let preco = null; // { ticker, preco, nome, moeda } do último ticker conferido
  let sugeridos = []; // [campo, valor] preenchidos a partir de um ativo que já existe
  const regra = () => TIPOS_NOVOS[tipo.value];
  const lido = () => ticker.value.trim().toUpperCase();
  const nomeDe = (tk) => tk.replace(/^TSE:/, '');
  const brasil = () => (regra().moeda || moeda.value) === 'BRL';
  const repetido = () => itens.find((i) => i.nome === nomeDe(lido()) && i.instituicao === instituicao.value && (brasil() || i.conta === conta.value));

  const atualizar = () => {
    const etf = tipo.value === 'etf';
    cClasse.hidden = cMoeda.hidden = cMer.hidden = !etf;
    cConta.hidden = brasil();
    moeda.disabled = Boolean(preco && preco.moeda);
    conferir.disabled = !lido();
    const n = lerQuantidade(quantidade.value);
    const m = mer.value.trim() ? lerQuantidade(mer.value) : '';
    const falta = !preco ? 'Confira o preço antes de adicionar.'
      : !n ? 'Digite a quantidade.'
        : etf && !classe.value ? 'Escolha a classe.'
          : etf && !moeda.value ? 'Escolha a moeda.'
            : !brasil() && !conta.value ? 'Escolha a conta.'
              : !instituicao.value ? 'Escolha a instituição.'
                : m === null ? 'Digite o MER só com números.'
                  : repetido() ? 'Você já tem este ativo nesta conta. Use Editar quantidade.' : '';
    salvar.disabled = Boolean(falta);
    aviso.textContent = falta ? t(falta) : t('Total: {0}', dinheiro(n * preco.preco, moeda.value, 2));
  };

  async function consultar() {
    const simbolo = lido();
    if (!simbolo || conferir.disabled) return;
    const de = tipo.value;
    conferir.disabled = true;
    cotacao.textContent = t('Consultando o Google Finance…');
    try {
      const r = await consultarPreco(tokenOuErro(), regra().simbolo(simbolo));
      if (lido() !== simbolo || tipo.value !== de) return;
      if (!r) {
        cotacao.textContent = t(de === 'etf' ? 'O Google não achou o preço. Tente com a bolsa antes, por exemplo TSE:CASH.' : 'O Google não achou o preço. Confira o ticker.');
        return;
      }
      if (r.moeda && !['CAD', 'USD', 'BRL'].includes(r.moeda)) {
        cotacao.textContent = t('Este ativo está em {0}. A planilha só aceita CAD, USD e BRL.', r.moeda);
        return;
      }
      if (regra().moeda && r.moeda && r.moeda !== regra().moeda) {
        cotacao.textContent = t('Este ticker não é do Brasil: {0}. Confira o tipo.', r.nome || r.moeda);
        return;
      }
      preco = r;
      moeda.value = regra().moeda || r.moeda;
      cotacao.textContent = [r.nome, dinheiro(r.preco, moeda.value, 2)].filter(Boolean).join(' · ')
        + (de === 'etf' ? '. ' + t('Se não for este, escreva a bolsa antes, por exemplo TSE:CASH.') : '');
      // Quem já tem o ativo em outra conta não precisa repetir a classe e o MER.
      const igual = de === 'etf' && itens.find((i) => i.nome === nomeDe(simbolo) && i.tipo === 'ETFs e cripto');
      if (igual) {
        sugeridos = [[classe, igual.classe], [descricao, igual.descricao],
          [mer, typeof igual.mer === 'number' ? igual.mer.toLocaleString(Idioma.local(), { maximumFractionDigits: 4 }) : '']].filter(([c]) => !c.value);
        sugeridos.forEach(([c, v]) => { c.value = v; });
      }
    } catch (e) {
      cotacao.textContent = e.status === 400 ? t('Não achei a aba Check na planilha.') : e.message;
    } finally {
      atualizar();
    }
  }

  const limpar = () => {
    sugeridos.forEach(([c, v]) => { if (c.value === v) c.value = ''; });
    sugeridos = [];
    preco = null;
    cotacao.textContent = '';
    moeda.value = '';
    atualizar();
  };
  ticker.oninput = limpar;
  ticker.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); consultar(); } };
  tipo.onchange = () => { ticker.placeholder = { etf: 'VOO', acao: 'PETR4', fii: 'HGLG11' }[tipo.value]; descricao.placeholder = { etf: 'Vanguard S&P 500 ETF', acao: 'Petrobras', fii: 'Pátria Log' }[tipo.value]; limpar(); };
  [quantidade, mer].forEach((e) => { e.oninput = atualizar; });
  [classe, moeda, conta, instituicao].forEach((e) => { e.onchange = atualizar; });

  const fechar = botao('×', 'fechar', () => janela.close());
  fechar.setAttribute('aria-label', t('Fechar'));
  const form = el('form', 'novo', el('div', 'topo', el('h2', '', t('Adicionar ativo')), fechar),
    el('div', 'grade', campo('Tipo', tipo), campo('Quantidade', quantidade),
      el('div', 'largo consulta', campo('Ticker', ticker), conferir), cotacao,
      cClasse, cMoeda, cConta, campo('Instituição', instituicao), campo('Descrição (opcional)', descricao), cMer), aviso, salvar);
  const janela = $('janela');
  janela.replaceChildren(form);
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (salvar.disabled) return;
    const d = {
      ticker: lido(), quantidade: lerQuantidade(quantidade.value), classe: classe.value, moeda: moeda.value, instituicao: instituicao.value,
      conta: brasil() ? '' : conta.value, descricao: descricao.value.trim() || preco.nome || lido(), mer: mer.value.trim() ? lerQuantidade(mer.value) : '',
    };
    const controles = [...form.elements].filter((x) => !x.disabled);
    controles.forEach((x) => { x.disabled = true; });
    aviso.textContent = t('Gravando na planilha…');
    try {
      const gravado = await incluirAtivo(tokenOuErro(), regra(), d);
      janela.close();
      await mostrarNovo(nomeDe(d.ticker), gravado);
    } catch (erro) {
      controles.forEach((x) => { x.disabled = false; });
      aviso.textContent = erro.message;
    }
  };
  atualizar();
  janela.showModal();
  ticker.focus();
}

// Mostra o ativo novo na busca. O preço pode demorar alguns segundos para aparecer na planilha.
async function mostrarNovo(nome, gravado) {
  const pronto = () => estado.dados.itens.some((i) => i.nome === nome && i.origem && i.origem.linha === gravado.linha && i.cad);
  await carregar();
  for (let i = 0; i < 3 && !pronto(); i++) { await esperar(1500); await carregar(); }
  $('busca').value = nome;
  $('busca').oninput();
  const texto = el('span', 'sub', t('{0} foi adicionado à planilha.', nome));
  texto.setAttribute('role', 'status');
  const desfazer = botao(t('Desfazer'), 'acao', async () => {
    desfazer.disabled = true;
    try {
      await removerAtivo(tokenOuErro(), gravado);
      $('avisoNovo').replaceChildren();
      $('busca').value = '';
      $('busca').oninput();
      await carregar();
    } catch (e) {
      texto.textContent = e.message;
      desfazer.disabled = false;
    }
  });
  $('avisoNovo').replaceChildren(el('div', 'gravado', texto, desfazer));
  $('avisoNovo').scrollIntoView({ block: 'nearest' });
}

$('adicionar').onclick = abrirNovo;
