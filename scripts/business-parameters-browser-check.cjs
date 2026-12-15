const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const assert = require('node:assert/strict');
const puppeteer = require('puppeteer-core');
let approved = false; let expired = false;
const labels = ['Minimum delivery price','Price per additional kilometer','Merchant commission percentages','Subscriber discount rates','Referral credits','Bargaining attempt limits','Negotiated price lock duration','Return request window','Relay custody deadlines and storage fees','Products excluded from relay or return handling'];
const keys = ['minimum-delivery-price','extra-kilometer-price','merchant-commissions','subscriber-discounts','referral-credits','bargaining-attempts','bargaining-price-lock','return-window','relay-custody','excluded-product-categories'];
function effectiveValues(index) {
  if (index === 0) return { 'Minimum delivery charge': '490 CFA', 'Included distance': '6 km', 'Active profile': 'CONTRACT_DEFAULT' };
  if (index === 2) return { 'Runtime default': '1500 basis points', 'Allowed range': '500–1500 basis points', 'Persisted overrides': '2' };
  if (index === 3) return {
    'Approved active plans': approved ? '1' : '0',
    'Active plans awaiting approval': approved ? '0' : '1',
    'Plan LOCAL_FIXTURE_ONLY': (approved ? 'APPROVED_ACTIVE' : 'PENDING_APPROVAL') +
      '; configured discount 12%; monthly price 2000 CFA; monthly discount cap none; loyalty 0% after 0 months.',
  };
  return {};
}
const parameters = () => labels.map((label, index) => ({
  reference: 131 + index, key: keys[index], label, state: index === 3 && !approved ? 'PENDING_APPROVAL' : 'CONFIGURED',
  effectiveValues: effectiveValues(index),
  source: 'DeliveryPricingService.effectiveRecord(): active delivery_pricing_settings.',
  changeAuthority: 'Use ADMIN or SUPER_ADMIN.',
  changeProcedure: 'GET/PUT /api/admin/web/delivery-pricing/manage with exact revision and retry key.',
  verification: 'Compare actual server readback and local fixture boundary checks.',
  pendingDecision: index === 3 && !approved ? 'Written approval required before activation.' : null,
}));
const server=http.createServer(async(req,res)=>{
  if(!req.url.startsWith('/api/')){const file=path.join(process.cwd(),'dist',req.url.startsWith('/assets/')?req.url:'/index.html');res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html');res.end(fs.readFileSync(file));return;}
  res.setHeader('Content-Type','application/json');if(expired){res.statusCode=401;res.end('{}');return;}
  assert.ok(req.headers.authorization?.startsWith('Bearer '));
  let result={};
  if(req.url==='/api/auth/me')result={id:'fixture-admin',email:'fixture@example.invalid',active:true,roles:['ADMIN'],provider:'EMAIL'};
  else if(req.url==='/api/admin/web/delivery-pricing')result={active:{profile:'LOCAL_FIXTURE_ONLY',minimumDeliveryFeeCfa:490,extraKmFeeCfa:120,includedKm:6,effectiveFrom:'2026-11-08T00:00:00Z'}};
  else if(req.url==='/api/admin/web/delivery-pricing/manage')result={revision:'price-fixture-revision',effective:{minimumDeliveryFeeCfa:490,extraKmFeeCfa:120,includedKm:6},profiles:[],history:[]};
  else if(req.url==='/api/admin/web/business-parameters')result={parameters:parameters(),generatedAt:'2026-11-08T00:00:00Z',defaultCommissionRateBps:1500,commissionOverrideCount:2,relayStorageFeeAssessmentCount:4,relayExcludedProductPolicySource:'RelayParcelPolicy',returnWindowPolicySource:'CustomerReturnPolicy'};
  res.end(JSON.stringify(result));
});
(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await puppeteer.launch({executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true,args:['--no-sandbox']});
  try{
    const page=await browser.newPage();await page.setViewport({width:1440,height:1100});page.setDefaultTimeout(10000);const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await page.setRequestInterception(true);page.on('request',request=>request.url().startsWith('http://127.0.0.1:')?request.continue():request.abort());
    await page.evaluateOnNewDocument(()=>{sessionStorage.setItem('sequo_admin_access_token','fixture-access');sessionStorage.setItem('sequo_admin_refresh_token','fixture-refresh');});
    await page.goto(`http://127.0.0.1:${server.address().port}/`);await page.waitForSelector('.nav-button strong');
    await page.evaluate(()=>[...document.querySelectorAll('.nav-button strong')].find(node=>node.textContent==='Settings').closest('.nav-button').click());
    const engineeringCopy = /Runtime source|Verify the effective value|DeliveryPricingService|delivery_pricing_settings|GET\/PUT|basis points|\b13[1-9]\.|\b140\./;
    const mark = async (label, name) => page.evaluate((title, marker) => {
      const row = [...document.querySelectorAll('.parameter-inventory')].find(item => item.querySelector('h3')?.textContent === title);
      if (!row) throw new Error('Missing rule ' + title);
      row.dataset.fixture = marker;
    }, label, name);
    await page.waitForFunction(() => document.body.innerText.includes('Relay and return exclusions'));
    assert.equal(await page.$$eval('.parameter-inventory h3', nodes => nodes.length), 10);
    assert.ok(await page.$eval('.workspace', node => node.textContent.includes('490 CFA')));
    await mark('Subscription discounts', 'subscriptions');
    await mark('Merchant commissions', 'commissions');
    assert.equal(await page.$eval('[data-fixture="subscriptions"]', node => node.open), false);
    await page.click('[data-fixture="subscriptions"] summary');
    await page.click('[data-fixture="commissions"] summary');
    assert.match(await page.$eval('[data-fixture="subscriptions"]', node => node.innerText), /Awaiting approval/);
    assert.match(await page.$eval('[data-fixture="commissions"]', node => node.innerText), /15%/);
    assert.doesNotMatch(await page.$eval('.workspace', node => node.innerText), engineeringCopy);
    await (await page.$('[data-fixture="subscriptions"]')).screenshot({path:'/tmp/sequo-task21-admin-inventory.png'});

    await page.click('button[aria-label="Français"]');
    await page.waitForFunction(() => document.body.innerText.includes('Réductions d’abonnement'));
    assert.match(await page.$eval('[data-fixture="commissions"]', node => node.innerText), /15\s*%/);
    assert.doesNotMatch(await page.$eval('.workspace', node => node.innerText), engineeringCopy);
    await page.click('button[aria-label="English"]');
    await page.waitForFunction(() => document.body.innerText.includes('Subscription discounts'));

    approved = true;
    await page.evaluate(() => [...document.querySelectorAll('.panel-heading button')].find(node => node.textContent.includes('Refresh')).click());
    await page.waitForFunction(() => [...document.querySelectorAll('.parameter-inventory')].some(node => node.querySelector('h3')?.textContent === 'Subscription discounts' && node.textContent.includes('Active and approved')));
    assert.ok(await page.evaluate(() => [...document.querySelectorAll('.parameter-inventory')].find(node => node.querySelector('h3')?.textContent === 'Subscription discounts').textContent.includes('12%')));
    await mark('Minimum delivery fee', 'delivery');
    await page.click('[data-fixture="delivery"] summary');
    await page.click('[data-fixture="delivery"] button');
    await page.waitForFunction(() => document.querySelector('#workspace-layer-title')?.textContent === 'Manage delivery pricing');
    await page.waitForSelector('select[aria-label="Choose service action"]', {visible:true});
    assert.equal(await page.$('.workspace-layer .workspace-tool-picker'),null, 'A pricing row opens only its guarded editor');
    await page.click('.workspace-layer-header button');
    expired = true;
    await page.evaluate(() => [...document.querySelectorAll('.panel-heading button')].find(node => node.textContent.includes('Refresh')).click());
    await page.waitForSelector('.auth-shell');
    assert.equal(await page.$('.parameter-inventory'), null);
    assert.deepEqual(errors, []);
    console.log('PASS: authenticated ten-parameter Settings inventory, actual pricing fixture, pending approval distinct from configured discount, refreshed server activation and expired-session clearing. Mock HTTP only.');
  }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);server.close();process.exitCode=1;});
