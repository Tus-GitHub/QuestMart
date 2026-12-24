import { Vector3 } from "three";
import { clamp, damp } from "./plan.mjs";

// The way TS Labs walks (tslabs/src/player.ts): same height, light gravity and head movement. The
// ground here is far larger, so the pace is quicker and floating goes higher.
const EYE = 1.68;
const WALK = 6.4;
const RUN = 13;
const TURN = 2.1; // radians a second while a turn key or button is held
const GRAVITY = 5.2;
const LIFT = 13;
const CEILING = 17;

export class Walker {
  feet = new Vector3();
  before = new Vector3();
  velocity = new Vector3();
  yaw = 0;
  pitch = 0;
  steady = false;
  #aimYaw = 0;
  #aimPitch = 0;
  #stride = 0;
  #left = false;
  #bob = 0;
  #sway = 0;
  #widen = 0;
  #turning = 0;
  #events;

  constructor(events) {
    this.#events = events;
  }
  place(x, z, yaw, pitch = 0.05) {
    this.feet.set(x, 0, z);
    this.before.copy(this.feet);
    this.velocity.set(0, 0, 0);
    this.yaw = this.#aimYaw = yaw;
    this.pitch = this.#aimPitch = pitch;
  }
  /** Carried along by something else: exactly here, looking exactly there. */
  carry(x, y, z, yaw, pitch) {
    this.place(x, z, yaw, pitch);
    this.feet.y = y;
  }
  /** Turns the head by itself, over a moment. */
  turn(angle) {
    this.#aimYaw += angle;
  }
  look(dx, dy) {
    this.#aimYaw -= dx * 0.0021;
    this.#aimPitch = clamp(this.#aimPitch - dy * 0.0021, -1.35, 1.4);
  }
  get speed() {
    return Math.hypot(this.velocity.x, this.velocity.z);
  }
  update(dt, input, confine) {
    this.before.copy(this.feet);
    this.#turning = damp(this.#turning, input ? input.turning : 0, 10, dt);
    this.#aimYaw -= this.#turning * TURN * dt;
    // Quick enough for a mouse, but half a turn at once takes a moment.
    const behind = Math.abs(this.#aimYaw - this.yaw);
    this.yaw = this.steady || behind < 0.6 ? damp(this.yaw, this.#aimYaw, 32, dt) : damp(this.yaw, this.#aimYaw, 7, dt);
    this.pitch = damp(this.pitch, this.#aimPitch, 32, dt);
    const [side, ahead] = input ? input.walk : [0, 0];
    const pace = input?.running ? RUN : WALK;
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    const grounded = this.feet.y <= 0.001;
    const grip = grounded ? 9 : 2.6;
    this.velocity.x = damp(this.velocity.x, (side * cos - ahead * sin) * pace, grip, dt);
    this.velocity.z = damp(this.velocity.z, (-side * sin - ahead * cos) * pace, grip, dt);
    if (input?.lifting) {
      if (grounded) this.velocity.y = 2.6;
      this.velocity.y = Math.min(this.velocity.y + LIFT * clamp((CEILING - this.feet.y) / 3) * dt, 7);
    }
    this.velocity.y = Math.max(this.velocity.y - GRAVITY * dt, -9);
    this.feet.addScaledVector(this.velocity, dt);
    if (this.feet.y <= 0) {
      if (this.velocity.y < -1.4) this.#events.land(this.feet.x, this.feet.z, -this.velocity.y);
      this.feet.y = 0;
      this.velocity.y = 0;
    }
    const kept = confine(this.feet.x, this.feet.z);
    this.feet.x = kept.x;
    this.feet.z = kept.z;

    const speed = this.speed;
    if (this.feet.y === 0 && speed > 0.5) {
      this.#stride += speed * dt;
      const length = 1.05 + speed * 0.12;
      if (this.#stride > length) {
        this.#stride -= length;
        this.#left = !this.#left;
        const s = this.#left ? -0.13 : 0.13;
        this.#events.step(this.feet.x + cos * s, this.feet.z - sin * s, speed / RUN);
      }
    }
    const steady = this.steady;
    this.#bob = damp(this.#bob, this.feet.y === 0 && !steady ? clamp(speed / RUN) : 0, 6, dt);
    this.#sway = damp(this.#sway, steady ? 0 : side * clamp(speed / WALK), 5, dt);
    this.#widen = damp(this.#widen, steady ? 0 : clamp((speed - WALK) / (RUN - WALK)), 4, dt);
  }
  aim(camera, fov) {
    const phase = (this.#stride / 1.6 + (this.#left ? 1 : 0)) * Math.PI;
    const side = Math.sin(phase) * this.#bob * 0.03;
    camera.position.set(
      this.feet.x + Math.cos(this.yaw) * side,
      this.feet.y + EYE + Math.abs(Math.sin(phase)) * this.#bob * 0.06,
      this.feet.z - Math.sin(this.yaw) * side,
    );
    camera.rotation.set(this.pitch, this.yaw, -this.#sway * 0.012, "YXZ");
    camera.fov = fov + this.#widen * 7;
  }
}
