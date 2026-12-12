// node --import tsx vehicle-check.mjs <before-directory> <after-directory> > vehicle-handling.json
import R from '@dimforge/rapier3d-compat';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
await R.init();

async function measure(path) {
  const mod = (file) => import(pathToFileURL(resolve(path, 'src', file)).href);
  const { Vehicle, NO_INPUT } = await mod('vehicle/vehicle.ts');
  const { createPhysicsWorld, FIXED_DT: dt } = await mod('physics/world.ts');
  const report = {};
  function run(name, kmh, pct, input, steps) {
    const pw = createPhysicsWorld(R, undefined, true),
      q = Math.atan(pct / 100) / 2;
    const base = pw.world.createRigidBody(
      R.RigidBodyDesc.fixed().setRotation({ x: 0, y: 0, z: Math.sin(q), w: Math.cos(q) }),
    );
    pw.world.createCollider(R.ColliderDesc.cuboid(500, 1, 50).setTranslation(0, -1, 0).setFriction(1), base);
    const car = new Vehicle(pw, 0, 0, 90);
    const step = (inp) => {
      car.update({ ...NO_INPUT, ...inp }, dt);
      pw.world.step();
    };
    if (name === 'brake0') {
      const ys = [];
      let first = -1,
        gaps = 0;
      for (let i = 0; i < 180; i++) {
        step({});
        ys.push(car.position().y);
        if ([0, 1, 2, 3].every((j) => car.controller.wheelIsInContact(j))) {
          if (first < 0) first = i;
        } else if (first >= 0) gaps++;
      }
      const rest = ys.at(-1);
      report.landing = {
        restM: rest,
        firstAllWheelsS: (first + 1) * dt,
        partialStepsAfterContact: gaps,
        compressionBelowRestM: rest - Math.min(...ys),
        settledWithin5mmS: (ys.findLastIndex((h) => Math.abs(h - rest) > 0.005) + 1) * dt,
      };
      car.reset(0, 0, 90);
    }
    for (let i = 0; i < 90; i++) step({});
    car.body.setLinvel({ x: kmh / 3.6, y: ((kmh / 3.6) * pct) / 100, z: 0 }, true);
    step({});
    if (name === 'brake60') {
      car.reset(0, 0, 90);
      report.resetKmh = car.speedKmh();
      car.reset(0, 0, 90, 10);
      car.body.setLinvel({ x: 0, y: 10, z: 0 }, true);
      step({});
      report.verticalOnlyKmh = car.speedKmh();
      car.reset(0, 0, 90);
      for (let i = 0; i < 90; i++) step({});
      car.body.setLinvel({ x: kmh / 3.6, y: 0, z: 0 }, true);
      step({});
    }
    const start = car.position();
    let lost = 0,
      stopM = null;
    for (let i = 0; i < steps; i++) {
      step(input(i));
      if (stopM === null && kmh > 0 && car.body.linvel().x < 0.05) stopM = car.position().x - start.x;
      if ([0, 1, 2, 3].some((j) => !car.controller.wheelIsInContact(j))) lost++;
    }
    report[name] = {
      startKmh: kmh,
      gradePct: pct,
      steps,
      dxM: car.position().x - start.x,
      dzM: car.position().z - start.z,
      stopM,
      finalVxKmh: car.body.linvel().x * 3.6,
      yawDeg: car.headingDeg() - 90,
      partialOrAirborneSteps: lost,
    };
    car.dispose();
    pw.world.free();
  }
  const both = () => ({ throttle: 1, brake: 1 });
  for (const v of [0, 60, -20, 120]) run('brake' + v, v, 0, both, 180 + 60);
  for (const p of [6.84, -6.84]) {
    run('hold' + p, 0, p, both, 600);
    run('handbrake' + p, 0, p, () => ({ handbrake: true }), 600);
    run('coast' + p, 0, p, () => ({}), 600);
  }
  for (const v of [20, 40, 60, 80, 100, 120])
    run('steer' + v, v, 0, (i) => ({ steer: i < 9 ? 1 : 0, throttle: 0.3 }), 129);
  return report;
}
const results = {
  conditions: {
    engine: 'Rapier ' + R.version(),
    hz: 60,
    landing: 'spawn at y=0.9 on level surface, no input 180 steps, settle against final y',
    surface: 'fixed cuboid, friction 1.0, no traffic',
    setup:
      'heading east, 90 idle steps, set velocity along grade by horizontal km/h, one coast step then measure from current position',
    brake: 'W+S for 4s, stop when body vx < 0.05 m/s for positive starts',
    hold: 'W+S for 10s',
    handbrake: 'Space for 10s',
    coast: 'no input for 10s',
    steer: 'right 0.15s then neutral 2s, throttle 0.3 throughout',
    reset: 'speed immediately after resetting at 60 km/h',
    verticalOnly: '10 m/s upward from 10m above ground after one step',
    partialOrAirborneSteps: 'steps with fewer than 4 wheel contacts',
  },
  before: await measure(process.argv[2]),
  after: await measure(process.argv[3]),
};
console.log(JSON.stringify(results, (_, v) => (typeof v === 'number' ? +v.toFixed(5) : v), 2));
