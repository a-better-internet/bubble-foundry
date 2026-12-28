// Acceptance tests for SPEC.md §5 — run: node tests/acceptance.cjs
const { chromium } = require('playwright');
const path = require('path'), http = require('http'), fs = require('fs');
const FILE = path.resolve(__dirname, '../index.html');
const results = [];
const ok = (id, pass, detail) => { results.push({ id, pass: !!pass, detail }); console.log((pass ? 'PASS ' : 'FAIL ') + id + '  ' + (detail || '')); };

async function openPage(browser, url) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errs = [];
  // Chrome's own GPU-driver performance notes (readback of the WebGL canvas for headless compositing) are not page errors
  page.on('console', m => { if ((m.type() === 'error' || m.type() === 'warning') && !/GL Driver Message \(OpenGL, Performance/.test(m.text())) errs.push(m.text()); });
  page.on('pageerror', e => errs.push('pageerror: ' + e.message));
  await page.goto(url); await page.waitForTimeout(400);
  return { page, errs };
}

(async () => {
  const browser = await chromium.launch({ args: ['--autoplay-policy=user-gesture-required'] });
  // local server for M1.1
  const srv = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(fs.readFileSync(FILE)); }).listen(0);
  const port = srv.address().port;

  const { page, errs } = await openPage(browser, 'file://' + FILE);
  // ---------- M1.2 ----------
  const pre = await page.evaluate(async () => { const t0 = BF.state.time; await new Promise(r => setTimeout(r, 300)); return { audio: BF.state.audio, adv: BF.state.time - t0, overlay: !document.getElementById('unlock').classList.contains('hidden') }; });
  const box = await page.locator('#tank').boundingBox();
  await page.mouse.click(box.x + 40, box.y + 30);
  await page.waitForFunction(() => BF.ready, null, { timeout: 5000 });
  const post = await page.evaluate(() => ({ audio: BF.state.audio, overlay: !document.getElementById('unlock').classList.contains('hidden') }));
  ok('M1.2', pre.audio === 'none' && pre.adv > 0.15 && pre.overlay && post.audio === 'running' && !post.overlay, JSON.stringify({ pre, post }));

  // ---------- M1.3 / M1.4 ----------
  const phys = await page.evaluate(() => { const P = BF.physics, W = BF.LIQUIDS.water; return { f1: P.f0(0.001, 0, W), f3: P.f0(0.003, 0, W), r10: P.f0(0.002, 10, W) / P.f0(0.002, 0, W) }; });
  // tool click just below the surface, r = 2 mm
  await page.evaluate(() => { BF.applyPreset('Rain on a pond'); BF.set('rain.on', false); BF.setTool('bubble'); BF.set('bubbleR', 2); });
  const g = await page.evaluate(() => { const g = BF.geom(); return { x: (g.x0 + g.x1) / 2, y: g.surf + 2 }; });
  await page.mouse.click(box.x + g.x, box.y + g.y);
  const ls = await page.evaluate(() => BF.lastSpawn);
  ok('M1.3', Math.abs(phys.f1 / 3260 - 1) < 0.01 && Math.abs(phys.f3 / 1087 - 1) < 0.01 && Math.abs(ls.f0 / 1630 - 1) < 0.01, `f(1mm)=${phys.f1.toFixed(1)} f(3mm)=${phys.f3.toFixed(1)} click f0=${ls.f0.toFixed(1)} (h=${(ls.h*1000).toFixed(1)} mm)`);
  ok('M1.4', Math.abs(phys.r10 / 1.41 - 1) < 0.02, `ratio=${phys.r10.toFixed(4)}`);

  // ---------- M1.5 isolated decay + chirp ----------
  const m15 = await page.evaluate(async () => {
    const set = BF.clone(BF.DEFAULT_SETTINGS); set.listener = -1; set.container = 'pond';
    let done = false;
    const r = await BF.renderOffline({ seconds: 0.6, settings: set, seed: 3, onStep: s => { if (!done && s.time >= 0.1) { done = true; s.toolBubble(0.5, 0.0001, 2); window.__ls = s.lastSpawn; } } });
    const x = r.ch[0], sr = r.sr, d = window.__ls.d, f0 = window.__ls.f0;
    // envelope via 1 ms RMS
    const w = Math.round(sr * 0.001), env = [];
    for (let i = 0; i + w < x.length; i += w) { let s = 0; for (let j = 0; j < w; j++) s += x[i + j] * x[i + j]; env.push(Math.sqrt(s / w)); }
    let pk = 0, pi = 0; env.forEach((v, i) => { if (v > pk) { pk = v; pi = i; } });
    // fit slope between -6 dB and -40 dB
    const pts = []; for (let i = pi; i < env.length; i++) { const db = 20 * Math.log10(env[i] / pk + 1e-12); if (db < -40) break; if (db < -6) pts.push([i * 0.001, Math.log(env[i])]); }
    const n = pts.length, mx = pts.reduce((a, p) => a + p[0], 0) / n, my = pts.reduce((a, p) => a + p[1], 0) / n;
    const slope = pts.reduce((a, p) => a + (p[0] - mx) * (p[1] - my), 0) / pts.reduce((a, p) => a + (p[0] - mx) ** 2, 0);
    // pitch early vs late: zero crossings in 4 ms windows
    const start = Math.round(pi * w);
    const zc = (a, b) => { let c = 0; for (let i = a + 1; i < b; i++) if ((x[i - 1] < 0) !== (x[i] < 0)) c++; return c / 2 / ((b - a) / sr); };
    const early = zc(start, start + Math.round(0.004 * sr)), late = zc(start + Math.round(0.012 * sr), start + Math.round(0.016 * sr));
    return { dMeasured: -slope, d, f0, early, late, t60m: 6.9 / -slope, t60: 6.9 / d };
  });
  ok('M1.5', Math.abs(m15.t60m / m15.t60 - 1) < 0.1 && m15.late > m15.early, `τ60 measured ${(m15.t60m*1000).toFixed(1)} ms vs ${(m15.t60*1000).toFixed(1)} ms; pitch ${m15.early.toFixed(0)} → ${m15.late.toFixed(0)} Hz (f0 ${m15.f0.toFixed(0)})`);

  // ---------- M2.x sim-only tests ----------
  const m2 = await page.evaluate(() => {
    const mk = (patch, seed = 5) => { const s = BF.clone(BF.DEFAULT_SETTINGS); Object.assign(s, patch); const sim = new BF.Sim(s, seed, 48000, false); sim.log = []; return sim; };
    const run = (sim, sec) => { const n = Math.round(sec / BF.PHYS.DT); for (let i = 0; i < n; i++) sim.step(BF.PHYS.DT); return sim; };
    const out = {};
    // M2.1 every source produces spawns; rain 500/s
    const r = run(mk({ rain: { on: true, rate: 500, size: 1.4 } }), 10); out.rain = r.counters.rain / 10;
    out.drip = run(mk({ drip: { size: 4, rate: 2, x: 0.5 } }), 5).counters.drip;
    out.vent = run(mk({ vent: { on: true, rate: 3, size: 8, x: 0.5, daughters: false, pulse: false } }), 5).counters.vent;
    out.boil = run(mk({ boil: { on: true, heat: 0.3 } }), 5).counters.boilCollapse;
    // M2.2 size curve zero below 1 mm
    const c = mk({ sizeCurve: [0, 0, 0, 0, 1, 1, 1, 1], rain: { on: true, rate: 800, size: 2.5 }, vent: { on: true, rate: 20, size: 4, x: 0.5, daughters: true, pulse: false }, boil: { on: true, heat: 0.8 } });
    run(c, 20); const sp = c.log.filter(e => e.type === 'spawn' && e.src !== 'gloop' && e.src !== 'tool');
    out.curveN = sp.length; out.curveBelow = sp.filter(e => e.r < 1e-3).length;
    // M2.3 boil stages
    const b20 = run(mk({ boil: { on: true, heat: 0.2 } }), 5); out.b20 = { collapse: b20.counters.boilCollapse, rise: b20.counters.boilRise, risers: b20.log.filter(e => e.src === 'boilRise').length };
    const b90 = mk({ boil: { on: true, heat: 0.9 } }); run(b90, 5);
    const ev = b90.ev; let stat = 0; for (let i = 0; i < ev.length; i += 10) if (ev[i + 1] === 2 && ev[i + 2] >= 18 && ev[i + 2] < 26 && ev[i + 3] > 0) stat++;
    const rs = b90.log.filter(e => e.src === 'boilRise');
    out.b90 = { rise: rs.length, minR: Math.min(...rs.map(e => e.r)), statParams: stat };
    // M3.2/M3.3
    const P = BF.physics, W = BF.LIQUIDS.water, M = BF.LIQUIDS.mud, H = BF.LIQUIDS.honey;
    out.mudF = P.f0(0.002, 0, M) / P.f0(0.002, 0, W); out.mudD = P.decayRate(0.002, M) / P.decayRate(0.002, W);
    out.rise = { w3: P.riseSpeed(0.003, W), w03: P.riseSpeed(0.0003, W), w01: P.riseSpeed(0.0001, W), h3: P.riseSpeed(0.003, H) };
    // M3.4 mud dome then gloop
    const m = mk({ liquid: 'mud', depth: 1, vent: { on: true, rate: 3, size: 12, x: 0.5, daughters: false, pulse: false } }); run(m, 20);
    const domes = m.log.filter(e => e.type === 'dome'), bursts = m.log.filter(e => e.type === 'burst');
    const gl = m.log.filter(e => e.src === 'gloop');
    let minHold = 1e9; for (const d of domes) { const b = bursts.find(x => x.t >= d.t && Math.abs(x.r - d.r) < 1e-9); if (b) minHold = Math.min(minHold, b.t - d.t); }
    out.mud = { domes: domes.length, bursts: bursts.length, minHold, gloopMaxF: Math.max(...gl.map(e => e.f)), gloops: gl.length };
    // M4.2 faucet breakup
    const fz = (Q, sec = 4) => { const f = mk({ container: 'pond', faucet: { flow: Q } }); f.faucet.active = true; f.faucet.x = 0.5; f.faucet.h = 0.3; run(f, sec); return { drops: f.counters.drip, bubbles: f.counters.faucet }; };
    out.faucet = { q05: fz(0.05), q3: fz(0.3), q8: fz(0.8) };
    // M4.3 glass filling
    const gs = mk({ container: 'glass', fill: 0.05, faucet: { flow: 0.6 } }); gs.fill = 0.05; gs.faucet.active = true; gs.faucet.h = 0.1;
    const f1s = [], fills = []; for (let i = 0; i < 20; i++) { run(gs, 0.5); f1s.push(P.columnF1(BF.CONTAINERS.glass, gs.fill)); fills.push(gs.fill); }
    out.glass = { sent: Math.abs(gs.lastSent[BF.PARAM.COLF] / P.columnF1(BF.CONTAINERS.glass, gs.fill) - 1) < 0.02, mono: f1s.every((v, i) => i === 0 || v >= f1s[i - 1]), first: f1s[0], last: f1s[f1s.length - 1], fillLast: gs.fill,
      check: (() => { const c = BF.CONTAINERS.glass, L = c.rimH * (1 - 0.5); return P.columnF1(c, 0.5) / (343 / (4 * (L + 0.6 * c.radius))); })() };
    // M4.4 gains
    let worst = 0; for (let L = -1; L <= 1.0001; L += 0.01) { const g = P.listenerGains(L); worst = Math.max(worst, Math.abs(g.air ** 2 + g.hydro ** 2 - 1)); } out.gainErr = worst;
    return out;
  });
  ok('M2.1', Math.abs(m2.rain / 500 - 1) < 0.15 && m2.drip > 0 && m2.vent > 0 && m2.boil > 0, `rain ${m2.rain.toFixed(0)}/s, drip ${m2.drip}, vent ${m2.vent}, boil ${m2.boil}`);
  ok('M2.2', m2.curveN >= 2000 && m2.curveBelow === 0, `${m2.curveN} spawns, ${m2.curveBelow} below 1 mm`);
  ok('M2.3', m2.b20.collapse > 0 && m2.b20.risers === 0 && m2.b90.rise > 0 && m2.b90.minR > 0.002 && m2.b90.statParams > 0, JSON.stringify({ b20: m2.b20, b90: m2.b90 }));
  ok('M3.2', Math.abs(m2.mudF / Math.sqrt(1000 / 1600) - 1) < 0.01 && Math.abs(m2.mudD / 3 - 1) < 0.001, `f ratio ${m2.mudF.toFixed(4)} (want ${Math.sqrt(1000/1600).toFixed(4)}), d ratio ${m2.mudD.toFixed(3)}`);
  ok('M3.3', m2.rise.w3 > m2.rise.w03 && m2.rise.w3 > m2.rise.w01 && m2.rise.h3 < 0.1 * m2.rise.w3, JSON.stringify(m2.rise));
  ok('M3.4', m2.mud.domes > 0 && m2.mud.minHold >= 0.2 - 1e-6 && m2.mud.gloopMaxF < 200 && m2.mud.gloops > 0, JSON.stringify(m2.mud));
  ok('M4.2', m2.faucet.q05.drops > 0 && m2.faucet.q05.bubbles === 0 && m2.faucet.q8.bubbles > m2.faucet.q3.bubbles && m2.faucet.q3.bubbles > 0, JSON.stringify(m2.faucet));
  ok('M4.3', m2.glass.sent && m2.glass.mono && m2.glass.last > m2.glass.first * 1.5 && Math.abs(m2.glass.check - 1) < 0.02, JSON.stringify(m2.glass));

  // ---------- M3.5 stylised label ----------
  const labels = await page.evaluate(() => { const o = {}; for (const k of ['water', 'oil', 'honey', 'mud', 'lava']) { BF.set('liquid', k); o[k] = document.getElementById('secLiquid').textContent.includes('stylised') && document.getElementById('hudR').textContent.length >= 0; } BF.set('liquid', 'water'); return o; });
  ok('M3.5', !labels.water && labels.oil && labels.honey && labels.mud && labels.lava, JSON.stringify(labels));

  // ---------- M4.1 faucet follows cursor ----------
  await page.evaluate(() => { BF.applyPreset('Glass filling'); });
  await page.waitForTimeout(150);
  const gg = await page.evaluate(() => { const g = BF.geom(); return { x0: g.x0, x1: g.x1, surf: g.surf, a: g.airPxPerM }; });
  const tx = gg.x0 + (gg.x1 - gg.x0) * 0.3, ty = gg.surf - 120;
  await page.mouse.move(box.x + tx, box.y + ty); await page.mouse.down(); await page.waitForTimeout(400);
  const fz = await page.evaluate(() => { const g = BF.geom(); return { x: BF.sim.faucet.x, h: BF.sim.faucet.h, active: BF.sim.faucet.active, hud: document.getElementById('hud').textContent, surf: g.surf, a: g.airPxPerM }; });
  await page.mouse.up();
  const hExp = (fz.surf - ty) / fz.a;  // surface has risen while pouring
  ok('M4.1', Math.abs(fz.x - 0.3) < 0.01 && Math.abs(fz.h / hExp - 1) < 0.05 && fz.active && /H \d+\.\d cm/.test(fz.hud), `x=${fz.x.toFixed(3)} h=${(fz.h*100).toFixed(1)} cm (exp ${(hExp*100).toFixed(1)}), hud "${fz.hud.split('H ')[1]?.slice(0,30)}"`);

  // ---------- M4.4 levels ----------
  const m44 = await page.evaluate(async () => {
    const base = BF.clone(BF.DEFAULT_SETTINGS); base.container = 'pond'; base.drip = { size: 4, rate: 4, x: 0.5 };
    const rms = a => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length);
    const air = BF.clone(base); air.listener = -1; const hyd = BF.clone(base); hyd.listener = 1;
    const ra = await BF.renderOffline({ seconds: 4, settings: air, seed: 9 }), rh = await BF.renderOffline({ seconds: 4, settings: hyd, seed: 9 });
    const quiet = BF.clone(BF.DEFAULT_SETTINGS); quiet.listener = 1; const rq = await BF.renderOffline({ seconds: 1, settings: quiet, seed: 2 });
    return { splashDb: 20 * Math.log10(rms(rh.ch[4]) / rms(ra.ch[4])), rumble: rms(rq.ch[2].subarray(4800)) };
  });
  ok('M4.4', m2.gainErr < 0.01 && Math.abs(m44.splashDb + 12) < 1 && m44.rumble > 1e-4, `gain err ${m2.gainErr.toExponential(1)}, hydro splash ${m44.splashDb.toFixed(2)} dB, rumble rms ${m44.rumble.toExponential(2)}`);

  // ---------- M2.4 smooth fallback ----------
  // Same seed ⇒ identical event stream; only the voiced/statistical decision differs. Thresholds are lowered so the
  // fallback engages part-way through a 1000→6000 /s rain ramp; per-second levels must track the all-voiced render.
  const m24 = await page.evaluate(async () => {
    const s = BF.clone(BF.DEFAULT_SETTINGS); s.rain = { on: true, rate: 1000, size: 1.4 }; s.listener = -0.6;
    const ramp = sim => { sim.s.rain.rate = 1000 + 5000 * Math.min(1, Math.max(0, (sim.time - 2) / 10)); };
    const secDb = x => { const out = []; for (let i = 2 * 48000; i + 48000 <= 13 * 48000; i += 48000) { let e = 0; for (let j = 0; j < 48000; j++) e += x[i + j] ** 2; out.push(10 * Math.log10(e / 48000)); } return out; };
    const P = BF.PHYS, keep = [P.VOICE_SOFT, P.VOICE_BUDGET];
    P.VOICE_SOFT = 1e9; P.VOICE_BUDGET = 2e9; const a = await BF.renderOffline({ seconds: 13, settings: s, seed: 4, onStep: ramp });
    P.VOICE_SOFT = 4; P.VOICE_BUDGET = 12; const b = await BF.renderOffline({ seconds: 13, settings: s, seed: 4, onStep: ramp });
    [P.VOICE_SOFT, P.VOICE_BUDGET] = keep;
    const la = secDb(a.ch[2]), lb = secDb(b.ch[2]);   // bubbles stem
    let mx = 0; la.forEach((v, i) => mx = Math.max(mx, Math.abs(v - lb[i])));
    let step = 0; for (let i = 1; i < lb.length; i++) step = Math.max(step, Math.abs((lb[i] - lb[i - 1]) - (la[i] - la[i - 1])));
    return { mx, step, statFrac: b.sim.statFrac, start: lb[0], end: lb[lb.length - 1] };
  });
  ok('M2.4', m24.mx < 1.5 && m24.step < 1.5 && m24.statFrac > 0.1, `fallback vs all-voiced: max level diff ${m24.mx.toFixed(2)} dB, max extra step ${m24.step.toFixed(2)} dB, stat ${Math.round(m24.statFrac*100)} % at end; bubbles ${m24.start.toFixed(1)} → ${m24.end.toFixed(1)} dBFS`);

  // ---------- M2.5 performance ----------
  const m25 = await page.evaluate(async () => {
    const s = BF.clone(BF.DEFAULT_SETTINGS); s.rain = { on: true, rate: 10000, size: 1.4 }; s.boil = { on: true, heat: 1 }; s.container = 'pond';
    const r = await BF.renderOffline({ seconds: 6, settings: s, seed: 1 });
    return { ratio: 6 / r.renderSeconds, events: r.events };
  });
  ok('M2.5', m25.ratio > 1, `offline render ${m25.ratio.toFixed(2)}× real time at max rain + boil (${m25.events} events)`);

  // ---------- M5.2 / M5.3 / M5.4 loops ----------
  const m5 = await page.evaluate(async () => {
    BF.applyPreset('Swamp (60 s loop)');
    const set = BF.clone(BF.settings);
    const a = await BF.renderLoop({ seconds: 60, crossfade: 2, seed: 7, settings: set });
    const L = a.mix[0], N = L.length, sr = 48000;
    const diffs = new Float32Array(N - 1); for (let i = 1; i < N; i++) diffs[i - 1] = Math.abs(L[i] - L[i - 1]);
    const sorted = Float32Array.from(diffs).sort(); const med = sorted[Math.floor(sorted.length / 2)];
    const seamJump = Math.abs(L[0] - L[N - 1]);
    // level of 2 s window centred on the seam vs distribution of all 2 s windows
    const win = 2 * sr, lev = [];
    const rmsDb = (arr) => 10 * Math.log10(arr.reduce((p, v) => p + v * v, 0) / arr.length + 1e-20);
    for (let i = 0; i + win <= N; i += sr) lev.push(rmsDb(L.subarray(i, i + win)));
    const seamWin = new Float32Array(win); seamWin.set(L.subarray(N - sr)); seamWin.set(L.subarray(0, sr), sr);
    const seamWinR = new Float32Array(win); seamWinR.set(a.mix[1].subarray(N - sr)); seamWinR.set(a.mix[1].subarray(0, sr), sr);
    const levR = []; for (let i = 0; i + win <= N; i += sr) levR.push(rmsDb(a.mix[1].subarray(i, i + win))); const lsR = levR.sort((x, y) => x - y);
    const seamR = rmsDb(seamWinR), okR = seamR >= lsR[Math.floor(lsR.length * 0.1)] - 0.5 && seamR <= lsR[Math.floor(lsR.length * 0.9)] + 0.5, jumpR = Math.abs(a.mix[1][0] - a.mix[1][N - 1]);
    const seamLev = rmsDb(seamWin); const ls = lev.slice().sort((x, y) => x - y);
    const p10 = ls[Math.floor(ls.length * 0.1)], p90 = ls[Math.floor(ls.length * 0.9)];
    // stems sum
    let err = 0; for (let c = 0; c < 2; c++) for (let i = 0; i < N; i++) { const e = Math.abs(a.mix[c][i] - (a.bubbles[c][i] + a.splash[c][i] + a.vessel[c][i])); if (e > err) err = e; }
    // determinism (10 s)
    const b1 = await BF.renderLoop({ seconds: 10, crossfade: 1, seed: 11, settings: set }), b2 = await BF.renderLoop({ seconds: 10, crossfade: 1, seed: 11, settings: set });
    let same = true; for (let i = 0; i < b1.mix[0].length; i++) if (b1.mix[0][i] !== b2.mix[0][i] || b1.mix[1][i] !== b2.mix[1][i]) { same = false; break; }
    // WAV roundtrip of the loop
    const wav = BF.encodeWav(a.mix, 48000); const ac = new OfflineAudioContext(2, 1, 48000); const dec = await ac.decodeAudioData(wav.slice(0));
    let peak = 0; for (const v of L) peak = Math.max(peak, Math.abs(v));
    return { okR, jumpR, N, med, seamJump, seamLev, p10, p90, err, same, decLen: dec.length, bits: new DataView(wav).getUint16(34, true), renderSeconds: a.renderSeconds, peakDb: 20 * Math.log10(peak), avgDb: rmsDb(L) };
  });
  ok('M5.2', m5.okR && m5.jumpR <= 3 * m5.med && m5.N === 60 * 48000 && m5.seamJump <= 3 * m5.med && m5.seamLev >= m5.p10 - 0.5 && m5.seamLev <= m5.p90 + 0.5,
    `N=${m5.N}, seam jump ${m5.seamJump.toExponential(2)} vs median step ${m5.med.toExponential(2)}, seam window ${m5.seamLev.toFixed(1)} dB within [${m5.p10.toFixed(1)}, ${m5.p90.toFixed(1)}]; loop rms ${m5.avgDb.toFixed(1)} dBFS peak ${m5.peakDb.toFixed(1)} dBFS; rendered in ${m5.renderSeconds.toFixed(1)} s`);
  ok('M5.3', m5.same, 'bit-identical: ' + m5.same);
  ok('M5.4', m5.err < 1e-4, `max |mix − Σstems| = ${m5.err.toExponential(2)}`);

  // ---------- M5.1 live record 5 s ----------
  await page.evaluate(() => BF.applyPreset('Rain on a pond'));
  // the recording must span exactly the time between the Record and Stop clicks as the page received them
  await page.evaluate(() => { window.__recT = []; document.getElementById('recBtn').addEventListener('click', () => window.__recT.push(performance.now()), true); });
  await page.click('#recBtn'); await page.waitForTimeout(4950); await page.click('#recBtn');
  await page.waitForFunction(() => document.querySelectorAll('#exports a').length > 0, null, { timeout: 5000 });
  const m51 = await page.evaluate(async () => {
    const links = [...document.querySelectorAll('#exports a')]; const a = links.find(l => l.download.endsWith('_mix.wav'));
    const buf = await (await fetch(a.href)).arrayBuffer(); const dv = new DataView(buf);
    const ac = new OfflineAudioContext(2, 1, 48000); const dec = await ac.decodeAudioData(buf.slice(0));
    let e = 0; const d = dec.getChannelData(0); for (const v of d) e += v * v;
    const dc = async suf => { const l = links.find(x => x.download.endsWith(suf)); const b = await (await fetch(l.href)).arrayBuffer(); return (await ac.decodeAudioData(b)); };
    const st = await Promise.all(['_bubbles.wav', '_splash.wav', '_vessel.wav'].map(dc)); let stemErr = 0;
    for (let c = 0; c < 2; c++) { const m = dec.getChannelData(c), a = st[0].getChannelData(c), b = st[1].getChannelData(c), v = st[2].getChannelData(c); for (let i = 0; i < m.length; i++) stemErr = Math.max(stemErr, Math.abs(m[i] - a[i] - b[i] - v[i])); }
    return { span: (window.__recT[1] - window.__recT[0]) / 1000, stemErr, riff: String.fromCharCode(...new Uint8Array(buf, 0, 4)), bits: dv.getUint16(34, true), ch: dv.getUint16(22, true), sr: dv.getUint32(24, true), dur: dec.duration, files: links.map(l => l.download), rms: Math.sqrt(e / d.length) };
  });
  ok('M5.1', m51.riff === 'RIFF' && m51.bits === 24 && m51.ch === 2 && m51.sr === 48000 && m51.stemErr < 1e-4 && Math.abs(m51.dur - m51.span) < 0.1 && Math.abs(m51.dur - 5) < 0.5 && m51.rms > 1e-4, JSON.stringify(m51));

  // ---------- M5.5 presets ----------
  const m55 = await page.evaluate(() => { const out = {}; for (const [name, p] of Object.entries(BF.PRESETS)) { BF.applyPreset(name);
      const s = BF.settings; let good = s.liquid === p.liquid && s.container === p.container && Math.abs(s.listener - p.listener) < 1e-9 && s.space === p.space && s.tool === p.tool && Math.abs(s.muffle - p.muffle) < 1e-9;
      if (p.depth != null && s.depth !== p.depth) good = false; if (p.fill != null && Math.abs(BF.sim.fill - p.fill) > 1e-9) good = false;
      if (p.sizeCurve && JSON.stringify(s.sizeCurve) !== JSON.stringify(p.sizeCurve)) good = false;
      for (const k of ['rain', 'boil', 'vent', 'drip', 'faucet', 'loop']) if (p[k]) for (const kk in p[k]) if (s[k][kk] !== p[k][kk]) good = false;
      if (!document.querySelector('#tools button.on') || document.querySelector('#tools button.on').dataset.tool !== p.tool) good = false;
      for (const k of ['rain', 'boil', 'vent']) if (p[k] && p[k].on !== undefined && s[k].on !== p[k].on) good = false;
      const sel = document.querySelector('#secLiquid select').value === p.liquid && document.querySelectorAll('#secVessel select')[0].value === p.container;
      out[name] = good && sel; } return out; });
  ok('M5.5', Object.values(m55).every(Boolean), JSON.stringify(m55));

  // ---------- M1.1 (errors on file:// and http://) ----------
  const p2 = await openPage(browser, `http://127.0.0.1:${port}/`);
  const b2 = await p2.page.locator('#tank').boundingBox(); await p2.page.mouse.click(b2.x + 300, b2.y + 300);
  await p2.page.waitForFunction(() => BF.ready, null, { timeout: 5000 }); await p2.page.waitForTimeout(300);
  ok('M1.1', errs.length === 0 && p2.errs.length === 0, `file:// errors ${JSON.stringify(errs)}; http errors ${JSON.stringify(p2.errs)}`);

  srv.close(); await browser.close();
  const failed = results.filter(r => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} automated criteria pass` + (failed.length ? '; failing: ' + failed.map(f => f.id).join(', ') : ''));
  fs.writeFileSync(path.resolve(__dirname, 'last-results.json'), JSON.stringify(results, null, 1));
  process.exit(failed.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
