const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser=await chromium.launch({channel:'msedge',headless:true});const context=await browser.newContext({viewport:{width:390,height:844}});const page=await context.newPage();await page.goto('http://localhost:3020/forgot-password');await page.evaluate(()=>navigator.serviceWorker.ready);await page.reload();
const manifest=await(await page.request.get('http://localhost:3020/manifest.webmanifest')).json();
const icons=await Promise.all(manifest.icons.map(async icon=>({src:icon.src,status:(await page.request.get('http://localhost:3020'+icon.src)).status()})));
await page.getByRole('button',{name:'Add QuestMart to home screen'}).scrollIntoViewIfNeeded();
await page.getByRole('button',{name:'Add QuestMart to home screen'}).click();
await context.setOffline(true);await page.goto('http://localhost:3020/offline-check');
console.log(JSON.stringify({display:manifest.display,icons,offlineHeading:await page.locator('h1').textContent()}));await browser.close();
