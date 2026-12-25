/* Mobile / touch optimisation test: emulates phones (landscape + portrait), drives touch controls. */
const { chromium } = require('playwright');
const path = require('path'); const fs = require('fs');

const pass = [], fail = [];
function check(name, cond, extra){ (cond?pass:fail).push(name); console.log((cond?'PASS ':'FAIL ')+name+(extra!==undefined?' '+JSON.stringify(extra):'')); }

(async () => {
  const file = path.resolve(process.argv[2] || 'dist/legion-of-shadows.html');
  const tag = process.argv[3] || 'mobile';
  const outDir = path.resolve(__dirname, '..', 'reviews', tag);
  fs.mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });

  // ---------- landscape phone (844x390) ----------
  const ctx = await browser.newContext({ viewport:{width:844,height:390}, deviceScaleFactor:2, isMobile:true, hasTouch:true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', m => { if (m.type()==='error') errors.push('console: '+m.text()); });
  page.on('pageerror', e => errors.push('pageerror: '+e.message));
  await page.goto('file://' + file);
  await page.waitForTimeout(1500);
  const shot = async (n) => { await page.waitForTimeout(200); await page.screenshot({ path: path.join(outDir, n + '.png') }); };
  await shot('01-mobile-title');

  const titleFit = await page.evaluate(()=>{
    const els=[...document.querySelectorAll('#scr-title .btn, #scr-title .title-main')];
    const bad=[];
    for(const e of els){ const r=e.getBoundingClientRect(); if(r.top<-1||r.left<-1||r.bottom>window.innerHeight+1||r.right>window.innerWidth+1) bad.push((e.className||e.tagName)+':'+Math.round(r.top)+'..'+Math.round(r.bottom)); }
    return bad;
  });
  check('landscape title screen fits viewport', titleFit.length===0, titleFit);
  check('touch detected', await page.evaluate(()=>LS_TEST.isTouch()));
  check('touch body class', await page.evaluate(()=>document.body.classList.contains('touch')));
  const info0 = await page.evaluate(()=>LS_TEST.info());
  check('mobile renderer configured', info0.touch && info0.bloom==='cheap' && info0.quality==='low', info0);
  check('no horizontal overflow', await page.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth + 1));

  // tap INICIAR JOGO (real touch)
  await page.tap('[data-act="start"]');
  await page.waitForTimeout(900);
  check('game started by tap', (await page.evaluate(()=>LS_TEST.state()))==='playing');
  await shot('02-mobile-hud');
  const hudVisible = await page.evaluate(()=>{
    const ids=['touch-ui','tb-fire','tb-reload','tb-extract','tb-cmd','tb-ads','tb-pause','stick-zone','look-zone'];
    return ids.every(id=>{ const el=document.getElementById(id); if(!el) return false; const r=el.getBoundingClientRect(); const cs=getComputedStyle(el); return cs.display!=='none' && r.width>10 && r.height>10; });
  });
  check('touch controls visible', hudVisible);
  const overlapCheck = async (pg)=>{
    return await pg.evaluate(()=>{
      const els=[...document.querySelectorAll('.tbtn, #stick-base')].filter(e=>getComputedStyle(e).display!=='none' && e.offsetParent!==null);
      const rs=els.map(e=>({id:e.id||e.className, r:e.getBoundingClientRect()}));
      const bad=[]; const W=window.innerWidth, H=window.innerHeight;
      for(const a of rs){ if(a.r.left<-1 || a.r.top<-1 || a.r.right>W+1 || a.r.bottom>H+1) bad.push('out:'+a.id); }
      for(let i=0;i<rs.length;i++) for(let j=i+1;j<rs.length;j++){
        const a=rs[i].r, b=rs[j].r;
        const ox=Math.min(a.right,b.right)-Math.max(a.left,b.left), oy=Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top);
        if(ox>2 && oy>2) bad.push(rs[i].id+'x'+rs[j].id+'('+Math.round(ox)+'x'+Math.round(oy)+')');
      }
      return bad;
    });
  };
  const ovL = await overlapCheck(page);
  check('landscape touch targets do not overlap', ovL.length===0, ovL);
  const hintHidden = await page.evaluate(()=>getComputedStyle(document.getElementById('hint-bar')).display==='none');
  check('desktop hint bar hidden on touch', hintHidden);

  // --- joystick drag: forward (up) should move the player
  await page.evaluate(()=>{ LS_TEST.teleport(16, 21, -Math.PI/2); LS_TEST.setGod(true); });
  const before = await page.evaluate(()=>({x:LS.C.player.x, y:LS.C.player.y}));
  await page.evaluate(()=>{
    const z = document.getElementById('stick-zone');
    const r = z.getBoundingClientRect();
    const cx = r.left + r.width*0.5, cy = r.top + r.height*0.7;
    const mk = (t, x, y) => z.dispatchEvent(new PointerEvent(t, {pointerId:7, clientX:x, clientY:y, bubbles:true, cancelable:true, pointerType:'touch'}));
    mk('pointerdown', cx, cy);
    mk('pointermove', cx, cy - 40);
    mk('pointermove', cx, cy - 90);
    window.__stick = {cx, cy};
  });
  await page.waitForTimeout(600);
  const inp = await page.evaluate(()=>LS_TEST.input());
  const mid = await page.evaluate(()=>({x:LS.C.player.x, y:LS.C.player.y, run:LS_TEST.input().ay}));
  check('joystick drives forward analog', inp.ay > 0.5 && mid.y < before.y - 0.5, {ay:+inp.ay.toFixed(2), fromY:+before.y.toFixed(2), toY:+mid.y.toFixed(2)});
  await shot('03-mobile-moving');
  await page.evaluate(()=>{
    const z = document.getElementById('stick-zone');
    const s = window.__stick;
    z.dispatchEvent(new PointerEvent('pointerup', {pointerId:7, clientX:s.cx, clientY:s.cy-90, bubbles:true, pointerType:'touch'}));
  });
  await page.waitForTimeout(200);
  const inp2 = await page.evaluate(()=>LS_TEST.input());
  check('joystick stops on release', Math.abs(inp2.ay) < 0.01, inp2.ay);

  // --- drag on look zone rotates the camera
  const a0 = await page.evaluate(()=>LS.C.player.a);
  await page.evaluate(()=>{
    const z = document.getElementById('look-zone');
    const r = z.getBoundingClientRect();
    const cx = r.left + r.width*0.6, cy = r.top + r.height*0.55;
    const mk = (t,x,y)=>z.dispatchEvent(new PointerEvent(t, {pointerId:9, clientX:x, clientY:y, bubbles:true, cancelable:true, pointerType:'touch'}));
    mk('pointerdown', cx, cy);
    for(let i=1;i<=8;i++) mk('pointermove', cx + i*12, cy - i*3);
    mk('pointerup', cx+96, cy-24);
  });
  await page.waitForTimeout(250);
  const a1 = await page.evaluate(()=>LS.C.player.a);
  check('drag look rotates camera', Math.abs(a1 - a0) > 0.15, {d:+(a1-a0).toFixed(2)});

  // --- fire button (tap and hold)
  await page.evaluate(()=>{ LS_TEST.teleport(16, 21, -Math.PI/2); LS_TEST.aimAtNearest(); });
  const mag0 = await page.evaluate(()=>LS.C.player.mag);
  await page.evaluate(()=>{
    const b = document.getElementById('tb-fire');
    b.dispatchEvent(new PointerEvent('pointerdown', {pointerId:11, bubbles:true, cancelable:true, pointerType:'touch'}));
  });
  await page.waitForTimeout(1300);
  const fireHeld = await page.evaluate(()=>LS_TEST.input());
  await shot('04-mobile-firing');
  await page.evaluate(()=>{
    const b = document.getElementById('tb-fire');
    b.dispatchEvent(new PointerEvent('pointerup', {pointerId:11, bubbles:true, cancelable:true, pointerType:'touch'}));
  });
  await page.waitForTimeout(150);
  const mag1 = await page.evaluate(()=>LS.C.player.mag);
  check('hold-to-fire keeps shooting', fireHeld.fireHeld === true && (mag0 !== mag1 || mag1 === 0), {mag0, mag1, held:fireHeld.fireHeld});
  const afterRel = await page.evaluate(()=>LS_TEST.input().fireHeld);
  check('fire stops on release', afterRel === false);

  // --- reload button
  await page.evaluate(()=>{ LS.C.player.mag = 2; LS.C.player.reloading=false; });
  await page.evaluate(()=>{ const b=document.getElementById('tb-reload'); b.dispatchEvent(new PointerEvent('pointerdown',{pointerId:12,bubbles:true,pointerType:'touch'})); });
  await page.waitForTimeout(200);
  check('reload button starts reload', await page.evaluate(()=>LS.C.player.reloading===true));

  // --- ADS toggle
  await page.evaluate(()=>{ const b=document.getElementById('tb-ads'); b.dispatchEvent(new PointerEvent('pointerdown',{pointerId:13,bubbles:true,pointerType:'touch'})); });
  await page.waitForTimeout(300);
  const adsOn = await page.evaluate(()=>LS.C.player.ads);
  await page.evaluate(()=>{ const b=document.getElementById('tb-ads'); b.dispatchEvent(new PointerEvent('pointerdown',{pointerId:14,bubbles:true,pointerType:'touch'})); });
  await page.waitForTimeout(300);
  const adsOff = await page.evaluate(()=>LS.C.player.ads);
  check('ADS button toggles', adsOn > 0.5 && adsOff < 0.2, {adsOn:+adsOn.toFixed(2), adsOff:+adsOff.toFixed(2)});

  // --- command cycle
  const m0 = await page.evaluate(()=>LS.C.player.armyMode);
  await page.evaluate(()=>{ const b=document.getElementById('tb-cmd'); b.dispatchEvent(new PointerEvent('pointerdown',{pointerId:15,bubbles:true,pointerType:'touch'})); });
  const m1 = await page.evaluate(()=>LS.C.player.armyMode);
  check('command button cycles mode', m0 !== m1, {m0, m1});

  // --- extract button: kill wave, stand near corpse
  await page.evaluate(()=>{
    LS_TEST.killAll(); LS_TEST.step(0.05, 30);
    const c = LS.C.corpses[0]; LS_TEST.teleport(c.x + 0.9, c.y, 0); LS_TEST.giveEnergy(100);
  });
  await page.waitForTimeout(260);
  const ready = await page.evaluate(()=>document.getElementById('tb-extract').classList.contains('ready'));
  check('extract button pulses when body eligible', ready === true);
  await page.evaluate(()=>{ const b=document.getElementById('tb-extract'); b.dispatchEvent(new PointerEvent('pointerdown',{pointerId:16,bubbles:true,pointerType:'touch'})); LS_TEST.step(0.016, 70); });
  await page.waitForTimeout(200);
  check('extract via touch recruits shadow', (await page.evaluate(()=>LS_TEST.shadowCount())) >= 1, await page.evaluate(()=>LS_TEST.shadowCount()));
  await shot('05-mobile-extract');

  // --- pause button
  await page.evaluate(()=>{ const b=document.getElementById('tb-pause'); b.dispatchEvent(new PointerEvent('pointerdown',{pointerId:17,bubbles:true,pointerType:'touch'})); });
  await page.waitForTimeout(300);
  check('pause button pauses', (await page.evaluate(()=>LS_TEST.state()))==='paused');
  await shot('06-mobile-pause');
  const btnsFit = await page.evaluate(()=>{
    const p = document.querySelector('#scr-pause .panel').getBoundingClientRect();
    return p.width <= window.innerWidth && p.height <= window.innerHeight + 1;
  });
  check('pause panel fits landscape phone', btnsFit);
  await page.evaluate(()=>{ document.querySelector('#scr-pause [data-act="resume"]').click(); });
  await page.waitForTimeout(400);
  check('resume works on mobile', (await page.evaluate(()=>LS_TEST.state()))==='playing');

  // --- settings screen usability
  await page.evaluate(()=>LS_TEST.pauseTouch());
  await page.waitForTimeout(200);
  await page.evaluate(()=>document.querySelector('#scr-pause [data-act="settings"]').click());
  await page.waitForTimeout(250);
  await shot('07-mobile-settings');
  const setFit = await page.evaluate(()=>{ const p=document.querySelector('#scr-settings .panel'); const r=p.getBoundingClientRect(); return r.bottom <= window.innerHeight+1 && r.top >= -1 && getComputedStyle(p).overflowY!=='visible'; });
  check('settings panel fits/scrolls on phone', setFit);

  // --- perf: adaptive scaler moves when fps is low (synthetic: run and read perf scale)
  await page.evaluate(()=>{ LS_TEST.autoPerf(true); document.querySelector('#scr-settings [data-act="back"]').click(); });
  await page.waitForTimeout(150);
  await page.evaluate(()=>{ const b=document.querySelector('#scr-pause [data-act="resume"]'); if(b) b.click(); });
  await page.waitForTimeout(2600);
  const info1 = await page.evaluate(()=>LS_TEST.info());
  check('adaptive perf scale engaged on slow renderer', info1.perf <= 1, {fps:info1.fps, perf:info1.perf, H:info1.H});

  const overflow = await page.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth + 1 && document.documentElement.scrollHeight <= window.innerHeight + 1);
  check('no page scroll/overflow during play', overflow);

  // ---------- portrait phone (390x844) ----------
  const pctx = await browser.newContext({ viewport:{width:390,height:844}, deviceScaleFactor:3, isMobile:true, hasTouch:true });
  const pp = await pctx.newPage();
  pp.on('pageerror', e => errors.push('portrait pageerror: '+e.message));
  await pp.goto('file://' + file);
  await pp.waitForTimeout(1400);
  await pp.screenshot({ path: path.join(outDir, '08-portrait-title.png') });
  const pTitleFit = await pp.evaluate(()=>{
    const els=[...document.querySelectorAll('#scr-title .btn, #scr-title .title-main')];
    const bad=[];
    for(const e of els){ const r=e.getBoundingClientRect(); if(r.top<-1||r.left<-1||r.bottom>window.innerHeight+1||r.right>window.innerWidth+1) bad.push((e.className||e.tagName)+':'+Math.round(r.top)+'..'+Math.round(r.bottom)); }
    return bad;
  });
  check('portrait title screen fits viewport', pTitleFit.length===0, pTitleFit);
  const pOver = await pp.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth + 1);
  check('portrait title no h-overflow', pOver);
  await pp.tap('[data-act="start"]');
  await pp.waitForTimeout(900);
  await pp.screenshot({ path: path.join(outDir, '09-portrait-play.png') });
  const ovP = await overlapCheck(pp);
  check('portrait touch targets do not overlap', ovP.length===0, ovP);
  const pTouch = await pp.evaluate(()=>{
    const r = document.getElementById('tb-fire').getBoundingClientRect();
    const s = document.getElementById('stick-base').getBoundingClientRect();
    return {fire: r.right <= window.innerWidth+1 && r.bottom <= window.innerHeight+1 && r.width>60, stick: s.left >= -1 && s.bottom <= window.innerHeight+1};
  });
  check('portrait controls inside viewport', pTouch.fire && pTouch.stick, pTouch);
  await pp.evaluate(()=>LS_TEST.pauseTouch());
  await pp.waitForTimeout(300);
  await pp.screenshot({ path: path.join(outDir, '10-portrait-pause.png') });

  // ---------- desktop still uses mouse/pointer-lock path ----------
  const dctx = await browser.newContext({ viewport:{width:1280,height:720} });
  const dp = await dctx.newPage();
  dp.on('pageerror', e => errors.push('desktop pageerror: '+e.message));
  await dp.goto('file://' + file);
  await dp.waitForTimeout(1200);
  const dInfo = await dp.evaluate(()=>LS_TEST.info());
  check('desktop unaffected', dInfo.touch === false && dInfo.bloom === 'full' && dInfo.quality === 'mid', dInfo);
  await dp.screenshot({ path: path.join(outDir, '11-desktop-title.png') });
  await dp.evaluate(()=>LS_TEST.start());
  await dp.waitForTimeout(600);
  await dp.screenshot({ path: path.join(outDir, '12-desktop-play.png') });

  console.log('\n--- errors:', errors.length ? errors.slice(0,8) : 'none');
  console.log(`\n${pass.length} passed, ${fail.length} failed`);
  if(fail.length) console.log('FAILED:\n '+fail.join('\n '));
  await browser.close();
  process.exit(fail.length || errors.length ? 1 : 0);
})();
