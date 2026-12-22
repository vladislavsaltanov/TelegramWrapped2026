import type { BackgroundSource, WaveParams } from "./activity.ts";
import {
  capDpr,
  createDegradationState,
  type DegradationMode,
  type DegradationState,
  qualityOf,
  reduceDegradation,
} from "./degrade.ts";
import { type BackgroundDesign, createBackgroundDesign } from "./design.ts";
import { seedHex } from "./hash.ts";
import { type Palette, paletteToCssGradient } from "./palette.ts";
import {
  FRAGMENT_SHADERS,
  POSITION_ATTRIBUTE,
  SHADER_VERSION,
  type ShaderId,
  UNIFORM_NAMES,
  type UniformName,
  VERTEX_SHADER,
} from "./shaders.ts";

type GLContext = WebGLRenderingContext | WebGL2RenderingContext;
type Canvas2DContext =
  CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

const FULLSCREEN_TRIANGLE = new Float32Array([-1, -1, 3, -1, -1, 3]);
const STATIC_FRAME_DEFAULT_TIME = 0;

export interface BackgroundRendererOptions {
  source: BackgroundSource;
  /** CSS pixels; defaults to canvas client size, then canvas.width/height. */
  width?: number;
  height?: number;
  /** Capped at 1.5 (MAX_DPR). */
  dpr?: number;
  /** Overrides matchMedia("(prefers-reduced-motion: reduce)"). */
  reducedMotion?: boolean;
  autoStart?: boolean;
  /** u_time for the reduced-motion single frame; defaults to 0. */
  staticTime?: number;
  preserveDrawingBuffer?: boolean;
  requestFrame?: (callback: FrameRequestCallback) => number;
  cancelFrame?: (handle: number) => void;
}

export interface BackgroundInitResult {
  mode: DegradationMode;
  design: BackgroundDesign;
  palette: Palette;
  cssGradient: string;
  /** Backing-store pixels (canvas.width/height). */
  width: number;
  height: number;
  cssWidth: number;
  cssHeight: number;
  /** Effective DPR after the 1.5 cap. */
  dpr: number;
  webgl: boolean;
}

export interface FrameManifest {
  seedInput: string;
  seedHash: string;
  shaderId: ShaderId;
  shaderVersion: string;
  paletteId: string;
  waveParams: WaveParams;
  uTime: number;
  width: number;
  height: number;
}

export function prefersReducedMotion(): boolean {
  if (
    typeof window === "undefined" ||
    typeof window.matchMedia !== "function"
  ) {
    return false;
  }
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

function detectDevicePixelRatio(): number {
  if (
    typeof window !== "undefined" &&
    typeof window.devicePixelRatio === "number"
  ) {
    return window.devicePixelRatio;
  }
  return 1;
}

function defaultRequestFrame():
  | ((callback: FrameRequestCallback) => number)
  | null {
  if (typeof requestAnimationFrame === "function") {
    return (callback) => requestAnimationFrame(callback);
  }
  return null;
}

function defaultCancelFrame(): ((handle: number) => void) | null {
  if (typeof cancelAnimationFrame === "function") {
    return (handle) => cancelAnimationFrame(handle);
  }
  return null;
}

function positiveDimension(value: number, fallback: number): number {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function acquireContext(
  canvas: HTMLCanvasElement,
  attributes: WebGLContextAttributes,
): GLContext | null {
  const webgl2 = canvas.getContext("webgl2", attributes);
  if (webgl2 !== null) return webgl2;
  return canvas.getContext("webgl", attributes);
}

function compileShader(
  gl: GLContext,
  type: number,
  source: string,
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (shader === null) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function rgb01(rgb: {
  r: number;
  g: number;
  b: number;
}): [number, number, number] {
  return [rgb.r / 255, rgb.g / 255, rgb.b / 255];
}

/**
 * Raw WebGL background: one canvas, one context, one fullscreen triangle.
 * Degrades animated WebGL -> static frame of the same shader -> CSS gradient.
 */
export class BackgroundRenderer {
  private canvas: HTMLCanvasElement | null = null;
  private gl: GLContext | null = null;
  private program: WebGLProgram | null = null;
  private vertexShader: WebGLShader | null = null;
  private fragmentShader: WebGLShader | null = null;
  private buffer: WebGLBuffer | null = null;
  private uniforms: Partial<Record<UniformName, WebGLUniformLocation | null>> =
    {};
  private design: BackgroundDesign | null = null;
  private cssGradient = "";
  private degradation: DegradationState = createDegradationState({
    webgl: false,
    reducedMotion: false,
  });
  private cssWidth = 1;
  private cssHeight = 1;
  private dpr = 1;
  private staticTime = STATIC_FRAME_DEFAULT_TIME;
  private currentTime = 0;
  private lastFrameTimestamp: number | null = null;
  private frameHandle: number | null = null;
  private loopActive = false;
  private paused = false;
  private initialized = false;
  private disposed = false;
  private requestFrameFn: ((callback: FrameRequestCallback) => number) | null =
    null;
  private cancelFrameFn: ((handle: number) => void) | null = null;

  private readonly onFrame = (timestamp: number): void => {
    this.frameHandle = null;
    if (!this.loopActive || this.paused || this.disposed) return;
    if (this.degradation.mode !== "animated") return;

    const now = Number.isFinite(timestamp) ? timestamp : 0;
    const previous = this.lastFrameTimestamp;
    this.lastFrameTimestamp = now;
    if (previous !== null) {
      const delta = Math.max(0, now - previous);
      if (delta > 0) {
        this.currentTime += delta / 1000;
        this.reportFrameTime(delta);
      }
    }
    if (!this.disposed && this.degradation.mode === "animated") {
      this.render(this.currentTime);
    }
    if (
      this.loopActive &&
      !this.paused &&
      !this.disposed &&
      this.degradation.mode === "animated"
    ) {
      this.scheduleNext();
    }
  };

  private readonly contextLostHandler = (): void => {
    if (this.disposed) return;
    this.degradation = reduceDegradation(this.degradation, {
      type: "context-lost",
    }).state;
    this.loopActive = false;
    this.cancelScheduledFrame();
  };

  init(
    canvas: HTMLCanvasElement,
    options: BackgroundRendererOptions,
  ): BackgroundInitResult {
    if (this.initialized) {
      throw new Error("BACKGROUND_ALREADY_INITIALIZED");
    }
    this.initialized = true;
    this.canvas = canvas;

    const design = createBackgroundDesign(options.source);
    this.design = design;
    this.cssGradient = paletteToCssGradient(design.palette);

    const reducedMotion = options.reducedMotion ?? prefersReducedMotion();
    const initialWidth = positiveDimension(
      options.width ?? canvas.clientWidth,
      positiveDimension(canvas.width, 1),
    );
    const initialHeight = positiveDimension(
      options.height ?? canvas.clientHeight,
      positiveDimension(canvas.height, 1),
    );

    this.cssWidth = initialWidth;
    this.cssHeight = initialHeight;
    this.dpr = capDpr(options.dpr ?? detectDevicePixelRatio());
    this.staticTime =
      options.staticTime !== undefined && Number.isFinite(options.staticTime)
        ? options.staticTime
        : STATIC_FRAME_DEFAULT_TIME;
    this.requestFrameFn = options.requestFrame ?? defaultRequestFrame();
    this.cancelFrameFn = options.cancelFrame ?? defaultCancelFrame();

    const attributes: WebGLContextAttributes = {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: options.preserveDrawingBuffer ?? false,
    };
    const gl = acquireContext(canvas, attributes);
    const initialState = createDegradationState({
      webgl: gl !== null,
      reducedMotion,
    });
    if (gl === null) {
      this.degradation = initialState;
      return this.buildInitResult(false);
    }

    this.gl = gl;
    if (!this.setupGL(gl, design)) {
      this.gl = null;
      this.degradation = reduceDegradation(initialState, {
        type: "compile-failed",
      }).state;
      return this.buildInitResult(false);
    }

    this.degradation = initialState;
    if (typeof canvas.addEventListener === "function") {
      canvas.addEventListener("webglcontextlost", this.contextLostHandler);
    }
    this.applyUniforms();
    this.applyBackingSize();

    if (this.degradation.mode === "static") {
      this.render(this.staticTime);
    } else if (options.autoStart !== false) {
      this.startLoop();
    }
    return this.buildInitResult(true);
  }

  /** Draws one frame synchronously at time t (seconds); also used for export. */
  render(t: number): boolean {
    if (this.disposed || this.degradation.mode === "css") return false;
    const gl = this.gl;
    const program = this.program;
    if (gl === null || program === null) return false;

    gl.useProgram(program);
    const timeLocation = this.uniforms.u_time;
    const time = Number.isFinite(t) ? t : 0;
    if (timeLocation) gl.uniform1f(timeLocation, time);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return true;
  }

  resize(width: number, height: number, dpr?: number): void {
    if (!this.initialized || this.disposed) return;
    this.cssWidth = positiveDimension(width, this.cssWidth);
    this.cssHeight = positiveDimension(height, this.cssHeight);
    this.dpr = capDpr(dpr ?? this.dpr);
    this.applyBackingSize();
    if (this.gl !== null && this.degradation.mode === "static") {
      this.render(this.staticTime);
    }
  }

  pause(): void {
    if (this.disposed) return;
    this.paused = true;
    this.cancelScheduledFrame();
  }

  resume(): void {
    if (this.disposed) return;
    if (this.degradation.mode !== "animated") return;
    if (this.requestFrameFn === null) return;
    if (!this.paused && this.loopActive) return;
    this.paused = false;
    this.loopActive = true;
    this.lastFrameTimestamp = null;
    this.scheduleNext();
  }

  /** Feeds a frame duration to the probe; returns true if quality/mode changed. */
  reportFrameTime(durationMs: number): boolean {
    if (this.disposed || this.degradation.mode !== "animated") return false;
    const transition = reduceDegradation(this.degradation, {
      type: "frame",
      durationMs,
    });
    this.degradation = transition.state;
    if (!transition.changed) return false;

    if (transition.qualityChanged) {
      this.setUniform1f("u_octaves", qualityOf(this.degradation).octaves);
      this.applyBackingSize();
    }
    if (transition.modeChanged && this.degradation.mode === "static") {
      this.loopActive = false;
      this.cancelScheduledFrame();
      this.staticTime = this.currentTime;
      this.render(this.staticTime);
    }
    return true;
  }

  /**
   * Synchronous render + drawImage in one task (REPORT §8.3): no
   * preserveDrawingBuffer needed for PNG export. Returns false in css mode.
   */
  captureFrame(
    ctx: Canvas2DContext,
    t: number,
    width?: number,
    height?: number,
  ): boolean {
    if (
      this.disposed ||
      this.degradation.mode === "css" ||
      this.canvas === null
    ) {
      return false;
    }
    if (!this.render(t)) return false;
    ctx.drawImage(
      this.canvas,
      0,
      0,
      width ?? this.cssWidth,
      height ?? this.cssHeight,
    );
    return true;
  }

  getManifest(t?: number): FrameManifest {
    const design = this.requireDesign();
    const time =
      t ??
      (this.degradation.mode === "static" ? this.staticTime : this.currentTime);
    return {
      seedInput: design.seedInput,
      seedHash: seedHex(design.seed),
      shaderId: design.shaderId,
      shaderVersion: SHADER_VERSION,
      paletteId: design.palette.id,
      waveParams: { ...design.params },
      uTime: time,
      width: this.canvas?.width ?? 0,
      height: this.canvas?.height ?? 0,
    };
  }

  getMode(): DegradationMode {
    return this.degradation.mode;
  }

  getCssGradient(): string {
    return this.cssGradient;
  }

  getPalette(): Palette {
    return this.requireDesign().palette;
  }

  getDesign(): BackgroundDesign {
    return this.requireDesign();
  }

  isPaused(): boolean {
    return this.paused;
  }

  hasWebGL(): boolean {
    return this.gl !== null && this.degradation.mode !== "css";
  }

  isDisposed(): boolean {
    return this.disposed;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.loopActive = false;
    this.paused = true;
    this.cancelScheduledFrame();
    if (
      this.canvas !== null &&
      typeof this.canvas.removeEventListener === "function"
    ) {
      this.canvas.removeEventListener(
        "webglcontextlost",
        this.contextLostHandler,
      );
    }
    const gl = this.gl;
    if (gl !== null) {
      if (this.buffer !== null) gl.deleteBuffer(this.buffer);
      if (this.program !== null) gl.deleteProgram(this.program);
      if (this.vertexShader !== null) gl.deleteShader(this.vertexShader);
      if (this.fragmentShader !== null) gl.deleteShader(this.fragmentShader);
      const extension = gl.getExtension("WEBGL_lose_context");
      if (extension) extension.loseContext();
    }
    this.gl = null;
    this.program = null;
    this.vertexShader = null;
    this.fragmentShader = null;
    this.buffer = null;
    this.uniforms = {};
  }

  private requireDesign(): BackgroundDesign {
    if (this.design === null) throw new Error("BACKGROUND_NOT_INITIALIZED");
    return this.design;
  }

  private buildInitResult(webgl: boolean): BackgroundInitResult {
    const design = this.requireDesign();
    return {
      mode: this.degradation.mode,
      design,
      palette: design.palette,
      cssGradient: this.cssGradient,
      width: this.canvas?.width ?? 0,
      height: this.canvas?.height ?? 0,
      cssWidth: this.cssWidth,
      cssHeight: this.cssHeight,
      dpr: this.dpr,
      webgl,
    };
  }

  private setupGL(gl: GLContext, design: BackgroundDesign): boolean {
    const vertexShader = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
    if (vertexShader === null) return false;
    const fragmentShader = compileShader(
      gl,
      gl.FRAGMENT_SHADER,
      FRAGMENT_SHADERS[design.shaderId],
    );
    if (fragmentShader === null) {
      gl.deleteShader(vertexShader);
      return false;
    }
    const program = gl.createProgram();
    if (program === null) {
      gl.deleteShader(vertexShader);
      gl.deleteShader(fragmentShader);
      return false;
    }
    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      gl.deleteShader(vertexShader);
      gl.deleteShader(fragmentShader);
      return false;
    }

    this.program = program;
    this.vertexShader = vertexShader;
    this.fragmentShader = fragmentShader;
    const uniforms: Partial<Record<UniformName, WebGLUniformLocation | null>> =
      {};
    for (const name of UNIFORM_NAMES) {
      uniforms[name] = gl.getUniformLocation(program, name);
    }
    this.uniforms = uniforms;

    const attributeLocation = gl.getAttribLocation(program, POSITION_ATTRIBUTE);
    const buffer = gl.createBuffer();
    if (buffer === null) {
      this.releaseProgram(gl);
      return false;
    }
    this.buffer = buffer;
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, FULLSCREEN_TRIANGLE, gl.STATIC_DRAW);
    if (attributeLocation >= 0) {
      gl.enableVertexAttribArray(attributeLocation);
      gl.vertexAttribPointer(attributeLocation, 2, gl.FLOAT, false, 0, 0);
    }
    return true;
  }

  private releaseProgram(gl: GLContext): void {
    if (this.buffer !== null) {
      gl.deleteBuffer(this.buffer);
      this.buffer = null;
    }
    if (this.program !== null) {
      gl.deleteProgram(this.program);
      this.program = null;
    }
    if (this.vertexShader !== null) {
      gl.deleteShader(this.vertexShader);
      this.vertexShader = null;
    }
    if (this.fragmentShader !== null) {
      gl.deleteShader(this.fragmentShader);
      this.fragmentShader = null;
    }
    this.uniforms = {};
  }

  private setUniform1f(name: UniformName, value: number): void {
    const gl = this.gl;
    const location = this.uniforms[name];
    if (gl !== null && location) gl.uniform1f(location, value);
  }

  private setUniform2f(name: UniformName, x: number, y: number): void {
    const gl = this.gl;
    const location = this.uniforms[name];
    if (gl !== null && location) gl.uniform2f(location, x, y);
  }

  private setUniform3f(
    name: UniformName,
    x: number,
    y: number,
    z: number,
  ): void {
    const gl = this.gl;
    const location = this.uniforms[name];
    if (gl !== null && location) gl.uniform3f(location, x, y, z);
  }

  private applyUniforms(): void {
    const design = this.requireDesign();
    const palette = design.palette;
    const params = design.params;
    const quality = qualityOf(this.degradation);
    this.setUniform1f("u_seed", (design.seed >>> 0) / 4294967296);
    this.setUniform2f(
      "u_seedOffset",
      design.seedOffset[0],
      design.seedOffset[1],
    );
    this.setUniform1f("u_octaves", quality.octaves);
    this.setUniform1f("u_warp", params.warp);
    this.setUniform1f("u_amplitude", params.amplitude);
    this.setUniform2f("u_offset", params.offsetX, params.offsetY);
    this.setUniform3f("u_deep", ...rgb01(palette.deep));
    this.setUniform3f("u_mid", ...rgb01(palette.mid));
    this.setUniform3f("u_accent", ...rgb01(palette.accent));
    this.setUniform3f("u_glow", ...rgb01(palette.glow));
    this.setUniform3f("u_scrimColor", ...rgb01(palette.scrim));
    this.setUniform1f("u_scrimOpacity", palette.scrimOpacity);
  }

  private applyBackingSize(): void {
    const quality = qualityOf(this.degradation);
    const backingWidth = Math.max(
      1,
      Math.round(this.cssWidth * this.dpr * quality.renderScale),
    );
    const backingHeight = Math.max(
      1,
      Math.round(this.cssHeight * this.dpr * quality.renderScale),
    );
    if (this.canvas !== null) {
      this.canvas.width = backingWidth;
      this.canvas.height = backingHeight;
    }
    const gl = this.gl;
    if (gl !== null) {
      gl.viewport(0, 0, backingWidth, backingHeight);
      const location = this.uniforms.u_resolution;
      if (location) gl.uniform2f(location, backingWidth, backingHeight);
    }
  }

  private startLoop(): void {
    if (this.disposed || this.degradation.mode !== "animated") return;
    this.paused = false;
    if (this.requestFrameFn === null) {
      this.loopActive = false;
      return;
    }
    this.loopActive = true;
    this.lastFrameTimestamp = null;
    this.scheduleNext();
  }

  private scheduleNext(): void {
    if (!this.loopActive || this.paused || this.disposed) return;
    if (this.degradation.mode !== "animated") return;
    const schedule = this.requestFrameFn;
    if (schedule === null) return;
    this.frameHandle = schedule(this.onFrame);
  }

  private cancelScheduledFrame(): void {
    if (this.frameHandle === null) return;
    this.cancelFrameFn?.(this.frameHandle);
    this.frameHandle = null;
  }
}

export function initBackground(
  canvas: HTMLCanvasElement,
  options: BackgroundRendererOptions,
): BackgroundRenderer {
  const renderer = new BackgroundRenderer();
  renderer.init(canvas, options);
  return renderer;
}
