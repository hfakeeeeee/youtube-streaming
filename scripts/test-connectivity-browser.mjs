import {chromium,expect} from '@playwright/test';
const base=process.env.NEON_TEST_BASE||'http://localhost:5173';
if(!['http://localhost:5173','https://hfakeeeeee.github.io/youtube-streaming/'].includes(base))throw Error('Unexpected test site');
const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
const context=await browser.newContext({permissions:['clipboard-read','clipboard-write']});
const calls=[];
try{
  const savedSession=JSON.stringify({uid:'diagnostics-test-only',token:'0'.repeat(64),endpoint:'https://syncbox-neon-pilot.huynguyenquoc-work.workers.dev'});
  await context.addInitScript(value=>{
    localStorage.setItem('syncbox:diagnostics-test-marker','unchanged');
    if(!localStorage.getItem('syncbox:neon:pilot-session'))localStorage.setItem('syncbox:neon:pilot-session',value);
  },savedSession);
  await context.route('**/api/me',route=>route.fulfill({contentType:'application/json',body:JSON.stringify({uid:'diagnostics-test-only'})}));
  await context.route(/https:\/\/(firestore|identitytoolkit|securetoken|firebaseappcheck)\.googleapis\.com\/|https:\/\/syncbox-f1d41-default-rtdb\./,async route=>{
    const req=route.request();calls.push({host:new URL(req.url()).hostname,method:req.method(),body:req.postData(),authorization:req.headers().authorization});
    const status=req.url().includes('firebasedatabase.app')?401:200;
    await route.fulfill({status,contentType:'application/json',body:JSON.stringify(status===401?{error:'Permission denied'}:{ok:true})});
  });
  const page=await context.newPage();
  await page.goto(base+'#/diagnostics/firebase',{waitUntil:'networkidle'});
  await expect(page.getByRole('heading',{name:'Kiểm tra kết nối Firebase'})).toBeVisible();
  if(calls.length)throw Error('Diagnostics made requests before explicit action');
  await page.getByRole('button',{name:'Kiểm tra ngay',exact:true}).click();
  await expect(page.locator('[data-probe="auth"]')).toContainText('HTTP 200');
  await expect(page.locator('[data-probe="rtdb"]')).toContainText('HTTP 401');
  if(calls.length!==5||calls.some(x=>x.method!=='GET'||x.body||x.authorization))throw Error('Unexpected or authenticated probe request');
  await page.getByRole('button',{name:'Sao chép kết quả'}).click();
  await expect(page.getByRole('status')).toContainText('Đã sao chép');
  const report=JSON.parse(await page.evaluate(()=>navigator.clipboard.readText()));
  if(report.results.length!==5||!report.results.some(x=>x.http===401&&x.state==='restricted'))throw Error('Report classification mismatch');
  await page.clock.install();
  await page.getByRole('checkbox').check();
  await page.clock.fastForward(300001);
  await expect.poll(()=>calls.length).toBe(10);
  await expect(page.getByRole('button',{name:'Kiểm tra ngay',exact:true})).toBeEnabled();
  await page.getByRole('link',{name:'Về Syncbox'}).click();
  await expect(page.getByRole('heading',{name:'Kiểm tra kết nối Firebase'})).toHaveCount(0);
  await page.clock.fastForward(300001);
  if(calls.length!==10)throw Error('Automatic probes continued after leaving diagnostics');
  if(await page.evaluate(()=>localStorage.getItem('syncbox:diagnostics-test-marker'))!=='unchanged')throw Error('Browser state changed');
  if(await page.evaluate(()=>localStorage.getItem('syncbox:neon:pilot-session'))!==savedSession)throw Error('Stored Owner session was changed');
  console.log(JSON.stringify({hiddenPage:true,manualOptIn:true,readOnlyRequests:10,permissionVsNetworkSeparated:true,copyReport:true,automaticRecheck:true,stopsOnLeave:true,existingBrowserStatePreserved:true}));
}finally{await browser.close();}
