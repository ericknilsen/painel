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
    return { ...f, total: f.total * taxa, investimentos: f.investimentos === null ? null : f.investimentos * taxa };
  });
  const mostrados = pontos.map((f, i) => ({ ...f, antes: pontos[i - 1] })).slice(porAno ? 0 : -12).reverse();
  const maior = Math.max(...mostrados.map((f) => f.total));
  const quanto = (v) => (estado.oculto ? '••••' : dinheiro(v, estado.moeda));
  const nome = (f) => (porAno ? f.mes.slice(0, 4)
    : new Date(f.mes.slice(0, 4), f.mes.slice(5) - 1, 1).toLocaleDateString(Idioma.local(), { month: 'long', year: 'numeric' }));
  $('fotos').replaceChildren(...(estado.erroFoto ? [el('p', 'sub bloco', t('Não consegui salvar a foto deste mês.') + ' ' + estado.erroFoto)] : []),
    ...mostrados.map((f) => {
      const i = el('i', 'destaque');
      i.style.width = parte(f.total, maior) * 100 + '%';
      const mudou = f.antes && f.antes.total ? variacao((f.total / f.antes.total - 1) * 100) : '';
      if (mudou) mudou.title = '';
      return el('div', 'bloco', linha(nome(f), quanto(f.total), 'nome'), el('div', 'trilho', i),
        linha(f.investimentos === null ? '' : t('Investimentos') + ': ' + quanto(f.investimentos), mudou, 'sub'));
    }));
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
