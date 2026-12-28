// Quick smoke: load page, capture console errors, click to start audio, spawn, screenshot.
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const out = process.argv[2] || '/tmp/shot.png';
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const errs = [];
  page.on('console', m => { if ((m.type() === 'error' || m.type() === 'warning') && !/GL Driver Message \(OpenGL, Performance/.test(m.text())) errs.push(m.type() + ': ' + m.text()); });
  page.on('pageerror', e => errs.push('pageerror: ' + e.message));
  await page.goto('file://' + path.resolve(__dirname, '../index.html'));
  await page.waitForTimeout(500);
  const before = await page.evaluate(() => BF.state.audio);
  const box = await page.locator('#tank').boundingBox();
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.6);
  await page.waitForTimeout(800);
  for (let i = 0; i < 6; i++) { await page.mouse.click(box.x + box.width * (0.2 + i * 0.1), box.y + box.height * (0.45 + i * 0.07)); await page.waitForTimeout(60); }
  const after = await page.evaluate(() => BF.state);
  await page.screenshot({ path: out });
  console.log(JSON.stringify({ before, after, errs }, null, 1));
  await browser.close();
})();
