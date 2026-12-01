import { gaSubject, clientOf, personOf } from '../_shared/ga-subject.js';
// ── Minimal PDF writer — ported verbatim from linalysis/worker/monthly-report-block.js ──
// One page, base-14 fonts, filled rectangles + text only. No dependencies.
// Assembled as a BINARY STRING (one char === one byte) so xref offsets are exact.

const MR_HELV_W=[278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,350,556,350,222,556,333,1000,556,556,333,1000,667,333,1000,350,611,350,350,222,222,333,333,350,556,1000,333,1000,500,333,944,350,500,667,278,333,556,556,556,556,260,556,333,737,370,556,584,333,737,333,400,584,333,333,333,556,537,278,333,333,365,556,834,834,834,611,667,667,667,667,667,667,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,500,556,556,556,556,278,278,278,278,556,556,556,556,556,556,556,584,611,556,556,556,556,500,556,500];
const MR_HELVB_W=[278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584,350,556,350,278,556,500,1000,556,556,333,1000,667,333,1000,350,611,350,350,278,278,500,500,350,556,1000,333,1000,556,333,944,350,500,667,278,333,556,556,556,556,280,556,333,737,370,556,584,333,737,333,400,584,333,333,333,611,556,278,333,333,365,556,834,834,834,611,722,722,722,722,722,722,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,556,556,556,556,556,278,278,278,278,611,611,611,611,611,611,611,584,611,611,611,611,611,556,611,556];

// Unicode → WinAnsi. Common Central-European letters are folded to their base letter.
const MR_WINMAP={0x2013:0x96,0x2014:0x97,0x2018:0x91,0x2019:0x92,0x201C:0x93,0x201D:0x94,0x2022:0x95,0x2026:0x85,0x2212:0x2D,0x2248:0x7E,0x00B7:0xB7,0x2192:0x2D,0x2191:0x5E,
  0x0160:0x8A,0x0161:0x9A,0x017D:0x8E,0x017E:0x9E,0x0152:0x8C,0x0153:0x9C,0x0178:0x9F};
const MR_FOLD={0x0106:67,0x0107:99,0x010C:67,0x010D:99,0x0141:76,0x0142:108,0x0143:78,0x0144:110,0x015A:83,0x015B:115,0x0179:90,0x017A:122,0x017B:90,0x017C:122,0x0158:82,0x0159:114,0x011A:69,0x011B:101,0x0147:78,0x0148:110,0x0164:84,0x0165:116,0x016E:85,0x016F:117,0x0110:68,0x0111:100,0x0118:69,0x0119:101,0x0104:65,0x0105:97,0x0150:79,0x0151:111,0x0170:85,0x0171:117,0x011E:71,0x011F:103,0x0130:73,0x0131:105,0x015E:83,0x015F:115};
function mrWinByte(cp){
  if (cp < 32) return 32;
  if (cp < 127) return cp;
  if (MR_WINMAP[cp] != null) return MR_WINMAP[cp];
  if (MR_FOLD[cp] != null) return MR_FOLD[cp];
  if (cp >= 160 && cp <= 255) return cp;
  return 63; // '?'
}
function mrToWin(s){ let o=''; for (const ch of String(s)) o += String.fromCharCode(mrWinByte(ch.codePointAt(0))); return o; }
function mrStrWidth(s, bold, size){
  const T = bold ? MR_HELVB_W : MR_HELV_W;
  let w = 0;
  for (const ch of String(s)) { const b = mrWinByte(ch.codePointAt(0)); w += T[b-32] != null ? T[b-32] : 500; }
  return w * size / 1000;
}
function mrFit(s, bold, size, maxW){ // truncate with an ellipsis to fit a width
  s=String(s); if (mrStrWidth(s,bold,size)<=maxW) return s;
  while (s.length>1 && mrStrWidth(s+'…',bold,size)>maxW) s=s.slice(0,-1);
  return s.trimEnd()+'…';
}
function mrPdfEsc(s){
  let o = '';
  for (const ch of mrToWin(s)) { if (ch==='('||ch===')'||ch==='\\') o += '\\'; o += ch; }
  return o;
}
const mrN2 = v => (Math.round(v*100)/100).toString();

function MrPdf(w, h){ this.w=w; this.h=h; this.ops=[]; this._c=null; }
MrPdf.prototype._col = function(c){
  const k = c.join(',');
  if (this._c !== k) { this.ops.push(`${mrN2(c[0])} ${mrN2(c[1])} ${mrN2(c[2])} rg`); this._c = k; }
};
MrPdf.prototype.rect = function(x,y,w,h,c){
  if (w <= 0 || h <= 0) return;
  this._col(c);
  this.ops.push(`${mrN2(x)} ${mrN2(y)} ${mrN2(w)} ${mrN2(h)} re f`);
};
MrPdf.prototype.line = function(x0,y,x1,c,lw){ this.rect(x0, y, x1-x0, lw||0.5, c); };
MrPdf.prototype.text = function(x,y,s,size,bold,c,font){
  if (s == null || s === '') return;
  this._col(c);
  const f = font || (bold ? '/F2' : '/F1');
  this.ops.push(`BT ${f} ${mrN2(size)} Tf 1 0 0 1 ${mrN2(x)} ${mrN2(y)} Tm (${mrPdfEsc(s)}) Tj ET`);
  this._c = null;
};
MrPdf.prototype.rtext = function(x,y,s,size,bold,c){ this.text(x - mrStrWidth(s,bold,size), y, s, size, bold, c); };
MrPdf.prototype.ctext = function(x,y,s,size,bold,c){ this.text(x - mrStrWidth(s,bold,size)/2, y, s, size, bold, c); };

MrPdf.prototype.bytes = function(){
  const content = this.ops.join('\n');
  const objs = [null,
    '<</Type/Catalog/Pages 2 0 R>>',
    '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${this.w} ${this.h}]/Resources<</Font<</F1 5 0 R/F2 6 0 R>>>>/Contents 4 0 R>>`,
    `<</Length ${content.length}>>\nstream\n${content}\nendstream`,
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>',
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica-Bold/Encoding/WinAnsiEncoding>>'];
  let out = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
  const off = [];
  for (let i = 1; i < objs.length; i++) {
    off[i] = out.length;
    out += `${i} 0 obj\n${objs[i]}\nendobj\n`;
  }
  const xref = out.length;
  let x = `xref\n0 ${objs.length}\n0000000000 65535 f \n`;
  for (let i = 1; i < objs.length; i++) x += String(off[i]).padStart(10,'0') + ' 00000 n \n';
  out += x + `trailer\n<</Size ${objs.length}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF\n`;
  const u8 = new Uint8Array(out.length);
  for (let i = 0; i < out.length; i++) u8[i] = out.charCodeAt(i) & 0xFF;
  return u8;
};
MrPdf.prototype.base64 = function(){
  const u8 = this.bytes();
  let bin = '';
  for (let i = 0; i < u8.length; i++) bin += String.fromCharCode(u8[i]);
  return (typeof btoa === 'function') ? btoa(bin) : Buffer.from(u8).toString('base64');
};


// ── Radar monthly reports — data shaping, analysis, PDF pages and HTML email ──
// Structure, PDF engine and delivery pattern ported from linalysis/worker/monthly-report-block.js.
// Two reports per month:
//   • ESTATE  — every account, to report@gershonconsulting.com (the admin view)
//   • USER    — one per account, to the account's registered email (+ bcc the admin)
// Each email carries the full report in the body AND the one-page PDF as an attachment.


// palette (same as Linalysis)
const C_RED=[0.996,0.106,0.016], C_INK=[0.078,0.086,0.102], C_MUT=[0.42,0.447,0.502],
      C_RULE=[0.890,0.902,0.918], C_TINT=[0.965,0.969,0.976], C_GOOD=[0.020,0.463,0.259],
      C_GOODB=[0.906,0.953,0.925], C_BAD=[0.706,0.137,0.094], C_WHITE=[1,1,1],
      C_BAR=[0.039,0.400,0.761], C_BARBG=[0.910,0.929,0.949], C_WARN=[0.710,0.310,0.031],
      C_BARL=[0.70,0.80,0.92];
const HEX={red:'#FE1B04',ink:'#14161A',mut:'#6B7280',rule:'#E3E6EA',tint:'#F6F7F9',good:'#057642',goodb:'#E7F3EC',
           bad:'#B42318',bar:'#0A66C2',barl:'#B3CCEB',barbg:'#E8EDF2',warn:'#B54F08'};

const PW=612, PH=792, M=40, CW=PW-2*M;
const MONTHS=['January','February','March','April','May','June','July','August','September','October','November','December'];
const MON3=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const APP_URL='https://radar.gershoncrm.com/app.html';

const fN = n => n==null ? '—' : Math.round(n).toLocaleString('en-US');
const pct = (a,b) => !b ? 0 : (a<b ? Math.min(99,Math.round(100*a/b)) : Math.round(100*a/b));
function cmpVer(a,b){ const x=String(a).split('.').map(Number), y=String(b).split('.').map(Number);
  for(let i=0;i<3;i++){ const d=(x[i]||0)-(y[i]||0); if(d) return d<0?-1:1; } return 0; }
function listJoin(a){ return a.length<2 ? a.join('') : a.slice(0,-1).join(', ')+' and '+a[a.length-1]; }

function wrap2(s,bold,size,maxW){ // split into at most two lines
  const words=String(s).split(' '); let l1='';
  while(words.length && mrStrWidth((l1?l1+' ':'')+words[0],bold,size)<=maxW) l1=(l1?l1+' ':'')+words.shift();
  return [l1, mrFit(words.join(' '),bold,size,maxW)];
}
function rmWindow(label){
  const y=+label.slice(0,4), m=+label.slice(5,7)-1;
  const dim=new Date(Date.UTC(y,m+1,0)).getUTCDate();
  const pm=m===0?11:m-1;
  return { y, m, dim, key:label, name:MONTHS[m], mon3:MON3[m], label:`${MONTHS[m]} ${y}`.toUpperCase(), prevName:MONTHS[pm] };
}

// The Sales Nav results list exposes "Add <Name> to selection" (EN) / "<Name> zur Auswahl hinzufügen" (DE)
// as the accessible name; older builds stored that string. Clean it for display.
function cleanBridge(b){
  if (b==null || b==='') return 'No bridge recorded';
  return String(b).replace(/^Add (.*) to selection$/,'$1').replace(/ zur Auswahl hinzufügen$/,'').replace(/ ajouter à la sélection$/i,'').trim();
}

// ── normalise one account row from radar_monthly_stats() ─────────────
function rmAccount(r, win, latest){
  const a = Object.assign({}, r);
  a.newBy=[]; a.runBy=[];
  for(let d=1; d<=win.dim; d++){ a.newBy.push(+((r.daily_new||{})[d]||0)); a.runBy.push(+((r.daily_runs||{})[d]||0)); }
  a.runDays = a.runBy.filter(v=>v>0).length;
  a.yieldDays = a.newBy.filter(v=>v>0).length;
  a.runs = a.runBy.reduce((s,v)=>s+v,0);
  a.lastRun = 0; a.runBy.forEach((v,i)=>{ if(v>0) a.lastRun=i+1; });
  a.best = null; a.newBy.forEach((v,i)=>{ if(v>0&&(!a.best||v>a.best.v)) a.best={v,d:i+1}; });
  a.hasData = a.new_p>0;
  a.ext = { version:r.ext||null, stale: !r.ext || (latest && cmpVer(r.ext, latest)<0) };
  a.top = (r.top_br||[]).map(x=>({b:cleanBridge(x.b), n:x.n}));
  a.idle = Math.max(0, (r.total_br||0)-(r.prod_br||0));
  a.noUrl = Math.max(0, (r.new_p||0)-(r.new_url||0));
  return a;
}

// ── per-user analysis: verdict, 3 wins, up to 3 things to work on ─────
function rmAnalyse(a, win, latest){
  const R={wins:[], notes:[]};
  if (a.hasData){
    if (a.best) R.wins.push([`${fN(a.best.v)} prospects on ${a.best.d} ${win.mon3}`, 'your biggest collection day']);
    if (a.top.length && a.top[0].b!=='No bridge recorded') R.wins.push([`${mrFit(a.top[0].b,true,8.6,120)}: ${fN(a.top[0].n)}`, 'your most productive bridge']);
    if (a.prev_p>0 && a.new_p>a.prev_p) R.wins.push([`${(a.new_p/a.prev_p).toFixed(1)}× ${win.prevName}`, `${fN(a.new_p)} vs ${fN(a.prev_p)} the month before`]);
    else if (a.new_br>0) R.wins.push([`+${fN(a.new_br)} new bridges`, 'discovered and ready to scan']);
    if (R.wins.length<3 && a.listed_new>0) R.wins.push([`${pct(a.listed_new,a.new_p)}% filed in Sales Nav`, 'new prospects saved to your lead list']);
    R.wins=R.wins.slice(0,3);
  }
  if (a.runDays===0) R.notes.push(['Radar did not run at all this month.', 'Open Chrome with the Radar extension signed in — collection only happens while it runs.']);
  else if (a.lastRun && a.lastRun < win.dim-2) R.notes.push([`Radar has not run since ${a.lastRun} ${win.mon3}.`,
      `It ran on ${a.runDays} of ${win.dim} days. Every day without a run is a day with no new prospects — keep Chrome open with the extension signed in.`]);
  if (a.ext.stale) R.notes.push([a.ext.version ? `Your extension is v${a.ext.version}; the current release is v${latest}.` : 'Your extension never reported a version.',
      'Update it from the Extension page in Radar to get the latest collection fixes.']);
  if (a.total_br===0 && a.runDays>0) R.notes.push(['Radar ran but had no bridges to scan.', 'Add a source company in Radar — bridges are discovered from it once, then scanned every day.']);
  if (a.hasData && a.total_br>0 && a.idle/a.total_br>=0.5) R.notes.push([`${fN(a.idle)} of ${fN(a.total_br)} bridges produced nothing this month.`,
      'Unselect bridges that never yield, or add sources closer to your target market.']);
  if (a.hasData && a.noUrl>0 && a.noUrl/a.new_p>0.05) R.notes.push([`${fN(a.noUrl)} new prospects still have no LinkedIn profile URL.`,
      'Radar backfills them on the next runs; they cannot go to Botdog until resolved.']);
  if (a.runs>0 && a.run_errors/a.runs>0.2) R.notes.push([`${a.run_errors} of ${a.runs} runs ended with an error.`, 'Most errors are a LinkedIn session that expired mid-run — sign in again on linkedin.com.']);
  if (!R.notes.length) R.notes.push(['Nothing needs fixing.', 'Radar ran, collected and filed every day. Keep it running.']);
  R.notes=R.notes.slice(0,3);
  if (a.hasData){
    R.verdictTitle = (a.prev_p>0 && a.new_p<a.prev_p*0.8) ? `${win.name} was a slower month.` : `${win.name} filled your pipeline.`;
    const bits=[`Radar found ${fN(a.new_p)} new warm prospects through ${fN(a.prod_br)} of your bridges`];
    if (a.prev_p>0) bits.push(`against ${fN(a.prev_p)} in ${win.prevName}`);
    bits.push(`and filed ${pct(a.listed_new,a.new_p)}% of them in your Sales Navigator list`);
    R.verdict = bits.join(', ').replace(/, and /,' and ')+'.';
  } else {
    R.verdictTitle = `No prospects were collected for you in ${win.name}.`;
    R.verdict = a.runDays ? `Radar ran on ${a.runDays} day${a.runDays===1?'':'s'} but found no new prospects. The steps below will get it producing.`
                          : 'The Radar extension did not run for your account this month. The steps below will get it producing.';
  }
  return R;
}

// ── shared PDF chrome ────────────────────────────────────────────────
function pHead(p,y,sub,rightBig,rightSmall){
  // radar dial mark
  p.rect(M,y-4,4,34,C_RED);
  p.text(M+14,y+16,'RADAR',17,true,C_INK);
  p.text(M+14,y+3,sub,9.5,false,C_MUT);
  p.rtext(PW-M,y+16,rightBig,17,true,C_RED);
  p.rtext(PW-M,y+4,rightSmall,7.5,false,C_MUT);
  p.line(M,y-20,PW-M,C_INK,1.2);
  return y-20;
}
function pSect(p,y,label,x0,x1){
  x0=x0==null?M:x0; x1=x1==null?PW-M:x1;
  const L=label.toUpperCase();
  p.text(x0,y,L,7.5,true,C_MUT);
  p.line(x0+mrStrWidth(L,true,7.5)+8,y+2.5,x1,C_RULE,0.5);
}
function pFoot(p,left,right){
  const fy=M-8;
  p.line(M,fy+14,PW-M,C_RULE,0.5);
  p.text(M,fy+4,left,6.6,false,C_MUT);
  p.rtext(PW-M,fy+4,right,6.6,false,C_MUT);
}
function pBox(p,x,y,w,h){ p.rect(x,y,w,h,C_WHITE); p.line(x,y,x+w,C_RULE,0.5); p.line(x,y+h,x+w,C_RULE,0.5); p.rect(x,y,0.5,h,C_RULE); p.rect(x+w-0.5,y,0.5,h,C_RULE); }
function niceTop(max){ if(max<=0) return 1; const mag=Math.pow(10,Math.floor(Math.log10(max)));
  for(const s of [1,1.25,1.5,2,2.5,3,4,5,6,8,10]) if(max<=s*mag) return s*mag; return 10*mag; }
function dayTicks(dim){ return [1, Math.round(dim*0.25), Math.round(dim*0.5), Math.round(dim*0.75), dim]; }
function pChart(p,x,y,w,h,dim,vals,colors,caption){
  pBox(p,x,y,w,h);
  const hi=niceTop(Math.max(1,...vals));
  const ax=x+30, aw=w-38, base=y+11, plot=h-23;
  for (const f of [0,0.5,1]){ const gy=base+plot*f; p.line(ax,gy,x+w-6,C_RULE,0.4); p.rtext(ax-4,gy-2.4,fN(hi*f),5.6,false,C_MUT); }
  const pw=aw/dim;
  vals.forEach((v,i)=>{ const col=colors[i]; if(!col) return; const bh=v>0?Math.max(1.2,plot*v/hi):1.2;
    p.rect(ax+i*pw+0.5, base, Math.max(1.6,pw-1.4), bh, col); });
  for (const d of dayTicks(dim)) p.ctext(ax+(d-0.5)*pw, y+3.5, String(d), 5.6, false, C_MUT);
  p.text(ax, y+h-9, caption, 6.2, false, C_MUT);
}
function pCoverage(p,x,y,w,a){ // one cell per day: green = new prospects, light blue = ran with no new, grey = did not run
  const cell=w/a.newBy.length;
  a.newBy.forEach((v,i)=> p.rect(x+i*cell,y,cell-0.9,8, v>0?C_GOOD:(a.runBy[i]>0?C_BARL:C_RULE)));
}

function rmSetup(a, latest){
  return [
    ['Signed in to Radar', true, `${a.logins} sign-in${a.logins===1?'':'s'} this month`],
    ['Chrome extension running', a.runDays>0, a.runDays?`ran on ${a.runDays} day${a.runDays===1?'':'s'}`:'never ran this month'],
    ['Extension up to date', !a.ext.stale, a.ext.version?`v${a.ext.version}${a.ext.stale?` — current is v${latest}`:''}`:'never reported'],
    ['Source company added', a.total_src>0, a.total_src?`${a.total_src} source${a.total_src===1?'':'s'}`:'none yet — add the companies you want to reach'],
    ['Bridges discovered', a.total_br>0, a.total_br?`${a.total_br} bridges`:'found automatically once a source is added'],
  ];
}
// ── PER-USER PAGE ────────────────────────────────────────────────────
function rmUserPdf(a, win, latest, build){
  const p=new MrPdf(PW,PH), an=rmAnalyse(a,win,latest);
  let y=pHead(p,PH-M,'Your month of warm prospects',win.label,`${a.name}  ·  ${a.email}`);

  // verdict
  const vl=wrap2(an.verdict,false,8.4,CW-26);
  y-=50; p.rect(M,y,CW,44,C_TINT); p.rect(M,y,3,44,C_RED);
  p.text(M+13,y+29,an.verdictTitle,12,true,C_INK);
  p.text(M+13,y+16,vl[0],8.4,false,C_INK); p.text(M+13,y+6,vl[1],8.4,false,C_INK);

  // wins
  if (an.wins.length){
    y-=32; const ww=(CW-2*8)/3;
    an.wins.forEach((w,i)=>{ const x=M+i*(ww+8);
      p.rect(x,y,ww,26,C_GOODB); p.rect(x,y,2.5,26,C_GOOD);
      p.text(x+10,y+15,mrFit(w[0],true,8.6,ww-16),8.6,true,C_GOOD);
      p.text(x+10,y+5,w[1],6.6,false,C_MUT); });
  }

  if (!a.hasData){
    y-=24; pSect(p,y,'Your setup — what Radar needs to start finding prospects'); y-=6;
    rmSetup(a,latest).forEach((r,i)=>{ y-=24;
      if(i%2===0) p.rect(M,y-4,CW,24,C_TINT);
      p.rect(M+8,y+3,12,12,r[1]?C_GOOD:C_RED);
      p.ctext(M+14,y+6,r[1]?'OK':'!',r[1]?5.6:8,true,C_WHITE);
      p.text(M+30,y+6,r[0],9,true,C_INK);
      p.rtext(PW-M-8,y+6,r[2],8,false,r[1]?C_MUT:C_BAD); });
    y-=30; const COVW0=CW-170; pCoverage(p,M,y,COVW0,a);
    p.text(M+COVW0+12,y+4.5,`Ran on ${a.runDays} of ${win.dim} days`,8,true,C_INK);
    p.text(M+COVW0+12,y-3.5,'blue = ran, nothing new · grey = did not run',6.4,false,C_MUT);
    y-=22; pSect(p,y,`What to do in ${MONTHS[(win.m+1)%12]}`); y-=24;
    for(const n of an.notes){ p.rect(M,y-2,3,20,C_RED);
      p.text(M+12,y+10,mrFit(n[0],true,8.4,CW-14),8.4,true,C_INK); p.text(M+12,y+1,mrFit(n[1],false,7.2,CW-14),7.2,false,C_MUT); y-=24; }
    y-=10; pSect(p,y,'What this report will show once Radar is producing'); y-=16;
    ['New warm prospects found each day, and through which of your bridges',
     'How many were filed in your Sales Navigator lead list and sent to Botdog',
     'Your most productive bridges, your best day, and what to improve next month'].forEach(t=>{ p.rect(M,y+2.5,3,3,C_BAR); p.text(M+10,y,t,8,false,C_INK); y-=13; });
    pFoot(p,'Radar  ·  radar.gershoncrm.com  ·  warm prospects found through the people you already know',build);
    return {pdf:p, an};
  }

  // tiles
  y-=16; pSect(p,y,'Your headline numbers'); y-=62;
  const tw=(CW-3*9)/4, dP=a.new_p-a.prev_p;
  const tiles=[
    ['NEW PROSPECTS', fN(a.new_p), a.prev_p?`${dP>=0?'+':'−'}${fN(Math.abs(dP))} vs ${win.prevName}`:`first month with data`, a.hasData?C_GOOD:C_MUT],
    ['FILED IN SALES NAV', fN(a.listed_new), a.new_p?`${pct(a.listed_new,a.new_p)}% of new prospects`:'nothing to file', C_BAR],
    ['WITH PROFILE URL', a.new_p?`${pct(a.new_url,a.new_p)}%`:'—', a.new_p?`${fN(a.new_url)} of ${fN(a.new_p)} resolved`:'', (a.new_p&&a.new_url/a.new_p<0.9)?C_WARN:C_GOOD],
    ['PRODUCTIVE BRIDGES', `${fN(a.prod_br)} / ${fN(a.total_br)}`, a.new_br?`+${fN(a.new_br)} discovered this month`:'no new bridges this month', C_INK],
  ];
  tiles.forEach((t,i)=>{ const x=M+i*(tw+9); pBox(p,x,y,tw,56); p.rect(x,y+53,tw,3,t[3]);
    p.text(x+10,y+39,t[0],6.4,true,C_MUT); p.text(x+10,y+19,t[1],20,true,t[3]); p.text(x+10,y+7,t[2],6.6,false,C_MUT); });

  // daily chart
  y-=22; pSect(p,y,'New prospects per day'); y-=96;
  const cols=a.newBy.map((v,i)=> v>0?C_BAR:(a.runBy[i]>0?C_BARL:null));
  pChart(p,M,y,CW,92,win.dim,a.newBy,cols,'Dark bars = prospects collected that day · light stubs = Radar ran, nothing new · empty = Radar did not run');

  // bridges + pipeline
  y-=22; const LW=(CW-24)/2, RX=M+LW+24;
  pSect(p,y,'Where your prospects came from',M,M+LW);
  pSect(p,y,'Your pipeline this month',RX,PW-M);
  const top=y-8; let by=top;
  const tops=a.top.slice(0,6), tmax=Math.max(1,...tops.map(t=>t.n));
  if(!tops.length){ by-=20; p.text(M,by+6,'No bridge produced prospects this month.',8,false,C_MUT); }
  for(const t of tops){ by-=20;
    p.text(M,by+9,mrFit(t.b,true,8,LW-60),8,true,C_INK);
    p.rtext(M+LW,by+9,fN(t.n),8,true,C_INK);
    p.rect(M,by+1,LW,5,C_BARBG); p.rect(M,by+1,LW*t.n/tmax,5,C_BAR); }
  if (a.prod_br>tops.length){ by-=12; p.text(M,by+3,`+ ${fN(a.prod_br-tops.length)} more bridges produced prospects`,6.8,false,C_MUT); }
  // funnel
  let fy=top;
  const steps=[['Found',a.new_p,C_INK],['Profile URL resolved',a.new_url,C_BAR],['Filed in Sales Nav lead list',a.listed_new,C_BAR],
               [a.botdog_on?'Sent to Botdog':'Sent to Botdog (not connected)',a.botdog_new,a.botdog_on?C_GOOD:C_MUT]];
  const fmax=Math.max(1,a.new_p);
  for(const s of steps){ fy-=22;
    p.text(RX,fy+10,s[0],8,true,C_INK);
    p.rtext(PW-M,fy+10,`${fN(s[1])}${a.new_p&&s[1]!==a.new_p?`  ·  ${pct(s[1],a.new_p)}%`:''}`,8,true,s[2]);
    p.rect(RX,fy+1,LW,6,C_BARBG); p.rect(RX,fy+1,LW*s[1]/fmax,6,s[2]); }
  fy-=14; p.text(RX,fy+3,`${fN(a.first_deg)} of them are already 1st-degree connections of yours.`,6.8,false,C_MUT);
  y=Math.min(by,fy)-6;

  // detail
  y-=16; pSect(p,y,'The detail'); y-=12;
  const groups=[
    ['PROSPECTS',[['New this month',fN(a.new_p)],[`New in ${win.prevName}`,fN(a.prev_p)],['Total in Radar',fN(a.total_p)]]],
    ['NETWORK',[['Sources',`${fN(a.total_src)}${a.new_src?`  (+${a.new_src})`:''}`],['Bridges',`${fN(a.total_br)}${a.new_br?`  (+${a.new_br})`:''}`],['Bridges filed in Sales Nav',fN(a.br_listed)]]],
    ['ACTIVITY',[['Days Radar ran',`${a.runDays} of ${win.dim}`],['Collection runs',`${fN(a.runs)}${a.run_errors?`  (${a.run_errors} with errors)`:''}`],['Extension',a.ext.version?`v${a.ext.version}${a.ext.stale?'  — outdated':'  — current'}`:'never reported']]],
  ];
  const gw=(CW-2*16)/3;
  groups.forEach((g,gi)=>{ const gx=M+gi*(gw+16);
    p.text(gx,y-2,g[0],6.4,true,C_MUT); p.line(gx,y-6,gx+gw,C_RULE,0.5);
    g[1].forEach((it,ri)=>{ const yy=y-19-ri*15;
      if(ri%2===0) p.rect(gx-4,yy-4,gw+8,15,C_TINT);
      p.text(gx,yy+1,it[0],7.4,false,C_MUT);
      p.rtext(gx+gw,yy+1,it[1],7.6,true, /outdated/.test(it[1])?C_BAD:C_INK); }); });
  y=y-19-3*15-2;

  // coverage
  y-=16; const COVW=CW-170;
  pCoverage(p,M,y,COVW,a);
  p.text(M+COVW+12,y+4.5,`Ran on ${a.runDays} of ${win.dim} days`,8,true,C_INK);
  p.text(M+COVW+12,y-3.5,'green = new prospects · blue = ran, nothing new',6.4,false,C_MUT);

  // recommendations
  y-=18; pSect(p,y,`What to work on in ${MONTHS[(win.m+1)%12]}`); y-=24;
  for(const n of an.notes){
    p.rect(M,y-2,3,20,C_RED);
    p.text(M+12,y+10,mrFit(n[0],true,8.4,CW-14),8.4,true,C_INK);
    p.text(M+12,y+1,mrFit(n[1],false,7.2,CW-14),7.2,false,C_MUT);
    y-=24; }
  pFoot(p,'Radar  ·  radar.gershoncrm.com  ·  warm prospects found through the people you already know',build);
  return {pdf:p, an};
}

// ── ESTATE PAGE (admin) ──────────────────────────────────────────────
function rmEstate(accounts, win, latest){
  const live=accounts.filter(a=>a.hasData), dark=accounts.filter(a=>!a.hasData);
  const sum=k=>accounts.reduce((s,a)=>s+(+a[k]||0),0);
  const E={live,dark, newP:sum('new_p'), prevP:sum('prev_p'), url:sum('new_url'), listed:sum('listed_new'), botdog:sum('botdog_new'),
    newBr:sum('new_br'), newSrc:sum('new_src'), totP:sum('total_p'), totBr:sum('total_br'), totSrc:sum('total_src'),
    runs:accounts.reduce((s,a)=>s+a.runs,0), errs:sum('run_errors'),
    stale:accounts.filter(a=>a.ext.stale), running:accounts.filter(a=>a.runDays>0)};
  E.stopped=live.filter(a=>a.lastRun && a.lastRun<win.dim-2);
  E.noBridges=accounts.filter(a=>!a.hasData && a.total_br===0);
  E.badNames=accounts.filter(a=>(a.top_br||[]).some(x=>x.b && /zur Auswahl hinzufügen$|^Add .* to selection$/.test(x.b)));
  E.notes=[];
  if (E.noBridges.length) E.notes.push([`${E.noBridges.length} accounts signed in and ran, but have no bridges yet.`,
     `${listJoin(E.noBridges.map(a=>a.name))} — no source company added, so there is nothing to scan.`]);
  if (E.stopped.length) E.notes.push([`${listJoin(E.stopped.map(a=>a.name))} stopped running before month end.`,
     E.stopped.map(a=>`${a.name.split(' ')[0]}: last run ${a.lastRun} ${win.mon3}`).join(' · ')+' — Chrome closed or the extension signed out.']);
  if (E.stale.length) E.notes.push([`${E.stale.length} account${E.stale.length===1?' is':'s are'} on an outdated extension.`,
     E.stale.map(a=>`${a.name} v${a.ext.version||'?'}`).join(' · ')+` — current release is v${latest}.`]);
  const dr=accounts.find(a=>a.prod_br===0 && a.total_br>0 && !a.hasData);
  if (dr) E.notes.push([`${dr.name} has ${dr.total_br} bridges but found nothing all month.`, `Ran on ${dr.runDays} days on extension v${dr.ext.version||'?'} — the old build cannot collect; it needs the update.`]);
  if (E.badNames.length) E.notes.push([`Bridge names stored with the German Sales Nav label in ${E.badNames.length} account${E.badNames.length===1?'':'s'}.`,
     `"<Name> zur Auswahl hinzufügen" — same a11y-string bug as the title field. Cleaned for display here; needs a data fix.`]);
  if (!E.notes.length) E.notes.push(['Nothing needs attention.','Every account collected and every extension is current.']);
  return E;
}
function rmEstatePdf(accounts, win, latest, build, generatedAt){
  const p=new MrPdf(PW,PH), E=rmEstate(accounts,win,latest);
  let y=pHead(p,PH-M,'Monthly platform report',win.label,generatedAt);

  y-=56; p.rect(M,y,CW,46,C_TINT); p.rect(M,y,3,46,C_RED);
  p.text(M+14,y+28,`${fN(E.newP)} new prospects from ${E.live.length} of ${accounts.length} accounts.`,12,true,C_INK);
  const l2=[`${E.live.length} of ${accounts.length} accounts produced prospects in ${win.name}`];
  if (E.prevP) l2.push(`${(E.newP/E.prevP).toFixed(1)}× ${win.prevName}`);
  if (E.dark.length) l2.push(`${E.dark.length} ran or signed in without producing anything`);
  p.text(M+14,y+13,l2.join(' · ')+'.',8.6,false,C_INK);

  y-=22; pSect(p,y,'The month at a glance'); y-=68;
  const tw=(CW-3*9)/4;
  const tiles=[
    ['ACCOUNTS PRODUCING', `${E.live.length} / ${accounts.length}`, `${E.running.length} ran at least once`, E.live.length*2>=accounts.length?C_GOOD:C_RED],
    ['NEW PROSPECTS', fN(E.newP), E.prevP?`vs ${fN(E.prevP)} in ${win.prevName}`:'first month', C_GOOD],
    ['FILED IN SALES NAV', `${pct(E.listed,E.newP)}%`, `${fN(E.listed)} of ${fN(E.newP)} new prospects`, C_BAR],
    ['EXTENSIONS CURRENT', `${accounts.length-E.stale.length} / ${accounts.length}`, `current release v${latest}`, E.stale.length?C_RED:C_GOOD],
  ];
  tiles.forEach((t,i)=>{ const x=M+i*(tw+9); pBox(p,x,y,tw,62); p.rect(x,y+59,tw,3,t[3]);
    p.text(x+11,y+44,t[0],6.6,true,C_MUT); p.text(x+11,y+20,t[1],22,true,t[3]); p.text(x+11,y+8,t[2],6.8,false,C_MUT); });

  // accounts table
  y-=26; pSect(p,y,'Accounts'); y-=18;
  const X_COV=M+150, COVW=120, X_DAYS=M+300, X_NEW=M+352, X_PREV=M+398, X_BR=M+440, X_ST=M+452;
  p.rect(M,y-5,CW,16,C_TINT);
  p.text(M,y+1,'ACCOUNT',6.8,true,C_MUT);
  p.text(X_COV,y+1,`DAY 1-${win.dim}`,6.8,true,C_MUT);
  p.rtext(X_DAYS,y+1,'RAN',6.8,true,C_MUT);
  p.rtext(X_NEW,y+1,'NEW',6.8,true,C_MUT);
  p.rtext(X_PREV,y+1,win.prevName.slice(0,3).toUpperCase(),6.8,true,C_MUT);
  p.rtext(X_BR,y+1,'BRIDGES',6.8,true,C_MUT);
  p.text(X_ST,y+1,'STATUS',6.8,true,C_MUT);
  y-=9;
  const shown=accounts.slice().sort((a,b)=>(b.new_p-a.new_p)||(b.runDays-a.runDays)).slice(0,10);
  for(const a of shown){ y-=24;
    p.line(M,y+21,PW-M,C_RULE,0.5);
    const nc=a.hasData?C_INK:C_MUT;
    p.text(M,y+12,mrFit(a.name,true,8.6,144),8.6,true,nc);
    p.text(M,y+3,mrFit(a.email,false,6.4,144),6.4,false,C_MUT);
    pCoverage(p,X_COV,y+8,COVW,a);
    p.rtext(X_DAYS,y+8,`${a.runDays}/${win.dim}`,8.4,false,nc);
    p.rtext(X_NEW,y+8,fN(a.new_p),8.4,true,a.hasData?C_GOOD:C_MUT);
    p.rtext(X_PREV,y+8,fN(a.prev_p),8.0,false,C_MUT);
    p.rtext(X_BR,y+8,fN(a.total_br),8.4,false,nc);
    const st = a.hasData ? (a.lastRun<win.dim-2?'Stopped':'Producing') : (a.total_br===0?'No bridges':(a.runDays?'No yield':'Not running'));
    p.text(X_ST,y+12,st,7.8,true, st==='Producing'?C_GOOD:(st==='Not running'?C_MUT:C_WARN));
    p.text(X_ST,y+3, a.ext.version?`v${a.ext.version} ${a.ext.stale?'outdated':'current'}`:'no extension', 6.4,false, a.ext.stale?C_BAD:C_MUT);
  }
  if(accounts.length>shown.length){ y-=12; p.text(M,y+3,`+ ${accounts.length-shown.length} more accounts`,7,false,C_MUT); }
  p.line(M,y-1,PW-M,C_RULE,0.8);

  // platform totals
  y-=18; pSect(p,y,'Platform totals'); y-=16;
  const rows=[['New prospects',fN(E.newP),fN(E.totP)],['With profile URL',fN(E.url),`${pct(E.url,E.newP)}%`],['Filed in Sales Nav list',fN(E.listed),`${pct(E.listed,E.newP)}%`],
              ['Sent to Botdog',fN(E.botdog),`${pct(E.botdog,E.newP)}%`],['New bridges',fN(E.newBr),fN(E.totBr)],['New sources',fN(E.newSrc),fN(E.totSrc)],
              ['Collection runs',fN(E.runs),`${E.errs} errors`],['Accounts that ran',fN(E.running.length),`of ${accounts.length}`]];
  const colw=(CW-18)/2, HALF=4;
  rows.forEach((r,i)=>{ const ci=i<HALF?0:1, ri=i%HALF, x0=M+ci*(colw+18), yy=y-15-ri*15;
    if(ri===0){ p.text(x0,y-2,'METRIC',6.4,true,C_MUT); p.rtext(x0+colw-70,y-2,win.mon3.toUpperCase(),6.4,true,C_MUT);
      p.rtext(x0+colw,y-2,ci===0&&i===0?'ALL-TIME / SHARE':'ALL-TIME / SHARE',6.4,true,C_MUT); p.line(x0,y-6,x0+colw,C_RULE,0.5); }
    if(ri%2===0) p.rect(x0-4,yy-4.5,colw+8,15,C_TINT);
    p.text(x0,yy,r[0],8,false,C_INK); p.rtext(x0+colw-70,yy,r[1],8,true,C_INK); p.rtext(x0+colw,yy,r[2],8,false,C_MUT); });
  y=y-15-HALF*15-6;

  // needs attention
  y-=14; pSect(p,y,'Needs attention'); y-=26;
  for(const n of E.notes.slice(0,5)){
    if (y<M+18) break;
    p.rect(M,y-2,3,20,C_RED);
    p.text(M+12,y+10,mrFit(n[0],true,8.4,CW-14),8.4,true,C_INK);
    p.text(M+12,y+1,mrFit(n[1],false,7.0,CW-14),7.0,false,C_MUT);
    y-=24; }
  pFoot(p,'Radar  ·  radar.gershoncrm.com  ·  source: Supabase radar (targets, bridges, sources, activity_log)',build);
  return {pdf:p, E};
}

// ── HTML EMAIL (comprehensive body — same content as the PDF) ────────
const F='font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;';
function esc(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
function hSect(t){ return `<tr><td style="${F}padding:22px 0 8px;font-size:11px;font-weight:700;letter-spacing:.06em;color:${HEX.mut};text-transform:uppercase;border-bottom:1px solid ${HEX.rule}">${esc(t)}</td></tr>`; }
function hHead(sub, right, rightSmall){
  return `<tr><td style="padding:0 0 14px;border-bottom:2px solid ${HEX.ink}"><table width="100%" cellpadding="0" cellspacing="0"><tr>
<td style="border-left:4px solid ${HEX.red};padding-left:12px"><div style="${F}font-size:20px;font-weight:800;color:${HEX.ink};letter-spacing:.02em">RADAR</div>
<div style="${F}font-size:13px;color:${HEX.mut}">${esc(sub)}</div></td>
<td align="right" valign="top"><div style="${F}font-size:20px;font-weight:800;color:${HEX.red}">${esc(right)}</div><div style="${F}font-size:11px;color:${HEX.mut}">${esc(rightSmall)}</div></td></tr></table></td></tr>`;
}
function hVerdict(t, s){ return `<tr><td style="padding:16px 0 0"><div style="background:${HEX.tint};border-left:4px solid ${HEX.red};padding:14px 16px">
<div style="${F}font-size:17px;font-weight:700;color:${HEX.ink}">${esc(t)}</div><div style="${F}font-size:14px;color:${HEX.ink};margin-top:4px;line-height:1.45">${esc(s)}</div></div></td></tr>`; }
function hTiles(tiles){
  return `<tr><td style="padding:10px 0 0"><table width="100%" cellpadding="0" cellspacing="6" style="margin:0 -6px"><tr>${tiles.map(t=>
`<td width="25%" valign="top" style="border:1px solid ${HEX.rule};border-top:3px solid ${t[3]};padding:10px 10px 9px">
<div style="${F}font-size:10px;font-weight:700;color:${HEX.mut};letter-spacing:.04em">${esc(t[0])}</div>
<div style="${F}font-size:24px;font-weight:800;color:${t[3]};margin:4px 0 2px">${esc(t[1])}</div>
<div style="${F}font-size:11px;color:${HEX.mut};line-height:1.3">${esc(t[2])}</div></td>`).join('')}</tr></table></td></tr>`;
}
function hBars(rows, max, color){ // rows: [label, value, rightText, color?]
  return rows.map(r=>`<tr><td style="${F}font-size:13px;color:${HEX.ink};font-weight:600;padding:7px 0 3px">${esc(r[0])}</td>
<td align="right" style="${F}font-size:13px;font-weight:700;color:${r[3]||HEX.ink};padding:7px 0 3px;white-space:nowrap">${esc(r[2])}</td></tr>
<tr><td colspan="2" style="padding:0"><div style="background:${HEX.barbg};height:6px"><div style="background:${r[3]||color};height:6px;width:${max?Math.max(0.5,100*r[1]/max).toFixed(1):0}%"></div></div></td></tr>`).join('');
}
function hDays(a, win){ // vertical daily bars as table cells (works in Gmail/Outlook)
  const max=Math.max(1,...a.newBy), H=70;
  const cells=a.newBy.map((v,i)=>{ const h=v>0?Math.max(3,Math.round(H*v/max)):(a.runBy[i]>0?3:0);
    const col=v>0?HEX.bar:HEX.barl;
    return `<td valign="bottom" align="center" style="padding:0 1px;height:${H}px" title="${i+1} ${win.mon3}: ${v}">${h?`<div style="background:${col};height:${h}px;line-height:${h}px;font-size:1px">&nbsp;</div>`:''}</td>`; }).join('');
  const labels=a.newBy.map((v,i)=>`<td align="center" style="${F}font-size:9px;color:${HEX.mut};padding-top:3px">${[1,5,10,15,20,25,win.dim].includes(i+1)?i+1:''}</td>`).join('');
  return `<tr><td style="padding:12px 0 0"><table width="100%" cellpadding="0" cellspacing="0" style="table-layout:fixed;border-bottom:1px solid ${HEX.rule}"><tr>${cells}</tr></table>
<table width="100%" cellpadding="0" cellspacing="0" style="table-layout:fixed"><tr>${labels}</tr></table>
<div style="${F}font-size:11px;color:${HEX.mut};margin-top:4px">Best day: ${a.best?`<b style="color:${HEX.ink}">${fN(a.best.v)}</b> on ${a.best.d} ${win.mon3}`:'—'} · Radar ran on <b style="color:${HEX.ink}">${a.runDays} of ${win.dim}</b> days · light stubs = ran, nothing new</div></td></tr>`;
}
function hStrip(a){ return `<table cellpadding="0" cellspacing="0" style="table-layout:fixed;width:150px"><tr>${a.newBy.map((v,i)=>
  `<td style="padding:0 .5px"><div style="height:9px;background:${v>0?HEX.good:(a.runBy[i]>0?HEX.barl:HEX.rule)};font-size:1px;line-height:9px">&nbsp;</div></td>`).join('')}</tr></table>`; }
function hNotes(notes){ return notes.map(n=>`<tr><td style="padding:10px 0 0"><div style="border-left:3px solid ${HEX.red};padding:2px 0 2px 12px">
<div style="${F}font-size:14px;font-weight:700;color:${HEX.ink}">${esc(n[0])}</div><div style="${F}font-size:13px;color:${HEX.mut};line-height:1.4;margin-top:2px">${esc(n[1])}</div></div></td></tr>`).join(''); }
function hShell(inner, preheader, foot){
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Radar</title></head>
<body style="margin:0;padding:0;background:#EEF0F3">
<div style="display:none;max-height:0;overflow:hidden">${esc(preheader)}</div>
<table width="100%" cellpadding="0" cellspacing="0" style="background:#EEF0F3"><tr><td align="center" style="padding:24px 12px">
<table width="640" cellpadding="0" cellspacing="0" style="max-width:640px;width:100%;background:#fff;border-radius:6px"><tr><td style="padding:28px 28px 24px">
<table width="100%" cellpadding="0" cellspacing="0">${inner}</table></td></tr></table>
<table width="640" cellpadding="0" cellspacing="0" style="max-width:640px;width:100%"><tr><td style="${F}font-size:11px;color:${HEX.mut};padding:14px 28px;line-height:1.5">${foot}</td></tr></table>
</td></tr></table></body></html>`;
}
function hButton(){ return `<tr><td style="padding:22px 0 0"><a href="${APP_URL}" style="${F}display:inline-block;background:${HEX.red};color:#fff;text-decoration:none;font-weight:700;font-size:14px;padding:11px 20px;border-radius:4px">Open Radar</a>
<span style="${F}font-size:12px;color:${HEX.mut};padding-left:10px">The one-page PDF of this report is attached.</span></td></tr>`; }

function rmUserHtml(a, win, latest){
  const an=rmAnalyse(a,win,latest), dP=a.new_p-a.prev_p;
  let h=hHead('Your month of warm prospects', `${win.name} ${win.y}`, a.name);
  h+=hVerdict(an.verdictTitle, an.verdict);
  if (an.wins.length) h+=`<tr><td style="padding:10px 0 0"><table width="100%" cellpadding="0" cellspacing="6" style="margin:0 -6px"><tr>${an.wins.map(w=>
    `<td width="33%" valign="top" style="background:${HEX.goodb};border-left:3px solid ${HEX.good};padding:9px 10px"><div style="${F}font-size:13px;font-weight:700;color:${HEX.good}">${esc(w[0])}</div><div style="${F}font-size:11px;color:${HEX.mut}">${esc(w[1])}</div></td>`).join('')}</tr></table></td></tr>`;
  if (!a.hasData){
    h+=hSect('Your setup — what Radar needs to start finding prospects');
    h+=`<tr><td><table width="100%" cellpadding="0" cellspacing="0">${rmSetup(a,latest).map((r,i)=>`<tr style="background:${i%2?'#fff':HEX.tint}">
<td width="28" style="padding:8px 0 8px 8px"><div style="width:18px;height:18px;line-height:18px;text-align:center;border-radius:3px;background:${r[1]?HEX.good:HEX.red};color:#fff;${F}font-size:12px;font-weight:700">${r[1]?'&#10003;':'!'}</div></td>
<td style="${F}font-size:14px;font-weight:700;color:${HEX.ink};padding:8px">${esc(r[0])}</td><td align="right" style="${F}font-size:12px;color:${r[1]?HEX.mut:HEX.bad};padding:8px">${esc(r[2])}</td></tr>`).join('')}</table></td></tr>`;
    h+=`<tr><td style="padding:12px 0 0"><table cellpadding="0" cellspacing="0"><tr><td>${hStrip(a)}</td><td style="${F}font-size:12px;color:${HEX.mut};padding-left:10px">Radar ran on ${a.runDays} of ${win.dim} days (blue = ran, grey = did not run)</td></tr></table></td></tr>`;
    h+=hSect(`What to do in ${MONTHS[(win.m+1)%12]}`)+hNotes(an.notes)+hButton();
    return hShell(h, `Your Radar month — let's get it producing`, `You receive this because you have a Radar account (${esc(a.email)}). Sent on the 1st of each month, covering the previous month.<br>Radar · radar.gershoncrm.com · by Gershon Consulting`);
  }
  h+=hSect('Your headline numbers');
  h+=hTiles([
    ['NEW PROSPECTS', fN(a.new_p), a.prev_p?`${dP>=0?'+':'−'}${fN(Math.abs(dP))} vs ${win.prevName}`:'first month with data', a.hasData?HEX.good:HEX.mut],
    ['FILED IN SALES NAV', fN(a.listed_new), a.new_p?`${pct(a.listed_new,a.new_p)}% of new prospects`:'nothing to file', HEX.bar],
    ['WITH PROFILE URL', a.new_p?`${pct(a.new_url,a.new_p)}%`:'—', a.new_p?`${fN(a.new_url)} of ${fN(a.new_p)} resolved`:'—', (a.new_p&&a.new_url/a.new_p<0.9)?HEX.warn:HEX.good],
    ['PRODUCTIVE BRIDGES', `${fN(a.prod_br)} / ${fN(a.total_br)}`, a.new_br?`+${fN(a.new_br)} discovered`:'no new bridges', HEX.ink]]);
  h+=hSect('New prospects per day')+hDays(a,win);
  if (a.top.length){
    h+=hSect('Where your prospects came from');
    h+=`<tr><td><table width="100%" cellpadding="0" cellspacing="0">${hBars(a.top.slice(0,6).map(t=>[t.b,t.n,fN(t.n)]), a.top[0].n, HEX.bar)}</table>
${a.prod_br>6?`<div style="${F}font-size:11px;color:${HEX.mut};margin-top:6px">+ ${fN(a.prod_br-6)} more bridges produced prospects</div>`:''}</td></tr>`;
  }
  if (a.hasData){
    h+=hSect('Your pipeline this month');
    const st=[['Found',a.new_p,fN(a.new_p),HEX.ink],['Profile URL resolved',a.new_url,`${fN(a.new_url)} · ${pct(a.new_url,a.new_p)}%`,HEX.bar],
      ['Filed in your Sales Nav lead list',a.listed_new,`${fN(a.listed_new)} · ${pct(a.listed_new,a.new_p)}%`,HEX.bar],
      [a.botdog_on?'Sent to Botdog':'Sent to Botdog (not connected)',a.botdog_new,`${fN(a.botdog_new)} · ${pct(a.botdog_new,a.new_p)}%`,a.botdog_on?HEX.good:HEX.mut]];
    h+=`<tr><td><table width="100%" cellpadding="0" cellspacing="0">${hBars(st.map(s=>[s[0],s[1],s[2],s[3]]), a.new_p, HEX.bar)}</table>
<div style="${F}font-size:11px;color:${HEX.mut};margin-top:6px">${fN(a.first_deg)} of them are already 1st-degree connections of yours.</div></td></tr>`;
  }
  h+=hSect('The detail');
  const det=[['New prospects this month',fN(a.new_p)],[`New prospects in ${win.prevName}`,fN(a.prev_p)],['Total prospects in Radar',fN(a.total_p)],
    ['Sources',`${fN(a.total_src)}${a.new_src?` (+${a.new_src} this month)`:''}`],['Bridges',`${fN(a.total_br)}${a.new_br?` (+${a.new_br} this month)`:''}`],['Bridges filed in Sales Nav',fN(a.br_listed)],
    ['Days Radar ran',`${a.runDays} of ${win.dim}`],['Collection runs',`${fN(a.runs)}${a.run_errors?` (${a.run_errors} with errors)`:''}`],
    ['Chrome extension',a.ext.version?`v${a.ext.version} — ${a.ext.stale?'outdated':'current'}`:'never reported']];
  h+=`<tr><td><table width="100%" cellpadding="0" cellspacing="0">${det.map((r,i)=>`<tr style="background:${i%2?'#fff':HEX.tint}"><td style="${F}font-size:13px;color:${HEX.mut};padding:6px 8px">${esc(r[0])}</td><td align="right" style="${F}font-size:13px;font-weight:700;color:${/outdated/.test(r[1])?HEX.bad:HEX.ink};padding:6px 8px">${esc(r[1])}</td></tr>`).join('')}</table></td></tr>`;
  h+=`<tr><td style="padding:12px 0 0"><table cellpadding="0" cellspacing="0"><tr><td>${hStrip(a)}</td><td style="${F}font-size:12px;color:${HEX.mut};padding-left:10px">Days Radar ran: green = new prospects, blue = ran with nothing new, grey = did not run</td></tr></table></td></tr>`;
  h+=hSect(`What to work on in ${MONTHS[(win.m+1)%12]}`)+hNotes(an.notes)+hButton();
  return hShell(h, `${a.hasData?fN(a.new_p)+' new prospects':'No prospects'} in ${win.name} — your Radar month`,
    `You receive this because you have a Radar account (${esc(a.email)}). Sent on the 1st of each month, covering the previous month.<br>Radar · radar.gershoncrm.com · by Gershon Consulting`);
}

function rmEstateHtml(accounts, win, latest, generatedAt){
  const E=rmEstate(accounts,win,latest);
  let h=hHead('Monthly platform report', `${win.name} ${win.y}`, generatedAt);
  h+=hVerdict(`${fN(E.newP)} new prospects from ${E.live.length} of ${accounts.length} accounts.`,
    `${E.live.length} of ${accounts.length} accounts produced prospects in ${win.name}${E.prevP?` (${(E.newP/E.prevP).toFixed(1)}× ${win.prevName})`:''}. ${E.dark.length} signed in or ran without producing anything.`);
  h+=hSect('The month at a glance');
  h+=hTiles([
    ['ACCOUNTS PRODUCING', `${E.live.length} / ${accounts.length}`, `${E.running.length} ran at least once`, E.live.length*2>=accounts.length?HEX.good:HEX.red],
    ['NEW PROSPECTS', fN(E.newP), E.prevP?`vs ${fN(E.prevP)} in ${win.prevName}`:'first month', HEX.good],
    ['FILED IN SALES NAV', `${pct(E.listed,E.newP)}%`, `${fN(E.listed)} of ${fN(E.newP)}`, HEX.bar],
    ['EXTENSIONS CURRENT', `${accounts.length-E.stale.length} / ${accounts.length}`, `current v${latest}`, E.stale.length?HEX.red:HEX.good]]);
  h+=hSect('Accounts');
  const sorted=accounts.slice().sort((a,b)=>(b.new_p-a.new_p)||(b.runDays-a.runDays));
  h+=`<tr><td><table width="100%" cellpadding="0" cellspacing="0">
<tr style="background:${HEX.tint}">${['Account','Days ran','New','Bridges','Status'].map((t,i)=>`<td ${i&&i<4?'align="right"':''} style="${F}font-size:10px;font-weight:700;color:${HEX.mut};padding:6px 6px;letter-spacing:.04em">${t.toUpperCase()}</td>`).join('')}</tr>
${sorted.map(a=>{ const st=a.hasData?(a.lastRun<win.dim-2?'Stopped':'Producing'):(a.total_br===0?'No bridges':(a.runDays?'No yield':'Not running'));
  const sc=st==='Producing'?HEX.good:(st==='Not running'?HEX.mut:HEX.warn);
  return `<tr><td style="${F}padding:8px 6px;border-bottom:1px solid ${HEX.rule}"><div style="font-size:13px;font-weight:700;color:${a.hasData?HEX.ink:HEX.mut}">${esc(a.name)}</div><div style="font-size:11px;color:${HEX.mut}">${esc(a.email)}</div><div style="padding-top:4px">${hStrip(a)}</div></td>
<td align="right" style="${F}font-size:13px;color:${HEX.ink};padding:8px 6px;border-bottom:1px solid ${HEX.rule}">${a.runDays}/${win.dim}</td>
<td align="right" style="${F}font-size:13px;font-weight:700;color:${a.hasData?HEX.good:HEX.mut};padding:8px 6px;border-bottom:1px solid ${HEX.rule}">${fN(a.new_p)}<div style="font-size:10px;font-weight:400;color:${HEX.mut}">${win.prevName.slice(0,3)} ${fN(a.prev_p)}</div></td>
<td align="right" style="${F}font-size:13px;color:${HEX.ink};padding:8px 6px;border-bottom:1px solid ${HEX.rule}">${fN(a.total_br)}</td>
<td style="${F}padding:8px 6px;border-bottom:1px solid ${HEX.rule}"><div style="font-size:12px;font-weight:700;color:${sc}">${st}</div><div style="font-size:11px;color:${a.ext.stale?HEX.bad:HEX.mut}">${a.ext.version?`v${a.ext.version} ${a.ext.stale?'outdated':'current'}`:'no extension'}</div></td></tr>`;}).join('')}
</table></td></tr>`;
  h+=hSect('Platform totals');
  const rows=[['New prospects',fN(E.newP),`${fN(E.totP)} all-time`],['With profile URL',fN(E.url),`${pct(E.url,E.newP)}%`],['Filed in Sales Nav list',fN(E.listed),`${pct(E.listed,E.newP)}%`],
    ['Sent to Botdog',fN(E.botdog),`${pct(E.botdog,E.newP)}%`],['New bridges',fN(E.newBr),`${fN(E.totBr)} all-time`],['New sources',fN(E.newSrc),`${fN(E.totSrc)} all-time`],
    ['Collection runs',fN(E.runs),`${E.errs} with errors`]];
  h+=`<tr><td><table width="100%" cellpadding="0" cellspacing="0">${rows.map((r,i)=>`<tr style="background:${i%2?'#fff':HEX.tint}"><td style="${F}font-size:13px;color:${HEX.mut};padding:6px 8px">${r[0]}</td><td align="right" style="${F}font-size:13px;font-weight:700;color:${HEX.ink};padding:6px 8px">${r[1]}</td><td align="right" style="${F}font-size:12px;color:${HEX.mut};padding:6px 8px">${r[2]}</td></tr>`).join('')}</table></td></tr>`;
  h+=hSect('Needs attention')+hNotes(E.notes)+hButton();
  return hShell(h, `${fN(E.newP)} new prospects · ${E.live.length}/${accounts.length} accounts producing`,
    `Radar internal report for report@gershonconsulting.com. Each user also received their own one-page report at their registered email.<br>Radar · radar.gershoncrm.com`);
}

function rmSubjects(a, win, E){
  // 2026-12-01 — subject standard: TOOL by Gershon.AI - CLIENT - What - Major elements.
  const what = `${win.name} ${win.y} report`;
  return {
    estate: gaSubject('Radar', 'All clients', what, [`${fN(E.newP)} new prospects`, `${E.live.length}/${E.live.length+E.dark.length} accounts producing`]),
    user: gaSubject('Radar', clientOf(a.name, a.email, a.owner_key), what, [personOf(a.name), a.hasData ? `${fN(a.new_p)} new prospects` : '⚠ 0 prospects']),
  };
}

export { rmWindow, rmAccount, rmAnalyse, rmUserPdf, rmEstatePdf, rmEstate, rmUserHtml, rmEstateHtml, rmSubjects };
