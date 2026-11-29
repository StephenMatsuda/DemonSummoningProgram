// Boot sequence, after "Devil Summoning Program – Boot Sequence Design".
// About 5 seconds: console text, a glitch, the emblem and title light up, then the welcome line.
// The very first launch always plays in full; later a tap skips to the end. A tap at the end continues.

import { esc } from './dom.js';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function consoleLines(rosterCount, returning) {
  const L = [
    ['COMP BIOS rev.666 :: cold start'],
    ['> checking memory ................ 8192 MB ', 'OK'],
    ['> mounting /dev/akasha ........... ', 'OK'],
    ['> loading magatsuhi driver ....... ', 'OK'],
    ['> aligning summoning circle ...... 6/6 vertices ', 'OK'],
    ['> opening compendium ............. ', `${rosterCount} demons registered`],
    ['> searching for nahobino link .... ', 'SIGNAL FOUND'],
    ['> connecting to the netherworld .. ', 'OK'],
    ['! WARNING: all contracts are binding', null, 'warn'],
  ];
  if (returning) L.push(['> user profile ................... ', 'FOUND'], ['> restoring contract ............. ', 'DONE']);
  else L.push(['> user profile ................... ', 'NOT FOUND'], ['> creating new life .............. ', 'DONE']);
  L.push([''], ['DEVIL SUMMONING PROGRAM v1.0 :: initializing']);
  return L;
}

/**
 * Plays the boot sequence. Resolves when the player taps at the end.
 * opts: {rosterCount, name (returning player), allowSkip}
 */
export function playBoot({ rosterCount, name = null, allowSkip = true }) {
  return new Promise(resolve => {
    const root = document.createElement('div');
    root.className = 'boot';
    root.innerHTML = `
      <div class="boot-console" aria-hidden="true"></div>
      <div class="boot-logo">
        <img class="boot-emblem" src="images/boot/emblem.png" alt="">
        <img class="boot-title" src="images/boot/title.png" alt="Devil Summoning Program v1.0">
        <div class="boot-welcome" aria-live="polite"></div>
        <div class="boot-tap">Tap to begin</div>
      </div>`;
    document.body.appendChild(root);
    const con = root.querySelector('.boot-console');
    const emblem = root.querySelector('.boot-emblem');
    const title = root.querySelector('.boot-title');
    const welcome = root.querySelector('.boot-welcome');
    const tap = root.querySelector('.boot-tap');
    const welcomeText = `Welcome to your new life, ${name || 'Summoner'}.`;
    let skipped = false, done = false;

    const finishFrame = () => {
      root.classList.add('skip');
      con.classList.add('hidden');
      emblem.classList.add('on'); emblem.classList.add('idle');
      title.classList.add('on');
      welcome.textContent = welcomeText;
      tap.classList.add('on');
      done = true;
    };

    root.addEventListener('click', () => {
      if (done) { root.remove(); resolve(); return; }
      if (allowSkip) { skipped = true; finishFrame(); }
    });

    (async () => {
      const lines = consoleLines(rosterCount, !!name);
      const charDelay = 3;
      for (const [text, status, cls] of lines) {
        if (skipped) return;
        const row = document.createElement('div');
        if (cls) row.className = cls;
        con.appendChild(row);
        await typeInto(row, text, charDelay, () => skipped);
        if (status) {
          await sleep(40);
          const s = document.createElement('span'); s.className = 'ok'; s.textContent = status; row.appendChild(s);
        }
      }
      const cursor = document.createElement('span'); cursor.className = 'cursor'; cursor.innerHTML = '&nbsp;';
      con.lastChild.appendChild(cursor);
      await sleep(300); if (skipped) return;
      if (!reduced()) { con.classList.add('glitch'); await sleep(33); con.classList.remove('glitch'); await sleep(33); }
      con.classList.add('fade'); await sleep(300); if (skipped) return;
      con.classList.add('hidden');
      emblem.classList.add('on'); await sleep(800); if (skipped) return;
      if (!reduced()) { emblem.classList.add('pulse'); await sleep(400); emblem.classList.remove('pulse'); }
      title.classList.add('on'); await sleep(450); if (skipped) return;
      await typeInto(welcome, welcomeText, 22, () => skipped); if (skipped) return;
      tap.classList.add('on'); emblem.classList.add('idle');
      done = true;
    })();
  });
}

async function typeInto(el, text, delay, stop) {
  const node = document.createTextNode('');
  el.appendChild(node);
  // Type a few characters per frame so 3 ms per character stays smooth on phones.
  const perTick = Math.max(1, Math.round(16 / delay));
  for (let i = 0; i < text.length; i += perTick) {
    if (stop()) { node.data = text; return; }
    node.data = text.slice(0, i + perTick);
    await sleep(16);
  }
}

export { esc };
