// 鏡頭:追尾 / 近距追尾 / 第一人稱 / 高空俯視(C 鍵切換)。
// 車速不影響構圖(Cooper 2026-11-15,decisions/0037:「加速後視角會稍微拉遠…把這效果取消」):
// FOV 固定 60°,鏡頭到車的距離不隨車速變。
// 第一人稱(Cooper 2026-11-12,decisions/0017):左駕，眼睛與引擎蓋共用平滑後的高度及俯仰角。
// 平滑方式有兩種,預設 body(2026-10-24 Cooper 試開後選定,見 docs/decisions/0009 S1);world 保留給測試對照:
// - world:在世界座標裡 lerp。車子越快,鏡頭落後越多(約 車速 / stiffness),
//   幀時間不均時落後量跟著跳,鏡頭會前後湧動。
// - body:在「相對車子的位移」上 lerp(參考 mrdoob/slop-newyork js/cameras.js 的做法,自行改寫)。
//   直線等速時位移不變,鏡頭穩定;轉彎、換視角仍有緩動。
//   (0037 以前會依車速額外往後拉 車速 / stiffness 來對齊 world 的落後量,這就是「加速後拉遠」;已取消。
//    反過來讓 world 往前補 車速 / stiffness,兩種方式的構圖仍一致,都不隨車速變)
import * as THREE from 'three';
import type { PhysicsWorld } from '../physics/world';

const clamp = THREE.MathUtils.clamp;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const identity = { x: 0, y: 0, z: 0, w: 1 };

// 在前後兩幀之間線性變化的輸入上積分一階低通，減少不同幀率下的半幀相位差。
function follow(value: number, previous: number, current: number, step: number) {
  if (step <= 0) return value;
  const k = -Math.expm1(-step);
  return value + k * (previous - value) + (1 - k / step) * (current - previous);
}

function orbit(offset: THREE.Vector3, yaw: number, delta: number, radius: number, height: number, step: number) {
  const angle = Math.atan2(offset.z, offset.x);
  const last = angle + wrap(yaw - delta - angle);
  const next = follow(angle, last, last + delta, step);
  const k = -Math.expm1(-step);
  const r = THREE.MathUtils.lerp(Math.hypot(offset.x, offset.z), radius, k);
  offset.set(Math.cos(next) * r, THREE.MathUtils.lerp(offset.y, height, k), Math.sin(next) * r);
}

export const FOV = 60;

interface Mode {
  name: string;
  back: number;
  up: number;
  look: number; // 看向車頭前方幾公尺
  stiffness: number;
  /** 第一人稱:back / up 改當「眼睛相對車體中心」的前後 / 高度,side 是左右(負 = 左) */
  firstPerson?: { side: number };
}

/** 第一人稱眼睛位置(車體中心座標;車體中心離地 0.80 m,0.36 → 眼睛離地約 1.16 m) */
const EYE = { forward: -0.15, up: 0.36, side: -0.36, look: 25 };

const MODES: Mode[] = [
  { name: '追尾', back: 7.5, up: 3.2, look: 4, stiffness: 5 },
  { name: '近距追尾', back: 4.8, up: 1.9, look: 6, stiffness: 7 },
  { name: '第一人稱', back: -EYE.forward, up: EYE.up, look: EYE.look, stiffness: 12, firstPerson: { side: EYE.side } },
  { name: '高空俯視', back: 28, up: 60, look: 2, stiffness: 3 },
];

export type Smoothing = 'world' | 'body';

export class ChaseCamera {
  readonly camera: THREE.PerspectiveCamera;
  smoothing: Smoothing = 'body';
  private mode = 0;
  isTopDown() {
    return this.mode === 3;
  }
  private pos = new THREE.Vector3();
  private target = new THREE.Vector3();
  private initialized = false;
  // body 模式的狀態
  private offset = new THREE.Vector3();
  private lookOffset = new THREE.Vector3();
  private baseY = 0;
  private speed = 0; // 平滑後的車速(m/s)
  private anchored = false;
  private lastCar = new THREE.Vector3();
  private yaw = 0;
  private pitch = 0;
  private lastPitch = 0;
  private hoodRotation = new THREE.Quaternion();
  private hoodAngles = new THREE.Euler();
  private pivot = new THREE.Vector3();
  private delta = new THREE.Vector3();
  private arm = 1;
  private readonly probe;

  constructor(aspect: number, private readonly terrainY: (x: number, z: number) => number = () => 0,
    private readonly physics?: PhysicsWorld) {
    this.camera = new THREE.PerspectiveCamera(FOV, aspect, 0.3, 1500);
    this.probe = physics && new physics.R.Ball(0.4);
  }

  get modeName() {
    return MODES[this.mode].name;
  }

  /** 第一人稱只顯示獨立引擎蓋，保留車燈照明 */
  get isFirstPerson() {
    return !!MODES[this.mode].firstPerson;
  }

  next() {
    const fromEye = this.isFirstPerson;
    this.mode = (this.mode + 1) % MODES.length;
    if (fromEye || this.isFirstPerson) this.snap();
  }

  setMode(i: number) {
    this.mode = ((i % MODES.length) + MODES.length) % MODES.length;
    this.snap();
  }

  /** 切換平滑方式;從目前鏡頭位置接續,不跳動 */
  setSmoothing(s: Smoothing) {
    this.smoothing = s;
    this.anchored = false;
  }

  snap() {
    this.initialized = false;
    this.arm = 1;
  }

  placeHood(hood: THREE.Object3D) {
    hood.position.set(this.lastCar.x, this.baseY, this.lastCar.z);
    hood.quaternion.copy(this.hoodRotation);
  }

  // 由車頂往預定鏡位掃球，保留近裁切面空間。遇牆立即縮短，離牆後再緩慢拉回。
  // 只改最終輸出，不讓碰撞結果回灌到平滑的追尾軌道。
  private avoidObstacles(car: THREE.Vector3, dt: number) {
    if (!this.physics || !this.probe || this.isTopDown()) return;
    const { R, world } = this.physics;
    this.pivot.set(car.x, car.y + 0.95, car.z);
    this.delta.subVectors(this.pos, this.pivot);
    const hit = world.castShape(this.pivot, identity, this.delta, this.probe, 0, 1, true,
      R.QueryFilterFlags.ONLY_FIXED | R.QueryFilterFlags.EXCLUDE_SENSORS);
    this.arm = Math.min(hit ? clamp(hit.time_of_impact, 0, 1) : 1, 1 - (1 - this.arm) * Math.exp(-6 * dt));
    this.camera.position.lerpVectors(this.pivot, this.pos, this.arm);
  }

  /** carPos:車體位置;forward:水平車頭方向;speedKmh:車速 */
  update(dt: number, carPos: THREE.Vector3, forward: THREE.Vector2, speedKmh: number, q?: THREE.Quaternion) {
    const m = MODES[this.mode];
    const step = m.stiffness * dt;
    const k = -Math.expm1(-step);
    const kLook = -Math.expm1(-2 * step);
    const first = !this.initialized;
    const heading = forward.lengthSq() > 0.01 ? Math.atan2(forward.y, forward.x) : this.yaw;
    const turn = first ? 0 : clamp(wrap(heading - this.yaw), -6 * dt, 6 * dt);
    const yaw = this.yaw = first ? heading : this.yaw + turn;
    // 車頭 +X 的垂直分量。限制碰撞、起跳的俯仰，地平線不跟車身側傾。
    const pitch = q ? Math.asin(clamp(2 * (q.x * q.y + q.w * q.z), -0.13, 0.13)) : 0;
    this.pitch = first ? pitch : follow(this.pitch, this.lastPitch, pitch, 5 * dt);
    this.lastPitch = pitch;
    this.baseY = first ? carPos.y : follow(this.baseY, this.lastCar.y, carPos.y, step);
    const limit = m.firstPerson ? 0.16 : 0.35;
    this.baseY = clamp(this.baseY, carPos.y - limit, carPos.y + limit);
    // 平滑車速兩種模式都持續追蹤,切換模式時才不會先縮再放;snap 後直接用當下車速
    // speedKmh 有正負號(Rapier currentVehicleSpeed),倒車時改往前拉,和 world 模式的落後方向一致
    const v = speedKmh / 3.6;
    this.speed = this.initialized ? this.speed + (v - this.speed) * k : v;
    if (m.firstPerson) {
      this.hoodRotation.setFromEuler(this.hoodAngles.set(0, -this.yaw, this.pitch, 'YXZ'));
      this.pivot.set(carPos.x, this.baseY, carPos.z);
      this.pos.set(-m.back, m.up, m.firstPerson.side).applyQuaternion(this.hoodRotation).add(this.pivot);
      this.target.set(m.look, -0.6, 0).applyQuaternion(this.hoodRotation).add(this.pos);
      this.initialized = true;
      this.anchored = false; // 切回追尾時從目前位置接續
      this.lastCar.copy(carPos);
      this.camera.position.copy(this.pos);
      this.camera.lookAt(this.target);
      this.updateFov(dt, speedKmh);
      return;
    }
    let back = m.back;
    let look = m.look;
    if (this.smoothing === 'world' && !first && dt > 0) {
      // world 的 lerp 每幀追上 k,等速時穩態落後 = 車速 × dt × (1 − k) / k(約 車速 / stiffness);往前補回來,構圖距離才不隨車速變
      const lag = k > 0 ? (this.speed * dt * (1 - k)) / k : 0;
      back -= lag;
      look += (this.speed * dt * (1 - kLook)) / kLook; // 看點用 kLook 追,落後量另外算
    }
    const grade = this.isTopDown() ? 0 : this.pitch * 0.55;
    const desired = this.pivot.set(carPos.x - forward.x * back, carPos.y + m.up, carPos.z - forward.y * back);
    const lookAt = this.delta.set(carPos.x + forward.x * look, carPos.y + 0.8, carPos.z + forward.y * look);
    if (!this.initialized) {
      this.pos.copy(desired);
      this.target.copy(lookAt);
      this.initialized = true;
      this.anchored = false;
      this.lastCar.copy(carPos);
    }
    if (this.smoothing === 'world') {
      this.pos.lerp(desired, k);
      this.target.lerp(lookAt, kLook);
    } else {
      if (!this.anchored) {
        // 用上一幀的車位置:pos 是上一幀算的,用這一幀的車位置會多出一幀的位移(高速切換時跳 0.5 m)
        this.offset.subVectors(this.pos, this.lastCar);
        this.lookOffset.subVectors(this.target, this.lastCar);
        this.anchored = true;
      }
      // 高度在世界座標裡緩動(路緣、顛簸),水平位置跟著車
      orbit(this.offset, yaw + Math.PI, turn, m.back, m.up, step);
      orbit(this.lookOffset, yaw, turn, m.look, 0.8, 2 * step);
      this.pos.set(carPos.x, this.baseY, carPos.z).add(this.offset);
      this.target.set(carPos.x, this.baseY, carPos.z).add(this.lookOffset);
    }
    this.lastCar.copy(carPos);
    // 鏡頭不低於地面
    this.pos.y = Math.max(this.pos.y, this.terrainY(this.pos.x, this.pos.z) + 0.6);
    this.camera.position.copy(this.pos);
    this.avoidObstacles(carPos, dt);
    this.target.y += grade * (m.back + m.look);
    this.camera.lookAt(this.target);
    this.target.y -= grade * (m.back + m.look);
    this.updateFov(dt, speedKmh);
  }

  /** FOV 固定(0037 以前速度越快越寬,最多 +14°,會讓畫面看起來拉遠) */
  private updateFov(_dt: number, _speedKmh: number) {
    if (this.camera.fov !== FOV) {
      this.camera.fov = FOV;
      this.camera.updateProjectionMatrix();
    }
  }
}
