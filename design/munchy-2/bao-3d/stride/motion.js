// Preview timing in seconds. All controls sample a deterministic pose, so
// scrubbing, replaying a reaction and exporting offline use the same motion.
const ramp = (a, b, t) => {
  const x = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return x * x * (3 - 2 * x);
};
const pulse = (t, start, peak, release, end) =>
  ramp(start, peak, t) * (1 - ramp(release, end, t));

export const reactionDuration = 1.85;

export function createPerformance(model, act, mix) {
  const face = model.getObjectByName("Smile").children;
  const eyes = face.filter(o => o.name.startsWith("Cocoa"));
  // Bend each lid across the cheek when it closes. Keep an untouched
  // mesh for exact restores, including the artist's original normals.
  const lids = new Map(eyes.map(eye=>[eye,{
    rest:eye.geometry, bent:eye.geometry.clone()
  }]));
  const features = face.map(o => ({
    o, scale: o.scale.clone(), position: o.position.clone(),
    eye: eyes.includes(o),
    glint: o.name.startsWith("Catchlight"),
    eyelidY: eyes.find(e => Math.sign(e.position.x) === Math.sign(o.position.x))?.position.y,
  }));
  function pose(step, nod, yaw, shut, joy) {
    // Keep the shoes rigid. Expression and head turn carry the reaction.
    act.reset().play();
    mix.update(step);
    model.rotation.y = yaw;
    model.scale.setScalar(1);
    model.rotation.y += (1-nod)*.38;
    for (const {o, scale, position, eye, glint, eyelidY} of features) {
      o.position.copy(position);
      o.scale.copy(scale);
      if (eye || glint) {
        const lid = (1 - .91 * shut) * (1 + .048 * joy);
        o.scale.y *= lid;
        if (eye) {
          const {rest,bent}=lids.get(o);
          const curl = ramp(.36,.98,shut);
          o.geometry = curl ? bent : rest;
          if (curl) {
            const p=bent.attributes.position, source=rest.attributes.position;
            for(let i=0;i<p.count;i++){
              const x=source.getX(i);
              p.setY(i,source.getY(i)+curl*(.091-.285*x*x)/lid);
            }
            p.needsUpdate=true;
            bent.computeVertexNormals();
            bent.computeBoundingSphere();
          }
        }
        if (glint) {
          o.visible = shut < .65;
          o.position.y = eyelidY + (position.y - eyelidY) * lid;
        }
      } else if (joy) {
        // The mouth and tongue share a curved surface and the same pivot.
        o.scale.y *= 1 + .075 * joy;
        o.position.y -= .91 * .075 * joy;
        o.position.z += .005 * joy;
      }
    }
  }
  function idle(time, preview=false) {
    const t = time % 6;
    const breath = Math.sin(t * Math.PI / 1.5);
    const glance = pulse(t, .8, 1.56, 2.02, 3.23) - .75 * pulse(t, 3.48, 4.32, 4.78, 5.95);
    const blink = pulse(t,.46,.53,.56,.67) + pulse(t,3.81,3.88,3.92,4.03)
      + pulse(t,4.12,4.18,4.2,4.31);
    const envelope=preview?1-ramp(.70,1,time):1;
    pose(0, 1 + .015 * breath*envelope, .092 * glance*envelope, blink, .18 * Math.max(0, breath)*envelope);
  }
  function react(t) {
    // Gather the body, release into the rigged step, then land and settle.
    const gather = pulse(t,0,.19,.21,.41);
    const step = pulse(t,.20,.56,.91,1.37);
    const lift = pulse(t,.22,.43,.45,.74);
    const delight = pulse(t,.27,.47,.93,1.31);
    const land = pulse(t,1.10,1.36,1.37,1.56);
    const settle = pulse(t,1.38,1.59,1.60,reactionDuration);
    const blink = pulse(t,.08,.17,.21,.33) + pulse(t,1.26,1.34,1.36,1.47);
    pose(step, 1 - .072*gather + .045*lift - .039*land + .014*settle,
      -.055*gather + .11*step + .028*lift - .018*land, blink, delight);
  }
  return { idle, react, rest: step => pose(Number(step), 1, 0, 0, 0) };
}
