/* Lumeo scorecards, the daily view. Reads daily.json (Meta per ad per day, refreshed every morning by Make), data.json
   (ClickUp tasks and weekly Meta, the fallback before daily data starts) and picks.json (manual attribution).
   One rule set, any window: a day, a Mon-Sun week, a calendar month, a custom date range, or Lifetime. */
(async function(){
const TOP_N = {day:9, week:9, month:9, range:9, life:10};   // ads analysed per window: top N by spend
const TRACK_FROM = 1000;      // DCT # from which an ad with no ClickUp task is flagged as unmatched. Attribution uses the ClickUp task for any DCT that has one.
const EARLY_SHARE = 0.03;     // too early: first spend in the last 7 days of the window and under 3% of the window's spend
const PEOPLE = [
  {id:'Hamid',name:'hamid',ini:'HA',role:'ED',roleName:'Editor',img:'avatars/hamid.webp'},
  {id:'Daly',name:'dalydee',ini:'DA',role:'ED',roleName:'Editor',img:'avatars/daly.webp'},
  {id:'techkidd',name:'techkidd',ini:'TK',role:'ED',roleName:'Editor',img:'avatars/techkidd.webp'},
  // Eren left Lumeo (Santi, 4 Dec); off the scorecard since 15 Dec
  {id:'Joe',name:'joe',ini:'JE',role:'ED',roleName:'Editor (agency)',onlyIfAds:true,img:''},
  {id:'Victor',name:'victor',ini:'VI',role:'CS',roleName:'Creative strategist',img:'avatars/victor.webp'},
  {id:'Joel',name:'joel',ini:'JO',role:'CS',roleName:'Creative strategist',img:''},
  {id:'Richard',name:'richard',ini:'RI',role:'CS',roleName:'Creative strategist',img:''}
  // Alex (natives) left Lumeo; off the scorecard since 31 Dec (Santi). Old ads keep the credit, see LEFT and CS_OPTS
];

const LEFT = ['Eren','Alex'];   // no card any more, but old ads keep their name (ClickUp writes it in lowercase)

const $ = s => document.querySelector(s);
const esc = s => String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const money = v => v>=1000 ? '$'+(v/1000).toFixed(v>=10000?0:1)+'K' : '$'+Math.round(v);
const clamp = (v,a,b)=>Math.max(a,Math.min(b,v));
const personId = s => { if(!s) return null; const k=String(s).toLowerCase(); const p=PEOPLE.find(x=>x.id.toLowerCase()===k||x.name.toLowerCase()===k); return p?p.id:(LEFT.find(x=>x.toLowerCase()===k)||String(s)); };   // ClickUp writes "dalydee" for Daly

let SERVER={}, D, PICKS={}, LINKS={}, MEDIA={}, DAILY=null, CMAP={}, SETCRED={}, SETDCT={}, SETCON={}, GUIDE={}, STATIC=new Set(), CUC={}, COPY={};
try{
  const bust='?t='+Date.now();
  D = await (await fetch('data.json'+bust)).json();
  // Read picks straight from the repo so a pick saved a minute ago shows before Pages redeploys. Falls back to the Pages copy.
  try{ const r=await fetch('https://api.github.com/repos/Kalajar2000/lumeo-scorecards/contents/picks.json?ref=main',{headers:{Accept:'application/vnd.github.raw+json'},cache:'no-store'}); if(!r.ok) throw 0; PICKS=await r.json(); }
  catch(e){ try{ PICKS = await (await fetch('picks.json'+bust)).json(); }catch(e2){} }
  SERVER = PICKS;
  // All ClickUp tasks, refreshed when a task changes stage (lumeo-ads-lab-log tools/ads/clickup_tasks.py). Make's list in data.json
  // stops at 300 tasks and has no Final / Launched dates since 10 Dec; it is the fallback if this file is missing or over 2 days behind.
  try{ const cu=await (await fetch('/lumeo-ads-lab-log/clickup.json'+bust)).json();
    if((cu.tasks||[]).length && new Date(cu.checked+'T00:00:00Z').getTime() > new Date(D.generated_at||0).getTime()-3*864e5) D.tasks=cu.tasks; }catch(e){}
  try{ LINKS = await (await fetch('links.json'+bust)).json(); }catch(e){}
  // Ad name -> credit key from the VFO credit list (lumeo-ads-lab-log credit.html). Credit is saved by ad set there.
  try{ const cm=await (await fetch('/lumeo-ads-lab-log/credit_map.json'+bust)).json(); CMAP=cm.map||{}; SETCRED=cm.set_credit||{}; SETDCT=cm.set_dct||{}; SETCON=cm.set_concept||{}; GUIDE=cm.guide_credit||{}; STATIC=new Set(cm.static||[]); CUC=cm.clickup_credit||{}; COPY=cm.copy_credit||{}; }catch(e){}
  try{ MEDIA = await (await fetch('media.json'+bust)).json(); }catch(e){}
  try{ DAILY = await (await fetch('daily.json'+bust)).json(); if(!DAILY||!DAILY.days) DAILY=null; }catch(e){}
}catch(e){ $('#title').textContent='Scorecards'; $('#updated').textContent='Could not load data.json yet.'; return; }

/* picks.json holds who made ads that have no ClickUp credit. The dropdowns on the page save into it for everyone
   through the Make webhook "Lumeo: Scorecard save CS/Editor pick", which commits picks.json to the repo. */
const PICK_HOOK='https://hook.us2.make.com/0gz3b5w3gedfdh2ubx3ijd1v16r70j2m';
const CS_OPTS=['Victor','Joel','Richard','Alex'], ED_OPTS=['Hamid','Daly','techkidd','Eren','Joe'];
const real = v => v && !/^(other|creator|none)$/i.test(String(v)) ? v : null;   // "Other" means nobody picked yet; "none" = no editor (static)
/* Credit key: "set:<ad set name>" when the VFO credit list credits the ad by ad set, else the ad name.
   A pick saved for the key wins, field by field, over an older pick saved by ad name. */
const keyOf=name=>CMAP[name]||name;
/* pickstore.js (shared with the credit list) also reads names typed on the credit list and verdicts set by hand. */
const PS=window.PickStore;
const pickFor=name=>{ const cs=PS.get(PICKS,keyOf(name),'cs',name), ed=PS.get(PICKS,keyOf(name),'ed',name);
  return cs||ed ? {cs, ed} : null; };
/* Thumbnail and preview link per ad. media.json is rebuilt every day by the Make scenario "Lumeo: Scorecard ad previews". */
const mediaFor=name=>{ const m=MEDIA[name]||{}; return {preview:m.preview||LINKS[name]||'', thumb:m.thumb||m.thumb_src||'', video:m.video_src||'', embed:m.embed||''}; };
const toast=m=>{const t=$('#toast'); t.textContent=m; t.classList.add('on'); clearTimeout(toast._t); toast._t=setTimeout(()=>t.classList.remove('on'),2200);};

const S = D.settings||{};
/* IDGAF verdicts (Joel's doc). Same rules and numbers as the ads site (lumeo-ads-lab-log tools/ads/build.py verdict()),
   so the scorecard, ClickUp and the MER label an ad the same way. The ad gets its concept's verdict. */
const KPI_ROAS = 1.1, SHARE_LINE = 0.10;
const IDG = {BAR:1.1, SHARE:0.10, GROWTH:0.10, MIN_WEEK:500, MIN_TEST:100, KPI_MIN_PUR:3};
const ALLW = [...new Set((D.ad_weekly||[]).map(r=>r.week))].sort();
const isoWeek = d => { const t=new Date(d+'T00:00:00Z'); t.setUTCDate(t.getUTCDate()+4-(t.getUTCDay()||7)); const y=new Date(Date.UTC(t.getUTCFullYear(),0,1)); return Math.ceil(((t-y)/864e5+1)/7); };
const MONTHS=['January','February','March','April','May','June','July','August','September','October','November','December'];
const fmtD = d => new Date(d+'T00:00:00Z').toLocaleDateString(undefined,{month:'short',day:'numeric',timeZone:'UTC'});
const fmtDay = d => new Date(d+'T00:00:00Z').toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric',timeZone:'UTC'});
const addD = (d,n) => { const t=new Date(d+'T00:00:00Z'); t.setUTCDate(t.getUTCDate()+n); return t.toISOString().slice(0,10); };
const span = (a,b) => Math.round((new Date(b+'T00:00:00Z')-new Date(a+'T00:00:00Z'))/864e5)+1;
const monOf = d => addD(d,-((new Date(d+'T00:00:00Z').getUTCDay()+6)%7));
const MON_OF = w => addD(w,3).slice(0,7);   // weekly data only: a week belongs to the month its Thursday falls in
const isDate = v => /^\d{4}-\d{2}-\d{2}$/.test(v||'') && !isNaN(new Date(v+'T00:00:00Z'));
/* Daily Meta numbers. The last day is usually today, pulled early in the morning, so it is marked "so far". */
const DAYS = DAILY ? Object.keys(DAILY.days).sort() : [];
const D0 = DAYS[0]||null, THRU = DAYS[DAYS.length-1]||null;
const GEN_DAY = DAILY ? new Date(new Date(DAILY.generated_at).getTime()-5*3600e3).toISOString().slice(0,10) : null;   // Make runs on Bogota time
const TODAY_PART = !!THRU && THRU>=GEN_DAY;
const LAST_FULL = TODAY_PART && DAYS.length>1 ? DAYS[DAYS.length-2] : THRU;
const LAST = THRU ? monOf(THRU) : (D.last_week || ALLW[ALLW.length-1]);
const END = THRU || (ALLW.length ? addD(ALLW[ALLW.length-1],6) : null);   // last date with numbers
const DATA_START = [D0, ALLW[0]].filter(Boolean).sort()[0];
const DAILY_OK = f => !!D0 && (f>=D0 || !ALLW.some(x=>x<D0));   // daily data covers windows starting on f
const PARTIAL = new Set((D.weeks||[]).filter(w=>w.partial_through).map(w=>w.week));
const ALLWK = [...new Set([...ALLW, ...DAYS.map(monOf)])].sort();
const ALLM = [...new Set([...ALLW.map(MON_OF), ...DAYS.map(d=>d.slice(0,7))])].sort();
const soFar = to => (THRU ? to>=THRU && TODAY_PART : false) || (!THRU && PARTIAL.has(monOf(to)));
const weekPart = w => THRU ? addD(w,6)>THRU || (addD(w,6)===THRU && TODAY_PART) : PARTIAL.has(w);
const monthEnd = m => addD(m+'-01', new Date(Date.UTC(+m.slice(0,4), +m.slice(5,7), 0)).getUTCDate()-1);
const monthLabel = m => MONTHS[+m.slice(5)-1]+(m.slice(0,4)!==String(new Date().getFullYear())?' '+m.slice(0,4):'');
/* Window keys: "d:2026-11-26", "w:2026-11-23" (Monday), "m:2026-11", "r:2026-11-01_2026-11-15", "life". Built from the data, so new days show up on their own. */
const WINC = {};
function winFor(key){
  if(WINC[key]) return WINC[key];
  let w;
  if(key==='life') w={kind:'life',from:DATA_START,to:END,label:'Lifetime',tag:'GOAT',special:'Best overall',pack:'LIFETIME'};
  else if(key.startsWith('d:')){ const d=key.slice(2); w={kind:'day',from:d,to:d,label:fmtDay(d),tag:'POTD',special:'Player of the Day',pack:fmtD(d).toUpperCase()}; }
  else if(key.startsWith('m:')){ const m=key.slice(2), f=m+'-01';
    // calendar month from daily data; before daily data starts, the weeks whose Thursday falls in the month
    const wk=ALLW.filter(x=>MON_OF(x)===m), useDaily=DAILY_OK(f);
    w={kind:'month',from:useDaily||!wk.length?f:wk[0],to:useDaily||!wk.length?monthEnd(m):addD(wk[wk.length-1],6),label:monthLabel(m),tag:'POTM',special:'Player of the Month',pack:MONTHS[+m.slice(5)-1].toUpperCase()}; }
  else if(key.startsWith('r:')){ const [a,b]=key.slice(2).split('_'); w={kind:'range',from:a,to:b,label:a===b?fmtDay(a):`${fmtD(a)} to ${fmtD(b)}`,tag:'POTR',special:'Player of the Range',pack:'RANGE'}; }
  else { const d=key.slice(2), n=isoWeek(d); w={kind:'week',from:d,to:addD(d,6),label:'Week '+n,tag:'POTW',special:'Player of the Week',pack:'WEEK '+n}; }
  w.days=w.from&&w.to?span(w.from,w.to):0;
  return WINC[key]=w;
}
const WIN = new Proxy({}, {get:(_,k)=>winFor(k)});
const validKey = k => k==='life' || (/^d:/.test(k)&&DAYS.includes(k.slice(2))) || (/^w:/.test(k)&&ALLWK.includes(k.slice(2))) || (/^m:/.test(k)&&ALLM.includes(k.slice(2)))
  || (/^r:/.test(k) && (([a,b])=>isDate(a)&&isDate(b)&&a<=b)(k.slice(2).split('_')));
const DEFAULT = {day:'d:'+LAST_FULL, week:'w:'+LAST, month:'m:'+(THRU?THRU.slice(0,7):LAST?MON_OF(LAST):''), range:'r:'+(END?addD(END,-6):'')+'_'+END, life:'life'};
let period=DEFAULT.week, filter='all';
const K = () => winFor(period).kind;
const SHORT = () => WIN[period].days<=7 && K()!=='life';   // day or week sized window

/* ---------- ads by window ---------- */
function briefDate(t){
  if(t.started) return new Date(+t.started);
  const m=/_W(\d{1,2})_/.exec(t.name||'');
  if(m){ const y=new Date(+t.created||Date.now()).getUTCFullYear(), j4=new Date(Date.UTC(y,0,4)), d=(j4.getUTCDay()+6)%7;
    return new Date(j4.getTime()-d*864e5+(+m[1]-1)*7*864e5); }
  return t.created ? new Date(+t.created) : null;
}
function adFitsBrief(name,t){ const b=briefDate(t), f=firstSeen[name]; if(!b||!f) return true;
  return new Date(f+'T00:00:00Z').getTime() >= b.getTime()-3*864e5; }
const tasksByDct = {}, dctCount = {}; (D.tasks||[]).forEach(t=>{ if(!t.dct) return; dctCount[t.dct]=(dctCount[t.dct]||0)+1; if(!tasksByDct[t.dct]) tasksByDct[t.dct]=t; });
const firstSeen = {}, seen=(n,d)=>{ if(!firstSeen[n]||d<firstSeen[n]) firstSeen[n]=d; };
(D.ad_weekly||[]).forEach(r=>seen(r.ad,r.week));
DAYS.forEach(d=>DAILY.days[d].forEach(r=>seen(DAILY.ads[r[0]],d)));
/* DCT number from the ad name only. The old rule took any 1-3 digit number anywhere in the name, so "v1", "hook4",
   "BFCM#002" or a trybe hash got credited to ClickUp tasks DCT 1-4 (Santi, 2 Dec). data.json's dct used that same loose rule, so it is ignored. */
const dctOf = {};
const parseDct = n => { n=String(n); const m=n.match(/DCT\s*#?\s*(\d{1,4})/i)||n.match(/^\s*V(\d{1,4})_W\d/i)||n.match(/^\s*V(\d{3,4})(?![\d.])/i)||n.match(/^\s*Lumeo\s+(\d{2,4})\b/i)||n.match(/^\s*(?:batch\s*#?\s*|ad\s+)?(\d{1,4})(?!\d)/i); return m?Number(m[1]):''; };
/* Concept key: same grouping as build.py concept_key(). */
function conceptKey(name){
  const n=String(name||'').trim(); let m;
  if(SETCON[n]) return SETCON[n];   // the ad set carries the ClickUp name (V1300_W50_..., 2nd lander = same name ending in SL): credit_map.json set_concept
  if(/^(.*?)_Lumeo®.*trybe/.test(n)||n.includes('trybe=')) return 'Creator: '+n.split(/_Lumeo/)[0].trim();
  const pad=v=>String(+v).padStart(3,'0');
  if((m=n.match(/^SAN_W\d+_DCT(\d+)/))) return 'SAN-'+pad(m[1]);
  if((m=n.match(/^W\d+_DCT(\d+)/))) return '#'+(+m[1]);
  if((m=n.match(/CS-victor\s*\[DCT#?(\d+)/i))) return 'VS-'+pad(m[1]);
  if((m=n.match(/^Alex_DCT#?(\d+)/i))) return 'ALEX-'+pad(m[1]);
  if((m=n.match(/^BFCM#?(\d+)/i))) return 'BFCM-'+pad(m[1]);
  if((m=n.match(/^TEMPLATE#\s*(\((\d+)\))?/i))) return 'TEMPLATE#'+(m[2]?' ('+m[2]+')':'');
  if((m=n.match(/^JKX\s*(\d+)/i))) return 'JKX-'+(+m[1]);
  if(/^SANTI?V?\d/i.test(n)) return 'SANTI';
  // ClickUp task names used as ad names (Santi, 6 Dec): V1300_W50_..., V1300 - SL. Same rule as lumeo-ads-lab-log build.py concept_key.
  if((m=n.match(/^V(\d{1,4})_W\d/)||n.match(/^V(\d{3,4})(?![\d.])/))) return '#'+(+m[1]);
  if((m=n.match(/^S(\d{1,4})_W\d/))) return 'VS-'+pad(m[1]);
  if((m=n.match(/DCT\s*#?\s*(\d{1,4})/i))) return '#'+(+m[1]);
  if((m=n.match(/^(?:ad|lumeos?#?|batch#?)\s*(\d{1,4})/i))) return '#'+(+m[1]);
  if((m=n.match(/^(\d{1,4})(?!\d)/))) return '#'+(+m[1]);
  let b=n.replace(/\s*-\s*Copy.*$/,'').replace(/\s*\(\d+\)$/,'').replace(/[\s_-]*(v|h)\d+\w*$/i,'').trim();
  return b||n;
}
/* Monday-week spend and revenue for every concept and for the whole account, using everything up to date `to`.
   Daily data where it exists, weekly rows before it. n = days of the week that have passed, so a week in progress
   is compared on spend per day. */
const SER = {};
function seriesTo(to){
  if(SER[to]) return SER[to];
  const pool={}, con={}, add=(o,wk,s,r,n)=>{ const x=o[wk]||(o[wk]={s:0,r:0,n}); x.s+=s; x.r+=r; };
  const nOf=wk=>span(wk,[addD(wk,6),to,THRU||to].sort()[0]);
  (D.weeks||[]).forEach(x=>{ if(D0&&addD(x.week,6)>=D0) return; if(x.week>to) return; add(pool,x.week,x.spend,x.revenue,7); });
  (D.ad_weekly||[]).forEach(r=>{ if(D0&&addD(r.week,6)>=D0) return; if(r.week>to) return; const k=conceptKey(r.ad); add(con[k]||(con[k]={}),r.week,r.spend,r.revenue,7); });
  DAYS.forEach(d=>{ if(d>to) return; const wk=monOf(d), n=nOf(wk);
    DAILY.days[d].forEach(r=>{ const k=conceptKey(DAILY.ads[r[0]]); add(pool,wk,r[1],r[2],n); add(con[k]||(con[k]={}),wk,r[1],r[2],n); }); });
  return SER[to]={pool,con};
}
/* build.py verdict(), for the weeks that overlap the window. Share = concept spend / account spend that week.
   Ref budget = account spend the week before the concept launched. Breakthrough = a week at 10%+ share and 1.1+ ROAS
   where the account spends 10%+ more than the ref week and the concept spends more than in its launch week.
   Spend winner = 10%+ share without that. KPI winner = under the line at 1.1+ ROAS with 3+ purchases. Loser = the rest. */
function idgaf(key, w, tot){
  const info={peak:0, bt:null, shareWeeks:0};
  if(tot.s < IDG.MIN_TEST) return ['Too early',info];
  const {pool,con}=seriesTo(w.to), cw=con[key]||{}, wks=Object.keys(cw).sort();
  if(!wks.length) return ['Loser',info];
  const lw=wks[0], l=cw[lw], lRate=l.s/l.n, prev=pool[addD(lw,-7)], hasPrev=!!prev&&prev.s>0;
  const ref = hasPrev ? prev.s/prev.n : (pool[lw]?pool[lw].s/pool[lw].n:0);
  const a=monOf(w.from), b=monOf(w.to);
  wks.forEach(wk=>{
    if(wk<a||wk>b) return;
    const c=cw[wk], p=pool[wk]; if(!p||p.s<=0||c.s<IDG.MIN_WEEK*c.n/7) return;
    const sh=c.s/p.s; if(sh>info.peak) info.peak=sh;
    if(sh<IDG.SHARE) return;
    info.shareWeeks++;
    const ok = hasPrev ? (wk===lw || c.s/c.n>lRate) : (wk>lw && c.s/c.n>lRate);
    if(ok && c.r/c.s>=IDG.BAR && ref>0 && p.s/p.n>=ref*(1+IDG.GROWTH) && !info.bt) info.bt=wk;
  });
  if(info.bt) return ['Breakthrough',info];
  if(info.shareWeeks) return ['Spend Winner',info];
  if(tot.s && tot.r/tot.s>=IDG.BAR && tot.p>=IDG.KPI_MIN_PUR) return ['KPI Winner',info];
  return ['Loser',info];
}
/* Meta rows for a window: daily.json when it covers the window, otherwise the weekly rows in data.json. */
function rowsFor(w){
  if(DAILY_OK(w.from)){ const out=[];
    DAYS.forEach(d=>{ if(d<w.from||d>w.to) return; DAILY.days[d].forEach(r=>{ const ad=DAILY.ads[r[0]]; out.push({ad,dct:dctOf[ad]||parseDct(ad),spend:r[1],revenue:r[2],purchases:r[3],imp:r[4],v3:r[5],tp:r[6]}); }); });
    return {rows:out,src:'daily'}; }
  return {rows:(D.ad_weekly||[]).filter(r=>r.week>=w.from&&r.week<=w.to).map(r=>({...r,dct:parseDct(r.ad)})),src:'weekly'};
}
/* Who made an ad. Any ad whose DCT has a ClickUp task takes CS / Editor from that task. Picks fill whatever the task leaves empty.
   A DCT number shared by two or more ClickUp tasks is ambiguous, so it is skipped.
   DCT numbers under TRACK_FROM were reused (old ads 1..765 vs new briefs), so an ad only counts for the task
   when it first spent on or after the brief date minus 3 days (brief date = Started, else the name's W-week Monday, else Created). */
function seriesOwner(n){ n=String(n||'');
  if(/^\s*(SAN_|SANTI|S_DCT)/i.test(n)) return 'santi'; if(/^\s*ALEX_/i.test(n)) return 'alex';
  const m=n.match(/CS-([a-z]+)/i); if(m) return m[1].toLowerCase(); if(/^\s*JKX/i.test(n)) return 'joel';
  return ''; }
const isCreator = n => /_Lumeo®.*trybe|trybe=/.test(String(n||''));
function creditFor(name, dct){
  // Creator ads (Santi, 22 Dec): nobody on the team gets them. They show as "Creator ad" and count as done.
  if(isCreator(name)) return {task:null, cs:null, ed:null, creator:true, csFrom:null, edFrom:null, src:'Creator ad', unmatched:false};
  if(SETDCT[name]) dct = SETDCT[name];   // the ad set's DCT tag beats a number guessed from the ad name
  const t0 = dct ? tasksByDct[dct] : null;
  const pk = pickFor(name);
  const tcs = t0 ? personId(t0.cs) : null, ted = t0 ? personId(t0.editor) : null;
  // Alex_DCT#009, CS-victor [DCT#011], SAN_W38_DCT020 use their owner's own numbering, so they never take another CS's task with that number.
  const ow = seriesOwner(name), owOk = !t0 || !ow || ow===String(t0.cs||'').toLowerCase();
  const alexOwn = /^\s*Alex_/i.test(name) && tcs!=='Alex';   // Alex's own numbers (Alex_DCT#017) collide with old tasks
  const t = !alexOwn && t0 && owOk && (dctCount[dct]||0) < 2 && (dct>=TRACK_FROM || tcs || ted) && (dct>=TRACK_FROM || adFitsBrief(name,t0)) ? t0 : null;
  // Order: ClickUp task, then a saved pick, then the CS- / ED- part of the ad set name (credit_map.json set_credit),
  // then column F of the growth guide sheet (credit_map.json guide_credit; Joel, 4 Dec).
  const sc = SETCRED[name]||[], gg = GUIDE[name]||[];
  const pcs = pk ? real(personId(pk.cs)) : null, ped = pk ? (/^none$/i.test(pk.ed||'') ? 'none' : real(personId(pk.ed))) : null;   // 'none' = no editor, picked on purpose
  const scs = real(personId(sc[0])), sed = real(personId(sc[1]));
  const gcs = real(personId(gg[0])), ged = real(personId(gg[1]));
  // The ClickUp task the credit list matched by the ad's own DCT (credit_map.json clickup_credit, brief date checked), when the
  // ad set's DCT tag pointed somewhere else (e.g. ad "478" running in ad set [DCT#570SL]).
  const cc = t ? [] : (CUC[name]||[]), ccs = real(personId(cc[0])), ced = real(personId(cc[1]));
  const kcs = real(t && tcs) || ccs, ked = real(t && ted) || ced;
  const cs = kcs || pcs || scs || gcs; let ed = ked || ped || sed || ged;
  const cped = ed ? null : real(personId(COPY[name]));   // editor picked by hand on another ad set of the same brief (credit_map.json copy_credit)
  ed = ed || cped;
  const from = (c,p,x,g)=> c ? 'ClickUp' : p ? 'pick' : x ? 'ad set' : g ? 'growth guide' : null;
  let edFrom = from(ked,ped,sed,ged) || (cped ? 'same brief' : null);
  // Statics (Santi, 15 Dec): the CS who briefed a static also made it, always. Statics come from credit_map.json `static`.
  const isStatic = STATIC.has(name) || (t && /^S\d{1,4}_W\d|_F-(static|image|carousel|meme|comic|\d+-panel)/i.test(t.name||''));
  if(isStatic && cs){ ed = cs; edFrom = 'static (CS made it)'; }
  return {task:t||null, cs, ed, csFrom: from(kcs,pcs,scs,gcs), edFrom,
    src: t ? 'ClickUp' : pk ? 'Saved pick' : (scs||sed) ? 'Ad set name' : (gcs||ged) ? 'Growth guide' : null, unmatched: dct>=TRACK_FROM && !t};
}
/* Ads live = ads switched on in Meta right now (effective status ACTIVE), whether or not they spent.
   media.json `active` = how many ACTIVE ads in the VFO account carry that name, written every morning by the Make previews scenario.
   Until that field shows up, an ad counts as live if it spent on the last full day. */
const HAS_STATUS = Object.values(MEDIA).some(m=>m && m.active!=null);
const LIVE = (()=>{ const out=[];
  if(HAS_STATUS) Object.entries(MEDIA).forEach(([name,m])=>{ if(m&&m.active>0) out.push({name, n:+m.active}); });
  else if(LAST_FULL&&DAILY) [...new Set((DAILY.days[LAST_FULL]||[]).filter(r=>r[1]>0).map(r=>DAILY.ads[r[0]]))].forEach(name=>out.push({name,n:1}));
  out.forEach(a=>Object.assign(a, creditFor(a.name, dctOf[a.name]||parseDct(a.name))));
  return {list:out, n:out.reduce((t,a)=>t+a.n,0)}; })();
const liveOf = (id,role) => LIVE.list.filter(a=>(role==='CS'?a.cs:a.ed)===id).reduce((t,a)=>t+a.n,0);
const cache = {};
function adsFor(p){
  if(cache[p]) return cache[p];
  const w=WIN[p], {rows,src}=rowsFor(w), m={};
  rows.forEach(r=>{
    const a=m[r.ad]||(m[r.ad]={name:r.ad,dct:r.dct,s:0,rev:0,p:0,imp:0,v3:0,tp:0});
    a.s+=r.spend; a.rev+=r.revenue; a.p+=r.purchases; a.imp+=r.imp; a.v3+=r.v3; a.tp+=r.tp; });
  const early=addD(w.to,-6);
  const list=Object.values(m).map(a=>({...a, r:a.s?a.rev/a.s:0, h:a.imp?100*a.v3/a.imp:0, hd:a.v3?100*a.tp/a.v3:0, video:a.v3>0}));
  const tot=list.reduce((t,a)=>t+a.s,0), bar=KPI_ROAS, CT={};
  list.forEach(a=>{ a.concept=conceptKey(a.name); const c=CT[a.concept]||(CT[a.concept]={s:0,r:0,p:0}); c.s+=a.s; c.r+=a.rev; c.p+=a.p; });
  const CV={}; Object.keys(CT).forEach(k=>CV[k]=idgaf(k,w,CT[k]));
  list.forEach(a=>{
    const fresh = firstSeen[a.name]>=early && firstSeen[a.name]>DATA_START;
    const [v,info]=CV[a.concept];
    a.v = v==='Loser' && fresh && a.s < EARLY_SHARE*tot ? 'Too early' : v;
    a.vauto = a.v;
    const mv = PS.verdict(PICKS, a.name);   // a verdict set by hand (credit list or this page) wins everywhere, ratings too
    if(mv){ a.v = mv; a.vman = true; }
    a.vinfo = info;
    a.share = tot ? a.s/tot : 0;
    a.prof = a.r>=bar;
    Object.assign(a, creditFor(a.name, a.dct));
  });
  list.sort((x,y)=>y.s-x.s);
  const all=list.slice(0,TOP_N[w.kind]||9);   // only the top N ads by spend are analysed and shown
  return cache[p]={list:all,full:list,tot,bar,src};
}
const W = () => adsFor(period);
const VCLS = {'Breakthrough':'bt','Spend Winner':'spend','KPI Winner':'kpi','Loser':'lose','Too early':'early'};
const isFlag = a => ['Breakthrough','Spend Winner','KPI Winner'].includes(a.v);
const attributedAd = a => !!(a.cs||a.ed);
const fullCredit = a => a.creator || !!(a.cs&&a.ed);


function renderWinners(){
  const {list,full,tot,bar}=W(), N=TOP_N[K()]||9;
  const done=list.filter(fullCredit).length;
  $('#pickCount').textContent=`${done} of ${list.length} ads fully credited`;
  $('#pickBar').style.width=list.length?(100*done/list.length)+'%':'0';
  $('#flowPicks').textContent=`${done} of ${list.length} top ads credited`;
  const n=v=>list.filter(a=>a.v===v).length;
  $('#winTitle').textContent=`Top ${N} ads by spend`;
  $('#acctLive').textContent=LIVE.n.toLocaleString();
  $('#acctLiveNote').textContent=HAS_STATUS?'switched on in Meta right now, spending or not':`ads that spent on ${fmtDay(LAST_FULL)} (on/off status not loaded yet)`;
  $('#acctSpend').textContent='$'+Math.round(tot).toLocaleString();
  $('#acctSpendNote').textContent=`all Meta spend, ${WIN[period].label}${soFar(WIN[period].to)?' (so far)':''}`;
  $('#winSub').textContent=`${WIN[period].label}: ${money(tot)} spent across ${full.length} ads. Showing the top ${list.length} by spend. IDGAF rules: KPI ${bar.toFixed(1)} ROAS, share line 10% of weekly account spend`+
    `. In the top ${list.length}: ${n('Breakthrough')} Breakthrough, ${n('Spend Winner')} Spend Winner, ${n('KPI Winner')} KPI Winner, ${n('Too early')} too early.`;
  const sel=(a,role,opts,cur)=>{ const all=[...opts, ...(role==='ED'?['none']:[])]; if(cur&&!all.includes(cur)) all.push(cur);
    return `<label class="pk"><span>${role}</span><select data-ad="${esc(a.name)}" data-role="${role}"><option value="">Pick…</option>${all.map(o=>`<option value="${esc(o)}"${o===cur?' selected':''}>${o==='none'?'No editor':esc(o)}</option>`).join('')}<option value="__other">Other (type a name)…</option></select></label>`; };
  const vsel=a=>`<select class="pill vsel ${VCLS[a.v]}" data-vad="${esc(a.name)}" title="Set the verdict by hand for everyone">${['',...PS.VERDICTS].map(x=>`<option value="${esc(x)}"${(x===''&&!a.vman)||(a.vman&&x===a.v)?' selected':''}>${x===''?(a.vman?'Back to auto ('+esc(a.vauto)+')':esc(a.vauto)):esc(x)}</option>`).join('')}</select>`;
  $('#wgrid').innerHTML = list.length ? list.map((a,i)=>{
    const type=vsel(a)+(a.vman?'<span class="pill">by hand</span>':'')+(a.v!=='Too early'?`<span class="pill ${a.prof?'prof':'unprof'}">${a.prof?'Profitable':'Unprofitable'}</span>`:'');
    const edFixed = a.edFrom==='ClickUp' || /^static/.test(a.edFrom||''), fixed = a.csFrom==='ClickUp' && edFixed;
    const csPart = a.csFrom==='ClickUp' ? `<span>CS ${esc(a.cs)}</span>` : sel(a,'CS',CS_OPTS,a.cs);
    const edPart = edFixed ? `<span title="${a.edFrom==='ClickUp'?'From ClickUp':'Static: the CS who briefed it made it'}">ED ${esc(a.ed)}</span>` : sel(a,'ED',ED_OPTS,a.ed);
    const who = a.creator ? `<div class="owner picker"><span>Creator ad</span></div><div class="who">Made by a creator, so nobody on the team is credited.</div>` : `<div class="owner picker">${csPart}${edPart}</div>`+
      (a.task ? `<div class="who">From ClickUp: <a href="${esc(a.task.url)}" target="_blank" rel="noopener">${esc(a.task.name)}</a>${fixed?'':'. Pick whoever ClickUp is missing.'}</div>`
      : `<div class="who">${a.unmatched?`DCT ${a.dct} has no ClickUp task. `:a.dct?`No ClickUp task for DCT # ${a.dct}. `:'No DCT number in the ad name. '}${a.cs&&a.ed?'Credit saved for everyone.':'Pick who made it. It saves for everyone.'}</div>`);
    const h=a.h>1?`<span>${a.h.toFixed(0)}%<em>hook</em></span>`:'';
    const md=mediaFor(a.name), href=md.preview;
    const playable=md.video||md.embed||md.thumb;
    const th=`<${playable?`button type="button" data-play="${esc(a.name)}" title="${md.video||md.embed?'Play the ad':'View the ad'}"`:href?`a href="${esc(href)}" target="_blank" rel="noopener" title="Open the ad preview"`:'div'} class="th${md.thumb?'':' blank'}"${md.thumb?` style="background-image:url('${esc(md.thumb)}')"`:''}>${md.thumb?'':`<b>${a.dct?'DCT '+a.dct:esc(a.name.slice(0,12))}</b>`}${a.video||md.video||md.embed?'<i class="play">▶</i>':''}<span>#${i+1}</span></${playable?'button':href?'a':'div'}>`;
    return `<div class="ad ${fullCredit(a)?'ok':''}">${th}<div class="body">
      <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">${type}<span class="pill">${a.video?'Video':'Static'}</span></div>
      <div class="nm">${href?`<a href="${esc(href)}" target="_blank" rel="noopener">${esc(a.name)}</a>`:esc(a.name)}</div>
      <div class="mx"><span>${a.r.toFixed(2)}<em>ROAS</em></span><span>${money(a.s)}<em>spend</em></span><span>${a.p}<em>purch</em></span>${h}</div>
      ${who}</div></div>`; }).join('') : '<p class="note">Nothing here for this period.</p>';
}
/* Plays the ad on the page: the video when Meta gave one, otherwise the full-size image. */
const player=$('#player'), pbox=$('#pbox');
function closePlayer(){ pbox.innerHTML=''; player.hidden=true; document.body.style.overflow=''; }
$('#wgrid').addEventListener('click',e=>{
  const b=e.target.closest('[data-play]'); if(!b) return;
  const name=b.dataset.play, md=mediaFor(name);
  pbox.innerHTML=(md.video?`<video src="${esc(md.video)}" ${md.thumb?`poster="${esc(md.thumb)}"`:''} controls autoplay playsinline></video>`:md.embed?`<iframe src="${esc(md.embed)}" title="Ad preview" scrolling="no" allow="autoplay; encrypted-media"></iframe>`:`<img src="${esc(md.thumb)}" alt="">`)+
    `<div class="pcap"><b>${esc(name)}</b>${md.preview?` · <a href="${esc(md.preview)}" target="_blank" rel="noopener">Open in Meta</a>`:''}</div>`;
  const v=pbox.querySelector('video'); if(v) v.addEventListener('error',()=>{ if(md.preview) pbox.querySelector('.pcap').insertAdjacentHTML('beforeend',' · This video link expired. It refreshes daily at 6:00.'); });
  player.hidden=false; document.body.style.overflow='hidden';
});
$('#pclose').addEventListener('click',closePlayer);
player.addEventListener('click',e=>{ if(e.target===player) closePlayer(); });
document.addEventListener('keydown',e=>{ if(e.key==='Escape'&&!player.hidden) closePlayer(); });
const resetCaches=()=>{ Object.keys(cache).forEach(k=>delete cache[k]); Object.keys(TEAMC).forEach(k=>delete TEAMC[k]); };
let saveQ=Promise.resolve();
/* Saves through pickstore.js: team names, any typed name, "No editor" and hand-set verdicts all save for everyone. */
function savePick(kind, key, f, value, what){
  const prev=PICKS;
  PICKS=PS.local(PICKS, kind, key, f, value); resetCaches(); renderAll();
  toast(`Saving ${what}…`);
  saveQ=saveQ.then(async()=>{
    const res = kind==='v' ? await PS.setVerdict(SERVER,key,value) : await PS.setField(SERVER,key,f,value);   // from the server copy, not the optimistic one
    if(res.picks) SERVER = res.picks;
    if(res.ok){ PICKS = res.picks || PS.local(PICKS,kind,key,f,value); resetCaches(); renderAll();
      toast(`Saved for everyone: ${what} · ${kind==='v'?(value||'back to auto'):(f==='cs'?'CS ':'ED ')+(value==='none'?'no editor':value||'–')}`); return; }
    PICKS = SERVER; resetCaches(); renderAll();
    toast(`NOT saved: ${what}. ${res.error} Try again in a minute.`);
  });
}
$('#wgrid').addEventListener('change',e=>{
  const el=e.target;
  if(el.matches('select[data-vad]')){ savePick('v', el.dataset.vad, null, el.value, el.dataset.vad); return; }
  if(!el.matches('select[data-ad]')) return;
  const ad=el.dataset.ad, f=el.dataset.role==='CS'?'cs':'ed';
  if(el.value==='__other'){
    const inp=Object.assign(document.createElement('input'),{type:'text',placeholder:'Type a name, Enter',className:'other'});
    inp.dataset.ad=ad; inp.dataset.f=f; el.replaceWith(inp); inp.focus(); return; }
  savePick('f', keyOf(ad), f, el.value, ad);
});
$('#wgrid').addEventListener('keydown',e=>{
  const el=e.target; if(!el.matches('input.other')) return;
  if(e.key==='Escape'){ renderAll(); return; }
  if(e.key!=='Enter') return;
  const v=el.value.trim(); if(!v){ renderAll(); return; }
  const known=[...CS_OPTS,...ED_OPTS].find(x=>x.toLowerCase()===v.toLowerCase()||(x==='Daly'&&/^dalydee$/i.test(v)));
  el.disabled=true; savePick('f', keyOf(el.dataset.ad), el.dataset.f, known||v, el.dataset.ad);
});

/* ---------- production (ClickUp tasks) ---------- */
const ts = v => v ? new Date(isNaN(+v)?v:+v) : null;
function windowRange(){ const w=WIN[period]; if(!w.from) return [0,0];
  const a=new Date(w.from+'T00:00:00Z'), b=new Date(addD(w.to,1)+'T00:00:00Z');
  return K()==='life'?[new Date(0),b]:[a,b]; }
function prod(){
  const [a,b]=windowRange(), inW=d=>d&&d>=a&&d<b, E={}, C={};
  (D.tasks||[]).forEach(t=>{
    const cs=personId(t.cs), ed=personId(t.editor), fin=ts(t.final)||ts(t.launched), st=ts(t.started)||ts(t.created);
    if(cs){ const c=C[cs]||(C[cs]={briefs:0,shipped:0,open:0,tl:[]}); if(inW(ts(t.created))) c.briefs++; const la=ts(t.launched), cr=ts(t.created);
      if(inW(la)){ c.shipped++; if(cr&&la>cr) c.tl.push((la-cr)/864e5); } if(!t.launched) c.open++; }
    if(ed){ const e=E[ed]||(E[ed]={delivered:0,days:[],rv:[],open:0}); const fd=ts(t.first_draft);
      if(inW(fin)){ e.delivered++; if(st) e.days.push((fin-st)/864e5); if(fd&&fin>=fd) e.rv.push((fin-fd)/864e5); } if(!fin) e.open++; }
  });
  const avg=l=>l.length?l.reduce((x,y)=>x+y,0)/l.length:null;
  Object.values(E).forEach(e=>{ e.fin=avg(e.days); e.rev=avg(e.rv); });
  Object.values(C).forEach(c=>{ c.ttl=avg(c.tl); });
  return {E,C};
}
function renderProd(){
  const {E,C}=prod();
  $('#prodNote').textContent=`From the Creative Forge list in ClickUp (${(D.tasks||[]).length} tasks). Delivered = Final date in the window. Shipped = Launched date in the window. If ClickUp has no date, it is the day the task reached that stage.`;
  $('#edT').innerHTML='<tr><th>Editor</th><th class="n">Delivered</th><th class="n">Days to final</th><th class="n">Open</th></tr>'+
    PEOPLE.filter(p=>p.role==='ED').map(p=>{const v=E[p.id]||{};return `<tr><td>${p.id}</td><td class="n"><b>${v.delivered||0}</b></td><td class="n">${v.fin!=null?v.fin.toFixed(1):'–'}</td><td class="n">${v.open||0}</td></tr>`}).join('');
  $('#csT').innerHTML='<tr><th>Strategist</th><th class="n">Briefs</th><th class="n">Shipped</th><th class="n">Open</th></tr>'+
    PEOPLE.filter(p=>p.role==='CS').map(p=>{const v=C[p.id]||{};return `<tr><td>${p.id}</td><td class="n"><b>${v.briefs||0}</b></td><td class="n">${v.shipped||0}</td><td class="n">${v.open||0}</td></tr>`}).join('');
}

/* ---------- cards ---------- */
const attributed = (id,role) => W().list.filter(a=>(role==='CS'?a.cs:a.ed)===id);
const attributedAll = (id,role) => W().full.filter(a=>(role==='CS'?a.cs:a.ed)===id);   // every credited ad in the window, not only the top N
const wavg=(l,f,w)=>{let s=0,t=0;l.forEach(a=>{const v=f(a),x=w(a);if(v!=null){s+=v*x;t+=x;}});return t?s/t:null;};
/* Card stats show real numbers. Each Meta stat also gets a 60-95 score against the best person on the whole team in this
   window (best = 95, zero = 60; briefs and deliveries count against a best of at least 3), so ratings stay fair while most ads are still uncredited. A stat nobody in the role has
   scored yet has no score and is left out of the rating. ROAS is scored against the account's ROAS in the window (account
   level = 72) from $1K of credited spend. Which stats count, and how much, is WT below. S entries: [label, score, description, side, shown value]. */
const PROF_FLOOR=0.8, ROAS_MIN_SPEND=1000;
const profShare = roas => clamp((roas-PROF_FLOOR)/(KPI_ROAS-PROF_FLOOR),0,1);   // 1.1+ = all of it, 0.95 = half, 0.8 or less = none (Santi, 31 Dec)
/* Days this person has been running ads inside the window: from their first credited ad (or the window start, if later) to the
   last day with numbers. At least 7 days (or the whole window, if shorter), so one big first day can't top the team. */
function activeDays(p){
  const w=WIN[period], end=[w.to,END].filter(Boolean).sort()[0], span=(a,b)=>Math.round((new Date(b)-new Date(a))/864e5)+1;
  const first=adsFor('life').full.filter(a=>a.s>0&&(p.role==='CS'?a.cs:a.ed)===p.id).map(a=>firstSeen[a.name]).filter(Boolean).sort()[0];
  const all=Math.max(1,span(w.from,end));
  return first&&first>w.from ? Math.min(all,Math.max(7,span(first,end))) : all;
}
function rawFor(p){
  const mine=attributed(p.id,p.role), {tot}=W(), P=prod();
  const spend=mine.reduce((t,a)=>t+a.s,0), rev=mine.reduce((t,a)=>t+a.rev,0);
  const every=attributedAll(p.id,p.role), spendAll=every.reduce((t,a)=>t+a.s,0);
  const v=p.role==='ED'?P.E[p.id]:P.C[p.id];
  // Santi, 2 Dec: winners, breakthroughs and hit rate count over every credited ad in the window (by concept), not only the top N.
  // 15 Dec: a verdict set by hand counts in a window only when the concept spent $100+ in it (an old breakthrough that spent $1
  // this week is not this week's win).
  const revAll=every.reduce((t,a)=>t+a.rev,0), cv={};
  every.forEach(a=>{ const c=cv[a.concept]||(cv[a.concept]={v:a.v,s:0,man:false}); if(a.vman&&!c.man){ c.v=a.v; c.man=true; } if(a.v==='Too early'&&!a.vman) return; c.s+=a.s; });
  const tested=Object.values(cv).filter(c=>c.v!=='Too early'&&c.s>=IDG.MIN_TEST), wins=tested.filter(c=>['Breakthrough','Spend Winner','KPI Winner'].includes(c.v));
  // Profitable spend: each concept's spend (their credited ads, $100+ in the window) times profShare of its ROAS.
  const pc={}; every.forEach(a=>{ const c=pc[a.concept]||(pc[a.concept]={s:0,r:0}); c.s+=a.s; c.r+=a.rev; });
  const prof=Object.values(pc).filter(c=>c.s>=IDG.MIN_TEST).reduce((t,c)=>t+c.s*profShare(c.r/c.s),0), days=activeDays(p);
  const nOf=v=>tested.filter(c=>c.v===v).length;
  return {mine, spend, rev, prodN: v?(p.role==='ED'?v.delivered:v.briefs):null,
    nAll: every.length, live: liveOf(p.id,p.role), spendAll, revAll, prof, days, spendDay: spendAll/days, profDay: prof/days,
    share: tot?100*spendAll/tot:0, roas: spendAll?revAll/spendAll:null,
    nTested: tested.length, nWins: wins.length, hit: tested.length?wins.length/tested.length:null,
    nBT: nOf('Breakthrough'), nSW: nOf('Spend Winner'), nKPI: nOf('KPI Winner')};
}
const TEAMC={};
function teamMax(role){
  const key=period+'|'+role; if(TEAMC[key]) return TEAMC[key];
  // Santi, 2 Dec: Meta stats compare against the whole team (editors and CS together); briefs / deliveries stay per role.
  const rs=PEOPLE.map(rawFor), rr=PEOPLE.filter(p=>p.role===role).map(rawFor), mx=f=>Math.max(0,...rs.map(f).filter(x=>x!=null));
  return TEAMC[key]={prodN:Math.max(3,...rr.map(r=>r.prodN).filter(x=>x!=null)), hit:mx(r=>r.hit),   // 1 brief out of a best of 1 should not read as a 95
     live:mx(r=>r.live), spendDay:mx(r=>r.spendDay), profDay:mx(r=>r.profDay), nBT:mx(r=>r.nBT), nSW:mx(r=>r.nSW), nKPI:mx(r=>r.nKPI)};
}
const rel=(v,max)=>max>0&&v!=null?Math.round(60+35*v/max):null;
function statsFor(p){
  const R=rawFor(p), {mine,spend}=R, {tot,list}=W(), P=prod(), M=teamMax(p.role);
  const acct=list.length?list.reduce((t,a)=>t+a.rev,0)/Math.max(1,list.reduce((t,a)=>t+a.s,0)):null;
  const vids=mine.filter(a=>a.video&&a.h>1);
  const hook=wavg(vids,a=>a.h,a=>a.s), hold=wavg(vids,a=>a.hd>0?a.hd:null,a=>a.s);
  const has=mine.length>0||list.some(attributedAd);
  const S=[];
  const noAttr=has?'no ads credited to them in the top '+list.length:'no ads credited yet';
  const pct=v=>v.toFixed(v>=10||v===0?0:1)+'%';
  const shown=', shown only, adds no points';
  // Joel, 30 Nov: ads live and $ spent lead the card; ClickUp briefs / deliveries move to the back.
  const anyCredit=R.nAll>0||W().full.some(attributedAd), noCredit=anyCredit?'no ads credited to them in this window':'no ads credited yet';
  S.push(['LIVE', rel(R.live,M.live), `${R.live} of their ads live in the account right now${HAS_STATUS?' (switched on, spending or not)':''}`,'front', String(R.live)]);
  S.push(['SPENT', anyCredit?rel(R.spendDay,M.spendDay):null, anyCredit?`${money(R.spendAll)} on ${R.nAll} credited ad${R.nAll===1?'':'s'}, ${pct(R.share)} of ${money(tot)} account spend. ${money(R.spendDay)} a day over ${R.days} day${R.days===1?'':'s'}`:noCredit,'front', anyCredit?money(R.spendAll):null]);
  S.push(['PROF', anyCredit?rel(R.profDay,M.profDay):null, anyCredit?`${money(R.prof)} profitable spend, ${money(R.profDay)} a day (concepts at ${KPI_ROAS.toFixed(1)}+ ROAS count in full, down to zero at ${PROF_FLOOR})`:noCredit,'back', anyCredit?money(R.prof):null]);
  S.push(['BRK', anyCredit?rel(R.nBT,M.nBT):null, anyCredit?`${R.nBT} breakthrough${R.nBT===1?'':'s'}: 10%+ of weekly spend at ${KPI_ROAS.toFixed(1)}+ ROAS while the account budget grew 10%+`+shown:noCredit,'front', anyCredit?String(R.nBT):null]);
  S.push(['SPND', anyCredit?rel(R.nSW,M.nSW):null, anyCredit?`${R.nSW} spend winner${R.nSW===1?'':'s'}: 10%+ of weekly spend, budget not growing on it`+shown:noCredit,'front', anyCredit?String(R.nSW):null]);
  S.push(['KPI', anyCredit?rel(R.nKPI,M.nKPI):null, anyCredit?`${R.nKPI} KPI winner${R.nKPI===1?'':'s'}: under the 10% line at ${KPI_ROAS.toFixed(1)}+ ROAS (3+ purchases)`+shown:noCredit,'front', anyCredit?String(R.nKPI):null]);
  const acctAll=tot?W().full.reduce((t,a)=>t+a.rev,0)/tot:null;
  S.push(['ROAS', !anyCredit||!acctAll?null:R.spendAll<ROAS_MIN_SPEND?60:clamp(Math.round(72+60*(R.roas-acctAll)),50,95), R.roas!=null?`${R.roas.toFixed(2)} blended ROAS on all ${R.nAll} credited ads, ${money(R.spendAll)} (account: ${acctAll?acctAll.toFixed(2):'–'})${R.spendAll<ROAS_MIN_SPEND?`. Scores from $${ROAS_MIN_SPEND/1000}K of spend`:''}`:noCredit,'front', R.roas!=null?R.roas.toFixed(2):null]);
  S.push(['HIT', R.hit!=null&&M.hit>0?rel(R.hit,M.hit):null, R.nTested?`${R.nWins} of ${R.nTested} credited concepts ($100+) won (breakthrough, spend or KPI winner)`+shown:noCredit,'back', R.nTested?`${Math.round(100*R.hit)}%`:null]);
  // back of the card: softer metrics
  if(p.role==='ED') S.push(['DLV', rel(R.prodN,M.prodN), R.prodN!=null?`${R.prodN} ads delivered (Final date in the window, ClickUp)`:'no ClickUp tasks yet','back', R.prodN!=null?String(R.prodN):null]);
  else S.push(['BRF', rel(R.prodN,M.prodN), R.prodN!=null?`${R.prodN} briefs created in ClickUp`:'no ClickUp tasks yet','back', R.prodN!=null?String(R.prodN):null]);
  S.push(['HOOK', hook!=null?clamp(Math.round(30+1.15*hook),35,99):null, hook!=null?'3s views / impressions on their videos':'no credited videos','back', hook!=null?hook.toFixed(0)+'%':null]);
  S.push(['HOLD', hold!=null?clamp(Math.round(40+2*hold),35,99):null, hold!=null?'thruplays / 3s views on their videos':'no credited videos','back', hold!=null?hold.toFixed(0)+'%':null]);
  if(p.role==='ED'){ const v=P.E[p.id]||{};
    S.push(['DAYS', v.fin!=null?clamp(Math.round(99-5*v.fin),40,95):null, v.fin!=null?'average days from start to Final':'no Final dates yet','back', v.fin!=null?v.fin.toFixed(1)+'d':null]);
    S.push(['REV', v.rev!=null?clamp(Math.round(95-6*v.rev),40,95):null, v.rev!=null?'average days from first draft to Final (revision time)':'no first draft dates yet','back', v.rev!=null?v.rev.toFixed(1)+'d':null]);
    S.push(['OPEN', null, 'tasks without a Final date','back', String(v.open||0)]);
  } else { const v=P.C[p.id]||{};
    S.push(['SHIP', v.briefs?clamp(Math.round(40+0.55*(100*v.shipped/v.briefs)),35,99):null, v.briefs?`${v.shipped} launched against ${v.briefs} briefed in the window`:'no briefs in the window','back', v.briefs?`${v.shipped}/${v.briefs}`:null]);
    S.push(['DAYS', v.ttl!=null?clamp(Math.round(99-3*v.ttl),40,95):null, v.ttl!=null?'average days from brief to launch':'no launches yet','back', v.ttl!=null?v.ttl.toFixed(1)+'d':null]);
    S.push(['OPEN', null, 'briefs not launched yet','back', String(v.open||0)]);
  }
  return {S,mine};
}
/* Rating = weighted average (Santi, 31 Dec, replaces the 2 Dec weights): profitable spend and ROAS weigh most, then total spend,
   then ads live. Both spend stats are per day since the person's first ad. Breakthroughs, winners and hit rate stay on the
   card but add no points, because their spend already counts and a winner label would count it twice. */
const WT={PROF:4, ROAS:4, SPENT:2, LIVE:1};
const baseOvr=p=>{let t=0,n=0; statsFor(p).S.forEach(s=>{const w=WT[s[0]]; if(w&&s[1]!=null){t+=w*s[1];n+=w;}}); return n?Math.round(t/n):60;};
const visiblePeople=()=>PEOPLE.filter(p=>!p.onlyIfAds||attributed(p.id,p.role).length);
const special=()=>{const vp=visiblePeople();return vp.reduce((b,p)=>baseOvr(p)>baseOvr(b)?p:b,vp[0]);};
const boost=p=>(SHORT()&&p===special())?3:0;
const ovrOf=p=>Math.min(99,baseOvr(p)+boost(p));
const tierOf=p=>p===special()?'t-special':(ovrOf(p)>=80?'t-gold':ovrOf(p)>=70?'t-silver':'t-bronze');   // gold 80+, silver 70-79
const colorOf=v=>v>=80?'var(--good)':v>=68?'var(--mid)':'var(--low)';

function cardHTML(p){
  const o=ovrOf(p),t=tierOf(p),b=boost(p),st=statsFor(p).S,sp=t==='t-special';
  const stats=st.filter(s=>s[3]==='front').map(s=>s[4]==null?'<div class="na"><b>–</b><span>'+s[0]+'</span></div>':'<div><b>'+esc(s[4])+'</b><span>'+s[0]+'</span></div>').join('');
  const rows=st.map(s=>{const v=s[1];return '<div class="row"><span class="k">'+s[0]+'</span><div class="meta"><span>'+esc(s[2])+'</span><div class="track"><div class="fill" style="--w:'+(v??0)+'%;background:'+(v==null?'transparent':colorOf(v))+'"></div></div></div><span class="v">'+esc(s[4]??'–')+'</span></div>';}).join('');
  const foot=sp?(WIN[period].tag+' · '+WIN[period].label):('Lumeo · '+p.role);
  return '<button type="button" class="cardbtn '+t+'" aria-pressed="false" aria-label="'+esc(p.name)+', '+esc(p.roleName)+', rating '+o+'. Tap to flip.">'+
    '<div class="shadow"></div><div class="tiltbox"><div class="side front3d">'+
    '<div class="edge e4 shield"></div><div class="edge e3 shield"></div><div class="edge e2 shield"></div><div class="edge e1 shield"></div>'+
    '<div class="bgface shield">'+(sp?'<div class="anim"></div><div class="veil"></div><div class="lines"></div>':'')+'<div class="shine"></div></div>'+
    '<div class="lay l-av">'+(p.img?'<img src="'+esc(p.img)+'" alt="">':'<i>'+p.ini+'</i>')+'</div>'+
    '<div class="lay l-ovr"><b>'+o+'</b><span>'+p.role+'</span></div><div class="lay l-nm">'+esc(p.name)+'</div>'+
    '<div class="lay l-st">'+stats+'</div><div class="lay l-foot">'+esc(foot)+'</div>'+
    (sp?'<span class="badge">'+WIN[period].tag+'</span>':'')+'<div class="gloss shield"></div></div>'+
    '<div class="side back3d"><div class="edge e1 shield"></div><div class="bgface shield"></div>'+
    '<div class="bk'+(st.length>8?' dense':'')+(st.length>11?' xdense':'')+(st.length>13?' xxdense':'')+'"><h4>'+esc(p.name)+'<small>'+esc(WIN[period].label)+' · '+esc(p.roleName)+'</small></h4>'+rows+
    '<div class="hint">'+(b?'Rating includes +3 for '+esc(WIN[period].special)+' · ':'')+'Tap to flip back</div></div></div></div></button>';
}
function bestWorst(p){
  const st=statsFor(p).S.filter(s=>s[1]!=null&&WT[s[0]]); if(!st.length) return '';
  const best=st.reduce((m,s)=>s[1]>m[1]?s:m),worst=st.reduce((m,s)=>s[1]<m[1]?s:m);
  return '<div class="panel"><div class="p-tag"><span>'+esc(WIN[period].label)+'</span></div><div class="bestworst"><span>Best <b>'+best[0]+' '+esc(best[4])+'</b></span><span>Work on <b>'+worst[0]+' '+esc(worst[4])+'</b></span></div></div>';
}
function adHTML(p){
  const mine=statsFor(p).mine; if(!mine.length) return '';
  const rank={'Breakthrough':4,'Spend Winner':3,'KPI Winner':2,'Loser':1,'Too early':0};
  const a=mine.slice().sort((x,y)=>(rank[y.v]-rank[x.v])||(y.rev-x.rev))[0];
  return '<div class="panel"><div class="p-tag"><span>Best ad · '+esc(WIN[period].label)+'</span></div>'+
    '<div class="adinfo"><span class="fmt">'+esc(a.name)+'</span><span class="why">'+esc(a.v+' at '+a.r.toFixed(2)+' ROAS on '+money(a.s))+'</span></div>'+
    '<div class="adstats"><span>'+a.r.toFixed(2)+'<em>ROAS</em></span><span>'+money(a.s)+'<em>spend</em></span>'+(a.h>1?'<span>'+a.h.toFixed(0)+'%<em>hook</em></span>':'<span>'+a.p+'<em>purch</em></span>')+'</div></div>';
}
function wire(root){
  root.querySelectorAll('.cardbtn').forEach(btn=>{
    const move=(x,y)=>{const r=btn.getBoundingClientRect(),px=clamp((x-r.left)/r.width,0,1),py=clamp((y-r.top)/r.height,0,1);
      btn.classList.add('moving');btn.style.setProperty('--ry',((px-.5)*34).toFixed(2)+'deg');btn.style.setProperty('--rx',((.5-py)*30).toFixed(2)+'deg');
      ['--mx','--gx'].forEach(k=>btn.style.setProperty(k,(px*100)+'%'));['--my','--gy'].forEach(k=>btn.style.setProperty(k,(py*100)+'%'));};
    const reset=()=>{btn.classList.remove('moving','touching');btn.style.setProperty('--ry','0deg');btn.style.setProperty('--rx','0deg');};
    btn.addEventListener('pointermove',e=>{if(e.pointerType==='touch')btn.classList.add('touching');move(e.clientX,e.clientY);});
    btn.addEventListener('pointerleave',reset);btn.addEventListener('pointercancel',reset);
    btn.addEventListener('click',()=>btn.setAttribute('aria-pressed',String(btn.getAttribute('aria-pressed')!=='true')));
  });
}
function renderCards(){
  $('#title').textContent=WIN[period].label+' scorecards';
  $('#specialLabel').textContent=WIN[period].tag+' = '+WIN[period].special+(SHORT()?', top rating gets +3':'');
  $('#packSub').textContent=WIN[period].pack+' PACK';
  const list=visiblePeople().slice().sort((a,b)=>ovrOf(b)-ovrOf(a)).filter(p=>filter==='all'||p.role===filter);
  $('#squad').innerHTML=list.map(p=>'<div class="slot">'+cardHTML(p)+'<span class="tap">Tap card for breakdown</span>'+bestWorst(p)+adHTML(p)+'</div>').join('');
  wire($('#squad'));
  const n=W().list.filter(attributedAd).length;
  const N=W().list.length;
  $('#footNote').textContent=`Rating weights: profitable spend x4, ROAS x4, total spend x2, ads live x1. Profitable spend counts a concept in full at ${KPI_ROAS.toFixed(1)}+ ROAS and scales down to zero at ${PROF_FLOOR}. Both spend numbers are per day since each person's first ad, so starting later doesn't hurt. ROAS scores from $${ROAS_MIN_SPEND/1000}K of spend, against the account's ROAS. Breakthroughs, winners and hit rate are shown but add no points. Spend and ads live are scored against the best person on the whole team (best = 95, zero = 60). Pick the CS / editor on uncredited ads above to fill the ratings in.`;
}
function renderAll(){
  const w=WIN[period], src=W().src;
  $('#periodNote').textContent=!w.from?'No Meta data yet':`Meta: ${w.from===w.to?fmtDay(w.from):fmtD(w.from)+' to '+fmtD(w.to)}${soFar(w.to)?' (so far)':''}`+(src==='weekly'?' · weekly numbers (before daily data starts)':'');
  $('#rulesLegend').innerHTML=`<b>Verdicts (IDGAF)</b> Checked by Monday week on the ad's concept, using all Meta spend in the account. `+
    `<b>Breakthrough</b> = a week at 10%+ of account spend and ${KPI_ROAS.toFixed(1)}+ ROAS while the account spends 10%+ more per day than the week before the concept launched (a week 1 winner can become one in week 2 or 3) · `+
    `<b>Spend Winner</b> = reached 10%+ of a week's spend, without the budget growing on it · <b>KPI Winner</b> = under the 10% line, ${KPI_ROAS.toFixed(1)}+ ROAS with 3+ purchases · `+
    `<b>Loser</b> = under the line and under ${KPI_ROAS.toFixed(1)} ROAS · <b>Too early</b> = under $100 spent, or new in the last 7 days with under 3% of spend. A week only counts if the concept spent $500+ in it.`;
  renderProd(); renderWinners(); renderCards();
}
const updAt=new Date(DAILY?DAILY.generated_at:D.generated_at).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});
$('#updated').textContent=THRU ? `Data updated ${updAt}. Meta numbers through ${fmtDay(THRU)}${TODAY_PART?' (so far)':''}. Refreshes every morning.`
  : 'Data updated '+updAt+'. Daily numbers are not in yet, so this shows weekly numbers.';
document.querySelectorAll('[data-f]').forEach(t=>t.addEventListener('click',()=>{filter=t.dataset.f;document.querySelectorAll('[data-f]').forEach(x=>x.setAttribute('aria-pressed',String(x===t)));renderCards();}));
const pickSel=$('#periodPick'), rangeBox=$('#rangeBox'), rFrom=$('#rFrom'), rTo=$('#rTo');
if(!DAYS.length) document.querySelector('.seg [data-p="day"]').hidden=true;
[rFrom,rTo].forEach(i=>{ i.min=DATA_START||''; i.max=END||''; });
const PRESETS=[['7','Last 7 days'],['14','Last 14 days'],['30','Last 30 days'],['tm','This month'],['lm','Last month']];
function presetKey(v){ if(!END) return null;
  if(v==='tm') return 'r:'+END.slice(0,8)+'01_'+END;
  if(v==='lm'){ const f=addD(END.slice(0,8)+'01',-1).slice(0,7); return 'r:'+f+'-01_'+monthEnd(f); }
  return 'r:'+addD(END,1-(+v))+'_'+END; }
function fillPick(){ const k=K();
  pickSel.hidden=(k==='life'); rangeBox.hidden=(k!=='range');
  if(k==='life') return;
  let opts;
  if(k==='day') opts=DAYS.slice().reverse().map(d=>[`d:${d}`,fmtDay(d)+(soFar(d)?' (so far)':'')]);
  else if(k==='week') opts=ALLWK.slice().reverse().map(w=>[`w:${w}`,`Week ${isoWeek(w)} · ${fmtD(w)} to ${fmtD(addD(w,6))}${weekPart(w)?' (so far)':''}`]);
  else if(k==='month') opts=ALLM.slice().reverse().map(m=>[`m:${m}`,monthLabel(m)+(THRU&&monthEnd(m)>=THRU?' (so far)':'')]);
  else { const cur=PRESETS.find(([v])=>presetKey(v)===period);
    opts=PRESETS.map(([v,l])=>[`p:${v}`,l]).concat([['p:custom','Custom dates']]);
    pickSel.innerHTML=opts.map(([v,l])=>`<option value="${v}"${(cur?'p:'+cur[0]:'p:custom')===v?' selected':''}>${esc(l)}</option>`).join('');
    const w=WIN[period]; rFrom.value=w.from; rTo.value=w.to; return; }
  pickSel.innerHTML=opts.map(([v,l])=>`<option value="${v}"${v===period?' selected':''}>${esc(l)}</option>`).join('');
}
const LBL={day:'Day',week:'Week',month:'Month',range:'Range',life:'Lifetime'};
function setPeriod(key){ period=key; const k=K();
  document.querySelectorAll('.seg button').forEach(x=>{ x.setAttribute('aria-pressed',String(x.dataset.p===k)); x.textContent=x.dataset.p===k&&k!=='range'?winFor(period).label:LBL[x.dataset.p]; });
  fillPick(); try{ const u=new URL(location.href); u.searchParams.set('p',period); history.replaceState(null,'',u); }catch(e){}
  renderAll(); }
document.querySelectorAll('.seg button').forEach(t=>t.addEventListener('click',()=>{ const k=t.dataset.p; setPeriod(K()===k?period:DEFAULT[k]); }));
pickSel.addEventListener('change',()=>{ const v=pickSel.value;
  if(!v.startsWith('p:')) return setPeriod(v);
  if(v==='p:custom'){ rFrom.focus(); return; }
  const key=presetKey(v.slice(2)); if(key) setPeriod(key); });
function applyRange(){ let a=rFrom.value, b=rTo.value; if(!isDate(a)||!isDate(b)) return toast('Pick both dates');
  if(a>b) [a,b]=[b,a]; setPeriod('r:'+a+'_'+b); }
$('#rApply').addEventListener('click',applyRange);
[rFrom,rTo].forEach(i=>i.addEventListener('keydown',e=>{ if(e.key==='Enter') applyRange(); }));
const fromUrl=new URLSearchParams(location.search).get('p')||'';
period = validKey(fromUrl) ? fromUrl : DEFAULT.week;
setPeriod(period);

/* ---------- pack opening ---------- */
const ov=$('#ov'),pack=$('#pack'),land=$('#land'),wRole=$('#wRole'),wOvr=$('#wOvr'),controls=$('#controls'),counter=$('#counter'),nextBtn=$('#nextBtn'),doneBtn=$('#doneBtn');
const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
let order=[],idx=0,timers=[];
const later=(fn,ms)=>timers.push(setTimeout(fn,reduce?Math.min(ms,80):ms));
const clearTimers=()=>{timers.forEach(clearTimeout);timers=[];};
function reveal(i){
  clearTimers(); const p=order[i],t=tierOf(p);
  counter.textContent='Card '+(i+1)+' of '+order.length;
  controls.hidden=true;land.classList.remove('show');land.innerHTML='';
  wRole.className='w-role';wOvr.className='w-ovr';ov.className='ov '+(t==='t-special'?'t-special':'');
  pack.style.display='';void pack.offsetWidth;
  later(()=>ov.classList.add('charging'),250);
  later(()=>ov.classList.add('burst'),1750);
  later(()=>{pack.style.display='none';wRole.textContent=t==='t-special'?WIN[period].special:p.roleName;void wRole.offsetWidth;wRole.classList.add('show');},2000);
  later(()=>{wOvr.textContent=ovrOf(p);wOvr.classList.add(t);void wOvr.offsetWidth;wOvr.classList.add('show');},2900);
  later(()=>{land.innerHTML=cardHTML(p)+adHTML(p);wire(land);void land.offsetWidth;land.classList.add('show');},3950);
  later(()=>{controls.hidden=false;nextBtn.hidden=(i===order.length-1);(i===order.length-1?doneBtn:nextBtn).focus();},5000);
}
function openPack(){order=visiblePeople().slice().sort((a,b)=>ovrOf(a)-ovrOf(b));idx=0;ov.hidden=false;document.body.style.overflow='hidden';reveal(0);}
function closePack(){clearTimers();ov.hidden=true;document.body.style.overflow='';$('#openBtn').focus();}
$('#openBtn').addEventListener('click',openPack);
nextBtn.addEventListener('click',()=>{idx=Math.min(idx+1,order.length-1);reveal(idx);});
doneBtn.addEventListener('click',closePack);
$('#skipBtn').addEventListener('click',closePack);
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!ov.hidden)closePack();});
})();
