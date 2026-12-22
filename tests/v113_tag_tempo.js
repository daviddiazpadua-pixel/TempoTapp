// Typing a tempo in the tags on the score. usage: node tests/v113_tag_tempo.js <pdf> [shot]
const {chromium}=require('playwright');let fails=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fails++};
(async()=>{const b=await chromium.launch();const pg=await b.newPage({viewport:{width:+(process.env.W||1300),height:1000}});const errs=[];pg.on('pageerror',e=>errs.push(e.message));pg.on('dialog',d=>d.accept());const T=(f,...a)=>pg.evaluate(f,...a);const taps=()=>T(()=>window.__TT_TEST__.track().tapMs);
await pg.goto('http://localhost:8765/index.html?tt-test=1');await pg.waitForTimeout(800);await pg.setInputFiles('#createSheetPdfFile',process.argv[2]);for(let i=0;i<900;i++){await pg.waitForTimeout(200);if(!(await T(()=>window.__TT_TEST__.busy()))&&/ready/i.test(await T(()=>document.getElementById('scoreAnalysisStatus').textContent)))break}
await T(()=>{const s=document.getElementById('scoreSectionSelect');s.selectedIndex=1;s.dispatchEvent(new Event('change',{bubbles:true}))});await pg.waitForTimeout(1500);await T(()=>document.querySelector('[data-score-step="click"]').click());await pg.waitForTimeout(800);await T(()=>document.querySelector('.editor').style.setProperty('display','block','important'));
const gaps=(t)=>t.slice(1).map((x,i)=>x-t[i]);const diff=(a,b)=>gaps(a).map((g,i)=>[i,gaps(b)[i]-g]).filter(x=>Math.abs(x[1])>2);
const near=(a,b)=>Math.abs(a-b)<=2;
// m1 = 3/4 (beats 0-2), m2 = 4/4 (beats 3-6)
const t0=await taps();await pg.locator('.score-beat-mark.tappable[data-beat-index="4"]').first().dispatchEvent('click');await pg.waitForTimeout(400);
const f=pg.locator('.score-dot-flag .tempo-edit');ok(await f.count()===1,'green tag has an editable number: '+await f.inputValue());
await f.click();await pg.waitForTimeout(150);ok(await pg.locator('.score-dot-flag').count()===1,'clicking the number keeps the tag open');await pg.keyboard.type('120');await pg.keyboard.press('Enter');await pg.waitForTimeout(500);
let t1=await taps(),d=diff(t0,t1);ok(d.length===1&&d[0][0]===4&&near(t1[5]-t1[4],500),'only that beat changed, to '+(t1[5]-t1[4])+' ms (120 BPM = 500)');ok(await f.inputValue()==='120','tag now says '+await f.inputValue());
if(process.argv[3])await (await pg.$('#scoreStage')).screenshot({path:process.argv[3]+'1.png'});
const box=await T(()=>{const b=window.__TT_TEST__.scoreBoxes().find(b=>b.measure===2),r=document.getElementById('scoreOverlay').getBoundingClientRect();return[r.left+(b.x0*.35+b.x1*.65)*r.width,r.top+(b.y0*.25+b.y1*.75)*r.height]});
await pg.mouse.click(...box);await pg.waitForTimeout(400);const g=pg.locator('.score-tempo-tag .tempo-edit');ok(await g.count()===1,'clicking the measure shows its editable tempo: '+(await g.count()?await g.inputValue():''));
if(process.argv[3])await (await pg.$('#scoreStage')).screenshot({path:process.argv[3]+'2.png'});
await g.click();await pg.keyboard.type('100');await pg.keyboard.press('Tab');await pg.waitForTimeout(500);let t2=await taps();d=diff(t0,t2).map(x=>x[0]);ok(d.join()==='3,4,5,6'&&[3,4,5,6].every(i=>near(t2[i+1]-t2[i],600)),'the whole measure is 100 BPM, nothing else changed ('+d+')');
ok(await g.inputValue()==='100','measure tag says '+await g.inputValue());
await g.click();await pg.keyboard.type('5');await pg.keyboard.press('Enter');await pg.waitForTimeout(300);ok(JSON.stringify(await taps())===JSON.stringify(t2)&&await g.inputValue()==='100','a tempo of 5 is refused');
await g.click();await pg.keyboard.type('77');await pg.keyboard.press('Escape');await pg.waitForTimeout(300);ok(JSON.stringify(await taps())===JSON.stringify(t2),'Escape cancels');
ok(await T(()=>document.getElementById('timingFeedback').textContent)==='No beats moved','tempo changes are not counted as moved beats');
// rebuild keeps it
await T(()=>{document.getElementById('scoreMakeClickButton').click()});await pg.waitForTimeout(900);let t3=await taps();ok(t3.every((x,i)=>Math.abs(x-t2[i])<=6),'rebuilding the click track keeps the change');
// 7/8 measure
const m78=await T(()=>{const h=window.__TT_TEST__;for(let m=1;m<40;m++)if(h.meter(m)==='7/8')return m});
// drag, then change tempo: moved beat survives; undo restores
const mk=pg.locator('#dragEditorMarkers > *').nth(8);await mk.scrollIntoViewIfNeeded();const q=await mk.boundingBox();await pg.mouse.move(q.x+q.width/2,q.y+q.height/2);await pg.mouse.down();await pg.mouse.move(q.x+q.width/2+15,q.y+q.height/2,{steps:4});await pg.mouse.up();await pg.waitForTimeout(400);const a=await taps();
await pg.locator('.score-beat-mark.tappable[data-beat-index="4"]').first().dispatchEvent('click');await pg.waitForTimeout(500);await pg.locator('.score-dot-flag .tempo-edit').scrollIntoViewIfNeeded();await pg.locator('.score-dot-flag .tempo-edit').click();await pg.keyboard.type('80');await pg.keyboard.press('Enter');await pg.waitForTimeout(400);ok(await T(()=>document.getElementById('timingFeedback').textContent)==='1 beat moved','a beat moved by hand stays moved after a tempo change');
await T(()=>document.getElementById('undoEditButton').click());await pg.waitForTimeout(400);ok(JSON.stringify(await taps())===JSON.stringify(a),'Undo takes the tempo change back');ok(await T(()=>document.getElementById('timingFeedback').textContent)==='1 beat moved','and keeps the moved beat');
// layout step + practice
await T(()=>document.querySelector('[data-score-step="practice"]').click());await pg.waitForTimeout(500);ok(await pg.locator('.tempo-edit:visible').count()===0,'numbers are locked in practice');
ok(!errs.length,'no page errors '+errs.join('|'));console.log(fails?fails+' FAILED':'ALL PASS');await b.close();process.exit(fails?1:0)})();
