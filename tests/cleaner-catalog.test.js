import { test } from 'node:test';
import assert from 'node:assert/strict';
import { catalog, defaultProfile, parseProfile, cacheMatcher, cachePlan, reviewSnapshot, folderUsage, pathsFor } from '../js/core/cleaner-catalog.js';

const profile=defaultProfile();
const match=cacheMatcher('Caches',profile);
const now=1790000000000;
const fake=(path,size=42,days=60)=>({path,file:{name:path.split('/').at(-1),size,lastModified:now-days*86400000,
  slice(){assert.fail('The app and disk analysis must not read file contents');}}});

test('all built-in templates match their own paths and support selective folder traversal',()=>{
  assert.equal(new Set(profile.ids).size,catalog.length);
  const examples={http:'f_123abc',script:'abcde123456789ab_1',firefox:'7'.repeat(40),
    shader:'123abc01.bin',diagnostic:'Report.ips',dump:'report.dmp',temporary:'render.tmp',
    hang:'App.spin',errorTemp:'WER.6f08ab11.tmp.mdmp',partial:'Setup.pkg.part',compute:'012345abcdef.nvbin',
    apple:'927ef700-9a6d-44a8-a067-5ca9ce577a91'};
  for (const rule of catalog) {
    for (const {folder,format} of pathsFor(rule)) {
      const path=folder.replace('@profile','Profile 4').replace('@firefox','123.default');
      const parts=path.split('/');
      for (let n=1;n<=parts.length;n++) assert.ok(match(parts.slice(0,n).join('/'),true),path);
      assert.equal(match(path+'/'+examples[format])?.rule.id,rule.id,path);
      assert.ok(!match(path+'/notes.docx'));
    }
  }
});

test('app cache review protects session files and requires a real profile and generated name',()=>{
  const chrome=cacheMatcher('Chrome',profile);
  assert.equal(chrome('User Data/Default/Cache/Cache_Data/f_01ac23').rule.id,'chrome');
  assert.equal(chrome('Profile 3/Code Cache/wasm/ff0123456789abcd_0').rule.id,'chrome');
  for (const path of ['../Temp/file.tmp','Cache/Cache_Data/f_123abc','Default/Cookies',
    'Default/Cache/Cache_Data/index','Default/Cache/Cache_Data/data_0','Default/Cache/Cache_Data/History',
    'Default/Cache/Cache_Data/document.cache','@profile/Cache/Cache_Data/f_123abc','Guest Profile/Cache/Cache_Data/f_123abc',
    'Default/Local Storage/f_123abc','Default/Code Cache/js/credentials.tmp','Default/Code Cache/js/abcd_0',
    'Default/Cache/Cache_Data/old/f_123abc','Temp/test.tmp']) assert.ok(!chrome(path),path);
  assert.ok(!match('Firefox/Profiles/@firefox/cache2/entries/'+'a'.repeat(40)));
  assert.ok(!match('Chrome/Default/Network',true));
  assert.ok(!match('OneDrive/Chrome/Default/Cache/Cache_Data/f_123abc'));
  assert.ok(!match('Temp/passwords.tmp'));
  assert.ok(!cacheMatcher('Caches',{...profile,ids:['slack']})('Chrome',true));
});

test('custom rules are opt-in named templates only and settings round-trip',()=>{
  const raw={version:1,days:14,custom:['연습용 앱'],ids:['custom-0']};
  const custom=parseProfile(JSON.stringify(raw));
  assert.deepEqual(custom,raw);
  assert.equal(cacheMatcher('연습용 앱',custom)('Cache/Cache_Data/f_123fff').rule.id,'custom-0');
  for (const patch of [{ids:[]},{ids:['bad']},{ids:['temp','temp']},{commands:[]},{days:0},
    ...['../windows','C:\\Temp','CloudStorage','.ssh','Chrome','Slack/Cache','*','a\u202eb','Users','AppData'].map(name=>({custom:[name]}))])
    assert.throws(()=>parseProfile(JSON.stringify({...raw,...patch})));
});

test('age floor, disabled rules and metadata-only folder aggregates',()=>{
  const entries=[fake('DiagnosticReports/recent.ips',11,10),fake('CrashDumps/old.dmp',12,31),
    fake('Temp/new.tmp',13,3),fake('Temp/old.tmp',14,7),fake('Temp/hold.docx',15),
    fake('TempFile/other.tmp',16),fake('root.txt',17)];
  const plan=cachePlan(entries,match,7,now);
  assert.deepEqual(plan.rows.map(r=>r.kind),['temp','dumps']);
  assert.equal(plan.recent,2);
  assert.equal(plan.excluded.size,3);
  const usage=folderUsage(entries);
  assert.equal(usage.total,98);
  assert.equal(usage.count,7);
  assert.equal(usage.rows[0].path,'Temp/');
  assert.equal(folderUsage(entries,'Temp/').total,42);
  assert.equal(folderUsage(entries,'Temp/').rows.length,3);
});

test('a disk review only accepts unchanged candidates under the selected prefix',()=>{
  const a=fake('Slack/Cache/Cache_Data/f_101abc'), b=fake('Temp/old.tmp'), c=fake('Temp2/old.tmp');
  const snapshot=reviewSnapshot(cachePlan([a,b,c],match,30,now).rows,'Temp/');
  assert.equal(snapshot.count,1);
  assert.ok(snapshot.accept('Temp',true));
  assert.ok(!snapshot.accept('Temp2',true));
  assert.ok(!snapshot.accept(a.path,false));
  assert.ok(snapshot.accept(b.path,false));
  assert.ok(snapshot.unchanged(fake(b.path)));
  assert.ok(!snapshot.unchanged(fake(b.path,43)));
  assert.ok(!snapshot.unchanged(fake(b.path,42,61)));
  assert.ok(!snapshot.unchanged(fake('Temp/added.tmp')));
});

test('system and download rules respect minimum ages, exact paths and naming conventions',()=>{
  const candidates=['DiagnosticReports/Tool.spin','DiagnosticReports/Retired/Tool.ips',
    'Logs/DiagnosticReports/Retired/Tool.diag','WER/Temp/WER.6a11.tmp.mdmp','Downloads/Tool.dmg.crdownload',
    '다운로드/movie.mp4.part','Downloads/setup.zip.partial'];
  const keep=['Downloads/Work.pdf.part','Downloads/Work.pdf','Downloads/nested/file.zip.part',
    'Downloads/Tool.dmg','Downloads/passwords.zip.partial','WER/Temp/ordinary.tmp','Temp/WER.6a11.tmp.mdmp',
    'DiagnosticReports/Retired/Logs.crash.tmp','Desktop/DiagnosticReports/Tool.spin'];
  const files=[...candidates,...keep].map(p=>fake(p));
  const old=cachePlan(files,match,7,now);
  assert.deepEqual(new Set(old.rows.map(r=>r.path)),new Set(candidates));
  assert.equal(cachePlan(candidates.map(p=>fake(p,11,29)),match,7,now).rows.length,0);
  assert.ok(!cacheMatcher('Downloads',{...profile,ids:['temp']})('setup.pkg.part'));
});
