/**
 * 功能 7 真实文件往返：点击「保存成果」下载 JSON，
 * 再通过「打开成果」文件选择器上传，断言文档完整恢复且可继续编辑。
 */
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const URL = 'http://localhost:5173/';
const downloadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'survey-dl-'));
const errors: string[] = [];

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--no-sandbox', '--disable-setuid-sandbox'],
  defaultViewport: { width: 1680, height: 1000 },
});

try {
  const page = await browser.newPage();
  const client = await page.target().createCDPSession();
  await client.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: downloadDir });
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto(URL, { waitUntil: 'networkidle0' });
  await new Promise((r) => setTimeout(r, 1000));

  // 先做一次编辑，制造可验证的差异化状态
  await page.evaluate(() => {
    const store = (window as unknown as { __surveyStore: {
      courtyards: Array<{ id: string; houses: Array<{ id: string }> }>;
      updateHouseDimensions: (a: string, b: string, c: { depth: number }) => void;
    } }).__surveyStore;
    const c0 = store.courtyards[0];
    store.updateHouseDimensions(c0.id, c0.houses[0].id, { depth: 6666 });
  });

  // 点击保存
  await page.evaluate(() => {
    (document.querySelector('tool-bar')?.shadowRoot?.getElementById('save') as HTMLElement)?.click();
  });
  await new Promise((r) => setTimeout(r, 800));
  const files = fs.readdirSync(downloadDir).filter((f) => f.endsWith('.json'));
  if (files.length !== 1) throw new Error(`期望 1 个 JSON 下载，实际 ${files.length}: ${files.join(',')}`);
  const savedPath = path.join(downloadDir, files[0]);
  const saved = JSON.parse(fs.readFileSync(savedPath, 'utf8'));
  console.log('  ✓ 成果 JSON 已下载:', files[0]);
  if (saved.schemaVersion !== 1) throw new Error('schemaVersion 不正确');
  const savedDepth = saved.courtyards[0].houses[0].depth;
  if (savedDepth !== 6666) throw new Error(`保存的进深应为 6666，实际 ${savedDepth}`);
  console.log('  ✓ 保存内容包含编辑后的进深 6666');

  // 通过「打开成果」上传
  const fileInput = await page.evaluateHandle(() =>
    document.querySelector('tool-bar')?.shadowRoot?.getElementById('open-file'),
  );
  const input = fileInput.asElement()!;
  await input.uploadFile(savedPath);
  await new Promise((r) => setTimeout(r, 800));

  const reopened = await page.evaluate(() => {
    const store = (window as unknown as { __surveyStore: {
      doc: { courtyards: Array<{ id: string; houses: Array<{ id: string; depth: number }>; links: unknown[]; walls: unknown[]; entrances: unknown[] }> };
      courtyards: Array<{ id: string }>;
      updateHouseDimensions: (a: string, b: string, c: { depth: number }) => void;
    } }).__surveyStore;
    const c0doc = store.doc.courtyards[0];
    const c0live = store.courtyards[0];
    const houseId = c0doc.houses[0].id;
    const restored = {
      courtyardCount: store.doc.courtyards.length,
      depthRestored: c0doc.houses[0].depth,
      hasLinks: c0doc.links.length > 0,
      hasLayers: c0doc.walls.length > 0 && c0doc.entrances.length > 0,
    };
    // 重开后再编辑，验证恢复出的文档仍可继续编辑
    store.updateHouseDimensions(c0live.id, houseId, { depth: 7777 });
    return { ...restored, editableAfterReopen: store.doc.courtyards[0].houses[0].depth === 7777 };
  });

  if (reopened.courtyardCount !== 4) throw new Error('重开后院落数不对');
  if (reopened.depthRestored !== 6666) throw new Error('重开后进深未恢复');
  if (!reopened.hasLinks || !reopened.hasLayers) throw new Error('引线或图层关系丢失');
  if (!reopened.editableAfterReopen) throw new Error('重开后无法继续编辑');
  console.log('  ✓ 重开后 4 个院落、进深 6666、引线与图层分组完整恢复');
  console.log('  ✓ 重开后仍可继续编辑（进深改为 7777 生效）');

  const status = await page.evaluate(() => document.getElementById('status')?.textContent);
  console.log('  状态栏:', status);

  if (errors.length) throw new Error('页面错误: ' + errors.join('; '));
  console.log('\n功能7 文件往返测试通过 ✔');
} finally {
  await browser.close();
  fs.rmSync(downloadDir, { recursive: true, force: true });
}
