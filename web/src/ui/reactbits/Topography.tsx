import { useEffect, useRef } from "react";

export interface TopographyProps {
  color?: string;
  secondaryColor?: string;
  lineCount?: number;
  lineWidth?: number;
  speed?: number;
  opacity?: number;
  interactive?: boolean;
  className?: string;
}

const VERTEX = `#version 300 es
in vec2 aPosition;
void main() {
  gl_Position = vec4(aPosition, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 uResolution;
uniform float uTime;
uniform vec2 uPointer;
uniform vec3 uColorA;
uniform vec3 uColorB;
uniform float uLineCount;
uniform float uLineWidth;
uniform float uOpacity;
out vec4 outColor;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float value = 0.0;
  float amp = 0.5;
  mat2 rot = mat2(0.8, -0.6, 0.6, 0.8);
  for (int i = 0; i < 5; i++) {
    value += amp * noise(p);
    p = rot * p * 2.03 + 11.7;
    amp *= 0.5;
  }
  return value;
}
vec3 colorFor(float t) {
  return mix(uColorA, uColorB, clamp(t, 0.0, 1.0));
}
void main() {
  vec2 res = max(uResolution, vec2(1.0));
  vec2 uv = (gl_FragCoord.xy - 0.5 * res) / min(res.x, res.y);
  vec2 drift = vec2(uTime * 0.018, -uTime * 0.012);
  vec2 p = uv * vec2(2.8, 4.6) + drift;
  float warp = fbm(p * 0.55 + vec2(2.3, 7.1));
  vec2 q = p + vec2(warp, -warp) * 0.55;
  float h = fbm(q * 1.15 + vec2(uTime * 0.02, 0.0));
  h += 0.16 * sin(q.x * 2.2 + q.y * 1.4 + uTime * 0.12);

  float bands = h * uLineCount;
  float width = max(fwidth(bands), 0.0005);
  float dist = abs(fract(bands + 0.5) - 0.5) / width;
  float line = 1.0 - smoothstep(0.0, uLineWidth, dist);
  float minor = 1.0 - smoothstep(0.0, uLineWidth * 2.4, dist);
  float major = 1.0 - smoothstep(0.0, uLineWidth * 3.6, abs(fract(bands / 5.0 + 0.5) - 0.5) / max(fwidth(bands / 5.0), 0.0005));

  float glow = (minor * 0.22 + line * 0.9 + major * 0.45);
  float edge = smoothstep(1.45, 0.15, length(uv));
  float pointerGlow = 0.0;
  if (uPointer.x > -10.0) {
    vec2 puv = (uPointer - 0.5 * res) / min(res.x, res.y);
    pointerGlow = exp(-dot(uv - puv, uv - puv) * 5.5);
  }
  float vig = smoothstep(0.0, 0.55, edge);
  vec3 col = colorFor(0.5 + 0.5 * sin(h * 8.0 + uv.x * 2.0)) * glow;
  col *= 0.72 + pointerGlow * 0.85;
  col += colorFor(0.85) * pointerGlow * 0.06;
  float alpha = clamp(glow * 0.62 + pointerGlow * glow * 0.35, 0.0, 1.0) * vig * uOpacity;
  outColor = vec4(col * alpha, alpha);
}`;

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "").trim();
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean.padEnd(6, "0").slice(0, 6);
  const value = Number.parseInt(full, 16);
  if (!Number.isFinite(value)) return [1, 1, 1];
  return [
    ((value >> 16) & 255) / 255,
    ((value >> 8) & 255) / 255,
    (value & 255) / 255,
  ];
}

function compile(
  gl: WebGL2RenderingContext,
  type: number,
  source: string,
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
  gl.deleteShader(shader);
  return null;
}

export function Topography({
  color = "#B9B4FF",
  secondaryColor = "#A9E4F0",
  lineCount = 16,
  lineWidth = 0.16,
  speed = 1,
  opacity = 1,
  interactive = true,
  className,
}: TopographyProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const settingsRef = useRef({
    color,
    secondaryColor,
    lineCount,
    lineWidth,
    speed,
    opacity,
    interactive,
  });
  settingsRef.current = {
    color,
    secondaryColor,
    lineCount,
    lineWidth,
    speed,
    opacity,
    interactive,
  };

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;
    const gl = canvas.getContext("webgl2", {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: true,
      powerPreference: "low-power",
    });
    if (!gl) return;
    const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX);
    const fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT);
    const program = gl.createProgram();
    if (!vertex || !fragment || !program) {
      if (vertex) gl.deleteShader(vertex);
      if (fragment) gl.deleteShader(fragment);
      if (program) gl.deleteProgram(program);
      return;
    }
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      return;
    }
    const buffer = gl.createBuffer();
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 3, -1, -1, 3]),
      gl.STATIC_DRAW,
    );
    const posLoc = gl.getAttribLocation(program, "aPosition");
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    const uniforms = {
      resolution: gl.getUniformLocation(program, "uResolution"),
      time: gl.getUniformLocation(program, "uTime"),
      pointer: gl.getUniformLocation(program, "uPointer"),
      colorA: gl.getUniformLocation(program, "uColorA"),
      colorB: gl.getUniformLocation(program, "uColorB"),
      lineCount: gl.getUniformLocation(program, "uLineCount"),
      lineWidth: gl.getUniformLocation(program, "uLineWidth"),
      opacity: gl.getUniformLocation(program, "uOpacity"),
    };
    const reduce =
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    let raf = 0;
    let width = 1;
    let height = 1;
    let time = 0;
    let last = 0;
    let pointerX = -100;
    let pointerY = -100;
    let pointerTargetX = -100;
    let pointerTargetY = -100;

    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
      width = Math.max(1, container.clientWidth);
      height = Math.max(1, container.clientHeight);
      canvas.width = Math.max(1, Math.round(width * ratio));
      canvas.height = Math.max(1, Math.round(height * ratio));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    };

    const draw = () => {
      const s = settingsRef.current;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(program);
      gl.uniform2f(uniforms.resolution, canvas.width, canvas.height);
      gl.uniform1f(uniforms.time, time);
      gl.uniform2f(
        uniforms.pointer,
        pointerX * canvas.width,
        pointerY * canvas.height,
      );
      gl.uniform3fv(uniforms.colorA, hexToRgb(s.color));
      gl.uniform3fv(uniforms.colorB, hexToRgb(s.secondaryColor));
      gl.uniform1f(uniforms.lineCount, Math.max(2, s.lineCount));
      gl.uniform1f(uniforms.lineWidth, Math.max(0.02, s.lineWidth));
      gl.uniform1f(uniforms.opacity, Math.max(0, Math.min(1, s.opacity)));
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.bindVertexArray(vao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindVertexArray(null);
    };

    const frame = (now: number) => {
      raf = 0;
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
      last = now;
      const s = settingsRef.current;
      time += dt * Math.max(0, s.speed);
      pointerX += (pointerTargetX - pointerX) * Math.min(1, dt * 5);
      pointerY += (pointerTargetY - pointerY) * Math.min(1, dt * 5);
      draw();
      if (!reduce && !document.hidden) raf = requestAnimationFrame(frame);
    };
    const wake = () => {
      if (!raf) {
        last = 0;
        raf = requestAnimationFrame(frame);
      }
    };
    const onPointerMove = (event: PointerEvent) => {
      if (!settingsRef.current.interactive) return;
      const rect = container.getBoundingClientRect();
      pointerTargetX = (event.clientX - rect.left) / Math.max(rect.width, 1);
      pointerTargetY =
        1 - (event.clientY - rect.top) / Math.max(rect.height, 1);
      if (reduce) {
        pointerX = pointerTargetX;
        pointerY = pointerTargetY;
        draw();
      } else wake();
    };
    const onPointerLeave = () => {
      pointerTargetX = -100;
      pointerTargetY = -100;
      if (!reduce) wake();
    };
    const onVisibility = () => {
      if (!document.hidden && !reduce) wake();
    };
    const observer = new ResizeObserver(() => {
      resize();
      draw();
      if (!reduce) wake();
    });
    observer.observe(container);
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    container.addEventListener("pointerleave", onPointerLeave);
    document.addEventListener("visibilitychange", onVisibility);
    resize();
    draw();
    if (!reduce) wake();

    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      window.removeEventListener("pointermove", onPointerMove);
      container.removeEventListener("pointerleave", onPointerLeave);
      document.removeEventListener("visibilitychange", onVisibility);
      gl.deleteBuffer(buffer);
      gl.deleteVertexArray(vao);
      gl.deleteProgram(program);
      if (!canvas.isConnected) {
        gl.getExtension("WEBGL_lose_context")?.loseContext();
      }
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className={`topography ${className ?? ""}`.trim()}
      aria-hidden="true"
    >
      <canvas ref={canvasRef} className="topography-canvas" />
    </div>
  );
}
