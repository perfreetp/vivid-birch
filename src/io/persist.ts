import type { SurveyDocument } from '../types.js';
import { reopenDocument } from './import.js';

/**
 * 成果文件保存/打开（功能 7）。
 * 文件为完整 SurveyDocument JSON：图层分组、标注引线、布尔孔洞、
 * 纵坡分段与手动图版位姿全部结构化保存，重开后每一项都可继续编辑。
 */
export function saveDocumentFile(doc: SurveyDocument, filename = 'survey-sheet.json'): void {
  const blob = new Blob([JSON.stringify(doc, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  downloadBlob(blob, filename);
}

export function saveSVGFile(svg: string, filename = 'survey-sheet.svg'): void {
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  downloadBlob(blob, filename);
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function openDocumentFile(file: File): Promise<SurveyDocument> {
  const text = await file.text();
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error('文件不是合法 JSON');
  }
  return reopenDocument(json);
}

/** 读取导入包（按院落编号分组的原始测绘数据） */
export async function readImportBundle(file: File): Promise<unknown> {
  const text = await file.text();
  return JSON.parse(text);
}
