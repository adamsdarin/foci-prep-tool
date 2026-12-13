/* FOCI Prep Tool: live browser smoke test (DESIGN.md section 14, T14).
   jsdom is not a browser: it has no real Content Security Policy, no real
   IndexedDB, no Web Crypto of its own and no downloads. This opens the
   release in headless Chrome (or Edge) from a file:// URL, exactly as a user
   would, and checks the things only a real browser can show:
     - the CSP really blocks a network request (a page fetch is refused)
     - the CSP allows only the application's own script block by hash: injected
       markup with an inline event handler does not run (review B-1)
     - a crafted backup (a frozen snapshot whose factor number breaks out of an
       attribute, with its count and SHA-256 recomputed) is refused on import,
       and the same hostile value renders as inert text
     - storage is the browser's IndexedDB and hashing is Web Crypto
     - a record made through the UI is stored, listed, and written to a real
       backup download whose bytes are what the page produced
     - the page throws nothing, logs no console errors and has no load errors
   Against the demo build it also checks that the seed ran: one fictitious
   entity with two scenarios, one adopted, and the demonstration banner.
   It saves screenshots to .test_out/ for a person to look at.

   Adapted from the SF 328 tool's browser_smoke.js (sf328-ref v1.0.0, MIT,
   same author). Node built-ins only (the global WebSocket of Node 22+).

   Usage: node browser_smoke.js FOCI_Prep_Tool_vX.Y.Z.HTM
   FOCI_BROWSER_PATH names the browser; FOCI_BROWSER_CI=1 drops Chrome's
   sandbox on hosted CI runners, where it cannot start with it. */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const WebSocketImpl = globalThis.WebSocket;
if (!WebSocketImpl) { console.error('This needs Node 22 or later (a global WebSocket).'); process.exit(2); }

const buildArg = process.argv[2];
if (!buildArg) { console.error('usage: node browser_smoke.js FOCI_Prep_Tool_vX.Y.Z.HTM'); process.exit(2); }
const build = path.resolve(buildArg);
if (!fs.existsSync(build)) throw new Error('build not found: ' + build);
const OUT = path.join(__dirname, '.test_out'); fs.mkdirSync(OUT, { recursive: true });

const chromeCandidates = process.platform === 'win32' ? [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
] : ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
const chrome = process.env.FOCI_BROWSER_PATH || chromeCandidates.find(fs.existsSync);
if (!chrome) throw new Error('Chrome or Edge was not found');

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'foci-browser-'));
const downloads = path.join(profile, 'downloads'); fs.mkdirSync(downloads);
/* A hosted runner gives Chrome no usable user namespace and a small /dev/shm.
   The sandbox is dropped only where the environment says so; a local run
   keeps it, because there the browser is the operator's own. */
const ciBrowser = process.env.FOCI_BROWSER_CI === '1';
const chromeArgs = ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--remote-debugging-port=0', '--user-data-dir=' + profile, '--window-size=1440,1000'];
if (ciBrowser) chromeArgs.push('--no-sandbox', '--disable-dev-shm-usage');
chromeArgs.push(pathToFileURL(build).href);
const child = cp.spawn(chrome, chromeArgs, { stdio: ['ignore', 'ignore', 'pipe'] });
/* Chrome's own complaint is the only thing that says WHY it would not start;
   without it a failed launch reports only a timeout. */
let chromeStderr = '';
let chromeExit = null;
child.stderr.on('data', buf => { chromeStderr += String(buf); });
child.on('error', err => { chromeStderr += 'spawn failed: ' + err.message; chromeExit = chromeExit || 'spawn error'; });
child.on('exit', (code, signal) => { chromeExit = signal ? 'signal ' + signal : 'code ' + code; });
/* Called when a wait gives up, not when it starts: built any earlier, it
   reports what Chrome had said before it had a chance to say anything. */
const diagnostics = () => '\n  browser: ' + chrome + '\n  sandbox dropped for CI: ' + (ciBrowser ? 'yes' : 'no')
  + '\n  chrome process: ' + (chromeExit ? 'exited, ' + chromeExit : 'still running')
  + (chromeStderr.trim() ? '\n  chrome said:\n    ' + chromeStderr.trim().split(/\r?\n/).slice(-12).join('\n    ') : '\n  chrome said nothing');

const pause = ms => new Promise(r => setTimeout(r, ms));
/* label may be a function, so a failure message can describe the state at
   the moment of failure. An error marked fatal ends the wait at once:
   there is no point waiting out the clock for a browser that has exited. */
async function waitFor(fn, ms, label) {
  const stop = Date.now() + ms; let last;
  const name = () => (typeof label === 'function' ? label() : label);
  while (Date.now() < stop) {
    try { const v = await fn(); if (v) return v; } catch (e) { if (e && e.fatal) throw new Error(e.message + ' while waiting for ' + name()); last = e; }
    await pause(100);
  }
  throw new Error('timeout after ' + (ms / 1000) + 's waiting for ' + name() + (last ? ': ' + last.message : ''));
}
const fatal = msg => Object.assign(new Error(msg), { fatal: true });

class CDP {
  constructor(url) {
    this.next = 1; this.pending = new Map(); this.events = [];
    this.opened = new Promise((resolve, reject) => {
      this.ws = new WebSocketImpl(url);
      this.ws.onopen = resolve;
      this.ws.onerror = () => reject(new Error('DevTools WebSocket failed'));
      this.ws.onmessage = ev => {
        const msg = JSON.parse(ev.data);
        if (msg.id) { const p = this.pending.get(msg.id); if (!p) return; this.pending.delete(msg.id); if (msg.error) p.reject(new Error(msg.error.message)); else p.resolve(msg.result); }
        else this.events.push(msg);
      };
    });
  }
  async send(method, params = {}) { await this.opened; const id = this.next++; const a = new Promise((resolve, reject) => this.pending.set(id, { resolve, reject })); this.ws.send(JSON.stringify({ id, method, params })); return a; }
  close() { if (this.ws) this.ws.close(); }
}

(async () => {
  let cdp;
  try {
    const portFile = path.join(profile, 'DevToolsActivePort');
    /* A cold start on a shared CI runner can take well over 15 seconds, so
       the first wait is generous; an exit ends it at once. */
    const port = await waitFor(() => {
      if (fs.existsSync(portFile)) return Number(fs.readFileSync(portFile, 'utf8').split(/\r?\n/)[0]);
      if (chromeExit) throw fatal('Chrome exited (' + chromeExit + ') before opening DevTools');
      return 0;
    }, 60000, () => 'Chrome DevTools port' + diagnostics());
    const target = await waitFor(async () => (await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()).find(x => x.type === 'page'), 15000, 'page target');
    cdp = new CDP(target.webSocketDebuggerUrl);
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    /* Log.enable replays what was logged before we attached, so errors from
       the initial load are counted too. */
    await cdp.send('Log.enable');
    try { await cdp.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads }); }
    catch (e) { await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads }); }
    const evaluate = async expr => {
      const r = await cdp.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error('page threw: ' + JSON.stringify(r.exceptionDetails).slice(0, 800));
      return r.result.value;
    };
    const shot = async (name) => {
      const r = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      fs.writeFileSync(path.join(OUT, name), Buffer.from(r.data, 'base64'));
    };
    await waitFor(() => evaluate("document.readyState==='complete'&&!!window.FOCI_READY"), 20000, 'FOCI scripts');
    await evaluate('window.FOCI_READY');
    const value = {};
    /* The demo is the release plus a seed; the seed has to have run, and
       landed on the dashboard, before anything else is clicked. */
    const isDemo = /_DEMO\.HTM$/i.test(build);
    if (isDemo) {
      value.demoSeeded = await evaluate('window.FOCI_DEMO_DONE');
      value.demoAdoptRefused = await evaluate('window.FOCI_DEMO_ADOPT_REFUSED||null');
      value.demoCards = await waitFor(() => evaluate("document.querySelectorAll('#dashCards .dcard').length>=1&&document.querySelectorAll('#dashCards .dcard').length"), 8000, 'the seeded dashboard');
      value.demoBanner = await evaluate("!!document.getElementById('demoBanner')");
      value.demoCardText = await evaluate("document.querySelector('#dashCards .dcard').textContent");
    }

    Object.assign(value, await evaluate(`(async function(){
      const o={};
      o.release=document.title; o.label=document.getElementById('relLabel').textContent;
      o.idb=DB.ls!==true&&!!DB.db;
      o.subtle=window.isSecureContext===true&&!!(window.crypto&&crypto.subtle);
      o.sha=await sha256Hex(new TextEncoder().encode('abc'));
      o.disclaimer=document.getElementById('disclaimer').textContent.length>0;
      return o;
    })()`));
    await shot(isDemo ? 'smoke-demo-1-dashboard.png' : 'smoke-1-dashboard.png');

    /* Make a record through the UI the way a person would. */
    Object.assign(value, await evaluate(`(async function(){
      const o={}, sleep=ms=>new Promise(r=>setTimeout(r,ms));
      const until=async(fn,ms)=>{const end=Date.now()+(ms||8000);while(Date.now()<end){try{const v=fn();if(v)return v;}catch(e){}await sleep(25);}return null;};
      const fire=(el,t)=>el.dispatchEvent(new Event(t,{bubbles:true}));
      const type=(id,v)=>{const el=document.getElementById(id);el.value=v;fire(el,'input');fire(el,'change');};
      document.getElementById('btnNew').click();
      o.formOpen=!!(await until(()=>!document.getElementById('entityView').classList.contains('hidden')&&document.getElementById('f-entity-legalName')));
      type('f-entity-legalName','Smoke Test Example Co (fictitious)');
      await sleep(300);
      window.scrollTo(0,0);
      return o;
    })()`));
    await pause(300);
    await shot(isDemo ? 'smoke-demo-2-entity.png' : 'smoke-2-entity.png');
    Object.assign(value, await evaluate(`(async function(){
      const o={}, sleep=ms=>new Promise(r=>setTimeout(r,ms));
      document.getElementById('navDash').click();
      const end=Date.now()+8000; let names=[];
      while(Date.now()<end){ names=Array.from(document.querySelectorAll('#dashCards .dcard h3')).map(h=>h.textContent); if(names.indexOf('Smoke Test Example Co (fictitious)')>=0) break; await sleep(50); }
      o.cardListed=names.indexOf('Smoke Test Example Co (fictitious)')>=0;
      return o;
    })()`));

    /* Backup through the button: a real download whose bytes are the page's. */
    await evaluate(`window.__lastDownload=null; document.getElementById('btnBackup').click(); true`);
    const dl = await waitFor(() => evaluate(`window.__lastDownload&&{name:window.__lastDownload.name,b64:(function(u){var s='';for(var j=0;j<u.length;j+=8192)s+=String.fromCharCode.apply(null,u.subarray(j,j+8192));return btoa(s);})(window.__lastDownload.bytes)}`), 15000, 'backup');
    const file = await waitFor(() => { const f = path.join(downloads, dl.name); return fs.existsSync(f) && fs.statSync(f).size > 0 && f; }, 15000, 'the downloaded file ' + dl.name);
    await pause(300);
    const onDisk = fs.readFileSync(file);
    value.download = dl.name;
    let parsed = null; try { parsed = JSON.parse(onDisk.toString('utf8')); } catch (e) { parsed = null; }
    value.downloadOk = onDisk.equals(Buffer.from(dl.b64, 'base64')) && !!parsed && parsed.format === 'foci-prep-tool-backup'
      && parsed.count === parsed.records.length && parsed.count === (isDemo ? 2 : 1)
      && parsed.records.some(r => r.entity && r.entity.legalName === 'Smoke Test Example Co (fictitious)')
      && parsed.sha256 === crypto.createHash('sha256').update(JSON.stringify(parsed.records)).digest('hex');
    fs.writeFileSync(path.join(OUT, 'smoke-backup.json'), onDisk);
    await shot(isDemo ? 'smoke-demo-3-after-backup.png' : 'smoke-3-after-backup.png');

    /* Load errors are read now: the blocked handlers below log CSP errors on purpose, and those are not load errors. */
    const before = cdp.events.filter(e => e.method === 'Log.entryAdded' && e.params.entry.level === 'error').map(e => e.params.entry.text);
    /* The hash-only script-src (review B-1): markup with an inline handler, put into the page, is present but never runs. */
    Object.assign(value, await evaluate(`(async function(){
      const o={}, sleep=ms=>new Promise(r=>setTimeout(r,ms)), seen=[];
      document.addEventListener('securitypolicyviolation',e=>seen.push(e.violatedDirective));
      window.__pwn=0;
      const host=document.createElement('div');
      host.innerHTML='<div id="injClick" onclick="window.__pwn=1">x</div><img id="injImg" src="data:image/gif;base64,AAAA" onerror="window.__pwn=2">';
      document.body.appendChild(host);
      o.injectedPresent=!!document.getElementById('injClick')&&document.getElementById('injClick').hasAttribute('onclick');
      document.getElementById('injClick').click();
      await sleep(500);
      o.injectedRan=window.__pwn!==0; o.injectedViolations=seen.join(',');
      host.remove();
      return o;
    })()`));
    /* The review's crafted-backup probe: an adopted scenario's frozen snapshot with a factor number that closes the attribute and adds an
       element with an event handler, in a backup whose count and SHA-256 are recomputed. It must be refused, and the same value must be inert if rendered. */
    Object.assign(value, await evaluate(`(async function(){
      const o={}, sleep=ms=>new Promise(r=>setTimeout(r,ms));
      window.__pwn=0;
      const r=blankRecord(); r.id='smoke-crafted'; r.entity.legalName='Crafted Example Co (fictitious)'; r.entity.clearance='cleared';
      r.baseline.complete={L1:true,L2:true,L3:true,L5:true,L7:true,L8:true,L9:true,OTHER:true};
      r.baseline.revenue={fiscalYear:'2025',totalForeignPct:'0',sources:[]}; r.baseline.board={votingSeats:'5'}; r.baseline.asOf='2020-01-01';
      const sc=createScenario(r,'Crafted scenario','');
      ['SC-1','SC-2','SC-3','SC-4','SC-5','SC-6','SC-7','SC-8'].forEach(q=>setScAnswer(r,sc.id,q,'no'));
      confirmSubstanceCheck(r,sc.id);
      const ad=adoptScenario(r,sc.id,{date:todayIso(),confirmed:true,byName:'Smoke Tester (fictitious)',byTitle:'Tester (fictitious)'});
      o.craftBuilt=ad.ok===true;
      const rec=JSON.parse(JSON.stringify(r)), sn=rec.scenarios[0].adoption.snapshot;
      const payload='1"><img id="craftImg" src="data:image/gif;base64,AAAA" onerror="window.__pwn=3">';
      sn.factors.scenario[0].n=payload; sn.evaluation.factors[0].n=payload;
      const body=JSON.stringify([rec]);
      const text=JSON.stringify({format:BACKUP_FORMAT,formatVersion:1,release:RELEASE_VERSION,created:nowIso(),count:1,sha256:await sha256Hex(body),records:[rec]});
      const real=window.uiConfirm; window.uiConfirm=async function(){ return true; };
      let res; try{ res=await importBackupText(text); } finally { window.uiConfirm=real; }
      o.craftRefused=!!(res&&res.refused)&&/snapshot/.test(res.refused)&&/refused/.test(res.refused); o.craftReason=String(res&&res.refused||'').slice(0,240);
      o.craftStored=(await storeAll()).some(x=>x.id==='smoke-crafted');
      const host=document.createElement('table'); document.body.appendChild(host);
      host.innerHTML=factorsHtml({factors:{baseline:[],scenario:[{n:payload,ref:'r',text:'t',status:'present',detail:'d'}]}},'res');
      await sleep(500);
      o.craftInert=!document.getElementById('craftImg')&&window.__pwn===0&&host.textContent.length>0;
      host.remove();
      o.noHandlerRan=window.__pwn===0;
      return o;
    })()`));

    /* Last: prove the CSP, not the code, is what stops the network. */
    Object.assign(value, await evaluate(`(async function(){
      const seen=[]; document.addEventListener('securitypolicyviolation',e=>seen.push(e.violatedDirective));
      let blocked=false; try{ await fetch('https://example.com/'); }catch(e){ blocked=true; }
      await new Promise(r=>setTimeout(r,200));
      return {fetchBlocked:blocked, cspDirective:seen.join(',')};
    })()`));
    value.loadErrors = before;
    const exceptions = cdp.events.filter(x => x.method === 'Runtime.exceptionThrown');
    const consoleErrors = cdp.events.filter(x => x.method === 'Runtime.consoleAPICalled' && x.params.type === 'error');

    const fileRelease = (path.basename(build).match(/_v(\d+\.\d+\.\d+)(?:_DEMO)?\.HTM$/i) || [])[1];
    value.releaseOk = !!fileRelease && value.release === 'FOCI Prep Tool v' + fileRelease && value.label === 'v' + fileRelease;
    const checks = {
      releaseOk: value.releaseOk, idb: value.idb, subtle: value.subtle,
      sha: value.sha === 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
      disclaimer: value.disclaimer === true,
      formOpen: value.formOpen, cardListed: value.cardListed, downloadOk: value.downloadOk,
      injectedBlocked: value.injectedPresent === true && value.injectedRan === false && /script-src/.test(value.injectedViolations || ''),
      craftBuilt: value.craftBuilt === true, craftRefused: value.craftRefused === true && value.craftStored === false, craftInert: value.craftInert === true && value.noHandlerRan === true,
      fetchBlocked: value.fetchBlocked, cspConnect: /connect-src/.test(value.cspDirective || ''),
      noLoadErrors: value.loadErrors.length === 0, noExceptions: exceptions.length === 0, noConsoleErrors: consoleErrors.length === 0
    };
    if (isDemo) Object.assign(checks, {
      demoSeeded: value.demoSeeded === 1, demoAdopted: value.demoAdoptRefused === null && /1 adopted/.test(value.demoCardText || '') && /2 scenarios/.test(value.demoCardText || ''),
      demoCards: value.demoCards === 1, demoBanner: value.demoBanner === true });
    const bad = Object.keys(checks).filter(k => checks[k] !== true);
    if (bad.length) throw new Error('live assertions failed: ' + bad.join(', ') + '\n' + JSON.stringify({ value, exceptions: exceptions.map(e => e.params.exceptionDetails), consoleErrors: consoleErrors.map(e => e.params.args) }, null, 1).slice(0, 4000));
    console.log('LIVE BROWSER: PASS ' + Object.keys(checks).length + ' checks  ' + JSON.stringify({ release: value.release, download: value.download, sha256: crypto.createHash('sha256').update(onDisk).digest('hex') }));
  } finally {
    if (cdp) cdp.close();
    child.kill();
    await pause(300);
    /* Only ever the exact mkdtemp result above, never a caller-provided path. */
    if (path.dirname(profile) === path.resolve(os.tmpdir()) && path.basename(profile).startsWith('foci-browser-')) {
      try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
      catch (err) { console.warn('Temporary browser profile is still locked: ' + profile); }
    }
  }
})().catch(err => { console.error('LIVE BROWSER: FAIL ' + (err && err.stack || err)); process.exit(1); });
