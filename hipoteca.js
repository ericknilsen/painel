// Seção Hipoteca, na aba Investimentos: lê a aba Mortgage Debt da planilha CONFIG.gastos, em CAD, e altera a dívida.
const COLUNAS_HIPOTECA = ['Item', 'Purchase Value', 'Down Payment', 'Mortgage', 'Extra Paid', 'Total Paid', 'Debt'];

async function lerHipoteca(token) {
  const p = new URLSearchParams({ valueRenderOption: 'UNFORMATTED_VALUE', ranges: "'Mortgage Debt'" });
  const [faixa] = (await pedirPlanilha(token, '/values:batchGet?' + p, {}, CONFIG.gastos)).valueRanges;
  const avisos = [];
  const l = cartLerAba_(faixa.values || [], 'Mortgage Debt', COLUNAS_HIPOTECA, avisos).find((x) => x.Item);
  if (avisos.length) throw erroT(...avisos[0]);
  if (!l) throw erroT('A aba {0} está vazia.', 'Mortgage Debt');
  const n = (coluna) => cartNumero_(l[coluna]);
  return { compra: n('Purchase Value'), entrada: n('Down Payment'), inicial: n('Mortgage'), abatido: n('Extra Paid'), pago: n('Total Paid'), divida: n('Debt'),
    origem: { aba: l._aba, linha: l._linha, coluna: l._colunas.Debt, confere: [[l._colunas.Item, l.Item]] } };
}

// Se falhar, só esta seção avisa: o resto do painel não depende dela.
async function buscarHipoteca(token) {
  try {
    estado.hipoteca = await lerHipoteca(token);
    estado.erroHipoteca = null;
  } catch (e) {
    estado.erroHipoteca = e.partes || [e.message];
  }
  desenharHipoteca();
  if (estado.gastos) return;
  // Os pagamentos extras ficam junto dos gastos. Sem eles, a seção só não mostra essa parte.
  const gastos = await lerGastos(token).catch(() => null);
  estado.gastos ||= gastos;
  desenharExtras();
}

// O pagamento extra é um lançamento da aba Expenses: entra no Acerto, mas não nos gastos.
function desenharExtras() {
  const caixa = $('extrasHipoteca');
  caixa.hidden = !estado.gastos || !estado.dados; // os valores dependem do câmbio, lido com os investimentos
  if (caixa.hidden) return;
  const extras = estado.gastos.gastos.filter(ehExtra).sort((a, b) => b.data - a.data || b.linha - a.linha);
  const [ultimo] = extras;
  const registrar = botao(t('Registrar pagamento extra'), 'acao', () => {
    estado.avisoGasto = null;
    abrirGasto(null, { tipo: 'House', item: ultimo?.item || 'Mortgage Extra', valor: ultimo?.valor, pessoa: ultimo?.pessoa, data: proximoExtra(ultimo) });
  });
  // Na aba Gastos, o aviso com o Desfazer aparece lá.
  const aviso = estado.avisoGasto && estado.tela === 'investimentos' ? [estado.avisoGasto] : [];
  if (!ultimo) return caixa.replaceChildren(el('div', 'nome', t('Pagamentos extras')), el('p', 'sub', t('Nenhum pagamento extra na planilha.')), ...aviso, registrar);
  const ver = botao(t(estado.extrasAbertos ? 'Esconder a lista' : 'Ver mês a mês'), 'acao', () => {
    estado.extrasAbertos = !estado.extrasAbertos;
    desenharExtras();
    caixa.querySelector('[aria-expanded]').focus({ preventScroll: true });
  });
  ver.setAttribute('aria-expanded', Boolean(estado.extrasAbertos));
  const rolagem = caixa.querySelector('.itens')?.scrollTop || 0;
  const dia = (g) => g.data.toLocaleDateString(Idioma.local(), { day: 'numeric', month: 'short', year: 'numeric' });
  caixa.replaceChildren(linha(t('Pagamentos extras'), valor(somar(extras)), 'nome'),
    el('p', 'sub', t(extras.length === 1 ? '{0} pagamento, em {1}' : '{0} pagamentos, o último em {1}', extras.length, dia(ultimo))),
    ...aviso, el('div', 'linha', registrar, ver),
    ...(estado.extrasAbertos ? [el('div', 'itens', ...extras.map((g) => tocavel(g, linha(dia(g), valor(g.valor)), el('div', 'sub', g.pessoa))))] : []));
  // Cinco linhas à vista; as outras, rolando dentro da lista.
  const lista = caixa.querySelector('.itens');
  if (!lista || extras.length <= 5) return;
  const altura = lista.children[5].offsetTop - lista.children[0].offsetTop;
  if (altura > 0) lista.style.maxHeight = altura + 'px';
  lista.scrollTop = rolagem;
}

// Um mês depois do último, no mesmo dia; hoje, se ainda não houver nenhum ou se já passou mais de um mês.
function proximoExtra(ultimo) {
  const hoje = new Date();
  if (!ultimo) return hoje;
  const { data } = ultimo;
  const fim = new Date(data.getFullYear(), data.getMonth() + 2, 0).getDate();
  const proximo = new Date(data.getFullYear(), data.getMonth() + 1, Math.min(data.getDate(), fim));
  return mesDe(proximo) < mesDe(hoje) ? hoje : proximo;
}

async function gravarDivida(para) {
  const { divida: de, origem } = estado.hipoteca;
  const token = tokenOuErro();
  await gravarQuantidade(token, origem, de, para, CONFIG.gastos);
  estado.editandoDivida = false;
  estado.dividaGravada = { de, para };
  await buscarHipoteca(token);
  carregar(); // a dívida entra no patrimônio, pela aba House
}

function formDivida(atual) {
  const campo = el('input');
  campo.inputMode = 'decimal';
  campo.autocomplete = 'off';
  campo.value = fmt(atual, 2);
  campo.setAttribute('aria-label', t('Nova dívida, em CAD'));
  const previa = el('p', 'sub');
  previa.setAttribute('role', 'status');
  const salvar = el('button', 'salvar', t('Salvar'));
  const cancelar = botao(t('Cancelar'), '', () => { estado.editandoDivida = false; desenharHipoteca(); });
  const conferir = () => {
    const n = lerDivida(campo.value);
    salvar.disabled = n === null || n === atual;
    previa.textContent = n === null ? t('Digite só o número, por exemplo {0}', fmt(183.85, 2))
      : n === atual ? t('Dívida atual: {0}', dinheiro(n, 'CAD', 2))
        : t(n < atual ? 'De {0} para {1}: {2} a menos' : 'De {0} para {1}: {2} a mais', dinheiro(atual, 'CAD', 2), dinheiro(n, 'CAD', 2), dinheiro(Math.abs(n - atual), 'CAD', 2));
  };
  campo.oninput = conferir;
  conferir();
  const form = el('form', 'editarDivida', el('div', 'sub', t('Nova dívida, em CAD')), el('div', 'campos', campo, salvar, cancelar), previa);
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (salvar.disabled) return;
    const n = lerDivida(campo.value);
    campo.disabled = salvar.disabled = cancelar.disabled = true;
    previa.textContent = t('Gravando na planilha…');
    try {
      await gravarDivida(n);
    } catch (erro) {
      campo.disabled = salvar.disabled = cancelar.disabled = false;
      previa.textContent = erro.partes ? erro.message : t('A conexão falhou. Toque em Atualizar para ver como ficou.');
    }
  };
  return form;
}

// Como lerDinheiro, mas aceita zero: a dívida quitada.
const lerDivida = (texto) => (/^[$\s]*0+([.,]0{1,2})?\s*$/.test(texto) ? 0 : lerDinheiro(texto));

// Embaixo da dívida: o botão, o formulário ou o resultado da última gravação.
function edicaoDivida(h) {
  if (h.divida === null || estado.oculto) return [];
  if (estado.editandoDivida) return [formDivida(h.divida)];
  const abrir = botao(t('Alterar dívida'), 'acao', () => {
    estado.editandoDivida = true;
    estado.dividaGravada = null;
    desenharHipoteca();
    const campo = document.querySelector('.editarDivida input');
    campo.focus();
    campo.select();
  });
  const g = estado.dividaGravada;
  if (!g) return [abrir];
  const aviso = el('span', 'sub', t('Gravado: {0} → {1}', dinheiro(g.de, 'CAD', 2), dinheiro(g.para, 'CAD', 2)));
  aviso.setAttribute('role', 'status');
  const desfazer = botao(t('Desfazer'), 'acao', async () => {
    desfazer.disabled = true;
    try {
      await gravarDivida(g.de);
    } catch (erro) {
      aviso.textContent = erro.partes ? erro.message : t('A conexão falhou. Toque em Atualizar para ver como ficou.');
      desfazer.disabled = false;
    }
  });
  return [el('div', 'dividaGravada', aviso, desfazer), abrir];
}

function desenharHipoteca() {
  const { hipoteca: h, erroHipoteca: erro } = estado;
  $('hipoteca').hidden = !h && !erro;
  desenharExtras();
  if (!h || erro) return $('dadosHipoteca').replaceChildren(...(erro ? [el('p', 'sub', t('Não consegui ler a hipoteca') + '. ' + t(...erro))] : []));
  const i = el('i', 'cor c1');
  const fracao = h.compra > 0 && h.pago !== null ? h.pago / h.compra : null;
  i.style.width = Math.max(0, Math.min(1, fracao || 0)) * 100 + '%';
  $('dadosHipoteca').replaceChildren(
    el('div', 'sub', t('Falta pagar')),
    el('div', 'divida', valor(h.divida)),
    ...(fracao === null ? [] : [el('div', 'trilho', i), el('p', 'sub', t('{0} do valor da compra já está pago', pct(fracao)))]),
    el('div', 'linhasHipoteca', linha(t('Valor da compra'), valor(h.compra)), linha(t('Entrada'), valor(h.entrada)), linha(t('Hipoteca inicial'), valor(h.inicial)),
      linha(t('Já abatido da hipoteca'), valor(h.abatido)), linha(t('Total pago, com a entrada'), valor(h.pago), 'nome')),
    ...edicaoDivida(h));
}
