"""Reload the saved master, toggle each costume, and inspect the actual meshes."""
import bpy
import hashlib
from pathlib import Path
root = Path(__file__).resolve().parent
names = ('Classic','Burger','Sushi','Dumpling','Taco')
groups = [bpy.data.collections[n] for n in names]
assert [g.name for g in groups if not g.hide_render] == ['Classic']
assert [g.name for g in groups if not g.hide_viewport] == ['Classic']
def visible():
    bpy.context.view_layer.update()
    meshes = [o for o in bpy.context.evaluated_depsgraph_get().objects
              if o.type == 'MESH' and not o.hide_render and o.name != 'Sweep']
    assert all('Icosphere' not in o.name for o in meshes)
    return meshes
for group in groups:
    path = root / (group.name.lower()+'.glb')
    assert group['sha256'] == hashlib.sha256(path.read_bytes()).hexdigest(), group.name
    for other in groups:
        other.hide_render = other.hide_viewport = group != other
    wardrobe = group.children[group.name+' / Wardrobe']
    assert not wardrobe.hide_render and not wardrobe.hide_viewport
    rigs=[o for o in group.objects if o.type=='ARMATURE']
    assert len(rigs)==1 and len(rigs[0].pose.bones)==9
    dressed=len(visible())
    assert (dressed>11)==(group.name!='Classic')
    wardrobe.hide_render=wardrobe.hide_viewport=True
    for frame in (0,12,24):
        bpy.context.scene.frame_set(frame)
        meshes=visible()
        assert len(meshes)==11, (group.name,frame,[o.name for o in meshes])
        assert all(o.name.startswith(group.name+' / ') for o in meshes)
        soles=sorted((o.name,min((o.matrix_world@v.co).z for v in o.data.vertices))
                     for o in meshes if '/ Foot_' in o.name)
        assert len(soles)==2 and abs(soles[0][1])<.002, soles
        if frame==0:
            assert abs(soles[1][1])<.002, soles
            bun=next(o for o in meshes if '/ Mandarin' in o.name)
            reveal=min((bun.matrix_world@v.co).z for v in bun.data.vertices)
            assert abs(reveal-.14267)<.001, reveal
            print(group.name,'reveal',reveal)
        if frame==24: assert soles[1][1]>.09, soles
    wardrobe.hide_render=wardrobe.hide_viewport=False
    assert len(visible())==dressed
    print('PASS',group.name,'sha256, rig, soles, wardrobe',dressed,'-> 11 ->',dressed)
