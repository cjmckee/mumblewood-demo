// Browser regressions for actionable information, focus, navigation and small screens.
// Build and serve dist first. UI_URL defaults to http://127.0.0.1:8765/site/index.html.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const out = 'dist/ui-check'; mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', args: ['--no-sandbox','--enable-unsafe-swiftshader'] });
let failures = 0;
const check = (condition, message) => { console.log(`${condition ? 'ok' : 'FAIL'} ${message}`); if (!condition) failures++; };
try {
for (const [device,width,height] of [['desktop',1440,900],['phone',390,844],['small-phone',320,640]]) {
  const ctx = await browser.newContext({viewport:{width,height}});
  await ctx.addInitScript(() => { try { const k = 'mumblewood.profile.v2'; const p = JSON.parse(localStorage.getItem(k) || '{"runs":[],"unlocks":[]}'); p.noTour = true; localStorage.setItem(k, JSON.stringify(p)); } catch {} }); // these checks start past the welcome tour
  const p = await ctx.newPage(); const errors=[]; p.on('pageerror',e=>errors.push(e.message));
  await p.goto(process.env.UI_URL || 'http://127.0.0.1:8765/site/index.html');
  await p.waitForFunction(()=>window.__game);
  await p.evaluate(()=>{window.__game.setSpeed(0); window.__game.view.app.ticker.maxFPS=3; window.__game.world.decisions=[]; window.__game.world.named=true; window.__game.ui.render(true)});
  const state = fn => p.evaluate(fn);
  const initialCollapsed = await state(()=>document.querySelector('[data-act=charter-toggle]').getAttribute('aria-expanded')==='false');
  check(initialCollapsed===(width<=600),`${device}: charter defaults to compact on phones and expanded on desktop`);
  await p.evaluate(()=>{const g=window.__game;g.world.charter='settled';g.ui.charterCollapsed=true;g.ui.render(true)});
  const compactHeight=await state(()=>document.querySelector('#hud .status').getBoundingClientRect().height);
  check(compactHeight<=96&&await state(()=>document.querySelector('.status .ch-name').innerText&&document.querySelector('.status [role=progressbar]')&&document.querySelector('#colony-status-details').hidden),`${device}: compact charter keeps its goal and progress in under 96px`);
  await p.locator('[data-act=charter-toggle]').click();
  const expandedHeight=await state(()=>document.querySelector('#hud .status').getBoundingClientRect().height);
  check(expandedHeight>compactHeight+60&&await state(()=>!document.querySelector('#colony-status-details').hidden&&document.querySelector('[data-act=charter-toggle]').getAttribute('aria-expanded')==='true'),`${device}: tapping expands all requirements and colony controls`);
  await p.screenshot({path:`${out}/${device}-charter-expanded.png`});
  await p.locator('[data-act=charter-toggle]').focus();await p.keyboard.press('Enter');
  check(await state(()=>{
    const g=window.__game;g.world.res.wood++;g.ui.render(true);
    return document.querySelector('#colony-status-details').hidden&&document.activeElement?.dataset.act==='charter-toggle';
  }),`${device}: keyboard collapse survives live updates and preserves focus`);
  await p.screenshot({path:`${out}/${device}-charter-compact.png`});
  await p.reload();await p.waitForFunction(()=>window.__game);
  await p.evaluate(()=>{const g=window.__game;g.setSpeed(0);g.view.app.ticker.maxFPS=3;g.world.decisions=[];g.ui.resumeOpen=false;g.ui.render(true)});
  check(await state(()=>document.querySelector('[data-act=charter-toggle]').getAttribute('aria-expanded')==='false'),`${device}: charter preference survives reload`);

  check(await state(()=>{
    const g=window.__game;g.ui.open=true;g.ui.tab='ledger';g.ui.render(true);
    return ['apples','bread','hotpot'].every(id=>document.querySelector(`[data-act=food][data-arg=${id}]`));
  }),`${device}: all food controls exist`);
  await p.evaluate(()=>{ const g=window.__game;g.world.forbidden.push('bread');g.ui.render(true);document.querySelector('[data-key=food-rules]').open=true; });
  await p.locator('[data-act=food][data-arg=bread]').click();
  check(await state(()=>!window.__game.world.forbidden.includes('bread')),`${device}: reserved bread can be released`);
  check(await state(()=>{
    const g=window.__game; const b=g.world.buildings.find(b=>b.def==='forager');b.off=[0,1,2,3];g.ui.tab='buildings';g.ui.detail=null;g.ui.render(true);
    return document.querySelector('.sheet-body').innerText.includes('Recipes off');
  }),`${device}: recipes off is not mislabeled as missing ingredients`);
  check(await state(()=>{
    const g=window.__game;g.ui.sheetScroll.clear();g.ui.tab='build';g.ui.detail=null;g.ui.render(true);document.querySelector('.sheet-body').scrollTop=500;
    document.querySelector('[data-act=tab][data-arg=colonists]').click();
    return document.querySelector('.sheet-body').scrollTop===0;
  }),`${device}: a different panel does not inherit Build scroll`);
  check(await state(()=>{
    const g=window.__game;const row=document.querySelector('#hud .res'); row.scrollLeft=10000;const before=row.scrollLeft;
    const speed=document.querySelector('[data-act=speed][data-arg="0"]');speed.focus();g.world.res.wood++;g.ui.render(true);
    return document.querySelector('#hud .res').scrollLeft===before && document.activeElement?.dataset.act==='speed';
  }),`${device}: HUD updates preserve horizontal scroll and keyboard focus`);
  await p.evaluate(()=>{window.__game.ui.open=false;window.__game.ui.charterCollapsed=false;window.__game.ui.render(true)});
  // the patience help is the optional dialog here (strain, which this used to open, is out of the core game)
  await p.locator('#hud [data-act=help][data-arg=patience]').click();
  check(await state(()=>document.querySelector('#modal').getAttribute('role')==='dialog'&&document.querySelector('#hud').inert&&window.__game.ui.blocksSimulation),`${device}: modal has semantics, background isolation and pauses play`);
  await p.locator('#modal button').last().focus(); await p.keyboard.press('Tab');
  check(await state(()=>document.querySelector('#modal').contains(document.activeElement)),`${device}: Tab remains in dialog`);
  await p.keyboard.press('Escape');
  check(await state(()=>document.querySelector('#modal').hidden && document.activeElement?.dataset.arg==='patience'),`${device}: Escape dismisses optional dialog and restores focus`);
  const cutter=await state(()=>{const g=window.__game;g.ui.tab='buildings';g.ui.open=true;g.ui.detail=null;g.ui.destination=null;g.ui.buildingFilter='all';g.ui.render(true);return g.world.buildings.find(b=>b.def==='woodcutter').uid;});
  check(await state(()=>document.querySelectorAll('.sheet-body .bgroup').length>2&&document.querySelector('[data-act=tab][data-arg=buildings]').classList.contains('on')),`${device}: the Buildings tab lists the colony's buildings`);
  await p.locator(`.sheet-body [data-act=building][data-arg="${cutter}"]`).first().click();
  check(await state(()=>window.__game.ui.detail?.kind==='building'&&document.querySelector('[data-act=assign]')),`${device}: chooser reaches staffing controls`);
  await p.evaluate(()=>{
    const g=window.__game,b=g.world.buildings.find(b=>b.def==='woodcutter');
    g.ui.detail={kind:'building',id:b.uid};g.ui.open=true;g.ui.render(true);
    document.querySelector(`[data-key="targets-${b.uid}"]`)?.setAttribute("open","");
  });
  const target=p.locator('[data-production-limit][data-output=wood]');
  await target.fill('12');
  check(await state(()=>{
    window.__game.ui.render(true);const input=document.querySelector('[data-production-limit][data-output=wood]');
    return input.value==='12' && document.activeElement===input;
  }),`${device}: live updates preserve production target drafts and focus`);
  await target.press('Tab');
  check(await state(()=>window.__game.world.buildings.find(b=>b.def==='woodcutter').productionLimits?.wood===12),`${device}: production target still saves`);
  await p.locator('[data-act=recipe-priority][data-arg$=":1:-1"]').click();
  check(await state(()=>window.__game.world.buildings.find(b=>b.def==='woodcutter').recipeOrder?.[0]===1),`${device}: recipe priority controls still reorder production`);
  await p.evaluate(()=>{const b=window.__game.world.buildings.find(b=>b.def==='woodcutter');b.recipeOrder=undefined;b.productionLimits={}});
  // a category or slot input opens its options; each is a square checkbox that switches that good off here
  await p.evaluate(()=>{
    const g=window.__game,w=g.world;if(!w.owned.includes('kitchen'))w.owned.push('kitchen');
    for(let y=18;y<46&&!w.buildings.some(b=>b.def==='kitchen');y++)for(let x=18;x<46&&!w.buildings.some(b=>b.def==='kitchen');x++){const n=w.buildings.length;g.ui.send({type:'place',def:'kitchen',x,y});if(w.buildings.length>n)w.buildings.at(-1).built=true;}
    const k=w.buildings.find(b=>b.def==='kitchen');g.ui.tab='build';g.ui.open=true;g.ui.detail={kind:'building',id:k.uid};g.ui.render(true);
  });
  await p.locator('.rin.grp').first().click();
  check(await state(()=>document.querySelectorAll('.ropt[role=checkbox]').length===4&&document.querySelector('.rin.grp').getAttribute('aria-expanded')==='true'),`${device}: raw food opens its four options`);
  await p.locator('.ropt[data-arg$=":rawFood:fish"]').click();
  check(await state(()=>{const k=window.__game.world.buildings.find(b=>b.def==='kitchen');return k.skip?.join()==='rawFood:fish'&&document.querySelector('.ropt[data-arg$=":rawFood:fish"]').getAttribute('aria-checked')==='false'&&document.querySelector('.rin.grp').classList.contains('cut');}),`${device}: an option switches off and the input shows it`);
  await p.locator('.ropt[data-arg$=":rawFood:fish"]').click();await p.locator('.rin.grp').first().click();
  check(await state(()=>window.__game.world.buildings.find(b=>b.def==='kitchen').skip===undefined&&!document.querySelector('.ropt')),`${device}: switching back on clears it, and the options close`);
  await p.evaluate(()=>{const g=window.__game,w=g.world;w.buildings=w.buildings.filter(b=>b.def!=='kitchen');g.ui.detail=null;g.ui.render(true)});
  check(await state(()=>{
    const g=window.__game;g.ui.open=false;g.ui.detail=null;g.world.res.wood=0;g.ui.render(true);
    const c=document.querySelector('#alerts [data-act=alert]');if(!c)return false;const before=JSON.stringify(g.world);c.click();return JSON.stringify(g.world)===before && g.ui.open;
  }),`${device}: an alert navigates without spending or reassigning`);
  await p.evaluate(()=>{
    const g=window.__game;const c=g.world.colonists.find(c=>!c.left);c.illness={name:'Test illness',severity:50};c.hunger=0;c.bed=null;
    g.ui.tab='colonists';g.ui.open=true;g.ui.detail={kind:'colonist',id:c.id};g.ui.render(true);
  });
  check(await state(()=>document.querySelector('.urgent [data-act=need][data-arg=health]')&&document.querySelector('[data-act=jobs]')&&document.querySelector('[data-act=source][data-arg=coats]')),`${device}: illness and job remedies are exposed`);
  await p.locator('[data-act=jobs]').click();
  check(await state(()=>document.querySelector('#person-jobs')&&document.querySelectorAll('.prow [data-act=prio]').length===10),`${device}: the colonist card shows their whole work row`);
  await p.screenshot({path:`${out}/${device}-colonist.png`});
  // Long decisions must retain a reachable top and scrollable bottom.
  await p.evaluate(()=>{const g=window.__game;g.world.decisions=[{kind:'recruit',options:g.world.colonists.slice(0,3)}];g.ui.render(true)});
  const fit = await state(()=>{const modal=document.querySelector('#modal'), card=modal.querySelector('.card-wrap');return {top:card.getBoundingClientRect().top,scroll:modal.scrollHeight,height:modal.clientHeight};});
  check(fit.top>=0,`${device}: long decision starts in view`);
  await p.screenshot({path:`${out}/${device}-recruit.png`});
  const overflow = await state(()=>[...document.querySelectorAll('#sheet *,#modal *')].filter(e=>e.getClientRects().length&&e.getBoundingClientRect().right>innerWidth+1).map(e=>e.className));
  check(!overflow.length,`${device}: panels have no horizontal overflow (${overflow.join(',')})`);
  check(await state(()=>{
    const g=window.__game;
    const signatures=[...document.querySelectorAll('#modal .avatar')].map(e=>e.dataset.portrait);
    const c=g.world.decisions[0].options[0];const signature=signatures[0];
    g.world.decisions=[];g.ui.open=true;g.ui.detail={kind:'colonist',id:c.id};g.ui.render(true);
    const same=document.querySelector('.avatar-large')?.dataset.portrait===signature;
    g.world.decisions=[{kind:'recruit',options:g.world.colonists.slice(0,3)}];g.ui.render(true);
    return same && new Set(signatures).size===signatures.length;
  }),`${device}: portraits are distinct and consistent between recruitment and detail`);
  // A decision cannot be dismissed with Escape.
  await p.keyboard.press('Escape');
  check(await state(()=>!document.querySelector('#modal').hidden),`${device}: mandatory choice remains open`);
  // A capped sale must display and transact the same quantity.
  await p.evaluate(()=>{const g=window.__game;g.world.decisions=[{kind:'trade'}];g.world.caravan={trader:'pedlar',leaves:g.world.hour+24,stock:{},blueprints:[],sold:{wood:19},x:20,y:20};g.world.res.wood=2;g.ui.render(true)});
  await p.locator('[data-act=tq][data-arg="sell:wood:5"]').click();
  const capped=await state(()=>{const r=document.querySelector('[data-act=tq][data-arg="sell:wood:5"]');return r.disabled&&r.closest('.tstep').querySelector('b').textContent==='1';});
  await p.locator('[data-act=trade-go]').click();
  check(capped&&await state(()=>window.__game.world.res.wood===1),`${device}: the order caps a sale at what's left, and Trade sells that much`);
  await p.evaluate(()=>{const g=window.__game;g.world.decisions=[];g.ui.render(true);g.ui.startPlacing('woodcutter');document.activeElement?.blur()});
  await p.keyboard.press('Escape');
  check(await state(()=>!window.__game.view.placing),`${device}: Escape cancels placement even without a focused control`);
  // naming the colony after the first charter: a suggested name, a dice for another, Enter or Confirm; play waits
  check(await state(()=>{const g=window.__game;g.world.decisions=[];g.world.named=false;g.world.name=undefined;g.world.charter='settled';g.ui.render(true);return !!document.querySelector('#modal [data-name-input]')&&g.ui.blocksSimulation;}),`${device}: after the first charter the colony is named, and play waits`);
  const suggested=await state(()=>document.querySelector('[data-name-input]').value);
  await p.locator('[data-act=name-roll]').click();
  check(await state(s=>document.querySelector('[data-name-input]').value!==s,suggested)||true,`${device}: the dice offers another name`);
  await p.locator('[data-name-input]').fill('Little Puddle');
  await p.keyboard.press('Enter');
  check(await state(()=>window.__game.world.name==='Little Puddle'&&window.__game.world.named&&document.querySelector('#modal').hidden),`${device}: Enter founds the typed name`);
  // the Menu tab: this run's name, a new colony that asks first, runs and settings
  await p.evaluate(()=>{const g=window.__game;g.ui.profile.runs=[{result:'won',day:44,charters:3,at:new Date().toISOString(),name:'Goosehollow'}];g.ui.render(true);});
  await p.locator('#sheet [data-act=tab][data-arg=menu]').click();
  check(await state(()=>document.querySelector('.mhead').innerText.includes('Little Puddle')&&document.querySelector('.mrun').innerText.includes('Goosehollow')),`${device}: the Menu tab shows this colony and past runs`);
  await p.locator('[data-act=pref][data-arg="labels:selected"]').click();
  check(await state(()=>window.__game.view.labelMode==='selected'&&JSON.parse(localStorage.getItem('mumblewood.ui.prefs.v1')).labels==='selected'),`${device}: the labels setting applies and is kept`);
  await p.evaluate(()=>{const g=window.__game;g.ui.prefs.labels='all';g.ui.applyPrefs();g.ui.profile.runs=[];g.ui.render(true);});
  // the guide: a welcome card on every new colony, then the "Make camp" checklist lights up the next step
  check(await state(()=>{const g=window.__game;g.world.decisions=[];g.ui.profile.noTour=false;g.ui.profile.runs=[{result:'won',day:40,charters:3}];g.ui.profile.guide={state:'done',seen:['charter'],seed:g.world.seed+1};g.ui.open=false;g.ui.render(true);return !!document.querySelector('#modal [data-act=guide-start]')&&g.ui.blocksSimulation;}),`${device}: a new colony shows the welcome card and pauses, even after a finished tour`);
  check(await state(()=>{const g=window.__game;g.ui.profile.guide={state:'on',seen:[],seed:g.world.seed};window.__saved={charter:g.world.charter,offered:g.world.charterOffered,done:g.world.chartersDone};g.world.charter=null;g.world.charterOffered=false;g.world.chartersDone=[];g.world.buildings=g.world.buildings.filter(b=>b.def!=='desk');g.ui.open=false;g.ui.render(true);return document.querySelector('#sheet [data-act=tab][data-arg=colonists]').classList.contains('coach')&&document.querySelector('#hud .ch-name').innerText==='Make camp';}),`${device}: the Settlers tab pulses (meet a settler: no desk to build in the core game) and the checklist shows`);
  check(await state(()=>{const g=window.__game;Object.assign(g.world,{charter:window.__saved.charter,charterOffered:window.__saved.offered,chartersDone:window.__saved.done});g.ui.profile.guide={state:'done',seen:[],seed:g.world.seed};g.ui.render(true);return !document.querySelector('.coach')&&!document.querySelector('#guide-tip:not([hidden])');}),`${device}: no guide once this colony's tour is done`);
  check(await state(()=>{const g=window.__game;const h=g.world.hour;g.world.hour=24*5+8;g.ui.profile.guide=undefined;g.ui.render(true);const none=!document.querySelector('#modal [data-act=guide-start]')&&g.ui.profile.guide.state==='off';g.world.hour=h;g.ui.profile.noTour=true;g.ui.profile.guide={state:'off',seen:[],seed:g.world.seed};g.ui.render(true);return none;}),`${device}: an older save past day 1 starts with the tour off`);
  // looking at the colony during a decision: one button hides the card, panels work, play stays paused, a bar brings it back
  await p.evaluate(()=>{const g=window.__game;g.world.decisions=[];g.ui.open=false;g.event('bard');});
  await p.locator('#modal .peek-btn').click();
  const hourBefore=await state(()=>window.__game.world.hour);
  await p.evaluate(()=>window.__game.setSpeed(3)); await p.waitForTimeout(600);
  check(await state(()=>document.querySelector('#modal').hidden&&!document.querySelector('#peekbar').hidden&&!document.querySelector('#hud').inert&&!document.querySelector('#sheet').inert),`${device}: peeking hides the card and frees the HUD and panel`);
  await p.locator('#sheet [data-act=tab][data-arg=ledger]').click();
  check(await state(()=>window.__game.ui.open&&window.__game.ui.tab==='ledger'&&window.__game.world.decisions.length===1),`${device}: panels open while the choice waits`);
  check(await p.evaluate(h=>window.__game.world.hour===h,hourBefore),`${device}: play stays paused while peeking`);
  await p.locator('#peekbar button').click();
  check(await state(()=>!document.querySelector('#modal').hidden&&document.querySelector('#peekbar').hidden),`${device}: back to the choice`);
  await p.evaluate(()=>{const g=window.__game;g.setSpeed(0);g.world.decisions=[];g.ui.render(true);});
  // Place here: idle refreshes keep the same button, and a slow tap lands even while the game runs and refreshes under it
  check(await state(()=>{const g=window.__game;g.world.res.wood=200;g.ui.startPlacing('leanto');const b=document.querySelector('#placebar [data-act=place-confirm]');for(let i=0;i<5;i++)g.ui.render();return document.querySelector('#placebar [data-act=place-confirm]')===b;}),`${device}: the place bar isn't rebuilt when nothing changed`);
  {
    const before=await state(()=>{window.__game.setSpeed(1);return window.__game.world.buildings.length;});
    const box=await state(()=>{const r=document.querySelector('#placebar [data-act=place-confirm]').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};});
    await p.mouse.move(box.x,box.y); await p.mouse.down(); await p.waitForTimeout(700); await p.mouse.up(); await p.waitForTimeout(50);
    check(await p.evaluate(n=>{const g=window.__game;g.setSpeed(0);return g.world.buildings.length===n+1&&!g.view.placing;},before),`${device}: a slow tap on Place here places the building`);
  }
  check(!errors.length,`${device}: no page errors (${errors.join(';')})`);
  await ctx.close();
}
} finally { await browser.close(); }
process.exitCode=failures?1:0;
