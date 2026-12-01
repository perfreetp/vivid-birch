/* 把 index.html + css + vendor fabric + js 全部内联，生成：
 *   dist/observation-standalone.html  完整单文件（双击即可分享）
 *   tools/artifact-fragment.html       Artifact 发布用片段（无 doctype/html/head/body）
 * 用法：node tools/build-standalone.cjs
 */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const html = read('index.html');
const css = read('css/style.css');
const scripts = [
  ['vendor/fabric.min.js', read('vendor/fabric.min.js')],
  ['js/geometry.js', read('js/geometry.js')],
  ['js/layout.js', read('js/layout.js')],
  ['js/scene.js', read('js/scene.js')],
  ['js/app.js', read('js/app.js')],
];
for (const [name, code] of scripts) {
  if (/<\/script/i.test(code)) throw new Error(`${name} 含有 </script>，不能内联`);
}

// 抽取 <body> 内、脚本标签之前的页面标记
const bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<script\s+src="vendor\/fabric\.min\.js"><\/script>/);
if (!bodyMatch) throw new Error('无法定位 body 标记段');
const markup = bodyMatch[1].trim();

const inlineScripts = scripts.map(([, code]) => `<script>\n${code}\n</script>`).join('\n');
const title = '特摄微缩布景 · 日照观察台';

const standalone = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${title}</title>
<style>
${css}
</style>
</head>
<body>
${markup}
${inlineScripts}
</body>
</html>
`;

const fragment = `<title>${title}</title>
<style>
${css}
</style>
${markup}
${inlineScripts}
`;

fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
fs.writeFileSync(path.join(root, 'dist', 'observation-standalone.html'), standalone);
fs.writeFileSync(path.join(root, 'tools', 'artifact-fragment.html'), fragment);
console.log('standalone bytes:', Buffer.byteLength(standalone));
console.log('fragment bytes:', Buffer.byteLength(fragment));
