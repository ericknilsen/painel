// Foto mensal da carteira, na planilha CONFIG.historico: uma linha por mês, sempre em CAD.
// A linha do mês atual é regravada a cada leitura; quando o mês vira, ela fica como estava.
const ABA_HISTORICO = 'Histórico';
const COLUNAS_FOTO = ['Mês', 'Atualizado em', 'Investimentos', 'Outros bens', 'Patrimônio', 'CAD/USD', 'CAD/BRL'];

// null se faltar algum valor: uma foto incompleta estragaria a comparação.
function fotoDe(dados, hoje = new Date()) {
  const { itens, bens, taxas, avisos } = dados;
  if (avisos.length || !itens.length || [...itens, ...bens].some((i) => i.cad === null)) return null;
  const n = (v) => Math.round(v * 100) / 100;
  const dois = (v) => String(v).padStart(2, '0');
  const mes = hoje.getFullYear() + '-' + dois(hoje.getMonth() + 1);
  const foto = new Map([['Mês', mes], ['Atualizado em', mes + '-' + dois(hoje.getDate())], ['Investimentos', n(soma(itens))],
    ['Outros bens', n(soma(bens))], ['Patrimônio', n(soma(itens) + soma(bens))], ['CAD/USD', taxas.USD], ['CAD/BRL', taxas.BRL]]);
  agrupar(itens, 'classe').forEach((g) => foto.set('Classe: ' + g.nome, n(g.total)));
  agrupar(itens, 'instituicao').forEach((g) => foto.set('Instituição: ' + g.nome, n(g.total)));
  return foto;
}

async function lerHistorico(token) {
  const p = new URLSearchParams({ valueRenderOption: 'UNFORMATTED_VALUE', ranges: "'" + ABA_HISTORICO + "'" });
  return (await pedirPlanilha(token, '/values:batchGet?' + p, {}, CONFIG.historico)).valueRanges[0].values || [];
}

// Grava a foto na linha do mês, ou na primeira livre. Classe ou instituição nova ganha uma coluna no fim.
async function salvarFoto(token, foto, linhas) {
  const atuais = (linhas[0] || []).map(cartTexto_);
  if (COLUNAS_FOTO.some((c, i) => atuais[i] !== c)) throw erroT('As colunas da aba {0} mudaram. Nada foi gravado.', ABA_HISTORICO);
  const colunas = [...atuais, ...[...foto.keys()].filter((c) => !atuais.includes(c))];
  const achada = linhas.findIndex((l) => cartTexto_(l[0]) === foto.get('Mês'));
  const linha = (achada < 0 ? linhas.length : achada) + 1;
  // null não mexe na célula: vale para colunas que não são da foto.
  const valores = colunas.map((c) => foto.get(c) ?? (/^(Classe|Instituição): /.test(c) ? 0 : null));
  const faixa = (l, v) => ({ range: "'" + ABA_HISTORICO + "'!" + l + ':' + l, values: [v] });
  await pedirPlanilha(token, '/values:batchUpdate', { method: 'POST',
    body: JSON.stringify({ valueInputOption: 'RAW', data: [...(colunas.length > atuais.length ? [faixa(1, colunas)] : []), faixa(linha, valores)] }) }, CONFIG.historico);
}

// Fotos da planilha, da mais antiga para a mais nova, com a de agora no lugar da do mês atual.
function fotosDe(linhas, agora) {
  const nomes = (linhas[0] || []).map(cartTexto_);
  const fotos = new Map();
  linhas.slice(1).forEach((l) => {
    const v = (c) => cartNumero_(l[nomes.indexOf(c)]);
    const mes = cartTexto_(l[nomes.indexOf('Mês')]);
    if (/^\d{4}-(0[1-9]|1[0-2])$/.test(mes) && v('Patrimônio') !== null) {
      fotos.set(mes, { mes, total: v('Patrimônio'), investimentos: v('Investimentos'), taxas: { CAD: 1, USD: v('CAD/USD'), BRL: v('CAD/BRL') } });
    }
  });
  if (agora) {
    fotos.set(agora.get('Mês'), { mes: agora.get('Mês'), total: agora.get('Patrimônio'), investimentos: agora.get('Investimentos'),
      taxas: { CAD: 1, USD: agora.get('CAD/USD'), BRL: agora.get('CAD/BRL') } });
  }
  return [...fotos.values()].sort((a, b) => a.mes.localeCompare(b.mes));
}

// Cada foto usa o câmbio do mês dela. Por ano, vale a última foto do ano.
function desenharEvolucao() {
  const { taxas } = estado.dados;
  const lido = estado.historico || estado.erroFoto;
  const fotos = lido ? fotosDe(estado.historico || [], estado.foto) : [];
  $('evolucao').hidden = !fotos.length && !estado.erroFoto;
  if ($('evolucao').hidden) return;
  const anos = new Map(fotos.map((f) => [f.mes.slice(0, 4), f]));
  const porAno = estado.periodo === 'ano' && anos.size > 1;
  $('periodos').hidden = anos.size < 2;
  $('periodos').replaceChildren(...[['mes', 'Por mês'], ['ano', 'Por ano']].map(([k, rotulo]) => {
    const b = botao(t(rotulo), '', () => { estado.periodo = k; desenharEvolucao(); });
    b.setAttribute('aria-pressed', porAno === (k === 'ano'));
    return b;
  }));
  const pontos = (porAno ? [...anos.values()] : fotos).map((f) => {
    const taxa = f.taxas[estado.moeda] || taxas[estado.moeda];
    const [ano, mes] = f.mes.split('-').map(Number);
    return { mes: f.mes, data: new Date(ano, mes - 1, 1), x: porAno ? ano : ano * 12 + mes, // posição no tempo: mês sem foto deixa espaço
      total: f.total * taxa, investimentos: f.investimentos === null ? null : f.investimentos * taxa };
  });
  pontos.forEach((f, k) => { f.mudou = k && pontos[k - 1].total ? (f.total / pontos[k - 1].total - 1) * 100 : null; });
  const nome = (f) => (porAno ? f.mes.slice(0, 4) : f.data.toLocaleDateString(Idioma.local(), { month: 'long', year: 'numeric' }));
  const curto = (f) => (porAno ? f.mes.slice(0, 4)
    : f.data.toLocaleDateString(Idioma.local(), { month: 'short' }).replace('.', '') + (Idioma.atual === 'en' ? ' ' : '/') + f.mes.slice(2, 4));
  const ultima = pontos[pontos.length - 1];
  const bloco = el('div', 'bloco');
  if (ultima) {
    const mudou = variacao(ultima.mudou);
    if (mudou) mudou.title = '';
    bloco.append(linha(nome(ultima), quantoFoto(ultima.total), 'nome'),
      linha(ultima.investimentos === null ? '' : t('Investimentos') + ': ' + quantoFoto(ultima.investimentos), mudou, 'sub'),
      graficoLinha(pontos.slice(-24), nome, curto));
  }
  $('fotos').replaceChildren(...(estado.erroFoto ? [el('p', 'sub bloco', t('Não consegui salvar a foto deste mês.') + ' ' + estado.erroFoto)] : []), ...(ultima ? [bloco] : []));
}

const quantoFoto = (v) => (estado.oculto ? '••••' : dinheiro(v, estado.moeda));

// Valores redondos para o eixo, cobrindo do menor ao maior. O eixo não começa em zero, para a mudança aparecer.
function marcasDoEixo(min, max) {
  const folga = (max - min) * 0.1 || max * 0.05 || 1;
  const bruto = (max - min + 2 * folga) / 3;
  const base = 10 ** Math.floor(Math.log10(bruto));
  const passo = [1, 2, 2.5, 5, 10].find((m) => m * base >= bruto) * base;
  const inicio = Math.max(0, Math.floor((min - folga) / passo));
  const marcas = [];
  for (let k = inicio; marcas.length < 2 || marcas[marcas.length - 1] < max + folga / 2; k++) marcas.push(k * passo);
  return marcas;
}

// Linha do patrimônio no tempo. Desenhada na largura da tela, para o texto não encolher no celular.
function graficoLinha(pontos, nome, curto) {
  const svg = (tag, attrs, texto) => {
    const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.entries(attrs).forEach(([k, v]) => e.setAttribute(k, v));
    if (texto) e.textContent = texto;
    return e;
  };
  const largura = Math.max(240, $('lista').clientWidth - 32);
  const [altura, topo, pe] = [200, 12, 26];
  const esq = estado.oculto ? 12 : 58;
  const dir = 16;
  const marcas = marcasDoEixo(Math.min(...pontos.map((f) => f.total)), Math.max(...pontos.map((f) => f.total)));
  const [y0, y1] = [marcas[0], marcas[marcas.length - 1]];
  const [x0, x1] = [pontos[0].x, pontos[pontos.length - 1].x];
  const px = (f) => (x1 === x0 ? (esq + largura - dir) / 2 : esq + 8 + (f.x - x0) / (x1 - x0) * (largura - esq - dir - 8));
  const py = (v) => altura - pe - (v - y0) / (y1 - y0) * (altura - topo - pe);
  const g = svg('svg', { width: largura, height: altura, viewBox: `0 0 ${largura} ${altura}`, class: 'evolucao', role: 'img',
    'aria-label': pontos.map((f) => nome(f) + ': ' + quantoFoto(f.total)).join('; ') });
  const eixo = (v) => v.toLocaleString(Idioma.local(), { notation: 'compact', maximumFractionDigits: 2 });
  marcas.forEach((v) => {
    g.append(svg('line', { x1: esq, x2: largura, y1: py(v), y2: py(v), class: 'grade-linha' }));
    if (!estado.oculto) g.append(svg('text', { x: esq - 8, y: py(v) + 4, 'text-anchor': 'end' }, eixo(v)));
  });
  g.append(svg('polyline', { points: pontos.map((f) => px(f) + ',' + py(f.total)).join(' '), class: 'curva' }));
  // Datas do fim para o começo, pulando as que ficariam em cima da seguinte.
  let livre = Infinity;
  [...pontos].reverse().forEach((f) => {
    if (px(f) > livre - 54) return;
    livre = px(f);
    g.append(svg('text', { x: Math.min(px(f), largura - 20), y: altura - 6, 'text-anchor': 'middle' }, curto(f)));
  });
  // Com pontos muito próximos, as bolinhas cobririam a linha: fica só a última.
  const juntos = pontos.some((f, k) => k && px(f) - px(pontos[k - 1]) < 16);
  pontos.forEach((f, k) => {
    if (!juntos || k === pontos.length - 1) g.append(svg('circle', { cx: px(f), cy: py(f.total), r: 4.5, class: 'pontoFoto' }));
    const ini = k ? (px(pontos[k - 1]) + px(f)) / 2 : 0;
    const fim = k < pontos.length - 1 ? (px(f) + px(pontos[k + 1])) / 2 : largura;
    const alvo = svg('rect', { x: ini, y: 0, width: fim - ini, height: altura, class: 'toque' });
    alvo.dataset.dica = [nome(f), t('Patrimônio') + ': ' + quantoFoto(f.total), ...(f.investimentos === null ? [] : [t('Investimentos') + ': ' + quantoFoto(f.investimentos)]),
      ...(f.mudou === null ? [] : [variacao(f.mudou).textContent])].join('\n');
    g.append(alvo);
  });
  return g;
}

// Depois de cada leitura: guarda a foto sem atrasar a tela.
async function guardarFoto(token) {
  try {
    const linhas = estado.historico = await lerHistorico(token);
    if (estado.foto) await salvarFoto(token, estado.foto, linhas);
    estado.erroFoto = null;
  } catch (e) {
    estado.erroFoto = e.message;
  }
  desenharEvolucao();
}
