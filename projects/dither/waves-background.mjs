// Ambient rendering from the Lines and Waves project in this hub.
const VERTEX = `#version 300 es
precision highp float;
precision highp int;
uniform vec2 uView;
uniform float uRatio;
uniform vec2 uAxis;
uniform float uSpacing;
uniform float uStep;
uniform vec2 uStart;
uniform float uAmplitude;
uniform vec2 uFrequency;
uniform vec2 uDrift;
uniform float uTwist;
uniform uint uSeed;
uniform sampler2D uField;
uniform ivec2 uFieldSize;
uniform float uCell;
uniform float uLimit;
uniform float uReach;
uniform float uReveal;
uniform float uBand;
out float vAcross;
out float vAlong;
out float vEnergy;
out float vShow;
out float vPhase;
out vec2 vRest;

const vec2 GRADIENTS[12] = vec2[12](
  vec2(1.0, 1.0), vec2(-1.0, 1.0), vec2(1.0, -1.0), vec2(-1.0, -1.0),
  vec2(1.0, 0.0), vec2(-1.0, 0.0), vec2(1.0, 0.0), vec2(-1.0, 0.0),
  vec2(0.0, 1.0), vec2(0.0, -1.0), vec2(0.0, 1.0), vec2(0.0, -1.0)
);

vec2 gradient(vec2 cell) {
  uvec2 q = uvec2(ivec2(cell) + 65536) + uvec2(uSeed * 7919u, uSeed * 104729u);
  q = 1103515245u * ((q >> 1u) ^ q.yx);
  uint n = 1103515245u * (q.x ^ (q.y >> 3u));
  return GRADIENTS[(n >> 16u) % 12u];
}

float ease(float t) {
  return t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
}

float perlin(vec2 p) {
  vec2 i = floor(p);
  vec2 f = p - i;
  float n00 = dot(gradient(i), f);
  float n10 = dot(gradient(i + vec2(1.0, 0.0)), f - vec2(1.0, 0.0));
  float n01 = dot(gradient(i + vec2(0.0, 1.0)), f - vec2(0.0, 1.0));
  float n11 = dot(gradient(i + vec2(1.0, 1.0)), f - vec2(1.0, 1.0));
  vec2 u = vec2(ease(f.x), ease(f.y));
  return mix(mix(n00, n10, u.x), mix(n01, n11, u.x), u.y);
}

vec2 wave(vec2 rest) {
  float turn = perlin(rest * uFrequency + uDrift) * 12.0 * uTwist;
  vec2 local = rest + vec2(cos(turn), sin(turn) * 0.5) * uAmplitude;
  return uView * 0.5 + vec2(local.x * uAxis.x - local.y * uAxis.y, local.x * uAxis.y + local.y * uAxis.x);
}

void main() {
  int index = gl_VertexID >> 1;
  float side = float(gl_VertexID & 1) * 2.0 - 1.0;
  float u = uStart.x + float(gl_InstanceID) * uSpacing;
  float v = uStart.y + float(index) * uStep;
  vec2 flowing = wave(vec2(u, v));
  vec2 bend = wave(vec2(u, v + uStep)) - wave(vec2(u, v - uStep));
  vec2 point = flowing;
  vec2 tangent = bend;
  float span = max(length(tangent), 0.0001);
  vec2 normal = vec2(-tangent.y, tangent.x) / span;
  vec2 corner = point + normal * side * uReach / uRatio;
  vRest = (uView * 0.5 + vec2(u * uAxis.x - v * uAxis.y, u * uAxis.y + v * uAxis.x)) / uView;
  vAcross = side * uReach;
  vAlong = v;
  vEnergy = 0.0;
  vShow = clamp((uReveal - abs(u)) / uBand, 0.0, 1.0);
  uint line = uint(gl_InstanceID) * 747796405u + uSeed * 2891336453u + 1u;
  line = ((line >> ((line >> 28u) + 4u)) ^ line) * 277803737u;
  vPhase = float((line >> 22u) ^ line) / 4294967295.0;
  vec2 clip = corner / uView * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 uView;
uniform float uRatio;
uniform float uHalf;
uniform float uThin;
uniform int uStyle;
uniform float uPeriod;
uniform float uFlow;
uniform vec3 uColor;
uniform vec3 uAccent;
uniform float uBase;
uniform float uHeat;
uniform float uFade;
uniform float uOpacity;
in float vAcross;
in float vAlong;
in float vEnergy;
in float vShow;
in float vPhase;
in vec2 vRest;
uniform sampler2D uShape;
uniform bool uHasShape;
uniform float uOutside;
uniform vec3 uShapeColor;
out vec4 outColor;

float smootherstep(float edge, float x) {
  float t = clamp(x / max(edge, 0.0001), 0.0, 1.0);
  return t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
}

void main() {
  float coverage = clamp(uHalf + 0.5 - abs(vAcross), 0.0, 1.0) * uThin;
  if (uStyle == 1) {
    float phase = (vAlong + uFlow) / uPeriod + vPhase;
    float blur = max(fwidth(phase), 0.0001);
    coverage *= clamp((0.25 - abs(fract(phase) - 0.5)) / blur + 0.5, 0.0, 1.0);
  }
  float heat = smoothstep(0.0, uHeat, vEnergy);
  vec2 uv = gl_FragCoord.xy / (uView * uRatio);
  float edge = uFade * 0.5;
  float mask = smootherstep(edge, uv.x) * smootherstep(edge, 1.0 - uv.x) * smootherstep(edge, uv.y) * smootherstep(edge, 1.0 - uv.y);
  float alpha = coverage * mix(uBase, 1.0, heat) * mask * vShow * uOpacity;
  vec3 color = mix(uColor, uAccent, heat);
  if (uHasShape) {
    bool onCanvas = all(greaterThanEqual(vRest, vec2(0.0))) && all(lessThanEqual(vRest, vec2(1.0)));
    float inside = onCanvas ? texture(uShape, vRest).a : 0.0;
    alpha = mix(alpha * uOutside, coverage * 0.98 * vShow * mask, inside);
    color = mix(color, uShapeColor, inside);
  }
  outColor = vec4(color * alpha, alpha);
}`;

const compile = (gl, type, source) => {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
  gl.deleteShader(shader);
  return null;
};

const link = gl => {
  const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT);
  const program = gl.createProgram();
  if (!vertex || !fragment || !program) return null;
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  const uniforms = {};
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < count; i++) {
    const info = gl.getActiveUniform(program, i);
    if (info) uniforms[info.name] = gl.getUniformLocation(program, info.name);
  }
  return { program, uniforms };
};

export function createWavesBackground() {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false });
  const pipeline = gl && link(gl);
  if (!pipeline) return null;

  const { program, uniforms: u } = pipeline;
  const vao = gl.createVertexArray();
  const emptyShape = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, emptyShape);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  gl.useProgram(program);
  gl.bindVertexArray(vao);
  gl.clearColor(0, 0, 0, 1);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.uniform1f(u.uRatio, 1);
  gl.uniform2f(u.uAxis, 1, 0);
  gl.uniform1f(u.uSpacing, 10);
  gl.uniform1f(u.uAmplitude, 32);
  gl.uniform2f(u.uFrequency, 0.002, 0.0015);
  gl.uniform1f(u.uTwist, 1);
  gl.uniform1f(u.uReach, 1.5);
  gl.uniform1f(u.uReveal, 1e6);
  gl.uniform1f(u.uBand, 1);
  gl.uniform1f(u.uHalf, 0.5);
  gl.uniform1f(u.uThin, 1);
  gl.uniform3f(u.uColor, 1, 1, 1);
  gl.uniform3f(u.uAccent, 1, 1, 1);
  gl.uniform1f(u.uBase, 0.62);
  gl.uniform1f(u.uHeat, 1);
  gl.uniform1f(u.uOpacity, 1);

  let flow = 0;
  let lastWidth = 0;
  let lastHeight = 0;
  let lines = 0;
  let samples = 0;
  return {
    canvas,
    draw(width, height, elapsed) {
      if (lastWidth !== width || lastHeight !== height) {
        lastWidth = width;
        lastHeight = height;
        canvas.width = Math.round(width);
        canvas.height = Math.round(height);
        gl.viewport(0, 0, canvas.width, canvas.height);
        const margin = 64;
        const half = Math.ceil((width / 2 + margin) / 10);
        const reach = height / 2 + margin;
        lines = 2 * half + 1;
        samples = Math.min(Math.ceil(2 * reach / 4) + 1, Math.floor(1600000 / (2 * lines)));
        gl.uniform2f(u.uView, width, height);
        gl.uniform2f(u.uStart, -half * 10, -reach);
        gl.uniform1f(u.uStep, 2 * reach / (samples - 1));
      }
      flow += elapsed;
      gl.uniform2f(u.uDrift, flow * 0.025, flow * 0.0075);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 2 * samples, lines);
    },
    dispose() {
      gl.deleteTexture(emptyShape);
      gl.deleteVertexArray(vao);
      gl.deleteProgram(program);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  };
}
