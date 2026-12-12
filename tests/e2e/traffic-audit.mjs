// node --import tsx tests/e2e/traffic-audit.mjs
import assert from 'node:assert/strict';
import R from '@dimforge/rapier3d-compat';
import { TRAFFIC } from '../../src/config/traffic.ts';
import { Traffic, mulberry32 } from '../../src/traffic/traffic.ts';
import { TrafficPhysicsSync } from '../../src/traffic/traffic-system.ts';
import { createPhysicsWorld, FIXED_DT } from '../../src/physics/world.ts';
import { Vehicle, NO_INPUT } from '../../src/vehicle/vehicle.ts';
import { ImpactDetector } from '../../src/game/pickup.ts';
await R.init();
console.log('playerMotionInfo,braking,kind,initialKmh,impacts,playerX,aiX,minGapM,finalAiMps,maxAiBodyMps');
for (const withVelocity of [false, true])
  for (const brake of [false, true])
    for (const kind of ['car', 'bus'])
      for (const kmh of [30, 40, 45, 50, 60, 80, 100]) {
        const way = {
          osmId: 1,
          name: 'test',
          nameEn: '',
          points: [-300, 0, 300, 0],
          width: 3.3,
          highway: 'primary',
          spd: kmh,
          oneway: true,
        };
        const ai = new Traffic([way], mulberry32(3), { ...TRAFFIC, count: 1 });
        ai.cars.push({
          x: -60,
          z: 0,
          y: 0,
          s: 240,
          speed: kmh / 3.6,
          id: 1,
          way: 0,
          dir: 1,
          from: 0,
          lane: 0,
          kind,
          heading: 0,
          cruise: kmh / 3.6,
          pace: 1,
          stuck: 0,
          color: 0,
        });
        const pw = createPhysicsWorld(R),
          car = new Vehicle(pw, 0, 0, 90),
          sync = new TrafficPhysicsSync(pw),
          impact = new ImpactDetector();
        let hits = 0,
          gap = 999,
          maxV = 0;
        const c = ai.cars[0];
        for (let i = 0; i < 600; i++) {
          car.update(
            brake
              ? {
                  ...NO_INPUT,
                  throttle: i < 120 ? 1 : 0,
                  brake: i < 120 ? 0 : car.speed() > 0.65 ? 1 : 0,
                  handbrake: i >= 120 && car.speed() <= 0.65,
                }
              : NO_INPUT,
            FIXED_DT,
          );
          const gone = ai.update(
            FIXED_DT,
            withVelocity
              ? {
                  ...car.position(),
                  velocity: car.body.linvel(),
                  heading: car.heading(),
                  halfExtents: car.params.halfExtents,
                }
              : car.position(),
          );
          sync.sync(ai.cars, gone);
          pw.world.step();
          const v = car.body.linvel();
          if (impact.step(v.x, v.z)) hits++;
          gap = Math.min(car.position().x - c.x - (kind === 'car' ? 2.1 : 5.5) - 1.63, gap);

          maxV = Math.max(maxV, sync.bodies.get(c.id).linvel().x);
        }
        console.log(
          [
            withVelocity,
            brake,
            kind,
            kmh,
            hits,
            car.position().x.toFixed(3),
            c.x.toFixed(3),
            gap.toFixed(3),
            c.speed.toFixed(3),
            maxV.toFixed(3),
          ].join(','),
        );
        const carX = car.position().x;
        pw.world.free();
        assert.equal(hits, 0);
        assert.ok(gap > 0);
        if (!brake) assert.ok(Math.abs(carX) < 0.01);
      }
