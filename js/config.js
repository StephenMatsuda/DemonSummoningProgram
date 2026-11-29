// The one setting the app needs: where the mailbox lives.
// After deploying the Google Sheet script (see SETUP-MAILBOX.md), paste its Web app URL here:
//   export const MAILBOX_URL = 'https://script.google.com/macros/s/…/exec';
// 'local' is a test mailbox inside this browser only (for trying things on one computer).
// '' turns syncing off: the app still works, it just doesn't talk to the GM.

export const MAILBOX_URL = 'https://script.google.com/macros/s/AKfycbyubUniaYyKuTevUU-MmNRooWzkUedIkyBiTZ2fFjFshQIiGHxWZ4dY_VTRm7uW_CTygw/exec';

// How often an open phone checks the mailbox, in milliseconds (about once a minute).
export const SYNC_EVERY = 60_000;
