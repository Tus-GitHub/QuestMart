import { PerspectiveCamera, Quaternion, Raycaster, Scene, Vector2, Vector3 } from "three";
import {
  ARRIVAL, arrivalFov, between, clamp, damp, fromPavilion, gateCrossed, GATE_Z, keepIn, PAD, padAt, PAVILIONS, PLACES, push, RADIUS,
  ROW_HEIGHTS, SCREEN, sellView, smooth, walkingFov, WALL_Z, wheelColumns,
} from "./plan.mjs";
import { FONT, makeShared, PULSES } from "./look.mjs";
import { Pipeline } from "./pipeline.mjs";
import { Controls } from "./controls.mjs";
import { Walker } from "./walker.mjs";
import { Sound } from "./sound.mjs";
import { buildWorld } from "./world.mjs";
import { blankDraft, Places } from "./places.mjs";
import { Shelf, Showpiece } from "./shelf.mjs";
import { Desk, Title } from "./desk.mjs";
import { gameTile, MARKET, openShelf } from "./stock.mjs";

export const FIND = "Search";
const PLACE = "questmart:hall-place:v2";
const SOUND = "questmart:hall-sound:v1";
/** Each step down trades sharpness for speed, as in TS Labs. This world only steps down when it has to. */
const LEVELS = [
  { samples: 4, ratio: 1.5 },
  { samples: 0, ratio: 1.25 },
  { samples: 0, ratio: 1 },
  { samples: 0, ratio: 0.85 },
  { samples: 0, ratio: 0.7 },
  { samples: 0, ratio: 0.55 },
];
// A phone packs two or three screen pixels into each CSS pixel, so every pixel left out shows as blur.
// Its ladder starts sharp, and stops while the covers can still be read.
const TOUCH_LEVELS = [
  { samples: 0, ratio: 2 },
  { samples: 0, ratio: 1.6 },
  { samples: 0, ratio: 1.3 },
];

const read = (store, key) => {
  try {
    return window[store].getItem(key);
  } catch {
    return null;
  }
};
const write = (store, key, value) => {
  try {
    window[store].setItem(key, value);
  } catch {
    /* Private windows may refuse storage; nothing here depends on it. */
  }
};

/**
 * The walk-in world. `tell` receives everything the page around it should show; `go` is called once the
 * picture has left the world.
 */
export async function openHall({ canvas, pad, compass, shelves, featured, arrival, still, tell, go, early }) {
  const small = window.matchMedia("(pointer: coarse)").matches;
  const pipeline = new Pipeline(canvas);
  const { renderer } = pipeline;
  let disposed = false;
  // Lettering is drawn into textures, so the font has to be here first.
  await Promise.race([
    Promise.all([document.fonts.load(`800 100px ${FONT}`), document.fonts.load(`500 40px ${FONT}`)]).catch(() => undefined),
    new Promise((resolve) => setTimeout(resolve, 3000)),
  ]);

  const shared = makeShared();
  shared.uTime.value = 5;
  const scene = new Scene();
  const camera = new PerspectiveCamera(ARRIVAL.fov, 1, 0.1, 520);
  const { stock, pictures } = early ?? openShelf(shelves[0]);
  const sound = new Sound(!arrival.quiet && read("localStorage", SOUND) !== "off");
  const room = buildWorld(shared, { games: featured, small });
  const places = new Places(shared, { still, small });
  const shelf = new Shelf(shared, stock, { small, still, pictures, onColumn: (i) => sound.tick(i) });
  const desk = new Desk(shared, [...shelves, MARKET, FIND]);
  const title = new Title(shared);
  const piece = new Showpiece(shared, { small, still });
  scene.add(room.group, places.group, shelf.reflection, shelf.group, desk.group, title.group, piece.mesh);

  /* ---- What the page is told ---- */
  let shown = "";
  function report() {
    const name = stock.search ? `“${stock.search}”` : stock.market ? MARKET : stock.shelf === "All games" ? "New games" : stock.shelf;
    title.set(stock.failed && stock.tiles.length === 1 ? "Did not load" : name);
    const next = { shelf: stock.shelf, search: stock.search, count: stock.count, loading: stock.loading, message: stock.message, failed: stock.failed, short: !stock.more && shelf.last === 0 };
    const key = JSON.stringify(next);
    if (key !== shown) tell({ stock: next });
    shown = key;
  }

  /* ---- Size and speed ---- */
  let state = "load"; // load, live, trip, open, sell, leave
  const levels = small ? TOUCH_LEVELS : LEVELS;
  // A tablet has several times a phone's pixels to fill, so it starts one step down.
  let level = small ? Number(Math.min(window.innerWidth, window.innerHeight) > 600) : pipeline.strong ? 0 : 1;
  let fov = 70;
  function fit() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const { samples, ratio } = levels[level];
    const screen = window.devicePixelRatio || 1;
    pipeline.setSamples(samples);
    pipeline.resize(w, h, Math.min(screen, 2), ratio < 1 ? ratio : Math.min(screen, ratio));
    camera.aspect = w / h;
    fov = walkingFov(camera.aspect);
    if (state === "sell") layForm();
  }
  let slow = 0;
  let counted = 0;
  function watchSpeed(ms) {
    if (ms > 21) slow++;
    if (++counted < 60) return;
    if (slow > 40 && level < levels.length - 1) {
      level++;
      fit();
    }
    slow = counted = 0;
  }

  /* ---- Moving about ---- */
  let nextPulse = 0;
  const shock = (x, z, strength) => {
    shared.uPulse.value[nextPulse].set(x, z, 0, strength);
    nextPulse = (nextPulse + 1) % PULSES;
  };
  const walker = new Walker({
    step(x, z, speed) {
      shock(x, z, 0.1 + speed * 0.12);
      sound.step(speed);
    },
    land(x, z, force) {
      shock(x, z, clamp(force / 8, 0.2, 0.9));
      sound.land(force);
    },
  });
  walker.steady = still;

  /** Resolves once the wall is stocked, or after a few seconds on a slow line. */
  let stocked = () => undefined;
  const ready = new Promise((resolve) => (stocked = resolve));
  let settling = arrival.fromLab && !still ? 0 : 1; // 0 is the arrival picture, 1 is walking
  let hovered = null;
  let door = null;
  let locked = false;
  let leaving = null;
  let woke = false;
  /** How far the visitor has looked around; the hint about it goes away after that. */
  let turned = 0;
  let looked = false;
  /** On the way to a place: from, to, how far along, and what to do there. */
  let trip = null;
  /** 0 is the visitor's own eyes, 1 is in front of the sell screen. */
  let atForm = 0;
  let litPad = null; // the light the visitor stands in
  /** A page of the shop lies over the world. From `coveredFrom` on, one picture a second is enough. */
  let covered = false;
  let coveredFrom = Infinity;

  const controls = new Controls(canvas, pad, {
    look(dx, dy) {
      if (state !== "live") return;
      walker.look(dx, dy);
      turned += Math.abs(dx) + Math.abs(dy);
    },
    about: () => about(),
    wheel: (e) => push(shelf.reel, wheelColumns(e)),
    click: (at) => {
      if (state !== "live") return;
      const target = aimAt(at);
      if (target) select(target);
      else {
        if (!controls.touch && !controls.locked) controls.capture();
        shock(walker.feet.x, walker.feet.z, 0.9);
        sound.pulse();
      }
    },
    lock(on) {
      locked = on;
      tell({ locked: on });
    },
    mode: (touch) => tell({ touch }),
    find: () => state === "live" && find(),
    awake() {
      // Browsers only allow sound after a click or a key press.
      if (woke || covered) return;
      woke = true;
      sound.start();
    },
  });
  tell({ touch: controls.touch, sound: sound.enabled });

  const ray = new Raycaster();
  const spot = new Vector2();
  /** What is under the pointer, or under the middle of the screen when the mouse is captured. */
  function aimAt(at) {
    ray.setFromCamera(at ? spot.set(at.x, at.y) : spot.set(0, 0), camera);
    const [hit] = ray.intersectObjects([...shelf.meshes.filter((m) => m.visible), ...desk.meshes, ...room.cases, ...places.screens], false);
    return hit?.object.userData.target ?? null;
  }

  function find() {
    controls.free();
    tell({ finding: true });
  }
  function show(name, search = "") {
    if (name === stock.shelf && search.trim() === stock.search && !stock.failed) return;
    stock.show(name, search);
    shock(walker.feet.x, walker.feet.z, 0.7);
    sound.pulse();
  }
  function select(target) {
    if (target.kind === "place") return visit(target.place);
    if (target.kind === "tab") return target.label === FIND ? find() : show(target.label);
    const tile = target.kind === "case" ? gameTile(target.game) : target.tile;
    if (tile.kind === "retry") return stock.retry();
    if (tile.kind === "none") return find();
    if (tile.kind === "sell") return visit("sell");
    state = "open";
    relock = controls.locked;
    controls.active = false;
    controls.free();
    shelf.reel.speed = 0;
    piece.open(tile, target.object, shelf.picture(tile));
    sound.lift(true);
    tell({ open: tile });
  }
  let relock = false;
  function close({ capture = true } = {}) {
    if (state !== "open") return;
    state = "live";
    controls.active = !covered;
    piece.close();
    sound.lift(false);
    tell({ open: null });
    if (relock && capture) controls.capture();
  }

  /* ---- Places ---- */
  function about() {
    if (state !== "live") return;
    walker.turn(Math.PI);
    turned = 999;
  }
  /** Carries the visitor to a place, over whatever stands in between. */
  function visit(name) {
    if (state === "open") close({ capture: false });
    if (state !== "live") return;
    const to = PLACES[name];
    const { feet, yaw, pitch } = walker;
    const far = Math.hypot(to.x - feet.x, to.z - feet.z);
    const arrive = name === "sell" ? openForm : null;
    if (name === "market") show(MARKET);
    controls.free();
    settling = 1;
    trip = {
      from: { x: feet.x, y: feet.y, z: feet.z, yaw, pitch },
      to,
      turn: between(yaw, to.yaw),
      rise: Math.min(9, far * 0.22),
      seconds: still ? 0.01 : clamp(0.7 + far / 34, 0.7, 2.2),
      t: 0,
      arrive,
    };
    state = "trip";
    controls.active = false;
    if (far > 6) sound.leave(false);
  }
  function travel(dt) {
    const { from, to } = trip;
    const t = (trip.t = clamp(trip.t + dt / trip.seconds));
    const e = smooth(0, 1, t);
    const x = from.x + (to.x - from.x) * e;
    const z = from.z + (to.z - from.z) * e;
    walker.carry(x, from.y * (1 - e) + Math.sin(e * Math.PI) * trip.rise, z, from.yaw + trip.turn * smooth(0, 0.85, t), from.pitch + (to.pitch - from.pitch) * e - Math.sin(e * Math.PI) * 0.16);
    if (t < 1) return;
    const { arrive } = trip;
    trip = null;
    state = "live";
    controls.active = !covered;
    litPad = padAt(x, z);
    shock(x, z, 0.6);
    arrive?.();
  }
  /** What stepping into one of the lights does. */
  function stepIn(name) {
    if (name === "sell") openForm();
    else visit("market");
  }

  const seat = { at: new Vector3(), turn: new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), PAVILIONS.sell.turn) };
  /** Finds the spot in front of the sell screen, and tells the page where on the window that screen is. */
  function layForm() {
    const view = sellView(camera.aspect, fov);
    const spot = fromPavilion("sell", view.x, view.z);
    seat.at.set(spot.x, view.y, spot.z);
    let form = null;
    if (!view.tall) {
      const away = view.z - SCREEN.z;
      const pixels = window.innerHeight / (2 * Math.tan((fov * Math.PI) / 360) * away);
      form = {
        left: window.innerWidth / 2 + (-SCREEN.width / 2 - view.x) * pixels,
        top: window.innerHeight / 2 - (SCREEN.y + SCREEN.height / 2 - view.y) * pixels,
        width: SCREEN.width * pixels,
        height: SCREEN.height * pixels,
      };
    }
    tell({ form });
  }
  function openForm() {
    if (state !== "live") return;
    state = "sell";
    controls.active = false;
    controls.free();
    layForm();
    sound.lift(true);
    tell({ selling: true });
  }
  function closeForm() {
    if (state !== "sell") return;
    state = "live";
    controls.active = !covered;
    litPad = padAt(walker.feet.x, walker.feet.z); // it opens again when stepped into again
    sound.lift(false);
    tell({ selling: false });
  }
  /** The copy has been published: up it goes, and the visitor along to see it land. */
  function sold() {
    if (state !== "sell") return;
    closeForm();
    places.launch(new Vector3(0, ROW_HEIGHTS[0], WALL_Z - RADIUS + 0.6));
    visit("games");
    setTimeout(() => {
      if (disposed) return;
      stock.show(MARKET);
      shock(0, WALL_Z - RADIUS + 1, 0.9);
      sound.coin(3);
    }, still ? 300 : 1900);
  }

  /* ---- Leaving ---- */
  function remember() {
    const { feet, yaw, pitch } = walker;
    write("sessionStorage", PLACE, JSON.stringify({ x: feet.x, z: feet.z, yaw, pitch, shelf: stock.shelf, search: stock.search, at: Math.round(shelf.reel.at), when: Date.now() }));
  }
  /** Rushes out through a gate, or straight on when a link was pressed. `to` is an address of this site or "lab". */
  function leave({ to }) {
    if (state === "leave") return;
    if (state === "open") close({ capture: false });
    if (state === "sell") closeForm();
    trip = null;
    state = "leave";
    remember();
    controls.active = false;
    controls.free();
    tell({ leaving: true, open: null, finding: false, selling: false });
    sound.leave(to === "lab");
    const light = document.documentElement.dataset.scheme === "light";
    leaving = { to, t: 0, paper: to === "lab" ? "#03060b" : light ? "#f3f5f7" : "#0c0f13", yaw: walker.yaw, seconds: still ? 0.25 : 0.95 };
  }
  function comeBack() {
    leaving = null;
    pipeline.setWarp(0);
    pipeline.setFade(0);
    if (walker.feet.z > GATE_Z - 2) walker.place(0, GATE_Z - 6, 0, ARRIVAL.pitch);
    state = "live";
    controls.active = !covered;
    tell({ leaving: false });
  }

  /* ---- Drawing ---- */
  const marks = [...compass.querySelectorAll("[data-x]")].map((node) => ({ node, x: Number(node.dataset.x), z: Number(node.dataset.z) }));
  /** Every place button has an arrow that points to its place from here. */
  function turnCompass() {
    for (const { node, x, z } of marks) {
      const to = Math.atan2(-(x - camera.position.x), -(z - camera.position.z));
      node.style.transform = `rotate(${between(to, walker.yaw).toFixed(3)}rad)`;
    }
  }
  const ripple = (x, z) => {
    let k = 0;
    if (still) return k;
    for (const p of shared.uPulse.value) {
      if (p.w <= 0) continue;
      const d = Math.hypot(x - p.x, z - p.y) - p.z * 9;
      k += p.w * Math.exp(-d * d * 0.55) * Math.exp(-p.z * 0.9);
    }
    return Math.min(1, k);
  };
  const pads = { sell: fromPavilion("sell", 0, PAD.z), market: fromPavilion("market", 0, PAD.z) };
  /** The place whose way in is right ahead, for the line that says what it does. */
  function doorAhead() {
    if (state !== "live" || settling < 1) return null;
    const { x, z } = walker.feet;
    if (z > GATE_Z - 9 && Math.abs(x) < 6 && Math.cos(walker.yaw) < 0) return "lab";
    return ["sell", "market"].find((name) => Math.hypot(x - pads[name].x, z - pads[name].z) < 8) ?? null;
  }
  const forward = new Vector3();
  let cursor = "";
  let last = 0;
  let frame = 0;
  let lost = false;

  function tick(now) {
    if (disposed || lost) return;
    frame = requestAnimationFrame(tick);
    if (now > coveredFrom && now - last < 1000) return;
    const ms = now - last;
    last = now;
    const dt = clamp(ms / 1000, 0.0001, 0.05);
    // The clock starts with the visitor, so the first live frame matches the arrival picture.
    const waiting = state === "load" || arrival.picture;
    const time = (shared.uTime.value += waiting ? 0 : dt);
    for (const p of shared.uPulse.value) {
      p.z += dt;
      if (p.z > 5) p.w = 0;
    }

    if (state === "leave") {
      leaving.t += dt / leaving.seconds;
      const t = clamp(leaving.t);
      const rushing = still ? 0 : Math.sin(t ** 1.3 * Math.PI);
      walker.aim(camera, fov);
      camera.getWorldDirection(forward).setY(0).normalize();
      if (!still) camera.position.addScaledVector(forward, t * t * 2.4);
      camera.fov += rushing * 30;
      pipeline.setWarp(rushing * 0.85);
      pipeline.setFade(smooth(still ? 0 : 0.45, 1, t), leaving.paper);
      if (leaving.t >= 1 && !leaving.gone) {
        leaving.gone = true;
        go(leaving.to);
      }
    } else {
      if (state === "live" && controls.scrolling) push(shelf.reel, controls.scrolling * dt * 4.5);
      if (state === "live" && controls.turning) turned += dt * 400;
      if (!looked && turned > 260) tell({ looked: (looked = true) });
      if (state === "trip") travel(dt);
      else walker.update(dt, state === "live" ? controls : null, keepIn);
      if (settling < 1 && state !== "load") {
        // Carried on a little by the speed of the way in, until the visitor takes over.
        settling = Math.min(1, settling + dt / 2);
        const [side, ahead] = controls.walk;
        if (!side && !ahead) walker.velocity.z = Math.min(walker.velocity.z, -4.6 * (1 - smooth(0.25, 1, settling)));
      }
      walker.aim(camera, fov);
      if (settling < 1) camera.fov += (arrivalFov(camera.aspect) - fov) * (1 - smooth(0, 1, settling));
      if (state === "live" && walker.feet.y < 4 && gateCrossed(walker.before, walker.feet)) leave({ to: "lab" });
      if (state === "live") {
        const light = walker.feet.y < 1.5 ? padAt(walker.feet.x, walker.feet.z) : null;
        if (light !== litPad) {
          litPad = light;
          if (light) stepIn(light);
        }
      }
      const seated = state === "sell" ? 1 : 0;
      atForm = still ? seated : damp(atForm, seated, seated ? 4.2 : 6, dt);
      if (Math.abs(seated - atForm) < 0.002) atForm = seated;
      if (atForm > 0) {
        camera.position.lerp(seat.at, atForm);
        camera.quaternion.slerp(seat.turn, atForm);
      }
    }
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();

    const target = state === "live" && (controls.locked || controls.pointer) ? aimAt(controls.locked ? null : controls.pointer) : null;
    if (target?.object !== hovered) {
      hovered = target?.object ?? null;
      tell({ aimed: target?.tile?.name ?? target?.game?.name ?? target?.label ?? "" });
    }
    const hand = controls.dragging ? "grabbing" : hovered ? "pointer" : "grab";
    if (hand !== cursor) canvas.style.cursor = cursor = hand;
    const near = doorAhead();
    if (near !== door) tell({ door: (door = near) });

    for (const i of state === "live" && walker.feet.y < 2 ? room.collect(walker.feet.x, walker.feet.z) : []) {
      sound.coin(i);
      shock(walker.feet.x, walker.feet.z, 0.3);
    }
    shared.uDim.value = damp(shared.uDim.value, state === "open" ? 1 : 0, still ? 60 : 5, dt);
    room.update(waiting ? 0 : dt, time, still, pipeline.size.y);
    shelf.update(dt, { hovered, open: piece.busy ? piece.tile?.key : null, ripple, max: state === "load" ? 8 : small ? 1 : 2, opening: state === "load" });
    if (state === "load" && shelf.stocked) stocked();
    desk.update(dt, stock.search ? FIND : stock.shelf, hovered);
    title.update();
    places.update(waiting ? 0 : dt, time, hovered, state === "sell");
    piece.update(dt, camera, controls.pointer, time);
    sound.drift(walker.feet.y, clamp(Math.abs(shelf.reel.speed) / 14));
    turnCompass();

    renderer.setRenderTarget(pipeline.frame);
    renderer.clear(true, true, true);
    renderer.render(scene, camera);
    pipeline.present(time);
    if (state === "live" && settling >= 1 && !covered) watchSpeed(ms);
  }

  /* ---- First light ---- */
  let place = null;
  try {
    place = JSON.parse(read("sessionStorage", PLACE));
  } catch {
    /* Nothing worth keeping. */
  }
  if (place && !arrival.fromLab && !arrival.picture && Date.now() - place.when < 30 * 60_000 && [place.x, place.z, place.yaw, place.pitch, place.at].every(Number.isFinite)) {
    // Back from a listing or another page: the same spot, the same shelf.
    const kept = keepIn(place.x, place.z);
    litPad = padAt(kept.x, kept.z);
    walker.place(kept.x, kept.z, place.yaw, clamp(place.pitch, -1, 1));
    const name = [...shelves, MARKET].includes(place.shelf) ? place.shelf : shelves[0];
    const search = String(place.search ?? "").trim();
    if (name !== stock.shelf || search !== stock.search) stock.show(name, search);
    const { edition } = stock;
    const waitForIt = () => {
      if (disposed || stock.edition !== edition) return;
      if (!shelf.started) return void setTimeout(waitForIt, 60);
      if (stock.tiles.length && shelf.last >= Math.min(place.at, 60)) shelf.reel.at = place.at;
      else if (stock.more && !stock.failed && place.at <= 60) {
        if (!stock.loading) void stock.load();
        setTimeout(waitForIt, 120);
      }
    };
    if (place.at > 0) setTimeout(waitForIt, 200);
  } else {
    walker.place(ARRIVAL.x, ARRIVAL.z, ARRIVAL.yaw, ARRIVAL.pitch);
  }
  stock.listen(report);
  report();
  const listeners = new AbortController();
  const { signal } = listeners;
  window.addEventListener("resize", fit, { signal });
  window.addEventListener("pagehide", () => state !== "load" && remember(), { signal });
  window.addEventListener("pageshow", (e) => e.persisted && leaving && comeBack(), { signal });
  document.addEventListener(
    "visibilitychange",
    () => {
      slow = counted = 0;
      if (document.hidden) {
        controls.release();
        sound.rest();
      } else if (!covered) sound.wake();
    },
    { signal },
  );
  canvas.addEventListener(
    "webglcontextlost",
    (e) => {
      e.preventDefault();
      if (disposed) return;
      lost = true;
      controls.active = false;
      controls.free();
      sound.rest();
      tell({ status: "flat" });
    },
    { signal },
  );

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (state !== "load" && state !== "leave") remember();
    cancelAnimationFrame(frame);
    listeners.abort();
    controls.dispose();
    sound.dispose();
    stock.dispose();
    shelf.dispose();
    scene.traverse((o) => {
      o.geometry?.dispose();
      for (const m of [o.material].flat().filter(Boolean)) {
        m.map?.dispose();
        m.uniforms?.uMap?.value?.dispose();
        m.dispose();
      }
    });
    pipeline.dispose();
  }

  const hall = {
    ready,
    begin() {
      if (state !== "load" || disposed) return;
      state = "live";
      controls.active = !arrival.picture && !covered;
    },
    show,
    close,
    leave,
    comeBack,
    visit,
    about,
    closeForm,
    sold,
    /** Holds the head turning one way (-1, 1) until told to stop (0). */
    turn(way) {
      controls.button = way;
    },
    /** Shows the copy being described beside the sell screen; null for a blank one. */
    draft(tile) {
      if (tile) places.show({ ...blankDraft, ...tile }, tile.art?.length ? shelf.picture(tile) : Promise.resolve(null));
      else places.show(blankDraft, Promise.resolve(null));
    },
    retry: () => stock.retry(),
    push: (columns) => push(shelf.reel, columns),
    setSound(on) {
      woke = true;
      sound.toggle(on);
      write("localStorage", SOUND, on ? "on" : "off");
      tell({ sound: on });
    },
    find,
    /** Quiet and still while a page of the shop lies over the world. */
    rest(on) {
      if (on === covered) return;
      covered = on;
      coveredFrom = on ? performance.now() + 1500 : Infinity;
      if (state === "live") controls.active = !on && !arrival.picture;
      if (on) {
        controls.free();
        sound.rest();
      } else sound.wake();
    },
    dispose,
    get locked() {
      return locked;
    },
  };
  if (process.env.NODE_ENV === "development") window.__hall = { ...hall, walker, shelf, stock, camera, pipeline, renderer, shared, select, aimAt, controls, get state() { return state; }, get level() { return level; } };

  fit();
  // Compile everything before the first frame, so it never stutters into view.
  walker.aim(camera, fov);
  camera.updateMatrixWorld();
  const passes = pipeline.compile();
  // For the target it is drawn into, or everything would be compiled a second time on the first frame.
  renderer.setRenderTarget(pipeline.frame);
  await renderer.compileAsync(scene, camera);
  renderer.setRenderTarget(null);
  await passes;
  if (disposed) return hall;
  last = performance.now();
  frame = requestAnimationFrame(tick);
  setTimeout(stocked, 4000);
  return hall;
}
