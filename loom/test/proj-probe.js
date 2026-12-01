const puppeteer = require('puppeteer-core');
const path = require('path');
(async () => {
  const browser = await puppeteer.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true,
    userDataDir: path.join(__dirname, 'chrome-profile-proj'),
    args: ['--no-sandbox', '--enable-webgl', '--ignore-gpu-blocklist', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    defaultViewport: { width: 1600, height: 1000 },
  });
  const page = await browser.newPage();
  await page.goto('file:///D:/ccfb/runs/45635/workspace/loom/index.html?seed=8&pattern=twill22&steps=24&a=-1.5708&b=0.6', { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.__loom, { timeout: 30000 });
  await new Promise(r => setTimeout(r, 2500));
  const res = await page.evaluate(() => {
    const B = window.BABYLON;
    const { camera, scene } = window.__loom;
    const engine = scene.getEngine();
    const canvas = document.getElementById('renderCanvas');
    const rect = canvas.getBoundingClientRect();
    const out = { rect: { l: rect.left, t: rect.top, w: rect.width, h: rect.height }, renderW: engine.getRenderWidth(), renderH: engine.getRenderHeight() };
    const S = new B.Vector3(0, 0.24, -2.63);   // 金色边界条中心（截图中约 y=385）
    const A = new B.Vector3(0, 1.35, -2.63);   // 标签锚点
    const C = new B.Vector3(0, 0.15, -5.57);   // 相机目标
    const variants = {};
    const proj = (name, pos, mat, vp, flip) => {
      const p = B.Vector3.Project(pos, B.Matrix.Identity(), mat, vp);
      variants[name] = { raw: [+p.x.toFixed(3), +p.y.toFixed(3), +p.z.toFixed(3)],
        css: [Math.round(p.x * rect.width), Math.round((flip ? 1 - p.y : p.y) * rect.height)] };
    };
    const vp01 = new B.Viewport(0, 0, 1, 1);
    const vpPix = camera.viewport.toGlobal(engine.getRenderWidth(), engine.getRenderHeight());
    proj('S camTrans vp01 flip', S, camera.getTransformationMatrix(), vp01, true);
    proj('S camTrans vp01 noflip', S, camera.getTransformationMatrix(), vp01, false);
    proj('S sceneTrans vp01 flip', S, scene.getTransformMatrix(), vp01, true);
    proj('S sceneTrans vp01 noflip', S, scene.getTransformMatrix(), vp01, false);
    proj('S camTrans vpPix noflip', S, camera.getTransformationMatrix(), vpPix, false);
    proj('S sceneTrans vpPix noflip', S, scene.getTransformMatrix(), vpPix, false);
    proj('A camTrans vp01 flip', A, camera.getTransformationMatrix(), vp01, true);
    proj('A sceneTrans vp01 flip', A, scene.getTransformMatrix(), vp01, true);
    proj('C camTrans vp01 flip', C, camera.getTransformationMatrix(), vp01, true);
    out.variants = variants;
    out.cam = { alpha: camera.alpha, beta: camera.beta, radius: camera.radius, pos: camera.position.toString(), target: camera.target.toString(), fov: camera.fov, viewport: JSON.stringify(camera.viewport) };
    return out;
  });
  console.log(JSON.stringify(res, null, 1));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
