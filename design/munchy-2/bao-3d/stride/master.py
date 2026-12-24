"""Blender 4.3: blender -b --factory-startup --python-exit-code 1 -P master.py
Builds a new Bao.blend beside the five GLBs. An optional -- output.blend
argument after the script path selects a fresh destination for revisions.
"""
from pathlib import Path
from mathutils import Vector
import bpy
import sys
import hashlib

ROOT = Path(__file__).resolve().parent
OUT = Path(sys.argv[sys.argv.index('--')+1]).resolve() if '--' in sys.argv else ROOT / 'Bao.blend'
if OUT.exists() or OUT.suffix != '.blend':
    raise ValueError('Provide a new .blend file path after --')
if not bpy.app.background or bpy.data.filepath or '--factory-startup' not in sys.argv:
    raise RuntimeError('Run in a fresh factory background process only.')
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
view = bpy.context.view_layer
scene.name = 'Bao V1'
scene.render.fps = 24
scene.frame_start, scene.frame_end = 0, 24
scene.timeline_markers.new('Standing', frame=0)
scene.timeline_markers.new('Stepping', frame=24)
def role_of(obj):
    role = obj.name.split(' / ')[-1].split('.')[0]
    if role in ('Arm_L','Arm_R'):
        return 'Mitten'
    if role in ('Foot_L','Foot_R'):
        return 'Toe'
    return role

def worn(obj):
    # Only the Wardrobe branch is removable. Keep the skeleton and limbs together.
    if obj.type == 'ARMATURE':
        return False
    if role_of(obj).startswith('Facing_'):
        return True
    while obj:
        if role_of(obj) == 'Wardrobe':
            return True
        obj = obj.parent
    return False

def sample_controls(objects, frame):
    scene.frame_set(frame)
    state = {}
    for obj in objects:
        state[obj.name] = obj.matrix_world.copy()
        if obj.type == 'ARMATURE':
            for bone in obj.pose.bones:
                state[(obj.name,bone.name)] = bone.matrix_basis.copy()
    return state

for slug in ('classic','burger','sushi','dumpling','taco'):
    source = ROOT / (slug+'.glb')
    group = bpy.data.collections.new(slug.title())
    group['sha256'] = hashlib.sha256(source.read_bytes()).hexdigest()
    scene.collection.children.link(group)
    prior = set(bpy.data.objects)
    if 'FINISHED' not in bpy.ops.import_scene.gltf(filepath=str(source)):
        raise RuntimeError('Failed import of '+slug)
    wardrobe = bpy.data.collections.new(group.name+' / Wardrobe')
    group.children.link(wardrobe)
    controls, rigs = [], []
    for obj in sorted(set(bpy.data.objects) - prior, key=lambda o:o.name):
        # The glTF bone display helper is a real mesh. Keep it outside
        # renderable character collections, including after a file reload.
        if obj.type == 'MESH' and obj.name.startswith('Icosphere') and not obj.parent:
            obj.hide_render = True
            obj.hide_viewport = True
            continue
        target = wardrobe if worn(obj) else group
        if target not in obj.users_collection:
            target.objects.link(obj)
        for collection in obj.users_collection:
            if collection != target:
                collection.objects.unlink(obj)
        obj.name = group.name + ' / ' + obj.name
        if obj.type == 'MESH':
            obj.data.name = obj.name
        if obj.type == 'ARMATURE':
            obj.data.name = obj.name
            obj.data.display_type = 'STICK'
            rigs.append(obj)
        if obj.animation_data and obj.animation_data.action:
            action = obj.animation_data.action
            action.name = obj.name + ' / Step'
            assert tuple(action.frame_range) == (0,24), action.name
            controls.append(obj)
    if rigs:
        assert len(rigs)==1 and len(rigs[0].pose.bones)>=9, slug
        assert any(m.type=='ARMATURE' and m.object==rigs[0]
                   for o in group.all_objects for m in o.modifiers), slug
    else:
        assert len([o for o in group.all_objects if not o.parent]) == 1, slug
    assert any(o.type=='MESH' for o in wardrobe.objects) == (slug!='classic'), slug
    start = sample_controls(controls,0)
    end = sample_controls(controls,24)
    changed = [k for k in start if start[k]!=end[k]]
    assert len(changed)>=4, (slug,changed)
    scene.frame_set(0)
    print('Validated',group.name,len(group.all_objects),'nodes,',len(changed),
          'animated controls,',len(wardrobe.objects),'wardrobe objects')
    view.active_layer_collection = view.layer_collection
    # Hide only at parent level so enabling an outfit includes all of it.
    group.hide_render = group.hide_viewport = slug != 'classic'

studio = bpy.data.collections.new('Studio')
scene.collection.children.link(studio)
def aim(data, position):
    obj = bpy.data.objects.new(data.name,data)
    studio.objects.link(obj)
    obj.location = position
    obj.rotation_euler = (Vector((0,0,1.18))-obj.location).to_track_quat('-Z','Y').to_euler()
    return obj

cam = bpy.data.cameras.new('Portrait')
cam.clip_end = 500
cam.type = 'ORTHO'
cam.ortho_scale = 3.27
scene.camera = aim(cam,(0,-8,1.66))
for name, pos, watts, size, rgb in [
    ('Softbox',(-3.5,-3.8,5.8),385,4.35,(1,.94,.86)),
    ('Fill',(4,-3,3),190,4.6,(.88,.94,1)),
    ('Rim',(0,3,5),560,4.5,(1,.89,.74))]:
    lamp = bpy.data.lights.new(name,'AREA')
    lamp.shape, lamp.energy, lamp.size, lamp.color = 'DISK',watts,size,rgb
    aim(lamp,pos)
mesh = bpy.data.meshes.new('Sweep')
mesh.from_pydata([(-200,-100,0),(200,-100,0),(200,200,0),(-200,200,0)],[],[(0,1,2,3)])
studio.objects.link(bpy.data.objects.new('Sweep',mesh))
paper = bpy.data.materials.new('Warm porcelain')
paper.use_nodes = True
nodes = paper.node_tree.nodes
surface = nodes.get('Principled BSDF')
surface.inputs['Base Color'].default_value = (.95,.855,.794,1)
surface.inputs['Emission Color'].default_value = (.98,.93,.9,1)
gradient = nodes.new('ShaderNodeMapRange')
gradient.inputs['From Min'].default_value = 1.5
gradient.inputs['From Max'].default_value = 8
gradient.inputs['To Max'].default_value = .95
split = nodes.new('ShaderNodeSeparateXYZ')
geometry = nodes.new('ShaderNodeNewGeometry')
geometry.location, split.location, gradient.location = (-960,0),(-740,0),(-520,0)
links = paper.node_tree.links
links.new(geometry.outputs['Position'], split.inputs[0])
links.new(split.outputs['Y'], gradient.inputs[0])
links.new(gradient.outputs[0],surface.inputs['Emission Strength'])
# Short-range occlusion beneath planted feet follows the actual contact patch.
ao = nodes.new('ShaderNodeAmbientOcclusion')
ao.location = (-540,340)
ao.inputs['Distance'].default_value = .16
ao.inputs['Color'].default_value = surface.inputs['Base Color'].default_value
ao.samples = 6
links.new(ao.outputs['Color'],surface.inputs['Base Color'])
mesh.materials.append(paper)
scene.world = bpy.data.worlds.new('Cream')
scene.world.color = (.205,.183,.169)
scene.render.engine = 'CYCLES'
scene.cycles.samples = 48
scene.cycles.use_denoising = True
scene.render.resolution_x = scene.render.resolution_y = 1536
scene.render.resolution_percentage = 100
scene.view_settings.view_transform = 'Khronos PBR Neutral'
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type == 'VIEW_3D':
            space = area.spaces.active
            space.overlay.show_overlays = False
            space.region_3d.view_perspective = 'CAMERA'
            space.region_3d.view_location = (0,0,1.14)
            space.region_3d.view_distance = 4
            space.shading.type = 'MATERIAL'
            space.shading.use_scene_lights = True
            space.shading.use_scene_world = True
# Fine pores in dough and filling. Use object coordinates for a stable grain.
seen=set()
for obj in bpy.data.objects:
    if obj.type!='MESH' or not obj.data.materials:continue
    material=obj.data.materials[0]
    if material in seen or not material.use_nodes:continue
    seen.add(material)
    nodes=material.node_tree.nodes
    bs=nodes.get('Principled BSDF')
    if not bs:continue
    role=role_of(obj).replace('_',' ')
    links=material.node_tree.links
    if role=='Sombrero':
        # Generated coordinates stick to the rest mesh as its bones turn.
        tc=nodes.new('ShaderNodeTexCoord')
        tc.location=(-1140,-350)
        straw=nodes.new('ShaderNodeTexWave')
        straw.location=(-900,-350)
        straw.wave_type='BANDS'
        straw.bands_direction='Z'
        straw.inputs['Scale'].default_value=5.4
        straw.inputs['Distortion'].default_value=.17
        straw.inputs['Detail Scale'].default_value=4.
        links.new(tc.outputs['Generated'],straw.inputs['Vector'])
        relief=nodes.new('ShaderNodeMath')
        relief.location=(-620,-360)
        relief.operation='POWER'
        relief.inputs[1].default_value=5.
        links.new(straw.outputs['Fac'],relief.inputs[0])
        bump=nodes.new('ShaderNodeBump')
        bump.invert=True
        bump.location=(-380,-355)
        bump.inputs['Strength'].default_value=.28
        bump.inputs['Distance'].default_value=.002
        links.new(relief.outputs[0],bump.inputs['Height'])
        links.new(bump.outputs[0],bs.inputs['Normal'])
        bs.inputs['Roughness'].default_value=.56
        bs.inputs['Sheen Weight'].default_value=.10
    if role in ('Gathered bun','Pleated wrapper','Rice hood','Rice lining','Koshihikari'):
        bs.inputs['Subsurface Weight'].default_value=.16
        bs.inputs['Subsurface Scale'].default_value=.014
        bs.inputs['Coat Weight'].default_value=.095
        bs.inputs['Coat Roughness'].default_value=.34
    if role in ('Brioche','Tomato','Cheddar','Ikura','Salmon','Grain','Cocoa','Avocado','Tuna','Sesame','Rice','Ribbon','Koshihikari','Diced salsa','Scallion','Cheddar curl','Crema','Frilly lettuce','Leaf lettuce','Hat ribbon'):
        bs.inputs['Coat Weight'].default_value=.18 if role!='Cocoa' else .025
        if role=='Cocoa':
            bs.inputs['Specular IOR Level'].default_value=.18
        bs.inputs['Coat Roughness'].default_value=.21
    if role in ('Mandarin','Toe','Mitten','Heel','Gathered bun','Pleated wrapper','Brioche','Lower bun','Grilled patty','Char','Carnitas','Roasted nori','Folded corn tortilla','Spiced filling'):
        skin=role in ('Mandarin','Toe','Mitten','Heel')
        meat=role in ('Grilled patty','Spiced filling','Char','Carnitas')
        if role not in ('Gathered bun','Pleated wrapper'):
            bs.inputs['Subsurface Weight'].default_value=.19 if skin else .08
        bs.inputs['Subsurface Scale'].default_value=.026
        noise=nodes.new('ShaderNodeTexNoise')
        noise.location=(-610,-460)
        noise.inputs['Scale'].default_value=27 if meat else 144 if role in ('Brioche','Lower bun','Roasted nori','Folded corn tortilla') else 215
        noise.inputs['Detail'].default_value=3
        if skin or meat:
            base=bs.inputs['Base Color']
            tint=nodes.new('ShaderNodeMixRGB')
            tint.blend_type='MULTIPLY'
            tint.location=(-285,355)
            tint.inputs[0].default_value=.25 if skin else .42
            if base.is_linked:
                material.node_tree.links.new(base.links[0].from_socket,tint.inputs[1])
            else:
                tint.inputs[1].default_value=base.default_value
            material.node_tree.links.new(noise.outputs[0],tint.inputs[2])
            material.node_tree.links.new(tint.outputs[0],base)
        bump=nodes.new('ShaderNodeBump')
        bump.location=(-310,-420)
        bump.inputs['Strength'].default_value=.50 if meat else .25 if skin else .18
        bump.inputs['Distance'].default_value=.036 if meat else .007
        material.node_tree.links.new(noise.outputs[0],bump.inputs['Height'])
        material.node_tree.links.new(bump.outputs[0],bs.inputs['Normal'])
bpy.ops.object.select_all(action='DESELECT')
view.objects.active = None
bpy.context.preferences.filepaths.save_version = 0
assert 'FINISHED' in bpy.ops.wm.save_as_mainfile(filepath=str(OUT),compress=True)
