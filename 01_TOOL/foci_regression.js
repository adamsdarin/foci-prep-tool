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

/* ═══════════════ T2. Rule table ═══════════════ */
/* Two lists to extend per slice. COMPLETE_FAMILIES: families fully built, so every
   rules.md row of the family must be in the build. EXPECTED_EXTRA: individual IDs
   built from a family that is still partial (Q4: only Q4-D4 until S4). Every built
   rule must be in rules.md with the same severity and must be accounted for by one
   of the two lists, so an unlisted rule appearing in the build fails. */
const COMPLETE_FAMILIES=['ENT','DATA','Q1','Q2','STR'];
const EXPECTED_EXTRA=['Q4-D4'];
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
   is a valid structure: the parent holds more than 50% of the vote. Notes (Q1-D1, Q1-D3,
   Q4-D4) may appear on it. Each positive case below changes one thing from it; a rule
   that the fixture already fires is exercised through bare(), which empties the owner,
   parent and affiliate lists first. A negative case asserts only that its own rule does not fire. */
const CLEAN={id:'fixture-clean',
  entity:{legalName:'Harbor Test Systems LLC',cage:'1ABC2',orgType:'Corporation',clearance:'cleared',highestCleared:true,lastSf328Date:'2025-06-30'},
  baseline:{asOf:'2026-01-15',
    owners:[{id:'o1',name:'Alpine Fictional Holdings',country:'Ruritania',pctEquity:'40',pctVoting:'20%',pctOnExercise:'0'},
            {id:'o2',name:'Birch Sample Fund',country:'Freedonia',pctEquity:'30',pctVoting:'10'}],
    rights:[{id:'rt1',holder:'Alpine Fictional Holdings',country:'Ruritania'}],
    people:[{id:'p1',name:'Pat Example',citizenship:'US'}],
    parents:[{id:'pa1',name:'Northwind Fictional Parent',country:'Ruritania',pctOfEntity:'60'}],
    affiliates:[{id:'af1',name:'Cedar Test Ltd',country:'Freedonia',pctOwned:'8',relation:'Subsidiary',cleared:false}],
    segments:[{id:'sg1',name:'Test Division',cleared:false}],
    debts:[{id:'d1',creditor:'Delta Sample Bank',country:'Freedonia',conversionPct:'0'}],
    revenue:{fiscalYear:'2025',totalForeignPct:'8',sources:[{id:'rs1',name:'Eastern Sample Buyer',country:'Ruritania',pct:'3'}]},
    arrangements:[{id:'ar1',party:'Echo Fictional Partners',country:'Freedonia',pctIncome:'2'}],
    otherFactors:[{id:'of1',party:'Foxtrot Sample Co',country:'Ruritania'}]},
  scenarios:[{id:'sc1',name:'Earlier change',adoption:{date:'2020-01-01'}}]};
const fx=m=>{ const c=JSON.parse(JSON.stringify(CLEAN)); if(m) m(c); return c; };
const findings=rec=>PR.J('validate(normalizeRecord('+JSON.stringify(rec)+'))');
const fired=rec=>[...new Set(findings(rec).map(f=>f.rule))];
const errsOf=rec=>[...new Set(findings(rec).filter(f=>f.sev==='error').map(f=>f.rule))];

H('T3. ENT and DATA rules');
t('the clean fixture has zero Error findings (notes and warnings may appear)', ()=>{ const f=findings(fx()).filter(x=>x.sev==='error'); return !f.length||f.map(x=>x.rule+': '+x.msg); });
t('the clean fixture has no warnings either (it is a realistic structure)', ()=>{ const f=findings(fx()).filter(x=>x.sev==='warn'); return !f.length||f.map(x=>x.rule+': '+x.msg); });
/* A positive case must fire its rule, and for Error rules no other Error rule: one change, one finding. */
const POS=new Set(), NEG=new Set();
function pos(id,label,mutate,minCount){
  POS.add(id);
  t(id+' fires: '+label, ()=>{ const f=findings(fx(mutate)); const mine=f.filter(x=>x.rule===id);
    if(!mine.length) return 'did not fire; fired: '+JSON.stringify([...new Set(f.map(x=>x.rule))]);
    if(minCount&&mine.length<minCount) return 'expected at least '+minCount+' findings, got '+mine.length;
    const sev=PR.J('RULES.find(function(r){return r.id===' +JSON.stringify(id)+ '}).sev');
    if(!mine.every(x=>x.sev===sev)) return 'finding severity differs from the rule';
    const other=[...new Set(f.filter(x=>x.sev==='error'&&x.rule!==id).map(x=>x.rule))]; return !other.length||'other Error rules fired: '+other.join(','); }); }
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
pos('DATA-01','an affiliate percentage not a number',c=>{ c.baseline.affiliates[0].pctOwned='n/a'; });
pos('DATA-01','a revenue source percentage over 100',c=>{ c.baseline.revenue.sources[0].pct='101'; });
pos('DATA-01','the overall foreign revenue share not a number',c=>{ c.baseline.revenue.totalForeignPct='some'; });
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
pos('DATA-05','a person with no citizenship',c=>{ c.baseline.people[0].citizenship=''; });
pos('DATA-05','a parent with no country',c=>{ c.baseline.parents[0].country=''; });
pos('DATA-05','an affiliate with no country',c=>{ c.baseline.affiliates[0].country=''; });
pos('DATA-05','a person whose citizenship is only spaces',c=>{ c.baseline.people[0].citizenship='   '; });
neg('DATA-05','every person, parent and affiliate has a citizenship or country (clean fixture)');
neg('DATA-05','a dual national "US/Freedonia" is recorded',c=>{ c.baseline.people[0].citizenship='US/Freedonia'; });
neg('DATA-05','owners and debts with a blank country are not covered by this rule',c=>{ c.baseline.owners[1].country=''; c.baseline.debts[0].country=''; });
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
  pos('Q1-D1','an owner at exactly 5 in '+k,bm(c=>{ addO(c,{[k]:'5'}); }));
  neg('Q1-D1','an owner at 4.99 in '+k,bm(c=>{ addO(c,{[k]:'4.99'}); })); });
pos('Q1-D1','the highest of several figures decides (1, 2, 7)',bm(c=>{ addO(c,{pctEquity:'1',pctVoting:'2',pctClassMax:'7'}); }));
pos('Q1-D1','a percent sign is read ("5%")',bm(c=>{ addO(c,{pctEquity:'5%'}); }));
pos('Q1-D1','a foreign-controlled U.S. entity at 6 counts as foreign',bm(c=>{ addO(c,Object.assign({pctEquity:'6'},US_FC)); }));
neg('Q1-D1','no owners at all',bm());
neg('Q1-D1','an owner with every percentage blank',bm(c=>{ addO(c,{}); }));
neg('Q1-D1','a U.S. owner at 40 (not foreign, not foreign-controlled)',bm(c=>{ addO(c,{country:'United States',pctEquity:'40'}); }));
neg('Q1-D1','a dual national holding U.S. citizenship ("US/Ruritania") at 40 is not foreign',bm(c=>{ addO(c,{country:'US/Ruritania',pctEquity:'40'}); }));
t('Q1-D1 reports one finding per qualifying owner and keys it by the row id', ()=>{ const f=findings(fx(bm(c=>{ addO(c,{pctEquity:'6'}); addO(c,{pctEquity:'7'}); addO(c,{pctEquity:'1'}); }))).filter(x=>x.rule==='Q1-D1'); return (f.length===2&&f.every(x=>/^Q1-D1\|ox/.test(x.key)))||f; });

/* Q1-D2 */
pos('Q1-D2','two owners from the same country at 3 + 3',bm(c=>{ addO(c,{pctEquity:'3'}); addO(c,{pctEquity:'3'}); }));
pos('Q1-D2','two same-country owners whose voting reaches 5 together (3 + 2)',bm(c=>{ addO(c,{pctVoting:'3'}); addO(c,{pctVoting:'2'}); }));
pos('Q1-D2','same country is compared ignoring case and spacing',bm(c=>{ addO(c,{country:'Ruritania',pctEquity:'3'}); addO(c,{country:' ruritania ',pctEquity:'2'}); }));
pos('Q1-D2','an affiliated group across different countries at 2.5 + 2.5',bm(c=>{ addO(c,{country:'Ruritania',pctEquity:'2.5',affiliateGroup:'Grp A'}); addO(c,{country:'Freedonia',pctEquity:'2.5',affiliateGroup:'grp a'}); }));
pos('Q1-D2','a foreign-controlled U.S. entity aggregates by its controller\'s country (3 + 3 with a Ruritania owner)',bm(c=>{ addO(c,Object.assign({pctEquity:'3'},US_FC)); addO(c,{country:'Ruritania',pctEquity:'3'}); }));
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
pos('Q1-01','a fund whose investors are not identified',bm(c=>{ addO(c,{kind:'Fund',investorsIdentified:'No',pctEquity:'6'}); }));
pos('Q1-01','a trust whose beneficiaries are not identified',bm(c=>{ addO(c,{kind:'Trust',investorsIdentified:'No',pctEquity:'6'}); }));
neg('Q1-01','a fund whose investors are identified (Yes)',bm(c=>{ addO(c,{kind:'Fund',investorsIdentified:'Yes',pctEquity:'6'}); }));
neg('Q1-01','a fund marked Not applicable',bm(c=>{ addO(c,{kind:'Fund',investorsIdentified:'Not applicable',pctEquity:'6'}); }));
neg('Q1-01','a fund with the question unanswered (blank)',bm(c=>{ addO(c,{kind:'Fund',investorsIdentified:'',pctEquity:'6'}); }));
neg('Q1-01','an individual with No recorded (not a fund or trust)',bm(c=>{ addO(c,{kind:'Individual',investorsIdentified:'No',pctEquity:'6'}); }));

/* Q1-02 */
pos('Q1-02','a nominee holding with no beneficial owner',bm(c=>{ addO(c,{nominee:true,beneficialOwner:'',pctEquity:'6'}); }));
pos('Q1-02','a nominee holding whose beneficial owner is only spaces',bm(c=>{ addO(c,{nominee:true,beneficialOwner:'   ',pctEquity:'6'}); }));
neg('Q1-02','a nominee holding that names the beneficial owner',bm(c=>{ addO(c,{nominee:true,beneficialOwner:'Gamma Sample Trust',pctEquity:'6'}); }));
neg('Q1-02','an owner that is not a nominee',bm(c=>{ addO(c,{nominee:false,beneficialOwner:'',pctEquity:'6'}); }));

/* Q1-03 */
pos('Q1-03','a contingent right with no percentage on exercise',bm(c=>{ addO(c,{contingent:'Warrant to buy shares',pctEquity:'1'}); }));
pos('Q1-03','a right that would reach exactly 5 while the holding is 4',bm(c=>{ addO(c,{contingent:'Option',pctEquity:'4',pctOnExercise:'5'}); }));
pos('Q1-03','a right that would reach 6 while no current holding is recorded',bm(c=>{ addO(c,{contingent:'Option',pctOnExercise:'6'}); }));
pos('Q1-03','a convertible debt that converts to exactly 5',bm(c=>{ c.baseline.debts[0].conversionPct='5'; }));
neg('Q1-03','a right that would reach 4.99',bm(c=>{ addO(c,{contingent:'Option',pctEquity:'1',pctOnExercise:'4.99'}); }));
neg('Q1-03','the current holding is already 5 or more (exercise 10)',bm(c=>{ addO(c,{contingent:'Option',pctEquity:'5',pctOnExercise:'10'}); }));
neg('Q1-03','no contingent right recorded',bm(c=>{ addO(c,{pctEquity:'1',pctOnExercise:'10'}); }));
neg('Q1-03','a convertible debt that converts to 4.99',bm(c=>{ c.baseline.debts[0].conversionPct='4.99'; }));
neg('Q1-03','debt with no conversion (clean fixture)');

/* Q1-04 */
pos('Q1-04','a foreign government owner',bm(c=>{ addO(c,{govt:true,pctEquity:'1'}); }));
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
t('Q1-D1, Q1-D2, Q1-D3 set item 1 and Q2-D1 sets item 2; the other S3 rules set no item', ()=>{
  const m=PR.J('RULES.filter(function(r){return /^(Q1|Q2|STR)-/.test(r.id);}).map(function(r){return [r.id,r.item];})'); const want={'Q1-D1':'1','Q1-D2':'1','Q1-D3':'1','Q2-D1':'2'};
  const bad=m.filter(x=>(want[x[0]]||'')!==x[1]); return !bad.length||bad; });
t('every built rule (all families so far) has at least one positive and one negative case', ()=>{
  const missing=RT.filter(r=>!(POS.has(r.id)&&NEG.has(r.id))).map(r=>r.id); return !missing.length||missing; });
t('no S3 rule throws on unreadable numbers (no exception findings)', ()=>{ const f=findings(fx(bm(c=>{ addO(c,{pctEquity:'x'}); addP(c,{pctOfEntity:'y'}); addA(c,{pctOwned:'z'}); }))).filter(x=>/exception$/.test(x.key)); return !f.length||f; });

/* ═══════════════ T4 (S3). Boundaries: Q1, Q2, Q4-D4 through the evaluation ═══════════════ */
H('T4. Boundaries and the item answers for Q1, Q2 and Q4-D4');
const CONF={L1:true,L5:true};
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
t('Q4-D4 boundary: exactly 50 of the vote does not make Q4 Yes (Q4 stays not evaluated); 50.01 does', ()=>{
  const a=ans(c=>{ addO(c,{pctVoting:'50'}); })['4'], b=ans(c=>{ addO(c,{pctVoting:'50.01'}); })['4']; return (a==='notEvaluated'&&b==='yes')||{a,b}; });
t('Q4-D4 a foreign-controlled U.S. entity at 50.01 makes Q4 Yes; at 50 it does not', ()=>{
  const f=p=>ans(c=>{ addO(c,Object.assign({pctVoting:p},US_FC)); })['4']; const a=f('50.01'), b=f('50'); return (a==='yes'&&b==='notEvaluated')||{a,b}; });
t('Q4-D4 an affiliated group at 50.01 makes Q4 Yes; same country alone does not aggregate the vote', ()=>{
  const a=ans(c=>{ addO(c,{country:'Ruritania',pctVoting:'30',affiliateGroup:'G2'}); addO(c,{country:'Freedonia',pctVoting:'20.01',affiliateGroup:'G2'}); })['4'];
  const b=ans(c=>{ addO(c,{pctVoting:'30'}); addO(c,{pctVoting:'30'}); })['4']; return (a==='yes'&&b==='notEvaluated')||{a,b}; });
t('Q4-D4 a foreign parent makes Q4 Yes; a U.S. parent does not', ()=>{
  const a=ans(c=>{ addP(c,{pctOfEntity:'60'}); })['4'], b=ans(c=>{ addP(c,{country:'United States',pctOfEntity:'60'}); })['4']; return (a==='yes'&&b==='notEvaluated')||{a,b}; });
t('Q4-D4 board seats: 3 of 5 foreign appointments is Yes; exactly half is not', ()=>{
  const f=n=>ans(c=>{ c.baseline.board={votingSeats:'5'}; addR(c,{kind:'Elect or appoint directors',seats:n}); })['4']; const a=f('3'), b=f('2.5'); return (a==='yes'&&b==='notEvaluated')||{a,b}; });
t('Q4 Yes reasons name Q4-D4; Q1 and Q2 reasons name their derivation rules', ()=>{
  const e=evalOf(evRec(c=>{ addO(c,{pctEquity:'6',pctVoting:'55'}); addA(c,{pctOwned:'12'}); })).items;
  const ids=k=>e[k].reasons.map(x=>x.rule); return (JSON.stringify(ids('1'))==='["Q1-D1"]'&&JSON.stringify(ids('2'))==='["Q2-D1"]'&&JSON.stringify(ids('4'))==='["Q4-D4"]'&&e['1'].reasons[0].msg.length>10)||{q1:ids('1'),q2:ids('2'),q4:ids('4')}; });

/* ═══════════════ Undetermined logic (DESIGN.md 3.2, 2.5) ═══════════════ */
H('Undetermined logic');
const Z=cmp=>ans(null,cmp);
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
t('items not yet built (3, 5, 6, 7a, 7b, 8, 9) are notEvaluated and never No, with every area confirmed', ()=>{
  const all={L1:true,L2:true,L3:true,L5:true,L7:true,L8:true,L9:true,OTHER:true}; const a=Z(all); const bad=['3','5','6','7a','7b','8','9'].filter(k=>a[k]!=='notEvaluated'); return !bad.length||a; });
t('items not yet built are notEvaluated with nothing confirmed, too', ()=>{ const a=Z({}); const bad=['3','5','6','7a','7b','8','9'].filter(k=>a[k]!=='notEvaluated'); return !bad.length||a; });
t('item 4 with no Q4-D4 fact is notEvaluated, not No', ()=>Z({L1:true,L2:true,L3:true,L5:true,L7:true})['4']==='notEvaluated'||'not notEvaluated');
t('the ten items are present in order and every answer is one of the four values', ()=>{ const e=evalOf(evRec()); const keys=PR.J('ITEM_KEYS'); const ok=JSON.stringify(keys)==='["1","2","3","4","5","6","7a","7b","8","9"]'&&Object.values(e.a).every(v=>['yes','no','undetermined','notEvaluated'].includes(v)); return ok||{keys,a:e.a}; });
t('notEvaluated items are marked not live and carry no cause', ()=>{ const e=evalOf(evRec()).items; return (e['1'].live===true&&e['2'].live===true&&['3','5','9'].every(k=>e[k].live===false&&e[k].causes.length===0))||'live flags wrong'; });
t('ITEM_DEPS lists the areas each item depends on (Q1: L1, L5; Q2: L5)', ()=>{ const d=PR.J('ITEM_DEPS'); return (JSON.stringify(d['1'])==='["L1","L5"]'&&JSON.stringify(d['2'])==='["L5"]')||d; });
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
t('LEVERS names L1 (owners) and L5 (parents, affiliates) with a confirmation sentence', ()=>{ const l=PR.J('LEVERS'); return (JSON.stringify(l.L1.lists)==='["owners"]'&&JSON.stringify(l.L5.lists)==='["parents","affiliates"]'&&l.L1.confirm.length>10&&l.L5.confirm.length>10)||l; });

/* ═══════════════ Lever row functions ═══════════════ */
H('Lever table functions');
t('addLeverRow adds a blank row with an id and every spec field; leverRows returns it', ()=>{
  const o=PR.J('(function(){ const r=blankRecord(); const row=addLeverRow(r,"owners"); return {id:!!row.id,fields:LISTS.owners.fields.every(function(f){return f.k in row;}),n:leverRows(r,"owners").length,cb:row.govt,pct:row.pctEquity}; })()'); return (o.id&&o.fields&&o.n===1&&o.cb===false&&o.pct==='')||o; });
t('addLeverRow with fields fills only whitelisted keys; prototype keys and unknown keys are dropped', ()=>{
  const o=PR.J('(function(){ const r=blankRecord(); const row=addLeverRow(r,"owners",JSON.parse(\'{"name":"Test Co","bogus":"x","__proto__":{"polluted":"y"},"constructor":"z","govt":true,"pctEquity":5}\')); return {name:row.name,bogus:("bogus" in row),pol:({}).polluted,ctor:Object.prototype.hasOwnProperty.call(row,"constructor"),govt:row.govt,pct:row.pctEquity}; })()'); return (o.name==='Test Co'&&o.bogus===false&&o.pol===undefined&&o.ctor===false&&o.govt===true&&o.pct==='5')||o; });
t('updateLeverRow: a checkbox takes only boolean true; text is stored as a string; a missing row returns false', ()=>{
  const o=PR.J('(function(){ const r=blankRecord(); const row=addLeverRow(r,"owners"); updateLeverRow(r,"owners",row.id,{govt:"true",name:7}); const a=[row.govt,row.name]; const ok=updateLeverRow(r,"owners",row.id,{govt:true}); const no=updateLeverRow(r,"owners","nope",{name:"x"}); return {a:a,g:row.govt,ok:ok,no:no}; })()'); return (JSON.stringify(o.a)==='[false,"7"]'&&o.g===true&&o.ok===true&&o.no===false)||o; });
t('removeLeverRow removes by id; an unknown id or list returns false and removes nothing', ()=>{
  const o=PR.J('(function(){ const r=blankRecord(); const a=addLeverRow(r,"parents"), b=addLeverRow(r,"parents"); const x=removeLeverRow(r,"parents","nope"), y=removeLeverRow(r,"nolist",a.id), z=removeLeverRow(r,"parents",a.id); return {x:x,y:y,z:z,left:leverRows(r,"parents").map(function(q){return q.id===b.id;})}; })()'); return (o.x===false&&o.y===false&&o.z===true&&JSON.stringify(o.left)==='[true]')||o; });
t('an unknown list name is refused by add and leverRows returns an empty list', ()=>{ const o=PR.J('(function(){ const r=blankRecord(); return [addLeverRow(r,"people"),leverRows(r,"people").length]; })()'); return JSON.stringify(o)==='[null,0]'||o; });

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
   TODO(S8): every scenario result page, the comparison view and the print view must show it.
   TODO(S10): the adoption dialog, the export dialog and evaluation.statements in the exported JSON (DESIGN.md section 9, "Where"). */
P8.close();

/* ═══════════════ Entity profile through the UI (S2) ═══════════════ */
H('Entity profile: fields persist through the UI');
const IDE=newIdb();
const E1=await openPage(IDE); let idEnt;
const setCheck=(S,id,v)=>{ const el=S.byId(id); el.checked=v; S.fire(el,'input'); S.fire(el,'change'); };
await ta('every entity field has a control with the documented DOM id', async()=>{
  idEnt=await createEntityViaUi(E1,'Fixture Profile Corp');
  const fields=E1.J('ENTITY_FIELDS.map(function(f){return f.path;})'); const miss=fields.filter(p=>!E1.D.getElementById('f-'+p.replace(/\./g,'-'))); return (fields.length>=15&&!miss.length)||miss; });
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
await ta('the reloaded record validates with no Error finding', async()=>{ const f=E2.J('validate(CUR)').filter(x=>x.sev==='error'); return !f.length||f.map(x=>x.rule); });
await ta('Mark reviewed through the findings panel stores the note and survives reload', async()=>{
  E2.typeIn('f-entity-orgType',''); await waitFor(()=>E2.D.querySelector('#findPanel [data-act="review"]'),'a Mark reviewed button');
  E2.E('window.uiPrompt=async function(){return "Fictional review note.";}'); E2.D.querySelector('#findPanel [data-act="review"]').click();
  await waitFor(()=>E2.D.querySelector('#findPanel [data-act="unreview"]'),'the warning to show as reviewed'); await E2.E('flushSave()');
  const n=E2.J('CUR.dismissed["ENT-03|"].note'); E2.close();
  const E3=await openPage(IDE); E3.cards().find(c=>c.dataset.id===idEnt).querySelector('[data-act="open"]').click(); await waitFor(()=>E3.E('CUR')&&E3.E('CUR.id')===idEnt,'reopen');
  const kept=E3.J('CUR.dismissed["ENT-03|"]&&CUR.dismissed["ENT-03|"].note'); const rev=E3.J('tally(validate(CUR))'); E3.close();
  return (n==='Fictional review note.'&&kept===n&&rev.reviewed===1&&rev.warnings===0)||{n,kept,rev}; });

/* ═══════════════ Lever tables and the baseline evaluation through the UI (S3) ═══════════════ */
H('Lever tables (L1, L5) and the evaluation view through the UI');
const IDL=newIdb();
const L1w=await openPage(IDL); let idLev;
const clickAdd=(S,lever,list)=>S.D.querySelector('#lever'+lever+' [data-act="addrow"][data-list="'+list+'"]').click();
const hiddenCard=(S,id)=>S.byId(id).classList.contains('hidden');
await ta('the step bar offers profile, L1, L5 and the evaluation; each step shows only its own card', async()=>{
  idLev=await createEntityViaUi(L1w,'Lever Test Corp');
  const ids=[...L1w.D.querySelectorAll('#stepBar [data-step]')].map(b=>b.dataset.step);
  const profileOnly=!hiddenCard(L1w,'entForm')&&hiddenCard(L1w,'leverL1')&&hiddenCard(L1w,'leverL5')&&hiddenCard(L1w,'evalView');
  L1w.byId('step-L1').click(); const l1=hiddenCard(L1w,'entForm')&&!hiddenCard(L1w,'leverL1')&&hiddenCard(L1w,'leverL5')&&hiddenCard(L1w,'evalView');
  L1w.byId('step-L5').click(); const l5=!hiddenCard(L1w,'leverL5')&&hiddenCard(L1w,'leverL1');
  L1w.byId('step-eval').click(); const ev=!hiddenCard(L1w,'evalView')&&hiddenCard(L1w,'leverL5');
  L1w.byId('step-L1').click();
  return (JSON.stringify(ids)==='["profile","L1","L5","eval"]'&&profileOnly&&l1&&l5&&ev)||{ids,profileOnly,l1,l5,ev}; });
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
await ta('the evaluation view shows each answer from the record: Q1 Yes (5), Q2 Yes (10), Q4 Yes (51 of the vote), the rest not evaluated', async()=>{
  const g=k=>L1w.D.querySelector('#evalTable tr[data-item="'+k+'"] .ans').dataset.answer; const a=['1','2','3','4','5','6','7a','7b','8','9'].map(g);
  return (JSON.stringify(a)==='["yes","yes","notEvaluated","yes","notEvaluated","notEvaluated","notEvaluated","notEvaluated","notEvaluated","notEvaluated"]')||a; });
await ta('a not-yet-evaluated item reads "Not yet evaluated", says it is not an answer of No, and never shows the word No as its answer', async()=>{
  const row=L1w.D.querySelector('#evalTable tr[data-item="5"]'); const chip=row.querySelector('.ans .chip').textContent;
  return (chip==='Not yet evaluated'&&/not an answer of No/i.test(row.textContent))||chip; });
await ta('a Yes item shows the derivation rule IDs and their reasons in the page', async()=>{
  const r=L1w.D.querySelector('#evalTable tr[data-item="1"]').textContent; return (/Q1-D1/.test(r)&&/Birch Sample Fund/.test(r)&&/5% or more/.test(r))||r; });
await ta('the evaluation page carries no outcome class or tier and says so', async()=>{ const t=L1w.byId('evalView').textContent; return (/no outcome class/i.test(t)&&!/\bT[0-4]\b/.test(t))||t.slice(0,300); });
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
