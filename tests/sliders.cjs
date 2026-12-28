// Depth and Fill level move the drawn liquid level in every container; the 2D fallback loads cleanly.
const { chromium } = require('playwright'); const path = require('path');
(async () => {
  const html = 'file://' + path.resolve(__dirname, '../index.html'); const b = await chromium.launch(); let fails = 0;
  const check = (name, pass, detail) => { console.log((pass ? 'PASS ' : 'FAIL ') + name + '  ' + detail); if (!pass) fails++; };
  for (const q of ['', '?gl=0']) {
    const p = await b.newPage({ viewport: { width: 1440, height: 900 } }); const errs = [];
    p.on('pageerror', e => errs.push(e.message));
    p.on('console', m => { if ((m.type() === 'error' || m.type() === 'warning') && !/GL Driver Message \(OpenGL, Performance/.test(m.text())) errs.push(m.text()); });
    await p.goto(html + q); const box = await p.locator('#tank').boundingBox(); await p.mouse.click(box.x + 30, box.y + 30); await p.waitForFunction(() => BF.ready);
    const ranges = await p.$$('input[type=range]');
    const labels = await p.$$eval('input[type=range]', a => a.map(i => { const c = i.closest('.ctl'); return c ? c.querySelector('label').textContent : ''; }));
    const drag = async (name, frac) => { const bb = await ranges[labels.indexOf(name)].boundingBox(); await p.mouse.click(bb.x + bb.width * frac, bb.y + bb.height / 2); await p.waitForTimeout(150); };
    const surf = () => p.evaluate(() => BF.geom().surf);
    for (const cont of ['glass', 'pot', 'tub', 'pond', 'ocean']) {
      await p.evaluate(c => { BF.applyPreset('Glass filling'); BF.set('container', c); }, cont); await p.waitForTimeout(150);
      for (const name of ['Depth', 'Fill level']) {
        await drag(name, 0.2); const lo = await surf(); await drag(name, 0.85); const hi = await surf();
        const dis = await ranges[labels.indexOf(name)].isDisabled();
        const level = cont === 'ocean' ? await p.evaluate(() => BF.geom().bottom) : hi;   // the ocean's seabed moves, not its surface
        const lo2 = cont === 'ocean' ? (await drag(name, 0.2), await p.evaluate(() => BF.geom().bottom)) : lo;
        check(`${q || 'gl'} ${cont} ${name}`, !dis && Math.abs(level - lo2) > 20, `enabled ${!dis}, drawn level ${lo2.toFixed(0)} → ${level.toFixed(0)} px`);
      }
    }
    check(`${q || 'gl'} console`, errs.length === 0, JSON.stringify(errs)); await p.close();
  }
  await b.close(); console.log(fails ? `${fails} failing` : 'all slider checks pass'); process.exit(fails ? 1 : 0);
})();
