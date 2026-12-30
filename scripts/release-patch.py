"""Send the public EXE as a compact transport delta to the release Mac."""
import base64,hashlib,subprocess,sys,zlib,runpy
from pathlib import Path
old=Path('downloads/Fileply.exe')
new=Path(sys.argv[1])
assert hashlib.sha256(old.read_bytes()).hexdigest()=='8394732075d1568d363e969beb0e571cb9b3d099d97c8162ffab5cea8df4c4f4'
data=new.read_bytes()
pack=new.with_name('workspace.zip')
runpy.run_path('scripts/desktop-site.py')['build'](pack)
site=pack.read_bytes()
assert data.count(site)==1
print('Packed site',sys.version,zlib.ZLIB_RUNTIME_VERSION,len(site),hashlib.sha256(site).hexdigest())
if hashlib.sha256(site).hexdigest()=='548b8354b22c182295cf1d99a62659d009eb3a032de20722595e11faa81753c7':
 print('EMBED_AT',data.index(site))
 data=data.replace(site,b'')
 body=b'N'+zlib.compress(data,9)
else:
 patch=subprocess.run(['git','diff','--no-index','--binary','--no-ext-diff','--no-textconv','--',str(old),str(new)],capture_output=True)
 assert patch.returncode == 1
 forward=patch.stdout.split(b'GIT binary patch\n',1)[1].split(b'\n\n',1)[0]+b'\n\n'
 print('Git delta',forward[:18],len(forward))
 if forward.startswith(b'delta ') and len(forward)<8500000:
  print('GIT_OBJECTS', *(subprocess.check_output(['git','hash-object',str(p)]).strip().decode() for p in (old,new)))
  body=b'G'+zlib.compress(forward,9)
 else:
  body=b'Z'+zlib.compress(data,9)
print('PATCH',len(body),hashlib.sha256(body).hexdigest())
print('::group::Portable Windows distribution for release verification')
for i in range(0,len(body),5400):
 print('PATCH_BYTES',i,base64.b64encode(body[i:i+5400]).decode())
print('::endgroup::')
