// Seção Hipoteca, na aba Investimentos: lê a aba Mortgage Debt da planilha CONFIG.gastos, em CAD.
const COLUNAS_HIPOTECA = ['Item', 'Purchase Value', 'Down Payment', 'Mortgage', 'Extra Paid', 'Total Paid', 'Debt'];

async function lerHipoteca(token) {
  const p = new URLSearchParams({ valueRenderOption: 'UNFORMATTED_VALUE', ranges: "'Mortgage Debt'" });
  const [faixa] = (await pedirPlanilha(token, '/values:batchGet?' + p, {}, CONFIG.gastos)).valueRanges;
  const avisos = [];
  const l = cartLerAba_(faixa.values || [], 'Mortgage Debt', COLUNAS_HIPOTECA, avisos).find((x) => x.Item);
  if (avisos.length) throw erroT(...avisos[0]);
  if (!l) throw erroT('A aba {0} está vazia.', 'Mortgage Debt');
  const n = (coluna) => cartNumero_(l[coluna]);
  return { compra: n('Purchase Value'), entrada: n('Down Payment'), inicial: n('Mortgage'), abatido: n('Extra Paid'), pago: n('Total Paid'), divida: n('Debt') };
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
}

function desenharHipoteca() {
  const { hipoteca: h, erroHipoteca: erro } = estado;
  $('hipoteca').hidden = !h && !erro;
  if (!h || erro) return $('dadosHipoteca').replaceChildren(...(erro ? [el('p', 'sub', t('Não consegui ler a hipoteca') + '. ' + t(...erro))] : []));
  const i = el('i', 'cor c1');
  const fracao = h.compra > 0 && h.pago !== null ? h.pago / h.compra : null;
  i.style.width = Math.max(0, Math.min(1, fracao || 0)) * 100 + '%';
  $('dadosHipoteca').replaceChildren(
    el('div', 'sub', t('Falta pagar')),
    el('div', 'divida', valor(h.divida)),
    ...(fracao === null ? [] : [el('div', 'trilho', i), el('p', 'sub', t('{0} do valor da compra já está pago', pct(fracao)))]),
    el('div', 'linhasHipoteca', linha(t('Valor da compra'), valor(h.compra)), linha(t('Entrada'), valor(h.entrada)), linha(t('Hipoteca inicial'), valor(h.inicial)),
      linha(t('Já abatido da hipoteca'), valor(h.abatido)), linha(t('Total pago, com a entrada'), valor(h.pago), 'nome')));
}
