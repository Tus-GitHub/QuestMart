import {
  AdditiveBlending, BackSide, BoxGeometry, BufferAttribute, BufferGeometry, CircleGeometry, Color, CylinderGeometry, DoubleSide,
  Group, Mesh, MeshBasicMaterial, PlaneGeometry, Points, RepeatWrapping, RingGeometry, ShaderMaterial, SphereGeometry,
  SRGBColorSpace, TextureLoader, TorusGeometry, Vector3,
} from "three";
import { fromPavilion, GATE_Z, HALF_DOOR, HALF_WALL, LAND, PAD, PAVILIONS, RADIUS, TREES, WALL_TOP, WALL_Z } from "./plan.mjs";
import { AURORA, board, canvasTexture, letter, NOISE, paint, scatter, seeded } from "./look.mjs";

const LIME = 0xb6f25c;
const TURN = Math.PI * 2;
const GREENS = [0x2f7a4a, 0x3a9356, 0x246040];
/** One colour for each place, on its path, its light and its button. */
export const TONES = { games: 0xb6f25c, sell: 0xffb73d, market: 0x53d0e8, lab: 0x86f7c4 };

const trail = (from, to, count) => Array.from({ length: count }, (_, i) => ({ x: from.x + ((to.x - from.x) * i) / count, z: from.z + ((to.z - from.z) * i) / count }));
const pads = { sell: fromPavilion("sell", 0, PAD.z), market: fromPavilion("market", 0, PAD.z) };
/** Coins along the paths, like the run of them behind the gate in TS Labs. */
export const COINS = [
  ...trail({ x: 0, z: 28 }, { x: 0, z: 5 }, 8),
  ...trail({ x: -3.6, z: 11.9 }, pads.sell, 5),
  ...trail({ x: 3.6, z: 11.9 }, pads.market, 5),
];

/** The block sky from behind the QuestMart gate, with the lab's aurora showing through it in blocks. */
function sky(shared) {
  const mesh = new Mesh(
    new SphereGeometry(420, 32, 20),
    new ShaderMaterial({
      uniforms: shared,
      side: BackSide,
      depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec3 vD;
        void main(){ vec4 w=modelMatrix*vec4(position,1.); vD=w.xyz-cameraPosition; gl_Position=projectionMatrix*viewMatrix*w; }`,
      fragmentShader: /* glsl */ `
        varying vec3 vD; uniform float uTime,uDim;
        ${NOISE}${AURORA}
        void main(){
          vec3 d=normalize(vD);
          vec2 q=floor(vec2(atan(d.x,-d.z)*26.,asin(d.y)*26.));
          vec2 at=(q+.5)/26.;
          vec3 block=vec3(sin(at.x)*cos(at.y),sin(at.y),-cos(at.x)*cos(at.y));
          float y=block.y;
          vec3 c=mix(vec3(.09,.19,.06),vec3(.012,.055,.044),smoothstep(-.02,.26,y));
          c=mix(c,vec3(.004,.008,.016),smoothstep(.16,.55,y));
          vec3 light=aurora(block,uTime);
          c+=light*(.10+.34*smoothstep(.25,1.1,max(light.g,light.b)));
          c*=smoothstep(-.03,.0,d.y);
          float s=hash21(q+3.);
          c+=vec3(.85,1.,.6)*step(.982,s)*step(.2,y)*(.25+.5*step(.5,fract(uTime*.6+s*50.)));
          gl_FragColor=vec4(c*(1.-uDim*.72),1.);
        }`,
    }),
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return mesh;
}


/** The lake around the island: the lab's own water, with the aurora lying on it. */
function water(shared) {
  const mesh = new Mesh(
    new RingGeometry(LAND - 1, 430, 96, 1).rotateX(-Math.PI / 2).translate(0, -0.9, 0),
    paint(shared, {
      head: AURORA,
      shade: /* glsl */ `
        vec3 v=normalize(vL-cameraPosition);
        float far=length(vL.xz-cameraPosition.xz);
        vec2 w=vec2(gnoise(vL.xz*.35+uTime*.22),gnoise(vL.xz*.35-uTime*.2+9.))/(1.+far*.02);
        vec3 up=normalize(vec3(v.x+w.x*.22,abs(v.y)+.05+w.y*.05,v.z+w.y*.22));
        col=vec3(.004,.012,.014);
        emit=vec3(.004,.014,.016)+aurora(up,uTime)*.55+vec3(.42,.9,.4)*pulseAt(vL.xz)*.15;
        emit+=vec3(.46,.92,.22)*exp(-(length(vL.xz)-${LAND.toFixed(1)})*.8)*.10;`,
    }),
  );
  mesh.renderOrder = -5;
  return mesh;
}

/** A skyline of blocks across the lake, moving to a beat, with a few lights on. */
function skyline(shared) {
  const random = seeded(44);
  const items = [];
  const size = 6;
  for (let i = -32; i <= 32; i++) {
    for (let j = -32; j <= 32; j++) {
      const x = i * size;
      const z = j * size;
      const r = Math.hypot(x, z);
      if (r < 92 || r > 190) continue;
      const open = Math.exp(-((x / 26) ** 2)) * (z > 0 ? 0.92 : 0.35); // open water behind the gate
      const wave = Math.sin(x * 0.045) + Math.sin(z * 0.052 + x * 0.021) + Math.sin(x * 0.11 - z * 0.08) * 0.5;
      const h = ((r - 92) * 0.16 + wave * 6 + random() ** 2 * 17) * (1 - open);
      if (h < 2.5) continue;
      items.push({
        at: new Vector3(x, Math.round(h / 2) - 1, z),
        scale: new Vector3(size * 0.95, Math.round(h / 2) * 2, size * 0.95),
        seed: 0.15 + random() * 0.85,
        color: new Color(GREENS[Math.floor(random() * 3)]),
      });
    }
  }
  return scatter(
    new BoxGeometry(1, 1, 1),
    paint(shared, {
      seeded: true,
      move: "float beat=floor((sin(uTime*.7+o.x*.05+o.z*.04)*.5+.5)*4.)/4.; o.y+=beat*1.6;",
      shade: /* glsl */ `
        float top=step(.5,n.y);
        vec2 g=abs(vUv-.5);
        float line=step(.465,max(g.x,g.y));
        vec2 pane=vec2(vUv.x*4.,vL.y*.55), id=floor(pane), f=abs(fract(pane)-.5);
        float lit=step(.93,hash21(id+vS*91.))*step(max(f.x,f.y),.3)*(1.-top);
        col=mix(col*.30,col*.75,top);
        emit=vec3(.42,.90,.20)*line*top*.6+mix(vec3(.95,.72,.25),vec3(.25,.95,.7),step(.5,vS))*lit*.55;`,
    }),
    items,
  );
}

/** Blocks that make up a tree standing at a point. */
function tree(random, x, y, z, height, seed = 0) {
  const blocks = [];
  const thick = height * 0.09;
  blocks.push({ at: new Vector3(x, y + height * 0.24, z), scale: new Vector3(thick, height * 0.48, thick), color: new Color(0x4a3a26), seed });
  const crown = [[0, 0.62, 0, 0.52], [0.24, 0.52, 0.1, 0.32], [-0.22, 0.55, -0.12, 0.34], [0.05, 0.5, -0.26, 0.3], [-0.06, 0.52, 0.26, 0.28], [0.04, 0.88, 0.02, 0.3]];
  for (const [ox, oy, oz, s] of crown) {
    const size = height * s * (0.9 + random() * 0.2);
    blocks.push({ at: new Vector3(x + ox * height, y + oy * height, z + oz * height), scale: new Vector3(size, size * 0.8, size), color: new Color(GREENS[Math.floor(random() * 3)]), seed });
  }
  return blocks;
}
const LEAVES = /* glsl */ `
  vec2 g=abs(vUv-.5);
  float line=step(.462,max(g.x,g.y));
  col*=mix(.55,1.,step(.5,n.y));
  emit=vC*(line*.55+pulseAt(vL.xz)*.8);`;

/** The shore of loose blocks and the trees on it. */
function shore(shared) {
  const random = seeded(7);
  const items = [];
  for (let a = 0; a < TURN; a += 0.034) {
    for (let k = 0; k < 2; k++) {
      const r = LAND - 0.6 + k * 1.3 + random() * 0.8;
      const x = Math.sin(a) * r;
      const z = Math.cos(a) * r;
      const size = 1.1 + random() * 0.8;
      const h = random() ** 3 * (Math.abs(x) < 9 && z > 0 ? 0.3 : 1.7) - k * 0.45;
      items.push({ at: new Vector3(x, h - 1, z), scale: new Vector3(size, 2, size), color: new Color(GREENS[Math.floor(random() * 3)]).multiplyScalar(0.7) });
    }
  }
  for (const [x, z, height] of TREES) items.push(...tree(random, x, 0, z, height));
  return scatter(new BoxGeometry(1, 1, 1), paint(shared, { shade: LEAVES }), items);
}

/** Islands that hang in the air, each with a tree or two. */
const ISLANDS = [
  [-58, 20, -30, 6], [60, 26, -22, 7], [-46, 31, -72, 8], [50, 36, -78, 9], [-74, 15, 16, 6], [72, 18, 26, 6], [-40, 24, 62, 6], [44, 22, 60, 5], [4, 44, -96, 9],
];
function islands(shared) {
  const random = seeded(12);
  const items = [];
  const size = 1.7;
  ISLANDS.forEach(([x, y, z, radius], n) => {
    const seed = (n + 1) / (ISLANDS.length + 1);
    const reach = Math.ceil(radius / size);
    for (let i = -reach; i <= reach; i++) {
      for (let j = -reach; j <= reach; j++) {
        const d = Math.hypot(i, j) * size;
        if (d > radius * (0.8 + random() * 0.25)) continue;
        const deep = (1 - d / radius) * radius * 1.1 + random() * 2 + 0.8;
        items.push({ at: new Vector3(x + i * size, y - deep / 2, z + j * size), scale: new Vector3(size * 0.96, deep, size * 0.96), color: new Color(GREENS[Math.floor(random() * 3)]), seed });
      }
    }
    items.push(...tree(random, x, y, z, radius * 0.95, seed), ...tree(random, x + radius * 0.5, y, z - radius * 0.35, radius * 0.6, seed));
  });
  return scatter(
    new BoxGeometry(1, 1, 1),
    paint(shared, { seeded: true, move: "o.y+=sin(uTime*.35+vS*40.)*1.1;", shade: LEAVES }),
    items,
  );
}

/** Low lamps on both sides of every path. */
function lamps(shared) {
  const posts = [];
  const caps = { lab: [], sell: [], market: [], games: [] };
  const along = (name, from, to, count) => {
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    const l = Math.hypot(dx, dz);
    for (let i = 0; i < count; i++) {
      for (const side of [-1, 1]) {
        const t = (i + 0.5) / count;
        const x = from.x + dx * t + (dz / l) * side * 2.3;
        const z = from.z + dz * t - (dx / l) * side * 2.3;
        posts.push({ at: new Vector3(x, 0.45, z), scale: new Vector3(0.14, 0.9, 0.14) });
        caps[name].push({ at: new Vector3(x, 0.96, z), scale: 0.2 });
      }
    }
  };
  along("lab", { x: 0, z: GATE_Z - 3 }, { x: 0, z: 16 }, 5);
  along("sell", { x: -6, z: 10.5 }, pads.sell, 3);
  along("market", { x: 6, z: 10.5 }, pads.market, 3);
  along("games", { x: 0, z: -7 }, { x: 0, z: -26 }, 4);
  const box = () => new BoxGeometry(1, 1, 1);
  const group = new Group();
  group.add(scatter(box(), paint(shared, { color: 0x24332b }), posts));
  for (const [name, items] of Object.entries(caps)) group.add(scatter(box(), new MeshBasicMaterial({ color: new Color(TONES[name]).multiplyScalar(1.6) }), items));
  return group;
}

/** Dark glass over the reflections, with lit paths to every place and blocks that light up when touched. */
function floor(shared, small) {
  const vec = ({ x, z }) => `vec2(${x.toFixed(3)},${z.toFixed(3)})`;
  const tone = (name) => `vec3(${new Color(TONES[name]).toArray().map((v) => v.toFixed(3)).join(",")})`;
  const mesh = new Mesh(
    new CircleGeometry(LAND, 128).rotateX(-Math.PI / 2),
    paint(shared, {
      glass: true,
      head: /* glsl */ `
        ${AURORA}
        float inked(float d,float w,float px){ return smoothstep(w+px,w,abs(d))*min(1.,w/px*1.4); }
        vec3 path(vec2 p,vec2 a,vec2 b,vec3 tone,float px,float t){
          vec2 ab=b-a; float l=length(ab); vec2 u=ab/l; vec2 q=p-a;
          float s=dot(q,u), d=q.x*u.y-q.y*u.x, on=smoothstep(-.4,.4,s)*smoothstep(l+.4,l-.4,s);
          float dash=smoothstep(.6,1.,fract(-s*.11+t*.45));
          return tone*on*(inked(d,.05,px)*(.25+1.5*dash)+.5*inked(abs(d)-1.5,.025,px)+.05*step(abs(d),1.5)*(1.+2.*dash));
        }`,
      shade: /* glsl */ `
        vec2 p=vL.xz, cell=floor(p), mid=cell+.5;
        float r=length(p), a=atan(p.x,-p.y);
        vec2 dx=dFdx(p), dy=dFdy(p);
        float px=max(length(dx),length(dy))+1e-4, near=smoothstep(.16,.02,px);
        vec2 f=abs(fract(p)-.5);
        float seam=smoothstep(.475,.49,max(f.x,f.y))*near;
        float h=hash21(cell+9.);
        float ring=pulseAt(mid);
        vec3 lime=vec3(.46,.92,.22), mint=vec3(.17,1.,.62);
        col=vec3(.010,.022,.018);
        emit=lime*seam*(.030+ring*.35);
        emit+=mix(lime,mint,h)*(ring*(.22+.35*h)+ring*ring*.5)*(1.-seam*.4);
        emit+=lime*step(.988,h)*near*(.03+.10*pow(max(sin(uTime*.9+h*900.),0.),6.));
        float rings=inked(r-5.4,.04,px)+inked(r-14.,.05,px)+.6*inked(r-14.7,.02,px)+.8*inked(r-${(LAND - 1).toFixed(1)},.05,px);
        float five=abs(fract(a*57.29578/5.+.5)-.5)*5.*r*.0174533;
        rings+=inked(five,.03,px)*step(14.,r)*step(r,14.7);
        emit+=mix(mint,lime,.5)*rings*.34;
        emit+=path(p,vec2(0.,${(GATE_Z - 2).toFixed(1)}),vec2(0.,5.4),${tone("lab")},px,uTime);
        emit+=path(p,vec2(0.,-5.4),vec2(0.,${(WALL_Z - RADIUS + 7).toFixed(1)}),${tone("games")},px,uTime);
        emit+=path(p,vec2(-3.6,11.9),${vec(pads.sell)},${tone("sell")},px,uTime);
        emit+=path(p,vec2(3.6,11.9),${vec(pads.market)},${tone("market")},px,uTime);
        vec3 v=normalize(cameraPosition-vL);
        float grazing=pow(1.-clamp(v.y,0.,1.),4.);
        emit+=vec3(.05,.11,.05)*grazing*.35;
        ${small ? "" : "emit+=aurora(normalize(vec3(-v.x,v.y+.03,-v.z)),uTime)*(.05+.16*grazing);"}
        alpha=mix(.93,.70,grazing);
        alpha=max(alpha,smoothstep(${(LAND - 4).toFixed(1)},${(LAND - 1).toFixed(1)},r));`,
    }),
  );
  mesh.renderOrder = 5;
  return mesh;
}

/** An arc of the wall, as three's cylinders measure it. */
const arc = (radius, height, y, top = radius) =>
  new CylinderGeometry(top, radius, height, 72, 1, true, Math.PI - HALF_WALL - 0.02, HALF_WALL * 2 + 0.04).translate(0, y, 0);

/** What the games hang on: a lattice of light between two rails, towers at both ends, and the desk with the tabs. */
function wall(shared) {
  const group = new Group();
  const lattice = paint(shared, {
    add: true,
    side: DoubleSide,
    shade: /* glsl */ `
      float a=atan(vL.x,-(vL.z+${(-WALL_Z).toFixed(1)}));
      vec2 g=vec2(a*${RADIUS.toFixed(1)},vL.y), f=abs(fract(g)-.5), w=fwidth(g);
      float line=max(smoothstep(.5-.03-w.x,.5-.02,f.x),smoothstep(.5-.03-w.y,.5-.02,f.y));
      line*=smoothstep(.45,.1,max(w.x,w.y));
      float scan=fract(a*.5-uTime*.05)-.5;
      float beam=exp(-scan*scan*900.), wake=exp(-max(-scan,0.)*9.)*step(scan,0.);
      col=vec3(0.);
      emit=vec3(.38,.86,.26)*(line*(.06+wake*.12+pulseAt(vL.xz)*.6)+beam*.06);`,
  });
  const backing = paint(shared, { glass: true, side: DoubleSide, shade: "col=vec3(.006,.014,.012); alpha=.78;" });
  const stone = paint(shared, { color: 0x1d2a24, side: DoubleSide, shade: "emit=vec3(.42,.90,.20)*pulseAt(vL.xz)*.10;" });
  const light = new MeshBasicMaterial({ color: new Color(LIME).multiplyScalar(1.15) });
  const rail = (radius, tube, y, material) => {
    const mesh = new Mesh(new TorusGeometry(radius, tube, 8, 96, HALF_WALL * 2).rotateZ(-HALF_WALL - Math.PI / 2).rotateX(Math.PI / 2), material);
    mesh.position.y = y;
    return mesh;
  };
  const middle = (WALL_TOP + 1.2) / 2;
  const back = new Mesh(arc(RADIUS + 0.7, WALL_TOP - 1.2, middle), backing);
  const grid = new Mesh(arc(RADIUS + 0.4, WALL_TOP - 1.4, middle), lattice);
  back.renderOrder = 6;
  grid.renderOrder = 7;
  const desk = RADIUS - 5.6;
  group.add(
    back, grid,
    rail(RADIUS + 0.4, 0.3, WALL_TOP + 0.1, stone), rail(RADIUS + 0.05, 0.07, WALL_TOP, light),
    rail(RADIUS + 0.4, 0.3, 1.1, stone), rail(RADIUS + 0.05, 0.05, 1.35, light),
    new Mesh(arc(desk, 0.5, 0.25), stone), new Mesh(arc(desk, 0.66, 0.78, desk + 0.3), stone), rail(desk, 0.045, 0.5, light),
  );
  // The towers at the ends, still coming loose at the top.
  const random = seeded(5);
  const blocks = [];
  const loose = Math.ceil(WALL_TOP) + 1;
  for (const side of [-1, 1]) {
    const angle = side * (HALF_WALL + 0.045);
    for (let y = 0; y < loose + 4; y++) {
      for (let k = 0; k < (y > loose ? 1 : 3); k++) {
        const r = RADIUS - 0.8 + k * 1.05 + (random() - 0.5) * 0.3 + (y > loose ? random() * 2 : 0);
        blocks.push({ at: new Vector3(Math.sin(angle) * r + (random() - 0.5) * 0.4, 0.5 + y * 1.02, -Math.cos(angle) * r), scale: 0.98, seed: random() < 0.12 ? 0.85 : 0 });
      }
    }
  }
  group.add(scatter(new BoxGeometry(1, 1, 1), paint(shared, { color: 0x2a3830, seeded: true, move: `o.y+=max(0.,o.y-${loose.toFixed(1)})*.10*sin(uTime*.9+o.x*3.+o.y*2.);`, shade: "vec2 g=abs(vUv-.5); emit=vec3(.46,.92,.22)*(vS*1.2+step(.455,max(g.x,g.y))*.07);" }), blocks));
  group.position.z = WALL_Z;
  return group;
}

/** The QuestMart gate from the lake in TS Labs, built from blocks and still coming loose at the top. */
function gate(shared, z, turned, words, glow, windowShade) {
  const cell = 0.5;
  const rows = [4, 4, 4, 4, 4, 4, 4, 3, 2];
  const isOpen = (x, y) => y >= 0 && y < rows.length && x >= -rows[y] && x < rows[y];
  const random = seeded(99);
  const stones = [];
  const lining = [];
  for (let y = 0; y < 13; y++) {
    for (let x = -8; x < 8; x++) {
      const at = new Vector3((x + 0.5) * cell, (y + 0.5) * cell, 0);
      if (isOpen(x, y)) {
        const thin = 0.035;
        if (!isOpen(x - 1, y)) lining.push({ at: new Vector3(x * cell, at.y, 0.3), scale: new Vector3(thin, cell + thin, thin) });
        if (!isOpen(x + 1, y)) lining.push({ at: new Vector3((x + 1) * cell, at.y, 0.3), scale: new Vector3(thin, cell + thin, thin) });
        if (!isOpen(x, y + 1)) lining.push({ at: new Vector3(at.x, (y + 1) * cell, 0.3), scale: new Vector3(cell + thin, thin, thin) });
        continue;
      }
      let near = 9;
      for (let oy = -3; oy <= 3; oy++)
        for (let ox = -3; ox <= 3; ox++) if (isOpen(x + ox, y + oy)) near = Math.min(near, Math.max(Math.abs(ox), Math.abs(oy)));
      const loose = y > 8;
      if (!(near === 1 || (near === 2 && random() < (loose ? 0.45 : 0.3)) || (near === 3 && loose && random() < 0.28))) continue;
      at.z = near === 1 ? 0 : (random() - 0.5) * 0.7;
      stones.push({ at, scale: new Vector3(cell * 0.96, cell * 0.96, cell * (near === 1 ? 1 + random() * 0.7 : 0.6 + random() * 0.6)), seed: random() < 0.13 ? 0.85 : 0 });
    }
  }
  const group = new Group();
  const tone = new Color(glow);
  const glowing = `vec3(${tone.r.toFixed(3)},${tone.g.toFixed(3)},${tone.b.toFixed(3)})`;
  group.add(
    scatter(
      new BoxGeometry(1, 1, 1),
      paint(shared, {
        color: 0x2a3830,
        seeded: true,
        move: "o.y+=max(0.,o.y-4.6)*.16*sin(uTime*.9+o.x*3.+o.y*2.);",
        shade: `vec2 g=abs(vUv-.5); emit=${glowing}*(vS*1.3+step(.455,max(g.x,g.y))*.05);`,
      }),
      stones,
    ),
    scatter(new BoxGeometry(1, 1, 1), new MeshBasicMaterial({ color: tone.clone().multiplyScalar(1.7) }), lining),
  );
  const view = new Mesh(
    new PlaneGeometry(4, 4.5).translate(0, 2.25, 0),
    new ShaderMaterial({
      uniforms: shared,
      vertexShader: /* glsl */ `
        varying vec3 vL; varying vec2 vP;
        void main(){ vP=position.xy; vec4 w=modelMatrix*vec4(position,1.); vL=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
      fragmentShader: /* glsl */ `
        varying vec3 vL; varying vec2 vP; uniform float uTime,uDim;
        ${NOISE}${AURORA}
        void main(){
          vec3 c; ${windowShade}
          float edge=min(2.-abs(vP.x),min(4.5-vP.y,vP.y+1.));
          vec2 q=vP*.8+.8*vec2(gnoise(vP*.8+uTime*.22),gnoise(vP*.8-uTime*.22+7.));
          float n=gnoise(q*1.3-vec2(0.,uTime*.35));
          c+=${glowing}*(exp(-edge*5.)*(.5+.6*n)+exp(-n*n*40.)*.05);
          gl_FragColor=vec4(c*(1.-uDim*.72),1.);
        }`,
    }),
  );
  const sign = new Mesh(
    new PlaneGeometry(5.6, 0.84),
    new MeshBasicMaterial({
      map: canvasTexture(letter(board(1024, 154), [words], { fill: 0.98 })),
      transparent: true,
      depthWrite: false,
      color: tone.clone().lerp(new Color(1, 1, 1), 0.5).multiplyScalar(1.1),
    }),
  );
  sign.position.set(0, 7.1, 0.1);
  sign.renderOrder = 12;
  group.add(view, sign);
  group.position.z = z;
  group.scale.setScalar(HALF_DOOR / 2);
  if (turned) group.rotation.y = Math.PI;
  return group;
}

/** Through this gate is the lake itself: the aurora, its reflection, and the other gates along the shore. */
const LAKE_VIEW = /* glsl */ `
  vec3 d=normalize(vL-cameraPosition);
  vec3 up=vec3(d.x,abs(d.y)+.004,d.z);
  float water=step(d.y,0.);
  up.x+=water*(gnoise(vec2(d.x*40.,1./(abs(d.y)+.02)*.8+uTime*.5))*.05);
  up=normalize(up);
  c=mix(vec3(.010,.030,.040),vec3(.003,.006,.014),smoothstep(0.,.5,up.y));
  c+=aurora(up,uTime)*1.35;
  float ridge=.03+.05*vnoise(vec2(atan(up.x,up.z)*7.,2.));
  c=mix(c,vec3(.004,.012,.014),step(up.y,ridge)*(1.-water));
  float a=atan(d.x,d.z);
  for(int i=0;i<3;i++){
    float at=(float(i)-1.)*.42+.09;
    vec3 tone=i==0?vec3(1.,.42,.25):i==1?vec3(1.,.2,.32):vec3(1.,.6,.12);
    float s=(a-at)*30.;
    c+=tone*exp(-s*s)*exp(-abs(d.y-.012)*mix(60.,16.,water))*.9;
  }
  c*=mix(1.,.55,water);`;

/** The ring from the lab, still turning overhead, now with both names on it. */
function halo(shared) {
  const group = new Group();
  const map = canvasTexture(letter(board(4096, 210), ["TS LABS", "QUESTMART"], { weight: 850, fill: 0.8 }));
  map.wrapS = RepeatWrapping;
  map.repeat.x = -2;
  const letters = new MeshBasicMaterial({ map, transparent: true, side: BackSide, depthWrite: false });
  letters.color.setScalar(1.25);
  const band = new Mesh(new CylinderGeometry(6.97, 6.97, 1.5, 96, 1, true), letters);
  band.renderOrder = 14;
  group.add(band);
  const stone = paint(shared, { color: 0x3a4b42 });
  const light = new MeshBasicMaterial({ color: new Color(0x86f7c4).multiplyScalar(1.2) });
  for (const y of [-1, 1]) {
    const ring = new Mesh(new TorusGeometry(7, 0.13, 8, 120).rotateX(Math.PI / 2), stone);
    const thread = new Mesh(new TorusGeometry(6.87, 0.022, 6, 120).rotateX(Math.PI / 2), light);
    ring.position.y = thread.position.y = y;
    group.add(ring, thread);
  }
  group.scale.setScalar(2.1);
  return group;
}

/** Three cases turning over the plinth in the middle. */
function plinth(shared, games, loader) {
  const group = new Group();
  const hex = new Mesh(
    new CylinderGeometry(1.45, 1.6, 0.42, 6).translate(0, 0.21, 0),
    paint(shared, { color: 0x24332b, shade: "emit=vec3(.42,.90,.20)*smoothstep(.37,.41,vL.y/2.4)*.5*step(n.y,.5);" }),
  );
  const beam = new Mesh(
    new CylinderGeometry(1.75, 0.95, 3.4, 32, 1, true).translate(0, 2.1, 0),
    paint(shared, {
      add: true,
      side: DoubleSide,
      shade: "col=vec3(0.); float y=(vL.y/2.4-.4)/3.4; emit=vec3(.42,.95,.45)*pow(1.-y,2.2)*(.05+.05*vnoise(vec2(atan(vL.x,vL.z)*9.,uTime*.7)));",
    }),
  );
  beam.renderOrder = 13;
  group.add(hex, beam);
  const ring = new Group();
  const cases = games.map((game, i) => {
    const box = new Group();
    const a = (i / games.length) * TURN;
    const cover = loader.load(`/_next/image?url=${encodeURIComponent(game.cover)}&w=640&q=75`);
    cover.colorSpace = SRGBColorSpace;
    cover.anisotropy = 4;
    const face = new Mesh(new PlaneGeometry(0.94, 1.36), new MeshBasicMaterial({ map: cover, color: new Color().setScalar(0.92) }));
    face.position.z = 0.066;
    const shell = new Mesh(new BoxGeometry(1, 1.42, 0.12), paint(shared, { color: 0x1a2320, shade: `emit=vec3(${new Color(game.color).toArray().map((v) => v.toFixed(3)).join(",")})*step(n.y,.5)*.10;` }));
    box.position.set(Math.sin(a) * 0.98, 0, Math.cos(a) * 0.98);
    box.rotation.y = a;
    box.add(shell, face);
    face.userData.target = { kind: "case", game, object: face };
    ring.add(box);
    return face;
  });
  ring.position.y = 1.72;
  group.add(ring);
  // Kept low enough to see the wall's cards past it.
  group.scale.setScalar(1.6);
  return { group, ring, cases };
}

function dust(shared, count) {
  const random = seeded(21);
  const position = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const r = 3 + Math.sqrt(random()) * 42;
    const a = random() * TURN;
    position.set([Math.sin(a) * r, 0.15 + random() ** 1.7 * 16, Math.cos(a) * r], i * 3);
    seed[i] = random();
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(position, 3));
  geometry.setAttribute("aSeed", new BufferAttribute(seed, 1));
  const points = new Points(
    geometry,
    new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: { ...shared, uScale: { value: 1000 } },
      vertexShader: /* glsl */ `
        attribute float aSeed; uniform float uTime,uScale; varying float vA,vS;
        void main(){
          float t=uTime*(.12+.2*aSeed)+aSeed*40.;
          vec4 v=viewMatrix*vec4(position+vec3(sin(t*1.3),sin(t)*.7,cos(t*.9))*1.6,1.);
          gl_Position=projectionMatrix*v;
          float d=-v.z;
          gl_PointSize=clamp(uScale*(.018+.034*aSeed*aSeed)/max(d,.1),1.,18.);
          vA=(.35+.65*sin(t*2.1)*sin(t*2.1))*smoothstep(.5,2.,d)*smoothstep(64.,24.,d);
          vS=aSeed;
        }`,
      // Square motes: even the dust is made of blocks here.
      fragmentShader: /* glsl */ `
        uniform float uDim; varying float vA,vS;
        void main(){
          vec2 q=abs(gl_PointCoord-.5);
          float a=step(max(q.x,q.y),.32);
          gl_FragColor=vec4(mix(vec3(.17,1.,.6),vec3(.72,.95,.36),vS)*.7,a*vA*.55*(1.-uDim*.72));
        }`,
    }),
  );
  points.frustumCulled = false;
  points.renderOrder = 20;
  return points;
}

/** Everything in the world but the games, the pavilions and the visitor. */
export function buildWorld(shared, { games, small }) {
  const group = new Group();
  const centre = plinth(shared, games, new TextureLoader());
  const ring = halo(shared);
  const motes = dust(shared, small ? 260 : 800);
  const coins = COINS.map(({ x, z }, i) => {
    const coin = new Mesh(
      new CylinderGeometry(0.24, 0.24, 0.07, 8).rotateX(Math.PI / 2),
      paint(shared, { color: 0xffc83a, shade: "emit=vec3(1.,.62,.12)*(.30+.7*pow(abs(n.z),8.));" }),
    );
    coin.position.set(x, 1.1, z);
    coin.userData.index = i;
    return coin;
  });
  group.add(
    sky(shared), water(shared), skyline(shared), islands(shared), shore(shared), floor(shared, small), lamps(shared), wall(shared),
    gate(shared, GATE_Z, true, "TS LABS", TONES.lab, LAKE_VIEW),
    ring, centre.group, motes, ...coins,
  );
  return {
    group,
    cases: centre.cases,
    /** Picks up the coins within reach; returns the ones just taken. */
    collect(x, z) {
      const taken = [];
      for (const coin of coins) {
        if (coin.userData.taken || Math.hypot(coin.position.x - x, coin.position.z - z) > 1.1) continue;
        coin.userData.taken = 0.001;
        taken.push(coin.userData.index);
      }
      return taken;
    },
    update(dt, time, still, viewHeight) {
      if (!still) {
        ring.rotation.y += dt * 0.035;
        centre.ring.rotation.y += dt * 0.28;
      }
      ring.position.y = 31 + Math.sin(time * 0.4) * 0.25;
      centre.ring.position.y = 1.72 + Math.sin(time * 0.8) * 0.05;
      motes.material.uniforms.uScale.value = viewHeight;
      for (const coin of coins) {
        const gone = coin.userData.taken ? (coin.userData.taken += dt * 2.6) : 0;
        coin.visible = gone < 1;
        coin.rotation.y = time * 2.4 + coin.userData.index * 0.5;
        coin.position.y = 1.1 + Math.sin(time * 2 + coin.userData.index) * 0.06 + gone * 1.2;
        coin.scale.setScalar(Math.max(0.001, 1 - gone));
      }
    },
  };
}
