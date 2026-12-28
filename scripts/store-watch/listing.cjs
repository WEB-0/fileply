// Anonymous checks only. Never put Store data into a URL, command, or release file.
const { createHash } = require('node:crypto');
const { readFileSync, appendFileSync } = require('node:fs');
const { join } = require('node:path');

const origin = 'https://apps.microsoft.com';
const digest = name => createHash('sha256').update(name.trim().normalize('NFC')).digest('hex');
const fileply = {
  id: '9P96N0CDM12D', name: 'Fileply',
  publisher: '3e6373456a058b7a7c16d672009d4c2629526701fcd04c66fe8c72a0fda9bff9'
};

function checkProduct(expected, {status, url, meta, apps}) {
  const u = new URL(url);
  const detail = '/detail/' + expected.id.toLowerCase();
  if (u.origin !== origin || u.searchParams.get('gl') !== 'KR' || u.searchParams.get('hl') !== 'ko-KR')
    throw Error('Unexpected Store host or market');
  if ([404,410].includes(status) && u.pathname === '/404/product' &&
      u.searchParams.get('errorCode') === 'ProductNotFound' &&
      u.searchParams.get('id')?.toUpperCase() === expected.id) return false;
  if (status !== 200 || u.pathname.toLowerCase() !== detail || meta?.toUpperCase() !== expected.id)
    throw Error('Unexpected response or product ID, HTTP ' + status);
  const app = apps.length === 1 && apps[0];
  if (app?.['@type'] !== 'SoftwareApplication' || app.name !== expected.name ||
      app.url?.toLowerCase() !== origin + detail || app['@id']?.toLowerCase() !== origin + detail ||
      !/^Windows\b/i.test(app.operatingSystem) || !app.author?.name ||
      digest(app.author.name) !== expected.publisher)
    throw Error('Unexpected product identity or publisher');
  const offer = app.offers;
  if (offer?.['@type'] !== 'Offer' || ![0,'0','0.00'].includes(offer.price) ||
      (offer.availability && !/^https?:\/\/schema.org\/(InStock|OnlineOnly)$/.test(offer.availability)))
    throw Error('Could not verify a free Windows offer');
  return true;
}

async function available(browser, product) {
  const page = await browser.newPage({locale:'ko-KR', acceptDownloads:false, serviceWorkers:'block'});
  try {
    // The public Store hides its download control on non-Windows hosts.
    const session = await page.context().newCDPSession(page);
    await session.send('Emulation.setUserAgentOverride', {
      userAgent:'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/'+browser.version()+' Safari/537.36',
      platform:'Win32', userAgentMetadata:{platform:'Windows', platformVersion:'15.0.0',
        architecture:'x86', model:'', mobile:false, bitness:'64'}
    });
    const res = await page.goto(origin+'/detail/'+product.id+'?hl=ko-KR&gl=KR',{waitUntil:'domcontentloaded'});
    const snapshot = {status:res.status(), url:page.url()};
    if (res.ok()) {
      snapshot.meta = await page.locator('meta[name="appstore:store_id"]').getAttribute('content');
      const json = await page.locator('script[type="application/ld+json"]').allTextContents();
      snapshot.apps = json.map(value => JSON.parse(value)).filter(a => a['@type'] === 'SoftwareApplication');
    }
    if (!checkProduct(product,snapshot)) return false;
    const main = page.getByRole('main');
    await main.getByRole('heading',{name:product.name,level:1,exact:true}).waitFor();
    const button = main.getByRole('button',{name:product.name+' 다운로드',exact:true});
    // Verify actionability without starting a download or opening the Store app.
    await button.click({trial:true,timeout:20000});
    if (page.url() !== snapshot.url) throw Error('Store navigation changed');
    return true;
  } finally { await page.close(); }
}

function nextStep(ready, source) {
  const match = source.match(/^const storeProductId = '([^']*)';$/m);
  if (!match || !['',fileply.id].includes(match[1])) throw Error('Unexpected installation settings');
  if (!ready) return 'pending';
  return match[1] ? 'resume' : 'publish';
}

async function run() {
  const browser = await require('playwright-core').chromium.launch({channel:'chrome'});
  try {
    const ready = await available(browser,fileply);
    if (!ready && process.env.GITHUB_EVENT_NAME === 'workflow_dispatch') {
      // Exercise the actual public page checks even before launch. This control
      // has no path to the release decision.
      const control = {id:'9WZDNCRFHVN5',name:'Windows 계산기',publisher:digest('Microsoft Corporation')};
      if (!await available(browser,control)) throw Error('Positive control unavailable');
      console.log('Public Windows Calculator control passed.');
    }
    const state = nextStep(ready,readFileSync(join(__dirname,'../../js/install.js'),'utf8'));
    const note = ready ? 'Verified the free Fileply listing and Windows download in Korea.'
                       : 'Fileply is not publicly listed in Korea yet. No changes to the website.';
    console.log(note);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY,note+'\n');
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT,'state='+state+'\n');
  } finally { await browser.close(); }
}

if (require.main === module) run().catch(e => { console.error(e); process.exitCode = 1; });
module.exports = {checkProduct, nextStep, digest};
