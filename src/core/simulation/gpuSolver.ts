import type { SpringBackend, SpringSettings } from './springBackend';

const VERT = `#version 300 es
void main() {
  vec2 p = vec2(gl_VertexID == 2 ? 3.0 : -1.0, gl_VertexID == 1 ? 3.0 : -1.0);
  gl_Position = vec4(p, 0.0, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
precision highp int;

uniform sampler2D uPos;
uniform sampler2D uVel;
uniform int uCols;
uniform int uRows;
uniform float uSpacingX;
uniform float uSpacingZ;
uniform float uDt;
uniform float uKStruct;
uniform float uKShear;
uniform float uKBend;
uniform float uDamping;
uniform float uGlobalDamping;
uniform float uMaxSpeed;

layout(location = 0) out vec4 outPos;
layout(location = 1) out vec4 outVel;

vec4 fetchChecked(sampler2D tex, ivec2 c, bool valid) {
  return valid ? texelFetch(tex, c, 0) : vec4(0.0);
}

void main() {
  ivec2 c = ivec2(int(gl_FragCoord.x), int(gl_FragCoord.y));
  if (c.x >= uCols || c.y >= uRows) discard;

  vec4 p4 = texelFetch(uPos, c, 0);
  vec4 v4 = texelFetch(uVel, c, 0);
  vec3 p = p4.xyz;
  vec3 v = v4.xyz;
  vec3 force = vec3(0.0, -980.0, 0.0);

  ivec2 offsets[12] = ivec2[12](
    ivec2(-1, 0), ivec2(1, 0), ivec2(0, -1), ivec2(0, 1),
    ivec2(-1, -1), ivec2(1, -1), ivec2(-1, 1), ivec2(1, 1),
    ivec2(-2, 0), ivec2(2, 0), ivec2(0, -2), ivec2(0, 2)
  );
  int kinds[12] = int[12](0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2);

  for (int idx = 0; idx < 12; idx++) {
    ivec2 oc = offsets[idx];
    ivec2 nc = c + oc;
    bool valid = nc.x >= 0 && nc.y >= 0 && nc.x < uCols && nc.y < uRows;
    if (!valid) continue;

    vec3 np = texelFetch(uPos, nc, 0).xyz;
    vec3 nv = texelFetch(uVel, nc, 0).xyz;
    vec3 d = np - p;
    float len = length(d);
    if (len < 0.000001) continue;
    vec3 dir = d / len;

    float rest = length(vec2(float(oc.x) * uSpacingX, float(oc.y) * uSpacingZ));
    float k = uKStruct;
    if (kinds[idx] == 1) k = uKShear;
    if (kinds[idx] == 2) k = uKBend;

    force += k * (len - rest) * dir;

    float relAlong = dot(v - nv, dir);
    force += -uDamping * relAlong * dir;
  }

  vec3 newVel = (v + force * uDt) * exp(-uGlobalDamping * uDt);
  float speed = length(newVel);
  if (speed > uMaxSpeed) newVel *= uMaxSpeed / speed;
  vec3 newPos = p + newVel * uDt;

  outPos = vec4(newPos, p4.w);
  outVel = vec4(newVel, v4.w);
}`;

interface TextureSet {
  pos: WebGLTexture;
  vel: WebGLTexture;
  fbo: WebGLFramebuffer;
}

export class GpuSpringBackend implements SpringBackend {
  readonly kind = 'webgl2-gpu' as const;
  readonly pos: Float32Array;
  readonly vel: Float32Array;
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private vao: WebGLVertexArrayObject;
  private sets: [TextureSet, TextureSet];
  private current = 0;
  private uniforms: Record<string, WebGLUniformLocation | null> = {};
  private ext: EXT_color_buffer_float;
  private lostExt: WEBGL_lose_context | null;

  private constructor(gl: WebGL2RenderingContext, cols: number, rows: number) {
    this.gl = gl;
    this.cols = cols;
    this.rows = rows;
    this.pos = new Float32Array(cols * rows * 4);
    this.vel = new Float32Array(cols * rows * 4);
    const ext = gl.getExtension('EXT_color_buffer_float');
    if (!ext) throw new Error('WebGL2 EXT_color_buffer_float 不可用');
    this.ext = ext;
    this.lostExt = gl.getExtension('WEBGL_lose_context');
    this.program = createProgram(gl, VERT, FRAG);
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    this.sets = [this.createSet(), this.createSet()];
    gl.useProgram(this.program);
    for (const name of [
      'uPos', 'uVel', 'uCols', 'uRows', 'uSpacingX', 'uSpacingZ', 'uDt',
      'uKStruct', 'uKShear', 'uKBend', 'uDamping', 'uGlobalDamping', 'uMaxSpeed'
    ]) {
      this.uniforms[name] = gl.getUniformLocation(this.program, name);
    }
  }

  cols: number;
  rows: number;

  static create(cols: number, rows: number): GpuSpringBackend | null {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = cols;
      canvas.height = rows;
      const gl = canvas.getContext('webgl2', {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        preserveDrawingBuffer: false,
        powerPreference: 'high-performance'
      });
      if (!gl) return null;
      if (!gl.getExtension('EXT_color_buffer_float')) return null;
      return new GpuSpringBackend(gl, cols, rows);
    } catch {
      return null;
    }
  }

  private createTexture(): WebGLTexture {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, this.cols, this.rows, 0, gl.RGBA, gl.FLOAT, null);
    return tex;
  }

  private createSet(): TextureSet {
    const gl = this.gl;
    const pos = this.createTexture();
    const vel = this.createTexture();
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, pos, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, vel, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    if (status !== gl.FRAMEBUFFER_COMPLETE) throw new Error(`GPU 质点缓冲不完整: ${status}`);
    return { pos, vel, fbo };
  }

  writeState(): void {
    const gl = this.gl;
    const set = this.sets[this.current];
    gl.bindTexture(gl.TEXTURE_2D, set.pos);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.cols, this.rows, gl.RGBA, gl.FLOAT, this.pos);
    gl.bindTexture(gl.TEXTURE_2D, set.vel);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.cols, this.rows, gl.RGBA, gl.FLOAT, this.vel);
  }

  step(s: SpringSettings): void {
    const gl = this.gl;
    const read = this.sets[this.current];
    const writeIndex = 1 - this.current;
    const write = this.sets[writeIndex];

    gl.bindFramebuffer(gl.FRAMEBUFFER, write.fbo);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.viewport(0, 0, this.cols, this.rows);
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, read.pos);
    gl.uniform1i(this.uniforms.uPos, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, read.vel);
    gl.uniform1i(this.uniforms.uVel, 1);

    gl.uniform1i(this.uniforms.uCols, this.cols);
    gl.uniform1i(this.uniforms.uRows, this.rows);
    gl.uniform1f(this.uniforms.uSpacingX, s.spacingX);
    gl.uniform1f(this.uniforms.uSpacingZ, s.spacingZ);
    gl.uniform1f(this.uniforms.uDt, s.dt);
    gl.uniform1f(this.uniforms.uKStruct, s.kStruct);
    gl.uniform1f(this.uniforms.uKShear, s.kShear);
    gl.uniform1f(this.uniforms.uKBend, s.kBend);
    gl.uniform1f(this.uniforms.uDamping, s.damping);
    gl.uniform1f(this.uniforms.uGlobalDamping, s.globalDamping);
    gl.uniform1f(this.uniforms.uMaxSpeed, s.maxSpeed);

    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.current = writeIndex;
    this.readState();
  }

  private readState() {
    const gl = this.gl;
    const set = this.sets[this.current];
    gl.bindFramebuffer(gl.FRAMEBUFFER, set.fbo);
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
    gl.readPixels(0, 0, this.cols, this.rows, gl.RGBA, gl.FLOAT, this.pos);
    gl.readBuffer(gl.COLOR_ATTACHMENT1);
    gl.readPixels(0, 0, this.cols, this.rows, gl.RGBA, gl.FLOAT, this.vel);
  }

  dispose(): void {
    const gl = this.gl;
    this.sets.forEach((set) => {
      gl.deleteTexture(set.pos);
      gl.deleteTexture(set.vel);
      gl.deleteFramebuffer(set.fbo);
    });
    gl.deleteProgram(this.program);
    gl.deleteVertexArray(this.vao);
    this.lostExt?.loseContext();
  }
}

function createShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type)!;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`WebGL shader 编译失败: ${log}`);
  }
  return shader;
}

function createProgram(gl: WebGL2RenderingContext, vertex: string, fragment: string): WebGLProgram {
  const vs = createShader(gl, gl.VERTEX_SHADER, vertex);
  const fs = createShader(gl, gl.FRAGMENT_SHADER, fragment);
  const program = gl.createProgram()!;
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(`WebGL program 链接失败: ${gl.getProgramInfoLog(program)}`);
  }
  return program;
}
