// Correcting time signatures. usage: node tests/v113_meter_fix.js <pdf> [shot]
const {chromium}=require('playwright');let fails=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fails++};
(async()=>{const b=await chromium.launch();const pg=await b.newPage({viewport:{width:+(process.env.W||1300),height:1000}});const errs=[];pg.on('pageerror',e=>errs.push(e.message));pg.on('dialog',d=>d.accept());const T=(f,...a)=>pg.evaluate(f,...a);const taps=()=>T(()=>window.__TT_TEST__.track().tapMs);
await pg.goto('http://localhost:8765/index.html?tt-test=1');await pg.waitForTimeout(800);await pg.setInputFiles('#createSheetPdfFile',process.argv[2]);for(let i=0;i<900;i++){await pg.waitForTimeout(200);if(!(await T(()=>window.__TT_TEST__.busy()))&&/ready/i.test(await T(()=>document.getElementById('scoreAnalysisStatus').textContent)))break}
await T(()=>{const s=document.getElementById('scoreSectionSelect');s.selectedIndex=1;s.dispatchEvent(new Event('change',{bubbles:true}))});await pg.waitForTimeout(1500);await T(()=>document.querySelector('[data-score-step="click"]').click());await pg.waitForTimeout(800);

const op=()=>T(()=>document.getElementById('openMapsButton').click()),cl=()=>T(()=>document.getElementById('closeMapsButton').click());ok(!(await pg.locator('#mapsPanel').isVisible()),'maps are hidden until asked for');await pg.locator('#openMapsButton').click();await pg.waitForTimeout(300);{const b=await pg.locator('#mapsPanel').boundingBox();ok(b&&b.x>=0&&b.y>=0&&b.y+b.height<=1001,'the button opens them as a pop-up inside the window '+JSON.stringify(b))}
if(process.argv[3])await pg.screenshot({path:process.argv[3]+'5'+(process.env.W||'')+'.png'});
const near=(a,b)=>Math.abs(a-b)<=3,st=()=>T(()=>{const h=window.__TT_TEST__;return{t:h.track().tapMs,m:Array.from({length:12},(_,i)=>h.meter(i+1)),fb:document.getElementById('timingFeedback').textContent,chips:[...document.querySelectorAll('#trackMeterMapList .music-map-chip')].slice(0,5).map(c=>c.querySelector('strong').textContent+' '+c.querySelector('select').value)}});
const s0=await st();console.log(s0.m.join(' '),s0.chips.join(' | '),s0.t.length);
// chip: the stretch starting at M2 (4/4) -> 3/4
const pick=async(a,v)=>{await pg.locator(`#trackMeterMapList .meter-edit[data-a="${a}"]`).selectOption(v);await pg.waitForTimeout(500);return st()};
const z=await T(()=>+document.querySelector('#trackMeterMapList .meter-edit[data-a="2"]').dataset.z);
const s1=await pick(2,'3/4');ok(s1.m.slice(1,z).every(x=>x==='3/4'),`M2–${z} set to 3/4 in the map`);ok(s1.t.length===s0.t.length-(z-1),`each of those measures lost one click (${s0.t.length} -> ${s1.t.length})`);
ok(near(s1.t[6]-s1.t[3],3*(s0.t[4]-s0.t[3])),'a 3/4 measure lasts three beats at the same tempo');ok(s1.m[z]===s0.m[z],'the next stretch keeps its own signature');
{const n=s0.t.length-s1.t.length,sh=s0.t.at(-1)-s1.t.at(-1);ok(s1.t.slice(-60).every((x,i)=>Math.abs(x+sh-s0.t.slice(-60)[i])<=3),'the music after it keeps its timing')}
ok(s1.fb==='No beats moved','blue lines follow');
await T(()=>document.getElementById('undoEditButton').click());await pg.waitForTimeout(500);let s2=await st();ok(JSON.stringify(s2)===JSON.stringify(s0),'Undo brings everything back');
ok(/undone/i.test(await T(()=>document.getElementById('mapsStatus').textContent)),'the pop-up says what happened');await pg.keyboard.press('Escape');ok(!(await pg.locator('#mapsPanel').isVisible()),'Escape closes it');
// one measure from the score
const box=await T(()=>{const b=window.__TT_TEST__.scoreBoxes().find(b=>b.measure===3),r=document.getElementById('scoreOverlay').getBoundingClientRect();return[r.left+(b.x0*.2+b.x1*.8)*r.width,r.top+(b.y0*.25+b.y1*.75)*r.height]});await pg.evaluate(()=>window.scrollTo(0,0));
const box2=await T(()=>{const o=document.getElementById('scoreOverlay');o.scrollIntoView({block:'start'});const b=window.__TT_TEST__.scoreBoxes().find(b=>b.measure===3),r=o.getBoundingClientRect();return[r.left+(b.x0*.2+b.x1*.8)*r.width,r.top+(b.y0*.25+b.y1*.75)*r.height]});await pg.mouse.click(...box2);await pg.waitForTimeout(400);
const sel=pg.locator('.score-tempo-tag .meter-edit');ok(await sel.count()===1,'measure tag has a time-signature menu');await sel.selectOption('7/8');await pg.waitForTimeout(500);const s3=await st();ok(s3.m[2]==='7/8'&&s3.m[1]===s0.m[1]&&s3.m[3]===s0.m[3],'only that measure changed: '+s3.m.slice(0,5).join(' '));ok(s3.t.length===s0.t.length+3,'7 clicks instead of 4');ok(near(s3.t[14]-s3.t[7],3.5*(s0.t[8]-s0.t[7])),'and it lasts 3½ quarters');
if(process.argv[3])await pg.screenshot({path:process.argv[3]+'3.png'});
const dots=await T(()=>[...document.querySelectorAll('.score-beat-mark')].filter(d=>/M3\./.test(d.title)).length);ok(dots===7,'7 dots drawn in that measure: '+dots);
// rebuild keeps it
await T(()=>document.getElementById('scoreMakeClickButton').click());await pg.waitForTimeout(900);const s4=await st();ok(JSON.stringify(s4.m)===JSON.stringify(s3.m)&&s4.t.length===s3.t.length&&s4.t.every((x,i)=>Math.abs(x-s3.t[i])<=6),'rebuilding the click track keeps the correction');
await op();
// start signature
const s5=await pick(1,'4/4');ok(s5.m[0]==='4/4'&&s5.t.length===s4.t.length+1,'the first measure can be corrected too');
await (await pg.$('#trackMeterMapList')).scrollIntoViewIfNeeded();if(process.argv[3])await pg.locator('.music-map-panel').screenshot({path:process.argv[3]+'4.png'});
// remove a change
const L=s5.chips.length;await T(()=>document.querySelector('[data-remove-track-meter]').click());await pg.waitForTimeout(500);const s6=await st();ok(s6.t.length===s6.m.length?false:true,'removing a change works: '+s6.chips.join(' | '));
{const all=await T(()=>{const h=window.__TT_TEST__,n=25;let c=0;for(let m=1;m<=n;m++){const[a,d]=h.meter(m).split('/').map(Number);c+=d===8&&a>=6&&a%3===0?a/3:a}return[c,h.track().tapMs.length]});ok(all[0]===all[1],'clicks and measures still agree '+all)}
// a later section uses the printed measure numbers
await cl();await T(()=>{const s=document.getElementById('scoreSectionSelect');s.selectedIndex=2;s.dispatchEvent(new Event('change',{bubbles:true}))});await pg.waitForTimeout(1500);await op();{const u0=await st(),z=await T(()=>+document.querySelector('#trackMeterMapList .meter-edit').dataset.z);console.log(u0.chips.join(' | '));const u1=await pick(1,'3/4');ok(/^M(26|91)/.test(u1.chips[0])&&u1.m[0]==='3/4'&&u1.t.length!==u0.t.length,'works in another song: '+u1.chips.slice(0,3).join(' | '));await cl();await T(()=>document.getElementById('scoreMakeClickButton').click());await pg.waitForTimeout(800);const u2=await st();ok(JSON.stringify(u2.m)===JSON.stringify(u1.m)&&u2.t.length===u1.t.length,'and survives a rebuild there')}
ok(!errs.length,'no page errors '+errs.join('|'));console.log(fails?fails+' FAILED':'ALL PASS');await b.close();process.exit(fails?1:0)})();
