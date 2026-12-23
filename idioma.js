// Português e inglês. A chave é o texto em português; {0}, {1} são trocados por valores.
const INGLES = {
  'Minha carteira': 'My portfolio',
  'Investimentos': 'Investments',
  'Ocultar': 'Hide',
  'Mostrar': 'Show',
  'Atualizar': 'Refresh',
  'Mudar para o tema claro': 'Switch to light theme',
  'Mudar para o tema escuro': 'Switch to dark theme',
  'Lendo…': 'Reading…',
  'Carregando a planilha': 'Loading the sheet',
  'Entrar com Google': 'Sign in with Google',
  'Moeda': 'Currency',
  'País': 'Country',
  'Agrupar por': 'Group by',
  'Alocação': 'Allocation',
  'Visão da alocação': 'Allocation view',
  'Conta': 'Account',
  'Outros': 'Other',
  'Composição, em % de {0}': 'Breakdown, as % of {0}',
  'Próximo investimento': 'Next investment',
  'Quanto você tem para investir, em {0}': 'How much you have to invest, in {0}',
  'Toque numa classe para ver os ativos e registrar uma compra.': 'Tap a class to see its assets and record a purchase.',
  'Ativos que você já tem nesta classe': 'Assets you already hold in this class',
  'Ativos que você já tem nesta classe, e quanto {0} compram de cada um': 'Assets you already hold in this class, and how much of each {0} buys',
  'tem {0}': 'holds {0}',
  'Registrar compra': 'Record purchase',
  'Quantidade comprada de {0}': 'Quantity of {0} bought',
  'Digite quanto você comprou, por exemplo {0}': 'Enter how much you bought, for example {0}',
  'chega ao alvo': 'reaches target',
  'Todas chegam ao alvo e sobram {0}.': 'All reach their targets, with {0} left over.',
  '{0} abaixo do alvo': '{0} below target',
  'Aposentadoria': 'Retirement',
  'Aporte a cada duas semanas, em CAD': 'Biweekly contribution, in CAD',
  'Rendimento líquido, % ao ano': 'Net return, % per year',
  'Digite só números, por exemplo {0} e {1}': 'Enter just numbers, for example {0} and {1}',
  'Você já chegou à meta': 'You have reached the target',
  'Assim a meta fica a mais de 100 anos': 'The target is more than 100 years away',
  'Por volta de {0}, com {1} anos': 'Around {0}, at age {1}',
  'Por volta de {0}': 'Around {0}',
  'Meta de {0}: pela regra dos 4%, cobre {1} por mês': 'Target of {0}: by the 4% rule, it covers {1} per month',
  'Voltar aos valores da planilha': 'Back to the sheet values',
  'Canadá e Brasil': 'Canada and Brazil',
  'Ativos': 'Assets',
  'Buscar ativo': 'Search asset',
  'Buscar pelo ticker, por exemplo {0}': 'Search by ticker, for example {0}',
  'Nenhum ativo com “{0}” no ticker': 'No asset with “{0}” in the ticker',
  'Patrimônio': 'Net worth',
  'Tudo': 'All',
  'Canadá': 'Canada',
  'Brasil': 'Brazil',
  'Classe': 'Class',
  'Tipo': 'Type',
  'Instituição': 'Institution',
  'Ativo': 'Asset',
  'Sem informação': 'Not specified',
  'sem valor': 'no value',
  'sem alvo': 'no target',
  'alvo {0}': 'target {0}',
  'Alvo: {0}': 'Target: {0}',
  '{0} posição': '{0} holding',
  '{0} posições': '{0} holdings',
  'ETFs: MER médio {0}, cerca de {1} por ano': 'ETFs: average MER {0}, about {1} per year',
  'Fora do total, sem valor na planilha: {0}': 'Not in the total, no value in the sheet: {0}',
  '{0} (sua parte)': '{0} (your share)',
  'Total': 'Total',
  'Objetivo de investimentos': 'Investment goal',
  'Faltam {0}': '{0} to go',
  'Editar saldo': 'Edit balance',
  'Novo saldo de {0}': 'New balance of {0}',
  'Saldo atual: {0}': 'Current balance: {0}',
  'Editar quantidade': 'Edit quantity',
  'Nova quantidade de {0}': 'New quantity of {0}',
  'Salvar': 'Save',
  'Cancelar': 'Cancel',
  'Desfazer': 'Undo',
  'Digite só o número, por exemplo {0}': 'Enter just the number, for example {0}',
  'Quantidade atual: {0}': 'Current quantity: {0}',
  'De {0} para {1}': 'From {0} to {1}',
  'Gravando na planilha…': 'Saving to the sheet…',
  'Gravado: {0} → {1}': 'Saved: {0} → {1}',
  'Não consegui ler a planilha': 'Could not read the sheet',
  'Entre para ver a sua carteira.': 'Sign in to see your portfolio.',
  'Seu acesso expirou. Entre de novo.': 'Your access has expired. Sign in again.',
  'Seu acesso expirou. Toque em Atualizar e tente de novo.': 'Your access has expired. Tap Refresh and try again.',
  'Falta configurar o login do Google.': 'Google sign-in is not set up yet.',
  'Esta conta do Google não tem acesso à planilha, ou a permissão não foi marcada.':
    'This Google account has no access to the sheet, or the permission was not ticked.',
  'O Google respondeu com erro {0}. Tente atualizar em um minuto.': 'Google returned error {0}. Try refreshing in a minute.',
  'A planilha mudou desde a última leitura. Nada foi gravado: toque em Atualizar e tente de novo.':
    'The sheet has changed since it was last read. Nothing was saved: tap Refresh and try again.',
  'A aba Currencies está sem o câmbio CAD/USD ou CAD/BRL. Tente atualizar em um minuto.':
    'The Currencies tab is missing the CAD/USD or CAD/BRL rate. Try refreshing in a minute.',
  'Não li a aba {0}: preciso das colunas {1}.': 'Could not read the {0} tab: it needs the columns {1}.',
};

// Palavras que vêm da planilha: [português, inglês]. O que não está aqui aparece como na planilha.
const TERMOS = {
  'U.S.': ['EUA', 'U.S.'],
  'Global': ['Global', 'Global'],
  'Developed (ex-US)': ['Desenvolvidos (ex-EUA)', 'Developed (ex-US)'],
  'Emerging': ['Emergentes', 'Emerging'],
  'Stores of Value': ['Reserva de valor', 'Stores of Value'],
  'Cash': ['Caixa', 'Cash'],
  'Bond': ['Renda fixa', 'Bonds'],
  'Group Retirement': ['Previdência', 'Group Retirement'],
  'ETFs e cripto': ['ETFs e cripto', 'ETFs and crypto'],
  'Ações': ['Ações', 'Stocks'],
  'FIIs': ['FIIs', 'REITs (FIIs)'],
  'Renda fixa': ['Renda fixa', 'Fixed income'],
  'ETFs de ações': ['ETFs de ações', 'Equity ETFs'],
  'ETFs de caixa': ['ETFs de caixa', 'Cash ETFs'],
  'ETFs de renda fixa': ['ETFs de renda fixa', 'Bond ETFs'],
  'Ouro, prata e cripto': ['Ouro, prata e cripto', 'Gold, silver and crypto'],
  'Ações e FIIs do Brasil': ['Ações e FIIs do Brasil', 'Brazilian equities'],
  'Tesouro e CDB': ['Tesouro e CDB', 'Brazilian fixed income'],
  'Conta e poupança': ['Conta e poupança', 'Accounts and savings'],
  'Previdência': ['Previdência', 'Retirement'],
  'Large Value US': ['Valor, grandes empresas EUA', 'Large Value US'],
  'Smal-Cap Value US': ['Valor, pequenas empresas EUA', 'Small-Cap Value US'],
  'Canadian': ['Canadá', 'Canadian'],
  'Gold': ['Ouro', 'Gold'],
  'Silver': ['Prata', 'Silver'],
  'Etherium': ['Ethereum', 'Ethereum'],
  'Cash Equivalent (CAD)': ['Equivalente a caixa (CAD)', 'Cash Equivalent (CAD)'],
  'Intermediate-Term Bond (USD)': ['Renda fixa, médio prazo (USD)', 'Intermediate-Term Bond (USD)'],
  'Short-Term Bond (CAD)': ['Renda fixa, curto prazo (CAD)', 'Short-Term Bond (CAD)'],
  'Short-Term Bond (USD)': ['Renda fixa, curto prazo (USD)', 'Short-Term Bond (USD)'],
  'TÍTULOS': ['Títulos', 'Debt securities'],
  'HÍBRIDO': ['Híbrido', 'Hybrid'],
  'LAJES': ['Lajes', 'Offices'],
  'LOGÍSTICO': ['Logístico', 'Logistics'],
  'SHOPPINGS': ['Shoppings', 'Shopping malls'],
  'Renda Fixa': ['Renda fixa', 'Fixed income'],
  'Tesouro Direto': ['Tesouro Direto', 'Brazilian Treasury'],
  'Car': ['Carro', 'Car'],
  'House': ['Casa', 'House'],
};

const Idioma = {
  atual: localStorage.getItem('idioma') === 'en' ? 'en' : 'pt',
  local: () => (Idioma.atual === 'en' ? 'en-CA' : 'pt-BR'),
  trocar() {
    Idioma.atual = Idioma.atual === 'en' ? 'pt' : 'en';
    localStorage.setItem('idioma', Idioma.atual);
  },
  // Textos fixos da página, marcados com data-t e data-rotulo.
  aplicar() {
    document.documentElement.lang = Idioma.atual === 'en' ? 'en' : 'pt-BR';
    document.title = t('Minha carteira');
    Tema.aplicar();
    document.querySelectorAll('[data-t]').forEach((e) => { e.textContent = t(e.dataset.t); });
    document.querySelectorAll('[data-rotulo]').forEach((e) => e.setAttribute('aria-label', t(e.dataset.rotulo)));
    const b = document.getElementById('idioma');
    b.textContent = b.lang = Idioma.atual === 'en' ? 'PT' : 'EN';
    b.setAttribute('aria-label', Idioma.atual === 'en' ? 'PT, mudar para português' : 'EN, switch to English');
  },
};

function t(chave, ...valores) {
  const texto = (Idioma.atual === 'en' && INGLES[chave]) || chave;
  return texto.replace(/\{(\d)\}/g, (_, i) => valores[i]);
}

const termo = (palavra) => (Object.hasOwn(TERMOS, palavra) ? TERMOS[palavra][Idioma.atual === 'en' ? 1 : 0] : palavra);

// Erro com texto traduzível: `partes` permite mostrar de novo no outro idioma.
function erroT(...partes) {
  return Object.assign(new Error(t(...partes)), { partes });
}
