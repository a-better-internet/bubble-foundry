// Open water's top face (WebGL terrain block): a drip clicked on the surface lands there. Checks that toTop inverts
// blockProj, that the drop and its ring carry the clicked x and depth, that clicks off the water (pond meadow, air)
// return null.
const { chromium } = require('playwright'); const path = require('path');
(async () => { const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message)); const fails = [];
  await p.goto('file://' + path.resolve(__dirname, '../index.html')); const box = await p.locator('#tank').boundingBox();
  await p.mouse.click(box.x + 30, box.y + 30); await p.waitForFunction(() => BF.ready);
  if (!(await p.evaluate(() => GLR.ok))) { console.log('SKIP no WebGL2'); await b.close(); return; }
  for (const c of ['ocean', 'pond']) {
    await p.evaluate(c => { BF.applyPreset('Glass filling'); BF.set('faucet.on', false); BF.set('container', c); BF.set('depth', c === 'pond' ? 1.4 : 3);
      document.querySelector('[data-tool="drip"]').click(); }, c);
    await p.waitForTimeout(300);
    const r = await p.evaluate(() => { const g = G, B = g.blk, out = [];
      for (const [fx, fz] of [[0.3, 0.6], [0.55, 0.2], [0.7, 0.85]]) { const xw = g.pond ? g.pond.cx + (fx - 0.5) * 2 * g.pond.hwT * 0.5 : g.x0 + fx * (g.x1 - g.x0);
        const z = g.blkZ(xw) * fz, q = blockProj(B, xw, g.surf, z), t = g.toTop(q[0], q[1]); out.push({ fz, t, xs: g.toSim(xw, g.surf + 4).x, sx: q[0], sy: q[1], land: t ? g.airAt(t.xd, 0, t.z) : null }); }
      const mq = blockProj(B, B.x0 + 20, g.surf, B.Z * 0.3), meadow = g.pond ? g.toTop(mq[0], mq[1]) : null,   // inside the block, outside the pond's water
        air = g.toTop(B.cx, B.yT - B.Ht - 30);
      return { out, meadow, air, blk: !!B }; });
    if (!r.blk) fails.push(c + ': no block geometry');
    for (const o of r.out) { if (!o.t) { fails.push(`${c}: toTop null at fz ${o.fz}`); continue; }
      if (Math.abs(o.t.x - o.xs) > 2e-3) fails.push(`${c}: x ${o.t.x} vs ${o.xs}`); if (Math.abs(-o.t.z - o.fz) > 2e-3) fails.push(`${c}: z ${o.t.z} vs ${-o.fz}`);
      if (Math.hypot(o.land[0] - o.sx, o.land[1] - o.sy) > 0.5) fails.push(`${c}: lands at ${o.land} not the clicked ${o.sx},${o.sy}`); }
    if (r.meadow) fails.push(c + ': meadow click mapped to water'); if (r.air) fails.push(c + ': air click mapped to water');
    const o = r.out[0]; await p.mouse.click(box.x + o.sx, box.y + o.sy);
    const d = await p.evaluate(() => sim.drops.slice(-1)[0] || null);
    if (!d || Math.abs(d.x - o.t.xd) > 1e-6 || Math.abs(d.z - o.t.z) > 1e-6) fails.push(`${c}: drop ${JSON.stringify(d)} vs ${JSON.stringify(o.t)}`);
    await p.waitForTimeout(1500);
    const ring = await p.evaluate(x => GLR.rings.find(r => Math.abs(r.x - x) < 1e-6) || null, o.t.xd);
    if (!ring || Math.abs(ring.z - o.t.z) > 1e-6) fails.push(`${c}: no ring at the clicked spot (${JSON.stringify(ring)})`);
    // a bubble burst at the cut still moves the cut's wave line at full strength (only top-face splashes are damped)
    const top = await p.evaluate(() => sim.ripples.filter(r => r.top).length);
    if (!top) fails.push(c + ': the drip splash is not marked as a top-face ripple');
  }
  if (errs.length) fails.push('page errors: ' + errs.join('; '));
  console.log(fails.length ? 'FAIL\n' + fails.join('\n') : 'all top-face checks pass'); await b.close(); process.exit(fails.length ? 1 : 0); })();
