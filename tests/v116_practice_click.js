// Practice: click a measure or beat and Play starts there; clicking while it plays jumps there. usage: node tests/v116_practice_click.js <pdf> [shot]
const {chromium}=require('playwright');let fails=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fails++};
(async()=>{const b=await chromium.launch();const pg=await b.newPage({viewport:{width:+(process.env.W||1300),height:1000}});const errs=[];pg.on('pageerror',e=>errs.push(e.message));pg.on('dialog',d=>d.accept());const T=(f,...a)=>pg.evaluate(f,...a);const taps=()=>T(()=>window.__TT_TEST__.track().tapMs);
await pg.goto('http://localhost:8765/index.html?tt-test=1');await pg.waitForTimeout(800);await pg.setInputFiles('#createSheetPdfFile',process.argv[2]);for(let i=0;i<900;i++){await pg.waitForTimeout(200);if(!(await T(()=>window.__TT_TEST__.busy()))&&/ready/i.test(await T(()=>document.getElementById('scoreAnalysisStatus').textContent)))break}
await T(n=>{const s=document.getElementById('scoreSectionSelect');s.selectedIndex=n;s.dispatchEvent(new Event('change',{bubbles:true}))},+(1));await pg.waitForTimeout(1500);await T(()=>document.querySelector('[data-score-step="click"]').click());await pg.waitForTimeout(800);await T(()=>document.querySelector('.editor').style.setProperty('display','block','important'));

if(process.env.SEC==='2'){await pg.locator('#scoreFitPageButton').click();await pg.waitForTimeout(700)}

const wait=ms=>pg.waitForTimeout(ms);await T(()=>document.querySelector('[data-score-step="practice"]').click());await wait(900);
const meas=async m=>{const p=await T(m=>{const b=window.__TT_TEST__.scoreBoxes().find(b=>b.page===window.__TT_TEST__.page()&&b.measure===m),o=document.getElementById('scoreOverlay');let r=o.getBoundingClientRect();const y=r.top+(b.y0*.3+b.y1*.7)*r.height;if(y<200||y>innerHeight-60){document.getElementById('scoreStageShell').scrollTop+=y-innerHeight/2;r=o.getBoundingClientRect()}return[r.left+(b.x0*.35+b.x1*.65)*r.width,r.top+(b.y0*.3+b.y1*.7)*r.height]},m);if(process.env.W)await pg.mouse.click(...p);else await pg.mouse.click(...p);await wait(300)};
const ring=()=>T(()=>document.querySelector('.score-beat-mark.start')?.title.split(' ')[0]);const info=()=>pg.locator('#scorePracticeInfo').textContent();
await T(()=>{new MutationObserver(()=>{const p=document.getElementById('scorePlayhead');if(p&&!window.__first){const m=[...document.querySelectorAll('.score-beat-mark')].find(e=>e.style.left===p.style.left&&Math.abs(parseFloat(e.style.top)-parseFloat(p.style.top))<1);window.__first=m?m.title.split(' ')[0]:'?'}}).observe(document.getElementById('scoreOverlay'),{childList:true,subtree:true})});
const first=async()=>{await pg.waitForFunction(()=>window.__first,null,{timeout:9000}).catch(()=>{});return T(()=>window.__first)};const btn=()=>pg.locator('#scorePracticePlay').click();
const play=async()=>{await T(()=>{window.__first=null});await btn();const f=await first();await btn();await wait(300);return f};
ok(/Click a measure/.test(await info()),'it says you can click: '+await info());
await meas(6);ok(await ring()==='M6.1'&&/M6/.test(await info())&&await pg.locator('#scorePracticeFrom').inputValue()==='6','clicking M6 chooses it: '+await info());if(process.argv[3])await pg.screenshot({path:process.argv[3]});
let f=await play();ok(f==='M6.1','Play starts at '+f);f=await play();ok(f==='M6.1','Stop and Play again: '+f);
const bt=pg.locator('.score-beat-mark[title^="M9.3 "]');await bt.dispatchEvent('click');await wait(300);f=await play();ok(f==='M9.3','a beat: plays from '+f);
await T(()=>{window.__first=null});await btn();await first();await wait(500);await T(()=>{window.__first=null});await meas(3);await T(()=>{window.__first=null});await wait(100);ok(/^M3 /.test(await info())&&await pg.locator('#scorePracticePlay').textContent()==='■ Stop','clicking while it plays jumps there and keeps playing: '+await info());await btn();await wait(300);
f=await play();ok(f==='M3.1','and Play starts there again: '+f);
await btn();await wait(500);await meas(8);await T(()=>{window.__first=null});f=await first();ok(f==='M8.1','clicking during the count-in: '+f);await btn();await wait(300);
await pg.locator('#scorePracticeFrom').fill('5');await pg.keyboard.press('Enter');await wait(300);f=await play();ok(f==='M5.1','typing a measure still works: '+f);await pg.locator('#scorePracticeFrom').fill('1');f=await play();ok(f==='M1.1','back to the start: '+f);
ok(await pg.locator('.tempo-edit:visible,.ramp-open:visible,.meter-edit:visible').count()===0,'nothing can be changed by accident in Practice');
ok(!errs.length,'no page errors '+errs.join('|'));console.log(fails?fails+' FAILED':'ALL PASS');await b.close();process.exit(fails?1:0)})();
