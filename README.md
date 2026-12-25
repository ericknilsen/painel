# Minhas finanças

Painel pessoal de investimentos e gastos, feito para o celular. Os dados ficam em planilhas privadas do Google; o painel é só uma página que lê e edita essas planilhas com o login de quem abre.

**Este repositório tem apenas o código.** Nenhum valor, senha ou token está aqui.

## A ideia

- **Os dados e quase todas as contas ficam na planilha.** Ela já busca cotações e câmbio de graça, com `GOOGLEFINANCE`.
- **O painel mostra e edita.** É HTML, CSS e JavaScript puro, sem framework, sem etapa de build e sem dependências.
- **Não existe servidor próprio.** O GitHub Pages entrega os arquivos, e o navegador fala direto com o Google.

## Os componentes

```mermaid
flowchart TB
  U(["Pessoa, no celular ou computador"])

  subgraph GH["GitHub"]
    R["Repositório<br>código do painel"]
    PG["GitHub Pages<br>publica o site de graça"]
    R --> PG
  end

  subgraph NAV["Navegador"]
    P["Painel<br>HTML, CSS e JavaScript"]
    SS["sessionStorage<br>token de acesso, só nesta aba"]
    LS["localStorage<br>tema e idioma"]
    P <--> SS
    P <--> LS
  end

  subgraph GC["Google Cloud"]
    O["Cliente OAuth<br>identifica o painel"]
    T["Usuários de teste<br>quem pode entrar"]
    API["Google Sheets API"]
  end

  subgraph GD["Google Drive, arquivos privados"]
    I[("Investimentos<br>uma planilha por pessoa")]
    D[("Gastos da casa<br>planilha compartilhada")]
    H[("Histórico mensal")]
  end

  AS["Apps Script<br>agendado, preso ao histórico"]
  GF["GOOGLEFINANCE<br>cotações e câmbio"]

  U --> P
  PG -->|entrega os arquivos| P
  P -->|login| O
  T -.->|libera a conta| O
  P <-->|lê e grava| API
  API <--> I
  API <--> D
  API -->|só leitura| H
  GF --> I
  I --> AS
  AS -->|uma linha por mês| H
```

| Componente | Para que serve |
|---|---|
| **GitHub** | Guarda o código e publica o site, com o GitHub Pages |
| **Navegador** | Roda o painel inteiro; não há servidor próprio |
| **Google Cloud** | Tem o cadastro do app: o cliente OAuth do login, a lista de quem pode entrar e a API do Google Sheets ativada. Nenhum programa roda lá |
| **Google Sheets** | É o banco de dados e faz boa parte das contas |
| **GOOGLEFINANCE** | Função da planilha que traz cotações e câmbio |
| **Apps Script** | Grava a foto mensal do patrimônio, mesmo com o painel fechado |

## O fluxo dos dados

### Abrir o painel

```mermaid
sequenceDiagram
  actor U as Pessoa
  participant P as Painel no navegador
  participant G as Login do Google
  participant S as Google Sheets API
  participant W as Planilhas

  U->>P: Abre o endereço
  P->>G: Pede acesso às planilhas
  G->>U: Pede a conta e a permissão
  U->>G: Confirma
  G-->>P: Token, vale cerca de 1 hora
  loop Até achar uma carteira que a conta possa ler
    P->>S: Tenta abrir a próxima carteira
    S-->>P: Nomes das abas, ou acesso negado
  end
  P->>S: Pede os dados das abas
  S->>W: Lê os valores já calculados
  W-->>S: Quantidades, preços, câmbio e metas
  S-->>P: Dados em JSON
  P->>P: Converte para CAD, soma e desenha
  P-->>U: Mostra o painel
```

### Alterar um valor

```mermaid
flowchart LR
  A["Pessoa muda<br>um valor"] --> B["Painel relê<br>a linha"]
  B --> C{"Continua igual<br>ao que estava<br>na tela?"}
  C -->|sim| E["Grava na<br>planilha"]
  C -->|não| X["Não grava<br>e avisa"]
  E --> F["A planilha refaz<br>as contas"]
  F --> L["Painel mostra<br>o novo resultado"]
```

### Guardar o mês

```mermaid
flowchart LR
  A["Apps Script roda<br>de madrugada"] --> B{"O mês que acabou<br>já foi guardado?"}
  B -->|sim| Z["Não faz nada"]
  B -->|não| C["Lê a planilha de<br>investimentos"]
  C --> D{"Todos os preços<br>chegaram?"}
  D -->|sim| E["Grava uma linha<br>no histórico"]
  D -->|não| F["Tenta no dia seguinte,<br>até o dia 5"]
  E --> G["Painel desenha<br>a evolução"]
```

## O que o painel faz

**Investimentos**

- Patrimônio em CAD, USD ou BRL, com o progresso até o objetivo.
- Alocação por classe, tipo, instituição, conta, volatilidade e liquidez, comparada com o alvo de cada classe.
- Sugestão de como dividir o próximo aporte entre as classes abaixo do alvo.
- Previsão de aposentadoria, com aporte e rendimento que dá para simular.
- Hipoteca, evolução do patrimônio e busca de ativos.
- Inclusão de ativos e alteração de quantidades e saldos.

**Gastos da casa**

- Gastos do mês por categoria, comparados com a média dos últimos 12 meses fechados e com um limite de 70% da renda.
- Acerto entre duas pessoas: quem deve, a quem e quanto.
- Inclusão, alteração e exclusão de gastos e pagamentos.

Há tema claro e escuro, português e inglês, e um botão para ocultar os valores.

## Como funciona

### 1. Login

O botão **Entrar com Google** leva à página do próprio Google (OAuth 2.0, por redirecionamento). O painel nunca vê a senha. Ele recebe um token que vale cerca de uma hora e fica só naquela aba do navegador, em `sessionStorage`. Quando o token vence, o painel tenta renovar o acesso com a sessão do Google já aberta.

### 2. Uma carteira por pessoa, com o mesmo código

O arquivo `config.js` tem uma lista de carteiras. Depois do login, o painel tenta abrir uma por uma e fica com a primeira que aquela conta consegue ler. **Quem decide o acesso é o compartilhamento da planilha no Google**, não o código. A planilha de gastos é a mesma para todos.

### 3. Leitura

O painel pede várias abas de uma vez à API do Google Sheets. Ele acha as colunas pelo **nome no cabeçalho**, então mudar a ordem delas não atrapalha a leitura. Se faltar uma coluna, aparece um aviso dizendo qual. Todos os valores são convertidos para CAD, e só na tela passam para a moeda escolhida.

### 4. Gravação

Antes de alterar uma linha, o painel a lê de novo. Só grava se ela ainda estiver igual ao que estava na tela; se alguém mudou a planilha nesse meio-tempo, nada é gravado e o painel avisa.

Ao incluir um ativo, o painel escreve o ticker numa aba auxiliar (`Check`), espera o `GOOGLEFINANCE` responder com o preço e só então cria a linha, com as mesmas fórmulas das outras.

### 5. Histórico mensal

Um Apps Script preso à planilha do histórico roda todo dia de madrugada. No começo do mês, ele grava uma linha com o patrimônio do mês que acabou. Se faltar algum preço, não grava um total errado: tenta de novo nos dias seguintes, até o dia 5. O painel apenas lê essas linhas e completa o gráfico com o valor de agora. Esse script não está neste repositório.

### 6. As contas principais

| Conta | Como é feita |
|---|---|
| Meta | Gasto anual previsto ÷ taxa de retirada, calculada na planilha |
| Aposentadoria | Juros compostos com 26 aportes por ano, até o patrimônio investido chegar à meta |
| Próximo aporte | Dividido entre as classes abaixo do alvo, na proporção calculada na aba `Invest` |
| Acerto | O que cada um gastou, menos a parte que lhe cabe, mais o que pagou ao outro, menos o que recebeu |

O pagamento extra da hipoteca entra no acerto, mas não na média nem no limite de gastos: ele abate dívida, não é consumo.

## Segurança e privacidade

- Os códigos em `config.js` são **identificadores, não senhas**. Sem uma conta com acesso, eles não abrem nada.
- As planilhas são privadas. Quem abre o endereço do painel sem permissão vê só o botão de entrar.
- Uma política de segurança (CSP) limita a página a executar scripts deste site e a buscar dados só em `sheets.googleapis.com`. Não há análise de uso nem scripts de terceiros.
- A página pede aos buscadores que não a indexem.
- A permissão pedida ao Google é a de **ler e editar planilhas**, e vale para todas as planilhas da conta, porque o Google não oferece esse acesso para uma só por este caminho. O código usa apenas as que estão em `config.js`.

## Arquivos

| Arquivo | Função |
|---|---|
| `index.html` | Estrutura da página e política de segurança |
| `estilo.css` | Aparência, nos temas claro e escuro |
| `config.js` | Identificadores do login e das planilhas |
| `login.js` | Login do Google |
| `dados.js` | Lê a carteira e grava quantidades e saldos |
| `tela.js` | Desenha a aba Investimentos e inicia o painel |
| `novo.js` | Formulário para adicionar um ativo |
| `historico.js` | Gráfico de evolução do patrimônio |
| `hipoteca.js` | Seção da hipoteca |
| `gastos.js` | Lê e desenha a aba Gastos |
| `lancar.js` | Formulários de gastos e pagamentos |
| `idioma.js` | Textos em português e inglês |
| `tema.js` | Tema claro ou escuro |

## Para montar o seu

1. Crie as planilhas com as abas e colunas que o código procura: os nomes estão em `dados.js`, `novo.js`, `gastos.js`, `lancar.js` e `hipoteca.js`.
2. No Google Cloud, crie um projeto, ative a **Google Sheets API** e crie um cliente OAuth do tipo **Aplicativo da Web**, com o endereço da sua página como URI de redirecionamento.
3. Enquanto o app estiver em modo de teste, adicione como **usuário de teste** cada pessoa que vai entrar.
4. Troque os identificadores em `config.js`.
5. Publique os arquivos no GitHub Pages.
6. Compartilhe cada planilha só com quem deve vê-la. Para editar pelo painel, a pessoa precisa ser editora.

Ao publicar uma mudança, aumente o número de `?v=` em `index.html`, para o navegador não usar a versão antiga dos arquivos.

## Limites

- Os preços são os do `GOOGLEFINANCE`: podem atrasar, e alguns ativos não têm cotação.
- O acerto funciona só para duas pessoas.
- É uma ferramenta pessoal, não uma recomendação de investimento.

---

Desenvolvido com a ajuda do [Claude Code](https://claude.com/claude-code).
