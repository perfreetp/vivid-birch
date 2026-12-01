const puppeteer = require('puppeteer-core');
(async () => {
  const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--no-sandbox','--disable-gpu'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1680, height: 1050 });
  await page.goto('file:///D:/ccfb/runs/45630/workspace/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__scene);
  await new Promise(r=>setTimeout(r,500));
  await page.click('#btnReset');
  await new Promise(r=>setTimeout(r,600));
  const m = await page.evaluate(() => {
    const toast = document.getElementById('toast');
    const wrap = document.getElementById('stageWrap');
    const card = document.querySelector('.stage-card');
    const tr = toast.getBoundingClientRect(), wr = wrap.getBoundingClientRect(), cr = card.getBoundingClientRect();
    return { scrollY: window.scrollY, innerH: window.innerHeight,
      toast: {top: tr.top, bottom: tr.bottom, h: tr.height, visible: getComputedStyle(toast).opacity},
      wrap: {top: wr.top, bottom: wr.bottom, h: wr.height},
      card: {top: cr.top, bottom: cr.bottom, h: cr.height} };
  });
  console.log(JSON.stringify(m, null, 1));
  await browser.close();
})();
