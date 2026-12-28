const test = require('node:test');
const assert = require('node:assert/strict');
const { checkProduct, nextStep, digest } = require('../scripts/store-watch/listing.cjs');

const expected = {id:'9TEST0000001', name:'Example', publisher:digest('Demo')};
const url = 'https://apps.microsoft.com/detail/9test0000001';
function sample() {
  return {
    status:200, url:url+'?hl=ko-KR&gl=KR', meta:expected.id,
    apps:[{'@type':'SoftwareApplication',name:'Example',url,'@id':url,
      author:{name:'Demo'},operatingSystem:'Windows 10',offers:{'@type':'Offer',price:0}}]
  };
}

test('only a matching Store not-found page is a normal wait', () => {
  const missing = {status:410,url:'https://apps.microsoft.com/404/product?hl=ko-KR&gl=KR&errorCode=ProductNotFound&id=9test0000001'};
  assert.equal(checkProduct(expected,missing),false);
  for (const v of [{status:200},{status:429},{url:missing.url+'9'},{url:missing.url.replace('ProductNotFound','Other')}])
    assert.throws(()=>checkProduct(expected,{...missing,...v}));
});

test('a different product, market, author, platform or offer never qualifies', () => {
  assert.equal(checkProduct(expected,sample()),true);
  for (const mutate of [
    s=>s.status=503, s=>s.meta='9TEST0000002', s=>s.url=s.url.replace('https:','http:'),
    s=>s.url=s.url.replace('.com','.com.example.org'),s=>s.url=s.url.replace('gl=KR','gl=US'),
    s=>s.url=s.url.replace('0001','0002'),s=>s.apps.push(s.apps[0]),s=>s.apps=[],
    s=>s.apps[0].url+='/other',s=>s.apps[0]['@id']+='/other',s=>s.apps[0].name='Another',
    s=>s.apps[0].author.name='Impostor',s=>s.apps[0].operatingSystem='Android',
    s=>s.apps[0].offers.price=null,s=>s.apps[0].offers.price=5,s=>s.apps[0].offers.availability='OutOfStock'
  ]) {
    const s=sample();
    mutate(s);
    assert.throws(()=>checkProduct(expected,s), String(mutate));
  }
});

test('never activate before publication or overwrite another ID', () => {
  const source = id => "const storeProductId = '"+id+"';";
  assert.equal(nextStep(false,source('')),'pending');
  assert.equal(nextStep(false,source('9P96N0CDM12D')),'pending');
  assert.equal(nextStep(true,source('')),'publish');
  assert.equal(nextStep(true,source('9P96N0CDM12D')),'resume');
  assert.throws(()=>nextStep(true,source('9TEST0000001')));
  assert.throws(()=>nextStep(true,''));
});
