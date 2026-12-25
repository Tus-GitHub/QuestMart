// Map of the walk-in world: an island on the TS Labs lake, with the games on one great curved wall and
// a place to sell and a place to browse on either side. Pure maths, no three.js, so it can be tested.
// Angles are in radians, 0 straight ahead (-z), positive clockwise. Distances are in metres.

const DEG = Math.PI / 180;
/** The wall is an arc of a circle around (0, WALL_Z), open towards the visitor. */
export const RADIUS = 32;
export const WALL_Z = -8;
export const COLUMNS = 14;
export const ROWS = 2;
/** A card on the wall: the canvas it is drawn on, how much of that is cover art, and its size in the world. */
export const CARD = { width: 616, height: 470, art: 336 };
export const TILE = { width: 5.5, height: (5.5 * CARD.height) / CARD.width };
export const PITCH = 5.9 / RADIUS;
/** Half the angle the wall covers. */
export const HALF_WALL = (COLUMNS / 2) * PITCH;
/** Heights of the rows, low enough to read. The first is nearest eye level, so short shelves fill from there. */
export const ROW_HEIGHTS = [1.65 + TILE.height / 2, 1.95 + TILE.height * 1.5];
/** Where the wall's top rail runs, just above the cards. */
export const WALL_TOP = ROW_HEIGHTS[ROWS - 1] + TILE.height / 2 + 0.75;
/** How far the island reaches; past it is the lake. */
export const LAND = 54;
export const GATE_Z = 47;
export const HALF_DOOR = 3.2;

/** Where the visitor stands when arriving, exactly as in public/hall/arrival.webp. */
export const ARRIVAL = { x: 0, z: 35, yaw: 0, pitch: 0.12, fov: 70, aspect: 1.6 };

/** The two pavilions. `turn` is how far each one faces away from +z, as three.js turns things. */
export const PAVILIONS = {
  sell: { x: -27, z: 2, turn: Math.atan2(27, 19) },
  market: { x: 27, z: 2, turn: Math.atan2(-27, 19) },
};
/** In a pavilion's own space: the screen's wall, and the light on the floor that switches it on. */
export const SCREEN = { width: 6.4, height: 5.4, y: 3.5, z: -2.6 };
export const PAD = { z: 3.4, radius: 1.7 };
/** The copy being sold floats here, beside the screen. */
export const STAGE = { x: 5.2, y: 3.7, z: -2.2, width: 3 };
export function fromPavilion(name, x, z) {
  const { x: ox, z: oz, turn } = PAVILIONS[name];
  return { x: ox + x * Math.cos(turn) + z * Math.sin(turn), z: oz - x * Math.sin(turn) + z * Math.cos(turn) };
}

/** Everywhere the "Places" buttons lead: where to stand and which way to look. */
export const PLACES = {
  games: { x: 0, z: -23.5, yaw: 0, pitch: 0.1, mark: { x: 0, z: WALL_Z - RADIUS } },
  sell: { ...fromPavilion("sell", 0, 6), yaw: PAVILIONS.sell.turn, pitch: 0.1, mark: PAVILIONS.sell },
  // Players' copies go up on the great wall, so that is where the market is looked at from.
  market: { x: 0, z: -23.5, yaw: 0, pitch: 0.1, mark: PAVILIONS.market },
  lab: { x: 0, z: GATE_Z - 8, yaw: Math.PI, pitch: 0.08, mark: { x: 0, z: GATE_Z } },
};

export const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
export const damp = (from, to, rate, dt) => to + (from - to) * Math.exp(-rate * dt);
export const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/**
 * Where a column stands. `s` runs along the wall in columns (0 to COLUMNS), left to right as seen
 * from inside. `show` fades a column out as it slides off either end.
 */
export function columnPlace(s) {
  return { angle: (s - COLUMNS / 2) * PITCH, show: clamp(Math.min(1, s + 0.5, COLUMNS + 0.5 - s)) };
}

/** A point on the wall, measured from the wall's own centre. */
export const onWall = (angle, radius = RADIUS) => ({ x: Math.sin(angle) * radius, z: -Math.cos(angle) * radius });

/**
 * How many items stand in a column, and which column the first one is in. A long shelf fills the
 * wall; a short one is spread along eye level and centred on the far side, in view on arrival.
 */
export function shelfPlan(count, hasMore) {
  if (hasMore || count >= COLUMNS * ROWS) return { rows: ROWS, first: 0, columns: Math.ceil(count / ROWS) };
  // About half the wall is in view at once, so that much fits on one row.
  const rows = clamp(Math.ceil(count / (COLUMNS / 2)), 1, ROWS);
  const columns = Math.ceil(count / rows);
  return { rows, first: Math.max(0, Math.floor((COLUMNS - columns) / 2)), columns };
}
export function itemAt(plan, column, row) {
  if (row >= plan.rows || column < plan.first) return -1;
  return (column - plan.first) * plan.rows + row;
}

/** The wall's movement: thrown by the wheel, slowed by friction, settling on a whole column. */
export function spin(reel, dt, last) {
  reel.speed *= Math.exp(-2.4 * dt);
  reel.at += reel.speed * dt;
  const bound = clamp(reel.at, 0, last);
  if (bound !== reel.at) {
    reel.speed *= Math.exp(-14 * dt);
    reel.at = damp(reel.at, bound, 9, dt);
    if (Math.abs(reel.at - bound) < 0.001) reel.at = bound;
  } else if (Math.abs(reel.speed) < 0.9) {
    reel.speed *= Math.exp(-8 * dt);
    reel.at = damp(reel.at, clamp(Math.round(reel.at), 0, last), 7, dt);
  }
  return reel;
}
export function push(reel, columns) {
  // Speed that friction turns into about this many columns of travel.
  reel.speed = clamp(reel.speed + columns * 2.4, -34, 34);
}

/** Pixels, lines and pages from a wheel or trackpad, as columns of wall. */
export function wheelColumns({ deltaX, deltaY, deltaMode }) {
  const main = Math.abs(deltaX) > Math.abs(deltaY) ? deltaX : deltaY;
  const pixels = main * (deltaMode === 1 ? 33 : deltaMode === 2 ? 600 : 1);
  return clamp(pixels / 70, -6, 6);
}

/** Solid things: thick lines from a to b. */
const line = (name, x1, x2, z, r) => {
  const a = fromPavilion(name, x1, z);
  const b = fromPavilion(name, x2, z);
  return { ax: a.x, az: a.z, bx: b.x, bz: b.z, r };
};
const post = (x, z, r) => ({ ax: x, az: z, bx: x, bz: z, r });
/** Trees around the shore: x, z, height. Clear of the wall, the gate, the pavilions and the paths. */
export const TREES = [
  [-15, 41, 5.8], [15, 42, 6.9], [-23, 44, 8.6], [25, 43, 7.5], [-32, 37, 6.9], [33, 36, 8.6], [-39, 29, 8.6], [40, 29, 6.9], [-46, 20, 7.5],
  [46, 19, 8.6], [-49, 7, 6.9], [49, 7, 7.5], [-49, -9, 8.6], [49, -11, 6.9], [-12, 47, 8], [11, 48, 5.8],
];
export const SOLID = [
  post(0, 0, 3), // the plinth in the middle
  ...[-1, 1].map((side) => post(side * (HALF_DOOR + 0.9), GATE_Z, 1)),
  ...["sell", "market"].flatMap((name) => [line(name, -4.2, 4.2, SCREEN.z - 0.4, 1.1), line(name, -5.6, -5.6, 1.6, 0.9), line(name, 7.8, 7.8, 0, 0.9)]),
  line("sell", STAGE.x, STAGE.x, STAGE.z, 1.4),
  ...TREES.map(([x, z]) => post(x, z, 0.8)),
];
const DESK = RADIUS - 6.4;
const BEHIND = RADIUS + 1.6;
function clear(x, z) {
  // Twice or more where two solid things meet in a corner.
  for (let pass = 0, moved = true; moved && pass < 12; pass++) {
    moved = false;
    for (const { ax, az, bx, bz, r } of SOLID) {
      const dx = bx - ax;
      const dz = bz - az;
      const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1));
      const px = ax + dx * t;
      const pz = az + dz * t;
      const d = Math.hypot(x - px, z - pz);
      if (d >= r - 1e-9) continue;
      moved = true;
      const k = d > 1e-4 ? r / d : 0;
      x = k ? px + (x - px) * k : px;
      z = k ? pz + (z - pz) * k : pz + r;
    }
  }
  return { x, z };
}
/** Keeps a visitor on the island and out of everything solid on it. */
export function keepIn(x, z) {
  ({ x, z } = clear(x, z));
  // The wall and its desk, solid from every side: out by the shortest way.
  const wz = z - WALL_Z;
  const d = Math.hypot(x, wz);
  const angle = Math.atan2(x, -wz);
  const end = HALF_WALL + 0.03;
  if (d > DESK && d < BEHIND && Math.abs(angle) < end) {
    const ways = [d - DESK, BEHIND - d, d * (end - Math.abs(angle))];
    const least = ways.indexOf(Math.min(...ways));
    const to = least === 2 ? { angle: Math.sign(angle) * end, r: d } : { angle, r: least ? BEHIND : DESK };
    x = Math.sin(to.angle) * to.r;
    z = WALL_Z - Math.cos(to.angle) * to.r;
  }
  const out = Math.hypot(x, z);
  if (out > LAND - 1.5) {
    x *= (LAND - 1.5) / out;
    z *= (LAND - 1.5) / out;
  }
  return { x, z };
}
/** Whether a step went through the gate back to the lab. */
export const gateCrossed = (from, to) => from.z < GATE_Z && to.z >= GATE_Z && Math.abs(to.x) < HALF_DOOR;
/** The pavilion whose light on the floor the visitor stands in, if any. */
export function padAt(x, z) {
  for (const name of ["sell", "market"]) {
    const pad = fromPavilion(name, 0, PAD.z);
    if (Math.hypot(x - pad.x, z - pad.z) < PAD.radius) return name;
  }
  return null;
}

/**
 * Where to stand so that the sell screen and the copy beside it fill the view, in the pavilion's
 * space. A tall screen has the form below, so there only the copy is framed, high up.
 */
export function sellView(aspect, fov) {
  const half = Math.tan((fov * DEG) / 2);
  if (aspect < 1.15) {
    const away = Math.max((STAGE.width * 1.25) / (2 * half * aspect), 4.6);
    return { x: STAGE.x, y: STAGE.y - away * half * 0.62, z: STAGE.z + away, tall: true };
  }
  const left = -SCREEN.width / 2;
  const right = STAGE.x + STAGE.width / 2;
  const away = Math.max((right - left) / (2 * half * aspect * 0.86), SCREEN.height / (2 * half * 0.8));
  return { x: (left + right) / 2, y: SCREEN.y + away * half * 0.05, z: SCREEN.z + away, tall: false };
}

/** The shorter way round from one direction to another. */
export const between = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** Vertical field of view that frames the room as `object-fit: cover` frames the arrival picture. */
export function arrivalFov(aspect) {
  if (aspect <= ARRIVAL.aspect) return ARRIVAL.fov;
  return (2 * Math.atan((Math.tan((ARRIVAL.fov * DEG) / 2) * ARRIVAL.aspect) / aspect)) / DEG;
}
/** Tall screens get a taller view, or too little of the wall would fit side to side. */
export const walkingFov = (aspect) => (aspect >= 1.2 ? 70 : clamp((2 * Math.atan(0.62 / aspect)) / DEG, 70, 92));

/* ---- The way in from TS Labs and back ------------------------------------------------------- */

export const HALL_PATH = "/walk";
/** Where the lab lives. (tslabs.vercel.app is somebody else's site.) */
export const LAB_HOME = "https://enter-tslabs.vercel.app/";
const LABS = ["https://enter-tslabs.vercel.app", "https://tslabs.dpdns.org", "https://www.tslabs.dpdns.org"];
/** The TS Labs address to go back to: the one the visitor came from, or the one that matches this site. */
export function labAddress(referrer, hostname) {
  const local = /^(localhost|127\.0\.0\.1)$/.test(hostname);
  try {
    const { origin } = new URL(referrer);
    if (LABS.includes(origin)) return origin + "/";
    if (local && /^http:\/\/(localhost|127\.0\.0\.1):(5190|4173)$/.test(origin)) return origin + "/";
  } catch {
    /* Opened directly, or the browser keeps the referrer to itself. */
  }
  if (local) return "http://localhost:5190/";
  return hostname.endsWith(".tslabs.dpdns.org") ? "https://tslabs.dpdns.org/" : LAB_HOME;
}
/** What the address says about how the visitor arrived. */
export function readArrival(search) {
  const params = new URLSearchParams(search);
  return {
    fromLab: params.get("from") === "tslabs",
    quiet: params.get("sound") === "off",
    picture: params.has("picture"),
    /** A page of the shop to open over the world. */
    page: params.get("page") ?? "",
  };
}
