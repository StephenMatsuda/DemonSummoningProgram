// Demon Summoning Program (DSP). Starts the app and moves between screens.

import { loadRules } from './rules/parse.js';
import { listAccounts, loadAccount, saveAccount, hasBooted, markBooted } from './store.js';
import { createCharacter, createAccount, renameOldSkills, catchUpNamedBuild, ensureWeapons } from './model.js';
import { unlockFor } from './commands.js';
import { registerCustomSkills, registerCustomWeapons } from './rules/parse.js';
import { playBoot } from './ui/boot.js';
import { showLogin, NAME_MAX } from './ui/login.js';
import { showLoginV3, wantsV3 } from './ui/login-v3.js'; // test start screen, ?look=3 only
import { showCreate } from './ui/create.js';
import { showParty } from './ui/party.js';
import { showPartyV3 } from './ui/party-v3.js'; // test party screen, ?look=3 only (not in GM mode)
import { mount, toast, dialog, esc } from './ui/dom.js';
import { showDetail } from './ui/detail.js';
import { showBag } from './ui/bag.js';
import { showLevelUp } from './ui/levelup.js';
import { showOffer } from './ui/offers.js';
import { showFusion } from './ui/fusion.js';
import { showNotes } from './ui/notes.js';
import { showAdmin } from './ui/admin.js';
import { startSync, stopSync } from './sync.js';
import { checkAdmin, mailboxReady } from './mailbox.js';

const app = { data: null, account: null, screen: null };

async function fetchText(path) {
  const r = await fetch(path, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.text();
}

async function start() {
  mount('<div class="screen login"><div class="mono dim" style="text-align:center">Demon Summoning Program starting…</div></div>');
  try {
    app.data = await loadRules(fetchText);
    app.rulesText = await fetchText('rules/skills.md');
    app.data.rulesText = app.rulesText;
  } catch (e) {
    mount(`<div class="screen"><h1 class="mono">Demon Summoning Program can't read its rules</h1><pre class="note">${esc(e.message)}</pre></div>`);
    return;
  }
  if (!hasBooted() && !listAccounts().length) {
    await playBoot({ rosterCount: app.data.rosterCount, allowSkip: false });
    markBooted();
  }
  login();
}

function login() {
  app.screen = 'login';
  stopSync();
  (wantsV3() ? showLoginV3 : showLogin)({
    onOpen: async name => {
      const acc = loadAccount(name);
      if (!acc) { toast(`No save for ${name} on this phone.`); return; }
      app.account = renameOldSkills(acc);
      registerCustomSkills(app.data, acc.customSkills); // skills the GM made up for this account
      registerCustomWeapons(app.data, acc.customWeapons);
      ensureWeapons(app.account, app.data); // saves from before weapons get the one for their attack
      saveAccount(app.account);
      await playBoot({ rosterCount: app.data.rosterCount, name: acc.name, allowSkip: true });
      enter();
    },
    onNew: name => create(name),
    onAdmin: code => admin(code),
  });
}

function create(name) {
  app.screen = 'create';
  showCreate({
    name, data: app.data,
    onBack: () => login(),
    onDone: picks => {
      const character = createCharacter(picks, app.data);
      app.account = createAccount(picks.name, character);
      unlockFor(app.account, { demon: character }, app.data); // Marie's template starts with Nuclear unlocked
      saveAccount(app.account);
      enter();
    },
  });
}

/** An account is open: start syncing with the mailbox and show the party. */
async function enter() {
  if (catchUpNamedBuild(app.account, app.data)) save();
  startSync({ getAccount: () => app.account, data: app.data, onResult: onSync });
  party();
  await askDemonName();
}

// A Nahobino made before demon names existed (or whose save lost it) names their demon once; the party screen waits.
async function askDemonName() {
  const c = app.account?.character;
  while (c && c.origin === 'Nahobino' && !c.boundDemon && app.screen === 'party') {
    await dialog({
      title: 'Name your demon',
      body: `<p>You're a Nahobino: a demon is fused with you. Give it a name, any name you like. Now and then your name flickers to show it.</p>
        <input id="demon-name" class="field" maxlength="${NAME_MAX}" autocomplete="off" placeholder="Your demon's name">`,
      buttons: [{ label: 'Done', value: true, primary: true }],
    });
    const n = (dialog.values['demon-name'] || '').trim().replace(/\s+/g, ' ').slice(0, NAME_MAX);
    if (n) { c.boundDemon = n; save(); party(); }
  }
}

async function onSync({ popups, deleted }) {
  if (deleted) {
    // The GM deleted the open account: it's already gone from this phone.
    stopSync();
    app.account = null;
    for (const p of popups) await dialog({ title: 'Demon Summoning Program', body: `<p>${esc(p)}</p>` });
    login();
    return;
  }
  for (const p of popups) await dialog({ title: 'Demon Summoning Program', body: `<p>${esc(p)}</p>` });
  if (app.screen === 'party') party();
  else if (popups.length === 0) toast('Updated by the GM.');
}

function party() {
  app.screen = 'party';
  (wantsV3() && !app.account.gm ? showPartyV3 : showParty)({
    account: app.account, data: app.data,
    onOpen: id => { app.screen = 'detail'; showDetail({ account: app.account, data: app.data, id, save, rulesText: app.rulesText, onBack: party }); },
    onBag: () => { app.screen = 'bag'; showBag({ account: app.account, data: app.data, save, onBack: party }); },
    onField: id => { app.account.field = id; save(); party(); },
    onLogout: () => { app.account = null; login(); },
    onLevelUp: () => { app.screen = 'levelup'; showLevelUp({ account: app.account, data: app.data, save, onDone: party }); },
    onOffer: () => { app.screen = 'offer'; showOffer({ account: app.account, data: app.data, save, onDone: party }); },
    onFusion: () => { app.screen = 'fusion'; showFusion({ account: app.account, data: app.data, save, onDone: party }); },
    onNotes: () => { app.screen = 'notes'; showNotes({ name: app.account.name, onBack: party }); },
  });
}

// The GM code is typed in the home screen's black field (GM button, top right). Returns why it didn't open, if it didn't.
async function admin(code) {
  if (!mailboxReady()) return 'The mailbox isn\'t set up yet (see SETUP-MAILBOX.md).';
  try { await checkAdmin(code); } catch (e) { return /code/i.test(e.message) ? 'Wrong GM code.' : `Mailbox: ${e.message}`; }
  app.screen = 'admin';
  showAdmin({ data: app.data, adminCode: code, onExit: login });
  return '';
}

export function save() { if (app.account) saveAccount(app.account); }
export { app };

// Developer hook for testing: compDev.giveLevels(2) in the console.
window.compDev = {
  giveLevels(n = 1) { if (!app.account) return 'Open an account first.'; app.account.pendingLevels = (app.account.pendingLevels || 0) + n; save(); party(); return `${app.account.name}: ${app.account.pendingLevels} level(s) waiting`; },
};

// Offline support: the service worker keeps the app's own copy on the phone.
// When a new version has been stored, the open page still runs the old one: offer a reload.
if ('serviceWorker' in navigator) {
  const hadController = !!navigator.serviceWorker.controller; // false on the very first visit: nothing to update then
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) showUpdateBar(); });
  navigator.serviceWorker.register('sw.js')
    .then(reg => {
      // A home-screen app often resumes instead of reopening: look for a new version on every return too.
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
    })
    .catch(e => console.warn('Offline support not available:', e.message));
}

function showUpdateBar() {
  if (document.querySelector('.update-bar')) return;
  const bar = document.createElement('button');
  bar.className = 'update-bar';
  bar.textContent = 'New version ready: tap to update';
  bar.onclick = () => location.reload();
  document.body.appendChild(bar);
}

start();
