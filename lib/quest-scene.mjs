import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DataTexture,
  DirectionalLight,
  DoubleSide,
  Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NeutralToneMapping,
  NormalBlending,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  Points,
  RingGeometry,
  Scene,
  ShaderMaterial,
  SRGBColorSpace,
  Texture,
  TorusGeometry,
  Vector3,
  WebGLRenderer,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import {
  along,
  clamp01,
  damp,
  easeInOut,
  easeOut,
  mix,
  nextQuality,
  part,
  settle,
  smooth,
  storyRanges,
  vaultPose,
} from "./quest-path.mjs";

// One disc, one journey. A single transparent canvas over the home page: the featured game leaves the
// hero as a real 3D case, the vault's cases open, and one disc travels on down the page to the logo.
//
// World units are page pixels: anything at z = 0 lines up exactly with the DOM. Between frames the
// browser may scroll without us, so the canvas scrolls with the page while objects sit on page content
// and is fixed while they are pinned to the screen. Both are switched in the same frame as the drawing.

const QUALITY = [1.6, 1.25, 1, 0.75];
const EDGE = 0.14; // extra canvas above and below the screen, hidden unless the browser scrolls first
const FOV = 30;
const CASE_RATIO = 1.42;
const OPEN_STEP = [0.25, 0.18, 0.09]; // how far each opening case moves right, in case widths
const TAU = Math.PI * 2;

/* ---- Shaders ------------------------------------------------------------------------------- */

// A disc is a diffraction grating: tracks 1.6 micrometres apart split white light by angle. This
// follows the standard model (Stam, GPU Gems ch. 8): along the track the highlight is sharp, across it
// each wavelength appears where the path difference is a whole number of waves. The spectrum fit is
// Alan Zucconi's spectral_zucconi6.
const DISC_VERTEX = `
  varying vec2 vUnit; varying vec3 vWorld; varying vec3 vRadial; varying vec3 vTrack; varying vec3 vFace;
  void main() {
    vUnit = position.xy;
    vec2 r = normalize(position.xy);
    vRadial = normalize(mat3(modelMatrix) * vec3(r, 0.0));
    vTrack = normalize(mat3(modelMatrix) * vec3(-r.y, r.x, 0.0));
    vFace = normalize(mat3(modelMatrix) * normal);
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }`;
const DISC_FRAGMENT = `
  uniform vec3 uLight[4]; uniform vec3 uTint; uniform float uPower; uniform float uFade;
  varying vec2 vUnit; varying vec3 vWorld; varying vec3 vRadial; varying vec3 vTrack; varying vec3 vFace;
  vec3 bump(vec3 x, vec3 o) { return clamp(1.0 - x * x - o, 0.0, 1.0); }
  vec3 spectrum(float nm) {
    float x = (nm - 400.0) / 300.0;
    if (x < 0.0 || x > 1.0) return vec3(0.0);
    return bump(vec3(3.54585104, 2.93225262, 2.41593945) * (x - vec3(0.69549072, 0.49228336, 0.27699880)), vec3(0.02312639, 0.15225084, 0.52607955))
         + bump(vec3(3.90307140, 3.21182957, 3.96587128) * (x - vec3(0.11748627, 0.86755042, 0.66077860)), vec3(0.84897130, 0.88445281, 0.73949448));
  }
  void main() {
    float d = length(vUnit);
    vec3 V = normalize(cameraPosition - vWorld);
    vec3 N = normalize(vFace), R = normalize(vRadial), T = normalize(vTrack);
    vec3 mirror = reflect(-V, N);
    // Soft studio reflection for the metal under the tracks.
    float sky = smoothstep(-0.7, 0.9, mirror.y + mirror.x * 0.35);
    vec3 color = mix(vec3(0.075, 0.085, 0.11), vec3(0.62, 0.66, 0.72), sky * sky);
    color *= 0.96 + 0.04 * sin(d * 52.0);
    for (int i = 0; i < 4; i++) {
      vec3 H = normalize(uLight[i] - vWorld) + V;
      float along = dot(H, T), across = abs(dot(H, R));
      float streak = exp(-along * along * 26.0);
      float wide = exp(-along * along * 3.2) * 0.2;
      vec3 bands = vec3(0.0);
      for (int n = 1; n <= 5; n++) bands += spectrum(across * 1600.0 / float(n)) / (0.75 + 0.35 * float(n));
      color += bands * (streak * 0.95 + wide) * uPower;
      color += vec3(1.0) * exp(-across * across * 130.0) * streak * 0.7;
    }
    // Clear plastic hub, then the mirror band, then the tracks.
    float hub = 1.0 - smoothstep(0.375, 0.385, d);
    color = mix(color, mix(vec3(0.5, 0.55, 0.62), uTint, 0.25) * (0.35 + sky * 0.6), hub * 0.8);
    color *= 1.0 - 0.45 * (1.0 - smoothstep(0.0, 0.012, abs(d - 0.385)));
    float rim = smoothstep(0.965, 0.985, d);
    color = mix(color, vec3(0.8, 0.86, 0.93) * (0.4 + sky * 0.6), rim * 0.7);
    float alpha = mix(1.0, 0.5, hub) * uFade;
    gl_FragColor = vec4(color, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

const GLOW_VERTEX = `varying vec2 vUv; void main() { vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const GLOW_FRAGMENT = `
  uniform vec3 uColor; uniform float uPower; uniform float uTime; uniform float uTint;
  varying vec2 vUv;
  void main() {
    float d = length(vUv), a = atan(vUv.y, vUv.x);
    float rays = 0.5 + 0.5 * sin(a * 9.0 + uTime * 0.5) * sin(a * 5.0 - uTime * 0.33);
    float fall = pow(max(0.0, 1.0 - d), 2.4);
    float light = fall * (0.5 + rays * 0.9) + exp(-d * d * 26.0) * 0.8;
    // Added light on the dark theme, a soft tint on the light one.
    gl_FragColor = vec4(uColor * mix(light * uPower, 1.0, uTint), min(1.0, light * uPower));
    #include <colorspace_fragment>
  }`;

const SPARK_VERTEX = `
  attribute vec4 seed; uniform float uT; uniform float uSize; varying float vLife;
  void main() {
    float t = clamp(uT * 1.35 - seed.w * 0.35, 0.0, 1.0);
    float push = 1.0 - pow(1.0 - t, 3.0);
    vec3 p = seed.xyz * push; p.y += push * 0.35 - t * t * 0.55;
    vLife = smoothstep(0.0, 0.08, t) * (1.0 - smoothstep(0.55, 1.0, t));
    vec4 view = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * view;
    gl_PointSize = uSize * (0.5 + seed.w) * vLife;
  }`;
const SPARK_FRAGMENT = `
  uniform vec3 uColor; varying float vLife;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float a = (1.0 - smoothstep(0.2, 1.0, d)) * vLife;
    if (a < 0.01) discard;
    gl_FragColor = vec4(mix(uColor, vec3(1.0), 0.45 * (1.0 - d)), a);
    #include <colorspace_fragment>
  }`;

const TRAIL_VERTEX = `attribute vec2 way; varying vec2 vWay; void main() { vWay = way; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`;
const TRAIL_FRAGMENT = `
  uniform float uPower; varying vec2 vWay;
  void main() {
    vec3 rainbow = 0.55 + 0.45 * cos(6.2832 * (vWay.y * 0.85 + vWay.x * 0.35 + vec3(0.0, 0.33, 0.67)));
    float body = smoothstep(0.0, 0.14, vWay.x) * pow(1.0 - vWay.x, 1.5) * smoothstep(0.0, 0.3, vWay.y) * smoothstep(1.0, 0.7, vWay.y);
    gl_FragColor = vec4(rainbow, body * uPower);
  }`;

/* ---- Scene --------------------------------------------------------------------------------- */

export function createQuestScene(doc = document, { onUnavailable, lockQuality = false } = {}) {
  const view = doc.defaultView,
    root = doc.documentElement;
  const find = (selector) => doc.querySelector(selector);
  const vault = find(".game-vault"),
    stage = find(".vault-stage"),
    heading = find(".vault-heading"),
    hero = find(".world-journey"),
    cover = find(".journey-cover"),
    header = find(".site-header"),
    banner = find(".sell-banner"),
    steps = find(".how-section .steps-grid"),
    footer = find(".site-footer"),
    mark = find(".site-footer .wordmark"),
    stepCards = [...doc.querySelectorAll(".how-section .step-card")],
    slots = [...doc.querySelectorAll(".game-vault .vault-selection")].slice(0, 3);
  if ([vault, stage, heading, hero, cover, header, banner, steps, footer, mark].some((e) => !e) || slots.length < 3)
    throw new Error("Quest scene: page is not the home page");

  const compact = view.matchMedia("(max-width: 700px), (pointer: coarse)").matches;
  const resources = new Set(),
    keep = (value) => (resources.add(value), value);
  let disposed = false,
    frame = 0,
    last = 0,
    time = 0,
    quality = { level: 0 },
    slowFrames = [];
  let W = 1,
    H = 1,
    canvasHeight = 1,
    max = 1,
    canvasSize = "",
    narrow = false,
    spotlight = { width: 1, rise: 0 },
    ranges = null;

  /* Canvas host: as tall as the document, clipped, so the canvas can ride the page. */
  const host = doc.createElement("div");
  host.className = "quest-canvas";
  host.setAttribute("aria-hidden", "true");
  const renderer = new WebGLRenderer({ alpha: true, antialias: true, powerPreference: "default" });
  renderer.toneMapping = NeutralToneMapping;
  renderer.setClearColor(0x000000, 0);
  const canvas = renderer.domElement;
  host.append(canvas);

  const scene = new Scene(),
    camera = new PerspectiveCamera(FOV, 1, 10, 8000);
  const keyLight = new DirectionalLight("#ffffff", 1.7);
  keyLight.position.set(-0.5, 0.8, 1);
  scene.add(keyLight);

  /* Studio: a few soft boxes baked into one reflection map. */
  let studioLight;
  function bakeStudio() {
    const studio = new Scene();
    studio.background = new Color("#0b0e13");
    const plane = new PlaneGeometry(1, 1);
    for (const [color, power, x, y, z, w, h] of [
      ["#ffffff", 7, -5, 4, 4, 3, 7],
      ["#dfe9ff", 4, 6, 2, 3, 2, 8],
      ["#ffffff", 5, 0, 7, 1, 9, 2],
      ["#c1ef76", 2.4, 5, -4, 5, 5, 2],
      ["#8aa0ff", 2, -6, -3, 2, 3, 3],
    ]) {
      const box = new Mesh(plane, new MeshBasicMaterial({ color: new Color(color).multiplyScalar(power), side: DoubleSide }));
      box.position.set(x, y, z);
      box.scale.set(w, h, 1);
      box.lookAt(0, 0, 0);
      studio.add(box);
    }
    const baker = new PMREMGenerator(renderer);
    const baked = keep(baker.fromScene(studio, 0.03));
    scene.environment = baked.texture;
    studioLight = baked.texture;
    studio.traverse((o) => o.material?.dispose());
    plane.dispose();
    baker.dispose();
  }

  /* Textures come from pictures the page has already loaded, so nothing is downloaded twice. */
  const anisotropy = Math.min(compact ? 2 : 8, renderer.capabilities.getMaxAnisotropy());
  // Decoding and shrinking happen off the main thread; older browsers use the picture as it is.
  async function shrink(image, width, flip) {
    try {
      return await view.createImageBitmap(image, {
        resizeWidth: Math.min(width, image.naturalWidth),
        resizeQuality: "medium",
        imageOrientation: flip ? "flipY" : "from-image",
      });
    } catch {
      return image;
    }
  }
  function whenLoaded(image, done) {
    if (!image) return;
    image.loading = "eager";
    const go = () => image.naturalWidth && !disposed && done();
    if (image.complete && image.naturalWidth) go();
    else image.addEventListener("load", go, { once: true });
  }
  function pictureTexture(image, material) {
    whenLoaded(image, async () => {
      const picture = await shrink(image, compact ? 320 : 512, true);
      if (disposed) return;
      const texture = keep(new Texture(picture));
      texture.flipY = picture === image;
      texture.colorSpace = SRGBColorSpace;
      texture.anisotropy = anisotropy;
      texture.minFilter = LinearMipmapLinearFilter;
      texture.magFilter = LinearFilter;
      texture.needsUpdate = true;
      renderer.initTexture(texture);
      print(material, texture, true);
    });
  }
  function drawn(width, height, paint) {
    const board = doc.createElement("canvas");
    board.width = width;
    board.height = height;
    paint(board.getContext("2d"), width, height);
    const texture = keep(new CanvasTexture(board));
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = anisotropy;
    renderer.initTexture(texture);
    return texture;
  }

  // Printed parts reflect less than plastic, so artwork never washes out to grey, and share one shader
  // from the start: a blank picture stands in until the real one is
  // ready, so nothing has to be recompiled while the page is moving.
  const blank = keep(new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1));
  blank.colorSpace = SRGBColorSpace;
  blank.needsUpdate = true;
  const printed = (color, roughness, glow = 0, shine = 0.45) =>
    keep(new MeshStandardMaterial({ color, roughness, map: blank, emissiveMap: blank, emissive: "#000000", emissiveIntensity: glow, envMap: studioLight, envMapIntensity: shine }));
  function print(material, texture, lit = false) {
    material.map = material.emissiveMap = texture;
    material.color.set("#ffffff");
    if (lit) material.emissive.set("#ffffff");
    wake();
  }

  const plastic = keep(
    new MeshStandardMaterial({ color: "#10151c", roughness: 0.28, metalness: 0 }),
  );
  const tray = keep(new MeshStandardMaterial({ color: "#1a212b", roughness: 0.5 }));
  const shell = keep(new RoundedBoxGeometry(1, CASE_RATIO, 0.056, 2, 0.022));
  const sheet = keep(new PlaneGeometry(1, 1));
  const lightOn = (scheme) => scheme === "light";

  const discGeometry = keep(new RingGeometry(0.13, 1, compact ? 72 : 128, 1));
  const edgeGeometry = keep(new CylinderGeometry(1, 1, 0.022, compact ? 72 : 128, 1, true));
  const edgeMaterial = keep(new MeshStandardMaterial({ color: "#cfd9e6", roughness: 0.15, metalness: 0.2, side: DoubleSide }));
  const stackAxis = new Vector3();
  const lamps = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];

  function discLabel(art, title) {
    return drawn(compact ? 320 : 512, compact ? 320 : 512, (ctx, w) => paintLabel(ctx, w, art, title));
  }
  function paintLabel(ctx, w, art, title) {
    const c = w / 2;
    ctx.fillStyle = "#0f151d";
    ctx.fillRect(0, 0, w, w);
    if (art) {
      const wide = art.naturalWidth || art.width,
        high = art.naturalHeight || art.height,
        scale = Math.max(w / wide, w / high);
      ctx.drawImage(art, c - (wide * scale) / 2, c - (high * scale) / 2, wide * scale, high * scale);
    }
    ctx.fillStyle = "rgb(8 12 17 / 0.26)";
    ctx.fillRect(0, 0, w, w);
    ctx.fillStyle = "#ffffff";
    ctx.font = `700 ${w * 0.034}px Arial, Helvetica, sans-serif`;
    ctx.textAlign = "center";
    const ring = `${title.toUpperCase()}  ↗  QUESTMART  ↗  `.repeat(2);
    [...ring].forEach((letter, i) => {
      ctx.save();
      ctx.translate(c, c);
      ctx.rotate((i / ring.length) * TAU);
      ctx.fillText(letter, 0, -w * 0.435);
      ctx.restore();
    });
  }
  function makeDisc(tint) {
    const group = new Group();
    const shine = keep(
      new ShaderMaterial({
        vertexShader: DISC_VERTEX,
        fragmentShader: DISC_FRAGMENT,
        uniforms: { uLight: { value: lamps }, uTint: { value: new Color(tint) }, uPower: { value: 1 }, uFade: { value: 1 } },
        transparent: true,
      }),
    );
    const front = new Mesh(discGeometry, shine);
    front.position.z = 0.012;
    const label = new Mesh(discGeometry, printed("#2a323d", 0.35));
    label.rotation.y = Math.PI;
    label.position.z = -0.012;
    const edge = new Mesh(edgeGeometry, edgeMaterial);
    edge.rotation.x = Math.PI / 2;
    group.add(front, label, edge);
    group.userData.label = label.material;
    return group;
  }

  function makeCase(slot, index) {
    const tint = slot.style.getPropertyValue("--game-color").trim() || "#c1ef76";
    const title = slot.querySelector(".vault-game-title")?.textContent.trim() || "QuestMart";
    const line = slot.querySelector(".game-case-back p")?.textContent.trim() || "";
    const coverImage = slot.querySelector(".case-front-art img"),
      heroImage = slot.querySelector(".case-back-art img");
    const group = new Group(),
      lid = new Group();
    group.rotation.order = "YXZ";

    const base = new Mesh(shell, plastic);
    base.position.z = -0.03;
    const inside = new Mesh(sheet, tray);
    inside.scale.set(0.95, CASE_RATIO - 0.05, 1);
    inside.position.z = -0.0008;
    const seat = new Mesh(keep(new TorusGeometry(0.455, 0.008, 6, compact ? 48 : 80)), plastic);
    const hub = new Mesh(keep(new CylinderGeometry(0.052, 0.058, 0.035, 24)), plastic);
    hub.rotation.x = Math.PI / 2;
    hub.position.z = 0.012;

    lid.position.set(-0.5, 0, 0);
    const lidShell = new Mesh(shell, plastic);
    lidShell.position.set(0.5, 0, 0.03);
    const frontMaterial = printed("#2a323d", 0.36, 0.32);
    const front = new Mesh(sheet, frontMaterial);
    front.scale.set(0.972, CASE_RATIO - 0.028, 1);
    front.position.set(0.5, 0, 0.0595);
    pictureTexture(coverImage, frontMaterial);
    const leafletMaterial = printed("#1a212b", 0.55, 0.25);
    const leaflet = new Mesh(sheet, leafletMaterial);
    leaflet.scale.set(0.95, CASE_RATIO - 0.05, 1);
    leaflet.position.set(0.5, 0, 0.0005);
    leaflet.rotation.y = Math.PI;
    lid.add(lidShell, front, leaflet);

    // Printed parts that need the artwork wait for it, then are drawn once.
    const spineMaterial = printed("#ffffff", 0.4);
    const spineTexture = drawn(1024, 84, (ctx, w, h) => {
      ctx.fillStyle = "#141b24";
      ctx.fillRect(0, 0, w, h);
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#c1ef76";
      ctx.font = "800 46px Arial, Helvetica, sans-serif";
      ctx.fillText("Q↗", 28, h / 2);
      ctx.fillStyle = "#f3f5f4";
      ctx.font = "700 38px Arial, Helvetica, sans-serif";
      ctx.fillText(title, 150, h / 2 + 1, w - 190);
    });
    print(spineMaterial, spineTexture);
    const spine = new Mesh(sheet, spineMaterial);
    spine.scale.set(CASE_RATIO - 0.05, 0.1, 1);
    spine.rotation.set(0, -Math.PI / 2, -Math.PI / 2, "YXZ");
    spine.position.set(-0.502, 0, 0);
    const backMaterial = printed("#1a212b", 0.85, 0.35, 0);
    const back = new Mesh(sheet, backMaterial);
    back.scale.set(0.972, CASE_RATIO - 0.028, 1);
    back.position.z = -0.0595;
    back.rotation.y = Math.PI;

    group.add(base, inside, seat, hub, lid, spine, back);

    const item = { slot, group, lid, leaflet: leafletMaterial, tint: new Color(tint), index, lift: 0, shown: false };
    item.disc = makeDisc(tint);
    whenLoaded(heroImage, async () => {
      const art = await shrink(heroImage, 640, false);
      if (disposed) return;
      const wide = art.naturalWidth || art.width,
        high = art.naturalHeight || art.height;
      const fill = (ctx, w, h, x, y, dim) => {
        const s = Math.max(w / wide, h / high);
        ctx.save();
        ctx.beginPath();
        ctx.rect(x, y, w, h);
        ctx.clip();
        ctx.drawImage(art, x + w / 2 - (wide * s) / 2, y + h / 2 - (high * s) / 2, wide * s, high * s);
        ctx.fillStyle = `rgb(8 12 17 / ${dim})`;
        ctx.fillRect(x, y, w, h);
        ctx.restore();
      };
      const w = 460,
        h = Math.round(w * CASE_RATIO);
      print(backMaterial, drawn(w, h, (ctx) => {
        ctx.fillStyle = "#141b24";
        ctx.fillRect(0, 0, w, h);
        fill(ctx, w, h * 0.46, 0, 0, 0.1);
        ctx.fillStyle = "#f3f5f4";
        ctx.font = "800 40px Arial, Helvetica, sans-serif";
        ctx.fillText(title, 30, h * 0.56, w - 60);
        ctx.fillStyle = "#c1c9d5";
        ctx.font = "24px Arial, Helvetica, sans-serif";
        ctx.fillText(line, 30, h * 0.63, w - 60);
        ctx.fillStyle = "#e9eee2";
        for (let x = 30, i = 0; x < 170; i++, x += 3 + ((i * 7) % 5)) ctx.fillRect(x, h * 0.86, 1 + ((i * 5) % 3), 44);
      }), true);
      print(leafletMaterial, drawn(w, h, (ctx) => fill(ctx, w, h, 0, 0, 0)), true);
      print(item.disc.userData.label, discLabel(art, title));
    });
    item.glow = new Mesh(
      sheet,
      keep(
        new ShaderMaterial({
          vertexShader: GLOW_VERTEX,
          fragmentShader: GLOW_FRAGMENT,
          uniforms: { uColor: { value: item.tint }, uPower: { value: 0 }, uTime: { value: 0 }, uTint: { value: 0 } },
          transparent: true,
          depthWrite: false,
        }),
      ),
    );
    const count = compact ? 46 : 110,
      seeds = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      const angle = i * 2.39996,
        reach = 0.35 + ((i * 0.618) % 1) * 1.05;
      seeds.set([Math.cos(angle) * reach * 1.15, Math.sin(angle) * reach, 0.15 + ((i * 0.37) % 1) * 1.1, (i * 0.7549) % 1], i * 4);
    }
    const dust = keep(new BufferGeometry());
    dust.setAttribute("position", new BufferAttribute(new Float32Array(count * 3), 3));
    dust.setAttribute("seed", new BufferAttribute(seeds, 4));
    item.sparks = new Points(
      dust,
      keep(
        new ShaderMaterial({
          vertexShader: SPARK_VERTEX,
          fragmentShader: SPARK_FRAGMENT,
          uniforms: { uColor: { value: item.tint }, uT: { value: 0 }, uSize: { value: 8 } },
          transparent: true,
          depthWrite: false,
        }),
      ),
    );
    item.sparks.frustumCulled = false;
    scene.add(group, item.disc, item.glow, item.sparks);
    return item;
  }

  const cases = []; // filled one at a time by prepare()
  // The disc that travels on belongs to the game in the middle.
  const lead = 1;
  // The deck leaves the hero with whichever game the hero is showing on top.
  let front = lead,
    wasFlying = false;
  function heroGame() {
    const name = find(".journey-game strong")?.textContent.trim();
    const index = slots.findIndex((slot) => slot.querySelector(".vault-game-title")?.textContent.trim() === name);
    return index < 0 ? lead : index;
  }

  /* Rainbow wake behind the travelling disc. */
  const TRAIL = compact ? 22 : 34;
  const trailGeometry = keep(new BufferGeometry());
  const trailPoints = new BufferAttribute(new Float32Array(TRAIL * 6), 3);
  trailGeometry.setAttribute("position", trailPoints);
  {
    const way = new Float32Array(TRAIL * 4),
      index = [];
    for (let i = 0; i < TRAIL; i++) {
      way.set([i / (TRAIL - 1), 0, i / (TRAIL - 1), 1], i * 4);
      if (i) index.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2 - 1, i * 2 + 1, i * 2);
    }
    trailGeometry.setAttribute("way", new BufferAttribute(way, 2));
    trailGeometry.setIndex(index);
  }
  const trail = new Mesh(
    trailGeometry,
    keep(
      new ShaderMaterial({
        vertexShader: TRAIL_VERTEX,
        fragmentShader: TRAIL_FRAGMENT,
        uniforms: { uPower: { value: 0 } },
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
      }),
    ),
  );
  trail.frustumCulled = false;
  scene.add(trail);
  const history = [];

  function applyScheme() {
    const light = lightOn(root.dataset.scheme);
    for (const { glow, sparks } of cases) {
      glow.material.blending = light ? NormalBlending : AdditiveBlending;
      glow.material.uniforms.uTint.value = light ? 1 : 0;
      sparks.material.blending = light ? NormalBlending : AdditiveBlending;
    }
    trail.material.blending = light ? NormalBlending : AdditiveBlending;
    wake();
  }

  /* ---- Layout ---- */
  const pageTop = (element) => element.getBoundingClientRect().top + view.scrollY;
  function layout() {
    if (disposed) return;
    W = root.clientWidth;
    H = view.innerHeight;
    canvasHeight = Math.round(H * (1 + EDGE * 2));
    const size = `${W}x${canvasHeight}@${Math.min(view.devicePixelRatio || 1, QUALITY[quality.level])}`;
    if (size !== canvasSize) {
      canvasSize = size;
      renderer.setPixelRatio(Math.min(view.devicePixelRatio || 1, QUALITY[quality.level]));
      renderer.setSize(W, canvasHeight, false);
    }
    canvas.style.width = `${W}px`;
    canvas.style.height = `${canvasHeight}px`;
    camera.aspect = W / canvasHeight;
    camera.position.z = canvasHeight / 2 / Math.tan((FOV * Math.PI) / 360);
    camera.near = camera.position.z * 0.12;
    camera.far = camera.position.z + 3000;
    camera.updateProjectionMatrix();
    const headerHeight = header.offsetHeight;
    // Wide screens pin the shelf in the middle; phones pin it low and use the space above as a stage.
    narrow = W <= 700;
    const free = H - stage.offsetHeight,
      pinTop = Math.round(Math.max(headerHeight + 8, narrow ? free - H * 0.12 : (free + headerHeight) / 2));
    vault.style.setProperty("--quest-pin", `${pinTop}px`);
    const shelf = slots[lead].querySelector(".game-case-stage").getBoundingClientRect(),
      above = pinTop - headerHeight;
    spotlight.width = narrow ? Math.max(shelf.width, Math.min(W * 0.46, (above - 76) / CASE_RATIO)) : shelf.width;
    spotlight.rise = shelf.top + shelf.height / 2 - stage.getBoundingClientRect().top + above / 2;
    host.style.height = `${Math.round(footer.getBoundingClientRect().bottom + view.scrollY)}px`;
    max = Math.max(1, root.scrollHeight - H);
    const headingBox = heading.getBoundingClientRect(),
      stageStyle = view.getComputedStyle(stage);
    ranges = storyRanges({
      view: H,
      max,
      heroBottom: hero.getBoundingClientRect().bottom + view.scrollY,
      stageTop: headingBox.bottom + view.scrollY + parseFloat(stageStyle.marginTop),
      pinTop: parseFloat(stageStyle.top) || 0,
      pinLength: Math.max(1, parseFloat(view.getComputedStyle(vault, "::after").height) || 1),
      bannerTop: pageTop(banner),
      stepsTop: pageTop(steps),
    });
    // Resizing clears the canvas, so draw again before the browser paints.
    view.cancelAnimationFrame(frame);
    frame = 0;
    force = true;
    tick(view.performance.now());
  }

  /* ---- Pointer ---- */
  const pointer = { x: 0, y: 0, tx: 0, ty: 0, clientX: -1, clientY: -1 };
  function onPointer(event) {
    if (event.pointerType === "touch") return;
    pointer.tx = (event.clientX / W) * 2 - 1;
    pointer.ty = (event.clientY / H) * 2 - 1;
    pointer.clientX = event.clientX;
    pointer.clientY = event.clientY;
    if (pointerMatters) wake();
  }

  /* ---- Drawing ---- */
  let eased = view.scrollY,
    roll = 0,
    canvasMode = "",
    resting = false,
    painted = 0,
    force = false,
    drawn3d = false,
    pointerMatters = false;
  // Screen pixels to world: the canvas is centred on the screen, so its edges stay hidden.
  const wx = (x) => x - W / 2,
    wy = (y) => H / 2 - y;
  const centre = (box) => [box.left + box.width / 2, box.top + box.height / 2];

  function place(mode, scroll) {
    if (mode !== canvasMode) {
      canvasMode = mode;
      canvas.style.position = mode === "fixed" ? "fixed" : "absolute";
    }
    const offset = mode === "fixed" ? 0 : scroll;
    canvas.style.transform = `translate3d(0, ${offset - H * EDGE}px, 0)`;
  }

  function drawCases(scroll, pinned) {
    const fly = part(eased, ...ranges.fly);
    const start = cover.getBoundingClientRect();
    const [sx, sy] = centre(start);
    const deck = easeInOut(part(fly, 0, 0.72)),
      fan = easeInOut(part(fly, 0.5, 1));
    const flying = fly > 0.002;
    if (flying && !wasFlying) front = heroGame();
    wasFlying = flying;
    cover.style.opacity = flying ? "0" : "";
    const landed = fly > 0.9;
    const boxes = cases.map(({ slot }) => slot.querySelector(".game-case-stage").getBoundingClientRect());
    const [mx, my] = centre(boxes[lead]);
    let busy = fly > 0.002 && fly < 0.999;

    for (const item of cases) {
      const { index, group, lid, disc, glow, sparks } = item,
        box = boxes[index];
      const [tx, ty] = centre(box);
      const offscreen = box.bottom < -H * 0.6 || (box.top > H * 1.6 && !flying);
      item.shown = flying && !(offscreen && fly > 0.98);
      if (item.landed !== landed) item.slot.toggleAttribute("data-landed", (item.landed = landed));
      group.visible = item.shown;
      const pose = vaultPose(pinned, index, lead, narrow);
      const traveller = index === lead && pinned > 0;
      glow.visible = item.shown && pose.glow > 0.004;
      sparks.visible = item.shown && pose.open > 0.004 && pose.rise < 0.999;
      item.leaflet.emissiveIntensity = 0.25 + pose.glow * 0.75;
      if (!traveller) disc.visible = item.shown && pose.open > 0.01;
      if (!item.shown) continue;

      const arc = Math.sin(clamp01(fly) * Math.PI);
      const size = mix(start.width, box.width, easeOut(fly));
      const hover = fly > 0.98 && pointer.clientX > box.left && pointer.clientX < box.right && pointer.clientY > box.top && pointer.clientY < box.bottom;
      item.lift = damp(item.lift, hover ? 1 : 0, 9, item.dt || 0.016);
      if (Math.abs(item.lift - (hover ? 1 : 0)) > 0.004) busy = true;

      // Out of the hero as one deck, close past the camera, then each case to its own place.
      const deckX = mix(sx, mx, deck) + arc * W * -0.06,
        deckY = mix(sy, mix(H * 0.52, my, fan), deck);
      const side = index - lead;
      // Where the case stands for a given amount of spotlight: its shelf place, or (on phones) large
      // and centred in the space above the shelf.
      const stand = (spot) => {
        const width = mix(box.width, spotlight.width, spot);
        return [mix(mix(deckX, tx, fan), W / 2, spot), mix(mix(deckY, ty, fan), my - spotlight.rise, spot), width];
      };
      const [standX, standY, width] = stand(pose.spot);
      // Opening cases step aside and up, so every lid stays on screen and clear of its title.
      const x = standX + pose.open * width * (narrow ? 0.25 : OPEN_STEP[index]),
        y = standY - pose.open * width * (narrow ? 0 : 0.09);
      const z = arc * (compact ? 240 : 430) + item.lift * 46 + pose.spot * 60;
      const bob = fly >= 1 ? Math.sin(time * 0.9 + index * 2.1) * 2.4 : 0;
      const scale = size * (1 + arc * (narrow ? 1.1 : 0.45)) * (width / box.width);
      group.scale.setScalar(scale);
      // One full turn, identical for all three: they fly as one solid stack.
      const turn = (1 - easeInOut(clamp01(fly * 1.04))) * -TAU;
      group.rotation.y = mix(0, 0.4 - side * 0.1 * fan, easeOut(fly)) + turn - pose.open * 0.26 - item.lift * 0.26 + pointer.x * 0.1;
      group.rotation.x = 0.05 + arc * 0.35 + pointer.y * 0.06;
      group.rotation.z = (1 - fan) * side * -0.12 * smooth(part(fly, 0.02, 0.2)) + arc * -0.2;
      stackAxis.set(0, 0, 1).applyEuler(group.rotation);
      const behind = ((index - front + 3) % 3) * -0.13 * scale * (1 - smooth(part(fan, 0.5, 0.95)));
      group.position.set(wx(x), wy(y) + bob, z).addScaledVector(stackAxis, behind);
      lid.rotation.y = -pose.open * 2.2;

      glow.position.set(group.position.x + width * 0.04, group.position.y, z - 30);
      glow.scale.setScalar(width * (2.7 + pose.rise * 0.9));
      glow.material.uniforms.uPower.value = pose.glow * (lightOn(root.dataset.scheme) ? 0.7 : 1.5);
      glow.material.uniforms.uTime.value = time;
      sparks.position.set(group.position.x, group.position.y, z + 10);
      sparks.scale.setScalar(width);
      sparks.material.uniforms.uT.value = pose.rise;
      sparks.material.uniforms.uSize.value = (compact ? 5 : 8) * renderer.getPixelRatio() * (width / 220 + 0.35);

      // The disc lifts out of its seat, turns to the light and hangs there spinning.
      const seated = group.rotation.y;
      const float = pose.rise;
      const [heldX, heldY, heldWidth] = stand(Math.max(pose.spot, pose.hold));
      const radius = heldWidth * mix(0.44, compact ? 0.5 : 0.56, float);
      const pop = settle(clamp01(float));
      const home = {
        x: group.position.x + heldX - standX + Math.sin(seated) * width * 0.02 + float * heldWidth * (narrow ? 0.06 : OPEN_STEP[index] * 0.25),
        y: group.position.y - heldY + standY + float * heldWidth * 0.16 + (float ? Math.sin(time * 1.1 + index) * 4 * float : 0),
        z: z + 6 + pop * heldWidth * (narrow ? 0.5 : 0.75),
        r: radius,
        rx: mix(group.rotation.x, 0.2 + pointer.y * 0.35 + Math.sin(time * 0.7 + index) * 0.1, float),
        ry: mix(seated, -0.28 + pointer.x * 0.5 + Math.sin(time * 0.5 + index * 1.7) * 0.22, float) + smooth(float) * TAU,
        spin: time * 1.6 * float,
      };
      item.home = home;
      if (!traveller) setDisc(disc, home);
    }
    return busy;
  }

  function setDisc(disc, { x, y, z, r, rx, ry, spin }) {
    disc.position.set(x, y, z);
    disc.scale.setScalar(r);
    disc.rotation.set(rx, ry, 0, "YXZ");
    // The groove pattern is round, so spin shows on the label side and in the highlights' shimmer.
    disc.rotateZ(spin);
  }

  function drawTraveller(scroll, pinned, dt) {
    const item = cases[lead],
      { disc } = item;
    if (pinned <= 0) {
      disc.visible = item.shown && vaultPose(0, lead, lead, narrow).open > 0.01;
      history.length = 0;
      trail.visible = false;
      return { mode: "page", busy: false };
    }
    const lifted = vaultPose(pinned, lead, lead, narrow);
    disc.visible = pinned >= 1 || lifted.open > 0.01 || lifted.rise > 0.01;
    const headerLine = header.getBoundingClientRect().bottom;
    const rideRadius = compact ? 9 : 12;
    const rideX = Math.max(rideRadius + 2, Math.min(W - rideRadius - 2, W * clamp01(scroll / max)));
    const ride = [wx(rideX), wy(headerLine), 40, rideRadius];
    const climb = easeInOut(part(eased, ...ranges.climb)),
      dive = part(eased, ...ranges.dive),
      rolling = part(eased, ...ranges.roll),
      dock = part(eased, ...ranges.dock);
    const grid = steps.getBoundingClientRect();
    const railRadius = compact ? 15 : 24;
    const railY = grid.top + 18 - railRadius - 1;
    const railX = (t) => mix(grid.left + railRadius, grid.right - railRadius, t);
    let pose, mode;

    if (dock > 0) {
      // Off the end of the line, one bounce, and home beside the name.
      const logo = mark.getBoundingClientRect();
      const r = compact ? 13 : 17,
        end = [logo.right + r + 14, logo.top + logo.height / 2],
        from = [railX(1), railY];
      const t = easeInOut(dock),
        hop = Math.abs(Math.sin(dock * Math.PI * 1.5)) * (1 - dock) * 90;
      const x = mix(from[0], end[0], t),
        y = mix(from[1], end[1], easeOut(dock)) - hop;
      pose = { x: wx(x), y: wy(y), z: 30 + Math.sin(dock * Math.PI) * 340, r: mix(railRadius, r, t), rx: 0.1, ry: mix(0.5, 0.3, t) + Math.sin(dock * Math.PI) * 1.2, spin: -x / railRadius };
      mode = "page";
    } else if (rolling > 0) {
      const x = railX(rolling);
      pose = { x: wx(x), y: wy(railY), z: 20, r: railRadius, rx: 0.06, ry: 0.5, spin: -(x - grid.left) / railRadius };
      mode = "page";
    } else if (dive > 0) {
      const box = banner.getBoundingClientRect();
      const big = Math.min(W * 0.16, 118);
      const [x, y, z, r] = along(
        [
          ride,
          [wx(box.right - W * 0.1), wy(box.top + box.height * 0.1), 300, big * 0.8],
          [wx(box.left + box.width * 0.5), wy(box.top + box.height * 0.84), 420, big],
          [wx(mix(grid.left, W / 2, compact ? 0.3 : 0.2)), wy(mix(box.bottom, grid.top, 0.4)), 200, big * 0.62],
          [wx(railX(0)), wy(railY), 20, railRadius],
        ],
        smooth(dive),
      );
      pose = { x, y, z, r: Math.max(rideRadius, r), rx: 0.25 + Math.sin(dive * Math.PI) * 0.5, ry: mix(0.35, 0.5 + TAU * 2, dive), spin: -x / 40 };
      mode = "page";
    } else if (climb > 0 && item.home) {
      const h = item.home,
        out = clamp01(climb);
      const [x, y, z, r] = along([[h.x, h.y, h.z, h.r], [mix(h.x, ride[0], 0.4) + W * 0.1, mix(h.y, ride[1], 0.35), 520, h.r * 0.95], ride], out);
      pose = { x, y, z, r: Math.max(rideRadius, r), rx: mix(h.rx, 0.05, out), ry: mix(h.ry, TAU * 2 + 0.35, out), spin: mix(h.spin, -rideX / rideRadius, out) };
      mode = "page";
    } else {
      pose = item.home || { x: 0, y: 0, z: 0, r: 1, rx: 0, ry: 0, spin: 0 };
      mode = pinned < 1 ? "fixed" : "page";
    }
    if (climb >= 1 && dive <= 0) {
      pose = { x: ride[0], y: ride[1], z: ride[2], r: rideRadius, rx: 0.05, ry: 0.35, spin: -rideX / rideRadius };
      mode = "fixed";
    }
    setDisc(disc, pose);

    // Step cards light up as the disc rolls past; the line fills behind it.
    const reached = dock > 0 ? 1 : rolling;
    steps.style.setProperty("--quest-line", reached.toFixed(4));
    stepCards.forEach((card, i) => card.toggleAttribute("data-lit", reached >= (i + 0.45) / 3));

    // Wake: remembered in page space so it stays put while the page moves under it.
    const spot = [pose.x, pose.y - scroll, pose.z, pose.r];
    const previous = history[0];
    const speed = previous ? Math.hypot(spot[0] - previous[0], spot[1] - previous[1] + (mode === "fixed" ? scroll - roll : 0)) : 0;
    roll = scroll;
    history.unshift(spot);
    history.length = Math.min(history.length, TRAIL);
    const flying = (climb > 0.02 && climb < 0.98) || (dive > 0.02 && dive < 0.98) || (dock > 0.02 && dock < 0.96);
    const power = trail.material.uniforms.uPower;
    power.value = damp(power.value, flying ? Math.min(1, speed / 14) * 0.75 : 0, flying ? 10 : 6, dt);
    trail.visible = power.value > 0.01 && history.length > 3;
    if (trail.visible) {
      // Frames are uneven, so the path is smoothed and then sampled at equal distances.
      let path = history;
      for (let pass = 0; pass < 3; pass++)
        path = path.map((p, i) => {
          const q = path[i - 1],
            n = path[i + 1];
          return q && n ? p.map((value, k) => (q[k] + value * 2 + n[k]) / 4) : p;
        });
      const reach = [0];
      for (let i = 1; i < path.length; i++)
        reach.push(reach[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
      const length = Math.min(reach[reach.length - 1], compact ? 260 : 520),
        samples = [];
      for (let i = 0, k = 1; i < TRAIL; i++) {
        const want = (i / (TRAIL - 1)) * length;
        while (k < path.length - 1 && reach[k] < want) k++;
        const t = part(want, reach[k - 1], reach[k]);
        samples.push(path[k - 1].map((value, axis) => mix(value, path[k][axis], t)));
      }
      const array = trailPoints.array;
      samples.forEach((p, i) => {
        const q = samples[Math.max(0, i - 2)],
          n = samples[Math.min(TRAIL - 1, i + 2)];
        let nx = q[1] - n[1],
          ny = n[0] - q[0];
        const size = Math.hypot(nx, ny) || 1,
          half = p[3] * 0.8 * Math.min(1, 0.35 + i / 6) * (1 - (i / TRAIL) * 0.75);
        nx = (nx / size) * half;
        ny = (ny / size) * half;
        array.set([p[0] + nx, p[1] + scroll + ny, p[2] - 14, p[0] - nx, p[1] + scroll - ny, p[2] - 14], i * 6);
      });
      trailPoints.needsUpdate = true;
    }
    return { mode, busy: flying || trail.visible };
  }

  function measureSpeed(ms) {
    if (lockQuality) return;
    slowFrames.push(ms);
    if (slowFrames.length < 45) return;
    const average = slowFrames.slice(5).reduce((sum, value) => sum + value, 0) / (slowFrames.length - 5);
    slowFrames = [];
    const before = quality.level,
      next = nextQuality(quality, average, QUALITY.length);
    if (next.level === -1) {
      onUnavailable?.("slow");
      return;
    }
    quality = next;
    if (quality.level !== before) layout();
  }

  function tick(now) {
    frame = 0;
    if (disposed || doc.hidden) {
      last = 0;
      return;
    }
    // Cases hanging still in the vault only need half the frames, and none behind an open dialog.
    if (resting && !force) {
      if (doc.querySelector("dialog[open]")) {
        last = 0;
        return;
      }
      if (now - painted < 30) {
        wake();
        return;
      }
    }
    force = false;
    painted = now;
    const gap = last ? now - last : 16;
    const dt = Math.min(gap / 1000, 0.06);
    last = now;
    time += dt;
    const scroll = view.scrollY;
    eased = damp(eased, scroll, 11, dt);
    if (Math.abs(eased - scroll) < 0.4) eased = scroll;
    pointer.x = damp(pointer.x, pointer.tx, 6, dt);
    pointer.y = damp(pointer.y, pointer.ty, 6, dt);
    const reach = camera.position.z;
    lamps[0].set(-W * 0.5 + pointer.x * W * 0.45, canvasHeight * 0.6, reach * 0.5);
    lamps[1].set(W * 0.62, canvasHeight * 0.2 - pointer.y * H * 0.4, reach * 0.62);
    lamps[2].set(Math.sin(time * 0.6) * W * 0.5, -canvasHeight * 0.55, reach * 0.45);
    lamps[3].set(W * 0.15, canvasHeight * 0.95, reach * 0.9);
    for (const item of cases) item.dt = dt;

    const pinned = part(eased, ...ranges.pin);
    const busyCases = drawCases(scroll, pinned);
    const travel = drawTraveller(scroll, pinned, dt);
    place(scroll > ranges.pin[0] && scroll < ranges.pin[1] ? "fixed" : travel.mode, scroll);
    const casesShown = cases.some((item) => item.shown),
      anything = casesShown || cases[lead].disc.visible;
    if (anything || drawn3d) renderer.render(scene, camera);
    drawn3d = anything;
    pointerMatters = casesShown;

    const moving =
      eased !== scroll ||
      (pointerMatters && (Math.abs(pointer.x - pointer.tx) > 0.002 || Math.abs(pointer.y - pointer.ty) > 0.002));
    resting = !moving && !travel.busy && !busyCases;
    const hanging = casesShown && pinned > 0 && pinned < 1;
    if (!resting || hanging) {
      if (!resting) measureSpeed(gap);
      wake();
    } else {
      last = 0;
      slowFrames = [];
    }
  }
  function wake() {
    if (!frame && !disposed && !doc.hidden && ranges) frame = view.requestAnimationFrame(tick);
  }
  function lost(event) {
    event.preventDefault();
    onUnavailable?.("lost");
  }

  const sizes = "ResizeObserver" in view ? new view.ResizeObserver(layout) : null;
  const schemes = new view.MutationObserver(applyScheme);

  function dispose() {
    if (disposed) return;
    disposed = true;
    view.cancelAnimationFrame(frame);
    sizes?.disconnect();
    schemes.disconnect();
    view.removeEventListener("scroll", wake);
    view.removeEventListener("resize", layout);
    view.removeEventListener("pointermove", onPointer);
    doc.removeEventListener("visibilitychange", wake);
    canvas.removeEventListener("webglcontextlost", lost);
    cover.style.opacity = "";
    vault.style.removeProperty("--quest-pin");
    slots.forEach((slot) => slot.removeAttribute("data-landed"));
    steps.style.removeProperty("--quest-line");
    stepCards.forEach((card) => card.removeAttribute("data-lit"));
    resources.forEach((resource) => resource.dispose());
    scene.clear();
    renderer.dispose();
    renderer.forceContextLoss();
    host.remove();
  }

  canvas.addEventListener("webglcontextlost", lost);

  // Everything is built, compiled and drawn once at postage-stamp size before the page changes at all,
  // in short steps so scrolling stays smooth meanwhile.
  const pause = () =>
    new Promise((resolve) =>
      view.requestIdleCallback ? view.requestIdleCallback(resolve, { timeout: 120 }) : view.setTimeout(resolve, 16),
    );
  async function prepare() {
    renderer.setSize(64, 64, false);
    camera.position.z = 100;
    await pause();
    if (disposed) return;
    bakeStudio();
    for (const [index, slot] of slots.entries()) {
      await pause();
      if (disposed) return;
      cases.push(makeCase(slot, index));
    }
    applyScheme();
    const [first] = cases,
      parts = [...cases.map((item) => item.group), first.disc, first.glow, first.sparks, trail];
    scene.children.forEach((child) => (child.visible = child.isLight === true));
    for (const step of parts) {
      await pause();
      if (disposed) return;
      step.visible = true;
      await renderer.compileAsync(step, camera, scene);
      if (disposed) return;
      renderer.render(scene, camera);
      step.visible = false;
    }
  }
  function begin() {
    doc.body.append(host);
    view.addEventListener("scroll", wake, { passive: true });
    view.addEventListener("resize", layout);
    view.addEventListener("pointermove", onPointer, { passive: true });
    doc.addEventListener("visibilitychange", wake);
    schemes.observe(root, { attributes: true, attributeFilter: ["data-scheme"] });
    eased = view.scrollY;
    applyScheme();
    layout();
    sizes?.observe(find("#main-content") || doc.body);
  }
  return { ready: prepare(), begin, dispose, ranges: () => ranges };
}