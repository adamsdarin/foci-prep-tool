/* FOCI Prep Tool - regression suite.
   Loads the tested single-file release in jsdom with a real IndexedDB
   implementation (fake-indexeddb) and Node's Web Crypto, both injected BEFORE
   the page parses, then drives the page through its own UI and functions.
   Runs offline: every network API is replaced by a recorder, and the suite
   fails if the page touches any of them.

   Usage:  node 01_TOOL/foci_regression.js [path/to/FOCI_Prep_Tool_vX.Y.Z.HTM]
   Default tested file: the release named from RELEASE_VERSION in build_release.py's
   source (src/foci_app.html). Prints the file path and SHA-256 first, PASS/FAIL per
   test, a final "PASS n   FAIL n" line, and exits 1 on any failure.

   Sections are labeled (T1, T12, ...). Later slices append sections before the
   "SUMMARY" block at the bottom. */
'use strict';
const fs=require('fs'); const path=require('path'); const crypto=require('crypto');
const {JSDOM,VirtualConsole}=require('jsdom');
const fdbMod=require('fake-indexeddb'); // dev dependency; the suite cannot test the real path without it

const HERE=__dirname;
const BUILD_PY=path.join(HERE,'build_release.py');
const APP_SRC=path.join(HERE,'src','foci_app.html');

function releaseVersion(){
  const m=fs.readFileSync(APP_SRC,'utf8').match(/const RELEASE_VERSION='(\d+\.\d+\.\d+)';/);
  if(!m) throw new Error('RELEASE_VERSION not found in src/foci_app.html');
  return m[1];
}
function pinnedCsp(){
  const py=fs.readFileSync(BUILD_PY,'utf8');
  const m=py.match(/PINNED_CSP\s*=\s*\(([\s\S]*?)\)\s*\n/);
  if(!m) throw new Error('PINNED_CSP not found in build_release.py');
  const parts=[...m[1].matchAll(/"((?:[^"\\]|\\.)*)"/g)].map(x=>x[1]);
  if(!parts.length) throw new Error('PINNED_CSP is empty');
  return parts.join('');
}
const FILE=process.argv[2]?path.resolve(process.argv[2]):path.join(HERE,'FOCI_Prep_Tool_v'+releaseVersion()+'.HTM');
const HTML=fs.readFileSync(FILE,'utf8');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
console.log('TESTED_FILE '+FILE);
console.log('TESTED_SHA256 '+sha(fs.readFileSync(FILE)));

/* ── network tripwire: every network API records a call instead of working ── */
const NET_CALLS=[];
function installTripwire(win){
  const rec=name=>function(){ NET_CALLS.push(name); throw new Error('network call blocked by test harness: '+name); };
  win.fetch=rec('fetch');
  win.XMLHttpRequest=function(){ NET_CALLS.push('XMLHttpRequest'); throw new Error('network call blocked by test harness: XMLHttpRequest'); };
  win.WebSocket=function(){ NET_CALLS.push('WebSocket'); throw new Error('network call blocked by test harness: WebSocket'); };
  win.EventSource=function(){ NET_CALLS.push('EventSource'); throw new Error('network call blocked by test harness: EventSource'); };
  try{ Object.defineProperty(win.navigator,'sendBeacon',{value:rec('sendBeacon'),configurable:true}); }catch(e){}
}

/* jsdom ships no IndexedDB and only stubs of Web Crypto. Both are placed before
   the page scripts run: the store picks its backend at load. `idb` is the
   IDBFactory shared by the windows of one scenario (null = no IndexedDB, to
   exercise the localStorage fallback); `ls` seeds localStorage for a reload. */
function makeDom(idb,ls){
  return new JSDOM(HTML,{runScripts:'dangerously',pretendToBeVisual:true,url:'http://localhost/',virtualConsole:new VirtualConsole(),
    beforeParse(win){
      try{ Object.defineProperty(win,'crypto',{value:crypto.webcrypto,configurable:true}); }catch(e){}
      win.TextEncoder=TextEncoder; win.TextDecoder=TextDecoder;
      installTripwire(win);
      if(idb){ win.indexedDB=idb; win.IDBKeyRange=fdbMod.IDBKeyRange; }
      else { try{ delete win.indexedDB; }catch(e){} try{ Object.defineProperty(win,'indexedDB',{value:undefined,configurable:true}); }catch(e){} }
      if(ls) Object.keys(ls).forEach(k=>win.localStorage.setItem(k,ls[k]));
    }});
}
const newIdb=()=>new fdbMod.IDBFactory();

let pass=0,fail=0; const failures=[];
const ok=(n,r)=>{ if(r===true){pass++;console.log('  PASS  '+n);} else {fail++;failures.push(n);console.log('  FAIL  '+n+'  -> '+JSON.stringify(r));} };
const t=(n,f)=>{ try{ ok(n,f()); }catch(e){ fail++; failures.push(n); console.log('  THROW '+n+'  -> '+(e&&e.stack||e)); } };
const ta=async(n,f,limit)=>{ let timer; try{ const r=await Promise.race([f(),new Promise((_,rej)=>{timer=setTimeout(()=>rej(new Error('exceeded '+((limit||30000)/1000)+'s')),limit||30000);})]); ok(n,r); }
  catch(e){ fail++; failures.push(n); console.log('  THROW '+n+'  -> '+(e&&e.stack||e)); } finally{ clearTimeout(timer); } };
const H=n=>console.log('\n### '+n);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const waitFor=async(fn,label,ms=8000)=>{ const end=Date.now()+ms; while(Date.now()<end){ const v=fn(); if(v) return v; await sleep(20); } throw new Error('timed out waiting for '+label); };

/* A page session: one jsdom window plus helpers bound to it. */
async function openPage(idb,ls){
  const dom=makeDom(idb,ls); const w=dom.window; const D=w.document;
  const S={dom,w,D,
    E:s=>w.eval(s),
    J:s=>JSON.parse(w.eval('JSON.stringify('+s+')')),
    byId:id=>{ const e=D.getElementById(id); if(!e) throw new Error('no #'+id); return e; },
    fire:(el,type)=>el.dispatchEvent(new w.Event(type,{bubbles:true})),
    typeIn(id,v){ const el=S.byId(id); el.value=v; S.fire(el,'input'); S.fire(el,'change'); },
    cards:()=>Array.from(D.querySelectorAll('#dashCards .dcard')),
    cardNames:()=>Array.from(D.querySelectorAll('#dashCards .dcard h3')).map(h=>h.textContent),
    close(){ w.close(); }
  };
  await w.eval('window.FOCI_READY');
  /* Dialogs are replaceable so the test answers them; the log shows they were asked. */
  w.eval("window.__CONFIRM=true;window.__CONFIRM_LOG=[];window.uiConfirm=async function(m){window.__CONFIRM_LOG.push(String(m));return window.__CONFIRM;};");
  w.eval("window.__PROMPT=null;window.uiPrompt=async function(m,o){return window.__PROMPT;};");
  return S;
}
/* Create an entity through the UI: click + New entity, type a legal name, flush the save. */
async function createEntityViaUi(S,name){
  S.byId('btnNew').click();
  await waitFor(()=>S.E('CUR')&&S.D.getElementById('f-entity-legalName'),'the new entity view');
  S.typeIn('f-entity-legalName',name);
  await S.E('flushSave()');
  return S.E('CUR.id');
}

(async()=>{
try{

/* ═══════════════ T1. The shipped file ═══════════════ */
H('T1. The shipped file');
const blocks=[...HTML.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
const appJs=blocks.map(m=>m[1]).join('\n');
const PIN=pinnedCsp();
const nameVer=(path.basename(FILE).match(/_v(\d+\.\d+\.\d+)\.HTM$/i)||[])[1];

t('exactly one script block, no external script', ()=>blocks.length===1&&!/<script[^>]*\ssrc\s*=/i.test(HTML)||('blocks='+blocks.length));
t('exactly one CSP meta tag', ()=>{ const n=(HTML.match(/<meta\b[^>]*http-equiv\s*=\s*["']?Content-Security-Policy/gi)||[]).length; return n===1||n; });
t('CSP meta equals PINNED_CSP from build_release.py', ()=>{ const m=[...HTML.matchAll(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)"\s*>/g)];
  if(m.length!==1) return 'found '+m.length+' well-formed CSP meta tags'; return m[0][1]===PIN||{found:m[0][1],pinned:PIN}; });
t('PINNED_CSP itself forbids network and eval', ()=>["default-src 'none'","connect-src 'none'","form-action 'none'","base-uri 'none'","object-src 'none'","frame-src 'none'","worker-src 'none'"].every(x=>PIN.includes(x))&&!/unsafe-eval|https?:|\*/.test(PIN)||PIN);
t('no eval()', ()=>{ const h=appJs.match(/(^|[^\w$.])eval\s*\(/); return !h||h[0]; });
t('no new Function', ()=>{ const h=appJs.match(/new\s+Function\b|(^|[^\w$.])Function\s*\(/); return !h||h[0]; });
t('no string timers', ()=>{ const h=appJs.match(/\bset(Timeout|Interval)\s*\(\s*['"`]/); return !h||h[0]; });
t('no dynamic import()', ()=>{ const h=appJs.match(/(^|[^\w$.])import\s*\(/); return !h||h[0]; });
t('no static import or export statements', ()=>{ const h=appJs.match(/^\s*(import|export)\s+[\w{*'"]/m); return !h||h[0]; });
t('no network API in application code', ()=>{ const h=appJs.match(/\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource|importScripts|serviceWorker|new\s+Worker\b|new\s+SharedWorker\b/); return !h||h[0]; });
t('no external URL anywhere in the file', ()=>{ const u=[...new Set(HTML.match(/(https?:)?\/\/[A-Za-z0-9][^\s'"<>)]*\.[A-Za-z]{2,}[^\s'"<>)]*/g)||[])].filter(x=>/^(https?:)?\/\//.test(x)); return !u.length||u; });
t('no external reference attributes (src, href, action) other than fragments or data:', ()=>{ const bad=[...HTML.matchAll(/\b(src|href|action|poster)\s*=\s*["']([^"']*)["']/gi)].map(m=>m[2]).filter(v=>v&&!v.startsWith('#')&&!v.startsWith('data:')); return !bad.length||bad; });
t('no unreplaced build markers', ()=>!/@@[A-Z0-9_]+@@/.test(HTML)||HTML.match(/@@[A-Z0-9_]+@@/)[0]);

const P1=await openPage(newIdb());
t('RELEASE_VERSION agrees with the file name, <title> and header label', ()=>{ const v=P1.E('RELEASE_VERSION');
  return (nameVer===v&&P1.D.title==='FOCI Prep Tool v'+v&&P1.byId('relLabel').textContent==='v'+v)||{v,nameVer,title:P1.D.title,label:P1.byId('relLabel').textContent}; });
t('default tested file name comes from the source RELEASE_VERSION (or a path was given)', ()=>process.argv[2]?true:nameVer===releaseVersion()||nameVer);
t('disclaimer is displayed on load', ()=>P1.byId('disclaimer').textContent.trim().length>20&&/not affiliated/i.test(P1.byId('disclaimer').textContent)||P1.byId('disclaimer').textContent);
t('storage is the real IndexedDB path, not the fallback', ()=>P1.E('DB.ls')===false&&!!P1.E('DB.db'));
t('the page made no network call while loading', ()=>NET_CALLS.length===0||NET_CALLS.slice());
P1.close();

/* ═══════════════ T12. Storage round trip (backup and restore: see TODO) ═══════════════ */
H('T12. Storage: IndexedDB round trip and reload');
const IDB=newIdb();   // one fake IndexedDB shared by every window below = "the same browser profile"
const A=await openPage(IDB);
await ta('dashboard starts empty on a fresh profile', async()=>A.cards().length===0&&/No entities yet/.test(A.byId('dashCards').textContent));
let idAlpha, idBeta;
await ta('create an entity through the UI (button, typing, save)', async()=>{
  idAlpha=await createEntityViaUi(A,'Alpha Test Systems LLC');
  return !!idAlpha&&A.E('CUR.entity.legalName')==='Alpha Test Systems LLC'&&A.byId('entTitle').textContent==='Alpha Test Systems LLC'||A.E('CUR&&CUR.entity.legalName'); });
await ta('a second entity can be created and the dashboard lists both', async()=>{
  A.E('showDashboard()'); await waitFor(()=>!A.byId('dashView').classList.contains('hidden'),'dashboard');
  idBeta=await createEntityViaUi(A,'Beta Fictional Corp');
  await A.E('showDashboard()');
  const names=A.cardNames().sort(); return JSON.stringify(names)===JSON.stringify(['Alpha Test Systems LLC','Beta Fictional Corp'])||names; });
await ta('search narrows the list through the UI', async()=>{
  A.typeIn('dashSearch','alpha'); await waitFor(()=>A.cards().length===1,'filtered list');
  const one=A.cardNames()[0]; A.typeIn('dashSearch',''); await waitFor(()=>A.cards().length===2,'full list'); return one==='Alpha Test Systems LLC'||one; });
A.close();

const B=await openPage(IDB);
await ta('after reload on the same IndexedDB both entities are listed', async()=>{
  const names=B.cardNames().sort(); return JSON.stringify(names)===JSON.stringify(['Alpha Test Systems LLC','Beta Fictional Corp'])||names; });
await ta('a reloaded entity opens from its dashboard card with its data', async()=>{
  const card=B.cards().find(c=>c.dataset.id===idAlpha); if(!card) return 'card missing';
  card.querySelector('[data-act="open"]').click();
  await waitFor(()=>B.E('CUR')&&B.E('CUR.id')===idAlpha,'the record to open');
  return B.byId('f-entity-legalName').value==='Alpha Test Systems LLC'||B.byId('f-entity-legalName').value; });
await ta('an edit made after reopening persists across another reload', async()=>{
  B.typeIn('f-entity-legalName','Alpha Test Systems Incorporated'); await B.E('flushSave()'); return true; });
B.close();

const C=await openPage(IDB);
await ta('the edit survived the reload', async()=>C.cardNames().includes('Alpha Test Systems Incorporated')&&!C.cardNames().includes('Alpha Test Systems LLC')||C.cardNames());
await ta('Delete asks for confirmation; declining keeps the entity', async()=>{
  C.E('window.__CONFIRM=false');
  C.cards().find(c=>c.dataset.id===idAlpha).querySelector('[data-act="del"]').click();
  await waitFor(()=>C.E('window.__CONFIRM_LOG.length')===1,'the confirmation');
  await sleep(50); return C.cards().length===2&&!!(await C.E('storeGet('+JSON.stringify(idAlpha)+')')); });
await ta('Delete with confirmation removes the entity from the list and the store', async()=>{
  C.E('window.__CONFIRM=true');
  C.cards().find(c=>c.dataset.id===idAlpha).querySelector('[data-act="del"]').click();
  await waitFor(()=>C.cards().length===1,'the card to disappear');
  return (await C.E('storeGet('+JSON.stringify(idAlpha)+')'))===null||'still in store'; });
C.close();

const Dp=await openPage(IDB);
await ta('the deleted entity stays gone after reload; the other remains', async()=>{
  const names=Dp.cardNames(); return JSON.stringify(names)===JSON.stringify(['Beta Fictional Corp'])&&Dp.E('storeAll()').then(a=>a.length===1)||names; });
await ta('deleting the last entity returns the dashboard to its empty state', async()=>{
  Dp.cards()[0].querySelector('[data-act="del"]').click();
  await waitFor(()=>Dp.cards().length===0,'the empty dashboard'); return /No entities yet/.test(Dp.byId('dashCards').textContent); });
Dp.close();

H('T12. Storage: localStorage fallback when IndexedDB is unavailable');
const F1=await openPage(null);
await ta('without indexedDB the page uses the localStorage fallback', async()=>F1.E('DB.ls')===true&&F1.E('DB.db')===null||F1.E('[DB.ls,DB.db]'));
let idGamma, savedLs;
await ta('fallback: create an entity through the UI and it is written to localStorage', async()=>{
  idGamma=await createEntityViaUi(F1,'Gamma Sample Partners');
  const raw=F1.w.localStorage.getItem(F1.E('LS_RECORDS')); const o=raw&&JSON.parse(raw);
  savedLs={}; for(let i=0;i<F1.w.localStorage.length;i++){ const k=F1.w.localStorage.key(i); savedLs[k]=F1.w.localStorage.getItem(k); }
  return !!(o&&o[idGamma]&&o[idGamma].entity.legalName==='Gamma Sample Partners')||raw; });
F1.close();
const F2=await openPage(null,savedLs);
await ta('fallback: after reload the entity is listed and opens', async()=>{
  if(F2.E('DB.ls')!==true) return 'not on the fallback';
  if(JSON.stringify(F2.cardNames())!==JSON.stringify(['Gamma Sample Partners'])) return F2.cardNames();
  F2.cards()[0].querySelector('[data-act="open"]').click();
  await waitFor(()=>F2.E('CUR')&&F2.E('CUR.id')===idGamma,'the record to open');
  return F2.byId('f-entity-legalName').value==='Gamma Sample Partners'||F2.byId('f-entity-legalName').value; });
await ta('fallback: delete removes the entity across reload', async()=>{
  await F2.E('showDashboard()'); F2.cards()[0].querySelector('[data-act="del"]').click();
  await waitFor(()=>F2.cards().length===0,'the card to disappear');
  const after={}; for(let i=0;i<F2.w.localStorage.length;i++){ const k=F2.w.localStorage.key(i); after[k]=F2.w.localStorage.getItem(k); }
  F2.close();
  const F3=await openPage(null,after);
  const empty=F3.cards().length===0&&/No entities yet/.test(F3.byId('dashCards').textContent); F3.close(); return empty||'entity reappeared'; });

/* TODO(S11): backup and restore cases belong here: backup hash and count refusal; tampered file refused;
   prototype keys stripped; newer replaces older; over-size file refused (DESIGN.md section 14, T12). */

H('Offline: no network call was attempted by any page in this run');
t('network tripwire recorded nothing', ()=>NET_CALLS.length===0||NET_CALLS.slice());

}catch(e){ fail++; failures.push('suite error'); console.log('  THROW suite  -> '+(e&&e.stack||e)); }

/* ═══════════════ SUMMARY ═══════════════ */
console.log('\nPASS '+pass+'   FAIL '+fail);
if(fail){ console.log('FAILED: '+failures.join(' | ')); process.exit(1); }
process.exit(0);
})();
