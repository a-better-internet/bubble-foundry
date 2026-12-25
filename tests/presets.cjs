// Screenshot every preset while running + offline level report.
const { chromium } = require('playwright'); const path = require('path');
const OUT = process.argv[2] || '/tmp';
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto('file://' + path.resolve(__dirname, '../index.html'));
  const box = await page.locator('#tank').boundingBox();
  await page.mouse.click(box.x + 30, box.y + 30); await page.waitForFunction(() => BF.ready);
  const names = await page.evaluate(() => Object.keys(BF.PRESETS));
  const levels = {};
  for (const [i, n] of names.entries()) {
    await page.evaluate(n => BF.applyPreset(n), n);
    levels[n] = await page.evaluate(async () => { const r = await BF.renderOffline({ seconds: 10, settings: BF.clone(BF.settings), seed: 3 });
      const x = r.ch[0].subarray(4 * 48000); let e = 0, p = 0; for (const v of x) { e += v * v; p = Math.max(p, Math.abs(v)); }
      const st = (k) => { const a = r.ch[k].subarray(4 * 48000); let s = 0; for (const v of a) s += v * v; return (10 * Math.log10(s / a.length + 1e-20)).toFixed(1); };
      return { rmsDb: (10 * Math.log10(e / x.length + 1e-20)).toFixed(1), peakDb: (20 * Math.log10(p + 1e-12)).toFixed(1), bubbles: st(2), splash: st(4), vessel: st(6) }; });
    if (n.startsWith('Glass')) { const g = await page.evaluate(() => { const g = BF.geom(); return { x: (g.x0 + g.x1) / 2, y: g.surf - 150 }; });
      await page.mouse.move(box.x + g.x, box.y + g.y); await page.mouse.down(); await page.waitForTimeout(4000); await page.screenshot({ path: `${OUT}/preset${i}.png` }); await page.mouse.up(); continue; }
    if (n.startsWith('Pot')) await page.evaluate(() => BF.set('boil.heat', 0.85));
    if (n.startsWith('Swamp')) { // drag the hand through the mud
      const g = await page.evaluate(() => { const g = BF.geom(); return g; });
      await page.mouse.move(box.x + 300, box.y + g.surf - 40); await page.mouse.down();
      for (let k = 0; k < 30; k++) { await page.mouse.move(box.x + 300 + k * 12, box.y + g.surf + 60 + 40 * Math.sin(k / 3)); await page.waitForTimeout(30); }
      await page.mouse.up(); }
    await page.waitForTimeout(3500);
    await page.screenshot({ path: `${OUT}/preset${i}.png` });
  }
  console.log(JSON.stringify({ levels, errs }, null, 1));
  await browser.close();
})();
