import { Color, CylinderGeometry, Group, Mesh, MeshBasicMaterial, PlaneGeometry, RepeatWrapping, BackSide, ShaderMaterial } from "three";
import { damp, RADIUS, WALL_TOP, WALL_Z } from "./plan.mjs";
import { board, canvasTexture, letter } from "./look.mjs";

// Small and low, so they never stand in front of a card.
const WIDTH = 2.46;
const HEIGHT = 0.68;
const RING = RADIUS - 5.7;
const STEP = 2.62 / RING; // radians between two tabs

/** The tabs on the desk below the wall. */
export class Desk {
  group = new Group();
  meshes = [];
  constructor(shared, labels) {
    this.group.position.z = WALL_Z;
    const shape = new PlaneGeometry(WIDTH, HEIGHT);
    for (const label of labels) {
      const map = canvasTexture(letter(board(512, 144), [label], { weight: 700, size: 0.42, fill: 0.86 }));
      const material = new ShaderMaterial({
        transparent: true,
        uniforms: { ...shared, uMap: { value: map }, uOn: { value: 0 }, uHover: { value: 0 } },
        vertexShader: "varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
        fragmentShader: /* glsl */ `
          varying vec2 vUv; uniform sampler2D uMap; uniform float uOn,uHover,uDim;
          void main(){
            // The hexagon of the lab's own button.
            vec2 p=abs(vUv-.5)*vec2(${WIDTH.toFixed(2)},${HEIGHT.toFixed(2)});
            float d=max(p.y-${(HEIGHT / 2 - 0.03).toFixed(3)},p.x+p.y*.55-${(WIDTH / 2 - 0.03).toFixed(3)});
            float px=max(fwidth(d),1e-4);
            if(d>px) discard;
            float text=texture2D(uMap,vUv).a;
            vec3 lime=vec3(.46,.92,.22);
            vec3 c=mix(vec3(.014,.030,.024)+lime*uHover*.12,lime*.86,uOn);
            c=mix(c,mix(vec3(.80,.92,.86),vec3(.006,.02,.012),uOn),text);
            c+=lime*smoothstep(-.036-px,-.024,d)*(.35+.8*uHover)*(1.-uOn);
            gl_FragColor=vec4(c*(1.-uDim*.8),smoothstep(px,-px,d));
          }`,
      });
      const mesh = new Mesh(shape, material);
      const i = labels.indexOf(label) - (labels.length - 1) / 2;
      const angle = i * STEP;
      mesh.position.set(Math.sin(angle) * RING, 0.74, -Math.cos(angle) * RING);
      mesh.rotation.set(-0.427, -angle, 0, "YXZ");
      mesh.renderOrder = 11;
      mesh.userData.target = { kind: "tab", label, object: mesh };
      this.meshes.push(mesh);
      this.group.add(mesh);
    }
  }
  update(dt, active, hovered) {
    for (const mesh of this.meshes) {
      const u = mesh.material.uniforms;
      u.uOn.value = damp(u.uOn.value, mesh.userData.target.label === active ? 1 : 0, 9, dt);
      u.uHover.value = damp(u.uHover.value, mesh === hovered ? 1 : 0, 12, dt);
    }
  }
}

/** The name of the shelf, in large letters along the top of the wall. */
export class Title {
  group = new Group();
  #canvas = board(2048, 150);
  #map;
  #text = "";
  constructor(shared) {
    this.#map = canvasTexture(this.#canvas);
    this.#map.wrapS = RepeatWrapping;
    this.#map.repeat.x = -1; // read from inside the ring
    const arc = 0.62;
    const height = (arc * RADIUS * 150) / 2048;
    const material = new MeshBasicMaterial({ map: this.#map, transparent: true, side: BackSide, depthWrite: false, color: new Color(0xdff5c0) });
    const mesh = new Mesh(new CylinderGeometry(RADIUS, RADIUS, height, 40, 1, true, Math.PI - arc / 2, arc), material);
    mesh.position.set(0, WALL_TOP + 1.15, WALL_Z);
    mesh.renderOrder = 12;
    this.group.add(mesh);
    this.material = material;
    this.dim = shared.uDim;
  }
  set(text) {
    if (text === this.#text) return;
    this.#text = text;
    letter(this.#canvas, [text.toUpperCase()], { size: 0.92 });
    this.#map.needsUpdate = true;
  }
  update() {
    this.material.opacity = 1 - this.dim.value * 0.8;
  }
}
