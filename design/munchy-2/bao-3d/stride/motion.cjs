// Run after node build.cjs. --check skips the video and runs only the audit.
const { chromium } = require("playwright");
const { pathToFileURL } = require("node:url");
const { join } = require("node:path");
const { mkdirSync } = require("node:fs");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const assert = require("node:assert/strict");

const outfits = ["classic", "burger", "sushi", "dumpling", "taco"];
const fps = 30, resolution = 840;
const output = join("motion", "Bao-motion.mp4");

async function main() {
  const browser = await chromium.launch({channel: "chrome", args: ["--enable-unsafe-swiftshader"]});
  let ff;
  try {
    const page = await browser.newPage({offline:true, viewport:{width:390,height:844}});
    const errors = [];
    page.on("pageerror", e => errors.push(String(e)));
    page.on("console", msg => {if (msg.type() === "error") errors.push(msg.text())});
    await page.goto(pathToFileURL(join(process.cwd(),"Bao.html")).href);
    const pressed = id => page.waitForSelector("#"+id+"[aria-pressed=true]");
    await pressed("classic");
    await page.click("#idle");
    await pressed("idle");
    await page.click("#react");
    await pressed("react");
    await pressed("stand");
    await page.click("#react");
    await page.click("#reset");
    await pressed("stand");
    assert.equal(await page.getAttribute("#react","aria-pressed"),"false");
    const sample = async (slug, motion, time, n=320) => {
      const data = await page.evaluate(({slug,motion,time,n})=>{
        const yaw = -.19;
        return window.showBao(slug,false,yaw,.025,n,{motion,time,preview:true,center:[0,1.29,0],distance:10.72});
      },{slug,motion,time,n});
      return Buffer.from(data.split(",")[1],"base64");
    };
    for(const slug of outfits) {
      const start=await sample(slug,"idle",0);
      const blink=await sample(slug,"idle",.55);
      const inhale=await sample(slug,"idle",.75);
      const prep=await sample(slug,"react",.18);
      const peak=await sample(slug,"react",.72);
      const settled=await sample(slug,"react",1.85);
      assert(start.equals(settled),slug+" fails to return to rest");
      assert(start.equals(await sample(slug,"idle",6)),slug+" idle loop does not close");
      assert(!start.equals(peak)&&!prep.equals(peak)&&!blink.equals(inhale)&&!start.equals(inhale),slug+" pose variation");
      assert(peak.equals(await sample(slug,"react",.72)),slug+" replay changed");
      console.log("Motion checks passed",slug);
    }
    assert.deepEqual(errors,[]);
    if(process.argv.includes("--check")) return;
    mkdirSync("motion",{recursive:true});
    ff=spawn(require("@ffmpeg-installer/ffmpeg").path,[
      "-loglevel","error","-y","-f","image2pipe","-framerate",String(fps),"-i","-",
      "-c:v","libx264","-pix_fmt","yuv420p","-crf","16","-movflags","+faststart",output,
    ],{stdio:["pipe","inherit","inherit"]});
    const done=once(ff,"close");
    for(const slug of outfits) {
      // One quiet beat before the full gesture. End on a planted hold.
      for(let i=0;i<3*fps;i++) {
        const t=i/fps;
        // Ease from the last inhale to the neutral lead-in.
        const frame=t<1 ? await sample(slug,"idle",t,resolution) :
          await sample(slug,"react",t-1,resolution);
        if (!ff.stdin.write(frame)) await once(ff.stdin,"drain");
      }
      console.log("Rendered",slug);
    }
    ff.stdin.end();
    assert.equal((await done)[0],0);
    assert.deepEqual(errors,[]);
    console.log(output,15*fps,"frames");
  } finally {
    if(ff && ff.exitCode===null) ff.kill();
    await browser.close();
  }
}
// These are standalone exporters. Once the encoders and browser have closed,
// don't let idle IPC handles hold up the next command in the build.
main().then(()=>process.exit(0)).catch(e=>{console.error(e);process.exitCode=1});
