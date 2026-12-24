import { clamp } from "./plan.mjs";

const MOVES = {
  KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1],
  KeyA: [-1, 0], KeyD: [1, 0],
};
/** Keys that turn the head, and keys that move the wall. */
const TURNS = { ArrowLeft: -1, KeyQ: -1, ArrowRight: 1, KeyE: 1 };
const WALL = { KeyZ: -1, KeyX: 1 };
// The TS Labs joystick (tslabs/src/stick.ts): how far the knob travels, and where a run begins and ends.
const REACH = 44;
const RUN_FROM = 72;
const RUN_UNTIL = 58;
const DEAD = 0.14;

/**
 * Keyboard, mouse, wheel and touch. With the mouse free it points at things and drags to look around;
 * a click on nothing captures it, as in TS Labs, and then the middle of the screen does the pointing.
 */
export class Controls {
  active = false;
  touch = window.matchMedia("(pointer: coarse)").matches;
  /** Set by the buttons that turn the head, for as long as they are held: -1, 0 or 1. */
  button = 0;
  /** Where the visitor points, -1..1 both ways, or null when nowhere in particular. */
  pointer = null;
  #canvas;
  #pad;
  #events;
  #held = new Set();
  #stick = { x: 0, y: 0, run: false };
  #padPointer = -1;
  #lookPointer = -1;
  #origin = { x: 0, y: 0 };
  #last = { x: 0, y: 0 };
  #travelled = 0;
  #downAt = 0;
  #retry = 0;
  #off = new AbortController();

  constructor(canvas, pad, events) {
    this.#canvas = canvas;
    this.#pad = pad;
    this.#events = events;
    const { signal } = this.#off;
    const on = (target, type, run, options) => target.addEventListener(type, run, { signal, ...options });
    on(window, "pointerdown", (e) => this.#notice(e.pointerType), { capture: true });
    on(window, "keydown", (e) => this.#key(e));
    on(window, "keyup", (e) => this.#held.delete(e.code));
    on(window, "blur", () => this.release());
    on(document, "pointerlockchange", () => {
      if (this.locked) this.#held.delete("Escape");
      events.lock(this.locked);
    });
    on(canvas, "pointerdown", (e) => this.#down(e));
    on(window, "pointermove", (e) => this.#move(e));
    on(window, "pointerup", (e) => this.#up(e));
    on(window, "pointercancel", (e) => this.#up(e));
    on(canvas, "pointerleave", () => (this.pointer = null));
    on(canvas, "contextmenu", (e) => e.preventDefault());
    on(
      canvas,
      "wheel",
      (e) => {
        if (e.ctrlKey) return; // browser zoom
        e.preventDefault();
        if (this.active) events.wheel(e);
      },
      { passive: false },
    );
  }

  get locked() {
    return document.pointerLockElement === this.#canvas;
  }
  get walk() {
    let { x, y } = this.#stick;
    for (const code of this.#held) {
      const move = MOVES[code];
      if (move) {
        x += move[0];
        y += move[1];
      }
    }
    const l = Math.hypot(x, y);
    return l > 1 ? [x / l, y / l] : [x, y];
  }
  get running() {
    return this.#held.has("ShiftLeft") || this.#held.has("ShiftRight") || this.#stick.run;
  }
  get lifting() {
    return this.#held.has("Space");
  }
  #sum(keys) {
    let sum = 0;
    for (const code of this.#held) sum += keys[code] ?? 0;
    return clamp(sum, -1, 1);
  }
  /** Which way the head turns, and which way the wall moves: -1, 0 or 1. */
  get turning() {
    return clamp(this.button + this.#sum(TURNS), -1, 1);
  }
  get scrolling() {
    return this.#sum(WALL);
  }
  get dragging() {
    return this.#lookPointer >= 0;
  }

  /** Browsers refuse a new capture for about a second after Esc, so try once more. */
  capture() {
    window.clearTimeout(this.#retry);
    if (this.touch || this.locked || !this.#canvas.requestPointerLock) return;
    const ask = () => Promise.resolve(this.#canvas.requestPointerLock());
    ask().catch(() => {
      this.#retry = window.setTimeout(() => {
        if (this.active && !this.locked) ask().catch(() => undefined); // dragging still works
      }, 1300);
    });
  }
  free() {
    window.clearTimeout(this.#retry);
    this.release();
    if (this.locked) document.exitPointerLock();
  }
  release() {
    this.#held.clear();
    this.button = 0;
    this.#lookPointer = -1;
    this.#dropStick();
  }
  dispose() {
    this.free();
    this.#off.abort();
  }

  #key(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const at = e.target instanceof Element ? e.target : null;
    if (at?.closest("input, textarea, select, [contenteditable]")) return;
    if ((e.code === "Space" || e.code === "Enter") && at?.closest("a, button")) return;
    if (e.code === "Slash" || e.code === "KeyF") {
      e.preventDefault();
      this.#events.find();
      return;
    }
    if (!this.active) return;
    if (e.code === "Enter" && !e.repeat) {
      this.#events.click(this.locked ? null : this.pointer);
      return;
    }
    if (e.code === "KeyR" && !e.repeat) this.#events.about();
    if (e.code in MOVES || e.code in TURNS || e.code === "Space") e.preventDefault();
    this.#held.add(e.code);
    this.#events.awake();
  }
  #notice(kind) {
    const fingers = kind === "touch";
    if (fingers === this.touch) return;
    this.touch = fingers;
    this.pointer = null;
    this.release();
    if (fingers && this.locked) document.exitPointerLock();
    this.#events.mode(fingers);
  }
  #spot(e) {
    return { x: (e.clientX / window.innerWidth) * 2 - 1, y: 1 - (e.clientY / window.innerHeight) * 2 };
  }
  #down(e) {
    this.#events.awake();
    if (!this.active || (e.pointerType === "mouse" && e.button !== 0)) return;
    if (this.locked) {
      this.#events.click(null);
      return;
    }
    if (this.touch && this.#padPointer < 0 && this.#takeStick(e)) return;
    if (this.#lookPointer >= 0) return;
    this.#lookPointer = e.pointerId;
    this.#last = { x: e.clientX, y: e.clientY };
    this.#travelled = 0;
    this.#downAt = performance.now();
  }
  #move(e) {
    if (this.locked) {
      // Some systems report a single wild jump when the mouse is captured.
      if (this.active && Math.abs(e.movementX) < 260 && Math.abs(e.movementY) < 260) this.#events.look(e.movementX, e.movementY);
      return;
    }
    if (!this.touch) this.pointer = e.target === this.#canvas ? this.#spot(e) : null;
    if (!this.active) return;
    if (e.pointerId === this.#padPointer) this.#pushStick(e);
    else if (e.pointerId === this.#lookPointer) {
      const dx = e.clientX - this.#last.x;
      const dy = e.clientY - this.#last.y;
      this.#last = { x: e.clientX, y: e.clientY };
      this.#travelled += Math.abs(dx) + Math.abs(dy);
      if (this.#travelled > 5) this.#events.look(dx * 2.1, dy * 2.1);
    }
  }
  #up(e) {
    if (e.pointerId === this.#padPointer) this.#dropStick();
    if (e.pointerId !== this.#lookPointer) return;
    this.#lookPointer = -1;
    const tap = this.#travelled < 10 && performance.now() - this.#downAt < 400;
    if (tap && this.active && e.type === "pointerup") this.#events.click(this.#spot(e));
  }

  /** The joystick rests in its corner, but slides under a thumb that lands near it. */
  #takeStick(e) {
    const pad = this.#pad;
    const half = pad.offsetWidth / 2;
    const home = { x: pad.offsetLeft + half, y: pad.offsetTop + half };
    const onPad = Math.hypot(e.clientX - home.x, e.clientY - home.y) <= half;
    const nearby = e.clientX < window.innerWidth * 0.4 && e.clientY > window.innerHeight * 0.62;
    if (!onPad && !nearby) return false;
    this.#padPointer = e.pointerId;
    this.#origin = home;
    if (!onPad) {
      this.#origin = { x: Math.max(e.clientX, half + 8), y: Math.min(e.clientY, window.innerHeight - half - 8) };
      pad.style.transform = `translate(${this.#origin.x - home.x}px, ${this.#origin.y - home.y}px)`;
    }
    pad.classList.add("held", "used");
    this.#pushStick(e);
    return true;
  }
  #pushStick(e) {
    const dx = e.clientX - this.#origin.x;
    const dy = e.clientY - this.#origin.y;
    const far = Math.hypot(dx, dy) || 1;
    const held = Math.min(far / REACH, 1);
    const power = clamp((held - DEAD) / (1 - DEAD));
    this.#stick = { x: (dx / far) * power, y: (-dy / far) * power, run: far > (this.#stick.run ? RUN_UNTIL : RUN_FROM) };
    this.#pad.querySelector(".knob").style.transform = `translate(${(dx / far) * held * REACH}px, ${(dy / far) * held * REACH}px)`;
    this.#pad.classList.toggle("run", this.#stick.run);
  }
  #dropStick() {
    this.#padPointer = -1;
    this.#stick = { x: 0, y: 0, run: false };
    this.#pad.classList.remove("held", "run");
    this.#pad.style.transform = "";
    this.#pad.querySelector(".knob").style.transform = "";
  }
}
