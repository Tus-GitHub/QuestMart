import nextEnv from '@next/env';import {randomUUID} from 'node:crypto';import {query,closePool} from '../lib/db.mjs';import {createSessionToken} from '../lib/auth.mjs';const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
nextEnv.loadEnvConfig(process.cwd());const db=new URL(process.env.DATABASE_URL);if(!['localhost','127.0.0.1'].includes(db.hostname))throw Error('Local DB only');
let id,browser;
try{
 const name='audit_'+randomUUID().replaceAll('-','').slice(0,12);
 const result=await query("INSERT INTO users(username,email,password_hash,role,email_verification_required) VALUES($1,$2,$3,'admin',false) RETURNING id",[name,name+'@example.test','$2a$10$'+'a'.repeat(53)]);id=result.rows[0].id;
 browser=await chromium.launch({channel:'msedge',headless:true});
 for(const [width,height] of [[320,568],[390,844],[844,390]]){
 const context=await browser.newContext({viewport:{width,height},reducedMotion:'reduce'});await context.addCookies([{name:'accessToken',value:createSessionToken(id),url:'http://localhost:3020',httpOnly:true}]);const page=await context.newPage();await page.goto('http://localhost:3020/admin',{waitUntil:'networkidle'});
 for(const label of ['Overview','Players','Listings','Orders','Activity log','Security']){await page.getByRole('button',{name:label,exact:true}).click();await page.waitForTimeout(400);console.log(JSON.stringify({width,label,overflow:await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2)}));}
 await page.screenshot({path:'.local/mobile-audit/'+width+'-admin-security.png',fullPage:true});await context.close();
 }
}finally{await browser?.close();if(id)await query('DELETE FROM users WHERE id=$1',[id]);await closePool();}
