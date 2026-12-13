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

/* ── network tripwire: every network API records a call instead of working ──
   Recorded before the page parses: fetch, XMLHttpRequest, WebSocket, EventSource, sendBeacon, window.open,
   navigator.serviceWorker.register, form submission (submit event, submit(), requestSubmit()), a click on a link with an
   http(s) or protocol-relative href, and an element given an http(s) or protocol-relative src, href or action (property or
   setAttribute). `sink` is the list calls are recorded in (default: the suite-wide NET_CALLS). */
const NET_CALLS=[];
const isExternalUrl=v=>/^\s*(https?:)?\/\//i.test(String(v==null?'':v));
function installTripwire(win,sink){
  sink=sink||NET_CALLS;
  const rec=name=>function(){ sink.push(name); throw new Error('network call blocked by test harness: '+name); };
  win.fetch=rec('fetch');
  win.XMLHttpRequest=function(){ sink.push('XMLHttpRequest'); throw new Error('network call blocked by test harness: XMLHttpRequest'); };
  win.WebSocket=function(){ sink.push('WebSocket'); throw new Error('network call blocked by test harness: WebSocket'); };
  win.EventSource=function(){ sink.push('EventSource'); throw new Error('network call blocked by test harness: EventSource'); };
  win.open=rec('window.open');
  try{ Object.defineProperty(win.navigator,'sendBeacon',{value:rec('sendBeacon'),configurable:true}); }catch(e){}
  try{ Object.defineProperty(win.navigator,'serviceWorker',{value:{register:rec('serviceWorker.register')},configurable:true}); }catch(e){}
  const note=name=>sink.push(name);
  [['HTMLImageElement','src'],['HTMLScriptElement','src'],['HTMLIFrameElement','src'],['HTMLEmbedElement','src'],['HTMLObjectElement','data'],['HTMLMediaElement','src'],['HTMLSourceElement','src'],['HTMLLinkElement','href'],['HTMLFormElement','action']].forEach(function(pr){
    try{ const proto=win[pr[0]].prototype, d=Object.getOwnPropertyDescriptor(proto,pr[1]); if(!d||!d.set) return;
      Object.defineProperty(proto,pr[1],{configurable:true,enumerable:d.enumerable,get:d.get,set:function(v){ if(isExternalUrl(v)) note('element '+pr[0]+'.'+pr[1]+' = '+String(v).slice(0,60)); return d.set.call(this,v); }}); }catch(e){}
  });
  try{ const sa=win.Element.prototype.setAttribute;
    win.Element.prototype.setAttribute=function(n,v){ if(/^(src|href|action|data|poster|srcset)$/i.test(n)&&this.tagName&&this.tagName.toLowerCase()!=='a'&&isExternalUrl(v)) note('setAttribute '+this.tagName.toLowerCase()+' '+n+' = '+String(v).slice(0,60)); return sa.apply(this,arguments); }; }catch(e){}
  try{ win.HTMLFormElement.prototype.submit=rec('form.submit'); win.HTMLFormElement.prototype.requestSubmit=rec('form.requestSubmit'); }catch(e){}
  try{ win.addEventListener('submit',function(e){ note('form submit event'); e.preventDefault(); },true); }catch(e){}
  try{ win.addEventListener('click',function(e){ const a=e.target&&e.target.closest&&e.target.closest('a[href]'); if(a&&isExternalUrl(a.getAttribute('href'))) note('click on a link to '+a.getAttribute('href').slice(0,60)); },true); }catch(e){}
}

/* jsdom ships no IndexedDB and only stubs of Web Crypto. Both are placed before
   the page scripts run: the store picks its backend at load. `idb` is the
   IDBFactory shared by the windows of one scenario (null = no IndexedDB, to
   exercise the localStorage fallback); `ls` seeds localStorage for a reload. */
function makeDom(idb,ls,hooks){
  const vc=new VirtualConsole();
  if(hooks&&hooks.errs){ vc.on('jsdomError',e=>hooks.errs.push('jsdomError: '+(e&&e.message||e))); vc.on('error',(...a)=>hooks.errs.push('console.error: '+a.map(String).join(' '))); }
  return new JSDOM(HTML,{runScripts:'dangerously',pretendToBeVisual:true,url:'http://localhost/',virtualConsole:vc,
    beforeParse(win){
      if(hooks&&hooks.errs) win.addEventListener('error',e=>hooks.errs.push('uncaught: '+(e&&e.message||e)));
      try{ Object.defineProperty(win,'crypto',{value:crypto.webcrypto,configurable:true}); }catch(e){}
      win.TextEncoder=TextEncoder; win.TextDecoder=TextDecoder;
      installTripwire(win,hooks&&hooks.sink);
      if(idb){ win.indexedDB=idb; win.IDBKeyRange=fdbMod.IDBKeyRange; }
      else { try{ delete win.indexedDB; }catch(e){} try{ Object.defineProperty(win,'indexedDB',{value:undefined,configurable:true}); }catch(e){} }
      if(ls) Object.keys(ls).forEach(k=>win.localStorage.setItem(k,ls[k]));
    }});
}
const newIdb=()=>new fdbMod.IDBFactory();

let pass=0,fail=0; const failures=[];
/* Per-section counts for the SUMMARY: a case counts toward the section named by the nearest H() heading above it
   ("T14. ..." -> T14; a heading with no T number, such as "S11. ..." or "Compare", counts under "other"). */
let SECTION='other'; const SEC={};
const secOf=h=>{ const m=String(h).match(/^(T\d+|DOCS)\b/); return m?m[1]:'other'; };
const secCount=(k)=>{ const x=SEC[SECTION]||(SEC[SECTION]={pass:0,fail:0}); x[k]++; };
const ok=(n,r)=>{ if(r===true){pass++;secCount('pass');console.log('  PASS  '+n);} else {fail++;secCount('fail');failures.push(n);console.log('  FAIL  '+n+'  -> '+JSON.stringify(r));} };
const t=(n,f)=>{ try{ ok(n,f()); }catch(e){ fail++; secCount('fail'); failures.push(n); console.log('  THROW '+n+'  -> '+(e&&e.stack||e)); } };
const ta=async(n,f,limit)=>{ let timer; try{ const r=await Promise.race([f(),new Promise((_,rej)=>{timer=setTimeout(()=>rej(new Error('exceeded '+((limit||30000)/1000)+'s')),limit||30000);})]); ok(n,r); }
  catch(e){ fail++; secCount('fail'); failures.push(n); console.log('  THROW '+n+'  -> '+(e&&e.stack||e)); } finally{ clearTimeout(timer); } };
const H=n=>{ SECTION=secOf(n); console.log('\n### '+n); };
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const waitFor=async(fn,label,ms=8000)=>{ const end=Date.now()+ms; while(Date.now()<end){ const v=fn(); if(v) return v; await sleep(20); } throw new Error('timed out waiting for '+label); };

/* A page session: one jsdom window plus helpers bound to it. */
async function openPage(idb,ls,hooks){
  const dom=makeDom(idb,ls,hooks); const w=dom.window; const D=w.document;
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
  if(hooks&&hooks.realDialogs) return S;   /* the walk-through (T14) answers the page's own dialogs */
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
t('CSP meta equals PINNED_CSP with the SHA-256 (base64) of the single script block in the slot', ()=>{ const m=[...HTML.matchAll(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)"\s*>/g)];
  if(m.length!==1) return 'found '+m.length+' well-formed CSP meta tags'; if(blocks.length!==1) return 'blocks='+blocks.length;
  const h=crypto.createHash('sha256').update(Buffer.from(blocks[0][1],'utf8')).digest('base64'); const want=PIN.split('@@SCRIPT_HASH@@').join(h);
  return m[0][1]===want||{found:m[0][1],want}; });
t('PINNED_CSP is a template with exactly one hash slot, and it is the whole of script-src', ()=>{ const sm=PIN.match(/script-src ([^;]*)/); return (PIN.split('@@SCRIPT_HASH@@').length===2&&!!sm&&sm[1]==="'sha256-@@SCRIPT_HASH@@'")||PIN; });
t("the built CSP script-src is one SHA-256 hash and no 'unsafe-inline' or 'unsafe-eval' (an injected inline handler cannot run)", ()=>{ const m=HTML.match(/http-equiv="Content-Security-Policy"\s+content="([^"]*)"/); if(!m) return 'no CSP';
  const sm=m[1].match(/(?:^|;\s*)script-src ([^;]*)/); if(!sm) return 'no script-src'; return (/^'sha256-[A-Za-z0-9+\/]{43}='$/.test(sm[1])&&!/unsafe-inline|unsafe-eval/.test(sm[1])&&!/unsafe-eval/.test(m[1]))||sm[1]; });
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

/* ═══════════════ T2. Rule table ═══════════════ */
/* Two lists to extend per slice. COMPLETE_FAMILIES: families fully built, so every
   rules.md row of the family must be in the build. EXPECTED_EXTRA: individual IDs
   built from a family that is still partial (empty: ADP became complete in S10 with ADP-01 to ADP-05). Every built
   rule must be in rules.md with the same severity and must be accounted for by one
   of the two lists, so an unlisted rule appearing in the build fails. */
const COMPLETE_FAMILIES=['ENT','DATA','Q1','Q2','STR','Q3','Q4','Q8','KMP','Q5','Q6','Q7','Q9','ORG','LEV','SC','TIER','REP','ELIG','ADP'];
const EXPECTED_EXTRA=[];
const SEV_MAP={Error:'error',Warning:'warn',Note:'info'};
function parseRulesMd(){
  const md=fs.readFileSync(path.join(HERE,'..','docs','design','rules.md'),'utf8'); const rows=[];
  md.split(/\r?\n/).forEach(l=>{ const m=l.match(/^\|\s*([A-Z0-9]+-[A-Z0-9]+)\s*\|\s*(Error|Warning|Note)\s*\|/); if(m) rows.push({id:m[1],sev:SEV_MAP[m[2]]}); });
  return rows;
}
const famOf=id=>id.split('-')[0];

H('T2. Rule table');
const PR=await openPage(newIdb());
const RT=PR.J('RULES.map(function(r){return {id:r.id,sev:r.sev,area:r.area,title:r.title,why:r.why,ref:r.ref,hasCheck:typeof r.check==="function"};})');
t('the build has rules', ()=>RT.length>0||RT.length);
t('rule IDs are unique', ()=>{ const d=RT.map(r=>r.id).filter((x,i,a)=>a.indexOf(x)!==i); return !d.length||d; });
t('every rule has a severity, area, title, why, reference and a check function', ()=>{
  const bad=RT.filter(r=>!['error','warn','info'].includes(r.sev)||![r.area,r.title,r.why,r.ref].every(s=>typeof s==='string'&&s.trim().length>0)||!r.hasCheck).map(r=>r.id); return !bad.length||bad; });
t('no rule throws on blankRecord()', ()=>{
  const res=PR.J('RULES.map(function(ru){ try{ ru.check(blankRecord()); return null; }catch(e){ return ru.id+": "+e.message; } }).filter(Boolean)');
  const ex=PR.J('validate(blankRecord()).filter(function(f){ return /\\|exception$/.test(f.key); }).map(function(f){return f.rule+": "+f.msg;})');
  return (!res.length&&!ex.length)||{res,ex}; });
t('a blank record is validated without error (findings come back as a list)', ()=>PR.J('Array.isArray(validate(blankRecord()))')===true);
t('every built rule belongs to a complete family or is a listed extra ID', ()=>{ const stray=RT.filter(r=>!COMPLETE_FAMILIES.includes(famOf(r.id))&&!EXPECTED_EXTRA.includes(r.id)).map(r=>r.id); return !stray.length||stray; });
const MD=parseRulesMd();
t('docs/design/rules.md was parsed (rows found, IDs unique)', ()=>{ const d=MD.map(r=>r.id).filter((x,i,a)=>a.indexOf(x)!==i); return MD.length>20&&!d.length||{rows:MD.length,dup:d}; });
t('every built rule exists in rules.md with the same severity', ()=>{
  const bad=RT.filter(r=>{ const m=MD.find(x=>x.id===r.id); return !m||m.sev!==r.sev; }).map(r=>({id:r.id,built:r.sev,md:(MD.find(x=>x.id===r.id)||{}).sev})); return !bad.length||bad; });
t('every rules.md row of a complete family is in the build', ()=>{
  const miss=MD.filter(r=>COMPLETE_FAMILIES.includes(famOf(r.id))&&!RT.some(b=>b.id===r.id)).map(r=>r.id); return !miss.length||miss; });
t('every listed extra ID is in rules.md and in the build', ()=>{
  const miss=EXPECTED_EXTRA.filter(id=>!MD.some(r=>r.id===id)||!RT.some(b=>b.id===id)); return !miss.length||miss; });
t('the generated rule catalog matches the build (make_rule_catalog.py --check exits 0)', ()=>{
  const cp=require('child_process'); const script=path.join(HERE,'make_rule_catalog.py'); let r=null;
  for(const py of ['python','python3','py']){ r=cp.spawnSync(py,[script,'--check'],{encoding:'utf8',cwd:path.join(HERE,'..')}); if(!r.error) break; }
  return (r&&!r.error&&r.status===0)||{status:r&&r.status,err:r&&r.error&&String(r.error),out:r&&(r.stdout+r.stderr).slice(-600)}; });

/* ═══════════════ T3. Every rule: one firing case and one clean case ═══════════════ */
/* Fictitious entity. The clean fixture passes every Error rule (DESIGN.md section 14) and
   is a complete, valid baseline: the parent holds more than 50% of the vote, exactly one U.S. SMO, a U.S. FSO and ITPSO,
   every area of DESIGN.md 2.5 is confirmed (L1, L2, L3, L5, L7, L8, L9, OTHER; L6 has none), revenue for the last completed fiscal year is entered
   and consistent, and all ten SF 328 items are determined (so neither LEV-01 nor LEV-02 fires). Notes (Q1-D1, Q1-D3, Q4-D4) may appear on it, no warning does. Each positive case below changes one thing from it; a rule
   that the fixture already fires is exercised through bare(), which empties the owner,
   parent and affiliate lists first. A negative case asserts only that its own rule does not fire. */
const CLEAN={id:'fixture-clean',
  entity:{legalName:'Harbor Test Systems LLC',cage:'1ABC2',orgType:'Corporation',clearance:'cleared',highestCleared:true,lastSf328Date:'2025-06-30'},
  baseline:{asOf:'2026-01-15',
    owners:[{id:'o1',name:'Alpine Fictional Holdings',country:'Ruritania',pctEquity:'40',pctVoting:'20%'},
            {id:'o2',name:'Birch Sample Fund',country:'Freedonia',pctEquity:'30',pctVoting:'10'}],
    rights:[{id:'rt1',holder:'Alpine Fictional Holdings',country:'Ruritania',kind:'Information right',basis:'Governance documents'}],
    people:[{id:'p1',name:'Pat Example',citizenship:'US',residesUS:'Yes',roles:{officer:true,smo:true}},
            {id:'p2',name:'Quinn Sample',citizenship:'US',residesUS:'Yes',roles:{fso:true,itpso:true}}],
    parents:[{id:'pa1',name:'Northwind Fictional Parent',country:'Ruritania',pctOfEntity:'60'}],
    affiliates:[{id:'af1',name:'Cedar Test Ltd',country:'Freedonia',pctOwned:'8',relation:'Subsidiary',cleared:false}],
    segments:[{id:'sg1',name:'Test Division',cleared:false}],
    debts:[{id:'d1',creditor:'Delta Sample Bank',country:'Freedonia'}],
    revenue:{fiscalYear:'2025',totalForeignPct:'8',sources:[{id:'rs1',name:'Eastern Sample Buyer',country:'Ruritania',pct:'3'}]},
    arrangements:[{id:'ar1',party:'Echo Fictional Partners',country:'Freedonia',pctIncome:'2'}],
    otherFactors:[{id:'of1',party:'Foxtrot Sample Co',country:'Ruritania'}],
    complete:{L1:true,L2:true,L3:true,L5:true,L7:true,L8:true,L9:true,OTHER:true}},
  scenarios:[{id:'sc1',name:'Earlier change',adoption:{date:'2026-03-01'}}]};
const fx=m=>{ const c=JSON.parse(JSON.stringify(CLEAN)); if(m) m(c); return c; };
const findings=rec=>PR.J('validate(normalizeRecord('+JSON.stringify(rec)+'))');
const fired=rec=>[...new Set(findings(rec).map(f=>f.rule))];
const errsOf=rec=>[...new Set(findings(rec).filter(f=>f.sev==='error').map(f=>f.rule))];

H('T3. ENT and DATA rules');
t('the clean fixture has zero Error findings (notes and warnings may appear)', ()=>{ const f=findings(fx()).filter(x=>x.sev==='error'); return !f.length||f.map(x=>x.rule+': '+x.msg); });
t('the clean fixture has no warnings either (it is a realistic structure)', ()=>{ const f=findings(fx()).filter(x=>x.sev==='warn'); return !f.length||f.map(x=>x.rule+': '+x.msg); });
/* A positive case must fire its rule, and for Error rules no other Error rule: one change, one finding. */
const POS=new Set(), NEG=new Set();
/* LEV2: a case whose one change leaves an SF 328 item Undetermined (a blank or unreadable figure the item needs) also fires LEV-02,
   which is the rule working as designed, so the case names it as an expected companion. Any other Error rule still fails the case. */
const LEV2=['LEV-02'];
function pos(id,label,mutate,minCount,allow){
  POS.add(id);
  t(id+' fires: '+label, ()=>{ const f=findings(fx(mutate)); const mine=f.filter(x=>x.rule===id);
    if(!mine.length) return 'did not fire; fired: '+JSON.stringify([...new Set(f.map(x=>x.rule))]);
    if(minCount&&mine.length<minCount) return 'expected at least '+minCount+' findings, got '+mine.length;
    const sev=PR.J('RULES.find(function(r){return r.id===' +JSON.stringify(id)+ '}).sev');
    if(!mine.every(x=>x.sev===sev)) return 'finding severity differs from the rule';
    const other=[...new Set(f.filter(x=>x.sev==='error'&&x.rule!==id&&!(allow||[]).includes(x.rule)).map(x=>x.rule))]; return !other.length||'other Error rules fired: '+other.join(','); }); }
function neg(id,label,mutate){ NEG.add(id); t(id+' does not fire: '+label, ()=>{ const f=fired(fx(mutate)); return !f.includes(id)||'fired'; }); }

/* ENT */
pos('ENT-01','legal name blank',c=>{ c.entity.legalName=''; });
pos('ENT-01','legal name only spaces',c=>{ c.entity.legalName='   '; });
neg('ENT-01','a legal name is entered (clean fixture)');
pos('ENT-02','clearance status not chosen',c=>{ c.entity.clearance=''; });
neg('ENT-02','uncleared is a chosen status',c=>{ c.entity.clearance='uncleared'; });
neg('ENT-02','cleared is a chosen status (clean fixture)');
pos('ENT-03','organization type blank',c=>{ c.entity.orgType=''; });
neg('ENT-03','an organization type is chosen (clean fixture)');
t('ENT-03 is a warning, not an error: a blank type adds no Error finding', ()=>errsOf(fx(c=>{ c.entity.orgType=''; })).length===0||'error raised');
pos('ENT-04','highest cleared entity with a cleared subsidiary',c=>{ c.baseline.affiliates[0].cleared=true; });
pos('ENT-04','highest cleared entity with a cleared segment',c=>{ c.baseline.segments[0].cleared=true; });
neg('ENT-04','the subsidiary and segment are not cleared (clean fixture)');
neg('ENT-04','a cleared affiliate that is not a subsidiary (Sister company)',c=>{ c.baseline.affiliates[0].relation='Sister company'; c.baseline.affiliates[0].cleared=true; });
neg('ENT-04','a cleared joint-venture affiliate',c=>{ c.baseline.affiliates[0].relation='Joint venture'; c.baseline.affiliates[0].cleared=true; });
neg('ENT-04','a cleared subsidiary but not marked the highest cleared entity',c=>{ c.entity.highestCleared=false; c.baseline.affiliates[0].cleared=true; });
neg('ENT-04','an uncleared entity with a cleared subsidiary',c=>{ c.entity.clearance='uncleared'; c.baseline.affiliates[0].cleared=true; });
neg('ENT-04','a cleared parent only (parents are not beneath the entity)',c=>{ c.baseline.parents[0].cleared=true; });
t('ENT-04 is a note: its own finding is info severity and is not an error or warning', ()=>{ const f=findings(fx(c=>{ c.baseline.affiliates[0].cleared=true; })).filter(x=>x.rule==='ENT-04'); return (f.length===1&&f[0].sev==='info')||f.map(x=>x.sev); });

/* DATA-01 */
pos('DATA-01','an owner percentage that is not a number',c=>{ c.baseline.owners[0].pctEquity='lots'; });
pos('DATA-01','an owner percentage over 100',c=>{ c.baseline.owners[1].pctClassMax='100.5'; });
pos('DATA-01','a negative percentage',c=>{ c.baseline.owners[0].pctClassMax='-1'; });
pos('DATA-01','a parent percentage over 100',c=>{ c.baseline.parents[0].name='Alpine Fictional Holdings'; c.baseline.parents[0].pctOfEntity='150'; });
pos('DATA-01','an affiliate percentage not a number',c=>{ c.baseline.affiliates[0].pctOwned='n/a'; },undefined,LEV2);
pos('DATA-01','a revenue source percentage over 100 (the overall share is raised with it, so Q7-03 stays silent)',c=>{ c.baseline.revenue.sources[0].pct='101'; c.baseline.revenue.totalForeignPct='101'; });
pos('DATA-01','the overall foreign revenue share not a number',c=>{ c.baseline.revenue.totalForeignPct='some'; },undefined,LEV2);
pos('DATA-01','the overall foreign revenue share over 100',c=>{ c.baseline.revenue.totalForeignPct='120'; });
pos('DATA-01','an arrangement income percentage over 100',c=>{ c.baseline.arrangements[0].pctIncome='500'; });
pos('DATA-01','a convertible debt percentage below 0',c=>{ c.baseline.debts[0].conversionPct='-5'; });
neg('DATA-01','every percentage is a number from 0 to 100 (clean fixture)');
neg('DATA-01','the boundaries 0 and 100 themselves',c=>{ c.baseline.owners[0].pctEquity='0'; c.baseline.owners[0].pctVoting='0'; c.baseline.parents[0].pctOfEntity='100'; c.baseline.revenue.totalForeignPct='100'; c.baseline.revenue.sources[0].pct='100'; });
neg('DATA-01','a blank percentage is not an invalid one',c=>{ c.baseline.owners[0].pctEquity=''; });
neg('DATA-01','percent signs and commas are read ("25%", "1,0")',c=>{ c.baseline.owners[0].pctEquity='25%'; c.baseline.affiliates[0].pctOwned='1,0'; });

/* DATA-02 */
pos('DATA-02','the last SF 328 date is not a real date',c=>{ c.entity.lastSf328Date='2025-02-30'; });
pos('DATA-02','the baseline "as of" date is malformed',c=>{ c.baseline.asOf='15/01/2026'; });
pos('DATA-02','an adoption date in the future',c=>{ c.scenarios[0].adoption.date='2999-12-31'; });
pos('DATA-02','an adoption date that is not a real date',c=>{ c.scenarios[0].adoption.date='2026-13-01'; });
neg('DATA-02','real dates and a past adoption date (clean fixture)');
neg('DATA-02','the dates are blank',c=>{ c.entity.lastSf328Date=''; c.baseline.asOf=''; c.scenarios[0].adoption.date=''; });
t('DATA-02 does not fire when the adoption date is today (not after today)', ()=>{ const today=PR.E('todayIso()'); return !fired(fx(c=>{ c.scenarios[0].adoption.date=today; })).includes('DATA-02')||today; });
t('DATA-02 fires on the day after today', ()=>{ const d=new Date(PR.E('todayIso()')+'T00:00:00Z'); d.setUTCDate(d.getUTCDate()+1); const tom=d.toISOString().slice(0,10);
  return fired(fx(c=>{ c.scenarios[0].adoption.date=tom; })).includes('DATA-02')||tom; });

/* DATA-03 */
pos('DATA-03','foreign equity across owners totals over 100',c=>{ c.baseline.owners[1].pctEquity='70'; });
pos('DATA-03','foreign voting across owners totals over 100',c=>{ c.baseline.owners[1].pctVoting='70'; });
pos('DATA-03','owner voting plus a foreign parent exceeds 100',c=>{ c.baseline.parents[0].pctOfEntity='40'; c.baseline.owners[0].pctVoting='50'; c.baseline.owners[1].pctVoting='30'; });
neg('DATA-03','totals of 70% equity and 90% voting (clean fixture)');
neg('DATA-03','totals of exactly 100',c=>{ c.baseline.owners[1].pctEquity='60'; c.baseline.owners[1].pctVoting='20'; });
neg('DATA-03','a parent with the same name as an owner is one holder, not counted twice (60 + 10 + 60 would be 130)',c=>{ c.baseline.owners[0].pctVoting='60'; c.baseline.parents[0].name='  alpine FICTIONAL holdings '; c.baseline.parents[0].pctOfEntity='60'; });
neg('DATA-03','a U.S. parent is not a foreign holder',c=>{ c.baseline.parents[0].country='United States'; c.baseline.parents[0].pctOfEntity='90'; });
neg('DATA-03','a parent with no country is left to DATA-05, not counted here',c=>{ c.baseline.parents[0].country=''; c.baseline.parents[0].pctOfEntity='90'; });
t('DATA-03: a foreign-controlled U.S. parent does count', ()=>fired(fx(c=>{ c.baseline.parents[0].country='United States'; c.baseline.parents[0].foreignControlled=true; c.baseline.parents[0].controllerCountry='Ruritania'; c.baseline.parents[0].pctOfEntity='90'; })).includes('DATA-03')||'did not fire');

/* DATA-04 */
pos('DATA-04','an owner with a U.S. country and not foreign-controlled',c=>{ c.baseline.owners[0].country='United States'; });
pos('DATA-04','a debt creditor with a U.S. country',c=>{ c.baseline.debts[0].country='US'; });
pos('DATA-04','an arrangement party with a U.S. country',c=>{ c.baseline.arrangements[0].country='USA'; });
pos('DATA-04','a revenue source with a U.S. country',c=>{ c.baseline.revenue.sources[0].country='United States'; });
pos('DATA-04','a right holder with a U.S. country',c=>{ c.baseline.rights[0].country='United States'; });
pos('DATA-04','an other-factor party with a U.S. country',c=>{ c.baseline.otherFactors[0].country='United States'; });
pos('DATA-04','an owner marked foreign-controlled with no controller country',c=>{ c.baseline.owners[0].foreignControlled=true; c.baseline.owners[0].controllerCountry=''; });
pos('DATA-04','an affiliate marked foreign-controlled with no controller country',c=>{ c.baseline.affiliates[0].foreignControlled=true; });
pos('DATA-04','a parent marked foreign-controlled with no controller country',c=>{ c.baseline.parents[0].foreignControlled=true; });
neg('DATA-04','every row is foreign and none is marked foreign-controlled (clean fixture)');
neg('DATA-04','a U.S. owner that is foreign-controlled and names the controller country',c=>{ c.baseline.owners[0].country='United States'; c.baseline.owners[0].foreignControlled=true; c.baseline.owners[0].controllerCountry='Ruritania'; });
neg('DATA-04','a U.S. affiliate is allowed (the affiliates list is mixed)',c=>{ c.baseline.affiliates[0].country='United States'; });
neg('DATA-04','a U.S. parent is allowed (the parents list is mixed)',c=>{ c.baseline.parents[0].country='United States'; });
neg('DATA-04','a blank country is left to other rules',c=>{ c.baseline.owners[0].country=''; });
neg('DATA-04','a dual-national style "US/UK" country counts as U.S. only when foreign-controlled is not needed: foreign-controlled with controller named',c=>{ c.baseline.owners[0].country='US/UK'; c.baseline.owners[0].foreignControlled=true; c.baseline.owners[0].controllerCountry='Ruritania'; });

/* DATA-05 */
pos('DATA-05','a person with no citizenship',c=>{ c.baseline.people[0].citizenship=''; },undefined,LEV2);
pos('DATA-05','a parent with no country',c=>{ c.baseline.parents[0].country=''; },undefined,LEV2);
pos('DATA-05','an affiliate with no country',c=>{ c.baseline.affiliates[0].country=''; },undefined,LEV2);
pos('DATA-05','a person whose citizenship is only spaces',c=>{ c.baseline.people[0].citizenship='   '; },undefined,LEV2);
neg('DATA-05','every person, parent and affiliate has a citizenship or country (clean fixture)');
neg('DATA-05','a dual national "US/Freedonia" is recorded',c=>{ c.baseline.people[0].citizenship='US/Freedonia'; });
neg('DATA-05','owners and debts with a blank country are not covered by this rule',c=>{ c.baseline.owners[1].country=''; c.baseline.debts[0].country=''; });
/* DATA-06 (N-7): a parent that is also an owner row carries one voting figure. */
const PN=c=>{ c.baseline.parents[0].name='Alpine Fictional Holdings'; };    // the clean fixture's owner o1 has 20 voting; the parent has 60
pos('DATA-06','a parent and an owner row with one name carry different voting figures (60 against 20)',PN);
pos('DATA-06','the names match ignoring case, spacing and punctuation',c=>{ c.baseline.parents[0].name='  alpine FICTIONAL holdings. '; });
neg('DATA-06','the same voting figure in both rows (60 and 60)',c=>{ PN(c); c.baseline.owners[0].pctVoting='60'; });
neg('DATA-06','the parent and the owners have different names (clean fixture)');
neg('DATA-06','the owner row has no voting figure',c=>{ PN(c); c.baseline.owners[0].pctVoting=''; });
neg('DATA-06','the parent has no percentage',c=>{ PN(c); c.baseline.parents[0].pctOfEntity=''; });
neg('DATA-06','a U.S. parent sharing an owner name is not a foreign holder',c=>{ PN(c); c.baseline.parents[0].country='United States'; });
t('DATA-06 is a warning and its message gives both figures', ()=>{ const f=findings(fx(PN)).filter(x=>x.rule==='DATA-06'); return (f.length===1&&f[0].sev==='warn'&&/60%/.test(f[0].msg)&&/20%/.test(f[0].msg)&&f[0].key==='DATA-06|pa1:o1')||f; });

/* DATA-02 (re-check R-9 b): a baseline "as of" date after today is flagged on its own field, and the adoption-date comparison is held back while it is. */
const tomorrowIso=()=>{ const d=new Date(PR.E('todayIso()')+'T00:00:00Z'); d.setUTCDate(d.getUTCDate()+1); return d.toISOString().slice(0,10); };
pos('DATA-02','the baseline "as of" date is after today (tomorrow; R-9 b)',c=>{ c.baseline.asOf=tomorrowIso(); });
pos('DATA-02','the baseline "as of" date is far in the future (2999-12-31; R-9 b)',c=>{ c.baseline.asOf='2999-12-31'; });
neg('DATA-02','the baseline "as of" date is today and the adoption date is today (R-9 b boundary: today is accepted)',c=>{ const d=PR.E('todayIso()'); c.baseline.asOf=d; c.scenarios[0].adoption.date=d; });
t('DATA-02 (R-9 b): a future baseline date is one finding on the baseline field, keyed baseline.asOf:future and naming the date and today, and the adoption date (earlier than it) raises no second finding while it is future', ()=>{
  const tom=tomorrowIso(); const f=findings(fx(c=>{ c.baseline.asOf=tom; })).filter(x=>x.rule==='DATA-02');
  return (f.length===1&&f[0].sev==='error'&&f[0].key==='DATA-02|baseline.asOf:future'&&f[0].msg.includes(tom)&&/after today/.test(f[0].msg)&&/baseline "as of" date/.test(f[0].msg))||f; });
t('DATA-02 (R-9 b): with a past baseline date and an adoption date before it, the finding is on the adoption (the comparison is held back only for a future baseline date)', ()=>{
  const f=findings(fx(c=>{ c.scenarios[0].adoption.date='2026-01-14'; })).filter(x=>x.rule==='DATA-02').map(x=>x.key); return JSON.stringify(f)==='["DATA-02|adoption:sc1"]'||f; });

/* DATA-07 (re-check R-2): a country or citizenship entered as a placeholder (DESIGN.md 2.4) is a Note; the value is read as blank, and a real country never fires it. */
const PH7=['Unknown','TBD','n/a','NA','N/A','None','Various','Multiple','Other','Foreign',' Unknown ','UNKNOWN','tbd','?','-'];
const D7ALLOW=['LEV-02','DATA-05','DATA-04'];     // a placeholder is blank to the engine, so the blank-input Errors may accompany it
const FIELD7=[
  ['an owner\'s country',(c,v)=>{ c.baseline.owners[0].country=v; }],
  ['an owner\'s controller country',(c,v)=>{ Object.assign(c.baseline.owners[0],{country:'United States',foreignControlled:true,controllerCountry:v}); }],
  ['a parent\'s country',(c,v)=>{ c.baseline.parents[0].country=v; }],
  ['an affiliate\'s country',(c,v)=>{ c.baseline.affiliates[0].country=v; }],
  ['a right holder\'s country',(c,v)=>{ c.baseline.rights[0].country=v; }],
  ['a person\'s citizenship',(c,v)=>{ c.baseline.people[0].citizenship=v; }],
  ['the country of a foreign person a person reports to',(c,v)=>{ Object.assign(c.baseline.people[0],{reportsToForeign:true,reportsToParty:'Gamma Fictional Group',reportsToCountry:v}); }],
  ['the country of the person who can appoint or remove a director',(c,v)=>{ Object.assign(c.baseline.people[0],{roles:{director:true,smo:true},appointedByForeign:true,appointedBy:'Gamma Fictional Group',appointedByCountry:v}); }],
  ['a debt creditor\'s country',(c,v)=>{ c.baseline.debts[0].country=v; }],
  ['a revenue source\'s country',(c,v)=>{ c.baseline.revenue.sources[0].country=v; }],
  ['an arrangement party\'s country',(c,v)=>{ c.baseline.arrangements[0].country=v; }],
  ['an other-factor party\'s country',(c,v)=>{ c.baseline.otherFactors[0].country=v; }]
];
PH7.forEach(v=>pos('DATA-07','an owner whose country is the placeholder "'+v+'"',c=>{ FIELD7[0][1](c,v); },undefined,D7ALLOW));
FIELD7.slice(1).forEach(([lab,fn])=>{
  pos('DATA-07','a placeholder ("Unknown") in '+lab,c=>{ fn(c,'Unknown'); },undefined,D7ALLOW);
  pos('DATA-07','a placeholder ("n/a", lower case with spaces around it) in '+lab,c=>{ fn(c,'  n/a  '); },undefined,D7ALLOW); });
FIELD7.forEach(([lab,fn])=>{
  neg('DATA-07','a real country ("Ruritania") in '+lab,c=>{ fn(c,'Ruritania'); });
  neg('DATA-07','a real country with a placeholder inside the text ("Ruritania (TBD)": a value is matched whole) in '+lab,c=>{ fn(c,'Ruritania (TBD)'); }); });
neg('DATA-07','a blank country is blank, not a placeholder (DATA-05 and Q1-05 ask for it)',c=>{ c.baseline.owners[0].country=''; c.baseline.people[0].citizenship=''; });
neg('DATA-07','a country whose name begins with a placeholder word ("Unknownia", "Otherland")',c=>{ c.baseline.owners[0].country='Unknownia'; c.baseline.parents[0].country='Otherland'; });
neg('DATA-07','the clean fixture');
t('DATA-07 is a Note (it sets no item and blocks nothing), one finding per placeholder field keyed by list, row and field, and the message names the field and the text entered', ()=>{
  const f=findings(fx(c=>{ c.baseline.owners[0].country='Unknown'; c.baseline.parents[0].country='TBD'; })).filter(x=>x.rule==='DATA-07');
  const e=errsOf(fx(c=>{ c.baseline.owners[0].country='Unknown'; }));
  const o=f.find(x=>/owners:o1:country$/.test(x.key));
  return (f.length===2&&f.every(x=>x.sev==='info')&&o&&/^DATA-07\|/.test(o.key)&&/"Unknown"/.test(o.msg)&&/placeholder/.test(o.msg)&&/read as blank/.test(o.msg)&&!e.includes('DATA-07'))||{f,e}; });

t('every ENT and DATA rule has a positive and a negative case above', ()=>{
  const missing=RT.filter(r=>/^(ENT|DATA)-/.test(r.id)&&!(POS.has(r.id)&&NEG.has(r.id))).map(r=>r.id); return !missing.length||missing; });

/* ═══════════════ T3 (S3). Q1, Q2, STR rules and Q4-D4 ═══════════════ */
H('T3. Q1, Q2, STR rules and Q4-D4');
/* bm(m): empty the owner, parent, affiliate and right lists (so the fixture's own Q1/Q2/Q4/STR facts do not fire), then apply m. */
let ROWN=0;
const bm=m=>c=>{ c.baseline.owners=[]; c.baseline.parents=[]; c.baseline.affiliates=[]; c.baseline.rights=[]; if(m) m(c); };
const addO=(c,o)=>{ c.baseline.owners.push(Object.assign({id:'ox'+(++ROWN),name:'Fictional Owner '+ROWN,country:'Ruritania'},o)); };
const addP=(c,o)=>{ c.baseline.parents.push(Object.assign({id:'px'+(++ROWN),name:'Fictional Parent '+ROWN,country:'Ruritania'},o)); };
const addA=(c,o)=>{ c.baseline.affiliates.push(Object.assign({id:'ax'+(++ROWN),name:'Fictional Affiliate '+ROWN,country:'Freedonia',relation:'Subsidiary'},o)); };
const addR=(c,o)=>{ c.baseline.rights.push(Object.assign({id:'rx'+(++ROWN),holder:'Fictional Holder '+ROWN,country:'Ruritania'},o)); };
const US_FC={country:'United States',foreignControlled:true,controllerCountry:'Ruritania'};

/* Q1-D1 */
['pctEquity','pctVoting','pctClassMax','pctCommitment'].forEach(k=>{
  pos('Q1-D1','an owner at exactly 5 in '+k,bm(c=>{ addO(c,{[k]:'5'}); }),undefined,LEV2);
  neg('Q1-D1','an owner at 4.99 in '+k,bm(c=>{ addO(c,{[k]:'4.99'}); })); });
pos('Q1-D1','the highest of several figures decides (1, 2, 7)',bm(c=>{ addO(c,{pctEquity:'1',pctVoting:'2',pctClassMax:'7'}); }));
pos('Q1-D1','a percent sign is read ("5%")',bm(c=>{ addO(c,{pctEquity:'5%'}); }),undefined,LEV2);
pos('Q1-D1','a foreign-controlled U.S. entity at 6 counts as foreign',bm(c=>{ addO(c,Object.assign({pctEquity:'6'},US_FC)); }),undefined,LEV2);
neg('Q1-D1','no owners at all',bm());
neg('Q1-D1','an owner with every percentage blank',bm(c=>{ addO(c,{}); }));
neg('Q1-D1','a U.S. owner at 40 (not foreign, not foreign-controlled)',bm(c=>{ addO(c,{country:'United States',pctEquity:'40'}); }));
neg('Q1-D1','a dual national holding U.S. citizenship ("US/Ruritania") at 40 is not foreign',bm(c=>{ addO(c,{country:'US/Ruritania',pctEquity:'40'}); }));
t('Q1-D1 reports one finding per qualifying owner and keys it by the row id', ()=>{ const f=findings(fx(bm(c=>{ addO(c,{pctEquity:'6'}); addO(c,{pctEquity:'7'}); addO(c,{pctEquity:'1'}); }))).filter(x=>x.rule==='Q1-D1'); return (f.length===2&&f.every(x=>/^Q1-D1\|ox/.test(x.key)))||f; });

/* Q1-D2 */
pos('Q1-D2','two owners from the same country at 3 + 3',bm(c=>{ addO(c,{pctEquity:'3'}); addO(c,{pctEquity:'3'}); }),undefined,LEV2);
pos('Q1-D2','two same-country owners whose voting reaches 5 together (3 + 2)',bm(c=>{ addO(c,{pctVoting:'3'}); addO(c,{pctVoting:'2'}); }));
pos('Q1-D2','same country is compared ignoring case and spacing',bm(c=>{ addO(c,{country:'Ruritania',pctEquity:'3'}); addO(c,{country:' ruritania ',pctEquity:'2'}); }),undefined,LEV2);
pos('Q1-D2','an affiliated group across different countries at 2.5 + 2.5',bm(c=>{ addO(c,{country:'Ruritania',pctEquity:'2.5',affiliateGroup:'Grp A'}); addO(c,{country:'Freedonia',pctEquity:'2.5',affiliateGroup:'grp a'}); }),undefined,LEV2);
pos('Q1-D2','a foreign-controlled U.S. entity aggregates by its controller\'s country (3 + 3 with a Ruritania owner)',bm(c=>{ addO(c,Object.assign({pctEquity:'3'},US_FC)); addO(c,{country:'Ruritania',pctEquity:'3'}); }),undefined,LEV2);
neg('Q1-D2','same country at 2.5 + 2.49 = 4.99',bm(c=>{ addO(c,{pctEquity:'2.5'}); addO(c,{pctEquity:'2.49'}); }));
neg('Q1-D2','different countries at 3 + 3',bm(c=>{ addO(c,{country:'Ruritania',pctEquity:'3'}); addO(c,{country:'Freedonia',pctEquity:'3'}); }));
neg('Q1-D2','a single owner at 4',bm(c=>{ addO(c,{pctEquity:'4'}); }));
neg('Q1-D2','one owner already at 5 or more is Q1-D1, not an aggregate (6 + 1)',bm(c=>{ addO(c,{pctEquity:'6'}); addO(c,{pctEquity:'1'}); }));
neg('Q1-D2','a group label held by one owner only',bm(c=>{ addO(c,{pctEquity:'4',affiliateGroup:'Solo'}); addO(c,{country:'Freedonia',pctEquity:'4',affiliateGroup:'Other'}); }));
neg('Q1-D2','two U.S. owners at 3 + 3 are not foreign and are not added',bm(c=>{ addO(c,{country:'United States',pctEquity:'3'}); addO(c,{country:'United States',pctEquity:'3'}); }));
neg('Q1-D2','two owners with a blank country are not grouped',bm(c=>{ addO(c,{country:'',pctEquity:'3'}); addO(c,{country:'',pctEquity:'3'}); }));

/* Q1-D3 */
pos('Q1-D3','a parent organized abroad that is not an owner row',bm(c=>{ addP(c,{pctOfEntity:'60'}); }));
pos('Q1-D3','a foreign-controlled U.S. parent',bm(c=>{ addP(c,Object.assign({pctOfEntity:'60'},US_FC)); }));
pos('Q1-D3','a foreign parent at 50 or less still counts',bm(c=>{ addP(c,{pctOfEntity:'30'}); }));
neg('Q1-D3','a U.S. parent',bm(c=>{ addP(c,{country:'United States',pctOfEntity:'60'}); }));
neg('Q1-D3','a foreign parent that is also an owner row (same normalized name)',bm(c=>{ addO(c,{name:'Alpine Fictional Holdings',pctEquity:'1'}); addP(c,{name:'ALPINE fictional holdings.',pctOfEntity:'60'}); }));
neg('Q1-D3','a parent with a blank country is unknown, not foreign',bm(c=>{ addP(c,{country:'',pctOfEntity:'60'}); }));
neg('Q1-D3','a dual national style "US/Ruritania" parent country',bm(c=>{ addP(c,{country:'US/Ruritania',pctOfEntity:'60'}); }));

/* Q1-01 */
pos('Q1-01','a fund whose investors are not identified',bm(c=>{ addO(c,{kind:'Fund',investorsIdentified:'No',pctEquity:'6'}); }),undefined,LEV2);
pos('Q1-01','a trust whose beneficiaries are not identified',bm(c=>{ addO(c,{kind:'Trust',investorsIdentified:'No',pctEquity:'6'}); }),undefined,LEV2);
neg('Q1-01','a fund whose investors are identified (Yes)',bm(c=>{ addO(c,{kind:'Fund',investorsIdentified:'Yes',pctEquity:'6'}); }));
neg('Q1-01','a fund marked Not applicable',bm(c=>{ addO(c,{kind:'Fund',investorsIdentified:'Not applicable',pctEquity:'6'}); }));
neg('Q1-01','a fund with the question unanswered (blank)',bm(c=>{ addO(c,{kind:'Fund',investorsIdentified:'',pctEquity:'6'}); }));
neg('Q1-01','an individual with No recorded (not a fund or trust)',bm(c=>{ addO(c,{kind:'Individual',investorsIdentified:'No',pctEquity:'6'}); }));

/* Q1-02 */
pos('Q1-02','a nominee holding with no beneficial owner',bm(c=>{ addO(c,{nominee:true,beneficialOwner:'',pctEquity:'6'}); }),undefined,LEV2);
pos('Q1-02','a nominee holding whose beneficial owner is only spaces',bm(c=>{ addO(c,{nominee:true,beneficialOwner:'   ',pctEquity:'6'}); }),undefined,LEV2);
neg('Q1-02','a nominee holding that names the beneficial owner',bm(c=>{ addO(c,{nominee:true,beneficialOwner:'Gamma Sample Trust',pctEquity:'6'}); }));
neg('Q1-02','an owner that is not a nominee',bm(c=>{ addO(c,{nominee:false,beneficialOwner:'',pctEquity:'6'}); }));

/* Q1-03 (build review N-4, OD-15): narrowed to debts. The owner conditions moved to Q1-D4 and to Q1's needed inputs (DESIGN.md 3.2). */
pos('Q1-03','a convertible debt that converts to exactly 5',bm(c=>{ c.baseline.debts[0].conversionPct='5'; }));
pos('Q1-03','a convertible debt that converts to 6',bm(c=>{ c.baseline.debts[0].conversionPct='6'; }));
pos('Q1-03','a debt recorded as convertible with no percentage on conversion (blank-percentage condition added)',bm(c=>{ c.baseline.debts[0].convertible=true; c.baseline.debts[0].conversionPct=''; }));
neg('Q1-03','a convertible debt that converts to 4.99',bm(c=>{ c.baseline.debts[0].conversionPct='4.99'; }));
neg('Q1-03','a debt recorded as convertible with a percentage under 5 (3)',bm(c=>{ c.baseline.debts[0].convertible=true; c.baseline.debts[0].conversionPct='3'; }));
neg('Q1-03','a debt that is not convertible and has no percentage (clean fixture)');
neg('Q1-03','OLD BEHAVIOUR MOVED (DESIGN.md 4, OD-15): a contingent right on an owner with no percentage on exercise is no longer a Q1-03 finding (it makes Q1 Undetermined)',bm(c=>{ addO(c,{contingent:'Warrant to buy shares',pctEquity:'1'}); }));
neg('Q1-03','OLD BEHAVIOUR MOVED (OD-15): an owner right that would reach exactly 5 while the holding is 4 is Q1-D4, not Q1-03',bm(c=>{ addO(c,{contingent:'Option',pctEquity:'4',pctOnExercise:'5'}); }));
neg('Q1-03','OLD BEHAVIOUR MOVED (OD-15): an owner right that would reach 6 with no current holding is Q1-D4, not Q1-03',bm(c=>{ addO(c,{contingent:'Option',pctOnExercise:'6'}); }));
neg('Q1-03','the current holding is already 5 or more (exercise 10)',bm(c=>{ addO(c,{contingent:'Option',pctEquity:'5',pctOnExercise:'10'}); }));
neg('Q1-03','no contingent right recorded',bm(c=>{ addO(c,{pctEquity:'1',pctOnExercise:'10'}); }));
t('Q1-03 is a debt-only rule: its findings are keyed "debt:<row id>" and name the debt, and never an owner', ()=>{
  const f=findings(fx(bm(c=>{ c.baseline.debts[0].conversionPct='7'; addO(c,{contingent:'Option',pctEquity:'1',pctOnExercise:'9'}); }))).filter(x=>x.rule==='Q1-03'); return (f.length===1&&f[0].key==='Q1-03|debt:d1'&&/Delta Sample Bank/.test(f[0].msg)&&/not counted in Question 1/.test(f[0].msg))||f; });

/* Q1-04 */
pos('Q1-04','a foreign government owner',bm(c=>{ addO(c,{govt:true,pctEquity:'1'}); }),undefined,LEV2);
pos('Q1-04','a foreign government parent',bm(c=>{ addP(c,{govt:true,pctOfEntity:'60'}); }));
neg('Q1-04','owners and parents not marked as government',bm(c=>{ addO(c,{govt:false,pctEquity:'6'}); addP(c,{govt:false,pctOfEntity:'60'}); }));
t('Q1-04 is a note and Q1-01, Q1-02, Q1-03 are warnings in the build', ()=>{ const sv=id=>PR.J('RULES.find(function(r){return r.id==='+JSON.stringify(id)+'}).sev'); return (sv('Q1-04')==='info'&&['Q1-01','Q1-02','Q1-03'].every(i=>sv(i)==='warn'))||'wrong severity'; });

/* Q2 */
pos('Q2-D1','a foreign affiliate owned at exactly 10',bm(c=>{ addA(c,{pctOwned:'10'}); }));
pos('Q2-D1','a foreign joint venture owned at 50',bm(c=>{ addA(c,{relation:'Joint venture',pctOwned:'50'}); }));
neg('Q2-D1','a foreign affiliate owned at 9.99',bm(c=>{ addA(c,{pctOwned:'9.99'}); }));
neg('Q2-D1','a U.S.-organized affiliate at 50 that is foreign-controlled (not a foreign interest)',bm(c=>{ addA(c,Object.assign({pctOwned:'50'},US_FC)); }));
neg('Q2-D1','a U.S.-organized affiliate at 50',bm(c=>{ addA(c,{country:'United States',pctOwned:'50'}); }));
neg('Q2-D1','a dual-national style "US/Freedonia" country is not organized abroad',bm(c=>{ addA(c,{country:'US/Freedonia',pctOwned:'50'}); }));
neg('Q2-D1','an affiliate with a blank country (unknown, left to DATA-05)',bm(c=>{ addA(c,{country:'',pctOwned:'50'}); }));
neg('Q2-D1','an affiliate with a blank percentage',bm(c=>{ addA(c,{pctOwned:''}); }));
neg('Q2-D1','the clean fixture affiliate at 8');
pos('Q2-01','a 10% foreign interest and no arrangement',bm(c=>{ addA(c,{name:'Cedar Test Ltd',pctOwned:'10'}); }));
pos('Q2-01','a 10% foreign interest and an arrangement with a different party',bm(c=>{ addA(c,{name:'Cedar Test Ltd',pctOwned:'10'}); c.baseline.arrangements=[{id:'arx',party:'Somebody Else Co',country:'Freedonia',pctIncome:'1'}]; }));
neg('Q2-01','an arrangement names the interest (normalized name match)',bm(c=>{ addA(c,{name:'Cedar Test Ltd',pctOwned:'10'}); c.baseline.arrangements=[{id:'arx',party:'  CEDAR test, LTD. ',country:'Freedonia',pctIncome:'1'}]; }));
neg('Q2-01','the interest is under 10% (9.99)',bm(c=>{ addA(c,{name:'Cedar Test Ltd',pctOwned:'9.99'}); }));
neg('Q2-01','a U.S.-organized foreign-controlled affiliate (not a Q2 interest)',bm(c=>{ addA(c,Object.assign({name:'Cedar Test Ltd',pctOwned:'50'},US_FC)); }));
t('Q2-D1 is a note and Q2-01 is a warning in the build', ()=>{ const sv=id=>PR.J('RULES.find(function(r){return r.id==='+JSON.stringify(id)+'}).sev'); return (sv('Q2-D1')==='info'&&sv('Q2-01')==='warn')||'wrong severity'; });

/* STR */
pos('STR-01','a parent at 50 (a majority is more than 50)',bm(c=>{ addP(c,{pctOfEntity:'50'}); }));
pos('STR-01','a parent at 20',bm(c=>{ addP(c,{pctOfEntity:'20'}); }));
pos('STR-01','a parent at 0',bm(c=>{ addP(c,{pctOfEntity:'0'}); }));
neg('STR-01','a parent at 50.01',bm(c=>{ addP(c,{pctOfEntity:'50.01'}); }));
neg('STR-01','a parent at 100',bm(c=>{ addP(c,{pctOfEntity:'100'}); }));
neg('STR-01','a parent with a blank percentage (left to the evaluation as undetermined)',bm(c=>{ addP(c,{pctOfEntity:''}); }));
neg('STR-01','the clean fixture (parent at 60)');
pos('STR-02','a not-cleared parent of a cleared entity',bm(c=>{ addP(c,{pctOfEntity:'60',clearance:'Not cleared'}); }));
pos('STR-02','an excluded parent of a cleared entity',bm(c=>{ addP(c,{pctOfEntity:'60',clearance:'Excluded'}); }));
neg('STR-02','a cleared parent',bm(c=>{ addP(c,{pctOfEntity:'60',clearance:'Cleared'}); }));
neg('STR-02','a parent whose clearance is not recorded',bm(c=>{ addP(c,{pctOfEntity:'60',clearance:''}); }));
neg('STR-02','an uncleared entity with a not-cleared parent',bm(c=>{ c.entity.clearance='uncleared'; addP(c,{pctOfEntity:'60',clearance:'Not cleared'}); }));
pos('STR-03','a parent that manages the entity and is excluded',bm(c=>{ addP(c,{pctOfEntity:'60',clearance:'Excluded',managesEntity:true}); }));
neg('STR-03','a parent that manages the entity and is not cleared (not excluded)',bm(c=>{ addP(c,{pctOfEntity:'60',clearance:'Not cleared',managesEntity:true}); }));
neg('STR-03','an excluded parent that does not manage the entity',bm(c=>{ addP(c,{pctOfEntity:'60',clearance:'Excluded',managesEntity:false}); }));
neg('STR-03','a cleared parent that manages the entity',bm(c=>{ addP(c,{pctOfEntity:'60',clearance:'Cleared',managesEntity:true}); }));
pos('STR-04','a foreign ultimate parent',bm(c=>{ addP(c,{pctOfEntity:'60',level:'Ultimate'}); }));
neg('STR-04','a U.S. ultimate parent',bm(c=>{ addP(c,{country:'United States',pctOfEntity:'60',level:'Ultimate'}); }));
neg('STR-04','a foreign parent that is not the ultimate parent',bm(c=>{ addP(c,{pctOfEntity:'60',level:'Immediate'}); }));
neg('STR-04','an ultimate parent with a blank country',bm(c=>{ addP(c,{country:'',pctOfEntity:'60',level:'Ultimate'}); }));
t('STR-04 is a note; STR-01, STR-02, STR-03, STR-05 are warnings in the build', ()=>{ const sv=id=>PR.J('RULES.find(function(r){return r.id==='+JSON.stringify(id)+'}).sev'); return (sv('STR-04')==='info'&&['STR-01','STR-02','STR-03','STR-05'].every(i=>sv(i)==='warn'))||'wrong severity'; });
/* STR-05 needs a scenario: it is exercised through validate(r, ctx). */
const findCtx=(rec,ctx)=>PR.J('validate(normalizeRecord('+JSON.stringify(rec)+'),'+JSON.stringify(ctx)+')');
const ADD_PARENT=[{id:'op1',list:'parents',op:'add',row:{name:'Newco Fictional Parent'}}];
POS.add('STR-05'); NEG.add('STR-05');
t('STR-05 fires: a cleared entity and a scenario that adds a parent', ()=>{ const f=findCtx(fx(),{scenario:{ops:ADD_PARENT}}).filter(x=>x.rule==='STR-05'); return (f.length===1&&f[0].sev==='warn'&&/Newco Fictional Parent/.test(f[0].msg))||f; });
t('STR-05 does not fire: no scenario context (baseline evaluation)', ()=>!fired(fx()).includes('STR-05')||'fired');
t('STR-05 does not fire: an uncleared entity', ()=>!findCtx(fx(c=>{ c.entity.clearance='uncleared'; }),{scenario:{ops:ADD_PARENT}}).some(x=>x.rule==='STR-05')||'fired');
t('STR-05 does not fire: the scenario changes a parent but adds none', ()=>!findCtx(fx(),{scenario:{ops:[{id:'o2',list:'parents',op:'update',rowId:'pa1',fields:{pctOfEntity:'70'}}]}}).some(x=>x.rule==='STR-05')||'fired');
t('STR-05 does not fire: the scenario adds an affiliate, not a parent', ()=>!findCtx(fx(),{scenario:{ops:[{id:'o3',list:'affiliates',op:'add',row:{name:'X'}}]}}).some(x=>x.rule==='STR-05')||'fired');

/* Q4-D4 */
pos('Q4-D4','one foreign owner holding 50.01 of the vote',bm(c=>{ addO(c,{pctVoting:'50.01'}); }));
pos('Q4-D4','one foreign owner holding 100 of the vote',bm(c=>{ addO(c,{pctVoting:'100'}); }));
neg('Q4-D4','one foreign owner holding exactly 50 of the vote',bm(c=>{ addO(c,{pctVoting:'50'}); }));
neg('Q4-D4','a foreign owner with 80 equity and 49.99 voting',bm(c=>{ addO(c,{pctEquity:'80',pctVoting:'49.99'}); }));
neg('Q4-D4','a U.S. owner with 90 voting',bm(c=>{ addO(c,{country:'United States',pctVoting:'90'}); }));
neg('Q4-D4','a dual national "US/Ruritania" owner with 90 voting',bm(c=>{ addO(c,{country:'US/Ruritania',pctVoting:'90'}); }));
pos('Q4-D4','a foreign-controlled U.S. entity with 60 of the vote',bm(c=>{ addO(c,Object.assign({pctVoting:'60'},US_FC)); }));
pos('Q4-D4','an affiliated group holding 50.01 together (30 + 20.01, different countries)',bm(c=>{ addO(c,{country:'Ruritania',pctVoting:'30',affiliateGroup:'Grp B'}); addO(c,{country:'Freedonia',pctVoting:'20.01',affiliateGroup:'Grp B'}); }));
neg('Q4-D4','an affiliated group holding exactly 50 together (30 + 20)',bm(c=>{ addO(c,{country:'Ruritania',pctVoting:'30',affiliateGroup:'Grp B'}); addO(c,{country:'Freedonia',pctVoting:'20',affiliateGroup:'Grp B'}); }));
neg('Q4-D4','two owners from the same country at 30 + 30 are aggregated for Q1 only, not for the voting majority',bm(c=>{ addO(c,{pctVoting:'30'}); addO(c,{pctVoting:'30'}); }));
pos('Q4-D4','a foreign parent that is not an owner row',bm(c=>{ addP(c,{pctOfEntity:'60'}); }));
pos('Q4-D4','a foreign-controlled U.S. parent',bm(c=>{ addP(c,Object.assign({pctOfEntity:'60'},US_FC)); }));
neg('Q4-D4','a U.S. parent',bm(c=>{ addP(c,{country:'United States',pctOfEntity:'60'}); }));
neg('Q4-D4','a parent with a blank country',bm(c=>{ addP(c,{country:'',pctOfEntity:'60'}); }));
neg('Q4-D4','a foreign parent already recorded as an owner row at 40 of the vote',bm(c=>{ addO(c,{name:'Alpine Fictional Holdings',pctVoting:'40'}); addP(c,{name:'Alpine Fictional Holdings',pctOfEntity:'40'}); }));
pos('Q4-D4','foreign rights to appoint 3 of 5 voting seats',bm(c=>{ c.baseline.board={votingSeats:'5'}; addR(c,{kind:'Elect or appoint directors',seats:'3'}); }));
neg('Q4-D4','foreign rights to appoint 2.5 of 5 seats (exactly half)',bm(c=>{ c.baseline.board={votingSeats:'5'}; addR(c,{kind:'Elect or appoint directors',seats:'2.5'}); }));
neg('Q4-D4','foreign rights to appoint 2 of 4 seats (exactly half)',bm(c=>{ c.baseline.board={votingSeats:'4'}; addR(c,{kind:'Elect or appoint directors',seats:'2'}); }));
neg('Q4-D4','rights to appoint 3 of 5 seats but the right holder is a U.S. person',bm(c=>{ c.baseline.board={votingSeats:'5'}; addR(c,{kind:'Elect or appoint directors',seats:'3',country:'United States'}); }));
neg('Q4-D4','five of five seats held through a veto right (not an appoint right)',bm(c=>{ c.baseline.board={votingSeats:'5'}; addR(c,{kind:'Veto or consent over decisions',seats:'5'}); }));
neg('Q4-D4','appoint rights recorded and the number of voting seats blank',bm(c=>{ c.baseline.board={votingSeats:''}; addR(c,{kind:'Elect or appoint directors',seats:'3'}); }));
neg('Q4-D4','the bare record (no owners, parents or rights)',bm());
t('Q4-D4 is a note that sets item 4', ()=>{ const o=PR.J('RULES.find(function(r){return r.id==="Q4-D4"})'); return (o.sev==='info'&&o.item==='4')||o; });
t('Q1-D1, Q1-D2, Q1-D3 and Q1-D4 (build review, OD-15) set item 1 and Q2-D1 sets item 2; the other S3 rules set no item', ()=>{
  const m=PR.J('RULES.filter(function(r){return /^(Q1|Q2|STR)-/.test(r.id);}).map(function(r){return [r.id,r.item];})'); const want={'Q1-D1':'1','Q1-D2':'1','Q1-D3':'1','Q1-D4':'1','Q2-D1':'2'};
  const bad=m.filter(x=>(want[x[0]]||'')!==x[1]); return !bad.length||bad; });
/* ═══════════════ T3 (S4). Q3, Q4 (rest), Q8 and KMP rules ═══════════════ */
H('T3. Q3, Q4, Q8 and KMP rules');
/* addPer(c,o): add a person; roles is an object of booleans and is empty unless given (no role ticked).
   bp(m): empty the people list first. bmp(m): empty owners, parents, affiliates, rights and people, then apply m. */
const addPer=(c,o)=>{ ROWN++; const p=Object.assign({id:'pe'+ROWN,name:'Fictional Person '+ROWN,citizenship:'US'},o); p.roles=Object.assign({},o&&o.roles); c.baseline.people.push(p); };
const bp=m=>c=>{ c.baseline.people=[]; if(m) m(c); };
const bmp=m=>bm(bp(m));
const R=(...k)=>Object.fromEntries(k.map(x=>[x,true]));    // R('director') -> {director:true}
const FR='Ruritania';
/* Cases that cannot run in this build because the context they need arrives in a later slice. The coverage check
   below accepts them and fails if an ID listed here is not a real rule, has no slice, or has both cases after all. */
/* Empty since the build review (N-8): Q4-02, the last entry, has its positive and negative cases in "T3. Build-review rules" below, through the scenario context. */
const DEFERRED_COVERAGE={};

/* Q3-D1 */
[['director','a director'],['committee','a committee member'],['officer','an officer'],['manager','a manager'],['smo','an SMO'],['fso','an FSO'],['itpso','an ITPSO'],['otherKmp','other key management personnel']].forEach(([k,lab])=>{
  pos('Q3-D1',lab+' who is a foreign national',bp(c=>{ addPer(c,{citizenship:FR,roles:R(k)}); })); });
pos('Q3-D1','a foreign person with an observer role and a director role (observer is not the only role)',bp(c=>{ addPer(c,{citizenship:FR,roles:R('observer','director')}); }));
pos('Q3-D1','a foreign person with two management roles reports once',bp(c=>{ addPer(c,{citizenship:FR,roles:R('director','officer')}); }),1);
neg('Q3-D1','a foreign person whose only role is observer (OD-4)',bp(c=>{ addPer(c,{citizenship:FR,roles:R('observer')}); }));
neg('Q3-D1','a foreign person with no role ticked is not in a management position',bp(c=>{ addPer(c,{citizenship:FR}); }));
neg('Q3-D1','a U.S. citizen director',bp(c=>{ addPer(c,{citizenship:'US',roles:R('director')}); }));
neg('Q3-D1','a dual national "US/Ruritania" director holds U.S. citizenship',bp(c=>{ addPer(c,{citizenship:'US/Ruritania',roles:R('director')}); }));
neg('Q3-D1','a director with a blank citizenship (unknown, not foreign)',bp(c=>{ addPer(c,{citizenship:'',roles:R('director')}); }));
neg('Q3-D1','the clean fixture (U.S. SMO, FSO, ITPSO)');
t('Q3-D1 reports one finding per qualifying person, keyed by the row id, with the citizenship and the role in the message', ()=>{
  const f=findings(fx(bp(c=>{ addPer(c,{name:'Ada Sample',citizenship:FR,roles:R('director')}); addPer(c,{citizenship:'Freedonia',roles:R('officer')}); addPer(c,{citizenship:FR,roles:R('observer')}); }))).filter(x=>x.rule==='Q3-D1');
  return (f.length===2&&f.every(x=>/^Q3-D1\|pe/.test(x.key))&&/Ada Sample/.test(f[0].msg)&&/Ruritania/.test(f[0].msg)&&/director/.test(f[0].msg))||f; });

/* Q3-01 */
pos('Q3-01','a dual national "US/Ruritania"',bp(c=>{ addPer(c,{citizenship:'US/Ruritania',roles:R('director')}); }));
pos('Q3-01','a dual national written "United States, Freedonia" with no role',bp(c=>{ addPer(c,{citizenship:'United States, Freedonia'}); }),undefined,LEV2);
pos('Q3-01','a dual national written "US and Ruritania"',bp(c=>{ addPer(c,{citizenship:'US and Ruritania',roles:R('manager')}); }));
neg('Q3-01','U.S. citizenship only',bp(c=>{ addPer(c,{citizenship:'US',roles:R('director')}); }));
neg('Q3-01','a foreign citizenship only',bp(c=>{ addPer(c,{citizenship:FR,roles:R('director')}); }));
neg('Q3-01','two foreign citizenships "Ruritania/Freedonia"',bp(c=>{ addPer(c,{citizenship:'Ruritania/Freedonia',roles:R('director')}); }));
neg('Q3-01','a blank citizenship',bp(c=>{ addPer(c,{citizenship:'',roles:R('director')}); }));

/* Q3-02 */
pos('Q3-02','a foreign person whose only role is observer',bp(c=>{ addPer(c,{citizenship:FR,roles:R('observer')}); }));
neg('Q3-02','a foreign observer who is also a director',bp(c=>{ addPer(c,{citizenship:FR,roles:R('observer','director')}); }));
neg('Q3-02','a U.S. citizen observer',bp(c=>{ addPer(c,{citizenship:'US',roles:R('observer')}); }));
neg('Q3-02','a dual national observer "US/Ruritania"',bp(c=>{ addPer(c,{citizenship:'US/Ruritania',roles:R('observer')}); }));
neg('Q3-02','a foreign person with no role ticked',bp(c=>{ addPer(c,{citizenship:FR}); }));
neg('Q3-02','an observer with a blank citizenship',bp(c=>{ addPer(c,{citizenship:'',roles:R('observer')}); }));

/* Q4-D1: foreign rights to elect, appoint or remove */
['Elect or appoint directors','Remove directors','Appoint or remove officers or managers'].forEach(k=>{
  pos('Q4-D1','a foreign right of kind "'+k+'"',bm(c=>{ addR(c,{kind:k}); })); });
pos('Q4-D1','a right held by a foreign-controlled U.S. entity',bm(c=>{ addR(c,Object.assign({kind:'Remove directors'},US_FC)); }));
pos('Q4-D1','a right with a blank holder country (unknown is not U.S.)',bm(c=>{ addR(c,{kind:'Elect or appoint directors',country:''}); }));
pos('Q4-D1','a waived right still counts',bm(c=>{ addR(c,{kind:'Elect or appoint directors',waived:true}); }));
neg('Q4-D1','a right of another kind (veto)',bm(c=>{ addR(c,{kind:'Veto or consent over decisions'}); }));
neg('Q4-D1','an observer or attendance right',bm(c=>{ addR(c,{kind:'Observer or attendance right'}); }));
neg('Q4-D1','an information right',bm(c=>{ addR(c,{kind:'Information right'}); }));
neg('Q4-D1','a right with no kind chosen',bm(c=>{ addR(c,{kind:''}); }));
neg('Q4-D1','a U.S. holder of an elect right (not a foreign person)',bm(c=>{ addR(c,{kind:'Elect or appoint directors',country:'United States'}); }));
neg('Q4-D1','a dual-national holder "US/Ruritania" of an elect right',bm(c=>{ addR(c,{kind:'Elect or appoint directors',country:'US/Ruritania'}); }));
neg('Q4-D1','no rights at all',bm());

/* Q4-D2: veto, consent, other power (OD-5) */
['Veto or consent over decisions','Other power over decisions or activities'].forEach(k=>{
  pos('Q4-D2','a foreign right of kind "'+k+'"',bm(c=>{ addR(c,{kind:k}); })); });
pos('Q4-D2','a waived veto still counts (OD-5, T5)',bm(c=>{ addR(c,{kind:'Veto or consent over decisions',waived:true}); }));
pos('Q4-D2','a veto that acts only with the consent of others still counts',bm(c=>{ addR(c,{kind:'Veto or consent over decisions',acts:'Only with consent of others',consentForeign:false}); }));
pos('Q4-D2','a veto written into a side letter',bm(c=>{ addR(c,{kind:'Veto or consent over decisions',basis:'Contract, side letter or investor rights'}); }));
pos('Q4-D2','a veto held by a foreign-controlled U.S. entity',bm(c=>{ addR(c,Object.assign({kind:'Veto or consent over decisions'},US_FC)); }));
neg('Q4-D2','a right to elect directors (Q4-D1, not a veto)',bm(c=>{ addR(c,{kind:'Elect or appoint directors'}); }));
neg('Q4-D2','a U.S. holder of a veto',bm(c=>{ addR(c,{kind:'Veto or consent over decisions',country:'United States'}); }));
neg('Q4-D2','an observer right',bm(c=>{ addR(c,{kind:'Observer or attendance right'}); }));
neg('Q4-D2','a right with no kind chosen',bm(c=>{ addR(c,{kind:''}); }));
t('Q4-D2 says a waived right is recorded as waived in its reason', ()=>{ const f=findings(fx(bm(c=>{ addR(c,{kind:'Veto or consent over decisions',waived:true,holder:'Holder One'}); }))).filter(x=>x.rule==='Q4-D2'); return (f.length===1&&/waived/.test(f[0].msg)&&/Holder One/.test(f[0].msg))||f; });

/* Q4-D3: binding authority */
pos('Q4-D3','a foreign right of binding authority to act for the entity',bm(c=>{ addR(c,{kind:'Binding authority to act for the entity'}); }));
pos('Q4-D3','a waived binding-authority right still counts',bm(c=>{ addR(c,{kind:'Binding authority to act for the entity',waived:true}); }));
neg('Q4-D3','a veto (Q4-D2)',bm(c=>{ addR(c,{kind:'Veto or consent over decisions'}); }));
neg('Q4-D3','a U.S. holder of binding authority',bm(c=>{ addR(c,{kind:'Binding authority to act for the entity',country:'United States'}); }));
neg('Q4-D3','no rights',bm());

/* Q4-D5: control covenant */
pos('Q4-D5','a foreign lender with a covenant to assume operational control',bm(c=>{ c.baseline.debts[0].controlCovenant=true; }));
t('Q4-D5 fires: a U.S. lender owned or controlled by a foreign person with the covenant (DATA-04 also flags the U.S. country)', ()=>fired(fx(bm(c=>{ Object.assign(c.baseline.debts[0],{country:'United States',lenderForeignControlledUS:true,controlCovenant:true}); }))).includes('Q4-D5')||'did not fire');
neg('Q4-D5','a foreign lender with no covenant (clean fixture)',bm());
neg('Q4-D5','a foreign lender whose covenant box is not ticked',bm(c=>{ c.baseline.debts[0].controlCovenant=false; }));
neg('Q4-D5','a U.S. lender with the covenant and no foreign control',bm(c=>{ Object.assign(c.baseline.debts[0],{country:'United States',controlCovenant:true}); }));

/* Q4-D6: reports to a foreign person */
pos('Q4-D6','a manager who takes direction from a foreign person',bp(c=>{ addPer(c,{roles:R('manager'),reportsToForeign:true,reportsToParty:'Alpine Fictional Holdings'}); }));
pos('Q4-D6','the flag counts whatever the person\'s citizenship (a U.S. citizen reporting to a foreign person)',bp(c=>{ addPer(c,{citizenship:'US',roles:R('officer'),reportsToForeign:true}); }));
neg('Q4-D6','a person who does not report to a foreign person',bp(c=>{ addPer(c,{roles:R('manager'),reportsToForeign:false,reportsToParty:'Alpine Fictional Holdings'}); }));
neg('Q4-D6','the clean fixture');

/* Q4-01 */
pos('Q4-01','a director appointed by a foreign person and no foreign elect right recorded',bmp(c=>{ addPer(c,{roles:R('director'),appointedByForeign:true,appointedBy:'Alpine Fictional Holdings'}); }));
pos('Q4-01','only a veto right is recorded, which is not an appointment right',bmp(c=>{ addPer(c,{roles:R('director'),appointedByForeign:true}); addR(c,{kind:'Veto or consent over decisions'}); }));
neg('Q4-01','the matching right to elect or appoint directors is recorded',bmp(c=>{ addPer(c,{roles:R('director'),appointedByForeign:true}); addR(c,{kind:'Elect or appoint directors'}); }));
neg('Q4-01','a right to appoint or remove officers or managers is recorded',bmp(c=>{ addPer(c,{roles:R('director'),appointedByForeign:true}); addR(c,{kind:'Appoint or remove officers or managers'}); }));
neg('Q4-01','the person is not marked as appointed by a foreign person',bmp(c=>{ addPer(c,{roles:R('director'),appointedByForeign:false}); }));
t('Q4-01 is a warning, so it adds no Error finding', ()=>errsOf(fx(bmp(c=>{ addPer(c,{roles:R('director'),appointedByForeign:true}); }))).length===0||'error raised');

/* Q4-02 and KMP-04 need a later context: documented as deferred, and shown to stay silent without it. */
t('Q4-02 stays silent without a scenario in the context (no scenario: baseline)', ()=>!fired(fx(bm(c=>{ addR(c,{kind:'Veto or consent over decisions',waived:true}); }))).includes('Q4-02')||'fired');
t('KMP-04 stays silent without a tier in the context', ()=>!fired(fx(bp(c=>{ addPer(c,{citizenship:FR,roles:R('smo'),requiresPCL:true,residesUS:'No'}); }))).includes('KMP-04')||'fired');

/* Q8-D1 */
pos('Q8-D1','an officer who is a consultant to a foreign person',bp(c=>{ addPer(c,{roles:R('officer'),foreignRole:'Consultant',foreignRoleParty:'Gamma Fictional Holdings'}); }));
['director','committee','manager','smo','fso','itpso','otherKmp'].forEach(k=>{ pos('Q8-D1','a '+k+' who holds a position with a foreign person',bp(c=>{ addPer(c,{roles:R(k),foreignRole:'Board member of a foreign company'}); })); });
pos('Q8-D1','the foreign role is what counts, not citizenship (a U.S. citizen)',bp(c=>{ addPer(c,{citizenship:'US',roles:R('manager'),foreignRole:'Representative'}); }));
neg('Q8-D1','a manager with a blank foreign role',bp(c=>{ addPer(c,{roles:R('manager'),foreignRole:''}); }));
neg('Q8-D1','a manager whose foreign role is only spaces',bp(c=>{ addPer(c,{roles:R('manager'),foreignRole:'   '}); }));
neg('Q8-D1','an observer-only person with a foreign role (not a management position)',bp(c=>{ addPer(c,{roles:R('observer'),foreignRole:'Consultant'}); }));
neg('Q8-D1','a person with no role ticked and a foreign role',bp(c=>{ addPer(c,{foreignRole:'Consultant'}); }));
neg('Q8-D1','the clean fixture');
t('Q8-D1 message carries the capacity and the foreign person', ()=>{ const f=findings(fx(bp(c=>{ addPer(c,{name:'Bo Sample',roles:R('officer'),foreignRole:'Consultant',foreignRoleParty:'Gamma Fictional Holdings'}); }))).filter(x=>x.rule==='Q8-D1'); return (f.length===1&&/Bo Sample/.test(f[0].msg)&&/Consultant/.test(f[0].msg)&&/Gamma Fictional Holdings/.test(f[0].msg))||f; });

/* KMP-01 */
pos('KMP-01','no person has the SMO role',bp(c=>{ addPer(c,{roles:R('director')}); }));
pos('KMP-01','no people recorded at all',bp());
pos('KMP-01','two people have the SMO role',bp(c=>{ addPer(c,{roles:R('smo')}); addPer(c,{roles:R('smo','fso')}); }));
neg('KMP-01','exactly one SMO (clean fixture)');
neg('KMP-01','exactly one SMO among several people',bp(c=>{ addPer(c,{roles:R('director')}); addPer(c,{roles:R('smo')}); addPer(c,{roles:R('officer')}); }));
neg('KMP-01','one SMO who is also FSO and ITPSO',bp(c=>{ addPer(c,{roles:R('smo','fso','itpso')}); }));
t('KMP-01 is a warning and says how many SMOs are recorded', ()=>{
  const none=findings(fx(bp())).filter(x=>x.rule==='KMP-01'), two=findings(fx(bp(c=>{ addPer(c,{name:'Cy Sample',roles:R('smo')}); addPer(c,{name:'Di Sample',roles:R('smo')}); }))).filter(x=>x.rule==='KMP-01');
  return (none.length===1&&none[0].sev==='warn'&&/No person/.test(none[0].msg)&&two.length===1&&/2 persons/.test(two[0].msg)&&/Cy Sample/.test(two[0].msg)&&/Di Sample/.test(two[0].msg))||{none,two}; });

/* KMP-02 */
['smo','fso','itpso'].forEach(k=>{ pos('KMP-02','a foreign '+k.toUpperCase(),bp(c=>{ addPer(c,{roles:R('smo')}); addPer(c,{citizenship:FR,roles:R(k==='smo'?'fso':k)}); })); });
pos('KMP-02','a foreign SMO (replacing the clean SMO)',bp(c=>{ addPer(c,{citizenship:FR,roles:R('smo')}); }));
neg('KMP-02','U.S. citizens in all three roles (clean fixture)');
neg('KMP-02','a dual national "US/Ruritania" SMO',bp(c=>{ addPer(c,{citizenship:'US/Ruritania',roles:R('smo')}); }));
neg('KMP-02','an SMO with a blank citizenship (left to DATA-05 and the evaluation)',bp(c=>{ addPer(c,{citizenship:'',roles:R('smo')}); }));
neg('KMP-02','a foreign director who is not SMO, FSO or ITPSO',bp(c=>{ addPer(c,{roles:R('smo')}); addPer(c,{citizenship:FR,roles:R('director','officer','manager','committee','otherKmp')}); }));
neg('KMP-02','a foreign person with no role ticked',bp(c=>{ addPer(c,{roles:R('smo')}); addPer(c,{citizenship:FR}); }));

/* KMP-03 */
pos('KMP-03','a foreign director',bp(c=>{ addPer(c,{roles:R('smo')}); addPer(c,{citizenship:FR,roles:R('director')}); }));
pos('KMP-03','a foreign officer',bp(c=>{ addPer(c,{roles:R('smo')}); addPer(c,{citizenship:FR,roles:R('officer')}); }));
neg('KMP-03','a U.S. officer and director (clean fixture)');
neg('KMP-03','a dual national "US/Ruritania" director',bp(c=>{ addPer(c,{roles:R('smo')}); addPer(c,{citizenship:'US/Ruritania',roles:R('director')}); }));
neg('KMP-03','a foreign manager (not a director or officer)',bp(c=>{ addPer(c,{roles:R('smo')}); addPer(c,{citizenship:FR,roles:R('manager')}); }));
neg('KMP-03','a foreign committee member',bp(c=>{ addPer(c,{roles:R('smo')}); addPer(c,{citizenship:FR,roles:R('committee')}); }));
neg('KMP-03','a foreign observer',bp(c=>{ addPer(c,{roles:R('smo')}); addPer(c,{citizenship:FR,roles:R('observer')}); }));
neg('KMP-03','a foreign person with no role ticked',bp(c=>{ addPer(c,{roles:R('smo')}); addPer(c,{citizenship:FR}); }));
neg('KMP-03','a director with a blank citizenship',bp(c=>{ addPer(c,{roles:R('smo')}); addPer(c,{citizenship:'',roles:R('director')}); }));
t('Q3-D1, KMP-03 together: a foreign officer fires both, the second only as a note', ()=>{ const f=findings(fx(bp(c=>{ addPer(c,{roles:R('smo')}); addPer(c,{citizenship:FR,roles:R('officer')}); }))); const k=f.find(x=>x.rule==='KMP-03'); return (f.some(x=>x.rule==='Q3-D1')&&k&&k.sev==='info'&&/Q3-D1/.test(k.msg))||f.map(x=>x.rule); });

t('severities and item mapping: Q3-D1 sets item 3; Q4-D1, D2, D3, D4, D5, D6, D7 set item 4; Q8-D1 sets item 8; the rest (Q4-03 included) set none', ()=>{
  const m=PR.J('RULES.filter(function(r){return /^(Q3|Q4|Q8|KMP)-/.test(r.id);}).map(function(r){return [r.id,r.item||"",r.sev];})');
  const item={'Q3-D1':'3','Q4-D1':'4','Q4-D2':'4','Q4-D3':'4','Q4-D4':'4','Q4-D5':'4','Q4-D6':'4','Q4-D7':'4','Q8-D1':'8'};
  const sev={'Q3-01':'info','Q3-02':'info','Q3-D1':'info','Q4-01':'warn','Q4-02':'warn','Q4-03':'warn','KMP-01':'warn','KMP-02':'warn','KMP-03':'info','KMP-04':'warn','Q8-D1':'info'};
  const bad=m.filter(x=>(item[x[0]]||'')!==x[1]||(/-D\d$/.test(x[0])?'info':sev[x[0]])!==x[2]); return (m.length===18&&!bad.length)||{n:m.length,bad}; });
t('S4 rule messages state facts and do not tell the user what to change', ()=>{
  const recs=[fx(bmp(c=>{ addPer(c,{citizenship:FR,roles:R('director','smo'),foreignRole:'Consultant',reportsToForeign:true,appointedByForeign:true}); addPer(c,{citizenship:'US/Ruritania',roles:R('smo')}); addPer(c,{citizenship:FR,roles:R('observer')});
    addR(c,{kind:'Veto or consent over decisions',waived:true}); addR(c,{kind:'Elect or appoint directors'}); addR(c,{kind:'Binding authority to act for the entity'}); c.baseline.debts[0].controlCovenant=true; }))];
  const msgs=[]; recs.forEach(r=>findings(r).filter(x=>/^(Q3|Q4|Q8|KMP)-/.test(x.rule)).forEach(x=>msgs.push(x.rule+': '+x.msg)));
  const bad=msgs.filter(m=>/\b(you should|you must|please|change the|should be changed|reduce|increase|set it to|enter a|remove the|untick)\b/i.test(m)); return (msgs.length>=10&&!bad.length)||{n:msgs.length,bad}; });
t('no S4 rule throws on hostile or missing role data (roles absent, a string, an array, null)', ()=>{
  const f=findings(fx(bp(c=>{ c.baseline.people.push({id:'h1',name:'A',citizenship:FR}); c.baseline.people.push({id:'h2',name:'B',citizenship:FR,roles:'director'}); c.baseline.people.push({id:'h3',name:'C',citizenship:FR,roles:['director']}); c.baseline.people.push({id:'h4',name:'D',citizenship:FR,roles:null}); c.baseline.people.push({id:'h5',name:'E',citizenship:FR,roles:{director:'true'}}); })));
  const ex=f.filter(x=>/exception$/.test(x.key)); return (!ex.length&&!f.some(x=>x.rule==='Q3-D1'))||{ex,q3:f.filter(x=>x.rule==='Q3-D1')}; });

/* ═══════════════ T3 (S5). Q5, Q6, Q7, Q9, ORG and LEV rules ═══════════════ */
H('T3. Q5, Q6, Q7, Q9, ORG and LEV rules');
/* The clean fixture already holds one debt, arrangement, other factor, segment and revenue source, so a Q5, Q6, Q7 or Q9 rule that
   needs "none" or "one more" starts from b5(): the S5 lists are emptied (the revenue year and the overall share stay, as the fixture is complete),
   then the case adds its own row. ALL_CONF confirms every area that has a confirmation (L6 has none: no item depends on it). */
const ALL_CONF={L1:true,L2:true,L3:true,L5:true,L7:true,L8:true,L9:true,OTHER:true};
const b5=m=>c=>{ c.baseline.debts=[]; c.baseline.arrangements=[]; c.baseline.otherFactors=[]; c.baseline.segments=[]; c.baseline.revenue.sources=[]; if(m) m(c); };
const addD=(c,o)=>{ c.baseline.debts.push(Object.assign({id:'dx'+(++ROWN),creditor:'Fictional Lender '+ROWN,country:'Freedonia'},o)); };
const addAr=(c,o)=>{ c.baseline.arrangements.push(Object.assign({id:'arx'+(++ROWN),party:'Fictional Partner '+ROWN,country:'Freedonia',pctIncome:'1'},o)); };
const addOf=(c,o)=>{ c.baseline.otherFactors.push(Object.assign({id:'ofx'+(++ROWN),party:'Fictional Party '+ROWN,country:'Ruritania',description:'A fictional fact'},o)); };
const addSg=(c,o)=>{ c.baseline.segments.push(Object.assign({id:'sgx'+(++ROWN),name:'Fictional Segment '+ROWN},o)); };
const addRs=(c,o)=>{ c.baseline.revenue.sources.push(Object.assign({id:'rsx'+(++ROWN),name:'Fictional Buyer '+ROWN,country:'Ruritania',pct:'1'},o)); };
const US_LENDER={country:'United States',lenderForeignControlledUS:true,controllerCountry:'Ruritania'};
function posC(id,label,mutate,ctx,pred){ POS.add(id); t(id+' fires: '+label,()=>{ const f=findCtx(fx(mutate),ctx); const mine=f.filter(x=>x.rule===id);
  if(!mine.length) return 'did not fire; fired: '+JSON.stringify([...new Set(f.map(x=>x.rule))]);
  const sev=PR.J('RULES.find(function(r){return r.id==='+JSON.stringify(id)+'}).sev'); if(!mine.every(x=>x.sev===sev)) return 'finding severity differs from the rule';
  const err=[...new Set(f.filter(x=>x.sev==='error').map(x=>x.rule))]; if(err.length) return 'Error rules fired: '+err.join(',');
  return (!pred||pred(mine))||mine; }); }
function negC(id,label,mutate,ctx){ NEG.add(id); t(id+' does not fire: '+label,()=>!findCtx(fx(mutate),ctx).some(x=>x.rule===id)||'fired'); }

/* Q5 */
pos('Q5-D1','an arrangement with a foreign person',b5(c=>{ addAr(c); }));
neg('Q5-D1','no arrangement is recorded',b5());
pos('Q5-D1','one finding per arrangement row',b5(c=>{ addAr(c); addAr(c); }),2);
const CONTRACT_BASES_T=['Contract, side letter or investor rights','Debt covenant','Informal or oral understanding'];
CONTRACT_BASES_T.forEach(b=>{ pos('Q5-D2','a foreign right whose source is "'+b+'"',bm(c=>{ addR(c,{kind:'Information right',basis:b}); })); });
pos('Q5-D2','a right held by a foreign-controlled U.S. entity',bm(c=>{ addR(c,Object.assign({kind:'Information right',basis:'Debt covenant'},US_FC)); }));
neg('Q5-D2','a right whose source is governance documents',bm(c=>{ addR(c,{kind:'Information right',basis:'Governance documents'}); }));
neg('Q5-D2','a right whose source is ownership or voting rights',bm(c=>{ addR(c,{kind:'Information right',basis:'Ownership or voting rights'}); }));
neg('Q5-D2','a right whose source is Other',bm(c=>{ addR(c,{kind:'Information right',basis:'Other'}); }));
neg('Q5-D2','a right with no source chosen (the evaluation leaves Q5 Undetermined instead)',bm(c=>{ addR(c,{kind:'Information right',basis:''}); }));
neg('Q5-D2','a contract-based right held by a U.S. person',bm(c=>{ addR(c,{kind:'Information right',basis:'Debt covenant',country:'United States'}); }));
neg('Q5-D2','no rights at all',bm());
pos('Q5-D3','a foreign debt',b5(c=>{ addD(c); }));
neg('Q5-D3','no debt is recorded',b5());
pos('Q5-D4','a foreign revenue source in the revenue used for Q7',b5(c=>{ addRs(c); }));
neg('Q5-D4','no revenue source is recorded',b5());
t('Q5-D4 reads the revenue used for Q7 (baseline.revenueQ7), not the baseline\'s own: a baseline source does not fire it when the revenue used has none, and the reverse', ()=>{
  const o=PR.J('(function(){ const r=normalizeRecord('+JSON.stringify(fx(b5(c=>{ addRs(c,{name:"Base Buyer"}); })))+'); const f0=validate(r).some(function(x){return x.rule==="Q5-D4";}); r.baseline.revenueQ7={fiscalYear:"2026",totalForeignPct:"3",sources:[]}; const f1=validate(r).some(function(x){return x.rule==="Q5-D4";}); r.baseline.revenueQ7={fiscalYear:"2026",totalForeignPct:"3",sources:[{id:"z",name:"New Buyer",pct:"2"}]}; const f2=validate(r).filter(function(x){return x.rule==="Q5-D4";}); return {f0:f0,f1:f1,n:f2.length,msg:f2[0]&&f2[0].msg}; })()');
  return (o.f0===true&&o.f1===false&&o.n===1&&/New Buyer/.test(o.msg))||o; });
pos('Q5-D5','a joint venture with technology sharing',b5(c=>{ c.baseline.affiliates[0].relation='Joint venture'; c.baseline.affiliates[0].techShare=true; }));
neg('Q5-D5','a joint venture without technology sharing',b5(c=>{ c.baseline.affiliates[0].relation='Joint venture'; c.baseline.affiliates[0].techShare=false; }));
neg('Q5-D5','a subsidiary with the technology-sharing box ticked (not a joint venture)',b5(c=>{ c.baseline.affiliates[0].relation='Subsidiary'; c.baseline.affiliates[0].techShare=true; }));
neg('Q5-D5','an affiliate (not a joint venture) with the box ticked',b5(c=>{ c.baseline.affiliates[0].relation='Affiliate'; c.baseline.affiliates[0].techShare=true; }));

/* Q6 */
pos('Q6-D1','a foreign debt',b5(c=>{ addD(c); }));
neg('Q6-D1','no debt is recorded',b5());
pos('Q6-D2','a U.S. lender owned or controlled by a foreign person (names the controller country, so DATA-04 is silent)',b5(c=>{ addD(c,US_LENDER); }));
neg('Q6-D2','a foreign lender with the box not ticked',b5(c=>{ addD(c,{lenderForeignControlledUS:false}); }));
neg('Q6-D2','a U.S. lender that is not foreign-controlled (DATA-04 flags it; Q6-D2 does not)',b5(c=>{ addD(c,{country:'United States',lenderForeignControlledUS:false}); }));
neg('Q6-D2','no debt is recorded',b5());
t('Q6-D2 fires alongside Q6-D1 for the same row; both set item 6 and Q6-D1 alone does not fire Q6-D2', ()=>{
  const f=findings(fx(b5(c=>{ addD(c,US_LENDER); }))); const g=findings(fx(b5(c=>{ addD(c); })));
  return (f.some(x=>x.rule==='Q6-D1')&&f.some(x=>x.rule==='Q6-D2')&&g.some(x=>x.rule==='Q6-D1')&&!g.some(x=>x.rule==='Q6-D2'))||{f:f.map(x=>x.rule),g:g.map(x=>x.rule)}; });

/* Debts: a U.S. lender owned or controlled by a foreign person is the same fact as foreignControlled (DESIGN.md 2.4) */
t('isFC: lenderForeignControlledUS true counts as foreign-controlled; foreignControlled true does; neither does not; non-objects do not', ()=>{
  const o=PR.J('[isFC({lenderForeignControlledUS:true}),isFC({foreignControlled:true}),isFC({}),isFC(null),isFC({lenderForeignControlledUS:"true"}),isFC({foreignControlled:1})]'); return JSON.stringify(o)==='[true,true,false,false,false,false]'||o; });
t('debts: a U.S. lender flagged lenderForeignControlledUS with a controller country is a foreign row, so the first clause of DATA-04 stays silent', ()=>{
  const f=findings(fx(b5(c=>{ addD(c,US_LENDER); }))).filter(x=>x.rule==='DATA-04'); return !f.length||f; });
t('debts: the same U.S. lender without the flag fires the first clause of DATA-04 (U.S. country, not foreign-controlled)', ()=>{
  const f=findings(fx(b5(c=>{ addD(c,{country:'United States'}); }))).filter(x=>x.rule==='DATA-04'); return (f.length===1&&/U\.S\. country/.test(f[0].msg)&&/:us$/.test(f[0].key))||f; });
t('debts: lenderForeignControlledUS still needs controllerCountry; without it DATA-04 fires its second clause only', ()=>{
  const f=findings(fx(b5(c=>{ addD(c,{country:'United States',lenderForeignControlledUS:true,controllerCountry:''}); }))).filter(x=>x.rule==='DATA-04'); return (f.length===1&&/no controller country/.test(f[0].msg)&&/:cc$/.test(f[0].key))||f; });
t('debts: whitespace in controllerCountry does not satisfy DATA-04', ()=>{
  const f=findings(fx(b5(c=>{ addD(c,{country:'United States',lenderForeignControlledUS:true,controllerCountry:'   '}); }))).filter(x=>x.rule==='DATA-04'); return f.length===1||f; });
t('debts: a foreign lender that also carries foreignControlled without a controller country fires DATA-04 as for other tables', ()=>{
  const f=findings(fx(b5(c=>{ addD(c,{foreignControlled:true,controllerCountry:''}); }))).filter(x=>x.rule==='DATA-04'); return f.length===1||f; });

/* Q7 */
pos('Q7-D1','a single source at exactly 5',b5(c=>{ addRs(c,{pct:'5'}); }));
neg('Q7-D1','a single source at 4.99',b5(c=>{ addRs(c,{pct:'4.99'}); }));
neg('Q7-D1','two sources at 3 each are not added for 7a (the aggregate is 7b)',b5(c=>{ addRs(c,{pct:'3'}); addRs(c,{pct:'3'}); }));
neg('Q7-D1','no sources',b5());
neg('Q7-D1','a source with a blank percentage',b5(c=>{ addRs(c,{pct:''}); }));
pos('Q7-D2','the overall foreign share at exactly 15',b5(c=>{ c.baseline.revenue.totalForeignPct='15'; }));
neg('Q7-D2','the overall foreign share at 14.99',b5(c=>{ c.baseline.revenue.totalForeignPct='14.99'; }));
pos('Q7-D2','sources that sum to 16 against an overall share of 10 (the larger figure decides; Q7-03 also flags the data)',b5(c=>{ c.baseline.revenue.totalForeignPct='10'; [4,4,4,4].forEach(p=>addRs(c,{pct:String(p)})); }),undefined,['Q7-03']);
pos('Q7-D2','sources that sum to exactly 15 held as 7.5 + 7.5',b5(c=>{ c.baseline.revenue.totalForeignPct='15'; addRs(c,{pct:'7.5'}); addRs(c,{pct:'7.5'}); }));
neg('Q7-D2','sources that sum to 14.99 against an overall share of 14.99',b5(c=>{ c.baseline.revenue.totalForeignPct='14.99'; [4.99,4.99,4.99,0.02].forEach(p=>addRs(c,{pct:String(p)})); }));
neg('Q7-D2','an overall share blank and no sources',b5(c=>{ c.baseline.revenue.totalForeignPct=''; }));
pos('Q7-01','the last completed fiscal year is blank',c=>{ c.baseline.revenue.fiscalYear=''; },undefined,LEV2);
pos('Q7-01','the last completed fiscal year is only spaces',c=>{ c.baseline.revenue.fiscalYear='   '; },undefined,LEV2);
pos('Q7-01','the overall foreign share is blank',c=>{ c.baseline.revenue.totalForeignPct=''; },undefined,LEV2);
pos('Q7-01','both are blank (two findings)',c=>{ c.baseline.revenue.fiscalYear=''; c.baseline.revenue.totalForeignPct=''; },2,LEV2);
neg('Q7-01','the year and an overall share are entered (clean fixture)');
neg('Q7-01','an overall share of 0 is entered ("0 if none")',c=>{ c.baseline.revenue.totalForeignPct='0'; c.baseline.revenue.sources=[]; });
pos('Q7-03','a source above the overall share (9 against 8)',c=>{ c.baseline.revenue.sources[0].pct='9'; });
pos('Q7-03','two sources whose sum (6) exceeds the overall share (5)',b5(c=>{ c.baseline.revenue.totalForeignPct='5'; addRs(c,{pct:'3'}); addRs(c,{pct:'3'}); }));
neg('Q7-03','the sources are smaller than the overall share (3 against 8, clean fixture)');
neg('Q7-03','the sources equal the overall share (4 + 4 against 8)',b5(c=>{ addRs(c,{pct:'4'}); addRs(c,{pct:'4'}); }));
neg('Q7-03','floating-point sums read as equal (0.1 + 0.2 against 0.3)',b5(c=>{ c.baseline.revenue.totalForeignPct='0.3'; addRs(c,{pct:'0.1'}); addRs(c,{pct:'0.2'}); }));
neg('Q7-03','the overall share is blank (Q7-01 covers it)',b5(c=>{ c.baseline.revenue.totalForeignPct=''; addRs(c,{pct:'3'}); }));
neg('Q7-03','no sources',b5());
/* Q7-02 reads a scenario context; the S6 engine will supply it from real scenarios. Its ops are the DESIGN.md 2.6 shapes. */
const REV_PROJ=[{id:'r1',op:'set',path:'revenue.basis',value:'Projected'},{id:'r2',op:'set',path:'revenue.totalForeignPct',value:'40'}];
posC('Q7-02','a scenario changes the overall share with basis Projected; the message also says Question 5 keeps the baseline figures (N-5)',null,{scenario:{ops:REV_PROJ}},f=>f.length===1&&/Projected/.test(f[0].msg)&&/last completed fiscal year/.test(f[0].msg)&&/Question 5 reads the same revenue, so it keeps them too/.test(f[0].msg));
posC('Q7-02','a scenario adds a revenue source with basis Projected',null,{scenario:{ops:[{id:'r1',op:'set',path:'revenue.basis',value:'Projected'},{id:'r3',list:'revenue.sources',op:'add',row:{name:'New Buyer',pct:'9'}}]}});
negC('Q7-02','the basis is Actual',null,{scenario:{ops:[{id:'r1',op:'set',path:'revenue.basis',value:'Actual'},{id:'r2',op:'set',path:'revenue.fiscalYear',value:'2026'}]}});
negC('Q7-02','the scenario changes no revenue (basis alone is not a revenue change)',null,{scenario:{ops:[{id:'r1',op:'set',path:'revenue.basis',value:'Projected'}]}});
negC('Q7-02','the scenario changes revenue and no basis is chosen',null,{scenario:{ops:[{id:'r2',op:'set',path:'revenue.totalForeignPct',value:'40'}]}});
negC('Q7-02','the scenario changes only another list',null,{scenario:{ops:[{id:'o1',list:'owners',op:'add',row:{name:'X'}},{id:'r1',op:'set',path:'revenue.basis',value:'Projected'}]}});
negC('Q7-02','no scenario context (baseline evaluation)',null,undefined);
negC('Q7-02','a scenario with no ops array',null,{scenario:{}});
t('Q7-02 is a warning (so it adds no Error finding) and sets no item', ()=>{ const o=PR.J('RULES.find(function(r){return r.id==="Q7-02"})'); return (o.sev==='warn'&&!o.item)||o; });

/* Q9 */
pos('Q9-D1','an other factor',b5(c=>{ addOf(c); }));
neg('Q9-D1','no other factor is recorded',b5());
pos('Q9-D1','one finding per other-factor row',b5(c=>{ addOf(c); addOf(c); }),2);

/* ORG-01 reads a scenario context (S6 supplies it); the ops are DESIGN.md 2.6 update ops that change only heldAt. */
const held=(list,rowId,fields)=>({scenario:{ops:[{id:'h1',list:list,op:'update',rowId:rowId,fields:fields}]}});
posC('ORG-01','a foreign debt moved from the entity to a subsidiary (heldAt only)',null,held('debts','d1',{heldAt:'Cedar Test Ltd'}),f=>f.length===1&&/Cedar Test Ltd/.test(f[0].msg)&&/no answer changes/.test(f[0].msg));
posC('ORG-01','a person moved within the organization (heldAt only; citizenship does not matter)',null,held('people','p1',{heldAt:'Test Division'}));
posC('ORG-01','a revenue source moved',null,held('revenue.sources','rs1',{heldAt:'Cedar Test Ltd'}));
posC('ORG-01','an arrangement moved',null,held('arrangements','ar1',{heldAt:'Cedar Test Ltd'}));
negC('ORG-01','an update that changes heldAt and another field',null,held('debts','d1',{heldAt:'Cedar Test Ltd',conversionPct:'3'}));
negC('ORG-01','an update that changes another field only',null,held('debts','d1',{conversionPct:'3'}));
negC('ORG-01','a list without heldAt (owners)',null,held('owners','o1',{heldAt:'Cedar Test Ltd'}));
negC('ORG-01','a row that does not exist (ADP-03 covers it)',null,held('debts','nope',{heldAt:'Cedar Test Ltd'}));
negC('ORG-01','a U.S. debt row that is not foreign-controlled (not a foreign item)',c=>{ c.baseline.debts[0].country='United States'; },held('debts','d1',{heldAt:'Cedar Test Ltd'}));
negC('ORG-01','an add op, not an update',null,{scenario:{ops:[{id:'h1',list:'debts',op:'add',row:{creditor:'X',heldAt:'Cedar Test Ltd'}}]}});
negC('ORG-01','no scenario context (baseline evaluation)',null,undefined);
t('ORG-01 is a warning and sets no item', ()=>{ const o=PR.J('RULES.find(function(r){return r.id==="ORG-01"})'); return (o.sev==='warn'&&!o.item)||o; });
/* ADP-03 (S6; the rest of ADP follows in the next block). It reads the applied scenario; ctx.scenario alone is enough (the record being validated is the baseline). */
{ const ADPC=(ops,mut)=>findCtx(fx(mut),{scenario:{ops}}).filter(x=>x.rule==='ADP-03');
  const adp=(label,ops)=>{ POS.add('ADP-03'); t('ADP-03 fires: '+label,()=>{ const f=ADPC(ops); return (f.length>=1&&f.every(x=>x.sev==='error'))||f; }); };
  adp('an update of a baseline row that no longer exists',[{id:'a1',op:'update',list:'owners',rowId:'gone',fields:{name:'X'}}]);
  adp('a remove of a baseline row that no longer exists',[{id:'a2',op:'remove',list:'owners',rowId:'gone'}]);
  adp('an add that duplicates an existing row id',[{id:'a3',op:'add',list:'owners',rowId:'o1',row:{name:'Dup'}}]);
  adp('a set of a path outside the whitelist',[{id:'a4',op:'set',path:'entity.legalName',value:'X'}]);
  adp('an update with a field the list does not have',[{id:'a5',op:'update',list:'owners',rowId:'o1',fields:{notAField:'1'}}]);
  adp('an unknown list',[{id:'a6',op:'add',list:'nolist',row:{}}]);
  adp('an unknown kind of change',[{id:'a7',op:'merge',list:'owners',rowId:'o1'}]);
  NEG.add('ADP-03');
  t('ADP-03 does not fire: valid add, update, remove and set changes',()=>{ const f=ADPC([{id:'n1',op:'add',list:'owners',rowId:'new1',row:{name:'New'}},{id:'n2',op:'update',list:'owners',rowId:'o1',fields:{name:'Y'}},{id:'n3',op:'remove',list:'owners',rowId:'o2'},{id:'n4',op:'set',path:'entity.operatingName',value:'Z'}]); return !f.length||f; });
  t('ADP-03 does not fire: an empty scenario, and no scenario context (baseline evaluation)',()=>!ADPC([]).length&&!findings(fx()).some(x=>x.rule==='ADP-03')||'fired');
  t('ADP-03 is an Error with a title and reference',()=>{ const o=PR.J('RULES.find(function(r){return r.id==="ADP-03"})'); return (o.sev==='error'&&!!o.title&&!!o.ref)||o; }); }
/* ADP-01, ADP-02, ADP-04, ADP-05 (S10). They read the scenarios of the record that are adopted (ADP-05 reads the export dialog's context). The record is built on the clean fixture with
   one adopted scenario; '@HASH' stands for the record's own baseline hash, computed in the page after the case's change, so a matching hash needs no hand-made digest.
   `post` runs in the page after the hash is set, which is how a baseline edit AFTER adoption is made. */
{ const ADPREC=(sc,mut)=>fx(c=>{ c.scenarios=[Object.assign({id:'sa',name:'Adopted fictional scenario',status:'adopted',adoption:{date:'2026-01-10',attest:{confirmed:true,textVersion:1,byName:'Ann Example',byTitle:'Senior Official'},baselineHash:'@HASH'}},sc||{})]; if(mut) mut(c); });
  const adpRun=(sc,mut,ctx,post)=>PR.J('(function(){var r=normalizeRecord('+JSON.stringify(ADPREC(sc,mut))+');r.scenarios.forEach(function(s){if(s.adoption&&s.adoption.baselineHash==="@HASH")s.adoption.baselineHash=baselineHashOf(r);});'+(post||'')+'return validate(r,'+JSON.stringify(ctx||null)+');})()');
  const of=(id,sc,mut,ctx,post)=>adpRun(sc,mut,ctx,post).filter(x=>x.rule===id);
  const apos=(id,label,sc,o)=>{ o=o||{}; POS.add(id); t(id+' fires: '+label,()=>{ const f=of(id,sc,o.mut,o.ctx,o.post); if(!f.length) return 'did not fire';
    const sev=PR.J('RULES.find(function(r){return r.id===' +JSON.stringify(id)+ '}).sev'); if(!f.every(x=>x.sev===sev)) return 'finding severity differs from the rule';
    if(o.msg&&!f.some(x=>o.msg.test(x.msg))) return 'message does not name the cause: '+f.map(x=>x.msg).join(' | ');
    return (o.count?f.length===o.count:true)||('expected '+o.count+' findings, got '+f.length); }); };
  const aneg=(id,label,sc,o)=>{ o=o||{}; NEG.add(id); t(id+' does not fire: '+label,()=>{ const f=of(id,sc,o.mut,o.ctx,o.post); return !f.length||f.map(x=>x.msg); }); };
  t('ADP-01 to ADP-06 are all built: ADP is a complete family (ADP-03 from S6, ADP-01, 02, 04 and 05 from S10, ADP-06 from the re-check R-9)',()=>{ const ids=PR.J('RULES.filter(function(r){return /^ADP-/.test(r.id);}).map(function(r){return r.id;})'); return JSON.stringify(ids.slice().sort())==='["ADP-01","ADP-02","ADP-03","ADP-04","ADP-05","ADP-06"]'||ids; });
  t('ADP severities: 01 and 02 are Errors (they block adoption and export), 04 is a Warning, 05 is a Note',()=>{ const o=PR.J('["ADP-01","ADP-02","ADP-04","ADP-05"].map(function(i){var r=RULES.find(function(x){return x.id===i;});return [i,r.sev,!!r.title,!!r.ref];})'); return JSON.stringify(o)==='[["ADP-01","error",true,true],["ADP-02","error",true,true],["ADP-04","warn",true,true],["ADP-05","info",true,true]]'||o; });
  /* ADP-01 */
  apos('ADP-01','an adopted scenario whose adoption date is blank',{adoption:{date:'',attest:{confirmed:true,byName:'Ann Example',byTitle:'Senior Official'},baselineHash:'@HASH'}},{count:1,msg:/no adoption date/});
  apos('ADP-01','an adopted scenario whose adoption date is only spaces',{adoption:{date:'   ',attest:{confirmed:true,byName:'Ann Example',byTitle:'Senior Official'},baselineHash:'@HASH'}});
  apos('ADP-01','an adopted scenario with no adoption record at all',{adoption:null});
  apos('ADP-01','one finding for each adopted scenario that has no date, and the message names the scenario',{name:'Named fictional scenario',adoption:{date:'',attest:{confirmed:true,byName:'A',byTitle:'B'}}},{msg:/Named fictional scenario/,mut:c=>{ c.scenarios.push({id:'sb',name:'Second',status:'adopted',adoption:{date:'',attest:{confirmed:true,byName:'A',byTitle:'B'}}}); },count:2});
  aneg('ADP-01','an adopted scenario with a date (clean)',{});
  aneg('ADP-01','a draft scenario with a blank date (only an adopted scenario needs one)',{status:'draft',adoption:null});
  aneg('ADP-01','a scenario set aside with a blank date',{status:'set aside',adoption:null});
  aneg('ADP-01','a bad but non-blank date is DATA-02, not ADP-01',{adoption:{date:'2026-02-30',attest:{confirmed:true,byName:'A',byTitle:'B'}}});
  aneg('ADP-01','no scenarios in the record',{},{mut:c=>{ c.scenarios=[]; }});
  /* ADP-02 */
  apos('ADP-02','the attestation is not confirmed',{adoption:{date:'2026-01-10',attest:{confirmed:false,byName:'Ann Example',byTitle:'Senior Official'}}},{msg:/not confirmed/,count:1});
  apos('ADP-02','the confirmation flag is missing (only the exact true counts)',{adoption:{date:'2026-01-10',attest:{byName:'Ann Example',byTitle:'Senior Official'}}},{msg:/not confirmed/});
  apos('ADP-02','the confirmation flag is the text "true", not a boolean',{adoption:{date:'2026-01-10',attest:{confirmed:'true',byName:'Ann Example',byTitle:'Senior Official'}}});
  apos('ADP-02','no name',{adoption:{date:'2026-01-10',attest:{confirmed:true,byName:'',byTitle:'Senior Official'}}},{msg:/no name/});
  apos('ADP-02','no title',{adoption:{date:'2026-01-10',attest:{confirmed:true,byName:'Ann Example',byTitle:'  '}}},{msg:/no title/});
  apos('ADP-02','no attestation record at all',{adoption:{date:'2026-01-10'}},{msg:/not confirmed.*no name.*no title/});
  apos('ADP-02','no adoption record at all',{adoption:null});
  aneg('ADP-02','a confirmed attestation with name and title (clean)',{});
  aneg('ADP-02','a draft scenario with an unconfirmed attestation',{status:'draft',adoption:{date:'',attest:{confirmed:false}}});
  aneg('ADP-02','a scenario set aside',{status:'set aside',adoption:null});
  /* ADP-04 */
  apos('ADP-04','an owner percentage in the baseline is edited after adoption',{},{post:'r.baseline.owners[0].pctVoting="19";',msg:/Adopted fictional scenario.*adopted on 2026-01-10.*baseline has changed/,count:1});
  apos('ADP-04','the entity profile is edited after adoption (the hash covers the profile and the baseline)',{},{post:'r.entity.address="9 Changed Way";'});
  apos('ADP-04','a completeness confirmation is withdrawn after adoption',{},{post:'r.baseline.complete.L9=false;'});
  apos('ADP-04','the recorded hash is not the baseline hash',{adoption:{date:'2026-01-10',attest:{confirmed:true,byName:'A',byTitle:'B'},baselineHash:'0'.repeat(64)}});
  aneg('ADP-04','the baseline is as it was when adopted (clean)',{});
  aneg('ADP-04','the adoption carries no baseline hash (nothing to compare)',{adoption:{date:'2026-01-10',attest:{confirmed:true,byName:'A',byTitle:'B'}}});
  aneg('ADP-04','a draft scenario with a stale hash',{status:'draft',adoption:{baselineHash:'0'.repeat(64)}});
  aneg('ADP-04','the scenario itself changes (its own changes are not in the baseline hash)',{},{post:'r.scenarios[0].ops.push({id:"x",op:"set",path:"entity.address",value:"y"});r.scenarios[0].name="Renamed";'});
  t('ADP-04 is a warning that can be marked reviewed with a note (not an error), and its message says the snapshot and export are unchanged',()=>{ const f=of('ADP-04',{},null,null,'r.baseline.owners[0].pctVoting="19";'); return (f.length===1&&f[0].sev==='warn'&&/snapshot and its export are unchanged/.test(f[0].msg)&&f[0].reviewed===false)||f; });
  /* ADP-05 */
  apos('ADP-05','the export dialog asks for it (context exportDialog true)',{},{ctx:{exportDialog:true},count:1,msg:/CUI \(PROPIN, FEDCON\)/});
  aneg('ADP-05','no context (an ordinary validation of the record)',{});
  aneg('ADP-05','a context that is not the export dialog (exportDialog false)',{},{ctx:{exportDialog:false}});
  aneg('ADP-05','a context that merely names a scenario (the adopted scenario evaluation does not carry it)',{},{ctx:{scenario:{id:'sa'}}});
  t('ADP-05 is a Note, and only the export dialog context makes it appear: no other validation of the adopted record contains it',()=>{ const f=of('ADP-05',{},null,{exportDialog:true}); return (f.length===1&&f[0].sev==='info'&&!adpRun({},null,null).some(x=>x.rule==='ADP-05'))||f; });
  /* ADP-06 (re-check R-9 a): adoption needs the baseline "as of" date. */
  apos('ADP-06','an adopted scenario whose baseline "as of" date is blank',{},{mut:c=>{ c.baseline.asOf=''; },count:1,msg:/baseline "as of" date is not entered/});
  apos('ADP-06','a baseline "as of" date that is only spaces',{},{mut:c=>{ c.baseline.asOf='   '; },count:1});
  apos('ADP-06','one finding for each adopted scenario when the date is blank, the message naming the scenario',{name:'Named fictional scenario'},{mut:c=>{ c.baseline.asOf=''; c.scenarios.push({id:'sb',name:'Second',status:'adopted',adoption:{date:'2026-01-10',attest:{confirmed:true,byName:'A',byTitle:'B'}}}); },count:2,msg:/Named fictional scenario/});
  aneg('ADP-06','the baseline "as of" date is entered (clean)',{});
  aneg('ADP-06','a malformed baseline date is DATA-02, not ADP-06 (it is entered)',{},{mut:c=>{ c.baseline.asOf='15/01/2026'; }});
  aneg('ADP-06','a draft scenario with a blank baseline date (only an adoption needs the date)',{status:'draft',adoption:null},{mut:c=>{ c.baseline.asOf=''; }});
  aneg('ADP-06','a scenario set aside with a blank baseline date',{status:'set aside',adoption:null},{mut:c=>{ c.baseline.asOf=''; }});
  aneg('ADP-06','no scenarios in the record, blank baseline date',{},{mut:c=>{ c.baseline.asOf=''; c.scenarios=[]; }});
  t('ADP-06 is an Error with a title and a reference, and its message states the fact without saying what to enter',()=>{ const o=PR.J('RULES.find(function(r){return r.id==="ADP-06"})'); const f=of('ADP-06',{},c=>{ c.baseline.asOf=''; }); return (o.sev==='error'&&!!o.title&&!!o.ref&&f.length===1&&f[0].go&&!/\b(you should|you must|please|enter a|set it to)\b/i.test(f[0].msg))||{o,f}; });
}
pos('ORG-02','a segment with physical separation',b5(c=>{ addSg(c,{separation:'Physical'}); }));
['Organizational','Physical and organizational'].forEach(v=>pos('ORG-02','a segment with "'+v+'" separation',b5(c=>{ addSg(c,{separation:v}); })));
neg('ORG-02','a segment with separation None',b5(c=>{ addSg(c,{separation:'None'}); }));
neg('ORG-02','a segment with no separation chosen',b5(c=>{ addSg(c,{separation:''}); }));
neg('ORG-02','no segments',b5());
pos('ORG-03','a segment that shares facilities with a foreign parent or affiliate',b5(c=>{ addSg(c,{sharesFacilitiesWithForeign:true}); }));
pos('ORG-03','a segment that shares networks with a foreign parent or affiliate',b5(c=>{ addSg(c,{sharesNetworksWithForeign:true}); }));
pos('ORG-03','a segment that shares both is one finding',b5(c=>{ addSg(c,{sharesFacilitiesWithForeign:true,sharesNetworksWithForeign:true}); }),1);
neg('ORG-03','a segment that shares neither',b5(c=>{ addSg(c,{sharesFacilitiesWithForeign:false,sharesNetworksWithForeign:false}); }));
neg('ORG-03','a string "true" is not a ticked box',b5(c=>{ addSg(c,{sharesFacilitiesWithForeign:'true'}); }));
t('ORG-02 is a note and ORG-03 a warning; neither sets an item (L6 decides no SF 328 item)', ()=>{ const g=id=>PR.J('RULES.find(function(r){return r.id==='+JSON.stringify(id)+'})'); const a=g('ORG-02'), b=g('ORG-03'); return (a.sev==='info'&&b.sev==='warn'&&!a.item&&!b.item)||{a,b}; });

/* LEV-01 and LEV-02 */
['L1','L2','L3','L5','L7','L8','L9','OTHER'].forEach(k=>{
  pos('LEV-01','area '+k+' is not confirmed (the others are)',c=>{ c.baseline.complete[k]=false; },1,LEV2); });
pos('LEV-01','nothing is confirmed (eight findings, one per area)',c=>{ c.baseline.complete={}; },8,LEV2);
pos('LEV-01','a string "true" is not a confirmation',c=>{ c.baseline.complete.L7='true'; },1,LEV2);
neg('LEV-01','every area is confirmed (clean fixture)');
negC('LEV-01','a scenario evaluation inherits the confirmations and does not repeat the finding',c=>{ c.baseline.complete={}; },{scenario:{ops:[]}});
t('LEV-01 names each unconfirmed area, links to its confirmation box, and says nothing about L6', ()=>{
  const f=findings(fx(c=>{ c.baseline.complete={L1:true,L2:true,L3:true,L5:true,L7:false,L8:true,L9:true,OTHER:true}; })).filter(x=>x.rule==='LEV-01');
  return (f.length===1&&/L7 Foreign debt is not confirmed complete/.test(f[0].msg)&&f[0].go==='complete-L7'&&f[0].sev==='error'&&!f.some(x=>/L6/.test(x.msg)))||f; });
pos('LEV-02','an item is Undetermined because its area is unconfirmed and no Yes decides it (L8 unconfirmed on a record with no revenue source)',b5(c=>{ c.baseline.complete.L8=false; }),undefined,['LEV-01']);
pos('LEV-02','an item is Undetermined by a blank figure with every area confirmed (an affiliate without a percentage)',c=>{ c.baseline.affiliates[0].pctOwned=''; });
pos('LEV-02','one finding per Undetermined item (Q7a and Q7b both lack the overall share)',c=>{ c.baseline.revenue.totalForeignPct=''; },2,['Q7-01']);
neg('LEV-02','all ten items are determined (clean fixture)');
neg('LEV-02','Yes wins: debt and revenue areas are unconfirmed but their items are Yes by recorded data (L7 unconfirmed; Q4, Q5, Q6 are Yes)',c=>{ c.baseline.complete.L7=false; });
neg('LEV-02','an unconfirmed area that no remaining item depends on (L6 is not a confirmation key)',c=>{ c.baseline.complete.L6=false; });
t('LEV-02 message names the item and the first cause, and counts further causes', ()=>{
  const f=findings(fx(b5(c=>{ c.baseline.complete.L8=false; c.baseline.revenue.totalForeignPct=''; }))).filter(x=>x.rule==='LEV-02'&&/Q7a/.test(x.msg));
  return (f.length===1&&/Q7a is undetermined: L8 Foreign revenue share is not confirmed complete/.test(f[0].msg)&&/more cause/.test(f[0].msg))||f; });
t('LEV-02 runs through itemsOf and does not recurse into validate (no exception findings on a blank record)', ()=>{ const f=PR.J('validate(blankRecord()).filter(function(x){ return /exception$/.test(x.key); })'); return !f.length||f; });
t('LEV-01 and LEV-02 are Errors, so a record with an unconfirmed area is not adoptable (the export gate reads the Error count)', ()=>{ const sv=id=>PR.J('RULES.find(function(r){return r.id==='+JSON.stringify(id)+'}).sev'); return (sv('LEV-01')==='error'&&sv('LEV-02')==='error'&&sv('Q7-01')==='error'&&sv('Q7-03')==='error')||'wrong severity'; });
t('S5 derivation rules set the right items: Q5-D1..D5 item 5, Q6-D1 and D2 item 6, Q7-D1 item 7a, Q7-D2 item 7b, Q9-D1 item 9; the other S5 rules set none', ()=>{
  const m=PR.J('RULES.filter(function(r){return /^(Q5|Q6|Q7|Q9|ORG|LEV)-/.test(r.id);}).map(function(r){return [r.id,r.item||"",r.sev];})');
  const item={'Q5-D1':'5','Q5-D2':'5','Q5-D3':'5','Q5-D4':'5','Q5-D5':'5','Q6-D1':'6','Q6-D2':'6','Q7-D1':'7a','Q7-D2':'7b','Q9-D1':'9'};
  const sev={'Q7-01':'error','Q7-02':'warn','Q7-03':'error','ORG-01':'warn','ORG-02':'info','ORG-03':'warn','LEV-01':'error','LEV-02':'error'};
  const bad=m.filter(x=>(item[x[0]]||'')!==x[1]||(/-D\d$/.test(x[0])?'info':sev[x[0]])!==x[2]); return (m.length===18&&!bad.length)||{n:m.length,bad}; });
t('S5 rule messages state facts and do not tell the user what to change', ()=>{
  const recs=[fx(b5(c=>{ addAr(c,{kind:'Side letter',form:'Oral'}); addD(c,Object.assign({role:'Guarantor'},US_LENDER)); addRs(c,{pct:'6'}); addOf(c,{description:'A fictional fact'}); addSg(c,{separation:'Physical',sharesNetworksWithForeign:true}); c.baseline.revenue.totalForeignPct='5'; c.baseline.complete.L8=false; })),fx(c=>{ c.baseline.revenue.fiscalYear=''; c.baseline.complete={}; })];
  const msgs=[]; recs.forEach(r=>findings(r).filter(x=>/^(Q5|Q6|Q7|Q9|ORG|LEV)-/.test(x.rule)).forEach(x=>msgs.push(x.rule+': '+x.msg)));
  findCtx(fx(),{scenario:{ops:REV_PROJ.concat(held('debts','d1',{heldAt:'X'}).scenario.ops)}}).filter(x=>/^(Q7-02|ORG-01)$/.test(x.rule)).forEach(x=>msgs.push(x.rule+': '+x.msg));
  const bad=msgs.filter(m=>/\b(you should|you must|please|change the|should be changed|reduce|increase|set it to|enter a|remove the|untick)\b/i.test(m)); return (msgs.length>=15&&!bad.length)||{n:msgs.length,bad}; });
t('no S5 rule throws on hostile or missing data that arrives in a record (lists absent or not arrays, null and non-object rows, revenue missing)', ()=>{
  const rec=fx(c=>{ c.baseline.debts=null; c.baseline.arrangements='x'; c.baseline.otherFactors=[null,5,{}]; c.baseline.segments={}; c.baseline.revenue=null; c.baseline.complete=null; c.baseline.revenueQ7='x'; });
  const ex=x=>x.filter(y=>/exception$/.test(y.key)).map(y=>y.rule+': '+y.msg);
  const a=ex(findings(rec)), b=ex(findCtx(rec,{scenario:{ops:[null,{op:'update',list:'debts',fields:null},{op:'update',list:'debts',rowId:'d1',fields:{heldAt:'x'}}]}}));
  const rec2=fx(c=>{ c.baseline.debts=[null,'x',7,{}]; c.baseline.revenue={fiscalYear:null,totalForeignPct:{},sources:[null,{pct:{}}]}; }); const c2=ex(findings(rec2));
  return (!a.length&&!b.length&&!c2.length)||{a,b,c2}; });
t('every S5 derivation rule is reachable: each of the ten items has at least one derivation rule, and a bare record fires none of them', ()=>{
  const d=PR.J('ITEM_KEYS.map(function(k){ return [k,RULES.filter(function(r){return r.item===k;}).length]; })'); const none=findings(fx(bm(b5()))).filter(x=>x.item); const noItem=d.filter(x=>x[1]===0).map(x=>x[0]); return (!noItem.length&&!none.length)||{noItem,none:none.map(x=>x.rule)}; });

/* ═══════════════ T3 (S7). Substance-check rules SC-00 to SC-09 ═══════════════ */
H('T3. Substance-check rules');
/* The SC rules read a scenario context, so each case builds a scenario in the page, answers (and by default confirms) the check, then evaluates it.
   A note is filled for every Yes and Unsure unless the case says otherwise, so the only open question is the one the case is about. The baseline is the
   clean fixture with the S5 lists emptied (b5); a case mutates it first, so the answers are given against the structure the case wants.
   A positive case must fire its own rule and no other SC rule (one change, one finding). */
const SC_NO=Object.fromEntries([1,2,3,4,5,6,7,8].map(n=>['SC-'+n,'no']));
const scAns=(q,v)=>Object.assign({},SC_NO,q?{[q]:v||'yes'}:{});
const scRec=m=>{ const c=fx(b5(m)); c.scenarios=[]; return c; };
const SCPRE='var R=normalizeRecord(JSON.parse(REC));var S=createScenario(R,"SC test");'
 +'var ANS=function(a,conf,nn){nn=nn||[];Object.keys(a).forEach(function(q){setScAnswer(R,S.id,q,a[q]);if(a[q]!=="no"&&nn.indexOf(q)<0)setScNote(R,S.id,q,"A fictional note");});if(conf!==false)confirmSubstanceCheck(R,S.id);};'
 +'var SCF=function(){return evaluateScenario(R,S).findings.filter(function(f){return /^SC-/.test(f.rule);}).map(function(f){return {rule:f.rule,sev:f.sev,msg:f.msg,key:f.key,go:f.go};});};'
 +'var AO=function(sp){return scenarioAddOp(R,S.id,sp);};';
const scx=(mut,body)=>PR.J('(function(){var REC='+JSON.stringify(JSON.stringify(scRec(mut)))+';'+SCPRE+body+'})()');
/* o.pre: page code run before answering (for example a change in the scenario); o.post: after confirming; o.conf:false skips the confirm; o.nn: questions answered without a note. */
const scRun=(mut,answers,o)=>{ o=o||{}; return scx(mut,(o.pre||'')+'ANS('+JSON.stringify(answers)+','+(o.conf===false?'false':'true')+','+JSON.stringify(o.nn||[])+');'+(o.post||'')+'return SCF();'); };
function posS(id,label,mut,answers,o){ POS.add(id); t(id+' fires: '+label,()=>{
  const f=scRun(mut,answers,o); const mine=f.filter(x=>x.rule===id); if(!mine.length) return 'did not fire; fired: '+JSON.stringify(f.map(x=>x.rule));
  const other=[...new Set(f.filter(x=>x.rule!==id&&!((o&&o.allow)||[]).includes(x.rule)).map(x=>x.rule))];
  return (mine.every(x=>x.sev==='error')&&!other.length)||{sev:mine.map(x=>x.sev),other}; }); }
function negS(id,label,mut,answers,o){ NEG.add(id); t(id+' does not fire: '+label,()=>{ const f=scRun(mut,answers,o); return !f.some(x=>x.rule===id)||f.filter(x=>x.rule===id); }); }
const NOMUT=c=>{};
const OWN_NOM=c=>{ c.baseline.owners[0].nominee=true; c.baseline.owners[0].beneficialOwner='Fictional Principal Ltd'; };
const BARE=m=>c=>{ bm()(c); if(m) m(c); };      // no owners, parents, affiliates or rights: Q4 and Q9 then rest on what the case adds
const addOp=(list,fields)=>'AO('+JSON.stringify({op:'add',list:list,fields:fields})+');';
const VETO={kind:'Veto or consent over decisions'}, OBS={kind:'Observer or attendance right'};

/* SC-00: the check is answered, noted and confirmed for the current version */
posS('SC-00','nothing answered or confirmed (eight blank answers)',NOMUT,{},{conf:false});
posS('SC-00','every answer given but the check is not confirmed',NOMUT,SC_NO,{conf:false});
posS('SC-00','a Yes without a note (the confirm is refused, so the check is not confirmed)',NOMUT,scAns('SC-2'),{nn:['SC-2'],allow:[]});
posS('SC-00','an Unsure without a note',NOMUT,scAns('SC-8','unsure'),{nn:['SC-8']});
posS('SC-00','seven of eight answered',NOMUT,Object.assign({},SC_NO,{'SC-8':''}),{conf:false});
posS('SC-00','confirmed, then a change is added to the scenario (the answers are stale)',NOMUT,SC_NO,{post:addOp('debts',{creditor:'Fictional Lender',country:'Freedonia'})});
posS('SC-00','confirmed, then the baseline is edited (the answers are stale)',NOMUT,SC_NO,{post:'R.baseline.owners[0].name="Renamed Fictional Holdings";'});
posS('SC-00','confirmed, then a completeness confirmation is changed (the answers are stale)',NOMUT,SC_NO,{post:'R.baseline.complete.L9=false;',allow:[]});
posS('SC-00','confirmed, then the revision recorded with the confirmation differs from the scenario revision',NOMUT,SC_NO,{post:'S.sc.confirmedRevision=S.revision+1;'});
posS('SC-00','confirmed, then the key recorded with the confirmation differs',NOMUT,SC_NO,{post:'S.sc.confirmedKey="0";'});
negS('SC-00','every question answered No and confirmed for this version',NOMUT,SC_NO);
negS('SC-00','Yes and Unsure answers each carry a note and the check is confirmed',OWN_NOM,Object.assign({},SC_NO,{'SC-4':'yes','SC-1':'unsure'}));
t('SC-00 reports its causes: blank answers, a missing note, an unconfirmed check and a stale check, each by its own key',()=>{
  const a=scRun(NOMUT,{'SC-1':'no'},{conf:false}).filter(x=>x.rule==='SC-00').map(x=>x.key);
  const b=scRun(NOMUT,scAns('SC-2'),{nn:['SC-2']}).filter(x=>x.rule==='SC-00').map(x=>x.key);
  const c=scRun(NOMUT,SC_NO,{conf:false}).filter(x=>x.rule==='SC-00').map(x=>x.key);
  const d=scRun(NOMUT,SC_NO,{post:addOp('debts',{creditor:'X',country:'Freedonia'})}).filter(x=>x.rule==='SC-00').map(x=>x.key);
  return (JSON.stringify(a)==='["SC-00|blank"]'&&JSON.stringify(b)==='["SC-00|note"]'&&JSON.stringify(c)==='["SC-00|unconfirmed"]'&&JSON.stringify(d)==='["SC-00|stale"]')||{a,b,c,d}; });
/* SC-01 */
posS('SC-01','SC-1 is Yes and no arrangement is recorded (Q5 is not Yes)',NOMUT,scAns('SC-1'));
negS('SC-01','SC-1 is Yes and an arrangement is recorded in the baseline (Q5 is Yes)',c=>{ addAr(c); },scAns('SC-1'));
negS('SC-01','SC-1 is Yes and the scenario adds the arrangement (reflected in scenario data)',NOMUT,scAns('SC-1'),{pre:addOp('arrangements',{party:'Fictional Partner',country:'Freedonia',pctIncome:'1'})});
negS('SC-01','SC-1 is No',NOMUT,SC_NO);
/* SC-02 */
posS('SC-02','SC-2 is Yes and no foreign veto or consent right is recorded',NOMUT,scAns('SC-2'));
posS('SC-02','SC-2 is Yes and the only right is a foreign observer right',c=>{ addR(c,OBS); },scAns('SC-2'),{allow:[]});
posS('SC-02','SC-2 is Yes and the veto right belongs to a U.S. holder',c=>{ addR(c,Object.assign({country:'United States'},VETO)); },scAns('SC-2'));
negS('SC-02','SC-2 is Yes and a foreign veto right is recorded in the baseline',c=>{ addR(c,VETO); },scAns('SC-2'));
negS('SC-02','SC-2 is Yes and the scenario adds a foreign veto right',NOMUT,scAns('SC-2'),{pre:addOp('rights',Object.assign({holder:'Fictional Holder',country:'Ruritania'},VETO))});
negS('SC-02','SC-2 is No',NOMUT,SC_NO);
/* SC-03 */
posS('SC-03','SC-3 is Yes and no observer right is recorded',NOMUT,scAns('SC-3'));
posS('SC-03','SC-3 is Yes and an observer right is recorded but neither Q4 nor Q9 is Yes',BARE(c=>{ addR(c,OBS); }),scAns('SC-3'));
negS('SC-03','SC-3 is Yes, an observer right is recorded and Q9 is Yes',BARE(c=>{ addR(c,OBS); addOf(c); }),scAns('SC-3'));
negS('SC-03','SC-3 is Yes, an observer right is recorded and Q4 is Yes (a foreign veto right)',BARE(c=>{ addR(c,OBS); addR(c,VETO); }),scAns('SC-3'));
posS('SC-03','SC-3 is Yes and an observer holds a foreign tie but no observer right is recorded (6.1: the Yes needs an L2 observer right and Q4 or Q9 Yes)',c=>{ addPer(c,{roles:R('observer'),foreignRoleParty:'Gamma Fund'}); },scAns('SC-3'));
negS('SC-03','SC-3 is No',NOMUT,SC_NO);
/* SC-04 */
posS('SC-04','SC-4 is Yes and no owner is recorded as a nominee',NOMUT,scAns('SC-4'));
posS('SC-04','SC-4 is Yes and the nominee owner names no beneficial owner',c=>{ c.baseline.owners[0].nominee=true; c.baseline.owners[0].beneficialOwner=''; },scAns('SC-4'));
negS('SC-04','SC-4 is Yes and a nominee owner names the beneficial owner',OWN_NOM,scAns('SC-4'));
negS('SC-04','SC-4 is Yes and a foreign right to elect or appoint directors is recorded',c=>{ addR(c,{kind:'Elect or appoint directors'}); },scAns('SC-4'));
negS('SC-04','SC-4 is Yes and a foreign binding-authority right is recorded',c=>{ addR(c,{kind:'Binding authority to act for the entity'}); },scAns('SC-4'));
negS('SC-04','SC-4 is No',NOMUT,SC_NO);
/* SC-05 */
posS('SC-05','SC-5 is Yes and none of Q5, Q6, Q7a, Q7b, Q9 is Yes',BARE(),scAns('SC-5'));
negS('SC-05','SC-5 is Yes and a foreign debt is recorded (Q6 is Yes)',BARE(c=>{ addD(c); }),scAns('SC-5'));
negS('SC-05','SC-5 is Yes and an arrangement is recorded (Q5 is Yes)',BARE(c=>{ addAr(c); }),scAns('SC-5'));
negS('SC-05','SC-5 is Yes and an other factor is recorded (Q9 is Yes)',BARE(c=>{ addOf(c); }),scAns('SC-5'));
negS('SC-05','SC-5 is Yes and the foreign revenue share is 15 (Q7b is Yes)',BARE(c=>{ c.baseline.revenue.totalForeignPct='15'; }),scAns('SC-5'));
negS('SC-05','SC-5 is No',BARE(),SC_NO);
/* SC-06 */
posS('SC-06','SC-6 is Yes and no person reports to a foreign person and no person in a management position holds a foreign position (build review M-4)',NOMUT,scAns('SC-6'));
negS('SC-06','SC-6 is Yes and a person is recorded as reporting to a foreign person',c=>{ c.baseline.people[0].reportsToForeign=true; },scAns('SC-6'));
negS('SC-06','SC-6 is Yes and a person has a foreign role recorded',c=>{ c.baseline.people[0].foreignRole='Officer of the foreign parent'; },scAns('SC-6'));
negS('SC-06','SC-6 is No',NOMUT,SC_NO);
/* SC-07 */
posS('SC-07','SC-7 is Yes and neither Q4 nor Q9 is Yes',BARE(),scAns('SC-7'));
negS('SC-07','SC-7 is Yes and Q9 is Yes (an other factor)',BARE(c=>{ addOf(c); }),scAns('SC-7'));
negS('SC-07','SC-7 is Yes and Q4 is Yes (a foreign veto right)',BARE(c=>{ addR(c,VETO); }),scAns('SC-7'));
negS('SC-07','SC-7 is No',BARE(),SC_NO);
/* SC-08 */
posS('SC-08','SC-8 is Yes and no owner has a contingent right or a percentage on exercise and no debt is convertible or has a conversion percentage (OD-15)',NOMUT,scAns('SC-8'));
negS('SC-08','SC-8 is Yes and an owner has a contingent right recorded',c=>{ c.baseline.owners[0].contingent='Option to subscribe for further shares'; },scAns('SC-8'));
negS('SC-08','SC-8 is Yes and a debt is convertible',c=>{ addD(c,{convertible:true}); },scAns('SC-8'));
negS('SC-08','SC-8 is No',NOMUT,SC_NO);
/* SC-09 */
posS('SC-09','one answer is Unsure and the check is confirmed',NOMUT,scAns('SC-4','unsure'));
t('SC-09 reports one finding per Unsure answer, keyed by the question',()=>{
  const f=scRun(NOMUT,Object.assign({},SC_NO,{'SC-2':'unsure','SC-6':'unsure','SC-8':'unsure'})).filter(x=>x.rule==='SC-09'); return (f.length===3&&JSON.stringify(f.map(x=>x.key))==='["SC-09|SC-2","SC-09|SC-6","SC-09|SC-8"]'&&f.every(x=>x.go==='sc-q-'+x.key.split('|')[1]))||f; });
negS('SC-09','every answer is No',NOMUT,SC_NO);
negS('SC-09','an answer is Yes (a Yes is not Unsure)',OWN_NOM,scAns('SC-4'));
negS('SC-09','an answer is Unsure but the check is not confirmed (answers that do not count are not read)',NOMUT,scAns('SC-4','unsure'),{conf:false});
negS('SC-09','an answer is Unsure but the check is stale',NOMUT,scAns('SC-4','unsure'),{post:addOp('debts',{creditor:'X',country:'Freedonia'})});
/* The consistency rules read only answers that count, and only with a record */
negS('SC-01','SC-1 is Yes but the check is unconfirmed (an answer that does not count is not read)',NOMUT,scAns('SC-1'),{conf:false});
negS('SC-02','SC-2 is Yes but the check is stale',NOMUT,scAns('SC-2'),{post:addOp('debts',{creditor:'X',country:'Freedonia'})});
t('SC rules skip a context with no record and a baseline evaluation (no scenario): none of SC-00 to SC-09 fires',()=>{
  const sc={answers:{'SC-1':'yes','SC-2':'unsure'},notes:{},confirmedRevision:null,confirmedKey:''};
  const a=findCtx(fx(),{scenario:{ops:[],revision:1,sc:sc}}).filter(x=>/^SC-/.test(x.rule)); const b=findings(fx()).filter(x=>/^SC-/.test(x.rule));
  return (!a.length&&!b.length)||{a,b}; });
t('SC rule messages state facts and do not tell the user what to change',()=>{
  const f=[].concat(scRun(NOMUT,{},{conf:false}),scRun(BARE(),Object.assign({},SC_NO,{'SC-1':'yes','SC-2':'yes','SC-3':'yes','SC-4':'yes','SC-5':'yes','SC-6':'yes','SC-7':'yes','SC-8':'unsure'})),scRun(NOMUT,scAns('SC-8')),scRun(NOMUT,SC_NO,{post:addOp('debts',{creditor:'X',country:'Freedonia'})}));
  const bad=f.filter(x=>/\b(you should|you must|please|change the|should be changed|reduce|increase|set it to|enter a|remove the|untick)\b/i.test(x.msg)); return (new Set(f.map(x=>x.rule)).size===10&&!bad.length)||{rules:[...new Set(f.map(x=>x.rule))],bad}; });

/* ═══════════════ T3 (S8). TIER-01 to TIER-11 and KMP-04: rules that read the instrument tier indication ═══════════════ */
H('T3. TIER rules and KMP-04');
/* The TIER rules and KMP-04 read ctx.tier, which evaluate() supplies only for a scenario (the baseline page shows a tier but runs no TIER rule). Each case
   builds a scenario on a bare baseline (BARE: no owners, parents, affiliates or rights), adds what it needs and reads the scenario's findings. */
const tierFind=(mut,pre)=>scx(mut,(pre||'')+'return evaluateScenario(R,S).findings.map(function(f){return {rule:f.rule,sev:f.sev,msg:f.msg,key:f.key};});');
const sevOf=id=>PR.J('RULES.find(function(r){return r.id==='+JSON.stringify(id)+'}).sev');
function posT(id,label,mut,pre,pred){ POS.add(id); t(id+' fires: '+label,()=>{ const f=tierFind(mut,pre); const mine=f.filter(x=>x.rule===id);
  if(!mine.length) return 'did not fire; fired: '+JSON.stringify([...new Set(f.map(x=>x.rule))]);
  if(!mine.every(x=>x.sev===sevOf(id))) return 'finding severity differs from the rule';
  return (!pred||pred(mine))||mine; }); }
function negT(id,label,mut,pre){ NEG.add(id); t(id+' does not fire: '+label,()=>!tierFind(mut,pre).some(x=>x.rule===id)||'fired'); }
/* tier building blocks, each on a bare baseline */
const TB_T0=BARE();                                                                                                   // every item No: T0
const TB_T1=BARE(c=>{ addD(c); });                                                                                    // foreign debt only: step 6, T1 to T1
const TB_T1R=BARE(c=>{ addD(c,{controlCovenant:true}); });                                                            // a control covenant: step 5, T1 to T4
const TB_T2=BARE(c=>{ addO(c,{pctEquity:'6',pctVoting:'6'}); });                                                      // a 5% owner: step 4, T2 to T2
const TB_T3=BARE(c=>{ c.baseline.board={votingSeats:'7'}; addR(c,{kind:'Elect or appoint directors',seats:'2',basis:'Governance documents'}); });   // representation, no control: step 3, T3 to T3
const TB_T4=BARE(c=>{ addO(c,{pctEquity:'51',pctVoting:'51'}); });                                                    // more than 50% of the vote: step 2, T4 to T4
const withC=(b,m)=>c=>{ b(c); m(c); };
const sawRule=(f,id)=>f.some(x=>x.rule===id);

posT('TIER-01','every item No (T0)',TB_T0,'',m=>/Every SF 328 item is No/.test(m[0].msg));
negT('TIER-01','a foreign debt makes an item Yes',TB_T1);
negT('TIER-01','a 5% owner makes an item Yes',TB_T2);
posT('TIER-02','the lowest tier is T1 (foreign debt)',TB_T1);
posT('TIER-02','the lowest tier is T1 and the highest T4 (a control covenant)',TB_T1R);
negT('TIER-02','the lowest tier is T0 (every item No)',TB_T0);
negT('TIER-02','the lowest tier is T2 (a 5% owner)',TB_T2);
posT('TIER-03','the lowest tier is T2 (a 5% owner, no representation)',TB_T2);
negT('TIER-03','the lowest tier is T1 (foreign debt)',TB_T1);
negT('TIER-03','the lowest tier is T3 (representation)',TB_T3);
posT('TIER-04','the lowest tier is T3 (a right to elect directors, fewer than half the seats)',TB_T3);
negT('TIER-04','the lowest tier is T2 (a 5% owner)',TB_T2);
negT('TIER-04','the lowest tier is T4 (more than 50% of the vote)',TB_T4);
posT('TIER-05','the lowest tier is T4 (more than 50% of the vote)',TB_T4);
negT('TIER-05','the lowest tier is T3',TB_T3);
negT('TIER-05','the tier is a range T2 to T4 whose lowest is T2 (a 5% owner with a veto right)',withC(TB_T2,c=>{ addR(c,{kind:'Veto or consent over decisions',basis:'Governance documents'}); }));
posT('TIER-06','a control covenant gives a range, T1 to T4',TB_T1R,'',m=>/range/.test(m[0].msg)&&/up to T4/.test(m[0].msg));
posT('TIER-06','a 5% owner with a veto right gives T2 to T4',withC(TB_T2,c=>{ addR(c,{kind:'Veto or consent over decisions',basis:'Governance documents'}); }));
negT('TIER-06','foreign debt without control gives one tier',TB_T1);
negT('TIER-06','more than 50% of the vote gives one tier',TB_T4);
posT('TIER-07','the indication reaches T4 and the entity expects proscribed information',withC(TB_T4,c=>{ c.entity.proscribedAccess=true; }),'',m=>/National Interest Determination/.test(m[0].msg));
negT('TIER-07','the indication reaches T4 and the entity does not expect proscribed information',TB_T4);
negT('TIER-07','proscribed information is expected but the indication stops at T3',withC(TB_T3,c=>{ c.entity.proscribedAccess=true; }));
negT('TIER-07','proscribed information is expected and the indication is T0',withC(TB_T0,c=>{ c.entity.proscribedAccess=true; }));
posT('TIER-08','an owner recorded as a foreign government',BARE(c=>{ addO(c,{pctEquity:'6',pctVoting:'6',govt:true}); }));
posT('TIER-08','a parent recorded as a foreign government',BARE(c=>{ addP(c,{pctOfEntity:'60',govt:true}); }));
posT('TIER-08','a right holder recorded as a foreign government',BARE(c=>{ addR(c,{kind:'Information right',basis:'Governance documents',govt:true}); }));
negT('TIER-08','owner, parent and right holder not recorded as a foreign government',BARE(c=>{ addO(c,{pctEquity:'6',pctVoting:'6',govt:false}); addP(c,{pctOfEntity:'60',govt:false}); addR(c,{kind:'Information right',basis:'Governance documents',govt:false}); }));
t('TIER-08 is a warning; TIER-01 to TIER-07, TIER-09, TIER-10 and TIER-11 are notes',()=>{ const bad=['TIER-01','TIER-02','TIER-03','TIER-04','TIER-05','TIER-06','TIER-07','TIER-08','TIER-09','TIER-10','TIER-11'].filter(i=>sevOf(i)!==(i==='TIER-08'?'warn':'info')); return !bad.length||bad; });
posT('TIER-09','the indication reaches T4',TB_T4);
posT('TIER-09','the indication reaches T3 (and stops there)',TB_T3);
posT('TIER-09','the range reaches T4 although its lowest tier is T1',TB_T1R);
negT('TIER-09','the indication stops at T2',TB_T2);
negT('TIER-09','the indication stops at T1',TB_T1);
negT('TIER-09','no instrument is indicated',TB_T0);
posT('TIER-10','the indication reaches T4 and a foreign veto right is recorded',withC(TB_T4,c=>{ addR(c,{kind:'Veto or consent over decisions',basis:'Governance documents'}); }),'',m=>/five matters/.test(m[0].msg));
negT('TIER-10','the indication reaches T4 and no veto or consent right is recorded',TB_T4);
negT('TIER-10','the indication reaches T4 and the only right is an observer right',withC(TB_T4,c=>{ addR(c,{kind:'Observer or attendance right',basis:'Governance documents'}); }));
posT('TIER-11','a scenario result carries the no-cost-figure note',TB_T0,'',m=>m[0].msg==='No cost figure is shown: no citable source was found.');
NEG.add('TIER-11');
t('TIER rules (TIER-11 included) are silent when the record is validated with no scenario context (the baseline shows a tier but runs no TIER rule)',()=>{ const f=fired(fx(BARE(c=>{ addO(c,{pctEquity:'51',pctVoting:'51',govt:true}); }))); const bad=f.filter(r=>/^TIER-/.test(r)); return !bad.length||bad; });
await ta('TIER-11 does not fire once the cost slot holds an entry with a complete citation (a separate page, so the shipped slot stays empty)',async()=>{
  NEG.add('TIER-11'); const S=await openPage(newIdb());
  const f=S.J('(function(){COST_INDICATIONS.push({instrument:"T1",figure:"A fictional figure",source:{id:"S99",title:"A fictional source",date:"2026-01-01",pinpoint:"p. 1"}});var R=normalizeRecord(JSON.parse('+JSON.stringify(JSON.stringify(scRec(TB_T0)))+'));var s=createScenario(R,"x");return evaluateScenario(R,s).findings.map(function(x){return x.rule;});})()');
  S.close(); return !f.includes('TIER-11')||f; });

/* KMP-04: positions needing a PCL are held by eligible U.S. citizens residing in the U.S. once a tier of T1 or higher is indicated */
const NONUS_SMO=c=>{ c.baseline.people[0].citizenship='Freedonia'; };
const ADD_DEBT_OP=addOp('debts',{creditor:'Fictional Lender',country:'Freedonia'});
const NONRES=c=>{ addPer(c,{name:'Rae Sample',citizenship:'US',residesUS:'No',requiresPCL:true,roles:{officer:true}}); };   // no Yes item of its own, so the tier stays T0 until the scenario adds something
posT('KMP-04','a non-U.S. senior management official while the scenario indicates T1 (a debt is added)',BARE(NONUS_SMO),ADD_DEBT_OP,m=>/Pat Example/.test(m[0].msg)&&/Freedonia/.test(m[0].msg));
posT('KMP-04','a person whose position requires a PCL and who does not reside in the U.S., at T1',BARE(c=>{ addPer(c,{name:'Rae Sample',citizenship:'US',residesUS:'No',requiresPCL:true,roles:{officer:true}}); }),ADD_DEBT_OP,m=>/Rae Sample/.test(m[0].msg)&&/does not reside in the U\.S\./.test(m[0].msg));
posT('KMP-04','a non-U.S. FSO at T4 (more than 50% of the vote)',BARE(c=>{ addO(c,{pctEquity:'51',pctVoting:'51'}); c.baseline.people[1].citizenship='Ruritania'; }));
negT('KMP-04','a U.S. citizen with a PCL position who does not reside in the U.S., while the scenario indicates T0 (no tier, so no action plan)',BARE(NONRES));
negT('KMP-04','U.S. citizens residing in the U.S. in every PCL position, at T1',BARE(),ADD_DEBT_OP);
negT('KMP-04','a non-U.S. person whose position needs no PCL (an officer with no PCL flag and no security role), at T1',BARE(c=>{ addPer(c,{name:'Sam Sample',citizenship:'Freedonia',roles:{officer:true}}); }),ADD_DEBT_OP);
negT('KMP-04','a person who requires a PCL, is a U.S. citizen and resides in the U.S., at T1',BARE(c=>{ addPer(c,{name:'Tia Sample',citizenship:'US',residesUS:'Yes',requiresPCL:true,roles:{officer:true}}); }),ADD_DEBT_OP);
t('KMP-04 is silent when a record is validated with no scenario context, even with a non-U.S. senior management official',()=>!fired(fx(BARE(NONUS_SMO))).includes('KMP-04')||'fired');
t('a non-U.S. senior management official makes Q3 Yes, so the tier is already T1 and KMP-04 fires with no further change',()=>tierFind(BARE(NONUS_SMO),'').some(x=>x.rule==='KMP-04')||'did not fire');
t('KMP-04 reads the tier of the scenario: it is silent at T0 and fires after a debt is added, for the same record',()=>{ const a=tierFind(BARE(NONRES),'').some(x=>x.rule==='KMP-04'), b=tierFind(BARE(NONRES),ADD_DEBT_OP).some(x=>x.rule==='KMP-04'); return (!a&&b)||{a,b}; });


/* ═══════════════ T3 (S9). REP and ELIG rules ═══════════════ */
H('T3. REP and ELIG rules (reporting for a cleared entity, eligibility notes for an uncleared one)');
/* Both families read the scenario: they are silent on a plain validate. A case builds a scenario on BARE (no owners, parents, affiliates, rights; the two security
   officials stay), applies its changes through scenarioAddOp, and reads the REP and ELIG findings of evaluateScenario. The entity is cleared (the fixture) unless the case says otherwise. */
const repFind=(mut,pre)=>scx(mut,(pre||'')+'return evaluateScenario(R,S).findings.filter(function(f){return /^(REP|ELIG)-/.test(f.rule);}).map(function(f){return {rule:f.rule,sev:f.sev,msg:f.msg,key:f.key,title:f.title};});');
function posRep(id,label,mut,pre,pred){ POS.add(id); t(id+' fires: '+label,()=>{ const f=repFind(mut,pre); const mine=f.filter(x=>x.rule===id);
  if(!mine.length) return 'did not fire; fired: '+JSON.stringify([...new Set(f.map(x=>x.rule))]);
  if(!mine.every(x=>x.sev===sevOf(id))) return 'finding severity differs from the rule';
  return (!pred||pred(mine,f))||mine; }); }
function negRep(id,label,mut,pre){ NEG.add(id); t(id+' does not fire: '+label,()=>{ const f=repFind(mut,pre); return !f.some(x=>x.rule===id)||'fired: '+JSON.stringify(f.filter(x=>x.rule===id)); }); }
const FOR_OWN=(n,p)=>addOp('owners',{name:'Fictional Foreign '+n,country:'Ruritania',pctEquity:p||'1',pctVoting:p||'1'});
const OWN1=FOR_OWN('A','1'), OWN6=FOR_OWN('A','6'), OWN51=FOR_OWN('A','51');
const SET_OPNAME='AO({op:"set",path:"entity.operatingName",value:"Harbor Short"});';
const SET_ADDR='AO({op:"set",path:"entity.address",value:"1 Test Way, Fictionville"});';
const SET_SEATS='AO({op:"set",path:"board.votingSeats",value:"7"});';
const ADD_PARENT_F=addOp('parents',{name:'Fictional Parent F',country:'Ruritania',pctOfEntity:'60'});
const ADD_PARENT_US=addOp('parents',{name:'Fictional Parent U',country:'United States',pctOfEntity:'60'});
const ADD_SMO=addOp('people',{name:'New Person',citizenship:'US',roles:{smo:true}});
const ADD_OBS=addOp('people',{name:'Obs Person',citizenship:'US',roles:{observer:true}});
const ADD_OBS_F=addOp('people',{name:'Foreign Observer',citizenship:'Freedonia',roles:{observer:true}});
const ADD_AFF_BLANK=addOp('affiliates',{name:'Blank Ltd'});
const ADD_AFF_US=addOp('affiliates',{name:'Fictional US Sub',country:'United States',relation:'Subsidiary',pctOwned:'50'});
const ADD_RIGHT=addOp('rights',{holder:'Fictional Holder',country:'Ruritania',kind:'Information right',basis:'Governance documents'});
const BASE_OWN6=c=>{ BARE()(c); c.baseline.owners=[{id:'ob1',name:'Fictional Base Owner',country:'Ruritania',pctEquity:'6',pctVoting:'6'}]; };
const BASE_OWN51=c=>{ BARE()(c); c.baseline.owners=[{id:'ob1',name:'Fictional Base Owner',country:'Ruritania',pctEquity:'51',pctVoting:'51'}]; };
const BASE_OBS=c=>{ BARE()(c); c.baseline.people.push({id:'p3',name:'Baseline Observer',citizenship:'US',residesUS:'Yes',roles:{observer:true}}); };
const UNCL=c=>{ c.entity.clearance='uncleared'; c.entity.inProcess=true; };
const wm=(b,m)=>c=>{ b(c); m(c); };

t('REP and ELIG are silent when a record is validated with no scenario (cleared, and uncleared in process)',()=>{ const a=fired(fx(BARE())).filter(r=>/^(REP|ELIG)-/.test(r)), b=fired(fx(BARE(UNCL))).filter(r=>/^(REP|ELIG)-/.test(r)); return (!a.length&&!b.length)||{a,b}; });
t('REP-01 to REP-04, REP-06 and REP-07 are warnings; REP-05, REP-08 to REP-13, ELIG-01 and ELIG-02 are notes (as rules.md)',()=>{ const bad=[]; for(let i=1;i<=13;i++){ const id='REP-'+String(i).padStart(2,'0'); if(sevOf(id)!==([1,2,3,4,6,7].includes(i)?'warn':'info')) bad.push(id); } ['ELIG-01','ELIG-02'].forEach(id=>{ if(sevOf(id)!=='info') bad.push(id); }); return !bad.length||bad; });

/* REP-01 */
posRep('REP-01','a foreign owner is added',BARE(),OWN1);
posRep('REP-01','a U.S. parent is added (any change to the owner, parent or rights lists counts)',BARE(),ADD_PARENT_US);
posRep('REP-01','a foreign right is added',BARE(),ADD_RIGHT);
posRep('REP-01','a baseline owner is removed',BASE_OWN6,'AO({op:"remove",list:"owners",rowId:"ob1"});');
posRep('REP-01','a baseline owner is changed',BASE_OWN6,'AO({op:"update",list:"owners",rowId:"ob1",fields:{pctEquity:"7"}});');
posRep('REP-01','one finding per change (two owners added)',BARE(),OWN1+FOR_OWN('B','1'),m=>m.length===2||m.length);
negRep('REP-01','no change at all',BARE(),'');
negRep('REP-01','a debt is added (not an owner, parent or right)',BARE(),ADD_DEBT_OP);
negRep('REP-01','a person is added',BARE(),ADD_SMO);
negRep('REP-01','only a board and name change',BARE(),SET_SEATS+SET_OPNAME);
negRep('REP-01','an uncleared entity adds an owner',BARE(UNCL),OWN51);
negRep('REP-01','an entity with no clearance status adds an owner',BARE(c=>{ c.entity.clearance=''; }),OWN51);

/* REP-02 */
posRep('REP-02','the operating name is set to a new value',BARE(),SET_OPNAME,m=>/Operating name/.test(m[0].msg)&&/Harbor Short/.test(m[0].msg));
posRep('REP-02','the address is set to a new value',BARE(),SET_ADDR,m=>/Address/.test(m[0].msg));
posRep('REP-02','the operating name is changed from an existing one',BARE(c=>{ c.entity.operatingName='Old Fictional Name'; }),SET_OPNAME,m=>/Old Fictional Name/.test(m[0].msg));
negRep('REP-02','the operating name is set to the baseline value (nothing differs)',BARE(c=>{ c.entity.operatingName='Harbor Short'; }),SET_OPNAME);
negRep('REP-02','the address is set to the baseline value',BARE(c=>{ c.entity.address='1 Test Way, Fictionville'; }),SET_ADDR);
negRep('REP-02','only the board seats are set',BARE(),SET_SEATS);
negRep('REP-02','no change at all',BARE(),'');
negRep('REP-02','an uncleared entity sets a new operating name',BARE(UNCL),SET_OPNAME);

/* REP-03 */
posRep('REP-03','a senior management official is added',BARE(),ADD_SMO);
posRep('REP-03','a baseline person is changed',BARE(),'AO({op:"update",list:"people",rowId:"p1",fields:{title:"Chief"}});');
posRep('REP-03','a baseline person is removed',BARE(),'AO({op:"remove",list:"people",rowId:"p2"});');
negRep('REP-03','an observer-only person is added (observers are skipped)',BARE(),ADD_OBS);
negRep('REP-03','a baseline observer-only person is changed',BASE_OBS,'AO({op:"update",list:"people",rowId:"p3",fields:{title:"Guest"}});');
negRep('REP-03','an owner is added',BARE(),OWN1);
negRep('REP-03','no change at all',BARE(),'');
negRep('REP-03','an uncleared entity adds a person',BARE(UNCL),ADD_SMO);

/* REP-04 */
posRep('REP-04','Question 1 turns from No to Yes (a 6% owner)',BARE(),OWN6,m=>m.length===1&&/^Q1 changes from No to Yes/.test(m[0].msg));
posRep('REP-04','Question 1 turns from Yes to No (the baseline owner is removed)',BASE_OWN6,'AO({op:"remove",list:"owners",rowId:"ob1"});',m=>/from Yes to No/.test(m[0].msg));
posRep('REP-04','one finding per changed item (a debt turns Q5 and Q6)',BARE(),ADD_DEBT_OP,m=>m.length===2||m.length);
negRep('REP-04','no change at all',BARE(),'');
negRep('REP-04','only the board seats are set (no answer changes)',BARE(),SET_SEATS);
negRep('REP-04','a 1% owner changes no answer',BARE(),OWN1);
negRep('REP-04','an item that becomes Undetermined is not a known change (a blank affiliate)',BARE(),ADD_AFF_BLANK);
negRep('REP-04','an item Undetermined on both sides is not a change (L3 unconfirmed, a 1% owner)',BARE(c=>{ c.baseline.complete.L3=false; }),OWN1);
negRep('REP-04','an uncleared entity changes an answer',BARE(UNCL),OWN6);
t('REP-04 names only the items that changed: with Q3 undetermined on both sides, a 6% owner gives one finding, for Q1',()=>{
  const f=repFind(BARE(c=>{ c.baseline.complete.L3=false; }),OWN6).filter(x=>x.rule==='REP-04'); return (f.length===1&&f[0].key==='REP-04|1')||f; });

/* REP-05 */
posRep('REP-05','two 1% foreign owners are added (no answer changes): one finding naming both',BARE(),OWN1+FOR_OWN('B','1'),m=>m.length===1&&/Fictional Foreign A/.test(m[0].msg)&&/Fictional Foreign B/.test(m[0].msg)&&/2 foreign rows/.test(m[0].msg));
posRep('REP-05','a foreign right is added',BARE(),ADD_RIGHT);
posRep('REP-05','a non-U.S. observer is added (an observer changes no answer)',BARE(),ADD_OBS_F);
posRep('REP-05','a blank affiliate is added: Q2 becomes Undetermined, which is not an answer change',BARE(),ADD_AFF_BLANK);
negRep('REP-05','a 6% owner changes Q1 (REP-04 covers it)',BARE(),OWN6);
negRep('REP-05','no change at all',BARE(),'');
negRep('REP-05','only a set change (a name)',BARE(),SET_OPNAME);
negRep('REP-05','a U.S. subsidiary is added (not a foreign row)',BARE(),ADD_AFF_US);
negRep('REP-05','a U.S. person is changed',BARE(),'AO({op:"update",list:"people",rowId:"p1",fields:{title:"Chief"}});');
negRep('REP-05','an uncleared entity adds a 1% foreign owner',BARE(UNCL),OWN1);

/* REP-06 and REP-07 share their triggers */
['REP-06','REP-07'].forEach(id=>{
  posRep(id,'the scenario reaches T4 and the baseline is T0 (a 51% owner)',BARE(),OWN51,m=>m.some(x=>/\|tier$/.test(x.key)));
  posRep(id,'a foreign parent is added',BARE(),ADD_PARENT_F,m=>m.some(x=>/\|parent:/.test(x.key)));
  posRep(id,'the baseline is already T4 but a foreign parent is added: one finding, for the parent',BASE_OWN51,ADD_PARENT_F,m=>m.length===1&&/\|parent:/.test(m[0].key));
  negRep(id,'a 6% owner (T2)',BARE(),OWN6);
  negRep(id,'a U.S. parent is added',BARE(),ADD_PARENT_US);
  negRep(id,'the baseline is already T4 and the scenario stays at T4',BASE_OWN51,ADD_DEBT_OP);
  negRep(id,'the baseline tier is not indicated (an unconfirmed area leaves an item Undetermined)',BARE(c=>{ c.baseline.complete.L2=false; }),OWN51);
  negRep(id,'no change at all',BARE(),'');
  negRep(id,'an uncleared entity reaches T4',BARE(UNCL),OWN51);
  negRep(id,'a foreign parent is added and removed in the same scenario',BARE(),ADD_PARENT_F+'AO({op:"remove",list:"parents",rowId:S.ops[S.ops.length-1].rowId});');
});
t('REP-06 and REP-07 messages are distinct: REP-06 says to report in writing, REP-07 says the facility clearance is invalidated',()=>{ const f=repFind(BARE(),OWN51); const a=f.find(x=>x.rule==='REP-06'), b=f.find(x=>x.rule==='REP-07'); return (a&&b&&/in writing/.test(a.msg)&&/invalidates/.test(b.msg)&&!/invalidates/.test(a.msg))||{a,b}; });

/* REP-08 */
['an owner is added','the operating name changes','a person is added','a 6% owner changes Q1','a 1% foreign owner changes no answer (REP-05)','the scenario reaches T4 (REP-06)'].forEach((lab,i)=>{
  posRep('REP-08','present when '+lab,BARE(),[OWN1,SET_OPNAME,ADD_SMO,OWN6,OWN1,OWN51][i]); });
negRep('REP-08','no change at all',BARE(),'');
negRep('REP-08','only the board seats are set (no REP warning or note fires)',BARE(),SET_SEATS);
negRep('REP-08','an uncleared entity changes everything',BARE(UNCL),OWN51+SET_OPNAME+ADD_SMO);
posRep('REP-08','states that the sources give no number of days',BARE(),OWN1,m=>/no number of days/.test(m[0].msg)&&/DCSA/.test(m[0].msg));

/* REP-09 */
const SUBC=c=>{ c.entity.isSubcontractor=true; };
posRep('REP-09','a subcontractor adds an owner (REP-01)',BARE(SUBC),OWN1);
posRep('REP-09','a subcontractor changes the operating name (REP-02)',BARE(SUBC),SET_OPNAME);
posRep('REP-09','a subcontractor adds a person (REP-03)',BARE(SUBC),ADD_SMO);
posRep('REP-09','a subcontractor changes an answer (REP-04) through a debt',BARE(SUBC),ADD_DEBT_OP);
negRep('REP-09','the entity is not marked a subcontractor',BARE(),OWN1);
negRep('REP-09','a subcontractor with no REP-01 to REP-04 finding (only REP-05 fires)',BARE(SUBC),ADD_AFF_BLANK);
negRep('REP-09','a subcontractor with no change',BARE(SUBC),'');
negRep('REP-09','an uncleared subcontractor',BARE(wm(UNCL,SUBC)),OWN1);

/* REP-10 */
['Voting trust','Proxy agreement','Special security agreement','Security control agreement','Board resolution'].forEach(m=>posRep('REP-10','existing instrument "'+m+'" and a person is added',BARE(c=>{ c.entity.existingMitigation=m; }),ADD_SMO,x=>x[0].msg.includes(m)));
posRep('REP-10','an instrument and an owner is added',BARE(c=>{ c.entity.existingMitigation='Voting trust'; }),OWN1);
posRep('REP-10','an instrument and a parent, an affiliate and a segment are added',BARE(c=>{ c.entity.existingMitigation='Proxy agreement'; }),ADD_PARENT_US+ADD_AFF_US+addOp('segments',{name:'Fictional Segment'}),m=>m.length===1&&/Parents/.test(m[0].msg)&&/affiliates/.test(m[0].msg)&&/Divisions/.test(m[0].msg));
negRep('REP-10','the instrument is "None"',BARE(c=>{ c.entity.existingMitigation='None'; }),ADD_SMO);
negRep('REP-10','no instrument is recorded',BARE(),ADD_SMO);
negRep('REP-10','an instrument and only a debt is added (not a structure list)',BARE(c=>{ c.entity.existingMitigation='Voting trust'; }),ADD_DEBT_OP);
negRep('REP-10','an instrument and the operating name changes',BARE(c=>{ c.entity.existingMitigation='Voting trust'; }),SET_OPNAME);
negRep('REP-10','an uncleared entity with an instrument',BARE(c=>{ UNCL(c); c.entity.existingMitigation='Voting trust'; }),ADD_SMO);

/* REP-11 */
const NOTHIGH=c=>{ c.entity.highestCleared=false; };
posRep('REP-11','not the highest cleared entity and the operating name changes (REP-02)',BARE(NOTHIGH),SET_OPNAME);
posRep('REP-11','not the highest cleared entity and an owner is added (REP-01)',BARE(NOTHIGH),OWN1);
posRep('REP-11','not the highest cleared entity and a person is added (REP-03)',BARE(NOTHIGH),ADD_SMO);
posRep('REP-11','not the highest cleared entity and an answer changes (REP-04)',BARE(NOTHIGH),ADD_DEBT_OP);
negRep('REP-11','the highest cleared entity adds an owner (the fixture)',BARE(),OWN1);
negRep('REP-11','not the highest cleared entity, only REP-05 fires',BARE(NOTHIGH),ADD_AFF_BLANK);
negRep('REP-11','not the highest cleared entity, no change',BARE(NOTHIGH),'');
negRep('REP-11','an uncleared entity that is not highest cleared',BARE(wm(UNCL,NOTHIGH)),OWN1);

/* REP-12 */
posRep('REP-12','REP-06 fires (a 51% owner)',BARE(),OWN51);
posRep('REP-12','REP-06 fires (a foreign parent)',BARE(),ADD_PARENT_F);
negRep('REP-12','a 6% owner (T2)',BARE(),OWN6);
negRep('REP-12','REP-01 and REP-04 fire without REP-06 (a U.S. parent)',BARE(),ADD_PARENT_US+ADD_DEBT_OP);
negRep('REP-12','no change',BARE(),'');
negRep('REP-12','an uncleared entity reaches T4',BARE(UNCL),OWN51);

/* REP-13 */
const PUBLIC=c=>{ c.entity.publiclyTraded='Yes'; };
posRep('REP-13','a publicly traded entity adds an owner (REP-01)',BARE(PUBLIC),OWN1,m=>/Schedule 13D/.test(m[0].msg)&&/conflict/.test(m[0].msg));
posRep('REP-13','a publicly traded entity changes a parent',BARE(PUBLIC),ADD_PARENT_US);
negRep('REP-13','the entity is not publicly traded ("No")',BARE(c=>{ c.entity.publiclyTraded='No'; }),OWN1);
negRep('REP-13','publicly traded is not set',BARE(),OWN1);
negRep('REP-13','publicly traded and only a debt is added (no REP-01)',BARE(PUBLIC),ADD_DEBT_OP);
negRep('REP-13','publicly traded, no change',BARE(PUBLIC),'');
negRep('REP-13','an uncleared publicly traded entity adds an owner',BARE(wm(UNCL,PUBLIC)),OWN1);

/* ELIG-01 and ELIG-02: uncleared only, and only for an entity in process */
posRep('ELIG-01','an in-process entity: a 6% owner makes Q1 Yes',BARE(UNCL),OWN6,m=>/Q1 is Yes/.test(m[0].msg)&&/ineligible/.test(m[0].msg));
posRep('ELIG-01','an in-process entity: two items are Yes (a debt)',BARE(UNCL),ADD_DEBT_OP,m=>/are Yes/.test(m[0].msg));
posRep('ELIG-01','an in-process entity: an item already Yes in the baseline stays Yes (no change entered)',wm(BASE_OWN6,UNCL),'');
negRep('ELIG-01','an in-process entity: a 1% owner leaves every item No',BARE(UNCL),OWN1);
negRep('ELIG-01','an in-process entity: no change and every item No',BARE(UNCL),'');
negRep('ELIG-01','an uncleared entity not in process',BARE(c=>{ c.entity.clearance='uncleared'; c.entity.inProcess=false; }),OWN6);
negRep('ELIG-01','a cleared entity that is marked in process',BARE(c=>{ c.entity.inProcess=true; }),OWN6);
negRep('ELIG-01','an entity with no clearance status that is marked in process',BARE(c=>{ c.entity.clearance=''; c.entity.inProcess=true; }),OWN6);
posRep('ELIG-02','an in-process entity: a 6% owner changes Q1',BARE(UNCL),OWN6,m=>/changes Q1\./.test(m[0].msg)&&/do not cover/.test(m[0].msg));
negRep('ELIG-02','an in-process entity: a 1% owner changes no answer',BARE(UNCL),OWN1);
negRep('ELIG-02','an in-process entity: no change',BARE(UNCL),'');
negRep('ELIG-02','an in-process entity: an item already Yes in the baseline (no change)',wm(BASE_OWN6,UNCL),'');
negRep('ELIG-02','an uncleared entity not in process changes an answer',BARE(c=>{ c.entity.clearance='uncleared'; c.entity.inProcess=false; }),OWN6);
negRep('ELIG-02','a cleared entity in process changes an answer',BARE(c=>{ c.entity.inProcess=true; }),OWN6);
t('every REP and ELIG rule has a positive and a negative case above',()=>{ const missing=RT.filter(r=>/^(REP|ELIG)-/.test(r.id)&&!(POS.has(r.id)&&NEG.has(r.id))).map(r=>r.id); return !missing.length||missing; });

/* ═══════════════ T3 (build review 2026-12-13). Rules added or changed after the independent review: DATA-02, DATA-03, DATA-06, Q1-D4, Q1-05, Q4-D6, Q4-D7, Q4-01, Q4-03, Q4-02, SC-06, SC-08, SC-10 ═══════════════ */
H('T3. Build-review rules: each fires on its case and not on the clean fixture');
/* DATA-02 (m-3): an adoption date earlier than the baseline "as of" date is also an Error; a date equal to it is accepted. The clean fixture's baseline is as of 2026-01-15. */
pos('DATA-02','an adoption date one day before the baseline "as of" date (2026-01-14 against 2026-01-15, m-3)',c=>{ c.scenarios[0].adoption.date='2026-01-14'; });
neg('DATA-02','an adoption date equal to the baseline "as of" date (2026-01-15) is accepted',c=>{ c.scenarios[0].adoption.date='2026-01-15'; });
neg('DATA-02','an adoption date one day after the baseline "as of" date (2026-01-16)',c=>{ c.scenarios[0].adoption.date='2026-01-16'; });
neg('DATA-02','a blank baseline "as of" date: the adoption date is not compared',c=>{ c.baseline.asOf=''; c.scenarios[0].adoption.date='2020-01-01'; });
const adoptKeys=rec=>findings(rec).filter(x=>x.rule==='DATA-02').map(x=>x.key);
t('T4 DATA-02 boundary (m-3): 2026-01-14 is refused against an "as of" of 2026-01-15 (message names both dates), 2026-01-15 and 2026-01-16 are not', ()=>{
  const a=findings(fx(c=>{ c.scenarios[0].adoption.date='2026-01-14'; })).filter(x=>x.rule==='DATA-02'), b=adoptKeys(fx(c=>{ c.scenarios[0].adoption.date='2026-01-15'; })), d=adoptKeys(fx(c=>{ c.scenarios[0].adoption.date='2026-01-16'; }));
  return (a.length===1&&a[0].sev==='error'&&a[0].key==='DATA-02|adoption:sc1'&&/2026-01-14 is earlier than the baseline date 2026-01-15/.test(a[0].msg)&&!b.length&&!d.length)||{a,b,d}; });
t('DATA-02: a malformed baseline "as of" date is flagged on its own and the adoption date is not compared against it', ()=>{ const k=adoptKeys(fx(c=>{ c.baseline.asOf='15/01/2026'; c.scenarios[0].adoption.date='2020-01-01'; })); return (k.length===1&&k[0]==='DATA-02|baseline.asOf')||k; });
/* The DATA-02 test of the frozen snapshot's date moved to "T11. Re-check batch 3" below: since OD-18 the snapshot is read only when it passes the check, so a hand-made partial snapshot no longer stands in for one, and the case now runs on a real adoption. */

/* DATA-03 (M-6): direct holdings only. */
neg('DATA-03','an owner marked indirect is not added (70 indirect beside 40 direct equity; voting 20 + parent 60)',c=>{ c.baseline.owners[1].indirect=true; c.baseline.owners[1].pctEquity='70'; c.baseline.owners[1].pctVoting='70'; });
pos('DATA-03','an owner explicitly not indirect is added (equity 40 + 70)',c=>{ c.baseline.owners[1].indirect=false; c.baseline.owners[1].pctEquity='70'; });
const PARENTS2=lv=>c=>{ c.baseline.parents=[{id:'pa1',name:'Northwind Fictional Parent',country:'Ruritania',level:'Immediate',pctOfEntity:'60'},{id:'pa2',name:'Summit Fictional Parent',country:'Freedonia',level:lv,pctOfEntity:'60'}]; };
neg('DATA-03','an Ultimate parent is not added to the Immediate parent it controls through (voting 20 + 10 + 60)',PARENTS2('Ultimate'));
neg('DATA-03','an Intermediate parent is not added to the Immediate parent',PARENTS2('Intermediate'));
pos('DATA-03','a second Immediate parent is added (20 + 10 + 60 + 60)',PARENTS2('Immediate'));
pos('DATA-03','a parent with no level chosen is added (20 + 10 + 60 + 60)',PARENTS2(''));
const DIRECT2=(a,b)=>c=>{ c.baseline.parents=[]; c.baseline.owners=[{id:'o1',name:'Direct One Fictional',country:'Ruritania',pctEquity:a,pctVoting:a},{id:'o2',name:'Direct Two Fictional',country:'Freedonia',pctEquity:b,pctVoting:b}]; };
neg('DATA-03','T4 boundary: two direct owners at 60 + 40 total exactly 100',DIRECT2('60','40'));
pos('DATA-03','T4 boundary: two direct owners at 60 + 40.01 total 100.01',DIRECT2('60','40.01'));
const CHAIN_MUT=c=>{ c.baseline.owners=[{id:'o1',name:'Holdco A Fictional',country:'Ruritania',pctEquity:'100',pctVoting:'100'},{id:'o2',name:'Fund B Fictional',country:'Freedonia',pctEquity:'100',pctVoting:'100',indirect:true,via:'Holdco A Fictional'}];
  c.baseline.parents=[{id:'pa1',name:'Holdco A Fictional',level:'Immediate',country:'Ruritania',pctOfEntity:'100'},{id:'pa2',name:'Fund B Fictional',level:'Ultimate',country:'Freedonia',pctOfEntity:'100'}]; };
neg('DATA-03','T4: a two-tier chain (Immediate holder and Ultimate holder, each at 100 equity and 100 voting) is not counted twice',CHAIN_MUT);
t('T4 DATA-03: the two-tier chain at 100 and 100 has no Error finding at all (it is a valid baseline), where adding both tiers would have totalled 200', ()=>{ const e=errsOf(fx(CHAIN_MUT)); return !e.length||e; });

/* Q1-D4 (N-4, OD-15, I-10): a right that would reach 5% or more on exercise makes Q1 Yes, alone or in aggregate. */
pos('Q1-D4','one owner whose right would reach exactly 5 on exercise while the holding is 4',bm(c=>{ addO(c,{contingent:'Option',pctEquity:'4',pctOnExercise:'5'}); }),undefined,LEV2);
pos('Q1-D4','a right of 6 on exercise with no current holding recorded',bm(c=>{ addO(c,{contingent:'Option',pctOnExercise:'6'}); }),undefined,LEV2);
pos('Q1-D4','a right with no description whose percentage on exercise is 5',bm(c=>{ addO(c,{pctEquity:'1',pctOnExercise:'5'}); }),undefined,LEV2);
pos('Q1-D4','a foreign-controlled U.S. entity holding a right of 5 on exercise',bm(c=>{ addO(c,Object.assign({pctEquity:'1',pctOnExercise:'5'},US_FC)); }),undefined,LEV2);
pos('Q1-D4','an aggregate, same country: 1 now with a right of 3 on exercise, plus 2 (3 + 2 = 5)',bm(c=>{ addO(c,{pctEquity:'1',pctOnExercise:'3'}); addO(c,{pctEquity:'2'}); }),undefined,LEV2);
pos('Q1-D4','an aggregate by voting, same country: 1 with a right of 3, plus 2 (3 + 2 = 5)',bm(c=>{ addO(c,{pctVoting:'1',pctOnExercise:'3'}); addO(c,{pctVoting:'2'}); }),undefined,LEV2);
pos('Q1-D4','an aggregate across an affiliated group in different countries (3 on exercise + 2)',bm(c=>{ addO(c,{country:'Ruritania',pctEquity:'1',pctOnExercise:'3',affiliateGroup:'Grp X'}); addO(c,{country:'Freedonia',pctEquity:'2',affiliateGroup:'grp x'}); }),undefined,LEV2);
neg('Q1-D4','T4 boundary: a right of 4.99 on exercise',bm(c=>{ addO(c,{contingent:'Option',pctEquity:'1',pctOnExercise:'4.99'}); }));
neg('Q1-D4','T4 boundary, aggregate: 1 with a right of 2.99, plus 2 (4.99)',bm(c=>{ addO(c,{pctEquity:'1',pctOnExercise:'2.99'}); addO(c,{pctEquity:'2'}); }));
neg('Q1-D4','a U.S. owner with a right of 9 on exercise is not a foreign owner',bm(c=>{ addO(c,{country:'United States',pctEquity:'1',pctOnExercise:'9'}); }));
neg('Q1-D4','an owner already at 5 or more is decided by Q1-D1 (5 now, 9 on exercise)',bm(c=>{ addO(c,{pctEquity:'5',pctOnExercise:'9'}); }));
neg('Q1-D4','a right whose percentage on exercise is blank (that makes Q1 Undetermined instead)',bm(c=>{ addO(c,{contingent:'Option',pctEquity:'1'}); }));
neg('Q1-D4','a same-country group where no owner records a percentage on exercise (2 + 2)',bm(c=>{ addO(c,{pctEquity:'2'}); addO(c,{pctEquity:'2'}); }));
neg('Q1-D4','a group that Q1-D2 already decides (3 + 3 now, 4 on exercise): Q1-D4 stays silent',bm(c=>{ addO(c,{pctEquity:'3',pctOnExercise:'4'}); addO(c,{pctEquity:'3'}); }));
neg('Q1-D4','no owners at all',bm());
neg('Q1-D4','the clean fixture');
t('Q1-D4 reports one finding for a single right (keyed by the owner row) and one for an aggregate (keyed by the group), each saying the right is read as subscribing to that percentage (I-10)', ()=>{
  const a=findings(fx(bm(c=>{ addO(c,{id:'od4',name:'Gamma Warrant Holder',contingent:'Warrant',pctEquity:'1',pctOnExercise:'7'}); }))).filter(x=>x.rule==='Q1-D4');
  const b=findings(fx(bm(c=>{ addO(c,{pctEquity:'1',pctOnExercise:'3'}); addO(c,{pctEquity:'2'}); }))).filter(x=>x.rule==='Q1-D4');
  return (a.length===1&&a[0].key==='Q1-D4|od4'&&/Gamma Warrant Holder/.test(a[0].msg)&&/7%/.test(a[0].msg)&&/subscribing/.test(a[0].msg)&&b.length===1&&b[0].key==='Q1-D4|x:country:ruritania'&&/together/.test(b[0].msg))||{a,b}; });

/* Q1-05 (M-3): each foreign owner's citizenship or country is recorded. */
pos('Q1-05','a foreign owner with a blank country',bm(c=>{ addO(c,{country:'',pctEquity:'1'}); }),undefined,LEV2);
pos('Q1-05','a foreign-controlled owner with a blank controller country (DATA-04 also flags it)',bm(c=>{ addO(c,{country:'United States',foreignControlled:true,controllerCountry:'',pctEquity:'1'}); }),undefined,['DATA-04','LEV-02']);
neg('Q1-05','every foreign owner has a country (clean fixture)');
neg('Q1-05','no owners',bm());
neg('Q1-05','a foreign-controlled owner with its controller country named',bm(c=>{ addO(c,Object.assign({pctEquity:'1'},US_FC)); }));
neg('Q1-05','a foreign-controlled owner whose own country is blank but whose controller country is named',bm(c=>{ addO(c,{country:'',foreignControlled:true,controllerCountry:'Ruritania',pctEquity:'1'}); }));
t('Q1-05 is a warning (not an Error: a blank country that cannot change Q1 does not block adoption) and names the owner', ()=>{ const f=findings(fx(bm(c=>{ addO(c,{id:'ob5',name:'Nameless Holder Fictional',country:'',pctEquity:'1',pctVoting:'1'}); }))).filter(x=>x.rule==='Q1-05');
  const e=errsOf(fx(bm(c=>{ addO(c,{country:'',pctEquity:'1',pctVoting:'1'}); }))); return (f.length===1&&f[0].sev==='warn'&&f[0].key==='Q1-05|ob5'&&/Nameless Holder Fictional/.test(f[0].msg)&&!e.length)||{f,e}; });

/* Q4-D6 (N-1): retitled to match its trigger. Any person counts. */
pos('Q4-D6','an SMO who takes direction from a foreign person (any person counts, not only a manager)',bp(c=>{ addPer(c,{roles:R('smo'),reportsToForeign:true,reportsToParty:'Alpine Fictional Holdings',reportsToCountry:'Ruritania'}); }));

/* Q4-D7 (M-2, OD-13): a governing-body member appointed by a foreign person makes Q4 Yes. */
pos('Q4-D7','a director appointed by a foreign person',bmp(c=>{ addPer(c,{roles:R('director'),appointedByForeign:true,appointedBy:'Alpine Fictional Holdings',appointedByCountry:'Ruritania'}); }));
pos('Q4-D7','a person with several roles, one of them director, appointed by a foreign person',bmp(c=>{ addPer(c,{roles:R('director','officer'),appointedByForeign:true,appointedBy:'Alpine Fictional Holdings',appointedByCountry:'Ruritania'}); }));
neg('Q4-D7','a director not marked as appointed by a foreign person',bmp(c=>{ addPer(c,{roles:R('director'),appointedByForeign:false}); }));
/* OLD BEHAVIOUR CHANGED (re-check OD-16, DESIGN.md T3): the negative cases for an officer, a manager and a committee member (DQ-4) become positive ones, one for every management role. An observer only is still no case. */
[['director','a director'],['committee','a committee member'],['officer','an officer'],['manager','a manager'],['smo','an SMO'],['fso','an FSO'],['itpso','an ITPSO'],['otherKmp','other key management personnel']].forEach(([k,lab])=>{
  pos('Q4-D7',lab+' appointed by a foreign person (OD-16: every management role)',bmp(c=>{ addPer(c,{roles:R(k),appointedByForeign:true,appointedBy:'Alpine Fictional Holdings',appointedByCountry:'Ruritania'}); }));
  neg('Q4-D7',lab+' not marked as appointed by a foreign person',bmp(c=>{ addPer(c,{roles:R(k),appointedByForeign:false}); })); });
t('Q4-D7 (OD-16, R-10): the message names the position and says the foreign person can appoint or remove the person now (present power)', ()=>{
  const f=findings(fx(bmp(c=>{ addPer(c,{id:'pof',name:'Oli Officer',roles:R('officer','manager'),appointedByForeign:true,appointedBy:'Alpine Fictional Holdings'}); }))).filter(x=>x.rule==='Q4-D7');
  return (f.length===1&&/officer or executive/.test(f[0].msg)&&/manager/.test(f[0].msg)&&/can appoint or remove now/.test(f[0].msg)&&/whether or not it is exercised/.test(f[0].msg)&&!/\bwas appointed\b/.test(f[0].msg))||f; });
neg('Q4-D7','an observer appointed by a foreign person',bmp(c=>{ addPer(c,{roles:R('observer'),appointedByForeign:true}); }));
neg('Q4-D7','a person with no role ticked appointed by a foreign person',bmp(c=>{ addPer(c,{appointedByForeign:true}); }));
neg('Q4-D7','the clean fixture (no appointment recorded)');
t('Q4-D7 reports once per qualifying director, keyed by the row, and names the appointer', ()=>{ const f=findings(fx(bmp(c=>{ addPer(c,{id:'pdz',name:'Dee Director',roles:R('director'),appointedByForeign:true,appointedBy:'Alpine Fictional Holdings'}); addPer(c,{roles:R('director'),appointedByForeign:false}); }))).filter(x=>x.rule==='Q4-D7');
  return (f.length===1&&f[0].sev==='info'&&f[0].key==='Q4-D7|pdz'&&/Dee Director/.test(f[0].msg)&&/Alpine Fictional Holdings/.test(f[0].msg))||f; });

/* Q4-01 (M-2, OD-13): narrowed to the missing matching right, and other management positions. */
pos('Q4-01','an officer appointed by a foreign person and no matching right recorded (other management positions, DQ-4)',bmp(c=>{ addPer(c,{roles:R('officer'),appointedByForeign:true}); }));
pos('Q4-01','an observer only appointed by a foreign person and no matching right recorded (not a management position, so Q4-D7 stays silent while Q4-01 warns; OD-16)',bmp(c=>{ addPer(c,{roles:R('observer'),appointedByForeign:true}); }));
neg('Q4-01','an officer appointed by a foreign person and a foreign right to elect or appoint directors recorded',bmp(c=>{ addPer(c,{roles:R('officer'),appointedByForeign:true}); addR(c,{kind:'Elect or appoint directors'}); }));
neg('Q4-01','a manager appointed by a foreign person and a foreign right to appoint or remove officers or managers recorded',bmp(c=>{ addPer(c,{roles:R('manager'),appointedByForeign:true}); addR(c,{kind:'Appoint or remove officers or managers'}); }));
t('Q4-01 still fires when the only election right recorded is held by a U.S. holder (it is not a foreign right; DATA-04 flags the row)',()=>{ const r=fx(bmp(c=>{ addPer(c,{roles:R('director'),appointedByForeign:true}); addR(c,{kind:'Elect or appoint directors',country:'United States'}); })); return findings(r).some(x=>x.rule==='Q4-01')||'did not fire'; });

/* Q4-03 (m-5, OD-13): the foreign person behind a reporting line or a governing-body appointment is named, with its country. */
pos('Q4-03','a person who takes direction from a foreign person and no name is entered',bp(c=>{ addPer(c,{roles:R('manager'),reportsToForeign:true,reportsToParty:'',reportsToCountry:'Ruritania'}); }));
pos('Q4-03','a person who takes direction from a foreign person and no country is entered',bp(c=>{ addPer(c,{roles:R('manager'),reportsToForeign:true,reportsToParty:'Alpine Fictional Holdings',reportsToCountry:''}); }));
pos('Q4-03','a person who takes direction from a foreign person and neither is entered',bp(c=>{ addPer(c,{roles:R('manager'),reportsToForeign:true}); }));
pos('Q4-03','a director appointed by a foreign person and no appointer is named',bp(c=>{ addPer(c,{roles:R('director'),appointedByForeign:true,appointedBy:'',appointedByCountry:'Ruritania'}); }));
pos('Q4-03','a director appointed by a foreign person and no appointer country is entered',bp(c=>{ addPer(c,{roles:R('director'),appointedByForeign:true,appointedBy:'Alpine Fictional Holdings',appointedByCountry:''}); }));
neg('Q4-03','a reporting line with the foreign person named and its country entered',bp(c=>{ addPer(c,{roles:R('manager'),reportsToForeign:true,reportsToParty:'Alpine Fictional Holdings',reportsToCountry:'Ruritania'}); }));
neg('Q4-03','an appointment with the appointer named and its country entered',bp(c=>{ addPer(c,{roles:R('director'),appointedByForeign:true,appointedBy:'Alpine Fictional Holdings',appointedByCountry:'Ruritania'}); }));
neg('Q4-03','a person who does not report to a foreign person, with the fields blank',bp(c=>{ addPer(c,{roles:R('manager'),reportsToForeign:false}); }));
/* OLD BEHAVIOUR CHANGED (re-check OD-16, DESIGN.md T3): Q4-03 covers the same persons as Q4-D7, so an officer with the appointer blank now fires it, as a director does. An observer only is the negative case. */
[['officer','an officer'],['manager','a manager'],['committee','a committee member'],['smo','an SMO'],['fso','an FSO'],['itpso','an ITPSO'],['otherKmp','other key management personnel']].forEach(([k,lab])=>{
  pos('Q4-03',lab+' appointed by a foreign person and no appointer is named (OD-16)',bp(c=>{ addPer(c,{roles:R(k),appointedByForeign:true,appointedBy:'',appointedByCountry:'Ruritania'}); }));
  neg('Q4-03',lab+' appointed by a foreign person, the appointer named and its country entered',bp(c=>{ addPer(c,{roles:R(k),appointedByForeign:true,appointedBy:'Alpine Fictional Holdings',appointedByCountry:'Ruritania'}); })); });
pos('Q4-03','an officer appointed by a foreign person and no appointer country is entered (OD-16)',bp(c=>{ addPer(c,{roles:R('officer'),appointedByForeign:true,appointedBy:'Alpine Fictional Holdings',appointedByCountry:''}); }));
neg('Q4-03','an observer only appointed by a foreign person with the appointer blank (not a management position, OD-16)',bp(c=>{ addPer(c,{roles:R('observer'),appointedByForeign:true}); }));
t('Q4-03 (OD-16): the officer message names the position, and its key is "appoint:" and the row id', ()=>{
  const f=findings(fx(bp(c=>{ addPer(c,{id:'pq3',name:'Oli Officer',roles:R('officer'),appointedByForeign:true,appointedBy:'',appointedByCountry:''}); }))).filter(x=>x.rule==='Q4-03');
  return (f.length===1&&f[0].sev==='warn'&&f[0].key==='Q4-03|appoint:pq3'&&/officer or executive/.test(f[0].msg)&&/neither the appointer's name nor its country/.test(f[0].msg))||f; });
neg('Q4-03','the clean fixture');
t('Q4-03 is a warning, keyed "report:" and "appoint:" by the row, and says which of the name and the country is missing', ()=>{
  const f=findings(fx(bp(c=>{ addPer(c,{id:'pq1',name:'Rae Report',roles:R('manager'),reportsToForeign:true,reportsToParty:'',reportsToCountry:''}); addPer(c,{id:'pq2',name:'Dee Director',roles:R('director'),appointedByForeign:true,appointedBy:'Alpine Fictional Holdings',appointedByCountry:''}); }))).filter(x=>x.rule==='Q4-03');
  return (f.length===2&&f.every(x=>x.sev==='warn')&&f[0].key==='Q4-03|report:pq1'&&/neither that person's name nor its country/.test(f[0].msg)&&f[1].key==='Q4-03|appoint:pq2'&&/the appointer's country is/.test(f[1].msg))||f; });
t('no Error rule fires for Q4-03, Q4-01, Q1-05 or DATA-06 on their own cases (they are warnings and do not block adoption)', ()=>{
  const e=[errsOf(fx(bp(c=>{ addPer(c,{roles:R('manager'),reportsToForeign:true}); }))), errsOf(fx(bmp(c=>{ addPer(c,{roles:R('officer'),appointedByForeign:true}); }))), errsOf(fx(bm(c=>{ addO(c,{country:'',pctEquity:'1',pctVoting:'1'}); }))), errsOf(fx(PN))]; return e.every(x=>!x.length)||e; });

/* Q4-02 (review N-8): its positive and negative cases run here through the scenario context, so it is no longer on the deferred list. */
const WOP=(fields,extra)=>({id:'w1',list:'rights',op:'update',rowId:'rtw',fields:fields});
const rtwRec=(m)=>fx(bm(c=>{ addR(c,{id:'rtw',holder:'Waiver Holder Fictional',kind:'Veto or consent over decisions'}); if(m) m(c); }));
POS.add('Q4-02'); NEG.add('Q4-02');
t('Q4-02 fires: a scenario update sets a foreign right as waived (one warning, naming the holder)', ()=>{ const f=findCtx(rtwRec(),{scenario:{ops:[WOP({waived:true})]}}).filter(x=>x.rule==='Q4-02'); return (f.length===1&&f[0].sev==='warn'&&/Waiver Holder Fictional/.test(f[0].msg)&&/still counts/.test(f[0].msg))||f; });
t('Q4-02 fires: a scenario adds a foreign right that is already waived', ()=>{ const f=findCtx(fx(bm()),{scenario:{ops:[{id:'w2',list:'rights',op:'add',row:{holder:'Added Holder Fictional',country:'Ruritania',kind:'Veto or consent over decisions',waived:true}}]}}).filter(x=>x.rule==='Q4-02'); return f.length===1||f; });
t('Q4-02 does not fire: no scenario context (a baseline evaluation)', ()=>!findCtx(rtwRec(c=>{ c.baseline.rights[0].waived=true; }),undefined).some(x=>x.rule==='Q4-02')||'fired');
t('Q4-02 does not fire: the scenario sets waived to false', ()=>!findCtx(rtwRec(),{scenario:{ops:[WOP({waived:false})]}}).some(x=>x.rule==='Q4-02')||'fired');
t('Q4-02 does not fire: the scenario edits another field of the right', ()=>!findCtx(rtwRec(),{scenario:{ops:[WOP({decisions:'annual budget'})]}}).some(x=>x.rule==='Q4-02')||'fired');
t('Q4-02 does not fire: the waived right belongs to a U.S. holder', ()=>!findCtx(rtwRec(c=>{ c.baseline.rights[0].country='United States'; }),{scenario:{ops:[WOP({waived:true})]}}).some(x=>x.rule==='Q4-02')||'fired');

/* The built text of every rule equals docs/design/rules.md (title, why, reference), so a wording change on either side is caught. */
const MD_FULL=(()=>{ const rows={}; fs.readFileSync(path.join(HERE,'..','docs','design','rules.md'),'utf8').split(/\r?\n/).forEach(l=>{ const m=l.match(/^\|\s*([A-Z0-9]+-[A-Z0-9]+)\s*\|\s*(Error|Warning|Note)\s*\|/); if(!m) return; const c=l.split('|').map(x=>x.trim()); c.shift(); c.pop(); rows[m[1]]={sev:c[1],title:c[2],fires:c[3],why:c[4],ref:c[5],cells:c.length}; }); return rows; })();
t('docs/design/rules.md rows have seven cells (id, severity, title, trigger, why, reference) and the build review rules are marked in their trigger', ()=>{
  const bad=Object.keys(MD_FULL).filter(k=>MD_FULL[k].cells!==6); const changed=['DATA-02','DATA-03','DATA-06','Q1-D4','Q1-03','Q1-05','Q4-D6','Q4-D7','Q4-01','Q4-03','SC-06','SC-08','SC-10'].filter(k=>!/Build review 2026-12-13/.test((MD_FULL[k]||{}).fires||'')); return (!bad.length&&!changed.length&&Object.keys(MD_FULL).length===106)||{bad,changed,n:Object.keys(MD_FULL).length}; });
t('the build review rules (DATA-02, DATA-03, DATA-06, Q1-D4, Q1-03, Q1-05, Q4-D6, Q4-D7, Q4-01, Q4-03, SC-06, SC-08, SC-10) carry the title, why and reference of rules.md verbatim', ()=>{
  const bad=['DATA-02','DATA-03','DATA-06','Q1-D4','Q1-03','Q1-05','Q4-D6','Q4-D7','Q4-01','Q4-03','SC-06','SC-08','SC-10'].map(id=>{ const b=RT.find(r=>r.id===id), m=MD_FULL[id]; return (b&&m&&b.title===m.title&&b.why===m.why&&b.ref===m.ref)?null:{id,built:b&&[b.title,b.why,b.ref],md:m&&[m.title,m.why,m.ref]}; }).filter(Boolean); return !bad.length||bad; });
t('the build has 106 rules: 26 errors, 28 warnings and 52 notes, of which 24 are derivations (DESIGN.md section 4; re-check 2026-12-13 adds ADP-06 and DATA-07)', ()=>{ const n=k=>RT.filter(r=>r.sev===k).length; const d=PR.J('RULES.filter(function(r){return !!r.item;}).length'); return (RT.length===106&&n('error')===26&&n('warn')===28&&n('info')===52&&d===24)||{total:RT.length,e:n('error'),w:n('warn'),i:n('info'),d}; });


/* SC-06 (M-4), SC-08 (OD-15) and SC-10 (M-1, OD-14), through the scenario context. */
const OBS_FOREIGN=c=>{ c.baseline.people.push({id:'pobs',name:'Obie Observer',citizenship:'US',residesUS:'Yes',roles:{observer:true},foreignRole:'Adviser to a foreign fund',foreignRoleParty:'Gamma Fund'}); };
/* CHANGED ON PURPOSE (re-check OD-17, DESIGN.md 6.1 SC-3 row): the observer's foreignRole now also contradicts the SC-3 No, so SC-10 accompanies SC-06 here (allowed by name); the second case asserts it does. */
posS('SC-06','SC-6 is Yes and the only foreign position is held by an observer-only person (Q8 stays No; build review M-4; SC-10 for the observer\'s SC-3 No is the expected companion, OD-17)',OBS_FOREIGN,scAns('SC-6'),{allow:['SC-10']});
t('SC-06 / SC-10 (OD-17): in that same case the one other finding is SC-10 keyed to SC-3, and nothing else fires',()=>{ const f=scRun(OBS_FOREIGN,scAns('SC-6')).filter(x=>x.rule!=='SC-06'); return (f.length===1&&f[0].rule==='SC-10'&&f[0].key==='SC-10|SC-3')||f; });
posS('SC-06','SC-6 is Yes and a person with no role ticked has a foreign role (not in a management position)',c=>{ c.baseline.people.push({id:'pnr',name:'No Role Person',citizenship:'US',residesUS:'Yes',roles:{},foreignRole:'Consultant to a foreign company'}); },scAns('SC-6'));
negS('SC-06','SC-6 is Yes and a manager holds a position with a foreign person (Q8-D1 fires)',c=>{ c.baseline.people.push({id:'pmg',name:'Mia Manager',citizenship:'US',residesUS:'Yes',roles:{manager:true},foreignRole:'Director of a foreign subsidiary'}); },scAns('SC-6'));
negS('SC-06','SC-6 is Yes and the scenario adds a person who reports to a foreign person (Q4-D6 fires)',NOMUT,scAns('SC-6'),{pre:addOp('people',{name:'Rae Report',citizenship:'US',roles:{manager:true},reportsToForeign:true})});
posS('SC-08','SC-8 is Yes and a debt is neither convertible nor has a conversion percentage',c=>{ addD(c,{convertible:false}); },scAns('SC-8'));
negS('SC-08','SC-8 is Yes and an owner records only a percentage on exercise (OD-15)',c=>{ c.baseline.owners[0].pctOnExercise='3'; },scAns('SC-8'));
negS('SC-08','SC-8 is Yes and a debt records only a conversion percentage (OD-15)',c=>{ addD(c,{conversionPct:'2'}); },scAns('SC-8'));

/* SC-10: one rule, five record tests (DESIGN.md 6.1). Each case answers all eight No (noted, confirmed) against a record that contradicts that one answer. */
const SC10_CASES=[
  ['SC-1','a side letter',c=>{ addAr(c,{kind:'Side letter'}); }],
  ['SC-1','an understanding',c=>{ addAr(c,{kind:'Understanding'}); }],
  ['SC-1','an arrangement held orally',c=>{ addAr(c,{kind:'Contract',form:'Oral'}); }],
  ['SC-1','a foreign right held under an informal or oral understanding',c=>{ addR(c,{kind:'Information right',basis:'Informal or oral understanding'}); }],
  ['SC-2','a foreign veto or consent right',c=>{ addR(c,VETO); }],
  ['SC-2','a waived foreign veto right (a waived right still counts, OD-5)',c=>{ addR(c,Object.assign({waived:true},VETO)); }],
  ['SC-3','an observer with a position with a foreign person (foreignRole filled; OD-17)',c=>{ addPer(c,{roles:R('observer'),foreignRole:'Adviser to a foreign fund'}); }],
  ['SC-3','an observer who represents a named foreign person (foreignRoleParty filled; OD-17)',c=>{ addPer(c,{roles:R('observer'),foreignRoleParty:'Gamma Fund'}); }],
  ['SC-3','an observer whom a foreign person can appoint or remove (appointedByForeign; OD-17)',c=>{ addPer(c,{roles:R('observer'),appointedByForeign:true}); }],
  ['SC-3','a foreign-citizen observer who also has a tie (foreignRole filled; OD-17)',c=>{ addPer(c,{citizenship:'Ruritania',roles:R('observer','director'),foreignRole:'Adviser to a foreign fund'}); }],
  ['SC-4','an owner held by a nominee that names its beneficial owner',OWN_NOM],
  ['SC-4','an owner held by a nominee that names none',c=>{ c.baseline.owners[0].nominee=true; c.baseline.owners[0].beneficialOwner=''; }],
  ['SC-6','a person who reports to a foreign person',c=>{ c.baseline.people[0].reportsToForeign=true; }],
  ['SC-8','an owner with a described contingent right',c=>{ c.baseline.owners[0].contingent='Option to subscribe for further shares'; }],
  ['SC-8','an owner with only a percentage on exercise',c=>{ c.baseline.owners[0].pctOnExercise='2'; }],
  ['SC-8','a convertible debt',c=>{ addD(c,{convertible:true}); }],
  ['SC-8','a debt with only a conversion percentage',c=>{ addD(c,{conversionPct:'1'}); }]
];
SC10_CASES.forEach(([q,what,m])=>{
  posS('SC-10',q+' is answered No and the record shows '+what+' (the one finding is SC-10, keyed by the question)',m,SC_NO);
  t('SC-10 '+q+' with '+what+': one finding keyed "SC-10|'+q+'", naming the question and the rows that show it',()=>{ const f=scRun(m,SC_NO).filter(x=>x.rule==='SC-10'); return (f.length===1&&f[0].key==='SC-10|'+q&&f[0].msg.startsWith(q+' is answered No, and the record shows ')&&/\(.+\)/.test(f[0].msg)&&f[0].go==='sc-q-'+q)||f; });
});
negS('SC-10','every answer is No and the record contradicts none (clean fixture)',NOMUT,SC_NO);
negS('SC-10','SC-1 is No and the only arrangement is a written contract (Contract, Written): not one of the forms SC-1 names',c=>{ addAr(c,{kind:'Contract',form:'Written'}); },SC_NO);
negS('SC-10','SC-2 is No and the only right is an observer right',c=>{ addR(c,OBS); },SC_NO);
negS('SC-10','SC-2 is No and the veto right belongs to a U.S. holder',c=>{ addR(c,Object.assign({country:'United States'},VETO)); },SC_NO);
negS('SC-10','SC-4 is No and no owner is a nominee (a foreign right to elect directors does not show one)',c=>{ addR(c,{kind:'Elect or appoint directors'}); },SC_NO);
negS('SC-10','SC-6 is No and a manager holds a position with a foreign person (that is Q8, not a reporting line)',c=>{ c.baseline.people[0].foreignRole='Officer of the foreign parent'; },SC_NO);
negS('SC-10','SC-8 is No and a debt has neither a conversion right nor a percentage',c=>{ addD(c,{}); },SC_NO);
/* RETITLED (re-check OD-17): SC-3 now has a record test, so only SC-5 and SC-7 are "no test"; the mutation is unchanged and still leaves every No standing, because an L2 observer right alone is not one of the four ties (DQ-9). */
negS('SC-10','SC-5 and SC-7 have no record test and an L2 observer right alone is not a tie for SC-3 (DQ-9): an observer right, a foreign debt and an other factor leave their No answers standing',c=>{ addR(c,OBS); addD(c,{}); addOf(c); },SC_NO);
negS('SC-10','SC-3 is No and the observer is a non-U.S. citizen with no tie (citizenship alone is not used; DQ-9, OD-17)',c=>{ addPer(c,{citizenship:'Ruritania',roles:R('observer')}); },SC_NO);
negS('SC-10','SC-3 is No and the observer is a U.S. citizen with no tie and an L2 observer right is recorded (OD-17)',c=>{ addPer(c,{roles:R('observer')}); addR(c,OBS); },SC_NO);
negS('SC-10','SC-3 is No and a tie is blank spaces only (foreignRole "   ", foreignRoleParty "  ", appointedByForeign false, reportsToForeign false)',c=>{ addPer(c,{roles:R('observer'),foreignRole:'   ',foreignRoleParty:'  ',appointedByForeign:false,reportsToForeign:false}); },SC_NO);
negS('SC-10','SC-3 is No and a manager (not an observer) has foreignRole filled: that is Q8, not an observer (OD-17)',c=>{ addPer(c,{roles:R('manager'),foreignRole:'Director of a foreign subsidiary'}); },SC_NO);
negS('SC-10','SC-3 is No and the tied observer is removed by the scenario (the record test reads the scenario state)',c=>{ addPer(c,{id:'pobs3',roles:R('observer'),foreignRole:'Adviser to a foreign fund'}); },SC_NO,{pre:'AO({op:"remove",list:"people",rowId:"pobs3"});'});
negS('SC-10','SC-3 is Yes and the observer has a tie (a Yes is not a No)',c=>{ addPer(c,{roles:R('observer'),foreignRole:'Adviser to a foreign fund'}); addR(c,OBS); addOf(c); },scAns('SC-3'));
t('SC-10 (OD-17): an observer who reports to a foreign person contradicts the SC-3 No, and that same flag is also the SC-6 record test, so SC-10 is reported for SC-3 and for SC-6, in question order',()=>{
  const f=scRun(c=>{ addPer(c,{roles:R('observer'),reportsToForeign:true,reportsToParty:'Gamma Fund',reportsToCountry:'Ruritania'}); },SC_NO).filter(x=>x.rule==='SC-10'); return JSON.stringify(f.map(x=>x.key))==='["SC-10|SC-3","SC-10|SC-6"]'||f; });
t('SC-10 (OD-17): the SC-3 message names the observer, says what the record shows and which way it counts, and does not say which answer to give',()=>{
  const f=scRun(c=>{ addPer(c,{name:'Obie Observer',roles:R('observer'),foreignRole:'Adviser to a foreign fund'}); },SC_NO).filter(x=>x.rule==='SC-10');
  return (f.length===1&&/^SC-3 is answered No, and the record shows an observer tied to a foreign person/.test(f[0].msg)&&/Obie Observer/.test(f[0].msg)&&/counts as Yes for the outcome/.test(f[0].msg)&&!/\b(you should|you must|please|change the answer|set it to|enter a|untick)\b/i.test(f[0].msg))||f; });
negS('SC-10','the record contradicts SC-2 but the answer is Yes (a Yes is not a No; SC-02 is satisfied)',c=>{ addR(c,VETO); },scAns('SC-2'));
negS('SC-10','the record contradicts SC-2 but the answer is Unsure (SC-09 asks for a decision instead)',c=>{ addR(c,VETO); },scAns('SC-2','unsure'));
negS('SC-10','the record contradicts SC-2 but the check is not confirmed (an answer that does not count is not read)',c=>{ addR(c,VETO); },SC_NO,{conf:false});
negS('SC-10','the record contradicts SC-2 but the check is stale (the answers were given for an earlier version)',c=>{ addR(c,VETO); },SC_NO,{post:addOp('debts',{creditor:'X',country:'Freedonia'})});
t('SC-10 reports one finding for each contradicted question, in question order, and says what the record shows without saying which answer to give', ()=>{
  const f=scRun(c=>{ addAr(c,{kind:'Side letter'}); addR(c,VETO); OWN_NOM(c); },SC_NO).filter(x=>x.rule==='SC-10');
  const bad=f.filter(x=>/\b(you should|you must|please|change the|should be changed|change the answer|set it to|enter a|remove the|untick)\b/i.test(x.msg));
  return (JSON.stringify(f.map(x=>x.key))==='["SC-10|SC-1","SC-10|SC-2","SC-10|SC-4"]'&&!bad.length&&f.every(x=>/The record decides/.test(x.msg)&&/counts as Yes for the outcome/.test(x.msg)))||{keys:f.map(x=>x.key),bad}; });


/* Deferred coverage (explicit, named, checked) */
t('DEFERRED_COVERAGE lists only real rules, each with a slice, and none that already has both cases', ()=>{
  const ids=Object.keys(DEFERRED_COVERAGE); const unreal=ids.filter(i=>!RT.some(r=>r.id===i)); const noSlice=ids.filter(i=>!/^S\d+\b/.test(DEFERRED_COVERAGE[i]));
  const both=ids.filter(i=>POS.has(i)&&NEG.has(i)); return (!unreal.length&&!noSlice.length&&!both.length)||{unreal,noSlice,both}; });

t('every built rule (all families) has at least one positive and one negative case, or is on the named deferred list', ()=>{
  const missing=RT.filter(r=>!(POS.has(r.id)&&NEG.has(r.id))&&!Object.prototype.hasOwnProperty.call(DEFERRED_COVERAGE,r.id)).map(r=>r.id); return !missing.length||missing; });
t('no S3 rule throws on unreadable numbers (no exception findings)', ()=>{ const f=findings(fx(bm(c=>{ addO(c,{pctEquity:'x'}); addP(c,{pctOfEntity:'y'}); addA(c,{pctOwned:'z'}); }))).filter(x=>/exception$/.test(x.key)); return !f.length||f; });

/* ═══════════════ T4 (S3). Boundaries: Q1, Q2, Q4-D4 through the evaluation ═══════════════ */
H('T4. Boundaries and the item answers for Q1, Q2 and Q4-D4');
const CONF={L1:true,L5:true};
/* Every area Q4 depends on. L7 has no screen until S5, so it is confirmed through setComplete (the API) or the record. */
const ALLC={L1:true,L2:true,L3:true,L5:true,L7:true};
/* An evaluation of a bare record with the given confirmations, returning each item's answer. */
const evRec=(mut,cmp)=>fx(bm(c=>{ c.baseline.complete=Object.assign({},cmp||CONF); if(mut) mut(c); }));
const evalOf=rec=>PR.J('(function(){ const e=evaluateBaseline(normalizeRecord('+JSON.stringify(rec)+')); const a={}; ITEM_KEYS.forEach(function(k){a[k]=e.items[k].answer;}); return {a:a,items:e.items}; })()');
const ans=(mut,cmp)=>evalOf(evRec(mut,cmp)).a;
['pctEquity','pctVoting','pctClassMax','pctCommitment'].forEach(k=>{
  t('Q1 boundary in '+k+': 4.99 is No and 5 is Yes (confirmed areas)', ()=>{ const a=ans(c=>{ addO(c,{[k]:'4.99'}); })['1'], b=ans(c=>{ addO(c,{[k]:'5'}); })['1']; return (a==='no'&&b==='yes')||{a,b}; }); });
t('Q1 boundary: 5.01 is Yes and 0 is No', ()=>{ const a=ans(c=>{ addO(c,{pctEquity:'5.01'}); })['1'], b=ans(c=>{ addO(c,{pctEquity:'0'}); })['1']; return (a==='yes'&&b==='no')||{a,b}; });
t('Q1 boundary also holds for the aggregate: same country 2.5 + 2.49 is No, 2.5 + 2.5 is Yes', ()=>{
  const a=ans(c=>{ addO(c,{pctEquity:'2.5'}); addO(c,{pctEquity:'2.49'}); })['1'], b=ans(c=>{ addO(c,{pctEquity:'2.5'}); addO(c,{pctEquity:'2.5'}); })['1']; return (a==='no'&&b==='yes')||{a,b}; });
t('Q1 same country adds together; different countries do not', ()=>{
  const a=ans(c=>{ addO(c,{country:'Ruritania',pctEquity:'3'}); addO(c,{country:'Freedonia',pctEquity:'3'}); })['1'], b=ans(c=>{ addO(c,{country:'Ruritania',pctEquity:'3'}); addO(c,{country:'Ruritania',pctEquity:'3'}); })['1']; return (a==='no'&&b==='yes')||{a,b}; });
t('Q1 an affiliated group across countries adds together (2.5 + 2.5 is Yes; 2.5 + 2.49 is No)', ()=>{
  const g=(x,y)=>ans(c=>{ addO(c,{country:'Ruritania',pctEquity:x,affiliateGroup:'G1'}); addO(c,{country:'Freedonia',pctEquity:y,affiliateGroup:'G1'}); })['1']; const a=g('2.5','2.5'), b=g('2.5','2.49'); return (a==='yes'&&b==='no')||{a,b}; });
t('Q1 dual national: "US/Ruritania" at 40 is not a foreign owner, so Q1 is No', ()=>ans(c=>{ addO(c,{country:'US/Ruritania',pctEquity:'40'}); })['1']==='no'||'not No');
t('Q1 a U.S. owner at 40 is not counted', ()=>ans(c=>{ addO(c,{country:'United States',pctEquity:'40'}); })['1']==='no'||'not No');
t('Q1 a foreign-controlled U.S. entity at 6 is a foreign person: Q1 is Yes; at 4.99 it is No', ()=>{
  const f=p=>ans(c=>{ addO(c,Object.assign({pctEquity:p},US_FC)); })['1']; const a=f('6'), b=f('4.99'); return (a==='yes'&&b==='no')||{a,b}; });
t('Q1 a foreign-controlled U.S. entity adds to its controller\'s country (3 + 3)', ()=>ans(c=>{ addO(c,Object.assign({pctEquity:'3'},US_FC)); addO(c,{country:'Ruritania',pctEquity:'3'}); })['1']==='yes'||'not Yes');
t('Q1 a foreign parent not recorded as an owner makes Q1 Yes; a U.S. parent does not', ()=>{
  const a=ans(c=>{ addP(c,{pctOfEntity:'60'}); })['1'], b=ans(c=>{ addP(c,{country:'United States',pctOfEntity:'60'}); })['1']; return (a==='yes'&&b==='no')||{a,b}; });
t('Q2 boundary: 9.99 is No and 10 is Yes (foreign-organized affiliate, confirmed)', ()=>{ const a=ans(c=>{ addA(c,{pctOwned:'9.99'}); })['2'], b=ans(c=>{ addA(c,{pctOwned:'10'}); })['2']; return (a==='no'&&b==='yes')||{a,b}; });
t('Q2 boundary: 10.01 is Yes and 0 is No', ()=>{ const a=ans(c=>{ addA(c,{pctOwned:'10.01'}); })['2'], b=ans(c=>{ addA(c,{pctOwned:'0'}); })['2']; return (a==='yes'&&b==='no')||{a,b}; });
t('Q2 a U.S.-organized affiliate, even foreign-controlled and wholly owned, is not a foreign interest: Q2 is No', ()=>{
  const a=ans(c=>{ addA(c,Object.assign({pctOwned:'100'},US_FC)); })['2'], b=ans(c=>{ addA(c,{country:'United States',pctOwned:'100'}); })['2']; return (a==='no'&&b==='no')||{a,b}; });
t('Q2 a foreign-organized affiliate at 100 is Yes', ()=>ans(c=>{ addA(c,{pctOwned:'100'}); })['2']==='yes'||'not Yes');
t('Q4-D4 boundary: exactly 50 of the vote does not make Q4 Yes (all five areas confirmed: No); 50.01 does', ()=>{
  const a=ans(c=>{ addO(c,{pctVoting:'50'}); },ALLC)['4'], b=ans(c=>{ addO(c,{pctVoting:'50.01'}); },ALLC)['4']; return (a==='no'&&b==='yes')||{a,b}; });
t('Q4-D4 a foreign-controlled U.S. entity at 50.01 makes Q4 Yes; at 50 it does not', ()=>{
  const f=p=>ans(c=>{ addO(c,Object.assign({pctVoting:p},US_FC)); },ALLC)['4']; const a=f('50.01'), b=f('50'); return (a==='yes'&&b==='no')||{a,b}; });
t('Q4-D4 an affiliated group at 50.01 makes Q4 Yes; same country alone does not aggregate the vote', ()=>{
  const a=ans(c=>{ addO(c,{country:'Ruritania',pctVoting:'30',affiliateGroup:'G2'}); addO(c,{country:'Freedonia',pctVoting:'20.01',affiliateGroup:'G2'}); },ALLC)['4'];
  const b=ans(c=>{ addO(c,{pctVoting:'30'}); addO(c,{pctVoting:'30'}); },ALLC)['4']; return (a==='yes'&&b==='no')||{a,b}; });
t('Q4-D4 a foreign parent makes Q4 Yes; a U.S. parent does not', ()=>{
  const a=ans(c=>{ addP(c,{pctOfEntity:'60'}); },ALLC)['4'], b=ans(c=>{ addP(c,{country:'United States',pctOfEntity:'60'}); },ALLC)['4']; return (a==='yes'&&b==='no')||{a,b}; });
t('Q4-D4 board seats: 3 of 5 foreign appointments adds the Q4-D4 reason; exactly half does not (Q4 is Yes either way, through Q4-D1)', ()=>{
  const f=n=>{ const e=evalOf(evRec(c=>{ c.baseline.board={votingSeats:'5'}; addR(c,{kind:'Elect or appoint directors',seats:n}); },ALLC)).items['4']; return {ans:e.answer,rules:e.reasons.map(x=>x.rule)}; };
  const a=f('3'), b=f('2.5'); return (a.ans==='yes'&&b.ans==='yes'&&a.rules.includes('Q4-D4')&&!b.rules.includes('Q4-D4')&&a.rules.includes('Q4-D1')&&b.rules.includes('Q4-D1'))||{a,b}; });
t('Q4 Yes reasons name Q4-D4; Q1 and Q2 reasons name their derivation rules', ()=>{
  const e=evalOf(evRec(c=>{ addO(c,{pctEquity:'6',pctVoting:'55'}); addA(c,{pctOwned:'12'}); })).items;
  const ids=k=>e[k].reasons.map(x=>x.rule); return (JSON.stringify(ids('1'))==='["Q1-D1"]'&&JSON.stringify(ids('2'))==='["Q2-D1"]'&&JSON.stringify(ids('4'))==='["Q4-D4"]'&&e['1'].reasons[0].msg.length>10)||{q1:ids('1'),q2:ids('2'),q4:ids('4')}; });

/* ═══════════════ T4 (build review 2026-12-13): Q1-D4, the blank owner country and Q4-D7 at their boundaries ═══════════════ */
H('T4. Build review boundaries: Q1-D4 (single and aggregate), the blank owner country worst case, Q4-D7');
const q1e=(mut,cmp)=>evalOf(evRec(mut,cmp)).items['1'];
const rulesOf=e=>e.reasons.map(x=>x.rule);
t('Q1-D4 boundary, single right: 4.99 on exercise is No and 5 is Yes, and the Yes is named by Q1-D4 alone', ()=>{
  const a=q1e(c=>{ addO(c,{contingent:'Option',pctEquity:'1',pctOnExercise:'4.99'}); }), b=q1e(c=>{ addO(c,{contingent:'Option',pctEquity:'1',pctOnExercise:'5'}); });
  return (a.answer==='no'&&b.answer==='yes'&&JSON.stringify(rulesOf(b))==='["Q1-D4"]'&&/on exercise/.test(b.reasons[0].msg))||{a:a.answer,b:b.answer,r:rulesOf(b)}; });
t('Q1-D4 boundary, aggregate (same country): 1 + 2 with a right of 2.99 on exercise (4.99) is No; with 3 (5) it is Yes through Q1-D4 alone', ()=>{
  const f=x=>q1e(c=>{ addO(c,{pctEquity:'1',pctOnExercise:x}); addO(c,{pctEquity:'2'}); }); const a=f('2.99'), b=f('3');
  return (a.answer==='no'&&b.answer==='yes'&&JSON.stringify(rulesOf(b))==='["Q1-D4"]'&&/together/.test(b.reasons[0].msg))||{a:a.answer,b:b.answer,r:rulesOf(b)}; });
t('Q1-D4 boundary, aggregate (affiliated group across countries): 1 + 2 with a right of 2.99 is No; 3 is Yes', ()=>{
  const f=x=>q1e(c=>{ addO(c,{country:'Ruritania',pctEquity:'1',pctOnExercise:x,affiliateGroup:'G7'}); addO(c,{country:'Freedonia',pctEquity:'2',affiliateGroup:'G7'}); }); const a=f('2.99'), b=f('3'); return (a.answer==='no'&&b.answer==='yes'&&rulesOf(b)[0]==='Q1-D4')||{a:a.answer,b:b.answer}; });
t('Q1-D4 an owner counts at the larger of its present figure and its figure on exercise: 4 now with a right of 3 is 4, so 4 + 0.99 is No and 4 + 1 is Yes through Q1-D2 (the present figures alone reach 5)', ()=>{
  const f=y=>q1e(c=>{ addO(c,{pctEquity:'4',pctOnExercise:'3'}); addO(c,{pctEquity:y}); }); const a=f('0.99'), b=f('1'); return (a.answer==='no'&&b.answer==='yes'&&JSON.stringify(rulesOf(b))==='["Q1-D2"]')||{a:a.answer,b:b.answer,r:rulesOf(b)}; });
t('Q1-D4 never counts a U.S. owner: a right of 9 on exercise held by a U.S. owner leaves Q1 No', ()=>q1e(c=>{ addO(c,{country:'United States',pctEquity:'1',pctOnExercise:'9'}); }).answer==='no'||'not No');
t('Q1-D4 blank percentage on exercise: a contingent right with the percentage blank (or only spaces, or unreadable) makes Q1 Undetermined, never No, and names the owner; a percentage entered determines it', ()=>{
  const g=x=>q1e(c=>{ addO(c,{name:'Gamma Warrant Holder',contingent:'Warrant to buy shares',pctEquity:'1',pctOnExercise:x}); });
  const a=g(''), b=g('   '), d=g('lots'), e=g('2'), h=q1e(c=>{ addO(c,{pctEquity:'1'}); });
  const named=a.causes.some(x=>x.kind==='blank'&&/Gamma Warrant Holder/.test(x.msg)&&/Warrant to buy shares/.test(x.msg));
  return (a.answer==='undetermined'&&b.answer==='undetermined'&&d.answer==='undetermined'&&named&&e.answer==='no'&&h.answer==='no')||{a:a.answer,b:b.answer,d:d.answer,e:e.answer,h:h.answer,causes:a.causes}; });
t('Q1-D4 Yes wins over the blank percentage on exercise: a right with no percentage beside an owner at 6 is Yes', ()=>{ const e=q1e(c=>{ addO(c,{contingent:'Warrant',pctEquity:'1'}); addO(c,{pctEquity:'6'}); }); return (e.answer==='yes'&&!e.causes.length)||e; });
t('Q1-D4 depends on the areas: with L1 unconfirmed the same right of 4.99 is Undetermined (never No), with a right of 5 it is Yes', ()=>{
  const a=q1e(c=>{ addO(c,{contingent:'Option',pctEquity:'1',pctOnExercise:'4.99'}); },{L5:true}), b=q1e(c=>{ addO(c,{contingent:'Option',pctEquity:'1',pctOnExercise:'5'}); },{L5:true}); return (a.answer==='undetermined'&&b.answer==='yes')||{a:a.answer,b:b.answer}; });
/* The blank owner country (3.2, M-3): the largest same-country total any assignment of the blank countries could give, equity and voting each on its own. */
const bc=(blankFig,otherFig,k)=>q1e(c=>{ addO(c,{country:'',[k||'pctEquity']:blankFig}); addO(c,{country:'Ruritania',[k||'pctEquity']:otherFig}); });
t('Q1 blank owner country (equity): a blank owner at 4 beside a Ruritania owner at 0.99 (4.99) is No; at 1 (5) it is Undetermined, with a blank cause naming the owner and "5% or more"', ()=>{
  const a=bc('4','0.99'), b=bc('4','1'); return (a.answer==='no'&&b.answer==='undetermined'&&b.causes.some(x=>x.kind==='blank'&&/5% or more/.test(x.msg)&&/equity/.test(x.msg)))||{a:a.answer,b:b.answer,c:b.causes}; });
t('Q1 blank owner country (voting): 4 + 0.99 is No and 4 + 1 is Undetermined, read for voting on its own', ()=>{ const a=bc('4','0.99','pctVoting'), b=bc('4','1','pctVoting'); return (a.answer==='no'&&b.answer==='undetermined'&&b.causes.some(x=>/voting/.test(x.msg)))||{a:a.answer,b:b.answer,c:b.causes}; });
t('Q1 blank owner country: equity and voting are tested separately (equity 3 + 1.5 and voting 2 + 2.4 each stay under 5 even though 3 + 2 + 1.5 + 2.4 does not) so Q1 is No', ()=>q1e(c=>{ addO(c,{country:'',pctEquity:'3',pctVoting:'2'}); addO(c,{country:'Ruritania',pctEquity:'1.5',pctVoting:'2.4'}); }).answer==='no'||'not No');
t('Q1 blank owner country: two blank owners could share one country: 3 + 1.99 (4.99) is No, 3 + 2 (5) is Undetermined', ()=>{ const f=y=>q1e(c=>{ addO(c,{country:'',pctEquity:'3'}); addO(c,{country:'',pctEquity:y}); }); const a=f('1.99'), b=f('2'); return (a.answer==='no'&&b.answer==='undetermined')||{a:a.answer,b:b.answer}; });
t('Q1 blank owner country: only the largest total of any ONE recorded country is added (2.5 blank + 1.25 in Ruritania + 1.25 in Freedonia is 3.75, No; 2.5 blank + 1.25 + 1.25 in Ruritania is 5, Undetermined)', ()=>{
  const a=q1e(c=>{ addO(c,{country:'',pctEquity:'2.5'}); addO(c,{country:'Ruritania',pctEquity:'1.25'}); addO(c,{country:'Freedonia',pctEquity:'1.25'}); });
  const b=q1e(c=>{ addO(c,{country:'',pctEquity:'2.5'}); addO(c,{country:'Ruritania',pctEquity:'1.25'}); addO(c,{country:'Ruritania',pctEquity:'1.25'}); });
  return (a.answer==='no'&&b.answer==='undetermined')||{a:a.answer,b:b.answer}; });
t('Q1 blank owner country: a right on exercise counts at its larger figure (1 now, 4 on exercise, beside 1 in Ruritania is 5: Undetermined; without the right it is 2: No)', ()=>{
  const a=q1e(c=>{ addO(c,{country:'',contingent:'Option',pctEquity:'1',pctOnExercise:'4'}); addO(c,{country:'Ruritania',pctEquity:'1'}); }), b=q1e(c=>{ addO(c,{country:'',pctEquity:'1'}); addO(c,{country:'Ruritania',pctEquity:'1'}); }); return (a.answer==='undetermined'&&b.answer==='no')||{a:a.answer,b:b.answer}; });
t('Q1 blank owner country: a foreign-controlled owner with no controller country counts as blank', ()=>{ const a=q1e(c=>{ addO(c,{country:'United States',foreignControlled:true,controllerCountry:'',pctEquity:'4'}); addO(c,{country:'Ruritania',pctEquity:'1'}); }); return a.answer==='undetermined'||a; });
t('Q1 blank owner country: Yes wins (a blank owner beside an owner at 6 is Yes), and a blank country on a holding that cannot change the answer leaves Q1 No', ()=>{
  const a=q1e(c=>{ addO(c,{country:'',pctEquity:'1'}); addO(c,{country:'Ruritania',pctEquity:'6'}); }), b=q1e(c=>{ addO(c,{country:'',pctEquity:'1'}); }); return (a.answer==='yes'&&b.answer==='no')||{a:a.answer,b:b.answer}; });
/* CHANGED ON PURPOSE (re-check OD-16, DESIGN.md Q4-D7 and 14 T5): the officer no longer "leaves Q4 No"; every management role gives Yes through Q4-D7 alone and only an observer does not. */
t('Q4-D7 boundary (OD-16): a person in any management role (director, committee member, officer, manager, SMO, FSO, ITPSO, other KMP) appointed by a foreign person makes Q4 Yes through Q4-D7 alone (all five areas confirmed); not appointed leaves Q4 No', ()=>{
  const f=(k,flag)=>{ const e=evalOf(evRec(c=>{ addPer(c,{roles:R(k),appointedByForeign:flag}); },ALLC)); return {a:e.a,items:e.items}; };
  const roles=['director','committee','officer','manager','smo','fso','itpso','otherKmp'];
  const bad=roles.filter(k=>{ const a=f(k,true), b=f(k,false); return !(a.a['4']==='yes'&&JSON.stringify(rulesOf(a.items['4']))==='["Q4-D7"]'&&b.a['4']==='no'); }); return !bad.length||bad; });
t('Q4-D7 boundary (OD-16): an observer only appointed by a foreign person leaves Q4 No (an observer is not a management position, OD-4), and a person with no role ticked does too', ()=>{
  const f=(roles)=>evalOf(evRec(c=>{ addPer(c,{roles:roles,appointedByForeign:true}); },ALLC)).a['4']; const r=[f(R('observer')),f({})]; return JSON.stringify(r)==='["no","no"]'||r; });

/* ═══════════════ Undetermined logic (DESIGN.md 3.2, 2.5) ═══════════════ */
H('Undetermined logic');
const Z=cmp=>ans(b5(),cmp);   /* a bare S5 record: owners, parents, affiliates, rights, debts, arrangements, other factors, segments and revenue sources all empty */
const ITEM_LIST=['1','2','3','4','5','6','7a','7b','8','9'];
t('both areas confirmed and nothing recorded: Q1 and Q2 are No', ()=>{ const a=Z({L1:true,L5:true}); return (a['1']==='no'&&a['2']==='no')||a; });
t('L1 not confirmed (L5 confirmed): Q1 is Undetermined, never No; Q2 is No (it depends on L5 only)', ()=>{ const a=Z({L1:false,L5:true}); return (a['1']==='undetermined'&&a['2']==='no')||a; });
t('L5 not confirmed (L1 confirmed): Q1 and Q2 are Undetermined, never No', ()=>{ const a=Z({L1:true,L5:false}); return (a['1']==='undetermined'&&a['2']==='undetermined')||a; });
t('neither area confirmed: Q1 and Q2 are Undetermined', ()=>{ const a=Z({}); return (a['1']==='undetermined'&&a['2']==='undetermined')||a; });
t('an unconfirmed area is reported as a cause that names the lever', ()=>{ const e=evalOf(evRec(null,{L1:false,L5:true})).items['1']; return (e.causes.length===1&&e.causes[0].kind==='unconfirmed'&&e.causes[0].lever==='L1')||e.causes; });
t('only a boolean true confirms: the string "true", 1 and "yes" do not', ()=>{ const r=PR.J('[isComplete({L1:"true"},"L1"),isComplete({L1:1},"L1"),isComplete({L1:"yes"},"L1"),isComplete({L1:true},"L1"),isComplete(null,"L1"),isComplete({},"L1")]'); return JSON.stringify(r)==='[false,false,false,true,false,false]'||r; });
t('an owner with every percentage blank (areas confirmed): Q1 is Undetermined with a blank cause', ()=>{ const e=evalOf(evRec(c=>{ addO(c,{}); })); return (e.a['1']==='undetermined'&&e.items['1'].causes.some(x=>x.kind==='blank'))||e.items['1']; });
t('an owner whose only percentage is unreadable text is still blank for Q1', ()=>ans(c=>{ addO(c,{pctEquity:'lots'}); })['1']==='undetermined'||'not Undetermined');
t('an owner with one figure entered is determined (4 gives No)', ()=>ans(c=>{ addO(c,{pctVoting:'4'}); })['1']==='no'||'not No');
t('a U.S. parent with a blank percentage: Q1 is Undetermined (a foreign one is already Yes by Q1-D3)', ()=>{ const a=ans(c=>{ addP(c,{country:'United States',pctOfEntity:''}); })['1'], b=ans(c=>{ addP(c,{pctOfEntity:''}); })['1']; return (a==='undetermined'&&b==='yes')||{a,b}; });
t('a parent with a blank country: Q1 is Undetermined', ()=>ans(c=>{ addP(c,{country:'',pctOfEntity:'60'}); })['1']==='undetermined'||'not Undetermined');
t('an affiliate with a blank percentage: Q2 is Undetermined', ()=>ans(c=>{ addA(c,{pctOwned:''}); })['2']==='undetermined'||'not Undetermined');
t('an affiliate with a blank country: Q2 is Undetermined', ()=>ans(c=>{ addA(c,{country:'',pctOwned:'50'}); })['2']==='undetermined'||'not Undetermined');
t('a blank affiliate does not make Q1 Undetermined (it affects Q2 only)', ()=>ans(c=>{ addA(c,{country:'',pctOwned:''}); })['1']==='no'||'not No');
t('Yes wins over Undetermined: an unconfirmed area plus an owner at 6 is Yes', ()=>ans(c=>{ addO(c,{pctEquity:'6'}); },{})['1']==='yes'||'not Yes');
t('Yes wins over Undetermined: a Yes owner plus a blank owner is Yes', ()=>ans(c=>{ addO(c,{pctEquity:'6'}); addO(c,{}); })['1']==='yes'||'not Yes');
t('Yes wins over Undetermined: a 10% affiliate plus a blank affiliate, areas unconfirmed, is Yes', ()=>ans(c=>{ addA(c,{pctOwned:'10'}); addA(c,{pctOwned:''}); },{})['2']==='yes'||'not Yes');
t('a Yes item carries its reasons and no causes', ()=>{ const e=evalOf(evRec(c=>{ addO(c,{pctEquity:'6'}); addO(c,{}); },{})).items['1']; return (e.answer==='yes'&&e.reasons.length===1&&e.causes.length===0)||e; });
t('all ten items evaluate: with every area confirmed no item is notEvaluated, and a bare record gives Q5, Q6, Q7a, Q7b and Q9 No', ()=>{
  const a=Z(ALL_CONF); const bad=ITEM_LIST.filter(k=>!['yes','no'].includes(a[k])); const no=['5','6','7a','7b','9'].filter(k=>a[k]!=='no'); return (!bad.length&&!no.length)||a; });
t('with nothing confirmed no item is notEvaluated and a bare record gives Undetermined for every item (never No)', ()=>{ const a=Z({}); const bad=ITEM_LIST.filter(k=>a[k]!=='undetermined'); return !bad.length||a; });
t('item 4 with no Q4 fact is No when L1, L2, L3, L5 and L7 are all confirmed', ()=>Z(ALLC)['4']==='no'||Z(ALLC)['4']);
t('item 4 with no Q4 fact is Undetermined (never No) while L7 is unconfirmed, and says which area', ()=>{ const e=evalOf(evRec(null,{L1:true,L2:true,L3:true,L5:true})).items['4']; return (e.answer==='undetermined'&&e.causes.some(x=>x.kind==='unconfirmed'&&x.lever==='L7'))||e; });
t('the ten items are present in order and every answer is one of the four values', ()=>{ const e=evalOf(evRec()); const keys=PR.J('ITEM_KEYS'); const ok=JSON.stringify(keys)==='["1","2","3","4","5","6","7a","7b","8","9"]'&&Object.values(e.a).every(v=>['yes','no','undetermined','notEvaluated'].includes(v)); return ok||{keys,a:e.a}; });
t('every item is live and the answer "notEvaluated" no longer exists as a state', ()=>{ const e=evalOf(evRec()).items; const bad=ITEM_LIST.filter(k=>e[k].live!==true||e[k].answer==='notEvaluated'); return !bad.length||bad; });
t('ITEM_DEPS lists the areas each item depends on, as the DESIGN.md 2.5 table (Q1 L1, L5; Q2 L5; Q3 L2, L3; Q4 L1, L2, L3, L5, L7; Q5 L2, L5, L7, L8, L9; Q6 L7; Q7a, Q7b L8; Q8 L3; Q9 OTHER)', ()=>{ const d=PR.J('ITEM_DEPS');
  const want={'1':['L1','L5'],'2':['L5'],'3':['L2','L3'],'4':['L1','L2','L3','L5','L7'],'5':['L2','L5','L7','L8','L9'],'6':['L7'],'7a':['L8'],'7b':['L8'],'8':['L3'],'9':['OTHER']};
  return JSON.stringify(d)===JSON.stringify(want)||d; });
t('evaluate(state, complete) agrees with evaluateBaseline(record) and baselineState drops the confirmations', ()=>{
  const rec=evRec(c=>{ addO(c,{pctEquity:'6'}); },{L1:true});
  const o=PR.J('(function(){ const r=normalizeRecord('+JSON.stringify(rec)+'); const s=baselineState(r); const a=evaluate(s,r.baseline.complete), b=evaluateBaseline(r); const x={},y={}; ITEM_KEYS.forEach(function(k){x[k]=a.items[k].answer;y[k]=b.items[k].answer;}); return {x:x,y:y,hasComplete:("complete" in s),hasEntity:("entity" in s)}; })()');
  return (JSON.stringify(o.x)===JSON.stringify(o.y)&&o.hasComplete===false&&o.hasEntity===true)||o; });
t('evaluate() with no arguments does not throw and leaves Q1 and Q2 Undetermined', ()=>{ const o=PR.J('(function(){ const e=evaluate(); return [e.items["1"].answer,e.items["2"].answer,Array.isArray(e.findings)]; })()'); return JSON.stringify(o)==='["undetermined","undetermined",true]'||o; });
t('evaluate does not change its input state', ()=>{ const same=PR.J('(function(){ const r=normalizeRecord('+JSON.stringify(evRec(c=>{ addO(c,{pctEquity:"6"}); }))+'); const s=baselineState(r); const before=JSON.stringify(s); evaluate(s,r.baseline.complete); return before===JSON.stringify(s); })()'); return same===true||'state changed'; });
t('setComplete: true confirms and audits; the same value again adds no audit entry; false withdraws; unknown lever refused', ()=>{
  const o=PR.J('(function(){ const r=blankRecord(); const n0=r.audit.length; const a=setComplete(r,"L1",true); const n1=r.audit.length; const b=setComplete(r,"L1",true); const n2=r.audit.length; const c=setComplete(r,"L1",false); const d=setComplete(r,"L99",true); return {a:a,b:b,c:c,d:d,add:n1-n0,again:n2-n1,now:r.baseline.complete.L1,act:r.audit[r.audit.length-1].action,keys:Object.keys(r.baseline.complete).length}; })()');
  return (o.a===true&&o.b===true&&o.c===true&&o.d===false&&o.add===1&&o.again===0&&o.now===false&&o.act==='Area confirmation withdrawn'&&o.keys===8)||o; });
t('setComplete only accepts a boolean true as on', ()=>{ const v=PR.J('(function(){ const r=blankRecord(); setComplete(r,"L5","true"); return r.baseline.complete.L5; })()'); return v===false||v; });
t('LEVERS names L1 (owners), L2 (rights), L3 (people) and L5 (parents, affiliates), each with a confirmation sentence', ()=>{ const l=PR.J('LEVERS'); return (JSON.stringify(l.L1.lists)==='["owners"]'&&JSON.stringify(l.L2.lists)==='["rights"]'&&JSON.stringify(l.L3.lists)==='["people"]'&&JSON.stringify(l.L5.lists)==='["parents","affiliates"]'&&['L1','L2','L3','L5'].every(k=>l[k].confirm.length>10))||l; });

/* ═══════════════ Q3, Q4 and Q8 through the evaluation (S4): owner decisions, no-role semantics, Undetermined ═══════════════ */
H('Q3, Q4 and Q8: owner decisions, no-role semantics and Undetermined');
const ev4=(mut,cmp)=>evalOf(evRec(mut,cmp||ALLC));
const a4=(mut,cmp)=>ev4(mut,cmp).a;
const causeKinds=(e,k)=>e.items[k].causes.map(x=>x.kind+(x.lever?':'+x.lever:''));
t('a clean record with every area confirmed: Q3, Q4 and Q8 are No (L7 confirmed through the record)', ()=>{ const a=a4(null); return (a['3']==='no'&&a['4']==='no'&&a['8']==='no')||a; });
t('setComplete accepts L7 (no screen until S5) and writes an audit entry; Q4 is then determined', ()=>{
  const o=PR.J('(function(){ const r=normalizeRecord('+JSON.stringify(evRec(null,{L1:true,L2:true,L3:true,L5:true}))+'); const n0=r.audit.length; const before=evaluateBaseline(r).items["4"].answer; const ok=setComplete(r,"L7",true); const after=evaluateBaseline(r).items["4"].answer; return {before:before,ok:ok,after:after,audit:r.audit.length-n0,detail:r.audit[r.audit.length-1].detail}; })()');
  return (o.before==='undetermined'&&o.ok===true&&o.after==='no'&&o.audit===1&&o.detail==='L7')||o; });
/* Q3 */
t('Q3: a foreign director is Yes with the Q3-D1 reason; a U.S. director is No', ()=>{
  const e=ev4(c=>{ addPer(c,{name:'Ev Foreign',citizenship:FR,roles:R('director')}); }); const b=a4(c=>{ addPer(c,{citizenship:'US',roles:R('director')}); });
  return (e.a['3']==='yes'&&JSON.stringify(e.items['3'].reasons.map(x=>x.rule))==='["Q3-D1"]'&&/Ev Foreign/.test(e.items['3'].reasons[0].msg)&&b['3']==='no')||{e,b}; });
t('Q3 every management role makes a foreign person Yes (director, committee, officer, manager, SMO, FSO, ITPSO, other KMP)', ()=>{
  const bad=['director','committee','officer','manager','smo','fso','itpso','otherKmp'].filter(k=>a4(c=>{ addPer(c,{citizenship:FR,roles:R(k)}); })['3']!=='yes'); return !bad.length||bad; });
t('Q3 boundary: a dual national "US/Ruritania" director is No; "Ruritania/Freedonia" is Yes', ()=>{
  const a=a4(c=>{ addPer(c,{citizenship:'US/Ruritania',roles:R('director')}); })['3'], b=a4(c=>{ addPer(c,{citizenship:'Ruritania/Freedonia',roles:R('director')}); })['3']; return (a==='no'&&b==='yes')||{a,b}; });
/* OD-4 */
t('OD-4: a foreign observer-only person does not make Q3 Yes (Q3 is No)', ()=>{ const e=ev4(c=>{ addPer(c,{citizenship:FR,roles:R('observer')}); }); return (e.a['3']==='no'&&e.items['3'].reasons.length===0)||e.items['3']; });
t('OD-4: a foreign observer-only person does not by itself make Q4 Yes (Q4 is No)', ()=>{ const a=a4(c=>{ addPer(c,{citizenship:FR,roles:R('observer')}); }); return a['4']==='no'||a; });
t('OD-4: a foreign observer person plus an observer or attendance right (L2) still leaves Q3 and Q4 No', ()=>{
  const a=a4(c=>{ addPer(c,{citizenship:FR,roles:R('observer')}); addR(c,{kind:'Observer or attendance right'}); }); return (a['3']==='no'&&a['4']==='no')||a; });
t('OD-4: the Q3-02 note is recorded for the observer but sets no item', ()=>{
  const f=findings(fx(bm(c=>{ addPer(c,{citizenship:FR,roles:R('observer')}); }))); const e=ev4(c=>{ addPer(c,{citizenship:FR,roles:R('observer')}); });
  return (f.some(x=>x.rule==='Q3-02')&&!e.items['3'].reasons.some(x=>x.rule==='Q3-02')&&!e.items['4'].reasons.length)||e.items; });
t('OD-4: an observer who also holds a management role is a member: Q3 Yes', ()=>a4(c=>{ addPer(c,{citizenship:FR,roles:R('observer','officer')}); })['3']==='yes'||'not Yes');
/* OD-5 */
t('OD-5: any foreign veto or consent right makes Q4 Yes, with the Q4-D2 reason', ()=>{ const e=ev4(c=>{ addR(c,{kind:'Veto or consent over decisions'}); }); return (e.a['4']==='yes'&&JSON.stringify(e.items['4'].reasons.map(x=>x.rule))==='["Q4-D2"]')||e.items['4']; });
t('OD-5 / T5: a waived veto still makes Q4 Yes, and the reason says it is recorded as waived', ()=>{ const e=ev4(c=>{ addR(c,{kind:'Veto or consent over decisions',waived:true}); }); return (e.a['4']==='yes'&&/waived/.test(e.items['4'].reasons[0].msg))||e.items['4']; });
t('OD-5 / T5: a waived right of every counting kind still makes Q4 Yes', ()=>{
  const bad=['Elect or appoint directors','Remove directors','Appoint or remove officers or managers','Veto or consent over decisions','Binding authority to act for the entity','Other power over decisions or activities'].filter(k=>a4(c=>{ addR(c,{kind:k,waived:true}); })['4']!=='yes'); return !bad.length||bad; });
t('OD-5: the same veto un-waived and waived give the same answer (Yes, Yes)', ()=>{ const f=w=>a4(c=>{ addR(c,{kind:'Veto or consent over decisions',waived:w}); })['4']; return (f(false)==='yes'&&f(true)==='yes')||[f(false),f(true)]; });
t('OD-5: a veto that works only together with others, or whose consenting persons are not foreign, is still Yes', ()=>a4(c=>{ addR(c,{kind:'Veto or consent over decisions',acts:'Only with consent of others',consentForeign:false}); })['4']==='yes'||'not Yes');
t('OD-5: other power over decisions and binding authority make Q4 Yes', ()=>{ const a=a4(c=>{ addR(c,{kind:'Other power over decisions or activities'}); })['4'], b=a4(c=>{ addR(c,{kind:'Binding authority to act for the entity'}); })['4']; return (a==='yes'&&b==='yes')||{a,b}; });
t('a right that is only information or attendance does not make Q4 Yes', ()=>{ const a=a4(c=>{ addR(c,{kind:'Information right'}); })['4'], b=a4(c=>{ addR(c,{kind:'Observer or attendance right'}); })['4']; return (a==='no'&&b==='no')||{a,b}; });
t('T4: a U.S. holder of a veto is not a foreign person: Q4 No; a foreign-controlled U.S. entity holding it: Yes; a dual national holder "US/Ruritania": No; a blank country: Yes', ()=>{
  const v=o=>a4(c=>{ addR(c,Object.assign({kind:'Veto or consent over decisions'},o)); })['4'];
  const r={us:v({country:'United States'}),fc:v(US_FC),dual:v({country:'US/Ruritania'}),blank:v({country:''})}; return (r.us==='no'&&r.fc==='yes'&&r.dual==='no'&&r.blank==='yes')||r; });
t('T4: a foreign-controlled U.S. entity holding an elect right makes Q4 Yes; foreign-controlled but with no controller country still counts as foreign', ()=>{
  const a=a4(c=>{ addR(c,Object.assign({kind:'Elect or appoint directors'},US_FC)); })['4'], b=a4(c=>{ addR(c,{kind:'Elect or appoint directors',country:'United States',foreignControlled:true,controllerCountry:''}); })['4']; return (a==='yes'&&b==='yes')||{a,b}; });
t('Q4: a lender covenant (Q4-D5) and a reporting line to a foreign person (Q4-D6) each make Q4 Yes', ()=>{
  const a=a4(c=>{ c.baseline.debts=[{id:'dq',creditor:'Delta Sample Bank',country:'Freedonia',controlCovenant:true}]; })['4'];
  const e=ev4(c=>{ addPer(c,{roles:R('manager'),reportsToForeign:true,reportsToParty:'Alpine Fictional Holdings'}); }); return (a==='yes'&&e.a['4']==='yes'&&e.items['4'].reasons[0].rule==='Q4-D6')||{a,e:e.items['4']}; });
t('OLD BEHAVIOUR CHANGED (DESIGN.md OD-13, Q4-D7): a director appointed by a foreign person now makes Q4 Yes through Q4-D7, and Q4-01 still warns that no matching right is recorded', ()=>{ const e=ev4(c=>{ addPer(c,{roles:R('director'),appointedByForeign:true}); }); const f=findings(fx(bmp(c=>{ addPer(c,{roles:R('director'),appointedByForeign:true}); })));
  return (e.a['4']==='yes'&&JSON.stringify(e.items['4'].reasons.map(x=>x.rule))==='["Q4-D7"]'&&f.some(x=>x.rule==='Q4-01'&&x.sev==='warn'))||{a:e.a,r:e.items['4'].reasons.map(x=>x.rule),f:f.map(x=>x.rule)}; });
/* CHANGED ON PURPOSE (re-check OD-16, DQ-4 decided): a manager, officer or SMO appointed by a foreign person with no right recorded now makes Q4 Yes through Q4-D7, and Q4-01 still warns that no matching right is recorded. */
t('Q4-01 is a warning (OD-16): a manager, officer or SMO appointed by a foreign person with no right recorded makes Q4 Yes through Q4-D7 and Q4-01 still warns; an observer only gives Q4 No and Q4-01 warns', ()=>{
  const r=['manager','officer','smo'].map(k=>a4(c=>{ addPer(c,{roles:R(k),appointedByForeign:true}); })['4']); const w=['manager','officer','smo'].map(k=>findings(fx(bmp(c=>{ addPer(c,{roles:R(k),appointedByForeign:true}); }))).some(x=>x.rule==='Q4-01'));
  const o=a4(c=>{ addPer(c,{roles:R('observer'),appointedByForeign:true}); })['4'], ow=findings(fx(bmp(c=>{ addPer(c,{roles:R('observer'),appointedByForeign:true}); }))).some(x=>x.rule==='Q4-01');
  return (r.every(x=>x==='yes')&&w.every(Boolean)&&o==='no'&&ow)||{r,w,o,ow}; });
t('Q4 reasons from several rules are all listed (veto, binding authority, covenant)', ()=>{ const e=ev4(c=>{ addR(c,{kind:'Veto or consent over decisions'}); addR(c,{kind:'Binding authority to act for the entity'}); }); return JSON.stringify(e.items['4'].reasons.map(x=>x.rule))==='["Q4-D2","Q4-D3"]'||e.items['4'].reasons; });
/* Q8 */
t('Q8: a manager with a position with a foreign person is Yes (Q8-D1 reason); an observer-only person with one is No', ()=>{
  const e=ev4(c=>{ addPer(c,{roles:R('manager'),foreignRole:'Consultant',foreignRoleParty:'Gamma Fictional Holdings'}); }); const b=a4(c=>{ addPer(c,{roles:R('observer'),foreignRole:'Consultant'}); });
  return (e.a['8']==='yes'&&e.items['8'].reasons[0].rule==='Q8-D1'&&b['8']==='no')||{e:e.items['8'],b}; });
/* No-role semantics */
t('no role: a person with no role ticked is not management: Q3-D1, Q8-D1 and KMP-03 skip them', ()=>{
  const f=fired(fx(bmp(c=>{ addPer(c,{roles:R('smo')}); addPer(c,{citizenship:FR,foreignRole:'Consultant'}); }))); const bad=['Q3-D1','Q8-D1','KMP-03','KMP-02'].filter(x=>f.includes(x)); return !bad.length||bad; });
t('no role: a person with no role ticked makes Q3 and Q8 Undetermined (never No), with a cause that names the person', ()=>{
  const e=ev4(c=>{ addPer(c,{name:'No Role Person',citizenship:FR}); }); const c3=e.items['3'].causes, c8=e.items['8'].causes;
  return (e.a['3']==='undetermined'&&e.a['8']==='undetermined'&&c3.some(x=>x.kind==='blank'&&/No Role Person/.test(x.msg)&&/no role/i.test(x.msg))&&c8.some(x=>x.kind==='blank'&&/No Role Person/.test(x.msg)))||e.items; });
t('no role: a U.S. citizen with no role ticked also leaves Q3 and Q8 Undetermined (the roles are unknown)', ()=>{ const a=a4(c=>{ addPer(c,{citizenship:'US'}); }); return (a['3']==='undetermined'&&a['8']==='undetermined')||a; });
t('no role: a Yes from elsewhere wins: no-role person plus a foreign director gives Q3 Yes; plus an officer with a foreign role gives Q8 Yes', ()=>{
  const a=a4(c=>{ addPer(c,{citizenship:FR}); addPer(c,{citizenship:FR,roles:R('director')}); }), b=a4(c=>{ addPer(c,{citizenship:FR}); addPer(c,{roles:R('officer'),foreignRole:'Consultant'}); }); return (a['3']==='yes'&&b['8']==='yes'&&b['3']==='undetermined')||{a,b}; });
t('no role: ticking a role resolves it (the same person as a U.S. manager makes Q3 and Q8 No)', ()=>{ const a=a4(c=>{ addPer(c,{citizenship:'US',roles:R('manager')}); }); return (a['3']==='no'&&a['8']==='no')||a; });
t('no role: a person with no role does not affect Q4 and is not a foreign member for Q3-D1 even with foreign citizenship (Q4 stays No)', ()=>{ const a=a4(c=>{ addPer(c,{citizenship:FR}); }); return a['4']==='no'||a; });
t('no role: a person whose roles object is missing, a string, an array or null counts as no role', ()=>{
  const o=PR.J('["x",["director"],null,undefined,{director:"true"}].map(function(v){ const p={roles:v}; return [hasRole(p,"director"),inMgmt(p),observerOnly(p)]; }).concat([[hasRole(null,"director"),inMgmt(null),observerOnly(null)]])');
  return o.every(x=>x[0]===false&&x[1]===false&&x[2]===false)||o; });
t('role helpers: inMgmt is true for any non-observer role and false for observer only; observerOnly needs the observer role and no other', ()=>{
  const o=PR.J('[inMgmt({roles:{director:true}}),inMgmt({roles:{observer:true}}),inMgmt({roles:{observer:true,manager:true}}),observerOnly({roles:{observer:true}}),observerOnly({roles:{observer:true,manager:true}}),observerOnly({roles:{}}),ROLE_KEYS.map(function(x){return x[0];})]');
  return (JSON.stringify(o.slice(0,6))==='[true,false,true,true,false,false]'&&JSON.stringify(o[6])==='["director","committee","officer","manager","smo","fso","itpso","otherKmp","observer"]')||o; });
/* Undetermined */
t('Q3 Undetermined: L2 unconfirmed (all others confirmed) gives Undetermined with the lever named', ()=>{ const e=ev4(null,{L1:true,L2:false,L3:true,L5:true,L7:true}); return (e.a['3']==='undetermined'&&JSON.stringify(causeKinds(e,'3'))==='["unconfirmed:L2"]')||e.items['3']; });
t('Q3 Undetermined: L3 unconfirmed gives Undetermined with the lever named', ()=>{ const e=ev4(null,{L1:true,L2:true,L3:false,L5:true,L7:true}); return (e.a['3']==='undetermined'&&JSON.stringify(causeKinds(e,'3'))==='["unconfirmed:L3"]')||e.items['3']; });
t('Q3 depends on L2 and L3 only: L1, L5 or L7 unconfirmed leaves Q3 No', ()=>{ const a=a4(null,{L2:true,L3:true}); return a['3']==='no'||a; });
t('Q8 depends on L3 only: L3 unconfirmed is Undetermined; L2 unconfirmed leaves Q8 No', ()=>{ const a=a4(null,{L1:true,L2:true,L3:false,L5:true,L7:true}), b=a4(null,{L3:true}); return (a['8']==='undetermined'&&b['8']==='no')||{a,b}; });
t('Q4 Undetermined: each of L1, L2, L3, L5, L7 unconfirmed alone gives Undetermined with that lever named', ()=>{
  const bad=['L1','L2','L3','L5','L7'].filter(l=>{ const e=ev4(null,Object.assign({},ALLC,{[l]:false})); return e.a['4']!=='undetermined'||JSON.stringify(causeKinds(e,'4'))!==JSON.stringify(['unconfirmed:'+l]); }); return !bad.length||bad; });
t('Yes wins: a foreign director gives Q3 Yes even with L2 and L3 unconfirmed; a veto gives Q4 Yes with every area unconfirmed', ()=>{
  const a=a4(c=>{ addPer(c,{citizenship:FR,roles:R('director')}); },{L1:true,L5:true}), b=a4(c=>{ addR(c,{kind:'Veto or consent over decisions'}); },{}); return (a['3']==='yes'&&b['4']==='yes')||{a,b}; });
t('Q3 blank citizenship: a director with no citizenship entered is Undetermined with a blank cause (never No)', ()=>{ const e=ev4(c=>{ addPer(c,{name:'Blank Cit',citizenship:'',roles:R('director')}); }); return (e.a['3']==='undetermined'&&e.items['3'].causes.some(x=>x.kind==='blank'&&/Blank Cit/.test(x.msg)&&/citizenship/.test(x.msg)))||e.items['3']; });
t('Q3 blank citizenship: a Yes from another person wins over it', ()=>a4(c=>{ addPer(c,{citizenship:'',roles:R('director')}); addPer(c,{citizenship:FR,roles:R('officer')}); })['3']==='yes'||'not Yes');
t('Q3 blank citizenship: affects Q3 only, not Q8 (a blank citizenship leaves Q8 No)', ()=>{ const a=a4(c=>{ addPer(c,{citizenship:'',roles:R('manager')}); }); return (a['3']==='undetermined'&&a['8']==='no')||a; });
t('Q4 Undetermined: an owner with no voting figure, a right with no kind, a parent with no country; a Yes wins over each', ()=>{
  const o=a4(c=>{ addO(c,{pctEquity:'6'}); })['4'], r=a4(c=>{ addR(c,{kind:''}); })['4'], p=a4(c=>{ addP(c,{country:'',pctOfEntity:'60'}); })['4'];
  const y=a4(c=>{ addR(c,{kind:''}); addR(c,{kind:'Veto or consent over decisions'}); })['4']; return (o==='undetermined'&&r==='undetermined'&&p==='undetermined'&&y==='yes')||{o,r,p,y}; });
t('the facts that decide Q3, Q4 and Q8 are not read from the confirmations: unconfirmed areas never change a Yes reason or its text', ()=>{
  const x=ev4(c=>{ addR(c,{kind:'Veto or consent over decisions',holder:'Hh'}); },ALLC).items['4'].reasons, y=ev4(c=>{ addR(c,{kind:'Veto or consent over decisions',holder:'Hh'}); },{}).items['4'].reasons; return JSON.stringify(x.map(z=>z.msg))===JSON.stringify(y.map(z=>z.msg))||{x,y}; });

/* ═══════════════ Lever row functions ═══════════════ */
/* ═══════════════ T4 (S5). Boundaries and answers for Q5, Q6, Q7a, Q7b and Q9, completeness of L7 to OTHER, approved interpretations ═══════════════ */
H('T4. Q5, Q6, Q7 and Q9 through the evaluation');
/* ans5(m, cmp): a bare S5 record (b5) with every area confirmed unless cmp says otherwise; returns each item's answer. ev5 returns the whole evaluation. */
const ev5=(mut,cmp)=>evalOf(evRec(b5(mut),cmp||ALL_CONF));
const ans5=(mut,cmp)=>ev5(mut,cmp).a;
const rsum=(c,total,list)=>{ c.baseline.revenue.totalForeignPct=String(total); (list||[]).forEach(p=>addRs(c,{pct:String(p)})); };
[['4.99','no'],['5','yes'],['5.01','yes'],['0','no'],['5%','yes']].forEach(([v,w])=>{
  t('Q7a boundary: a single source at '+v+' is '+w+' (a total of the same share; Q7b stays No)', ()=>{ const a=ans5(c=>{ rsum(c,v.replace('%',''),[v]); }); return (a['7a']===w&&a['7b']==='no')||a; }); });
[['14.99','no'],['15','yes'],['15.01','yes'],['100','yes'],['0','no']].forEach(([v,w])=>{
  t('Q7b boundary: an overall foreign share of '+v+' gives 7b '+w+' (no single source: 7a No)', ()=>{ const a=ans5(c=>{ rsum(c,v); }); return (a['7b']===w&&a['7a']==='no')||a; }); });
t('Q7b boundary through the listed sources: 4.99, 4.99, 4.99 and 0.02 total 14.99 (No); 4.99, 4.99, 4.99 and 0.03 total 15 (Yes); neither makes 7a Yes', ()=>{
  const a=ans5(c=>{ rsum(c,'14.99',[4.99,4.99,4.99,0.02]); }), b=ans5(c=>{ rsum(c,'15',[4.99,4.99,4.99,0.03]); }); return (a['7b']==='no'&&b['7b']==='yes'&&a['7a']==='no'&&b['7a']==='no')||{a,b}; });
t('Q7b: the larger of the overall share and the sum of sources decides (overall 10, sources 4 x 4 = 16 is Yes; overall 16, one source of 3 is Yes)', ()=>{
  const a=ans5(c=>{ rsum(c,'10',[4,4,4,4]); }), b=ans5(c=>{ rsum(c,'16',[3]); }); return (a['7b']==='yes'&&b['7b']==='yes')||{a,b}; });
t('Q7a: two sources at 4.99 are not added together for 7a (No)', ()=>{ const a=ans5(c=>{ rsum(c,'9.98',[4.99,4.99]); }); return (a['7a']==='no'&&a['7b']==='no')||a; });
t('Q7a and Q7b reasons name Q7-D1 and Q7-D2 with the figure', ()=>{ const e=ev5(c=>{ rsum(c,'20',[6]); }); const r=k=>e.items[k].reasons.map(x=>x.rule);
  return (JSON.stringify(r('7a'))==='["Q7-D1"]'&&JSON.stringify(r('7b'))==='["Q7-D2"]'&&/6%/.test(e.items['7a'].reasons[0].msg)&&/20%/.test(e.items['7b'].reasons[0].msg))||e.items; });
t('Q7 blank inputs: no fiscal year, no overall share, or a source without a percentage leaves 7a and 7b Undetermined with a stated cause, never No', ()=>{
  const y=ev5(c=>{ c.baseline.revenue.fiscalYear=''; }), tt=ev5(c=>{ c.baseline.revenue.totalForeignPct=''; }), s=ev5(c=>{ addRs(c,{pct:''}); });
  const m=(e,k)=>e.items[k].causes.map(x=>x.msg).join('|');
  return (['7a','7b'].every(k=>y.a[k]==='undetermined'&&tt.a[k]==='undetermined'&&s.a[k]==='undetermined')&&/fiscal year is not entered/.test(m(y,'7a'))&&/overall foreign share/.test(m(tt,'7b'))&&/Revenue source .* has no percentage/.test(m(s,'7a')))||{y:y.items['7a'].causes,t:tt.items['7a'].causes,s:s.items['7a'].causes}; });
t('Q7 blank inputs: Yes wins (a source at 6 with the overall share blank gives 7a Yes and 7b Undetermined)', ()=>{ const a=ans5(c=>{ c.baseline.revenue.totalForeignPct=''; addRs(c,{pct:'6'}); }); return (a['7a']==='yes'&&a['7b']==='undetermined')||a; });
t('Q7 with an overall share of 0 and no sources (the form asks for 0 if none) is No for 7a and 7b', ()=>{ const a=ans5(c=>{ c.baseline.revenue.totalForeignPct='0'; }); return (a['7a']==='no'&&a['7b']==='no')||a; });
/* Q5, Q6, Q9 */
t('foreign debt makes Q5 and Q6 Yes (I-3): reasons Q5-D3 and Q6-D1', ()=>{ const e=ev5(c=>{ addD(c); }); const r=k=>e.items[k].reasons.map(x=>x.rule); return (e.a['5']==='yes'&&e.a['6']==='yes'&&JSON.stringify(r('5'))==='["Q5-D3"]'&&JSON.stringify(r('6'))==='["Q6-D1"]')||e.items; });
t('foreign revenue makes Q5 Yes (I-3) with reason Q5-D4, and Q6 stays No', ()=>{ const e=ev5(c=>{ addRs(c,{pct:'1'}); }); return (e.a['5']==='yes'&&e.a['6']==='no'&&JSON.stringify(e.items['5'].reasons.map(x=>x.rule))==='["Q5-D4"]')||e.items; });
t('an arrangement makes Q5 Yes (Q5-D1); Q6 and Q9 stay No', ()=>{ const a=ans5(c=>{ addAr(c); }); return (a['5']==='yes'&&a['6']==='no'&&a['9']==='no')||a; });
t('a contract-based foreign right makes Q5 Yes (Q5-D2) and, being only an information right, leaves Q4 No', ()=>{ const a=ans5(c=>{ addR(c,{kind:'Information right',basis:'Debt covenant'}); }); return (a['5']==='yes'&&a['4']==='no')||a; });
t('a foreign right whose source is governance documents does not make Q5 Yes', ()=>{ const a=ans5(c=>{ addR(c,{kind:'Information right',basis:'Governance documents'}); }); return a['5']==='no'||a; });
t('a foreign right with no source chosen leaves Q5 Undetermined with a blank cause naming the holder (never No); a Yes elsewhere wins', ()=>{
  const e=ev5(c=>{ addR(c,{kind:'Information right',basis:'',holder:'Holder Nine'}); }), y=ans5(c=>{ addR(c,{kind:'Information right',basis:''}); addAr(c); });
  return (e.a['5']==='undetermined'&&e.items['5'].causes.some(x=>x.kind==='blank'&&/Holder Nine/.test(x.msg)&&/source of the right/.test(x.msg))&&y['5']==='yes')||e.items['5']; });
t('a joint venture with technology sharing makes Q5 Yes (Q5-D5); without it Q5 stays No', ()=>{
  const f=v=>ans5(c=>{ addA(c,{relation:'Joint venture',pctOwned:'1',techShare:v}); })['5']; return (f(true)==='yes'&&f(false)==='no')||[f(true),f(false)]; });
t('a U.S. lender owned or controlled by a foreign person makes Q6 Yes with both reasons Q6-D1 and Q6-D2', ()=>{ const e=ev5(c=>{ addD(c,US_LENDER); }); return (e.a['6']==='yes'&&JSON.stringify(e.items['6'].reasons.map(x=>x.rule))==='["Q6-D1","Q6-D2"]')||e.items['6']; });
t('Q5 reasons list every contributing rule in order (arrangement, debt, revenue)', ()=>{ const e=ev5(c=>{ addAr(c); addD(c); addRs(c); }); return JSON.stringify(e.items['5'].reasons.map(x=>x.rule))==='["Q5-D1","Q5-D3","Q5-D4"]'||e.items['5'].reasons.map(x=>x.rule); });
t('an other factor makes Q9 Yes with reason Q9-D1; no other factor and OTHER confirmed gives No', ()=>{ const e=ev5(c=>{ addOf(c,{party:'Gamma Fictional Holdings'}); }); return (e.a['9']==='yes'&&/Gamma Fictional Holdings/.test(e.items['9'].reasons[0].msg)&&ans5()['9']==='no')||e.items['9']; });
t('a debt with controlCovenant makes Q4 Yes (Q4-D5)', ()=>{ const a=ans5(c=>{ addD(c,{controlCovenant:true}); }); return a['4']==='yes'||a; });

/* All ten items determined; dependency table (DESIGN.md 2.5) */
const DEPS_DESIGN={'1':['L1','L5'],'2':['L5'],'3':['L2','L3'],'4':['L1','L2','L3','L5','L7'],'5':['L2','L5','L7','L8','L9'],'6':['L7'],'7a':['L8'],'7b':['L8'],'8':['L3'],'9':['OTHER']};
t('the clean fixture: all ten items are determined (Yes or No), with no cause on any item', ()=>{ const e=evalOf(fx()); const bad=ITEM_LIST.filter(k=>!['yes','no'].includes(e.a[k])||e.items[k].causes.length); return !bad.length||e.a; });
t('the clean fixture answers: Q1 Yes, Q2 No, Q3 No, Q4 Yes, Q5 Yes, Q6 Yes, Q7a No, Q7b No, Q8 No, Q9 Yes', ()=>{ const a=evalOf(fx()).a; return JSON.stringify(ITEM_LIST.map(k=>a[k]))==='["yes","no","no","yes","yes","yes","no","no","no","yes"]'||a; });
t('the clean fixture has no Error and no Warning finding, and so neither LEV-01 nor LEV-02', ()=>{ const f=findings(fx()).filter(x=>x.sev!=='info'); return !f.length||f.map(x=>x.rule); });
t('all ten items are No on a bare record with every area confirmed', ()=>{ const a=ans5(); const bad=ITEM_LIST.filter(k=>a[k]!=='no'); return !bad.length||a; });
['L7','L8','L9','OTHER','L2','L5'].forEach(L=>{
  t('with '+L+' unconfirmed (all others confirmed) on a bare record, exactly the items that depend on it are Undetermined, each naming '+L+'; the rest are No', ()=>{
    const e=ev5(null,Object.assign({},ALL_CONF,{[L]:false})); const want=ITEM_LIST.filter(k=>DEPS_DESIGN[k].includes(L));
    const got=ITEM_LIST.filter(k=>e.a[k]==='undetermined'); const rest=ITEM_LIST.filter(k=>!want.includes(k)&&e.a[k]!=='no');
    const named=want.every(k=>JSON.stringify(e.items[k].causes.map(x=>x.kind+':'+x.lever))===JSON.stringify(['unconfirmed:'+L]));
    return (JSON.stringify(got)===JSON.stringify(want)&&!rest.length&&named)||{want,got,rest}; }); });
t('with L7, L8, L9 and OTHER all unconfirmed on a bare record: Q4, Q5, Q6, Q7a, Q7b and Q9 are Undetermined; Q1, Q2, Q3 and Q8 are No', ()=>{
  const a=ans5(null,{L1:true,L2:true,L3:true,L5:true}); return JSON.stringify(ITEM_LIST.map(k=>a[k]))==='["no","no","no","undetermined","undetermined","undetermined","undetermined","undetermined","no","undetermined"]'||a; });
t('Yes wins over an unconfirmed area: the clean fixture with L7, L8, L9 and OTHER unconfirmed keeps Q4, Q5, Q6 and Q9 Yes, and Q7a, Q7b are Undetermined (L8)', ()=>{
  const a=evalOf(fx(c=>{ c.baseline.complete={L1:true,L2:true,L3:true,L5:true}; })).a; return (a['4']==='yes'&&a['5']==='yes'&&a['6']==='yes'&&a['9']==='yes'&&a['7a']==='undetermined'&&a['7b']==='undetermined')||a; });
t('an unconfirmed area gives the same Yes reasons as a confirmed one (the confirmation never changes a derivation)', ()=>{
  const x=evalOf(fx(c=>{ c.baseline.complete={}; })).items, y=evalOf(fx()).items; const bad=ITEM_LIST.filter(k=>y[k].answer==='yes'&&JSON.stringify(x[k].reasons)!==JSON.stringify(y[k].reasons)); return !bad.length||bad; });
t('L6 has no confirmation: a new record\'s confirmations are exactly L1, L2, L3, L5, L7, L8, L9 and OTHER; setComplete refuses L6; LEVERS.L6 has no confirm sentence and no item depends on it', ()=>{
  const o=PR.J('(function(){ const r=blankRecord(); return {keys:Object.keys(r.baseline.complete),set:setComplete(r,"L6",true),has:("L6" in r.baseline.complete),confirm:LEVERS.L6.confirm,dep:Object.values(ITEM_DEPS).some(function(d){return d.indexOf("L6")>=0;}),all:["L7","L8","L9","OTHER"].map(function(k){return !!LEVERS[k].confirm;})}; })()');
  return (JSON.stringify(o.keys)==='["L1","L2","L3","L5","L7","L8","L9","OTHER"]'&&o.set===false&&o.has===false&&o.confirm===undefined&&o.dep===false&&o.all.every(Boolean))||o; });
t('setComplete accepts L7, L8, L9 and OTHER: each audited once, withdrawn on false', ()=>{
  const o=PR.J('(function(){ const r=blankRecord(); const n0=r.audit.length; const a=["L7","L8","L9","OTHER"].map(function(k){return setComplete(r,k,true);}); const n1=r.audit.length; setComplete(r,"OTHER",false); return {a:a,add:n1-n0,det:r.audit.slice(n0,n1).map(function(x){return x.detail;}),other:r.baseline.complete.OTHER,last:r.audit[r.audit.length-1].action}; })()');
  return (o.a.every(x=>x===true)&&o.add===4&&JSON.stringify(o.det)==='["L7","L8","L9","OTHER"]'&&o.other===false&&o.last==='Area confirmation withdrawn')||o; });
t('LEVERS names the S5 areas: L6 segments, L7 debts, L8 revenue.sources with the year and overall share, L9 arrangements, OTHER otherFactors', ()=>{
  const l=PR.J('LEVERS'); return (JSON.stringify(l.L6.lists)==='["segments"]'&&JSON.stringify(l.L7.lists)==='["debts"]'&&JSON.stringify(l.L8.lists)==='["revenue.sources"]'&&JSON.stringify(l.L8.fields)==='["baseline.revenue.fiscalYear","baseline.revenue.totalForeignPct"]'&&JSON.stringify(l.L9.lists)==='["arrangements"]'&&JSON.stringify(l.OTHER.lists)==='["otherFactors"]'&&['L7','L8','L9','OTHER'].every(k=>l[k].confirm.length>10))||l; });
t('a segment never changes any item answer (L6 has no completeness confirmation and no item depends on it)', ()=>{
  const a=evalOf(fx(b5(c=>{ addSg(c,{separation:'Physical',sharesFacilitiesWithForeign:true,cleared:true,performsClassified:true}); }))).a, b=evalOf(fx(b5())).a; return JSON.stringify(a)===JSON.stringify(b)||{a,b}; });
t('itemsOf(rec) agrees with the items of evaluateBaseline', ()=>{
  const o=PR.J('(function(){ const r=normalizeRecord('+JSON.stringify(fx(c=>{ c.baseline.complete.L8=false; }))+'); const a=itemsOf(r), b=evaluateBaseline(r).items; return {same:ITEM_KEYS.every(function(k){return JSON.stringify(a[k])===JSON.stringify(b[k]);}),keys:Object.keys(a)}; })()'); return (o.same&&o.keys.length===10)||o; });

/* Approved interpretations through the state: the S6 scenario engine puts revenueQ7 and revenueStatus on the state; here they are set directly. */
const evState=(mut,patch,cmp)=>PR.J('(function(){ const r=normalizeRecord('+JSON.stringify(fx(bm(b5(mut))))+'); const s=baselineState(r); Object.assign(s,'+JSON.stringify(patch||{})+'); const e=evaluate(s,'+JSON.stringify(cmp||ALL_CONF)+'); const a={}; ITEM_KEYS.forEach(function(k){a[k]=e.items[k].answer;}); return {a:a,items:e.items,findings:e.findings}; })()');
const REV_BASE={fiscalYear:'2025',totalForeignPct:'8',sources:[]};
const msgs7=e=>e.items['7a'].causes.map(x=>x.msg).join('|');
t('I-5 projected revenue leaves Q7 unchanged: the scenario\'s own revenue (40% overall, a source at 30%) is on the state, the revenue used for Q7 is the baseline\'s, and 7a, 7b are the baseline\'s No', ()=>{
  const proj={fiscalYear:'2026',totalForeignPct:'40',sources:[{id:'p1',name:'Projected Buyer',country:'Ruritania',pct:'30'}]};
  const e=evState(null,{revenue:proj,revenueQ7:REV_BASE,revenueStatus:'projected'}); const b=evState(null,{}); return (e.a['7a']==='no'&&e.a['7b']==='no'&&e.a['5']==='no'&&JSON.stringify(e.a)===JSON.stringify(b.a)&&!e.items['7a'].causes.length)||e; });
t('I-5 projected revenue leaves a baseline Yes unchanged too (baseline source at 6: 7a Yes with the same reason; the projected 0% is ignored)', ()=>{
  const base={fiscalYear:'2025',totalForeignPct:'8',sources:[{id:'b1',name:'Base Buyer',country:'Ruritania',pct:'6'}]};
  const mut=c=>{ addRs(c,{id:'b1',name:'Base Buyer',pct:'6'}); }; const e=evState(mut,{revenue:{fiscalYear:'2026',totalForeignPct:'0',sources:[]},revenueQ7:base,revenueStatus:'projected'}); const b=evState(mut,{});
  return (e.a['7a']==='yes'&&JSON.stringify(e.items['7a'].reasons)===JSON.stringify(b.items['7a'].reasons)&&e.a['5']==='yes')||e.items['7a']; });
t('I-5 Q7-02 fires for the projected scenario (a warning)', ()=>{ const f=findCtx(fx(),{scenario:{ops:REV_PROJ}}).filter(x=>x.rule==='Q7-02'); return (f.length===1&&f[0].sev==='warn')||f; });
t('I-5 actual revenue for a NEW fiscal year changes Q7: the revenue used (2026, overall 20, a source at 6) gives 7a Yes and 7b Yes where the baseline was No', ()=>{
  const nw={fiscalYear:'2026',totalForeignPct:'20',sources:[{id:'n1',name:'New Buyer',country:'Ruritania',pct:'6'}]};
  const e=evState(null,{revenue:nw,revenueQ7:nw,revenueStatus:'counts'}); const b=evState(null,{}); return (b.a['7a']==='no'&&b.a['7b']==='no'&&e.a['7a']==='yes'&&e.a['7b']==='yes'&&e.a['5']==='yes')||{e:e.a,b:b.a}; });
t('I-5 actual revenue for a new fiscal year can also lower an answer: a baseline Yes (source at 6) becomes No when the new year\'s figures are 2 and 3', ()=>{
  const mut=c=>{ addRs(c,{id:'b1',name:'Base Buyer',pct:'6'}); }; const nw={fiscalYear:'2026',totalForeignPct:'3',sources:[{id:'n1',name:'New Buyer',country:'Ruritania',pct:'2'}]};
  const e=evState(mut,{revenue:nw,revenueQ7:nw,revenueStatus:'counts'}); const b=evState(mut,{}); return (b.a['7a']==='yes'&&e.a['7a']==='no'&&e.a['7b']==='no')||{e:e.a,b:b.a}; });
t('I-5 Q5-D4 follows the revenue used for Q7: with the new year\'s sources the reason names the new source, not the baseline one', ()=>{
  const mut=c=>{ addRs(c,{id:'b1',name:'Base Buyer',pct:'1'}); }; const nw={fiscalYear:'2026',totalForeignPct:'3',sources:[{id:'n1',name:'New Buyer',country:'Ruritania',pct:'2'}]};
  const e=evState(mut,{revenue:nw,revenueQ7:nw,revenueStatus:'counts'}); const m=e.items['5'].reasons.map(x=>x.msg).join('|'); return (/New Buyer/.test(m)&&!/Base Buyer/.test(m))||m; });
t('scenario revenue with no basis: Q7a and Q7b are Undetermined with a stated cause', ()=>{ const e=evState(null,{revenueStatus:'nobasis',revenueQ7:REV_BASE}); return (e.a['7a']==='undetermined'&&e.a['7b']==='undetermined'&&/no basis \(Projected or Actual\) is chosen/.test(msgs7(e)))||e.items['7a']; });
t('Actual with the SAME fiscal year and different figures: Q7a and Q7b are Undetermined with a stated conflict', ()=>{ const e=evState(null,{revenueStatus:'conflict',revenueQ7:REV_BASE}); return (e.a['7a']==='undetermined'&&e.a['7b']==='undetermined'&&/conflict with the baseline/.test(msgs7(e)))||e.items['7a']; });
t('Actual with the same fiscal year and the same figures adds no cause: Q7 is the baseline\'s', ()=>{ const e=evState(null,{revenueStatus:'same',revenueQ7:REV_BASE}); return (e.a['7a']==='no'&&e.a['7b']==='no'&&!e.items['7a'].causes.length)||e.items['7a']; });
t('the nobasis and conflict causes touch only Q7a and Q7b (every other item stays No)', ()=>{ const e=evState(null,{revenueStatus:'conflict',revenueQ7:REV_BASE}); const bad=['1','2','3','4','5','6','8','9'].filter(k=>e.a[k]!=='no'); return !bad.length||e.a; });
t('Yes from elsewhere wins over the nobasis and conflict causes: a baseline source at 6 keeps 7a Yes (7b stays Undetermined); an overall share of 20 keeps 7b Yes too', ()=>{
  const mut=c=>{ addRs(c,{id:'b1',name:'Base Buyer',pct:'6'}); }; const base={fiscalYear:'2025',totalForeignPct:'8',sources:[{id:'b1',name:'Base Buyer',country:'Ruritania',pct:'6'}]};
  const o=['nobasis','conflict'].map(st=>evState(mut,{revenueStatus:st,revenueQ7:base})); const hi=['nobasis','conflict'].map(st=>evState(c=>{ addRs(c,{id:'b1',name:'Base Buyer',pct:'6'}); c.baseline.revenue.totalForeignPct='20'; },{revenueStatus:st,revenueQ7:{fiscalYear:'2025',totalForeignPct:'20',sources:base.sources}}));
  return (o.every(e=>e.a['7a']==='yes'&&e.a['7b']==='undetermined'&&e.items['7b'].causes.length>=1)&&hi.every(e=>e.a['7a']==='yes'&&e.a['7b']==='yes'&&!e.items['7b'].causes.length))||{o:o.map(e=>e.a),hi:hi.map(e=>e.a)}; });
t('an unknown revenueStatus value adds no cause (only nobasis and conflict do)', ()=>{ const e=evState(null,{revenueStatus:'bogus',revenueQ7:REV_BASE}); return (e.a['7a']==='no'&&e.a['7b']==='no')||e.a; });
t('revenueUsed: the state\'s revenueQ7 when it is an object, else the state\'s own revenue, else an empty revenue; never throws', ()=>{
  const o=PR.J('[revenueUsed({baseline:{revenueQ7:{fiscalYear:"2026"},revenue:{fiscalYear:"2025"}}}).fiscalYear,revenueUsed({baseline:{revenue:{fiscalYear:"2025"}}}).fiscalYear,revenueUsed({baseline:{revenueQ7:"x",revenue:{fiscalYear:"2025"}}}).fiscalYear,revenueUsed({baseline:{}}).fiscalYear,revenueUsed(null).fiscalYear,revenueUsed({baseline:{revenue:5}}).totalForeignPct,Array.isArray(revenueUsed({}).sources)]');
  return JSON.stringify(o)==='["2026","2025","2025","","","",true]'||o; });
const SCN=(ops)=>({ops:ops}); const SET=(path,value)=>({id:'s'+path,op:'set',path:path,value:value});
const BASEREV=JSON.stringify({fiscalYear:'2025',totalForeignPct:'8',sources:[{name:'E',pct:'3'}]});
const rsOf=(ops,nw)=>PR.J('revenueStatus('+JSON.stringify(SCN(ops))+','+BASEREV+','+JSON.stringify(nw||JSON.parse(BASEREV))+')');
const cnt=(ops)=>PR.J('scenarioRevenueCounts('+JSON.stringify(SCN(ops))+','+BASEREV+')');
t('revenueStatus: no revenue op is none; Projected is projected (even with a new fiscal year); Actual and a new fiscal year is counts', ()=>{
  const a=rsOf([]), b=rsOf([SET('revenue.basis','Projected'),SET('revenue.totalForeignPct','40')]), c=rsOf([SET('revenue.basis','Projected'),SET('revenue.fiscalYear','2026')]), d=rsOf([SET('revenue.basis','Actual'),SET('revenue.fiscalYear','2026'),SET('revenue.totalForeignPct','12')]);
  return (a==='none'&&b==='projected'&&c==='projected'&&d==='counts')||{a,b,c,d}; });
t('revenueStatus: a revenue op with no basis is nobasis; Actual for the same fiscal year is same with equal figures and conflict with different ones', ()=>{
  const nb=rsOf([SET('revenue.totalForeignPct','40')]), nb2=rsOf([SET('revenue.basis',''),SET('revenue.totalForeignPct','40')]);
  const same=rsOf([SET('revenue.basis','Actual'),SET('revenue.totalForeignPct','8')],JSON.parse(BASEREV)), conf=rsOf([SET('revenue.basis','Actual'),SET('revenue.totalForeignPct','9')],{fiscalYear:'2025',totalForeignPct:'9',sources:[{name:'E',pct:'3'}]});
  const confFy=rsOf([SET('revenue.basis','Actual'),SET('revenue.fiscalYear','2025'),SET('revenue.totalForeignPct','9')],{fiscalYear:'2025',totalForeignPct:'9',sources:[{name:'E',pct:'3'}]});
  const confSrc=PR.J('revenueStatus('+JSON.stringify(SCN([SET('revenue.basis','Actual'),{id:'a',list:'revenue.sources',op:'add',row:{name:'X',pct:'1'}}]))+','+BASEREV+',{fiscalYear:"2025",totalForeignPct:"8",sources:[{name:"E",pct:"3"},{name:"X",pct:"1"}]})');
  return (nb==='nobasis'&&nb2==='nobasis'&&same==='same'&&conf==='conflict'&&confFy==='conflict'&&confSrc==='conflict')||{nb,nb2,same,conf,confFy,confSrc}; });
t('scenarioRevenueCounts: true only for Actual with a fiscal year that is set, not blank and different from the baseline\'s', ()=>{
  const a=cnt([SET('revenue.basis','Actual'),SET('revenue.fiscalYear','2026')]), b=cnt([SET('revenue.basis','Actual'),SET('revenue.fiscalYear','2025')]), c=cnt([SET('revenue.basis','Projected'),SET('revenue.fiscalYear','2026')]),
    d=cnt([SET('revenue.fiscalYear','2026')]), e=cnt([SET('revenue.basis','Actual')]), f=cnt([SET('revenue.basis','Actual'),SET('revenue.fiscalYear','')]), g=cnt([SET('revenue.basis','Actual'),SET('revenue.fiscalYear','  2025 ')]);
  return (a===true&&b===false&&c===false&&d===false&&e===false&&f===false&&g===false)||{a,b,c,d,e,f,g}; });
t('scenarioRevenueCounts takes the last op that sets the basis or the year, and revenueStatus and scenarioRevenueCounts survive a missing scenario', ()=>{
  const a=cnt([SET('revenue.basis','Projected'),SET('revenue.basis','Actual'),SET('revenue.fiscalYear','2024'),SET('revenue.fiscalYear','2026')]);
  const o=PR.J('[revenueStatus(null,{},{}),revenueStatus({},{},{}),scenarioRevenueCounts(null,null),scenarioRevenueCounts({ops:null},{})]'); return (a===true&&JSON.stringify(o)==='["none","none",false,false]')||{a,o}; });

/* Prototype keys: a name that came from a page attribute or a file must never index a plain object */
const PROTO_NAMES=['__proto__','constructor','toString','hasOwnProperty','valueOf','prototype'];
const REAL_LISTS=['owners','rights','people','parents','affiliates','segments','debts','revenue.sources','arrangements','otherFactors'];
t('prototype keys as a list name: addLeverRow returns null, removeLeverRow and updateLeverRow return false, leverRows is empty, listSpec is null and listPath is empty; nothing throws', ()=>{
  const bad=PROTO_NAMES.filter(n=>{ try{ const o=PR.J('(function(){ const r=blankRecord(); const n='+JSON.stringify(n)+'; const a=addLeverRow(r,n), b=addLeverRow(r,n,{name:"x"}), c=removeLeverRow(r,n,"x"), d=updateLeverRow(r,n,"x",{name:"y"}), e=leverRows(r,n).length, f=listSpec(n), g=listPath(n); return [a,b,c,d,e,f,g,({}).polluted===undefined]; })()');
    return !(o[0]===null&&o[1]===null&&o[2]===false&&o[3]===false&&o[4]===0&&o[5]===null&&o[6]===''&&o[7]===true); }catch(e){ return true; } }); return !bad.length||bad; });
t('prototype keys as a row id: updateLeverRow and removeLeverRow return false and change nothing on every real list', ()=>{
  const bad=[]; REAL_LISTS.forEach(l=>PROTO_NAMES.forEach(n=>{ try{
    const o=PR.J('(function(){ const r=blankRecord(); const row=addLeverRow(r,'+JSON.stringify(l)+'); const before=JSON.stringify(row); const a=updateLeverRow(r,'+JSON.stringify(l)+','+JSON.stringify(n)+',{name:"y"}), b=removeLeverRow(r,'+JSON.stringify(l)+','+JSON.stringify(n)+'); return [a,b,JSON.stringify(row)===before,leverRows(r,'+JSON.stringify(l)+').length]; })()');
    if(!(o[0]===false&&o[1]===false&&o[2]===true&&o[3]===1)) bad.push([l,n,o]); }catch(e){ bad.push([l,n,String(e)]); } })); return !bad.length||bad; });
t('prototype keys as field names: updateLeverRow and addLeverRow ignore them on every real list (no own key is created, the prototype is not touched)', ()=>{
  const o=PR.J('(function(){ const out=[]; '+JSON.stringify(REAL_LISTS)+'.forEach(function(l){ const r=blankRecord(); const f=JSON.parse(\'{"__proto__":{"polluted":"y"},"constructor":"c","toString":"t","prototype":"p","hasOwnProperty":"h","valueOf":"v"}\'); const row=addLeverRow(r,l,f); const ok=updateLeverRow(r,l,row.id,f); out.push([l,ok,Object.keys(row).filter(function(k){return ["constructor","toString","prototype","hasOwnProperty","valueOf","__proto__"].indexOf(k)>=0;}).length,({}).polluted===undefined,Object.getPrototypeOf(row)===Object.prototype]); }); return out; })()');
  const bad=o.filter(x=>!(x[1]===true&&x[2]===0&&x[3]&&x[4])); return !bad.length||bad; });
t('prototype keys as an area name: isComplete is false and setComplete returns false and writes nothing', ()=>{
  const bad=PROTO_NAMES.filter(n=>{ const o=PR.J('(function(){ const r=blankRecord(); const n='+JSON.stringify(n)+'; const before=JSON.stringify(r.baseline.complete), n0=r.audit.length; const a=isComplete(r.baseline.complete,n), b=isComplete({},n), c=isComplete(Object.prototype,n), d=setComplete(r,n,true); return [a,b,c,d,JSON.stringify(r.baseline.complete)===before,r.audit.length-n0,({}).polluted===undefined]; })()');
    return !(o[0]===false&&o[1]===false&&o[2]===false&&o[3]===false&&o[4]&&o[5]===0&&o[6]); }); return !bad.length||bad; });
t('isComplete and setComplete tolerate a missing record or confirmations object', ()=>{ const o=PR.J('[isComplete(undefined,"L1"),isComplete("x","L1"),setComplete(null,"L1",true),setComplete({},"L1",true),setComplete({baseline:{},audit:[]},"L7",true)]'); return JSON.stringify(o)==='[false,false,false,false,true]'||o; });
t('hasOwn: own keys only, string keys only, and never throws on null', ()=>{ const o=PR.J('[hasOwn({a:1},"a"),hasOwn({},"toString"),hasOwn({},"__proto__"),hasOwn(null,"a"),hasOwn(undefined,"a"),hasOwn({a:1},1),hasOwn({a:1},null),hasOwn(JSON.parse("{\\"__proto__\\":1}"),"__proto__")]'); return JSON.stringify(o)==='[true,false,false,false,false,false,false,true]'||o; });
t('addLeverRow, updateLeverRow and removeLeverRow refuse a missing or malformed record', ()=>{ const o=PR.J('[addLeverRow(null,"debts"),addLeverRow({},"debts"),addLeverRow("x","debts"),updateLeverRow(null,"debts","a",{}),updateLeverRow({baseline:{}},"debts","a",null),removeLeverRow(null,"debts","a"),removeLeverRow({baseline:{}},"debts","a")]'); return JSON.stringify(o)==='[null,null,null,false,false,false,false]'||o; });
t('every S5 list adds a blank row with every spec field, checkboxes false and text empty (segments, debts, revenue.sources, arrangements, otherFactors)', ()=>{
  const o=PR.J('(function(){ const r=blankRecord(); return ["segments","debts","revenue.sources","arrangements","otherFactors"].map(function(l){ const row=addLeverRow(r,l); const f=LISTS[l].fields; return [l,!!row.id,f.every(function(x){return x.k in row;}),f.every(function(x){return x.t==="cb"?row[x.k]===false:row[x.k]==="";}),leverRows(r,l).length]; }); })()');
  const bad=o.filter(x=>!(x[1]&&x[2]&&x[3]&&x[4]===1)); return !bad.length||bad; });
t('revenue.sources rows are stored under baseline.revenue.sources and nowhere else', ()=>{ const o=PR.J('(function(){ const r=blankRecord(); const row=addLeverRow(r,"revenue.sources",{name:"Fictional Buyer",pct:"4"}); return [r.baseline.revenue.sources.length,r.baseline.revenue.sources[0].id===row.id,Array.isArray(r.baseline["revenue.sources"]),row.pct]; })()'); return JSON.stringify(o)==='[1,true,false,"4"]'||o; });
t('updateLeverRow on S5 rows: checkboxes take only boolean true, text is stored as a string, percentage fields keep text', ()=>{
  const o=PR.J('(function(){ const r=blankRecord(); const d=addLeverRow(r,"debts"); updateLeverRow(r,"debts",d.id,{lenderForeignControlledUS:"true",controlCovenant:1,amount:1500,conversionPct:5}); const a=[d.lenderForeignControlledUS,d.controlCovenant,d.amount,d.conversionPct]; updateLeverRow(r,"debts",d.id,{lenderForeignControlledUS:true,role:"Guarantor"}); return {a:a,l:d.lenderForeignControlledUS,role:d.role}; })()'); return (JSON.stringify(o.a)==='[false,false,"1500","5"]'&&o.l===true&&o.role==='Guarantor')||o; });

H('Lever table functions');
t('addLeverRow adds a blank row with an id and every spec field; leverRows returns it', ()=>{
  const o=PR.J('(function(){ const r=blankRecord(); const row=addLeverRow(r,"owners"); return {id:!!row.id,fields:LISTS.owners.fields.every(function(f){return f.k in row;}),n:leverRows(r,"owners").length,cb:row.govt,pct:row.pctEquity}; })()'); return (o.id&&o.fields&&o.n===1&&o.cb===false&&o.pct==='')||o; });
t('addLeverRow with fields fills only whitelisted keys; prototype keys and unknown keys are dropped', ()=>{
  const o=PR.J('(function(){ const r=blankRecord(); const row=addLeverRow(r,"owners",JSON.parse(\'{"name":"Test Co","bogus":"x","__proto__":{"polluted":"y"},"constructor":"z","govt":true,"pctEquity":5}\')); return {name:row.name,bogus:("bogus" in row),pol:({}).polluted,ctor:Object.prototype.hasOwnProperty.call(row,"constructor"),govt:row.govt,pct:row.pctEquity}; })()'); return (o.name==='Test Co'&&o.bogus===false&&o.pol===undefined&&o.ctor===false&&o.govt===true&&o.pct==='5')||o; });
t('updateLeverRow: a checkbox takes only boolean true; text is stored as a string; a missing row returns false', ()=>{
  const o=PR.J('(function(){ const r=blankRecord(); const row=addLeverRow(r,"owners"); updateLeverRow(r,"owners",row.id,{govt:"true",name:7}); const a=[row.govt,row.name]; const ok=updateLeverRow(r,"owners",row.id,{govt:true}); const no=updateLeverRow(r,"owners","nope",{name:"x"}); return {a:a,g:row.govt,ok:ok,no:no}; })()'); return (JSON.stringify(o.a)==='[false,"7"]'&&o.g===true&&o.ok===true&&o.no===false)||o; });
t('removeLeverRow removes by id; an unknown id or list returns false and removes nothing', ()=>{
  const o=PR.J('(function(){ const r=blankRecord(); const a=addLeverRow(r,"parents"), b=addLeverRow(r,"parents"); const x=removeLeverRow(r,"parents","nope"), y=removeLeverRow(r,"nolist",a.id), z=removeLeverRow(r,"parents",a.id); return {x:x,y:y,z:z,left:leverRows(r,"parents").map(function(q){return q.id===b.id;})}; })()'); return (o.x===false&&o.y===false&&o.z===true&&JSON.stringify(o.left)==='[true]')||o; });
t('an unknown list name is refused by add and leverRows returns an empty list', ()=>{ const o=PR.J('(function(){ const r=blankRecord(); return [addLeverRow(r,"noSuchList"),leverRows(r,"noSuchList").length,updateLeverRow(r,"noSuchList","x",{name:"y"}),removeLeverRow(r,"noSuchList","x")]; })()'); return JSON.stringify(o)==='[null,0,false,false]'||o; });
t('people and rights are real lists: add returns a row with every spec field and leverRows lists it', ()=>{ const o=PR.J('(function(){ const r=blankRecord(); const p=addLeverRow(r,"people"), g=addLeverRow(r,"rights"); return {p:LISTS.people.fields.every(function(f){return f.k in p;}),g:LISTS.rights.fields.every(function(f){return f.k in g;}),n:[leverRows(r,"people").length,leverRows(r,"rights").length],roles:Object.keys(p.roles),allFalse:Object.keys(p.roles).every(function(k){return p.roles[k]===false;}),waived:g.waived}; })()');
  return (o.p&&o.g&&JSON.stringify(o.n)==='[1,1]'&&o.roles.length===9&&o.allFalse&&o.waived===false)||o; });

t('updateLeverRow roles: only a boolean true sets a role; unknown names, prototype keys and non-object values are dropped; other roles are untouched', ()=>{
  const o=PR.J('(function(){ const r=blankRecord(); const p=addLeverRow(r,"people"); updateLeverRow(r,"people",p.id,{roles:{director:true,smo:"true",bogus:true,constructor:true}}); const a=JSON.stringify(p.roles); updateLeverRow(r,"people",p.id,{roles:{observer:true}}); const b=p.roles.director&&p.roles.observer; updateLeverRow(r,"people",p.id,{roles:"x"}); updateLeverRow(r,"people",p.id,{roles:["manager"]}); updateLeverRow(r,"people",p.id,{roles:null}); const c=p.roles.manager; updateLeverRow(r,"people",p.id,{roles:{director:false}}); return {a:a,b:b,c:c,d:p.roles.director,keys:Object.keys(p.roles).length,bogus:("bogus" in p.roles)}; })()');
  return (JSON.parse(o.a).director===true&&JSON.parse(o.a).smo===false&&o.b===true&&o.c===false&&o.d===false&&o.keys===9&&o.bogus===false)||o; });
t('addLeverRow on people with roles fills them; a row restored without roles gets a full set when a role is written', ()=>{
  const o=PR.J('(function(){ const r=blankRecord(); const p=addLeverRow(r,"people",{name:"A",roles:{smo:true,fso:true}}); const q=addLeverRow(r,"people"); delete q.roles; updateLeverRow(r,"people",q.id,{roles:{manager:true}}); return {p:roleNames(p),q:roleNames(q),n:Object.keys(q.roles).length}; })()');
  return (JSON.stringify(o.p)==='["smo","fso"]'&&JSON.stringify(o.q)==='["manager"]'&&o.n===9)||o; });
t('rights and people text and checkbox fields follow the same rules as the other lists (checkbox only true; strings stored as strings)', ()=>{
  const o=PR.J('(function(){ const r=blankRecord(); const g=addLeverRow(r,"rights"); updateLeverRow(r,"rights",g.id,{waived:"true",seats:3,holder:"H"}); const a=[g.waived,g.seats,g.holder]; updateLeverRow(r,"rights",g.id,{waived:true}); const p=addLeverRow(r,"people",{foreignAddress:"1 Sample Road",reportsToForeign:1}); return {a:a,w:g.waived,addr:p.foreignAddress,rtf:p.reportsToForeign}; })()');
  return (JSON.stringify(o.a)==='[false,"3","H"]'&&o.w===true&&o.addr==='1 Sample Road'&&o.rtf===false)||o; });
t('people rows have the SF 328 tool Q8 field names: foreignRole, foreignRoleParty, foreignAddress, foreignRoleCountry', ()=>{ const f=PR.J('LISTS.people.fields.map(function(x){return x.k;})'); const miss=['foreignRole','foreignRoleParty','foreignAddress','foreignRoleCountry','roles','citizenship'].filter(k=>!f.includes(k)); return !miss.length||miss; });

/* A finding in the build never tells the user what to change (DESIGN.md section 1). */
t('S3 rule messages state facts and do not tell the user what to change', ()=>{
  const recs=[fx(),fx(bm(c=>{ addO(c,{pctEquity:'6',kind:'Fund',investorsIdentified:'No',nominee:true,contingent:'o',govt:true}); addO(c,{pctEquity:'3'}); addO(c,{pctEquity:'3'}); addP(c,{pctOfEntity:'20',clearance:'Excluded',managesEntity:true,level:'Ultimate',govt:true}); addA(c,{pctOwned:'12'}); }))];
  const msgs=[]; recs.forEach(r=>findings(r).filter(x=>/^(Q1|Q2|Q4-D4|STR)/.test(x.rule)).forEach(x=>msgs.push(x.rule+': '+x.msg)));
  const bad=msgs.filter(m=>/\b(you should|you must|please|change the|should be changed|reduce|increase|set it to|enter a)\b/i.test(m)); return (msgs.length>=6&&!bad.length)||bad; });


/* ═══════════════ Reviewed warnings ═══════════════ */
H('Reviewed warnings');
const WREC=()=>fx(c=>{ c.entity.orgType=''; c.entity.legalName=''; });   // ENT-03 (warning) and ENT-01 (error); other findings are looked up by rule, never counted as a whole
const rw=(body)=>PR.J('(function(){ const r=normalizeRecord('+JSON.stringify(WREC())+'); '+body+' })()');
t('an open warning counts as a warning and is not reviewed', ()=>{ const o=rw('const f=validate(r); return {f:f.find(function(x){return x.rule==="ENT-03";}),e:f.find(function(x){return x.rule==="ENT-01";}),t:tally(f),open:f.filter(function(x){return x.sev==="warn"&&!x.reviewed;}).length};');
  return (o.f.sev==='warn'&&o.f.reviewed===false&&o.e.sev==='error'&&o.t.warnings===o.open&&o.t.warnings>=1&&o.t.reviewed===0&&o.t.errors>=1)||o; });
t('reviewWarning on a warning key returns true and marks it reviewed in validate and in tally', ()=>{
  const o=rw('const t0=tally(validate(r)); const ok=reviewWarning(r,"ENT-03|","Fictional reason."); const f=validate(r); return {ok:ok,f:f.find(function(x){return x.rule==="ENT-03";}),t0:t0,t:tally(f)};');
  return (o.ok===true&&o.f.reviewed===true&&o.t.warnings===o.t0.warnings-1&&o.t.reviewed===o.t0.reviewed+1&&o.t.errors===o.t0.errors)||o; });
t('reviewWarning keeps the note on the record and writes an audit entry', ()=>{
  const o=rw('reviewWarning(r,"ENT-03|","Fictional reason."); return {d:r.dismissed["ENT-03|"],a:r.audit[r.audit.length-1]};');
  return (o.d&&o.d.note==='Fictional reason.'&&!!o.d.ts&&o.a.action==='Warning reviewed'&&o.a.detail.includes('ENT-03|')&&o.a.detail.includes('Fictional reason.'))||o; });
t('reviewWarning on an error key returns false and records nothing', ()=>{
  const o=rw('const t0=tally(validate(r)); const n=r.audit.length; const ok=reviewWarning(r,"ENT-01|","no"); const f=validate(r); return {ok:ok,d:Object.keys(r.dismissed),n:r.audit.length-n,f:f.find(function(x){return x.rule==="ENT-01";}),t0:t0,t:tally(f)};');
  return (o.ok===false&&!o.d.length&&o.n===0&&o.f.reviewed===false&&o.t.errors===o.t0.errors&&o.t.reviewed===o.t0.reviewed)||o; });
t('reviewWarning on an unknown key returns false', ()=>{ const o=rw('return {a:reviewWarning(r,"NOPE-99|",""),b:reviewWarning(r,"ENT-03|x","y"),d:Object.keys(r.dismissed).length};'); return (o.a===false&&o.b===false&&o.d===0)||o; });
t('a note-only (info) finding cannot be marked reviewed', ()=>{
  const o=PR.J('(function(){ const r=normalizeRecord('+JSON.stringify(fx(c=>{ c.baseline.affiliates[0].cleared=true; }))+'); return {ok:reviewWarning(r,"ENT-04|",""),f:validate(r).find(function(x){return x.rule==="ENT-04";})}; })()');
  return (o.ok===false&&o.f.reviewed===false)||o; });
t('reviewing an already-open warning without a note is allowed and stores an empty note', ()=>{ const o=rw('const ok=reviewWarning(r,"ENT-03|"); return {ok:ok,n:r.dismissed["ENT-03|"].note};'); return (o.ok===true&&o.n==='')||o; });
t('reopenWarning undoes the review, restores the warning count and writes an audit entry', ()=>{
  const o=rw('const t0=tally(validate(r)); reviewWarning(r,"ENT-03|","n"); const ok=reopenWarning(r,"ENT-03|"); const f=validate(r); return {ok:ok,d:Object.keys(r.dismissed).length,f:f.find(function(x){return x.rule==="ENT-03";}),t0:t0,t:tally(f),a:r.audit[r.audit.length-1]};');
  return (o.ok===true&&o.d===0&&o.f.reviewed===false&&o.t.warnings===o.t0.warnings&&o.t.reviewed===o.t0.reviewed&&o.a.action==='Warning reopened'&&o.a.detail==='ENT-03|')||o; });
t('reopenWarning on a key that is not reviewed returns false and writes no audit entry', ()=>{ const o=rw('const n=r.audit.length; return {ok:reopenWarning(r,"ENT-03|"),n:r.audit.length-n};'); return (o.ok===false&&o.n===0)||o; });
t('a review made for one finding does not hide a different finding of the same rule', ()=>{
  const o=PR.J('(function(){ const r=normalizeRecord('+JSON.stringify(fx())+'); r.dismissed["ENT-03|"]={note:"x",ts:"t"}; r.entity.orgType=""; const f=validate(r).filter(function(x){return x.rule==="ENT-03";}); return {n:f.length,rev:f[0]&&f[0].reviewed}; })()');
  return (o.n===1&&o.rev===true)||o; });
t('a dismissed key on an Error finding never reads as reviewed', ()=>{
  const o=PR.J('(function(){ const r=normalizeRecord('+JSON.stringify(fx(c=>{ c.entity.legalName=''; }))+'); r.dismissed["ENT-01|"]={note:"x",ts:"t"}; const f=validate(r); return {rev:f.find(function(x){return x.rule==="ENT-01";}).reviewed,t:tally(f)}; })()');
  return (o.rev===false&&o.t.errors>=1&&o.t.reviewed===0)||o; });
PR.close();

/* ═══════════════ T8. Required statements and disclaimer ═══════════════ */
/* Verbatim from docs/design/DESIGN.md section 9. Kept here as literals, and also checked
   against DESIGN.md so a wording change on either side is caught. */
const STATEMENT_TEXT={
  dcsa:'DCSA decides whether this entity is under foreign ownership, control or influence and what measures it requires. The outcome and instrument tier shown here are indications, not determinations.',
  perjury:'The SF 328 is certified under 18 U.S.C. 1001: a knowingly false, incomplete or misleading statement is a criminal offense.',
  adopted:'SF 328 answers must reflect the structure actually adopted, not a proposed or modeled one.'};
const DISCLAIMER_TEXT='Drafting aid only. Not affiliated with, endorsed by or approved by DCSA or any U.S. Government agency. The SF 328, its instructions and 32 CFR Part 117 control. Not legal advice. Everything stays in this browser on this computer; nothing is sent anywhere. Not accredited for classified processing: do not enter classified information.';
H('T8. Statements and disclaimer');
const DESIGN_MD=fs.readFileSync(path.join(HERE,'..','docs','DESIGN.md'),'utf8');
t('the statements and disclaimer in the tests match DESIGN.md section 9', ()=>{ const miss=[...Object.values(STATEMENT_TEXT),DISCLAIMER_TEXT].filter(s=>!DESIGN_MD.includes(s)); return !miss.length||miss; });
const P8=await openPage(newIdb());
t('the three statements component holds the three statements verbatim, in order', ()=>{ const el=P8.E('(function(){ const d=document.createElement("div"); d.appendChild(statementsEl(false)); return JSON.stringify(Array.from(d.querySelectorAll("[data-statement]")).map(function(p){return [p.dataset.statement,p.textContent];})); })()');
  const got=JSON.parse(el); const want=Object.entries(STATEMENT_TEXT); return JSON.stringify(got)===JSON.stringify(want)||got; });
t('statementsEl(true) adds the disclaimer after the statements; statementsEl(false) does not', ()=>{
  const a=P8.J('Array.from(statementsEl(true).querySelectorAll("[data-statement]")).map(function(p){return p.dataset.statement;})'); const b=P8.J('Array.from(statementsEl(false).querySelectorAll("[data-statement]")).map(function(p){return p.dataset.statement;})');
  return (JSON.stringify(a)===JSON.stringify(['dcsa','perjury','adopted','disclaimer'])&&JSON.stringify(b)===JSON.stringify(['dcsa','perjury','adopted']))||{a,b}; });
t('disclaimerEl() and the DISCLAIMER constant are verbatim', ()=>P8.E('DISCLAIMER')===DISCLAIMER_TEXT&&P8.E('disclaimerEl().textContent')===DISCLAIMER_TEXT||P8.E('DISCLAIMER'));
t('statement text is set as text: markup in it would not become elements', ()=>P8.E('statementsEl(true).querySelectorAll("*").length')===4||P8.E('statementsEl(true).querySelectorAll("*").length'));
t('dashboard: the disclaimer banner shows the disclaimer verbatim', ()=>P8.byId('disclaimer').textContent===DISCLAIMER_TEXT||P8.byId('disclaimer').textContent);
await ta('About card (settings view): the three statements and the disclaimer appear verbatim', async()=>{
  P8.byId('navSettings').click(); await waitFor(()=>P8.D.getElementById('aboutStatements')&&P8.D.querySelector('#aboutStatements [data-statement]'),'the About card');
  const got={}; P8.D.querySelectorAll('#aboutStatements [data-statement]').forEach(p=>{ got[p.dataset.statement]=p.textContent; });
  const want=Object.assign({},STATEMENT_TEXT,{disclaimer:DISCLAIMER_TEXT}); return JSON.stringify(got)===JSON.stringify(want)||got; });
/* S3 done: the baseline evaluation view is checked below, in "Lever tables (L1, L5) and the evaluation view through the UI".
   S8 done: the scenario result page, the comparison view and the print view are checked in "T8. Result page" and "Compare" below.
   S10 done: the adoption dialog, the adopted result page, the export dialog, the printed report and evaluation.statements in the exported JSON are checked in "T11" below. */
P8.close();

/* ═══════════════ Entity profile through the UI (S2) ═══════════════ */
H('Entity profile: fields persist through the UI');
const IDE=newIdb();
const E1=await openPage(IDE); let idEnt;
const setCheck=(S,id,v)=>{ const el=S.byId(id); el.checked=v; S.fire(el,'input'); S.fire(el,'change'); };
await ta('every entity field has a control with the documented DOM id', async()=>{
  idEnt=await createEntityViaUi(E1,'Fixture Profile Corp');
  const fields=E1.J('ENTITY_FIELDS.map(function(f){return f.path;})'); const miss=fields.filter(p=>!E1.D.getElementById(p==='baseline.asOf'?'baselineAsOf':'f-'+p.replace(/\./g,'-'))); return (fields.length>=15&&!miss.length)||miss; });
await ta('a new entity with a name only shows ENT-02 and ENT-03 in the findings panel and not ENT-01', async()=>{
  const ids=[...E1.D.querySelectorAll('#findPanel .find')].map(e=>e.dataset.rule); return (ids.includes('ENT-02')&&ids.includes('ENT-03')&&!ids.includes('ENT-01'))||ids; });
await ta('setting fields through their DOM ids with real input and change events updates the record', async()=>{
  E1.typeIn('f-entity-operatingName','Harbor Test'); E1.typeIn('f-entity-address','1 Sample Road, Testville');
  E1.typeIn('f-entity-cage','1ABC2'); E1.typeIn('f-entity-natureOfBusiness','Fictional testing services'); E1.typeIn('f-entity-fyEnd','December 31');
  E1.typeIn('f-entity-orgType','Corporation'); E1.typeIn('f-entity-publiclyTraded','No'); E1.typeIn('f-entity-clearance','cleared');
  setCheck(E1,'f-entity-highestCleared',true); setCheck(E1,'f-entity-isSubcontractor',true); setCheck(E1,'f-entity-proscribedAccess',true);
  E1.typeIn('f-entity-existingMitigation','Board resolution'); E1.typeIn('f-entity-lastSf328Date','2025-06-30');
  const e=E1.J('CUR.entity'); return (e.operatingName==='Harbor Test'&&e.orgType==='Corporation'&&e.clearance==='cleared'&&e.highestCleared===true&&e.lastSf328Date==='2025-06-30'&&e.cage==='1ABC2')||e; });
await ta('the findings panel follows the entity: ENT-02 and ENT-03 clear once chosen', async()=>{
  const ids=[...E1.D.querySelectorAll('#findPanel .find')].map(e=>e.dataset.rule); return (!ids.includes('ENT-02')&&!ids.includes('ENT-03'))||ids; });
await ta('the conditional check boxes follow the clearance status', async()=>{
  const hid=id=>E1.byId('w-'+id).classList.contains('hidden');
  const a=!hid('f-entity-highestCleared')&&hid('f-entity-inProcess'); E1.typeIn('f-entity-clearance','uncleared'); const b=hid('f-entity-highestCleared')&&!hid('f-entity-inProcess');
  E1.typeIn('f-entity-clearance','cleared'); return (a&&b)||{a,b}; });
await ta('an invalid date typed into the last-SF-328 field is flagged by DATA-02 only when it is not an ISO date', async()=>{
  E1.byId('f-entity-lastSf328Date').value='2025-06-30'; E1.fire(E1.byId('f-entity-lastSf328Date'),'change'); const ok=!E1.J('validate(CUR)').some(f=>f.rule==='DATA-02');
  E1.E('CUR.entity.lastSf328Date="2025-99-99"; refreshFindings();'); const bad=E1.J('validate(CUR)').some(f=>f.rule==='DATA-02'); E1.typeIn('f-entity-lastSf328Date','2025-06-30'); return (ok&&bad)||{ok,bad}; });
await ta('baseline "as of" input (id baselineAsOf): typing a date stores it, an unreal date raises DATA-02 on the field, and a real date clears it',async()=>{
  const id=()=>E1.byId('baselineAsOf'); const has=E1.byId('baselineAsOf')&&id().type!=='checkbox';
  const isDate=id().type==='date'; E1.E('CUR.baseline.asOf="2026-02-30"; refreshFindings();'); const bad=isDate&&E1.J('validate(CUR)').filter(f=>f.rule==='DATA-02'&&f.key==='DATA-02|baseline.asOf').length===1;
  E1.typeIn('baselineAsOf','2026-01-15'); const good=!E1.J('validate(CUR)').some(f=>f.rule==='DATA-02')&&E1.J('CUR.baseline.asOf')==='2026-01-15';
  await E1.E('flushSave()'); const stored=await E1.E('(async function(){return (await storeGet(CUR.id)).baseline.asOf;})()'); return (has&&bad&&good&&stored==='2026-01-15')||{has,bad,good,stored}; });
await ta('flushSave writes the edits; no pending save remains', async()=>{ await E1.E('flushSave()'); return E1.E('SAVE_T')===null||'save still pending'; });
E1.close();
const E2=await openPage(IDE);
await ta('after reload the profile fields hold what was typed', async()=>{
  E2.cards().find(c=>c.dataset.id===idEnt).querySelector('[data-act="open"]').click();
  await waitFor(()=>E2.E('CUR')&&E2.E('CUR.id')===idEnt&&E2.D.getElementById('f-entity-legalName'),'the record to open');
  const v=id=>E2.byId('f-entity-'+id).value; const c=id=>E2.byId('f-entity-'+id).checked;
  const got={legalName:v('legalName'),operatingName:v('operatingName'),address:v('address'),cage:v('cage'),natureOfBusiness:v('natureOfBusiness'),fyEnd:v('fyEnd'),orgType:v('orgType'),publiclyTraded:v('publiclyTraded'),clearance:v('clearance'),
    highestCleared:c('highestCleared'),isSubcontractor:c('isSubcontractor'),proscribedAccess:c('proscribedAccess'),existingMitigation:v('existingMitigation'),lastSf328Date:v('lastSf328Date')};
  const want={legalName:'Fixture Profile Corp',operatingName:'Harbor Test',address:'1 Sample Road, Testville',cage:'1ABC2',natureOfBusiness:'Fictional testing services',fyEnd:'December 31',orgType:'Corporation',publiclyTraded:'No',clearance:'cleared',
    highestCleared:true,isSubcontractor:true,proscribedAccess:true,existingMitigation:'Board resolution',lastSf328Date:'2025-06-30'};
  return JSON.stringify(got)===JSON.stringify(want)||got; });
await ta('the reloaded record has no Error finding about the profile or its data; only the completeness rules (Q7-01, LEV-01, LEV-02) remain, because no area is entered or confirmed', async()=>{ const f=E2.J('validate(CUR)').filter(x=>x.sev==='error'&&!/^(Q7-01|LEV-01|LEV-02)$/.test(x.rule)); return !f.length||f.map(x=>x.rule); });
await ta('Mark reviewed through the findings panel stores the note and survives reload', async()=>{
  /* A new entity has no SMO, so KMP-01 is also an open warning: the button for ENT-03 is picked by its key. */
  E2.typeIn('f-entity-orgType',''); await waitFor(()=>E2.D.querySelector('#findPanel [data-act="review"][data-key="ENT-03|"]'),'a Mark reviewed button for ENT-03');
  E2.E('window.uiPrompt=async function(){return "Fictional review note.";}'); E2.D.querySelector('#findPanel [data-act="review"][data-key="ENT-03|"]').click();
  await waitFor(()=>E2.D.querySelector('#findPanel [data-act="unreview"][data-key="ENT-03|"]'),'the warning to show as reviewed'); await E2.E('flushSave()');
  const n=E2.J('CUR.dismissed["ENT-03|"].note'); E2.close();
  const E3=await openPage(IDE); E3.cards().find(c=>c.dataset.id===idEnt).querySelector('[data-act="open"]').click(); await waitFor(()=>E3.E('CUR')&&E3.E('CUR.id')===idEnt,'reopen');
  const kept=E3.J('CUR.dismissed["ENT-03|"]&&CUR.dismissed["ENT-03|"].note'); const rev=E3.J('tally(validate(CUR))');
  const open=E3.J('validate(CUR).filter(function(f){return f.sev==="warn"&&!f.reviewed;}).map(function(f){return f.rule;})'); E3.close();
  return (n==='Fictional review note.'&&kept===n&&rev.reviewed===1&&JSON.stringify(open)==='["KMP-01"]'&&rev.warnings===1)||{n,kept,rev,open}; });

/* ═══════════════ Lever tables and the baseline evaluation through the UI (S3) ═══════════════ */
H('Lever tables (L1, L5) and the evaluation view through the UI');
const IDL=newIdb();
const L1w=await openPage(IDL); let idLev;
const clickAdd=(S,lever,list)=>S.D.querySelector('#lever'+lever+' [data-act="addrow"][data-list="'+list+'"]').click();
const hiddenCard=(S,id)=>S.byId(id).classList.contains('hidden');
await ta('the step bar offers profile, L1 to L9 (L4 is the SMO step), Other factors and the evaluation; each step shows only its own card', async()=>{
  idLev=await createEntityViaUi(L1w,'Lever Test Corp');
  const ids=[...L1w.D.querySelectorAll('#stepBar [data-step]')].map(b=>b.dataset.step);
  const cards=['entForm','leverL1','leverL2','leverL3','leverL4','leverL5','leverL6','leverL7','leverL8','leverL9','leverOTHER','evalView'];
  const only=(id)=>cards.every(c=>hiddenCard(L1w,c)===(c!==id));
  const profileOnly=only('entForm');
  L1w.byId('step-L1').click(); const l1=only('leverL1');
  L1w.byId('step-L2').click(); const l2=only('leverL2');
  L1w.byId('step-L3').click(); const l3=only('leverL3');
  L1w.byId('step-L4').click(); const l4=only('leverL4');
  L1w.byId('step-L5').click(); const l5=only('leverL5');
  L1w.byId('step-L6').click(); const l6=only('leverL6'); L1w.byId('step-L7').click(); const l7=only('leverL7'); L1w.byId('step-L8').click(); const l8=only('leverL8');
  L1w.byId('step-L9').click(); const l9=only('leverL9'); L1w.byId('step-OTHER').click(); const oth=only('leverOTHER');
  L1w.byId('step-eval').click(); const ev=only('evalView');
  L1w.byId('step-L1').click();
  return (JSON.stringify(ids)==='["profile","L1","L2","L3","L4","L5","L6","L7","L8","L9","OTHER","eval"]'&&profileOnly&&l1&&l2&&l3&&l4&&l5&&l6&&l7&&l8&&l9&&oth&&ev)||{ids,profileOnly,l1,l2,l3,l4,l5,l6,l7,l8,l9,oth,ev}; });
await ta('Add foreign owner: a real click adds a row to the record and a row of controls with the documented ids', async()=>{
  clickAdd(L1w,'L1','owners'); const id=L1w.E('CUR.baseline.owners[0].id'); const fields=L1w.J('LISTS.owners.fields.map(function(f){return f.k;})');
  const missing=fields.filter(k=>!L1w.D.getElementById('l-'+id+'-'+k)); return (L1w.E('CUR.baseline.owners.length')===1&&!missing.length&&fields.length>=15)||{n:L1w.E('CUR.baseline.owners.length'),missing}; });
await ta('editing a text field, a select, a percentage and a checkbox updates the row', async()=>{
  const id=L1w.E('CUR.baseline.owners[0].id');
  L1w.typeIn('l-'+id+'-name','Alpine Fictional Holdings'); L1w.typeIn('l-'+id+'-kind','Fund'); L1w.typeIn('l-'+id+'-country','Ruritania'); L1w.typeIn('l-'+id+'-pctEquity','4.99'); L1w.typeIn('l-'+id+'-pctVoting','51');
  setCheck(L1w,'l-'+id+'-govt',true);
  const o=L1w.J('CUR.baseline.owners[0]'); return (o.name==='Alpine Fictional Holdings'&&o.kind==='Fund'&&o.country==='Ruritania'&&o.pctEquity==='4.99'&&o.pctVoting==='51'&&o.govt===true)||o; });
await ta('the findings panel follows the table: Q1-04 (government owner), Q4-D4 (51 of the vote) and Q1-01 are driven by the edits', async()=>{
  const id=L1w.E('CUR.baseline.owners[0].id'); L1w.typeIn('l-'+id+'-investorsIdentified','No');
  const ids=[...L1w.D.querySelectorAll('#findPanel .find')].map(e=>e.dataset.rule); return (ids.includes('Q1-04')&&ids.includes('Q4-D4')&&ids.includes('Q1-01')&&ids.includes('Q1-D1'))||ids; });
await ta('a second row can be added; remove deletes exactly that row from the record and the page', async()=>{
  clickAdd(L1w,'L1','owners'); const [a,b]=L1w.J('CUR.baseline.owners.map(function(o){return o.id;})');
  L1w.typeIn('l-'+b+'-name','Birch Sample Fund'); const two=L1w.E('CUR.baseline.owners.length')===2;
  L1w.D.querySelector('#row-'+a+' [data-act="rmrow"]').click();
  const left=L1w.J('CUR.baseline.owners.map(function(o){return o.name;})'); return (two&&JSON.stringify(left)==='["Birch Sample Fund"]'&&!L1w.D.getElementById('row-'+a)&&!!L1w.D.getElementById('row-'+b))||{two,left}; });
await ta('the row typed after the re-render still holds its text and edits it again', async()=>{
  const b=L1w.E('CUR.baseline.owners[0].id'); L1w.typeIn('l-'+b+'-pctEquity','5'); return (L1w.byId('l-'+b+'-name').value==='Birch Sample Fund'&&L1w.E('CUR.baseline.owners[0].pctEquity')==='5')||L1w.E('CUR.baseline.owners[0]'); });
await ta('L5: a parent and an affiliate can be added and edited; STR-01 and Q2-D1 follow the figures', async()=>{
  L1w.byId('step-L5').click(); clickAdd(L1w,'L5','parents'); clickAdd(L1w,'L5','affiliates');
  const p=L1w.E('CUR.baseline.parents[0].id'), a=L1w.E('CUR.baseline.affiliates[0].id');
  L1w.typeIn('l-'+p+'-name','Northwind Fictional Parent'); L1w.typeIn('l-'+p+'-country','Ruritania'); L1w.typeIn('l-'+p+'-pctOfEntity','50'); L1w.typeIn('l-'+p+'-level','Ultimate'); L1w.typeIn('l-'+p+'-clearance','Not cleared');
  L1w.typeIn('l-'+a+'-name','Cedar Test Ltd'); L1w.typeIn('l-'+a+'-relation','Joint venture'); L1w.typeIn('l-'+a+'-country','Freedonia'); L1w.typeIn('l-'+a+'-pctOwned','9.99');
  const early=[...L1w.D.querySelectorAll('#findPanel .find')].map(e=>e.dataset.rule);
  L1w.typeIn('l-'+a+'-pctOwned','10');
  const late=[...L1w.D.querySelectorAll('#findPanel .find')].map(e=>e.dataset.rule);
  return (early.includes('STR-01')&&early.includes('STR-04')&&!early.includes('Q2-D1')&&late.includes('Q2-D1')&&late.includes('Q2-01'))||{early,late}; });
await ta('the completeness confirmations are checkboxes that set and clear baseline.complete and write an audit entry', async()=>{
  setCheck(L1w,'complete-L1',true); setCheck(L1w,'complete-L5',true);
  const on=L1w.J('CUR.baseline.complete'); const audit=L1w.J('CUR.audit.filter(function(a){return a.action==="Area confirmed complete";}).map(function(a){return a.detail;})');
  setCheck(L1w,'complete-L5',false); const off=L1w.E('CUR.baseline.complete.L5');
  setCheck(L1w,'complete-L5',true);
  return (on.L1===true&&on.L5===true&&JSON.stringify(audit)==='["L1","L5"]'&&off===false&&on.L2===false)||{on,audit,off}; });
await ta('editing a row re-checks nothing else: the confirmation checkboxes keep their state after a row is added', async()=>{
  clickAdd(L1w,'L5','affiliates'); const ok=L1w.byId('complete-L1').checked&&L1w.byId('complete-L5').checked; const id=L1w.E('CUR.baseline.affiliates[1].id'); L1w.E('removeLeverRow(CUR,"affiliates",'+JSON.stringify(id)+'); renderLevers();'); return ok||'a confirmation was lost'; });

/* T8 for the evaluation view, and the answers it shows */
await ta('the evaluation view lists the ten items in order with the form wording', async()=>{
  L1w.byId('step-eval').click(); const rows=[...L1w.D.querySelectorAll('#evalTable tbody tr')]; const keys=rows.map(r=>r.dataset.item);
  const wording=L1w.J('FORM_ITEMS.map(function(i){return i.wording;})'); const shown=rows.map(r=>r.children[1].textContent);
  return (JSON.stringify(keys)==='["1","2","3","4","5","6","7a","7b","8","9"]'&&JSON.stringify(shown)===JSON.stringify(wording))||keys; });
await ta('T8: the evaluation view shows the three statements and the disclaimer verbatim, in order', async()=>{
  const got=[...L1w.D.querySelectorAll('#evalStatements [data-statement]')].map(p=>[p.dataset.statement,p.textContent]);
  const want=Object.entries(Object.assign({},STATEMENT_TEXT,{disclaimer:DISCLAIMER_TEXT})); return JSON.stringify(got)===JSON.stringify(want)||got; });
await ta('T8: the evaluation view shows the form edition (REV. 7/2026)', async()=>{
  const ed=L1w.byId('evalEdition').textContent; return (/rev\.\s*7\/2026/i.test(ed)&&ed===L1w.E('FORM_EDITION'))||ed; });
await ta('the evaluation view shows each answer from the record: Q1 Yes (5), Q2 Yes (10), Q4 Yes (51 of the vote); every other item Undetermined because its area is unconfirmed (L2, L3, L7, L8, L9, Other)', async()=>{
  const g=k=>L1w.D.querySelector('#evalTable tr[data-item="'+k+'"] .ans').dataset.answer; const a=['1','2','3','4','5','6','7a','7b','8','9'].map(g);
  return (JSON.stringify(a)==='["yes","yes","undetermined","yes","undetermined","undetermined","undetermined","undetermined","undetermined","undetermined"]')||a; });
await ta('an Undetermined item reads "Undetermined", names the unconfirmed area, and the page has no "Not yet evaluated" state', async()=>{
  const row=L1w.D.querySelector('#evalTable tr[data-item="5"]'); const chip=row.querySelector('.ans .chip').textContent;
  return (chip==='Undetermined'&&/L7 Foreign debt is not confirmed complete/.test(row.textContent)&&!/not yet evaluated/i.test(L1w.byId('evalView').textContent))||chip; });
await ta('a Yes item shows the derivation rule IDs and their reasons in the page', async()=>{
  const r=L1w.D.querySelector('#evalTable tr[data-item="1"]').textContent; return (/Q1-D1/.test(r)&&/Birch Sample Fund/.test(r)&&/5% or more/.test(r))||r; });
await ta('the evaluation page shows the tier indication and the 117.11(b) factors, no outcome class (DESIGN.md 12.3), and says so', async()=>{
  const v=L1w.byId('evalView'); const t=v.textContent; const tier=L1w.byId('evalTierText').textContent; const live=L1w.J('(function(){var e=evaluateBaseline(CUR);return e.tier.text;})()');
  const noClass=!L1w.D.querySelector('#evalView [data-class],#evalView #resClass,#evalView #evalClass')&&!/Cannot classify yet|Adds FOCI indicators|Not reduced by these changes/.test(t)&&!/(^|[^a-z])Negated([^a-z]|$)/.test(t.replace(/There is no outcome class[^.]*\./,''));
  return (/no outcome class/i.test(t)&&tier.length>0&&tier===live&&L1w.byId('evalTierNotice').textContent===L1w.E('TIER_NOTICE')&&L1w.D.querySelectorAll('#evalFactors tbody tr').length===8&&noClass&&/No cost figure is shown/.test(L1w.byId('evalCost').textContent))||{tier,live,noClass,t:t.slice(0,300)}; });
await ta('unconfirming L1 turns the answers that need no Yes into Undetermined on the page; a Yes stays Yes', async()=>{
  L1w.byId('step-L5').click(); setCheck(L1w,'complete-L5',false);
  L1w.byId('step-eval').click(); const g=k=>L1w.D.querySelector('#evalTable tr[data-item="'+k+'"] .ans').dataset.answer; const a=[g('1'),g('2')]; setCheck(L1w,'complete-L5',true);
  return (JSON.stringify(a)==='["yes","yes"]')||a; });
await ta('with a blank record the evaluation shows Undetermined for Q1 and Q2 and the cause "not confirmed complete"', async()=>{
  const S=await openPage(newIdb()); await createEntityViaUi(S,'Blank Eval Corp'); S.byId('step-eval').click();
  const g=k=>S.D.querySelector('#evalTable tr[data-item="'+k+'"] .ans').dataset.answer; const t=S.D.querySelector('#evalTable tr[data-item="1"]').textContent; const a1=g('1'), a2=g('2'); S.close();
  return (a1==='undetermined'&&a2==='undetermined'&&/not confirmed complete/i.test(t))||[a1,a2,t]; });
await ta('flushSave, reload: owners, parents, affiliates and confirmations persist and the controls show them', async()=>{
  await L1w.E('flushSave()'); L1w.close();
  const R=await openPage(IDL); R.cards().find(c=>c.dataset.id===idLev).querySelector('[data-act="open"]').click(); await waitFor(()=>R.E('CUR')&&R.E('CUR.id')===idLev&&R.D.getElementById('leverL1'),'the record to open');
  const o=R.J('CUR.baseline.owners'); const p=R.J('CUR.baseline.parents'); const a=R.J('CUR.baseline.affiliates'); const cm=R.J('CUR.baseline.complete');
  const ctl=R.byId('l-'+o[0].id+'-name').value==='Birch Sample Fund'&&R.byId('l-'+p[0].id+'-pctOfEntity').value==='50'&&R.byId('l-'+a[0].id+'-pctOwned').value==='10'&&R.byId('l-'+p[0].id+'-clearance').value==='Not cleared'&&R.byId('complete-L1').checked&&R.byId('complete-L5').checked;
  R.byId('step-eval').click(); const q1=R.D.querySelector('#evalTable tr[data-item="1"] .ans').dataset.answer;
  R.close(); return (o.length===1&&p.length===1&&a.length===1&&cm.L1===true&&cm.L5===true&&ctl&&q1==='yes')||{o,p,a,cm,ctl,q1}; });

H('Lever tables: hostile text renders as text');
const HOSTILE='<img src=x onerror="window.__pwn=1"><script>window.__pwn=2</script>';
await ta('markup typed into owner, parent and affiliate names becomes text in the tables, the findings panel and the evaluation', async()=>{
  const S=await openPage(newIdb()); await createEntityViaUi(S,'Hostile Table Corp');
  S.byId('step-L1').click(); clickAdd(S,'L1','owners'); const o=S.E('CUR.baseline.owners[0].id'); S.typeIn('l-'+o+'-name',HOSTILE); S.typeIn('l-'+o+'-country','Ruritania'); S.typeIn('l-'+o+'-pctEquity','6'); S.typeIn('l-'+o+'-contingent',HOSTILE);
  S.byId('step-L5').click(); clickAdd(S,'L5','parents'); clickAdd(S,'L5','affiliates'); const p=S.E('CUR.baseline.parents[0].id'), a=S.E('CUR.baseline.affiliates[0].id');
  S.typeIn('l-'+p+'-name',HOSTILE); S.typeIn('l-'+p+'-country','Ruritania'); S.typeIn('l-'+p+'-pctOfEntity','20'); S.typeIn('l-'+a+'-name',HOSTILE); S.typeIn('l-'+a+'-country','Freedonia'); S.typeIn('l-'+a+'-pctOwned','11');
  S.byId('step-L1').click(); clickAdd(S,'L1','owners');   /* a re-render writes the table again from the record */
  S.byId('step-eval').click();
  const scope=['leverL1','leverL5','findPanel','evalView'].map(id=>S.byId(id));
  const els=scope.reduce((n,e)=>n+e.querySelectorAll('img,script,svg,iframe').length,0);
  const inputOk=S.byId('l-'+o+'-name').value===HOSTILE&&S.byId('l-'+p+'-name').value===HOSTILE;
  const textOk=S.byId('findPanel').textContent.includes('<img src=x')&&S.byId('evalView').textContent.includes('<img src=x');
  const pwn=S.w.__pwn; const stored=S.E('CUR.baseline.owners[0].name')===HOSTILE; S.close();
  return (els===0&&inputOk&&textOk&&pwn===undefined&&stored)||{els,inputOk,textOk,pwn,stored}; });
await ta('hostile text in the Hostile table survives a save and a reload as the same characters', async()=>{
  const I=newIdb(); const S=await openPage(I); const id=await createEntityViaUi(S,'Hostile Reload Corp'); S.byId('step-L1').click(); clickAdd(S,'L1','owners'); const o=S.E('CUR.baseline.owners[0].id'); S.typeIn('l-'+o+'-name',HOSTILE); await S.E('flushSave()'); S.close();
  const R=await openPage(I); R.cards().find(c=>c.dataset.id===id).querySelector('[data-act="open"]').click(); await waitFor(()=>R.E('CUR')&&R.E('CUR.id')===id,'reopen'); const v=R.byId('l-'+o+'-name').value; const n=R.D.querySelectorAll('#leverL1 img').length; R.close(); return (v===HOSTILE&&n===0)||{v,n}; });
await ta('a prototype-polluting key cannot be written through a row control', async()=>{
  const S=await openPage(newIdb()); await createEntityViaUi(S,'Proto Corp'); S.byId('step-L1').click(); clickAdd(S,'L1','owners'); const o=S.E('CUR.baseline.owners[0].id');
  const el=S.byId('l-'+o+'-name'); el.dataset.field='__proto__'; el.value='x'; S.fire(el,'input'); el.dataset.field='name';
  const el2=S.byId('l-'+o+'-name'); el2.dataset.field='bogusField'; el2.value='y'; S.fire(el2,'input'); el2.dataset.field='name';
  const r=S.J('{pol:({}).polluted,bogus:("bogusField" in CUR.baseline.owners[0]),proto:Object.keys(CUR.baseline.owners[0]).indexOf("__proto__")}'); S.close(); return (r.pol===undefined&&r.bogus===false&&r.proto===-1)||r; });
L1w.close();

/* ═══════════════ L2, L3 and L4 through the UI (S4) ═══════════════ */
H('Lever tables (L2, L3, L4) through the UI');
const IDP=newIdb();
const U1=await openPage(IDP); let idPeople;
const rulesInPanel=S=>[...S.D.querySelectorAll('#findPanel .find')].map(e=>e.dataset.rule);
const roleCount=p=>Object.values(p.roles).filter(v=>v===true).length;
const ansOnPage=(S,k)=>S.D.querySelector('#evalTable tr[data-item="'+k+'"] .ans').dataset.answer;
await ta('L2: Add foreign right adds a row with every documented control id; the controls edit the record', async()=>{
  idPeople=await createEntityViaUi(U1,'People Test Corp'); U1.byId('step-L2').click(); clickAdd(U1,'L2','rights');
  const id=U1.E('CUR.baseline.rights[0].id'); const fields=U1.J('LISTS.rights.fields.map(function(f){return f.k;})'); const miss=fields.filter(k=>!U1.D.getElementById('l-'+id+'-'+k));
  U1.typeIn('l-'+id+'-holder','Alpine Fictional Holdings'); U1.typeIn('l-'+id+'-country','Ruritania'); U1.typeIn('l-'+id+'-kind','Veto or consent over decisions'); U1.typeIn('l-'+id+'-basis','Contract, side letter or investor rights'); U1.typeIn('l-'+id+'-decisions','Annual budget');
  setCheck(U1,'l-'+id+'-waived',true); const g=U1.J('CUR.baseline.rights[0]');
  return (!miss.length&&fields.length>=10&&g.holder==='Alpine Fictional Holdings'&&g.kind==='Veto or consent over decisions'&&g.basis==='Contract, side letter or investor rights'&&g.decisions==='Annual budget'&&g.waived===true)||{miss,g}; });
await ta('a waived veto in the table drives Q4-D2 in the findings panel, with the reason showing it is waived (OD-5)', async()=>{
  const r=rulesInPanel(U1); const txt1=U1.D.querySelector('#findPanel .find[data-rule="Q4-D2"]'); return (r.includes('Q4-D2')&&txt1&&/waived/.test(txt1.textContent))||r; });
await ta('the voting-seats field is on the L2 step, stores text, and Q4-D4 follows the seats the elect rights cover (3 of 5 fires, 2.5 does not)', async()=>{
  U1.typeIn('f-baseline-board-votingSeats','5'); clickAdd(U1,'L2','rights'); const id=U1.E('CUR.baseline.rights[1].id');
  U1.typeIn('l-'+id+'-holder','Birch Sample Fund'); U1.typeIn('l-'+id+'-country','Freedonia'); U1.typeIn('l-'+id+'-kind','Elect or appoint directors'); U1.typeIn('l-'+id+'-seats','3');
  const on=rulesInPanel(U1).includes('Q4-D4'); U1.typeIn('l-'+id+'-seats','2.5'); const off=!rulesInPanel(U1).includes('Q4-D4'); const inL2=!!U1.D.querySelector('#leverL2 #f-baseline-board-votingSeats');
  return (U1.E('CUR.baseline.board.votingSeats')==='5'&&on&&off&&inL2&&rulesInPanel(U1).includes('Q4-D1'))||{on,off,inL2}; });
await ta('remove deletes exactly that right from the record and the page', async()=>{
  const [a,b]=U1.J('CUR.baseline.rights.map(function(x){return x.id;})'); U1.D.querySelector('#row-'+b+' [data-act="rmrow"]').click();
  return (JSON.stringify(U1.J('CUR.baseline.rights.map(function(x){return x.id;})'))===JSON.stringify([a])&&!U1.D.getElementById('row-'+b)&&!!U1.D.getElementById('row-'+a))||'wrong rows'; });
await ta('L3: Add person adds a row with every control, including the nine role check boxes and the new foreign-person fields', async()=>{
  U1.byId('step-L3').click(); clickAdd(U1,'L3','people'); const id=U1.E('CUR.baseline.people[0].id'); const fields=U1.J('LISTS.people.fields.filter(function(f){return f.t!=="roles";}).map(function(f){return f.k;})');
  const miss=fields.filter(k=>!U1.D.getElementById('l-'+id+'-'+k)); const roles=U1.J('ROLE_KEYS.map(function(x){return x[0];})'); const missR=roles.filter(k=>!U1.D.getElementById('l-'+id+'-roles-'+k));
  return (!miss.length&&!missR.length&&roles.length===9&&fields.includes('foreignAddress')&&fields.includes('foreignRoleParty')&&U1.D.querySelectorAll('#row-'+id+' input[data-field="roles"]:checked').length===0)||{miss,missR}; });
await ta('typing a foreign person with no role ticked: no Q3-D1, no Q8-D1, no KMP-03; the person is blank input for Q3 and Q8', async()=>{
  const id=U1.E('CUR.baseline.people[0].id'); U1.typeIn('l-'+id+'-name','Ada Fictional'); U1.typeIn('l-'+id+'-title','Chair'); U1.typeIn('l-'+id+'-citizenship','Ruritania'); U1.typeIn('l-'+id+'-foreignRole','Consultant');
  const r=rulesInPanel(U1); const bad=['Q3-D1','Q8-D1','KMP-03'].filter(x=>r.includes(x)); return !bad.length||bad; });
await ta('ticking Director through the role check box sets roles.director and fires Q3-D1, KMP-03 and Q8-D1; unticking clears them', async()=>{
  const id=U1.E('CUR.baseline.people[0].id'); setCheck(U1,'l-'+id+'-roles-director',true); const on=rulesInPanel(U1), rec=U1.J('CUR.baseline.people[0].roles');
  setCheck(U1,'l-'+id+'-roles-director',false); const off=rulesInPanel(U1); const okOn=['Q3-D1','KMP-03','Q8-D1'].every(x=>on.includes(x)); const okOff=['Q3-D1','KMP-03','Q8-D1'].every(x=>!off.includes(x));
  return (okOn&&okOff&&rec.director===true&&U1.E('CUR.baseline.people[0].roles.director')===false)||{on,off,rec}; });
await ta('Observer only: Q3-02 fires and Q3-D1 does not; adding Officer makes Q3-D1 fire and Q3-02 stop', async()=>{
  const id=U1.E('CUR.baseline.people[0].id'); setCheck(U1,'l-'+id+'-roles-observer',true); const a=rulesInPanel(U1);
  setCheck(U1,'l-'+id+'-roles-officer',true); const b=rulesInPanel(U1); setCheck(U1,'l-'+id+'-roles-officer',false);
  return (a.includes('Q3-02')&&!a.includes('Q3-D1')&&b.includes('Q3-D1')&&!b.includes('Q3-02'))||{a,b}; });
await ta('a role check box with an unknown or prototype role name writes nothing', async()=>{
  const id=U1.E('CUR.baseline.people[0].id'); const el=U1.byId('l-'+id+'-roles-director'); ['bogusRole','constructor','__proto__'].forEach(n=>{ el.dataset.role=n; el.checked=true; U1.fire(el,'change'); }); el.dataset.role='director'; el.checked=false; U1.fire(el,'change');
  const r=U1.J('{keys:Object.keys(CUR.baseline.people[0].roles),pol:({}).polluted,ctor:Object.prototype.hasOwnProperty.call(CUR.baseline.people[0].roles,"constructor"),dir:CUR.baseline.people[0].roles.director}'); return (r.keys.length===9&&r.pol===undefined&&r.ctor===false&&r.dir===false)||r; });
await ta('foreignRole, foreignRoleParty and foreignAddress are stored on the person', async()=>{
  const id=U1.E('CUR.baseline.people[0].id'); U1.typeIn('l-'+id+'-foreignRoleParty','Gamma Fictional Holdings'); U1.typeIn('l-'+id+'-foreignAddress','9 Sample Quay, Testport'); U1.typeIn('l-'+id+'-foreignRoleCountry','Freedonia');
  const p=U1.J('CUR.baseline.people[0]'); return (p.foreignRole==='Consultant'&&p.foreignRoleParty==='Gamma Fictional Holdings'&&p.foreignAddress==='9 Sample Quay, Testport'&&p.foreignRoleCountry==='Freedonia')||p; });
await ta('L4: with no SMO the table says so and KMP-01 shows; Add the senior management official adds a person with the SMO role and opens the L3 step', async()=>{
  U1.byId('step-L4').click(); const empty=/No person is recorded with the SMO role/.test(U1.byId('smoTable').textContent)&&!U1.D.querySelector('#smoTable [data-smo]'); const k1=rulesInPanel(U1).includes('KMP-01');
  U1.D.querySelector('#leverL4 [data-act="addsmo"]').click(); const p=U1.J('CUR.baseline.people[CUR.baseline.people.length-1]'); const l3=!hiddenCard(U1,'leverL3')&&hiddenCard(U1,'leverL4');
  return (empty&&k1&&p.roles.smo===true&&roleCount(p)===1&&U1.J('CUR.baseline.people.length')===2&&l3&&!rulesInPanel(U1).includes('KMP-01'))||{empty,k1,p,l3}; });
await ta('the SMO table follows the L3 row: its name and citizenship appear after typing; a U.S. SMO raises no KMP-02, a foreign one does', async()=>{
  const id=U1.E('CUR.baseline.people[1].id'); U1.typeIn('l-'+id+'-name','Sam Fictional'); U1.typeIn('l-'+id+'-citizenship','US'); U1.typeIn('l-'+id+'-residesUS','Yes'); U1.byId('step-L4').click();
  const row=U1.D.querySelector('#smoTable [data-smo="'+id+'"]'); const shown=row&&/Sam Fictional/.test(row.textContent)&&/US/.test(row.textContent); const a=!rulesInPanel(U1).includes('KMP-02');
  U1.typeIn('l-'+id+'-citizenship','Ruritania'); const b=rulesInPanel(U1).includes('KMP-02'); const row2=U1.D.querySelector('#smoTable [data-smo="'+id+'"]'); const shown2=/Ruritania/.test(row2.textContent); U1.typeIn('l-'+id+'-citizenship','US');
  return (shown&&a&&b&&shown2)||{shown,a,b,shown2}; });
await ta('a second SMO makes KMP-01 fire (two persons); unticking SMO on it removes it from the SMO table and clears KMP-01', async()=>{
  U1.byId('step-L4').click(); U1.D.querySelector('#leverL4 [data-act="addsmo"]').click(); const two=rulesInPanel(U1).includes('KMP-01')&&U1.D.querySelectorAll('#smoTable [data-smo]').length===2;
  const id=U1.E('CUR.baseline.people[2].id'); setCheck(U1,'l-'+id+'-roles-smo',false); U1.byId('step-L4').click(); const one=U1.D.querySelectorAll('#smoTable [data-smo]').length===1&&!rulesInPanel(U1).includes('KMP-01');
  U1.D.querySelector('#row-'+id+' [data-act="rmrow"]').click(); return (two&&one&&U1.J('CUR.baseline.people.length')===2&&!U1.D.getElementById('row-'+id))||{two,one}; });
await ta('the completeness check boxes for L2 and L3 set baseline.complete, write audit entries and are unchecked by default', async()=>{
  U1.byId('step-L2').click(); const before=!U1.byId('complete-L2').checked&&!U1.byId('complete-L3').checked; setCheck(U1,'complete-L2',true); U1.byId('step-L3').click(); setCheck(U1,'complete-L3',true);
  const c=U1.J('CUR.baseline.complete'); const audit=U1.J('CUR.audit.filter(function(a){return a.action==="Area confirmed complete";}).map(function(a){return a.detail;})');
  return (before&&c.L2===true&&c.L3===true&&c.L1===false&&JSON.stringify(audit)==='["L2","L3"]')||{before,c,audit}; });
await ta('evaluation on the page: Ada is a foreign observer only, so Q3 and Q8 are No (OD-4) and the waived veto keeps Q4 Yes while L1, L5 and L7 are unconfirmed', async()=>{
  U1.byId('step-eval').click(); const a=['3','4','8'].map(k=>ansOnPage(U1,k)); return JSON.stringify(a)==='["no","yes","no"]'||a; });
await ta('with Ada (no role) ticked as a director on the page, the evaluation shows Q3 Yes and Q8 Yes with their reasons', async()=>{
  const id=U1.E('CUR.baseline.people[0].id'); setCheck(U1,'l-'+id+'-roles-director',true); U1.byId('step-eval').click();
  const r3=U1.D.querySelector('#evalTable tr[data-item="3"]').textContent, r8=U1.D.querySelector('#evalTable tr[data-item="8"]').textContent, r4=U1.D.querySelector('#evalTable tr[data-item="4"]').textContent;
  return (ansOnPage(U1,'3')==='yes'&&ansOnPage(U1,'8')==='yes'&&/Q3-D1/.test(r3)&&/Ada Fictional/.test(r3)&&/Q8-D1/.test(r8)&&/Gamma Fictional Holdings/.test(r8)&&/Q4-D2/.test(r4))||{r3,r8}; });
await ta('flushSave, reload: rights, people, roles, SMO, voting seats, foreign-person fields and confirmations persist, and the controls show them', async()=>{
  await U1.E('flushSave()'); U1.close();
  const R=await openPage(IDP); R.cards().find(c=>c.dataset.id===idPeople).querySelector('[data-act="open"]').click(); await waitFor(()=>R.E('CUR')&&R.E('CUR.id')===idPeople&&R.D.getElementById('leverL3'),'the record to open');
  const g=R.J('CUR.baseline.rights'), ps=R.J('CUR.baseline.people'), cm=R.J('CUR.baseline.complete'); const a=ps[0], s=ps[1];
  const ctl=R.byId('l-'+g[0].id+'-waived').checked&&R.byId('l-'+g[0].id+'-kind').value==='Veto or consent over decisions'&&R.byId('l-'+a.id+'-foreignAddress').value==='9 Sample Quay, Testport'&&R.byId('l-'+a.id+'-foreignRoleParty').value==='Gamma Fictional Holdings'
    &&R.byId('l-'+a.id+'-roles-director').checked&&R.byId('l-'+a.id+'-roles-observer').checked&&!R.byId('l-'+a.id+'-roles-smo').checked&&R.byId('l-'+s.id+'-roles-smo').checked&&R.byId('complete-L2').checked&&R.byId('complete-L3').checked&&!R.byId('complete-L1').checked
    &&R.byId('f-baseline-board-votingSeats').value==='5';
  R.byId('step-L4').click(); const smo=R.D.querySelectorAll('#smoTable [data-smo]').length===1&&/Sam Fictional/.test(R.byId('smoTable').textContent);
  const keep=a.foreignAddress==='9 Sample Quay, Testport'&&a.roles.director===true&&a.roles.observer===true&&s.roles.smo===true&&g.length===1&&g[0].waived===true&&cm.L2===true&&cm.L3===true;
  R.byId('step-eval').click(); const q3=ansOnPage(R,'3'); R.close(); return (ctl&&smo&&keep&&q3==='yes')||{ctl,smo,keep,q3}; });

H('L2, L3 and L4: hostile text renders as text');
await ta('markup typed into people, rights, SMO and foreign-person fields becomes text in the tables, the SMO table, the findings panel and the evaluation', async()=>{
  const S=await openPage(newIdb()); await createEntityViaUi(S,'Hostile People Corp');
  S.byId('step-L2').click(); clickAdd(S,'L2','rights'); const g=S.E('CUR.baseline.rights[0].id'); S.typeIn('l-'+g+'-holder',HOSTILE); S.typeIn('l-'+g+'-country','Ruritania'); S.typeIn('l-'+g+'-kind','Veto or consent over decisions'); S.typeIn('l-'+g+'-decisions',HOSTILE);
  S.byId('step-L3').click(); clickAdd(S,'L3','people'); const p=S.E('CUR.baseline.people[0].id');
  S.typeIn('l-'+p+'-name',HOSTILE); S.typeIn('l-'+p+'-title',HOSTILE); S.typeIn('l-'+p+'-citizenship','Ruritania'); S.typeIn('l-'+p+'-foreignRole',HOSTILE); S.typeIn('l-'+p+'-foreignRoleParty',HOSTILE); S.typeIn('l-'+p+'-foreignAddress',HOSTILE); S.typeIn('l-'+p+'-appointedBy',HOSTILE); S.typeIn('l-'+p+'-reportsToParty',HOSTILE);
  setCheck(S,'l-'+p+'-roles-smo',true); setCheck(S,'l-'+p+'-roles-officer',true); setCheck(S,'l-'+p+'-reportsToForeign',true);
  S.byId('step-L4').click(); clickAdd(S,'L3','people'); /* a re-render writes the tables again from the record */ 
  S.byId('step-L4').click(); S.byId('step-eval').click();
  const scope=['leverL2','leverL3','leverL4','findPanel','evalView'].map(id=>S.byId(id)); const els=scope.reduce((n,e)=>n+e.querySelectorAll('img,script,svg,iframe').length,0);
  const inputOk=S.byId('l-'+p+'-name').value===HOSTILE&&S.byId('l-'+p+'-foreignAddress').value===HOSTILE&&S.byId('l-'+g+'-holder').value===HOSTILE;
  S.byId('step-L4').click(); const smoTxt=S.byId('smoTable').textContent.includes('<img src=x'); const panelTxt=S.byId('findPanel').textContent.includes('<img src=x'); S.byId('step-eval').click(); const evTxt=S.byId('evalView').textContent.includes('<img src=x');
  const pwn=S.w.__pwn; const stored=S.E('CUR.baseline.people[0].foreignAddress')===HOSTILE; S.close();
  return (els===0&&inputOk&&smoTxt&&panelTxt&&evTxt&&pwn===undefined&&stored)||{els,inputOk,smoTxt,panelTxt,evTxt,pwn,stored}; });
await ta('hostile foreignAddress and title survive a save and reload as the same characters, and the reloaded page has no injected element', async()=>{
  const I=newIdb(); const S=await openPage(I); const id=await createEntityViaUi(S,'Hostile Reload People'); S.byId('step-L3').click(); clickAdd(S,'L3','people'); const p=S.E('CUR.baseline.people[0].id'); S.typeIn('l-'+p+'-foreignAddress',HOSTILE); S.typeIn('l-'+p+'-title',HOSTILE); setCheck(S,'l-'+p+'-roles-smo',true); await S.E('flushSave()'); S.close();
  const R=await openPage(I); R.cards().find(c=>c.dataset.id===id).querySelector('[data-act="open"]').click(); await waitFor(()=>R.E('CUR')&&R.E('CUR.id')===id,'reopen'); R.byId('step-L4').click();
  const v=R.byId('l-'+p+'-foreignAddress').value, v2=R.byId('l-'+p+'-title').value; const n=R.D.querySelectorAll('#leverL3 img,#leverL4 img,#leverL3 script,#leverL4 script').length; R.close(); return (v===HOSTILE&&v2===HOSTILE&&n===0)||{v,v2,n}; });
await ta('a role or lever row control cannot write a prototype key on a right or a person', async()=>{
  const S=await openPage(newIdb()); await createEntityViaUi(S,'Proto People Corp'); S.byId('step-L2').click(); clickAdd(S,'L2','rights'); const g=S.E('CUR.baseline.rights[0].id');
  const el=S.byId('l-'+g+'-holder'); el.dataset.field='__proto__'; el.value='x'; S.fire(el,'input'); el.dataset.field='constructor'; S.fire(el,'input'); el.dataset.field='holder';
  const r=S.J('{pol:({}).polluted,keys:Object.keys(CUR.baseline.rights[0]).filter(function(k){return k==="__proto__"||k==="constructor";})}'); S.close(); return (r.pol===undefined&&!r.keys.length)||r; });

/* ═══════════════ L6 to L9 and Other factors through the UI (S5) ═══════════════ */
H('Lever tables (L6, L7, L8, L9, Other factors) through the UI');
const IDF=newIdb();
const V1=await openPage(IDF); let idFive;
const dataRules=(S,rule)=>S.J('validate(CUR).filter(function(f){return f.rule==='+JSON.stringify(rule)+';}).map(function(f){return f.key;})');
const auditConfirms=S=>S.J('CUR.audit.filter(function(a){return a.action==="Area confirmed complete";}).map(function(a){return a.detail;})');
await ta('L6: Add segment adds a row with every documented control id; the controls edit the record; there is no completeness box (no item depends on L6)', async()=>{
  idFive=await createEntityViaUi(V1,'Fixture Five Corp'); V1.byId('step-L6').click(); clickAdd(V1,'L6','segments');
  const id=V1.E('CUR.baseline.segments[0].id'); const fields=V1.J('LISTS.segments.fields.map(function(f){return f.k;})'); const miss=fields.filter(k=>!V1.D.getElementById('l-'+id+'-'+k));
  V1.typeIn('l-'+id+'-name','Test Division'); V1.typeIn('l-'+id+'-kind','Division'); V1.typeIn('l-'+id+'-cage','2DEF3'); setCheck(V1,'l-'+id+'-cleared',true); setCheck(V1,'l-'+id+'-performsClassified',true);
  V1.typeIn('l-'+id+'-separation','Physical'); setCheck(V1,'l-'+id+'-sharesFacilitiesWithForeign',true); setCheck(V1,'l-'+id+'-sharesNetworksWithForeign',true);
  const g=V1.J('CUR.baseline.segments[0]');
  return (!miss.length&&fields.length>=8&&g.name==='Test Division'&&g.kind==='Division'&&g.cage==='2DEF3'&&g.cleared===true&&g.performsClassified===true&&g.separation==='Physical'&&g.sharesFacilitiesWithForeign===true&&g.sharesNetworksWithForeign===true
    &&!V1.D.getElementById('complete-L6')&&!V1.D.querySelector('#leverL6 [data-complete]'))||{miss,g}; });
await ta('L6: the segment drives ORG-02 (separation) and ORG-03 (shared facilities or networks) in the findings panel; clearing the boxes and choosing None clears them', async()=>{
  const id=V1.E('CUR.baseline.segments[0].id'); const on=rulesInPanel(V1);
  setCheck(V1,'l-'+id+'-sharesFacilitiesWithForeign',false); const still=rulesInPanel(V1).includes('ORG-03'); setCheck(V1,'l-'+id+'-sharesNetworksWithForeign',false); const off3=!rulesInPanel(V1).includes('ORG-03');
  V1.typeIn('l-'+id+'-separation','None'); const off2=!rulesInPanel(V1).includes('ORG-02'); V1.typeIn('l-'+id+'-separation','Organizational'); const back=rulesInPanel(V1).includes('ORG-02');
  return (on.includes('ORG-02')&&on.includes('ORG-03')&&still&&off3&&off2&&back)||{on,still,off3,off2,back}; });
await ta('L6: a second segment can be added and removed through the button; exactly that row goes', async()=>{
  clickAdd(V1,'L6','segments'); const [a,b]=V1.J('CUR.baseline.segments.map(function(x){return x.id;})'); V1.typeIn('l-'+b+'-name','Second Unit');
  V1.D.querySelector('#row-'+b+' [data-act="rmrow"]').click();
  return (JSON.stringify(V1.J('CUR.baseline.segments.map(function(x){return x.id;})'))===JSON.stringify([a])&&!V1.D.getElementById('row-'+b)&&!!V1.D.getElementById('row-'+a))||'wrong rows'; });
await ta('L7: Add foreign debt adds a row with every control; the controls edit the record; Q5-D3, Q6-D1, Q4-D5 and Q1-03 follow the figures', async()=>{
  V1.byId('step-L7').click(); clickAdd(V1,'L7','debts'); const id=V1.E('CUR.baseline.debts[0].id'); const fields=V1.J('LISTS.debts.fields.map(function(f){return f.k;})'); const miss=fields.filter(k=>!V1.D.getElementById('l-'+id+'-'+k));
  V1.typeIn('l-'+id+'-creditor','Delta Sample Bank'); V1.typeIn('l-'+id+'-country','Freedonia'); V1.typeIn('l-'+id+'-kind','Financial institution'); V1.typeIn('l-'+id+'-role','Guarantor'); V1.typeIn('l-'+id+'-amount','250000'); V1.typeIn('l-'+id+'-collateral','None');
  const before=rulesInPanel(V1); setCheck(V1,'l-'+id+'-convertible',true); V1.typeIn('l-'+id+'-conversionPct','5'); setCheck(V1,'l-'+id+'-controlCovenant',true); setCheck(V1,'l-'+id+'-inDefault',true); setCheck(V1,'l-'+id+'-pledgedEquity',true);
  const g=V1.J('CUR.baseline.debts[0]'); const r=rulesInPanel(V1);
  return (!miss.length&&fields.length>=14&&g.creditor==='Delta Sample Bank'&&g.role==='Guarantor'&&g.amount==='250000'&&g.convertible===true&&g.conversionPct==='5'&&g.controlCovenant===true&&g.inDefault===true&&g.pledgedEquity===true
    &&before.includes('Q5-D3')&&before.includes('Q6-D1')&&!before.includes('Q4-D5')&&r.includes('Q4-D5')&&r.includes('Q1-03'))||{miss,g,before,r}; });
await ta('L7: a U.S. lender flagged as owned or controlled by a foreign person counts as foreign: Q6-D2 appears and DATA-04\'s first clause stops; it still needs the controller\'s country', async()=>{
  const id=V1.E('CUR.baseline.debts[0].id'); V1.typeIn('l-'+id+'-country','United States'); const us=dataRules(V1,'DATA-04');
  setCheck(V1,'l-'+id+'-lenderForeignControlledUS',true); const flagged=dataRules(V1,'DATA-04'); const q6=rulesInPanel(V1).includes('Q6-D2');
  V1.typeIn('l-'+id+'-controllerCountry','Ruritania'); const done=dataRules(V1,'DATA-04'); V1.typeIn('l-'+id+'-country','Freedonia');
  return (JSON.stringify(us)==='["DATA-04|baseline.debts:'+id+':us"]'&&JSON.stringify(flagged)==='["DATA-04|baseline.debts:'+id+':cc"]'&&q6&&!done.length)||{us,flagged,q6,done}; });
await ta('L7: the confirmation box sets baseline.complete.L7 and writes an audit entry', async()=>{
  const off=!V1.byId('complete-L7').checked; setCheck(V1,'complete-L7',true); return (off&&V1.E('CUR.baseline.complete.L7')===true&&JSON.stringify(auditConfirms(V1))==='["L7"]')||auditConfirms(V1); });
await ta('L8: the fiscal-year and overall-share fields are on the L8 step; Q7-01 is two findings until both are entered, then clears', async()=>{
  V1.byId('step-L8').click(); const inL8=!!V1.D.querySelector('#leverL8 #f-baseline-revenue-fiscalYear')&&!!V1.D.querySelector('#leverL8 #f-baseline-revenue-totalForeignPct');
  const n0=V1.J('validate(CUR).filter(function(f){return f.rule==="Q7-01";}).length'); V1.typeIn('f-baseline-revenue-fiscalYear','2025'); const n1=V1.J('validate(CUR).filter(function(f){return f.rule==="Q7-01";}).length');
  V1.typeIn('f-baseline-revenue-totalForeignPct','8'); const n2=V1.J('validate(CUR).filter(function(f){return f.rule==="Q7-01";}).length'); const gone=!rulesInPanel(V1).includes('Q7-01');
  return (inL8&&n0===2&&n1===1&&n2===0&&gone&&V1.E('CUR.baseline.revenue.fiscalYear')==='2025'&&V1.E('CUR.baseline.revenue.totalForeignPct')==='8')||{inL8,n0,n1,n2}; });
await ta('L8: Add foreign source stores the row under baseline.revenue.sources; Q5-D4 and Q7-D1 (6 is 5 or more) appear; a source above the overall share raises Q7-03', async()=>{
  clickAdd(V1,'L8','revenue.sources'); const id=V1.E('CUR.baseline.revenue.sources[0].id'); const fields=V1.J('LISTS["revenue.sources"].fields.map(function(f){return f.k;})'); const miss=fields.filter(k=>!V1.D.getElementById('l-'+id+'-'+k));
  V1.typeIn('l-'+id+'-name','Eastern Sample Buyer'); V1.typeIn('l-'+id+'-country','Ruritania'); V1.typeIn('l-'+id+'-nature','Resale of fictional products'); V1.typeIn('l-'+id+'-pct','4.99'); const low=rulesInPanel(V1);
  V1.typeIn('l-'+id+'-pct','6'); const hi=rulesInPanel(V1); V1.typeIn('f-baseline-revenue-totalForeignPct','5'); const q703=rulesInPanel(V1).includes('Q7-03'); V1.typeIn('f-baseline-revenue-totalForeignPct','8'); const q703off=!rulesInPanel(V1).includes('Q7-03');
  return (!miss.length&&V1.E('CUR.baseline.revenue.sources.length')===1&&V1.E('CUR.baseline.revenue.sources[0].pct')==='6'&&low.includes('Q5-D4')&&!low.includes('Q7-D1')&&hi.includes('Q7-D1')&&q703&&q703off&&V1.J('Array.isArray(CUR.baseline["revenue.sources"])')===false)||{miss,low,hi,q703,q703off}; });
await ta('L8: the confirmation box sets baseline.complete.L8 with an audit entry', async()=>{ setCheck(V1,'complete-L8',true); return (V1.E('CUR.baseline.complete.L8')===true&&JSON.stringify(auditConfirms(V1))==='["L7","L8"]')||auditConfirms(V1); });
await ta('L9: Add arrangement adds a row with every control; Q5-D1 appears; the controls edit the record; the confirmation box works', async()=>{
  V1.byId('step-L9').click(); clickAdd(V1,'L9','arrangements'); const id=V1.E('CUR.baseline.arrangements[0].id'); const fields=V1.J('LISTS.arrangements.fields.map(function(f){return f.k;})'); const miss=fields.filter(k=>!V1.D.getElementById('l-'+id+'-'+k));
  V1.typeIn('l-'+id+'-party','Echo Fictional Partners'); V1.typeIn('l-'+id+'-country','Freedonia'); V1.typeIn('l-'+id+'-kind','Side letter'); V1.typeIn('l-'+id+'-form','Oral'); V1.typeIn('l-'+id+'-pctIncome','2'); V1.typeIn('l-'+id+'-tech','Fictional licensing'); setCheck(V1,'l-'+id+'-sensitive',true); setCheck(V1,'l-'+id+'-exportCtl',true);
  setCheck(V1,'complete-L9',true); const g=V1.J('CUR.baseline.arrangements[0]');
  return (!miss.length&&fields.length>=14&&g.party==='Echo Fictional Partners'&&g.kind==='Side letter'&&g.form==='Oral'&&g.sensitive===true&&g.exportCtl===true&&rulesInPanel(V1).includes('Q5-D1')&&V1.E('CUR.baseline.complete.L9')===true&&JSON.stringify(auditConfirms(V1))==='["L7","L8","L9"]')||{miss,g}; });
await ta('Other factors: Add other factor adds a row; Q9-D1 appears with the party; the confirmation box works', async()=>{
  V1.byId('step-OTHER').click(); clickAdd(V1,'OTHER','otherFactors'); const id=V1.E('CUR.baseline.otherFactors[0].id'); const fields=V1.J('LISTS.otherFactors.fields.map(function(f){return f.k;})'); const miss=fields.filter(k=>!V1.D.getElementById('l-'+id+'-'+k));
  V1.typeIn('l-'+id+'-description','A fictional informal influence'); V1.typeIn('l-'+id+'-party','Foxtrot Sample Co'); V1.typeIn('l-'+id+'-country','Ruritania'); setCheck(V1,'complete-OTHER',true);
  const f=V1.J('validate(CUR).filter(function(x){return x.rule==="Q9-D1";})');
  return (!miss.length&&f.length===1&&/Foxtrot Sample Co/.test(f[0].msg)&&rulesInPanel(V1).includes('Q9-D1')&&V1.E('CUR.baseline.complete.OTHER')===true&&JSON.stringify(auditConfirms(V1))==='["L7","L8","L9","OTHER"]')||{miss,f}; });
await ta('the evaluation page now shows Q4 Yes (covenant), Q5 Yes, Q6 Yes, Q7a Yes (6), Q7b No (8), Q9 Yes, and the unconfirmed L1, L2, L3, L5 items Undetermined', async()=>{
  V1.byId('step-eval').click(); const a=ITEM_LIST.map(k=>ansOnPage(V1,k)); const txt=k=>V1.D.querySelector('#evalTable tr[data-item="'+k+'"]').textContent;
  return (JSON.stringify(a)==='["undetermined","undetermined","undetermined","yes","yes","yes","yes","no","undetermined","yes"]'&&/Q6-D1/.test(txt('6'))&&/Q7-D1/.test(txt('7a'))&&/Q9-D1/.test(txt('9'))&&/Q5-D1/.test(txt('5'))&&/Eastern Sample Buyer/.test(txt('7a')))||a; });
await ta('unticking L8 on the page makes Q7b Undetermined (nothing makes it Yes) and keeps Q7a Yes; unticking OTHER makes nothing change for Q9 (Yes wins)', async()=>{
  V1.byId('step-L8').click(); setCheck(V1,'complete-L8',false); V1.byId('step-OTHER').click(); setCheck(V1,'complete-OTHER',false); V1.byId('step-eval').click();
  const a=['7a','7b','9'].map(k=>ansOnPage(V1,k)); const cause=/L8 Foreign revenue share is not confirmed complete/.test(V1.D.querySelector('#evalTable tr[data-item="7b"]').textContent);
  V1.byId('step-L8').click(); setCheck(V1,'complete-L8',true); V1.byId('step-OTHER').click(); setCheck(V1,'complete-OTHER',true); return (JSON.stringify(a)==='["yes","undetermined","yes"]'&&cause)||a; });
await ta('the evaluation page shows the findings: Q7-01 and LEV rules are Errors on the page while L1, L2, L3 and L5 are unconfirmed', async()=>{
  V1.byId('step-eval').click(); const r=[...V1.D.querySelectorAll('#evalView .find.error')].map(e=>e.dataset.rule); return (r.includes('LEV-01')&&r.includes('LEV-02')&&!r.includes('Q7-01'))||r; });
await ta('flushSave, reload: segments, debts, revenue, arrangements, other factors and the four confirmations persist; the controls show them and L6 still has no box', async()=>{
  await V1.E('flushSave()'); V1.close();
  const R=await openPage(IDF); R.cards().find(c=>c.dataset.id===idFive).querySelector('[data-act="open"]').click(); await waitFor(()=>R.E('CUR')&&R.E('CUR.id')===idFive&&R.D.getElementById('leverL9'),'the record to open');
  const sg=R.J('CUR.baseline.segments[0]'), d=R.J('CUR.baseline.debts[0]'), s=R.J('CUR.baseline.revenue.sources[0]'), a=R.J('CUR.baseline.arrangements[0]'), o=R.J('CUR.baseline.otherFactors[0]'), cm=R.J('CUR.baseline.complete');
  const v=id=>R.byId(id).value, c=id=>R.byId(id).checked;
  const ctl=v('l-'+sg.id+'-name')==='Test Division'&&v('l-'+sg.id+'-separation')==='Organizational'&&c('l-'+sg.id+'-cleared')&&!c('l-'+sg.id+'-sharesFacilitiesWithForeign')
    &&v('l-'+d.id+'-creditor')==='Delta Sample Bank'&&v('l-'+d.id+'-role')==='Guarantor'&&c('l-'+d.id+'-controlCovenant')&&c('l-'+d.id+'-lenderForeignControlledUS')&&v('l-'+d.id+'-controllerCountry')==='Ruritania'&&v('l-'+d.id+'-conversionPct')==='5'
    &&v('l-'+s.id+'-name')==='Eastern Sample Buyer'&&v('l-'+s.id+'-pct')==='6'&&v('f-baseline-revenue-fiscalYear')==='2025'&&v('f-baseline-revenue-totalForeignPct')==='8'
    &&v('l-'+a.id+'-kind')==='Side letter'&&v('l-'+a.id+'-form')==='Oral'&&c('l-'+a.id+'-sensitive')&&v('l-'+o.id+'-description')==='A fictional informal influence'
    &&c('complete-L7')&&c('complete-L8')&&c('complete-L9')&&c('complete-OTHER')&&!R.D.getElementById('complete-L6');
  R.byId('step-eval').click(); const ans=ITEM_LIST.map(k=>ansOnPage(R,k)); R.close();
  return (ctl&&cm.L7===true&&cm.L8===true&&cm.L9===true&&cm.OTHER===true&&cm.L1===false&&JSON.stringify(ans)==='["undetermined","undetermined","undetermined","yes","yes","yes","yes","no","undetermined","yes"]')||{ctl,cm,ans}; });

H('L6 to L9 and Other factors: hostile text renders as text, prototype keys are refused');
await ta('markup typed into segment, debt, revenue source, arrangement and other-factor fields becomes text in the tables, the findings panel and the evaluation, survives re-render, and runs no script', async()=>{
  const S=await openPage(newIdb()); await createEntityViaUi(S,'Hostile Five Corp');
  S.byId('step-L6').click(); clickAdd(S,'L6','segments'); const sg=S.E('CUR.baseline.segments[0].id'); S.typeIn('l-'+sg+'-name',HOSTILE); S.typeIn('l-'+sg+'-cage',HOSTILE); S.typeIn('l-'+sg+'-separation','Physical'); setCheck(S,'l-'+sg+'-sharesNetworksWithForeign',true);
  S.byId('step-L7').click(); clickAdd(S,'L7','debts'); const d=S.E('CUR.baseline.debts[0].id'); S.typeIn('l-'+d+'-creditor',HOSTILE); S.typeIn('l-'+d+'-country','Freedonia'); S.typeIn('l-'+d+'-collateral',HOSTILE);
  S.byId('step-L8').click(); clickAdd(S,'L8','revenue.sources'); const s=S.E('CUR.baseline.revenue.sources[0].id'); S.typeIn('l-'+s+'-name',HOSTILE); S.typeIn('l-'+s+'-nature',HOSTILE); S.typeIn('l-'+s+'-country','Ruritania'); S.typeIn('l-'+s+'-pct','6'); S.typeIn('f-baseline-revenue-fiscalYear',HOSTILE); S.typeIn('f-baseline-revenue-totalForeignPct','8');
  S.byId('step-L9').click(); clickAdd(S,'L9','arrangements'); const a=S.E('CUR.baseline.arrangements[0].id'); S.typeIn('l-'+a+'-party',HOSTILE); S.typeIn('l-'+a+'-tech',HOSTILE); S.typeIn('l-'+a+'-usgDetail',HOSTILE); S.typeIn('l-'+a+'-country','Freedonia');
  S.byId('step-OTHER').click(); clickAdd(S,'OTHER','otherFactors'); const o=S.E('CUR.baseline.otherFactors[0].id'); S.typeIn('l-'+o+'-description',HOSTILE); S.typeIn('l-'+o+'-party',HOSTILE); S.typeIn('l-'+o+'-country','Ruritania');
  S.byId('step-L6').click(); clickAdd(S,'L6','segments'); /* a re-render writes the tables again from the record */ S.byId('step-eval').click();
  const scope=['leverL6','leverL7','leverL8','leverL9','leverOTHER','findPanel','evalView'].map(id=>S.byId(id)); const els=scope.reduce((n,e)=>n+e.querySelectorAll('img,script,svg,iframe').length,0);
  const inputOk=S.byId('l-'+sg+'-name').value===HOSTILE&&S.byId('l-'+d+'-creditor').value===HOSTILE&&S.byId('l-'+s+'-name').value===HOSTILE&&S.byId('l-'+a+'-party').value===HOSTILE&&S.byId('l-'+o+'-description').value===HOSTILE&&S.byId('f-baseline-revenue-fiscalYear').value===HOSTILE;
  const panelTxt=S.byId('findPanel').textContent.includes('<img src=x'); const evTxt=S.byId('evalView').textContent.includes('<img src=x');
  const pwn=S.w.__pwn; const stored=S.E('CUR.baseline.debts[0].creditor')===HOSTILE&&S.E('CUR.baseline.otherFactors[0].party')===HOSTILE; S.close();
  return (els===0&&inputOk&&panelTxt&&evTxt&&pwn===undefined&&stored)||{els,inputOk,panelTxt,evTxt,pwn,stored}; });
await ta('hostile text in the S5 tables survives a save and a reload as the same characters, and the reloaded page has no injected element', async()=>{
  const I=newIdb(); const S=await openPage(I); const id=await createEntityViaUi(S,'Hostile Five Reload'); S.byId('step-L9').click(); clickAdd(S,'L9','arrangements'); const a=S.E('CUR.baseline.arrangements[0].id'); S.typeIn('l-'+a+'-party',HOSTILE);
  S.byId('step-OTHER').click(); clickAdd(S,'OTHER','otherFactors'); const o=S.E('CUR.baseline.otherFactors[0].id'); S.typeIn('l-'+o+'-description',HOSTILE); await S.E('flushSave()'); S.close();
  const R=await openPage(I); R.cards().find(c=>c.dataset.id===id).querySelector('[data-act="open"]').click(); await waitFor(()=>R.E('CUR')&&R.E('CUR.id')===id,'reopen');
  const v=R.byId('l-'+a+'-party').value, w=R.byId('l-'+o+'-description').value; const n=R.D.querySelectorAll('#leverL9 img,#leverOTHER img,#leverL9 script,#leverOTHER script').length; R.close(); return (v===HOSTILE&&w===HOSTILE&&n===0)||{v,w,n}; });
await ta('a row control, an add or remove button and a confirmation box carrying a prototype key as list, field or area name write nothing', async()=>{
  const S=await openPage(newIdb()); await createEntityViaUi(S,'Proto Five Corp'); S.byId('step-L7').click(); clickAdd(S,'L7','debts'); const d=S.E('CUR.baseline.debts[0].id'); const el=S.byId('l-'+d+'-creditor');
  ['__proto__','constructor','toString','bogusField'].forEach(n=>{ el.dataset.field=n; el.value='x'; S.fire(el,'input'); }); el.dataset.field='creditor';
  ['__proto__','constructor','toString'].forEach(n=>{ el.dataset.list=n; el.value='y'; S.fire(el,'input'); }); el.dataset.list='debts';
  const btn=S.D.createElement('button'); btn.type='button'; S.byId('leverL7').appendChild(btn);
  ['__proto__','constructor','toString'].forEach(n=>{ btn.dataset.act='addrow'; btn.dataset.list=n; btn.click(); btn.dataset.act='rmrow'; btn.dataset.row=d; btn.click(); });
  const cb=S.D.createElement('input'); cb.type='checkbox'; S.byId('leverL7').appendChild(cb); const n0=S.E('CUR.audit.length');
  ['__proto__','constructor','toString','L6'].forEach(n=>{ cb.dataset.complete=n; cb.checked=true; S.fire(cb,'change'); });
  const r=S.J('{pol:({}).polluted,keys:Object.keys(CUR.baseline.debts[0]).filter(function(k){return ["__proto__","constructor","toString","bogusField"].indexOf(k)>=0;}),n:CUR.baseline.debts.length,cname:CUR.baseline.debts[0].creditor,complete:Object.keys(CUR.baseline.complete),audit:CUR.audit.length}');
  S.close(); return (r.pol===undefined&&!r.keys.length&&r.n===1&&r.cname===''&&JSON.stringify(r.complete)==='["L1","L2","L3","L5","L7","L8","L9","OTHER"]'&&r.audit===n0)||{r,n0}; });
/* ═══════════════ T5 (S6). Scenario engine ═══════════════ */
H('T5. Scenario engine: apply, evaluate, diff');
const F5=m=>{ const c=fx(b5(m)); c.scenarios=[]; return c; };
const PRE='var R=normalizeRecord(JSON.parse(REC));var S=createScenario(R,"Test scenario");var AO=function(sp){return scenarioAddOp(R,S.id,sp);};'
 +'var AN=function(ev){var o={};Object.keys(ev.evaluation.items).forEach(function(k){o[k]=ev.evaluation.items[k].answer;});return o;};'
 +'var BA=function(){var b=evaluateBaseline(R),o={};Object.keys(b.items).forEach(function(k){o[k]=b.items[k].answer;});return o;};'
 +'var CH=function(ev){return ev.diff.filter(function(d){return d.change!=="unchanged";}).map(function(d){return d.key+":"+d.change;});};'
 +'var FR=function(ev){return ev.findings.map(function(x){return x.rule;});};'
 +'var hk=function(k){return JSON.parse("{"+JSON.stringify(k)+":\\"x\\"}");};'
 +'var CLEANP=function(){return ({}).polluted===undefined&&Object.prototype.polluted===undefined&&({}).x===undefined;};';
const sx=(mut,body)=>PR.J('(function(){var REC='+JSON.stringify(JSON.stringify(F5(mut)))+';'+PRE+body+'})()');
const ONEOWN=c=>{ c.baseline.owners=[c.baseline.owners[0]]; c.baseline.parents=[]; c.baseline.affiliates=[]; };
const RIGHT=c=>{ c.baseline.parents=[]; c.baseline.owners=[c.baseline.owners[1]]; c.baseline.rights=[{id:'rt1',holder:'Alpine Fictional Holdings',country:'Ruritania',kind:'Veto or consent over decisions',basis:'Governance documents'}]; };
const DEBT=c=>{ c.baseline.debts=[{id:'d1',creditor:'Delta Sample Bank',country:'Freedonia'}]; };

t('T5: the scenario engine exports the designed hooks and the whitelist constants', ()=>{
  const o=PR.J('({ops:OP_TYPES,sets:SET_PATHS,fn:["applyScenario","diffScenario","evaluateScenario","evaluate","createScenario","renameScenario","setScenarioDescription","setAsideScenario","deleteScenario","findScenario","blankScenario","normalizeScenario","scenarioAddOp","scenarioUpdateOp","scenarioRemoveOp","cleanFields","applyClean"].filter(function(n){return typeof window[n]!=="function";})})');
  return (JSON.stringify(o.ops)==='["add","update","remove","set"]'&&JSON.stringify(o.sets)==='["entity.operatingName","entity.address","board.votingSeats","revenue.fiscalYear","revenue.totalForeignPct","revenue.basis"]'&&!o.fn.length)||o; });
t('T5 a new scenario has the designed shape (op shape included)', ()=>{
  const r=sx(null,'var o=AO({op:"add",list:"debts"});return {s:S,o:o};');
  const keys=['id','name','description','created','updated','status','revision','ops','sc','dismissed','adoption','audit'].filter(k=>!(k in r.s));
  const ok=['id','lever','op','list','rowId','row','fields','path','value','note','created'].filter(k=>!(k in r.o));
  return (!keys.length&&r.s.status==='draft'&&r.s.revision===1&&!ok.length)||{keys,ok,rev:r.s.revision}; });
t('T5 add: a new row is in the scenario state, not in the baseline; touched records it; Q6 becomes Yes', ()=>{
  const r=sx(null,'var o=AO({op:"add",list:"debts",fields:{creditor:"Fictional Lender",country:"Freedonia"}});var ap=applyScenario(R,S);var ev=evaluateScenario(R,S);return {id:o&&o.rowId,sd:ap.state.debts.map(function(x){return x.creditor;}),bd:R.baseline.debts.length,t:ap.touched.map(function(x){return x.op+":"+x.list;}),n:ap.orphans.length+ap.refused.length,q6:AN(ev)["6"],b6:BA()["6"],ch:CH(ev)};');
  return (r.id&&JSON.stringify(r.sd)==='["Fictional Lender"]'&&r.bd===0&&JSON.stringify(r.t)==='["add:debts"]'&&r.n===0&&r.q6==='yes'&&r.b6==='no'&&r.ch.includes('6:no->yes'))||r; });
t('T5 update: only the named fields change, the baseline row keeps its values', ()=>{
  const r=sx(null,'AO({op:"update",list:"owners",rowId:"o2",fields:{pctEquity:"1",pctVoting:"2"}});var ap=applyScenario(R,S);var o=ap.state.owners.find(function(x){return x.id==="o2";});return {e:o.pctEquity,v:o.pctVoting,n:o.name,b:R.baseline.owners[1].pctEquity,t:ap.touched[0].fields};');
  return (r.e==='1'&&r.v==='2'&&r.n==='Birch Sample Fund'&&r.b==='30'&&JSON.stringify(r.t)==='["pctEquity","pctVoting"]')||r; });
t('T5 remove: the row leaves the scenario state and stays in the baseline', ()=>{
  const r=sx(null,'AO({op:"remove",list:"owners",rowId:"o2"});var ap=applyScenario(R,S);return {s:ap.state.owners.map(function(x){return x.id;}),b:R.baseline.owners.length};');
  return (JSON.stringify(r.s)==='["o1"]'&&r.b===2)||r; });
t('T5 set: each whitelisted path writes its value (entity, board and revenue paths)', ()=>{
  const r=sx(null,'AO({op:"set",path:"entity.operatingName",value:"Harbor Short"});AO({op:"set",path:"entity.address",value:"1 Test Way"});AO({op:"set",path:"board.votingSeats",value:"7"});AO({op:"set",path:"revenue.totalForeignPct",value:"9"});var st=applyScenario(R,S).state;return {n:st.entity.operatingName,a:st.entity.address,s:st.board.votingSeats,p:st.revenue.totalForeignPct,bn:R.entity.operatingName};');
  return (r.n==='Harbor Short'&&r.a==='1 Test Way'&&r.s==='7'&&r.p==='9'&&r.bn!=='Harbor Short')||r; });
t('T5 order: two updates to one field, the later wins; reversing them reverses the result', ()=>{
  const r=sx(null,'var a=AO({op:"update",list:"owners",rowId:"o1",fields:{name:"First"}});var b=AO({op:"update",list:"owners",rowId:"o1",fields:{name:"Second"}});var x=applyScenario(R,S).state.owners[0].name;S.ops.reverse();var y=applyScenario(R,S).state.owners[0].name;return {x:x,y:y};');
  return (r.x==='Second'&&r.y==='First')||r; });
t('T5 order: update then remove applies cleanly; remove then update orphans the update', ()=>{
  const r=sx(null,'AO({op:"update",list:"owners",rowId:"o2",fields:{name:"Renamed"}});AO({op:"remove",list:"owners",rowId:"o2"});var a=applyScenario(R,S);S.ops.reverse();var b=applyScenario(R,S);return {ao:a.orphans.length,bo:b.orphans.map(function(o){return o.kind+":"+o.op;}),f:FR(evaluateScenario(R,S))};');
  return (r.ao===0&&JSON.stringify(r.bo)==='["missing:update"]'&&r.f.includes('ADP-03'))||r; });
t('T5 order: an add followed by an update of the added row works; the update before the add is an orphan', ()=>{
  const r=sx(null,'var a=AO({op:"add",list:"debts",fields:{creditor:"Late Lender"}});var u={id:"u1",op:"update",list:"debts",rowId:a.rowId,fields:{country:"Freedonia"}};S.ops.push(u);var x=applyScenario(R,S);S.ops.reverse();var y=applyScenario(R,S);return {xo:x.orphans.length,c:x.state.debts[0].country,yo:y.orphans.length};');
  return (r.xo===0&&r.c==='Freedonia'&&r.yo===1)||r; });
t('T5 an update after a removal is refused when made through scenarioAddOp (it names a row that is gone)', ()=>sx(null,'AO({op:"remove",list:"owners",rowId:"o2"});return AO({op:"update",list:"owners",rowId:"o2",fields:{name:"X"}})===null&&S.ops.length===1;')===true||'accepted');

/* orphans and refused changes: ADP-03, every trigger */
const BADOPS=[
 ['an update of a missing row','{id:"x1",op:"update",list:"owners",rowId:"nope",fields:{name:"Z"}}','orphan'],
 ['a remove of a missing row','{id:"x2",op:"remove",list:"owners",rowId:"nope"}','orphan'],
 ['an add that duplicates an existing row id','{id:"x3",op:"add",list:"owners",rowId:"o1",row:{name:"Dup"}}','orphan'],
 ['a set of a path outside the whitelist','{id:"x4",op:"set",path:"entity.legalName",value:"X"}','refused'],
 ['an update with a field the list does not have','{id:"x5",op:"update",list:"owners",rowId:"o1",fields:{notAField:"1"}}','refused'],
 ['an add into an unknown list','{id:"x6",op:"add",list:"nolist",row:{}}','refused'],
 ['an unknown kind of change','{id:"x7",op:"merge",list:"owners",rowId:"o1"}','refused'],
 ['an update that has no fields','{id:"x8",op:"update",list:"owners",rowId:"o1",fields:null}','refused'],
 ['a basis that is neither Projected nor Actual','{id:"x9",op:"set",path:"revenue.basis",value:"Bogus"}','refused']];
BADOPS.forEach(([lab,op,kind])=>{
  t('T5 ADP-03 trigger: '+lab+' is skipped, reported ('+kind+') and raises the Error finding; the answers are those of the baseline', ()=>{
    const r=sx(null,'S.ops.push('+op+');var ap=applyScenario(R,S);var ev=evaluateScenario(R,S);var a=ev.findings.filter(function(f){return f.rule==="ADP-03";});return {o:ap.orphans.length,f:ap.refused.length,n:ap.state.owners.map(function(x){return x.name;}),a:a.map(function(f){return f.sev+":"+f.msg;}),b:BA(),s:AN(ev)};');
    const hit=kind==='orphan'?r.o===1:r.f>=1;
    return (hit&&r.a.length>=1&&/^error:/.test(r.a[0])&&JSON.stringify(r.b)===JSON.stringify(r.s))||r; }); });
t('T5 ADP-03 survives a save and reload of the scenario (normalizeRecord keeps an unusable op rather than dropping it)', ()=>{
  const r=sx(null,'S.ops.push({id:"z1",op:"update",list:"owners",rowId:"nope",fields:{name:"Z"}});var R2=normalizeRecord(JSON.parse(JSON.stringify(R)));var s2=R2.scenarios[R2.scenarios.length-1];var ev=evaluateScenario(R2,s2);return {n:s2.ops.length,f:FR(ev)};');
  return (r.n===1&&r.f.includes('ADP-03'))||r; });
t('T5 ADP-03 stays quiet on valid add, update, remove and set changes made through the API', ()=>{
  const r=sx(null,'AO({op:"add",list:"debts",fields:{creditor:"L"}});AO({op:"update",list:"owners",rowId:"o1",fields:{name:"N"}});AO({op:"remove",list:"owners",rowId:"o2"});AO({op:"set",path:"entity.address",value:"A"});var ap=applyScenario(R,S);return {f:FR(evaluateScenario(R,S)),o:ap.orphans.length,r:ap.refused.length,n:S.ops.length};');
  return (r.n===4&&!r.f.includes('ADP-03')&&!r.o&&!r.r)||r; });
t('T5 taking out an add with cascade also takes out the later changes to that row; without cascade the later change is an ADP-03 orphan', ()=>{
  const r=sx(null,'var a=AO({op:"add",list:"debts",fields:{creditor:"Temp"}});var rm=AO({op:"remove",list:"debts",rowId:a.rowId});var okc=scenarioRemoveOp(R,S.id,a.id,true);var n1=S.ops.length;var f1=FR(evaluateScenario(R,S));'
    +'var b=AO({op:"add",list:"debts",fields:{creditor:"Temp2"}});AO({op:"remove",list:"debts",rowId:b.rowId});scenarioRemoveOp(R,S.id,b.id,false);return {okc:okc,n1:n1,f1:f1,n2:S.ops.length,f2:FR(evaluateScenario(R,S))};');
  return (r.okc===true&&r.n1===0&&!r.f1.includes('ADP-03')&&r.n2===1&&r.f2.includes('ADP-03'))||r; });

/* whitelist and prototype keys */
t('T5 whitelist at creation: other set paths, prototype keys in path, list, rowId and field names are all refused; nothing is written', ()=>{
  const r=sx(null,'var res=[];var bad=["__proto__","constructor","prototype","toString","hasOwnProperty"];'
   +'bad.concat(["entity.legalName","entity.__proto__","revenue.sources","board","baseline.owners","revenue.constructor","entity.cage",""]).forEach(function(p){res.push(["set "+p,AO({op:"set",path:p,value:"x"})]);});'
   +'bad.concat(["nolist",""]).forEach(function(l){res.push(["add "+l,AO({op:"add",list:l})]);res.push(["upd "+l,AO({op:"update",list:l,rowId:"o1",fields:{name:"x"}})]);res.push(["rem "+l,AO({op:"remove",list:l,rowId:"o1"})]);});'
   +'bad.concat(["nope"]).forEach(function(id){res.push(["updrow "+id,AO({op:"update",list:"owners",rowId:id,fields:{name:"x"}})]);res.push(["remrow "+id,AO({op:"remove",list:"owners",rowId:id})]);});'
   +'bad.concat(["notAField"]).forEach(function(k){res.push(["field "+k,AO({op:"update",list:"owners",rowId:"o1",fields:hk(k)})]);});'
   +'res.push(["nofields",AO({op:"update",list:"owners",rowId:"o1",fields:{}})]);res.push(["badop",AO({op:"merge",list:"owners"})]);res.push(["basis",AO({op:"set",path:"revenue.basis",value:"Maybe"})]);res.push(["num rowId",AO({op:"remove",list:"owners",rowId:5})]);'
   +'return {made:res.filter(function(x){return x[1]!==null;}).map(function(x){return x[0];}),n:res.length,ops:S.ops.length,rev:S.revision,clean:CLEANP()};');
  return (!r.made.length&&r.n>40&&r.ops===0&&r.rev===0&&r.clean)||r; });
t('T5 whitelist at creation: prototype keys in the fields of an add are dropped, the real fields kept, the prototype untouched', ()=>{
  const r=sx(null,'var f=JSON.parse(\'{"__proto__":{"polluted":"yes"},"constructor":"x","prototype":"y","creditor":"Kept","bogus":"1"}\');var o=AO({op:"add",list:"debts",fields:f});var ks=Object.keys(o.row);var st=applyScenario(R,S).state;return {c:o.row.creditor,bad:ks.filter(function(k){return ["__proto__","constructor","prototype","bogus"].indexOf(k)>=0;}),own:Object.getPrototypeOf(o.row)===Object.prototype,clean:CLEANP(),sd:st.debts[0].creditor};');
  return (r.c==='Kept'&&!r.bad.length&&r.own&&r.clean&&r.sd==='Kept')||r; });
t('T5 whitelist at apply: stored ops carrying prototype keys or other paths are refused and reported, nothing is polluted, nothing else changes', ()=>{
  const r=sx(null,'var hf=JSON.parse(\'{"__proto__":{"polluted":"yes"},"constructor":"x","prototype":"y"}\');var hr=JSON.parse(\'{"__proto__":{"polluted":"yes"},"constructor":"x","name":"RowName"}\');'
   +'S.ops.push({id:"p1",op:"set",path:"__proto__.polluted",value:"x"},{id:"p2",op:"set",path:"constructor.prototype.x",value:"x"},{id:"p3",op:"set",path:"entity.__proto__",value:"x"},'
   +'{id:"p4",op:"update",list:"__proto__",rowId:"o1",fields:{name:"x"}},{id:"p5",op:"add",list:"constructor",row:{name:"x"}},{id:"p6",op:"remove",list:"prototype",rowId:"o1"},'
   +'{id:"p7",op:"update",list:"owners",rowId:"__proto__",fields:{name:"x"}},{id:"p8",op:"update",list:"owners",rowId:"o1",fields:hf},{id:"p9",op:"add",list:"owners",rowId:"__proto__",row:hr});'
   +'var before=JSON.stringify(R);var ap=applyScenario(R,S);var ev=evaluateScenario(R,S);var ids={};ap.refused.concat(ap.orphans).forEach(function(x){ids[x.opId]=1;});'
   +'return {ids:Object.keys(ids).sort(),clean:CLEANP(),proto:Object.getPrototypeOf(ap.state.owners[0])===Object.prototype,name:ap.state.owners[0].name,same:before===JSON.stringify(R),adp:ev.findings.filter(function(f){return f.rule==="ADP-03";}).length,own:Object.keys(ap.state.owners[0]).filter(function(k){return k==="__proto__"||k==="prototype"||k==="constructor";})};');
  const want8=['p1','p2','p3','p4','p5','p6','p7','p8'];
  return (want8.every(x=>r.ids.includes(x))&&r.clean&&r.proto&&r.name==='Alpine Fictional Holdings'&&r.same&&r.adp>=8&&!r.own.length)||r; });
t('T5 the whitelist is the list own field names: roles keep only the known role names', ()=>{
  const r=PR.J('(function(){var c=cleanFields(listSpec("people"),{roles:{director:true,bogus:true},name:"N",zzz:1});return {r:c.clean.roles,ref:c.refused,n:c.clean.name};})()');
  return (r.r.director===true&&!('bogus' in r.r)&&JSON.stringify(r.ref)==='["zzz"]'&&r.n==='N')||r; });

/* baseline unchanged */
t('T5 the baseline is deep-equal before and after applyScenario and evaluateScenario, including after the returned state is mutated', ()=>{
  const r=sx(DEBT,'AO({op:"add",list:"debts",fields:{creditor:"L"}});AO({op:"update",list:"owners",rowId:"o1",fields:{name:"N",pctEquity:"2"}});AO({op:"remove",list:"owners",rowId:"o2"});AO({op:"set",path:"revenue.totalForeignPct",value:"40"});AO({op:"set",path:"revenue.basis",value:"Actual"});AO({op:"set",path:"revenue.fiscalYear",value:"2026"});AO({op:"set",path:"entity.operatingName",value:"Op"});S.ops.push({id:"bad",op:"update",list:"owners",rowId:"gone",fields:{name:"x"}});'
   +'var b0=JSON.stringify({e:R.entity,b:R.baseline});var s0=JSON.stringify(S.ops);var ap=applyScenario(R,S);ap.state.owners.forEach(function(o){o.name="MUT";});ap.state.revenue.totalForeignPct="MUT";ap.state.revenueQ7.totalForeignPct="MUT";ap.state.entity.legalName="MUT";ap.state.complete={L1:false};evaluateScenario(R,S);'
   +'return {same:b0===JSON.stringify({e:R.entity,b:R.baseline}),ops:s0===JSON.stringify(S.ops),rev:R.baseline.revenue.totalForeignPct};');
  return (r.same&&r.ops&&r.rev==='8')||r; });

/* Undetermined, Yes wins */
t('T5 an unconfirmed area makes an item that would be No Undetermined in the baseline and in the scenario (a scenario inherits and cannot change the confirmation)', ()=>{
  const r=sx(c=>{ c.baseline.complete.L5=false; },'var ev=evaluateScenario(R,S);return {b:BA()["2"],s:AN(ev)["2"],c:ev.baseline.items["2"].causes.map(function(x){return x.kind+":"+x.lever;}),cm:R.baseline.complete.L5};');
  return (r.b==='undetermined'&&r.s==='undetermined'&&JSON.stringify(r.c)==='["unconfirmed:L5"]'&&r.cm===false)||r; });
t('T5 evaluate(state, complete, ctx): unconfirmed L5 makes Q2 Undetermined and the same state fully confirmed makes it No', ()=>{
  const r=sx(null,'var st=applyScenario(R,S).state;var a=evaluate(st,{L1:true,L2:true,L3:true,L5:false,L7:true,L8:true,L9:true,OTHER:true},{});var b=evaluate(st,R.baseline.complete,{});return {a:a.items["2"].answer,b:b.items["2"].answer};');
  return (r.a==='undetermined'&&r.b==='no')||r; });
t('T5 Yes wins over Undetermined: Q1 and Q4 stay Yes with their areas unconfirmed', ()=>{
  const r=sx(null,'var st=applyScenario(R,S).state;var e=evaluate(st,{},{});return {q1:e.items["1"].answer,q4:e.items["4"].answer,q3:e.items["3"].answer};');
  return (r.q1==='yes'&&r.q4==='yes'&&r.q3==='undetermined')||r; });
t('T5 a blank input gives Undetermined, never No: an added affiliate with no country or percentage turns Q2 from No to Undetermined and the diff says so', ()=>{
  const r=sx(null,'AO({op:"add",list:"affiliates",fields:{name:"Blank Test Ltd"}});var ev=evaluateScenario(R,S);return {b:BA()["2"],s:AN(ev)["2"],ch:CH(ev),c:ev.evaluation.items["2"].causes.map(function(x){return x.kind;})};');
  return (r.b==='no'&&r.s==='undetermined'&&r.ch.includes('2:undetermined')&&r.c.includes('blank'))||r; });
t('T5 a blank input gives Undetermined: a blank actual overall share for a new fiscal year leaves Q7a and Q7b Undetermined; a blank projection leaves Q7 on the baseline', ()=>{
  const r=sx(null,'AO({op:"set",path:"revenue.totalForeignPct",value:""});AO({op:"set",path:"revenue.basis",value:"Projected"});var ev=evaluateScenario(R,S);return {a:AN(ev)["7a"],b:AN(ev)["7b"]};');
  const r2=sx(null,'AO({op:"set",path:"revenue.totalForeignPct",value:""});AO({op:"set",path:"revenue.basis",value:"Actual"});AO({op:"set",path:"revenue.fiscalYear",value:"2026"});var ev=evaluateScenario(R,S);return {a:AN(ev)["7a"],b:AN(ev)["7b"]};');
  return (r.a==='no'&&r.b==='no'&&r2.a==='undetermined'&&r2.b==='undetermined')||{r,r2}; });

/* revenue (DESIGN.md 3.1, I-5) */
t('T5 projected revenue: the scenario shows the figures, Q7 keeps the baseline figures, status projected, Q7-02 fires', ()=>{
  const r=sx(null,'AO({op:"set",path:"revenue.basis",value:"Projected"});AO({op:"set",path:"revenue.totalForeignPct",value:"40"});var ev=evaluateScenario(R,S);var st=ev.applied.state;return {s:ev.applied.revenueStatus,t:st.revenue.totalForeignPct,q:st.revenueQ7.totalForeignPct,qs:st.revenueStatus,a:AN(ev),b:BA(),f:FR(ev)};');
  return (r.s==='projected'&&r.qs==='projected'&&r.t==='40'&&r.q==='8'&&JSON.stringify(r.a)===JSON.stringify(r.b)&&r.f.includes('Q7-02'))||r; });
t('T5 actual revenue for a new fiscal year changes Q7: status counts, Q7b becomes Yes at 20, Q7-02 stays silent', ()=>{
  const r=sx(null,'AO({op:"set",path:"revenue.basis",value:"Actual"});AO({op:"set",path:"revenue.fiscalYear",value:"2026"});AO({op:"set",path:"revenue.totalForeignPct",value:"20"});var ev=evaluateScenario(R,S);var st=ev.applied.state;return {s:ev.applied.revenueStatus,q:st.revenueQ7.totalForeignPct,fy:st.revenueQ7.fiscalYear,b7:BA()["7b"],s7:AN(ev)["7b"],ch:CH(ev),f:FR(ev)};');
  return (r.s==='counts'&&r.q==='20'&&r.fy==='2026'&&r.b7==='no'&&r.s7==='yes'&&r.ch.includes('7b:no->yes')&&!r.f.includes('Q7-02'))||r; });
t('T5 a revenue change with no basis chosen leaves Q7 Undetermined with the cause stated', ()=>{
  const r=sx(null,'AO({op:"set",path:"revenue.totalForeignPct",value:"20"});var ev=evaluateScenario(R,S);return {s:ev.applied.revenueStatus,a:AN(ev)["7a"],b:AN(ev)["7b"],c:ev.evaluation.items["7b"].causes.map(function(x){return x.msg;})};');
  return (r.s==='nobasis'&&r.a==='undetermined'&&r.b==='undetermined'&&r.c.some(x=>/no basis/i.test(x)))||r; });
t('T5 actual figures for the same fiscal year that conflict with the baseline leave Q7 Undetermined with the cause stated', ()=>{
  const r=sx(null,'AO({op:"set",path:"revenue.basis",value:"Actual"});AO({op:"set",path:"revenue.totalForeignPct",value:"20"});var ev=evaluateScenario(R,S);return {s:ev.applied.revenueStatus,a:AN(ev)["7b"],c:ev.evaluation.items["7b"].causes.map(function(x){return x.msg;})};');
  return (r.s==='conflict'&&r.a==='undetermined'&&r.c.some(x=>/conflict/i.test(x)))||r; });
t('T5 actual figures for the same fiscal year that equal the baseline are status same and change nothing', ()=>{
  const r=sx(null,'AO({op:"set",path:"revenue.basis",value:"Actual"});AO({op:"set",path:"revenue.fiscalYear",value:"2025"});AO({op:"set",path:"revenue.totalForeignPct",value:"8"});var ev=evaluateScenario(R,S);return {s:ev.applied.revenueStatus,a:AN(ev),b:BA()};');
  return (r.s==='same'&&JSON.stringify(r.a)===JSON.stringify(r.b))||r; });
t('T5 a scenario with no revenue change has status none and Q7 reads the baseline', ()=>{
  const r=sx(null,'AO({op:"set",path:"entity.address",value:"A"});var ap=applyScenario(R,S);return {s:ap.revenueStatus,q:ap.state.revenueQ7.fiscalYear};');
  return (r.s==='none'&&r.q==='2025')||r; });

/* waived right, heldAt */
t('T5 a waived right still counts: marking a foreign veto right waived leaves Q4 Yes and raises Q4-02', ()=>{
  const r=sx(RIGHT,'AO({op:"update",list:"rights",rowId:"rt1",fields:{waived:true}});var ev=evaluateScenario(R,S);return {b:BA()["4"],s:AN(ev)["4"],ch:CH(ev),f:FR(ev),m:ev.findings.filter(function(x){return x.rule==="Q4-02";}).map(function(x){return x.msg;})};');
  return (r.b==='yes'&&r.s==='yes'&&!r.ch.length&&r.f.includes('Q4-02')&&/still counts/.test(r.m[0]))||r; });
t('T5 Q4-02 end to end, negatives: waived false, waived on a U.S. holder and a non-waived edit do not fire it; an added waived foreign right does', ()=>{
  const a=sx(RIGHT,'AO({op:"update",list:"rights",rowId:"rt1",fields:{waived:false}});return FR(evaluateScenario(R,S));');
  const b=sx(c=>{ RIGHT(c); c.baseline.rights[0].country='United States'; },'AO({op:"update",list:"rights",rowId:"rt1",fields:{waived:true}});return FR(evaluateScenario(R,S));');
  const c=sx(RIGHT,'AO({op:"update",list:"rights",rowId:"rt1",fields:{decisions:"A fictional decision"}});return FR(evaluateScenario(R,S));');
  const d=sx(RIGHT,'AO({op:"add",list:"rights",fields:{holder:"New Holder",country:"Ruritania",kind:"Veto or consent over decisions",waived:true}});return FR(evaluateScenario(R,S));');
  return (!a.includes('Q4-02')&&!b.includes('Q4-02')&&!c.includes('Q4-02')&&d.includes('Q4-02'))||{a,b,c,d}; });
t('T5 moving heldAt changes nothing: no item changes and ORG-01 fires (debt and person)', ()=>{
  const r=sx(DEBT,'AO({op:"update",list:"debts",rowId:"d1",fields:{heldAt:"Cedar Test Ltd"}});var ev=evaluateScenario(R,S);var S2=createScenario(R,"p");scenarioAddOp(R,S2.id,{op:"update",list:"people",rowId:"p1",fields:{heldAt:"Test Division"}});var ev2=evaluateScenario(R,S2);return {ch:CH(ev),f:FR(ev),ch2:CH(ev2),f2:FR(ev2)};');
  return (!r.ch.length&&r.f.includes('ORG-01')&&!r.ch2.length&&r.f2.includes('ORG-01'))||r; });
t('T5 ORG-01 end to end, negative: heldAt together with another field does not fire it', ()=>{
  const r=sx(DEBT,'AO({op:"update",list:"debts",rowId:"d1",fields:{heldAt:"Cedar Test Ltd",conversionPct:"3"}});return FR(evaluateScenario(R,S));');
  return !r.includes('ORG-01')||r; });
t('T5 Q7-02 end to end, negatives: basis Actual and a basis alone do not fire it; an added source with basis Projected does and leaves Q7a as the baseline', ()=>{
  const a=sx(null,'AO({op:"set",path:"revenue.basis",value:"Actual"});AO({op:"set",path:"revenue.fiscalYear",value:"2026"});return FR(evaluateScenario(R,S));');
  const b=sx(null,'AO({op:"set",path:"revenue.basis",value:"Projected"});return FR(evaluateScenario(R,S));');
  const c=sx(null,'AO({op:"set",path:"revenue.basis",value:"Projected"});AO({op:"add",list:"revenue.sources",fields:{name:"Planned Buyer",country:"Ruritania",pct:"4"}});var ev=evaluateScenario(R,S);return {f:FR(ev),b:BA()["7a"],s:AN(ev)["7a"]};');
  return (!a.includes('Q7-02')&&!b.includes('Q7-02')&&c.f.includes('Q7-02')&&c.b===c.s)||{a,b,c}; });

/* diff */
t('T5 diff: a scenario that removes the only foreign owner changes Q1 from Yes to No and diffScenario marks exactly that item', ()=>{
  const r=sx(ONEOWN,'AO({op:"remove",list:"owners",rowId:"o1"});var ev=evaluateScenario(R,S);return {b:BA()["1"],s:AN(ev)["1"],ch:CH(ev),n:ev.diff.length,keys:ev.diff.map(function(d){return d.key;}),rs:ev.diff[0].reasonsBaseline.map(function(x){return x.rule;}),rs2:ev.diff[0].reasonsScenario.length};');
  return (r.b==='yes'&&r.s==='no'&&JSON.stringify(r.ch)==='["1:yes->no"]'&&r.n===10&&JSON.stringify(r.keys)==='["1","2","3","4","5","6","7a","7b","8","9"]'&&r.rs.includes('Q1-D1')&&r.rs2===0)||r; });
t('T5 diff: an empty scenario reports ten unchanged rows', ()=>{
  const r=sx(null,'var ev=evaluateScenario(R,S);return {ch:CH(ev),n:ev.diff.length};'); return (!r.ch.length&&r.n===10)||r; });
t('T5 diffScenario directly: yes->no, no->yes, Undetermined on either side, unchanged', ()=>{
  const r=PR.J('(function(){var mk=function(a){var o={};FORM_ITEMS.forEach(function(it,i){o[it.key]={answer:a[i],reasons:[],causes:[]};});return o;};var d=diffScenario(mk(["yes","no","undetermined","no","yes","no","no","no","no","no"]),mk(["no","yes","no","undetermined","yes","no","no","no","no","no"]));return d.map(function(x){return x.change;});})()');
  return (JSON.stringify(r)==='["yes->no","no->yes","undetermined","undetermined","unchanged","unchanged","unchanged","unchanged","unchanged","unchanged"]')||r; });
t('T5 diff: adding a foreign owner to a record with none changes Q1 from No to Yes', ()=>{
  const r=sx(c=>{ c.baseline.owners=[]; c.baseline.parents=[]; c.baseline.affiliates=[]; },'AO({op:"add",list:"owners",fields:{name:"Fictional Newcomer",country:"Ruritania",pctEquity:"12",pctVoting:"5"}});var ev=evaluateScenario(R,S);return {ch:CH(ev)};');
  return r.ch.includes('1:no->yes')||r; });

/* lifecycle API */
t('T5 scenario lifecycle API: create, rename, describe, set aside, restore, delete; a blank name is refused; audit entries are written', ()=>{
  const r=sx(null,'var s2=createScenario(R,"");var nm=s2.name;var rn=renameScenario(R,S.id,"Renamed");var rn0=renameScenario(R,S.id,"   ");var d=setScenarioDescription(R,S.id,"Fictional note");var a=setAsideScenario(R,S.id,true);var st1=S.status;var b=setAsideScenario(R,S.id,false);var st2=S.status;var del=deleteScenario(R,s2.id);return {nm:nm,rn:rn,rn0:rn0,d:d,desc:S.description,name:S.name,st1:st1,st2:st2,b:b,del:del,left:R.scenarios.length,act:S.audit.map(function(x){return x.action;}),ra:R.audit.map(function(x){return x.action;}),miss:[renameScenario(R,"nope","x"),deleteScenario(R,"nope"),findScenario(R,"nope")]};');
  return (/^Scenario \d+$/.test(r.nm)&&r.rn&&!r.rn0&&r.d&&r.desc==='Fictional note'&&r.name==='Renamed'&&r.st1==='set aside'&&r.st2==='draft'&&r.del&&r.left===1&&r.act.includes('Set aside')&&r.act.includes('Renamed')&&r.ra.includes('Scenario created')&&r.ra.includes('Scenario deleted')&&JSON.stringify(r.miss)==='[false,false,null]')||r; });
t('T5 only a draft is editable: a set-aside or adopted scenario refuses new changes, edits and takings-out; an adopted one also refuses rename, description, set aside and delete', ()=>{
  const r=sx(null,'var o=AO({op:"add",list:"debts"});S.status="set aside";var a=[AO({op:"add",list:"debts"}),scenarioUpdateOp(R,S.id,o.id,{note:"x"}),scenarioRemoveOp(R,S.id,o.id,true)];S.status="adopted";var b=[AO({op:"add",list:"debts"}),scenarioUpdateOp(R,S.id,o.id,{note:"x"}),scenarioRemoveOp(R,S.id,o.id,true),renameScenario(R,S.id,"x"),setScenarioDescription(R,S.id,"x"),setAsideScenario(R,S.id,true),deleteScenario(R,S.id)];return {a:a,b:b,n:S.ops.length,name:S.name};');
  return (JSON.stringify(r.a)==='[null,null,false]'&&JSON.stringify(r.b)==='[null,null,false,false,false,false,false]'&&r.n===1&&r.name==='Test scenario')||r; });
t('T5 the revision rises by one on every change to the ops', ()=>{
  const r=sx(null,'var r0=S.revision;var o=AO({op:"add",list:"debts"});var r1=S.revision;scenarioUpdateOp(R,S.id,o.id,{note:"Real-world change"});var r2=S.revision;scenarioUpdateOp(R,S.id,o.id,{fields:{creditor:"C"}});var r3=S.revision;scenarioRemoveOp(R,S.id,o.id,true);return [r0,r1,r2,r3,S.revision,S.ops.length];');
  return JSON.stringify(r)==='[0,1,2,3,4,0]'||r; });
t('T5 an update op edited later merges fields into one op; updates to an add write into its row', ()=>{
  const r=sx(null,'var u=AO({op:"update",list:"owners",rowId:"o1",fields:{name:"A"}});scenarioUpdateOp(R,S.id,u.id,{fields:{country:"Freedonia"}});var a=AO({op:"add",list:"debts"});scenarioUpdateOp(R,S.id,a.id,{fields:{creditor:"Late"}});return {n:S.ops.length,f:S.ops[0].fields,c:S.ops[1].row.creditor};');
  return (r.n===2&&r.f.name==='A'&&r.f.country==='Freedonia'&&r.c==='Late')||r; });

/* setComplete without an audit array */
t('T5 setComplete works on a record with no audit array (it creates one) and still refuses an unknown area', ()=>{
  const r=PR.J('(function(){var r={baseline:{complete:{}}};var a=setComplete(r,"L1",true);var n=Array.isArray(r.audit)?r.audit.length:-1;var b=setComplete(r,"L6",true);var c=setComplete(r,"__proto__",true);var q=normalizeRecord(JSON.parse(JSON.stringify(blankRecord())));delete q.audit;var d=setComplete(q,"L7",true);return {a:a,n:n,l1:r.baseline.complete.L1,b:b,c:c,d:d,qa:q.audit.length,l7:q.baseline.complete.L7};})()');
  return (r.a===true&&r.n===1&&r.l1===true&&r.b===false&&r.c===false&&r.d===true&&r.qa===1&&r.l7===true)||r; });

/* ═══════════════ T5 (S6). Scenario editor through real events, T10 basics ═══════════════ */
H('T5. Scenario editor: lifecycle through real events');
const SC_REC=F5(c=>{ c.baseline.debts=[]; }); SC_REC.id='scn-ui-fixture';
async function openScnPage(idb,rec){
  const S=await openPage(idb); if(rec) await S.E('storePut(normalizeRecord('+JSON.stringify(rec)+'))');
  await S.E('renderDashboard()'); const card=S.cards().find(c=>c.dataset.id===(rec?rec.id:S.cards()[0].dataset.id)); card.querySelector('[data-act="open"]').click();
  await waitFor(()=>S.E('CUR')&&S.D.getElementById('navScenarios'),'the entity view'); return S; }
async function newScn(S,name){ S.w.__PROMPT=name; S.byId('btnNewScn').click(); await waitFor(()=>S.D.getElementById('scnName'),'the scenario editor'); }
const scnIds=S=>[...S.D.querySelectorAll('#scnList [data-scn]')].map(c=>c.dataset.scn);
const scnNames=S=>[...S.D.querySelectorAll('#scnList [data-scn] h3')].map(h=>h.textContent);
const ansOf=(S,k,col)=>S.D.querySelector('#diffTable tr[data-item="'+k+'"] td.'+col).dataset.answer;
const normalizeFx=rec=>JSON.parse(PR.E('JSON.stringify(normalizeRecord('+JSON.stringify(rec)+'))'));
const IDU=newIdb(); let SU, scnId, addedRow;
await ta('the Baseline and Scenarios view bar switches views; Scenarios shows an empty list with a New scenario button', async()=>{
  SU=await openScnPage(IDU,SC_REC);
  const hiddenBefore=SU.byId('scenView').classList.contains('hidden'); SU.byId('navScenarios').click();
  const shown=!SU.byId('scenView').classList.contains('hidden')&&SU.byId('stepBar').classList.contains('hidden');
  const empty=/No scenarios yet/.test(SU.byId('scnList').textContent)&&!!SU.byId('btnNewScn'); SU.byId('navBaseline').click();
  const back=SU.byId('scenView').classList.contains('hidden')&&!SU.byId('stepBar').classList.contains('hidden'); SU.byId('navScenarios').click();
  return (hiddenBefore&&shown&&empty&&back)||{hiddenBefore,shown,empty,back}; });
await ta('create: New scenario asks for a name, adds a draft with no changes and opens the editor with the ten-row diff', async()=>{
  await newScn(SU,'First Scenario'); scnId=SU.E('CUR.scenarios[0].id');
  const s=SU.J('CUR.scenarios[0]'); return (s.name==='First Scenario'&&s.status==='draft'&&s.ops.length===0&&SU.byId('scnName').value==='First Scenario'&&SU.byId('scnTitle').textContent==='First Scenario'&&!!SU.byId('diffTable')&&SU.D.querySelectorAll('#diffTable tbody tr').length===10&&/No Yes or No answer differs/.test(SU.byId('diffSummary').textContent))||s; });
await ta('cancelling the name prompt creates nothing', async()=>{
  SU.byId('scnBack').click(); SU.w.__PROMPT=null; SU.byId('btnNewScn').click(); await sleep(50); return (SU.E('CUR.scenarios.length')===1&&!!SU.D.getElementById('scnList'))||SU.E('CUR.scenarios.length'); });
await ta('rename through the name box and describe through the description box (events), with audit entries', async()=>{
  SU.D.querySelector('#scnList [data-act="sopen"]').click(); await waitFor(()=>SU.D.getElementById('scnName'),'editor');
  SU.typeIn('scnName','Renamed Scenario'); SU.typeIn('scnDesc','A fictional description of the change.');
  const s=SU.J('CUR.scenarios[0]'); return (s.name==='Renamed Scenario'&&s.description==='A fictional description of the change.'&&SU.byId('scnTitle').textContent==='Renamed Scenario'&&s.audit.some(a=>a.action==='Renamed'))||s; });
await ta('a blank name typed into the name box is ignored', async()=>{ SU.typeIn('scnName','   '); return SU.E('CUR.scenarios[0].name')==='Renamed Scenario'||SU.E('CUR.scenarios[0].name'); });
await ta('add through the editor: Add foreign debt creates one add op; typing into the new row fills that op, not a new one; the diff shows Q6 Yes', async()=>{
  SU.D.querySelector('#slist-debts [data-act="sadd"]').click(); await waitFor(()=>SU.E('CUR.scenarios[0].ops.length')===1,'the add op');
  addedRow=SU.E('CUR.scenarios[0].ops[0].rowId'); SU.typeIn('s-'+addedRow+'-creditor','Fictional UI Lender'); SU.typeIn('s-'+addedRow+'-country','Freedonia');
  const s=SU.J('CUR.scenarios[0]');
  return (s.ops.length===1&&s.ops[0].op==='add'&&s.ops[0].list==='debts'&&s.ops[0].row.creditor==='Fictional UI Lender'&&ansOf(SU,'6','scn')==='yes'&&ansOf(SU,'6','base')==='no'&&SU.D.querySelector('#diffTable tr[data-item="6"] td.chg').dataset.change==='no->yes'&&/Fictional UI Lender/.test(SU.byId('scnOps').textContent)&&SU.byId('srow-'+addedRow).querySelector('[data-smark]').textContent==='Added in this scenario')||s; });
await ta('update through the editor: Change opens a baseline row; one edit creates one update op, a second field merges into it; the baseline row is untouched', async()=>{
  SU.byId('srow-o2').querySelector('[data-act="schange"]').click(); SU.typeIn('s-o2-pctEquity','1');
  const n1=SU.E('CUR.scenarios[0].ops.length'); SU.typeIn('s-o2-pctVoting','1'); const s=SU.J('CUR.scenarios[0]'); const op=s.ops[1];
  return (n1===2&&s.ops.length===2&&op.op==='update'&&op.rowId==='o2'&&op.fields.pctEquity==='1'&&op.fields.pctVoting==='1'&&SU.E('CUR.baseline.owners[1].pctEquity')==='30'&&SU.byId('srow-o2').querySelector('[data-smark]').textContent==='Changed in this scenario')||s.ops; });
await ta('an edit that leaves the value as it is creates no op', async()=>{ const n=SU.E('CUR.scenarios[0].ops.length'); SU.typeIn('s-o2-pctEquity','1'); return SU.E('CUR.scenarios[0].ops.length')===n||SU.E('CUR.scenarios[0].ops.length'); });
await ta('set through the editor: a revenue value and the basis select create one set op each; a note box fills the op note; the Projected finding Q7-02 shows', async()=>{
  SU.typeIn('sv-revenue-totalForeignPct','20'); const sel=SU.byId('sv-revenue-basis'); sel.value='Projected'; SU.fire(sel,'change');
  const ops=SU.J('CUR.scenarios[0].ops'); const sets=ops.filter(o=>o.op==='set').map(o=>o.path+'='+o.value);
  const opId=ops[ops.length-1].id; SU.typeIn('snote-'+opId,'A fictional real-world change'); const note=SU.E('CUR.scenarios[0].ops[CUR.scenarios[0].ops.length-1].note');
  return (JSON.stringify(sets)==='["revenue.totalForeignPct=20","revenue.basis=Projected"]'&&note==='A fictional real-world change'&&[...SU.D.querySelectorAll('#scnFindBox [data-rule]')].some(f=>f.dataset.rule==='Q7-02'))||{sets,note}; });
await ta('remove through the editor: Remove on a baseline row creates a remove op and the row shows as removed; Undo removal takes the op out', async()=>{
  SU.byId('srow-o1').querySelector('[data-act="srem"]').click(); await waitFor(()=>SU.E('CUR.scenarios[0].ops.some(function(o){return o.op==="remove";})'),'the remove op');
  const gone=SU.byId('srow-o1').classList.contains('gone')&&!!SU.byId('srow-o1').querySelector('[data-act="sundo"]'); const n=SU.E('CUR.scenarios[0].ops.length');
  SU.byId('srow-o1').querySelector('[data-act="sundo"]').click(); await waitFor(()=>SU.E('CUR.scenarios[0].ops.length')===n-1,'undo');
  return (gone&&!SU.byId('srow-o1').classList.contains('gone')&&SU.E('CUR.baseline.owners.length')===2)||{gone}; });
await ta('removing a row that this scenario added removes the add and the row disappears; Q6 returns to No', async()=>{
  const n=SU.E('CUR.scenarios[0].ops.length'); SU.byId('srow-'+addedRow).querySelector('[data-act="srem"]').click(); await waitFor(()=>!SU.D.getElementById('srow-'+addedRow),'the added row to go');
  return (SU.E('CUR.scenarios[0].ops.length')===n-1&&!SU.E('CUR.scenarios[0].ops.some(function(o){return o.rowId==='+JSON.stringify(addedRow)+';})')&&ansOf(SU,'6','scn')==='no')||SU.E('CUR.scenarios[0].ops.length'); });
await ta('the baseline is unchanged after every editor action above (deep-equal to the fixture)', async()=>{
  const b=SU.J('CUR.baseline'), e=SU.J('CUR.entity'); const want=normalizeFx(SC_REC);
  return (JSON.stringify(b)===JSON.stringify(want.baseline)&&JSON.stringify(e)===JSON.stringify(want.entity))||'baseline changed'; });
await ta('the scenario page carries the three statements and the disclaimer verbatim', async()=>{
  const got=[...SU.D.querySelectorAll('#scnStatements [data-statement]')].map(p=>[p.dataset.statement,p.textContent]);
  const want=Object.entries(Object.assign({},STATEMENT_TEXT,{disclaimer:DISCLAIMER_TEXT})); return JSON.stringify(got)===JSON.stringify(want)||got; });
await ta('set aside: the list shows Set aside, its editor is read-only (no add, change or remove controls, name box disabled); restore makes it a draft again', async()=>{
  SU.byId('scnBack').click(); SU.D.querySelector('#scnList [data-act="saside"]').click(); await waitFor(()=>/Set aside/.test(SU.byId('scnList').querySelector('.chip').textContent),'chip');
  const st=SU.E('CUR.scenarios[0].status'); SU.D.querySelector('#scnList [data-act="sopen"]').click(); await waitFor(()=>SU.D.getElementById('scnName'),'editor');
  const ro=SU.byId('scnName').disabled&&!SU.D.querySelector('#scenView [data-act="sadd"],#scenView [data-act="srem"],#scenView [data-act="schange"],#scenView [data-act="sundo"]');
  const n=SU.E('CUR.scenarios[0].ops.length'); SU.typeIn('scnDesc','ignored'); const desc=SU.E('CUR.scenarios[0].description');
  SU.byId('scnBack').click(); SU.D.querySelector('#scnList [data-act="saside"]').click(); await waitFor(()=>SU.E('CUR.scenarios[0].status')==='draft','restore');
  return (st==='set aside'&&ro&&desc==='A fictional description of the change.'&&SU.E('CUR.scenarios[0].ops.length')===n)||{st,ro,desc}; });
await ta('the editor changes persist across a reload on the same IndexedDB (name, description, op count, set values)', async()=>{
  await SU.E('flushSave()'); const ops=SU.E('CUR.scenarios[0].ops.length'); SU.close();
  const R=await openScnPage(IDU,null); R.byId('navScenarios').click();
  const names=scnNames(R); const meta=R.D.querySelector('#scnList .meta').textContent;
  R.D.querySelector('#scnList [data-act="sopen"]').click(); await waitFor(()=>R.D.getElementById('scnName'),'editor');
  const ok=R.byId('scnName').value==='Renamed Scenario'&&R.byId('scnDesc').value==='A fictional description of the change.'&&R.byId('sv-revenue-totalForeignPct').value==='20'&&R.byId('sv-revenue-basis').value==='Projected';
  SU=R; return (JSON.stringify(names)==='["Renamed Scenario"]'&&new RegExp(ops+' change').test(meta)&&ok)||{names,meta,ops}; });
await ta('delete: declining keeps the scenario; confirming removes it from the list and the record, with an audit entry, baseline intact', async()=>{
  SU.byId('scnBack').click(); SU.w.__CONFIRM=false; SU.D.querySelector('#scnList [data-act="sdel"]').click(); await waitFor(()=>SU.E('window.__CONFIRM_LOG.length')>=1,'confirm'); await sleep(30);
  const kept=SU.E('CUR.scenarios.length')===1; SU.w.__CONFIRM=true; SU.D.querySelector('#scnList [data-act="sdel"]').click(); await waitFor(()=>SU.E('CUR.scenarios.length')===0,'deleted');
  return (kept&&/No scenarios yet/.test(SU.byId('scnList').textContent)&&SU.E('CUR.audit.some(function(a){return a.action==="Scenario deleted";})')&&SU.E('CUR.baseline.owners.length')===2)||{kept}; });
await ta('hostile scenario name, description, row text and note render as text in the list, editor, ops list and diff', async()=>{
  await newScn(SU,HOSTILE); SU.typeIn('scnDesc',HOSTILE);
  SU.D.querySelector('#slist-debts [data-act="sadd"]').click(); await waitFor(()=>SU.E('CUR.scenarios[0].ops.length')===1,'add'); const rid=SU.E('CUR.scenarios[0].ops[0].rowId');
  SU.typeIn('s-'+rid+'-creditor',HOSTILE); SU.typeIn('s-'+rid+'-country','Freedonia'); SU.typeIn('snote-'+SU.E('CUR.scenarios[0].ops[0].id'),HOSTILE);
  const inEditor=SU.D.querySelectorAll('#scenView img,#scenView script').length; const diffTxt=SU.byId('diffTable').textContent.includes(HOSTILE); const title=SU.byId('scnTitle').textContent===HOSTILE; const nameVal=SU.byId('scnName').value===HOSTILE;
  SU.byId('scnBack').click(); const inList=SU.D.querySelectorAll('#scnList img,#scnList script').length; const listTxt=SU.byId('scnList').textContent.includes(HOSTILE);
  return (inEditor===0&&inList===0&&diffTxt&&title&&nameVal&&listTxt&&SU.w.__pwn===undefined)||{inEditor,inList,diffTxt,title,nameVal,listTxt}; });
SU.close();

/* list order */
await ta('T10 the scenario list is in creation order (not by name) and does not change when outcomes change, a scenario is set aside or restored', async()=>{
  const S=await openScnPage(newIdb(),SC_REC); S.byId('navScenarios').click();
  for(const n of ['Zeta first','Alpha second','Mid third']){ await newScn(S,n); S.byId('scnBack').click(); }
  const ids0=scnIds(S), names0=scnNames(S);
  S.D.querySelector('#scnList [data-scn="'+ids0[1]+'"] [data-act="sopen"]').click(); await waitFor(()=>S.D.getElementById('scnName'),'editor'); S.byId('srow-o1').querySelector('[data-act="srem"]').click(); await waitFor(()=>S.E('CUR.scenarios[1].ops.length')===1,'op');
  S.byId('scnBack').click(); const afterChange=scnIds(S);
  S.D.querySelector('#scnList [data-scn="'+ids0[0]+'"] [data-act="saside"]').click(); const afterAside=scnIds(S); S.D.querySelector('#scnList [data-scn="'+ids0[0]+'"] [data-act="saside"]').click(); const afterRestore=scnIds(S);
  S.close(); const same=JSON.stringify(ids0)===JSON.stringify(afterChange)&&JSON.stringify(ids0)===JSON.stringify(afterAside)&&JSON.stringify(ids0)===JSON.stringify(afterRestore);
  return (JSON.stringify(names0)==='["Zeta first","Alpha second","Mid third"]'&&same)||{names0,ids0,afterChange,afterAside,afterRestore}; });

H('T10 (basics). No control creates an op except the user\'s editor actions');
t('T10 static: scenarioAddOp, scenarioUpdateOp and scenarioRemoveOp are called only from the editor event handlers, and ops are pushed only inside scenarioAddOp', ()=>{
  const enclosing=idx=>{ const head=appJs.slice(0,idx); const m=[...head.matchAll(/function\s+([A-Za-z0-9_$]+)\s*\(/g)]; return m.length?m[m.length-1][1]:''; };
  const bad=[]; [...appJs.matchAll(/\b(scenarioAddOp|scenarioUpdateOp|scenarioRemoveOp)\s*\(/g)].forEach(m=>{ const ls=appJs.lastIndexOf('\n',m.index)+1; if(/^\s*(\/\*|\/\/)/.test(appJs.slice(ls,m.index))||/function\s+$/.test(appJs.slice(0,m.index))) return; const fn=enclosing(m.index); if(!['scenarioAddOp','scenarioUpdateOp','scenarioRemoveOp','scnEditField','scnEditSet','onScnInput','onScnClick'].includes(fn)) bad.push(m[1]+' in '+fn); });
  [...appJs.matchAll(/\.ops\.push\(/g)].forEach(m=>{ const fn=enclosing(m.index); if(fn!=='scenarioAddOp') bad.push('ops.push in '+fn); });
  return !bad.length||bad; });
await ta('T10 dynamic: opening an entity and the Scenarios view creates no op; Change and navigation buttons create none; each Add button creates exactly one add op for its own list; Remove creates only the remove op of its row', async()=>{
  const S=await openScnPage(newIdb(),SC_REC); S.w.eval('window.__CALLS=[];["scenarioAddOp","scenarioUpdateOp","scenarioRemoveOp"].forEach(function(n){var f=window[n];window[n]=function(){window.__CALLS.push([n,JSON.stringify(arguments[2])]);return f.apply(this,arguments);};});');
  S.byId('navScenarios').click(); await newScn(S,'Scan Scenario'); const n0=S.E('CUR.scenarios[0].ops.length'); const calls0=S.E('window.__CALLS.length');
  const acts=[...new Set([...S.D.querySelectorAll('#scenView button')].map(b=>b.dataset.act))].sort();
  const unknown=acts.filter(a=>!['sadd','sback','schange','srem','scconfirm','sadopt','sexport','sreopen'].includes(a));   // S10: Mark adopted, Export and Reopen as draft are on the page and create no op (checked in T10 (S10) below)
  S.D.querySelectorAll('#scenView [data-act="schange"]').forEach(b=>b.click()); const afterChange=S.E('CUR.scenarios[0].ops.length');
  S.byId('scConfirm').click(); await sleep(30); const afterConfirm=S.E('CUR.scenarios[0].ops.length'), confirmCalls=S.E('window.__CALLS.length');   // scconfirm (the substance check's Confirm) creates no op
  const lists=[...S.D.querySelectorAll('#scenView [data-act="sadd"]')].map(b=>b.dataset.list);
  for(let i=0;i<lists.length;i++){ S.D.querySelector('#scenView [data-act="sadd"][data-list="'+lists[i]+'"]').click(); await waitFor(()=>S.E('CUR.scenarios[0].ops.length')===i+1,'add '+lists[i]); }
  const ops=S.J('CUR.scenarios[0].ops'); const calls=S.J('window.__CALLS');
  const onlyAdds=ops.every(o=>o.op==='add')&&JSON.stringify(ops.map(o=>o.list))===JSON.stringify(lists)&&calls.length===lists.length&&calls.every((c,i)=>c[0]==='scenarioAddOp'&&JSON.stringify(JSON.parse(c[1]))===JSON.stringify({op:'add',list:lists[i]}));
  const nb=calls.length; S.byId('srow-o2').querySelector('[data-act="srem"]').click(); await waitFor(()=>S.E('window.__CALLS.length')>nb,'remove call'); const rc=S.J('window.__CALLS').slice(nb);
  const rem=rc.length===1&&rc[0][0]==='scenarioAddOp'&&JSON.stringify(JSON.parse(rc[0][1]))==='{"op":"remove","list":"owners","rowId":"o2"}';
  const before=S.E('CUR.scenarios[0].ops.length'); S.byId('scnBack').click(); S.D.querySelector('#scnList [data-act="sopen"]').click(); S.byId('navBaseline').click(); S.byId('navScenarios').click(); const view=S.E('CUR.scenarios[0].ops.length')===before;
  S.close();
  return (n0===0&&calls0===0&&!unknown.length&&afterChange===0&&afterConfirm===0&&confirmCalls===0&&lists.length===10&&onlyAdds&&rem&&view)||{n0,calls0,unknown,afterChange,afterConfirm,confirmCalls,lists:lists.length,onlyAdds,rem,view}; });
t('T10 evaluation reads a scenario and never writes to it (evaluateScenario and applyScenario leave the scenario as it was)', ()=>{
  const r=sx(null,'AO({op:"update",list:"owners",rowId:"o1",fields:{name:"N"}});var a=JSON.stringify(S);evaluateScenario(R,S);applyScenario(R,S);return a===JSON.stringify(S);'); return r===true||'scenario changed'; });

/* ═══════════════ T6 (S7). The substance check: wording, blocking, staleness, reflection, withdrawal ═══════════════ */
H('T6. Substance check: questions, blocking and staleness');
const scCheck=(mut,answers,o)=>{ o=o||{}; return scx(mut,(o.pre||'')+'ANS('+JSON.stringify(answers||{})+','+(o.conf===false?'false':'true')+','+JSON.stringify(o.nn||[])+');'+(o.post||'')+'return substanceCheck(R,S);'); };
const hasReason=(list,code,id)=>list.some(x=>x.code===code&&(id===undefined||x.id===id));
const SC_IDS_JS=['SC-1','SC-2','SC-3','SC-4','SC-5','SC-6','SC-7','SC-8'];
t('SC_QUESTIONS holds the eight designed questions, ids SC-1 to SC-8 in order, each tied to its rule SC-01 to SC-08',()=>{
  const q=PR.J('SC_QUESTIONS'); return (JSON.stringify(q.map(x=>x.id))===JSON.stringify(SC_IDS_JS)&&JSON.stringify(q.map(x=>x.rule))===JSON.stringify(SC_IDS_JS.map(x=>'SC-0'+x.slice(3)))&&JSON.stringify(PR.J('SC_IDS'))===JSON.stringify(SC_IDS_JS))||q.map(x=>x.id+'/'+x.rule); });
const DESIGN_S6=DESIGN_MD.split(/^## 6\. Substance check/m)[1].split(/^## 7\./m)[0];   // section 6, with its 6.1 record-test table after the heading below
const DESIGN_SC=(()=>{ const sec=DESIGN_S6.split(/^### 6\.1/m)[0]; const rows={};
  sec.split(/\r?\n/).forEach(l=>{ const m=l.match(/^\|\s*(SC-\d)\s*\|/); if(m){ const c=l.split('|').map(x=>x.trim()); c.shift(); c.pop(); rows[m[1]]={question:c[1],yes:c[2],reflected:c[3],rule:c[4],basis:c[5],cells:c.length}; } }); return rows; })();
t('docs/DESIGN.md section 6 table was parsed (eight rows of six cells)',()=>(Object.keys(DESIGN_SC).length===8&&Object.values(DESIGN_SC).every(r=>r.cells===6&&r.question&&r.yes&&r.rule&&r.basis))||DESIGN_SC);
t('each question text equals DESIGN.md section 6 verbatim',()=>{ const q=PR.J('SC_QUESTIONS'); const bad=q.filter(x=>!DESIGN_SC[x.id]||x.text!==DESIGN_SC[x.id].question).map(x=>x.id); return !bad.length||bad; });
t('each "A Yes means", rule and basis equals the DESIGN.md section 6 column verbatim',()=>{ const q=PR.J('SC_QUESTIONS'); const bad=q.filter(x=>!DESIGN_SC[x.id]||x.yes!==DESIGN_SC[x.id].yes||x.rule!==DESIGN_SC[x.id].rule||x.basis!==DESIGN_SC[x.id].basis).map(x=>x.id); return !bad.length||bad; });
t('a fresh scenario: nothing answered, not confirmed, not complete; Negated and adoption are blocked as not complete',()=>{
  const c=scCheck(NOMUT,{},{conf:false});
  return (c.answered===false&&c.confirmed===false&&c.current===false&&c.complete===false&&c.stale===false&&c.blocksNegated===true&&c.blocksAdoption===true&&c.questions.length===8&&c.missing.length===8&&c.causes.some(x=>x.code==='blank'&&x.ids.length===8)&&hasReason(c.blockReasons,'incomplete')&&hasReason(c.adoptionReasons,'incomplete')&&c.questions.every(q=>q.answer===''&&q.reflected===null&&q.counted===false))||c; });
t('all eight answered No and confirmed for this version: complete, current, and nothing blocks Negated or adoption',()=>{
  const c=scCheck(NOMUT,SC_NO);
  return (c.answered&&c.confirmed&&c.current&&c.complete&&!c.stale&&c.blocksNegated===false&&c.blockReasons.length===0&&c.blocksAdoption===false&&c.adoptionReasons.length===0&&!c.yes.length&&!c.unsure.length&&!c.unreflected.length&&!c.causes.length&&c.questions.every(q=>q.answer==='no'&&q.reflected===null&&q.counted===true))||c; });
SC_IDS_JS.forEach(q=>{
  t(q+': a Yes alone (the other seven No, noted and confirmed) sets blocksNegated, with a reason naming '+q,()=>{
    const c=scCheck(NOMUT,scAns(q));
    return (c.complete&&c.blocksNegated===true&&JSON.stringify(c.yes)===JSON.stringify([q])&&!c.unsure.length&&c.blockReasons.length===1&&hasReason(c.blockReasons,'yes',q)&&c.blockReasons[0].msg.includes(q))||c; });
  t(q+': Unsure alone (the other seven No, noted and confirmed) sets blocksNegated, with a reason naming '+q+', and blocks adoption',()=>{
    const c=scCheck(NOMUT,scAns(q,'unsure'));
    return (c.complete&&c.blocksNegated===true&&JSON.stringify(c.unsure)===JSON.stringify([q])&&!c.yes.length&&c.blockReasons.length===1&&hasReason(c.blockReasons,'unsure',q)&&c.blockReasons[0].msg.includes(q)&&c.blocksAdoption===true&&hasReason(c.adoptionReasons,'unsure',q))||c; });
});
t('several Yes and Unsure answers give one reason each, Yes first then Unsure, each in question order',()=>{
  const c=scCheck(NOMUT,Object.assign({},SC_NO,{'SC-2':'yes','SC-5':'unsure','SC-7':'yes'}));
  return (c.blocksNegated&&JSON.stringify(c.blockReasons.map(x=>x.code+':'+x.id))==='["yes:SC-2","yes:SC-7","unsure:SC-5"]')||c.blockReasons; });
t('a question left blank: not answered, not complete, Negated blocked, the cause names the question',()=>{
  const c=scCheck(NOMUT,Object.assign({},SC_NO,{'SC-6':''}),{conf:false});
  return (c.answered===false&&c.complete===false&&c.blocksNegated===true&&JSON.stringify(c.missing)==='["SC-6"]'&&c.answeredCount===7&&c.causes.some(x=>x.code==='blank'&&x.ids[0]==='SC-6'&&/SC-6/.test(x.msg)))||c; });
t('a Yes or an Unsure without a note: not answered (the cause names the question) and the confirm is refused',()=>{
  const c=scCheck(NOMUT,Object.assign({},SC_NO,{'SC-3':'yes','SC-4':'unsure'}),{nn:['SC-3','SC-4']});
  const r=scx(NOMUT,'ANS('+JSON.stringify(Object.assign({},SC_NO,{'SC-3':'yes'}))+',false,["SC-3"]);return {ok:confirmSubstanceCheck(R,S.id),rev:S.sc.confirmedRevision};');
  return (c.answered===false&&c.complete===false&&c.blocksNegated===true&&JSON.stringify(c.needNote)==='["SC-3","SC-4"]'&&c.causes.some(x=>x.code==='note'&&x.ids.length===2)&&r.ok===false&&r.rev===null)||{c,r}; });
t('a note made of spaces does not count as a note',()=>{ const c=scx(NOMUT,'ANS('+JSON.stringify(scAns('SC-2'))+',false,["SC-2"]);setScNote(R,S.id,"SC-2","    ");return substanceCheck(R,S);'); return (c.answered===false&&JSON.stringify(c.needNote)==='["SC-2"]')||c; });
t('answered but not confirmed: answered true, current false, complete false, an "unconfirmed" cause, Negated blocked, no answer counts',()=>{
  const c=scCheck(NOMUT,SC_NO,{conf:false}); const eff=scx(NOMUT,'ANS('+JSON.stringify(SC_NO)+',false);return scEffective(R,S);');
  return (c.answered===true&&c.confirmed===false&&c.current===false&&c.complete===false&&c.stale===false&&c.blocksNegated===true&&c.causes.some(x=>x.code==='unconfirmed')&&c.questions.every(q=>q.counted===false)&&Object.values(eff).every(v=>v===''))||{c,eff}; });
const STALE_CASES=[['an op is added to the scenario',addOp('debts',{creditor:'Fictional Lender',country:'Freedonia'})],
  ['a baseline row is edited','R.baseline.owners[0].name="Renamed Fictional Holdings";'],
  ['a baseline row is added','R.baseline.debts.push({id:"dz",creditor:"Fictional Lender",country:"Freedonia"});'],
  ['a baseline completeness confirmation is cleared (setComplete)','setComplete(R,"L1",false);'],
  ['a baseline completeness confirmation is changed (a direct edit of baseline.complete)','R.baseline.complete.L7=false;'],
  ['the entity profile is edited','R.entity.legalName="Renamed Harbor Test Systems LLC";'],
  ['the revision recorded with the confirmation no longer equals the scenario revision','S.sc.confirmedRevision=S.revision+1;'],
  ['the key recorded with the confirmation no longer equals the key of this version','S.sc.confirmedKey="not-the-key";']];
STALE_CASES.forEach(([label,post])=>{
  t('stale: after confirming, when '+label+' the check is stale, counts as not answered and is not complete',()=>{
    const c=scx(NOMUT,'ANS('+JSON.stringify(scAns('SC-1','no'))+',true);var before=substanceCheck(R,S);'+post+'var after=substanceCheck(R,S);return {before:{complete:before.complete,key:before.key},after:after,eff:scEffective(R,S)};');
    const a=c.after;
    return (c.before.complete===true&&a.confirmed===true&&a.stale===true&&a.current===false&&a.complete===false&&a.blocksNegated===true&&a.blocksAdoption===true&&a.causes.some(x=>x.code==='stale')&&a.questions.every(q=>q.counted===false&&q.answer==='no')&&Object.values(c.eff).every(v=>v==='')&&hasReason(a.blockReasons,'incomplete'))||c; }); });
t('the staleness key changes with the changes, the baseline, the profile and a completeness confirmation, and with nothing else',()=>{
  const k=post=>scx(NOMUT,post+'return substanceCheck(R,S).key;'); const base=k('');
  const same=[k(''),k('S.name="Renamed";S.description="A fictional description";'),k('setScAnswer(R,S.id,"SC-1","no");')];
  const diff=[k(addOp('debts',{creditor:'X',country:'Freedonia'})),k('R.baseline.owners[0].name="N";'),k('R.baseline.complete.L2=false;'),k('R.entity.cage="9ZZZ9";')];
  return (same.every(x=>x===base)&&diff.every(x=>x!==base)&&new Set(diff).size===4)||{base,same,diff}; });
t('stale then re-confirmed: the check is current and complete again',()=>{
  const c=scx(NOMUT,'ANS('+JSON.stringify(SC_NO)+',true);'+addOp('debts',{creditor:'X',country:'Freedonia'})+'var mid=substanceCheck(R,S).complete;var ok=confirmSubstanceCheck(R,S.id);var c=substanceCheck(R,S);return {mid:mid,ok:ok,complete:c.complete,stale:c.stale,rev:S.sc.confirmedRevision,srev:S.revision};');
  return (c.mid===false&&c.ok===true&&c.complete===true&&c.stale===false&&c.rev===c.srev)||c; });
t('a stale answer is kept for display (answer and note stay) but counted as not answered; a stale Unsure blocks Negated as incomplete, not as Unsure',()=>{
  const c=scCheck(NOMUT,scAns('SC-5','unsure'),{post:addOp('debts',{creditor:'X',country:'Freedonia'})});
  const q=c.questions.find(x=>x.id==='SC-5'); return (q.answer==='unsure'&&q.note==='A fictional note'&&q.counted===false&&c.blocksNegated===true&&hasReason(c.blockReasons,'incomplete')&&!hasReason(c.blockReasons,'unsure'))||c; });

H('T6. Substance check: a Yes must be reflected in the recorded structure');
const BASEMUT={ 'SC-1':c=>{ addAr(c); }, 'SC-2':c=>{ addR(c,VETO); }, 'SC-3':BARE(c=>{ addR(c,OBS); addOf(c); }), 'SC-4':OWN_NOM, 'SC-5':BARE(c=>{ addD(c); }), 'SC-6':c=>{ c.baseline.people[0].reportsToForeign=true; }, 'SC-7':BARE(c=>{ addOf(c); }), 'SC-8':c=>{ c.baseline.owners[0].contingent='Option to subscribe'; } };
const BAREMUT={ 'SC-1':NOMUT,'SC-2':NOMUT,'SC-3':NOMUT,'SC-4':NOMUT,'SC-5':BARE(),'SC-6':NOMUT,'SC-7':BARE(),'SC-8':NOMUT };
SC_IDS_JS.forEach(q=>{
  t(q+': a Yes that the recorded structure reflects is reflected true, is not unreflected, and does not block adoption on that ground (it still blocks Negated)',()=>{
    const c=scCheck(BASEMUT[q],scAns(q)); const x=c.questions.find(y=>y.id===q);
    return (x.reflected===true&&!c.unreflected.length&&c.blocksAdoption===false&&!c.adoptionReasons.length&&c.blocksNegated===true&&c.questions.filter(y=>y.id!==q).every(y=>y.reflected===null))||c; });
  t(q+': a Yes that the recorded structure does not reflect is reflected false and sets blocksAdoption with a reason naming '+q,()=>{
    const c=scCheck(BAREMUT[q],scAns(q)); const x=c.questions.find(y=>y.id===q);
    return (x.reflected===false&&JSON.stringify(c.unreflected)===JSON.stringify([q])&&c.blocksAdoption===true&&hasReason(c.adoptionReasons,'unreflected',q)&&c.adoptionReasons.find(r=>r.code==='unreflected').msg.includes(q)&&c.blocksNegated===true)||c; }); });
t('SC-4 is also reflected by a foreign right to elect or appoint directors, and by a foreign binding-authority right (not by an observer right)',()=>{
  const r=k=>scCheck(c=>{ addR(c,{kind:k}); },scAns('SC-4')).questions[3].reflected; const a=[r('Elect or appoint directors'),r('Binding authority to act for the entity'),r('Observer or attendance right')]; return JSON.stringify(a)==='[true,true,false]'||a; });
t('SC-4 is not reflected by a nominee owner that names no beneficial owner',()=>{ const c=scCheck(c=>{ c.baseline.owners[0].nominee=true; c.baseline.owners[0].beneficialOwner=''; },scAns('SC-4')); return c.questions[3].reflected===false||c.questions[3]; });
t('SC-2 is not reflected by a U.S. holder\'s veto right',()=>{ const a=scCheck(c=>{ addR(c,Object.assign({country:'United States'},VETO)); },scAns('SC-2')).questions[1].reflected; return a===false||a; });
t('reflection is read from the scenario\'s data: a right the scenario adds reflects SC-2; a right the scenario removes no longer does',()=>{
  const add=scCheck(NOMUT,scAns('SC-2'),{pre:addOp('rights',Object.assign({holder:'Fictional Holder',country:'Ruritania'},VETO))}).questions[1].reflected;
  const rem=scx(c=>{ addR(c,Object.assign({id:'vr1'},VETO)); },'AO({op:"remove",list:"rights",rowId:"vr1"});ANS('+JSON.stringify(scAns('SC-2'))+',true);return substanceCheck(R,S);');
  return (add===true&&rem.questions[1].reflected===false&&rem.blocksAdoption===true)||{add,rem:rem.questions[1]}; });
t('SC-1 is reflected only when Question 5 is Yes in the scenario state (an arrangement added by the scenario; one removed by it)',()=>{
  const add=scCheck(NOMUT,scAns('SC-1'),{pre:addOp('arrangements',{party:'Fictional Partner',country:'Freedonia',pctIncome:'1'})}).questions[0].reflected;
  const rem=scx(c=>{ addAr(c,{id:'ar9'}); },'AO({op:"remove",list:"arrangements",rowId:"ar9"});ANS('+JSON.stringify(scAns('SC-1'))+',true);return substanceCheck(R,S).questions[0].reflected;');
  return (add===true&&rem===false)||{add,rem}; });
t('only a Yes has a reflected value: No and Unsure answers give null',()=>{ const c=scCheck(NOMUT,Object.assign({},SC_NO,{'SC-3':'unsure'})); return c.questions.every(q=>q.reflected===null)||c.questions; });
t('a Yes that is reflected plus an Unsure: adoption is blocked for the Unsure only',()=>{
  const c=scCheck(BASEMUT['SC-2'],Object.assign({},SC_NO,{'SC-2':'yes','SC-6':'unsure'})); return (c.blocksAdoption&&c.adoptionReasons.length===1&&hasReason(c.adoptionReasons,'unsure','SC-6'))||c.adoptionReasons; });
t('an unconfirmed check blocks adoption as incomplete even when every Yes is reflected',()=>{ const c=scCheck(BASEMUT['SC-2'],scAns('SC-2'),{conf:false}); return (c.blocksAdoption&&hasReason(c.adoptionReasons,'incomplete')&&c.questions[1].reflected===true)||c; });

/* ═══════════════ T6 (build review M-1, OD-14). SC-10: the record wins when it contradicts a No (DESIGN.md 6.1) ═══════════════ */
H('T6. Substance check: the record wins over a No (SC-10, DESIGN.md 6.1)');
/* CHANGED ON PURPOSE (re-check OD-17, DESIGN.md 6.1): SC-3 moves from the "no test" rows to the record-test rows. */
const SC_TEST_Q=['SC-1','SC-2','SC-3','SC-4','SC-6','SC-8'], SC_NOTEST_Q=['SC-5','SC-7'];
const CONTRA={ 'SC-1':c=>{ addAr(c,{kind:'Side letter'}); }, 'SC-2':c=>{ addR(c,VETO); }, 'SC-3':c=>{ addR(c,OBS); addOf(c); addPer(c,{roles:R('observer'),foreignRole:'Adviser to a foreign fund'}); }, 'SC-4':OWN_NOM, 'SC-6':c=>{ c.baseline.people[0].reportsToForeign=true; }, 'SC-8':c=>{ c.baseline.owners[0].contingent='Option to subscribe'; } };
t('DESIGN.md 6.1 table: the rows with a record test are exactly SC-1, SC-2, SC-3, SC-4, SC-6 and SC-8; the rows with "no test" are exactly SC-5 and SC-7 (OD-17 moved SC-3)', ()=>{
  const sec=DESIGN_S6.split(/^### 6\.1/m)[1]||''; const rows={}; sec.split(/\r?\n/).forEach(l=>{ const m=l.match(/^\|\s*(SC-\d)\s*\|/); if(m){ const c=l.split('|').map(x=>x.trim()); rows[m[1]]=c; } });
  const none=Object.keys(rows).filter(k=>/^no test$/i.test(rows[k][2])).sort(), has=Object.keys(rows).filter(k=>!/^no test$/i.test(rows[k][2])).sort();
  const keys=PR.J('Object.keys(SC_RECORD)');
  return (Object.keys(rows).length===8&&rows['SC-1'].length===6&&JSON.stringify(none)==='["SC-5","SC-7"]'&&JSON.stringify(has)===JSON.stringify(SC_TEST_Q)&&JSON.stringify(keys.slice().sort())===JSON.stringify(SC_TEST_Q))||{none,has,keys}; });
SC_TEST_Q.forEach((q,i)=>{
  t(q+' record test: every answer No and the record contradicts it makes substanceCheck report contradicted true, name the rows, block Negated and adoption with code "contradicted", and leave the other questions untested or false', ()=>{
    const c=scCheck(CONTRA[q],SC_NO), x=c.questions.find(y=>y.id===q);
    return (x.contradicted===true&&Array.isArray(x.rows)&&x.rows.length>0&&JSON.stringify(c.contradicted)===JSON.stringify([q])&&c.blocksNegated===true&&c.blocksAdoption===true&&hasReason(c.adoptionReasons,'contradicted',q)&&hasReason(c.blockReasons,'contradicted',q)&&c.questions.filter(y=>y.id!==q&&SC_TEST_Q.indexOf(y.id)>=0).every(y=>y.contradicted===false))||c; });
  t(q+' record test: with the record that shows nothing the No stands (contradicted false, nothing blocks)', ()=>{ const c=scCheck(NOMUT,SC_NO), x=c.questions.find(y=>y.id===q); return (x.contradicted===false&&!c.contradicted.length&&c.blocksNegated===false&&c.blocksAdoption===false&&!hasReason(c.adoptionReasons,'contradicted'))||c; });
  t(q+' record test: answering Yes with the fact recorded clears the contradiction, the block on adoption and the SC-10 finding (the Yes is reflected; it still blocks Negated by SC-3.. rules)', ()=>{
    const c=scCheck(CONTRA[q],scAns(q)), x=c.questions.find(y=>y.id===q); const f=scRun(CONTRA[q],scAns(q)).filter(y=>y.rule==='SC-10');
    return (x.contradicted===false&&x.reflected===true&&!c.contradicted.length&&c.blocksAdoption===false&&!f.length)||{x,f}; });
  t(q+' record test: an unconfirmed or stale check does not read the record (contradicted false, only "incomplete" blocks)', ()=>{
    const a=scCheck(CONTRA[q],SC_NO,{conf:false}), b=scCheck(CONTRA[q],SC_NO,{post:addOp('debts',{creditor:'X',country:'Freedonia'})});
    return (!a.contradicted.length&&!b.contradicted.length&&hasReason(a.adoptionReasons,'incomplete')&&hasReason(b.adoptionReasons,'incomplete'))||{a:a.contradicted,b:b.contradicted}; }); });
SC_NOTEST_Q.forEach(q=>{
  t(q+' has no record test: contradicted is null whatever the record holds (observer right, debt, other factor, side letter, veto, nominee, reporting line, option all present)', ()=>{
    const c=scCheck(c=>{ addR(c,OBS); addR(c,VETO); addD(c); addOf(c); addAr(c,{kind:'Side letter'}); OWN_NOM(c); c.baseline.people[0].reportsToForeign=true; c.baseline.owners[0].contingent='Option'; },SC_NO), x=c.questions.find(y=>y.id===q); return (x.contradicted===null)||x; }); });
/* SC-3 record test (re-check OD-17, DQ-9): exactly four ties on a person whose roles include observer. */
t('SC-3 record test (OD-17): each of the four ties on an observer contradicts a No on its own, and the rows name the person',()=>{
  const g=o=>{ const c=scCheck(c=>{ addPer(c,Object.assign({name:'Obie Observer',roles:R('observer')},o)); },SC_NO).questions[2]; return c; };
  const r={fr:g({foreignRole:'Adviser to a foreign fund'}),frp:g({foreignRoleParty:'Gamma Fund'}),ap:g({appointedByForeign:true}),rt:g({reportsToForeign:true})};
  const bad=Object.keys(r).filter(k=>r[k].contradicted!==true||!r[k].rows.some(x=>/Obie Observer/.test(x))); return !bad.length||{bad,r}; });
t('SC-3 record test (OD-17): no tie, a non-U.S. citizenship alone, an L2 observer right alone, a blank tie, a tie on a person who is not an observer: none contradicts a No (DQ-9)',()=>{
  const g=m=>scCheck(m,SC_NO).questions[2].contradicted;
  const r=[g(NOMUT),g(c=>{ addPer(c,{citizenship:'Ruritania',roles:R('observer')}); }),g(c=>{ addR(c,OBS); }),g(c=>{ addPer(c,{roles:R('observer'),foreignRole:'  ',foreignRoleParty:'',appointedByForeign:false,reportsToForeign:false}); }),g(c=>{ addPer(c,{roles:R('officer'),foreignRole:'Consultant',foreignRoleParty:'Gamma Fund',appointedByForeign:true,reportsToForeign:true}); })];
  return JSON.stringify(r)==='[false,false,false,false,false]'||r; });
t('SC-3 record test (OD-17): a person with the observer role among others still counts (an observer who is also a director), and the test reads the scenario state: a tied observer the scenario removes no longer contradicts',()=>{
  const a=scCheck(c=>{ addPer(c,{roles:R('observer','director'),foreignRoleParty:'Gamma Fund'}); },SC_NO).questions[2].contradicted;
  const rem=scx(c=>{ addPer(c,{id:'pobs4',roles:R('observer'),foreignRole:'Adviser to a foreign fund'}); },'AO({op:"remove",list:"people",rowId:"pobs4"});ANS('+JSON.stringify(SC_NO)+',true);return substanceCheck(R,S).questions[2].contradicted;');
  return (a===true&&rem===false)||{a,rem}; });
t('SC-4 record test is the nominee flag only: a foreign right to elect directors or a binding-authority right reflects a Yes but does not contradict a No', ()=>{
  const a=scCheck(c=>{ addR(c,{kind:'Elect or appoint directors'}); addR(c,{kind:'Binding authority to act for the entity'}); },SC_NO).questions[3].contradicted; return a===false||a; });
t('SC-6 record test is the reporting line only: a foreign role of a manager (Q8) does not contradict a No', ()=>{ const a=scCheck(c=>{ c.baseline.people[0].foreignRole='Officer of the foreign parent'; },SC_NO).questions[5].contradicted; return a===false||a; });
t('SC-8 record test boundaries: a "0" in the percentage on exercise or the conversion percentage is a filled figure and contradicts a No; blank or spaces does not; a non-convertible debt does not', ()=>{
  const g=m=>scCheck(m,SC_NO).questions[7].contradicted; const r=[g(c=>{ c.baseline.owners[0].pctOnExercise='0'; }),g(c=>{ addD(c,{conversionPct:'0'}); }),g(c=>{ c.baseline.owners[0].pctOnExercise='  '; }),g(c=>{ addD(c,{convertible:false,conversionPct:''}); })]; return JSON.stringify(r)==='[true,true,false,false]'||r; });
t('SC-1 record test: Contract and Written forms do not contradict; Oral and Implied forms and the three named kinds do', ()=>{
  const g=o=>scCheck(c=>{ addAr(c,o); },SC_NO).questions[0].contradicted; const r=[g({kind:'Contract',form:'Written'}),g({kind:'Contract',form:'Oral'}),g({kind:'Contract',form:'Implied'}),g({kind:'Side letter',form:'Written'}),g({kind:'Understanding',form:'Written'}),g({kind:'Arrangement',form:'Written'})]; return JSON.stringify(r)==='[false,true,true,true,true,true]'||r; });
t('SC-2 record test: a U.S. holder\'s veto and a foreign observer right do not contradict; a waived foreign veto does', ()=>{
  const g=m=>scCheck(m,SC_NO).questions[1].contradicted; const r=[g(c=>{ addR(c,Object.assign({country:'United States'},VETO)); }),g(c=>{ addR(c,OBS); }),g(c=>{ addR(c,Object.assign({waived:true},VETO)); })]; return JSON.stringify(r)==='[false,false,true]'||r; });
t('the record test reads the scenario state: a veto right the scenario adds contradicts a No, and one the scenario removes no longer does', ()=>{
  const add=scCheck(NOMUT,SC_NO,{pre:addOp('rights',Object.assign({holder:'Fictional Holder',country:'Ruritania'},VETO))}).questions[1].contradicted;
  const rem=scx(c=>{ addR(c,Object.assign({id:'vr2'},VETO)); },'AO({op:"remove",list:"rights",rowId:"vr2"});ANS('+JSON.stringify(SC_NO)+',true);return substanceCheck(R,S).questions[1].contradicted;'); return (add===true&&rem===false)||{add,rem}; });

H('T6. Substance check: editing withdraws the confirmation; the change APIs');
const wd=(body)=>scx(NOMUT,'ANS('+JSON.stringify(Object.assign({},SC_NO,{'SC-2':'yes'}))+',true);var was=substanceCheck(R,S).complete;'+body);
t('editing an answer after confirming withdraws the confirmation (revision, key and time cleared; not complete)',()=>{
  const r=wd('var ok=setScAnswer(R,S.id,"SC-1","unsure");var c=substanceCheck(R,S);return {was:was,ok:ok,rev:S.sc.confirmedRevision,key:S.sc.confirmedKey,at:S.sc.confirmedAt,confirmed:c.confirmed,complete:c.complete,causes:c.causes.map(function(x){return x.code;})};');
  return (r.was===true&&r.ok===true&&r.rev===null&&r.key===''&&r.at===''&&r.confirmed===false&&r.complete===false&&r.causes.includes('note'))||r; });
t('editing a note after confirming withdraws the confirmation',()=>{
  const r=wd('var ok=setScNote(R,S.id,"SC-2","A different fictional note");var c=substanceCheck(R,S);return {was:was,ok:ok,rev:S.sc.confirmedRevision,confirmed:c.confirmed,complete:c.complete,answered:c.answered,causes:c.causes.map(function(x){return x.code;})};');
  return (r.was===true&&r.ok===true&&r.rev===null&&r.confirmed===false&&r.complete===false&&r.answered===true&&r.causes.includes('unconfirmed'))||r; });
t('clearing an answer withdraws the confirmation and leaves the question blank',()=>{
  const r=wd('var ok=setScAnswer(R,S.id,"SC-7","");var c=substanceCheck(R,S);return {was:was,ok:ok,confirmed:c.confirmed,missing:c.missing};'); return (r.was&&r.ok&&r.confirmed===false&&JSON.stringify(r.missing)==='["SC-7"]')||r; });
t('re-entering the same answer or the same note changes nothing and keeps the confirmation',()=>{
  const r=wd('var a=setScAnswer(R,S.id,"SC-2","yes");var b=setScNote(R,S.id,"SC-2","A fictional note");var c=setScAnswer(R,S.id,"SC-1","no");return {was:was,a:a,b:b,c:c,complete:substanceCheck(R,S).complete};'); return (r.was&&r.a===true&&r.b===true&&r.c===true&&r.complete===true)||r; });
t('a value other than Yes, No, Unsure and an unknown question are refused and change nothing',()=>{
  const r=wd('var a=setScAnswer(R,S.id,"SC-1","maybe");var b=setScAnswer(R,S.id,"SC-9","no");var c=setScNote(R,S.id,"SC-9","x");var d=setScAnswer(R,S.id,"__proto__","no");var e=setScAnswer(R,"nope","SC-1","no");return {was:was,a:a,b:b,c:c,d:d,e:e,complete:substanceCheck(R,S).complete,keys:Object.keys(S.sc.answers).sort().join(","),pol:({}).no};');
  return (r.was&&r.a===false&&r.b===false&&r.c===false&&r.d===false&&r.e===false&&r.complete===true&&!/__proto__|SC-9/.test(r.keys)&&r.pol===undefined)||r; });
t('confirming is refused until every question is answered with a note; the answers and the confirmation write audit entries',()=>{
  const r=scx(NOMUT,'var a=confirmSubstanceCheck(R,S.id);ANS('+JSON.stringify(SC_NO)+',false);var b=confirmSubstanceCheck(R,S.id);return {a:a,b:b,audit:S.audit.map(function(x){return x.action;}),rev:S.sc.confirmedRevision,srev:S.revision,at:!!S.sc.confirmedAt};');
  return (r.a===false&&r.b===true&&r.audit.includes('Substance check answered')&&r.audit.includes('Substance check confirmed')&&r.rev===r.srev&&r.at)||r; });
t('a scenario that is set aside accepts no answer, note or confirmation',()=>{
  const r=scx(NOMUT,'ANS('+JSON.stringify(SC_NO)+',false);setAsideScenario(R,S.id,true);var a=setScAnswer(R,S.id,"SC-1","yes");var b=setScNote(R,S.id,"SC-1","x");var c=confirmSubstanceCheck(R,S.id);return {a:a,b:b,c:c,ans:S.sc.answers["SC-1"],conf:S.sc.confirmedRevision};'); return (r.a===false&&r.b===false&&r.c===false&&r.ans==='no'&&r.conf===null)||r; });
t('substanceCheck and evaluateScenario read and never write the scenario or the record',()=>{
  const r=scx(NOMUT,'ANS('+JSON.stringify(Object.assign({},SC_NO,{'SC-2':'yes'}))+',true);var a=JSON.stringify(R);substanceCheck(R,S);evaluateScenario(R,S);scEffective(R,S);return a===JSON.stringify(R);'); return r===true||'changed'; });
t('substanceCheck tolerates a missing record, a missing scenario and a scenario with no or malformed check (never throws; not complete)',()=>{
  const r=scx(NOMUT,'var a=substanceCheck(null,S),b=substanceCheck(R,null),c=substanceCheck(R,{ops:[],revision:1}),d=substanceCheck(R,{ops:[],revision:1,sc:{answers:{"SC-1":"yes"},notes:"x",confirmedRevision:1,confirmedKey:"k"}});return [a,b,c,d].map(function(x){return [x.complete,x.blocksNegated,x.blocksAdoption];});');
  return JSON.stringify(r)==='[[false,true,true],[false,true,true],[false,true,true],[false,true,true]]'||r; });
t('hostile note text is stored as text; a hostile answer value is refused',()=>{
  const r=scx(NOMUT,'var a=setScAnswer(R,S.id,"SC-1","yes");var n=setScNote(R,S.id,"SC-1",'+JSON.stringify(HOSTILE)+');var b=setScAnswer(R,S.id,"SC-2",'+JSON.stringify(HOSTILE)+');return {a:a,n:n,b:b,note:S.sc.notes["SC-1"]};'); return (r.a&&r.n&&r.b===false&&r.note===HOSTILE)||r; });

/* ═══════════════ T5 (S7). The substance check through real events ═══════════════ */
H('T5. Substance check on the scenario page, through real events');
const SC_UI_TEXT=[];   // every piece of substance-check UI text seen below, for the T10 phrase lint
const scUiText=(S,label)=>{ SC_UI_TEXT.push([label,S.byId('scnSC').textContent,S.byId('scnFindBox').textContent,S.byId('toast').textContent]); };
const scPick=(S,q,v)=>S.byId('sc-'+q+'-'+v).click();
const scSt=S=>S.J('CUR.scenarios[0].sc');
const openFirstScn=async S=>{ S.byId('navScenarios').click(); S.D.querySelector('#scnList [data-act="sopen"]').click(); await waitFor(()=>S.D.getElementById('scnSC'),'the substance check'); };
const IDSC=newIdb(); let SCU;
await ta('the scenario page carries the substance check: eight questions with their wording, "A Yes means" and basis, three choices, a note box and a Confirm button; the stale banner is hidden',async()=>{
  SCU=await openScnPage(IDSC,SC_REC); SCU.byId('navScenarios').click(); await newScn(SCU,'Substance UI');
  const q=PR.J('SC_QUESTIONS'); const bad=[];
  q.forEach(x=>{ const row=SCU.byId('sc-q-'+x.id); const txt=row.textContent;
    if(!txt.includes(x.text)||!txt.includes('A Yes means: '+x.yes)||!txt.includes('Basis: '+x.basis)) bad.push(x.id+' text');
    ['yes','no','unsure'].forEach(v=>{ const r=SCU.D.getElementById('sc-'+x.id+'-'+v); if(!r||r.type!=='radio'||r.name!=='scq-'+x.id||r.checked||r.disabled) bad.push(x.id+' '+v); });
    const n=SCU.D.getElementById('sc-note-'+x.id); if(!n||n.tagName!=='TEXTAREA'||n.value!==''||n.disabled) bad.push(x.id+' note'); if(!SCU.D.getElementById('sc-ref-'+x.id)) bad.push(x.id+' ref'); });
  const labels=[...SCU.D.querySelectorAll('#sc-q-SC-1 label.cbf')].map(l=>l.textContent.trim());
  scUiText(SCU,'initial');
  return (!bad.length&&JSON.stringify(labels)==='["Yes","No","Unsure"]'&&SCU.byId('scStale').classList.contains('hidden')&&!SCU.byId('scConfirm').disabled&&/not answered/.test(SCU.byId('scStatus').textContent)&&SCU.D.querySelectorAll('#scnSC [data-scqrow]').length===8)||{bad,labels,status:SCU.byId('scStatus').textContent}; });
await ta('Confirm with nothing answered is refused: a message shows, nothing is confirmed, no op is made',async()=>{
  const n=SCU.E('CUR.scenarios[0].ops.length'); SCU.byId('scConfirm').click(); await sleep(30); scUiText(SCU,'refused');
  return (scSt(SCU).confirmedRevision===null&&/Answer every question/.test(SCU.byId('toast').textContent)&&SCU.E('CUR.scenarios[0].ops.length')===n&&SCU.byId('scStale').classList.contains('hidden'))||{sc:scSt(SCU),toast:SCU.byId('toast').textContent}; });
await ta('three-way answer: clicking Yes, Unsure and No each records that answer and checks only that choice; a Yes with no note says a note is missing',async()=>{
  const seen=[]; for(const v of ['yes','unsure','no']){ scPick(SCU,'SC-1',v); const checked=['yes','no','unsure'].filter(x=>SCU.byId('sc-SC-1-'+x).checked); seen.push([v,scSt(SCU).answers['SC-1'],checked.join(',')]); if(v==='yes') seen.push(['status',/note is missing for SC-1/.test(SCU.byId('scStatus').textContent)]); }
  scUiText(SCU,'answering'); return JSON.stringify(seen)==='[["yes","yes","yes"],["status",true],["unsure","unsure","unsure"],["no","no","no"]]'||seen; });
await ta('all eight answered No: the status says the check is not confirmed; Confirm then confirms it for this version and nothing blocks Negated',async()=>{
  for(const q of SC_IDS_JS) scPick(SCU,q,'no'); const before=SCU.byId('scStatus').textContent;
  SCU.byId('scConfirm').click(); await sleep(30); const s=scSt(SCU); const c=SCU.J('substanceCheck(CUR,CUR.scenarios[0])'); scUiText(SCU,'confirmed');
  const scFinds=[...SCU.D.querySelectorAll('#scnFindBox [data-rule]')].map(x=>x.dataset.rule).filter(r=>/^SC-/.test(r));
  return (/not been confirmed/.test(before)&&s.confirmedRevision===SCU.E('CUR.scenarios[0].revision')&&c.complete===true&&c.blocksNegated===false&&/Confirmed for this version of the scenario \(8 of 8 answered\)/.test(SCU.byId('scStatus').textContent)&&SCU.byId('scStale').classList.contains('hidden')&&!scFinds.length)||{before,s,c:c.causes,scFinds,status:SCU.byId('scStatus').textContent}; });
await ta('the Confirm click makes no op and does not change the revision; the audit records the answers and the confirmation',async()=>{
  SCU.w.eval('window.__CALLS=[];["scenarioAddOp","scenarioUpdateOp","scenarioRemoveOp"].forEach(function(n){var f=window[n];window[n]=function(){window.__CALLS.push(n);return f.apply(this,arguments);};});');
  const n=SCU.E('CUR.scenarios[0].ops.length'), rev=SCU.E('CUR.scenarios[0].revision'); SCU.byId('scConfirm').click(); await sleep(30);
  const audit=SCU.J('CUR.scenarios[0].audit.map(function(a){return a.action;})');
  return (SCU.E('CUR.scenarios[0].ops.length')===n&&SCU.E('window.__CALLS.length')===0&&SCU.E('CUR.scenarios[0].revision')===rev&&audit.includes('Substance check answered')&&audit.includes('Substance check confirmed'))||{audit}; });
await ta('editing a note after confirming withdraws the confirmation on screen; editing an answer does the same; the same answer again does not',async()=>{
  SCU.typeIn('sc-note-SC-5','A fictional note'); const a=scSt(SCU).confirmedRevision===null&&!/Confirmed for this version/.test(SCU.byId('scStatus').textContent);
  SCU.byId('scConfirm').click(); await sleep(30); const re=scSt(SCU).confirmedRevision!==null;
  scPick(SCU,'SC-4','no'); const same=scSt(SCU).confirmedRevision!==null;
  scPick(SCU,'SC-4','unsure'); const b=scSt(SCU).confirmedRevision===null&&/note is missing for SC-4/.test(SCU.byId('scStatus').textContent);
  scPick(SCU,'SC-4','no'); SCU.byId('scConfirm').click(); await sleep(30);
  return (a&&re&&same&&b&&scSt(SCU).confirmedRevision!==null)||{a,re,same,b}; });
await ta('a Yes that the structure does not reflect shows "Not reflected" and the SC-02 finding; once the scenario adds the right it shows "Reflected" and no finding',async()=>{
  scPick(SCU,'SC-2','yes'); SCU.typeIn('sc-note-SC-2','A fictional note'); SCU.byId('scConfirm').click(); await sleep(30);
  const chip=SCU.byId('sc-ref-SC-2').querySelector('[data-reflected]'); const notRefl=!!chip&&chip.dataset.reflected==='no'&&/Not reflected/.test(chip.textContent);
  const finds=[...SCU.D.querySelectorAll('#scnFindBox [data-rule]')].map(x=>x.dataset.rule); const bl=SCU.J('substanceCheck(CUR,CUR.scenarios[0])'); scUiText(SCU,'unreflected');
  SCU.D.querySelector('#slist-rights [data-act="sadd"]').click(); await waitFor(()=>SCU.E('CUR.scenarios[0].ops.length')===1,'the right');
  const rid=SCU.E('CUR.scenarios[0].ops[0].rowId'); SCU.typeIn('s-'+rid+'-holder','Fictional UI Holder'); SCU.typeIn('s-'+rid+'-country','Ruritania'); SCU.typeIn('s-'+rid+'-kind','Veto or consent over decisions');
  const stale=!SCU.byId('scStale').classList.contains('hidden'); SCU.byId('scConfirm').click(); await sleep(30);
  const chip2=SCU.byId('sc-ref-SC-2').querySelector('[data-reflected]'); const refl=!!chip2&&chip2.dataset.reflected==='yes'&&/Reflected in the recorded structure/.test(chip2.textContent);
  const finds2=[...SCU.D.querySelectorAll('#scnFindBox [data-rule]')].map(x=>x.dataset.rule);
  return (notRefl&&finds.includes('SC-02')&&bl.blocksAdoption&&stale&&refl&&!finds2.includes('SC-02'))||{notRefl,finds,stale,refl,finds2}; });
await ta('the stale banner appears after an edit to the scenario\'s changes, the status names the cause, SC-00 reports it, and re-confirming clears it',async()=>{
  const was=SCU.byId('scStale').classList.contains('hidden');
  SCU.D.querySelector('#slist-debts [data-act="sadd"]').click(); await waitFor(()=>SCU.E('CUR.scenarios[0].ops.length')===2,'the debt op');
  const shown=!SCU.byId('scStale').classList.contains('hidden')&&/out of date/.test(SCU.byId('scStale').textContent)&&/earlier version/.test(SCU.byId('scStatus').textContent);
  const f=[...SCU.D.querySelectorAll('#scnFindBox [data-rule="SC-00"]')].map(x=>x.textContent); scUiText(SCU,'stale');
  const c=SCU.J('substanceCheck(CUR,CUR.scenarios[0])'); SCU.byId('scConfirm').click(); await sleep(30);
  return (was&&shown&&f.length===1&&/earlier version/.test(f[0])&&c.stale&&!c.complete&&SCU.byId('scStale').classList.contains('hidden')&&SCU.E('substanceCheck(CUR,CUR.scenarios[0]).complete')===true)||{was,shown,f,stale:c.stale}; });
await ta('the stale banner also appears after a baseline completeness confirmation is cleared on the Baseline view and the scenario is reopened',async()=>{
  SCU.byId('scnBack').click(); SCU.byId('navBaseline').click(); SCU.byId('step-L1').click(); setCheck(SCU,'complete-L1',false);
  await openFirstScn(SCU); const shown=!SCU.byId('scStale').classList.contains('hidden'); const c=SCU.J('substanceCheck(CUR,CUR.scenarios[0])');
  SCU.byId('scnBack').click(); SCU.byId('navBaseline').click(); SCU.byId('step-L1').click(); setCheck(SCU,'complete-L1',false); setCheck(SCU,'complete-L1',true); await openFirstScn(SCU);
  SCU.byId('scConfirm').click(); await sleep(30);
  return (shown&&c.stale&&!c.complete&&SCU.byId('scStale').classList.contains('hidden')&&SCU.E('substanceCheck(CUR,CUR.scenarios[0]).complete')===true)||{shown,stale:c.stale}; });
await ta('a hostile note is escaped on the page, kept verbatim, and never run; the findings show no note text',async()=>{
  scPick(SCU,'SC-3','yes'); SCU.typeIn('sc-note-SC-3',HOSTILE); SCU.byId('scConfirm').click(); await sleep(30); scUiText(SCU,'hostile');
  const inBox=SCU.D.querySelectorAll('#scnSC img,#scnSC script,#scnFindBox img,#scnFindBox script').length; const val=SCU.byId('sc-note-SC-3').value===HOSTILE; const stored=scSt(SCU).notes['SC-3']===HOSTILE;
  const inFind=SCU.byId('scnFindBox').textContent.includes('onerror');
  return (inBox===0&&val&&stored&&!inFind&&SCU.w.__pwn===undefined&&SCU.E('substanceCheck(CUR,CUR.scenarios[0]).complete')===true)||{inBox,val,stored,inFind}; });
await ta('answers, notes and the confirmation persist across a reload: the choices and notes come back, the check is still current, no banner',async()=>{
  const want=scSt(SCU); const key=SCU.E('substanceCheck(CUR,CUR.scenarios[0]).key'); await SCU.E('flushSave()'); SCU.close();
  const R=await openScnPage(IDSC,null); await openFirstScn(R);
  const got=R.J('CUR.scenarios[0].sc'); const radios=SC_IDS_JS.map(q=>['yes','no','unsure'].filter(v=>R.byId('sc-'+q+'-'+v).checked).join(',')).join('|');
  const wantRadios=SC_IDS_JS.map(q=>want.answers[q]).join('|'); const notes=SC_IDS_JS.every(q=>R.byId('sc-note-'+q).value===(want.notes[q]||''));
  const c=R.J('substanceCheck(CUR,CUR.scenarios[0])'); const hidden=R.byId('scStale').classList.contains('hidden');
  const inBox=R.D.querySelectorAll('#scnSC img,#scnSC script').length; SCU=R; scUiText(R,'reloaded');
  return (JSON.stringify(got.answers)===JSON.stringify(want.answers)&&radios===wantRadios&&notes&&c.complete&&c.key===key&&hidden&&/Confirmed for this version/.test(R.byId('scStatus').textContent)&&inBox===0&&R.w.__pwn===undefined&&R.byId('sc-note-SC-3').value===HOSTILE)||{radios,wantRadios,notes,complete:c.complete,hidden,keyEq:c.key===key}; });
await ta('a scenario that is set aside shows the check read-only: every choice, note and the Confirm button are disabled and nothing can be changed',async()=>{
  SCU.byId('scnBack').click(); SCU.D.querySelector('#scnList [data-act="saside"]').click(); await waitFor(()=>SCU.E('CUR.scenarios[0].status')==='set aside','set aside');
  SCU.D.querySelector('#scnList [data-act="sopen"]').click(); await waitFor(()=>SCU.D.getElementById('scnSC'),'editor');
  const els=[...SCU.D.querySelectorAll('#scnSC input,#scnSC textarea,#scnSC button')]; const allOff=els.length>=8*4+1&&els.every(e=>e.disabled);
  const before=JSON.stringify(scSt(SCU)); SCU.byId('sc-SC-8-yes').click(); SCU.typeIn('sc-note-SC-8','ignored'); const same=JSON.stringify(scSt(SCU))===before;
  SCU.byId('scnBack').click(); SCU.D.querySelector('#scnList [data-act="saside"]').click(); await waitFor(()=>SCU.E('CUR.scenarios[0].status')==='draft','restore');
  return (allOff&&same)||{n:els.length,allOff,same}; });
await ta('a second scenario starts with nothing answered: the first scenario\'s check does not carry over',async()=>{
  await newScn(SCU,'Second'); const s=SCU.J('CUR.scenarios[1].sc'); const c=SCU.J('substanceCheck(CUR,CUR.scenarios[1])');
  const radios=SCU.D.querySelectorAll('#scnSC input:checked').length; scUiText(SCU,'second');
  return (Object.keys(s.answers).length===0&&c.answered===false&&radios===0)||{s,radios}; });

H('T10 (S7). The substance check suggests nothing');
const SUGGEST=[/to make/i,/would become No/i,/consider removing/i,/you could/i,/instead,/i,/\btry /i];
const lint=text=>SUGGEST.filter(r=>r.test(text)).map(String);
await ta('T10 the substance-check UI text (every state seen above), the questions, the SC rule titles and reasons, and the check\'s messages contain none of the suggestion phrases',async()=>{
  const q=PR.J('SC_QUESTIONS'); const rules=PR.J('RULES.filter(function(r){return /^SC-/.test(r.id);}).map(function(r){return [r.id,r.title,r.why,r.ref];})');
  const msgs=[].concat(scRun(NOMUT,{},{conf:false}),scRun(BARE(),Object.assign({},SC_NO,{'SC-1':'yes','SC-2':'yes','SC-3':'yes','SC-4':'yes','SC-5':'yes','SC-6':'yes','SC-7':'yes','SC-8':'unsure'})),scRun(NOMUT,SC_NO,{post:addOp('debts',{creditor:'X',country:'Freedonia'})})).map(x=>x.msg);
  const checks=[scCheck(NOMUT,{},{conf:false}),scCheck(NOMUT,Object.assign({},SC_NO,{'SC-1':'yes','SC-2':'unsure'})),scCheck(BAREMUT['SC-2'],scAns('SC-2')),scCheck(NOMUT,SC_NO,{post:addOp('debts',{creditor:'X',country:'Freedonia'})})];
  const sys=[]; checks.forEach(c=>{ c.causes.forEach(x=>sys.push(x.msg)); c.blockReasons.forEach(x=>sys.push(x.msg)); c.adoptionReasons.forEach(x=>sys.push(x.msg)); });
  const all=[].concat(SC_UI_TEXT.map(x=>x.join(' / ')),q.map(x=>[x.text,x.yes,x.basis].join(' ')),rules.map(x=>x.join(' ')),msgs,sys);
  const hits=all.map(s=>[s.slice(0,60),lint(s)]).filter(x=>x[1].length);
  return (SC_UI_TEXT.length>=8&&msgs.length>=10&&sys.length>=6&&!hits.length)||{n:SC_UI_TEXT.length,msgs:msgs.length,sys:sys.length,hits}; });
t('T10 the phrase lint can fail: it flags each of the six phrases',()=>{ const s='to make it; would become No; consider removing; you could; instead, ; try this'; const hit=lint(s); return hit.length===6||hit; });
t('T10 static: the substance check\'s own strings in the source (heading, hints, banner, toasts) contain none of the suggestion phrases',()=>{
  const a=appJs.indexOf('function scSectionHtml'), b=appJs.indexOf('function scnEditorHtml'); const c=appJs.indexOf("if(act==='scconfirm')"); const src=appJs.slice(a,b)+appJs.slice(c,c+400);
  return (src.length>1000&&!lint(src).length)||lint(src); });

/* ═══════════════ S8: outcome (T6), tier (T7), 117.11(b) factors and the cost slot ═══════════════ */
H('T6. Outcome: every step of DESIGN.md section 5, in order');
const NEG_LINE_DESIGN=(()=>{ const m=DESIGN_MD.match(/Negated always carries: "([^"]+)"/); return m&&m[1]; })();
t('DESIGN.md section 5 holds the Negated definition sentence (parsed for the checks below)',()=>(typeof NEG_LINE_DESIGN==='string'&&/^Negated is this tool's term/.test(NEG_LINE_DESIGN)&&/\[S05 Glossary Part II\]\.$/.test(NEG_LINE_DESIGN))||NEG_LINE_DESIGN);
t('NEGATED_LINE in the build equals the section 5 sentence verbatim',()=>PR.E('NEGATED_LINE')===NEG_LINE_DESIGN||PR.E('NEGATED_LINE'));
const OWNA=BARE(c=>{ addO(c,{id:'oA',name:'Fictional Owner A',pctEquity:'6',pctVoting:'6'}); });          // Q1 Yes only: tier T2
const RM_OWNA='AO({op:"remove",list:"owners",rowId:"oA"});';
const o8=(mut,pre,answers,o)=>scx(mut,(pre||'')+'ANS('+JSON.stringify(answers||SC_NO)+','+(o&&o.conf===false?'false':'true')+','+JSON.stringify((o&&o.nn)||[])+');'+((o&&o.post)||'')
  +'var res=scenarioResult(R,S);return {o:res.outcome,tier:{b:res.tier.baseline,s:res.tier.scenario,c:res.tier.change},factors:res.factors,cost:res.cost,statements:res.statements,disclaimer:res.disclaimer,edition:res.edition,chk:{complete:res.check.complete,blocks:res.check.blocksNegated}};');
const OKCHK={complete:true,blocksNegated:false,causes:[]};
/* classifyOutcome on hand-made evaluations: ties the steps to their order without the engine in the way */
const CLSX=(be,se,chk)=>PR.J('(function(){var mk=function(sp){var it={};ITEM_KEYS.forEach(function(k){var a=(sp.und||[]).indexOf(k)>=0?"undetermined":((sp.yes||[]).indexOf(k)>=0?"yes":"no");it[k]={answer:a,causes:a==="undetermined"?[{msg:"a fictional cause"}]:[]};});'
  +'var tr=sp.tier||[0,0];return {items:it,tier:{indicated:true,lowN:tr[0],highN:tr[1]},findings:(sp.errs||[]).map(function(){return {sev:"error"};})};};return classifyOutcome(mk('+JSON.stringify(be)+'),mk('+JSON.stringify(se)+'),'+JSON.stringify(chk)+');})()');

/* step 1 */
t('SC-10 a contradicted No blocks the Negated outcome: with a nominee owner recorded and SC-4 answered No the same removal that gives Negated is Reduced', ()=>{
  const mk=m=>o8(c=>{ OWNA(c); if(m) m(c); },RM_OWNA,SC_NO).o; const a=mk(null), b=mk(c=>{ addO(c,{id:'oN',name:'Fictional Nominee Owner',pctEquity:'1',pctVoting:'1',nominee:true,beneficialOwner:'Fictional Beneficial Owner'}); });
  return (a.cls==='negated'&&b.cls==='reduced')||{a:a.cls,b:b.cls}; });
t('SC-10 blocks Negated for SC-8: a No beside a recorded option leaves the outcome short of Negated; the same record with SC-8 answered Yes is not contradicted', ()=>{
  const mk=(m,ans)=>o8(c=>{ OWNA(c); if(m) m(c); },RM_OWNA,ans).o; const opt=c=>{ addO(c,{id:'oO',name:'Fictional Option Holder',pctEquity:'1',pctVoting:'1',contingent:'Option to subscribe',pctOnExercise:'2'}); };
  const a=mk(opt,SC_NO), b=mk(opt,scAns('SC-8'));
  return (a.cls!=='negated'&&b.cls!=='negated')||{a:a.cls,b:b.cls}; });
t('step 1 Incomplete: a baseline item Undetermined gives "Cannot classify yet" and a cause naming the baseline, with every other input clean',()=>{
  const r=o8(BARE(c=>{ c.baseline.complete.L7=false; }),'',SC_NO);
  return (r.o.cls==='incomplete'&&r.o.label==='Cannot classify yet'&&r.o.causes.length>=2&&r.o.causes.some(x=>x.code==='item'&&/^Baseline Q5 is undetermined/.test(x.msg))&&r.o.causes.some(x=>/^Scenario Q5 is undetermined/.test(x.msg))&&r.chk.complete===true)||r.o; });
t('step 1 Incomplete: an item Undetermined only in the scenario (a new affiliate with no percentage) names the scenario, not the baseline',()=>{
  const r=o8(BARE(),addOp('affiliates',{name:'Fictional Affiliate',country:'Freedonia'}),SC_NO);
  return (r.o.cls==='incomplete'&&r.o.causes.length===1&&/^Scenario Q2 is undetermined/.test(r.o.causes[0].msg)&&!r.o.causes.some(x=>/^Baseline/.test(x.msg)))||r.o; });
t('step 1 Incomplete: a substance check never answered or confirmed (every item determined) gives the cause "substance-check", no class',()=>{
  const r=o8(BARE(),'',{},{conf:false}); return (r.o.cls==='incomplete'&&r.o.label==='Cannot classify yet'&&r.o.causes.length>=1&&r.o.causes.every(x=>x.code==='substance-check')&&r.chk.complete===false&&r.o.baselineYes.length===0)||r.o; });
t('step 1 Incomplete: a stale check (changes after the confirmation) is Incomplete, even though the new change adds an item (it is not classified Adds)',()=>{
  const r=o8(BARE(),'',SC_NO,{post:addOp('debts',{creditor:'Fictional Lender',country:'Freedonia'})}); return (r.o.cls==='incomplete'&&r.o.causes.some(x=>x.code==='substance-check'&&/earlier version|out of date|stale/i.test(x.msg)))||r.o; });
t('step 1 comes before step 2: an otherwise Negated scenario with an unconfirmed check is Incomplete',()=>{
  const r=o8(OWNA,RM_OWNA,SC_NO,{conf:false}); return (r.o.cls==='incomplete'&&r.o.scenarioYes.length===0)||r.o; });
t('step 1 comes before step 3: an Undetermined item beats an added Yes item',()=>{
  const r=o8(BARE(c=>{ c.baseline.complete.L7=false; }),addOp('debts',{creditor:'Fictional Lender',country:'Freedonia'}),SC_NO); return r.o.cls==='incomplete'||r.o.cls; });
t('step 1 on hand-made evaluations: a baseline Undetermined, a scenario Undetermined, a missing check, and an incomplete check each give Incomplete and no class otherwise',()=>{
  const a=CLSX({und:['3']},{},OKCHK), b=CLSX({},{und:['7a']},OKCHK), c=CLSX({},{},null), d=CLSX({},{},{complete:false,blocksNegated:true,causes:[{msg:'a fictional check cause'}]});
  return (a.cls==='incomplete'&&b.cls==='incomplete'&&c.cls==='incomplete'&&d.cls==='incomplete'&&/^Baseline Q3 is undetermined: a fictional cause/.test(a.causes[0].msg)&&/^Scenario Q7a/.test(b.causes[0].msg)&&c.causes[0].msg==='The substance check is not complete and current.'&&d.causes[0].msg==='a fictional check cause'&&[a,b,c,d].every(x=>x.label==='Cannot classify yet'))||{a,b,c,d}; });
/* step 2 */
t('step 2 Negated: the scenario removes the only foreign owner and every substance-check answer is No (confirmed): Negated, with the section 5 sentence verbatim',()=>{
  const r=o8(OWNA,RM_OWNA,SC_NO); return (r.o.cls==='negated'&&r.o.label==='Negated'&&r.o.negatedLine===NEG_LINE_DESIGN&&JSON.stringify(r.o.baselineYes)==='["1"]'&&r.o.scenarioYes.length===0&&JSON.stringify(r.o.cleared)==='["1"]'&&r.o.tierChange==='lower'&&r.o.provisional===false&&r.o.provisionalText==='')||r.o; });
t('step 2 Negated: an empty scenario on a baseline whose items are all No, every answer No, is Negated (nothing to remove)',()=>{
  const r=o8(BARE(),'',SC_NO); return (r.o.cls==='negated'&&r.o.tierChange==='same'&&r.o.negatedLine===NEG_LINE_DESIGN)||r.o; });
t('step 2: every Negated result carries the section 5 sentence verbatim, in every Negated case above and below',()=>{
  const rs=[o8(OWNA,RM_OWNA,SC_NO),o8(BARE(),'',SC_NO),o8(BARE(c=>{ addO(c,{id:'oA',pctEquity:'6',pctVoting:'6'}); addD(c,{id:'dA'}); }),RM_OWNA+'AO({op:"remove",list:"debts",rowId:"dA"});',SC_NO)];
  return (rs.every(r=>r.o.cls==='negated'&&r.o.negatedLine===NEG_LINE_DESIGN))||rs.map(r=>r.o.cls); });
SC_IDS_JS.forEach(q=>{
  t('step 2: '+q+' answered Yes (noted, confirmed) blocks Negated when the scenario clears every item (the class is Reduced, not Negated)',()=>{
    const r=o8(OWNA,RM_OWNA,scAns(q)); return (r.o.cls==='reduced'&&r.o.scenarioYes.length===0&&r.chk.blocks===true&&r.o.label==='Reduced')||r.o; });
  t('step 2: '+q+' answered Unsure (noted, confirmed) blocks Negated when the scenario clears every item (Reduced, not Negated)',()=>{
    const r=o8(OWNA,RM_OWNA,scAns(q,'unsure')); return (r.o.cls==='reduced'&&r.chk.blocks===true)||r.o; });
  t('step 2: '+q+' answered Yes on a baseline whose items are all No and an empty scenario gives "Not reduced by these changes", not Negated',()=>{
    const r=o8(BARE(),'',scAns(q)); return (r.o.cls==='notreduced'&&r.o.label==='Not reduced by these changes')||r.o; });
  t('step 2: '+q+' answered Unsure on a baseline whose items are all No and an empty scenario gives "Not reduced by these changes", not Negated',()=>{
    const r=o8(BARE(),'',scAns(q,'unsure')); return (r.o.cls==='notreduced')||r.o; }); });
t('step 2 on hand-made evaluations: S empty and a complete check with blocksNegated true (a Yes or an Unsure) is not Negated; the same with blocksNegated false is',()=>{
  const blocked=CLSX({yes:['1']},{},{complete:true,blocksNegated:true,yes:[],unsure:['SC-3'],causes:[]}), open=CLSX({yes:['1']},{},OKCHK); return (blocked.cls==='reduced'&&open.cls==='negated')||{blocked:blocked.cls,open:open.cls}; });
t('step 2 comes before step 4: a scenario that clears every item is Negated, not Reduced; comes before step 3: no tier comparison can make an empty scenario Adds',()=>{
  const a=CLSX({yes:['1']},{},OKCHK), b=CLSX({},{},OKCHK); return (a.cls==='negated'&&b.cls==='negated')||{a:a.cls,b:b.cls}; });
/* step 3 */
t('step 3 Adds: a scenario that adds a foreign debt to an all-No baseline: Adds FOCI indicators, the added items listed, tier higher',()=>{
  const r=o8(BARE(),addOp('debts',{creditor:'Fictional Lender',country:'Freedonia'}),SC_NO); return (r.o.cls==='adds'&&r.o.label==='Adds FOCI indicators'&&r.o.added.includes('6')&&r.o.tierChange==='higher'&&r.o.baselineYes.length===0)||r.o; });
t('step 3 Adds: an added item gives Adds even when the scenario also removes an item (both are listed)',()=>{
  const r=o8(OWNA,RM_OWNA+addOp('debts',{creditor:'Fictional Lender',country:'Freedonia'}),SC_NO); return (r.o.cls==='adds'&&r.o.added.includes('6')&&JSON.stringify(r.o.cleared)==='["1"]'&&r.o.scenarioYes.includes('6')&&!r.o.scenarioYes.includes('1'))||r.o; });
t('step 3 Adds: a tier-only rise (the same items Yes, a higher tier) gives Adds with nothing added',()=>{
  const r=o8(BARE(c=>{ addO(c,{id:'oB',name:'Fictional Owner B',pctEquity:'6',pctVoting:'6'}); addR(c,{id:'rV',kind:'Veto or consent over decisions',basis:'Governance documents'}); }),'AO({op:"update",list:"owners",rowId:"oB",fields:{pctVoting:"51"}});',SC_NO);
  return (r.o.cls==='adds'&&r.o.added.length===0&&r.o.cleared.length===0&&JSON.stringify(r.o.baselineYes)===JSON.stringify(r.o.scenarioYes)&&r.o.tierChange==='higher'&&r.tier.b.lowN===2&&r.tier.b.highN===4&&r.tier.s.lowN===4&&r.tier.s.highN===4)||r; });
t('step 3 comes before step 4: a rise in tier with an item cleared is Adds; an item added with a lower tier is Adds',()=>{
  const a=CLSX({yes:['1','4']},{yes:['1'],tier:[4,4]},OKCHK), b=CLSX({yes:['1'],tier:[2,4]},{yes:['1','5'],tier:[1,1]},OKCHK); return (a.cls==='adds'&&a.tierChange==='higher'&&JSON.stringify(a.cleared)==='["4"]'&&b.cls==='adds'&&b.tierChange==='lower')||{a,b}; });
/* step 4 */
t('step 4 Reduced: one of two baseline items is cleared (the owner is removed, the foreign debt stays): Reduced, the cleared item listed',()=>{
  const r=o8(BARE(c=>{ addO(c,{id:'oA',pctEquity:'6',pctVoting:'6'}); addD(c); }),RM_OWNA,SC_NO); return (r.o.cls==='reduced'&&r.o.label==='Reduced'&&JSON.stringify(r.o.cleared)==='["1"]'&&r.o.added.length===0&&r.o.scenarioYes.length>0)||r.o; });
t('step 4 Reduced: a tier-only drop (the same items Yes, a lower tier) gives Reduced with nothing cleared',()=>{
  const r=o8(BARE(c=>{ addO(c,{id:'oB',name:'Fictional Owner B',pctEquity:'51',pctVoting:'51'}); addR(c,{id:'rV',kind:'Veto or consent over decisions',basis:'Governance documents'}); }),'AO({op:"update",list:"owners",rowId:"oB",fields:{pctVoting:"6"}});',SC_NO);
  return (r.o.cls==='reduced'&&r.o.cleared.length===0&&r.o.added.length===0&&JSON.stringify(r.o.baselineYes)===JSON.stringify(r.o.scenarioYes)&&r.o.tierChange==='lower'&&r.tier.b.lowN===4&&r.tier.s.lowN===2&&r.tier.s.highN===4)||r; });
t('step 4 on hand-made evaluations: the high tier decides first (T3 to T3 against T2 to T4 is lower), then the low tier',()=>{
  const a=CLSX({yes:['1'],tier:[2,4]},{yes:['1'],tier:[3,3]},OKCHK), b=CLSX({yes:['1'],tier:[2,3]},{yes:['1'],tier:[3,3]},OKCHK), c=CLSX({yes:['1'],tier:[3,3]},{yes:['1'],tier:[2,3]},OKCHK); return (a.cls==='reduced'&&b.cls==='adds'&&c.cls==='reduced')||{a:a.cls,b:b.cls,c:c.cls}; });
/* step 5 */
t('step 5 "Not reduced by these changes" (OD-1 b): the same Yes items and the same tier: the display label is "Not reduced by these changes", not "Not reducible by restructuring"',()=>{
  const r=o8(OWNA,'',SC_NO); return (r.o.cls==='notreduced'&&r.o.label==='Not reduced by these changes'&&r.o.label!=='Not reducible by restructuring'&&r.o.tierChange==='same'&&JSON.stringify(r.o.baselineYes)===JSON.stringify(r.o.scenarioYes)&&r.o.added.length===0&&r.o.cleared.length===0)||r.o; });
t('step 5: a change that moves no item and no tier (a renamed owner) is also "Not reduced by these changes"',()=>{
  const r=o8(OWNA,'AO({op:"update",list:"owners",rowId:"oA",fields:{name:"Renamed Fictional Owner"}});',SC_NO); return r.o.cls==='notreduced'||r.o; });
t('step 5: the label "Not reducible by restructuring" appears nowhere in the build',()=>!/Not reducible by restructuring/i.test(appJs)||'present');
t('the five classes have the section 5 / OD-1 (b) display labels and each a non-empty definition that does not claim a finding about the entity',()=>{
  const c=PR.J('OUTCOME_CLASSES'); const want={incomplete:'Cannot classify yet',negated:'Negated',adds:'Adds FOCI indicators',reduced:'Reduced',notreduced:'Not reduced by these changes'};
  return (JSON.stringify(Object.keys(c))===JSON.stringify(Object.keys(want))&&Object.keys(want).every(k=>c[k].label===want[k]&&c[k].definition.length>40&&!/free of FOCI|not under FOCI/i.test(c[k].definition)))||c; });
t('every class a scenario can take carries its own definition in the outcome (the line that follows the class line)',()=>{
  const outs=[o8(BARE(c=>{ c.baseline.complete.L7=false; }),'',SC_NO),o8(OWNA,RM_OWNA,SC_NO),o8(BARE(),addOp('debts',{creditor:'Fictional Lender',country:'Freedonia'}),SC_NO),o8(OWNA,RM_OWNA,scAns('SC-1')),o8(OWNA,'',SC_NO)].map(r=>r.o);
  const defs=PR.J('OUTCOME_CLASSES'); return (JSON.stringify(outs.map(o=>o.cls))==='["incomplete","negated","adds","reduced","notreduced"]'&&outs.every(o=>o.definition===defs[o.cls].definition&&o.label===defs[o.cls].label))||outs.map(o=>o.cls); });
/* provisional */
t('provisional: an open Error finding (an unusable change in the scenario) shows "Provisional: 1 error open" and a second shows "Provisional: 2 errors open"; no error shows nothing',()=>{
  const orphan=n=>Array.from({length:n},(_,i)=>'S.ops.push({id:"x'+i+'",op:"update",list:"owners",rowId:"nope'+i+'",fields:{name:"Z"}});').join('');
  const none=o8(BARE(),'',SC_NO), one=o8(BARE(),orphan(1),SC_NO), two=o8(BARE(),orphan(2),SC_NO);
  return (none.o.provisional===false&&none.o.provisionalText===''&&none.o.errorsOpen===0&&one.o.provisional===true&&one.o.errorsOpen===1&&one.o.provisionalText==='Provisional: 1 error open'&&two.o.errorsOpen===2&&two.o.provisionalText==='Provisional: 2 errors open'&&one.o.cls==='negated')||{none:none.o,one:one.o,two:two.o}; });
t('provisional: an Unsure answer raises SC-09 (an Error), so the class is provisional; a Yes the structure does not reflect does too',()=>{
  const a=o8(BARE(),'',scAns('SC-4','unsure')), b=o8(BARE(),'',scAns('SC-2')); return (a.o.provisional&&/^Provisional: \d+ errors? open$/.test(a.o.provisionalText)&&b.o.provisional&&b.o.errorsOpen>=1)||{a:a.o.provisionalText,b:b.o.provisionalText}; });
t('provisional on hand-made evaluations: errors are counted from the scenario findings only',()=>{ const a=CLSX({},{errs:[1,2,3]},OKCHK), b=CLSX({errs:[1]},{},OKCHK); return (a.errorsOpen===3&&a.provisionalText==='Provisional: 3 errors open'&&b.errorsOpen===0&&b.provisional===false)||{a,b}; });
t('the outcome carries the designed members',()=>{ const r=o8(OWNA,'',SC_NO).o; const miss=['cls','label','definition','negatedLine','causes','baselineYes','scenarioYes','added','cleared','tierChange','errorsOpen','provisional','provisionalText'].filter(k=>!(k in r)); return !miss.length||miss; });

H('T7. Instrument tier indication: DESIGN.md 7.3 row by row');
const DESIGN_TIER=(()=>{ const sec=DESIGN_MD.split(/^### 7\.3 /m)[1].split(/^### 7\.4 /m)[0]; const rows={};
  sec.split(/\r?\n/).forEach(l=>{ const m=l.match(/^\|\s*([1-6])\s*\|/); if(m){ const c=l.split('|').map(x=>x.trim()); c.shift(); c.pop(); rows[m[1]]={cond:c[1],low:c[2],high:c[3],basis:c[4]}; } });
  const lab={}; for(const m of sec.matchAll(/T(\d) "([^"]+)"/g)) lab[m[1]]=m[2];
  const sec1=DESIGN_MD.split(/^### 7\.1 /m)[1].split(/^### 7\.2 /m)[0];
  return {rows,lab,notice:(sec.match(/Every tier display carries: "([^"]+)"/)||[])[1],vote:(sec1.match(/the result says: "([^"]+)"/)||[])[1],suffix:(sec.match(/; or up to \[high\]( if DCSA finds[^"]*)"/)||[])[1]}; })();
t('DESIGN.md 7.3 was parsed: six rows, five labels, the notice, the vote sentence and the range suffix',()=>(Object.keys(DESIGN_TIER.rows).length===6&&Object.keys(DESIGN_TIER.lab).length===5&&/^Indication only\./.test(DESIGN_TIER.notice||'')&&/^The tool reads more than 50%/.test(DESIGN_TIER.vote||'')&&/^ if DCSA finds that the foreign interest effectively owns or controls the entity$/.test(DESIGN_TIER.suffix||''))||DESIGN_TIER);
t('the build\'s tier labels, notice and vote sentence equal DESIGN.md section 7 verbatim',()=>{ const L=PR.J('TIER_LABELS'); return (JSON.stringify(L)===JSON.stringify([0,1,2,3,4].map(n=>DESIGN_TIER.lab[n]))&&PR.E('TIER_NOTICE')===DESIGN_TIER.notice&&PR.E('TIER_VOTE_NOTE')===DESIGN_TIER.vote)||{L}; });
const tv=(mut,cmp)=>PR.J('(function(){var r=normalizeRecord('+JSON.stringify(fx(bm(b5(mut))))+');var e=evaluate(baselineState(r),'+JSON.stringify(cmp||ALL_CONF)+');var a={};ITEM_KEYS.forEach(function(k){a[k]=e.items[k].answer;});return {tier:e.tier,facts:e.facts,a:a,factors:e.factors,keys:Object.keys(e).sort()};})()');
const RGT=(kind,o)=>c=>{ addR(c,Object.assign({kind:kind,basis:'Governance documents'},o)); };
const ELECT=(seats,vs)=>c=>{ if(vs!==undefined) c.baseline.board={votingSeats:vs}; addR(c,{kind:'Elect or appoint directors',seats:seats,basis:'Governance documents'}); };
const GRP=c=>{ addO(c,{pctEquity:'30',pctVoting:'30',affiliateGroup:'Grp A'}); addO(c,{pctEquity:'25',pctVoting:'25',affiliateGroup:'grp a',country:'Freedonia'}); };
const AGG=c=>{ addO(c,{pctEquity:'30',pctVoting:'30',country:'Ruritania'}); addO(c,{pctEquity:'30',pctVoting:'30',country:'Freedonia'}); };
const NOL1=Object.assign({},ALL_CONF,{L1:false});   // L1 not confirmed: Q1 and Q4 cannot be No
const TIER_CASES=[
  // [label, mut, step, low, high, usesVote]
  ['row 1: no item Yes',TB_T0,1,0,0,false],
  ['row 6: foreign debt only (no control, no owner, no representation)',TB_T1,6,1,1,false],
  ['row 6: an information right on a contract (Q5 Yes) is not control',BARE(RGT('Information right',{basis:'Contract, side letter or investor rights'})),6,1,1,false],
  ['row 6: an observer right on a contract (Q5 Yes) is not control',BARE(RGT('Observer or attendance right',{basis:'Contract, side letter or investor rights'})),6,1,1,false],
  ['row 5: a debt with a control covenant',TB_T1R,5,1,4,false],
  ['row 5: a veto or consent right',BARE(RGT('Veto or consent over decisions')),5,1,4,false],
  ['row 5: a binding-authority right',BARE(RGT('Binding authority to act for the entity')),5,1,4,false],
  ['row 5: a right to appoint or remove officers or managers',BARE(RGT('Appoint or remove officers or managers')),5,1,4,false],
  ['row 5: a right to remove directors',BARE(RGT('Remove directors')),5,1,4,false],
  ['row 5: another power over decisions',BARE(RGT('Other power over decisions or activities')),5,1,4,false],
  ['row 5: a person who takes direction from a foreign person',BARE(c=>{ c.baseline.people[0].reportsToForeign=true; }),5,1,4,false],
  ['row 4: a 5% owner, no control (T2 to T2)',TB_T2,4,2,2,false],
  ['row 4: a 5% owner with a veto right (T2 to T4)',withC(TB_T2,RGT('Veto or consent over decisions')),4,2,4,false],
  ['row 4: a 5% owner with a control covenant on debt (T2 to T4)',withC(TB_T2,c=>{ addD(c,{controlCovenant:true}); }),4,2,4,false],
  ['row 4: foreign voting that together exceeds 50% without one holder doing so (T2 to T4, uses the vote)',BARE(AGG),4,2,4,true],
  ['row 4: one holder at exactly 50% and another at 5% (55% together): aggregate, not a majority holder',BARE(c=>{ addO(c,{pctEquity:'50',pctVoting:'50',country:'Ruritania'}); addO(c,{pctEquity:'5',pctVoting:'5',country:'Freedonia'}); }),4,2,4,true],
  ['row 3: a right to elect directors, fewer than half of the seats (T3 to T3)',BARE(ELECT('2','7')),3,3,3,false],
  ['row 3: a right to elect directors covering exactly half the seats (not more than half)',BARE(ELECT('3','6')),3,3,3,false],
  ['row 3: a director appointed by a foreign person (some item Yes through a debt), seats known',BARE(c=>{ c.baseline.board={votingSeats:'7'}; addPer(c,{name:'Dee Director',citizenship:'US',residesUS:'Yes',roles:{director:true},appointedByForeign:true,appointedBy:'Fictional Foreign Holder'}); addD(c); }),3,3,3,false],
  ['row 3: representation with the number of voting seats blank (T3 to T4)',BARE(ELECT('2')),3,3,4,false],
  ['row 3: representation with a veto right (T3 to T4)',BARE(c=>{ c.baseline.board={votingSeats:'7'}; ELECT('2')(c); RGT('Veto or consent over decisions')(c); }),3,3,4,false],
  ['row 3: representation with a control covenant on debt (T3 to T4)',BARE(c=>{ c.baseline.board={votingSeats:'7'}; ELECT('2')(c); addD(c,{controlCovenant:true}); }),3,3,4,false],
  ['row 3: representation with foreign voting above 50% in total (T3 to T4, uses the vote)',BARE(c=>{ c.baseline.board={votingSeats:'7'}; ELECT('2')(c); AGG(c); }),3,3,4,true],
  ['row 2: one holder above 50% of the vote (uses the vote)',TB_T4,2,4,4,true],
  ['row 2: one holder at 50.01% of the vote',BARE(c=>{ addO(c,{pctEquity:'6',pctVoting:'50.01'}); }),2,4,4,true],
  ['row 2: an affiliated group above 50% of the vote though no member is (uses the vote)',BARE(GRP),2,4,4,true],
  ['row 2: a foreign parent (any share; no vote figure is used)',BARE(c=>{ addP(c,{pctOfEntity:'30'}); }),2,4,4,false],
  ['row 2: a foreign-controlled U.S. parent',BARE(c=>{ addP(c,Object.assign({pctOfEntity:'60'},US_FC)); }),2,4,4,false],
  ['row 2: foreign rights to elect directors covering more than half of the seats (no vote figure is used)',BARE(ELECT('4','7')),2,4,4,false]];
TIER_CASES.forEach(([label,mut,step,low,high,vote])=>{
  t('T7 '+label+': step '+step+', T'+low+(high>low?' to T'+high:'')+(vote?', the vote note':', no vote note'),()=>{
    const r=tv(mut), x=r.tier; const labelOf=n=>'T'+n+' '+DESIGN_TIER.lab[n];
    const text=high>low?labelOf(low)+'; or up to '+labelOf(high)+DESIGN_TIER.suffix:labelOf(low);
    const ok=x.indicated===true&&x.step===step&&x.lowN===low&&x.highN===high&&x.low==='T'+low&&x.high==='T'+high&&x.range===(high>low)&&x.usesVote===vote&&x.text===text&&x.basis===DESIGN_TIER.rows[step].basis&&x.notice===DESIGN_TIER.notice&&(vote?x.voteNote===DESIGN_TIER.vote:!x.voteNote)&&x.partial===false&&x.undetermined===0;
    return ok||{x,text,basis:DESIGN_TIER.rows[step].basis,a:r.a}; }); });
t('T7 the section 7.3 table rows agree with the cases: step bases and the low and high of each row',()=>{
  const R=DESIGN_TIER.rows; return (R[1].basis==='TIER-01'&&R[2].basis==='117.11(d)(2)(iii)-(iv)'&&R[3].basis==='117.11(d)(2)(ii)'&&R[4].basis==='117.11(d)(2)(i)'&&R[5].basis==='117.11(d)(1), (a)(7)'&&R[6].basis==='117.11(d)(1)'&&/^T0/.test(R[1].low)&&R[2].low==='T4'&&R[2].high==='T4'&&R[3].low==='T3'&&R[4].low==='T2'&&R[5].low==='T1'&&R[5].high==='T4'&&R[6].high==='T1')||R; });
t('T7 every step 1 to 6 of the table is exercised by a case above',()=>{ const steps=[...new Set(TIER_CASES.map(c=>c[2]))].sort(); return JSON.stringify(steps)==='[1,2,3,4,5,6]'||steps; });
t('OLD BEHAVIOUR CHANGED (DESIGN.md OD-13, Q4-D7): a director appointed by a foreign person makes Q4 Yes, so the tier is no longer T0: row 3 (REP) gives T3 when the voting seats are entered',()=>{ const x=tv(BARE(c=>{ c.baseline.board={votingSeats:'7'}; addPer(c,{name:'Dee Director',citizenship:'US',residesUS:'Yes',roles:{director:true},appointedByForeign:true}); })); return (x.a['4']==='yes'&&x.tier.step===3&&x.tier.lowN===3&&x.tier.highN===3&&x.facts.rep===true)||x; });
/* CHANGED ON PURPOSE (re-check OD-16, DESIGN.md 7.2, 7.3 and 14 T7, P4b): an officer appointed by a foreign person with nothing else foreign gives Q4 Yes, CTRL and step 5 (T1 to T4), never T0 and never Negated; REP is board representation and stays a director-only fact. */
t('T7 P4b (OD-16): an officer appointed by a foreign person with nothing else foreign gives Q4 Yes, CTRL (not REP), step 5 and T1 to T4, never T0',()=>{ const x=tv(BARE(c=>{ c.baseline.board={votingSeats:'7'}; addPer(c,{name:'Oli Officer',citizenship:'US',residesUS:'Yes',roles:{officer:true},appointedByForeign:true}); })); return (x.a['4']==='yes'&&x.tier.step===5&&x.tier.lowN===1&&x.tier.highN===4&&x.facts.ctrl===true&&x.facts.rep===false)||x; });
t('T7 (OD-16): each management role other than director (committee member, manager, SMO, FSO, ITPSO, other KMP) appointed by a foreign person gives the same CTRL result as the officer; an observer only stays step 1 (T0)',()=>{
  const g=k=>tv(BARE(c=>{ c.baseline.board={votingSeats:'7'}; addPer(c,{citizenship:'US',residesUS:'Yes',roles:k==='observer'?{observer:true}:{[k]:true},appointedByForeign:true}); }));
  const bad=['committee','manager','smo','fso','itpso','otherKmp'].filter(k=>{ const x=g(k); return !(x.a['4']==='yes'&&x.tier.step===5&&x.facts.ctrl===true&&x.facts.rep===false); }); const o=g('observer');
  return (!bad.length&&o.tier.step===1&&o.a['4']==='no'&&o.facts.ctrl===false)||{bad,o:o.tier}; });
t('T7 (OD-16): a director who is also an officer, appointed by a foreign person, gives REP and step 3 (T3), unchanged from P4; the tier is the same as the matching right kind (an officer appointed gives the tier of a recorded right to appoint or remove officers or managers)',()=>{
  const d=tv(BARE(c=>{ c.baseline.board={votingSeats:'7'}; addPer(c,{citizenship:'US',residesUS:'Yes',roles:{director:true,officer:true},appointedByForeign:true}); }));
  const o=tv(BARE(c=>{ c.baseline.board={votingSeats:'7'}; addPer(c,{citizenship:'US',residesUS:'Yes',roles:{officer:true},appointedByForeign:true}); })).tier;
  const r=tv(BARE(c=>{ c.baseline.board={votingSeats:'7'}; addR(c,{kind:'Appoint or remove officers or managers'}); })).tier;
  return (d.tier.step===3&&d.tier.lowN===3&&d.tier.highN===3&&d.facts.rep===true&&o.step===r.step&&o.lowN===r.lowN&&o.highN===r.highN)||{d:d.tier,o,r}; });
t('T7 row order: the first match decides (a 5% owner, a veto right and representation together are row 3, not row 4 or 5; a majority holder with everything else is row 2)',()=>{
  const a=tv(BARE(c=>{ c.baseline.board={votingSeats:'7'}; addO(c,{pctEquity:'6',pctVoting:'6'}); ELECT('2')(c); RGT('Veto or consent over decisions')(c); })).tier, b=tv(BARE(c=>{ addO(c,{pctEquity:'51',pctVoting:'51'}); ELECT('2','7')(c); RGT('Veto or consent over decisions')(c); })).tier;
  return (a.step===3&&a.lowN===3&&a.highN===4&&b.step===2&&b.lowN===4)||{a,b}; });
t('T7 the vote percentage moves no tier except at more than 50%: an owner at 5, 10, 25, 49 and 50 of the vote is T2 to T2 every time; 50.01 is T4 (OD-3: no other numeric heuristic)',()=>{
  const r=['5','10','25','49','50'].map(v=>tv(BARE(c=>{ addO(c,{pctEquity:'6',pctVoting:v}); })).tier); const z=tv(BARE(c=>{ addO(c,{pctEquity:'6',pctVoting:'50.01'}); })).tier;
  return (r.every(x=>x.step===4&&x.lowN===2&&x.highN===2&&x.usesVote===false)&&z.step===2&&z.lowN===4)||{r,z}; });
t('T7 the equity percentage moves no tier: an owner at 6, 20, 49 and 90 of the equity with 6 of the vote is T2 to T2',()=>{
  const r=['6','20','49','90'].map(v=>tv(BARE(c=>{ addO(c,{pctEquity:v,pctVoting:'6'}); })).tier); return r.every(x=>x.step===4&&x.lowN===2&&x.highN===2)||r; });
t('T7 usesVote comes only from the more-than-50% reading: true in exactly the vote cases of the table and false in all others, and the vote sentence is shown only then',()=>{
  const bad=TIER_CASES.filter(c=>{ const x=tv(c[1]).tier; return x.usesVote!==c[5]||(x.voteNote==='')===x.usesVote; }).map(c=>c[0]); return !bad.length||bad; });
t('T7 static: the tier derivation compares against no number but 50 (the vote) and 0 (seat and percentage presence); half the seats is the only division',()=>{
  const a=appJs.indexOf('function tierFacts'), b=appJs.indexOf('function compareTiers'); const src=appJs.slice(a,b).replace(/\/\*[\s\S]*?\*\//g,'');
  const cmps=[...new Set([...src.matchAll(/(>=|<=|>|<)\s*(\d+(?:\.\d+)?)/g)].map(m=>m[1]+m[2]))].sort(); const divs=[...src.matchAll(/\/\s*(\d+)/g)].map(m=>m[1]);
  return (src.length>500&&JSON.stringify(cmps)==='[">0",">50"]'&&JSON.stringify(divs)==='["2"]')||{cmps,divs}; });
t('T7 not indicated yet: with no Yes item and one Undetermined, the tier is "not indicated yet", never T0 (partial, undetermined count, no low or high, no instrument named)',()=>{
  const x=tv(TB_T0,NOL1).tier; return (x.indicated===false&&x.step===0&&x.low===null&&x.high===null&&x.range===false&&x.usesVote===false&&x.partial===true&&x.undetermined>0&&/Not indicated yet/.test(x.text)&&!/\bT[0-4]\b/.test(x.text)&&x.notice===DESIGN_TIER.notice)||x; });
t('T7 a Yes item with another Undetermined still indicates a tier from the Yes items, flagged partial',()=>{ const x=tv(TB_T1,NOL1).tier; return (x.indicated===true&&x.partial===true&&x.undetermined>0&&x.lowN===1)||x; });
t('T7 evaluate() returns items, facts, tier, factors and findings, and facts carry the section 7.2 members',()=>{ const r=tv(TB_T4); const f=r.facts; const miss=['maj','rep','ctrl','agg','own'].filter(k=>typeof f[k]!=='boolean'); return (['items','facts','tier','factors','findings'].every(k=>PR.J('Object.keys(evaluate(baselineState(normalizeRecord('+JSON.stringify(fx(bm(b5(TB_T4))))+')),'+JSON.stringify(ALL_CONF)+'))').includes(k))&&!miss.length&&f.maj===true&&f.own===true&&Array.isArray(r.factors)&&r.factors.length===8)||{keys:r.keys,miss}; });
t('T7 facts of section 7.2: MAJ, REP, CTRL, AGG and OWN each true only on their own conditions',()=>{
  const F=m=>tv(m).facts; const a=F(TB_T4), b=F(BARE(ELECT('2','7'))), c=F(BARE(RGT('Veto or consent over decisions'))), d=F(BARE(AGG)), e=F(TB_T2), z=F(TB_T0);
  return (a.maj&&a.own&&!a.rep&&!a.ctrl&&!a.agg&&b.rep&&!b.maj&&!b.ctrl&&c.ctrl&&c.veto&&!c.rep&&!c.maj&&d.agg&&!d.maj&&e.own&&!e.maj&&!e.rep&&!e.ctrl&&!e.agg&&!z.maj&&!z.rep&&!z.ctrl&&!z.agg&&!z.own)||{a,b,c,d,e,z}; });
t('T7 deriveTier on hand-made items and facts: each row, and the not-indicated case, without the engine',()=>{
  const dt=(yes,und,f)=>PR.J('(function(){var it={};ITEM_KEYS.forEach(function(k){it[k]={answer:'+JSON.stringify(yes)+'.indexOf(k)>=0?"yes":('+JSON.stringify(und)+'.indexOf(k)>=0?"undetermined":"no")};});return deriveTier(it,Object.assign({maj:false,majVote:false,rep:false,ctrl:false,agg:false,own:false,seatsBlank:false},'+JSON.stringify(f||{})+'));})()');
  const r=[dt([],[],{}),dt(['6'],[],{}),dt(['4'],[],{ctrl:true}),dt(['1'],[],{own:true}),dt(['1'],[],{own:true,agg:true}),dt(['4'],[],{rep:true}),dt(['4'],[],{rep:true,seatsBlank:true}),dt(['4'],[],{maj:true,majVote:true}),dt(['4'],[],{maj:true,majVote:false}),dt([],['1'],{})].map(x=>[x.step,x.low,x.high,x.usesVote]);
  return JSON.stringify(r)==='[[1,"T0","T0",false],[6,"T1","T1",false],[5,"T1","T4",false],[4,"T2","T2",false],[4,"T2","T4",true],[3,"T3","T3",false],[3,"T3","T4",false],[2,"T4","T4",true],[2,"T4","T4",false],[0,null,null,false]]'||JSON.stringify(r); });
t('T7 compareTiers: compared by rank on the high tier first, then the low; null when either is not indicated',()=>{
  const ct=(a,b)=>PR.J('compareTiers('+JSON.stringify(a)+','+JSON.stringify(b)+')'); const T=(l,h)=>({indicated:true,lowN:l,highN:h}); const NI={indicated:false};
  const r=[ct(T(2,4),T(4,4)),ct(T(3,3),T(2,4)),ct(T(2,3),T(3,3)),ct(T(3,3),T(3,3)),ct(T(4,4),T(2,4)),ct(NI,T(1,1)),ct(T(1,1),NI),ct(null,T(1,1))];
  return JSON.stringify(r)==='[-1,-1,-1,0,1,null,null,null]'||JSON.stringify(r); });
t('T7 tier text is built from the labels and the section 7.3 range wording only: no figure, percentage or day count appears in any tier text, and only the vote sentence names "50%"',()=>{
  const all=TIER_CASES.map(c=>tv(c[1]).tier); const texts=all.map(x=>x.text+' '+x.notice+' '+x.basis); const bad=texts.filter(s=>/%|\bdays?\b|\$/.test(s));
  const vote=all.filter(x=>x.voteNote); return (!bad.length&&vote.length>=6&&vote.every(x=>x.voteNote===DESIGN_TIER.vote&&(x.voteNote.match(/\d+%/g)||[]).join()==='50%'))||{bad:bad.slice(0,2),n:vote.length}; });

H('T7. Cost slot (DESIGN.md 7.4) and TIER-11');
const CE=(o,s)=>Object.assign({instrument:'T1',figure:'A fictional figure',source:Object.assign({id:'S99',title:'A fictional source',date:'2026-01-01',pinpoint:'p. 1'},s||{})},o||{});
const cs=list=>PR.J('costSlot('+JSON.stringify(list)+')');
t('DESIGN.md 7.4 holds the no-cost sentence; the empty slot (and costSlot with an empty list) shows it verbatim',()=>{ const m=DESIGN_MD.match(/shows TIER-11: "([^"]+)"/); const s=cs([]); return (m&&m[1]==='No cost figure is shown: no citable source was found.'&&s.message===m[1]&&s.entries.length===0&&s.ok===true&&s.dropped.length===0&&PR.E('COST_NO_FIGURE')===m[1])||{m:m&&m[1],s}; });
t('the shipped cost slot is consistent: every entry in COST_INDICATIONS has instrument, figure and a source with id, title, date and pinpoint (none is dropped), and an empty slot shows TIER-11',()=>{
  const s=PR.J('costSlot()'); const n=PR.J('COST_INDICATIONS.length'); return (s.ok===true&&s.dropped.length===0&&s.entries.length===n&&(n>0||s.message==='No cost figure is shown: no citable source was found.'))||s; });
t('a complete cited entry is kept, shown without the no-figure message, and nothing is dropped',()=>{ const s=cs([CE()]); return (s.entries.length===1&&s.ok===true&&s.dropped.length===0&&s.message===''&&s.entries[0].source.id==='S99'&&s.entries[0].figure==='A fictional figure')||s; });
[['instrument',{instrument:''}],['figure',{figure:'   '}],['source id',null,{id:''}],['source title',null,{title:''}],['source date',null,{date:''}],['source pinpoint',null,{pinpoint:' '}]].forEach(([n,o,s])=>{
  t('an uncited cost entry (blank '+n+') is dropped, not shown, and the slot reports ok false with a note (the check that must fail a release)',()=>{ const r=cs([CE(o,s)]); return (r.entries.length===0&&r.dropped.length===1&&r.ok===false&&/dropped/.test(r.note)&&r.message==='No cost figure is shown: no citable source was found.')||r; }); });
t('an entry with no source object, a non-object entry and a figure-only entry are dropped; a good entry beside a bad one is kept and the slot still reports ok false',()=>{
  const r=cs([{instrument:'T1',figure:'x'},null,'text',CE(),{instrument:'T2',figure:'y',source:{id:'S1'}}]); return (r.entries.length===1&&JSON.stringify(r.dropped)==='[0,1,2,4]'&&r.ok===false&&/^4 cost entr\w+ dropped/.test(r.note))||r; });   // the note reads "4 cost entrys dropped": plural() has no rule for "y" (reported as a product defect; the count and the drop are what is asserted here)
t('cost entries are plain text in the result page (an uncited entry never reaches the page; a cited one carries its citation)',()=>{
  const h=PR.E('(function(){var r={cost:costSlot('+JSON.stringify([CE(),CE({instrument:'T2'},{id:''})])+')};return costHtml(r,"res");})()'); return (/data-cost="1"/.test(h)&&/S99/.test(h)&&/A fictional source/.test(h)&&/2026-01-01/.test(h)&&/p\. 1/.test(h)&&!/data-rule="TIER-11"/.test(h)&&/1 cost entry dropped/.test(h)&&(h.match(/data-cost="1"/g)||[]).length===1)||h; });

H('3.4 Remaining 117.11(b) factors');
t('the eight factors are listed in order with their citations; (b)(1), (b)(2), (b)(3), (b)(4) and (b)(6) are "considered by DCSA" in every case and never marked absent',()=>{
  const cases=[tv(TB_T0),tv(TB_T4),tv(TB_T1),tv(TB_T0,NOL1),tv(BARE(c=>{ addO(c,{pctEquity:'6',pctVoting:'6',govt:true}); }))]; const refs=['117.11(b)(1)','117.11(b)(2)','117.11(b)(3)','117.11(b)(4)','117.11(b)(5)','117.11(b)(6)','117.11(b)(7)','117.11(b)(8)'];
  const bad=[]; cases.forEach((c,i)=>{ if(JSON.stringify(c.factors.map(f=>f.ref))!==JSON.stringify(refs)) bad.push(i+' refs'); [1,2,3,4,6].forEach(n=>{ const f=c.factors[n-1]; if(f.status!=='considered by DCSA'||f.detail!=='Considered by DCSA; this tool holds no information on it.') bad.push(i+' (b)('+n+') '+f.status); }); });
  return !bad.length||bad; });
t('(b)(5) is present when any of Q1 to Q4 is Yes (majority or minority position named, the parents recorded by level), not present when all four are No, undetermined when one is Undetermined and none Yes',()=>{
  const f5=r=>r.factors[4]; const maj=tv(BARE(c=>{ addO(c,{pctEquity:'51',pctVoting:'51'}); addP(c,{level:'Immediate',name:'Fictional Immediate Parent',pctOfEntity:'60'}); })), min=tv(TB_T2), none=tv(TB_T0), und=tv(TB_T0,NOL1), q3=tv(BARE(c=>{ addPer(c,{name:'Fran Foreign',citizenship:'Freedonia',roles:{officer:true}}); }));
  return (f5(maj).status==='present'&&/majority position/.test(f5(maj).detail)&&/Immediate: Fictional Immediate Parent/.test(f5(maj).detail)&&/Intermediate: none recorded/.test(f5(maj).detail)&&f5(min).status==='present'&&/minority position/.test(f5(min).detail)&&f5(none).status==='not present'&&f5(und).status==='undetermined'&&f5(q3).status==='present')||{maj:f5(maj),min:f5(min),none:f5(none),und:f5(und),q3:f5(q3)}; });
t('(b)(7) is present when an owner, parent or right holder is recorded as a foreign government, and not present otherwise',()=>{
  const g=[tv(BARE(c=>{ addO(c,{pctEquity:'6',pctVoting:'6',govt:true}); })),tv(BARE(c=>{ addP(c,{pctOfEntity:'30',govt:true}); })),tv(BARE(c=>{ addR(c,{kind:'Information right',basis:'Governance documents',govt:true}); }))], n=tv(TB_T4);
  return (g.every(x=>x.factors[6].status==='present'&&x.facts.govt.length===1)&&n.factors[6].status==='not present'&&n.facts.govt.length===0)||{g:g.map(x=>x.factors[6]),n:n.factors[6]}; });
t('(b)(8) is present when Q9 is Yes or a substance-check answer is Yes or Unsure, not present when Q9 is No and the check found nothing, undetermined while the check is not complete',()=>{
  const a=o8(BARE(c=>{ addOf(c); }),'',SC_NO), b=o8(BARE(),'',scAns('SC-6')), c=o8(BARE(),'',scAns('SC-6','unsure')), d=o8(BARE(),'',SC_NO), e=o8(BARE(),'',{},{conf:false});
  const s=r=>r.factors.scenario[7];
  return (s(a).status==='present'&&/Q9 is Yes/.test(s(a).detail)&&s(b).status==='present'&&/SC-6/.test(s(b).detail)&&s(c).status==='present'&&/SC-6/.test(s(c).detail)&&s(d).status==='not present'&&/substance check found nothing/.test(s(d).detail)&&s(e).status==='undetermined'&&e.factors.baseline[7].status==='not present')||{a:s(a),b:s(b),c:s(c),d:s(d),e:s(e)}; });
t('scenarioResult carries the designed members, the baseline and scenario factors side by side, the edition and the statements',()=>{ const r=o8(OWNA,'',SC_NO); const miss=['o','tier','factors','cost','statements','disclaimer','edition'].filter(k=>!(k in r)); return (!miss.length&&r.factors.baseline.length===8&&r.factors.scenario.length===8&&r.edition===PR.E('FORM_EDITION')&&r.disclaimer===DISCLAIMER_TEXT&&JSON.stringify(r.statements)===JSON.stringify(Object.values(STATEMENT_TEXT)))||miss; });


/* ═══════════════ S8 through real events: result page, compare view, print view (T6 display, T7 display, T8, T13 for these views) ═══════════════ */
H('T8. Result page: statements, class, tier, cost and factors through real events');
const S8_REC=F5(BARE(c=>{ addO(c,{id:'oA',name:'Fictional Owner A',pctEquity:'6',pctVoting:'6'}); })); S8_REC.id='scn-s8-fixture';
const WANT_STM=Object.entries(Object.assign({},STATEMENT_TEXT,{disclaimer:DISCLAIMER_TEXT}));
const stmOf=(S,sel)=>[...S.D.querySelectorAll(sel+' [data-statement]')].map(p=>[p.dataset.statement,p.textContent]);
const stmOk=(S,sel)=>JSON.stringify(stmOf(S,sel))===JSON.stringify(WANT_STM);
const pickAll=(S,ans)=>{ SC_IDS_JS.forEach(q=>{ const v=(ans&&ans[q])||'no'; S.byId('sc-'+q+'-'+v).click(); if(v!=='no') S.typeIn('sc-note-'+q,'A fictional note'); }); };
const confirmSc=async S=>{ S.byId('scConfirm').click(); await sleep(30); };
const rowsOf=(S,id)=>S.D.querySelectorAll('#'+id+' tbody tr').length;
const IDR=newIdb(); let RU; const S8_TEXT=[];   // every S8 page text seen below, for the T10 phrase lint
const seeS8=(S,label)=>{ ['scnResult','compareView','printArea'].forEach(id=>{ const e=S.D.getElementById(id); if(e&&e.textContent.trim()) S8_TEXT.push([label+' '+id,e.textContent]); }); };
await ta('the scenario page bar: hidden on the baseline and on the scenario list, shown inside a scenario; Changes and Result tabs switch the panes and mark the active tab',async()=>{
  RU=await openScnPage(IDR,S8_REC); RU.w.print=function(){ RU.w.__PRINTS=(RU.w.__PRINTS||0)+1; };
  const bar=()=>!RU.byId('scnPageBar').classList.contains('hidden'); const h0=!bar(); RU.byId('navScenarios').click(); const h1=!bar(); await newScn(RU,'Result One'); const v1=bar();
  const edit=!RU.byId('scnEditPane').classList.contains('hidden')&&RU.byId('scnResult').classList.contains('hidden')&&RU.byId('scnTabEdit').classList.contains('on')&&!RU.byId('scnTabResult').classList.contains('on');
  RU.byId('scnTabResult').click(); const res=RU.byId('scnEditPane').classList.contains('hidden')&&!RU.byId('scnResult').classList.contains('hidden')&&RU.byId('scnTabResult').classList.contains('on')&&RU.byId('scnTabResult').getAttribute('aria-selected')==='true'&&RU.byId('scnTabEdit').getAttribute('aria-selected')==='false';
  RU.byId('scnTabEdit').click(); const back=!RU.byId('scnEditPane').classList.contains('hidden')&&RU.byId('scnResult').classList.contains('hidden');
  RU.byId('navCompare').click(); const h2=!bar(); RU.byId('navScenarios').click(); const v2=bar(); RU.byId('scnBack').click(); const h3=!bar(); RU.byId('navBaseline').click(); const h4=!bar();
  RU.byId('navScenarios').click(); RU.D.querySelector('#scnList [data-act="sopen"]').click(); await waitFor(()=>RU.D.getElementById('scnName'),'editor');
  return (h0&&h1&&v1&&edit&&res&&back&&h2&&v2&&h3&&h4)||{h0,h1,v1,edit,res,back,h2,v2,h3,h4}; });
await ta('result page of a new scenario (nothing answered): the form edition, the three statements and the disclaimer verbatim and in order, "Cannot classify yet" with its causes, no provisional chip, the ten-item table, eight factors, the tier and the cost line',async()=>{
  RU.byId('scnTabResult').click(); const cls=RU.byId('resClass').textContent; const causes=[...RU.D.querySelectorAll('#resCauses li')].map(l=>l.textContent);
  const ok=RU.byId('resEdition').textContent===RU.E('FORM_EDITION')&&stmOk(RU,'#resStatements')&&cls==='Cannot classify yet'&&causes.length>=1&&causes.every(x=>/substance check|answer/i.test(x))&&!RU.D.getElementById('resProv')&&rowsOf(RU,'resDiffTable')===10&&rowsOf(RU,'resFactors')===8
    &&RU.byId('resClassDef').textContent===RU.E('OUTCOME_CLASSES.incomplete.definition')&&RU.byId('resTierNotice').textContent===DESIGN_TIER.notice&&RU.byId('resCost').textContent==='No cost figure is shown: no citable source was found.'&&!!RU.D.querySelector('#resCost [data-rule="TIER-11"]')
    &&/^T2 Board resolution/.test(RU.byId('resTierBase').textContent)&&RU.byId('resTierScn').textContent===RU.byId('resTierBase').textContent&&!RU.D.getElementById('resLists');
  seeS8(RU,'incomplete'); return ok||{cls,causes,ed:RU.byId('resEdition').textContent,tier:RU.byId('resTierBase').textContent}; });
await ta('Negated through the page: remove the only foreign owner, answer all eight No and confirm: the class line, its definition, the section 5 sentence verbatim, no provisional chip, Q1 "Yes to No", tier T0 against baseline T2',async()=>{
  RU.byId('scnTabEdit').click(); RU.byId('srow-oA').querySelector('[data-act="srem"]').click(); await waitFor(()=>RU.E('CUR.scenarios[0].ops.length')===1,'the remove op'); pickAll(RU); await confirmSc(RU); RU.byId('scnTabResult').click();
  const q1=RU.D.querySelector('#resDiffTable tr[data-item="1"]'); const lists=[...RU.D.querySelectorAll('#resLists li')].map(l=>l.textContent);
  const ok=RU.byId('resClass').textContent==='Negated'&&RU.byId('resClassDef').textContent===RU.E('OUTCOME_CLASSES.negated.definition')&&RU.byId('resNegatedDef').textContent===NEG_LINE_DESIGN&&!RU.D.getElementById('resProv')&&RU.byId('resOutcome').dataset.class==='negated'
    &&q1.querySelector('[data-change]').dataset.change==='yes->no'&&q1.querySelector('[data-change]').textContent==='Yes to No'&&/^T0 No instrument indicated$/.test(RU.byId('resTierScn').textContent)&&/^T2 Board resolution/.test(RU.byId('resTierBase').textContent)
    &&lists.length===5&&/Yes in the baseline: Q1\./.test(lists[0])&&/Yes in this scenario: none\./.test(lists[1])&&/lower\./.test(lists[4])&&stmOk(RU,'#resStatements')&&!RU.D.querySelector('#resTier [data-rule="TIER-09"]');
  seeS8(RU,'negated'); return ok||{cls:RU.byId('resClass').textContent,lists}; });
await ta('the Negated page repeats on a reload of the same page state: the statements, the edition and the sentence are constants, not stored text',async()=>{
  const was=RU.byId('scnResult').innerHTML; RU.E('renderScenarios()'); RU.byId('scnTabResult').click(); return RU.byId('scnResult').innerHTML===was||'the result differs after a re-render'; });
await ta('result print: Print report builds the printed report from this scenario, calls window.print once, creates no op; the report carries the edition, the statements and the sentence verbatim',async()=>{
  const ops=RU.E('CUR.scenarios[0].ops.length'); RU.E('window.__CALLS=[];["scenarioAddOp","scenarioUpdateOp","scenarioRemoveOp"].forEach(function(n){var f=window[n];window[n]=function(){window.__CALLS.push(n);return f.apply(this,arguments);};});'); RU.byId('btnPrintResult').click();
  const pa=RU.byId('printArea'); const ok=RU.E('window.__PRINTS')===1&&RU.E('CUR.scenarios[0].ops.length')===ops&&RU.E('window.__CALLS.length')===0&&pa.textContent.length>500&&RU.byId('printEdition').textContent===RU.E('FORM_EDITION')&&stmOk(RU,'#printStatements')
    &&RU.byId('prtClass').textContent==='Negated'&&RU.byId('prtNegatedDef').textContent===NEG_LINE_DESIGN&&RU.byId('prtClassDef').textContent===RU.E('OUTCOME_CLASSES.negated.definition')&&rowsOf(RU,'prtDiffTable')===10&&rowsOf(RU,'prtFactors')===8
    &&RU.byId('prtCost').textContent==='No cost figure is shown: no citable source was found.'&&RU.byId('prtTierNotice').textContent===DESIGN_TIER.notice&&/^T0 No instrument indicated$/.test(RU.byId('prtTierScn').textContent)&&/Changes in this scenario/.test(pa.textContent)&&/Remove/i.test(pa.textContent)&&pa.querySelectorAll('button,input,a').length===0;
  seeS8(RU,'print negated'); return ok||{prints:RU.E('window.__PRINTS'),len:pa.textContent.length}; });
await ta('Yes on one question blocks Negated live on the page: SC-3 Yes (noted, confirmed) turns the class to Reduced, with a "Provisional: n errors open" chip (the Yes is not reflected in the structure)',async()=>{
  RU.byId('scnTabEdit').click(); RU.byId('sc-SC-3-yes').click(); RU.typeIn('sc-note-SC-3','A fictional note'); await confirmSc(RU); RU.byId('scnTabResult').click();
  const prov=RU.D.getElementById('resProv'); const want=RU.J('scenarioResult(CUR,CUR.scenarios[0]).outcome.provisionalText');
  const ok=RU.byId('resClass').textContent==='Reduced'&&!!prov&&prov.textContent===want&&/^Provisional: \d+ errors? open$/.test(want)&&RU.byId('resOutcome').dataset.class==='reduced'&&RU.byId('resNegatedDef').textContent===NEG_LINE_DESIGN;
  seeS8(RU,'reduced provisional'); return ok||{cls:RU.byId('resClass').textContent,prov:prov&&prov.textContent,want}; });
await ta('Unsure on one question blocks Negated on the page too (Reduced, provisional, SC-09)',async()=>{
  RU.byId('scnTabEdit').click(); RU.byId('sc-SC-3-unsure').click(); await confirmSc(RU); RU.byId('scnTabResult').click(); const ok=RU.byId('resClass').textContent==='Reduced'&&!!RU.D.getElementById('resProv');
  RU.byId('scnTabEdit').click(); RU.byId('sc-SC-3-no').click(); await confirmSc(RU); RU.byId('scnTabResult').click(); return (ok&&RU.byId('resClass').textContent==='Negated'&&!RU.D.getElementById('resProv'))||RU.byId('resClass').textContent; });
await ta('Adds through the page: a debt added to the scenario (check stale until re-confirmed, shown as "Cannot classify yet"), then confirmed: "Adds FOCI indicators" with Q6 "No to Yes"',async()=>{
  RU.byId('scnTabEdit').click(); RU.D.querySelector('#slist-debts [data-act="sadd"]').click(); await waitFor(()=>RU.E('CUR.scenarios[0].ops.length')===2,'the debt op'); const rid=RU.E('CUR.scenarios[0].ops[1].rowId'); RU.typeIn('s-'+rid+'-creditor','Fictional UI Lender'); RU.typeIn('s-'+rid+'-country','Freedonia');
  RU.byId('scnTabResult').click(); const stale=RU.byId('resClass').textContent==='Cannot classify yet'&&RU.D.querySelectorAll('#resCauses li').length>=1;
  RU.byId('scnTabEdit').click(); await confirmSc(RU); RU.byId('scnTabResult').click(); const q6=RU.D.querySelector('#resDiffTable tr[data-item="6"] [data-change]');
  const ok=stale&&RU.byId('resClass').textContent==='Adds FOCI indicators'&&q6.dataset.change==='no->yes'&&RU.byId('resClassDef').textContent===RU.E('OUTCOME_CLASSES.adds.definition');
  seeS8(RU,'adds'); return ok||{stale,cls:RU.byId('resClass').textContent}; });
await ta('"Not reduced by these changes" through the page: a second scenario with no changes, all No, confirmed (Q1 stays Yes, the tier is unchanged)',async()=>{
  RU.byId('scnBack').click(); await newScn(RU,'Result Two'); pickAll(RU); await confirmSc(RU); RU.byId('scnTabResult').click();
  const ok=RU.byId('resClass').textContent==='Not reduced by these changes'&&RU.byId('resClassDef').textContent===RU.E('OUTCOME_CLASSES.notreduced.definition')&&RU.byId('resTierScn').textContent===RU.byId('resTierBase').textContent;
  seeS8(RU,'notreduced'); return ok||RU.byId('resClass').textContent; });
await ta('the tier overlays and the vote sentence reach the page: a scenario at T4 with a veto right, a foreign-government owner and proscribed access shows TIER-07, TIER-08, TIER-09, TIER-10 and the vote sentence under the tier, and none of them in the cross-checks list',async()=>{
  const rec=F5(BARE(c=>{ c.entity.proscribedAccess=true; addO(c,{id:'oG',name:'Fictional Government Owner',pctEquity:'51',pctVoting:'51',govt:true}); addR(c,{id:'rV',kind:'Veto or consent over decisions',basis:'Governance documents'}); })); rec.id='scn-s8-overlay';
  const S=await openScnPage(newIdb(),rec); S.byId('navScenarios').click(); await newScn(S,'Overlay'); S.byId('scnTabResult').click();
  const inTier=[...S.D.querySelectorAll('#resTier [data-rule]')].map(e=>e.dataset.rule).filter(r=>/^TIER-/.test(r)); const inFind=[...S.D.querySelectorAll('#scnResult [data-rule]')].filter(e=>!S.byId('resTier').contains(e)).map(e=>e.dataset.rule).filter(r=>/^TIER-/.test(r));
  const ok=['TIER-07','TIER-08','TIER-09','TIER-10'].every(r=>inTier.includes(r))&&!inFind.length&&S.byId('resVoteNote').textContent===DESIGN_TIER.vote&&/^T4 /.test(S.byId('resTierScn').textContent)&&!!S.D.querySelector('#resFactors tr[data-factor="7"] [data-status="present"]');
  seeS8(S,'overlays'); S.close(); return ok||{inTier,inFind}; });
await ta('a cited cost entry in the cost slot shows with its citation on the page, in place of the no-figure line (a separate page; the shipped slot is untouched)',async()=>{
  const S=await openScnPage(newIdb(),S8_REC); S.E('COST_INDICATIONS.push({instrument:"T1",figure:"A fictional figure",source:{id:"S99",title:"A fictional source",date:"2026-01-01",pinpoint:"p. 1"}})'); S.byId('navScenarios').click(); await newScn(S,'Cost'); S.byId('scnTabResult').click();
  const c=S.byId('resCost').textContent; const ok=/A fictional figure/.test(c)&&/S99/.test(c)&&/A fictional source/.test(c)&&/p\. 1/.test(c)&&!/No cost figure is shown/.test(c); S.close(); return ok||c; });

H('Compare: creation-order columns, no sorting, no highlighting');
const IDC=newIdb(); let RC;
const cmpHeads=S=>[...S.D.querySelectorAll('#compareTable thead th[data-scn]')].map(h=>h.dataset.scn);
const cmpClasses=S=>[...S.D.querySelectorAll('#compareTable tr[data-row="class"] td[data-class]')].map(c=>c.dataset.class);
await ta('compare view: Baseline then each scenario in the order created (Zeta, Alpha, Mid), ten item rows, an Outcome row and a tier row; the statements, edition and tier notice verbatim; the baseline column names no class',async()=>{
  RC=await openScnPage(IDC,S8_REC); RC.byId('navScenarios').click();
  await newScn(RC,'Zeta first'); pickAll(RC); await confirmSc(RC); RC.byId('scnBack').click();
  await newScn(RC,'Alpha second'); RC.D.querySelector('#slist-debts [data-act="sadd"]').click(); await waitFor(()=>RC.E('CUR.scenarios[1].ops.length')===1,'the debt op'); const rid=RC.E('CUR.scenarios[1].ops[0].rowId'); RC.typeIn('s-'+rid+'-creditor','Fictional Lender'); RC.typeIn('s-'+rid+'-country','Freedonia'); pickAll(RC); await confirmSc(RC); RC.byId('scnBack').click();
  await newScn(RC,'Mid third'); RC.byId('srow-oA').querySelector('[data-act="srem"]').click(); await waitFor(()=>RC.E('CUR.scenarios[2].ops.length')===1,'the remove op'); pickAll(RC); await confirmSc(RC); RC.byId('scnBack').click();
  RC.byId('navCompare').click(); const ids=RC.J('CUR.scenarios.map(function(s){return s.id;})'); const names=[...RC.D.querySelectorAll('#compareTable thead th[data-scn]')].map(h=>h.textContent);
  const shown=!RC.byId('compareView').classList.contains('hidden')&&RC.byId('scenView').classList.contains('hidden')&&RC.byId('stepBar').classList.contains('hidden')&&RC.byId('navCompare').classList.contains('on');
  const keys=[...RC.D.querySelectorAll('#compareTable tbody tr[data-item]')].map(r=>r.dataset.item); const base=RC.D.querySelector('#compareTable tr[data-row="class"] td:nth-child(2)').textContent;
  const ok=shown&&JSON.stringify(cmpHeads(RC))===JSON.stringify(ids)&&/^Zeta first/.test(names[0])&&/^Alpha second/.test(names[1])&&/^Mid third/.test(names[2])&&JSON.stringify(keys)==='["1","2","3","4","5","6","7a","7b","8","9"]'&&JSON.stringify(cmpClasses(RC))==='["notreduced","adds","negated"]'&&/no outcome class/.test(base)
    &&stmOk(RC,'#compareStatements')&&RC.byId('compareEdition').textContent===RC.E('FORM_EDITION')&&RC.byId('compareTierNotice').textContent===DESIGN_TIER.notice&&RC.D.querySelectorAll('#compareTable tr[data-row="tier"] td').length===5;
  seeS8(RC,'compare'); return ok||{heads:cmpHeads(RC),ids,names,classes:cmpClasses(RC),shown,base}; });
await ta('compare view: each scenario column shows that scenario\'s class label and tier text, equal to its result (not derived by the page)',async()=>{
  const want=RC.J('CUR.scenarios.map(function(s){var r=scenarioResult(CUR,s);return {cls:r.outcome.cls,label:r.outcome.label,def:r.outcome.definition,neg:r.outcome.negatedLine,tier:r.tier.scenario.text,items:Object.keys(r.evaluation.evaluation.items).map(function(k){return r.evaluation.evaluation.items[k].answer;})};})');
  const cells=[...RC.D.querySelectorAll('#compareTable tr[data-row="class"] td[data-class]')].map(c=>[c.dataset.class,c.querySelector('b').textContent,c.querySelector('[data-class-def]').textContent,c.querySelector('[data-negated-def]').textContent]);   /* M-5: the label is followed by its definition and the Negated sentence in every column */ const tiers=[...RC.D.querySelectorAll('#compareTable tr[data-row="tier"] td[data-scn]')].map(c=>c.textContent);
  const ans=[0,1,2].map(i=>[...RC.D.querySelectorAll('#compareTable tbody tr[data-item] td[data-scn]')].filter(c=>c.dataset.scn===RC.E('CUR.scenarios['+i+'].id')).map(c=>c.dataset.answer));
  return (JSON.stringify(cells)===JSON.stringify(want.map(w=>[w.cls,w.label,w.def,w.neg]))&&JSON.stringify(tiers)===JSON.stringify(want.map(w=>w.tier))&&JSON.stringify(ans)===JSON.stringify(want.map(w=>w.items)))||{cells,want}; });
await ta('compare view: the order does not change when outcomes change (a debt added to the first scenario turns it to Adds; the third is set aside; a class or tier never reorders a column)',async()=>{
  const ids=RC.J('CUR.scenarios.map(function(s){return s.id;})'); RC.byId('navScenarios').click(); RC.D.querySelector('#scnList [data-scn="'+ids[0]+'"] [data-act="sopen"]').click(); await waitFor(()=>RC.D.getElementById('scnName'),'editor');
  RC.D.querySelector('#slist-debts [data-act="sadd"]').click(); await waitFor(()=>RC.E('CUR.scenarios[0].ops.length')===1,'the debt op'); const rid=RC.E('CUR.scenarios[0].ops[0].rowId'); RC.typeIn('s-'+rid+'-creditor','Another Fictional Lender'); RC.typeIn('s-'+rid+'-country','Freedonia'); await confirmSc(RC); RC.byId('scnBack').click();
  RC.D.querySelector('#scnList [data-scn="'+ids[2]+'"] [data-act="saside"]').click(); RC.byId('navCompare').click(); const a=cmpHeads(RC), ca=cmpClasses(RC);
  RC.byId('navScenarios').click(); RC.D.querySelector('#scnList [data-scn="'+ids[2]+'"] [data-act="saside"]').click(); RC.D.querySelector('#scnList [data-scn="'+ids[1]+'"] [data-act="sopen"]').click(); await waitFor(()=>RC.D.getElementById('scnName'),'editor'); RC.byId('srow-oA').querySelector('[data-act="srem"]').click(); await waitFor(()=>RC.E('CUR.scenarios[1].ops.length')===2,'the remove op'); await confirmSc(RC); RC.byId('scnBack').click();
  RC.byId('navCompare').click(); const b=cmpHeads(RC), cb=cmpClasses(RC);
  return (JSON.stringify(a)===JSON.stringify(ids)&&JSON.stringify(b)===JSON.stringify(ids)&&JSON.stringify(ca)==='["adds","adds","negated"]'&&JSON.stringify(cb)==='["adds","adds","negated"]')||{a,b,ca,cb,ids}; });
await ta('compare view and scenario list: no highlighting or ordering by class or tier (every scenario header, class cell and tier cell has the same class attribute and no style; list cards share one class attribute; no sort in the building functions)',async()=>{
  RC.byId('navCompare').click(); const heads=[...RC.D.querySelectorAll('#compareTable thead th[data-scn]')], cls=[...RC.D.querySelectorAll('#compareTable tr[data-row="class"] td[data-scn]')], trs=[...RC.D.querySelectorAll('#compareTable tr[data-row="tier"] td[data-scn]')];
  const attrs=els=>new Set(els.map(e=>(e.getAttribute('class')||'')+'|'+(e.getAttribute('style')||'')));
  const rowAttrs=new Set([...RC.D.querySelectorAll('#compareTable tr')].map(r=>(r.getAttribute('class')||'')+'|'+(r.getAttribute('style')||'')));
  const cardsA=(()=>{ RC.byId('navScenarios').click(); return new Set([...RC.D.querySelectorAll('#scnList [data-scn]')].map(e=>(e.getAttribute('class')||'')+'|'+(e.getAttribute('style')||''))); })();
  const spans=[...RC.D.querySelectorAll('#scnList [data-scn-class]')].map(e=>e.className+'|'+(e.getAttribute('style')||'')); const spansT=[...RC.D.querySelectorAll('#scnList [data-scn-tier]')].map(e=>e.className+'|'+(e.getAttribute('style')||''));
  const fn=n=>{ const a=appJs.indexOf('function '+n+'('); return a<0?'':appJs.slice(a,appJs.indexOf('\n}\n',a)); }; const srcs=['compareHtml','renderCompare','scnListHtml','printHtml','resultHtml','outcomeHtml','tierHtml'].map(fn);
  const hl=srcs.join('\n').match(/\.sort\(|highlight|best|worst|recommended|preferred|rank/i);
  return (heads.length===3&&attrs(heads).size===1&&attrs(cls).size===1&&attrs(trs).size===1&&rowAttrs.size<=2&&cardsA.size===1&&new Set(spans).size===1&&new Set(spansT).size===1&&srcs.every(s=>s.length>100)&&!hl)||{h:[...attrs(heads)],c:[...attrs(cls)],t:[...attrs(trs)],rowAttrs:[...rowAttrs],cardsA:[...cardsA],spans,hl:hl&&hl[0]}; });
t('compareHtml builds the table from record order alone (record.scenarios), shown by a direct call on a record whose scenarios are reordered: the columns follow the array',()=>{
  const r=PR.J('(function(){var R=normalizeRecord(JSON.parse('+JSON.stringify(JSON.stringify(S8_REC))+'));var a=createScenario(R,"Zeta");var b=createScenario(R,"Alpha");var c=createScenario(R,"Mid");var h=function(){var m=compareHtml(R).match(/<th data-scn="[^"]*">[^<]*? <span/g)||[];return m.map(function(x){return x.replace(/^<th data-scn="[^"]*">/,"").replace(/ <span$/,"");});};var one=h();R.scenarios.reverse();var two=h();return {one:one,two:two};})()');
  return (JSON.stringify(r.one)==='["Zeta","Alpha","Mid"]'&&JSON.stringify(r.two)==='["Mid","Alpha","Zeta"]')||r; });
t('compareHtml with no scenarios shows "No scenarios yet." and still shows the statements and the edition',()=>{
  const h=PR.E('(function(){var R=normalizeRecord(JSON.parse('+JSON.stringify(JSON.stringify(S8_REC))+'));return compareHtml(R);})()'); return (/No scenarios yet\./.test(h)&&!/compareTable/.test(h)&&h.includes(DISCLAIMER_TEXT)&&Object.values(STATEMENT_TEXT).every(s=>h.includes(s))&&h.includes(PR.E('FORM_EDITION')))||h.slice(0,200); });
await ta('the scenario list shows each scenario\'s class and tier indication in creation order and they follow the result (list card equals the result page)',async()=>{
  RC.byId('navScenarios').click(); const ids=RC.J('CUR.scenarios.map(function(s){return s.id;})'); const got=[...RC.D.querySelectorAll('#scnList [data-scn]')].map(c=>c.dataset.scn);
  const want=RC.J('CUR.scenarios.map(function(s){var r=scenarioResult(CUR,s);return [r.outcome.label,r.tier.scenario.indicated?(r.tier.scenario.range?r.tier.scenario.low+" to "+r.tier.scenario.high:r.tier.scenario.low):"not indicated yet"];})');
  const cards=[...RC.D.querySelectorAll('#scnList [data-scn]')].map(c=>[c.querySelector('[data-scn-class]').textContent.replace(/^Outcome: /,''),c.querySelector('[data-scn-tier]').textContent.replace(/^Tier indication: /,'')]);
  return (JSON.stringify(got)===JSON.stringify(ids)&&JSON.stringify(cards)===JSON.stringify(want))||{cards,want}; });
await ta('M-5 the scenario list card shows the outcome class with its definition, the Negated sentence and the three statements for every scenario, the same text as the result page (build review M-5)',async()=>{
  const cards=[...RC.D.querySelectorAll('#scnList [data-scn]')]; const want=RC.J('CUR.scenarios.map(function(s){var r=scenarioResult(CUR,s);return {id:s.id,def:r.outcome.label+": "+r.outcome.definition,neg:r.outcome.negatedLine};})');
  const bad=cards.map(c=>{ const w=want.find(x=>x.id===c.dataset.scn)||{}; const d=c.querySelector('[data-scn-classdef]'), n=c.querySelector('[data-scn-negated]'); return {id:c.dataset.scn,def:d&&d.textContent===w.def,neg:n&&n.textContent===w.neg&&n.textContent===NEG_LINE_DESIGN,stm:stmOk(RC,'#scnList [data-scn="'+c.dataset.scn+'"]')}; }).filter(x=>!(x.def&&x.neg&&x.stm===true));
  return (cards.length>=2&&cards.length===want.length&&!bad.length)||{n:cards.length,bad}; });
RC.close();

H('T13 (S8). Escaping: hostile scenario names, notes and entity names render as text in the result, compare and print views');
await ta('markup in the scenario name, a change note, a new row\'s text and the entity name is text in the result page, the compare view and the printed report, and never runs',async()=>{
  const rec=F5(BARE(c=>{ addO(c,{id:'oA',name:'Fictional Owner A',pctEquity:'6',pctVoting:'6'}); })); rec.id='scn-s8-hostile'; rec.entity.legalName=HOSTILE;
  const S=await openScnPage(newIdb(),rec); S.byId('navScenarios').click(); await newScn(S,HOSTILE); S.typeIn('scnDesc',HOSTILE);
  S.D.querySelector('#slist-debts [data-act="sadd"]').click(); await waitFor(()=>S.E('CUR.scenarios[0].ops.length')===1,'the add op'); const rid=S.E('CUR.scenarios[0].ops[0].rowId'); S.typeIn('s-'+rid+'-creditor',HOSTILE); S.typeIn('s-'+rid+'-country','Freedonia'); S.typeIn('snote-'+S.E('CUR.scenarios[0].ops[0].id'),HOSTILE);
  S.byId('srow-oA').querySelector('[data-act="srem"]').click(); await waitFor(()=>S.E('CUR.scenarios[0].ops.length')===2,'the remove op'); S.typeIn('snote-'+S.E('CUR.scenarios[0].ops[1].id'),HOSTILE);
  pickAll(S); await confirmSc(S);
  S.byId('scnTabResult').click(); S.byId('btnPrintResult').click(); const inRes=S.D.querySelectorAll('#scnResult img,#scnResult script').length, resTxt=S.byId('scnResult').textContent.includes(HOSTILE), title=S.byId('resTitle').textContent==='Result: '+HOSTILE;
  const inPrint=S.D.querySelectorAll('#printArea img,#printArea script').length, prTxt=S.byId('printArea').textContent.includes(HOSTILE), h1=S.D.querySelector('#printArea h1').textContent.includes(HOSTILE), notes=(S.byId('printArea').textContent.match(/<img src=x/g)||[]).length;
  S.byId('navCompare').click(); const inCmp=S.D.querySelectorAll('#compareView img,#compareView script').length, cmpTxt=S.byId('compareTable').textContent.includes(HOSTILE);
  seeS8(S,'hostile'); const pwn=S.w.__pwn; S.close();
  return (inRes===0&&resTxt&&title&&inPrint===0&&prTxt&&h1&&notes>=3&&inCmp===0&&cmpTxt&&pwn===undefined)||{inRes,resTxt,title,inPrint,prTxt,h1,notes,inCmp,cmpTxt,pwn}; });


/* ═══════════════ T10 (S8, widened): every actionable control in the whole document, in every view ═══════════════ */
H('T10 (S8, widened). Every button and actionable control in the whole document creates no scenario op, except the editor\'s add, change and remove');
/* The dynamic scan clicks EVERY actionable control in the whole document (not only #scenView) in each view: the dashboard, the baseline steps (profile, a lever step, the evaluation),
   the scenario list, the scenario editor (rows closed, then rows opened through Change), the substance check (in the editor), the result page, the compare view, the printed report and
   settings. A control must be on the allowed-actions list below or the test fails (so a later slice cannot add a control without a decision here). After each click the scenarios' op lists
   are compared with what they were: only the editor's Add (one add op for its own list), Remove (one remove op for its own row) and Undo (takes an op out), and an edit of a field the user
   filled in, may change them. Dialogs are answered "no" or cancelled, so a Delete or Set aside cannot run away with the page. */
const CTL_SEL='button,input[type="button"],input[type="submit"],input[type="reset"],input[type="checkbox"],input[type="radio"],a[href],summary,[role="button"],[role="tab"],[data-act]';
const ALLOWED_CTL={
  /* dashboard, header and entity chrome */ 'button:#navDash':'nav','button:#navSettings':'nav','button:#btnNew':'creates an entity, never an op','button:#btnEntBack':'nav','button:#setBack':'nav','act:open':'opens an entity','act:del':'delete, declined in the dialog',
  /* baseline */ 'view:baseline':'nav','view:scenarios':'nav','view:compare':'nav (S8)','step':'baseline step tabs','act:addrow':'baseline row add','act:rmrow':'baseline row remove','act:addsmo':'baseline SMO add','go':'finding link','act:review':'mark a warning reviewed (dialog cancelled)','act:unreview':'reopen a reviewed warning',
  'checkbox:complete':'completeness confirmation','checkbox:row-field':'baseline row checkbox','radio:row-field':'baseline row radio','checkbox:entity-field':'entity profile checkbox','checkbox:?':'unclassified checkbox',
  /* scenario list and editor */ 'act:snew':'New scenario (prompt cancelled)','act:sopen':'open a scenario','act:srename':'rename (prompt cancelled)','act:saside':'set aside or restore','act:sdel':'delete (declined)','act:sback':'nav',
  'act:sadd':'EDITOR ADD: one add op for its own list','act:srem':'EDITOR REMOVE: one remove op for its own row','act:sundo':'EDITOR UNDO: takes an op out','act:schange':'EDITOR CHANGE: opens a row, no op until a value is typed','checkbox:scn-field':'EDITOR CHANGE: a checkbox the user ticks','radio:scq':'substance-check answer, no op','act:scconfirm':'substance-check confirm, no op',
  /* S8 */ 'stab:edit':'scenario page bar: Changes (S8)','stab:result':'scenario page bar: Result (S8)','sprint':'Print report (S8)',
  /* S10 */ 'act:sadopt':'Mark adopted (opens the adopt dialog; adopting writes no op)','act:sexport':'Export (opens the export dialog; writes no op)','act:sreopen':'Reopen as draft (confirmation declined; reopening writes no op)',
  'button:#adoptConfirm':'adopt dialog: Mark adopted','button:#adoptCancel':'adopt dialog: Cancel','input:#adoptAttest':'adopt dialog: attestation checkbox','button:#expDownload':'export dialog: Download','button:#expCancel':'export dialog: Close',
  /* S11 */ 'button:#btnBackup':'Full backup (writes a file, no op)','button:#btnImport':'Import backup (opens the file chooser, no op)','input:#impFile':'Import backup file chooser (no op)','act:snext':'Start next baseline (confirmation declined; a new entity record, never an op)',
  /* settings */ 'set:theme':'theme','set:layout':'layout'};
function ctlKey(el){
  const d=el.dataset, tag=el.tagName.toLowerCase(), type=(el.type||'').toLowerCase();
  if(d.act) return 'act:'+d.act; if(d.view) return 'view:'+d.view; if(d.step) return 'step'; if(d.stab) return 'stab:'+d.stab; if(d.sprint) return 'sprint'; if(d.set) return 'set:'+d.set.split(':')[0]; if(d.go!==undefined) return 'go';
  if(d.complete) return 'checkbox:complete'; if(d.scq) return 'radio:scq'; if(d.sfield!==undefined||d.slist!==undefined) return type+':scn-field'; if(d.list&&d.field) return type+':row-field'; if(d.path) return type+':entity-field';
  if(el.id) return tag+':#'+el.id; return tag+':'+type+(type?'':':?'); }
const ctlList=S=>[...S.D.querySelectorAll(CTL_SEL)];
const opsSnap=S=>S.E('(CUR&&CUR.id===window.__FID)?JSON.stringify(CUR.scenarios.map(function(s){return s.ops;})):null');
const T10_REC=F5(BARE(c=>{ addO(c,{id:'oA',name:'Fictional Owner A',pctEquity:'6',pctVoting:'6'}); addD(c,{id:'dA'}); })); T10_REC.id='scn-t10-fixture'; T10_REC.entity.orgType='';   // a blank type is a warning, so "Mark reviewed" and "Go to it" are on the page
await ta('T10 dynamic, widened: each control of the dashboard, baseline, evaluation, scenario list, editor (rows closed and open), substance check, result, compare, print and settings views is on the allowed list and creates no op except the editor\'s add, change and remove',async()=>{
  const S=await openScnPage(newIdb(),T10_REC); S.w.print=function(){ S.w.__PRINTS=(S.w.__PRINTS||0)+1; }; S.w.__CONFIRM=false;
  S.byId('navScenarios').click(); await newScn(S,'T10 First'); S.D.querySelector('#slist-debts [data-act="sadd"]').click(); await waitFor(()=>S.E('CUR.scenarios[0].ops.length')===1,'a debt op'); S.byId('srow-oA').querySelector('[data-act="srem"]').click(); await waitFor(()=>S.E('CUR.scenarios[0].ops.length')===2,'a remove op');
  S.byId('scnBack').click(); await newScn(S,'T10 Second'); S.byId('scnBack').click(); S.w.__PROMPT=null; const id=S.E('CUR.id');   // from here every prompt is cancelled and every confirmation declined
  S.w.eval('window.__FID=CUR.id;window.__ORIG=JSON.stringify({b:CUR.baseline,e:CUR.entity,s:CUR.scenarios});window.__CALLS=[];["scenarioAddOp","scenarioUpdateOp","scenarioRemoveOp"].forEach(function(n){var f=window[n];window[n]=function(){window.__CALLS.push([n,JSON.stringify(arguments[2])]);return f.apply(this,arguments);};});');
  const reset=()=>S.w.eval('(function(){window.__CALLS=[];if(!(CUR&&CUR.id===window.__FID))return;var o=JSON.parse(window.__ORIG);CUR.baseline=o.b;CUR.entity=o.e;CUR.scenarios=o.s;})()');
  const gotoEnt=async()=>{ const inEnt=S.E('CUR')&&S.E('CUR.id')===id&&!S.byId('entityView').classList.contains('hidden'); if(!inEnt){ await S.E('showDashboard()'); S.cards().find(c=>c.dataset.id===id).querySelector('[data-act="open"]').click(); await waitFor(()=>S.E('CUR')&&S.E('CUR.id')===id&&S.D.getElementById('navScenarios'),'the entity'); } };
  const toList=async()=>{ await gotoEnt(); S.byId('navScenarios').click(); const b=S.D.getElementById('scnBack'); if(b) b.click(); };
  const toEditor=async()=>{ await toList(); S.D.querySelector('#scnList [data-scn]'+':first-child [data-act="sopen"]').click(); await waitFor(()=>S.D.getElementById('scnName'),'editor'); S.byId('scnTabEdit').click(); };
  const VIEWS=[
    ['dashboard',async()=>{ await S.E('showDashboard()'); }],
    ['baseline profile',async()=>{ await gotoEnt(); S.byId('navBaseline').click(); S.byId('step-profile').click(); }],
    ['baseline lever step L2',async()=>{ await gotoEnt(); S.byId('navBaseline').click(); S.byId('step-L2').click(); }],
    ['baseline evaluation',async()=>{ await gotoEnt(); S.byId('navBaseline').click(); S.byId('step-eval').click(); }],
    ['scenario list',toList],
    ['scenario editor, rows closed (changes, substance check)',toEditor],
    ['scenario editor, every row opened through Change',async()=>{ await toEditor(); S.D.querySelectorAll('#scenView [data-act="schange"]').forEach(b=>b.click()); }],
    ['scenario result page',async()=>{ await toEditor(); S.byId('scnTabResult').click(); }],
    ['compare',async()=>{ await gotoEnt(); S.byId('navCompare').click(); }],
    ['printed report',async()=>{ await toEditor(); S.byId('btnPrintResult').click(); }],
    ['settings',async()=>{ await gotoEnt(); S.byId('navSettings').click(); await waitFor(()=>S.D.getElementById('setBack'),'settings'); }]];
  const problems=[], seen={}, counts={}; let clicks=0;
  for(const [name,enter] of VIEWS){
    reset(); await enter(); const n=ctlList(S).length; counts[name]=n; if(n<2) problems.push(name+': only '+n+' controls found');
    for(let i=0;i<n;i++){
      reset(); await enter(); const el=ctlList(S)[i]; if(!el) continue; const key=ctlKey(el); seen[key]=(seen[key]||0)+1;
      if(!ALLOWED_CTL[key]){ problems.push(name+' #'+i+': control not on the allowed list: '+key+' ('+el.outerHTML.slice(0,90)+')'); continue; }
      const before=opsSnap(S); S.w.eval('window.__CALLS=[]'); const rowEl=el.closest('.srow'), list=el.dataset.list||(rowEl?rowEl.dataset.slist:''), row=rowEl?rowEl.dataset.srow:'';
      try{ el.click(); }catch(e){ problems.push(name+' '+key+': click threw '+e.message); } await sleep(8);
      S.w.document.dispatchEvent(new S.w.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true})); await sleep(2);   // S10: Mark adopted, Export and Reopen open dialogs; Escape closes the one the click opened so the next control is found in its place
      const after=opsSnap(S), calls=S.J('window.__CALLS'); const both=before!==null&&after!==null; const changed=both&&before!==after; const cnt=x=>JSON.parse(x).reduce((s,y)=>s+y.length,0), nb=both?cnt(before):0, na=both?cnt(after):0;
      let okc;
      if(!both) okc=calls.length===0;   // no entity open (dashboard, settings): a stale editor button does nothing
      else if(key==='act:sadd') okc=calls.length===1&&both&&calls[0][0]==='scenarioAddOp'&&JSON.stringify(JSON.parse(calls[0][1]))===JSON.stringify({op:'add',list:list})&&(na===nb+1||na===nb);
      else if(key==='act:srem') okc=both&&calls.length===1&&(calls[0][0]==='scenarioAddOp'?JSON.stringify(JSON.parse(calls[0][1]))===JSON.stringify({op:'remove',list:list,rowId:row})&&(na===nb+1||na===nb):na===nb-1);   // na===nb: the row was already gone (the hidden editor shows a stale row), so the change is refused and no op is made
      else if(key==='act:sundo') okc=calls.length<=1&&calls.every(c=>c[0]==='scenarioRemoveOp')&&(!both||na<=nb);
      else if(key==='checkbox:scn-field') okc=calls.length<=1&&calls.every(c=>c[0]==='scenarioAddOp'||c[0]==='scenarioUpdateOp')&&(!both||na<=nb+1);
      else okc=calls.length===0&&!changed;
      if(!okc) problems.push(name+' #'+i+' '+key+': calls '+JSON.stringify(calls)+', ops '+nb+' -> '+na);
      clicks++; } }
  const prints=S.E('window.__PRINTS||0'); const must=['stab:edit','stab:result','sprint','view:compare','view:scenarios','view:baseline','act:sadd','act:srem','act:schange','act:sundo','act:scconfirm','radio:scq','act:snew','act:sopen','act:sback','step'];
  const missing=must.filter(k=>!seen[k]); S.close();
  return (!problems.length&&!missing.length&&clicks>300&&prints>=1)||{problems:problems.slice(0,6),np:problems.length,missing,clicks,counts,prints,unusedAllowed:Object.keys(ALLOWED_CTL).filter(k=>!seen[k])}; },600000);
t('T10 the allowed list names the S8 controls: the scenario page bar tabs, Print report and the Compare navigation',()=>['stab:edit','stab:result','sprint','view:compare'].every(k=>ALLOWED_CTL[k])||'missing');

H('T10 (S8). Nothing in the outcome, tier, result, compare or print text suggests a change');
/* Phrase lint over every new S8 string: class labels and definitions, the Negated sentence, tier labels, the tier notice and vote sentence, tier text for every case of the 7.3 table, the TIER and KMP-04
   rule titles, reasons and messages, the factor texts and statuses, the cost line, the outcome causes, and every S8 page text seen above (result, compare, print). Six phrases of DESIGN.md T10, plus two. */
const SUGGEST8=SUGGEST.concat([/you should/i,/\brecommend/i]);
const lint8=text=>SUGGEST8.filter(r=>r.test(text)).map(String);
t('T10 the phrase lint (S8 list) can fail: it flags each of the eight phrases',()=>{ const s='to make it; would become No; consider removing; you could; instead, ; try this; you should; we recommend'; const hit=lint8(s); return hit.length===8||hit; });
t('T10 every S8 string is free of the suggestion phrases: class labels and definitions, the Negated sentence, tier labels, notices, tier text of every 7.3 case, TIER and KMP-04 rule text and messages, factors, cost line, outcome causes',()=>{
  const all=[]; const C=PR.J('OUTCOME_CLASSES'); Object.values(C).forEach(c=>all.push(c.label,c.definition)); all.push(PR.E('NEGATED_LINE'),PR.E('TIER_NOTICE'),PR.E('TIER_VOTE_NOTE'),PR.E('COST_NO_FIGURE'),PR.E('FACTOR_UNHELD')); PR.J('TIER_LABELS').forEach(x=>all.push(x));
  PR.J('FACTOR_TEXT').forEach(f=>all.push(f.text)); PR.J('RULES.filter(function(r){return /^TIER-|^KMP-04$/.test(r.id);}).map(function(r){return [r.title,r.why,r.ref];})').forEach(x=>all.push(x.join(' ')));
  TIER_CASES.forEach(c=>{ const r=tv(c[1]); all.push(r.tier.text,r.tier.notice,r.tier.voteNote||''); r.factors.forEach(f=>all.push(f.status+' '+f.detail)); });
  [TB_T0,TB_T1,TB_T1R,TB_T2,TB_T3,TB_T4,withC(TB_T4,c=>{ c.entity.proscribedAccess=true; addR(c,{kind:'Veto or consent over decisions',basis:'Governance documents'}); addO(c,{pctEquity:'6',pctVoting:'6',govt:true}); }),BARE(NONUS_SMO)].forEach(m=>tierFind(m,ADD_DEBT_OP).filter(f=>/^(TIER|KMP-04)/.test(f.rule)).forEach(f=>all.push(f.msg)));
  const outs=[o8(BARE(c=>{ c.baseline.complete.L7=false; }),'',SC_NO),o8(BARE(),'',{},{conf:false}),o8(OWNA,RM_OWNA,SC_NO),o8(OWNA,'',SC_NO),o8(BARE(),'S.ops.push({id:"x1",op:"update",list:"owners",rowId:"nope",fields:{name:"Z"}});',SC_NO),o8(OWNA,RM_OWNA,scAns('SC-3'))];
  outs.forEach(r=>{ r.o.causes.forEach(c=>all.push(c.msg)); all.push(r.o.provisionalText,r.o.definition,r.o.label); r.factors.scenario.concat(r.factors.baseline).forEach(f=>all.push(f.status+' '+f.detail)); });
  const hits=all.map(s=>[String(s).slice(0,70),lint8(String(s))]).filter(x=>x[1].length); return (all.length>150&&!hits.length)||{n:all.length,hits}; });
t('T10 static: the string literals of the S8 source (tier, factors, outcome, result, compare and print code) contain none of the suggestion phrases',()=>{
  const a=appJs.indexOf('/* ── slice S8: instrument tier indication'), b=appJs.indexOf('/* LEV-01 runs on the baseline'), c=appJs.indexOf('/* ── result page, comparison and printed report'), d=appJs.indexOf('/* Substance check on the scenario page');
  const src=appJs.slice(a,b)+'\n'+appJs.slice(c,d); const lits=[...src.matchAll(/'((?:[^'\\\n]|\\.)*)'/g)].map(m=>m[1]);
  const hits=lits.map(s=>[s.slice(0,70),lint8(s)]).filter(x=>x[1].length); return (a>0&&b>a&&c>0&&d>c&&lits.length>150&&!hits.length)||{a,b,c,d,n:lits.length,hits}; });
await ta('T10 every S8 page text seen in the run (result, compare and print, in each class) is free of the suggestion phrases',async()=>{
  const hits=S8_TEXT.map(x=>[x[0],lint8(x[1])]).filter(x=>x[1].length); return (S8_TEXT.length>=14&&!hits.length)||{n:S8_TEXT.length,hits}; });
RU.close();


/* ═══════════════ T9 (S9). Reporting panel, REP and ELIG through the evaluation and the pages ═══════════════ */
H('T9. Reporting: each REP rule for a cleared entity only, each ELIG rule for an uncleared one only, REP-08 with every warning, no deadline in days');
const REP_TEXT=[];   // [label, text] for every piece of S9 text seen below: the T10 phrase lint, the no-days check and the agency-name check read it
const rtx=(label,text)=>{ REP_TEXT.push([label,String(text)]); };
const REP_CASES=[['an owner',OWN1],['a 6% owner',OWN6],['a 51% owner',OWN51],['the operating name',SET_OPNAME],['the address',SET_ADDR],['a person',ADD_SMO],['an observer',ADD_OBS],['a foreign observer',ADD_OBS_F],['a debt',ADD_DEBT_OP],['a blank affiliate',ADD_AFF_BLANK],
  ['a foreign parent',ADD_PARENT_F],['a U.S. parent',ADD_PARENT_US],['a right',ADD_RIGHT],['the board seats',SET_SEATS],['nothing',''],['a U.S. subsidiary',ADD_AFF_US],['two foreign owners',OWN1+FOR_OWN('B','1')]];
const seenRep={cl:new Set(),un:new Set()};
const T9=REP_CASES.map(([lab,pre])=>({lab,cl:repFind(BARE(),pre),un:repFind(BARE(UNCL),pre),np:repFind(BARE(c=>{ c.entity.clearance='uncleared'; c.entity.inProcess=false; }),pre),unset:repFind(BARE(c=>{ c.entity.clearance=''; }),pre)}));
T9.forEach(x=>{ x.cl.concat(x.un).forEach(f=>{ rtx('finding '+f.rule+' ('+x.lab+')',f.title+' '+f.msg); }); x.cl.forEach(f=>seenRep.cl.add(f.rule)); x.un.forEach(f=>seenRep.un.add(f.rule)); });
t('T9 cleared: every scenario gives only REP findings, never an ELIG finding',()=>{ const bad=T9.filter(x=>x.cl.some(f=>!/^REP-/.test(f.rule))).map(x=>x.lab); return !bad.length||bad; });
t('T9 uncleared (in process): every scenario gives only ELIG findings, never a REP finding',()=>{ const bad=T9.filter(x=>x.un.some(f=>!/^ELIG-/.test(f.rule))).map(x=>x.lab); return !bad.length||bad; });
t('T9 an uncleared entity not in process, and an entity with no clearance status, get neither REP nor ELIG findings in any scenario',()=>{ const bad=T9.filter(x=>x.np.length||x.unset.length).map(x=>x.lab); return !bad.length||bad; });
t('T9 the cases are not vacuous: REP-01 to REP-08 (REP-05 included) and ELIG-01 and ELIG-02 each fire in at least one case',()=>{ const miss=['REP-01','REP-02','REP-03','REP-04','REP-05','REP-06','REP-07','REP-08'].filter(i=>!seenRep.cl.has(i)).concat(['ELIG-01','ELIG-02'].filter(i=>!seenRep.un.has(i))); return !miss.length||miss; });
t('T9 REP-08 accompanies every scenario in which any of REP-01 to REP-07 fires, and appears in none where none does',()=>{
  const bad=T9.filter(x=>{ const w=x.cl.some(f=>/^REP-0[1-7]$/.test(f.rule)), n=x.cl.some(f=>f.rule==='REP-08'); return w!==n; }).map(x=>x.lab); return !bad.length||bad; });
t('T9 REP-08 never appears for an uncleared entity',()=>!T9.some(x=>x.un.some(f=>f.rule==='REP-08'))||'appeared');
const SINK=c=>{ c.entity.isSubcontractor=true; c.entity.existingMitigation='Voting trust'; c.entity.publiclyTraded='Yes'; c.entity.highestCleared=false; };
const sinkF=repFind(BARE(SINK),OWN51+SET_OPNAME+ADD_SMO+ADD_PARENT_F);
sinkF.forEach(f=>{ rtx('finding '+f.rule+' (all conditions)',f.title+' '+f.msg); });
t('T9 a scenario that meets every condition fires REP-01 to REP-04 and REP-06 to REP-13, each as its own rule (REP-05 fires only when no answer changes)',()=>{ const ids=new Set(sinkF.map(f=>f.rule)); const want=['REP-01','REP-02','REP-03','REP-04','REP-06','REP-07','REP-08','REP-09','REP-10','REP-11','REP-12','REP-13']; const miss=want.filter(i=>!ids.has(i)); return (!miss.length&&!ids.has('REP-05')&&![...ids].some(i=>/^ELIG/.test(i)))||{miss,ids:[...ids]}; });
const sinkU=repFind(BARE(c=>{ UNCL(c); SINK(c); }),OWN51+SET_OPNAME+ADD_SMO+ADD_PARENT_F);
t('T9 the same scenario for an uncleared entity gives ELIG-01 and ELIG-02 and no REP finding',()=>{ const ids=sinkU.map(f=>f.rule).sort(); return JSON.stringify(ids)==='["ELIG-01","ELIG-02"]'||ids; });
sinkU.forEach(f=>rtx('finding '+f.rule+' (all conditions, uncleared)',f.title+' '+f.msg));
t('T9 every REP and ELIG rule was seen firing in this section (so every message template is covered by the checks below)',()=>{ const seen=new Set(sinkF.concat(sinkU).map(f=>f.rule)); T9.forEach(x=>x.cl.concat(x.un).forEach(f=>seen.add(f.rule))); const miss=RT.filter(r=>/^(REP|ELIG)-/.test(r.id)&&!seen.has(r.id)).map(r=>r.id); return !miss.length||miss; });

/* OD-2 (a): any SF 328 answer change is REP-04; a change in FOCI facts with no answer change is REP-05 */
const OD2=(mut,pre)=>scx(mut,(pre||'')+'var ev=evaluateScenario(R,S);var n=ITEM_KEYS.filter(function(k){var b=ev.baseline.items[k].answer,s=ev.evaluation.items[k].answer;return b!=="undetermined"&&s!=="undetermined"&&b!==s;});return {n:n,r4:ev.findings.filter(function(f){return f.rule==="REP-04";}).map(function(f){return f.key;}),r5:ev.findings.filter(function(f){return f.rule==="REP-05";}).length};');
const OD2_CASES=[['a 6% owner',BARE(),OWN6],['a 51% owner',BARE(),OWN51],['a debt',BARE(),ADD_DEBT_OP],['a foreign parent',BARE(),ADD_PARENT_F],['a non-U.S. senior management official',BARE(),addOp('people',{name:'Foreign SMO',citizenship:'Freedonia',roles:{smo:true}})],['a foreign arrangement',BARE(),addOp('arrangements',{party:'Fictional Partner',country:'Freedonia',pctIncome:'2'})],['an other factor',BARE(),addOp('otherFactors',{party:'Fictional Party',country:'Ruritania'})],
  ['the 6% baseline owner removed (Yes to No)',BASE_OWN6,'AO({op:"remove",list:"owners",rowId:"ob1"});'],['a 1% owner (no answer changes)',BARE(),OWN1],['a foreign right (no answer changes)',BARE(),ADD_RIGHT],['a blank affiliate (Undetermined, not a change)',BARE(),ADD_AFF_BLANK],['the operating name',BARE(),SET_OPNAME],['no change',BARE(),'']];
t('T9 OD-2 (a): for every case the REP-04 findings are exactly the items whose Yes or No answer changed, and REP-05 fires (once) only when none changed and a foreign row changed',()=>{
  const bad=[]; OD2_CASES.forEach(([lab,mut,pre])=>{ const r=OD2(mut,pre); const want5=(!r.n.length&&/1% owner|foreign right|blank affiliate/.test(lab))?1:0;
    if(JSON.stringify(r.r4.map(k=>k.split('|')[1]).sort())!==JSON.stringify(r.n.slice().sort())||r.r5!==want5) bad.push({lab,r}); }); return !bad.length||bad; });
t('T9 OD-2 (a): at least seven cases change an answer and at least three are a fact change without an answer change (so the check above is not vacuous)',()=>{ const a=OD2_CASES.filter(c=>OD2(c[1],c[2]).n.length>0).length, b=OD2_CASES.filter(c=>{ const r=OD2(c[1],c[2]); return !r.n.length&&r.r5===1; }).length; return (a>=7&&b>=3)||{a,b}; });
t('T9 OD-2 (a): the REP-04 and REP-05 text uses no ISL number and says no definition of "material" was found',()=>{ const f=repFind(BARE(),OWN6).find(x=>x.rule==='REP-04'), g=repFind(BARE(),OWN1).find(x=>x.rule==='REP-05'); return (f&&g&&/No current definition of "material" was found/.test(f.msg)&&/no current definition of a material change was found/.test(g.msg)&&!/ISL|2009/.test(f.msg+g.msg))||{f,g}; });

/* helpers directly: repCtx, repAnswerChanges, reportingOf, reportingHtml */
const RECJ=JSON.stringify(JSON.stringify(scRec(BARE())));
t('T9 repCtx returns null without a scenario, without scenario ops, or without a baseline record; with all three it reads the items and tiers the evaluation supplies',()=>{
  const r=PR.J('(function(){var R=normalizeRecord(JSON.parse('+RECJ+'));var S=createScenario(R,"x");var ctx={record:R,scenario:S,items:{SENT:1},baselineEval:{items:{BSENT:2},tier:{lowN:0}},tier:{lowN:3}};var c=repCtx(R,ctx);var u=JSON.parse(JSON.stringify(R));u.entity.clearance="uncleared";return {items:c.items,bitems:c.bitems,tier:c.tier,btier:c.btier,cl:c.cleared,unc:c.uncleared,n0:repCtx(R,null)===null,n1:repCtx(R,{record:R})===null,n2:repCtx(R,{scenario:{},record:R})===null,n3:repCtx(R,{scenario:S,record:{}})===null,n4:repCtx(R,{scenario:S})===null,u:repCtx(u,ctx).uncleared,uc:repCtx(u,ctx).cleared};})()');
  return (JSON.stringify(r.items)==='{"SENT":1}'&&JSON.stringify(r.bitems)==='{"BSENT":2}'&&r.tier.lowN===3&&r.btier.lowN===0&&r.cl===true&&r.unc===false&&r.n0&&r.n1&&r.n2&&r.n3&&r.n4&&r.u===true&&r.uc===false)||r; });
t('T9 static: evaluate hands the items it computed to the rules in the scenario context',()=>/vctx=\(ctx&&ctx\.scenario\)\?Object\.assign\(\{\},ctx,\{tier:tier,facts:facts,items:items\}\):ctx/.test(appJs)||'ctx does not carry items');
const KEYS=PR.J('ITEM_KEYS');
const itemsOfAns=m=>{ const o={}; KEYS.forEach(k=>{ o[k]={answer:m[k]||'no',label:'Label '+k}; }); return o; };
t('T9 repAnswerChanges: a Yes/No change in either direction is listed with its label, from and to; Undetermined on either side, and equal answers, are not',()=>{
  const r=PR.J('repAnswerChanges({bitems:'+JSON.stringify(itemsOfAns({1:'yes',2:'no',3:'undetermined',4:'no',5:'undetermined',6:'yes'}))+',items:'+JSON.stringify(itemsOfAns({1:'no',2:'yes',3:'yes',4:'undetermined',5:'undetermined',6:'yes'}))+'})');
  return (JSON.stringify(r)===JSON.stringify([{key:'1',label:'Label 1',from:'yes',to:'no'},{key:'2',label:'Label 2',from:'no',to:'yes'}]))||r; });
const fakeRes=(cl,ids)=>'{evaluation:{applied:{state:{entity:{clearance:'+JSON.stringify(cl)+'}}},evaluation:{findings:'+JSON.stringify(ids.map(i=>({rule:i,sev:/^REP-0[1-7]/.test(i)?'warn':'info',title:'T '+i,msg:'M '+i,ref:'R '+i})))+'}}}';
t('T9 reportingOf: reads the entity clearance of the scenario state; splits REP and ELIG findings and ignores every other rule',()=>{
  const a=PR.J('reportingOf('+fakeRes('cleared',['REP-01','ELIG-01','TIER-01','ENT-02'])+')'), b=PR.J('reportingOf('+fakeRes('uncleared',['REP-01','ELIG-01'])+')'), c=PR.J('reportingOf('+fakeRes('',['REP-01'])+')'), d=PR.J('reportingOf('+fakeRes('other',[])+')');
  return (a.clearance==='cleared'&&a.rep.length===1&&a.elig.length===1&&b.clearance==='uncleared'&&c.clearance==='unset'&&d.clearance==='unset')||{a,b,c,d}; });
t('T9 reportingHtml for an entity with no clearance status shows neither warnings nor notes nor a "none" line, and says the status is not set',()=>{
  const h=PR.E('reportingHtml('+fakeRes('',['REP-01','ELIG-01'])+',"res")'); return (/data-clearance="unset"/.test(h)&&/Clearance status is not set/.test(h)&&!/data-rule=/.test(h)&&!/data-reporting-none/.test(h)&&/id="resReportingGlossary"/.test(h))||h; });
t('T9 reportingHtml for an uncleared entity lists ELIG findings only, for a cleared entity REP findings only',()=>{
  const a=PR.E('reportingHtml('+fakeRes('uncleared',['REP-01','ELIG-01'])+',"prt")'), b=PR.E('reportingHtml('+fakeRes('cleared',['REP-01','ELIG-01'])+',"prt")');
  return (/data-rule="ELIG-01"/.test(a)&&!/data-rule="REP-/.test(a)&&/data-rule="REP-01"/.test(b)&&!/data-rule="ELIG/.test(b)&&/id="prtReporting"/.test(a)&&/id="prtReportingIntro"/.test(b))||{a,b}; });

/* the pages */
const GLOSS_TASK='Names in the sources: 32 CFR Part 117 says "CSA" [S03]; DoDM 5220.32 Volume 2 says "DSS" [S05]; SF 328 REV. 7/2026 names the Department of War [S01]. This tool says "DCSA".';
const REP_UI=mut=>{ const c=F5(BARE(mut)); c.id='scn-rep-ui-'+(++ROWN); return c; };
async function repPage(mut,ops,printToo){
  const S=await openScnPage(newIdb(),REP_UI(mut)); S.w.print=function(){}; S.byId('navScenarios').click(); await newScn(S,'Reporting scenario');
  if(ops) S.w.eval('(function(){var R=CUR,S=R.scenarios[0];var AO=function(sp){return scenarioAddOp(R,S.id,sp);};'+ops+'})()');
  S.E('renderScenarios()'); S.byId('scnTabResult').click(); if(printToo) S.byId('btnPrintResult').click(); return S; }
const panelRules=(S,id)=>[...S.D.querySelectorAll('#'+id+' [data-rule]')].map(e=>e.dataset.rule);
const panelText=(S,id)=>{ const e=S.byId(id).cloneNode(true); const g=e.querySelector('[id$="ReportingGlossary"]'); if(g) g.remove(); return e.textContent; };
let RP, RPN, RPU, PRINT_COUNT=null;
await ta('T9 page, cleared: the Reporting section on the result page shows REP findings only, REP-08 with them, the clearance statement and the glossary line',async()=>{
  RP=await repPage(SINK,OWN51+SET_OPNAME+ADD_SMO+ADD_PARENT_F,true);
  const want=RP.J('(function(){var rp=reportingOf(scenarioResult(CUR,CUR.scenarios[0]));return rp.rep.map(function(x){return x.rule;});})()'); const got=panelRules(RP,'resReporting');
  const el=RP.byId('resReporting'); const sevOk=[...el.querySelectorAll('[data-rule]')].every(e=>e.classList.contains(/^REP-0[1-7]$/.test(e.dataset.rule)?'warn':'info'));
  rtx('result panel cleared',panelText(RP,'resReporting')); rtx('result intro cleared',RP.byId('resReportingIntro').textContent);
  const ok=el.dataset.clearance==='cleared'&&JSON.stringify(got)===JSON.stringify(want)&&got.length>=10&&got.includes('REP-08')&&!got.some(r=>/^ELIG/.test(r))&&sevOk&&/^This entity is cleared\./.test(RP.byId('resReportingIntro').textContent)&&!el.querySelector('[data-reporting-none]');
  return ok||{got,want,sevOk}; });
await ta('T9 page, cleared: the printed report carries the same Reporting section (same findings, intro and glossary line)',async()=>{
  const a=panelRules(RP,'resReporting'), b=panelRules(RP,'prtReporting'); rtx('print panel cleared',panelText(RP,'prtReporting')); rtx('print intro cleared',RP.byId('prtReportingIntro').textContent);
  return (JSON.stringify(a)===JSON.stringify(b)&&a.length>=10&&RP.byId('prtReporting').dataset.clearance==='cleared'&&RP.byId('prtReportingIntro').textContent===RP.byId('resReportingIntro').textContent&&[...RP.D.querySelectorAll('#printArea h2')].some(h=>h.textContent==='Reporting'))||{a,b}; });
await ta('T9 agency naming (OD-12): the glossary line is verbatim on the result page, the printed report and the About card, and equals the constant',async()=>{
  const a=RP.byId('resReportingGlossary').textContent, b=RP.byId('prtReportingGlossary').textContent; const AB=await openPage(newIdb()); AB.byId('navSettings').click(); await waitFor(()=>AB.D.getElementById('aboutGlossary'),'the About card'); const c=AB.byId('aboutGlossary').textContent; AB.close();
  rtx('glossary',c); return (a===GLOSS_TASK&&b===GLOSS_TASK&&c===GLOSS_TASK&&RP.E('AGENCY_GLOSSARY')===GLOSS_TASK)||{a,b,c}; });
await ta('T9 agency naming (OD-12): user text outside the glossary line names DCSA, never "CSA", "DSS" or the Department of War (panel, intro, titles and messages, result and print)',async()=>{
  const txts=[panelText(RP,'resReporting'),panelText(RP,'prtReporting'),...REP_TEXT.filter(x=>/^finding /.test(x[0])).map(x=>x[1])]; const bad=txts.map(s=>s.match(/\bCSA\b|\bDSS\b|Department of War/)).filter(Boolean).map(m=>m[0]);
  const dcsa=['REP-03','REP-04','REP-08','REP-12'].every(id=>(sinkF.find(f=>f.rule===id)||{msg:''}).msg.includes('DCSA'));
  return (!bad.length&&dcsa&&txts.every(s=>s.length>20))||{bad,dcsa}; });
await ta('T9 page: REP and ELIG findings are in the Reporting section only; the cross-check list and its counts leave them out, as TIER findings (the printed counts too)',async()=>{
  RP.byId('navScenarios').click(); const bk=RP.D.getElementById('scnBack'); if(bk) bk.click(); RP.D.querySelector('#scnList [data-act="sopen"]').click(); await waitFor(()=>RP.D.getElementById('scnName'),'editor'); RP.byId('scnTabResult').click(); RP.byId('btnPrintResult').click();
  const outside=[...RP.D.querySelectorAll('#scnResult [data-rule]')].filter(e=>!RP.byId('resReporting').contains(e)&&!RP.byId('resTier').contains(e)).map(e=>e.dataset.rule);
  const outsideP=[...RP.D.querySelectorAll('#printArea [data-rule]')].filter(e=>!RP.byId('prtReporting').contains(e)&&!RP.byId('prtTier').contains(e)).map(e=>e.dataset.rule);
  const k=RP.J('(function(){var all=scenarioResult(CUR,CUR.scenarios[0]).evaluation.evaluation.findings;var x=all.filter(function(f){return !/^(TIER|REP|ELIG)-/.test(f.rule);});var d=document.createElement("div");d.innerHTML=countChips(tally(x));return {a:tally(all),b:tally(x),chips:d.textContent,line:plural(tally(x).errors,"open error")+", "+plural(tally(x).warnings,"open warning")+", "+tally(x).reviewed+" reviewed."};})()');
  const chips=RP.D.querySelector('#scnResult .counts').textContent.replace(/\s*\d+ notes?$/,''), pline=[...RP.D.querySelectorAll('#printArea p')].map(p=>p.textContent).find(x=>/open error/.test(x));
  PRINT_COUNT={pline,want:k.line,a:k.a,b:k.b};
  return (!outside.some(r=>/^(REP|ELIG)-/.test(r))&&!outsideP.some(r=>/^(REP|ELIG)-/.test(r))&&k.a.warnings>k.b.warnings&&chips===k.chips)||{outside,outsideP,a:k.a,b:k.b,chips,expectChips:k.chips}; });
t('T9 page: the printed report\'s "open errors, open warnings" line counts the same findings as the result page (REP, ELIG and TIER findings left out)',()=>(PRINT_COUNT&&PRINT_COUNT.pline===PRINT_COUNT.want)||PRINT_COUNT);
RP.close();
await ta('T9 page, cleared, nothing changed: the section says none of the rules fires and that this is not a statement that no report is due; no REP-08',async()=>{
  RPN=await repPage(null,''); const el=RPN.byId('resReporting'); const n=el.querySelector('[data-reporting-none]'); rtx('result panel none',panelText(RPN,'resReporting'));
  const ok=el.dataset.clearance==='cleared'&&!!n&&n.textContent==='None of this tool\'s reporting rules fires for the changes entered. That is not a statement that no report is due.'&&!el.querySelector('[data-rule]'); RPN.close(); return ok||(n&&n.textContent); });
await ta('T9 page, uncleared in process: the section shows ELIG-01 and ELIG-02 only, says reporting duties are not shown, and no REP finding or REP-08 appears',async()=>{
  RPU=await repPage(UNCL,OWN6,true); const got=panelRules(RPU,'resReporting'), gp=panelRules(RPU,'prtReporting'); rtx('result panel uncleared',panelText(RPU,'resReporting')); rtx('print panel uncleared',panelText(RPU,'prtReporting')); rtx('result intro uncleared',RPU.byId('resReportingIntro').textContent);
  const ok=RPU.byId('resReporting').dataset.clearance==='uncleared'&&JSON.stringify(got)==='["ELIG-01","ELIG-02"]'&&JSON.stringify(gp)==='["ELIG-01","ELIG-02"]'&&/not cleared/.test(RPU.byId('resReportingIntro').textContent)&&/not shown/.test(RPU.byId('resReportingIntro').textContent)&&RPU.byId('resReportingGlossary').textContent===GLOSS_TASK&&RPU.byId('prtReportingGlossary').textContent===GLOSS_TASK;
  RPU.close(); return ok||{got,gp}; });
await ta('T9 page, uncleared with no ELIG note: the section says none applies (not the reporting sentence)',async()=>{
  const S=await repPage(UNCL,OWN1); const n=S.byId('resReporting').querySelector('[data-reporting-none]'); rtx('result panel uncleared none',panelText(S,'resReporting')); const ok=!!n&&n.textContent==='None of this tool\'s eligibility notes applies to the changes entered.'&&!S.byId('resReporting').querySelector('[data-rule]'); S.close(); return ok||(n&&n.textContent); });
await ta('T9 page, no clearance status: the section says the status is not set; no finding, no "none" line; the glossary line is still shown',async()=>{
  const S=await repPage(c=>{ c.entity.clearance=''; },OWN51,true); const el=S.byId('resReporting'); rtx('result panel unset',panelText(S,'resReporting')); rtx('print panel unset',panelText(S,'prtReporting'));
  const ok=el.dataset.clearance==='unset'&&/Clearance status is not set/.test(S.byId('resReportingIntro').textContent)&&!el.querySelector('[data-rule]')&&!el.querySelector('[data-reporting-none]')&&S.byId('resReportingGlossary').textContent===GLOSS_TASK&&S.byId('prtReporting').dataset.clearance==='unset'; S.close(); return ok; });
await ta('T9 escaping: hostile names in the scenario render as text in the Reporting section of the result page and the printed report, and never run',async()=>{
  const ops='AO({op:"add",list:"owners",fields:{name:'+JSON.stringify(HOSTILE)+',country:"Ruritania",pctEquity:"1",pctVoting:"1"}});AO({op:"set",path:"entity.operatingName",value:'+JSON.stringify(HOSTILE)+'});AO({op:"add",list:"people",fields:{name:'+JSON.stringify(HOSTILE)+',citizenship:"US",roles:{smo:true}}});AO({op:"add",list:"parents",fields:{name:'+JSON.stringify(HOSTILE)+',country:"Ruritania",pctOfEntity:"60"}});';
  const S=await repPage(null,ops,true); const rp=panelText(S,'resReporting'), pp=panelText(S,'prtReporting'); const n1=S.D.querySelectorAll('#resReporting img,#resReporting script').length, n2=S.D.querySelectorAll('#prtReporting img,#prtReporting script').length; const pwn=S.w.__pwn;
  const cnt=(rp.match(/<img src=x/g)||[]).length; S.close();
  return (n1===0&&n2===0&&rp.includes(HOSTILE)&&pp.includes(HOSTILE)&&cnt>=3&&pwn===undefined)||{n1,n2,cnt,pwn}; });

/* the cost line, shared with the baseline evaluation page, and the plural helper */
t('T9 plural: a word ending in a consonant and y takes "ies", a vowel and y takes "s", and one is singular',()=>{ const a=PR.J('[plural(2,"entry"),plural(1,"entry"),plural(0,"entry"),plural(2,"day"),plural(1,"day"),plural(3,"more cause"),plural(2,"warning"),plural(2,"foreign row")]'); return JSON.stringify(a)==='["2 entries","1 entry","0 entries","2 days","1 day","3 more causes","2 warnings","2 foreign rows"]'||a; });
t('T9 the cost note counts dropped entries with the plural helper ("2 cost entries dropped"; one entry reads "entry")',()=>{ const a=cs([{instrument:'T1',figure:'x'},null]), b=cs([{instrument:'T1',figure:'x'}]); return (/^2 cost entries dropped/.test(a.note)&&/^1 cost entry dropped/.test(b.note))||{a:a.note,b:b.note}; });
t('T9 static: the baseline evaluation page and the cost line of the result page build the cost block with the one shared helper costBlockHtml',()=>/costBlockHtml\(costSlot\(\),'evalCost'\)/.test(appJs)&&/function costHtml\(res,pre\)\{ return costBlockHtml\(res\.cost,pre\+'Cost'\); \}/.test(appJs)||'not shared');
t('T9 costBlockHtml: cited entries show with their citation and without the no-figure line; an empty slot shows TIER-11 text; markup is escaped; the note shows',()=>{
  const a=PR.E('costBlockHtml(costSlot('+JSON.stringify([CE({figure:'<b>bold</b>'})])+'),"xCost")'), b=PR.E('costBlockHtml(costSlot([]),"yCost")'), c=PR.E('costBlockHtml(costSlot('+JSON.stringify([CE(),null,null])+'),"zCost")');
  return (/id="xCost"/.test(a)&&/data-cost="1"/.test(a)&&/S99, A fictional source, 2026-01-01, p\. 1/.test(a)&&!/<b>bold/.test(a)&&/&lt;b&gt;bold/.test(a)&&!/TIER-11/.test(a)&&/id="yCost"/.test(b)&&/data-rule="TIER-11"/.test(b)&&/No cost figure is shown/.test(b)&&/2 cost entries dropped/.test(c))||{a,b,c}; });
await ta('T9 baseline evaluation page: an empty slot shows TIER-11 text; a fully cited entry in the slot shows with its citation in place of it (a separate page; the shipped slot is untouched)',async()=>{
  const S=await openScnPage(newIdb(),REP_UI()); S.byId('navBaseline').click(); S.byId('step-eval').click(); const e0=S.byId('evalCost'); const empty=!!e0.querySelector('[data-rule="TIER-11"]')&&/No cost figure is shown/.test(e0.textContent)&&!e0.querySelector('[data-cost]');
  S.E('COST_INDICATIONS.push({instrument:"T1",figure:"A fictional figure",source:{id:"S99",title:"A fictional source",date:"2026-01-01",pinpoint:"p. 1"}})'); S.byId('step-profile').click(); S.byId('step-eval').click();
  const e1=S.byId('evalCost'); const c=e1.textContent; const cited=!!e1.querySelector('[data-cost="1"]')&&/A fictional figure/.test(c)&&/S99/.test(c)&&/A fictional source/.test(c)&&/2026-01-01/.test(c)&&/p\. 1/.test(c)&&!e1.querySelector('[data-rule="TIER-11"]')&&!/No cost figure is shown/.test(c);
  S.E('COST_INDICATIONS.push({instrument:"T2",figure:"Uncited"})'); S.byId('step-profile').click(); S.byId('step-eval').click(); const e2=S.byId('evalCost').textContent; const dropped=/1 cost entry dropped/.test(e2)&&!/Uncited/.test(e2);
  S.close(); return (empty&&cited&&dropped)||{empty,cited,dropped,c:c.slice(0,200)}; });

/* phrase and number lint over every S9 string */
const NODAYS=/\d+\s*[-‐-― ]?\s*(business\s+|calendar\s+|working\s+)?days?\b/i, ISL=/\bISL\b|2009-03/i;
t('T9 the no-days lint can fail: it flags "30 days", "5 business days", "10 calendar day", "1 day" and "60-day"; "no number of days" and "daily" pass',()=>{ const hit=['within 30 days','5 business days','10 calendar day','1 day','a 60-day window','15  Days'].every(s=>NODAYS.test(s)), pass=!['Part 117 states no number of days','daily report','7(c)(10)'].some(s=>NODAYS.test(s)); return (hit&&pass)||{hit,pass}; });
const SUGGEST9=SUGGEST.concat([/you should/i,/\bwe recommend/i,/\bI recommend/i]);   // not a bare "recommend": REP-12 quotes the source, where the CSA may recommend a CFIUS investigation
const lint9=text=>SUGGEST9.filter(r=>r.test(text)).map(String);
const REP_RULES=RT.filter(r=>/^(REP|ELIG)-/.test(r.id));
const repRuleTexts=()=>{ const all=[]; REP_RULES.forEach(r=>all.push([r.id+' title',r.title],[r.id+' why',r.why],[r.id+' ref',r.ref])); return all.concat(REP_TEXT); };
t('T9 no reporting text carries a number followed by "day": rule titles, reasons and references, every message, the panel intro and the rendered panels on the result and print pages',()=>{
  const all=repRuleTexts(); const bad=all.filter(x=>NODAYS.test(x[1])).map(x=>x[0]); return (REP_RULES.length===15&&all.length>100&&!bad.length)||{n:all.length,bad}; });
t('T9 no reporting text mentions ISL 2009-03 (OD-2 (a) uses no ISL numbers), and no REP or ELIG rule cites it',()=>{
  const all=repRuleTexts(); const bad=all.filter(x=>ISL.test(x[1])).map(x=>x[0]);
  const src=appJs.indexOf('/* ── Reporting warnings'), end=appJs.indexOf('/* ── SF 328 items and the evaluation'); const lits=[...appJs.slice(src,end).matchAll(/'((?:[^'\\\n]|\\.)*)'/g)].map(m=>m[1]).filter(s=>ISL.test(s));
  return (src>0&&end>src&&!bad.length&&!lits.length)||{bad,lits}; });
t('T9 REP-08 says Part 117 states no number of days (the title and the reason)',()=>{ const r=REP_RULES.find(x=>x.id==='REP-08'); return (/No deadline in days is stated/.test(r.title)&&/states no number of days/.test(r.why))||r; });

H('T10 (S9). Nothing in the reporting text suggests a change');
t('T10 (S9) every reporting string is free of the suggestion phrases: REP and ELIG titles, reasons and references, every message seen, the panel intros, the "none" lines, the glossary and the rendered panels',()=>{
  const all=repRuleTexts(); PR.J('[AGENCY_GLOSSARY,A_REP,A_ELIG]').forEach(s=>all.push(['const',s]));
  const hits=all.map(x=>[x[0],lint9(x[1])]).filter(x=>x[1].length); return (all.length>100&&!hits.length)||{n:all.length,hits}; });
t('T10 (S9) static: the string literals of the S9 source (the REP and ELIG rules, reportingOf, the agency glossary and the Reporting panel) contain none of the suggestion phrases',()=>{
  const a=appJs.indexOf('/* ── Reporting warnings'), b=appJs.indexOf('/* ── SF 328 items and the evaluation'), c=appJs.indexOf('/* Agency names (OD-12'), d=appJs.indexOf('function resFindingsHtml');
  const src=appJs.slice(a,b)+'\n'+appJs.slice(c,d); const lits=[...src.matchAll(/'((?:[^'\\\n]|\\.)*)'/g)].map(m=>m[1]);
  const hits=lits.map(s=>[s.slice(0,70),lint9(s)]).filter(x=>x[1].length); return (a>0&&b>a&&c>0&&d>c&&lits.length>100&&!hits.length)||{a,b,c,d,n:lits.length,hits}; });
t('T10 (S9) the page texts seen in this section (result and print, cleared, uncleared and unset) are free of the suggestion phrases',()=>{ const hits=REP_TEXT.map(x=>[x[0],lint9(x[1])]).filter(x=>x[1].length); return (REP_TEXT.length>=60&&!hits.length)||{n:REP_TEXT.length,hits}; });

/* ═══════════════ T11 (S10). Adoption, snapshot, reopen and export ═══════════════ */
/* DESIGN.md 2.7, 9, 10 and 14 (T8, T11). The functions are driven in the page (adoptionRefusals, adoptScenario, reopenScenario, exportRefusals, exportScenario); the dialogs through real events.
   Fictional data throughout. A scenario is adopted through adoptScenario() unless a case is about a tampered or loaded record, in which case the adopted record is changed afterwards, as a
   damaged or hand-edited file would be: exportScenario() must refuse it on its own, reading only the adoption and its snapshot. */
H('T11. Adoption: the refusals name their reasons (adoptionRefusals, adoptScenario)');
const DESIGN_ATTEST=(DESIGN_MD.match(/^> (I attest that[^\r\n]*)$/m)||[])[1];
t('T11 DESIGN.md 2.7 holds the attestation text (parsed for the checks below)',()=>(typeof DESIGN_ATTEST==='string'&&/^I attest that every change in this scenario has taken effect/.test(DESIGN_ATTEST)&&/DCSA decides whether the entity is under FOCI\.$/.test(DESIGN_ATTEST))||DESIGN_ATTEST);
const RICH_MUT=c=>{
  Object.assign(c.entity,{address:'1 Example Way',natureOfBusiness:'Fictional widgets',fyEnd:'December 31',orgType:'Corporation',publiclyTraded:'Yes',clearance:'cleared',highestCleared:false,lastSf328Date:'2025-06-30'});
  const B=c.baseline;
  B.owners=[{id:'o1',name:'Alpine Fictional Holdings',kind:'Company',country:'Ruritania',pctEquity:'40',pctVoting:'20',indirect:true},
    {id:'o2',name:'Birch Sample Fund',kind:'Fund',country:'United States',foreignControlled:true,controlledBy:'Birch Controller GmbH',controllerCountry:'Freedonia',pctEquity:'30',pctVoting:'10'}];
  B.parents=[{id:'pa1',name:'Northwind Fictional Parent',level:'Immediate',country:'Ruritania',pctOfEntity:'60'},
    {id:'pa2',name:'Summit Fictional State Holdings',level:'Ultimate',country:'Freedonia',govt:true,pctOfEntity:'5'}];
  B.rights=[{id:'rt1',holder:'Alpine Fictional Holdings',country:'Ruritania',kind:'Veto or consent over decisions',basis:'Debt covenant',decisions:'annual budget',acts:'Only with consent of others',consentForeign:true},
    {id:'rt2',holder:'Oak Sample Lender',country:'Freedonia',kind:'Elect or appoint directors',basis:'Informal or oral understanding',seats:'1',acts:'Alone'},
    {id:'rt3',holder:'Alpine Fictional Holdings',country:'Ruritania',kind:'Observer or attendance right',basis:'Governance documents'},
    {id:'rt4',holder:'Pine Sample Partners',country:'Freedonia',kind:'Information right',basis:'Contract, side letter or investor rights'}];
  B.people=[{id:'p1',name:'Pat Example',title:'President',citizenship:'US',residesUS:'Yes',roles:{officer:true,smo:true}},
    {id:'p2',name:'Quinn Sample',title:'Security Officer',citizenship:'US',residesUS:'Yes',roles:{fso:true,itpso:true}},
    {id:'p3',name:'Lena Sample',title:'Director',citizenship:'Freedonia',immigration:'Work visa',clearance:'Excluded from classified access',residesUS:'Yes',roles:{director:true}},
    {id:'p4',name:'Lee Sample',title:'Vice President',citizenship:'US',residesUS:'Yes',clearance:'Cleared (personnel security clearance)',roles:{officer:true,manager:true},foreignRole:'Director of a foreign subsidiary',foreignRoleParty:'Beta GmbH',foreignAddress:'1 Example Strasse',foreignRoleCountry:'Freedonia'},
    {id:'p5',name:'Obie Observer',title:'Observer',citizenship:'US',residesUS:'Yes',roles:{observer:true},foreignRole:'Adviser to a foreign fund',foreignRoleParty:'Gamma Fund'},
    {id:'p6',name:'Rae Report',title:'Manager',citizenship:'US',residesUS:'Yes',roles:{manager:true},reportsToForeign:true,reportsToParty:'Alpine Fictional Holdings'}];
  B.affiliates=[{id:'af1',name:'Sub One',relation:'Subsidiary',country:'US',cleared:true,cage:'3DEF4',pctOwned:'100'},
    {id:'af2',name:'Foreign Sub',relation:'Subsidiary',country:'Freedonia',pctOwned:'100',address:'3 Example Road',cleared:false},
    {id:'af3',name:'Venture JV',relation:'Joint venture',country:'Freedonia',pctOwned:'25',address:'4 Example Road',purpose:'Example venture',controlling:'Partner Co',techShare:true}];
  B.segments=[{id:'sg1',name:'East Division',kind:'Division',cleared:true,cage:'5GHI6'},{id:'sg2',name:'North Unit',kind:'Business unit',cleared:true,cage:'6JKL7'},
    {id:'sg3',name:'West Location',kind:'Location',cleared:true,cage:'7MNO8'},{id:'sg4',name:'South Branch',kind:'Branch office',cleared:true,cage:'8PQR9'},{id:'sg5',name:'Quiet Division',kind:'Division',cleared:false}];
  B.debts=[{id:'d1',creditor:'Gamma Bank',country:'Freedonia',kind:'Financial institution',amount:'1000000',role:'Borrower',collateral:'None',conversionPct:'0'}];
  B.arrangements=[{id:'ar1',party:'Epsilon SA',country:'Freedonia',address:'2 Example Road',nature:'Supply agreement',pctIncome:'2',tech:'Parts',sensitive:true}];
  B.otherFactors=[{id:'of1',description:'An example other factor',party:'Zeta Ltd',country:'Freedonia'},{id:'of2',description:'A second example factor',party:'Eta Ltd',country:'Ruritania'}];
  B.revenue={fiscalYear:'2025',totalForeignPct:'20',sources:[{id:'rs1',name:'Delta Co',country:'Freedonia',address:'5 Example Road',pct:'6',nature:'Resale'}]};
};
/* The rich fixture's recorded structure contradicts a No on SC-1 (a foreign right held under an informal understanding), SC-2 (a foreign veto right), SC-3 (an observer, Obie Observer, whose foreignRole and foreignRoleParty are filled, OD-17), SC-6 (a person who reports to a foreign person) and SC-8 (a debt with a conversion percentage filled), so its substance check answers those Yes (a Yes the structure reflects: SC-3 needs an observer right, rt3, and Q4 Yes through the veto), and No to the other three (DESIGN.md 6.1, OD-14, OD-17). a10 reads this list.
   Batch 3 (re-check OD-17): SC-3 joins the list. The assertions that read the substance check of the rich export count answers by this list, not by a fixed number. */
RICH_MUT.scYes=['SC-1','SC-2','SC-3','SC-6','SC-8'];
const A10PRE='var R=normalizeRecord(JSON.parse(REC));var S=createScenario(R,"Adoption test scenario");'
 +'var OP=scenarioAddOp(R,S.id,{op:"update",list:"owners",rowId:"o1",fields:{pctEquity:"3",pctVoting:"3"},note:"A fictional holder sold part of its shares"});'
 +'var IN={date:todayIso(),confirmed:true,byName:"Ann Example",byTitle:"Senior Official"};'
 +'var NO=function(){SC_IDS.forEach(function(x){if(YES.indexOf(x)<0){setScAnswer(R,S.id,x,"no");}else{setScAnswer(R,S.id,x,"yes");setScNote(R,S.id,x,"A fictional note");}});return confirmSubstanceCheck(R,S.id);};'
 +'var ADOPT=function(){NO();return adoptScenario(R,S.id,IN);};'
 +'var EXP=function(){return exportScenario(R,S.id).then(function(x){return {ok:x.ok,reasons:x.reasons||null,text:x.text||null,name:x.name||null,hasEnvelope:!!x.envelope,keys:Object.keys(x)};});};'
 +'var TOMORROW=function(){var d=new Date(todayIso()+"T00:00:00Z");d.setUTCDate(d.getUTCDate()+1);return d.toISOString().slice(0,10);};';
/* The page code runs in the page (so its answers may be Promises); the answer comes back as JSON. */
const a10=async(mut,body)=>JSON.parse(await PR.E('Promise.resolve((function(){var REC='+JSON.stringify(JSON.stringify(F5(mut)))+';var YES='+JSON.stringify((mut&&mut.scYes)||[])+';'+A10PRE+body+'})()).then(function(x){return JSON.stringify(x===undefined?null:x);})'));
const REFBODY=(pre,inp)=>pre+'var b=JSON.stringify(R);var inp='+(inp||'IN')+';var rf=adoptionRefusals(R,S.id,inp);var ad=adoptScenario(R,S.id,inp);return {rf:rf,ok:ad.ok,n:ad.reasons?ad.reasons.length:-1,same:b===JSON.stringify(R),status:S.status,adoption:S.adoption};';
const hasR=(rf,w)=>rf.some(x=>(w.code===undefined||x.code===w.code)&&(w.rule===undefined||x.rule===w.rule)&&(w.group===undefined||x.group===w.group)&&(!w.msg||w.msg.test(x.msg)));
function refused(label,mut,pre,inp,want){
  return ta('T11 refused: '+label,async()=>{ const r=await a10(mut,REFBODY(pre,inp)); const miss=want.filter(w=>!hasR(r.rf,w));
    return (!miss.length&&r.rf.length>0&&r.ok===false&&r.n===r.rf.length&&r.same&&['draft','set aside'].includes(r.status)&&r.adoption===null&&r.rf.every(x=>x.msg&&x.msg.length>10))||{miss,rf:r.rf,ok:r.ok,n:r.n,same:r.same,status:r.status}; }); }
await ta('T11 a clean, answered scenario has no refusals, adoptionRefusals changes nothing on the record, and its adoption is recorded',async()=>{
  const r=await a10(null,'NO();var b=JSON.stringify(R);var rf=adoptionRefusals(R,S.id,IN);return {rf:rf,same:b===JSON.stringify(R)};'); return (r.rf.length===0&&r.same)||r; });
/* input reasons (the dialog's fields): ADP-01, ADP-02, DATA-02 */
await refused('no adoption date (ADP-01, an input reason)',null,'NO();','Object.assign({},IN,{date:""})',[{code:'error',rule:'ADP-01',group:'input',msg:/no adoption date/}]);
await refused('an adoption date that is only spaces',null,'NO();','Object.assign({},IN,{date:"   "})',[{rule:'ADP-01',group:'input'}]);
await refused('an adoption date that is not a real date (DATA-02)',null,'NO();','Object.assign({},IN,{date:"2026-02-30"})',[{code:'error',rule:'DATA-02',group:'input',msg:/not a real date/}]);
await refused('an adoption date in the future (DATA-02)',null,'NO();','Object.assign({},IN,{date:"2999-12-31"})',[{rule:'DATA-02',group:'input',msg:/after today/}]);
await refused('an adoption date of tomorrow (the boundary: today is accepted, the next day is not)',null,'NO();','Object.assign({},IN,{date:TOMORROW()})',[{rule:'DATA-02',msg:/after today/}]);
await refused('the attestation is not confirmed (ADP-02)',null,'NO();','Object.assign({},IN,{confirmed:false})',[{code:'error',rule:'ADP-02',group:'input',msg:/attestation is not confirmed/}]);
await refused('the confirmation is the text "true", not the boolean',null,'NO();','Object.assign({},IN,{confirmed:"true"})',[{rule:'ADP-02',msg:/not confirmed/}]);
await refused('no name with the attestation (ADP-02)',null,'NO();','Object.assign({},IN,{byName:""})',[{rule:'ADP-02',msg:/no name is entered/}]);
await refused('a name that is only spaces',null,'NO();','Object.assign({},IN,{byName:"   "})',[{rule:'ADP-02',msg:/no name is entered/}]);
await refused('no title with the attestation (ADP-02)',null,'NO();','Object.assign({},IN,{byTitle:""})',[{rule:'ADP-02',msg:/no title is entered/}]);
await refused('nothing entered at all: the date, the confirmation, the name and the title are each named',null,'NO();','{}',[{rule:'ADP-01',msg:/no adoption date/},{rule:'ADP-02',msg:/not confirmed.*no name.*no title/}]);
await refused('input is not an object (null)',null,'NO();','null',[{rule:'ADP-01'},{rule:'ADP-02'}]);
/* state reasons: the scenario, the baseline, the check */
await refused('the scenario is set aside (only a draft can be adopted)',null,'NO();setAsideScenario(R,S.id,true);',null,[{code:'status',group:'state',msg:/set aside/}]);
await ta('T11 refused: an adopted scenario cannot be adopted again, and an unknown scenario id is named',async()=>{
  const r=await a10(null,'ADOPT();var b=JSON.stringify(R);var rf=adoptionRefusals(R,S.id,IN);var ad=adoptScenario(R,S.id,IN);var un=adoptionRefusals(R,"nope",IN);var un2=adoptScenario(R,"nope",IN);return {rf:rf,ok:ad.ok,same:b===JSON.stringify(R),un:un,ok2:un2.ok};');
  return (hasR(r.rf,{code:'status',msg:/adopted/})&&r.ok===false&&r.same&&hasR(r.un,{code:'scenario'})&&r.ok2===false)||r; });
await refused('the substance check is not answered (SC-00, and the cause is named)',null,'',null,[{code:'error',rule:'SC-00',msg:/not answered/},{code:'substance-check',msg:/not complete and current/}]);
await refused('the substance check is stale after a change to the scenario (SC-00, earlier version)',null,'NO();scenarioAddOp(R,S.id,{op:"set",path:"entity.address",value:"2 New Way"});',null,[{rule:'SC-00',msg:/earlier version/},{code:'substance-check',msg:/earlier version/}]);
await refused('the substance check is stale after a change to the baseline',null,'NO();R.baseline.owners[1].pctVoting="11";',null,[{rule:'SC-00',msg:/earlier version/},{code:'substance-check',msg:/earlier version/}]);
await refused('a substance-check Yes that the recorded structure does not reflect (SC-02)',null,'NO();setScAnswer(R,S.id,"SC-2","yes");setScNote(R,S.id,"SC-2","A fictional note");confirmSubstanceCheck(R,S.id);',null,[{code:'error',rule:'SC-02'},{code:'substance-check',msg:/SC-2 is Yes/}]);
await refused('a substance-check Unsure blocks adoption (SC-09, I-9)',null,'NO();setScAnswer(R,S.id,"SC-3","unsure");setScNote(R,S.id,"SC-3","A fictional note");confirmSubstanceCheck(R,S.id);',null,[{code:'error',rule:'SC-09',msg:/SC-3 is Unsure/},{code:'substance-check',msg:/Unsure/}]);
await refused('an open Error finding in the record (ENT-01: no legal name)',c=>{ c.entity.legalName=''; },'NO();',null,[{code:'error',rule:'ENT-01',group:'state'}]);
await refused('an open Error finding in the scenario (ADP-03: a change that cannot be applied)',null,'NO();S.ops.push({id:"bad",op:"update",list:"owners",rowId:"gone",fields:{name:"X"}});',null,[{code:'error',rule:'ADP-03',group:'state'}]);
await refused('an area of the baseline is not confirmed complete: LEV-01 is named, with the items it leaves Undetermined',c=>{ c.baseline.complete.L7=false; },'NO();',null,[{code:'error',rule:'LEV-01',msg:/L7/},{code:'undetermined',msg:/Baseline Q6 is undetermined/},{code:'undetermined',msg:/Scenario Q6 is undetermined/}]);
await refused('an affiliate with no country leaves Q2 Undetermined (baseline and scenario), named',c=>{ c.baseline.affiliates.push({id:'afx',name:'No Country Co',relation:'Subsidiary',pctOwned:'5'}); },'NO();',null,[{code:'undetermined',msg:/Baseline Q2 is undetermined/},{code:'undetermined',msg:/Scenario Q2 is undetermined/},{code:'error',rule:'DATA-05'}]);
await ta('T11 a refusal changes nothing: the scenario stays a draft with no adoption, no snapshot and no audit entry for it, however many reasons there are',async()=>{
  const r=await a10(null,'NO();var n=R.audit.length,sn=S.audit.length;var ad=adoptScenario(R,S.id,{});return {ok:ad.ok,adoption:S.adoption,status:S.status,n:R.audit.length-n,sn:S.audit.length-sn,nr:ad.reasons.length};'); return (r.ok===false&&r.adoption===null&&r.status==='draft'&&r.n===0&&r.sn===0&&r.nr>=2)||r; });

H('T11. Adoption: the record, the snapshot, the audit trail');
await ta('T11 a valid adoption succeeds: the adoption record holds the date, the attestation text (version 1, verbatim), name, title, time, the baseline hash and a snapshot; the status is adopted; both audit trails note it',async()=>{
  const r=await a10(null,'var a=ADOPT();return {ok:a.ok,keys:Object.keys(a.adoption),att:a.adoption.attest,date:a.adoption.date,today:todayIso(),at:a.adoption.adoptedAt,hash:a.adoption.baselineHash,hashOf:baselineHashOf(R),snapKeys:Object.keys(a.adoption.snapshot),status:S.status,same:S.adoption===a.adoption,sa:S.audit.map(function(x){return x.action+"|"+x.detail;}),ra:R.audit.map(function(x){return x.action+"|"+x.detail;}),stable:stableString(canonReduce({entity:R.entity,baseline:R.baseline})),txt:ATTEST_TEXT};');
  const att=r.att||{}; const want=['date','attest','adoptedAt','baselineHash','snapshot'];
  return (r.ok===true&&want.every(k=>r.keys.includes(k))&&r.date===r.today&&att.confirmed===true&&att.textVersion===1&&att.text===DESIGN_ATTEST&&r.txt===DESIGN_ATTEST&&att.byName==='Ann Example'&&att.byTitle==='Senior Official'&&/^\d{4}-\d\d-\d\dT/.test(att.at)&&r.at===att.at
    &&/^[0-9a-f]{64}$/.test(r.hash)&&r.hash===r.hashOf&&r.hash===crypto.createHash('sha256').update(r.stable).digest('hex')&&r.status==='adopted'&&r.same&&r.sa.some(x=>/^Adopted\|adoption date \d{4}-\d\d-\d\d · Ann Example, Senior Official/.test(x))&&r.ra.some(x=>/^Scenario adopted\|Adoption test scenario · \d{4}/.test(x))
    &&['scenario','state','applied','evaluation','baselineEval','diff','outcome','tier','check','factors','cost','changes','edition','release','baselineHash'].every(k=>r.snapKeys.includes(k)))||r; });
t('T11 the attestation text in the tool is the text of DESIGN.md 2.7, word for word (version 1)',()=>PR.E('ATTEST_TEXT')===DESIGN_ATTEST&&PR.E('ATTEST_VERSION')===1||[PR.E('ATTEST_TEXT')]);
await ta('T11 the baseline hash covers the entity profile plus the baseline (not the scenarios): a baseline edit, a profile edit and a withdrawn confirmation change it; a change to the scenario does not',async()=>{
  const r=await a10(null,'var h0=baselineHashOf(R);R.baseline.owners[0].pctVoting="19";var h1=baselineHashOf(R);R.baseline.owners[0].pctVoting="20%";var h0b=baselineHashOf(R);R.entity.address="9 New Way";var h2=baselineHashOf(R);R.entity.address="";var h3=baselineHashOf(R);R.baseline.complete.L9=false;var h4=baselineHashOf(R);R.baseline.complete.L9=true;scenarioAddOp(R,S.id,{op:"set",path:"entity.address",value:"y"});R.name="x";var h5=baselineHashOf(R);return {h0:h0,h1:h1,h2:h2,h3:h3,h4:h4,h5:h5,h0b:h0b};');
  return (new Set([r.h0,r.h1,r.h2,r.h4]).size===4&&r.h3===r.h0&&r.h5===r.h0&&r.h0b!==r.h1)||r; });
await ta('T11 the snapshot is frozen: a later edit to the live baseline, the profile and the scenario leaves it exactly as it was',async()=>{
  const r=await a10(null,'ADOPT();var before=JSON.stringify(S.adoption.snapshot);R.baseline.owners[0].pctVoting="19";R.baseline.owners.splice(1,1);R.entity.legalName="Changed Name LLC";R.baseline.parents=[];return {same:before===JSON.stringify(S.adoption.snapshot),name:S.adoption.snapshot.state.entity.legalName};'); return (r.same&&r.name==='Harbor Test Systems LLC')||r; });

H('T11. An adopted scenario is read-only');
await ta('T11 every change API refuses an adopted scenario and leaves it untouched: the four op types, an op edit, an op removal, an answer, a note, a confirmation, a rename, a description, set aside, delete, adopt again',async()=>{
  const r=await a10(null,'ADOPT();var snap=JSON.stringify(S),rs=JSON.stringify(R.scenarios.length),opId=S.ops[0].id;var o={'
   +'add:scenarioAddOp(R,S.id,{op:"add",list:"debts"}),update:scenarioAddOp(R,S.id,{op:"update",list:"owners",rowId:"o1",fields:{name:"X"}}),remove:scenarioAddOp(R,S.id,{op:"remove",list:"owners",rowId:"o2"}),set:scenarioAddOp(R,S.id,{op:"set",path:"entity.address",value:"x"}),'
   +'upd:scenarioUpdateOp(R,S.id,opId,{note:"changed"}),rem:scenarioRemoveOp(R,S.id,opId,true),ans:setScAnswer(R,S.id,"SC-1","yes"),note:setScNote(R,S.id,"SC-1","x"),conf:confirmSubstanceCheck(R,S.id),ren:renameScenario(R,S.id,"New"),desc:setScenarioDescription(R,S.id,"d"),'
   +'aside:setAsideScenario(R,S.id,true),del:deleteScenario(R,S.id),again:adoptScenario(R,S.id,IN).ok};return {o:o,same:snap===JSON.stringify(S),n:R.scenarios.length,status:S.status};');
  const bad=Object.entries(r.o).filter(([k,v])=>v!==null&&v!==false); return (!bad.length&&r.same&&r.n===1&&r.status==='adopted')||{bad,same:r.same,n:r.n,status:r.status}; });
await ta('T11 a scenario set aside is read-only for changes too: no change can be added to it and it cannot be adopted',async()=>{
  const r=await a10(null,'NO();setAsideScenario(R,S.id,true);var snap=JSON.stringify(S);var a=scenarioAddOp(R,S.id,{op:"set",path:"entity.address",value:"x"});var b=setScAnswer(R,S.id,"SC-1","yes");var c=adoptScenario(R,S.id,IN);return {a:a,b:b,ok:c.ok,same:snap===JSON.stringify(S)};'); return (r.a===null&&r.b===false&&r.ok===false&&r.same)||r; });

H('T11. Reopen as draft');
await ta('T11 reopenScenario returns an adopted scenario to a draft: the adoption (date, attestation, snapshot) is cleared, an audit entry is written on the scenario and on the record, earlier entries are kept, and the scenario can be edited again',async()=>{
  const r=await a10(null,'ADOPT();var sa=S.audit.length,ra=R.audit.length;var ok=reopenScenario(R,S.id);var st=S.status,ad=S.adoption;var sl=S.audit.slice(sa).map(function(x){return x.action+"|"+x.detail;}),rl=R.audit.slice(ra).map(function(x){return x.action+"|"+x.detail;});var op=scenarioAddOp(R,S.id,{op:"set",path:"entity.address",value:"y"});return {ok:ok,status:st,adoption:ad,sa:sl,ra:rl,first:S.audit.some(function(x){return x.action==="Adopted";}),op:!!op,frozen:frozenOf(S)};');
  return (r.ok===true&&r.status==='draft'&&r.adoption===null&&r.sa.length===1&&/^Reopened as draft\|was adopted on \d{4}-\d\d-\d\d by Ann Example$/.test(r.sa[0])&&r.ra.length===1&&/^Scenario reopened as draft\|Adoption test scenario · adopted \d{4}/.test(r.ra[0])&&r.first&&r.op&&r.frozen===null)||r; });
await ta('T11 reopenScenario refuses a draft, a scenario set aside and an unknown id (false, nothing written)',async()=>{
  const r=await a10(null,'var n=R.audit.length;var d=reopenScenario(R,S.id);setAsideScenario(R,S.id,true);var n2=R.audit.length;var a=reopenScenario(R,S.id);var u=reopenScenario(R,"nope");return {d:d,a:a,u:u,w:R.audit.length-n2};'); return (r.d===false&&r.a===false&&r.u===false&&r.w===0)||r; });
await ta('T11 after a reopen the export is refused again (a draft), and the scenario can be adopted again with a new attestation',async()=>{
  const r=await a10(null,'ADOPT();reopenScenario(R,S.id);return EXP().then(function(x){NO();var a=adoptScenario(R,S.id,Object.assign({},IN,{byName:"Bo Second"}));return {e:x.ok,codes:(x.reasons||[]).map(function(y){return y.code;}),again:a.ok,by:S.adoption&&S.adoption.attest.byName};});'); return (r.e===false&&r.codes.includes('status')&&r.again===true&&r.by==='Bo Second')||r; });

H('T11. Export refusals: exportRefusals and exportScenario each refuse, naming the reason');
const EXPBODY=(pre,tamper)=>pre+(tamper||'')+'var rr=exportRefusals(R,S.id);return EXP().then(function(x){return {rr:rr,ok:x.ok,reasons:x.reasons,hasEnvelope:x.hasEnvelope,keys:x.keys,text:x.text};});';
const hasE=(l,w)=>Array.isArray(l)&&l.some(x=>x.code===w.code&&(!w.msg||w.msg.test(x.msg)));
function expRefused(label,pre,tamper,want,mut){
  return ta('T11 export refused: '+label,async()=>{ const r=await a10(mut||null,EXPBODY(pre,tamper)); const miss=want.filter(w=>!hasE(r.rr,w)||!hasE(r.reasons,w));
    return (!miss.length&&r.ok===false&&r.hasEnvelope===false&&r.text===null&&JSON.stringify(r.keys.slice().sort())==='["ok","reasons"]'&&r.rr.length===r.reasons.length&&r.rr.every(x=>x.msg&&x.code))||{miss,rr:r.rr,ok:r.ok,keys:r.keys}; }); }
await expRefused('a draft that was never adopted','NO();','',[{code:'adoption',msg:/no adoption record/},{code:'status',msg:/draft/}]);
await expRefused('a scenario set aside (the adoption record, if any, does not help)','ADOPT();','S.status="set aside";',[{code:'status',msg:/set aside/}]);
await expRefused('a scenario whose status was put back to draft with the adoption left in place','ADOPT();','S.status="draft";',[{code:'status',msg:/draft/}]);
await expRefused('no adoption record at all','ADOPT();','S.adoption=null;',[{code:'adoption',msg:/no adoption record/}]);
await expRefused('no adoption date (ADP-01)','ADOPT();','delete S.adoption.date;',[{code:'date',msg:/ADP-01: no adoption date/}]);
await expRefused('a blank adoption date (ADP-01)','ADOPT();','S.adoption.date="";',[{code:'date',msg:/ADP-01/}]);
await expRefused('an adoption date that is not a real date (DATA-02)','ADOPT();','S.adoption.date="2026-02-30";',[{code:'date',msg:/DATA-02: the adoption date "2026-02-30" is not a real date/}]);
await expRefused('an adoption date in the future (DATA-02)','ADOPT();','S.adoption.date="2999-12-31";',[{code:'date',msg:/DATA-02: the adoption date 2999-12-31 is after today/}]);
await expRefused('an adoption date of tomorrow (the boundary)','ADOPT();','S.adoption.date=TOMORROW();',[{code:'date',msg:/after today/}]);
await expRefused('an attestation that is not confirmed (ADP-02)','ADOPT();','S.adoption.attest.confirmed=false;',[{code:'attestation',msg:/ADP-02: the attestation is not confirmed/}]);
await expRefused('a confirmation that is the text "true"','ADOPT();','S.adoption.attest.confirmed="true";',[{code:'attestation',msg:/not confirmed/}]);
await expRefused('no name with the attestation (ADP-02)','ADOPT();','S.adoption.attest.byName="";',[{code:'attestation',msg:/ADP-02: no name is entered/}]);
await expRefused('no title with the attestation (ADP-02)','ADOPT();','S.adoption.attest.byTitle="   ";',[{code:'attestation',msg:/ADP-02: no title is entered/}]);
await expRefused('no attestation record: all three reasons are named','ADOPT();','delete S.adoption.attest;',[{code:'attestation',msg:/not confirmed/},{code:'attestation',msg:/no name/},{code:'attestation',msg:/no title/}]);
await expRefused('an open Error finding in the snapshot, named by rule','ADOPT();','S.adoption.snapshot.evaluation.findings.push({rule:"ENT-01",sev:"error",msg:"No legal name is entered."});',[{code:'error',msg:/Open error ENT-01: No legal name is entered/}]);
await expRefused('an Undetermined item in the snapshot, named','ADOPT();','S.adoption.snapshot.evaluation.items["6"].answer="undetermined";S.adoption.snapshot.diff[5].scenario="undetermined";',[{code:'undetermined',msg:/Q6.* is undetermined in the snapshot/}]);
await expRefused('an Undetermined baseline item in the snapshot, named','ADOPT();','S.adoption.snapshot.baselineEval.items["1"].answer="undetermined";S.adoption.snapshot.diff[0].baseline="undetermined";',[{code:'undetermined',msg:/Baseline Q1.* is undetermined in the snapshot/}]);
await expRefused('a substance check in the snapshot that is not complete and current (stale or incomplete)','ADOPT();','S.adoption.snapshot.check.complete=false;',[{code:'substance-check',msg:/not complete and current/}]);
await expRefused('a substance check in the snapshot that blocks adoption','ADOPT();','S.adoption.snapshot.check.blocksAdoption=true;',[{code:'substance-check',msg:/blocks adoption/}]);
await expRefused('an outcome in the snapshot that cannot be classified yet (Incomplete)','ADOPT();','S.adoption.snapshot.outcome.cls="incomplete";',[{code:'outcome',msg:/cannot be classified yet/}]);
await expRefused('a snapshot for another form edition','ADOPT();','S.adoption.snapshot.edition="SF 328 (Rev. 5/2025)";',[{code:'edition',msg:/Rev\. 5\/2025.*SF 328 \(Rev\. 7\/2026\)/}]);
await expRefused('an adopted scenario with no snapshot','ADOPT();','delete S.adoption.snapshot;',[{code:'snapshot',msg:/cannot be read by this release: the adoption holds no frozen snapshot/}]);
await expRefused('a snapshot that cannot be read (its state is gone)','ADOPT();','delete S.adoption.snapshot.state;',[{code:'snapshot',msg:/cannot be read by this release: snapshot\.state is not a record/}]);
await expRefused('several conditions together: every reason is listed, not only the first','ADOPT();','delete S.adoption.date;S.adoption.attest.byName="";S.adoption.snapshot.check.complete=false;S.adoption.snapshot.evaluation.items["2"].answer="undetermined";S.adoption.snapshot.diff[1].scenario="undetermined";',[{code:'date',msg:/ADP-01/},{code:'attestation',msg:/no name/},{code:'substance-check',msg:/not complete/},{code:'undetermined',msg:/Q2/}]);
await ta('T11 export refused: an unknown scenario id',async()=>{ const r=await a10(null,'ADOPT();var rr=exportRefusals(R,"nope");return EXP().then(function(){return exportScenario(R,"nope");}).then(function(x){return {rr:rr,ok:x.ok,r:x.reasons};});'); return (hasE(r.rr,{code:'scenario'})&&r.ok===false&&hasE(r.r,{code:'scenario'}))||r; });
await ta('T11 export refused: an unusable record is refused, not thrown (null record, null id)',async()=>{ const r=await a10(null,'var o={};try{o.a=exportRefusals({scenarios:[]},"x");o.b=exportRefusals({},undefined);}catch(e){o.err=e.message;}return o;'); return (!r.err&&r.a.length>=1&&r.b.length>=1)||r; });
await ta('T11 export allowed: an adopted scenario that satisfies every condition has no refusals and exports; exporting changes neither the scenario nor the record (the audit entry is written by the download, not by exportScenario)',async()=>{
  const r=await a10(null,'ADOPT();var b=JSON.stringify(R);var rr=exportRefusals(R,S.id);return EXP().then(function(x){return {rr:rr,ok:x.ok,same:b===JSON.stringify(R),name:x.name};});'); return (r.rr.length===0&&r.ok===true&&r.same&&/\.json$/.test(r.name))||r; });

H('T11. The export reads the snapshot, not the live record; ADP-04 warns instead');
const stripCreated=t=>{ const o=JSON.parse(t); return JSON.stringify(o.payload); };
await ta('T11 after adoption, editing the live baseline, the profile and the scenario leaves the export unchanged (same payload, same SHA-256), the adopted result and substance check unchanged and not stale, and ADP-04 warns on the record and on the scenario',async()=>{
  const r=await a10(null,'ADOPT();var snapCls=S.adoption.snapshot.outcome.cls;return EXP().then(function(e1){var res0=JSON.stringify(scenarioResult(R,S).evaluation.evaluation.items);'
   +'R.baseline.owners=[];R.baseline.parents=[];R.baseline.debts=[{id:"dz",creditor:"Late Bank",country:"Freedonia"}];R.baseline.complete={};R.entity.legalName="Totally Different Name";R.entity.cage="ZZZZZ";S.ops=[];S.name="Renamed after";'
   +'return EXP().then(function(e2){var sc=substanceCheck(R,S);var ev=evaluateScenario(R,S);return {t1:e1.text,t2:e2.text,ok2:e2.ok,adpRec:validate(R).filter(function(f){return f.rule==="ADP-04";}).map(function(f){return f.sev+"|"+f.msg;}),adpScn:ev.findings.filter(function(f){return f.rule==="ADP-04";}).length,sc00:ev.findings.filter(function(f){return f.rule==="SC-00";}).length,complete:sc.complete,stale:sc.stale,cls:scenarioResult(R,S).outcome.cls,snapCls:snapCls,same:res0===JSON.stringify(scenarioResult(R,S).evaluation.evaluation.items),name:e2.name};});});');
  const p1=JSON.parse(r.t1), p2=JSON.parse(r.t2);
  return (r.ok2&&stripCreated(r.t1)===stripCreated(r.t2)&&p1.sha256===p2.sha256&&p2.payload.entity.legalName==='Harbor Test Systems LLC'&&p2.payload.entity.cage==='1ABC2'&&p2.payload.scenario.name==='Adoption test scenario'&&p2.payload.sf328Record.org.legalName==='Harbor Test Systems LLC'
    &&r.adpRec.length===1&&/^warn\|Scenario "Renamed after" was adopted on \d{4}-\d\d-\d\d and the baseline has changed since/.test(r.adpRec[0])&&r.adpScn===1&&r.sc00===0&&r.complete===true&&r.stale===false&&r.cls===r.snapCls&&r.same&&/Harbor_Test_Systems_LLC_Adoption_test_scenario/.test(r.name))||{ok2:r.ok2,adpRec:r.adpRec,adpScn:r.adpScn,sc00:r.sc00,complete:r.complete,stale:r.stale,cls:r.cls,snapCls:r.snapCls,same:r.same,name:r.name}; });
await ta('T11 an adopted scenario whose live record is damaged (the baseline gone, the scenario state not computable) still exports from the snapshot',async()=>{
  const r=await a10(null,'ADOPT();R.baseline=null;R.entity=null;S.ops=[{id:"x",op:"zzz"}];return EXP().then(function(x){return {ok:x.ok,reasons:x.reasons};});'); return r.ok===true||r; });
const fnSrc=(name)=>{ const i=appJs.indexOf('function '+name+'('); if(i<0) return null; const m=appJs.slice(i+10).search(/\n(async )?function |\n\/\* ── /); return appJs.slice(i,i+10+(m<0?5000:m)); };
t('T11 static: exportRefusals, exportScenario, buildSf328Record and buildEvaluationExport never touch the live record or the open entity (no CUR, no record.baseline or record.entity), so they can read only the adoption and its snapshot',()=>{
  const bad=['exportRefusals','exportScenario','buildSf328Record','buildEvaluationExport','exportFileName'].map(n=>[n,fnSrc(n)]).filter(([n,s])=>!s||/\bCUR\b|\brecord\.(baseline|entity)\b|\brecord\.scenarios\b|\bdocument\b|\blocalStorage\b/.test(s)).map(x=>x[0]); return !bad.length||bad; });
t('T11 static: downloadBytes is called from one place only, runExport, which the export dialog\'s Download button calls on a click; nothing else writes or downloads a file',()=>{
  const code=appJs.replace(/\/\*[\s\S]*?\*\//g,m=>m.replace(/[^\n]/g,' '));   // block comments blanked, same length
  const calls=[...code.matchAll(/\bdownloadBytes\s*\(/g)].map(m=>m.index).filter(i=>!/function\s+$/.test(code.slice(0,i)));
  const enclosing=idx=>{ const m=[...code.slice(0,idx).matchAll(/function\s+([A-Za-z0-9_$]+)\s*\(/g)]; return m.length?m[m.length-1][1]:''; };
  const where=calls.map(enclosing); const runs=[...code.matchAll(/\brunExport\s*\(/g)].filter(m=>!/function\s+$/.test(code.slice(0,m.index))).map(m=>enclosing(m.index)).filter(f=>f!=='runExport'); return (where.includes('runExport')&&where.every(f=>f==='runExport'||f==='makeBackupFile'||/backup/i.test(f))&&runs.every(f=>f==='openExportDialog'||f===''))||{where,runs}; });

H('T11. The export envelope (DESIGN.md 10.2), the SHA-256, the statements and what is not exported');
const getExp=async(mut,pre)=>a10(mut,(pre||'')+'ADOPT();return EXP().then(function(x){return {ok:x.ok,reasons:x.reasons,text:x.text,name:x.name,sid:S.id,sname:S.name,ops:S.ops.map(function(o){return o.note;})};});');
const NEG_MUT=BARE(c=>{ c.entity.publiclyTraded='Yes'; addO(c,{id:'oA',name:'Fictional Owner A',pctEquity:'6',pctVoting:'6'}); });
const NEG_PRE='scenarioAddOp(R,S.id,{op:"remove",list:"owners",rowId:"oA",note:"A fictional fund exited"});';
const JV_MUT=c=>{ c.baseline.owners=[]; c.baseline.parents=[]; c.baseline.rights=[]; c.baseline.affiliates=[{id:'jv1',name:'Venture JV',relation:'Joint venture',country:'Freedonia',pctOwned:'5',address:'4 Example Road',purpose:'Example venture',controlling:'Partner Co',techShare:true}]; };
const EX={}; EX.clean=await getExp(null); EX.rich=await getExp(RICH_MUT); EX.neg=await getExp(NEG_MUT,NEG_PRE); EX.unc=await getExp(c=>{ c.entity.clearance='uncleared'; c.entity.highestCleared=false; c.entity.inProcess=false; }); EX.jv=await getExp(JV_MUT);
const PX={}; Object.keys(EX).forEach(k=>{ try{ PX[k]=JSON.parse(EX[k].text); }catch(e){ PX[k]=null; } });
t('T11 each fixture export succeeded (clean, rich, Negated, uncleared and joint-venture-only)',()=>{ const bad=Object.keys(EX).filter(k=>!EX[k].ok||!PX[k]).map(k=>k+': '+JSON.stringify(EX[k].reasons)); return !bad.length||bad; });
const sameKeys=(o,k)=>JSON.stringify(Object.keys(o||{}))===JSON.stringify(k);
const sameSet=(o,k)=>JSON.stringify(Object.keys(o||{}).sort())===JSON.stringify(k.slice().sort());
const deepKeys=(o,acc)=>{ acc=acc||[]; if(Array.isArray(o)) o.forEach(x=>deepKeys(x,acc)); else if(o&&typeof o==='object') Object.keys(o).forEach(k=>{ acc.push(k); deepKeys(o[k],acc); }); return acc; };
Object.keys(EX).forEach(k=>{
  t('T11 envelope ('+k+'): the fields of 10.2, in order: format, version, producer, created, payload, sha256; the payload has the edition, entity, scenario, evaluation and sf328Record',()=>{ const e=PX[k];
    const rel=PR.E('RELEASE_VERSION'); return (sameKeys(e,['format','formatVersion','producer','created','payload','sha256'])&&e.format==='foci-prep-sf328-handoff'&&e.formatVersion===1&&sameKeys(e.producer,['product','release'])&&e.producer.product==='FOCI Prep Tool'&&e.producer.release===rel
      &&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d/.test(e.created)&&Math.abs(Date.parse(e.created)-Date.now())<600000&&sameKeys(e.payload,['formEdition','entity','scenario','evaluation','sf328Record']))||e; });
  t('T11 envelope ('+k+'): the form edition is SF 328 (Rev. 7/2026), the entity and scenario blocks and the attestation fields are as designed',()=>{ const p=PX[k].payload;
    return (p.formEdition==='SF 328 (Rev. 7/2026)'&&p.formEdition===PR.E('FORM_EDITION')&&sameKeys(p.entity,['legalName','cage'])&&p.entity.legalName==='Harbor Test Systems LLC'&&p.entity.cage==='1ABC2'&&sameKeys(p.scenario,['id','name','adoption'])&&p.scenario.id===EX[k].sid&&p.scenario.name===EX[k].sname
      &&sameKeys(p.scenario.adoption,['date','attest'])&&/^\d{4}-\d\d-\d\d$/.test(p.scenario.adoption.date)&&sameKeys(p.scenario.adoption.attest,['textVersion','text','byName','byTitle','at'])&&p.scenario.adoption.attest.textVersion===1&&p.scenario.adoption.attest.text===DESIGN_ATTEST&&p.scenario.adoption.attest.byName==='Ann Example'&&p.scenario.adoption.attest.byTitle==='Senior Official'
      &&/^\d{4}-\d\d-\d\dT/.test(p.scenario.adoption.attest.at))||p; });
  t('T11 envelope ('+k+'): the evaluation block has exactly the designed keys, the ten answers, a substance check, the outcome, the tier, the factors, the hint and the research basis',()=>{ const v=PX[k].payload.evaluation;
    const want=['answers','baselineAnswers','changed','reasons','substanceCheck','outcome','tier','factors','reportingFindings','reasonHint','changeSummary','statements','researchBasis'];
    const keys=['1','2','3','4','5','6','7a','7b','8','9'];
    return (sameKeys(v,want)&&keys.every(q=>['yes','no'].includes(v.answers[q])&&['yes','no'].includes(v.baselineAnswers[q])&&Array.isArray(v.reasons[q]))&&sameSet(v.answers,keys)&&v.substanceCheck.complete===true&&v.substanceCheck.current===true&&v.substanceCheck.questions.length===8
      &&typeof v.outcome.cls==='string'&&v.outcome.cls!=='incomplete'&&typeof v.tier.scenario.text==='string'&&v.tier.notice&&Array.isArray(v.factors.scenario)&&v.factors.scenario.length===8&&/^\d{4}-\d\d-\d\d$/.test(v.researchBasis.date)&&/were read on 2026-12-13/.test(v.researchBasis.note))||Object.keys(v); });
  t('T11 envelope ('+k+'): the SHA-256 is the hash of JSON.stringify(payload), recomputed here with Node crypto; one changed character fails it',()=>{ const e=PX[k], h=s=>crypto.createHash('sha256').update(s).digest('hex'); const ok=h(JSON.stringify(e.payload))===e.sha256&&/^[0-9a-f]{64}$/.test(e.sha256);
    const bad=JSON.parse(JSON.stringify(e)); bad.payload.entity.cage='1ABC3'; return (ok&&h(JSON.stringify(bad.payload))!==bad.sha256)||{ok}; });
  t('T11 envelope ('+k+'): the three statements and the disclaimer are in the JSON verbatim (T8), the attestation is not changed, the file is plain JSON text',()=>{ const s=PX[k].payload.evaluation.statements; const want=Object.assign({},STATEMENT_TEXT,{disclaimer:DISCLAIMER_TEXT});
    return (JSON.stringify(s)===JSON.stringify(want)&&Object.values(want).every(x=>EX[k].text.includes(JSON.stringify(x).slice(1,-1))))||s; });
  t('T11 envelope ('+k+'): the certification is not in the file, and nor are the record id, status, audit, documents, financials, remarks, addressed notes, dismissed warnings or any row id',()=>{ const sf=PX[k].payload.sf328Record; const dk=deepKeys(sf);
    const gone=['cert','id','audit','docs','financials','remarks','addressed','dismissed','annualUnchanged'].filter(x=>dk.includes(x)).concat(['id','status','created','updated','submittedDate','parentId'].filter(x=>x in sf)); const top=Object.keys(sf);   // (status is a field of a foreign person's row, so only the record's own status is looked for at the top)
    return (!gone.length&&!('cert' in sf)&&sameKeys(sf,['schema','org','submission','answers','explain','owners','holdings','mgmtForeign','controls','arrangements','debts','revenue','individuals'])&&!deepKeys(PX[k].payload.scenario).includes('confirmed')&&!/"cert"/.test(EX[k].text.replace(/"certif[a-z]*"/gi,'')))||{gone,top}; });
  t('T11 envelope ('+k+'): the answers in sf328Record are the ten items as yes or no, equal to the evaluation (Yes stays Yes, everything else is No), and no explain key except 9 is filled, and 5 only when Q5 is Yes with no arrangement row (DESIGN.md 10.3)',()=>{ const e=PX[k].payload; const a=e.sf328Record.answers, v=e.evaluation.answers, x=e.sf328Record.explain;
    const five=a['5']==='yes'&&e.sf328Record.arrangements.length===0;
    return (sameSet(a,['1','2','3','4','5','6','7a','7b','8','9'])&&Object.keys(a).every(q=>a[q]===(v[q]==='yes'?'yes':'no'))&&Object.keys(x).every(q=>q==='9'||(q==='5'&&five&&typeof x[q]==='string'&&x[q].length>0))&&(!five||k!=='jv'||'5' in x))||{a,v,x}; });
});
t('T11 the reason hint: cleared entities are material, uncleared are initial; neither is placed in the SF 328 record (the reason and explanation stay blank for the importer)',()=>{
  const c=PX.clean.payload, u=PX.unc.payload; return (c.evaluation.reasonHint==='material'&&u.evaluation.reasonHint==='initial'&&[c,u].every(p=>p.sf328Record.submission.reason===''&&p.sf328Record.submission.consolidated===false&&p.sf328Record.submission.changeExplanation===''))||[c.evaluation.reasonHint,u.evaluation.reasonHint]; });
t('T11 the change summary lists each change (number, lever, action, text, the user\'s note) and the changed answers',()=>{
  const cs=PX.clean.payload.evaluation.changeSummary; const n=PX.neg.payload.evaluation.changeSummary;
  return (sameKeys(cs,['changes','answers'])&&cs.changes.length===1&&sameKeys(cs.changes[0],['n','lever','action','text','note'])&&cs.changes[0].n===1&&cs.changes[0].action==='update'&&cs.changes[0].lever&&/Change Alpine Fictional Holdings in Foreign owners and investors/.test(cs.changes[0].text)&&cs.changes[0].note==='A fictional holder sold part of its shares'
    &&JSON.stringify(cs.answers)===JSON.stringify(PX.clean.payload.evaluation.changed)&&n.changes[0].action==='remove'&&n.changes[0].note==='A fictional fund exited'&&n.answers.some(x=>x.key==='1'&&x.from==='yes'&&x.to==='no'))||{cs,n}; });
t('T11 the Negated export: outcome Negated, its definition and the section 5 sentence travel with it, every substance-check answer is No, and REP-13 (the Schedule 13D conflict) is among the reporting findings (OD-6)',()=>{
  const v=PX.neg.payload.evaluation; const ans=v.substanceCheck.questions.map(q=>q.answer);
  return (v.outcome.cls==='negated'&&v.outcome.label==='Negated'&&v.outcome.negatedLine===NEG_LINE_DESIGN&&ans.length===8&&ans.every(a=>a==='no')&&v.reportingFindings.some(f=>f.rule==='REP-13'&&f.sev==='info')&&v.reportingFindings.some(f=>f.rule==='REP-01'))||{cls:v.outcome.cls,ans,rep:v.reportingFindings.map(f=>f.rule)}; });
t('T11 invariant over every export made here: an outcome of Negated only ever comes with a substance check whose eight answers are all No',()=>{
  const bad=Object.keys(PX).filter(k=>PX[k].payload.evaluation.outcome.cls==='negated'&&!PX[k].payload.evaluation.substanceCheck.questions.every(q=>q.answer==='no')); return !bad.length||bad; });
await ta('T11 a substance-check Yes (reflected in the structure) or Unsure blocks Negated even when every item is No: the scenario that removes the only foreign owner is Negated with all No, not Negated with SC-4 Unsure (which also blocks adoption)',async()=>{
  const r=await a10(NEG_MUT,NEG_PRE+'SC_IDS.forEach(function(x){setScAnswer(R,S.id,x,"no");});confirmSubstanceCheck(R,S.id);var all=scenarioResult(R,S).outcome.cls;setScAnswer(R,S.id,"SC-4","unsure");setScNote(R,S.id,"SC-4","A fictional note");confirmSubstanceCheck(R,S.id);var un=scenarioResult(R,S).outcome.cls;var rf=adoptionRefusals(R,S.id,IN);setScAnswer(R,S.id,"SC-5","yes");setScNote(R,S.id,"SC-5","A fictional note");confirmSubstanceCheck(R,S.id);var yes=scenarioResult(R,S).outcome.cls;return {all:all,un:un,yes:yes,rf:rf.map(function(x){return x.rule;})};');
  return (r.all==='negated'&&r.un!=='negated'&&r.yes!=='negated'&&r.rf.includes('SC-09'))||r; });

H('T11. sf328Record: the field mapping of 10.3, rows and values');
const SFR=()=>PX.rich.payload.sf328Record;
t('T11 mapping (rich): the organization block is the entity profile, org.csa is DCSA, the prior SF 328 date is carried, and only the entity\'s own fields are used',()=>{ const o=SFR().org, s=SFR().submission;
  return (JSON.stringify(o)===JSON.stringify({legalName:'Harbor Test Systems LLC',cage:'1ABC2',address:'1 Example Way',orgType:'Corporation',publiclyTraded:'Yes',fyEnd:'December 31',natureOfBusiness:'Fictional widgets',csa:'DCSA'})&&s.priorDate==='2025-06-30'&&SFR().schema===1)||{o,s}; });
await ta('T11 mapping: an invalid prior-SF 328 date is left out of submission.priorDate (a tampered snapshot state is exported with a blank date, never an invalid one)',async()=>{
  const r=await a10(null,'ADOPT();S.adoption.snapshot.state.entity.lastSf328Date="2025-02-30";return EXP().then(function(x){return {ok:x.ok,t:x.text};});'); return (r.ok&&JSON.parse(r.t).payload.sf328Record.submission.priorDate==='')||r; });
t('T11 mapping (rich) covered[]: cleared subsidiaries, and cleared Division and Branch office segments; cleared segments of kind Business unit or Location, uncleared segments and foreign uncleared subsidiaries are not covered',()=>{ const c=SFR().submission.covered;
  return (JSON.stringify(c)===JSON.stringify([{name:'Sub One',cage:'3DEF4',relation:'Subsidiary'},{name:'East Division',cage:'5GHI6',relation:'Division'},{name:'South Branch',cage:'8PQR9',relation:'Branch office'}]))||c; });
t('T11 mapping (rich) owners[]: foreign owners then foreign parents; a foreign-controlled U.S. owner carries the controller\'s country; indirect and rights as designed',()=>{ const o=SFR().owners;
  const want=[{name:'Alpine Fictional Holdings',kind:'Company',country:'Ruritania',pctEquity:'3',pctVoting:'3',indirect:true,rights:true},
    {name:'Birch Sample Fund',kind:'Fund',country:'Freedonia',pctEquity:'30',pctVoting:'10',indirect:false,rights:false},
    {name:'Northwind Fictional Parent',kind:'Company',country:'Ruritania',pctEquity:'',pctVoting:'60',indirect:false,rights:false},
    {name:'Summit Fictional State Holdings',kind:'Government',country:'Freedonia',pctEquity:'',pctVoting:'5',indirect:true,rights:false}];
  return JSON.stringify(o)===JSON.stringify(want)||o; });
t('T11 mapping (rich) owners[]: a parent exported as an owner is kind Company, or Government when govt; indirect unless its level is Immediate; its percentage is in pctVoting only',()=>{ const o=SFR().owners.slice(2);
  return (o[0].kind==='Company'&&o[1].kind==='Government'&&o[0].indirect===false&&o[1].indirect===true&&o.every(x=>x.pctEquity===''&&x.pctVoting!==''))||o; });
t('T11 mapping (rich) holdings[]: only affiliates organized abroad; no management ownership; a joint venture carries its purpose, controlling partner and technology sharing, a subsidiary carries none',()=>{ const h=SFR().holdings;
  const want=[{name:'Foreign Sub',country:'Freedonia',address:'3 Example Road',pct:'100',owner:'',mgmtOwned:false,mgmtDetail:'',jv:false,purpose:'',controlling:'',techShare:false},
    {name:'Venture JV',country:'Freedonia',address:'4 Example Road',pct:'25',owner:'',mgmtOwned:false,mgmtDetail:'',jv:true,purpose:'Example venture',controlling:'Partner Co',techShare:true}];
  return JSON.stringify(h)===JSON.stringify(want)||h; });
t('T11 mapping (rich) mgmtForeign[]: foreign persons in a management position only (an observer-only person and a U.S. person are not listed); roles by name, the person\'s own clearance status, ties blank',()=>{ const m=SFR().mgmtForeign;
  return (m.length===1&&m[0].name==='Lena Sample'&&m[0].title==='Director'&&m[0].citizenship==='Freedonia'&&m[0].immigration==='Work visa'&&m[0].status==='Excluded from classified access'&&m[0].ties===''&&/director/i.test(m[0].roles))||m; });
t('T11 mapping (rich) controls[]: foreign rights except observer and information rights, then one row for each person who reports to a foreign person; the basis map (debt covenant, informal understanding, reports-to rows use Other)',()=>{ const c=SFR().controls;
  const want=[{person:'Alpine Fictional Holdings',title:'',citizenship:'Ruritania',authority:'Veto or consent over decisions: annual budget',basis:'Contract, side letter or investor rights',consent:'Only with consent of others',consentForeign:true},
    {person:'Oak Sample Lender',title:'',citizenship:'Freedonia',authority:'Informal or oral understanding: Elect or appoint directors',basis:'Other',consent:'Alone',consentForeign:false}];
  const rep=c[2]; return (JSON.stringify(c.slice(0,2))===JSON.stringify(want)&&c.length===3&&rep.person==='Alpine Fictional Holdings'&&rep.basis==='Other'&&rep.consent===''&&rep.consentForeign===false&&/Rae Report/.test(rep.authority))||c; });
t('T11 mapping (rich) arrangements[]: the L9 rows, then a row for each contract-based foreign right (not governance-document rights), each foreign debt and each revenue source, so a derived Q5 Yes is supported',()=>{ const a=SFR().arrangements;
  const nat=a.map(x=>x.nature); return (a.length===6&&a[0].party==='Epsilon SA'&&a[0].sensitive===true&&a[0].pctIncome==='2'&&a[0].tech==='Parts'&&nat.filter(x=>/^Right held under: /.test(x)).length===3&&!a.some(x=>x.party==='Alpine Fictional Holdings'&&/Governance documents/.test(x.nature))
    &&a.some(x=>x.party==='Pine Sample Partners')&&a.some(x=>x.party==='Gamma Bank'&&/^Indebtedness, liability or obligation to a foreign person \(Financial institution\), organization as borrower, amount 1000000$/.test(x.nature))&&a.some(x=>x.party==='Delta Co'&&x.pctIncome==='6'&&x.nature==='Resale')
    &&a.every(x=>sameKeys(x,['party','country','address','nature','pctIncome','tech','sensitive','exportCtl','usgSupplier','usgDetail','substantial'])))||a; });
t('T11 mapping (rich) debts[], revenue and explain[9]: the debt rows, the revenue used for Q7 with its sources, and the user\'s other-factor descriptions one per line',()=>{ const sf=SFR();
  return (JSON.stringify(sf.debts)===JSON.stringify([{creditor:'Gamma Bank',country:'Freedonia',kind:'Financial institution',amount:'1000000',collateral:'None',convertible:false,conversionPct:'0',inDefault:false,controlCovenant:false}])
    &&JSON.stringify(sf.revenue)===JSON.stringify({fiscalYear:'2025',totalForeignPct:'20',sources:[{name:'Delta Co',country:'Freedonia',address:'5 Example Road',pct:'6',nature:'Resale'}]})&&JSON.stringify(sf.explain)===JSON.stringify({'9':'An example other factor\nA second example factor'}))||sf; });
const Q8_KEYS=['name','title','citizenship','immigration','status','foreignInterest','foreignAddress','jobForeign'];
t('T11 OD-6 (rich) individuals[]: the Q8 persons only (a person with a foreign role in a management position; an observer-only person is not one), with only the fields Q8 requires, foreignAddress included',()=>{ const i=SFR().individuals;
  return (i.length===1&&JSON.stringify(i[0])===JSON.stringify({name:'Lee Sample',title:'Vice President',citizenship:'US',immigration:'',status:'Cleared (personnel security clearance)',foreignInterest:'Beta GmbH',foreignAddress:'1 Example Strasse',jobForeign:'Director of a foreign subsidiary'})&&i.every(x=>Object.keys(x).every(k=>Q8_KEYS.includes(k))))||i; });
t('T11 OD-6: the Statement-only fields (business, details, relationship, time, visits, duties, nature, 18 U.S.C. 219 answer and detail, statement date) are not filled in any export; Q8 Yes comes with a person and the SF 328 tool decides whether the Statement is printed',()=>{
  const stmt=['business','details','relationship','pctTime','visits','dutiesUS','natureUS','agent219','agent219Detail','statementDate'];
  const bad=Object.keys(PX).flatMap(k=>PX[k].payload.sf328Record.individuals.flatMap(r=>stmt.filter(f=>r[f]!==undefined&&r[f]!==''))); return (!bad.length&&PX.rich.payload.evaluation.answers['8']==='yes'&&PX.rich.payload.sf328Record.answers['8']==='yes')||bad; });
t('T11 OD-6: the people the export lists under Q8 are exactly the people who make Q8 Yes, and a Q8 No export lists none',()=>{ return (PX.clean.payload.evaluation.answers['8']==='no'&&PX.clean.payload.sf328Record.individuals.length===0&&PX.rich.payload.sf328Record.individuals.length===1)||[PX.clean.payload.sf328Record.individuals.length]; });
t('T11 OD-6: REP-13 (the Schedule 13D conflict) is in the export of a publicly traded, cleared entity whose ownership changes, and not in the export of one that is not publicly traded',()=>{
  const has=k=>PX[k].payload.evaluation.reportingFindings.some(f=>f.rule==='REP-13');
  return (has('neg')&&has('rich')&&!has('clean')&&!has('unc'))||{neg:has('neg'),rich:has('rich'),clean:has('clean'),unc:has('unc')}; });
t('T11 mapping (clean): no row of any list carries an id, every list is a plain array of plain rows, and the clean export has the foreign parent and owners but no individuals',()=>{ const sf=PX.clean.payload.sf328Record;
  const lists=['owners','holdings','mgmtForeign','controls','arrangements','debts','individuals'].every(k=>Array.isArray(sf[k])&&sf[k].every(r=>r&&typeof r==='object'&&!('id' in r)))&&sf.revenue.sources.every(r=>!('id' in r))&&sf.submission.covered.every(r=>!('id' in r));
  return (lists&&sf.owners.length===3&&sf.individuals.length===0)||{lists,owners:sf.owners.length}; });
t('T11 mapping: every country and citizenship in the export is the effective country (the controller\'s country for a foreign-controlled row), never blank for a foreign owner',()=>{ const sf=PX.rich.payload.sf328Record;
  const bad=[...sf.owners,...sf.holdings,...sf.arrangements,...sf.debts,...sf.revenue.sources].filter(r=>!r.country).map(r=>r.name||r.party||r.creditor); return (!bad.length&&sf.owners.find(o=>o.name==='Birch Sample Fund').country==='Freedonia')||bad; });

/* ── the SF 328 tool, read-only (../sf328-ref). Loaded in jsdom exactly as this suite loads the page; skipped, with a printed SKIP, when the clone is not there. ── */
H('T11. Vocabularies and the cross-tool check against the SF 328 tool (read-only clone)');
const REF_DIR=process.env.SF328_REF?path.resolve(process.env.SF328_REF):path.join(HERE,'..','..','sf328-ref');
const REF_HTM=(()=>{ try{ const d=path.join(REF_DIR,'01_TOOL'); const f=fs.readdirSync(d).filter(n=>/^SF328_Interactive_v\d+\.\d+\.\d+\.HTM$/i.test(n)).sort(); return f.length?path.join(d,f[f.length-1]):null; }catch(e){ return null; } })();
let REFW=null, SFV=null;
if(REF_HTM){
  const dom=new JSDOM(fs.readFileSync(REF_HTM,'utf8'),{runScripts:'dangerously',pretendToBeVisual:true,url:'http://localhost/',virtualConsole:new VirtualConsole(),
    beforeParse(win){ try{ Object.defineProperty(win,'crypto',{value:crypto.webcrypto,configurable:true}); }catch(e){} win.TextEncoder=TextEncoder; win.TextDecoder=TextDecoder; installTripwire(win); win.indexedDB=newIdb(); win.IDBKeyRange=fdbMod.IDBKeyRange; }});
  REFW=dom.window; await REFW.eval('window.SF328_READY||0'); await sleep(300);
  SFV=JSON.parse(REFW.eval('JSON.stringify({blank:blankRecord(),org:ORG_TYPES,clear:CLEARANCE,us:US_TOKENS,schema:SCHEMA_VERSION,edition:FORM_EDITION,lists:Object.fromEntries(Object.entries(LISTS).map(function(e){return [e[0],e[1].fields.map(function(f){return {k:f.k,t:f.t||"",o:f.o||null};})];})),indiv:INDIV_FIELDS.map(function(f){return {k:f.k,t:f.t||"",o:f.o||null,req:!!f.req};})})'));
  console.log('  SF328_REF '+REF_HTM);
} else console.log('  SKIP  the SF 328 tool is not at '+REF_DIR+' (set SF328_REF to the clone): the vocabulary and cross-tool checks below do not run');
const optsOf=(list,k)=>{ const f=SFV.lists[list].find(x=>x.k===k); return f&&f.o; };
if(REF_HTM){
  t('T11 vocabularies: ORG_TYPES, CLEARANCE, US_TOKENS, the schema version, the form edition and the owner and debt kinds are the SF 328 tool\'s, value for value (DESIGN.md 2.4)',()=>{
    const mine=PR.J('({org:ORG_TYPES,clear:CLEARANCE,us:US_TOKENS,schema:SCHEMA_VERSION,edition:FORM_EDITION,owner:OWNER_KINDS,debt:listSpec("debts").fields.find(function(f){return f.k==="kind";}).o})');
    const bad=[]; if(JSON.stringify(mine.org)!==JSON.stringify(SFV.org)) bad.push('ORG_TYPES'); if(JSON.stringify(mine.clear)!==JSON.stringify(SFV.clear)) bad.push('CLEARANCE'); if(JSON.stringify(mine.us)!==JSON.stringify(SFV.us)) bad.push('US_TOKENS'); if(mine.schema!==SFV.schema) bad.push('SCHEMA_VERSION');
    if(mine.edition!==SFV.edition) bad.push('FORM_EDITION'); if(JSON.stringify(mine.owner)!==JSON.stringify(optsOf('owners','kind'))) bad.push('owner kinds'); if(JSON.stringify(mine.debt)!==JSON.stringify(optsOf('debts','kind'))) bad.push('debt kinds'); return !bad.length||bad; });
  t('T11 vocabularies: the right sources and "acts" options this tool offers include every SF 328 value (the extra sources, debt covenant and informal understanding, are mapped on export)',()=>{
    const mine=PR.J('(function(){var f=listSpec("rights").fields;return {basis:f.find(function(x){return x.k==="basis";}).o,acts:f.find(function(x){return x.k==="acts";}).o};})()');
    const miss=[...optsOf('controls','basis').filter(v=>!mine.basis.includes(v)).map(v=>'basis '+v),...optsOf('controls','consent').filter(v=>!mine.acts.includes(v)).map(v=>'acts '+v)]; return !miss.length||miss; });
  const sfVocabOk=sf=>{ const bad=[]; const ck=(list,rows)=>rows.forEach(r=>Object.keys(r).forEach(k=>{ const f=SFV.lists[list].find(x=>x.k===k); if(!f){ bad.push(list+'.'+k+' is not an SF 328 field'); return; } if(f.o&&!f.o.includes(r[k])) bad.push(list+'.'+k+'='+JSON.stringify(r[k])); if(f.t==='cb'&&typeof r[k]!=='boolean') bad.push(list+'.'+k+' is not a boolean'); }));
    Object.keys(sf).filter(k=>!(k in SFV.blank)).forEach(k=>bad.push('top-level '+k));
    ['org','submission','revenue'].forEach(g=>Object.keys(sf[g]).filter(k=>!(k in SFV.blank[g])).forEach(k=>bad.push(g+'.'+k)));
    if(!SFV.org.includes(sf.org.orgType)) bad.push('org.orgType='+sf.org.orgType); if(!['','No','Yes'].includes(sf.org.publiclyTraded)) bad.push('publiclyTraded');
    ['owners','holdings','mgmtForeign','controls','arrangements','debts'].forEach(l=>ck(l,sf[l])); ck('revenueSources',sf.revenue.sources); ck('covered',sf.submission.covered);
    sf.individuals.forEach(r=>Object.keys(r).forEach(k=>{ const f=SFV.indiv.find(x=>x.k===k); if(!f) bad.push('individuals.'+k+' is not a Statement field'); else if(f.o&&!f.o.includes(r[k])) bad.push('individuals.'+k+'='+r[k]); }));
    Object.keys(sf.explain).forEach(k=>{ if(!['1','2','3','4','5','6','7a','7b','8','9'].includes(k)) bad.push('explain.'+k); }); Object.keys(sf.answers).forEach(k=>{ if(!['1','2','3','4','5','6','7a','7b','8','9'].includes(k)) bad.push('answers.'+k); }); return bad; };
  Object.keys(PX).forEach(k=>t('T11 sf328Record ('+k+'): every key is a key of the SF 328 tool\'s blankRecord(), its lists and its Statement fields, and every option value is one of its vocabulary values (types of its checkboxes included)',()=>{ const bad=sfVocabOk(PX[k].payload.sf328Record); return !bad.length||bad; }));
  t('T11 sf328Record: the check above can fail (a made-up key, a value outside the vocabulary and a non-boolean checkbox are each reported)',()=>{ const sf=JSON.parse(JSON.stringify(PX.rich.payload.sf328Record)); sf.invented='x'; sf.owners[0].kind='Charity'; sf.holdings[0].jv='yes'; sf.controls[0].basis='Handshake'; const bad=sfVocabOk(sf); return (bad.length>=4&&bad.some(b=>/invented/.test(b))&&bad.some(b=>/Charity/.test(b))&&bad.some(b=>/boolean/.test(b))&&bad.some(b=>/Handshake/.test(b)))||bad; });
  /* run the SF 328 tool's own rules on each export */
  const MUST_NOT=['Q1-01','Q1-02','Q2-01','Q3-01','Q3-05','Q4-01','Q4-02','Q4-03','Q4-04','Q5-01','Q6-01','Q7-01','Q7-03','Q7-04','Q8-01'];
  const sfRules=text=>{ REFW.__rec=JSON.stringify(JSON.parse(text).payload.sf328Record); return JSON.parse(REFW.eval('(function(){var r=normalizeRecord(JSON.parse(window.__rec));return JSON.stringify({keys:Object.keys(r),n:r.individuals.length,f:validate(r).map(function(f){return {rule:f.rule||f.id,sev:f.sev,msg:f.msg};})});})()')); };
  const SFOUT={}; Object.keys(EX).forEach(k=>{ SFOUT[k]=sfRules(EX[k].text); });
  Object.keys(SFOUT).forEach(k=>t('T11 cross-tool ('+k+'): the SF 328 tool\'s normalizeRecord() accepts the export and its validate() raises none of Q1-01, Q1-02, Q2-01, Q3-01, Q3-05, Q4-01 to Q4-04, Q5-01, Q6-01, Q7-01, Q7-03, Q7-04, Q8-01',()=>{ const hit=SFOUT[k].f.filter(f=>MUST_NOT.includes(f.rule)).map(f=>f.rule+': '+f.msg); return (!hit.length&&SFOUT[k].n===PX[k].payload.sf328Record.individuals.length)||hit; }));
  t('T11 cross-tool (joint venture only): Q5 is Yes through Q5-D5 alone (no arrangement, right, debt or revenue source supports it), and the SF 328 tool accepts that export: no Q5-01 or Q2-02',()=>{
    const p=PX.jv.payload, why=p.evaluation.reasons['5'].map(r=>r.rule), sf=p.sf328Record;
    const hit=SFOUT.jv.f.filter(f=>/^(Q5-01|Q2-02)$/.test(f.rule)).map(f=>f.rule+': '+f.msg);
    return (p.evaluation.answers['5']==='yes'&&JSON.stringify(why)==='["Q5-D5"]'&&sf.arrangements.length===0&&sf.debts.length===0&&sf.revenue.sources.length===0&&sf.holdings.length===1&&sf.holdings[0].jv===true&&sf.holdings[0].techShare===true&&sf.answers['5']==='yes'&&!hit.length)||{why,hit,ans:p.evaluation.answers['5']}; });
  t('T11 cross-tool: the SF 328 tool sees the same answers, the same people and the same rows it was sent (normalizeRecord keeps every exported list and answer)',()=>{
    const bad=Object.keys(PX).filter(k=>{ const sf=PX[k].payload.sf328Record; REFW.__rec=JSON.stringify(sf); const o=JSON.parse(REFW.eval('(function(){var r=normalizeRecord(JSON.parse(window.__rec));return JSON.stringify({a:r.answers,n:["owners","holdings","mgmtForeign","controls","arrangements","debts","individuals"].map(function(l){return r[l].length;}),cert:r.cert,legal:r.org.legalName,status:r.status});})()'));
      return JSON.stringify(o.a)!==JSON.stringify(sf.answers)||JSON.stringify(o.n)!==JSON.stringify(['owners','holdings','mgmtForeign','controls','arrangements','debts','individuals'].map(l=>sf[l].length))||o.legal!==sf.org.legalName||o.cert.repName!==''||o.status!=='draft'; }); return !bad.length||bad; });
  t('T11 cross-tool: the SF 328 tool catches an inconsistent export (the check can fail): a copy with Q1 forced to No raises Q1-01, a copy with Q8 No raises Q8-01',()=>{
    const sf=JSON.parse(JSON.stringify(PX.rich.payload.sf328Record)); sf.answers['1']='no'; sf.answers['8']='no'; REFW.__rec=JSON.stringify(sf);
    const ids=JSON.parse(REFW.eval('(function(){var r=normalizeRecord(JSON.parse(window.__rec));return JSON.stringify(validate(r).map(function(f){return f.rule||f.id;}));})()')); return (ids.includes('Q1-01')&&ids.includes('Q8-01'))||ids; });
  console.log('  SF 328 findings by export (information): '+Object.keys(SFOUT).map(k=>k+': '+[...new Set(SFOUT[k].f.map(f=>f.rule))].join(' ')).join(' | '));
} else {
  t('T11 SKIP: the SF 328 tool clone is not present, so the vocabulary and cross-tool checks were not run',()=>true);
}

/* ═══════════════ T11 (S10) through real events: the adopt dialog, the adopted result page, the export dialog, the download, reopen ═══════════════ */
H('T11. The adopt and export dialogs, the download and reopen through real events (T8 and T13 for these views)');
const S10_UI=F5(BARE(c=>{ c.entity.legalName='<i id="s10pwnE">Hostile Entity</i> LLC'; c.entity.publiclyTraded='Yes'; addO(c,{id:'oA',name:'Fictional Owner A',pctEquity:'6',pctVoting:'6'}); })); S10_UI.id='scn-s10-ui';
const HOSTILE_S='<b id="s10pwnS">Hostile scenario</b>', HOSTILE_N='<img id="s10pwnN" src=x onerror="window.__PWN=1">', HOSTILE_T='Senior <u id="s10pwnT">Official</u>';
const TODAY10=()=>new Date().toISOString().slice(0,10);
const reasonsOf=(S,id)=>[...S.D.querySelectorAll('#'+id+' li')].map(l=>l.textContent);
const noInjected=(S,sel)=>{ const root=S.D.querySelector(sel); return !!root&&!root.querySelector('[id^="s10pwn"],img,script,iframe,svg')&&S.E('window.__PWN')===undefined; };
const onlyTags=(S,sel,tags)=>{ const els=[...S.D.querySelectorAll(sel+' *')]; return els.every(e=>tags.includes(e.tagName.toLowerCase())); };
let U;
await ta('T11 UI: a draft result page has Mark adopted and neither Export nor Reopen; the adopt dialog opens with what is open now (the unanswered substance check) and Cancel leaves the scenario a draft',async()=>{
  U=await openScnPage(newIdb(),S10_UI); U.w.print=function(){ U.w.__PRINTS=(U.w.__PRINTS||0)+1; };
  U.w.eval('window.__CALLS=[];["scenarioAddOp","scenarioUpdateOp","scenarioRemoveOp"].forEach(function(n){var f=window[n];window[n]=function(){window.__CALLS.push(n);return f.apply(this,arguments);};});');
  U.byId('navScenarios').click(); await newScn(U,'Open scenario'); U.byId('scnTabResult').click();
  const buttons=!!U.D.getElementById('btnAdopt')&&!U.D.getElementById('btnExport')&&!U.D.getElementById('btnReopen')&&!U.D.getElementById('resAdoption');
  U.byId('btnAdopt').click(); await waitFor(()=>U.D.getElementById('adoptDialog'),'the adopt dialog');
  const reasons=reasonsOf(U,'adoptReasons'), title=U.D.querySelector('#adoptReasons .fh').textContent;
  U.byId('adoptCancel').click(); await sleep(20);
  return (buttons&&/Open now/.test(title)&&reasons.some(x=>/^SC-00: .*not answered/.test(x))&&!U.D.getElementById('adoptDialog')&&U.E('CUR.scenarios[0].status')==='draft'&&U.E('CUR.scenarios[0].adoption')===null)||{buttons,title,reasons}; });
await ta('T11 UI: the adopt dialog of an answerable scenario carries the three statements and the disclaimer verbatim (T8), the attestation text of DESIGN.md 2.7, an unchecked checkbox and a text date field; a hostile scenario name is only text (T13)',async()=>{
  U.byId('scnBack').click(); await newScn(U,HOSTILE_S);
  U.byId('srow-oA').querySelector('[data-act="srem"]').click(); await waitFor(()=>U.E('CUR.scenarios[1].ops.length')===1,'the remove op'); pickAll(U); await confirmSc(U); U.byId('scnTabResult').click();
  U.byId('btnAdopt').click(); await waitFor(()=>U.D.getElementById('adoptDialog'),'the adopt dialog');
  const h2=U.D.querySelector('#adoptDialog h2').textContent;
  const r={stm:stmOk(U,'#adoptStatements'),att:U.byId('adoptAttestText').textContent===DESIGN_ATTEST,dateType:U.byId('adoptDate').type,cb:U.byId('adoptAttest').type==='checkbox'&&!U.byId('adoptAttest').checked,name:U.byId('adoptName').type,title:U.byId('adoptTitle').type,clean:!U.D.getElementById('adoptReasons'),
    h2:h2==='Mark adopted: '+HOSTILE_S,safe:noInjected(U,'#adoptDialog'),stmN:U.D.querySelectorAll('#adoptStatements [data-statement]').length};
  return (r.stm&&r.att&&r.dateType==='text'&&r.cb&&r.name==='text'&&r.title==='text'&&r.clean&&r.h2&&r.safe&&r.stmN===4)||r; });
await ta('T11 UI: Mark adopted with nothing entered is refused in the dialog and each reason is named: ADP-01 and ADP-02 (not confirmed, no name, no title); nothing is adopted',async()=>{
  U.byId('adoptConfirm').click(); await sleep(20);
  const rs=reasonsOf(U,'adoptReasons'), t=U.D.querySelector('#adoptReasons .fh').textContent;
  return (U.D.getElementById('adoptDialog')&&/^Not adopted: 2 reasons$/.test(t)&&rs.some(x=>/^ADP-01: .*no adoption date/.test(x))&&rs.some(x=>/^ADP-02: .*not confirmed.*no name is entered.*no title is entered/.test(x))&&U.E('CUR.scenarios[1].status')==='draft'&&U.E('CUR.scenarios[1].adoption')===null&&onlyTags(U,'#adoptReasons',['div','ul','li'])&&noInjected(U,'#adoptReasons'))||{t,rs}; });
const setAd=(d,n,ti,c)=>{ U.byId('adoptDate').value=d; U.byId('adoptName').value=n; U.byId('adoptTitle').value=ti; U.byId('adoptAttest').checked=c; };
await ta('T11 UI: an invalid date, a future date, an unticked attestation and a blank name or title are each refused with their own reason (DATA-02, ADP-02), the dialog staying open',async()=>{
  const cases=[['2026-02-30','Ann Example','Senior Official',true,/DATA-02: .*not a real date/],['2999-12-31','Ann Example','Senior Official',true,/DATA-02: .*after today/],[TODAY10(),'Ann Example','Senior Official',false,/ADP-02: .*not confirmed/],
    [TODAY10(),'','Senior Official',true,/ADP-02: .*no name is entered/],[TODAY10(),'Ann Example','',true,/ADP-02: .*no title is entered/]];
  const bad=[]; for(const [d,n,ti,c,re] of cases){ setAd(d,n,ti,c); U.byId('adoptConfirm').click(); await sleep(15); const rs=reasonsOf(U,'adoptReasons'); if(!(rs.length===1&&re.test(rs[0])&&U.D.getElementById('adoptDialog')&&U.E('CUR.scenarios[1].status')==='draft')) bad.push([d,n,ti,c,rs]); }
  return !bad.length||bad; });
await ta('T11 UI: a valid entry adopts: the dialog closes, the result page is the adopted page (Export and Reopen, no Mark adopted), shows the adoption (date, hostile name and title as text), the statements and Negated; creating no op; hostile text is escaped (T13)',async()=>{
  setAd(TODAY10(),HOSTILE_N,HOSTILE_T,true); U.byId('adoptConfirm').click(); await waitFor(()=>!U.D.getElementById('adoptDialog'),'the dialog to close'); await sleep(30);
  const adopt=U.D.getElementById('resAdoption'); const at=U.E('CUR.scenarios[1].adoption');
  const r={st:U.E('CUR.scenarios[1].status'),btn:!!U.D.getElementById('btnExport')&&!!U.D.getElementById('btnReopen')&&!U.D.getElementById('btnAdopt'),date:U.byId('resAdoptedDate').textContent,txt:adopt.textContent,att:U.byId('resAttestText').textContent===DESIGN_ATTEST,stored:at.attest.byName===HOSTILE_N&&at.attest.byTitle===HOSTILE_T,
    cls:U.byId('resClass').textContent,stm:stmOk(U,'#resStatements'),ed:U.byId('resEdition').textContent,calls:U.E('window.__CALLS.length'),rep13:!!U.D.querySelector('#scnResult [data-rule="REP-13"]'),audit:U.E('CUR.audit.some(function(a){return a.action==="Scenario adopted";})'),
    ttl:U.byId('resTitle').textContent,safe:noInjected(U,'#scnResult')};
  return (r.st==='adopted'&&r.btn&&r.date===TODAY10()&&r.txt.includes('by '+HOSTILE_N+', '+HOSTILE_T)&&r.att&&r.stored&&r.cls==='Negated'&&r.stm&&r.ed==='SF 328 (Rev. 7/2026)'&&r.calls===1&&r.rep13&&r.audit&&r.ttl==='Result: '+HOSTILE_S&&r.safe)||r; });
await ta('T11 UI: the adopted scenario\'s editor is read-only: every control is disabled or absent (no Add, Change, Remove or Undo), and forcing a value in through events changes nothing (no op, no revision, no audit entry)',async()=>{
  U.byId('scnTabEdit').click(); const pane=U.byId('scnEditPane'); const live=[...pane.querySelectorAll('input,select,textarea,button')].filter(e=>!e.disabled);
  const acts=[...pane.querySelectorAll('[data-act]')].map(b=>b.dataset.act);
  const before=U.E('JSON.stringify(CUR.scenarios[1])'); const n0=U.E('CUR.audit.length');
  const els=[...pane.querySelectorAll('input,select,textarea')]; els.forEach(e=>{ e.disabled=false; if(e.type==='checkbox'||e.type==='radio'){ e.checked=!e.checked; } else if(e.tagName==='SELECT'){ if(e.options.length>1) e.selectedIndex=e.options.length-1; } else e.value='forced'; U.fire(e,'input'); U.fire(e,'change'); });
  await sleep(40); const after=U.E('JSON.stringify(CUR.scenarios[1])');
  return (live.length===0&&!acts.some(a=>['sadd','schange','srem','sundo'].includes(a))&&els.length>20&&before===after&&U.E('CUR.audit.length')===n0&&U.E('window.__CALLS.length')===1)||{live:live.map(e=>e.id||e.tagName),acts,n:els.length,same:before===after}; });
await ta('T11 UI: the scenario list shows the adopted scenario with Open only (no Rename, Set aside or Delete); Open leads back to it',async()=>{
  U.byId('scnBack').click(); const cards=[...U.D.querySelectorAll('#scnList [data-scn]')]; const adopted=cards[1]; const acts=[...adopted.querySelectorAll('[data-act]')].map(b=>b.dataset.act); const chip=adopted.querySelector('.chip').textContent;
  return (acts.join()==='sopen'&&chip==='Adopted'&&cards[0].querySelectorAll('[data-act]').length===4)||{acts,chip}; });
await ta('T11 UI: the export dialog shows what is exported (edition, entity, scenario, adoption, outcome, tier, the substance check, the ten items, the row counts), the CUI note ADP-05, the statements verbatim, no refusal; hostile text is only text (T13)',async()=>{
  U.D.querySelector('#scnList [data-scn]:nth-child(2) [data-act="sopen"]').click(); await waitFor(()=>U.D.getElementById('scnTabResult'),'the scenario page'); U.byId('scnTabResult').click();
  U.byId('btnExport').click(); await waitFor(()=>U.D.getElementById('exportDialog'),'the export dialog');
  const rows=[...U.D.querySelectorAll('#expSummaryTable tr')].map(tr=>[...tr.children].map(td=>td.textContent)); const row=l=>(rows.find(x=>x[0]===l)||[])[1];
  const note=U.D.querySelector('#expNotes [data-rule="ADP-05"]');
  const ocRow=rows.length?[...U.D.querySelectorAll('#expSummaryTable tr')].find(tr=>tr.children[0].textContent==='Outcome'):null; const ocWant=U.J('(function(){var o=scenarioResult(CUR,CUR.scenarios[1]).outcome;return [o.label,o.definition,o.negatedLine];})()');   /* M-5: the class label, its definition and the Negated sentence, one line each */
  const r={ed:row('Form edition'),ent:row('Entity'),scn:row('Scenario'),ad:row('Adopted'),oc:ocRow?[...ocRow.children[1].children].map(d=>d.textContent):null,sc:row('Substance check'),q1:row('Q1: Foreign ownership of 5% or more'),n:rows.length,own:row('Foreign owners and parents exported'),adp5:note&&note.textContent,adp4:!!U.D.querySelector('#expNotes [data-rule="ADP-04"]'),stm:stmOk(U,'#expStatements'),reasons:!!U.D.getElementById('expReasons'),safe:noInjected(U,'#exportDialog'),h2:U.D.querySelector('#exportDialog h2').textContent,notExp:U.byId('expNotExported').textContent};
  return (r.ed==='SF 328 (Rev. 7/2026)'&&r.ent==='<i id="s10pwnE">Hostile Entity</i> LLC (CAGE 1ABC2)'&&r.scn===HOSTILE_S&&r.ad===TODAY10()+' by '+HOSTILE_N+', '+HOSTILE_T&&JSON.stringify(r.oc)===JSON.stringify(ocWant)&&ocWant[0]==='Negated'&&ocWant[2]===PR.E('NEGATED_LINE')&&r.sc==='Complete and current'&&/^Yes \(baseline: Yes\)$|^No \(baseline: Yes\)$/.test(String(row(rows.find(x=>/^Q1/.test(x[0]))[0])))&&r.n>=20
    &&/CUI \(PROPIN, FEDCON\)/.test(r.adp5)&&/does not encrypt/.test(r.adp5)&&!r.adp4&&r.stm&&!r.reasons&&r.safe&&r.h2==='Export for the SF 328 tool: '+HOSTILE_S&&/Not exported: certification and signatures/.test(r.notExp))||r; });
await ta('T11 UI: Download writes one JSON file through a Blob (URL.createObjectURL stubbed, no network): its text is the envelope, the SHA-256 verifies, the audit entry is written, and the dialog closes',async()=>{
  U.w.eval('window.__BLOBS=[];URL.createObjectURL=function(b){window.__BLOBS.push(b);return "blob:fake/1";};URL.revokeObjectURL=function(){};');
  const n0=U.E('CUR.audit.length'); U.byId('expDownload').click(); await waitFor(()=>U.E('window.__BLOBS.length')===1&&!U.D.getElementById('exportDialog'),'the download');
  const blob=U.w.__BLOBS[0]; const txt=await new Promise((res,rej)=>{ const fr=new U.w.FileReader(); fr.onload=()=>res(fr.result); fr.onerror=()=>rej(fr.error); fr.readAsText(blob); });
  const e=JSON.parse(txt), dl=U.E('window.__lastDownload'); const bytes=Buffer.from(Array.from(U.w.__lastDownload.bytes)).toString('utf8');
  const sha=crypto.createHash('sha256').update(JSON.stringify(e.payload)).digest('hex'); const aud=U.J('CUR.audit.slice(-1)[0]');
  return (blob.type==='application/json'&&blob.size===Buffer.byteLength(txt)&&bytes===txt&&e.format==='foci-prep-sf328-handoff'&&e.sha256===sha&&e.payload.evaluation.outcome.cls==='negated'&&e.payload.scenario.adoption.attest.byName===HOSTILE_N&&/^FOCI_Prep_handoff_.+_\d{8}\.json$/.test(dl.name)&&!/[^A-Za-z0-9._-]/.test(dl.name)&&dl.type==='application/json'
    &&U.E('CUR.audit.length')===n0+1&&aud.action==='Exported for the SF 328 tool'&&aud.detail.includes(sha)&&aud.detail.includes(dl.name)&&U.E('window.__CALLS.length')===1&&NET_CALLS.length===0&&U.E('CUR.scenarios[1].status')==='adopted')||{type:blob.type,name:dl.name,aud,same:bytes===txt}; });
await ta('T11 UI: a baseline edit after adoption: the export dialog now shows ADP-04, the result and the substance check are unchanged and not stale, and a second download is the same payload and hash',async()=>{
  const cls0=U.byId('resClass').textContent; U.E('CUR.baseline.owners.push({id:"late",name:"Late Owner",country:"Ruritania",pctEquity:"9",pctVoting:"9"});CUR.entity.address="9 Late Road";');
  U.E('renderScenarios()'); U.byId('scnTabResult').click(); const r1=U.byId('resClass').textContent; const adpOnPage=!!U.D.querySelector('#scnResult [data-rule="ADP-04"]');
  U.byId('btnExport').click(); await waitFor(()=>U.D.getElementById('exportDialog'),'the dialog'); const adp4=U.D.querySelector('#expNotes [data-rule="ADP-04"]'); const adp5=!!U.D.querySelector('#expNotes [data-rule="ADP-05"]');
  U.w.__BLOBS.length=0; U.byId('expDownload').click(); await waitFor(()=>U.E('window.__BLOBS.length')===1,'the second download');
  const t2=await new Promise(res=>{ const fr=new U.w.FileReader(); fr.onload=()=>res(fr.result); fr.readAsText(U.w.__BLOBS[0]); }); const p2=JSON.parse(t2).payload;
  return (cls0==='Negated'&&r1==='Negated'&&adpOnPage&&adp4&&/baseline has changed since/.test(adp4.textContent)&&adp5&&p2.entity.legalName==='<i id="s10pwnE">Hostile Entity</i> LLC'&&p2.sf328Record.owners.length===0&&p2.sf328Record.org.address===''&&U.E('substanceCheck(CUR,CUR.scenarios[1]).complete')===true)||{cls0,r1,adpOnPage,adp4:adp4&&adp4.textContent,p2o:p2.sf328Record.owners.length}; });
await ta('T11 UI: an adopted scenario that is not exportable (tampered: no name with the attestation) shows its reasons in the export dialog and Download refuses: no file, no audit entry',async()=>{
  U.E('CUR.scenarios[1].adoption.attest.byName=""'); U.E('renderScenarios()'); U.byId('scnTabResult').click(); U.byId('btnExport').click(); await waitFor(()=>U.D.getElementById('exportDialog'),'the dialog');
  const pre=reasonsOf(U,'expReasons'); const n0=U.E('CUR.audit.length'); U.w.__BLOBS.length=0; U.byId('expDownload').click(); await sleep(60); const post=reasonsOf(U,'expReasons'); const title=U.D.querySelector('#expReasons .fh').textContent;
  const r={pre,post,title,blobs:U.w.__BLOBS.length,audit:U.E('CUR.audit.length')-n0,open:!!U.D.getElementById('exportDialog')};
  U.byId('expCancel').click(); await sleep(20); U.E('CUR.scenarios[1].adoption.attest.byName='+JSON.stringify(HOSTILE_N)); 
  return (pre.some(x=>/ADP-02: no name is entered/.test(x))&&post.some(x=>/ADP-02: no name is entered/.test(x))&&/^Not exported: \d+ reasons?$/.test(title)&&r.blobs===0&&r.audit===0&&r.open&&!U.D.getElementById('exportDialog'))||r; });
await ta('T11 UI: the printed report and the comparison view of an adopted scenario carry the three statements and the disclaimer (T8)',async()=>{
  U.E('renderScenarios()'); U.byId('scnTabResult').click(); const p0=U.E('window.__PRINTS||0'); U.byId('btnPrintResult').click(); await sleep(30);
  const printed=U.E('window.__PRINTS||0')===p0+1&&stmOk(U,'#printArea'); U.byId('navCompare').click(); await sleep(20); const cmp=stmOk(U,'#compareView')&&/Adopted|Negated/.test(U.byId('compareView').textContent); U.byId('navScenarios').click(); await sleep(20);
  return (printed&&cmp)||{printed,cmp,stm:stmOf(U,'#printArea').length}; });
await ta('T11 UI: Reopen as draft asks first (declining keeps the adoption), then clears the adoption, writes the audit entries, returns to the editor and the page offers Mark adopted again; no op is created',async()=>{
  U.byId('scnTabResult').click(); const n0=U.E('window.__CONFIRM_LOG.length'); U.w.__CONFIRM=false; U.byId('btnReopen').click(); await waitFor(()=>U.E('window.__CONFIRM_LOG.length')===n0+1,'the confirmation'); await sleep(20);
  const kept=U.E('CUR.scenarios[1].status')==='adopted'&&U.E('CUR.scenarios[1].adoption')!==null&&!!U.D.getElementById('btnReopen');
  U.w.__CONFIRM=true; U.byId('btnReopen').click(); await waitFor(()=>U.E('CUR.scenarios[1].status')==='draft','the reopen'); await sleep(20);
  const sa=U.J('CUR.scenarios[1].audit.slice(-1)[0]'), ra=U.J('CUR.audit.slice(-1)[0]');
  U.byId('scnTabResult').click();
  return (kept&&U.E('CUR.scenarios[1].adoption')===null&&sa.action==='Reopened as draft'&&/by <img/.test(sa.detail)&&ra.action==='Scenario reopened as draft'&&!!U.D.getElementById('scnEditPane')&&!!U.D.getElementById('btnAdopt')&&!U.D.getElementById('btnExport')&&U.E('window.__CALLS.length')===1)||{kept,sa,ra}; });
await ta('T11 UI: after the reopen the check is stale (the baseline was edited) and the scenario can be edited again; Mark adopted is refused until the check is confirmed again, naming the stale check',async()=>{
  U.byId('scnTabResult').click(); U.byId('btnAdopt').click(); await waitFor(()=>U.D.getElementById('adoptDialog'),'the dialog'); const rs=reasonsOf(U,'adoptReasons'); U.byId('adoptCancel').click(); await sleep(20);
  U.byId('scnTabEdit').click(); const editable=!U.byId('scnName').disabled&&!!U.D.querySelector('#scnEditPane [data-act="sadd"]');
  return (rs.some(x=>/SC-00: .*earlier version/.test(x))&&editable)||{rs,editable}; });
await ta('T11 UI: no network call was made by the adopt, export, download and reopen flows (the tripwire recorded nothing)',async()=>{ U.close(); return NET_CALLS.length===0||NET_CALLS.slice(); });

/* ═══════════════ T10 (S10): the new controls create no scenario op ═══════════════ */
H('T10 (S10). Mark adopted, Export, Reopen as draft and the dialogs create no scenario op');
const S10_KEYS=['act:sadopt','act:sexport','act:sreopen','button:#adoptConfirm','button:#adoptCancel','input:#adoptAttest','button:#expDownload','button:#expCancel'];
const S11_KEYS=['button:#btnBackup','button:#btnImport','input:#impFile','act:snext'];
t('T10 (S10) the allowed list names the S10 controls: Mark adopted, Export, Reopen as draft, and the adopt and export dialog buttons and checkbox',()=>S10_KEYS.every(k=>ALLOWED_CTL[k])||S10_KEYS.filter(k=>!ALLOWED_CTL[k]));
t('T10 (S11) the allowed list names the S11 controls: Full backup, Import backup, the backup file chooser and Start next baseline',()=>S11_KEYS.every(k=>ALLOWED_CTL[k])||S11_KEYS.filter(k=>!ALLOWED_CTL[k]));
await ta('T10 (S10) dynamic: every control of the adopted result page, the adopted editor, the scenario list, a draft result page, the adopt dialog and the export dialog is on the allowed list; each S10 control, clicked, calls no op function and leaves every scenario\'s ops as they were (confirmations declined)',async()=>{
  const S=await openScnPage(newIdb(),S10_UI); S.w.print=function(){}; S.w.__CONFIRM=false; S.w.__PROMPT=null;
  const made=S.E('(function(){var a=createScenario(CUR,"T10 adopted");scenarioAddOp(CUR,a.id,{op:"remove",list:"owners",rowId:"oA"});SC_IDS.forEach(function(q){setScAnswer(CUR,a.id,q,"no");});confirmSubstanceCheck(CUR,a.id);var r=adoptScenario(CUR,a.id,{date:todayIso(),confirmed:true,byName:"Ann Example",byTitle:"Senior Official"});createScenario(CUR,"T10 draft");return r.ok;})()');
  if(made!==true){ S.close(); return 'could not adopt the fixture scenario'; }
  S.w.eval('window.__ORIG=JSON.stringify(CUR.scenarios);window.__CALLS=[];["scenarioAddOp","scenarioUpdateOp","scenarioRemoveOp"].forEach(function(n){var f=window[n];window[n]=function(){window.__CALLS.push(n);return f.apply(this,arguments);};});');
  const id=S.E('CUR.id'); const esc=()=>{ S.w.document.dispatchEvent(new S.w.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true})); };
  const reset=()=>{ esc(); S.w.eval('window.__CALLS=[];if(CUR){CUR.scenarios=JSON.parse(window.__ORIG);}'); };
  const toList=async()=>{ if(!S.D.getElementById('scnList')){ S.byId('navScenarios').click(); } const b=S.D.getElementById('scnBack'); if(b) b.click(); await waitFor(()=>S.D.getElementById('scnList'),'the list'); };
  const openNth=async(n,tab)=>{ await toList(); S.D.querySelectorAll('#scnList [data-scn]')[n].querySelector('[data-act="sopen"]').click(); await waitFor(()=>S.D.getElementById('scnTabResult'),'the scenario page'); S.byId(tab==='edit'?'scnTabEdit':'scnTabResult').click(); };
  const VIEWS=[['scenario list',toList],['adopted result page',()=>openNth(0,'result')],['adopted editor',()=>openNth(0,'edit')],['draft result page',()=>openNth(1,'result')],
    ['adopt dialog',async()=>{ await openNth(1,'result'); S.byId('btnAdopt').click(); await waitFor(()=>S.D.getElementById('adoptDialog'),'the adopt dialog'); }],
    ['export dialog',async()=>{ await openNth(0,'result'); S.byId('btnExport').click(); await waitFor(()=>S.D.getElementById('exportDialog'),'the export dialog'); }]];
  const problems=[], seen={}; let clicked=0;
  for(const [name,enter] of VIEWS){
    reset(); await enter(); const n=ctlList(S).length; if(n<3) problems.push(name+': only '+n+' controls');
    for(let i=0;i<n;i++){
      reset(); await enter(); const el=ctlList(S)[i]; if(!el) continue; const key=ctlKey(el); seen[key]=(seen[key]||0)+1;
      if(!ALLOWED_CTL[key]){ problems.push(name+' #'+i+': not on the allowed list: '+key); continue; }
      if(!S10_KEYS.includes(key)&&!S11_KEYS.includes(key)) continue;
      const before=S.E('JSON.stringify(CUR.scenarios.map(function(s){return s.ops;}))'); S.w.eval('window.__CALLS=[]');
      try{ el.click(); }catch(e){ problems.push(name+' '+key+': threw '+e.message); } await sleep(25); const calls=S.J('window.__CALLS'); const after=S.E('JSON.stringify(CUR.scenarios.map(function(s){return s.ops;}))'); esc();
      if(calls.length||before!==after) problems.push(name+' #'+i+' '+key+': calls '+JSON.stringify(calls)+(before!==after?', ops changed':'')); clicked++; } }
  const must=['act:sadopt','act:sexport','act:sreopen','button:#adoptConfirm','button:#adoptCancel','input:#adoptAttest','button:#expDownload','button:#expCancel','button:#btnBackup','button:#btnImport','act:snext']; const missing=must.filter(k=>!seen[k]); S.close();
  return (!problems.length&&!missing.length&&clicked>=11)||{problems:problems.slice(0,6),np:problems.length,missing,clicked}; },300000);
t('T10 (S10) static: adoptScenario, reopenScenario, exportScenario and the two dialogs never call scenarioAddOp, scenarioUpdateOp or scenarioRemoveOp, and push no op',()=>{
  const bad=['adoptionRefusals','adoptScenario','reopenScenario','snapshotOf','exportRefusals','exportScenario','runExport','buildSf328Record','buildEvaluationExport','openAdoptDialog','openExportDialog'].map(n=>[n,fnSrc(n)]).filter(([n,s])=>!s||/\b(scenarioAddOp|scenarioUpdateOp|scenarioRemoveOp)\b|\.ops\.(push|splice|unshift)\b|\.ops\s*=[^=]/.test(s)).map(x=>x[0]); return !bad.length||bad; });

/* ═══════════════ T12. Storage round trip; the backup and restore cases (S11) follow the localStorage fallback ═══════════════ */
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

/* ═══════════════ T12 (S11). Backup and restore ═══════════════ */
/* DESIGN.md 11 and 14 (T12): format, SHA-256 and count, refusal before anything is shown, prototype keys, newer replaces older, the 20 MB limit. Fictitious data only. */
H('T12 (S11). Backup and restore: format, round trip, integrity and count refusal, tampering, prototype keys, newer replaces older, the 20 MB limit');
const MAXB=20*1024*1024;
const sha256=s=>crypto.createHash('sha256').update(s).digest('hex');
const resign=o=>{ o.count=o.records.length; o.sha256=sha256(JSON.stringify(o.records)); return o; };   // a file edited and signed again: what a careful forger would write
const pgx=(S,body)=>S.E('(async function(){'+body+'})().then(function(x){return JSON.stringify(x===undefined?null:x);})').then(JSON.parse);
const stripVol=o=>{ o=JSON.parse(JSON.stringify(o)); delete o.audit; delete o.updated; return JSON.stringify(o); };
const FULL=F5(RICH_MUT); FULL.id='s11-full';
const S11PRE='var REC='+JSON.stringify(JSON.stringify(FULL))+';var R=normalizeRecord(JSON.parse(REC));var S=createScenario(R,"Backup scenario");scenarioAddOp(R,S.id,{op:"update",list:"owners",rowId:"o1",fields:{pctEquity:"3",pctVoting:"3"},note:"A fictional holder sold shares"});'
 +'var YES='+JSON.stringify(RICH_MUT.scYes)+';SC_IDS.forEach(function(x){if(YES.indexOf(x)<0){setScAnswer(R,S.id,x,"no");}else{setScAnswer(R,S.id,x,"yes");setScNote(R,S.id,x,"A fictional note");}});confirmSubstanceCheck(R,S.id);var IN={date:todayIso(),confirmed:true,byName:"Ann Example",byTitle:"Senior Official"};';
const ncount=S=>S.E('storeAll()').then(a=>a.length);
const logOf=S=>S.J('window.__CONFIRM_LOG.slice()');

const B1=await openPage(newIdb());
t('T12 (S11) the backup format string and the size limit are as designed, and tooBig is true only above the limit (not at it, not for a non-number)',()=>{
  return (B1.E('BACKUP_FORMAT')==='foci-prep-tool-backup'&&B1.E('MAX_IMPORT_BYTES')===MAXB&&B1.E('tooBig(MAX_IMPORT_BYTES)')===false&&B1.E('tooBig(MAX_IMPORT_BYTES+1)')===true&&B1.E('tooBig(0)')===false&&B1.E('tooBig("21000000")')===false&&B1.E('tooBig(undefined)')===false)||'constants'; });
let BK, BEFORE;
await ta('T12 (S11) a backup of a full record (scenarios, an adopted snapshot, a confirmed substance check) and a second record: the envelope has the format, count and SHA-256 of the records, the file is written once with the dated name',async()=>{
  const pre=await pgx(B1,S11PRE+'var a=adoptScenario(R,S.id,IN);var D=createScenario(R,"Draft kept");scenarioAddOp(R,D.id,{op:"remove",list:"owners",rowId:"o2",note:"A fictional fund exited"});R.id="s11-full";await storePut(R);'
    +'await storePut(normalizeRecord({id:"s11-second",entity:{legalName:"Second Fictional Co"}}));return {ok:a.ok,adopted:S.status,snap:!!(S.adoption&&S.adoption.snapshot),complete:substanceCheck(R,S).complete,n:(await storeAll()).length};');
  if(!(pre.ok&&pre.adopted==='adopted'&&pre.snap&&pre.complete&&pre.n===2)) return pre;
  BEFORE=await pgx(B1,'return {a:await storeGet("s11-full"),b:await storeGet("s11-second")};');
  BK=await B1.E('backupAll()'); const e=JSON.parse(BK); const dl=B1.J('({name:window.__lastDownload.name,type:window.__lastDownload.type})');
  return (e.format==='foci-prep-tool-backup'&&e.formatVersion===1&&e.release===B1.E('RELEASE_VERSION')&&e.count===2&&e.records.length===2&&/^[0-9a-f]{64}$/.test(e.sha256)&&e.sha256===sha256(JSON.stringify(e.records))
    &&/^FOCI_Prep_Tool_backup_\d{8}\.json$/.test(dl.name)&&dl.type==='application/json'&&e.records.some(r=>r.id==='s11-full'&&r.scenarios.some(s=>s.status==='adopted'&&s.adoption&&s.adoption.snapshot)))||{e:Object.keys(e),dl}; });
await ta('T12 (S11) restore into an empty store: both records come back equal (the baseline, scenarios, adoption with its frozen snapshot, substance check), an audit entry says it was imported, the adopted scenario still exports, and the dashboard lists both',async()=>{
  await B1.E('(async function(){await storeDel("s11-full");await storeDel("s11-second");})()'); B1.E('window.__CONFIRM_LOG.length=0');
  const n=await B1.E('importBackupText('+JSON.stringify(BK)+')'); const after=await pgx(B1,'return {a:await storeGet("s11-full"),b:await storeGet("s11-second")};');
  const re=await pgx(B1,'var R=await storeGet("s11-full");var s=R.scenarios.find(function(x){return x.status==="adopted";});var sc=substanceCheck(R,s);var x=await exportScenario(R,s.id);return {complete:sc.complete,stale:sc.stale,exp:x.ok,reasons:x.reasons};');
  const log=logOf(B1);
  return (n.add===2&&n.replace===0&&n.skip===0&&stripVol(after.a)===stripVol(BEFORE.a)&&stripVol(after.b)===stripVol(BEFORE.b)&&JSON.stringify(after.a.scenarios)===JSON.stringify(BEFORE.a.scenarios)&&after.a.audit.some(a=>a.action==='Imported from backup')
    &&re.complete===true&&re.stale===false&&re.exp===true&&B1.cards().length===2&&log.length===1&&/integrity check passed/.test(log[0])&&/2 new record/.test(log[0]))||{n,re,log,same:stripVol(after.a)===stripVol(BEFORE.a)}; });
await ta('T12 (S11) importing the same backup again changes nothing: every record is the same age or older, so all are skipped',async()=>{
  const n=await B1.E('importBackupText('+JSON.stringify(BK)+')'); return (n.add===0&&n.replace===0&&n.skip===2)||n; });
await ta('T12 (S11) newer replaces older: a file record with a later updated time replaces yours and is audited; a record of the same age is left alone',async()=>{
  const o=JSON.parse(BK); const r=o.records.find(x=>x.id==='s11-second'); r.entity.legalName='Newer Fictional Name'; r.updated='2999-01-01T00:00:00.000Z'; resign(o);
  const n=await B1.E('importBackupText('+JSON.stringify(JSON.stringify(o))+')'); const rec=await pgx(B1,'return await storeGet("s11-second");');
  return (n.add===0&&n.replace===1&&n.skip===1&&rec.entity.legalName==='Newer Fictional Name'&&rec.audit.some(a=>a.action==='Imported from backup'&&/replace/.test(a.detail)))||{n,name:rec.entity.legalName}; });
await ta('T12 (S11) older does not replace newer: a file record with an earlier updated time is skipped and your record keeps its text',async()=>{
  const o=JSON.parse(BK); const r=o.records.find(x=>x.id==='s11-second'); r.entity.legalName='Older Fictional Name'; r.updated='2000-01-01T00:00:00.000Z'; resign(o);
  const n=await B1.E('importBackupText('+JSON.stringify(JSON.stringify(o))+')'); const rec=await pgx(B1,'return await storeGet("s11-second");');
  return (n.replace===0&&n.skip===2&&n.add===0&&rec.entity.legalName==='Newer Fictional Name')||{n,name:rec.entity.legalName}; });
await ta('T12 (S11) the user may decline: Cancel on the confirmation imports nothing (the dialog says what would change first)',async()=>{
  const o=JSON.parse(BK); o.records.push(Object.assign(JSON.parse(JSON.stringify(o.records[1])),{id:'s11-extra'})); resign(o); const c0=await ncount(B1); B1.E('window.__CONFIRM=false'); B1.E('window.__CONFIRM_LOG.length=0');
  const n=await B1.E('importBackupText('+JSON.stringify(JSON.stringify(o))+')'); B1.E('window.__CONFIRM=true'); const log=logOf(B1);
  return (n.cancelled===true&&(await ncount(B1))===c0&&log.length===1&&/1 new record/.test(log[0]))||{n,log}; });
B1.close();

const B2=await openPage(newIdb());
await ta('T12 (S11) integrity: one byte changed in a record is refused with the integrity message, the refusal is the only thing shown (no count of records to add), and nothing is imported',async()=>{
  await pgx(B2,S11PRE+'R.id="s11-full";await storePut(R);await storePut(normalizeRecord({id:"s11-second",entity:{legalName:"Second Fictional Co"}}));'); const text=await B2.E('backupAll()'); await B2.E('storeDel("s11-second")'); await B2.E('storeDel("s11-full")');
  B2.E('window.__CONFIRM_LOG.length=0'); const c0=await ncount(B2);
  const bad=text.replace('Second Fictional Co','Second Fictional Cp'); if(bad===text||bad.length!==text.length) return 'the tampered text is not one byte different';
  const r=await B2.E('importBackupText('+JSON.stringify(bad)+')'); const log=logOf(B2);
  return (/integrity check/.test(r.refused)&&log.length===1&&log[0]===r.refused&&!/new record|will be added/.test(log[0])&&(await ncount(B2))===c0&&c0===0)||{r,log,c0}; });
await ta('T12 (S11) count: a file whose count differs from the records it holds is refused, whether the count or the records were edited, even when the hash still matches the records',async()=>{
  const ok1=JSON.parse(BK); const mk=f=>{ const o=JSON.parse(BK); f(o); return JSON.stringify(o); };
  const cases=[['count raised',mk(o=>{ o.count=5; })],['count lowered',mk(o=>{ o.count=1; })],['count as text',mk(o=>{ o.count='2'; })],['count removed',mk(o=>{ delete o.count; })],
    ['a record dropped, count kept (hash then fails too)',mk(o=>{ o.records.pop(); })],['a record dropped and count fixed, hash kept',mk(o=>{ o.records.pop(); o.count=1; })],['a record dropped, count and hash fixed: valid, one record',mk(o=>{ o.records.pop(); resign(o); })]];
  const out=[]; for(const [label,txt] of cases){ B2.E('window.__CONFIRM_LOG.length=0'); const c0=await ncount(B2); B2.E('window.__CONFIRM=false'); const r=await B2.E('importBackupText('+JSON.stringify(txt)+')'); B2.E('window.__CONFIRM=true'); const log=logOf(B2); out.push({label,refused:r.refused||null,cancelled:r.cancelled||false,n:log.length,same:(await ncount(B2))===c0}); }
  const refusedAll=out.slice(0,6).every(x=>x.refused&&x.n===1&&x.same); const countMsg=out.slice(0,4).every(x=>/holds/.test(x.refused)); const lastOk=out[6].cancelled===true&&!out[6].refused;
  return (refusedAll&&countMsg&&lastOk&&ok1.count===2)||out; });
await ta('T12 (S11) hash: a changed hash, a lowercase-to-uppercase hash, a missing hash and a changed record id are each refused; so are a wrong format, no records array, text that is not JSON and a value that is not text; each shows only the refusal and stores nothing',async()=>{
  const mk=f=>{ const o=JSON.parse(BK); f(o); return JSON.stringify(o); };
  const flip=h=>(h[0]==='0'?'1':'0')+h.slice(1);
  const cases=[['hash flipped',mk(o=>{ o.sha256=flip(o.sha256); }),/integrity/],['hash upper case',mk(o=>{ o.sha256=o.sha256.toUpperCase(); }),/integrity/],['hash removed',mk(o=>{ delete o.sha256; }),/integrity/],
    ['record id changed',mk(o=>{ o.records[0].id='s11-renamed'; }),/integrity/],['wrong format',mk(o=>{ o.format='foci-prep-tool-backup-x'; }),/not a FOCI Prep Tool backup/],['SF 328 tool format',mk(o=>{ o.format='sf328-backup'; }),/not a FOCI Prep Tool backup/],
    ['records not an array',mk(o=>{ o.records={}; }),/no records/],['not JSON','{"format":',/not JSON/],['empty text','',/not JSON/],['an array','[]',/not a FOCI Prep Tool backup/],['null JSON','null',/not a FOCI Prep Tool backup/]];
  const out=[]; for(const [label,txt,re] of cases){ B2.E('window.__CONFIRM_LOG.length=0'); const r=await B2.E('importBackupText('+JSON.stringify(txt)+')'); const log=logOf(B2); out.push({label,ok:re.test(String(r.refused))&&log.length===1&&log[0]===r.refused,msg:r.refused}); }
  B2.E('window.__CONFIRM_LOG.length=0'); const r2=await B2.E('importBackupText(null)'); const r3=await B2.E('importBackupText(12345)'); const log=logOf(B2);
  const bad=out.filter(x=>!x.ok); return (!bad.length&&/not text/.test(r2.refused)&&/not text/.test(r3.refused)&&log.length===2&&(await ncount(B2))===0)||{bad,r2,r3}; });
await ta('T12 (S11) readBackup itself refuses a tampered file by throwing (the check is in the reader, not only in the dialog), and returns the parsed backup for an intact one',async()=>{
  const bad=BK.replace('Second Fictional Co','Second Fictional Cp'); const r=await pgx(B2,'var o={};try{await readBackup('+JSON.stringify(bad)+');o.bad="no throw";}catch(e){o.bad=e.message;}var p=await readBackup('+JSON.stringify(BK)+');o.ok=p.count;return o;');
  return (/integrity/.test(r.bad)&&r.ok===2)||r; });
await ta('T12 (S11) prototype keys: a backup whose records carry __proto__, constructor and prototype keys at several depths (the record, the entity, the baseline, a row, a scenario and its operation) imports with none of them stored, and nothing is polluted',async()=>{
  const rec='{"id":"s11-hp","entity":{"legalName":"Proto Fictional Co","__proto__":{"polluted":"deep"}},"__proto__":{"polluted":"yes"},"constructor":{"c1":1},"prototype":{"p1":1},'
    +'"baseline":{"constructor":{"x":1},"owners":[{"id":"z","name":"N","prototype":{"y":1},"__proto__":{"q":1}}]},'
    +'"scenarios":[{"id":"sx","name":"S","__proto__":{"z":1},"ops":[{"id":"op1","op":"add","list":"owners","row":{"__proto__":{"r":1},"constructor":{"c":1},"id":"nr"}}]}]}';
  const r=await pgx(B2,'var names0=Object.getOwnPropertyNames(Object.prototype).sort().join();var recs=JSON.parse(\'['+rec.replace(/\\/g,'\\\\').replace(/'/g,"\\'")+']\');var t=await makeBackup(recs);var n=await importBackupText(t);var s=await storeGet("s11-hp");'
    +'var bad=[];(function walk(o,p){if(Array.isArray(o)){o.forEach(function(x,i){walk(x,p+"["+i+"]");});}else if(o&&typeof o==="object"){Object.keys(o).forEach(function(k){if(k==="__proto__"||k==="constructor"||k==="prototype")bad.push(p+"."+k);walk(o[k],p+"."+k);});}})(s,"rec");'
    +'return {raw:t.indexOf("__proto__")>=0&&t.indexOf("\\"prototype\\"")>=0&&t.indexOf("\\"constructor\\"")>=0,n:n,bad:bad,name:s.entity.legalName,pol:[({}).polluted,({}).q,({}).z,({}).r,({}).c,({}).c1,({}).p1,({}).y].filter(function(v){return v!==undefined;}),proto:Object.getOwnPropertyNames(Object.prototype).sort().join()===names0,ownProto:Object.prototype.hasOwnProperty.call(s,"__proto__")};');
  return (r.raw&&r.n.add===1&&!r.bad.length&&r.name==='Proto Fictional Co'&&!r.pol.length&&r.proto&&!r.ownProto)||r; });
await ta('T12 (S11) a record whose id is itself a prototype key (__proto__, constructor, prototype) is given a new id and imported as a new record; no stored id is a prototype key',async()=>{
  const r=await pgx(B2,'var recs=JSON.parse(\'[{"id":"__proto__","entity":{"legalName":"Id Proto A"}},{"id":"constructor","entity":{"legalName":"Id Proto B"}},{"id":"prototype","entity":{"legalName":"Id Proto C"}}]\');var t=await makeBackup(recs);var n=await importBackupText(t);var all=await storeAll();'
    +'return {n:n,ids:all.map(function(x){return x.id;}),names:all.filter(function(x){return /^Id Proto/.test(x.entity.legalName);}).map(function(x){return x.entity.legalName;}).sort()};');
  return (r.n.add===3&&JSON.stringify(r.names)==='["Id Proto A","Id Proto B","Id Proto C"]'&&!r.ids.some(i=>['__proto__','constructor','prototype'].includes(i)))||r; });
B2.close();

const B3=await openPage(newIdb());
const BIG=Array(MAXB+2).join('x');   // 20 MB + 1 characters
await ta('T12 (S11) size, text: text over 20 MB is refused before it is parsed (JSON.parse is never called on it), shows only the size refusal, and stores nothing; text of exactly 20 MB is not refused for size',async()=>{
  B3.w.__BIG=BIG; B3.E('window.__CONFIRM_LOG.length=0;window.__JP=0;window.__jpOrig=JSON.parse;JSON.parse=function(){window.__JP++;return window.__jpOrig.apply(JSON,arguments);};');
  const r=await B3.E('importBackupText(window.__BIG)'); const jp=B3.E('window.__JP'); const log=logOf(B3); B3.E('JSON.parse=window.__jpOrig;');
  const exact=await B3.E('importBackupText(window.__BIG.slice(1))'); const log2=logOf(B3);
  return (BIG.length===MAXB+1&&/larger than 20 MB/.test(r.refused)&&jp===0&&log.length===1&&log[0]===r.refused&&(await ncount(B3))===0&&/not JSON/.test(exact.refused)&&!/larger than/.test(exact.refused)&&log2.length===2)||{r,jp,exact:exact.refused}; });
await ta('T12 (S11) size, bytes: text under the limit in characters but over it in bytes (multi-byte characters) is refused for size; the same count of characters that fits in 20 MB is not',async()=>{
  B3.w.__MB=Array(7*1000*1000+1).join('\u20ac'); B3.w.__MS=Array(6*1000*1000+1).join('\u20ac'); B3.E('window.__CONFIRM_LOG.length=0');
  const big=await B3.E('importBackupText(window.__MB)'); const small=await B3.E('importBackupText(window.__MS)'); delete B3.w.__MB; delete B3.w.__MS;
  return (/larger than 20 MB/.test(big.refused)&&/not JSON/.test(small.refused))||{big:big.refused,small:small.refused}; });
await ta('T12 (S11) size, file: a file over 20 MB is refused from its size alone: the reader is never started and nothing is read, parsed or stored',async()=>{
  B3.E('window.__CONFIRM_LOG.length=0;window.__FRUSED=0;window.__FR=window.FileReader;window.FileReader=function(){window.__FRUSED++;throw new Error("FileReader used");};');
  B3.w.__FF={size:MAXB+1,text:function(){ throw new Error('read'); }}; const r=await B3.E('importBackupFile(window.__FF)'); const used=B3.E('window.__FRUSED'); const log=logOf(B3);
  B3.w.__FF={size:MAXB,type:'application/json'}; const ok=await B3.E('importBackupFile(window.__FF)').catch(e=>({threw:String(e)})); const used2=B3.E('window.__FRUSED');
  B3.E('window.FileReader=window.__FR;');
  return (/larger than 20 MB/.test(r.refused)&&used===0&&log.length===1&&log[0]===r.refused&&used2===1&&(await ncount(B3))===0&&!(ok&&ok.refused&&/larger than/.test(ok.refused)))||{r,used,used2,ok}; });
await ta('T12 (S11) importBackupFile with nothing chosen does nothing',async()=>{ const r=await B3.E('importBackupFile(null)'); return r.cancelled===true||r; });
B3.close();

H('T12 (S11). Backup and restore through real events: Full backup writes a Blob, Import backup reads a chosen File');
const B4=await openPage(newIdb());
await ta('T12 (S11) UI: Full backup (button) writes one JSON Blob through a stubbed URL.createObjectURL: its text is the envelope with the right count and SHA-256, and no network call is made',async()=>{
  await pgx(B4,S11PRE+'adoptScenario(R,S.id,IN);R.id="s11-ui-a";await storePut(R);await storePut(normalizeRecord({id:"s11-ui-b",entity:{legalName:"File Fictional Co"}}));await renderDashboard();');
  B4.E('window.__BLOBS=[];URL.createObjectURL=function(b){window.__BLOBS.push(b);return "blob:fake/1";};URL.revokeObjectURL=function(){};');
  B4.byId('btnBackup').click(); await waitFor(()=>B4.E('window.__BLOBS.length')===1,'the backup download');
  const blob=B4.w.__BLOBS[0]; const txt=await new Promise((res,rej)=>{ const fr=new B4.w.FileReader(); fr.onload=()=>res(fr.result); fr.onerror=()=>rej(fr.error); fr.readAsText(blob); }); const e=JSON.parse(txt);
  return (blob.type==='application/json'&&blob.size===Buffer.byteLength(txt)&&e.format==='foci-prep-tool-backup'&&e.count===2&&e.sha256===sha256(JSON.stringify(e.records))&&/^FOCI_Prep_Tool_backup_\d{8}\.json$/.test(B4.E('window.__lastDownload.name'))&&NET_CALLS.length===0)||{type:blob.type,count:e.count}; });
await ta('T12 (S11) UI: Import backup (button) opens the file chooser; choosing a File restores both records (the input changes), the dashboard lists them, and the chooser is cleared for the next choice',async()=>{
  const txt=await new Promise(res=>{ const fr=new B4.w.FileReader(); fr.onload=()=>res(fr.result); fr.readAsText(B4.w.__BLOBS[0]); });
  await B4.E('(async function(){await storeDel("s11-ui-a");await storeDel("s11-ui-b");await renderDashboard();})()'); const empty=B4.cards().length===0;
  const inp=B4.byId('impFile'); let clicks=0; inp.click=()=>{ clicks++; }; B4.byId('btnImport').click();
  const File=B4.w.File; Object.defineProperty(inp,'files',{value:[new File([txt],'backup.json',{type:'application/json'})],configurable:true}); B4.fire(inp,'change');
  await waitFor(()=>B4.cards().length===2,'the restored records'); const a=await pgx(B4,'return await storeGet("s11-ui-a");');
  return (empty&&clicks===1&&a&&a.scenarios.some(s=>s.status==='adopted')&&inp.value==='')||{empty,clicks,a:!!a}; });
await ta('T12 (S11) UI: a tampered File chosen through Import is refused with only the refusal shown and nothing changes; an oversize File is refused from its size without being read',async()=>{
  const txt=B4.w.__BLOBS[0]&&await new Promise(res=>{ const fr=new B4.w.FileReader(); fr.onload=()=>res(fr.result); fr.readAsText(B4.w.__BLOBS[0]); });
  const bad=txt.replace('File Fictional Co','File Fictional Cp'); const inp=B4.byId('impFile'); const File=B4.w.File; B4.E('window.__CONFIRM_LOG.length=0');
  const before=await pgx(B4,'return JSON.stringify(await storeAll());');
  Object.defineProperty(inp,'files',{value:[new File([bad],'bad.json')],configurable:true}); B4.fire(inp,'change'); await waitFor(()=>B4.E('window.__CONFIRM_LOG.length')===1,'the refusal'); await sleep(30);
  const log1=logOf(B4);
  B4.E('window.__FRUSED=0;window.__FR=window.FileReader;window.FileReader=function(){window.__FRUSED++;throw new Error("FileReader used");};');
  Object.defineProperty(inp,'files',{value:[new File([new Uint8Array(MAXB+1)],'big.json')],configurable:true}); B4.fire(inp,'change'); await waitFor(()=>B4.E('window.__CONFIRM_LOG.length')===2,'the size refusal'); await sleep(30);
  const log2=logOf(B4), used=B4.E('window.__FRUSED'); B4.E('window.FileReader=window.__FR;'); const after=await pgx(B4,'return JSON.stringify(await storeAll());');
  return (/integrity check/.test(log1[0])&&!/will be added/.test(log1[0])&&/larger than 20 MB/.test(log2[1])&&used===0&&before===after)||{log1,log2,used,same:before===after}; });
B4.close();


/* ═══════════════ S11. Next baseline (DESIGN.md 2.8 as built) ═══════════════ */
H('S11. Next baseline: only from an adopted scenario; the new record, the earlier record untouched, areas to confirm again');
const NB_LISTS=['owners','rights','people','parents','affiliates','segments','debts','arrangements','otherFactors'];
const NB_COMPLETE_ALL='{L1:true,L2:true,L3:true,L5:true,L7:true,L8:true,L9:true,OTHER:true}';
await ta('S11 next baseline refused (nextBaselineRecord): from a draft, from a set-aside scenario, from a scenario reopened as a draft and from an unknown scenario; each names a reason, builds no record, and changes nothing on the earlier record',async()=>{
  const r=await a10(RICH_MUT,'var T=function(id){var b=JSON.stringify(R);var r=nextBaselineRecord(R,id);return {r:r,same:b===JSON.stringify(R)};};var d=T(S.id);setAsideScenario(R,S.id,true);var sa=T(S.id);setAsideScenario(R,S.id,false);var un=T("nope");'
    +'var ad=ADOPT();var okA=T(S.id);reopenScenario(R,S.id);var re=T(S.id);var nul=nextBaselineRecord({scenarios:[]},"x");return {d:d,sa:sa,un:un,re:re,nul:nul,ad:ad.ok,okA:okA.r.ok,okSame:okA.same,reStatus:S.status};');
  const all=[r.d,r.sa,r.un,r.re]; const bad=all.map(x=>x.r).concat([r.nul]).filter(x=>x.ok!==false||x.record||!x.reasons||!x.reasons.length||!x.reasons[0].msg);
  return (!bad.length&&all.every(x=>x.same)&&r.ad&&r.okA===true&&r.okSame&&r.reStatus==='draft'&&r.d.r.reasons[0].code==='status'&&/draft/.test(r.d.r.reasons[0].msg)&&/set aside/i.test(r.sa.r.reasons[0].msg)&&r.re.r.reasons[0].code==='status'&&r.un.r.reasons[0].code==='scenario')||r; });
await ta('S11 next baseline refused: an adopted scenario whose frozen snapshot is gone or unreadable is refused with the snapshot reason, not thrown',async()=>{
  const r1=await a10(RICH_MUT,'ADOPT();delete S.adoption.snapshot;return nextBaselineRecord(R,S.id);');
  const r2=await a10(RICH_MUT,'ADOPT();delete S.adoption.snapshot.state;return nextBaselineRecord(R,S.id);');
  return ([r1,r2].every(x=>x.ok===false&&x.reasons[0].code==='snapshot'&&!x.record))||[r1,r2]; });
let NB;
await ta('S11 next baseline from an adopted scenario: a new record with parentId and one audit entry; the baseline is the snapshot state (not the live record edited since); asOf is the adoption date; every completeness confirmation, scenario and reviewed warning is cleared; the earlier audit is not copied; the revenue is the snapshot\'s; the earlier record is untouched',async()=>{
  NB=await a10(RICH_MUT,'ADOPT();R.dismissed={"fake-warning":{note:"A reviewed fictional warning",ts:"2026-01-01T00:00:00.000Z"}};var snap=JSON.parse(JSON.stringify(S.adoption.snapshot));'
    +'R.baseline.owners=[];R.baseline.revenue={fiscalYear:"2031",totalForeignPct:"90",sources:[]};R.entity.legalName="Live Edit After Adoption";R.baseline.complete='+NB_COMPLETE_ALL+';R.audit.push({ts:"2026-02-02T00:00:00.000Z",action:"Earlier action",detail:"kept on the earlier record only"});'
    +'var b0=JSON.stringify(R);var res=nextBaselineRecord(R,S.id);var b1=JSON.stringify(R);var N=res.record;var Nc=JSON.parse(JSON.stringify(N));'
    +'var ans=function(it){var o={};Object.keys(it).forEach(function(k){o[k]=it[k].answer;});return o;};'
    +'var a0=ans(evaluateBaseline(N).items);var lev0=validate(N).filter(function(f){return /^LEV-0[12]$/.test(f.rule);}).map(function(f){return f.rule;});'
    +'N.baseline.complete='+NB_COMPLETE_ALL+';var a1=ans(evaluateBaseline(N).items);var lev1=validate(N).filter(function(f){return /^LEV-0[12]$/.test(f.rule);}).map(function(f){return f.rule;});'
    +'return {ok:res.ok,untouched:b0===b1,Rid:R.id,N:Nc,snap:snap.state,snapAns:ans(snap.evaluation.items),sname:S.name,adoptDate:S.adoption.date,a0:a0,a1:a1,lev0:lev0,lev1:lev1,Rkeep:R.audit.length};');
  const N=NB.N, sn=NB.snap; const emptyComplete=Object.keys(N.baseline.complete).length===8&&Object.values(N.baseline.complete).every(v=>v===false);
  const lists=NB_LISTS.every(k=>JSON.stringify(N.baseline[k])===JSON.stringify(sn[k]));
  const rev=sn.revenueQ7||sn.revenue; const revOk=JSON.stringify(N.baseline.revenue)===JSON.stringify(rev)&&N.baseline.revenue.fiscalYear!=='2031';
  const audit=N.audit.length===1&&N.audit[0].action==='Created'&&N.audit[0].detail.includes(NB.sname)&&N.audit[0].detail.includes(NB.adoptDate)&&N.audit[0].detail.includes(NB.Rid)&&!N.audit.some(a=>/Earlier action|adopted|Scenario/.test(a.action));
  return (NB.ok&&NB.untouched&&N.id&&N.id!==NB.Rid&&N.parentId===NB.Rid&&Array.isArray(N.scenarios)&&N.scenarios.length===0&&Object.keys(N.dismissed).length===0&&emptyComplete&&N.baseline.asOf===NB.adoptDate&&/^\d{4}-\d\d-\d\d$/.test(N.baseline.asOf)&&audit&&lists&&revOk
    &&N.entity.legalName==='Harbor Test Systems LLC'&&N.baseline.owners.find(o=>o.id==='o1').pctEquity==='3'&&N.baseline.owners.length===sn.owners.length&&NB.Rkeep>1)||{ok:NB.ok,untouched:NB.untouched,parent:N.parentId,scn:N.scenarios.length,dism:Object.keys(N.dismissed).length,emptyComplete,asOf:N.baseline.asOf,audit:N.audit,lists:NB_LISTS.filter(k=>JSON.stringify(N.baseline[k])!==JSON.stringify(sn[k])),rev:N.baseline.revenue,revOk,name:N.entity.legalName}; });
const NB_EVAL='ADOPT();var snap=JSON.parse(JSON.stringify(S.adoption.snapshot));var N=nextBaselineRecord(R,S.id).record;var ans=function(it){var o={};Object.keys(it).forEach(function(k){o[k]=it[k].answer;});return o;};'
  +'var lv=function(){return validate(N).filter(function(f){return /^LEV-0[12]$/.test(f.rule);}).map(function(f){return f.rule;});};var a0=ans(evaluateBaseline(N).items);var l0=lv();N.baseline.complete='+NB_COMPLETE_ALL+';var a1=ans(evaluateBaseline(N).items);var l1=lv();'
  +'return {snapAns:ans(snap.evaluation.items),a0:a0,a1:a1,l0:l0,l1:l1};';
await ta('S11 next baseline: evaluating the new baseline gives Undetermined for what needs re-confirming (a No becomes Undetermined, a Yes stays Yes, LEV-01 is raised); once every area is confirmed the answers equal the adopted snapshot\'s (a mostly-No fixture and an all-Yes fixture)',async()=>{
  const mixed=await a10(NEG_MUT,NEG_PRE+NB_EVAL.replace('ADOPT();','ADOPT();')), yes=await a10(RICH_MUT,NB_EVAL);
  const chkOne=r=>{ const keys=Object.keys(r.snapAns); return {n:keys.length===10,noU:keys.filter(k=>r.snapAns[k]==='no').every(k=>r.a0[k]==='undetermined'),yesS:keys.filter(k=>r.snapAns[k]==='yes').every(k=>r.a0[k]==='yes'),lev:r.l0.length>0&&r.l1.length===0,back:JSON.stringify(r.a1)===JSON.stringify(r.snapAns)}; };
  const m=chkOne(mixed), y=chkOne(yes); const hasNo=Object.values(mixed.snapAns).includes('no')&&Object.values(mixed.snapAns).includes('yes')||Object.values(mixed.snapAns).includes('no'); const undet=Object.values(mixed.a0).includes('undetermined');
  return (Object.values(m).every(Boolean)&&Object.values(y).every(Boolean)&&hasNo&&undet)||{m,y,mixed,yes:yes.snapAns}; });
await ta('S11 next baseline: the earlier record is deep-equal before and after, in the page and in storage, and the new record is a separate stored record',async()=>{
  const ADOPTED=await a10(RICH_MUT,'ADOPT();R.id="s11-nb-store";return R;'); const U=await openScnPage(newIdb(),ADOPTED);
  const src0=await pgx(U,'return JSON.stringify(await storeGet("s11-nb-store"));'); const mem0=U.E('JSON.stringify(CUR)');
  const r=await pgx(U,'var s=CUR.scenarios.find(function(x){return x.status==="adopted";});var res=nextBaselineRecord(CUR,s.id);await storePut(res.record);return {ok:res.ok,id:res.record.id,mem:JSON.stringify(CUR),src:JSON.stringify(await storeGet("s11-nb-store")),n:(await storeAll()).length};'); U.close();
  return (r.ok&&r.mem===mem0&&r.src===src0&&r.n===2&&r.id!=='s11-nb-store')||{ok:r.ok,mem:r.mem===mem0,src:r.src===src0,n:r.n}; });
H('S11. Next baseline through real events: the button on an adopted result page, the confirmation, the new record opened');
await ta('S11 UI: the adopted result page has "Start next baseline" (data-act snext); declining the confirmation creates nothing; accepting creates and opens the new record (parentId, areas unconfirmed, no scenarios) and leaves the earlier record exactly as it was; no scenario op is called',async()=>{
  const ADOPTED=await a10(RICH_MUT,'ADOPT();R.id="s11-nb-ui";return R;'); const U=await openScnPage(newIdb(),ADOPTED); U.w.__CONFIRM=false;
  U.w.eval('window.__CALLS=[];["scenarioAddOp","scenarioUpdateOp","scenarioRemoveOp"].forEach(function(n){var f=window[n];window[n]=function(){window.__CALLS.push(n);return f.apply(this,arguments);};});');
  U.byId('navScenarios').click(); U.D.querySelector('#scnList [data-act="sopen"]').click(); await waitFor(()=>U.D.getElementById('scnTabResult'),'the scenario page'); U.byId('scnTabResult').click();
  const btn=U.byId('btnNextBaseline'); const hasBtn=btn.dataset.act==='snext'&&/next baseline/i.test(btn.textContent); const src0=await pgx(U,'return JSON.stringify(await storeGet("s11-nb-ui"));');
  btn.click(); await waitFor(()=>U.E('window.__CONFIRM_LOG.length')===1,'the confirmation'); await sleep(40); const log=logOf(U);
  const declined=(await ncount(U))===1&&U.E('CUR.id')==='s11-nb-ui';
  U.w.__CONFIRM=true; U.byId('btnNextBaseline').click(); await waitFor(()=>U.E('CUR&&CUR.parentId')==='s11-nb-ui','the new record to open'); await sleep(20);
  const all=await pgx(U,'return await storeAll();'); const kid=all.find(x=>x.parentId==='s11-nb-ui'); const src1=await pgx(U,'return JSON.stringify(await storeGet("s11-nb-ui"));');
  return (hasBtn&&declined&&/Adoption test scenario/.test(log[0])&&/not changed/.test(log[0])&&all.length===2&&kid&&kid.id===U.E('CUR.id')&&kid.scenarios.length===0&&Object.values(kid.baseline.complete).every(v=>v===false)&&src1===src0&&U.E('window.__CALLS.length')===0&&NET_CALLS.length===0)||{hasBtn,declined,log,n:all.length,src:src1===src0}; });
await ta('S11 UI: no Start next baseline on a draft result page, and a forced snext action on a draft or on a set-aside scenario creates no record',async()=>{
  const ADOPTED=await a10(RICH_MUT,'ADOPT();R.id="s11-nb-ui2";return R;'); const U=await openScnPage(newIdb(),ADOPTED); U.w.__CONFIRM=true;
  U.byId('navScenarios').click(); await newScn(U,'Second draft'); U.byId('scnTabResult').click(); const noBtn=!U.D.getElementById('btnNextBaseline');
  const fake=U.D.createElement('button'); fake.dataset.act='snext'; fake.type='button'; U.byId('scnResult').appendChild(fake); const n0=U.E('window.__CONFIRM_LOG.length'); fake.click(); await sleep(60);
  const draftNone=(await ncount(U))===1&&U.E('window.__CONFIRM_LOG.length')===n0;
  U.byId('scnBack').click(); const card=U.D.querySelectorAll('#scnList [data-scn]'); const second=[...card].find(c=>/Second draft/.test(c.textContent)); second.querySelector('[data-act="saside"]').click(); await sleep(20);
  const aside=[...U.D.querySelectorAll('#scnList [data-scn]')].find(c=>/Second draft/.test(c.textContent)); const fake2=U.D.createElement('button'); fake2.dataset.act='snext'; fake2.type='button'; aside.appendChild(fake2); fake2.click(); await sleep(60);
  const asideNone=(await ncount(U))===1&&U.E('window.__CONFIRM_LOG.length')===n0&&U.E('CUR.scenarios[1].status')==='set aside';
  const okCard=[...U.D.querySelectorAll('#scnList [data-scn]')].find(c=>!/Second draft/.test(c.textContent)); const adoptedCardHasNext=!!okCard.querySelector('[data-act="snext"]');
  U.close(); return (noBtn&&draftNone&&asideNone)||{noBtn,draftNone,asideNone,adoptedCardHasNext}; });


const SUGGEST_BR=SUGGEST.concat([/you should/i,/\brecommend/i,/\bshould\b/i,/\bmust\b/i,/\bplease\b/i]);

/* ═══════════════ T11 (build review). Adoption and export under the amended rules ═══════════════ */
H('T11. Build review: DATA-02 at adoption and export, DATA-03 chain, SC-10 at adoption, m-1 and the export mapping');
const ASOF=d=>c=>{ c.baseline.asOf=d; };
const adoptOn=(label,mut,date,okWant,msg)=>ta('T11 adoption date '+date+' against a baseline "as of" of 2026-01-15: '+label,async()=>{
  const r=await a10(mut||ASOF('2026-01-15'),'NO();var inp=Object.assign({},IN,{date:"'+date+'"});var rf=adoptionRefusals(R,S.id,inp);var ad=adoptScenario(R,S.id,inp);return {rf:rf,ok:ad.ok,status:S.status,ad:S.adoption&&S.adoption.date};');
  if(okWant) return (r.ok===true&&!r.rf.length&&r.status==='adopted'&&r.ad===date)||r;
  return (r.ok===false&&r.status==='draft'&&r.ad===null&&hasR(r.rf,{code:'error',rule:'DATA-02',group:'input',msg}))||r; });
await adoptOn('one day earlier is refused as an input reason that names both dates','','2026-01-14',false,/earlier than the baseline date 2026-01-15/);
await adoptOn('the same day is accepted (m-3: equal is allowed)','','2026-01-15',true);
await adoptOn('one day later is accepted','','2026-01-16',true);
/* CHANGED ON PURPOSE (re-check R-9 a, DESIGN.md T4 and 2.7): a blank baseline "as of" date no longer accepts any past adoption date; ADP-06 refuses the adoption, whatever the adoption date. */
await refused('a blank baseline "as of" date refuses adoption (ADP-06, R-9 a), even for a real past adoption date; the reason is a state reason that names the baseline date',ASOF(''),'NO();','Object.assign({},IN,{date:"2020-01-01"})',[{code:'error',rule:'ADP-06',group:'state',msg:/baseline "as of" date is not entered/}]);
await refused('a baseline "as of" date of only spaces refuses adoption the same way (ADP-06)',ASOF('   '),'NO();',null,[{rule:'ADP-06'}]);
await ta('T11 ADP-06 (R-9 a): entering the date lets the same adoption through, and the adoption date is then held against it (2020-01-01 is before 2026-01-15 and is refused by DATA-02, not by ADP-06)',async()=>{
  const a=await a10(ASOF('2026-01-15'),'NO();var rf=adoptionRefusals(R,S.id,IN);return {rf:rf.map(function(x){return x.rule;})};');
  const b=await a10(ASOF('2026-01-15'),'NO();var rf=adoptionRefusals(R,S.id,Object.assign({},IN,{date:"2020-01-01"}));return {rf:rf.map(function(x){return x.rule;})};');
  return (a.rf.length===0&&b.rf.includes('DATA-02')&&!b.rf.includes('ADP-06'))||{a,b}; });
await ta('T11 DATA-02 (R-9 b) at adoption: a baseline "as of" date after today is refused by DATA-02 on that field and no second reason is given about the adoption date being earlier than it',async()=>{
  const r=await a10(c=>{ c.baseline.asOf='2999-01-01'; },'NO();var rf=adoptionRefusals(R,S.id,IN);return {rf:rf.map(function(x){return x.rule+"|"+x.msg;})};');
  const d=r.rf.filter(x=>/^DATA-02\|/.test(x)); return (d.length===1&&/baseline "as of" date 2999-01-01 is after today/.test(d[0])&&!r.rf.some(x=>/earlier than the baseline date/.test(x)))||r; });
await ta('T11 DATA-02 at adoption: an adopted scenario is held against the baseline date frozen in its readable snapshot, not the live one (an adoption date moved before the snapshot date is flagged even when the live date is earlier; one at or after it is not, even when the live date is later; a blank snapshot date skips the check)',async()=>{
  const v='return validate(R).filter(function(f){return f.rule==="DATA-02";}).map(function(f){return f.key;});';
  const a=await a10(ASOF('2026-01-15'),'ADOPT();S.adoption.date="2026-01-14";R.baseline.asOf="2025-01-01";'+v);
  const b=await a10(ASOF('2026-01-15'),'ADOPT();S.adoption.date="2026-02-01";R.baseline.asOf="2026-12-01";'+v);
  const c=await a10(ASOF('2026-01-15'),'ADOPT();S.adoption.date="2026-01-15";R.baseline.asOf="2026-12-01";'+v);
  const d=await a10(ASOF('2026-01-15'),'ADOPT();S.adoption.snapshot.state.asOf="";S.adoption.date="2026-01-14";'+v);
  return (a.length===1&&/^DATA-02\|adoption:/.test(a[0])&&!b.length&&!c.length&&!d.length)||{a,b,c,d}; });
await expRefused('the adoption date is earlier than the baseline date frozen in the snapshot (DATA-02, m-3)','ADOPT();','S.adoption.date="2026-01-14";',[{code:'date',msg:/DATA-02: the adoption date 2026-01-14 is earlier than the baseline date 2026-01-15 in the snapshot/}],ASOF('2026-01-15'));
await ta('T11 export accepts an adoption date equal to the baseline date in the snapshot, and uses the snapshot date, not the live one (a live "as of" moved later after adoption does not refuse)',async()=>{
  const r=await a10(ASOF('2026-01-15'),'ADOPT();S.adoption.date="2026-01-15";R.baseline.asOf="2026-12-01";'+'return EXP().then(function(x){return {ok:x.ok,reasons:x.reasons};});'); return r.ok===true||r; });
/* DATA-03 two-tier chain adopts and exports */
await ta('T11 DATA-03: the two-tier chain at 100 and 100 has no Error, adopts and exports',async()=>{
  const r=await a10(c=>{ CHAIN_MUT(c); },'var errs=validate(R).filter(function(f){return f.sev==="error";}).map(function(f){return f.rule;});var a=ADOPT();var e=a.ok?EXP():Promise.resolve({ok:null});return Promise.resolve(e).then(function(x){return {errs:errs,adopt:a.ok,exp:x.ok,reasons:a.reasons||x.reasons};});');
  return (r.errs.length===0&&r.adopt===true&&r.exp===true)||r; });
await refused('direct holdings over 100 in total are refused with DATA-03 (3 + 60 + 40.01; the scenario edit sets o1 to 3 and the state still totals 103.01)',c=>{ DIRECT2('60','40.01')(c); c.baseline.owners.unshift({id:'o1',name:'Direct Zero Fictional',country:'Ruritania',pctEquity:'3',pctVoting:'3'}); },'NO();',null,[{code:'error',rule:'DATA-03',group:'state'}]);
/* SC-10 at adoption: each question with a record test */
const Y=(m,q)=>{ const f=c=>m(c); f.scYes=[q]; return f; };
const ADOPT_CONTRA={ 'SC-1':c=>{ addAr(c,{kind:'Side letter',pctIncome:'1'}); }, 'SC-2':c=>{ addR(c,Object.assign({basis:'Governance documents'},VETO)); }, 'SC-4':OWN_NOM, 'SC-6':c=>{ c.baseline.people[0].reportsToForeign=true; c.baseline.people[0].reportsToParty='Alpine Fictional Holdings'; c.baseline.people[0].reportsToCountry='Ruritania'; }, 'SC-8':c=>{ c.baseline.owners[0].contingent='Option to subscribe'; c.baseline.owners[0].pctOnExercise='25'; } };
for(const q of ['SC-1','SC-2','SC-4','SC-6','SC-8']){
  await refused('SC-10: '+q+' is answered No and the record contradicts it ('+q+' blocks adoption; the rule and the substance-check reason are both named)',ADOPT_CONTRA[q],'NO();',null,[{code:'error',rule:'SC-10',group:'state',msg:new RegExp(q+' is answered No')},{code:'substance-check',msg:new RegExp(q)}]);
  await ta('T11 SC-10: '+q+' answered Yes with the record that shows it adopts (the Yes is reflected, nothing is contradicted)',async()=>{ const r=await a10(Y(ADOPT_CONTRA[q],q),'var a=ADOPT();return {ok:a.ok,reasons:a.reasons||null,status:S.status};'); return (r.ok===true&&r.status==='adopted')||r; });
}
await expRefused('SC-10 at export: a snapshot whose frozen answers say No while its frozen state shows a side letter is refused (the check is re-read from the snapshot)','ADOPT();','S.adoption.snapshot.state.arrangements=[{id:"arz",party:"Fictional Partner",kind:"Side letter",country:"Freedonia"}];',[{code:'items'}]);
/* M-1 / m-1: the ten items are re-derived from the snapshot state and a mismatch is refused */
/* The tamper keeps the diff in step with the item answer: since OD-18 an answer that disagrees with its own diff entry is a schema failure (the snapshot is unreadable), so the re-derivation of m-1 is reached only by a snapshot that is internally consistent. */
await expRefused('m-1: a snapshot item answer that the snapshot state does not give (Q4 flipped, the diff kept consistent)','ADOPT();','var x=S.adoption.snapshot.evaluation.items["4"];x.answer=x.answer==="yes"?"no":"yes";S.adoption.snapshot.diff[3].scenario=x.answer;',[{code:'items',msg:/Q4 is (yes|no) in the snapshot, but the state in the snapshot gives (yes|no)/}]);
await expRefused('OD-18: a snapshot item answer that disagrees with its own diff entry is unreadable, and the refusal says so (the schema check, before any re-derivation)','ADOPT();','var x=S.adoption.snapshot.evaluation.items["4"];x.answer=x.answer==="yes"?"no":"yes";',[{code:'snapshot',msg:/cannot be read by this release: snapshot\.diff\[3\] disagrees with the recorded answers/}]);
await expRefused('m-1: a snapshot whose frozen state is edited (a 60% owner added) while the items are left alone','ADOPT();','S.adoption.snapshot.state.owners.push({id:"ozz",name:"Fictional Added Owner",country:"Ruritania",pctEquity:"60",pctVoting:"60"});',[{code:'items'}]);
await expRefused('m-1: the reasons in the snapshot differ from the ones its state gives (Q1 reasons emptied)','ADOPT();','S.adoption.snapshot.evaluation.items["1"].reasons=[];',[{code:'items',msg:/Q1: the rule IDs and finding keys behind the answer in the snapshot differ from the ones the state in the snapshot gives/}]);
/* R-4 (re-check): export compares rule IDs and finding keys, not message text. */
const R4YES='var k=ITEM_KEYS.filter(function(q){var i=S.adoption.snapshot.evaluation.items[q];return i.answer==="yes"&&i.reasons.length;})[0];var rs=S.adoption.snapshot.evaluation.items[k].reasons;';
await ta('T11 R-4: a snapshot whose reason messages are reworded (answers, rule IDs and keys unchanged) still exports; a changed rule ID, a changed key or a missing reason refuses, naming the item; a changed answer refuses',async()=>{
  const ok=await a10(null,'ADOPT();'+R4YES+'rs.forEach(function(r){r.msg="A later release words this reason differently.";});var rr=exportRefusals(R,S.id);return EXP().then(function(x){return {n:rr.length,ok:x.ok,k:k,len:rs.length};});');
  const id=await a10(null,'ADOPT();'+R4YES+'rs[0].rule=rs[0].rule+"-X";return {rr:exportRefusals(R,S.id).map(function(x){return x.code+"|"+x.msg;})};');
  const ky=await a10(null,'ADOPT();'+R4YES+'rs[0].key=String(rs[0].key)+"-X";return {rr:exportRefusals(R,S.id).map(function(x){return x.code+"|"+x.msg;})};');
  const mi=await a10(null,'ADOPT();'+R4YES+'rs.pop();return {rr:exportRefusals(R,S.id).map(function(x){return x.code+"|"+x.msg;})};');
  return (ok.n===0&&ok.ok===true&&ok.len>=1&&id.rr.some(x=>/^items\|.*rule IDs and finding keys/.test(x))&&ky.rr.some(x=>/^items\|.*rule IDs and finding keys/.test(x))&&mi.rr.some(x=>/^items\|.*rule IDs and finding keys/.test(x)))||{ok,id,ky,mi}; });
await ta('T11 m-1: an untampered adopted snapshot passes the items check and exports',async()=>{ const r=await a10(null,'ADOPT();var rr=exportRefusals(R,S.id);return {rr:rr.map(function(x){return x.code;})};'); return r.rr.length===0||r; });
/* export mapping through the exported file */
const EXPX=async(mut,tail)=>{ const r=await a10(mut,'ADOPT();'+(tail||'')+'return EXP().then(function(x){return {ok:x.ok,reasons:x.reasons,text:x.text};});'); return r.ok?{ok:true,p:JSON.parse(r.text).payload}:{ok:false,r}; };
const NO_RIGHTS=c=>{ c.baseline.rights=[]; };
const DIR_APPT=extra=>c=>{ NO_RIGHTS(c); addPer(c,Object.assign({id:'pd9',name:'Dee Director',citizenship:'US',residesUS:'Yes',roles:R('director'),appointedByForeign:true,appointedBy:'Alpine Fictional Holdings',appointedByCountry:'Ruritania'},extra||{})); };
await ta('T11 export, appointment-only Q4: a director appointed by a foreign person with no election right recorded gets a control row naming the appointer, the appointer\'s country and the appointed member; Q4 is Yes through Q4-D7',async()=>{
  const x=await EXPX(DIR_APPT()); if(!x.ok) return x.r; const sf=x.p.sf328Record, row=sf.controls.find(c=>/Holds the power to appoint or remove this person/.test(c.authority));
  /* CHANGED ON PURPOSE (re-check OD-16, R-10, DESIGN.md 10.3): the row's authority no longer reads "Appointed a member of the governing body" (a past act); it names the position and states present power. */
  return (sf.answers['4']==='yes'&&x.p.evaluation.reasons['4'].some(r=>r.rule==='Q4-D7')&&row&&row.person==='Alpine Fictional Holdings'&&row.citizenship==='Ruritania'&&row.authority==='Holds the power to appoint or remove this person (director or governing-body member): Dee Director'&&row.basis==='Other'&&!sf.controls.some(c=>/^Appointed a member/.test(c.authority)))||{row,a4:sf.answers['4'],c:sf.controls}; });
await ta('T11 export, appointment-only Q4: a foreign right to elect or appoint directors that is recorded supplies the control row, so no second "Appointed a member" row is written',async()=>{
  const x=await EXPX(c=>{ DIR_APPT()(c); addR(c,{kind:'Elect or appoint directors',holder:'Alpine Fictional Holdings',country:'Ruritania',seats:'1',basis:'Governance documents'}); }); if(!x.ok) return x.r; const sf=x.p.sf328Record;
  return (sf.answers['4']==='yes'&&!sf.controls.some(c=>/Holds the power to appoint or remove this person/.test(c.authority))&&sf.controls.length>=1)||sf.controls; });
/* CHANGED ON PURPOSE (re-check OD-16, DESIGN.md 10.3 and T11): an officer appointed by a foreign person now gets exactly one control row with the appointer's country, and the authority text names the position (it used to get none). */
await ta('T11 export (OD-16): an officer appointed by a foreign person gets one control row (person, appointedByCountry as citizenship, "Holds the power to appoint or remove this person (officer or executive): name, title"); Q4 is Yes through Q4-D7',async()=>{
  const x=await EXPX(c=>{ NO_RIGHTS(c); addPer(c,{id:'po9',name:'Oli Officer',title:'Vice President',citizenship:'US',residesUS:'Yes',roles:R('officer'),appointedByForeign:true,appointedBy:'Alpine Fictional Holdings',appointedByCountry:'Ruritania'}); }); if(!x.ok) return x.r;
  const rows=x.p.sf328Record.controls.filter(c=>/Holds the power to appoint or remove this person/.test(c.authority)); const r=rows[0];
  return (x.p.sf328Record.answers['4']==='yes'&&rows.length===1&&r.person==='Alpine Fictional Holdings'&&r.citizenship==='Ruritania'&&r.authority==='Holds the power to appoint or remove this person (officer or executive): Oli Officer, Vice President'&&r.basis==='Other'&&r.consent===''&&r.consentForeign===false)||{rows,a4:x.p.sf328Record.answers['4']}; });
await ta('T11 export (OD-16): each other management role (committee member, manager, SMO, FSO, ITPSO, other KMP) gets one control row whose authority names that position; an observer only gets none and exports Q4 No',async()=>{
  const lab={committee:'committee member',manager:'manager',smo:'senior management official',fso:'FSO',itpso:'ITPSO',otherKmp:'other key management personnel'}; const bad=[];
  for(const k of Object.keys(lab)){ const x=await EXPX(c=>{ NO_RIGHTS(c); c.baseline.people=[{id:'pk1',name:'Pat Example',citizenship:'US',residesUS:'Yes',roles:{smo:true}},{id:'pk2',name:'Quinn Sample',citizenship:'US',residesUS:'Yes',roles:{fso:true,itpso:true}}]; addPer(c,{id:'pk9',name:'Kay Person',citizenship:'US',residesUS:'Yes',roles:R(k),appointedByForeign:true,appointedBy:'Alpine Fictional Holdings',appointedByCountry:'Ruritania'}); });
    if(!x.ok){ bad.push([k,'refused']); continue; } const rows=x.p.sf328Record.controls.filter(c=>/Holds the power to appoint or remove this person/.test(c.authority)); if(!(rows.length===1&&rows[0].authority.includes('('+lab[k]+')')&&rows[0].citizenship==='Ruritania')) bad.push([k,rows]); }
  const o=await EXPX(c=>{ NO_RIGHTS(c); addPer(c,{id:'po8',name:'Obie Observer',citizenship:'US',residesUS:'Yes',roles:R('observer'),appointedByForeign:true,appointedBy:'Alpine Fictional Holdings',appointedByCountry:'Ruritania'}); c.baseline.people[0].foreignRole=''; }); 
  return (!bad.length&&(!o.ok||(o.p.sf328Record.answers['4']==='no'&&!o.p.sf328Record.controls.some(c=>/Holds the power to appoint or remove/.test(c.authority)))))||{bad,o:o.ok?o.p.sf328Record.controls:o.r}; });
await ta('T11 export (OD-16): no appointment row is added when a matching foreign right is recorded (Q4-01 does not fire), so the officer is not listed twice',async()=>{
  const x=await EXPX(c=>{ NO_RIGHTS(c); addR(c,{kind:'Appoint or remove officers or managers',holder:'Alpine Fictional Holdings',country:'Ruritania',basis:'Governance documents'}); addPer(c,{id:'po7',name:'Oli Officer',citizenship:'US',residesUS:'Yes',roles:R('officer'),appointedByForeign:true,appointedBy:'Alpine Fictional Holdings',appointedByCountry:'Ruritania'}); }); if(!x.ok) return x.r;
  return !x.p.sf328Record.controls.some(c=>/Holds the power to appoint or remove this person/.test(c.authority))||x.p.sf328Record.controls; });
if(REF_HTM) await ta('T11 cross-tool (OD-16): for an officer exported with one control row and for a director, the SF 328 tool\'s normalizeRecord() accepts the file and its validate() raises none of Q4-01 to Q4-05',async()=>{
  const out=[]; for(const k of ['officer','director','manager']){ const r=await a10(c=>{ NO_RIGHTS(c); addPer(c,{id:'pc1',name:'Cy Person',citizenship:'US',residesUS:'Yes',roles:R(k),appointedByForeign:true,appointedBy:'Alpine Fictional Holdings',appointedByCountry:'Ruritania'}); },'ADOPT();return EXP().then(function(x){return {ok:x.ok,text:x.text,reasons:x.reasons};});'); if(!r.ok){ out.push([k,'refused',r.reasons]); continue; }
    REFW.__rec=JSON.stringify(JSON.parse(r.text).payload.sf328Record); const f=JSON.parse(REFW.eval('(function(){var r=normalizeRecord(JSON.parse(window.__rec));return JSON.stringify(validate(r).map(function(f){return f.rule||f.id;}));})()')); const hit=f.filter(x=>/^Q4-0[1-5]$/.test(x)); if(hit.length) out.push([k,hit]); }
  return !out.length||out; });
await ta('T11 export: a reporting-line row takes its country from reportsToCountry, and a blank reportsToCountry exports a blank country (never a guess from the owners)',async()=>{
  const m=(party,ctry)=>Y(c=>{ NO_RIGHTS(c); c.baseline.people[0].reportsToForeign=true; c.baseline.people[0].reportsToParty=party; c.baseline.people[0].reportsToCountry=ctry; },'SC-6');
  const a=await EXPX(m('Gamma Fictional Group','Freedonia')), b=await EXPX(m('Gamma Fictional Group','')); if(!a.ok||!b.ok) return [a.r,b.r];
  const ra=a.p.sf328Record.controls.find(c=>/Takes direction from/.test(c.authority)), rb=b.p.sf328Record.controls.find(c=>/Takes direction from/.test(c.authority));
  return (ra&&ra.person==='Gamma Fictional Group'&&ra.citizenship==='Freedonia'&&rb&&rb.citizenship==='')||{ra,rb}; });
await ta('T11 export: a holding row carries the affiliate\'s own country, and a foreign-controlled affiliate is not given its controller\'s country',async()=>{
  const x=await EXPX(c=>{ c.baseline.affiliates=[{id:'af7',name:'Holding Fictional Co',relation:'Subsidiary',country:'Freedonia',pctOwned:'80',foreignControlled:true,controllerCountry:'Ruritania'}]; }); if(!x.ok) return x.r; const h=x.p.sf328Record.holdings;
  return (h.length===1&&h[0].country==='Freedonia'&&h[0].name==='Holding Fictional Co')||h; });
await ta('T11 export: a U.S. affiliate is not a holding, whatever its controller\'s country',async()=>{ const x=await EXPX(c=>{ c.baseline.affiliates=[{id:'af8',name:'Domestic Fictional Co',relation:'Subsidiary',country:'United States',pctOwned:'80',foreignControlled:true,controllerCountry:'Ruritania'}]; }); if(!x.ok) return x.r; return x.p.sf328Record.holdings.length===0||x.p.sf328Record.holdings; });
const D4_ONLY=Y(c=>{ c.baseline.owners=[{id:'od9',name:'Option Holder Fictional',country:'Ruritania',pctEquity:'1',pctVoting:'1',contingent:'Warrant to subscribe',pctOnExercise:'7'}]; c.baseline.parents=[]; c.baseline.rights=[]; },'SC-8');
await ta('T11 export, explain[1]: when Q1-D4 is the only reason for Q1, explain[1] states the holder, its country, the right and the percentage on exercise, and offers no advice',async()=>{
  const x=await EXPX(D4_ONLY); if(!x.ok) return x.r; const sf=x.p.sf328Record, why=x.p.evaluation.reasons['1'].map(r=>r.rule), e=sf.explain['1']||'';
  return (sf.answers['1']==='yes'&&JSON.stringify(why)==='["Q1-D4"]'&&/Option Holder Fictional/.test(e)&&/Ruritania/.test(e)&&/Warrant to subscribe/.test(e)&&/7%/.test(e)&&!SUGGEST_BR.some(r=>r.test(e)))||{why,e,a1:sf.answers['1']}; });
await ta('T11 export, explain[1]: absent when another Q1 reason also applies (a 6% owner beside the right), and absent when Q1 is No',async()=>{
  const a=await EXPX(Y(c=>{ D4_ONLY(c); c.baseline.owners.push({id:'od10',name:'Large Fictional Owner',country:'Ruritania',pctEquity:'6',pctVoting:'6'}); },'SC-8')), b=await EXPX(Y(c=>{ c.baseline.owners=[]; c.baseline.parents=[]; c.baseline.rights=[]; },'SC-8').constructor===Function?(c=>{ c.baseline.owners=[]; c.baseline.parents=[]; c.baseline.rights=[]; }):null);
  if(!a.ok||!b.ok) return [a.r,b.r]; const ra=a.p.evaluation.reasons['1'].map(r=>r.rule);
  return (a.p.sf328Record.answers['1']==='yes'&&ra.includes('Q1-D1')&&!('1' in a.p.sf328Record.explain)&&b.p.sf328Record.answers['1']==='no'&&!('1' in b.p.sf328Record.explain))||{ra,e:a.p.sf328Record.explain,b:b.p.sf328Record.explain}; });

/* ═══════════════ S11. Q5-D5 export: explain['5'] (DESIGN.md 10.3) ═══════════════ */
H('S11. Export: explain[5] is a factual statement from the recorded joint-venture facts, only when Q5 is Yes solely through Q5-D5');
const SUGGEST_S11=SUGGEST.concat([/you should/i,/\brecommend/i,/\bshould\b/i,/\bmust\b/i,/\bplease\b/i]);
const sfExp=k=>PX[k].payload.sf328Record;
t('S11 Q5-D5 export (joint venture only): Q5 is Yes through Q5-D5 alone, no arrangement, debt or revenue-source row exists, and explain[5] is the only explain key',()=>{
  const p=PX.jv.payload, sf=p.sf328Record, why=p.evaluation.reasons['5'].map(r=>r.rule);
  return (sf.answers['5']==='yes'&&JSON.stringify(why)==='["Q5-D5"]'&&sf.arrangements.length===0&&sf.debts.length===0&&sf.revenue.sources.length===0&&Object.keys(sf.explain).join()==='5'&&typeof sf.explain['5']==='string')||{why,explain:sf.explain,arr:sf.arrangements.length}; });
t('S11 Q5-D5 export: explain[5] names the recorded venture and its country, the purpose and the controlling partner as recorded, says that the technology itself is not recorded, and is free of every suggestion phrase',()=>{
  const x=sfExp('jv').explain['5'];
  return (/Venture JV/.test(x)&&/Freedonia/.test(x)&&/Example venture/.test(x)&&/Partner Co/.test(x)&&/technology or IP is shared with a partner/.test(x)&&/no description of the technology is recorded/.test(x)&&!SUGGEST_S11.some(r=>r.test(x)))||x; });
t('S11 Q5-D5 export: explain[5] is absent where Q5 is not Yes only through Q5-D5 (clean, Negated and uncleared have Q5 No; the rich fixture has Q5 Yes with arrangement rows and keeps only explain[9])',()=>{
  const bad=['clean','neg','unc','rich'].filter(k=>'5' in sfExp(k).explain); const rich=PX.rich.payload;
  return (!bad.length&&rich.sf328Record.answers['5']==='yes'&&rich.sf328Record.arrangements.length>0&&Object.keys(rich.sf328Record.explain).join()==='9'&&['clean','neg','unc'].every(k=>sfExp(k).answers['5']==='no'))||{bad,rich5:rich.sf328Record.answers['5'],arr:rich.sf328Record.arrangements.length}; });
const JVX=async(mut,tail)=>a10(c=>{ JV_MUT(c); if(mut) mut(c); },'ADOPT();'+(tail||'')+'return EXP().then(function(x){return {ok:x.ok,reasons:x.reasons,text:x.text};});');
await ta('S11 Q5-D5 export: with an arrangement row that supports Q5 (a Contracts and agreements row), explain[5] is not written although a joint venture shares technology',async()=>{
  const r=await JVX(c=>{ c.baseline.arrangements=[{id:'ar9',party:'Echo Fictional Partners',country:'Freedonia',pctIncome:'2'}]; }); if(!r.ok) return r; const sf=JSON.parse(r.text).payload.sf328Record;
  return (sf.answers['5']==='yes'&&sf.arrangements.length>=1&&!('5' in sf.explain))||{a:sf.answers['5'],n:sf.arrangements.length,explain:sf.explain}; });
await ta('S11 Q5-D5 export: with a foreign debt (exported as an arrangement row too), explain[5] is not written; the joint venture alone is not the support',async()=>{
  const r=await JVX(c=>{ addD(c,{id:'dJ',creditor:'Fictional Lender J',country:'Freedonia'}); }); if(!r.ok) return r; const sf=JSON.parse(r.text).payload.sf328Record;
  return (sf.answers['5']==='yes'&&sf.arrangements.length>=1&&!('5' in sf.explain))||{a:sf.answers['5'],n:sf.arrangements.length,explain:sf.explain}; });
await ta('S11 Q5-D5 export: a joint venture that does not share technology leaves Q5 No and explain[5] absent; a subsidiary that "shares technology" is not a joint venture and writes nothing',async()=>{
  const r1=await JVX(c=>{ c.baseline.affiliates[0].techShare=false; }); const r2=await JVX(c=>{ c.baseline.affiliates[0].relation='Subsidiary'; c.baseline.affiliates[0].techShare=true; }); if(!r1.ok||!r2.ok) return [r1.reasons,r2.reasons];
  const s1=JSON.parse(r1.text).payload.sf328Record, s2=JSON.parse(r2.text).payload.sf328Record;
  return (s1.answers['5']==='no'&&!('5' in s1.explain)&&!('5' in s2.explain))||{s1:s1.answers['5'],e1:s1.explain,e2:s2.explain,a2:s2.answers['5']}; });
await ta('S11 Q5-D5 export: several joint ventures sharing technology give one statement each, one per line, each naming its own venture; explain[9] stays separate',async()=>{
  const r=await JVX(c=>{ c.baseline.affiliates.push({id:'jv2',name:'Second Venture JV',relation:'Joint venture',country:'Ruritania',pctOwned:'5',techShare:true}); c.baseline.otherFactors=[{id:'of1',description:'An example other factor',party:'Zeta Ltd',country:'Freedonia'}]; }); if(!r.ok) return r; const sf=JSON.parse(r.text).payload.sf328Record; const lines=(sf.explain['5']||'').split('\n');
  return (lines.length===2&&/^Joint venture Venture JV \(Freedonia\)/.test(lines[0])&&/^Joint venture Second Venture JV \(Ruritania\)/.test(lines[1])&&sf.explain['9']==='An example other factor'&&Object.keys(sf.explain).sort().join()==='5,9')||sf.explain; });
await ta('S11 Q5-D5 export: explain[5] is built from the frozen snapshot, not the live record: renaming the venture after adoption leaves the exported text and hash unchanged',async()=>{
  const r=await JVX(null,''); const r2=await JVX(null,'R.baseline.affiliates[0].name="Renamed After Adoption";R.baseline.affiliates[0].purpose="Changed purpose";'); if(!r.ok||!r2.ok) return [r.reasons,r2.reasons];
  const x=JSON.parse(r.text).payload.sf328Record.explain['5'], y=JSON.parse(r2.text).payload.sf328Record.explain['5'];
  return (x===y&&/Venture JV/.test(y)&&!/Renamed After/.test(y)&&!/Changed purpose/.test(y))||{x,y}; });
t('S11 q5JointVentureText (the page function): empty unless Q5 is Yes and there is no arrangement row; only joint ventures that share technology; nothing is added about the technology itself',()=>{
  const f=(a5,arr,aff)=>PR.E('q5JointVentureText({entity:{},baseline:{affiliates:'+JSON.stringify(aff)+'}},{"5":"'+a5+'"},'+JSON.stringify(arr)+')');
  const jv=[{id:'j',name:'Unit JV',country:'Freedonia',relation:'Joint venture',techShare:true}];
  const yes=f('yes',[],jv);
  return (/^Joint venture Unit JV \(Freedonia\): technology or IP is shared with a partner; no description of the technology is recorded\.$/.test(yes)&&f('no',[],jv)===''&&f('yes',[{party:'x'}],jv)===''&&f('yes',[],[{id:'j',name:'x',relation:'Joint venture',techShare:false}])===''&&f('yes',[],[{id:'j',name:'x',relation:'Subsidiary',techShare:true}])===''&&f('yes',[],[])==='')||yes; });
if(REF_HTM){
  const sfFind=sf=>{ REFW.__rec=JSON.stringify(sf); return JSON.parse(REFW.eval('(function(){var r=normalizeRecord(JSON.parse(window.__rec));return JSON.stringify(validate(r).map(function(f){return {rule:f.rule||f.id,sev:f.sev,msg:f.msg};}));})()')); };
  t('S11 cross-tool (joint venture only): the SF 328 tool\'s validate() on the export no longer raises Q5-05 (nor Q5-01 or Q2-02); the explanation is in its record',()=>{
    const sf=PX.jv.payload.sf328Record; const f=sfFind(sf).filter(x=>/^(Q5-05|Q5-01|Q2-02)$/.test(x.rule)).map(x=>x.rule+': '+x.msg); REFW.__rec=JSON.stringify(sf);
    const kept=REFW.eval('normalizeRecord(JSON.parse(window.__rec)).explain["5"]'); return (!f.length&&kept===sf.explain['5']&&kept.length>0)||{f,kept}; });
  t('S11 cross-tool: the Q5-05 check can fail: the same export without explain[5] raises Q5-05 in the SF 328 tool',()=>{
    const sf=JSON.parse(JSON.stringify(PX.jv.payload.sf328Record)); delete sf.explain['5']; const f=sfFind(sf).map(x=>x.rule); return f.includes('Q5-05')||f; });
  t('S11 cross-tool: the other fixtures (clean, Negated, uncleared, rich) raise no Q5-05 either',()=>{ const bad=['clean','neg','unc','rich'].filter(k=>sfFind(PX[k].payload.sf328Record).some(x=>x.rule==='Q5-05')); return !bad.length||bad; });
}


/* ═══════════════ T13 (S11). The escaping sweep ═══════════════ */
H('T13 (S11). Escaping sweep: a hostile payload in every text field type, every view and dialog: no injected element, the payload as text');
/* The payload carries a script element, an image with an error handler, a bold element, an attribute break-out (a quote, then autofocus and an onfocus handler) and an svg with onload.
   It goes into every text, number and select field of every lever table (the all-hostile record), the entity profile, scenario names, descriptions, notes, substance-check notes, the adoption attestation and the reviewed-warning notes. */
const XPAY='<script id="xs">window.__pwn=1<\/script><img id="xi" src=x onerror="window.__pwn=2"><b id="xb">bold</b>" autofocus onfocus="window.__pwn=3" x=\'<svg id="xv" onload="window.__pwn=4"></svg>';
const sweepInPage=async function(PAY,CLEANJSON,ALL){
  const out={bad:[],seen:{},errs:[],tags:[]};
  const base={img:document.querySelectorAll('img').length,svg:document.querySelectorAll('svg').length,script:document.querySelectorAll('script').length,iframe:document.querySelectorAll('iframe').length};
  window.__pwn=undefined;
  function chk(w){
    let n=0; ['xs','xi','xb','xv'].forEach(function(i){ if(document.getElementById(i)) n++; });
    if(document.querySelectorAll('img').length!==base.img||document.querySelectorAll('svg').length!==base.svg||document.querySelectorAll('script').length!==base.script||document.querySelectorAll('iframe').length!==base.iframe) n++;
    const all=document.querySelectorAll('*'); for(let i=0;i<all.length;i++){ const as=all[i].attributes; for(let j=0;j<as.length;j++){ const nm=as[j].name; if(/^on/i.test(nm)||nm==='autofocus') n++; } }
    if(window.__pwn!==undefined) n++;
    if(n) out.bad.push(w+':'+n);
    let seen=document.body.textContent.indexOf('<img id="xi"')>=0;
    if(!seen) document.querySelectorAll('input,textarea').forEach(function(e){ if(String(e.value).indexOf('<img id="xi"')>=0) seen=true; });
    out.seen[w]=seen; out.tags.push(w);
  }
  const SKIP=['country','citizenship','cage','controllerCountry','foreignRoleCountry','heldAt','owner','via','level','kind','relation','role'];
  const FREE=Object.create(null); Object.keys(LISTS).forEach(function(n){ LISTS[n].fields.forEach(function(f){ if(!f.t&&SKIP.indexOf(f.k)<0) FREE[f.k]=1; }); });
  ['legalName','operatingName','address','natureOfBusiness','fyEnd'].forEach(function(k){ FREE[k]=1; });
  const clean=JSON.parse(CLEANJSON);
  /* record A (adoptable): hostile text in the free text fields of the existing rows and of the entity, valid otherwise */
  (function walk(o){ if(Array.isArray(o)) o.forEach(walk); else if(o&&typeof o==='object') Object.keys(o).forEach(function(k){ if(typeof o[k]==='string'&&FREE[k]) o[k]=PAY; else walk(o[k]); }); })(clean);
  Object.keys(LISTS).forEach(function(n){ const sp=LISTS[n]; if(n==='revenue.sources') return; const rows=clean.baseline[n]; if(!rows||!rows[0]) return; sp.fields.forEach(function(f){ if(!f.t&&FREE[f.k]&&['name','creditor','party','holder','description','contingent'].indexOf(f.k)<0&&rows[0][f.k]===undefined) rows[0][f.k]=PAY; }); });
  clean.id='sweep-a';
  const RA=normalizeRecord(clean);
  const SA=createScenario(RA,PAY,PAY); scenarioAddOp(RA,SA.id,{op:'update',list:'owners',rowId:'o1',fields:{name:PAY,pctEquity:'3',pctVoting:'3'},note:PAY});
  const addOp=scenarioAddOp(RA,SA.id,{op:'add',list:'debts',fields:{creditor:PAY,country:'Freedonia'},note:PAY});
  SC_IDS.forEach(function(x,i){ setScAnswer(RA,SA.id,x,i===0?'yes':'no'); setScNote(RA,SA.id,x,PAY); }); confirmSubstanceCheck(RA,SA.id);
  const SB=createScenario(RA,'Adopted hostile',PAY); scenarioAddOp(RA,SB.id,{op:'update',list:'owners',rowId:'o2',fields:{name:PAY},note:PAY}); SC_IDS.forEach(function(x){ setScAnswer(RA,SB.id,x,'no'); }); confirmSubstanceCheck(RA,SB.id);
  const ad=adoptScenario(RA,SB.id,{date:todayIso(),confirmed:true,byName:PAY,byTitle:PAY});
  const keys=validate(RA).map(function(f){ return f.key; }).filter(Boolean); keys.forEach(function(k){ RA.dismissed[k]={note:PAY,ts:nowIso()}; });
  RA.dismissed['hostile-key '+PAY]={note:PAY,ts:nowIso()};
  /* record B (all hostile): every field of every list, including the numbers, selects and countries, with the boxes ticked */
  const RB=normalizeRecord({id:'sweep-b',entity:{legalName:PAY,clearance:'cleared'},baseline:{asOf:'2026-01-15',complete:{}},scenarios:[]});
  Object.keys(LISTS).forEach(function(n){ const sp=LISTS[n]; const row={id:'hb-'+n.replace(/\W/g,'')}; sp.fields.forEach(function(f){ if(f.t==='cb') row[f.k]=true; else if(f.t==='roles') row[f.k]={director:true,officer:true,smo:true}; else row[f.k]=PAY; });
    const arr=getPath(RB,sp.path||('baseline.'+n)); arr.push(row); });
  ENTITY_FIELDS.forEach(function(f){ if(f.type!=='check') setPath(RB,f.path,PAY); });
  RB.baseline.revenue.fiscalYear=PAY; RB.baseline.board={votingSeats:PAY}; RB.baseline.complete={L1:true};
  const SD=createScenario(RB,PAY,PAY);
  Object.keys(LISTS).forEach(function(n){ const sp=LISTS[n]; const f={}; sp.fields.forEach(function(x){ if(x.t!=='cb'&&x.t!=='roles') f[x.k]=PAY; }); scenarioAddOp(RB,SD.id,{op:'add',list:n,fields:f,note:PAY}); scenarioAddOp(RB,SD.id,{op:'update',list:n,rowId:'hb-'+n.replace(/\W/g,''),fields:f,note:PAY}); });
  scenarioAddOp(RB,SD.id,{op:'remove',list:'owners',rowId:'hb-owners',note:PAY});
  SC_IDS.forEach(function(x){ setScAnswer(RB,SD.id,x,'unsure'); setScNote(RB,SD.id,x,PAY); });
  validate(RB).map(function(f){ return f.key; }).filter(Boolean).forEach(function(k){ RB.dismissed[k]={note:PAY,ts:nowIso()}; });
  await storePut(RA); await storePut(RB);
  async function visit(tag,rec,draft,adopted){
    await showDashboard(); chk(tag+' dashboard');
    const ds=document.getElementById('dashSearch'); if(ds){ ds.value=PAY; ds.dispatchEvent(new Event('input',{bubbles:true})); chk(tag+' dashboard search'); ds.value=''; ds.dispatchEvent(new Event('input',{bubbles:true})); }
    await openRecord(rec.id);
    for(let i=0;i<STEPS.length;i++){ setStep(STEPS[i][0]); chk(tag+' step '+STEPS[i][0]); }
    refreshFindings(); chk(tag+' findings');
    setView('scenarios'); chk(tag+' scenario list');
    SCN_ID=draft.id; SCN_TAB='edit'; renderScenarios(); chk(tag+' scenario editor and substance check');
    document.querySelectorAll('#scenView [data-act="schange"]').forEach(function(b){ b.click(); }); chk(tag+' scenario editor rows open');
    SCN_TAB='result'; renderScenarios(); chk(tag+' result and reporting panel'); if(!document.getElementById('resReporting')) out.errs.push(tag+': no reporting panel on the result page');
    if(adopted){ SCN_ID=adopted.id; SCN_TAB='edit'; renderScenarios(); chk(tag+' adopted editor'); SCN_TAB='result'; renderScenarios(); chk(tag+' adopted result'); }
    setView('compare'); chk(tag+' compare');
    printScenario(draft); chk(tag+' print draft'); if(adopted){ printScenario(adopted); chk(tag+' print adopted'); }
    SCN_ID=draft.id; SCN_TAB='result'; setView('scenarios'); renderScenarios();
    const dp=openAdoptDialog(draft.id); chk(tag+' adopt dialog'); const ac=document.getElementById('adoptCancel'); if(ac) ac.click(); await dp;
    const de=openExportDialog((adopted||draft).id); chk(tag+' export dialog'); const ec=document.getElementById('expCancel'); if(ec) ec.click(); await de;
    if(adopted){ const dx=openExportDialog(draft.id); chk(tag+' export dialog (refused)'); const ec2=document.getElementById('expCancel'); if(ec2) ec2.click(); await dx; }
  }
  try{ await visit('A',RA,SA,SB); }catch(e){ out.errs.push('A: '+e.message); }
  try{ await visit('B',RB,SD,null); }catch(e){ out.errs.push('B: '+e.message); }
  try{ const nb=nextBaselineRecord(RA,SB.id); if(nb.ok){ await storePut(nb.record); await showDashboard(); chk('next baseline dashboard'); await openRecord(nb.record.id); for(let i=0;i<STEPS.length;i++){ setStep(STEPS[i][0]); chk('next baseline step '+STEPS[i][0]); } } else out.errs.push('next baseline refused: '+JSON.stringify(nb.reasons)); }catch(e){ out.errs.push('NB: '+e.message); }
  try{ await showSettings(); chk('settings'); await showDashboard(); chk('dashboard again'); }catch(e){ out.errs.push('S: '+e.message); }
  out.adopted=ad.ok; out.adoptReasons=ad.ok?null:ad.reasons; out.nviews=out.tags.length; out.pwn=window.__pwn===undefined;
  return out;
};
const SWP=await openPage(newIdb());
await ta('T13 (S11) sweep: the hostile payload in every field type of two records (one adoptable and adopted, one with every field hostile) is text in the dashboard and its search, every baseline step, the findings, the evaluation, the scenario list and editor (rows open), the substance check, the result and reporting panel, the adopted pages, compare, the print views, the adopt and export dialogs (refusals included), the next baseline and settings: no injected element, no handler, no script run',async()=>{
  const r=await SWP.E('('+sweepInPage.toString()+')('+JSON.stringify(XPAY)+','+JSON.stringify(JSON.stringify(CLEAN))+').then(function(x){return JSON.stringify(x);})').then(JSON.parse);
  const need=['A dashboard','A step L1','A step profile','A scenario editor and substance check','A result and reporting panel','A adopted result','A compare','A print adopted','A adopt dialog','A export dialog','B dashboard','B step L1','B step L7','B step profile','B scenario editor and substance check','B result and reporting panel','B compare','B print draft','B adopt dialog','B export dialog'];
  const unseen=need.filter(k=>!r.seen[k]);
  return (r.adopted&&!r.bad.length&&!r.errs.length&&r.pwn&&r.nviews>60&&!unseen.length)||{adopted:r.adopted,reasons:r.adoptReasons&&r.adoptReasons.map(x=>x.msg).slice(0,4),bad:r.bad.slice(0,8),errs:r.errs.slice(0,4),pwn:r.pwn,n:r.nviews,unseen}; },120000);
t('T13 (S11) sweep: the sweep can fail: an unescaped payload placed in a page is detected (an element with an id, an event-handler attribute, an extra image)',()=>{
  const S=SWP; S.D.body.insertAdjacentHTML('beforeend','<div id="s11-canary"><b id="xb">x</b><img src="x" onerror="1"></div>');
  const hit=S.D.getElementById('xb')&&S.D.querySelectorAll('[onerror]').length===1; S.D.getElementById('s11-canary').remove(); return hit||'canary not found'; });
SWP.close();
const RD=makeDom(newIdb()); await RD.window.eval('window.FOCI_READY'); const RW=RD.window, RDoc=RW.document;
const injected=()=>['xs','xi','xb','xv'].some(i=>RDoc.getElementById(i))||!!RDoc.querySelector('[onerror],[onfocus],[onload],[autofocus]')||RW.__pwn!==undefined;
await ta('T13 (S11) the real uiConfirm, uiPrompt and toast: a hostile message, button labels, choice labels and default value are text; the buttons still work',async()=>{
  const p1=RW.uiConfirm(XPAY,{ok:XPAY,cancel:XPAY}); const body1=RDoc.querySelector('.modal-body').textContent; const btns=[...RDoc.querySelectorAll('.modal-actions button')].map(b=>b.textContent); const inj1=injected(); RDoc.querySelector('.modal-actions .btn.primary').click(); const v1=await p1;
  const p2=RW.uiPrompt(XPAY,{ok:XPAY,cancel:XPAY,value:XPAY}); const body2=RDoc.querySelector('.modal-body').textContent; const val=RDoc.querySelector('.modal input').value; const inj2=injected(); RDoc.querySelector('.modal-actions button').click(); const v2=await p2;
  const p3=RW.uiPrompt(XPAY,{choices:[['a',XPAY],['b','Plain']]}); const opts=[...RDoc.querySelectorAll('.modal select option')].map(o=>o.textContent); const inj3=injected(); RDoc.querySelector('.modal-actions button').click(); await p3;
  RW.eval('toast('+JSON.stringify(XPAY)+')'); const toastTxt=RDoc.getElementById('toast').textContent, toastKids=RDoc.getElementById('toast').children.length;
  return (body1===XPAY&&btns.every(b=>b===XPAY)&&!inj1&&v1===true&&body2===XPAY&&val===XPAY&&!inj2&&v2===null&&opts[0]===XPAY&&!inj3&&toastTxt===XPAY&&toastKids===0&&!injected())||{body1:body1.slice(0,40),btns,val:val&&val.slice(0,30),v1,v2,opts,toastKids}; });
await ta('T13 (S11) the import confirmation is text: a backup whose created and release fields carry the payload (the hash covers only the records) is shown in the real dialog as text, and Cancel imports nothing',async()=>{
  const o=JSON.parse(await RW.eval('makeBackup([normalizeRecord({id:"s11-hostile-import",entity:{legalName:'+JSON.stringify(XPAY)+'}})])')); o.created=XPAY; o.release=XPAY;
  const p=RW.importBackupText(JSON.stringify(o)); await waitFor(()=>RDoc.querySelector('.modal-body'),'the import dialog'); const body=RDoc.querySelector('.modal-body').textContent; const inj=injected(); RDoc.querySelector('.modal-actions button').click(); const r=await p;
  const n=(await RW.eval('storeAll()')).length; return (r.cancelled===true&&n===0&&!inj&&body.includes('integrity check passed')&&!injected())||{r,n,inj,body:body.slice(0,80)}; });
await ta('T13 (S11) a hostile record imported from a backup renders as text on the dashboard, and the refusal message of a hostile file is text',async()=>{
  const text=await RW.eval('makeBackup([normalizeRecord({id:"s11-hostile-card",entity:{legalName:'+JSON.stringify(XPAY)+',operatingName:'+JSON.stringify(XPAY)+'}})])');
  const p=RW.importBackupText(text); await waitFor(()=>RDoc.querySelector('.modal-body'),'the dialog'); RDoc.querySelectorAll('.modal-actions button')[1].click(); const r=await p; await sleep(30);
  const card=RDoc.querySelector('#dashCards .dcard h3'); const okCard=card&&card.textContent===XPAY&&!injected();
  const p2=RW.importBackupText(JSON.stringify({format:XPAY,records:[]})); await waitFor(()=>RDoc.querySelector('.modal-body'),'the refusal'); const body=RDoc.querySelector('.modal-body').textContent; RDoc.querySelector('.modal-actions button').click(); await p2;
  return (r.add===1&&okCard&&/not a FOCI Prep Tool backup/.test(body)&&!injected())||{r,okCard,body:body.slice(0,60)}; });
RW.close();


/* ═══════════════ T14. No network: the tripwire, the built file, and one full walk-through ═══════════════ */
H('T14. No network: the recorders catch every route, the built file holds no network string, and a full UI walk-through ends with zero calls');
/* The recorders are tested first, in their own window and sink: a tripwire that cannot trip proves nothing. */
await ta('T14 the recorders work: each network API, window.open, service worker registration, form submission, an external link click and an element given an http(s) or protocol-relative address is recorded; data:, blob: and fragment addresses are not',async()=>{
  const sink=[]; const P=await openPage(newIdb(),null,{sink,realDialogs:true}); const w=P.w, D=P.D; const n=()=>sink.length;
  const tryit=f=>{ try{ f(); }catch(e){} };
  const trips=[
    ['fetch',()=>w.fetch('https://example.invalid/')],['XMLHttpRequest',()=>new w.XMLHttpRequest()],['WebSocket',()=>new w.WebSocket('wss://example.invalid/')],['EventSource',()=>new w.EventSource('https://example.invalid/')],
    ['sendBeacon',()=>w.navigator.sendBeacon('https://example.invalid/','x')],['window.open',()=>w.open('https://example.invalid/')],['serviceWorker.register',()=>w.navigator.serviceWorker.register('sw.js')],
    ['img.src http',()=>{ const i=D.createElement('img'); i.src='https://example.invalid/a.png'; }],['img.src protocol-relative',()=>{ const i=D.createElement('img'); i.src='//example.invalid/a.png'; }],
    ['new Image().src',()=>{ const i=new w.Image(); i.src='http://example.invalid/a.png'; }],['script.src',()=>{ const e=D.createElement('script'); e.src='https://example.invalid/a.js'; }],['link.href',()=>{ const e=D.createElement('link'); e.href='https://example.invalid/a.css'; }],
    ['iframe.src',()=>{ const e=D.createElement('iframe'); e.src='https://example.invalid/'; }],['setAttribute src',()=>{ D.createElement('img').setAttribute('src','//example.invalid/a.png'); }],['setAttribute href on link',()=>{ D.createElement('link').setAttribute('href','http://example.invalid/a.css'); }],
    ['form.submit',()=>D.createElement('form').submit()],['form.requestSubmit',()=>D.createElement('form').requestSubmit()],['form action',()=>{ D.createElement('form').action='https://example.invalid/'; }],
    ['submit event',()=>{ const f=D.createElement('form'); D.body.appendChild(f); f.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true})); f.remove(); }],
    ['link click',()=>{ const a=D.createElement('a'); a.setAttribute('href','https://example.invalid/'); D.body.appendChild(a); a.click(); a.remove(); }]];
  const missed=[]; for(const [name,f] of trips){ const before=n(); tryit(f); if(n()!==before+1) missed.push(name+' ('+(n()-before)+')'); }
  const before=n(); tryit(()=>{ const i=D.createElement('img'); i.src='data:image/gif;base64,R0lGODlhAQABAAAAACw='; });
  tryit(()=>{ const a=D.createElement('a'); a.href='blob:fake/1'; a.download='x.json'; D.body.appendChild(a); a.click(); a.remove(); }); tryit(()=>{ const a=D.createElement('a'); a.setAttribute('href','#top'); D.body.appendChild(a); a.click(); a.remove(); });
  tryit(()=>{ D.createElement('link').setAttribute('href','data:text/css,a{}'); }); const clean=n()===before;
  P.close(); return (!missed.length&&clean&&sink.length===trips.length)||{missed,clean,recorded:sink.length}; });

t('T14 the built file holds no string that would issue a network request at run time (complements T1): no network API, no window.open, form, link, image, script, frame or media element, no @import or url(), no location change, no worker, no service worker, no refresh or prefetch hint',()=>{
  const code=appJs.replace(/\/\*[\s\S]*?\*\//g,'').replace(/(^|[^:\\'"`])\/\/[^\n]*/g,'$1');
  const pats=[['fetch(',/\bfetch\s*\(/],['XMLHttpRequest',/XMLHttpRequest/],['WebSocket',/WebSocket/],['EventSource',/EventSource/],['sendBeacon',/sendBeacon/],['importScripts',/importScripts/],['serviceWorker',/serviceWorker/],['Worker',/\b(Shared)?Worker\b/],
    ['window.open',/\bwindow\.open\b|(^|[^\w$.])open\s*\(\s*['"`]/],['location change',/\b(window\.|document\.)?location\s*(\.\s*(href|assign|replace|reload)\b|=[^=])/],['new Image',/new\s+Image\b/],['dynamic import',/(^|[^\w$.])import\s*\(/],
    ['createElement of a loading element',/createElement\(\s*['"`](script|img|link|iframe|frame|object|embed|video|audio|source|track|form|base|meta)['"`]/i],['form submit',/\.(submit|requestSubmit)\s*\(/],['loading element in markup',/<(script\s[^>]*src|img|link|iframe|frame|object|embed|video|audio|source|track|form|base)\b/i],
    ['http(s) or protocol-relative address',/(https?:)?\/\/[A-Za-z0-9][A-Za-z0-9.-]*\.[A-Za-z]{2,}/],['@import or url()',/@import|\burl\s*\(/],['refresh, prefetch or ping',/http-equiv\s*=\s*["']?refresh|rel\s*=\s*["']?(prefetch|preconnect|dns-prefetch|preload|stylesheet)|\bping\s*=/i]];
  const hits=pats.filter(p=>p[1].test(code)).map(p=>p[0]); const htmlHits=[]; const body=HTML.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'');
  if(/<(script\s[^>]*src|img|link|iframe|frame|object|embed|video|audio|source|track|form|base)\b/i.test(body)) htmlHits.push('loading element in the page markup'); if(/@import|\burl\s*\((?!\s*['"]?data:)/i.test(body)) htmlHits.push('@import or url() in the style block');
  return (!hits.length&&!htmlHits.length)||{hits,htmlHits}; });

/* The walk-through: a fresh window, the page's own dialogs, real events only (clicks and typed input; the file chooser's File is handed to the input's change event, as a browser does). */
const WK={net:[],errs:[],prints:0};
const wkRejection=r=>WK.errs.push('unhandledRejection: '+(r&&r.message||r)); process.on('unhandledRejection',wkRejection);
const answerModal=async(S,o)=>{ o=o||{}; const box=await waitFor(()=>S.D.querySelector('.modal-actions')&&S.D.querySelector('.modal'),'a dialog'); const msg=S.D.querySelector('.modal-body').textContent;
  if(o.text!==undefined){ const inp=box.querySelector('input,textarea'); inp.value=o.text; S.fire(inp,'input'); }
  const b=[...box.querySelectorAll('.modal-actions button')]; (o.ok===false?b[0]:b[b.length-1]).click(); await waitFor(()=>!S.D.querySelector('.modal'),'the dialog to close'); return msg; };
const wkClickAdd=(S,lever,list)=>clickAdd(S,lever,list);
const wkRead=(S,blob)=>new Promise((res,rej)=>{ const fr=new S.w.FileReader(); fr.onload=()=>res(fr.result); fr.onerror=()=>rej(fr.error); fr.readAsText(blob); });
const wkToday=()=>new Date().toISOString().slice(0,10);
const WS=await openPage(newIdb(),null,{sink:WK.net,errs:WK.errs,realDialogs:true}); const WSD=WS.D;
WS.w.print=function(){ WK.prints++; }; WS.w.scrollTo=function(){};   /* jsdom does not implement print or scrollTo */
WK.downloads=0; { const ac=WS.w.HTMLAnchorElement.prototype.click; WS.w.HTMLAnchorElement.prototype.click=function(){ if(this.hasAttribute('download')){ WK.downloads++; return; } return ac.apply(this,arguments); }; }   /* jsdom cannot "navigate" to a blob: download link; the click is counted instead */ WS.w.eval('window.__BLOBS=[];URL.createObjectURL=function(b){window.__BLOBS.push(b);return "blob:fake/"+window.__BLOBS.length;};URL.revokeObjectURL=function(){};');
const wkFields=(S,id,o)=>Object.keys(o).forEach(k=>{ const el=S.byId('l-'+id+'-'+k); if(el.type==='checkbox') setCheck(S,'l-'+id+'-'+k,o[k]); else S.typeIn('l-'+id+'-'+k,o[k]); });
const wkRow=(S,lever,list,idx,fields,path)=>{ wkClickAdd(S,lever,list); const id=S.E('CUR.'+(path||'baseline.'+list)+'['+idx+'].id'); wkFields(S,id,fields); return id; };
let wkId, wkRows={}, wkA, wkB;

await ta('T14 walk-through 1: the page loads in a fresh window with the recorders in place; the dashboard is empty and the disclaimer shows',async()=>{
  return (WS.cards().length===0&&/not affiliated/i.test(WS.byId('disclaimer').textContent)&&WS.E('DB.ls')===false&&WK.net.length===0)||{n:WS.cards().length,net:WK.net}; });
await ta('T14 walk-through 2: + New entity opens the profile; every profile field is filled through its control',async()=>{
  WS.byId('btnNew').click(); await waitFor(()=>WS.E('CUR')&&WSD.getElementById('f-entity-legalName'),'the new entity view'); wkId=WS.E('CUR.id');
  WS.typeIn('f-entity-legalName','Walkthrough Test Systems LLC'); WS.typeIn('f-entity-operatingName','Walkthrough Test'); WS.typeIn('f-entity-address','1 Sample Road, Testville'); WS.typeIn('f-entity-cage','1ABC2');
  WS.typeIn('f-entity-natureOfBusiness','Fictional testing services'); WS.typeIn('f-entity-fyEnd','December 31'); WS.typeIn('f-entity-orgType','Corporation'); WS.typeIn('f-entity-publiclyTraded','No'); WS.typeIn('f-entity-clearance','cleared');
  setCheck(WS,'f-entity-highestCleared',true); setCheck(WS,'f-entity-isSubcontractor',false); WS.typeIn('f-entity-lastSf328Date','2025-06-30'); WS.typeIn('baselineAsOf','2026-01-15');   /* batch 3 (R-9 a, ADP-06): adoption needs the baseline date, so the walk-through enters it through its own control */
  const e=WS.J('CUR.entity'); return (WS.E('CUR.baseline.asOf')==='2026-01-15'&&e.legalName==='Walkthrough Test Systems LLC'&&e.cage==='1ABC2'&&e.orgType==='Corporation'&&e.clearance==='cleared'&&e.highestCleared===true&&e.lastSf328Date==='2025-06-30'&&!rulesInPanel(WS).includes('ENT-02'))||e; });
await ta('T14 walk-through 3: L1 owners and L5 parents and affiliates are filled and each area is confirmed',async()=>{
  WS.byId('step-L1').click();
  wkRows.o1=wkRow(WS,'L1','owners',0,{name:'Alpine Fictional Holdings',country:'Ruritania',pctEquity:'40',pctVoting:'20%'});
  wkRows.o2=wkRow(WS,'L1','owners',1,{name:'Birch Sample Fund',country:'Freedonia',pctEquity:'30',pctVoting:'10'}); setCheck(WS,'complete-L1',true);
  WS.byId('step-L5').click(); wkRows.pa1=wkRow(WS,'L5','parents',0,{name:'Northwind Fictional Parent',country:'Ruritania',pctOfEntity:'60'});
  wkRows.af1=wkRow(WS,'L5','affiliates',0,{name:'Cedar Test Ltd',country:'Freedonia',pctOwned:'8',relation:'Subsidiary'}); setCheck(WS,'complete-L5',true);
  const c=WS.J('CUR.baseline.complete'); return (WS.E('CUR.baseline.owners.length')===2&&WS.E('CUR.baseline.parents.length')===1&&WS.E('CUR.baseline.affiliates.length')===1&&c.L1===true&&c.L5===true)||c; });
await ta('T14 walk-through 4: L2 rights and voting seats, L3 people (with the U.S. SMO, FSO and ITPSO) are filled and confirmed; L4 shows the SMO',async()=>{
  WS.byId('step-L2').click(); WS.typeIn('f-baseline-board-votingSeats','5');
  wkRows.rt1=wkRow(WS,'L2','rights',0,{holder:'Alpine Fictional Holdings',country:'Ruritania',kind:'Information right',basis:'Governance documents'}); setCheck(WS,'complete-L2',true);
  WS.byId('step-L3').click();
  wkRows.p1=wkRow(WS,'L3','people',0,{name:'Pat Example',citizenship:'US',residesUS:'Yes','roles-officer':true,'roles-smo':true}); wkRows.p2=wkRow(WS,'L3','people',1,{name:'Quinn Sample',citizenship:'US',residesUS:'Yes','roles-fso':true,'roles-itpso':true}); setCheck(WS,'complete-L3',true);
  WS.byId('step-L4').click(); const smo=/Pat Example/.test(WS.byId('smoTable').textContent)&&WSD.querySelectorAll('#smoTable [data-smo]').length===1;
  return (smo&&WS.E('CUR.baseline.rights.length')===1&&WS.E('CUR.baseline.people.length')===2&&WS.E('CUR.baseline.complete.L2')===true&&WS.E('CUR.baseline.complete.L3')===true&&WS.E('CUR.baseline.board.votingSeats')==='5')||{smo}; });
await ta('T14 walk-through 5: L6 segments, L7 debt, L8 revenue, L9 arrangements and Other factors are filled; L7, L8, L9 and Other are confirmed (L6 has no confirmation)',async()=>{
  WS.byId('step-L6').click(); wkRows.sg1=wkRow(WS,'L6','segments',0,{name:'Test Division',kind:'Division'}); const noBox=!WSD.getElementById('complete-L6');
  WS.byId('step-L7').click(); wkRows.d1=wkRow(WS,'L7','debts',0,{creditor:'Delta Sample Bank',country:'Freedonia'}); setCheck(WS,'complete-L7',true);
  WS.byId('step-L8').click(); WS.typeIn('f-baseline-revenue-fiscalYear','2025'); WS.typeIn('f-baseline-revenue-totalForeignPct','8'); wkRows.rs1=wkRow(WS,'L8','revenue.sources',0,{name:'Eastern Sample Buyer',country:'Ruritania',pct:'3'},'baseline.revenue.sources'); setCheck(WS,'complete-L8',true);
  WS.byId('step-L9').click(); wkRows.ar1=wkRow(WS,'L9','arrangements',0,{party:'Echo Fictional Partners',country:'Freedonia',pctIncome:'2'}); setCheck(WS,'complete-L9',true);
  WS.byId('step-OTHER').click(); wkRows.of1=wkRow(WS,'OTHER','otherFactors',0,{description:'A fictional informal influence',party:'Foxtrot Sample Co',country:'Ruritania'}); setCheck(WS,'complete-OTHER',true);
  const c=WS.J('CUR.baseline.complete'); return (noBox&&['L1','L2','L3','L5','L7','L8','L9','OTHER'].every(k=>c[k]===true)&&WS.E('CUR.baseline.segments.length')===1&&WS.E('CUR.baseline.revenue.sources.length')===1)||{noBox,c}; });
await ta('T14 walk-through 6: the baseline evaluation shows the ten items, the statements and the disclaimer, and no Error finding is open',async()=>{
  WS.byId('step-eval').click(); const keys=[...WSD.querySelectorAll('#evalTable tbody tr')].map(r=>r.dataset.item); const got=[...WSD.querySelectorAll('#evalStatements [data-statement]')].map(p=>[p.dataset.statement,p.textContent]);
  const errs=WS.J('validate(CUR).filter(function(f){return f.sev==="error";}).map(function(f){return f.rule+": "+f.msg;})'); await WS.E('flushSave()');
  return (JSON.stringify(keys)==='["1","2","3","4","5","6","7a","7b","8","9"]'&&JSON.stringify(got)===JSON.stringify(WANT_STM)&&!errs.length)||{keys,errs}; });

await ta('T14 walk-through 7: scenario 1 is created through the name prompt; Remove, Change and a note give a remove op and an update op; the diff shows the change',async()=>{
  WS.byId('navScenarios').click(); WS.byId('btnNewScn').click(); await answerModal(WS,{text:'Walk-through scenario one'}); await waitFor(()=>WSD.getElementById('scnName'),'the scenario editor'); wkA=WS.E('CUR.scenarios[0].id');
  WS.byId('srow-'+wkRows.o2).querySelector('[data-act="srem"]').click(); await waitFor(()=>WS.E('CUR.scenarios[0].ops.some(function(o){return o.op==="remove";})'),'the remove op');
  WS.byId('srow-'+wkRows.o1).querySelector('[data-act="schange"]').click(); WS.typeIn('s-'+wkRows.o1+'-pctEquity','4'); WS.typeIn('s-'+wkRows.o1+'-pctVoting','4');
  const ops=WS.J('CUR.scenarios[0].ops.map(function(o){return o.op;})'); WS.typeIn('snote-'+WS.E('CUR.scenarios[0].ops[0].id'),'A fictional real-world change');
  return (JSON.stringify(ops)==='["remove","update"]'&&WSD.querySelectorAll('#diffTable tbody tr').length===10)||ops; });
await ta('T14 walk-through 8: scenario 2 is created; Add foreign debt, Change an affiliate and Remove a segment give an add, an update and a remove op',async()=>{
  WS.byId('scnBack').click(); WS.byId('btnNewScn').click(); await answerModal(WS,{text:'Walk-through scenario two'}); await waitFor(()=>WSD.getElementById('scnName'),'the scenario editor'); wkB=WS.E('CUR.scenarios[1].id');
  WSD.querySelector('#slist-debts [data-act="sadd"]').click(); await waitFor(()=>WS.E('CUR.scenarios[1].ops.length')===1,'the add op'); const rid=WS.E('CUR.scenarios[1].ops[0].rowId'); WS.typeIn('s-'+rid+'-creditor','Golf Fictional Bank'); WS.typeIn('s-'+rid+'-country','Freedonia');
  WS.byId('srow-'+wkRows.af1).querySelector('[data-act="schange"]').click(); WS.typeIn('s-'+wkRows.af1+'-pctOwned','9');
  WS.byId('srow-'+wkRows.sg1).querySelector('[data-act="srem"]').click(); await waitFor(()=>WS.E('CUR.scenarios[1].ops.some(function(o){return o.op==="remove";})'),'the remove op');
  const ops=WS.J('CUR.scenarios[1].ops.map(function(o){return o.op;})'); return (JSON.stringify(ops)==='["add","update","remove"]'&&WS.E('CUR.baseline.debts.length')===1&&WS.E('CUR.baseline.segments.length')===1)||ops; });
await ta('T14 walk-through 9: the substance check of scenario 2 is answered (all No) and confirmed; the result page shows the outcome, the statements and the disclaimer',async()=>{
  pickAll(WS); await confirmSc(WS); const st=WS.J('substanceCheck(CUR,CUR.scenarios[1])'); WS.byId('scnTabResult').click();
  return (st.complete===true&&WS.byId('resClass').textContent.length>0&&stmOk(WS,'#resStatements')&&/SF 328 \(Rev\. 7\/2026\)|7\/2026/.test(WS.byId('resEdition').textContent))||{complete:st.complete,cls:WS.byId('resClass').textContent}; });
await ta('T14 walk-through 10: scenario 1 is opened; a confirmed substance-check Yes blocks "Negated" (the safeguard), then every question is answered No and confirmed',async()=>{
  WS.byId('scnBack').click(); WSD.querySelector('#scnList [data-scn="'+wkA+'"] [data-act="sopen"]').click(); await waitFor(()=>WSD.getElementById('scnSC'),'the substance check');
  pickAll(WS,{'SC-1':'yes'}); await confirmSc(WS); const y=WS.J('substanceCheck(CUR,CUR.scenarios[0])'); WS.byId('scnTabResult').click(); const clsYes=WS.byId('resClass').textContent;
  WS.byId('scnTabEdit').click(); pickAll(WS); await confirmSc(WS); const st=WS.J('substanceCheck(CUR,CUR.scenarios[0])'); WS.byId('scnTabResult').click(); const a=WS.byId('resClass').textContent;
  return (y.blocksNegated===true&&clsYes!=='Negated'&&st.complete===true&&st.blocksNegated===false&&a.length>0&&stmOk(WS,'#resStatements'))||{yesBlocks:y.blocksNegated,clsYes,complete:st.complete,a}; });
await ta('T14 walk-through 11: Print report (window.print stubbed) and the compare view show the statements; the print area is filled',async()=>{
  WS.byId('btnPrintResult').click(); await sleep(30); const printed=WK.prints===1&&stmOk(WS,'#printArea');
  WS.byId('navCompare').click(); await sleep(20); const cmp=stmOk(WS,'#compareView')&&/Walk-through scenario one/.test(WS.byId('compareView').textContent)&&/Walk-through scenario two/.test(WS.byId('compareView').textContent);
  WS.byId('navScenarios').click(); const lnk=WSD.querySelector('#scnList [data-scn="'+wkA+'"] [data-act="sopen"]'); if(lnk) lnk.click(); await waitFor(()=>WSD.getElementById('scnTabResult'),'the scenario page'); WS.byId('scnTabResult').click();
  return (printed&&cmp)||{printed,cmp,prints:WK.prints}; });
await ta('T14 walk-through 12: Mark adopted opens the dialog; an empty entry is refused with reasons; a valid entry adopts scenario 1 through the dialog',async()=>{
  WS.byId('btnAdopt').click(); await waitFor(()=>WSD.getElementById('adoptDialog'),'the adopt dialog'); WS.byId('adoptConfirm').click(); await sleep(20);
  const refused=!!WSD.getElementById('adoptReasons')&&WS.E('CUR.scenarios[0].status')==='draft'; WS.byId('adoptDate').value=wkToday(); WS.byId('adoptName').value='Ann Example'; WS.byId('adoptTitle').value='Senior Official'; WS.byId('adoptAttest').checked=true;
  WS.byId('adoptConfirm').click(); await waitFor(()=>!WSD.getElementById('adoptDialog'),'the dialog to close'); await sleep(30);
  return (refused&&WS.E('CUR.scenarios[0].status')==='adopted'&&WS.E('CUR.scenarios[0].adoption.attest.confirmed')===true&&!!WSD.getElementById('btnExport')&&stmOk(WS,'#resStatements'))||{refused,status:WS.E('CUR.scenarios[0].status'),reasons:reasonsOf(WS,'adoptReasons')}; });
await ta('T14 walk-through 13: the export dialog opens, Download writes one JSON file through a Blob (URL.createObjectURL stubbed) and the dialog closes',async()=>{
  WS.byId('btnExport').click(); await waitFor(()=>WSD.getElementById('exportDialog'),'the export dialog'); const stm=stmOk(WS,'#expStatements'); const n0=WS.E('window.__BLOBS.length');
  WS.byId('expDownload').click(); await waitFor(()=>WS.E('window.__BLOBS.length')===n0+1&&!WSD.getElementById('exportDialog'),'the download'); const e=JSON.parse(await wkRead(WS,WS.w.__BLOBS[n0]));
  return (stm&&e.format==='foci-prep-sf328-handoff'&&/\.json$/.test(WS.E('window.__lastDownload.name')))||{stm,format:e.format}; });
await ta('T14 walk-through 14: Reopen as draft (the page\'s own confirmation) returns scenario 1 to a draft; Mark adopted adopts it again through the dialog',async()=>{
  WS.byId('btnReopen').click(); const msg=await answerModal(WS,{ok:true}); await waitFor(()=>WS.E('CUR.scenarios[0].status')==='draft','the reopen'); await sleep(20); WS.byId('scnTabResult').click();
  WS.byId('btnAdopt').click(); await waitFor(()=>WSD.getElementById('adoptDialog'),'the adopt dialog'); WS.byId('adoptDate').value=wkToday(); WS.byId('adoptName').value='Ann Example'; WS.byId('adoptTitle').value='Senior Official'; WS.byId('adoptAttest').checked=true;
  WS.byId('adoptConfirm').click(); await waitFor(()=>!WSD.getElementById('adoptDialog'),'the dialog to close'); await sleep(30);
  return (msg.length>0&&WS.E('CUR.scenarios[0].status')==='adopted'&&WS.E('CUR.audit.filter(function(a){return a.action==="Scenario adopted";}).length')===2)||{msg,status:WS.E('CUR.scenarios[0].status'),reasons:reasonsOf(WS,'adoptReasons')}; });
await ta('T14 walk-through 15: Start next baseline (the page\'s own confirmation) creates and opens a second record whose areas are unconfirmed',async()=>{
  WS.byId('btnNextBaseline').click(); const msg=await answerModal(WS,{ok:true}); await waitFor(()=>WS.E('CUR&&CUR.parentId')===wkId,'the new record to open'); await sleep(20);
  return (/next baseline/i.test(msg)&&Object.values(WS.J('CUR.baseline.complete')).every(v=>v===false)&&WS.E('CUR.scenarios.length')===0)||msg; });
await ta('T14 walk-through 16: Full backup writes the backup Blob; Import backup with that file shows the page\'s own confirmation and restores',async()=>{
  WS.byId('btnEntBack').click(); await waitFor(()=>WS.cards().length===2,'the dashboard with two records'); const n0=WS.E('window.__BLOBS.length');
  WS.byId('btnBackup').click(); await waitFor(()=>WS.E('window.__BLOBS.length')===n0+1,'the backup'); const txt=await wkRead(WS,WS.w.__BLOBS[n0]); const e=JSON.parse(txt);
  const inp=WS.byId('impFile'); let clicks=0; inp.click=()=>{ clicks++; }; WS.byId('btnImport').click();
  Object.defineProperty(inp,'files',{value:[new WS.w.File([txt],'backup.json',{type:'application/json'})],configurable:true}); WS.fire(inp,'change'); const msg=await answerModal(WS,{ok:true}); await sleep(60);
  return (e.format==='foci-prep-tool-backup'&&e.count===2&&clicks===1&&/integrity check passed/.test(msg)&&WS.cards().length===2&&inp.value==='')||{format:e.format,count:e.count,clicks,msg:msg.slice(0,80),cards:WS.cards().length}; });
await ta('T14 walk-through 17: Delete on the second record (the page\'s own confirmation) removes it; the first record stays',async()=>{
  const kid=WS.cards().find(c=>c.dataset.id!==wkId); kid.querySelector('[data-act="del"]').click(); const msg=await answerModal(WS,{ok:true}); await waitFor(()=>WS.cards().length===1,'the record to go');
  return (/cannot be recovered/.test(msg)&&WS.cards()[0].dataset.id===wkId)||msg; });
await ta('T14 the walk-through ends with zero recorded network calls and zero uncaught errors, console errors or unhandled rejections; no dialog is left open',async()=>{
  await sleep(100); const open=!!WSD.querySelector('.modal'); WS.close(); process.removeListener('unhandledRejection',wkRejection);
  return (WK.net.length===0&&WK.errs.length===0&&!open&&NET_CALLS.length===0&&WK.downloads===2)||{net:WK.net,errs:WK.errs.slice(0,5),open,downloads:WK.downloads}; });


/* ═══════════════ About view (DESIGN.md section 12, item 12) ═══════════════ */

/* ═══════════════ T13 (build review): the frozen snapshot is normalized on read and on backup import ═══════════════ */
H('T13 (build review). Snapshot normalization: hostile values are dropped or refused with a named reason, never rendered');
const sameDeep=(a,b)=>require('util').isDeepStrictEqual(a,b);
const SNP=await openPage(newIdb());
const SNAP_PRE=S11PRE+'var a=adoptScenario(R,S.id,IN);var G=function(){return JSON.parse(JSON.stringify(S.adoption.snapshot));};';
const snapTry=async(label,edit,expectReason)=>ta('T13 normalizeSnapshot refuses '+label+' with a named reason',async()=>{
  const r=await pgx(SNP,SNAP_PRE+'var g=G();'+edit+'var n=normalizeSnapshot(g);return {adopted:a.ok,ok:n.ok,reason:n.reason||null,has:!!n.snapshot};');
  return (r.adopted===true&&r.ok===false&&typeof r.reason==='string'&&r.reason.length>3&&expectReason.test(r.reason)&&r.has===false)||r; });
await ta('T13 normalizeSnapshot accepts an untouched adopted snapshot, returns a copy equal to it, and is idempotent',async()=>{
  const r=await pgx(SNP,SNAP_PRE+'var g=G();var n=normalizeSnapshot(g);var n2=n.ok?normalizeSnapshot(n.snapshot):null;return {adopted:a.ok,ok:n.ok,same:n.ok&&JSON.stringify(n.snapshot)===JSON.stringify(g),idem:!!n2&&n2.ok&&JSON.stringify(n2.snapshot)===JSON.stringify(n.snapshot),sep:n.ok&&n.snapshot!==g};');
  return (r.adopted&&r.ok&&r.same&&r.idem&&r.sep)||r; });
await snapTry('markup in a factor number','g.factors.baseline[0].n="<img src=x onerror=alert(1)>";',/./);
await snapTry('a factor number that is text','g.factors.scenario[1].n="2";',/./);
await snapTry('a factor number that is not an integer','g.factors.baseline[2].n=2.5;',/./);
await snapTry('an unknown answer (maybe) on an item','g.evaluation.items["1"].answer="maybe";',/./);
await snapTry('an unknown answer on a baseline item','g.baselineEval.items["2"].answer="<b>yes</b>";',/./);
await snapTry('a diff with too few entries','g.diff.pop();',/./);
await snapTry('a diff with too many entries','g.diff.push(g.diff[0]);',/./);
await snapTry('a factors array with too few entries','g.factors.baseline.pop();',/./);
await snapTry('a factors array that is an object','g.factors={"0":g.factors.baseline[0]};',/./);
await snapTry('the state missing','delete g.state;',/./);
await snapTry('a snapshot that is not an object (an array)','g=[g];',/./);
await snapTry('a snapshot that is null','g=null;',/./);
await ta('T13 normalizeSnapshot drops extra keys, replaces the outcome label, definition and Negated sentence with the tool\'s own text, and does not keep an own "__proto__" key or pollute Object.prototype',async()=>{
  const r=await pgx(SNP,SNAP_PRE+'var g=G();g.extraKey="<img src=x onerror=alert(1)>";g.outcome.label="<script>x</script>";g.outcome.definition="Injected";g.outcome.negatedLine="Injected";g.outcome.extra="x";g.evaluation.items["1"].extra="<b>";'
    +'Object.defineProperty(g,"__proto__",{value:{polluted:true},enumerable:true,configurable:true,writable:true});var n=normalizeSnapshot(g);var s=n.ok?n.snapshot:null;'
    +'return {ok:n.ok,reason:n.reason||null,extra:s&&("extraKey" in s),own:s&&Object.prototype.hasOwnProperty.call(s,"__proto__"),label:s&&s.outcome.label,def:s&&s.outcome.definition,neg:s&&s.outcome.negatedLine,oextra:s&&("extra" in s.outcome),iextra:s&&("extra" in s.evaluation.items["1"]),poll:({}).polluted===true,want:OUTCOME_CLASSES[s?s.outcome.cls:"negated"]};');
  if(r.ok===false) return (r.reason&&r.poll===false)||r;   /* a snapshot refused whole for the crafted key is also acceptable: nothing reaches the DOM */
  return (r.extra===false&&r.own===false&&r.label===r.want.label&&r.def===r.want.definition&&r.neg===NEG_LINE_DESIGN&&r.oextra===false&&r.iextra===false&&r.poll===false)||r; });
/* CHANGED ON PURPOSE (OD-18, DESIGN.md 2.7 and 14, T13 and T15): the stored snapshot is kept exactly as read. It is no longer set to null with a "snapshotRefused" note on read; the check is made on a copy (snapshotCheck), and the refusal reads "cannot be read by this release: <reason>". */
await ta('T13 on read (OD-18): a record whose stored snapshot fails the check keeps adoption.snapshot exactly as stored (deep-equal, no snapshotRefused property); snapshotCheck names the reason; the scenario is still adopted; export refuses with "cannot be read by this release: " and that reason; a good snapshot is still readable',async()=>{
  const r=await pgx(SNP,SNAP_PRE+'var g=G();g.factors.baseline[0].n="<img src=x onerror=alert(1)>";var raw=JSON.parse(JSON.stringify(R));raw.scenarios[0].adoption.snapshot=g;var N=normalizeRecord(raw);var s=N.scenarios[0];var ex=exportRefusals(N,s.id);var ck=snapshotCheck(s);'
    +'var good=normalizeRecord(JSON.parse(JSON.stringify(R)));var gc=snapshotCheck(good.scenarios[0]);return {adopted:a.ok,orig:g,snap:s.adoption.snapshot,keys:Object.keys(s.adoption),ckOk:ck.ok,reason:ck.reason,status:s.status,ex:ex,goodOk:gc.ok};');
  const snapEx=r.ex.find(x=>x.code==='snapshot');
  return (r.adopted&&sameDeep(r.snap,r.orig)&&!r.keys.includes('snapshotRefused')&&r.ckOk===false&&typeof r.reason==='string'&&r.reason.length>3&&r.status==='adopted'&&snapEx&&snapEx.msg==='The frozen snapshot of this adoption cannot be read by this release: '+r.reason+'.'&&r.goodOk===true)||r; });
await ta('T13 a hostile snapshot never reaches the page as markup (OD-18): the record keeps the stored value, yet rendering the scenario list, result and compare views for the adopted scenario shows no injected element and the hostile text appears nowhere',async()=>{
  const rec=await pgx(SNP,SNAP_PRE+'var g=G();g.factors.baseline[0].n="<img id=snapx src=x onerror=alert(1)>";g.evaluation.items["1"].answer="<img id=snapy src=x>";g.state.entity.legalName="<img id=snapz src=x>";var raw=JSON.parse(JSON.stringify(R));raw.id="t13-hostile-snap";raw.scenarios[0].adoption.snapshot=g;return raw;');
  const U=await openScnPage(newIdb(),rec); U.byId('navScenarios').click(); U.D.querySelector('#scnList [data-act="sopen"]').click(); await waitFor(()=>U.D.getElementById('scnTabResult'),'the scenario page'); U.byId('scnTabResult').click(); await sleep(30);
  U.byId('scnBack').click(); await sleep(20); U.byId('navCompare').click(); await sleep(20); const html=U.D.body.innerHTML; const ctx=/snap[xyz]/.test(html); const inj=['snapx','snapy','snapz'].filter(i=>U.D.getElementById(i)); const sn=U.J('CUR.scenarios[0].adoption.snapshot');
  U.close(); return (inj.length===0&&sameDeep(sn,rec.scenarios[0].adoption.snapshot)&&!ctx&&NET_CALLS.length===0)||{inj,ctx}; });
const bkWith=async(edit)=>{ const pre=await pgx(SNP,SNAP_PRE+'var g=G();'+edit+'R.id="t13-bk-a";var raw=JSON.parse(JSON.stringify(R));raw.scenarios[0].adoption.snapshot=g;return raw;'); return pre; };
const backupOf=async(recs)=>{ const P=await openPage(newIdb()); const t=await P.E('makeBackup('+JSON.stringify(recs)+'.map(function(r){return JSON.parse(JSON.stringify(r));}))'); return {P,t}; };
await ta('T13 backup import: a backup whose record holds a crafted snapshot (markup in a factor number) is refused whole, even with a valid hash and count; nothing is stored, the message names the record and the reason, and no good record beside it is imported',async()=>{
  const bad=await bkWith('g.factors.baseline[0].n="<img src=x onerror=alert(1)>";'); const good=await pgx(SNP,SNAP_PRE+'R.id="t13-bk-good";return JSON.parse(JSON.stringify(R));');
  const P=await openPage(newIdb()); P.E('window.__CONFIRM=true'); const tx=await P.E('makeBackup('+JSON.stringify([good,bad])+')'); const o=JSON.parse(tx); const before=await ncount(P);
  const r=await P.E('importBackupText('+JSON.stringify(tx)+')'); const after=await ncount(P);
  const msg=String(r.refused||''); P.close();
  return (typeof r.refused==='string'&&/The backup was not imported: the frozen snapshot in record 2 /.test(msg)&&/was refused: /.test(msg)&&!/<img/.test(msg)&&before===0&&after===0&&o.records.length===2&&NET_CALLS.length===0)||{r,before,after}; });
await ta('T13 backup import: an unknown answer in the snapshot refuses the backup the same way, and a backup whose snapshots are all genuine imports',async()=>{
  const bad=await bkWith('g.evaluation.items["3"].answer="maybe";'); const good=await pgx(SNP,SNAP_PRE+'R.id="t13-bk-good2";return JSON.parse(JSON.stringify(R));');
  const P=await openPage(newIdb()); P.E('window.__CONFIRM=true'); const tb=await P.E('makeBackup('+JSON.stringify([bad])+')'); const rb=await P.E('importBackupText('+JSON.stringify(tb)+')'); const nb=await ncount(P);
  const tg=await P.E('makeBackup('+JSON.stringify([good])+')'); const rg=await P.E('importBackupText('+JSON.stringify(tg)+')'); await sleep(20); const ng=await ncount(P); P.close();
  return (typeof rb.refused==='string'&&/frozen snapshot in record 1/.test(rb.refused)&&nb===0&&!rg.refused&&ng===1)||{rb,nb,rg,ng}; });

/* N-6: a snapshot prepared for another form edition is noted on the next baseline. */
await ta('T13 N-6 next baseline: a snapshot of another form edition gives a note and a "Form edition differs" audit entry naming both editions; the same edition gives neither',async()=>{
  const r=await a10(RICH_MUT,'ADOPT();var same=nextBaselineRecord(R,S.id);S.adoption.snapshot.edition="SF 328 (Rev. 5/2025)";var diff=nextBaselineRecord(R,S.id);'
    +'return {sameOk:same.ok,sameNote:same.note,sameAudit:same.record.audit.map(function(x){return x.action;}),diffOk:diff.ok,diffNote:diff.note,diffAudit:diff.record.audit.map(function(x){return x.action;}),diffDetail:(diff.record.audit.find(function(x){return x.action==="Form edition differs";})||{}).detail,ed:FORM_EDITION};');
  return (r.sameOk&&r.sameNote===''&&!r.sameAudit.includes('Form edition differs')&&r.diffOk&&/Rev\. 5\/2025/.test(r.diffNote)&&r.diffNote.includes(r.ed)&&/check each area against the current form edition/.test(r.diffNote)&&r.diffAudit.includes('Form edition differs')&&r.diffDetail===r.diffNote)||r; });


await ta('T13 the factor table is escaped by itself, not only through snapshot normalization: a factor whose number, reference, text, status and detail are markup (as if a crafted snapshot had slipped past the schema) renders as text with no injected element',async()=>{
  const r=await pgx(SNP,'var X="\\"><img id=hx src=x><b id=hb>x</b>";var f={n:X,ref:X,text:X,status:X,detail:X};var box=document.createElement("div");box.innerHTML=factorsHtml({factors:{baseline:[f],scenario:[f]}},"hz");document.body.appendChild(box);'
    +'var out={img:!!box.querySelector("img"),b:!!box.querySelector("b#hb"),byId:!!document.getElementById("hx"),attr:box.querySelector("tr[data-factor]")&&box.querySelector("tr[data-factor]").getAttribute("data-factor")===X,text:box.textContent.indexOf(X)>=0,rows:box.querySelectorAll("tr[data-factor]").length};document.body.removeChild(box);return out;');
  return (!r.img&&!r.b&&!r.byId&&r.attr&&r.text&&r.rows===1)||r; });

/* N-2: reviewed warnings are shown as reviewed on the baseline evaluation view. */
await ta('N-2 the baseline evaluation view lists a reviewed warning under "reviewed warning(s)" with its note, and not among the open findings; an unreviewed warning stays open',async()=>{
  const rec=await pgx(SNP,'var R=normalizeRecord({id:"n2-rec",entity:{legalName:"N2 Fictional Co"}});var ok=reviewWarning(R,"ENT-03|","A fictional review note");return {ok:ok,R:R};');
  if(!rec.ok) return 'reviewWarning refused'; const U=await openScnPage(newIdb(),rec.R); U.byId('step-eval').click(); await waitFor(()=>U.D.getElementById('evalTable'),'the evaluation');
  const rv=U.D.getElementById('evalReviewed'); const inRv=rv?[...rv.querySelectorAll('.find')].map(e=>e.dataset.rule):[]; const open=[...U.D.querySelectorAll('#evalView .find')].filter(e=>!rv||!rv.contains(e)).map(e=>e.dataset.rule);
  const txt=rv?rv.textContent:''; U.close();
  return (inRv.includes('ENT-03')&&!open.includes('ENT-03')&&/Reviewed: A fictional review note/.test(txt)&&/1 reviewed warning/.test(txt)&&open.includes('KMP-01'))||{inRv,open,txt}; });
await ta('N-2 with no reviewed warning the view has no reviewed block',async()=>{ const rec=await pgx(SNP,'return normalizeRecord({id:"n2-none",entity:{legalName:"N2 Fictional Co"}});'); const U=await openScnPage(newIdb(),rec); U.byId('step-eval').click(); await waitFor(()=>U.D.getElementById('evalTable'),'the evaluation'); const r=!U.D.getElementById('evalReviewed'); U.close(); return r||'a reviewed block is shown'; });
/* baselineAsOf and the substance check: a change of the baseline date withdraws the confirmation (the check is read against the baseline). */
await ta('baselineAsOf through a real event: editing the baseline date marks a confirmed substance check stale and blocks adoption as incomplete, the check no longer counts as current',async()=>{
  const rec=await a10(null,'NO();R.id="asof-stale";R.baseline.asOf="2026-01-15";confirmSubstanceCheck(R,S.id);return R;');
  const U=await openScnPage(newIdb(),rec); const before=U.J('(function(){var c=substanceCheck(CUR,CUR.scenarios[0]);return {complete:c.complete,stale:c.stale,codes:c.adoptionReasons.map(function(x){return x.code;})};})()');
  U.typeIn('baselineAsOf','2026-01-20'); const after=U.J('(function(){var c=substanceCheck(CUR,CUR.scenarios[0]);return {complete:c.complete,codes:c.adoptionReasons.map(function(x){return x.code;}),stale:c.stale};})()');
  U.close(); return (before.complete===true&&!before.codes.includes('incomplete')&&after.complete===false&&after.codes.includes('incomplete')&&after.stale===true&&before.stale===false)||{before,after}; });

/* ═══════════════ Re-check batch 3 (2026-12-13): OD-16, OD-17, OD-18, R-2 to R-6, R-9, R-10, T15 ═══════════════
   Everything below reads DESIGN.md section 14 (T3 to T15) and docs/reviews/BUILD_REVIEW_2026-12-13_RECHECK.md. The cases that were already
   in the suite and changed on purpose are marked "CHANGED ON PURPOSE" where they stand. */
const a10a=a10;
const U_TXT=(reason)=>'The frozen snapshot of this adoption cannot be read by this release: '+reason+'.';
const mixCase=v=>v.split('').map((ch,i)=>i%2?ch.toLowerCase():ch.toUpperCase()).join('');

/* ─────────── T5 / T4. R-2: a placeholder country reads exactly as a blank (DESIGN.md 2.4, 3.2) ─────────── */
H('T5. Re-check R-2: a placeholder country or citizenship reads exactly as a blank');
const PH_BASE=['Unknown','TBD','n/a','NA','N/A','None','Various','Multiple','Other','Foreign','?','-'];
const PH_ALL=[...new Set(PH_BASE.flatMap(v=>[v,v.toUpperCase(),v.toLowerCase(),mixCase(v),' '+v+' ','\t'+v.toUpperCase()+'  ']))];
const q1sig=e=>JSON.stringify([e.answer,e.causes.map(x=>x.kind).sort(),e.reasons.map(x=>x.rule).sort()]);
t('T5 R-2: every placeholder of 2.4, in upper, lower and mixed case and with spaces around it, gives the same Q1 result as a blank country (Undetermined, with a cause) beside a Ruritania owner at 3% (the P13 fixture)',()=>{
  const f=v=>q1e(c=>{ addO(c,{country:v,pctEquity:'3'}); addO(c,{country:'Ruritania',pctEquity:'3'}); }); const blank=f(''); const bad=PH_ALL.filter(v=>q1sig(f(v))!==q1sig(blank));
  return (blank.answer==='undetermined'&&blank.causes.length>0&&!bad.length&&PH_ALL.length>=50)||{bad:bad.slice(0,6),blank:q1sig(blank),n:PH_ALL.length}; });
t('T5 R-2: the same placeholders as an owner\'s controller country (a foreign-controlled owner with no usable controller country) give the same Q1 result as a blank controller country',()=>{
  const f=v=>q1e(c=>{ addO(c,{country:'United States',foreignControlled:true,controllerCountry:v,pctEquity:'4'}); addO(c,{country:'Ruritania',pctEquity:'1'}); }); const blank=f('');
  const bad=PH_ALL.filter(v=>q1sig(f(v))!==q1sig(blank)); return (blank.answer==='undetermined'&&!bad.length)||{bad:bad.slice(0,6),blank:q1sig(blank)}; });
t('T5 R-2: the P13 fixture with "Unknown" in place of the blank gives Q1 Undetermined (with a cause) and the findings Q1-05 and DATA-07 (and no Q1 No)',()=>{
  const mut=bm(c=>{ addO(c,{country:'Unknown',pctEquity:'3'}); addO(c,{country:'Ruritania',pctEquity:'3'}); }); const e=q1e(c=>{ addO(c,{country:'Unknown',pctEquity:'3'}); addO(c,{country:'Ruritania',pctEquity:'3'}); }); const f=fired(fx(mut));
  return (e.answer==='undetermined'&&e.causes.length>0&&f.includes('Q1-05')&&f.includes('DATA-07'))||{a:e.answer,f}; });
t('T5 R-2: two owners with "Unknown" at 3% each form no same-country group: Q1-D2 does not fire and Q1 is Undetermined (the control: two Ruritania owners at 3% each give Yes through Q1-D2)',()=>{
  const e=q1e(c=>{ addO(c,{country:'Unknown',pctEquity:'3'}); addO(c,{country:'unknown',pctEquity:'3'}); }); const ctl=q1e(c=>{ addO(c,{country:'Ruritania',pctEquity:'3'}); addO(c,{country:'Ruritania',pctEquity:'3'}); });
  const f=findings(fx(bm(c=>{ addO(c,{country:'Unknown',pctEquity:'3'}); addO(c,{country:'unknown',pctEquity:'3'}); }))).map(x=>x.rule);
  return (e.answer==='undetermined'&&!f.includes('Q1-D2')&&ctl.answer==='yes'&&rulesOf(ctl).includes('Q1-D2'))||{a:e.answer,f,ctl:ctl.answer}; });
t('T5 R-2: a director with citizenship "Foreign" gives Q3 Undetermined (never Yes) and DATA-05, as a blank citizenship does; "Ruritania" gives Yes (the control)',()=>{
  const g=v=>ev4(c=>{ addPer(c,{citizenship:v,roles:R('director')}); }); const a=g('Foreign'), b=g(''), ctl=g('Ruritania'); const f=fired(fx(bmp(c=>{ addPer(c,{roles:R('smo')}); addPer(c,{citizenship:'Foreign',roles:R('director')}); })));
  return (a.a['3']==='undetermined'&&b.a['3']==='undetermined'&&ctl.a['3']==='yes'&&f.includes('DATA-05')&&f.includes('DATA-07'))||{a:a.a['3'],b:b.a['3'],ctl:ctl.a['3'],f}; });
t('T5 R-2: a parent with country "TBD" gives Q1 and Q4 Undetermined, not Yes (the control: a Ruritania parent gives Yes for both)',()=>{
  const g=v=>ev4(c=>{ addP(c,{country:v,pctOfEntity:'60'}); }); const a=g('TBD'), b=g('Ruritania'); return (a.a['1']==='undetermined'&&a.a['4']==='undetermined'&&b.a['1']==='yes'&&b.a['4']==='yes')||{a:[a.a['1'],a.a['4']],b:[b.a['1'],b.a['4']]}; });
t('T5 R-2: "Ruritania" and "Ruritania (TBD)" are not placeholders (a value is matched whole), nor are real names that begin with a placeholder word; placeholders normalize to an empty country',()=>{
  const real=['Ruritania','Ruritania (TBD)','Freedonia','Namibia','Unknownia','Otherland','Nonexistent Republic','United States of Various'], isP=v=>PR.E('isPlaceholder('+JSON.stringify(v)+')'), nc=v=>PR.E('normCountry('+JSON.stringify(v)+')');
  const a=g=>ev4(c=>{ addP(c,{country:g,pctOfEntity:'60'}); }).a['1'];
  return (real.every(v=>isP(v)===false&&nc(v)!=='')&&PH_ALL.every(v=>isP(v)===true&&nc(v)==='')&&PR.E('isPlaceholder("")')===false&&a('Ruritania (TBD)')==='yes')||{real:real.filter(v=>isP(v)),ph:PH_ALL.filter(v=>!isP(v)).slice(0,5)}; });
t('T5 R-2: a placeholder is never U.S.: a foreign-only row with "Unknown" is still a foreign row (it is blank, not U.S.), so DATA-04 (a U.S. country in a foreign-only table) does not fire on it',()=>{
  const f=fired(fx(c=>{ c.baseline.rights[0].country='Unknown'; c.baseline.debts[0].country='N/A'; })); return !f.includes('DATA-04')||f; });
t('T5 R-2: the stored text is never rewritten: after a record is normalized and validated, the placeholder is still the text that was entered',()=>PR.E('(function(){var r=normalizeRecord({baseline:{owners:[{id:"x",country:" Unknown "}]}});validate(r);return r.baseline.owners[0].country;})()')===' Unknown '||'rewritten');
t('T4 R-2: no placeholder lets Negated through: an owner at 3% with "Unknown" that the scenario leaves beside a 10% fund the scenario cuts to 3% is not Q1 No (Undetermined), so the outcome cannot be Negated on it',()=>{
  const e=q1e(c=>{ addO(c,{country:'Unknown',pctEquity:'3'}); addO(c,{country:'Ruritania',pctEquity:'3'}); }); return e.answer!=='no'||e.answer; });

/* ─────────── T5 engine and T7 tier for OD-16 (each position through the evaluation) ─────────── */
H('T5. Re-check OD-16: a foreign person who can appoint or remove a management position makes Q4 Yes, each position alone');
const OD16_ROLES=[['director','a director'],['committee','a committee member'],['officer','an officer'],['manager','a manager'],['smo','an SMO'],['fso','an FSO'],['itpso','an ITPSO'],['otherKmp','other key management personnel']];
OD16_ROLES.forEach(([k,lab])=>{
  t('T5 OD-16: '+lab+' appointed by a foreign person, alone (every area confirmed), gives Q4 Yes through Q4-D7 and no other Q4 reason; the same person not appointed gives Q4 No',()=>{
    const y=ev4(c=>{ addPer(c,{roles:R(k),appointedByForeign:true}); }), n=ev4(c=>{ addPer(c,{roles:R(k),appointedByForeign:false}); }); return (y.a['4']==='yes'&&JSON.stringify(rulesOf(y.items['4']))==='["Q4-D7"]'&&n.a['4']==='no')||{y:y.a['4'],r:rulesOf(y.items['4']),n:n.a['4']}; });
  t('T7 OD-16: '+lab+' appointed by a foreign person, with nothing else foreign, gives the tier '+(k==='director'?'REP (step 3)':'CTRL (step 5, T1 to T4)')+' and never T0',()=>{
    const x=tv(BARE(c=>{ c.baseline.board={votingSeats:'7'}; addPer(c,{citizenship:'US',residesUS:'Yes',roles:{[k]:true},appointedByForeign:true}); }));
    return (k==='director'?(x.tier.step===3&&x.facts.rep===true):(x.tier.step===5&&x.tier.lowN===1&&x.tier.highN===4&&x.facts.ctrl===true&&x.facts.rep===false))&&x.a['4']==='yes'||x; }); });
t('T5 OD-16: an observer only, appointed by a foreign person, leaves Q4 No and the tier step 1 (T0); the reason for the difference is that an observer is not a management position (OD-4)',()=>{ const e=ev4(c=>{ addPer(c,{roles:R('observer'),appointedByForeign:true}); }); const x=tv(BARE(c=>{ addPer(c,{citizenship:'US',residesUS:'Yes',roles:{observer:true},appointedByForeign:true}); })); return (e.a['4']==='no'&&x.tier.step===1)||{a:e.a['4'],s:x.tier.step}; });
await ta('T5 OD-16: the outcome cannot be Negated while the appointment is recorded: an officer appointed by a foreign person keeps Q4 Yes in the scenario state, so the item set is not all No (the M-2 residual P4b)',async()=>{
  const r=await a10a(c=>{ NEG_MUT(c); addPer(c,{id:'pof',name:'Oli Officer',citizenship:'US',residesUS:'Yes',roles:R('officer'),appointedByForeign:true,appointedBy:'Alpine Fictional Holdings',appointedByCountry:'Ruritania'}); },NEG_PRE+'NO();var res=scenarioResult(R,S);return {cls:res.outcome.cls,a4:res.evaluation.evaluation.items["4"].answer};');
  return (r.cls!=='negated'&&r.a4==='yes')||r; });

/* ─────────── T6. OD-17 (R-8): an observer's tie to a foreign person contradicts an SC-3 No, through the outcome and adoption ─────────── */
H('T6. Re-check OD-17: the SC-3 record test blocks Negated and adoption (each of the four ties; R-8 probe)');
const NEG_OBS=(o)=>c=>{ NEG_MUT(c); addPer(c,Object.assign({id:'pobs9',name:'Obie Observer',citizenship:'US',residesUS:'Yes',roles:R('observer')},o||{})); };
const NEG_OUT='NO();var res=scenarioResult(R,S);var rf=adoptionRefusals(R,S.id,IN);var sc=substanceCheck(R,S);var ad=adoptScenario(R,S.id,IN);return {cls:res.outcome.cls,rf:rf.map(function(x){return x.rule+"|"+x.code+"|"+x.group;}),bn:sc.blocksNegated,contra:sc.contradicted,adopted:ad.ok,status:S.status};';
await ta('T6 OD-17 control: with no observer (and with an observer who has none of the four ties) and every SC answered No, the scenario that removes the foreign owner is Negated, nothing is contradicted, and it adopts',async()=>{
  const a=await a10a(NEG_MUT,NEG_PRE+NEG_OUT), b=await a10a(NEG_OBS(),NEG_PRE+NEG_OUT), c=await a10a(NEG_OBS({citizenship:'Ruritania'}),NEG_PRE+NEG_OUT);
  return [a,b,c].every(r=>r.cls==='negated'&&r.bn===false&&!r.contra.length&&!r.rf.length&&r.adopted===true&&r.status==='adopted')||{a,b,c}; });
const OD17_TIES=[['foreignRole','a position with a foreign person',{foreignRole:'Adviser to a foreign fund'}],['foreignRoleParty','a named foreign person it represents',{foreignRoleParty:'Gamma Fund'}],['appointedByForeign','a foreign person who can appoint or remove the observer',{appointedByForeign:true}],['reportsToForeign','a reporting line to a foreign person',{reportsToForeign:true,reportsToParty:'Gamma Fund',reportsToCountry:'Ruritania'}]];
for(const [k,lab,o] of OD17_TIES){
  await ta('T6 OD-17: an observer with '+lab+' ('+k+') and SC-3 answered No is not Negated, SC-3 is contradicted and blocks Negated, SC-10 raises an Error and adoption is refused and does not happen',async()=>{
    const r=await a10a(NEG_OBS(o),NEG_PRE+NEG_OUT);
    return (r.cls!=='negated'&&r.bn===true&&r.contra.includes('SC-3')&&r.rf.includes('SC-10|error|state')&&r.rf.some(x=>/^[^|]*\|substance-check\|state$/.test(x))&&r.adopted===false&&r.status==='draft')||r; });
  await ta('T6 OD-17: the same observer ('+k+') with SC-3 answered Yes is not contradicted (the Yes stands) and still blocks Negated: SC-3 is not in the contradicted list, SC-10 does not fire for SC-3, and the class is not Negated',async()=>{
    const r=await a10a(Object.assign(NEG_OBS(o),{scYes:['SC-3']}),NEG_PRE+NEG_OUT);
    return (r.cls!=='negated'&&r.bn===true&&!r.contra.includes('SC-3')&&!r.contra.includes('SC-3'))||r; }); }
await ta('T6 OD-17 (R-8 probe): a Ruritanian observer for a fund (foreignRole "Observer for the Ruritania fund") whose holding the scenario removes, with every other SC No, is not Negated, raises SC-10 and refuses adoption',async()=>{
  const r=await a10a(NEG_OBS({citizenship:'Ruritania',foreignRole:'Observer for the Ruritania fund',foreignRoleParty:'Ruritania Fund'}),NEG_PRE+NEG_OUT); return (r.cls!=='negated'&&r.contra.length===1&&r.contra[0]==='SC-3'&&r.rf.includes('SC-10|error|state')&&r.adopted===false)||r; });
await ta('T6 OD-17: a scenario that removes the tied observer, and a record with none of the four ties, let the SC-3 No stand (Negated, adoptable); so does a non-U.S. citizen observer with no tie, and an L2 observer right alone (DQ-9)',async()=>{
  const rem=await a10a(NEG_OBS({foreignRole:'Adviser to a foreign fund'}),NEG_PRE+'scenarioAddOp(R,S.id,{op:"remove",list:"people",rowId:"pobs9",note:"A fictional observer stepped down"});'+NEG_OUT);
  const cit=await a10a(NEG_OBS({citizenship:'Ruritania'}),NEG_PRE+NEG_OUT);
  const rt=await a10a(c=>{ NEG_OBS()(c); addR(c,OBS); },NEG_PRE+NEG_OUT);
  return ([rem,cit].every(r=>r.cls==='negated'&&r.contra.length===0&&r.adopted===true)&&rt.contra.length===0&&rt.rf.every(x=>!/^SC-10\|/.test(x)))||{rem,cit,rt}; });
await ta('T6 OD-17: with SC-3 answered Yes, SC-03 still needs an L2 observer right and Q4 or Q9 Yes (6.1): a tied observer and no observer right leaves the Yes unreflected and blocks adoption',async()=>{
  const r=await a10a(Object.assign(NEG_OBS({foreignRoleParty:'Gamma Fund'}),{scYes:['SC-3']}),NEG_PRE+NEG_OUT); return (r.adopted===false&&r.rf.some(x=>/^SC-03\|error/.test(x)))||r; });

/* ─────────── T4 / T5. R-6 and R-10: the labels and hints, as in 2.3 ─────────── */
H('T4. Re-check R-6 and R-10: the field labels and hints read as in DESIGN.md 2.3');
const F23={
  pctOnExercise:{list:'owners',l:'% held in total after exercise',h:'The total percentage this holder would hold once the right is exercised, counting what it holds now. Not the increase: a holder at 3% with a right to 3% more enters 6.'},
  appointedByForeign:{list:'people',l:'A foreign person can appoint or remove this person now',h:'Tick when a foreign person, or an entity a foreign person controls, holds the power to appoint or remove this person today, whether or not it has used that power. Leave it clear when the person was appointed by a foreign person that no longer holds that power.'},
  appointedBy:{list:'people',l:'Name of the person who holds the power to appoint or remove this person'},
  appointedByCountry:{list:'people',l:'Country of that person (for an entity controlled by a foreign person, the controller\'s country)'}};
Object.keys(F23).forEach(k=>{ const w=F23[k];
  t('T4 R-6 / R-10: the "'+k+'" field has the label'+(w.h?' and the hint':'')+' of DESIGN.md 2.3, in the build and in the design text',()=>{
    const f=PR.J('listSpec('+JSON.stringify(w.list)+').fields.find(function(x){return x.k==='+JSON.stringify(k)+';})'); const md=DESIGN_MD.replace(/\r/g,'');
    return (f&&f.l===w.l&&(!w.h||f.h===w.h)&&md.includes(w.l.replace(/\\'/g,"'"))&&(!w.h||md.includes(w.h)))||{f,l:w.l}; }); });
await ta('T4 R-6 / R-10: the hint is on the screen with the field (the owner and person tables show it), and the old wording "% if the right is exercised" is gone',async()=>{
  const rec=F5(c=>{ c.baseline.owners[0].contingent='Option'; addPer(c,{id:'ppx',name:'Hint Person',roles:R('officer')}); }); const U=await openScnPage(newIdb(),Object.assign(rec,{id:'r6-hints'}));
  U.byId('step-L1').click(); const t1=U.D.querySelector('#leverL1').textContent; U.byId('step-L3').click(); const t3=U.D.querySelector('#leverL3').textContent; U.close();
  return (t1.includes(F23.pctOnExercise.l)&&t1.includes(F23.pctOnExercise.h)&&!/% if the right is exercised/.test(t1)&&t3.includes(F23.appointedByForeign.l)&&t3.includes(F23.appointedByForeign.h))||{l1:t1.includes(F23.pctOnExercise.l),h1:t1.includes(F23.pctOnExercise.h),l3:t3.includes(F23.appointedByForeign.l),h3:t3.includes(F23.appointedByForeign.h)}; });
t('T5 R-10: the Q4-D7 message states present power ("can appoint or remove ... now") and the DATA-07 and ADP-06 rule texts match docs/design/rules.md verbatim with the amended DATA-02, Q4-D7, Q4-01, Q4-03 and SC-10',()=>{
  const ids=['DATA-02','DATA-07','ADP-06','Q4-D7','Q4-01','Q4-03','SC-10']; const bad=ids.map(id=>{ const b=RT.find(r=>r.id===id), m=MD_FULL[id]; return (b&&m&&b.title===m.title&&b.why===m.why&&b.ref===m.ref&&b.sev===({Error:'error',Warning:'warn',Note:'info'})[m.sev])?null:{id,b:b&&[b.title,b.why,b.ref],m:m&&[m.title,m.why,m.ref]}; }).filter(Boolean); return !bad.length||bad; });

/* ─────────── T11. R-3, R-5 and the baseline date ─────────── */
H('T11. Re-check R-3 (canonical baseline hash), R-5 (contradicted in the export) and R-9 (baseline date) through adoption and export');
await ta('T11 R-3: the baseline hash ignores blank members: the same record written without the fields that have a blank default (an earlier release) has the same hash; filling any value, clearing a filled one, or ticking a box changes it',async()=>{
  const r=await a10a(null,'var h0=baselineHashOf(R);var old=JSON.parse(JSON.stringify(R));old.baseline.people.forEach(function(p){delete p.reportsToCountry;delete p.appointedByCountry;});old.baseline.owners.forEach(function(o){delete o.pctOnExercise;delete o.contingent;delete o.beneficialOwner;});var hOld=baselineHashOf(old);'
    +'var withEmpty=JSON.parse(JSON.stringify(R));withEmpty.baseline.people.forEach(function(p){p.extraBlank="";p.extraFalse=false;p.extraList=[];p.extraObj={};});var hEmpty=baselineHashOf(withEmpty);'
    +'var f1=JSON.parse(JSON.stringify(old));f1.baseline.people[0].reportsToCountry="Ruritania";var f2=JSON.parse(JSON.stringify(R));f2.baseline.owners[0].name="";var f3=JSON.parse(JSON.stringify(R));f3.baseline.people[0].reportsToForeign=true;var f4=JSON.parse(JSON.stringify(R));f4.entity.address="1 Example Way";'
    +'return {same:h0===hOld,sameEmpty:h0===hEmpty,fill:baselineHashOf(f1)!==h0,clear:baselineHashOf(f2)!==h0,tick:baselineHashOf(f3)!==h0,prof:baselineHashOf(f4)!==h0,hex:/^[0-9a-f]{64}$/.test(h0)};');
  return (r.same&&r.sameEmpty&&r.fill&&r.clear&&r.tick&&r.prof&&r.hex)||r; });
await ta('T11 R-3 cross-version: a backup whose people rows lack reportsToCountry and appointedByCountry, adopted under the canonical hash, imports and shows no ADP-04; the same file with a real edit to the baseline shows ADP-04 (the check can fail)',async()=>{
  const o=await a10a(null,'ADOPT();var raw=JSON.parse(JSON.stringify(R));raw.id="r3-old";raw.baseline.people.forEach(function(p){delete p.reportsToCountry;delete p.appointedByCountry;});raw.scenarios[0].adoption.baselineHash=baselineHashOf(raw);'
    +'var edited=JSON.parse(JSON.stringify(raw));edited.id="r3-edited";edited.baseline.owners[0].pctVoting="19";return {raw:raw,edited:edited,same:raw.scenarios[0].adoption.baselineHash===S.adoption.baselineHash};');
  const P=await openPage(newIdb()); const text=await P.E('makeBackup('+JSON.stringify([o.raw,o.edited])+'.map(function(r){return JSON.parse(JSON.stringify(r));}))'); const n=await P.E('importBackupText('+JSON.stringify(text)+')');
  const adp=async id=>pgx(P,'var r=await storeGet('+JSON.stringify(id)+');var ev=validate(r);return {has:!!r,n:ev.filter(function(f){return f.rule==="ADP-04";}).length,sc:r.scenarios.map(function(s){return s.status;})};');
  const a=await adp('r3-old'), b=await adp('r3-edited'); P.close();
  return (o.same&&n.add===2&&a.has&&a.n===0&&a.sc[0]==='adopted'&&b.n===1)||{same:o.same,n,a,b}; });
await ta('T11 R-5: the export\'s substance check carries "contradicted" on every question: false or null in a genuine export (null for SC-5 and SC-7, which have no record test), never true',async()=>{
  const bad=[]; Object.keys(PX).forEach(k=>{ const qs=PX[k].payload.evaluation.substanceCheck.questions; if(qs.length!==8) bad.push([k,'count']); qs.forEach(q=>{ if(!('contradicted' in q)||!(q.contradicted===false||q.contradicted===null)||((q.id==='SC-5'||q.id==='SC-7')!==(q.contradicted===null))) bad.push([k,q.id,q.contradicted]); }); });
  return (Object.keys(PX).length>=4&&!bad.length)||bad; });
await ta('T11 R-5: the export refuses a snapshot whose frozen check holds a contradicted No (the answer and the record disagree), so a true "contradicted" never reaches a file',async()=>{
  const r=await a10a(null,'ADOPT();var q=S.adoption.snapshot.check.questions.find(function(x){return x.id==="SC-1";});q.contradicted=true;S.adoption.snapshot.check.blocksAdoption=true;S.adoption.snapshot.check.contradicted=["SC-1"];var rr=exportRefusals(R,S.id);return EXP().then(function(x){return {rr:rr.map(function(y){return y.code;}),ok:x.ok};});');
  return (r.ok===false&&r.rr.includes('substance-check'))||r; });
await ta('T11 R-9 (a, b) at export: a snapshot with a blank baseline date is refused with ADP-06; one with a baseline date after today is refused with DATA-02 on the baseline date and no second message about the adoption date',async()=>{
  const a=await a10a(null,'ADOPT();S.adoption.snapshot.state.asOf="";return {rr:exportRefusals(R,S.id).map(function(x){return x.code+"|"+x.msg;})};');
  const b=await a10a(null,'ADOPT();S.adoption.snapshot.state.asOf="2999-01-01";return {rr:exportRefusals(R,S.id).map(function(x){return x.code+"|"+x.msg;})};');
  return (a.rr.some(x=>/^date\|ADP-06: the baseline "as of" date is not entered in the snapshot/.test(x))&&b.rr.length>=1&&/^date\|DATA-02: the baseline "as of" date 2999-01-01 in the snapshot is after today/.test(b.rr[0]))||{a,b}; });
await ta('T11 R-9 (b): with a baseline "as of" date after today, exportRefusals, adoptionRefusals and the validation findings each name only the baseline date, never the adoption-date comparison; with a real earlier-than case the comparison is still reported (the check can fail)',async()=>{
  const r=await a10a(null,'ADOPT();var ex0=exportRefusals(R,S.id).filter(function(x){return x.code==="date";}).map(function(x){return x.msg;});'
    +'S.adoption.snapshot.state.asOf="2999-01-01";var ex=exportRefusals(R,S.id).filter(function(x){return x.code==="date";}).map(function(x){return x.msg;});'
    +'R.baseline.asOf="2999-01-01";var vf=validate(R).filter(function(f){return f.rule==="DATA-02";}).map(function(f){return f.msg;});'
    +'S.adoption.snapshot.state.asOf="2026-12-13";S.adoption.date="2026-12-01";var ex2=exportRefusals(R,S.id).filter(function(x){return x.code==="date";}).map(function(x){return x.msg;});'
    +'var R2=normalizeRecord(JSON.parse(REC));var S2=createScenario(R2,"Draft adoption test");R2.baseline.asOf="2999-01-01";var ar=adoptionRefusals(R2,S2.id,IN).map(function(x){return x.msg;});return {ex0:ex0,ex:ex,vf:vf,ex2:ex2,ar:ar};');
  const cmp=/earlier than the baseline date/;
  return (r.ex0.length===0&&r.ex.length===1&&/baseline "as of" date 2999-01-01/.test(r.ex[0])&&!r.ex.some(m=>cmp.test(m))
    &&r.vf.length>=1&&r.vf.some(m=>/baseline "as of" date 2999-01-01/.test(m))&&!r.vf.some(m=>cmp.test(m))
    &&r.ar.some(m=>/2999-01-01/.test(m))&&!r.ar.some(m=>cmp.test(m))
    &&r.ex2.some(m=>cmp.test(m)))||r; });

/* ─────────── T12 / T13. OD-18 (R-1): the stored snapshot is never rewritten or erased; an unreadable one is shown with its reason on every view, refused for export and next baseline, and removed only by Reopen ─────────── */
H('T12. Re-check OD-18: an unreadable stored snapshot survives an unrelated edit and a save, byte for byte');
const od18=async(edit,id)=>pgx(SNP,SNAP_PRE+'var g=G();'+edit+'R.id='+JSON.stringify(id||'od18-rec')+';var raw=JSON.parse(JSON.stringify(R));raw.scenarios[0].adoption.snapshot=g;return {raw:raw,orig:JSON.parse(JSON.stringify(g)),sid:S.id,name:R.entity.legalName};');
const OD18_CASES=[['an outcome class from a later release (outside the schema)','g.outcome.cls="adds-from-a-later-release";',/snapshot\.outcome/],['snapshot.version 2, made by a later release','g.version=2;g.release="9.9.9";',/made by a later release \(9\.9\.9\)/]];
const CH_STUB="window.__CHOICE='full';window.__CHOOSE_LOG=[];window.uiChoose=async function(m,c){window.__CHOOSE_LOG.push({m:String(m),c:c.map(function(x){return x.id+'|'+x.label;})});return window.__CHOICE;};";
for(const [label,edit,re] of OD18_CASES){
  await ta('T12 OD-18 (R-1): '+label+': the scenario is opened, an unrelated field is edited and saved, and the stored snapshot still deep-equals the original; the scenario stays adopted and no reason is stored',async()=>{
    const {raw,orig}=await od18(edit); const U=await openScnPage(newIdb(),raw);
    const st0=await pgx(U,'return (await storeGet("od18-rec")).scenarios[0].adoption.snapshot;');
    U.typeIn('f-entity-operatingName','Renamed Fictional Co'); await U.E('flushSave()'); U.typeIn('f-entity-address','2 Changed Road'); await U.E('flushSave()');
    const rec1=await pgx(U,'return await storeGet("od18-rec");'); const ck=U.J('(function(){var c=snapshotCheck(CUR.scenarios[0]);return {ok:c.ok,reason:c.reason||null};})()'); const mem=U.J('CUR.scenarios[0].adoption.snapshot'); U.close();
    const sc=rec1.scenarios[0], ad=sc.adoption;
    return (sameDeep(st0,orig)&&sameDeep(ad.snapshot,orig)&&JSON.stringify(ad.snapshot)===JSON.stringify(orig)&&sameDeep(mem,orig)&&rec1.entity.operatingName==='Renamed Fictional Co'&&rec1.entity.address==='2 Changed Road'&&sc.status==='adopted'&&!('snapshotRefused' in ad)&&ad.date===raw.scenarios[0].adoption.date&&ck.ok===false&&re.test(ck.reason))||{same0:sameDeep(st0,orig),same1:sameDeep(ad.snapshot,orig),snapNull:ad.snapshot===null,ck,status:sc.status,keys:Object.keys(ad)}; }); }
await ta('T12 OD-18 (R-1): a readable snapshot that carries a key this release does not know keeps that key in storage after an edit and a save; the checked copy (in memory) drops it, and the scenario still exports',async()=>{
  const {raw,orig}=await od18('g.futureKey={a:[1,2],b:"kept"};g.evaluation.futureNote="kept too";','od18-known'); const U=await openScnPage(newIdb(),raw);
  U.typeIn('f-entity-operatingName','Renamed Fictional Co'); await U.E('flushSave()'); const rec=await pgx(U,'return await storeGet("od18-known");');
  const ck=U.J('(function(){var s=CUR.scenarios[0];var c=snapshotCheck(s);return {ok:c.ok,hasKey:c.ok&&("futureKey" in c.snapshot),rr:exportRefusals(CUR,s.id).map(function(x){return x.code;})};})()'); U.close();
  return (sameDeep(rec.scenarios[0].adoption.snapshot,orig)&&rec.scenarios[0].adoption.snapshot.futureKey.b==='kept'&&ck.ok===true&&ck.hasKey===false&&ck.rr.length===0)||{ck,kept:rec.scenarios[0].adoption.snapshot.futureKey}; });
await ta('T12 OD-18 (R-1): no write path rewrites an unreadable snapshot: the normalizing read (normalizeRecord), a second read of the result, and putting and getting it back all leave it deep-equal; only a snapshot already null stays null',async()=>{
  const {raw,orig}=await od18('g.outcome.cls="adds-from-a-later-release";'); const r=await pgx(SNP,'var n1=normalizeRecord('+JSON.stringify(raw)+');var n2=normalizeRecord(JSON.parse(JSON.stringify(n1)));await storePut(n2);var back=await storeGet("od18-rec");return {a:n1.scenarios[0].adoption.snapshot,b:n2.scenarios[0].adoption.snapshot,c:back.scenarios[0].adoption.snapshot};');
  const sgl=await pgx(SNP,'var x='+JSON.stringify(raw)+';x.scenarios[0].adoption.snapshot=null;var n=normalizeRecord(x);return n.scenarios[0].adoption.snapshot;');
  return (sameDeep(r.a,orig)&&sameDeep(r.b,orig)&&sameDeep(r.c,orig)&&sgl===null)||r; });

H('T13. Re-check OD-18: the reason is shown on the list, the result, the compare view, the print view and the export dialog, and nothing from the snapshot is rendered or exported');
const OD18_HOSTILE='g.outcome.cls="adds-from-a-later-release";g.state.entity.legalName="<i id=hz>Hostile Snap Name</i>";g.scenario.name="<img id=hx src=x onerror=alert(1)>";g.evaluation.items["1"].label="<b id=hb>x</b>";g.factors.baseline[0].text="<u id=hu>x</u>";';
await ta('T13 OD-18: an unreadable snapshot shows its reason on the scenario list card, the result page, the compare view ("Not shown"), the print view and the export dialog; no outcome class, tier or snapshot value is shown, and a hostile string in the snapshot appears in no view',async()=>{
  const {raw,orig,sid}=await od18(OD18_HOSTILE,'od18-views'); const U=await openScnPage(newIdb(),raw); U.w.print=function(){}; U.w.scrollTo=function(){};
  const labels=U.J('Object.keys(OUTCOME_CLASSES).map(function(k){return OUTCOME_CLASSES[k].label;})'); const reason=U.J('snapshotCheck(CUR.scenarios[0]).reason'); const want=U_TXT(reason); const out={};
  const dbg=[]; const noHostile=()=>{ const a=['hx','hz','hb','hu'].every(i=>!U.D.getElementById(i)), b=!/<(img|i|b|u)\s+id=["']?(hx|hz|hb|hu)\b/.test(U.D.body.innerHTML), c=!/Hostile Snap Name/.test(U.D.body.innerHTML); if(!(a&&b&&c)) dbg.push([a,b,c,(U.D.body.innerHTML.match(/<(img|i|b|u)\s+id=[^>]*>/)||[])[0]]); return a&&b&&c; };
  U.byId('navScenarios').click(); await sleep(20); const card=U.D.querySelector('#scnList [data-scn="'+sid+'"]'); const cu=card&&card.querySelector('[data-scn-unreadable]');
  out.list=!!cu&&cu.textContent.includes(want)&&!labels.some(l=>card.textContent.includes(l))&&noHostile();
  card.querySelector('[data-act="sopen"]').click(); await waitFor(()=>U.D.getElementById('scnTabResult'),'the scenario page'); U.byId('scnTabResult').click(); await sleep(20);
  const rb=U.D.getElementById('resSnapshotRefused'); out.result=!!rb&&rb.getAttribute('data-snapshot-unreadable')==='1'&&rb.textContent.includes(want)&&/not the adopted result/.test(rb.textContent)&&noHostile();
  U.byId('btnPrintResult').click(); await sleep(20); const pb=U.D.querySelector('#printArea #prtSnapshotRefused'); out.print=!!pb&&pb.textContent.includes(want)&&noHostile();
  U.byId('scnBack').click(); await sleep(10); U.byId('navCompare').click(); await sleep(30); const cv=U.D.getElementById('compareView'); const cells=[...cv.querySelectorAll('td[data-scn="'+sid+'"]')];
  out.compare=cells.length>=11&&cells.every(c=>/Not shown/.test(c.textContent))&&cells.some(c=>c.getAttribute('data-answer')==='unreadable')&&cells.some(c=>c.getAttribute('data-class')==='unreadable')&&!!cv.querySelector('th[data-scn="'+sid+'"] [data-scn-unreadable]')&&cv.textContent.includes(want)&&noHostile();
  U.byId('navScenarios').click(); await sleep(10); U.D.querySelector('#scnList [data-scn="'+sid+'"] [data-act="sopen"]').click(); await waitFor(()=>U.D.getElementById('scnTabResult'),'the scenario page'); U.byId('scnTabResult').click(); await sleep(20);
  const dl0=U.E('window.__lastDownload===undefined'); U.byId('btnExport').click(); await waitFor(()=>U.D.getElementById('exportDialog'),'the export dialog');
  const eu=U.D.getElementById('expUnreadable'), er=U.D.getElementById('expReasons'); out.exportDlg=!!eu&&eu.textContent.includes(want)&&!!er&&er.textContent.includes(want)&&!U.D.getElementById('expSummaryTable')&&noHostile();
  U.byId('expDownload').click(); await sleep(60); out.noFile=dl0===true&&U.E('window.__lastDownload===undefined')&&!!U.D.getElementById('exportDialog'); U.byId('expCancel').click(); await sleep(20);
  const st=await pgx(U,'return (await storeGet("od18-views")).scenarios[0].adoption.snapshot;'); out.kept=sameDeep(st,orig); U.close();
  return Object.values(out).every(v=>v===true)||{out,dbg,want:want.slice(0,200)}; });
await ta('T12 OD-18: export and next baseline are refused with the reason, in the functions and through the buttons; no record is created and no file is written',async()=>{
  const {raw,orig,sid}=await od18('g.outcome.cls="adds-from-a-later-release";','od18-refuse'); const U=await openScnPage(newIdb(),raw);
  const fn=await pgx(U,'var s=CUR.scenarios[0];var rr=exportRefusals(CUR,s.id);var ex=await exportScenario(CUR,s.id);var nb=nextBaselineRecord(CUR,s.id);return {rr:rr,ex:{ok:ex.ok,keys:Object.keys(ex),reasons:ex.reasons},nb:nb,reason:snapshotCheck(s).reason};');
  const want=U_TXT(fn.reason); U.byId('navScenarios').click(); U.D.querySelector('#scnList [data-scn="'+sid+'"] [data-act="sopen"]').click(); await waitFor(()=>U.D.getElementById('scnTabResult'),'the scenario page'); U.byId('scnTabResult').click(); await sleep(20);
  const n0=await ncount(U); U.byId('btnNextBaseline').click(); await sleep(60); const toast=U.byId('toast').textContent; const n1=await ncount(U);
  const st=await pgx(U,'return (await storeGet("od18-refuse")).scenarios[0].adoption.snapshot;'); U.close();
  return (fn.rr.some(x=>x.code==='snapshot'&&x.msg===want)&&fn.rr.length===1&&fn.ex.ok===false&&JSON.stringify(fn.ex.keys.slice().sort())==='["ok","reasons"]'&&fn.ex.reasons[0].msg===want&&fn.nb.ok===false&&fn.nb.reasons[0].code==='snapshot'&&fn.nb.reasons[0].msg===want&&toast.includes(want)&&n0===1&&n1===1&&sameDeep(st,orig))||{fn,toast,n0,n1}; });
await ta('T12 OD-18: an adopted scenario with an unreadable snapshot is read-only in every change API: set aside, delete, rename, a new change, an answer, a confirmation and a second adoption all refuse and leave the snapshot deep-equal',async()=>{
  const {raw,orig}=await od18('g.version=2;g.release="9.9.9";','od18-ro'); const r=await pgx(SNP,'var R=normalizeRecord('+JSON.stringify(raw)+');var s=R.scenarios[0];var o={aside:setAsideScenario(R,s.id,true),del:deleteScenario(R,s.id),ren:renameScenario(R,s.id,"New"),add:scenarioAddOp(R,s.id,{op:"set",path:"entity.address",value:"x"}),ans:setScAnswer(R,s.id,"SC-1","yes"),conf:confirmSubstanceCheck(R,s.id),again:adoptScenario(R,s.id,{date:todayIso(),confirmed:true,byName:"A",byTitle:"B"}).ok};return {o:o,n:R.scenarios.length,snap:s.adoption.snapshot,status:s.status};');
  const bad=Object.entries(r.o).filter(([k,v])=>v!==null&&v!==false); return (!bad.length&&r.n===1&&r.status==='adopted'&&sameDeep(r.snap,orig))||{bad,r}; });
await ta('T12 OD-18: Reopen as draft is the only discard: its confirmation says the snapshot will be discarded from this record and that a backup made before reopening still holds it, and names the reason; Cancel leaves the snapshot; OK clears the adoption, and the audit entry on the scenario and on the record records the discard and the reason',async()=>{
  const {raw,orig,sid}=await od18('g.outcome.cls="adds-from-a-later-release";','od18-reopen'); const U=await openScnPage(newIdb(),raw); const reason=U.J('snapshotCheck(CUR.scenarios[0]).reason'); U.byId('navScenarios').click(); U.D.querySelector('#scnList [data-scn="'+sid+'"] [data-act="sopen"]').click(); await waitFor(()=>U.D.getElementById('scnTabResult'),'the scenario page'); U.byId('scnTabResult').click(); await sleep(20);
  U.w.__CONFIRM=false; U.w.__CONFIRM_LOG.length=0; U.byId('btnReopen').click(); await sleep(40); const msg=U.J('window.__CONFIRM_LOG')[0]||''; const cancelled=U.E('CUR.scenarios[0].status')==='adopted'&&sameDeep(U.J('CUR.scenarios[0].adoption.snapshot'),orig);
  U.w.__CONFIRM=true; U.byId('btnReopen').click(); await waitFor(()=>U.E('CUR.scenarios[0].status')==='draft','the reopen'); await U.E('flushSave()'); const rec=await pgx(U,'return await storeGet("od18-reopen");'); U.close();
  const sa=rec.scenarios[0].audit.map(a=>a.action+'|'+a.detail), ra=rec.audit.map(a=>a.action+'|'+a.detail);
  return (msg.includes(U_TXT(reason))&&/discards the snapshot from this record/.test(msg)&&/a backup made before reopening still holds it/.test(msg)&&cancelled&&rec.scenarios[0].adoption===null&&rec.scenarios[0].status==='draft'
    &&sa.some(x=>/^Reopened as draft\|.*the frozen snapshot, which this release could not read \(.+\), was discarded/.test(x)&&x.includes(reason))&&ra.some(x=>/^Scenario reopened as draft\|.*was discarded/.test(x)&&x.includes(reason)))||{msg,cancelled,sa,ra}; });
await ta('T12 OD-18: reopening a scenario with a readable snapshot says nothing about a discard of an unreadable one (the audit entries have no "could not read" and no "was discarded")',async()=>{
  const r=await a10a(null,'ADOPT();var ok=reopenScenario(R,S.id);return {ok:ok,sa:S.audit.map(function(a){return a.action+"|"+a.detail;}),ra:R.audit.map(function(a){return a.action+"|"+a.detail;})};');
  return (r.ok&&!r.sa.concat(r.ra).some(x=>/could not read|was discarded/.test(x)))||r; });

H('T12. Re-check OD-18: a full backup of an unreadable snapshot offers three choices; each choice writes what it says; a replace import over one names it and asks');
const mkBadStore=async(U,id,edit)=>{ const x=await od18(edit||'g.outcome.cls="adds-from-a-later-release";',id); await U.E('storePut(normalizeRecord('+JSON.stringify(x.raw)+'))'); return x; };
await ta('T12 OD-18 backup: the dialog names the record, the scenario and the reason, says this release will refuse to import a full backup and that one without the records can be imported, and offers exactly "Write full backup", "Write backup without these records" and "Cancel"; with no unreadable snapshot it is not asked',async()=>{
  const U=await openPage(newIdb()); U.w.eval(CH_STUB); await pgx(U,'await storePut(normalizeRecord('+JSON.stringify(FULL)+'));'); const t0=await U.E('backupAll()'); const askedNone=U.J('window.__CHOOSE_LOG.length')===0&&JSON.parse(t0).count===1;
  const bad=await mkBadStore(U,'od18-bk-a'); const reason=U.J('snapshotCheck(normalizeRecord('+JSON.stringify(bad.raw)+').scenarios[0]).reason'); U.w.__CHOICE='cancel'; await U.E('backupAll()'); const log=U.J('window.__CHOOSE_LOG'); U.close();
  const m=(log[0]||{}).m||'';
  return (askedNone&&log.length===1&&JSON.stringify(log[0].c)==='["full|Write full backup","without|Write backup without these records","cancel|Cancel"]'&&/record \d+ /.test(m)&&m.includes(bad.name)&&m.includes('scenario “Backup scenario”')&&m.includes(reason)&&/refuse to import that file/.test(m)&&/this release can import it/.test(m))||{askedNone,log}; });
await ta('T12 OD-18 backup: "Write full backup" writes every record as stored (the snapshot deep-equals the original), and importing that file into this release is refused whole, naming the record and the scenario, storing nothing',async()=>{
  const U=await openPage(newIdb()); U.w.eval(CH_STUB); await pgx(U,'await storePut(normalizeRecord('+JSON.stringify(FULL)+'));'); const bad=await mkBadStore(U,'od18-bk-b'); U.w.__CHOICE='full'; const text=await U.E('backupAll()'); const dl=U.J('({name:window.__lastDownload&&window.__lastDownload.name})'); const file=JSON.parse(text);
  const r2=file.records.find(r=>r.id==='od18-bk-b'); const P=await openPage(newIdb()); const imp=await P.E('importBackupText('+JSON.stringify(text)+')'); const n=await ncount(P); const log=P.J('window.__CONFIRM_LOG'); P.close(); U.close();
  return (file.count===2&&file.records.length===2&&sameDeep(r2.scenarios[0].adoption.snapshot,bad.orig)&&/^FOCI_Prep_Tool_backup_\d{8}\.json$/.test(dl.name)&&typeof imp.refused==='string'&&/The backup was not imported: the frozen snapshot in record \d+ /.test(imp.refused)&&/scenario “Backup scenario”/.test(imp.refused)&&n===0&&log.length===1&&log[0]===imp.refused)||{count:file.count,imp,n,dl}; });
await ta('T12 OD-18 backup: "Write backup without these records" leaves out the records holding an unreadable snapshot (not altered, not rewritten), imports cleanly into this release, and changes nothing in storage',async()=>{
  const U=await openPage(newIdb()); U.w.eval(CH_STUB); await pgx(U,'await storePut(normalizeRecord('+JSON.stringify(FULL)+'));'); const bad=await mkBadStore(U,'od18-bk-c'); const before=await pgx(U,'return await storeAll();'); U.w.__CHOICE='without'; const text=await U.E('backupAll()'); const after=await pgx(U,'return await storeAll();'); const file=JSON.parse(text);
  const P=await openPage(newIdb()); const imp=await P.E('importBackupText('+JSON.stringify(text)+')'); const n=await ncount(P); P.close(); const toast=U.byId('toast').textContent; U.close();
  return (file.count===1&&file.records.length===1&&file.records[0].id==='s11-full'&&!file.records.some(r=>r.id==='od18-bk-c')&&!imp.refused&&imp.add===1&&n===1&&sameDeep(before,after)&&after.length===2&&sameDeep(after.find(r=>r.id==='od18-bk-c').scenarios[0].adoption.snapshot,bad.orig)&&/1 record left out/.test(toast))||{file:file.records.map(r=>r.id),imp,n,toast}; });
await ta('T12 OD-18 backup: "Cancel" (and Escape, which answers null) writes no file and changes nothing in storage',async()=>{
  const U=await openPage(newIdb()); U.w.eval(CH_STUB); const bad=await mkBadStore(U,'od18-bk-d'); const before=await pgx(U,'return await storeAll();'); const res=[];
  for(const c of ['cancel',null]){ U.w.__CHOICE=c; U.E('window.__lastDownload=undefined'); res.push([await U.E('backupAll()'),U.E('window.__lastDownload===undefined')]); }
  const after=await pgx(U,'return await storeAll();'); U.close(); return (res.every(x=>x[0]===null&&x[1]===true)&&sameDeep(before,after)&&sameDeep(after[0].scenarios[0].adoption.snapshot,bad.orig))||{res}; });
await ta('T12 OD-18 replace import: a replace over a stored record that holds an unreadable snapshot names the record, says the stored snapshot cannot be read and will be lost, and asks; Cancel stores nothing (the stored record is unchanged); confirming replaces it; a replace that touches no such record asks nothing extra',async()=>{
  const U=await openPage(newIdb()); const good=await od18('','od18-rp'); const bad=await mkBadStore(U,'od18-rp'); const before=await pgx(U,'return await storeGet("od18-rp");');
  const fileRec=JSON.parse(JSON.stringify(good.raw)); fileRec.updated='2999-01-01T00:00:00.000Z'; fileRec.entity.legalName='Newer Fictional Name'; const text=await pgx(U,'return await makeBackup([JSON.parse('+JSON.stringify(JSON.stringify(fileRec))+')]);');
  const stub=(second)=>U.w.eval("window.__CONFIRM_LOG=[];window.__OPTS=[];window.uiConfirm=async function(m,o){window.__CONFIRM_LOG.push(String(m));window.__OPTS.push(o||{});return String(m).indexOf('Replacing these records')===0?"+second+":true;};");
  stub('false'); const r1=await U.E('importBackupText('+JSON.stringify(text)+')'); const log1=U.J('window.__CONFIRM_LOG'), opts1=U.J('window.__OPTS'); const after1=await pgx(U,'return await storeGet("od18-rp");'); const cnt1=await ncount(U);
  stub('true'); const r2=await U.E('importBackupText('+JSON.stringify(text)+')'); const after2=await pgx(U,'return await storeGet("od18-rp");');
  const U2=await openPage(newIdb()); await pgx(U2,'await storePut(normalizeRecord('+JSON.stringify(good.raw)+'));'); const text2=await pgx(U2,'return await makeBackup([JSON.parse('+JSON.stringify(JSON.stringify(fileRec))+')]);'); U2.w.eval("window.__CONFIRM_LOG=[];"); const r3=await U2.E('importBackupText('+JSON.stringify(text2)+')'); const log3=U2.J('window.__CONFIRM_LOG');
  const r4=await U2.E('importBackupText('+JSON.stringify(text2)+')'); const log4=U2.J('window.__CONFIRM_LOG'); U2.close(); U.close();
  return (r1.cancelled===true&&log1.length===2&&/^Backup from /.test(log1[0])&&/Replacing these records will lose a stored frozen snapshot that this release cannot read/.test(log1[1])&&log1[1].includes('“'+bad.name+'”')&&/The stored snapshot will be lost\./.test(log1[1])&&opts1[1].cancel==='Cancel'&&sameDeep(after1,before)&&cnt1===1
    &&r2.replace===1&&after2.entity.legalName==='Newer Fictional Name'&&after2.scenarios[0].adoption.snapshot&&after2.scenarios[0].adoption.snapshot.version===1&&r3.replace===1&&log3.length===1)||{r1,log1,same:sameDeep(after1,before),r2,log3,r4,log4}; });
/* uiConfirm focusCancel (DESIGN.md 2.7): a destructive confirmation opens with Cancel focused, so Enter cancels; a non-destructive one still focuses OK. */
const openReal=async(rec)=>{ const U=await openPage(newIdb(),null,{realDialogs:true}); await U.E('storePut(normalizeRecord('+JSON.stringify(rec)+'))'); await U.E('renderDashboard()'); U.cards().find(c=>c.dataset.id===rec.id).querySelector('[data-act="open"]').click(); await waitFor(()=>U.E('CUR')&&U.D.getElementById('navScenarios'),'the entity view'); return U; };
const askDialog=async(U,re)=>{ const box=await waitFor(()=>{ const m=U.D.querySelector('.modal-body'); return m&&re.test(m.textContent)?U.D.querySelector('.modal-actions'):null; },'the dialog '+re); const f=U.D.activeElement; return {box,focused:f?f.textContent:'(none)',btns:[...box.querySelectorAll('button')].map(b=>b.textContent),el:f}; };
/* Enter on a focused button: a keydown first (nothing should answer on it), then the click that Enter performs. */
const pressEnter=async(U,d)=>{ d.el.dispatchEvent(new U.w.KeyboardEvent('keydown',{key:'Enter',bubbles:true})); await sleep(10); const stillOpen=!!U.D.querySelector('.modal-actions'); d.el.click(); await sleep(20); return stillOpen; };
const FOCUS_CANCEL_CASES=[
  ['delete entity',async()=>{ const rec=(await od18('','fc-del')).raw; const U=await openReal(rec); const p=U.E('deleteRecord("fc-del")'); const d=await askDialog(U,/^Delete “/); const so=await pressEnter(U,d); const r=await p; const n=await ncount(U); U.close(); return {d,so,r,n,okC:d.btns[0]==='Keep it'&&d.focused==='Keep it'&&so===true&&r===false&&n===1}; }],
  ['delete scenario',async()=>{ const x=await od18('','fc-dsc'); const rec=x.raw; rec.scenarios[0].status='draft'; rec.scenarios[0].adoption=null; const U=await openReal(rec); U.byId('navScenarios').click(); await sleep(20); U.D.querySelector('#scnList [data-scn="'+x.sid+'"] [data-act="sdel"]').click(); const d=await askDialog(U,/^Delete the scenario/); const so=await pressEnter(U,d); await sleep(20); const n=U.J('CUR.scenarios.length'); U.close(); return {d,so,n,okC:d.btns[0]==='Keep it'&&d.focused==='Keep it'&&so===true&&n===1}; }],
  ['reopen an adopted scenario',async()=>{ const x=await od18('','fc-reo'); const U=await openReal(x.raw); U.byId('navScenarios').click(); U.D.querySelector('#scnList [data-scn="'+x.sid+'"] [data-act="sopen"]').click(); await waitFor(()=>U.D.getElementById('scnTabResult'),'the scenario page'); U.byId('scnTabResult').click(); await sleep(20); U.byId('btnReopen').click(); const d=await askDialog(U,/^Reopen “/); const so=await pressEnter(U,d); await sleep(20); const st=U.E('CUR.scenarios[0].status'); const kept=!!U.J('CUR.scenarios[0].adoption'); U.close(); return {d,so,st,kept,okC:d.btns[0]==='Keep it adopted'&&d.focused===d.btns[0]&&so===true&&st==='adopted'&&kept}; }],
  ['reopen an adopted scenario whose snapshot cannot be read',async()=>{ const x=await od18('g.outcome.cls="adds-from-a-later-release";','fc-reo2'); const U=await openReal(x.raw); U.byId('navScenarios').click(); U.D.querySelector('#scnList [data-scn="'+x.sid+'"] [data-act="sopen"]').click(); await waitFor(()=>U.D.getElementById('scnTabResult'),'the scenario page'); U.byId('scnTabResult').click(); await sleep(20); U.byId('btnReopen').click(); const d=await askDialog(U,/^Reopen “/); const so=await pressEnter(U,d); await sleep(20); const sn=U.J('CUR.scenarios[0].adoption.snapshot'); U.close(); return {d,so,okC:d.btns[0]==='Keep it adopted'&&d.focused===d.btns[0]&&so===true&&sameDeep(sn,x.orig)}; }],
  ['import that replaces records',async()=>{ const good=await od18('','fc-imp'); const U=await openPage(newIdb(),null,{realDialogs:true}); await U.E('storePut(normalizeRecord('+JSON.stringify(good.raw)+'))'); const before=await pgx(U,'return await storeGet("fc-imp");'); const fr=JSON.parse(JSON.stringify(good.raw)); fr.updated='2999-01-01T00:00:00.000Z'; fr.entity.legalName='Newer Fictional Name'; const text=await pgx(U,'return await makeBackup([JSON.parse('+JSON.stringify(JSON.stringify(fr))+')]);'); const p=U.E('importBackupText('+JSON.stringify(text)+')'); const d=await askDialog(U,/^Backup from/); const so=await pressEnter(U,d); const r=await p; const after=await pgx(U,'return await storeGet("fc-imp");'); U.close(); return {d,so,r,okC:d.btns[0]==='Cancel'&&d.focused==='Cancel'&&so===true&&r.cancelled===true&&sameDeep(before,after)}; }],
  ['replace import over an unreadable snapshot ("Replace and lose the snapshot")',async()=>{ const good=await od18('','fc-lose'); const bad=await od18('g.outcome.cls="adds-from-a-later-release";','fc-lose'); const U=await openPage(newIdb(),null,{realDialogs:true}); await U.E('storePut(normalizeRecord('+JSON.stringify(bad.raw)+'))'); const fr=JSON.parse(JSON.stringify(good.raw)); fr.updated='2999-01-01T00:00:00.000Z'; const text=await pgx(U,'return await makeBackup([JSON.parse('+JSON.stringify(JSON.stringify(fr))+')]);');
    const p=U.E('importBackupText('+JSON.stringify(text)+')'); const d1=await askDialog(U,/^Backup from/); d1.box.querySelectorAll('button')[1].click(); const d=await askDialog(U,/Replacing these records/); const so=await pressEnter(U,d); const r=await p; const stored=await pgx(U,'return (await storeGet("fc-lose")).scenarios[0].adoption.snapshot;'); U.close();
    return {d,so,r,okC:d.btns[0]==='Cancel'&&d.btns[1]==='Replace and lose the snapshot'&&d.focused==='Cancel'&&so===true&&r.cancelled===true&&sameDeep(stored,bad.orig)}; }]];
for(const [label,fn] of FOCUS_CANCEL_CASES){
  await ta('T12 OD-18 / DESIGN 2.7 focusCancel: the confirmation for "'+label+'" opens with Cancel focused, Enter on it cancels, and nothing changes',async()=>{ const r=await fn(); return r.okC===true||{d:r.d&&{focused:r.d.focused,btns:r.d.btns},so:r.so,r:r.r,n:r.n,st:r.st}; }); }
await ta('T12 DESIGN 2.7 focusCancel: a non-destructive confirmation still focuses OK: "Start a next baseline" opens with OK focused, an import that only adds records opens with OK focused, and cancelling each changes nothing',async()=>{
  const x=await od18('','fc-nb'); const U=await openReal(x.raw); U.byId('navScenarios').click(); U.D.querySelector('#scnList [data-scn="'+x.sid+'"] [data-act="sopen"]').click(); await waitFor(()=>U.D.getElementById('scnTabResult'),'the scenario page'); U.byId('scnTabResult').click(); await sleep(20);
  const n0=await ncount(U); U.byId('btnNextBaseline').click(); const d=await askDialog(U,/^Start a next baseline/); const okFocus=d.focused===d.btns[1]&&d.btns[1]!=='Cancel'&&d.btns[0]!==d.focused; d.box.querySelectorAll('button')[0].click(); await sleep(30); const n1=await ncount(U); U.close();
  const P=await openPage(newIdb(),null,{realDialogs:true}); const other=JSON.parse(JSON.stringify(x.raw)); other.id='fc-add'; const text=await pgx(P,'return await makeBackup([JSON.parse('+JSON.stringify(JSON.stringify(other))+')]);'); const p=P.E('importBackupText('+JSON.stringify(text)+')'); const d2=await askDialog(P,/^Backup from/); const okFocus2=d2.focused===d2.btns[1]&&d2.btns[1]==='Import'; d2.box.querySelectorAll('button')[0].click(); const r=await p; const n2=await ncount(P); P.close();
  return (okFocus&&n0===1&&n1===1&&okFocus2&&r.cancelled===true&&n2===0)||{d:d.focused,btns:d.btns,d2:d2.focused,btns2:d2.btns,n0,n1,n2,r}; });

/* ─────────── T10. Nothing in the new messages, labels, banners or dialogs suggests a change ─────────── */
H('T10. Re-check: the new messages, labels, hints, the unreadable-snapshot banner and the backup, reopen and replace dialogs suggest nothing');
await ta('T10 re-check: the DATA-07, ADP-06 and amended DATA-02, Q4-D7, Q4-03 and SC-10 (SC-3) messages, the labels and hints of 2.3, the unreadable-snapshot banner and the backup, reopen and replace dialogs carry none of the suggestion phrases, and none says "should", "must" or "please"',async()=>{
  const texts=[]; const add=(label,arr)=>arr.forEach(x=>texts.push([label,String(x)]));
  add('DATA-07',findings(fx(c=>{ c.baseline.owners[0].country='Unknown'; c.baseline.people[0].citizenship='n/a'; c.baseline.parents[0].country='TBD'; })).filter(x=>/^(DATA-07|DATA-05|Q1-05)$/.test(x.rule)).map(x=>x.msg));
  add('DATA-02',findings(fx(c=>{ c.baseline.asOf='2999-01-01'; c.scenarios[0].adoption.date='2999-02-01'; })).filter(x=>x.rule==='DATA-02').map(x=>x.msg));
  add('Q4-D7, Q4-01, Q4-03',findings(fx(bmp(c=>{ addPer(c,{roles:R('officer','manager'),appointedByForeign:true}); }))).filter(x=>/^Q4-(D7|01|03)$/.test(x.rule)).map(x=>x.msg));
  add('SC-10 SC-3',scRun(c=>{ addPer(c,{roles:R('observer'),foreignRole:'Adviser to a foreign fund'}); },SC_NO).filter(x=>x.rule==='SC-10').map(x=>x.msg));
  const r=await a10a(c=>{ c.baseline.asOf=''; },'NO();return adoptionRefusals(R,S.id,IN).map(function(x){return x.msg;});'); add('ADP-06',r);
  Object.values(F23).forEach(w=>add('field text',[w.l].concat(w.h?[w.h]:[])));
  const {raw,sid}=await od18('g.outcome.cls="adds-from-a-later-release";','od18-lint'); const U=await openScnPage(newIdb(),raw); U.w.eval(CH_STUB); U.w.__CHOICE='cancel'; U.w.print=function(){};
  const reason=U.J('snapshotCheck(CUR.scenarios[0]).reason'); add('unreadable text',[U_TXT(reason)]);
  U.byId('navScenarios').click(); U.D.querySelector('#scnList [data-scn="'+sid+'"] [data-act="sopen"]').click(); await waitFor(()=>U.D.getElementById('scnTabResult'),'the scenario page'); U.byId('scnTabResult').click(); await sleep(20); add('banner',[U.byId('resSnapshotRefused').textContent]);
  U.w.__CONFIRM=false; U.w.__CONFIRM_LOG.length=0; U.byId('btnReopen').click(); await sleep(30); add('reopen dialog',U.J('window.__CONFIRM_LOG'));
  await U.E('backupAll()'); add('backup dialog',U.J('window.__CHOOSE_LOG').map(x=>x.m).concat(U.J('window.__CHOOSE_LOG')[0].c.map(c=>c.split('|')[1]))); U.close();
  add('replace dialog',['Replacing these records will lose a stored frozen snapshot that this release cannot read:\n\n• “x”\n\nThe stored snapshot will be lost. A backup made before importing still holds it. Replace them anyway?']);
  const bad=texts.filter(([l,x])=>SUGGEST_BR.some(re=>re.test(x))).map(([l,x])=>l+': '+x.slice(0,80));
  return (texts.length>=14&&!bad.length)||{n:texts.length,bad}; });

/* ─────────── T15. Workflow pins (DESIGN.md 13) ─────────── */
H('T15. Workflow pins: every uses: line names a 40-character commit SHA with the tag in a trailing comment');
const WFDIR=path.join(HERE,'..','.github','workflows');
const usesLines=f=>fs.readFileSync(path.join(WFDIR,f),'utf8').split(/\r?\n/).map((l,i)=>[i+1,l]).filter(([n,l])=>/^\s*(-\s+)?uses\s*:/.test(l));
const pinOk=l=>/^\s*(-\s+)?uses:\s+[A-Za-z0-9._-]+\/[A-Za-z0-9._\/-]+@[0-9a-f]{40}\s+#\s*\S.*$/.test(l);
t('T15 the workflow checker can fail: a tag, a branch, a 39-character and an uppercase "SHA", a SHA with no comment, a SHA with an empty comment and a local path are each refused; a pinned line with a tag comment passes',()=>{
  const sha='3d3c42e5aac5ba805825da76410c181273ba90b1'; const bad=['- uses: actions/checkout@v7','- uses: actions/checkout@main','- uses: actions/checkout@'+sha.slice(1)+' # v7','- uses: actions/checkout@'+sha.toUpperCase()+' # v7','- uses: actions/checkout@'+sha,'- uses: actions/checkout@'+sha+' #','uses: ./local-action'];
  return (bad.every(l=>!pinOk(l))&&pinOk('      - uses: actions/checkout@'+sha+' # v7.0.1')&&pinOk('        uses: actions/setup-node@'+sha+' # v7'))||bad.filter(pinOk); });
const WFS=fs.readdirSync(WFDIR).filter(f=>/\.ya?ml$/i.test(f));
t('T15 there is at least one workflow, and each has at least one uses: line',()=>(WFS.length>=1&&WFS.every(f=>usesLines(f).length>=1))||WFS);
WFS.forEach(f=>{
  t('T15 '+f+': every uses: line names a full 40-character hexadecimal commit SHA followed by a comment naming the tag (a tag or branch alone fails)',()=>{ const bad=usesLines(f).filter(([n,l])=>!pinOk(l)).map(([n,l])=>n+': '+l.trim()); return !bad.length||bad; });
  t('T15 '+f+': no action is referenced by a tag or branch (no "@v1", "@main", "@master", "@latest" outside a comment)',()=>{ const txt=fs.readFileSync(path.join(WFDIR,f),'utf8').replace(/#.*$/gm,''); const m=txt.match(/@(v\d[^\s]*|main|master|latest|stable)\b/); return !m||m[0]; }); });



H('About: the Settings view shows the release, form edition, storage mode and research basis from the build constants');
await ta('About: aboutRelease, aboutFormEdition, aboutStorage, aboutResearchDate, aboutLibraryRelease and aboutResearchNote show the constants as text; aboutGlossary and the statements are there too',async()=>{
  const A=await openPage(newIdb()); A.byId('navSettings').click(); await waitFor(()=>A.D.getElementById('aboutRelease'),'the About card');
  const rb=A.J('RESEARCH_BASIS'); const g=id=>A.byId(id).textContent; const kids=['aboutResearchDate','aboutLibraryRelease','aboutResearchNote','aboutRelease','aboutFormEdition','aboutStorage'].reduce((n,id)=>n+A.byId(id).children.length,0);
  const r={date:g('aboutResearchDate')===rb.date&&rb.date.length>0,lib:g('aboutLibraryRelease')===rb.libraryRelease&&rb.libraryRelease.length>0,note:g('aboutResearchNote')===rb.note&&rb.note.length>0,
    rel:g('aboutRelease').endsWith('v'+A.E('RELEASE_VERSION'))&&g('aboutRelease')===A.E('PRODUCT')+' v'+A.E('RELEASE_VERSION'),ed:g('aboutFormEdition')===A.E('FORM_EDITION'),st:g('aboutStorage')==='IndexedDB, this browser only',gl:g('aboutGlossary')===A.E('AGENCY_GLOSSARY'),stm:stmOk(A,'#aboutStatements'),kids:kids===0};
  A.close(); const L=await openPage(null); L.byId('navSettings').click(); await waitFor(()=>L.D.getElementById('aboutStorage'),'the About card (fallback)'); const ls=L.byId('aboutStorage').textContent; L.close();
  return (Object.values(r).every(v=>v===true)&&/^localStorage/.test(ls))||{r,ls}; });

/* ═══════════════ DOCS: the documents quote the build's constants verbatim ═══════════════ */
H('DOCS. The user manual and the security fact sheet quote the build verbatim');
{
  const ROOT=path.join(HERE,'..'); const MAN=fs.readFileSync(path.join(ROOT,'02_DOCS','FOCI_Prep_Tool_User_Manual.md'),'utf8'); const FS_=fs.readFileSync(path.join(ROOT,'02_DOCS','FOCI_Prep_Tool_Security_Fact_Sheet.md'),'utf8');
  /* Allowed differences only: line wrapping and runs of whitespace, a blockquote marker at the start of a wrapped line, and a backslash before a Markdown punctuation character. */
  const norm=x=>String(x).replace(/\r/g,'').replace(/^[ \t]*>[ \t]?/gm,'').replace(/\\([\\`*_{}\[\]()<>#+\-.!|~&"'$%^=:;,?\/@])/g,'$1').replace(/\s+/g,' ').trim();
  const MN=norm(MAN), FN=norm(FS_);
  const DP=await openPage(newIdb());
  const quote=(label,doc,docName,text)=>t('DOCS '+docName+' quotes '+label+' exactly',()=>{ const q=norm(text); if(!q) return 'empty constant'; if(doc.includes(q)) return true;
    let i=0; while(i<q.length&&doc.includes(q.slice(0,i+1))) i++; return {mismatchAt:i,expected:q.slice(Math.max(0,i-20),i+40),shortest:'the longest prefix found in the document ends at character '+i}; });
  Object.entries(STATEMENT_TEXT).forEach(([k,v])=>quote('the "'+k+'" statement','' +MN,'manual',v)); quote('the disclaimer',MN,'manual',DISCLAIMER_TEXT);
  quote('NEGATED_LINE',MN,'manual',DP.E('NEGATED_LINE')); quote('AGENCY_GLOSSARY',MN,'manual',DP.E('AGENCY_GLOSSARY')); quote('the attestation text',MN,'manual',DP.E('ATTEST_TEXT')); quote('the tier notice',MN,'manual',DP.E('TIER_NOTICE'));
  DP.J('Object.keys(OUTCOME_CLASSES).map(function(k){return OUTCOME_CLASSES[k].label;})').forEach(l=>quote('the outcome class label "'+l+'"',MN,'manual',l));
  quote('PINNED_CSP (build_release.py)',FN,'fact sheet',PIN);
  t('DOCS the tier notice begins "Indication only." and the constants above are the ones the page shows',()=>/^Indication only\./.test(DP.E('TIER_NOTICE'))&&DP.E('DISCLAIMER')===DISCLAIMER_TEXT||DP.E('TIER_NOTICE'));
  [['manual',MAN],['fact sheet',FS_]].forEach(([n,d])=>{
    t('DOCS the '+n+' contains no number followed by "day" or "days"',()=>{ const m=d.match(/\b\d+\s*[- ]?\s*(calendar\s+|business\s+|working\s+)?days?\b/i); return !m||m[0]; });
    t('DOCS the '+n+' contains none of the T10 suggestion phrases (to make, would become No, consider removing, you could, instead, try)',()=>{ const m=SUGGEST.map(r=>d.match(r)).filter(Boolean).map(x=>x[0]); return !m.length||m; }); });
  DP.close();
}

H('Offline: no network call was attempted by any page in this run');
t('network tripwire recorded nothing', ()=>NET_CALLS.length===0||NET_CALLS.slice());

}catch(e){ fail++; failures.push('suite error'); console.log('  THROW suite  -> '+(e&&e.stack||e)); }

/* ═══════════════ SUMMARY ═══════════════ */
console.log('\nPER-SECTION COUNTS (PASS/FAIL; cases under a heading with no T number are counted as "other"):');
{ const keys=Object.keys(SEC).sort((a,b)=>{ const rk=x=>x==='other'?2e9:x==='DOCS'?1e9:+x.slice(1); const na=rk(a), nb=rk(b); return na-nb; });
  keys.forEach(k=>console.log('  '+k.padEnd(6)+' PASS '+String(SEC[k].pass).padStart(5)+'   FAIL '+String(SEC[k].fail).padStart(3))); }
console.log('\nPASS '+pass+'   FAIL '+fail);
if(fail){ console.log('FAILED: '+failures.join(' | ')); process.exit(1); }
process.exit(0);
})();
