/* Smoke + playthrough test for LEGION OF SHADOWS. usage: node tests/play.js dist/file.html tag */
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

(async () => {
  const file = path.resolve(process.argv[2] || 'dist/legion-of-shadows.html');
  const tag = process.argv[3] || 'v0';
  const outDir = path.resolve(__dirname, '..', 'reviews', tag);
  fs.mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const errors = [];
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await page.goto('file://' + file);
  await page.waitForTimeout(1500);
  const shot = async (n) => { await page.screenshot({ path: path.join(outDir, n + '.png') }); };
  await shot('01-title');

  const ready = await page.evaluate(() => window.LS_TEST && LS_TEST.isReady());
  console.log('ready:', ready);
  if (!ready) { console.log('NOT READY', errors); await browser.close(); process.exit(1); }

  await page.evaluate(() => { LS_TEST.start(); });
  await page.waitForTimeout(900);
  await shot('02-start');
  console.log('state', await page.evaluate(() => LS_TEST.state()), JSON.stringify(await page.evaluate(() => LS_TEST.snap().objective)));
  console.log('info', JSON.stringify(await page.evaluate(() => LS_TEST.info())));

  // aim at nearest enemy, shoot a couple of times, check damage
  let n1 = await page.evaluate(() => LS_TEST.nearest());
  console.log('nearest', JSON.stringify(n1));
  await page.evaluate(() => { LS_TEST.aimAtNearest(); const p = LS_TEST.snap().player; });
  await page.evaluate(() => { LS_TEST.aimAtNearest(); LS_TEST.shoot(); });
  await page.waitForTimeout(300);
  await shot('03-shoot');
  let n2 = await page.evaluate(() => LS_TEST.nearest());
  console.log('after shot nearest', JSON.stringify(n2));

  // let AI run a bit (enemies approach) with god mode off but invuln
  await page.evaluate(() => { LS_TEST.setGod(true); for (let i = 0; i < 240; i++) { LS_TEST.aimAtNearest(); LS_TEST.step(0.016, 2); } });
  await shot('04-mid');
  console.log('snap', JSON.stringify(await page.evaluate(() => LS_TEST.snap())));

  console.log('errors:', errors.length ? errors : 'none');
  console.log('fps', await page.evaluate(() => LS_TEST.fps()), 'info', JSON.stringify(await page.evaluate(() => LS_TEST.info())));
  await browser.close();
  process.exit(errors.length ? 2 : 0);
})();
