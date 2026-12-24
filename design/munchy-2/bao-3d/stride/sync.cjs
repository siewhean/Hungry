// Reuse the actual review frames. Each camera stays fixed at the same distance.
// First row is full height and the second is the same frame cropped to the feet.
const {execFileSync}=require('node:child_process')
const ff=require('@ffmpeg-installer/ffmpeg').path
const ids=[0,1,2,3,4]
const labels=prefix=>ids.map(i=>'['+prefix+i+']').join('')
const filter=[
 '[0:v]split=5'+labels('take'),
 ...ids.map(i=>'[take'+i+']trim=start_frame='+90*i+':end_frame='+90*(i+1)+',setpts=PTS-STARTPTS,split[full'+i+'][feet'+i+']'),
 ...ids.map(i=>'[full'+i+']scale=384:384:flags=lanczos[wide'+i+']'),
 ...ids.map(i=>'[feet'+i+']crop=384:172:228:594[close'+i+']'),
 labels('wide')+'hstack=inputs=5,pad=1920:388:0:0:color=0xf1dbcd[upper]',
 labels('close')+'hstack=inputs=5[lower]',
 '[upper][lower]vstack=inputs=2,split[fast][slow]',
 '[slow]setpts=2*PTS,fps=30[half]',
 '[fast][half]concat=n=2:v=1:a=0,setsar=1[out]'
].join(';')
execFileSync(ff,['-v','error','-y','-i','motion/Bao-motion.mp4','-filter_complex',filter,'-map','[out]','-c:v','libx264','-pix_fmt','yuv420p','-crf','15','-movflags','+faststart','motion/Bao-sync.mp4'])
execFileSync(ff,['-v','error','-y','-i','motion/Bao-sync.mp4','-vf',"select='eq(n,51)'",'-frames:v','1','-q:v','2','sync.jpg'])
