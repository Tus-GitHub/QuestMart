// Light, air and materials of the walk-in hall. The block world is the one behind the QuestMart gate in
// TS Labs (tslabs/src/world/rooms), so walking in from there never feels like changing places.
import {
  AdditiveBlending, CanvasTexture, Color, FrontSide, InstancedBufferAttribute, InstancedMesh, LinearFilter,
  LinearMipmapLinearFilter, Matrix4, Mesh, NoBlending, NormalBlending, OrthographicCamera, PlaneGeometry,
  ShaderMaterial, SRGBColorSpace, Vector3, Vector4,
} from "three";

export const PULSES = 6;
/** Uniforms shared by everything in the hall. A pulse is x, z, age, strength. */
export const makeShared = () => ({
  uTime: { value: 0 },
  uPulse: { value: Array.from({ length: PULSES }, () => new Vector4(0, 0, 99, 0)) },
  uFog: { value: new Color(0x14301f) },
  uDensity: { value: 0.0062 },
  uKey: { value: new Color(0xe9ffb0).multiplyScalar(0.85) },
  uKeyFrom: { value: new Vector3(-0.5, 0.8, 0.35).normalize() },
  uAbove: { value: new Color(0x39564a) },
  uBelow: { value: new Color(0x0c1512) },
  uDim: { value: 0 },
});

export const NOISE = /* glsl */ `
float hash21(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec2 hash22(vec2 p){ vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yzx+33.33); return fract((q.xx+q.yz)*q.zy); }
float vnoise(vec2 p){
  vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.-2.*f);
  return mix(mix(hash21(i),hash21(i+vec2(1.,0.)),u.x), mix(hash21(i+vec2(0.,1.)),hash21(i+vec2(1.,1.)),u.x), u.y);
}
float gnoise(vec2 p){
  vec2 i=floor(p), f=fract(p); vec2 u=f*f*f*(f*(f*6.-15.)+10.);
  float a=dot(hash22(i)*2.-1., f);
  float b=dot(hash22(i+vec2(1.,0.))*2.-1., f-vec2(1.,0.));
  float c=dot(hash22(i+vec2(0.,1.))*2.-1., f-vec2(0.,1.));
  float d=dot(hash22(i+vec2(1.,1.))*2.-1., f-vec2(1.,1.));
  return mix(mix(a,b,u.x), mix(c,d,u.x), u.y);
}
`;
/** The rings that clicks, steps and landings send out. Needs uPulse. */
export const RINGS = /* glsl */ `
uniform vec4 uPulse[${PULSES}];
float pulseAt(vec2 p){
  float k=0.;
  for(int i=0;i<${PULSES};i++){
    vec4 q=uPulse[i];
    if(q.w<=0.) continue;
    float d=length(p-q.xy)-q.z*9.;
    k+=q.w*exp(-d*d*.55)*exp(-q.z*.9);
  }
  return k;
}
`;
/** The lab's sky: curtains of light by direction. Needs NOISE. */
export const AURORA = /* glsl */ `
vec3 aurora(vec3 d, float t){
  float up=max(d.y,0.);
  vec2 p=d.xz/(up+.14)*.62;
  p+=.55*vec2(gnoise(p*.8+vec2(t*.03,3.1)),gnoise(p*.8+vec2(7.7,-t*.024)));
  float a=gnoise(p+vec2(t*.014,0.)), b=gnoise(p*1.5+vec2(31.,-t*.012));
  float line=exp(-a*a*110.)+.6*exp(-b*b*130.)+.22*exp(-a*a*14.);
  float rays=.45+.9*vnoise(p*8.+t*.25);
  vec3 tint=mix(vec3(.17,1.,.6),vec3(.13,.83,.72),smoothstep(.1,.4,up));
  tint=mix(tint,vec3(.48,.30,1.),smoothstep(.32,.8,up));
  return tint*line*rays*smoothstep(.02,.24,up);
}
`;

/* ---- Passes over the whole picture ---------------------------------------------------------- */

const quad = new Mesh(new PlaneGeometry(2, 2));
quad.frustumCulled = false;
const flat = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
export function blit(renderer, material, target) {
  quad.material = material;
  renderer.setRenderTarget(target);
  renderer.render(quad, flat);
}
/** Builds a pass's program ahead of time, for the target it will be drawn into. */
export function warm(renderer, material, target) {
  quad.material = material;
  renderer.setRenderTarget(target);
  return renderer.compileAsync(quad, flat);
}
export function screenPass(fragmentShader, uniforms) {
  return new ShaderMaterial({
    vertexShader: "varying vec2 vUv; void main(){ vUv=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }",
    fragmentShader,
    uniforms,
    depthTest: false,
    depthWrite: false,
  });
}

/* ---- Materials ------------------------------------------------------------------------------ */

/**
 * One small lit material. `move` may change l (position), n and o (where the instance stands);
 * `shade` may change col and add to emit, and `alpha` when `add` or `glass` is set.
 */
export function paint(shared, o = {}) {
  return new ShaderMaterial({
    uniforms: { ...shared, uColor: { value: new Color(o.color ?? 0xffffff) }, uGlow: { value: o.glow ?? 0 }, ...o.uniforms },
    defines: o.seeded ? { SEEDED: "" } : {},
    side: o.side ?? FrontSide,
    transparent: Boolean(o.add || o.glass),
    blending: o.add ? AdditiveBlending : o.glass ? NormalBlending : NoBlending,
    depthWrite: !o.add,
    vertexShader: /* glsl */ `
      varying vec3 vL,vN,vC; varying vec2 vUv; varying float vS;
      uniform float uTime;
      #ifdef SEEDED
      attribute float aSeed;
      #endif
      ${NOISE}${RINGS}
      mat2 turn(float a){ float c=cos(a),s=sin(a); return mat2(c,-s,s,c); }
      void main(){
        vUv=uv; vC=vec3(1.); vS=0.;
        vec3 l=position, n=normal, o=vec3(0.);
        #ifdef SEEDED
          vS=aSeed;
        #endif
        #ifdef USE_INSTANCING
          mat3 im=mat3(instanceMatrix);
          l=im*l; n=im*n; o=instanceMatrix[3].xyz;
        #endif
        #ifdef USE_INSTANCING_COLOR
          vC*=instanceColor;
        #endif
        ${o.move ?? ""}
        vec4 w=modelMatrix*vec4(l+o,1.);
        vL=w.xyz; vN=normalize(mat3(modelMatrix)*n);
        gl_Position=projectionMatrix*viewMatrix*w;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vL,vN,vC; varying vec2 vUv; varying float vS;
      uniform float uTime,uGlow,uDensity,uDim;
      uniform vec3 uColor,uFog,uKey,uKeyFrom,uAbove,uBelow;
      ${NOISE}${RINGS}${o.head ?? ""}
      void main(){
        vec3 n=normalize(vN);
        if(!gl_FrontFacing) n=-n;
        vec3 col=uColor*vC, emit=vec3(0.);
        float alpha=1.;
        ${o.shade ?? ""}
        vec3 c=col*(mix(uBelow,uAbove,n.y*.5+.5)+uKey*max(dot(n,uKeyFrom),0.));
        c=mix(c,col*uGlow,step(.0001,uGlow))+emit;
        float fog=1.-exp(-length(vL-cameraPosition)*uDensity);
        ${o.add ? "c*=1.-fog;" : "c=mix(c,uFog*.55,fog);"}
        gl_FragColor=vec4(c*(1.-uDim*.72),alpha);
      }`,
  });
}

/** Many copies of one shape. Each item: at, and optionally scale, spin, color, seed. */
export function scatter(geometry, material, items) {
  const mesh = new InstancedMesh(geometry, material, items.length);
  const seeds = new Float32Array(items.length);
  const m = new Matrix4();
  const s = new Vector3();
  items.forEach((item, i) => {
    if (item.spin) m.copy(item.spin);
    else m.identity();
    if (typeof item.scale === "number") s.setScalar(item.scale);
    else if (item.scale) s.copy(item.scale);
    else s.setScalar(1);
    m.scale(s).setPosition(item.at);
    mesh.setMatrixAt(i, m);
    if (item.color) mesh.setColorAt(i, item.color);
    seeds[i] = item.seed ?? 0;
  });
  if (material.defines?.SEEDED !== undefined) geometry.setAttribute("aSeed", new InstancedBufferAttribute(seeds, 1));
  mesh.frustumCulled = false;
  return mesh;
}

/** Small seeded generator, so the hall is laid out the same way on every visit. */
export function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ---- Lettering ------------------------------------------------------------------------------ */

export const FONT = '"Anybody Hall", "Arial Black", sans-serif';
export function canvasTexture(canvas) {
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.anisotropy = 8;
  return texture;
}
/** White words on a clear canvas, each centred in an equal share of the width and shrunk to fit it. */
export function letter(canvas, words, { weight = 800, fill = 0.92, size = 0.86 } = {}) {
  const ctx = canvas.getContext("2d");
  const { width, height } = canvas;
  ctx.clearRect(0, 0, width, height);
  ctx.textAlign = "center";
  ctx.fillStyle = "#fff";
  const share = width / words.length;
  words.forEach((word, i) => {
    let px = height * size;
    const set = () => {
      ctx.font = `${weight} ${px}px ${FONT}`;
      if ("fontStretch" in ctx) ctx.fontStretch = "ultra-expanded";
    };
    set();
    const wide = ctx.measureText(word).width;
    if (wide > share * fill) {
      px *= (share * fill) / wide;
      set();
    }
    const cap = ctx.measureText("H").actualBoundingBoxAscent;
    ctx.fillText(word, share * (i + 0.5), height / 2 + cap / 2);
  });
  return canvas;
}
export function board(width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}
