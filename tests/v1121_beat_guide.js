// Beat Guide on a sheet-music track: blue = read from the score, red = only beats the person moved. usage: node tests/v1121_beat_guide.js <pdf> [shot prefix]
const {chromium}=require('playwright');let fails=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fails++};
(async()=>{const b=await chromium.launch();const pg=await b.newPage({viewport:{width:1300,height:1000}});const errs=[];pg.on('pageerror',e=>errs.push(e.message));pg.on('dialog',d=>d.accept());const T=(f,...a)=>pg.evaluate(f,...a);
await pg.goto('http://localhost:8765/index.html?tt-test=1');await pg.waitForTimeout(800);
const js=id=>T(id=>document.getElementById(id).click(),id);
await js('signInButton');await js('signupTab');await pg.fill('#authName','Guide');await pg.fill('#authEmail','guide@example.com');await pg.fill('#authPassword','guidepass1');await js('authSubmit');await pg.waitForTimeout(1500);
if(await T(()=>!document.getElementById('tutorialOverlay').classList.contains('hidden')))await js('tutorialSkip');await js('homeCreateButton');await pg.waitForTimeout(300);
const colors=()=>T(()=>{const c=document.getElementById('timelineCanvas'),d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let red=0,blue=0;for(let i=0;i<d.length;i+=4){if(d[i+3]<200)continue;if(d[i]>150&&d[i+1]<60&&d[i+2]<70)red++;if(d[i]<80&&d[i+2]>120&&d[i+1]>70)blue++}return{red,blue,fb:document.getElementById('timingFeedback').textContent,leg:document.getElementById('beatGuideBlue').textContent+' / '+document.getElementById('beatGuideRed').textContent}});
await pg.setInputFiles('#createSheetPdfFile',process.argv[2]);for(let i=0;i<900;i++){await pg.waitForTimeout(200);if(!(await T(()=>window.__TT_TEST__.busy()))&&/ready/i.test(await T(()=>document.getElementById('scoreAnalysisStatus').textContent)))break}
await T(()=>{const s=document.getElementById('scoreSectionSelect');if(s&&s.options.length>1){s.selectedIndex=1;s.dispatchEvent(new Event('change',{bubbles:true}))}});await pg.waitForTimeout(1500);
await T(()=>document.querySelector('[data-score-step="click"]').click());await pg.waitForTimeout(700);
let c=await colors();console.log(c);ok(c.blue>300&&c.red===0,'before any change: only blue');ok(c.fb==='No beats moved','says no beats moved');
const shot=async n=>{if(process.argv[3])await (await pg.$('#beatGuideCard')).screenshot({path:process.argv[3]+n+'.png'})};await shot(1);
const before=await T(()=>window.__TT_TEST__.track().tapMs);
const mk=pg.locator('#dragEditorMarkers > *').nth(5);await mk.scrollIntoViewIfNeeded();const bb=await mk.boundingBox();await pg.mouse.move(bb.x+bb.width/2,bb.y+bb.height/2);await pg.mouse.down();await pg.mouse.move(bb.x+bb.width/2+22,bb.y+bb.height/2,{steps:5});await pg.mouse.up();await pg.waitForTimeout(500);
const after=await T(()=>window.__TT_TEST__.track().tapMs);const ch=after.map((t,i)=>t-before[i]).filter(Boolean);ok(ch.length===1,'one beat dragged by '+ch+' ms');
c=await colors();console.log(c);ok(c.red>50&&c.blue>300,'after dragging: a red line appears and blue stays');ok(c.fb==='1 beat moved','says 1 beat moved');await shot(2);
const u=await T(()=>{const b=[...document.querySelectorAll('button')].find(x=>/^undo( last)?( edit)?$/i.test(x.textContent.trim())&&x.offsetParent&&!x.disabled&&x.id!=='scoreEditUndo');b?.click();return b?.id});await pg.waitForTimeout(400);c=await colors();ok(c.red===0&&c.fb==='No beats moved','undo ('+u+') takes the red line away');
await T(()=>{const t=document.getElementById('trackTempoMeasure');t.value=2;document.getElementById('trackTempoBpm').value=90;document.getElementById('addTrackTempoButton').click()});await pg.waitForTimeout(600);c=await colors();ok(c.red===0&&c.blue>200,'a tempo change rebuilds the blue lines');
// save with one moved beat, start over, reopen: the red line must come back
{await T(()=>document.querySelector('[data-remove-track-tempo]')?.click());await pg.waitForTimeout(500);const m2=pg.locator('#dragEditorMarkers > *').nth(5);await m2.scrollIntoViewIfNeeded();const q=await m2.boundingBox();await pg.mouse.move(q.x+q.width/2,q.y+q.height/2);await pg.mouse.down();await pg.mouse.move(q.x+q.width/2+22,q.y+q.height/2,{steps:5});await pg.mouse.up();await pg.waitForTimeout(400);
const n0=(await colors()).fb;await js('saveButton');await pg.waitForTimeout(400);await pg.fill('#saveName','Guide Piece');await js('confirmSaveButton');await pg.waitForTimeout(3000);
await pg.reload();await pg.waitForTimeout(1500);await js('dashLibraryButton');await pg.waitForTimeout(700);await T(()=>document.querySelector('#trackList [data-action=open]').click());
for(let i=0;i<300;i++){await pg.waitForTimeout(200);if(!(await T(()=>window.__TT_TEST__.busy()))&&i>15)break}await pg.waitForTimeout(1500);await T(()=>document.querySelector('[data-score-step="click"]').click());await pg.waitForTimeout(700);
c=await colors();console.log(c);ok(n0==='1 beat moved'&&c.fb==='1 beat moved'&&c.red>50&&c.leg.startsWith('From the score'),'saved and reopened: the moved beat is still red');}
ok(!errs.length,'no page errors '+errs.join('|'));console.log(fails?fails+' FAILED':'ALL PASS');await b.close();process.exit(fails?1:0)})();
