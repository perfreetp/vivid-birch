import { writeFileSync } from 'node:fs';
import { buildSampleBundle } from '../src/data/sample.js';

const bundle = buildSampleBundle();
// 原始导入包不含 slopeSegments 的运行期 rise 细节，保留结构即可
writeFileSync('public/sample-import.json', JSON.stringify(bundle, null, 2), 'utf8');
console.log('written public/sample-import.json, courtyards:', bundle.courtyards.length);
