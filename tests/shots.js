/* Visual gallery: staged shots of every screen/state. usage: node tests/shots.js dist/x.html tag */
const { chromium } = require('playwright');
const path = require('path'); const fs = require('fs');

(async () => {
  const file = path.resolve(process.argv[2] || 'dist/legion-of-shadows.html');
  const tag = process.argv[3] || 'gal';
  const outDir = path.resolve(__dirname, '..', 'reviews', tag);
  fs.mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const errors = [];
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await page.goto('file://' + file);
  await page.waitForTimeout(1400);
  const shot = async (n) => { await page.waitForTimeout(180); await page.screenshot({ path: path.join(outDir, n + '.png') }); };
  await shot('01-title');

  // menu panels
  await page.click('[data-act="howto"]'); await shot('02-howto');
  await page.click('#scr-howto [data-act="back"]');
  await page.click('[data-act="settings"]'); await shot('03-settings');
  await page.click('#scr-settings [data-act="back"]');
  await page.click('[data-act="credits"]'); await shot('04-credits');
  await page.click('#scr-credits [data-act="back"]');

  // gameplay: combat
  await page.evaluate(() => { LS_TEST.start(); LS_TEST.setGod(true); });
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    LS_TEST.teleport(16, 20.6, -Math.PI/2);
    for (const e of LS.C.enemies) { if (e.dead) continue; }
    LS_TEST.step(0.03, 90);
    LS_TEST.teleport(16, 20.8, -Math.PI/2);
    LS_TEST.aimAtNearest();
    LS_TEST.step(0.02, 6);
  });
  await shot('05-combat');
  await page.evaluate(() => { LS_TEST.aimAtNearest(); LS_TEST.step(0.004, 1); LS_TEST.shoot(); LS.G.state = 'paused'; });
  await page.waitForTimeout(220);
  await page.screenshot({ path: path.join(outDir, '06-shoot.png') });
  await page.evaluate(() => { LS.G.state = 'playing'; });

  // clear wave, stand near a corpse with prompt visible
  await page.evaluate(() => { LS_TEST.killAll(); LS_TEST.step(0.05, 30); const C = LS.C; const c = C.corpses[0]; LS_TEST.teleport(c.x + 1.0, c.y + 0.6, Math.PI); LS_TEST.look(0, 0); });
  await page.evaluate(() => { const c = LS.C.corpses[0]; LS_TEST.aimAt(c.x, c.y); });
  await shot('07-extract-prompt');
  await page.evaluate(() => { LS_TEST.pressE(); LS_TEST.step(0.016, 30); });
  await shot('08-extracting');
  await page.evaluate(() => { LS_TEST.step(0.016, 60); });
  await page.evaluate(() => { const C = LS.C; const s = C.shadows[0]; if (s) { LS_TEST.teleport(s.x, s.y + 2.2, -Math.PI/2); } });
  await shot('09-shadow-spawned');

  // army of 3 + enemies + brazier staged in the south hall
  await page.evaluate(() => {
    const C = LS.C;
    LS_TEST.teleport(10.1, 18.15, 0.05);
    LS_TEST.spawnShadowAt('archer', 12.3, 17.45); LS_TEST.spawnShadowAt('heavy', 12.3, 18.75);
    LS_TEST.spawn('soldier', 14.1, 17.75); LS_TEST.spawn('soldier', 14.6, 18.35); LS_TEST.spawn('archer', 15.3, 17.95);
    LS_TEST.step(0.03, 4);
    const sh = C.shadows;
    if(sh[0]){ sh[0].x=12.3; sh[0].y=17.45; sh[0].lunge=0; sh[0].moveAmt=0; sh[0].spawnT=0; sh[0].yaw=0; }
    if(sh[1]){ sh[1].x=12.3; sh[1].y=18.75; sh[1].lunge=0; sh[1].moveAmt=0; sh[1].spawnT=0; sh[1].yaw=0; }
    for(const e of C.enemies){ e.moveAmt=0.55; e.windupK=0.45; e.lunge=0.2; e.spawnT=0; e.yaw=Math.PI; }
    LS_TEST.aimAt(14.2, 18.0);
    C.player.pitch = 0.02;
    LS.G.state = 'paused';
  });
  await page.waitForTimeout(350);
  await page.screenshot({ path: path.join(outDir, '10-army-fight.png') });
  await page.evaluate(() => { LS.G.state = 'playing'; LS_TEST.step(0.02, 4); LS_TEST.aimAt(14.3, 18.05); LS.G.state='paused'; });
  await page.waitForTimeout(350);
  await page.screenshot({ path: path.join(outDir, '11-army-fight2.png') });
  await page.evaluate(() => { LS.G.state = 'playing'; });

  // boss
  await page.evaluate(() => { LS_TEST.skipTo(5); LS_TEST.teleport(16, 11.5, -Math.PI/2); LS_TEST.step(0.02, 5); });
  await shot('12-boss-intro');
  await page.evaluate(() => { LS_TEST.step(0.04, 70); LS_TEST.teleport(16, 9.4, -Math.PI/2); LS_TEST.aimAt(16, 3.6); LS_TEST.step(0.03, 20); });
  await shot('13-boss-close');
  await page.evaluate(() => { LS_TEST.setBossPhase(2); LS_TEST.step(0.03, 40); });
  await shot('14-boss-phase2');
  await page.evaluate(() => { LS_TEST.setBossPhase(3); LS_TEST.step(0.03, 50); });
  await shot('15-boss-phase3');
  await page.evaluate(() => { LS_TEST.step(0.03, 26); });
  await shot('16-boss-fight');

  // victory + defeat
  await page.evaluate(() => { LS_TEST.killAll(); LS_TEST.step(0.05, 30); });
  await page.waitForTimeout(2000);
  await shot('17-victory');
  await page.evaluate(() => { LS_TEST.start(); LS_TEST.setGod(false); LS_TEST.damagePlayer(400); });
  await page.waitForTimeout(1400);
  await shot('18-defeat');

  // pause
  await page.evaluate(() => { LS_TEST.start(); LS_TEST.setGod(true); });
  await page.waitForTimeout(300);
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  await shot('19-pause');

  // mobile viewport
  const m = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await m.goto('file://' + file); await m.waitForTimeout(1200);
  await m.screenshot({ path: path.join(outDir, '20-mobile-title.png') });
  await m.evaluate(() => { LS_TEST.start(); LS_TEST.setGod(true); LS_TEST.step(0.03, 40); });
  await m.waitForTimeout(500);
  await m.screenshot({ path: path.join(outDir, '21-mobile-play.png') });

  console.log('shots done. errors:', errors.length ? errors.slice(0, 5) : 'none');
  await browser.close();
})();
