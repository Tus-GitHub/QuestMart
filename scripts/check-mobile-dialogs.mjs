const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser=await chromium.launch({channel:'msedge',headless:true});
for(const [width,height] of [[320,568],[390,844],[844,390]]){
 const page=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true});await page.goto('http://localhost:3020/forgot-password');
 const menu=page.getByRole('button',{name:'Toggle navigation'});if(await menu.isVisible()){await menu.click();console.log({width,menuLinks:await page.locator('.main-nav a:visible').count()});await menu.click();}
 await page.getByRole('button',{name:'Sign in',exact:true}).first().click();
 const dialog=page.locator('dialog[open]');await dialog.waitFor();
 console.log({width,height,dialog:await dialog.boundingBox(),scroll:await dialog.evaluate(el=>({width:el.scrollWidth,client:el.clientWidth}))});
 await page.screenshot({path:'.local/mobile-audit/'+width+'-signin.png'});await page.close();
}
await browser.close();
