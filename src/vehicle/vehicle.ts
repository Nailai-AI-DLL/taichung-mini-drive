// 車輛:Rapier 射線懸吊車輛控制器 + 街機輔助(轉向隨速衰減、手煞車甩尾、下壓力、自動扶正)。
// 車體座標:+X = 車頭、+Y = 上、+Z = 右側。不依賴 DOM 與 three.js。
import type RAPIER_NS from '@dimforge/rapier3d-compat';
import type { PhysicsWorld } from '../physics/world';
import { DEFAULT_PARAMS, type VehicleParams } from './params';

export interface DriveInput {
  throttle: number; // 0..1
  brake: number; // 0..1(停住後持續按 = 倒車)
  steer: number; // -1(左)..1(右)
  handbrake: boolean;
}

export const NO_INPUT: DriveInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };

const FRONT = [0, 1];
const REAR = [2, 3];

export class Vehicle {
  readonly body: RAPIER_NS.RigidBody;
  readonly controller: RAPIER_NS.DynamicRayCastVehicleController;
  params: VehicleParams;
  private steerAngle = 0;
  private flippedTime = 0;
  /** 完整四輪接地時記錄，找不到支撐面時連同水平座標一起復原。 */
  private stable!: { x: number; y: number; z: number };
  private freshReset = false;
  /** 最近一次自動扶正的次數(測試與除錯用) */
  autoRightCount = 0;

  constructor(
    private readonly pw: PhysicsWorld,
    x: number,
    z: number,
    headingDeg: number,
    params: Partial<VehicleParams> = {},
    surfaceY = 0,
  ) {
    const { R, world } = pw;
    this.params = { ...DEFAULT_PARAMS, ...params };
    const p = this.params;
    const [hx, hy, hz] = p.halfExtents;
    const desc = R.RigidBodyDesc.dynamic()
      .setTranslation(x, 1, z)
      .setCcdEnabled(true)
      .setLinearDamping(p.linearDamping)
      .setAngularDamping(p.angularDamping)
      .setAdditionalMassProperties(
        p.mass,
        { x: 0, y: -p.comDrop, z: 0 },
        // 方塊慣性,翻滾軸(X)加大讓車不易翻
        { x: ((p.mass / 12) * ((2 * hy) ** 2 + (2 * hz) ** 2)) * 2.5, y: (p.mass / 12) * ((2 * hx) ** 2 + (2 * hz) ** 2), z: (p.mass / 12) * ((2 * hx) ** 2 + (2 * hy) ** 2) },
        { x: 0, y: 0, z: 0, w: 1 },
      );
    this.body = world.createRigidBody(desc);
    world.createCollider(R.ColliderDesc.cuboid(hx, hy, hz).setDensity(0).setFriction(0.4).setRestitution(0.1), this.body);

    this.controller = world.createVehicleController(this.body);
    this.controller.indexUpAxis = 1;
    this.controller.setIndexForwardAxis = 0;
    const positions: [number, number][] = [
      [p.wheelBaseHalf, -p.trackHalf], // 前左
      [p.wheelBaseHalf, p.trackHalf], // 前右
      [-p.wheelBaseHalf, -p.trackHalf], // 後左
      [-p.wheelBaseHalf, p.trackHalf], // 後右
    ];
    for (const [wx, wz] of positions) {
      this.controller.addWheel({ x: wx, y: p.wheelY, z: wz }, { x: 0, y: -1, z: 0 }, { x: 0, y: 0, z: 1 }, p.suspensionRest, p.wheelRadius);
    }
    this.applyParams();
    this.reset(x, z, headingDeg, surfaceY);
  }

  /** 參數改變後呼叫(調參面板用) */
  applyParams() {
    const p = this.params;
    for (let i = 0; i < 4; i++) {
      this.controller.setWheelSuspensionStiffness(i, p.suspensionStiffness);
      this.controller.setWheelSuspensionCompression(i, p.suspensionCompression);
      this.controller.setWheelSuspensionRelaxation(i, p.suspensionRelaxation);
      this.controller.setWheelMaxSuspensionForce(i, p.maxSuspensionForce);
      this.controller.setWheelMaxSuspensionTravel(i, 0.3);
      this.controller.setWheelFrictionSlip(i, p.frictionSlip);
      this.controller.setWheelSideFrictionStiffness(i, p.sideFriction);
      this.controller.setWheelRadius(i, p.wheelRadius);
    }
    this.body.setLinearDamping(p.linearDamping);
    this.body.setAngularDamping(p.angularDamping);
  }

  /** 放到指定位置,車頭朝羅盤方位角(北 = 0,東 = 90);surfaceY 為路面海拔高度(預設 0) */
  reset(x: number, z: number, headingDeg: number, surfaceY = 0) {
    const theta = ((90 - headingDeg) * Math.PI) / 180;
    this.body.setTranslation({ x, y: surfaceY + 0.9, z }, true);
    this.body.setRotation({ x: 0, y: Math.sin(theta / 2), z: 0, w: Math.cos(theta / 2) }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.steerAngle = 0;
    this.flippedTime = 0;
    this.rememberSupport(x, z, surfaceY);
    this.freshReset = true;
    this.offRoad = false;
  }

  rememberSupport(x: number, z: number, y: number) {
    this.stable = { x, y, z };
  }

  /** 回傳輪胎接觸面的世界高度。瞬移後第一次控制器更新前，接觸資料仍屬於原位置。 */
  contactY(required = 2): number | undefined {
    if (this.freshReset || this.upY() < 0.5) return;
    let count = 0, height = -Infinity;
    for (let i = 0; i < 4; i++) {
      if (!this.controller.wheelIsInContact(i)) continue;
      const contact = this.controller.wheelContactPoint(i);
      if (!contact || !Number.isFinite(contact.y)) continue;
      height = Math.max(height, contact.y);
      count++;
    }
    return count >= required ? height : undefined;
  }

  /** 翻車時輪胎朝上，改從車身向下找最近靜態表面。短射線不會從橋邊一路吸到橋下。 */
  supportY(): number | undefined {
    if (this.freshReset) return this.stable.y;
    const y = this.contactY();
    if (y !== undefined) return y;
    const { R, world } = this.pw;
    const position = this.position();
    const ray = new R.Ray(position, { x: 0, y: -1, z: 0 });
    const hit = world.castRay(ray, 2.4, false, R.QueryFilterFlags.ONLY_FIXED);
    return hit ? position.y - hit.timeOfImpact : undefined;
  }

  /** 車頭方向(世界座標,水平單位向量) */
  heading(): [number, number] {
    return headingOf(this.body.rotation());
  }

  /** 羅盤方位角(度) */
  headingDeg(): number {
    const [fx, fz] = this.heading();
    return ((Math.atan2(fx, -fz) * 180) / Math.PI + 360) % 360;
  }

  /** 車體上方向量的 y 分量(1 = 正立,< 0 = 翻覆) */
  upY(): number {
    const q = this.body.rotation();
    return 1 - 2 * (q.x * q.x + q.z * q.z);
  }

  /** 目前水平速率 (m/s，倒車為負)。不將懸吊起伏、自由落體或瞬移前一幀算進車速。 */
  speed(): number {
    const { x, z } = this.body.linvel();
    const [fx, fz] = this.heading();
    const magnitude = Math.hypot(x, z);
    return x * fx + z * fz < 0 ? -magnitude : magnitude;
  }

  speedKmh(): number {
    return this.speed() * 3.6;
  }

  position() {
    return this.body.translation();
  }

  /** 是否已離開道路與人行道（由 OffRoadWatch 判定）；離路時限速並減速 */
  offRoad = false;

  /** 每個固定時間步呼叫一次(在 world.step 之前) */
  update(input: DriveInput, dt: number) {
    const p = this.params;
    const c = this.controller;
    const velocity = this.body.linvel();
    const [fx, fz] = this.heading();
    // 換向看縱向分量，甩尾的橫向滑動仍須計入限速、轉向與下壓力。
    const v = velocity.x * fx + velocity.z * fz;
    const speed2 = velocity.x ** 2 + velocity.z ** 2;
    const kmh = Math.sqrt(speed2) * 3.6;

    // 轉向:最大角度隨速度線性衰減;正值 = 左轉(Rapier 繞 +Y 旋轉),所以輸入取負號
    const fade = Math.min(1, kmh / p.steerFadeKmh);
    // 保留市區輕點與迴轉反應，高速區平滑收小舵角，避免相同鍵程跨越過多車道。
    const high = Math.min(1, Math.max(0, (kmh - p.steerFadeKmh) / Math.max(1, p.maxSpeedKmh - p.steerFadeKmh)));
    const maxAngle = p.steerMaxLow + (p.steerMaxHigh - p.steerMaxLow) * fade
      - p.steerMaxHigh * p.highSpeedReduction * high * high * (3 - 2 * high);
    const target = -input.steer * maxAngle;
    // 往外打用 steerSpeed;回正(目標更接近 0 或反向)用 steerReturnSpeed
    const returning = Math.abs(target) < Math.abs(this.steerAngle) || target * this.steerAngle < 0;
    const k = Math.min(1, (returning ? p.steerReturnSpeed : p.steerSpeed) * dt);
    this.steerAngle += (target - this.steerAngle) * k;
    for (const i of FRONT) c.setWheelSteering(i, this.steerAngle);

    // 油門、煞車、倒車
    const topKmh = this.offRoad ? Math.min(p.maxSpeedKmh, p.offRoadKmh) : p.maxSpeedKmh;
    let engine = 0;
    let brake = 0;
    const both = input.throttle > 0 && input.brake > 0;
    if (both) {
      // Rapier 驅動力優先於輪煞。重疊按鍵只煞停，放開一邊才允許向另一邊起步。
      brake = p.brakeForce * Math.max(input.throttle, input.brake);
    } else if (input.throttle > 0) {
      if (v < -0.5) brake = p.brakeForce * input.throttle;
      else if (kmh < topKmh) engine = p.engineForce * input.throttle;
    } else if (input.brake > 0) {
      if (v > 0.5) brake = p.brakeForce * input.brake;
      else if (v > -Math.min(p.maxReverseKmh, topKmh) / 3.6) engine = -p.reverseForce * input.brake;
    } else brake = 0.6; // 放開油門時的引擎煞車感
    // 驅動:前 40% / 後 60%,後輪多一點讓尾巴好甩
    for (const i of FRONT) c.setWheelEngineForce(i, engine * 0.8);
    for (const i of REAR) c.setWheelEngineForce(i, engine * 1.2);
    for (const i of FRONT) c.setWheelBrake(i, brake);
    for (const i of REAR) {
      c.setWheelBrake(i, brake + (input.handbrake ? p.handbrakeRearBrake : 0));
      c.setWheelSideFrictionStiffness(i, input.handbrake ? p.sideFriction * p.handbrakeSideGrip : p.sideFriction);
    }

    // 下壓力:速度越快越貼地
    const down = p.downforce * speed2 * dt;
    if (down > 0) this.body.applyImpulse({ x: 0, y: -down, z: 0 }, true);

    // 離路減速：只扣掉超過上限的車速，不會把車停住；騰空時不作用。
    if (this.offRoad && kmh > p.offRoadKmh && this.contactY() !== undefined) {
      const cut = Math.min(p.offRoadDecel * dt, (kmh - p.offRoadKmh) / 3.6) * p.mass / Math.sqrt(speed2);
      this.body.applyImpulse({ x: -velocity.x * cut, y: 0, z: -velocity.z * cut }, true);
    }

    // 自動扶正:翻覆超過 1.5 秒且幾乎停住
    if (this.upY() < 0.3 && speed2 + velocity.y ** 2 < 9) this.flippedTime += dt;
    else this.flippedTime = 0;
    if (this.flippedTime > 1.5) {
      const pos = this.position();
      const support = this.supportY();
      const target = support === undefined ? this.stable : { x: pos.x, z: pos.z, y: support };
      this.reset(target.x, target.z, this.headingDeg(), target.y);
      this.autoRightCount++;
    }

    c.updateVehicle(dt);
    this.freshReset = false;

    // 射線輪煞在斜坡仍會逐步微滑。四輪穩定貼地且明確駐車才抵消水平殘速，
    // 保留懸吊的垂直運動及之後 world.step 的碰撞反應。未踩踏板時仍可自然滑行。
    const holding = both || (input.handbrake && !input.throttle && !input.brake);
    if (holding && speed2 < 0.08 ** 2 && this.upY() > 0.9 &&
        c.wheelIsInContact(0) && c.wheelIsInContact(1) && c.wheelIsInContact(2) && c.wheelIsInContact(3)) {
      const residual = this.body.linvel();
      if (residual.x ** 2 + residual.z ** 2 < 0.08 ** 2 && Math.abs(residual.y) < 0.2) {
        this.body.setLinvel({ x: 0, y: residual.y, z: 0 }, false);
      }
    }
  }

  /** 第 i 個輪子的懸吊長度、轉向、轉動角(渲染用) */
  wheelState(i: number) {
    return {
      suspension: this.controller.wheelSuspensionLength(i) ?? this.params.suspensionRest,
      steering: this.controller.wheelSteering(i) ?? 0,
      rotation: this.controller.wheelRotation(i) ?? 0,
    };
  }

  dispose() {
    this.pw.world.removeVehicleController(this.controller);
    this.pw.world.removeRigidBody(this.body);
  }
}

/** 車頭水平方向(車體 +X 經旋轉後投影到 XZ 平面,已正規化) */
export function headingOf(q: { x: number; y: number; z: number; w: number }): [number, number] {
  const fx = 1 - 2 * (q.y * q.y + q.z * q.z);
  const fz = 2 * (q.x * q.z - q.w * q.y);
  const l = Math.hypot(fx, fz) || 1;
  return [fx / l, fz / l];
}
