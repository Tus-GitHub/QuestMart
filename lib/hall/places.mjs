import { BoxGeometry, Color, CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, PlaneGeometry, RingGeometry, ShaderMaterial, Vector3 } from "three";
import { CARD, clamp, damp, PAD, PAVILIONS, SCREEN, smooth, STAGE, TILE } from "./plan.mjs";
import { board, canvasTexture, FONT, letter, NOISE, paint, scatter, seeded } from "./look.mjs";
import { drawTile, tileMaterial } from "./shelf.mjs";
import { TONES } from "./world.mjs";

const PITCH = 0.8;

/** What a pavilion's screen says while nobody is using it. */
function poster(title, lines) {
  const canvas = board(1280, 1080);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  const say = (text, size, weight, y) => {
    let px = size;
    const set = () => {
      ctx.font = `${weight} ${px}px ${FONT}`;
      if ("fontStretch" in ctx) ctx.fontStretch = weight > 700 ? "expanded" : "normal";
    };
    set();
    const wide = ctx.measureText(text).width;
    if (wide > 1100) {
      px *= 1100 / wide;
      set();
    }
    ctx.fillText(text, 640, y);
  };
  say(title, 190, 820, 500);
  lines.forEach((text, i) => say(text, 62, 560, 640 + i * 84));
  return canvasTexture(canvas);
}

/** An open building with a screen at the back, a light on the floor in front and a beam you can see from anywhere. */
class Pavilion {
  group = new Group();
  constructor(shared, name, { sign, title, lines, stage }) {
    const { x, z, turn } = PAVILIONS[name];
    const tone = new Color(TONES[name]);
    const glow = `vec3(${tone.toArray().map((v) => v.toFixed(3)).join(",")})`;
    const random = seeded(name.length * 31);
    const right = stage ? 8.4 : 5.6;
    this.group.position.set(x, 0, z);
    this.group.rotation.y = turn;

    // The back wall, open where the screen is, crumbling upwards.
    const blocks = [];
    for (let y = 0; y < 14; y++) {
      for (let bx = -5.6; bx <= right; bx += PITCH) {
        const top = y * PITCH + PITCH / 2;
        const inScreen = Math.abs(bx) < SCREEN.width / 2 + 0.1 && Math.abs(top - SCREEN.y) < SCREEN.height / 2 + 0.1;
        if (inScreen || (y > 8 && random() < (y - 8) * 0.2)) continue;
        blocks.push({ at: new Vector3(bx, top, SCREEN.z - 0.62 + (random() - 0.5) * 0.4), scale: new Vector3(PITCH * 0.97, PITCH * 0.97, 0.8), seed: random() < 0.05 ? 0.7 : 0 });
      }
    }
    // Two pillars in front, the roof they carry.
    for (const side of [-6, right + 0.2]) {
      for (let y = 0; y < 9; y++) blocks.push({ at: new Vector3(side, y * 0.95 + 0.47, 1.4), scale: 0.92, seed: y === 8 ? 0.8 : 0 });
    }
    const middle = (right - 5.8) / 2;
    const span = right + 7.2;
    blocks.push({ at: new Vector3(middle, 8.75, -0.6), scale: new Vector3(span, 0.4, 5.2) });
    this.group.add(
      scatter(
        new BoxGeometry(1, 1, 1),
        paint(shared, { color: 0x2c3a33, seeded: true, shade: `vec2 g=abs(vUv-.5); emit=${glow}*(vS*1.2+step(.462,max(g.x,g.y))*.07+pulseAt(vL.xz)*.12);` }),
        blocks,
      ),
    );
    const light = new MeshBasicMaterial({ color: tone.clone().multiplyScalar(1.5) });
    const strip = (w, h, d, ax, ay, az) => {
      const mesh = new Mesh(new BoxGeometry(w, h, d), light);
      mesh.position.set(ax, ay, az);
      this.group.add(mesh);
    };
    strip(span, 0.08, 0.08, middle, 8.75, 2.04);
    const [hw, hh] = [SCREEN.width / 2 + 0.07, SCREEN.height / 2 + 0.07];
    for (const side of [-1, 1]) {
      strip(0.07, hh * 2, 0.07, side * hw, SCREEN.y, SCREEN.z + 0.05);
      strip(hw * 2 + 0.07, 0.07, 0.07, 0, SCREEN.y + side * hh, SCREEN.z + 0.05);
    }

    this.screen = new Mesh(
      new PlaneGeometry(SCREEN.width, SCREEN.height),
      new ShaderMaterial({
        uniforms: { ...shared, uMap: { value: poster(title, lines) }, uHover: { value: 0 }, uUsed: { value: 0 } },
        vertexShader: "varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
        fragmentShader: /* glsl */ `
          varying vec2 vUv; uniform sampler2D uMap; uniform float uTime,uHover,uUsed,uDim;
          ${NOISE}
          void main(){
            vec2 g=vec2(vUv.x*16.,vUv.y*13.5-uTime*.6), id=floor(g), f=abs(fract(g)-.5);
            float h=hash21(id);
            float lit=step(.80,h)*(.3+.7*pow(sin(uTime*.8+h*40.),2.))*smoothstep(.75,0.,vUv.y)*step(max(f.x,f.y),.42);
            vec3 c=vec3(.008,.014,.014)+${glow}*(lit*.30+exp(-vUv.y*4.)*.12);
            float scan=vUv.y-fract(-uTime*.12)*1.3+.15;
            c+=${glow}*exp(-scan*scan*500.)*.10;
            float words=texture2D(uMap,vUv).a;
            c=mix(c,mix(vec3(.88,.97,.92),${glow}*1.3,step(.50,vUv.y)),words*(1.-uUsed));
            c+=${glow}*uHover*.10*(1.-uUsed);
            gl_FragColor=vec4(c*(1.-uUsed*.55)*(1.-uDim*.72),1.);
          }`,
      }),
    );
    this.screen.position.set(0, SCREEN.y, SCREEN.z);
    this.screen.userData.target = { kind: "place", place: name, object: this.screen };

    const board2 = new Mesh(
      new PlaneGeometry(13, 1.95),
      new MeshBasicMaterial({ map: canvasTexture(letter(board(1536, 230), [sign], { fill: 0.98 })), transparent: true, depthWrite: false, side: DoubleSide, color: tone.clone().lerp(new Color(1, 1, 1), 0.35).multiplyScalar(1.25) }),
    );
    board2.position.set(middle, 10.3, 2.05);
    board2.renderOrder = 12;

    const shaft = (radius, height, strength, fall) => {
      const mesh = new Mesh(
        new CylinderGeometry(radius, radius, height, 40, 1, true).translate(0, height / 2, 0),
        paint(shared, { add: true, side: DoubleSide, shade: `col=vec3(0.); float y=vL.y/${height.toFixed(1)}; emit=${glow}*pow(1.-clamp(y,0.,1.),${fall.toFixed(1)})*${strength.toFixed(3)}*(.75+.25*sin(uTime*2.-vL.y*2.));` }),
      );
      mesh.renderOrder = 13;
      return mesh;
    };
    const beam = shaft(0.9, 90, 0.2, 1.4);
    beam.position.set(middle, 9, -2.4);
    const pool = shaft(PAD.radius, 1.5, 0.2, 1.6);
    pool.position.z = PAD.z;
    const ring = new Mesh(
      new RingGeometry(0.2, PAD.radius, 48, 1).rotateX(-Math.PI / 2),
      paint(shared, {
        add: true,
        shade: `vec2 p=vUv-.5; float r=length(p)*2.; col=vec3(0.); emit=${glow}*(smoothstep(.93,.96,r)*1.1+.16+.35*exp(-pow(fract(r-uTime*.45)-.5,2.)*60.));`,
      }),
    );
    ring.position.set(0, 0.03, PAD.z);
    ring.renderOrder = 8;
    this.group.add(this.screen, board2, beam, pool, ring);
    if (stage) {
      const foot = new Mesh(new CylinderGeometry(1.1, 1.4, 1.3, 6).translate(0, 0.65, 0), paint(shared, { color: 0x24332b, shade: `emit=${glow}*(step(.5,n.y)*.5+smoothstep(1.16,1.24,vL.y)*.6);` }));
      foot.position.set(STAGE.x, 0, STAGE.z);
      this.group.add(foot);
    }
  }
  update(dt, hovered, used) {
    const u = this.screen.material.uniforms;
    u.uHover.value = damp(u.uHover.value, hovered === this.screen ? 1 : 0, 10, dt);
    u.uUsed.value = damp(u.uUsed.value, used ? 1 : 0, 7, dt);
  }
}

export const blankDraft = { name: "Your game", line: "Pick it in the form", price: "", tone: "#ffb73d", art: [], item: {} };

/** The two pavilions, and the copy that takes shape beside the sell screen while its form is filled in. */
export class Places {
  group = new Group();
  #sell;
  #market;
  #tile;
  #canvas;
  #still;
  #draft = blankDraft;
  #edition = 0;
  #flight = null;
  #home = new Vector3();

  constructor(shared, { still, small }) {
    this.#still = still;
    this.#sell = new Pavilion(shared, "sell", { sign: "SELL A GAME", title: "SELL A GAME", lines: ["Step into the light", "and the form opens here"], stage: true });
    this.#market = new Pavilion(shared, "market", { sign: "PLAYER MARKET", title: "PLAYER MARKET", lines: ["Step into the light to put", "players' copies on the wall"] });
    const width = small ? 616 : 1232;
    this.#canvas = board(width, Math.round((width * CARD.height) / CARD.width));
    this.#tile = new Mesh(new PlaneGeometry(TILE.width, TILE.height), tileMaterial(shared, canvasTexture(this.#canvas)));
    this.#tile.renderOrder = 14;
    this.#tile.material.uniforms.uClear.value = 1;
    this.#home.set(STAGE.x, STAGE.y, STAGE.z).applyAxisAngle(new Vector3(0, 1, 0), PAVILIONS.sell.turn).add(new Vector3(PAVILIONS.sell.x, 0, PAVILIONS.sell.z));
    this.#tile.scale.setScalar(STAGE.width / TILE.width);
    this.group.add(this.#sell.group, this.#market.group, this.#tile);
    this.show(blankDraft, Promise.resolve(null));
  }
  get screens() {
    return [this.#sell.screen, this.#market.screen];
  }
  /** Shows what is being sold. `picture` resolves to its cover. */
  show(draft, picture) {
    const edition = ++this.#edition;
    this.#draft = draft;
    const u = this.#tile.material.uniforms;
    const draw = (image) => {
      drawTile(this.#canvas, draft, image);
      u.uMap.value.needsUpdate = true;
    };
    u.uTone.value.set(draft.tone);
    void picture.then((image) => {
      if (edition === this.#edition) draw(image);
    });
  }
  /** Throws the finished copy up onto the wall. */
  launch(to) {
    this.#flight = { t: 0, to };
  }
  update(dt, time, hovered, selling) {
    this.#sell.update(dt, hovered, selling);
    this.#market.update(dt, hovered, false);
    const u = this.#tile.material.uniforms;
    const mesh = this.#tile;
    const sway = this.#still ? 0 : 1;
    mesh.rotation.set(0, PAVILIONS.sell.turn + sway * Math.sin(time * 0.7) * 0.08, 0);
    mesh.position.copy(this.#home);
    mesh.position.y += sway * Math.sin(time * 1.1) * 0.08;
    let scale = STAGE.width / TILE.width;
    if (this.#flight) {
      const t = clamp((this.#flight.t += dt / (this.#still ? 0.3 : 1.9)));
      const e = smooth(0.12, 1, t);
      mesh.position.lerpVectors(this.#home, this.#flight.to, e);
      mesh.position.y += Math.sin(e * Math.PI) * 16 + smooth(0, 0.2, t) * 0.8 * (1 - e);
      mesh.rotation.y += sway * e * Math.PI * 4;
      scale += (1 - scale) * e;
      u.uHover.value = 1 - e;
      if (t >= 1) {
        // Back on its stand, blank, for the next one.
        this.#flight = null;
        u.uShow.value = u.uHover.value = 0;
        this.show(blankDraft, Promise.resolve(null));
      }
    } else u.uShow.value = Math.min(1, u.uShow.value + dt * 1.3);
    mesh.scale.setScalar(scale);
  }
}
