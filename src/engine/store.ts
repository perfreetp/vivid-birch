// 存档：参数 + 手调记录按版名存 localStorage，支持 JSON 导出/导入
import type { PlateDocument } from './types';

const PREFIX = 'woodblock-studio/doc/';
const INDEX_KEY = 'woodblock-studio/index';

export function listDocs(): { name: string; updatedAt: number }[] {
  try {
    const raw = localStorage.getItem(INDEX_KEY);
    if (!raw) return [];
    const names = JSON.parse(raw) as string[];
    return names
      .map((name) => {
        const doc = loadDoc(name);
        return doc ? { name, updatedAt: doc.updatedAt } : null;
      })
      .filter((x): x is { name: string; updatedAt: number } => x !== null)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

function readIndex(): string[] {
  try {
    return JSON.parse(localStorage.getItem(INDEX_KEY) ?? '[]') as string[];
  } catch {
    return [];
  }
}

function writeIndex(names: string[]): void {
  localStorage.setItem(INDEX_KEY, JSON.stringify(names));
}

export function saveDoc(doc: PlateDocument): void {
  const payload: PlateDocument = { ...doc, updatedAt: Date.now() };
  localStorage.setItem(PREFIX + doc.name, JSON.stringify(payload));
  const names = readIndex();
  if (!names.includes(doc.name)) {
    names.push(doc.name);
    writeIndex(names);
  }
}

export function loadDoc(name: string): PlateDocument | null {
  try {
    const raw = localStorage.getItem(PREFIX + name);
    return raw ? (JSON.parse(raw) as PlateDocument) : null;
  } catch {
    return null;
  }
}

export function deleteDoc(name: string): void {
  localStorage.removeItem(PREFIX + name);
  writeIndex(readIndex().filter((n) => n !== name));
}

export function exportDoc(doc: PlateDocument): void {
  const blob = new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${doc.name}.woodblock.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export function importDoc(file: File): Promise<PlateDocument> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const doc = JSON.parse(String(reader.result)) as PlateDocument;
        if (!doc.name || !doc.params || !Array.isArray(doc.strokes)) {
          throw new Error('文件格式不正确');
        }
        resolve(doc);
      } catch (e) {
        reject(e);
      }
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}
