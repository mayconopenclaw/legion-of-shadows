/* Full progression flow test: stages, extraction, shadows, boss, victory, defeat. */
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const pass = [], fail = [];
function check(name, cond, extra) { (cond ? pass : fail).push(name + (extra !== undefined ? ' → ' + JSON.stringify(extra) : '')); console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' ' + JSON.stringify(extra) : '')); }

(async () => {
  const file = path.resolve(process.argv[2] || 'dist/legion-of-shadows.html');
  const tag = process.argv[3] || 'flow';
  const outDir = path.resolve(__dirname, '..', 'reviews', tag);
  fs.mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const errors = [];
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await page.goto('file://' + file);
  await page.waitForTimeout(1300);
  const shot = async (n) => { await page.screenshot({ path: path.join(outDir, n + '.png') }); };

  await page.evaluate(() => { LS_TEST.start(); LS_TEST.setGod(true); });
  await page.waitForTimeout(400);
  let s = await page.evaluate(() => LS_TEST.snap());
  check('stage 0 start', s.stage === 0 && s.enemies === 3, s.stage);

  // kill wave 1
  await page.evaluate(() => { LS_TEST.killAll(); LS_TEST.step(0.05, 40); });
  await page.waitForTimeout(200);
  s = await page.evaluate(() => LS_TEST.snap());
  check('stage 1 after wave 1', s.stage === 1, { stage: s.stage, corpses: s.corpses, obj: s.objective });
  await shot('01-extraction-ready');

  // teleport to first corpse and extract
  const corpses = await page.evaluate(() => { const C = LS.C; return C.corpses.map(c => ({ x: c.x, y: c.y, type: c.type, cost: c.cfg.cost })); });
  check('corpses exist', corpses.length >= 3, corpses.length);
  await page.evaluate((c) => { LS_TEST.teleport(c.x + 0.9, c.y, 0); LS_TEST.pressE(); }, corpses[0]);
  await page.waitForTimeout(150);
  await shot('02-extracting');
  await page.evaluate(() => LS_TEST.step(0.016, 70));
  s = await page.evaluate(() => LS_TEST.snap());
  await page.waitForTimeout(200);
  await shot('03-shadow-joined');
  check('first shadow extracted', s.shadows.length === 1, s.shadows.length);
  check('energy spent', s.player.energy < 100, Math.round(s.player.energy));
  check('stage 2 after first extraction', s.stage === 2, s.stage);

  // kill wave 2, extract 2 more
  await page.evaluate(() => { LS_TEST.killAll(); LS_TEST.step(0.05, 30); LS_TEST.giveEnergy(200); });
  await page.evaluate(() => {
    const C = LS.C;
    const list = C.corpses.filter(c => !c.extracted).slice(0, 2);
    for (const c of list) {
      LS_TEST.teleport(c.x + 0.8, c.y, 0);
      LS_TEST.pressE();
      LS_TEST.step(0.016, 80);
    }
  });
  s = await page.evaluate(() => LS_TEST.snap());
  check('army of 3', s.shadows.length === 3, s.shadows.map(x => x.type));
  check('stage 3 after 3 shadows', s.stage === 3, s.stage);
  await shot('04-army-of-three');

  // heavy wave
  await page.evaluate(() => { LS_TEST.killAll(); LS_TEST.step(0.05, 30); });
  s = await page.evaluate(() => LS_TEST.snap());
  check('stage 4 after heavy', s.stage === 4, s.stage);

  // elite wave
  await page.evaluate(() => { LS_TEST.killAll(); LS_TEST.step(0.05, 40); });
  s = await page.evaluate(() => LS_TEST.snap());
  check('stage 5 boss spawned', s.stage === 5 && !!s.boss, { stage: s.stage, boss: s.boss && Math.round(s.boss.hp) });
  await page.evaluate(() => LS_TEST.step(0.05, 60));
  await page.waitForTimeout(200);
  await shot('05-boss');

  // let boss act for a while; shadows attack
  await page.evaluate(() => { LS_TEST.aimAtNearest(); LS_TEST.step(0.03, 300); });
  s = await page.evaluate(() => LS_TEST.snap());
  check('boss active and damaged or intact', !!s.boss && !s.boss.dead, s.boss && { hp: Math.round(s.boss.hp), phase: s.boss.phase });
  await shot('06-boss-fight');

  // phases
  await page.evaluate(() => { LS_TEST.setBossPhase(2); LS_TEST.step(0.03, 60); });
  s = await page.evaluate(() => LS_TEST.snap());
  check('boss phase 2', s.boss && s.boss.phase === 2, s.boss && s.boss.phase);
  await page.evaluate(() => { LS_TEST.setBossPhase(3); LS_TEST.step(0.03, 90); });
  await shot('07-boss-phase3');
  s = await page.evaluate(() => LS_TEST.snap());
  check('boss phase 3', s.boss && s.boss.phase === 3, s.boss && s.boss.phase);

  // kill boss
  await page.evaluate(() => { LS_TEST.killAll(); LS_TEST.step(0.05, 30); });
  await page.waitForTimeout(1800);
  s = await page.evaluate(() => LS_TEST.snap());
  const st = await page.evaluate(() => LS_TEST.state());
  check('victory state', st === 'victory', st);
  await shot('08-victory');
  const vstats = await page.evaluate(() => document.getElementById('victory-stats').innerText);
  check('victory stats filled', /Inimigos/.test(vstats), vstats.slice(0, 80));

  // restart → defeat path
  await page.evaluate(() => { LS_TEST.start(); LS_TEST.setGod(false); });
  await page.waitForTimeout(300);
  await page.evaluate(() => { LS_TEST.damagePlayer(500); });
  await page.waitForTimeout(1200);
  const st2 = await page.evaluate(() => LS_TEST.state());
  check('defeat state', st2 === 'dead', st2);
  await shot('09-defeat');

  // pause
  await page.evaluate(() => { LS_TEST.start(); LS_TEST.setGod(true); });
  await page.waitForTimeout(300);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  const paused = await page.evaluate(() => LS_TEST.state());
  check('pause works', paused === 'paused', paused);
  await shot('10-pause');

  console.log('\n--- errors:', errors.length ? errors.slice(0, 6) : 'none');
  console.log(`\n${pass.length} passed, ${fail.length} failed`);
  if (fail.length) console.log('FAILED:\n ' + fail.join('\n '));
  await browser.close();
  process.exit(fail.length || errors.length ? 1 : 0);
})();
