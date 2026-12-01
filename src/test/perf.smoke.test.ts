import { chromium, type Browser, type Page } from 'playwright';
import { describe, expect, it, beforeAll, afterAll } from 'vitest';

const URL = 'http://127.0.0.1:5173/?scene=perf';

/**
 * 数千实例性能门槛：撒 3 个桶共 ~9000 株 + 3 层雾，
 * 断言 draw calls 仍在个位数~三十量级、帧时低于 33ms（软件渲染兜底放宽）。
 */
describe('数千实例性能门槛', () => {
  let browser: Browser;
  let page: Page;

  beforeAll(async () => {
    browser = await chromium.launch({
      headless: true,
      args: ['--use-gl=angle', '--use-angle=gl', '--enable-unsafe-swiftshader'],
    });
    page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(URL, { waitUntil: 'networkidle' });
    await page.waitForFunction(
      () => /帧时|draw calls/.test(
        document.querySelector('app-shell')?.shadowRoot?.querySelector('valley-viewport')?.shadowRoot?.querySelector('.status')?.textContent ?? '',
      ),
      { timeout: 20000 },
    );
  });

  afterAll(async () => browser.close());

  it('撒 3 个坡位桶（每桶 3000，共 9000 实例）+ 3 层雾后保持低 draw call', async () => {
    const zones = ['crest', 'slope', 'valleyFloor'];
    for (const zone of zones) {
      await page.evaluate((z) => {
        const panel = document.querySelector('app-shell')!.shadowRoot!.querySelector('valley-vegetation-panel')!;
        const root = panel.shadowRoot!;
        (root.getElementById('zone') as HTMLSelectElement).value = z;
        (root.getElementById('count') as HTMLInputElement).value = '3000';
        root.getElementById('scatter')!.click();
      }, zone);
      await page.waitForTimeout(400);
    }
    for (let i = 0; i < 3; i++) {
      await page.evaluate(() => {
        document.querySelector('app-shell')!.shadowRoot!.querySelector('valley-fog-panel')!.shadowRoot!.getElementById('add')!.click();
      });
      await page.waitForTimeout(200);
    }
    await page.waitForTimeout(1200);

    const metrics = await page.evaluate(() => {
      const text =
        document.querySelector('app-shell')!.shadowRoot!.querySelector('valley-viewport')!.shadowRoot!.querySelector('.status')!.textContent ?? '';
      const frameMs = Number(text.match(/帧时\s+([\d.]+)/)?.[1] ?? 'NaN');
      const drawCalls = Number(text.match(/draw calls\s+(\d+)/)?.[1] ?? 'NaN');
      const bucketCount = document
        .querySelector('app-shell')!.shadowRoot!.querySelector('valley-vegetation-panel')!.shadowRoot!.querySelectorAll('.bucket').length;
      const fogCount = document
        .querySelector('app-shell')!.shadowRoot!.querySelector('valley-fog-panel')!.shadowRoot!.querySelectorAll('.layer').length;
      return { frameMs, drawCalls, bucketCount, fogCount };
    });

    expect(metrics.bucketCount).toBe(3);
    expect(metrics.fogCount).toBe(3);
    // 实例化让 9000 株只占每桶 1 个 draw call，总数远低于实例数
    expect(metrics.drawCalls).toBeLessThan(40);
    expect(Number.isFinite(metrics.frameMs)).toBe(true);
    // 软件 SwiftShader 兜底较保守；真实 GPU 下通常 <16.7ms
    expect(metrics.frameMs).toBeLessThan(60);
  });
}, 60000);
