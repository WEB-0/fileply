"""Export just the forward Git delta between the two public Windows downloads."""
import base64,hashlib,subprocess,sys
from pathlib import Path
old=Path('downloads/Fileply.exe')
new=Path(sys.argv[1])
assert hashlib.sha256(old.read_bytes()).hexdigest()=='8394732075d1568d363e969beb0e571cb9b3d099d97c8162ffab5cea8df4c4f4'
data=new.read_bytes()
patch=subprocess.run(['git','diff','--no-index','--binary','--no-ext-diff','--no-textconv','--',str(old),str(new)],capture_output=True)
assert patch.returncode == 1
body=patch.stdout.split(b'GIT binary patch\n',1)[1].split(b'\n\n',1)[0]+b'\n\n'
assert body.startswith(b'delta ') and len(body)<8500000
print('GIT_OBJECTS', *(subprocess.check_output(['git','hash-object',str(p)]).strip().decode() for p in (old,new)))
print('PATCH',len(body),hashlib.sha256(body).hexdigest())
print('::group::Windows release patch from signed 240')
for i in range(0,len(body),5400):
 print('PATCH_BYTES',i,base64.b64encode(body[i:i+5400]).decode())
print('::endgroup::')
