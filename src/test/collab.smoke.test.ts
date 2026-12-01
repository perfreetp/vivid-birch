import { chromium, type Browser, type Page, type Frame } from 'playwright';
import { describe, expect, it, beforeAll, afterAll } from 'vitest';

const HARNESS = 'http://127.0.0.1:5173/collab-harness.html';

/**
 * 两个同源 iframe 共享浏览器分区，BroadcastChannel 互通，等价于同浏览器两个标签页。
 * 外层 about:blank 与 iframe 跨源，故用 Playwright 的 frame API 直接访问框架内 DOM。
 */
describe('双视图实时协同（BroadcastChannel，模拟两个标签页）', () => {
  let browser: Browser;
  let page: Page;
  let frameA: Frame;
  let frameB: Frame;
  const errors: string[] = [];

  beforeAll(async () => {
    browser = await chromium.launch({
      headless: true,
      args: ['--use-gl=angle', '--use-angle=gl', '--enable-unsafe-swiftshader'],
    });
    page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
    page.on('pageerror', (e) => errors.push(e.message));
    // 外层同为 http 源，避免 about:blank 嵌入 localhost 触发 PNA 拦截
    await page.goto(HARNESS, { waitUntil: 'domcontentloaded' });

    // 轮询等待两个目标框架就绪
    const deadline = Date.now() + 25000;
    let frames: Frame[] = [];
    while (Date.now() < deadline) {
      frames = page.frames().filter((f) => f.url().includes('scene=collab-frame'));
      if (frames.length === 2) break;
      await page.waitForTimeout(300);
    }
    expect(frames.length).toBe(2);
    [frameA, frameB] = frames;
    for (const f of frames) {
      await f.waitForFunction(
        () =>
          /帧时|draw calls/.test(
            document.querySelector('app-shell')?.shadowRoot?.querySelector('valley-viewport')?.shadowRoot?.querySelector('.status')?.textContent ?? '',
          ),
        { timeout: 25000 },
      );
    }
  });

  afterAll(async () => browser.close());

  const inFrame = (frame: Frame, fn: () => unknown) => frame.evaluate(fn);

  it('A 改光位、B 同时加雾层，双端收敛且互不覆盖', async () => {
    await inFrame(frameA, () => {
      const panel = document.querySelector('app-shell')!.shadowRoot!.querySelector('valley-sun-panel')!;
      const az = panel.shadowRoot!.getElementById('az') as HTMLInputElement;
      az.value = '5.0';
      az.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await inFrame(frameB, () => {
      document
        .querySelector('app-shell')!.shadowRoot!.querySelector('valley-fog-panel')!.shadowRoot!.getElementById('add')!.click();
    });

    await page.waitForTimeout(1000);

    const fogA = await inFrame(frameA, () =>
      document.querySelector('app-shell')!.shadowRoot!.querySelector('valley-fog-panel')!.shadowRoot!.querySelectorAll('.layer').length,
    );
    const fogB = await inFrame(frameB, () =>
      document.querySelector('app-shell')!.shadowRoot!.querySelector('valley-fog-panel')!.shadowRoot!.querySelectorAll('.layer').length,
    );
    const azB = await inFrame(
      frameB,
      () =>
        Number(
          (document.querySelector('app-shell')!.shadowRoot!.querySelector('valley-sun-panel')!.shadowRoot!.getElementById('az') as HTMLInputElement)
            .value,
        ),
    );

    expect(fogA).toBe(1);
    expect(fogB).toBe(1);
    expect(azB).toBeCloseTo(5.0, 1);
  });

  it('presence 条在双端显示对端在线', async () => {
    await page.waitForTimeout(3500);
    const peers = await inFrame(
      frameA,
      () => document.querySelector('app-shell')!.shadowRoot!.querySelector('valley-presence')!.shadowRoot!.querySelectorAll('.peer').length,
    );
    expect(peers).toBeGreaterThanOrEqual(1);
  });

  it('协同过程无未捕获错误', () => {
    const serious = errors.filter((e) => !/WebGPU|No available adapters|Unable to retrieve/i.test(e));
    expect(serious).toEqual([]);
  });
}, 60000);
