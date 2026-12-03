import {chromium} from 'playwright';
import {expect} from 'playwright/test';
import {readFile,mkdir} from 'node:fs/promises';
import assert from 'node:assert/strict';
const source=await readFile('tests/academy-host-browser.py','utf8');
const packed=JSON.parse((await readFile('src/academy/payload.generated.ts','utf8')).split('>=')[1].trim().replace(/;$/,''));
let mock=source.split("mock='''")[1].split("'''.replace")[0].replace('PACKED',JSON.stringify(packed));
// Parent navigation/progress is tested separately from the exhaustive real lesson fixture.
mock=mock.replace("options.html.replace('<head>','<head>'+bridge)","'<html><head>'+bridge+'</head><body><button id=finish>Finish fixture lesson</button><script>let id;spindleSandbox.onMessage(m=>{id=m.lesson});document.querySelector(\"#finish\").onclick=()=>spindleSandbox.postMessage({type:\"academy-completed\",lesson:id});spindleSandbox.postMessage({type:\"academy-ready\"});</scr'+'ipt></body></html>'");
const bundle=await readFile('dist/frontend.js','utf8');
const html=(await readFile('tests/ui-harness.html','utf8')).replaceAll('\r\n','\n').replace('import { setup } from "../dist/frontend.js"',bundle.replaceAll('</script','<\\/script')).replace('    setup(ctx)\n    drawerRoot.querySelector("button").click()',mock);
const browser=await chromium.launch({channel:process.env.ACADEMY_BROWSER||'chrome',headless:true});
try{for(const width of [1440,390,320]){
 const page=await browser.newPage({viewport:{width,height:width>=600?1000:844}});const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});await page.route('**/*',r=>r.request().url()==='http://academy.test/'?r.fulfill({contentType:'text/html',body:html}):r.abort());await page.goto('http://academy.test/');
 await page.locator('[data-academy-open=all]').first().click();const dialog=page.locator('.ss-academy-dialog');await expect(dialog.locator('[data-lesson]')).toHaveCount(16);assert(await dialog.locator('main').evaluate(e=>e.scrollWidth<=e.clientWidth+1));
 await dialog.locator('[data-course="0"]').click();const f=page.frameLocator('.ss-academy-dialog iframe');await f.locator('#finish').click();await expect(dialog.getByText('Your completion is saved. Replay anytime.')).toBeVisible();await expect(dialog.locator('.ss-academy-recap')).toHaveCount(2);await expect(dialog.getByText('Hidden in plain sight',{exact:true}).first()).toBeVisible();
 if(process.env.ACADEMY_SCREENSHOTS){await dialog.locator('.ss-academy-completion').evaluate(e=>Promise.all(e.getAnimations().map(a=>a.finished)));await mkdir(process.env.ACADEMY_SCREENSHOTS,{recursive:true});await page.screenshot({path:`${process.env.ACADEMY_SCREENSHOTS}/completion-${width}.png`});}
 await dialog.getByRole('button',{name:'Next lesson',exact:true}).click();await f.locator('#finish').waitFor();await page.evaluate(()=>academyFixture.rejectWrite=true);await f.locator('#finish').click();await expect(dialog.getByText('Preference write rejected',{exact:true})).toBeVisible();await page.evaluate(()=>academyFixture.rejectWrite=false);await dialog.getByRole('button',{name:'Retry saving completion'}).click();await expect(dialog.getByText('Your completion is saved. Replay anytime.')).toBeVisible();
 await dialog.getByRole('button',{name:'Back to all lessons'}).click();await expect(dialog.locator('[data-lesson=overview]')).toHaveAttribute('data-completed','true');await expect(dialog.locator('[data-lesson=menus]')).toHaveAttribute('data-completed','true');
 await page.evaluate(()=>academyFixture.dropWriteOnce=true);await dialog.getByRole('button',{name:'Dismiss contextual guides'}).click();await expect(dialog.getByRole('button',{name:'Restore contextual guides'})).toBeVisible({timeout:20000});assert.equal(await page.evaluate(()=>academyRequests.filter(m=>m.type==='set_academy_preferences'&&m.dismissed===true).length),1);
 await dialog.getByRole('button',{name:'Close Academy'}).click();await expect(dialog).toHaveCount(0);assert.deepEqual(errors,[]);console.log('Academy parent course, save recovery, completion, catalog, close',width,'PASS');await page.close();
}}finally{await browser.close();}

