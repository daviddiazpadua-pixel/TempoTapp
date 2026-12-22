// Only one tag on the score at a time. usage: node tests/v1151_one_tag.js <pdf> [shot]
const {chromium}=require('playwright');let fails=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fails++};
(async()=>{const b=await chromium.launch();const pg=await b.newPage({viewport:{width:+(process.env.W||1300),height:1000}});const errs=[];pg.on('pageerror',e=>errs.push(e.message));pg.on('dialog',d=>d.accept());const T=(f,...a)=>pg.evaluate(f,...a);const taps=()=>T(()=>window.__TT_TEST__.track().tapMs);
await pg.goto('http://localhost:8765/index.html?tt-test=1');await pg.waitForTimeout(800);await pg.setInputFiles('#createSheetPdfFile',process.argv[2]);for(let i=0;i<900;i++){await pg.waitForTimeout(200);if(!(await T(()=>window.__TT_TEST__.busy()))&&/ready/i.test(await T(()=>document.getElementById('scoreAnalysisStatus').textContent)))break}
await T(()=>{const s=document.getElementById('scoreSectionSelect');s.selectedIndex=1;s.dispatchEvent(new Event('change',{bubbles:true}))});await pg.waitForTimeout(1500);await T(()=>document.querySelector('[data-score-step="click"]').click());await pg.waitForTimeout(800);await T(()=>document.querySelector('.editor').style.setProperty('display','block','important'));

await T(()=>document.getElementById('scoreOverlay').scrollIntoView({block:'start'}));
const n=()=>T(()=>[document.querySelectorAll('.score-tempo-tag').length,document.querySelectorAll('.score-dot-flag').length,(document.querySelector('.score-tempo-tag,.score-dot-flag')?.textContent||'').slice(0,12)]);
const dot=async i=>{await pg.locator(`.score-beat-mark.tappable[data-beat-index="${i}"]`).first().dispatchEvent('click');await pg.waitForTimeout(400);return n()};
const meas=async m=>{const p=await T(m=>{const b=window.__TT_TEST__.scoreBoxes().find(b=>b.measure===m),r=document.getElementById('scoreOverlay').getBoundingClientRect();return[r.left+(b.x0*.35+b.x1*.65)*r.width,r.top+(b.y0*.25+b.y1*.75)*r.height]},m);await pg.mouse.click(...p);await pg.waitForTimeout(400);return n()};
const is=(v,a,b,re,m)=>ok(v[0]===a&&v[1]===b&&re.test(v[2]),m+' -> '+JSON.stringify(v));
is(await meas(2),1,0,/^M2/,'click measure 2');is(await dot(8),0,1,/^M3 . beat 2/,'then a beat in measure 3: only the beat');if(process.argv[3])await (await pg.$('#scoreStage')).screenshot({path:process.argv[3]+'1.png'});
is(await meas(3),1,0,/^M3/,'then that measure: only the measure');ok(await pg.locator('.score-beat-mark.start').count()===1,'the start ring stays');
is(await dot(8),0,1,/^M3 . beat 2/,'the same beat again: only the beat');is(await dot(9),0,1,/^M3 . beat 3/,'another beat');is(await dot(9),0,0,/^$/,'tap it again: nothing');
is(await meas(4),1,0,/^M4/,'measure 4');is(await meas(5),1,0,/^M5/,'measure 5 replaces it');is(await meas(5),0,0,/^$/,'click again: nothing');
await dot(8);await T(()=>document.querySelector('[data-score-step="layout"]').click());await pg.waitForTimeout(400);const l=await meas(4);ok(l[0]+l[1]<=1,'step 1 too -> '+JSON.stringify(l));
ok(!errs.length,'no page errors '+errs.join('|'));console.log(fails?fails+' FAILED':'ALL PASS');await b.close();process.exit(fails?1:0)})();
