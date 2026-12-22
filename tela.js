const VISOES = [['classe', 'Classe'], ['tipo', 'Tipo'], ['instituicao', 'Instituição'], ['nome', 'Ativo'], ['moeda', 'Moeda']];
const PAISES = [['Canadá', 'canada'], ['Brasil', 'brasil']];
const estado = { dados: null, visao: 'tipo', pais: 'Tudo', moeda: 'CAD', abertos: new Set(), oculto: false };
const $ = (id) => document.getElementById(id);

const fmt = (n, casas) => n.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });
const pct = (n, casas = 1) => fmt(n * 100, casas) + '%';
// Recebe CAD e mostra na moeda escolhida.
const valor = (cad) => cad === null ? 'sem valor' : estado.oculto ? '••••'
  : estado.moeda + ' ' + fmt(cad * estado.dados.taxas[estado.moeda], 0);
const soma = (lista) => lista.reduce((s, i) => s + (i.cad || 0), 0);
const parte = (a, b) => (b ? a / b : 0);

function el(tag, classe, ...filhos) {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  e.append(...filhos);
  return e;
}
const linha = (esq, dir, classe = '') => el('div', 'linha ' + classe, el('span', '', esq), el('span', '', dir));

// Barra dividida entre Canadá e Brasil; `escala` é o valor que ocupa a largura toda.
function barra(itens, escala) {
  const t = el('div', 'trilho');
  PAISES.forEach(([pais, classe]) => {
    const v = soma(itens.filter((i) => i.pais === pais));
    if (v <= 0) return;
    const i = el('i', classe);
    i.style.width = parte(v, escala) * 100 + '%';
    i.title = pais + ': ' + valor(v);
    t.append(i);
  });
  return t;
}

function botoes(id, opcoes, chave) {
  $(id).replaceChildren(...opcoes.map(([k, rotulo]) => {
    const b = el('button', '', rotulo);
    b.type = 'button';
    b.setAttribute('aria-pressed', estado[chave] === k);
    b.onclick = () => {
      estado[chave] = k;
      if (chave !== 'moeda') estado.abertos.clear();
      desenhar();
    };
    return b;
  }));
}

function agrupar(itens, chave) {
  const m = new Map();
  itens.forEach((i) => m.set(i[chave], [...(m.get(i[chave]) || []), i]));
  return [...m].map(([nome, its]) => ({ nome, itens: its, total: soma(its) })).sort((a, b) => b.total - a.total);
}

function desenharLista() {
  const itens = estado.dados.itens.filter((i) => estado.pais === 'Tudo' || i.pais === estado.pais);
  const total = soma(itens);
  const grupos = agrupar(itens, estado.visao);
  const maior = grupos.length ? grupos[0].total : 0;
  $('lista').replaceChildren(...grupos.map((g) => {
    const aberto = estado.abertos.has(g.nome);
    const cab = el('button', 'cab',
      linha(g.nome, pct(parte(g.total, total)), 'nome'),
      barra(g.itens, maior),
      linha(estado.visao === 'nome' ? g.itens[0].descricao : g.itens.length + (g.itens.length === 1 ? ' posição' : ' posições'),
        valor(g.total), 'sub'));
    cab.type = 'button';
    cab.setAttribute('aria-expanded', aberto);
    cab.onclick = () => { aberto ? estado.abertos.delete(g.nome) : estado.abertos.add(g.nome); desenhar(); };
    const grupo = el('div', 'grupo', cab);
    if (aberto) {
      grupo.append(el('div', 'itens', ...[...g.itens].sort((a, b) => (b.cad || 0) - (a.cad || 0)).map((i) => {
        const detalhe = i.quantidade === null || i.preco === null ? i.descricao
          : (estado.oculto ? '••••' : i.quantidade.toLocaleString('pt-BR', { maximumFractionDigits: 6 })) +
            ' × ' + i.moeda + ' ' + fmt(i.preco, 2);
        const nome = [i.nome, 'Sem informação'].includes(i.instituicao) ? i.nome : i.nome + ' · ' + i.instituicao;
        return el('div', 'item', linha(nome, valor(i.cad)), linha(detalhe, pct(parte(i.cad || 0, total), 2), 'sub'));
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
    const i = el('i', 'canada');
    i.style.width = parte(c.atual, escala) * 100 + '%';
    const trilho = el('div', 'trilho', i);
    if (c.alvo !== null) {
      const traco = el('span', 'alvo');
      traco.style.left = parte(c.alvo, escala) * 100 + '%';
      trilho.append(traco);
    }
    return el('div', 'fatia',
      el('div', '', el('div', 'nome', c.nome), el('div', 'sub', valor(c.total))),
      trilho,
      el('div', '', el('div', 'nome', pct(c.atual)), el('div', 'sub', c.alvo === null ? 'sem alvo' : 'alvo ' + pct(c.alvo))));
  }));
}

function desenhar() {
  const { itens, bens, objetivo, avisos } = estado.dados;
  const total = soma(itens);
  $('conteudo').hidden = false;
  $('ocultar').textContent = estado.oculto ? 'Mostrar' : 'Ocultar';
  $('total').textContent = valor(total);
  const comMer = itens.filter((i) => typeof i.mer === 'number' && i.cad);
  const custo = comMer.reduce((s, i) => s + i.cad * i.mer / 100, 0);
  $('resumo').textContent = 'ETFs: MER médio ' + pct(parte(custo, soma(comMer)), 2) + ', cerca de ' + valor(custo) + ' por ano';

  const semValor = itens.filter((i) => i.cad === null).map((i) => i.nome);
  $('avisos').replaceChildren(...avisos.concat(semValor.length ? ['Fora do total, sem valor na planilha: ' + semValor.join(', ')] : [])
    .map((a) => el('p', 'aviso', a)));

  botoes('moedas', [['CAD', 'CAD'], ['USD', 'USD'], ['BRL', 'BRL']], 'moeda');
  botoes('filtro', [['Tudo', 'Tudo'], ['Canadá', 'Canadá'], ['Brasil', 'Brasil']], 'pais');
  botoes('visoes', VISOES, 'visao');

  $('paises').replaceChildren(el('div', 'bloco', barra(itens, total), ...PAISES.map(([pais, classe]) => {
    const v = soma(itens.filter((i) => i.pais === pais));
    return linha(el('span', '', el('span', 'ponto ' + classe), pais), valor(v) + ' · ' + pct(parte(v, total)));
  })));

  desenharAlocacao(itens, total);
  desenharLista();

  const blocos = [el('div', 'bloco', linha('Investimentos', valor(total)),
    ...bens.map((b) => linha(b.nome + ' (sua parte)', valor(b.cad))),
    linha('Total', valor(total + soma(bens)), 'nome'))];
  if (objetivo) {
    const t = el('div', 'trilho');
    const i = el('i', 'canada');
    i.style.width = Math.min(1, total / objetivo) * 100 + '%';
    t.append(i);
    blocos.push(el('div', 'bloco', linha('Objetivo de investimentos', pct(total / objetivo), 'nome'), t,
      linha('Faltam ' + valor(Math.max(0, objetivo - total)), valor(objetivo), 'sub')));
  }
  $('patrimonio').replaceChildren(...blocos);
}

function mostrarErro(mensagem) {
  $('resumo').textContent = 'Não consegui ler a planilha';
  $('avisos').replaceChildren(el('p', 'aviso', mensagem));
}

function pedirLogin(mensagem) {
  $('total').textContent = '';
  $('resumo').textContent = mensagem;
  $('avisos').replaceChildren();
  $('conteudo').hidden = $('ocultar').hidden = $('atualizar').hidden = true;
  $('moedas').replaceChildren();
  $('entrar').hidden = false;
}

async function carregar() {
  const token = Login.token();
  if (!token) return Login.jaEntrou() ? Login.entrar(true) : pedirLogin('Entre para ver a sua carteira.');
  $('atualizar').disabled = true;
  $('atualizar').textContent = 'Lendo…';
  try {
    estado.dados = await lerCarteira(token);
    desenhar();
  } catch (e) {
    if (e.status === 401) { Login.esquecer(); return pedirLogin('Seu acesso expirou. Entre de novo.'); }
    if (e.status === 403 || e.status === 404) { Login.esquecer(); pedirLogin('Não consegui ler a planilha'); }
    mostrarErro(e.message);
  } finally {
    $('atualizar').disabled = false;
    $('atualizar').textContent = 'Atualizar';
  }
}

$('atualizar').onclick = carregar;
$('entrar').onclick = () => Login.entrar(false);
$('ocultar').onclick = () => { estado.oculto = !estado.oculto; if (estado.dados) desenhar(); };

if (!CONFIG.cliente) mostrarErro('Falta configurar o login do Google.');
else if (Login.receber() === 'erro') pedirLogin('Entre para ver a sua carteira.');
else carregar();
