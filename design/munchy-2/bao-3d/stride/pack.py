"""Build the standalone review kit from the project checkout."""
from zipfile import ZipFile, ZIP_DEFLATED
from pathlib import Path
from hashlib import sha256
files = {}
for glob in ('*.glb','*.mp4','*.jpg','*.png','*.js','*.cjs','*.py','*.json','README.md','AUDIT.md','Bao-audit.pdf','THREE-LICENSE.txt','Bao.blend','Bao.html','template.html','render.sh'):
    for item in Path('.').glob(glob):
        files[item.name]=item
art=Path('../../bao-v1-art')
for item in [art/'source/parts/body.png',art/'stills/classic.png']+[art/'reference'/(slug+'.png') for slug in ('burger','sushi','dumpling','taco')]:
    files['inputs/bao-v1-art/'+item.relative_to(art).as_posix()]=item
for item in Path('../couture').glob('studio-*.png'):
    files['inputs/couture/'+item.name]=item
assert len([p for p in files if p.startswith('inputs/')])==11
for name in ('motion/beats.jpg','motion/Bao-motion.mp4','motion/Bao-sync.mp4'):
    files[name]=Path(name)
for ext in ('mp4','glb'):
    assert sum(p.endswith('.'+ext) and "/" not in p for p in files)==5
out=Path('Bao-Step.zip')
with ZipFile(out,'w',compression=ZIP_DEFLATED,compresslevel=6) as bundle:
    for name,item in sorted(files.items()):
        bundle.write(item,name)
    bundle.writestr('SHA256SUMS.txt',''.join(sha256(item.read_bytes()).hexdigest()+'  '+name+'\n' for name,item in sorted(files.items())))
with ZipFile(out) as bundle:
    assert bundle.testzip() is None
    print(out,len(bundle.namelist()),'entries',out.stat().st_size,'bytes')
