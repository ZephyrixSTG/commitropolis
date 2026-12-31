import { lookAt, multiply, normalize, orthographic } from '#viewer/math.js';
import { FLOATS_PER_BOX } from '#viewer/scene.js';

const SKY = [0.765, 0.851, 0.871];
const SUN = normalize([-0.52, 0.74, 0.42]);
const SHADOW_SIZE = 4096;

const PLACE_BOX = `
  layout(location=0) in vec3 aCorner;
  layout(location=1) in vec3 aNormal;
  layout(location=2) in vec3 iPosition;
  layout(location=3) in vec3 iSize;
  layout(location=4) in float iYaw;
  vec3 turn(vec3 v) {
    float c = cos(iYaw), s = sin(iYaw);
    return vec3(v.x * c + v.z * s, v.y, -v.x * s + v.z * c);
  }
  vec3 place() { return turn(aCorner * iSize) + iPosition; }
`;

const SHADOW_VERTEX = `#version 300 es
  ${PLACE_BOX}
  uniform mat4 uSun;
  void main() { gl_Position = uSun * vec4(place(), 1.0); }`;

const SHADOW_FRAGMENT = `#version 300 es
  precision mediump float;
  void main() {}`;

const CITY_VERTEX = `#version 300 es
  ${PLACE_BOX}
  layout(location=5) in vec3 iColor;
  layout(location=6) in float iKind;
  uniform mat4 uCamera, uSun;
  uniform float uTexel;
  out vec3 vWorld, vNormal, vColor, vShadow;
  flat out float vKind;
  void main() {
    vWorld = place();
    vNormal = turn(aNormal);
    vColor = iColor;
    vKind = iKind;
    // Sampling slightly off the surface stops walls from shading themselves.
    vShadow = (uSun * vec4(vWorld + vNormal * uTexel * 2.0, 1.0)).xyz * 0.5 + 0.5;
    gl_Position = uCamera * vec4(vWorld, 1.0);
  }`;

const CITY_FRAGMENT = `#version 300 es
  precision highp float;
  precision highp sampler2DShadow;
  in vec3 vWorld, vNormal, vColor, vShadow;
  flat in float vKind;
  uniform sampler2DShadow uShadow;
  uniform vec3 uSunDirection, uSky;
  uniform float uSide;
  out vec4 color;

  float sunlight() {
    if (any(lessThan(vShadow, vec3(0.0))) || any(greaterThan(vShadow, vec3(1.0)))) return 1.0;
    float lit = 0.0;
    vec2 texel = 1.0 / vec2(textureSize(uShadow, 0));
    for (int x = -1; x <= 1; x++)
      for (int y = -1; y <= 1; y++)
        lit += texture(uShadow, vec3(vShadow.xy + vec2(x, y) * texel, vShadow.z - 0.0004));
    return lit / 9.0;
  }

  void main() {
    vec3 normal = normalize(vNormal);
    vec3 base = vColor;
    if (vKind > 0.5 && normal.y < 0.5) {
      // Floors: a thin line per storey, fading out before it can shimmer.
      float storey = vWorld.y / 1.1;
      float blur = fwidth(storey);
      float line = 1.0 - smoothstep(0.06, 0.06 + blur * 1.5, min(fract(storey), 1.0 - fract(storey)));
      base *= 1.0 - 0.13 * line * (1.0 - smoothstep(0.15, 0.5, blur));
      base *= mix(0.86, 1.0, smoothstep(0.0, 2.5, vWorld.y));
    }
    float direct = max(dot(normal, uSunDirection), 0.0) * sunlight();
    vec3 ambient = mix(vec3(0.56, 0.62, 0.70), vec3(0.62, 0.68, 0.74), normal.y * 0.5 + 0.5);
    vec3 lit = base * (ambient + vec3(0.50, 0.455, 0.38) * direct);
    float haze = smoothstep(uSide * 0.75, uSide * 2.4, length(vWorld.xz));
    color = vec4(mix(lit, uSky, haze), 1.0);
  }`;

export class Renderer {
  constructor(canvas, side) {
    const gl = canvas.getContext('webgl2', { antialias: true });
    if (!gl) throw new Error('This page needs WebGL 2. Turn on hardware acceleration in your browser settings, or try another browser.');
    this.gl = gl;
    this.canvas = canvas;
    this.side = side;
    this.shadowProgram = link(gl, SHADOW_VERTEX, SHADOW_FRAGMENT);
    this.cityProgram = link(gl, CITY_VERTEX, CITY_FRAGMENT);

    const radius = side * 0.72 + 12;
    const eye = SUN.map((n) => n * radius * 3);
    this.sunMatrix = multiply(orthographic(radius, radius, radius * 5), lookAt(eye, [0, 0, 0]));
    this.shadowSize = Math.min(SHADOW_SIZE, gl.getParameter(gl.MAX_TEXTURE_SIZE));
    this.texel = (radius * 2) / this.shadowSize;
    this.#createShadowMap();
    this.#createBoxes();
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.clearColor(...SKY, 1);
  }

  #createShadowMap() {
    const { gl, shadowSize } = this;
    this.shadowMap = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.shadowMap);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, shadowSize, shadowSize);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.shadowTarget = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowTarget);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadowMap, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  #createBoxes() {
    const { gl } = this;
    this.vertexArray = gl.createVertexArray();
    gl.bindVertexArray(this.vertexArray);

    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, unitBox(), gl.STATIC_DRAW);
    for (const [slot, offset] of [[0, 0], [1, 12]]) {
      gl.enableVertexAttribArray(slot);
      gl.vertexAttribPointer(slot, 3, gl.FLOAT, false, 24, offset);
    }

    this.instances = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instances);
    const stride = FLOATS_PER_BOX * 4;
    for (const [slot, size, offset] of [[2, 3, 0], [3, 3, 12], [4, 1, 24], [5, 3, 28], [6, 1, 40]]) {
      gl.enableVertexAttribArray(slot);
      gl.vertexAttribPointer(slot, size, gl.FLOAT, false, stride, offset);
      gl.vertexAttribDivisor(slot, 1);
    }
  }

  /** Matches the drawing buffer to the canvas. Returns true if it changed. */
  resize() {
    const ratio = Math.min(devicePixelRatio, 2);
    const width = Math.round(this.canvas.clientWidth * ratio);
    const height = Math.round(this.canvas.clientHeight * ratio);
    if (this.canvas.width === width && this.canvas.height === height) return false;
    this.canvas.width = width;
    this.canvas.height = height;
    return true;
  }

  render(scene, cameraMatrix) {
    const { gl } = this;
    gl.bindVertexArray(this.vertexArray);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instances);
    gl.bufferData(gl.ARRAY_BUFFER, scene.data.subarray(0, scene.boxCount * FLOATS_PER_BOX), gl.DYNAMIC_DRAW);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowTarget);
    gl.viewport(0, 0, this.shadowSize, this.shadowSize);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.shadowProgram.id);
    gl.uniformMatrix4fv(this.shadowProgram.at('uSun'), false, this.sunMatrix);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, scene.boxCount);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const { id, at } = this.cityProgram;
    gl.useProgram(id);
    gl.uniformMatrix4fv(at('uCamera'), false, cameraMatrix);
    gl.uniformMatrix4fv(at('uSun'), false, this.sunMatrix);
    gl.uniform3fv(at('uSunDirection'), SUN);
    gl.uniform3fv(at('uSky'), SKY);
    gl.uniform1f(at('uSide'), Math.max(this.side, 30)); // keeps haze off the cranes in tiny cities
    gl.uniform1f(at('uTexel'), this.texel);
    gl.uniform1i(at('uShadow'), 0);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, scene.boxCount);
  }
}

function link(gl, vertex, fragment) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  const locations = new Map();
  const at = (name) => {
    if (!locations.has(name)) locations.set(name, gl.getUniformLocation(program, name));
    return locations.get(name);
  };
  return { id: program, at };
}

/** A box one unit wide, standing on y = 0. Position then normal, 36 vertices. */
function unitBox() {
  const out = [];
  for (let axis = 0; axis < 3; axis++) {
    for (const sign of [-1, 1]) {
      const u = (axis + 1) % 3;
      const v = (axis + 2) % 3;
      const ring = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
      if (sign < 0) ring.reverse();
      for (const corner of [0, 1, 2, 0, 2, 3]) {
        const position = [0, 0, 0];
        position[axis] = sign / 2;
        position[u] = ring[corner][0] / 2;
        position[v] = ring[corner][1] / 2;
        position[1] += 0.5;
        const normal = [0, 0, 0];
        normal[axis] = sign;
        out.push(...position, ...normal);
      }
    }
  }
  return new Float32Array(out);
}
