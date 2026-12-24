from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
from hashlib import sha256
import json, base64, os
os.chdir(Path(__file__).resolve().parent.parent)
assets = json.JSONDecoder().raw_decode(Path("Bao.html").read_text().split("const assets=",1)[1])[0]
results = json.loads(Path("review/playback.json").read_text())
assert len(results)==10
for row in results:
    slug, tier = row['slug'], row['tier']
    payload = Path('output', tier, 'bao-'+slug+'.riv').read_bytes()
    assert payload.startswith(b'RIVE') and base64.b64decode(assets[tier][slug])==payload
    assert row['history']==['Idle','React','Idle','Wave','Idle','Wink','Idle','Cheer','Idle','React','Idle','Wave','Idle','Wink','Idle','Cheer','Idle']
    assert row['autoTestSeconds']==24
    assert row['plantedToeRange'][1]-row['plantedToeRange'][0]<=2
files = [Path(f) for f in ('README.md','RIVE-LICENSE.txt','Bao.html')]
for pattern in ('source/*','projects/*/rive.yaml','projects/*/*.rml','projects/*/*.webp','output/*/*.riv','tools/*.cjs','tools/package.py','review/*.mp4','review/*.json','review/*.jpg'):
    files.extend(sorted(Path('.').glob(pattern)))
assert len([p for p in files if p.suffix=='.riv'])==10
def pack(name, paths):
    with ZipFile(name,'w',compression=ZIP_DEFLATED) as z:
        for p in paths: z.write(p)
        z.writestr('SHA256SUMS.txt',''.join(sha256(p.read_bytes()).hexdigest()+'  '+str(p)+'\n' for p in paths))
    with ZipFile(name) as z:
        assert z.testzip() is None
        for p in paths: assert z.read(str(p))==p.read_bytes()
        print(name,'verified',len(paths),'payloads',Path(name).stat().st_size,'bytes')
pack('Bao-Rive.zip',files)
pack('Bao-Rive-Files.zip',[p for p in files if p.suffix in {'.riv','.md'}])
