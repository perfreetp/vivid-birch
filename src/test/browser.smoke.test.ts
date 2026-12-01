import { chromium, type Browser, type Page } from 'playwright';
import { describe, expect, it, beforeAll, afterAll } from 'vitest';

const URL = 'http://127.0.0.1:5173/';

/** 沿嵌套 shadow root 下降定位元素：app-shell(light) → 组件(shadow) → 内部选择器。 */
async function pierce(page: Page, componentTag: string, innerSelector: string) {
  return page.evaluate(
    ({ tag, sel }) => {
      const shell = document.querySelector('app-shell');
      const component = shell?.shadowRoot?.querySelector(tag);
      return component?.shadowRoot?.querySelector(sel) ?? null;
    },
    { tag: componentTag, sel: innerSelector },
  );
}

async function pierceClick(page: Page, componentTag: string, innerSelector: string) {
  await page.evaluate(
    ({ tag, sel }) => {
      const shell = document.querySelector('app-shell');
      const component = shell?.shadowRoot?.querySelector(tag);
      (component?.shadowRoot?.querySelector(sel) as HTMLElement | null)?.click();
    },
    { tag: componentTag, sel: innerSelector },
  );
}

async function pierceCount(page: Page, componentTag: string, innerSelector: string) {
  return page.evaluate(
    ({ tag, sel }) => {
      const shell = document.querySelector('app-shell');
      const component = shell?.shadowRoot?.querySelector(tag);
      return component?.shadowRoot?.querySelectorAll(sel).length ?? 0;
    },
    { tag: componentTag, sel: innerSelector },
  );
}

describe('浏览器运行时冒烟（真实 WebGL2）', () => {
  let browser: Browser;
  let page: Page;
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];

  beforeAll(async () => {
    browser = await chromium.launch({
      headless: true,
      args: ['--use-gl=angle', '--use-angle=gl', '--enable-unsafe-swiftshader'],
    });
    page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));
    await page.goto(URL, { waitUntil: 'networkidle' });
  });

  afterAll(async () => browser.close());

  it('挂载所有自定义元素与布局区域', async () => {
    await page.waitForSelector('app-shell', { timeout: 15000 });
    for (const tag of ['valley-viewport', 'valley-toolbar', 'valley-presence', 'valley-camera-panel', 'valley-sun-panel', 'valley-fog-panel', 'valley-vegetation-panel', 'valley-timeline']) {
      const el = await pierce(page, tag, '*');
      expect(el).toBeTruthy();
    }
  });

  it('PlayCanvas 引擎成功启动并持续渲染（帧时/draw calls 出现）', async () => {
    await page.waitForFunction(
      () => {
        const vp = document.querySelector('app-shell')?.shadowRoot?.querySelector('valley-viewport');
        const text = vp?.shadowRoot?.querySelector('.status')?.textContent ?? '';
        return /帧时|draw calls/.test(text);
      },
      { timeout: 20000 },
    );
  });

  it('摆放机位后时间线可固化镜头', async () => {
    await pierceClick(page, 'valley-camera-panel', '#add');
    await pierceClick(page, 'valley-timeline', '#snapshot');
    const count = await pierceCount(page, 'valley-timeline', '.shot');
    expect(count).toBeGreaterThan(0);
  });

  it('新增雾层并调节密度，滑杆生效', async () => {
    await pierceClick(page, 'valley-fog-panel', '#add');
    const text = await page.evaluate(() => {
      const panel = document.querySelector('app-shell')?.shadowRoot?.querySelector('valley-fog-panel');
      const input = panel?.shadowRoot?.querySelector<HTMLInputElement>('input[data-density]');
      if (!input) return null;
      input.value = '0.6';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return panel?.shadowRoot?.querySelector('.layer .mono')?.textContent ?? null;
    });
    expect(text).toContain('0.60');
  });

  it('撒播植被后实例化桶出现', async () => {
    await pierceClick(page, 'valley-vegetation-panel', '#scatter');
    await page.waitForFunction(
      () =>
        (document
          .querySelector('app-shell')
          ?.shadowRoot?.querySelector('valley-vegetation-panel')
          ?.shadowRoot?.querySelectorAll('.bucket').length ?? 0) > 0,
      { timeout: 8000 },
    );
  });

  it('整个会话没有未捕获错误或引擎报错', () => {
    const serious = consoleErrors.filter((e) => !/WebGPU|GPUAdapter|favicon|GroupCache|No available adapters|Unable to retrieve/i.test(e));
    expect(pageErrors).toEqual([]);
    expect(serious).toEqual([]);
  });
}, 60000);
