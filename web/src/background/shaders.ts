/** GLSL ES 1.00 sources (WebGL1 and WebGL2 compatible). No textures, no extensions. */

export const SHADER_VERSION = "1";

export const SHADER_IDS = [
  "warpFbm",
  "radialWaves",
  "flowField",
  "softPlasma",
] as const;

export type ShaderId = (typeof SHADER_IDS)[number];

export const POSITION_ATTRIBUTE = "a_position";

export const UNIFORM_NAMES = [
  "u_time",
  "u_resolution",
  "u_seed",
  "u_seedOffset",
  "u_octaves",
  "u_warp",
  "u_amplitude",
  "u_offset",
  "u_deep",
  "u_mid",
  "u_accent",
  "u_glow",
  "u_scrimColor",
  "u_scrimOpacity",
] as const;

export type UniformName = (typeof UNIFORM_NAMES)[number];

export const VERTEX_SHADER = `precision mediump float;
attribute vec2 a_position;
varying vec2 v_uv;
void main() {
  v_uv = a_position * 0.5 + 0.5;
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`;

const UNIFORM_BLOCK = `precision mediump float;
uniform float u_time;
uniform vec2 u_resolution;
uniform float u_seed;
uniform vec2 u_seedOffset;
uniform float u_octaves;
uniform float u_warp;
uniform float u_amplitude;
uniform vec2 u_offset;
uniform vec3 u_deep;
uniform vec3 u_mid;
uniform vec3 u_accent;
uniform vec3 u_glow;
uniform vec3 u_scrimColor;
uniform float u_scrimOpacity;
varying vec2 v_uv;
`;

const FINAL_SCRIM = `  gl_FragColor = vec4(mix(col, u_scrimColor, clamp(u_scrimOpacity, 0.0, 1.0)), 1.0);
}`;

/** Variant 1: value-noise FBM with two-pass domain warp. */
const WARP_FBM = `${UNIFORM_BLOCK}
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
  float value = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 5; i++) {
    if (float(i) < u_octaves) {
      value += amp * noise(p);
    }
    p = p * 2.03 + vec2(17.1, 9.2);
    amp *= 0.5;
  }
  return value;
}

void main() {
  float aspect = u_resolution.x / max(u_resolution.y, 1.0);
  vec2 p = (v_uv - 0.5) * vec2(aspect, 1.0) * 3.2 + u_seedOffset + u_offset * 0.35;
  float t = u_time * 0.07;
  vec2 q = vec2(fbm(p + vec2(0.0, t)), fbm(p + vec2(5.2, 1.3 - t)));
  vec2 r = vec2(
    fbm(p + u_warp * (q + vec2(1.7, 9.2) + t * 0.6)),
    fbm(p + u_warp * (q + vec2(8.3, 2.8) - t * 0.5))
  );
  float v = fbm(p + u_warp * r);
  float glowMask = smoothstep(0.62, 0.98, fbm(p * 0.6 + vec2(t * 0.5, 0.0)) + u_amplitude * 0.12);
  vec3 col = mix(u_deep, u_mid, smoothstep(0.15, 0.85, v));
  col = mix(col, u_accent, 0.55 * smoothstep(0.45, 0.9, v * 0.6 + 0.4 * r.x));
  col = mix(col, u_glow, 0.45 * glowMask);
${FINAL_SCRIM}
`;

/** Variant 2: two drifting radial wave emitters. */
const RADIAL_WAVES = `${UNIFORM_BLOCK}
void main() {
  float aspect = u_resolution.x / max(u_resolution.y, 1.0);
  vec2 p = (v_uv - 0.5) * vec2(aspect, 1.0) + u_seedOffset * 0.012 + u_offset * 0.25;
  float t = u_time * 0.8;
  vec2 c1 = vec2(sin(t * 0.31) * 0.18, cos(t * 0.23) * 0.22);
  vec2 c2 = vec2(cos(t * 0.19) * 0.25, sin(t * 0.27) * 0.16);
  float d1 = length(p - c1);
  float d2 = length(p - c2);
  float rings1 = sin(d1 * (24.0 + u_warp * 18.0) - t * 2.2);
  float rings2 = sin(d2 * (18.0 + u_warp * 14.0) - t * 1.6 + 1.9);
  float rings = 0.5 + 0.5 * sin((rings1 + rings2) * 2.1 + (p.x - p.y) * 4.0);
  float falloff = 1.0 - smoothstep(0.05, 0.95, length(p));
  float crest = pow(max(0.0, rings1 * 0.5 + rings2 * 0.5 + 0.5), 2.0);
  vec3 col = mix(u_deep, u_mid, clamp(falloff * 0.85 + rings * 0.35 * u_amplitude, 0.0, 1.0));
  col = mix(col, u_accent, clamp(crest * 0.65, 0.0, 1.0));
  col = mix(col, u_glow, clamp(smoothstep(0.75, 1.0, crest) * 0.55 * u_amplitude + 0.15, 0.0, 1.0));
${FINAL_SCRIM}
`;

/** Variant 3: hashed particles drifting along a sine flow field. */
const FLOW_FIELD = `${UNIFORM_BLOCK}
float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.5);
  return fract(p.x * p.y);
}

void main() {
  float aspect = u_resolution.x / max(u_resolution.y, 1.0);
  vec2 p = (v_uv - 0.5) * vec2(aspect, 1.0) + u_seedOffset * 0.012 + u_offset * 0.15;
  float t = u_time * 0.24;
  vec3 col = u_deep;
  float accentMask = 0.0;
  float glowMask = 0.0;
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    float scale = 4.5 + fi * 3.5;
    vec2 q = p * scale + vec2(fi * 11.3, fi * 5.7) + u_seedOffset * (0.4 + fi * 0.2);
    vec2 cell = floor(q);
    vec2 f = fract(q) - 0.5;
    vec2 rnd = vec2(hash21(cell + 0.37), hash21(cell + 19.19));
    float phase = rnd.x * 6.2831;
    vec2 drift = vec2(
      sin(t * (1.2 + rnd.x) + phase),
      cos(t * (0.9 + rnd.y) + rnd.y * 6.2831)
    );
    vec2 pos = (rnd - 0.5) * 0.5 + drift * (0.16 + 0.1 * u_amplitude);
    float d = length(f - pos);
    float star = 1.0 - smoothstep(0.0, 0.12 + 0.03 * fi, d);
    float flow = 0.5 + 0.5 * sin((p.x * 5.0 + p.y * 3.0) * (1.2 + u_warp) + t * 1.8 + phase);
    col = mix(col, u_mid, clamp(0.28 + fi * 0.1 + flow * 0.3, 0.0, 1.0) * (0.35 + fi * 0.12));
    accentMask += star * (1.0 - fi * 0.2);
    glowMask = max(glowMask, star * (0.4 + 0.6 * flow));
  }
  col = mix(col, u_accent, clamp(accentMask * 0.7, 0.0, 1.0));
  col = mix(col, u_glow, clamp(glowMask * 0.65, 0.0, 1.0));
${FINAL_SCRIM}
`;

/** Variant 4: soft interference plasma with sparse cells. */
const SOFT_PLASMA = `${UNIFORM_BLOCK}
float hash21(vec2 p) {
  p = fract(p * vec2(113.5, 271.9));
  p += dot(p, p + 53.7);
  return fract(p.x * p.y);
}

void main() {
  float aspect = u_resolution.x / max(u_resolution.y, 1.0);
  vec2 p = (v_uv - 0.5) * vec2(aspect, 1.0) * (2.6 + u_warp * 1.4) + u_seedOffset * 0.08 + u_offset * 0.3;
  float t = u_time * 0.35;
  float v1 = sin(p.x * 2.1 + t);
  float v2 = sin(p.y * 2.7 - t * 1.17 + 1.3);
  float v3 = sin((p.x + p.y) * 1.9 + t * 0.73 + 2.1);
  float v4 = sin(length(p + vec2(sin(t * 0.4), cos(t * 0.3))) * 3.6 - t * 1.4);
  float plasma = (v1 + v2 + v3 + v4) * 0.25;
  float band = 0.5 + 0.5 * sin(plasma * 3.14159 * 1.5 + t * 0.6);
  vec2 cell = floor(p * 7.0);
  float spark = step(0.94, hash21(cell + floor(u_time * 0.5)));
  spark *= 0.5 + 0.5 * sin(p.x * 30.0 + p.y * 26.0);
  vec3 col = mix(u_deep, u_mid, clamp(0.5 + 0.5 * plasma, 0.0, 1.0));
  col = mix(col, u_accent, clamp(band * (0.35 + 0.35 * u_amplitude), 0.0, 1.0));
  col = mix(col, u_glow, clamp(spark * 0.5 + smoothstep(0.8, 1.0, band) * 0.25, 0.0, 1.0));
${FINAL_SCRIM}
`;

export const FRAGMENT_SHADERS: Readonly<Record<ShaderId, string>> = {
  warpFbm: WARP_FBM,
  radialWaves: RADIAL_WAVES,
  flowField: FLOW_FIELD,
  softPlasma: SOFT_PLASMA,
};

export function selectShader(seed: number): ShaderId {
  const index = (seed >>> 0) % SHADER_IDS.length;
  return SHADER_IDS[index] ?? "warpFbm";
}
