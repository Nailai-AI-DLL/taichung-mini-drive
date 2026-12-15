import { PICKUP } from './config/pickup';
import { compatibleDeck, recoveryZone } from './vehicle/recovery';
// 遊戲進入點:載入雲端/本機地圖 → 組裝物理、場景與子系統 → 固定時間步主迴圈。
import * as THREE from 'three';
import R from '@dimforge/rapier3d-compat';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { fetchWorld } from './map/load';
import { playerLane } from './map/player-lane';
import { distToCar } from './traffic/traffic';
import { RoadIndex, RoadNameTracker } from './map/road-index';
import { chassisImpact } from './physics/impact';
import { createPhysicsWorld, FIXED_DT } from './physics/world';
import { WorldSurface } from './world/surface';
import { WorldChunkManager } from './world/chunk-manager';
import { Vehicle, headingOf, NO_INPUT, type DriveInput } from './vehicle/vehicle';
import { Keyboard } from './input/keyboard';
import { ChaseCamera, type Smoothing } from './camera/chase-camera';
import { PoseInterpolator } from './core/pose-interpolator';
import { PerfTracker } from './core/perf-tracker';
import { CarMesh, createRenderer, createScene, followSun, isNight, propLayer, setLook, setNight } from './render/scene';
import { fxFromUrl, PostFx } from './render/post';
import { DriveSound } from './audio/drive-sound';
import { initialQuality, setupPreferences } from './ui/preferences';
import { mapDestinations } from './game/destinations';
import { QUALITY_PRESETS, renderDpr, setShadowQuality, type GraphicsQuality } from './render/quality';
import { createMiniCar } from './render/mini-car';
import { toonifyCar } from './render/car-style';
import { createFpHood } from './render/fp-hood';
import { createHorizonSkirt, createMountains, followMountains, loadSkyline, setMountainsHorizon } from './render/mountains';
import { setCloudsNight } from './render/clouds';
import { FX_NAMES, NIGHT, type FxName } from './config/look';
import { propsModeFromSearch, setPropsMode } from './config/props';
import { furnitureShowFromSearch, setFurnitureShow } from './config/furniture';
import { Hud, postedSpeed } from './ui/hud';
import { Minimap } from './ui/minimap';
import { prepareMapData } from './ui/minimap-core';
import { BigMap, type BigMapPointInfo } from './ui/bigmap';
import type { createTuningPanel } from './debug/tuning-panel';
import { TrafficSignals } from './traffic/signals';
import { TrafficSystem } from './traffic/traffic-system';
import { PickupSession } from './game/pickup-session';

const params = new URLSearchParams(location.search);
const AREA = params.get('area') ?? 'range-a';

const bodyUrl = `${import.meta.env.BASE_URL}models/mini_ai3_body.glb`;

function loadPlayerCar(car: CarMesh, renderer: THREE.WebGLRenderer, onLoaded: () => void) {
  if (params.get('car') === 'gen') {
    car.useModel(createMiniCar(renderer));
    onLoaded();
    return;
  }
  car
    .loadModel(bodyUrl, null)
    .then(() => {
      onLoaded();
      if (params.get('carstyle') !== 'pbr') {
        toonifyCar(car.group);
      } else {
        // 只有寫實材質需要反射環境。預設卡通材質和下載失敗均不建立離屏紋理。
        const pmrem = new THREE.PMREMGenerator(renderer);
        const room = new RoomEnvironment();
        const target = (() => {
          try {
            return pmrem.fromScene(room, 0.04);
          } finally {
            pmrem.dispose();
            room.dispose();
          }
        })();
        let used = false;
        car.group.traverse((o) => {
          const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
          if (m?.isMeshStandardMaterial && !m.envMap) {
            m.envMap = target.texture;
            used = true;
            m.needsUpdate = true;
          }
        });
        if (!used) target.dispose();
      }
    })
    .catch((e) => console.warn('MINI 模型載入失敗,改用方塊車', e));
}

async function boot() {
  setPropsMode(propsModeFromSearch(location.search));
  setFurnitureShow(furnitureShowFromSearch(location.search));
  const status = document.getElementById('status')!;
  const overlay = document.getElementById('overlay')!;
  const hudRoot = document.getElementById('hud')!;

  performance.mark('drive:boot');
  if (params.get('car') !== 'gen') {
    // 與地圖、物理引擎平行取得車模，與 GLTFLoader 的匿名請求共用快取。
    const link = document.createElement('link');
    link.rel = 'preload';
    link.as = 'fetch';
    link.crossOrigin = 'anonymous';
    link.href = bodyUrl;
    document.head.append(link);
  }
  const skylineReady = loadSkyline(AREA);
  const [world] = await Promise.all([
    fetchWorld(AREA, { onStatus: (t) => (status.textContent = t) }),
    R.init(),
  ]);

  performance.mark('drive:world');
  const hasTerrain = !!world.elevation;
  const pw = createPhysicsWorld(R, world.json.meta.bounds, hasTerrain, world.elevation?.range);
  const roadIndex = new RoadIndex(world.roads);
  const surface = new WorldSurface(world, roadIndex, world.elevation);
  const spawn = playerLane(roadIndex, world.json.spawn);
  const spawnY = surface.terrainY(spawn.x, spawn.z);
  const vehicle = new Vehicle(pw, spawn.x, spawn.z, spawn.headingDeg, undefined, spawnY);
  const tracker = new RoadNameTracker(0.5);
  const perf = new PerfTracker();

  const sound = new DriveSound();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) sound.quiet();
  });
  let quality: GraphicsQuality = initialQuality();
  const renderer = createRenderer(document.getElementById('game') as HTMLCanvasElement, quality);
  const world3d = createScene(world.json.meta.bounds, surface.sunkHoles(), hasTerrain, world.elevation);
  const { scene, sun } = world3d;
  const horizonSkirt = createHorizonSkirt();
  scene.add(horizonSkirt);
  let mountains: THREE.Group | null = null;
  let mountainsVisible = true;
  let horizon: string | undefined;
  world3d.onLightChange = (L) => {
    horizon = L.skyHorizon;
    setMountainsHorizon(mountains, horizonSkirt, horizon);
  };
  void skylineReady.then(skyline => {
    if (!skyline) return;
    mountains = createMountains(skyline);
    mountains.visible = mountainsVisible;
    if (horizon) setMountainsHorizon(mountains, horizonSkirt, horizon);
    if (isNight()) setCloudsNight(mountains, NIGHT.mountains);
    scene.add(mountains);
  });

  const signals = new TrafficSignals(roadIndex, world);
  const chunks = new WorldChunkManager(world, scene, pw, perf.work, undefined, signals);
  performance.mark('drive:scene');
  chunks.loadAll(spawn.x, spawn.z);
  performance.mark('drive:chunks');

  const car = new CarMesh(vehicle.params);
  scene.add(car.group);
  let carModelLoaded = false;
  loadPlayerCar(car, renderer, () => (carModelLoaded = true));

  const cam = new ChaseCamera(window.innerWidth / window.innerHeight, (x, z) => surface.terrainY(x, z), pw);
  const fpHood = createFpHood();
  scene.add(fpHood);

  const hud = new Hud(hudRoot);
  const mapData = prepareMapData(world.json, world.roads);
  const minimap = new Minimap(mapData);
  hudRoot.append(minimap.el);
  const bigMap = new BigMap(mapData, world.json.meta.bounds);
  document.body.append(bigMap.el);
  let minimapMaxRedrawMs = 0;

  const keyboard = new Keyboard();
  let panel: Promise<ReturnType<typeof createTuningPanel>> | undefined;

  const trafficSys = new TrafficSystem(
    world.roads,
    scene,
    pw,
    params.get('traffic') !== 'off',
    hasTerrain ? (x, z) => surface.terrainY(x, z) : undefined,
    signals,
  );
  const setTrafficEnabled = (on: boolean, notify = false) => {
    trafficSys.setEnabled(on);
    hud.setTrafficEnabled(trafficSys.enabled);
    if (notify) hud.showToast(trafficSys.enabled ? '街道車輛：開啟' : '街道車輛：已清空');
  };
  hud.setTrafficEnabled(trafficSys.enabled);
  hud.onTrafficToggle = () => setTrafficEnabled(!trafficSys.enabled, true);
  const pickupSys = new PickupSession(surface, scene, hudRoot, hud, minimap, bigMap, params.get('mode') !== 'free');

  let paused = false;
  let backToTitle = () => {};
  let started = false;
  let showFps = params.has('fps');
  let autoInput: DriveInput | null = null;
  let inspectView: { x: number; y: number; z: number; lx: number; lz: number; ly?: number } | null = null;

  const pose = new PoseInterpolator();
  // 長途驗收才開啟，每個固定步都量測，避免低幀率時漏掉短暫騰空與車身碰撞。
  const newProbe = () => ({ steps: 0, relocations: 0, impacts: 0, maxDeltaV: 0, airborne: 0, maxAirborne: 0 });
  let driveProbe: ReturnType<typeof newProbe> | undefined;
  const teleport = (x: number, z: number, headingDeg: number, surfaceY?: number) => {
    if (driveProbe) driveProbe.relocations++;
    const y = surfaceY ?? surface.landingY(x, z);
    const isElevated = y > surface.terrainY(x, z) + 0.1;
    if (isElevated || hasTerrain) chunks.prepareLanding(x, z);
    vehicle.reset(x, z, headingDeg, y);
    sound.quiet();
    if (recoveryZone(world.json.meta.bounds, x, z) === 'safe' && Number.isFinite(headingDeg) && Number.isFinite(y) && y >= surface.terrainY(x, z) - 0.5) {
      safe = { x, z, heading: headingDeg, y };
    }
    pickupSys.resetImpact();
    pose.snap(vehicle.position(), vehicle.body.rotation());
    cam.snap();
  };
  pose.snap(vehicle.position(), vehicle.body.rotation());

  const resetToRoad = () => {
    const vp = vehicle.position();
    // 車身中心與輪胎接觸面不同高。使用接地點或靜態支撐面，空中則回到最近的穩定位置。
    const support = vehicle.supportY();
    const from = support === undefined ? safe : { x: vp.x, y: support, z: vp.z };
    const snap = surface.snapToRoad({ x: from.x, y: from.y - surface.terrainY(from.x, from.z), z: from.z }, vehicle.heading());
    if (snap.onRoad && !compatibleDeck(from.y - surface.terrainY(from.x, from.z),
        snap.y - surface.terrainY(snap.x, snap.z), PICKUP.arriveHeight)) {
      teleport(safe.x, safe.z, safe.heading, safe.y);
      hud.showToast('回到最近穩定位置');
      return;
    }
    const lane = snap.onRoad && Math.abs(snap.y - surface.terrainY(snap.x, snap.z)) < 0.05
      ? playerLane(roadIndex, snap, (x,z) => !trafficSys.cars.some(c => Math.abs((c.y ?? 0) - snap.y) < 3.5 && distToCar(c,x,z) < 3))
      : snap;
    teleport(lane.x, lane.z, lane.headingDeg, lane === snap ? snap.y : surface.terrainY(lane.x, lane.z));
    if (snap.onRoad) hud.showToast('回到路面');
  };

  // 大地圖快速移動:將點擊／懸停座標吸附到最近可駕駛路面,並預載目標區域後再整車瞬移
  const travelRadius = 350;
  let pendingTravel: { x: number; z: number; headingDeg: number; surfaceY: number; label: string; startedAt: number } | null = null;
  const cancelFastTravel = () => {
    if (!pendingTravel) return;
    // 保留原地視野，解除保留後按原地位置卸載遠端，恢復物理前先補齊異動格。
    const origin = vehicle.position();
    chunks.retainOrigin(null);
    chunks.prepareLanding(origin.x, origin.z);
    pendingTravel = null;
    bigMap.setLoading(null);
  };
  const { highwayShortcuts, describePoint } = mapDestinations(world, roadIndex);
  bigMap.setShortcuts(highwayShortcuts);
  bigMap.describePoint = describePoint;
  const finishFastTravel = (t: NonNullable<typeof pendingTravel>) => {
    chunks.retainOrigin(null);
    pendingTravel = null;
    bigMap.setLoading(null);
    toggleMap(false);
    teleport(t.x, t.z, t.headingDeg, t.surfaceY);
    hud.showToast(t.label ? `已抵達：${t.label}` : '已快速移動');
  };
  const startFastTravel = (info: BigMapPointInfo) => {
    const snap = surface.snapToRoad({ x: info.x, y: info.elevY ?? 0, z: info.z }, [0, -1]);
    if (!snap.onRoad || snap.x < minX || snap.x >= maxX || snap.z < minZ || snap.z >= maxZ) {
      hud.showToast('附近沒有可抵達的路面');
      return;
    }
    const travel = {
      x: snap.x,
      z: snap.z,
      headingDeg: info.headingDeg ?? snap.headingDeg,
      surfaceY: snap.y,
      label: info.label,
      startedAt: performance.now(),
    };
    if (chunks.isAreaReady(travel.x, travel.z, travelRadius)) {
      finishFastTravel(travel);
      return;
    }
    const origin = vehicle.position();
    chunks.retainOrigin({ x: origin.x, z: origin.z }, true);
    pendingTravel = travel;
    bigMap.setLoading({ x: travel.x, z: travel.z, label: travel.label });
  };
  bigMap.onFastTravel = startFastTravel;

  renderer.info.autoReset = false;
  const post = new PostFx(renderer, scene, cam.camera);
  const setFx = (fx: Partial<Record<FxName, boolean>>) => {
    post.setFx(fx);
    if (fx.light !== undefined) setLook(world3d, fx.light);
    if (fx.clouds !== undefined) world3d.clouds.visible = fx.clouds;
    if (fx.mountains !== undefined) {
      mountainsVisible = fx.mountains;
      if (mountains) mountains.visible = mountainsVisible;
    }
  };
  const fxOverrides = fxFromUrl(location.search, FX_NAMES);
  const setQuality = (next: GraphicsQuality) => {
    quality = next;
    const dpr = renderDpr(quality, window.devicePixelRatio, window.innerWidth, window.innerHeight);
    if (renderer.getPixelRatio() !== dpr) {
      renderer.setPixelRatio(dpr);
      post.setSize(window.innerWidth, window.innerHeight);
    }
    setShadowQuality(sun, quality);
    setFx({ ...QUALITY_PRESETS[quality].fx, ...fxOverrides });
  };
  setQuality(quality);
  const enableSound = setupPreferences(overlay, setQuality, on => sound.setEnabled(on), value => trafficSys.setDensity(value));

  const setNightMode = (on: boolean) => {
    setNight(world3d, on);
    post.setNight(on);
    setCloudsNight(world3d.clouds, on ? NIGHT.clouds : 1);
    if (mountains) setCloudsNight(mountains, on ? NIGHT.mountains : 1);
    car.setHeadlights(on);
    trafficSys.setNight(on);
  };
  if (params.get('night') === '1') setNightMode(true);

  // 預先編譯隱藏物件(慈慈、光柱)的著色器,避免首次出現時卡頓
  {
    const hidden = pickupSys.hiddenObjects().filter((o) => !o.visible);
    for (const o of hidden) o.visible = true;
    propLayer()?.updateView(cam.camera, sun);
    renderer.compile(scene, cam.camera);
    for (const o of hidden) o.visible = false;
  }

  performance.mark('drive:compiled');
  const canvas = document.getElementById('game')!;
  const showOverlay = (visible: boolean) => {
    keyboard.release();
    overlay.inert = !visible;
    hudRoot.inert = visible;
    overlay.classList.toggle('hidden', !visible);
    if (visible) {
      sound.quiet();
      overlay.querySelector<HTMLElement>(started ? '[data-action="pause"]' : '[data-play="free"]')?.focus();
    } else canvas.focus({ preventScroll: true });
  };
  const toggleMap = (on: boolean) => {
    if (!on) cancelFastTravel();
    keyboard.release();
    bigMap.setOpen(on);
    hudRoot.inert = on || !started || paused;
    if (on) sound.quiet();
    else if (!overlay.inert) return;
    else canvas.focus({ preventScroll: true });
  };
  const onAction = (a: string) => {
    if (a === 'horn' && started && !paused && !bigMap.open) sound.horn();
    if (a === 'reset' && started && !bigMap.open) {
      resetToRoad();
      pickupSys.onPlayerReset(started);
    }
    if (a === 'camera') {
      cam.next();
      hud.showToast(`視角:${cam.modeName}`);
    }
    if (a === 'pause' && bigMap.open) {
      toggleMap(false);
      return;
    }
    if (a === 'pause' && started) {
      paused = !paused;
      overlay.dataset.mode = 'pause';
      showOverlay(paused);
    }
    if (a === 'title' && started) backToTitle();
    if (a === 'map' && started) {
      if (paused) onAction('pause');
      toggleMap(!bigMap.open);
    }
    if (a === 'night') setNightMode(!isNight());
    if (a === 'traffic') setTrafficEnabled(!trafficSys.enabled, true);
    if (a === 'debug') {
      panel ??= import('./debug/tuning-panel').then(m => m.createTuningPanel(vehicle));
      void panel.then(gui => {
        gui._hidden ? gui.show() : gui.hide();
        showFps = !gui._hidden || showFps;
      }).catch(() => {
        panel = undefined;
        hud.showToast('調參面板載入失敗，請重試');
      });
    }
  };
  keyboard.onAction(onAction);
  for (const b of overlay.querySelectorAll<HTMLButtonElement>('.pause-menu button')) {
    b.addEventListener('click', () => {
      const a = b.dataset.action!;
      if (paused) onAction('pause');
      if (a !== 'pause') onAction(a);
    });
  }

  // 開始畫面兩顆按鈕選玩法(decisions/0056):自由探索可用大地圖快速移動;接送慈慈不能快速移動
  type PlayMode = 'free' | 'pickup';
  const defaultMode: PlayMode = params.get('mode') === 'free' ? 'free' : 'pickup';
  const modeButtons = overlay.querySelectorAll<HTMLButtonElement>('.mode-buttons button');
  const start = (mode: PlayMode = defaultMode) => {
    if (started) return;
    started = true;
    enableSound();
    showOverlay(false);
    overlay.dataset.mode = 'pause';
    bigMap.setTravelEnabled(mode === 'free');
    const p = vehicle.position();
    pickupSys.start({ x: p.x, z: p.z, surfaceY: vehicle.supportY() ?? safe.y }, mode === 'pickup');
    // 保留自由探索的位置，只有目前路層找不到可達訂單時才改由惠來路出發。
    if (mode === 'pickup' && !pickupSys.game.target) {
      teleport(spawn.x, spawn.z, spawn.headingDeg, spawnY);
      pickupSys.start({ x: spawn.x, z: spawn.z, surfaceY: spawnY }, true);
      hud.showToast('附近沒有可達的接送點，已回到起點接單');
      return;
    }
    hud.showToast(mode === 'free' ? '自由探索:按 M 開地圖可快速移動' : '接送慈慈:跟著箭頭去接她');
  };
  for (const b of modeButtons) {
    b.disabled = false;
    b.addEventListener('click', () => start(b.dataset.play as PlayMode));
  }
  // 暫停選單「回到標題」:結束目前玩法，車子停在原地附近的路面，重新選玩法
  backToTitle = () => {
    cancelFastTravel();
    toggleMap(false);
    pickupSys.stop();
    trafficSys.reset();
    autoInput = null;
    resetToRoad();
    paused = false;
    started = false;
    overlay.dataset.mode = 'title';
    showOverlay(true);
  };
  const onTitleKey = (e: KeyboardEvent) => {
    if (started || (e.target as HTMLElement)?.closest?.('.drive-settings')) return;
    if (e.key === '1') start('free');
    if (e.key === '2') start('pickup');
  };
  window.addEventListener('keydown', onTitleKey);
  status.textContent = '選擇玩法';

  window.addEventListener('resize', () => {
    const dpr = renderDpr(quality, window.devicePixelRatio, window.innerWidth, window.innerHeight);
    if (renderer.getPixelRatio() !== dpr) renderer.setPixelRatio(dpr);
    renderer.setSize(window.innerWidth, window.innerHeight);
    post.setSize(window.innerWidth, window.innerHeight);
    cam.camera.aspect = window.innerWidth / window.innerHeight;
    cam.camera.updateProjectionMatrix();
    bigMap.relayout();
  });

  const [minX, minZ, maxX, maxZ] = world.json.meta.bounds;
  let safe = { x: spawn.x, z: spawn.z, heading: spawn.headingDeg, y: spawnY };
  const checkPosition = () => {
    const { x, y, z } = vehicle.position();
    const zone = recoveryZone(world.json.meta.bounds, x, z);
    if (zone === 'outside' || !Number.isFinite(y) || (hasTerrain && y < surface.terrainY(x, z) - 4)) {
      teleport(safe.x, safe.z, safe.heading, safe.y);
      return;
    }
    if (zone !== 'safe' || vehicle.upY() < 0.9) return;
    const height = vehicle.contactY(4);
    const heading = vehicle.headingDeg();
    if (height === undefined || !Number.isFinite(height) || !Number.isFinite(heading)) return;
    safe = { x, z, heading, y: height };
    vehicle.rememberSupport(x, z, height);
  };

  const readImpact = () => chassisImpact(pw.world, vehicle.body, trafficSys.physics.bodies);
  let acc = 0;
  const carPos = new THREE.Vector3();
  const fwd = new THREE.Vector2();

  const loop = (now: number) => {
    const dt = perf.beginFrame(now);

    const tPhys = performance.now();
    const driving = started && !paused && !bigMap.open;
    const input = driving ? autoInput ?? keyboard.read() : NO_INPUT;
    if (driving) {
      acc += dt;
      let steps = 0;
      if (sound.active && !document.hidden) {
        const velocity = vehicle.body.linvel();
        const [fx, fz] = vehicle.heading();
        sound.drive(vehicle.speedKmh(), input.throttle, input.handbrake, pickupSys.enabled ? pickupSys.game.phase : '',
          input.brake, -velocity.x * fz + velocity.z * fx, vehicle.contactY() !== undefined);
      }
      while (acc >= FIXED_DT && steps < 5) {
        const autoRight = vehicle.autoRightCount;
        vehicle.update(input, FIXED_DT);
        const vp = vehicle.position();
        trafficSys.stepPhysics(FIXED_DT, inspectView ? { x: inspectView.lx, z: inspectView.lz } : {
          x: vp.x, y: vp.y, z: vp.z, velocity: vehicle.body.linvel(), heading: vehicle.heading(), halfExtents: vehicle.params.halfExtents,
        });
        pw.world.step();
        if (driveProbe) {
          driveProbe.steps++;
          driveProbe.airborne = vehicle.contactY(1) === undefined ? driveProbe.airborne + 1 : 0;
          driveProbe.maxAirborne = Math.max(driveProbe.airborne, driveProbe.maxAirborne);
          const hit = readImpact();
          if (hit) {
            driveProbe.impacts++;
            driveProbe.maxDeltaV = Math.max(driveProbe.maxDeltaV, hit.deltaV);
          }
        }
        checkPosition();
        if (vehicle.autoRightCount !== autoRight) {
          pose.snap(vehicle.position(), vehicle.body.rotation());
          pickupSys.resetImpact();
          cam.snap();
        } else {
          pose.push(vehicle.position(), vehicle.body.rotation());
        }
        const impact = pickupSys.stepPhysics(FIXED_DT, vehicle.position(), vehicle.body.linvel(), vehicle.speedKmh(), readImpact, vehicle);
        if (impact && !document.hidden) sound.impact(impact.deltaV, impact.kind);
        acc -= FIXED_DT;
        steps++;
      }
      if (steps === 5) acc = 0;
    }
    perf.work.physics = performance.now() - tPhys;

    // 預載只建目的地圈內的完整碰撞，避免遠景排在近處傢俱之前。
    // 在取樣車身與鏡頭前完成切換，避免原地格子卸載後還畫一幀原地。
    const travel = pendingTravel;
    if (travel) {
      chunks.update(travel.x, travel.z, 24, travelRadius);
      if (chunks.isAreaReady(travel.x, travel.z, travelRadius)) {
        finishFastTravel(travel);
      } else if (performance.now() - travel.startedAt > 15000) {
        cancelFastTravel();
        hud.showToast('目的地載入逾時，已留在原地');
      }
    }

    const { position: p, rotation: q } = pose.sample(acc / FIXED_DT);
    const [hx, hz] = headingOf(q);
    carPos.copy(p);
    fwd.set(hx, hz);
    car.sync(p, q, [0, 1, 2, 3].map((i) => vehicle.wheelState(i)));
    pickupSys.syncRender(dt, p, hx, hz);

    cam.update(dt, carPos, fwd, vehicle.speedKmh(), q);
    fpHood.visible = cam.isFirstPerson && !inspectView;
    car.setFirstPerson(fpHood.visible);
    if (fpHood.visible) {
      cam.placeHood(fpHood);
    }

    if (inspectView) {
      const v = inspectView;
      cam.camera.position.set(v.x, v.y, v.z);
      cam.camera.lookAt(v.lx, v.ly ?? surface.terrainY(v.lx, v.lz), v.lz);
      followSun(sun, v.lx, v.lz, v.ly ?? surface.terrainY(v.lx, v.lz));
      chunks.update(v.lx, v.lz);
    } else {
      followSun(sun, p.x, p.z, p.y);
      if (!travel) chunks.update(p.x, p.z);
    }
    // 分區燈面合併後才同步，避免剛載入的一幀誤顯預設全紅。
    trafficSys.syncRender();
    chunks.setMrtOverheadHidden(cam.isTopDown() && !inspectView, p.x, p.z);

    const hit = roadIndex.current(p.x, p.z, hx, hz, p.y - surface.terrainY(p.x, p.z));
    if (tracker.update(hit?.way.name ?? '', dt)) hud.setRoadName(tracker.shown);
    hud.setSpeed(vehicle.speedKmh(), input, postedSpeed(hit, tracker.shown));

    const redraws = minimap.redraws;
    const tMap = performance.now();
    minimap.update(p.x, p.z, hx, hz, perf.work.build > 2);
    bigMap.update(p.x, p.z, hx, hz);
    perf.work.minimap = performance.now() - tMap;
    if (minimap.redraws !== redraws) minimapMaxRedrawMs = Math.max(minimapMaxRedrawMs, minimap.redrawMs);
    hud.setFps(perf.fps, showFps);

    const tRender = performance.now();
    renderer.info.reset();
    followMountains(horizonSkirt, cam.camera);
    if (mountains) followMountains(mountains, cam.camera);
    propLayer()?.updateView(cam.camera, sun);
    post.render();
    if (perf.frames === 1) performance.mark('drive:first-render');
    perf.work.render = performance.now() - tRender;
    perf.endFrame();
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);

  // 自動測試掛勾(tests/e2e 與 tools/shots 使用)
  (window as unknown as { __game: unknown }).__game = {
    start,
    setInput: (i: DriveInput | null) => (autoInput = i),
    monitorDrive: (enabled: boolean) => { driveProbe = enabled ? newProbe() : undefined; },
    driveSample: () => {
      const { x, y, z } = vehicle.position();
      return { x, y, z, speedKmh: vehicle.speedKmh(), headingDeg: vehicle.headingDeg(), autoRight: vehicle.autoRightCount,
        stats: driveProbe && { ...driveProbe } };
    },
    driveArea: () => {
      const { x, z } = vehicle.position();
      return { ready: chunks.isAreaReady(x, z, 25), tiles: [...(world.tiles?.loaded ?? [])] };
    },
    reset: resetToRoad,
    teleport,
    setCamera: (i: number) => cam.setMode(i),
    setFx,
    setQuality,
    setNight: setNightMode,
    setCameraSmoothing: (s: Smoothing) => cam.setSmoothing(s),
    inspect: (v: typeof inspectView) => {
      if (pendingTravel) return;
      const p = vehicle.position();
      chunks.retainOrigin(v ? { x: p.x, z: p.z } : null);
      inspectView = v;
    },
    perf: () => perf.reportWorst(),
    setBigMap: toggleMap,
    trafficSignals: () => signals.snapshot(),
    trafficCars: () => trafficSys.cars.map((c) => ({ id: c.id, speed: c.speed, waitingSignal: !!c.waitingSignal, x: c.x, y: c.y ?? 0, z: c.z, heading: c.heading, kind: c.kind, color: c.color })),
    setMinimapLabels: (on: boolean) => (minimap.showLabels = on),
    state: () => {
      const p = vehicle.position();
      return {
        x: p.x,
        y: p.y,
        z: p.z,
        speedKmh: vehicle.speedKmh(),
        headingDeg: vehicle.headingDeg(),
        roadName: tracker.shown,
        frames: perf.frames,
        fps: perf.fps,
        avgFps: perf.avgFps(),
        p1LowFps: perf.p1LowFps(),
        p95FrameMs: perf.p95FrameMs(),
        quality,
        dpr: renderer.getPixelRatio(),
        shadowSize: sun.shadow.mapSize.x,
        shadowAutoUpdate: sun.shadow.autoUpdate,
        gtao: post.isOn('gtao'),
        bloom: post.isOn('bloom'),
        headlightIntensity: car.group.visible && car.headlight.visible ? car.headlight.intensity : 0,
        firstPerson: fpHood.visible,
        drawCalls: renderer.info.render.calls,
        geometries: renderer.info.memory.geometries,
        textures: renderer.info.memory.textures,
        triangles: renderer.info.render.triangles,
        autoRight: vehicle.autoRightCount,
        carModelLoaded,
        area: AREA,
        trafficCars: trafficSys.cars.length,
        trafficTarget: trafficSys.traffic.cfg.count,
        trafficBodies: trafficSys.physics.bodies.size,
        pickup: pickupSys.state(),
        chunksLoaded: chunks.loadedCount,
        chunksTotal: chunks.totalCount,
        chunkMaxMs: chunks.maxChunkMs,
        tilesLoaded: chunks.tilesLoaded,
        tilesTotal: chunks.tilesTotal,
        cameraSmoothing: cam.smoothing,
        cameraPos: cam.camera.position.toArray(),
        minimapMode: minimap.mode,
        bigMapOpen: bigMap.open,
        paused,
        travelling: pendingTravel !== null,
        skylinesLoaded: mountains !== null,
        minimapRedraws: minimap.redraws,
        propCounts: propLayer()?.counts() ?? [],
        minimapMaxRedrawMs,
        maxFrameMs: perf.consumeMaxFrameMs(),
      };
    },
  };
}

boot().catch((e) => {
  console.error(e);
  const s = document.getElementById('status');
  if (s) s.textContent = `載入失敗:${e instanceof Error ? e.message : e}`;
});
