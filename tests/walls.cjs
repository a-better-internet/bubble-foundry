// Bubbles burst against container walls.
// Sim (deterministic, stepped directly): with a vent near a wall, rising bubbles wander into the wall and burst there
// (not only at birth); at no step does a live bubble's drawn half-width cross a wall; the same seed gives the same events.
// Drawing (live page, WebGL and 2D fallback): every bubble the renderer drew lies inside the walls at its height.
const { chromium } = require('playwright'); const path = require('path');
(async () => {
  const html = 'file://' + path.resolve(__dirname, '../index.html'); const b = await chromium.launch(); let fails = 0;
  const check = (name, pass, detail) => { console.log((pass ? 'PASS ' : 'FAIL ') + name + '  ' + detail); if (!pass) fails++; };
  const conts = ['glass', 'pot', 'tub', 'pond'];
  for (const q of ['', '?gl=0']) {
    const p = await b.newPage({ viewport: { width: 1440, height: 900 } }); const errs = [];
    p.on('pageerror', e => errs.push(e.message));
    p.on('console', m => { if ((m.type() === 'error' || m.type() === 'warning') && !/GL Driver Message \(OpenGL, Performance/.test(m.text())) errs.push(m.text()); });
    await p.goto(html + q); const box = await p.locator('#tank').boundingBox(); await p.mouse.click(box.x + 30, box.y + 30); await p.waitForFunction(() => BF.ready);
    if (!q) for (const c of conts) {
      const r = await p.evaluate(c => {
        const run = () => { const set = BF.clone(BF.DEFAULT_SETTINGS); Object.assign(set, { container: c, fill: 0.8, depth: c === 'pond' ? 1.2 : set.depth });
          set.vent = { ...set.vent, on: true, x: c === 'tub' ? 0.004 : 0.06, size: 4, rate: 10 };   // about 1–2 cm in from the wall, as drawn
          set.rain = { ...set.rain, on: false }; set.faucet = { ...set.faucet, on: false };
          const s = new BF.Sim(set, 7, 48000, false); s.fill = set.fill; s.log = []; let cross = 0, checked = 0;
          // the tub's floor corner is a 22 cm curve, so a vent at its wall sits well inside: release bubbles near the wall at mid-depth instead
          for (let k = 0; k < 120 * 12; k++) { if (c === 'tub' && k % 12 === 0) s.toolBubble(0.002, 0.6, 4); s.step(BF.PHYS.DT);
            for (let i = 0; i < s.np; i++) { if (s.pk[i] !== 1) continue; checked++; if (s.hitsWall(s.px[i], s.py[i], BF.Sim.rEff(s.pr[i]))) cross++; } }
          const pops = s.log.filter(e => e.type === 'wallPop'); return { pops: pops.length, rising: pops.filter(e => e.yf < 0.9).length, cross, checked, ev: s.ev.length, sum: Array.from(s.ev).reduce((a, v) => a + v, 0) }; };
        const a = run(), b2 = run(); return { ...a, same: a.ev === b2.ev && a.sum === b2.sum };
      }, c);
      check(`sim ${c}`, r.pops > 0 && r.rising > 0 && r.cross === 0 && r.checked > 0 && r.same, JSON.stringify(r));
    }
    if (!q) { const r = await p.evaluate(() => {   // particle slots are reused: every new particle must start fresh
        BF.applyPreset('Pot to the boil'); const set = BF.clone(BF.settings); const s = new BF.Sim(set, 3, 48000, false); s.fill = set.fill;
        const add = s.addParticle.bind(s); let bad = 0, n = 0;
        s.addParticle = (...a) => { const i = add(...a); if (i >= 0) { n++; if (s.pl[i] !== 0 || s.pdome[i] !== 0) bad++; } return i; };
        for (let k = 0; k < 120 * 60; k++) s.step(BF.PHYS.DT); return { added: n, stale: bad, live: s.np }; });
      check('sim slot reuse (60 s boil)', r.added > 100 && r.stale === 0, JSON.stringify(r)); }
    for (const c of conts) for (const vx of [0.0, 1.0]) {
      const r = await p.evaluate(async ([c, vx]) => {
        BF.applyPreset('Glass filling'); BF.set('faucet.on', false); BF.set('container', c); BF.set('fill', 0.8);
        BF.set('vent.on', true); BF.set('vent.x', vx); BF.set('vent.size', 4); BF.set('vent.rate', 12);
        let out = 0, drawn = 0, worst = 0;
        for (let k = 0; k < 25; k++) { await new Promise(r => requestAnimationFrame(r)); await new Promise(r => setTimeout(r, 60));
          const g = BF.geom(), d = BF.drawn(), cx = g.pond ? g.pond.cx : (g.x0 + g.x1) / 2;
          for (let i = 0; i < d.length; i += 3) { drawn++; const over = Math.abs(d[i] - cx) + d[i + 2] - BF.wallHalfPx(d[i + 1]); if (over > 0.5) { out++; worst = Math.max(worst, over); } } }
        return { drawn, out, worst: +worst.toFixed(2) };
      }, [c, vx]);
      check(`${q || 'gl'} drawn ${c} vent x=${vx}`, r.drawn > 0 && r.out === 0, JSON.stringify(r));
    }
    check(`${q || 'gl'} console`, errs.length === 0, JSON.stringify(errs)); await p.close();
  }
  await b.close(); console.log(fails ? `${fails} failing` : 'all wall checks pass'); process.exit(fails ? 1 : 0);
})();
