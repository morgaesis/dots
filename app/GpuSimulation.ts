import { fitScale } from "./Framing";
import { edgePoint } from "./Tesseract";
import { compileIndexFormula } from "./RelationshipRules";

export type GpuTopology = "random" | "ring" | "cliques" | "formula" | "tesseract";
export type InteractionTool = "hole" | "add" | "remove" | "orbit";

export type SimulationPerformance = {
  fps: number;
  frameMilliseconds: number;
  updatesPerSecond: number;
  dots: number;
  dimensions: 2 | 3 | 4;
  renderWidth: number;
  renderHeight: number;
  pixelRatio: number;
  textureSize: number;
  estimatedBufferMegabytes: number;
  renderer: string;
  cameraYaw: number;
  cameraPitch: number;
};

export type GpuConfig = {
  count: number;
  dimensions: 2 | 3 | 4;
  contraction: number;
  friendStep: number;
  enemyStep: number;
  rewireChance: number;
  pointSize: number;
  speed: number;
  trail: number;
  topology: GpuTopology;
  friendRule: string;
  enemyRule: string;
  churnRate: number;
  ecology: boolean;
  color: [number, number, number];
  background: [number, number, number];
};

const MAX_REPULSIVE_FIELDS = 8;

const UPDATE_VERTEX_SHADER = `#version 300 es
const vec2 corners[3] = vec2[3](
  vec2(-1.0, -1.0),
  vec2(3.0, -1.0),
  vec2(-1.0, 3.0)
);

void main() {
  gl_Position = vec4(corners[gl_VertexID], 0.0, 1.0);
}`;

const UPDATE_FRAGMENT_SHADER = `#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;

uniform sampler2D u_positions;
uniform usampler2D u_friends;
uniform usampler2D u_enemies;
uniform int u_count;
uniform int u_textureSize;
uniform float u_contraction;
uniform float u_friendStep;
uniform float u_enemyStep;
uniform int u_dimensions;
uniform int u_ecology;
uniform vec3 u_brush;
uniform int u_brushMode;
uniform vec4 u_repulsiveFields[8];
uniform int u_repulsiveFieldCount;
uniform float u_repulsiveStepScale;
uniform float u_simulationStep;
uniform vec2 u_viewRotation;
uniform vec2 u_fourthRotation;

layout(location = 0) out vec4 nextPosition;

ivec2 coordinateFor(uint index) {
  uint size = uint(u_textureSize);
  return ivec2(int(index % size), int(index / size));
}

float hash(float value) {
  return fract(sin(value * 12.9898 + 78.233) * 43758.5453);
}

vec2 rotatePair(vec2 value, float angle) {
  float sine = sin(angle);
  float cosine = cos(angle);
  return mat2(cosine, -sine, sine, cosine) * value;
}

vec4 projectForView(vec4 value) {
  if (u_dimensions >= 4) {
    value.xw = rotatePair(value.xw, u_fourthRotation.x);
    value.yw = rotatePair(value.yw, u_fourthRotation.y);
    value.xyz *= 2.8 / (3.8 - value.w);
  }
  if (u_dimensions >= 3) {
    value.xz = rotatePair(value.xz, u_viewRotation.x);
    value.yz = rotatePair(value.yz, u_viewRotation.y);
    value.xy *= 3.2 / (4.2 - value.z);
  }
  return value;
}

vec4 screenForceToWorld(vec2 force) {
  vec4 value = vec4(force, 0.0, 0.0);
  if (u_dimensions >= 3) {
    value.yz = rotatePair(value.yz, -u_viewRotation.y);
    value.xz = rotatePair(value.xz, -u_viewRotation.x);
  }
  if (u_dimensions >= 4) {
    value.yw = rotatePair(value.yw, -u_fourthRotation.y);
    value.xw = rotatePair(value.xw, -u_fourthRotation.x);
  }
  return value;
}

void main() {
  ivec2 coordinate = ivec2(gl_FragCoord.xy);
  int index = coordinate.y * u_textureSize + coordinate.x;
  if (index >= u_count) {
    nextPosition = vec4(0.0);
    return;
  }

  vec4 position = texelFetch(u_positions, coordinate, 0);
  if (u_ecology == 1 && position.w < 0.5) {
    nextPosition = position;
    return;
  }
  if (u_brushMode == 2 && distance(projectForView(position).xy, u_brush.xy) < u_brush.z) {
    nextPosition = vec4(40.0, 40.0, 0.0, 0.0);
    return;
  }
  if (abs(position.x) > 20.0 || abs(position.y) > 20.0) {
    nextPosition = position;
    return;
  }
  uint friendIndex = texelFetch(u_friends, coordinate, 0).r;
  uint enemyIndex = texelFetch(u_enemies, coordinate, 0).r;
  vec4 friendPosition = texelFetch(u_positions, coordinateFor(friendIndex), 0);
  vec4 enemyPosition = texelFetch(u_positions, coordinateFor(enemyIndex), 0);
  if (u_ecology == 1 && friendPosition.w < 0.5) friendPosition = position;
  if (u_ecology == 1 && enemyPosition.w < 0.5) enemyPosition = position;
  vec4 friendDelta = friendPosition - position;
  vec4 enemyDelta = enemyPosition - position;

  vec4 dimensionMask = vec4(
    1.0,
    1.0,
    u_dimensions >= 3 ? 1.0 : 0.0,
    u_dimensions >= 4 ? 1.0 : 0.0
  );
  friendDelta *= dimensionMask;
  enemyDelta *= dimensionMask;

  float friendDistance = 0.01 + length(friendDelta);
  float enemyDistance = 0.01 + length(enemyDelta);
  vec4 simulatedPosition = dimensionMask * (
    u_contraction * position +
    u_friendStep * friendDelta / friendDistance -
    u_enemyStep * enemyDelta / enemyDistance
  );
  vec4 socialPosition = mix(position, simulatedPosition, u_simulationStep);

  vec2 repulsiveForce = vec2(0.0);
  vec2 projectedPosition = u_repulsiveFieldCount > 0 ? projectForView(position).xy : vec2(0.0);
  for (int fieldIndex = 0; fieldIndex < 8; fieldIndex += 1) {
    if (fieldIndex >= u_repulsiveFieldCount) break;
    vec4 field = u_repulsiveFields[fieldIndex];
    vec2 away = projectedPosition - field.xy;
    float fieldDistance = length(away);
    if (fieldDistance >= field.z) continue;
    if (fieldDistance < 0.0001) {
      float angle = hash(float(index) + float(fieldIndex) * 17.0) * 6.2831853;
      away = vec2(cos(angle), sin(angle));
    }
    float falloff = 1.0 - smoothstep(0.0, field.z, fieldDistance);
    repulsiveForce += normalize(away) * field.w * falloff * falloff;
  }
  if (u_repulsiveFieldCount > 0) socialPosition += screenForceToWorld(repulsiveForce * u_repulsiveStepScale);

  if (u_ecology == 1) {
    nextPosition = vec4(socialPosition.xy, position.z, position.w);
  } else {
    nextPosition = socialPosition;
  }

}`;

const DRAW_VERTEX_SHADER = `#version 300 es
precision highp float;
precision highp int;

uniform sampler2D u_positions;
uniform int u_textureSize;
uniform vec2 u_viewScale;
uniform float u_pointSize;
uniform float u_pulse;
uniform int u_dimensions;
uniform int u_ecology;
uniform vec2 u_viewRotation;
uniform vec2 u_fourthRotation;

out float v_energy;
out float v_depth;
out float v_fourth;

vec2 rotatePair(vec2 value, float angle) {
  float sine = sin(angle);
  float cosine = cos(angle);
  return mat2(cosine, -sine, sine, cosine) * value;
}

void main() {
  int x = gl_VertexID % u_textureSize;
  int y = gl_VertexID / u_textureSize;
  vec4 position = texelFetch(u_positions, ivec2(x, y), 0);
  v_energy = u_ecology == 1 ? position.w : 1.0;
  v_depth = 1.0;
  v_fourth = 0.5;

  if (u_ecology == 1 && position.w < 0.5) {
    gl_Position = vec4(2.0, 2.0, 1.0, 1.0);
    gl_PointSize = 0.0;
    return;
  }

  float perspectiveScale = 1.0;

  if (u_dimensions >= 4) {
    float originalW = position.w;
    position.xw = rotatePair(position.xw, u_fourthRotation.x);
    position.yw = rotatePair(position.yw, u_fourthRotation.y);
    v_fourth = u_pulse >= 0.0 ? clamp(0.5 + originalW * 0.5, 0.0, 1.0)
                              : clamp(0.5 + position.w * 0.28, 0.0, 1.0);
    float fourDimensionalPerspective = 2.8 / (3.8 - position.w);
    position.xyz *= fourDimensionalPerspective;
    perspectiveScale *= fourDimensionalPerspective;
  }

  if (u_dimensions >= 3) {
    position.xz = rotatePair(position.xz, u_viewRotation.x);
    position.yz = rotatePair(position.yz, u_viewRotation.y);
    v_depth = clamp(0.5 + position.z * 0.22, 0.0, 1.0);
    float threeDimensionalPerspective = 3.2 / (4.2 - position.z);
    position.xy *= threeDimensionalPerspective;
    perspectiveScale *= threeDimensionalPerspective;
  }

  gl_Position = vec4(
    position.xy * u_viewScale,
    u_dimensions >= 3 ? mix(0.82, -0.82, v_depth) : 0.0,
    1.0
  );
  gl_PointSize = u_pointSize * (
    u_ecology == 1 ? clamp(sqrt(max(position.w, 1.0)), 1.0, 4.0) : 1.0
  ) * (u_dimensions >= 4 ? 1.45 : 1.0) * (u_dimensions >= 3
    ? clamp(perspectiveScale, 0.52, 2.1) * mix(0.72, 1.42, v_depth)
    : 1.0);
  if (u_pulse >= 0.0) {
    float phase = float(gl_VertexID / 32) / 128.0;
    float wave = fract(phase - u_pulse * 0.18 + float(gl_VertexID % 4) * 0.25);
    gl_PointSize *= 1.0 + 1.8 * pow(wave, 14.0);
  }
}`;

const DRAW_FRAGMENT_SHADER = `#version 300 es
precision highp float;
precision highp int;

uniform vec3 u_color;
uniform vec3 u_background;
uniform int u_ecology;
uniform int u_dimensions;
in float v_energy;
in float v_depth;
in float v_fourth;
out vec4 outputColor;

void main() {
  vec2 centered = gl_PointCoord - vec2(0.5);
  if (dot(centered, centered) > 0.25) discard;
  if (u_dimensions >= 4 && v_fourth < 0.5 && dot(centered, centered) < 0.075) discard;
  float energyShade = u_ecology == 1 ? mix(0.45, 1.35, clamp(v_energy / 8.0, 0.0, 1.0)) : 1.0;
  float visibility = u_dimensions >= 3 ? mix(0.40, 1.0, v_depth) : 1.0;
  float depthLight = u_dimensions >= 3 ? mix(0.62, 1.16, v_depth) : 1.0;
  vec3 depthColor = u_color * energyShade * depthLight;
  if (u_dimensions >= 4) {
    vec3 fourthColor = mix(vec3(0.22, 0.78, 1.0), vec3(1.0, 0.43, 0.22), v_fourth);
    depthColor = mix(depthColor, fourthColor * energyShade * depthLight, 0.88);
  }
  outputColor = vec4(mix(u_background, depthColor, visibility), 1.0);
}`;

const FADE_VERTEX_SHADER = `#version 300 es
const vec2 corners[3] = vec2[3](
  vec2(-1.0, -1.0),
  vec2(3.0, -1.0),
  vec2(-1.0, 3.0)
);

void main() {
  gl_Position = vec4(corners[gl_VertexID], 0.0, 1.0);
}`;

const FADE_FRAGMENT_SHADER = `#version 300 es
precision highp float;

uniform vec3 u_background;
uniform float u_alpha;
out vec4 outputColor;

void main() {
  outputColor = vec4(u_background, u_alpha);
}`;

export class GpuSimulation {
  readonly maximumCount: number;

  private readonly gl: WebGL2RenderingContext;
  private readonly updateProgram: WebGLProgram;
  private readonly drawProgram: WebGLProgram;
  private readonly fadeProgram: WebGLProgram;
  private readonly framebuffer: WebGLFramebuffer;
  private readonly renderFramebuffer: WebGLFramebuffer;
  private readonly renderTexture: WebGLTexture;
  private readonly depthBuffer: WebGLRenderbuffer;
  private readonly vertexArray: WebGLVertexArrayObject;
  private readonly positionTextures: [WebGLTexture, WebGLTexture];
  private readonly friendTexture: WebGLTexture;
  private readonly enemyTexture: WebGLTexture;
  private friends = new Uint32Array(0);
  private enemies = new Uint32Array(0);
  private ecologyMasses = new Uint32Array(0);
  private ecologyAges = new Float32Array(0);
  private inactiveEcologyNodes: number[] = [];
  private ecologyCarry = 0;
  private ecologyAtomicUnits = 0;
  private textureSize = 1;
  private capacity = 1;
  private activeTexture = 0;
  private count = 0;
  private width = 1;
  private height = 1;
  private pixelRatio = 1;
  private firstFrame = true;
  private pendingBrush: { x: number; y: number; radius: number; mode: 2 } | null = null;
  private repulsiveFields: Array<{
    x: number;
    y: number;
    radius: number;
    strength: number;
    expiresAt: number;
  }> = [];
  private friendFormula: ReturnType<typeof compileIndexFormula> | null = null;
  private enemyFormula: ReturnType<typeof compileIndexFormula> | null = null;
  private churnCarry = 0;
  private iterationCarry = 0;
  private previousFrameTime = performance.now();
  private cameraYaw = 0;
  private cameraPitch = 0;
  private cameraFourthYaw = 0;
  private cameraFourthPitch = 0;
  private pulseTime = 0;
  private fold = 0;
  private readonly maxPointSize: number;
  private sampleBuffer: WebGLBuffer | null = null;
  private sampleFence: WebGLSync | null = null;
  private sample = new Float32Array(0);
  private nextSample = 0;
  private targetScale = 0.8;
  viewScale = 0.8;
  private ecologyCenter: [number, number] = [0, 0];
  private performanceElapsed = 0;
  private performanceFrames = 0;
  private performanceUpdates = 0;
  private performanceSnapshot: SimulationPerformance;
  private readonly renderer: string;

  static create(canvas: HTMLCanvasElement, config: GpuConfig): GpuSimulation | null {
    const probe = document.createElement("canvas").getContext("webgl2");
    if (!probe || !probe.getExtension("EXT_color_buffer_float")) return null;

    const gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      depth: true,
      preserveDrawingBuffer: false,
      powerPreference: "high-performance",
      premultipliedAlpha: false,
    });
    if (!gl || !gl.getExtension("EXT_color_buffer_float")) return null;

    try {
      return new GpuSimulation(gl, config);
    } catch (error) {
      console.error("GPU simulation initialization failed", error);
      return null;
    }
  }

  private constructor(gl: WebGL2RenderingContext, config: GpuConfig) {
    this.gl = gl;
    this.maxPointSize = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)[1];
    const maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    this.maximumCount = Math.min(1_000_000, maxTextureSize * maxTextureSize);
    this.updateProgram = createProgram(gl, UPDATE_VERTEX_SHADER, UPDATE_FRAGMENT_SHADER);
    this.drawProgram = createProgram(gl, DRAW_VERTEX_SHADER, DRAW_FRAGMENT_SHADER);
    this.fadeProgram = createProgram(gl, FADE_VERTEX_SHADER, FADE_FRAGMENT_SHADER);

    const framebuffer = gl.createFramebuffer();
    const renderFramebuffer = gl.createFramebuffer();
    const renderTexture = gl.createTexture();
    const depthBuffer = gl.createRenderbuffer();
    const vertexArray = gl.createVertexArray();
    const positionA = gl.createTexture();
    const positionB = gl.createTexture();
    const friendTexture = gl.createTexture();
    const enemyTexture = gl.createTexture();
    if (
      !framebuffer ||
      !renderFramebuffer ||
      !renderTexture ||
      !depthBuffer ||
      !vertexArray ||
      !positionA ||
      !positionB ||
      !friendTexture ||
      !enemyTexture
    ) {
      throw new Error("WebGL resource allocation failed");
    }

    this.framebuffer = framebuffer;
    this.renderFramebuffer = renderFramebuffer;
    this.renderTexture = renderTexture;
    this.depthBuffer = depthBuffer;
    this.vertexArray = vertexArray;
    this.positionTextures = [positionA, positionB];
    this.friendTexture = friendTexture;
    this.enemyTexture = enemyTexture;
    const rendererInformation = gl.getExtension("WEBGL_debug_renderer_info");
    this.renderer = String(
      gl.getParameter(
        rendererInformation?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER,
      ) ?? "WebGL2",
    );
    this.performanceSnapshot = this.makePerformanceSnapshot(config, 0, 0, 0);
    gl.bindVertexArray(vertexArray);
    this.reset(config);
  }

  reset(config: GpuConfig) {
    const gl = this.gl;
    this.pulseTime = this.fold = this.nextSample = 0;
    gl.deleteSync(this.sampleFence);
    this.sampleFence = null;
    this.viewScale = this.targetScale = config.topology === "tesseract" ? 0.46 : 0.8;
    this.count = Math.min(config.count, this.maximumCount);
    const headroom = Math.max(512, Math.ceil(this.count * 0.1));
    const reservedCount = Math.min(this.maximumCount, this.count + headroom);
    this.textureSize = Math.ceil(Math.sqrt(reservedCount));
    this.capacity = Math.min(this.maximumCount, this.textureSize * this.textureSize);
    this.activeTexture = 0;
    this.firstFrame = true;
    this.pendingBrush = null;
    this.repulsiveFields = [];
    this.churnCarry = 0;
    this.iterationCarry = 0;
    this.ecologyCarry = 0;
    this.inactiveEcologyNodes = [];
    this.ecologyAtomicUnits = config.ecology ? this.count : 0;
    this.ecologyCenter = [0, 0];
    this.performanceElapsed = 0;
    this.performanceFrames = 0;
    this.performanceUpdates = 0;
    this.previousFrameTime = performance.now();
    this.friendFormula =
      config.topology === "formula" ? compileIndexFormula(config.friendRule) : null;
    this.enemyFormula =
      config.topology === "formula" ? compileIndexFormula(config.enemyRule) : null;

    const positions = new Float32Array(this.textureSize * this.textureSize * 4);
    const friends = new Uint32Array(this.textureSize * this.textureSize);
    const enemies = new Uint32Array(this.textureSize * this.textureSize);

    for (let index = 0; index < this.count; index += 1) {
      const offset = index * 4;
      if (config.topology === "tesseract") {
        const samples = Math.ceil((this.count - index % 32) / 32);
        positions.set(edgePoint(index % 32, Math.floor(index / 32) / Math.max(1, samples - 1)), offset);
      } else if (config.topology === "ring") {
        const angle = (index / this.count) * Math.PI * 2;
        positions[offset] = Math.cos(angle);
        positions[offset + 1] = Math.sin(angle);
      } else {
        positions[offset] = Math.random() * 2 - 1;
        positions[offset + 1] = Math.random() * 2 - 1;
        if (config.dimensions >= 3) positions[offset + 2] = Math.random() * 2 - 1;
        if (config.dimensions >= 4) positions[offset + 3] = Math.random() * 2 - 1;
      }
      if (config.ecology) positions[offset + 3] = 1;
      friends[index] = this.pickFriend(index, config);
      enemies[index] = this.pickEnemy(index, config);
    }

    this.friends = friends;
    this.enemies = enemies;
    this.ecologyMasses = new Uint32Array(this.textureSize * this.textureSize);
    this.ecologyAges = new Float32Array(this.textureSize * this.textureSize);
    if (config.ecology) this.ecologyMasses.fill(1, 0, this.count);

    uploadFloatTexture(gl, this.positionTextures[0], this.textureSize, positions);
    uploadFloatTexture(
      gl,
      this.positionTextures[1],
      this.textureSize,
      new Float32Array(this.textureSize * this.textureSize * 4),
    );
    uploadIndexTexture(gl, this.friendTexture, this.textureSize, friends);
    uploadIndexTexture(gl, this.enemyTexture, this.textureSize, enemies);
  }

  resize(width: number, height: number, pixelRatio: number, background: GpuConfig["background"]) {
    this.width = Math.max(1, Math.round(width * pixelRatio));
    this.height = Math.max(1, Math.round(height * pixelRatio));
    this.pixelRatio = pixelRatio;
    this.gl.canvas.width = this.width;
    this.gl.canvas.height = this.height;
    configureTexture(this.gl, this.renderTexture);
    this.gl.texImage2D(
      this.gl.TEXTURE_2D,
      0,
      this.gl.RGBA8,
      this.width,
      this.height,
      0,
      this.gl.RGBA,
      this.gl.UNSIGNED_BYTE,
      null,
    );
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, this.renderFramebuffer);
    this.gl.framebufferTexture2D(
      this.gl.FRAMEBUFFER,
      this.gl.COLOR_ATTACHMENT0,
      this.gl.TEXTURE_2D,
      this.renderTexture,
      0,
    );
    this.gl.bindRenderbuffer(this.gl.RENDERBUFFER, this.depthBuffer);
    this.gl.renderbufferStorage(
      this.gl.RENDERBUFFER,
      this.gl.DEPTH_COMPONENT16,
      this.width,
      this.height,
    );
    this.gl.framebufferRenderbuffer(
      this.gl.FRAMEBUFFER,
      this.gl.DEPTH_ATTACHMENT,
      this.gl.RENDERBUFFER,
      this.depthBuffer,
    );
    this.gl.viewport(0, 0, this.width, this.height);
    this.clear(background);
    this.firstFrame = true;
  }

  frame(config: GpuConfig, running: boolean) {
    const frameTime = performance.now();
    const rawElapsedMilliseconds = Math.max(0.01, frameTime - this.previousFrameTime);
    const elapsedSeconds = Math.min(0.1, rawElapsedMilliseconds / 1000);
    this.previousFrameTime = frameTime;
    const folding = config.topology === "tesseract" && config.dimensions === 4;
    if (running && folding) this.pulseTime += elapsedSeconds * config.speed;
    this.fold = folding ? this.pulseTime * 0.48 : 0;
    this.repulsiveFields = this.repulsiveFields.filter(
      (field) => field.expiresAt > frameTime,
    );
    let iterations = 0;
    const fixedEdges = folding && config.friendStep === 0 && config.enemyStep === 0 && config.contraction === 1;
    if (running && !fixedEdges) {
      this.iterationCarry += config.speed;
      iterations = Math.floor(this.iterationCarry);
      this.iterationCarry -= iterations;
    }
    const simulationIterations = iterations;
    if (this.pendingBrush || this.repulsiveFields.length > 0) {
      iterations = Math.max(1, iterations);
    }
    const repulsiveStepScale = this.repulsiveFields.length > 0
      ? Math.min(4, elapsedSeconds * 60) / iterations
      : 0;
    for (let iteration = 0; iteration < iterations; iteration += 1) {
      this.step(config, repulsiveStepScale, iteration < simulationIterations);
    }
    if (running && config.churnRate > 0) {
      this.churnCarry += config.churnRate * elapsedSeconds;
    } else if (config.churnRate === 0) {
      this.churnCarry = 0;
    }
    if (running && config.ecology) this.updateEcology(config, elapsedSeconds);
    if (running && config.churnRate > 0 && !config.ecology) {
      const churnEvents = Math.min(120, Math.floor(this.churnCarry));
      this.churnCarry -= churnEvents;
      for (let event = 0; event < churnEvents; event += 1) {
        this.respawn(Math.floor(Math.random() * this.count), undefined, undefined, config);
      }
    }
    this.updateFraming(config, frameTime, elapsedSeconds);
    this.draw(config);

    this.performanceElapsed += rawElapsedMilliseconds;
    this.performanceFrames += 1;
    this.performanceUpdates += simulationIterations;
    if (this.performanceElapsed >= 500) {
      const seconds = this.performanceElapsed / 1000;
      this.performanceSnapshot = this.makePerformanceSnapshot(
        config,
        this.performanceFrames / seconds,
        this.performanceElapsed / this.performanceFrames,
        this.performanceUpdates / seconds,
      );
      this.performanceElapsed = 0;
      this.performanceFrames = 0;
      this.performanceUpdates = 0;
    }
  }

  setEcology(enabled: boolean, config: GpuConfig) {
    const positions = this.readPositions();
    if (enabled) {
      this.ecologyMasses = new Uint32Array(this.textureSize * this.textureSize);
      this.ecologyAges = new Float32Array(this.textureSize * this.textureSize);
      this.ecologyMasses.fill(1, 0, this.count);
      this.inactiveEcologyNodes = [];
      for (let index = 0; index < this.count; index += 1) {
        positions[index * 4 + 2] = 0;
        positions[index * 4 + 3] = 1;
      }
    } else {
      this.explodeAllColonies(positions, config);
    }
    this.ecologyCarry = 0;
    this.ecologyAtomicUnits = enabled ? this.count : 0;
    this.writePositions(positions);
    this.firstFrame = true;
  }

  getEcologyStats() {
    return {
      atomicUnits: this.ecologyAtomicUnits,
      activeColonies: this.count - this.inactiveEcologyNodes.length,
      centerX: this.ecologyCenter[0],
      centerY: this.ecologyCenter[1],
    };
  }

  getPerformanceMetrics() {
    return this.performanceSnapshot;
  }

  setViewRotation(
    yaw: number,
    pitch: number,
    fourthYaw = this.cameraFourthYaw,
    fourthPitch = this.cameraFourthPitch,
  ) {
    this.cameraYaw = yaw;
    this.cameraPitch = pitch;
    this.cameraFourthYaw = fourthYaw;
    this.cameraFourthPitch = fourthPitch;
    this.firstFrame = true;
  }

  setDimensions(previous: GpuConfig["dimensions"], next: GpuConfig["dimensions"]) {
    if (next <= previous) {
      this.firstFrame = true;
      return;
    }
    const positions = this.readPositions();
    for (let index = 0; index < this.count; index += 1) {
      const offset = index * 4;
      if (previous < 3 && next >= 3) positions[offset + 2] = Math.random() * 2 - 1;
      if (previous < 4 && next >= 4) positions[offset + 3] = Math.random() * 2 - 1;
    }
    this.writePositions(positions);
    this.firstFrame = true;
  }

  setRelationships(config: GpuConfig) {
    this.friendFormula =
      config.topology === "formula" ? compileIndexFormula(config.friendRule) : null;
    this.enemyFormula =
      config.topology === "formula" ? compileIndexFormula(config.enemyRule) : null;
    for (let index = 0; index < this.count; index += 1) {
      this.friends[index] = this.pickFriend(index, config);
      this.enemies[index] = this.pickEnemy(index, config);
    }
    this.writeRelationships();
  }

  setPopulation(requestedCount: number, config: GpuConfig) {
    const nextCount = Math.max(2, Math.min(this.maximumCount, Math.round(requestedCount)));
    if (nextCount === this.count) return this.count;

    const previousCount = this.count;
    const previousPositions = this.readPositions();
    const previousMasses = this.ecologyMasses;
    const previousAges = this.ecologyAges;
    const growingBeyondCapacity = nextCount > this.capacity;
    const nextTextureSize = growingBeyondCapacity
      ? Math.ceil(Math.sqrt(Math.min(
          this.maximumCount,
          nextCount + Math.max(512, Math.ceil(nextCount * 0.1)),
        )))
      : this.textureSize;
    const nextCapacity = Math.min(this.maximumCount, nextTextureSize * nextTextureSize);
    const positions = growingBeyondCapacity
      ? new Float32Array(nextTextureSize * nextTextureSize * 4)
      : previousPositions;
    if (growingBeyondCapacity) positions.set(previousPositions.subarray(0, previousCount * 4));

    const nextFriends = new Uint32Array(nextTextureSize * nextTextureSize);
    const nextEnemies = new Uint32Array(nextTextureSize * nextTextureSize);
    nextFriends.set(this.friends.subarray(0, Math.min(previousCount, nextCount)));
    nextEnemies.set(this.enemies.subarray(0, Math.min(previousCount, nextCount)));

    const nextMasses = new Uint32Array(nextTextureSize * nextTextureSize);
    const nextAges = new Float32Array(nextTextureSize * nextTextureSize);
    if (config.ecology && nextCount >= previousCount) {
      nextMasses.set(previousMasses.subarray(0, previousCount));
      nextAges.set(previousAges.subarray(0, previousCount));
    }

    this.textureSize = nextTextureSize;
    this.capacity = nextCapacity;
    this.count = nextCount;
    this.friends = nextFriends;
    this.enemies = nextEnemies;
    this.ecologyMasses = nextMasses;
    this.ecologyAges = nextAges;
    this.friendFormula =
      config.topology === "formula" ? compileIndexFormula(config.friendRule) : null;
    this.enemyFormula =
      config.topology === "formula" ? compileIndexFormula(config.enemyRule) : null;

    if (config.ecology && nextCount < previousCount) {
      let target = 0;
      let remainingAtoms = nextCount;
      for (let source = 0; source < previousCount && remainingAtoms > 0; source += 1) {
        const sourceMass = previousMasses[source];
        if (sourceMass === 0) continue;
        const retainedMass = Math.min(sourceMass, remainingAtoms);
        const sourceOffset = source * 4;
        const targetOffset = target * 4;
        if (source !== target) {
          positions.copyWithin(targetOffset, sourceOffset, sourceOffset + 4);
        }
        positions[targetOffset + 3] = retainedMass;
        this.ecologyMasses[target] = retainedMass;
        this.ecologyAges[target] = previousAges[source];
        target += 1;
        remainingAtoms -= retainedMass;
      }
      this.inactiveEcologyNodes = [];
      for (let index = target; index < nextCount; index += 1) {
        const offset = index * 4;
        positions[offset] = 40;
        positions[offset + 1] = 40;
        positions[offset + 2] = 0;
        positions[offset + 3] = 0;
        this.inactiveEcologyNodes.push(index);
      }
      this.ecologyAtomicUnits = nextCount;
    } else {
      this.inactiveEcologyNodes = this.inactiveEcologyNodes.filter(
        (index) => index < nextCount,
      );
    }

    for (let index = previousCount; index < nextCount; index += 1) {
      const offset = index * 4;
      positions[offset] = Math.random() * 2 - 1;
      positions[offset + 1] = Math.random() * 2 - 1;
      positions[offset + 2] = config.dimensions >= 3 ? Math.random() * 2 - 1 : 0;
      positions[offset + 3] = config.ecology
        ? 1
        : config.dimensions >= 4
          ? Math.random() * 2 - 1
          : 0;
      if (config.ecology) {
        this.ecologyMasses[index] = 1;
        this.ecologyAtomicUnits += 1;
      }
    }

    for (let index = 0; index < nextCount; index += 1) {
      if (
        index >= previousCount ||
        (config.ecology && nextCount < previousCount) ||
        config.topology === "ring" ||
        config.topology === "formula" ||
        this.friends[index] >= nextCount ||
        this.enemies[index] >= nextCount
      ) {
        this.friends[index] = this.pickFriend(index, config);
        this.enemies[index] = this.pickEnemy(index, config);
      }
    }

    if (growingBeyondCapacity) {
      uploadFloatTexture(this.gl, this.positionTextures[0], this.textureSize, positions);
      uploadFloatTexture(
        this.gl,
        this.positionTextures[1],
        this.textureSize,
        new Float32Array(this.textureSize * this.textureSize * 4),
      );
      this.activeTexture = 0;
    } else {
      this.writePositions(positions);
    }
    uploadIndexTexture(this.gl, this.friendTexture, this.textureSize, this.friends);
    uploadIndexTexture(this.gl, this.enemyTexture, this.textureSize, this.enemies);
    this.firstFrame = true;
    return this.count;
  }

  interact(tool: InteractionTool, x: number, y: number, radius: number, config: GpuConfig) {
    if (tool === "orbit") return this.count;
    if (tool === "add") {
      const amount = Math.min(48, this.capacity - this.count);
      const worldPoint = this.screenPointToWorld(x, y, config.dimensions);
      for (let offset = 0; offset < amount; offset += 1) {
        const index = this.count;
        this.count += 1;
        const angle = Math.random() * Math.PI * 2;
        const distance = Math.random() * radius * 0.45;
        this.respawn(
          index,
          worldPoint[0] + Math.cos(angle) * distance,
          worldPoint[1] + Math.sin(angle) * distance,
          config,
          worldPoint[2],
          worldPoint[3],
        );
      }
      return this.count;
    }

    if (tool === "hole") {
      this.repulsiveFields.push({
        x,
        y,
        radius,
        strength: Math.min(0.075, 0.025 + radius * 0.07),
        expiresAt: performance.now() + 500,
      });
      this.repulsiveFields = this.repulsiveFields.slice(-MAX_REPULSIVE_FIELDS);
      return this.count;
    }

    if (config.ecology) {
      this.removeEcologyAt(x, y, radius, config);
      return this.count;
    }

    this.pendingBrush = { x, y, radius, mode: 2 };
    return this.count;
  }

  destroy() {
    const gl = this.gl;
    gl.deleteSync(this.sampleFence);
    gl.deleteBuffer(this.sampleBuffer);
    gl.deleteTexture(this.positionTextures[0]);
    gl.deleteTexture(this.positionTextures[1]);
    gl.deleteTexture(this.friendTexture);
    gl.deleteTexture(this.enemyTexture);
    gl.deleteTexture(this.renderTexture);
    gl.deleteRenderbuffer(this.depthBuffer);
    gl.deleteFramebuffer(this.framebuffer);
    gl.deleteFramebuffer(this.renderFramebuffer);
    gl.deleteVertexArray(this.vertexArray);
    gl.deleteProgram(this.updateProgram);
    gl.deleteProgram(this.drawProgram);
    gl.deleteProgram(this.fadeProgram);
  }

  private step(
    config: GpuConfig,
    repulsiveStepScale: number,
    simulationStep: boolean,
  ) {
    const gl = this.gl;
    const sourceTexture = this.positionTextures[this.activeTexture];
    const targetTexture = this.positionTextures[1 - this.activeTexture];

    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      targetTexture,
      0,
    );
    gl.viewport(0, 0, this.textureSize, this.textureSize);
    gl.useProgram(this.updateProgram);
    bindTexture(gl, this.updateProgram, "u_positions", sourceTexture, 0);
    bindTexture(gl, this.updateProgram, "u_friends", this.friendTexture, 1);
    bindTexture(gl, this.updateProgram, "u_enemies", this.enemyTexture, 2);
    uniform1i(gl, this.updateProgram, "u_count", this.count);
    uniform1i(gl, this.updateProgram, "u_textureSize", this.textureSize);
    uniform1f(gl, this.updateProgram, "u_contraction", config.contraction);
    uniform1f(gl, this.updateProgram, "u_friendStep", config.friendStep);
    uniform1f(gl, this.updateProgram, "u_enemyStep", config.enemyStep);
    uniform1i(gl, this.updateProgram, "u_dimensions", config.dimensions);
    uniform1i(gl, this.updateProgram, "u_ecology", config.ecology ? 1 : 0);
    uniform1f(gl, this.updateProgram, "u_repulsiveStepScale", repulsiveStepScale);
    uniform1f(gl, this.updateProgram, "u_simulationStep", simulationStep ? 1 : 0);
    uniform2f(gl, this.updateProgram, "u_viewRotation", [
      this.cameraYaw,
      this.cameraPitch,
    ]);
    uniform2f(gl, this.updateProgram, "u_fourthRotation", [
      this.cameraFourthYaw + this.fold,
      this.cameraFourthPitch,
    ]);
    const brush = this.pendingBrush;
    uniform3f(
      gl,
      this.updateProgram,
      "u_brush",
      brush ? [brush.x, brush.y, brush.radius] : [0, 0, 0],
    );
    uniform1i(gl, this.updateProgram, "u_brushMode", brush?.mode ?? 0);
    const repulsiveFields = new Float32Array(MAX_REPULSIVE_FIELDS * 4);
    const now = performance.now();
    for (let index = 0; index < this.repulsiveFields.length; index += 1) {
      const field = this.repulsiveFields[index];
      const fade = Math.min(1, Math.max(0, (field.expiresAt - now) / 160));
      repulsiveFields.set(
        [field.x, field.y, field.radius, field.strength * fade],
        index * 4,
      );
    }
    uniform4fv(gl, this.updateProgram, "u_repulsiveFields[0]", repulsiveFields);
    uniform1i(
      gl,
      this.updateProgram,
      "u_repulsiveFieldCount",
      this.repulsiveFields.length,
    );
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.activeTexture = 1 - this.activeTexture;
    this.pendingBrush = null;

    if (simulationStep && Math.random() < config.rewireChance) this.rewire();
  }

  private rewire() {
    const gl = this.gl;
    const batchSize = Math.min(256, Math.max(1, Math.ceil(this.count / 128)));
    let dancer = Math.floor(Math.random() * this.count);
    let remaining = batchSize;

    while (remaining > 0) {
      const x = dancer % this.textureSize;
      const y = Math.floor(dancer / this.textureSize);
      const width = Math.min(remaining, this.textureSize - x, this.count - dancer);
      const friends = new Uint32Array(width);
      const enemies = new Uint32Array(width);
      for (let offset = 0; offset < width; offset += 1) {
        friends[offset] = Math.floor(Math.random() * this.count);
        enemies[offset] = Math.floor(Math.random() * this.count);
        this.friends[dancer + offset] = friends[offset];
        this.enemies[dancer + offset] = enemies[offset];
      }

      gl.bindTexture(gl.TEXTURE_2D, this.friendTexture);
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        x,
        y,
        width,
        1,
        gl.RED_INTEGER,
        gl.UNSIGNED_INT,
        friends,
      );

      gl.bindTexture(gl.TEXTURE_2D, this.enemyTexture);
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        x,
        y,
        width,
        1,
        gl.RED_INTEGER,
        gl.UNSIGNED_INT,
        enemies,
      );

      remaining -= width;
      dancer = (dancer + width) % this.count;
    }
  }

  private pickFriend(index: number, config: GpuConfig) {
    const randomIndex = Math.floor(Math.random() * this.count);
    if (config.topology === "ring") return (index + 1) % this.count;
    if (config.topology === "cliques") {
      const cliqueStart = Math.floor(index / 12) * 12;
      const cliqueEnd = Math.min(cliqueStart + 12, this.count);
      return cliqueStart + Math.floor(Math.random() * (cliqueEnd - cliqueStart));
    }
    if (config.topology === "formula" && this.friendFormula) {
      return this.friendFormula(index, this.count, randomIndex);
    }
    return randomIndex;
  }

  private pickEnemy(index: number, config: GpuConfig) {
    const randomIndex = Math.floor(Math.random() * this.count);
    if (config.topology === "formula" && this.enemyFormula) {
      return this.enemyFormula(index, this.count, randomIndex);
    }
    return randomIndex;
  }

  private pickActiveIndex(fallback: number) {
    for (let retry = 0; retry < 24; retry += 1) {
      const candidate = Math.floor(Math.random() * this.count);
      if (this.ecologyMasses[candidate] > 0) return candidate;
    }
    for (let index = 0; index < this.count; index += 1) {
      if (this.ecologyMasses[index] > 0) return index;
    }
    return fallback;
  }

  private respawn(
    index: number,
    x: number | undefined,
    y: number | undefined,
    config: GpuConfig,
    z?: number,
    w?: number,
  ) {
    const gl = this.gl;
    const coordinateX = index % this.textureSize;
    const coordinateY = Math.floor(index / this.textureSize);
    const position = new Float32Array([
      x ?? Math.random() * 2 - 1,
      y ?? Math.random() * 2 - 1,
      config.ecology ? 0 : z ?? (config.dimensions >= 3 ? Math.random() * 2 - 1 : 0),
      config.ecology
        ? 1
        : w ?? (config.dimensions >= 4 ? Math.random() * 2 - 1 : 0),
    ]);

    for (const texture of this.positionTextures) {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        coordinateX,
        coordinateY,
        1,
        1,
        gl.RGBA,
        gl.FLOAT,
        position,
      );
    }

    const relationships: Array<[WebGLTexture, number]> = [
      [this.friendTexture, this.pickFriend(index, config)],
      [this.enemyTexture, this.pickEnemy(index, config)],
    ];
    for (const [relationshipIndex, [texture, relationship]] of relationships.entries()) {
      if (relationshipIndex === 0) this.friends[index] = relationship;
      else this.enemies[index] = relationship;
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        coordinateX,
        coordinateY,
        1,
        1,
        gl.RED_INTEGER,
        gl.UNSIGNED_INT,
        new Uint32Array([relationship]),
      );
    }
    if (config.ecology) {
      this.ecologyMasses[index] = 1;
      this.ecologyAges[index] = 0;
      this.ecologyAtomicUnits += 1;
    }
  }

  private screenPointToWorld(x: number, y: number, dimensions: GpuConfig["dimensions"]) {
    const fourDimensionalScale = dimensions >= 4 ? 2.8 / 3.8 : 1;
    const threeDimensionalScale = dimensions >= 3 ? 3.2 / 4.2 : 1;
    const point = [
      x / (fourDimensionalScale * threeDimensionalScale),
      y / (fourDimensionalScale * threeDimensionalScale),
      0,
      0,
    ];
    if (dimensions >= 3) {
      [point[1], point[2]] = rotatePairValues(
        point[1],
        point[2],
        -this.cameraPitch,
      );
      [point[0], point[2]] = rotatePairValues(
        point[0],
        point[2],
        -this.cameraYaw,
      );
    }
    if (dimensions >= 4) {
      [point[1], point[3]] = rotatePairValues(
        point[1],
        point[3],
        -this.cameraFourthPitch,
      );
      [point[0], point[3]] = rotatePairValues(
        point[0],
        point[3],
        -(this.cameraFourthYaw + this.fold),
      );
    }
    return point;
  }

  private updateEcology(config: GpuConfig, elapsedSeconds: number) {
    this.ecologyCarry += elapsedSeconds;
    const updateInterval = Math.min(1, 0.08 + this.count / 1_000_000);
    if (this.ecologyCarry < updateInterval) return;

    const elapsed = this.ecologyCarry;
    this.ecologyCarry = 0;
    const positions = this.readPositions();
    const samples = Math.min(
      4096,
      Math.max(64, Math.ceil(this.count * Math.min(0.25, elapsed * 0.75))),
    );

    for (let sample = 0; sample < samples; sample += 1) {
      const predator = Math.floor(Math.random() * this.count);
      const prey = this.friends[predator];
      if (
        predator === prey ||
        this.ecologyMasses[predator] === 0 ||
        this.ecologyMasses[prey] === 0 ||
        Math.random() > 0.35
      ) {
        continue;
      }
      const predatorOffset = predator * 4;
      const preyOffset = prey * 4;
      const distance = Math.hypot(
        positions[predatorOffset] - positions[preyOffset],
        positions[predatorOffset + 1] - positions[preyOffset + 1],
      );
      if (distance > 0.16) continue;

      this.ecologyMasses[predator] += this.ecologyMasses[prey];
      this.ecologyMasses[prey] = 0;
      this.ecologyAges[prey] = 0;
      this.inactiveEcologyNodes.push(prey);
      positions[predatorOffset + 3] = this.ecologyMasses[predator];
      positions[preyOffset] = 40;
      positions[preyOffset + 1] = 40;
      positions[preyOffset + 2] = 0;
      positions[preyOffset + 3] = 0;
    }

    let relationshipsChanged = false;
    for (let index = 0; index < this.count; index += 1) {
      const mass = this.ecologyMasses[index];
      if (mass === 0) continue;
      const offset = index * 4;
      this.ecologyAges[index] += elapsed * (0.7 + Math.min(12, mass) * 0.08);
      positions[offset + 2] = this.ecologyAges[index];
      positions[offset + 3] = mass;
      const lifetime = 4 + ((Math.imul(index + 1, 2654435761) >>> 0) % 300) / 100;
      if (mass > 1 && (mass >= 8 || this.ecologyAges[index] >= lifetime)) {
        this.burstColony(index, positions, config);
        relationshipsChanged = true;
      }
    }

    let totalMass = 0;
    let centerX = 0;
    let centerY = 0;
    for (let index = 0; index < this.count; index += 1) {
      const mass = this.ecologyMasses[index];
      if (mass === 0) continue;
      const offset = index * 4;
      totalMass += mass;
      centerX += positions[offset] * mass;
      centerY += positions[offset + 1] * mass;
      if (this.ecologyMasses[this.friends[index]] === 0) {
        this.friends[index] = this.pickActiveIndex(index);
        relationshipsChanged = true;
      }
      if (this.ecologyMasses[this.enemies[index]] === 0) {
        this.enemies[index] = this.pickActiveIndex(index);
        relationshipsChanged = true;
      }
    }

    if (totalMass > 0) {
      centerX /= totalMass;
      centerY /= totalMass;
      const distanceFromOrigin = Math.hypot(centerX, centerY);
      const correction = distanceFromOrigin > 0.04
        ? Math.min(0.45, elapsed * 1.8)
        : Math.min(0.08, elapsed * 0.25);
      for (let index = 0; index < this.count; index += 1) {
        if (this.ecologyMasses[index] === 0) continue;
        positions[index * 4] -= centerX * correction;
        positions[index * 4 + 1] -= centerY * correction;
      }
      this.ecologyCenter = [centerX * (1 - correction), centerY * (1 - correction)];
    }

    const churnEvents = Math.min(120, Math.floor(this.churnCarry));
    this.churnCarry -= churnEvents;
    if (this.churnEcology(churnEvents, config, positions)) {
      relationshipsChanged = true;
    }

    this.ecologyAtomicUnits = this.ecologyMasses.reduce(
      (total, mass) => total + mass,
      0,
    );

    this.writePositions(positions);
    if (relationshipsChanged) this.writeRelationships();
  }

  private churnEcology(
    events: number,
    config: GpuConfig,
    positions: Float32Array,
  ) {
    if (events === 0) return false;
    let changed = false;
    for (let event = 0; event < events; event += 1) {
      let source = Math.floor(Math.random() * this.count);
      for (let retry = 0; retry < 8 && this.ecologyMasses[source] === 0; retry += 1) {
        source = Math.floor(Math.random() * this.count);
      }
      const sourceMass = this.ecologyMasses[source];
      if (sourceMass === 0) continue;

      let target = source;
      if (sourceMass > 1) {
        const released = this.inactiveEcologyNodes.pop();
        if (released === undefined) continue;
        this.ecologyMasses[source] -= 1;
        positions[source * 4 + 3] = this.ecologyMasses[source];
        target = released;
        this.ecologyMasses[target] = 1;
      }

      const offset = target * 4;
      positions[offset] = Math.random() * 2 - 1;
      positions[offset + 1] = Math.random() * 2 - 1;
      positions[offset + 2] = 0;
      positions[offset + 3] = 1;
      this.ecologyAges[target] = 0;
      this.friends[target] = this.pickFriend(target, config);
      this.enemies[target] = this.pickEnemy(target, config);
      changed = true;
    }
    return changed;
  }

  private burstColony(index: number, positions: Float32Array, config: GpuConfig) {
    const mass = this.ecologyMasses[index];
    if (mass <= 1) return;
    const offset = index * 4;
    const originX = positions[offset];
    const originY = positions[offset + 1];
    this.ecologyMasses[index] = 1;
    this.ecologyAges[index] = 0;
    positions[offset + 2] = 0;
    positions[offset + 3] = 1;

    for (let constituent = 1; constituent < mass; constituent += 1) {
      const child = this.inactiveEcologyNodes.pop();
      if (child === undefined) break;
      const childOffset = child * 4;
      const angle = constituent * 2.399963229728653 + index * 0.017;
      const distance = 0.025 + Math.sqrt(constituent) * 0.018;
      positions[childOffset] = originX + Math.cos(angle) * distance;
      positions[childOffset + 1] = originY + Math.sin(angle) * distance;
      positions[childOffset + 2] = 0;
      positions[childOffset + 3] = 1;
      this.ecologyMasses[child] = 1;
      this.ecologyAges[child] = 0;
      this.friends[child] = this.pickFriend(child, config);
      this.enemies[child] = this.pickEnemy(child, config);
    }
  }

  private explodeAllColonies(positions: Float32Array, config: GpuConfig) {
    if (this.ecologyMasses.length === 0) {
      this.ecologyMasses = new Uint32Array(this.textureSize * this.textureSize);
      this.ecologyAges = new Float32Array(this.textureSize * this.textureSize);
      this.ecologyMasses.fill(1, 0, this.count);
    }

    for (let index = 0; index < this.count; index += 1) {
      if (this.ecologyMasses[index] > 1) this.burstColony(index, positions, config);
    }
    for (let index = 0; index < this.count; index += 1) {
      if (this.ecologyMasses[index] !== 0) continue;
      const offset = index * 4;
      positions[offset] = Math.random() * 2 - 1;
      positions[offset + 1] = Math.random() * 2 - 1;
      this.ecologyMasses[index] = 1;
      this.friends[index] = this.pickFriend(index, config);
      this.enemies[index] = this.pickEnemy(index, config);
    }
    for (let index = 0; index < this.count; index += 1) {
      const offset = index * 4;
      positions[offset + 2] = 0;
      positions[offset + 3] = 1;
      this.ecologyMasses[index] = 1;
      this.ecologyAges[index] = 0;
    }
    this.inactiveEcologyNodes = [];
    this.writeRelationships();
  }

  private removeEcologyAt(
    x: number,
    y: number,
    radius: number,
    config: GpuConfig,
  ) {
    const positions = this.readPositions();
    let relationshipsChanged = false;
    for (let index = 0; index < this.count; index += 1) {
      if (this.ecologyMasses[index] <= 1) continue;
      const offset = index * 4;
      if (Math.hypot(positions[offset] - x, positions[offset + 1] - y) >= radius) {
        continue;
      }
      this.burstColony(index, positions, config);
      relationshipsChanged = true;
    }

    for (let index = 0; index < this.count; index += 1) {
      if (this.ecologyMasses[index] !== 1) continue;
      const offset = index * 4;
      let deltaX = positions[offset] - x;
      let deltaY = positions[offset + 1] - y;
      let distance = Math.hypot(deltaX, deltaY);
      if (distance >= radius) continue;
      if (distance < 0.0001) {
        const angle = index * 2.399963229728653;
        deltaX = Math.cos(angle);
        deltaY = Math.sin(angle);
        distance = 1;
      }
      const targetDistance = radius + 0.025 + (index % 11) * 0.002;
      positions[offset] = x + (deltaX / distance) * targetDistance;
      positions[offset + 1] = y + (deltaY / distance) * targetDistance;
      positions[offset + 2] = 0;
      positions[offset + 3] = 1;
      this.ecologyAges[index] = 0;
    }

    this.writePositions(positions);
    if (relationshipsChanged) this.writeRelationships();
    this.firstFrame = true;
  }

  private readPositions() {
    const gl = this.gl;
    const positions = new Float32Array(this.textureSize * this.textureSize * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      this.positionTextures[this.activeTexture],
      0,
    );
    gl.readPixels(
      0,
      0,
      this.textureSize,
      this.textureSize,
      gl.RGBA,
      gl.FLOAT,
      positions,
    );
    return positions;
  }

  private writePositions(positions: Float32Array) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.positionTextures[this.activeTexture]);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      0,
      this.textureSize,
      this.textureSize,
      gl.RGBA,
      gl.FLOAT,
      positions,
    );
  }

  private writeRelationships() {
    const gl = this.gl;
    for (const [texture, relationships] of [
      [this.friendTexture, this.friends],
      [this.enemyTexture, this.enemies],
    ] as const) {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        0,
        0,
        this.textureSize,
        this.textureSize,
        gl.RED_INTEGER,
        gl.UNSIGNED_INT,
        relationships,
      );
    }
  }

  // A small asynchronous read avoids waiting for the GPU on each frame.
  private updateFraming(config: GpuConfig, now: number, elapsed: number) {
    const gl = this.gl;
    if (this.sampleFence) {
      const status = gl.clientWaitSync(this.sampleFence, 0, 0);
      if (status !== gl.TIMEOUT_EXPIRED) {
        gl.deleteSync(this.sampleFence);
        this.sampleFence = null;
        if (status !== gl.WAIT_FAILED) {
          gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.sampleBuffer);
          gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, this.sample);
          gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
          this.targetScale = fitScale(this.sample, 4, this.width, this.height, config.dimensions,
            this.cameraYaw, this.cameraPitch, this.cameraFourthYaw + this.fold, this.cameraFourthPitch);
        }
      }
    }
    const rate = this.targetScale < this.viewScale ? 9 : 3;
    this.viewScale += (this.targetScale - this.viewScale) * (1 - Math.exp(-rate * elapsed));
    if (this.sampleFence || now < this.nextSample) return;
    this.nextSample = now + (config.topology === "tesseract" ? 85 : 300);
    const width = Math.min(this.textureSize, this.count);
    const rows = Math.max(1, Math.min(Math.floor(this.count / width), Math.floor(4096 / width)));
    if (this.sample.length !== width * rows * 4) this.sample = new Float32Array(width * rows * 4);
    this.sampleBuffer ??= gl.createBuffer();
    if (!this.sampleBuffer) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D,
      this.positionTextures[this.activeTexture], 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.sampleBuffer);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, this.sample.byteLength, gl.STREAM_READ);
    gl.readPixels(0, 0, width, rows, gl.RGBA, gl.FLOAT, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    this.sampleFence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  }

  private draw(config: GpuConfig) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.renderFramebuffer);
    gl.viewport(0, 0, this.width, this.height);
    gl.disable(gl.DEPTH_TEST);

    if (config.trail <= 0 || this.firstFrame) {
      this.clear(config.background);
      this.firstFrame = false;
    } else {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(this.fadeProgram);
      uniform3f(gl, this.fadeProgram, "u_background", config.background);
      uniform1f(gl, this.fadeProgram, "u_alpha", 1 - config.trail);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    gl.disable(gl.BLEND);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.useProgram(this.drawProgram);
    bindTexture(
      gl,
      this.drawProgram,
      "u_positions",
      this.positionTextures[this.activeTexture],
      0,
    );
    uniform1i(gl, this.drawProgram, "u_textureSize", this.textureSize);
    uniform1i(gl, this.drawProgram, "u_dimensions", config.dimensions);
    uniform1f(gl, this.drawProgram, "u_pulse", config.topology === "tesseract" ? this.pulseTime : -1);
    uniform2f(gl, this.drawProgram, "u_viewRotation", [
      this.cameraYaw,
      this.cameraPitch,
    ]);
    uniform2f(gl, this.drawProgram, "u_fourthRotation", [
      this.cameraFourthYaw + this.fold,
      this.cameraFourthPitch,
    ]);
    const shortEdge = Math.min(this.width, this.height);
    uniform2f(gl, this.drawProgram, "u_viewScale", [
      (shortEdge / this.width) * this.viewScale,
      (shortEdge / this.height) * this.viewScale,
    ]);
    uniform1f(
      gl,
      this.drawProgram,
      "u_pointSize",
      Math.min(config.pointSize * 2 * this.pixelRatio, this.maxPointSize),
    );
    uniform3f(gl, this.drawProgram, "u_color", config.color);
    uniform3f(gl, this.drawProgram, "u_background", config.background);
    uniform1i(gl, this.drawProgram, "u_ecology", config.ecology ? 1 : 0);
    uniform1i(gl, this.drawProgram, "u_dimensions", config.dimensions);
    gl.drawArrays(gl.POINTS, 0, this.count);
    gl.disable(gl.DEPTH_TEST);

    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.renderFramebuffer);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    gl.blitFramebuffer(
      0,
      0,
      this.width,
      this.height,
      0,
      0,
      this.width,
      this.height,
      gl.COLOR_BUFFER_BIT,
      gl.NEAREST,
    );
  }

  private clear(background: GpuConfig["background"]) {
    const gl = this.gl;
    gl.clearColor(background[0], background[1], background[2], 1);
    gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  }

  private makePerformanceSnapshot(
    config: GpuConfig,
    fps: number,
    frameMilliseconds: number,
    updatesPerSecond: number,
  ): SimulationPerformance {
    const positionAndRelationshipBytes = this.capacity * 40;
    const renderBytes = this.width * this.height * 6;
    return {
      fps,
      frameMilliseconds,
      updatesPerSecond,
      dots: this.count,
      dimensions: config.dimensions,
      renderWidth: this.width,
      renderHeight: this.height,
      pixelRatio: this.pixelRatio,
      textureSize: this.textureSize,
      estimatedBufferMegabytes:
        (positionAndRelationshipBytes + renderBytes) / (1024 * 1024),
      renderer: this.renderer,
      cameraYaw: this.cameraYaw,
      cameraPitch: this.cameraPitch,
    };
  }
}

function rotatePairValues(first: number, second: number, angle: number): [number, number] {
  const sine = Math.sin(angle);
  const cosine = Math.cos(angle);
  return [cosine * first + sine * second, -sine * first + cosine * second];
}

function createProgram(
  gl: WebGL2RenderingContext,
  vertexSource: string,
  fragmentSource: string,
) {
  const vertexShader = compileShader(gl, gl.VERTEX_SHADER, vertexSource);
  const fragmentShader = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource);
  const program = gl.createProgram();
  if (!program) throw new Error("Unable to create WebGL program");
  gl.attachShader(program, vertexShader);
  gl.attachShader(program, fragmentShader);
  gl.linkProgram(program);
  gl.deleteShader(vertexShader);
  gl.deleteShader(fragmentShader);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program) ?? "WebGL program link failed");
  }
  return program;
}

function compileShader(gl: WebGL2RenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("Unable to create WebGL shader");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(shader) ?? "WebGL shader compilation failed");
  }
  return shader;
}

function configureTexture(gl: WebGL2RenderingContext, texture: WebGLTexture) {
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
}

function uploadFloatTexture(
  gl: WebGL2RenderingContext,
  texture: WebGLTexture,
  size: number,
  data: Float32Array,
) {
  configureTexture(gl, texture);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA32F,
    size,
    size,
    0,
    gl.RGBA,
    gl.FLOAT,
    data,
  );
}

function uploadIndexTexture(
  gl: WebGL2RenderingContext,
  texture: WebGLTexture,
  size: number,
  data: Uint32Array,
) {
  configureTexture(gl, texture);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.R32UI,
    size,
    size,
    0,
    gl.RED_INTEGER,
    gl.UNSIGNED_INT,
    data,
  );
}

function bindTexture(
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  name: string,
  texture: WebGLTexture,
  unit: number,
) {
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  uniform1i(gl, program, name, unit);
}

const uniforms = new WeakMap<WebGLProgram, Map<string, WebGLUniformLocation>>();

function uniformLocation(
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  name: string,
) {
  let cache = uniforms.get(program);
  if (!cache) uniforms.set(program, cache = new Map());
  const cached = cache.get(name);
  if (cached) return cached;
  const location = gl.getUniformLocation(program, name);
  if (location === null) throw new Error(`Missing WebGL uniform: ${name}`);
  cache.set(name, location);
  return location;
}

function uniform1i(
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  name: string,
  value: number,
) {
  gl.uniform1i(uniformLocation(gl, program, name), value);
}

function uniform1f(
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  name: string,
  value: number,
) {
  gl.uniform1f(uniformLocation(gl, program, name), value);
}

function uniform2f(
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  name: string,
  value: [number, number],
) {
  gl.uniform2f(uniformLocation(gl, program, name), value[0], value[1]);
}

function uniform3f(
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  name: string,
  value: [number, number, number],
) {
  gl.uniform3f(uniformLocation(gl, program, name), value[0], value[1], value[2]);
}

function uniform4fv(
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  name: string,
  value: Float32Array,
) {
  gl.uniform4fv(uniformLocation(gl, program, name), value);
}
