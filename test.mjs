import {chromium} from 'playwright-core';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('5.2.3 WebUI batch workflow', async t => {
  const browser = await chromium.launch({executablePath:process.env.CHROME || '/usr/bin/google-chrome'});
  t.after(()=>browser.close());
  const page = await browser.newPage({viewport:{width:390,height:800}});
  page.setDefaultTimeout(3500);
  const errors = [], posts = [];
  page.on('pageerror', err=> errors.push(err.message));
  const html = process.env.QBT_HTML ? await readFile(process.env.QBT_HTML,'utf8') :
    '<meta name="application-name" content="qBittorrent"><a id="downloadButton">link</a><a id="downloadLink">menu</a>';
  await page.route('**/*',async route=>{
    const r=route.request(), path=new URL(r.url()).pathname;
    if(path==='/qbt/') return route.fulfill({contentType:'text/html',body:html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'')});
    if(path==='/qbt/api/v2/torrents/categories') return route.fulfill({json:{books:{name:'Books',savePath:'/data/books'}}});
    if(path==='/qbt/api/v2/torrents/add'){
      const data=await new Response(r.postDataBuffer(),{headers:{'content-type':r.headers()['content-type']}}).formData();
      posts.push(Object.fromEntries(data));
      return route.fulfill({json:{success_count:posts.length===1?2:1,failure_count:posts.length===1?0:1,pending_count:0}});
    }
    return route.abort();
  });
  await page.goto('http://example.test/qbt/');
  await page.evaluate(()=>{
    document.querySelector('#downloadButton').onclick=()=>document.title='native';
    const input=document.createElement('input');input.id='searchTest';document.body.append(input);
  });
  await page.addScriptTag({path:'scripts/qbt-magnet-batch.user.js'});
  const dialog=page.getByRole('dialog'), cat=page.getByRole('button',{name:/Books.*books/});
  const a='magnet:?xt=urn:btih:'+'0'.repeat(40)+'&dn=Book', b='magnet:?xt=urn:btmh:1220'+'a'.repeat(64);
  const value=['text',a,b,a+'&tr=test','magnet:?xt=urn:btih:'+'A'.repeat(32),'magnet:?xt=bad'].join('\n');
  const paste=selector=>page.evaluate(([selector,value])=>{
    const clipboardData=new DataTransfer();clipboardData.setData('text/plain',value);
    document.querySelector(selector).dispatchEvent(new ClipboardEvent('paste',{clipboardData,bubbles:true,cancelable:true}));
  },[selector,value]);
  await paste('#searchTest');
  assert.equal(await dialog.count(),0);
  await paste('body');
  await cat.waitFor();
  assert.match(await dialog.innerText(),/2 ready.*2 duplicates.*1 invalid/);
  assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth));
  await cat.click();
  await dialog.waitFor({state:'hidden'});
  assert.deepEqual(posts,[{urls:a+'\r\n'+b,category:'Books',autoTMM:'true',stopped:'false'}]);
  await page.locator('#downloadLink').evaluate(el=>el.click());
  await dialog.locator('textarea').fill(value);
  await dialog.getByRole('checkbox').uncheck();
  await cat.click();
  await dialog.getByText(/failed 1/).waitFor();
  assert.equal(posts[1].stopped,'true');
  assert.equal(await dialog.locator('textarea').inputValue(),value);
  await dialog.getByText('Cancel').click();
  await page.locator('#downloadButton').evaluate(el=>el.click());
  await dialog.getByText('Open standard dialog').click();
  assert.equal(await page.title(),'native');
  assert.deepEqual(errors,[]);
});
