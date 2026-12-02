import { chromium } from 'playwright';
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const errors=[];page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});page.on('pageerror',e=>errors.push(e.message));
await page.goto('http://127.0.0.1:8080/', { waitUntil: 'domcontentloaded' });
for (const delay of [100,500,1500,3000,6000]) {
  await page.waitForTimeout(delay);
  console.log(await page.evaluate(() => {
    const c=document.querySelector('canvas'); if(!c)return null;
    const x=c.getContext('2d'); const d=x.getImageData(0,0,c.width,c.height).data;
    let nonBlack=0,alpha=0,max=0; for(let i=0;i<d.length;i+=4){if(d[i]>8||d[i+1]>8||d[i+2]>8)nonBlack++;if(d[i+3])alpha++;max=Math.max(max,d[i],d[i+1],d[i+2]);}
    return {css:[c.clientWidth,c.clientHeight],bitmap:[c.width,c.height],nonBlack,alpha,max,body:document.body.innerText,scene:localStorage.getItem('lumenfold.scene.v2')?.length??0};
  }));
}
console.log({errors}); await browser.close();
