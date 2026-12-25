const {execFileSync}=require('child_process')
const ff=require('@ffmpeg-installer/ffmpeg').path
execFileSync(ff,['-y','-v','error','-i','motion/Bao-motion.mp4','-vf',"select='eq(mod(n,90),0)+eq(mod(n,90),16)+eq(mod(n,90),35)+eq(mod(n,90),51)+eq(mod(n,90),72)',scale=360:360,tile=5x5",'-frames:v','1','-q:v','2','motion/beats.jpg'])
