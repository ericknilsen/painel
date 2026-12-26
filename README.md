# Sheets Finance Dashboard

A personal dashboard for investments, household spending and trips, designed for the phone. The data lives in private Google Sheets; the dashboard is just a page that reads and edits those spreadsheets with the sign-in of whoever opens it.

**This repository contains only the code.** There are no balances, passwords or tokens here.

## The idea

- **The data and almost all the math stay in the spreadsheet.** It already fetches prices and exchange rates for free, with `GOOGLEFINANCE`.
- **The dashboard displays and edits.** It is plain HTML, CSS and JavaScript: no framework, no build step, no dependencies.
- **There is no server of its own.** GitHub Pages delivers the files, and the browser talks directly to Google.

## Components

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/components-dark.svg">
  <img src="docs/components-light.svg" width="100%" alt="Component diagram. GitHub delivers the page to the browser. The dashboard signs in through Google Cloud and, using the Google Sheets API, reads and writes the private spreadsheets in Google Drive. GOOGLEFINANCE brings the prices. Apps Script saves the history every month and sends the payday email.">
</picture>

1. GitHub Pages delivers the page to the browser.
2. The person signs in with their Google account.
3. The dashboard exchanges data with the Google Sheets API.
4. The API reads and writes the spreadsheets; the history is read-only for the dashboard.
5. `GOOGLEFINANCE` updates prices and exchange rates in the spreadsheet.
6. Apps Script runs by itself every day and reads the spreadsheets.
7. Once a month, it saves the net worth to the history.
8. On each person's payday, it sends them an email with the settlement and their retirement plan.

| Component | What it is for |
|---|---|
| **GitHub** | Stores the code and publishes the site, with GitHub Pages |
| **Browser** | Runs the whole dashboard; there is no separate server |
| **Google Cloud** | Holds the app registration: the OAuth client for sign-in, the list of who can sign in, and the enabled Google Sheets API. No program runs there |
| **Google Sheets** | Is the database and does much of the math |
| **GOOGLEFINANCE** | Spreadsheet function that brings prices and exchange rates |
| **Apps Script** | Saves the monthly net worth snapshot and sends the payday email, even with the dashboard closed |

## Data flow

### Opening the dashboard

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/opening-dark.svg">
  <img src="docs/opening-light.svg" width="100%" alt="Sequence diagram. The person opens the dashboard, which asks Google for access. Google asks the person for the account and permission and returns a token valid for one hour. The dashboard tries the portfolios until it finds one the account can read, asks for the data, converts, adds up, draws and shows the result.">
</picture>

### Changing a value

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/editing-dark.svg">
  <img src="docs/editing-light.svg" width="100%" alt="Flowchart. Someone changes a value; the dashboard reads the row again. If it is not the same as on screen, nothing is written and the dashboard says so. If it is, the new value is written, the spreadsheet redoes the math and the new result shows up, with the option to undo.">
</picture>

### Saving the month

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/monthly-history-dark.svg">
  <img src="docs/monthly-history-light.svg" width="100%" alt="Flowchart. Apps Script wakes up every night. If last month is already saved, there is nothing to do. Otherwise it reads the investments. If a price is missing, it tries again the next day, until the 5th. If all loaded, one row goes to the history and the chart gains a point.">
</picture>

### The payday email

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/payday-email-dark.svg">
  <img src="docs/payday-email-light.svg" width="100%" alt="Flowchart. Apps Script wakes up every morning. If it is not a payday, it sends nothing. If it is, it reads the settlement and the retirement plan of that person. If a value is missing, it tries again for two more days. If all loaded, the email goes out only to that person.">
</picture>

## What the dashboard does

**Investments**, in three sections: Overview, Assets and Planning

- Net worth in CAD, USD or BRL, with progress toward the goal.
- Allocation by class, type, institution, account, volatility and liquidity, compared with the target of each class.
- Suggestion for splitting the next contribution among the classes below target.
- Retirement forecast, with a contribution and a return you can play with.
- Mortgage, net worth trend and asset search.
- Adding assets and editing quantities and balances.

**Household spending**, in two sections: Month and History

- Spending of the month by category (housing, food, transportation, utilities, other and trips), with a bar showing how much of the limit (70% of income) was used, how much is left, and the average of the last 12 closed months.
- Spending trend for the last 12 months or by year, in total or for one person, with trips in a color of their own, and a donut with the share of each category.
- Settlement between two people: who owes, to whom and how much, trips included.
- Individual expenses, which stay out of the split and count only for the person who paid.
- Adding, editing and deleting expenses and payments.

**Trips**, in two sections: Trip and Compare

- The cost of each trip, with a donut showing the share of each category, and what each person pays: flights and lodging are split in half, everything else follows the household split.
- Each category holds its own expenses. An expense entered in Household spending can be moved to a trip, keeping who paid.
- With an end date, the cost per day, counting the first and the last day.
- A chart comparing the trips, in total or for one person.
- Trip expenses with a payer count in the settlement, each with its own split.
- Trip expenses count in the spending totals, in the month of their own date, and in each person's average and goal. The individual items stay on this screen.

**Payday email**

- Every two weeks, on their own payday, each person gets an email with how much they have to pay or receive, how long until retirement, at what age, and how much is still missing.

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

### 6. Payday email

A second Apps Script, in a project of its own, runs every morning and checks whether it is someone's payday: each person has a first date, and the next ones come every 14 days. It reads the settlement from the spending spreadsheet and the retirement plan from that person's investments spreadsheet, and does the same math as the dashboard. Nobody receives the other person's retirement data. If a value is missing, nothing is sent: it tries again for two more days, and never sends the same payday twice. It only reads the spreadsheets. That script is not in this repository, because it holds the email addresses.

### 7. The main calculations

| Calculation | How it is done |
|---|---|
| Goal | Expected yearly spending ÷ withdrawal rate, calculated in the spreadsheet |
| Retirement | Compound interest with 26 contributions a year, until the invested amount reaches the goal |
| Next investment | Split among the classes below target, in the proportion calculated in the `Invest` tab |
| Settlement | What each person spent on shared expenses, minus their share, plus what they paid the other, minus what they received. Trip expenses with a payer count with their own split |
| Average spending | Last 12 closed months, trips included, each expense in the month of its date |
| Trip cost per day | Total of the trip ÷ days, counting the first and the last |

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
└── docs/                    Diagrams, light and dark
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

- The payday email goes out through a personal Gmail account, within its free daily limit.
- Prices come from `GOOGLEFINANCE`: they can be delayed, and some assets have no quote.
- The settlement works for two people only.
- This is a personal tool, not investment advice.

---

Built with the help of [Claude Code](https://claude.com/claude-code).
