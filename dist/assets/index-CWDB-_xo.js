const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["./SceneController-D1-zG-sU.js","./playcanvas-C1bRqGJQ.js","./vendor-BWiFldHi.js","./capture-CyV-jCGX.js","./zipWriter-DFPkiWMT.js"])))=>i.map(i=>d[i]);
import{_ as v}from"./playcanvas-C1bRqGJQ.js";import{p as k}from"./vendor-BWiFldHi.js";(function(){const t=document.createElement("link").relList;if(t&&t.supports&&t.supports("modulepreload"))return;for(const s of document.querySelectorAll('link[rel="modulepreload"]'))o(s);new MutationObserver(s=>{for(const n of s)if(n.type==="childList")for(const a of n.addedNodes)a.tagName==="LINK"&&a.rel==="modulepreload"&&o(a)}).observe(document,{childList:!0,subtree:!0});function e(s){const n={};return s.integrity&&(n.integrity=s.integrity),s.referrerPolicy&&(n.referrerPolicy=s.referrerPolicy),s.crossOrigin==="use-credentials"?n.credentials="include":s.crossOrigin==="anonymous"?n.credentials="omit":n.credentials="same-origin",n}function o(s){if(s.ep)return;s.ep=!0;const n=e(s);fetch(s.href,n)}})();const I=Symbol("valley-app-context");function P(i,t){i[I]=t}function d(i){let t=i;for(;t;){if(t instanceof HTMLElement){const o=t[I];if(o)return o}const e=t.getRootNode();e instanceof ShadowRoot?t=e.host:t=t.parentNode}throw new Error("AppContext 未提供：组件必须挂载在 app-shell 内")}class R extends HTMLElement{canvas=null;status=null;snapBadge=null;initPromise=null;connectedCallback(){const t=this.attachShadow({mode:"open"});t.innerHTML=`
      <style>
        :host { display: block; position: relative; grid-area: viewport; background: #0d1116; overflow: hidden; }
        canvas { width: 100%; height: 100%; display: block; touch-action: none; }
        .status { position: absolute; top: 8px; left: 8px; background: rgba(0,0,0,0.55); padding: 4px 10px;
          border-radius: 4px; font-size: 12px; color: #cfe0f0; pointer-events: none; }
        .snap { position: absolute; bottom: 10px; left: 10px; background: rgba(216,163,79,0.92); color: #1a1408;
          padding: 4px 10px; border-radius: 4px; font-weight: 600; display: none; }
        .snap.on { display: block; }
        .hint { position: absolute; right: 10px; bottom: 10px; color: #8fa3b5; font-size: 11px; }
      </style>
      <div class="status" part="status">引擎初始化中…</div>
      <div class="snap" part="snap"></div>
      <div class="hint">拖拽模式由工具栏切换 · 滚轮暂由轨道相机预留</div>
    `,this.canvas=document.createElement("canvas"),t.prepend(this.canvas),this.status=t.querySelector(".status"),this.snapBadge=t.querySelector(".snap"),this.initPromise=this.boot()}async boot(){const t=d(this);try{const{SceneController:e}=await v(async()=>{const{SceneController:s}=await import("./SceneController-D1-zG-sU.js");return{SceneController:s}},__vite__mapDeps([0,1,2]),import.meta.url),o=await e.create(t.store,this.canvas,{onStats:s=>{this.status&&(this.status.textContent=`帧时 ${s.frameMs.toFixed(2)} ms · draw calls ${s.drawCalls}`)},onSnap:s=>this.renderSnap(s)});t.controller=o,this.status&&(this.status.textContent="就绪 · WebGPU/WebGL2"),window.addEventListener("resize",this.onResize)}catch(e){this.status&&(this.status.textContent=`引擎启动失败：${e.message}`)}}renderSnap(t){if(this.snapBadge)if(t?.snapped&&t.target){const e=t.target.kind==="rig"?`吸附机位：${t.target.meta?.rigName??t.target.id}`:`吸附等高线：${t.target.meta?.elevation?.toFixed(1)??""} m`;this.snapBadge.textContent=e,this.snapBadge.classList.add("on")}else this.snapBadge.classList.remove("on")}onResize=()=>{d(this).controller?.resize()};disconnectedCallback(){window.removeEventListener("resize",this.onResize),d(this).controller?.destroy()}get ready(){return this.initPromise??Promise.resolve()}}class T extends HTMLElement{shadow;connectedCallback(){this.shadow=this.attachShadow({mode:"open"}),this.shadow.innerHTML=`
      <style>
        :host { grid-area: topbar; display: flex; align-items: center; gap: 10px; padding: 0 14px;
          background: var(--panel); border-bottom: 1px solid var(--border); }
        .title { font-weight: 700; color: var(--accent); letter-spacing: 0.05em; }
        .group { display: flex; gap: 6px; align-items: center; padding-left: 12px; border-left: 1px solid var(--border); }
        select, button { width: auto; }
        .role-sup { color: var(--accent-2); font-weight: 600; }
        .role-comp { color: var(--accent); font-weight: 600; }
      </style>
      <span class="title">谷口逆光调光</span>
      <div class="group">
        <span class="muted">角色</span>
        <select id="role">
          <option value="supervisor">视效总监（搭景）</option>
          <option value="compositor">合成师（调光）</option>
        </select>
        <span id="role-tag" class="role-sup">总监</span>
      </div>
      <div class="group">
        <span class="muted">拖拽</span>
        <button data-mode="none" class="toggled">选择</button>
        <button data-mode="camera">机位</button>
        <button data-mode="sun">光位</button>
        <button data-mode="fog">雾层</button>
      </div>
      <div class="group">
        <button id="undo">↶ 撤销机位</button>
        <button id="redo">↷ 重做</button>
      </div>
      <div class="spacer"></div>
      <div class="group">
        <button id="save">存底稿</button>
        <button id="export" class="primary">导出镜头包</button>
      </div>
    `,this.bind()}bind(){const t=d(this),e=this.shadow.getElementById("role"),o=this.shadow.getElementById("role-tag");e.value=t.role,e.addEventListener("change",()=>{const a=e.value;t.setRole(a),o.textContent=a==="supervisor"?"总监":"合成师",o.className=a==="supervisor"?"role-sup":"role-comp"}),this.shadow.querySelectorAll("[data-mode]").forEach(a=>{a.addEventListener("click",()=>{this.shadow.querySelectorAll("[data-mode]").forEach(r=>r.classList.remove("toggled")),a.classList.add("toggled");const l=a.dataset.mode;t.controller?.beginDrag(l)})});const s=this.shadow.getElementById("undo"),n=this.shadow.getElementById("redo");s.addEventListener("click",()=>{const a=t.store.undo();a&&t.collab.commit(a),t.store.recentConflicts.length>0&&t.toast(`部分回退：${t.store.recentConflicts.join("、")} 已被协作者改动，予以保留`,"conflict")}),n.addEventListener("click",()=>{const a=t.store.redo();a&&t.collab.commit(a)}),this.shadow.getElementById("save").addEventListener("click",()=>{this.dispatchEvent(new CustomEvent("app:save"))}),this.shadow.getElementById("export").addEventListener("click",()=>{this.dispatchEvent(new CustomEvent("app:export"))}),t.store.emitter.on("history",a=>{s.disabled=!a.canUndo,n.disabled=!a.canRedo})}}class z extends HTMLElement{shadow;connectedCallback(){this.shadow=this.attachShadow({mode:"open"}),this.shadow.innerHTML=`
      <style>
        :host { display: block; }
        .panel-section { padding: 12px; border-bottom: 1px solid var(--border); }
        h3 { margin: 0 0 8px; font-size: 12px; color: var(--accent); }
        .row { display:flex; gap:8px; }
        .row > * { flex: 1; }
      </style>
      <div class="panel-section">
        <h3>太阳光位</h3>
        <label>方位角 <span class="mono" id="az-val"></span></label>
        <input type="range" id="az" min="0" max="6.2832" step="0.01" />
        <label>高度角 <span class="mono" id="el-val"></span></label>
        <input type="range" id="el" min="0.04" max="1.4" step="0.01" />
        <label>强度 <span class="mono" id="int-val"></span></label>
        <input type="range" id="intensity" min="0.2" max="8" step="0.1" />
        <div class="row">
          <div><label>阴影</label><select id="shadows"><option value="true">开</option><option value="false">关</option></select></div>
          <div><label>体积光束</label><select id="shaft"><option value="true">开</option><option value="false">关</option></select></div>
        </div>
      </div>
    `,this.bind(),this.render(),d(this).store.emitter.on("change",e=>{e.paths.some(o=>o.startsWith("sun"))&&this.render()})}bind(){const t=d(this),e=(o,s)=>{const n=t.store.dispatch(o,{label:s,coalesceKey:s});t.collab.commit(n)};this.shadow.getElementById("az").addEventListener("input",o=>{const s=Number(o.target.value);e([{path:"sun.azimuth",value:s}],"sun-azimuth")}),this.shadow.getElementById("el").addEventListener("input",o=>{const s=Number(o.target.value);e([{path:"sun.elevation",value:s}],"sun-elevation")}),this.shadow.getElementById("intensity").addEventListener("input",o=>{const s=Number(o.target.value);e([{path:"sun.intensity",value:s}],"sun-intensity")}),this.shadow.getElementById("shadows").addEventListener("change",o=>{e([{path:"sun.castShadows",value:o.target.value==="true"}],"sun-shadows")}),this.shadow.getElementById("shaft").addEventListener("change",o=>{e([{path:"sun.shaftEnabled",value:o.target.value==="true"}],"sun-shaft")})}render(){const t=d(this).store.state.sun,e=(o,s)=>{const n=this.shadow.getElementById(o);n&&document.activeElement!==n&&(n.value=s)};e("az",String(t.azimuth)),e("el",String(t.elevation)),e("intensity",String(t.intensity)),this.shadow.getElementById("shadows").value=String(t.castShadows),this.shadow.getElementById("shaft").value=String(t.shaftEnabled),this.shadow.getElementById("az-val").textContent=`${(t.azimuth*180/Math.PI).toFixed(0)}°`,this.shadow.getElementById("el-val").textContent=`${(t.elevation*180/Math.PI).toFixed(0)}°`,this.shadow.getElementById("int-val").textContent=t.intensity.toFixed(1)}}function A(i,t,e,o=.5){const s=i.height(t-o,e),n=i.height(t+o,e),a=i.height(t,e-o),l=i.height(t,e+o),r=(s-n)/(2*o),c=(a-l)/(2*o),h=Math.hypot(r,1,c);return[r/h,1/h,c/h]}function rt(i,t,e){return[Math.min(i.maxX,Math.max(i.minX,t)),Math.min(i.maxZ,Math.max(i.minZ,e))]}function O(i){return Math.hypot(i[0],i[1],i[2])}function lt(i){const t=O(i);return t>1e-9?[i[0]/t,i[1]/t,i[2]/t]:[0,0,0]}function ct(i,t){return Math.hypot(i[0]-t[0],i[2]-t[2])}function b(i,t,e){return i+(t-i)*e}function _(i,t,e){return Math.min(e,Math.max(t,i))}function j(i){let t=i>>>0;return()=>{t|=0,t=t+1831565813|0;let e=Math.imul(t^t>>>15,1|t);return e=e+Math.imul(e^e>>>7,61|e)^e,((e^e>>>14)>>>0)/4294967296}}function E(i){const t=j(i),e=256,o=new Float32Array(e*e);for(let a=0;a<o.length;a++)o[a]=t();const s=(a,l)=>{const r=(a%e+e)%e,c=(l%e+e)%e;return o[c*e+r]},n=a=>a*a*(3-2*a);return(a,l)=>{const r=Math.floor(a),c=Math.floor(l),h=n(a-r),p=n(l-c),g=s(r,c),m=s(r+1,c),B=s(r,c+1),H=s(r+1,c+1);return b(b(g,m,h),b(B,H,h),p)}}const w={size:400,axisAngle:.32,floorHalfWidth:26,depth:70,slopePower:1.6,meanderAmplitude:14,seed:20260607,noiseFrequency:.012};class dt{params;bounds;heightRange;cosA;sinA;noise;coarseNoise;constructor(t={}){this.params={...w,...t};const e=this.params.size;this.bounds={minX:-e/2,maxX:e/2,minZ:-e/2,maxZ:e/2},this.cosA=Math.cos(this.params.axisAngle),this.sinA=Math.sin(this.params.axisAngle),this.noise=E(this.params.seed),this.coarseNoise=E(this.params.seed^2654435769),this.heightRange=this.computeHeightRange()}toLocal(t,e){const o=t*this.cosA+e*this.sinA,s=-t*this.sinA+e*this.cosA;return[o,s]}axisDirection(){return[this.cosA,0,this.sinA]}height(t,e){const o=this.params,[s,n]=this.toLocal(t,e),a=o.meanderAmplitude*Math.sin(s*.018)*Math.sin(s*.007+1.3),l=Math.abs(n-a);let r;if(l<=o.floorHalfWidth)r=0;else{const g=_((l-o.floorHalfWidth)/(o.size*.5-o.floorHalfWidth),0,1);r=o.depth*Math.pow(g,o.slopePower)}const c=o.meanderAmplitude*.35*Math.sin(s*.011+.6),h=(this.noise(t*o.noiseFrequency,e*o.noiseFrequency)-.5)*o.depth*.08+(this.coarseNoise(t*o.noiseFrequency*.31,e*o.noiseFrequency*.31)-.5)*o.depth*.12,p=l<=o.floorHalfWidth?.25:1;return r+c+h*p}normal(t,e){return A(this,t,e,.6)}computeHeightRange(){let t=1/0,e=-1/0;const o=this.params.size/40;for(let s=this.bounds.minX;s<=this.bounds.maxX;s+=o)for(let n=this.bounds.minZ;n<=this.bounds.maxZ;n+=o){const a=this.height(s,n);a<t&&(t=a),a>e&&(e=a)}return{min:t,max:e}}}const f=Symbol("field-delete");function u(i="id"){const t=typeof crypto<"u"&&"randomUUID"in crypto?crypto.randomUUID().slice(0,8):Math.random().toString(36).slice(2,10);return`${i}_${t}`}function D(i=u("scene")){return{schemaVersion:1,sceneId:i,revision:0,terrain:{kind:"procedural",size:w.size,segments:160,procedural:{...w},heightmapRef:null,satelliteRef:null,analyticsRevision:0},atmosphere:{fogType:"FOG_EXP2",fogDensity:.0016,fogColor:[.72,.78,.86]},cameras:{},sun:{azimuth:2.35,elevation:.22,intensity:3.2,color:[1,.86,.66],castShadows:!0,shaftEnabled:!0},fogLayers:{},vegetation:{},shots:{},assets:{}}}class N extends HTMLElement{shadow;connectedCallback(){this.shadow=this.attachShadow({mode:"open"}),this.shadow.innerHTML=`
      <style>
        .panel-section { padding: 12px; border-bottom: 1px solid var(--border); }
        h3 { margin: 0 0 8px; font-size: 12px; color: var(--accent); }
        .layer { background: var(--panel-2); border: 1px solid var(--border); border-radius: 5px;
          padding: 8px; margin-bottom: 8px; }
        .layer header { display:flex; justify-content: space-between; align-items:center; }
        .name { font-weight: 600; }
        input[type=range] { width: 100%; }
        button { padding: 3px 8px; font-size: 12px; }
      </style>
      <div class="panel-section">
        <h3>体积雾分层</h3>
        <button id="add" class="primary" style="width:100%">＋ 新增雾层</button>
        <div id="layers" style="margin-top:10px"></div>
      </div>
    `,this.shadow.getElementById("add").addEventListener("click",()=>this.addLayer()),d(this).store.emitter.on("change",e=>{e.paths.some(o=>o.startsWith("fogLayers"))&&this.render()}),this.render()}addLayer(){const t=d(this),e=u("fog"),o=Object.keys(t.store.state.fogLayers).length,s={id:e,name:`雾层 ${o+1}`,order:o,band:{bottom:2,top:14+o*6},horizontalBounds:{cx:0,cz:0,rx:90,rz:90},density:.25,color:[.82,.88,.94],conformToTerrain:!0},n=t.store.dispatch(Object.entries(s).map(([a,l])=>({path:`fogLayers.${e}.${a}`,value:l})),{label:"add-fog-layer"});t.collab.commit(n)}render(){const t=d(this),e=this.shadow.getElementById("layers");e.innerHTML="";const o=Object.values(t.store.state.fogLayers).sort((s,n)=>s.order-n.order);for(const s of o){const n=document.createElement("div");n.className="layer",n.innerHTML=`
        <header><span class="name">${s.name} <span class="muted">#${s.order}</span></span>
        <button data-del="${s.id}">删除</button></header>
        <label>密度 <span class="mono">${s.density.toFixed(2)}</span></label>
        <input type="range" min="0.02" max="1" step="0.01" value="${s.density}" data-density="${s.id}" />
        <label>顶层高度 ${s.band.top.toFixed(0)} m</label>
        <input type="range" min="4" max="80" step="1" value="${s.band.top}" data-top="${s.id}" />
      `,e.appendChild(n)}e.querySelectorAll("[data-density]").forEach(s=>{s.addEventListener("input",()=>{const n=s.dataset.density,a=t.store.dispatch([{path:`fogLayers.${n}.density`,value:Number(s.value)}],{label:"fog-density",coalesceKey:`fog-density-${n}`});t.collab.commit(a)})}),e.querySelectorAll("[data-top]").forEach(s=>{s.addEventListener("change",()=>{const n=s.dataset.top,a=t.store.dispatch([{path:`fogLayers.${n}.band.top`,value:Number(s.value)}],{label:"fog-band"});t.collab.commit(a)})}),e.querySelectorAll("[data-del]").forEach(s=>{s.addEventListener("click",()=>{const n=s.dataset.del,a=t.store.dispatch([{path:`fogLayers.${n}`,value:f}],{label:"delete-fog-layer"});t.collab.commit(a)})})}}class U extends HTMLElement{shadow;connectedCallback(){this.shadow=this.attachShadow({mode:"open"}),this.shadow.innerHTML=`
      <style>
        .panel-section { padding: 12px; border-bottom: 1px solid var(--border); }
        h3 { margin: 0 0 8px; font-size: 12px; color: var(--accent); }
        .item { padding: 6px 8px; border: 1px solid var(--border); border-radius: 4px; margin-bottom: 6px;
          cursor: pointer; display:flex; justify-content:space-between; align-items:center; }
        .item.active { border-color: var(--accent-2); background: rgba(90,169,230,0.12); }
        button { padding: 3px 8px; font-size: 12px; }
      </style>
      <div class="panel-section">
        <h3>分镜机位</h3>
        <button id="add" class="primary" style="width:100%">＋ 摆放机位（默认谷口）</button>
        <div id="list" style="margin-top:10px"></div>
        <label>视野 FOV（度）</label>
        <input type="range" id="fov" min="24" max="90" step="1" />
      </div>
    `;const t=d(this);this.shadow.getElementById("add").addEventListener("click",()=>this.addCamera()),this.shadow.getElementById("fov").addEventListener("input",e=>{const o=this.activeId;if(!o)return;const s=t.store.dispatch([{path:`cameras.${o}.fov`,value:Number(e.target.value)}],{label:"camera-fov"});t.collab.commit(s)}),t.store.emitter.on("change",e=>{e.paths.some(o=>o.startsWith("cameras"))&&this.render()}),this.render()}activeId=null;addCamera(){const t=d(this),e=u("cam"),o=t.controller?.heightField,s=0,n=(o?.bounds.minZ??-180)*.7,a=o?o.height(s,n)+6:20,l={id:e,name:`机位 ${Object.keys(t.store.state.cameras).length+1}`,position:[s,a,n],orientation:[0,0,0,1],fov:45,moveDirection:[0,0,1],focusTarget:[0,o?o.height(0,0)+4:6,0],snapLock:null},r=t.store.dispatch(Object.entries(l).map(([c,h])=>({path:`cameras.${e}.${c}`,value:h})),{label:"add-camera"});t.collab.commit(r),this.select(e)}select(t){this.activeId=t,d(this).controller?.setActiveCamera(t),this.render()}render(){const t=d(this),e=this.shadow.getElementById("list");e.innerHTML="";const o=Object.values(t.store.state.cameras);for(const n of o){const a=document.createElement("div");a.className=`item${this.activeId===n.id?" active":""}`,a.innerHTML=`<span>${n.name}</span><span class="muted mono">${n.snapLock?"吸附":"自由"}</span>`,a.addEventListener("click",()=>this.select(n.id)),e.appendChild(a)}const s=this.activeId?t.store.state.cameras[this.activeId]?.fov:45;this.shadow.getElementById("fov").value=String(s??45)}}const F=[{id:"pine",label:"针叶树"},{id:"shrub",label:"灌木"},{id:"grass",label:"草簇"}];class V extends HTMLElement{shadow;connectedCallback(){this.shadow=this.attachShadow({mode:"open"}),this.shadow.innerHTML=`
      <style>
        .panel-section { padding: 12px; border-bottom: 1px solid var(--border); }
        h3 { margin: 0 0 8px; font-size: 12px; color: var(--accent); }
        .row { display:flex; gap:6px; }
        .row > * { flex:1; }
        .bucket { font-size: 12px; padding: 4px 0; color: var(--muted); display:flex; justify-content:space-between; }
      </style>
      <div class="panel-section">
        <h3>基础植被撒播</h3>
        <label>物种</label>
        <select id="species">${F.map(s=>`<option value="${s.id}">${s.label}</option>`).join("")}</select>
        <label>坡位带</label>
        <select id="zone">
          <option value="crest">脊线带</option>
          <option value="slope" selected>谷坡带</option>
          <option value="valleyFloor">谷底带</option>
        </select>
        <label>数量 <span class="mono" id="count-val"></span></label>
        <input type="range" id="count" min="200" max="4000" step="100" value="1500" />
        <div class="row" style="margin-top:8px">
          <button id="scatter" class="primary">撒播一版</button>
          <button id="clear">清空</button>
        </div>
        <div id="buckets" style="margin-top:10px"></div>
      </div>
    `;const t=this.shadow.getElementById("count"),e=this.shadow.getElementById("count-val");t.addEventListener("input",()=>e.textContent=t.value),e.textContent=t.value,this.shadow.getElementById("scatter").addEventListener("click",()=>this.scatter()),this.shadow.getElementById("clear").addEventListener("click",()=>this.clearAll()),d(this).store.emitter.on("change",s=>{s.paths.some(n=>n.startsWith("vegetation"))&&this.renderBuckets()}),this.renderBuckets()}scatter(){const t=d(this),e=u("veg"),o={id:e,speciesId:this.shadow.getElementById("species").value,zone:this.shadow.getElementById("zone").value,seed:Math.floor(Math.random()*1e9),count:Number(this.shadow.getElementById("count").value),slopeRange:[.05,1.1],scaleRange:[.7,1.6],castShadows:!0},s=t.store.dispatch(Object.entries(o).map(([n,a])=>({path:`vegetation.${e}.${n}`,value:a})),{label:"scatter-vegetation"});t.collab.commit(s)}clearAll(){const t=d(this),e=Object.keys(t.store.state.vegetation);if(e.length===0)return;const o=t.store.dispatch(e.map(s=>({path:`vegetation.${s}`,value:f})),{label:"clear-vegetation"});t.collab.commit(o)}renderBuckets(){const t=d(this),e=this.shadow.getElementById("buckets"),o=Object.values(t.store.state.vegetation);e.innerHTML=o.map(s=>`<div class="bucket"><span>${s.speciesId} · ${s.zone}</span><span class="mono">${s.count}</span></div>`).join("")}}function q(i,t,e={}){const o=Object.values(i.shots).map(s=>{const n=i.cameras[s.rigId];return{shotId:s.id,name:s.name,camera:{rigId:s.rigId,fov:n?.fov??50,path:s.keys},sun:s.sun,fogLayers:Object.values(i.fogLayers).sort((a,l)=>a.order-l.order).map(a=>({layerId:a.id,name:a.name,order:a.order,band:a.band,density:s.fogDensities[a.id]??a.density,color:a.color})),keyframes:s.keyframeRefs.filter(a=>e[a]!==void 0)}});return{schemaVersion:1,exportedAt:t,coordinateSystem:{unit:"metre",upAxis:"Y",handedness:"right",angleUnit:"radian"},terrain:{kind:i.terrain.kind,size:i.terrain.size,axisAngle:i.terrain.procedural.axisAngle,floorHalfWidth:i.terrain.procedural.floorHalfWidth,heightmapRef:i.terrain.heightmapRef,satelliteRef:i.terrain.satelliteRef},atmosphere:i.atmosphere,shots:o}}function S(i,t,e,o){const s={};for(const a of Object.values(i.fogLayers))s[a.id]=a.density;const n=i.cameras[t];return{id:o,name:e,rigId:t,keys:n?[{t:0,position:[...n.position],orientation:[...n.orientation],focusTarget:[...n.focusTarget]}]:[],sun:{azimuth:i.sun.azimuth,elevation:i.sun.elevation,intensity:i.sun.intensity},fogDensities:s,keyframeRefs:[]}}const K=Object.freeze(Object.defineProperty({__proto__:null,buildShotPackage:q,snapshotShot:S},Symbol.toStringTag,{value:"Module"}));class W extends HTMLElement{shadow;frameUrls=new Map;connectedCallback(){this.shadow=this.attachShadow({mode:"open"}),this.shadow.innerHTML=`
      <style>
        :host { grid-area: timeline; background: var(--panel); display:flex; flex-direction:column; }
        .bar { display:flex; align-items:center; gap:8px; padding: 8px 12px; border-bottom: 1px solid var(--border); }
        .shots { display:flex; gap:10px; padding: 10px 12px; overflow-x:auto; flex:1; }
        .shot { min-width: 170px; background: var(--panel-2); border:1px solid var(--border); border-radius:6px;
          padding:8px; display:flex; flex-direction:column; gap:6px; }
        .shot img { width:100%; height:78px; object-fit: cover; background:#0d1116; border-radius:4px; }
        h3 { margin:0; font-size:12px; color:var(--accent); }
      </style>
      <div class="bar">
        <h3>镜头时间线</h3>
        <button id="snapshot" class="primary">固化当前为镜头</button>
        <button id="render">试渲关键帧</button>
        <span class="muted" id="hint">镜头保存当前相机路径、光位与各层雾浓度</span>
      </div>
      <div class="shots" id="shots"></div>
    `,this.shadow.getElementById("snapshot").addEventListener("click",()=>this.snapshot()),this.shadow.getElementById("render").addEventListener("click",()=>this.renderKeyframe()),d(this).store.emitter.on("change",e=>{e.paths.some(o=>o.startsWith("shots"))&&this.render()}),this.render()}snapshot(){const t=d(this),e=Object.keys(t.store.state.cameras);if(e.length===0){t.toast("请先在机位面板摆放至少一个机位");return}const o=e[0],s=u("shot"),n=S(t.store.state,o,`镜头 ${Object.keys(t.store.state.shots).length+1}`,s),a=t.store.dispatch(Object.entries(n).map(([l,r])=>({path:`shots.${s}.${l}`,value:r})),{label:"add-shot"});t.collab.commit(a)}async renderKeyframe(){const t=d(this),e=t.controller,o=e?.engineApp,s=Object.keys(t.store.state.shots);if(!o||s.length===0){t.toast("没有可试渲的镜头");return}const n=s[s.length-1],a=e.activeCameraEntity,{captureFrame:l}=await v(async()=>{const{captureFrame:m}=await import("./capture-CyV-jCGX.js");return{captureFrame:m}},__vite__mapDeps([3,1,2]),import.meta.url),r=await l(o,a.camera,640,360),c=u("kf"),h=new Blob([r.pngBytes.slice().buffer],{type:"image/png"}),p=URL.createObjectURL(h),g=t.store.dispatch([{path:`shots.${n}.keyframeRefs`,value:[...t.store.state.shots[n].keyframeRefs,c]}],{label:"keyframe"});t.collab.commit(g),this.frameUrls.set(c,p),this.render()}render(){const t=d(this),e=this.shadow.getElementById("shots"),o=this.frameUrls;e.innerHTML=Object.values(t.store.state.shots).map(s=>{const n=s.keyframeRefs[s.keyframeRefs.length-1],a=n&&o?.has(n)?`<img src="${o.get(n)}" alt="keyframe" />`:'<div class="muted" style="height:78px;display:flex;align-items:center;justify-content:center">未试渲</div>';return`<div class="shot"><strong>${s.name}</strong>${a}
          <span class="muted mono">光位 ${(s.sun.elevation*180/Math.PI).toFixed(0)}°仰 · 雾层 ${Object.keys(s.fogDensities).length}</span></div>`}).join("")}}class Z extends HTMLElement{shadow;connectedCallback(){this.shadow=this.attachShadow({mode:"open"}),this.shadow.innerHTML=`
      <style>
        :host { display:flex; align-items:center; gap:10px; padding: 8px 12px; background: var(--panel);
          border-bottom: 1px solid var(--border); }
        .peer { background: var(--panel-2); border:1px solid var(--border); border-radius: 20px;
          padding: 3px 12px; font-size: 12px; }
        .dot { display:inline-block; width:8px; height:8px; border-radius:50%; background: var(--ok); margin-right:6px; }
      </style>
      <span class="muted">协同：</span>
      <div id="peers" style="display:flex;gap:8px"></div>
    `;const t=d(this);t.collab.emitter.on("presence",()=>this.render()),setInterval(()=>t.collab.broadcastPresence(null),3e3),t.collab.broadcastPresence(null),this.render()}render(){const t=d(this),e=this.shadow.getElementById("peers"),o=t.collab.peersList;e.innerHTML=o.length?o.map(s=>`<span class="peer"><span class="dot"></span>${s.role==="supervisor"?"视效总监":"合成师"} · ${s.sessionId.slice(0,6)}</span>`).join(""):'<span class="muted">暂无对端（再开一个标签页即自动组网）</span>'}}const X=[["valley-viewport",R],["valley-toolbar",T],["valley-sun-panel",z],["valley-fog-panel",N],["valley-camera-panel",U],["valley-vegetation-panel",V],["valley-timeline",W],["valley-presence",Z]];function G(){for(const[i,t]of X)customElements.get(i)||customElements.define(i,t)}class Y extends HTMLElement{connectedCallback(){const t=this.attachShadow({mode:"open"});t.innerHTML=`
      <style>
        :host { display: grid; grid-template-rows: 48px 1fr 190px;
          grid-template-columns: 1fr 330px;
          grid-template-areas: "top top" "view side" "time side";
          height: 100vh; gap:1px; background: var(--border); }
        .top { grid-area: top; display:flex; flex-direction:column; }
        valley-viewport { grid-area: view; }
        .side { grid-area: side; background: var(--panel); overflow-y:auto; }
        valley-timeline { grid-area: time; }
      </style>
      <div class="top">
        <valley-toolbar></valley-toolbar>
        <valley-presence></valley-presence>
      </div>
      <valley-viewport></valley-viewport>
      <div class="side">
        <valley-camera-panel></valley-camera-panel>
        <valley-sun-panel></valley-sun-panel>
        <valley-fog-panel></valley-fog-panel>
        <valley-vegetation-panel></valley-vegetation-panel>
      </div>
      <valley-timeline></valley-timeline>
    `,this.addEventListener("app:save",()=>this.save()),this.addEventListener("app:export",()=>this.exportPackage())}async save(){const t=d(this),{DraftPersistence:e}=await v(async()=>{const{DraftPersistence:s}=await import("./persistence-B2P94b42.js");return{DraftPersistence:s}},[],import.meta.url);await new e().saveDraft({sceneId:t.store.state.sceneId,document:t.store.state,clocks:t.store.fieldClocks,savedAt:Date.now()}),t.toast("场景底稿已存入 IndexedDB")}async exportPackage(){const t=d(this),{buildShotPackage:e}=await v(async()=>{const{buildShotPackage:h}=await Promise.resolve().then(()=>K);return{buildShotPackage:h}},void 0,import.meta.url),{buildDeliveryZip:o}=await v(async()=>{const{buildDeliveryZip:h}=await import("./zipWriter-DFPkiWMT.js");return{buildDeliveryZip:h}},__vite__mapDeps([4,2]),import.meta.url),s=e(t.store.state,new Date().toISOString()),{bytes:n,entries:a}=o(s,{}),l=new Blob([n.slice().buffer],{type:"application/zip"}),r=URL.createObjectURL(l),c=document.createElement("a");c.href=r,c.download=`valley-shots-${t.store.state.sceneId}.zip`,c.click(),URL.revokeObjectURL(r),t.toast(`已导出镜头包（${a.length} 个条目）`)}}function M(i,t){return i.physical!==t.physical?i.physical<t.physical?-1:1:i.logical!==t.logical?i.logical<t.logical?-1:1:i.node===t.node?0:i.node<t.node?-1:1}function J(i,t){return M(i,t)===0}class Q{last;constructor(t,e=0){this.last={physical:e,logical:0,node:t}}get node(){return this.last.node}tick(t){return t>this.last.physical?this.last={physical:t,logical:0,node:this.last.node}:this.last={...this.last,logical:this.last.logical+1},{...this.last}}observe(t,e){const o=Math.max(e,this.last.physical,t.physical);let s=0;return o===this.last.physical&&o===t.physical?s=Math.max(this.last.logical,t.logical)+1:o===this.last.physical?s=this.last.logical+1:o===t.physical&&(s=t.logical+1),this.last={physical:o,logical:s,node:this.last.node},{...this.last}}current(){return{...this.last}}}function x(i,t){const e=$(t);let o=i;for(const s of e){if(o==null)return;o=o[s]}return o}function tt(i,t,e){const o=$(t);let s=i;for(let a=0;a<o.length-1;a++){const l=o[a],r=s[l];r==null?(s[l]={},s=s[l]):s=r}const n=o[o.length-1];e===f?delete s[n]:s[n]=e}function $(i){return i.split(".").filter(t=>t.length>0)}function y(i,t,e){const o=[],s=[],n=k(i,l=>{for(const r of e){const c=t[r.path];if(c&&M(r.hlc,c)<=0){s.push(r);continue}tt(l,r.path,r.value),o.push(r)}}),a=k(t,l=>{for(const r of o)l[r.path]=r.hlc});return{applied:o,skipped:s,doc:n,clocks:a}}function L(i,t){return!!i&&J(i,t)}class C{handlers=new Map;on(t,e){const o=this.handlers.get(t)??new Set;return o.add(e),this.handlers.set(t,o),()=>this.off(t,e)}off(t,e){this.handlers.get(t)?.delete(e)}emit(t,e){for(const o of this.handlers.get(t)??[])o(e)}clear(){this.handlers.clear()}}class et{constructor(t,e,o=()=>Date.now()){this.origin=e,this.now=o,this.doc=t,this.clock=new Q(e.sessionId,o())}doc;clocks={};clock;undoStack=[];redoStack=[];lastConflicts=[];emitter=new C;get state(){return this.doc}get fieldClocks(){return this.clocks}get canUndo(){return this.undoStack.length>0}get canRedo(){return this.redoStack.length>0}dispatch(t,e){const o=this.clock.tick(this.now()),s=t.map(r=>({...r,hlc:{...o}})),n={commandId:u("cmd"),label:e.label,coalesceKey:e.coalesceKey,records:s.map(r=>({path:r.path,forwardHlc:r.hlc,inverseValue:this.readPriorValue(r.path)}))},a=y(this.doc,this.clocks,s);this.doc=a.doc,this.clocks=a.clocks,this.coalesceOrPush(n),this.redoStack.length=0;const l={id:n.commandId,origin:this.origin,base:o,writes:s,label:e.label,coalesceKey:e.coalesceKey};return this.emitter.emit("change",{paths:a.applied.map(r=>r.path),origin:"local",conflicts:[]}),this.emitHistory(),l}applyRemote(t){for(const o of t.writes)this.clock.observe(o.hlc,this.now());const e=y(this.doc,this.clocks,t.writes);return this.doc=e.doc,this.clocks=e.clocks,e.applied.length>0&&this.emitter.emit("change",{paths:e.applied.map(o=>o.path),origin:"remote",conflicts:[]}),{applied:e.applied.map(o=>o.path),skipped:e.skipped.map(o=>o.path)}}replaceSnapshot(t,e){this.doc=t,this.clocks={...e},this.undoStack.length=0,this.redoStack.length=0,this.emitter.emit("change",{paths:[],origin:"remote",conflicts:[]}),this.emitHistory()}undo(){const t=this.undoStack.pop();if(!t)return null;const e=[],o=[],s=[];for(const n of t.records){if(!L(this.clocks[n.path],n.forwardHlc)){e.push(n.path);continue}const a=this.clock.tick(this.now());if(n.inverseValue===f){o.push({path:n.path,value:f,hlc:{...a}});continue}o.push({path:n.path,value:n.inverseValue,hlc:{...a}}),s.push({path:n.path,forwardHlc:{...a},inverseValue:x(this.doc,n.path)})}if(o.length>0){const n=y(this.doc,this.clocks,o);this.doc=n.doc,this.clocks=n.clocks}return this.lastConflicts=e,this.redoStack.push({commandId:u("redo"),label:t.label,coalesceKey:void 0,records:s}),this.emitter.emit("change",{paths:o.map(n=>n.path),origin:"undo",conflicts:e}),this.emitHistory(),o.length>0?{id:u("cmd"),origin:this.origin,base:this.clock.current(),writes:o,label:`undo:${t.label}`}:null}redo(){const t=this.redoStack.pop();if(!t)return null;const e=[],o=[],s=[];for(const n of t.records){if(!L(this.clocks[n.path],n.forwardHlc)){e.push(n.path);continue}const a=this.clock.tick(this.now());o.push({path:n.path,value:n.inverseValue,hlc:{...a}}),s.push({path:n.path,forwardHlc:{...a},inverseValue:x(this.doc,n.path)})}if(o.length>0){const n=y(this.doc,this.clocks,o);this.doc=n.doc,this.clocks=n.clocks}return this.lastConflicts=e,this.undoStack.push({commandId:u("undo"),label:t.label,coalesceKey:void 0,records:s}),this.emitter.emit("change",{paths:o.map(n=>n.path),origin:"undo",conflicts:e}),this.emitHistory(),o.length>0?{id:u("cmd"),origin:this.origin,base:this.clock.current(),writes:o,label:`redo:${t.label}`}:null}get recentConflicts(){return this.lastConflicts}coalesceOrPush(t){const e=this.undoStack[this.undoStack.length-1];if(!t.coalesceKey||!e||e.coalesceKey!==t.coalesceKey){this.undoStack.push(t);return}const o=new Set(e.records.map(s=>s.path));for(const s of t.records)if(o.has(s.path)){const n=e.records.find(a=>a.path===s.path);n.forwardHlc=s.forwardHlc}else e.records.push(s)}readPriorValue(t){const e=x(this.doc,t);return e===void 0?f:e}emitHistory(){this.emitter.emit("history",{canUndo:this.canUndo,canRedo:this.canRedo,conflicts:this.lastConflicts})}}class st{channel;constructor(t){this.channel=new BroadcastChannel(t)}send(t){this.channel.postMessage(t)}onMessage(t){this.channel.addEventListener("message",e=>{t(e.data)})}close(){this.channel.close()}}class ot{constructor(t,e,o){this.store=t,this.origin=o,this.transport=e,this.presence={sessionId:o.sessionId,role:o.role,selection:null,ts:Date.now()},e.onMessage(s=>this.handle(s))}emitter=new C;peers=new Map;transport;presence;commit(t){this.transport.send({type:"delta",command:t})}broadcastPresence(t){this.presence={...this.presence,selection:t,ts:Date.now()},this.transport.send({type:"presence",peer:this.presence})}requestSnapshot(){this.transport.send({type:"snapshot-req",from:this.origin})}get peersList(){return[...this.peers.values()]}close(){this.transport.close()}handle(t){switch(t.type){case"delta":if(t.command.origin.sessionId===this.origin.sessionId)return;{const e=this.store.applyRemote(t.command);this.emitter.emit("remote",e)}break;case"snapshot-req":this.transport.send({type:"snapshot",document:this.store.state,clocks:this.store.fieldClocks,from:this.origin});break;case"snapshot":if(t.from.sessionId===this.origin.sessionId)return;this.store.replaceSnapshot(t.document,t.clocks);break;case"presence":if(t.peer.sessionId===this.origin.sessionId)return;this.peers.set(t.peer.sessionId,t.peer),this.emitter.emit("presence",this.peersList);break}}}function nt(){G(),customElements.get("app-shell")||customElements.define("app-shell",Y);const i=new URLSearchParams(location.search),t=i.get("role")==="compositor"?"compositor":"supervisor",e=`${t}-${Math.random().toString(36).slice(2,8)}`,o=i.get("scene")??"valley-shared-scene",s=new et(D(o),{sessionId:e,role:t}),n=new st(`valley-scene-${o}`),a=new ot(s,n,{sessionId:e,role:t}),l=document.createElement("div");document.body.appendChild(l);const r=(p,g="info")=>{const m=document.createElement("div");m.className=`toast${g==="conflict"?" conflict":""}`,m.textContent=p,l.appendChild(m),setTimeout(()=>m.remove(),4200)},c={store:s,collab:a,role:t,setRole:p=>{c.role=p},controller:null,toast:r},h=document.createElement("app-shell");P(h,c),document.getElementById("app").appendChild(h),s.emitter.on("change",p=>{p.origin==="undo"&&p.conflicts.length>0&&r(`部分字段已被协作者改动并保留：${p.conflicts.join("、")}`,"conflict")}),window.addEventListener("beforeunload",()=>a.close())}nt();export{dt as P,rt as a,_ as c,ct as d,j as m,lt as n};
//# sourceMappingURL=index-CWDB-_xo.js.map
