// The TS Labs picture pipeline (tslabs/src/gl/pipeline.ts): bloom, tone, edges and the tunnel effect.
// Kept the same on purpose, so the hall and the lab look like one place.
import { Color, HalfFloatType, LinearFilter, NoToneMapping, Vector2, WebGLRenderer, WebGLRenderTarget } from 'three';
import { blit, screenPass, warm } from './look.mjs';

const PREFILTER = /* glsl */ `
varying vec2 vUv; uniform sampler2D uSrc; uniform vec2 uTexel;
vec3 soft(vec3 c){ float b=max(c.r,max(c.g,c.b)); float k=clamp(b-.62,0.,.7); k=k*k/1.4; return c*max(k,b-.95)/max(b,1e-4); }
vec3 tap(vec2 o){ return soft(min(texture2D(uSrc,vUv+o*uTexel).rgb,vec3(14.))); }
void main(){ gl_FragColor=vec4((tap(vec2(-1.,-1.))+tap(vec2(1.,-1.))+tap(vec2(-1.,1.))+tap(vec2(1.,1.)))*.25,1.); }`;

const DOWN = /* glsl */ `
varying vec2 vUv; uniform sampler2D uSrc; uniform vec2 uTexel;
vec3 t(float x,float y){ return texture2D(uSrc,vUv+vec2(x,y)*uTexel).rgb; }
void main(){
  vec3 c=t(0.,0.)*.125;
  c+=(t(-1.,-1.)+t(1.,-1.)+t(-1.,1.)+t(1.,1.))*.125;
  c+=(t(-2.,0.)+t(2.,0.)+t(0.,-2.)+t(0.,2.))*.0625;
  c+=(t(-2.,-2.)+t(2.,-2.)+t(-2.,2.)+t(2.,2.))*.03125;
  gl_FragColor=vec4(c,1.);
}`;

const UP = /* glsl */ `
varying vec2 vUv; uniform sampler2D uSrc,uBase; uniform vec2 uTexel; uniform float uMix;
vec3 t(float x,float y){ return texture2D(uSrc,vUv+vec2(x,y)*uTexel).rgb; }
void main(){
  vec3 c=t(0.,0.)*4.+(t(-1.,0.)+t(1.,0.)+t(0.,-1.)+t(0.,1.))*2.+t(-1.,-1.)+t(1.,-1.)+t(-1.,1.)+t(1.,1.);
  gl_FragColor=vec4(texture2D(uBase,vUv).rgb+c/16.*uMix,1.);
}`;

const FINISH = /* glsl */ `
varying vec2 vUv;
uniform sampler2D uSrc,uBloom;
uniform vec2 uSize;
uniform float uTime,uWarp,uFade,uGlow;
uniform vec3 uFadeColor;
float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
// Khronos PBR Neutral: keeps the gates' own colours true instead of washing them out.
vec3 neutral(vec3 c){
  float x=min(c.r,min(c.g,c.b));
  float o=x<.08 ? x-6.25*x*x : .04;
  c-=o;
  float p=max(c.r,max(c.g,c.b));
  if(p<.76) return c;
  float d=.24, n=1.-d*d/(p+d-.76);
  c*=n/p;
  return mix(c,vec3(n),1.-1./(.15*(p-n)+1.));
}
float lum(vec3 c){ float l=dot(c,vec3(.3,.59,.11)); return l/(1.+l); }
/** Smooths stair-stepped edges by looking along them. Far cheaper than multisampling. */
vec3 clean(vec2 uv){
  vec2 t=1./uSize;
  vec3 m=texture2D(uSrc,uv).rgb;
  float a=lum(texture2D(uSrc,uv+t*vec2(-.5,-.5)).rgb), b=lum(texture2D(uSrc,uv+t*vec2(.5,-.5)).rgb);
  float c=lum(texture2D(uSrc,uv+t*vec2(-.5,.5)).rgb), d=lum(texture2D(uSrc,uv+t*vec2(.5,.5)).rgb);
  float k=lum(m), lo=min(k,min(min(a,b),min(c,d))), hi=max(k,max(max(a,b),max(c,d)));
  if(hi-lo<max(.022,hi*.09)) return m;
  vec2 g=vec2((c+d)-(a+b),(a+c)-(b+d));
  float cut=1./(min(abs(g.x),abs(g.y))+max((a+b+c+d)*.03,.004));
  g=clamp(g*cut,-6.,6.)*t;
  vec3 near=.5*(texture2D(uSrc,uv-g/6.).rgb+texture2D(uSrc,uv+g/6.).rgb);
  vec3 wide=near*.5+.25*(texture2D(uSrc,uv-g*.5).rgb+texture2D(uSrc,uv+g*.5).rgb);
  float w=lum(wide);
  return w<lo||w>hi ? near : wide;
}
void main(){
  vec2 q=vUv-.5;
  vec3 c;
  if(uWarp>.002){
    // Tunnel vision: everything smears away from the centre, blue ahead of red.
    c=vec3(0.); float sum=0.;
    float j=hash(gl_FragCoord.xy+uTime);
    for(int i=0;i<14;i++){
      float f=(float(i)+j)/14.;
      float s=1.-uWarp*.34*f;
      float k=1.-f*.55;
      c.r+=texture2D(uSrc,q*s*(1.+uWarp*.012)+.5).r*k;
      c.g+=texture2D(uSrc,q*s+.5).g*k;
      c.b+=texture2D(uSrc,q*s*(1.-uWarp*.012)+.5).b*k;
      sum+=k;
    }
    c/=sum;
  } else c=clean(vUv);
  c+=texture2D(uBloom,vUv).rgb*uGlow*(1.+uWarp);
  float r=dot(q*vec2(1.,.9),q*vec2(1.,.9));
  c*=mix(1.-r*.85,1.,uWarp*.7);
  c=neutral(max(c,0.));
  c=mix(c*12.92,1.055*pow(max(c,1e-5),vec3(1./2.4))-.055,step(.0031308,c));
  c=mix(c,uFadeColor,uFade);
  c+=(hash(gl_FragCoord.xy+fract(uTime)*61.)-.5)*.014;
  gl_FragColor=vec4(c,1.);
}`;

const LEVELS = 5;

export class Pipeline {
  renderer;
  frame;
  size = new Vector2(1, 1);
  down = [];
  up = [];
  prefilter;
  downPass;
  upPass;
  finish;

  constructor(canvas) {
    this.renderer = new WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
    });
    this.renderer.toneMapping = NoToneMapping;
    this.renderer.autoClear = false;
    this.renderer.setPixelRatio(1);
    this.renderer.setClearColor(0x000000, 0);
    // Asking each program for its errors stalls the page. Worth it only while developing.
    this.renderer.debug.checkShaderErrors = process.env.NODE_ENV === 'development';

    const soft = { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter };
    this.frame = new WebGLRenderTarget(4, 4, { type: HalfFloatType, stencilBuffer: false });
    for (let i = 0; i < LEVELS; i++) {
      this.down.push(new WebGLRenderTarget(4, 4, soft));
      if (i < LEVELS - 1) this.up.push(new WebGLRenderTarget(4, 4, soft));
    }
    const base = () => ({ uSrc: { value: null }, uTexel: { value: new Vector2() } });
    this.prefilter = screenPass(PREFILTER, base());
    this.downPass = screenPass(DOWN, base());
    this.upPass = screenPass(UP, { ...base(), uBase: { value: null }, uMix: { value: 1 } });
    this.finish = screenPass(FINISH, {
      uSrc: { value: this.frame.texture },
      uBloom: { value: this.up[0].texture },
      uSize: { value: this.size },
      uTime: { value: 0 },
      uWarp: { value: 0 },
      uFade: { value: 0 },
      uFadeColor: { value: new Color(0, 0, 0) },
      uGlow: { value: 0.62 },
    });
  }

  /** Without this the passes would be built during the first frame. */
  compile() {
    const all = [[this.prefilter, this.down[0]], [this.downPass, this.down[1]], [this.upPass, this.up[0]], [this.finish, null]];
    const built = all.map(([pass, target]) => warm(this.renderer, pass, target));
    this.renderer.setRenderTarget(null);
    return Promise.all(built);
  }

  /** The canvas keeps full resolution; only the 3D frame shrinks when speed is short. */
  resize(width, height, screenRatio, frameRatio) {
    const w = Math.max(1, Math.round(width * screenRatio));
    const h = Math.max(1, Math.round(height * screenRatio));
    if (this.renderer.domElement.width !== w || this.renderer.domElement.height !== h) {
      this.renderer.setSize(w, h, false);
    }
    this.size.set(Math.max(1, Math.round(width * frameRatio)), Math.max(1, Math.round(height * frameRatio)));
    this.frame.setSize(this.size.x, this.size.y);
    let bw = this.size.x;
    let bh = this.size.y;
    for (let i = 0; i < LEVELS; i++) {
      bw = Math.max(2, Math.round(bw / 2));
      bh = Math.max(2, Math.round(bh / 2));
      this.down[i].setSize(bw, bh);
      if (i < LEVELS - 1) this.up[i].setSize(bw, bh);
    }
  }

  /** True multisampling is only worth it on a dedicated graphics card. */
  setSamples(samples) {
    if (this.frame.samples === samples) return;
    this.frame.samples = samples;
    this.frame.dispose();
  }

  /** A strong card can start at the top; integrated graphics start one step down. */
  get strong() {
    const gl = this.renderer.getContext();
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    return /NVIDIA|GeForce|Radeon (RX|Pro)|Apple M\d/i.test(name);
  }

  setFade(amount, color) {
    this.finish.uniforms.uFade.value = amount;
    // Applied after encoding, so the value has to stay in display space.
    if (color) (this.finish.uniforms.uFadeColor.value).set(color).convertLinearToSRGB();
  }

  setWarp(amount) {
    this.finish.uniforms.uWarp.value = amount;
  }

  present(time) {
    const r = this.renderer;
    const run = (pass, src, target) => {
      pass.uniforms.uSrc.value = src.texture;
      pass.uniforms.uTexel.value.set(1 / src.width, 1 / src.height);
      blit(r, pass, target);
    };
    run(this.prefilter, this.frame, this.down[0]);
    for (let i = 1; i < LEVELS; i++) run(this.downPass, this.down[i - 1], this.down[i]);
    for (let i = LEVELS - 2; i >= 0; i--) {
      this.upPass.uniforms.uBase.value = this.down[i].texture;
      run(this.upPass, i === LEVELS - 2 ? this.down[LEVELS - 1] : this.up[i + 1], this.up[i]);
    }
    this.finish.uniforms.uTime.value = time % 100;
    blit(r, this.finish, null);
  }

  dispose() {
    for (const target of [this.frame, ...this.down, ...this.up]) target.dispose();
    for (const pass of [this.prefilter, this.downPass, this.upPass, this.finish]) pass.dispose();
    this.renderer.dispose();
  }
}
