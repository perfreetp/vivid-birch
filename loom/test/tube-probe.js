const puppeteer = require('puppeteer-core');
const path = require('path');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
(async () => {
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: true,
    userDataDir: path.join(__dirname, 'chrome-profile-probe'),
    args: ['--no-sandbox', '--enable-webgl', '--ignore-gpu-blocklist', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    defaultViewport: { width: 1200, height: 800 },
  });
  const page = await browser.newPage();
  page.on('pageerror', e => console.log('PAGEERROR', e.message));
  await page.goto('file:///D:/ccfb/runs/45635/workspace/loom/index.html', { waitUntil: 'load' });
  await new Promise(r => setTimeout(r, 3000));
  const result = await page.evaluate(() => {
    const B = window.BABYLON;
    const out = { hasPath: typeof B.Path, hasPath3D: typeof B.Path3D, TubeBuilder: typeof B.TubeBuilder, MB: typeof B.MeshBuilder, createTube: typeof (B.MeshBuilder && B.MeshBuilder.CreateTube) };
    const c = document.createElement('canvas'); c.width = 64; c.height = 64; document.body.appendChild(c);
    const engine = new B.Engine(c, true, {});
    const scene = new B.Scene(engine);
    const pts = [new B.Vector3(0, 0, 0), new B.Vector3(1, 0.2, 0), new B.Vector3(2, 0, 0), new B.Vector3(3, 0.2, 0)];
    const tryCase = (name, fn) => { try { const m = fn(); return name + ': OK ' + (m ? m.name + ' verts=' + (m.getTotalVertices ? m.getTotalVertices() : '?') : '?'); } catch (e) { return name + ': FAIL ' + e.message; } };
    out.array = tryCase('array', () => B.MeshBuilder.CreateTube('t1', { path: pts, radius: 0.1, tessellation: 8, cap: true }, scene));
    if (B.Path) {
      try {
        const p = new B.Path(pts[0]);
        p.addLine(pts[0], pts[1]); p.addLine(pts[1], pts[2]); p.addLine(pts[2], pts[3]);
        out.pathObj = tryCase('Path(addLine)', () => B.MeshBuilder.CreateTube('t2', { path: p, radius: 0.1, tessellation: 8, cap: true }, scene));
      } catch (e) { out.pathObj = 'Path ctor/use FAIL ' + e.message; }
    }
    // Curve3 spline points
    try {
      const curve = B.Curve3.CreateCatmullRomSpline(pts, 20, false);
      out.curveProto = Object.getOwnPropertyNames(Object.getPrototypeOf(curve)).join(',');
      const cp = curve.getPoints ? curve.getPoints() : null;
      out.curvePts = cp ? cp.length : 'no getPoints';
      out.curveTube = tryCase('curvePointsArray', () => B.MeshBuilder.CreateTube('t3', { path: cp, radius: 0.1, tessellation: 8, cap: true }, scene));
    } catch (e) { out.curveTube = 'curve FAIL ' + e.message; }
    // Path via static From?
    try { out.PathKeys = B.Path ? Object.getOwnPropertyNames(B.Path).join(',') : 'no B.Path'; } catch (e) {}
    engine.dispose();
    return out;
  });
  console.log(JSON.stringify(result, null, 2));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
