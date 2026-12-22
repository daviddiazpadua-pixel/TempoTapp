/* TempoTapp exact score reader (vector + text layer).
 * Digitally engraved PDFs (Sibelius, Dorico, MuseScore, Finale, LilyPond…) store staff lines and barlines as
 * real lines and store time signatures, tempo marks and measure numbers as text in a music font. Reading those
 * directly gives exact measures; the image reader is only needed for scans. Everything here is pure JS, no network.
 * Coordinates returned are page fractions (0..1, top-left origin) like the image reader's boxes.
 */
(function(root){
'use strict';
// ---------- glyph tables ----------
// Opus/Helsinki/Maestro/Engraver (Sibelius, Finale legacy) put music symbols on ASCII/Latin-1 code points;
// SMuFL fonts (Bravura, Leland, Petaluma, Finale Maestro SMuFL, Dorico, MuseScore 4) use the private-use area.
const NOTEHEAD=new Set(['œ','˙','w','W','Ï','ú','Ú','¿','Ñ','Ò']),REST=new Set(['Œ','‰','≈','Ó','∑','®','Ô','Â','Ê','Î']);
const isSmufl=c=>c>=0xE000&&c<=0xF8FF;
const smuflKind=c=>(c>=0xE0A0&&c<=0xE0FF)?'note':(c>=0xE4E0&&c<=0xE4FF)?'rest':(c>=0xE080&&c<=0xE089)?'tsdigit':(c===0xE08A)?'common':(c===0xE08B)?'cut':(c>=0xE050&&c<=0xE07F)?'clef':(c>=0xECA0&&c<=0xECB6)?'metnote':(c===0xECB7)?'metdot':(c>=0xE260&&c<=0xE26F)?'acc':(c>=0xE4C0&&c<=0xE4CF)?'fermata':null;
const MET_SMUFL={0xECA0:8,0xECA2:4,0xECA3:2,0xECA4:2,0xECA5:1,0xECA6:1,0xECA7:.5,0xECA8:.5,0xECA9:.25,0xECAA:.25,0xECAB:.125,0xECAC:.125};
const MET_UNI={'♩':1,'♪':.5,'\u{1D15F}':1,'\u{1D15E}':2,'\u{1D15D}':4,'\u{1D160}':.5,'\u{1D161}':.25};
// v1.10.1 Sibelius music fonts (Opus family) are not SMuFL: translate the few symbols the rhythm reader needs.
const OPUS_SMUFL={0x57:0xE0A0,0x77:0xE0A2,0x2D9:0xE0A3,0x153:0xE0A4,0x2211:0xE4E3,0xD3:0xE4E4,0x152:0xE4E5,0x2030:0xE4E6,0x2248:0xE4E7,0xAE:0xE4E8,0x6A:0xE240,0x4A:0xE241,0x72:0xE242,0x52:0xE243,0xBF:0xE0A9};
const MET_OPUS={q:1,e:.5,h:2,w:4,x:.25,Q:1,E:.5,H:2};
const TEMPO_WORDS=[['prestissimo',200],['presto',176],['vivacissimo',172],['vivace',156],['allegro molto',152],['allegro assai',152],['allegro moderato',116],['allegretto',112],['allegro',132],['moderato',104],['andantino',92],['andante',84],['adagietto',72],['adagio',66],['larghetto',60],['lento',52],['largo',50],['grave',40]];
const isMusicFont=n=>/opus|maestro|helsinki|engraver|petrucci|jazz|inkpen|reprise|norfolk|pmw|bravura|leland|petaluma|sebastian|gootville|leipzig|finale ?maestro|finale ?ash|finale ?jazz|broadway|golden|emmentaler|feta|musejazz|november|smufl|sonata|toccata|kousaku|musescore|mscore|academico|edwin|ekmelos|gonville|lilyjazz/i.test(n||'');

// ---------- extraction ----------
function mul(A,B){return[A[0]*B[0]+A[2]*B[1],A[1]*B[0]+A[3]*B[1],A[0]*B[2]+A[2]*B[3],A[1]*B[2]+A[3]*B[3],A[0]*B[4]+A[2]*B[5]+A[4],A[1]*B[4]+A[3]*B[5]+A[5]]}
function ap(M,x,y){return[M[0]*x+M[2]*y+M[4],M[1]*x+M[3]*y+M[5]]}
async function extractPage(page,OPS){
  const vp=page.getViewport({scale:1}),W=vp.width,H=vp.height,V=vp.transform,ol=await page.getOperatorList();
  const segs=[],fills=[],glyphs=[];let ctm=V,stack=[],lw=1,pending=null,imgArea=0;
  // v1.10 text state, so each glyph of a music font gets its own exact position (pdf.js joins neighbouring glyphs into one
  // text item and only reports the item's start, which is not precise enough to read rhythm)
  let opus=0,tm=[1,0,0,1,0,0],tlm=[1,0,0,1,0,0],fsz=0,csp=0,wsp=0,hsc=1,lead=0,rise=0;const I6=[1,0,0,1,0,0];
  const fn=ol.fnArray,args=ol.argsArray;
  for(let i=0;i<fn.length;i++){const f=fn[i],a=args[i];
    if(f===OPS.save)stack.push([ctm,lw]);else if(f===OPS.restore){const s=stack.pop();if(s){ctm=s[0];lw=s[1]}}
    else if(f===OPS.transform)ctm=mul(ctm,a);
    else if(f===OPS.paintFormXObjectBegin){stack.push([ctm,lw]);if(Array.isArray(a?.[0])&&a[0].length===6)ctm=mul(ctm,a[0])}
    else if(f===OPS.paintFormXObjectEnd){const s=stack.pop();if(s){ctm=s[0];lw=s[1]}}
    else if(f===OPS.setLineWidth)lw=a[0];
    else if(f===OPS.beginText){tm=I6.slice();tlm=I6.slice()}
    else if(f===OPS.setFont){fsz=Number(a[1])||0;let nm='';try{const o=page.commonObjs.get(a[0]);nm=String(o?.name||'')}catch{}const n2=nm.replace(/^[A-Z]{6}\+/,'');opus=/(Opus|Helsinki|Reprise|Inkpen2)(\s?Std)?$/i.test(n2)?1:/(Opus|Helsinki|Reprise|Inkpen2)\s?Special(\s?Std)?$/i.test(n2)?2:0}
    else if(f===OPS.setCharSpacing)csp=Number(a[0])||0;else if(f===OPS.setWordSpacing)wsp=Number(a[0])||0;else if(f===OPS.setHScale)hsc=(Number(a[0])||100)/100;else if(f===OPS.setLeading)lead=-(Number(a[0])||0);else if(f===OPS.setTextRise)rise=Number(a[0])||0;
    else if(f===OPS.setTextMatrix){const q=a.length>=6?a:(a[0]||I6);tm=[q[0],q[1],q[2],q[3],q[4],q[5]];tlm=tm.slice()}
    else if(f===OPS.moveText){tlm=mul(tlm,[1,0,0,1,a[0],a[1]]);tm=tlm.slice()}
    else if(f===OPS.setLeadingMoveText){lead=a[1];tlm=mul(tlm,[1,0,0,1,a[0],a[1]]);tm=tlm.slice()}
    else if(f===OPS.nextLine){tlm=mul(tlm,[1,0,0,1,0,lead]);tm=tlm.slice()}
    else if(f===OPS.showText||f===OPS.showSpacedText){const arr=Array.isArray(a[0])?a[0]:[];let dx=0;const M=mul(ctm,tm),sx=Math.hypot(M[0],M[1])||1;
      for(const g of arr){if(typeof g==='number'){dx-=g/1000*fsz*hsc;continue}if(!g||typeof g!=='object')continue;
        const w=(Number(g.width)||0)/1000*fsz*hsc,u=typeof g.unicode==='string'?g.unicode.codePointAt(0):0;
        const uu=(u>=0xE000&&u<=0xF8FF)?u:opus===1?(OPUS_SMUFL[u]||0):(opus===2&&u===0x2122)?0xE1E7:0;
        if(uu){const P=ap(M,dx,rise);glyphs.push({c:uu,x:P[0],y:P[1],w:w*sx,size:fsz*sx})}
        dx+=w+csp*hsc+(g.isSpace?wsp*hsc:0)}
      tm=mul(tm,[1,0,0,1,dx,0])}
    else if(f===OPS.paintImageXObject||f===OPS.paintInlineImageXObject||f===OPS.paintImageMaskXObject||f===OPS.paintImageXObjectRepeat){const sc=Math.abs(ctm[0]*ctm[3]-ctm[1]*ctm[2]);imgArea+=sc}
    // a path can be built over several constructPath ops before it is painted: keep them together
    else if(f===OPS.constructPath){(pending=pending||{pieces:[]}).pieces.push({ops:a[0],co:a[1],ctm})}
    else if(pending&&(f===OPS.stroke||f===OPS.closeStroke||f===OPS.fill||f===OPS.eoFill||f===OPS.fillStroke||f===OPS.eoFillStroke||f===OPS.closeFillStroke||f===OPS.closeEOFillStroke||f===OPS.endPath)){
      const stroke=f===OPS.stroke||f===OPS.closeStroke||f===OPS.fillStroke||f===OPS.eoFillStroke||f===OPS.closeFillStroke||f===OPS.closeEOFillStroke,fill=f===OPS.fill||f===OPS.eoFill||f===OPS.fillStroke||f===OPS.eoFillStroke||f===OPS.closeFillStroke||f===OPS.closeEOFillStroke;
      if(f!==OPS.endPath)emitPath(pending,stroke,fill,lw,segs,fills);pending=null}
  }
  const tc=await page.getTextContent(),text=[];
  for(const it of tc.items){if(!it.str||!it.str.trim())continue;let font=it.fontName;try{const o=page.commonObjs.get(it.fontName);font=o?.name||o?.loadedName||font}catch{}
    const t=it.transform,P=ap(V,t[4],t[5]),size=Math.hypot(t[2],t[3])||Math.hypot(t[0],t[1]);text.push({s:it.str,x:P[0],y:P[1],size,w:it.width||size*.5*it.str.length,font,music:isMusicFont(font)})}
  return{W,H,segs,fills,text,glyphs,imageCover:imgArea/(W*H)};
}
function emitPath(p,stroke,fill,lw,segs,fills){
  let cur=null,start=null;const scale=Math.hypot(p.pieces[0].ctm[0],p.pieces[0].ctm[1])||1,w=lw*scale;
  const sub=[];// polygon points for fill bbox
  for(const {ops,co,ctm} of p.pieces){let k=0;for(const op of ops){
    if(op===13){cur=ap(ctm,co[k],co[k+1]);start=cur;k+=2;sub.push([cur])}
    else if(op===14){const n=ap(ctm,co[k],co[k+1]);k+=2;if(stroke&&cur)segs.push({x0:cur[0],y0:cur[1],x1:n[0],y1:n[1],w});cur=n;sub.length&&sub.at(-1).push(n)}
    else if(op===15){const n=ap(ctm,co[k+4],co[k+5]);k+=6;cur=n;sub.length&&sub.at(-1).push(n,null)}
    else if(op===16||op===17){const n=ap(ctm,co[k+2],co[k+3]);k+=4;cur=n;sub.length&&sub.at(-1).push(n,null)}
    else if(op===18){if(stroke&&cur&&start)segs.push({x0:cur[0],y0:cur[1],x1:start[0],y1:start[1],w});cur=start}
    else if(op===19){const x=co[k],y=co[k+1],ww=co[k+2],hh=co[k+3];k+=4;const q=[ap(ctm,x,y),ap(ctm,x+ww,y),ap(ctm,x+ww,y+hh),ap(ctm,x,y+hh)];sub.push(q);if(stroke)for(let j=0;j<4;j++)segs.push({x0:q[j][0],y0:q[j][1],x1:q[(j+1)%4][0],y1:q[(j+1)%4][1],w})}
  }}
  if(fill)for(const s of sub){const P=s.filter(Boolean);if(P.length<3)continue;const curved=s.includes(null);let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9;for(const[x,y]of P){x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y)}fills.push({x0,x1,y0,y1,curved,n:P.length,pts:!curved&&P.length<=8?P:undefined})}
}

// ---------- analysis ----------
function median(a){if(!a.length)return 0;const s=[...a].sort((p,q)=>p-q);return s[s.length>>1]}
function hLines(raw){
  const L=[];
  for(const s of raw.segs){if(Math.abs(s.y1-s.y0)<=Math.max(.35,s.w*.6)&&Math.abs(s.x1-s.x0)>4)L.push({x0:Math.min(s.x0,s.x1),x1:Math.max(s.x0,s.x1),y:(s.y0+s.y1)/2})}
  for(const f of raw.fills){const h=f.y1-f.y0,w=f.x1-f.x0;if(!f.curved&&h<=1.6&&w>8&&w>h*12)L.push({x0:f.x0,x1:f.x1,y:(f.y0+f.y1)/2})}
  // join collinear pieces (staff lines drawn per measure)
  L.sort((a,b)=>a.y-b.y||a.x0-b.x0);const out=[];
  for(const l of L){const m=out.find(o=>Math.abs(o.y-l.y)<.4&&l.x0<=o.x1+.6&&l.x1>=o.x0-.6);if(m){m.x0=Math.min(m.x0,l.x0);m.x1=Math.max(m.x1,l.x1);m.y=(m.y+l.y)/2}else out.push({...l})}
  return out}
function vLines(raw){
  const L=[];
  for(const s of raw.segs){if(Math.abs(s.x1-s.x0)<=Math.max(.35,s.w*.6)&&Math.abs(s.y1-s.y0)>3)L.push({x:(s.x0+s.x1)/2,y0:Math.min(s.y0,s.y1),y1:Math.max(s.y0,s.y1),w:s.w})}
  for(const f of raw.fills){const h=f.y1-f.y0,w=f.x1-f.x0;if(!f.curved&&w<=7&&h>6&&h>w*3)L.push({x:(f.x0+f.x1)/2,y0:f.y0,y1:f.y1,w})}
  L.sort((a,b)=>a.x-b.x||a.y0-b.y0);const out=[];
  for(const l of L){const m=out.find(o=>Math.abs(o.x-l.x)<.5&&l.y0<=o.y1+1.2&&l.y1>=o.y0-1.2);if(m){m.y0=Math.min(m.y0,l.y0);m.y1=Math.max(m.y1,l.y1);m.w=Math.max(m.w,l.w)}else out.push({...l})}
  return out}
function findStaves(H){
  const long=H.filter(l=>l.x1-l.x0>40).sort((a,b)=>a.y-b.y),used=new Set(),staves=[];
  for(let i=0;i<long.length;i++){if(used.has(i))continue;const a=long[i];
    // try every next line as the 2nd line, then require 3 more at the same spacing with overlapping x
    for(let j=i+1;j<long.length;j++){const b=long[j],sp=b.y-a.y;if(sp<2)continue;if(sp>14)break;const same=(p,q)=>Math.abs(p.x0-q.x0)<=Math.max(2,sp)&&Math.abs(p.x1-q.x1)<=Math.max(2,sp);if(!same(a,b))continue;
      const idx=[i,j];for(let k=2;k<5;k++){const want=a.y+sp*k;let best=-1;for(let q=j+1;q<long.length;q++){const c=long[q];if(c.y>want+sp*.2)break;if(Math.abs(c.y-want)<=sp*.12&&same(a,c)&&!used.has(q)){best=q;break}}if(best<0)break;idx.push(best)}
      if(idx.length===5){idx.forEach(q=>used.add(q));const ls=idx.map(q=>long[q]);staves.push({top:ls[0].y,bottom:ls[4].y,sp:(ls[4].y-ls[0].y)/4,x0:median(ls.map(l=>l.x0)),x1:median(ls.map(l=>l.x1)),lines:ls.map(l=>l.y)});break}}}
  return staves.sort((a,b)=>a.top-b.top)}
function analyzePage(raw){
  const {W,H}=raw,Hl=hLines(raw),Vl=vLines(raw),staves=findStaves(Hl);const _vl=Vl,_fills=raw.fills;
  const res={W,H,staves,systems:[],text:raw.text,ok:false,imageCover:raw.imageCover||0,vl:_vl,fills:_fills,hl:Hl,glyphs:raw.glyphs};if(!staves.length)return res;
  const sp=median(staves.map(s=>s.sp)),tol=Math.max(.6,sp*.3),etol=Math.max(.3,sp*.07);
  const near=(v,t)=>Math.abs(v-t)<=tol;
  // systems: staves joined by a vertical line whose ends sit on a staff's top and a lower staff's bottom
  const parent=staves.map((_,i)=>i),find=i=>parent[i]===i?i:(parent[i]=find(parent[i]));
  for(const v of Vl){const ti=staves.findIndex(s=>near(v.y0,s.top)&&v.x>=s.x0-sp*3&&v.x<=s.x1+sp),bi=staves.findIndex(s=>near(v.y1,s.bottom)&&v.x>=s.x0-sp*3&&v.x<=s.x1+sp);if(ti>=0&&bi>ti)for(let k=ti+1;k<=bi;k++)parent[find(k)]=find(ti)}
  // v1.9.1 (advisor review): engraved piano PDFs whose barlines are drawn per staff (no line spans the pair)
  // used to come out as two systems per line. Join a staff with the one below when most of their barline
  // x positions coincide (vertical lines ending on each staff's own top and bottom), the same cue the
  // image reader uses; staves already joined by a drawn system line are left alone.
  {const barsOf=s=>Vl.filter(v=>Math.abs(v.y0-s.top)<=tol&&Math.abs(v.y1-s.bottom)<=tol&&v.x>=s.x0-sp&&v.x<=s.x1+sp).map(v=>v.x);
    // the pair's gap must be short for this page (below the median staff gap, or under 7 sp): evenly spaced
    // measures on every line of a simple piece also align, and must not join single staves into systems
    const allGaps=staves.slice(1).map((c,i)=>c.top-staves[i].bottom),medGap=median(allGaps),shortGap=(a,c)=>{const g=c.top-a.bottom;return g<sp*7||(allGaps.length>=3&&g<=medGap*.9)};
    for(let i=0;i+1<staves.length;i++){const a=staves[i],c=staves[i+1];if(find(i)===find(i+1))continue;
      const ga=Object.values(staves.reduce((o,_,k)=>{(o[find(k)]=o[find(k)]||[]).push(k);return o},{}));
      if(ga.find(g=>g.includes(i)).length>1||ga.find(g=>g.includes(i+1)).length>1)continue;
      const xa=barsOf(a),xc=barsOf(c);if(xa.length<2||xc.length<2)continue;
      const aligned=xa.filter(x=>xc.some(y=>Math.abs(x-y)<=Math.max(1,sp*.3))).length;
      if(aligned>=2&&aligned>=.6*Math.min(xa.length,xc.length)&&Math.abs(a.x0-c.x0)<sp*2&&shortGap(a,c))parent[find(i+1)]=find(i)}}
  const groups={};staves.forEach((s,i)=>{(groups[find(i)]=groups[find(i)]||[]).push(s)});
  const systems=Object.values(groups).map(st=>({staves:st.sort((a,b)=>a.top-b.top)})).sort((a,b)=>a.staves[0].top-b.staves[0].top);
  for(const sys of systems){const st=sys.staves;sys.top=st[0].top;sys.bottom=st.at(-1).bottom;sys.x0=Math.min(...st.map(s=>s.x0));sys.x1=Math.max(...st.map(s=>s.x1));sys.sp=median(st.map(s=>s.sp));
    // barline candidates: vertical lines whose ends sit exactly on staff boundary lines
    const cand=[];for(const v of Vl){if(v.x<sys.x0+sys.sp*.4||v.x>sys.x1+sys.sp*.6)continue;const cov=[];for(let k=0;k<st.length;k++){const s=st[k];if(v.y0<=s.top+tol&&v.y1>=s.bottom-tol)cov.push(k)}if(!cov.length)continue;
      const topOk=st.some(s=>Math.abs(v.y0-s.top)<=etol),botOk=st.some(s=>Math.abs(v.y1-s.bottom)<=etol);if(!topOk||!botOk)continue;cand.push({x:v.x,cov,w:v.w})}
    cand.sort((a,b)=>a.x-b.x);const ex=[];for(const c of cand){const l=ex.at(-1);if(l&&c.x-l.x<=Math.max(.6,c.w)){l.cov=new Set([...l.cov,...c.cov]);l.w=Math.max(l.w,c.w)}else ex.push({x:c.x,cov:new Set(c.cov),w:c.w})}
    const need=Math.max(1,st.length-Math.floor(st.length/3)),ok=ex.filter(c=>c.cov.size>=need),cl=[];
    for(const c of ok){const last=cl.at(-1);if(last&&c.x-last.x1<=sys.sp*1.2){last.x1=c.x;last.n++;last.w=Math.max(last.w,c.w)}else cl.push({x0:c.x,x1:c.x,n:1,w:c.w})}
    sys.bars=cl.map(c=>({x0:c.x0,x1:c.x1,double:c.n>1,thick:c.w>sys.sp*.3}));
    // the system's right edge always closes the last measure
    if(!sys.bars.length||sys.x1-sys.bars.at(-1).x1>sys.sp*1.5)sys.bars.push({x0:sys.x1,x1:sys.x1,implied:true});
  }
  res.systems=systems.filter(s=>s.bars.length);res.sp=sp;res.ok=res.systems.length>0;
  readText(res);return res}

// ---------- text layer: measure numbers, time signatures, tempo marks, titles ----------
function tokens(items,gapF=.45){// join adjacent glyphs of the same font/size/baseline into words
  const it=[...items].sort((a,b)=>Math.round(a.y)-Math.round(b.y)||a.x-b.x),out=[];
  for(const t of it){const l=out.at(-1);if(l&&l.font===t.font&&Math.abs(l.size-t.size)<.3&&Math.abs(l.y-t.y)<l.size*.25&&t.x-(l.x+l.w)<l.size*gapF&&t.x>=l.x){l.s+=(t.x-(l.x+l.w)>l.size*.18&&!/\s$/.test(l.s)?' ':'')+t.s;l.w=t.x+t.w-l.x}else out.push({...t})}
  return out}
// ---------- v1.10 rhythm: how long every note and rest lasts, staff by staff, so a beat can be put exactly where it
// falls. Works on notation drawn with a SMuFL music font (noteheads, rests, flags and dots are text; stems are lines;
// beams are filled shapes). Returns, per staff of the system, the events of the measure as [quarters, x]; a whole-bar
// rest is [-1, x]. The app only trusts a staff whose lengths add up to exactly one measure. ----------
// height of the middle of a beam at a given x (beams slant; pieces of one beam level share this height)
function beamYAt(f,x){const P=f.pts;if(!P||P.length<3)return(f.y0+f.y1)/2;const xx=Math.max(f.x0,Math.min(f.x1,x));let lo=1e9,hi=-1e9;for(let i=0;i<P.length;i++){const A=P[i],B=P[(i+1)%P.length];if(Math.abs(A[0]-B[0])<1e-6){if(Math.abs(A[0]-xx)<.6){lo=Math.min(lo,A[1],B[1]);hi=Math.max(hi,A[1],B[1])}continue}const t=(xx-A[0])/(B[0]-A[0]);if(t<-1e-6||t>1+1e-6)continue;const y=A[1]+(B[1]-A[1])*t;lo=Math.min(lo,y);hi=Math.max(hi,y)}return lo>hi?(f.y0+f.y1)/2:(lo+hi)/2}
function readRhythm(res,sys,m){
  const sp=sys.sp,gl=(res.gl||[]).filter(g=>g.x>m.x0+sp*.3&&g.x<m.x1-sp*.2&&g.y>=sys.top-sp*6&&g.y<=sys.bottom+sp*6);if(!gl.length)return[];
  const staffOf=g=>{let best=-1,bd=1e9;sys.staves.forEach((s,i)=>{const d=g.y<s.top?s.top-g.y:g.y>s.bottom?g.y-s.bottom:0;if(d<bd){bd=d;best=i}});return bd<=sp*5?best:-1};
  const heads=gl.filter(g=>(g.c>=0xE0A0&&g.c<=0xE0A4)||(g.c>=0xE4E2&&g.c<=0xE4E9)),flags=gl.filter(g=>g.c>=0xE240&&g.c<=0xE24F),dots=gl.filter(g=>g.c===0xE1E7);
  const stems=(res.vl||[]).filter(l=>l.x>m.x0-sp&&l.x<m.x1+sp&&l.y1-l.y0>=sp*1.8&&l.y1-l.y0<=sp*14);
  const beams=(res.fills||[]).filter(f=>!f.curved&&f.x1-f.x0>=sp*.9&&f.y1-f.y0>=sp*.25&&f.y1-f.y0<=sp*4&&f.x1>m.x0-sp&&f.x0<m.x1+sp);
  const out=[];
  sys.staves.forEach((st,si)=>{const hs=heads.filter(g=>staffOf(g)===si).sort((a,b)=>a.x-b.x);if(!hs.length)return;
    const colsG=[];for(const h of hs){const c=colsG[colsG.length-1];if(c&&h.x-c[c.length-1].x<=sp*.7)c.push(h);else colsG.push([h])}
    const ev=[];
    for(const col of colsG){const x=col.reduce((a,g)=>a+g.x,0)/col.length,rest=col.find(g=>g.c>=0xE4E2);let d;
      if(rest){d=rest.c===0xE4E2?8:rest.c===0xE4E3?(colsG.length===1?-1:4):4/Math.pow(2,rest.c-0xE4E3)}
      else{const kind=Math.min(...col.map(g=>g.c));
        if(kind<=0xE0A1)d=8;else if(kind===0xE0A2)d=4;else if(kind===0xE0A3)d=2;
        else{d=1;const ys=col.map(g=>g.y),ymin=Math.min(...ys),ymax=Math.max(...ys);
          const stem=stems.filter(l=>Math.abs(l.x-x)<=sp*.95&&l.y0<=ymax+sp*.5&&l.y1>=ymin-sp*.5).sort((a,b)=>Math.abs(a.x-x)-Math.abs(b.x-x))[0];
          if(stem){const up=(ymin+ymax)/2-stem.y0>stem.y1-(ymin+ymax)/2,tip=up?stem.y0:stem.y1,dir=up?1:-1;// dir points from the tip back to the notehead
            const fl=flags.filter(g=>(g.x0??g.x-sp*.5)-stem.x>=-sp*.45&&(g.x0??g.x-sp*.5)-stem.x<=sp*.45&&Math.abs(g.y-tip)<=sp*1.3)[0];
            if(fl)d=.5/Math.pow(2,(fl.c-0xE240)>>1);
            else{const a=Math.min(tip-sp*.4*dir,tip+sp*2.4*dir),b=Math.max(tip-sp*.4*dir,tip+sp*2.4*dir);
              const lv=[];for(const f of beams){if(!(stem.x>=f.x0-sp*.35&&stem.x<=f.x1+sp*.35&&f.y1>=a&&f.y0<=b))continue;const y=beamYAt(f,stem.x);if(y<a||y>b)continue;if(!lv.some(q=>Math.abs(q-y)<sp*.4))lv.push(y)}if(lv.length)d=1/Math.pow(2,Math.min(4,lv.length))}}}}
      if(d>0){const right=Math.max(...col.map(g=>g.x)),nd=new Set(dots.filter(g=>g.x>right&&g.x<right+sp*2.6&&col.some(h=>Math.abs(g.y-h.y)<=sp*.8)).map(g=>Math.round(g.x/(sp*.4)))).size;if(nd===1)d*=1.5;else if(nd>=2)d*=1.75}
      ev.push([d,x])}
    out.push(ev)});
  return out}
// ---------- v1.12 whole-measure rhythm solver ----------
// A piano staff often carries two voices, chords that cross staves, tuplets and grace notes, so the lengths on one staff
// rarely add up on their own. This reads every note and rest of the measure (all staves, all voices), then works out the
// one timing in which every voice fills the bar and everything printed in one column sounds together. Result:
// [[position in the measure 0..1, x], ...] or null when no single timing fits (the app then spaces the beats evenly).
const TK=10080; // ticks per quarter: exact for 32nds inside triplets, quintuplets and septuplets
function measureEvents(res,sys,m){
  const sp=sys.sp,inM=g=>g.x>m.x0+sp*.3&&g.x<m.x1-sp*.2&&g.y>=sys.top-sp*8&&g.y<=sys.bottom+sp*8,all=(res.gl||[]).filter(inM).map(g=>g.c>=0xE0A0&&g.c<=0xE0FF&&Number.isFinite(g.x0)?{...g,x:g.x0+Math.min(g.w/2,sp*(g.c<=0xE0A2?.95:.68))}:g);if(!all.length)return null;
  const isRest=g=>g.c>=0xE4E2&&g.c<=0xE4E9,isHead=g=>(g.c>=0xE0A0&&g.c<=0xE0A4)||g.c===0xE0A9;
  const big=Math.max(...all.filter(g=>isHead(g)||isRest(g)).map(g=>g.size||0),res.glSize||0);
  const small=g=>g.size&&g.size<big*.9,heads=all.filter(g=>isHead(g)&&!small(g)),rests=all.filter(g=>isRest(g)&&!small(g)),flags=all.filter(g=>g.c>=0xE240&&g.c<=0xE24F&&!small(g)),dots=all.filter(g=>g.c===0xE1E7);
  const cue=all.some(g=>isHead(g)&&g.size<big*.9&&g.size>=big*.7);
  const staffOf=y=>{let best=0,bd=1e9;sys.staves.forEach((s,i)=>{const d=y<s.top?s.top-y:y>s.bottom?y-s.bottom:0;if(d<bd){bd=d;best=i}});return best};
  const stems=(res.vl||[]).filter(l=>l.x>m.x0+sp*.1&&l.x<m.x1+sp*.1&&l.y1-l.y0>=sp*1.6&&l.y1-l.y0<=sp*26&&l.w<sp*.4).map(l=>({...l,h:[]}));
  const beams=(res.fills||[]).filter(f=>!f.curved&&f.x1-f.x0>=sp*.7&&f.y1-f.y0>=sp*.25&&f.y1-f.y0<=sp*6&&f.x1>m.x0-sp&&f.x0<m.x1+sp);
  const hw=g=>Math.max(sp*.45,Math.min(sp*.68,(g.w||sp*1.2)/2));
  const whole=[];
  for(const h of heads){if(h.c<=0xE0A2){whole.push(h);continue}
    const t=stems.filter(l=>Math.abs(Math.abs(l.x-h.x)-hw(h))<=sp*(h.c===0xE0A9?.7:.28)&&h.y>=l.y0-sp*.45&&h.y<=l.y1+sp*.45);h.st=t;for(const l of t)l.h.push(h)}
  for(const l of stems){if(!l.h.length)continue;const ys=l.h.map(h=>h.y),lo=Math.max(...ys),hi=Math.min(...ys),up=l.y1-lo,dn=hi-l.y0; // distance from the outer heads to each end
    l.up=dn>=up;l.tip=l.up?l.y0:l.y1}
  // a head touching two stems belongs to both only when each attaches on its natural side (two voices sharing one note)
  for(const h of heads){if(!h.st||h.st.length<2)continue;const nat=h.st.filter(l=>l.up?l.x>h.x:l.x<h.x),keep=nat.length?nat:[h.st[0]];for(const l of h.st)if(!keep.includes(l))l.h=l.h.filter(q=>q!==h);h.st=keep}
  const E=[];
  const dotCount=hs=>{const right=Math.max(...hs.map(h=>h.x)),near=dots.filter(d=>d.x>right&&d.x<right+sp*3&&hs.some(h=>Math.abs(d.y-h.y)<=sp*.8)).filter(d=>{const o=heads.concat(rests).filter(h=>!hs.includes(h)&&h.x<d.x-sp*.5&&d.x-h.x<sp*3).map(h=>Math.abs(h.y-d.y)+(d.x-h.x)*.05),me=Math.min(...hs.map(h=>Math.abs(h.y-d.y)+(d.x-h.x)*.05));return!o.some(v=>v<me-sp*.3)});
    return new Set(near.map(d=>Math.round(d.x/(sp*.45)))).size};
  const dotted=(d,n)=>n===1?d*1.5:n>=2?d*1.75:d;
  for(const l of stems){const hs=l.h;if(!hs.length)continue;let d=hs.some(h=>h.c===0xE0A3)?2:1,nb=0;const dir=l.up?1:-1,tip=l.tip;
    if(d===1){const fl=flags.find(g=>Math.abs((g.x0??g.x-sp*.5)-l.x)<=sp*.45&&Math.abs(g.y-tip)<=sp*1.3);
      if(fl)d=.5/Math.pow(2,(fl.c-0xE240)>>1);
      else{const a=Math.min(tip-sp*.4*dir,tip+sp*2.6*dir),b=Math.max(tip-sp*.4*dir,tip+sp*2.6*dir),lv=[];l.bm=[];
        for(const f of beams){if(!(l.x>=f.x0-sp*.35&&l.x<=f.x1+sp*.35&&f.y1>=a&&f.y0<=b))continue;const y=beamYAt(f,l.x);if(y<a||y>b)continue;l.bm.push(f);if(!lv.some(q=>Math.abs(q-y)<sp*.4))lv.push(y)}
        nb=lv.length;if(nb)d=1/Math.pow(2,Math.min(4,nb))}}
    const nat=hs.filter(h=>l.up?h.x<l.x:h.x>l.x),x=(nat.length?nat:hs).reduce((a,h)=>a+h.x,0)/(nat.length||hs.length);
    E.push({d:dotted(d,dotCount(hs)),x,y0:Math.min(l.y0,...hs.map(h=>h.y)),y1:Math.max(l.y1,...hs.map(h=>h.y)),dir,sf:staffOf(hs[0].y),beam:nb,tip,stem:l})}
  // black heads without a stem (cluster/feathered notation, unusual fonts) make the measure unreadable
  let loose=heads.filter(h=>h.c>0xE0A2&&!(h.st&&h.st.length)).length;
  whole.sort((a,b)=>staffOf(a.y)-staffOf(b.y)||a.x-b.x);const wg=[];for(const h of whole){const g=wg[wg.length-1];if(g&&staffOf(g[0].y)===staffOf(h.y)&&h.x-g[0].x<sp*2.2)g.push(h);else wg.push([h])}
  for(const g of wg)E.push({d:dotted(g[0].c<=0xE0A1?8:4,dotCount(g)),x:Math.min(...g.map(h=>h.x)),y0:Math.min(...g.map(h=>h.y)),y1:Math.max(...g.map(h=>h.y)),dir:0,sf:staffOf(g[0].y),tip:g[0].y});
  for(const r of rests){const sf=staffOf(r.y),k=r.c-0xE4E3;
    // a centred whole rest alone on its staff means "the whole bar", whatever the time signature
    if(r.c===0xE4E3||r.c===0xE4E2){const mates=heads.concat(rests).filter(q=>q!==r&&staffOf(q.y)===sf);if(!mates.length||Math.abs((r.x-m.cx0)/(m.x1-m.cx0)-.5)<.12&&!mates.some(q=>Math.abs(q.x-r.x)>0&&q.c===r.c)&&(mates.length===0)){continue}}
    E.push({d:dotted(r.c===0xE4E2?8:4/Math.pow(2,k),dotCount([r])),x:r.x,y0:r.y-sp,y1:r.y+sp,dir:0,rest:true,sf,tip:r.y})}
  E.sort((a,b)=>a.x-b.x);
  // tuplet numbers
  const tup=(res.tupd||[]).filter(t=>t.x>m.x0&&t.x<m.x1&&t.y>sys.top-sp*9&&t.y<sys.bottom+sp*9);
  return{E,tup,loose,cue}}
const TUP={2:[3],3:[2,4],4:[3,6],5:[4,6,3,8],6:[4,8],7:[4,8,6],8:[6],9:[8,6],10:[8],11:[8],12:[8],13:[8]};
function tupletRuns(E,t,sp,hl){// which consecutive events the number belongs to: [{idx, unit}], best first
  // bracket: horizontal pieces on both sides of the number at its height
  let bx=null;{const L=hl.filter(l=>Math.abs(l.y-t.y)<=sp*1.6&&l.x1<=t.x+sp*.6&&l.x1>=t.x-sp*2.2),R=hl.filter(l=>Math.abs(l.y-t.y)<=sp*1.6&&l.x0>=t.x-sp*.6&&l.x0<=t.x+sp*2.2);
    for(const a of L)for(const b of R)if(Math.abs(a.y-b.y)<sp*.5){const c=[a.x0,b.x1];if(!bx||Math.abs((c[0]+c[1])/2-t.x)<Math.abs((bx[0]+bx[1])/2-t.x))bx=c}}
  const out=[],seqs=[];const near=E.map((e,i)=>i).filter(i=>{const e=E[i];return t.y>=e.y0-sp*7&&t.y<=e.y1+sp*7});
  const sfs=[...new Set(near.map(i=>E[i].sf))];
  for(const sf of [...sfs,-1])for(const dir of [0,1,-1]){const q=near.filter(i=>(sf<0||E[i].sf===sf)&&(dir===0||E[i].dir===dir||E[i].dir===0));if(q.length>1)seqs.push([q,(sf<0?.25:0)+(dir===0?.02:0)])}
  const seen=new Set();
  for(const [q,c0] of seqs)for(let i=0;i<q.length;i++){let sum=0;for(let j=i;j<q.length&&j<i+t.n*2+2;j++){if(j>i&&E[q[j]].x-E[q[j-1]].x<sp*.35)break;sum+=E[q[j]].d;if(j===i)continue;
      const u=sum/t.n,l2=Math.log2(u);if(Math.abs(l2-Math.round(l2))>1e-6||u>2||u<1/16)continue;
      const a=E[q[i]].x,b=E[q[j]].x,off=bx?(Math.abs(a-sp*.6-bx[0])+Math.abs(b+sp*.6-bx[1]))/2:Math.abs((a+b)/2-t.x);if(off>sp*(bx?2.2:1.9))continue;
      const idx=q.slice(i,j+1),key=idx.join();if(seen.has(key))continue;seen.add(key);
      // beamed groups: all or nothing
      let split=0;const S=new Set(idx),fs=E[q[i]].stem?.bm||[];
      for(let k=0;k<E.length;k++)if(!S.has(k)&&E[k].stem?.bm?.length){const sh=idx.filter(z=>E[z].stem?.bm?.some(f=>E[k].stem.bm.includes(f))).length;if(sh)split=1}
      const ey=Math.min(...idx.map(z=>Math.min(Math.abs(E[z].tip-t.y),Math.abs(E[z].y0-t.y),Math.abs(E[z].y1-t.y))));
      out.push({idx,c:c0+off/sp*(bx?.12:.2)+split*.3+Math.max(0,ey/sp-2)*.06})}}
  return out.sort((a,b)=>a.c-b.c).slice(0,4)}
function solveMeasure(ev,sp,ML,hl,opt={}){
  const E=ev.E;if(!E.length)return null;const MT=Math.round(ML*TK);
  // tuplet alternatives: lists of [scale per event, cost]
  let alts=[{s:E.map(()=>1),c:0}];
  const tups=[...ev.tup].map(t=>({t,r:tupletRuns(E,t,sp,hl)})).filter(q=>{const v=!opt.sub||q.r.length;return v});
  tups.sort((a,b)=>(a.r[0]?.idx.length||0)-(b.r[0]?.idx.length||0));
  for(const {t} of tups){const next=[];for(const A of alts){const EE=E.map((e,i)=>({...e,d:e.d*A.s[i]*1}));
      // nested tuplets: the outer group counts the inner one at its reduced length
      const R=tupletRuns(EE,t,sp,hl);const seen=new Set();
      for(const r of R)(TUP[t.n]||[]).forEach((k,ki)=>{const s=A.s.slice();for(const i of r.idx)s[i]*=k/t.n;next.push({s,c:A.c+r.c+ki*.35})});
      next.push({s:A.s,c:A.c+1.3})}
    next.sort((a,b)=>a.c-b.c);alts=next.slice(0,14)}
  const fin=[],BW=opt.beam||60;
  let bestC=1e9;for(const A of alts){if(A.c>bestC+.5)break;const D=E.map((e,i)=>Math.round(e.d*A.s[i]*TK));
    // beam search, left to right. state: T now, x of the column, voices [end, staff, dir]
    // a voice is one number: end*256 + staff*4 + direction+1 (kept sorted)
    let S=[{T:-1,x:-1e9,v:[],c:A.c,h:0,p:null}];const VE=q=>Math.floor(q/256),VS=q=>(q%256)>>2,VD=q=>(q&3)-1;
    for(let i=0;i<E.length&&S.length;i++){const e=E[i],N=new Map(),en=e.sf*4+1;
      const put=(T,x,v,c,s)=>{if(c>cap)return;const h=(Math.imul(s.h,1000003)+T)|0,k=h+'|'+(x===e.x?1:0)+'|'+v.join(),o=N.get(k);if(!o||o.c>c)N.set(k,{T,x,v,c,h,p:{T,p:s.p}})};
      const swap=(v,k,n)=>{const r=[];let done=false;for(let z=0;z<v.length;z++){if(z===k)continue;if(!done&&v[z]>n){r.push(n);done=true}r.push(v[z])}if(!done)r.push(n);return r};
      const cap=bestC+.6;
      for(const s of S){const dx=(e.x-s.x)/sp,opts=[];
        if(s.T<0)opts.push([0,0,s.v]);
        else{if(dx<=2.3)opts.push([s.T,dx<=.5?0:dx<=1.35?.25:.5+(dx-1.35)*.4,s.v]);
          if(dx>.3){let last=-1,dead=0,deadHere=false;for(let k=0;k<s.v.length;k++){const T=VE(s.v[k]);if(T>s.T&&T<MT&&T!==last){last=T;const v=s.v.slice(k),gap=deadHere&&!v.some(q=>VE(q)===T&&VS(q)===e.sf);opts.push([T,dead*.6+(gap?.8:0)+(dx<.9?.12:0),v])}if(VS(s.v[k])===e.sf)deadHere=true;dead++}}}
        for(const [T,c,v] of opts){const end=T+D[i];if(end>MT+2)continue;const nx=T===s.T?s.x:e.x;
          if(T>0)for(let k=0;k<v.length;k++){const q=v[k];if(Math.abs(VE(q)-T)>2)continue;if(k&&v[k-1]===q)continue;const d=VD(q);
            put(T,nx,swap(v,k,end*256+e.sf*4+(e.dir||d)+1),s.c+c+(VS(q)===e.sf?0:.3)+(e.dir&&d&&d!==e.dir?.05:0),s)}
          put(T,nx,swap(v,-1,end*256+en+e.dir),s.c+c+(T===0?0:.6),s)}}
      S=[...N.values()].sort((a,b)=>a.c-b.c);if(S.length>BW)S.length=BW}
    for(const s of S){let full=0;for(const q of s.v)if(Math.abs(VE(q)-MT)<=2)full++;if(!full)continue;const c=s.c+(s.v.length-full)*.6;bestC=Math.min(bestC,c);const tt=[];for(let q=s.p;q;q=q.p)tt.push(q.T);fin.push({t:tt.reverse(),c})}}
  if(!fin.length)return null;
  for(const f of fin){// engraved spacing grows with duration: count clear contradictions
    const col=new Map();f.t.forEach((T,i)=>{if(!E[i].rest||!col.has(T))col.set(T,Math.min(col.get(T)??1e9,E[i].x))});const C=[...col].sort((a,b)=>a[0]-b[0]);let bad=0;const g=[];for(let i=1;i<C.length;i++)g.push([C[i][0]-C[i-1][0],C[i][1]-C[i-1][1]]);
    for(const a of g)for(const b of g)if(a[0]>=b[0]*1.9&&a[1]<b[1]*.8)bad++;f.c+=Math.min(.5,bad*.12*Math.min(1,8/g.length))}
  fin.sort((a,b)=>a.c-b.c);const best=fin[0],key=best.t.join(),alt=fin.find(f=>f.t.join()!==key);
  const at=new Map();best.t.forEach((T,i)=>{const o=at.get(T),n={x:E[i].x,r:!!E[i].rest};if(!o||(o.r&&!n.r)||(o.r===n.r&&n.x<o.x))at.set(T,n)});
  const A=[...at].sort((a,b)=>a[0]-b[0]).map(([T,o])=>[T/MT,o.x]);for(let i=1;i<A.length;i++)if(A[i][1]<=A[i-1][1])return{bad:'order',c:best.c};
  return{A,c:best.c,margin:alt?alt.c-best.c:9,n:E.length}}

// the whole measure first; when one staff cannot be timed (free notation, a tremolo, an unusual symbol) the other staves
// still give the answer, but only when what is left fits cleanly
function measureTiming(res,sys,m,ML){
  const ev=measureEvents(res,sys,m);if(!ev||!ev.E.length||!(ML>0))return null;const hl=res.hl||[],sp=sys.sp,ok=(r,t)=>r&&r.A&&r.c<=t&&r.margin>=.15&&r.A[0][0]===0;
  let full=null;if(!ev.loose){full=solveMeasure(ev,sp,ML,hl,{beam:12});if(!ok(full,.9))full=solveMeasure(ev,sp,ML,hl,{beam:60})}if(ok(full,1.5))return{...full,how:'all'};
  const sf=[...new Set(ev.E.map(e=>e.sf))],tries=[];
  const sub=keep=>{const E=ev.E.filter(e=>keep.includes(e.sf));if(!E.length||E.every(e=>e.rest))return;const r=solveMeasure({E,tup:ev.tup.filter(t=>{let b=null,bd=1e9;for(const e of ev.E){const d=Math.abs(e.x-t.x)*.5+Math.min(Math.abs(e.tip-t.y),Math.abs(e.y0-t.y),Math.abs(e.y1-t.y));if(d<bd){bd=d;b=e}}return b&&keep.includes(b.sf)})},sp,ML,hl,{beam:16});if(ok(r,.75))tries.push(r)};
  if(sf.length>2)for(const x of sf)sub(sf.filter(q=>q!==x));if(tries.length)return{...tries.sort((a,b)=>b.A.length-a.A.length||a.c-b.c)[0],how:'most'};
  if(sf.length>1)for(const x of sf)sub([x]);if(tries.length){tries.sort((a,b)=>b.A.length-a.A.length||a.c-b.c);
    // two staves read on their own must not contradict each other
    const a=tries[0],b=tries[1];if(b){const P=[...a.A,...b.A].sort((p,q)=>p[0]-q[0]);for(let i=1;i<P.length;i++)if(P[i][1]<P[i-1][1]-sp*1.2&&P[i][0]>P[i-1][0]+.001)return null}
    return{...a,how:'one'}}
  return null}
// tuplet numbers: small digits in a music text font (Opus Text...), SMuFL tuplet digits, or a lone small italic digit
function tupletDigits(res){const out=[],sp=res.sp,num=res.numbers||[];for(const t of res.text){if(num.some(q=>Math.abs(q.x-t.x)<1&&Math.abs(q.y-t.y)<1))continue;const s=[...t.s.trim()],c=s.map(ch=>ch.codePointAt(0));
    if(c.length&&c.every(k=>k>=0xE880&&k<=0xE889)){const n=+c.map(k=>k-0xE880).join('');if(n>1&&n<14)out.push({n,x:t.x+t.w/2,y:t.y-sp*.5});continue}
    if(!/^\d{1,2}$/.test(t.s.trim())||t.size>sp*3.2)continue;const n=+t.s;if(n<2||n>13)continue;if((t.music&&/text/i.test(t.font))||(!t.music&&/ital|obli|slanted/i.test(t.font)&&n<=9))out.push({n,x:t.x+t.w/2,y:t.y-t.size*.25})}
  return out}
function sysAt(res,y,above=true){// the system whose staff region contains y, or the next system below y (for marks above a system)
  let best=null,bd=1e9;for(const s of res.systems){const pad=s.sp*2;if(y>=s.top-pad&&y<=s.bottom+pad)return s;const d=s.top-y;if(above&&d>0&&d<bd&&d<s.sp*14){bd=d;best=s}}return best}
function readText(res){
  const T=res.text,sp=res.sp;res.numbers=[];res.timesigs=[];res.tempos=[];res.words=[];res.titles=[];res.notes=[];res.gl=[];const exactGl=Array.isArray(res.glyphs)&&res.glyphs.length>0;if(exactGl)for(const g of res.glyphs)if((g.c>=0xE0A0&&g.c<=0xE0A4)||g.c===0xE0A9||(g.c>=0xE4E2&&g.c<=0xE4E9)||(g.c>=0xE240&&g.c<=0xE24F)||g.c===0xE1E7)res.gl.push({c:g.c,x:g.x+g.w/2,x0:g.x,y:g.y,w:g.w,size:g.size});
  // music-font glyphs: noteheads/rests (for beat placement) and time-signature digits
  const mus=T.filter(t=>t.music||[...t.s].some(ch=>isSmufl(ch.codePointAt(0))));
  const tsd=[];
  for(const t of mus){let x=t.x;const step=t.s.length>1?t.w/t.s.length:t.w;for(const ch of t.s){const c=ch.codePointAt(0),k=isSmufl(c)?smuflKind(c):null;
      if(k==='tsdigit'||(!isSmufl(c)&&/[0-9]/.test(ch)&&t.size>sp*2.5))tsd.push({d:k==='tsdigit'?c-0xE080:+ch,x,y:t.y,size:t.size,w:step});
      else if(k==='common'||k==='cut'||(!isSmufl(c)&&(ch==='c'||ch==='C')&&t.size>sp*2.5&&!/text/i.test(t.font)))tsd.push({sym:k==='cut'||ch==='C'?'2/2':'4/4',x,y:t.y,size:t.size,w:step});
      else if(k==='note'||k==='rest'||NOTEHEAD.has(ch)||REST.has(ch))res.notes.push({x:x+step/2,y:t.y,rest:k==='rest'||REST.has(ch)});
      if(!exactGl&&((c>=0xE0A0&&c<=0xE0A4)||c===0xE0A9||(c>=0xE4E2&&c<=0xE4E9)||(c>=0xE240&&c<=0xE24F)||c===0xE1E7))res.gl.push({c,x:x+step/2,x0:x,y:t.y,w:step,size:t.size});
      x+=step}}
  // time signatures: a numerator above the staff middle and a denominator below, at the same x, inside a staff
  for(const sys of res.systems)for(const st of sys.staves){const mid=(st.top+st.bottom)/2,inStaff=tsd.filter(d=>d.y>st.top-st.sp*.6&&d.y<st.bottom+st.sp*2.6&&d.x>=sys.x0-st.sp&&d.x<=sys.x1+st.sp);
    const used=new Set();for(const d of inStaff){if(d.sym){res.timesigs.push({x:d.x,x1:d.x+d.w,staffTop:st.top,meter:d.sym,sys});continue}}
    const tops=inStaff.filter(d=>!d.sym&&d.y<=mid+st.sp*.25),bots=inStaff.filter(d=>!d.sym&&d.y>mid+st.sp*.25);
    // group digits per column (multi-digit numbers sit side by side)
    const col=arr=>{const s=[...arr].sort((a,b)=>a.x-b.x),g=[];for(const d of s){const l=g.at(-1);if(l&&d.x-l.x1<st.sp*1.1&&Math.abs(d.y-l.y)<st.sp*.5){l.v=l.v*10+d.d;l.x1=d.x+d.w}else g.push({v:d.d,x:d.x,x1:d.x+d.w,y:d.y})}return g};
    const T1=col(tops),B1=col(bots),DEN=[1,2,4,8,16,32];for(const a of T1){const b=B1.find(q=>Math.abs((q.x+q.x1)/2-(a.x+a.x1)/2)<st.sp*1.6);if(!b)continue;
      if(DEN.includes(b.v)&&a.v>0&&a.v<=32){res.timesigs.push({x:Math.min(a.x,b.x),x1:Math.max(a.x1,b.x1),staffTop:st.top,meter:`${a.v}/${b.v}`,sys});continue}
      const ta=String(a.v),tb=String(b.v);if(ta.length===tb.length&&ta.length>1&&[...tb].every(d=>DEN.includes(+d))){const alts=[...ta].map((d,i)=>`${d}/${tb[i]}`);res.timesigs.push({x:Math.min(a.x,b.x),x1:Math.max(a.x1,b.x1),staffTop:st.top,meter:alts[0],alt:alts,sys})}}}
  // v1.12 additive time signature ("4/4 + 1/8"): one measure whose length is the sum. Without this the "+ 1/8" was dropped and
  // the click ran short by that much.
  const plus=mus.filter(t=>/^[+\uE08C\uE08D]$/.test(t.s.trim())&&t.size>sp*2.5);
  for(const p of plus){const near=res.timesigs.filter(t=>!t.alt&&Math.abs((t.staffTop+t.sys.sp*2)-p.y)<=t.sys.sp*3.2),a=near.filter(t=>t.x<p.x&&p.x-t.x1<sp*3).sort((q,z)=>z.x-q.x)[0],b=near.filter(t=>t!==a&&t.x>p.x&&t.x-p.x<sp*4&&t.staffTop===a?.staffTop).sort((q,z)=>q.x-z.x)[0];
    if(!a||!b)continue;const[n1,d1]=a.meter.split('/').map(Number),[n2,d2]=b.meter.split('/').map(Number),den=Math.max(d1,d2);a.meter=`${n1*den/d1+n2*den/d2}/${den}`;a.x1=b.x1;res.timesigs=res.timesigs.filter(t=>t!==b)}
  // plain-text tokens (all fonts) for numbers, tempo words and titles
  const isMet=t=>[...t.s].every(ch=>{const c=ch.codePointAt(0);return MET_SMUFL[c]||c===0xECB7||MET_UNI[ch]||ch===' '}),glyphFont=t=>t.music&&!/text/i.test(t.font)&&!isMet(t),words=tokens(T.filter(t=>!glyphFont(t)),.6);
  const big=words.length?median(words.map(w=>w.size)):10;
  for(const w of words){const sys=sysAt(res,w.y);
    if(/^\d{1,4}$/.test(w.s)&&!w.music&&sys&&w.size<sys.sp*3.2){
      // measure numbers sit above a staff (any staff of the system: ossia staves can sit on top), at/after a barline
      const st=sys.staves.find(s=>w.y<s.top+s.sp*.7&&w.y>s.top-s.sp*7&&w.x>=s.x0-s.sp*2&&w.x<=s.x1);if(st)res.numbers.push({n:+w.s,x:w.x,x1:w.x+w.w,y:w.y,size:w.size,sys,font:w.font})}}
  // assemble lines (same baseline) across fonts for tempo marks: "<note> = 120", "q. = 60", "Allegro (q = 132)"
  const lines=[];for(const w of [...words].sort((a,b)=>a.y-b.y||a.x-b.x)){const l=lines.find(L=>Math.abs(L.y-w.y)<Math.max(2,w.size*.35)&&w.x-L.x1<Math.max(L.size,w.size)*1.6&&w.x>=L.x-1);if(l){l.parts.push(w);l.x1=Math.max(l.x1,w.x+w.w);l.size=Math.max(l.size,w.size)}else lines.push({y:w.y,x:w.x,x1:w.x+w.w,size:w.size,parts:[w]})}
  for(const L of lines){L.parts.sort((a,b)=>a.x-b.x);L.str=L.parts.map(p=>p.s).join(' ');const sys=sysAt(res,L.y);L.sys=sys;
    // metronome mark
    const P=L.parts;for(let i=0;i<P.length;i++){if(!/=/.test(P[i].s))continue;let num=null;const after=(P[i].s.split('=')[1]||'').trim()||(P[i+1]?.s||'');const m=after.match(/^c?a?\.?\s*(\d{2,3}(?:\.\d+)?)/)||(P[i+2]&&/^\d{2,3}$/.test(P[i+2].s)&&!P[i+1].s.match(/\d/)?[0,P[i+2].s]:null);if(m)num=+m[1];if(!num)continue;
      // unit = the note glyph right before this "="
      let unit=null,j=i-(P[i].s.trim()==='='?1:0);const nb=(P[i].s.split('=')[0]||'').trim();const cand=nb?[nb,...P.slice(0,i).reverse().map(p=>p.s)]:P.slice(0,i).reverse().map(p=>p.s);
      let dots=0;for(const s0 of cand.slice(0,3)){const s=s0.trim();if(!s)continue;let base=null;for(const ch of s){const c=ch.codePointAt(0);if(MET_SMUFL[c])base=MET_SMUFL[c];else if(MET_UNI[ch])base=MET_UNI[ch];else if(MET_OPUS[ch]&&s.length<=3)base=MET_OPUS[ch];else if(ch==='.'||c===0xECB7)dots++}
        if(base){unit=base*(dots?1.5:1);break}if(s==='.'){dots++;continue}}
      if(unit&&num>=20&&num<=400)res.tempos.push({x:L.x,y:L.y,bpm:num,unit,qpm:num*unit,sys,text:L.str})}
    const low=L.str.toLowerCase().replace(/\s+/g,' ');
    if(sys){// position of each word = x of the glyph run where it starts (several marks can share a baseline)
      const offs=[];let acc='';for(const p of L.parts){offs.push([acc.length,p.x]);acc+=(acc?' ':'')+p.s}const xAt=i=>{let x=L.x;for(const [o,px] of offs)if(o<=i)x=px;return x};const lowS=acc.toLowerCase();
      for(const [re,kind] of [[/\b(accel(\.|erando)?|stringendo|string\.)/g,'accel'],[/\b(rall(\.|entando)?|rit(\.|ardando|\.)?|ritard\.?|allarg(\.|ando)|calando|slentando|morendo)(?![a-z])/g,'rall'],[/\ba tempo\b|\btempo i\b|\btempo primo\b/g,'atempo'],[/\b(free|senza misura|ad lib|colla voce|out of time)\b/g,'free']])for(const mm of lowS.matchAll(re))res.words.push({kind,x:xAt(mm.index),y:L.y,sys,text:L.str})}
    if(sys&&!res.tempos.some(t=>Math.abs(t.y-L.y)<3))for(const [w,b] of TEMPO_WORDS)if(new RegExp('^\\W*'+w+'\\b').test(low)){res.tempos.push({x:L.x,y:L.y,bpm:b,unit:1,qpm:b,sys,text:L.str,word:true});break}
    if(L.size>=big*1.7&&!L.parts.some(p=>p.music)&&!/=/.test(L.str)&&(L.str.match(/[A-Za-z]/g)||[]).length>=4&&!res.tempos.some(t=>Math.abs(t.y-L.y)<3))res.titles.push({y:L.y,x:L.x,text:L.str.trim(),size:L.size})}
  // a title is clearly larger than the page's tempo/expression text (which is itself large and bold)
  const ref=Math.max(0,...lines.filter(L=>res.tempos.some(t=>Math.abs(t.y-L.y)<3)||res.words.some(w=>Math.abs(w.y-L.y)<3)).flatMap(L=>L.parts.filter(p=>!p.music&&/[A-Za-z0-9]/.test(p.s)).map(p=>p.size)));
  // ...and is not a rehearsal mark ("M  More motion": a boxed letter/number followed by text)
  res.titles=res.titles.filter(t=>{const L=lines.find(q=>q.y===t.y&&q.x===t.x);return t.size>=ref*1.3&&!res.words.some(w=>Math.abs(w.y-t.y)<3)&&!(L&&L.parts.length>1&&/^([A-Z]|\d{1,3})$/.test(L.parts[0].s.trim()))});
}

// ---------- measures per page and across the document ----------
function pageMeasures(res,pageNo){
  const out=[];res.systems.forEach((sys,si)=>{let x=sys.x0;sys.bars.forEach((b,bi)=>{const x1=b.x0;if(x1-x<sys.sp*1.2){x=b.x1;return}
      out.push({page:pageNo,system:si,sysRef:sys,x0:x,x1:b.x0,xEnd:b.x1,implied:!!b.implied,top:sys.top,bottom:sys.bottom,sp:sys.sp,first:bi===0||out.length===0||out.at(-1).system!==si,barKind:b.double?(b.thick?'final':'double'):'single'});x=b.x1})});
  return out}
function analyzeDocument(pages){
  // pages: [{res, page}] in order. Returns measures with printed numbers reconciled, meters, tempos, sections.
  const M=[];let warnings=[];
  pages.forEach(({res},pi)=>{if(!res.ok)return;const ms=pageMeasures(res,pi+1);
    for(const m of ms){const sys=m.sysRef;
      // printed number: one sitting at the start of this measure (within ~2 spaces of its left edge)

      // time signature printed in this measure (first one on the top staff, or any staff)
      const ts=res.timesigs.filter(t=>t.sys===sys&&t.x>=m.x0-sys.sp*.5&&t.x<m.x1-sys.sp*.3);if(ts.length){const votes={};for(const t of ts)votes[t.meter]=(votes[t.meter]||0)+1;m.meter=Object.entries(votes).sort((a,b)=>b[1]-a[1])[0][0];m.tsX=Math.max(...ts.filter(t=>t.meter===m.meter).map(t=>t.x1))}
      // courtesy time signature at the end of a system belongs to the next measure, not this one
      if(m.meter&&ts.every(t=>t.x>m.x1-sys.sp*4)&&ms.indexOf(m)===ms.length-1||(m.meter&&m.x1-m.x0<sys.sp*5&&ts.every(t=>t.x>m.x0+sys.sp*.2)&&m===ms.filter(q=>q.system===m.system).at(-1))){m.courtesy=m.meter;m.meter=undefined}
      const sysMs=ms.filter(q=>q.system===m.system),k=sysMs.indexOf(m),lo=k===0?-1e9:m.x0-sys.sp*1.5,hi=k===sysMs.length-1?1e9:sysMs[k+1].x0-sys.sp*1.5,inM=t=>t.sys===sys&&t.x>=lo&&t.x<hi;
      const tm=res.tempos.filter(inM);if(tm.length)m.tempo=tm.sort((a,b)=>a.x-b.x).at(-1);
      const wd=res.words.filter(inM);if(wd.length)m.words=[...new Set(wd.sort((a,b)=>a.x-b.x).map(w=>w.kind))];
      m._ev=[...tm.map(t=>({kind:'set',x:t.x,qpm:t.qpm,bpm:t.bpm,unit:t.unit,word:!!t.word})),...wd.map(w=>({kind:w.kind,x:w.x,molto:/molto|much/i.test(w.text),poco:/poco|un peu|a little/i.test(w.text)}))];
      if(ts.some(t=>t.alt))m.meterAlt=ts.find(t=>t.alt).alt;
      // where the music starts in the measure (after clef/key/time) and the note columns, for beat placement
      const cols=[...new Set(res.notes.filter(n=>n.x>m.x0+sys.sp*.3&&n.x<m.x1-sys.sp*.2&&n.y>=sys.top-sys.sp*6&&n.y<=sys.bottom+sys.sp*6).map(n=>Math.round(n.x*2)/2))].sort((a,b)=>a-b);
      const cc=[];for(const c of cols){if(!cc.length||c-cc.at(-1)>sys.sp*.6)cc.push(c)}m.cols=cc;m._res=res;try{m.rh=readRhythm(res,sys,m)}catch{m.rh=[]}m.cx0=Math.max(m.x0,cc.length?cc[0]-sys.sp*.6:m.x0);if(m.tsX&&m.tsX>m.cx0)m.cx0=m.tsX+sys.sp*.4;
      {const hi=m.first?Math.max(m.cx0,m.x0)+sys.sp*5:m.x0+Math.min(sys.sp*4,(m.x1-m.x0)*.5),nums=res.numbers.filter(n=>n.sys===sys&&n.x>=m.x0-sys.sp*2.2&&n.x<hi);m.printed=nums.length?nums.sort((a,b)=>Math.abs(a.x-m.x0)-Math.abs(b.x-m.x0))[0].n:null}
      // title (big text) between the previous system and this one starts a new section
      m.title=null;if(m.first){const prev=res.systems[res.systems.indexOf(sys)-1],ts=res.titles.filter(t=>t.y<sys.top&&(!prev||t.y>prev.bottom)).sort((a,b)=>a.y-b.y);if(ts.length){const big=Math.max(...ts.map(t=>t.size));m.title=ts.filter(t=>t.size>=big*.6).map(t=>t.text).join(' · ').slice(0,90)}}
      // the space after the last barline of a line holds only a courtesy time signature/key: not a measure
      if(m.implied&&!m.cols.length){const prev=M.at(-1);if(m.meter&&prev&&prev.page===m.page&&prev.system===m.system)prev.courtesy=m.meter;continue}
      M.push(m)}});
  // v1.12 where every moment of the measure sits on the page, from all staves and voices together
  {let cur=null;for(const m of M){if(m.meter)cur=m.meter;const q=/^(\d+)\/(\d+)$/.exec(cur||''),res=m._res,sys=m.sysRef;delete m._res;m.at=null;if(!q)continue;const ML=+q[1]*4/+q[2];
    try{if(!res.tupd)res.tupd=tupletDigits(res);let t=measureTiming(res,sys,m,ML);if(!t&&m.meterAlt)for(const alt of m.meterAlt){const z=alt.split('/').map(Number);t=t||null;if(z[0]*4/z[1]!==ML){const u=measureTiming(res,sys,m,z[0]*4/z[1]);if(u){t={...u,ML:z[0]*4/z[1]};break}}}if(t)m.at={ML:t.ML||ML,A:t.A,how:t.how}}catch{m.at=null}}}
  // measures that continue across a system break (no barline at the end of a line) are rare in engraved
  // output; keep each box but number consecutively. Reconcile with printed numbers when present.
  let n=0;for(const m of M){n++;m.measure=n;
    // event position as a fraction of the measure's music (0 = beat 1, 1 = the barline)
    const span=Math.max(1,m.x1-m.cx0);
    // v1.12 with the rhythm known, a mark belongs to the note printed under its start, not to a share of the measure's width
    const A=m.at?[...m.at.A,[1,m.x1]]:null,fracAt=x=>{if(!A)return(x-m.cx0)/span;let b=null;for(const p of A)if(p[0]<1&&Math.abs(p[1]-x)<=m.sp*1.6&&(!b||Math.abs(p[1]-x)<Math.abs(b[1]-x)))b=p;if(b)return b[0];if(x<=A[0][1])return 0;let i=0;while(i<A.length-2&&A[i+1][1]<=x)i++;return A[i][0]+(A[i+1][0]-A[i][0])*(x-A[i][1])/Math.max(.01,A[i+1][1]-A[i][1])};
    m.events=(m._ev||[]).map(e=>({...e,frac:Math.max(0,Math.min(.999,fracAt(e.x)))})).sort((a,b)=>a.frac-b.frac||(b.kind==='set')-(a.kind==='set'));delete m._ev}
  // printed numbering: fill gaps and spot restarts (a later section that starts its own numbering)
  let prevLabel=0;for(const m of M){if(Number.isFinite(m.printed)){m.restart=m.printed<prevLabel-1||(!!m.title&&m.printed!==prevLabel+1);m.label=m.printed}else m.label=prevLabel+1;if(m.measure===1)m.restart=false;prevLabel=m.label}
  const withNum=M.filter(m=>Number.isFinite(m.printed));let agree=0;
  for(let i=1;i<withNum.length;i++){const a=withNum[i-1],b=withNum[i];if(b.printed-a.printed===b.measure-a.measure)agree++}
  const mismatches=[];for(let i=1;i<withNum.length;i++){const a=withNum[i-1],b=withNum[i];if(b.printed-a.printed!==b.measure-a.measure&&!M.slice(M.indexOf(a)+1,M.indexOf(b)+1).some(q=>q.restart))mismatches.push({from:a.measure,to:b.measure,printedFrom:a.printed,printedTo:b.printed})}
  const report={measures:M.length,printed:withNum.length,consistentPairs:agree,pairs:Math.max(0,withNum.length-1),mismatches};
  return{measures:M,report}
}
const api={measureTiming,measureEvents,solveMeasure,tupletDigits,extractPage,analyzePage,analyzeDocument,pageMeasures,_:{hLines,vLines,findStaves,tokens}};
if(typeof module!=='undefined'&&module.exports)module.exports=api;root.TempoVector=api;
})(typeof window!=='undefined'?window:globalThis);
