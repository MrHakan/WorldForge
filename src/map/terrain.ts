import { blur, distanceTo } from '../world/terrain.ts';
import type { Stage } from '../world/generate.ts';
import type { Geography } from '../world/types.ts';
import type { Camera } from './camera.ts';
import { FRAGMENT, VERTEX } from './shaders.ts';

export interface Tint {
  /** Three rows of RGBA per province; see the shader. */
  data: Uint8Array;
  count: number;
}

/** Draws the sheet: relief, sea, and the colours of whatever is being mapped. */
export class TerrainLayer {
  readonly canvas: HTMLCanvasElement;
  tinted = 0;
  borders = 1;
  private gl: WebGL2RenderingContext;
  private program!: WebGLProgram;
  private uniforms: Record<string, WebGLUniformLocation | null> = {};
  private textures: Record<string, WebGLTexture> = {};
  private indexCount = 0;
  private vao: WebGLVertexArrayObject | null = null;
  private size = { w: 768, h: 480 };
  private restore: (() => void)[] = [];
  private seed = 1;

  constructor(canvas: HTMLCanvasElement, onRestore: () => void) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('webgl2');
    this.gl = gl;
    this.setup();
    canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
    canvas.addEventListener('webglcontextrestored', () => {
      this.setup();
      for (const f of this.restore) f();
      onRestore();
    });
  }

  private setup(): void {
    const { gl } = this;
    const compile = (type: number, source: string): WebGLShader => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, source);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
      return s;
    };
    const p = (this.program = gl.createProgram());
    gl.attachShader(p, compile(gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, FRAGMENT));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p) ?? 'program');
    for (const name of ['uLand', 'uClimate', 'uProvince', 'uTint', 'uSize', 'uView', 'uRelief', 'uScale', 'uTinted', 'uBorders', 'uSeed']) this.uniforms[name] = gl.getUniformLocation(p, name);
    this.textures = {};
    this.mesh();
    this.texture('province', 1, 1, gl.R16UI, gl.RED_INTEGER, gl.UNSIGNED_SHORT, new Uint16Array([65535]), gl.NEAREST);
    this.texture('tint', 1, 3, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(12), gl.NEAREST);
  }

  private mesh(): void {
    const { gl } = this;
    const { w, h } = this.size;
    const step = 2;
    // The sheet carries on past its edges, so the sea runs off the screen.
    const margin = 400;
    const xs: number[] = [-margin];
    const ys: number[] = [-margin];
    for (let x = 0; x <= w; x += step) xs.push(x);
    for (let y = 0; y <= h; y += step) ys.push(y);
    xs.push(w + margin);
    ys.push(h + margin);
    const vertices = new Float32Array(xs.length * ys.length * 2);
    let v = 0;
    for (const y of ys) for (const x of xs) {
      vertices[v++] = x;
      vertices[v++] = y;
    }
    const index = new Uint32Array((xs.length - 1) * (ys.length - 1) * 6);
    let k = 0;
    for (let j = 0; j < ys.length - 1; j++) {
      for (let i = 0; i < xs.length - 1; i++) {
        const a = j * xs.length + i;
        const c = a + xs.length;
        index.set([a, c, a + 1, a + 1, c, c + 1], k);
        k += 6;
      }
    }
    this.indexCount = k;
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
  }

  private texture(name: string, w: number, h: number, internal: number, format: number, type: number, data: ArrayBufferView, filter: number): void {
    const { gl } = this;
    const t = (this.textures[name] ??= gl.createTexture());
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  /** Show land that is still being shaped. */
  setStage(stage: Stage): void {
    const { gl } = this;
    const n = stage.w * stage.h;
    const mask = new Float32Array(n);
    for (let i = 0; i < n; i++) mask[i] = stage.land[i] ? 0 : 1;
    const soft = blur(mask, stage.w, stage.h, 1);
    const out = distanceTo((i) => stage.land[i] === 1, stage.w, stage.h);
    const land = new Float32Array(n * 4);
    const climate = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      land[i * 4] = stage.height[i];
      land[i * 4 + 1] = soft[i] - 0.5;
      land[i * 4 + 2] = stage.land[i] ? -0.1 : ((out[i] - 0.5) * this.size.w) / stage.w / 64;
      land[i * 4 + 3] = 560 / 3000;
      climate[i * 2] = (13 - 22 * stage.height[i]) / 40;
    }
    this.texture('land', stage.w, stage.h, gl.RGBA16F, gl.RGBA, gl.FLOAT, land, gl.LINEAR);
    this.texture('climate', stage.w, stage.h, gl.RG16F, gl.RG, gl.FLOAT, climate, gl.LINEAR);
    this.texture('province', 1, 1, gl.R16UI, gl.RED_INTEGER, gl.UNSIGNED_SHORT, new Uint16Array([65535]), gl.NEAREST);
    this.restore = [];
  }

  setGeography(geo: Geography, seed: number): void {
    const { w, h } = geo;
    const n = w * h;
    const land = new Float32Array(n * 4);
    const climate = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      land[i * 4] = geo.height[i];
      land[i * 4 + 1] = geo.water[i];
      land[i * 4 + 2] = geo.coast[i] / 64;
      land[i * 4 + 3] = geo.rain[i] / 3000;
      climate[i * 2] = geo.temp[i] / 40;
    }
    this.seed = seed % 100000;
    const upload = () => {
      const { gl } = this;
      this.texture('land', w, h, gl.RGBA16F, gl.RGBA, gl.FLOAT, land, gl.LINEAR);
      this.texture('climate', w, h, gl.RG16F, gl.RG, gl.FLOAT, climate, gl.LINEAR);
      this.texture('province', w, h, gl.R16UI, gl.RED_INTEGER, gl.UNSIGNED_SHORT, geo.province, gl.NEAREST);
    };
    upload();
    this.restore = [upload];
  }

  setTint(tint: Tint): void {
    const { gl } = this;
    this.texture('tint', tint.count, 3, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, tint.data, gl.NEAREST);
  }

  draw(camera: Camera, ratio: number): void {
    const { gl, uniforms: u, textures } = this;
    if (gl.isContextLost() || !textures.land) return;
    const W = Math.round(camera.width * ratio);
    const H = Math.round(camera.height * ratio);
    if (this.canvas.width !== W || this.canvas.height !== H) {
      this.canvas.width = W;
      this.canvas.height = H;
    }
    gl.viewport(0, 0, W, H);
    gl.clearColor(0.404, 0.639, 0.769, 1);
    gl.clearDepth(1);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);
    (['land', 'climate', 'province', 'tint'] as const).forEach((name, i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, textures[name]);
      gl.uniform1i(u[{ land: 'uLand', climate: 'uClimate', province: 'uProvince', tint: 'uTint' }[name]], i);
    });
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform2f(u.uSize, this.size.w, this.size.h);
    gl.uniform4f(u.uView, camera.x, camera.y, (2 * camera.scale) / camera.width, (2 * camera.scale) / camera.height);
    gl.uniform1f(u.uRelief, camera.relief);
    gl.uniform1f(u.uScale, camera.scale * ratio);
    gl.uniform1f(u.uTinted, this.tinted);
    gl.uniform1f(u.uBorders, this.borders);
    gl.uniform1f(u.uSeed, this.seed);
    gl.drawElements(gl.TRIANGLES, this.indexCount, gl.UNSIGNED_INT, 0);
  }
}
