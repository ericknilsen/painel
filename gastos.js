// Aba Gastos: lê a planilha CONFIG.gastos, dividida entre duas pessoas, sempre em CAD. Quem grava é lancar.js.
const TIPOS_GASTO = { House: ['Casa', 'House', 1], Groceries: ['Mercado', 'Groceries', 2], Car: ['Carro', 'Car', 3], Utilities: ['Contas', 'Utilities', 4], Other: ['Outros', 'Other', 5] };
const nomeGasto = (tipo) => (Object.hasOwn(TIPOS_GASTO, tipo) ? TIPOS_GASTO[tipo][Idioma.atual === 'en' ? 1 : 0] : tipo);
// Cada categoria tem um ícone na sua cor; as que não estão na lista usam a etiqueta.
const ICONES_GASTO = {
  House: ['M3 11.5L12 4l9 7.5', 'M5.5 9.5V20h13V9.5', 'M10 20v-5.5h4V20'],
  Groceries: ['M2.5 4h2.6l2.4 11h10.3l2.2-8H6', 'M9 19.5v.01', 'M16.5 19.5v.01'],
  Car: ['M3.5 17v-4.5L6 6.5h12l2.5 6V17z', 'M3.5 12.5h17', 'M6.5 17v2.5', 'M17.5 17v2.5'],
  Utilities: ['M13 2.5L5 13.5h6l-1 8 8-11h-6z'],
  Other: ['M3.5 3.5h8l9 9-8 8-9-9z', 'M8 8v.01'],
};
const corGasto = (tipo) => 'c' + (Object.hasOwn(TIPOS_GASTO, tipo) ? TIPOS_GASTO[tipo][2] : 0);
function svg(tag, attrs) {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  return e;
}
function tracos(caminhos, classe = '') {
  const e = svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true', class: classe });
  e.append(...caminhos.map((d) => svg('path', { d })));
  return e;
}
const iconeGasto = (tipo) => tracos(ICONES_GASTO[Object.hasOwn(ICONES_GASTO, tipo) ? tipo : 'Other'], 'iconeGasto ' + corGasto(tipo));
// O pagamento extra abate a dívida da casa: é dinheiro guardado, não consumo.
const ehExtra = (g) => /^mortgage extra$/i.test(g.item);
const grana = (v, casas = 0) => (estado.oculto ? '••••' : dinheiro(v, 'CAD', casas));
const somar = (lista) => lista.reduce((s, g) => s + g.valor, 0);
const mesDe = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
const dataDoMes = (mes) => new Date(Number(mes.slice(0, 4)), Number(mes.slice(5)) - 1, 1);
const nomeDoMes = (mes, opcoes = { month: 'long', year: 'numeric' }) => dataDoMes(mes).toLocaleDateString(Idioma.local(), opcoes);

// A planilha manda a data como número de dias; se foi digitada como texto, vem dia/mês/ano.
function dataDaPlanilha(v) {
  if (typeof v === 'number' && v > 0) return new Date(1899, 11, 30 + Math.floor(v));
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(cartTexto_(v));
  const d = m && new Date(m[3], m[2] - 1, m[1]);
  return d && d.getMonth() === m[2] - 1 ? d : null;
}

async function lerGastos(token) {
  const abas = ['Expenses', 'Income', 'Paid', 'Aggregate'];
  const p = new URLSearchParams({ valueRenderOption: 'UNFORMATTED_VALUE' });
  abas.forEach((a) => p.append('ranges', "'" + a + "'"));
  const faixas = (await pedirPlanilha(token, '/values:batchGet?' + p, {}, CONFIG.gastos)).valueRanges;
  return montarGastos(Object.fromEntries(abas.map((a, i) => [a, faixas[i].values || []])));
}

function montarGastos(abas) {
  const avisos = [];
  const ler = (nome, colunas) => cartLerAba_(abas[nome], nome, colunas, avisos);
  let fora = 0;
  const comData = (l) => {
    const valor = cartNumero_(l.Value);
    const data = dataDaPlanilha(l.Date);
    if (valor === null || !data) { fora++; return []; }
    return [{ tipo: cartTexto_(l.Type) || 'Other', item: cartTexto_(l.Item), pessoa: cartTexto_(l.Person), valor, data, mes: mesDe(data),
      linha: l._linha, bruto: { Type: l.Type, Item: l.Item, Value: l.Value, Person: l.Person, Date: l.Date } }];
  };
  const preenchida = (l) => cartTexto_(l.Item) || cartTexto_(l.Value);
  const gastos = ler('Expenses', ['Type', 'Item', 'Value', 'Person', 'Date']).filter(preenchida).flatMap(comData);
  const pagos = ler('Paid', ['Person', 'Item', 'Value', 'Date']).filter(preenchida).flatMap(comData);
  const rendas = new Map(); // de cada pessoa
  ler('Income', ['Person', 'Value']).forEach((l) => rendas.set(cartTexto_(l.Person), (rendas.get(cartTexto_(l.Person)) || 0) + (cartNumero_(l.Value) || 0)));
  const renda = [...rendas.values()].reduce((s, v) => s + v, 0);
  const partes = ler('Aggregate', ['Person', 'Proportion']).map((l) => ({ nome: cartTexto_(l.Person), parte: cartNumero_(l.Proportion) }))
    .filter((l) => l.nome && l.parte !== null);
  if (fora) avisos.push(['Lançamentos sem valor ou sem data, fora da conta: {0}', fora]);
  return { gastos, pagos, renda, rendas, partes, avisos };
}

// Mesma conta da aba Aggregate: o que cada um gastou e pagou ao outro, contra a parte que lhe cabe.
// Devolve quem deve, a quem e quanto; null se a divisão não for entre duas pessoas.
function acerto(gastos, pagos, partes) {
  if (partes.length !== 2) return null;
  const de = (lista, nome) => somar(lista.filter((g) => g.pessoa === nome));
  const [a, b] = partes.map((p) => p.nome);
  const saldo = de(gastos, a) - (de(gastos, a) + de(gastos, b)) * partes[0].parte + de(pagos, a) - de(pagos, b);
  return saldo < 0 ? { deve: a, recebe: b, valor: -saldo } : { deve: b, recebe: a, valor: saldo };
}

function mostrarTela() {
  document.querySelector('main').dataset.tela = estado.tela;
  $('telas').hidden = false;
  $('telas').replaceChildren(...[['investimentos', 'Investimentos'], ['gastos', 'Gastos']].map(([k, rotulo]) => {
    const b = botao(t(rotulo), '', () => {
      estado.tela = k;
      estado.avisoGasto = estado.avisoPagamento = estado.avisoPago = null;
      sessionStorage.setItem('tela', k);
      mostrarTela();
      if (k === 'gastos' && !estado.gastos) carregarGastos();
    });
    b.setAttribute('aria-pressed', estado.tela === k);
    return b;
  }));
  if (estado.tela === 'gastos') desenharGastos();
  else if (estado.dados) { mostrarAba(); desenharEvolucao(); desenharExtras(); } // medidas que dependem de a tela estar visível
}

async function carregarGastos(token = Login.token()) {
  if (!token) return carregar(); // sem acesso válido: refaz o login
  estado.erroGastos = null;
  if (!estado.gastos) desenharGastos();
  try {
    estado.gastos = await lerGastos(token);
  } catch (e) {
    if (e.status === 401) { Login.esquecer(); return pedirLogin('Seu acesso expirou. Entre de novo.'); }
    estado.gastos = null;
    estado.erroGastos = e.partes || [e.message];
  }
  desenharGastos();
  desenharExtras();
}

function desenharGastos() {
  const caixa = $('gastos');
  const { gastos: dados, erroGastos: erro } = estado;
  if (erro) return caixa.replaceChildren(el('p', 'aviso', t('Não consegui ler a planilha') + '. ' + t(...erro)));
  if (!dados) return caixa.replaceChildren(el('p', 'sub', t('Carregando a planilha')));
  const avisos = dados.avisos.map((a) => el('p', 'aviso', t(...a)));
  const meses = [...new Set(dados.gastos.map((g) => g.mes))].sort();
  const adicionar = botao(t('Adicionar gasto'), 'acao', () => abrirGasto());
  const aviso = estado.avisoGasto ? [estado.avisoGasto] : [];
  if (!meses.length) return caixa.replaceChildren(...avisos, ...aviso, el('p', 'sub', t('Nenhum gasto na planilha.')), adicionar);

  const hoje = new Date();
  const atual = mesDe(hoje);
  // Um mês só com pagamentos também pode ser aberto, mas não entra nas médias de gastos.
  const comPagos = [...new Set([...meses, ...dados.pagos.map((p) => p.mes)])].sort();
  if (!comPagos.includes(estado.mes)) estado.mes = comPagos.includes(atual) ? atual : comPagos[comPagos.length - 1];
  const { mes } = estado;
  const k = comPagos.indexOf(mes);
  const irPara = (m) => { estado.mes = m; estado.avisoGasto = estado.avisoPago = null; estado.tiposAbertos.clear(); desenharGastos(); };
  const doMes = dados.gastos.filter((g) => g.mes === mes);
  const consumo = doMes.filter((g) => !ehExtra(g));
  const total = somar(consumo);

  const seta = (sinal, rotulo, m) => {
    const b = botao(sinal, 'seta', () => irPara(m));
    b.setAttribute('aria-label', t(rotulo));
    b.disabled = !m;
    return b;
  };
  const [nomeMes, painelMeses] = calendario(mes, comPagos, atual, irPara);
  const cabeca = el('div', 'mes', seta('‹', 'Mês anterior', comPagos[k - 1]), nomeMes, seta('›', 'Próximo mês', comPagos[k + 1]));

  // A mesma média da linha tracejada do gráfico.
  const { media } = ultimosDoze(dados.gastos, meses, atual);
  const comparacao = media === null ? '' : t(total > media ? '{0} a mais que a média de {1}' : '{0} a menos que a média de {1}', grana(Math.abs(total - media)), grana(media));

  const secoes = [...avisos, cabeca, painelMeses, el('div', 'total', grana(total)), ...(comparacao ? recado(mes + ' media', total > media ? 'perto' : 'info', comparacao) : []), ...usoDoLimite(total, dados.renda * LIMITE, mes, mes === atual)];
  const conta = acerto(dados.gastos, dados.pagos, dados.partes);
  if (conta) {
    const certo = conta.valor < 0.005;
    secoes.push(el('div', 'caixa bloco conta',
      el('div', 'nome', certo ? t('Tudo certo') : t('{0} deve {1} a {2}', conta.deve, grana(conta.valor, 2), conta.recebe)),
      ...(certo ? [] : transferir(conta.valor)), ...(estado.avisoPagamento ? [estado.avisoPagamento] : []),
      botao(t('Registrar pagamento'), 'acao', () => abrirPagamento(conta))));
  }
  secoes.push(el('div', 'topo ativos', el('h2', '', t('Categorias')), adicionar), ...aviso, consumo.length ? categorias(consumo, total) : el('p', 'sub', t('Nenhum gasto neste mês.')), ...evolucaoGastos(dados, meses, atual, irPara),
    el('h2', '', t('Gastos por tipo')), ...roscaGastos(dados.gastos, meses, atual),
    el('h2', '', t('Pagamentos') + ' · ' + nomeDoMes(mes)), ...(estado.avisoPago ? [estado.avisoPago] : []), pagamentosDoMes(dados.pagos.filter((p) => p.mes === mes)));
  caixa.replaceChildren(...secoes);
}

// O nome do mês abre um calendário: um ano por vez, só com os meses que têm gastos.
function calendario(mes, meses, atual, irPara) {
  const painel = el('div', 'caixa bloco calendario');
  painel.id = 'calendario';
  painel.hidden = true;
  const anos = [...new Set(meses.map((m) => m.slice(0, 4)))];
  let ano;
  const mostrar = (a) => {
    ano = a;
    const i = anos.indexOf(ano);
    const seta = (sinal, rotulo, para) => {
      const b = botao(sinal, 'seta', () => {
        mostrar(para);
        const [antes, depois] = painel.querySelectorAll('.seta');
        const mesma = sinal === '‹' ? antes : depois;
        (mesma.disabled ? (mesma === antes ? depois : antes) : mesma).focus();
      });
      b.setAttribute('aria-label', t(rotulo));
      b.disabled = !para;
      return b;
    };
    const nomeAno = el('span', 'nome', ano);
    nomeAno.setAttribute('role', 'status');
    painel.replaceChildren(el('div', 'mes', seta('‹', 'Ano anterior', anos[i - 1]), nomeAno, seta('›', 'Próximo ano', anos[i + 1])),
      el('div', 'grelha', ...Array.from({ length: 12 }, (_, n) => {
        const m = ano + '-' + String(n + 1).padStart(2, '0');
        const b = botao(nomeDoMes(m, { month: 'short' }).replace('.', ''), m === atual ? 'esteMes' : '', () => {
          irPara(m);
          document.querySelector('.nomeMes').focus();
        });
        b.setAttribute('aria-label', nomeDoMes(m));
        b.setAttribute('aria-pressed', m === mes);
        b.disabled = !meses.includes(m);
        return b;
      })));
  };
  const abrir = (sim) => {
    if (sim) mostrar(mes.slice(0, 4));
    painel.hidden = !sim;
    nome.setAttribute('aria-expanded', sim);
  };
  const nome = botao(nomeDoMes(mes), 'nome nomeMes', () => abrir(painel.hidden));
  nome.setAttribute('aria-controls', 'calendario');
  nome.setAttribute('aria-expanded', false);
  painel.onkeydown = nome.onkeydown = (e) => {
    if (e.key !== 'Escape' || painel.hidden) return;
    abrir(false);
    nome.focus();
  };
  return [nome, painel];
}

// O endereço do celular abre o aplicativo do banco; sem ele instalado, não mostra nada útil. Por isso a dica leva ao site.
// No celular o link abre o app; no computador, o site do banco.
const BANCOS = [
  { nome: 'RBC', app: 'https://mobile.rbcroyalbank.com/', site: 'https://secure.royalbank.com/statics/login-service-ui/index#/full/signin?LANGUAGE=ENGLISH',
    passos: 'No RBC, toque em Move Money e depois em Send an Interac e-Transfer.' },
  { nome: 'Wealthsimple', app: 'https://app.wealthsimple.com/74rd/', site: 'https://my.wealthsimple.com/app/login',
    passos: 'Na Wealthsimple, abra a sua conta corrente e toque em Interac e-Transfer.' },
];

// Alguns navegadores bloqueiam a cópia moderna, e outros a antiga: basta uma funcionar.
// A antiga vem primeiro porque é imediata, antes de o banco tomar a frente da tela.
async function copiar(texto) {
  const foco = document.activeElement;
  const campo = el('textarea', '');
  campo.value = texto;
  campo.readOnly = true;
  document.body.append(campo);
  campo.focus({ preventScroll: true });
  campo.setSelectionRange(0, texto.length);
  let copiou = false;
  try { copiou = document.execCommand('copy'); } catch { /* tenta a moderna */ }
  campo.remove();
  foco?.focus?.({ preventScroll: true });
  try { await navigator.clipboard.writeText(texto); copiou = true; } catch { /* vale a antiga */ }
  return copiou;
}

// Copia o valor e abre o banco escolhido. Quem envia o dinheiro é a pessoa, lá dentro.
function transferir(valor) {
  const externo = (conteudo, classe, href) => {
    const a = el('a', classe, conteudo);
    Object.assign(a, { href, target: '_blank', rel: 'noopener noreferrer' });
    return a;
  };
  const celular = /iPhone|iPad|Android/.test(navigator.userAgent);
  const dica = el('p', 'sub');
  dica.setAttribute('role', 'status');
  const opcoes = BANCOS.map((banco) => {
    const abrir = externo(estado.dados ? comIcone(banco.nome, banco.nome) : banco.nome, 'conferir abrirBanco', celular ? banco.app : banco.site);
    abrir.setAttribute('aria-label', t('Transferir por {0}', banco.nome));
    abrir.onclick = async () => {
      const copiou = await copiar(valor.toFixed(2));
      dica.replaceChildren((copiou ? t('Valor copiado: {0}.', grana(valor, 2)) : t('Não consegui copiar. O valor é {0}.', grana(valor, 2)))
        + ' ' + t(banco.passos),
        ...(celular ? [' ', externo(t('O app não abriu? Entre pelo site.'), '', banco.site)] : []));
    };
    return abrir;
  });
  return [el('p', 'sub', t('Transferir por')), el('div', 'bancos', ...opcoes), dica];
}

// Um lançamento; ao tocar, abre para alterar.
function tocavel(g, ...conteudo) {
  return comoBotao(() => abrirGasto(g), conteudo);
}

function comoBotao(aoTocar, conteudo) {
  const b = botao('', 'item tocavel', aoTocar);
  b.append(...conteudo);
  return b;
}

// Uma linha por categoria; ao tocar, abre os lançamentos do mês.
// O que cada pessoa mandou à outra no mês, da aba Paid. Cada pessoa é uma gaveta que começa fechada, só com o total.
function pagamentosDoMes(pagos) {
  if (!pagos.length) return el('p', 'sub', t('Nenhum pagamento neste mês.'));
  const pessoas = [...new Set(pagos.map((p) => p.pessoa))];
  return el('div', 'caixa', ...pessoas.map((nome) => {
    const lista = pagos.filter((p) => p.pessoa === nome).sort((a, b) => b.data - a.data || b.linha - a.linha);
    const aberto = estado.pagosAbertos.has(nome);
    const cab = botao('', 'cab', () => {
      if (!estado.pagosAbertos.delete(nome)) estado.pagosAbertos.add(nome);
      desenharGastos();
      document.querySelector('#gastos [data-pagador="' + CSS.escape(nome) + '"]')?.focus({ preventScroll: true });
    });
    cab.dataset.pagador = nome;
    cab.setAttribute('aria-expanded', aberto);
    cab.append(linha(t('{0} pagou', nome), grana(somar(lista), 2), 'nome'));
    return el('div', 'grupo pagamentos', cab, ...(aberto ? [el('div', 'itens', ...lista.map((p) => comoBotao(() => abrirPagamento(null, p), [linha(p.item || t('Pagamento'), grana(p.valor, 2)),
        el('div', 'sub', p.data.toLocaleDateString(Idioma.local(), { day: 'numeric', month: 'short' }))])))] : []));
  }));
}

function categorias(gastos, total) {
  const grupos = new Map();
  gastos.forEach((g) => grupos.set(g.tipo, [...(grupos.get(g.tipo) || []), g]));
  return el('div', 'caixa', ...[...grupos].map(([tipo, lista]) => [tipo, lista, somar(lista)]).sort((a, b) => b[2] - a[2]).map(([tipo, lista, v]) => {
    const aberto = estado.tiposAbertos.has(tipo);
    const i = el('i', 'cor ' + corGasto(tipo));
    i.style.width = Math.max(0, Math.min(1, parte(v, total))) * 100 + '%';
    const cab = botao('', 'cab', () => {
      if (!estado.tiposAbertos.delete(tipo)) estado.tiposAbertos.add(tipo);
      desenharGastos();
      document.querySelector('#gastos [data-tipo="' + CSS.escape(tipo) + '"]')?.focus({ preventScroll: true });
    });
    cab.dataset.tipo = tipo;
    cab.setAttribute('aria-expanded', aberto);
    cab.append(linha(el('span', 'comIcone', iconeGasto(tipo), el('span', '', nomeGasto(tipo))), grana(v), 'nome'), el('div', 'trilho', i),
      linha(t(lista.length === 1 ? '{0} lançamento' : '{0} lançamentos', lista.length), pct(parte(v, total)), 'sub'));
    const itens = aberto ? [el('div', 'itens', ...[...lista].sort((a, b) => b.data - a.data || b.valor - a.valor).map((g) => tocavel(g,
      linha(g.item || nomeGasto(tipo), grana(g.valor, 2)),
      el('div', 'sub', g.data.toLocaleDateString(Idioma.local(), { day: 'numeric', month: 'short' }) + ' · ' + g.pessoa))))] : [];
    return el('div', 'grupo', cab, ...itens);
  }));
}

// Abas de período de um gráfico; `campo` guarda a escolha em `estado`.
function abasDe(campo, pares) {
  return el('div', 'opcoes periodos', ...pares.map(([k, rotulo]) => {
    const id = campo + '-' + k;
    const b = botao(t(rotulo), '', () => {
      estado[campo] = k;
      desenharGastos();
      document.querySelector('#gastos [data-aba="' + id + '"]')?.focus({ preventScroll: true });
    });
    b.dataset.aba = id;
    b.setAttribute('aria-pressed', estado[campo] === k);
    return b;
  }));
}
const MES_OU_ANO = [['mes', 'Últimos 12 meses'], ['ano', 'Por ano']];

// Rosca com os gastos por tipo: a soma do período ou a média dos mesmos meses fechados da linha tracejada. Ao tocar em um tipo, o centro mostra a parte dele.
function roscaGastos(gastos, meses, atual) {
  const emMedia = estado.periodoTipos === 'media';
  const doze = ultimosDoze(gastos, meses, atual);
  const janela = estado.periodoTipos === 'tudo' ? meses : emMedia ? doze.fechados : doze.lista.map((m) => m.mes).filter((m) => m >= meses[0]);
  const abas = el('div', 'rolar', abasDe('periodoTipos', [['tudo', 'Tudo'], ['doze', 'Últimos 12 meses'], ['media', 'Média por mês']]));
  const grupos = new Map();
  gastos.filter((g) => janela.includes(g.mes) && !ehExtra(g)).forEach((g) => grupos.set(g.tipo, (grupos.get(g.tipo) || 0) + g.valor / (emMedia ? janela.length : 1)));
  const partes = [...grupos].map(([tipo, valor]) => ({ tipo, valor, cor: corGasto(tipo) })).filter((p) => p.valor > 0).sort((a, b) => b.valor - a.valor);
  const total = partes.reduce((s, p) => s + p.valor, 0);
  if (!total) return [abas, el('p', 'sub', t('Nenhum gasto neste período.'))];
  const aberta = partes.find((p) => p.tipo === estado.tipoRosca);
  const abrir = (p) => {
    estado.tipoRosca = p === aberta ? null : p.tipo;
    desenharGastos();
    document.querySelector('#gastos [data-parte="' + CSS.escape(p.tipo) + '"]')?.focus({ preventScroll: true });
  };
  const desenho = svg('svg', { viewBox: '0 0 180 180', 'aria-hidden': 'true' });
  let inicio = 0;
  partes.forEach((p) => {
    const tam = parte(p.valor, total) * 100;
    const arco = svg('circle', { cx: 90, cy: 90, r: 74, pathLength: 100, class: p.cor + (aberta && p !== aberta ? ' apagado' : ''),
      'stroke-dasharray': Math.max(0.3, tam - 0.5) + ' 100', 'stroke-dashoffset': -inicio, transform: 'rotate(-90 90 90)' });
    arco.dataset.dica = nomeGasto(p.tipo) + '\n' + grana(p.valor) + ' · ' + pct(parte(p.valor, total));
    arco.onclick = () => abrir(p);
    desenho.append(arco);
    inicio += tam;
  });
  const centro = el('div', 'centro', el('div', 'nome', aberta ? pct(parte(aberta.valor, total)) : grana(total)), el('div', 'sub', aberta ? nomeGasto(aberta.tipo) : t(emMedia ? 'por mês' : 'Total')));
  const lista = el('div', '', ...partes.map((p) => {
    const b = botao('', 'parte', () => abrir(p));
    b.append(iconeGasto(p.tipo), el('span', '', nomeGasto(p.tipo)), el('span', '', grana(p.valor)), el('span', 'nome', pct(parte(p.valor, total))));
    b.dataset.parte = p.tipo;
    b.setAttribute('aria-pressed', p === aberta);
    return b;
  }));
  const curto = (m) => nomeDoMes(m, { month: 'short', year: 'numeric' });
  return [abas, el('div', 'caixa rosca comMarcas', el('div', 'anel', desenho, centro), lista),
    el('p', 'sub', janela.length > 1 ? t('De {0} a {1}', curto(janela[0]), curto(janela[janela.length - 1])) : curto(janela[0]))];
}

function haste(valor, maior) {
  const i = el('i');
  i.style.height = Math.max(0, valor / maior) * 100 + '%';
  return el('span', 'haste', i);
}

// Colunas com a escala à esquerda, a partir de zero, e as linhas de referência por cima.
function graficoColunas(classe, colunas, maximo, linhas = []) {
  const bruto = Math.max(maximo, 1) / 4;
  const base = 10 ** Math.floor(Math.log10(bruto));
  const passo = [1, 2, 2.5, 5, 10].find((m) => m * base >= bruto) * base;
  const topo = Math.ceil(maximo / passo) * passo || passo;
  const em = (e, v) => { e.style.bottom = v / topo * 100 + '%'; return e; };
  const fundo = el('div', 'escala');
  for (let v = 0; v <= topo + passo / 2; v += passo) {
    fundo.append(em(el('div', 'nivel', el('span', '', estado.oculto ? '' : v.toLocaleString(Idioma.local(), { notation: 'compact', maximumFractionDigits: 2 }))), v));
  }
  const frente = el('div', 'escala', ...linhas.map((l) => em(el('i', 'referencia ' + l.cor), l.valor)));
  return el('div', 'grafico' + (estado.oculto ? ' semEscala' : ''), fundo, el('div', 'colunas ' + classe, ...colunas(topo)), frente);
}

// Uma coluna por ano, com o total. A média usa só meses fechados: assim um ano incompleto pode ser comparado.
// Em um gráfico por pessoa, `todos` são os meses da planilha: um mês sem gastos dela também conta na média.
function porAno(gastos, atual, todos = null, maximo = 0) {
  const lista = [...new Set((todos || gastos.map((g) => g.mes)).map((m) => m.slice(0, 4)))].sort().map((ano) => {
    const doAno = gastos.filter((g) => g.mes.startsWith(ano) && !ehExtra(g));
    const fechados = doAno.filter((g) => g.mes < atual);
    const meses = todos ? todos.filter((m) => m.startsWith(ano) && m < atual).length : new Set(fechados.map((g) => g.mes)).size;
    return { ano, valor: somar(doAno), media: meses ? somar(fechados) / meses : null };
  });
  const colunas = graficoColunas('anos', (topo) => lista.map((a) => {
    const c = el('div', 'coluna', haste(a.valor, topo), el('span', 'sub', a.ano), el('span', 'valorAno', grana(a.valor)));
    if (a.ano === estado.mes.slice(0, 4)) c.classList.add('atual');
    return c;
  }), Math.max(maximo, ...lista.map((a) => a.valor)));
  return el('div', 'caixa bloco', colunas, ...lista.filter((a) => a.media !== null).map((a) => linha(t('Média por mês em {0}', a.ano), grana(a.media), 'media')));
}

// Os 12 meses até o último da planilha. A média usa só os que já fecharam.
function ultimosDoze(gastos, meses, atual) {
  const fim = dataDoMes(meses[meses.length - 1]);
  const lista = Array.from({ length: 12 }, (_, i) => mesDe(new Date(fim.getFullYear(), fim.getMonth() - 11 + i, 1)))
    .map((mes) => ({ mes, valor: somar(gastos.filter((g) => g.mes === mes && !ehExtra(g))) }));
  // A média usa os 12 últimos meses já fechados, como a aba Cash Flow. O mês em andamento fica de fora.
  const ultimo = meses.findLast((m) => m < atual);
  const desde = ultimo && mesDe(new Date(dataDoMes(ultimo).getFullYear(), dataDoMes(ultimo).getMonth() - 11, 1));
  const fechados = ultimo ? meses.filter((m) => m >= desde && m <= ultimo) : [];
  const soma = somar(gastos.filter((g) => fechados.includes(g.mes) && !ehExtra(g)));
  return { lista, fechados, media: fechados.length ? soma / fechados.length : null };
}

const LIMITE = 0.7; // parte da renda
const PERTO = 0.8; // parte do limite a partir da qual o painel avisa

// Caixinha com ícone: círculo com i (informação), triângulo (atenção) ou octógono (perigo).
const DESENHOS = {
  info: ['M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z', 'M12 11v5.5', 'M12 7.5v.01'],
  perto: ['M12 3.5L22 20.5H2z', 'M12 10v4.5', 'M12 17.5v.01'],
  perigoso: ['M8 2.5h8L21.5 8v8L16 21.5H8L2.5 16V8z', 'M12 7v6', 'M12 16.5v.01'],
};
// As mensagens fechadas, por mês, assunto e gravidade: se piorar, a nova aparece. Ao recarregar a página, todas voltam.
const fechadas = new Set();
localStorage.removeItem('fechadas'); // versões anteriores guardavam no aparelho
function recado(assunto, tipo, texto) {
  const chave = assunto + ' ' + tipo;
  if (fechadas.has(chave)) return [];
  const fechar = botao('✕', 'fecharRecado', () => { fechadas.add(chave); caixa.remove(); });
  fechar.setAttribute('aria-label', t('Fechar') + ': ' + texto);
  const caixa = el('div', 'aviso recado ' + tipo, tracos(DESENHOS[tipo]), el('span', '', texto), fechar);
  return [caixa];
}

// Quanto do limite o mês usou. Vira alerta perto do limite ou acima dele.
function usoDoLimite(total, limite, mes, emAndamento) {
  const assunto = mes + ' limite';
  if (!(limite > 0)) return [];
  const uso = total / limite;
  const quanto = Math.floor(uso * 100 + 1e-9);
  if (total > limite) return recado(assunto, 'perigoso', t('Atenção: você passou {0} do limite de {1}.', grana(total - limite), grana(limite)));
  if (uso >= PERTO) return recado(assunto, 'perto', t(emAndamento ? 'Cuidado: você já usou {0}% do limite de {1}.' : 'Este mês chegou a {0}% do limite de {1}.', quanto, grana(limite)));
  return recado(assunto, 'info', t('{0}% do limite de {1}', quanto, grana(limite)));
}

// Uma coluna por mês; ao tocar, a tela passa para aquele mês.
function dozeMeses({ gastos, renda }, meses, atual, irPara, maximo = 0) {
  const { lista, media } = ultimosDoze(gastos, meses, atual);
  const linhas = [];
  if (renda > 0) linhas.push({ cor: 'limite', valor: renda * LIMITE, rotulo: t('Limite ({0}% da renda)', LIMITE * 100) });
  if (media !== null) linhas.push({ cor: 'mediaMes', valor: media, rotulo: t('Média por mês') });
  const colunas = graficoColunas('', (topo) => lista.map((m) => {
    const b = botao('', 'coluna', () => irPara(m.mes));
    b.append(haste(m.valor, topo), el('span', 'sub', nomeDoMes(m.mes, { month: 'narrow' })));
    b.setAttribute('aria-pressed', m.mes === estado.mes);
    b.setAttribute('aria-label', nomeDoMes(m.mes) + ': ' + grana(m.valor));
    b.dataset.dica = nomeDoMes(m.mes) + '\n' + grana(m.valor);
    b.disabled = !meses.includes(m.mes);
    return b;
  }), Math.max(maximo, ...lista.map((m) => m.valor), ...linhas.map((l) => l.valor)), linhas);
  return el('div', 'caixa bloco', colunas,
    ...linhas.map((l) => linha(el('span', '', el('i', 'amostra ' + l.cor), l.rotulo), grana(l.valor), 'media')));
}

// A parte de cada um: o total de gastos dividido pela proporção da aba Aggregate, não importa quem pagou nem quando acertaram.
// Sem uma divisão entre duas pessoas, vale quem pagou.
function dividirGastos({ gastos, partes }) {
  const consumo = gastos.filter((g) => !ehExtra(g));
  return partes.length === 2 ? consumo.flatMap((g) => partes.map((p) => ({ ...g, pessoa: p.nome, valor: g.valor * p.parte }))) : consumo;
}

// Evolução dos gastos: de todos ou de uma pessoa só. As pessoas usam a mesma escala, para comparar uma com a outra.
function evolucaoGastos(dados, meses, atual, irPara) {
  const consumo = dividirGastos(dados);
  const pessoas = [...new Set([...dados.partes.map((p) => p.nome), ...consumo.map((g) => g.pessoa)])]
    .map((nome) => ({ nome, gastos: consumo.filter((g) => g.pessoa === nome), renda: dados.rendas.get(nome) || 0 })).filter((p) => p.nome && p.gastos.length);
  const varias = pessoas.length > 1;
  const pessoa = varias && pessoas.find((p) => p.nome === estado.pessoaGastos);
  if (!pessoa) estado.pessoaGastos = '';
  const ano = estado.periodoGastos === 'ano';
  const { lista } = ultimosDoze(consumo, meses, atual);
  const fatias = ano ? [...new Set(meses.map((m) => m.slice(0, 4)))] : lista.map((m) => m.mes);
  const maximo = pessoa ? Math.max(...pessoas.flatMap((p) => [ano ? 0 : p.renda * LIMITE, ...fatias.map((f) => somar(p.gastos.filter((g) => g.mes.startsWith(f))))])) : 0;
  // Ao trocar o mês, o que está acima muda de altura: a tela acompanha o gráfico tocado.
  const manter = (m) => {
    const antes = caixa.getBoundingClientRect().top;
    irPara(m);
    scrollBy(0, $('evolucaoGastos').getBoundingClientRect().top - antes);
  };
  const de = pessoa || { gastos: dados.gastos.filter((g) => !ehExtra(g)), renda: dados.renda };
  const caixa = ano ? porAno(de.gastos, atual, pessoa ? meses : null, maximo) : dozeMeses(de, meses, atual, manter, maximo);
  caixa.id = 'evolucaoGastos';
  if (!ano) caixa.append(linha(nomeDoMes(estado.mes), grana(somar(de.gastos.filter((g) => g.mes === estado.mes))), 'media'));
  return [el('h2', '', t('Evolução dos gastos')),
    ...(varias ? [el('div', 'rolar', abasDe('pessoaGastos', [['', 'Total'], ...pessoas.map((p) => [p.nome, p.nome])]))] : []),
    abasDe('periodoGastos', MES_OU_ANO), caixa,
    ...(pessoa && dados.partes.length === 2 ? [el('p', 'sub', t('{0}% do total de gastos', fmt(dados.partes.find((p) => p.nome === pessoa.nome).parte * 100, 0)))] : [])];
}
