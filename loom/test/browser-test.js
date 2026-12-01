// 无头浏览器验证：加载页面、收集错误、截图、真实点击交织点与按钮
const puppeteer = require('puppeteer-core');
const path = require('path');
const fs = require('fs');

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const INDEX = 'file:///D:/ccfb/runs/45635/workspace/loom/index.html';
const OUT = __dirname;
const sleep = ms => new Promise(r => setTimeout(r, ms));

const errors = [];
const consoleMsgs = [];

async function launch() {
  return puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    userDataDir: path.join(OUT, 'chrome-profile-test'),
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--enable-webgl',
      '--ignore-gpu-blocklist',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--disable-gpu-sandbox',
      '--window-size=1600,1000',
    ],
    defaultViewport: { width: 1600, height: 1000, deviceScaleFactor: 1 },
  });
}

async function newPage(browser, tag) {
  const page = await browser.newPage();
  page.on('console', msg => {
    const t = msg.type();
    consoleMsgs['[' + tag + '] ' + t + ': ' + msg.text()];
    if (t === 'error') errors.push('[' + tag + '][console.error] ' + msg.text());
  });
  page.on('pageerror', err => errors.push('[' + tag + '][pageerror] ' + (err.stack || err.message)));
  return page;
}

async function waitReady(page, timeout = 30000) {
  await page.waitForFunction(() => !!(window.__loom && window.BABYLON), { timeout });
  await sleep(1800); // 让首帧/阴影/标签投影稳定
}

(async () => {
  const browser = await launch();
  let failures = 0;
  const check = (name, cond, extra) => {
    console.log((cond ? '  PASS ' : '  FAIL ') + name + (extra ? ' :: ' + extra : ''));
    if (!cond) failures++;
  };

  /* ---------- 场景 A：平纹起步 + 切 2/2 斜纹 + 10 纬（共 18 纬） ---------- */
  {
    const page = await newPage(browser, 'A-twill');
    await page.goto(INDEX + '?seed=8&pattern=twill22&steps=10', { waitUntil: 'load', timeout: 60000 });
    await waitReady(page);

    const st = await page.evaluate(() => window.__loom.state());
    console.log('  state A:', JSON.stringify(st));
    check('A 纬号=18', st.picks === 18, 'got ' + st.picks);
    check('A 经纱=40（28根/10cm × 14cm）', st.warps === 40, 'got ' + st.warps);
    check('A 交织点=720', st.points === 720, 'got ' + st.points);
    check('A 组织=2/2 斜纹', st.cycle === '2/2 斜纹', st.cycle);
    check('A 变更日志≥1', st.changes >= 1, String(st.changes));
    const readPick = await page.$eval('#read-pick', el => el.textContent);
    const readLen = await page.$eval('#read-length', el => el.textContent);
    const readPts = await page.$eval('#read-points', el => el.textContent);
    check('A 右侧读数同步 纬号 18', readPick === '18', readPick);
    check('A 已织长度>0', parseFloat(readLen) > 0, readLen);
    check('A 交织点读数 720', readPts.replace(/,/g, '') === '720', readPts);

    await page.screenshot({ path: path.join(OUT, 'shot-A-twill-growth.png') });

    // 真实鼠标点击一个斜纹区交织点（第 9 纬 index8，经纱 index2）
    const clickXY = await page.evaluate(() => {
      const c = document.getElementById('renderCanvas');
      const r = c.getBoundingClientRect();
      const s = window.__loom.projectCrossing(8, 2);
      return { x: r.left + s.x, y: r.top + s.y };
    });
    console.log('  click crossing at', JSON.stringify(clickXY));
    await page.mouse.click(clickXY.x, clickXY.y);
    await sleep(500);
    const detail = await page.evaluate(() => ({
      open: !document.getElementById('detail').hidden,
      pick: document.getElementById('d-pick').textContent,
      warp: document.getElementById('d-warp').textContent,
      rel: document.getElementById('d-rel').textContent.trim(),
      cycle: document.getElementById('d-cycle').textContent,
      pos: document.getElementById('d-pos').textContent,
      force: document.getElementById('d-force').textContent,
    }));
    console.log('  detail:', JSON.stringify(detail, null, 1));
    check('A 点击后详情卡打开', detail.open);
    check('A 详情显示第 9 梭', /第 9 纬/.test(detail.pick), detail.pick);
    check('A 详情显示经纱第 3 根', /第 3 根/.test(detail.warp), detail.warp);
    check('A 详情含上下关系', /经纱在上|纬纱在上/.test(detail.rel), detail.rel);
    check('A 详情组织为 2/2 斜纹', /2\/2 斜纹/.test(detail.cycle), detail.cycle);
    // 第 8 纬(index8) r=0，斜纹矩阵 row0 = [T,T,F,F]；i=2 → 纬在上
    check('A 该点关系正确（i=2 纬在上）', /纬纱在上/.test(detail.rel), detail.rel);
    await page.screenshot({ path: path.join(OUT, 'shot-B-detail.png') });

    // 点击「单步打纬」真实按钮 → 第 19 纬
    await page.click('#detail-close');
    await page.click('#btn-step');
    await sleep(900);
    const afterStep = await page.$eval('#read-pick', el => el.textContent);
    check('A 点单步后纬号=19', afterStep === '19', afterStep);
    await page.screenshot({ path: path.join(OUT, 'shot-C-after-step19.png') });

    // 连续织造 2.6s 后暂停
    await page.click('#btn-run');
    await sleep(2600);
    const runningLabel = await page.$eval('#btn-run', el => el.textContent);
    await page.click('#btn-run');
    await sleep(300);
    const afterRun = await page.$eval('#read-pick', el => el.textContent);
    check('A 连续按钮进入暂停态文案', runningLabel === '暂停织造', runningLabel);
    check('A 连续织造增加了纬数', parseInt(afterRun, 10) > 19, 'now ' + afterRun);
    await page.screenshot({ path: path.join(OUT, 'shot-D-continuous.png') });
    await page.close();
  }

  /* ---------- 场景 B：纯平纹起步默认页（无参数） ---------- */
  {
    const page = await newPage(browser, 'B-plain');
    await page.goto(INDEX, { waitUntil: 'load', timeout: 60000 });
    await waitReady(page);
    const st = await page.evaluate(() => window.__loom.state());
    check('B 默认预织 8 纬平纹', st.picks === 8, 'got ' + st.picks);
    check('B 默认组织平纹', st.cycle === '平纹 1/1', st.cycle);
    const editorCells = await page.$$eval('#cycle-editor .cell', els => els.length);
    check('B 平纹编辑器 4 格', editorCells === 4, String(editorCells));
    await page.screenshot({ path: path.join(OUT, 'shot-E-plain-default.png') });

    // 用 UI 切到斜纹但不打纬 → 青色 pending 标签
    await page.click('.preset[data-pattern="twill22"]');
    await sleep(400);
    const labels = await page.$$eval('.marker-label', els => els.map(e => ({ cls: e.className, text: e.textContent, shown: e.style.display !== 'none' })));
    console.log('  B labels:', JSON.stringify(labels));
    check('B 出现 pending 预告标签', labels.some(l => /待生效/.test(l.text) && l.cls.includes('pending')), JSON.stringify(labels));
    await page.screenshot({ path: path.join(OUT, 'shot-F-pending.png') });

    // 编辑器点一格 → 自定义
    await page.click('#cycle-editor .cell:nth-child(1)');
    await sleep(300);
    const st2 = await page.evaluate(() => window.__loom.state());
    check('B 编辑格子后组织=自定义', st2.cycle === '自定义组织', st2.cycle);
    await page.close();
  }

  /* ---------- 场景 C：重置按钮恢复平纹 8 纬 ---------- */
  {
    const page = await newPage(browser, 'C-reset');
    await page.goto(INDEX + '?seed=20&pattern=twill31&steps=6', { waitUntil: 'load', timeout: 60000 });
    await waitReady(page);
    const before = await page.evaluate(() => window.__loom.state());
    check('C 初始 26 纬', before.picks === 26, String(before.picks));
    await page.click('#btn-reset');
    await sleep(800);
    const after = await page.evaluate(() => window.__loom.state());
    check('C 重置后回到 8 纬', after.picks === 8, String(after.picks));
    check('C 重置后回到平纹', after.cycle === '平纹 1/1', after.cycle);
    check('C 重置后变更记录清空', after.changes === 0, String(after.changes));
    await page.screenshot({ path: path.join(OUT, 'shot-G-reset.png') });
    await page.close();
  }

  await browser.close();

  console.log('\n---- 浏览器控制台错误 (' + errors.length + ') ----');
  errors.forEach(e => console.log(e));
  fs.writeFileSync(path.join(OUT, 'console-log.txt'), consoleMsgs.join('\n') + '\n\nERRORS:\n' + errors.join('\n'), 'utf8');

  if (errors.length) { console.log('\n存在页面错误，视为失败'); failures++; }
  console.log('\n结果：' + (failures === 0 ? '全部通过 ✅' : failures + ' 项失败 ❌'));
  process.exit(failures === 0 ? 0 : 1);
})().catch(e => { console.error('脚本异常:', e); process.exit(2); });
