const VISOES = [['classe', 'Classe'], ['tipo', 'Tipo'], ['instituicao', 'Instituição'], ['nome', 'Ativo'], ['moeda', 'Moeda']];
const PAISES = [['Canadá', 'canada', '🇨🇦'], ['Brasil', 'brasil', '🇧🇷']];
const QUADROS = [['classe', 'Classe'], ['alvo', 'Alvos'], ['quadro', 'Tipo'], ['instituicao', 'Instituição'], ['conta', 'Conta'], ['volatilidade', 'Volatilidade'], ['liquidez', 'Liquidez']];
const OPCIONAIS = { conta: 'temConta', volatilidade: 'temVolatilidade', liquidez: 'temLiquidez' }; // só aparecem se a planilha tiver a coluna
const NIVEIS = ['Low', 'Medium', 'High'];
const COR_VOLATILIDADE = { Low: 1, Medium: 4, High: 8 }; // azul, amarelo e vermelho
// Ordem fixa: cada tipo tem sempre a mesma cor (c1 a c8) na rosca.
const TIPOS = ['ETFs de ações', 'ETFs de caixa', 'Conta e poupança', 'ETFs de renda fixa', 'Tesouro e CDB',
  'Previdência', 'Ações e FIIs do Brasil', 'Ouro, prata e cripto'];
const estado = { quadro: 'classe', parte: null, quantia: '1000', aporte: null, opcao: null, recorte: null, simulado: {}, busca: '', dados: null, visao: 'tipo', pais: 'Tudo', moeda: 'CAD', abertos: new Set(), oculto: false, editando: null, gravado: null,
  login: null, erro: null, foto: null, historico: null, erroFoto: null, periodo: 'mes',
  tela: sessionStorage.getItem('tela') === 'gastos' ? 'gastos' : 'investimentos', gastos: null, erroGastos: null, mes: null, periodoGastos: 'mes', periodoTipos: 'tudo', pessoaGastos: '', tipoRosca: null, hipoteca: null, erroHipoteca: null, editandoDivida: false, dividaGravada: null, extrasAbertos: false, avisoGasto: null, avisoPagamento: null, avisoPago: null, tiposAbertos: new Set(), pagosAbertos: new Set() };
const $ = (id) => document.getElementById(id);

const fmt = (n, casas) => n.toLocaleString(Idioma.local(), { minimumFractionDigits: casas, maximumFractionDigits: casas });
const pct = (n, casas = 1) => fmt(n * 100, casas) + '%';
// $ para dólar canadense e americano, R$ para real. O espaço não quebra a linha.
const dinheiro = (n, moeda, casas = 0) => ({ BRL: 'R$', CAD: '$', USD: '$' }[moeda] || moeda) + (Idioma.atual === 'en' ? '' : '\u00a0') + fmt(n, casas);
// Recebe CAD e mostra na moeda escolhida.
const valor = (cad) => cad === null ? t('sem valor') : estado.oculto ? '••••'
  : valorVisivel(cad);
const soma = (lista) => lista.reduce((s, i) => s + (i.cad || 0), 0);
const parte = (a, b) => (b ? a / b : 0);

function el(tag, classe, ...filhos) {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  e.append(...filhos);
  return e;
}
const linha = (esq, dir, classe = '') => el('div', 'linha ' + classe, el('span', '', esq), el('span', '', dir));

// Ícone da instituição, se houver um na aba Icons.
const srcIcone = (instituicao) => estado.dados.icones?.get(instituicao);
function icone(instituicao) {
  const img = el('img', 'icone');
  img.src = srcIcone(instituicao);
  img.alt = '';
  return img;
}
const comIcone = (instituicao, texto) => (srcIcone(instituicao) ? el('span', 'comIcone', icone(instituicao), el('span', '', texto)) : texto);

// Variação do dia, entre parênteses e com sinal: verde se subiu, vermelho se caiu.
function variacao(dia) {
  if (typeof dia !== 'number') return '';
  const texto = fmt(Math.abs(dia), 2);
  const zero = texto === fmt(0, 2);
  const e = el('span', zero ? '' : dia > 0 ? 'subiu' : 'caiu', '(' + (zero ? '' : dia > 0 ? '+' : '−') + texto + '%)');
  e.title = t('Variação do dia');
  return e;
}

// Barra dividida entre Canadá e Brasil; `escala` é o valor que ocupa a largura toda.
function barra(itens, escala) {
  const trilho = el('div', 'trilho');
  PAISES.forEach(([pais, classe]) => {
    const v = soma(itens.filter((i) => i.pais === pais));
    if (v <= 0) return;
    const i = el('i', classe);
    i.style.width = parte(v, escala) * 100 + '%';
    i.dataset.dica = t(pais) + '\n' + valor(v);
    trilho.append(i);
  });
  return trilho;
}

function botoes(id, opcoes, chave) {
  $(id).replaceChildren(...opcoes.map(([k, rotulo]) => {
    const b = el('button', '', t(rotulo));
    b.type = 'button';
    b.setAttribute('aria-pressed', estado[chave] === k);
    b.onclick = () => {
      estado[chave] = k;
      if (chave === 'quadro') estado.parte = null;
      else estado.editando = estado.gravado = null;
      if (chave !== 'moeda' && chave !== 'quadro') estado.abertos.clear();
      desenhar();
    };
    return b;
  }));
}

// Menu da alocação em uma linha: esmaece o lado em que há mais opções para rolar.
function bordasDoMenu() {
  const m = $('quadros');
  m.classList.toggle('antes', m.scrollLeft > 2);
  m.classList.toggle('depois', m.scrollLeft + m.clientWidth < m.scrollWidth - 2);
}

// Centraliza a opção escolhida, para as vizinhas ficarem à vista.
function mostrarAba() {
  const m = $('quadros');
  const b = m.querySelector('[aria-pressed=true]');
  if (b) m.scrollLeft += b.getBoundingClientRect().left - m.getBoundingClientRect().left - (m.clientWidth - b.offsetWidth) / 2;
  bordasDoMenu();
}

function agrupar(itens, chave) {
  const m = new Map();
  itens.forEach((i) => m.set(i[chave], [...(m.get(i[chave]) || []), i]));
  return [...m].map(([nome, its]) => ({ nome, itens: its, total: soma(its) })).sort((a, b) => b.total - a.total);
}

const chaveDe = (i) => i.origem && i.origem.aba + '!' + i.origem.linha;
const qtd = (n) => n.toLocaleString(Idioma.local(), { maximumFractionDigits: 8 });

// Em português, "1.100,5", "1100,5" ou "1100.5" (um ponto sozinho é decimal). Em inglês, "1,100.5" ou "1100.5".
// A prévia mostra como o número foi entendido.
function lerQuantidade(texto) {
  let n = texto.replace(/\s/g, '');
  if (Idioma.atual === 'en') {
    if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(n)) n = n.replace(/,/g, '');
  } else if (/^(\d+|\d{1,3}(\.\d{3})+),\d+$/.test(n)) n = n.replace(/\./g, '').replace(',', '.');
  return /^\d+(\.\d+)?$/.test(n) ? Number(n) : null;
}

function botao(rotulo, classe, acao) {
  const b = el('button', classe, rotulo);
  b.type = 'button';
  b.onclick = acao;
  return b;
}

// O que se edita: a quantidade do ativo ou, nas contas e na previdência, o saldo na moeda da conta.
const atualDe = (i) => (i.quantidade === null ? i.saldo : i.quantidade);
const mostrar = (i, n) => (i.quantidade === null ? dinheiro(n, i.moeda, 2) : qtd(n));

async function gravar(item, para, chave) {
  const token = Login.token();
  if (!token) throw erroT('Seu acesso expirou. Toque em Atualizar e tente de novo.');
  const de = atualDe(item);
  await gravarQuantidade(token, item.origem, de, para);
  estado.editando = null;
  estado.gravado = { chave, de, para };
  await carregar();
  // A lista é reordenada pelo valor; mantém o ativo à vista.
  const aviso = document.querySelector('.gravado');
  if (aviso) aviso.scrollIntoView({ block: 'nearest' });
}

// Com `compra`, o que se digita é somado à quantidade atual.
function formQuantidade(item, chave, compra) {
  const atual = atualDe(item);
  const ehSaldo = item.quantidade === null;
  const campo = el('input');
  campo.inputMode = 'decimal';
  campo.autocomplete = 'off';
  campo.value = compra ? '' : atual.toLocaleString(Idioma.local(), { maximumFractionDigits: 20, useGrouping: false });
  campo.setAttribute('aria-label', t(compra ? 'Quantidade comprada de {0}' : ehSaldo ? 'Novo saldo de {0}' : 'Nova quantidade de {0}', item.nome));
  const previa = el('p', 'sub');
  previa.setAttribute('role', 'status');
  const salvar = el('button', 'salvar', t('Salvar'));
  const cancelar = botao(t('Cancelar'), '', () => { estado.editando = null; desenhar(); });
  const novo = () => {
    const n = (ehSaldo ? lerValor : lerQuantidade)(campo.value);
    return compra && n !== null ? Number((atual + n).toFixed(8)) : n;
  };
  const conferir = () => {
    const n = novo();
    salvar.disabled = n === null || n === atual;
    previa.textContent = n === null ? t(compra ? 'Digite quanto você comprou, por exemplo {0}' : 'Digite só o número, por exemplo {0}', fmt(compra ? 2.5 : 183.85, compra ? 1 : 2))
      : n === atual ? t(ehSaldo ? 'Saldo atual: {0}' : 'Quantidade atual: {0}', mostrar(item, n)) : t('De {0} para {1}', mostrar(item, atual), mostrar(item, n));
  };
  campo.oninput = conferir;
  conferir();
  const form = el('form', 'editar', el('div', 'campos', campo, salvar, cancelar), previa);
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (salvar.disabled) return;
    const n = novo();
    campo.disabled = salvar.disabled = cancelar.disabled = true;
    previa.textContent = t('Gravando na planilha…');
    try {
      await gravar(item, n, chave);
    } catch (erro) {
      campo.disabled = salvar.disabled = cancelar.disabled = false;
      previa.textContent = erro.message;
    }
  };
  return form;
}

// O que aparece embaixo do ativo: editar, formulário ou o resultado da última gravação.
function edicao(item, compra = false) {
  if (!item.origem || estado.oculto) return [];
  const chave = (compra ? 'compra ' : '') + chaveDe(item);
  if (estado.editando === chave) return [formQuantidade(item, chave, compra)];
  const abrir = botao(t(compra ? 'Registrar compra' : item.quantidade === null ? 'Editar saldo' : 'Editar quantidade'), 'acao', () => {
    estado.editando = chave;
    estado.gravado = null;
    desenhar();
    const campo = document.querySelector('.editar input');
    campo.focus();
    campo.select();
  });
  const g = estado.gravado;
  if (!g || g.chave !== chave) return [abrir];
  const aviso = el('span', 'sub', t('Gravado: {0} → {1}', mostrar(item, g.de), mostrar(item, g.para)));
  aviso.setAttribute('role', 'status');
  const desfazer = botao(t('Desfazer'), 'acao', async () => {
    desfazer.disabled = true;
    try {
      await gravar(item, g.de, chave);
    } catch (erro) {
      aviso.textContent = erro.message;
      desfazer.disabled = false;
    }
  });
  return [el('div', 'gravado', aviso, desfazer), abrir];
}

const simples = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toUpperCase();

// Ativos com o texto no ticker: primeiro o igual, depois os que começam com ele, depois os outros.
function buscar(texto) {
  const b = simples(texto);
  const ordem = (g) => (simples(g.nome) === b ? 0 : simples(g.nome).startsWith(b) ? 1 : 2);
  return agrupar(estado.dados.itens.filter((i) => simples(i.nome).includes(b)), 'nome').sort((x, y) => ordem(x) - ordem(y));
}

const rolarAte = (id) => $(id).scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
const noRecorte = (i) => estado.recorte.every(([chave, nome]) => i[chave] === nome);

// Mostra na lista só os ativos de um item da alocação, por exemplo uma classe numa instituição. `recorte` é uma lista de [coluna, valor].
function verAtivos(recorte) {
  estado.recorte = recorte;
  estado.busca = $('busca').value = '';
  estado.editando = estado.gravado = null;
  const grupos = agrupar(estado.dados.itens.filter(noRecorte), 'nome');
  estado.abertos = new Set(grupos.length === 1 ? [grupos[0].nome] : []);
  desenharLista();
  $('recorte').focus({ preventScroll: true });
  rolarAte('ativos');
}

function desenharRecorte(itens) {
  $('recorte').hidden = !estado.recorte;
  $('recorte').replaceChildren(...(estado.recorte ? [
    el('div', '', el('div', 'nome', estado.recorte.map(([, nome]) => termo(t(nome))).join(' · ')), el('div', 'sub', valor(soma(itens)))),
    botao(t('Ver todos'), 'acao', () => {
      estado.recorte = estado.editando = estado.gravado = null;
      estado.abertos.clear();
      desenharLista();
    })] : []));
}

// Durante a busca, vale a carteira toda: os filtros de país e de grupo somem. Com um recorte da alocação, também.
function desenharLista() {
  const busca = estado.busca.trim();
  // O recorte acaba se nenhum ativo couber mais nele.
  if (estado.recorte && !estado.dados.itens.some(noRecorte)) estado.recorte = null;
  const { recorte } = estado;
  const visao = busca || recorte ? 'nome' : estado.visao;
  $('busca').placeholder = t('Buscar pelo ticker, por exemplo {0}', 'VT');
  $('filtro').hidden = $('visoes').parentElement.hidden = Boolean(busca || recorte);
  const itens = estado.dados.itens.filter((i) => recorte ? noRecorte(i) : busca || estado.pais === 'Tudo' || i.pais === estado.pais);
  desenharRecorte(itens);
  const total = soma(itens);
  const grupos = busca ? buscar(busca) : agrupar(itens, visao);
  const maior = Math.max(0, ...grupos.map((g) => g.total));
  if (busca && !grupos.length) {
    $('lista').replaceChildren(el('p', 'sub bloco', t('Nenhum ativo com “{0}” no ticker', busca)));
    return;
  }
  $('lista').replaceChildren(...grupos.map((g) => {
    const aberto = estado.abertos.has(g.nome);
    const cab = el('button', 'cab',
      linha(visao === 'nome' ? g.nome : visao === 'instituicao' ? comIcone(g.nome, t(g.nome)) : termo(t(g.nome)), pct(parte(g.total, total)), 'nome'),
      barra(g.itens, maior),
      linha(visao === 'nome' ? termo(g.itens[0].descricao)
        : t(g.itens.length === 1 ? '{0} posição' : '{0} posições', g.itens.length),
        valor(g.total), 'sub'));
    cab.type = 'button';
    cab.setAttribute('aria-expanded', aberto);
    cab.onclick = () => { aberto ? estado.abertos.delete(g.nome) : estado.abertos.add(g.nome); desenhar(); };
    const grupo = el('div', 'grupo', cab);
    if (aberto) {
      grupo.append(el('div', 'itens', ...[...g.itens].sort((a, b) => (b.cad || 0) - (a.cad || 0)).map((i) => {
        const detalhe = i.quantidade === null || i.preco === null ? ''
          : el('span', '', (estado.oculto ? '••••' : qtd(i.quantidade)) + ' × ' + dinheiro(i.preco, i.moeda, 2) + ' ', variacao(i.dia));
        const conta = ['Brasil', 'Previdência', 'Sem informação'].includes(i.conta) ? '' : i.conta;
        const instituicao = ![i.nome, 'Sem informação'].includes(i.instituicao) && i.instituicao;
        // Por ativo, o cabeçalho do grupo já traz o ticker e a descrição.
        const porAtivo = visao === 'nome';
        const nome = porAtivo ? [instituicao || i.nome, conta].filter(Boolean).join(' · ') : i.nome;
        const sobre = porAtivo ? '' : [termo(i.descricao), conta, visao !== 'instituicao' && instituicao].filter(Boolean).join(' · ');
        const fatia = pct(parte(i.cad || 0, total), 2);
        return el('div', 'item', linha(visao === 'instituicao' ? nome : comIcone(i.instituicao, nome), valor(i.cad), 'nome'),
          ...(sobre && detalhe ? [el('div', 'sub', sobre)] : []), linha(detalhe || sobre, fatia, 'sub'), ...edicao(i));
      })));
    }
    return grupo;
  }));
}

// Classes da coluna Class da aba Aggregate, da maior para a menor, com o traço do alvo.
function desenharAlocacao(itens, total) {
  const alvos = new Map(estado.dados.metas.map((m) => [m.classe, m.alvo]));
  const classes = [...new Set([...alvos.keys(), ...itens.map((i) => i.classe)])].map((nome) => {
    const soClasse = soma(itens.filter((i) => i.classe === nome));
    return { nome, total: soClasse, atual: parte(soClasse, total), alvo: alvos.get(nome) ?? null };
  }).sort((a, b) => b.total - a.total);
  const escala = Math.max(...classes.flatMap((c) => [c.atual, c.alvo || 0])) * 1.02;
  $('alocacao').replaceChildren(...classes.map((c) => {
    const i = el('i', 'destaque');
    i.style.width = parte(c.atual, escala) * 100 + '%';
    const trilho = el('div', 'trilho', i);
    if (c.alvo !== null) {
      const traco = el('span', 'alvo');
      traco.style.left = parte(c.alvo, escala) * 100 + '%';
      trilho.append(traco);
    }
    const fatia = el('div', 'fatia',
      el('div', '', el('div', 'nome', termo(c.nome)), el('div', 'sub', valor(c.total))),
      trilho,
      el('div', '', el('div', 'nome', pct(c.atual)), el('div', 'sub', c.alvo === null ? t('sem alvo') : t('alvo {0}', pct(c.alvo)))));
    fatia.dataset.dica = termo(c.nome) + '\n' + valor(c.total) + ' · ' + pct(c.atual) +
      (c.alvo === null ? '' : '\n' + t('Alvo: {0}', valor(c.alvo * total) + ' · ' + pct(c.alvo)));
    return fatia;
  }));
}

// Partes da rosca na visão escolhida. A cor segue a ordem alfabética (ou a de TIPOS), não o valor,
// para não trocar quando os preços mudam. São 8 cores: passando disso, as menores viram "Outros".
function partesDe(itens, chave) {
  const grupos = agrupar(itens, chave).filter((g) => g.total > 0);
  const resto = grupos.length > 8 ? grupos.splice(7).flatMap((g) => g.itens) : [];
  const porNivel = chave === 'volatilidade' || chave === 'liquidez';
  const ordem = chave === 'quadro' ? TIPOS : porNivel ? [...NIVEIS, 'Sem informação'] : grupos.map((g) => g.nome).sort((a, b) => a.localeCompare(b, 'pt'));
  const partes = grupos.map((g) => ({ ...g, cor: chave === 'volatilidade' ? COR_VOLATILIDADE[g.nome] || 0 : ordem.indexOf(g.nome) + 1, dentro: chave === 'quadro' || chave === 'classe' ? 'instituicao' : porNivel ? 'classe' : 'quadro' }));
  return resto.length ? [...partes, { nome: 'Outros', itens: resto, total: soma(resto), cor: 0, dentro: chave }] : partes;
}

// Valor em dinheiro. Igual à quantidade, mas em português "1.000" é mil.
function lerValor(texto) {
  const n = texto.replace(/\s/g, '');
  return lerQuantidade(Idioma.atual === 'pt' && /^\d{1,3}(\.\d{3})+$/.test(n) ? n.replace(/\./g, '') : n);
}

// Divide `cad` na proporção da aba Invest sem passar do que falta para o alvo de cada classe.
// O que uma classe não usa vai para as outras; `sobra` é o que resta com todas no alvo.
function dividirAporte(aportes, cad) {
  const limites = new Map(estado.dados.metas.map((m) => [m.classe, m.diferenca]));
  const partes = aportes.map((a) => ({ ...a, limite: limites.get(a.classe) ?? Infinity, cad: 0, cheia: false }));
  let sobra = cad;
  for (;;) {
    const abertas = partes.filter((p) => !p.cheia);
    const pesos = abertas.reduce((s, p) => s + p.parte, 0);
    const cheias = abertas.filter((p) => sobra * p.parte / pesos >= p.limite);
    if (!cheias.length) {
      abertas.forEach((p) => { p.cad = sobra * p.parte / pesos; });
      return { partes, sobra: abertas.length ? 0 : sobra };
    }
    cheias.forEach((p) => { p.cheia = true; p.cad = Math.max(0, p.limite); });
    sobra -= soma(cheias);
  }
}

// Ativos da classe que já estão na carteira, com quanto `cad` compra de cada um, se for tudo nele.
function opcoesDe(classe, cad) {
  const itens = estado.dados.itens.filter((i) => i.classe === classe && i.quantidade !== null && i.preco);
  const texto = cad ? t('Ativos que você já tem nesta classe, e quanto {0} compram de cada um', valorVisivel(cad)) : t('Ativos que você já tem nesta classe');
  return el('div', 'opcoesClasse', el('p', 'sub', texto), ...agrupar(itens, 'nome').map((g) => {
    const i = g.itens[0];
    const unidades = (cad || 0) * estado.dados.taxas[i.moeda] / i.preco;
    const aberto = estado.opcao === g.nome;
    const cab = el('button', 'ativo',
      linha(g.nome, cad ? '≈ ' + unidades.toLocaleString(Idioma.local(), unidades < 1 ? { maximumSignificantDigits: 3 } : { maximumFractionDigits: 2 }) : '', 'nome'),
      linha(termo(i.descricao), dinheiro(i.preco, i.moeda, 2) + (typeof i.mer === 'number' && i.mer ? ' · MER ' + pct(i.mer / 100, 2) : ''), 'sub'));
    cab.type = 'button';
    cab.setAttribute('aria-expanded', aberto);
    cab.onclick = () => { estado.opcao = aberto ? null : g.nome; estado.editando = estado.gravado = null; desenharAportes(); focar('.ativo[data-nome="' + CSS.escape(g.nome) + '"]'); };
    cab.dataset.nome = g.nome;
    return el('div', '', cab, ...(aberto ? g.itens.map((x) => el('div', 'onde',
      linha(comIcone(x.instituicao, [x.instituicao, x.conta].filter((c) => !['Brasil', 'Sem informação'].includes(c)).join(' · ') || t('Sem informação')),
        t('tem {0}', estado.oculto ? '••••' : qtd(x.quantidade))), ...edicao(x, true))) : []));
  }));
}
const valorVisivel = (cad) => dinheiro(cad * estado.dados.taxas[estado.moeda], estado.moeda);
const focar = (seletor) => { const e = $('aportes').querySelector(seletor); if (e) e.focus({ preventScroll: true }); };

// Como dividir o próximo investimento. A largura toda da barra é 100%.
function desenharAportes() {
  const { aportes } = estado.dados;
  $('investir').hidden = !aportes.length;
  $('quantia').value = estado.quantia;
  $('rotuloQuantia').textContent = t('Quanto você tem para investir, em {0}', estado.moeda);
  const n = lerValor(estado.quantia);
  const taxa = estado.dados.taxas[estado.moeda];
  const { partes, sobra } = n ? dividirAporte(aportes, n / taxa) : { partes: aportes, sobra: 0 };
  $('avisoQuantia').textContent = n === null && estado.quantia.trim() ? t('Digite só o número, por exemplo {0}', fmt(1000, 0))
    : sobra * taxa >= 0.5 ? t('Todas chegam ao alvo e sobram {0}.', dinheiro(sobra * taxa, estado.moeda)) : '';
  $('aportes').replaceChildren(...partes.map((a) => {
    const fracao = n ? a.cad * taxa / n : a.parte;
    const i = el('i', 'destaque');
    i.style.width = Math.min(1, fracao) * 100 + '%';
    const aberta = estado.aporte === a.classe;
    const cab = el('button', 'fatia',
      el('div', '', el('div', 'nome', termo(a.classe)), el('div', 'sub', a.cheia ? t('chega ao alvo') : a.falta === null ? '' : t('{0} abaixo do alvo', pct(a.falta)))),
      el('div', 'trilho', i),
      el('div', '', el('div', 'nome', n === null ? '' : dinheiro(n && a.cad * taxa, estado.moeda)), el('div', 'sub', pct(fracao))));
    cab.type = 'button';
    cab.setAttribute('aria-expanded', aberta);
    cab.dataset.nome = a.classe;
    cab.onclick = () => {
      estado.aporte = aberta ? null : a.classe;
      estado.opcao = estado.editando = estado.gravado = null;
      desenharAportes();
      focar('.fatia[data-nome="' + CSS.escape(a.classe) + '"]');
    };
    return aberta ? el('div', '', cab, opcoesDe(a.classe, n && a.cad)) : cab;
  }));
}

function desenharRosca(itens, total) {
  const svg = (tag, attrs) => {
    const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.entries(attrs).forEach(([k, v]) => e.setAttribute(k, v));
    return e;
  };
  const nomeDe = (p) => termo(t(p.nome));
  const partes = partesDe(itens, estado.quadro);
  const aberta = partes.find((p) => p.nome === estado.parte);
  const abrir = (p, k) => {
    estado.parte = p === aberta ? null : p.nome;
    desenhar();
    $('rosca').querySelectorAll('.parte')[k].focus({ preventScroll: true });
  };

  // Na visão por instituição, o ícone fica ao lado da fatia e substitui a bolinha de cor da legenda.
  const icones = estado.quadro === 'instituicao' && partes.some((p) => srcIcone(p.nome));
  const [raio, lado, folga] = [91, 15, 3.8]; // folga: distância mínima entre ícones, em % da volta
  const meio = icones ? 100 : 90;
  const ordenadas = [...partes].sort((a, b) => (a.cor || 9) - (b.cor || 9));
  const posicoes = new Map();
  if (icones) {
    let antes = 0;
    ordenadas.forEach((p) => {
      const tam = parte(p.total, total) * 100;
      if (srcIcone(p.nome)) posicoes.set(p, antes + tam / 2);
      antes += tam;
    });
    const nomes = [...posicoes.keys()];
    for (let volta = 0; volta < 30; volta++) {
      nomes.slice(1).forEach((p, k) => {
        const falta = folga - (posicoes.get(p) - posicoes.get(nomes[k]));
        if (falta <= 0) return;
        posicoes.set(nomes[k], posicoes.get(nomes[k]) - falta / 2);
        posicoes.set(p, posicoes.get(p) + falta / 2);
      });
    }
  }
  const s = svg('svg', { viewBox: `0 0 ${meio * 2} ${meio * 2}`, 'aria-hidden': 'true' });
  let inicio = 0;
  ordenadas.forEach((p) => {
    const tam = parte(p.total, total) * 100;
    const arco = svg('circle', { cx: meio, cy: meio, r: icones ? 68 : 74, pathLength: 100, class: 'c' + p.cor + (aberta && p !== aberta ? ' apagado' : ''),
      'stroke-dasharray': Math.max(0.3, tam - 0.5) + ' 100', 'stroke-dashoffset': -inicio, transform: `rotate(-90 ${meio} ${meio})` });
    const cor = icones && estado.dados.cores.get(p.nome);
    if (cor) {
      arco.classList.add('daMarca');
      arco.style.setProperty('--marca', cor);
    }
    const marcas = [arco];
    if (posicoes.has(p)) {
      const angulo = (posicoes.get(p) / 100) * 2 * Math.PI;
      const pos = { x: meio + raio * Math.sin(angulo) - lado / 2, y: meio - raio * Math.cos(angulo) - lado / 2, width: lado, height: lado };
      const apagado = aberta && p !== aberta ? ' apagado' : '';
      marcas.push(svg('image', { ...pos, href: srcIcone(p.nome), class: 'marca' + apagado }), svg('rect', { ...pos, rx: 3, class: 'moldura' + apagado }));
    }
    marcas.forEach((m) => {
      m.dataset.dica = nomeDe(p) + '\n' + valor(p.total) + ' · ' + pct(parte(p.total, total));
      m.onclick = () => abrir(p, partes.indexOf(p));
    });
    s.append(...marcas);
    inicio += tam;
  });
  const centro = el('div', 'centro', el('div', 'nome', aberta ? pct(parte(aberta.total, total)) : valor(total)),
    el('div', 'sub', aberta ? nomeDe(aberta) : t('Total')));

  const lista = el('div', '', ...partes.map((p, k) => {
    const cab = el('button', 'parte', icones && srcIcone(p.nome) ? icone(p.nome) : el('span', 'ponto c' + p.cor), el('span', '', nomeDe(p)),
      el('span', '', valor(p.total)), el('span', 'nome', pct(parte(p.total, total))));
    cab.type = 'button';
    cab.setAttribute('aria-expanded', p === aberta);
    cab.onclick = () => abrir(p, k);
    if (p !== aberta) return cab;
    return el('div', '', cab, el('div', 'dentro',
      ...agrupar(p.itens, p.dentro).filter((g) => g.total > 0)
        .map((g) => {
          const b = el('button', 'linha ir', el('span', '', p.dentro === 'instituicao' ? comIcone(g.nome, nomeDe(g)) : nomeDe(g)),
            el('span', '', valor(g.total) + ' · ' + pct(parte(g.total, p.total))));
          b.type = 'button';
          // Em "Outros", cada linha já é um grupo inteiro da visão.
          b.onclick = () => verAtivos(p.dentro === estado.quadro ? [[p.dentro, g.nome]] : [[estado.quadro, p.nome], [p.dentro, g.nome]]);
          return b;
        })));
  }));
  $('rosca').replaceChildren(el('div', 'anel' + (icones ? ' fino' : ''), s, centro), lista);
  lista.classList.toggle('comMarcas', icones);
}

// Anos até `meta`, com aporte a cada duas semanas (26 por ano), como o NPER da aba Time Progress. null = nunca chega.
function anosAte(meta, inicial, aporte, taxa) {
  if (inicial >= meta) return 0;
  const i = taxa / 26;
  const n = i ? Math.log((meta * i + aporte) / (inicial * i + aporte)) / Math.log(1 + i) : (meta - inicial) / aporte;
  return isFinite(n) ? n / 26 : null;
}

// Tempo por extenso, mês previsto e idade no fim desse mês (null sem data de nascimento).
function previsao(anos, nascimento) {
  const meses = Math.max(1, Math.round(anos * 12));
  const unidade = (n, unit) => n.toLocaleString(Idioma.local(), { style: 'unit', unit, unitDisplay: 'long' });
  const hoje = new Date();
  const fim = new Date(hoje.getFullYear(), hoje.getMonth() + meses, 1);
  return {
    tempo: new Intl.ListFormat(Idioma.local()).format(
      [Math.floor(meses / 12) && unidade(Math.floor(meses / 12), 'year'), meses % 12 && unidade(meses % 12, 'month')].filter(Boolean)),
    quando: fim.toLocaleDateString(Idioma.local(), { month: 'long', year: 'numeric' }),
    idade: nascimento ? fim.getFullYear() - nascimento.getFullYear() - (fim.getMonth() < nascimento.getMonth() ? 1 : 0) : null,
  };
}

// Resumo do topo: sempre com os valores da planilha, sem o que estiver sendo simulado.
function resumoAposentadoria(total) {
  const { plano } = estado.dados;
  if (!plano) return [];
  const anos = anosAte(plano.meta, total, plano.aporte, plano.taxa);
  if (anos === null || anos > 100) return [];
  if (anos === 0) return [linha(t('Aposentadoria'), t('Você já chegou à meta'), 'nome aposenta')];
  const { tempo, quando, idade } = previsao(anos, plano.nascimento);
  return [linha(t('Aposentadoria'), tempo, 'nome aposenta'), linha('', idade === null ? quando : t('{0}, {1} anos', quando, idade), 'sub')];
}

function desenharAposentadoria(total) {
  const { plano } = estado.dados;
  $('aposentar').hidden = !plano;
  if (!plano) return;
  const s = estado.simulado;
  const texto = (n) => n.toLocaleString(Idioma.local(), { maximumFractionDigits: 4, useGrouping: false });
  $('aporteQuinzenal').value = s.aporte ?? texto(plano.aporte);
  $('rendimento').value = s.taxa ?? texto(plano.taxa * 100);
  const aporte = lerValor($('aporteQuinzenal').value);
  const taxa = lerQuantidade($('rendimento').value);
  const valido = aporte !== null && taxa !== null && taxa <= 100;
  const anos = valido ? anosAte(plano.meta, total, aporte, taxa / 100) : null;
  const linhas = [];
  if (!valido) linhas.push(el('p', 'sub', t('Digite só números, por exemplo {0} e {1}', fmt(1000, 0), fmt(5.5, 1))));
  else if (anos === 0) linhas.push(el('div', 'prazo', t('Você já chegou à meta')));
  else if (anos === null || anos > 100) linhas.push(el('div', 'prazo', t('Assim a meta fica a mais de 100 anos')));
  else {
    const { tempo, quando, idade } = previsao(anos, plano.nascimento);
    linhas.push(el('div', 'prazo', tempo), el('p', 'sub', idade !== null ? t('Por volta de {0}, com {1} anos', quando, idade) : t('Por volta de {0}', quando)));
  }
  linhas.push(el('p', 'sub', t('Meta de {0}: retirando {1} por ano, cobre {2} por mês', valor(plano.meta), pct(plano.retirada), valor(plano.meta * plano.retirada / 12))));
  if (s.aporte !== undefined || s.taxa !== undefined) {
    linhas.push(botao(t('Voltar aos valores da planilha'), 'acao', () => { estado.simulado = {}; desenharAposentadoria(total); }));
  }
  $('prazo').replaceChildren(...linhas);
}

// Caixinha com o valor, para tudo que tem data-dica: ao passar o mouse ou ao tocar.
function mostrarDica(e) {
  const alvo = e.target.isConnected && e.target.closest('[data-dica]');
  const d = $('dica');
  d.hidden = !alvo;
  if (!alvo) return;
  const [nome, ...linhas] = alvo.dataset.dica.split('\n');
  d.replaceChildren(el('div', 'nome', nome), ...linhas.map((l) => el('div', '', l)));
  const acima = e.clientY - d.offsetHeight - 14;
  d.style.left = Math.max(8, Math.min(e.clientX - d.offsetWidth / 2, document.documentElement.clientWidth - d.offsetWidth - 8)) + 'px';
  d.style.top = (acima < 8 ? e.clientY + 20 : acima) + 'px';
}

// Quanto do objetivo de investimentos já foi alcançado.
function progresso(total, objetivo) {
  const i = el('i', 'destaque');
  i.style.width = Math.min(1, total / objetivo) * 100 + '%';
  return [linha(t('Objetivo de investimentos'), pct(total / objetivo), 'nome'), el('div', 'trilho', i),
    linha(t('Faltam {0}', valor(Math.max(0, objetivo - total))), valor(objetivo), 'sub')];
}

function desenhar() {
  $('dica').hidden = true;
  const { itens, bens, objetivo, avisos } = estado.dados;
  const total = soma(itens);
  $('conteudo').hidden = false;
  $('total').textContent = valor(total);
  // O resumo do topo leva até a seção Aposentadoria, quando ela existe.
  const resumo = [...(objetivo ? progresso(total, objetivo) : []), ...resumoAposentadoria(total)];
  const atalho = botao('', 'atalho', () => rolarAte('aposentar'));
  atalho.append(...resumo);
  $('meta').replaceChildren(...(resumo.length && estado.dados.plano ? [atalho] : resumo));
  $('resumo').textContent = ''; // só para carregamento, login e erros

  const semValor = itens.filter((i) => i.cad === null).map((i) => i.nome);
  $('avisos').replaceChildren(...avisos.concat(semValor.length ? [['Fora do total, sem valor na planilha: {0}', semValor.join(', ')]] : [])
    .map((a) => el('p', 'aviso', t(...a))));

  botoes('moedas', [['CAD', 'CAD'], ['USD', 'USD'], ['BRL', 'BRL']], 'moeda');
  botoes('filtro', [['Tudo', 'Tudo'], ['Canadá', 'Canadá'], ['Brasil', 'Brasil']], 'pais');
  botoes('visoes', VISOES, 'visao');

  $('paises').replaceChildren(el('div', 'bloco', barra(itens, total), ...PAISES.map(([pais, , emoji]) => {
    const v = soma(itens.filter((i) => i.pais === pais));
    const bandeira = el('span', 'bandeira', emoji);
    bandeira.setAttribute('role', 'img');
    bandeira.setAttribute('aria-label', t(pais));
    bandeira.title = t(pais);
    return el('div', 'pais', bandeira, el('span', '', valor(v) + ' · ' + pct(parte(v, total))));
  })));

  const quadros = QUADROS.filter(([k]) => !OPCIONAIS[k] || estado.dados[OPCIONAIS[k]]);
  if (!quadros.some(([k]) => k === estado.quadro)) estado.quadro = 'classe';
  botoes('quadros', quadros, 'quadro');
  mostrarAba();
  $('alocacao').hidden = estado.quadro !== 'alvo';
  $('rosca').hidden = estado.quadro === 'alvo';
  if (estado.quadro === 'alvo') desenharAlocacao(itens, total);
  else desenharRosca(itens, total);
  desenharAportes();
  desenharAposentadoria(total);
  desenharLista();
  desenharEvolucao();
  desenharHipoteca();

  const patrimonio = el('div', 'bloco', el('div', 'nome', t('Patrimônio')), linha(t('Investimentos'), valor(total)),
    ...bens.map((b) => linha(t('{0} (sua parte)', termo(b.nome)), valor(b.cad))),
    linha(t('Total'), valor(total + soma(bens)), 'nome'));

  const { taxas, dolarReal } = estado.dados;
  // Ativos com quantidade: ficam fora contas, poupança e previdência. O mesmo ativo em duas contas são duas posições.
  const posicoes = itens.filter((i) => i.quantidade > 0);
  const contagem = el('div', 'bloco', el('div', 'nome', t('Ativos na carteira')),
    linha(t('Ativos diferentes'), fmt(new Set(posicoes.map((i) => i.nome)).size, 0)),
    linha(t('Posições em todas as contas'), fmt(posicoes.length, 0)));

  $('extras').replaceChildren(patrimonio, contagem, el('div', 'bloco', el('div', 'nome', t('Conversão de moeda')),
    linha('1 USD → CAD', dinheiro(1 / taxas.USD, 'CAD', 4)),
    linha('1 USD → BRL', dinheiro(dolarReal, 'BRL', 4)),
    linha('1 CAD → BRL', dinheiro(taxas.BRL, 'BRL', 4))));

  // MER ponderado pelo valor de cada ETF. BTC e ETH têm MER zero na planilha e ficam fora da média.
  const comMer = itens.filter((i) => i.cad && typeof i.mer === 'number' && i.mer > 0);
  if (comMer.length) {
    const custo = comMer.reduce((s, i) => s + i.cad * i.mer / 100, 0);
    $('extras').append(el('div', 'bloco', el('div', 'nome', 'ETFs'),
      linha(t('Número de ETFs'), fmt(new Set(comMer.map((i) => i.nome)).size, 0)),
      linha(t('MER médio'), pct(custo / soma(comMer), 2)),
      linha(t('Custo aproximado por ano'), valor(custo))));
  }
}

// `partes` é a chave do texto e os valores dele, como em t().
function mostrarErro(partes) {
  estado.erro = partes;
  $('resumo').textContent = t('Não consegui ler a planilha');
  $('avisos').replaceChildren(el('p', 'aviso', t(...partes)));
}

function pedirLogin(mensagem) {
  estado.login = mensagem;
  document.querySelector('main').dataset.tela = 'investimentos'; // o login aparece no lugar dos investimentos
  $('telas').hidden = true;
  $('total').textContent = '';
  $('meta').replaceChildren();
  $('resumo').textContent = t(mensagem);
  $('avisos').replaceChildren();
  $('conteudo').hidden = $('ocultar').hidden = $('atualizar').hidden = true;
  $('moedas').replaceChildren();
  $('entrar').hidden = false;
}

async function carregar() {
  const token = Login.token();
  if (!token) return Login.jaEntrou() ? Login.entrar(true) : pedirLogin('Entre para ver as suas finanças.');
  $('atualizar').disabled = true;
  $('atualizar').textContent = t('Lendo…');
  mostrarTela();
  // Os gastos só são lidos quando a aba deles está aberta; senão, na próxima vez que ela abrir.
  const gastos = estado.tela === 'gastos' ? carregarGastos(token) : estado.gastos = null;
  try {
    const dados = await lerCarteira(token);
    if (!Login.token()) return; // o acesso venceu enquanto lia, e a tela já pede login
    estado.dados = dados;
    estado.login = estado.erro = null;
    estado.foto = fotoDe(estado.dados);
    desenhar();
    if (estado.tela === 'gastos' && estado.gastos) desenharGastos(); // agora com os ícones dos bancos
    buscarHistorico(token);
    buscarHipoteca(token);
    await gastos;
  } catch (e) {
    if (e.status === 401) { Login.esquecer(); return pedirLogin('Seu acesso expirou. Entre de novo.'); }
    if (e.status === 403 || e.status === 404) { Login.esquecer(); pedirLogin('Não consegui ler a planilha'); }
    mostrarErro(e.partes || [e.message]);
  } finally {
    $('atualizar').disabled = false;
    $('atualizar').textContent = t('Atualizar');
  }
}

document.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') mostrarDica(e); });
document.addEventListener('click', mostrarDica);
document.addEventListener('scroll', () => { $('dica').hidden = true; }, { passive: true });
document.documentElement.addEventListener('pointerleave', () => { $('dica').hidden = true; });

$('atualizar').onclick = carregar;
$('tema').onclick = Tema.trocar;
$('idioma').onclick = () => {
  Idioma.trocar();
  Idioma.aplicar();
  $('ocultar').textContent = t(estado.oculto ? 'Mostrar' : 'Ocultar');
  if (!$('telas').hidden) mostrarTela();
  if (estado.dados) desenhar();
  if (estado.login) pedirLogin(estado.login);
  if (estado.erro) mostrarErro(estado.erro);
};
$('quantia').oninput = () => { estado.quantia = $('quantia').value; desenharAportes(); };
$('busca').oninput = () => {
  estado.busca = $('busca').value;
  estado.recorte = null;
  estado.editando = estado.gravado = null;
  // Já abre o ativo quando só sobra um ou o ticker está completo.
  const achados = estado.busca.trim() ? buscar(estado.busca) : [];
  const abrir = achados.length === 1 ? achados : achados.filter((g) => simples(g.nome) === simples(estado.busca));
  estado.abertos = new Set(abrir.map((g) => g.nome));
  desenharLista();
};
[['aporteQuinzenal', 'aporte'], ['rendimento', 'taxa']].forEach(([id, chave]) => {
  $(id).oninput = () => { estado.simulado[chave] = $(id).value; desenharAposentadoria(soma(estado.dados.itens)); };
});
$('quadros').addEventListener('scroll', bordasDoMenu, { passive: true });
addEventListener('resize', () => { bordasDoMenu(); if (estado.dados) desenharEvolucao(); });
$('entrar').onclick = () => Login.entrar(false);
$('ocultar').onclick = () => {
  estado.oculto = !estado.oculto;
  $('ocultar').textContent = t(estado.oculto ? 'Mostrar' : 'Ocultar');
  if (estado.dados) desenhar();
  if (estado.tela === 'gastos') desenharGastos();
};

Idioma.aplicar();
if (!CONFIG.cliente) mostrarErro(['Falta configurar o login do Google.']);
else if (Login.receber() === 'erro') pedirLogin('Entre para ver as suas finanças.');
else carregar();
