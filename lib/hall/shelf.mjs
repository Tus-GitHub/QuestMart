import { Color, Group, Mesh, PlaneGeometry, Quaternion, ShaderMaterial, Vector3 } from "three";
import { CARD, COLUMNS, columnPlace, damp, itemAt, onWall, RADIUS, ROW_HEIGHTS, ROWS, shelfPlan, smooth, spin, TILE, WALL_Z } from "./plan.mjs";
import { board, canvasTexture, FONT, NOISE } from "./look.mjs";
import { Pictures } from "./stock.mjs";

const SLOTS = COLUMNS + 1; // one more than fits, for the column that is half way in

/** A tile appears block by block, lights up when pointed at, and has a rounded edge of its own colour. */
export function tileMaterial(shared, texture) {
  return new ShaderMaterial({
    transparent: true,
    uniforms: {
      ...shared,
      uMap: { value: texture },
      uTone: { value: new Color() },
      uShow: { value: 0 },
      uHover: { value: 0 },
      uFresh: { value: 0 },
      uSeed: { value: 0 },
      uClear: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv; varying vec3 vL;
      void main(){ vUv=uv; vec4 w=modelMatrix*vec4(position,1.); vL=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: /* glsl */ `
      varying vec2 vUv; varying vec3 vL;
      uniform sampler2D uMap; uniform vec3 uTone,uFog;
      uniform float uShow,uHover,uFresh,uSeed,uTime,uDim,uDensity,uClear;
      ${NOISE}
      void main(){
        vec2 size=vec2(${TILE.width.toFixed(3)},${TILE.height.toFixed(3)});
        vec2 p=(vUv-.5)*size, q=abs(p)-size*.5+.24;
        float d=length(max(q,0.))+min(max(q.x,q.y),0.)-.24;
        float px=max(fwidth(d),1e-4);
        vec2 cell=floor(vUv*vec2(16.,12.));
        float order=hash21(cell+uSeed)*.55+cell.x/16.*.45;
        float shown=uShow*1.25-order;
        if(shown<0.||d>px) discard;
        vec3 c=texture2D(uMap,vUv).rgb;
        c*=.86+.22*uHover;
        c+=uTone*exp(-shown*18.)*step(uShow,.999)*1.6;
        float scan=vUv.y-fract(uTime*.55)*1.4+.2;
        c+=uTone*exp(-scan*scan*900.)*uHover*.22;
        c+=uTone*uFresh*.35*exp(-abs(vUv.y-1.+uFresh)*7.);
        float rim=smoothstep(-.064-px,-.046,d);
        c=mix(c,uTone*(.55+1.3*uHover),rim*(.75+.25*uHover));
        c+=uTone*exp(d*9.)*(.10+.30*uHover);
        float fog=(1.-exp(-length(vL-cameraPosition)*uDensity*.55))*(1.-uClear);
        c=mix(c,uFog*.4,fog)*(1.-uDim*.80*(1.-uClear));
        gl_FragColor=vec4(c,smoothstep(px,-px,d));
      }`,
  });
}

function fitted(ctx, text, width) {
  if (ctx.measureText(text).width <= width) return text;
  let end = text.length;
  while (end > 1 && ctx.measureText(text.slice(0, end) + "…").width > width) end--;
  return text.slice(0, end).trimEnd() + "…";
}
/** Draws a card: the cover, then the name and price large enough to read from across the plaza. */
export function drawTile(canvas, tile, image) {
  const ctx = canvas.getContext("2d");
  const { width, height } = canvas;
  const s = width / CARD.width;
  const art = Math.round((height * CARD.art) / CARD.height);
  const text = (weight, size, stretch = "normal") => {
    ctx.font = `${weight} ${size * s}px ${FONT}`;
    if ("fontStretch" in ctx) ctx.fontStretch = stretch;
  };
  ctx.fillStyle = "#0a100e";
  ctx.fillRect(0, 0, width, height);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  if (image) {
    const scale = Math.max(width / image.naturalWidth, art / image.naturalHeight);
    const w = width / scale;
    const h = art / scale;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, (image.naturalWidth - w) / 2, (image.naturalHeight - h) / 2, w, h, 0, 0, width, art);
  } else {
    // Until the picture is here, and for tiles that have none: blocks in the game's own colour.
    ctx.fillStyle = "#101916";
    ctx.fillRect(0, 0, width, art);
    ctx.fillStyle = tile.tone;
    const step = width / 14;
    for (let i = 0; i < 14 * 8; i++) {
      const x = i % 14;
      const y = Math.floor(i / 14);
      const v = Math.sin((x + 1) * 12.9898 + (y + 1) * 78.233 + tile.name.length) * 43758.5453;
      ctx.globalAlpha = (v - Math.floor(v)) * 0.16 * (y / 8);
      ctx.fillRect(x * step, y * step, step - 2 * s, step - 2 * s);
    }
    ctx.globalAlpha = 1;
  }
  const wash = ctx.createLinearGradient(0, art, 0, height);
  wash.addColorStop(0, "#15261f");
  wash.addColorStop(1, "#070d0b");
  ctx.fillStyle = wash;
  ctx.fillRect(0, art, width, height - art);
  ctx.fillStyle = tile.tone;
  ctx.fillRect(0, art, width, 6 * s);

  const pad = 22 * s;
  const room = width - pad * 2;
  const note = !tile.game && !tile.item;
  if (note) {
    ctx.fillStyle = "#edf6f1";
    text(800, 62, "expanded");
    ctx.fillText(fitted(ctx, tile.name, room), pad, art * 0.62);
    // A whole sentence, so it may take two lines.
    text(500, 33);
    ctx.fillStyle = "#c9d8d1";
    const words = tile.line.split(" ");
    let first = words.shift();
    while (words.length && ctx.measureText(`${first} ${words[0]}`).width <= room) first += ` ${words.shift()}`;
    ctx.fillText(fitted(ctx, first, room), pad, art + 57 * s);
    if (words.length) ctx.fillText(fitted(ctx, words.join(" "), room), pad, art + 103 * s);
    return;
  }
  // A long name gets smaller lettering before it loses its end.
  ctx.fillStyle = "#ffffff";
  let size = 60;
  do text(750, size);
  while (ctx.measureText(tile.name).width > room && (size -= 4) >= 44);
  ctx.fillText(fitted(ctx, tile.name, room), pad, art + 64 * s);
  let left = pad;
  if (tile.price) {
    text(800, 40);
    const price = fitted(ctx, tile.price, width * 0.5);
    const wide = ctx.measureText(price).width + 30 * s;
    ctx.fillStyle = "#c1ef76";
    ctx.beginPath();
    ctx.roundRect(pad, art + 78 * s, wide, 48 * s, 12 * s);
    ctx.fill();
    ctx.fillStyle = "#0a160c";
    ctx.fillText(price, pad + 15 * s, art + 116 * s);
    left += wide + 20 * s;
  }
  text(500, 30);
  ctx.fillStyle = "#b9cbc3";
  ctx.fillText(fitted(ctx, tile.line, width - pad - left), left, art + 113 * s);
}

const facing = new Vector3(0, 1, 0);

/** The tiles on the wall. Columns that slide off one end of the wall come back at the other with new games. */
export class Shelf {
  group = new Group();
  reflection = new Group();
  meshes = [];
  reel = { at: 0, speed: 0 };
  #slots = [];
  #stock;
  #pictures;
  #plan = shelfPlan(0, true);
  #edition = -1;
  #still;
  #onColumn;
  #column = 0;

  constructor(shared, stock, { small, still, onColumn, pictures }) {
    this.#stock = stock;
    this.#still = still;
    this.#onColumn = onColumn;
    const width = small ? 384 : 616;
    this.#pictures = pictures ?? new Pictures(640);
    const shape = new PlaneGeometry(TILE.width, TILE.height);
    for (let i = 0; i < SLOTS * ROWS; i++) {
      const canvas = board(width, Math.round((width * CARD.height) / CARD.width));
      const material = tileMaterial(shared, canvasTexture(canvas));
      material.uniforms.uSeed.value = (i * 7.31) % 50;
      const mesh = new Mesh(shape, material);
      const twin = new Mesh(shape, material);
      mesh.renderOrder = 10;
      twin.renderOrder = 1;
      mesh.visible = twin.visible = false;
      mesh.frustumCulled = twin.frustumCulled = true;
      twin.matrixAutoUpdate = false;
      this.group.add(mesh);
      this.reflection.add(twin);
      this.meshes.push(mesh);
      this.#slots.push({ mesh, twin, canvas, material, tile: null, stale: false, painted: false, load: 0, wait: 0, lift: 0, order: 0 });
    }
    this.reflection.scale.y = -1;
    this.group.position.z = this.reflection.position.z = WALL_Z;
  }

  /** Whether the wall has been laid out at least once. */
  get started() {
    return this.#edition >= 0;
  }
  get last() {
    return Math.max(0, this.#plan.first + this.#plan.columns - COLUMNS);
  }
  /** Whether everything in front of the visitor is up, pictures included. */
  get stocked() {
    const inView = this.#slots.filter((slot) => slot.tile && slot.near);
    // A page still on its way does not matter once the wall is full.
    const waiting = this.#stock.loading && this.#stock.tiles.length < COLUMNS * ROWS;
    return this.#stock.failed || (inView.length > 0 && !waiting && inView.every((slot) => slot.painted && slot.settled && !slot.stale));
  }
  /** How many tiles must be loaded to fill the wall and a little beyond. */
  get wanted() {
    return (Math.floor(this.reel.at) + COLUMNS + 7) * ROWS;
  }

  update(dt, { hovered, open, ripple, max, opening }) {
    const stock = this.#stock;
    if (this.#edition !== stock.edition) {
      this.#edition = stock.edition;
      this.reel.at = this.reel.speed = 0;
      this.#column = 0;
    }
    this.#plan = shelfPlan(stock.tiles.length, stock.more && !stock.failed);
    spin(this.reel, dt, this.last);
    if (stock.more && stock.tiles.length < this.wanted) void stock.load();
    const { at, speed } = this.reel;
    const column = Math.round(at);
    if (column !== this.#column) {
      this.#column = column;
      this.#onColumn(column);
    }
    const base = Math.floor(at);
    const paints = [];
    this.#slots.forEach((slot, i) => {
      const lane = i % SLOTS;
      const row = Math.floor(i / SLOTS);
      const c = base + ((((lane - base) % SLOTS) + SLOTS) % SLOTS);
      const { angle, show } = columnPlace(c - at + 0.5);
      const index = itemAt(this.#plan, c, row);
      const tile = stock.tiles[index] ?? null;
      const { mesh, twin, material } = slot;
      slot.near = show > 0.5 && Math.abs(angle) < 1.5;
      if (slot.tile?.key !== tile?.key) {
        // Fade the old one out first, unless nobody can see it.
        if (slot.tile && slot.load > 0 && show > 0.05 && !this.#still) slot.load = Math.max(0, slot.load - dt * 5);
        else this.#assign(slot, tile, show > 0.6 ? Math.abs(angle) * 0.4 + row * 0.07 : 0);
      } else if (slot.painted && slot.load < 1) {
        slot.wait -= dt;
        if (slot.wait <= 0) slot.load = this.#still ? 1 : Math.min(1, slot.load + dt * 1.7);
      }
      if (opening && slot.painted) slot.load = 1; // nobody is looking yet
      const visible = Boolean(slot.tile) && slot.load > 0 && show > 0.02 && slot.tile.key !== open;
      if (slot.stale && slot.tile) {
        slot.order = show < 0.02 ? 99 : slot.painted ? 50 + Math.abs(angle) : Math.abs(angle);
        paints.push(slot);
      }
      mesh.visible = twin.visible = visible;
      if (!visible) return;
      const wave = ripple(Math.sin(angle) * RADIUS, WALL_Z - Math.cos(angle) * RADIUS);
      slot.lift = damp(slot.lift, mesh === hovered ? 1 : 0, 10, dt);
      const spot = onWall(angle, RADIUS - 0.12 - slot.lift * 1.8 - wave * 1.1);
      // The bottom row also rises, clear of the tabs below it.
      mesh.position.set(spot.x, ROW_HEIGHTS[row] + (row ? 0 : slot.lift * 0.4), spot.z);
      mesh.quaternion.setFromAxisAngle(facing, -angle - (this.#still ? 0 : speed * 0.02));
      mesh.scale.setScalar(1 + slot.lift * 0.14);
      mesh.updateMatrix();
      twin.matrix.copy(mesh.matrix);
      twin.matrixWorldNeedsUpdate = true;
      const u = material.uniforms;
      u.uShow.value = slot.load * smooth(0, 1, show);
      u.uHover.value = Math.min(1, slot.lift + wave * 0.6);
      u.uFresh.value = damp(u.uFresh.value, 0, 3.2, dt);
    });
    paints.sort((a, b) => a.order - b.order);
    for (const slot of paints.slice(0, max)) this.#paint(slot);
  }

  #assign(slot, tile, wait) {
    Object.assign(slot, { tile, load: 0, wait: this.#still ? 0 : wait, painted: false, stale: Boolean(tile), settled: !tile?.art.length, image: null, lift: 0 });
    slot.mesh.userData.target = tile ? { kind: "tile", tile, object: slot.mesh } : null;
    slot.material.uniforms.uFresh.value = 0;
    if (!tile?.art.length) return;
    this.#pictures.get(tile).then((image) => {
      if (slot.tile !== tile) return;
      slot.settled = true;
      if (!image) return;
      slot.image = image;
      slot.stale = true;
    });
  }
  #paint(slot) {
    drawTile(slot.canvas, slot.tile, slot.image);
    const u = slot.material.uniforms;
    u.uMap.value.needsUpdate = true;
    u.uTone.value.set(slot.tile.tone);
    if (slot.painted && slot.image && !this.#still) u.uFresh.value = 1;
    slot.stale = false;
    slot.painted = true;
  }
  picture(tile) {
    return tile.art.length ? this.#pictures.get(tile) : Promise.resolve(null);
  }
  /** Where a tile is on the wall right now, if it is there at all. */
  find(key) {
    return this.#slots.find((slot) => slot.tile?.key === key && slot.load > 0)?.mesh ?? null;
  }
  dispose() {
    this.#pictures.dispose();
  }
}

/** The one game that has been taken off the wall and is held in front of the visitor. */
export class Showpiece {
  mesh;
  tile = null;
  #canvas;
  #from = { at: new Vector3(), turn: new Quaternion(), scale: 1 };
  #to = { at: new Vector3(), turn: new Quaternion() };
  #t = 0;
  #out = false;
  #still;

  constructor(shared, { small, still }) {
    this.#still = still;
    const width = small ? 616 : 1232;
    this.#canvas = board(width, Math.round((width * CARD.height) / CARD.width));
    const material = tileMaterial(shared, canvasTexture(this.#canvas));
    material.depthTest = false;
    material.uniforms.uClear.value = 1;
    this.mesh = new Mesh(new PlaneGeometry(TILE.width, TILE.height), material);
    this.mesh.renderOrder = 100;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
  }
  /** Lifts `tile` from where `origin` is. */
  open(tile, origin, picture) {
    this.tile = tile;
    this.#out = true;
    this.#t = 0;
    origin.updateWorldMatrix(true, false);
    const scale = new Vector3();
    origin.matrixWorld.decompose(this.#from.at, this.#from.turn, scale);
    const wide = origin.geometry.parameters.width;
    this.#from.scale = (scale.x * wide) / TILE.width;
    const draw = (image) => {
      drawTile(this.#canvas, tile, image);
      this.mesh.material.uniforms.uMap.value.needsUpdate = true;
    };
    draw(null);
    picture.then((image) => image && this.tile === tile && draw(image));
    const u = this.mesh.material.uniforms;
    u.uTone.value.set(tile.tone);
    u.uShow.value = 1;
    this.mesh.visible = true;
  }
  close() {
    this.#out = false;
  }
  get busy() {
    return this.mesh.visible;
  }
  update(dt, camera, pointer, time) {
    if (!this.mesh.visible) return;
    this.#t = this.#still ? (this.#out ? 1 : 0) : damp(this.#t, this.#out ? 1 : 0, this.#out ? 5.5 : 9, dt);
    if (!this.#out && this.#t < 0.02) {
      this.mesh.visible = false;
      this.tile = null;
      return;
    }
    // Left of the details on a wide screen, above them on a tall one, never larger than the view.
    const tall = camera.aspect < 1;
    const half = Math.tan((camera.fov * Math.PI) / 360) * 2;
    const scale = Math.min((half * camera.aspect * (tall ? 1.72 : 0.94)) / TILE.width, (half * (tall ? 0.76 : 1.3)) / TILE.height);
    const at = this.#to.at.set(tall ? 0 : -half * camera.aspect * 0.4, tall ? half * 0.46 : 0, -2).applyMatrix4(camera.matrixWorld);
    const lean = this.#still ? 0 : 1;
    const turn = this.#to.turn.setFromAxisAngle(facing, lean * ((pointer?.x ?? 0) * 0.16 + 0.1 * (tall ? 0 : 1) + Math.sin(time * 0.7) * 0.02));
    turn.premultiply(camera.quaternion);
    this.mesh.position.lerpVectors(this.#from.at, at, this.#t);
    this.mesh.quaternion.slerpQuaternions(this.#from.turn, turn, this.#t);
    this.mesh.scale.setScalar(this.#from.scale + (scale - this.#from.scale) * this.#t);
  }
}
