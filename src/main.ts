import { SurveyCanvas } from './components/survey-canvas.js';
import { PropertyPanel } from './components/property-panel.js';
import { ToolBar } from './components/tool-bar.js';
import { RecognitionLog } from './components/recognition-log.js';
import { DocStore } from './core/store.js';
import { importBundle, reopenDocument } from './io/import.js';
import { openDocumentFile, saveDocumentFile, saveSVGFile } from './io/persist.js';
import { buildSampleBundle, linkSectionsToHouses } from './data/sample.js';

customElements.define('survey-canvas', SurveyCanvas);
customElements.define('property-panel', PropertyPanel);
customElements.define('tool-bar', ToolBar);
customElements.define('recognition-log', RecognitionLog);

function bootstrap(): void {
  const canvasEl = document.querySelector<SurveyCanvas>('survey-canvas')!;
  const panelEl = document.querySelector<PropertyPanel>('property-panel')!;
  const logEl = document.querySelector<RecognitionLog>('recognition-log')!;
  const statusEl = document.getElementById('status')!;

  // 启动即载入示例工程，打开即可看到完整带状图版
  const initialDoc = importBundle(buildSampleBundle());
  linkSectionsToHouses(initialDoc.courtyards);
  const store = new DocStore(initialDoc);
  logEl.setLog(store.doc.recognitionLog);

  const scene = canvasEl.bind(store);
  panelEl.bind(store);
  scene.onSelect = () => panelEl.update();

  // 暴露到全局便于自动化测试与控制台调试
  (window as unknown as { __surveyStore: DocStore }).__surveyStore = store;

  const setStatus = (text: string) => {
    statusEl.textContent = text;
  };
  setStatus(`已载入 ${store.doc.projectName}：${store.courtyards.length} 个院落图版`);

  document.addEventListener('mode-change', ((e: Event) => {
    scene.setMode((e as CustomEvent).detail.mode);
  }));

  document.addEventListener('grade-change', ((e: Event) => {
    scene.setPreviewGrade((e as CustomEvent).detail.grade);
  }));

  document.addEventListener('zoom', ((e: Event) => {
    canvasEl.zoom((e as CustomEvent).detail.factor);
  }));
  document.addEventListener('fit', () => canvasEl.fit());

  document.addEventListener('load-sample', () => {
    const doc = importBundle(buildSampleBundle());
    linkSectionsToHouses(doc.courtyards);
    store.replaceDocument(doc);
    logEl.setLog(doc.recognitionLog);
    canvasEl.fit();
    setStatus(`已载入示例：${doc.courtyards.length} 个院落`);
  });

  document.addEventListener('import-file', (async (e: Event) => {
    try {
      const file: File = (e as CustomEvent).detail.file;
      const json = JSON.parse(await file.text()) as unknown;
      // 同时支持「原始导入包」与「完整成果文件」
      const doc = isFullDocument(json)
        ? reopenDocument(json)
        : importBundle(json as Parameters<typeof importBundle>[0]);
      linkSectionsToHouses(doc.courtyards);
      store.replaceDocument(doc);
      logEl.setLog(doc.recognitionLog);
      canvasEl.fit();
      setStatus(`导入完成：${doc.courtyards.length} 个院落，识别 ${doc.recognitionLog.length} 个图层`);
    } catch (err) {
      setStatus(`导入失败：${(err as Error).message}`);
    }
  }));

  document.addEventListener('open-file', (async (e: Event) => {
    try {
      const doc = await openDocumentFile((e as CustomEvent).detail.file as File);
      store.replaceDocument(doc);
      logEl.setLog(doc.recognitionLog);
      canvasEl.fit();
      setStatus(`已打开成果文件：${doc.courtyards.length} 个院落，编辑关系完整恢复`);
    } catch (err) {
      setStatus(`打开失败：${(err as Error).message}`);
    }
  }));

  document.addEventListener('save', () => {
    saveDocumentFile(store.doc, `${store.doc.projectName}.json`);
    setStatus('成果已保存：图层分组、引线、孔洞关系全部可继续编辑');
  });

  document.addEventListener('export-svg', () => {
    saveSVGFile(canvasEl.exportSVG(), `${store.doc.projectName}.svg`);
    setStatus('SVG 图版已导出（可编辑数据请另存 JSON）');
  });
}

function isFullDocument(json: unknown): boolean {
  return (
    typeof json === 'object' &&
    json !== null &&
    (json as { schemaVersion?: unknown }).schemaVersion === 1 &&
    Array.isArray((json as { courtyards?: unknown }).courtyards)
  );
}

bootstrap();
