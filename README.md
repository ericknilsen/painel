# Sheets Finance Dashboard

A personal dashboard for investments and household spending, designed for the phone. The data lives in private Google Sheets; the dashboard is just a page that reads and edits those spreadsheets with the sign-in of whoever opens it.

**This repository contains only the code.** There are no balances, passwords or tokens here.

## The idea

- **The data and almost all the math stay in the spreadsheet.** It already fetches prices and exchange rates for free, with `GOOGLEFINANCE`.
- **The dashboard displays and edits.** It is plain HTML, CSS and JavaScript: no framework, no build step, no dependencies.
- **There is no server of its own.** GitHub Pages delivers the files, and the browser talks directly to Google.

## Components

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/components-dark.svg">
  <img src="docs/components-light.svg" width="100%" alt="Component diagram. GitHub delivers the page to the browser. The dashboard signs in through Google Cloud and, using the Google Sheets API, reads and writes the private spreadsheets in Google Drive. GOOGLEFINANCE brings the prices and Apps Script saves the history every month.">
</picture>

1. GitHub Pages delivers the page to the browser.
2. The person signs in with their Google account.
3. The dashboard exchanges data with the Google Sheets API.
4. The API reads and writes the spreadsheets; the history is read-only for the dashboard.
5. `GOOGLEFINANCE` updates prices and exchange rates in the spreadsheet.
6. Once a month, Apps Script reads the investments spreadsheet.
7. It saves that month's net worth to the history.

| Component | What it is for |
|---|---|
| **GitHub** | Stores the code and publishes the site, with GitHub Pages |
| **Browser** | Runs the whole dashboard; there is no separate server |
| **Google Cloud** | Holds the app registration: the OAuth client for sign-in, the list of who can sign in, and the enabled Google Sheets API. No program runs there |
| **Google Sheets** | Is the database and does much of the math |
| **GOOGLEFINANCE** | Spreadsheet function that brings prices and exchange rates |
| **Apps Script** | Saves the monthly net worth snapshot, even with the dashboard closed |

## Data flow

### Opening the dashboard

```mermaid
%%{init: {"sequence": {"mirrorActors": false}}}%%
sequenceDiagram
  actor U as Person
  participant P as Dashboard in the browser
  participant G as Google sign-in
  participant S as Spreadsheets, via the API

  U->>P: Opens the address
  P->>G: Asks for access to the spreadsheets
  G->>U: Asks for the account and permission
  U->>G: Confirms
  G-->>P: Token, valid for about 1 hour
  loop Until it finds a portfolio the account can read
    P->>S: Tries to open the next portfolio
    S-->>P: Tab names, or access denied
  end
  P->>S: Asks for the data in the tabs
  S-->>P: Quantities, prices, exchange rates and targets
  P->>P: Converts to CAD, adds up and draws
  P-->>U: Shows the dashboard
```

### Changing a value

```mermaid
flowchart TB
  A["Person changes<br>a value"] --> B["Dashboard reads<br>the row again"]
  B --> C{"Still the same<br>as it was<br>on screen?"}
  C -->|yes| E["Writes to the<br>spreadsheet"]
  C -->|no| X["Does not write,<br>and says so"]
  E --> F["Spreadsheet redoes<br>the math"]
  F --> L["Dashboard shows<br>the new result"]
```

### Saving the month

```mermaid
flowchart TB
  A["Apps Script runs<br>overnight"] --> B{"Is last month<br>already saved?"}
  B -->|yes| Z["Does nothing"]
  B -->|no| C["Reads the investments<br>spreadsheet"]
  C --> D{"Did all the<br>prices load?"}
  D -->|yes| E["Writes one row<br>to the history"]
  D -->|no| F["Tries again the next day,<br>until the 5th"]
  E --> G["Dashboard draws<br>the trend"]
```

## What the dashboard does

**Investments**, in three sections: Overview, Assets and Planning

- Net worth in CAD, USD or BRL, with progress toward the goal.
- Allocation by class, type, institution, account, volatility and liquidity, compared with the target of each class.
- Suggestion for splitting the next contribution among the classes below target.
- Retirement forecast, with a contribution and a return you can play with.
- Mortgage, net worth trend and asset search.
- Adding assets and editing quantities and balances.

**Household spending**, in two sections: Month and History

- Spending of the month by category, with a bar showing how much of the limit (70% of income) was used, how much is left, and the average of the last 12 closed months.
- Settlement between two people: who owes, to whom and how much.
- Individual expenses, which stay out of the split and count only for the person who paid.
- Adding, editing and deleting expenses and payments.

**Trips**, in two sections: Trip and Compare

- The cost of each trip by type and what each person pays: flights and lodging are split in half, everything else follows the household split.
- Each category holds its own expenses. An expense entered in Household spending can be moved to a trip, keeping who paid.
- With an end date, the cost per day, counting the first and the last day.
- A chart comparing the trips, in total or for one person.
- Trip expenses with a payer count in the settlement, each with its own split.
- Trip expenses count in the spending totals, in the month of their own date and in a color of their own on the chart, and in each person's average and goal. The individual items stay on this screen.

There are light and dark themes, English and Portuguese, and a button to hide the amounts.

## How it works

### 1. Sign-in

The **Sign in with Google** button leads to Google's own page (OAuth 2.0, by redirect). The dashboard never sees the password. It receives a token that lasts about an hour and stays only in that browser tab, in `sessionStorage`. When the token expires, the dashboard tries to renew access with the Google session that is already open.

### 2. One portfolio per person, same code

`js/config.js` has a list of portfolios. After sign-in, the dashboard tries to open them one by one and keeps the first one that account can read. **Access is decided by how the spreadsheet is shared on Google**, not by the code. The spending and trips spreadsheets are the same for everyone.

### 3. Reading

The dashboard asks the Google Sheets API for several tabs at once. It finds the columns by their **header name**, so changing their order does not affect reading. If a column is missing, a notice says which one. All amounts are converted to CAD, and only on screen do they switch to the chosen currency.

Some tab and column names are in Portuguese because that is how they are written in the original spreadsheets.

### 4. Writing

Before changing a row, the dashboard reads it again. It only writes if the row is still the same as it was on screen; if someone changed the spreadsheet in the meantime, nothing is written and the dashboard says so.

To add an asset, the dashboard writes the ticker to a helper tab (`Check`), waits for `GOOGLEFINANCE` to answer with the price, and only then creates the row, with the same formulas as the others.

### 5. Monthly history

An Apps Script attached to the history spreadsheet runs every night. At the start of the month, it writes a row with the net worth of the month that ended. If a price is missing, it does not save a wrong total: it tries again on the following days, until the 5th. The dashboard only reads those rows and completes the chart with the current value. That script is not in this repository.

### 6. The main calculations

| Calculation | How it is done |
|---|---|
| Goal | Expected yearly spending ÷ withdrawal rate, calculated in the spreadsheet |
| Retirement | Compound interest with 26 contributions a year, until the invested amount reaches the goal |
| Next investment | Split among the classes below target, in the proportion calculated in the `Invest` tab |
| Settlement | What each person spent on shared expenses, minus their share, plus what they paid the other, minus what they received |

Extra mortgage payments count in the settlement, but not in the spending average or limit: they pay down debt, they are not consumption.

## Security and privacy

- The codes in `js/config.js` are **identifiers, not passwords**. Without an account that has access, they open nothing.
- The spreadsheets are private. Anyone who opens the dashboard address without permission sees only the sign-in button.
- A content security policy (CSP) limits the page to running scripts from this site and fetching data only from `sheets.googleapis.com`. There are no analytics or third-party scripts.
- The page asks search engines not to index it.
- The permission requested from Google is to **read and edit spreadsheets**, and it covers every spreadsheet in the account, because Google does not offer this access for a single one through this route. The code uses only the ones listed in `js/config.js`.

## Project structure

```text
.
├── index.html               Page structure and security policy
├── css/
│   └── style.css            Look, in light and dark themes
├── js/
│   ├── app.js               Draws the Investments screen and starts the dashboard
│   ├── config.js            Sign-in and spreadsheet identifiers
│   ├── common/              Used by the whole dashboard
│   │   ├── language.js      Texts in English and Portuguese
│   │   ├── login.js         Google sign-in
│   │   └── theme.js         Light or dark theme
│   ├── investments/
│   │   ├── portfolio.js     Reads the portfolio, saves quantities and balances
│   │   ├── history.js       Net worth trend chart
│   │   ├── mortgage.js      Mortgage section
│   │   └── new-holding.js   Form to add an asset
│   └── spending/
│       ├── spending.js      Reads and draws the Spending screen
│       ├── expense-form.js  Expense and payment forms
│       └── trips.js         Trips screen and its forms
└── docs/                    Component diagram, light and dark
```

## Setting up your own

1. Create the spreadsheets with the tabs and columns the code looks for: the names are in the files under `js/investments/` and `js/spending/`.
2. In Google Cloud, create a project, enable the **Google Sheets API** and create an OAuth client of type **Web application**, with your page's address as the redirect URI.
3. While the app is in testing mode, add each person who will sign in as a **test user**.
4. Replace the identifiers in `js/config.js`.
5. Publish the files with GitHub Pages.
6. Share each spreadsheet only with the people who should see it. To edit through the dashboard, a person needs to be an editor.

When publishing a change, increase the `?v=` number in `index.html`, so browsers do not use the old version of the files.

## Limits

- Prices come from `GOOGLEFINANCE`: they can be delayed, and some assets have no quote.
- The settlement works for two people only.
- This is a personal tool, not investment advice.

---

Built with the help of [Claude Code](https://claude.com/claude-code).
