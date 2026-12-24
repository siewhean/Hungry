import bpy,sys,math
from pathlib import Path
root=Path(__file__).parent
scene=bpy.context.scene
scene.cycles.samples=24
scene.render.resolution_percentage=85
for name in sys.argv[sys.argv.index('--')+1:]:
    for layer in list(bpy.context.view_layer.layer_collection.children):
        layer.collection.hide_render = layer.collection.hide_viewport = layer.name not in ('Studio',name)
        layer.exclude = False
        for child in layer.children:
            child.exclude = False
    bpy.context.view_layer.update()
    visible=[o for o in bpy.context.evaluated_depsgraph_get().objects if o.type=='MESH' and not o.hide_render]
    assert all('Icosphere' not in o.name for o in visible)
    assert sum('/ Mandarin' in o.name for o in visible)==1
    assert (len(visible)>20)==(name!='Classic'), (name,len(visible))
    print('Portrait',name,len(visible),'visible meshes')
    scene.frame_set(0 if name=='Classic' else 24)
    cam=scene.camera
    angle=0 if name=='Classic' else -.339
    cam.location=(8*math.sin(angle),-8*math.cos(angle),dict(Classic=1.35,Burger=1.57,Sushi=1.84,Dumpling=1.64,Taco=1.78)[name])
    from mathutils import Vector
    cam.rotation_euler=(Vector((0,0,1.035 if name=='Classic' else (1.30 if name=="Taco" else 1.17)))-cam.location).to_track_quat('-Z','Y').to_euler()
    cam.data.ortho_scale=2.59 if name=='Classic' else (3.30 if name=="Taco" else 3.02)
    scene.render.filepath=str(root/('studio-'+name+'.png'))
    bpy.ops.render.render(write_still=True)
