import { createServer } from 'vite';
class MC { width=0;height=0;getContext(){return {createImageData:(w:number,h:number)=>({data:new Uint8ClampedArray(w*h*4),width:w,height:h}),putImageData(){},drawImage(){},clearRect(){},fillRect(){}}}}
// @ts-ignore
globalThis.document = { createElement: () => new MC() } as any;
const vite = await createServer({ server:{middlewareMode:true}, appType:'custom', logLevel:'error' });
const { BlockEngine } = await vite.ssrLoadModule('/src/engine/compositor.ts');
const base = { length:180,width:120,thickness:14,species:'camphor' as const,seed:20261201,grooveDensity:0.35,wear:0.3,ink:0.55 };
const e = new BlockEngine();
let t = performance.now(); await e.render(base,[]); console.log('冷启动全量:', (performance.now()-t).toFixed(0),'ms');
t = performance.now(); await e.render({...base,ink:0.8},[]); console.log('只改墨色:', (performance.now()-t).toFixed(0),'ms');
t = performance.now(); await e.render({...base,wear:0.6},[]); console.log('只改磨损:', (performance.now()-t).toFixed(0),'ms');
t = performance.now(); await e.render({...base,grooveDensity:0.6},[]); console.log('只改刀痕密度:', (performance.now()-t).toFixed(0),'ms');
t = performance.now(); await e.render({...base,length:300,width:240},[]); console.log('改大尺寸全量:', (performance.now()-t).toFixed(0),'ms');
const strokes = Array.from({length:10},(_,k)=>({id:`s${k}`,tool:'carve' as const,points:[{x:k*8-40,y:k*3},{x:k*8+10-40,y:k*3+5}],sizeMm:6,strength:0.8,createdAt:k}));
t = performance.now(); await e.render({...base},strokes); console.log('10笔手调重渲:', (performance.now()-t).toFixed(0),'ms');
await vite.close();
