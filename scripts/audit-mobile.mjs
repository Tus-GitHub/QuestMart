const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
import {mkdirSync,writeFileSync} from 'node:fs';
import {catalog} from '../data/catalog.mjs';
const browser=await chromium.launch({channel:'msedge',headless:true});
const output='.local/mobile-audit';mkdirSync(output,{recursive:true});
const id='11111111-1111-4111-8111-111111111111';
const listing={id,seller_id:'22222222-2222-4222-8222-222222222222',seller_name:'another_player',title:'ELDEN RING',platform:'PS5',format:'disc',condition:'good',price_paise:199900,description:'Original game disc in good condition with original case.',photos:['http://localhost:3020/games/elden-ring.jpg'],status:'available'};
const results=[];
for(const [width,height] of [[320,568],[360,800],[375,667],[390,844],[430,932],[768,1024],[844,390],[1440,900]]){
 const context=await browser.newContext({viewport:{width,height},isMobile:width<900,hasTouch:width<900,reducedMotion:'reduce',serviceWorkers:'block'});
 const page=await context.newPage();
 let member=false;
 await page.route('**/api/**',async route=>{const path=new URL(route.request().url()).pathname;let data={success:true};
 if(path==='/api/auth/me')data=member?{success:true,user:{_id:id,username:'mobile_test_player',email:'test@example.test',createdAt:'2026-01-01',role:'user'}}:{success:true,user:null};
 else if(path==='/api/games') data={results:catalog,count:catalog.length,hasMore:false};
 else if(path==='/api/listings')data={success:true,listings:[listing],hasMore:false};
 else if(path.startsWith('/api/listings/'))data={success:true,listing};
 else if(path==='/api/orders')data={success:true,orders:[]};
 else if(path==='/api/profile')data={success:true,stats:{listed:1,bought:0,sold:0,orders:0}};
 await route.fulfill({json:data});});
 for(const path of ['/','/marketplace','/sell','/orders','/profile','/listings/'+id,'/checkout/'+id,'/forgot-password','/resend-verification','/verify-email','/reset-password','/admin','/items']){
  member=['/sell','/orders','/profile','/checkout/'+id].includes(path);
  const errors=[];const handler=e=>errors.push(e.message);page.on('pageerror',handler);
  await page.goto('http://localhost:3020'+path,{waitUntil:'networkidle'});await page.waitForTimeout(150);
  const overflow=await page.evaluate(()=>({viewport:innerWidth,scroll:document.documentElement.scrollWidth,offenders:[...document.querySelectorAll('main *')].filter(el=>{const r=el.getBoundingClientRect();return r.width>0&&(r.right>innerWidth+2||r.left< -2)&&getComputedStyle(el).position!=='absolute'&&getComputedStyle(el).position!=='fixed'}).slice(0,8).map(el=>({tag:el.tagName,class:el.className}))}));
  const name=path.replaceAll('/','_')||'home';
  if(width===320||width===390)await page.screenshot({path:output+'/'+width+name+'.png',fullPage:true});
  results.push({width,height,path,member,overflow,errors});page.off('pageerror',handler);
 }
 await context.close();console.log('Checked '+width+'x'+height);
}
writeFileSync(output+'/report.json',JSON.stringify(results,null,2));
console.log(JSON.stringify({checks:results.length,failures:results.filter(r=>r.overflow.scroll>r.overflow.viewport+2||r.errors.length)}));
await browser.close();

