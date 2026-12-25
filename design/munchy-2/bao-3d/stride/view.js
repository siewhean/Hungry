import {createPerformance, reactionDuration} from "./motion.js";
import * as T from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
const by = (id) => document.getElementById(id),
  canvas = document.querySelector("canvas");
const render = new T.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
render.shadowMap.enabled = true;
render.shadowMap.type = render.extensions.has("EXT_color_buffer_float")
  ? T.VSMShadowMap
  : T.PCFSoftShadowMap;
render.shadowMap.autoUpdate = false;
const scene = new T.Scene(),
  cam = new T.PerspectiveCamera(17, 1, 0.2, 30);
const controls = new OrbitControls(cam, canvas);
controls.enablePan = false;
controls.minDistance = 4;
controls.maxDistance = 23;
const key = new T.DirectionalLight(0xfff8ec, 1.8);
key.position.set(-3, 6, 4);
key.castShadow = true;
Object.assign(key.shadow.camera, { left: -2, right: 2, bottom: -1.7, top: 3.35, near: 0.1, far: 14 });
key.shadow.mapSize.set(512, 512);
key.shadow.radius = 10;
key.shadow.blurSamples = 12;
key.shadow.normalBias = 0.013;
key.shadow.bias = -0.0003;
const rim = new T.DirectionalLight(0xffeccd, 2.3);
rim.position.set(2, 4, -4);
const fill = new T.DirectionalLight(0xfff7f2, 0.55);
fill.position.set(3, 1, 3);
scene.add(key, rim, fill, new T.HemisphereLight(0xfffaff, 0xffceb6, 1.69));
const shadow = new T.Mesh(
  new T.PlaneGeometry(4.4, 4.4),
  new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      left: { value: new T.Vector4() },
      right: { value: new T.Vector4() },
      center: { value: new T.Vector2() },
    },
    vertexShader:
      "varying vec2 v;void main(){v=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
    fragmentShader: `
 uniform vec4 left, right;
 uniform vec2 center;
 varying vec2 v;
 float contact(vec4 foot){
   float lift=max(foot.z,0.);
   vec2 uv=(v-foot.xy)/((foot.w+lift)*vec2(.7,.89));
   return (.42*exp(-dot(uv,uv))+.14*exp(-dot(uv,uv)*.4))*exp(-lift*14.);
 }
 void main(){
   vec2 uv=(v-center)*vec2(1.28,1.62);
   float d=dot(uv,uv);
   float feet=contact(left)+contact(right);
   gl_FragColor=vec4(.39,.13,.04,min(.86,.24*exp(-d)+.18*exp(-2.6*d)+feet));
 }`,
  }),
);
shadow.rotation.x = -Math.PI / 2;
scene.add(shadow);
// Measure the posed mesh rather than the joint pivot. A rotated sole
// touches down away from the center of the foot.
function ground(model) {
  model.updateMatrixWorld(true);
  const uniforms = shadow.material.uniforms;
  const body = model.getObjectByName("Bao").getWorldPosition(new T.Vector3());
  uniforms.center.value.set(body.x, -body.z);
  for (const [name, u] of [
    ["Foot_L", uniforms.left],
    ["Foot_R", uniforms.right],
  ]) {
    const foot = model.getObjectByName(name);
    const box = new T.Box3().setFromObject(foot, true);
    const p = new T.Vector3(),
      sum = new T.Vector3();
    let weight = 0;
    foot.traverse((m) => {
      if (!m.isMesh) return;
      const vertices = m.geometry.attributes.position;
      for (let i = 0; i < vertices.count; i++) {
        m.getVertexPosition(i, p).applyMatrix4(m.matrixWorld);
        const w = Math.exp(-70 * (p.y - box.min.y));
        sum.addScaledVector(p, w);
        weight += w;
      }
    });
    u.value.set(sum.x / weight, -sum.z / weight, box.min.y, (box.max.x - box.min.x) * 0.5);
  }
}
const cache = {},
  loader = new GLTFLoader();
async function decode(slug) {
  const bytes = Uint8Array.from(atob(window.files[slug]), (c) => c.charCodeAt(0));
  const { scene: model, animations } = await loader.parseAsync(bytes.buffer, "");
  const mix = new T.AnimationMixer(model);
  const act = mix.clipAction(animations[0]);
  act.setLoop(T.LoopOnce, 1);
  act.clampWhenFinished = true;
  act.play();
  model.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
      o.material = o.material.clone();
    }
  });
  const wardrobe = model.getObjectByName("Wardrobe");
  return { model, wardrobe, performance: createPerformance(model, act, mix) };
}
// Keep a fixed pivot through both poses. Retain relative user zoom across costume changes.
const portraits = {
  classic:  {y:1.045, distance:8.92},
  burger:   {y:1.17, distance:9.6},
  sushi:    {y:1.22, distance:9.9},
  dumpling: {y:1.17, distance:9.6},
  taco:     {y:1.32, distance:10.65},
};
function portrait(name) {
  return portraits[name] ?? portraits.classic;
}
let comparing = false;
let current,
  slug,
  stepping = false,
  serial = 0,
  exporting = false,
  dark = false,
  wire = false,
  removed = false,
  fade = false;
const press = (id, b) => by(id).setAttribute("aria-pressed", String(b));
function draw() {
  shadow.visible = cam.position.y > 0.03 && !wire;
  scene.background = new T.Color(dark ? "#212022" : "#fff6ef");
  render.render(scene, cam);
}
function style() {
  current.model.traverse((o) => {
    if (o.isMesh) o.material.wireframe = wire;
  });
  current.wardrobe?.traverse((o) => {
    if (o.isMesh) {
      const m = o.material;
      m.transparent = fade;
      m.opacity = fade ? 0.29 : 1;
      m.depthWrite = !fade;
      m.needsUpdate = true;
    }
  });
  if (current.wardrobe) current.wardrobe.visible = !removed;

  by("remove").disabled = slug === "classic";
  by("remove").textContent = removed ? "Restore outfit" : "Remove outfit";
  press("remove", removed);
  by("fade").disabled = slug === "classic" || removed;
  render.shadowMap.needsUpdate = true;
  press("wire", wire);
  press("fade", fade);
  press("night", dark);
}
let playing = null, frameId = 0, sampled = false;
function drawPose() {
  ground(current.model);
  render.shadowMap.needsUpdate = true;
  draw();
}
function stopMotion() {
  if (!playing && !sampled) return;
  cancelAnimationFrame(frameId);
  playing = null;
  sampled = false;
  press("idle", false);
  press("react", false);
  press("stand", !stepping);
  press("step", stepping);
  current.performance.rest(stepping);
  drawPose();
}
function perform(mode) {
  if (!current || exporting) return;
  const toggleOff = playing === "idle" && mode === "idle";
  stopMotion();
  if (toggleOff) return;
  if (stepping) stepping = false;
  playing = mode;
  for (const id of ["idle", "react", "stand", "step"]) press(id, mode === id);
  let time = 0, last = performance.now();
  function animate(now) {
    // Do not skip the whole response when resuming a background tab.
    time += Math.max(0, Math.min(.08, (now - last) / 1000));
    last = now;
    if (mode === "react" && time >= reactionDuration) return stopMotion();
    current.performance[mode](time);
    drawPose();
    frameId = requestAnimationFrame(animate);
  }
  animate(last);
}
by("idle").onclick = () => perform("idle");
by("react").onclick = () => perform("react");
async function select(name, step) {
  stopMotion();
  const ticket = ++serial;
  const next = await (cache[name] ??= decode(name));
  if (ticket !== serial) return;
  if (current === next && step === stepping) return;
  if (current) scene.remove(current.model);
  if (name !== slug) removed = fade = false;
  const previous = portrait(slug);
  current = next;
  slug = name;
  stepping = step;
  scene.add(next.model);

  next.performance.rest(step);
  ground(next.model);
  render.shadowMap.needsUpdate = true;
  for (const id in window.files) press(id, id === name);
  press("step", step);
  press("stand", !step);
  style();
  if (!exporting) {
    if (comparing) comparisonView();
    else {
      const q = cam.position.clone().sub(controls.target);
      q.multiplyScalar(portrait(name).distance / previous.distance);
      controls.target.y = portrait(name).y;
      cam.position.copy(q.add(controls.target));
      controls.update();
      draw();
    }
  }
}
function aim(yaw, el, r) {
  controls.target.set(0, portrait(slug).y, 0);
  cam.position.setFromSphericalCoords(r, Math.PI / 2 - el, yaw).add(controls.target);
  cam.lookAt(controls.target);
}
function comparisonView() {
  by("ref").querySelector("img").src = "data:image/png;base64," + window.refs[slug];
  const el = { classic: 0.036, burger: -0.015, sushi: 0.065, dumpling: 0.035, taco: 0.055 }[slug];
  aim(
    slug === "classic" ? 0 : -0.339,
    el,
    portrait(slug).distance,
  );
  controls.update();
  resize();
}
by("compare").onclick = async () => {
  if (!current) return;
  comparing = !comparing;
  document.body.classList.toggle("compare", comparing);
  press("compare", comparing);
  if (!comparing) {
    reset();
    return;
  }
  spin(false);
  wire = removed = fade = false;
  style();
  await select(slug, slug !== "classic");
  comparisonView();
};
function size(w, h, ratio) {
  render.setSize(Math.round(w * ratio), Math.round(h * ratio), false);
  cam.aspect = w / h;
  cam.fov = (2 * Math.atan(0.155 / Math.min(1, cam.aspect)) * 180) / Math.PI;
  cam.updateProjectionMatrix();
}
function resize() {
  if (exporting) return;
  size(canvas.clientWidth, canvas.clientHeight, Math.min(2, devicePixelRatio));
  draw();
}
function spin(on) {
  controls.autoRotate = on;
  press("spin", on);
  render.setAnimationLoop(on ? () => controls.update() : null);
}
function reset() {
  stopMotion();
  exporting = false;
  spin(false);
  removed = fade = wire = false;
  if (current) style();
  if (comparing && current) {
    comparisonView();
    return;
  }
  aim(0, 0.005, portrait(slug).distance);
  controls.update();
  resize();
}
window.showBao = async (name, step, yaw, el, n, detail) => {
  if (!exporting) {
    spin(false);
    dark = wire = removed = fade = false;
    if (current) style();
    exporting = true;
  }
  if (detail?.motion && current && slug === name && stepping === step) {
    // Sequential offline frames overwrite the entire preceding pose.
    sampled = false;
  }
  await select(name, step);
  if (canvas.width !== n || canvas.height !== n || cam.aspect !== 1) size(n, n, 1);
  aim(yaw, el, detail?.distance ?? portrait(slug).distance);
  if (detail?.center) {
    const shift = new T.Vector3(...detail.center).sub(controls.target);
    cam.position.add(shift);
    controls.target.add(shift);
    cam.lookAt(controls.target);
  }
  if (removed !== !!detail?.bare) {
    removed = !!detail?.bare;
    style();
  }
  if (detail?.motion) {
    current.performance[detail.motion](detail.time, detail.preview);
    sampled = true;
    drawPose();
  } else draw();
  return canvas.toDataURL("image/png");
};
for (const id in window.files) {
  const b = document.createElement("button");
  b.id = id;
  b.textContent = id[0].toUpperCase() + id.slice(1);
  b.onclick = () => select(id, comparing ? id !== "classic" : stepping);
  document.querySelector("nav").append(b);
}
by("stand").onclick = () => current && select(slug, false);
by("step").onclick = () => current && select(slug, true);
by("spin").onclick = () => spin(!controls.autoRotate);
by("wire").onclick = () => {
  if (!current) return;
  wire = !wire;
  style();
  draw();
};
by("remove").onclick = () => {
  if (!current || slug === "classic") return;
  removed = !removed;
  fade = false;
  style();
  draw();
};
by("fade").onclick = () => {
  fade = !fade;
  style();
  draw();
};
by("night").onclick = () => {
  dark = !dark;
  document.body.classList.toggle("dark", dark);
  press("night", dark);
  draw();
};
by("reset").onclick = reset;
controls.addEventListener("change", draw);
controls.addEventListener("start", () => spin(false));
canvas.onkeydown = (e) => {
  const [dx, dy, z] =
    {
      ArrowLeft: [-1, 0, 1],
      ArrowRight: [1, 0, 1],
      ArrowUp: [0, 1, 1],
      ArrowDown: [0, -1, 1],
      "+": [0, 0, 0.9],
      "=": [0, 0, 0.9],
      "-": [0, 0, 1.1],
    }[e.key] || [];
  if (!z) return;
  e.preventDefault();
  spin(false);
  aim(
    controls.getAzimuthalAngle() + (dx * Math.PI) / 4,
    T.MathUtils.clamp(Math.PI / 2 - controls.getPolarAngle() + (dy * Math.PI) / 8, -1.57, 1.57),
    controls.getDistance() * z,
  );
  controls.update();
  draw();
};
window.addEventListener("resize", resize);
reset();
select("classic", false).catch((e) => {
  by("help").textContent = e.message;
  throw e;
});
