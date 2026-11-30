/**
 * Colour-sorting cell for the Lab-Volt 5150 + conveyor scene (browser version of the Isaac Lab task in
 * D:\IsaacLab\isaac_labvolt5150, same layout and rules, kinematic instead of physics-based):
 * - parts (red / green / blue cylinders) appear on the belt every few seconds, spaced so the arm can finish one part
 *   before the next arrives; the belt keeps moving;
 * - an RGB sensor over the belt reads each part and picks its box;
 * - closing the gripper on a part grabs it, opening it drops the part (it falls into a box, onto the belt or the floor);
 * - "auto" mode runs the scripted controller (analytic IK, intercepts the moving part, sorts it, returns);
 *   "manual" mode leaves the joints to the keyboard / UI.
 * All positions are in the URDF root frame (metres, z up): the cell's meshes are children of the robot object.
 */
import * as THREE from "three";
import type { URDFRobot } from "urdf-loader";

export type CellMode = "manual" | "auto";
export type BeltMode = "continuous" | "manual"; // manual: the belt only moves while jogged (hold arrow keys / buttons)
export const COLOR_NAMES = ["red", "green", "blue"] as const;
const COLORS: [number, number, number][] = [
  [0.85, 0.1, 0.1],
  [0.1, 0.7, 0.15],
  [0.1, 0.3, 0.9],
];

// scene layout (same numbers as isaac_labvolt5150/scene_geometry.py)
const BELT_TOP = 0.0785;
const BELT_HALF_W = 0.051;
const BELT_END = 0.455;
const ROLLER_R = 0.02075; // belt pitch radius of the drive roller
const PART_R = 0.008;
const PART_H = 0.03;
const PART_REST_Z = BELT_TOP + PART_H / 2;
const SENSOR_X = -0.22;
const SENSOR_HEAD_Z = 0.142;
const SENSOR_NOISE = 0.03;
const BOXES: [number, number][] = [
  [-0.22, -0.23], // red, left of the arm
  [0.22, -0.23], // green, right
  [-0.126, -0.41], // blue, back-left
];
const BOX_INNER = 0.1;
const BOX_H = 0.05;
const BOX_WALL = 0.004;
const SPAWN_X: [number, number] = [-0.27, -0.24];
const SPAWN_Y: [number, number] = [-0.02, 0.02];
const SPAWN_INTERVAL: [number, number] = [5.0, 6.5];
const SPAWN_MIN_GAP = 0.15;
const EE_OFFSET = new THREE.Vector3(0, 0.0015, 0.08); // fingertip centre in the wrist_roll frame
const GRIP_OPEN = 1.25; // Gripper joint (rad): fingers open 12.5 mm each
const GRIP_CONTACT = 0.95; // fingers touch a 16 mm part
const MAX_PARTS = 40;

// arm (scripted controller)
const ARM = ["J1_waist", "J2_shoulder", "J3_elbow", "J4_wrist_pitch", "J5_wrist_roll"];
const VMAX = [3.5, 3.5, 3.5, 5.0, 5.0]; // rad/s (fast arm of the Isaac task; not measured on the real 5150)
const HOME = [0, 0.3, 1.2, 1.4, 0];
const L = 0.152;
const SH = 0.169;
const TOOL = 0.04 + 0.08;
const LEAD = 0.1; // s, aim ahead of the moving part

type PartState = "belt" | "held" | "falling" | "box" | "floor";
type Part = {
  mesh: THREE.Mesh;
  color: number;
  state: PartState;
  target: number; // box chosen by the sensor, -1 until read
  order: number;
  vz: number;
  local?: THREE.Vector3; // position in the wrist frame while held
  removeAt?: number;
};

type Phase = "wait" | "above" | "descend" | "close" | "lift" | "to_box" | "lower" | "open" | "home";

export type CellStats = {
  running: boolean;
  mode: CellMode;
  beltMode: BeltMode;
  jog: number;
  time: number;
  beltSpeed: number;
  spawned: number;
  sorted: [number, number, number];
  wrong: number;
  lost: number;
  onBelt: number;
  holding: boolean;
  lastReading: { rgb: [number, number, number]; color: number } | null;
  phase: string;
};

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const gauss = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());

/** analytic IK in the arm base frame: tool vertical (as far as the J4 limit allows), J5 = 0 */
function ik(p: THREE.Vector3): number[] {
  const j1 = Math.atan2(p.y, p.x);
  const px = Math.hypot(p.x, p.y);
  const pz = p.z + TOOL - SH;
  const c3 = Math.min(1, Math.max(-1, (px * px + pz * pz - 2 * L * L) / (2 * L * L)));
  const j3 = Math.acos(c3);
  const j2 = Math.atan2(px, pz) - j3 / 2;
  const j4 = Math.min(1.61, Math.max(-1.61, Math.PI - j2 - j3));
  return [j1, j2, j3, j4, 0];
}

export class SortingCell {
  /** joints the cell drives itself (removed from the manual controls) */
  readonly drivenJoints = ["Belt_Drive"];
  mode: CellMode = "manual";
  running = false;
  beltSpeed = 0.04;
  beltMode: BeltMode = "continuous";
  /** manual belt: -1 backward, 0 stopped, +1 forward (downstream, towards +x) */
  jog = 0;
  /** called when auto mode stops, with the arm angles (rad) to hand back to the manual controls */
  onAutoStop?: (angles: Record<string, number>) => void;

  private robot: URDFRobot | null = null;
  private group = new THREE.Group();
  private led?: THREE.Mesh;
  private parts: Part[] = [];
  private time = 0;
  private beltDist = 0;
  private nextSpawn = 0;
  private spawnedCount = 0;
  private sorted: [number, number, number] = [0, 0, 0];
  private wrong = 0;
  private lost = 0;
  private lastReading: CellStats["lastReading"] = null;
  // scripted controller
  private phase: Phase = "wait";
  private tPhase = 0;
  private job: Part | null = null;
  private liftXY = new THREE.Vector2();
  private q = HOME.slice();
  private grip = GRIP_OPEN;
  private partGeom = new THREE.CylinderGeometry(PART_R, PART_R, PART_H, 24).rotateX(Math.PI / 2);
  private partMats = COLORS.map((c) => new THREE.MeshStandardMaterial({ color: new THREE.Color(...c) }));

  /** joints the cell owns this frame (the scene must not overwrite them from the UI state) */
  ownsJoint(name: string): boolean {
    return this.drivenJoints.includes(name) || (this.mode === "auto" && (ARM.includes(name) || name === "Gripper"));
  }

  attach(robot: URDFRobot) {
    this.robot = robot;
    this.group.clear();
    const box = (size: [number, number, number], pos: [number, number, number], color: THREE.ColorRepresentation) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(...size), new THREE.MeshStandardMaterial({ color }));
      m.position.set(...pos);
      m.castShadow = m.receiveShadow = true;
      this.group.add(m);
      return m;
    };
    // three open-top boxes in their colour
    BOXES.forEach(([bx, by], k) => {
      const c = new THREE.Color(...COLORS[k]);
      const o = BOX_INNER / 2 + BOX_WALL / 2;
      const lng = BOX_INNER + 2 * BOX_WALL;
      box([lng, lng, BOX_WALL], [bx, by, BOX_WALL / 2], c);
      box([lng, BOX_WALL, BOX_H], [bx, by + o, BOX_H / 2], c);
      box([lng, BOX_WALL, BOX_H], [bx, by - o, BOX_H / 2], c);
      box([BOX_WALL, BOX_INNER, BOX_H], [bx + o, by, BOX_H / 2], c);
      box([BOX_WALL, BOX_INNER, BOX_H], [bx - o, by, BOX_H / 2], c);
    });
    // RGB sensor: post beside the far rail, beam across the belt, head looking down
    const dark = 0x1f1f21;
    box([0.012, 0.012, 0.155], [SENSOR_X, 0.082, 0.0775], dark);
    box([0.012, 0.094, 0.01], [SENSOR_X, 0.041, 0.16], dark);
    box([0.03, 0.03, 0.016], [SENSOR_X, 0, SENSOR_HEAD_Z], 0x33383f);
    this.led = new THREE.Mesh(
      new THREE.SphereGeometry(0.004, 12, 8),
      new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0x000000 })
    );
    this.led.position.set(SENSOR_X + 0.017, 0, SENSOR_HEAD_Z + 0.004);
    this.group.add(this.led);
    robot.add(this.group);
    this.reset();
  }

  reset() {
    this.parts.forEach((p) => this.group.remove(p.mesh));
    this.parts = [];
    this.time = 0;
    this.nextSpawn = 0;
    this.spawnedCount = 0;
    this.sorted = [0, 0, 0];
    this.wrong = 0;
    this.lost = 0;
    this.lastReading = null;
    this.setLed(null);
    this.phase = "wait";
    this.job = null;
  }

  setRunning(on: boolean) {
    this.running = on;
  }

  /** belt commands (keyboard c / x / + / - / arrows, panel buttons, chat and voice) */
  beltRun() {
    this.beltMode = "continuous";
    this.running = true;
    this.resumeAfterJog = false;
  }

  beltStop() {
    this.beltMode = "manual";
    this.jog = 0;
    this.resumeAfterJog = false;
  }

  /** jog while held; a belt that was running continuously goes back to running when the jog ends */
  beltJog(dir: -1 | 0 | 1) {
    if (dir !== 0 && this.beltMode === "continuous") this.resumeAfterJog = true;
    this.jog = dir;
    if (dir !== 0) {
      this.beltMode = "manual";
      this.running = true;
    } else if (this.resumeAfterJog) {
      this.beltMode = "continuous";
      this.resumeAfterJog = false;
    }
  }

  private resumeAfterJog = false;

  beltFaster(step = 0.005) {
    this.beltSpeed = Math.min(0.06, Math.max(0.01, this.beltSpeed + step));
  }

  /** current belt velocity along x (m/s) */
  beltVel(): number {
    if (!this.running) return 0;
    return this.beltMode === "continuous" ? this.beltSpeed : this.jog * this.beltSpeed;
  }

  setMode(mode: CellMode) {
    if (mode === this.mode || !this.robot) return;
    const j = this.robot.joints;
    if (mode === "auto") {
      this.q = ARM.map((n) => Number(j[n]?.angle) || 0);
      this.grip = Number(j.Gripper?.angle) || 0;
      this.phase = this.held() ? "lift" : "home";
      this.job = this.held() ?? null;
      this.tPhase = 0;
    } else {
      const angles: Record<string, number> = {};
      [...ARM, "Gripper"].forEach((n) => (angles[n] = Number(j[n]?.angle) || 0));
      this.onAutoStop?.(angles);
    }
    this.mode = mode;
  }

  getStats(): CellStats {
    return {
      running: this.running,
      mode: this.mode,
      beltMode: this.beltMode,
      jog: this.jog,
      time: this.time,
      beltSpeed: this.beltSpeed,
      spawned: this.spawnedCount,
      sorted: [...this.sorted] as [number, number, number],
      wrong: this.wrong,
      lost: this.lost,
      onBelt: this.parts.filter((p) => p.state === "belt").length,
      holding: !!this.held(),
      lastReading: this.lastReading,
      phase: this.mode === "auto" ? this.phase : "manual",
    };
  }

  /** call every frame, after the UI joint values have been applied */
  update(dtRaw: number) {
    const robot = this.robot;
    if (!robot) return;
    const dt = Math.min(dtRaw, 0.05);
    if (this.running) {
      this.time += dt;
      this.beltDist += this.beltVel() * dt;
      robot.joints.Belt_Drive?.setJointValue(-this.beltDist / ROLLER_R); // belt marks + rollers follow
      this.spawn();
    }
    if (this.mode === "auto") this.autoStep(dt);
    robot.updateMatrixWorld(true);
    const ee = this.ee();
    const gripAngle = Number(robot.joints.Gripper?.angle) || 0;
    const held = this.held();
    for (const p of this.parts) this.updatePart(p, dt, ee, gripAngle, held);
    // fingers stop on the part they hold
    if (this.held() && gripAngle < GRIP_CONTACT) robot.joints.Gripper?.setJointValue(GRIP_CONTACT);
    // tidy up: parts lost on the floor vanish after a while; keep the scene light
    this.parts = this.parts.filter((p) => {
      const gone = (p.removeAt !== undefined && this.time > p.removeAt) || false;
      if (gone) this.group.remove(p.mesh);
      return !gone;
    });
    while (this.parts.length > MAX_PARTS) {
      const i = this.parts.findIndex((p) => p.state === "box");
      if (i < 0) break;
      this.group.remove(this.parts[i].mesh);
      this.parts.splice(i, 1);
    }
  }

  // ---------------------------------------------------------------- parts
  private held(): Part | undefined {
    return this.parts.find((p) => p.state === "held");
  }

  private oldestOnBelt(): Part | undefined {
    return this.parts.filter((p) => p.state === "belt").sort((a, b) => a.order - b.order)[0];
  }

  private spawn() {
    if (this.time < this.nextSpawn) return;
    const last = this.parts.filter((p) => p.state === "belt").sort((a, b) => b.order - a.order)[0];
    if (last && last.mesh.position.x < SPAWN_X[1] + SPAWN_MIN_GAP) return; // previous part still too close
    const color = Math.floor(Math.random() * 3);
    const mesh = new THREE.Mesh(this.partGeom, this.partMats[color]);
    mesh.castShadow = true;
    mesh.position.set(rand(...SPAWN_X), rand(...SPAWN_Y), PART_REST_Z);
    this.group.add(mesh);
    this.parts.push({ mesh, color, state: "belt", target: -1, order: this.spawnedCount++, vz: 0 });
    this.nextSpawn = this.time + rand(...SPAWN_INTERVAL);
  }

  private setLed(color: number | null) {
    const m = this.led?.material as THREE.MeshStandardMaterial | undefined;
    if (!m) return;
    const c = color === null ? new THREE.Color(0x222222) : new THREE.Color(...COLORS[color]);
    m.color.copy(c);
    m.emissive.copy(color === null ? new THREE.Color(0x000000) : c);
  }

  private updatePart(p: Part, dt: number, ee: THREE.Vector3, gripAngle: number, held: Part | undefined) {
    const pos = p.mesh.position;
    if (p.state === "belt") {
      pos.x += this.beltVel() * dt;
      // RGB sensor: noisy reading, classified to the nearest reference colour
      if (p.target < 0 && Math.abs(pos.x - SENSOR_X) < 0.012) {
        const rgb = COLORS[p.color].map((v) => Math.min(1, Math.max(0, v + SENSOR_NOISE * gauss()))) as [
          number,
          number,
          number,
        ];
        let best = 0;
        let bestD = Infinity;
        COLORS.forEach((c, k) => {
          const d = Math.hypot(c[0] - rgb[0], c[1] - rgb[1], c[2] - rgb[2]);
          if (d < bestD) [best, bestD] = [k, d];
        });
        p.target = best;
        this.lastReading = { rgb, color: best };
        this.setLed(best);
      }
      if (Math.abs(pos.x) > BELT_END) p.state = "falling"; // off either end of the belt
      // closing the gripper on it grabs it
      if (!held && gripAngle < GRIP_CONTACT && pos.distanceTo(ee) < (this.mode === "auto" ? 0.022 : 0.03)) {
        this.grab(p);
      }
    } else if (p.state === "held") {
      const wrist = this.robot!.links.wrist_roll;
      pos.copy(this.robot!.worldToLocal(wrist.localToWorld(p.local!.clone())));
      if (gripAngle > GRIP_CONTACT + 0.05) {
        p.state = "falling";
        p.vz = 0;
      }
    } else if (p.state === "falling") {
      p.vz -= 9.81 * dt;
      pos.z += p.vz * dt;
      const bottom = pos.z - PART_H / 2;
      const k = BOXES.findIndex(
        ([bx, by]) => Math.abs(pos.x - bx) < BOX_INNER / 2 - PART_R && Math.abs(pos.y - by) < BOX_INNER / 2 - PART_R
      );
      if (k >= 0 && bottom <= BOX_WALL) {
        pos.z = BOX_WALL + PART_H / 2 + this.stackHeight(pos, p);
        p.state = "box";
        if (k === p.color) this.sorted[k]++;
        else this.wrong++;
      } else if (Math.abs(pos.y) < BELT_HALF_W && Math.abs(pos.x) < BELT_END && bottom <= BELT_TOP && bottom > BELT_TOP - 0.02) {
        pos.z = PART_REST_Z;
        p.state = "belt";
      } else if (bottom <= 0) {
        pos.z = PART_H / 2;
        p.state = "floor";
        p.removeAt = this.time + 3;
        this.lost++;
      }
    }
  }

  private stackHeight(pos: THREE.Vector3, self: Part): number {
    const below = this.parts.filter(
      (q) => q !== self && q.state === "box" && Math.hypot(q.mesh.position.x - pos.x, q.mesh.position.y - pos.y) < 2 * PART_R
    );
    return below.length ? Math.max(...below.map((q) => q.mesh.position.z)) - (BOX_WALL + PART_H / 2) + PART_H : 0;
  }

  private grab(p: Part) {
    const wrist = this.robot!.links.wrist_roll;
    p.local = wrist.worldToLocal(this.robot!.localToWorld(p.mesh.position.clone()));
    p.state = "held";
  }

  private ee(): THREE.Vector3 {
    const wrist = this.robot!.links.wrist_roll;
    return this.robot!.worldToLocal(wrist.localToWorld(EE_OFFSET.clone()));
  }

  // ---------------------------------------------------------------- scripted controller
  private toBase(p: THREE.Vector3): THREE.Vector3 {
    const robot = this.robot!;
    const base = robot.links.base_link;
    const rel = new THREE.Matrix4().copy(robot.matrixWorld).invert().multiply(base.matrixWorld);
    return p.clone().applyMatrix4(rel.invert());
  }

  private goPhase(ph: Phase) {
    this.phase = ph;
    this.tPhase = 0;
  }

  private autoStep(dt: number) {
    const robot = this.robot!;
    robot.updateMatrixWorld(true);
    this.tPhase += dt;
    const ee = this.ee();
    const job = this.job;
    const v = new THREE.Vector3(job && job.state === "belt" ? this.beltVel() : 0, 0, 0);
    const jobPos = job ? job.mesh.position.clone().addScaledVector(v, LEAD) : null;
    let target: THREE.Vector3 | null = null;
    let close = false;
    // a job that ended up on the floor or in a box is over
    if (job && (job.state === "floor" || job.state === "box") && this.phase !== "open" && this.phase !== "home") {
      this.goPhase("home");
    }
    switch (this.phase) {
      case "wait": {
        const next = this.oldestOnBelt();
        if (next && next.target >= 0 && next.mesh.position.x > -0.14 && next.mesh.position.x < 0.16) {
          this.job = next;
          this.goPhase("above");
        }
        break;
      }
      case "above":
        target = jobPos!.clone().add(new THREE.Vector3(0, 0, 0.06));
        if ((ee.distanceTo(target) < 0.01 && this.tPhase > 0.3) || this.tPhase > 1.2) this.goPhase("descend");
        break;
      case "descend":
        target = jobPos!;
        if ((ee.distanceTo(target) < 0.006 && this.tPhase > 0.2) || this.tPhase > 1.0) this.goPhase("close");
        break;
      case "close":
        target = jobPos!;
        close = true;
        if (job!.state === "held" && this.tPhase > 0.15) {
          this.liftXY.set(job!.mesh.position.x, job!.mesh.position.y);
          this.goPhase("lift");
        } else if (this.tPhase > 0.6) this.goPhase("above"); // missed it: open and try again
        break;
      case "lift":
        target = new THREE.Vector3(this.liftXY.x, this.liftXY.y, 0.18);
        close = true;
        if (this.tPhase > 0.5) this.goPhase("to_box");
        break;
      case "to_box":
      case "lower": {
        const k = job!.target >= 0 ? job!.target : job!.color;
        target = new THREE.Vector3(BOXES[k][0], BOXES[k][1], this.phase === "to_box" ? 0.17 : 0.11);
        close = true;
        if (this.phase === "to_box" && ((ee.distanceTo(target) < 0.01 && this.tPhase > 0.3) || this.tPhase > 1.5))
          this.goPhase("lower");
        else if (this.phase === "lower" && this.tPhase > 0.4) this.goPhase("open");
        break;
      }
      case "open":
        target = ee;
        if (this.tPhase > 0.3) this.goPhase("home");
        break;
      case "home":
        if (this.tPhase > 0.6) {
          this.job = null;
          this.goPhase("wait");
        }
        break;
    }
    const goal = target ? ik(this.toBase(target)) : HOME;
    if (this.phase === "open") for (let i = 0; i < 5; i++) goal[i] = this.q[i];
    for (let i = 0; i < 5; i++) {
      const step = VMAX[i] * dt;
      this.q[i] += Math.max(-step, Math.min(step, goal[i] - this.q[i]));
      robot.joints[ARM[i]]?.setJointValue(this.q[i]);
    }
    const g = close ? 0 : GRIP_OPEN;
    this.grip += Math.max(-10 * dt, Math.min(10 * dt, g - this.grip));
    robot.joints.Gripper?.setJointValue(this.grip);
  }
}
