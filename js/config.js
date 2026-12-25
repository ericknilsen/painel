// Identifiers, not passwords: on their own they give no access to anything.
const CONFIG = {
  clientId: '440554771447-iet5psidmsipot0lorlnbfe357qu0v7g.apps.googleusercontent.com', // OAuth client ID, ends in .apps.googleusercontent.com
  // One portfolio per person, in the same order as the Aggregate tab of the spending sheet. The dashboard opens the first one the Google account can read.
  // `history` is the spreadsheet with the monthly snapshots; without it, the dashboard does not show the trend.
  portfolios: [
    { spreadsheet: '1q03iUk5iZyJUJGr73kox8D-0GAZsy4899Oyk8pxtZI4', history: '1bwxnIvRYlQl1iENmaU-U4BTy1OYKCOscsI1LBO8Cg78' },
    { spreadsheet: '1adRsdatX0iYpMFrWN7nDMEaKDVhsgsr98HPXHYtLxXY' },
  ],
  spending: '1u_eTSrhJIILvUnUsG3HdtqRZXnDybReUHZAtTehadZw', // household spending, in a separate spreadsheet
  trips: '174I34AMrszNQsDCLGqzor9DTRdr0r_gpFGPww8V2wSI', // trips, one row each, shared by the same people
};
