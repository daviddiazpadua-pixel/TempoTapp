// Step 1 (Line up the page) is only boxes and dots: no tempo or time signature pop-ups. usage: node tests/v117_lineup.js <pdf> [shot]
const {chromium}=require('playwright');let fails=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fails++};
(async()=>{const b=await chromium.launch();const pg=await b.newPage({viewport:{width:+(process.env.W||1300),height:1000}});const errs=[];pg.on('pageerror',e=>errs.push(e.message));pg.on('dialog',d=>d.accept());const T=(f,...a)=>pg.evaluate(f,...a);const taps=()=>T(()=>window.__TT_TEST__.track().tapMs);
await pg.goto('http://localhost:8765/index.html?tt-test=1');await pg.waitForTimeout(800);await pg.setInputFiles('#createSheetPdfFile',process.argv[2]);for(let i=0;i<900;i++){await pg.waitForTimeout(200);if(!(await T(()=>window.__TT_TEST__.busy()))&&/ready/i.test(await T(()=>document.getElementById('scoreAnalysisStatus').textContent)))break}
await T(n=>{const s=document.getElementById('scoreSectionSelect');s.selectedIndex=n;s.dispatchEvent(new Event('change',{bubbles:true}))},+(1));await pg.waitForTimeout(1500);await T(()=>document.querySelector('[data-score-step="click"]').click());await pg.waitForTimeout(800);await T(()=>document.querySelector('.editor').style.setProperty('display','block','important'));

if(process.env.SEC==='2'){await pg.locator('#scoreFitPageButton').click();await pg.waitForTimeout(700)}

const wait=ms=>pg.waitForTimeout(ms),step=async s=>{await T(s=>document.querySelector('[data-score-step="'+s+'"]').click(),s);await wait(500)};
const pops=()=>pg.locator('.score-tempo-tag,.score-dot-flag,.score-ramp,.score-overlay .tempo-edit,.score-overlay .meter-edit,.ramp-open').count();
const at=(m,fx,fy)=>T(([m,fx,fy])=>{const o=document.getElementById('scoreOverlay');o.scrollIntoView({block:'start'});const b=window.__TT_TEST__.scoreBoxes().find(b=>b.page===window.__TT_TEST__.page()&&b.measure===m),r=o.getBoundingClientRect();return[r.left+(b.x0+(b.x1-b.x0)*fx)*r.width,r.top+(b.y0+(b.y1-b.y0)*fy)*r.height]},[m,fx,fy]);
const click=async m=>{await pg.mouse.click(...await at(m,.65,.7));await wait(400)};const dot=async t=>{await T(()=>document.getElementById('scoreOverlay').scrollIntoView({block:'start'}));const r=await pg.locator(`.score-beat-mark[title^="${t} "],.score-beat-mark[title^="${t}"]`).first().boundingBox();return[r.x+r.width/2,r.y+r.height/2]};
await click(3);ok(await pops()>=1,'step 2 has the measure pop-up');await step('layout');ok(await pops()===0,'step 1: it is gone');
await click(4);ok(await pops()===0&&await pg.locator('.selected').count()>=1,'clicking a measure selects its box, no pop-up');if(process.argv[3])await pg.screenshot({path:process.argv[3]});await click(5);ok(await pops()===0,'another one too');
let d=await dot('M2.3');await pg.mouse.click(...d);await wait(400);ok(await pops()===0&&await pg.locator('.score-beat-mark.start').count()===0,'clicking a dot: no pop-up, no ring');
const tm=await T(()=>JSON.stringify(window.__TT_TEST__.track().tapMs));d=await dot('M2.3');await pg.mouse.move(...d);await pg.mouse.down();await pg.mouse.move(d[0]+6,d[1],{steps:4});await pg.mouse.up();await wait(500);const e=await dot('M2.3');ok(e[0]-d[0]>3,'dots still drag ('+(e[0]-d[0]).toFixed(1)+' px)');ok(await pops()===0,'and nothing pops up after dragging');ok(await T(()=>JSON.stringify(window.__TT_TEST__.track().tapMs))===tm,'the tempo is not touched');
ok(!(await pg.locator('#rampAddButton').isVisible())&&!(await pg.locator('#openMapsButton').isVisible()),'no tempo buttons in step 1');
await pg.locator('#scoreFullscreenButton').click();await wait(600);await click(4);ok(await pops()===0&&!(await pg.locator('#rampAddButton').isVisible()),'full screen: the same');await pg.locator('#scoreFullscreenButton').click();await wait(400);
await step('click');await click(3);ok(await pops()>=1,'step 2 still has its pop-ups');
ok(!errs.length,'no page errors '+errs.join('|'));console.log(fails?fails+' FAILED':'ALL PASS');await b.close();process.exit(fails?1:0)})();
