// Party screen, version 3 (the user's red and beige design, 2026-12-09). TEST ONLY: shown with ?look=3, and not in GM
// mode (GM keeps the old screen); everyone else gets party.js.
//
// Everything is placed in the user's mock pixels (1125 wide, --u = one mock pixel on screen). The pieces come from the
// user's two sheets, each placed with its own scale and offset (S2, S3 below, found by lining the pieces up with the
// mock): the red header, the character bar, Bag, the beige demon bars, the little arrows, the brackets round the name,
// the logo plate, and the wheel. The wheel's six name plates were emptied; the names are live text (EB Garamond SemiBold)
// on the same circle. The six picture windows under the plates show the demons' pictures. The wheel turns a sixth of
// a circle at a time; the demon at the top is the selected one and its Lv, HP and MP show in the beige bar.
//
// The moving background (rain.js) shows behind everything. Pressed buttons glow for a moment, as on the start screen.

import { mount, html, raw, esc, characterPic, flickerName, imageName } from './dom.js';
import { maxHp, maxMp } from '../model.js';
import { flash } from './login-v3.js';

const DIR = 'images/home/v3/party/';
const S2 = { s: 0.905, x: -228, y: 21 };         // sheet 2 (red and beige pieces) → mock pixels
const S3 = { s: 1.4535, x: -371.2, y: 25.7 };    // sheet 3 (logo, wheel) → mock pixels
const box2 = ([x0, y0, x1, y1]) => [S2.s * x0 + S2.x, S2.s * y0 + S2.y, S2.s * (x1 - x0), S2.s * (y1 - y0)]; // left, top, w, h
const box3 = ([x0, y0, x1, y1]) => [S3.s * x0 + S3.x, S3.s * y0 + S3.y, S3.s * (x1 - x0), S3.s * (y1 - y0)];

// piece: file, where it sits on its sheet [x0, y0, x1, y1]
const PIECE = {
  header: ['p-header.webp', box2([453, 1, 1501, 250])],
  bracketTr: ['p-bracket-tr.webp', box2([1137, 281, 1480, 366])],
  bracketBl: ['p-bracket-bl.webp', box2([265, 360, 797, 506])],
  char: ['p-char.webp', box2([0, 496, 1220, 1019])],
  bag: ['p-bag.webp', box2([1182, 491, 1467, 1015])],
  demon: ['p-demon.webp', box2([223, 1043, 867, 1425])],
  right: ['p-right.webp', box2([1360, 1045, 1999, 1427])],
  arrowL: ['p-arrow-l.webp', box2([858, 1647, 994, 1860])],
  arrowR: ['p-arrow-r.webp', box2([1233, 1647, 1369, 1860])],
  logo: ['p-logo.webp', box3([271, 1, 598, 153])],
};
// The wheel: a square crop of sheet 3 around its centre (790.25, 1208.5); it turns about that point
const WHEEL_CROP = [179, 598, 1401, 1820], WHEEL_C = [790.25, 1208.5], WHEEL = 1222;
const WHEEL_BOX = box3(WHEEL_CROP);
const PLATE_R = 518.5, PLATE_FONT = 37, PLATE_MAX = 272; // the names' circle (sheet 3 pixels), size, and the longest name that fits
const PIC_BOX = [457, 149, 309];                          // the top picture window inside the crop: left, top, side
const SLOTS = 6;

// The four white tracks (HP/MP of the character bar and of the beige bar): corners on sheet 2
const TRACK = {
  hp: { tl: [433, 754], tr: [716, 722], br: [704, 789], bl: [431, 818] },
  mp: { tl: [434, 851], tr: [696, 825], br: [690, 887], bl: [433, 917] },
  dhp: { tl: [667, 1111], tr: [837, 1087], br: [838, 1128], bl: [668, 1169] },
  dmp: { tl: [666, 1193], tr: [836, 1153], br: [836, 1195], bl: [666, 1246] },
};
// The picture field in the character bar (the red parallelogram's inside), on sheet 2
const PARA = { tl: [766, 567], tr: [1150, 545], br: [1042, 847], bl: [721, 882] };

const NAME_X = 561.5, NAME_Y = 377.5, NAME_PX = 112, NAME_PAD = 60; // the player's name between the brackets
const TAP = { out: [760, 60, 365, 155], char: [0, 466, 876, 460], pick: [546, 940, 450, 560] }; // left, top, w, h (mock pixels)

const px = v => `calc(var(--u) * ${+v.toFixed(2)})`;
const place = ([l, t, w, h]) => `left:${px(l)};top:${px(t)};width:${px(w)};height:${px(h)}`;
const pic = key => { const [l, t, w, h] = PIECE[key][1]; return `<img class="v3p-piece" src="${DIR}${PIECE[key][0]}" alt="" style="${place([l, t, w, h])}">`; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lvSize = (n, base) => base * Math.min(1, 2 / Math.max(1, String(n ?? "").length)); // a three-digit level shrinks to fit
const mod = (n, m) => ((n % m) + m) % m;
const pct = (v, max) => clamp(v / Math.max(1, max), 0, 1);

// A track's place and the shape of its fill (a slanted bar: the fill's end is slanted the same way)
const toMock = ([x, y]) => [S2.s * x + S2.x, S2.s * y + S2.y];
function geom(q) {
  const [tl, tr, br, bl] = [q.tl, q.tr, q.br, q.bl].map(toMock);
  const l = Math.min(tl[0], bl[0], tr[0], br[0]), t = Math.min(tl[1], tr[1], bl[1], br[1]);
  const w = Math.max(tl[0], bl[0], tr[0], br[0]) - l, h = Math.max(tl[1], tr[1], bl[1], br[1]) - t;
  const rel = ([x, y]) => [(x - l) / w * 100, (y - t) / h * 100];
  const ang = Math.atan2((tr[1] - tl[1]) + (br[1] - bl[1]), (tr[0] - tl[0]) + (br[0] - bl[0])) * 180 / Math.PI;
  return { l, t, w, h, tl: rel(tl), tr: rel(tr), br: rel(br), bl: rel(bl), ang, cx: l + w / 2, cy: t + h / 2 };
}
const fillShape = (g, f) => {
  const mix = (a, b) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
  return `polygon(${[g.tl, mix(g.tl, g.tr), mix(g.bl, g.br), g.bl].map(p => `${p[0].toFixed(2)}% ${p[1].toFixed(2)}%`).join(',')})`;
};
const GEOM = Object.fromEntries(Object.entries(TRACK).map(([k, q]) => [k, geom(q)]));

// The wheel stays where it was when the screen is drawn again (opening a demon and coming back, a sync)
let rot = 0;      // degrees, summed (never wrapped, so the last slot to the first turns the short way)
let turning = false;
let owner = "";   // whose wheel it is: a different account starts at the first slot

export function showPartyV3({ account, data, onOpen, onBag, onLogout, onLevelUp, onOffer, onFusion, onNotes }) {
  if (owner !== account.name) { owner = account.name; rot = 0; }
  const c = account.character, demons = account.demons;
  const slotName = k => (demons[k] ? demons[k].name : k >= account.slotsOpen ? '×' : 'Empty');
  const sel = () => mod(Math.round(-rot / 60), SLOTS);

  // The buttons that replace the old banners (they have no place in the mock: kept under the name, pushing the rest down)
  const banners = [];
  if (account.pendingLevels > 0) banners.push(['levelup', `LEVEL UP${account.pendingLevels > 1 ? ` ×${account.pendingLevels}` : ''} · tap to continue`]);
  if ((account.skillOffers || []).length) banners.push(['offer', 'NEW SKILL OFFERED · tap to see']);
  if ((account.fusionOffers || []).length) banners.push(['fusion', 'FUSION · pick inherited skills']);
  const dy = banners.length ? 24 + 96 * banners.length : 0;

  const track = (id, f, text, size) => {
    const g = GEOM[id];
    return `<div class="v3p-fill" id="v3p-${id}" style="${place([g.l, g.t, g.w, g.h])};clip-path:${fillShape(g, f)}"></div>
      <span class="v3p-num" id="v3p-${id}-n" style="left:${px(g.cx)};top:${px(g.cy)};font-size:${px(size)};transform:translate(-50%,-50%) rotate(${g.ang.toFixed(2)}deg)">${text}</span>`;
  };
  const stat = (x, hpId, mpId, size) => {
    if (!x) return track(hpId, 0, '', size) + track(mpId, 0, '', size);
    const hm = maxHp(x, data), mm = maxMp(x, data);
    return track(hpId, pct(x.hp, hm), `${x.hp} / ${hm}`, size) + track(mpId, pct(x.mp, mm), `${x.mp} / ${mm}`, size);
  };

  // the character's picture inside the red parallelogram
  const para = (() => {
    const pts = [PARA.tl, PARA.tr, PARA.br, PARA.bl].map(toMock);
    const l = Math.min(...pts.map(p => p[0])) - 1, t = Math.min(...pts.map(p => p[1])) - 1;
    const w = Math.max(...pts.map(p => p[0])) + 1 - l, h = Math.max(...pts.map(p => p[1])) + 1 - t;
    const poly = pts.map(p => `${((p[0] - l) / w * 100).toFixed(2)}% ${((p[1] - t) / h * 100).toFixed(2)}%`).join(',');
    return `<div class="v3p-para" style="${place([l, t, w, h])};clip-path:polygon(${poly})">${characterPic(c, 'v3p-cpic')}</div>`;
  })();

  // wheel: pictures (each in its masked window, turned to its place), the art, the names
  const wheel = (() => {
    const [wl, wt, ws] = [WHEEL_BOX[0], WHEEL_BOX[1], WHEEL_BOX[2]];
    const pc = v => `${(v / WHEEL * 100).toFixed(3)}%`;
    const wedges = Array.from({ length: SLOTS }, (_, k) => {
      const d = demons[k], name = d ? imageName(d.demon || d.name) : '';
      return `<div class="v3p-wedge" data-slot="${k}" style="transform:rotate(${k * 60}deg)">${d
        ? `<div class="v3p-pic" style="left:${pc(PIC_BOX[0])};top:${pc(PIC_BOX[1])};width:${pc(PIC_BOX[2])};height:${pc(PIC_BOX[2])}"><img class="ph-img" src="images/demons/${name}.png" alt="" style="visibility:hidden" onload="compFrame(this,'${esc(name)}')" onerror="this.remove()"></div>` : ''}</div>`;
    }).join('');
    const [cx, cy] = WHEEL_C, arc = `M ${cx - PLATE_R} ${cy} A ${PLATE_R} ${PLATE_R} 0 0 1 ${cx + PLATE_R} ${cy}`;
    const names = Array.from({ length: SLOTS }, (_, k) =>
      `<g transform="rotate(${k * 60} ${cx} ${cy})"><text class="v3p-nm" font-size="${PLATE_FONT}"><textPath href="#v3p-arc" startOffset="50%">${esc(slotName(k))}</textPath></text></g>`).join('');
    return `<div class="v3p-wheel" style="${place([wl, wt, ws, ws])};transform:rotate(${rot}deg)">
      ${wedges}
      <img class="v3p-wheel-art" src="${DIR}p-wheel.webp" alt="">
      <svg class="v3p-names" viewBox="${WHEEL_CROP[0]} ${WHEEL_CROP[1]} ${WHEEL} ${WHEEL}" aria-hidden="true"><defs><path id="v3p-arc" d="${arc}"/></defs>${names}</svg></div>`;
  })();

  const d0 = demons[sel()];
  const nameHtml = flickerName(account.name, c.boundDemon);

  mount(html`
    <div class="screen v3party pending" style="--u: calc(min(100vw, 480px) / 1125); min-height: max(100vh, calc(var(--u) * ${1760 + dy}))">
      ${raw(pic('header'))}${raw(pic('logo'))}
      <button class="v3p-tap v3p-btn" data-act="logout" aria-label="Log out" style="${raw(place(TAP.out))}"></button>
      ${raw(`<img class="v3p-piece v3p-brl" src="${DIR}${PIECE.bracketBl[0]}" alt="" style="${place(PIECE.bracketBl[1])}">
        <img class="v3p-piece v3p-brr" src="${DIR}${PIECE.bracketTr[0]}" alt="" style="${place(PIECE.bracketTr[1])}">`)}
      <div class="v3p-player" style="left:${raw(px(NAME_X))};top:${raw(px(NAME_Y))}">${raw(nameHtml)}</div>
      ${banners.length ? raw(`<div class="v3p-banners" style="top:${px(486)}">${banners.map(([act, label]) => `<button class="btn levelup-banner" data-act="${act}">${esc(label)}</button>`).join('')}</div>`) : ''}
      <div class="v3p-lower" style="transform:translateY(${raw(px(dy))})">
        ${raw(wheel)}
        ${raw(pic('right'))}
        ${raw(pic('demon'))}
        ${raw(pic('arrowL'))}${raw(pic('arrowR'))}
        <button class="v3p-tap v3p-btn v3p-arrow" data-act="prev" aria-label="Previous demon" style="${raw(place(PIECE.arrowL[1]))}"></button>
        <button class="v3p-tap v3p-btn v3p-arrow" data-act="next" aria-label="Next demon" style="${raw(place(PIECE.arrowR[1]))}"></button>
        <button class="v3p-tap v3p-pick" data-act="pick" aria-label="Open the demon on top" style="${raw(place(TAP.pick))}"></button>
        <span class="v3p-lv v3p-lv-d" id="v3p-dlv" style="left:${raw(px(194))};top:${raw(px(1240.4))};font-size:${raw(px(lvSize(d0?.level, 76)))}">${d0 ? d0.level : ''}</span>
        ${raw(stat(d0, 'dhp', 'dmp', 38))}
        ${raw(pic('char'))}
        ${raw(para)}
        ${raw(pic('bag'))}
        <span class="v3p-lv" style="left:${raw(px(222))};top:${raw(px(710.5))};font-size:${raw(px(lvSize(c.level, 190)))}">${c.level}</span>
        ${raw(stat(c, 'hp', 'mp', 42))}
        <button class="v3p-tap v3p-btn v3p-char" data-act="open-char" aria-label="Open ${esc(c.name)}" style="${raw(place(TAP.char))}"></button>
        <button class="v3p-tap v3p-btn v3p-bagtap" data-act="bag" aria-label="Bag" style="${raw(place(PIECE.bag[1]))}"></button>
      </div>
      <button class="btn notes-fab" data-act="notes" aria-label="Notes"><span class="fab-icon">✎&#xFE0E;</span></button>
    </div>`, {
    logout: el => flash(el, onLogout, document.querySelector('.v3p-piece[src$="p-header.webp"]')),
    levelup: el => flash(el, onLevelUp), offer: el => flash(el, onOffer), fusion: el => flash(el, onFusion), notes: onNotes,
    bag: el => flash(el, onBag, document.querySelector('.v3p-piece[src$="p-bag.webp"]')),
    'open-char': el => flash(el, () => onOpen(c.id), document.querySelector('.v3p-piece[src$="p-char.webp"]')),
    pick: el => {
      const d = demons[sel()];
      if (d) flash(el, () => onOpen(d.id), document.querySelector(`.v3p-wedge[data-slot="${sel()}"]`));
    },
    prev: el => flash(el, () => turn(-1), document.querySelector('.v3p-piece[src$="p-arrow-l.webp"]')),
    next: el => flash(el, () => turn(1), document.querySelector('.v3p-piece[src$="p-arrow-r.webp"]')),
  });

  // The beige bar shows the demon on top. Called as the wheel starts turning.
  const showSel = () => {
    const d = demons[sel()];
    const lv = document.getElementById('v3p-dlv'); lv.textContent = d ? d.level : ''; lv.style.fontSize = px(lvSize(d?.level, 76));
    for (const [id, f, text] of d
      ? [['dhp', pct(d.hp, maxHp(d, data)), `${d.hp} / ${maxHp(d, data)}`], ['dmp', pct(d.mp, maxMp(d, data)), `${d.mp} / ${maxMp(d, data)}`]]
      : [['dhp', 0, ''], ['dmp', 0, '']]) {
      document.getElementById(`v3p-${id}`).style.clipPath = fillShape(GEOM[id], f);
      document.getElementById(`v3p-${id}-n`).textContent = text;
    }
  };
  const wheelEl = document.querySelector('.v3p-wheel');
  const turn = dir => { // dir +1: the next demon comes to the top (the wheel turns against the clock)
    if (turning) return;
    turning = true;
    rot -= dir * 60;
    wheelEl.style.transform = `rotate(${rot}deg)`;
    showSel();
    setTimeout(() => { turning = false; }, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 700);
  };

  fit(c, account);
}

// Once the font is in: the names on the wheel shrink to fit their plates, and the brackets move in (and shrink a little)
// to hug the player's name; their widest state is the design's own. The name's size follows the longer of the player's
// name and the demon's (a Nahobino's name flickers), so the brackets don't jump.
async function fit(c, account) {
  const stage = document.querySelector('.v3party');
  try { await document.fonts.load(`600 ${NAME_PX}px "DSP Garamond"`); } catch { /* the fallback font is measured instead */ }
  if (!stage?.isConnected) return;
  try { placeNameAndBrackets(stage, c, account); } finally { stage.classList.remove('pending'); }
}
function placeNameAndBrackets(stage, c, account) {
  for (const t of stage.querySelectorAll('.v3p-nm')) {
    const len = t.getComputedTextLength();
    if (len > PLATE_MAX) t.setAttribute('font-size', (PLATE_FONT * PLATE_MAX / len).toFixed(2));
  }
  const ctx = document.createElement('canvas').getContext('2d');
  ctx.font = `600 ${NAME_PX}px "DSP Garamond", Georgia, serif`;
  const w0 = Math.max(ctx.measureText(account.name).width, c.boundDemon ? ctx.measureText(c.boundDemon).width : 0);
  const [blL, blT, blW, blH] = PIECE.bracketBl[1], [trL, trT, trW] = PIECE.bracketTr[1];
  const room = trL + trW - blL;                                   // the widest the brackets stand (the design's own)
  const size = Math.min(NAME_PX, NAME_PX * (room - 2 * NAME_PAD) / Math.max(1, w0));
  const zone = Math.min(room, w0 * size / NAME_PX + 2 * NAME_PAD);
  const k = clamp(0.55 + 0.45 * (zone - 300) / (room - 300), 0.55, 1);
  const left = NAME_X - zone / 2, right = NAME_X + zone / 2;
  stage.style.setProperty('--nm', size.toFixed(2));
  stage.querySelector('.v3p-brl').style.transform = `translateX(${px(left - blL)}) scale(${k.toFixed(3)})`;
  stage.querySelector('.v3p-brr').style.transform = `translateX(${px(right - (trL + trW))}) scale(${k.toFixed(3)})`;
}
