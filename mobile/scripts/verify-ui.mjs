// Disposable localhost browser verification; no production credentials/profile.
import assert from 'node:assert/strict';
import { mkdir,writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';
const modulePath=process.env.LIFEBOARD_PLAYWRIGHT_MODULE;
if(!modulePath)throw Error('Set LIFEBOARD_PLAYWRIGHT_MODULE to the installed Playwright index.mjs');
const {chromium}=await import(pathToFileURL(modulePath));
const base=process.env.LIFEBOARD_UI_BASE||'http://127.0.0.1:4174';
let server;
if(!process.env.LIFEBOARD_UI_BASE){server=spawn(process.execPath,[new URL('./preview-server.mjs',import.meta.url).pathname],{env:{...process.env,PORT:'4174'},stdio:['ignore','pipe','pipe']});await new Promise((resolve,reject)=>{server.stdout.once('data',resolve);server.once('error',reject);server.once('exit',code=>reject(Error('Preview server exited '+code)));});}
if(new URL(base).hostname!=='127.0.0.1')throw Error('This test requires the disposable localhost server');
const out=new URL('../../output/playwright/',import.meta.url).pathname;await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const context=await browser.newContext({viewport:{width:390,height:844}});const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
const passes=[];const pass=x=>{passes.push(x);console.log('PASS '+x);};
const plannedDay=(()=>{const d=new Date();d.setDate(d.getDate()+1);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;})();
async function synced(){await page.getByRole('status').filter({hasText:/Synced just now/}).waitFor();}
async function openView(view){await page.goto(base+'/#view='+view);await synced();await page.getByRole('heading',{name:view==='todo'?'To Do':view==='sync-centre'?'Sync Centre':view==='more'?'Browse':view[0].toUpperCase()+view.slice(1),exact:true}).waitFor();}
try{
 await openView('today');
 const card = page.locator('.sphere-card h2 button');
 const selectedTitle = await card.innerText();
 const stage = page.getByRole('region', { name: 'Task Sphere' });
 const position = page.locator('[data-sphere-counter] strong');
 const bounds = await stage.boundingBox();
 const touch = await context.newCDPSession(page);
 const x = bounds.x + bounds.width * 0.67, y = bounds.y + bounds.height * 0.42;
 await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
 for (const offset of [12, 30, 56]) await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x - offset, y }] });
 assert.ok(await stage.evaluate(element => Math.abs(parseFloat(element.style.getPropertyValue('--orbit-turn'))) > 10));
 assert.equal(await card.innerText(), selectedTitle);
 await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
 await page.waitForFunction(() => document.querySelector('[data-sphere-counter] strong')?.textContent.startsWith('2 of'));
 assert.notEqual(await card.innerText(), selectedTitle);
 await stage.focus(); await page.keyboard.press('ArrowLeft');
 assert.match(await position.innerText(), /^1 of /);
 assert.equal(await card.innerText(), selectedTitle);
 await page.waitForFunction(() => document.querySelector('.sphere-stage').style.getPropertyValue('--orbit-turn') === '0deg');
 const firstOtherMarker = stage.locator('[data-action="sphere-pick"][aria-pressed="false"]:enabled').first();
 await firstOtherMarker.click();
 assert.match(await position.innerText(), /^2 of /);
 const completedTitle = await card.innerText();
 const selectedPosition = await position.innerText();
 await page.locator('.sphere-card').getByRole('button', { name: /^Mark .* done$/ }).click();
 await page.getByRole('button', { name: 'Undo', exact: true }).click();
 assert.equal(await card.innerText(), completedTitle);
 await page.getByRole('button', { name: 'Next week' }).click();
 assert.equal(await page.locator('.sphere-date[aria-pressed="true"]').count(), 1);
 assert.equal(await position.innerText(), selectedPosition);
 assert.equal(await card.innerText(), completedTitle);
 await page.getByRole('button', { name: 'Back to today' }).click();
 assert.equal(await position.innerText(), selectedPosition);
 assert.equal(await card.innerText(), completedTitle);
 await stage.focus(); await page.keyboard.press('ArrowLeft');
 pass('Live drag, settle, keyboard, orbit markers, day navigation and completion undo in Task Sphere');
 const original = (await (await fetch(base + '/api/snapshot')).json()).data.tasks.find(task => task.title === selectedTitle);
 const moveDate = new Date(); moveDate.setDate(moveDate.getDate() + 10);
 const moveDay = { year: moveDate.getFullYear(), month: moveDate.getMonth() + 1, day: moveDate.getDate() };
 const moveISO = `${moveDay.year}-${String(moveDay.month).padStart(2, '0')}-${String(moveDay.day).padStart(2, '0')}`;
 await page.locator('.sphere-card').getByRole('button', { name: 'Move', exact: true }).click();
 const moveSheet = page.getByRole('dialog');
 await moveSheet.getByLabel('Planned date').fill(moveISO);
 await moveSheet.getByLabel('Start time').fill('20:15');
 await moveSheet.getByRole('button', { name: 'Move', exact: true }).click();
 await moveSheet.waitFor({state:'hidden'});
 await synced();
 const moved = (await (await fetch(base + '/api/snapshot')).json()).data.tasks.find(task => task.id === original.id);
 assert.deepEqual(moved.scheduledDay, moveDay);
 assert.equal(moved.scheduledStartMinutes, 1215);
 assert.deepEqual(moved.dueDay, original.dueDay);
 assert.equal(moved.scheduledDurationMinutes, original.scheduledDurationMinutes);
 await page.getByRole('button', { name: 'Undo', exact: true }).click();
 await synced();
 assert.equal(await card.innerText(), selectedTitle);
 pass('Move writes the new time to the API, preserves the deadline and duration, and can be undone');
 let releaseIdentity;
 const pausedIdentity = new Promise(resolve => releaseIdentity = resolve);
 await page.route('**/api/session', async route => { await pausedIdentity; await route.continue(); }, { times: 1 });
 try {
  await page.reload();
  await card.waitFor();
  assert.equal(await card.innerText(), selectedTitle);
  assert.equal(await page.locator('[data-sphere-sync]').innerText(), 'Saved on iPhone');
 } finally { releaseIdentity(); }
 await synced();
 pass('The cached sphere opens during an online session check');
 await openView('todo');
 await page.getByRole('combobox', { name: 'To Do scope' }).selectOption('Anytime');
 const progressName = 'Progress for Revision task 1';
 const progressToggle = page.getByRole('button', { name: new RegExp(progressName) });
 assert.equal(await page.getByRole('slider', { name: progressName }).count(), 0);
 await progressToggle.click();
 const progressControl = page.getByRole('slider', { name: progressName });
 await progressControl.press('ArrowRight');
 await synced();
 assert.match(await progressToggle.getAttribute('aria-label'), /5%/);
 await page.getByRole('button', { name: 'Undo', exact: true }).click();
 await synced();
 assert.match(await progressToggle.getAttribute('aria-label'), /0%/);
 pass('To Do scope picker and the disclosed 5% progress control support keyboard edits and Undo');
 await openView('today');
 await page.getByRole('button',{name:'Add To Do',exact:true}).click();
 await page.getByLabel('Title',{exact:true}).fill('UI audit task');await page.getByLabel('Notes',{exact:true}).fill('Before offline edit');
 await page.getByLabel('Planned date').fill(plannedDay);await page.getByLabel('Time',{exact:true}).fill('19:15');await page.getByLabel('Minutes',{exact:true}).fill('30');await page.getByRole('button',{name:'Add',exact:true}).click();await synced();
 let remote=await (await fetch(base+'/api/snapshot')).json();let task=remote.data.tasks.find(t=>t.title==='UI audit task');assert.equal(task.scheduledStartMinutes,1155);pass('Minute-accurate task saved through UI and real preview API');
 await page.goto(base+'/#view=calendar&day='+plannedDay);await synced();await page.getByRole('button',{name:/UI audit task/}).click();await page.getByLabel('Title',{exact:true}).fill('UI audited calendar edit');await page.getByRole('button',{name:'Save',exact:true}).click();await synced();pass('Scheduled calendar block opens editor and persists');
 await context.setOffline(true);await page.goto(base+'/#view=calendar&day='+plannedDay);await page.getByRole('heading',{name:'Calendar',exact:true}).waitFor();await page.getByRole('button',{name:/UI audited calendar edit/}).click();await page.getByLabel('Notes',{exact:true}).fill('Durable offline note');await page.getByRole('button',{name:'Save',exact:true}).click();
 await page.waitForFunction(async()=>{const r=indexedDB.open('lifeboard-private-v2',1);const db=await new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=reject;});return new Promise(resolve=>{const tx=db.transaction('state'),r=tx.objectStore('state').get('workspace:preview-workspace');r.onsuccess=()=>resolve(r.result?.data?.tasks?.some(t=>t.notes==='Durable offline note'));});});
 await page.reload();await page.getByRole('button',{name:/UI audited calendar edit/}).click();assert.equal(await page.getByLabel('Notes',{exact:true}).inputValue(),'Durable offline note');await page.getByRole('button',{name:'Cancel',exact:true}).click();pass('Real IndexedDB offline edit survives browser reload');
 await context.setOffline(false);await synced();await openView('todo');await page.getByRole('combobox', { name: 'To Do scope' }).selectOption('Tomorrow');await page.getByRole('button',{name:'More options for UI audited calendar edit'}).click();await page.getByRole('button',{name:/Delete To Do/}).click();await synced();await openView('trash');await page.getByRole('button',{name:'Restore',exact:true}).click();await synced();await openView('todo');await page.getByRole('combobox', { name: 'To Do scope' }).selectOption('Tomorrow');await page.getByRole('button',{name:'Complete UI audited calendar edit',exact:true}).click();await synced();await openView('completed');await page.locator('.recovery-row').filter({hasText:'UI audited calendar edit'}).getByRole('button',{name:'Restore'}).click();await synced();pass('Trash and Completed UI restore saved work');
 await openView('projects');await page.getByRole('button',{name:/Show all.*tasks/}).first().click();assert.match(page.url(),/view=context/);assert.equal(await page.getByRole('button',{name:'Browse',exact:true}).getAttribute('aria-current'),'page');await page.reload();await synced();assert.match(page.url(),/view=context/);pass('Project drilldown and More route survive reload');
 for(const width of [320,390,768]){await page.setViewportSize({width,height:844});await page.emulateMedia({colorScheme:width===390?'dark':'light',reducedMotion:'reduce',contrast:'more'});await openView('todo');await page.getByRole('combobox', { name: 'To Do scope' }).selectOption('Anytime');const size=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,small:[...document.querySelectorAll('.task-check,.row-more')].filter(x=>{const r=x.getBoundingClientRect();return r.width<44||r.height<44;}).length}));assert.ok(size.scroll<=size.width);assert.equal(size.small,0);await page.screenshot({path:out+`mobile-${width}.png`,fullPage:true});}pass('320/390/768 layouts, contrast/dark/reduced motion, primary 44px targets');
 for(const width of [320,390,768,820,959,960,1024,1180,1366]){
  await page.setViewportSize({width,height:1000});await page.emulateMedia({colorScheme:'light',reducedMotion:'reduce',contrast:'no-preference'});
  for(const view of ['today','calendar','capture']){
   await openView(view);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`${view} overflow at ${width}`);
   if(view==='today'){
    const fit=await page.evaluate(()=>({width:innerWidth,columns:getComputedStyle(document.querySelector('.sphere-layout')).gridTemplateColumns.split(' ').length}));
    const bar=await page.evaluate(()=>{const r=document.querySelector('.tabbar').getBoundingClientRect();return {left:r.left,right:r.right};});assert.ok(bar.left>=0&&bar.right<=fit.width,`tab bar clipped at ${width}`);assert.equal(fit.columns,width<1000?1:2);
    await page.evaluate(()=>window.scrollTo(0,0));assert.ok(await page.locator('.navbar').evaluate(el=>{const r=el.getBoundingClientRect();return Boolean(document.elementFromPoint(r.right-24,r.bottom-22)?.closest('.navbar'));}));
    if([820,960,1366].includes(width))await page.screenshot({path:out+`responsive-today-${width}.png`,fullPage:false});
   }
  }
  await page.goto(base+'/#view=calendar&day='+plannedDay);await synced();
  const gutter=await page.locator('.hour-label').first().evaluate(el=>{const r=el.getBoundingClientRect(),column=el.closest('.hours').getBoundingClientRect();return {inside:r.left>=column.left-0.5&&r.right<=column.right+0.5,whiteSpace:getComputedStyle(el).whiteSpace};});assert.equal(gutter.whiteSpace,'nowrap');assert.ok(gutter.inside,`Calendar time gutter clipped at ${width}`);
  await page.getByRole('button',{name:/UI audited calendar edit/}).click();
  assert.ok(await page.locator('.sheet').evaluate(el=>el.scrollWidth<=el.clientWidth),`Task editor overflow at ${width}`);
  assert.ok(await page.locator('.sheet input,.sheet select,.sheet textarea').evaluateAll(els=>els.filter(el=>el.getBoundingClientRect().width>0).every(el=>{const r=el.getBoundingClientRect(),parent=el.closest('.sheet').getBoundingClientRect();return r.left>=parent.left&&r.right<=parent.right;})),`Task editor fields clipped at ${width}`);
  if([768,1024].includes(width))await page.screenshot({path:out+`responsive-editor-${width}.png`,fullPage:false});
  await page.getByRole('button',{name:'Cancel',exact:true}).click();
 }
 pass('320/390/768/820/959/960/1024/1180/1366 Today, Calendar, Capture and task editors fit; calendar time gutter stays readable');
 for(const scheme of ['light','dark']){await page.setViewportSize({width:375,height:812});await page.emulateMedia({colorScheme:scheme,reducedMotion:'no-preference',contrast:'no-preference'});for(const view of ['today','todo','calendar','capture','more']){await openView(view);await page.screenshot({path:out+`redesign-${view}-${scheme}.png`,fullPage:false});}}
 const now=new Date(),todayISO=`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;await page.goto(base+'/#view=calendar&day='+todayISO);await synced();await page.waitForTimeout(150);const nowLine=await page.evaluate(()=>{const line=document.getElementById('now-line');if(!line)return null;const r=line.getBoundingClientRect();return {top:r.top,bottom:r.bottom,height:innerHeight};});assert.ok(nowLine&&nowLine.top>0&&nowLine.bottom<nowLine.height,`Calendar opens with the current time in view ${JSON.stringify(nowLine)}`);pass('Calendar opens near the current time; light and dark screens captured at 375px');
 await page.goto(base+'/connect.html');await page.getByRole('heading',{name:'Connect your phone'}).waitFor();await page.screenshot({path:out+'connect-desktop.png',fullPage:true});
 await page.setViewportSize({width:390,height:844});await page.emulateMedia({colorScheme:'dark'});await page.screenshot({path:out+'connect-mobile-dark.png',fullPage:true});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));pass('Branded connection page fits desktop and dark mobile layouts');
 await openView('settings');assert.match(await page.locator('main').innerText(),/locked-phone.*not implemented|not implemented.*locked-phone/);pass('Phone settings accurately describes notification limits');
 await openView('todo');await page.getByRole('combobox', { name: 'To Do scope' }).selectOption('Anytime');await page.evaluate(()=>{const original=IDBObjectStore.prototype.put;window.auditOriginalPut=original;IDBObjectStore.prototype.put=function(){throw new DOMException('Audit quota','QuotaExceededError');};});await page.getByRole('button',{name:/Revision task 1.*30 min/}).click();await page.getByLabel('Notes',{exact:true}).fill('Pending quota recovery');await page.getByRole('button',{name:'Save',exact:true}).click();await page.getByRole('status').filter({hasText:/export pending work/i}).waitFor();const durable=await page.evaluate(async()=>{const r=indexedDB.open('lifeboard-private-v2',1),db=await new Promise(resolve=>r.onsuccess=()=>resolve(r.result));return new Promise(resolve=>{const q=db.transaction('state').objectStore('state').get('workspace:preview-workspace');q.onsuccess=()=>resolve(q.result.data.tasks.find(t=>t.title==='Revision task 1').notes);});});assert.notEqual(durable,'Pending quota recovery');await page.getByRole('button',{name:'Browse',exact:true}).click();await page.getByRole('button',{name:/Settings/}).click();await page.getByRole('button',{name:'Open Sync Centre',exact:true}).click();await page.getByRole('heading',{name:'Sync Centre',exact:true}).waitFor();assert.match(await page.locator('main').innerText(),/Not yet saved on this device/);pass('Actual IndexedDB quota simulation retains prior durable record and exposes recovery');
 assert.deepEqual(errors,[]);await writeFile(out+'ui-verification.json',JSON.stringify({passes,errors},null,2));
}catch(error){await page.screenshot({path:out+"failure.png",fullPage:true});const sheetState=await page.evaluate(()=>{const s=document.getElementById("sheet");return {open:s.open,className:s.className,transform:getComputedStyle(s).transform,inline:s.getAttribute("style"),rows:[...s.querySelectorAll("button")].map(b=>[b.textContent.trim(),JSON.stringify(b.getBoundingClientRect())]),animations:document.getAnimations().map(a=>[a.animationName,a.playState,a.currentTime])};}).catch(()=>null);await writeFile(out+"failure.txt",JSON.stringify(sheetState,null,1)+"\n"+await page.locator("body").innerText());throw error;}finally{await context.close();await browser.close();server?.kill();}
