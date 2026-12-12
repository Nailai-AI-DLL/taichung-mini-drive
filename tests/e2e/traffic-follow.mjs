import { resolve } from 'node:path';
const { TRAFFIC } = await import(resolve(process.argv[2], 'src/config/traffic.ts'));
const { Traffic: Before } = await import(resolve(process.argv[2], 'src/traffic/traffic.ts'));
const { Traffic: After } = await import(resolve(process.argv[3], 'src/traffic/traffic.ts'));
function pair(T, angle, v, w, kind1, kind2, rev, layer = 0) {
  const t = new T(
    [0, angle].map((q, i) => ({
      osmId: i + 1,
      oneway: true,
      highway: 'primary',
      width: 3.3,
      points: [-600 * Math.cos(q), -600 * Math.sin(q), 600 * Math.cos(q), 600 * Math.sin(q)],
      elev: [i * layer, i * layer],
    })),
    () => 0,
    { ...TRAFFIC, count: 0, despawn: 999 },
  );
  const [a, b] = [v, w].map((kmh, i) => {
    let heading = i ? angle : 0,
      speed = kmh / 3.6,
      kind = i ? kind2 : kind1;
    const c = {
      id: i + 1,
      dir: 1,
      from: 0,
      way: i,
      kind,
      lane: 0,
      s: 600 - speed * 3,
      speed,
      cruise: speed,
      pace: 1,
      heading,
      color: 0,
      stuck: 0,
    };
    Object.assign(c, t.target(c));
    return c;
  });
  t.cars.push(...(rev ? [b, a] : [a, b]));
  let min = Infinity,
    low = Infinity,
    wait = 0;
  for (let k = 0; k < 600; k++) {
    t.update(1 / 60, { x: 0, z: 400 });
    const dx = a.x - b.x,
      dz = a.z - b.z;
    let sep = -Infinity;
    for (const h of [a.heading, b.heading, a.heading + Math.PI / 2, b.heading + Math.PI / 2]) {
      let d = Math.abs(dx * Math.cos(h) + dz * Math.sin(h));
      for (const c of [a, b]) {
        const sz = c.kind === 'bus' ? TRAFFIC.bus.size : TRAFFIC.body;
        d -= (Math.abs(Math.cos(c.heading - h)) * sz[0]) / 2 + (Math.abs(Math.sin(c.heading - h)) * sz[2]) / 2;
      }
      sep = Math.max(sep, d);
    }
    if (t.cars.length === 2) min = Math.min(min, sep);
    low = Math.min(low, a.speed, b.speed);
    wait += a.speed < 0.3 || b.speed < 0.3 ? 1 : 0;
  }
  return {
    min,
    low,
    gone: 2 - t.cars.length,
    through: t.cars.length === 2 && a.s > 608 && b.s > 608,
    wait,
    a: a.s,
    b: b.s,
  };
}
function queue(T, rev) {
  const t = new T([{ osmId: 1, oneway: true, highway: 'primary', width: 3.3, points: [-600, 0, 600, 0] }], () => 0, {
    ...TRAFFIC,
    count: 0,
    despawn: 999,
  });
  for (let i = 0; i < 6; i++)
    t.cars.push({
      id: i + 1,
      dir: 1,
      from: 0,
      way: 0,
      kind: i % 2 ? 'car' : 'bus',
      lane: 0,
      x: -40 - i * 21,
      y: 0,
      z: 0,
      s: 560 - i * 21,
      speed: 16,
      cruise: 16,
      pace: 1,
      heading: 0,
      color: 0,
      stuck: 0,
    });
  const cars = [...t.cars];
  if (rev) t.cars.reverse();
  let min = Infinity,
    frozen = 0;
  for (let k = 0; k < 1500; k++) {
    t.update(1 / 60, { x: 0, z: k < 960 ? 0 : 60 });
    for (let j = 1; j < t.cars.length; j++) {
      const x = t.cars[j],
        y = t.cars[j - 1];
      min = Math.min(min, Math.abs(y.x - x.x) - (x.kind === 'bus' ? 5.5 : 2.1) - (y.kind === 'bus' ? 5.5 : 2.1));
    }
    if (k === 959) frozen = t.cars.filter((c) => c.speed < 0.3).length;
  }
  return { min, gone: 6 - t.cars.length, frozen, endX: cars.map((c) => +c.x.toFixed(3)) };
}
const output = {
  conditions: {
    hz: 60,
    spawn: 0,
    crossing:
      'two oneway trajectories, simultaneous nominal arrival in 3s, 10s run, crossing angles 45 to 135 by 15 degrees, every car/bus pairing, starts at 30,50,80,100 km/h independently, repeat in reverse array order. Negative four-axis separation indicates overlap. Through means both still present and both path cursors over 8m past center. orderChanges uses 0.1mm final cursor tolerance.',
    queue:
      'six cars 21m apart, bus/car alternating, 16m/s, player parked 40m ahead 16s then away for 9s. frozen means stopped at 16s.',
    follow:
      'two cars, initial center gap 35m, lead at 10m/s, 10s simulation, acceleration sign changes exclude per-step speed changes below 0.0001m/s.',
  },
};
for (const T of [Before, After]) {
  let result = { queue: [queue(T, false), queue(T, true)], pairs: {} };
  for (const degree of [45, 60, 75, 90, 105, 120, 135]) {
    const cases = [];
    let err = 0;
    for (const v of [30, 50, 80, 100])
      for (const w of [30, 50, 80, 100])
        for (const i of ['car', 'bus'])
          for (const j of ['car', 'bus']) {
            const params = [T, (degree * Math.PI) / 180, v, w, i, j];
            let r = pair(...params, false),
              s = pair(...params, true);
            if (Math.abs(r.a - s.a) + Math.abs(r.b - s.b) > 0.0001) err++;
            cases.push({ v, w, i, j, ...r });
          }
    result.pairs[degree] = {
      n: cases.length,
      overlap: cases.filter((c) => c.min < 0).length,
      through: cases.filter((c) => c.through).length,
      gone: cases.filter((c) => c.gone).length,
      orderChanges: err,
      min: Math.min(...cases.map((c) => c.min)),
    };
  }
  result.follow = [];
  for (const fast of [15, 20, 25, 30]) {
    const t = new T([{ osmId: 1, oneway: true, highway: 'primary', width: 3.3, points: [-600, 0, 600, 0] }], () => 0, {
      ...TRAFFIC,
      count: 0,
      despawn: 999,
    });
    const [a, b] = [10, fast].map((v, i) => ({
      id: i + 1,
      dir: 1,
      from: 0,
      way: 0,
      kind: 'car',
      lane: 0,
      x: -40 - i * 35,
      y: 0,
      z: 0,
      s: 560 - i * 35,
      speed: v,
      cruise: v,
      pace: 1,
      heading: 0,
      color: 0,
      stuck: 0,
    }));
    t.cars.push(a, b);
    let min = Infinity,
      low = Infinity,
      changes = 0,
      last = 0,
      total = 0;
    for (let k = 0; k < 600; k++) {
      const speed = b.speed;
      t.update(1 / 60, { x: 0, z: 120 });
      min = Math.min(min, a.x - b.x - 4.2);
      low = Math.min(low, b.speed);
      let delta = b.speed - speed;
      if (Math.abs(delta) > 0.0001) {
        total += Math.abs(delta);
        if (delta * last < 0) changes++;
        last = delta;
      }
    }
    result.follow.push({ v: fast, min, low, changes, total, end: b.speed });
  }

  output[T === Before ? 'before' : 'after'] = result;
}
console.log(JSON.stringify(output, (_, x) => (typeof x === 'number' ? +x.toFixed(5) : x), 2));
