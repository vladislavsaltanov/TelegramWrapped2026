import { describe, expect, it } from "vitest";
import {
  type BackgroundSource,
  FRAGMENT_SHADERS,
  initBackground,
  prefersReducedMotion,
  type ShaderId,
  selectShader,
  UNIFORM_NAMES,
  VERTEX_SHADER,
} from "../src/background/index.ts";

const SOURCE: BackgroundSource = {
  chatId: "chat-1",
  userId: "user-1",
  year: 2026,
  period: "2026-01-01..2026-12-31",
  slideKind: "prologue",
  hourHist: [
    1, 2, 3, 4, 5, 6, 10, 20, 30, 25, 15, 10, 12, 14, 18, 22, 26, 30, 35, 40,
    32, 24, 16, 8,
  ],
};

interface FakeShader {
  kind: number;
  source: string;
}

interface FakeProgram {
  id: number;
}

interface FakeBuffer {
  id: number;
}

interface UniformLocation {
  name: string;
}

interface UniformCall {
  name: string;
  values: number[];
}

class FakeGL {
  readonly VERTEX_SHADER = 0x8b31;
  readonly FRAGMENT_SHADER = 0x8b30;
  readonly COMPILE_STATUS = 0x8b81;
  readonly LINK_STATUS = 0x8b82;
  readonly ARRAY_BUFFER = 0x8892;
  readonly STATIC_DRAW = 0x88e4;
  readonly FLOAT = 0x1406;
  readonly TRIANGLES = 0x0004;

  compileStatus = true;
  linkStatus = true;
  failCompileType: number | null = null;

  compileCalls: number[] = [];
  compiledSources: string[] = [];
  attachCalls = 0;
  linkCalls = 0;
  uniformLocationRequests: string[] = [];
  uniformCalls: UniformCall[] = [];
  attribPointers: number[][] = [];
  enabledAttributes: number[] = [];
  uploadedBuffer: ArrayLike<number> | null = null;
  viewports: number[][] = [];
  drawArraysCalls: Array<{ mode: number; first: number; count: number }> = [];
  deletedShaders = 0;
  deletedPrograms = 0;
  deletedBuffers = 0;
  loseContextCalls = 0;
  extensionsRequested: string[] = [];
  private shaderId = 0;
  private programId = 0;
  private bufferId = 0;

  createShader(kind: number): FakeShader {
    this.shaderId += 1;
    return { kind, source: "" };
  }

  shaderSource(shader: FakeShader, source: string): void {
    shader.source = source;
    this.compiledSources.push(source);
  }

  compileShader(shader: FakeShader): void {
    this.compileCalls.push(shader.kind);
  }

  getShaderParameter(shader: FakeShader, pname: number): boolean {
    if (pname !== this.COMPILE_STATUS) return false;
    if (this.failCompileType !== null && shader.kind === this.failCompileType) {
      return false;
    }
    return this.compileStatus;
  }

  deleteShader(_shader: FakeShader): void {
    this.deletedShaders += 1;
  }

  createProgram(): FakeProgram {
    this.programId += 1;
    return { id: this.programId };
  }

  attachShader(_program: FakeProgram, _shader: FakeShader): void {
    this.attachCalls += 1;
  }

  linkProgram(_program: FakeProgram): void {
    this.linkCalls += 1;
  }

  getProgramParameter(_program: FakeProgram, pname: number): boolean {
    if (pname !== this.LINK_STATUS) return false;
    return this.linkStatus;
  }

  deleteProgram(_program: FakeProgram): void {
    this.deletedPrograms += 1;
  }

  getUniformLocation(_program: FakeProgram, name: string): UniformLocation {
    this.uniformLocationRequests.push(name);
    return { name };
  }

  getAttribLocation(_program: FakeProgram, name: string): number {
    return name === "a_position" ? 0 : -1;
  }

  createBuffer(): FakeBuffer {
    this.bufferId += 1;
    return { id: this.bufferId };
  }

  bindBuffer(_target: number, _buffer: FakeBuffer): void {
    // state is not asserted beyond bufferData
  }

  bufferData(_target: number, data: ArrayLike<number>): void {
    this.uploadedBuffer = data;
  }

  useProgram(_program: FakeProgram): void {
    // recorded implicitly through draw calls
  }

  enableVertexAttribArray(index: number): void {
    this.enabledAttributes.push(index);
  }

  vertexAttribPointer(
    index: number,
    size: number,
    type: number,
    normalized: boolean,
    stride: number,
    offset: number,
  ): void {
    this.attribPointers.push([
      index,
      size,
      type,
      Number(normalized),
      stride,
      offset,
    ]);
  }

  viewport(x: number, y: number, width: number, height: number): void {
    this.viewports.push([x, y, width, height]);
  }

  uniform1f(location: UniformLocation, value: number): void {
    this.uniformCalls.push({ name: location.name, values: [value] });
  }

  uniform2f(location: UniformLocation, x: number, y: number): void {
    this.uniformCalls.push({ name: location.name, values: [x, y] });
  }

  uniform3f(location: UniformLocation, x: number, y: number, z: number): void {
    this.uniformCalls.push({ name: location.name, values: [x, y, z] });
  }

  drawArrays(mode: number, first: number, count: number): void {
    this.drawArraysCalls.push({ mode, first, count });
  }

  deleteBuffer(_buffer: FakeBuffer): void {
    this.deletedBuffers += 1;
  }

  getExtension(name: string): { loseContext: () => void } {
    this.extensionsRequested.push(name);
    return {
      loseContext: () => {
        this.loseContextCalls += 1;
      },
    };
  }
}

type FakeListener = () => void;

class FakeCanvas {
  width = 300;
  height = 150;
  clientWidth = 0;
  clientHeight = 0;
  contextCalls: Array<{ type: string; attrs: unknown }> = [];
  private readonly listeners = new Map<string, FakeListener[]>();
  private readonly factory: (type: string) => unknown;

  constructor(factory: (type: string) => unknown) {
    this.factory = factory;
  }

  getContext(type: string, attrs?: unknown): unknown {
    this.contextCalls.push({ type, attrs });
    return this.factory(type);
  }

  addEventListener(type: string, listener: FakeListener): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, listener: FakeListener): void {
    const list = this.listeners.get(type) ?? [];
    this.listeners.set(
      type,
      list.filter((item) => item !== listener),
    );
  }

  listenerCount(type: string): number {
    return this.listeners.get(type)?.length ?? 0;
  }

  dispatch(type: string): void {
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener();
  }
}

interface Scheduler {
  requestFrame: (callback: FrameRequestCallback) => number;
  cancelFrame: (handle: number) => void;
  step: (timestamp: number) => boolean;
  pendingCount: () => number;
}

function createScheduler(): Scheduler {
  let nextId = 1;
  const pending = new Map<number, FrameRequestCallback>();
  return {
    requestFrame: (callback: FrameRequestCallback): number => {
      const id = nextId;
      nextId += 1;
      pending.set(id, callback);
      return id;
    },
    cancelFrame: (handle: number): void => {
      pending.delete(handle);
    },
    step: (timestamp: number): boolean => {
      const callbacks = [...pending.values()];
      pending.clear();
      for (const callback of callbacks) callback(timestamp);
      return callbacks.length > 0;
    },
    pendingCount: (): number => pending.size,
  };
}

function asCanvas(canvas: FakeCanvas): HTMLCanvasElement {
  return canvas as unknown as HTMLCanvasElement;
}

function uniformValues(gl: FakeGL, name: string): number[] {
  for (let index = gl.uniformCalls.length - 1; index >= 0; index -= 1) {
    const call = gl.uniformCalls[index];
    if (call?.name === name) return call.values;
  }
  return [];
}

function setup(options?: {
  width?: number;
  height?: number;
  dpr?: number;
  reducedMotion?: boolean;
  autoStart?: boolean;
  staticTime?: number;
  scheduler?: Scheduler;
  gl?: FakeGL;
  canvasFactory?: (type: string) => unknown;
}) {
  const gl = options?.gl ?? new FakeGL();
  const canvas = new FakeCanvas(options?.canvasFactory ?? (() => gl));
  const scheduler = options?.scheduler;
  const renderer = initBackground(asCanvas(canvas), {
    source: SOURCE,
    width: options?.width ?? 360,
    height: options?.height ?? 640,
    dpr: options?.dpr ?? 1,
    autoStart: options?.autoStart ?? false,
    ...(options?.reducedMotion === undefined
      ? {}
      : { reducedMotion: options.reducedMotion }),
    ...(options?.staticTime === undefined
      ? {}
      : { staticTime: options.staticTime }),
    ...(scheduler === undefined
      ? {}
      : {
          requestFrame: scheduler.requestFrame,
          cancelFrame: scheduler.cancelFrame,
        }),
  });
  return { gl, canvas, scheduler, renderer };
}

describe("BackgroundRenderer WebGL pipeline", () => {
  it("acquires one context, compiles/links, binds uniforms and draws a fullscreen triangle", () => {
    const { gl, canvas, renderer } = setup({ autoStart: false });

    expect(canvas.contextCalls).toHaveLength(1);
    expect(canvas.contextCalls[0]?.type).toBe("webgl2");
    expect(canvas.contextCalls[0]?.attrs).toMatchObject({
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
    });

    const design = renderer.getDesign();
    expect(gl.compileCalls).toEqual([gl.VERTEX_SHADER, gl.FRAGMENT_SHADER]);
    expect(gl.compiledSources).toContain(VERTEX_SHADER);
    expect(gl.compiledSources).toContain(FRAGMENT_SHADERS[design.shaderId]);
    expect(gl.attachCalls).toBe(2);
    expect(gl.linkCalls).toBe(1);

    for (const name of UNIFORM_NAMES) {
      expect(gl.uniformLocationRequests).toContain(name);
    }
    expect(gl.uploadedBuffer).not.toBeNull();
    expect(Array.from(gl.uploadedBuffer ?? [])).toEqual([-1, -1, 3, -1, -1, 3]);
    expect(gl.enabledAttributes).toEqual([0]);
    expect(gl.attribPointers).toEqual([[0, 2, gl.FLOAT, 0, 0, 0]]);
    expect(gl.viewports).toEqual([[0, 0, 360, 640]]);

    expect(uniformValues(gl, "u_resolution")).toEqual([360, 640]);
    expect(uniformValues(gl, "u_octaves")).toEqual([5]);
    expect(uniformValues(gl, "u_warp")[0]).toBeGreaterThan(0);
    expect(uniformValues(gl, "u_amplitude")[0]).toBeGreaterThan(0);
    expect(uniformValues(gl, "u_offset")).toEqual([
      design.params.offsetX,
      design.params.offsetY,
    ]);
    expect(uniformValues(gl, "u_seedOffset")).toEqual([
      design.seedOffset[0],
      design.seedOffset[1],
    ]);
    expect(uniformValues(gl, "u_deep")).toHaveLength(3);
    expect(uniformValues(gl, "u_scrimOpacity")[0]).toBe(
      design.palette.scrimOpacity,
    );

    expect(renderer.getMode()).toBe("animated");
    expect(renderer.hasWebGL()).toBe(true);
    expect(gl.drawArraysCalls).toHaveLength(0);

    expect(renderer.render(2.5)).toBe(true);
    expect(gl.drawArraysCalls).toEqual([
      { mode: gl.TRIANGLES, first: 0, count: 3 },
    ]);
    expect(uniformValues(gl, "u_time")).toEqual([2.5]);

    expect(renderer.render(Number.NaN)).toBe(true);
    expect(uniformValues(gl, "u_time")).toEqual([0]);

    const manifest = renderer.getManifest(2.5);
    expect(manifest.seedHash).toMatch(/^0x[0-9a-f]{8}$/);
    expect(manifest.shaderId).toBe(design.shaderId);
    expect(manifest.shaderVersion).toBe("1");
    expect(manifest.paletteId).toBe(design.palette.id);
    expect(manifest.uTime).toBe(2.5);
    expect(manifest.width).toBe(360);
    expect(manifest.height).toBe(640);
    expect(manifest.waveParams).toEqual(design.params);
    expect(manifest.seedInput).toBe(design.seedInput);

    expect(() => renderer.init(asCanvas(canvas), { source: SOURCE })).toThrow(
      "BACKGROUND_ALREADY_INITIALIZED",
    );
    expect(canvas.contextCalls).toHaveLength(1);

    renderer.dispose();
    expect(gl.deletedBuffers).toBe(1);
    expect(gl.deletedPrograms).toBe(1);
    expect(gl.deletedShaders).toBe(2);
    expect(gl.extensionsRequested).toContain("WEBGL_lose_context");
    expect(gl.loseContextCalls).toBe(1);
    expect(renderer.render(3)).toBe(false);
    expect(gl.drawArraysCalls).toHaveLength(2);
    expect(renderer.isDisposed()).toBe(true);

    renderer.dispose();
    expect(gl.deletedPrograms).toBe(1);
    expect(gl.loseContextCalls).toBe(1);
    expect(canvas.listenerCount("webglcontextlost")).toBe(0);
  });

  it("compiles four distinct shader variants selected from data seeds", () => {
    const seen = new Map<ShaderId, string>();
    for (let index = 0; index < 500 && seen.size < 4; index += 1) {
      const gl = new FakeGL();
      const canvas = new FakeCanvas(() => gl);
      const renderer = initBackground(asCanvas(canvas), {
        source: { chatId: `chat-${index}`, year: 2026 },
        width: 108,
        height: 192,
        dpr: 1,
        reducedMotion: true,
        autoStart: false,
      });
      const design = renderer.getDesign();
      expect(design.shaderId).toBe(selectShader(design.seed));
      const fragment = gl.compiledSources[1] ?? "";
      expect(fragment).toBe(FRAGMENT_SHADERS[design.shaderId]);
      seen.set(design.shaderId, fragment);
      renderer.dispose();
    }
    expect(seen.size).toBe(4);
    expect(new Set(seen.values()).size).toBe(4);
  });

  it("prefersReducedMotion stays safe without a browser", () => {
    expect(prefersReducedMotion()).toBe(false);
    const holder = globalThis as unknown as { window?: unknown };
    const hadWindow = "window" in holder;
    const original = holder.window;
    try {
      holder.window = {
        matchMedia: (query: string) => ({
          matches: query === "(prefers-reduced-motion: reduce)",
        }),
      };
      expect(prefersReducedMotion()).toBe(true);
      holder.window = {
        matchMedia: () => {
          throw new Error("no matchMedia support");
        },
      };
      expect(prefersReducedMotion()).toBe(false);
    } finally {
      if (hadWindow) holder.window = original;
      else Reflect.deleteProperty(globalThis, "window");
    }
  });
});

describe("BackgroundRenderer degradation ladder", () => {
  it("renders a single static frame for reduced motion and re-renders on resize", () => {
    const scheduler = createScheduler();
    const { gl, canvas, renderer } = setup({
      reducedMotion: true,
      autoStart: true,
      staticTime: 7.5,
      scheduler,
    });
    expect(renderer.getMode()).toBe("static");
    expect(gl.drawArraysCalls).toHaveLength(1);
    expect(uniformValues(gl, "u_time")).toEqual([7.5]);
    expect(renderer.getManifest().uTime).toBe(7.5);
    expect(scheduler.pendingCount()).toBe(0);

    renderer.resume();
    expect(scheduler.pendingCount()).toBe(0);
    expect(gl.drawArraysCalls).toHaveLength(1);

    expect(renderer.render(9)).toBe(true);
    expect(gl.drawArraysCalls).toHaveLength(2);
    expect(uniformValues(gl, "u_time")).toEqual([9]);
    expect(renderer.getManifest(9).uTime).toBe(9);
    expect(renderer.getManifest().uTime).toBe(7.5);

    renderer.resize(1080, 1920, 1);
    expect(canvas.width).toBe(1080);
    expect(canvas.height).toBe(1920);
    expect(gl.viewports[gl.viewports.length - 1]).toEqual([0, 0, 1080, 1920]);
    expect(uniformValues(gl, "u_resolution")).toEqual([1080, 1920]);
    expect(gl.drawArraysCalls).toHaveLength(3);
    expect(uniformValues(gl, "u_time")).toEqual([7.5]);
    expect(canvas.contextCalls).toHaveLength(1);
    renderer.dispose();
  });

  it("caps DPR at 1.5 and updates backing size, viewport and uniform", () => {
    const { gl, canvas, renderer } = setup({
      width: 360,
      height: 640,
      dpr: 3,
      autoStart: false,
    });
    expect(canvas.width).toBe(540);
    expect(canvas.height).toBe(960);
    expect(gl.viewports[0]).toEqual([0, 0, 540, 960]);
    expect(uniformValues(gl, "u_resolution")).toEqual([540, 960]);

    renderer.resize(100, 200, 4);
    expect(canvas.width).toBe(150);
    expect(canvas.height).toBe(300);
    expect(gl.viewports[gl.viewports.length - 1]).toEqual([0, 0, 150, 300]);
    expect(uniformValues(gl, "u_resolution")).toEqual([150, 300]);

    renderer.resize(100, 200);
    expect(canvas.width).toBe(150);
    expect(canvas.height).toBe(300);

    renderer.resize(100, 200, 0.5);
    expect(canvas.width).toBe(50);
    expect(canvas.height).toBe(100);

    renderer.resize(100, 200, Number.NaN);
    expect(canvas.width).toBe(100);
    expect(canvas.height).toBe(200);

    expect(canvas.contextCalls).toHaveLength(1);
    expect(renderer.getManifest().width).toBe(100);
    expect(renderer.getManifest().height).toBe(200);
    renderer.dispose();
  });

  it("steps renderScale and octaves down on slow frames, then freezes a static frame", () => {
    const scheduler = createScheduler();
    const { gl, canvas, renderer } = setup({
      width: 400,
      height: 800,
      dpr: 2,
      autoStart: true,
      scheduler,
    });
    expect(canvas.width).toBe(600);
    expect(canvas.height).toBe(1200);
    expect(uniformValues(gl, "u_octaves")).toEqual([5]);
    expect(scheduler.pendingCount()).toBe(1);

    for (let index = 0; index < 29; index += 1) {
      expect(renderer.reportFrameTime(40)).toBe(false);
    }
    expect(renderer.reportFrameTime(40)).toBe(true);
    expect(renderer.getMode()).toBe("animated");
    expect(canvas.width).toBe(450);
    expect(canvas.height).toBe(900);
    expect(uniformValues(gl, "u_octaves")).toEqual([3]);
    expect(uniformValues(gl, "u_resolution")).toEqual([450, 900]);
    expect(gl.viewports[gl.viewports.length - 1]).toEqual([0, 0, 450, 900]);

    for (let index = 0; index < 30; index += 1) {
      renderer.reportFrameTime(40);
    }
    expect(canvas.width).toBe(300);
    expect(canvas.height).toBe(600);
    expect(uniformValues(gl, "u_octaves")).toEqual([2]);

    for (let index = 0; index < 29; index += 1) {
      expect(renderer.reportFrameTime(40)).toBe(false);
    }
    expect(renderer.reportFrameTime(40)).toBe(true);
    expect(renderer.getMode()).toBe("static");
    expect(scheduler.pendingCount()).toBe(0);
    expect(gl.drawArraysCalls).toHaveLength(1);
    expect(renderer.getManifest().uTime).toBe(0);
    expect(renderer.reportFrameTime(100)).toBe(false);

    renderer.resize(400, 800, 2);
    expect(canvas.width).toBe(300);
    expect(canvas.height).toBe(600);
    expect(gl.drawArraysCalls).toHaveLength(2);
    expect(canvas.contextCalls).toHaveLength(1);
    renderer.dispose();
  });

  it("stops degrading after a fast probe", () => {
    const { gl, canvas, renderer } = setup({
      width: 400,
      height: 800,
      dpr: 2,
      autoStart: false,
    });
    for (let index = 0; index < 30; index += 1) {
      expect(renderer.reportFrameTime(16)).toBe(false);
    }
    for (let index = 0; index < 100; index += 1) {
      expect(renderer.reportFrameTime(200)).toBe(false);
    }
    expect(renderer.getMode()).toBe("animated");
    expect(canvas.width).toBe(600);
    expect(canvas.height).toBe(1200);
    expect(uniformValues(gl, "u_octaves")).toEqual([5]);
    renderer.dispose();
  });

  it("falls back to CSS gradient with no WebGL or failed shader setup", () => {
    const none = setup({ canvasFactory: () => null });
    expect(none.renderer.getMode()).toBe("css");
    expect(none.renderer.hasWebGL()).toBe(false);
    expect(none.canvas.contextCalls.map((call) => call.type)).toEqual([
      "webgl2",
      "webgl",
    ]);
    expect(none.renderer.render(1)).toBe(false);
    expect(none.renderer.getCssGradient()).toContain("linear-gradient(");
    expect(none.renderer.getCssGradient()).toContain("radial-gradient(");
    const drawCalls: number[] = [];
    const ok = none.renderer.captureFrame(
      {
        drawImage: () => {
          drawCalls.push(1);
        },
      } as unknown as CanvasRenderingContext2D,
      1,
      108,
      192,
    );
    expect(ok).toBe(false);
    expect(drawCalls).toHaveLength(0);
    none.renderer.dispose();

    const gl = new FakeGL();
    const fallback = setup({
      width: 100,
      height: 200,
      dpr: 1,
      canvasFactory: (type) => (type === "webgl2" ? null : gl),
    });
    expect(fallback.renderer.getMode()).toBe("animated");
    expect(fallback.canvas.contextCalls.map((call) => call.type)).toEqual([
      "webgl2",
      "webgl",
    ]);
    expect(fallback.renderer.render(0.5)).toBe(true);
    expect(fallback.canvas.listenerCount("webglcontextlost")).toBe(1);
    fallback.renderer.dispose();

    const vertexFailGL = new FakeGL();
    vertexFailGL.compileStatus = false;
    const vertexFail = setup({
      canvasFactory: () => vertexFailGL,
      autoStart: false,
    });
    expect(vertexFail.renderer.getMode()).toBe("css");
    expect(vertexFailGL.deletedShaders).toBe(1);
    expect(vertexFailGL.deletedPrograms).toBe(0);
    expect(vertexFailGL.drawArraysCalls).toHaveLength(0);
    vertexFail.renderer.dispose();

    const fragmentFailGL = new FakeGL();
    fragmentFailGL.failCompileType = fragmentFailGL.FRAGMENT_SHADER;
    const fragmentFail = setup({
      canvasFactory: () => fragmentFailGL,
      autoStart: false,
    });
    expect(fragmentFail.renderer.getMode()).toBe("css");
    expect(fragmentFailGL.deletedShaders).toBe(2);
    expect(fragmentFailGL.deletedPrograms).toBe(0);
    expect(fragmentFail.renderer.render(1)).toBe(false);
    fragmentFail.renderer.dispose();

    const linkFailGL = new FakeGL();
    linkFailGL.linkStatus = false;
    const linkFail = setup({
      canvasFactory: () => linkFailGL,
      autoStart: false,
    });
    expect(linkFail.renderer.getMode()).toBe("css");
    expect(linkFailGL.deletedPrograms).toBe(1);
    expect(linkFailGL.deletedShaders).toBe(2);
    expect(linkFailGL.drawArraysCalls).toHaveLength(0);
    linkFail.renderer.dispose();
  });

  it("degrades to CSS gradient and cancels the loop on context loss", () => {
    const scheduler = createScheduler();
    const { gl, canvas, renderer } = setup({
      autoStart: true,
      scheduler,
    });
    expect(renderer.getMode()).toBe("animated");
    expect(canvas.listenerCount("webglcontextlost")).toBe(1);
    expect(scheduler.pendingCount()).toBe(1);

    canvas.dispatch("webglcontextlost");
    expect(renderer.getMode()).toBe("css");
    expect(renderer.hasWebGL()).toBe(false);
    expect(scheduler.pendingCount()).toBe(0);
    expect(renderer.render(1)).toBe(false);
    expect(renderer.getCssGradient()).toContain("linear-gradient(");
    renderer.resume();
    expect(scheduler.pendingCount()).toBe(0);

    renderer.dispose();
    expect(canvas.listenerCount("webglcontextlost")).toBe(0);
    expect(gl.deletedPrograms).toBe(1);
    expect(gl.loseContextCalls).toBe(1);
  });
});

describe("BackgroundRenderer frame loop and capture", () => {
  it("animates with accumulated time, pauses and resumes without a time jump", () => {
    const scheduler = createScheduler();
    const { gl, renderer, canvas } = setup({
      width: 200,
      height: 400,
      dpr: 1,
      autoStart: true,
      scheduler,
    });
    expect(scheduler.pendingCount()).toBe(1);

    expect(scheduler.step(0)).toBe(true);
    expect(gl.drawArraysCalls).toHaveLength(1);
    expect(uniformValues(gl, "u_time")).toEqual([0]);
    expect(scheduler.pendingCount()).toBe(1);

    expect(scheduler.step(100)).toBe(true);
    expect(gl.drawArraysCalls).toHaveLength(2);
    expect(uniformValues(gl, "u_time")[0]).toBeCloseTo(0.1, 6);

    renderer.pause();
    expect(renderer.isPaused()).toBe(true);
    expect(scheduler.pendingCount()).toBe(0);
    expect(scheduler.step(150)).toBe(false);
    expect(gl.drawArraysCalls).toHaveLength(2);

    renderer.resume();
    expect(renderer.isPaused()).toBe(false);
    expect(scheduler.pendingCount()).toBe(1);
    expect(scheduler.step(5000)).toBe(true);
    expect(gl.drawArraysCalls).toHaveLength(3);
    expect(uniformValues(gl, "u_time")[0]).toBeCloseTo(0.1, 6);

    expect(scheduler.step(5040)).toBe(true);
    expect(gl.drawArraysCalls).toHaveLength(4);
    expect(uniformValues(gl, "u_time")[0]).toBeCloseTo(0.14, 6);

    renderer.dispose();
    expect(scheduler.pendingCount()).toBe(0);
    expect(scheduler.step(6000)).toBe(false);
    expect(gl.drawArraysCalls).toHaveLength(4);
    renderer.pause();
    expect(renderer.isDisposed()).toBe(true);
    expect(canvas.contextCalls).toHaveLength(1);
  });

  it("does not auto-start when autoStart is false but resume starts the loop", () => {
    const scheduler = createScheduler();
    const { gl, renderer } = setup({ autoStart: false, scheduler });
    expect(scheduler.pendingCount()).toBe(0);
    expect(gl.drawArraysCalls).toHaveLength(0);
    renderer.resume();
    expect(scheduler.pendingCount()).toBe(1);
    expect(scheduler.step(0)).toBe(true);
    expect(gl.drawArraysCalls).toHaveLength(1);
    renderer.dispose();
  });

  it("captures a frame synchronously with drawImage in one call", () => {
    const { gl, canvas, renderer } = setup({ autoStart: false });
    const drawCalls: Array<{ image: unknown; args: number[] }> = [];
    const ctx = {
      drawImage: (image: unknown, ...args: number[]) => {
        drawCalls.push({ image, args });
      },
    };
    const ok = renderer.captureFrame(
      ctx as unknown as CanvasRenderingContext2D,
      1.25,
      1080,
      1920,
    );
    expect(ok).toBe(true);
    expect(gl.drawArraysCalls).toHaveLength(1);
    expect(uniformValues(gl, "u_time")).toEqual([1.25]);
    expect(drawCalls).toHaveLength(1);
    expect(drawCalls[0]?.image).toBe(canvas);
    expect(drawCalls[0]?.args).toEqual([0, 0, 1080, 1920]);
    renderer.dispose();
    expect(
      renderer.captureFrame(
        ctx as unknown as CanvasRenderingContext2D,
        1,
        1080,
        1920,
      ),
    ).toBe(false);
    expect(drawCalls).toHaveLength(1);
  });
});
