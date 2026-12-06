// Standalone, offline review page using the application's actual theme palettes.
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)
const ts = require('typescript')
function readModule(relative) {
  const source = fs.readFileSync(path.join(root, relative), 'utf8')
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
  const exports = {}
  new Function('exports', js)(exports)
  return exports
}
const themes = readModule('src/shared/themes.ts')
const balanced = [
  ['slate', '#3c4654', '#475365', '#343d49', '#b4d2f0', '#365b7f', '#d0d9e4'],
  ['steel', '#485664', '#526273', '#3e4a57', '#bfd9eb', '#355e7b', '#dce6f0'],
  ['sage', '#414d48', '#4c5a53', '#37433d', '#b9d1b4', '#3d624a', '#d6e0da'],
  ['plum', '#4a4352', '#584f60', '#403947', '#d4bedf', '#71527e', '#e0d6e8'],
  ['stone', '#514c44', '#615b50', '#464139', '#e1caa2', '#765d36', '#e5dfd3'],
  ['neutral', '#50545b', '#5d626b', '#454951', '#d0d6e0', '#505b70', '#e2e6ed']
].map(([id, bg, panel, side, accent, strong, muted]) => ({
  id: 'balanced-' + id, concept: true,
  swatch: { bg, side, panel, border: '#9da8b8', title: '#ffffff', dim: muted, accent },
  vars: {
    '--bg': bg, '--panel-solid': side, '--panel-raised': panel, '--surface-card': panel,
    '--text': '#ffffff', '--text-muted': muted, '--accent': accent, '--accent-strong': strong,
    '--accent-soft': side, '--accent-contrast': '#ffffff', '--edge-card': '#8996a9', '--edge-control': '#c5cfdd'
  }
}))
const palettes = [...balanced, ...themes.THEME_IDS.map((id) => ({ id, swatch: themes.themeSwatch(id), vars: { ...themes.themeVars(id), ...themes.designVars(id) } }))]
const catalogs = Object.fromEntries(['en', 'tr'].map((lang) => {
  const { settings } = readModule(`src/shared/i18n/${lang}/settings.ts`)
  const { ui } = readModule(`src/shared/i18n/${lang}/ui.ts`)
  return [lang, { settings, ui }]
}))
const logoSvg = fs.readFileSync(path.join(root, 'resources/vizor-logo.svg'), 'utf8')
const html = `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Vizor · Theme picker</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#303640;color:#f2f3fa;font:15px/1.5 'Segoe UI',sans-serif}button,select{font:inherit}button{cursor:pointer}button:focus-visible,select:focus-visible{outline:3px solid #fff;outline-offset:4px}button[aria-pressed=true]{outline:2px solid #fff;outline-offset:2px}.review{padding:28px 36px;display:flex;gap:24px;align-items:center;border-bottom:1px solid #3d404c}.review h1{font-size:24px;margin:0}.review p{margin:5px 0 0;color:#b6b9c9;max-width:78ch}.review select{margin-left:auto;background:#20222b;color:#fff;padding:8px;border:1px solid #656b7e;border-radius:8px}.workspace{display:grid;grid-template-columns:300px minmax(0,1fr);gap:24px;padding:24px}.choices{display:flex;flex-direction:column;gap:18px}.swatches{display:grid;grid-template-columns:1fr 1fr;gap:10px}.swatch{padding:12px;border:1px solid #5c6172;border-radius:12px;text-align:left;min-height:86px}.swatch strong{display:block;margin-top:8px;font-size:13px}.dots{display:flex;gap:5px}.dots i{width:20px;height:20px;border:1px solid currentColor;border-radius:50%}.choice{padding:18px;background:#1d202a;border:1px solid #5c6172;border-radius:12px}.choice h2{font-size:14px;margin:0 0 10px}.choice output{display:block;font-size:17px;font-weight:600}.choice code{display:block;color:#b8bece;margin:8px 0 16px;overflow-wrap:anywhere}.choice button,.styles button{color:#fff;background:#303647;border:1px solid #7c859d;padding:8px 16px;border-radius:8px}.choice p{font-size:13px;color:#b8bece}.styles{display:flex;gap:10px}.preview{--bg:#0a0c12;--panel-solid:#161a25;--panel-raised:#24293a;--text:#eef0f6;--text-muted:#a3abbf;--accent:#a99dff;--accent-strong:#5847e6;--accent-soft:#282243;--accent-contrast:#fff;--ok:#4ade80;--edge-card:#5a6174;--surface-card:#161a25;background:var(--bg);color:var(--text);border:1px solid var(--edge-card);border-radius:18px;overflow:hidden;align-self:start;min-height:740px}.appbar{height:70px;display:flex;align-items:center;gap:14px;background:var(--panel-solid);padding:20px;border-bottom:1px solid var(--edge-card)}.logo{display:grid;place-items:center;background:var(--accent);color:var(--accent-contrast);width:32px;height:32px;border-radius:9px;font-weight:800}.logo svg{width:32px;height:32px}.brand{font:700 20px Bahnschrift,'Segoe UI',sans-serif}.search{border:1px solid var(--edge-control);padding:7px 14px;border-radius:8px;color:var(--text-muted);margin-left:auto;font-size:13px;min-width:34%}.frame{display:grid;grid-template-columns:175px minmax(0,1fr);min-height:670px}.sidebar{padding:24px 12px;background:var(--panel-solid);border-right:1px solid var(--edge-card)}.sidebar div{padding:10px 12px;border-radius:8px;margin-bottom:6px;font-size:13px}.sidebar .current{background:var(--accent-soft);color:var(--accent);font-weight:600}.sidebar small{display:block;padding:18px 12px 6px;color:var(--text-muted)}main{padding:28px}main h1{font:700 27px Bahnschrift,'Segoe UI',sans-serif;margin:0 0 6px}main>p{color:var(--text-muted);font-size:14px;margin:0 0 22px}.ready{border:1px solid var(--edge-card);border-left:4px solid var(--accent);border-radius:12px;background:var(--surface-card);padding:20px;margin-bottom:20px}.ready strong{font-size:18px}.ready p{font-size:13px;color:var(--text-muted);margin-bottom:0}.cards{display:grid;grid-template-columns:1fr 1fr;gap:16px}.card{padding:22px;background:var(--surface-card);border:1px solid var(--edge-card);border-radius:12px;min-width:0}.card h2{font-size:15px;margin:0 0 12px}.card p{font-size:13px;color:var(--text-muted)}.number{font:700 32px Bahnschrift,'Segoe UI',sans-serif}.badge{font-size:11px;color:var(--accent);background:var(--accent-soft);border-radius:20px;padding:4px 9px;float:right}.primary{background:var(--accent-strong);color:var(--accent-contrast);border:1px solid var(--accent-strong);padding:10px 16px;border-radius:8px;font-weight:600;margin-top:8px}.line{height:7px;background:var(--panel-raised);border:1px solid var(--edge-control);margin:16px 0;border-radius:6px}.line span{display:block;width:60%;height:5px;background:var(--accent);border-radius:5px}.switch{display:block;width:44px;height:24px;background:var(--accent-strong);border:1px solid var(--edge-control);border-radius:15px;padding:3px}.switch:after{content:'';display:block;width:16px;height:16px;background:var(--accent-contrast);border-radius:50%;margin-left:18px}[data-style=hud] .card,[data-style=hud] .ready,[data-style=hud] .primary{border-radius:2px;clip-path:polygon(0 0,calc(100% - 10px) 0,100% 10px,100% 100%,10px 100%,0 calc(100% - 10px))}[data-style=hud] h1,[data-style=hud] h2{font-family:Bahnschrift,'Segoe UI',sans-serif;text-transform:uppercase;letter-spacing:.04em}@media(max-width:1100px){.workspace{grid-template-columns:240px minmax(0,1fr)}.frame{grid-template-columns:1fr}.sidebar{display:none}main{padding:20px}.cards{grid-template-columns:1fr}}@media(max-width:750px){.workspace{display:block;padding:16px}.choices{margin-bottom:24px}.swatches{grid-template-columns:repeat(3,1fr)}.review{padding:20px}.preview{min-height:0}}
</style>
<header class="review"><div><h1 data-ui="preview.title"></h1><p data-ui="preview.sub"></p></div><select id="language" aria-label="Language"><option value="en">English</option><option value="tr">Türkçe</option></select></header>
<div class="workspace"><aside class="choices"><h2 data-ui="preview.balanced"></h2><div class="swatches" id="balanced-swatches"></div><details><summary data-ui="preview.originals"></summary><div class="swatches" id="swatches"></div></details><div class="styles"><button data-style="soft" data-label="look.style.soft"></button><button data-style="hud" data-label="look.style.hud"></button></div><section class="choice"><h2 data-ui="preview.choice"></h2><output id="name"></output><code id="selection"></code><button id="copy" data-ui="preview.copy"></button><p id="status" role="status" data-ui="preview.reply"></p></section></aside>
<section class="preview" id="preview"><header class="appbar"><span class="logo">${logoSvg}</span><strong class="brand">Vizor</strong><div class="search">⌕ <span data-ui="preview.search"></span> <small>Ctrl K</small></div></header><div class="frame"><nav class="sidebar"><div class="current" data-ui="preview.dashboard"></div><div data-ui="preview.games"></div><small data-ui="nav.group.performance"></small><div data-ui="preview.boost"></div><div data-ui="preview.network"></div><small data-ui="nav.group.display"></small><div data-ui="preview.screen"></div><div data-ui="preview.crosshair"></div><small data-ui="nav.group.sound"></small><div data-ui="preview.audio"></div><small data-ui="nav.group.health"></small><div data-ui="preview.doctor"></div></nav><main><h1 data-ui="preview.dashboard"></h1><p data-ui="preview.dashboardSub"></p><div class="ready"><strong data-ui="preview.ready"></strong><p data-ui="preview.readySub"></p></div><div class="cards"><article class="card"><span class="badge" data-ui="preview.ready"></span><h2 data-ui="preview.games"></h2><div class="number">12</div><p data-ui="preview.gamesSub"></p></article><article class="card"><h2 data-ui="preview.boost"></h2><p data-ui="preview.boostSub"></p><button class="primary" data-ui="preview.review"></button></article><article class="card"><h2 data-ui="preview.screen"></h2><p data-ui="preview.screenSub"></p><div class="line"><span></span></div><span class="switch" aria-hidden="true"></span></article><article class="card"><h2 data-ui="preview.audio"></h2><p data-ui="preview.audioSub"></p><div class="line"><span></span></div><button class="primary" data-ui="preview.test"></button></article></div></main></div></section></div>
<script>
const themes=${JSON.stringify(palettes)};
const catalogs=${JSON.stringify(catalogs)};
let language='en',selected='warm-stone',style='soft';
const preview=document.getElementById('preview');
function text(key){return catalogs[language].ui[key]??catalogs[language].settings[key]??key}
function render(){
 document.documentElement.lang=language;
 document.querySelectorAll('[data-ui]').forEach(el=>el.textContent=text(el.dataset.ui));
 document.querySelectorAll('[data-label]').forEach(el=>el.textContent=text(el.dataset.label));
 for(const [id,concept]of [['balanced-swatches',true],['swatches',false]])document.getElementById(id).replaceChildren(...themes.filter(theme=>Boolean(theme.concept)===concept).map(theme=>{
  const button=document.createElement('button');button.className='swatch';button.setAttribute('aria-pressed',theme.id===selected);button.style.background=theme.swatch.panel;button.style.color=theme.swatch.title;
  const dots=document.createElement('span');dots.className='dots';
  for(const color of [theme.swatch.bg,theme.swatch.panel,theme.swatch.accent]){const dot=document.createElement('i');dot.style.background=color;dots.append(dot)}
  const label=document.createElement('strong');label.textContent=text(theme.concept?'preview.theme.'+theme.id:'look.theme.'+theme.id);button.append(dots,label);button.onclick=()=>{selected=theme.id;render()};return button
 }));
 const theme=themes.find(theme=>theme.id===selected);
 preview.removeAttribute('style');for(const [key,value]of Object.entries(theme.vars))preview.style.setProperty(key,value);
 if(theme.id==='light'){for(const[key,value]of Object.entries({'--bg':'#eef1f7','--panel-solid':'#fff','--text':'#1e2333','--text-muted':'#505970','--accent':'#5141ba','--accent-strong':'#5847e6','--accent-soft':'#e4dffb'}))preview.style.setProperty(key,value)}
 preview.dataset.style=style;
 document.querySelectorAll('.styles button').forEach(button=>button.setAttribute('aria-pressed',button.dataset.style===style));
 document.getElementById('name').textContent=text(theme.concept?'preview.theme.'+selected:'look.theme.'+selected);
 document.getElementById('selection').textContent=selected+' · '+theme.swatch.accent+' · '+text('look.style.'+style);
}
document.getElementById('language').onchange=event=>{language=event.target.value;render()};
document.querySelectorAll('.styles button').forEach(button=>button.onclick=()=>{style=button.dataset.style;render()});
document.getElementById('copy').onclick=async()=>{try{await navigator.clipboard.writeText(document.getElementById('selection').textContent);document.getElementById('status').textContent=text('preview.copied')}catch{document.getElementById('status').textContent=text('preview.copyError')}};
render();
</script></html>`
const out = path.join(root, 'docs/theme-picker.html')
fs.writeFileSync(out, html)
console.log(out)
